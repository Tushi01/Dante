'use strict';
// CLI Dante (solo Node), stabilizzata in 0.7/0.8:
//   dante controlla|esegui|costruisci|testa|versione|formatta|analizza
//   dante nuovo|installa|lsp|ir
// Compatibilità: --compila/--ir/--controlla/--versione/--aiuto e il file
// .dante diretto continuano a funzionare come in 0.6.
// Codici di uscita: 0 ok; 1 errore del programma, avvisi del linter,
// formattazione da correggere, test falliti o compilazione C fallita;
// 2 uso sbagliato o file sorgente non trovato.
const { ErroreDante } = require('./errori.js');
const { controllaTipi } = require('./tipi.js');
const { eseguiDante, decodificaTestoInput, UscitaDante } = require('./interprete.js');
const { generaIR, stampaIR } = require('./ir.js');
const { generaC } = require('./backend-c.js');
const { formattaDante } = require('./formatta.js');
const { analizzaDante } = require('./analizza.js');
const { diagnosticaDaErrore, formattaDiagnostica } = require('./diagnostica.js');
const {
  trovaManifesto, risolviDipendenze, scriviBlocco, verificaBlocco,
} = require('./progetto.js');
const { avviaLSP } = require('./lsp.js');
const {
  generaIRSystems, generaCFreestanding, BOOT_ASM, LINKER_SCRIPT,
  WRAPPER_ASM, WRAPPER_LINKER, verificaUtente, UTENTE_ASM, UTENTE_LINKER,
} = require('./sistemi.js');

const VERSIONE = 'Dante 1.2.0';
const VERSIONE_NUMERICA = '1.2.0'; // spec/API congelate: docs/API.md
const AIUTO = `${VERSIONE} — il codice che parla italiano

Uso:
  dante esegui [programma.dante] [--traccia] [--json] [-- argomenti...]
                                               esegui con l'interprete; dopo --
                                               tutto è del programma (anche le
                                               flag Dante: argomenti() di
                                               std/processo.dante)
  dante controlla [programma.dante] [--json]   sintassi + tipi (+ diagnostica JSON)
  dante costruisci [programma.dante] [eseguibile] [--debug] [--uscita eseguibile] [--target x86_64-none] [--mappa]
                                               compila in nativo via C;
                                               --debug: -g -O0 e righe Dante in gdb;
                                               rifiuta di sovrascrivere il sorgente
                                               o file esistenti (ricostruire lo stesso
                                               eseguibile Dante è invece consentito)
  dante testa [file.dante|cartella]            esegue i test (test/*.dante del progetto)
  dante formatta [programma.dante] [--scrivi|--verifica]
                                               formatta (stdout, sul file con fine-riga LF, o controlla)
  dante analizza [programma.dante] [--json]    linter: avvisi in italiano
  dante ir programma.dante                     stampa la IR tipizzata verificata
  dante nuovo <nome>                           crea un progetto (dante.toml)
  dante installa [cartella]                    risolve le dipendenze e scrive dante.blocco
  dante lsp                                    server LSP su stdio (editor)
  dante versione                               versione
  dante --aiuto                                questo aiuto

Senza file, esegui/controlla/costruisci/testa usano il progetto dante.toml
trovato salendo dalla cartella corrente (ingresso e dipendenze bloccate).
Compatibilità 0.6: "dante programma.dante", --compila, --ir, --controlla,
--versione funzionano ancora.
Il compilatore C si sceglie con la variabile DANTE_CC (o CC), poi
provando "cc", "gcc" e "clang": un DANTE_CC non funzionante viene
segnalato e ignorato se un compilatore vero esiste.
Gli argomenti del programma si passano solo a "esegui", dopo "--"
(dante esegui programma.dante -- a b; nel progetto: dante esegui -- a b);
"testa" non riceve argomenti del programma. Senza "--" argomenti() è [].
DANTE_LIMITE_PASSI=<n> alza il limite di passi dell'interprete (esegui/testa;
default 2000000, 0 = nessun limite; spazi ai bordi tollerati, valori
oltre 2^53 clampati); il nativo non ha limite di passi.
Codici di uscita: 0 ok, 1 errore del programma/linter/test/compilazione C,
2 uso sbagliato o file non trovato; con esci(codice) di std/processo.dante
il codice è quello scelto dal programma (intero 0..255).`;

const SOTTOCOMANDI = ['controlla', 'esegui', 'costruisci', 'testa', 'versione',
  'formatta', 'analizza', 'nuovo', 'installa', 'lsp', 'ir', 'aiuto'];

function leggiSorgente(fs, file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    // D-10: errori del file system tradotti, niente messaggi Node grezzi
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR')
      console.error(`Errore: file non trovato: ${file}`);
    else if (e.code === 'EISDIR')
      console.error(`Errore: ${file} è una cartella, non un file .dante`);
    else if (e.code === 'EACCES' || e.code === 'EPERM')
      console.error(`Errore: non ho il permesso di leggere ${file}`);
    else
      console.error(`Errore: non riesco a leggere ${file} (codice ${e.code || 'sconosciuto'})`);
    process.exit(2);
  }
}

// DANTE_LIMITE_PASSI (C-14): intero >= 0, 0 = nessun limite; assente =
// default dell'interprete (2 milioni). Spazi ai bordi tollerati (trim);
// valori oltre 2^53 clampati a Number.MAX_SAFE_INTEGER (nessun limite
// pratico, conteggio esatto). Valore invalido = uso sbagliato.
function limitePassiDaAmbiente() {
  const valore = process.env.DANTE_LIMITE_PASSI;
  if (valore === undefined) return undefined;
  if (!/^\d+$/.test(valore.trim()))
    erroreUso(`DANTE_LIMITE_PASSI deve essere un intero >= 0 (0 = nessun limite), non "${valore}"`);
  const n = Number(valore.trim());
  return Number.isFinite(n) ? Math.min(n, Number.MAX_SAFE_INTEGER)
    : Number.MAX_SAFE_INTEGER;
}

// Scrittura sincrona su stdout per l'output del programma (B13): con la
// pipe chiusa (es. `| head`) il nativo muore di SIGPIPE (exit 141 nella
// shell, stderr vuoto); l'interprete fa lo stesso invece di uscire 0
// perdendo l'output in silenzio. Altri errori di scrittura (es. disco
// pieno, /dev/full) sono ignorati, come la stdio C del nativo.
function scriviStdout(fs, testo) {
  const buffer = Buffer.from(testo, 'utf8');
  let scritti = 0;
  while (scritti < buffer.length) {
    try {
      scritti += fs.writeSync(1, buffer, scritti, buffer.length - scritti);
    } catch (e) {
      if (e.code === 'EPIPE') process.exit(141); // 128 + SIGPIPE
      return;
    }
  }
}

// scrivi_errore (std/processo.dante): scrittura sincrona su stderr,
// come scriviStdout per stdout; gli errori di scrittura si ignorano
// (se stderr è chiuso non c'è dove dirlo)
function scriviStderr(fs, testo) {
  const buffer = Buffer.from(testo, 'utf8');
  let scritti = 0;
  while (scritti < buffer.length) {
    try {
      scritti += fs.writeSync(2, buffer, scritti, buffer.length - scritti);
    } catch { return; }
  }
}

function chiediDaTerminale(fs) {
  return (domanda) => {
    if (domanda) scriviStdout(fs, domanda + ' ');
    const byte = [];
    const buf = Buffer.alloc(1);
    while (fs.readSync(0, buf, 0, 1, null) > 0) {
      if (buf[0] === 10) break;
      byte.push(buf[0]);
    }
    // stessa decodifica del nativo: UTF-8 invalido e NUL -> U+FFFD (C-09)
    let riga = decodificaTestoInput(Buffer.from(byte));
    if (riga.endsWith('\r')) riga = riga.slice(0, -1);
    return riga;
  };
}

// se il file è in un progetto, verifica il blocco (offline): anche
// senza dipendenze, un dante.blocco presente deve descrivere questo
// progetto (niente blocco ostile/stantio ignorato in silenzio)
function verificaProgettoDelFile(path, file) {
  const trovato = trovaManifesto(path.dirname(path.resolve(file)));
  if (trovato) {
    const risoluzione = risolviDipendenze(trovato.dir);
    verificaBlocco(trovato.dir, risoluzione);
  }
  return trovato;
}

// D-03: "costruisci" non sovrascrive mai il sorgente né file esistenti.
// Unica eccezione: ricostruire lo stesso eseguibile Dante, riconosciuto
// dalla coppia eseguibile + <eseguibile>.c con l'intestazione generata.
function verificaUscitaCostruisci(fs, file, eseguibile, fileC, richiesto) {
  const path = require('path');
  const canonico = (percorso) => {
    let assoluto = path.resolve(percorso);
    try { assoluto = fs.realpathSync(assoluto); } catch { /* non esiste */ }
    return process.platform === 'win32' ? assoluto.toLowerCase() : assoluto;
  };
  const sorgente = canonico(file);
  // anche il nome richiesto prima dell'aggiunta di .exe su
  // Windows: costruisci ok.dante ok.dante deve rifiutare, non
  // compilare in ok.dante.exe in silenzio (CI Windows D-03)
  if (canonico(eseguibile) === sorgente || canonico(fileC) === sorgente ||
      (richiesto && canonico(richiesto) === sorgente)) {
    console.error(
      `Errore: rifiuto di sovrascrivere il sorgente ${file}: scegli un altro nome per l'eseguibile (dante costruisci ${file} --uscita <nome>)`);
    process.exit(2);
  }
  const stato = (percorso) => {
    try { return fs.lstatSync(percorso); } catch { return null; }
  };
  const statoExe = stato(eseguibile);
  const statoC = stato(fileC);
  for (const [percorso, st] of [[eseguibile, statoExe], [fileC, statoC]]) {
    if (st && st.isSymbolicLink()) {
      console.error(
        `Errore: rifiuto di scrivere su ${percorso}: è un collegamento simbolico; rimuovilo tu o scegli un altro nome con --uscita`);
      process.exit(2);
    }
    if (st && !st.isFile()) {
      console.error(
        `Errore: rifiuto di sovrascrivere ${percorso}: esiste già e non è un file; scegli un altro nome con --uscita`);
      process.exit(2);
    }
  }
  let cGenerato = false;
  if (statoC) {
    try {
      const fd = fs.openSync(fileC, 'r');
      const buf = Buffer.alloc(200);
      const letti = fs.readSync(fd, buf, 0, 200, 0);
      fs.closeSync(fd);
      cGenerato = buf.slice(0, letti).toString('utf8')
        .includes('Generato dal compilatore Dante');
    } catch { cGenerato = false; }
  }
  if (statoC && !cGenerato) {
    console.error(
      `Errore: rifiuto di sovrascrivere ${fileC}: esiste già e non è il sorgente C generato da Dante; spostalo tu o scegli un altro nome con --uscita`);
    process.exit(2);
  }
  // Windows: fileC e' <nome>.exe.c, ma un <nome>.c scritto a mano
  // accanto all'uscita resta protetto come su POSIX (D-03 uniforme)
  const baseC = eseguibile.replace(/\.exe$/i, '') + '.c';
  if (baseC !== fileC && stato(baseC)) {
    let generato = false;
    try {
      const fd = fs.openSync(baseC, 'r');
      const buf = Buffer.alloc(200);
      const letti = fs.readSync(fd, buf, 0, 200, 0);
      fs.closeSync(fd);
      generato = buf.slice(0, letti).toString('utf8')
        .includes('Generato dal compilatore Dante');
    } catch { generato = false; }
    if (!generato) {
      console.error(
        `Errore: rifiuto di sovrascrivere ${baseC}: esiste già e non è il sorgente C generato da Dante; spostalo tu o scegli un altro nome con --uscita`);
      process.exit(2);
    }
  }
  if (statoExe && !cGenerato) {
    console.error(
      `Errore: rifiuto di sovrascrivere ${eseguibile}: esiste già e non è un precedente eseguibile Dante (manca ${fileC} generato); rimuovilo tu o scegli un altro nome con --uscita`);
    process.exit(2);
  }
}

// Scelta del compilatore C: DANTE_CC, poi CC, poi "cc" -> "gcc" ->
// "clang". Ogni candidato è sondato con --version (stato 0, timeout):
// un DANTE_CC/CC che punta a un eseguibile inesistente o non
// funzionante NON blocca la compilazione se un compilatore vero
// esiste (avviso in compilaNativo, campo "scartati"): una variabile
// d'ambiente stantia non deve rendere Dante inutilizzabile.
// opzioni.prova e opzioni.timeoutSonda sono iniettabili per i test.
// Restituisce { compilatore, tentati, scartati }: compilatore null
// se nessun candidato risponde.
function scegliCompilatoreC(opzioni = {}) {
  const ambiente = opzioni.ambiente || process.env;
  const prova = opzioni.prova || ((nome) => {
    const { spawnSync } = require('child_process');
    const r = spawnSync(nome, ['--version'], {
      encoding: 'utf8',
      timeout: opzioni.timeoutSonda || 10000,
    });
    return !r.error && r.status === 0;
  });
  const candidati = [];
  if (ambiente.DANTE_CC) candidati.push(ambiente.DANTE_CC);
  if (ambiente.CC && ambiente.CC !== ambiente.DANTE_CC)
    candidati.push(ambiente.CC);
  for (const nome of ['cc', 'gcc', 'clang'])
    if (!candidati.includes(nome)) candidati.push(nome);
  const tentati = [];
  const scartati = [];
  for (const nome of candidati) {
    tentati.push(nome);
    if (prova(nome)) return { compilatore: nome, tentati, scartati };
    scartati.push(nome);
  }
  return { compilatore: null, tentati, scartati };
}

function compilaNativo(fs, file, sorgente, eseguibileArg, opzioni = {}) {
  const { spawnSync } = require('child_process');
  let eseguibile = eseguibileArg || file.replace(/\.dante$/i, '');
  if (process.platform === 'win32' && !/\.exe$/i.test(eseguibile)) eseguibile += '.exe';
  const fileC = eseguibile + '.c';
  verificaUscitaCostruisci(fs, file, eseguibile, fileC, eseguibileArg);
  const codiceC = generaC(sorgente, file, { debug: !!opzioni.debug });
  try {
    fs.writeFileSync(fileC, codiceC);
  } catch (e) {
    console.error(`Errore: non riesco a scrivere il sorgente C ${fileC} (codice ${e.code || 'sconosciuto'})`);
    process.exit(1);
  }
  const scelta = scegliCompilatoreC();
  const compilatore = scelta.compilatore;
  if (compilatore && scelta.scartati.length)
    console.error(`Avviso: compilatore configurato non utilizzabile (${scelta.scartati.join(', ')}): uso "${compilatore}". Correggi DANTE_CC/CC per togliere questo avviso.`);
  if (!compilatore) {
    console.error(`Errore: compilatore C non trovato (provati: ${scelta.tentati.join(', ')}): installa gcc o clang, oppure imposta DANTE_CC=/percorso/al/compilatore. Il sorgente C generato è in ${fileC}`);
    process.exit(1);
  }
  const argomenti = opzioni.debug
    ? ['-std=c11', '-g', '-O0', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-o', eseguibile, fileC, '-lm']
    : ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-o', eseguibile, fileC, '-lm'];
  const risultato = spawnSync(compilatore, argomenti, { encoding: 'utf8' });
  if (risultato.error) {
    if (risultato.error.code === 'ENOENT')
      console.error(`Errore: compilatore C non trovato ("${compilatore}"; provati: ${scelta.tentati.join(', ')}): installa gcc o clang, oppure imposta DANTE_CC=/percorso/al/compilatore. Il sorgente C generato è in ${fileC}`);
    else
      console.error(`Errore: non riesco ad avviare il compilatore C "${compilatore}": ${risultato.error.message}. Il sorgente C generato è in ${fileC}`);
    process.exit(1);
  }
  if (risultato.status === 0 && risultato.stderr && risultato.stderr.trim())
    console.error(`Avviso: il compilatore C ha segnalato:\n${risultato.stderr.trimEnd()}`);
  if (risultato.status !== 0) {
    console.error(`Errore: compilazione C fallita (codice ${risultato.status}). Il sorgente C generato è in ${fileC}`);
    if (risultato.stderr) console.error(risultato.stderr.trimEnd());
    if (risultato.stdout) console.error(risultato.stdout.trimEnd());
    process.exit(1);
  }
  console.log(`Compilato: ${eseguibile} (sorgente C: ${fileC})` +
    (opzioni.debug ? ' [debug: simboli -g, righe Dante con #line]' : ''));
}

// Profilo freestanding systems: ELF64 x86-64 senza libc/runtime +
// immagine di boot Multiboot1 per QEMU (<uscita>.boot.elf).
// F1 Systems 2.0: gli ancillari freestanding (.boot.S/.ld/.o/
// .payload.bin/.wrapper.*/.boot.elf) hanno la stessa protezione D-03
// dell'eseguibile: mai sovrascrivere sorgente (anche via symlink),
// symlink, non-file o file preziosi. Un ancillare testuale esistente
// è riusabile solo se identico a quello generato; un ancillare
// binario solo in ricostruzione (fileC generato da Dante presente).
function verificaAncillariFreestanding(fs, file, ancillari, fileC) {
  const path = require('path');
  const canonico = (percorso) => {
    let assoluto = path.resolve(percorso);
    try { assoluto = fs.realpathSync(assoluto); } catch { /* non esiste */ }
    return process.platform === 'win32' ? assoluto.toLowerCase() : assoluto;
  };
  const sorgente = canonico(file);
  let cGenerato = false;
  try {
    const fd = fs.openSync(fileC, 'r');
    const buf = Buffer.alloc(200);
    const letti = fs.readSync(fd, buf, 0, 200, 0);
    fs.closeSync(fd);
    cGenerato = buf.slice(0, letti).toString('utf8')
      .includes('Generato dal compilatore Dante');
  } catch { cGenerato = false; }
  for (const { percorso, contenuto } of ancillari) {
    if (canonico(percorso) === sorgente) {
      console.error(
        `Errore: rifiuto di sovrascrivere il sorgente ${file} tramite il file ancillare ${percorso}: scegli un altro nome con --uscita`);
      process.exit(2);
    }
    let st = null;
    try { st = fs.lstatSync(percorso); } catch { st = null; }
    if (!st) continue;
    if (st.isSymbolicLink() || !st.isFile()) {
      console.error(
        `Errore: rifiuto di scrivere su ${percorso}: è ${st.isSymbolicLink() ? 'un collegamento simbolico' : 'già esistente e non è un file'}; rimuovilo tu o scegli un altro nome con --uscita`);
      process.exit(2);
    }
    if (contenuto !== null) {
      let attuale = null;
      try { attuale = fs.readFileSync(percorso, 'utf8'); } catch { attuale = null; }
      if (attuale !== contenuto) {
        console.error(
          `Errore: rifiuto di sovrascrivere ${percorso}: esiste già e non è il file ancillare generato da Dante; spostalo tu o scegli un altro nome con --uscita`);
        process.exit(2);
      }
    } else if (!cGenerato) {
      console.error(
        `Errore: rifiuto di sovrascrivere ${percorso}: esiste già e non è un precedente ancillare Dante (manca ${fileC} generato); rimuovilo tu o scegli un altro nome con --uscita`);
      process.exit(2);
    }
  }
}

// M11: symtab ELF64 -> righe "indirizzo nome" ordinate (deterministico).
// Solo simboli definiti con nome; niente indirizzi inventati: se la
// symtab manca, errore esplicito invece di una mappa vuota silenziosa.
function mappaSimboliElf(buf) {
  if (buf.length < 64 || buf.readUInt32BE(0) !== 0x7f454c46 || buf[4] !== 2)
    throw new Error('mappa simboli: ELF64 atteso');
  const offSezioni = Number(buf.readBigUInt64LE(40));
  const dimVoce = buf.readUInt16LE(58), numSezioni = buf.readUInt16LE(60);
  const sezione = (i) => offSezioni + i * dimVoce;
  let righe = null;
  for (let i = 0; i < numSezioni; i++) {
    const s = sezione(i);
    if (buf.readUInt32LE(s + 4) !== 2) continue; // SHT_SYMTAB
    const off = Number(buf.readBigUInt64LE(s + 24));
    const dim = Number(buf.readBigUInt64LE(s + 32));
    const link = buf.readUInt32LE(s + 40);
    const dimSimbolo = Number(buf.readBigUInt64LE(s + 56)) || 24;
    const str = sezione(link);
    const offStr = Number(buf.readBigUInt64LE(str + 24));
    const dimStr = Number(buf.readBigUInt64LE(str + 32));
    righe = [];
    for (let o = off; o + dimSimbolo <= off + dim; o += dimSimbolo) {
      const nomeOff = buf.readUInt32LE(o);
      const shndx = buf.readUInt16LE(o + 6);
      const valore = buf.readBigUInt64LE(o + 8);
      if (!nomeOff || shndx === 0 || nomeOff >= dimStr) continue;
      if ((buf[o + 4] & 15) === 4) continue; // STT_FILE: non e un simbolo codice/dati
      let fine = offStr + nomeOff;
      while (fine < offStr + dimStr && buf[fine]) fine++;
      const nome = buf.toString('utf8', offStr + nomeOff, fine);
      if (nome) righe.push([valore, nome]);
    }
  }
  if (!righe || !righe.length)
    throw new Error('mappa simboli: symtab ELF assente o vuota');
  righe.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1
    : a[1] < b[1] ? -1 : 1);
  return righe.map(([v, n]) =>
    v.toString(16).padStart(16, '0') + ' ' + n).join('\n') + '\n';
}

function compilaFreestanding(fs, file, sorgente, eseguibileArg, opzioni) {
  const path = require('path');
  const { spawnSync } = require('child_process');
  const eseguibile = eseguibileArg || file.replace(/\.dante$/i, '') + '.elf';
  const fileC = eseguibile + '.c';
  verificaUscitaCostruisci(fs, file, eseguibile, fileC, eseguibileArg);
  const utente = !!(opzioni && opzioni.utente);
  const ir = generaIRSystems(sorgente, file);
  if (utente) verificaUtente(ir);
  const dir = path.dirname(path.resolve(eseguibile));
  const base = path.basename(eseguibile);
  const bootS = path.join(dir, base + '.boot.S');
  const linker = path.join(dir, base + '.ld');
  const oggetto = path.join(dir, base + '.o');
  const bootOggetto = path.join(dir, base + '.boot.o');
  const payload = path.join(dir, base + '.payload.bin');
  const wrapperS = path.join(dir, base + '.wrapper.S');
  const wrapperLd = path.join(dir, base + '.wrapper.ld');
  const wrapperO = path.join(dir, base + '.wrapper.o');
  const bootElf = eseguibile.replace(/\.elf$/i, '') + '.boot.elf';
  const mappa = (opzioni && opzioni.mappa) ? eseguibile + '.map' : null;
  const simboli = eseguibile + '.simboli'; // M11: mappa nome->indirizzo da symtab ELF
  const wrapperSTesto = WRAPPER_ASM.replace('payload.bin', base + '.payload.bin');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    console.error(`Errore: la cartella di uscita ${dir} non esiste: creala tu o scegli un altro nome con --uscita`);
    process.exit(2);
  }
  const binUtente = eseguibile + '.bin';
  verificaAncillariFreestanding(fs, file, [
    { percorso: bootS, contenuto: utente ? UTENTE_ASM : BOOT_ASM },
    { percorso: linker, contenuto: utente ? UTENTE_LINKER : LINKER_SCRIPT },
    { percorso: oggetto, contenuto: null },
    { percorso: bootOggetto, contenuto: null },
    ...(utente
      ? [{ percorso: binUtente, contenuto: null }]
      : [{ percorso: payload, contenuto: null },
         { percorso: wrapperS, contenuto: wrapperSTesto },
         { percorso: wrapperLd, contenuto: WRAPPER_LINKER },
         { percorso: wrapperO, contenuto: null },
         { percorso: bootElf, contenuto: null }]),
    ...(mappa ? [{ percorso: mappa, contenuto: null }] : []),
    { percorso: simboli, contenuto: null },
  ], fileC);
  fs.writeFileSync(fileC, generaCFreestanding(ir));
  fs.writeFileSync(bootS, utente ? UTENTE_ASM : BOOT_ASM);
  fs.writeFileSync(linker, utente ? UTENTE_LINKER : LINKER_SCRIPT);
  if (!utente) {
    fs.writeFileSync(wrapperS, wrapperSTesto);
    fs.writeFileSync(wrapperLd, WRAPPER_LINKER);
  }
  const esegui = (cmd, args, cwd) => {
    const r = spawnSync(cmd, args, { encoding: 'utf8', cwd });
    if (r.error || r.status !== 0) {
      console.error(`Errore: comando freestanding fallito: ${cmd} ${args.join(' ')}`);
      if (r.stderr) console.error(r.stderr.trimEnd());
      if (r.error) console.error(r.error.message);
      process.exit(1);
    }
    // F14: warning del compilatore visibili anche a successo
    if (r.stderr && r.stderr.trim())
      console.error(`Avviso: ${cmd} ha segnalato:\n${r.stderr.trimEnd()}`);
    return r;
  };
  const strumentoOk = (nome) => {
    const r = spawnSync(nome, ['--version'], { encoding: 'utf8' });
    return !r.error && r.status === 0;
  };
  const haClang = strumentoOk('clang');
  if (!haClang && !strumentoOk('gcc')) {
    console.error('Errore: compilatore C freestanding non trovato (provati: clang, gcc): installa clang o gcc per --target x86_64-none');
    process.exit(1);
  }
  for (const strumento of ['ld', 'objcopy']) {
    if (!strumentoOk(strumento)) {
      console.error(`Errore: strumento ${strumento} non trovato: installa binutils per --target x86_64-none`);
      process.exit(1);
    }
  }
  const cc64 = haClang
    ? ['clang', ['--target=x86_64-none-elf']]
    : ['gcc', ['-m64']];
  // F15: puntatori raw/volatile: niente assunzioni strict-aliasing
  // né cancellazione controlli null da parte del compilatore C
  // M3 determinismo: niente .ident/date, percorsi sorgente normalizzati,
  // --build-id=none sotto: due build dello stesso sorgente sono
  // byte-identiche (test permanente in test/sistemi.js).
  const flag = ['-ffreestanding', '-fno-pic', '-fno-pie', '-fno-stack-protector', '-mno-sse', '-mno-mmx', '-mgeneral-regs-only',
    '-mno-red-zone', '-mcmodel=small', '-fno-strict-aliasing',
    // M11: frame pointer kernel: stack trace panic best-effort
    // (docs/DEBUG.md); utente escluso, 2 pagine RX strette
    ...(utente ? [] : ['-fno-omit-frame-pointer']),
    '-fno-delete-null-pointer-checks', '-fno-ident', '-Wdate-time',
    `-ffile-prefix-map=${dir}=/dante`, `-ffile-prefix-map=${process.cwd()}=/dante`,
    '-std=c11', '-O2', '-Wall', '-Wextra'];
  esegui(cc64[0], [...cc64[1], ...flag,
    ...(utente ? ['-Wno-unused-function'] : []), '-c', fileC, '-o', oggetto]);
  esegui(cc64[0], [...cc64[1], '-ffreestanding', '-fno-pic', '-mno-sse', '-mgeneral-regs-only',
    '-fno-ident', `-ffile-prefix-map=${dir}=/dante`, '-c', bootS, '-o', bootOggetto]);
  // --fatal-warnings: un segmento RWX (warning ld) e un errore, non un avviso
  esegui('ld', ['-m', 'elf_x86_64', '-T', linker, '--build-id=none',
    '--fatal-warnings', ...(mappa ? ['-Map', mappa] : []),
    '-o', eseguibile, bootOggetto, oggetto]);
  // M11: mappa simboli generata in build dalla symtab ELF (niente
  // dipendenza da nm in build; test la verifica contro nm/readelf).
  fs.writeFileSync(simboli, mappaSimboliElf(fs.readFileSync(eseguibile)));
  if (utente) {
    // M8: binario piatto caricato dal kernel come modulo Multiboot:
    // 2 pagine codice RX + pagina dati RW, mai oltre 12 KiB
    esegui('objcopy', ['-O', 'binary', eseguibile, binUtente]);
    if (fs.statSync(binUtente).size > 12288) {
      console.error('Errore: programma utente oltre 12 KiB (codice 2 pagine + dati): limite dichiarato del loader M8');
      process.exit(1);
    }
    console.log(`Compilato utente x86_64-utente: ${eseguibile} (binario piatto: ${binUtente}, sorgente C: ${fileC}, simboli: ${simboli})`);
    return;
  }
  esegui('objcopy', ['-O', 'binary', eseguibile, payload]);
  if (fs.statSync(payload).size > 0x300000) {
    console.error('Errore: payload freestanding oltre 3 MiB: il wrapper Multiboot1 lo sovrascriverebbe; limite dichiarato, serve un bootloader vero');
    process.exit(1);
  }
  const cc32 = haClang
    ? ['clang', ['--target=i386-none-elf']]
    : ['gcc', ['-m32']];
  esegui(cc32[0], [...cc32[1], '-ffreestanding', '-fno-pic', '-c', wrapperS, '-o', wrapperO], dir);
  esegui('ld', ['-m', 'elf_i386', '-T', wrapperLd, '--build-id=none',
    '--fatal-warnings', '-o', bootElf, wrapperO]);
  console.log(`Compilato freestanding x86_64-none: ${eseguibile} (boot QEMU: ${bootElf}, sorgente C: ${fileC}` +
    `, simboli: ${simboli}` + (mappa ? `, mappa linker: ${mappa}` : '') + ')');
}

function erroreUso(messaggio) {
  if (messaggio) console.error(`Errore: ${messaggio}\n`);
  console.error(AIUTO);
  process.exit(2);
}

// D-09: analizza argv in { posizionali, flag, flagPresenti,
// argomentiProgramma }; opzioni sconosciute sono un errore d'uso, non
// vengono ingoiate in silenzio. Il primo "--" separa gli argomenti
// della CLI da quelli del programma (solo "esegui": argomenti() di
// std/processo.dante); dopo "--" anche le flag Dante sono del programma.
// argomentiProgramma è null senza separatore, [] con "--" e basta.
function leggiArgomenti(argv) {
  const separatore = argv.indexOf('--');
  const argomentiProgramma = separatore === -1 ? null : argv.slice(separatore + 1);
  if (separatore !== -1) argv = argv.slice(0, separatore);
  const flag = {};
  const flagPresenti = [];
  const posizionali = [];
  const booleane = ['--json', '--traccia', '--debug', '--scrivi', '--verifica', '--mappa'];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (booleane.includes(arg)) {
      flag[arg.slice(2)] = true;
      if (!flagPresenti.includes(arg)) flagPresenti.push(arg);
    } else if (arg === '--target') {
      if (flag.target !== undefined)
        erroreUso('--target è stato dato due volte');
      if (!argv[i + 1] || argv[i + 1].startsWith('-'))
        erroreUso('--target vuole il nome del target, esempio --target x86_64-none');
      flag.target = argv[++i];
      flagPresenti.push('--target');
    } else if (arg === '--uscita' || arg === '-o') {
      if (flag.uscita !== undefined)
        erroreUso('--uscita è stata data due volte: scegli un solo nome per l\'eseguibile');
      if (!argv[i + 1] || argv[i + 1].startsWith('-'))
        erroreUso(`${arg} vuole il nome dell'eseguibile`);
      flag.uscita = argv[++i];
      flagPresenti.push('--uscita');
    } else if (arg.startsWith('-') &&
        !['--compila', '--ir', '--controlla', '--versione', '--aiuto',
          '-v', '-h', '--help'].includes(arg)) {
      erroreUso(`opzione non riconosciuta: ${arg}`);
    } else posizionali.push(arg);
  }
  return { posizionali, flag, flagPresenti, argomentiProgramma };
}

// D-09: per ogni comando, posizionali in eccesso e flag di altri comandi
// sono un errore d'uso (exit 2), mai ignorati
function validaUso(etichetta, extra, flagPresenti, flagConsentite, maxExtra) {
  if (extra.length > maxExtra)
    erroreUso(`argomenti in eccesso per "${etichetta}": ${extra.slice(maxExtra).join(' ')}` +
      (etichetta === 'esegui' || /\.dante$/i.test(etichetta)
        ? ' (per passare argomenti al programma usa --: dante esegui programma.dante -- a b)'
        : ''));
  for (const f of flagPresenti)
    if (!flagConsentite.includes(f))
      erroreUso(`opzione ${f} non valida per "${etichetta}"` +
        (flagConsentite.length
          ? ` (opzioni ammesse: ${flagConsentite.join(', ')})`
          : ' (questo comando non ha opzioni)'));
}

function avviaCLI(argv) {
  try {
    avviaCLIInterna(argv);
  } catch (e) {
    // esci(codice) di std/processo.dante: codice del programma, niente
    // messaggio d'errore (il percorso esegui lo gestisce già; questa è
    // la rete di sicurezza per ogni altro percorso)
    if (e instanceof UscitaDante) process.exit(e.codiceUscita);
    // D-10: errori Dante (manifesto, dipendenze, blocco) sempre in
    // italiano, mai stack trace grezzi, anche fuori dal percorso file
    if (e instanceof ErroreDante) {
      console.error('Errore: ' + e.message);
      process.exit(1);
    }
    // F14: errori imprevisti in italiano pulito, mai stack trace
    // grezzo (DANTE_DEBUG=1 lo mostra per chi sviluppa Dante)
    if (process.env.DANTE_DEBUG) throw e;
    console.error(`Errore: problema imprevisto (${(e && e.code) || 'interno'}): ${e && e.message ? e.message : e}. Se persiste, segnalalo con il programma che lo provoca (DANTE_DEBUG=1 mostra i dettagli).`);
    process.exit(1);
  }
}

function avviaCLIInterna(argv) {
  const fs = require('fs');
  const path = require('path');
  const { posizionali, flag, flagPresenti, argomentiProgramma } = leggiArgomenti(argv);
  const [primo, secondo, terzo] = posizionali;
  const extra = posizionali.slice(1);

  // "--" e gli argomenti del programma esistono solo per "esegui"
  // (anche file .dante diretto); "testa" e gli altri comandi no
  if (argomentiProgramma !== null && primo !== 'esegui' &&
      !(primo && primo.endsWith('.dante')))
    erroreUso('"--" è valido solo per "esegui": gli argomenti dopo -- sono del programma (dante esegui programma.dante -- a b)');
  if (!primo) {
    if (flagPresenti.length)
      erroreUso(`opzione ${flagPresenti[0]} senza comando`);
    console.log(AIUTO);
    process.exit(2);
  }
  if (primo === '--aiuto' || primo === '-h' || primo === '--help' || primo === 'aiuto') {
    validaUso('aiuto', extra, flagPresenti, [], 0);
    console.log(AIUTO);
    return;
  }
  if (primo === '--versione' || primo === '-v' || primo === 'versione') {
    validaUso('versione', extra, flagPresenti, [], 0);
    console.log(VERSIONE);
    return;
  }
  if (primo === 'lsp') {
    validaUso('lsp', extra, flagPresenti, [], 0);
    avviaLSP({ versione: VERSIONE_NUMERICA });
    return;
  }
  if (primo === 'nuovo') {
    validaUso('nuovo', extra, flagPresenti, [], 1);
    return comandoNuovo(fs, path, secondo);
  }
  if (primo === 'installa') {
    validaUso('installa', extra, flagPresenti, [], 1);
    return comandoInstalla(fs, path, secondo);
  }
  if (primo === 'testa') {
    validaUso('testa', extra, flagPresenti, [], 1);
    return comandoTesta(fs, path, secondo);
  }

  // compatibilità 0.6: --compila/--ir/--controlla file, oppure file diretto
  const compat = { '--compila': 'costruisci', '--ir': 'ir', '--controlla': 'controlla' };
  const flagPerComando = {
    esegui: ['--traccia', '--json'],
    controlla: ['--json'],
    analizza: ['--json'],
    formatta: ['--scrivi', '--verifica'],
    ir: [],
    costruisci: ['--debug', '--uscita', '--target', '--mappa'],
  };
  let comando, file, eseguibileArg;
  if (compat[primo] || SOTTOCOMANDI.includes(primo)) {
    comando = compat[primo] || primo;
    file = secondo; eseguibileArg = terzo;
    validaUso(primo, extra, flagPresenti, flagPerComando[comando],
      comando === 'costruisci' ? 2 : 1);
  } else if (/\.dante$/i.test(primo)) {
    comando = 'esegui'; file = primo;
    validaUso('esegui', extra, flagPresenti, flagPerComando.esegui, 0);
  } else {
    erroreUso(`comando non riconosciuto: "${primo}" (comandi: ${SOTTOCOMANDI.join(', ')}, oppure un file .dante)`);
  }
  if (comando === 'formatta' && flag.scrivi && flag.verifica)
    erroreUso('"formatta" non accetta --scrivi e --verifica insieme: scegli se scrivere o controllare');
  if (comando === 'costruisci' && flag.uscita && eseguibileArg)
    erroreUso('"costruisci" ha due nomi per l\'eseguibile (argomento e --uscita): scegline uno solo');

  // senza file: ingresso del progetto dante.toml dalla cartella corrente
  let nomeProgetto = null;
  if (!file) {
    const trovato = trovaManifesto(process.cwd());
    if (!trovato)
      erroreUso(`"${comando}" vuole un file .dante (o un progetto con dante.toml nella cartella corrente)`);
    file = path.join(trovato.dir, trovato.manifesto.ingresso);
    // D-04: nemmeno via symlink l'ingresso può leggere fuori dal progetto
    try {
      const reale = fs.realpathSync(file);
      const base = fs.realpathSync(trovato.dir);
      if (!reale.startsWith(base + path.sep))
        erroreUso(`ingresso "${trovato.manifesto.ingresso}" punta fuori dal progetto (${reale}): correggi dante.toml`);
    } catch (e) {
      if (e && e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e;
      // ingresso inesistente: sotto, errore "file non trovato"
    }
    nomeProgetto = trovato.manifesto.nome;
  }

  const sorgente = leggiSorgente(fs, file);
  try {
    // D-11: il blocco si verifica solo per chi esegue/compila; formatta,
    // analizza, ir e controlla non devono essere bloccati da un lockfile
    // stantio (magari di un progetto antenato)
    if (comando === 'esegui' || comando === 'costruisci')
      verificaProgettoDelFile(path, file);
    if (comando === 'controlla') {
      controllaTipi(sorgente, file);
      if (flag.json)
        console.log(JSON.stringify({ ok: true, diagnostiche: [] }, null, 2));
      else console.log(`OK: ${file} supera sintassi e controllo dei tipi.`);
    } else if (comando === 'analizza') {
      const controllate = controllaTipi(sorgente, file); // errori prima degli avvisi
      const avvisi = analizzaDante(sorgente, file,
        { metadatiModuli: controllate.metadatiModuli });
      if (flag.json) {
        console.log(JSON.stringify(
          { ok: avvisi.length === 0, diagnostiche: avvisi }, null, 2));
      } else if (!avvisi.length) {
        console.log(`OK: nessun avviso del linter per ${file}.`);
      } else {
        for (const avviso of avvisi) console.log(formattaDiagnostica(avviso));
        console.log(`${avvisi.length} avviso/i del linter per ${file}.`);
      }
      if (avvisi.length) process.exit(1);
    } else if (comando === 'formatta') {
      const formattato = formattaDante(sorgente, file);
      if (flag.verifica) {
        // D-14: fine-riga CRLF/CR (e BOM) non rendono un file "non
        // formattato"; --scrivi scrive sempre LF (forma canonica)
        const normalizzato = sorgente.replace(/^\ufeff/, '')
          .replace(/\r\n?/g, '\n');
        if (formattato !== normalizzato) {
          console.error(`${file} non è formattato: esegui "dante formatta --scrivi ${file}"`);
          process.exit(1);
        }
        console.log(`OK: ${file} è già formattato.`);
      } else if (flag.scrivi) {
        try { fs.writeFileSync(file, formattato); }
        catch (e) {
          console.error(`Errore: non riesco a scrivere ${file} (codice ${e.code || 'sconosciuto'})`);
          process.exit(1);
        }
        console.log(`Formattato: ${file}`);
      } else {
        process.stdout.write(formattato);
      }
    } else if (comando === 'ir') {
      process.stdout.write(stampaIR(generaIR(sorgente, file)));
    } else if (comando === 'costruisci') {
      const uscita = flag.uscita || eseguibileArg ||
        (nomeProgetto ? path.join(process.cwd(), nomeProgetto) : undefined);
      // M3: x86_64-freestanding e alias dichiarato di x86_64-none
      if (flag.target === 'x86_64-freestanding') flag.target = 'x86_64-none';
      if (flag.target !== undefined && flag.target !== 'x86_64-none' &&
          flag.target !== 'x86_64-utente')
        erroreUso(`target non supportato: "${flag.target}" (supportati: x86_64-none, alias x86_64-freestanding, x86_64-utente ring3; aarch64-none e riscv64-none sono pianificati, non implementati)`);
      if (flag.target === 'x86_64-none' || flag.target === 'x86_64-utente') {
        if (flag.debug)
          erroreUso(`--debug non è supportato col target ${flag.target}: i simboli ELF ci sono sempre, usa --mappa per la mappa del linker`);
        compilaFreestanding(fs, file, sorgente, uscita,
          { mappa: !!flag.mappa, utente: flag.target === 'x86_64-utente' });
      } else {
        if (flag.mappa)
          erroreUso('--mappa è solo per il target freestanding: aggiungi --target x86_64-none');
        compilaNativo(fs, file, sorgente, uscita, { debug: flag.debug });
      }
    } else { // esegui
      eseguiDante(sorgente, {
        nomeFile: file,
        scrivi: (t) => scriviStdout(fs, t + '\n'),
        scriviErrore: (t) => scriviStderr(fs, t + '\n'),
        argomenti: argomentiProgramma || [],
        chiedi: chiediDaTerminale(fs),
        limitePassi: limitePassiDaAmbiente(),
        traccia: flag.traccia ? (evento) => {
          const dove = evento.file ? `${evento.file}:${evento.riga}` : `riga ${evento.riga}`;
          const cosa = evento.tipo === 'chiamata'
            ? `chiamata ${evento.nome}()` : evento.tipo;
          console.error(`[traccia] ${dove}: ${cosa}`);
        } : null,
      });
    }
  } catch (e) {
    if (e instanceof UscitaDante) process.exit(e.codiceUscita);
    if (e instanceof ErroreDante) {
      if (flag.json) {
        const diagnostiche = [diagnosticaDaErrore(e, file)];
        const testo = JSON.stringify({ ok: false, diagnostiche }, null, 2);
        if (comando === 'esegui') console.error(testo);
        else console.log(testo);
      } else {
        console.error('Errore: ' + e.message);
      }
      process.exit(1);
    }
    throw e;
  }
}

function comandoNuovo(fs, path, nome) {
  if (!nome) erroreUso('"nuovo" vuole il nome del progetto: dante nuovo mio-progetto');
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(nome))
    erroreUso(`nome di progetto non valido: "${nome}" (lettere, numeri, - e _)`);
  const dir = path.resolve(nome);
  // D-10: nome già occupato da un file: errore italiano, niente ENOTDIR
  if (fs.existsSync(dir) && !fs.statSync(dir).isDirectory())
    erroreUso(`${nome} esiste già e non è una cartella: scegli un altro nome per il progetto`);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length)
    erroreUso(`la cartella ${nome} esiste già e non è vuota`);
  fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'dante.toml'),
    `[progetto]\nnome = "${nome}"\nversione = "0.1.0"\ningresso = "principale.dante"\n\n[dipendenze]\n`);
  fs.writeFileSync(path.join(dir, 'principale.dante'),
    `# ${nome} — programma principale\nscrivi "Ciao dal progetto ${nome}!"\n`);
  fs.writeFileSync(path.join(dir, 'test', 'prova.dante'),
    '# Test del progetto: esegui con "dante testa"\n' +
    'verifica(2 + 2 == 4, "la matematica funziona")\nscrivi "prova ok"\n');
  fs.writeFileSync(path.join(dir, '.gitignore'), '.dante/\n');
  console.log(`Progetto creato: ${nome}/ (dante.toml, principale.dante, test/prova.dante)`);
  console.log(`Provalo: cd ${nome} && dante esegui && dante testa`);
}

function comandoInstalla(fs, path, cartella) {
  const dir = cartella ? path.resolve(cartella) : process.cwd();
  try {
    const risoluzione = risolviDipendenze(dir, { installa: true });
    const fileBlocco = scriviBlocco(dir, risoluzione.blocco);
    if (!risoluzione.dipendenze.length)
      console.log('Nessuna dipendenza in dante.toml: dante.blocco scritto comunque.');
    for (const dep of risoluzione.dipendenze)
      console.log(dep.tipo === 'percorso'
        ? `Dipendenza ${dep.nome}: percorso ${dep.percorso} (impronta ${dep.impronta.slice(0, 12)}…)`
        : `Dipendenza ${dep.nome}: git ${dep.git} @ ${dep.revisione.slice(0, 12)}`);
    console.log(`Bloccate in ${fileBlocco}`);
  } catch (e) {
    if (e instanceof ErroreDante) { console.error('Errore: ' + e.message); process.exit(1); }
    throw e;
  }
}

function comandoTesta(fs, path, argomento) {
  let fileTest = [];
  if (argomento && /\.dante$/i.test(argomento)) {
    fileTest = [path.resolve(argomento)];
  } else {
    const dir = argomento ? path.resolve(argomento) : process.cwd();
    // D-20: cartella esplicita inesistente (o file): errore, mai i test
    // del progetto antenato trovati salendo
    if (argomento && !fs.existsSync(dir)) {
      console.error(`Errore: cartella non trovata: ${argomento} (dante testa vuole un file .dante o una cartella di progetto esistente)`);
      process.exit(2);
    }
    if (argomento && !fs.statSync(dir).isDirectory()) {
      console.error(`Errore: ${argomento} non è una cartella né un file .dante`);
      process.exit(2);
    }
    const trovato = trovaManifesto(dir);
    const radice = trovato ? trovato.dir : dir;
    const cartellaTest = path.join(radice, 'test');
    if (fs.existsSync(cartellaTest))
      fileTest = fs.readdirSync(cartellaTest)
        .filter((f) => /\.dante$/i.test(f)).sort()
        .map((f) => path.join(cartellaTest, f));
    if (!fileTest.length) {
      console.error(
        `Errore: nessun test trovato in ${cartellaTest} (metti i test come file .dante in test/, usa verifica(condizione, "messaggio"))`);
      process.exit(2);
    }
  }
  let passati = 0;
  const falliti = [];
  for (const file of fileTest) {
    const sorgente = leggiSorgente(fs, file);
    const output = [];
    try {
      verificaProgettoDelFile(path, file);
      eseguiDante(sorgente, {
        nomeFile: file,
        scrivi: (t) => output.push(t),
        scriviErrore: (t) => output.push(t),
        chiedi: () => '',
        limitePassi: limitePassiDaAmbiente(),
      });
      passati++;
      console.log(`PASS ${path.basename(file)}`);
    } catch (e) {
      // esci(0) in un test è una fine pulita; esci(n>0) è un fallimento
      if (e instanceof UscitaDante && e.codiceUscita === 0) {
        passati++;
        console.log(`PASS ${path.basename(file)}`);
        continue;
      }
      falliti.push(file);
      console.log(`FAIL ${path.basename(file)}: ${e instanceof UscitaDante
        ? `uscita con codice ${e.codiceUscita}` : e.message}`);
      for (const riga of output) console.log(`    ${riga}`);
    }
  }
  console.log(`test: ${passati} PASS, ${falliti.length} FAIL`);
  if (falliti.length) process.exit(1);
}

module.exports = { avviaCLI, VERSIONE, VERSIONE_NUMERICA, AIUTO, scegliCompilatoreC };

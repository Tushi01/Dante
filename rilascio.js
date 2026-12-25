#!/usr/bin/env node
'use strict';
// Release riproducibile di Dante (1.0): costruisce in dist/
//   dante-<versione>.tar.gz, dante-<versione>.zip, SHA256SUMS
// in modo deterministico: elenco file esplicito e ordinato, timestamp
// fissi (SOURCE_DATE_EPOCH o 0), uid/gid 0, modi normalizzati. Due
// esecuzioni sullo stesso albero producono byte identici (testato in
// test/stabilita.js). Zero dipendenze: tar/zip scritti a mano.
// Uso: node rilascio.js [--uscita CARTELLA]
// Firma GPG: processo documentato in docs/RILASCIO.md; la chiave e' di
// Tushi e non viene generata ne' usata da questo script.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const RADICE = __dirname;
// F-04: elenco ESPLICITO dei file di release (manifest). Un file
// estraneo nelle cartelle (anche .txt/.md privati), un file elencato
// mancante o un symlink fanno fallire la generazione: niente entra
// nell'artefatto per accidente e niente sparisce in silenzio. Per
// aggiungere un file alla release, aggiungilo qui di proposito.
// .github esclusa: la CI non fa parte della release e su GitHub il
// workflow puo' non esserci (permesso Workflows): includerla rompeva
// la generazione in clone pulito (ENOENT). Regressione: stabilita.
const ELENCO_RELEASE = [
  ".gitattributes", "CHANGELOG.md", "CONTRIBUTING.md",
  "LICENSE", "README.md", "SPECIFICA.md",
  "bin/dante.js", "costruisci-playground.py", "costruisci.js",
  "dante.js", "docs/ABI.md", "docs/API.md",
  "docs/ARCHITETTURA_COMPILATORE.md", "docs/COMPATIBILITA.md", "docs/LIMITI.md",
  "docs/BARE_METAL_ARCHITECTURE.md", "docs/KERNEL_DEVELOPMENT.md",
  "docs/MEMORIA.md", "docs/MEMORY_MODEL.md", "docs/PERFORMANCE.md", "docs/RILASCIO.md", "docs/ROADMAP_TECNICA.md",
  "docs/DRIVER.md", "docs/QEMU_TESTING.md", "docs/SYSTEMS_AUDIT.md",
  "docs/SYSTEMS_PROGRAMMING.md", "docs/TARGET_ARCHITECTURE.md",
  "docs/TUTORIAL.md", "docs/UNSAFE_MODEL.md", "docs/UTENTE.md", "docs/VFS.md", "docs/DANTE_OS.md", "docs/DEBUG.md", "esempi/sistemi/seriale.dante", "esempi/sistemi/eccezioni.dante", "esempi/sistemi/timer.dante", "esempi/sistemi/tastiera.dante", "esempi/sistemi/allocatore.dante", "esempi/sistemi/scheduler.dante", "esempi/sistemi/preemption.dante", "esempi/sistemi/dante-os/scheduler.dante", "esempi/sistemi/memoria.dante", "esempi/sistemi/disco.dante", "esempi/sistemi/dante-os/seriale.dante", "esempi/sistemi/dante-os/pit.dante", "esempi/sistemi/dante-os/pci.dante", "esempi/sistemi/dante-os/disco.dante", "esempi/sistemi/dante-os/tastiera.dante", "esempi/sistemi/dante-os/ramfs.dante", "esempi/sistemi/dante-os/memoria.dante", "esempi/sistemi/dante-os/principale.dante", "esempi/sistemi/dante-os/processo.dante", "esempi/sistemi/dante-os/fat32.dante", "esempi/sistemi/dante-os/vfs.dante", "esempi/sistemi/dante-os/diagnostica.dante", "esempi/sistemi/fat32.dante", "esempi/sistemi/utente-vfs.dante", "esempi/sistemi/utente.dante", "esempi/sistemi/utente-buono.dante", "esempi/sistemi/utente-ostile.dante", "esempi/sistemi/utente-busy.dante", "esempi/sistemi/utente-stack.dante", "esempi/sistemi/programma-uno.dante", "esempi/sistemi/programma-due.dante", "esempi/sistemi/stress.dante", "esempi/sistemi/utente-flood.dante", "esempi/sistemi/benchmark.dante", "esempi/ciao-mondo.dante", "esempi/dizionario.dante",
  "esempi/esito.dante", "esempi/fibonacci.dante", "esempi/forse.dante",
  "esempi/indovina.dante", "esempi/libreria/json-csv.dante",
  "esempi/libreria/principale.dante", "esempi/moduli/matematica.dante",
  "esempi/moduli/principale.dante", "esempi/persona.dante", "esempi/processo.dante",
  "esempi/progetti/elaboratore-json/README.md", "esempi/progetti/elaboratore-json/dati/vendite.json",
  "esempi/progetti/elaboratore-json/principale.dante", "esempi/progetti/gestore-file/README.md",
  "esempi/progetti/gestore-file/dati/origine.txt", "esempi/progetti/gestore-file/principale.dante",
  "esempi/progetti/prenotazioni/README.md", "esempi/progetti/prenotazioni/dati/prenotazioni.txt",
  "esempi/progetti/prenotazioni/modello.dante", "esempi/progetti/prenotazioni/principale.dante",
  "esempi/progetti/report-cli/README.md", "esempi/progetti/report-cli/dati/elenco.txt",
  "esempi/progetti/report-cli/dati/note.txt", "esempi/progetti/report-cli/principale.dante",
  "esempi/progetti/strumento-csv/README.md", "esempi/progetti/strumento-csv/dati/spese.csv",
  "esempi/progetti/strumento-csv/principale.dante",
  "esempi/semaforo.dante", "esempi/spesa.dante", "esempi/tabellina.dante",
  "esempi/voto.dante",
  "installa.ps1", "installa.sh", "libreria/collezioni.dante",
  "libreria/csv.dante", "libreria/file.dante", "libreria/json.dante",
  "libreria/matematica.dante", "libreria/processo.dante",
  "libreria/tempo.dante",
  "libreria/testo.dante", "package.json", "playground.html",
  "rilascio.js", "src/analizza.js", "src/backend-c.js",
  "src/cli.js", "src/diagnostica.js", "src/errori.js",
  "src/formatta.js", "src/index.js", "src/interprete.js",
  "src/ir.js", "src/lexer.js", "src/lsp.js",
  "src/moduli.js", "src/parser.js", "src/progetto.js", "src/sistemi.js",
  "src/tipi.js", "test/benchmark.js", "test/benchmark-sistemi.js", "test/conformita.js", "test/conformita/01-aritmetica.atteso.txt",
  "test/conformita/01-aritmetica.dante", "test/conformita/02-testi-liste-dizionari.atteso.txt", "test/conformita/02-testi-liste-dizionari.dante",
  "test/conformita/03-strutture-enumerazioni.atteso.txt", "test/conformita/03-strutture-enumerazioni.dante", "test/conformita/04-forse-esito.atteso.txt",
  "test/conformita/04-forse-esito.dante", "test/conformita/05-funzioni-controllo.atteso.txt", "test/conformita/05-funzioni-controllo.dante",
  "test/conformita/06-libreria-standard.atteso.txt", "test/conformita/06-libreria-standard.dante", "test/conformita/07-errore-runtime.atteso.txt",
  "test/conformita/07-errore-runtime.dante", "test/conformita/07-errore-runtime.stderr.txt", "test/conformita/08-conversioni.atteso.txt",
  "test/conformita/08-conversioni.dante", "test/conformita/09-letterali-grandi-nomi-accentati.atteso.txt", "test/conformita/09-letterali-grandi-nomi-accentati.dante",
  "test/conformita/10-nan-dizionario-confronti.atteso.txt", "test/conformita/10-nan-dizionario-confronti.dante", "test/conformita/11-numero-grammatica.atteso.txt",
  "test/conformita/11-numero-grammatica.dante", "test/conformita/12-errore-numero-nan.atteso.txt", "test/conformita/12-errore-numero-nan.dante",
  "test/conformita/12-errore-numero-nan.stderr.txt", "test/conformita/13-errore-casuale-infinito.atteso.txt", "test/conformita/13-errore-casuale-infinito.dante",
  "test/conformita/13-errore-casuale-infinito.stderr.txt", "test/conformita/LEGGIMI.md", "test/ecosistema.js", "test/formattazione.js",
  "test/fuzz.js", "test/memoria.js", "test/progetti.js",
  "test/sistemi.js", "test/stabilita.js",
  "test/strumenti.js", "test/test.js",
];
const CARTELLE = ['bin', 'src', 'libreria', 'esempi', 'docs', 'test'];
const ESEGUIBILI = new Set(['installa.sh', 'bin/dante.js', 'rilascio.js', 'costruisci.js']);

function elencoFile() {
  const attesi = new Set(ELENCO_RELEASE);
  const cartelleAttese = new Set();
  for (const rel of ELENCO_RELEASE) {
    const parti = rel.split('/');
    for (let i = 1; i < parti.length; i++)
      cartelleAttese.add(parti.slice(0, i).join('/'));
  }
  const trovati = new Set();
  const visita = (rel) => {
    let voci;
    try {
      voci = fs.readdirSync(path.join(RADICE, rel), { withFileTypes: true });
    } catch {
      throw new Error(`release: cartella elencata mancante: ${rel}`);
    }
    for (const voce of voci) {
      const percorso = `${rel}/${voce.name}`;
      if (voce.isSymbolicLink())
        throw new Error(`release: symlink non ammesso in ${percorso} (rimuovilo o sostituiscilo con un file vero)`);
      if (voce.isDirectory()) {
        if (!cartelleAttese.has(percorso))
          throw new Error(`release: cartella estranea ${percorso} (se deve stare nella release, elenca i suoi file in ELENCO_RELEASE in rilascio.js)`);
        visita(percorso);
      } else if (voce.isFile()) {
        if (!attesi.has(percorso))
          throw new Error(`release: file estraneo ${percorso} (se deve stare nella release, aggiungilo a ELENCO_RELEASE in rilascio.js; altrimenti spostalo fuori)`);
        trovati.add(percorso);
      } else {
        throw new Error(`release: voce non regolare non ammessa: ${percorso}`);
      }
    }
  };
  for (const cartella of CARTELLE) visita(cartella);
  for (const rel of ELENCO_RELEASE) {
    if (trovati.has(rel)) continue;
    // file alla radice (fuori dalle cartelle): esistenza e niente symlink
    let stato;
    try { stato = fs.lstatSync(path.join(RADICE, rel)); }
    catch { throw new Error(`release: file elencato mancante: ${rel} (ripristinalo o toglilo da ELENCO_RELEASE in rilascio.js)`); }
    if (stato.isSymbolicLink())
      throw new Error(`release: symlink non ammesso in ${rel} (rimuovilo o sostituiscilo con un file vero)`);
    if (!stato.isFile())
      throw new Error(`release: ${rel} non è un file regolare`);
    trovati.add(rel);
  }
  const mancanti = ELENCO_RELEASE.filter((rel) => !trovati.has(rel));
  if (mancanti.length)
    throw new Error(`release: file elencati mancanti: ${mancanti.join(', ')} (ripristinali o toglili da ELENCO_RELEASE in rilascio.js)`);
  return [...ELENCO_RELEASE].sort();
}

function versione() {
  const pacchetto = JSON.parse(fs.readFileSync(path.join(RADICE, 'package.json'), 'utf8'));
  const { VERSIONE_NUMERICA } = require('./dante.js');
  if (pacchetto.version !== VERSIONE_NUMERICA)
    throw new Error(`versione incoerente: package.json ${pacchetto.version} != dante.js ${VERSIONE_NUMERICA} (rigenera il bundle?)`);
  const { costruisciBundle } = require('./costruisci.js');
  if (fs.readFileSync(path.join(RADICE, 'dante.js'), 'utf8') !== costruisciBundle())
    throw new Error('dante.js non aggiornato rispetto a src/: esegui node costruisci.js');
  return pacchetto.version;
}

// ---- tar (ustar) deterministico ----
function intestazioneTar(nome, dimensione, modo, mtime) {
  if (nome.length > 100) throw new Error(`nome troppo lungo per tar: ${nome}`);
  const buf = Buffer.alloc(512, 0);
  const scrivi = (testo, inizio, lunghezza) =>
    buf.write(testo, inizio, lunghezza, 'utf8');
  const ottale = (valore, inizio, lunghezza) =>
    scrivi(valore.toString(8).padStart(lunghezza - 1, '0') + '\0', inizio, lunghezza);
  scrivi(nome, 0, 100);
  ottale(modo, 100, 8);
  ottale(0, 108, 8); // uid
  ottale(0, 116, 8); // gid
  ottale(dimensione, 124, 12);
  ottale(mtime, 136, 12);
  buf.fill(0x20, 148, 156); // checksum: spazi durante il calcolo
  buf.write('0', 156, 1); // file regolare
  scrivi('ustar\0', 257, 6);
  scrivi('00', 263, 2);
  let somma = 0;
  for (const byte of buf) somma += byte;
  scrivi(somma.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return buf;
}

function creaTarGz(voci, mtime) {
  const parti = [];
  for (const voce of voci) {
    parti.push(intestazioneTar(voce.nome, voce.contenuto.length, voce.modo, mtime));
    parti.push(voce.contenuto);
    const resto = voce.contenuto.length % 512;
    if (resto) parti.push(Buffer.alloc(512 - resto, 0));
  }
  parti.push(Buffer.alloc(1024, 0)); // fine archivio
  return zlib.gzipSync(Buffer.concat(parti), { level: 9, mtime: 0 });
}

// ---- zip deterministico (deflate, data fissa 1980-01-01) ----
const TABELLA_CRC = (() => {
  const tabella = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabella[n] = c;
  }
  return tabella;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = TABELLA_CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function creaZip(voci) {
  const locali = [];
  const centrali = [];
  let offset = 0;
  for (const voce of voci) {
    const nome = Buffer.from(voce.nome, 'utf8');
    const compresso = zlib.deflateRawSync(voce.contenuto, { level: 9 });
    const crc = crc32(voce.contenuto);
    const locale = Buffer.alloc(30);
    locale.writeUInt32LE(0x04034b50, 0);
    locale.writeUInt16LE(20, 4); // versione minima
    locale.writeUInt16LE(0x0800, 6); // nomi UTF-8
    locale.writeUInt16LE(8, 8); // deflate
    locale.writeUInt16LE(0, 10); // ora DOS 00:00:00
    locale.writeUInt16LE(0x21, 12); // data DOS 1980-01-01
    locale.writeUInt32LE(crc, 14);
    locale.writeUInt32LE(compresso.length, 18);
    locale.writeUInt32LE(voce.contenuto.length, 22);
    locale.writeUInt16LE(nome.length, 26);
    locali.push(locale, nome, compresso);

    const centrale = Buffer.alloc(46);
    centrale.writeUInt32LE(0x02014b50, 0);
    centrale.writeUInt16LE(0x0314, 4); // creato su Unix, versione 20
    centrale.writeUInt16LE(20, 6);
    centrale.writeUInt16LE(0x0800, 8);
    centrale.writeUInt16LE(8, 10);
    centrale.writeUInt16LE(0, 12);
    centrale.writeUInt16LE(0x21, 14);
    centrale.writeUInt32LE(crc, 16);
    centrale.writeUInt32LE(compresso.length, 20);
    centrale.writeUInt32LE(voce.contenuto.length, 24);
    centrale.writeUInt16LE(nome.length, 28);
    centrale.writeUInt32LE((voce.modo << 16) >>> 0, 38); // attributi Unix
    centrale.writeUInt32LE(offset, 42);
    centrali.push(centrale, nome);
    offset += locale.length + nome.length + compresso.length;
  }
  const inizioCentrale = offset;
  const dimensioneCentrale = centrali.reduce((s, b) => s + b.length, 0);
  const fine = Buffer.alloc(22);
  fine.writeUInt32LE(0x06054b50, 0);
  fine.writeUInt16LE(voci.length, 8);
  fine.writeUInt16LE(voci.length, 10);
  fine.writeUInt32LE(dimensioneCentrale, 12);
  fine.writeUInt32LE(inizioCentrale, 16);
  return Buffer.concat([...locali, ...centrali, fine]);
}

// F-10: SOURCE_DATE_EPOCH deve essere un intero >= 0 (secondi Unix);
// altro (testo, negativo, decimale) e' un errore, non un tar corrotto
function leggiSourceDateEpoch() {
  const valore = process.env.SOURCE_DATE_EPOCH;
  if (valore === undefined || valore === '') return 0;
  if (!/^\d+$/.test(valore) || Number(valore) > 0o77777777777)
    throw new Error(`SOURCE_DATE_EPOCH non valido: "${valore}" (serve un intero >= 0, secondi Unix)`);
  return Number(valore);
}

// --uscita dentro una cartella del manifest (src/, docs/, ...) e'
// rifiutata: gli artefatti diventerebbero file estranei per la
// release successiva e sporcherebbero l'albero sorgente
function verificaUscita(uscita) {
  const canonico = (percorso) => {
    let assoluto = path.resolve(percorso);
    const resto = [];
    for (;;) {
      try { return path.join(fs.realpathSync(assoluto), ...resto); }
      catch {
        const genitore = path.dirname(assoluto);
        if (genitore === assoluto) return assoluto;
        resto.unshift(path.basename(assoluto));
        assoluto = genitore;
      }
    }
  };
  const destinazione = canonico(uscita);
  for (const cartella of CARTELLE) {
    const base = canonico(path.join(RADICE, cartella));
    if (destinazione === base ||
        destinazione.startsWith(base + path.sep))
      throw new Error(
        `--uscita ${uscita} è dentro ${cartella}/, una cartella del manifest di release: scegli una cartella fuori dall'albero sorgente (es. dist/)`);
  }
}

function costruisciRilascio(uscita) {
  verificaUscita(uscita);
  const ver = versione();
  const prefisso = `dante-${ver}`;
  const mtime = leggiSourceDateEpoch();
  const voci = elencoFile().map((rel) => ({
    nome: `${prefisso}/${rel}`,
    contenuto: fs.readFileSync(path.join(RADICE, rel)),
    modo: ESEGUIBILI.has(rel) ? 0o755 : 0o644,
  }));
  fs.mkdirSync(uscita, { recursive: true });
  const artefatti = [
    [`${prefisso}.tar.gz`, creaTarGz(voci, mtime)],
    [`${prefisso}.zip`, creaZip(voci)],
  ];
  const righe = [];
  for (const [nome, contenuto] of artefatti) {
    fs.writeFileSync(path.join(uscita, nome), contenuto);
    const impronta = crypto.createHash('sha256').update(contenuto).digest('hex');
    righe.push(`${impronta}  ${nome}`);
    console.log(`${nome} (${contenuto.length} byte) sha256:${impronta}`);
  }
  fs.writeFileSync(path.join(uscita, 'SHA256SUMS'), righe.join('\n') + '\n');
  console.log(`SHA256SUMS scritto in ${uscita} (${voci.length} file, versione ${ver})`);
  return { versione: ver, artefatti: artefatti.map(([nome]) => nome) };
}

const USO = 'Uso: node rilascio.js [--uscita CARTELLA]';
if (require.main === module) {
  const argv = process.argv.slice(2);
  let uscita = path.join(RADICE, 'dist');
  let erroreUso = null;
  for (let i = 0; i < argv.length && !erroreUso; i++) {
    if (argv[i] === '--uscita') {
      if (!argv[i + 1]) erroreUso = '--uscita vuole una cartella';
      else uscita = path.resolve(argv[++i]);
    } else if (argv[i] === '--aiuto' || argv[i] === '-h') {
      console.log(USO);
      process.exit(0);
    } else erroreUso = `argomento non riconosciuto: ${argv[i]}`;
  }
  if (erroreUso) {
    console.error(`Errore: ${erroreUso}\n${USO}`);
    process.exit(2);
  }
  try {
    costruisciRilascio(uscita);
  } catch (e) {
    console.error(`Errore rilascio: ${e.message}`);
    process.exit(1);
  }
}
module.exports = { costruisciRilascio, elencoFile, ELENCO_RELEASE };

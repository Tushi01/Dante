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
const { eseguiDante } = require('./interprete.js');
const { generaIR, stampaIR } = require('./ir.js');
const { generaC } = require('./backend-c.js');
const { formattaDante } = require('./formatta.js');
const { analizzaDante } = require('./analizza.js');
const { diagnosticaDaErrore, formattaDiagnostica } = require('./diagnostica.js');
const {
  trovaManifesto, risolviDipendenze, scriviBlocco, verificaBlocco,
} = require('./progetto.js');
const { avviaLSP } = require('./lsp.js');

const VERSIONE = 'Dante 1.0.1';
const VERSIONE_NUMERICA = '1.0.1'; // spec/API congelate: docs/API.md
const AIUTO = `${VERSIONE} — il codice che parla italiano

Uso:
  dante esegui [programma.dante] [--traccia]   esegui con l'interprete
  dante controlla [programma.dante] [--json]   sintassi + tipi (+ diagnostica JSON)
  dante costruisci [programma.dante] [eseguibile] [--debug]
                                               compila in nativo via C (cc);
                                               --debug: -g -O0 e righe Dante in gdb
  dante testa [file.dante|cartella]            esegue i test (test/*.dante del progetto)
  dante formatta [programma.dante] [--scrivi|--verifica]
                                               formatta (stdout, sul file, o controlla)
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
Il compilatore C si sceglie con la variabile DANTE_CC (o CC), default "cc".
Codici di uscita: 0 ok, 1 errore del programma/linter/test/compilazione C,
2 uso sbagliato o file non trovato.`;

const SOTTOCOMANDI = ['controlla', 'esegui', 'costruisci', 'testa', 'versione',
  'formatta', 'analizza', 'nuovo', 'installa', 'lsp', 'ir', 'aiuto'];

function leggiSorgente(fs, file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') {
      console.error(`Errore: file non trovato: ${file}`);
      process.exit(2);
    }
    console.error(`Errore: non riesco a leggere ${file}: ${e.message}`);
    process.exit(2);
  }
}

function chiediDaTerminale(fs) {
  return (domanda) => {
    if (domanda) process.stdout.write(domanda + ' ');
    const byte = [];
    const buf = Buffer.alloc(1);
    while (fs.readSync(0, buf, 0, 1, null) > 0) {
      if (buf[0] === 10) break;
      byte.push(buf[0]);
    }
    let riga = Buffer.from(byte).toString('utf8');
    if (riga.endsWith('\r')) riga = riga.slice(0, -1);
    return riga;
  };
}

// se il file è in un progetto con dipendenze, verifica il blocco (offline)
function verificaProgettoDelFile(path, file) {
  const trovato = trovaManifesto(path.dirname(path.resolve(file)));
  if (trovato && trovato.manifesto.dipendenze.length) {
    const risoluzione = risolviDipendenze(trovato.dir);
    verificaBlocco(trovato.dir, risoluzione);
  }
  return trovato;
}

function compilaNativo(fs, file, sorgente, eseguibileArg, opzioni = {}) {
  const { spawnSync } = require('child_process');
  let eseguibile = eseguibileArg || file.replace(/\.dante$/, '');
  if (process.platform === 'win32' && !/\.exe$/i.test(eseguibile)) eseguibile += '.exe';
  const fileC = eseguibile + '.c';
  const codiceC = generaC(sorgente, file, { debug: !!opzioni.debug });
  try {
    fs.writeFileSync(fileC, codiceC);
  } catch (e) {
    console.error(`Errore: non riesco a scrivere il sorgente C ${fileC}: ${e.message}`);
    process.exit(1);
  }
  const compilatore = process.env.DANTE_CC || process.env.CC || 'cc';
  const argomenti = opzioni.debug
    ? ['-std=c11', '-g', '-O0', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-o', eseguibile, fileC, '-lm']
    : ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-o', eseguibile, fileC, '-lm'];
  const risultato = spawnSync(compilatore, argomenti, { encoding: 'utf8' });
  if (risultato.error) {
    if (risultato.error.code === 'ENOENT')
      console.error(`Errore: compilatore C non trovato ("${compilatore}"): installa gcc o clang, oppure imposta DANTE_CC=/percorso/al/compilatore. Il sorgente C generato è in ${fileC}`);
    else
      console.error(`Errore: non riesco ad avviare il compilatore C "${compilatore}": ${risultato.error.message}. Il sorgente C generato è in ${fileC}`);
    process.exit(1);
  }
  if (risultato.status !== 0) {
    console.error(`Errore: compilazione C fallita (codice ${risultato.status}). Il sorgente C generato è in ${fileC}`);
    if (risultato.stderr) console.error(risultato.stderr.trimEnd());
    if (risultato.stdout) console.error(risultato.stdout.trimEnd());
    process.exit(1);
  }
  console.log(`Compilato: ${eseguibile} (sorgente C: ${fileC})` +
    (opzioni.debug ? ' [debug: simboli -g, righe Dante con #line]' : ''));
}

function erroreUso(messaggio) {
  if (messaggio) console.error(`Errore: ${messaggio}\n`);
  console.error(AIUTO);
  process.exit(2);
}

// analizza argv in { posizionali, flag }
function leggiArgomenti(argv) {
  const flag = {};
  const posizionali = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (['--json', '--traccia', '--debug', '--scrivi', '--verifica'].includes(arg))
      flag[arg.slice(2)] = true;
    else if (arg === '--uscita' || arg === '-o') {
      if (!argv[i + 1]) erroreUso(`${arg} vuole il nome dell'eseguibile`);
      flag.uscita = argv[++i];
    } else posizionali.push(arg);
  }
  return { posizionali, flag };
}

function avviaCLI(argv) {
  const fs = require('fs');
  const path = require('path');
  const { posizionali, flag } = leggiArgomenti(argv);
  const [primo, secondo, terzo] = posizionali;

  if (!primo || primo === '--aiuto' || primo === '-h' || primo === '--help' || primo === 'aiuto') {
    console.log(AIUTO);
    if (!primo) process.exit(2);
    return;
  }
  if (primo === '--versione' || primo === '-v' || primo === 'versione') {
    console.log(VERSIONE);
    return;
  }
  if (primo === 'lsp') { avviaLSP({ versione: VERSIONE_NUMERICA }); return; }
  if (primo === 'nuovo') return comandoNuovo(fs, path, secondo);
  if (primo === 'installa') return comandoInstalla(fs, path, secondo);
  if (primo === 'testa') return comandoTesta(fs, path, secondo, flag);

  // compatibilità 0.6: --compila/--ir/--controlla file, oppure file diretto
  const compat = { '--compila': 'costruisci', '--ir': 'ir', '--controlla': 'controlla' };
  let comando, file, eseguibileArg;
  if (compat[primo]) {
    comando = compat[primo]; file = secondo; eseguibileArg = terzo;
  } else if (SOTTOCOMANDI.includes(primo)) {
    comando = primo; file = secondo; eseguibileArg = terzo;
  } else if (primo.endsWith('.dante')) {
    comando = 'esegui'; file = primo;
  } else {
    erroreUso(`comando non riconosciuto: "${primo}" (comandi: ${SOTTOCOMANDI.join(', ')}, oppure un file .dante)`);
  }
  if (file && file.startsWith('--')) erroreUso(`opzione non riconosciuta: ${file}`);

  // senza file: ingresso del progetto dante.toml dalla cartella corrente
  let nomeProgetto = null;
  if (!file) {
    const trovato = trovaManifesto(process.cwd());
    if (!trovato)
      erroreUso(`"${comando}" vuole un file .dante (o un progetto con dante.toml nella cartella corrente)`);
    file = path.join(trovato.dir, trovato.manifesto.ingresso);
    nomeProgetto = trovato.manifesto.nome;
  }

  const sorgente = leggiSorgente(fs, file);
  try {
    verificaProgettoDelFile(path, file);
    if (comando === 'controlla') {
      controllaTipi(sorgente, file);
      if (flag.json)
        console.log(JSON.stringify({ ok: true, diagnostiche: [] }, null, 2));
      else console.log(`OK: ${file} supera sintassi e controllo dei tipi.`);
    } else if (comando === 'analizza') {
      controllaTipi(sorgente, file); // errori prima degli avvisi
      const avvisi = analizzaDante(sorgente, file);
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
        if (formattato !== sorgente) {
          console.error(`${file} non è formattato: esegui "dante formatta --scrivi ${file}"`);
          process.exit(1);
        }
        console.log(`OK: ${file} è già formattato.`);
      } else if (flag.scrivi) {
        fs.writeFileSync(file, formattato);
        console.log(`Formattato: ${file}`);
      } else {
        process.stdout.write(formattato);
      }
    } else if (comando === 'ir') {
      process.stdout.write(stampaIR(generaIR(sorgente, file)));
    } else if (comando === 'costruisci') {
      const uscita = flag.uscita || eseguibileArg ||
        (nomeProgetto ? path.join(process.cwd(), nomeProgetto) : undefined);
      compilaNativo(fs, file, sorgente, uscita, { debug: flag.debug });
    } else { // esegui
      eseguiDante(sorgente, {
        nomeFile: file,
        scrivi: (t) => console.log(t),
        chiedi: chiediDaTerminale(fs),
        traccia: flag.traccia ? (evento) => {
          const dove = evento.file ? `${evento.file}:${evento.riga}` : `riga ${evento.riga}`;
          const cosa = evento.tipo === 'chiamata'
            ? `chiamata ${evento.nome}()` : evento.tipo;
          console.error(`[traccia] ${dove}: ${cosa}`);
        } : null,
      });
    }
  } catch (e) {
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

function comandoTesta(fs, path, argomento, flag) {
  let fileTest = [];
  if (argomento && argomento.endsWith('.dante')) {
    fileTest = [path.resolve(argomento)];
  } else {
    const dir = argomento ? path.resolve(argomento) : process.cwd();
    const trovato = trovaManifesto(dir);
    const radice = trovato ? trovato.dir : dir;
    const cartellaTest = path.join(radice, 'test');
    if (fs.existsSync(cartellaTest))
      fileTest = fs.readdirSync(cartellaTest)
        .filter((f) => f.endsWith('.dante')).sort()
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
        chiedi: () => '',
      });
      passati++;
      console.log(`PASS ${path.basename(file)}`);
    } catch (e) {
      falliti.push(file);
      console.log(`FAIL ${path.basename(file)}: ${e.message}`);
      for (const riga of output) console.log(`    ${riga}`);
    }
  }
  console.log(`test: ${passati} PASS, ${falliti.length} FAIL`);
  if (falliti.length) process.exit(1);
}

module.exports = { avviaCLI, VERSIONE, VERSIONE_NUMERICA, AIUTO };

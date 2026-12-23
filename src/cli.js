'use strict';
// CLI Dante (solo Node): esegui, --controlla, --ir, --compila.
// Codici di uscita: 0 ok; 1 errore Dante o compilazione C fallita;
// 2 uso sbagliato o file sorgente non trovato.
const { ErroreDante } = require('./errori.js');
const { controllaTipi } = require('./tipi.js');
const { eseguiDante } = require('./interprete.js');
const { generaIR, stampaIR } = require('./ir.js');
const { generaC } = require('./backend-c.js');

const VERSIONE = 'Dante 0.6.0';
const AIUTO = `${VERSIONE} — il codice che parla italiano

Uso:
  node dante.js programma.dante              esegui con l'interprete
  node dante.js --controlla programma.dante  controlla solo tipi e sintassi
  node dante.js --ir programma.dante         stampa la IR tipizzata verificata
  node dante.js --compila programma.dante [eseguibile]
                                             compila in nativo via C (cc)
  node dante.js --versione                   versione
  node dante.js --aiuto                      questo aiuto

Il compilatore C si sceglie con la variabile DANTE_CC (o CC), default "cc".
Codici di uscita: 0 ok, 1 errore del programma o di compilazione C,
2 uso sbagliato o file non trovato.`;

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

function compilaNativo(fs, file, sorgente, eseguibileArg) {
  const { spawnSync } = require('child_process');
  let eseguibile = eseguibileArg || file.replace(/\.dante$/, '');
  if (process.platform === 'win32' && !/\.exe$/i.test(eseguibile)) eseguibile += '.exe';
  const fileC = eseguibile + '.c';
  const codiceC = generaC(sorgente, file);
  try {
    fs.writeFileSync(fileC, codiceC);
  } catch (e) {
    console.error(`Errore: non riesco a scrivere il sorgente C ${fileC}: ${e.message}`);
    process.exit(1);
  }
  const compilatore = process.env.DANTE_CC || process.env.CC || 'cc';
  const argomenti = ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-o', eseguibile, fileC, '-lm'];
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
  console.log(`Compilato: ${eseguibile} (sorgente C: ${fileC})`);
}

function avviaCLI(argv) {
  const fs = require('fs');
  const [primo, secondo, terzo] = argv;
  if (primo === '--aiuto' || primo === '-h' || primo === '--help') { console.log(AIUTO); return; }
  if (primo === '--versione' || primo === '-v') { console.log(VERSIONE); return; }
  const modalita = ['--compila', '--ir', '--controlla'].includes(primo) ? primo : null;
  const file = modalita ? secondo : primo;
  if (!file || file.startsWith('--')) {
    console.error(AIUTO);
    process.exit(2);
  }
  const sorgente = leggiSorgente(fs, file);
  try {
    if (modalita === '--controlla') {
      controllaTipi(sorgente, file);
      console.log(`OK: ${file} supera sintassi e controllo dei tipi.`);
    } else if (modalita === '--ir') {
      process.stdout.write(stampaIR(generaIR(sorgente, file)));
    } else if (modalita === '--compila') {
      compilaNativo(fs, file, sorgente, terzo);
    } else {
      eseguiDante(sorgente, {
        nomeFile: file,
        scrivi: (t) => console.log(t),
        chiedi: (domanda) => {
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
        },
      });
    }
  } catch (e) {
    if (e instanceof ErroreDante) {
      console.error('Errore: ' + e.message);
      process.exit(1);
    }
    throw e;
  }
}

module.exports = { avviaCLI, VERSIONE, AIUTO };

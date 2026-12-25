#!/usr/bin/env node
'use strict';
// Costruisce dante.js (bundle zero-dipendenze per CLI e playground)
// concatenando i moduli CommonJS di src/ con un piccolo shim require.
// Uso: node costruisci.js [--verifica]
const fs = require('fs');
const path = require('path');

const radice = __dirname;
const MODULI = [
  'src/errori.js', 'src/diagnostica.js', 'src/lexer.js', 'src/parser.js',
  'src/progetto.js', 'src/moduli.js', 'src/tipi.js', 'src/interprete.js',
  'src/ir.js', 'src/backend-c.js', 'src/formatta.js', 'src/analizza.js',
  'src/lsp.js', 'src/sistemi.js', 'src/cli.js', 'src/index.js',
];

// F-09: la lista MODULI deve coincidere con src/*.js: un modulo nuovo
// dimenticato (o uno rimosso) e' un errore chiaro, non un bundle che
// crasha a runtime con un require irrisolvibile
function verificaModuli() {
  const presenti = fs.readdirSync(path.join(radice, 'src'))
    .filter((n) => n.endsWith('.js')).map((n) => `src/${n}`).sort();
  const elencati = [...MODULI].sort();
  const mancanti = presenti.filter((m) => !elencati.includes(m));
  const estranei = elencati.filter((m) => !presenti.includes(m));
  if (mancanti.length || estranei.length)
    throw new Error(
      'costruisci.js: la lista MODULI non coincide con src/' +
      (mancanti.length ? `; in src/ ma non elencati: ${mancanti.join(', ')} (aggiungili a MODULI)` : '') +
      (estranei.length ? `; elencati ma assenti da src/: ${estranei.join(', ')} (toglili da MODULI)` : ''));
}

function costruisciBundle() {
  verificaModuli();
  const parti = [];
  parti.push(`// Dante — linguaggio di programmazione italiano. Bundle generato da
// costruisci.js dai moduli in src/: NON modificare a mano, modifica src/
// e rigenera con: node costruisci.js
// Copyright (c) 2026 Tushi — licenza MIT (testo completo in LICENSE).
// Zero dipendenze: Node (CLI + test) e browser (playground).
'use strict';
const __danteModuli = {};
const __danteCache = {};
function __danteDefinisci(nome, fabbrica) { __danteModuli[nome] = fabbrica; }
function __danteRisolvi(da, richiesta) {
  const parti = da.split('/').slice(0, -1);
  for (const pezzo of richiesta.split('/')) {
    if (pezzo === '..') parti.pop();
    else if (pezzo !== '.') parti.push(pezzo);
  }
  return parti.join('/');
}
function __danteCarica(nome) {
  if (__danteCache[nome]) return __danteCache[nome].exports;
  const modulo = { exports: {} };
  __danteCache[nome] = modulo;
  const richiedi = (richiesta) => {
    if (!richiesta.startsWith('.')) {
      if (typeof require !== 'undefined') return require(richiesta);
      throw new Error('modulo Node non disponibile nel browser: ' + richiesta);
    }
    return __danteCarica(__danteRisolvi(nome, richiesta));
  };
  __danteModuli[nome](modulo, modulo.exports, richiedi);
  return modulo.exports;
}`);
  for (const modulo of MODULI) {
    const codice = fs.readFileSync(path.join(radice, modulo), 'utf8');
    parti.push(`__danteDefinisci(${JSON.stringify(modulo)}, function (module, exports, require) {\n${codice}\n});`);
  }
  parti.push(`const __dante = __danteCarica('src/index.js');
if (typeof module !== 'undefined' && module.exports) {
  module.exports = __dante;
  if (require.main === module) __dante.avviaCLI(process.argv.slice(2));
}
if (typeof window !== 'undefined') window.Dante = __dante;
`);
  const bundle = parti.join('\n');
  if (bundle.includes('</' + 'script'))
    throw new Error('il bundle contiene una chiusura script: non può andare nel playground');
  return bundle;
}

if (require.main === module) {
  const argomenti = process.argv.slice(2);
  if (argomenti.length > 1 ||
      (argomenti.length && argomenti[0] !== '--verifica')) {
    console.error('Errore: argomento non riconosciuto: ' +
      argomenti.join(' ') + '\nUso: node costruisci.js [--verifica]');
    process.exit(2);
  }
  const bundle = costruisciBundle();
  const destinazione = path.join(radice, 'dante.js');
  if (process.argv[2] === '--verifica') {
    const attuale = fs.existsSync(destinazione) ? fs.readFileSync(destinazione, 'utf8') : '';
    if (attuale !== bundle) {
      console.error('dante.js non è aggiornato rispetto a src/: esegui node costruisci.js');
      process.exit(1);
    }
    console.log('dante.js aggiornato rispetto a src/.');
  } else {
    fs.writeFileSync(destinazione, bundle);
    console.log(`dante.js generato da ${MODULI.length} moduli (${bundle.length} byte).`);
  }
}
module.exports = { costruisciBundle, verificaModuli, MODULI };

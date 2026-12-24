'use strict';
// Verifica formattazione (CI 1.0): esempi, libreria standard e casi di
// conformita' devono essere gia' in forma canonica (dante formatta
// --verifica) e il formatter deve essere idempotente su di essi.
// Uso: node test/formattazione.js
const fs = require('fs');
const path = require('path');
const { formattaDante } = require('../dante.js');

const RADICE = path.join(__dirname, '..');
let controllati = 0;
const problemi = [];
function visita(dir) {
  for (const voce of fs.readdirSync(dir, { withFileTypes: true })) {
    const percorso = path.join(dir, voce.name);
    if (voce.isDirectory()) visita(percorso);
    else if (voce.name.endsWith('.dante')) {
      const sorgente = fs.readFileSync(percorso, 'utf8');
      const formattato = formattaDante(sorgente, percorso);
      controllati++;
      if (formattato !== sorgente)
        problemi.push(`${path.relative(RADICE, percorso)}: non formattato (dante formatta --scrivi)`);
      if (formattaDante(formattato, percorso) !== formattato)
        problemi.push(`${path.relative(RADICE, percorso)}: formatter non idempotente`);
    }
  }
}
for (const cartella of ['esempi', 'libreria', path.join('test', 'conformita')])
  visita(path.join(RADICE, cartella));
problemi.forEach((p) => console.error('FAIL formattazione', p));
console.log(`formattazione: ${controllati} file, ${problemi.length} FAIL`);
process.exit(problemi.length ? 1 : 0);

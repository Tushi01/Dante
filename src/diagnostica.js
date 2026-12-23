'use strict';
// Diagnostica strutturata (0.7): ogni errore/avviso Dante ha una forma
// stabile { file, riga, colonna, severita, messaggio, codice } usata da
// CLI --json, linter e LSP. severita: "errore" | "avviso".
// riga/colonna sono 1-based; null quando la posizione non è nota.
const { ErroreDante } = require('./errori.js');

function creaDiagnostica({ file = null, riga = null, colonna = null,
  severita = 'errore', messaggio, codice = 'dante.errore' }) {
  return { file, riga, colonna, severita, messaggio, codice };
}

function diagnosticaDaErrore(errore, filePredefinito) {
  if (errore instanceof ErroreDante) {
    return creaDiagnostica({
      file: errore.nomeFile || filePredefinito || null,
      riga: errore.riga, colonna: errore.colonna,
      severita: 'errore', messaggio: errore.messaggio, codice: errore.codice,
    });
  }
  return creaDiagnostica({
    file: filePredefinito || null,
    messaggio: String(errore && errore.message ? errore.message : errore),
  });
}

// forma testuale umana: file:riga:colonna: avviso: messaggio [codice]
function formattaDiagnostica(d) {
  const dove = d.file && d.riga ? `${d.file}:${d.riga}:${d.colonna || 1}: `
    : d.riga ? `Riga ${d.riga}, colonna ${d.colonna || 1}: ` : '';
  const livello = d.severita === 'avviso' ? 'avviso: ' : '';
  return `${dove}${livello}${d.messaggio} [${d.codice}]`;
}

module.exports = { creaDiagnostica, diagnosticaDaErrore, formattaDiagnostica };

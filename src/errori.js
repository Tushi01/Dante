'use strict';
// Errori Dante: sempre in italiano umano, con posizione sorgente quando nota.
// Formato standardizzato (0.2):
//   con file:    programma.dante:3:5: messaggio
//   senza file:  Riga 3, colonna 5: messaggio
//   solo riga:   Riga 3: messaggio        (compatibilità)
class ErroreDante extends Error {
  constructor(messaggio, posizione, nomeFile, codice) {
    let riga = null, colonna = null;
    if (typeof posizione === 'number') riga = posizione;
    else if (posizione) {
      riga = posizione.riga ?? null;
      colonna = posizione.colonna ?? null;
      if (!nomeFile && posizione.nomeFile) nomeFile = posizione.nomeFile;
    }
    let prefisso = '';
    if (nomeFile && riga) prefisso = `${nomeFile}:${riga}:${colonna || 1}: `;
    else if (riga && colonna) prefisso = `Riga ${riga}, colonna ${colonna}: `;
    else if (riga) prefisso = `Riga ${riga}: `;
    super(prefisso + messaggio);
    this.messaggio = messaggio;
    this.riga = riga;
    this.colonna = colonna;
    this.nomeFile = nomeFile || null;
    this.span = posizione && typeof posizione === 'object' ? posizione : null;
    // codice stabile per la diagnostica strutturata (0.7, src/diagnostica.js)
    this.codice = codice || 'dante.errore';
  }
}
// span: { riga, colonna, fineRiga, fineColonna, inizio, fine, nomeFile? }
// riga/colonna 1-based; inizio/fine offset in caratteri (fine esclusivo).
function creaSpan(riga, colonna, fineRiga, fineColonna, inizio, fine) {
  return { riga, colonna, fineRiga, fineColonna, inizio, fine };
}
module.exports = { ErroreDante, creaSpan };

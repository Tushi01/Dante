'use strict';
// Lexer Dante: token con span sorgente completo (riga/colonna inizio e fine).
const { ErroreDante, creaSpan } = require('./errori.js');

const PAROLE_CHIAVE = new Set([
  'se', 'altrimenti', 'mentre', 'ripeti', 'volte', 'per', 'in',
  'funzione', 'restituisci', 'scrivi', 'chiedi', 'vero', 'falso', 'niente', 'forse',
  'e', 'o', 'non', 'salta', 'fermati',
  // 0.6: moduli, strutture, enumerazioni, pattern matching, errori esito
  'importa', 'pubblica', 'struttura', 'enumerazione', 'scegli', 'caso', 'prova',
]);

function tokenizza(sorgente, nomeFile, opzioni = {}) {
  // Blocchi con graffe { } come Rust/Go: l'indentazione è solo estetica.
  // Le istruzioni finiscono a fine riga, con ; oppure davanti a }.
  const token = [];
  let i = 0, riga = 1, colonna = 1;
  // BOM UTF-8 iniziale (editor Windows): si salta senza spostare le colonne,
  // così il primo token resta a riga 1, colonna 1 (audit A6)
  while (sorgente[i] === '\ufeff') i++;
  const spanDa = (r0, c0, i0) => {
    const s = creaSpan(r0, c0, riga, colonna, i0, i);
    if (nomeFile) s.nomeFile = nomeFile;
    return s;
  };
  const avanzaCarattere = () => {
    if (sorgente[i] === '\n') { riga++; colonna = 1; } else colonna++;
    i++;
  };
  while (i < sorgente.length) {
    const c = sorgente[i];
    const r0 = riga, c0 = colonna, i0 = i;
    if (c === '\n') {
      avanzaCarattere();
      token.push({ tipo: 'FINE_RIGA', riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') { avanzaCarattere(); continue; }
    if (c === '#') {
      while (i < sorgente.length && sorgente[i] !== '\n') avanzaCarattere();
      // il formatter (0.7) chiede i commenti per conservarli
      if (opzioni.commenti)
        opzioni.commenti.push({
          testo: sorgente.slice(i0, i).trimEnd(), riga: r0, colonna: c0,
        });
      continue;
    }
    if (c === '"') {
      avanzaCarattere();
      let valore = '';
      while (i < sorgente.length && sorgente[i] !== '"' && sorgente[i] !== '\n') {
        if (sorgente[i] === '\\' && i + 1 < sorgente.length && sorgente[i + 1] !== '\n') {
          const esc = sorgente[i + 1];
          valore += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
          avanzaCarattere(); avanzaCarattere();
        } else { valore += sorgente[i]; avanzaCarattere(); }
      }
      if (i >= sorgente.length || sorgente[i] === '\n')
        throw new ErroreDante('testo non chiuso: manca la virgoletta finale (")', spanDa(r0, c0, i0));
      avanzaCarattere();
      token.push({ tipo: 'TESTO', valore, riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    if (/[0-9]/.test(c)) {
      // letterale numero: cifre, con parte decimale opzionale (12 oppure 12.5)
      while (i < sorgente.length && /[0-9]/.test(sorgente[i])) avanzaCarattere();
      if (sorgente[i] === '.') {
        avanzaCarattere();
        if (!/[0-9]/.test(sorgente[i] || ''))
          throw new ErroreDante('numero non valido: dopo il punto servono cifre, esempio 12.5', spanDa(r0, c0, i0));
        while (i < sorgente.length && /[0-9]/.test(sorgente[i])) avanzaCarattere();
      }
      const testo = sorgente.slice(i0, i);
      token.push({ tipo: 'NUMERO', valore: Number(testo), riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    if (/[A-Za-zÀ-ÖØ-öø-ÿ_]/.test(c)) {
      while (i < sorgente.length && /[A-Za-zÀ-ÖØ-öø-ÿ0-9_]/.test(sorgente[i])) avanzaCarattere();
      const parola = sorgente.slice(i0, i);
      token.push({
        tipo: PAROLE_CHIAVE.has(parola) ? parola.toUpperCase() : 'NOME',
        valore: parola, riga: r0, colonna: c0, span: spanDa(r0, c0, i0),
      });
      continue;
    }
    const due = sorgente.slice(i, i + 2);
    if (due === '->' || ['==', '!=', '>=', '<=', '+=', '-=', '*=', '/='].includes(due)) {
      avanzaCarattere(); avanzaCarattere();
      token.push({ tipo: due, valore: due, riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    if ('+-*/%=<>(),:[]{};.'.includes(c)) {
      avanzaCarattere();
      token.push({ tipo: c, valore: c, riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    throw new ErroreDante(`carattere non riconosciuto: "${c}"`, spanDa(r0, c0, i0));
  }
  token.push({ tipo: 'FINE', riga, colonna, span: spanDa(riga, colonna, i) });
  return token;
}

module.exports = { tokenizza, PAROLE_CHIAVE };

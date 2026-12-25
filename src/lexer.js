'use strict';
// Lexer Dante: token con span sorgente completo (riga/colonna inizio e fine).
const { ErroreDante, creaSpan } = require('./errori.js');

const PAROLE_CHIAVE = new Set([
  'se', 'altrimenti', 'mentre', 'ripeti', 'volte', 'per', 'in',
  'funzione', 'restituisci', 'scrivi', 'chiedi', 'vero', 'falso', 'niente', 'forse',
  'e', 'o', 'non', 'salta', 'fermati',
  // 0.6: moduli, strutture, enumerazioni, pattern matching, errori esito
  'importa', 'pubblica', 'struttura', 'enumerazione', 'scegli', 'caso', 'prova',
  // systems (sperimentale): blocco unsafe esplicito
  'pericoloso',
]);

function tokenizzaInterna(sorgente, nomeFile, opzioni = {}) {
  // Blocchi con graffe { } come Rust/Go: l'indentazione è solo estetica.
  // Le istruzioni finiscono a fine riga, con ; oppure davanti a }.
  const token = [];
  let i = 0, riga = 1, colonna = 1;
  let ultimaRigaCodice = 0; // per i commenti in coda (D-23)
  // BOM UTF-8 iniziale (editor Windows): si salta senza spostare le colonne,
  // così il primo token resta a riga 1, colonna 1 (audit A6)
  while (sorgente[i] === '\ufeff') i++;
  // il testo Dante è UTF-8 senza NUL (C-09): un NUL nel sorgente — anche
  // in un letterale o un commento — è un errore, non un troncamento
  // silenzioso nel nativo né un carattere conservato nell'interprete
  const indiceNul = sorgente.indexOf('\0');
  if (indiceNul >= 0) {
    let rigaNul = 1, colonnaNul = 1;
    for (let j = i; j < indiceNul; j++) {
      if (sorgente[j] === '\n') { rigaNul++; colonnaNul = 1; }
      else colonnaNul++;
    }
    const span = creaSpan(rigaNul, colonnaNul, rigaNul, colonnaNul + 1,
      indiceNul, indiceNul + 1);
    if (nomeFile) span.nomeFile = nomeFile;
    throw new ErroreDante(
      'il sorgente contiene un carattere NUL: il testo Dante è UTF-8 senza NUL',
      span);
  }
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
    if (c === ' ' || c === '\t') { avanzaCarattere(); continue; }
    if (c === '\r') {
      // CRLF: il \n fa da fine riga; CR solo (vecchi file Mac) è una
      // fine riga a tutti gli effetti (A14), non spazio silenzioso
      i++;
      if (sorgente[i] === '\n') continue;
      riga++; colonna = 1;
      token.push({ tipo: 'FINE_RIGA', riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    if (c === '#') {
      while (i < sorgente.length && sorgente[i] !== '\n' && sorgente[i] !== '\r') avanzaCarattere();
      // il formatter (0.7) chiede i commenti per conservarli; inCoda =
      // c'era codice sulla stessa riga prima del commento (D-23)
      if (opzioni.commenti)
        opzioni.commenti.push({
          testo: sorgente.slice(i0, i).trimEnd(), riga: r0, colonna: c0,
          inCoda: ultimaRigaCodice === r0,
        });
      continue;
    }
    ultimaRigaCodice = r0;
    if (c === '"') {
      avanzaCarattere();
      let valore = '';
      // CR grezzo (solo o in CRLF) e' un a capo come LF: un letterale
      // testo non attraversa la fine riga in nessuna forma
      while (i < sorgente.length && sorgente[i] !== '"' &&
             sorgente[i] !== '\n' && sorgente[i] !== '\r') {
        if (sorgente[i] === '\\' && i + 1 < sorgente.length &&
            sorgente[i + 1] !== '\n' && sorgente[i + 1] !== '\r') {
          const esc = sorgente[i + 1];
          // escape veri (A13): \n \r \t \\ \" ; un escape ignoto è un
          // errore posizionato, non più il carattere nudo silenzioso
          const veri = { n: '\n', r: '\r', t: '\t', '\\': '\\', '"': '"' };
          if (!(esc in veri))
            throw new ErroreDante(
              `escape non riconosciuto "\\${esc}" in un testo: usa \\n, \\r, \\t, \\\\ oppure \\"`,
              spanDa(riga, colonna, i));
          valore += veri[esc];
          avanzaCarattere(); avanzaCarattere();
        } else { valore += sorgente[i]; avanzaCarattere(); }
      }
      if (i >= sorgente.length || sorgente[i] === '\n' || sorgente[i] === '\r')
        throw new ErroreDante('testo non chiuso: manca la virgoletta finale (")', spanDa(r0, c0, i0));
      avanzaCarattere();
      token.push({ tipo: 'TESTO', valore, riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    if (c === "'") {
      // letterale carattere systems: 'A' vale il suo codice u8 (ASCII)
      avanzaCarattere();
      let valore;
      if (sorgente[i] === '\\') {
        const veri = { n: 10, r: 13, t: 9, '\\': 92, "'": 39, '0': 0 };
        if (!(sorgente[i + 1] in veri))
          throw new ErroreDante('escape non riconosciuto in un carattere: usa \\n, \\r, \\t, \\\\, \\\' oppure \\0', spanDa(r0, c0, i0));
        valore = veri[sorgente[i + 1]];
        avanzaCarattere(); avanzaCarattere();
      } else {
        valore = sorgente.codePointAt(i);
        if (valore === undefined || valore > 127 || sorgente[i] === '\n')
          throw new ErroreDante("carattere non valido: scrivi un carattere ASCII tra apici, esempio 'A'", spanDa(r0, c0, i0));
        avanzaCarattere();
      }
      if (sorgente[i] !== "'")
        throw new ErroreDante("carattere non chiuso: manca l'apice finale, esempio 'A'", spanDa(r0, c0, i0));
      avanzaCarattere();
      token.push({ tipo: 'CARATTERE', valore, riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    if (c === '0' && (sorgente[i + 1] === 'x' || sorgente[i + 1] === 'X')) {
      avanzaCarattere(); avanzaCarattere();
      const inizio = i;
      while (i < sorgente.length && /[0-9a-fA-F]/.test(sorgente[i])) avanzaCarattere();
      if (i === inizio)
        throw new ErroreDante('numero esadecimale non valido: dopo 0x servono cifre, esempio 0x3F8', spanDa(r0, c0, i0));
      const valore = parseInt(sorgente.slice(inizio, i), 16);
      token.push({ tipo: 'NUMERO', valore, riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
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
      const valore = Number(testo);
      // oltre il massimo double non diventa Infinity in silenzio (A13)
      if (!Number.isFinite(valore))
        throw new ErroreDante(
          'numero troppo grande: supera il massimo rappresentabile (circa 1.8e308), scrivi un numero più piccolo',
          spanDa(r0, c0, i0));
      token.push({ tipo: 'NUMERO', valore, riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    // identificatori Unicode (A10): lettere di ogni alfabeto (greco,
    // cirillico, ...) e segni combinanti, così anche la forma NFD
    // (lettera + diacritico) è accettata; il nome è normalizzato NFC,
    // quindi città precomposta e città NFD sono lo stesso nome
    if (/[\p{L}_]/u.test(String.fromCodePoint(sorgente.codePointAt(i)))) {
      while (i < sorgente.length) {
        const ch = String.fromCodePoint(sorgente.codePointAt(i));
        if (!/[\p{L}\p{M}\p{N}_]/u.test(ch)) break;
        i += ch.length; colonna++;
      }
      const parola = sorgente.slice(i0, i).normalize('NFC');
      token.push({
        tipo: PAROLE_CHIAVE.has(parola) ? parola.toUpperCase() : 'NOME',
        valore: parola, riga: r0, colonna: c0, span: spanDa(r0, c0, i0),
      });
      continue;
    }
    const tre = sorgente.slice(i, i + 3);
    if (tre === '<<=' || tre === '>>=') {
      avanzaCarattere(); avanzaCarattere(); avanzaCarattere();
      token.push({ tipo: tre, valore: tre, riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    const due = sorgente.slice(i, i + 2);
    if (due === '->' || ['==', '!=', '>=', '<=', '+=', '-=', '*=', '/=', '%=', '<<', '>>', '&=', '|=', '^='].includes(due)) {
      avanzaCarattere(); avanzaCarattere();
      token.push({ tipo: due, valore: due, riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    if ('+-*/%=<>(),:[]{};.&|^~'.includes(c)) {
      avanzaCarattere();
      token.push({ tipo: c, valore: c, riga: r0, colonna: c0, span: spanDa(r0, c0, i0) });
      continue;
    }
    // carattere davvero invalido: messaggio col codepoint, senza
    // stampare caratteri invisibili (combinanti soli, controlli) (A10)
    const cp = sorgente.codePointAt(i);
    const ch = String.fromCodePoint(cp);
    const codice = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
    const visibile = !/[\p{C}\p{M}\p{Z}]/u.test(ch);
    throw new ErroreDante(
      visibile
        ? `carattere non riconosciuto: "${ch}" (${codice})`
        : `carattere non riconosciuto (${codice}): è un carattere invisibile o un segno combinante senza lettera prima`,
      spanDa(r0, c0, i0));
  }
  token.push({ tipo: 'FINE', riga, colonna, span: spanDa(riga, colonna, i) });
  return token;
}

// codice diagnostica stabile per classe (A11): sintassi dal lexer
function tokenizza(sorgente, nomeFile, opzioni = {}) {
  try {
    return tokenizzaInterna(sorgente, nomeFile, opzioni);
  } catch (e) {
    if (e instanceof ErroreDante && e.codice === 'dante.errore') e.codice = 'dante.sintassi';
    throw e;
  }
}

module.exports = { tokenizza, PAROLE_CHIAVE };

// Dante — linguaggio di programmazione italiano. Bundle generato da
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
}
__danteDefinisci("src/errori.js", function (module, exports, require) {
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

});
__danteDefinisci("src/diagnostica.js", function (module, exports, require) {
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

});
__danteDefinisci("src/lexer.js", function (module, exports, require) {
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

});
__danteDefinisci("src/parser.js", function (module, exports, require) {
'use strict';
// Parser Dante: AST con span sorgente su ogni nodo (campi riga/colonna/span).
// Grammatica completa e precedenze: vedi SPECIFICA.md.
const { ErroreDante } = require('./errori.js');
const { tokenizza } = require('./lexer.js');

// Guardia di profondità del frontend (audit A4): parser, controllo tipi,
// interprete, IR e formatter ricorrono sull'annidamento; oltre questo
// limite (molto sopra qualunque programma scritto a mano) si dà un errore
// Dante in italiano con posizione, mai un RangeError con stack JS grezzo.
const PROFONDITA_MASSIMA = 300;
const MESSAGGIO_PROFONDITA =
  `programma troppo annidato: superata la profondità massima di ${PROFONDITA_MASSIMA} livelli ` +
  '(parentesi, blocchi, liste o espressioni troppo annidate): ' +
  'spezzalo con variabili intermedie o funzioni più piccole';

class Parser {
  constructor(token) { this.token = token; this.pos = 0; this.profondita = 0; }
  guarda() { return this.token[this.pos]; }
  avanza() { return this.token[this.pos++]; }
  accetta(tipo) { if (this.guarda().tipo === tipo) { this.pos++; return true; } return false; }
  // descrizione umana di un token (A11): mai nomi interni come
  // FINE_RIGA/FINE/NOME nei messaggi
  descrivi(t) {
    if (t.tipo === 'FINE_RIGA') return 'la fine della riga';
    if (t.tipo === 'FINE') return 'la fine del file';
    return `"${t.valore !== undefined ? t.valore : t.tipo}"`;
  }
  descriviAtteso(tipo) {
    const nomi = { NOME: 'un nome', TESTO: 'un testo tra virgolette', NUMERO: 'un numero' };
    if (nomi[tipo]) return nomi[tipo];
    return `"${/^[A-Z_]+$/.test(tipo) ? tipo.toLowerCase() : tipo}"`;
  }
  aspetta(tipo, messaggio) {
    const t = this.guarda();
    if (t.tipo !== tipo)
      throw new ErroreDante(messaggio || `mi aspettavo ${this.descriviAtteso(tipo)} ma ho trovato ${this.descrivi(t)}`, t.span);
    return this.avanza();
  }
  // generics utente rimandati (A14): il messaggio lo dice, con rinvio
  // alla decisione in SPECIFICA, invece di un errore generico
  rifiutaGenerici(nome) {
    if (this.guarda().tipo === '[')
      throw new ErroreDante(
        `i tipi generici definiti dall'utente (come ${nome}[T]) sono rimandati a una versione futura di Dante: usa i tipi parametrici incorporati lista[T], dizionario[K, V], esito[T], forse T, oppure dichiara una struttura/enumerazione concreta`,
        this.guarda().span);
  }
  nodo(campi, tok) {
    return { ...campi, riga: tok.riga, colonna: tok.colonna, span: tok.span };
  }
  saltaSeparatori() {
    while (['FINE_RIGA', ';'].includes(this.guarda().tipo)) this.pos++;
  }
  // ogni ciclo di ricorsione del parser passa da istruzione/espressione/
  // unaria/tipo: contandoli si ferma l'annidamento prima dello stack JS
  conProfondita(leggi) {
    if (++this.profondita > PROFONDITA_MASSIMA)
      throw new ErroreDante(MESSAGGIO_PROFONDITA, this.guarda().span);
    try { return leggi(); } finally { this.profondita--; }
  }
  istruzione() { return this.conProfondita(() => this.istruzioneInterna()); }
  espressione() { return this.conProfondita(() => this.oLogico()); }
  unaria() { return this.conProfondita(() => this.unariaInterna()); }
  tipo() { return this.conProfondita(() => this.tipoInterno()); }
  programma() {
    const istruzioni = [];
    this.saltaSeparatori();
    while (this.guarda().tipo !== 'FINE') {
      istruzioni.push(this.istruzione());
      this.saltaSeparatori();
    }
    controllaProfonditaAST(istruzioni);
    return istruzioni;
  }
  blocco() {
    if (this.guarda().tipo === ':')
      throw new ErroreDante('in Dante i blocchi usano le graffe, come Rust e Go: scrivi { ... } invece dei due punti con indentazione', this.guarda().span);
    this.aspetta('{', 'manca la graffa aperta { per iniziare il blocco');
    const istruzioni = [];
    this.saltaSeparatori();
    while (this.guarda().tipo !== '}' && this.guarda().tipo !== 'FINE') {
      istruzioni.push(this.istruzione());
      this.saltaSeparatori();
    }
    const chiusa = this.aspetta('}', 'manca la graffa chiusa } per chiudere il blocco');
    istruzioni.fineRiga = chiusa.riga; // per il formatter (commenti finali)
    return istruzioni;
  }
  istruzioneInterna() {
    const t = this.guarda();
    switch (t.tipo) {
      case 'PERICOLOSO': {
        this.avanza();
        return this.nodo({ tipo: 'pericoloso', corpo: this.blocco() }, t);
      }
      case 'SCRIVI': {
        this.avanza();
        const argomenti = [this.espressione()];
        while (this.accetta(',')) argomenti.push(this.espressione());
        this.fineRiga();
        return this.nodo({ tipo: 'scrivi', argomenti }, t);
      }
      case 'SE': {
        this.avanza();
        const rami = [{ condizione: this.espressione(), corpo: this.blocco() }];
        let altrimenti = null;
        while (true) {
          const salvata = this.pos;
          this.saltaSeparatori();
          if (this.guarda().tipo !== 'ALTRIMENTI') { this.pos = salvata; break; }
          this.avanza();
          if (this.accetta('SE')) rami.push({ condizione: this.espressione(), corpo: this.blocco() });
          else { altrimenti = this.blocco(); break; }
        }
        return this.nodo({ tipo: 'se', rami, altrimenti }, t);
      }
      case 'MENTRE': {
        this.avanza();
        const condizione = this.espressione();
        return this.nodo({ tipo: 'mentre', condizione, corpo: this.blocco() }, t);
      }
      case 'RIPETI': {
        this.avanza();
        const volte = this.espressione();
        this.aspetta('VOLTE', 'dopo il numero scrivi "volte", esempio: ripeti 3 volte { ... }');
        return this.nodo({ tipo: 'ripeti', volte, corpo: this.blocco() }, t);
      }
      case 'PER': {
        this.avanza();
        const varTok = this.aspetta('NOME', 'dopo "per" serve il nome della variabile');
        this.aspetta('IN', 'manca "in", esempio: per frutto in frutta { ... }');
        const lista = this.espressione();
        return this.nodo({ tipo: 'per', variabile: varTok.valore, lista, corpo: this.blocco() }, t);
      }
      case 'FUNZIONE': {
        this.avanza();
        const nome = this.aspetta('NOME', 'dopo "funzione" serve il nome').valore;
    this.rifiutaGenerici(nome);
        this.aspetta('(', 'manca la parentesi aperta dopo il nome della funzione');
        const parametri = [];
        const leggiParametro = () => {
          const pTok = this.aspetta('NOME', 'parametro non valido');
          let tipoP = null;
          if (this.accetta(':')) tipoP = this.tipo();
          parametri.push({ nome: pTok.valore, tipo: tipoP, riga: pTok.riga, colonna: pTok.colonna, span: pTok.span });
        };
        if (this.guarda().tipo !== ')') {
          leggiParametro();
          while (this.accetta(',')) {
            if (this.guarda().tipo === ')') break; // virgola finale (A14)
            leggiParametro();
          }
        }
        this.aspetta(')', 'manca la parentesi chiusa');
        let tipoRestituito = null;
        if (this.accetta('->')) tipoRestituito = this.tipo();
        return this.nodo({ tipo: 'funzione', nome, parametri, tipoRestituito, corpo: this.blocco() }, t);
      }
      case 'RESTITUISCI': {
        this.avanza();
        const valore = ['FINE_RIGA', ';', '}'].includes(this.guarda().tipo) ? null : this.espressione();
        this.fineRiga();
        return this.nodo({ tipo: 'restituisci', valore }, t);
      }
      case 'SALTA': this.avanza(); this.fineRiga(); return this.nodo({ tipo: 'salta' }, t);
      case 'FERMATI': this.avanza(); this.fineRiga(); return this.nodo({ tipo: 'fermati' }, t);
      case 'IMPORTA': {
        this.avanza();
        const percorso = this.aspetta('TESTO', 'dopo "importa" serve il percorso del file tra virgolette, esempio: importa "utilita.dante"');
        // "come" è contestuale: importa "x.dante" come nome tiene i nomi
        // pubblici fuori dallo spazio piatto (accesso nome.funzione()).
        // Altrove "come" resta un nome lecito.
        let alias = null;
        if (this.guarda().tipo === 'NOME' && this.guarda().valore === 'come') {
          this.avanza();
          alias = this.aspetta('NOME',
            'dopo "come" serve il nome del modulo, esempio: importa "utilita.dante" come utilita').valore;
        } else if (this.guarda().tipo === 'NOME') {
          throw new ErroreDante(
            `dopo il percorso di "importa" puoi scrivere solo "come nome" per l'accesso qualificato, esempio: importa "${percorso.valore}" come modulo`,
            this.guarda().span);
        }
        this.fineRiga();
        return this.nodo({ tipo: 'importa', percorso: percorso.valore, alias }, t);
      }
      case 'PUBBLICA': {
        this.avanza();
        const decl = this.istruzione();
        if (!['funzione', 'struttura', 'enumerazione', 'importa'].includes(decl.tipo) &&
            !(decl.tipo === 'assegna' && decl.nome && decl.operatore === '='))
          throw new ErroreDante('"pubblica" si mette solo davanti a funzione, struttura, enumerazione, importa (ri-esportazione) o alla creazione di una variabile globale', t.span);
        decl.pubblica = true;
        return decl;
      }
      case 'STRUTTURA': {
        this.avanza();
        const nome = this.aspetta('NOME', 'dopo "struttura" serve il nome, esempio: struttura Persona { ... }').valore;
        this.rifiutaGenerici(nome);
        this.aspetta('{', 'manca la graffa aperta { per i campi della struttura');
        const campi = [];
        this.saltaSeparatori();
        while (this.guarda().tipo !== '}' && this.guarda().tipo !== 'FINE') {
          const cTok = this.aspetta('NOME', 'campo della struttura non valido: scrivi nome: tipo');
          this.aspetta(':', 'dopo il nome del campo serve : e il tipo, esempio: eta: numero');
          campi.push({ nome: cTok.valore, tipo: this.tipo(), riga: cTok.riga, colonna: cTok.colonna, span: cTok.span });
          if (this.guarda().tipo === ',') this.avanza();
          this.saltaSeparatori();
        }
        const chiusaS = this.aspetta('}', 'manca la graffa chiusa } della struttura');
        const nodoS = this.nodo({ tipo: 'struttura', nome, campi }, t);
        nodoS.fineRiga = chiusaS.riga;
        return nodoS;
      }
      case 'ENUMERAZIONE': {
        this.avanza();
        const nome = this.aspetta('NOME', 'dopo "enumerazione" serve il nome, esempio: enumerazione Colore { ... }').valore;
        this.rifiutaGenerici(nome);
        this.aspetta('{', 'manca la graffa aperta { per le varianti');
        const varianti = [];
        this.saltaSeparatori();
        while (this.guarda().tipo !== '}' && this.guarda().tipo !== 'FINE') {
          const vTok = this.aspetta('NOME', 'variante non valida: scrivi il nome della variante');
          const tipi = [];
          if (this.accetta('(')) {
            if (this.guarda().tipo !== ')') {
              tipi.push(this.tipo());
              while (this.accetta(',')) tipi.push(this.tipo());
            }
            this.aspetta(')', 'manca la parentesi chiusa nei valori della variante');
          }
          varianti.push({ nome: vTok.valore, tipi, riga: vTok.riga, colonna: vTok.colonna, span: vTok.span });
          if (this.guarda().tipo === ',') this.avanza();
          this.saltaSeparatori();
        }
        const chiusaE = this.aspetta('}', 'manca la graffa chiusa } della enumerazione');
        const nodoE = this.nodo({ tipo: 'enumerazione', nome, varianti }, t);
        nodoE.fineRiga = chiusaE.riga;
        return nodoE;
      }
      case 'SCEGLI': {
        this.avanza();
        const valore = this.espressione();
        this.aspetta('{', 'manca la graffa aperta { dopo il valore di "scegli"');
        const casi = [];
        this.saltaSeparatori();
        while (this.guarda().tipo !== '}' && this.guarda().tipo !== 'FINE') {
          if (this.accetta('ALTRIMENTI')) {
            casi.push({ modello: { tipo: 'altrimenti' }, corpo: this.blocco() });
          } else {
            this.aspetta('CASO', 'dentro "scegli" servono "caso ..." oppure "altrimenti"');
            const modello = this.modello();
            casi.push({ modello, corpo: this.blocco() });
          }
          this.saltaSeparatori();
        }
        const chiusaSc = this.aspetta('}', 'manca la graffa chiusa } di "scegli"');
        const nodoSc = this.nodo({ tipo: 'scegli', valore, casi }, t);
        nodoSc.fineRiga = chiusaSc.riga;
        return nodoSc;
      }
      case 'NOME': {
        // "costante" è una parola contestuale, non riservata: è una
        // dichiarazione solo nella forma costante nome = valore oppure
        // costante nome: tipo = valore. Una variabile o una funzione
        // chiamata "costante" resta lecita (costante = 5, costante()).
        if (t.valore === 'costante' &&
            this.token[this.pos + 1] && this.token[this.pos + 1].tipo === 'NOME' &&
            this.token[this.pos + 2] && ['=', ':'].includes(this.token[this.pos + 2].tipo)) {
          this.avanza(); // costante
          const nome = this.avanza().valore;
          let tipoDichiarato = null;
          if (this.accetta(':')) {
            tipoDichiarato = this.tipo();
            if (this.guarda().tipo !== '=')
              throw new ErroreDante('dopo il tipo serve = e un valore, esempio: costante limite: numero = 100', t.span);
          }
          this.aspetta('=', 'dopo il nome della costante serve = e un valore, esempio: costante limite = 100');
          const valore = this.espressione();
          this.fineRiga();
          return this.nodo({
            tipo: 'assegna', nome, destinazione: null, operatore: '=',
            valore, tipoDichiarato, costante: true,
          }, t);
        }
        // dichiarazione con tipo: nome: tipo = valore
        if (this.token[this.pos + 1] && this.token[this.pos + 1].tipo === ':') {
          const nome = this.avanza().valore;
          this.avanza(); // :
          const tipoDichiarato = this.tipo();
          if (this.guarda().tipo !== '=')
            throw new ErroreDante('dopo il tipo serve = e un valore', t.span);
          this.avanza();
          const valore = this.espressione();
          this.fineRiga();
          return this.nodo({ tipo: 'assegna', nome, destinazione: null, operatore: '=', valore, tipoDichiarato }, t);
        }
        return this.espressioneOAssegna(t);
      }
      default:
        return this.espressioneOAssegna(t);
    }
  }
  // espressione come istruzione, oppure assegnazione a variabile, campo
  // di struttura (p.eta = 21) o elemento (lista[0] = 9, diz["a"] = 1)
  espressioneOAssegna(t) {
    const expr = this.espressione();
    if (['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='].includes(this.guarda().tipo)) {
      const operatore = this.avanza().tipo;
      let radice = expr;
      while (radice.tipo === 'campo' || radice.tipo === 'indice')
        radice = radice.tipo === 'campo' ? radice.oggetto : radice.lista;
      const deref = expr.tipo === 'unaria' && expr.op === '*';
      if (!deref && (!['nome', 'campo', 'indice'].includes(expr.tipo) || radice.tipo !== 'nome'))
        throw new ErroreDante('puoi assegnare solo a una variabile, a un campo (p.eta = ...), a un elemento (lista[0] = ...) o, in un blocco pericoloso, a *puntatore', t.span);
      const valore = this.espressione();
      this.fineRiga();
      return this.nodo({
        tipo: 'assegna', nome: expr.tipo === 'nome' ? expr.nome : null,
        destinazione: expr.tipo === 'nome' ? null : expr,
        operatore, valore, tipoDichiarato: null,
      }, t);
    }
    this.fineRiga();
    return this.nodo({ tipo: 'espressione', expr }, t);
  }
  // modello di un caso in scegli: letterale, niente, Nome.Variante[(nomi)],
  // successo(nome), errore(nome), oppure un nome che cattura il valore
  modello() {
    const t = this.guarda();
    if (t.tipo === 'NUMERO' || t.tipo === 'TESTO' || t.tipo === 'VERO' || t.tipo === 'FALSO' || t.tipo === 'NIENTE') {
      this.avanza();
      const valore = t.tipo === 'VERO' ? true : t.tipo === 'FALSO' ? false
        : t.tipo === 'NIENTE' ? null : t.valore;
      return this.nodo({ tipo: 'letterale', valore }, t);
    }
    if (t.tipo === '-') {
      this.avanza();
      const n = this.aspetta('NUMERO', 'dopo - in un caso serve un numero');
      return this.nodo({ tipo: 'letterale', valore: -n.valore }, t);
    }
    const nomeTok = this.aspetta('NOME',
      'modello non valido: usa un valore (caso 1), una variante (caso Colore.Rosso), successo(nome), errore(nome) o un nome');
    if (this.guarda().tipo === '.') {
      // Colore.Rosso oppure qualificato modulo.Colore.Rosso (anche
      // modulo.sottomodulo.Colore.Rosso con ri-esportazione come)
      const parti = [nomeTok.valore];
      while (this.accetta('.'))
        parti.push(this.aspetta('NOME', 'dopo il punto serve un nome, esempio: caso modulo.Colore.Rosso').valore);
      const variante = parti.pop();
      const nomeTipo = parti.join('.');
      const nomi = [];
      if (this.accetta('(')) {
        if (this.guarda().tipo !== ')') {
          nomi.push(this.aspetta('NOME', 'nei valori della variante servono nomi da catturare (o _)').valore);
          while (this.accetta(',')) nomi.push(this.aspetta('NOME', 'nei valori della variante servono nomi da catturare (o _)').valore);
        }
        this.aspetta(')', 'manca la parentesi chiusa nel modello');
      }
      return this.nodo({ tipo: 'variante', nomeTipo, variante, nomi }, nomeTok);
    }
    if ((nomeTok.valore === 'successo' || nomeTok.valore === 'errore') && this.guarda().tipo === '(') {
      this.avanza();
      const nome = this.aspetta('NOME', `scrivi caso ${nomeTok.valore}(nome) per catturare il valore`).valore;
      this.aspetta(')', 'manca la parentesi chiusa nel modello');
      return this.nodo({ tipo: nomeTok.valore, nome }, nomeTok);
    }
    return this.nodo({ tipo: 'cattura', nome: nomeTok.valore }, nomeTok);
  }
  tipoInterno() {
    if (this.accetta('FORSE')) {
      if (this.guarda().tipo === 'NIENTE')
        throw new ErroreDante('tipo non valido "forse niente": dopo "forse" serve un tipo vero, esempio forse numero', this.guarda().span);
      return `forse ${this.tipo()}`;
    }
    if (this.accetta('NIENTE')) return 'niente';
    const nomeGrezzo = this.aspetta('NOME',
      'serve un tipo: numero, testo, booleano, lista[...], dizionario[testo, numero], esito[numero], forse numero o il nome di una struttura/enumerazione').valore;
    const nome = nomeGrezzo === 'bool' ? 'booleano' : nomeGrezzo;
    if (nome === 'puntatore') {
      this.aspetta('[', 'scrivi puntatore[u8], puntatore[u32]...');
      const interno = this.tipo();
      this.aspetta(']', 'manca la parentesi quadra chiusa nel tipo puntatore');
      return `puntatore[${interno}]`;
    }
    if (nome === 'lista' || nome === 'esito') {
      this.aspetta('[', nome === 'lista' ? 'scrivi lista[numero], lista[testo]...' : 'scrivi esito[numero], esito[testo]...');
      const interno = this.tipo();
      this.aspetta(']', 'manca la parentesi quadra chiusa nel tipo');
      return `${nome}[${interno}]`;
    }
    if (nome === 'dizionario') {
      this.aspetta('[', 'scrivi dizionario[testo, numero]: prima il tipo della chiave, poi del valore');
      const chiave = this.tipo();
      this.aspetta(',', 'nel tipo dizionario serve la virgola: dizionario[testo, numero]');
      const valore = this.tipo();
      this.aspetta(']', 'manca la parentesi quadra chiusa nel tipo dizionario');
      return `dizionario[${chiave}, ${valore}]`;
    }
    this.rifiutaGenerici(nome);
    // nome qualificato di un modulo importato come alias:
    // alias.Persona (anche alias.sottomodulo.Persona)
    if (this.guarda().tipo === '.') {
      const parti = [nome];
      while (this.accetta('.'))
        parti.push(this.aspetta('NOME', 'dopo il punto serve il nome del tipo, esempio: alias.Persona').valore);
      return parti.join('.');
    }
    return nome;
  }
  fineRiga() {
    const tipo = this.guarda().tipo;
    if (tipo === 'FINE_RIGA' || tipo === ';') { this.pos++; return; }
    if (tipo === 'FINE' || tipo === '}' || tipo === 'ALTRIMENTI') return;
    throw new ErroreDante(`non capisco ${this.descrivi(this.guarda())} a fine riga: vai a capo, usa ; oppure chiudi il blocco con }`, this.guarda().span);
  }
  // Precedenze (dalla più debole): o < e < confronti < + - < * / % < unari < indice/chiamata
  oLogico() {
    let sx = this.eLogico();
    while (this.guarda().tipo === 'O') { const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: 'o', sx, dx: this.eLogico() }, op); }
    return sx;
  }
  eLogico() {
    let sx = this.confronto();
    while (this.guarda().tipo === 'E') { const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: 'e', sx, dx: this.confronto() }, op); }
    return sx;
  }
  confronto() {
    let sx = this.bitwise();
    while (['==', '!=', '>', '<', '>=', '<='].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: op.tipo, sx, dx: this.addizione() }, op);
    }
    return sx;
  }
  bitwise() {
    let sx = this.shift();
    while (['&', '|', '^'].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: op.tipo, sx, dx: this.shift() }, op);
    }
    return sx;
  }
  shift() {
    let sx = this.addizione();
    while (['<<', '>>'].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: op.tipo, sx, dx: this.addizione() }, op);
    }
    return sx;
  }
  addizione() {
    let sx = this.moltiplicazione();
    while (['+', '-'].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: op.tipo, sx, dx: this.moltiplicazione() }, op);
    }
    return sx;
  }
  moltiplicazione() {
    let sx = this.unaria();
    while (['*', '/', '%'].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: op.tipo, sx, dx: this.unaria() }, op);
    }
    return sx;
  }
  unariaInterna() {
    const t = this.guarda();
    if (t.tipo === '-') { this.avanza(); return this.nodo({ tipo: 'unaria', op: '-', expr: this.unaria() }, t); }
    if (t.tipo === '*') { this.avanza(); return this.nodo({ tipo: 'unaria', op: '*', expr: this.unaria() }, t); }
    if (t.tipo === '~') { this.avanza(); return this.nodo({ tipo: 'unaria', op: '~', expr: this.unaria() }, t); }
    if (t.tipo === 'NON') { this.avanza(); return this.nodo({ tipo: 'unaria', op: 'non', expr: this.unaria() }, t); }
    if (t.tipo === 'PROVA') {
      this.avanza();
      return this.nodo({ tipo: 'prova', expr: this.unaria() }, t);
    }
    return this.postfissa();
  }
  postfissa() {
    let expr = this.primaria();
    while (true) {
      if (this.guarda().tipo === '[') {
        const tok = this.avanza();
        this.saltaSeparatori();
        const indice = this.espressione();
        this.saltaSeparatori();
        this.aspetta(']', 'manca la parentesi quadra chiusa (])');
        expr = this.nodo({ tipo: 'indice', lista: expr, indice }, tok);
      } else if (this.guarda().tipo === '.') {
        const tok = this.avanza();
        const campo = this.aspetta('NOME', 'dopo il punto serve il nome del campo, esempio: persona.eta');
        expr = this.nodo({ tipo: 'campo', oggetto: expr, campo: campo.valore }, tok);
      } else if (this.guarda().tipo === '(' && (expr.tipo === 'nome' || expr.tipo === 'campo')) {
        const tok = this.avanza();
        const argomenti = [];
        const argomentiNominati = [];
        const leggiArgomento = () => {
          this.saltaSeparatori();
          // argomento nominato per costruire una struttura: Persona(eta: 20)
          if (this.guarda().tipo === 'NOME' && this.token[this.pos + 1] && this.token[this.pos + 1].tipo === ':') {
            const nTok = this.avanza(); this.avanza();
            argomentiNominati.push({ nome: nTok.valore, valore: this.espressione(), span: nTok.span });
          } else argomenti.push(this.espressione());
        };
        this.saltaSeparatori();
        if (this.guarda().tipo !== ')') {
          leggiArgomento();
          while (this.accetta(',')) {
            this.saltaSeparatori();
            if (this.guarda().tipo === ')') break; // virgola finale (A14)
            leggiArgomento();
          }
        }
        this.saltaSeparatori();
        this.aspetta(')', 'manca la parentesi chiusa');
        const campi = expr.tipo === 'nome'
          ? { tipo: 'chiamata', nome: expr.nome, oggetto: null, variante: null, argomenti, argomentiNominati }
          : { tipo: 'chiamata', nome: null, oggetto: expr.oggetto, variante: expr.campo, argomenti, argomentiNominati };
        expr = this.nodo(campi, expr.span ? { riga: expr.riga, colonna: expr.colonna, span: expr.span } : tok);
      } else break;
    }
    return expr;
  }
  primaria() {
    const t = this.avanza();
    switch (t.tipo) {
      case 'NUMERO': case 'TESTO': return this.nodo({ tipo: 'letterale', valore: t.valore }, t);
      case 'CARATTERE': return this.nodo({ tipo: 'letterale', valore: t.valore, carattere: true }, t);
      case 'VERO': return this.nodo({ tipo: 'letterale', valore: true }, t);
      case 'FALSO': return this.nodo({ tipo: 'letterale', valore: false }, t);
      case 'NIENTE': return this.nodo({ tipo: 'letterale', valore: null }, t);
      case 'NOME': {
        // dimensione_di(T)/allineamento_di(T): l'argomento è un tipo,
        // anche puntatore[T] (F4: non è una conversione a puntatore)
        if ((t.valore === 'dimensione_di' || t.valore === 'allineamento_di') &&
            this.guarda().tipo === '(') {
          this.avanza();
          const tipoArg = this.tipo();
          this.aspetta(')', 'manca la parentesi chiusa');
          return this.nodo({ tipo: 'chiamata', nome: t.valore, oggetto: null,
            variante: null,
            argomenti: [this.nodo({ tipo: 'nome', nome: tipoArg }, t)],
            argomentiNominati: [] }, t);
        }
        // puntatore[T](indirizzo): conversione esplicita systems
        if (t.valore === 'puntatore' && this.guarda().tipo === '[') {
          this.avanza();
          const interno = this.tipo();
          this.aspetta(']', 'manca la parentesi quadra chiusa in puntatore[...]');
          this.aspetta('(', 'dopo puntatore[T] serve (indirizzo)');
          const arg = this.espressione();
          this.aspetta(')', 'manca la parentesi chiusa');
          return this.nodo({ tipo: 'conversione_puntatore', tipoPuntatore: `puntatore[${interno}]`, expr: arg }, t);
        }
        return this.nodo({ tipo: 'nome', nome: t.valore }, t);
      }
      case 'CHIEDI': {
        const domanda = this.guarda().tipo === 'TESTO' ? this.avanza().valore : '';
        return this.nodo({ tipo: 'chiedi', domanda }, t);
      }
      case '(': {
        this.saltaSeparatori();
        const expr = this.espressione();
        this.saltaSeparatori();
        this.aspetta(')', 'manca la parentesi chiusa');
        return expr;
      }
      case '[': {
        const elementi = [];
        this.saltaSeparatori();
        if (this.guarda().tipo !== ']') {
          elementi.push(this.espressione());
          while (this.accetta(',')) {
            this.saltaSeparatori();
            if (this.guarda().tipo === ']') break; // virgola finale (A14)
            elementi.push(this.espressione());
          }
        }
        this.saltaSeparatori();
        this.aspetta(']', 'manca la parentesi quadra chiusa (])');
        return this.nodo({ tipo: 'lista', elementi }, t);
      }
      case '{': {
        // dizionario letterale: {"pane": 2, "latte": 1} ({} = vuoto)
        const coppie = [];
        this.saltaSeparatori();
        if (this.guarda().tipo !== '}') {
          const leggiCoppia = () => {
            const chiave = this.espressione();
            this.aspetta(':', 'in un dizionario ogni chiave vuole : e un valore, esempio: {"pane": 2}');
            coppie.push({ chiave, valore: this.espressione() });
          };
          leggiCoppia();
          while (this.accetta(',')) {
            this.saltaSeparatori();
            if (this.guarda().tipo === '}') break; // virgola finale (A14)
            leggiCoppia();
          }
        }
        this.saltaSeparatori();
        this.aspetta('}', 'manca la graffa chiusa } del dizionario');
        return this.nodo({ tipo: 'dizionario', coppie }, t);
      }
      default:
        throw new ErroreDante(`non mi aspettavo ${this.descrivi(t)} qui`, t.span);
    }
  }
}

// Le catene piatte (1+1+1+..., a[0][0]..., a.b.c...) il parser le legge in
// modo iterativo, ma l'AST resta profondo quanto la catena e le fasi dopo
// ci ricorrono sopra: si misura la profondità dell'AST con una pila
// esplicita (niente ricorsione qui) e si rifiuta oltre il limite (A4).
// Contano i nodi (oggetti con "tipo"); array e oggetti di servizio
// (rami, coppie, argomenti nominati) sono trasparenti.
function controllaProfonditaAST(istruzioni) {
  const pila = istruzioni.map((istr) => [istr, 1]);
  while (pila.length) {
    const [nodo, profondita] = pila.pop();
    if (profondita > PROFONDITA_MASSIMA)
      throw new ErroreDante(MESSAGGIO_PROFONDITA, nodo.span);
    for (const valore of Object.values(nodo)) {
      if (Array.isArray(valore)) {
        for (const elemento of valore)
          if (elemento && typeof elemento === 'object')
            pila.push([elemento, typeof elemento.tipo === 'string' ? profondita + 1 : profondita]);
      } else if (valore && typeof valore === 'object' && valore !== nodo.span) {
        pila.push([valore, typeof valore.tipo === 'string' ? profondita + 1 : profondita]);
      }
    }
  }
}

function analizzaSintassi(sorgente, nomeFile, opzioni = {}) {
  try {
    return new Parser(tokenizza(sorgente, nomeFile, opzioni)).programma();
  } catch (e) {
    // codice diagnostica stabile per classe (A11)
    if (e instanceof ErroreDante && e.codice === 'dante.errore') e.codice = 'dante.sintassi';
    throw e;
  }
}

module.exports = { Parser, analizzaSintassi };

});
__danteDefinisci("src/progetto.js", function (module, exports, require) {
'use strict';
// Progetti e pacchetti (0.8): manifesto `dante.toml` (sottoinsieme TOML
// documentato in SPECIFICA.md: sezioni [progetto]/[dipendenze], valori
// testo e tabelle inline) e lockfile `dante.blocco` (JSON) che blocca le
// dipendenze: per percorso locale con impronta SHA-256 di tutti i file,
// per git con il commit esatto. Zero dipendenze; git si usa solo per
// clonare/aggiornare dipendenze git in `dante installa`.
const { ErroreDante } = require('./errori.js');

function fsNode() { try { return require('fs'); } catch { return null; } }
function pathNode() { try { return require('path'); } catch { return null; } }

function erroreManifesto(messaggio, riga, nomeFile) {
  return new ErroreDante(`dante.toml: ${messaggio}`,
    riga ? { riga, colonna: 1 } : null, nomeFile || 'dante.toml', 'dante.manifesto');
}

// valore TOML del sottoinsieme: "testo" oppure { chiave = "testo", ... }
function leggiValore(testo, riga, nomeFile) {
  testo = testo.trim();
  if (testo.startsWith('"')) {
    try {
      const valore = JSON.parse(testo);
      if (typeof valore !== 'string') throw new Error('non testo');
      return valore;
    } catch {
      throw erroreManifesto(`testo non valido: ${testo} (virgolette doppie; escape ammessi: \\" \\\\ \\n \\t; per percorsi Windows usa / oppure raddoppia le \\: "C:\\\\progetti\\\\mio"; un # dentro le virgolette e' testo, fuori inizia un commento)`, riga, nomeFile);
    }
  }
  if (testo.startsWith('{') && testo.endsWith('}')) {
    const tabella = {};
    const dentro = testo.slice(1, -1).trim();
    if (!dentro) return tabella;
    // divide sulle virgole fuori dalle virgolette
    const parti = [];
    let corrente = '', inTesto = false;
    for (let i = 0; i < dentro.length; i++) {
      const c = dentro[i];
      // D-21: \" dentro un testo non chiude le virgolette
      if (inTesto && c === '\\' && i + 1 < dentro.length) {
        corrente += c + dentro[++i]; continue;
      }
      if (c === '"') inTesto = !inTesto;
      if (c === ',' && !inTesto) { parti.push(corrente); corrente = ''; }
      else corrente += c;
    }
    parti.push(corrente);
    for (const parte of parti) {
      const uguale = parte.indexOf('=');
      if (uguale < 0)
        throw erroreManifesto(`nella tabella inline serve chiave = "valore", non: ${parte.trim()}`, riga, nomeFile);
      const chiave = parte.slice(0, uguale).trim();
      if (Object.prototype.hasOwnProperty.call(tabella, chiave))
        throw erroreManifesto(`chiave "${chiave}" ripetuta nella tabella inline`, riga, nomeFile);
      tabella[chiave] = leggiValore(parte.slice(uguale + 1), riga, nomeFile);
      if (typeof tabella[chiave] !== 'string')
        throw erroreManifesto(`"${chiave}" deve essere un testo tra virgolette`, riga, nomeFile);
    }
    return tabella;
  }
  throw erroreManifesto(
    `valore non supportato: ${testo} (Dante accetta testi tra virgolette e tabelle inline { ... })`,
    riga, nomeFile);
}

function leggiManifesto(testo, nomeFile) {
  const manifesto = { nome: null, versione: null, ingresso: 'principale.dante', dipendenze: [] };
  let sezione = null;
  const sezioniViste = new Set();
  const chiaviProgetto = new Set();
  const righe = testo.split('\n');
  righe.forEach((rigaGrezza, indice) => {
    const riga = indice + 1;
    // commento # fuori dalle virgolette
    let pulita = '', inTesto = false;
    for (let i = 0; i < rigaGrezza.length; i++) {
      const c = rigaGrezza[i];
      // D-21: \" non chiude il testo, quindi un # dopo resta nel testo
      if (inTesto && c === '\\' && i + 1 < rigaGrezza.length) {
        pulita += c + rigaGrezza[++i]; continue;
      }
      if (c === '"') inTesto = !inTesto;
      if (c === '#' && !inTesto) break;
      pulita += c;
    }
    pulita = pulita.trim();
    if (!pulita) return;
    if (pulita.startsWith('[')) {
      const m = /^\[([A-Za-z0-9_-]+)\]$/.exec(pulita);
      if (!m) throw erroreManifesto(`sezione non valida: ${pulita}`, riga, nomeFile);
      sezione = m[1];
      if (sezioniViste.has(sezione))
        throw erroreManifesto(`sezione "[${sezione}]" ripetuta`, riga, nomeFile);
      sezioniViste.add(sezione);
      if (!['progetto', 'dipendenze'].includes(sezione))
        throw erroreManifesto(
          `sezione sconosciuta "[${sezione}]": le sezioni sono [progetto] e [dipendenze]`, riga, nomeFile);
      return;
    }
    const uguale = pulita.indexOf('=');
    if (uguale < 0)
      throw erroreManifesto(`riga non valida: ${pulita} (serve chiave = valore)`, riga, nomeFile);
    const chiave = pulita.slice(0, uguale).trim();
    if (!/^[A-Za-z0-9_-]+$/.test(chiave))
      throw erroreManifesto(`chiave non valida: "${chiave}"`, riga, nomeFile);
    const valore = leggiValore(pulita.slice(uguale + 1), riga, nomeFile);
    if (sezione === 'progetto' || sezione === null) {
      if (!['nome', 'versione', 'ingresso'].includes(chiave))
        throw erroreManifesto(
          `chiave sconosciuta "${chiave}" in [progetto]: le chiavi sono nome, versione, ingresso`,
          riga, nomeFile);
      if (typeof valore !== 'string')
        throw erroreManifesto(`"${chiave}" deve essere un testo tra virgolette`, riga, nomeFile);
      if (chiaviProgetto.has(chiave))
        throw erroreManifesto(`chiave "${chiave}" ripetuta in [progetto]`, riga, nomeFile);
      chiaviProgetto.add(chiave);
      manifesto[chiave] = valore;
    } else {
      if (chiave === 'std')
        throw erroreManifesto(
          'dipendenza "std": il nome "std" è riservato alla libreria standard (importa "std/<modulo>.dante"): rinomina la dipendenza',
          riga, nomeFile);
      // dipendenza: { percorso = "..." } oppure { git = "...", revisione = "..." }
      if (typeof valore === 'string')
        throw erroreManifesto(
          `dipendenza "${chiave}": scrivi ${chiave} = { percorso = "../${chiave}" } oppure ${chiave} = { git = "URL", revisione = "commit" }`,
          riga, nomeFile);
      const chiavi = Object.keys(valore);
      const sconosciute = chiavi.filter((k) => !['percorso', 'git', 'revisione'].includes(k));
      if (sconosciute.length)
        throw erroreManifesto(
          `dipendenza "${chiave}": chiavi sconosciute ${sconosciute.join(', ')} (usa percorso, oppure git e revisione)`,
          riga, nomeFile);
      if (!!valore.percorso === !!valore.git)
        throw erroreManifesto(
          `dipendenza "${chiave}": serve esattamente uno tra percorso e git`, riga, nomeFile);
      if (valore.percorso && valore.revisione)
        throw erroreManifesto(
          `dipendenza "${chiave}": revisione si usa solo con git (per percorso l'impronta va nel blocco)`,
          riga, nomeFile);
      if (manifesto.dipendenze.some((d) => d.nome === chiave))
        throw erroreManifesto(`dipendenza "${chiave}" ripetuta`, riga, nomeFile);
      manifesto.dipendenze.push({
        nome: chiave, percorso: valore.percorso || null,
        git: valore.git || null, revisione: valore.revisione || null,
      });
    }
  });
  if (!manifesto.nome)
    throw erroreManifesto('manca nome in [progetto]: esempio nome = "mio-progetto"', null, nomeFile);
  // D-21: versione, se presente, e' semver semplice x.y.z
  if (manifesto.versione !== null &&
      !/^\d+\.\d+\.\d+$/.test(manifesto.versione))
    throw erroreManifesto(
      `versione non valida: "${manifesto.versione}" (serve x.y.z, esempio versione = "0.1.0")`,
      null, nomeFile);
  // D-04: nome diventa il nome dell'eseguibile in "costruisci" senza file:
  // stessa regola di "dante nuovo", niente percorsi ("../fuga" rifiutato)
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(manifesto.nome))
    throw erroreManifesto(
      `nome di progetto non valido: "${manifesto.nome}" (lettere, numeri, - e _; niente percorsi)`,
      null, nomeFile);
  // D-04: ingresso deve restare dentro il progetto (niente assoluti o ..)
  manifesto.ingresso = manifesto.ingresso.replace(/\\/g, '/');
  if (!manifesto.ingresso || manifesto.ingresso === '.' ||
      manifesto.ingresso.startsWith('/') ||
      /^[A-Za-z]:/.test(manifesto.ingresso) ||
      manifesto.ingresso.split('/').includes('..'))
    throw erroreManifesto(
      `ingresso non valido: "${manifesto.ingresso}" (deve essere un percorso relativo dentro il progetto, senza "..")`,
      null, nomeFile);
  // come importa (D-28): l'ingresso e' un file .dante, estensione
  // case-insensitive
  if (!/\.dante$/i.test(manifesto.ingresso))
    throw erroreManifesto(
      `ingresso non valido: "${manifesto.ingresso}" (deve essere un file .dante, come per importa)`,
      null, nomeFile);
  // D-12: git/revisione finiscono come argomenti di git: niente opzioni
  for (const dep of manifesto.dipendenze) {
    if (dep.git && (dep.git.startsWith('-') || /[\s\u0000-\u001f]/.test(dep.git)))
      throw erroreManifesto(
        `dipendenza "${dep.nome}": git non valido: "${dep.git}" (un URL o percorso non inizia con "-" e non contiene spazi)`,
        null, nomeFile);
    if (dep.revisione &&
        (dep.revisione.startsWith('-') || /[\s\u0000-\u001f]/.test(dep.revisione)))
      throw erroreManifesto(
        `dipendenza "${dep.nome}": revisione non valida: "${dep.revisione}" (un commit, tag o branch non inizia con "-" e non contiene spazi)`,
        null, nomeFile);
  }
  return manifesto;
}

// cerca dante.toml salendo da dirInizio; restituisce { dir, manifesto } o null
function trovaManifesto(dirInizio) {
  const fs = fsNode(), path = pathNode();
  if (!fs || !path || !dirInizio) return null;
  let dir = path.resolve(dirInizio);
  for (;;) {
    const file = path.join(dir, 'dante.toml');
    if (fs.existsSync(file))
      return { dir, manifesto: leggiManifesto(fs.readFileSync(file, 'utf8'), file) };
    const genitore = path.dirname(dir);
    if (genitore === dir) return null;
    dir = genitore;
  }
}

// impronta SHA-256 di TUTTI i file regolari di una dipendenza locale
// (ricorsiva, percorsi relativi ordinati; D-05: anche asset non-.dante,
// cosi' modificarli rompe la verifica del blocco). Fine-riga
// normalizzati solo per i .dante (CRLF/CR -> LF, stessa impronta su
// ogni OS); gli altri file entrano con i byte grezzi. I symlink non
// vengono seguiti: entra il percorso bersaglio (contenimento D-13).
function improntaDipendenza(dir) {
  const fs = fsNode(), path = pathNode();
  const crypto = require('crypto');
  const hash = crypto.createHash('sha256');
  const visita = (corrente, prefisso) => {
    const voci = fs.readdirSync(corrente, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const voce of voci) {
      if (voce.name === '.git' || voce.name === '.dante') continue;
      const relativo = prefisso ? `${prefisso}/${voce.name}` : voce.name;
      const percorso = path.join(corrente, voce.name);
      if (voce.isSymbolicLink()) {
        hash.update(`collegamento:${relativo}\n`);
        hash.update(fs.readlinkSync(percorso));
        hash.update('\n');
      } else if (voce.isDirectory()) {
        hash.update(`cartella:${relativo}\n`);
        visita(percorso, relativo);
      } else if (voce.isFile()) {
        hash.update(`file:${relativo}\n`);
        const contenuto = fs.readFileSync(percorso);
        if (voce.name.endsWith('.dante'))
          hash.update(contenuto.toString('latin1')
            .replace(/\r\n?/g, '\n'), 'latin1');
        else hash.update(contenuto);
        hash.update('\n');
      } else {
        hash.update(`altro:${relativo}\n`);
      }
    }
  };
  visita(dir, '');
  return hash.digest('hex');
}

function git(dir, argomenti) {
  const { spawnSync } = require('child_process');
  const r = spawnSync('git', argomenti, { cwd: dir, encoding: 'utf8' });
  if (r.error)
    throw new ErroreDante(
      'git non trovato: serve per le dipendenze git (installa git o usa dipendenze con percorso)',
      null, null, 'dante.dipendenze');
  return r;
}

// D-02: confronto URL git. I percorsi locali git li salva assoluti in
// origin, quindi si confrontano risolti; gli URL remoti alla lettera
// (a meno dello slash finale).
function percorsoLocaleGit(valore) {
  return !/^[a-z][a-z0-9+.-]*:\/\//i.test(valore) &&
    !/^[^/@]+@[^/:]+:/.test(valore);
}
function stessaOrigineGit(path, dirProgetto, a, b) {
  if (!a || !b) return false;
  if (percorsoLocaleGit(a) && percorsoLocaleGit(b))
    return path.resolve(dirProgetto, a) === path.resolve(dirProgetto, b);
  return a.replace(/\/+$/, '') === b.replace(/\/+$/, '');
}

// un commit è "in" un repository se è raggiungibile dai riferimenti
// scaricati da origin (rami remoti o tag), non solo presente in locale
function raggiungibileDaOrigin(dir, commit) {
  if (!commit) return false;
  const riferimenti = git(dir, ['for-each-ref',
    '--format=%(objectname)', 'refs/remotes/origin', 'refs/tags'])
    .stdout.split('\n').map((r) => r.trim()).filter(Boolean);
  return riferimenti.some((riferimento) =>
    git(dir, ['merge-base', '--is-ancestor', commit, riferimento]).status === 0);
}

// Risolve le dipendenze del progetto in dirProgetto.
// opzioni.installa: clona/aggiorna le dipendenze git in .dante/dipendenze/.
// Senza installa non tocca la rete: percorso locale sempre, git solo se già
// presente. Restituisce { manifesto, dipendenze: [{nome, tipo, dir, ...}],
// blocco } dove blocco è il contenuto da scrivere in dante.blocco.
function risolviDipendenze(dirProgetto, opzioni = {}) {
  const fs = fsNode(), path = pathNode();
  const fileManifesto = path.join(dirProgetto, 'dante.toml');
  if (!fs.existsSync(fileManifesto))
    throw new ErroreDante(
      `nessun dante.toml in ${dirProgetto}: crea il progetto con "dante nuovo <nome>" o aggiungi il manifesto`,
      null, null, 'dante.manifesto');
  const manifesto = leggiManifesto(fs.readFileSync(fileManifesto, 'utf8'), fileManifesto);
  const dipendenze = [];
  for (const dep of manifesto.dipendenze) {
    if (dep.percorso) {
      const dir = path.resolve(dirProgetto, dep.percorso);
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory())
        throw new ErroreDante(
          `dipendenza "${dep.nome}": cartella non trovata: ${dir} (percorso "${dep.percorso}" in dante.toml)`,
          null, null, 'dante.dipendenze');
      dipendenze.push({
        nome: dep.nome, tipo: 'percorso', dir, percorso: dep.percorso,
        impronta: improntaDipendenza(dir),
      });
    } else {
      const dir = path.join(dirProgetto, '.dante', 'dipendenze', dep.nome);
      let urlCambiata = false;
      if (!fs.existsSync(path.join(dir, '.git'))) {
        if (!opzioni.installa)
          throw new ErroreDante(
            `dipendenza git "${dep.nome}" non installata: esegui "dante installa" (la scarica in .dante/dipendenze/${dep.nome})`,
            null, null, 'dante.dipendenze');
        fs.mkdirSync(path.dirname(dir), { recursive: true });
        // D-12: "--" separa le opzioni da URL e destinazione
        const clone = git(dirProgetto, ['clone', '--quiet', '--', dep.git, dir]);
        if (clone.status !== 0)
          throw new ErroreDante(
            `dipendenza "${dep.nome}": git clone fallito da ${dep.git}: ${(clone.stderr || '').trim()}`,
            null, null, 'dante.dipendenze');
      } else {
        // D-02: l'URL in dante.toml deve coincidere con origin del clone,
        // altrimenti il blocco certificherebbe URL nuovo + commit vecchio
        const origine = git(dir, ['remote', 'get-url', 'origin']);
        const urlOrigine = origine.status === 0 ? origine.stdout.trim() : null;
        if (!stessaOrigineGit(path, dirProgetto, urlOrigine, dep.git)) {
          if (!opzioni.installa)
            throw new ErroreDante(
              `dipendenza "${dep.nome}": l'URL git in dante.toml (${dep.git}) è diversa da quella installata (${urlOrigine || 'nessuna origin'}): esegui "dante installa" per aggiornarla`,
              null, null, 'dante.dipendenze');
          urlCambiata = true;
          // percorso locale: origin va assoluta, fetch gira nel clone
          const urlNuova = percorsoLocaleGit(dep.git)
            ? path.resolve(dirProgetto, dep.git) : dep.git;
          const imposta = urlOrigine
            ? git(dir, ['remote', 'set-url', 'origin', urlNuova])
            : git(dir, ['remote', 'add', 'origin', urlNuova]);
          const fetch = imposta.status === 0
            ? git(dir, ['fetch', '--quiet', '--prune', '--prune-tags', 'origin']) : imposta;
          if (fetch.status !== 0)
            throw new ErroreDante(
              `dipendenza "${dep.nome}": non riesco ad aggiornare il clone da ${dep.git}: ${(fetch.stderr || '').trim()}`,
              null, null, 'dante.dipendenze');
        }
      }
      if (urlCambiata && dep.revisione) {
        // il commit deve esistere nel NUOVO repository: gli oggetti del
        // vecchio clone restano in locale, quindi si verifica che la
        // revisione sia raggiungibile dai riferimenti appena scaricati
        const risolta = git(dir, ['rev-parse', '--verify', '--quiet',
          `origin/${dep.revisione}^{commit}`]);
        const commit = risolta.status === 0 ? risolta.stdout.trim()
          : (git(dir, ['rev-parse', '--verify', '--quiet',
              `${dep.revisione}^{commit}`]).stdout || '').trim();
        const raggiungibile = raggiungibileDaOrigin(dir, commit);
        if (!raggiungibile)
          throw new ErroreDante(
            `dipendenza "${dep.nome}": revisione ${dep.revisione} non trovata in ${dep.git} (URL cambiata in dante.toml): aggiorna anche la revisione o ripristina l'URL`,
            null, null, 'dante.dipendenze');
      }
      if (!dep.revisione && opzioni.installa && (urlCambiata ||
          !raggiungibileDaOrigin(dir,
            git(dir, ['rev-parse', 'HEAD']).stdout.trim()))) {
        // senza revisione: HEAD deve diventare quello del nuovo origin,
        // non restare il commit del vecchio repository (anche dopo un
        // cambio URL fallito a metà, con origin già aggiornata)
        const testa = git(dir, ['remote', 'set-head', 'origin', '--auto']);
        const checkout = testa.status === 0
          ? git(dir, ['checkout', '--quiet', 'origin/HEAD', '--']) : testa;
        if (checkout.status !== 0)
          throw new ErroreDante(
            `dipendenza "${dep.nome}": non riesco a passare al ramo principale di ${dep.git}: ${(checkout.stderr || '').trim()}`,
            null, null, 'dante.dipendenze');
      }
      if (dep.revisione) {
        const attuale = git(dir, ['rev-parse', 'HEAD']).stdout.trim();
        if (urlCambiata || (attuale !== dep.revisione && !attuale.startsWith(dep.revisione))) {
          if (!opzioni.installa)
            throw new ErroreDante(
              `dipendenza "${dep.nome}": è al commit ${attuale.slice(0, 12)} ma dante.toml chiede ${dep.revisione}: esegui "dante installa"`,
              null, null, 'dante.dipendenze');
          const remota = urlCambiata && git(dir, ['rev-parse', '--verify',
            '--quiet', `origin/${dep.revisione}^{commit}`]).status === 0;
          const bersaglio = remota ? `origin/${dep.revisione}` : dep.revisione;
          let checkout = git(dir, ['checkout', '--quiet', bersaglio, '--']);
          if (checkout.status !== 0) {
            git(dir, ['fetch', '--quiet', 'origin']);
            checkout = git(dir, ['checkout', '--quiet', bersaglio, '--']);
          }
          if (checkout.status !== 0)
            throw new ErroreDante(
              `dipendenza "${dep.nome}": revisione ${dep.revisione} non trovata in ${dep.git}`,
              null, null, 'dante.dipendenze');
        }
      }
      const revisione = git(dir, ['rev-parse', 'HEAD']).stdout.trim();
      // D-02: mai bloccare URL + commit che in quel repository non esiste
      // (es. clone rimasto al commit del vecchio URL dopo un cambio)
      if (!raggiungibileDaOrigin(dir, revisione))
        throw new ErroreDante(
          `dipendenza "${dep.nome}": il clone è al commit ${revisione.slice(0, 12)}, che non risulta in ${dep.git}: aggiorna revisione/URL in dante.toml ed esegui "dante installa" (o rimuovi .dante/dipendenze/${dep.nome} e reinstalla)`,
          null, null, 'dante.dipendenze');
      dipendenze.push({
        nome: dep.nome, tipo: 'git', dir, git: dep.git, revisione,
      });
    }
  }
  const blocco = {
    versione: 1,
    progetto: manifesto.nome,
    dipendenze: dipendenze.map((d) => d.tipo === 'percorso'
      ? { nome: d.nome, tipo: 'percorso', percorso: d.percorso, impronta: d.impronta }
      : { nome: d.nome, tipo: 'git', git: d.git, revisione: d.revisione }),
  };
  return { manifesto, dipendenze, blocco };
}

function scriviBlocco(dirProgetto, blocco) {
  const fs = fsNode(), path = pathNode();
  const file = path.join(dirProgetto, 'dante.blocco');
  fs.writeFileSync(file, JSON.stringify(blocco, null, 2) + '\n');
  return file;
}

// se dante.blocco esiste, deve coincidere col manifesto e con le
// dipendenze risolte (D-22: progetto, formato, dipendenze extra o
// mancanti, tipi e campi incoerenti = errore italiano, mai esecuzione
// con un blocco che non descrive questo progetto)
function verificaBlocco(dirProgetto, risoluzione) {
  const fs = fsNode(), path = pathNode();
  const file = path.join(dirProgetto, 'dante.blocco');
  if (!fs.existsSync(file)) return false;
  let blocco;
  try { blocco = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch {
    throw new ErroreDante(
      'dante.blocco non è JSON valido: rigeneralo con "dante installa"',
      null, null, 'dante.dipendenze');
  }
  const invalido = (dettaglio) => new ErroreDante(
    `dante.blocco non è valido: ${dettaglio}; rigeneralo con "dante installa"`,
    null, null, 'dante.dipendenze');
  if (!blocco || typeof blocco !== 'object' || Array.isArray(blocco) ||
      !Array.isArray(blocco.dipendenze) ||
      blocco.dipendenze.some((d) => !d || typeof d !== 'object' ||
        typeof d.nome !== 'string'))
    throw invalido('serve un oggetto JSON con "dipendenze" come lista');
  if (blocco.versione !== 1)
    throw invalido(`"versione" deve essere 1, non ${JSON.stringify(blocco.versione)}`);
  const nomeProgetto = risoluzione.manifesto && risoluzione.manifesto.nome;
  if (blocco.progetto !== nomeProgetto)
    throw invalido(
      `"progetto" è ${JSON.stringify(blocco.progetto)} ma dante.toml dice "${nomeProgetto}"`);
  const chiaviExtra = Object.keys(blocco)
    .filter((k) => !['versione', 'progetto', 'dipendenze'].includes(k));
  if (chiaviExtra.length)
    throw invalido(`chiavi sconosciute: ${chiaviExtra.join(', ')}`);
  const attese = new Map();
  for (const d of blocco.dipendenze) {
    if (attese.has(d.nome))
      throw invalido(`dipendenza "${d.nome}" ripetuta`);
    attese.set(d.nome, d);
  }
  const risolte = new Map(risoluzione.dipendenze.map((d) => [d.nome, d]));
  for (const nome of attese.keys())
    if (!risolte.has(nome))
      throw new ErroreDante(
        `dante.blocco blocca la dipendenza "${nome}", che non è in dante.toml: esegui "dante installa" per rigenerarlo`,
        null, null, 'dante.dipendenze');
  for (const dep of risoluzione.dipendenze) {
    const attesa = attese.get(dep.nome);
    if (!attesa)
      throw new ErroreDante(
        `dipendenza "${dep.nome}" non è in dante.blocco: esegui "dante installa" per bloccarla`,
        null, null, 'dante.dipendenze');
    if (attesa.tipo !== dep.tipo)
      throw invalido(
        `dipendenza "${dep.nome}": "tipo" è ${JSON.stringify(attesa.tipo)} ma dante.toml la dichiara "${dep.tipo}"`);
    if (dep.tipo === 'percorso') {
      if (attesa.percorso !== dep.percorso)
        throw new ErroreDante(
          `dipendenza "${dep.nome}": percorso in dante.blocco (${JSON.stringify(attesa.percorso)}) diverso da dante.toml ("${dep.percorso}"): esegui "dante installa"`,
          null, null, 'dante.dipendenze');
      if (typeof attesa.impronta !== 'string' ||
          !/^[0-9a-f]{64}$/.test(attesa.impronta))
        throw invalido(`dipendenza "${dep.nome}": "impronta" deve essere SHA-256 esadecimale`);
      if (attesa.impronta !== dep.impronta)
        throw new ErroreDante(
          `dipendenza "${dep.nome}" cambiata rispetto a dante.blocco (impronta diversa): se il cambiamento è voluto, esegui "dante installa"`,
          null, null, 'dante.dipendenze');
    } else {
      if (typeof attesa.git !== 'string' || typeof attesa.revisione !== 'string')
        throw invalido(`dipendenza "${dep.nome}": servono "git" e "revisione" come testi`);
      if (attesa.git !== dep.git)
        throw new ErroreDante(
          `dipendenza "${dep.nome}": l'URL git in dante.toml (${dep.git}) è diversa da quella in dante.blocco (${attesa.git}): esegui "dante installa"`,
          null, null, 'dante.dipendenze');
      if (attesa.revisione !== dep.revisione)
        throw new ErroreDante(
          `dipendenza "${dep.nome}" al commit ${dep.revisione.slice(0, 12)} ma dante.blocco blocca ${attesa.revisione.slice(0, 12)}: esegui "dante installa"`,
          null, null, 'dante.dipendenze');
    }
  }
  return true;
}

module.exports = {
  leggiManifesto, trovaManifesto, risolviDipendenze,
  scriviBlocco, verificaBlocco, improntaDipendenza,
};

});
__danteDefinisci("src/moduli.js", function (module, exports, require) {
'use strict';
// Moduli e import (0.6, alias Milestone D): `importa "file.dante"` a primo
// livello, percorso relativo al file che importa. Solo le dichiarazioni
// `pubblica` di un modulo sono visibili fuori; le altre sono private e
// rinominate internamente (modulo.nome) così non collidono né si vedono:
// nominare un privato indovinando il prefisso (modulo.Tipo) è un errore,
// non un accesso (chiusura del leak §3.4 della proposta D).
// Import piatto (come sempre): i nomi pubblici entrano nello spazio del
// file che importa, transitivamente attraverso gli import piatti; due
// nomi piatti uguali da moduli diversi nello stesso file sono un errore.
// Import con alias: `importa "file.dante" come nome` NON mette i nomi
// nello spazio piatto; si usano qualificati (nome.funzione(),
// nome.Struttura(...), nome.Enum.Variante, nome.costante, tipo
// nome.Struttura), così le collisioni si evitano. `pubblica importa`
// ri-esporta: piatto ri-esporta i nomi, `come nome` ri-esporta il
// namespace (altro.nome.funzione()).
// Internamente un nome pubblico resta senza prefisso solo se il modulo
// è raggiungibile dal programma principale con soli import piatti
// (comportamento e stampa dei tipi invariati); altrimenti è
// prefisso.nome, così moduli incapsulati da un alias non collidono con
// lo spazio piatto. Ogni file si carica una volta sola, i cicli sono un
// errore, il codice di primo livello di un modulo gira prima di quello
// di chi lo importa, in ordine di import.
const { ErroreDante } = require('./errori.js');
const { analizzaSintassi } = require('./parser.js');
const { trovaManifesto } = require('./progetto.js');

function fsNode() {
  try { return require('fs'); } catch { return null; }
}
function pathNode() {
  try { return require('path'); } catch { return null; }
}

const TIPI_BASE = new Set(['numero', 'testo', 'booleano', 'niente',
  'lista', 'dizionario', 'esito', 'forse']);

function dichiarazioniModulo(istruzioni) {
  const decl = [];
  for (const istr of istruzioni) {
    if (['funzione', 'struttura', 'enumerazione'].includes(istr.tipo))
      decl.push({ nome: istr.nome, tipo: istr.tipo, pubblica: !!istr.pubblica, costante: false, nodo: istr });
    else if (istr.tipo === 'assegna' && istr.nome && istr.operatore === '=' &&
             !decl.some((d) => d.nome === istr.nome))
      decl.push({ nome: istr.nome, tipo: 'variabile', pubblica: !!istr.pubblica, costante: !!istr.costante, nodo: istr });
  }
  return decl;
}
// tutte le globali di un file (anche dichiarate in rami/cicli di primo
// livello): nome -> { costante, nodo }
function globaliModulo(istruzioni, mappa = new Map()) {
  const segna = (nome, nodo, costante = false) => {
    if (!nome || nome === '_') return;
    if (!mappa.has(nome)) mappa.set(nome, { costante, nodo });
    else if (costante) mappa.get(nome).costante = true;
  };
  for (const istr of istruzioni) {
    if (istr.tipo === 'funzione') continue;
    if (istr.tipo === 'assegna' && istr.nome) segna(istr.nome, istr, !!istr.costante);
    if (istr.tipo === 'per') segna(istr.variabile, istr);
    if (istr.tipo === 'scegli') {
      for (const caso of istr.casi) {
        if (caso.modello.nome) segna(caso.modello.nome, caso.modello);
        (caso.modello.nomi || []).forEach((n) => segna(n, caso.modello));
        globaliModulo(caso.corpo, mappa);
      }
    }
    if (istr.rami) istr.rami.forEach((r) => globaliModulo(r.corpo, mappa));
    if (istr.altrimenti && Array.isArray(istr.altrimenti)) globaliModulo(istr.altrimenti, mappa);
    if (istr.corpo) globaliModulo(istr.corpo, mappa);
  }
  return mappa;
}
// nomi locali di una funzione con il loro ruolo (per ombre e conflitti
// con nomi importati piatti / alias)
// Globale systems: stato kernel riassegnabile (tipo fisso/puntatore/
// booleano, annotato o inferito da conversione/letterale).
function eGlobaleSystems(voce) {
  if (!voce || voce.tipo !== 'variabile' || voce.costante || !voce.nodo) return false;
  const t = voce.nodo.tipoDichiarato;
  if (t) return /^(u8|u16|u32|u64|i8|i16|i32|i64|usize|isize|booleano)$/.test(t) ||
    t.startsWith('puntatore[');
  const v = voce.nodo.valore;
  return !!(v && ((v.tipo === 'chiamata' &&
    /^(u8|u16|u32|u64|i8|i16|i32|i64|usize|isize)$/.test(v.nome)) ||
    (v.tipo === 'letterale' && typeof v.valore === 'boolean')));
}

function localiFunzione(fn) {
  const dettaglio = { nomi: new Set(), parametri: [], assegnazioni: [], cicli: [], catture: [] };
  const segna = (elenco, nome, nodo) => {
    if (!nome || nome === '_') return;
    dettaglio.nomi.add(nome);
    elenco.push({ nome, nodo });
  };
  fn.parametri.forEach((p) => segna(dettaglio.parametri, p.nome, p));
  const visita = (istruzioni) => {
    for (const istr of istruzioni) {
      if (istr.tipo === 'assegna' && istr.nome) segna(dettaglio.assegnazioni, istr.nome, istr);
      if (istr.tipo === 'per') segna(dettaglio.cicli, istr.variabile, istr);
      if (istr.tipo === 'scegli') {
        for (const caso of istr.casi) {
          if (caso.modello.nome) segna(dettaglio.catture, caso.modello.nome, caso.modello);
          (caso.modello.nomi || []).forEach((n) => segna(dettaglio.catture, n, caso.modello));
        }
      }
      if (istr.rami) istr.rami.forEach((r) => visita(r.corpo));
      if (istr.altrimenti && Array.isArray(istr.altrimenti)) visita(istr.altrimenti);
      if (istr.corpo && istr.tipo !== 'funzione') visita(istr.corpo);
      if (istr.casi) istr.casi.forEach((c) => visita(c.corpo));
    }
  };
  visita(fn.corpo);
  return dettaglio;
}

// Cartelle candidate della libreria standard (0.8): importa "std/testo.dante"
// si risolve in <libreria>/testo.dante. Ordine: DANTE_LIBRERIA, libreria/
// accanto al bundle dante.js, libreria/ alla radice del repo (src/).
function radiciLibreria(opzioni, istr) {
  const path = pathNode();
  if (!path) return [];
  if (opzioni.libreriaStd) return [opzioni.libreriaStd];
  const daAmbiente = typeof process !== 'undefined' && process.env
    ? process.env.DANTE_LIBRERIA : null;
  if (daAmbiente !== undefined && daAmbiente !== null) {
    // D-26: DANTE_LIBRERIA impostata e' autorevole: se non e' una
    // cartella esistente e' un errore italiano, non un fallback
    // silenzioso alla libreria del bundle
    const fs = fsNode();
    let valida = false;
    try { valida = !!fs && fs.statSync(daAmbiente).isDirectory(); }
    catch { valida = false; }
    if (!valida)
      throw new ErroreDante(
        `DANTE_LIBRERIA non valida: "${daAmbiente}" non è una cartella esistente (correggila o rimuovila per usare la libreria standard inclusa)`,
        istr && istr.span);
    return [daAmbiente];
  }
  const radici = [];
  if (typeof __dirname !== 'undefined') {
    radici.push(path.join(__dirname, 'libreria'));
    radici.push(path.join(__dirname, '..', 'libreria'));
  }
  return radici;
}

// Carica sorgente + moduli importati e restituisce le istruzioni unite
// (moduli prima, in ordine di dipendenza), con metadatiModuli allegati
// per il linter (origineStd, usi transitivi, usi di primitive interne).
// opzioni.leggiFile(percorso) può sostituire la lettura da disco (test);
// senza file system (playground) importa dà un errore italiano chiaro.
// Percorsi speciali (0.8): "std/<modulo>.dante" dalla libreria standard
// e "<nome-dipendenza>/<modulo>.dante" da dante.toml (src/progetto.js).
function caricaProgramma(sorgente, nomeFile, opzioni = {}) {
  const istruzioni = analizzaSintassi(sorgente, nomeFile);
  const fs = fsNode();
  const path = pathNode();
  const filePrincipale = nomeFile && path ? path.resolve(nomeFile) : nomeFile;
  const principale = creaRecord({
    percorso: filePrincipale || null,
    canonico: filePrincipale || '<principale>',
    istruzioni, principale: true, origineStd: false,
  });
  if (!istruzioni.some((i) => i.tipo === 'importa')) {
    istruzioni.metadatiModuli = {
      principale: infoRecord(principale), moduli: [],
      usiTransitivi: [], usiPrimitive: [],
    };
    return istruzioni;
  }
  const leggiFile = opzioni.leggiFile || ((percorso) => {
    if (!fs) return null;
    return fs.readFileSync(percorso, 'utf8');
  });
  const records = new Map(); // canonico -> record modulo
  const ordinePost = []; // moduli in ordine di dipendenza
  const prefissiUsati = new Set();
  const manifesti = new Map();

  function creaRecord({ percorso, canonico, istruzioni: istrs, principale: ePrincipale, origineStd }) {
    const dichiarazioni = new Map();
    for (const decl of dichiarazioniModulo(istrs))
      if (!dichiarazioni.has(decl.nome)) dichiarazioni.set(decl.nome, decl);
    const globali = globaliModulo(istrs);
    const nomiPubblici = new Set(
      [...dichiarazioni.values()].filter((d) => d.pubblica).map((d) => d.nome));
    const privati = new Map(); // nome -> { tipo, costante, nodo }
    for (const decl of dichiarazioni.values())
      if (!decl.pubblica) privati.set(decl.nome, decl);
    for (const [nome, info] of globali)
      if (!nomiPubblici.has(nome) && !privati.has(nome))
        privati.set(nome, { nome, tipo: 'variabile', pubblica: false, costante: info.costante, nodo: info.nodo });
    return {
      percorso, canonico, istruzioni: istrs, principale: !!ePrincipale,
      origineStd: !!origineStd, percorsoStd: null, percorsoDipendenza: null,
      dichiarazioni, globali, privati,
      importazioni: [], esportazioni: new Map(), aliasEsportati: new Map(),
      prefisso: null, espostoPiatto: false, interni: new Map(), scope: null,
      usiTransitivi: [], usiPrimitive: [],
    };
  }
  function infoRecord(record) {
    return {
      percorso: record.percorso, prefisso: record.prefisso,
      principale: record.principale, origineStd: record.origineStd,
      importazioni: record.importazioni.map((e) => ({
        percorso: e.scritto, alias: e.alias, pubblica: e.pubblica,
        modulo: e.a ? e.a.percorso : null,
        origineStd: e.a ? e.a.origineStd : false,
      })),
      esportazioni: [...record.esportazioni.keys()],
      aliasEsportati: [...record.aliasEsportati.keys()],
    };
  }
  const base = (percorso) => (percorso && path ? path.basename(percorso) : 'modulo');
  const internoVoce = (voce) => voce.origine.interni.get(voce.nome) || voce.nome;
  const chiaveVoce = (voce) => `${voce.origine.canonico}:${voce.nome}`;

  // D-13: contenimento sul percorso reale: un symlink dentro la
  // dipendenza (o la libreria) non può puntare fuori
  function dentroReale(dirBase, candidato) {
    if (!fs || !fs.existsSync(candidato)) return true;
    try {
      const baseReale = fs.realpathSync(dirBase);
      const reale = fs.realpathSync(candidato);
      return reale.startsWith(baseReale + path.sep);
    } catch { return true; }
  }
  // risolve il percorso scritto in importa: { percorso, tipo, scritto }
  // tipo: 'std' (flag origineStd), 'dipendenza' o 'locale'
  function risolviImport(istr, fileCorrente) {
    const scritto = istr.percorso.replace(/\\/g, '/');
    if (scritto.startsWith('std/')) {
      const resto = scritto.slice(4);
      for (const radice of radiciLibreria(opzioni, istr)) {
        const candidato = path.resolve(radice, resto);
        if (!candidato.startsWith(path.resolve(radice) + path.sep)) break;
        if (fs && fs.existsSync(candidato)) {
          if (!dentroReale(radice, candidato))
            throw new ErroreDante(
              `import fuori dalla libreria standard: "${scritto}"`, istr.span);
          return { percorso: candidato, tipo: 'std', scritto };
        }
        if (!fs) return { percorso: candidato, tipo: 'std', scritto };
      }
      throw new ErroreDante(
        `modulo della libreria standard non trovato: "${scritto}" (moduli: std/file.dante, std/testo.dante, std/matematica.dante, std/collezioni.dante, std/tempo.dante, std/json.dante, std/csv.dante, std/processo.dante; cercato in ${radiciLibreria(opzioni, istr).join(', ') || 'nessuna cartella libreria'})`,
        istr.span);
    }
    if (!fileCorrente)
      throw new ErroreDante(
        '"importa" funziona solo eseguendo un file .dante da terminale: nel playground i moduli non sono disponibili',
        istr.span);
    const primoSegmento = scritto.split('/')[0];
    if (scritto.includes('/') && !scritto.startsWith('.')) {
      const dirCorrente = path.dirname(fileCorrente);
      if (!manifesti.has(dirCorrente)) manifesti.set(dirCorrente, trovaManifesto(dirCorrente));
      const trovato = manifesti.get(dirCorrente);
      const dep = trovato && trovato.manifesto.dipendenze.find((d) => d.nome === primoSegmento);
      if (dep) {
        const dirDep = dep.percorso
          ? path.resolve(trovato.dir, dep.percorso)
          : path.join(trovato.dir, '.dante', 'dipendenze', dep.nome);
        const candidato = path.resolve(dirDep, scritto.slice(primoSegmento.length + 1));
        if (!candidato.startsWith(dirDep + path.sep) ||
            !dentroReale(dirDep, candidato))
          throw new ErroreDante(
            `import fuori dalla dipendenza "${dep.nome}": "${scritto}"`, istr.span);
        if (!dep.percorso && fs && !fs.existsSync(dirDep))
          throw new ErroreDante(
            `dipendenza git "${dep.nome}" non installata: esegui "dante installa" nella cartella del progetto`,
            istr.span);
        return { percorso: candidato, tipo: 'dipendenza', scritto };
      }
    }
    return { percorso: path.resolve(path.dirname(fileCorrente), scritto), tipo: 'locale', scritto };
  }

  // scoperta del grafo: ogni file letto e analizzato una volta sola;
  // prefisso assegnato in post-ordine (come prima degli alias)
  function scopri(record, catena) {
    for (const istr of record.istruzioni) {
      if (istr.tipo !== 'importa') continue;
      if (!path)
        throw new ErroreDante(
          '"importa" funziona solo eseguendo un file .dante da terminale: nel playground i moduli non sono disponibili',
          istr.span);
      if (!/\.dante$/i.test(istr.percorso.replace(/\\/g, '/')))
        throw new ErroreDante(
          `importa accetta solo file .dante: "${istr.percorso}" non lo è (rinomina il modulo in .dante o correggi il percorso)`,
          istr.span);
      const risolto = risolviImport(istr, record.percorso);
      let canonico = risolto.percorso;
      try { if (fs) canonico = fs.realpathSync(risolto.percorso); } catch { /* sotto: errore chiaro */ }
      if (catena.some((r) => r.canonico === canonico))
        throw new ErroreDante(
          `import circolare: ${[...catena.map((r) => base(r.percorso)), base(risolto.percorso)].join(' importa ')}: i moduli non possono importarsi a vicenda`,
          istr.span);
      const arco = {
        istr, da: record, a: null, alias: istr.alias || null,
        pubblica: !!istr.pubblica, scritto: istr.percorso,
        tipoRisoluzione: risolto.tipo,
      };
      record.importazioni.push(arco);
      if (records.has(canonico)) {
        arco.a = records.get(canonico);
      } else {
        let testoModulo;
        try {
          testoModulo = leggiFile(risolto.percorso);
        } catch (e) {
          if (e && e.code === 'ENOENT')
            throw new ErroreDante(
              `modulo non trovato: "${istr.percorso}" (cercato in ${path.dirname(risolto.percorso)})`, istr.span);
          throw new ErroreDante(`non riesco a leggere il modulo "${istr.percorso}": ${e.message}`, istr.span);
        }
        if (testoModulo === null || testoModulo === undefined)
          throw new ErroreDante(
            '"importa" funziona solo eseguendo un file .dante da terminale: nel playground i moduli non sono disponibili',
            istr.span);
        const modulo = creaRecord({
          percorso: risolto.percorso, canonico,
          istruzioni: analizzaSintassi(testoModulo, risolto.percorso),
          principale: false, origineStd: risolto.tipo === 'std',
        });
        records.set(canonico, modulo);
        arco.a = modulo;
        scopri(modulo, [...catena, modulo]);
        let prefisso = base(risolto.percorso).replace(/\.dante$/i, '')
          .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9_]/g, '_');
        if (prefissiUsati.has(prefisso)) {
          let n = 2;
          while (prefissiUsati.has(prefisso + n)) n++;
          prefisso = prefisso + n;
        }
        prefissiUsati.add(prefisso);
        modulo.prefisso = prefisso;
        ordinePost.push(modulo);
      }
      if (risolto.tipo === 'std') {
        arco.a.origineStd = true;
        if (!arco.a.percorsoStd) arco.a.percorsoStd = risolto.scritto;
      }
      if (risolto.tipo === 'dipendenza' && !arco.a.percorsoDipendenza)
        arco.a.percorsoDipendenza = risolto.scritto;
    }
  }
  principale.prefisso = base(filePrincipale).replace(/\.dante$/i, '')
    .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9_]/g, '_') || 'principale';
  scopri(principale, [principale]);
  const tutti = [principale, ...ordinePost];

  // origineStd si propaga agli import locali di un modulo std (helper
  // della libreria): il flag viene dal caricamento via std/, mai dal
  // percorso scritto nel sorgente utente
  for (let cambiato = true; cambiato;) {
    cambiato = false;
    for (const record of tutti) {
      if (!record.origineStd) continue;
      for (const arco of record.importazioni)
        if (arco.tipoRisoluzione === 'locale' && arco.a && !arco.a.origineStd) {
          arco.a.origineStd = true;
          cambiato = true;
        }
    }
  }
  // esposto piatto: raggiungibile dal principale con soli import piatti
  {
    const visitati = new Set();
    const visita = (record) => {
      for (const arco of record.importazioni) {
        if (arco.alias || !arco.a) continue;
        arco.a.espostoPiatto = true;
        if (!visitati.has(arco.a.canonico)) {
          visitati.add(arco.a.canonico);
          visita(arco.a);
        }
      }
    };
    visita(principale);
  }
  // nomi interni
  for (const record of tutti) {
    const nomi = new Set([...record.dichiarazioni.keys(), ...record.globali.keys()]);
    for (const nome of nomi) {
      const decl = record.dichiarazioni.get(nome);
      const pubblica = !!(decl && decl.pubblica);
      record.interni.set(nome,
        record.principale || (pubblica && record.espostoPiatto)
          ? nome
          : `${record.prefisso}.${nome}`);
    }
  }
  // esportazioni (proprie pubbliche + ri-esportazioni), in post-ordine
  for (const record of ordinePost) {
    for (const decl of record.dichiarazioni.values())
      if (decl.pubblica)
        record.esportazioni.set(decl.nome, {
          nome: decl.nome, tipo: decl.tipo, costante: decl.costante,
          pubblica: true, proprio: true, origine: record, nodo: decl.nodo,
        });
    for (const arco of record.importazioni) {
      if (!arco.pubblica || !arco.a) continue;
      if (arco.alias) {
        const esistente = record.aliasEsportati.get(arco.alias);
        if (esistente && esistente.target !== arco.a)
          throw new ErroreDante(
            `l'alias "${arco.alias}" è ri-esportato da due moduli diversi in ${base(record.percorso)}: scegli un altro alias`,
            arco.istr.span);
        if (record.esportazioni.has(arco.alias))
          throw new ErroreDante(
            `l'alias ri-esportato "${arco.alias}" collide con il nome pubblico "${arco.alias}" di ${base(record.percorso)}: scegli un altro alias`,
            arco.istr.span);
        record.aliasEsportati.set(arco.alias, { target: arco.a, istr: arco.istr, da: record });
      } else {
        for (const voce of arco.a.esportazioni.values()) {
          const esistente = record.esportazioni.get(voce.nome);
          if (esistente && chiaveVoce(esistente) !== chiaveVoce(voce))
            throw new ErroreDante(
              `il nome pubblico "${voce.nome}" è esportato da due moduli (${base(esistente.origine.percorso)} e ${base(voce.origine.percorso)}): rinomina uno dei due oppure ri-esporta uno dei due con "pubblica importa ... come nome"`,
              (voce.nodo && voce.nodo.span) || arco.istr.span);
          if (record.aliasEsportati.has(voce.nome))
            throw new ErroreDante(
              `il nome ri-esportato "${voce.nome}" collide con l'alias ri-esportato "${voce.nome}" di ${base(record.percorso)}: scegli un altro alias`,
              arco.istr.span);
          if (!esistente)
            record.esportazioni.set(voce.nome, { ...voce, proprio: false, riesportata: true, via: record });
        }
        for (const [alias, info] of arco.a.aliasEsportati) {
          const esistente = record.aliasEsportati.get(alias);
          if (esistente && esistente.target !== info.target)
            throw new ErroreDante(
              `l'alias "${alias}" è ri-esportato da due moduli diversi in ${base(record.percorso)}: scegli un altro alias`,
              arco.istr.span);
          if (!esistente && !record.esportazioni.has(alias))
            record.aliasEsportati.set(alias, { ...info, via: record });
        }
      }
    }
  }

  // --- scope di un file: nomi piatti visibili, alias, privati importati
  function vocePropria(record, nome) {
    const decl = record.dichiarazioni.get(nome);
    const globale = record.globali.get(nome);
    return {
      nome, tipo: decl ? decl.tipo : 'variabile',
      costante: !!(decl ? decl.costante : globale && globale.costante),
      pubblica: !!(decl && decl.pubblica), proprio: true,
      origine: record, nodo: decl ? decl.nodo : globale && globale.nodo,
      diretta: true, via: null,
    };
  }
  function calcolaScope(record) {
    const nomiPiatti = new Map();
    const alias = new Map(); // alias -> { target, diretta, via, istr }
    const privati = new Map(); // nome -> { origine, tipo, costante }
    const segnaPrivati = (modulo) => {
      for (const [nome, info] of modulo.privati)
        if (!privati.has(nome))
          privati.set(nome, { origine: modulo, tipo: info.tipo, costante: info.costante });
    };
    const aggiungiVoce = (voceGrezza, diretta, via) => {
      // proprio = dichiarato in questo file (non nel modulo di origine)
      const voce = { ...voceGrezza, proprio: voceGrezza.origine === record };
      const esistente = nomiPiatti.get(voce.nome);
      if (!esistente) {
        nomiPiatti.set(voce.nome, { ...voce, diretta, via });
        return;
      }
      if (chiaveVoce(esistente) === chiaveVoce(voce)) {
        if (diretta && !esistente.diretta) {
          esistente.diretta = true;
          esistente.via = via;
        }
        return;
      }
      // un nome privato proprio fa ombra al nome piatto importato
      if (esistente.proprio && !esistente.pubblica && !record.principale) return;
      if (voce.proprio && !voce.pubblica && !record.principale) {
        nomiPiatti.set(voce.nome, { ...voce, diretta, via });
        return;
      }
      if (record.principale && (esistente.proprio || voce.proprio)) {
        const importata = esistente.proprio ? voce : esistente;
        throw new ErroreDante(
          `"${voce.nome}" è già importato da ${base(importata.origine.percorso)}: scegli un altro nome nel programma principale oppure importa il modulo con "come nome" e usalo qualificato`,
          ((esistente.proprio ? esistente.nodo : voce.nodo) || {}).span || null);
      }
      throw new ErroreDante(
        `il nome pubblico "${voce.nome}" è esportato da due moduli (${base(esistente.origine.percorso)} e ${base(voce.origine.percorso)}): rinomina uno dei due oppure importa uno dei due con "come nome" e usalo qualificato`,
        (voce.nodo && voce.nodo.span) || null);
    };
    const aggiungiAlias = (nomeAlias, target, diretta, via, istr) => {
      if (nomeAlias.startsWith('_'))
        throw new ErroreDante(
          `l'alias "${nomeAlias}" non è valido: i nomi con prefisso _ sono riservati alle primitive interne della libreria standard`,
          istr && istr.span);
      const esistente = alias.get(nomeAlias);
      if (esistente) {
        if (esistente.target !== target)
          throw new ErroreDante(
            `l'alias "${nomeAlias}" è già usato per il modulo ${base(esistente.target.percorso)}: scegli un altro alias per ${base(target.percorso)}`,
            istr && istr.span);
        if (diretta && !esistente.diretta) esistente.diretta = true;
        return;
      }
      alias.set(nomeAlias, { target, diretta, via, istr });
    };
    // nomi propri prima (i privati fanno ombra agli importati piatti)
    const nomiPropri = new Set([...record.dichiarazioni.keys(), ...record.globali.keys()]);
    for (const nome of nomiPropri) aggiungiVoce(vocePropria(record, nome), true, null);
    // chiusura piatta: esportazioni dirette + transitive via import piatti
    const visitati = new Map(); // canonico -> diretta già processata
    const visitaPiatta = (modulo, diretta, viaIntermedio) => {
      const gia = visitati.get(modulo.canonico);
      if (gia === true || (gia === false && !diretta)) {
        // già processato con almeno la stessa diretta: niente da fare,
        // ma i privati vanno comunque segnati una volta
        if (gia === undefined) segnaPrivati(modulo);
        return;
      }
      visitati.set(modulo.canonico, diretta);
      segnaPrivati(modulo);
      // via = modulo intermedio diretto da cui il nome transitivo
      // arriva in questo file (per l'avviso deprecato)
      const via = diretta ? modulo : viaIntermedio;
      for (const voce of modulo.esportazioni.values())
        aggiungiVoce(voce, diretta, via);
      for (const [nomeAlias, info] of modulo.aliasEsportati)
        aggiungiAlias(nomeAlias, info.target, diretta, via, info.istr);
      for (const arco of modulo.importazioni)
        if (!arco.alias && arco.a)
          visitaPiatta(arco.a, false, diretta ? modulo : viaIntermedio);
    };
    const aliasDiretti = new Set();
    for (const arco of record.importazioni) {
      if (!arco.a) continue;
      if (arco.alias) {
        if (aliasDiretti.has(arco.alias))
          throw new ErroreDante(
            `alias "${arco.alias}" duplicato: ogni alias di modulo si dichiara una volta sola in un file`,
            arco.istr.span);
        aliasDiretti.add(arco.alias);
        aggiungiAlias(arco.alias, arco.a, true, null, arco.istr);
        segnaPrivati(arco.a);
      } else {
        visitaPiatta(arco.a, true);
      }
    }
    // conflitti alias / nomi piatti e locali
    const localiPerFunzione = [];
    for (const istr of record.istruzioni)
      if (istr.tipo === 'funzione')
        localiPerFunzione.push({ fn: istr, dettaglio: localiFunzione(istr) });
    for (const [nomeAlias, info] of alias) {
      const voce = nomiPiatti.get(nomeAlias);
      if (voce)
        throw new ErroreDante(
          voce.proprio
            ? `l'alias "${nomeAlias}" collide con ${voce.tipo === 'variabile' ? 'la variabile' : `la dichiarazione`} "${nomeAlias}" di questo file: scegli un altro alias per il modulo ${base(info.target.percorso)}`
            : `l'alias "${nomeAlias}" collide con il nome piatto "${nomeAlias}" importato da ${base(voce.origine.percorso)}: scegli un altro alias`,
          info.istr && info.istr.span);
      for (const { dettaglio } of localiPerFunzione) {
        const locale = [...dettaglio.parametri, ...dettaglio.assegnazioni,
          ...dettaglio.cicli, ...dettaglio.catture].find((l) => l.nome === nomeAlias);
        if (locale)
          throw new ErroreDante(
            `l'alias "${nomeAlias}" collide con il nome locale "${nomeAlias}" usato in questo file: scegli un altro alias per il modulo ${base(info.target.percorso)}`,
            locale.nodo && locale.nodo.span);
      }
    }
    // conflitti locali / nomi piatti importati o pubblici propri: la
    // semantica interna di un modulo non deve dipendere da come viene
    // importato (piatto o come alias)
    for (const { fn, dettaglio } of localiPerFunzione) {
      for (const parametro of dettaglio.parametri) {
        const voce = nomiPiatti.get(parametro.nome);
        if (voce && voce.tipo === 'funzione' && (!voce.proprio || voce.pubblica))
          throw new ErroreDante(
            `il parametro "${parametro.nome}" ha lo stesso nome di una funzione: scegli un altro nome`,
            parametro.nodo && parametro.nodo.span);
      }
      const localiDichiarati = [...dettaglio.assegnazioni, ...dettaglio.cicli, ...dettaglio.catture];
      for (const locale of localiDichiarati) {
        const voce = nomiPiatti.get(locale.nome);
        if (!voce) continue;
        if (voce.proprio && !voce.pubblica && !record.principale) continue; // ombra sul privato proprio
        // globale propria dichiarata dopo la funzione: la locale la
        // precede nel testo e resta lecita (semantica storica)
        if (voce.proprio && voce.tipo === 'variabile' && voce.nodo && voce.nodo.span &&
            fn.span && voce.nodo.span.inizio > fn.span.inizio) continue;
        // Eccezione systems (come in tipi.js): globale di tipo
        // fisso/puntatore/booleano è stato kernel, riassegnabile.
        if (eGlobaleSystems(voce)) continue;
        const span = locale.nodo && locale.nodo.span;
        if (voce.costante)
          throw new ErroreDante(
            `"${locale.nome}" è una costante: non si può riassegnare. Il legame è fisso, ma il contenuto resta modificabile (esempio aggiungi su una lista costante)`,
            span);
        if (voce.tipo === 'funzione')
          throw new ErroreDante(
            `"${locale.nome}" è già il nome di una funzione: una variabile non può chiamarsi così`, span);
        if (voce.tipo === 'struttura' || voce.tipo === 'enumerazione')
          throw new ErroreDante(
            `"${locale.nome}" è già il nome di un tipo: una variabile non può chiamarsi così`, span);
        throw new ErroreDante(
          `"${locale.nome}" è una variabile globale: dentro una funzione le globali si leggono ma non si riassegnano, usa un altro nome per la variabile locale`,
          span);
      }
    }
    record.scope = { nomiPiatti, alias, privati, localiPerFunzione };
    return record.scope;
  }
  for (const record of tutti) calcolaScope(record);

  // --- riscrittura dei riferimenti di un file sui nomi interni
  function percorsoImportDiretto(daRecord, origine) {
    if (origine.percorsoStd) return origine.percorsoStd;
    if (origine.percorsoDipendenza) return origine.percorsoDipendenza;
    if (!daRecord.percorso || !origine.percorso || !path) return base(origine.percorso);
    const relativo = path.relative(path.dirname(daRecord.percorso), origine.percorso)
      .split(path.sep).join('/');
    return relativo || base(origine.percorso);
  }
  function riscriviRecord(record) {
    const scope = record.scope;
    const errore = (messaggio, nodo) => {
      throw new ErroreDante(messaggio, nodo && nodo.span ? nodo.span : null);
    };
    const registraUsoPiatto = (voce, nodo) => {
      if (!voce || voce.proprio || voce.diretta) return;
      record.usiTransitivi.push({
        nome: voce.nome, file: record.percorso,
        riga: nodo ? nodo.riga : null, colonna: nodo ? nodo.colonna : null,
        span: nodo ? nodo.span : null, origineStd: record.origineStd,
        origine: voce.origine.percorso,
        via: voce.via ? voce.via.percorso : null,
        suggerimento: percorsoImportDiretto(record, voce.origine),
      });
    };
    const errorePrivato = (nome, origine, nodo, visualizzato) => {
      errore(
        `"${visualizzato || nome}" è privata in ${base(origine.percorso)}: solo le dichiarazioni "pubblica" sono visibili fuori dal modulo, rendila pubblica per usarla da qui`,
        nodo);
    };
    const moduloIndovinato = (nome) => ordinePost.find((m) =>
      m.prefisso === nome ||
      base(m.percorso).replace(/\.dante$/i, '') === nome);
    const erroreQualificatore = (parti, nodo) => {
      const primo = parti[0];
      const catena = parti.join('.');
      const voce = scope.nomiPiatti.get(primo);
      if (voce && (voce.tipo === 'struttura' || voce.tipo === 'enumerazione') &&
          parti.length > 2)
        errore(`"${catena}" non è un nome valido: ${primo} è un tipo, usa ${primo}.${parti[1]} per la variante oppure dichiara un alias di modulo`, nodo);
      const candidato = moduloIndovinato(primo);
      if (candidato && parti[1] && candidato.privati.has(parti[1]))
        errore(
          `"${catena}" è privata in ${base(candidato.percorso)}: i nomi privati non sono accessibili fuori dal modulo, nemmeno indovinando il prefisso; rendila pubblica e importala (piatta o con "come ${primo}")`,
          nodo);
      if (candidato)
        errore(
          `"${primo}" non è un alias di modulo dichiarato in questo file: per l'accesso qualificato scrivi importa "${percorsoImportDiretto(record, candidato)}" come ${primo}, oppure usa il nome pubblico senza prefisso se lo importi piatto`,
          nodo);
      errore(
        `"${primo}" non è un alias di modulo dichiarato in questo file: l'accesso qualificato richiede importa "..." come ${primo}`,
        nodo);
    };
    // risolve alias[.sottomodulo...].membro: restituisce modulo, voce
    // (o null se privato/mancante, con errore già sollevato), resto
    function risolviQualificato(parti, nodo, { tipoAtteso = false } = {}) {
      const infoAlias = scope.alias.get(parti[0]);
      let modulo = infoAlias.target;
      let consumati = 1;
      // segmenti namespace ri-esportati (alias.sottomodulo.membro)
      while (consumati < parti.length - 1 &&
             modulo.aliasEsportati.has(parti[consumati])) {
        modulo = modulo.aliasEsportati.get(parti[consumati]).target;
        consumati++;
      }
      if (consumati >= parti.length)
        errore(`"${parti.join('.')}" è un modulo: usa un suo nome pubblico, esempio ${parti.join('.')}.funzione()`, nodo);
      const membro = parti[consumati];
      const visualizzato = parti.slice(0, consumati + 1).join('.');
      const voce = modulo.esportazioni.get(membro);
      if (!voce) {
        if (modulo.privati.has(membro))
          errorePrivato(membro, modulo, nodo, visualizzato);
        const pubblici = [...modulo.esportazioni.keys()];
        errore(
          `"${parti.slice(0, consumati).join('.')}" non ha un nome pubblico "${membro}"` +
            (pubblici.length ? ` (nomi pubblici: ${pubblici.join(', ')})` : ' (il modulo non esporta nomi)'),
          nodo);
      }
      if (!infoAlias.diretta && !record.origineStd) {
        record.usiTransitivi.push({
          nome: parti[0], file: record.percorso,
          riga: nodo ? nodo.riga : null, colonna: nodo ? nodo.colonna : null,
          span: nodo ? nodo.span : null, origineStd: record.origineStd,
          origine: infoAlias.target.percorso,
          via: infoAlias.via ? infoAlias.via.percorso : null,
          suggerimento: percorsoImportDiretto(record, infoAlias.target),
          alias: true,
        });
      }
      return { modulo, voce, membro, visualizzato, resto: parti.slice(consumati + 1) };
    }
    function riscriviTipo(tipo, nodo, pubblicaDi = null) {
      if (!tipo) return tipo;
      return tipo.replace(/[\p{L}_][\p{L}\p{M}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{M}\p{N}_]*)*/gu,
        (catena) => {
          const parti = catena.split('.');
          if (parti.length > 1) {
            if (!scope.alias.has(parti[0])) erroreQualificatore(parti, nodo);
            const { voce } = risolviQualificato(parti, nodo, { tipoAtteso: true });
            if (voce.tipo !== 'struttura' && voce.tipo !== 'enumerazione')
              errore(`"${catena}" non è un tipo: è ${voce.tipo === 'funzione' ? 'una funzione' : 'una variabile'} pubblica del modulo`, nodo);
            return internoVoce(voce);
          }
          const nome = parti[0];
          if (TIPI_BASE.has(nome)) return nome;
          const voce = scope.nomiPiatti.get(nome);
          if (voce && (voce.tipo === 'struttura' || voce.tipo === 'enumerazione')) {
            if (pubblicaDi && voce.proprio && !voce.pubblica)
              errore(
                `"${pubblicaDi}" è pubblica ma usa un tipo privato del modulo in "${tipo}": rendi pubblico anche quel tipo o cambia la firma`,
                nodo);
            registraUsoPiatto(voce, nodo);
            return internoVoce(voce);
          }
          if (!voce && scope.privati.has(nome))
            errorePrivato(nome, scope.privati.get(nome).origine, nodo);
          return nome;
        });
    }
    const nodoNome = (nomeInterno, visualizzato, riferimento) => ({
      tipo: 'nome', nome: nomeInterno, nomeVisualizzato: visualizzato,
      riga: riferimento.riga, colonna: riferimento.colonna, span: riferimento.span,
    });
    function appiattisciCampo(expr) {
      const parti = [];
      let corrente = expr;
      while (corrente && corrente.tipo === 'campo') {
        parti.unshift(corrente.campo);
        corrente = corrente.oggetto;
      }
      if (!corrente || corrente.tipo !== 'nome') return null;
      return [corrente.nome, ...parti];
    }
    function catenaCampi(radice, campi, riferimento) {
      let corrente = radice;
      for (const campo of campi)
        corrente = {
          tipo: 'campo', oggetto: corrente, campo,
          riga: riferimento.riga, colonna: riferimento.colonna, span: riferimento.span,
        };
      return corrente;
    }
    function riscriviQualificatoCampo(expr, parti) {
      const { voce, visualizzato, resto } = risolviQualificato(parti, expr);
      if (!resto.length) {
        if (voce.tipo === 'variabile')
          return nodoNome(internoVoce(voce), visualizzato, expr);
        if (voce.tipo === 'funzione')
          errore(`"${visualizzato}" è una funzione: chiamala con le parentesi, esempio ${visualizzato}(...)`, expr);
        if (voce.tipo === 'struttura')
          errore(`"${visualizzato}" è una struttura: creala con i campi nominati, esempio ${visualizzato}(campo: valore)`, expr);
        errore(`"${visualizzato}" è una enumerazione: usa una variante, esempio ${visualizzato}.${'Variante'}`, expr);
      }
      if (voce.tipo === 'enumerazione' && resto.length === 1) {
        expr.oggetto = nodoNome(internoVoce(voce), visualizzato, expr);
        expr.campo = resto[0];
        return expr;
      }
      if (voce.tipo === 'variabile')
        return catenaCampi(nodoNome(internoVoce(voce), visualizzato, expr), resto, expr);
      errore(
        `"${visualizzato}" è ${voce.tipo === 'funzione' ? 'una funzione' : voce.tipo === 'struttura' ? 'una struttura' : 'una enumerazione'}: non ha un campo "${resto[0]}"`,
        expr);
      return expr;
    }
    function riscriviArgomenti(expr, locali) {
      // indirizzo_funzione(nome): argomento nome nudo di funzione, non
      // un'espressione variabile; riscrivi sul nome interno del modulo
      if (expr.nome === 'indirizzo_funzione' && expr.argomenti.length === 1 &&
          expr.argomenti[0].tipo === 'nome') {
        const voce = scope.nomiPiatti.get(expr.argomenti[0].nome);
        if (voce && voce.tipo === 'funzione') {
          registraUsoPiatto(voce, expr.argomenti[0]);
          expr.argomenti[0].nome = internoVoce(voce);
        }
        return;
      }
      expr.argomenti = expr.argomenti.map((a) => riscriviEspressione(a, locali));
      (expr.argomentiNominati || []).forEach((a) => {
        a.valore = riscriviEspressione(a.valore, locali);
      });
    }
    function riscriviEspressione(expr, locali) {
      if (!expr || typeof expr !== 'object') return expr;
      switch (expr.tipo) {
        case 'nome': {
          if (locali && locali.has(expr.nome)) return expr;
          const voce = scope.nomiPiatti.get(expr.nome);
          if (voce) {
            if (voce.tipo === 'variabile') {
              registraUsoPiatto(voce, expr);
              if (internoVoce(voce) !== expr.nome) expr.nomeVisualizzato = expr.nome;
              expr.nome = internoVoce(voce);
              return expr;
            }
            if (voce.tipo === 'funzione')
              errore(`"${expr.nome}" è una funzione: chiamala con le parentesi, esempio ${expr.nome}(...)`, expr);
            if (voce.tipo === 'struttura')
              errore(`"${expr.nome}" è una struttura: creala con i campi nominati, esempio ${expr.nome}(campo: valore)`, expr);
            errore(`"${expr.nome}" è una enumerazione: usa una variante, esempio ${expr.nome}.Variante`, expr);
          }
          if (scope.privati.has(expr.nome))
            errorePrivato(expr.nome, scope.privati.get(expr.nome).origine, expr);
          return expr;
        }
        case 'campo': {
          const parti = appiattisciCampo(expr);
          if (parti && scope.alias.has(parti[0]) && !(locali && locali.has(parti[0])))
            return riscriviQualificatoCampo(expr, parti);
          if (parti && !(locali && locali.has(parti[0]))) {
            const voce = scope.nomiPiatti.get(parti[0]);
            if (voce && voce.tipo === 'enumerazione' && parti.length === 2) {
              registraUsoPiatto(voce, expr);
              expr.oggetto.nome = internoVoce(voce);
              return expr;
            }
            if (voce && (voce.tipo === 'funzione' || voce.tipo === 'struttura'))
              errore(`"${parti[0]}" è ${voce.tipo === 'funzione' ? 'una funzione' : 'una struttura'}: non ha un campo "${parti[1]}"`, expr);
            if (!voce && (scope.privati.has(parti[0]) || moduloIndovinato(parti[0])))
              erroreQualificatore(parti, expr);
          }
          expr.oggetto = riscriviEspressione(expr.oggetto, locali);
          return expr;
        }
        case 'chiamata': {
          if (expr.oggetto) {
            const partiOggetto = expr.oggetto.tipo === 'nome'
              ? [expr.oggetto.nome]
              : appiattisciCampo(expr.oggetto);
            const parti = partiOggetto ? [...partiOggetto, expr.variante] : null;
            if (parti && scope.alias.has(parti[0]) && !(locali && locali.has(parti[0]))) {
              const { voce, visualizzato, resto } = risolviQualificato(parti, expr);
              if (!resto.length && (voce.tipo === 'funzione' || voce.tipo === 'struttura')) {
                expr.nome = internoVoce(voce);
                expr.nomeVisualizzato = visualizzato;
                expr.oggetto = null;
                expr.variante = null;
              } else if (resto.length === 1 && voce.tipo === 'enumerazione') {
                expr.oggetto = nodoNome(internoVoce(voce), visualizzato, expr);
                expr.variante = resto[0];
              } else if (!resto.length && voce.tipo === 'enumerazione') {
                errore(`"${visualizzato}" è una enumerazione: usa una variante, esempio ${visualizzato}.Variante(...)`, expr);
              } else if (!resto.length && voce.tipo === 'variabile') {
                errore(`"${visualizzato}" è una variabile${voce.costante ? ' costante' : ''}, non una funzione`, expr);
              } else {
                // chiamata di campo su valore qualificato: la rifiuta il
                // controllo tipi con il suo messaggio
                expr.oggetto = riscriviEspressione(expr.oggetto, locali);
              }
              riscriviArgomenti(expr, locali);
              return expr;
            }
            if (expr.oggetto.tipo === 'nome' && !(locali && locali.has(expr.oggetto.nome))) {
              const voce = scope.nomiPiatti.get(expr.oggetto.nome);
              if (voce && voce.tipo === 'enumerazione') {
                registraUsoPiatto(voce, expr);
                expr.oggetto.nome = internoVoce(voce);
                riscriviArgomenti(expr, locali);
                return expr;
              }
              if (!voce && (scope.privati.has(expr.oggetto.nome) ||
                  moduloIndovinato(expr.oggetto.nome)))
                erroreQualificatore([expr.oggetto.nome, expr.variante], expr);
            }
            expr.oggetto = riscriviEspressione(expr.oggetto, locali);
            riscriviArgomenti(expr, locali);
            return expr;
          }
          // chiamata con nome piatto
          if (expr.nome && expr.nome.startsWith('_') &&
              !(locali && locali.has(expr.nome)) && !scope.nomiPiatti.has(expr.nome))
            record.usiPrimitive.push({
              nome: expr.nome, file: record.percorso,
              riga: expr.riga, colonna: expr.colonna, span: expr.span,
              origineStd: record.origineStd,
            });
          const voce = expr.nome ? scope.nomiPiatti.get(expr.nome) : null;
          if (voce && !(locali && locali.has(expr.nome) && voce.tipo !== 'struttura')) {
            if (voce.tipo === 'funzione' || voce.tipo === 'struttura') {
              registraUsoPiatto(voce, expr);
              if (internoVoce(voce) !== expr.nome) expr.nomeVisualizzato = expr.nome;
              expr.nome = internoVoce(voce);
            } else if (voce.tipo === 'enumerazione') {
              errore(`"${expr.nome}" è una enumerazione: usa una variante, esempio ${expr.nome}.Variante`, expr);
            } else if (!(locali && locali.has(expr.nome))) {
              errore(`"${expr.nome}" è una variabile${voce.costante ? ' costante' : ''}, non una funzione`, expr);
            }
          } else if (!voce && expr.nome && !(locali && locali.has(expr.nome)) &&
                     scope.privati.has(expr.nome)) {
            errorePrivato(expr.nome, scope.privati.get(expr.nome).origine, expr);
          }
          riscriviArgomenti(expr, locali);
          return expr;
        }
        case 'indice':
          expr.lista = riscriviEspressione(expr.lista, locali);
          expr.indice = riscriviEspressione(expr.indice, locali);
          return expr;
        case 'binaria':
          expr.sx = riscriviEspressione(expr.sx, locali);
          expr.dx = riscriviEspressione(expr.dx, locali);
          return expr;
        case 'unaria': case 'prova': case 'conversione_puntatore':
          expr.expr = riscriviEspressione(expr.expr, locali);
          return expr;
        case 'lista':
          expr.elementi = expr.elementi.map((e) => riscriviEspressione(e, locali));
          return expr;
        case 'dizionario':
          expr.coppie.forEach((c) => {
            c.chiave = riscriviEspressione(c.chiave, locali);
            c.valore = riscriviEspressione(c.valore, locali);
          });
          return expr;
        default:
          return expr; // letterale, chiedi
      }
    }

    function riscriviDestinazione(istr, locali) {
      const dest = istr.destinazione;
      const parti = dest.tipo === 'campo' ? appiattisciCampo(dest) : null;
      if (parti && scope.alias.has(parti[0]) && !(locali && locali.has(parti[0]))) {
        const { voce, visualizzato, resto } = risolviQualificato(parti, dest);
        if (!resto.length) {
          if (voce.tipo !== 'variabile')
            errore(`"${visualizzato}" è ${voce.tipo === 'funzione' ? 'una funzione' : 'un tipo'}: non si può assegnare`, dest);
          // assegnazione alla globale qualificata stessa (costante:
          // la rifiuta il controllo tipi con nomeVisualizzato)
          istr.nome = internoVoce(voce);
          istr.nomeVisualizzato = visualizzato;
          istr.destinazione = null;
          return;
        }
        if (voce.tipo === 'variabile') {
          istr.destinazione = catenaCampi(
            nodoNome(internoVoce(voce), visualizzato, dest), resto, dest);
          return;
        }
        errore(`"${visualizzato}" non ha un campo assegnabile "${resto[0]}"`, dest);
      }
      istr.destinazione = riscriviEspressione(dest, locali);
    }
    function riscriviBlocco(istruzioniBlocco, locali, primoLivello) {
      for (const istr of istruzioniBlocco) riscriviIstruzione(istr, locali, primoLivello);
    }
    function riscriviIstruzione(istr, locali, primoLivello) {
      switch (istr.tipo) {
        case 'importa':
          return; // primo livello: rimosso in assemblaggio; annidato: errore tipi
        case 'funzione': {
          const pubblicaDi = istr.pubblica && primoLivello ? istr.nome : null;
          istr.parametri.forEach((p) => { p.tipo = riscriviTipo(p.tipo, istr, pubblicaDi); });
          istr.tipoRestituito = riscriviTipo(istr.tipoRestituito, istr, pubblicaDi);
          if (primoLivello && record.interni.has(istr.nome)) {
            if (record.interni.get(istr.nome) !== istr.nome)
              istr.nomeVisualizzato = istr.nome;
            istr.nome = record.interni.get(istr.nome);
          }
          const dettaglio = scope.localiPerFunzione.find((l) => l.fn === istr);
          const det = dettaglio ? dettaglio.dettaglio : localiFunzione(istr);
          const localiEffettivi = new Set(det.nomi);
          const ombre = new Set([...det.parametri, ...det.cicli, ...det.catture]
            .map((l) => l.nome));
          for (const nome of localiEffettivi)
            if (!ombre.has(nome) && eGlobaleSystems(scope.nomiPiatti.get(nome)))
              localiEffettivi.delete(nome);
          riscriviBlocco(istr.corpo, localiEffettivi, false);
          return;
        }
        case 'struttura': {
          const pubblicaDi = istr.pubblica && primoLivello ? istr.nome : null;
          istr.campi.forEach((c) => { c.tipo = riscriviTipo(c.tipo, c, pubblicaDi); });
          if (primoLivello && record.interni.has(istr.nome)) istr.nome = record.interni.get(istr.nome);
          return;
        }
        case 'enumerazione': {
          const pubblicaDi = istr.pubblica && primoLivello ? istr.nome : null;
          istr.varianti.forEach((v) => {
            v.tipi = v.tipi.map((t) => riscriviTipo(t, v, pubblicaDi));
          });
          if (primoLivello && record.interni.has(istr.nome)) istr.nome = record.interni.get(istr.nome);
          return;
        }
        case 'assegna': {
          const pubblicaDi = istr.pubblica && primoLivello ? istr.nome : null;
          istr.tipoDichiarato = riscriviTipo(istr.tipoDichiarato, istr, pubblicaDi);
          istr.valore = riscriviEspressione(istr.valore, locali);
          if (istr.destinazione) riscriviDestinazione(istr, locali);
          else if (locali && istr.nome && !locali.has(istr.nome) &&
              eGlobaleSystems(scope.nomiPiatti.get(istr.nome))) {
            const interno = internoVoce(scope.nomiPiatti.get(istr.nome));
            if (interno !== istr.nome) istr.nomeVisualizzato = istr.nome;
            istr.nome = interno;
          } else if (!locali && istr.nome && record.interni.has(istr.nome)) {
            if (record.interni.get(istr.nome) !== istr.nome)
              istr.nomeVisualizzato = istr.nome;
            istr.nome = record.interni.get(istr.nome);
          }
          return;
        }
        case 'per': {
          istr.lista = riscriviEspressione(istr.lista, locali);
          if (!locali && record.interni.has(istr.variabile)) {
            if (record.interni.get(istr.variabile) !== istr.variabile)
              istr.nomeVisualizzato = istr.variabile;
            istr.variabile = record.interni.get(istr.variabile);
          }
          riscriviBlocco(istr.corpo, locali, false);
          return;
        }
        case 'scegli': {
          istr.valore = riscriviEspressione(istr.valore, locali);
          for (const caso of istr.casi) {
            const modello = caso.modello;
            if (modello.tipo === 'variante')
              modello.nomeTipo = riscriviTipo(modello.nomeTipo, modello);
            if (!locali) {
              const rinominaCattura = (nome) =>
                nome && nome !== '_' && record.interni.has(nome)
                  ? record.interni.get(nome) : nome;
              if (modello.nome) modello.nome = rinominaCattura(modello.nome);
              if (modello.nomi) modello.nomi = modello.nomi.map(rinominaCattura);
            }
            riscriviBlocco(caso.corpo, locali, false);
          }
          return;
        }
        case 'se':
          for (const ramo of istr.rami) {
            ramo.condizione = riscriviEspressione(ramo.condizione, locali);
            riscriviBlocco(ramo.corpo, locali, false);
          }
          if (istr.altrimenti) riscriviBlocco(istr.altrimenti, locali, false);
          return;
        case 'mentre':
          istr.condizione = riscriviEspressione(istr.condizione, locali);
          riscriviBlocco(istr.corpo, locali, false);
          return;
        case 'ripeti':
          istr.volte = riscriviEspressione(istr.volte, locali);
          riscriviBlocco(istr.corpo, locali, false);
          return;
        case 'pericoloso':
          riscriviBlocco(istr.corpo, locali, false);
          return;
        case 'scrivi':
          istr.argomenti = istr.argomenti.map((a) => riscriviEspressione(a, locali));
          return;
        case 'restituisci':
          if (istr.valore) istr.valore = riscriviEspressione(istr.valore, locali);
          return;
        case 'espressione':
          istr.expr = riscriviEspressione(istr.expr, locali);
          return;
        default:
          return; // salta, fermati
      }
    }
    riscriviBlocco(record.istruzioni, null, true);
  }
  for (const record of [...ordinePost, principale]) riscriviRecord(record);

  const uniti = [];
  for (const record of [...ordinePost, principale]) {
    for (const istr of record.istruzioni) {
      if (istr.tipo === 'importa') continue;
      istr.origineStd = record.origineStd;
      istr.fileModulo = record.percorso;
      uniti.push(istr);
    }
  }
  uniti.metadatiModuli = {
    principale: infoRecord(principale),
    moduli: ordinePost.map(infoRecord),
    usiTransitivi: tutti.flatMap((r) => r.usiTransitivi),
    usiPrimitive: tutti.flatMap((r) => r.usiPrimitive),
  };
  return uniti;
}

module.exports = { caricaProgramma, radiciLibreria };

});
__danteDefinisci("src/tipi.js", function (module, exports, require) {
'use strict';
// Controllo dei tipi statico (0.2): definisce la semantica supportata in modo
// identico per interprete, IR e backend C. Annota l'AST con tipoInferito su
// ogni espressione, tipoVariabile sulle assegnazioni e firma sulle funzioni.
// Tipi: numero, testo, booleano, lista[T], forse T, niente. Niente null.
// A1 (1.1.0): un contenitore vuoto nasce con una metavariabile di tipo
// (?n, solo interna) condivisa da tutti gli alias; vincoli da annotazioni
// e usi la determinano una volta sola, poi l'AST viene zonkato a tipi
// concreti: nessun ?n/sconosciuto raggiunge interprete, IR o messaggi.
const { ErroreDante } = require('./errori.js');
const { caricaProgramma } = require('./moduli.js');

const TIPI_BASE = new Set(['numero', 'testo', 'booleano']);
// Systems (sperimentale): interi a dimensione fissa. usize/isize hanno
// la larghezza del puntatore del target (x86_64-none: 64 bit).
const TIPI_BASSI = {
  u8: { bit: 8, segno: false }, u16: { bit: 16, segno: false },
  u32: { bit: 32, segno: false }, u64: { bit: 64, segno: false },
  i8: { bit: 8, segno: true }, i16: { bit: 16, segno: true },
  i32: { bit: 32, segno: true }, i64: { bit: 64, segno: true },
  usize: { bit: 64, segno: false }, isize: { bit: 64, segno: true },
};
const eBasso = (t) => Object.prototype.hasOwnProperty.call(TIPI_BASSI, t);
const ePuntatore = (t) => typeof t === 'string' && t.startsWith('puntatore[');
const dentroPuntatore = (t) => t.slice(10, -1);
// Layout C SysV x86-64 dei tipi systems: dimensione/allineamento per
// tipi fissi, booleano, puntatore[T] e strutture di campi con layout
// (ricorsione solo via puntatore). null = nessun layout stabile.
function layoutTipo(tipo, definizioni, visti = new Set()) {
  if (eBasso(tipo)) { const b = TIPI_BASSI[tipo].bit / 8; return { dimensione: b, allineamento: b }; }
  if (tipo === 'booleano') return { dimensione: 1, allineamento: 1 };
  if (ePuntatore(tipo)) return { dimensione: 8, allineamento: 8 };
  const def = definizioni && definizioni.strutture.get(tipo);
  if (def && !visti.has(tipo)) {
    visti.add(tipo);
    let offset = 0, allineamento = 1;
    for (const campo of def.campi) {
      const l = layoutTipo(campo.tipo, definizioni, visti);
      if (!l) return null;
      offset = Math.ceil(offset / l.allineamento) * l.allineamento + l.dimensione;
      allineamento = Math.max(allineamento, l.allineamento);
    }
    return { dimensione: Math.ceil(offset / allineamento) * allineamento, allineamento };
  }
  return null;
}
function intervalloBasso(t) {
  const { bit, segno } = TIPI_BASSI[t];
  return segno ? [-(2 ** (bit - 1)), 2 ** (bit - 1) - 1] : [0, 2 ** bit - 1];
}
const NOMI_RISERVATI = new Set([
  'lunghezza', 'aggiungi', 'numero', 'testo', 'casuale', 'arrotonda', 'oppure',
  'booleano', 'lista',
  // 0.6
  'successo', 'errore', 'chiavi', 'contiene', 'rimuovi', 'dizionario', 'esito',
  // 0.7/0.8 (verifica + primitive interne con prefisso _)
  'verifica',
  // systems: nomi dei tipi fissi e degli intrinseci (rottura minore dichiarata)
  ...Object.keys(TIPI_BASSI), 'bool', 'puntatore', 'dimensione_di',
  'allineamento_di', 'leggi_porta_u8', 'scrivi_porta_u8',
  'leggi_porta_u16', 'scrivi_porta_u16', 'leggi_porta_u32', 'scrivi_porta_u32', 'leggi_volatile',
  'scrivi_volatile', 'carica_idt', 'abilita_interrupt',
  'disabilita_interrupt', 'rimappa_pic', 'smaschera_irq',
  'maschera_irq', 'info_multiboot', 'magic_multiboot', 'inizio_heap',
  'fine_heap', 'cambia_contesto', 'indirizzo_funzione',
  'leggi_flag_interrupt', 'in_handler', 'trampolino_fine',
  'frame_interrotto', 'campo_frame', 'cambia_stack_interrotto',
  'leggi_cr0', 'leggi_cr2', 'leggi_cr3', 'leggi_cr4', 'scrivi_cr3',
  'invalida_tlb', 'abilita_nx', 'cpuid_eax', 'cpuid_edx', 'cpuid_ecx', 'inizio_testo',
  'fine_testo', 'inizio_dati', 'fine_dati', 'guardia_stack',
  'chiama_indirizzo', 'imposta_rsp0', 'leggi_rsp0',
  'syscall_utente', 'memoria_utente', 'scrivi_byte_utente',
  'leggi_byte_utente',
]);
const INCORPORATE = [
  'lunghezza', 'aggiungi', 'numero', 'testo', 'casuale', 'arrotonda', 'oppure',
  'successo', 'errore', 'chiavi', 'contiene', 'rimuovi',
  // 0.7: verifica per i test (dante testa)
  'verifica',
  // 0.8: primitive interne della libreria standard (libreria/*.dante le
  // avvolge con nomi italiani pubblici; il prefisso _ = non stabili)
  '_leggi_file', '_scrivi_file', '_aggiungi_a_file', '_esiste',
  '_elenca_cartella', '_crea_cartella', '_rimuovi_file',
  '_maiuscolo', '_minuscolo', '_taglia_spazi', '_dividi', '_unisci',
  '_contiene_testo', '_inizia_con', '_finisce_con', '_sostituisci',
  '_radice', '_assoluto', '_pavimento', '_soffitto', '_seno', '_coseno',
  '_potenza', '_minimo', '_massimo', '_ora', '_aspetta',
  // B (1.2): carattere/numero esito, logaritmo/tangente, ora in ms
  '_codice_carattere', '_carattere_da_codice', '_numero_esito',
  '_logaritmo', '_tangente', '_ora_ms',
  '_inverti', '_ordina', '_primo', '_ultimo',
  // processo: argomenti/ambiente/stderr/uscita/cartella corrente
  '_argomenti', '_variabile_ambiente', '_scrivi_errore', '_esci',
  '_cartella_corrente',
];
// firme fisse delle primitive 0.7/0.8 (le generiche _inverti/_ordina/
// _primo/_ultimo sono trattate a parte in tipoChiamata)
const PRIMITIVE = {
  verifica: { argomenti: ['booleano', 'testo'], restituisce: 'niente' },
  _leggi_file: { argomenti: ['testo'], restituisce: 'esito[testo]' },
  _scrivi_file: { argomenti: ['testo', 'testo'], restituisce: 'esito[booleano]' },
  _aggiungi_a_file: { argomenti: ['testo', 'testo'], restituisce: 'esito[booleano]' },
  _esiste: { argomenti: ['testo'], restituisce: 'booleano' },
  _elenca_cartella: { argomenti: ['testo'], restituisce: 'esito[lista[testo]]' },
  _crea_cartella: { argomenti: ['testo'], restituisce: 'esito[booleano]' },
  _rimuovi_file: { argomenti: ['testo'], restituisce: 'esito[booleano]' },
  _maiuscolo: { argomenti: ['testo'], restituisce: 'testo' },
  _minuscolo: { argomenti: ['testo'], restituisce: 'testo' },
  _taglia_spazi: { argomenti: ['testo'], restituisce: 'testo' },
  _dividi: { argomenti: ['testo', 'testo'], restituisce: 'lista[testo]' },
  _unisci: { argomenti: ['lista[testo]', 'testo'], restituisce: 'testo' },
  _contiene_testo: { argomenti: ['testo', 'testo'], restituisce: 'booleano' },
  _inizia_con: { argomenti: ['testo', 'testo'], restituisce: 'booleano' },
  _finisce_con: { argomenti: ['testo', 'testo'], restituisce: 'booleano' },
  _sostituisci: { argomenti: ['testo', 'testo', 'testo'], restituisce: 'testo' },
  _radice: { argomenti: ['numero'], restituisce: 'numero' },
  _assoluto: { argomenti: ['numero'], restituisce: 'numero' },
  _pavimento: { argomenti: ['numero'], restituisce: 'numero' },
  _soffitto: { argomenti: ['numero'], restituisce: 'numero' },
  _seno: { argomenti: ['numero'], restituisce: 'numero' },
  _coseno: { argomenti: ['numero'], restituisce: 'numero' },
  _potenza: { argomenti: ['numero', 'numero'], restituisce: 'numero' },
  _minimo: { argomenti: ['numero', 'numero'], restituisce: 'numero' },
  _massimo: { argomenti: ['numero', 'numero'], restituisce: 'numero' },
  _ora: { argomenti: [], restituisce: 'numero' },
  _aspetta: { argomenti: ['numero'], restituisce: 'niente' },
  _argomenti: { argomenti: [], restituisce: 'lista[testo]' },
  _variabile_ambiente: { argomenti: ['testo'], restituisce: 'forse testo' },
  _scrivi_errore: { argomenti: ['testo'], restituisce: 'niente' },
  _esci: { argomenti: ['numero'], restituisce: 'niente' },
  _cartella_corrente: { argomenti: [], restituisce: 'testo' },
  _codice_carattere: { argomenti: ['testo'], restituisce: 'numero' },
  _carattere_da_codice: { argomenti: ['numero'], restituisce: 'esito[testo]' },
  _numero_esito: { argomenti: ['testo'], restituisce: 'esito[numero]' },
  _logaritmo: { argomenti: ['numero'], restituisce: 'numero' },
  _tangente: { argomenti: ['numero'], restituisce: 'numero' },
  _ora_ms: { argomenti: [], restituisce: 'numero' },
};
// domini ristretti delle metavariabili (N1): una meta con dominio può
// risolversi solo in uno dei tipi elencati; il vincolo si valida al
// legame (errore posizionato sull'uso), non a risoluzione avvenuta
const DOMINIO_CHIAVE = {
  tipi: ['testo', 'numero', 'booleano'],
  messaggio: 'la chiave di un dizionario deve essere testo, numero o booleano',
};
const DOMINIO_ORDINABILE = {
  tipi: ['numero', 'testo'],
  messaggio: '"ordina" ordina liste di numeri o di testi',
};
const eForse = (t) => typeof t === 'string' && t.startsWith('forse ');
const dentroForse = (t) => t.slice(6);
const eLista = (t) => typeof t === 'string' && t.startsWith('lista[');
const dentroLista = (t) => t.slice(6, -1);
const eEsito = (t) => typeof t === 'string' && t.startsWith('esito[');
const dentroEsito = (t) => t.slice(6, -1);
const eDizionario = (t) => typeof t === 'string' && t.startsWith('dizionario[');
function partiDizionario(t) {
  const dentro = t.slice(11, -1);
  let profondita = 0;
  for (let i = 0; i < dentro.length; i++) {
    if (dentro[i] === '[') profondita++;
    else if (dentro[i] === ']') profondita--;
    else if (dentro[i] === ',' && profondita === 0)
      return [dentro.slice(0, i).trim(), dentro.slice(i + 1).trim()];
  }
  return [dentro, 'numero']; // tipo malformato: validaTipo lo rifiuta prima
}

// --- AST dei tipi (interno): i tipi restano stringhe ai confini, ma le
// relazioni lavorano su alberi: {k:'nome'|'meta', nome} |
// {k:'lista'|'forse'|'esito', dentro} | {k:'dizionario', chiave, valore}
function analizzaTipo(t) {
  t = String(t).trim();
  if (t.startsWith('forse ')) return { k: 'forse', dentro: analizzaTipo(t.slice(6)) };
  if (eLista(t)) return { k: 'lista', dentro: analizzaTipo(dentroLista(t)) };
  if (ePuntatore(t)) return { k: 'puntatore', dentro: analizzaTipo(dentroPuntatore(t)) };
  if (eEsito(t)) return { k: 'esito', dentro: analizzaTipo(dentroEsito(t)) };
  if (eDizionario(t)) {
    const [chiave, valore] = partiDizionario(t);
    return { k: 'dizionario', chiave: analizzaTipo(chiave), valore: analizzaTipo(valore) };
  }
  if (t.startsWith('?')) return { k: 'meta', nome: t };
  return { k: 'nome', nome: t };
}
function stampaTipo(n) {
  if (n.k === 'forse') {
    // mai "forse forse T": assenza e valore niente coincidono (C-01)
    const dentro = n.dentro.k === 'forse' ? n.dentro.dentro : n.dentro;
    return `forse ${stampaTipo(dentro)}`;
  }
  if (n.k === 'lista') return `lista[${stampaTipo(n.dentro)}]`;
  if (n.k === 'puntatore') return `puntatore[${stampaTipo(n.dentro)}]`;
  if (n.k === 'esito') return `esito[${stampaTipo(n.dentro)}]`;
  if (n.k === 'dizionario') return `dizionario[${stampaTipo(n.chiave)}, ${stampaTipo(n.valore)}]`;
  return n.nome;
}
const eMeta = (t) => typeof t === 'string' && /^\?\d+$/.test(t.trim());
const contieneMeta = (t) => typeof t === 'string' && /\?\d+/.test(t);
function metaIn(t, fuori = []) {
  const visita = (n) => {
    if (n.k === 'meta') fuori.push(n.nome);
    else if (n.dentro) visita(n.dentro);
    else if (n.k === 'dizionario') { visita(n.chiave); visita(n.valore); }
  };
  if (typeof t === 'string') visita(analizzaTipo(t));
  return fuori;
}
// assegnabilità tra tipi CONCRETI (confini IR/compatibilità): conversioni
// immutabili forse/esito, contenitori mutabili invarianti. Niente jolly.
function compatibile(atteso, ottenuto) {
  if (!atteso || !ottenuto) return false;
  if (atteso === ottenuto) return true;
  const a = analizzaTipo(atteso), o = analizzaTipo(ottenuto);
  if (a.k === 'forse') {
    if (o.nome === 'niente') return true;
    return compatibile(stampaTipo(a.dentro), stampaTipo(o.k === 'forse' ? o.dentro : o));
  }
  if (a.k === 'esito' && o.k === 'esito')
    return compatibile(stampaTipo(a.dentro), stampaTipo(o.dentro));
  return false;
}
// join concreto (letterali senza metavariabili): limite superiore minimo
function unifica(a, b) {
  if (a === b) return a;
  if (a === 'niente') return eForse(b) ? b : `forse ${b}`;
  if (b === 'niente') return eForse(a) ? a : `forse ${a}`;
  const na = analizzaTipo(a), nb = analizzaTipo(b);
  if (na.k === 'forse' || nb.k === 'forse') {
    const dentro = unifica(stampaTipo(na.k === 'forse' ? na.dentro : na),
      stampaTipo(nb.k === 'forse' ? nb.dentro : nb));
    return dentro ? `forse ${dentro}` : null;
  }
  if (na.k === 'lista' && nb.k === 'lista') {
    const dentro = unifica(stampaTipo(na.dentro), stampaTipo(nb.dentro));
    return dentro ? `lista[${dentro}]` : null;
  }
  if (na.k === 'dizionario' && nb.k === 'dizionario') {
    const chiave = unifica(stampaTipo(na.chiave), stampaTipo(nb.chiave));
    const valore = unifica(stampaTipo(na.valore), stampaTipo(nb.valore));
    return chiave && valore ? `dizionario[${chiave}, ${valore}]` : null;
  }
  if (na.k === 'esito' && nb.k === 'esito') {
    const dentro = unifica(stampaTipo(na.dentro), stampaTipo(nb.dentro));
    return dentro ? `esito[${dentro}]` : null;
  }
  return null;
}
// ambiente: Map nome -> tipo "vista" (può essere ristretta da un controllo
// forse); ambiente.dichiarati ricorda il tipo dichiarato degli slot ristretti,
// così riassegnare niente dentro il ramo resta lecito. ambiente.daRami:
// nomi introdotti da un ramo (per unificare dichiarazioni in rami diversi).
function copiaAmbiente(ambiente) {
  const copia = new Map(ambiente);
  copia.dichiarati = new Map(ambiente.dichiarati || []);
  copia.daRami = new Set(ambiente.daRami || []);
  return copia;
}
// compatibilità API interna storica: con le metavariabili il raffinamento
// per nome non esiste più; resta solo come identità documentata.
function raffina(attuale, nuovo) { return attuale || nuovo; }

class ControlloreTipi {
  constructor() {
    this.funzioni = new Map(); // nome -> { parametri: [tipi], restituisce, nodo }
    this.strutture = new Map(); // nome -> { campi: [{nome, tipo}], nodo }
    this.enumerazioni = new Map(); // nome -> { varianti: [{nome, tipi}], nodo }
    this.meta = new Map(); // ?n -> record metavariabile (A1)
    this.prossimaMeta = 1;
    this.obbligazioni = []; // usi da verificare a risoluzione avvenuta
    this.pubbliche = []; // { nome, tipo, nodo } variabili pubbliche
  }
  // codice diagnostica per classe (A11): dante.tipo di default,
  // dante.nome-non-definito per nomi che non esistono
  errore(messaggio, nodo, codice = 'dante.tipo') {
    throw new ErroreDante(messaggio, nodo && nodo.span ? nodo.span : nodo, null, codice);
  }
  // --- metavariabili e vincoli (A1) ---
  nuovaMeta(nodo, descrizione, dominio = null) {
    const id = `?${this.prossimaMeta++}`;
    this.meta.set(id, {
      id, genitore: null, legame: null, inferiore: null, superiori: [],
      origine: nodo && nodo.span ? nodo.span : null, descrizione, dominio,
      determinante: null, // { span, descrizione, tipo }
    });
    return id;
  }
  // attacca (o restringe) il dominio di una meta esistente, validando
  // subito legame/limite inferiore già presenti (N1)
  vincolaDominio(id, dominio, nodo) {
    const rec = this.radiceMeta(id);
    if (rec.dominio) {
      const tipi = rec.dominio.tipi.filter((t) => dominio.tipi.includes(t));
      if (!tipi.length)
        this.errore(`${dominio.messaggio}, ma questo valore è già vincolato a ${rec.dominio.tipi.join(' o ')}`, nodo);
      rec.dominio = { tipi, messaggio: dominio.messaggio };
    } else rec.dominio = dominio;
    if (rec.legame) this.validaDominio(rec, rec.legame, nodo);
    if (rec.inferiore) this.validaDominio(rec, rec.inferiore, nodo);
  }
  // il tipo che sta per legare/limitare la meta deve stare nel dominio:
  // una meta si propaga il dominio, una forma non scalare (lista[...],
  // forse ..., struttura, niente) è rifiutata subito con posizione
  validaDominio(rec, tipo, nodo) {
    if (!rec.dominio) return;
    const n = analizzaTipo(tipo);
    if (n.k === 'meta') { this.vincolaDominio(n.nome, rec.dominio, nodo); return; }
    if (n.k === 'nome' && rec.dominio.tipi.includes(n.nome)) return;
    this.errore(`${rec.dominio.messaggio}, non ${this.mostraTipo(tipo)}`, nodo);
  }
  radiceMeta(id) {
    let rec = this.meta.get(id);
    while (rec && rec.genitore) rec = this.meta.get(rec.genitore);
    return rec;
  }
  posizioneTesto(span) {
    if (!span) return 'un altro punto del programma';
    const file = span.nomeFile ? `${String(span.nomeFile).split(/[\\/]/).pop()}:` : 'riga ';
    return `${file}${span.riga}`;
  }
  erroreConflitto(rec, nodo, messaggio) {
    const prima = rec.determinante
      ? ` Il tipo era già determinato a ${this.posizioneTesto(rec.determinante.span)} (${rec.determinante.descrizione}: ${this.mostraTipo(rec.determinante.tipo)}).`
      : ` Il contenitore nasce a ${this.posizioneTesto(rec.origine)} (${rec.descrizione}).`;
    this.errore(messaggio + prima +
      ' Un contenitore ha un solo tipo di contenuto, uguale per tutti gli alias: correggi uno dei due usi oppure dichiara il tipo con un\'annotazione.', nodo);
  }
  // tipo per i messaggi: mai ?n/sconosciuto, le meta risolte si mostrano
  mostraTipo(t) {
    if (!contieneMeta(t)) return t;
    return this.zonka(t, true);
  }
  segnaDeterminante(rec, nodo, descrizione, tipo) {
    if (!rec.determinante && tipo && tipo !== 'niente')
      rec.determinante = { span: nodo && nodo.span ? nodo.span : null, descrizione, tipo };
  }
  avvieneIn(rec, tipo) {
    return metaIn(tipo).some((id) => this.radiceMeta(id) === rec);
  }
  legaMeta(id, tipo, nodo, descrizione) {
    const rec = this.radiceMeta(id);
    if (eMeta(tipo)) {
      const altro = this.radiceMeta(tipo);
      if (altro === rec) return true;
      // i domini ristretti si propagano all'unione (N1): se l'altra meta
      // è già legata fuori dominio, l'errore è qui, posizionato
      if (rec.dominio) this.vincolaDominio(altro.id, rec.dominio, nodo);
      if (altro.dominio && rec.legame) this.validaDominio(altro, rec.legame, nodo);
      if (altro.dominio && rec.inferiore) this.validaDominio(altro, rec.inferiore, nodo);
      // unione: rec diventa figlio di altro, vincoli trasferiti
      if (rec.legame && !this.uguaglia(rec.legame, altro.legame || tipo, nodo, descrizione)) return false;
      altro.genitore = null;
      rec.genitore = altro.id;
      if (rec.inferiore) this.aggiungiInferiore(altro.id, rec.inferiore, nodo, descrizione);
      for (const sup of rec.superiori) this.aggiungiSuperiore(altro.id, sup, nodo, descrizione);
      if (!altro.determinante && rec.determinante) altro.determinante = rec.determinante;
      if (rec.legame && !altro.legame) {
        altro.legame = rec.legame;
        this.segnaDeterminante(altro, nodo, descrizione, rec.legame);
      }
      return true;
    }
    if (this.avvieneIn(rec, tipo))
      this.erroreConflitto(rec, nodo,
        `questo ${rec.descrizione} non può contenere se stesso: richiederebbe un tipo infinito. Usa una struttura ricorsiva, esempio struttura Nodo { figli: lista[Nodo] }.`);
    if (rec.legame) return this.uguaglia(rec.legame, tipo, nodo, descrizione);
    this.validaDominio(rec, tipo, nodo);
    if (rec.inferiore && !this.assegnabile(tipo, rec.inferiore, nodo, descrizione))
      this.erroreConflitto(rec, nodo,
        `questo ${rec.descrizione} contiene già valori ${this.mostraTipo(rec.inferiore)}, non può diventare ${this.mostraTipo(tipo)}.`);
    for (const sup of rec.superiori)
      if (!this.assegnabile(sup, tipo, nodo, descrizione))
        this.erroreConflitto(rec, nodo,
          `questo ${rec.descrizione} è usato dove serve ${this.mostraTipo(sup)}, non può diventare ${this.mostraTipo(tipo)}.`);
    rec.legame = tipo;
    this.segnaDeterminante(rec, nodo, descrizione, tipo);
    return true;
  }
  aggiungiInferiore(id, tipo, nodo, descrizione) {
    const rec = this.radiceMeta(id);
    this.validaDominio(rec, tipo, nodo);
    if (this.avvieneIn(rec, tipo) && !eMeta(tipo))
      this.erroreConflitto(rec, nodo,
        `questo ${rec.descrizione} non può contenere se stesso: richiederebbe un tipo infinito. Usa una struttura ricorsiva, esempio struttura Nodo { figli: lista[Nodo] }.`);
    if (rec.legame) {
      if (!this.assegnabile(rec.legame, tipo, nodo, descrizione))
        this.erroreConflitto(rec, nodo,
          `questo ${rec.descrizione} è di tipo ${this.mostraTipo(rec.legame)}, non puoi metterci un ${this.mostraTipo(tipo)}.`);
      return true;
    }
    const unito = rec.inferiore ? this.joinTipi(rec.inferiore, tipo, nodo, descrizione) : tipo;
    if (!unito)
      this.erroreConflitto(rec, nodo,
        `questo ${rec.descrizione} contiene già valori ${this.mostraTipo(rec.inferiore)}, non puoi metterci un ${this.mostraTipo(tipo)}.`);
    rec.inferiore = unito;
    this.segnaDeterminante(rec, nodo, descrizione, tipo);
    return true;
  }
  aggiungiSuperiore(id, tipo, nodo, descrizione) {
    const rec = this.radiceMeta(id);
    if (rec.legame) {
      if (!this.assegnabile(tipo, rec.legame, nodo, descrizione))
        this.erroreConflitto(rec, nodo,
          `questo ${rec.descrizione} è di tipo ${this.mostraTipo(rec.legame)}, non può stare dove serve ${this.mostraTipo(tipo)}.`);
      return true;
    }
    rec.superiori.push(tipo);
    return true;
  }
  // uguaglianza invariante (posizioni mutabili)
  uguaglia(a, b, nodo, descrizione = 'uso') {
    if (a === b) return true;
    if (eMeta(a)) return this.legaMeta(a, b, nodo, descrizione);
    if (eMeta(b)) return this.legaMeta(b, a, nodo, descrizione);
    const na = analizzaTipo(a), nb = analizzaTipo(b);
    if (na.k !== nb.k) return false;
    if (na.k === 'nome') return na.nome === nb.nome;
    if (na.k === 'dizionario')
      return this.uguaglia(stampaTipo(na.chiave), stampaTipo(nb.chiave), nodo, descrizione) &&
        this.uguaglia(stampaTipo(na.valore), stampaTipo(nb.valore), nodo, descrizione);
    return this.uguaglia(stampaTipo(na.dentro), stampaTipo(nb.dentro), nodo, descrizione);
  }
  // assegnabilità con vincoli: atteso <- ottenuto (conversioni immutabili,
  // contenitori mutabili invarianti, meta = limite inferiore/superiore)
  assegnabile(atteso, ottenuto, nodo, descrizione = 'uso') {
    if (atteso === ottenuto) return true;
    if (eMeta(atteso)) return this.aggiungiInferiore(atteso, ottenuto, nodo, descrizione);
    if (eMeta(ottenuto)) {
      const na = analizzaTipo(atteso);
      if (na.k === 'forse' || na.k === 'esito')
        return this.aggiungiSuperiore(ottenuto, atteso, nodo, descrizione);
      return this.legaMeta(ottenuto, atteso, nodo, descrizione);
    }
    const a = analizzaTipo(atteso), o = analizzaTipo(ottenuto);
    if (a.k === 'forse') {
      if (o.nome === 'niente') return true;
      return this.assegnabile(stampaTipo(a.dentro),
        stampaTipo(o.k === 'forse' ? o.dentro : o), nodo, descrizione);
    }
    if (a.k === 'esito' && o.k === 'esito')
      return this.assegnabile(stampaTipo(a.dentro), stampaTipo(o.dentro), nodo, descrizione);
    if (a.k === 'lista' && o.k === 'lista')
      return this.uguaglia(stampaTipo(a.dentro), stampaTipo(o.dentro), nodo, descrizione);
    if (a.k === 'puntatore' && o.k === 'puntatore')
      return this.uguaglia(stampaTipo(a.dentro), stampaTipo(o.dentro), nodo, descrizione);
    if (a.k === 'dizionario' && o.k === 'dizionario')
      return this.uguaglia(stampaTipo(a.chiave), stampaTipo(o.chiave), nodo, descrizione) &&
        this.uguaglia(stampaTipo(a.valore), stampaTipo(o.valore), nodo, descrizione);
    return a.k === 'nome' && o.k === 'nome' && a.nome === o.nome;
  }
  // join con vincoli (letterali, limiti inferiori): null se nessun tipo comune
  joinTipi(a, b, nodo, descrizione = 'uso') {
    if (a === b) return a;
    if (eMeta(a)) { this.aggiungiInferiore(a, b, nodo, descrizione); return a; }
    if (eMeta(b)) { this.aggiungiInferiore(b, a, nodo, descrizione); return b; }
    if (a === 'niente') return stampaTipo({ k: 'forse', dentro: analizzaTipo(b) });
    if (b === 'niente') return stampaTipo({ k: 'forse', dentro: analizzaTipo(a) });
    const na = analizzaTipo(a), nb = analizzaTipo(b);
    if (na.k === 'forse' || nb.k === 'forse') {
      const dentro = this.joinTipi(stampaTipo(na.k === 'forse' ? na.dentro : na),
        stampaTipo(nb.k === 'forse' ? nb.dentro : nb), nodo, descrizione);
      return dentro ? stampaTipo({ k: 'forse', dentro: analizzaTipo(dentro) }) : null;
    }
    if (na.k === 'lista' && nb.k === 'lista') {
      const dentro = this.joinTipi(stampaTipo(na.dentro), stampaTipo(nb.dentro), nodo, descrizione);
      return dentro ? `lista[${dentro}]` : null;
    }
    if (na.k === 'puntatore' && nb.k === 'puntatore') {
      const dentro = this.joinTipi(stampaTipo(na.dentro), stampaTipo(nb.dentro), nodo, descrizione);
      return dentro ? `puntatore[${dentro}]` : null;
    }
    if (na.k === 'dizionario' && nb.k === 'dizionario') {
      const chiave = this.joinTipi(stampaTipo(na.chiave), stampaTipo(nb.chiave), nodo, descrizione);
      const valore = chiave && this.joinTipi(stampaTipo(na.valore), stampaTipo(nb.valore), nodo, descrizione);
      return chiave && valore ? `dizionario[${chiave}, ${valore}]` : null;
    }
    if (na.k === 'esito' && nb.k === 'esito') {
      const dentro = this.joinTipi(stampaTipo(na.dentro), stampaTipo(nb.dentro), nodo, descrizione);
      return dentro ? `esito[${dentro}]` : null;
    }
    return null;
  }
  soluzioneMeta(id) {
    const rec = this.radiceMeta(id);
    if (rec.legame) return this.zonka(rec.legame);
    if (rec.inferiore) {
      const inf = this.zonka(rec.inferiore);
      return inf === 'niente' ? 'forse numero' : inf;
    }
    return 'numero'; // default esplicito (proposta 4.5), come i parametri
  }
  zonka(tipo, perMessaggio = false) {
    if (!contieneMeta(tipo)) return stampaTipo(analizzaTipo(tipo));
    const sostituisci = (n) => {
      if (n.k === 'meta') {
        const rec = this.radiceMeta(n.nome);
        if (!rec.legame && !rec.inferiore && perMessaggio) return { k: 'nome', nome: 'numero' };
        return analizzaTipo(this.soluzioneMeta(n.nome));
      }
      if (n.k === 'dizionario')
        return { k: 'dizionario', chiave: sostituisci(n.chiave), valore: sostituisci(n.valore) };
      if (n.dentro) return { k: n.k, dentro: sostituisci(n.dentro) };
      return n;
    };
    return stampaTipo(sostituisci(analizzaTipo(tipo)));
  }
  obbligazione(nodo, messaggio, verifica, effetto) {
    this.obbligazioni.push({ nodo, messaggio, verifica, effetto });
  }
  risolviEVerifica(istruzioni) {
    // pubblica con tipo non determinato nel modulo: annotazione obbligatoria
    for (const pub of this.pubbliche) {
      for (const id of metaIn(pub.tipo)) {
        const rec = this.radiceMeta(id);
        const det = rec.determinante;
        const fileDecl = pub.nodo.span && pub.nodo.span.nomeFile;
        const fileDet = det && det.span && det.span.nomeFile;
        const determinataNelModulo = (rec.legame || (rec.inferiore && rec.inferiore !== 'niente')) &&
          det && (!fileDecl || !fileDet || fileDecl === fileDet);
        if (!determinataNelModulo)
          this.errore(`"${pub.nome}" è pubblica ma il suo tipo non è determinato nel modulo: il tipo di un'API pubblica non può dipendere da chi la importa. Dichiara il tipo, esempio pubblica ${pub.nome}: ${this.zonka(pub.tipo)} = ...`, pub.nodo);
      }
    }
    // effetti differiti (tipi risultato dipendenti da una meta) fino a stabilità
    for (let giro = 0; giro < 10; giro++) {
      let cambiato = false;
      for (const ob of this.obbligazioni)
        if (ob.effetto && ob.effetto(this)) cambiato = true;
      if (!cambiato) break;
    }
    for (const ob of this.obbligazioni)
      if (ob.verifica && !ob.verifica(this))
        this.errore(ob.messaggio, ob.nodo);
    // limiti superiori e domini ristretti contro la soluzione finale
    for (const rec of this.meta.values()) {
      if (rec.genitore) continue;
      const soluzione = this.soluzioneMeta(rec.id);
      if (rec.dominio && !rec.dominio.tipi.includes(soluzione))
        this.errore(`${rec.dominio.messaggio}, non ${soluzione}`,
          rec.determinante && rec.determinante.span
            ? { span: rec.determinante.span }
            : rec.origine ? { span: rec.origine } : null);
      for (const sup of rec.superiori)
        if (!compatibile(this.zonka(sup), soluzione))
          this.erroreConflitto(rec, rec.origine ? { span: rec.origine } : null,
            `questo ${rec.descrizione} finisce di tipo ${soluzione}, incompatibile con un uso che richiede ${this.zonka(sup)}.`);
    }
    this.zonkaAST(istruzioni);
  }
  zonkaAST(istruzioni) {
    const visti = new Set();
    const visita = (v) => {
      if (!v || typeof v !== 'object' || visti.has(v)) return;
      visti.add(v);
      if (Array.isArray(v)) { v.forEach(visita); return; }
      for (const [chiave, valore] of Object.entries(v)) {
        if (chiave === 'span' || chiave === 'definizioni') continue;
        if (typeof valore === 'string' &&
            (chiave.startsWith('tipo') || chiave === 'restituisce') &&
            /^(numero|testo|booleano|niente|forse |lista\[|dizionario\[|esito\[|puntatore\[|u8|u16|u32|u64|i8|i16|i32|i64|usize|isize|\?\d+$)/.test(valore))
          v[chiave] = this.zonka(valore);
        else if (Array.isArray(valore) && (chiave === 'tipiValori' || chiave === 'tipi'))
          v[chiave] = valore.map((t) => (typeof t === 'string' && contieneMeta(t) ? this.zonka(t) : t));
        else visita(valore);
      }
    };
    visita(istruzioni);
    // firme e definizioni: tipi concreti per costruzione, ma zonka per sicurezza
    for (const fn of this.funzioni.values()) {
      fn.parametri = fn.parametri.map((t) => this.zonka(t));
      fn.restituisce = this.zonka(fn.restituisce);
    }
  }
  controlla(istruzioni) {
    // prima passata: strutture ed enumerazioni di primo livello (i tipi
    // possono riferirsi tra loro in avanti)
    for (const istr of istruzioni) {
      if (istr.tipo !== 'struttura' && istr.tipo !== 'enumerazione') continue;
      this.controllaNomeDichiarabile(istr.nome, istr, 'tipo');
      if (this.strutture.has(istr.nome) || this.enumerazioni.has(istr.nome))
        this.errore(`il tipo "${istr.nome}" è già definito: ogni struttura/enumerazione si definisce una volta sola`, istr);
      if (istr.tipo === 'struttura') {
        const visti = new Set();
        for (const campo of istr.campi) {
          if (visti.has(campo.nome))
            this.errore(`campo "${campo.nome}" ripetuto nella struttura "${istr.nome}"`, campo);
          visti.add(campo.nome);
        }
        this.strutture.set(istr.nome, { campi: istr.campi, nodo: istr });
      } else {
        if (!istr.varianti.length)
          this.errore(`l'enumerazione "${istr.nome}" non ha varianti: aggiungi almeno una variante`, istr);
        const viste = new Set();
        for (const variante of istr.varianti) {
          if (viste.has(variante.nome))
            this.errore(`variante "${variante.nome}" ripetuta nella enumerazione "${istr.nome}"`, variante);
          viste.add(variante.nome);
        }
        this.enumerazioni.set(istr.nome, { varianti: istr.varianti, nodo: istr });
      }
    }
    for (const [nome, def] of this.strutture)
      def.campi.forEach((c) => this.validaTipo(c.tipo, c));
    for (const [nome, def] of this.enumerazioni)
      def.varianti.forEach((v) => v.tipi.forEach((t) => this.validaTipo(t, v)));
    this.controllaCicliTipi();
    // firme delle funzioni di primo livello (ricorsione e chiamate in
    // avanti tra funzioni sono ammesse)
    for (const istr of istruzioni) {
      if (istr.tipo !== 'funzione') continue;
      if (istr.nome === 'principale')
        this.errore('"principale" è un nome riservato: è il nome del programma principale, scegli un altro nome per la funzione (una variabile "principale" invece è ammessa)', istr);
      if (this.strutture.has(istr.nome) || this.enumerazioni.has(istr.nome))
        this.errore(`"${istr.nome}" è già il nome di un tipo: una funzione non può chiamarsi così`, istr);
      this.controllaNomeDichiarabile(istr.nome, istr, 'funzione');
      if (this.funzioni.has(istr.nome))
        this.errore(`la funzione "${istr.nome}" è già definita: ogni funzione si definisce una volta sola`, istr);
      istr.parametri.forEach((p) => {
        this.controllaNomeDichiarabile(p.nome, p, 'parametro');
        if (p.tipo) this.validaTipo(p.tipo, istr);
        p.tipoRisolto = p.tipo || 'numero'; // senza annotazione: numero (SPECIFICA)
      });
      const visti = new Set();
      for (const p of istr.parametri) {
        if (visti.has(p.nome)) this.errore(`parametro "${p.nome}" ripetuto nella funzione "${istr.nome}"`, p);
        visti.add(p.nome);
      }
      if (istr.tipoRestituito) this.validaTipo(istr.tipoRestituito, istr);
      const restituisce = istr.tipoRestituito ||
        (this.haRestituzioneConValore(istr.corpo) ? 'numero' : 'niente');
      istr.firma = { parametri: istr.parametri.map((p) => p.tipoRisolto), restituisce };
      this.funzioni.set(istr.nome, { ...istr.firma, nodo: istr });
    }
    const contesto = { inFunzione: false, cicli: 0, pericoloso: 0, tipoRestituito: null, nomeFunzione: null, globali: new Set(), locali: new Set(), costanti: new Set(), costantiGlobali: new Set(), globaliSystems: new Set(), localiDichiarate: new Set(), parametri: new Set() };
    this.blocco(istruzioni, new Map(), contesto, true);
    this.risolviEVerifica(istruzioni);
    istruzioni.definizioni = { strutture: this.strutture, enumerazioni: this.enumerazioni };
    return istruzioni;
  }
  // un valore predefinito deve essere costruibile: niente cicli diretti
  // struttura->campo o enumerazione->prima variante (passa da forse/lista/
  // dizionario per i tipi ricorsivi, esempio lista[Nodo])
  controllaCicliTipi() {
    const archi = new Map();
    const diretti = (tipi) => tipi.filter((t) => this.strutture.has(t) || this.enumerazioni.has(t));
    for (const [nome, def] of this.strutture)
      archi.set(nome, diretti(def.campi.map((c) => c.tipo)));
    for (const [nome, def] of this.enumerazioni)
      archi.set(nome, diretti(def.varianti[0].tipi));
    const stato = new Map(); // 1 = in visita, 2 = fatto
    const visita = (nome, percorso) => {
      if (stato.get(nome) === 2) return;
      if (stato.get(nome) === 1) {
        const def = this.strutture.get(nome) || this.enumerazioni.get(nome);
        this.errore(
          `tipo ricorsivo diretto (${[...percorso, nome].join(' contiene ')}): un valore predefinito sarebbe infinito, usa forse ${nome} o lista[${nome}] per il riferimento ricorsivo`,
          def.nodo);
      }
      stato.set(nome, 1);
      for (const vicino of archi.get(nome) || []) visita(vicino, [...percorso, nome]);
      stato.set(nome, 2);
    };
    for (const nome of archi.keys()) visita(nome, []);
  }
  haRestituzioneConValore(istruzioni) {
    for (const istr of istruzioni) {
      if (istr.tipo === 'restituisci' && istr.valore) return true;
      if (istr.tipo === 'se') {
        if (istr.rami.some((r) => this.haRestituzioneConValore(r.corpo))) return true;
        if (istr.altrimenti && this.haRestituzioneConValore(istr.altrimenti)) return true;
      }
      if (['mentre', 'ripeti', 'per', 'pericoloso'].includes(istr.tipo) && this.haRestituzioneConValore(istr.corpo)) return true;
      if (istr.tipo === 'scegli' && istr.casi.some((c) => this.haRestituzioneConValore(c.corpo))) return true;
    }
    return false;
  }
  garantisceRestituzione(istruzioni) {
    for (const istr of istruzioni) {
      if (istr.tipo === 'restituisci' && istr.valore) return true;
      if (istr.tipo === 'pericoloso' && this.garantisceRestituzione(istr.corpo)) return true;
      if (istr.tipo === 'se' && istr.altrimenti &&
          istr.rami.every((r) => this.garantisceRestituzione(r.corpo)) &&
          this.garantisceRestituzione(istr.altrimenti)) return true;
      // scegli è esaustivo per controllo tipi: garantisce se ogni caso garantisce
      if (istr.tipo === 'scegli' && istr.casi.length &&
          istr.casi.every((c) => this.garantisceRestituzione(c.corpo))) return true;
    }
    return false;
  }
  controllaNomeDichiarabile(nome, nodo, cosa) {
    if (NOMI_RISERVATI.has(nome) || INCORPORATE.includes(nome))
      this.errore(`"${nome}" è un nome riservato di Dante (funzione incorporata o tipo): scegli un altro nome per ${cosa}`, nodo);
  }
  // costante = legame fisso (controllo solo statico): il nome non si
  // riassegna né si riusa come variabile di ciclo/cattura, ma il
  // contenuto resta modificabile (aggiungi su una lista costante,
  // campo di una struttura costante). Un parametro con lo stesso nome
  // di una costante globale la nasconde e resta riassegnabile.
  erroreSeCostante(nome, nodo, contesto, azione) {
    const locale = contesto.costanti && contesto.costanti.has(nome);
    const globale = contesto.inFunzione && contesto.costantiGlobali &&
      contesto.costantiGlobali.has(nome) && !contesto.locali.has(nome);
    if (!locale && !globale) return;
    const mostrato = (nodo && nodo.nomeVisualizzato) || nome;
    this.errore(
      `"${mostrato}" è una costante: ${azione}. Il legame è fisso, ma il contenuto resta modificabile (esempio aggiungi su una lista costante)`,
      nodo);
  }
  // F2 revisione M14: per/cattura omonimi di una globale systems
  // creerebbero uno slot locale che dirotta le letture mentre le
  // scritture marcate vanno alla globale: due storage, errore statico.
  erroreSeGlobaleSystems(nome, ambiente, contesto, nodo, azione) {
    if (!contesto.inFunzione || !contesto.globali.has(nome) ||
        contesto.parametri.has(nome) || contesto.localiDichiarate.has(nome))
      return;
    const tipo = ambiente.get(nome);
    if (contesto.globaliSystems.has(nome) || eBasso(tipo || '') ||
        ePuntatore(tipo || '') || tipo === 'booleano')
      this.errore(`"${nome}" è una globale systems (stato kernel): ${azione} creerebbe uno slot locale che nasconde la globale, usa un altro nome`, nodo);
  }
  controllaNomeVariabile(nome, nodo, contesto, tipoEsistente) {
    this.controllaNomeDichiarabile(nome, nodo, 'la variabile');
    if (this.funzioni.has(nome))
      this.errore(`"${nome}" è già il nome di una funzione: una variabile non può chiamarsi così`, nodo);
    if (this.strutture.has(nome) || this.enumerazioni.has(nome))
      this.errore(`"${nome}" è già il nome di un tipo: una variabile non può chiamarsi così`, nodo);
    // Eccezione systems dichiarata: globali di tipo fisso/puntatore sono
    // stato kernel (tick, contatori handler) e si riassegnano in funzione.
    if (contesto.inFunzione && contesto.globali.has(nome) && !contesto.locali.has(nome) &&
        !eBasso(tipoEsistente || '') && !ePuntatore(tipoEsistente || '') &&
        tipoEsistente !== 'booleano')
      this.errore(`"${nome}" è una variabile globale: dentro una funzione le globali si leggono ma non si riassegnano, usa un altro nome per la variabile locale`, nodo);
  }
  blocco(istruzioni, ambiente, contesto, primoLivello = false) {
    for (const istr of istruzioni) this.istruzione(istr, ambiente, contesto, primoLivello);
  }
  istruzione(istr, ambiente, contesto, primoLivello) {
    switch (istr.tipo) {
      case 'scrivi': istr.argomenti.forEach((a) => this.tipoDi(a, ambiente, contesto)); break;
      case 'struttura': case 'enumerazione': {
        if (!primoLivello)
          this.errore(`le ${istr.tipo === 'struttura' ? 'strutture' : 'enumerazioni'} si definiscono solo a primo livello del programma`, istr);
        if (ambiente.has(istr.nome))
          this.errore(`"${istr.nome}" è già una variabile: un tipo non può chiamarsi così`, istr);
        break;
      }
      case 'importa':
        this.errore('"importa" si usa solo a primo livello del programma', istr);
        break;
      case 'scegli': this.controllaScegli(istr, ambiente, contesto); break;
      case 'pericoloso':
        this.blocco(istr.corpo, ambiente,
          { ...contesto, pericoloso: (contesto.pericoloso || 0) + 1 });
        break;
      case 'assegna': {
        if (istr.destinazione) {
          // campo di struttura o elemento di lista/dizionario: si modifica
          // il contenuto, anche di una globale dentro una funzione (come
          // aggiungi su una lista globale); il nome non viene riassegnato
          const tipoDest = this.tipoDestinazione(istr, ambiente, contesto);
          const ottenuto = this.tipoDi(istr.valore, ambiente, contesto);
          if (istr.operatore !== '=') {
            const risultato = this.tipoBinaria(istr.operatore.slice(0, -1), tipoDest, ottenuto, istr);
            if (!this.assegnabile(tipoDest, risultato, istr, 'aggiornamento di elemento/campo'))
              this.errore(`questa destinazione è di tipo ${this.mostraTipo(tipoDest)}, non puoi aggiornarla con un ${this.mostraTipo(risultato)}`, istr);
          } else if (!this.assegnabile(tipoDest, ottenuto, istr, 'assegnazione a elemento/campo')) {
            this.errore(`questa destinazione è di tipo ${this.mostraTipo(tipoDest)} ma le assegni un ${this.mostraTipo(ottenuto)}: in Dante i tipi non si mescolano`, istr);
          }
          break;
        }
        const ottenuto = this.tipoDi(istr.valore, ambiente,
          primoLivello && !contesto.inFunzione
            ? { ...contesto, inizializzatoreGlobale: true } : contesto);
        if (istr.tipoDichiarato) this.validaTipo(istr.tipoDichiarato, istr);
        const esistente = ambiente.get(istr.nome);
        // Globale systems (tipo fisso/puntatore/booleano) riassegnata in
        // funzione: scrive la globale in TUTTI i motori (interprete, IR
        // hosted, freestanding), mai un'ombra locale. Il primo uso la
        // registra; i successivi restano globali anche se il nome è
        // ormai in contesto.locali.
        if (contesto.inFunzione && contesto.globali.has(istr.nome) &&
            !contesto.parametri.has(istr.nome) &&
            !contesto.localiDichiarate.has(istr.nome) &&
            (eBasso(esistente || '') || ePuntatore(esistente || '') ||
             esistente === 'booleano')) {
          if (istr.tipoDichiarato && contesto.globaliSystems.has(istr.nome))
            this.errore(`"${istr.nome}" è già usata come globale systems in questa funzione: non puoi ridichiararla locale annotata, usa un altro nome`, istr);
          if (istr.tipoDichiarato) {
            // F5 Systems 2.0: ombra annotata DOPO una lettura del nome
            // farebbe leggere allo slot locale (default) anche le
            // letture precedenti, non la globale: errore statico.
            if (contesto.letti && contesto.letti.has(istr.nome) &&
                !contesto.localiDichiarate.has(istr.nome))
              this.errore(`"${istr.nome}" è già stata letta in questa funzione: dichiarare ora una locale annotata omonima cambierebbe il significato delle letture precedenti (slot locale invece della globale), dichiara l'ombra prima di usarla o usa un altro nome`, istr);
            // dichiarazione locale esplicita annotata: ombra lecita,
            // la globale non viene toccata (F3 revisione M14)
            contesto.localiDichiarate.add(istr.nome);
          } else if (contesto.globaliSystems.has(istr.nome) ||
                     !contesto.locali.has(istr.nome)) {
            istr.globaleSystems = true;
            contesto.globaliSystems.add(istr.nome);
          }
        }
        if (istr.operatore !== '=') {
          this.erroreSeCostante(istr.nome, istr, contesto,
            `non si può aggiornare con ${istr.operatore}`);
          if (!esistente)
            this.errore(`la variabile "${istr.nome}" non esiste ancora: creala con ${istr.nome} = ... prima di usare ${istr.operatore}`, istr, 'dante.nome-non-definito');
          const risultato = this.tipoBinaria(istr.operatore.slice(0, -1), esistente, ottenuto, istr);
          if (!this.assegnabile(esistente, risultato, istr, `aggiornamento di "${istr.nome}"`))
            this.errore(`"${istr.nome}" è di tipo ${this.mostraTipo(esistente)}, non puoi aggiornarla con un ${this.mostraTipo(risultato)}`, istr);
          istr.tipoVariabile = (ambiente.dichiarati && ambiente.dichiarati.get(istr.nome)) || esistente;
          istr.tipoVista = esistente;
          break;
        }
        if (istr.costante && esistente)
          this.errore(`"${istr.nomeVisualizzato || istr.nome}" esiste già: una costante si dichiara una volta sola nello stesso scope e non si può ridichiarare`, istr);
        if (!istr.costante)
          this.erroreSeCostante(istr.nome, istr, contesto, 'non si può riassegnare');
        this.controllaNomeVariabile(istr.nome, istr, contesto, esistente);
        if (contesto.inFunzione) contesto.locali.add(istr.nome);
        const dichiaratoSlot = ambiente.dichiarati && ambiente.dichiarati.get(istr.nome);
        const tipoSlot = dichiaratoSlot || esistente;
        if (istr.tipoDichiarato && tipoSlot &&
            !this.uguaglia(tipoSlot, istr.tipoDichiarato, istr, `annotazione di "${istr.nome}"`))
          this.errore(`"${istr.nome}" era già di tipo ${this.mostraTipo(tipoSlot)}, non può diventare ${istr.tipoDichiarato}`, istr);
        const tipoFinale = istr.tipoDichiarato || tipoSlot || ottenuto;
        if (!this.assegnabile(tipoFinale, ottenuto, istr, `assegnazione a "${istr.nome}"`))
          this.errore(`"${istr.nome}" è di tipo ${this.mostraTipo(tipoFinale)} ma le assegni un ${this.mostraTipo(ottenuto)}: in Dante i tipi non si mescolano`, istr);
        // vista dopo l'assegnazione: dentro un ramo ristretto, x = 7 resta
        // "presente", x = niente torna forse
        const vista = dichiaratoSlot
          ? (ottenuto === 'niente' ? dichiaratoSlot : ottenuto)
          : tipoFinale;
        ambiente.set(istr.nome, vista);
        if (istr.costante) {
          if (!contesto.costanti) contesto.costanti = new Set();
          contesto.costanti.add(istr.nome);
        }
        if (!contesto.inFunzione) contesto.globali.add(istr.nome);
        if (istr.pubblica && primoLivello && !esistente)
          this.pubbliche.push({ nome: istr.nome, tipo: tipoFinale, nodo: istr, costante: !!istr.costante });
        istr.tipoVariabile = tipoFinale;
        break;
      }
      case 'se': {
        // la condizione di un "altrimenti se" (e il corpo di
        // "altrimenti") si valuta sapendo che le condizioni precedenti
        // sono false: se x == niente { } altrimenti se x > 5 restringe
        // x a presente (A9). Le dichiarazioni dei rami si fondono
        // nell'ambiente come prima (scope = funzione/programma).
        const precedenti = [];
        for (const ramo of istr.rami) {
          const ambCondizione = copiaAmbiente(ambiente);
          for (const cond of precedenti) this.restringi(cond, ambCondizione, false);
          const t = this.tipoDi(ramo.condizione, ambCondizione, contesto);
          if (!this.assegnabile('booleano', t, ramo.condizione, 'condizione di "se"'))
            this.errore(`la condizione di "se" deve essere vero o falso (booleano), non ${this.mostraTipo(t)}`, ramo.condizione);
          const ambRamo = copiaAmbiente(ambCondizione);
          this.restringi(ramo.condizione, ambRamo, true);
          this.blocco(ramo.corpo, ambRamo, contesto);
          this.fondiRamo(ambiente, ambRamo, contesto);
          precedenti.push(ramo.condizione);
        }
        if (istr.altrimenti) {
          const ambAlt = copiaAmbiente(ambiente);
          for (const cond of precedenti) this.restringi(cond, ambAlt, false);
          this.blocco(istr.altrimenti, ambAlt, contesto);
          this.fondiRamo(ambiente, ambAlt, contesto);
        }
        break;
      }
      case 'mentre': {
        const t = this.tipoDi(istr.condizione, ambiente, contesto);
        if (!this.assegnabile('booleano', t, istr.condizione, 'condizione di "mentre"'))
          this.errore(`la condizione di "mentre" deve essere booleano, non ${this.mostraTipo(t)}`, istr.condizione);
        const ambCorpo = copiaAmbiente(ambiente);
        this.restringi(istr.condizione, ambCorpo, true);
        this.blocco(istr.corpo, ambCorpo, { ...contesto, cicli: contesto.cicli + 1 });
        this.fondiRamo(ambiente, ambCorpo, contesto);
        break;
      }
      case 'ripeti': {
        const t = this.tipoDi(istr.volte, ambiente, contesto);
        if (!this.assegnabile('numero', t, istr.volte, 'volte di "ripeti"'))
          this.errore(`ripeti vuole un numero di volte, non ${this.mostraTipo(t)}`, istr.volte);
        this.blocco(istr.corpo, ambiente, { ...contesto, cicli: contesto.cicli + 1 });
        break;
      }
      case 'per': {
        const t = this.tipoDi(istr.lista, ambiente, contesto);
        istr.tipoSorgente = t;
        let elemento;
        if (eLista(t)) elemento = dentroLista(t);
        else if (t === 'testo') elemento = 'testo';
        else if (eDizionario(t)) elemento = partiDizionario(t)[0]; // chiavi, in ordine di inserimento
        else if (eMeta(t)) {
          elemento = this.nuovaMeta(istr, 'elemento del ciclo "per"');
          const sorgente = t, elem = elemento;
          this.obbligazione(istr.lista,
            `per...in vuole una lista, un testo o un dizionario (ne visita le chiavi): il tipo di questo valore non è determinato, annota il contenitore, esempio x: lista[numero] = []`,
            (c) => {
              const st = c.zonka(sorgente);
              return eLista(st) || st === 'testo' || eDizionario(st);
            },
            (c) => {
              const st = c.zonka(sorgente);
              const atteso = eLista(st) ? dentroLista(st) : st === 'testo' ? 'testo'
                : eDizionario(st) ? partiDizionario(st)[0] : null;
              if (atteso && c.zonka(elem) !== atteso) {
                if (!c.legaMeta(elem, atteso, istr, 'elemento del ciclo "per"'))
                  c.erroreConflitto(c.radiceMeta(elem), istr,
                    `l'elemento del ciclo "per" è ${atteso}, non può essere usato come ${c.zonka(elem)}.`);
                return true;
              }
              return false;
            });
        }
        else this.errore(`per...in vuole una lista, un testo o un dizionario (ne visita le chiavi), non ${this.mostraTipo(t)}`, istr.lista);
        const esistente = ambiente.get(istr.variabile);
        this.erroreSeGlobaleSystems(istr.variabile, ambiente, contesto, istr,
          'usarla come variabile del ciclo "per"');
        this.erroreSeCostante(istr.variabile, istr, contesto,
          'non si può usare come variabile del ciclo "per"');
        this.controllaNomeVariabile(istr.variabile, istr, contesto);
        if (contesto.inFunzione) contesto.locali.add(istr.variabile);
        // scope = funzione o programma, i blocchi non creano scope: riusare
        // nel ciclo una variabile/parametro di altro tipo è un errore anche
        // dentro una funzione, come a livello globale e nelle catture di
        // scegli (audit A2); stesso tipo e raffinamento da vuoto restano ok
        if (esistente && !this.uguaglia(esistente, elemento, istr, `variabile del ciclo "${istr.variabile}"`))
          this.errore(`"${istr.variabile}" è già di tipo ${this.mostraTipo(esistente)}, ma il ciclo le assegna valori ${this.mostraTipo(elemento)}: usa un altro nome`, istr);
        ambiente.set(istr.variabile, elemento);
        if (!contesto.inFunzione) contesto.globali.add(istr.variabile);
        istr.tipoElemento = elemento;
        this.blocco(istr.corpo, ambiente, { ...contesto, cicli: contesto.cicli + 1 });
        break;
      }
      case 'funzione': {
        if (!primoLivello)
          this.errore('le funzioni si definiscono solo a primo livello del programma, non dentro blocchi o altre funzioni', istr);
        if (ambiente.has(istr.nome))
          this.errore(`"${istr.nome}" è già una variabile: una funzione non può chiamarsi così`, istr);
        for (const p of istr.parametri)
          if (this.funzioni.has(p.nome))
            this.errore(`il parametro "${p.nome}" ha lo stesso nome di una funzione: scegli un altro nome`, p);
        const locale = copiaAmbiente(ambiente); // vede le globali dichiarate prima
        istr.parametri.forEach((p) => locale.set(p.nome, p.tipoRisolto));
        const ctx = {
          inFunzione: true, cicli: 0, pericoloso: 0,
          tipoRestituito: istr.firma.restituisce, nomeFunzione: istr.nome,
          globali: new Set(contesto.globali),
          locali: new Set(istr.parametri.map((p) => p.nome)),
          costanti: new Set(),
          costantiGlobali: new Set(contesto.costanti || []),
          globaliSystems: new Set(), localiDichiarate: new Set(),
          letti: new Set(),
          parametri: new Set(istr.parametri.map((p) => p.nome)),
        };
        this.blocco(istr.corpo, locale, ctx);
        if (istr.firma.restituisce !== 'niente' && !this.garantisceRestituzione(istr.corpo))
          this.errore(`la funzione "${istr.nome}" dichiara di restituire ${istr.firma.restituisce} ma potrebbe finire senza restituire: aggiungi "restituisci ..." in tutti i rami`, istr);
        break;
      }
      case 'restituisci': {
        if (!contesto.inFunzione)
          this.errore('"restituisci" si usa solo dentro una funzione', istr);
        const atteso = contesto.tipoRestituito;
        if (!istr.valore) {
          if (atteso !== 'niente')
            this.errore(`la funzione "${contesto.nomeFunzione}" deve restituire un ${atteso}: scrivi "restituisci" seguito dal valore`, istr);
          break;
        }
        const t = this.tipoDi(istr.valore, ambiente, contesto);
        if (!this.assegnabile(atteso, t, istr, `ritorno di "${contesto.nomeFunzione}"`))
          this.errore(`la funzione "${contesto.nomeFunzione}" dichiara di restituire ${atteso} ma restituisce ${this.mostraTipo(t)}`, istr);
        break;
      }
      case 'salta': case 'fermati':
        if (!contesto.cicli)
          this.errore(`"${istr.tipo}" si usa solo dentro un ciclo (mentre, ripeti, per)`, istr);
        break;
      case 'espressione': this.tipoDi(istr.expr, ambiente, contesto); break;
    }
  }
  // tipo della destinazione di un'assegnazione a campo/elemento; annota
  // istr.tipoDestinazione e i tipi di oggetto/indice per IR e interprete
  tipoDestinazione(istr, ambiente, contesto) {
    const dest = istr.destinazione;
    if (dest.tipo === 'unaria' && dest.op === '*') {
      if (!contesto.pericoloso)
        this.errore('scrivere attraverso un puntatore è un\'operazione pericolosa: mettila in un blocco pericoloso { ... }', dest);
      const t = this.tipoDi(dest.expr, ambiente, contesto);
      if (!ePuntatore(t))
        this.errore(`puoi scrivere attraverso solo un puntatore, non ${this.mostraTipo(t)}`, dest);
      const dentro = dentroPuntatore(t);
      if (!eBasso(dentro) && !ePuntatore(dentro))
        this.errore(`scrivere un puntatore[${dentro}] non è ammesso: solo tipi fissi e puntatori`, dest);
      istr.tipoDestinazione = dentro;
      return dentro;
    }
    if (dest.tipo === 'campo') {
      const tOggetto = this.tipoDi(dest.oggetto, ambiente, contesto);
      const def = this.strutture.get(tOggetto);
      if (!def)
        this.errore(`puoi assegnare un campo solo a una struttura, non a ${tOggetto}`, dest);
      const indice = def.campi.findIndex((c) => c.nome === dest.campo);
      if (indice < 0)
        this.errore(`la struttura ${tOggetto} non ha un campo "${dest.campo}" (campi: ${def.campi.map((c) => c.nome).join(', ') || 'nessuno'})`, dest, 'dante.nome-non-definito');
      dest.indiceCampo = indice;
      dest.nomeTipoStruttura = tOggetto;
      istr.tipoDestinazione = def.campi[indice].tipo;
      return istr.tipoDestinazione;
    }
    // indice: lista[...] o dizionario[...]
    const tOggetto = this.tipoDi(dest.lista, ambiente, contesto);
    const tIndice = this.tipoDi(dest.indice, ambiente, contesto);
    dest.tipoOggetto = tOggetto;
    if (eLista(tOggetto)) {
      if (!this.assegnabile('numero', tIndice, dest.indice, 'indice di lista'))
        this.errore(`l'indice di una lista deve essere un numero, non ${this.mostraTipo(tIndice)}`, dest.indice);
      istr.tipoDestinazione = dentroLista(tOggetto);
      return istr.tipoDestinazione;
    }
    if (eDizionario(tOggetto)) {
      const [chiave, valore] = partiDizionario(tOggetto);
      if (!this.uguaglia(chiave, tIndice, dest.indice, 'chiave di dizionario'))
        this.errore(`la chiave di questo dizionario deve essere ${this.mostraTipo(chiave)}, non ${this.mostraTipo(tIndice)}`, dest.indice);
      dest.tipoIndice = tIndice;
      istr.tipoDestinazione = valore;
      return valore;
    }
    if (eMeta(tOggetto)) {
      // contenitore non ancora determinato (es. risultato di oppure()):
      // indice testo/booleano lo determina come dizionario, indice
      // numero come lista — i dizionari vuoti nascono già
      // dizionario[α, β], quindi qui resta il caso meta libera
      const elemento = this.nuovaMeta(dest, 'elemento di contenitore');
      if (tIndice === 'testo' || tIndice === 'booleano') {
        this.legaMeta(tOggetto, `dizionario[${tIndice}, ${elemento}]`, dest, 'assegnazione a elemento');
        dest.tipoOggetto = `dizionario[${tIndice}, ${elemento}]`;
        dest.tipoIndice = tIndice;
      } else {
        this.legaMeta(tOggetto, `lista[${elemento}]`, dest, 'assegnazione a elemento');
        if (!this.assegnabile('numero', tIndice, dest.indice, 'indice di lista'))
          this.errore(`l'indice di una lista deve essere un numero, non ${this.mostraTipo(tIndice)}`, dest.indice);
        dest.tipoOggetto = `lista[${elemento}]`;
      }
      istr.tipoDestinazione = elemento;
      return elemento;
    }
    this.errore(`puoi assegnare un elemento solo a una lista o un dizionario, non a ${this.mostraTipo(tOggetto)}`, dest);
  }
  registraCattura(nome, tipo, ambiente, contesto, nodo) {
    if (nome === '_') return;
    this.erroreSeGlobaleSystems(nome, ambiente, contesto, nodo,
      'usarla come nome catturato in "scegli"');
    this.erroreSeCostante(nome, nodo, contesto,
      'non si può usare come nome catturato in "scegli"');
    this.controllaNomeVariabile(nome, nodo, contesto);
    if (contesto.inFunzione) contesto.locali.add(nome);
    const esistente = ambiente.get(nome);
    if (esistente && !this.uguaglia(esistente, tipo, nodo, `cattura di "${nome}"`))
      this.errore(`"${nome}" è già di tipo ${this.mostraTipo(esistente)}, ma qui cattura un valore ${this.mostraTipo(tipo)}: usa un altro nome`, nodo);
    ambiente.set(nome, tipo);
  }
  controllaScegli(istr, ambiente, contesto) {
    let t = this.tipoDi(istr.valore, ambiente, contesto);
    // valore non ancora determinato: il primo modello lo determina
    if (eMeta(t)) {
      const modelli = istr.casi.map((c) => c.modello.tipo);
      if (modelli.includes('successo') || modelli.includes('errore'))
        t = `esito[${this.nuovaMeta(istr, 'valore di successo')}]`;
      else if (istr.casi.some((c) => c.modello.tipo === 'letterale' && c.modello.valore === null))
        t = `forse ${this.nuovaMeta(istr, 'valore presente')}`;
      else if (istr.casi.some((c) => c.modello.tipo === 'variante'))
        t = istr.casi.find((c) => c.modello.tipo === 'variante').modello.nomeTipo;
      else if (istr.casi.some((c) => c.modello.tipo === 'letterale')) {
        const v = istr.casi.find((c) => c.modello.tipo === 'letterale').modello.valore;
        t = typeof v === 'number' ? 'numero' : typeof v === 'string' ? 'testo' : 'booleano';
      }
      if (!eMeta(t)) this.legaMeta(istr.valore.tipoInferito, t, istr, 'valore di "scegli"');
    }
    istr.tipoValore = t;
    if (eLista(t) || eDizionario(t) || this.strutture.has(t) || t === 'niente')
      this.errore(`"scegli" vuole un numero, un testo, un booleano, una enumerazione, un esito o un forse, non ${t}: per gli altri tipi usa "se"`, istr.valore);
    if (!istr.casi.length)
      this.errore('"scegli" senza casi: aggiungi almeno un "caso" o "altrimenti"', istr);
    const visti = new Set();
    let esaustivo = false;
    let copertoNiente = false;
    istr.casi.forEach((caso, indiceCaso) => {
      const modello = caso.modello;
      if (esaustivo)
        this.errore('questo caso non si raggiunge mai: un caso precedente cattura già tutti i valori', modello.span ? modello : istr);
      const ambCaso = copiaAmbiente(ambiente);
      const segna = (chiave) => {
        if (visti.has(chiave))
          this.errore('caso ripetuto in "scegli": questo valore è già coperto da un caso precedente', modello);
        visti.add(chiave);
      };
      if (modello.tipo === 'altrimenti') {
        if (indiceCaso !== istr.casi.length - 1)
          this.errore('"altrimenti" in "scegli" deve essere l\'ultimo caso', istr);
        esaustivo = true;
      } else if (modello.tipo === 'cattura') {
        const tipoCattura = copertoNiente && eForse(t) ? dentroForse(t) : t;
        modello.tipoCattura = tipoCattura;
        this.registraCattura(modello.nome, tipoCattura, ambCaso, contesto, modello);
        esaustivo = true;
      } else if (modello.tipo === 'letterale') {
        const tv = modello.valore === null ? 'niente'
          : typeof modello.valore === 'number' ? 'numero'
          : typeof modello.valore === 'string' ? 'testo' : 'booleano';
        if (modello.valore === null) {
          if (!eForse(t))
            this.errore(`caso niente: il valore di "scegli" è ${this.mostraTipo(t)}, non un forse: niente non può capitare`, modello);
          copertoNiente = true;
        } else if (!this.uguaglia(eForse(t) ? dentroForse(t) : t, tv, modello, 'caso di "scegli"')) {
          this.errore(`caso ${JSON.stringify(modello.valore)}: il valore di "scegli" è ${this.mostraTipo(t)}, non ${tv}`, modello);
        }
        segna('letterale:' + JSON.stringify(modello.valore));
        if (t === 'booleano' && visti.has('letterale:true') && visti.has('letterale:false'))
          esaustivo = true;
      } else if (modello.tipo === 'variante') {
        const def = this.enumerazioni.get(t);
        if (!def || modello.nomeTipo !== t)
          this.errore(`caso ${modello.nomeTipo}.${modello.variante}: il valore di "scegli" è ${t}, non ${modello.nomeTipo}`, modello);
        const indiceVariante = def.varianti.findIndex((v) => v.nome === modello.variante);
        if (indiceVariante < 0)
          this.errore(`l'enumerazione ${t} non ha una variante "${modello.variante}" (varianti: ${def.varianti.map((v) => v.nome).join(', ')})`, modello, 'dante.nome-non-definito');
        const variante = def.varianti[indiceVariante];
        if (modello.nomi.length !== variante.tipi.length)
          this.errore(`la variante ${t}.${variante.nome} porta ${variante.tipi.length} valori, nel caso ne hai nominati ${modello.nomi.length}: scrivi caso ${t}.${variante.nome}(${variante.tipi.map(() => 'nome').join(', ')})`, modello);
        modello.indiceVariante = indiceVariante;
        modello.tipiValori = variante.tipi;
        modello.nomi.forEach((nome, i) =>
          this.registraCattura(nome, variante.tipi[i], ambCaso, contesto, modello));
        segna('variante:' + modello.variante);
        if (def.varianti.every((v) => visti.has('variante:' + v.nome))) esaustivo = true;
      } else if (modello.tipo === 'successo' || modello.tipo === 'errore') {
        if (!eEsito(t))
          this.errore(`caso ${modello.tipo}(...): il valore di "scegli" è ${t}, non un esito`, modello);
        const tipoCattura = modello.tipo === 'successo' ? dentroEsito(t) : 'testo';
        modello.tipoCattura = tipoCattura;
        this.registraCattura(modello.nome, tipoCattura, ambCaso, contesto, modello);
        segna(modello.tipo);
        if (visti.has('successo') && visti.has('errore')) esaustivo = true;
      }
      this.blocco(caso.corpo, ambCaso, contesto);
      this.fondiRamo(ambiente, ambCaso, contesto);
    });
    if (!esaustivo)
      this.errore('"scegli" non copre tutti i casi possibili: aggiungi "altrimenti { ... }" o i casi mancanti', istr);
  }
  // Le variabili dichiarate in un ramo/ciclo restano visibili dopo (scope =
  // funzione o programma), con valore predefinito se il ramo non è eseguito.
  // Il restringimento forse->presente NON esce dal ramo.
  fondiRamo(ambiente, ambRamo, contesto) {
    if (!ambiente.daRami) ambiente.daRami = new Set();
    for (const [k, v] of ambRamo) {
      if (!ambiente.has(k)) {
        ambiente.set(k, v);
        ambiente.daRami.add(k);
        if (!contesto.inFunzione) contesto.globali.add(k);
      } else if (ambiente.daRami.has(k) &&
          !(ambRamo.dichiarati && ambRamo.dichiarati.has(k))) {
        // dichiarata in due rami: i tipi devono coincidere (le meta si
        // unificano; il restringimento forse non esce dal ramo)
        if (!this.uguaglia(ambiente.get(k), v, null, `dichiarazione di "${k}" in rami diversi`))
          this.errore(`"${k}" è dichiarata con tipi diversi nei rami (${this.mostraTipo(ambiente.get(k))} e ${this.mostraTipo(v)}): usa un solo tipo o nomi diversi`, null);
      }
    }
  }
  // se x != niente { ... }: dentro il ramo x è sicuramente presente
  restringi(condizione, ambiente, ramoVero) {
    if (condizione.tipo === 'unaria' && condizione.op === 'non') {
      this.restringi(condizione.expr, ambiente, !ramoVero); return;
    }
    if (condizione.tipo !== 'binaria') return;
    if (condizione.op === 'e' && ramoVero) {
      this.restringi(condizione.sx, ambiente, true);
      this.restringi(condizione.dx, ambiente, true);
      return;
    }
    if (condizione.op === 'o' && !ramoVero) {
      this.restringi(condizione.sx, ambiente, false);
      this.restringi(condizione.dx, ambiente, false);
      return;
    }
    const { op, sx, dx } = condizione;
    if (op !== '==' && op !== '!=') return;
    const nome = sx.tipo === 'nome' && dx.tipo === 'letterale' && dx.valore === null ? sx.nome
      : dx.tipo === 'nome' && sx.tipo === 'letterale' && sx.valore === null ? dx.nome : null;
    if (!nome) return;
    const presente = (op === '!=') === ramoVero;
    let t = ambiente.get(nome);
    if (presente && t && eMeta(t)) {
      const dentro = this.nuovaMeta(condizione, 'valore presente');
      this.legaMeta(t, `forse ${dentro}`, condizione, `controllo di presenza di "${nome}"`);
      t = `forse ${dentro}`;
      ambiente.set(nome, t);
    }
    if (presente && t && eForse(t)) {
      if (!ambiente.dichiarati) ambiente.dichiarati = new Map();
      if (!ambiente.dichiarati.has(nome)) ambiente.dichiarati.set(nome, t);
      ambiente.set(nome, dentroForse(t));
    }
  }
  validaTipo(t, nodo) {
    if (t === 'niente') return;
    if (eForse(t)) {
      const dentro = dentroForse(t);
      if (dentro === 'niente' || eForse(dentro))
        this.errore(`tipo non valido "${t}": dopo "forse" serve un tipo vero, esempio forse numero`, nodo);
      this.validaTipo(dentro, nodo); return;
    }
    if (TIPI_BASE.has(t) || eBasso(t)) return;
    if (ePuntatore(t)) { this.validaTipo(dentroPuntatore(t), nodo); return; }
    if (eLista(t)) {
      const dentro = dentroLista(t);
      if (dentro === 'niente')
        this.errore(`tipo non valido "${t}": una lista di niente non ha senso, usa lista[forse numero]`, nodo);
      this.validaTipo(dentro, nodo); return;
    }
    if (eDizionario(t)) {
      const [chiave, valore] = partiDizionario(t);
      if (!TIPI_BASE.has(chiave))
        this.errore(`tipo non valido "${t}": la chiave di un dizionario deve essere testo, numero o booleano`, nodo);
      if (valore === 'niente')
        this.errore(`tipo non valido "${t}": un dizionario di niente non ha senso, usa dizionario[testo, forse numero]`, nodo);
      this.validaTipo(valore, nodo); return;
    }
    if (eEsito(t)) {
      const dentro = dentroEsito(t);
      if (dentro === 'niente' || eEsito(dentro))
        this.errore(`tipo non valido "${t}": dentro esito[...] serve il tipo del valore in caso di successo, esempio esito[numero]`, nodo);
      this.validaTipo(dentro, nodo); return;
    }
    if (this.strutture.has(t) || this.enumerazioni.has(t)) return;
    if (t.includes('.'))
      this.errore(`tipo qualificato "${t}" non riconosciuto: l'accesso qualificato richiede un alias dichiarato con importa "..." come ${t.split('.')[0]} e un tipo pubblico di quel modulo (i tipi privati non sono accessibili)`, nodo, 'dante.nome-non-definito');
    this.errore(`tipo sconosciuto "${t}": usa numero, testo, booleano, lista[...], dizionario[testo, numero], esito[numero], forse numero o una struttura/enumerazione definita`, nodo, 'dante.nome-non-definito');
  }
  tipoDi(expr, ambiente, contesto) {
    const t = this.tipoDiInterno(expr, ambiente, contesto);
    expr.tipoInferito = t;
    return t;
  }
  tipoDiInterno(expr, ambiente, contesto) {
    switch (expr.tipo) {
      case 'letterale':
        if (expr.carattere) return 'u8';
        return expr.valore === null ? 'niente'
          : typeof expr.valore === 'number' ? 'numero'
          : typeof expr.valore === 'string' ? 'testo' : 'booleano';
      case 'nome': {
        const t = ambiente.get(expr.nome);
        if (t) {
          if (contesto.inFunzione && contesto.letti) contesto.letti.add(expr.nome);
          return t;
        }
        if (this.funzioni.has(expr.nome) || INCORPORATE.includes(expr.nome))
          this.errore(`"${expr.nome}" è una funzione: chiamala con le parentesi, esempio ${expr.nome}(...)`, expr);
        if (this.strutture.has(expr.nome))
          this.errore(`"${expr.nome}" è una struttura: creala con i campi nominati, esempio ${expr.nome}(campo: valore)`, expr);
        if (this.enumerazioni.has(expr.nome))
          this.errore(`"${expr.nome}" è una enumerazione: usa una variante, esempio ${expr.nome}.${this.enumerazioni.get(expr.nome).varianti[0].nome}`, expr);
        this.errore(`la variabile "${expr.nome}" non esiste: l'hai creata prima di usarla?`, expr, 'dante.nome-non-definito');
        break;
      }
      case 'dizionario': {
        if (!expr.coppie.length) {
          expr.tipoChiave = this.nuovaMeta(expr, 'chiave di dizionario vuoto', DOMINIO_CHIAVE);
          expr.tipoValore = this.nuovaMeta(expr, 'valore di dizionario vuoto');
          return `dizionario[${expr.tipoChiave}, ${expr.tipoValore}]`;
        }
        let chiave = null, valore = null;
        const chiaviLetterali = new Set();
        for (const coppia of expr.coppie) {
          // chiave letterale ripetuta: errore statico, non ultima-vince
          // in silenzio (A13); chiavi calcolate duplicate restano runtime
          if (coppia.chiave.tipo === 'letterale' && coppia.chiave.valore !== null) {
            const impronta = `${typeof coppia.chiave.valore}:${coppia.chiave.valore}`;
            if (chiaviLetterali.has(impronta))
              this.errore(`chiave duplicata nel dizionario: ${JSON.stringify(coppia.chiave.valore)} è già presente, ogni chiave si scrive una volta sola`, coppia.chiave);
            chiaviLetterali.add(impronta);
          }
          const tc = this.tipoDi(coppia.chiave, ambiente, contesto);
          const tv = this.tipoDi(coppia.valore, ambiente, contesto);
          if (!TIPI_BASE.has(tc) && !eMeta(tc))
            this.errore(`la chiave di un dizionario deve essere testo, numero o booleano, non ${this.mostraTipo(tc)}`, coppia.chiave);
          if (eMeta(tc)) {
            this.vincolaDominio(tc, DOMINIO_CHIAVE, coppia.chiave);
            this.obbligazione(coppia.chiave,
              'la chiave di un dizionario deve essere testo, numero o booleano: il tipo di questa chiave non è determinato, annota il contenitore da cui viene',
              (c) => TIPI_BASE.has(c.zonka(tc)));
          }
          chiave = chiave === null ? tc : this.joinTipi(chiave, tc, expr, 'chiavi di dizionario');
          if (!chiave) this.errore('dizionario con chiavi di tipi misti: un dizionario ha un solo tipo di chiave', expr);
          valore = valore === null ? tv : this.joinTipi(valore, tv, expr, 'valori di dizionario');
          if (!valore) this.errore('dizionario con valori di tipi misti: un dizionario ha un solo tipo di valore', expr);
        }
        if (valore === 'niente')
          valore = `forse ${this.nuovaMeta(expr, 'valore di dizionario')}`;
        expr.tipoChiave = chiave; expr.tipoValore = valore;
        return `dizionario[${chiave}, ${valore}]`;
      }
      case 'campo': {
        // Nome.Variante di una enumerazione (senza valori)
        if (expr.oggetto.tipo === 'nome' && this.enumerazioni.has(expr.oggetto.nome)) {
          const def = this.enumerazioni.get(expr.oggetto.nome);
          const indice = def.varianti.findIndex((v) => v.nome === expr.campo);
          if (indice < 0)
            this.errore(`l'enumerazione ${expr.oggetto.nome} non ha una variante "${expr.campo}" (varianti: ${def.varianti.map((v) => v.nome).join(', ')})`, expr, 'dante.nome-non-definito');
          if (def.varianti[indice].tipi.length)
            this.errore(`la variante ${expr.oggetto.nome}.${expr.campo} porta ${def.varianti[indice].tipi.length} valori: scrivi ${expr.oggetto.nome}.${expr.campo}(...)`, expr);
          expr.varianteInfo = { nomeTipo: expr.oggetto.nome, variante: expr.campo, indice };
          return expr.oggetto.nome;
        }
        const tOggetto = this.tipoDi(expr.oggetto, ambiente, contesto);
        if (eForse(tOggetto))
          this.errore(`questo valore è "${this.mostraTipo(tOggetto)}": potrebbe essere niente. Controllalo prima con "se x != niente { ... }"`, expr);
        if (eMeta(tOggetto)) {
          // struttura non ancora determinata: il campo la determina se
          // una sola struttura dichiarata ha quel campo
          const candidate = [...this.strutture.entries()]
            .filter(([, def]) => def.campi.some((c) => c.nome === expr.campo));
          if (candidate.length === 1) {
            const [nomeTipo, def] = candidate[0];
            this.legaMeta(tOggetto, nomeTipo, expr, `campo "${expr.campo}"`);
            expr.indiceCampo = def.campi.findIndex((c) => c.nome === expr.campo);
            expr.nomeTipoStruttura = nomeTipo;
            return def.campi[expr.indiceCampo].tipo;
          }
          this.errore(`non riesco a determinare la struttura di questo valore dal campo "${expr.campo}": annota il contenitore da cui viene`, expr);
        }
        const def = this.strutture.get(tOggetto);
        if (!def)
          this.errore(`puoi leggere un campo solo da una struttura, non da ${this.mostraTipo(tOggetto)}`, expr);
        const indice = def.campi.findIndex((c) => c.nome === expr.campo);
        if (indice < 0)
          this.errore(`la struttura ${tOggetto} non ha un campo "${expr.campo}" (campi: ${def.campi.map((c) => c.nome).join(', ') || 'nessuno'})`, expr, 'dante.nome-non-definito');
        expr.indiceCampo = indice;
        expr.nomeTipoStruttura = tOggetto;
        return def.campi[indice].tipo;
      }
      case 'prova': {
        let t = this.tipoDi(expr.expr, ambiente, contesto);
        if (eMeta(t)) {
          const dentro = this.nuovaMeta(expr, 'valore di successo');
          this.legaMeta(t, `esito[${dentro}]`, expr, '"prova"');
          t = `esito[${dentro}]`;
        }
        if (!eEsito(t))
          this.errore(`"prova" vuole un esito[...], non ${this.mostraTipo(t)}: esempio x = prova dividi(10, 2)`, expr);
        if (!contesto.inFunzione)
          this.errore('"prova" si usa solo dentro una funzione che restituisce un esito[...]: nel programma principale gestisci l\'esito con "scegli"', expr);
        if (!eEsito(contesto.tipoRestituito))
          this.errore(`"prova" propaga l'errore restituendolo, quindi la funzione "${contesto.nomeFunzione}" deve restituire un esito[...], non ${contesto.tipoRestituito}`, expr);
        expr.tipoEsito = t;
        return dentroEsito(t);
      }
      case 'lista': {
        if (!expr.elementi.length) {
          expr.tipoElemento = this.nuovaMeta(expr, 'elemento di lista vuota');
          return `lista[${expr.tipoElemento}]`;
        }
        let elemento = this.tipoDi(expr.elementi[0], ambiente, contesto);
        for (const e of expr.elementi.slice(1)) {
          const t = this.tipoDi(e, ambiente, contesto);
          const unito = this.joinTipi(elemento, t, expr, 'elementi di lista');
          if (!unito)
            this.errore(`lista con tipi misti (${this.mostraTipo(elemento)} e ${this.mostraTipo(t)}): in Dante una lista ha un solo tipo`, expr);
          elemento = unito;
        }
        if (elemento === 'niente')
          elemento = `forse ${this.nuovaMeta(expr, 'elemento di lista')}`;
        expr.tipoElemento = elemento;
        return `lista[${elemento}]`;
      }
      case 'chiedi': return 'testo';
      case 'indice': {
        const t = this.tipoDi(expr.lista, ambiente, contesto);
        const ti = this.tipoDi(expr.indice, ambiente, contesto);
        expr.tipoOggetto = t;
        if (eDizionario(t)) {
          const [chiave, valore] = partiDizionario(t);
          if (!this.uguaglia(chiave, ti, expr.indice, 'chiave di dizionario'))
            this.errore(`la chiave di questo dizionario deve essere ${this.mostraTipo(chiave)}, non ${this.mostraTipo(ti)}`, expr.indice);
          // chiave assente = niente: leggere un dizionario dà un forse
          // (appiattito: mai "forse forse V", C-01; con meta dentro il
          // forse esterno resta finché la meta non si risolve)
          return eForse(valore) && !contieneMeta(valore) ? valore : `forse ${valore}`;
        }
        if (eLista(t) || t === 'testo') {
          if (!this.assegnabile('numero', ti, expr.indice, 'indice di lista'))
            this.errore(`l'indice di una lista deve essere un numero, non ${this.mostraTipo(ti)}`, expr.indice);
          return eLista(t) ? dentroLista(t) : 'testo';
        }
        if (eMeta(t)) {
          const risultato = this.nuovaMeta(expr, 'elemento letto');
          const sorgente = t, indice = ti;
          this.obbligazione(expr,
            'puoi prendere un elemento solo da una lista, un dizionario o un testo: il tipo di questo valore non è determinato, annota il contenitore da cui viene',
            (c) => {
              const st = c.zonka(sorgente);
              return eLista(st) || st === 'testo' || eDizionario(st);
            },
            (c) => {
              const st = c.zonka(sorgente);
              const atteso = eLista(st) ? dentroLista(st) : st === 'testo' ? 'testo'
                : eDizionario(st) ? `forse ${partiDizionario(st)[1]}` : null;
              if (atteso && c.zonka(risultato) !== atteso) {
                c.legaMeta(risultato, atteso, expr, 'elemento letto');
                return true;
              }
              return false;
            });
          return risultato;
        }
        if (eForse(t))
          this.errore(`questo valore è "${this.mostraTipo(t)}": potrebbe essere niente. Controllalo prima con "se x != niente { ... }"`, expr);
        this.errore(`puoi prendere un elemento solo da una lista o un testo, non da ${this.mostraTipo(t)}`, expr);
        break;
      }
      case 'unaria': {
        const t = this.tipoDi(expr.expr, ambiente, contesto);
        if (expr.op === '*') {
          if (!contesto.pericoloso)
            this.errore('leggere attraverso un puntatore è un\'operazione pericolosa: mettila in un blocco pericoloso { ... }', expr);
          if (!ePuntatore(t))
            this.errore(`puoi dereferenziare solo un puntatore, non ${this.mostraTipo(t)}`, expr);
          const dentro = dentroPuntatore(t);
          if (!eBasso(dentro) && !ePuntatore(dentro))
            this.errore(`dereferenziare un puntatore[${dentro}] non è ammesso: solo tipi fissi e puntatori (i tipi heap fabbricerebbero riferimenti invalidi)`, expr);
          return dentro;
        }
        if (expr.op === '~') {
          if (!eBasso(t))
            this.errore(`"~" (negazione bit a bit) vuole un intero a dimensione fissa, non ${this.mostraTipo(t)}`, expr);
          return t;
        }
        if (expr.op === 'non') {
          if (!this.assegnabile('booleano', t, expr, '"non"'))
            this.errore(`"non" vuole un booleano, non ${this.mostraTipo(t)}`, expr);
          return 'booleano';
        }
        if (eBasso(t)) {
          if (!TIPI_BASSI[t].segno)
            this.errore(`non posso cambiare segno a ${t}: è senza segno, converti prima a un tipo con segno`, expr);
          return t;
        }
        if (!this.assegnabile('numero', t, expr, 'cambio di segno'))
          this.errore(`non posso cambiare segno a ${this.mostraTipo(t)}`, expr);
        return 'numero';
      }
      case 'binaria': {
        if (expr.op === 'e' || expr.op === 'o') {
          const sx = this.tipoDi(expr.sx, ambiente, contesto);
          const ambDx = copiaAmbiente(ambiente);
          this.restringi(expr.sx, ambDx, expr.op === 'e');
          const dx = this.tipoDi(expr.dx, ambDx, contesto);
          if (!this.assegnabile('booleano', sx, expr, `"${expr.op}"`) ||
              !this.assegnabile('booleano', dx, expr, `"${expr.op}"`))
            this.errore(`"${expr.op}" collega valori booleani, non ${this.mostraTipo(sx)} e ${this.mostraTipo(dx)}`, expr);
          return 'booleano';
        }
        const sx = this.tipoDi(expr.sx, ambiente, contesto);
        const dx = this.tipoDi(expr.dx, ambiente, contesto);
        return this.tipoBinaria(expr.op, sx, dx, expr);
      }
      case 'conversione_puntatore': {
        // F10: puntatore costante come inizializzatore di globale a
        // primo livello è ammesso (nessuna dereferenziazione implicita)
        if (!contesto.pericoloso && !contesto.inizializzatoreGlobale)
          this.errore('creare un puntatore da un indirizzo è un\'operazione pericolosa: mettila in un blocco pericoloso { ... }', expr);
        this.validaTipo(expr.tipoPuntatore, expr);
        const t = this.tipoDi(expr.expr, ambiente, contesto);
        if (t !== 'usize' && t !== 'numero')
          this.errore(`l'indirizzo per ${expr.tipoPuntatore} deve essere usize, non ${this.mostraTipo(t)}: converti con usize(...)`, expr.expr);
        return expr.tipoPuntatore;
      }
      case 'chiamata': return this.tipoChiamata(expr, ambiente, contesto);
    }
    this.errore('espressione non riconosciuta dal controllo dei tipi', expr);
  }
  tipoBinaria(op, sx, dx, nodo) {
    if (op === '==' || op === '!=') {
      if (sx === 'niente' || dx === 'niente') return 'booleano';
      const contenitore = (t) => eLista(t) || eDizionario(t) || eEsito(t);
      if (contenitore(sx) || contenitore(dx)) {
        // uguaglianza tra contenitori: invariante, vincola le meta
        if (!this.uguaglia(sx, dx, nodo, 'confronto di uguaglianza'))
          this.errore(`non posso confrontare ${this.mostraTipo(sx)} con ${this.mostraTipo(dx)}: tipi diversi`, nodo);
        return 'booleano';
      }
      if (contieneMeta(sx) || contieneMeta(dx)) {
        // scalare non determinato: obbligazione differita, non legame
        // esatto (x[0] == 1 non impedisce poi aggiungi(x, niente))
        const a = sx, b = dx;
        this.obbligazione(nodo,
          `non posso confrontare ${this.mostraTipo(a)} con ${this.mostraTipo(b)}: tipi diversi, annota il contenitore da cui viene il valore`,
          (c) => {
            const za = c.zonka(a), zb = c.zonka(b);
            return za === zb || compatibile(za, zb) || compatibile(zb, za);
          });
        return 'booleano';
      }
      const ok = sx === dx ||
        (eForse(sx) && compatibile(sx, dx)) || (eForse(dx) && compatibile(dx, sx));
      if (!ok) this.errore(`non posso confrontare ${sx} con ${dx}: tipi diversi`, nodo);
      return 'booleano';
    }
    if (eForse(sx) || eForse(dx) || sx === 'niente' || dx === 'niente') {
      const colpevole = eForse(sx) ? sx : eForse(dx) ? dx : 'niente';
      this.errore(`questo valore è "${this.mostraTipo(colpevole)}": potrebbe essere niente. Controllalo prima con "se x != niente { ... }" oppure usa oppure(x, valore_di_riserva)`, nodo);
    }
    if (['&', '|', '^', '<<', '>>'].includes(op)) {
      if (eBasso(sx) && sx === dx) return sx;
      if (['<<', '>>'].includes(op) && eBasso(sx) && eBasso(dx)) return sx;
      this.errore(`l'operazione bit a bit "${op}" vuole interi a dimensione fissa dello stesso tipo, non ${this.mostraTipo(sx)} e ${this.mostraTipo(dx)}`, nodo);
    }
    if (ePuntatore(sx) || ePuntatore(dx)) {
      if ((op === '+' && ePuntatore(sx) && dx === 'isize') ||
          (op === '-' && ePuntatore(sx) && dx === 'isize')) return sx;
      if (op === '-' && ePuntatore(sx) && sx === dx) return 'isize';
      this.errore(`aritmetica dei puntatori: puntatore + isize, puntatore - isize o puntatore - puntatore dello stesso tipo, non ${this.mostraTipo(sx)} ${op} ${this.mostraTipo(dx)}`, nodo);
    }
    if (eBasso(sx) || eBasso(dx)) {
      if (sx !== dx)
        this.errore(`non posso operare tra ${this.mostraTipo(sx)} e ${this.mostraTipo(dx)}: i tipi fissi non si mescolano, converti esplicitamente (esempio u16(x))`, nodo);
      if (['>', '<', '>=', '<='].includes(op)) return 'booleano';
      if (['+', '-', '*', '/', '%'].includes(op)) return sx;
      this.errore(`operazione "${op}" non ammessa tra ${sx}`, nodo);
    }
    if (op === '+') {
      const risultato = (a, b) =>
        a === 'numero' && b === 'numero' ? 'numero'
        : (a === 'testo' && (b === 'testo' || b === 'numero')) ||
          (a === 'numero' && b === 'testo') ? 'testo' : null;
      const concreto = risultato(sx, dx);
      if (concreto) return concreto;
      if (contieneMeta(sx) || contieneMeta(dx)) {
        const gamma = this.nuovaMeta(nodo, 'risultato di "+"');
        const a = sx, b = dx;
        this.obbligazione(nodo,
          `non posso sommare ${this.mostraTipo(a)} e ${this.mostraTipo(b)}: il + unisce numeri, oppure testi. Annota il contenitore da cui viene il valore, esempio x: lista[numero] = []`,
          (c) => risultato(c.zonka(a), c.zonka(b)) !== null,
          (c) => {
            const r = risultato(c.zonka(a), c.zonka(b));
            if (r && c.zonka(gamma) !== r) { c.legaMeta(gamma, r, nodo, 'risultato di "+"'); return true; }
            return false;
          });
        return gamma;
      }
      this.errore(`non posso sommare ${sx} e ${dx}: il + unisce numeri, oppure testi (un numero si unisce a un testo; per gli altri tipi usa testo(...))`, nodo);
    }
    if (['>', '<', '>=', '<='].includes(op)) {
      if ((sx === 'numero' && dx === 'numero') || (sx === 'testo' && dx === 'testo'))
        return 'booleano';
      if (eMeta(sx) && (dx === 'numero' || dx === 'testo')) {
        this.legaMeta(sx, dx, nodo, 'confronto di ordine'); return 'booleano';
      }
      if (eMeta(dx) && (sx === 'numero' || sx === 'testo')) {
        this.legaMeta(dx, sx, nodo, 'confronto di ordine'); return 'booleano';
      }
      if (contieneMeta(sx) || contieneMeta(dx)) {
        const a = sx, b = dx;
        this.obbligazione(nodo,
          `non posso confrontare ${this.mostraTipo(a)} con ${this.mostraTipo(b)}: i confronti di ordine vogliono due numeri o due testi, annota il contenitore da cui viene il valore`,
          (c) => {
            const za = c.zonka(a), zb = c.zonka(b);
            return (za === 'numero' && zb === 'numero') || (za === 'testo' && zb === 'testo');
          });
        return 'booleano';
      }
      this.errore(`non posso confrontare ${sx} con ${dx}: i confronti di ordine vogliono due numeri o due testi`, nodo);
    }
    if (!this.assegnabile('numero', sx, nodo, `operazione "${op}"`) ||
        !this.assegnabile('numero', dx, nodo, `operazione "${op}"`))
      this.errore(`l'operazione "${op}" vuole numeri, non ${this.mostraTipo(sx)} e ${this.mostraTipo(dx)}`, nodo);
    return 'numero';
  }
  tipoChiamata(expr, ambiente, contesto) {
    // costruzione di una variante con valori: Forma.Cerchio(3)
    if (expr.oggetto) {
      if (expr.oggetto.tipo !== 'nome' || !this.enumerazioni.has(expr.oggetto.nome)) {
        if (expr.oggetto.tipo === 'nome' && !ambiente.has(expr.oggetto.nome) &&
            !this.strutture.has(expr.oggetto.nome))
          this.errore(`"${expr.oggetto.nome}" non è un alias di modulo dichiarato né una enumerazione: per l'accesso qualificato scrivi importa "..." come ${expr.oggetto.nome}, per una variante usa Enumerazione.Variante(...)`, expr, 'dante.nome-non-definito');
        this.errore('qui puoi chiamare solo una variante di enumerazione, esempio Forma.Cerchio(3): i campi di una struttura non sono funzioni', expr);
      }
      if (expr.argomentiNominati && expr.argomentiNominati.length)
        this.errore('i valori di una variante si danno in ordine, senza nome', expr);
      const def = this.enumerazioni.get(expr.oggetto.nome);
      const indice = def.varianti.findIndex((v) => v.nome === expr.variante);
      if (indice < 0)
        this.errore(`l'enumerazione ${expr.oggetto.nome} non ha una variante "${expr.variante}" (varianti: ${def.varianti.map((v) => v.nome).join(', ')})`, expr, 'dante.nome-non-definito');
      const variante = def.varianti[indice];
      if (expr.argomenti.length !== variante.tipi.length)
        this.errore(`la variante ${expr.oggetto.nome}.${variante.nome} vuole ${variante.tipi.length} valori (${variante.tipi.join(', ') || 'nessuno'}), ne hai dati ${expr.argomenti.length}`, expr);
      expr.argomenti.forEach((a, i) => {
        const t = this.tipoDi(a, ambiente, contesto);
        if (!this.assegnabile(variante.tipi[i], t, a, `valore di ${expr.oggetto.nome}.${variante.nome}`))
          this.errore(`valore ${i + 1} di ${expr.oggetto.nome}.${variante.nome}: serve ${variante.tipi[i]}, hai dato ${this.mostraTipo(t)}`, a);
      });
      expr.varianteInfo = { nomeTipo: expr.oggetto.nome, variante: variante.nome, indice, tipi: variante.tipi };
      return expr.oggetto.nome;
    }
    // costruzione di una struttura: Persona(nome: "Tushi", eta: 20)
    if (this.strutture.has(expr.nome)) {
      const def = this.strutture.get(expr.nome);
      if (expr.argomenti.length)
        this.errore(`per creare una ${expr.nome} i campi si danno con il nome: ${expr.nome}(${def.campi.map((c) => c.nome + ': ...').join(', ')})`, expr);
      const dati = new Map();
      for (const arg of expr.argomentiNominati || []) {
        if (dati.has(arg.nome))
          this.errore(`campo "${arg.nome}" dato due volte per ${expr.nome}`, arg);
        const campo = def.campi.find((c) => c.nome === arg.nome);
        if (!campo)
          this.errore(`la struttura ${expr.nome} non ha un campo "${arg.nome}" (campi: ${def.campi.map((c) => c.nome).join(', ') || 'nessuno'})`, arg, 'dante.nome-non-definito');
        const t = this.tipoDi(arg.valore, ambiente, contesto);
        if (!this.assegnabile(campo.tipo, t, arg.valore, `campo "${arg.nome}" di ${expr.nome}`))
          this.errore(`campo "${arg.nome}" di ${expr.nome}: serve ${campo.tipo}, hai dato ${this.mostraTipo(t)}`, arg.valore);
        dati.set(arg.nome, arg.valore);
      }
      const mancanti = def.campi.filter((c) => !dati.has(c.nome));
      if (mancanti.length)
        this.errore(`per creare una ${expr.nome} mancano i campi: ${mancanti.map((c) => c.nome).join(', ')}`, expr);
      expr.costruzione = { nomeTipo: expr.nome, campi: def.campi };
      return expr.nome;
    }
    if (this.enumerazioni.has(expr.nome))
      this.errore(`"${expr.nome}" è una enumerazione: usa una variante, esempio ${expr.nome}.${this.enumerazioni.get(expr.nome).varianti[0].nome}`, expr);
    // systems: forme speciali prima di valutare gli argomenti
    if (expr.nome === 'dimensione_di' || expr.nome === 'allineamento_di') {
      if (expr.argomenti.length !== 1 || expr.argomenti[0].tipo !== 'nome')
        this.errore(`${expr.nome}(T) vuole un tipo, esempio ${expr.nome}(u64)`, expr);
      const nomeTipo = expr.argomenti[0].nome === 'bool' ? 'booleano' : expr.argomenti[0].nome;
      if (!layoutTipo(nomeTipo, { strutture: this.strutture }))
        this.errore(`${expr.nome} è definito per tipi fissi, booleano, puntatore[T] e strutture di campi fissi, non per ${nomeTipo} (i tipi heap non hanno dimensione stabile)`, expr);
      expr.tipoArgomento = nomeTipo;
      return 'usize';
    }
    if (eBasso(expr.nome)) {
      if (expr.argomenti.length !== 1)
        this.errore(`la conversione ${expr.nome}(x) vuole un argomento`, expr);
      const t = this.tipoDi(expr.argomenti[0], ambiente, contesto);
      if (ePuntatore(t)) {
        // puntatore -> intero solo usize/isize e solo in pericoloso
        if (!contesto.pericoloso)
          this.errore('convertire un puntatore a intero è pericoloso: mettilo in un blocco pericoloso { ... }', expr);
        if (expr.nome !== 'usize' && expr.nome !== 'isize')
          this.errore(`un puntatore si converte solo a usize/isize, non a ${expr.nome}`, expr);
        expr.conversioneBassa = expr.nome;
        return expr.nome;
      }
      if (!eBasso(t) && t !== 'numero' && t !== 'booleano')
        this.errore(`non posso convertire ${this.mostraTipo(t)} a ${expr.nome}: servono un numero o un intero fisso`, expr.argomenti[0]);
      const arg = expr.argomenti[0];
      if (arg.tipo === 'letterale' && typeof arg.valore === 'number') {
        const [min, max] = intervalloBasso(expr.nome);
        if (!Number.isSafeInteger(arg.valore))
          this.errore(`il letterale ${arg.valore} supera gli interi esatti (2^53-1): i letterali 64-bit pieni non sono ancora supportati, dichiarato in docs/LIMITI.md`, arg);
        if (!Number.isInteger(arg.valore) || arg.valore < min || arg.valore > max)
          this.errore(`il letterale ${arg.valore} non sta in ${expr.nome} (${min}..${max}): la conversione non tronca in silenzio`, arg);
      }
      expr.conversioneBassa = expr.nome;
      return expr.nome;
    }
    if (['syscall_utente', 'memoria_utente', 'scrivi_byte_utente',
        'leggi_byte_utente'].includes(expr.nome)) {
      // M8: ABI utente sicura, niente blocco pericoloso: la syscall
      // int 0x80 e il buffer utente sono l'interfaccia ring3, il
      // kernel valida tutto. Fuori da un processo utente (kernel o
      // interprete) non sono simulati: errore dichiarato altrove.
      const tipiU = expr.argomenti.map((a) => this.tipoDi(a, ambiente, contesto));
      const vuoleU = (attesi) => {
        if (tipiU.length !== attesi.length ||
            attesi.some((a, i) => tipiU[i] !== a))
          this.errore(`"${expr.nome}" vuole (${attesi.join(', ')}), hai dato (${tipiU.map((t) => this.mostraTipo(t)).join(', ')})`, expr);
      };
      if (expr.nome === 'syscall_utente') {
        vuoleU(['u64', 'u64', 'u64', 'u64']); return 'u64';
      }
      if (expr.nome === 'memoria_utente') { vuoleU([]); return 'usize'; }
      if (expr.nome === 'scrivi_byte_utente') {
        vuoleU(['u64', 'u8']); return 'booleano';
      }
      vuoleU(['u64']); return 'u64';
    }
    if (['leggi_porta_u8', 'scrivi_porta_u8', 'leggi_porta_u16', 'scrivi_porta_u16', 'leggi_porta_u32', 'scrivi_porta_u32',
  'leggi_volatile', 'scrivi_volatile', 'carica_idt', 'abilita_interrupt',
  'disabilita_interrupt', 'rimappa_pic', 'smaschera_irq',
        'maschera_irq', 'info_multiboot', 'magic_multiboot',
        'inizio_heap', 'fine_heap', 'cambia_contesto',
        'indirizzo_funzione', 'leggi_flag_interrupt', 'in_handler',
        'trampolino_fine', 'frame_interrotto', 'campo_frame', 'cambia_stack_interrotto',
  'leggi_cr0', 'leggi_cr2', 'leggi_cr3', 'leggi_cr4', 'scrivi_cr3',
  'invalida_tlb', 'abilita_nx', 'cpuid_eax', 'cpuid_edx', 'cpuid_ecx', 'inizio_testo',
  'fine_testo', 'inizio_dati', 'fine_dati', 'guardia_stack',
  'chiama_indirizzo', 'imposta_rsp0', 'leggi_rsp0'].includes(expr.nome)) {
      if (!contesto.pericoloso)
        this.errore(`"${expr.nome}" è un intrinseco hardware pericoloso: mettilo in un blocco pericoloso { ... }`, expr);
      // indirizzo_funzione prende un nome nudo: non è un'espressione.
      const tipi = expr.nome === 'indirizzo_funzione' ? ['usize']
        : expr.argomenti.map((a) => this.tipoDi(a, ambiente, contesto));
      const vuole = (n, attesi) => {
        if (tipi.length !== n || attesi.some((a, i) => a && tipi[i] !== a))
          this.errore(`"${expr.nome}" vuole (${attesi.filter(Boolean).join(', ')}), hai dato (${tipi.map((t) => this.mostraTipo(t)).join(', ')})`, expr);
      };
      if (expr.nome === 'leggi_porta_u8') { vuole(1, ['u16']); return 'u8'; }
      if (expr.nome === 'scrivi_porta_u8') { vuole(2, ['u16', 'u8']); return 'niente'; }
      if (expr.nome === 'leggi_porta_u16') { vuole(1, ['u16']); return 'u16'; }
      if (expr.nome === 'scrivi_porta_u16') { vuole(2, ['u16', 'u16']); return 'niente'; }
      if (expr.nome === 'leggi_porta_u32') { vuole(1, ['u16']); return 'u32'; }
      if (expr.nome === 'scrivi_porta_u32') { vuole(2, ['u16', 'u32']); return 'niente'; }
      if (['carica_idt', 'abilita_interrupt', 'disabilita_interrupt',
          'rimappa_pic'].includes(expr.nome)) {
        vuole(0, []); return 'niente';
      }
      if (expr.nome === 'smaschera_irq' || expr.nome === 'maschera_irq') {
        vuole(1, ['u8']); return 'niente';
      }
      if (expr.nome === 'info_multiboot') { vuole(0, []); return 'puntatore[u8]'; }
      if (expr.nome === 'magic_multiboot') { vuole(0, []); return 'u32'; }
      if (expr.nome === 'inizio_heap' || expr.nome === 'fine_heap') {
        vuole(0, []); return 'usize';
      }
      if (expr.nome === 'leggi_flag_interrupt' || expr.nome === 'in_handler') {
        vuole(0, []); return 'booleano';
      }
      if (expr.nome === 'trampolino_fine' || expr.nome === 'frame_interrotto') {
        vuole(0, []); return 'usize';
      }
      if (expr.nome === 'cambia_stack_interrotto') {
        vuole(1, ['usize']); return 'booleano';
      }
      // M11: campo del frame interrotto (0..21, docs/DEBUG.md)
      if (expr.nome === 'campo_frame') { vuole(1, ['u64']); return 'u64'; }
      // M4/M5: registri controllo tipizzati, CPUID, NX, TLB, confini ELF
      if (['leggi_cr0', 'leggi_cr2', 'leggi_cr3', 'leggi_cr4'].includes(expr.nome)) {
        vuole(0, []); return 'u64';
      }
      if (expr.nome === 'scrivi_cr3') { vuole(1, ['u64']); return 'niente'; }
      if (expr.nome === 'invalida_tlb') { vuole(1, ['usize']); return 'niente'; }
      if (expr.nome === 'abilita_nx') { vuole(0, []); return 'booleano'; }
      if (['cpuid_eax', 'cpuid_edx', 'cpuid_ecx'].includes(expr.nome)) {
        vuole(1, ['u32']); return 'u32';
      }
      if (['inizio_testo', 'fine_testo', 'inizio_dati', 'fine_dati',
          'guardia_stack'].includes(expr.nome)) { vuole(0, []); return 'usize'; }
      if (expr.nome === 'chiama_indirizzo') { vuole(1, ['usize']); return 'niente'; }
      if (expr.nome === 'imposta_rsp0') { vuole(1, ['u64']); return 'niente'; }
      if (expr.nome === 'leggi_rsp0') { vuole(0, []); return 'u64'; }
      if (expr.nome === 'cambia_contesto') {
        vuole(2, ['puntatore[usize]', 'usize']); return 'niente';
      }
      if (expr.nome === 'indirizzo_funzione') {
        // Argomento: nome nudo di una funzione () -> niente dichiarata.
        const arg = expr.argomenti[0];
        const firma = arg && arg.tipo === 'nome' && this.funzioni.get(arg.nome);
        if (expr.argomenti.length !== 1 || !firma || firma.parametri.length ||
            firma.restituisce !== 'niente' || arg.nome === 'avvio')
          this.errore('"indirizzo_funzione" vuole il nome di una funzione dichiarata senza parametri e senza ritorno, esempio indirizzo_funzione(task_a)', expr);
        return 'usize';
      }
      if (!ePuntatore(tipi[0] || ''))
        this.errore(`"${expr.nome}" vuole un puntatore[T] come primo argomento, non ${this.mostraTipo(tipi[0] || 'niente')}`, expr);
      const dentro = dentroPuntatore(tipi[0]);
      if (!eBasso(dentro) && !ePuntatore(dentro))
        this.errore(`"${expr.nome}" su puntatore[${dentro}] non è ammesso: solo tipi fissi e puntatori`, expr);
      if (expr.nome === 'leggi_volatile') { vuole(1, [null]); return dentro; }
      vuole(2, [null, dentro]); return 'niente';
    }
    if (expr.argomentiNominati && expr.argomentiNominati.length)
      this.errore('gli argomenti con nome servono solo per creare una struttura, esempio Persona(eta: 20)', expr);
    const tipiArg = expr.argomenti.map((a) => this.tipoDi(a, ambiente, contesto));
    const nome = expr.nome;
    const arity = (n) => {
      if (tipiArg.length !== n)
        this.errore(`la funzione "${nome}" vuole ${n} argomenti, ne hai dati ${tipiArg.length}`, expr);
    };
    if (INCORPORATE.includes(nome)) {
      if (PRIMITIVE[nome]) {
        const firmaP = PRIMITIVE[nome];
        arity(firmaP.argomenti.length);
        tipiArg.forEach((t, i) => {
          if (!this.assegnabile(firmaP.argomenti[i], t, expr.argomenti[i], `argomento di "${nome.replace(/^_/, '')}"`))
            this.errore(`argomento ${i + 1} di "${nome.replace(/^_/, '')}": serve ${firmaP.argomenti[i]}, hai dato ${this.mostraTipo(t)}`, expr.argomenti[i]);
        });
        return firmaP.restituisce;
      }
      if (nome === '_inverti' || nome === '_ordina' || nome === '_primo' || nome === '_ultimo') {
        arity(1);
        let tipoLista = tipiArg[0];
        if (eMeta(tipoLista)) {
          const elemento = this.nuovaMeta(expr, 'elemento di lista');
          this.legaMeta(tipoLista, `lista[${elemento}]`, expr, `"${nome.slice(1)}"`);
          tipoLista = `lista[${elemento}]`;
        }
        if (!eLista(tipoLista))
          this.errore(`"${nome.slice(1)}" vuole una lista, non ${this.mostraTipo(tipiArg[0])}`, expr.argomenti[0]);
        const elemento = dentroLista(tipoLista);
        if (nome === '_ordina') {
          if (eMeta(elemento)) this.vincolaDominio(elemento, DOMINIO_ORDINABILE, expr);
          if (contieneMeta(elemento))
            this.obbligazione(expr,
              `"ordina" ordina liste di numeri o di testi: annota la lista, esempio x: lista[numero] = []`,
              (c) => ['numero', 'testo'].includes(c.zonka(elemento)));
          else if (!['numero', 'testo'].includes(elemento))
            this.errore(`"ordina" ordina liste di numeri o di testi, non ${this.mostraTipo(tipoLista)}`, expr.argomenti[0]);
        }
        if (nome === '_primo' || nome === '_ultimo')
          return eForse(elemento) && !contieneMeta(elemento) ? elemento : `forse ${elemento}`;
        return tipoLista;
      }
      switch (nome) {
        case 'lunghezza': {
          arity(1);
          const t = tipiArg[0];
          if (contieneMeta(t) && !eLista(t) && !eDizionario(t))
            this.obbligazione(expr,
              'lunghezza() vuole una lista, un testo o un dizionario: il tipo di questo valore non è determinato, annota il contenitore da cui viene',
              (c) => { const z = c.zonka(t); return eLista(z) || eDizionario(z) || z === 'testo'; });
          else if (!eLista(t) && !eDizionario(t) && t !== 'testo')
            this.errore(`lunghezza() vuole una lista, un testo o un dizionario, non ${this.mostraTipo(t)}`, expr.argomenti[0]);
          return 'numero';
        }
        case 'successo':
          arity(1);
          // successo(niente) vale per esito[forse T]: il tipo si raffina
          // dall'assegnazione/ritorno, come errore(...)
          if (tipiArg[0] === 'niente')
            return `esito[forse ${this.nuovaMeta(expr, 'valore di successo')}]`;
          return `esito[${tipiArg[0]}]`;
        case 'errore':
          arity(1);
          if (!this.assegnabile('testo', tipiArg[0], expr.argomenti[0], 'messaggio di errore()'))
            this.errore(`errore() vuole un messaggio di testo, non ${this.mostraTipo(tipiArg[0])}`, expr.argomenti[0]);
          return `esito[${this.nuovaMeta(expr, 'valore di successo')}]`;
        case 'chiavi': {
          arity(1);
          let t = tipiArg[0];
          if (eMeta(t)) {
            const chiave = this.nuovaMeta(expr, 'chiave di dizionario', DOMINIO_CHIAVE);
            const valore = this.nuovaMeta(expr, 'valore di dizionario');
            this.legaMeta(t, `dizionario[${chiave}, ${valore}]`, expr, 'chiavi()');
            t = `dizionario[${chiave}, ${valore}]`;
          }
          if (!eDizionario(t))
            this.errore(`chiavi() vuole un dizionario, non ${this.mostraTipo(tipiArg[0])}`, expr.argomenti[0]);
          return `lista[${partiDizionario(t)[0]}]`;
        }
        case 'contiene': case 'rimuovi': {
          arity(2);
          let t = tipiArg[0];
          if (eMeta(t)) {
            const chiave = this.nuovaMeta(expr, 'chiave di dizionario', DOMINIO_CHIAVE);
            const valore = this.nuovaMeta(expr, 'valore di dizionario');
            this.legaMeta(t, `dizionario[${chiave}, ${valore}]`, expr, `${nome}()`);
            t = `dizionario[${chiave}, ${valore}]`;
          }
          if (!eDizionario(t))
            this.errore(`${nome}() vuole un dizionario come primo argomento, non ${this.mostraTipo(tipiArg[0])}`, expr.argomenti[0]);
          const chiave = partiDizionario(t)[0];
          if (!this.uguaglia(chiave, tipiArg[1], expr.argomenti[1], `chiave di ${nome}()`))
            this.errore(`${nome}(): la chiave deve essere ${this.mostraTipo(chiave)}, hai dato ${this.mostraTipo(tipiArg[1])}`, expr.argomenti[1]);
          return 'booleano';
        }
        case 'aggiungi': {
          arity(2);
          let tipoLista = tipiArg[0];
          if (eMeta(tipoLista)) {
            const elemento = this.nuovaMeta(expr, 'elemento di lista');
            this.legaMeta(tipoLista, `lista[${elemento}]`, expr, 'aggiungi()');
            tipoLista = `lista[${elemento}]`;
          }
          if (!eLista(tipoLista))
            this.errore(`aggiungi() vuole una lista come primo argomento, non ${this.mostraTipo(tipiArg[0])}`, expr.argomenti[0]);
          const elemento = dentroLista(tipoLista);
          if (!this.assegnabile(elemento, tipiArg[1], expr.argomenti[1], 'elemento aggiunto con aggiungi()'))
            this.errore(`la lista è di tipo ${this.mostraTipo(tipoLista)}, non puoi aggiungerci un ${this.mostraTipo(tipiArg[1])}`, expr.argomenti[1]);
          return tipoLista;
        }
        case 'numero': {
          arity(1);
          const t = tipiArg[0];
          if (contieneMeta(t))
            this.obbligazione(expr,
              'numero() converte un testo in numero: il tipo di questo valore non è determinato, annota il contenitore da cui viene',
              (c) => ['testo', 'numero'].includes(c.zonka(t)));
          else if (t !== 'testo' && t !== 'numero')
            this.errore(`numero() converte un testo in numero, non ${t}`, expr.argomenti[0]);
          return 'numero';
        }
        case 'testo': {
          arity(1);
          const t = tipiArg[0];
          if (contieneMeta(t))
            this.obbligazione(expr,
              'testo() converte numero, testo o booleano: il tipo di questo valore non è determinato, annota il contenitore da cui viene',
              (c) => ['numero', 'testo', 'booleano'].includes(c.zonka(t)));
          else if (!['numero', 'testo', 'booleano'].includes(t))
            this.errore(`testo() converte numero, testo o booleano, non ${t}`, expr.argomenti[0]);
          return 'testo';
        }
        case 'casuale':
          arity(2);
          if (!this.assegnabile('numero', tipiArg[0], expr.argomenti[0], 'minimo di casuale()'))
            this.errore(`casuale() vuole due numeri (minimo e massimo), non ${this.mostraTipo(tipiArg[0])} e ${this.mostraTipo(tipiArg[1])}`, expr.argomenti[0]);
          if (!this.assegnabile('numero', tipiArg[1], expr.argomenti[1], 'massimo di casuale()'))
            this.errore(`casuale() vuole due numeri (minimo e massimo), non ${this.mostraTipo(tipiArg[0])} e ${this.mostraTipo(tipiArg[1])}`, expr.argomenti[1]);
          return 'numero';
        case 'arrotonda':
          arity(1);
          if (!this.assegnabile('numero', tipiArg[0], expr.argomenti[0], 'argomento di arrotonda()'))
            this.errore(`arrotonda() vuole un numero, non ${this.mostraTipo(tipiArg[0])}`, expr.argomenti[0]);
          return 'numero';
        case 'oppure': {
          arity(2);
          if (tipiArg[0] === 'niente') return tipiArg[1];
          let tipoForse = tipiArg[0];
          if (eMeta(tipoForse)) {
            const dentro = this.nuovaMeta(expr, 'valore presente');
            this.legaMeta(tipoForse, `forse ${dentro}`, expr, 'oppure()');
            tipoForse = `forse ${dentro}`;
          }
          if (!eForse(tipoForse))
            this.errore(`oppure() vuole un valore "forse ..." come primo argomento, non ${this.mostraTipo(tipiArg[0])}`, expr.argomenti[0]);
          const dentro = dentroForse(tipoForse);
          if (tipiArg[1] === 'niente') return tipoForse;
          if (!this.assegnabile(dentro, tipiArg[1], expr.argomenti[1], 'riserva di oppure()'))
            this.errore(`oppure(): la riserva deve essere ${this.mostraTipo(dentro)}, hai dato ${this.mostraTipo(tipiArg[1])}`, expr.argomenti[1]);
          if (!contieneMeta(dentro)) return dentro;
          // forma nota (lista[α], dizionario[α, β], forse dizionario[…]):
          // il risultato condivide le stesse metavariabili, così gli usi
          // vincolano direttamente il contenitore originale (A1)
          if (!eMeta(dentro)) return eForse(dentro) ? dentroForse(dentro) : dentro;
          // dentro è una meta libera che può risolversi forse T
          // (inserimenti niente+T): il risultato di oppure non è mai
          // niente, quindi T senza forse, legato a risoluzione avvenuta
          const gamma = this.nuovaMeta(expr, 'risultato di oppure()');
          this.obbligazione(expr, 'oppure(): riserva incompatibile', () => true,
            (c) => {
              const z = c.zonka(dentro);
              const atteso = eForse(z) ? dentroForse(z) : z;
              if (c.zonka(gamma) !== atteso) {
                // se gli usi hanno già legato gamma a un tipo
                // incompatibile (es. aggiungi su un dizionario), è un
                // conflitto statico, non un legame da ignorare (A1)
                if (!c.legaMeta(gamma, atteso, expr, 'risultato di oppure()'))
                  c.erroreConflitto(c.radiceMeta(gamma), expr,
                    `il risultato di oppure() è ${atteso}, non può essere usato come ${c.zonka(gamma)}.`);
                return true;
              }
              return false;
            });
          return gamma;
        }
      }
    }
    const firma = this.funzioni.get(nome);
    if (!firma) {
      if (ambiente.has(nome))
        this.errore(`"${nome}" è una variabile di tipo ${ambiente.get(nome)}, non una funzione`, expr);
      this.errore(`la funzione "${nome}" non esiste: l'hai definita?`, expr, 'dante.nome-non-definito');
    }
    arity(firma.parametri.length);
    tipiArg.forEach((t, i) => {
      if (!this.assegnabile(firma.parametri[i], t, expr.argomenti[i], `argomento di "${nome}"`))
        this.errore(`argomento ${i + 1} di "${nome}": serve ${firma.parametri[i]}, hai dato ${this.mostraTipo(t)}`, expr.argomenti[i]);
    });
    expr.firma = firma;
    return firma.restituisce;
  }
}

function controllaTipi(sorgente, nomeFile, opzioni = {}) {
  const istruzioni = caricaProgramma(sorgente, nomeFile, opzioni);
  new ControlloreTipi().controlla(istruzioni);
  return istruzioni;
}

module.exports = {
  ControlloreTipi, controllaTipi, compatibile, unifica, raffina,
  TIPI_BASSI, eBasso, ePuntatore, dentroPuntatore, intervalloBasso, layoutTipo,
  eForse, dentroForse, eLista, dentroLista, eEsito, dentroEsito,
  eDizionario, partiDizionario, INCORPORATE, NOMI_RISERVATI, PRIMITIVE,
};

});
__danteDefinisci("src/interprete.js", function (module, exports, require) {
'use strict';
// Interprete Dante: riferimento semantico, stessa semantica di IR/backend.
// Scope = funzione o programma (i blocchi non creano scope); le funzioni
// leggono le globali dichiarate prima di loro, le assegnazioni locali non
// toccano le globali. Valori: numero/testo/booleano/forse per copia,
// lista per riferimento condiviso (aggiungi si vede da ogni alias).
const { ErroreDante } = require('./errori.js');
const { controllaTipi, layoutTipo } = require('./tipi.js');

class Restituisci { constructor(valore) { this.valore = valore; } }
class Salta {}
class Fermati {}
// esci(codice) di std/processo.dante: non è un errore del programma, è
// la sua uscita normale con codice. L'interprete la segnala con questa
// eccezione tipizzata (campo codiceUscita); la CLI la traduce nel codice
// di uscita del processo, chi usa eseguiDante la cattura e legge il campo
// (docs/API.md). Il nativo chiama exit(codice) dopo il flush.
class UscitaDante extends Error {
  constructor(codiceUscita, span) {
    super(`uscita dal programma con codice ${codiceUscita}`);
    this.name = 'UscitaDante';
    this.codiceUscita = codiceUscita;
    this.codice = 'dante.uscita';
    this.span = span || null;
    this.riga = span ? span.riga ?? null : null;
    this.colonna = span ? span.colonna ?? null : null;
    this.nomeFile = span ? span.nomeFile || null : null;
  }
}

function nomeTipo(v) {
  if (v === null) return 'niente';
  if (Array.isArray(v)) return 'lista';
  if (v instanceof Map) return 'dizionario';
  if (v && v.__dante) return v.__dante;
  return { number: 'numero', string: 'testo', boolean: 'booleano' }[typeof v] || typeof v;
}
// profondità massima di stampa (SPECIFICA): lista/dizionario/struttura/
// enumerazione/esito consumano un livello per i valori contenuti, il
// forse è trasparente (qui è il valore stesso o niente); oltre 100 il
// valore composto diventa ..., niente/booleano sempre per intero. Così
// i valori ciclici si stampano con ... invece di girare per sempre,
// byte a byte come nel nativo (dante_stampa_prof)
const PROFONDITA_STAMPA = 100;
function inTesto(v, profondita = 0) {
  if (v === null) return 'niente';
  if (v === true) return 'vero';
  if (v === false) return 'falso';
  if (profondita > PROFONDITA_STAMPA) return '...';
  if (Array.isArray(v)) return '[' + v.map((e) => inTesto(e, profondita + 1)).join(', ') + ']';
  if (v instanceof Map)
    return '{' + [...v.entries()].map(([k, val]) =>
      inTesto(k, profondita + 1) + ': ' + inTesto(val, profondita + 1)).join(', ') + '}';
  if (v && v.__dante === 'struttura')
    return v.tipo + ' { ' + Object.entries(v.campi).map(([k, val]) =>
      k + ': ' + inTesto(val, profondita + 1)).join(', ') + (Object.keys(v.campi).length ? ' }' : '}');
  if (v && v.__dante === 'enumerazione')
    return v.tipo + '.' + v.variante + (v.valori.length
      ? '(' + v.valori.map((e) => inTesto(e, profondita + 1)).join(', ') + ')' : '');
  if (v && v.__dante === 'esito')
    return v.riuscito ? inTesto(v.valore, profondita + 1) : 'errore: ' + v.valore;
  return String(v); // formato numero: stessa regola del backend C (stile JS)
}
function caratteri(testo) { return [...testo]; } // punti di codice Unicode
// Grammatica di numero()/numero_da_testo, identica al backend C:
// decimale o inf/Infinity, spazi ai bordi; "nan" non è valido.
// Restituisce null se il testo non è un numero.
function analizzaNumeroTesto(x) {
  const pulito = String(x).trim();
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(pulito) &&
      !/^[+-]?(Infinity|inf)$/i.test(pulito))
    return null;
  return Number(pulito.replace(/inf(inity)?$/i, 'Infinity'));
}
function confrontaTesti(a, b) {
  const ca = caratteri(a), cb = caratteri(b);
  for (let i = 0; i < Math.min(ca.length, cb.length); i++) {
    const d = ca[i].codePointAt(0) - cb[i].codePointAt(0);
    if (d) return d;
  }
  return ca.length - cb.length;
}
function uguali(sx, dx) {
  // liste, dizionari e strutture: identità (stesso oggetto); enumerazioni
  // ed esiti: contenuto, a qualunque profondità (niente limite 100: B12).
  // Visita iterativa con coppie già viste (coinduttiva): valori profondi
  // non usano lo stack JS, sottovalori condivisi non si riesaminano in
  // modo esponenziale e un ciclo — possibile solo attraverso liste/
  // dizionari/strutture, confrontati per identità — termina sempre.
  const contenitore = (v) =>
    !!v && (v.__dante === 'enumerazione' || v.__dante === 'esito');
  if (!contenitore(sx) && !contenitore(dx)) return sx === dx;
  const pila = [[sx, dx]];
  const visitate = new Map(); // oggetto sx -> Set di oggetti dx
  while (pila.length) {
    const [a, b] = pila.pop();
    if (a === b) continue;
    const aEnum = !!a && a.__dante === 'enumerazione';
    const bEnum = !!b && b.__dante === 'enumerazione';
    const aEsito = !!a && a.__dante === 'esito';
    const bEsito = !!b && b.__dante === 'esito';
    if (!aEnum && !aEsito && !bEnum && !bEsito) {
      if (a !== b) return false;
      continue;
    }
    if (aEnum !== bEnum || aEsito !== bEsito) return false;
    if (aEnum && (a.tipo !== b.tipo || a.variante !== b.variante ||
        a.valori.length !== b.valori.length)) return false;
    if (aEsito && a.riuscito !== b.riuscito) return false;
    let visti = visitate.get(a);
    if (!visti) { visti = new Set(); visitate.set(a, visti); }
    if (visti.has(b)) continue;
    visti.add(b);
    if (aEnum)
      for (let i = 0; i < a.valori.length; i++) pila.push([a.valori[i], b.valori[i]]);
    else pila.push([a.valore, b.valore]);
  }
  return true;
}
function valorePredefinito(tipo, definizioni) {
  if (!tipo || tipo.startsWith('forse ') || tipo === 'niente') return null;
  if (tipo === 'numero') return 0;
  // F5: tipi fissi/puntatore default 0 come nel C freestanding
  // (prima: niente nell'interprete, 0 nel kernel: divergenza)
  if (['u8','u16','u32','u64','i8','i16','i32','i64','usize','isize'].includes(tipo) ||
      tipo.startsWith('puntatore[')) return 0;
  if (tipo === 'testo') return '';
  if (tipo === 'booleano') return false;
  if (tipo.startsWith('lista[')) return [];
  if (tipo.startsWith('dizionario[')) return new Map();
  if (tipo.startsWith('esito[')) return { __dante: 'esito', riuscito: false, valore: 'nessun valore' };
  if (definizioni && definizioni.strutture.has(tipo)) {
    const campi = {};
    for (const campo of definizioni.strutture.get(tipo).campi)
      campi[campo.nome] = valorePredefinito(campo.tipo, definizioni);
    return { __dante: 'struttura', tipo, campi };
  }
  if (definizioni && definizioni.enumerazioni.has(tipo)) {
    const prima = definizioni.enumerazioni.get(tipo).varianti[0];
    return {
      __dante: 'enumerazione', tipo, variante: prima.nome,
      valori: prima.tipi.map((t) => valorePredefinito(t, definizioni)),
    };
  }
  return null;
}
// slot dichiarati in un corpo (assegnazioni e variabili per), con tipo noto
function raccogliSlot(istruzioni, slot = new Map()) {
  for (const istr of istruzioni) {
    if (istr.tipo === 'assegna' && istr.nome && istr.operatore === '=' && !istr.globaleSystems && !slot.has(istr.nome))
      slot.set(istr.nome, istr.tipoVariabile || 'numero');
    if (istr.tipo === 'per') {
      if (!slot.has(istr.variabile)) slot.set(istr.variabile, istr.tipoElemento);
      raccogliSlot(istr.corpo, slot);
    }
    if (istr.tipo === 'se') {
      istr.rami.forEach((r) => raccogliSlot(r.corpo, slot));
      if (istr.altrimenti) raccogliSlot(istr.altrimenti, slot);
    }
    if (istr.tipo === 'scegli') {
      for (const caso of istr.casi) {
        const modello = caso.modello;
        if (modello.nome && modello.nome !== '_' && !slot.has(modello.nome))
          slot.set(modello.nome, modello.tipoCattura || 'numero');
        if (modello.nomi) modello.nomi.forEach((nome, i) => {
          if (nome !== '_' && !slot.has(nome))
            slot.set(nome, (modello.tipiValori || [])[i] || 'numero');
        });
        raccogliSlot(caso.corpo, slot);
      }
    }
    if (['mentre', 'ripeti', 'pericoloso'].includes(istr.tipo)) raccogliSlot(istr.corpo, slot);
  }
  return slot;
}

class Ambiente {
  // confine=true: ambiente di funzione (o globale): le assegnazioni non
  // risalgono oltre; i blocchi condividono lo stesso ambiente.
  constructor(genitore = null, confine = false) {
    this.valori = new Map(); this.genitore = genitore; this.confine = confine;
  }
  definisci(nome, valore) { this.valori.set(nome, valore); }
  assegna(nome, valore) {
    if (this.valori.has(nome) || this.confine || !this.genitore) { this.valori.set(nome, valore); return; }
    this.genitore.assegna(nome, valore);
  }
  leggi(nome, nodo) {
    if (this.valori.has(nome)) return this.valori.get(nome);
    if (this.genitore) return this.genitore.leggi(nome, nodo);
    throw new ErroreDante(`la variabile "${nome}" non esiste: l'hai creata prima di usarla?`, nodo && nodo.span);
  }
}

// Primitive interne della libreria standard (0.8): i moduli in libreria/
// le avvolgono con nomi pubblici italiani. Stessa semantica del runtime C
// (src/backend-c.js); gli errori di file sono valori esito, mai eccezioni.
// Nel browser (playground) il file system non c'è: le funzioni su file
// restituiscono esito di errore, le altre funzionano.
// Confine di input (C-09): il testo Dante è UTF-8 valido senza NUL.
// Byte che arrivano da file/stdin (e, in futuro, argomenti) si decodificano
// come TextDecoder non fatale: ogni sequenza UTF-8 invalida o troncata
// diventa U+FFFD secondo le regole WHATWG, e anche il byte NUL diventa
// U+FFFD invece di troncare. Il runtime C fa lo stesso
// (dante_testo_sanitizzato). ignoreBOM: un BOM resta U+FEFF, come prima.
function decodificaTestoInput(byte) {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(byte)
    .replaceAll('\0', '\uFFFD');
}
// Stessa regola per testi già decodificati dal sistema (argomenti,
// variabili d'ambiente, cartella corrente via Node): NUL e surrogati
// solitari diventano U+FFFD, come i byte invalidi nel nativo (C-09).
function sanitizzaTestoInput(testo) {
  return [...String(testo)].map((c) => {
    const cp = c.codePointAt(0);
    return cp === 0 || (cp >= 0xd800 && cp <= 0xdfff) ? '\uFFFD' : c;
  }).join('');
}
function fsNode() {
  try { return require('fs'); } catch { return null; }
}
function primitiveLibreria(opzioniProcesso = {}) {
  const fs = fsNode();
  const successo = (valore) => ({ __dante: 'esito', riuscito: true, valore });
  const errore = (messaggio) => ({ __dante: 'esito', riuscito: false, valore: messaggio });
  // maiuscolo/minuscolo: ASCII + latino-1, come il runtime C (SPECIFICA)
  const cambiaCaso = (testo, maiuscolo) => [...testo].map((c) => {
    const cp = c.codePointAt(0);
    if (maiuscolo) {
      if (cp >= 0x61 && cp <= 0x7a) return String.fromCodePoint(cp - 32);
      if ((cp >= 0xe0 && cp <= 0xf6) || (cp >= 0xf8 && cp <= 0xfe))
        return String.fromCodePoint(cp - 32);
      if (cp === 0xff) return 'Ÿ';
      return c;
    }
    if (cp >= 0x41 && cp <= 0x5a) return String.fromCodePoint(cp + 32);
    if ((cp >= 0xc0 && cp <= 0xd6) || (cp >= 0xd8 && cp <= 0xde))
      return String.fromCodePoint(cp + 32);
    if (cp === 0x178) return 'ÿ';
    return c;
  }).join('');
  return {
    _leggi_file: (percorso) => {
      if (!fs) return errore(`non riesco a leggere il file "${percorso}"`);
      try { return successo(decodificaTestoInput(fs.readFileSync(percorso))); }
      catch { return errore(`non riesco a leggere il file "${percorso}"`); }
    },
    _scrivi_file: (percorso, contenuto) => {
      if (!fs) return errore(`non riesco a scrivere il file "${percorso}"`);
      try { fs.writeFileSync(percorso, contenuto, 'utf8'); return successo(true); }
      catch { return errore(`non riesco a scrivere il file "${percorso}"`); }
    },
    _aggiungi_a_file: (percorso, contenuto) => {
      if (!fs) return errore(`non riesco ad aggiungere al file "${percorso}"`);
      try { fs.appendFileSync(percorso, contenuto, 'utf8'); return successo(true); }
      catch { return errore(`non riesco ad aggiungere al file "${percorso}"`); }
    },
    _esiste: (percorso) => !!fs && fs.existsSync(percorso),
    _elenca_cartella: (percorso) => {
      if (!fs) return errore(`non riesco a elencare la cartella "${percorso}"`);
      try {
        // nomi non UTF-8: Node li decodifica già con U+FFFD, come il
        // sanitizzatore C su d_name; il NUL nei nomi è impossibile
        return successo(fs.readdirSync(percorso)
          .map((nome) => nome.replaceAll('\0', '\uFFFD'))
          .sort(confrontaTesti));
      } catch { return errore(`non riesco a elencare la cartella "${percorso}"`); }
    },
    _crea_cartella: (percorso) => {
      if (!fs) return errore(`non riesco a creare la cartella "${percorso}"`);
      try {
        if (fs.existsSync(percorso) && fs.statSync(percorso).isDirectory())
          return successo(true);
        fs.mkdirSync(percorso);
        return successo(true);
      } catch { return errore(`non riesco a creare la cartella "${percorso}"`); }
    },
    _rimuovi_file: (percorso) => {
      if (!fs) return errore(`non riesco a rimuovere il file "${percorso}"`);
      try { fs.unlinkSync(percorso); return successo(true); }
      catch { return errore(`non riesco a rimuovere il file "${percorso}"`); }
    },
    _maiuscolo: (testo) => cambiaCaso(testo, true),
    _minuscolo: (testo) => cambiaCaso(testo, false),
    _taglia_spazi: (testo) => testo.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, ''),
    _dividi: (testo, separatore, nodo) => {
      if (separatore === '')
        throw new ErroreDante('dividi() vuole un separatore non vuoto', nodo && nodo.span);
      return testo.split(separatore);
    },
    _unisci: (lista, separatore) => lista.join(separatore),
    _contiene_testo: (testo, pezzo) => testo.includes(pezzo),
    _inizia_con: (testo, prefisso) => testo.startsWith(prefisso),
    _finisce_con: (testo, suffisso) => testo.endsWith(suffisso),
    _sostituisci: (testo, vecchio, nuovo) =>
      vecchio === '' ? testo : testo.split(vecchio).join(nuovo),
    _radice: (x) => Math.sqrt(x),
    _assoluto: (x) => Math.abs(x),
    _pavimento: (x) => Math.floor(x),
    _soffitto: (x) => Math.ceil(x),
    _seno: (x) => Math.sin(x),
    _coseno: (x) => Math.cos(x),
    _potenza: (base, esponente) => Math.pow(base, esponente),
    _minimo: (a, b) => Math.min(a, b),
    _massimo: (a, b) => Math.max(a, b),
    _ora: () => Math.floor(Date.now() / 1000),
    _ora_ms: () => Date.now(),
    _logaritmo: (x) => Math.log(x),
    _tangente: (x) => Math.tan(x),
    _codice_carattere: (testo, nodo) => {
      const primo = caratteri(testo)[0];
      if (primo === undefined)
        throw new ErroreDante('codice_carattere() vuole un testo non vuoto', nodo && nodo.span);
      return primo.codePointAt(0);
    },
    _carattere_da_codice: (codice) => {
      // NUL (0) escluso: il testo Dante non lo contiene (SPECIFICA);
      // surrogati D800-DFFF non sono codepoint Unicode validi
      if (!Number.isInteger(codice) || codice < 1 || codice > 0x10FFFF ||
          (codice >= 0xD800 && codice <= 0xDFFF))
        return errore(`codice carattere non valido: ${inTesto(codice)}`);
      return successo(String.fromCodePoint(codice));
    },
    _numero_esito: (testo) => {
      const valore = analizzaNumeroTesto(testo);
      return valore === null
        ? errore(`"${testo}" non è un numero valido`) : successo(valore);
    },
    _aspetta: (secondi, nodo) => {
      // +Infinity è un errore, come nel nativo: aspettare per sempre
      // non è un'attesa. NaN e valori <= 0 non aspettano, in entrambi.
      if (secondi === Infinity)
        throw new ErroreDante('aspetta() vuole un numero di secondi finito, non Infinity', nodo && nodo.span);
      // clamp come il runtime C (cast sicuri, niente UB): oltre ~31
      // anni l'attesa è comunque effettivamente infinita
      const fine = Date.now() + Math.min(Math.max(0, secondi), 1000000000) * 1000;
      while (Date.now() < fine) { /* blocca: vedi SPECIFICA */ }
      return null;
    },
    // std/processo.dante: argomenti/ambiente/stderr/uscita/cartella.
    // Nel playground argomenti è [] e l'ambiente è vuoto (nessun
    // process); cartella_corrente è un errore runtime posizionato.
    _argomenti: () => (opzioniProcesso.argomenti || [])
      .map((a) => sanitizzaTestoInput(a)),
    _variabile_ambiente: (nome) => {
      if (!nome || nome.includes('=') || nome.includes('\0')) return null;
      const ambiente = opzioniProcesso.ambiente !== undefined
        ? opzioniProcesso.ambiente
        : (typeof process !== 'undefined' && process.env ? process.env : {});
      if (!Object.prototype.hasOwnProperty.call(ambiente, nome)) return null;
      const valore = ambiente[nome];
      return valore === undefined || valore === null
        ? null : sanitizzaTestoInput(valore);
    },
    _scrivi_errore: (messaggio) => {
      opzioniProcesso.scriviErrore(messaggio);
      return null;
    },
    _esci: (codice, nodo) => {
      if (!Number.isInteger(codice) || codice < 0 || codice > 255)
        throw new ErroreDante(
          `esci() vuole un codice intero tra 0 e 255, non ${inTesto(codice)}`,
          nodo && nodo.span);
      throw new UscitaDante(codice, nodo && nodo.span);
    },
    _cartella_corrente: (nodo) => {
      try {
        if (typeof process === 'undefined' || !process.cwd) throw new Error();
        return sanitizzaTestoInput(process.cwd());
      } catch {
        throw new ErroreDante('non riesco a leggere la cartella corrente',
          nodo && nodo.span);
      }
    },
    _inverti: (lista) => [...lista].reverse(),
    // Array.sort e' stabile e O(n log n) (spec ES2019): stesso ordine del
    // merge sort nativo; NaN per ultimo, NaN contro NaN pari (B8: prima
    // tornava 1 anche tra due NaN, comparatore incoerente)
    _ordina: (lista) => [...lista].sort((a, b) =>
      typeof a === 'string' ? confrontaTesti(a, b)
        : (Number.isNaN(a) ? (Number.isNaN(b) ? 0 : 1)
          : Number.isNaN(b) ? -1 : a < b ? -1 : a > b ? 1 : 0)),
    _primo: (lista) => (lista.length ? lista[0] : null),
    _ultimo: (lista) => (lista.length ? lista[lista.length - 1] : null),
  };
}

// Limite di passi dell'interprete (C-14): default invariato, configurabile
// con opzioni.limitePassi (la CLI lo legge da DANTE_LIMITE_PASSI; 0 =
// nessun limite). Il playground non passa l'opzione: default. Il nativo
// non ha nessun limite di passi.
const LIMITE_PASSI = 2000000;
const LIMITE_PROFONDITA = 1000;

// Opzioni di eseguiDante/Interprete validate (revisione B/C): niente
// coercizioni silenziose (argomenti "abc" iterato carattere per
// carattere, limitePassi "10" o -1 che disattiva il limite senza
// dirlo, ambiente con valori numero convertiti in testo...). Ogni
// opzione presente deve avere il tipo documentato in docs/API.md,
// altrimenti ErroreDante in italiano prima di eseguire nulla.
// limitePassi: intero >= 0, oppure Infinity; 0 e Infinity valgono
// entrambi "nessun limite" (0 e' la forma storica di CLI/env).
function descriviOpzione(valore) {
  if (valore === null) return 'null';
  if (Array.isArray(valore)) return 'una lista';
  return { string: 'un testo', number: 'un numero',
    boolean: 'un booleano', function: 'una funzione',
    object: 'un oggetto', undefined: 'undefined' }[typeof valore] ||
    typeof valore;
}
function validaOpzioniInterprete(opzioni) {
  if (!opzioni || typeof opzioni !== 'object' || Array.isArray(opzioni))
    throw new ErroreDante(
      `le opzioni di eseguiDante devono essere un oggetto, non ${descriviOpzione(opzioni)}`);
  for (const nome of ['scrivi', 'scriviErrore', 'chiedi'])
    if (opzioni[nome] !== undefined && typeof opzioni[nome] !== 'function')
      throw new ErroreDante(
        `opzioni.${nome} deve essere una funzione, non ${descriviOpzione(opzioni[nome])}`);
  if (opzioni.traccia !== undefined && opzioni.traccia !== null &&
      typeof opzioni.traccia !== 'function')
    throw new ErroreDante(
      `opzioni.traccia deve essere una funzione o null, non ${descriviOpzione(opzioni.traccia)}`);
  if (opzioni.nomeFile !== undefined && typeof opzioni.nomeFile !== 'string')
    throw new ErroreDante(
      `opzioni.nomeFile deve essere un testo, non ${descriviOpzione(opzioni.nomeFile)}`);
  if (opzioni.argomenti !== undefined) {
    if (!Array.isArray(opzioni.argomenti))
      throw new ErroreDante(
        `opzioni.argomenti deve essere una lista di testi, non ${descriviOpzione(opzioni.argomenti)}`);
    for (let i = 0; i < opzioni.argomenti.length; i++)
      if (typeof opzioni.argomenti[i] !== 'string')
        throw new ErroreDante(
          `opzioni.argomenti[${i}] deve essere un testo, non ${descriviOpzione(opzioni.argomenti[i])}`);
  }
  if (opzioni.ambiente !== undefined) {
    if (!opzioni.ambiente || typeof opzioni.ambiente !== 'object' ||
        Array.isArray(opzioni.ambiente) || opzioni.ambiente instanceof Map)
      throw new ErroreDante(
        `opzioni.ambiente deve essere un oggetto nome -> testo, non ${descriviOpzione(opzioni.ambiente)}`);
    for (const [nome, valore] of Object.entries(opzioni.ambiente))
      if (typeof valore !== 'string')
        throw new ErroreDante(
          `opzioni.ambiente["${nome}"] deve essere un testo, non ${descriviOpzione(valore)}`);
  }
  if (opzioni.limitePassi !== undefined &&
      opzioni.limitePassi !== Infinity &&
      !(Number.isInteger(opzioni.limitePassi) && opzioni.limitePassi >= 0))
    throw new ErroreDante(
      'opzioni.limitePassi deve essere un intero >= 0 oppure Infinity ' +
      `(0 e Infinity = nessun limite), non ${descriviOpzione(opzioni.limitePassi)}` +
      (typeof opzioni.limitePassi === 'number' ? ` (${opzioni.limitePassi})` : ''));
}

// Wrap a dimensione fissa via BigInt: esatto anche a 64 bit.
function avvolgiBasso(tipo, v) {
  const bit = BigInt({ u8: 8, u16: 16, u32: 32, u64: 64, i8: 8, i16: 16,
    i32: 32, i64: 64, usize: 64, isize: 64 }[tipo]);
  let r = typeof v === 'bigint' ? v
    : BigInt(Math.trunc(v === true ? 1 : v === false ? 0 : v));
  const modulo = 1n << bit;
  r = ((r % modulo) + modulo) % modulo;
  if (tipo.startsWith('i') && r >= (1n << (bit - 1n))) r -= modulo;
  return r <= BigInt(Number.MAX_SAFE_INTEGER) &&
    r >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(r) : r;
}

class Interprete {
  constructor(opzioni = {}) {
    validaOpzioniInterprete(opzioni);
    this.scrivi = opzioni.scrivi !== undefined
      ? opzioni.scrivi : ((testo) => console.log(testo));
    this.scriviErrore = opzioni.scriviErrore !== undefined
      ? opzioni.scriviErrore : ((testo) => {
        if (typeof process !== 'undefined' && process.stderr)
          process.stderr.write(testo + '\n');
        else console.error(testo);
      });
    this.argomentiProgramma = opzioni.argomenti !== undefined
      ? opzioni.argomenti : [];
    this.ambiente = opzioni.ambiente; // undefined = ambiente del processo
    this.chiedi = opzioni.chiedi !== undefined ? opzioni.chiedi : (() => '');
    this.passi = 0;
    this.limitePassi = opzioni.limitePassi === undefined
      ? LIMITE_PASSI
      : opzioni.limitePassi === 0 ? Infinity : opzioni.limitePassi; // Infinity resta Infinity
    this.profondita = 0;
    this.globale = new Ambiente(null, true);
    this.traccia = opzioni.traccia || null; // 0.7: --traccia (debugger minimo)
    this.funzioni = new Map();
    this.definizioni = opzioni.definizioni || null;
    this.installaIncorporate();
  }
  installaIncorporate() {
    const inc = {
      lunghezza: (x) => (Array.isArray(x) || x instanceof Map ? (x.length ?? x.size) : caratteri(x).length),
      successo: (x) => ({ __dante: 'esito', riuscito: true, valore: x }),
      errore: (messaggio) => ({ __dante: 'esito', riuscito: false, valore: messaggio }),
      // dizionario = Map JS: hash, ordine di inserimento, SameValueZero
      // (NaN ritrovabile, -0/+0 stessa chiave) come l'indice nativo (B8)
      chiavi: (d) => [...d.keys()],
      contiene: (d, chiave) => d.has(chiave),
      rimuovi: (d, chiave) => d.delete(chiave),
      aggiungi: (lista, elemento) => { lista.push(elemento); return lista; },
      numero: (x, nodo) => {
        if (typeof x === 'number') return x;
        const valore = analizzaNumeroTesto(x);
        if (valore === null)
          throw new ErroreDante(`"${inTesto(x)}" non è un numero valido`, nodo && nodo.span);
        return valore;
      },
      testo: (x) => inTesto(x),
      casuale: (min, max, nodo) => {
        // isInteger rifiuta già NaN/±Infinity; anche l'intervallo deve
        // restare finito (casuale(-1e308, 1e308) traboccherebbe), come
        // nel runtime C
        if (!Number.isInteger(min) || !Number.isInteger(max) || min > max ||
            !Number.isFinite(max - min + 1))
          throw new ErroreDante(`casuale() vuole due numeri interi con minimo <= massimo, non ${inTesto(min)} e ${inTesto(max)}`, nodo && nodo.span);
        return Math.floor(Math.random() * (max - min + 1)) + min;
      },
      arrotonda: (x) => Math.round(x),
      oppure: (x, alternativa) => (x === null ? alternativa : x),
      // 0.7: verifica(condizione, messaggio) per `dante testa`
      verifica: (condizione, messaggio, nodo) => {
        if (condizione !== true)
          throw new ErroreDante(`verifica fallita: ${messaggio}`, nodo && nodo.span, null, 'dante.verifica');
        return null;
      },
      ...primitiveLibreria({
        argomenti: this.argomentiProgramma,
        ambiente: this.ambiente,
        scriviErrore: this.scriviErrore,
      }),
    };
    this.incorporate = inc;
  }
  passo(nodo) {
    if (++this.passi > this.limitePassi)
      throw new ErroreDante(
        `limite di passi dell'interprete superato (${this.limitePassi} passi): ` +
        'è un limite dell\'interprete, non necessariamente un ciclo infinito; ' +
        'alzalo con DANTE_LIMITE_PASSI=<n> (0 = nessun limite) oppure ' +
        'compila in nativo con "dante costruisci"',
        nodo && nodo.span);
  }
  eseguiIstruzioni(istruzioni) {
    if (istruzioni.definizioni) this.definizioni = istruzioni.definizioni;
    for (const istr of istruzioni) if (istr.tipo === 'funzione') this.funzioni.set(istr.nome, istr);
    // globali pre-dichiarate con valore predefinito del loro tipo
    for (const [nome, tipo] of raccogliSlot(istruzioni.filter((i) => i.tipo !== 'funzione')))
      if (!this.globale.valori.has(nome)) this.globale.definisci(nome, valorePredefinito(tipo, this.definizioni));
    this.eseguiBlocco(istruzioni, this.globale);
  }
  eseguiBlocco(istruzioni, ambiente) {
    for (const istr of istruzioni) this.eseguiIstruzione(istr, ambiente);
  }
  eseguiIstruzione(istr, ambiente) {
    this.passo(istr);
    if (this.traccia && !['funzione', 'struttura', 'enumerazione', 'importa'].includes(istr.tipo))
      this.traccia({
        tipo: istr.tipo, riga: istr.riga, colonna: istr.colonna,
        file: (istr.span && istr.span.nomeFile) || null,
      });
    switch (istr.tipo) {
      case 'scrivi':
        this.scrivi(istr.argomenti.map((a) => inTesto(this.valuta(a, ambiente))).join(' '));
        break;
      case 'assegna': {
        if (istr.destinazione) { this.assegnaDestinazione(istr, ambiente); break; }
        let valore = this.valuta(istr.valore, ambiente);
        if (istr.operatore !== '=')
          valore = this.operatoreBinario(istr.operatore.slice(0, -1), ambiente.leggi(istr.nome, istr), valore, istr);
        if (istr.globaleSystems) this.globale.assegna(istr.nome, valore);
        else ambiente.assegna(istr.nome, valore);
        break;
      }
      case 'scegli': this.eseguiScegli(istr, ambiente); break;
      case 'pericoloso': this.eseguiBlocco(istr.corpo, ambiente); break;
      case 'se': {
        for (const ramo of istr.rami)
          if (this.valuta(ramo.condizione, ambiente) === true) { this.eseguiBlocco(ramo.corpo, ambiente); return; }
        if (istr.altrimenti) this.eseguiBlocco(istr.altrimenti, ambiente);
        break;
      }
      case 'mentre':
        while (this.valuta(istr.condizione, ambiente) === true) {
          this.passo(istr);
          try { this.eseguiBlocco(istr.corpo, ambiente); }
          catch (e) { if (e instanceof Salta) continue; if (e instanceof Fermati) break; throw e; }
        }
        break;
      case 'ripeti': {
        const volte = this.valuta(istr.volte, ambiente); // valutato una volta sola
        for (let i = 0; i < volte; i++) {
          this.passo(istr);
          try { this.eseguiBlocco(istr.corpo, ambiente); }
          catch (e) { if (e instanceof Salta) continue; if (e instanceof Fermati) break; throw e; }
        }
        break;
      }
      case 'per': {
        const lista = this.valuta(istr.lista, ambiente); // valutata una volta sola
        // dizionario: chiavi in ordine di inserimento, fotografia all'inizio
        const elementi = typeof lista === 'string' ? caratteri(lista)
          : lista instanceof Map ? [...lista.keys()] : null;
        // lista: iterazione "viva", gli aggiungi durante il ciclo si vedono
        for (let i = 0; i < (elementi ? elementi.length : lista.length); i++) {
          this.passo(istr);
          ambiente.assegna(istr.variabile, elementi ? elementi[i] : lista[i]);
          try { this.eseguiBlocco(istr.corpo, ambiente); }
          catch (e) { if (e instanceof Salta) continue; if (e instanceof Fermati) break; throw e; }
        }
        break;
      }
      case 'funzione': case 'struttura': case 'enumerazione': case 'importa':
        break; // definizioni a primo livello, già registrate
      case 'restituisci':
        throw new Restituisci(istr.valore ? this.valuta(istr.valore, ambiente) : null);
      case 'salta': throw new Salta();
      case 'fermati': throw new Fermati();
      case 'espressione': this.valuta(istr.expr, ambiente); break;
    }
  }
  // p.eta = 21, lista[0] = 9, diz["a"] = 1 (anche += ecc.): oggetto e
  // indice/chiave si valutano una volta sola, prima del valore
  eseguiScegli(istr, ambiente) {
    const valore = this.valuta(istr.valore, ambiente);
    for (const caso of istr.casi) {
      const modello = caso.modello;
      let corrisponde = false;
      const catture = [];
      if (modello.tipo === 'altrimenti') corrisponde = true;
      else if (modello.tipo === 'cattura') {
        corrisponde = true;
        if (modello.nome !== '_') catture.push([modello.nome, valore]);
      } else if (modello.tipo === 'letterale') {
        corrisponde = uguali(valore, modello.valore);
      } else if (modello.tipo === 'variante') {
        corrisponde = valore && valore.__dante === 'enumerazione' &&
          valore.tipo === modello.nomeTipo && valore.variante === modello.variante;
        if (corrisponde) modello.nomi.forEach((nome, i) => {
          if (nome !== '_') catture.push([nome, valore.valori[i]]);
        });
      } else if (modello.tipo === 'successo' || modello.tipo === 'errore') {
        corrisponde = valore && valore.__dante === 'esito' &&
          valore.riuscito === (modello.tipo === 'successo');
        if (corrisponde && modello.nome !== '_') catture.push([modello.nome, valore.valore]);
      }
      if (corrisponde) {
        for (const [nome, v] of catture) ambiente.assegna(nome, v);
        this.eseguiBlocco(caso.corpo, ambiente);
        return;
      }
    }
  }
  assegnaDestinazione(istr, ambiente) {
    const dest = istr.destinazione;
    let leggi, scrivi;
    if (dest.tipo === 'campo') {
      const oggetto = this.valuta(dest.oggetto, ambiente);
      leggi = () => oggetto.campi[dest.campo];
      scrivi = (v) => { oggetto.campi[dest.campo] = v; };
    } else {
      const oggetto = this.valuta(dest.lista, ambiente);
      const indice = this.valuta(dest.indice, ambiente);
      if (oggetto instanceof Map) {
        leggi = () => {
          if (!oggetto.has(indice))
            throw new ErroreDante(`la chiave ${inTesto(indice)} non è nel dizionario`, dest.span);
          return oggetto.get(indice);
        };
        scrivi = (v) => oggetto.set(indice, v);
      } else {
        const controlla = () => {
          if (!Number.isInteger(indice) || indice < 0 || indice >= oggetto.length)
            throw new ErroreDante(`indice ${inTesto(indice)} fuori dalla lista (ha ${oggetto.length} elementi, da 0 a ${oggetto.length - 1})`, dest.span);
        };
        leggi = () => { controlla(); return oggetto[indice]; };
        scrivi = (v) => { controlla(); oggetto[indice] = v; };
      }
    }
    const attuale = istr.operatore !== '=' ? leggi() : null;
    let valore = this.valuta(istr.valore, ambiente);
    if (istr.operatore !== '=')
      valore = this.operatoreBinario(istr.operatore.slice(0, -1), attuale, valore, istr);
    scrivi(valore);
  }
  valuta(expr, ambiente) {
    switch (expr.tipo) {
      case 'letterale': return expr.valore;
      case 'nome': return ambiente.leggi(expr.nome, expr);
      case 'lista': return expr.elementi.map((e) => this.valuta(e, ambiente));
      case 'dizionario': {
        const d = new Map();
        for (const coppia of expr.coppie)
          d.set(this.valuta(coppia.chiave, ambiente), this.valuta(coppia.valore, ambiente));
        return d;
      }
      case 'campo': {
        if (expr.varianteInfo)
          return { __dante: 'enumerazione', tipo: expr.varianteInfo.nomeTipo, variante: expr.varianteInfo.variante, valori: [] };
        return this.valuta(expr.oggetto, ambiente).campi[expr.campo];
      }
      case 'prova': {
        const esito = this.valuta(expr.expr, ambiente);
        if (!esito.riuscito) throw new Restituisci(esito); // propaga l'errore
        return esito.valore;
      }
      case 'chiedi': return this.chiedi(expr.domanda);
      case 'indice': {
        const lista = this.valuta(expr.lista, ambiente);
        const indice = this.valuta(expr.indice, ambiente);
        if (lista instanceof Map) return lista.has(indice) ? lista.get(indice) : null;
        const elementi = typeof lista === 'string' ? caratteri(lista) : lista;
        if (!Number.isInteger(indice) || indice < 0 || indice >= elementi.length)
          throw new ErroreDante(`indice ${inTesto(indice)} fuori dalla lista (ha ${elementi.length} elementi, da 0 a ${elementi.length - 1})`, expr.span);
        return elementi[indice];
      }
      case 'unaria': {
        if (expr.op === '*')
          throw new ErroreDante('dereferenziare un puntatore richiede il profilo freestanding: compila con --target x86_64-none', expr.span);
        const v = this.valuta(expr.expr, ambiente);
        // F7: ~ e - su tipi fissi con wrap definito, come freestanding
        const BASSI = ['u8','u16','u32','u64','i8','i16','i32','i64','usize','isize'];
        if ((expr.op === '~' || expr.op === '-') && BASSI.includes(expr.tipoInferito)) {
          const b = typeof v === 'bigint' ? v : BigInt(Math.trunc(v));
          return avvolgiBasso(expr.tipoInferito, expr.op === '~' ? ~b : -b);
        }
        if (expr.op === '~') return ~v;
        return expr.op === 'non' ? v !== true : -v;
      }
      case 'conversione_puntatore':
        throw new ErroreDante('i puntatori raw richiedono il profilo freestanding: compila con --target x86_64-none', expr.span);
      case 'binaria': {
        if (expr.op === 'e')
          return this.valuta(expr.sx, ambiente) === true && this.valuta(expr.dx, ambiente) === true;
        if (expr.op === 'o')
          return this.valuta(expr.sx, ambiente) === true || this.valuta(expr.dx, ambiente) === true;
        return this.operatoreBinario(expr.op, this.valuta(expr.sx, ambiente), this.valuta(expr.dx, ambiente), expr);
      }
      case 'chiamata': return this.valutaChiamata(expr, ambiente);
    }
    throw new ErroreDante('espressione non riconosciuta', expr.span);
  }
  valutaChiamata(expr, ambiente) {
    if (expr.costruzione) {
      const campi = {};
      // i campi si valutano nell'ordine scritto, si conservano in
      // ordine di definizione (stampa stabile)
      const valori = new Map(expr.argomentiNominati.map((a) =>
        [a.nome, this.valuta(a.valore, ambiente)]));
      for (const campo of expr.costruzione.campi) campi[campo.nome] = valori.get(campo.nome);
      return { __dante: 'struttura', tipo: expr.costruzione.nomeTipo, campi };
    }
    if (expr.varianteInfo) {
      return {
        __dante: 'enumerazione', tipo: expr.varianteInfo.nomeTipo,
        variante: expr.varianteInfo.variante,
        valori: expr.argomenti.map((a) => this.valuta(a, ambiente)),
      };
    }
    if (['leggi_porta_u8', 'scrivi_porta_u8', 'leggi_porta_u16', 'scrivi_porta_u16', 'leggi_porta_u32', 'scrivi_porta_u32',
  'leggi_volatile', 'scrivi_volatile', 'carica_idt', 'abilita_interrupt',
  'disabilita_interrupt', 'rimappa_pic',
  'smaschera_irq', 'maschera_irq', 'info_multiboot',
  'magic_multiboot', 'inizio_heap', 'fine_heap', 'cambia_contesto',
  'indirizzo_funzione', 'leggi_flag_interrupt', 'in_handler',
  'trampolino_fine', 'frame_interrotto', 'campo_frame', 'cambia_stack_interrotto',
  'leggi_cr0', 'leggi_cr2', 'leggi_cr3', 'leggi_cr4', 'scrivi_cr3',
  'invalida_tlb', 'abilita_nx', 'cpuid_eax', 'cpuid_edx', 'cpuid_ecx', 'inizio_testo',
  'fine_testo', 'inizio_dati', 'fine_dati', 'guardia_stack',
  'chiama_indirizzo', 'imposta_rsp0', 'leggi_rsp0',
  'syscall_utente', 'memoria_utente', 'scrivi_byte_utente',
  'leggi_byte_utente'].includes(expr.nome))
      throw new ErroreDante(`"${expr.nome}" è un intrinseco hardware: richiede il profilo freestanding (--target x86_64-none), non l'interprete`, expr.span);
    if (expr.nome === 'dimensione_di' || expr.nome === 'allineamento_di') {
      const layout = layoutTipo(expr.tipoArgomento, this.definizioni);
      if (!layout)
        throw new ErroreDante(`${expr.nome}(${expr.tipoArgomento}) non ha layout systems definito`, expr.span);
      return expr.nome === 'dimensione_di' ? layout.dimensione : layout.allineamento;
    }
    if (expr.conversioneBassa) {
      const v = this.valuta(expr.argomenti[0], ambiente);
      return avvolgiBasso(expr.conversioneBassa, v);
    }
    const argomenti = [];
    for (const a of expr.argomenti) argomenti.push(this.valuta(a, ambiente));
    if (this.incorporate[expr.nome]) return this.incorporate[expr.nome](...argomenti, expr);
    const fn = this.funzioni.get(expr.nome);
    if (!fn) throw new ErroreDante(`la funzione "${expr.nome}" non esiste: l'hai definita?`, expr.span);
    if (this.traccia)
      this.traccia({
        tipo: 'chiamata', nome: expr.nome, riga: expr.riga, colonna: expr.colonna,
        file: (expr.span && expr.span.nomeFile) || null,
      });
    if (++this.profondita > LIMITE_PROFONDITA) {
      this.profondita--;
      throw new ErroreDante(`troppe chiamate annidate (oltre ${LIMITE_PROFONDITA}): forse una funzione chiama se stessa senza fermarsi?`, expr.span);
    }
    const locale = new Ambiente(this.globale, true);
    fn.parametri.forEach((p, i) => locale.definisci(p.nome, argomenti[i]));
    for (const [nome, tipo] of raccogliSlot(fn.corpo))
      if (!locale.valori.has(nome)) locale.definisci(nome, valorePredefinito(tipo, this.definizioni));
    try {
      for (const istr of fn.corpo) this.eseguiIstruzione(istr, locale);
    } catch (e) {
      if (e instanceof Restituisci) return e.valore;
      // rete di sicurezza: se lo stack JS finisce prima del limite Dante
      // (frame più grandi dopo l'ottimizzazione JIT), stesso errore italiano
      if (e instanceof RangeError && this.profondita > 100)
        throw new ErroreDante(`troppe chiamate annidate (oltre ${LIMITE_PROFONDITA}): forse una funzione chiama se stessa senza fermarsi?`, expr.span);
      throw e;
    } finally { this.profondita--; }
    return null;
  }
  operatoreBinario(op, sx, dx, nodo) {
    const span = nodo && nodo.span;
    // systems: aritmetica a dimensione fissa con wrap definito
    const tipoBasso = nodo && nodo.tipoInferito;
    const BASSI = { u8: 8, u16: 16, u32: 32, u64: 64, i8: 8, i16: 16, i32: 32, i64: 64, usize: 64, isize: 64 };
    if (BASSI[tipoBasso] && ['+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>'].includes(op)) {
      const a = BigInt(Math.trunc(sx === true ? 1 : sx === false ? 0 : Number(sx))),
        b = typeof dx === 'bigint' ? dx : BigInt(Math.trunc(Number(dx)));
      const aa = typeof sx === 'bigint' ? sx : a;
      if ((op === '/' || op === '%') && b === 0n)
        throw new ErroreDante('divisione per zero: non si può dividere per 0', span);
      const bit = BigInt(BASSI[tipoBasso]);
      const conteggio = b & (bit - 1n); // mascherato, come freestanding
      let r = { '+': aa + b, '-': aa - b, '*': aa * b,
        '/': aa / b, '%': aa % b, '&': aa & b, '|': aa | b, '^': aa ^ b,
        '<<': aa << conteggio, '>>': aa >> conteggio }[op];
      return avvolgiBasso(tipoBasso, r);
    }
    if (op === '==') return uguali(sx, dx);
    if (op === '!=') return !uguali(sx, dx);
    if (op === '+') {
      if (typeof sx === 'string' || typeof dx === 'string') return inTesto(sx) + inTesto(dx);
      return sx + dx;
    }
    if (['>', '<', '>=', '<='].includes(op)) {
      // numeri: confronto diretto IEEE, così con NaN tutti i confronti
      // d'ordine sono falsi (come nel nativo); ridurli a un segno
      // renderebbe <= e >= veri con NaN
      if (typeof sx !== 'string')
        return { '>': sx > dx, '<': sx < dx, '>=': sx >= dx, '<=': sx <= dx }[op];
      const c = confrontaTesti(sx, dx);
      return { '>': c > 0, '<': c < 0, '>=': c >= 0, '<=': c <= 0 }[op];
    }
    if ((op === '/' || op === '%') && dx === 0)
      throw new ErroreDante(op === '/' ? 'divisione per zero: non si può dividere per 0' : 'resto per zero: non si può dividere per 0', span);
    return { '-': sx - dx, '*': sx * dx, '/': sx / dx, '%': sx % dx }[op];
  }
}

function eseguiDante(sorgente, opzioni = {}) {
  validaOpzioniInterprete(opzioni); // prima di tutto: uso API sbagliato
  const righe = [];
  const istruzioni = controllaTipi(sorgente, opzioni.nomeFile, opzioni);
  const interprete = new Interprete({
    scrivi: opzioni.scrivi !== undefined
      ? opzioni.scrivi : ((t) => righe.push(t)),
    chiedi: opzioni.chiedi,
    traccia: opzioni.traccia !== undefined ? opzioni.traccia : null,
    limitePassi: opzioni.limitePassi,
    argomenti: opzioni.argomenti,
    ambiente: opzioni.ambiente,
    scriviErrore: opzioni.scriviErrore,
  });
  interprete.eseguiIstruzioni(istruzioni);
  return righe;
}

module.exports = {
  Interprete, eseguiDante, inTesto, nomeTipo, valorePredefinito, raccogliSlot,
  decodificaTestoInput, sanitizzaTestoInput, UscitaDante,
  LIMITE_PASSI, LIMITE_PROFONDITA,
};

});
__danteDefinisci("src/ir.js", function (module, exports, require) {
'use strict';
// IR tipizzata di Dante (0.3): contratto tra frontend e backend.
// Funzioni con blocchi di base, istruzioni esplicite tipizzate (temporanei
// %tN definiti e usati nello stesso blocco; i valori che attraversano i
// blocchi vivono in slot locali/globali) e terminatori espliciti.
// e/o a cortocircuito diventano salti; forse diventa crea_forse/oppure/
// forse_valore espliciti. Verificatore e stampante indipendenti dal backend.
const { ErroreDante } = require('./errori.js');
const {
  controllaTipi, eForse, dentroForse, eLista, dentroLista, eEsito, dentroEsito,
  eDizionario, partiDizionario, compatibile, INCORPORATE, PRIMITIVE,
} = require('./tipi.js');
const { raccogliSlot } = require('./interprete.js');

const OPS_BINARIE = {
  '+': 'somma', '-': 'sottrai', '*': 'moltiplica', '/': 'dividi', '%': 'modulo',
  '==': 'uguale', '!=': 'diverso', '>': 'maggiore', '<': 'minore',
  '>=': 'maggiore_uguale', '<=': 'minore_uguale',
};

class GeneratoreFunzione {
  constructor(nome, parametri, tipoRestituito, locali, globali, firme, principale, span, definizioni) {
    this.nome = nome; this.parametri = parametri; this.tipoRestituito = tipoRestituito;
    this.definizioni = definizioni || { strutture: new Map(), enumerazioni: new Map() };
    this.locali = locali; // Map nome -> tipo (parametri inclusi)
    this.globali = globali; this.firme = firme; this.principale = principale; this.span = span;
    this.blocchi = []; this.contatoreTemp = 0; this.contatoreBlocco = 0; this.contatoreSlot = 0;
    this.cicli = [];
    this.corrente = this.nuovoBlocco('ingresso');
  }
  nuovoBlocco(base) {
    const nome = base === 'ingresso' ? 'ingresso' : `${base}.${++this.contatoreBlocco}`;
    const blocco = { nome, istruzioni: [], terminatore: null };
    this.blocchi.push(blocco);
    return blocco;
  }
  vaiA(blocco) { this.corrente = blocco; }
  emetti(op, campi = {}) {
    const istr = { op, operandi: [], tipiOperandi: [], tipo: null, risultato: null, span: null, ...campi };
    if (istr.tipo !== null || campi.conRisultato) istr.risultato = `%t${++this.contatoreTemp}`;
    this.corrente.istruzioni.push(istr);
    return istr.risultato;
  }
  termina(terminatore) { this.corrente.terminatore = terminatore; }
  slotInterno(base, tipo) {
    const nome = `$${base}${++this.contatoreSlot}`;
    this.locali.set(nome, tipo);
    return nome;
  }
  costante(valore, tipo, span) {
    return { temp: this.emetti('costante', { valore, tipo, span }), tipo };
  }
  leggi(nome, tipoAtteso, span) {
    const ambito = this.locali.has(nome) ? 'locale' : 'globale';
    const tipoSlot = ambito === 'locale' ? this.locali.get(nome) : this.globali.get(nome);
    let temp = this.emetti('leggi_variabile', { nome, ambito, tipo: tipoSlot, span });
    let tipo = tipoSlot;
    if (tipoAtteso && eForse(tipoSlot) && tipoAtteso === dentroForse(tipoSlot)) {
      temp = this.emetti('forse_valore', { operandi: [temp], tipiOperandi: [tipoSlot], tipo: tipoAtteso, span });
      tipo = tipoAtteso;
    } else if (tipoAtteso && tipo !== tipoAtteso && compatibile(tipoAtteso, tipo)) {
      // conversione immutabile residua (esito[T] -> esito[forse T]):
      // stessa rappresentazione, copia tipizzata esplicita
      temp = this.emetti('copia', { operandi: [temp], tipiOperandi: [tipo], tipo: tipoAtteso, span });
      tipo = tipoAtteso;
    }
    return { temp, tipo };
  }
  scriviSlot(nome, ambito, valore, span) {
    this.emetti('scrivi_variabile', {
      nome, ambito, operandi: [valore.temp], tipiOperandi: [valore.tipo], span,
    });
  }
  // e/o a cortocircuito cambia blocco IR: un temporaneo definito prima e
  // usato dopo violerebbe l'invariante "definito e usato nello stesso
  // blocco" (e il backend lo rilascerebbe troppo presto). I valori che
  // devono attraversare un cortocircuito successivo vanno in uno slot
  // interno e ricaricati nel blocco finale (bug 1.0: scrivi 1, vero e falso).
  contieneCortocircuito(expr, visti = new Set()) {
    if (Array.isArray(expr))
      return expr.some((e) => this.contieneCortocircuito(e, visti));
    if (!expr || typeof expr !== 'object' || visti.has(expr)) return false;
    visti.add(expr); // l'AST annotato puo' avere riferimenti circolari
    if (expr.tipo === 'binaria' && (expr.op === 'e' || expr.op === 'o')) return true;
    return Object.entries(expr).some(([chiave, valore]) =>
      chiave !== 'span' && this.contieneCortocircuito(valore, visti));
  }
  // se exprSuccessiva puo' cambiare blocco, spilla valori in slot e
  // restituisce la funzione che li ricarica nel blocco corrente
  proteggi(valori, exprSuccessiva, span) {
    if (!this.contieneCortocircuito(exprSuccessiva)) return () => valori;
    const slot = valori.map((v) => {
      const nome = this.slotInterno('operando', v.tipo);
      this.scriviSlot(nome, 'locale', v, span);
      return [nome, v.tipo];
    });
    return () => slot.map(([nome, tipo]) => this.leggi(nome, tipo, span));
  }
  // valuta operandi da sinistra a destra (trasforma applicata subito a
  // ciascuno), proteggendo quelli seguiti da un cortocircuito
  valutaSequenza(exprs, trasforma, span) {
    const ricariche = exprs.map((expr, i) => {
      let valore = this.espressione(expr);
      if (trasforma) valore = trasforma(valore, i);
      const ricarica = this.proteggi([valore], exprs.slice(i + 1), span);
      return () => ricarica()[0];
    });
    return ricariche.map((ricarica) => ricarica());
  }
  // rende esplicita la conversione verso il tipo atteso (forse, esito[T]
  // verso esito[forse T]); i contenitori mutabili sono invarianti
  converti(valore, atteso, span) {
    if (!atteso || valore.tipo === atteso) return valore;
    if (eForse(atteso)) {
      if (valore.tipo === 'niente') return this.costante(null, atteso, span);
      const dentro = this.converti(valore, dentroForse(atteso), span);
      if (dentro.tipo === dentroForse(atteso))
        return { temp: this.emetti('crea_forse', { operandi: [dentro.temp], tipiOperandi: [dentro.tipo], tipo: atteso, span }), tipo: atteso };
      return valore;
    }
    if (eEsito(atteso) && eEsito(valore.tipo) && compatibile(atteso, valore.tipo))
      return { temp: this.emetti('copia', { operandi: [valore.temp], tipiOperandi: [valore.tipo], tipo: atteso, span }), tipo: atteso };
    return valore;
  }
  // valore predefinito di un tipo come operazioni IR esplicite
  predefinito(tipo, span) {
    if (!tipo || tipo === 'niente')
      return this.costante(null, tipo || 'niente', span);
    if (eForse(tipo)) return this.costante(null, tipo, span);
    if (tipo === 'numero') return this.costante(0, tipo, span);
    if (tipo === 'testo') return this.costante('', tipo, span);
    if (tipo === 'booleano') return this.costante(false, tipo, span);
    if (eLista(tipo))
      return { temp: this.emetti('lista', { operandi: [], tipiOperandi: [], tipo, span }), tipo };
    if (eDizionario(tipo))
      return { temp: this.emetti('dizionario', { operandi: [], tipiOperandi: [], tipo, span }), tipo };
    if (eEsito(tipo)) {
      const messaggio = this.costante('nessun valore', 'testo', span);
      return {
        temp: this.emetti('esito_errore', {
          operandi: [messaggio.temp], tipiOperandi: ['testo'], tipo, span,
        }),
        tipo,
      };
    }
    if (this.definizioni.strutture.has(tipo)) {
      const def = this.definizioni.strutture.get(tipo);
      const valori = def.campi.map((c) => this.predefinito(c.tipo, span));
      return {
        temp: this.emetti('struttura', {
          nomeTipo: tipo, campi: def.campi.map((c) => c.nome),
          operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo),
          tipo, span,
        }),
        tipo,
      };
    }
    if (this.definizioni.enumerazioni.has(tipo)) {
      const prima = this.definizioni.enumerazioni.get(tipo).varianti[0];
      const valori = prima.tipi.map((t) => this.predefinito(t, span));
      return {
        temp: this.emetti('enumerazione', {
          nomeTipo: tipo, variante: prima.nome, indiceVariante: 0,
          operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo),
          tipo, span,
        }),
        tipo,
      };
    }
    return this.costante(null, tipo, span);
  }
  ambitoDi(nome, istr) {
    if (this.principale || (istr && istr.globaleSystems)) return 'globale';
    return 'locale';
  }

  blocco(istruzioni) {
    for (const istr of istruzioni) {
      if (this.corrente.terminatore) this.vaiA(this.nuovoBlocco('irraggiungibile'));
      this.istruzione(istr);
    }
  }
  istruzione(istr) {
    const span = istr.span;
    switch (istr.tipo) {
      case 'scrivi': {
        // formatta subito ogni argomento (istantanea testuale, come
        // l'interprete): una mutazione in un argomento successivo dello
        // stesso scrivi non deve cambiare ciò che si stampa prima
        const valori = this.valutaSequenza(istr.argomenti, (v) => ({
          temp: this.emetti('formatta', {
            operandi: [v.temp], tipiOperandi: [v.tipo], tipo: 'testo', span,
          }), tipo: 'testo',
        }), span);
        this.emetti('stampa', {
          operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo), span,
        });
        break;
      }
      case 'assegna': {
        if (istr.destinazione) { this.assegnaDestinazione(istr); break; }
        let valore = this.espressione(istr.valore);
        if (istr.operatore !== '=') {
          const attuale = this.leggi(istr.nome, istr.tipoVista || istr.tipoVariabile, span);
          valore = this.binaria(istr.operatore.slice(0, -1), attuale, valore, istr);
        }
        valore = this.converti(valore, istr.tipoVariabile, span);
        this.scriviSlot(istr.nome, this.ambitoDi(istr.nome, istr), valore, span);
        break;
      }
      case 'scegli': this.scegli(istr); break;
      case 'se': {
        const fine = this.nuovoBlocco('se.fine');
        istr.rami.forEach((ramo, i) => {
          const condizione = this.espressione(ramo.condizione);
          const bloccoVero = this.nuovoBlocco('se.vero');
          const bloccoProssimo = i === istr.rami.length - 1 && !istr.altrimenti
            ? fine : this.nuovoBlocco('se.prossimo');
          this.termina({ tipo: 'salto_se', condizione: condizione.temp, vero: bloccoVero.nome, falso: bloccoProssimo.nome, span });
          this.vaiA(bloccoVero);
          this.blocco(ramo.corpo);
          if (!this.corrente.terminatore) this.termina({ tipo: 'salto', destinazione: fine.nome, span });
          this.vaiA(bloccoProssimo);
        });
        if (istr.altrimenti) {
          this.blocco(istr.altrimenti);
          if (!this.corrente.terminatore) this.termina({ tipo: 'salto', destinazione: fine.nome, span });
        }
        this.vaiA(fine);
        break;
      }
      case 'mentre': {
        const cond = this.nuovoBlocco('mentre.condizione');
        const corpo = this.nuovoBlocco('mentre.corpo');
        const fine = this.nuovoBlocco('mentre.fine');
        this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(cond);
        const condizione = this.espressione(istr.condizione);
        this.termina({ tipo: 'salto_se', condizione: condizione.temp, vero: corpo.nome, falso: fine.nome, span });
        this.vaiA(corpo);
        this.cicli.push({ continua: cond.nome, esci: fine.nome });
        this.blocco(istr.corpo);
        this.cicli.pop();
        if (!this.corrente.terminatore) this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(fine);
        break;
      }
      case 'ripeti': {
        const volte = this.espressione(istr.volte);
        const slotLimite = this.slotInterno('limite', 'numero');
        const slotContatore = this.slotInterno('contatore', 'numero');
        this.scriviSlot(slotLimite, 'locale', volte, span);
        this.scriviSlot(slotContatore, 'locale', this.costante(0, 'numero', span), span);
        const cond = this.nuovoBlocco('ripeti.condizione');
        const corpo = this.nuovoBlocco('ripeti.corpo');
        const incremento = this.nuovoBlocco('ripeti.incremento');
        const fine = this.nuovoBlocco('ripeti.fine');
        this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(cond);
        const contatore = this.leggi(slotContatore, 'numero', span);
        const limite = this.leggi(slotLimite, 'numero', span);
        const condizione = this.binaria('<', contatore, limite, istr);
        this.termina({ tipo: 'salto_se', condizione: condizione.temp, vero: corpo.nome, falso: fine.nome, span });
        this.vaiA(corpo);
        this.cicli.push({ continua: incremento.nome, esci: fine.nome });
        this.blocco(istr.corpo);
        this.cicli.pop();
        if (!this.corrente.terminatore) this.termina({ tipo: 'salto', destinazione: incremento.nome, span });
        this.vaiA(incremento);
        const c2 = this.leggi(slotContatore, 'numero', span);
        const uno = this.costante(1, 'numero', span);
        this.scriviSlot(slotContatore, 'locale', this.binaria('+', c2, uno, istr), span);
        this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(fine);
        break;
      }
      case 'per': {
        let lista = this.espressione(istr.lista);
        if (lista.tipo === 'testo') {
          // per su testo: materializza i caratteri una volta sola in
          // lista[testo] (fotografia, testo immutabile) e itera su
          // quella: lunghezza+indice sul testo riscansionavano da capo
          // a ogni giro, O(n^2) nel nativo (JSON/CSV grandi). Stessa
          // semantica dell'interprete, che fa [...testo] all'inizio.
          lista = {
            temp: this.emetti('caratteri', {
              operandi: [lista.temp], tipiOperandi: ['testo'],
              tipo: 'lista[testo]', span,
            }),
            tipo: 'lista[testo]',
          };
        }
        if (eDizionario(lista.tipo)) {
          // per su dizionario visita le chiavi (fotografia all'inizio)
          const tipoChiavi = `lista[${partiDizionario(lista.tipo)[0]}]`;
          lista = {
            temp: this.emetti('chiavi', {
              operandi: [lista.temp], tipiOperandi: [lista.tipo], tipo: tipoChiavi, span,
            }),
            tipo: tipoChiavi,
          };
        }
        const slotLista = this.slotInterno('lista', lista.tipo);
        const slotIndice = this.slotInterno('indice', 'numero');
        this.scriviSlot(slotLista, 'locale', lista, span);
        this.scriviSlot(slotIndice, 'locale', this.costante(0, 'numero', span), span);
        const cond = this.nuovoBlocco('per.condizione');
        const corpo = this.nuovoBlocco('per.corpo');
        const incremento = this.nuovoBlocco('per.incremento');
        const fine = this.nuovoBlocco('per.fine');
        this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(cond);
        const indice = this.leggi(slotIndice, 'numero', span);
        const listaOra = this.leggi(slotLista, lista.tipo, span);
        const lunghezza = {
          temp: this.emetti('lunghezza', { operandi: [listaOra.temp], tipiOperandi: [lista.tipo], tipo: 'numero', span }),
          tipo: 'numero',
        };
        const condizione = this.binaria('<', indice, lunghezza, istr);
        this.termina({ tipo: 'salto_se', condizione: condizione.temp, vero: corpo.nome, falso: fine.nome, span });
        this.vaiA(corpo);
        const listaCorpo = this.leggi(slotLista, lista.tipo, span);
        const indiceCorpo = this.leggi(slotIndice, 'numero', span);
        const elemento = {
          temp: this.emetti('indice', {
            operandi: [listaCorpo.temp, indiceCorpo.temp],
            tipiOperandi: [lista.tipo, 'numero'], tipo: istr.tipoElemento, span,
          }),
          tipo: istr.tipoElemento,
        };
        const tipoSlotPer = this.locali.get(istr.variabile) || this.globali.get(istr.variabile);
        this.scriviSlot(istr.variabile, this.ambitoDi(istr.variabile),
          this.converti(elemento, tipoSlotPer, span), span);
        this.cicli.push({ continua: incremento.nome, esci: fine.nome });
        this.blocco(istr.corpo);
        this.cicli.pop();
        if (!this.corrente.terminatore) this.termina({ tipo: 'salto', destinazione: incremento.nome, span });
        this.vaiA(incremento);
        const i2 = this.leggi(slotIndice, 'numero', span);
        const uno = this.costante(1, 'numero', span);
        this.scriviSlot(slotIndice, 'locale', this.binaria('+', i2, uno, istr), span);
        this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(fine);
        break;
      }
      case 'restituisci': {
        if (!istr.valore) { this.termina({ tipo: 'restituisci', valore: null, span }); break; }
        const valore = this.converti(this.espressione(istr.valore), this.tipoRestituito, span);
        this.termina({ tipo: 'restituisci', valore: valore.temp, tipoValore: valore.tipo, span });
        break;
      }
      case 'salta':
        this.termina({ tipo: 'salto', destinazione: this.cicli[this.cicli.length - 1].continua, span });
        break;
      case 'fermati':
        this.termina({ tipo: 'salto', destinazione: this.cicli[this.cicli.length - 1].esci, span });
        break;
      case 'espressione': this.espressione(istr.expr); break;
      case 'funzione': case 'struttura': case 'enumerazione': case 'importa': break;
    }
  }
  assegnaDestinazione(istr) {
    const dest = istr.destinazione;
    const span = dest.span || istr.span; // stessa posizione dell'interprete
    const tipoDest = istr.tipoDestinazione;
    let imposta;
    if (dest.tipo === 'campo') {
      const oggetto = this.espressione(dest.oggetto);
      let attuale = null;
      if (istr.operatore !== '=')
        attuale = {
          temp: this.emetti('campo', {
            campo: dest.campo, indiceCampo: dest.indiceCampo, nomeTipo: dest.nomeTipoStruttura,
            operandi: [oggetto.temp], tipiOperandi: [oggetto.tipo], tipo: tipoDest, span,
          }),
          tipo: tipoDest,
        };
      const ricarica = this.proteggi(attuale ? [oggetto, attuale] : [oggetto], istr.valore, span);
      let valore = this.espressione(istr.valore);
      const [oggettoOra, attualeOra] = ricarica();
      if (attualeOra) valore = this.binaria(istr.operatore.slice(0, -1), attualeOra, valore, istr);
      valore = this.converti(valore, tipoDest, span);
      imposta = () => this.emetti('imposta_campo', {
        campo: dest.campo, indiceCampo: dest.indiceCampo, nomeTipo: dest.nomeTipoStruttura,
        operandi: [oggettoOra.temp, valore.temp], tipiOperandi: [oggettoOra.tipo, valore.tipo], span,
      });
    } else if (eDizionario(dest.tipoOggetto)) {
      const oggetto = this.espressione(dest.lista);
      const chiave = this.espressione(dest.indice);
      let attuale = null;
      if (istr.operatore !== '=')
        attuale = {
          temp: this.emetti('chiave_valore', {
            operandi: [oggetto.temp, chiave.temp],
            tipiOperandi: [oggetto.tipo, chiave.tipo], tipo: tipoDest, span,
          }),
          tipo: tipoDest,
        };
      const ricarica = this.proteggi(
        attuale ? [oggetto, chiave, attuale]
          : [oggetto, chiave], istr.valore, span);
      let valore = this.espressione(istr.valore);
      const [oggettoOra, chiaveOra, attualeOra] = ricarica();
      if (attualeOra) valore = this.binaria(istr.operatore.slice(0, -1), attualeOra, valore, istr);
      valore = this.converti(valore, tipoDest, span);
      imposta = () => this.emetti('imposta_chiave', {
        operandi: [oggettoOra.temp, chiaveOra.temp, valore.temp],
        tipiOperandi: [oggettoOra.tipo, chiaveOra.tipo, valore.tipo], span,
      });
    } else {
      const oggetto = this.espressione(dest.lista);
      const indice = this.espressione(dest.indice);
      let attuale = null;
      if (istr.operatore !== '=')
        attuale = {
          temp: this.emetti('indice', {
            operandi: [oggetto.temp, indice.temp],
            tipiOperandi: [oggetto.tipo, indice.tipo], tipo: tipoDest, span,
          }),
          tipo: tipoDest,
        };
      const ricarica = this.proteggi(
        attuale ? [oggetto, indice, attuale]
          : [oggetto, indice], istr.valore, span);
      let valore = this.espressione(istr.valore);
      const [oggettoOra, indiceOra, attualeOra] = ricarica();
      if (attualeOra) valore = this.binaria(istr.operatore.slice(0, -1), attualeOra, valore, istr);
      valore = this.converti(valore, tipoDest, span);
      imposta = () => this.emetti('imposta_indice', {
        operandi: [oggettoOra.temp, indiceOra.temp, valore.temp],
        tipiOperandi: [oggettoOra.tipo, indiceOra.tipo, valore.tipo], span,
      });
    }
    imposta();
  }
  scegli(istr) {
    const span = istr.span;
    const valore = this.espressione(istr.valore);
    const slot = this.slotInterno('scegli', istr.tipoValore);
    this.scriviSlot(slot, 'locale', valore, span);
    const fine = this.nuovoBlocco('scegli.fine');
    const assegnaCattura = (nome, valoreCattura) => {
      if (nome === '_') return;
      const tipoSlot = this.locali.get(nome) || this.globali.get(nome);
      this.scriviSlot(nome, this.ambitoDi(nome),
        this.converti(valoreCattura, tipoSlot, span), span);
    };
    istr.casi.forEach((caso, indiceCaso) => {
      const modello = caso.modello;
      const ultimo = indiceCaso === istr.casi.length - 1;
      let bloccoCorpo = null;
      let bloccoProssimo = null;
      if (modello.tipo !== 'altrimenti' && modello.tipo !== 'cattura') {
        const scrutinee = this.leggi(slot, istr.tipoValore, span);
        let condizione;
        if (modello.tipo === 'letterale') {
          const tipoCostante = modello.valore === null ? istr.tipoValore
            : typeof modello.valore === 'number' ? 'numero'
            : typeof modello.valore === 'string' ? 'testo' : 'booleano';
          condizione = this.binaria('==', scrutinee,
            this.costante(modello.valore, tipoCostante, span), istr);
        } else if (modello.tipo === 'variante') {
          condizione = {
            temp: this.emetti('variante_uguale', {
              indiceVariante: modello.indiceVariante,
              operandi: [scrutinee.temp], tipiOperandi: [scrutinee.tipo],
              tipo: 'booleano', span,
            }),
            tipo: 'booleano',
          };
        } else { // successo / errore
          const riuscito = {
            temp: this.emetti('esito_riuscito', {
              operandi: [scrutinee.temp], tipiOperandi: [scrutinee.tipo],
              tipo: 'booleano', span,
            }),
            tipo: 'booleano',
          };
          condizione = modello.tipo === 'successo' ? riuscito : {
            temp: this.emetti('non', {
              operandi: [riuscito.temp], tipiOperandi: ['booleano'],
              tipo: 'booleano', span,
            }),
            tipo: 'booleano',
          };
        }
        bloccoCorpo = this.nuovoBlocco('caso.vero');
        bloccoProssimo = ultimo ? fine : this.nuovoBlocco('caso.prossimo');
        this.termina({
          tipo: 'salto_se', condizione: condizione.temp,
          vero: bloccoCorpo.nome, falso: bloccoProssimo.nome, span,
        });
        this.vaiA(bloccoCorpo);
      }
      // catture del modello
      if (modello.tipo === 'cattura') {
        assegnaCattura(modello.nome, this.leggi(slot, modello.tipoCattura, span));
      } else if (modello.tipo === 'successo' || modello.tipo === 'errore') {
        const scrutinee = this.leggi(slot, istr.tipoValore, span);
        assegnaCattura(modello.nome, {
          temp: this.emetti(modello.tipo === 'successo' ? 'esito_valore' : 'esito_messaggio', {
            operandi: [scrutinee.temp], tipiOperandi: [scrutinee.tipo],
            tipo: modello.tipoCattura, span,
          }),
          tipo: modello.tipoCattura,
        });
      } else if (modello.tipo === 'variante') {
        modello.nomi.forEach((nome, i) => {
          if (nome === '_') return;
          const scrutinee = this.leggi(slot, istr.tipoValore, span);
          assegnaCattura(nome, {
            temp: this.emetti('variante_valore', {
              indiceValore: i, indiceVariante: modello.indiceVariante,
              operandi: [scrutinee.temp], tipiOperandi: [scrutinee.tipo],
              tipo: modello.tipiValori[i], span,
            }),
            tipo: modello.tipiValori[i],
          });
        });
      }
      this.blocco(caso.corpo);
      if (!this.corrente.terminatore)
        this.termina({ tipo: 'salto', destinazione: fine.nome, span });
      if (bloccoProssimo && bloccoProssimo !== fine) this.vaiA(bloccoProssimo);
    });
    this.vaiA(fine);
  }
  binaria(op, sx, dx, nodo) {
    const nomeOp = op === '+' && (sx.tipo === 'testo' || dx.tipo === 'testo') ? 'concatena' : OPS_BINARIE[op];
    const tipo = ['uguale', 'diverso', 'maggiore', 'minore', 'maggiore_uguale', 'minore_uguale'].includes(nomeOp)
      ? 'booleano' : nomeOp === 'concatena' ? 'testo' : 'numero';
    return {
      temp: this.emetti(nomeOp, {
        operandi: [sx.temp, dx.temp], tipiOperandi: [sx.tipo, dx.tipo], tipo, span: nodo.span,
      }),
      tipo,
    };
  }
  espressione(expr) {
    const span = expr.span;
    switch (expr.tipo) {
      case 'letterale': return this.costante(expr.valore, expr.tipoInferito, span);
      case 'nome': return this.leggi(expr.nome, expr.tipoInferito, span);
      case 'chiedi':
        return { temp: this.emetti('chiedi', { domanda: expr.domanda, tipo: 'testo', span }), tipo: 'testo' };
      case 'lista': {
        const elemento = expr.tipoElemento;
        const valori = this.valutaSequenza(expr.elementi,
          (v) => this.converti(v, elemento, span), span);
        return {
          temp: this.emetti('lista', {
            operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo),
            tipo: expr.tipoInferito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'dizionario': {
        const exprs = expr.coppie.flatMap((c) => [c.chiave, c.valore]);
        const valori = this.valutaSequenza(exprs,
          (v, i) => (i % 2 ? this.converti(v, expr.tipoValore, span) : v), span);
        const operandi = valori.map((v) => v.temp);
        const tipiOperandi = valori.map((v) => v.tipo);
        return {
          temp: this.emetti('dizionario', {
            operandi, tipiOperandi, tipo: expr.tipoInferito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'campo': {
        if (expr.varianteInfo) {
          return {
            temp: this.emetti('enumerazione', {
              nomeTipo: expr.varianteInfo.nomeTipo, variante: expr.varianteInfo.variante,
              indiceVariante: expr.varianteInfo.indice,
              operandi: [], tipiOperandi: [], tipo: expr.tipoInferito, span,
            }),
            tipo: expr.tipoInferito,
          };
        }
        const oggetto = this.espressione(expr.oggetto);
        return {
          temp: this.emetti('campo', {
            campo: expr.campo, indiceCampo: expr.indiceCampo, nomeTipo: expr.nomeTipoStruttura,
            operandi: [oggetto.temp], tipiOperandi: [oggetto.tipo],
            tipo: expr.tipoInferito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'prova': {
        const esito = this.espressione(expr.expr);
        return {
          temp: this.emetti('prova', {
            operandi: [esito.temp], tipiOperandi: [esito.tipo],
            tipo: expr.tipoInferito, tipoRestituito: this.tipoRestituito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'indice': {
        const [lista, indice] = this.valutaSequenza([expr.lista, expr.indice], null, span);
        const op = eDizionario(lista.tipo) ? 'chiave' : 'indice';
        return {
          temp: this.emetti(op, {
            operandi: [lista.temp, indice.temp], tipiOperandi: [lista.tipo, indice.tipo],
            tipo: expr.tipoInferito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'unaria': {
        const v = this.espressione(expr.expr);
        const op = expr.op === 'non' ? 'non' : 'nega';
        return {
          temp: this.emetti(op, { operandi: [v.temp], tipiOperandi: [v.tipo], tipo: expr.tipoInferito, span }),
          tipo: expr.tipoInferito,
        };
      }
      case 'binaria': {
        if (expr.op === 'e' || expr.op === 'o') return this.logicaCortocircuito(expr);
        const [sx, dx] = this.valutaSequenza([expr.sx, expr.dx], null, span);
        return this.binaria(expr.op, sx, dx, expr);
      }
      case 'chiamata': return this.chiamata(expr);
    }
    throw new ErroreDante('espressione non riconosciuta nella generazione IR', span);
  }
  logicaCortocircuito(expr) {
    const span = expr.span;
    const slot = this.slotInterno('logico', 'booleano');
    const sx = this.espressione(expr.sx);
    const bloccoDx = this.nuovoBlocco(expr.op === 'e' ? 'e.destra' : 'o.destra');
    const bloccoCorto = this.nuovoBlocco(expr.op === 'e' ? 'e.corto' : 'o.corto');
    const fine = this.nuovoBlocco(expr.op === 'e' ? 'e.fine' : 'o.fine');
    this.termina({
      tipo: 'salto_se', condizione: sx.temp,
      vero: expr.op === 'e' ? bloccoDx.nome : bloccoCorto.nome,
      falso: expr.op === 'e' ? bloccoCorto.nome : bloccoDx.nome, span,
    });
    this.vaiA(bloccoCorto);
    this.scriviSlot(slot, 'locale', this.costante(expr.op === 'o', 'booleano', span), span);
    this.termina({ tipo: 'salto', destinazione: fine.nome, span });
    this.vaiA(bloccoDx);
    const dx = this.espressione(expr.dx);
    this.scriviSlot(slot, 'locale', dx, span);
    this.termina({ tipo: 'salto', destinazione: fine.nome, span });
    this.vaiA(fine);
    return this.leggi(slot, 'booleano', span);
  }
  chiamata(expr) {
    const span = expr.span;
    const nome = expr.nome;
    if (expr.costruzione) {
      // campi valutati nell'ordine scritto, operandi in ordine di definizione
      const valutati = this.valutaSequenza(
        expr.argomentiNominati.map((a) => a.valore),
        (v, i) => this.converti(v,
          expr.costruzione.campi.find((c) => c.nome === expr.argomentiNominati[i].nome).tipo, span),
        span);
      const valori = new Map(expr.argomentiNominati.map((a, i) => [a.nome, valutati[i]]));
      const ordinati = expr.costruzione.campi.map((c) => valori.get(c.nome));
      return {
        temp: this.emetti('struttura', {
          nomeTipo: expr.costruzione.nomeTipo,
          campi: expr.costruzione.campi.map((c) => c.nome),
          operandi: ordinati.map((v) => v.temp),
          tipiOperandi: ordinati.map((v) => v.tipo),
          tipo: expr.tipoInferito, span,
        }),
        tipo: expr.tipoInferito,
      };
    }
    if (expr.varianteInfo) {
      const argomenti = this.valutaSequenza(expr.argomenti,
        (v, i) => this.converti(v, expr.varianteInfo.tipi[i], span), span);
      return {
        temp: this.emetti('enumerazione', {
          nomeTipo: expr.varianteInfo.nomeTipo, variante: expr.varianteInfo.variante,
          indiceVariante: expr.varianteInfo.indice,
          operandi: argomenti.map((a) => a.temp),
          tipiOperandi: argomenti.map((a) => a.tipo),
          tipo: expr.tipoInferito, span,
        }),
        tipo: expr.tipoInferito,
      };
    }
    if (INCORPORATE.includes(nome)) {
      const argomenti = this.valutaSequenza(expr.argomenti, null, span);
      const op = { lunghezza: 'lunghezza', aggiungi: 'aggiungi', numero: 'converti_numero',
        testo: 'converti_testo', casuale: 'casuale', arrotonda: 'arrotonda', oppure: 'oppure',
        successo: 'esito_successo', errore: 'esito_errore', chiavi: 'chiavi',
        contiene: 'contiene', rimuovi: 'rimuovi' }[nome]
        || (nome === '_dividi' ? 'dividi_testo' : nome.replace(/^_/, ''));
        // 0.7/0.8: verifica e primitive std (dividi aritmetica già esiste)
      let args = argomenti;
      if (nome === 'aggiungi')
        args = [argomenti[0], this.converti(argomenti[1], dentroLista(expr.tipoInferito), span)];
      if (nome === 'successo')
        args = [this.converti(argomenti[0], dentroEsito(expr.tipoInferito), span)];
      if (nome === 'oppure' && argomenti[0].tipo !== 'niente')
        args = [argomenti[0], this.converti(argomenti[1], expr.tipoInferito, span)];
      if (nome === 'oppure' && argomenti[0].tipo === 'niente')
        args = [this.costante(null, `forse ${expr.tipoInferito}`, span), argomenti[1]];
      return {
        temp: this.emetti(op, {
          operandi: args.map((a) => a.temp), tipiOperandi: args.map((a) => a.tipo),
          tipo: expr.tipoInferito, span,
        }),
        tipo: expr.tipoInferito,
      };
    }
    const firma = this.firme.get(nome);
    const argomenti = this.valutaSequenza(expr.argomenti,
      (v, i) => this.converti(v, firma.parametri[i], span), span);
    return {
      temp: this.emetti('chiamata', {
        nome, operandi: argomenti.map((a) => a.temp), tipiOperandi: argomenti.map((a) => a.tipo),
        tipo: firma.restituisce, span,
      }),
      tipo: firma.restituisce,
    };
  }
  chiudi() {
    if (!this.corrente.terminatore) {
      if (this.principale) this.termina({ tipo: 'fine', span: this.span });
      else if (this.tipoRestituito === 'niente') this.termina({ tipo: 'restituisci', valore: null, span: this.span });
      else {
        // irraggiungibile se il controllo tipi ha garantito la restituzione
        const v = this.predefinito(this.tipoRestituito, this.span);
        this.termina({ tipo: 'restituisci', valore: v.temp, tipoValore: v.tipo, span: this.span });
      }
    }
    // ordine leggibile: visita in ampiezza dai terminatori, irraggiungibili in fondo
    const perNome = new Map(this.blocchi.map((b) => [b.nome, b]));
    const ordinati = []; const visti = new Set(); const coda = [this.blocchi[0]];
    while (coda.length) {
      const b = coda.shift();
      if (!b || visti.has(b.nome)) continue;
      visti.add(b.nome); ordinati.push(b);
      const t = b.terminatore;
      const dest = t.tipo === 'salto' ? [t.destinazione] : t.tipo === 'salto_se' ? [t.vero, t.falso] : [];
      dest.forEach((d) => coda.push(perNome.get(d)));
    }
    for (const b of this.blocchi) if (!visti.has(b.nome)) ordinati.push(b);
    this.blocchi = ordinati;
    return {
      nome: this.nome, parametri: this.parametri, tipoRestituito: this.tipoRestituito,
      locali: [...this.locali.entries()].map(([nome, tipo]) => ({
        nome, tipo, parametro: this.parametri.some((p) => p.nome === nome),
      })),
      blocchi: this.blocchi, principale: !!this.principale, span: this.span,
    };
  }
}

function abbassaProgramma(istruzioni) {
  const definizioni = istruzioni.definizioni ||
    { strutture: new Map(), enumerazioni: new Map() };
  const firme = new Map();
  for (const istr of istruzioni) if (istr.tipo === 'funzione') firme.set(istr.nome, istr.firma);
  const corpoPrincipale = istruzioni.filter((i) => i.tipo !== 'funzione');
  const globali = raccogliSlot(corpoPrincipale);
  const funzioni = [];
  for (const istr of istruzioni) {
    if (istr.tipo !== 'funzione') continue;
    const locali = new Map(istr.parametri.map((p) => [p.nome, p.tipoRisolto]));
    for (const [nome, tipo] of raccogliSlot(istr.corpo)) if (!locali.has(nome)) locali.set(nome, tipo);
    const gen = new GeneratoreFunzione(
      istr.nome,
      istr.parametri.map((p) => ({ nome: p.nome, tipo: p.tipoRisolto })),
      istr.firma.restituisce, locali, globali, firme, false, istr.span, definizioni);
    for (const [nome, tipo] of locali)
      if (!istr.parametri.some((p) => p.nome === nome))
        gen.scriviSlot(nome, 'locale', gen.predefinito(tipo, istr.span), istr.span);
    gen.blocco(istr.corpo);
    funzioni.push(gen.chiudi());
  }
  const genMain = new GeneratoreFunzione('principale', [], 'niente', new Map(), globali, firme, true, null, definizioni);
  for (const [nome, tipo] of globali)
    genMain.scriviSlot(nome, 'globale', genMain.predefinito(tipo, null), null);
  genMain.blocco(corpoPrincipale);
  funzioni.push(genMain.chiudi());
  return {
    funzioni,
    globali: [...globali.entries()].map(([nome, tipo]) => ({ nome, tipo })),
    definizioni: {
      strutture: [...definizioni.strutture.entries()].map(([nome, def]) => ({
        nome, campi: def.campi.map((c) => ({ nome: c.nome, tipo: c.tipo })),
      })),
      enumerazioni: [...definizioni.enumerazioni.entries()].map(([nome, def]) => ({
        nome, varianti: def.varianti.map((v) => ({ nome: v.nome, tipi: v.tipi })),
      })),
    },
  };
}

function generaIR(sorgente, nomeFile, opzioni = {}) {
  const istruzioni = controllaTipi(sorgente, nomeFile, opzioni);
  // systems non passa dall'IR hosted: rifiuto chiaro, mai crash
  const cercaSystems = (v, visti = new Set()) => {
    if (!v || typeof v !== 'object' || visti.has(v)) return null;
    visti.add(v);
    if (v.tipo === 'pericoloso' || v.tipo === 'conversione_puntatore' ||
        v.conversioneBassa || v.tipoArgomento ||
        ['leggi_porta_u8', 'scrivi_porta_u8', 'leggi_porta_u16', 'scrivi_porta_u16', 'leggi_porta_u32', 'scrivi_porta_u32',
  'leggi_volatile', 'scrivi_volatile', 'carica_idt', 'abilita_interrupt',
  'disabilita_interrupt', 'rimappa_pic',
  'smaschera_irq', 'maschera_irq', 'info_multiboot',
  'magic_multiboot', 'inizio_heap', 'fine_heap', 'cambia_contesto',
  'indirizzo_funzione', 'leggi_flag_interrupt', 'in_handler',
  'trampolino_fine', 'frame_interrotto', 'campo_frame', 'cambia_stack_interrotto',
  'leggi_cr0', 'leggi_cr2', 'leggi_cr3', 'leggi_cr4', 'scrivi_cr3',
  'invalida_tlb', 'abilita_nx', 'cpuid_eax', 'cpuid_edx', 'cpuid_ecx', 'inizio_testo',
  'fine_testo', 'inizio_dati', 'fine_dati', 'guardia_stack',
  'chiama_indirizzo', 'imposta_rsp0', 'leggi_rsp0',
  'syscall_utente', 'memoria_utente', 'scrivi_byte_utente',
  'leggi_byte_utente'].includes(v.nome) ||
        (typeof v.tipoInferito === 'string' &&
          /^(u8|u16|u32|u64|i8|i16|i32|i64|usize|isize|puntatore\[)/.test(v.tipoInferito)))
      return v;
    for (const figlio of Object.values(v)) {
      if (Array.isArray(figlio)) {
        for (const e of figlio) { const r = cercaSystems(e, visti); if (r) return r; }
      } else { const r = cercaSystems(figlio, visti); if (r) return r; }
    }
    return null;
  };
  const nodoSystems = cercaSystems(istruzioni);
  if (nodoSystems)
    throw new ErroreDante(
      'questo programma usa Dante Systems (tipi fissi, puntatori, pericoloso o intrinseci): compila con dante costruisci --target x86_64-none, il profilo hosted non lo supporta',
      nodoSystems.span);
  const programma = abbassaProgramma(istruzioni);
  verificaIR(programma);
  return programma;
}

// ---------- Verificatore IR ----------
function tipoValidoIR(t, definizioni) {
  // A1: nessun tipo non concreto in IR (niente sconosciuto, niente ?n)
  if (['numero', 'testo', 'booleano', 'niente'].includes(t)) return true;
  if (typeof t !== 'string') return false;
  if (eForse(t)) return dentroForse(t) !== 'niente' && !eForse(dentroForse(t)) && tipoValidoIR(dentroForse(t), definizioni);
  if (eLista(t)) return dentroLista(t) !== 'niente' && tipoValidoIR(dentroLista(t), definizioni);
  if (eEsito(t)) return dentroEsito(t) !== 'niente' && !eEsito(dentroEsito(t)) && tipoValidoIR(dentroEsito(t), definizioni);
  if (eDizionario(t)) {
    const [chiave, valore] = partiDizionario(t);
    return ['numero', 'testo', 'booleano'].includes(chiave) &&
      valore !== 'niente' && tipoValidoIR(valore, definizioni);
  }
  if (definizioni && (definizioni.strutture.has(t) || definizioni.enumerazioni.has(t))) return true;
  return false;
}
function definizioniIR(programma) {
  const def = programma.definizioni || { strutture: [], enumerazioni: [] };
  return {
    strutture: new Map((def.strutture || []).map((s) => [s.nome, s])),
    enumerazioni: new Map((def.enumerazioni || []).map((e) => [e.nome, e])),
  };
}
// Validazione strutturale (A12): IR costruita/mutata a mano con campi
// mancanti o di tipo sbagliato deve dare ErroreDante italiano, mai un
// TypeError JS. Qui solo la forma e gli invarianti dichiarativi
// (principale unica senza parametri, definizioni senza duplicati,
// niente cicli diretti di tipi); tipi e flusso restano sotto. La forma
// copre anche tutto cio' che il backend C interpola senza escape
// (temporanei, etichette di blocco, riga/colonna degli span) o come
// letterale C (domanda di chiedi, costanti testo, nomi): senza, una IR
// a mano via API generava C invalido o iniettabile. I nomi di
// funzione/slot/tipo sono gia' codificati dal backend (nomeC) o
// confrontati con le definizioni, ma NUL/surrogati solitari li
// renderebbero letterali C invalidi: rifiutati qui.
// testo rappresentabile come letterale C: niente NUL (troncherebbe)
// e niente surrogati solitari (JSON.stringify li emette come \ud800,
// escape universale invalido in C). Usato anche dal backend per nomeFile.
function testoSicuroIR(v) {
  if (typeof v !== 'string' || v.includes('\0')) return false;
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    // C0 senza escape C valido (JSON.stringify emette \u0001, che gcc
    // rifiuta): ammessi solo \b \t \n \f \r
    if (c < 0x20 && ![8, 9, 10, 12, 13].includes(c)) return false;
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = v.charCodeAt(i + 1);
      if (!(d >= 0xdc00 && d <= 0xdfff)) return false;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return false;
  }
  return true;
}
function validaStrutturaIR(programma, errore) {
  const oggetto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const stringa = (v) => typeof v === 'string' && v.length > 0;
  const nomeSicuro = (v) => stringa(v) && testoSicuroIR(v);
  // formati reali generati dal frontend: temporanei %tN, blocchi
  // "ingresso" oppure "<base[.segmento]>.N" (se.vero.3, e.fine.12);
  // per IR a mano anche un identificatore semplice (etichetta C sicura)
  const temporaneo = (v) => typeof v === 'string' && /^%t\d+$/.test(v);
  const nomeBlocco = (v) => typeof v === 'string' &&
    /^([A-Za-z_][A-Za-z0-9_]*|[a-z]+(\.[a-z]+)*\.\d+)$/.test(v);
  const interoNonNegativo = (v) => Number.isInteger(v) && v >= 0 && v <= 2147483647;
  // span (dove presente): riga/colonna e affini interi >= 0, nomeFile
  // testo sicuro o null; finiscono interpolati nel C (posizione, #line)
  const validaSpan = (span, dove) => {
    if (span === undefined || span === null) return;
    if (!oggetto(span)) errore(`struttura malformata: span di ${dove} non è un oggetto`);
    for (const campo of ['riga', 'colonna', 'fineRiga', 'fineColonna', 'inizio', 'fine'])
      if (span[campo] !== undefined && !interoNonNegativo(span[campo]))
        errore(`struttura malformata: span di ${dove} con "${campo}" non intero >= 0`);
    if (span.nomeFile !== undefined && span.nomeFile !== null &&
        !testoSicuroIR(span.nomeFile))
      errore(`struttura malformata: span di ${dove} con "nomeFile" non testuale sicuro`);
  };
  if (!oggetto(programma)) errore('struttura malformata: atteso un oggetto programma');
  if (!Array.isArray(programma.funzioni) || !programma.funzioni.length)
    errore('nessuna funzione');
  if (!Array.isArray(programma.globali))
    errore('struttura malformata: "globali" deve essere una lista (anche vuota)');
  for (const g of programma.globali || [])
    if (!oggetto(g) || !nomeSicuro(g.nome) || !stringa(g.tipo))
      errore('struttura malformata: variabile globale senza nome/tipo testuali');
  const def = programma.definizioni === undefined
    ? { strutture: [], enumerazioni: [] } : programma.definizioni;
  if (!oggetto(def) ||
      (def.strutture !== undefined && !Array.isArray(def.strutture)) ||
      (def.enumerazioni !== undefined && !Array.isArray(def.enumerazioni)))
    errore('struttura malformata: "definizioni" con liste strutture/enumerazioni');
  const nomiTipi = new Set();
  const archi = new Map(); // tipo -> tipi contenuti direttamente (default infinito)
  for (const s of def.strutture || []) {
    if (!oggetto(s) || !nomeSicuro(s.nome) || !Array.isArray(s.campi))
      errore('struttura malformata: definizione di struttura senza nome/campi');
    if (nomiTipi.has(s.nome)) errore(`definizione del tipo "${s.nome}" duplicata`);
    nomiTipi.add(s.nome);
    const campi = new Set();
    for (const c of s.campi) {
      if (!oggetto(c) || !nomeSicuro(c.nome) || !stringa(c.tipo))
        errore(`struttura malformata: campo di "${s.nome}" senza nome/tipo testuali`);
      if (campi.has(c.nome)) errore(`campo "${c.nome}" duplicato nella struttura "${s.nome}"`);
      campi.add(c.nome);
    }
    archi.set(s.nome, s.campi.map((c) => c.tipo));
  }
  for (const e of def.enumerazioni || []) {
    if (!oggetto(e) || !nomeSicuro(e.nome) || !Array.isArray(e.varianti))
      errore('struttura malformata: definizione di enumerazione senza nome/varianti');
    if (nomiTipi.has(e.nome)) errore(`definizione del tipo "${e.nome}" duplicata`);
    nomiTipi.add(e.nome);
    if (!e.varianti.length) errore(`enumerazione "${e.nome}" senza varianti`);
    const varianti = new Set();
    for (const v of e.varianti) {
      if (!oggetto(v) || !nomeSicuro(v.nome) || !Array.isArray(v.tipi) ||
          !v.tipi.every(stringa))
        errore(`struttura malformata: variante di "${e.nome}" senza nome/tipi testuali`);
      if (varianti.has(v.nome)) errore(`variante "${v.nome}" duplicata nella enumerazione "${e.nome}"`);
      varianti.add(v.nome);
    }
    archi.set(e.nome, e.varianti[0].tipi);
  }
  // ciclo diretto struttura/enumerazione: valore predefinito infinito
  const stato = new Map();
  const visita = (nome, percorso) => {
    if (stato.get(nome) === 2) return;
    if (stato.get(nome) === 1)
      errore(`tipo ricorsivo diretto (${[...percorso, nome].join(' contiene ')}): passa da forse/lista/dizionario`);
    stato.set(nome, 1);
    for (const vicino of archi.get(nome) || [])
      if (archi.has(vicino)) visita(vicino, [...percorso, nome]);
    stato.set(nome, 2);
  };
  for (const nome of archi.keys()) visita(nome, []);
  let principali = 0;
  for (const fn of programma.funzioni) {
    if (!oggetto(fn) || !nomeSicuro(fn.nome) || !Array.isArray(fn.parametri) ||
        !stringa(fn.tipoRestituito) || !Array.isArray(fn.locali) ||
        !Array.isArray(fn.blocchi) || !fn.blocchi.length)
      errore('struttura malformata: funzione senza nome/parametri/tipoRestituito/locali/blocchi');
    validaSpan(fn.span, `funzione "${fn.nome}"`);
    const parametri = new Set();
    for (const p of fn.parametri) {
      if (!oggetto(p) || !nomeSicuro(p.nome) || !stringa(p.tipo))
        errore(`struttura malformata: parametro di "${fn.nome}" senza nome/tipo testuali`, fn.span);
      if (parametri.has(p.nome)) errore(`parametro "${p.nome}" duplicato in "${fn.nome}"`, fn.span);
      parametri.add(p.nome);
    }
    for (const l of fn.locali) {
      if (!oggetto(l) || !nomeSicuro(l.nome) || !stringa(l.tipo))
        errore(`struttura malformata: slot locale di "${fn.nome}" senza nome/tipo testuali`, fn.span);
      if (l.parametro !== undefined && typeof l.parametro !== 'boolean')
        errore(`struttura malformata: slot locale "${l.nome}" di "${fn.nome}" con "parametro" non booleano`, fn.span);
      if (l.parametro && !parametri.has(l.nome))
        errore(`struttura malformata: slot locale "${l.nome}" di "${fn.nome}" segnato parametro ma non e' un parametro`, fn.span);
    }
    if (fn.principale) {
      principali++;
      if (fn.nome !== 'principale')
        errore(`funzione principale con nome "${fn.nome}": deve chiamarsi "principale"`, fn.span);
      if (fn.parametri.length)
        errore('la funzione principale non deve avere parametri', fn.span);
      if (fn.tipoRestituito !== 'niente')
        errore(`la funzione principale deve restituire niente, non ${fn.tipoRestituito}`, fn.span);
    } else if (fn.nome === 'principale') {
      errore('funzione "principale" senza il contrassegno principale', fn.span);
    }
    const etichetteC = new Set();
    for (const b of fn.blocchi) {
      if (oggetto(b) && typeof b.nome === 'string') {
        const etichetta = b.nome.replace(/\./g, '_');
        if (etichetteC.has(etichetta))
          errore(`struttura malformata: blocchi di "${fn.nome}" con la stessa etichetta C "${etichetta}"`, fn.span);
        etichetteC.add(etichetta);
      }
      if (!oggetto(b) || !nomeBlocco(b.nome) || !Array.isArray(b.istruzioni))
        errore(`struttura malformata: blocco di "${fn.nome}" senza nome valido (ingresso, base.N o identificatore) o senza istruzioni`, fn.span);
      for (const istr of b.istruzioni) {
        if (!oggetto(istr) || !stringa(istr.op) ||
            !Array.isArray(istr.operandi) || !istr.operandi.every(temporaneo) ||
            !Array.isArray(istr.tipiOperandi) || !istr.tipiOperandi.every(stringa) ||
            (istr.risultato != null && !temporaneo(istr.risultato)) ||
            (istr.tipo != null && !stringa(istr.tipo)))
          errore(`struttura malformata: istruzione del blocco ${b.nome} in "${fn.nome}" senza op/operandi/tipiOperandi validi (temporanei %tN)`, fn.span);
        validaSpan(istr.span, `istruzione ${istr.op} del blocco ${b.nome} in "${fn.nome}"`);
        // campi interpolati nel C come letterali/indici: forma esatta
        if (istr.op === 'chiedi' && istr.domanda !== undefined &&
            !testoSicuroIR(istr.domanda))
          errore(`struttura malformata: "domanda" di chiedi deve essere un testo senza NUL/surrogati solitari (o assente)`, istr.span);
        if (istr.op === 'costante' && typeof istr.valore === 'string' &&
            !testoSicuroIR(istr.valore))
          errore('struttura malformata: costante testo con NUL o surrogati solitari', istr.span);
        for (const campo of ['indiceCampo', 'indiceVariante', 'indiceValore'])
          if (istr[campo] !== undefined && !interoNonNegativo(istr[campo]))
            errore(`struttura malformata: "${campo}" di ${istr.op} non è un intero >= 0`, istr.span);
      }
      const t = b.terminatore;
      if (t != null && (!oggetto(t) || !stringa(t.tipo) ||
          (t.tipo === 'salto' && !nomeBlocco(t.destinazione)) ||
          (t.tipo === 'salto_se' && (!temporaneo(t.condizione) ||
            !nomeBlocco(t.vero) || !nomeBlocco(t.falso))) ||
          (t.tipo === 'restituisci' && t.valore != null && !temporaneo(t.valore))))
        errore(`struttura malformata: terminatore del blocco ${b.nome} in "${fn.nome}"`, fn.span);
      if (t != null) validaSpan(t.span, `terminatore del blocco ${b.nome} in "${fn.nome}"`);
    }
  }
  if (principali > 1) errore('più di una funzione principale');
}
function verificaIR(programma) {
  try {
    return verificaIRInterna(programma);
  } catch (e) {
    if (e instanceof ErroreDante) throw e;
    // rete di sicurezza A12: mai errori JS grezzi all'utente, nemmeno
    // da getter ostili o valori lanciati non-Error in una IR a mano
    throw new ErroreDante('IR non valida: struttura malformata (campi mancanti, di tipo sbagliato o annidamento eccessivo)', null, null, 'dante.ir-non-valida');
  }
}
function verificaIRInterna(programma) {
  const errore = (msg, span) => { throw new ErroreDante(`IR non valida: ${msg}`, span || null, null, 'dante.ir-non-valida'); };
  validaStrutturaIR(programma, errore);
  const firme = new Map();
  for (const fn of programma.funzioni) {
    if (firme.has(fn.nome)) errore(`funzione "${fn.nome}" duplicata`, fn.span);
    firme.set(fn.nome, fn);
  }
  if (![...firme.values()].some((f) => f.principale)) errore('manca la funzione principale');
  const definizioni = definizioniIR(programma);
  for (const [nome, def] of definizioni.strutture)
    def.campi.forEach((c) => {
      if (!tipoValidoIR(c.tipo, definizioni)) errore(`campo ${nome}.${c.nome} di tipo non valido "${c.tipo}"`);
    });
  for (const [nome, def] of definizioni.enumerazioni)
    def.varianti.forEach((v) => v.tipi.forEach((t) => {
      if (!tipoValidoIR(t, definizioni)) errore(`variante ${nome}.${v.nome} con tipo non valido "${t}"`);
    }));
  const globali = new Map();
  for (const g of programma.globali || []) {
    if (globali.has(g.nome)) errore(`variabile globale "${g.nome}" duplicata`);
    if (!tipoValidoIR(g.tipo, definizioni)) errore(`tipo globale non valido "${g.tipo}"`);
    globali.set(g.nome, g.tipo);
  }
  for (const fn of programma.funzioni) verificaFunzione(fn, firme, globali, definizioni, errore);
  return true;
}
function verificaFunzione(fn, firme, globali, definizioni, errore) {
  if (!tipoValidoIR(fn.tipoRestituito, definizioni)) errore(`tipo restituito non valido in "${fn.nome}"`, fn.span);
  const locali = new Map();
  for (const l of fn.locali) {
    if (locali.has(l.nome)) errore(`slot locale "${l.nome}" duplicato in "${fn.nome}"`, fn.span);
    if (!tipoValidoIR(l.tipo, definizioni)) errore(`tipo locale non valido "${l.tipo}"`, fn.span);
    locali.set(l.nome, l.tipo);
  }
  for (const p of fn.parametri) {
    if (!locali.has(p.nome)) errore(`parametro "${p.nome}" senza slot locale in "${fn.nome}"`, fn.span);
    if (locali.get(p.nome) !== p.tipo)
      errore(`parametro "${p.nome}" di tipo ${p.tipo} ma slot locale di tipo ${locali.get(p.nome)} in "${fn.nome}"`, fn.span);
    if (!tipoValidoIR(p.tipo, definizioni)) errore(`tipo parametro non valido "${p.tipo}"`, fn.span);
  }
  if (!fn.blocchi.length || fn.blocchi[0].nome !== 'ingresso')
    errore(`la funzione "${fn.nome}" deve iniziare dal blocco ingresso`, fn.span);
  const nomiBlocchi = new Set();
  for (const b of fn.blocchi) {
    if (nomiBlocchi.has(b.nome)) errore(`blocco "${b.nome}" duplicato in "${fn.nome}"`, fn.span);
    nomiBlocchi.add(b.nome);
    if (!b.terminatore) errore(`blocco "${b.nome}" senza terminatore in "${fn.nome}"`, fn.span);
  }
  const definiti = new Set();
  for (const blocco of fn.blocchi) {
    const tipiTemp = new Map(); // temporanei definiti in questo blocco
    const usa = (temp, span) => {
      if (!tipiTemp.has(temp))
        errore(`temporaneo ${temp} usato nel blocco ${blocco.nome} senza definizione precedente nello stesso blocco`, span);
      return tipiTemp.get(temp);
    };
    for (const istr of blocco.istruzioni) {
      verificaIstruzione(istr, { fn, firme, globali, locali, definizioni, usa, errore });
      if (istr.risultato) {
        if (definiti.has(istr.risultato)) errore(`temporaneo ${istr.risultato} definito due volte`, istr.span);
        definiti.add(istr.risultato);
        tipiTemp.set(istr.risultato, istr.tipo);
      }
    }
    const t = blocco.terminatore;
    if (t.tipo === 'salto') {
      if (!nomiBlocchi.has(t.destinazione)) errore(`salto a blocco inesistente "${t.destinazione}"`, t.span);
      if (blocco.nome === 'ingresso' && t.destinazione === 'ingresso')
        errore('salto dal blocco ingresso a se stesso', t.span);
    } else if (t.tipo === 'salto_se') {
      if (usa(t.condizione, t.span) !== 'booleano') errore('salto_se con condizione non booleana', t.span);
      for (const d of [t.vero, t.falso]) {
        if (!nomiBlocchi.has(d)) errore(`salto_se a blocco inesistente "${d}"`, t.span);
        if (blocco.nome === 'ingresso' && d === 'ingresso')
          errore('salto dal blocco ingresso a se stesso', t.span);
      }
    } else if (t.tipo === 'restituisci') {
      if (fn.principale) errore('restituisci nella funzione principale', t.span);
      if (fn.tipoRestituito === 'niente') {
        if (t.valore) errore(`"${fn.nome}" restituisce niente ma il terminatore ha un valore`, t.span);
      } else {
        if (!t.valore) errore(`"${fn.nome}" deve restituire ${fn.tipoRestituito} ma il terminatore è vuoto`, t.span);
        const tv = usa(t.valore, t.span);
        if (t.tipoValore !== undefined && t.tipoValore !== tv)
          errore(`"${fn.nome}": tipoValore dichiarato ${t.tipoValore} ma il valore è ${tv}`, t.span);
        if (tv !== fn.tipoRestituito)
          errore(`"${fn.nome}" restituisce ${tv} invece di ${fn.tipoRestituito}`, t.span);
      }
    } else if (t.tipo === 'fine') {
      if (!fn.principale) errore(`terminatore fine fuori dalla funzione principale`, t.span);
    } else errore(`terminatore sconosciuto "${t.tipo}"`, t.span);
  }
}
function verificaIstruzione(istr, ctx) {
  const { fn, firme, globali, locali, definizioni, usa, errore } = ctx;
  const tipi = istr.operandi.map((o) => usa(o, istr.span));
  if (tipi.length !== (istr.tipiOperandi || []).length)
    errore(`operazione ${istr.op}: tipiOperandi incoerenti`, istr.span);
  tipi.forEach((t, i) => {
    if (t !== istr.tipiOperandi[i])
      errore(`operazione ${istr.op}: operando ${i + 1} dichiarato ${istr.tipiOperandi[i]} ma definito ${t}`, istr.span);
  });
  const arity = (n) => { if (tipi.length !== n) errore(`operazione ${istr.op}: vuole ${n} operandi, ne ha ${tipi.length}`, istr.span); };
  const risultato = (atteso) => {
    if (!istr.risultato) errore(`operazione ${istr.op} senza risultato`, istr.span);
    if (atteso && istr.tipo !== atteso) errore(`operazione ${istr.op}: tipo risultato ${istr.tipo}, atteso ${atteso}`, istr.span);
    if (!tipoValidoIR(istr.tipo, definizioni)) errore(`operazione ${istr.op}: tipo risultato non valido "${istr.tipo}"`, istr.span);
  };
  switch (istr.op) {
    case 'costante': {
      arity(0); risultato();
      const v = istr.valore, t = istr.tipo;
      const coerente =
        t === 'numero' ? typeof v === 'number'
        : t === 'testo' ? typeof v === 'string'
        : t === 'booleano' ? typeof v === 'boolean'
        : t === 'niente' || eForse(t) ? v === null
        : false;
      if (!coerente) errore(`costante ${JSON.stringify(v)} incoerente col tipo ${t}`, istr.span);
      break;
    }
    case 'leggi_variabile': {
      arity(0);
      const slot = istr.ambito === 'locale' ? locali : istr.ambito === 'globale' ? globali : null;
      if (!slot || !slot.has(istr.nome)) errore(`lettura di slot inesistente "${istr.nome}" (${istr.ambito})`, istr.span);
      risultato(slot.get(istr.nome));
      break;
    }
    case 'scrivi_variabile': {
      arity(1);
      if (istr.risultato) errore('scrivi_variabile non deve avere risultato', istr.span);
      const slot = istr.ambito === 'locale' ? locali : istr.ambito === 'globale' ? globali : null;
      if (!slot || !slot.has(istr.nome)) errore(`scrittura di slot inesistente "${istr.nome}" (${istr.ambito})`, istr.span);
      if (slot.get(istr.nome) !== tipi[0])
        errore(`scrittura di ${tipi[0]} nello slot ${istr.nome} di tipo ${slot.get(istr.nome)}`, istr.span);
      break;
    }
    case 'somma': case 'sottrai': case 'moltiplica': case 'dividi': case 'modulo':
      arity(2); risultato('numero');
      if (tipi.some((t) => t !== 'numero')) errore(`${istr.op} vuole operandi numero`, istr.span);
      break;
    case 'concatena':
      arity(2); risultato('testo');
      if (tipi.some((t) => t !== 'testo' && t !== 'numero')) errore('concatena vuole operandi testo o numero', istr.span);
      break;
    case 'uguale': case 'diverso':
      arity(2); risultato('booleano');
      if (!(tipi[0] === tipi[1] || tipi.includes('niente') ||
            (eForse(tipi[0]) && dentroForse(tipi[0]) === tipi[1]) ||
            (eForse(tipi[1]) && dentroForse(tipi[1]) === tipi[0])))
        errore(`${istr.op} tra tipi incompatibili ${tipi[0]} e ${tipi[1]}`, istr.span);
      break;
    case 'maggiore': case 'minore': case 'maggiore_uguale': case 'minore_uguale':
      arity(2); risultato('booleano');
      if (!((tipi[0] === 'numero' && tipi[1] === 'numero') || (tipi[0] === 'testo' && tipi[1] === 'testo')))
        errore(`${istr.op} vuole due numeri o due testi`, istr.span);
      break;
    case 'nega': arity(1); risultato('numero'); if (tipi[0] !== 'numero') errore('nega vuole numero', istr.span); break;
    case 'non': arity(1); risultato('booleano'); if (tipi[0] !== 'booleano') errore('non vuole booleano', istr.span); break;
    case 'chiamata': {
      const firma = firme.get(istr.nome);
      if (!firma || firma.principale) errore(`chiamata a funzione inesistente "${istr.nome}"`, istr.span);
      arity(firma.parametri.length);
      firma.parametri.forEach((p, i) => {
        if (p.tipo !== tipi[i]) errore(`argomento ${i + 1} di ${istr.nome}: ${tipi[i]} invece di ${p.tipo}`, istr.span);
      });
      risultato(firma.tipoRestituito);
      break;
    }
    case 'lunghezza':
      arity(1); risultato('numero');
      if (!eLista(tipi[0]) && !eDizionario(tipi[0]) && tipi[0] !== 'testo')
        errore('lunghezza vuole lista, testo o dizionario', istr.span);
      break;
    case 'aggiungi':
      arity(2); risultato();
      if (!eLista(tipi[0]) || istr.tipo !== tipi[0]) errore('aggiungi vuole una lista e restituisce la stessa lista', istr.span);
      if (dentroLista(tipi[0]) !== tipi[1])
        errore(`aggiungi di ${tipi[1]} in ${tipi[0]}`, istr.span);
      break;
    case 'converti_numero':
      arity(1); risultato('numero');
      if (tipi[0] !== 'testo' && tipi[0] !== 'numero') errore('converti_numero vuole testo o numero', istr.span);
      break;
    case 'formatta':
      arity(1); risultato('testo');
      break;
    case 'converti_testo':
      arity(1); risultato('testo');
      if (!['numero', 'testo', 'booleano'].includes(tipi[0])) errore('converti_testo vuole numero, testo o booleano', istr.span);
      break;
    case 'casuale': arity(2); risultato('numero'); if (tipi.some((t) => t !== 'numero')) errore('casuale vuole numeri', istr.span); break;
    case 'arrotonda': arity(1); risultato('numero'); if (tipi[0] !== 'numero') errore('arrotonda vuole numero', istr.span); break;
    case 'oppure':
      arity(2); risultato();
      if (!eForse(tipi[0]) || istr.tipo !== dentroForse(tipi[0]) || istr.tipo !== tipi[1])
        errore(`oppure incoerente: ${tipi[0]}, riserva ${tipi[1]}, risultato ${istr.tipo}`, istr.span);
      break;
    case 'chiedi': arity(0); risultato('testo'); break;
    case 'lista':
      risultato();
      if (!eLista(istr.tipo)) errore('lista con tipo risultato non lista', istr.span);
      tipi.forEach((t) => {
        if (t !== dentroLista(istr.tipo))
          errore(`elemento ${t} in ${istr.tipo}`, istr.span);
      });
      break;
    case 'indice':
      arity(2); risultato();
      if (tipi[1] !== 'numero') errore('indice con indice non numero', istr.span);
      if (eLista(tipi[0])) { if (istr.tipo !== dentroLista(tipi[0])) errore(`indice di ${tipi[0]} restituisce ${istr.tipo}`, istr.span); }
      else if (tipi[0] === 'testo') { if (istr.tipo !== 'testo') errore('indice di testo deve restituire testo', istr.span); }
      else errore(`indice su ${tipi[0]}`, istr.span);
      break;
    case 'crea_forse':
      arity(1); risultato();
      if (!eForse(istr.tipo) || dentroForse(istr.tipo) !== tipi[0]) errore(`crea_forse incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'forse_presente':
      arity(1); risultato('booleano');
      if (!eForse(tipi[0]) && tipi[0] !== 'niente') errore('forse_presente vuole un forse', istr.span);
      break;
    case 'forse_valore':
      arity(1); risultato();
      if (!eForse(tipi[0]) || dentroForse(tipi[0]) !== istr.tipo) errore(`forse_valore incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'copia':
      arity(1); risultato();
      // unica conversione residua: esito[T] -> esito[forse T] (stessa
      // rappresentazione); tutto il resto è uguaglianza o crea_forse
      if (!(eEsito(istr.tipo) && eEsito(tipi[0]) && istr.tipo !== tipi[0] &&
            compatibile(istr.tipo, tipi[0])))
        errore(`copia incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'struttura': {
      risultato(istr.nomeTipo);
      const def = definizioni.strutture.get(istr.nomeTipo);
      if (!def) errore(`struttura sconosciuta "${istr.nomeTipo}"`, istr.span);
      // i nomi dei campi devono coincidere con la definizione, in ordine
      const nomiAttesi = def.campi.map((c) => c.nome);
      if (!Array.isArray(istr.campi) ||
          istr.campi.length !== nomiAttesi.length ||
          istr.campi.some((nome, i) => nome !== nomiAttesi[i]))
        errore(`operazione struttura ${istr.nomeTipo}: campi [${Array.isArray(istr.campi) ? istr.campi.join(', ') : '?'}] incoerenti con la definizione (campi: ${nomiAttesi.join(', ') || 'nessuno'})`, istr.span);
      arity(def.campi.length);
      def.campi.forEach((campo, i) => {
        if (campo.tipo !== tipi[i])
          errore(`campo ${istr.nomeTipo}.${campo.nome}: ${tipi[i]} invece di ${campo.tipo}`, istr.span);
      });
      break;
    }
    case 'enumerazione': {
      risultato(istr.nomeTipo);
      const def = definizioni.enumerazioni.get(istr.nomeTipo);
      if (!def) errore(`enumerazione sconosciuta "${istr.nomeTipo}"`, istr.span);
      const variante = def.varianti[istr.indiceVariante];
      if (!variante || variante.nome !== istr.variante)
        errore(`variante ${istr.nomeTipo}.${istr.variante} incoerente`, istr.span);
      arity(variante.tipi.length);
      variante.tipi.forEach((t, i) => {
        if (t !== tipi[i])
          errore(`valore ${i + 1} di ${istr.nomeTipo}.${istr.variante}: ${tipi[i]} invece di ${t}`, istr.span);
      });
      break;
    }
    case 'campo': {
      arity(1); risultato();
      const def = definizioni.strutture.get(tipi[0]);
      if (!def) errore(`campo su tipo non struttura ${tipi[0]}`, istr.span);
      const campo = def.campi[istr.indiceCampo];
      if (!campo || campo.nome !== istr.campo || istr.tipo !== campo.tipo)
        errore(`campo ${tipi[0]}.${istr.campo} incoerente`, istr.span);
      break;
    }
    case 'imposta_campo': {
      arity(2);
      if (istr.risultato) errore('imposta_campo non deve avere risultato', istr.span);
      const def = definizioni.strutture.get(tipi[0]);
      if (!def) errore(`imposta_campo su tipo non struttura ${tipi[0]}`, istr.span);
      const campo = def.campi[istr.indiceCampo];
      if (!campo || campo.nome !== istr.campo || campo.tipo !== tipi[1])
        errore(`imposta_campo ${tipi[0]}.${istr.campo} con ${tipi[1]} incoerente`, istr.span);
      break;
    }
    case 'dizionario': {
      risultato();
      if (!eDizionario(istr.tipo)) errore('dizionario con tipo risultato non dizionario', istr.span);
      if (tipi.length % 2) errore('dizionario con operandi dispari (servono coppie chiave/valore)', istr.span);
      const [chiave, valore] = partiDizionario(istr.tipo);
      for (let i = 0; i < tipi.length; i += 2) {
        if (tipi[i] !== chiave)
          errore(`chiave ${tipi[i]} in ${istr.tipo}`, istr.span);
        if (tipi[i + 1] !== valore)
          errore(`valore ${tipi[i + 1]} in ${istr.tipo}`, istr.span);
      }
      break;
    }
    case 'chiave': case 'chiave_valore': {
      arity(2); risultato();
      if (!eDizionario(tipi[0])) errore(`${istr.op} su ${tipi[0]}, non un dizionario`, istr.span);
      const [chiave, valore] = partiDizionario(tipi[0]);
      if (tipi[1] !== chiave)
        errore(`${istr.op} con chiave ${tipi[1]} invece di ${chiave}`, istr.span);
      // chiave assente e valore niente coincidono: su dizionario[K, forse V]
      // la lettura è forse V, mai "forse forse V" (audit C-01)
      const atteso = istr.op === 'chiave'
        ? (eForse(valore) ? valore : `forse ${valore}`) : valore;
      if (istr.tipo !== atteso) errore(`${istr.op} di ${tipi[0]} restituisce ${istr.tipo}, atteso ${atteso}`, istr.span);
      break;
    }
    case 'imposta_chiave': {
      arity(3);
      if (istr.risultato) errore('imposta_chiave non deve avere risultato', istr.span);
      if (!eDizionario(tipi[0])) errore(`imposta_chiave su ${tipi[0]}`, istr.span);
      const [chiave, valore] = partiDizionario(tipi[0]);
      if (tipi[1] !== chiave)
        errore(`imposta_chiave con chiave ${tipi[1]} invece di ${chiave}`, istr.span);
      if (valore !== tipi[2])
        errore(`imposta_chiave con valore ${tipi[2]} in ${tipi[0]}`, istr.span);
      break;
    }
    case 'imposta_indice': {
      arity(3);
      if (istr.risultato) errore('imposta_indice non deve avere risultato', istr.span);
      if (!eLista(tipi[0]) || tipi[1] !== 'numero' || dentroLista(tipi[0]) !== tipi[2])
        errore(`imposta_indice incoerente: ${tipi.join(', ')}`, istr.span);
      break;
    }
    case 'esito_successo':
      arity(1); risultato();
      if (!eEsito(istr.tipo) || dentroEsito(istr.tipo) !== tipi[0])
        errore(`esito_successo incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'esito_errore':
      arity(1); risultato();
      if (tipi[0] !== 'testo' || !eEsito(istr.tipo))
        errore(`esito_errore incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'esito_riuscito':
      arity(1); risultato('booleano');
      if (!eEsito(tipi[0])) errore(`esito_riuscito su ${tipi[0]}`, istr.span);
      break;
    case 'esito_valore':
      arity(1); risultato();
      if (!eEsito(tipi[0]) || dentroEsito(tipi[0]) !== istr.tipo)
        errore(`esito_valore incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'esito_messaggio':
      arity(1); risultato('testo');
      if (!eEsito(tipi[0])) errore(`esito_messaggio su ${tipi[0]}`, istr.span);
      break;
    case 'prova':
      arity(1); risultato();
      if (!eEsito(tipi[0]) || dentroEsito(tipi[0]) !== istr.tipo)
        errore(`prova incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      if (!eEsito(istr.tipoRestituito) || istr.tipoRestituito !== fn.tipoRestituito)
        errore('prova fuori da una funzione che restituisce esito[...]', istr.span);
      break;
    case 'variante_uguale': {
      arity(1); risultato('booleano');
      const def = definizioni.enumerazioni.get(tipi[0]);
      if (!def || !def.varianti[istr.indiceVariante])
        errore(`variante_uguale incoerente su ${tipi[0]}`, istr.span);
      break;
    }
    case 'variante_valore': {
      arity(1); risultato();
      const def = definizioni.enumerazioni.get(tipi[0]);
      // indiceVariante obbligatorio (A12): senza, un indice di un'altra
      // variante con lo stesso tipo passava in silenzio. La guardia
      // (variante_uguale che domina) resta garantita dal frontend:
      // vedi docs/ARCHITETTURA_COMPILATORE.md, sezione IR.
      const variante = def && def.varianti[istr.indiceVariante];
      if (!variante || variante.tipi[istr.indiceValore] !== istr.tipo)
        errore(`variante_valore incoerente su ${tipi[0]}: variante ${variante ? variante.nome : '?'} valore ${istr.indiceValore} non è ${istr.tipo}`, istr.span);
      break;
    }
    case 'chiavi':
      arity(1); risultato();
      if (!eDizionario(tipi[0]) || istr.tipo !== `lista[${partiDizionario(tipi[0])[0]}]`)
        errore(`chiavi incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'caratteri':
      arity(1); risultato('lista[testo]');
      if (tipi[0] !== 'testo')
        errore(`caratteri incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'contiene': case 'rimuovi': {
      arity(2); risultato('booleano');
      if (!eDizionario(tipi[0])) errore(`${istr.op} su ${tipi[0]}`, istr.span);
      const chiave = partiDizionario(tipi[0])[0];
      if (tipi[1] !== chiave)
        errore(`${istr.op} con chiave ${tipi[1]} invece di ${chiave}`, istr.span);
      break;
    }
    case 'inverti': case 'ordina':
      arity(1); risultato();
      if (!eLista(tipi[0]) || istr.tipo !== tipi[0])
        errore(`${istr.op} incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      if (istr.op === 'ordina' && !['numero', 'testo'].includes(dentroLista(tipi[0])))
        errore(`ordina su ${tipi[0]}`, istr.span);
      break;
    case 'primo': case 'ultimo': {
      arity(1); risultato();
      // lista vuota e elemento niente coincidono (come C-01 per i dizionari)
      const elemento = eLista(tipi[0]) ? dentroLista(tipi[0]) : null;
      const atteso = elemento && (eForse(elemento) ? elemento : `forse ${elemento}`);
      if (!eLista(tipi[0]) || istr.tipo !== atteso)
        errore(`${istr.op} incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    }
    default: {
      // 0.7/0.8: verifica e primitive della libreria standard, firme in tipi.js
      const firmaP = PRIMITIVE[istr.op] || PRIMITIVE['_' + istr.op] ||
        (istr.op === 'dividi_testo' ? PRIMITIVE._dividi : null);
      if (!firmaP) errore(`operazione IR sconosciuta "${istr.op}"`, istr.span);
      arity(firmaP.argomenti.length);
      risultato(firmaP.restituisce);
      firmaP.argomenti.forEach((atteso, i) => {
        if (atteso !== tipi[i])
          errore(`${istr.op}: argomento ${i + 1} ${tipi[i]} invece di ${atteso}`, istr.span);
      });
      break;
    }
    case 'stampa':
      if (istr.risultato) errore('stampa non deve avere risultato', istr.span);
      if (!tipi.length) errore('stampa senza valori', istr.span);
      break;
  }
}

// ---------- Stampante IR ----------
function formattaCostante(valore, tipo) {
  if (valore === null) return 'niente';
  if (typeof valore === 'string') return JSON.stringify(valore);
  if (typeof valore === 'boolean') return valore ? 'vero' : 'falso';
  if (Array.isArray(valore)) return '[]';
  return String(valore);
}
function stampaIR(programma) {
  const righe = [];
  const def = programma.definizioni || { strutture: [], enumerazioni: [] };
  for (const s of def.strutture || [])
    righe.push(`struttura ${s.nome} { ${s.campi.map((c) => `${c.nome}: ${c.tipo}`).join(', ')} }`);
  for (const e of def.enumerazioni || [])
    righe.push(`enumerazione ${e.nome} { ${e.varianti.map((v) =>
      v.nome + (v.tipi.length ? `(${v.tipi.join(', ')})` : '')).join(', ')} }`);
  for (const g of programma.globali) righe.push(`globale ${g.nome}: ${g.tipo}`);
  if (programma.globali.length) righe.push('');
  for (const fn of programma.funzioni) {
    const params = fn.parametri.map((p) => `${p.nome}: ${p.tipo}`).join(', ');
    righe.push(`funzione ${fn.nome}(${params}) -> ${fn.tipoRestituito} {`);
    const locali = fn.locali.filter((l) => !l.parametro);
    if (locali.length) righe.push(`  locali: ${locali.map((l) => `${l.nome}: ${l.tipo}`).join(', ')}`);
    for (const blocco of fn.blocchi) {
      righe.push(`${blocco.nome}:`);
      for (const istr of blocco.istruzioni) {
        let dettaglio = '';
        if (istr.op === 'costante') dettaglio = ' ' + formattaCostante(istr.valore, istr.tipo);
        else if (istr.op === 'leggi_variabile' || istr.op === 'scrivi_variabile')
          dettaglio = ` ${istr.ambito} ${istr.nome}`;
        else if (istr.op === 'chiamata') dettaglio = ' ' + istr.nome;
        else if (istr.op === 'chiedi') dettaglio = ' ' + JSON.stringify(istr.domanda);
        else if (istr.op === 'struttura') dettaglio = ' ' + istr.nomeTipo;
        else if (istr.op === 'enumerazione') dettaglio = ` ${istr.nomeTipo}.${istr.variante}`;
        else if (istr.op === 'campo' || istr.op === 'imposta_campo') dettaglio = ' .' + istr.campo;
        const operandi = istr.operandi.length ? ' ' + istr.operandi.join(', ') : '';
        const tipo = istr.tipo ? ` : ${istr.tipo}` : '';
        righe.push(istr.risultato
          ? `  ${istr.risultato} = ${istr.op}${dettaglio}${operandi}${tipo}`
          : `  ${istr.op}${dettaglio}${operandi}${tipo}`);
      }
      const t = blocco.terminatore;
      if (t.tipo === 'salto') righe.push(`  salto ${t.destinazione}`);
      else if (t.tipo === 'salto_se') righe.push(`  salto_se ${t.condizione}, ${t.vero}, ${t.falso}`);
      else if (t.tipo === 'restituisci') righe.push(`  restituisci${t.valore ? ' ' + t.valore : ''}`);
      else righe.push('  fine');
    }
    righe.push('}', '');
  }
  return righe.join('\n').trimEnd() + '\n';
}

module.exports = { generaIR, abbassaProgramma, verificaIR, stampaIR, testoSicuroIR };

});
__danteDefinisci("src/backend-c.js", function (module, exports, require) {
'use strict';
// Backend C (0.4/0.5/0.6): traduce la IR verificata in C11 + runtime Dante.
// Memoria (0.5, docs/MEMORIA.md): conteggio dei riferimenti automatico.
// Ogni DanteValore temporaneo/slot possiede un riferimento: chi copia
// ritiene (dante_ritieni), chi sovrascrive o esce di scope rilascia
// (dante_rilascia). Allocazione/riallocazione/rilascio sono centralizzati
// in dante_alloc/dante_rialloca/dante_libera. ABI: docs/ABI.md.
const { generaIR, verificaIR, testoSicuroIR } = require('./ir.js');
const { ErroreDante } = require('./errori.js');

const RUNTIME_C = String.raw`
#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <sys/stat.h>
#ifndef _WIN32
#include <dirent.h>
#include <unistd.h>
#else
/* Windows: API wide (UTF-16) convertite in UTF-8, niente codepage ANSI
   per nomi file/argomenti/ambiente/cartella corrente. NOMINMAX evita
   le macro min/max; le forme *W esplicite evitano le macro CreateFile
   e simili. MSVC non e' supportato: gcc/clang MinGW. */
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shellapi.h> /* CommandLineToArgvW (shell32, linkata da MinGW) */
#include <direct.h>
#include <wchar.h>
#include <io.h> /* _setmode: stdout/stderr binari, niente CRLF */
#include <fcntl.h> /* _O_BINARY */
#endif
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <time.h>
#include <ctype.h>
#include <stdint.h>
#include <errno.h>
#if defined(__GNUC__) || defined(__clang__)
#define DANTE_RUNTIME static __attribute__((unused))
#define DANTE_MAI_USATA __attribute__((unused))
#else
#define DANTE_RUNTIME static
#define DANTE_MAI_USATA
#endif

typedef struct DanteValore DanteValore;
typedef struct DanteOggetto DanteOggetto;
struct DanteValore {
    int tipo;
    union {
        double numero;
        int booleano;
        DanteOggetto* oggetto; /* tipi heap: testo, lista, forse, dizionario,
                                  struttura, enumerazione, esito */
    } v;
};
struct DanteOggetto {
    long riferimenti;
    int tipo;
    union {
        char* testo; /* UTF-8, NUL-terminato, immutabile */
        struct { DanteValore* elementi; size_t lunghezza; size_t capacita; } lista;
        struct { DanteValore* chiavi; DanteValore* valori;
                 size_t lunghezza; size_t capacita;
                 /* indice hash chiave -> posizione+1 (0 = vuoto), tabella
                    aperta potenza di 2; NULL finche' il dizionario e'
                    piccolo (ricerca lineare). chiavi/valori restano la
                    fonte dell'ordine di inserimento (B8). */
                 size_t* indici; size_t capacita_indici;
                 uint64_t seme_indici; } dizionario;
        struct { const char* nome; const char** nomi_campi;
                 DanteValore* campi; size_t numero_campi; } struttura;
        struct { const char* nome_tipo; const char* nome_variante; int indice;
                 DanteValore* valori; size_t numero_valori; } enumerazione;
        struct { DanteValore dentro; int riuscito; } contenitore; /* forse/esito */
    } v;
};
enum { DANTE_NIENTE = 0, DANTE_NUMERO, DANTE_TESTO, DANTE_BOOLEANO, DANTE_LISTA,
       DANTE_FORSE, DANTE_DIZIONARIO, DANTE_STRUTTURA, DANTE_ENUMERAZIONE, DANTE_ESITO };

DANTE_RUNTIME int dante_profondita = 0;
/* Argomenti del processo (std/processo.dante): main li registra sempre,
   anche se il programma non importa il modulo (ABI in docs/ABI.md). */
DANTE_RUNTIME int dante_argc = 0;
DANTE_RUNTIME char** dante_argv = NULL;
DANTE_RUNTIME long dante_allocazioni_vive = 0;
DANTE_RUNTIME long dante_limite_allocazioni = -2; /* -2 da leggere, -1 nessuno */

#ifndef DANTE_VERIFICA_MEMORIA
/* Registro dei blocchi vivi: solo per liberare tutto in caso di errore
   fatale (uscita pulita). Con DANTE_VERIFICA_MEMORIA (test sanitizer) il
   registro è spento, così LeakSanitizer vede i leak veri del conteggio. */
typedef struct DanteBlocco {
    struct DanteBlocco* precedente;
    struct DanteBlocco* successivo;
    union { long double allineamento; void* puntatore; } u;
} DanteBlocco;
DANTE_RUNTIME DanteBlocco* dante_blocchi = NULL;
DANTE_RUNTIME void dante_pulisci_tutto(void) {
    while (dante_blocchi) {
        DanteBlocco* b = dante_blocchi;
        dante_blocchi = b->successivo;
        free(b);
    }
    dante_allocazioni_vive = 0;
}
#else
DANTE_RUNTIME void dante_pulisci_tutto(void) { }
#endif
DANTE_RUNTIME void dante_uscita_errore(void) {
    fflush(stdout); /* l'output già prodotto precede l'errore anche su pipe */
    dante_pulisci_tutto();
    exit(1);
}
DANTE_RUNTIME void dante_memoria_esaurita(void) {
    fflush(stdout);
    fprintf(stderr, "Errore: memoria esaurita\n");
    dante_uscita_errore();
}
/* Gancio di test: DANTE_LIMITE_ALLOCAZIONI=N fa fallire l'allocazione N+1,
   per verificare il percorso di memoria esaurita (docs/MEMORIA.md). */
DANTE_RUNTIME int dante_puo_allocare(void) {
    if (dante_limite_allocazioni == -2) {
        const char* env = getenv("DANTE_LIMITE_ALLOCAZIONI");
        dante_limite_allocazioni = env ? atol(env) : -1;
    }
    if (dante_limite_allocazioni < 0) return 1;
    if (dante_limite_allocazioni == 0) return 0;
    dante_limite_allocazioni--;
    return 1;
}
DANTE_RUNTIME void* dante_alloc(size_t n) {
    if (n == 0) n = 1;
    if (!dante_puo_allocare()) dante_memoria_esaurita();
#ifdef DANTE_VERIFICA_MEMORIA
    void* p = malloc(n);
    if (!p) dante_memoria_esaurita();
#else
    DanteBlocco* b = (DanteBlocco*)malloc(sizeof(DanteBlocco) + n);
    if (!b) dante_memoria_esaurita();
    b->precedente = NULL;
    b->successivo = dante_blocchi;
    if (dante_blocchi) dante_blocchi->precedente = b;
    dante_blocchi = b;
    void* p = (void*)(b + 1);
#endif
    dante_allocazioni_vive++;
    return p;
}
DANTE_RUNTIME void* dante_alloc_array(size_t quanti, size_t dimensione) {
    if (dimensione && quanti > SIZE_MAX / dimensione) dante_memoria_esaurita();
    return dante_alloc(quanti * dimensione);
}
DANTE_RUNTIME void* dante_rialloca(void* p, size_t n) {
    if (!p) return dante_alloc(n);
    if (n == 0) n = 1;
    if (!dante_puo_allocare()) dante_memoria_esaurita();
#ifdef DANTE_VERIFICA_MEMORIA
    void* nuovo = realloc(p, n);
    if (!nuovo) dante_memoria_esaurita();
    return nuovo;
#else
    DanteBlocco* b = ((DanteBlocco*)p) - 1;
    DanteBlocco* nuovo = (DanteBlocco*)realloc(b, sizeof(DanteBlocco) + n);
    if (!nuovo) dante_memoria_esaurita();
    if (nuovo->precedente) nuovo->precedente->successivo = nuovo;
    else dante_blocchi = nuovo;
    if (nuovo->successivo) nuovo->successivo->precedente = nuovo;
    return (void*)(nuovo + 1);
#endif
}
DANTE_RUNTIME void* dante_rialloca_array(void* p, size_t quanti, size_t dimensione) {
    if (dimensione && quanti > SIZE_MAX / dimensione) dante_memoria_esaurita();
    return dante_rialloca(p, quanti * dimensione);
}
DANTE_RUNTIME void dante_libera(void* p) {
    if (!p) return;
    dante_allocazioni_vive--;
#ifdef DANTE_VERIFICA_MEMORIA
    free(p);
#else
    DanteBlocco* b = ((DanteBlocco*)p) - 1;
    if (b->precedente) b->precedente->successivo = b->successivo;
    else dante_blocchi = b->successivo;
    if (b->successivo) b->successivo->precedente = b->precedente;
    free(b);
#endif
}
/* Prefisso degli errori runtime: con nome file "file:riga:colonna: "
   (come l'interprete via CLI, anche per moduli e libreria standard),
   senza nome file "Riga r, colonna c: ". */
DANTE_RUNTIME void dante_prefisso_errore(const char* file, int riga, int colonna) {
    fflush(stdout);
    if (file && file[0]) fprintf(stderr, "Errore: %s:%d:%d: ", file, riga, colonna);
    else fprintf(stderr, "Errore: Riga %d, colonna %d: ", riga, colonna);
}
DANTE_RUNTIME void dante_errore(const char* file, int riga, int colonna, const char* messaggio) {
    dante_prefisso_errore(file, riga, colonna);
    fprintf(stderr, "%s\n", messaggio);
    dante_uscita_errore();
}

/* --- conteggio dei riferimenti --- */
#if defined(__GNUC__) || defined(__clang__)
#define DANTE_NOINLINE __attribute__((noinline))
#else
#define DANTE_NOINLINE
#endif
DANTE_RUNTIME DANTE_NOINLINE int dante_e_heap(DanteValore x) {
    /* heap: testo e da lista in poi (booleano ha tag tra testo e lista) */
    return (x.tipo == DANTE_TESTO || x.tipo >= DANTE_LISTA) && x.v.oggetto != NULL;
}
DANTE_RUNTIME DANTE_NOINLINE DanteValore dante_ritieni(DanteValore x) {
    if (dante_e_heap(x)) x.v.oggetto->riferimenti++;
    return x;
}
/* Rilascio iterativo con worklist esplicita (audit B2): la versione
   ricorsiva esauriva lo stack C su catene profonde (~200.000 nodi,
   SIGSEGV con stdout perso). La pila vive in un buffer locale e cresce
   su heap solo con molti oggetti pendenti (fratelli larghi); i cicli
   non raggiungono mai zero riferimenti e restano non raccolti, come
   dichiarato in docs/MEMORIA.md. */
typedef struct {
    DanteOggetto** elementi;
    DanteOggetto* locali[256];
    size_t quanti;
    size_t capacita;
} DantePilaRilascio;
DANTE_RUNTIME void dante_pila_rilascio_spingi(DantePilaRilascio* pila,
                                              DanteOggetto* o) {
    if (pila->quanti == pila->capacita) {
        size_t nuova = pila->capacita * 2;
        DanteOggetto** cresciuta = (DanteOggetto**)dante_alloc_array(
            nuova, sizeof(DanteOggetto*));
        memcpy(cresciuta, pila->elementi, pila->quanti * sizeof(DanteOggetto*));
        if (pila->elementi != pila->locali) dante_libera(pila->elementi);
        pila->elementi = cresciuta;
        pila->capacita = nuova;
    }
    pila->elementi[pila->quanti++] = o;
}
/* rilascia il riferimento posseduto dal contenitore sul figlio: se era
   l'ultimo, il figlio va in worklist per la distruzione */
DANTE_RUNTIME void dante_rilascia_figlio(DantePilaRilascio* pila, DanteValore figlio) {
    if (dante_e_heap(figlio) && --figlio.v.oggetto->riferimenti == 0)
        dante_pila_rilascio_spingi(pila, figlio.v.oggetto);
}
DANTE_RUNTIME DANTE_NOINLINE void dante_rilascia(DanteValore x) {
    if (!dante_e_heap(x)) return;
    if (--x.v.oggetto->riferimenti > 0) return;
    DantePilaRilascio pila;
    pila.elementi = pila.locali;
    pila.quanti = 0;
    pila.capacita = sizeof(pila.locali) / sizeof(pila.locali[0]);
    dante_pila_rilascio_spingi(&pila, x.v.oggetto);
    while (pila.quanti) {
        DanteOggetto* o = pila.elementi[--pila.quanti];
        switch (o->tipo) {
            case DANTE_TESTO: dante_libera(o->v.testo); break;
            case DANTE_LISTA:
                for (size_t i = 0; i < o->v.lista.lunghezza; i++)
                    dante_rilascia_figlio(&pila, o->v.lista.elementi[i]);
                dante_libera(o->v.lista.elementi);
                break;
            case DANTE_DIZIONARIO:
                for (size_t i = 0; i < o->v.dizionario.lunghezza; i++) {
                    dante_rilascia_figlio(&pila, o->v.dizionario.chiavi[i]);
                    dante_rilascia_figlio(&pila, o->v.dizionario.valori[i]);
                }
                dante_libera(o->v.dizionario.chiavi);
                dante_libera(o->v.dizionario.valori);
                dante_libera(o->v.dizionario.indici);
                break;
            case DANTE_STRUTTURA:
                for (size_t i = 0; i < o->v.struttura.numero_campi; i++)
                    dante_rilascia_figlio(&pila, o->v.struttura.campi[i]);
                dante_libera(o->v.struttura.campi);
                break;
            case DANTE_ENUMERAZIONE:
                for (size_t i = 0; i < o->v.enumerazione.numero_valori; i++)
                    dante_rilascia_figlio(&pila, o->v.enumerazione.valori[i]);
                dante_libera(o->v.enumerazione.valori);
                break;
            case DANTE_FORSE: case DANTE_ESITO:
                dante_rilascia_figlio(&pila, o->v.contenitore.dentro);
                break;
            default: break;
        }
        dante_libera(o);
    }
    if (pila.elementi != pila.locali) dante_libera(pila.elementi);
}
/* assegnazione a slot: ritiene il nuovo, rilascia il vecchio */
DANTE_RUNTIME void dante_assegna_slot(DanteValore* slot, DanteValore valore) {
    dante_ritieni(valore);
    dante_rilascia(*slot);
    *slot = valore;
}
DANTE_RUNTIME DanteOggetto* dante_nuovo_oggetto(int tipo) {
    DanteOggetto* o = (DanteOggetto*)dante_alloc(sizeof(DanteOggetto));
    o->riferimenti = 1;
    o->tipo = tipo;
    memset(&o->v, 0, sizeof(o->v));
    return o;
}
DANTE_RUNTIME DanteValore dante_valore_heap(int tipo, DanteOggetto* o) {
    DanteValore r; r.tipo = tipo; r.v.oggetto = o; return r;
}
DANTE_RUNTIME DanteValore dante_niente(void) { DanteValore r; r.tipo = DANTE_NIENTE; r.v.numero = 0; return r; }
DANTE_RUNTIME DanteValore dante_numero(double n) { DanteValore r; r.tipo = DANTE_NUMERO; r.v.numero = n; return r; }
DANTE_RUNTIME DanteValore dante_booleano(int b) { DanteValore r; r.tipo = DANTE_BOOLEANO; r.v.booleano = b ? 1 : 0; return r; }
DANTE_RUNTIME DanteValore dante_testo_prendi(char* buffer) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_TESTO);
    o->v.testo = buffer;
    return dante_valore_heap(DANTE_TESTO, o);
}
DANTE_RUNTIME DanteValore dante_testo_copia(const char* s) {
    char* buffer = (char*)dante_alloc(strlen(s) + 1);
    strcpy(buffer, s);
    return dante_testo_prendi(buffer);
}
/* Confine di input (C-09): il testo Dante è UTF-8 valido senza NUL.
   Byte da file/stdin (e, in futuro, argomenti) si decodificano come
   TextDecoder non fatale dell'interprete (regole WHATWG): ogni sequenza
   UTF-8 invalida o troncata diventa U+FFFD — un solo U+FFFD per la
   parte valida massima di una sequenza troncata — e anche il byte NUL
   diventa U+FFFD invece di troncare il testo. Le stringhe interne già
   valide (letterali, risultati di operazioni) non passano di qui.
   Con out NULL conta solo la lunghezza risultante. */
DANTE_RUNTIME size_t dante_sanitizza_utf8(const unsigned char* s, size_t n,
                                          char* out) {
    size_t i = 0, lunghezza = 0;
    while (i < n) {
        unsigned char b = s[i];
        if (b > 0 && b < 0x80) {
            if (out) out[lunghezza] = (char)b;
            lunghezza++; i++;
            continue;
        }
        int extra; /* byte di continuazione attesi */
        unsigned char minimo, massimo; /* intervallo del primo */
        if (b >= 0xc2 && b <= 0xdf) { extra = 1; minimo = 0x80; massimo = 0xbf; }
        else if (b == 0xe0) { extra = 2; minimo = 0xa0; massimo = 0xbf; }
        else if (b >= 0xe1 && b <= 0xec) { extra = 2; minimo = 0x80; massimo = 0xbf; }
        else if (b == 0xed) { extra = 2; minimo = 0x80; massimo = 0x9f; }
        else if (b == 0xee || b == 0xef) { extra = 2; minimo = 0x80; massimo = 0xbf; }
        else if (b == 0xf0) { extra = 3; minimo = 0x90; massimo = 0xbf; }
        else if (b >= 0xf1 && b <= 0xf3) { extra = 3; minimo = 0x80; massimo = 0xbf; }
        else if (b == 0xf4) { extra = 3; minimo = 0x80; massimo = 0x8f; }
        else extra = 0; /* NUL, continuazione sola, 0xc0/0xc1, 0xf5..0xff */
        int valida = extra > 0;
        int consumati = 1;
        for (int k = 1; valida && k <= extra; k++) {
            if (i + (size_t)k >= n) { consumati = (int)(n - i); valida = 0; break; }
            unsigned char c = s[i + k];
            unsigned char lo = k == 1 ? minimo : 0x80;
            unsigned char hi = k == 1 ? massimo : 0xbf;
            if (c < lo || c > hi) { consumati = k; valida = 0; break; }
            consumati = k + 1;
        }
        if (valida) {
            if (out) memcpy(out + lunghezza, s + i, (size_t)extra + 1);
            lunghezza += (size_t)extra + 1;
            i += (size_t)extra + 1;
        } else {
            if (out) memcpy(out + lunghezza, "\xef\xbf\xbd", 3);
            lunghezza += 3;
            i += (size_t)consumati;
        }
    }
    return lunghezza;
}
DANTE_RUNTIME char* dante_testo_sanitizzato(const unsigned char* s, size_t n) {
    size_t lunghezza = dante_sanitizza_utf8(s, n, NULL);
    char* r = (char*)dante_alloc(lunghezza + 1);
    dante_sanitizza_utf8(s, n, r);
    r[lunghezza] = '\0';
    return r;
}
DANTE_RUNTIME DanteValore dante_forse(DanteValore dentro) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_FORSE);
    o->v.contenitore.dentro = dante_ritieni(dentro);
    o->v.contenitore.riuscito = 1;
    return dante_valore_heap(DANTE_FORSE, o);
}
DANTE_RUNTIME DanteValore dante_forse_assente(void) {
    return dante_valore_heap(DANTE_FORSE, NULL);
}
/* prende possesso di x: lo avvolge in un forse se non lo è già */
DANTE_RUNTIME DanteValore dante_como_forse(DanteValore x) {
    if (x.tipo == DANTE_FORSE) return x;
    if (x.tipo == DANTE_NIENTE) return dante_forse_assente();
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_FORSE);
    o->v.contenitore.dentro = x;
    o->v.contenitore.riuscito = 1;
    return dante_valore_heap(DANTE_FORSE, o);
}
DANTE_RUNTIME DanteValore dante_forse_valore(DanteValore x, const char* file, int riga, int colonna) {
    if (x.tipo == DANTE_FORSE) {
        if (!x.v.oggetto)
            dante_errore(file, riga, colonna, "questo valore è niente: controllalo prima con \"se x != niente { ... }\"");
        return dante_ritieni(x.v.oggetto->v.contenitore.dentro);
    }
    return dante_ritieni(x);
}
DANTE_RUNTIME DanteValore dante_oppure(DanteValore x, DanteValore riserva) {
    if (x.tipo == DANTE_FORSE)
        return x.v.oggetto ? dante_ritieni(x.v.oggetto->v.contenitore.dentro)
                           : dante_ritieni(riserva);
    return dante_ritieni(x);
}
DANTE_RUNTIME DanteValore dante_esito_successo(DanteValore valore) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_ESITO);
    o->v.contenitore.dentro = dante_ritieni(valore);
    o->v.contenitore.riuscito = 1;
    return dante_valore_heap(DANTE_ESITO, o);
}
DANTE_RUNTIME DanteValore dante_esito_errore(DanteValore messaggio) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_ESITO);
    o->v.contenitore.dentro = dante_ritieni(messaggio);
    o->v.contenitore.riuscito = 0;
    return dante_valore_heap(DANTE_ESITO, o);
}
DANTE_RUNTIME DanteValore dante_esito_valore(DanteValore x, int avvolgi_forse) {
    DanteValore dentro = dante_ritieni(x.v.oggetto->v.contenitore.dentro);
    return avvolgi_forse ? dante_como_forse(dentro) : dentro;
}
DANTE_RUNTIME DanteValore dante_esito_messaggio(DanteValore x) {
    return dante_ritieni(x.v.oggetto->v.contenitore.dentro);
}

/* --- liste --- */
DANTE_RUNTIME DanteValore dante_lista_vuota(void) {
    return dante_valore_heap(DANTE_LISTA, dante_nuovo_oggetto(DANTE_LISTA));
}
DANTE_RUNTIME void dante_lista_aggiungi_interno(DanteOggetto* o, DanteValore elemento) {
    if (o->v.lista.lunghezza == o->v.lista.capacita) {
        size_t nuova = o->v.lista.capacita ? o->v.lista.capacita * 2 : 8;
        if (nuova < o->v.lista.capacita) dante_memoria_esaurita();
        o->v.lista.elementi = (DanteValore*)dante_rialloca_array(
            o->v.lista.elementi, nuova, sizeof(DanteValore));
        o->v.lista.capacita = nuova;
    }
    o->v.lista.elementi[o->v.lista.lunghezza++] = dante_ritieni(elemento);
}
DANTE_RUNTIME DanteValore dante_aggiungi(DanteValore lista, DanteValore elemento) {
    dante_lista_aggiungi_interno(lista.v.oggetto, elemento);
    return dante_ritieni(lista);
}
DANTE_RUNTIME void dante_controlla_indice(double i, double lunghezza, const char* file, int riga, int colonna);
DANTE_RUNTIME void dante_imposta_indice(DanteValore lista, DanteValore indice,
                                         DanteValore valore, const char* file,
                                         int riga, int colonna) {
    DanteOggetto* o = lista.v.oggetto;
    dante_controlla_indice(indice.v.numero, (double)o->v.lista.lunghezza, file, riga, colonna);
    size_t i = (size_t)indice.v.numero;
    dante_ritieni(valore);
    dante_rilascia(o->v.lista.elementi[i]);
    o->v.lista.elementi[i] = valore;
}

/* formato numero identico all'interprete (stile JS: cifra più corta che
   riletta dà lo stesso double; notazione decimale tra 1e-6 e 1e21).
   Il buffer restituito va liberato con dante_libera. */
DANTE_RUNTIME char* dante_formatta_numero(double n) {
    char* r = (char*)dante_alloc(64);
    if (isnan(n)) { strcpy(r, "NaN"); return r; }
    if (isinf(n)) { strcpy(r, n > 0 ? "Infinity" : "-Infinity"); return r; }
    if (n == 0) { strcpy(r, "0"); return r; }
    char buf[64]; int prec = 17;
    for (int p = 1; p <= 17; p++) {
        snprintf(buf, sizeof(buf), "%.*e", p - 1, n);
        if (strtod(buf, NULL) == n) { prec = p; break; }
    }
    snprintf(buf, sizeof(buf), "%.*e", prec - 1, n);
    int negativo = buf[0] == '-';
    const char* s = buf + (negativo ? 1 : 0);
    char cifre[24]; int k = 0;
    for (const char* p = s; *p && *p != 'e'; p++) if (*p != '.') cifre[k++] = *p;
    while (k > 1 && cifre[k - 1] == '0') k--;
    cifre[k] = '\0';
    int esponente = atoi(strchr(s, 'e') + 1);
    int punto = esponente + 1; /* valore = cifre * 10^(punto-k) */
    char* o = r;
    if (negativo) *o++ = '-';
    if (k <= punto && punto <= 21) {
        memcpy(o, cifre, k); o += k;
        for (int i = 0; i < punto - k; i++) *o++ = '0';
    } else if (0 < punto && punto <= 21) {
        memcpy(o, cifre, punto); o += punto; *o++ = '.';
        memcpy(o, cifre + punto, k - punto); o += k - punto;
    } else if (-6 < punto && punto <= 0) {
        *o++ = '0'; *o++ = '.';
        for (int i = 0; i < -punto; i++) *o++ = '0';
        memcpy(o, cifre, k); o += k;
    } else {
        *o++ = cifre[0];
        if (k > 1) { *o++ = '.'; memcpy(o, cifre + 1, k - 1); o += k - 1; }
        o += sprintf(o, "e%c%d", punto - 1 >= 0 ? '+' : '-', punto - 1 >= 0 ? punto - 1 : 1 - punto);
    }
    *o = '\0';
    return r;
}
/* Formattazione di un valore in testo (istantanea per scrivi): stesso
   formato di dante_stampa_valore, ma in un buffer invece che su stdout. */
static char* dante_buffer_stampa = NULL;
static size_t dante_buffer_lunghezza = 0;
static size_t dante_buffer_capacita = 0;
DANTE_RUNTIME void dante_scrivi_stampa(const char* testo) {
    if (!dante_buffer_stampa) { fputs(testo, stdout); return; }
    size_t n = strlen(testo);
    if (dante_buffer_lunghezza + n + 1 > dante_buffer_capacita) {
        size_t nuova = dante_buffer_capacita ? dante_buffer_capacita : 128;
        while (dante_buffer_lunghezza + n + 1 > nuova) nuova *= 2;
        char* b = (char*)dante_alloc(nuova);
        memcpy(b, dante_buffer_stampa, dante_buffer_lunghezza + 1);
        dante_libera(dante_buffer_stampa);
        dante_buffer_stampa = b;
        dante_buffer_capacita = nuova;
    }
    memcpy(dante_buffer_stampa + dante_buffer_lunghezza, testo, n + 1);
    dante_buffer_lunghezza += n;
}
DANTE_RUNTIME void dante_carattere_stampa(char c) {
    char s[2] = { c, '\0' };
    dante_scrivi_stampa(s);
}
/* Profondità di stampa (SPECIFICA): lista/dizionario/struttura/
   enumerazione/esito consumano un livello per i valori contenuti, il
   wrapper forse è trasparente (come nell'interprete, dove forse è il
   valore stesso o niente); oltre 100 il valore composto diventa "...",
   mentre niente/booleano si stampano sempre per intero. */
DANTE_RUNTIME void dante_stampa_prof(DanteValore x, int profondita) {
    if (x.tipo == DANTE_NIENTE ||
        (x.tipo == DANTE_FORSE && !x.v.oggetto)) {
        dante_scrivi_stampa("niente"); return;
    }
    if (x.tipo == DANTE_BOOLEANO) {
        dante_scrivi_stampa(x.v.booleano ? "vero" : "falso"); return;
    }
    if (profondita > 100) { dante_scrivi_stampa("..."); return; }
    switch (x.tipo) {
        case DANTE_NUMERO: {
            char* s = dante_formatta_numero(x.v.numero);
            dante_scrivi_stampa(s); dante_libera(s); break;
        }
        case DANTE_TESTO: dante_scrivi_stampa(x.v.oggetto->v.testo); break;
        case DANTE_BOOLEANO: dante_scrivi_stampa(x.v.booleano ? "vero" : "falso"); break;
        case DANTE_LISTA: {
            DanteOggetto* o = x.v.oggetto;
            dante_carattere_stampa('[');
            for (size_t i = 0; i < o->v.lista.lunghezza; i++) {
                if (i) dante_scrivi_stampa(", ");
                dante_stampa_prof(o->v.lista.elementi[i], profondita + 1);
            }
            dante_carattere_stampa(']');
            break;
        }
        case DANTE_DIZIONARIO: {
            DanteOggetto* o = x.v.oggetto;
            dante_carattere_stampa('{');
            for (size_t i = 0; i < o->v.dizionario.lunghezza; i++) {
                if (i) dante_scrivi_stampa(", ");
                dante_stampa_prof(o->v.dizionario.chiavi[i], profondita + 1);
                dante_scrivi_stampa(": ");
                dante_stampa_prof(o->v.dizionario.valori[i], profondita + 1);
            }
            dante_carattere_stampa('}');
            break;
        }
        case DANTE_STRUTTURA: {
            DanteOggetto* o = x.v.oggetto;
            dante_scrivi_stampa(o->v.struttura.nome);
            dante_scrivi_stampa(" { ");
            for (size_t i = 0; i < o->v.struttura.numero_campi; i++) {
                if (i) dante_scrivi_stampa(", ");
                dante_scrivi_stampa(o->v.struttura.nomi_campi[i]);
                dante_scrivi_stampa(": ");
                dante_stampa_prof(o->v.struttura.campi[i], profondita + 1);
            }
            dante_scrivi_stampa(o->v.struttura.numero_campi ? " }" : "}");
            break;
        }
        case DANTE_ENUMERAZIONE: {
            DanteOggetto* o = x.v.oggetto;
            dante_scrivi_stampa(o->v.enumerazione.nome_tipo);
            dante_carattere_stampa('.');
            dante_scrivi_stampa(o->v.enumerazione.nome_variante);
            if (o->v.enumerazione.numero_valori) {
                dante_carattere_stampa('(');
                for (size_t i = 0; i < o->v.enumerazione.numero_valori; i++) {
                    if (i) dante_scrivi_stampa(", ");
                    dante_stampa_prof(o->v.enumerazione.valori[i], profondita + 1);
                }
                dante_carattere_stampa(')');
            }
            break;
        }
        case DANTE_FORSE: /* trasparente: niente livello consumato */
            dante_stampa_prof(x.v.oggetto->v.contenitore.dentro, profondita);
            break;
        case DANTE_ESITO:
            if (x.v.oggetto->v.contenitore.riuscito)
                dante_stampa_prof(x.v.oggetto->v.contenitore.dentro, profondita + 1);
            else {
                /* il messaggio è un testo: per intero, come l'interprete */
                dante_scrivi_stampa("errore: ");
                dante_scrivi_stampa(
                    x.v.oggetto->v.contenitore.dentro.v.oggetto->v.testo);
            }
            break;
        default: dante_scrivi_stampa("niente"); break;
    }
}
DANTE_RUNTIME void dante_stampa_valore(DanteValore x) { dante_stampa_prof(x, 0); }
DANTE_RUNTIME DanteValore dante_formatta_valore(DanteValore x) {
    dante_buffer_stampa = (char*)dante_alloc(128);
    dante_buffer_stampa[0] = '\0';
    dante_buffer_lunghezza = 0;
    dante_buffer_capacita = 128;
    dante_stampa_prof(x, 0);
    char* r = dante_buffer_stampa;
    dante_buffer_stampa = NULL;
    dante_buffer_lunghezza = 0;
    dante_buffer_capacita = 0;
    return dante_testo_prendi(r);
}
DANTE_RUNTIME DanteValore dante_concatena(DanteValore a, DanteValore b) {
    char* fa = a.tipo == DANTE_TESTO ? NULL : dante_formatta_numero(a.v.numero);
    char* fb = b.tipo == DANTE_TESTO ? NULL : dante_formatta_numero(b.v.numero);
    const char* sa = a.tipo == DANTE_TESTO ? a.v.oggetto->v.testo : fa;
    const char* sb = b.tipo == DANTE_TESTO ? b.v.oggetto->v.testo : fb;
    char* r = (char*)dante_alloc(strlen(sa) + strlen(sb) + 1);
    strcpy(r, sa); strcat(r, sb);
    dante_libera(fa); dante_libera(fb);
    return dante_testo_prendi(r);
}
DANTE_RUNTIME unsigned long dante_prossimo_carattere(const char** p) {
    const unsigned char* s = (const unsigned char*)*p;
    if (!*s) return 0;
    if (*s < 0x80) { *p += 1; return *s; }
    int extra = (*s & 0xE0) == 0xC0 ? 1 : (*s & 0xF0) == 0xE0 ? 2 : (*s & 0xF8) == 0xF0 ? 3 : 0;
    unsigned long cp = extra ? (*s & (0x7F >> (extra + 1))) : *s;
    for (int i = 1; i <= extra; i++) {
        if ((s[i] & 0xC0) != 0x80) { *p += 1; return *s; }
        cp = (cp << 6) | (s[i] & 0x3F);
    }
    *p += extra + 1;
    return cp;
}
DANTE_RUNTIME double dante_lunghezza(DanteValore x) {
    if (x.tipo == DANTE_LISTA) return (double)x.v.oggetto->v.lista.lunghezza;
    if (x.tipo == DANTE_DIZIONARIO) return (double)x.v.oggetto->v.dizionario.lunghezza;
    double n = 0; const char* p = x.v.oggetto->v.testo;
    while (*p) { dante_prossimo_carattere(&p); n++; }
    return n;
}
DANTE_RUNTIME int dante_confronta_testi(const char* a, const char* b) {
    while (*a && *b) {
        unsigned long ca = dante_prossimo_carattere(&a);
        unsigned long cb = dante_prossimo_carattere(&b);
        if (ca != cb) return ca < cb ? -1 : 1;
    }
    if (*a) return 1;
    if (*b) return -1;
    return 0;
}
/* Uguaglianza (SPECIFICA, B12): liste/dizionari/strutture per identità,
   enumerazioni/esiti per contenuto a qualunque profondità (niente limite
   100), forse trasparente. Visita iterativa con coppie già viste
   (coinduttiva, tabella hash sulle coppie di oggetti): valori profondi
   non usano lo stack C, sottovalori condivisi non si riesaminano in modo
   esponenziale e un ciclo — possibile solo attraverso liste/dizionari/
   strutture, confrontati per identità — termina sempre. */
DANTE_RUNTIME DanteValore dante_senza_forse(DanteValore x) {
    while (x.tipo == DANTE_FORSE) {
        if (!x.v.oggetto) return dante_niente();
        x = x.v.oggetto->v.contenitore.dentro;
    }
    return x;
}
DANTE_RUNTIME int dante_uguali_foglia(DanteValore a, DanteValore b) {
    if (a.tipo != b.tipo) return 0;
    switch (a.tipo) {
        case DANTE_NUMERO: return a.v.numero == b.v.numero;
        case DANTE_TESTO: return strcmp(a.v.oggetto->v.testo, b.v.oggetto->v.testo) == 0;
        case DANTE_BOOLEANO: return a.v.booleano == b.v.booleano;
        case DANTE_LISTA: case DANTE_DIZIONARIO: case DANTE_STRUTTURA:
            return a.v.oggetto == b.v.oggetto; /* identità, come le liste */
        default: return 1; /* niente */
    }
}
typedef struct { DanteValore a; DanteValore b; } DanteCoppiaValori;
typedef struct { DanteOggetto* a; DanteOggetto* b; } DanteCoppiaOggetti;
DANTE_RUNTIME size_t dante_hash_coppia(DanteOggetto* a, DanteOggetto* b) {
    uintptr_t x = (uintptr_t)a >> 4;
    uintptr_t y = (uintptr_t)b >> 4;
    x ^= y + 0x9e3779b97f4a7c15ULL + (x << 6) + (x >> 2);
    return (size_t)x;
}
/* 1 se la coppia era già visitata, altrimenti la registra e torna 0 */
DANTE_RUNTIME int dante_coppia_visitata(DanteCoppiaOggetti** tabella,
                                        size_t* capacita, size_t* quanti,
                                        DanteOggetto* a, DanteOggetto* b) {
    if (!*tabella) {
        *capacita = 64;
        *quanti = 0;
        *tabella = (DanteCoppiaOggetti*)dante_alloc_array(
            *capacita, sizeof(DanteCoppiaOggetti));
        memset(*tabella, 0, *capacita * sizeof(DanteCoppiaOggetti));
    }
    if ((*quanti + 1) * 10 >= *capacita * 7) {
        size_t nuova = *capacita * 2;
        DanteCoppiaOggetti* cresciuta = (DanteCoppiaOggetti*)dante_alloc_array(
            nuova, sizeof(DanteCoppiaOggetti));
        memset(cresciuta, 0, nuova * sizeof(DanteCoppiaOggetti));
        for (size_t i = 0; i < *capacita; i++) {
            if (!(*tabella)[i].a) continue;
            size_t j = dante_hash_coppia((*tabella)[i].a, (*tabella)[i].b) &
                       (nuova - 1);
            while (cresciuta[j].a) j = (j + 1) & (nuova - 1);
            cresciuta[j] = (*tabella)[i];
        }
        dante_libera(*tabella);
        *tabella = cresciuta;
        *capacita = nuova;
    }
    size_t i = dante_hash_coppia(a, b) & (*capacita - 1);
    while ((*tabella)[i].a) {
        if ((*tabella)[i].a == a && (*tabella)[i].b == b) return 1;
        i = (i + 1) & (*capacita - 1);
    }
    (*tabella)[i].a = a;
    (*tabella)[i].b = b;
    (*quanti)++;
    return 0;
}
DANTE_RUNTIME int dante_uguali(DanteValore a, DanteValore b) {
    a = dante_senza_forse(a);
    b = dante_senza_forse(b);
    int a_contenitore = a.tipo == DANTE_ENUMERAZIONE || a.tipo == DANTE_ESITO;
    int b_contenitore = b.tipo == DANTE_ENUMERAZIONE || b.tipo == DANTE_ESITO;
    if (!a_contenitore && !b_contenitore) return dante_uguali_foglia(a, b);
    DanteCoppiaValori locali[64];
    DanteCoppiaValori* pila = locali;
    size_t quanti = 0, capacita = sizeof(locali) / sizeof(locali[0]);
    DanteCoppiaOggetti* visitate = NULL;
    size_t capacita_visitate = 0, quanti_visitate = 0;
    int risultato = 1;
    pila[quanti].a = a; pila[quanti].b = b; quanti++;
    while (quanti && risultato) {
        DanteCoppiaValori coppia = pila[--quanti];
        DanteValore x = dante_senza_forse(coppia.a);
        DanteValore y = dante_senza_forse(coppia.b);
        if (x.tipo == y.tipo && dante_e_heap(x) && x.v.oggetto == y.v.oggetto)
            continue;
        int x_enum = x.tipo == DANTE_ENUMERAZIONE;
        int y_enum = y.tipo == DANTE_ENUMERAZIONE;
        int x_esito = x.tipo == DANTE_ESITO;
        int y_esito = y.tipo == DANTE_ESITO;
        if (!x_enum && !x_esito && !y_enum && !y_esito) {
            risultato = dante_uguali_foglia(x, y);
            continue;
        }
        if (x_enum != y_enum || x_esito != y_esito) { risultato = 0; break; }
        if (x_enum) {
            DanteOggetto* ox = x.v.oggetto;
            DanteOggetto* oy = y.v.oggetto;
            if (strcmp(ox->v.enumerazione.nome_tipo,
                       oy->v.enumerazione.nome_tipo) != 0 ||
                ox->v.enumerazione.indice != oy->v.enumerazione.indice ||
                ox->v.enumerazione.numero_valori !=
                    oy->v.enumerazione.numero_valori) {
                risultato = 0; break;
            }
        } else if (x.v.oggetto->v.contenitore.riuscito !=
                   y.v.oggetto->v.contenitore.riuscito) {
            risultato = 0; break;
        }
        if (dante_coppia_visitata(&visitate, &capacita_visitate,
                                  &quanti_visitate, x.v.oggetto, y.v.oggetto))
            continue;
        size_t figli = x_enum ? x.v.oggetto->v.enumerazione.numero_valori : 1;
        if (quanti + figli > capacita) {
            size_t nuova = capacita;
            while (quanti + figli > nuova) nuova *= 2;
            DanteCoppiaValori* cresciuta = (DanteCoppiaValori*)dante_alloc_array(
                nuova, sizeof(DanteCoppiaValori));
            memcpy(cresciuta, pila, quanti * sizeof(DanteCoppiaValori));
            if (pila != locali) dante_libera(pila);
            pila = cresciuta;
            capacita = nuova;
        }
        if (x_enum) {
            for (size_t i = 0; i < figli; i++) {
                pila[quanti].a = x.v.oggetto->v.enumerazione.valori[i];
                pila[quanti].b = y.v.oggetto->v.enumerazione.valori[i];
                quanti++;
            }
        } else {
            pila[quanti].a = x.v.oggetto->v.contenitore.dentro;
            pila[quanti].b = y.v.oggetto->v.contenitore.dentro;
            quanti++;
        }
    }
    if (pila != locali) dante_libera(pila);
    dante_libera(visitate);
    return risultato;
}
DANTE_RUNTIME void dante_controlla_indice(double i, double lunghezza, const char* file,
                                          int riga, int colonna) {
    if (!(i == floor(i)) || i < 0 || i >= lunghezza) {
        char* si = dante_formatta_numero(i);
        dante_prefisso_errore(file, riga, colonna);
        fprintf(stderr, "indice %s fuori dalla lista (ha %d elementi, da 0 a %d)\n",
                si, (int)lunghezza, (int)lunghezza - 1);
        dante_libera(si);
        dante_uscita_errore();
    }
}
DANTE_RUNTIME DanteValore dante_indice(DanteValore x, DanteValore indice,
                                       const char* file, int riga, int colonna,
                                       int avvolgi_forse) {
    double i = indice.v.numero;
    dante_controlla_indice(i, dante_lunghezza(x), file, riga, colonna);
    if (x.tipo == DANTE_LISTA) {
        DanteValore elemento = dante_ritieni(x.v.oggetto->v.lista.elementi[(size_t)i]);
        return avvolgi_forse ? dante_como_forse(elemento) : elemento;
    }
    const char* p = x.v.oggetto->v.testo;
    for (long n = 0; n < (long)i; n++) dante_prossimo_carattere(&p);
    const char* fine = p;
    dante_prossimo_carattere(&fine);
    char* r = (char*)dante_alloc((size_t)(fine - p) + 1);
    memcpy(r, p, (size_t)(fine - p)); r[fine - p] = '\0';
    DanteValore carattere = dante_testo_prendi(r);
    return avvolgi_forse ? dante_como_forse(carattere) : carattere;
}

/* Caratteri di un testo in lista[testo], un solo passaggio: l'IR
   abbassa "per c in testo" su questa lista, altrimenti lunghezza()
   e indice() sul testo riscansionano da capo a ogni giro (O(n^2),
   JSON/CSV da 100 KB in minuti). La lista e' interna al ciclo: le
   mutazioni del corpo non la vedono, come la fotografia
   dell'interprete ([...testo] all'inizio, testo immutabile). */
DANTE_RUNTIME DanteValore dante_caratteri(DanteValore testo) {
    DanteValore lista = dante_lista_vuota();
    const char* p = testo.v.oggetto->v.testo;
    while (*p) {
        const char* inizio = p;
        dante_prossimo_carattere(&p);
        char* r = (char*)dante_alloc((size_t)(p - inizio) + 1);
        memcpy(r, inizio, (size_t)(p - inizio));
        r[p - inizio] = '\0';
        DanteValore carattere = dante_testo_prendi(r);
        dante_lista_aggiungi_interno(lista.v.oggetto, carattere);
        dante_rilascia(carattere);
    }
    return lista;
}

/* --- dizionari --- */
DANTE_RUNTIME DanteValore dante_dizionario_vuoto(void) {
    return dante_valore_heap(DANTE_DIZIONARIO, dante_nuovo_oggetto(DANTE_DIZIONARIO));
}
/* Uguaglianza delle chiavi di dizionario: come la Map dell'interprete
   (SameValueZero), NaN è una chiave normale e si ritrova; l'operatore
   == resta IEEE (NaN == NaN è falso). */
DANTE_RUNTIME int dante_chiavi_uguali(DanteValore a, DanteValore b) {
    if (a.tipo == DANTE_NUMERO && b.tipo == DANTE_NUMERO &&
        isnan(a.v.numero) && isnan(b.v.numero)) return 1;
    return dante_uguali(a, b);
}
/* Indice hash (B8): gli array chiavi/valori restano la fonte dell'ordine
   di inserimento (chiavi(), per, stampa non cambiano); la tabella aperta
   mappa solo chiave -> posizione. Sotto la soglia si cerca in lineare,
   cosi' i dizionari piccoli non allocano nulla in piu'. Il seme e' per
   dizionario (tempo/orologio/indirizzo/contatore): collisioni calcolate
   a tavolino sul hash non seminato non si trasferiscono a un processo.
   Hash coerente con dante_chiavi_uguali (SameValueZero): NaN ha un hash
   canonico e si ritrova, -0 e +0 hanno lo stesso hash, il tipo separa
   "1" da 1 da vero. */
#define DANTE_DIZIONARIO_SOGLIA_INDICE 16
DANTE_RUNTIME uint64_t dante_mischia64(uint64_t x) { /* splitmix64 */
    x ^= x >> 30; x *= 0xbf58476d1ce4e5b9ULL;
    x ^= x >> 27; x *= 0x94d049bb133111ebULL;
    x ^= x >> 31;
    return x;
}
DANTE_RUNTIME uint64_t dante_seme_indice(DanteOggetto* o) {
    static uint64_t contatore = 0;
    uint64_t x = (uint64_t)time(NULL) * 0x9e3779b97f4a7c15ULL;
    x ^= (uint64_t)clock() + 0x9e3779b97f4a7c15ULL + (x << 6) + (x >> 2);
    x ^= (uint64_t)(uintptr_t)o + (++contatore) * 0xbf58476d1ce4e5b9ULL;
    return dante_mischia64(x);
}
DANTE_RUNTIME uint64_t dante_hash_chiave(DanteOggetto* o, DanteValore chiave) {
    uint64_t seme = o->v.dizionario.seme_indici;
    if (chiave.tipo == DANTE_TESTO) {
        const unsigned char* s = (const unsigned char*)chiave.v.oggetto->v.testo;
        uint64_t h = 14695981039346656037ULL ^ seme; /* FNV-1a 64 */
        size_t n = 0;
        while (s[n]) { h ^= s[n]; h *= 1099511628211ULL; n++; }
        return dante_mischia64(h ^ (uint64_t)n ^ 0x746573746fULL);
    }
    if (chiave.tipo == DANTE_BOOLEANO)
        return dante_mischia64(seme ^ 0x626f6f6cULL ^
                               (uint64_t)(chiave.v.booleano ? 1 : 0));
    double d = chiave.v.numero;
    uint64_t bit;
    if (isnan(d)) bit = 0x7ff8000000000000ULL; /* NaN canonico */
    else if (d == 0) bit = 0; /* -0 e +0: stessa chiave */
    else memcpy(&bit, &d, sizeof(bit));
    return dante_mischia64(seme ^ 0x6e756dULL ^ bit);
}
/* inserisce la posizione nella tabella data (deve esserci un vuoto) */
DANTE_RUNTIME void dante_indice_inserisci(DanteOggetto* o, size_t* indici,
                                          size_t capacita, size_t posizione) {
    size_t i = (size_t)dante_hash_chiave(o, o->v.dizionario.chiavi[posizione]) &
               (capacita - 1);
    while (indici[i]) i = (i + 1) & (capacita - 1);
    indici[i] = posizione + 1;
}
/* (ri)costruisce la tabella con la capacita' data; capacita 0 = la toglie
   (dizionario tornato piccolo: ricerca lineare) */
DANTE_RUNTIME void dante_dizionario_reindicizza(DanteOggetto* o, size_t capacita) {
    if (!capacita) {
        dante_libera(o->v.dizionario.indici);
        o->v.dizionario.indici = NULL;
        o->v.dizionario.capacita_indici = 0;
        return;
    }
    if (!o->v.dizionario.indici)
        o->v.dizionario.seme_indici = dante_seme_indice(o);
    size_t* nuovi = (size_t*)dante_alloc_array(capacita, sizeof(size_t));
    memset(nuovi, 0, capacita * sizeof(size_t));
    for (size_t p = 0; p < o->v.dizionario.lunghezza; p++)
        dante_indice_inserisci(o, nuovi, capacita, p);
    dante_libera(o->v.dizionario.indici);
    o->v.dizionario.indici = nuovi;
    o->v.dizionario.capacita_indici = capacita;
}
DANTE_RUNTIME long dante_dizionario_trova(DanteOggetto* o, DanteValore chiave) {
    if (!o->v.dizionario.indici) {
        for (size_t i = 0; i < o->v.dizionario.lunghezza; i++)
            if (dante_chiavi_uguali(o->v.dizionario.chiavi[i], chiave))
                return (long)i;
        return -1;
    }
    size_t capacita = o->v.dizionario.capacita_indici;
    size_t i = (size_t)dante_hash_chiave(o, chiave) & (capacita - 1);
    while (o->v.dizionario.indici[i]) {
        size_t posizione = o->v.dizionario.indici[i] - 1;
        if (dante_chiavi_uguali(o->v.dizionario.chiavi[posizione], chiave))
            return (long)posizione;
        i = (i + 1) & (capacita - 1);
    }
    return -1;
}
DANTE_RUNTIME void dante_imposta_chiave(DanteValore dizionario, DanteValore chiave,
                                        DanteValore valore) {
    DanteOggetto* o = dizionario.v.oggetto;
    long i = dante_dizionario_trova(o, chiave);
    if (i >= 0) {
        dante_ritieni(valore);
        dante_rilascia(o->v.dizionario.valori[i]);
        o->v.dizionario.valori[i] = valore;
        return;
    }
    if (o->v.dizionario.lunghezza == o->v.dizionario.capacita) {
        size_t nuova = o->v.dizionario.capacita ? o->v.dizionario.capacita * 2 : 8;
        if (nuova < o->v.dizionario.capacita) dante_memoria_esaurita();
        o->v.dizionario.chiavi = (DanteValore*)dante_rialloca_array(
            o->v.dizionario.chiavi, nuova, sizeof(DanteValore));
        o->v.dizionario.valori = (DanteValore*)dante_rialloca_array(
            o->v.dizionario.valori, nuova, sizeof(DanteValore));
        o->v.dizionario.capacita = nuova;
    }
    size_t pos = o->v.dizionario.lunghezza++;
    o->v.dizionario.chiavi[pos] = dante_ritieni(chiave);
    o->v.dizionario.valori[pos] = dante_ritieni(valore);
    /* indice: nasce oltre la soglia, cresce a fattore di carico 0.7
       (rehash completo, ammortizzato O(1) per inserimento) */
    if (!o->v.dizionario.indici) {
        if (o->v.dizionario.lunghezza > DANTE_DIZIONARIO_SOGLIA_INDICE)
            dante_dizionario_reindicizza(o, 64);
    } else if (o->v.dizionario.lunghezza * 10 >=
               o->v.dizionario.capacita_indici * 7) {
        size_t nuova = o->v.dizionario.capacita_indici * 2;
        if (nuova < o->v.dizionario.capacita_indici)
            dante_memoria_esaurita();
        dante_dizionario_reindicizza(o, nuova);
    } else {
        dante_indice_inserisci(o, o->v.dizionario.indici,
                               o->v.dizionario.capacita_indici, pos);
    }
}
DANTE_RUNTIME DanteValore dante_chiave(DanteValore dizionario, DanteValore chiave) {
    DanteOggetto* o = dizionario.v.oggetto;
    long i = dante_dizionario_trova(o, chiave);
    if (i < 0) return dante_forse_assente();
    return dante_como_forse(dante_ritieni(o->v.dizionario.valori[i]));
}
DANTE_RUNTIME DanteValore dante_chiave_valore(DanteValore dizionario, DanteValore chiave,
                                              const char* file, int riga, int colonna,
                                              int avvolgi_forse) {
    DanteOggetto* o = dizionario.v.oggetto;
    long i = dante_dizionario_trova(o, chiave);
    if (i < 0) {
        dante_prefisso_errore(file, riga, colonna);
        if (chiave.tipo == DANTE_TESTO)
            fprintf(stderr, "la chiave %s non è nel dizionario\n",
                    chiave.v.oggetto->v.testo);
        else if (chiave.tipo == DANTE_BOOLEANO)
            fprintf(stderr, "la chiave %s non è nel dizionario\n",
                    chiave.v.booleano ? "vero" : "falso");
        else {
            char* s = dante_formatta_numero(chiave.v.numero);
            fprintf(stderr, "la chiave %s non è nel dizionario\n", s);
            dante_libera(s);
        }
        dante_uscita_errore();
    }
    DanteValore valore = dante_ritieni(o->v.dizionario.valori[i]);
    return avvolgi_forse ? dante_como_forse(valore) : valore;
}
DANTE_RUNTIME DanteValore dante_contiene(DanteValore dizionario, DanteValore chiave) {
    return dante_booleano(dante_dizionario_trova(dizionario.v.oggetto, chiave) >= 0);
}
DANTE_RUNTIME DanteValore dante_rimuovi(DanteValore dizionario, DanteValore chiave) {
    DanteOggetto* o = dizionario.v.oggetto;
    long i = dante_dizionario_trova(o, chiave);
    if (i < 0) return dante_booleano(0);
    dante_rilascia(o->v.dizionario.chiavi[i]);
    dante_rilascia(o->v.dizionario.valori[i]);
    for (size_t j = (size_t)i + 1; j < o->v.dizionario.lunghezza; j++) {
        o->v.dizionario.chiavi[j - 1] = o->v.dizionario.chiavi[j];
        o->v.dizionario.valori[j - 1] = o->v.dizionario.valori[j];
    }
    o->v.dizionario.lunghezza--;
    /* lo scorrimento cambia le posizioni dopo i: l'indice si ricostruisce
       (rimuovi e' gia' O(n) per lo scorrimento che preserva l'ordine);
       tornato piccolo, il dizionario perde l'indice e torna lineare */
    if (o->v.dizionario.indici)
        dante_dizionario_reindicizza(o,
            o->v.dizionario.lunghezza > DANTE_DIZIONARIO_SOGLIA_INDICE
                ? o->v.dizionario.capacita_indici : 0);
    return dante_booleano(1);
}
DANTE_RUNTIME DanteValore dante_chiavi(DanteValore dizionario) {
    DanteValore lista = dante_lista_vuota();
    DanteOggetto* o = dizionario.v.oggetto;
    for (size_t i = 0; i < o->v.dizionario.lunghezza; i++)
        dante_lista_aggiungi_interno(lista.v.oggetto, o->v.dizionario.chiavi[i]);
    return lista;
}

/* --- strutture ed enumerazioni --- */
DANTE_RUNTIME DanteValore dante_struttura(const char* nome, size_t numero_campi,
                                          const char** nomi_campi) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_STRUTTURA);
    o->v.struttura.nome = nome;
    o->v.struttura.nomi_campi = nomi_campi;
    o->v.struttura.numero_campi = numero_campi;
    o->v.struttura.campi = numero_campi
        ? (DanteValore*)dante_alloc_array(numero_campi, sizeof(DanteValore)) : NULL;
    for (size_t i = 0; i < numero_campi; i++) o->v.struttura.campi[i] = dante_niente();
    return dante_valore_heap(DANTE_STRUTTURA, o);
}
DANTE_RUNTIME void dante_imposta_campo(DanteValore struttura, size_t indice,
                                       DanteValore valore) {
    DanteOggetto* o = struttura.v.oggetto;
    dante_ritieni(valore);
    dante_rilascia(o->v.struttura.campi[indice]);
    o->v.struttura.campi[indice] = valore;
}
DANTE_RUNTIME DanteValore dante_campo(DanteValore struttura, size_t indice,
                                      int avvolgi_forse) {
    DanteValore campo = dante_ritieni(struttura.v.oggetto->v.struttura.campi[indice]);
    return avvolgi_forse ? dante_como_forse(campo) : campo;
}
DANTE_RUNTIME DanteValore dante_enumerazione(const char* nome_tipo,
                                             const char* nome_variante, int indice,
                                             size_t numero_valori) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_ENUMERAZIONE);
    o->v.enumerazione.nome_tipo = nome_tipo;
    o->v.enumerazione.nome_variante = nome_variante;
    o->v.enumerazione.indice = indice;
    o->v.enumerazione.numero_valori = numero_valori;
    o->v.enumerazione.valori = numero_valori
        ? (DanteValore*)dante_alloc_array(numero_valori, sizeof(DanteValore)) : NULL;
    for (size_t i = 0; i < numero_valori; i++) o->v.enumerazione.valori[i] = dante_niente();
    return dante_valore_heap(DANTE_ENUMERAZIONE, o);
}
DANTE_RUNTIME void dante_imposta_valore_variante(DanteValore enumerazione, size_t indice,
                                                 DanteValore valore) {
    DanteOggetto* o = enumerazione.v.oggetto;
    dante_ritieni(valore);
    dante_rilascia(o->v.enumerazione.valori[indice]);
    o->v.enumerazione.valori[indice] = valore;
}
DANTE_RUNTIME DanteValore dante_variante_valore(DanteValore enumerazione, size_t indice,
                                                int avvolgi_forse) {
    DanteValore valore = dante_ritieni(
        enumerazione.v.oggetto->v.enumerazione.valori[indice]);
    return avvolgi_forse ? dante_como_forse(valore) : valore;
}

DANTE_RUNTIME DanteValore dante_dividi(DanteValore a, DanteValore b, const char* file, int riga, int colonna) {
    if (b.v.numero == 0) dante_errore(file, riga, colonna, "divisione per zero: non si può dividere per 0");
    return dante_numero(a.v.numero / b.v.numero);
}
DANTE_RUNTIME DanteValore dante_modulo(DanteValore a, DanteValore b, const char* file, int riga, int colonna) {
    if (b.v.numero == 0) dante_errore(file, riga, colonna, "resto per zero: non si può dividere per 0");
    return dante_numero(fmod(a.v.numero, b.v.numero));
}
/* Spazi ai bordi di numero(): gli stessi che trim() rimuove
   nell'interprete (ASCII + spazi Unicode, NBSP incluso). */
DANTE_RUNTIME const char* dante_salta_spazi_numero(const char* p) {
    static const char* spazi_unicode[] = {
        "\xc2\xa0",             /* U+00A0 NBSP */
        "\xe1\x9a\x80",         /* U+1680 */
        "\xe2\x80\xa8", "\xe2\x80\xa9", "\xe2\x80\xaf", /* U+2028/29/2F */
        "\xe2\x81\x9f",         /* U+205F */
        "\xe3\x80\x80",         /* U+3000 */
        "\xef\xbb\xbf",         /* U+FEFF */
        NULL
    };
    for (;;) {
        if (isspace((unsigned char)*p)) { p++; continue; }
        /* U+2000..U+200A: e2 80 80..8a */
        if ((unsigned char)p[0] == 0xe2 && (unsigned char)p[1] == 0x80 &&
            (unsigned char)p[2] >= 0x80 && (unsigned char)p[2] <= 0x8a) {
            p += 3; continue;
        }
        int saltato = 0;
        for (int i = 0; spazi_unicode[i]; i++) {
            size_t n = strlen(spazi_unicode[i]);
            if (strncmp(p, spazi_unicode[i], n) == 0) { p += n; saltato = 1; break; }
        }
        if (!saltato) return p;
    }
}
DANTE_RUNTIME int dante_parola_numero(const char** p, const char* parola) {
    size_t i = 0;
    while (parola[i]) {
        if (tolower((unsigned char)(*p)[i]) != parola[i]) return 0;
        i++;
    }
    *p += i;
    return 1;
}
/* Grammatica di numero(), identica all'interprete: spazi ai bordi,
   segno facoltativo, decimale (cifre con punto/esponente facoltativi)
   oppure inf/Infinity. "nan", esadecimali e separatori sono errori. */
/* 1 se il testo è un numero valido (grammatica sopra), con il valore
   in *valore; condivisa da numero() (fatale) e numero_da_testo (esito) */
DANTE_RUNTIME int dante_analizza_numero(const char* testo, double* valore) {
    const char* s = dante_salta_spazi_numero(testo);
    const char* p = s;
    if (*p == '+' || *p == '-') p++;
    const char* q = p;
    int valido;
    if (dante_parola_numero(&q, "infinity") || dante_parola_numero(&q, "inf")) {
        valido = 1;
    } else {
        int cifre = 0;
        while (isdigit((unsigned char)*q)) { q++; cifre++; }
        if (*q == '.') {
            q++;
            while (isdigit((unsigned char)*q)) { q++; cifre++; }
        }
        valido = cifre > 0;
        if (valido && (*q == 'e' || *q == 'E')) {
            const char* e = q + 1;
            if (*e == '+' || *e == '-') e++;
            int cifre_esponente = 0;
            while (isdigit((unsigned char)*e)) { e++; cifre_esponente++; }
            if (cifre_esponente) q = e; else valido = 0;
        }
    }
    if (valido) q = dante_salta_spazi_numero(q);
    if (!valido || *q) return 0;
    *valore = strtod(s, NULL);
    return 1;
}
DANTE_RUNTIME DanteValore dante_converti_numero(DanteValore x, const char* file,
                                                int riga, int colonna) {
    if (x.tipo == DANTE_NUMERO) return x;
    double valore;
    if (!dante_analizza_numero(x.v.oggetto->v.testo, &valore)) {
        dante_prefisso_errore(file, riga, colonna);
        fprintf(stderr, "\"%s\" non è un numero valido\n", x.v.oggetto->v.testo);
        dante_uscita_errore();
    }
    return dante_numero(valore);
}
DANTE_RUNTIME DanteValore dante_numero_esito(DanteValore testo) {
    double valore;
    if (dante_analizza_numero(testo.v.oggetto->v.testo, &valore))
        return dante_esito_successo(dante_numero(valore));
    size_t n = strlen(testo.v.oggetto->v.testo) + 32;
    char* buffer = (char*)dante_alloc(n);
    snprintf(buffer, n, "\"%s\" non è un numero valido", testo.v.oggetto->v.testo);
    DanteValore messaggio = dante_testo_prendi(buffer);
    DanteValore r = dante_esito_errore(messaggio);
    dante_rilascia(messaggio);
    return r;
}
DANTE_RUNTIME DanteValore dante_converti_testo(DanteValore x) {
    if (x.tipo == DANTE_TESTO) return dante_ritieni(x);
    if (x.tipo == DANTE_BOOLEANO)
        return dante_testo_copia(x.v.booleano ? "vero" : "falso");
    return dante_testo_prendi(dante_formatta_numero(x.v.numero));
}
DANTE_RUNTIME DanteValore dante_casuale(DanteValore min, DanteValore max, const char* file,
                                        int riga, int colonna) {
    double a = min.v.numero, b = max.v.numero;
    /* isfinite: floor(inf) == inf passerebbe; anche l'intervallo deve
       restare finito (casuale(-1e308, 1e308) traboccherebbe a inf/NaN) */
    if (!isfinite(a) || !isfinite(b) || !(a == floor(a)) || !(b == floor(b)) ||
        a > b || !isfinite(b - a + 1)) {
        char* sa = dante_formatta_numero(a); char* sb = dante_formatta_numero(b);
        dante_prefisso_errore(file, riga, colonna);
        fprintf(stderr, "casuale() vuole due numeri interi con minimo <= massimo, non %s e %s\n",
                sa, sb);
        dante_libera(sa); dante_libera(sb);
        dante_uscita_errore();
    }
    double intervallo = b - a + 1;
    double r = intervallo <= 2147483647.0
        ? (double)(rand() % (long)intervallo)
        : floor(((double)rand() / ((double)RAND_MAX + 1.0)) * intervallo);
    return dante_numero(a + r);
}
/* Come Math.round dell'interprete: metà verso +infinito, NaN/infiniti
   invariati e segno dello zero conservato (arrotonda(-0.5) è -0,
   osservabile con potenza(x, -1) = -Infinity). */
DANTE_RUNTIME DanteValore dante_arrotonda(DanteValore x) {
    double v = x.v.numero;
    if (!isfinite(v) || v == 0) return dante_numero(v);
    double f = floor(v);
    double r = v - f >= 0.5 ? f + 1 : f;
    return dante_numero(r == 0 && v < 0 ? -0.0 : r);
}
DANTE_RUNTIME DanteValore dante_chiedi(const char* domanda) {
    if (domanda[0]) { printf("%s ", domanda); fflush(stdout); }
    size_t capacita = 128, lunghezza = 0;
    char* r = (char*)dante_alloc(capacita);
    int c;
    while ((c = getchar()) != EOF && c != '\n') {
        if (lunghezza + 1 >= capacita) {
            capacita *= 2;
            r = (char*)dante_rialloca(r, capacita);
        }
        r[lunghezza++] = (char)c;
    }
    if (lunghezza && r[lunghezza - 1] == '\r') lunghezza--;
    char* pulito = dante_testo_sanitizzato((const unsigned char*)r, lunghezza);
    dante_libera(r);
    return dante_testo_prendi(pulito);
}
/* --- libreria standard (0.8): primitive _nome, avvolte dai moduli in libreria/.
   Stessa semantica dell'interprete; gli errori di file sono esito. --- */
DANTE_RUNTIME DanteValore dante_testo_da(const char* s, size_t lunghezza) {
    char* buffer = (char*)dante_alloc(lunghezza + 1);
    memcpy(buffer, s, lunghezza); buffer[lunghezza] = '\0';
    return dante_testo_prendi(buffer);
}
DANTE_RUNTIME DanteValore dante_esito_errore_file(const char* prima, const char* percorso) {
    size_t n = strlen(prima) + strlen(percorso) + 2;
    char* buffer = (char*)dante_alloc(n);
    snprintf(buffer, n, "%s%s\"", prima, percorso);
    DanteValore messaggio = dante_testo_prendi(buffer);
    DanteValore r = dante_esito_errore(messaggio);
    dante_rilascia(messaggio);
    return r;
}
DANTE_RUNTIME DanteValore dante_esito_vero(void) {
    return dante_esito_successo(dante_booleano(1));
}
#ifdef _WIN32
/* Conversioni UTF-8 <-> wide per le API Win32: buffer da dante_alloc,
   da liberare con dante_libera; NULL se la conversione fallisce. Il
   testo Dante e' UTF-8 valido, quindi MB_ERR_INVALID_CHARS non scatta
   per i nomi scritti nel programma. */
DANTE_RUNTIME wchar_t* dante_win_wide_da_utf8(const char* testo) {
    int quanti = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS,
                                     testo, -1, NULL, 0);
    if (quanti <= 0) return NULL;
    wchar_t* r = (wchar_t*)dante_alloc_array((size_t)quanti, sizeof(wchar_t));
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS,
                             testo, -1, r, quanti)) {
        dante_libera(r);
        return NULL;
    }
    return r;
}
DANTE_RUNTIME char* dante_win_utf8_da_wide(const wchar_t* testo) {
    int quanti = WideCharToMultiByte(CP_UTF8, 0, testo, -1, NULL, 0, NULL, NULL);
    if (quanti <= 0) return NULL;
    char* r = (char*)dante_alloc((size_t)quanti);
    if (!WideCharToMultiByte(CP_UTF8, 0, testo, -1, r, quanti, NULL, NULL)) {
        dante_libera(r);
        return NULL;
    }
    return r;
}
/* Percorso wide per le API file: oltre ~240 caratteri un percorso
   assoluto (disco X:\... o UNC \\server\...) riceve il prefisso
   \\?\ (\\?\UNC\ per UNC), cosi' il limite MAX_PATH (260) non
   blocca percorsi lunghi validi. Solo sopra soglia e solo senza
   componenti "."/"..": con \\?\ Win32 non normalizza (niente
   risoluzione di ./.., barre "/" non convertite), quindi sotto
   soglia e con ./.. resta il percorso normale di sempre; le barre
   "/" diventano "\" nel percorso prefissato. Percorsi relativi e
   "X:" (cartella corrente del disco) restano normali: \\?\ vuole
   un percorso assoluto. Limite residuo dichiarato in docs/LIMITI.md:
   relativo lungo o assoluto lungo con ./.. puo' ancora fallire. */
DANTE_RUNTIME wchar_t* dante_win_percorso_wide(const char* percorso) {
    wchar_t* w = dante_win_wide_da_utf8(percorso);
    if (!w) return NULL;
    size_t lunghezza = wcslen(w);
    if (lunghezza < 240) return w;
    int disco = lunghezza >= 3 &&
        ((w[0] >= L'A' && w[0] <= L'Z') || (w[0] >= L'a' && w[0] <= L'z')) &&
        w[1] == L':' && (w[2] == L'\\' || w[2] == L'/');
    int unc = lunghezza >= 3 &&
        (w[0] == L'\\' || w[0] == L'/') &&
        (w[1] == L'\\' || w[1] == L'/') && w[2] != L'?' && w[2] != L'.';
    if (!disco && !unc) return w;
    size_t inizio_segmento = 0;
    for (size_t i = 0; i <= lunghezza; i++) {
        if (i == lunghezza || w[i] == L'\\' || w[i] == L'/') {
            size_t n = i - inizio_segmento;
            if ((n == 1 && w[inizio_segmento] == L'.') ||
                (n == 2 && w[inizio_segmento] == L'.' &&
                 w[inizio_segmento + 1] == L'.'))
                return w;
            inizio_segmento = i + 1;
        }
    }
    const wchar_t* prefisso = disco ? L"\\\\?\\" : L"\\\\?\\UNC\\";
    size_t inizio = unc ? 2 : 0;
    wchar_t* r = (wchar_t*)dante_alloc_array(
        wcslen(prefisso) + lunghezza - inizio + 1, sizeof(wchar_t));
    wcscpy(r, prefisso);
    wcscat(r, w + inizio);
    for (wchar_t* q = r; *q; q++) if (*q == L'/') *q = L'\\';
    dante_libera(w);
    return r;
}
#endif
/* Apertura file: su Windows percorso wide (nomi Unicode veri, non
   codepage ANSI), altrove fopen. modo e' "rb"/"ab" in entrambi. */
DANTE_RUNTIME FILE* dante_apri_file(const char* percorso, const char* modo) {
#ifdef _WIN32
    wchar_t* percorso_w = dante_win_percorso_wide(percorso);
    wchar_t* modo_w = dante_win_wide_da_utf8(modo);
    FILE* f = (percorso_w && modo_w) ? _wfopen(percorso_w, modo_w) : NULL;
    dante_libera(percorso_w);
    dante_libera(modo_w);
    return f;
#else
    return fopen(percorso, modo);
#endif
}

DANTE_RUNTIME DanteValore dante_leggi_file(DanteValore percorso) {
    const char* p = percorso.v.oggetto->v.testo;
    FILE* f = dante_apri_file(p, "rb");
    if (!f) return dante_esito_errore_file("non riesco a leggere il file \"", p);
    size_t capacita = 4096, lunghezza = 0;
    char* buffer = (char*)dante_alloc(capacita);
    for (;;) {
        if (lunghezza + 2048 >= capacita) {
            capacita *= 2;
            buffer = (char*)dante_rialloca(buffer, capacita);
        }
        size_t letti = fread(buffer + lunghezza, 1, 2048, f);
        lunghezza += letti;
        if (letti < 2048) break;
    }
    int errore_lettura = ferror(f);
    fclose(f);
    if (errore_lettura) {
        dante_libera(buffer);
        return dante_esito_errore_file("non riesco a leggere il file \"", p);
    }
    char* pulito = dante_testo_sanitizzato(
        (const unsigned char*)buffer, lunghezza);
    dante_libera(buffer);
    DanteValore testo = dante_testo_prendi(pulito);
    DanteValore r = dante_esito_successo(testo);
    dante_rilascia(testo);
    return r;
}
DANTE_RUNTIME DanteValore dante_scrivi_file_modo(DanteValore percorso,
                                                  DanteValore contenuto,
                                                  const char* modo,
                                                  const char* prima) {
    const char* p = percorso.v.oggetto->v.testo;
    const char* c = contenuto.v.oggetto->v.testo;
    FILE* f = dante_apri_file(p, modo);
    if (!f) return dante_esito_errore_file(prima, p);
    size_t n = strlen(c);
    int ok = fwrite(c, 1, n, f) == n;
    if (fclose(f) != 0) ok = 0;
    return ok ? dante_esito_vero() : dante_esito_errore_file(prima, p);
}
DANTE_RUNTIME DanteValore dante_scrivi_file(DanteValore percorso, DanteValore contenuto) {
    return dante_scrivi_file_modo(percorso, contenuto, "wb",
                                  "non riesco a scrivere il file \"");
}
DANTE_RUNTIME DanteValore dante_aggiungi_a_file(DanteValore percorso, DanteValore contenuto) {
    return dante_scrivi_file_modo(percorso, contenuto, "ab",
                                  "non riesco ad aggiungere al file \"");
}
DANTE_RUNTIME DanteValore dante_esiste(DanteValore percorso) {
#ifdef _WIN32
    wchar_t* w = dante_win_percorso_wide(percorso.v.oggetto->v.testo);
    int esiste = w && GetFileAttributesW(w) != INVALID_FILE_ATTRIBUTES;
    dante_libera(w);
    return dante_booleano(esiste);
#else
    struct stat st;
    return dante_booleano(stat(percorso.v.oggetto->v.testo, &st) == 0);
#endif
}
DANTE_RUNTIME int dante_confronta_nomi(const void* a, const void* b) {
    return strcmp(*(char* const*)a, *(char* const*)b);
}
DANTE_RUNTIME DanteValore dante_elenca_cartella(DanteValore percorso) {
    const char* p = percorso.v.oggetto->v.testo;
    char** nomi = NULL; size_t quanti = 0, capacita = 0;
#ifdef _WIN32
    if (!p[0])
        return dante_esito_errore_file("non riesco a elencare la cartella \"", p);
    wchar_t* cartella = dante_win_percorso_wide(p);
    if (!cartella)
        return dante_esito_errore_file("non riesco a elencare la cartella \"", p);
    size_t lunghezza = wcslen(cartella);
    int con_barra = lunghezza &&
        (cartella[lunghezza - 1] == L'\\' || cartella[lunghezza - 1] == L'/');
    /* "C:" e' la cartella corrente del disco C, non la radice:
       il modello e' "C:*" (con la barra diventerebbe "C:\*"). */
    int solo_disco = lunghezza == 2 && cartella[1] == L':';
    wchar_t* modello = (wchar_t*)dante_alloc_array(lunghezza + 3, sizeof(wchar_t));
    wcscpy(modello, cartella);
    wcscat(modello, con_barra || solo_disco ? L"*" : L"\\*");
    WIN32_FIND_DATAW voce;
    HANDLE ricerca = FindFirstFileW(modello, &voce);
    dante_libera(modello);
    if (ricerca == INVALID_HANDLE_VALUE) {
        DWORD errore = GetLastError();
        /* cartella esistente ma vuota (tipico: radice "C:\"):
           FindFirstFileW fallisce con ERROR_FILE_NOT_FOUND invece
           di restituire "."/"..": e' successo con lista vuota,
           come readdir su POSIX. Se la cartella non esiste (o e'
           un file) resta l'esito di errore. */
        DWORD attributi = GetFileAttributesW(cartella);
        int cartella_esiste = attributi != INVALID_FILE_ATTRIBUTES &&
            (attributi & FILE_ATTRIBUTE_DIRECTORY);
        dante_libera(cartella);
        if (errore == ERROR_FILE_NOT_FOUND && cartella_esiste) {
            DanteValore lista = dante_lista_vuota();
            DanteValore r = dante_esito_successo(lista);
            dante_rilascia(lista);
            return r;
        }
        return dante_esito_errore_file("non riesco a elencare la cartella \"", p);
    }
    dante_libera(cartella);
    for (;;) {
        if (wcscmp(voce.cFileName, L".") != 0 &&
            wcscmp(voce.cFileName, L"..") != 0) {
            char* utf8 = dante_win_utf8_da_wide(voce.cFileName);
            if (quanti == capacita) {
                capacita = capacita ? capacita * 2 : 16;
                nomi = (char**)dante_rialloca_array(nomi, capacita, sizeof(char*));
            }
            /* nome non convertibile: U+FFFD, mai saltato in silenzio
               (stessa regola dei confini di input) */
            nomi[quanti] = utf8
                ? dante_testo_sanitizzato(
                      (const unsigned char*)utf8, strlen(utf8))
                : dante_testo_sanitizzato(
                      (const unsigned char*)"\xef\xbf\xbd", 3);
            dante_libera(utf8);
            quanti++;
        }
        if (!FindNextFileW(ricerca, &voce)) break;
    }
    DWORD errore_fine = GetLastError();
    FindClose(ricerca);
    if (errore_fine != ERROR_NO_MORE_FILES) {
        /* errore a meta' elenco: esito di errore, non lista parziale */
        for (size_t i = 0; i < quanti; i++) dante_libera(nomi[i]);
        dante_libera(nomi);
        return dante_esito_errore_file("non riesco a elencare la cartella \"", p);
    }
#else
    DIR* d = opendir(p);
    if (!d) return dante_esito_errore_file("non riesco a elencare la cartella \"", p);
    struct dirent* voce;
    while ((voce = readdir(d)) != NULL) {
        if (strcmp(voce->d_name, ".") == 0 || strcmp(voce->d_name, "..") == 0) continue;
        if (quanti == capacita) {
            capacita = capacita ? capacita * 2 : 16;
            nomi = (char**)dante_rialloca_array(nomi, capacita, sizeof(char*));
        }
        nomi[quanti] = dante_testo_sanitizzato(
            (const unsigned char*)voce->d_name, strlen(voce->d_name));
        quanti++;
    }
    closedir(d);
#endif
    if (quanti > 1) qsort(nomi, quanti, sizeof(char*), dante_confronta_nomi);
    DanteValore lista = dante_lista_vuota();
    for (size_t i = 0; i < quanti; i++) {
        DanteValore nome = dante_testo_prendi(nomi[i]);
        dante_lista_aggiungi_interno(lista.v.oggetto, nome);
        dante_rilascia(nome);
    }
    dante_libera(nomi);
    DanteValore r = dante_esito_successo(lista);
    dante_rilascia(lista);
    return r;
}
DANTE_RUNTIME DanteValore dante_crea_cartella(DanteValore percorso) {
    const char* p = percorso.v.oggetto->v.testo;
#ifdef _WIN32
    wchar_t* w = dante_win_percorso_wide(p);
    if (!w) return dante_esito_errore_file("non riesco a creare la cartella \"", p);
    DWORD attributi = GetFileAttributesW(w);
    int ok = attributi != INVALID_FILE_ATTRIBUTES &&
        (attributi & FILE_ATTRIBUTE_DIRECTORY);
    if (!ok && CreateDirectoryW(w, NULL)) ok = 1;
    if (!ok && GetLastError() == ERROR_ALREADY_EXISTS) {
        /* esistente = successo solo se e' una cartella, come POSIX */
        attributi = GetFileAttributesW(w);
        ok = attributi != INVALID_FILE_ATTRIBUTES &&
            (attributi & FILE_ATTRIBUTE_DIRECTORY);
    }
    dante_libera(w);
    if (ok) return dante_esito_vero();
    return dante_esito_errore_file("non riesco a creare la cartella \"", p);
#else
    struct stat st;
    if (stat(p, &st) == 0 && S_ISDIR(st.st_mode)) return dante_esito_vero();
    if (mkdir(p, 0777) == 0) return dante_esito_vero();
    return dante_esito_errore_file("non riesco a creare la cartella \"", p);
#endif
}
DANTE_RUNTIME DanteValore dante_rimuovi_file(DanteValore percorso) {
    const char* p = percorso.v.oggetto->v.testo;
    /* unlink/DeleteFileW, non remove(): remove() cancella anche le
       cartelle vuote; rimuovi_file deve fallire sulle directory (come
       l'interprete) e rimuovere solo il collegamento se p è un symlink */
#ifdef _WIN32
    wchar_t* w = dante_win_percorso_wide(p);
    int ok = w && DeleteFileW(w);
    dante_libera(w);
    if (ok) return dante_esito_vero();
#else
    if (unlink(p) == 0) return dante_esito_vero();
#endif
    return dante_esito_errore_file("non riesco a rimuovere il file \"", p);
}
DANTE_RUNTIME DanteValore dante_cambia_caso(DanteValore testo, int maiuscolo) {
    const char* s = testo.v.oggetto->v.testo;
    size_t capacita = strlen(s) + 8, lunghezza = 0;
    char* r = (char*)dante_alloc(capacita);
    const char* p = s;
    while (*p) {
        const char* inizio = p;
        unsigned long cp = dante_prossimo_carattere(&p);
        unsigned long nuovo = cp;
        if (maiuscolo) {
            if (cp >= 0x61 && cp <= 0x7a) nuovo = cp - 32;
            else if ((cp >= 0xe0 && cp <= 0xf6) || (cp >= 0xf8 && cp <= 0xfe)) nuovo = cp - 32;
            else if (cp == 0xff) nuovo = 0x178;
        } else {
            if (cp >= 0x41 && cp <= 0x5a) nuovo = cp + 32;
            else if ((cp >= 0xc0 && cp <= 0xd6) || (cp >= 0xd8 && cp <= 0xde)) nuovo = cp + 32;
            else if (cp == 0x178) nuovo = 0xff;
        }
        char codifica[4]; size_t n;
        if (nuovo == cp) {
            n = (size_t)(p - inizio);
            memcpy(codifica, inizio, n);
        } else if (nuovo < 0x80) {
            codifica[0] = (char)nuovo; n = 1;
        } else if (nuovo < 0x800) {
            codifica[0] = (char)(0xc0 | (nuovo >> 6));
            codifica[1] = (char)(0x80 | (nuovo & 0x3f)); n = 2;
        } else {
            codifica[0] = (char)(0xe0 | (nuovo >> 12));
            codifica[1] = (char)(0x80 | ((nuovo >> 6) & 0x3f));
            codifica[2] = (char)(0x80 | (nuovo & 0x3f)); n = 3;
        }
        if (lunghezza + n + 1 > capacita) {
            capacita = (lunghezza + n + 1) * 2;
            r = (char*)dante_rialloca(r, capacita);
        }
        memcpy(r + lunghezza, codifica, n);
        lunghezza += n;
    }
    r[lunghezza] = '\0';
    return dante_testo_prendi(r);
}
DANTE_RUNTIME DanteValore dante_maiuscolo(DanteValore testo) {
    return dante_cambia_caso(testo, 1);
}
DANTE_RUNTIME DanteValore dante_minuscolo(DanteValore testo) {
    return dante_cambia_caso(testo, 0);
}
DANTE_RUNTIME DanteValore dante_taglia_spazi(DanteValore testo) {
    const char* s = testo.v.oggetto->v.testo;
    while (*s == ' ' || *s == '\t' || *s == '\r' || *s == '\n') s++;
    size_t n = strlen(s);
    while (n && (s[n - 1] == ' ' || s[n - 1] == '\t' || s[n - 1] == '\r' || s[n - 1] == '\n')) n--;
    return dante_testo_da(s, n);
}
DANTE_RUNTIME DanteValore dante_dividi_testo(DanteValore testo, DanteValore separatore,
                                              const char* file, int riga, int colonna) {
    const char* s = testo.v.oggetto->v.testo;
    const char* sep = separatore.v.oggetto->v.testo;
    if (!sep[0]) dante_errore(file, riga, colonna, "dividi() vuole un separatore non vuoto");
    DanteValore lista = dante_lista_vuota();
    size_t nsep = strlen(sep);
    const char* inizio = s;
    for (;;) {
        const char* trovato = strstr(inizio, sep);
        DanteValore pezzo = dante_testo_da(inizio,
            trovato ? (size_t)(trovato - inizio) : strlen(inizio));
        dante_lista_aggiungi_interno(lista.v.oggetto, pezzo);
        dante_rilascia(pezzo);
        if (!trovato) break;
        inizio = trovato + nsep;
    }
    return lista;
}
DANTE_RUNTIME DanteValore dante_unisci(DanteValore lista, DanteValore separatore) {
    DanteOggetto* o = lista.v.oggetto;
    const char* sep = separatore.v.oggetto->v.testo;
    /* copia con offset: strcat in ciclo rescansiona il risultato a ogni
       pezzo (O(n^2) sulla lunghezza totale, visto dal benchmark B8) */
    size_t lunghezza_sep = strlen(sep);
    size_t totale = 1;
    for (size_t i = 0; i < o->v.lista.lunghezza; i++)
        totale += strlen(o->v.lista.elementi[i].v.oggetto->v.testo) +
                  (i ? lunghezza_sep : 0);
    char* r = (char*)dante_alloc(totale);
    size_t pos = 0;
    for (size_t i = 0; i < o->v.lista.lunghezza; i++) {
        if (i) { memcpy(r + pos, sep, lunghezza_sep); pos += lunghezza_sep; }
        const char* pezzo = o->v.lista.elementi[i].v.oggetto->v.testo;
        size_t lunghezza_pezzo = strlen(pezzo);
        memcpy(r + pos, pezzo, lunghezza_pezzo);
        pos += lunghezza_pezzo;
    }
    r[pos] = '\0';
    return dante_testo_prendi(r);
}
DANTE_RUNTIME DanteValore dante_contiene_testo(DanteValore testo, DanteValore pezzo) {
    return dante_booleano(strstr(testo.v.oggetto->v.testo,
                                 pezzo.v.oggetto->v.testo) != NULL);
}
DANTE_RUNTIME DanteValore dante_inizia_con(DanteValore testo, DanteValore prefisso) {
    const char* s = testo.v.oggetto->v.testo;
    const char* p = prefisso.v.oggetto->v.testo;
    return dante_booleano(strncmp(s, p, strlen(p)) == 0);
}
DANTE_RUNTIME DanteValore dante_finisce_con(DanteValore testo, DanteValore suffisso) {
    const char* s = testo.v.oggetto->v.testo;
    const char* p = suffisso.v.oggetto->v.testo;
    size_t ns = strlen(s), np = strlen(p);
    return dante_booleano(ns >= np && strcmp(s + ns - np, p) == 0);
}
DANTE_RUNTIME DanteValore dante_sostituisci(DanteValore testo, DanteValore vecchio,
                                             DanteValore nuovo) {
    const char* s = testo.v.oggetto->v.testo;
    const char* v = vecchio.v.oggetto->v.testo;
    const char* n = nuovo.v.oggetto->v.testo;
    if (!v[0]) return dante_ritieni(testo);
    size_t capacita = strlen(s) + 16, lunghezza = 0, nv = strlen(v), nn = strlen(n);
    char* r = (char*)dante_alloc(capacita);
    const char* p = s;
    for (;;) {
        const char* trovato = strstr(p, v);
        size_t pezzo = trovato ? (size_t)(trovato - p) : strlen(p);
        size_t serve = lunghezza + pezzo + (trovato ? nn : 0) + 1;
        if (serve > capacita) {
            capacita = serve * 2;
            r = (char*)dante_rialloca(r, capacita);
        }
        memcpy(r + lunghezza, p, pezzo); lunghezza += pezzo;
        if (!trovato) break;
        memcpy(r + lunghezza, n, nn); lunghezza += nn;
        p = trovato + nv;
    }
    r[lunghezza] = '\0';
    return dante_testo_prendi(r);
}
DANTE_RUNTIME DanteValore dante_radice(DanteValore x) { return dante_numero(sqrt(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_assoluto(DanteValore x) { return dante_numero(fabs(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_pavimento(DanteValore x) { return dante_numero(floor(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_soffitto(DanteValore x) { return dante_numero(ceil(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_seno(DanteValore x) { return dante_numero(sin(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_coseno(DanteValore x) { return dante_numero(cos(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_potenza(DanteValore a, DanteValore b) {
    return dante_numero(pow(a.v.numero, b.v.numero));
}
/* Come Math.min/Math.max dell'interprete: NaN si propaga e tra -0 e
   +0 il minimo è -0, il massimo è +0, in qualunque ordine. */
DANTE_RUNTIME DanteValore dante_minimo(DanteValore a, DanteValore b) {
    double x = a.v.numero, y = b.v.numero;
    if (isnan(x) || isnan(y)) return dante_numero(NAN);
    if (x == 0 && y == 0)
        return dante_numero(signbit(x) || signbit(y) ? -0.0 : 0.0);
    return dante_numero(x < y ? x : y);
}
DANTE_RUNTIME DanteValore dante_massimo(DanteValore a, DanteValore b) {
    double x = a.v.numero, y = b.v.numero;
    if (isnan(x) || isnan(y)) return dante_numero(NAN);
    if (x == 0 && y == 0)
        return dante_numero(signbit(x) && signbit(y) ? -0.0 : 0.0);
    return dante_numero(x > y ? x : y);
}
DANTE_RUNTIME DanteValore dante_ora(void) { return dante_numero((double)time(NULL)); }
DANTE_RUNTIME DanteValore dante_ora_ms(void) {
#ifdef _WIN32
    /* FILETIME: unita' da 100 ns dal 1601-01-01; 116444736000000000 e'
       lo scarto dall'epoca Unix nelle stesse unita' */
    FILETIME ft;
    GetSystemTimeAsFileTime(&ft);
    /* con segno: con l'orologio prima del 1970 la sottrazione senza
       segno traboccava a un numero enorme invece di un ms negativo
       (l'interprete Date.now() e' negativo). Divisione per difetto,
       come il ramo POSIX. */
    long long cento_ns = (long long)(
        ((unsigned long long)ft.dwHighDateTime << 32) | ft.dwLowDateTime);
    long long scarto = cento_ns - 116444736000000000LL;
    long long ms = scarto >= 0 ? scarto / 10000LL
                               : -((-scarto + 9999LL) / 10000LL);
    return dante_numero((double)ms);
#else
    struct timespec adesso;
    clock_gettime(CLOCK_REALTIME, &adesso);
    return dante_numero((double)adesso.tv_sec * 1000.0 +
                        (double)(adesso.tv_nsec / 1000000));
#endif
}
DANTE_RUNTIME DanteValore dante_logaritmo(DanteValore x) { return dante_numero(log(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_tangente(DanteValore x) { return dante_numero(tan(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_codice_carattere(DanteValore testo,
                                                 const char* file, int riga,
                                                 int colonna) {
    const char* p = testo.v.oggetto->v.testo;
    if (!*p)
        dante_errore(file, riga, colonna,
                     "codice_carattere() vuole un testo non vuoto");
    return dante_numero((double)dante_prossimo_carattere(&p));
}
DANTE_RUNTIME DanteValore dante_carattere_da_codice(DanteValore codice) {
    double c = codice.v.numero;
    /* NUL (0) escluso: il testo Dante non lo contiene; surrogati
       D800-DFFF non sono codepoint Unicode validi (come interprete) */
    if (!isfinite(c) || c != floor(c) || c < 1 || c > 0x10FFFF ||
        (c >= 0xD800 && c <= 0xDFFF)) {
        char* sc = dante_formatta_numero(c);
        size_t n = strlen(sc) + 32;
        char* buffer = (char*)dante_alloc(n);
        snprintf(buffer, n, "codice carattere non valido: %s", sc);
        dante_libera(sc);
        DanteValore messaggio = dante_testo_prendi(buffer);
        DanteValore r = dante_esito_errore(messaggio);
        dante_rilascia(messaggio);
        return r;
    }
    unsigned long cp = (unsigned long)c;
    char* r = (char*)dante_alloc(5);
    if (cp < 0x80) {
        r[0] = (char)cp; r[1] = '\0';
    } else if (cp < 0x800) {
        r[0] = (char)(0xc0 | (cp >> 6));
        r[1] = (char)(0x80 | (cp & 0x3f)); r[2] = '\0';
    } else if (cp < 0x10000) {
        r[0] = (char)(0xe0 | (cp >> 12));
        r[1] = (char)(0x80 | ((cp >> 6) & 0x3f));
        r[2] = (char)(0x80 | (cp & 0x3f)); r[3] = '\0';
    } else {
        r[0] = (char)(0xf0 | (cp >> 18));
        r[1] = (char)(0x80 | ((cp >> 12) & 0x3f));
        r[2] = (char)(0x80 | ((cp >> 6) & 0x3f));
        r[3] = (char)(0x80 | (cp & 0x3f)); r[4] = '\0';
    }
    DanteValore carattere = dante_testo_prendi(r);
    DanteValore esito = dante_esito_successo(carattere);
    dante_rilascia(carattere);
    return esito;
}
DANTE_RUNTIME DanteValore dante_aspetta(DanteValore secondi, const char* file,
                                        int riga, int colonna) {
    double s = secondi.v.numero;
    /* +Infinity è un errore (come l'interprete): aspettare per sempre
       non è un'attesa. NaN e valori <= 0 non aspettano, in entrambi. */
    if (isinf(s) && s > 0)
        dante_errore(file, riga, colonna,
                     "aspetta() vuole un numero di secondi finito, non Infinity");
    if (s > 0 && !isnan(s)) {
        /* clamp prima dei cast: 1e30 in time_t/clock_t è UB
           (float-cast-overflow); oltre ~31 anni l'attesa è comunque
           effettivamente infinita, e l'interprete clampa uguale */
        if (s > 1000000000.0) s = 1000000000.0;
#ifdef _WIN32
        /* Sleep a pezzi di un giorno: il clamp a 1e9 secondi supera i
           millisecondi di un DWORD, e niente busy-wait */
        double millisecondi = s * 1000.0;
        while (millisecondi > 0) {
            DWORD pezzo = millisecondi > 86400000.0
                ? 86400000UL : (DWORD)(millisecondi + 0.5);
            if (pezzo == 0) pezzo = 1;
            Sleep(pezzo);
            millisecondi -= (double)pezzo;
        }
#else
        struct timespec attesa;
        attesa.tv_sec = (time_t)s;
        attesa.tv_nsec = (long)((s - (double)attesa.tv_sec) * 1000000000.0);
        if (attesa.tv_nsec >= 1000000000L) { attesa.tv_sec++; attesa.tv_nsec -= 1000000000L; }
        if (attesa.tv_nsec < 0) attesa.tv_nsec = 0;
        nanosleep(&attesa, NULL);
#endif
    }
    return dante_niente();
}
DANTE_RUNTIME DanteValore dante_inverti(DanteValore lista) {
    DanteOggetto* o = lista.v.oggetto;
    DanteValore r = dante_lista_vuota();
    for (size_t i = o->v.lista.lunghezza; i > 0; i--)
        dante_lista_aggiungi_interno(r.v.oggetto, o->v.lista.elementi[i - 1]);
    return r;
}
/* Ordine di ordina: crescente, NaN per ultimo (NaN contro NaN e' pari,
   come nell'interprete); -0 e +0 sono pari, l'infinito ordina ai bordi. */
DANTE_RUNTIME int dante_confronta_elementi(DanteValore a, DanteValore b) {
    if (a.tipo == DANTE_TESTO)
        return dante_confronta_testi(a.v.oggetto->v.testo, b.v.oggetto->v.testo);
    if (isnan(a.v.numero)) return isnan(b.v.numero) ? 0 : 1;
    if (isnan(b.v.numero)) return -1;
    return a.v.numero < b.v.numero ? -1 : a.v.numero > b.v.numero ? 1 : 0;
}
/* Merge sort iterativo (bottom-up) stabile, O(n log n) (B8; prima era
   insertion sort O(n^2), stabile anche lui): a parita' si prende dalla
   meta' sinistra, cosi' gli elementi pari (anche -0/+0 e NaN tra loro)
   restano nell'ordine originale, come Array.sort dell'interprete.
   Il buffer ausiliario contiene copie degli stessi DanteValore gia'
   ritenuti dalla lista risultato: si libera il buffer, non gli elementi. */
DANTE_RUNTIME DanteValore dante_ordina(DanteValore lista) {
    DanteOggetto* o = lista.v.oggetto;
    DanteValore r = dante_lista_vuota();
    for (size_t i = 0; i < o->v.lista.lunghezza; i++)
        dante_lista_aggiungi_interno(r.v.oggetto, o->v.lista.elementi[i]);
    size_t n = r.v.oggetto->v.lista.lunghezza;
    if (n < 2) return r;
    DanteValore* elementi = r.v.oggetto->v.lista.elementi;
    DanteValore* ausiliario =
        (DanteValore*)dante_alloc_array(n, sizeof(DanteValore));
    DanteValore* sorgente = elementi;
    DanteValore* destinazione = ausiliario;
    for (size_t larghezza = 1; larghezza < n;
         larghezza = larghezza > n / 2 ? n : larghezza * 2) {
        for (size_t inizio = 0; inizio < n; inizio += 2 * larghezza) {
            size_t centro = inizio + larghezza < n ? inizio + larghezza : n;
            size_t fine = inizio + 2 * larghezza < n
                              ? inizio + 2 * larghezza : n;
            size_t sx = inizio, dx = centro, k = inizio;
            while (sx < centro && dx < fine)
                destinazione[k++] =
                    dante_confronta_elementi(sorgente[sx], sorgente[dx]) <= 0
                        ? sorgente[sx++] : sorgente[dx++];
            while (sx < centro) destinazione[k++] = sorgente[sx++];
            while (dx < fine) destinazione[k++] = sorgente[dx++];
            if (fine == n) break; /* inizio += 2*larghezza puo' traboccare */
        }
        DanteValore* scambia = sorgente;
        sorgente = destinazione;
        destinazione = scambia;
    }
    if (sorgente != elementi)
        memcpy(elementi, sorgente, n * sizeof(DanteValore));
    dante_libera(ausiliario);
    return r;
}
DANTE_RUNTIME DanteValore dante_primo(DanteValore lista) {
    DanteOggetto* o = lista.v.oggetto;
    if (!o->v.lista.lunghezza) return dante_forse_assente();
    return dante_como_forse(dante_ritieni(o->v.lista.elementi[0]));
}
DANTE_RUNTIME DanteValore dante_ultimo(DanteValore lista) {
    DanteOggetto* o = lista.v.oggetto;
    if (!o->v.lista.lunghezza) return dante_forse_assente();
    return dante_como_forse(dante_ritieni(o->v.lista.elementi[o->v.lista.lunghezza - 1]));
}
/* --- std/processo.dante: argomenti, ambiente, stderr, uscita, cwd.
   Byte da argv/ambiente/cwd si decodificano come ai confini di input
   (C-09): UTF-8 invalido e NUL diventano U+FFFD, mai troncamenti. --- */
DANTE_RUNTIME DanteValore dante_argomenti(void) {
    DanteValore lista = dante_lista_vuota();
#ifdef _WIN32
    /* argv wide dalla riga di comando vera: gli argv ANSI del main
       perderebbero i caratteri fuori codepage. Se la conversione
       fallisce, ripiego sugli argv ANSI sanitizzati come byte. */
    int quanti = 0;
    wchar_t** argomenti_w = CommandLineToArgvW(GetCommandLineW(), &quanti);
    if (argomenti_w) {
        for (int i = 1; i < quanti; i++) {
            char* utf8 = dante_win_utf8_da_wide(argomenti_w[i]);
            /* conversione fallita: U+FFFD come ai confini di input,
               mai testo vuoto silenzioso */
            DanteValore testo = dante_testo_prendi(dante_testo_sanitizzato(
                (const unsigned char*)(utf8 ? utf8 : "\xef\xbf\xbd"),
                utf8 ? strlen(utf8) : 3));
            dante_libera(utf8);
            dante_lista_aggiungi_interno(lista.v.oggetto, testo);
            dante_rilascia(testo);
        }
        LocalFree(argomenti_w);
        return lista;
    }
#endif
    for (int i = 1; i < dante_argc; i++) {
        const char* a = dante_argv[i] ? dante_argv[i] : "";
        DanteValore testo = dante_testo_prendi(dante_testo_sanitizzato(
            (const unsigned char*)a, strlen(a)));
        dante_lista_aggiungi_interno(lista.v.oggetto, testo);
        dante_rilascia(testo);
    }
    return lista;
}
DANTE_RUNTIME DanteValore dante_variabile_ambiente(DanteValore nome) {
    const char* n = nome.v.oggetto->v.testo;
    /* nome vuoto o con "=": niente, senza chiamare getenv (il testo
       Dante non contiene NUL, quindi il controllo NUL e' implicito) */
    if (!n[0] || strchr(n, '=')) return dante_forse_assente();
#ifdef _WIN32
    wchar_t* nome_w = dante_win_wide_da_utf8(n);
    if (!nome_w) return dante_forse_assente();
    DWORD quanti = GetEnvironmentVariableW(nome_w, NULL, 0);
    if (quanti == 0) { /* assente (ERROR_ENVVAR_NOT_FOUND) */
        dante_libera(nome_w);
        return dante_forse_assente();
    }
    wchar_t* valore_w = NULL;
    for (int tentativo = 0; tentativo < 16; tentativo++) {
        valore_w = (wchar_t*)dante_alloc_array(quanti, sizeof(wchar_t));
        /* scritti == 0 puo' essere il valore vuoto "" (quanti == 1,
           solo il NUL) oppure un errore/cancellazione tra le due
           chiamate: si distingue con GetLastError azzerato prima. */
        SetLastError(ERROR_SUCCESS);
        DWORD scritti = GetEnvironmentVariableW(nome_w, valore_w, quanti);
        if (scritti < quanti &&
            (scritti > 0 || GetLastError() == ERROR_SUCCESS))
            break; /* valore letto, vuoto compreso */
        dante_libera(valore_w);
        valore_w = NULL;
        if (scritti == 0) break; /* sparita tra le chiamate: niente */
        quanti = scritti; /* cresciuta tra le chiamate: riprova */
    }
    dante_libera(nome_w);
    if (!valore_w) return dante_forse_assente();
    char* utf8 = dante_win_utf8_da_wide(valore_w);
    dante_libera(valore_w);
    if (!utf8) return dante_forse_assente();
    DanteValore r = dante_como_forse(dante_testo_prendi(
        dante_testo_sanitizzato((const unsigned char*)utf8, strlen(utf8))));
    dante_libera(utf8);
    return r;
#else
    const char* valore = getenv(n);
    if (!valore) return dante_forse_assente();
    return dante_como_forse(dante_testo_prendi(dante_testo_sanitizzato(
        (const unsigned char*)valore, strlen(valore))));
#endif
}
DANTE_RUNTIME DanteValore dante_scrivi_errore(DanteValore messaggio) {
    fflush(stdout); /* l'output gia' prodotto precede l'errore anche su pipe */
    fputs(messaggio.v.oggetto->v.testo, stderr);
    fputc('\n', stderr);
    fflush(stderr);
    return dante_niente();
}
DANTE_RUNTIME DanteValore dante_esci(DanteValore codice, const char* file,
                                     int riga, int colonna) {
    double v = codice.v.numero;
    if (!(v >= 0 && v <= 255 && v == floor(v))) {
        char* numero = dante_formatta_numero(v);
        dante_prefisso_errore(file, riga, colonna);
        fprintf(stderr,
                "esci() vuole un codice intero tra 0 e 255, non %s\n", numero);
        dante_libera(numero);
        dante_uscita_errore();
    }
    fflush(stdout);
    fflush(stderr);
    if (getenv("DANTE_STATISTICHE_MEMORIA"))
        fprintf(stderr, "allocazioni vive: %ld\n", dante_allocazioni_vive);
    /* i valori ancora vivi li libera il registro (o il sistema
       operativo a fine processo): esci non svolge gli scope */
    dante_pulisci_tutto();
    exit((int)v);
    return dante_niente(); /* irraggiungibile */
}
DANTE_RUNTIME DanteValore dante_cartella_corrente(const char* file,
                                                  int riga, int colonna) {
#ifdef _WIN32
    DWORD quanti = GetCurrentDirectoryW(0, NULL);
    for (int tentativo = 0; quanti > 0 && tentativo < 16; tentativo++) {
        wchar_t* w = (wchar_t*)dante_alloc_array(quanti, sizeof(wchar_t));
        DWORD scritti = GetCurrentDirectoryW(quanti, w);
        if (scritti > 0 && scritti < quanti) {
            char* utf8 = dante_win_utf8_da_wide(w);
            dante_libera(w);
            if (utf8) {
                char* pulito = dante_testo_sanitizzato(
                    (const unsigned char*)utf8, strlen(utf8));
                dante_libera(utf8);
                return dante_testo_prendi(pulito);
            }
            break;
        }
        dante_libera(w);
        if (scritti == 0) break;
        quanti = scritti; /* cresciuta tra le chiamate: riprova */
    }
    dante_errore(file, riga, colonna,
                 "non riesco a leggere la cartella corrente");
    return dante_niente(); /* irraggiungibile */
#else
    size_t capacita = 256;
    for (;;) {
        char* buffer = (char*)dante_alloc(capacita);
        if (getcwd(buffer, capacita)) {
            char* pulito = dante_testo_sanitizzato(
                (const unsigned char*)buffer, strlen(buffer));
            dante_libera(buffer);
            return dante_testo_prendi(pulito);
        }
        int errore = errno;
        dante_libera(buffer);
        if (errore != ERANGE) break;
        capacita *= 2;
    }
    dante_errore(file, riga, colonna,
                 "non riesco a leggere la cartella corrente");
    return dante_niente(); /* irraggiungibile */
#endif
}

DANTE_RUNTIME DanteValore dante_verifica(DanteValore condizione, DanteValore messaggio,
                                         const char* file, int riga, int colonna) {
    if (!condizione.v.booleano) {
        dante_prefisso_errore(file, riga, colonna);
        fprintf(stderr, "verifica fallita: %s\n", messaggio.v.oggetto->v.testo);
        dante_uscita_errore();
    }
    return dante_niente();
}
DANTE_RUNTIME void dante_controlla_profondita(const char* file, int riga, int colonna) {
    if (++dante_profondita > 1000)
        dante_errore(file, riga, colonna, "troppe chiamate annidate (oltre 1000): forse una funzione chiama se stessa senza fermarsi?");
}
`;

// Codifica iniettiva dei nomi Dante in identificatori C: "_" diventa
// "__" e ogni altro carattere non [A-Za-z0-9] diventa "_u<hex>_", così
// "aè" (a_ue8_) e "a_ue8_" (a__ue8__) restano simboli distinti e la
// decodifica è univoca. I nomi accentati italiani restano validi.
function nomeC(prefisso, nome) {
  let out = prefisso;
  for (const ch of nome) {
    if (/[A-Za-z0-9]/.test(ch)) out += ch;
    else if (ch === '_') out += '__';
    else out += `_u${ch.codePointAt(0).toString(16)}_`;
  }
  return out;
}
const tempC = (t) => t.replace('%', '');
// [file, riga, colonna] per gli errori runtime nativi: il file viene
// dallo span (modulo/libreria inclusi), con il file principale come
// ripiego; null = formato "Riga r, colonna c" come l'interprete senza file
function posizione(span, nomeFile) {
  const file = (span && span.nomeFile) || nomeFile || null;
  return [file ? JSON.stringify(file) : 'NULL',
    span ? span.riga || 1 : 1, span ? span.colonna || 1 : 1];
}
const avvolgi = (tipo) => (tipo && tipo.startsWith('forse ') ? 1 : 0);
function costanteC(istr) {
  const v = istr.valore;
  if (v === null) return istr.tipo && istr.tipo.startsWith('forse ') ? 'dante_forse_assente()' : 'dante_niente()';
  if (typeof v === 'string') return `dante_testo_copia(${JSON.stringify(v)})`;
  if (typeof v === 'boolean') return `dante_booleano(${v ? 1 : 0})`;
  if (Array.isArray(v)) return 'dante_lista_vuota()';
  if (Number.isNaN(v)) return 'dante_numero(NAN)';
  if (!Number.isFinite(v)) return `dante_numero(${v > 0 ? 'INFINITY' : '-INFINITY'})`;
  if (Object.is(v, -0)) return 'dante_numero(-0.0)';
  // sempre forma double: String(1e20) è "100000000000000000000", che in
  // C sarebbe un letterale intero fuori range (valore sbagliato in
  // silenzio); con ".0" è il double esatto, come nell'interprete
  const testo = String(v);
  return `dante_numero(${/[.eE]/.test(testo) ? testo : testo + '.0'})`;
}

// operazioni IR della libreria standard (0.8) -> funzione runtime C
const OPS_STD_C = {
  leggi_file: 'dante_leggi_file', scrivi_file: 'dante_scrivi_file',
  aggiungi_a_file: 'dante_aggiungi_a_file', esiste: 'dante_esiste',
  elenca_cartella: 'dante_elenca_cartella', crea_cartella: 'dante_crea_cartella',
  rimuovi_file: 'dante_rimuovi_file', maiuscolo: 'dante_maiuscolo',
  minuscolo: 'dante_minuscolo', taglia_spazi: 'dante_taglia_spazi',
  unisci: 'dante_unisci', contiene_testo: 'dante_contiene_testo',
  inizia_con: 'dante_inizia_con', finisce_con: 'dante_finisce_con',
  sostituisci: 'dante_sostituisci', radice: 'dante_radice',
  assoluto: 'dante_assoluto', pavimento: 'dante_pavimento',
  soffitto: 'dante_soffitto', seno: 'dante_seno', coseno: 'dante_coseno',
  potenza: 'dante_potenza', minimo: 'dante_minimo', massimo: 'dante_massimo',
  ora: 'dante_ora', ora_ms: 'dante_ora_ms', logaritmo: 'dante_logaritmo',
  tangente: 'dante_tangente', carattere_da_codice: 'dante_carattere_da_codice',
  numero_esito: 'dante_numero_esito', argomenti: 'dante_argomenti',
  variabile_ambiente: 'dante_variabile_ambiente',
  scrivi_errore: 'dante_scrivi_errore',
  inverti: 'dante_inverti',
  ordina: 'dante_ordina', primo: 'dante_primo', ultimo: 'dante_ultimo',
};

function istruzioneC(istr, pad, ctx) {
  const [file, riga, colonna] = posizione(istr.span, ctx.nomeFile);
  const ops = istr.operandi.map(tempC);
  const risultato = istr.risultato ? tempC(istr.risultato) : null;
  const decl = (expr) => `${pad}DanteValore ${risultato} DANTE_MAI_USATA = ${expr};`;
  if (OPS_STD_C[istr.op]) return decl(`${OPS_STD_C[istr.op]}(${ops.join(', ')})`);
  if (istr.op === 'verifica')
    return decl(`dante_verifica(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna})`);
  if (istr.op === 'dividi_testo')
    return decl(`dante_dividi_testo(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna})`);
  if (istr.op === 'aspetta')
    return decl(`dante_aspetta(${ops[0]}, ${file}, ${riga}, ${colonna})`);
  if (istr.op === 'esci')
    return decl(`dante_esci(${ops[0]}, ${file}, ${riga}, ${colonna})`);
  if (istr.op === 'cartella_corrente')
    return decl(`dante_cartella_corrente(${file}, ${riga}, ${colonna})`);
  if (istr.op === 'codice_carattere')
    return decl(`dante_codice_carattere(${ops[0]}, ${file}, ${riga}, ${colonna})`);
  switch (istr.op) {
    case 'costante': return decl(costanteC(istr));
    case 'leggi_variabile':
      return decl(`dante_ritieni(${istr.ambito === 'globale' ? nomeC('dg_', istr.nome) : nomeC('dv_', istr.nome)})`);
    case 'scrivi_variabile':
      return `${pad}dante_assegna_slot(&${istr.ambito === 'globale' ? nomeC('dg_', istr.nome) : nomeC('dv_', istr.nome)}, ${ops[0]});`;
    case 'somma': return decl(`dante_numero(${ops[0]}.v.numero + ${ops[1]}.v.numero)`);
    case 'sottrai': return decl(`dante_numero(${ops[0]}.v.numero - ${ops[1]}.v.numero)`);
    case 'moltiplica': return decl(`dante_numero(${ops[0]}.v.numero * ${ops[1]}.v.numero)`);
    case 'dividi': return decl(`dante_dividi(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna})`);
    case 'modulo': return decl(`dante_modulo(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna})`);
    case 'concatena': return decl(`dante_concatena(${ops[0]}, ${ops[1]})`);
    case 'uguale': return decl(`dante_booleano(dante_uguali(${ops[0]}, ${ops[1]}))`);
    case 'diverso': return decl(`dante_booleano(!dante_uguali(${ops[0]}, ${ops[1]}))`);
    case 'maggiore': case 'minore': case 'maggiore_uguale': case 'minore_uguale': {
      const segno = { maggiore: '>', minore: '<', maggiore_uguale: '>=', minore_uguale: '<=' }[istr.op];
      const confronto = istr.tipiOperandi[0] === 'testo'
        ? `dante_confronta_testi(${ops[0]}.v.oggetto->v.testo, ${ops[1]}.v.oggetto->v.testo) ${segno} 0`
        : `${ops[0]}.v.numero ${segno} ${ops[1]}.v.numero`;
      return decl(`dante_booleano(${confronto})`);
    }
    case 'nega': return decl(`dante_numero(-${ops[0]}.v.numero)`);
    case 'non': return decl(`dante_booleano(!${ops[0]}.v.booleano)`);
    case 'chiamata':
      return [
        `${pad}dante_controlla_profondita(${file}, ${riga}, ${colonna});`,
        decl(`${nomeC('df_', istr.nome)}(${ops.join(', ')})`),
        `${pad}dante_profondita--;`,
      ].join('\n');
    case 'lunghezza': return decl(`dante_numero(dante_lunghezza(${ops[0]}))`);
    case 'aggiungi': return decl(`dante_aggiungi(${ops[0]}, ${ops[1]})`);
    case 'converti_numero': return decl(`dante_converti_numero(${ops[0]}, ${file}, ${riga}, ${colonna})`);
    case 'converti_testo': return decl(`dante_converti_testo(${ops[0]})`);
    case 'formatta': return decl(`dante_formatta_valore(${ops[0]})`);
    case 'casuale': return decl(`dante_casuale(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna})`);
    case 'arrotonda': return decl(`dante_arrotonda(${ops[0]})`);
    case 'oppure': return decl(`dante_oppure(${ops[0]}, ${ops[1]})`);
    case 'chiedi': return decl(`dante_chiedi(${JSON.stringify(istr.domanda || '')})`);
    case 'lista': {
      const righe = [decl('dante_lista_vuota()')];
      for (const op of ops) righe.push(`${pad}dante_lista_aggiungi_interno(${risultato}.v.oggetto, ${op});`);
      return righe.join('\n');
    }
    case 'indice': return decl(`dante_indice(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna}, ${avvolgi(istr.tipo)})`);
    case 'imposta_indice':
      return `${pad}dante_imposta_indice(${ops[0]}, ${ops[1]}, ${ops[2]}, ${file}, ${riga}, ${colonna});`;
    case 'crea_forse': return decl(`dante_forse(${ops[0]})`);
    case 'forse_presente':
      return decl(`dante_booleano(${ops[0]}.tipo != DANTE_FORSE || ${ops[0]}.v.oggetto != NULL)`);
    case 'forse_valore': return decl(`dante_forse_valore(${ops[0]}, ${file}, ${riga}, ${colonna})`);
    case 'copia': return decl(`dante_ritieni(${ops[0]})`);
    case 'dizionario': {
      const righe = [decl('dante_dizionario_vuoto()')];
      for (let i = 0; i < ops.length; i += 2)
        righe.push(`${pad}dante_imposta_chiave(${risultato}, ${ops[i]}, ${ops[i + 1]});`);
      return righe.join('\n');
    }
    case 'chiave': return decl(`dante_chiave(${ops[0]}, ${ops[1]})`);
    case 'chiave_valore':
      return decl(`dante_chiave_valore(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna}, ${avvolgi(istr.tipo)})`);
    case 'imposta_chiave':
      return `${pad}dante_imposta_chiave(${ops[0]}, ${ops[1]}, ${ops[2]});`;
    case 'chiavi': return decl(`dante_chiavi(${ops[0]})`);
    case 'caratteri': return decl(`dante_caratteri(${ops[0]})`);
    case 'contiene': return decl(`dante_contiene(${ops[0]}, ${ops[1]})`);
    case 'rimuovi': return decl(`dante_rimuovi(${ops[0]}, ${ops[1]})`);
    case 'struttura': {
      const righe = [];
      let nomi = 'NULL';
      if (istr.campi.length) {
        nomi = `dante_nomi_${risultato}`;
        righe.push(`${pad}static const char* ${nomi}[] = { ${istr.campi.map((c) => JSON.stringify(c)).join(', ')} };`);
      }
      righe.push(decl(`dante_struttura(${JSON.stringify(istr.nomeTipo)}, ${istr.campi.length}, ${nomi})`));
      ops.forEach((op, i) => righe.push(`${pad}dante_imposta_campo(${risultato}, ${i}, ${op});`));
      return righe.join('\n');
    }
    case 'campo': return decl(`dante_campo(${ops[0]}, ${istr.indiceCampo}, ${avvolgi(istr.tipo)})`);
    case 'imposta_campo':
      return `${pad}dante_imposta_campo(${ops[0]}, ${istr.indiceCampo}, ${ops[1]});`;
    case 'enumerazione': {
      const righe = [decl(
        `dante_enumerazione(${JSON.stringify(istr.nomeTipo)}, ${JSON.stringify(istr.variante)}, ${istr.indiceVariante}, ${ops.length})`)];
      ops.forEach((op, i) =>
        righe.push(`${pad}dante_imposta_valore_variante(${risultato}, ${i}, ${op});`));
      return righe.join('\n');
    }
    case 'variante_uguale':
      return decl(`dante_booleano(${ops[0]}.v.oggetto->v.enumerazione.indice == ${istr.indiceVariante})`);
    case 'variante_valore':
      return decl(`dante_variante_valore(${ops[0]}, ${istr.indiceValore}, ${avvolgi(istr.tipo)})`);
    case 'esito_successo': return decl(`dante_esito_successo(${ops[0]})`);
    case 'esito_errore': return decl(`dante_esito_errore(${ops[0]})`);
    case 'esito_riuscito':
      return decl(`dante_booleano(${ops[0]}.v.oggetto->v.contenitore.riuscito)`);
    case 'esito_valore': return decl(`dante_esito_valore(${ops[0]}, ${avvolgi(istr.tipo)})`);
    case 'esito_messaggio': return decl(`dante_esito_messaggio(${ops[0]})`);
    case 'prova': {
      // se l'esito è un errore lo restituisce subito (propagazione),
      // liberando slot locali e temporanei del blocco vivi attraverso la
      // prova (audit B1: il loro ultimo uso è dopo, irraggiungibile in
      // questo ramo); altrimenti ne estrae il valore
      const righe = [`${pad}DanteValore ${risultato} DANTE_MAI_USATA;`];
      righe.push(`${pad}if (!${ops[0]}.v.oggetto->v.contenitore.riuscito) {`);
      for (const temp of ctx.temporaneiVivi || [])
        righe.push(`${pad}    dante_rilascia(${tempC(temp)});`);
      for (const locale of ctx.locali)
        righe.push(`${pad}    dante_rilascia(${nomeC('dv_', locale.nome)});`);
      righe.push(`${pad}    return ${ops[0]};`);
      righe.push(`${pad}}`);
      righe.push(`${pad}${risultato} = dante_esito_valore(${ops[0]}, ${avvolgi(istr.tipo)});`);
      righe.push(`${pad}dante_rilascia(${ops[0]});`);
      return righe.join('\n');
    }
    case 'stampa': {
      const righe = [];
      ops.forEach((op, i) => {
        if (i) righe.push(`${pad}printf(" ");`);
        righe.push(`${pad}dante_stampa_valore(${op});`);
      });
      righe.push(`${pad}printf("\\n");`);
      return righe.join('\n');
    }
    default: throw new Error(`backend C: operazione IR non supportata "${istr.op}"`);
  }
}

function funzioneC(fn, globali, opzioni = {}) {
  const pad = '    ';
  const nomeFn = fn.principale ? 'dante_principale' : nomeC('df_', fn.nome);
  const params = fn.parametri.map((p) => `DanteValore ${nomeC('dp_', p.nome)}`).join(', ') || 'void';
  const destinazioni = new Set();
  for (const b of fn.blocchi) {
    const t = b.terminatore;
    if (t.tipo === 'salto') destinazioni.add(t.destinazione);
    if (t.tipo === 'salto_se') { destinazioni.add(t.vero); destinazioni.add(t.falso); }
  }
  const righe = [`DANTE_RUNTIME DanteValore ${nomeFn}(${params}) {`];
  for (const locale of fn.locali) {
    const init = locale.parametro
      ? `dante_ritieni(${nomeC('dp_', locale.nome)})` : 'dante_niente()';
    righe.push(`${pad}DanteValore ${nomeC('dv_', locale.nome)} DANTE_MAI_USATA = ${init};`);
  }
  const liberaLocali = () => fn.locali.map((l) => `${pad}dante_rilascia(${nomeC('dv_', l.nome)});`);
  for (const blocco of fn.blocchi) {
    if (destinazioni.has(blocco.nome)) righe.push(`${blocco.nome.replace(/\./g, '_')}:;`);
    // ultimo uso di ogni temporaneo nel blocco: dopo, si rilascia il
    // riferimento posseduto dal temporaneo (docs/MEMORIA.md)
    const ultimoUso = new Map();
    blocco.istruzioni.forEach((istr, i) => {
      for (const op of istr.operandi) ultimoUso.set(op, i);
    });
    const definiti = [];
    blocco.istruzioni.forEach((istr, i) => {
      // 0.7 --debug: #line mappa il C generato sulle righe Dante (gdb)
      if (opzioni.debug && istr.span && istr.span.riga)
        righe.push(`#line ${istr.span.riga} ${JSON.stringify(istr.span.nomeFile || opzioni.nomeFile || 'programma.dante')}`);
      // temporanei definiti prima di una prova e usati dopo (o nel
      // terminatore): nel ramo errore vanno rilasciati lì (audit B1).
      // L'operando esito è escluso: la proprietà passa al chiamante.
      const temporaneiVivi = istr.op === 'prova'
        ? definiti.filter((temp) => temp !== istr.operandi[0] &&
            ((ultimoUso.get(temp) ?? -1) > i ||
             blocco.terminatore.valore === temp ||
             blocco.terminatore.condizione === temp))
        : [];
      righe.push(istruzioneC(istr, pad, { locali: fn.locali, temporaneiVivi, nomeFile: opzioni.nomeFile }));
      if (istr.risultato) definiti.push(istr.risultato);
      for (const op of istr.operandi) {
        if (ultimoUso.get(op) === i && istr.op !== 'prova')
          righe.push(`${pad}dante_rilascia(${tempC(op)});`);
      }
      if (istr.risultato && !ultimoUso.has(istr.risultato) &&
          !(blocco.terminatore.valore === istr.risultato) &&
          !(blocco.terminatore.condizione === istr.risultato))
        righe.push(`${pad}dante_rilascia(${tempC(istr.risultato)});`);
    });
    const t = blocco.terminatore;
    if (t.tipo === 'salto') righe.push(`${pad}goto ${t.destinazione.replace(/\./g, '_')};`);
    else if (t.tipo === 'salto_se') {
      righe.push(`${pad}{ int dante_condizione = ${tempC(t.condizione)}.v.booleano;`);
      righe.push(`${pad}  dante_rilascia(${tempC(t.condizione)});`);
      righe.push(`${pad}  if (dante_condizione) goto ${t.vero.replace(/\./g, '_')}; else goto ${t.falso.replace(/\./g, '_')}; }`);
    } else if (t.tipo === 'restituisci') {
      righe.push(...liberaLocali());
      righe.push(`${pad}return ${t.valore ? tempC(t.valore) : 'dante_niente()'};`);
    } else { /* fine: programma principale, libera locali e globali */
      righe.push(...liberaLocali());
      for (const g of [...globali].reverse())
        righe.push(`${pad}dante_rilascia(${nomeC('dg_', g.nome)});`);
      righe.push(`${pad}return dante_niente();`);
    }
  }
  righe.push('}');
  return righe.join('\n');
}

function generaCDaIR(programma, opzioni = {}) {
  verificaIR(programma);
  // nomeFile finisce come letterale C (posizione/#line): stessa forma
  // sicura degli span verificati, niente NUL/surrogati/non-testi
  const nomeFile = opzioni && opzioni.nomeFile;
  if (nomeFile !== undefined && nomeFile !== null && !testoSicuroIR(nomeFile))
    throw new ErroreDante(
      'nomeFile non valido per il backend C: serve un testo senza NUL o surrogati solitari',
      null, null, 'dante.ir-non-valida');
  const prototipi = programma.funzioni
    .filter((fn) => !fn.principale)
    .map((fn) => `DANTE_RUNTIME DanteValore ${nomeC('df_', fn.nome)}(${fn.parametri.map((p) => `DanteValore ${nomeC('dp_', p.nome)}`).join(', ') || 'void'});`)
    .join('\n');
  const globali = programma.globali
    .map((g) => `static DanteValore ${nomeC('dg_', g.nome)};`)
    .join('\n');
  const funzioni = programma.funzioni.map((fn) => funzioneC(fn, programma.globali, opzioni)).join('\n\n');
  return `/* Generato dal compilatore Dante (backend C, ABI in docs/ABI.md,
   memoria a conteggio dei riferimenti in docs/MEMORIA.md).
   Runtime: Copyright (c) 2026 Tushi, licenza MIT (vedi LICENSE).
   Non modificare a mano: rigenera dal sorgente .dante. */
${RUNTIME_C}
${globali ? globali + '\n' : ''}${prototipi ? prototipi + '\n\n' : ''}${funzioni}

int main(int argc, char** argv) {
#ifdef _WIN32
    /* Output identico su ogni piattaforma: la modalita' testo CRT
       tradurrebbe \n in \r\n, rompendo la conformita' con
       l'interprete. stdout/stderr binari (UTF-8 grezzo). */
    _setmode(_fileno(stdout), _O_BINARY);
    _setmode(_fileno(stderr), _O_BINARY);
#endif
    dante_argc = argc;
    dante_argv = argv;
    srand((unsigned)time(NULL));
    dante_principale();
    if (getenv("DANTE_STATISTICHE_MEMORIA"))
        fprintf(stderr, "allocazioni vive: %ld\\n", dante_allocazioni_vive);
    return 0;
}
`;
}

function generaC(sorgente, nomeFile, opzioni = {}) {
  return generaCDaIR(generaIR(sorgente, nomeFile, opzioni),
    { debug: !!opzioni.debug, nomeFile });
}

module.exports = { generaC, generaCDaIR };

});
__danteDefinisci("src/formatta.js", function (module, exports, require) {
'use strict';
// Formatter Dante (0.7): stampa l'AST in forma canonica (indentazione 4
// spazi, graffe sulla stessa riga, una istruzione per riga), conservando
// commenti e righe vuote (al massimo una). Proprietà verificate dai test:
// idempotente (formatta(formatta(x)) == formatta(x)) e preserva la
// semantica (gli esempi formattati passano conformità interprete/nativo).
const { analizzaSintassi } = require('./parser.js');

function rigaFine(nodo) {
  let fine = nodo && nodo.riga ? nodo.riga : 0;
  const visita = (v) => {
    if (!v || typeof v !== 'object') return;
    if (v.span && v.span.fineRiga) fine = Math.max(fine, v.span.fineRiga);
    if (typeof v.fineRiga === 'number') fine = Math.max(fine, v.fineRiga);
    for (const chiave of Object.keys(v)) {
      if (chiave === 'span') continue;
      const figlio = v[chiave];
      if (Array.isArray(figlio)) {
        if (typeof figlio.fineRiga === 'number') fine = Math.max(fine, figlio.fineRiga);
        figlio.forEach(visita);
      } else if (figlio && typeof figlio === 'object') visita(figlio);
    }
  };
  visita(nodo);
  return fine;
}

function testoCitato(valore) {
  let out = '"';
  for (const c of valore) {
    if (c === '"') out += '\\"';
    else if (c === '\\') out += '\\\\';
    else if (c === '\n') out += '\\n';
    else if (c === '\r') out += '\\r';
    else if (c === '\t') out += '\\t';
    else out += c;
  }
  return out + '"';
}

// numero in forma decimale semplice (il lexer non accetta 1e+21)
function numeroStampato(valore) {
  const s = String(valore);
  if (!/[eE]/.test(s)) return s;
  const [mantissa, esponenteTesto] = s.split(/[eE]/);
  const esponente = parseInt(esponenteTesto, 10);
  const negativo = mantissa.startsWith('-');
  const cifre = mantissa.replace('-', '').replace('.', '');
  const cifreIntere = (mantissa.replace('-', '').split('.')[0] || '').length;
  const punto = cifreIntere + esponente;
  let out;
  if (punto <= 0) out = '0.' + '0'.repeat(-punto) + cifre;
  else if (punto >= cifre.length) out = cifre + '0'.repeat(punto - cifre.length);
  else out = cifre.slice(0, punto) + '.' + cifre.slice(punto);
  return (negativo ? '-' : '') + out;
}

const PRECEDENZA = { o: 1, e: 2, '==': 3, '!=': 3, '>': 3, '<': 3, '>=': 3, '<=': 3,
  '&': 4, '|': 4, '^': 4, '<<': 5, '>>': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7 };

function espressione(expr, contesto = 0) {
  switch (expr.tipo) {
    case 'letterale':
      if (expr.valore === null) return 'niente';
      if (expr.valore === true) return 'vero';
      if (expr.valore === false) return 'falso';
      if (expr.carattere) {
        const speciali = { 10: '\\n', 13: '\\r', 9: '\\t', 92: '\\\\', 39: "\\'", 0: '\\0' };
        return `'${speciali[expr.valore] ?? String.fromCharCode(expr.valore)}'`;
      }
      if (typeof expr.valore === 'string') return testoCitato(expr.valore);
      return numeroStampato(expr.valore);
    case 'nome': return expr.nome;
    case 'chiedi': return expr.domanda ? `chiedi ${testoCitato(expr.domanda)}` : 'chiedi';
    case 'lista': return `[${expr.elementi.map((e) => espressione(e)).join(', ')}]`;
    case 'dizionario':
      return `{${expr.coppie.map((c) =>
        `${espressione(c.chiave)}: ${espressione(c.valore)}`).join(', ')}}`;
    case 'campo': return `${espressione(expr.oggetto, 9)}.${expr.campo}`;
    case 'indice': return `${espressione(expr.lista, 9)}[${espressione(expr.indice)}]`;
    case 'chiamata': {
      const argomenti = [
        ...expr.argomenti.map((a) => espressione(a)),
        ...(expr.argomentiNominati || []).map((a) => `${a.nome}: ${espressione(a.valore)}`),
      ].join(', ');
      if (expr.oggetto) return `${espressione(expr.oggetto, 9)}.${expr.variante}(${argomenti})`;
      return `${expr.nome}(${argomenti})`;
    }
    case 'unaria': {
      const p = 8;
      const testo = expr.op === 'non'
        ? `non ${espressione(expr.expr, p)}` : `${expr.op}${espressione(expr.expr, p)}`;
      return p < contesto ? `(${testo})` : testo;
    }
    case 'conversione_puntatore':
      return `${expr.tipoPuntatore}(${espressione(expr.expr)})`;
    case 'prova': {
      const testo = `prova ${espressione(expr.expr, 8)}`;
      return 8 < contesto ? `(${testo})` : testo;
    }
    case 'binaria': {
      const p = PRECEDENZA[expr.op];
      const testo = `${espressione(expr.sx, p)} ${expr.op} ${espressione(expr.dx, p + 1)}`;
      return p < contesto ? `(${testo})` : testo;
    }
    default: throw new Error(`formatter: espressione non riconosciuta "${expr.tipo}"`);
  }
}

function modello(m) {
  switch (m.tipo) {
    case 'altrimenti': return null;
    case 'letterale': return espressione(m);
    case 'cattura': return m.nome;
    case 'variante':
      return `${m.nomeTipo}.${m.variante}` +
        (m.nomi && m.nomi.length ? `(${m.nomi.join(', ')})` : '');
    case 'successo': case 'errore': return `${m.tipo}(${m.nome})`;
    default: throw new Error(`formatter: modello non riconosciuto "${m.tipo}"`);
  }
}

class Formattatore {
  constructor(commenti) {
    this.commenti = [...commenti].sort((a, b) => a.riga - b.riga);
    this.righe = [];
    this.ultimaRigaOriginale = null; // fine dell'ultimo elemento stampato
  }
  emetti(livello, testo, rigaOriginale, fineOriginale) {
    if (this.righe.length && rigaOriginale !== null &&
        this.ultimaRigaOriginale !== null &&
        rigaOriginale - this.ultimaRigaOriginale > 1)
      this.righe.push('');
    this.righe.push('    '.repeat(livello) + testo);
    if (fineOriginale !== null && fineOriginale !== undefined)
      this.ultimaRigaOriginale = fineOriginale;
    else if (rigaOriginale !== null) this.ultimaRigaOriginale = rigaOriginale;
  }
  // commenti con riga < limite (o tutti se limite null) al livello dato
  commentiPrimaDi(limite, livello) {
    while (this.commenti.length &&
           (limite === null || this.commenti[0].riga < limite)) {
      const c = this.commenti.shift();
      // D-23: commento in coda (codice prima sulla stessa riga) resta
      // attaccato all'ultima riga stampata di quella riga originale
      if (c.inCoda && this.righe.length &&
          c.riga === this.ultimaRigaOriginale &&
          this.righe[this.righe.length - 1] !== '') {
        this.righe[this.righe.length - 1] += ' ' + c.testo;
      } else this.emetti(livello, c.testo, c.riga, c.riga);
    }
  }
  // sostituisce l'ultima riga (graffa di chiusura) conservando un
  // eventuale commento in coda già attaccato (D-23)
  riscriviUltima(livello, testo) {
    const vecchia = this.righe[this.righe.length - 1] || '';
    const m = /\s+(#.*)$/.exec(vecchia);
    this.righe[this.righe.length - 1] =
      '    '.repeat(livello) + testo + (m ? ' ' + m[1] : '');
  }
  blocco(istruzioni, livello) {
    for (const istr of istruzioni) {
      this.commentiPrimaDi(istr.riga, livello);
      this.istruzione(istr, livello);
    }
    if (istruzioni.fineRiga) this.commentiPrimaDi(istruzioni.fineRiga, livello);
  }
  // { corpo } con graffe; intestazione già pronta senza graffa
  corpoConGraffe(intestazione, corpo, livello, istr) {
    if (!corpo.length && !this.commenti.some((c) =>
      corpo.fineRiga && c.riga < corpo.fineRiga && c.riga > istr.riga)) {
      this.emetti(livello, `${intestazione} { }`, istr.riga, rigaFine(istr));
      return;
    }
    this.emetti(livello, `${intestazione} {`, istr.riga, istr.riga);
    this.blocco(corpo, livello + 1);
    this.emetti(livello, '}', null, rigaFine(istr));
  }
  istruzione(istr, livello) {
    const pubblica = istr.pubblica ? 'pubblica ' : '';
    switch (istr.tipo) {
      case 'scrivi':
        this.emetti(livello,
          `scrivi ${istr.argomenti.map((a) => espressione(a)).join(', ')}`,
          istr.riga, rigaFine(istr));
        break;
      case 'assegna': {
        const destinazione = istr.destinazione
          ? espressione(istr.destinazione)
          : istr.nome + (istr.tipoDichiarato ? `: ${istr.tipoDichiarato}` : '');
        const costante = istr.costante ? 'costante ' : '';
        this.emetti(livello,
          `${pubblica}${costante}${destinazione} ${istr.operatore} ${espressione(istr.valore)}`,
          istr.riga, rigaFine(istr));
        break;
      }
      case 'espressione':
        this.emetti(livello, espressione(istr.expr), istr.riga, rigaFine(istr));
        break;
      case 'restituisci':
        this.emetti(livello,
          'restituisci' + (istr.valore ? ` ${espressione(istr.valore)}` : ''),
          istr.riga, rigaFine(istr));
        break;
      case 'salta': case 'fermati':
        this.emetti(livello, istr.tipo, istr.riga, istr.riga);
        break;
      case 'importa':
        this.emetti(livello,
          `${pubblica}importa ${testoCitato(istr.percorso)}` +
            (istr.alias ? ` come ${istr.alias}` : ''),
          istr.riga, istr.riga);
        break;
      case 'se': {
        istr.rami.forEach((ramo, i) => {
          const intestazione = i === 0
            ? `se ${espressione(ramo.condizione)}`
            : `} altrimenti se ${espressione(ramo.condizione)}`;
          if (i === 0) this.emetti(livello, `${intestazione} {`, istr.riga, istr.riga);
          else this.riscriviUltima(livello, `${intestazione} {`);
          this.blocco(ramo.corpo, livello + 1);
          this.emetti(livello, '}', null, ramo.corpo.fineRiga);
        });
        if (istr.altrimenti) {
          this.riscriviUltima(livello, '} altrimenti {');
          this.blocco(istr.altrimenti, livello + 1);
          this.emetti(livello, '}', null, istr.altrimenti.fineRiga);
        }
        this.ultimaRigaOriginale = rigaFine(istr);
        break;
      }
      case 'pericoloso':
        this.corpoConGraffe('pericoloso', istr.corpo, livello, istr);
        break;
      case 'mentre':
        this.corpoConGraffe(`mentre ${espressione(istr.condizione)}`, istr.corpo, livello, istr);
        break;
      case 'ripeti':
        this.corpoConGraffe(`ripeti ${espressione(istr.volte)} volte`, istr.corpo, livello, istr);
        break;
      case 'per':
        this.corpoConGraffe(`per ${istr.variabile} in ${espressione(istr.lista)}`,
          istr.corpo, livello, istr);
        break;
      case 'funzione': {
        const parametri = istr.parametri.map((p) =>
          p.nome + (p.tipo ? `: ${p.tipo}` : '')).join(', ');
        const ritorno = istr.tipoRestituito ? ` -> ${istr.tipoRestituito}` : '';
        this.corpoConGraffe(
          `${pubblica}funzione ${istr.nome}(${parametri})${ritorno}`,
          istr.corpo, livello, istr);
        break;
      }
      case 'struttura': {
        this.emetti(livello, `${pubblica}struttura ${istr.nome} {`, istr.riga, istr.riga);
        for (const campo of istr.campi) {
          this.commentiPrimaDi(campo.riga, livello + 1);
          this.emetti(livello + 1, `${campo.nome}: ${campo.tipo}`, campo.riga, campo.riga);
        }
        if (istr.fineRiga) this.commentiPrimaDi(istr.fineRiga, livello + 1);
        this.emetti(livello, '}', null, rigaFine(istr));
        break;
      }
      case 'enumerazione': {
        this.emetti(livello, `${pubblica}enumerazione ${istr.nome} {`, istr.riga, istr.riga);
        for (const variante of istr.varianti) {
          this.commentiPrimaDi(variante.riga, livello + 1);
          const tipi = variante.tipi.length ? `(${variante.tipi.join(', ')})` : '';
          this.emetti(livello + 1, `${variante.nome}${tipi}`, variante.riga, variante.riga);
        }
        if (istr.fineRiga) this.commentiPrimaDi(istr.fineRiga, livello + 1);
        this.emetti(livello, '}', null, rigaFine(istr));
        break;
      }
      case 'scegli': {
        this.emetti(livello, `scegli ${espressione(istr.valore)} {`, istr.riga, istr.riga);
        for (const caso of istr.casi) {
          const m = modello(caso.modello);
          const intestazione = m === null ? 'altrimenti' : `caso ${m}`;
          const rigaCaso = caso.modello.riga || istr.riga;
          this.commentiPrimaDi(rigaCaso, livello + 1);
          this.emetti(livello + 1, `${intestazione} {`, rigaCaso, rigaCaso);
          this.blocco(caso.corpo, livello + 2);
          this.emetti(livello + 1, '}', null, caso.corpo.fineRiga);
        }
        if (istr.fineRiga) this.commentiPrimaDi(istr.fineRiga, livello + 1);
        this.emetti(livello, '}', null, rigaFine(istr));
        break;
      }
      default:
        throw new Error(`formatter: istruzione non riconosciuta "${istr.tipo}"`);
    }
  }
}

function formattaDante(sorgente, nomeFile) {
  const commenti = [];
  const istruzioni = analizzaSintassi(sorgente, nomeFile, { commenti });
  const formattatore = new Formattatore(commenti);
  formattatore.blocco(istruzioni, 0);
  formattatore.commentiPrimaDi(null, 0);
  if (!formattatore.righe.length) return '';
  return formattatore.righe.join('\n') + '\n';
}

module.exports = { formattaDante };

});
__danteDefinisci("src/analizza.js", function (module, exports, require) {
'use strict';
// Linter Dante (0.7): avvisi in italiano. Le regole storiche guardano il
// singolo file; gli avvisi Milestone D (primitive interne _nome, nomi
// solo transitivi, scope di blocco) usano i metadati del caricamento
// moduli quando disponibili, così coprono anche i moduli utente
// importati senza avvisare dentro la libreria standard (origineStd).
// Regole: variabile-non-usata, funzione-non-usata, codice-irraggiungibile,
// ombra (parametro/cattura che nasconde un nome esterno), nome-non-conforme
// (variabili/funzioni in minuscolo_con_trattini, tipi in Maiuscolo,
// costanti anche MAIUSCOLE), import-non-usato (std/ e alias),
// deprecato (primitiva interna _nome o nome solo transitivo),
// scope-blocco (dichiarata in un blocco / per / cattura usata fuori).
// I nomi che iniziano con _ sono esenti (convenzione "so che non lo uso"),
// come la variabile di un `per` e le catture di `scegli` non lette: sono
// spesso obbligatorie per la forma del costrutto, non dimenticanze.
const { analizzaSintassi } = require('./parser.js');
const { creaDiagnostica } = require('./diagnostica.js');
const { caricaProgramma, radiciLibreria } = require('./moduli.js');

const NOME_MINUSCOLO = /^\p{Ll}[\p{L}\p{M}\p{N}_]*$/u;
// le costanti possono anche essere MAIUSCOLE_CON_TRATTINI (LIMITE)
const NOME_COSTANTE = /^\p{Lu}[\p{Lu}\p{M}\p{N}_]*$/u;
const NOME_TIPO = /^\p{Lu}[\p{L}\p{M}\p{N}]*$/u;
// nomi pubblici dei moduli std (coerenza con libreria/*.dante verificata
// dai test in test/strumenti.js: se la stdlib cresce, aggiorna qui e in lsp.js)
const NOMI_STD = {
  'std/file.dante': ['leggi_file', 'scrivi_file', 'aggiungi_a_file', 'esiste',
    'elenca_cartella', 'crea_cartella', 'rimuovi_file'],
  'std/testo.dante': ['maiuscolo', 'minuscolo', 'taglia_spazi', 'dividi',
    'unisci', 'contiene_testo', 'inizia_con', 'finisce_con', 'sostituisci',
    'codice_carattere', 'carattere_da_codice', 'numero_da_testo',
    'sottotesto', 'ripeti_testo', 'riempi_a_sinistra', 'riempi_a_destra'],
  'std/matematica.dante': ['pi_greco', 'radice', 'potenza', 'assoluto',
    'minimo', 'massimo', 'pavimento', 'soffitto', 'seno', 'coseno',
    'logaritmo', 'tangente'],
  'std/collezioni.dante': ['inverti_numeri', 'inverti_testi', 'ordina_numeri',
    'ordina_testi', 'primo_numero', 'primo_testo', 'ultimo_numero',
    'ultimo_testo', 'somma_numeri', 'media_numeri', 'contiene_numero',
    'contiene_elemento'],
  'std/tempo.dante': ['ora', 'aspetta', 'ora_millisecondi', 'formatta_data_utc'],
  'std/json.dante': ['Json', 'analizza_json', 'serializza_json', 'json_campo',
    'come_numero', 'come_testo', 'come_booleano', 'come_lista', 'come_oggetto'],
  'std/csv.dante': ['analizza_csv', 'analizza_csv_con', 'serializza_csv',
    'csv_con_intestazioni'],
  'std/processo.dante': ['argomenti', 'variabile_ambiente', 'scrivi_errore',
    'esci', 'cartella_corrente'],
};

// Mappa completa primitive interne -> wrapper pubblico std (Milestone D):
// ogni _nome di INCORPORATE (src/tipi.js) ha una voce qui, verificato dai
// test. Le collezioni sono tipizzate per elemento finché non ci sono i
// generics utente: il suggerimento nomina entrambe le varianti.
const MAPPA_PRIMITIVE = {
  _leggi_file: ['std/file.dante', 'leggi_file'],
  _scrivi_file: ['std/file.dante', 'scrivi_file'],
  _aggiungi_a_file: ['std/file.dante', 'aggiungi_a_file'],
  _esiste: ['std/file.dante', 'esiste'],
  _elenca_cartella: ['std/file.dante', 'elenca_cartella'],
  _crea_cartella: ['std/file.dante', 'crea_cartella'],
  _rimuovi_file: ['std/file.dante', 'rimuovi_file'],
  _maiuscolo: ['std/testo.dante', 'maiuscolo'],
  _minuscolo: ['std/testo.dante', 'minuscolo'],
  _taglia_spazi: ['std/testo.dante', 'taglia_spazi'],
  _dividi: ['std/testo.dante', 'dividi'],
  _unisci: ['std/testo.dante', 'unisci'],
  _contiene_testo: ['std/testo.dante', 'contiene_testo'],
  _inizia_con: ['std/testo.dante', 'inizia_con'],
  _finisce_con: ['std/testo.dante', 'finisce_con'],
  _sostituisci: ['std/testo.dante', 'sostituisci'],
  _codice_carattere: ['std/testo.dante', 'codice_carattere'],
  _carattere_da_codice: ['std/testo.dante', 'carattere_da_codice'],
  _numero_esito: ['std/testo.dante', 'numero_da_testo'],
  _radice: ['std/matematica.dante', 'radice'],
  _assoluto: ['std/matematica.dante', 'assoluto'],
  _pavimento: ['std/matematica.dante', 'pavimento'],
  _soffitto: ['std/matematica.dante', 'soffitto'],
  _seno: ['std/matematica.dante', 'seno'],
  _coseno: ['std/matematica.dante', 'coseno'],
  _potenza: ['std/matematica.dante', 'potenza'],
  _minimo: ['std/matematica.dante', 'minimo'],
  _massimo: ['std/matematica.dante', 'massimo'],
  _logaritmo: ['std/matematica.dante', 'logaritmo'],
  _tangente: ['std/matematica.dante', 'tangente'],
  _ora: ['std/tempo.dante', 'ora'],
  _aspetta: ['std/tempo.dante', 'aspetta'],
  _ora_ms: ['std/tempo.dante', 'ora_millisecondi'],
  _inverti: ['std/collezioni.dante', 'inverti_numeri/inverti_testi'],
  _ordina: ['std/collezioni.dante', 'ordina_numeri/ordina_testi'],
  _primo: ['std/collezioni.dante', 'primo_numero/primo_testo'],
  _ultimo: ['std/collezioni.dante', 'ultimo_numero/ultimo_testo'],
  _argomenti: ['std/processo.dante', 'argomenti'],
  _variabile_ambiente: ['std/processo.dante', 'variabile_ambiente'],
  _scrivi_errore: ['std/processo.dante', 'scrivi_errore'],
  _esci: ['std/processo.dante', 'esci'],
  _cartella_corrente: ['std/processo.dante', 'cartella_corrente'],
};
function messaggioPrimitiva(nome) {
  const [modulo, wrapper] = MAPPA_PRIMITIVE[nome];
  return `uso della primitiva interna "${nome}": non è API pubblica e potrebbe cambiare (deprecato); importa "${modulo}" e usa ${wrapper}(...)`;
}
// il file analizzato direttamente è dentro la libreria standard? Solo
// per non avvisare sulle primitive quando si analizza libreria/*.dante
// come file principale: per i moduli caricati vale il flag origineStd
// del caricamento via std/, non il percorso.
function percorsoInLibreria(nomeFile, opzioni = {}) {
  if (!nomeFile) return false;
  try {
    const fs = require('fs');
    const path = require('path');
    const assoluto = path.resolve(nomeFile);
    let reale = assoluto;
    try { reale = fs.realpathSync(assoluto); } catch { /* percorso logico */ }
    for (const radice of radiciLibreria(opzioni, null)) {
      let radiceReale = path.resolve(radice);
      try { radiceReale = fs.realpathSync(radiceReale); } catch { continue; }
      if (reale.startsWith(radiceReale + path.sep)) return true;
    }
  } catch { return false; }
  return false;
}

// Avvisi scope-blocco: variabile dichiarata dentro un blocco (o variabile
// di per / cattura di scegli) e letta fuori da quel blocco. Oggi è
// lecito (scope = funzione/programma, fuori vale l'ultimo valore o il
// predefinito); l'avviso prepara un eventuale scope di blocco futuro.
// Un avviso per nome per scope, alla prima lettura fuori.
function avvisiScopeBlocco(istruzioni, nomeFile) {
  const avvisi = [];
  let prossimoBlocco = 1;
  const segnala = (nome, decl, nodo) => {
    if (decl.segnalato) return;
    decl.segnalato = true;
    const cosa = decl.tipo === 'per'
      ? `"${nome}" è la variabile del ciclo "per" ed è usata dopo il ciclo`
      : decl.tipo === 'cattura'
        ? `"${nome}" è catturata in un caso di "scegli" ed è usata fuori dal caso`
        : `"${nome}" è dichiarata dentro un blocco ed è usata fuori dal blocco`;
    avvisi.push(creaDiagnostica({
      file: nomeFile || (nodo && nodo.span && nodo.span.nomeFile) || null,
      riga: nodo ? nodo.riga : null, colonna: nodo ? nodo.colonna : null,
      severita: 'avviso', codice: 'scope-blocco',
      messaggio: `${cosa}: oggi resta visibile perché lo scope è funzione/programma (fuori vale l'ultimo valore o il predefinito), ma con lo scope di blocco non esisterebbe; dichiara "${nome}" prima del blocco se ti serve dopo`,
    }));
  };
  // dichiara/assegna nome nel contesto blocchi (pila di id): se il nome
  // esisteva in un blocco che non contiene questo punto, l'assegnazione
  // fuori lo ridichiara in questo contesto
  const dichiara = (dichiarazioni, nome, blocchi, tipo) => {
    if (!nome || nome === '_') return;
    const esistente = dichiarazioni.get(nome);
    if (!esistente) {
      dichiarazioni.set(nome, { blocchi: [...blocchi], tipo, segnalato: false });
      return;
    }
    const dentroDichiarazione = esistente.blocchi.every((b) => blocchi.includes(b));
    if (!dentroDichiarazione) {
      esistente.blocchi = [...blocchi];
      esistente.tipo = blocchi.length ? tipo : 'fuori';
    }
  };
  function leggiEspressione(expr, dichiarazioni, blocchi, globali) {
    if (!expr || typeof expr !== 'object') return;
    switch (expr.tipo) {
      case 'nome': {
        const decl = dichiarazioni.get(expr.nome) ||
          (globali && globali.get(expr.nome));
        if (decl && decl.blocchi.length &&
            !decl.blocchi.every((b) => blocchi.includes(b)))
          segnala(expr.nome, decl, expr);
        break;
      }
      case 'chiamata':
        if (expr.oggetto) leggiEspressione(expr.oggetto, dichiarazioni, blocchi, globali);
        expr.argomenti.forEach((a) => leggiEspressione(a, dichiarazioni, blocchi, globali));
        (expr.argomentiNominati || []).forEach((a) =>
          leggiEspressione(a.valore, dichiarazioni, blocchi, globali));
        break;
      case 'campo': leggiEspressione(expr.oggetto, dichiarazioni, blocchi, globali); break;
      case 'indice':
        leggiEspressione(expr.lista, dichiarazioni, blocchi, globali);
        leggiEspressione(expr.indice, dichiarazioni, blocchi, globali);
        break;
      case 'binaria':
        leggiEspressione(expr.sx, dichiarazioni, blocchi, globali);
        leggiEspressione(expr.dx, dichiarazioni, blocchi, globali);
        break;
      case 'unaria': case 'prova':
        leggiEspressione(expr.expr, dichiarazioni, blocchi, globali);
        break;
      case 'lista':
        expr.elementi.forEach((e) => leggiEspressione(e, dichiarazioni, blocchi, globali));
        break;
      case 'dizionario':
        expr.coppie.forEach((c) => {
          leggiEspressione(c.chiave, dichiarazioni, blocchi, globali);
          leggiEspressione(c.valore, dichiarazioni, blocchi, globali);
        });
        break;
      default: break;
    }
  }
  function visitaBlocco(corpo, dichiarazioni, blocchi, globali) {
    for (const istr of corpo) visitaIstruzione(istr, dichiarazioni, blocchi, globali);
  }
  function visitaIstruzione(istr, dichiarazioni, blocchi, globali) {
    switch (istr.tipo) {
      case 'scrivi':
        istr.argomenti.forEach((a) => leggiEspressione(a, dichiarazioni, blocchi, globali));
        break;
      case 'assegna': {
        if (istr.destinazione) {
          leggiEspressione(istr.destinazione, dichiarazioni, blocchi, globali);
          leggiEspressione(istr.valore, dichiarazioni, blocchi, globali);
        } else {
          if (istr.operatore !== '=')
            leggiEspressione({ tipo: 'nome', nome: istr.nome, riga: istr.riga, colonna: istr.colonna, span: istr.span },
              dichiarazioni, blocchi, globali);
          leggiEspressione(istr.valore, dichiarazioni, blocchi, globali);
          dichiara(dichiarazioni, istr.nome, blocchi, 'blocco');
        }
        break;
      }
      case 'se':
        for (const ramo of istr.rami) {
          leggiEspressione(ramo.condizione, dichiarazioni, blocchi, globali);
          visitaBlocco(ramo.corpo, dichiarazioni, [...blocchi, prossimoBlocco++], globali);
        }
        if (istr.altrimenti)
          visitaBlocco(istr.altrimenti, dichiarazioni, [...blocchi, prossimoBlocco++], globali);
        break;
      case 'mentre':
        leggiEspressione(istr.condizione, dichiarazioni, blocchi, globali);
        visitaBlocco(istr.corpo, dichiarazioni, [...blocchi, prossimoBlocco++], globali);
        break;
      case 'ripeti':
        leggiEspressione(istr.volte, dichiarazioni, blocchi, globali);
        visitaBlocco(istr.corpo, dichiarazioni, [...blocchi, prossimoBlocco++], globali);
        break;
      case 'per': {
        leggiEspressione(istr.lista, dichiarazioni, blocchi, globali);
        const blocchiCiclo = [...blocchi, prossimoBlocco++];
        dichiara(dichiarazioni, istr.variabile, blocchiCiclo, 'per');
        visitaBlocco(istr.corpo, dichiarazioni, blocchiCiclo, globali);
        break;
      }
      case 'scegli': {
        leggiEspressione(istr.valore, dichiarazioni, blocchi, globali);
        for (const caso of istr.casi) {
          const blocchiCaso = [...blocchi, prossimoBlocco++];
          if (caso.modello.nome) dichiara(dichiarazioni, caso.modello.nome, blocchiCaso, 'cattura');
          (caso.modello.nomi || []).forEach((n) => dichiara(dichiarazioni, n, blocchiCaso, 'cattura'));
          visitaBlocco(caso.corpo, dichiarazioni, blocchiCaso, globali);
        }
        break;
      }
      case 'restituisci':
        if (istr.valore) leggiEspressione(istr.valore, dichiarazioni, blocchi, globali);
        break;
      case 'espressione':
        leggiEspressione(istr.expr, dichiarazioni, blocchi, globali);
        break;
      default: break; // funzione (scope a parte), struttura, importa...
    }
  }
  // scope globale: le funzioni vedono le globali dichiarate prima di loro
  const dichiarazioniGlobali = new Map();
  const funzioni = [];
  for (const istr of istruzioni) {
    if (istr.tipo === 'funzione') {
      const istantanea = new Map();
      for (const [nome, decl] of dichiarazioniGlobali)
        istantanea.set(nome, { ...decl, blocchi: [...decl.blocchi] });
      funzioni.push({ fn: istr, globali: istantanea });
    } else {
      visitaIstruzione(istr, dichiarazioniGlobali, [], null);
    }
  }
  for (const { fn, globali } of funzioni) {
    const locali = new Map();
    fn.parametri.forEach((p) =>
      locali.set(p.nome, { blocchi: [], tipo: 'fuori', segnalato: false }));
    visitaBlocco(fn.corpo, locali, [], globali);
  }
  return avvisi;
}

function analizzaDante(sorgente, nomeFile, opzioni = {}) {
  const istruzioni = analizzaSintassi(sorgente, nomeFile);
  let metadatiModuli = opzioni.metadatiModuli || null;
  if (!metadatiModuli && istruzioni.some((i) => i.tipo === 'importa')) {
    // metadati per avvisi transitivo/primitive nei moduli: se il
    // caricamento fallisce (import mancante, leak...) l'analizza sul
    // singolo file resta possibile come prima; la CLI controlla i tipi
    // prima e riporta l'errore vero
    try {
      metadatiModuli = caricaProgramma(sorgente, nomeFile, opzioni).metadatiModuli;
    } catch { metadatiModuli = null; }
  }
  return analizzaAST(istruzioni, nomeFile, { ...opzioni, metadatiModuli });
}

function analizzaAST(istruzioni, nomeFile, opzioni = {}) {
  const avvisi = [];
  const avviso = (codice, messaggio, nodo) => avvisi.push(creaDiagnostica({
    file: nomeFile || (nodo && nodo.span && nodo.span.nomeFile) || null,
    riga: nodo ? nodo.riga : null, colonna: nodo ? nodo.colonna : null,
    severita: 'avviso', messaggio, codice,
  }));
  const controllaNome = (nome, nodo, cosa, tipo, costante = false) => {
    if (nome.startsWith('_') || nome.includes('.')) return;
    if (tipo && !NOME_TIPO.test(nome))
      avviso('nome-non-conforme',
        `${cosa} "${nome}": i nomi dei tipi si scrivono con la maiuscola iniziale, esempio Persona`, nodo);
    else if (!tipo && costante && !NOME_MINUSCOLO.test(nome) && !NOME_COSTANTE.test(nome))
      avviso('nome-non-conforme',
        `${cosa} "${nome}": i nomi delle costanti si scrivono in minuscolo_con_trattini o MAIUSCOLO_CON_TRATTINI, esempio limite_massimo o LIMITE_MASSIMO`, nodo);
    else if (!tipo && !costante && !NOME_MINUSCOLO.test(nome))
      avviso('nome-non-conforme',
        `${cosa} "${nome}": i nomi si scrivono in minuscolo con trattini bassi, esempio voto_finale`, nodo);
  };

  const funzioni = new Map(); // nome -> nodo
  const globali = new Map(); // nome -> { nodo, pubblica }
  for (const istr of istruzioni) {
    if (istr.tipo === 'funzione') {
      funzioni.set(istr.nome, istr);
      controllaNome(istr.nome, istr, 'la funzione', false);
    }
    if (istr.tipo === 'struttura' || istr.tipo === 'enumerazione') {
      controllaNome(istr.nome, istr, istr.tipo === 'struttura' ? 'la struttura' : "l'enumerazione", true);
      const membri = istr.tipo === 'struttura' ? istr.campi : istr.varianti;
      for (const membro of membri)
        controllaNome(membro.nome, membro,
          istr.tipo === 'struttura' ? 'il campo' : 'la variante',
          istr.tipo === 'enumerazione');
    }
  }

  // scope: { dichiarazioni: Map nome->{nodo,pubblica,parametro}, letture:Set }
  // Le letture si risolvono prima nello scope locale, poi nelle globali.
  const scopeGlobale = { dichiarazioni: globali, letture: new Set(), nomiControllati: new Set() };
  const chiamate = new Map(); // nome funzione -> Set di chi chiama ('<principale>' o nome)
  const aliasModuli = new Set(istruzioni
    .filter((i) => i.tipo === 'importa' && i.alias).map((i) => i.alias));
  const usiQualificati = new Set(); // alias usati come alias.nome
  const nomiTipiUsati = new Set(); // nomi in annotazioni/modelli
  const segnaTipoUsato = (tipo) => {
    if (!tipo) return;
    for (const m of String(tipo).matchAll(/[\p{L}_][\p{L}\p{M}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{M}\p{N}_]*)*/gu)) {
      const parti = m[0].split('.');
      if (parti.length > 1 && aliasModuli.has(parti[0])) usiQualificati.add(parti[0]);
      else nomiTipiUsati.add(parti[0]);
    }
  };
  for (const istr of istruzioni) {
    if (istr.tipo === 'importa' && istr.alias)
      controllaNome(istr.alias, istr, "l'alias di modulo", false);
    if (istr.tipo === 'funzione') {
      istr.parametri.forEach((p) => segnaTipoUsato(p.tipo));
      segnaTipoUsato(istr.tipoRestituito);
    }
    if (istr.tipo === 'struttura') istr.campi.forEach((c) => segnaTipoUsato(c.tipo));
    if (istr.tipo === 'enumerazione')
      istr.varianti.forEach((v) => v.tipi.forEach(segnaTipoUsato));
  }
  const registraChiamata = (nome, chiamante) => {
    if (!chiamate.has(nome)) chiamate.set(nome, new Set());
    chiamate.get(nome).add(chiamante);
  };

  function dichiara(scope, nome, nodo, opzioni = {}) {
    if (!scope.dichiarazioni.has(nome))
      scope.dichiarazioni.set(nome, { nodo, ...opzioni });
    else if (opzioni.pubblica)
      scope.dichiarazioni.get(nome).pubblica = true;
  }
  function controllaNomeScope(scope, nome, nodo, cosa, costante = false) {
    if (scope.nomiControllati.has(nome)) return;
    scope.nomiControllati.add(nome);
    controllaNome(nome, nodo, cosa, false, costante);
  }
  // dichiara in anticipo le locali di un corpo (slot Dante: esistono da
  // inizio funzione/programma), così le letture si risolvono bene
  function raccogliDichiarazioni(corpo, scope) {
    for (const istr of corpo) {
      if (istr.tipo === 'assegna' && istr.nome && !istr.destinazione)
        dichiara(scope, istr.nome, istr,
          { pubblica: !!istr.pubblica, costante: !!istr.costante });
      if (istr.tipo === 'per') dichiara(scope, istr.variabile, istr, { ciclo: true });
      if (istr.tipo === 'scegli')
        for (const caso of istr.casi) {
          if (caso.modello.nome && caso.modello.nome !== '_')
            dichiara(scope, caso.modello.nome, caso.modello, { cattura: true });
          (caso.modello.nomi || []).forEach((n) => {
            if (n !== '_') dichiara(scope, n, caso.modello, { cattura: true });
          });
        }
      if (istr.rami) istr.rami.forEach((r) => raccogliDichiarazioni(r.corpo, scope));
      if (istr.altrimenti && Array.isArray(istr.altrimenti))
        raccogliDichiarazioni(istr.altrimenti, scope);
      if (istr.corpo && istr.tipo !== 'funzione') raccogliDichiarazioni(istr.corpo, scope);
      if (istr.casi) istr.casi.forEach((c) => raccogliDichiarazioni(c.corpo, scope));
    }
  }
  function leggi(scope, nome) {
    if (scope !== scopeGlobale && scope.dichiarazioni.has(nome)) scope.letture.add(nome);
    else scopeGlobale.letture.add(nome);
  }

  function visitaEspressione(expr, scope, chiamante) {
    if (!expr || typeof expr !== 'object') return;
    switch (expr.tipo) {
      case 'nome': leggi(scope, expr.nome); break;
      case 'chiamata':
        if (expr.nome) registraChiamata(expr.nome, chiamante);
        if (expr.oggetto && expr.oggetto.tipo === 'nome' &&
            aliasModuli.has(expr.oggetto.nome))
          usiQualificati.add(expr.oggetto.nome);
        else if (expr.oggetto) visitaEspressione(expr.oggetto, scope, chiamante);
        expr.argomenti.forEach((a) => visitaEspressione(a, scope, chiamante));
        (expr.argomentiNominati || []).forEach((a) =>
          visitaEspressione(a.valore, scope, chiamante));
        break;
      case 'campo':
        if (expr.oggetto.tipo === 'nome' && aliasModuli.has(expr.oggetto.nome))
          usiQualificati.add(expr.oggetto.nome);
        // Nome.Variante: Nome è un tipo, non una variabile letta
        else if (!(expr.oggetto.tipo === 'nome' &&
              istruzioni.some((i) => i.tipo === 'enumerazione' && i.nome === expr.oggetto.nome)))
          visitaEspressione(expr.oggetto, scope, chiamante);
        break;
      case 'indice':
        visitaEspressione(expr.lista, scope, chiamante);
        visitaEspressione(expr.indice, scope, chiamante);
        break;
      case 'binaria':
        visitaEspressione(expr.sx, scope, chiamante);
        visitaEspressione(expr.dx, scope, chiamante);
        break;
      case 'unaria': case 'prova':
        visitaEspressione(expr.expr, scope, chiamante);
        break;
      case 'lista':
        expr.elementi.forEach((e) => visitaEspressione(e, scope, chiamante));
        break;
      case 'dizionario':
        expr.coppie.forEach((c) => {
          visitaEspressione(c.chiave, scope, chiamante);
          visitaEspressione(c.valore, scope, chiamante);
        });
        break;
      default: break; // letterale, chiedi
    }
  }

  // un blocco "termina" se l'ultima istruzione raggiungibile restituisce/esce
  // fermati che esce dal ciclo corrente (non da un ciclo annidato)
  function contieneFermati(corpo) {
    for (const istr of corpo) {
      if (istr.tipo === 'fermati') return true;
      if (istr.rami && istr.rami.some((r) => contieneFermati(r.corpo))) return true;
      if (istr.altrimenti && Array.isArray(istr.altrimenti) &&
          contieneFermati(istr.altrimenti)) return true;
      if (istr.casi && istr.casi.some((c) => contieneFermati(c.corpo))) return true;
    }
    return false;
  }
  function bloccoTermina(corpo) {
    for (const istr of corpo) {
      if (['restituisci', 'fermati', 'salta'].includes(istr.tipo)) return true;
      // D-24: mentre vero senza fermati non esce mai normalmente
      if (istr.tipo === 'mentre' && istr.condizione.tipo === 'letterale' &&
          istr.condizione.valore === true && !contieneFermati(istr.corpo))
        return true;
      if (istr.tipo === 'se' && istr.altrimenti &&
          istr.rami.every((r) => bloccoTermina(r.corpo)) &&
          bloccoTermina(istr.altrimenti)) return true;
      if (istr.tipo === 'scegli' && istr.casi.length &&
          istr.casi.every((c) => bloccoTermina(c.corpo))) return true;
    }
    return false;
  }

  function visitaBlocco(corpo, scope, chiamante) {
    let irraggiungibileSegnalato = false;
    corpo.forEach((istr, indice) => {
      if (indice > 0 && bloccoTermina(corpo.slice(0, indice)) &&
          !['funzione', 'struttura', 'enumerazione'].includes(istr.tipo) &&
          !irraggiungibileSegnalato) {
        avviso('codice-irraggiungibile',
          'questo codice non si raggiunge mai: prima c\'è un restituisci/fermati/salta che esce sempre',
          istr);
        irraggiungibileSegnalato = true;
      }
      visitaIstruzione(istr, scope, chiamante);
    });
  }

  function visitaIstruzione(istr, scope, chiamante) {
    switch (istr.tipo) {
      case 'scrivi':
        istr.argomenti.forEach((a) => visitaEspressione(a, scope, chiamante));
        break;
      case 'assegna': {
        segnaTipoUsato(istr.tipoDichiarato);
        visitaEspressione(istr.valore, scope, chiamante);
        if (istr.destinazione) visitaEspressione(istr.destinazione, scope, chiamante);
        else {
          if (istr.operatore !== '=') leggi(scope, istr.nome);
          dichiara(scope, istr.nome, istr,
            { pubblica: !!istr.pubblica, costante: !!istr.costante });
          controllaNomeScope(scope, istr.nome, istr,
            istr.costante ? 'la costante' : 'la variabile', !!istr.costante);
        }
        break;
      }
      case 'se':
        for (const ramo of istr.rami) {
          visitaEspressione(ramo.condizione, scope, chiamante);
          visitaBlocco(ramo.corpo, scope, chiamante);
        }
        if (istr.altrimenti) visitaBlocco(istr.altrimenti, scope, chiamante);
        break;
      case 'mentre':
        visitaEspressione(istr.condizione, scope, chiamante);
        visitaBlocco(istr.corpo, scope, chiamante);
        break;
      case 'ripeti':
        visitaEspressione(istr.volte, scope, chiamante);
        visitaBlocco(istr.corpo, scope, chiamante);
        break;
      case 'per': {
        visitaEspressione(istr.lista, scope, chiamante);
        if (scope !== scopeGlobale && scope.parametri && scope.parametri.has(istr.variabile))
          avviso('ombra',
            `la variabile del ciclo "${istr.variabile}" nasconde il parametro con lo stesso nome: usa un altro nome`,
            istr);
        dichiara(scope, istr.variabile, istr, { ciclo: true });
        controllaNomeScope(scope, istr.variabile, istr, 'la variabile del ciclo');
        visitaBlocco(istr.corpo, scope, chiamante);
        break;
      }
      case 'scegli': {
        visitaEspressione(istr.valore, scope, chiamante);
        for (const caso of istr.casi)
          if (caso.modello.tipo === 'variante') segnaTipoUsato(caso.modello.nomeTipo);
        for (const caso of istr.casi) {
          const nomi = [];
          if (caso.modello.nome && caso.modello.nome !== '_') nomi.push(caso.modello.nome);
          (caso.modello.nomi || []).forEach((n) => { if (n !== '_') nomi.push(n); });
          for (const nome of nomi) {
            if (scope !== scopeGlobale && scope.parametri && scope.parametri.has(nome))
              avviso('ombra',
                `il nome catturato "${nome}" nasconde il parametro con lo stesso nome: usa un altro nome`,
                caso.modello);
            dichiara(scope, nome, caso.modello, { cattura: true });
            controllaNomeScope(scope, nome, caso.modello, 'il nome catturato');
          }
          visitaBlocco(caso.corpo, scope, chiamante);
        }
        break;
      }
      case 'restituisci':
        if (istr.valore) visitaEspressione(istr.valore, scope, chiamante);
        break;
      case 'espressione':
        visitaEspressione(istr.expr, scope, chiamante);
        break;
      default: break; // funzione (visita a parte), struttura, importa...
    }
  }

  // prima le globali (per l'ombra dei parametri), poi corpo e funzioni
  raccogliDichiarazioni(istruzioni.filter((i) => i.tipo !== 'funzione'), scopeGlobale);

  visitaBlocco(istruzioni.filter((i) => i.tipo !== 'funzione'),
    scopeGlobale, '<principale>');

  const scopeFunzioni = [];
  for (const istr of istruzioni) {
    if (istr.tipo !== 'funzione') continue;
    const scope = {
      dichiarazioni: new Map(), letture: new Set(), nomiControllati: new Set(),
      parametri: new Set(istr.parametri.map((p) => p.nome)),
    };
    for (const p of istr.parametri) {
      dichiara(scope, p.nome, p, { parametro: true });
      controllaNome(p.nome, p, 'il parametro', false);
      if (globali.has(p.nome))
        avviso('ombra',
          `il parametro "${p.nome}" della funzione "${istr.nome}" nasconde la variabile globale con lo stesso nome`,
          p);
    }
    raccogliDichiarazioni(istr.corpo, scope);
    visitaBlocco(istr.corpo, scope, istr.nome);
    scopeFunzioni.push({ nome: istr.nome, scope });
  }

  for (const [nome, decl] of globali)
    if (!decl.pubblica && !decl.ciclo && !decl.cattura &&
        !nome.startsWith('_') && !scopeGlobale.letture.has(nome))
      avviso('variabile-non-usata',
        decl.costante
          ? `la costante "${nome}" è creata ma non viene mai letta: rimuovila o rinominala in _${nome}`
          : `la variabile "${nome}" è creata ma non viene mai letta: rimuovila o rinominala in _${nome}`,
        decl.nodo);
  for (const { nome: nomeFn, scope } of scopeFunzioni)
    for (const [nome, decl] of scope.dichiarazioni)
      if (!decl.ciclo && !decl.cattura &&
          !nome.startsWith('_') && !scope.letture.has(nome))
        avviso('variabile-non-usata',
          decl.parametro
            ? `il parametro "${nome}" della funzione "${nomeFn}" non viene mai letto`
            : decl.costante
              ? `la costante "${nome}" nella funzione "${nomeFn}" è creata ma non viene mai letta`
              : `la variabile "${nome}" nella funzione "${nomeFn}" è creata ma non viene mai letta`,
          decl.nodo);
  for (const [nome, nodo] of funzioni) {
    if (nodo.pubblica || nome.startsWith('_')) continue;
    const chi = chiamate.get(nome) || new Set();
    const usataFuori = [...chi].some((c) => c !== nome);
    if (!usataFuori)
      avviso('funzione-non-usata',
        `la funzione "${nome}" non viene mai chiamata: rimuovila o rendila pubblica se è per altri moduli`,
        nodo);
  }

  // D-24: import std di cui nessun nome pubblico viene usato; un alias
  // mai usato qualificato è segnalato per qualunque modulo, una
  // ri-esportazione (pubblica importa) è un uso per definizione
  for (const istr of istruzioni) {
    if (istr.tipo !== 'importa' || istr.pubblica) continue;
    const percorso = istr.percorso.replace(/\\/g, '/');
    if (istr.alias) {
      if (!usiQualificati.has(istr.alias))
        avviso('import-non-usato',
          `importi "${percorso}" come ${istr.alias} ma non usi mai ${istr.alias}.<nome>: rimuovi l'import`,
          istr);
      continue;
    }
    const nomi = NOMI_STD[percorso];
    if (!nomi) continue;
    const usato = nomi.some((n) => chiamate.has(n) ||
      nomiTipiUsati.has(n) ||
      scopeGlobale.letture.has(n) ||
      scopeFunzioni.some(({ scope }) => scope.letture.has(n)));
    if (!usato)
      avviso('import-non-usato',
        `importi "${percorso}" ma non usi nessuno dei suoi nomi (${nomi.join(', ')}): rimuovi l'import`,
        istr);
  }

  // --- avvisi Milestone D ---
  const metadati = opzioni.metadatiModuli || null;
  const origineStd = !!opzioni.origineStd || percorsoInLibreria(nomeFile, opzioni);
  const stessoFile = (file) => {
    if (!opzioni.soloFile) return true;
    if (!file) return false;
    try {
      const path = require('path');
      return path.resolve(file) === path.resolve(opzioni.soloFile);
    } catch { return file === opzioni.soloFile; }
  };
  const baseNome = (percorso) => percorso
    ? String(percorso).split(/[\\/]/).pop() : 'modulo';
  if (metadati) {
    const vistiPrimitive = new Set();
    for (const uso of metadati.usiPrimitive || []) {
      if (uso.origineStd || !MAPPA_PRIMITIVE[uso.nome] || !stessoFile(uso.file)) continue;
      const chiave = `${uso.file}:${uso.riga}:${uso.colonna}:${uso.nome}`;
      if (vistiPrimitive.has(chiave)) continue;
      vistiPrimitive.add(chiave);
      avvisi.push(creaDiagnostica({
        file: uso.file, riga: uso.riga, colonna: uso.colonna,
        severita: 'avviso', codice: 'deprecato',
        messaggio: messaggioPrimitiva(uso.nome),
      }));
    }
    const vistiTransitivi = new Set();
    for (const uso of metadati.usiTransitivi || []) {
      if (uso.origineStd || !stessoFile(uso.file)) continue;
      const chiave = `${uso.file}:${uso.nome}:${uso.alias ? 'alias' : 'piatto'}`;
      if (vistiTransitivi.has(chiave)) continue;
      vistiTransitivi.add(chiave);
      avvisi.push(creaDiagnostica({
        file: uso.file, riga: uso.riga, colonna: uso.colonna,
        severita: 'avviso', codice: 'deprecato',
        messaggio: uso.alias
          ? `"${uso.nome}" è un namespace ri-esportato solo transitivamente da ${baseNome(uso.via)} (deprecato): importa direttamente "${uso.suggerimento}" come ${uso.nome} oppure chiedi a ${baseNome(uso.via)} di ri-esportarlo con pubblica importa`
          : `"${uso.nome}" arriva da ${baseNome(uso.origine)} importato da ${baseNome(uso.via)}: è un nome solo transitivo (deprecato); importa direttamente "${uso.suggerimento}" oppure chiedi a ${baseNome(uso.via)} di ri-esportarlo con pubblica importa`,
      }));
    }
  } else if (!origineStd) {
    // singolo file senza metadati (LSP, playground): primitive nel file
    const visita = (nodo) => {
      if (!nodo || typeof nodo !== 'object') return;
      if (Array.isArray(nodo)) { nodo.forEach(visita); return; }
      if (nodo.tipo === 'chiamata' && nodo.nome && MAPPA_PRIMITIVE[nodo.nome])
        avviso('deprecato', messaggioPrimitiva(nodo.nome), nodo);
      for (const [chiave, valore] of Object.entries(nodo)) {
        if (chiave === 'span') continue;
        visita(valore);
      }
    };
    visita(istruzioni);
  }
  // scope-blocco: file principale + moduli utente importati (non std)
  avvisi.push(...avvisiScopeBlocco(istruzioni, nomeFile));
  if (metadati && !opzioni.soloFile) {
    for (const modulo of metadati.moduli || []) {
      if (modulo.origineStd || !modulo.percorso) continue;
      try {
        const testo = opzioni.leggiFile
          ? opzioni.leggiFile(modulo.percorso)
          : require('fs').readFileSync(modulo.percorso, 'utf8');
        if (testo === null || testo === undefined) continue;
        avvisi.push(...avvisiScopeBlocco(
          analizzaSintassi(testo, modulo.percorso), modulo.percorso));
      } catch { /* modulo già caricato dal loader: qui è solo linter */ }
    }
  }

  avvisi.sort((a, b) => String(a.file || '').localeCompare(String(b.file || '')) ||
    (a.riga - b.riga) || (a.colonna - b.colonna) ||
    a.codice.localeCompare(b.codice));
  // niente doppioni (stessa regola, stesso posto: es. nome controllato 2 volte)
  return avvisi.filter((a, i) => i === 0 ||
    JSON.stringify(a) !== JSON.stringify(avvisi[i - 1]));
}

module.exports = { analizzaDante, analizzaAST, NOMI_STD, MAPPA_PRIMITIVE, avvisiScopeBlocco };

});
__danteDefinisci("src/lsp.js", function (module, exports, require) {
'use strict';
// Language Server Protocol (0.7): server su stdio, JSON-RPC con framing
// Content-Length. Supporto onesto e minimo: initialize, sincronizzazione
// completa dei documenti (didOpen/didChange/didClose) con
// publishDiagnostics (errori di sintassi/tipi + avvisi del linter),
// hover, completion e documentSymbol. Niente rename/formatting LSP,
// niente riferimenti: vedi SPECIFICA.md.
const { analizzaSintassi } = require('./parser.js');
const { controllaTipi } = require('./tipi.js');
const { analizzaAST } = require('./analizza.js');
const { diagnosticaDaErrore } = require('./diagnostica.js');
const { ErroreDante } = require('./errori.js');

const DESCRIZIONI = {
  scrivi: 'scrivi valori... — stampa valori separati da spazio e va a capo',
  chiedi: 'chiedi "domanda" — legge una riga da tastiera (testo)',
  se: 'se condizione { ... } altrimenti { ... }',
  mentre: 'mentre condizione { ... } — ciclo con condizione',
  ripeti: 'ripeti N volte { ... }',
  per: 'per elemento in lista { ... }',
  funzione: 'funzione nome(parametri) -> tipo { ... }',
  restituisci: 'restituisci valore — esce dalla funzione',
  struttura: 'struttura Nome { campo: tipo }',
  enumerazione: 'enumerazione Nome { Variante, Altra(numero) }',
  scegli: 'scegli valore { caso ... { } altrimenti { } } — pattern matching esaustivo',
  importa: 'importa "modulo.dante" — anche "std/testo.dante" e dipendenze di progetto',
  pubblica: 'pubblica — rende visibile fuori dal modulo',
  costante: 'costante nome = valore — legame fisso: il nome non si riassegna, il contenuto resta modificabile',
  come: 'importa "modulo.dante" come nome — i nomi pubblici si usano qualificati: nome.funzione()',
  prova: 'prova esito — propaga l\'errore alla funzione chiamante',
  forse: 'forse T — un valore che può essere niente (niente null in Dante)',
  niente: 'niente — il valore assente di un forse',
  lunghezza: 'lunghezza(x) -> numero — elementi di lista/dizionario o caratteri di testo',
  aggiungi: 'aggiungi(lista, elemento) — aggiunge in fondo alla lista',
  numero: 'numero(testo) -> numero — converte un testo in numero',
  testo: 'testo(x) -> testo — converte numero/booleano in testo',
  casuale: 'casuale(minimo, massimo) -> numero — intero casuale inclusivo',
  arrotonda: 'arrotonda(x) -> numero — intero più vicino',
  oppure: 'oppure(forse, riserva) — valore presente o riserva',
  successo: 'successo(valore) -> esito[T]',
  errore: 'errore("messaggio") -> esito[T]',
  chiavi: 'chiavi(dizionario) -> lista delle chiavi',
  contiene: 'contiene(dizionario, chiave) -> booleano',
  rimuovi: 'rimuovi(dizionario, chiave) -> booleano',
  verifica: 'verifica(condizione, "messaggio") — ferma il programma se è falsa (per dante testa)',
  // D-25: TUTTI i nomi pubblici std (coerenza con libreria/*.dante
  // verificata dai test: se la stdlib cresce, aggiorna qui e in analizza.js)
  leggi_file: 'leggi_file(percorso) -> esito[testo] — da std/file.dante',
  scrivi_file: 'scrivi_file(percorso, contenuto) -> esito[booleano] — da std/file.dante',
  aggiungi_a_file: 'aggiungi_a_file(percorso, contenuto) -> esito[booleano] — da std/file.dante',
  esiste: 'esiste(percorso) -> booleano — da std/file.dante',
  elenca_cartella: 'elenca_cartella(percorso) -> esito[lista[testo]] — da std/file.dante',
  crea_cartella: 'crea_cartella(percorso) -> esito[booleano] — un livello, da std/file.dante',
  rimuovi_file: 'rimuovi_file(percorso) -> esito[booleano] — da std/file.dante',
  maiuscolo: 'maiuscolo(testo) -> testo — da std/testo.dante',
  minuscolo: 'minuscolo(testo) -> testo — da std/testo.dante',
  taglia_spazi: 'taglia_spazi(testo) -> testo — da std/testo.dante',
  dividi: 'dividi(testo, separatore) -> lista[testo] — da std/testo.dante',
  unisci: 'unisci(lista[testo], separatore) -> testo — da std/testo.dante',
  contiene_testo: 'contiene_testo(testo, pezzo) -> booleano — da std/testo.dante',
  inizia_con: 'inizia_con(testo, prefisso) -> booleano — da std/testo.dante',
  finisce_con: 'finisce_con(testo, suffisso) -> booleano — da std/testo.dante',
  sostituisci: 'sostituisci(testo, vecchio, nuovo) -> testo — da std/testo.dante',
  codice_carattere: 'codice_carattere(testo) -> numero — codepoint del primo carattere, da std/testo.dante',
  carattere_da_codice: 'carattere_da_codice(codice) -> esito[testo] — da std/testo.dante',
  numero_da_testo: 'numero_da_testo(testo) -> esito[numero] — come numero() ma esito, da std/testo.dante',
  sottotesto: 'sottotesto(testo, inizio, lunghezza) -> esito[testo] — per codepoint, da std/testo.dante',
  ripeti_testo: 'ripeti_testo(testo, volte) -> testo — da std/testo.dante',
  riempi_a_sinistra: 'riempi_a_sinistra(testo, larghezza, riempimento) -> testo — da std/testo.dante',
  riempi_a_destra: 'riempi_a_destra(testo, larghezza, riempimento) -> testo — da std/testo.dante',
  pi_greco: 'pi_greco -> numero — costante, da std/matematica.dante',
  radice: 'radice(x) -> numero — da std/matematica.dante',
  potenza: 'potenza(base, esponente) -> numero — da std/matematica.dante',
  assoluto: 'assoluto(x) -> numero — da std/matematica.dante',
  minimo: 'minimo(a, b) -> numero — da std/matematica.dante',
  massimo: 'massimo(a, b) -> numero — da std/matematica.dante',
  pavimento: 'pavimento(x) -> numero — intero sotto, da std/matematica.dante',
  soffitto: 'soffitto(x) -> numero — intero sopra, da std/matematica.dante',
  seno: 'seno(angolo) -> numero — radianti, da std/matematica.dante',
  coseno: 'coseno(angolo) -> numero — radianti, da std/matematica.dante',
  logaritmo: 'logaritmo(x) -> numero — naturale, da std/matematica.dante',
  tangente: 'tangente(angolo) -> numero — radianti, da std/matematica.dante',
  inverti_numeri: 'inverti_numeri(lista[numero]) -> lista[numero] — da std/collezioni.dante',
  inverti_testi: 'inverti_testi(lista[testo]) -> lista[testo] — da std/collezioni.dante',
  ordina_numeri: 'ordina_numeri(lista[numero]) -> lista[numero] — da std/collezioni.dante',
  ordina_testi: 'ordina_testi(lista[testo]) -> lista[testo] — da std/collezioni.dante',
  primo_numero: 'primo_numero(lista[numero]) -> forse numero — da std/collezioni.dante',
  primo_testo: 'primo_testo(lista[testo]) -> forse testo — da std/collezioni.dante',
  ultimo_numero: 'ultimo_numero(lista[numero]) -> forse numero — da std/collezioni.dante',
  ultimo_testo: 'ultimo_testo(lista[testo]) -> forse testo — da std/collezioni.dante',
  somma_numeri: 'somma_numeri(lista[numero]) -> numero — da std/collezioni.dante',
  media_numeri: 'media_numeri(lista[numero]) -> esito[numero] — da std/collezioni.dante',
  contiene_numero: 'contiene_numero(lista[numero], cercato) -> booleano — da std/collezioni.dante',
  contiene_elemento: 'contiene_elemento(lista[testo], cercato) -> booleano — da std/collezioni.dante',
  ora: 'ora() -> numero — secondi Unix, da std/tempo.dante',
  ora_millisecondi: 'ora_millisecondi() -> numero — millisecondi Unix, da std/tempo.dante',
  formatta_data_utc: 'formatta_data_utc(secondi) -> esito[testo] — ISO 8601 UTC 1970..9999, da std/tempo.dante',
  aspetta: 'aspetta(secondi) — pausa, da std/tempo.dante',
  argomenti: 'argomenti() -> lista[testo] — argomenti del programma, da std/processo.dante',
  variabile_ambiente: 'variabile_ambiente(nome) -> forse testo — da std/processo.dante',
  scrivi_errore: 'scrivi_errore(messaggio) — scrive su stderr, da std/processo.dante',
  esci: 'esci(codice) — termina con codice intero 0..255, da std/processo.dante',
  cartella_corrente: 'cartella_corrente() -> testo — cartella di lavoro, da std/processo.dante',
  Json: 'Json — enumerazione dei valori JSON (Nullo, Vero, Falso, Numero, Testo, Lista, Oggetto), da std/json.dante',
  analizza_json: 'analizza_json(testo) -> esito[Json] — RFC 8259 stretto, da std/json.dante',
  serializza_json: 'serializza_json(Json) -> esito[testo] — compatto, da std/json.dante',
  json_campo: 'json_campo(Json, nome) -> forse Json — da std/json.dante',
  come_numero: 'come_numero(Json) -> forse numero — da std/json.dante',
  come_testo: 'come_testo(Json) -> forse testo — da std/json.dante',
  come_booleano: 'come_booleano(Json) -> forse booleano — da std/json.dante',
  come_lista: 'come_lista(Json) -> forse lista[Json] — da std/json.dante',
  come_oggetto: 'come_oggetto(Json) -> forse dizionario[testo, Json] — da std/json.dante',
  analizza_csv: 'analizza_csv(testo) -> esito[lista[lista[testo]]] — RFC 4180, da std/csv.dante',
  analizza_csv_con: 'analizza_csv_con(testo, separatore) -> esito[lista[lista[testo]]] — da std/csv.dante',
  serializza_csv: 'serializza_csv(righe) -> testo — quoting minimo, LF, da std/csv.dante',
  csv_con_intestazioni: 'csv_con_intestazioni(testo) -> esito[lista[dizionario[testo, testo]]] — da std/csv.dante',
};
const PAROLE_COMPLETAMENTO = [
  'se', 'altrimenti', 'mentre', 'ripeti', 'volte', 'per', 'in', 'funzione',
  'restituisci', 'scrivi', 'chiedi', 'vero', 'falso', 'niente', 'forse',
  'e', 'o', 'non', 'salta', 'fermati', 'importa', 'pubblica', 'struttura',
  'enumerazione', 'scegli', 'caso', 'prova', 'costante', 'come',
];

function percorsoDaUri(uri) {
  if (!uri || typeof uri !== 'string' || !uri.startsWith('file://')) return null;
  try {
    const u = new URL(uri);
    let percorso = decodeURIComponent(u.pathname);
    // Windows: file:///C:/... -> C:/... (niente slash prima del drive)
    percorso = percorso.replace(/^\/([A-Za-z]:)(?=\/|$)/, '$1');
    // UNC: file://server/share/... -> //server/share/...
    if (u.hostname && u.hostname !== 'localhost')
      percorso = '//' + u.hostname + percorso;
    return percorso;
  } catch { return null; }
}

function simboliDocumento(istruzioni) {
  const simboli = [];
  const intervallo = (nodo, lunghezzaNome, scarto = 0) => ({
    start: { line: (nodo.riga || 1) - 1, character: (nodo.colonna || 1) - 1 + scarto },
    end: {
      line: (nodo.riga || 1) - 1,
      character: (nodo.colonna || 1) - 1 + scarto + (lunghezzaNome || 1),
    },
  });
  // D-25: selectionRange sul NOME dichiarato, non sulla parola chiave
  // (nodo.colonna punta alla parola chiave: funzione/struttura/...)
  const intervalloNome = (istr) =>
    intervallo(istr, istr.nome.length, istr.tipo.length + 1);
  for (const istr of istruzioni) {
    if (istr.tipo === 'importa' && istr.alias) {
      const scarto = 'importa '.length + istr.percorso.length + 2 + ' come '.length;
      simboli.push({
        name: istr.alias, kind: 2, // Module
        detail: `importa "${istr.percorso}" come ${istr.alias}`,
        range: intervallo(istr, scarto + istr.alias.length),
        selectionRange: intervallo(istr, istr.alias.length, scarto),
      });
    } else if (istr.tipo === 'funzione') {
      const parametri = istr.parametri.map((p) =>
        p.nome + (p.tipo ? `: ${p.tipo}` : '')).join(', ');
      simboli.push({
        name: istr.nome, kind: 12, // Function
        detail: `funzione ${istr.nome}(${parametri})` +
          (istr.tipoRestituito ? ` -> ${istr.tipoRestituito}` : ''),
        range: intervallo(istr, 8 + 1 + istr.nome.length),
        selectionRange: intervalloNome(istr),
      });
    } else if (istr.tipo === 'struttura' || istr.tipo === 'enumerazione') {
      const membri = istr.tipo === 'struttura' ? istr.campi : istr.varianti;
      simboli.push({
        name: istr.nome, kind: istr.tipo === 'struttura' ? 23 : 10, // Struct/Enum
        detail: istr.tipo,
        range: intervallo(istr, istr.tipo.length + 1 + istr.nome.length),
        selectionRange: intervalloNome(istr),
        children: membri.map((m) => ({
          name: m.nome, kind: istr.tipo === 'struttura' ? 8 : 22, // Field/EnumMember
          detail: istr.tipo === 'struttura' ? m.tipo : m.tipi.join(', '),
          range: intervallo(m, m.nome.length),
          selectionRange: intervallo(m, m.nome.length),
        })),
      });
    } else if (istr.tipo === 'assegna' && istr.nome && !istr.destinazione &&
               !simboli.some((s) => s.name === istr.nome)) {
      // "costante nome": la colonna del nodo punta a "costante"
      const scarto = istr.costante ? 'costante '.length : 0;
      simboli.push({
        name: istr.nome, kind: istr.costante ? 14 : 13, // Constant/Variable
        detail: (istr.costante ? 'costante ' : '') +
          (istr.tipoDichiarato || (istr.costante ? '' : 'variabile')).trim(),
        range: intervallo(istr, scarto + istr.nome.length),
        selectionRange: intervallo(istr, istr.nome.length, scarto),
      });
    }
  }
  return simboli;
}

// creaServerLSP({ invia(messaggio), esci(codice) }) -> { ricevi(messaggio) }
// Separato dal trasporto stdio così i test lo guidano in processo e via
// processo figlio con JSON-RPC scriptato.
function creaServerLSP(opzioni = {}) {
  const invia = opzioni.invia || (() => {});
  const esci = opzioni.esci || (() => {});
  const documenti = new Map(); // uri -> testo
  let chiusuraRichiesta = false;

  function diagnostiche(uri, testo) {
    const percorso = percorsoDaUri(uri);
    const risultato = [];
    let istruzioni = null;
    try {
      istruzioni = analizzaSintassi(testo, percorso || undefined);
    } catch (e) {
      risultato.push(diagnosticaDaErrore(e, percorso));
    }
    if (istruzioni) {
      let metadatiModuli = null;
      try {
        metadatiModuli = controllaTipi(testo, percorso || undefined).metadatiModuli;
      } catch (e) {
        if (e instanceof ErroreDante) risultato.push(diagnosticaDaErrore(e, percorso));
      }
      for (const avviso of analizzaAST(istruzioni, percorso || undefined,
        { metadatiModuli, soloFile: percorso || undefined }))
        risultato.push(avviso);
    }
    return risultato.map((d) => ({
      range: {
        start: { line: Math.max(0, (d.riga || 1) - 1), character: Math.max(0, (d.colonna || 1) - 1) },
        end: { line: Math.max(0, (d.riga || 1) - 1), character: Math.max(0, (d.colonna || 1)) },
      },
      severity: d.severita === 'avviso' ? 2 : 1,
      code: d.codice, source: 'dante', message: d.messaggio,
    }));
  }
  function pubblicaDiagnostiche(uri) {
    invia({
      jsonrpc: '2.0', method: 'textDocument/publishDiagnostics',
      params: { uri, diagnostics: diagnostiche(uri, documenti.get(uri) || '') },
    });
  }
  function parolaA(uri, posizione) {
    const testo = documenti.get(uri) || '';
    const riga = testo.split('\n')[posizione.line] || '';
    let inizio = posizione.character;
    let fine = posizione.character;
    const carattereNome = /[\p{L}\p{M}\p{N}_]/u;
    while (inizio > 0 && carattereNome.test(riga[inizio - 1])) inizio--;
    while (fine < riga.length && carattereNome.test(riga[fine])) fine++;
    // NFC come lexer/simboli/completion: hover su un nome NFD trova
    // il simbolo dichiarato (normalizzato NFC dal lexer)
    return riga.slice(inizio, fine).normalize('NFC');
  }

  function ricevi(messaggio) {
    if (!messaggio || typeof messaggio !== 'object' || Array.isArray(messaggio)) {
      invia({ jsonrpc: '2.0', id: null,
        error: { code: -32600, message: 'richiesta non valida: atteso un oggetto JSON-RPC' } });
      return;
    }
    const { id, method, params } = messaggio;
    let risposto = false;
    const rispondi = (result) => {
      if (id !== undefined && !risposto) {
        risposto = true;
        invia({ jsonrpc: '2.0', id, result });
      }
    };
    const rispondiErrore = (code, message) => {
      if (id !== undefined && !risposto) {
        risposto = true;
        invia({ jsonrpc: '2.0', id, error: { code, message } });
      }
    };
    if (typeof method !== 'string' || !method) {
      rispondiErrore(-32600, 'richiesta non valida: metodo mancante');
      return;
    }
    // validazione params per i metodi che li dereferenziano (audit D-15):
    // richiesta malformata = -32602, mai nessuna risposta / client appeso
    const metodiDocumento = ['textDocument/didOpen', 'textDocument/didChange',
      'textDocument/didClose', 'textDocument/hover',
      'textDocument/completion', 'textDocument/documentSymbol'];
    if (metodiDocumento.includes(method)) {
      const td = params && params.textDocument;
      const posizioneOk = method !== 'textDocument/hover' ||
        (params && params.position && Number.isInteger(params.position.line) &&
         Number.isInteger(params.position.character));
      const testoOk = method !== 'textDocument/didOpen' ||
        typeof (td && td.text) === 'string';
      if (!td || typeof td.uri !== 'string' || !posizioneOk || !testoOk) {
        rispondiErrore(-32602, `parametri non validi per ${method}`);
        return;
      }
    }
    try {
      gestisci(id, method, params, rispondi, rispondiErrore);
    } catch (e) {
      rispondiErrore(-32603, `errore interno dante-lsp: ${e && e.message ? e.message : e}`);
    }
  }
  function gestisci(id, method, params, rispondi, rispondiErrore) {
    switch (method) {
      case 'initialize':
        rispondi({
          capabilities: {
            textDocumentSync: 1, // Full
            hoverProvider: true,
            completionProvider: { triggerCharacters: ['.'] },
            documentSymbolProvider: true,
          },
          serverInfo: { name: 'dante-lsp', version: opzioni.versione || '1.3.0' },
        });
        break;
      case 'initialized': break;
      case 'shutdown':
        chiusuraRichiesta = true;
        rispondi(null);
        break;
      case 'exit':
        esci(chiusuraRichiesta ? 0 : 1);
        break;
      case 'textDocument/didOpen':
        documenti.set(params.textDocument.uri, params.textDocument.text);
        pubblicaDiagnostiche(params.textDocument.uri);
        break;
      case 'textDocument/didChange': {
        const cambiamenti = params.contentChanges || [];
        if (cambiamenti.length)
          documenti.set(params.textDocument.uri,
            cambiamenti[cambiamenti.length - 1].text);
        pubblicaDiagnostiche(params.textDocument.uri);
        break;
      }
      case 'textDocument/didClose':
        documenti.delete(params.textDocument.uri);
        invia({
          jsonrpc: '2.0', method: 'textDocument/publishDiagnostics',
          params: { uri: params.textDocument.uri, diagnostics: [] },
        });
        break;
      case 'textDocument/hover': {
        const parola = parolaA(params.textDocument.uri, params.position);
        let descrizione = DESCRIZIONI[parola] || null;
        if (!descrizione && parola) {
          try {
            const istruzioni = analizzaSintassi(documenti.get(params.textDocument.uri) || '');
            const simbolo = simboliDocumento(istruzioni).find((s) => s.name === parola);
            if (simbolo) descrizione = simbolo.detail;
          } catch { /* documento non valido: niente hover */ }
        }
        rispondi(descrizione
          ? { contents: { kind: 'markdown', value: '```dante\n' + descrizione + '\n```' } }
          : null);
        break;
      }
      case 'textDocument/completion': {
        const elementi = [
          ...PAROLE_COMPLETAMENTO.map((p) => ({ label: p, kind: 14 })), // Keyword
          ...Object.keys(DESCRIZIONI)
            .filter((p) => !PAROLE_COMPLETAMENTO.includes(p))
            .map((p) => ({ label: p, kind: 3, detail: DESCRIZIONI[p] })), // Function
        ];
        try {
          const istruzioni = analizzaSintassi(documenti.get(params.textDocument.uri) || '');
          for (const simbolo of simboliDocumento(istruzioni))
            if (!elementi.some((e) => e.label === simbolo.name))
              elementi.push({ label: simbolo.name, kind: 6, detail: simbolo.detail });
        } catch { /* documento non valido: solo parole chiave */ }
        rispondi(elementi);
        break;
      }
      case 'textDocument/documentSymbol': {
        let simboli = [];
        try {
          simboli = simboliDocumento(
            analizzaSintassi(documenti.get(params.textDocument.uri) || ''));
        } catch { simboli = []; }
        rispondi(simboli);
        break;
      }
      default:
        rispondiErrore(-32601, `metodo non supportato da dante-lsp: ${method}`);
        break;
    }
  }
  return { ricevi, documenti };
}

// trasporto stdio: framing Content-Length come da specifica LSP
function avviaLSP(opzioni = {}) {
  const server = creaServerLSP({
    versione: opzioni.versione,
    invia: (messaggio) => {
      const corpo = JSON.stringify(messaggio);
      process.stdout.write(
        `Content-Length: ${Buffer.byteLength(corpo, 'utf8')}\r\n\r\n${corpo}`);
    },
    esci: (codice) => process.exit(codice),
  });
  let buffer = Buffer.alloc(0);
  process.stdin.on('data', (pezzo) => {
    buffer = Buffer.concat([buffer, pezzo]);
    for (;;) {
      const fineIntestazione = buffer.indexOf('\r\n\r\n');
      if (fineIntestazione < 0) return;
      const intestazione = buffer.slice(0, fineIntestazione).toString('utf8');
      const m = /Content-Length:\s*(\d+)/i.exec(intestazione);
      if (!m) { buffer = buffer.slice(fineIntestazione + 4); continue; }
      const lunghezza = parseInt(m[1], 10);
      const inizio = fineIntestazione + 4;
      if (buffer.length < inizio + lunghezza) return;
      const corpo = buffer.slice(inizio, inizio + lunghezza).toString('utf8');
      buffer = buffer.slice(inizio + lunghezza);
      let messaggio;
      try { messaggio = JSON.parse(corpo); } catch {
        const risposta = JSON.stringify({ jsonrpc: '2.0', id: null,
          error: { code: -32700, message: 'errore di parsing JSON' } });
        process.stdout.write(
          `Content-Length: ${Buffer.byteLength(risposta, 'utf8')}\r\n\r\n${risposta}`);
        continue;
      }
      server.ricevi(messaggio);
    }
  });
  process.stdin.on('end', () => process.exit(0));
}

module.exports = { creaServerLSP, avviaLSP, simboliDocumento, percorsoDaUri, DESCRIZIONI };

});
__danteDefinisci("src/sistemi.js", function (module, exports, require) {
'use strict';
// Dante Systems (sperimentale): profilo freestanding x86_64-none.
// Frontend condiviso (lexer/parser/controllo tipi), IR systems tipizzata
// e verificata, backend C freestanding senza libc e senza runtime
// standard. Subset dichiarato: tipi fissi, booleano, puntatori raw,
// funzioni, se/mentre, pericoloso, intrinseci porta/volatile.
// Tutto il resto è rifiutato con diagnostica, mai simulato.
const { ErroreDante } = require('./errori.js');
const {
  controllaTipi, TIPI_BASSI, eBasso, ePuntatore, dentroPuntatore, layoutTipo,
} = require('./tipi.js');

const TARGET = {
  nome: 'x86_64-none', architettura: 'x86-64', abi: 'SysV',
  endian: 'little', bitPuntatore: 64, formatoOggetto: 'ELF64',
};

const INTRINSECI = ['leggi_porta_u8', 'scrivi_porta_u8', 'leggi_porta_u16',
  'scrivi_porta_u16', 'leggi_porta_u32',
  'scrivi_porta_u32', 'leggi_volatile', 'scrivi_volatile', 'carica_idt',
  'abilita_interrupt', 'disabilita_interrupt', 'rimappa_pic',
  'smaschera_irq', 'maschera_irq', 'info_multiboot',
  'magic_multiboot', 'inizio_heap', 'fine_heap', 'cambia_contesto',
  'leggi_flag_interrupt', 'in_handler', 'trampolino_fine',
  'frame_interrotto', 'campo_frame', 'cambia_stack_interrotto',
  'leggi_cr0', 'leggi_cr2', 'leggi_cr3', 'leggi_cr4', 'scrivi_cr3',
  'invalida_tlb', 'abilita_nx', 'cpuid_eax', 'cpuid_edx', 'cpuid_ecx', 'inizio_testo',
  'fine_testo', 'inizio_dati', 'fine_dati', 'guardia_stack',
  'chiama_indirizzo', 'imposta_rsp0', 'leggi_rsp0',
  'syscall_utente', 'memoria_utente', 'scrivi_byte_utente',
  'leggi_byte_utente'];
// M8: intrinseci ABI utente, leciti fuori da pericoloso (ring3).
const INTRINSECI_UTENTE = ['syscall_utente', 'memoria_utente',
  'scrivi_byte_utente', 'leggi_byte_utente'];
const ARITA_INTRINSECI = { leggi_porta_u8: 1, scrivi_porta_u8: 2,
  leggi_porta_u16: 1, scrivi_porta_u16: 2,
  leggi_porta_u32: 1, scrivi_porta_u32: 2, leggi_volatile: 1,
  scrivi_volatile: 2, carica_idt: 0, abilita_interrupt: 0,
  disabilita_interrupt: 0, rimappa_pic: 0, smaschera_irq: 1,
  maschera_irq: 1, info_multiboot: 0, magic_multiboot: 0,
  inizio_heap: 0, fine_heap: 0, cambia_contesto: 2,
  leggi_flag_interrupt: 0, in_handler: 0, trampolino_fine: 0,
  frame_interrotto: 0, campo_frame: 1, cambia_stack_interrotto: 1,
  leggi_cr0: 0, leggi_cr2: 0, leggi_cr3: 0, leggi_cr4: 0, scrivi_cr3: 1,
  invalida_tlb: 1, abilita_nx: 0, cpuid_eax: 1, cpuid_edx: 1, cpuid_ecx: 1,
  inizio_testo: 0, fine_testo: 0, inizio_dati: 0, fine_dati: 0,
  guardia_stack: 0, chiama_indirizzo: 1, imposta_rsp0: 1,
  leggi_rsp0: 0, syscall_utente: 4, memoria_utente: 0,
  scrivi_byte_utente: 2, leggi_byte_utente: 1 };

class Abbassatore {
  constructor(definizioni) {
    this.definizioni = definizioni;
    this.funzioni = new Map();
    this.globali = new Map();
    this.struttureUsate = new Set();
  }
  errore(messaggio, nodo) { throw new ErroreDante(messaggio, nodo && nodo.span); }
  tipoSupportato(tipo, nodo) {
    if (eBasso(tipo) || tipo === 'booleano' || tipo === 'niente' || ePuntatore(tipo)) {
      if (ePuntatore(tipo)) this.tipoSupportato(dentroPuntatore(tipo), nodo);
      return;
    }
    this.errore(`il profilo freestanding x86_64-none non supporta il tipo ${tipo}: subset systems = tipi fissi, booleano, puntatore[T]`, nodo);
  }
  programma(istruzioni) {
    const globali = [];
    const funzioni = [];
    for (const istr of istruzioni) {
      if (istr.tipo === 'funzione') {
        istr.parametri.forEach((p) => this.tipoSupportato(p.tipoRisolto, istr));
        this.tipoSupportato(istr.firma.restituisce, istr);
        this.funzioni.set(istr.nome, istr.firma);
        funzioni.push(istr);
      } else if (istr.tipo === 'assegna' && !istr.destinazione) {
        if (this.globali.has(istr.nome))
          this.errore(`globale "${istr.nome}" dichiarata due volte nel profilo freestanding`, istr);
        this.tipoSupportato(istr.tipoVariabile, istr);
        this.globali.set(istr.nome, istr.tipoVariabile);
        globali.push(istr);
      } else if (istr.tipo === 'struttura' || istr.tipo === 'enumerazione') {
        // definizioni: ammesse per dimensione_di; valori struttura non nel subset
      } else {
        this.errore('nel profilo freestanding il primo livello contiene solo funzioni, costanti/variabili globali systems e definizioni di tipo: niente codice eseguibile fuori da funzione avvio()', istr);
      }
    }
    // Convenzione handler (M11): nomi riservati di fatto, firma fissa.
    for (const [nome, tipi] of [['gestore_eccezione', ['u64', 'u64']],
        ['gestore_interrupt', ['u64']]]) {
      const g = funzioni.find((f) => f.nome === nome);
      if (g && (g.parametri.map((x) => x.tipoRisolto).join() !== tipi.join() ||
          g.firma.restituisce !== 'niente'))
        this.errore(`funzione ${nome} deve avere firma (${tipi.join(', ')}) e non restituire valori`, g);
    }
    for (const f of funzioni) {
      const base = f.nome.split('.').pop();
      if (f.nome.includes('.') &&
          ['gestore_eccezione', 'gestore_interrupt', 'task_fine'].includes(base))
        this.errore(`funzione ${base} in un modulo non viene riconosciuta dal kernel: dichiarala nel file principale (nome piatto), il modulo fornisce le funzioni che chiama`, f);
      if (!/^[\p{L}_][\p{L}\p{M}\p{N}_]*(\.[\p{L}_][\p{L}\p{M}\p{N}_]*)*$/u.test(f.nome))
        this.errore(`nome funzione "${f.nome}" non valido nel profilo freestanding: rinomina il file modulo (il prefisso non può iniziare con una cifra)`, f);
    }
    const avvio = funzioni.find((f) => f.nome === 'avvio');
    if (!avvio)
      this.errore('entry freestanding mancante: dichiara funzione avvio() senza parametri', null);
    if (avvio.parametri.length || avvio.firma.restituisce !== 'niente')
      this.errore('funzione avvio() deve non avere parametri e non restituire valori', avvio);
    const funzioniIR = funzioni.map((f) => ({
      nome: f.nome,
      parametri: f.parametri.map((p) => ({ nome: p.nome, tipo: p.tipoRisolto })),
      restituisce: f.firma.restituisce,
      corpo: this.blocco(f.corpo, new Map(f.parametri.map((p) => [p.nome, p.tipoRisolto])), 0),
    }));
    return {
      target: TARGET.nome,
      globali: globali.map((g) => ({
        nome: g.nome, tipo: g.tipoVariabile,
        valore: this.costanteGlobale(g),
      })),
      // definizioni per ricalcolare dimensione_di(struttura) nel
      // verificatore: solo strutture usate (e loro campi struttura)
      strutture: [...this.struttureUsate].map((nome) => ({
        nome,
        campi: this.definizioni.strutture.get(nome).campi
          .map((c) => ({ nome: c.nome, tipo: c.tipo })),
      })),
      funzioni: funzioniIR,
    };
  }
  costanteGlobale(g) {
    // F10: espressioni costanti complete con wrap definito: letterali,
    // unarie/binari, conversioni, dimensione_di, puntatore costante,
    // riferimento a globale costante precedente. Niente chiamate utente.
    if (!this.valoriGlobali) this.valoriGlobali = new Map();
    const avvolgi = (tipo, v) => {
      if (!eBasso(tipo)) return v;
      const bit = BigInt(TIPI_BASSI[tipo].bit);
      let r = typeof v === 'bigint' ? v : BigInt(Math.trunc(v === true ? 1 : v === false ? 0 : v));
      const modulo = 1n << bit;
      r = ((r % modulo) + modulo) % modulo;
      if (TIPI_BASSI[tipo].segno && r >= (1n << (bit - 1n))) r -= modulo;
      return r <= BigInt(Number.MAX_SAFE_INTEGER) &&
        r >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(r) : r;
    };
    const valuta = (e) => {
      switch (e.tipo) {
        case 'letterale':
          if (typeof e.valore === 'number' || typeof e.valore === 'boolean')
            return e.valore;
          break;
        case 'nome':
          if (this.valoriGlobali.has(e.nome)) return this.valoriGlobali.get(e.nome);
          break;
        case 'unaria': {
          const v = valuta(e.expr);
          if (e.op === 'non') return !v;
          if (e.op === '~') return avvolgi(e.tipoInferito, ~BigInt(v));
          if (e.op === '-') return eBasso(e.tipoInferito)
            ? avvolgi(e.tipoInferito, -BigInt(v)) : -v;
          break;
        }
        case 'binaria': {
          if (e.op === 'e') return !!valuta(e.sx) && !!valuta(e.dx);
          if (e.op === 'o') return !!valuta(e.sx) || !!valuta(e.dx);
          const a = valuta(e.sx), b = valuta(e.dx);
          if (['==', '!=', '>', '<', '>=', '<='].includes(e.op))
            return { '==': a === b, '!=': a !== b, '>': a > b,
              '<': a < b, '>=': a >= b, '<=': a <= b }[e.op];
          const aa = BigInt(a), bb = BigInt(b);
          if ((e.op === '/' || e.op === '%') && bb === 0n) break;
          const bit = eBasso(e.tipoInferito) ? BigInt(TIPI_BASSI[e.tipoInferito].bit) : 64n;
          const conteggio = bb & (bit - 1n);
          const r = { '+': aa + bb, '-': aa - bb, '*': aa * bb,
            '/': aa / bb, '%': aa % bb, '&': aa & bb, '|': aa | bb,
            '^': aa ^ bb, '<<': aa << conteggio, '>>': aa >> conteggio }[e.op];
          if (r === undefined) break;
          return eBasso(e.tipoInferito) ? avvolgi(e.tipoInferito, r) : Number(r);
        }
        case 'conversione_puntatore': {
          const v = valuta(e.expr);
          if (typeof v === 'number' && Number.isInteger(v) && v >= 0) return v;
          break;
        }
        case 'chiamata': {
          if (e.nome === 'dimensione_di' || e.nome === 'allineamento_di') {
            const layout = layoutTipo(e.tipoArgomento, this.definizioni);
            if (layout) return e.nome === 'dimensione_di'
              ? layout.dimensione : layout.allineamento;
          }
          if (e.conversioneBassa) return avvolgi(e.conversioneBassa, valuta(e.argomenti[0]));
          break;
        }
      }
      this.errore(`la globale "${g.nome}" nel profilo freestanding vuole un inizializzatore costante (letterale, espressione costante, conversione, dimensione_di o puntatore costante), non questa espressione`, g);
    };
    const valore = valuta(g.valore);
    const finale = eBasso(g.tipoVariabile) ? avvolgi(g.tipoVariabile, valore) : valore;
    this.valoriGlobali.set(g.nome, finale);
    return finale;
  }
  blocco(istruzioni, locali, pericoloso) {
    return istruzioni.map((i) => this.istruzione(i, locali, pericoloso));
  }
  istruzione(istr, locali, pericoloso) {
    switch (istr.tipo) {
      case 'pericoloso':
        return { op: 'pericoloso', corpo: this.blocco(istr.corpo, locali, pericoloso + 1) };
      case 'assegna': {
        if (istr.destinazione) {
          if (istr.destinazione.tipo === 'unaria' && istr.destinazione.op === '*')
            return {
              op: 'scrivi_puntatore', pericoloso: pericoloso > 0,
              puntatore: this.espressione(istr.destinazione.expr, locali, pericoloso),
              expr: this.espressione(istr.valore, locali, pericoloso),
              operatore: istr.operatore,
            };
          this.errore('nel profilo freestanding si assegna solo a variabili o a *puntatore in pericoloso', istr);
        }
        const tipo = istr.tipoVariabile;
        this.tipoSupportato(tipo, istr);
        // Assegnazione a globale systems: solo se marcata da tipi.js
        // (globale dichiarata prima della funzione, niente annotazione
        // locale). Altrimenti slot locale, come interprete/IR hosted:
        // stessa semantica in tutti i motori (F1/F3 revisione M14).
        if (!istr.globaleSystems)
          locali.set(istr.nome, tipo);
        let expr = this.espressione(istr.valore, locali, pericoloso);
        if (istr.operatore !== '=')
          expr = {
            op: 'binaria', operatore: istr.operatore.slice(0, -1), tipo,
            sx: { op: 'nome', nome: istr.nome, tipo }, dx: expr,
          };
        return { op: 'assegna', nome: istr.nome, tipo, expr, globale: !!istr.globaleSystems };
      }
      case 'se':
        return {
          op: 'se',
          rami: istr.rami.map((r) => ({
            condizione: this.espressione(r.condizione, locali, pericoloso),
            corpo: this.blocco(r.corpo, locali, pericoloso),
          })),
          altrimenti: istr.altrimenti ? this.blocco(istr.altrimenti, locali, pericoloso) : null,
        };
      case 'mentre':
        return {
          op: 'mentre',
          condizione: this.espressione(istr.condizione, locali, pericoloso),
          corpo: this.blocco(istr.corpo, locali, pericoloso),
        };
      case 'restituisci':
        return {
          op: 'restituisci',
          expr: istr.valore ? this.espressione(istr.valore, locali, pericoloso) : null,
        };
      case 'espressione':
        return { op: 'espressione', expr: this.espressione(istr.expr, locali, pericoloso) };
      case 'salta': return { op: 'salta' };
      case 'fermati': return { op: 'fermati' };
      default:
        this.errore(`istruzione "${istr.tipo}" non supportata nel profilo freestanding x86_64-none`, istr);
    }
  }
  espressione(expr, locali, pericoloso) {
    const tipo = expr.tipoInferito;
    if (tipo === 'numero') {
      // numero nel freestanding solo come costante dentro conversione
      const piega = (e) => {
        if (e.tipo === 'letterale' && typeof e.valore === 'number') return e.valore;
        if (e.tipo === 'unaria' && e.op === '-') return -piega(e.expr);
        if (e.tipo === 'binaria' && ['+', '-', '*', '/', '%'].includes(e.op)) {
          const a = piega(e.sx), b = piega(e.dx);
          return { '+': a + b, '-': a - b, '*': a * b, '/': a / b, '%': a % b }[e.op];
        }
        this.errore('nel profilo freestanding "numero" è ammesso solo come costante in una conversione esplicita, esempio u8(65) o i8(-128)', e);
      };
      return { op: 'letterale', valore: piega(expr), tipo: 'numero' };
    }
    switch (expr.tipo) {
      case 'letterale':
        if (typeof expr.valore === 'number' || typeof expr.valore === 'boolean')
          return { op: 'letterale', valore: expr.valore, tipo: expr.carattere ? 'u8' : tipo };
        this.errore('letterali testo/niente non supportati nel profilo freestanding', expr);
        break;
      case 'nome': {
        const t = locali.get(expr.nome) || this.globali.get(expr.nome);
        if (!t) this.errore(`variabile "${expr.nome}" non dichiarata nel subset systems`, expr);
        return { op: 'nome', nome: expr.nome, tipo: t };
      }
      case 'binaria':
        return {
          op: 'binaria', operatore: expr.op, tipo,
          sx: this.espressione(expr.sx, locali, pericoloso),
          dx: this.espressione(expr.dx, locali, pericoloso),
        };
      case 'unaria':
        return {
          op: 'unaria', operatore: expr.op, tipo, pericoloso: pericoloso > 0,
          expr: this.espressione(expr.expr, locali, pericoloso),
        };
      case 'conversione_puntatore':
        return {
          op: 'conversione_puntatore', tipo: expr.tipoPuntatore,
          pericoloso: pericoloso > 0,
          expr: this.espressione(expr.expr, locali, pericoloso),
        };
      case 'chiamata': {
        if (expr.nome === 'dimensione_di' || expr.nome === 'allineamento_di') {
          const raccogli = (nome) => {
            const def = this.definizioni && this.definizioni.strutture.get(nome);
            if (!def || this.struttureUsate.has(nome)) return;
            this.struttureUsate.add(nome);
            def.campi.forEach((c) => raccogli(c.tipo));
          };
          raccogli(expr.tipoArgomento);
          const layout = layoutTipo(expr.tipoArgomento, this.definizioni);
          if (!layout)
            this.errore(`${expr.nome}(${expr.tipoArgomento}) non ha layout systems definito`, expr);
          return {
            op: 'dimensione', operazione: expr.nome,
            tipoArgomento: expr.tipoArgomento, tipo: 'usize',
            valore: expr.nome === 'dimensione_di' ? layout.dimensione : layout.allineamento,
          };
        }
        if (expr.conversioneBassa)
          return {
            op: 'conversione', tipo: expr.conversioneBassa,
            expr: this.espressione(expr.argomenti[0], locali, pericoloso),
          };
        if (expr.nome === 'indirizzo_funzione')
          return {
            op: 'indirizzo_funzione', nome: expr.argomenti[0].nome,
            tipo: 'usize', pericoloso: pericoloso > 0,
          };
        if (INTRINSECI.includes(expr.nome) || this.funzioni.has(expr.nome))
          return {
            op: 'chiamata', nome: expr.nome, tipo,
            pericoloso: pericoloso > 0,
            argomenti: expr.argomenti.map((a) => this.espressione(a, locali, pericoloso)),
          };
        this.errore(`chiamata "${expr.nome}" non supportata nel profilo freestanding x86_64-none`, expr);
        break;
      }
      default:
        this.errore(`espressione "${expr.tipo}" non supportata nel profilo freestanding x86_64-none`, expr);
    }
  }
}

function generaIRSystems(sorgente, nomeFile) {
  const istruzioni = controllaTipi(sorgente, nomeFile);
  const ir = new Abbassatore(istruzioni.definizioni).programma(istruzioni);
  verificaIRSystems(ir);
  return ir;
}

// Verificatore indipendente (F2/F3 Systems 2.0): coerenza tipi
// completa, non solo forme. Dichiarati vs usati (locali, parametri,
// globali, firme), range letterali/globali, operatori in whitelist
// ovunque (anche scrivi_puntatore: niente iniezione C), salta/fermati
// solo in ciclo, ritorni coerenti, firme handler/task_fine, pericoloso
// sugli intrinseci/deref, dimensione ricalcolata. IR a mano incoerente
// = rifiuto, sempre.
function verificaIRSystemsInterna(ir) {
  const errore = (m) => { throw new ErroreDante(`IR systems non valida: ${m}`); };
  if (!ir || ir.target !== TARGET.nome) errore('target mancante o sconosciuto');
  if (!Array.isArray(ir.funzioni) || !Array.isArray(ir.globali))
    errore('funzioni/globali devono essere liste');
  const NOME_OK = /^[\p{L}_][\p{L}\p{M}\p{N}_]*(\.[\p{L}_][\p{L}\p{M}\p{N}_]*)*$/u;
  // M12 fuzz IR ostile: niente coercizione regex su non-stringhe
  // (true -> "true" passava e crashava il generatore C).
  const nomeOk = (n) => typeof n === 'string' && NOME_OK.test(n);
  const tipoOk = (t) => eBasso(t) || t === 'booleano' || t === 'niente' ||
    (ePuntatore(t) && tipoOk(dentroPuntatore(t)));
  const inRange = (tipo, valore) => {
    if (!Number.isInteger(valore)) return false;
    const { bit, segno } = TIPI_BASSI[tipo];
    const v = BigInt(valore);
    return segno
      ? v >= -(1n << BigInt(bit - 1)) && v < (1n << BigInt(bit - 1))
      : v >= 0n && v < (1n << BigInt(bit));
  };
  // strutture per dimensione_di: definizioni nell'IR, layout ricalcolato
  if (ir.strutture !== undefined && !Array.isArray(ir.strutture))
    errore('strutture deve essere una lista');
  const strutture = new Map();
  for (const s of ir.strutture || []) {
    if (!s || !nomeOk(s.nome) || strutture.has(s.nome) ||
        !Array.isArray(s.campi) || !s.campi.length)
      errore(`struttura malformata: ${s && s.nome}`);
    for (const c of s.campi)
      if (!c || !nomeOk(c.nome) ||
          !(eBasso(c.tipo) || c.tipo === 'booleano' || ePuntatore(c.tipo) ||
            strutture.has(c.tipo) || (ir.strutture || []).some((x) => x.nome === c.tipo)))
        errore(`campo struttura malformato: ${s.nome}.${c && c.nome}`);
    strutture.set(s.nome, s);
  }
  const layoutDi = (tipo, visti = new Set()) => {
    const base = layoutTipo(tipo, null);
    if (base) return base;
    const def = strutture.get(tipo);
    if (!def || visti.has(tipo)) return null;
    visti.add(tipo);
    let offset = 0, allineamento = 1;
    for (const campo of def.campi) {
      const l = layoutDi(campo.tipo, visti);
      if (!l) return null;
      offset = Math.ceil(offset / l.allineamento) * l.allineamento + l.dimensione;
      allineamento = Math.max(allineamento, l.allineamento);
    }
    return { dimensione: Math.ceil(offset / allineamento) * allineamento, allineamento };
  };
  const avii = ir.funzioni.filter((f) => f && f.nome === 'avvio');
  if (avii.length !== 1 || !Array.isArray(avii[0].parametri) ||
      avii[0].parametri.length || avii[0].restituisce !== 'niente')
    errore('entry avvio() mancante, duplicata o con firma sbagliata');
  const firme = new Map();
  for (const f of ir.funzioni) {
    if (!f || !nomeOk(f.nome) || firme.has(f.nome) ||
        !Array.isArray(f.parametri) || !Array.isArray(f.corpo) ||
        !tipoOk(f.restituisce))
      errore(`funzione malformata o duplicata: ${f && f.nome}`);
    firme.set(f.nome, f);
  }
  const globali = new Map();
  for (const g of ir.globali) {
    if (!g || !nomeOk(g.nome) || globali.has(g.nome) ||
        firme.has(g.nome) || !tipoOk(g.tipo) || g.tipo === 'niente')
      errore(`globale malformata: ${g && g.nome}`);
    if (g.tipo === 'booleano' && typeof g.valore !== 'boolean')
      errore(`globale ${g.nome}: valore non booleano`);
    else if (eBasso(g.tipo) && !inRange(g.tipo, g.valore))
      errore(`globale ${g.nome}: valore ${g.valore} fuori range ${g.tipo}`);
    else if (ePuntatore(g.tipo) &&
        !(Number.isInteger(g.valore) && g.valore >= 0))
      errore(`globale ${g.nome}: indirizzo puntatore non valido ${g.valore}`);
    globali.set(g.nome, g.tipo);
  }
  const OP_BINARIE = ['+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>',
    '==', '!=', '>', '<', '>=', '<=', 'e', 'o'];
  const OP_ASSEGNA = ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=',
    '^=', '<<=', '>>='];
  const visitaExpr = (e, pericoloso, locali) => {
    if (!e || typeof e !== 'object') errore('espressione malformata');
    if (e.op === 'letterale') {
      if (e.tipo === 'booleano') {
        if (typeof e.valore !== 'boolean') errore('letterale booleano con valore non booleano');
      } else if (e.tipo === 'numero') {
        if (!(typeof e.valore === 'number' && Number.isFinite(e.valore)))
          errore('letterale numero non finito');
      } else if (eBasso(e.tipo)) {
        if (!inRange(e.tipo, e.valore))
          errore(`letterale ${e.valore} fuori range ${e.tipo}`);
      } else errore(`letterale tipo ${e.tipo}`);
      return e.tipo;
    }
    if (!tipoOk(e.tipo)) errore(`tipo non concreto ${e.tipo}`);
    if (e.op === 'nome') {
      const dichiarato = locali.has(e.nome) ? locali.get(e.nome)
        : globali.get(e.nome);
      if (!nomeOk(e.nome) || dichiarato === undefined)
        errore(`nome non dichiarato ${e.nome}`);
      if (dichiarato !== e.tipo)
        errore(`nome ${e.nome}: dichiarato ${dichiarato}, usato come ${e.tipo}`);
      return e.tipo;
    }
    if (e.op === 'dimensione') {
      if (!['dimensione_di', 'allineamento_di'].includes(e.operazione))
        errore(`operazione dimensione sconosciuta ${e.operazione}`);
      if (e.tipo !== 'usize') errore(`dimensione_di restituisce usize, non ${e.tipo}`);
      const layout = layoutDi(e.tipoArgomento);
      if (!layout) errore(`dimensione di tipo senza layout noto: ${e.tipoArgomento}`);
      const atteso = e.operazione === 'dimensione_di' ? layout.dimensione : layout.allineamento;
      if (e.valore !== atteso)
        errore(`${e.operazione}(${e.tipoArgomento}) dichiara ${e.valore}, layout ${atteso}`);
      return e.tipo;
    }
    if (e.op === 'indirizzo_funzione') {
      if (!pericoloso) errore('indirizzo_funzione fuori da pericoloso');
      const f = firme.get(e.nome);
      if (!f || f.parametri.length || f.restituisce !== 'niente' ||
          e.nome === 'avvio' || e.tipo !== 'usize')
        errore(`indirizzo_funzione: ${e.nome} non è una funzione () -> niente`);
      return e.tipo;
    }
    if (!['binaria', 'unaria', 'chiamata', 'conversione', 'conversione_puntatore'].includes(e.op))
      errore(`op espressione sconosciuta ${e.op}`);
    if (e.op === 'binaria') {
      if (!OP_BINARIE.includes(e.operatore))
        errore(`operatore binario sconosciuto ${e.operatore}`);
      const sx = visitaExpr(e.sx, pericoloso, locali);
      const dx = visitaExpr(e.dx, pericoloso, locali);
      const op = e.operatore;
      const incoerente = () => errore(
        `binaria ${op}: operandi ${sx} e ${dx} incoerenti col risultato ${e.tipo}`);
      if (op === 'e' || op === 'o') {
        if (sx !== 'booleano' || dx !== 'booleano' || e.tipo !== 'booleano') incoerente();
      } else if (['==', '!='].includes(op)) {
        if (sx !== dx || e.tipo !== 'booleano' || sx === 'niente') incoerente();
      } else if (['>', '<', '>=', '<='].includes(op)) {
        if (sx !== dx || !eBasso(sx) || e.tipo !== 'booleano') incoerente();
      } else if (['<<', '>>'].includes(op)) {
        if (!eBasso(sx) || !eBasso(dx) || e.tipo !== sx) incoerente();
      } else if (ePuntatore(sx) || ePuntatore(dx)) {
        const ok = ((op === '+' || op === '-') && ePuntatore(sx) &&
            dx === 'isize' && e.tipo === sx) ||
          (op === '-' && sx === dx && e.tipo === 'isize');
        if (!ok) incoerente();
      } else if (!eBasso(sx) || sx !== dx || e.tipo !== sx) incoerente();
      return e.tipo;
    }
    if (e.op === 'unaria') {
      if (!['*', '~', '-', 'non'].includes(e.operatore))
        errore(`operatore unario sconosciuto ${e.operatore}`);
      const dentro = visitaExpr(e.expr, pericoloso, locali);
      if (e.operatore === '*') {
        if (!pericoloso) errore('dereferenziazione fuori da pericoloso');
        if (!ePuntatore(dentro) || e.tipo !== dentroPuntatore(dentro) ||
            !(eBasso(e.tipo) || ePuntatore(e.tipo)))
          errore(`deref di ${dentro} incoerente col tipo ${e.tipo}`);
      } else if (e.operatore === '~') {
        if (!eBasso(dentro) || e.tipo !== dentro)
          errore(`~ su ${dentro} incoerente col tipo ${e.tipo}`);
      } else if (e.operatore === '-') {
        if (!eBasso(dentro) || !TIPI_BASSI[dentro].segno || e.tipo !== dentro)
          errore(`negazione di ${dentro} incoerente col tipo ${e.tipo}`);
      } else if (dentro !== 'booleano' || e.tipo !== 'booleano')
        errore(`non su ${dentro} incoerente col tipo ${e.tipo}`);
      return e.tipo;
    }
    if (e.op === 'conversione') {
      if (!eBasso(e.tipo)) errore(`conversione a tipo non fisso ${e.tipo}`);
      const da = visitaExpr(e.expr, pericoloso, locali);
      if (ePuntatore(da)) {
        if (!pericoloso || (e.tipo !== 'usize' && e.tipo !== 'isize'))
          errore('conversione puntatore->intero solo usize/isize in pericoloso');
      } else if (!eBasso(da) && da !== 'numero' && da !== 'booleano')
        errore(`conversione da ${da} a ${e.tipo} non ammessa`);
      if (e.expr.op === 'letterale' && da === 'numero' &&
          !inRange(e.tipo, e.expr.valore))
        errore(`conversione costante ${e.expr.valore} fuori range ${e.tipo}`);
      return e.tipo;
    }
    if (e.op === 'conversione_puntatore') {
      if (!pericoloso) errore('conversione a puntatore fuori da pericoloso');
      if (!ePuntatore(e.tipo)) errore(`conversione_puntatore a ${e.tipo}`);
      const da = visitaExpr(e.expr, pericoloso, locali);
      if (da !== 'usize' && da !== 'numero')
        errore(`indirizzo per ${e.tipo} deve essere usize, non ${da}`);
      return e.tipo;
    }
    // chiamata
    if (!nomeOk(e.nome) || !Array.isArray(e.argomenti))
      errore(`chiamata malformata ${e.nome}`);
    const intrinseco = INTRINSECI.includes(e.nome);
    if (intrinseco && !pericoloso && !INTRINSECI_UTENTE.includes(e.nome))
      errore(`intrinseco ${e.nome} fuori da pericoloso`);
    if (!intrinseco && !firme.has(e.nome))
      errore(`chiamata a funzione sconosciuta ${e.nome}`);
    const arita = intrinseco ? ARITA_INTRINSECI[e.nome]
      : firme.get(e.nome).parametri.length;
    if (e.argomenti.length !== arita) errore(`arità sbagliata per ${e.nome}`);
    const tipiArg = e.argomenti.map((a) => visitaExpr(a, pericoloso, locali));
    if (!intrinseco) {
      const firma = firme.get(e.nome);
      firma.parametri.forEach((p, i) => {
        if (tipiArg[i] !== p.tipo)
          errore(`chiamata ${e.nome} argomento ${i + 1}: tipo ${tipiArg[i]} != ${p.tipo}`);
      });
      if (e.tipo !== firma.restituisce)
        errore(`chiamata ${e.nome} restituisce ${firma.restituisce}, non ${e.tipo}`);
      return e.tipo;
    }
    const attesi = { leggi_porta_u8: ['u16'], scrivi_porta_u8: ['u16', 'u8'],
      leggi_porta_u16: ['u16'], scrivi_porta_u16: ['u16', 'u16'],
      leggi_porta_u32: ['u16'], scrivi_porta_u32: ['u16', 'u32'],
      carica_idt: [], abilita_interrupt: [], disabilita_interrupt: [],
      rimappa_pic: [], smaschera_irq: ['u8'], maschera_irq: ['u8'],
      info_multiboot: [], magic_multiboot: [], inizio_heap: [],
      fine_heap: [], cambia_contesto: ['puntatore[usize]', 'usize'],
      leggi_flag_interrupt: [], in_handler: [], trampolino_fine: [],
      frame_interrotto: [], campo_frame: ['u64'], cambia_stack_interrotto: ['usize'],
      leggi_cr0: [], leggi_cr2: [], leggi_cr3: [], leggi_cr4: [],
      scrivi_cr3: ['u64'], invalida_tlb: ['usize'], abilita_nx: [],
      cpuid_eax: ['u32'], cpuid_edx: ['u32'], cpuid_ecx: ['u32'], inizio_testo: [],
      fine_testo: [], inizio_dati: [], fine_dati: [], guardia_stack: [],
      chiama_indirizzo: ['usize'], imposta_rsp0: ['u64'],
      leggi_rsp0: [], syscall_utente: ['u64', 'u64', 'u64', 'u64'],
      memoria_utente: [], scrivi_byte_utente: ['u64', 'u8'],
      leggi_byte_utente: ['u64'] }[e.nome];
    const ritorno = { leggi_porta_u8: 'u8', leggi_porta_u16: 'u16',
      leggi_porta_u32: 'u32',
      info_multiboot: 'puntatore[u8]', magic_multiboot: 'u32',
      inizio_heap: 'usize', fine_heap: 'usize',
      leggi_flag_interrupt: 'booleano', in_handler: 'booleano',
      trampolino_fine: 'usize', frame_interrotto: 'usize', campo_frame: 'u64',
      cambia_stack_interrotto: 'booleano', scrivi_volatile: 'niente',
      leggi_cr0: 'u64', leggi_cr2: 'u64', leggi_cr3: 'u64', leggi_cr4: 'u64',
      abilita_nx: 'booleano', cpuid_eax: 'u32', cpuid_edx: 'u32', cpuid_ecx: 'u32',
      inizio_testo: 'usize', fine_testo: 'usize', inizio_dati: 'usize',
      fine_dati: 'usize', guardia_stack: 'usize',
      leggi_rsp0: 'u64', syscall_utente: 'u64',
      memoria_utente: 'usize', scrivi_byte_utente: 'booleano',
      leggi_byte_utente: 'u64' }[e.nome] || 'niente';
    if (e.nome === 'leggi_volatile' || e.nome === 'scrivi_volatile') {
      const p = tipiArg[0];
      if (!ePuntatore(p) || !(eBasso(dentroPuntatore(p)) || ePuntatore(dentroPuntatore(p))))
        errore(`${e.nome} vuole puntatore[T] con T fisso/puntatore, non ${p}`);
      if (e.nome === 'leggi_volatile' && e.tipo !== dentroPuntatore(p))
        errore(`leggi_volatile restituisce ${dentroPuntatore(p)}, non ${e.tipo}`);
      if (e.nome === 'scrivi_volatile' &&
          (e.tipo !== 'niente' || tipiArg[1] !== dentroPuntatore(p)))
        errore(`scrivi_volatile valore ${tipiArg[1]} != ${dentroPuntatore(p)}`);
    } else {
      if (e.tipo !== ritorno)
        errore(`${e.nome} restituisce ${ritorno}, non ${e.tipo}`);
      if (attesi) attesi.forEach((t, i) => {
        if (tipiArg[i] !== t)
          errore(`${e.nome} argomento ${i + 1}: tipo ${tipiArg[i]} != ${t}`);
      });
    }
    return e.tipo;
  };
  const visitaBlocco = (corpo, pericoloso, locali, f, cicli) => {
    if (!Array.isArray(corpo)) errore('corpo non è una lista');
    for (const i of corpo) {
      if (!i || typeof i !== 'object') errore('istruzione malformata');
      if (i.op === 'pericoloso') visitaBlocco(i.corpo, true, locali, f, cicli);
      else if (i.op === 'se') {
        if (!Array.isArray(i.rami) || !i.rami.length) errore('se senza rami');
        i.rami.forEach((r) => {
          if (!r || typeof r !== 'object') errore('ramo se malformato');
          if (visitaExpr(r.condizione, pericoloso, locali) !== 'booleano')
            errore('condizione se non booleana');
          visitaBlocco(r.corpo, pericoloso, locali, f, cicli);
        });
        if (i.altrimenti) visitaBlocco(i.altrimenti, pericoloso, locali, f, cicli);
      } else if (i.op === 'mentre') {
        if (visitaExpr(i.condizione, pericoloso, locali) !== 'booleano')
          errore('condizione mentre non booleana');
        visitaBlocco(i.corpo, pericoloso, locali, f, cicli + 1);
      } else if (i.op === 'assegna') {
        if (!nomeOk(i.nome) || !tipoOk(i.tipo) || i.tipo === 'niente')
          errore(`assegna malformata ${i.nome}`);
        if (i.globale !== undefined && typeof i.globale !== 'boolean')
          errore(`assegna ${i.nome}: globale non booleano`);
        if (i.globale && globali.get(i.nome) !== i.tipo)
          errore(`assegna globale ${i.nome}: non è una globale di tipo ${i.tipo}`);
        if (!i.globale && locali.has(i.nome) && locali.get(i.nome) !== i.tipo)
          errore(`assegna ${i.nome}: locale già dichiarata ${locali.get(i.nome)}, riassegnata come ${i.tipo}`);
        const tipoExpr = visitaExpr(i.expr, pericoloso, locali);
        const numeroOk = tipoExpr === 'numero' && i.expr.op === 'letterale' &&
          eBasso(i.tipo) && inRange(i.tipo, i.expr.valore);
        if (tipoExpr !== i.tipo && !numeroOk)
          errore(`assegna ${i.nome}: tipo ${tipoExpr} != ${i.tipo}`);
        if (!i.globale) locali.set(i.nome, i.tipo);
      } else if (i.op === 'scrivi_puntatore') {
        if (!pericoloso) errore('scrittura via puntatore fuori da pericoloso');
        if (!OP_ASSEGNA.includes(i.operatore))
          errore(`operatore scrivi_puntatore sconosciuto ${i.operatore}`);
        const tipoPtr = visitaExpr(i.puntatore, pericoloso, locali);
        const tipoValore = visitaExpr(i.expr, pericoloso, locali);
        if (!ePuntatore(tipoPtr))
          errore(`scrivi_puntatore su non-puntatore ${tipoPtr}`);
        const dentro = dentroPuntatore(tipoPtr);
        if (!(eBasso(dentro) || ePuntatore(dentro)))
          errore(`scrivi_puntatore su puntatore[${dentro}] non ammesso`);
        const shift = i.operatore === '<<=' || i.operatore === '>>=';
        const ptrArit = ePuntatore(dentro) &&
          (i.operatore === '+=' || i.operatore === '-=');
        const numeroOk = tipoValore === 'numero' && i.expr.op === 'letterale' &&
          eBasso(dentro) && inRange(dentro, i.expr.valore);
        if (shift ? !eBasso(tipoValore)
            : ptrArit ? tipoValore !== 'isize'
            : tipoValore !== dentro && !numeroOk)
          errore(`scrivi_puntatore ${i.operatore}: valore ${tipoValore} incoerente con ${dentro}`);
      } else if (i.op === 'restituisci') {
        if ((f.restituisce === 'niente') !== !i.expr)
          errore(`restituisci incoerente in ${f.nome}`);
        if (i.expr && visitaExpr(i.expr, pericoloso, locali) !== f.restituisce)
          errore(`restituisci in ${f.nome}: tipo ${i.expr.tipo} != ${f.restituisce}`);
      } else if (i.op === 'espressione') visitaExpr(i.expr, pericoloso, locali);
      else if (i.op === 'salta' || i.op === 'fermati') {
        if (!cicli) errore(`${i.op} fuori da un ciclo in ${f.nome}`);
      } else errore(`istruzione sconosciuta ${i.op}`);
    }
  };
  for (const [nome, tipi] of [['gestore_eccezione', ['u64', 'u64']],
      ['gestore_interrupt', ['u64']], ['task_fine', []]]) {
    const g = firme.get(nome);
    if (g && (g.parametri.map((x) => x.tipo).join() !== tipi.join() ||
        g.restituisce !== 'niente'))
      errore(`firma ${nome} deve essere (${tipi.join(', ')}) -> niente`);
  }
  for (const f of ir.funzioni) {
    const locali = new Map();
    if (new Set(f.parametri.map((p) => p && p.nome)).size !== f.parametri.length)
      errore(`parametri duplicati in ${f.nome}`);
    f.parametri.forEach((p) => {
      if (!p || !nomeOk(p.nome) || !tipoOk(p.tipo) || p.tipo === 'niente')
        errore(`parametro malformato ${p && p.nome}`);
      locali.set(p.nome, p.tipo);
    });
    visitaBlocco(f.corpo, false, locali, f, 0);
  }
  return ir;
}

// Confine IR a mano ostile (M12): annidamento patologico = rifiuto
// ErroreDante, mai RangeError/stack JS verso l'utente.
function verificaIRSystems(ir) {
  try { return verificaIRSystemsInterna(ir); }
  catch (e) {
    if (e instanceof RangeError)
      throw new ErroreDante('IR systems non valida: annidamento troppo profondo');
    throw e;
  }
}

const TIPO_C = {
  u8: 'uint8_t', u16: 'uint16_t', u32: 'uint32_t', u64: 'uint64_t',
  i8: 'int8_t', i16: 'int16_t', i32: 'int32_t', i64: 'int64_t',
  usize: 'uintptr_t', isize: 'intptr_t', booleano: '_Bool', niente: 'void',
};
function tipoC(tipo) {
  if (ePuntatore(tipo)) return `${tipoC(dentroPuntatore(tipo))}*`;
  return TIPO_C[tipo];
}
const senzaSegnoC = (tipo) => tipoC('u' + TIPI_BASSI[tipo].bit) === 'uintptr_t'
  ? 'uintptr_t' : `uint${TIPI_BASSI[tipo].bit}_t`;

// Codifica iniettiva nomi Dante -> C (come backend hosted): "_" -> "__",
// altro non [A-Za-z0-9] -> "_u<hex>_". Nomi modulo "ramfs.voce" e
// accentati restano simboli distinti e validi.
function nomeC(prefisso, nome) {
  let out = prefisso;
  for (const ch of nome) {
    if (/[A-Za-z0-9]/.test(ch)) out += ch;
    else if (ch === '_') out += '__';
    else out += `_u${ch.codePointAt(0).toString(16)}_`;
  }
  return out;
}

function generaCFreestanding(ir) {
  verificaIRSystems(ir);
  let locali = new Set();
  const nomeVar = (n) => nomeC(locali.has(n) ? 'dv_' : 'dg_', n);
  const exprC = (e) => {
    switch (e.op) {
      case 'letterale':
        return typeof e.valore === 'boolean' ? (e.valore ? '1' : '0')
          : e.tipo === 'numero' ? `${e.valore}` : `(${tipoC(e.tipo)})${e.valore}`;
      case 'nome': return nomeVar(e.nome);
      case 'dimensione': return `(uintptr_t)${e.valore}`;
      case 'indirizzo_funzione': return `(uintptr_t)${nomeC('df_', e.nome)}`;
      case 'conversione': return `(${tipoC(e.tipo)})(${exprC(e.expr)})`;
      case 'conversione_puntatore': return `(${tipoC(e.tipo)})(uintptr_t)(${exprC(e.expr)})`;
      case 'unaria': {
        if (e.operatore === '*') return `(*(${exprC(e.expr)}))`;
        if (e.operatore === '~') return `(${tipoC(e.tipo)})(~(${exprC(e.expr)}))`;
        if (e.operatore === 'non') return `(!(${exprC(e.expr)}))`;
        // F8: negazione via unsigned, INT64_MIN wrap definito, mai UB
        return `(${tipoC(e.tipo)})(-(${senzaSegnoC(e.tipo)})(${exprC(e.expr)}))`;
      }
      case 'binaria': {
        const a = exprC(e.sx), b = exprC(e.dx), op = e.operatore;
        if (op === 'e') return `((${a}) && (${b}))`;
        if (op === 'o') return `((${a}) || (${b}))`;
        if (ePuntatore(e.sx.tipo) && (op === '+' || op === '-'))
          return `((${a}) ${op} (${b}))`;
        if (ePuntatore(e.sx.tipo) && op === '-')
          return `(intptr_t)((${a}) - (${b}))`;
        if (['==', '!=', '>', '<', '>=', '<='].includes(op))
          return `((${a}) ${op} (${b}))`;
        if (op === '/' || op === '%')
          // helper: valutazione singola, trap zero, INT_MIN/-1 = wrap
          return `dante_${op === '/' ? 'div' : 'mod'}_${e.tipo}(${a}, ${b})`;
        if (op === '<<' || op === '>>') {
          // conteggio mascherato modulo larghezza (semantica dichiarata);
          // >> con segno aritmetico, senza segno logico
          const bit = TIPI_BASSI[e.tipo].bit;
          const conteggio = `((${b}) & ${bit - 1})`;
          if (TIPI_BASSI[e.tipo].segno && op === '>>')
            return `(${tipoC(e.tipo)})((${tipoC(e.tipo)})(${a}) >> ${conteggio})`;
          return `(${tipoC(e.tipo)})((${senzaSegnoC(e.tipo)})(${a}) ${op} ${conteggio})`;
        }
        if (eBasso(e.tipo) && TIPI_BASSI[e.tipo].segno)
          return `(${tipoC(e.tipo)})((${senzaSegnoC(e.tipo)})(${a}) ${op} (${senzaSegnoC(e.tipo)})(${b}))`;
        return `(${tipoC(e.tipo)})((${a}) ${op} (${b}))`;
      }
      case 'chiamata': {
        const args = e.argomenti.map(exprC);
        if (e.nome === 'leggi_porta_u8') return `dante_leggi_porta_u8(${args[0]})`;
        if (e.nome === 'scrivi_porta_u8') return `dante_scrivi_porta_u8(${args[0]}, ${args[1]})`;
        if (e.nome === 'leggi_porta_u16') return `dante_leggi_porta_u16(${args[0]})`;
        if (e.nome === 'scrivi_porta_u16') return `dante_scrivi_porta_u16(${args[0]}, ${args[1]})`;
        if (e.nome === 'leggi_porta_u32') return `dante_leggi_porta_u32(${args[0]})`;
        if (e.nome === 'scrivi_porta_u32') return `dante_scrivi_porta_u32(${args[0]}, ${args[1]})`;
        if (e.nome === 'carica_idt') return 'dante_carica_idt()';
        if (e.nome === 'abilita_interrupt') return 'dante_abilita_interrupt()';
        if (e.nome === 'disabilita_interrupt') return 'dante_disabilita_interrupt()';
        if (e.nome === 'rimappa_pic') return 'dante_rimappa_pic()';
        if (e.nome === 'smaschera_irq') return `dante_smaschera_irq(${args[0]})`;
        if (e.nome === 'maschera_irq') return `dante_maschera_irq(${args[0]})`;
        if (e.nome === 'info_multiboot') return '(uint8_t*)(uintptr_t)dante_mb_info';
        if (e.nome === 'magic_multiboot') return 'dante_mb_magic';
        if (e.nome === 'inizio_heap') return '(uintptr_t)__heap_start';
        if (e.nome === 'fine_heap') return '(uintptr_t)__heap_end';
        if (e.nome === 'cambia_contesto')
          return `dante_cambia_contesto(${args[0]}, ${args[1]})`;
        if (e.nome === 'leggi_flag_interrupt') return 'dante_leggi_flag_interrupt()';
        if (e.nome === 'in_handler') return '(dante_in_handler > 0)';
        if (e.nome === 'trampolino_fine') return '(uintptr_t)dante_trampolino_fine';
        if (e.nome === 'frame_interrotto') return 'dante_frame_irq';
        if (e.nome === 'campo_frame') return `dante_campo_frame(${args[0]})`;
        if (e.nome === 'cambia_stack_interrotto')
          return `dante_cambia_stack_interrotto(${args[0]})`;
        if (['leggi_cr0', 'leggi_cr2', 'leggi_cr3', 'leggi_cr4'].includes(e.nome))
          return `dante_${e.nome}()`;
        if (e.nome === 'scrivi_cr3') return `dante_scrivi_cr3(${args[0]})`;
        if (e.nome === 'invalida_tlb') return `dante_invalida_tlb(${args[0]})`;
        if (e.nome === 'abilita_nx') return 'dante_abilita_nx()';
        if (e.nome === 'cpuid_eax') return `dante_cpuid_eax(${args[0]})`;
        if (e.nome === 'cpuid_edx') return `dante_cpuid_edx(${args[0]})`;
        if (e.nome === 'cpuid_ecx') return `dante_cpuid_ecx(${args[0]})`;
        if (e.nome === 'inizio_testo') return '(uintptr_t)__inizio_testo';
        if (e.nome === 'fine_testo') return '(uintptr_t)__fine_testo';
        if (e.nome === 'inizio_dati') return '(uintptr_t)__inizio_dati';
        if (e.nome === 'fine_dati') return '(uintptr_t)__fine_dati';
        if (e.nome === 'guardia_stack') return '(uintptr_t)dante_stack_guard';
        if (e.nome === 'chiama_indirizzo') return `dante_chiama_indirizzo(${args[0]})`;
        if (e.nome === 'imposta_rsp0') return `dante_imposta_rsp0(${args[0]})`;
        if (e.nome === 'leggi_rsp0') return 'dante_leggi_rsp0()';
        if (e.nome === 'syscall_utente')
          return `dante_syscall_utente(${args.join(', ')})`;
        if (e.nome === 'memoria_utente') return '(uintptr_t)0x40002000';
        if (e.nome === 'scrivi_byte_utente')
          return `dante_scrivi_byte_utente(${args[0]}, ${args[1]})`;
        if (e.nome === 'leggi_byte_utente')
          return `dante_leggi_byte_utente(${args[0]})`;
        if (e.nome === 'leggi_volatile')
          return `(*(volatile ${tipoC(e.tipo)}*)(${args[0]}))`;
        if (e.nome === 'scrivi_volatile')
          return `(*(volatile ${tipoC(e.argomenti[1].tipo)}*)(${args[0]}) = (${args[1]}))`;
        return `${nomeC('df_', e.nome)}(${args.join(', ')})`;
      }
      default: throw new ErroreDante(`backend freestanding: op IR sconosciuta ${e.op}`);
    }
  };
  const bloccoC = (corpo, livello) => {
    const pad = '    '.repeat(livello);
    const righe = [];
    for (const i of corpo) {
      if (i.op === 'pericoloso') righe.push(`${pad}{`, ...bloccoC(i.corpo, livello + 1), `${pad}}`);
      else if (i.op === 'assegna')
        righe.push(`${pad}${nomeVar(i.nome)} = ${exprC(i.expr)};`);
      else if (i.op === 'scrivi_puntatore') {
        if (i.operatore === '=')
          righe.push(`${pad}*(${exprC(i.puntatore)}) = ${exprC(i.expr)};`);
        else {
          // puntatore valutato una volta sola (statement expression GNU);
          // F6: temporaneo con nome impossibile per l'utente (NUL),
          // mai collide con una variabile __p del programma
          const tipoPtr = tipoC(i.puntatore.tipo);
          const nomeP = nomeC('dv_', '\0p');
          locali.add('\0p');
          const valoreP = exprC({ op: 'binaria', operatore: i.operatore.slice(0, -1),
            tipo: dentroPuntatore(i.puntatore.tipo),
            sx: { op: 'unaria', operatore: '*', tipo: dentroPuntatore(i.puntatore.tipo),
              expr: { op: 'nome', nome: '\0p', tipo: i.puntatore.tipo } },
            dx: i.expr });
          locali.delete('\0p');
          righe.push(`${pad}({ ${tipoPtr} ${nomeP} = (${exprC(i.puntatore)}); *${nomeP} = ${valoreP}; });`);
        }
      } else if (i.op === 'se') {
        i.rami.forEach((r, idx) => {
          righe.push(`${pad}${idx ? '} else ' : ''}if (${exprC(r.condizione)}) {`,
            ...bloccoC(r.corpo, livello + 1));
        });
        if (i.altrimenti)
          righe.push(`${pad}} else {`, ...bloccoC(i.altrimenti, livello + 1));
        righe.push(`${pad}}`);
      } else if (i.op === 'mentre')
        righe.push(`${pad}while (${exprC(i.condizione)}) {`,
          ...bloccoC(i.corpo, livello + 1), `${pad}}`);
      else if (i.op === 'restituisci')
        righe.push(`${pad}return${i.expr ? ' ' + exprC(i.expr) : ''};`);
      else if (i.op === 'espressione') righe.push(`${pad}(void)(${exprC(i.expr)});`);
      else if (i.op === 'salta') righe.push(`${pad}continue;`);
      else if (i.op === 'fermati') righe.push(`${pad}break;`);
      else throw new ErroreDante(`backend freestanding: istruzione IR sconosciuta ${i.op}`);
    }
    return righe;
  };
  const parti = [
    '/* Generato dal compilatore Dante — profilo freestanding x86_64-none.',
    '   Niente libc, niente runtime standard, niente refcount. */',
    '#include <stdint.h>',
    '#include <stddef.h>',
    'static inline uint8_t dante_leggi_porta_u8(uint16_t porta) {',
    '    uint8_t valore;',
    '    __asm__ volatile ("inb %1, %0" : "=a"(valore) : "Nd"(porta));',
    '    return valore;',
    '}',
    'static inline void dante_scrivi_porta_u8(uint16_t porta, uint8_t valore) {',
    '    __asm__ volatile ("outb %0, %1" : : "a"(valore), "Nd"(porta));',
    '}',
    'static inline uint16_t dante_leggi_porta_u16(uint16_t porta) {',
    '    uint16_t valore;',
    '    __asm__ volatile ("inw %1, %0" : "=a"(valore) : "Nd"(porta));',
    '    return valore;',
    '}',
    'static inline void dante_scrivi_porta_u16(uint16_t porta, uint16_t valore) {',
    '    __asm__ volatile ("outw %0, %1" : : "a"(valore), "Nd"(porta));',
    '}',
    'static inline uint32_t dante_leggi_porta_u32(uint16_t porta) {',
    '    uint32_t valore;',
    '    __asm__ volatile ("inl %1, %0" : "=a"(valore) : "Nd"(porta));',
    '    return valore;',
    '}',
    'static inline void dante_scrivi_porta_u32(uint16_t porta, uint32_t valore) {',
    '    __asm__ volatile ("outl %0, %1" : : "a"(valore), "Nd"(porta));',
    '}',
    'static int dante_idt_caricata;',
    'static int dante_pic_rimappato;',
    'static inline void dante_carica_idt(void);',
    'static inline void dante_abilita_interrupt(void) {',
    '    /* sti senza IDT valida = triple fault: carica prima, dichiarato. */',
    '    if (!dante_idt_caricata) dante_carica_idt();',
    '    __asm__ volatile ("sti" ::: "memory");',
    '}',
    'static inline void dante_disabilita_interrupt(void) { __asm__ volatile ("cli" ::: "memory"); }',
    '/* IDT (M11): stub assembly in BOOT_ASM, handler in Dante. */',
    'extern uint64_t dante_stub_tabella[256];',
    'extern uint32_t dante_mb_magic;',
    'extern uint32_t dante_mb_info;',
    'extern char __heap_start[];',
    'extern char __heap_end[];',
    'extern char __inizio_testo[]; extern char __fine_testo[];',
    'extern char __inizio_dati[]; extern char __fine_dati[];',
    'extern char dante_stack_guard[];',
    'extern char dante_gdt64[];',
    'extern char dante_tss[];',
    'extern char dante_ist1_top[];',
    'static int dante_tss_caricato;',
    '/* M12: switch cooperativo, assembly in BOOT_ASM (registri callee-saved + rflags). */',
    'extern void dante_cambia_contesto(uintptr_t* salva_rsp, uintptr_t nuovo_rsp);',
    'extern void dante_trampolino_fine(void);',
    'volatile int dante_in_handler;',
    '/* M7 preemption: frame IRQ corrente (0 fuori da IRQ di primo',
    '   livello: task, eccezione o handler annidato) e rsp richiesto',
    '   per lo switch dello stub dopo EOI. Solo il dispatcher li tocca. */',
    'volatile uintptr_t dante_frame_irq;',
    '/* M11: frame handler corrente per campo_frame (anche eccezione',
    '   kernel, dove frame_interrotto resta 0 e switch vietato). */',
    'volatile uintptr_t dante_frame_corrente;',
    'static inline uint64_t dante_campo_frame(uint64_t i) {',
    '    if (!dante_frame_corrente || i > 21) return 0;',
    '    return ((uint64_t*)dante_frame_corrente)[i];',
    '}',
    'volatile uintptr_t dante_nuovo_rsp;',
    'static inline _Bool dante_cambia_stack_interrotto(uintptr_t nuovo) {',
    '    /* Switch solo con frame valido di primo livello: IRQ 32-47,',
    '       syscall 128, eccezione ring3. Mai da task, eccezione kernel',
    '       o handler annidato. Rifiuto = falso. */',
    '    if (dante_in_handler != 1 || !dante_frame_irq || !nuovo || (nuovo & 7))',
    '        return 0;',
    '    dante_nuovo_rsp = nuovo;',
    '    return 1;',
    '}',
    'static inline _Bool dante_leggi_flag_interrupt(void) {',
    '    uint64_t flag;',
    '    __asm__ volatile ("pushfq; pop %0" : "=r"(flag) :: "memory");',
    '    return (flag & 0x200) != 0;',
    '}',
    '/* M4/M5: registri controllo, CPUID, NX, TLB (solo pericoloso). */',
    'static inline uint64_t dante_leggi_cr0(void) { uint64_t v; __asm__ volatile ("mov %%cr0, %0" : "=r"(v)); return v; }',
    'static inline uint64_t dante_leggi_cr2(void) { uint64_t v; __asm__ volatile ("mov %%cr2, %0" : "=r"(v)); return v; }',
    'static inline uint64_t dante_leggi_cr3(void) { uint64_t v; __asm__ volatile ("mov %%cr3, %0" : "=r"(v)); return v; }',
    'static inline uint64_t dante_leggi_cr4(void) { uint64_t v; __asm__ volatile ("mov %%cr4, %0" : "=r"(v)); return v; }',
    'static inline void dante_scrivi_cr3(uint64_t v) { __asm__ volatile ("mov %0, %%cr3" : : "r"(v) : "memory"); }',
    'static inline void dante_invalida_tlb(uintptr_t a) { __asm__ volatile ("invlpg (%0)" : : "r"(a) : "memory"); }',
    'static inline uint32_t dante_cpuid_eax(uint32_t foglia) { uint32_t a,b,c,d; __asm__ volatile ("cpuid" : "=a"(a),"=b"(b),"=c"(c),"=d"(d) : "a"(foglia)); return a; }',
    'static inline uint32_t dante_cpuid_edx(uint32_t foglia) { uint32_t a,b,c,d; __asm__ volatile ("cpuid" : "=a"(a),"=b"(b),"=c"(c),"=d"(d) : "a"(foglia)); return d; }',
    'static inline uint32_t dante_cpuid_ecx(uint32_t foglia) { uint32_t a,b,c,d; __asm__ volatile ("cpuid" : "=a"(a),"=b"(b),"=c"(c),"=d"(d) : "a"(foglia)); return c; }',
    'static inline _Bool dante_abilita_nx(void) {',
    '    /* NX solo se CPUID 0x80000001 EDX.20; altrimenti falso dichiarato,',
    '       mai bit NX riservato nelle PTE. */',
    '    if (dante_cpuid_eax(0x80000000u) < 0x80000001u) return 0;',
    '    if (!(dante_cpuid_edx(0x80000001u) & (1u << 20))) return 0;',
    '    uint32_t basso, alto;',
    '    __asm__ volatile ("rdmsr" : "=a"(basso), "=d"(alto) : "c"(0xC0000080u));',
    '    basso |= (1u << 11); /* EFER.NXE */',
    '    __asm__ volatile ("wrmsr" : : "a"(basso), "d"(alto), "c"(0xC0000080u));',
    '    return 1;',
    '}',
    'static inline void dante_chiama_indirizzo(uintptr_t a) {',
    '    ((void (*)(void))(uintptr_t)a)();',
    '}',
    '/* M8 ring3: TSS.rsp0 = stack kernel del task/processo corrente,',
    '   aggiornato dallo scheduler a ogni switch. Solo pericoloso. */',
    'static inline void dante_imposta_rsp0(uint64_t v) {',
    '    *(volatile uint64_t*)(dante_tss + 4) = v;',
    '}',
    'static inline uint64_t dante_leggi_rsp0(void) {',
    '    return *(volatile uint64_t*)(dante_tss + 4);',
    '}',
    '/* M8 ABI utente (docs/UTENTE.md): int 0x80, rax=numero,',
    '   rdi/rsi/rdx argomenti, risultato in rax. Buffer utente a',
    '   0x40002000, 256 byte riservati nella pagina dati utente. */',
    'static inline uint64_t dante_syscall_utente(uint64_t n, uint64_t a,',
    '    uint64_t b, uint64_t c) {',
    '    uint64_t r;',
    '    __asm__ volatile ("int $0x80" : "=a"(r)',
    '        : "a"(n), "D"(a), "S"(b), "d"(c) : "rcx", "r11", "memory");',
    '    return r;',
    '}',
    'static inline _Bool dante_scrivi_byte_utente(uint64_t i, uint8_t v) {',
    '    if (i >= 256) return 0;',
    '    *(volatile uint8_t*)(uintptr_t)(0x40002000 + i) = v;',
    '    return 1;',
    '}',
    'static inline uint64_t dante_leggi_byte_utente(uint64_t i) {',
    '    if (i >= 256) return 256;',
    '    return *(volatile uint8_t*)(uintptr_t)(0x40002000 + i);',
    '}',
    '/* K01: panic seriale default. Mai cli;hlt muto: PANIC-<vettore>-<codice>',
    '   su COM1 (polling limitato), poi halt. Handler Dante se dichiarato. */',
    'static void dante_panic_byte(uint8_t v) {',
    '    int attesa = 100000;',
    '    while (attesa-- > 0 && !(dante_leggi_porta_u8(0x3FD) & 0x20)) { }',
    '    dante_scrivi_porta_u8(0x3F8, v);',
    '}',
    'static void dante_panic_testo(const char* s) { while (*s) dante_panic_byte((uint8_t)*s++); }',
    'static void dante_panic_numero(uint64_t n) {',
    '    char cifre[20]; int i = 0;',
    '    if (!n) { dante_panic_byte(48); return; }',
    '    while (n) { cifre[i++] = (char)(48 + n % 10); n /= 10; }',
    '    while (i) dante_panic_byte((uint8_t)cifre[--i]);',
    '}',
    'static void dante_panic_esadecimale(uint64_t n) {',
    '    for (int i = 60; i >= 0; i -= 4) {',
    '        uint8_t c = (uint8_t)((n >> i) & 15);',
    '        dante_panic_byte((uint8_t)(c < 10 ? 48 + c : 87 + c));',
    '    }',
    '}',
    '/* M4 panic informato: frame stub = r15..rax, vettore, codice,',
    '   rip, cs, rflags, rsp, ss. CR2 letto dal registro, mai indovinato. */',
    'static void dante_panic(uint64_t vettore, uint64_t codice, uint64_t* frame) {',
    '    __asm__ volatile ("cli" ::: "memory");',
    '    dante_panic_testo("PANIC-"); dante_panic_numero(vettore);',
    '    dante_panic_byte(45); dante_panic_numero(codice); dante_panic_byte(10);',
    '    dante_panic_testo("CR2="); dante_panic_esadecimale(dante_leggi_cr2());',
    '    dante_panic_testo(" RIP="); dante_panic_esadecimale(frame[17]);',
    '    dante_panic_testo(" RSP="); dante_panic_esadecimale(frame[20]);',
    '    dante_panic_testo(" RFLAGS="); dante_panic_esadecimale(frame[19]);',
    '    dante_panic_byte(10);',
    '    /* M11: tutti i GPR + CS/SS, tabella compatta (utente 2 pagine) */',
    '    static const char nomi[] = "RAX RBX RCX RDX RSI RDI RBP R8 R9 R10 R11 R12 R13 R14 R15 CS SS";',
    '    static const uint8_t indici[] = {14,13,12,11,10,9,8,7,6,5,4,3,2,1,0,18,21};',
    '    const char* n = nomi;',
    '    for (int i = 0; i < 17; i++) {',
    '        if (i && i != 7) dante_panic_byte(32);',
    '        while (*n && *n != 32) dante_panic_byte((uint8_t)*n++);',
    '        if (*n) n++;',
    '        dante_panic_byte(61);',
    '        dante_panic_esadecimale(frame[indici[i]]);',
    '        if (i == 6) dante_panic_byte(10);',
    '    }',
    '    dante_panic_byte(10);',
    '    for (;;) __asm__ volatile ("cli; hlt");',
    '}',
    'static void dante_panic_msg(const char* m) {',
    '    __asm__ volatile ("cli" ::: "memory");',
    '    dante_panic_testo("PANIC-"); dante_panic_testo(m); dante_panic_byte(10);',
    '    for (;;) __asm__ volatile ("cli; hlt");',
    '}',
    'struct dante_voce_idt { uint16_t offset_basso; uint16_t selettore;',
    '    uint8_t ist; uint8_t tipo; uint16_t offset_medio;',
    '    uint32_t offset_alto; uint32_t riservato; } __attribute__((packed));',
    'static struct dante_voce_idt dante_idt[256] __attribute__((aligned(16)));',
    'static struct { uint16_t limite; uint64_t base; } __attribute__((packed)) dante_idt_ptr;',
    'static inline void dante_carica_idt(void) {',
    '    uint64_t flag;',
    '    __asm__ volatile ("pushfq; pop %0; cli" : "=r"(flag) :: "memory");',
    '    for (int i = 0; i < 256; i++) {',
    '        uint64_t stub = dante_stub_tabella[i];',
    '        dante_idt[i].offset_basso = (uint16_t)stub;',
    '        dante_idt[i].selettore = 0x08;',
    '        dante_idt[i].ist = (i == 8) ? 1 : 0; /* K01: #DF su IST1 */',
    '        /* M8: vettore 128 gate syscall DPL3, interrupt gate */',
    '        dante_idt[i].tipo = (i == 128) ? 0xEE : 0x8E;',
    '        dante_idt[i].offset_medio = (uint16_t)(stub >> 16);',
    '        dante_idt[i].offset_alto = (uint32_t)(stub >> 32);',
    '        dante_idt[i].riservato = 0;',
    '    }',
    '    dante_idt_ptr.limite = (uint16_t)(sizeof(dante_idt) - 1);',
    '    dante_idt_ptr.base = (uint64_t)(uintptr_t)dante_idt;',
    '    /* PIC mascherato prima di lidt: IRQ0-7 cadrebbero sui vettori',
    '       eccezione 8-15. Rimappatura/smascheramento in M11b. */',
    '    if (!dante_pic_rimappato) {',
    '        dante_scrivi_porta_u8(0x21, 0xFF);',
    '        dante_scrivi_porta_u8(0xA1, 0xFF);',
    '    }',
    '    __asm__ volatile ("lidt %0" : : "m"(dante_idt_ptr) : "memory");',
    '    /* K01 IST/TSS: descrittore TSS (selettore 0x18) + IST1 = stack',
    '       dedicato double fault, cosi #DF non diventa triple fault. */',
    '    if (!dante_tss_caricato) {',
    '        uint64_t base = (uint64_t)(uintptr_t)dante_tss;',
    '        uint8_t* d = (uint8_t*)dante_gdt64 + 24;',
    '        d[0] = 103; d[1] = 0;',
    '        d[2] = (uint8_t)base; d[3] = (uint8_t)(base >> 8);',
    '        d[4] = (uint8_t)(base >> 16); d[5] = 0x89; d[6] = 0;',
    '        d[7] = (uint8_t)(base >> 24);',
    '        *(uint32_t*)(d + 8) = (uint32_t)(base >> 32);',
    '        *(uint32_t*)(d + 12) = 0;',
    '        *(uint64_t*)(dante_tss + 36) = (uint64_t)(uintptr_t)dante_ist1_top;',
    '        __asm__ volatile ("ltr %0" : : "r"((uint16_t)0x18) : "memory");',
    '        dante_tss_caricato = 1;',
    '    }',
    '    dante_idt_caricata = 1;',
    '    __asm__ volatile ("push %0; popfq" : : "r"(flag) : "memory", "cc");',
    '}',
    '/* PIC 8259 (M11b): rimappatura IRQ0-15 -> vettori 32-47. */',
    'static inline void dante_attesa_io(void) { dante_scrivi_porta_u8(0x80, 0); }',
    'static inline void dante_rimappa_pic(void) {',
    '    uint64_t flag;',
    '    __asm__ volatile ("pushfq; pop %0; cli" : "=r"(flag) :: "memory");',
    '    uint8_t maschera_m = dante_leggi_porta_u8(0x21);',
    '    uint8_t maschera_s = dante_leggi_porta_u8(0xA1);',
    '    dante_scrivi_porta_u8(0x20, 0x11); dante_attesa_io();',
    '    dante_scrivi_porta_u8(0xA0, 0x11); dante_attesa_io();',
    '    dante_scrivi_porta_u8(0x21, 0x20); dante_attesa_io();',
    '    dante_scrivi_porta_u8(0xA1, 0x28); dante_attesa_io();',
    '    dante_scrivi_porta_u8(0x21, 0x04); dante_attesa_io();',
    '    dante_scrivi_porta_u8(0xA1, 0x02); dante_attesa_io();',
    '    dante_scrivi_porta_u8(0x21, 0x01); dante_attesa_io();',
    '    dante_scrivi_porta_u8(0xA1, 0x01); dante_attesa_io();',
    '    /* Maschere preservate se già rimappato, altrimenti tutto chiuso. */',
    '    dante_scrivi_porta_u8(0x21, dante_pic_rimappato ? maschera_m : 0xFF);',
    '    dante_scrivi_porta_u8(0xA1, dante_pic_rimappato ? maschera_s : 0xFF);',
    '    dante_pic_rimappato = 1;',
    '    __asm__ volatile ("push %0; popfq" : : "r"(flag) : "memory", "cc");',
    '}',
    'static inline void dante_smaschera_irq(uint8_t irq) {',
    '    if (irq >= 16) dante_panic_msg("IRQ");',
    '    if (!dante_pic_rimappato) dante_rimappa_pic();',
    '    if (irq < 8) dante_scrivi_porta_u8(0x21,',
    '        (uint8_t)(dante_leggi_porta_u8(0x21) & ~(1u << irq)));',
    '    else if (irq < 16) {',
    '        dante_scrivi_porta_u8(0x21,',
    '            (uint8_t)(dante_leggi_porta_u8(0x21) & ~(1u << 2)));',
    '        dante_scrivi_porta_u8(0xA1,',
    '            (uint8_t)(dante_leggi_porta_u8(0xA1) & ~(1u << (irq - 8))));',
    '    }',
    '}',
    'static inline void dante_maschera_irq(uint8_t irq) {',
    '    if (irq >= 16) dante_panic_msg("IRQ");',
    '    if (!dante_pic_rimappato) dante_rimappa_pic();',
    '    if (irq < 8) dante_scrivi_porta_u8(0x21,',
    '        (uint8_t)(dante_leggi_porta_u8(0x21) | (1u << irq)));',
    '    else if (irq < 16) dante_scrivi_porta_u8(0xA1,',
    '        (uint8_t)(dante_leggi_porta_u8(0xA1) | (1u << (irq - 8))));',
    '}',
    'static inline void dante_trap_se_zero(int64_t divisore) {',
    '    if (divisore == 0) dante_panic_msg("DIV0");',
    '}',
    ...['u8','u16','u32','u64','usize'].map((t) => {
      const c = tipoC(t);
      return `static inline ${c} dante_div_${t}(${c} a, ${c} b) { if (!b) dante_trap_se_zero(0); return (${c})(a / b); }\n` +
        `static inline ${c} dante_mod_${t}(${c} a, ${c} b) { if (!b) dante_trap_se_zero(0); return (${c})(a % b); }`;
    }),
    ...['i8','i16','i32','i64','isize'].map((t) => {
      const c = tipoC(t), bit = TIPI_BASSI[t].bit;
      const min = `(${c})(((${senzaSegnoC(t)})1) << ${bit - 1})`;
      return `static inline ${c} dante_div_${t}(${c} a, ${c} b) { if (!b) dante_trap_se_zero(0); if (a == ${min} && b == -1) return a; return (${c})(a / b); }\n` +
        `static inline ${c} dante_mod_${t}(${c} a, ${c} b) { if (!b) dante_trap_se_zero(0); if (a == ${min} && b == -1) return 0; return (${c})(a % b); }`;
    }),
    /* memcpy/memset possono essere emesse dal compilatore anche freestanding */
    'void* memcpy(void* dst, const void* src, size_t n) {',
    '    unsigned char* d = (unsigned char*)dst; const unsigned char* s = (const unsigned char*)src;',
    '    while (n--) *d++ = *s++; return dst;',
    '}',
    'void* memset(void* dst, int v, size_t n) {',
    '    unsigned char* d = (unsigned char*)dst; while (n--) *d++ = (unsigned char)v; return dst;',
    '}',
  ];
  for (const g of ir.globali)
    // volatile: stato condiviso con gli handler, mai hoistato dai loop.
    parti.push(`volatile ${tipoC(g.tipo)} ${nomeC('dg_', g.nome)} = (${tipoC(g.tipo)})${typeof g.valore === 'boolean' ? (g.valore ? 1 : 0) : g.valore};`);
  for (const f of ir.funzioni)
    parti.push(`${tipoC(f.restituisce)} ${nomeC('df_', f.nome)}(${f.parametri.map((p) => `${tipoC(p.tipo)} ${nomeC('dv_', p.nome)}`).join(', ') || 'void'});`);
  for (const f of ir.funzioni) {
    locali = new Set(f.parametri.map((p) => p.nome));
    const dichiarazioni = new Map();
    const raccogli = (corpo) => {
      for (const i of corpo || []) {
        if (i.op === 'assegna' && !i.globale && !locali.has(i.nome)) {
          locali.add(i.nome); dichiarazioni.set(i.nome, i.tipo);
        }
        if (i.corpo) raccogli(i.corpo);
        (i.rami || []).forEach((r) => raccogli(r.corpo));
        if (i.altrimenti) raccogli(i.altrimenti);
      }
    };
    raccogli(f.corpo);
    parti.push(
      `${tipoC(f.restituisce)} ${nomeC('df_', f.nome)}(${f.parametri.map((p) => `${tipoC(p.tipo)} ${nomeC('dv_', p.nome)}`).join(', ') || 'void'}) {`,
      ...[...dichiarazioni].map(([n, t]) => `    ${tipoC(t)} ${nomeC('dv_', n)} = (${tipoC(t)})0;`),
      ...bloccoC(f.corpo, 1), '}');
  }
  const haEccezioni = ir.funzioni.some((f) => f.nome === 'gestore_eccezione');
  const haInterrupt = ir.funzioni.some((f) => f.nome === 'gestore_interrupt');
  parti.push(
    'uint64_t dante_gestore(uint64_t vettore, uint64_t codice, uint64_t* frame) {',
    '    /* K07 IRQ spurio PIC: IRQ7 senza ISR = niente EOI/handler;',
    '       IRQ15 spurio = EOI solo master. */',
    '    if (vettore == 39) {',
    '        dante_scrivi_porta_u8(0x20, 0x0B);',
    '        if (!(dante_leggi_porta_u8(0x20) & 0x80)) return 0;',
    '    }',
    '    if (vettore == 47) {',
    '        dante_scrivi_porta_u8(0xA0, 0x0B);',
    '        if (!(dante_leggi_porta_u8(0xA0) & 0x80)) {',
    '            dante_scrivi_porta_u8(0x20, 0x20); return 0;',
    '        }',
    '    }',
    '    /* M7: frame valido solo IRQ rimappato di primo livello. In',
    '       handler annidato (sti vietato ma difeso) o eccezione resta 0:',
    '       cambia_stack_interrotto rifiuta, nessuno switch a meta. */',
    '    uintptr_t frame_prima = dante_frame_irq;',
    '    uintptr_t corrente_prima = dante_frame_corrente;',
    '    dante_frame_corrente = (uintptr_t)frame;',
    '    uintptr_t nuovo_prima = dante_nuovo_rsp;',
    '    /* M8: frame switchabile da IRQ primo livello, da syscall',
    '       128, o da eccezione ring3 (CS RPL3: terminazione processo).',
    '       Eccezione kernel: frame 0, switch rifiutato (sonda M7). */',
    '    dante_frame_irq = (!dante_in_handler && ((vettore >= 32 &&',
    '        vettore < 48) || vettore == 128 ||',
    '        (vettore < 32 && (frame[18] & 3) == 3)))',
    '        ? (uintptr_t)frame : 0;',
    '    dante_nuovo_rsp = 0;',
    '    dante_in_handler++;',
    haEccezioni
      ? '    if (vettore < 32) { df_gestore__eccezione(vettore, codice); dante_in_handler--; uintptr_t nuovo_ecc = dante_nuovo_rsp; dante_frame_irq = frame_prima; dante_frame_corrente = corrente_prima; dante_nuovo_rsp = nuovo_prima; return nuovo_ecc; }'
      : '    if (vettore < 32) dante_panic(vettore, codice, frame);',
    haInterrupt
      ? '    df_gestore__interrupt(vettore);'
      : '    if (vettore >= 48) dante_panic(vettore, codice, frame);',
    '    dante_in_handler--;',
    '    /* EOI PIC automatico per IRQ rimappati 32-47, dichiarato: una',
    '       sola volta, qui, PRIMA che lo stub cambi stack (M7): il task',
    '       nuovo non eredita un EOI pendente ne lo duplica. */',
    '    if (vettore >= 40 && vettore < 48) dante_scrivi_porta_u8(0xA0, 0x20);',
    '    if (vettore >= 32 && vettore < 48) dante_scrivi_porta_u8(0x20, 0x20);',
    '    uintptr_t nuovo = dante_nuovo_rsp;',
    '    dante_frame_irq = frame_prima;',
    '    dante_frame_corrente = corrente_prima;',
    '    dante_nuovo_rsp = nuovo_prima;',
    '    return nuovo;',
    '}',
    'void dante_avvio(void) { df_avvio(); }');
  return parti.join('\n') + '\n';
}

const BOOT_ASM = String.raw`
/* Stub di entry Dante Systems: unico assembly, solo boot.
   Multiboot1 (QEMU -kernel) -> long mode -> dante_avvio (Dante). */
.set MB_MAGIC, 0x1BADB002
/* Header Multiboot1: flag bit1 = richiedi info memoria + mappa
   (l'allocatore fisico la esige; senza, QEMU la dava lo stesso,
   un bootloader vero no). Checksum = -(magic+flag). */
.section .multiboot, "a"
.align 4
.long MB_MAGIC
.long 2
.long -(MB_MAGIC + 2)
.section .bss
.align 4096
pml4: .skip 4096
pdpt: .skip 4096
pd: .skip 4096
/* M4/M5 guard page stack boot: pagina riservata sotto lo stack,
   la memoria virtuale la scollega (overflow = #PF, non corruzione).
   Finche la VM non parte resta identity-mapped: dichiarato. */
.align 4096
.global dante_stack_guard
dante_stack_guard: .skip 4096
stack_bottom: .skip 65536
stack_top:
.align 16
.global dante_tss
dante_tss: .skip 104
.align 16
dante_ist1_bottom: .skip 16384
.global dante_ist1_top
dante_ist1_top:
.section .data
.align 4
.global dante_mb_magic
dante_mb_magic: .long 0
.global dante_mb_info
dante_mb_info: .long 0
dante_nx_supportato: .byte 0
.section .data
.align 8
.global dante_gdt64
dante_gdt64:
/* GDT esplicita (M4/M8), selettori: 0x00 nullo, 0x08 codice kernel,
   0x10 dati kernel, 0x18 TSS (16 byte, riempito da dante_carica_idt
   con IST1), 0x28 dati utente DPL3, 0x30 codice utente DPL3.
   Codice 0x00AF9A000000FFFF: base 0 limite 4GiB, presente ring0,
   eseguibile/leggibile, L=1 (64 bit), G=1. Dati 0x00AF92000000FFFF:
   presente ring0, scrivibile, L=1 (in long mode base/limite ignorati
   tranne FS/GS). Ring3 via iretq con CS 0x33 / SS 0x2B (M8). */
gdt64:
.quad 0
.quad 0x00AF9A000000FFFF
.quad 0x00AF92000000FFFF
.quad 0
.quad 0
/* M8 ring3: 0x28 dati utente DPL3 (0x00CFF2...: P=1 DPL=3 S=1
   RW, G=1 D/B=1), 0x30 codice utente DPL3 (0x00AFFA...: P=1 DPL=3
   eseguibile/leggibile, L=1). Ordine dati-prima-di-codice anche
   compatibile con STAR sysret se un domani si passa a syscall. */
.quad 0x00CFF2000000FFFF
.quad 0x00AFFA000000FFFF
gdt64_ptr:
.word gdt64_ptr - gdt64 - 1
.long gdt64
.section .text.boot,"ax"
.code32
.global _start
_start:
    cli
    mov %eax, dante_mb_magic
    mov %ebx, dante_mb_info
    mov $stack_top, %esp
    /* M4 guardia CPUID: senza long mode/PAE/MSR niente triple fault
       muto: messaggio seriale BOOT-NO-LM e halt. NX registrato per
       EFER.NXE (opzionale: senza, niente bit NX nelle PTE). */
    pushfd
    pop %eax
    mov %eax, %ecx
    xor $0x200000, %eax
    push %eax
    popfd
    pushfd
    pop %eax
    cmp %ecx, %eax
    je dante_boot_no_lm
    mov $0x80000000, %eax
    cpuid
    cmp $0x80000001, %eax
    jb dante_boot_no_lm
    mov $0x80000001, %eax
    cpuid
    test $0x20000000, %edx
    jz dante_boot_no_lm
    test $0x100000, %edx
    jz 1f
    movb $1, dante_nx_supportato
1:  mov $1, %eax
    cpuid
    test $0x40, %edx
    jz dante_boot_no_lm
    test $0x20, %edx
    jz dante_boot_no_lm
    mov $__bss_start, %edi
    mov $__bss_end, %ecx
    sub %edi, %ecx
    xor %eax, %eax
    cld
    rep stosb
    mov $__heap_start, %edi
    mov $__heap_end, %ecx
    sub %edi, %ecx
    xor %eax, %eax
    cld
    rep stosb
    mov $pdpt, %eax
    or $0x3, %eax
    mov %eax, pml4
    mov $pd, %eax
    or $0x3, %eax
    mov %eax, pdpt
    xor %ecx, %ecx
1:  mov %ecx, %eax
    shl $21, %eax
    or $0x83, %eax
    mov %eax, pd(,%ecx,8)
    inc %ecx
    cmp $512, %ecx
    jne 1b
    mov $pml4, %eax
    mov %eax, %cr3
    mov %cr4, %eax
    or $0x620, %eax
    mov %eax, %cr4
    mov $0xC0000080, %ecx
    rdmsr
    or $0x100, %eax
    cmpb $0, dante_nx_supportato
    je 1f
    or $0x800, %eax
1:  wrmsr
    mov %cr0, %eax
    and $0xFFFFFFF3, %eax
    /* PG+WP+MP+PE: WP rende le pagine RO vere anche in ring0 (M5) */
    or $0x80010003, %eax
    mov %eax, %cr0
    lgdt gdt64_ptr
    ljmp $0x08, $long_mode
.code64
long_mode:
    mov $0x10, %ax
    mov %ax, %ds
    mov %ax, %es
    mov %ax, %ss
    mov $stack_top, %rsp
    call dante_avvio
    mov $0x501, %dx
    xor %eax, %eax
    out %eax, %dx
2:  cli
    hlt
    jmp 2b
.code32
dante_boot_no_lm:
    mov $dante_boot_no_lm_msg, %esi
1:  lodsb
    test %al, %al
    jz 2f
    mov $100000, %ecx
3:  mov $0x3FD, %dx
    in %dx, %al
    test $0x20, %al
    jnz 4f
    dec %ecx
    jnz 3b
4:  mov -1(%esi), %al
    mov $0x3F8, %dx
    out %al, %dx
    jmp 1b
2:  cli
    hlt
    jmp 2b
dante_boot_no_lm_msg: .asciz "BOOT-NO-LM\n"
.code64
/* Context switch M12/M7: assembly giustificato, in C non si puo
   cambiare rsp ne fare iretq. Frame UNIFICATO cooperativo/IRQ
   (176 byte, verso l'alto): r15..rax (15 GPR), vettore, codice,
   rip, cs, rflags, rsp, ss. cambia_contesto fabbrica lo stesso
   frame dello stub IRQ (rip=ritorno, rsp=dopo il ritorno, cs/ss
   kernel, rflags correnti): un task preemptato si riprende con
   cambia_contesto e viceversa, mai due formati. Caller-saved del
   chiamante cooperativo non garantiti (ABI: clobberati dalla
   chiamata); da IRQ sono tutti salvati dallo stub. */
.global dante_cambia_contesto
dante_cambia_contesto:
    push $0x10
    lea 16(%rsp), %rax
    push %rax
    pushfq
    push $0x08
    push 32(%rsp)
    push $0
    push $0
    push %rax
    push %rbx
    push %rcx
    push %rdx
    push %rsi
    push %rdi
    push %rbp
    push %r8
    push %r9
    push %r10
    push %r11
    push %r12
    push %r13
    push %r14
    push %r15
    mov %rsp, (%rdi)
    mov %rsi, %rsp
    pop %r15
    pop %r14
    pop %r13
    pop %r12
    pop %r11
    pop %r10
    pop %r9
    pop %r8
    pop %rbp
    pop %rdi
    pop %rsi
    pop %rdx
    pop %rcx
    pop %rbx
    pop %rax
    add $16, %rsp
    iretq
/* Trampolino fine task (K03): il ret dell'ingresso lascia rsp%16==0,
   quindi call lascia rsp%16==8 all'entry di df_task__fine (ABI).
   Niente sub: sottrarre 8 rompeva l'allineamento. Weak: senza
   task_fine nel programma, trap dichiarato. */
.weak df_task__fine
.global dante_trampolino_fine
dante_trampolino_fine:
    mov $df_task__fine, %rax
    test %rax, %rax
    je 1f
    call *%rax
1:  cli
    hlt
    jmp 1b
/* Stub IDT (M11): unico assembly oltre al boot, giustificato: salvataggio
   registri, passaggio vettore/codice al dispatcher C, iretq. Handler in
   Dante: gestore_eccezione(vettore, codice) / gestore_interrupt(vettore). */
.macro DANTE_STUB vettore, codice
dante_stub_\vettore:
.if \codice == 0
    push $0
.endif
    push $\vettore
    jmp dante_stub_comune
.endm
DANTE_STUB 0, 0
DANTE_STUB 1, 0
DANTE_STUB 2, 0
DANTE_STUB 3, 0
DANTE_STUB 4, 0
DANTE_STUB 5, 0
DANTE_STUB 6, 0
DANTE_STUB 7, 0
DANTE_STUB 8, 1
DANTE_STUB 9, 0
DANTE_STUB 10, 1
DANTE_STUB 11, 1
DANTE_STUB 12, 1
DANTE_STUB 13, 1
DANTE_STUB 14, 1
DANTE_STUB 15, 0
DANTE_STUB 16, 0
DANTE_STUB 17, 1
DANTE_STUB 18, 0
DANTE_STUB 19, 0
DANTE_STUB 20, 0
DANTE_STUB 21, 1
DANTE_STUB 22, 0
DANTE_STUB 23, 0
DANTE_STUB 24, 0
DANTE_STUB 25, 0
DANTE_STUB 26, 0
DANTE_STUB 27, 0
DANTE_STUB 28, 0
DANTE_STUB 29, 1
DANTE_STUB 30, 1
DANTE_STUB 31, 0
DANTE_STUB 32, 0
DANTE_STUB 33, 0
DANTE_STUB 34, 0
DANTE_STUB 35, 0
DANTE_STUB 36, 0
DANTE_STUB 37, 0
DANTE_STUB 38, 0
DANTE_STUB 39, 0
DANTE_STUB 40, 0
DANTE_STUB 41, 0
DANTE_STUB 42, 0
DANTE_STUB 43, 0
DANTE_STUB 44, 0
DANTE_STUB 45, 0
DANTE_STUB 46, 0
DANTE_STUB 47, 0
DANTE_STUB 48, 0
DANTE_STUB 49, 0
DANTE_STUB 50, 0
DANTE_STUB 51, 0
DANTE_STUB 52, 0
DANTE_STUB 53, 0
DANTE_STUB 54, 0
DANTE_STUB 55, 0
DANTE_STUB 56, 0
DANTE_STUB 57, 0
DANTE_STUB 58, 0
DANTE_STUB 59, 0
DANTE_STUB 60, 0
DANTE_STUB 61, 0
DANTE_STUB 62, 0
DANTE_STUB 63, 0
DANTE_STUB 64, 0
DANTE_STUB 65, 0
DANTE_STUB 66, 0
DANTE_STUB 67, 0
DANTE_STUB 68, 0
DANTE_STUB 69, 0
DANTE_STUB 70, 0
DANTE_STUB 71, 0
DANTE_STUB 72, 0
DANTE_STUB 73, 0
DANTE_STUB 74, 0
DANTE_STUB 75, 0
DANTE_STUB 76, 0
DANTE_STUB 77, 0
DANTE_STUB 78, 0
DANTE_STUB 79, 0
DANTE_STUB 80, 0
DANTE_STUB 81, 0
DANTE_STUB 82, 0
DANTE_STUB 83, 0
DANTE_STUB 84, 0
DANTE_STUB 85, 0
DANTE_STUB 86, 0
DANTE_STUB 87, 0
DANTE_STUB 88, 0
DANTE_STUB 89, 0
DANTE_STUB 90, 0
DANTE_STUB 91, 0
DANTE_STUB 92, 0
DANTE_STUB 93, 0
DANTE_STUB 94, 0
DANTE_STUB 95, 0
DANTE_STUB 96, 0
DANTE_STUB 97, 0
DANTE_STUB 98, 0
DANTE_STUB 99, 0
DANTE_STUB 100, 0
DANTE_STUB 101, 0
DANTE_STUB 102, 0
DANTE_STUB 103, 0
DANTE_STUB 104, 0
DANTE_STUB 105, 0
DANTE_STUB 106, 0
DANTE_STUB 107, 0
DANTE_STUB 108, 0
DANTE_STUB 109, 0
DANTE_STUB 110, 0
DANTE_STUB 111, 0
DANTE_STUB 112, 0
DANTE_STUB 113, 0
DANTE_STUB 114, 0
DANTE_STUB 115, 0
DANTE_STUB 116, 0
DANTE_STUB 117, 0
DANTE_STUB 118, 0
DANTE_STUB 119, 0
DANTE_STUB 120, 0
DANTE_STUB 121, 0
DANTE_STUB 122, 0
DANTE_STUB 123, 0
DANTE_STUB 124, 0
DANTE_STUB 125, 0
DANTE_STUB 126, 0
DANTE_STUB 127, 0
DANTE_STUB 128, 0
DANTE_STUB 129, 0
DANTE_STUB 130, 0
DANTE_STUB 131, 0
DANTE_STUB 132, 0
DANTE_STUB 133, 0
DANTE_STUB 134, 0
DANTE_STUB 135, 0
DANTE_STUB 136, 0
DANTE_STUB 137, 0
DANTE_STUB 138, 0
DANTE_STUB 139, 0
DANTE_STUB 140, 0
DANTE_STUB 141, 0
DANTE_STUB 142, 0
DANTE_STUB 143, 0
DANTE_STUB 144, 0
DANTE_STUB 145, 0
DANTE_STUB 146, 0
DANTE_STUB 147, 0
DANTE_STUB 148, 0
DANTE_STUB 149, 0
DANTE_STUB 150, 0
DANTE_STUB 151, 0
DANTE_STUB 152, 0
DANTE_STUB 153, 0
DANTE_STUB 154, 0
DANTE_STUB 155, 0
DANTE_STUB 156, 0
DANTE_STUB 157, 0
DANTE_STUB 158, 0
DANTE_STUB 159, 0
DANTE_STUB 160, 0
DANTE_STUB 161, 0
DANTE_STUB 162, 0
DANTE_STUB 163, 0
DANTE_STUB 164, 0
DANTE_STUB 165, 0
DANTE_STUB 166, 0
DANTE_STUB 167, 0
DANTE_STUB 168, 0
DANTE_STUB 169, 0
DANTE_STUB 170, 0
DANTE_STUB 171, 0
DANTE_STUB 172, 0
DANTE_STUB 173, 0
DANTE_STUB 174, 0
DANTE_STUB 175, 0
DANTE_STUB 176, 0
DANTE_STUB 177, 0
DANTE_STUB 178, 0
DANTE_STUB 179, 0
DANTE_STUB 180, 0
DANTE_STUB 181, 0
DANTE_STUB 182, 0
DANTE_STUB 183, 0
DANTE_STUB 184, 0
DANTE_STUB 185, 0
DANTE_STUB 186, 0
DANTE_STUB 187, 0
DANTE_STUB 188, 0
DANTE_STUB 189, 0
DANTE_STUB 190, 0
DANTE_STUB 191, 0
DANTE_STUB 192, 0
DANTE_STUB 193, 0
DANTE_STUB 194, 0
DANTE_STUB 195, 0
DANTE_STUB 196, 0
DANTE_STUB 197, 0
DANTE_STUB 198, 0
DANTE_STUB 199, 0
DANTE_STUB 200, 0
DANTE_STUB 201, 0
DANTE_STUB 202, 0
DANTE_STUB 203, 0
DANTE_STUB 204, 0
DANTE_STUB 205, 0
DANTE_STUB 206, 0
DANTE_STUB 207, 0
DANTE_STUB 208, 0
DANTE_STUB 209, 0
DANTE_STUB 210, 0
DANTE_STUB 211, 0
DANTE_STUB 212, 0
DANTE_STUB 213, 0
DANTE_STUB 214, 0
DANTE_STUB 215, 0
DANTE_STUB 216, 0
DANTE_STUB 217, 0
DANTE_STUB 218, 0
DANTE_STUB 219, 0
DANTE_STUB 220, 0
DANTE_STUB 221, 0
DANTE_STUB 222, 0
DANTE_STUB 223, 0
DANTE_STUB 224, 0
DANTE_STUB 225, 0
DANTE_STUB 226, 0
DANTE_STUB 227, 0
DANTE_STUB 228, 0
DANTE_STUB 229, 0
DANTE_STUB 230, 0
DANTE_STUB 231, 0
DANTE_STUB 232, 0
DANTE_STUB 233, 0
DANTE_STUB 234, 0
DANTE_STUB 235, 0
DANTE_STUB 236, 0
DANTE_STUB 237, 0
DANTE_STUB 238, 0
DANTE_STUB 239, 0
DANTE_STUB 240, 0
DANTE_STUB 241, 0
DANTE_STUB 242, 0
DANTE_STUB 243, 0
DANTE_STUB 244, 0
DANTE_STUB 245, 0
DANTE_STUB 246, 0
DANTE_STUB 247, 0
DANTE_STUB 248, 0
DANTE_STUB 249, 0
DANTE_STUB 250, 0
DANTE_STUB 251, 0
DANTE_STUB 252, 0
DANTE_STUB 253, 0
DANTE_STUB 254, 0
DANTE_STUB 255, 0
dante_stub_comune:
    push %rax
    push %rbx
    push %rcx
    push %rdx
    push %rsi
    push %rdi
    push %rbp
    push %r8
    push %r9
    push %r10
    push %r11
    push %r12
    push %r13
    push %r14
    push %r15
    mov 120(%rsp), %rdi
    mov 128(%rsp), %rsi
    mov %rsp, %rdx
    cld
    push %rbp
    mov %rsp, %rbp
    and $-16, %rsp
    call dante_gestore
    /* M7 preemption: rax = rsp del task nuovo (0 = stesso task).
       EOI gia partito nel dispatcher; qui si cambia solo stack,
       poi pop/iretq ripristinano registri/rflags/rip del nuovo. */
    test %rax, %rax
    jz 1f
    mov %rax, %rsp
    jmp 2f
1:  mov %rbp, %rsp
    pop %rbp
2:
    pop %r15
    pop %r14
    pop %r13
    pop %r12
    pop %r11
    pop %r10
    pop %r9
    pop %r8
    pop %rbp
    pop %rdi
    pop %rsi
    pop %rdx
    pop %rcx
    pop %rbx
    pop %rax
    add $16, %rsp
    iretq
.section .rodata
.align 8
.global dante_stub_tabella
dante_stub_tabella:
.quad dante_stub_0
.quad dante_stub_1
.quad dante_stub_2
.quad dante_stub_3
.quad dante_stub_4
.quad dante_stub_5
.quad dante_stub_6
.quad dante_stub_7
.quad dante_stub_8
.quad dante_stub_9
.quad dante_stub_10
.quad dante_stub_11
.quad dante_stub_12
.quad dante_stub_13
.quad dante_stub_14
.quad dante_stub_15
.quad dante_stub_16
.quad dante_stub_17
.quad dante_stub_18
.quad dante_stub_19
.quad dante_stub_20
.quad dante_stub_21
.quad dante_stub_22
.quad dante_stub_23
.quad dante_stub_24
.quad dante_stub_25
.quad dante_stub_26
.quad dante_stub_27
.quad dante_stub_28
.quad dante_stub_29
.quad dante_stub_30
.quad dante_stub_31
.quad dante_stub_32
.quad dante_stub_33
.quad dante_stub_34
.quad dante_stub_35
.quad dante_stub_36
.quad dante_stub_37
.quad dante_stub_38
.quad dante_stub_39
.quad dante_stub_40
.quad dante_stub_41
.quad dante_stub_42
.quad dante_stub_43
.quad dante_stub_44
.quad dante_stub_45
.quad dante_stub_46
.quad dante_stub_47
.quad dante_stub_48
.quad dante_stub_49
.quad dante_stub_50
.quad dante_stub_51
.quad dante_stub_52
.quad dante_stub_53
.quad dante_stub_54
.quad dante_stub_55
.quad dante_stub_56
.quad dante_stub_57
.quad dante_stub_58
.quad dante_stub_59
.quad dante_stub_60
.quad dante_stub_61
.quad dante_stub_62
.quad dante_stub_63
.quad dante_stub_64
.quad dante_stub_65
.quad dante_stub_66
.quad dante_stub_67
.quad dante_stub_68
.quad dante_stub_69
.quad dante_stub_70
.quad dante_stub_71
.quad dante_stub_72
.quad dante_stub_73
.quad dante_stub_74
.quad dante_stub_75
.quad dante_stub_76
.quad dante_stub_77
.quad dante_stub_78
.quad dante_stub_79
.quad dante_stub_80
.quad dante_stub_81
.quad dante_stub_82
.quad dante_stub_83
.quad dante_stub_84
.quad dante_stub_85
.quad dante_stub_86
.quad dante_stub_87
.quad dante_stub_88
.quad dante_stub_89
.quad dante_stub_90
.quad dante_stub_91
.quad dante_stub_92
.quad dante_stub_93
.quad dante_stub_94
.quad dante_stub_95
.quad dante_stub_96
.quad dante_stub_97
.quad dante_stub_98
.quad dante_stub_99
.quad dante_stub_100
.quad dante_stub_101
.quad dante_stub_102
.quad dante_stub_103
.quad dante_stub_104
.quad dante_stub_105
.quad dante_stub_106
.quad dante_stub_107
.quad dante_stub_108
.quad dante_stub_109
.quad dante_stub_110
.quad dante_stub_111
.quad dante_stub_112
.quad dante_stub_113
.quad dante_stub_114
.quad dante_stub_115
.quad dante_stub_116
.quad dante_stub_117
.quad dante_stub_118
.quad dante_stub_119
.quad dante_stub_120
.quad dante_stub_121
.quad dante_stub_122
.quad dante_stub_123
.quad dante_stub_124
.quad dante_stub_125
.quad dante_stub_126
.quad dante_stub_127
.quad dante_stub_128
.quad dante_stub_129
.quad dante_stub_130
.quad dante_stub_131
.quad dante_stub_132
.quad dante_stub_133
.quad dante_stub_134
.quad dante_stub_135
.quad dante_stub_136
.quad dante_stub_137
.quad dante_stub_138
.quad dante_stub_139
.quad dante_stub_140
.quad dante_stub_141
.quad dante_stub_142
.quad dante_stub_143
.quad dante_stub_144
.quad dante_stub_145
.quad dante_stub_146
.quad dante_stub_147
.quad dante_stub_148
.quad dante_stub_149
.quad dante_stub_150
.quad dante_stub_151
.quad dante_stub_152
.quad dante_stub_153
.quad dante_stub_154
.quad dante_stub_155
.quad dante_stub_156
.quad dante_stub_157
.quad dante_stub_158
.quad dante_stub_159
.quad dante_stub_160
.quad dante_stub_161
.quad dante_stub_162
.quad dante_stub_163
.quad dante_stub_164
.quad dante_stub_165
.quad dante_stub_166
.quad dante_stub_167
.quad dante_stub_168
.quad dante_stub_169
.quad dante_stub_170
.quad dante_stub_171
.quad dante_stub_172
.quad dante_stub_173
.quad dante_stub_174
.quad dante_stub_175
.quad dante_stub_176
.quad dante_stub_177
.quad dante_stub_178
.quad dante_stub_179
.quad dante_stub_180
.quad dante_stub_181
.quad dante_stub_182
.quad dante_stub_183
.quad dante_stub_184
.quad dante_stub_185
.quad dante_stub_186
.quad dante_stub_187
.quad dante_stub_188
.quad dante_stub_189
.quad dante_stub_190
.quad dante_stub_191
.quad dante_stub_192
.quad dante_stub_193
.quad dante_stub_194
.quad dante_stub_195
.quad dante_stub_196
.quad dante_stub_197
.quad dante_stub_198
.quad dante_stub_199
.quad dante_stub_200
.quad dante_stub_201
.quad dante_stub_202
.quad dante_stub_203
.quad dante_stub_204
.quad dante_stub_205
.quad dante_stub_206
.quad dante_stub_207
.quad dante_stub_208
.quad dante_stub_209
.quad dante_stub_210
.quad dante_stub_211
.quad dante_stub_212
.quad dante_stub_213
.quad dante_stub_214
.quad dante_stub_215
.quad dante_stub_216
.quad dante_stub_217
.quad dante_stub_218
.quad dante_stub_219
.quad dante_stub_220
.quad dante_stub_221
.quad dante_stub_222
.quad dante_stub_223
.quad dante_stub_224
.quad dante_stub_225
.quad dante_stub_226
.quad dante_stub_227
.quad dante_stub_228
.quad dante_stub_229
.quad dante_stub_230
.quad dante_stub_231
.quad dante_stub_232
.quad dante_stub_233
.quad dante_stub_234
.quad dante_stub_235
.quad dante_stub_236
.quad dante_stub_237
.quad dante_stub_238
.quad dante_stub_239
.quad dante_stub_240
.quad dante_stub_241
.quad dante_stub_242
.quad dante_stub_243
.quad dante_stub_244
.quad dante_stub_245
.quad dante_stub_246
.quad dante_stub_247
.quad dante_stub_248
.quad dante_stub_249
.quad dante_stub_250
.quad dante_stub_251
.quad dante_stub_252
.quad dante_stub_253
.quad dante_stub_254
.quad dante_stub_255
.section .note.GNU-stack,"",@progbits
`;

// M3 backend ELF W^X: due segmenti PT_LOAD, testo+rodata RX e
// dati+bss+heap RW (mai un unico RWE). I confini __inizio/__fine_*
// sono la mappa che la memoria virtuale (M5) applica anche in paging:
// ELF e page table dicono la stessa cosa. .data inizia a pagina nuova
// cosi RX e RW non condividono mai una pagina.
const LINKER_SCRIPT = `ENTRY(_start)
PHDRS {
  testo PT_LOAD FLAGS(5);
  dati PT_LOAD FLAGS(6);
}
SECTIONS {
  . = 0x100000;
  __inizio_testo = .;
  .multiboot : SUBALIGN(1) { *(.multiboot) *(.text.boot) } :testo
  .text : { *(.text) } :testo
  ASSERT(_start == 0x10000c, "_start deve stare subito dopo header Multiboot1")
  .rodata : { *(.rodata) } :testo
  __fine_testo = .;
  . = ALIGN(4096);
  __inizio_dati = .;
  .data : { *(.data) } :dati
  .bss : {
    __bss_start = .;
    *(.bss) *(COMMON)
    __bss_end = .;
  } :dati
  . = ALIGN(4096);
  .heap (NOLOAD) : {
    __heap_start = .;
    . += 0x100000;
    __heap_end = .;
  } :dati
  __fine_dati = __heap_end;
  ASSERT(__inizio_dati % 4096 == 0, "dati RW devono iniziare a pagina nuova (W^X)")
  ASSERT(__fine_testo <= __inizio_dati, "testo RX prima dei dati RW")
  ASSERT(__heap_start % 4096 == 0, "heap deve iniziare allineato a pagina")
  ASSERT(__heap_end - __heap_start == 0x100000, "heap deve essere 1 MiB")
  ASSERT(__bss_end <= __heap_start, "heap dopo BSS")
  /DISCARD/ : { *(.note*) *(.eh_frame*) *(.comment) }
}
`;

// Wrapper Multiboot1 ELF32: QEMU -kernel rifiuta ELF64; copia il payload
// x86-64 (linkato a 0x100000, entry subito dopo l'header multiboot) e salta.
const WRAPPER_ASM = String.raw`
.set MB_MAGIC, 0x1BADB002
.section .multiboot, "a"
.align 4
.long MB_MAGIC
.long 2
.long -(MB_MAGIC + 2)
.section .text
.code32
.global _start
_start:
    cli
    mov $0x90000, %esp
    push %eax
    push %ebx
    mov $payload_start, %esi
    mov $0x100000, %edi
    mov $payload_end, %ecx
    sub %esi, %ecx
    cld
    rep movsb
    pop %ebx
    pop %eax
    mov $0x10000c, %ecx
    jmp *%ecx
.section .rodata
payload_start:
.incbin "payload.bin"
payload_end:
.section .note.GNU-stack,"",@progbits
`;

// Anche il wrapper ELF32 e W^X: codice RX, payload sola lettura R
// a pagina nuova (viene copiato a 0x100000, mai eseguito in posto).
const WRAPPER_LINKER = `ENTRY(_start)
PHDRS {
  testo PT_LOAD FLAGS(5);
  sola_lettura PT_LOAD FLAGS(4);
}
SECTIONS {
  . = 0x400000;
  .multiboot : { *(.multiboot) } :testo
  .text : { *(.text) } :testo
  . = ALIGN(4096);
  .rodata : { *(.rodata) } :sola_lettura
}
`;


// M8 target utente x86_64-utente: programma Dante ring3, entry
// _start a 0x40000000 (2 pagine codice RX), dati a 0x40002100
// (primi 256 byte della pagina dati riservati al buffer syscall),
// guard 0x40003000, stack kernel-mappato 0x40004000..0x40006000.
// Niente boot/IDT/PIC/CR: gli intrinseci hardware sono rifiutati
// in verificaUtente; restano ABI syscall sicura e deref pericoloso
// della propria memoria (ring3 lo confina, fault = terminazione).
const INTRINSECI_VIETATI_UTENTE = INTRINSECI.filter(
  (n) => !INTRINSECI_UTENTE.includes(n) &&
    !['leggi_volatile', 'scrivi_volatile'].includes(n));
function verificaUtente(ir) {
  verificaIRSystems(ir);
  const visita = (nodo) => {
    if (!nodo || typeof nodo !== 'object') return;
    if (nodo.op === 'chiamata' &&
        INTRINSECI_VIETATI_UTENTE.includes(nodo.nome))
      throw new ErroreDante(
        `intrinseco ${nodo.nome} vietato nel target x86_64-utente: ` +
        'un processo ring3 usa syscall_utente e la propria memoria, ' +
        'mai hardware/registri/contesto kernel');
    if (nodo.op === 'indirizzo_funzione')
      throw new ErroreDante(
        'indirizzo_funzione vietato nel target x86_64-utente');
    for (const v of Object.values(nodo)) {
      if (Array.isArray(v)) v.forEach(visita);
      else visita(v);
    }
  };
  for (const f of ir.funzioni) {
    if (['gestore_eccezione', 'gestore_interrupt', 'task_fine']
        .includes(f.nome))
      throw new ErroreDante(
        `funzione ${f.nome} vietata nel target x86_64-utente: ` +
        'handler e trampolini sono del kernel');
    visita(f.corpo);
  }
  return ir;
}

const UTENTE_ASM = String.raw`
/* Entry utente M8: unico assembly ring3, giustificato: chiama
   avvio Dante e, se ritorna, esci(0) via syscall. Simboli kernel
   referenziati dal C generato ma mai usati da utente: definiti
   vuoti, gli intrinseci che li usano sono rifiutati a compile-time. */
.section .text.utente,"ax"
.global _start
_start:
    call dante_avvio
    mov $3, %rax
    xor %rdi, %rdi
    xor %rsi, %rsi
    xor %rdx, %rdx
    int $0x80
1:  jmp 1b
.global dante_cambia_contesto
dante_cambia_contesto:
    ret
.global dante_trampolino_fine
dante_trampolino_fine:
    ret
.section .bss
.align 16
.global dante_stub_tabella
dante_stub_tabella: .skip 8
.global dante_tss
dante_tss: .skip 104
.global dante_gdt64
dante_gdt64: .skip 8
.global dante_ist1_top
dante_ist1_top:
.global dante_stack_guard
dante_stack_guard: .skip 8
.section .data
.align 4
.global dante_mb_magic
dante_mb_magic: .long 0
.global dante_mb_info
dante_mb_info: .long 0
.section .note.GNU-stack,"",@progbits
`;

const UTENTE_LINKER = `ENTRY(_start)
PHDRS {
  testo PT_LOAD FLAGS(5);
  dati PT_LOAD FLAGS(6);
}
SECTIONS {
  . = 0x40000000;
  __inizio_testo = .;
  .text : { *(.text.utente) *(.text) } :testo
  .rodata : { *(.rodata) } :testo
  __fine_testo = .;
  ASSERT(__fine_testo <= 0x40002000, "codice utente oltre 2 pagine RX (0x40000000..0x40002000)")
  . = 0x40002100;
  __inizio_dati = .;
  .data : { *(.data) } :dati
  .bss : {
    __bss_start = .;
    *(.bss) *(COMMON)
    __bss_end = .;
  } :dati
  __fine_dati = .;
  ASSERT(__fine_dati <= 0x40003000, "dati utente oltre una pagina RW (buffer 256B + dati)")
  __heap_start = __fine_dati;
  __heap_end = __fine_dati;
  /DISCARD/ : { *(.note*) *(.eh_frame*) *(.comment) }
}
`;

module.exports = {
  TARGET, layoutTipo, generaIRSystems, verificaIRSystems,
  generaCFreestanding, BOOT_ASM, LINKER_SCRIPT, WRAPPER_ASM, WRAPPER_LINKER,
  verificaUtente, UTENTE_ASM, UTENTE_LINKER, INTRINSECI_UTENTE,
};

});
__danteDefinisci("src/cli.js", function (module, exports, require) {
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

const VERSIONE = 'Dante 1.3.0';
const VERSIONE_NUMERICA = '1.3.0'; // spec/API congelate: docs/API.md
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

});
__danteDefinisci("src/index.js", function (module, exports, require) {
'use strict';
// Punto di ingresso pubblico di Dante (bundle dante.js, playground, test).
const { ErroreDante } = require('./errori.js');
const { tokenizza } = require('./lexer.js');
const { Parser, analizzaSintassi } = require('./parser.js');
const { caricaProgramma } = require('./moduli.js');
const { ControlloreTipi, controllaTipi } = require('./tipi.js');
const { Interprete, eseguiDante, UscitaDante } = require('./interprete.js');
const { generaIR, abbassaProgramma, verificaIR, stampaIR } = require('./ir.js');
const { generaC, generaCDaIR } = require('./backend-c.js');
const { formattaDante } = require('./formatta.js');
const { analizzaDante, analizzaAST, MAPPA_PRIMITIVE } = require('./analizza.js');
const {
  creaDiagnostica, diagnosticaDaErrore, formattaDiagnostica,
} = require('./diagnostica.js');
const {
  leggiManifesto, trovaManifesto, risolviDipendenze, scriviBlocco, verificaBlocco,
} = require('./progetto.js');
const { creaServerLSP, avviaLSP, percorsoDaUri } = require('./lsp.js');
const { avviaCLI, VERSIONE, VERSIONE_NUMERICA, scegliCompilatoreC } = require('./cli.js');
const {
  generaIRSystems, verificaIRSystems, generaCFreestanding, layoutTipo,
  verificaUtente,
} = require('./sistemi.js');

module.exports = {
  ErroreDante, tokenizza, Parser, analizzaSintassi, caricaProgramma,
  ControlloreTipi, controllaTipi, Interprete, eseguiDante, UscitaDante,
  generaIR, abbassaProgramma, verificaIR, stampaIR,
  generaC, generaCDaIR, avviaCLI, VERSIONE, VERSIONE_NUMERICA, scegliCompilatoreC,
  formattaDante, analizzaDante, analizzaAST, MAPPA_PRIMITIVE,
  creaDiagnostica, diagnosticaDaErrore, formattaDiagnostica,
  leggiManifesto, trovaManifesto, risolviDipendenze, scriviBlocco, verificaBlocco,
  creaServerLSP, avviaLSP, percorsoDaUri,
  generaIRSystems, verificaIRSystems, generaCFreestanding, layoutTipo,
  verificaUtente,
};

});
const __dante = __danteCarica('src/index.js');
if (typeof module !== 'undefined' && module.exports) {
  module.exports = __dante;
  if (require.main === module) __dante.avviaCLI(process.argv.slice(2));
}
if (typeof window !== 'undefined') window.Dante = __dante;

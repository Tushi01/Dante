// Dante — linguaggio di programmazione italiano. Bundle generato da
// costruisci.js dai moduli in src/: NON modificare a mano, modifica src/
// e rigenera con: node costruisci.js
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
  constructor(messaggio, posizione, nomeFile) {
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
  }
}
// span: { riga, colonna, fineRiga, fineColonna, inizio, fine, nomeFile? }
// riga/colonna 1-based; inizio/fine offset in caratteri (fine esclusivo).
function creaSpan(riga, colonna, fineRiga, fineColonna, inizio, fine) {
  return { riga, colonna, fineRiga, fineColonna, inizio, fine };
}
module.exports = { ErroreDante, creaSpan };

});
__danteDefinisci("src/lexer.js", function (module, exports, require) {
'use strict';
// Lexer Dante: token con span sorgente completo (riga/colonna inizio e fine).
const { ErroreDante, creaSpan } = require('./errori.js');

const PAROLE_CHIAVE = new Set([
  'se', 'altrimenti', 'mentre', 'ripeti', 'volte', 'per', 'in',
  'funzione', 'restituisci', 'scrivi', 'chiedi', 'vero', 'falso', 'niente', 'forse',
  'e', 'o', 'non', 'salta', 'fermati',
]);

function tokenizza(sorgente, nomeFile) {
  // Blocchi con graffe { } come Rust/Go: l'indentazione è solo estetica.
  // Le istruzioni finiscono a fine riga, con ; oppure davanti a }.
  const token = [];
  let i = 0, riga = 1, colonna = 1;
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
    if (c === '#') { while (i < sorgente.length && sorgente[i] !== '\n') avanzaCarattere(); continue; }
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
    if ('+-*/%=<>(),:[]{};'.includes(c)) {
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

});
__danteDefinisci("src/parser.js", function (module, exports, require) {
'use strict';
// Parser Dante: AST con span sorgente su ogni nodo (campi riga/colonna/span).
// Grammatica completa e precedenze: vedi SPECIFICA.md.
const { ErroreDante } = require('./errori.js');
const { tokenizza } = require('./lexer.js');

class Parser {
  constructor(token) { this.token = token; this.pos = 0; }
  guarda() { return this.token[this.pos]; }
  avanza() { return this.token[this.pos++]; }
  accetta(tipo) { if (this.guarda().tipo === tipo) { this.pos++; return true; } return false; }
  aspetta(tipo, messaggio) {
    const t = this.guarda();
    if (t.tipo !== tipo)
      throw new ErroreDante(messaggio || `mi aspettavo "${tipo}" ma ho trovato "${t.valore || t.tipo}"`, t.span);
    return this.avanza();
  }
  nodo(campi, tok) {
    return { ...campi, riga: tok.riga, colonna: tok.colonna, span: tok.span };
  }
  saltaSeparatori() {
    while (['FINE_RIGA', ';'].includes(this.guarda().tipo)) this.pos++;
  }
  programma() {
    const istruzioni = [];
    this.saltaSeparatori();
    while (this.guarda().tipo !== 'FINE') {
      istruzioni.push(this.istruzione());
      this.saltaSeparatori();
    }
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
    this.aspetta('}', 'manca la graffa chiusa } per chiudere il blocco');
    return istruzioni;
  }
  istruzione() {
    const t = this.guarda();
    switch (t.tipo) {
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
          while (this.accetta(',')) leggiParametro();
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
      case 'NOME': {
        const nome = this.avanza().valore;
        let tipoDichiarato = null;
        if (this.guarda().tipo === ':') { this.avanza(); tipoDichiarato = this.tipo(); }
        if (['=', '+=', '-=', '*=', '/='].includes(this.guarda().tipo)) {
          const operatore = this.avanza().tipo;
          if (tipoDichiarato && operatore !== '=')
            throw new ErroreDante('con il tipo dichiarato usa = per creare la variabile, non ' + operatore, t.span);
          const valore = this.espressione();
          this.fineRiga();
          return this.nodo({ tipo: 'assegna', nome, operatore, valore, tipoDichiarato }, t);
        }
        if (tipoDichiarato) throw new ErroreDante('dopo il tipo serve = e un valore', t.span);
        this.pos--; // chiamata di funzione come istruzione
        const expr = this.espressione();
        this.fineRiga();
        return this.nodo({ tipo: 'espressione', expr }, t);
      }
      default: {
        const expr = this.espressione();
        this.fineRiga();
        return this.nodo({ tipo: 'espressione', expr }, t);
      }
    }
  }
  tipo() {
    let forse = false;
    if (this.accetta('FORSE')) forse = true;
    if (!forse && this.guarda().tipo === 'NIENTE') { this.avanza(); return 'niente'; }
    if (forse && this.guarda().tipo === 'NIENTE')
      throw new ErroreDante('tipo non valido "forse niente": dopo "forse" serve un tipo vero, esempio forse numero', this.guarda().span);
    const nome = this.aspetta('NOME', 'serve un tipo: numero, testo, booleano, lista[...] o forse numero').valore;
    let t = nome;
    if (nome === 'lista') {
      this.aspetta('[', 'scrivi lista[numero], lista[testo]...');
      const interno = this.tipo();
      this.aspetta(']', 'manca la parentesi quadra chiusa nel tipo lista');
      t = `lista[${interno}]`;
    }
    return forse ? `forse ${t}` : t;
  }
  fineRiga() {
    const tipo = this.guarda().tipo;
    if (tipo === 'FINE_RIGA' || tipo === ';') { this.pos++; return; }
    if (tipo === 'FINE' || tipo === '}' || tipo === 'ALTRIMENTI') return;
    throw new ErroreDante(`non capisco "${this.guarda().valore || tipo}" a fine riga: vai a capo, usa ; oppure chiudi il blocco con }`, this.guarda().span);
  }
  // Precedenze (dalla più debole): o < e < confronti < + - < * / % < unari < indice/chiamata
  espressione() { return this.oLogico(); }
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
    let sx = this.addizione();
    while (['==', '!=', '>', '<', '>=', '<='].includes(this.guarda().tipo)) {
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
  unaria() {
    const t = this.guarda();
    if (t.tipo === '-') { this.avanza(); return this.nodo({ tipo: 'unaria', op: '-', expr: this.unaria() }, t); }
    if (t.tipo === 'NON') { this.avanza(); return this.nodo({ tipo: 'unaria', op: 'non', expr: this.unaria() }, t); }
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
      } else if (this.guarda().tipo === '(' && expr.tipo === 'nome') {
        const tok = this.avanza();
        const argomenti = [];
        this.saltaSeparatori();
        if (this.guarda().tipo !== ')') {
          argomenti.push(this.espressione());
          while (this.accetta(',')) { this.saltaSeparatori(); argomenti.push(this.espressione()); }
        }
        this.saltaSeparatori();
        this.aspetta(')', 'manca la parentesi chiusa');
        expr = this.nodo({ tipo: 'chiamata', nome: expr.nome, argomenti }, expr.span ? { riga: expr.riga, colonna: expr.colonna, span: expr.span } : tok);
      } else break;
    }
    return expr;
  }
  primaria() {
    const t = this.avanza();
    switch (t.tipo) {
      case 'NUMERO': case 'TESTO': return this.nodo({ tipo: 'letterale', valore: t.valore }, t);
      case 'VERO': return this.nodo({ tipo: 'letterale', valore: true }, t);
      case 'FALSO': return this.nodo({ tipo: 'letterale', valore: false }, t);
      case 'NIENTE': return this.nodo({ tipo: 'letterale', valore: null }, t);
      case 'NOME': return this.nodo({ tipo: 'nome', nome: t.valore }, t);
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
          while (this.accetta(',')) { this.saltaSeparatori(); elementi.push(this.espressione()); }
        }
        this.saltaSeparatori();
        this.aspetta(']', 'manca la parentesi quadra chiusa (])');
        return this.nodo({ tipo: 'lista', elementi }, t);
      }
      default:
        throw new ErroreDante(`non mi aspettavo "${t.valore || t.tipo}" qui`, t.span);
    }
  }
}

function analizzaSintassi(sorgente, nomeFile) {
  return new Parser(tokenizza(sorgente, nomeFile)).programma();
}

module.exports = { Parser, analizzaSintassi };

});
__danteDefinisci("src/tipi.js", function (module, exports, require) {
'use strict';
// Controllo dei tipi statico (0.2): definisce la semantica supportata in modo
// identico per interprete, IR e backend C. Annota l'AST con tipoInferito su
// ogni espressione, tipoVariabile sulle assegnazioni e firma sulle funzioni.
// Tipi: numero, testo, booleano, lista[T], forse T, niente, sconosciuto
// (solo interno: lista vuota non ancora raffinata). Niente null.
const { ErroreDante } = require('./errori.js');
const { analizzaSintassi } = require('./parser.js');

const TIPI_BASE = new Set(['numero', 'testo', 'booleano']);
const NOMI_RISERVATI = new Set([
  'lunghezza', 'aggiungi', 'numero', 'testo', 'casuale', 'arrotonda', 'oppure',
  'booleano', 'lista',
]);
const INCORPORATE = ['lunghezza', 'aggiungi', 'numero', 'testo', 'casuale', 'arrotonda', 'oppure'];
const eForse = (t) => typeof t === 'string' && t.startsWith('forse ');
const dentroForse = (t) => t.slice(6);
const eLista = (t) => typeof t === 'string' && t.startsWith('lista[');
const dentroLista = (t) => t.slice(6, -1);

function compatibile(atteso, ottenuto) {
  if (!atteso || !ottenuto || atteso === 'sconosciuto' || ottenuto === 'sconosciuto') return true;
  if (atteso === ottenuto) return true;
  if (eForse(atteso) && (ottenuto === 'niente' || compatibile(dentroForse(atteso), ottenuto))) return true;
  // lista vuota non raffinata: compatibile con qualunque lista (il tipo si raffina)
  if (eLista(atteso) && eLista(ottenuto) &&
      (dentroLista(atteso) === 'sconosciuto' || dentroLista(ottenuto) === 'sconosciuto')) return true;
  return false;
}
// tipo comune di due elementi di lista, o null se incompatibili
function unifica(a, b) {
  if (a === b) return a;
  if (a === 'sconosciuto') return b;
  if (b === 'sconosciuto') return a;
  if (a === 'niente') return eForse(b) ? b : `forse ${b}`;
  if (b === 'niente') return eForse(a) ? a : `forse ${a}`;
  if (eForse(a) && dentroForse(a) === b) return a;
  if (eForse(b) && dentroForse(b) === a) return b;
  if (eLista(a) && eLista(b)) {
    const dentro = unifica(dentroLista(a), dentroLista(b));
    return dentro ? `lista[${dentro}]` : null;
  }
  return null;
}
// ambiente: Map nome -> tipo "vista" (può essere ristretta da un controllo
// forse); ambiente.dichiarati ricorda il tipo dichiarato degli slot ristretti,
// così riassegnare niente dentro il ramo resta lecito.
function copiaAmbiente(ambiente) {
  const copia = new Map(ambiente);
  copia.dichiarati = new Map(ambiente.dichiarati || []);
  return copia;
}
function raffina(attuale, nuovo) {
  if (!attuale || attuale === 'sconosciuto') return nuovo;
  if (attuale === 'lista[sconosciuto]' && eLista(nuovo)) return nuovo;
  return attuale;
}

class ControlloreTipi {
  constructor() {
    this.funzioni = new Map(); // nome -> { parametri: [tipi], restituisce, nodo }
  }
  errore(messaggio, nodo) { throw new ErroreDante(messaggio, nodo && nodo.span ? nodo.span : nodo); }
  controlla(istruzioni) {
    // prima passata: firme delle funzioni di primo livello (ricorsione e
    // chiamate in avanti tra funzioni sono ammesse)
    for (const istr of istruzioni) {
      if (istr.tipo !== 'funzione') continue;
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
    const contesto = { inFunzione: false, cicli: 0, tipoRestituito: null, nomeFunzione: null, globali: new Set(), locali: new Set() };
    this.blocco(istruzioni, new Map(), contesto, true);
    return istruzioni;
  }
  haRestituzioneConValore(istruzioni) {
    for (const istr of istruzioni) {
      if (istr.tipo === 'restituisci' && istr.valore) return true;
      if (istr.tipo === 'se') {
        if (istr.rami.some((r) => this.haRestituzioneConValore(r.corpo))) return true;
        if (istr.altrimenti && this.haRestituzioneConValore(istr.altrimenti)) return true;
      }
      if (['mentre', 'ripeti', 'per'].includes(istr.tipo) && this.haRestituzioneConValore(istr.corpo)) return true;
    }
    return false;
  }
  garantisceRestituzione(istruzioni) {
    for (const istr of istruzioni) {
      if (istr.tipo === 'restituisci' && istr.valore) return true;
      if (istr.tipo === 'se' && istr.altrimenti &&
          istr.rami.every((r) => this.garantisceRestituzione(r.corpo)) &&
          this.garantisceRestituzione(istr.altrimenti)) return true;
    }
    return false;
  }
  controllaNomeDichiarabile(nome, nodo, cosa) {
    if (NOMI_RISERVATI.has(nome))
      this.errore(`"${nome}" è un nome riservato di Dante (funzione incorporata o tipo): scegli un altro nome per ${cosa}`, nodo);
  }
  controllaNomeVariabile(nome, nodo, contesto) {
    this.controllaNomeDichiarabile(nome, nodo, 'la variabile');
    if (this.funzioni.has(nome))
      this.errore(`"${nome}" è già il nome di una funzione: una variabile non può chiamarsi così`, nodo);
    if (contesto.inFunzione && contesto.globali.has(nome) && !contesto.locali.has(nome))
      this.errore(`"${nome}" è una variabile globale: dentro una funzione le globali si leggono ma non si riassegnano, usa un altro nome per la variabile locale`, nodo);
  }
  blocco(istruzioni, ambiente, contesto, primoLivello = false) {
    for (const istr of istruzioni) this.istruzione(istr, ambiente, contesto, primoLivello);
  }
  istruzione(istr, ambiente, contesto, primoLivello) {
    switch (istr.tipo) {
      case 'scrivi': istr.argomenti.forEach((a) => this.tipoDi(a, ambiente, contesto)); break;
      case 'assegna': {
        const ottenuto = this.tipoDi(istr.valore, ambiente, contesto);
        if (istr.tipoDichiarato) this.validaTipo(istr.tipoDichiarato, istr);
        const esistente = ambiente.get(istr.nome);
        if (istr.operatore !== '=') {
          if (!esistente)
            this.errore(`la variabile "${istr.nome}" non esiste ancora: creala con ${istr.nome} = ... prima di usare ${istr.operatore}`, istr);
          const risultato = this.tipoBinaria(istr.operatore[0], esistente, ottenuto, istr);
          if (!compatibile(esistente, risultato))
            this.errore(`"${istr.nome}" è di tipo ${esistente}, non puoi aggiornarla con un ${risultato}`, istr);
          istr.tipoVariabile = (ambiente.dichiarati && ambiente.dichiarati.get(istr.nome)) || esistente;
          istr.tipoVista = esistente;
          break;
        }
        this.controllaNomeVariabile(istr.nome, istr, contesto);
        if (contesto.inFunzione) contesto.locali.add(istr.nome);
        const dichiaratoSlot = ambiente.dichiarati && ambiente.dichiarati.get(istr.nome);
        const tipoSlot = dichiaratoSlot || esistente;
        if (istr.tipoDichiarato && tipoSlot && tipoSlot !== istr.tipoDichiarato &&
            raffina(tipoSlot, istr.tipoDichiarato) !== istr.tipoDichiarato)
          this.errore(`"${istr.nome}" era già di tipo ${tipoSlot}, non può diventare ${istr.tipoDichiarato}`, istr);
        const tipoFinale = raffina(istr.tipoDichiarato || tipoSlot || ottenuto, ottenuto === 'niente' && !istr.tipoDichiarato && !tipoSlot ? 'niente' : ottenuto);
        const atteso = istr.tipoDichiarato || tipoSlot;
        if (atteso && !compatibile(atteso, ottenuto))
          this.errore(`"${istr.nome}" è di tipo ${atteso} ma le assegni un ${ottenuto}: in Dante i tipi non si mescolano`, istr);
        // vista dopo l'assegnazione: dentro un ramo ristretto, x = 7 resta
        // "presente", x = niente torna forse
        const vista = dichiaratoSlot
          ? (ottenuto === 'niente' ? dichiaratoSlot : ottenuto)
          : tipoFinale;
        ambiente.set(istr.nome, vista);
        if (!contesto.inFunzione) contesto.globali.add(istr.nome);
        istr.tipoVariabile = tipoFinale;
        break;
      }
      case 'se': {
        for (const ramo of istr.rami) {
          const t = this.tipoDi(ramo.condizione, ambiente, contesto);
          if (t !== 'booleano')
            this.errore(`la condizione di "se" deve essere vero o falso (booleano), non ${t}`, ramo.condizione);
          const ambRamo = copiaAmbiente(ambiente);
          this.restringi(ramo.condizione, ambRamo, true);
          this.blocco(ramo.corpo, ambRamo, contesto);
          this.fondiRamo(ambiente, ambRamo, contesto);
        }
        if (istr.altrimenti) {
          const ambAlt = copiaAmbiente(ambiente);
          this.restringi(istr.rami[istr.rami.length - 1].condizione, ambAlt, false);
          this.blocco(istr.altrimenti, ambAlt, contesto);
          this.fondiRamo(ambiente, ambAlt, contesto);
        }
        break;
      }
      case 'mentre': {
        const t = this.tipoDi(istr.condizione, ambiente, contesto);
        if (t !== 'booleano')
          this.errore(`la condizione di "mentre" deve essere booleano, non ${t}`, istr.condizione);
        const ambCorpo = copiaAmbiente(ambiente);
        this.restringi(istr.condizione, ambCorpo, true);
        this.blocco(istr.corpo, ambCorpo, { ...contesto, cicli: contesto.cicli + 1 });
        this.fondiRamo(ambiente, ambCorpo, contesto);
        break;
      }
      case 'ripeti': {
        const t = this.tipoDi(istr.volte, ambiente, contesto);
        if (t !== 'numero') this.errore(`ripeti vuole un numero di volte, non ${t}`, istr.volte);
        this.blocco(istr.corpo, ambiente, { ...contesto, cicli: contesto.cicli + 1 });
        break;
      }
      case 'per': {
        const t = this.tipoDi(istr.lista, ambiente, contesto);
        let elemento;
        if (eLista(t)) elemento = dentroLista(t);
        else if (t === 'testo') elemento = 'testo';
        else this.errore(`per...in vuole una lista o un testo, non ${t}`, istr.lista);
        const esistente = ambiente.get(istr.variabile);
        this.controllaNomeVariabile(istr.variabile, istr, contesto);
        if (contesto.inFunzione) contesto.locali.add(istr.variabile);
        else if (raffina(esistente, elemento) !== elemento && esistente !== elemento)
          this.errore(`"${istr.variabile}" è già di tipo ${esistente}, ma il ciclo le assegna valori ${elemento}: usa un altro nome`, istr);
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
          inFunzione: true, cicli: 0,
          tipoRestituito: istr.firma.restituisce, nomeFunzione: istr.nome,
          globali: new Set(contesto.globali),
          locali: new Set(istr.parametri.map((p) => p.nome)),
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
        if (!compatibile(atteso, t))
          this.errore(`la funzione "${contesto.nomeFunzione}" dichiara di restituire ${atteso} ma restituisce ${t}`, istr);
        break;
      }
      case 'salta': case 'fermati':
        if (!contesto.cicli)
          this.errore(`"${istr.tipo}" si usa solo dentro un ciclo (mentre, ripeti, per)`, istr);
        break;
      case 'espressione': this.tipoDi(istr.expr, ambiente, contesto); break;
    }
  }
  // Le variabili dichiarate in un ramo/ciclo restano visibili dopo (scope =
  // funzione o programma), con valore predefinito se il ramo non è eseguito.
  // Il restringimento forse->presente NON esce dal ramo.
  fondiRamo(ambiente, ambRamo, contesto) {
    for (const [k, v] of ambRamo) {
      if (!ambiente.has(k)) {
        ambiente.set(k, v);
        if (!contesto.inFunzione) contesto.globali.add(k);
      } else if (ambiente.get(k) === 'sconosciuto' || ambiente.get(k) === 'lista[sconosciuto]') {
        ambiente.set(k, raffina(ambiente.get(k), v));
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
    const t = ambiente.get(nome);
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
    if (TIPI_BASE.has(t)) return;
    if (eLista(t)) {
      const dentro = dentroLista(t);
      if (dentro === 'niente')
        this.errore(`tipo non valido "${t}": una lista di niente non ha senso, usa lista[forse numero]`, nodo);
      this.validaTipo(dentro, nodo); return;
    }
    this.errore(`tipo sconosciuto "${t}": usa numero, testo, booleano, lista[...] o forse numero`, nodo);
  }
  tipoDi(expr, ambiente, contesto) {
    const t = this.tipoDiInterno(expr, ambiente, contesto);
    expr.tipoInferito = t;
    return t;
  }
  tipoDiInterno(expr, ambiente, contesto) {
    switch (expr.tipo) {
      case 'letterale':
        return expr.valore === null ? 'niente'
          : typeof expr.valore === 'number' ? 'numero'
          : typeof expr.valore === 'string' ? 'testo' : 'booleano';
      case 'nome': {
        const t = ambiente.get(expr.nome);
        if (t) return t;
        if (this.funzioni.has(expr.nome) || INCORPORATE.includes(expr.nome))
          this.errore(`"${expr.nome}" è una funzione: chiamala con le parentesi, esempio ${expr.nome}(...)`, expr);
        this.errore(`la variabile "${expr.nome}" non esiste: l'hai creata prima di usarla?`, expr);
        break;
      }
      case 'lista': {
        if (!expr.elementi.length) return 'lista[sconosciuto]';
        let elemento = this.tipoDi(expr.elementi[0], ambiente, contesto);
        for (const e of expr.elementi.slice(1)) {
          const t = this.tipoDi(e, ambiente, contesto);
          const unito = unifica(elemento, t);
          if (!unito)
            this.errore(`lista con tipi misti (${elemento} e ${t}): in Dante una lista ha un solo tipo`, expr);
          elemento = unito;
        }
        expr.tipoElemento = elemento;
        return `lista[${elemento}]`;
      }
      case 'chiedi': return 'testo';
      case 'indice': {
        const t = this.tipoDi(expr.lista, ambiente, contesto);
        const ti = this.tipoDi(expr.indice, ambiente, contesto);
        if (ti !== 'numero')
          this.errore(`l'indice di una lista deve essere un numero, non ${ti}`, expr.indice);
        if (eLista(t)) return dentroLista(t);
        if (t === 'testo') return 'testo';
        if (eForse(t))
          this.errore(`questo valore è "${t}": potrebbe essere niente. Controllalo prima con "se x != niente { ... }"`, expr);
        this.errore(`puoi prendere un elemento solo da una lista o un testo, non da ${t}`, expr);
        break;
      }
      case 'unaria': {
        const t = this.tipoDi(expr.expr, ambiente, contesto);
        if (expr.op === 'non') {
          if (t !== 'booleano') this.errore(`"non" vuole un booleano, non ${t}`, expr);
          return 'booleano';
        }
        if (t !== 'numero') this.errore(`non posso cambiare segno a ${t}`, expr);
        return 'numero';
      }
      case 'binaria': {
        if (expr.op === 'e' || expr.op === 'o') {
          const sx = this.tipoDi(expr.sx, ambiente, contesto);
          const ambDx = copiaAmbiente(ambiente);
          this.restringi(expr.sx, ambDx, expr.op === 'e');
          const dx = this.tipoDi(expr.dx, ambDx, contesto);
          if (sx !== 'booleano' || dx !== 'booleano')
            this.errore(`"${expr.op}" collega valori booleani, non ${sx} e ${dx}`, expr);
          return 'booleano';
        }
        const sx = this.tipoDi(expr.sx, ambiente, contesto);
        const dx = this.tipoDi(expr.dx, ambiente, contesto);
        return this.tipoBinaria(expr.op, sx, dx, expr);
      }
      case 'chiamata': return this.tipoChiamata(expr, ambiente, contesto);
    }
    return 'sconosciuto';
  }
  tipoBinaria(op, sx, dx, nodo) {
    if (op === '==' || op === '!=') {
      const ok = sx === dx || sx === 'niente' || dx === 'niente' ||
        (eForse(sx) && compatibile(sx, dx)) || (eForse(dx) && compatibile(dx, sx)) ||
        (eLista(sx) && eLista(dx) && compatibile(sx, dx));
      if (!ok) this.errore(`non posso confrontare ${sx} con ${dx}: tipi diversi`, nodo);
      return 'booleano';
    }
    if (eForse(sx) || eForse(dx) || sx === 'niente' || dx === 'niente') {
      const colpevole = eForse(sx) ? sx : eForse(dx) ? dx : 'niente';
      this.errore(`questo valore è "${colpevole}": potrebbe essere niente. Controllalo prima con "se x != niente { ... }" oppure usa oppure(x, valore_di_riserva)`, nodo);
    }
    if (op === '+') {
      if (sx === 'numero' && dx === 'numero') return 'numero';
      if ((sx === 'testo' && (dx === 'testo' || dx === 'numero')) ||
          (sx === 'numero' && dx === 'testo')) return 'testo';
      this.errore(`non posso sommare ${sx} e ${dx}: il + unisce numeri, oppure testi (un numero si unisce a un testo; per gli altri tipi usa testo(...))`, nodo);
    }
    if (['>', '<', '>=', '<='].includes(op)) {
      if (!((sx === 'numero' && dx === 'numero') || (sx === 'testo' && dx === 'testo')))
        this.errore(`non posso confrontare ${sx} con ${dx}: i confronti di ordine vogliono due numeri o due testi`, nodo);
      return 'booleano';
    }
    if (sx !== 'numero' || dx !== 'numero')
      this.errore(`l'operazione "${op}" vuole numeri, non ${sx} e ${dx}`, nodo);
    return 'numero';
  }
  tipoChiamata(expr, ambiente, contesto) {
    const tipiArg = expr.argomenti.map((a) => this.tipoDi(a, ambiente, contesto));
    const nome = expr.nome;
    const arity = (n) => {
      if (tipiArg.length !== n)
        this.errore(`la funzione "${nome}" vuole ${n} argomenti, ne hai dati ${tipiArg.length}`, expr);
    };
    if (INCORPORATE.includes(nome)) {
      switch (nome) {
        case 'lunghezza':
          arity(1);
          if (!eLista(tipiArg[0]) && tipiArg[0] !== 'testo')
            this.errore(`lunghezza() vuole una lista o un testo, non ${tipiArg[0]}`, expr);
          return 'numero';
        case 'aggiungi': {
          arity(2);
          if (!eLista(tipiArg[0]))
            this.errore(`aggiungi() vuole una lista come primo argomento, non ${tipiArg[0]}`, expr);
          const elemento = dentroLista(tipiArg[0]);
          if (elemento !== 'sconosciuto' && !compatibile(elemento, tipiArg[1]))
            this.errore(`la lista è di tipo ${tipiArg[0]}, non puoi aggiungerci un ${tipiArg[1]}`, expr);
          if (elemento === 'sconosciuto' && expr.argomenti[0].tipo === 'nome' &&
              ambiente.get(expr.argomenti[0].nome) === 'lista[sconosciuto]')
            ambiente.set(expr.argomenti[0].nome, `lista[${tipiArg[1]}]`);
          return elemento === 'sconosciuto' ? `lista[${tipiArg[1]}]` : tipiArg[0];
        }
        case 'numero':
          arity(1);
          if (tipiArg[0] !== 'testo' && tipiArg[0] !== 'numero')
            this.errore(`numero() converte un testo in numero, non ${tipiArg[0]}`, expr);
          return 'numero';
        case 'testo':
          arity(1);
          if (!['numero', 'testo', 'booleano'].includes(tipiArg[0]))
            this.errore(`testo() converte numero, testo o booleano, non ${tipiArg[0]}`, expr);
          return 'testo';
        case 'casuale':
          arity(2);
          if (tipiArg[0] !== 'numero' || tipiArg[1] !== 'numero')
            this.errore(`casuale() vuole due numeri (minimo e massimo), non ${tipiArg[0]} e ${tipiArg[1]}`, expr);
          return 'numero';
        case 'arrotonda':
          arity(1);
          if (tipiArg[0] !== 'numero')
            this.errore(`arrotonda() vuole un numero, non ${tipiArg[0]}`, expr);
          return 'numero';
        case 'oppure': {
          arity(2);
          if (tipiArg[0] === 'niente') return tipiArg[1];
          if (!eForse(tipiArg[0]))
            this.errore(`oppure() vuole un valore "forse ..." come primo argomento, non ${tipiArg[0]}`, expr);
          if (!compatibile(dentroForse(tipiArg[0]), tipiArg[1]))
            this.errore(`oppure(): la riserva deve essere ${dentroForse(tipiArg[0])}, hai dato ${tipiArg[1]}`, expr);
          return dentroForse(tipiArg[0]);
        }
      }
    }
    const firma = this.funzioni.get(nome);
    if (!firma) {
      if (ambiente.has(nome))
        this.errore(`"${nome}" è una variabile di tipo ${ambiente.get(nome)}, non una funzione`, expr);
      this.errore(`la funzione "${nome}" non esiste: l'hai definita?`, expr);
    }
    arity(firma.parametri.length);
    tipiArg.forEach((t, i) => {
      if (!compatibile(firma.parametri[i], t))
        this.errore(`argomento ${i + 1} di "${nome}": serve ${firma.parametri[i]}, hai dato ${t}`, expr);
    });
    expr.firma = firma;
    return firma.restituisce;
  }
}

function controllaTipi(sorgente, nomeFile) {
  const istruzioni = analizzaSintassi(sorgente, nomeFile);
  new ControlloreTipi().controlla(istruzioni);
  return istruzioni;
}

module.exports = {
  ControlloreTipi, controllaTipi, compatibile, unifica, raffina,
  eForse, dentroForse, eLista, dentroLista, INCORPORATE, NOMI_RISERVATI,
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
const { controllaTipi } = require('./tipi.js');

class Restituisci { constructor(valore) { this.valore = valore; } }
class Salta {}
class Fermati {}

function nomeTipo(v) {
  if (v === null) return 'niente';
  if (Array.isArray(v)) return 'lista';
  return { number: 'numero', string: 'testo', boolean: 'booleano' }[typeof v] || typeof v;
}
function inTesto(v) {
  if (v === null) return 'niente';
  if (v === true) return 'vero';
  if (v === false) return 'falso';
  if (Array.isArray(v)) return '[' + v.map(inTesto).join(', ') + ']';
  return String(v); // formato numero: stessa regola del backend C (stile JS)
}
function caratteri(testo) { return [...testo]; } // punti di codice Unicode
function confrontaTesti(a, b) {
  const ca = caratteri(a), cb = caratteri(b);
  for (let i = 0; i < Math.min(ca.length, cb.length); i++) {
    const d = ca[i].codePointAt(0) - cb[i].codePointAt(0);
    if (d) return d;
  }
  return ca.length - cb.length;
}
function uguali(sx, dx) {
  if (Array.isArray(sx) || Array.isArray(dx)) return sx === dx; // liste: identità
  return sx === dx;
}
function valorePredefinito(tipo) {
  if (!tipo || tipo.startsWith('forse ') || tipo === 'niente') return null;
  if (tipo === 'numero') return 0;
  if (tipo === 'testo') return '';
  if (tipo === 'booleano') return false;
  if (tipo.startsWith('lista[')) return [];
  return null;
}
// slot dichiarati in un corpo (assegnazioni e variabili per), con tipo noto
function raccogliSlot(istruzioni, slot = new Map()) {
  for (const istr of istruzioni) {
    if (istr.tipo === 'assegna' && istr.operatore === '=' && !slot.has(istr.nome))
      slot.set(istr.nome, istr.tipoVariabile || 'sconosciuto');
    else if (istr.tipo === 'assegna' && slot.get(istr.nome) === 'lista[sconosciuto]' && istr.tipoVariabile)
      slot.set(istr.nome, istr.tipoVariabile);
    if (istr.tipo === 'per') {
      if (!slot.has(istr.variabile)) slot.set(istr.variabile, istr.tipoElemento);
      raccogliSlot(istr.corpo, slot);
    }
    if (istr.tipo === 'se') {
      istr.rami.forEach((r) => raccogliSlot(r.corpo, slot));
      if (istr.altrimenti) raccogliSlot(istr.altrimenti, slot);
    }
    if (['mentre', 'ripeti'].includes(istr.tipo)) raccogliSlot(istr.corpo, slot);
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

const LIMITE_PASSI = 2000000;
const LIMITE_PROFONDITA = 1000;

class Interprete {
  constructor(opzioni = {}) {
    this.scrivi = opzioni.scrivi || ((testo) => console.log(testo));
    this.chiedi = opzioni.chiedi || (() => '');
    this.passi = 0;
    this.profondita = 0;
    this.globale = new Ambiente(null, true);
    this.funzioni = new Map();
    this.installaIncorporate();
  }
  installaIncorporate() {
    const inc = {
      lunghezza: (x) => (Array.isArray(x) ? x.length : caratteri(x).length),
      aggiungi: (lista, elemento) => { lista.push(elemento); return lista; },
      numero: (x, nodo) => {
        if (typeof x === 'number') return x;
        const pulito = String(x).trim();
        // stessa grammatica del backend C (strtod con consumo completo)
        if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(pulito) &&
            !/^[+-]?(Infinity|inf)$/i.test(pulito))
          throw new ErroreDante(`"${inTesto(x)}" non è un numero valido`, nodo && nodo.span);
        return Number(pulito.replace(/inf(inity)?$/i, 'Infinity'));
      },
      testo: (x) => inTesto(x),
      casuale: (min, max, nodo) => {
        if (!Number.isInteger(min) || !Number.isInteger(max) || min > max)
          throw new ErroreDante(`casuale() vuole due numeri interi con minimo <= massimo, non ${inTesto(min)} e ${inTesto(max)}`, nodo && nodo.span);
        return Math.floor(Math.random() * (max - min + 1)) + min;
      },
      arrotonda: (x) => Math.round(x),
      oppure: (x, alternativa) => (x === null ? alternativa : x),
    };
    this.incorporate = inc;
  }
  passo(nodo) {
    if (++this.passi > LIMITE_PASSI)
      throw new ErroreDante('il programma gira da troppo tempo: forse un ciclo non finisce mai?', nodo && nodo.span);
  }
  eseguiIstruzioni(istruzioni) {
    for (const istr of istruzioni) if (istr.tipo === 'funzione') this.funzioni.set(istr.nome, istr);
    // globali pre-dichiarate con valore predefinito del loro tipo
    for (const [nome, tipo] of raccogliSlot(istruzioni.filter((i) => i.tipo !== 'funzione')))
      if (!this.globale.valori.has(nome)) this.globale.definisci(nome, valorePredefinito(tipo));
    this.eseguiBlocco(istruzioni, this.globale);
  }
  eseguiBlocco(istruzioni, ambiente) {
    for (const istr of istruzioni) this.eseguiIstruzione(istr, ambiente);
  }
  eseguiIstruzione(istr, ambiente) {
    this.passo(istr);
    switch (istr.tipo) {
      case 'scrivi':
        this.scrivi(istr.argomenti.map((a) => inTesto(this.valuta(a, ambiente))).join(' '));
        break;
      case 'assegna': {
        let valore = this.valuta(istr.valore, ambiente);
        if (istr.operatore !== '=')
          valore = this.operatoreBinario(istr.operatore[0], ambiente.leggi(istr.nome, istr), valore, istr);
        ambiente.assegna(istr.nome, valore);
        break;
      }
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
        const elementi = typeof lista === 'string' ? caratteri(lista) : null;
        // lista: iterazione "viva", gli aggiungi durante il ciclo si vedono
        for (let i = 0; i < (elementi ? elementi.length : lista.length); i++) {
          this.passo(istr);
          ambiente.assegna(istr.variabile, elementi ? elementi[i] : lista[i]);
          try { this.eseguiBlocco(istr.corpo, ambiente); }
          catch (e) { if (e instanceof Salta) continue; if (e instanceof Fermati) break; throw e; }
        }
        break;
      }
      case 'funzione': break; // già registrata: definizione a primo livello
      case 'restituisci':
        throw new Restituisci(istr.valore ? this.valuta(istr.valore, ambiente) : null);
      case 'salta': throw new Salta();
      case 'fermati': throw new Fermati();
      case 'espressione': this.valuta(istr.expr, ambiente); break;
    }
  }
  valuta(expr, ambiente) {
    switch (expr.tipo) {
      case 'letterale': return expr.valore;
      case 'nome': return ambiente.leggi(expr.nome, expr);
      case 'lista': return expr.elementi.map((e) => this.valuta(e, ambiente));
      case 'chiedi': return this.chiedi(expr.domanda);
      case 'indice': {
        const lista = this.valuta(expr.lista, ambiente);
        const indice = this.valuta(expr.indice, ambiente);
        const elementi = typeof lista === 'string' ? caratteri(lista) : lista;
        if (!Number.isInteger(indice) || indice < 0 || indice >= elementi.length)
          throw new ErroreDante(`indice ${inTesto(indice)} fuori dalla lista (ha ${elementi.length} elementi, da 0 a ${elementi.length - 1})`, expr.span);
        return elementi[indice];
      }
      case 'unaria': {
        const v = this.valuta(expr.expr, ambiente);
        return expr.op === 'non' ? v !== true : -v;
      }
      case 'binaria': {
        if (expr.op === 'e')
          return this.valuta(expr.sx, ambiente) === true && this.valuta(expr.dx, ambiente) === true;
        if (expr.op === 'o')
          return this.valuta(expr.sx, ambiente) === true || this.valuta(expr.dx, ambiente) === true;
        return this.operatoreBinario(expr.op, this.valuta(expr.sx, ambiente), this.valuta(expr.dx, ambiente), expr);
      }
      case 'chiamata': {
        const argomenti = expr.argomenti.map((a) => this.valuta(a, ambiente));
        if (this.incorporate[expr.nome]) return this.incorporate[expr.nome](...argomenti, expr);
        const fn = this.funzioni.get(expr.nome);
        if (!fn) throw new ErroreDante(`la funzione "${expr.nome}" non esiste: l'hai definita?`, expr.span);
        if (++this.profondita > LIMITE_PROFONDITA) {
          this.profondita--;
          throw new ErroreDante(`troppe chiamate annidate (oltre ${LIMITE_PROFONDITA}): forse una funzione chiama se stessa senza fermarsi?`, expr.span);
        }
        const locale = new Ambiente(this.globale, true);
        fn.parametri.forEach((p, i) => locale.definisci(p.nome, argomenti[i]));
        for (const [nome, tipo] of raccogliSlot(fn.corpo))
          if (!locale.valori.has(nome)) locale.definisci(nome, valorePredefinito(tipo));
        try { this.eseguiBlocco(fn.corpo, locale); }
        catch (e) { if (e instanceof Restituisci) return e.valore; throw e; }
        finally { this.profondita--; }
        return null;
      }
    }
    throw new ErroreDante('espressione non riconosciuta', expr.span);
  }
  operatoreBinario(op, sx, dx, nodo) {
    const span = nodo && nodo.span;
    if (op === '==') return uguali(sx, dx);
    if (op === '!=') return !uguali(sx, dx);
    if (op === '+') {
      if (typeof sx === 'string' || typeof dx === 'string') return inTesto(sx) + inTesto(dx);
      return sx + dx;
    }
    if (['>', '<', '>=', '<='].includes(op)) {
      const c = typeof sx === 'string' ? confrontaTesti(sx, dx) : sx < dx ? -1 : sx > dx ? 1 : 0;
      return { '>': c > 0, '<': c < 0, '>=': c >= 0, '<=': c <= 0 }[op];
    }
    if ((op === '/' || op === '%') && dx === 0)
      throw new ErroreDante(op === '/' ? 'divisione per zero: non si può dividere per 0' : 'resto per zero: non si può dividere per 0', span);
    return { '-': sx - dx, '*': sx * dx, '/': sx / dx, '%': sx % dx }[op];
  }
}

function eseguiDante(sorgente, opzioni = {}) {
  const righe = [];
  const istruzioni = controllaTipi(sorgente, opzioni.nomeFile);
  const interprete = new Interprete({
    scrivi: opzioni.scrivi || ((t) => righe.push(t)),
    chiedi: opzioni.chiedi || (() => ''),
  });
  interprete.eseguiIstruzioni(istruzioni);
  return righe;
}

module.exports = {
  Interprete, eseguiDante, inTesto, nomeTipo, valorePredefinito, raccogliSlot,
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
const { controllaTipi, eForse, dentroForse, eLista, dentroLista, compatibile, INCORPORATE } = require('./tipi.js');
const { raccogliSlot, valorePredefinito } = require('./interprete.js');

const OPS_BINARIE = {
  '+': 'somma', '-': 'sottrai', '*': 'moltiplica', '/': 'dividi', '%': 'modulo',
  '==': 'uguale', '!=': 'diverso', '>': 'maggiore', '<': 'minore',
  '>=': 'maggiore_uguale', '<=': 'minore_uguale',
};

class GeneratoreFunzione {
  constructor(nome, parametri, tipoRestituito, locali, globali, firme, principale, span) {
    this.nome = nome; this.parametri = parametri; this.tipoRestituito = tipoRestituito;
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
      // es. slot lista[sconosciuto] raffinata da aggiungi: copia tipizzata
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
  // rende esplicita la conversione verso il tipo atteso (forse, lista vuota)
  converti(valore, atteso, span) {
    if (!atteso || valore.tipo === atteso) return valore;
    if (eForse(atteso) && valore.tipo === dentroForse(atteso))
      return { temp: this.emetti('crea_forse', { operandi: [valore.temp], tipiOperandi: [valore.tipo], tipo: atteso, span }), tipo: atteso };
    if (eForse(atteso) && valore.tipo === 'niente')
      return this.costante(null, atteso, span);
    if (eLista(atteso) && valore.tipo === 'lista[sconosciuto]')
      return { temp: this.emetti('copia', { operandi: [valore.temp], tipiOperandi: [valore.tipo], tipo: atteso, span }), tipo: atteso };
    return valore;
  }
  ambitoDi(nome) { return this.principale ? 'globale' : 'locale'; }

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
        const valori = istr.argomenti.map((a) => this.espressione(a));
        this.emetti('stampa', {
          operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo), span,
        });
        break;
      }
      case 'assegna': {
        let valore = this.espressione(istr.valore);
        if (istr.operatore !== '=') {
          const attuale = this.leggi(istr.nome, istr.tipoVista || istr.tipoVariabile, span);
          valore = this.binaria(istr.operatore[0], attuale, valore, istr);
        }
        valore = this.converti(valore, istr.tipoVariabile, span);
        this.scriviSlot(istr.nome, this.ambitoDi(istr.nome), valore, span);
        break;
      }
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
        const lista = this.espressione(istr.lista);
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
      case 'funzione': break;
    }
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
        const elemento = expr.elementi.length ? expr.tipoElemento : 'sconosciuto';
        const valori = expr.elementi.map((e) => this.converti(this.espressione(e), elemento, span));
        return {
          temp: this.emetti('lista', {
            operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo),
            tipo: expr.tipoInferito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'indice': {
        const lista = this.espressione(expr.lista);
        const indice = this.espressione(expr.indice);
        return {
          temp: this.emetti('indice', {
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
        const sx = this.espressione(expr.sx);
        const dx = this.espressione(expr.dx);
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
    if (INCORPORATE.includes(nome)) {
      const argomenti = expr.argomenti.map((a) => this.espressione(a));
      const op = { lunghezza: 'lunghezza', aggiungi: 'aggiungi', numero: 'converti_numero',
        testo: 'converti_testo', casuale: 'casuale', arrotonda: 'arrotonda', oppure: 'oppure' }[nome];
      let args = argomenti;
      if (nome === 'aggiungi' && argomenti[0].tipo === 'lista[sconosciuto]')
        args = [this.converti(argomenti[0], expr.tipoInferito, span), argomenti[1]];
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
    const argomenti = expr.argomenti.map((a, i) => this.converti(this.espressione(a), firma.parametri[i], span));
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
        const v = this.costante(valorePredefinito(this.tipoRestituito), this.tipoRestituito, this.span);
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
      istr.firma.restituisce, locali, globali, firme, false, istr.span);
    for (const [nome, tipo] of locali)
      if (!istr.parametri.some((p) => p.nome === nome))
        gen.scriviSlot(nome, 'locale', gen.costante(valorePredefinito(tipo), tipo, istr.span), istr.span);
    gen.blocco(istr.corpo);
    funzioni.push(gen.chiudi());
  }
  const genMain = new GeneratoreFunzione('principale', [], 'niente', new Map(), globali, firme, true, null);
  for (const [nome, tipo] of globali)
    genMain.scriviSlot(nome, 'globale', genMain.costante(valorePredefinito(tipo), tipo, null), null);
  genMain.blocco(corpoPrincipale);
  funzioni.push(genMain.chiudi());
  return {
    funzioni,
    globali: [...globali.entries()].map(([nome, tipo]) => ({ nome, tipo })),
  };
}

function generaIR(sorgente, nomeFile) {
  const programma = abbassaProgramma(controllaTipi(sorgente, nomeFile));
  verificaIR(programma);
  return programma;
}

// ---------- Verificatore IR ----------
function tipoValidoIR(t) {
  if (['numero', 'testo', 'booleano', 'niente', 'sconosciuto'].includes(t)) return true;
  if (eForse(t)) return dentroForse(t) !== 'niente' && !eForse(dentroForse(t)) && tipoValidoIR(dentroForse(t));
  if (eLista(t)) return tipoValidoIR(dentroLista(t));
  return false;
}
function verificaIR(programma) {
  const errore = (msg, span) => { throw new ErroreDante(`IR non valida: ${msg}`, span || null); };
  if (!programma || !Array.isArray(programma.funzioni) || !programma.funzioni.length)
    errore('nessuna funzione');
  const firme = new Map();
  for (const fn of programma.funzioni) {
    if (firme.has(fn.nome)) errore(`funzione "${fn.nome}" duplicata`, fn.span);
    firme.set(fn.nome, fn);
  }
  if (![...firme.values()].some((f) => f.principale)) errore('manca la funzione principale');
  const globali = new Map();
  for (const g of programma.globali || []) {
    if (globali.has(g.nome)) errore(`variabile globale "${g.nome}" duplicata`);
    if (!tipoValidoIR(g.tipo)) errore(`tipo globale non valido "${g.tipo}"`);
    globali.set(g.nome, g.tipo);
  }
  for (const fn of programma.funzioni) verificaFunzione(fn, firme, globali, errore);
  return true;
}
function verificaFunzione(fn, firme, globali, errore) {
  if (!tipoValidoIR(fn.tipoRestituito)) errore(`tipo restituito non valido in "${fn.nome}"`, fn.span);
  const locali = new Map();
  for (const l of fn.locali) {
    if (locali.has(l.nome)) errore(`slot locale "${l.nome}" duplicato in "${fn.nome}"`, fn.span);
    if (!tipoValidoIR(l.tipo)) errore(`tipo locale non valido "${l.tipo}"`, fn.span);
    locali.set(l.nome, l.tipo);
  }
  for (const p of fn.parametri)
    if (!locali.has(p.nome)) errore(`parametro "${p.nome}" senza slot locale in "${fn.nome}"`, fn.span);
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
      verificaIstruzione(istr, { fn, firme, globali, locali, usa, errore });
      if (istr.risultato) {
        if (definiti.has(istr.risultato)) errore(`temporaneo ${istr.risultato} definito due volte`, istr.span);
        definiti.add(istr.risultato);
        tipiTemp.set(istr.risultato, istr.tipo);
      }
    }
    const t = blocco.terminatore;
    if (t.tipo === 'salto') {
      if (!nomiBlocchi.has(t.destinazione)) errore(`salto a blocco inesistente "${t.destinazione}"`, t.span);
    } else if (t.tipo === 'salto_se') {
      if (usa(t.condizione, t.span) !== 'booleano') errore('salto_se con condizione non booleana', t.span);
      for (const d of [t.vero, t.falso])
        if (!nomiBlocchi.has(d)) errore(`salto_se a blocco inesistente "${d}"`, t.span);
    } else if (t.tipo === 'restituisci') {
      if (fn.principale) errore('restituisci nella funzione principale', t.span);
      if (fn.tipoRestituito === 'niente') {
        if (t.valore) errore(`"${fn.nome}" restituisce niente ma il terminatore ha un valore`, t.span);
      } else {
        if (!t.valore) errore(`"${fn.nome}" deve restituire ${fn.tipoRestituito} ma il terminatore è vuoto`, t.span);
        const tv = usa(t.valore, t.span);
        if (tv !== fn.tipoRestituito && !compatibile(fn.tipoRestituito, tv))
          errore(`"${fn.nome}" restituisce ${tv} invece di ${fn.tipoRestituito}`, t.span);
      }
    } else if (t.tipo === 'fine') {
      if (!fn.principale) errore(`terminatore fine fuori dalla funzione principale`, t.span);
    } else errore(`terminatore sconosciuto "${t.tipo}"`, t.span);
  }
}
function verificaIstruzione(istr, ctx) {
  const { fn, firme, globali, locali, usa, errore } = ctx;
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
    if (!tipoValidoIR(istr.tipo)) errore(`operazione ${istr.op}: tipo risultato non valido "${istr.tipo}"`, istr.span);
  };
  switch (istr.op) {
    case 'costante': arity(0); risultato(); break;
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
      if (!compatibile(slot.get(istr.nome), tipi[0]) && slot.get(istr.nome) !== tipi[0])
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
            (eForse(tipi[0]) && compatibile(tipi[0], tipi[1])) ||
            (eForse(tipi[1]) && compatibile(tipi[1], tipi[0])) ||
            (eLista(tipi[0]) && eLista(tipi[1]) && compatibile(tipi[0], tipi[1]))))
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
        if (!compatibile(p.tipo, tipi[i])) errore(`argomento ${i + 1} di ${istr.nome}: ${tipi[i]} invece di ${p.tipo}`, istr.span);
      });
      risultato(firma.tipoRestituito);
      break;
    }
    case 'lunghezza':
      arity(1); risultato('numero');
      if (!eLista(tipi[0]) && tipi[0] !== 'testo') errore('lunghezza vuole lista o testo', istr.span);
      break;
    case 'aggiungi':
      arity(2); risultato();
      if (!eLista(tipi[0]) || istr.tipo !== tipi[0]) errore('aggiungi vuole una lista e restituisce la stessa lista', istr.span);
      if (dentroLista(tipi[0]) !== 'sconosciuto' && !compatibile(dentroLista(tipi[0]), tipi[1]))
        errore(`aggiungi di ${tipi[1]} in ${tipi[0]}`, istr.span);
      break;
    case 'converti_numero':
      arity(1); risultato('numero');
      if (tipi[0] !== 'testo' && tipi[0] !== 'numero') errore('converti_numero vuole testo o numero', istr.span);
      break;
    case 'converti_testo':
      arity(1); risultato('testo');
      if (!['numero', 'testo', 'booleano'].includes(tipi[0])) errore('converti_testo vuole numero, testo o booleano', istr.span);
      break;
    case 'casuale': arity(2); risultato('numero'); if (tipi.some((t) => t !== 'numero')) errore('casuale vuole numeri', istr.span); break;
    case 'arrotonda': arity(1); risultato('numero'); if (tipi[0] !== 'numero') errore('arrotonda vuole numero', istr.span); break;
    case 'oppure':
      arity(2); risultato();
      if (!eForse(tipi[0]) || istr.tipo !== dentroForse(tipi[0]) || !compatibile(istr.tipo, tipi[1]))
        errore(`oppure incoerente: ${tipi[0]}, riserva ${tipi[1]}, risultato ${istr.tipo}`, istr.span);
      break;
    case 'chiedi': arity(0); risultato('testo'); break;
    case 'lista':
      risultato();
      if (!eLista(istr.tipo)) errore('lista con tipo risultato non lista', istr.span);
      tipi.forEach((t) => {
        if (dentroLista(istr.tipo) !== 'sconosciuto' && t !== dentroLista(istr.tipo) && !compatibile(dentroLista(istr.tipo), t))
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
      if (!compatibile(istr.tipo, tipi[0]) && istr.tipo !== tipi[0]) errore(`copia incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'stampa':
      if (istr.risultato) errore('stampa non deve avere risultato', istr.span);
      if (!tipi.length) errore('stampa senza valori', istr.span);
      break;
    default: errore(`operazione IR sconosciuta "${istr.op}"`, istr.span);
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

module.exports = { generaIR, abbassaProgramma, verificaIR, stampaIR };

});
__danteDefinisci("src/backend-c.js", function (module, exports, require) {
'use strict';
// Backend C (0.4): traduce la IR verificata in C11 + runtime Dante minimo.
// Copre tutto il linguaggio di questa versione, liste incluse.
// ABI: vedi docs/ABI.md. In breve ogni valore Dante è una struct DanteValore
// passata per valore; testo e lista sono puntatori (testo immutabile, lista
// condivisa tra alias), forse contiene un puntatore al valore presente.
const { generaIR, verificaIR } = require('./ir.js');

const RUNTIME_C = String.raw`
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <time.h>
#include <ctype.h>
#if defined(__GNUC__) || defined(__clang__)
#define DANTE_RUNTIME static __attribute__((unused))
#define DANTE_MAI_USATA __attribute__((unused))
#else
#define DANTE_RUNTIME static
#define DANTE_MAI_USATA
#endif

typedef struct DanteValore DanteValore;
typedef struct {
    DanteValore* elementi;
    size_t lunghezza;
    size_t capacita;
} DanteLista;
struct DanteValore {
    int tipo;
    int presente;
    union {
        double numero;
        char* testo;
        int booleano;
        DanteLista* lista;
        DanteValore* dentro;
    } v;
};
enum { DANTE_NIENTE = 0, DANTE_NUMERO, DANTE_TESTO, DANTE_BOOLEANO, DANTE_LISTA, DANTE_FORSE };

DANTE_RUNTIME int dante_profondita = 0;

DANTE_RUNTIME void* dante_alloc(size_t n) {
    void* p = malloc(n ? n : 1);
    if (!p) { fprintf(stderr, "Errore: memoria esaurita\n"); exit(1); }
    return p;
}
DANTE_RUNTIME void dante_errore(int riga, int colonna, const char* messaggio) {
    fprintf(stderr, "Errore: Riga %d, colonna %d: %s\n", riga, colonna, messaggio);
    exit(1);
}
DANTE_RUNTIME DanteValore dante_niente(void) { DanteValore r; r.tipo = DANTE_NIENTE; r.presente = 0; r.v.numero = 0; return r; }
DANTE_RUNTIME DanteValore dante_numero(double n) { DanteValore r; r.tipo = DANTE_NUMERO; r.presente = 1; r.v.numero = n; return r; }
DANTE_RUNTIME DanteValore dante_testo(char* s) { DanteValore r; r.tipo = DANTE_TESTO; r.presente = 1; r.v.testo = s; return r; }
DANTE_RUNTIME DanteValore dante_booleano(int b) { DanteValore r; r.tipo = DANTE_BOOLEANO; r.presente = 1; r.v.booleano = b ? 1 : 0; return r; }
DANTE_RUNTIME DanteValore dante_forse(DanteValore dentro) {
    DanteValore r; r.tipo = DANTE_FORSE; r.presente = 1;
    r.v.dentro = (DanteValore*)dante_alloc(sizeof(DanteValore)); *r.v.dentro = dentro; return r;
}
DANTE_RUNTIME DanteValore dante_forse_assente(void) { DanteValore r; r.tipo = DANTE_FORSE; r.presente = 0; r.v.dentro = NULL; return r; }
DANTE_RUNTIME DanteValore dante_forse_valore(DanteValore x, int riga, int colonna) {
    if (!x.presente) dante_errore(riga, colonna, "questo valore è niente: controllalo prima con \"se x != niente { ... }\"");
    return *x.v.dentro;
}
DANTE_RUNTIME DanteValore dante_lista_vuota(void) {
    DanteLista* l = (DanteLista*)dante_alloc(sizeof(DanteLista));
    l->elementi = NULL; l->lunghezza = 0; l->capacita = 0;
    DanteValore r; r.tipo = DANTE_LISTA; r.presente = 1; r.v.lista = l; return r;
}
DANTE_RUNTIME DanteValore dante_aggiungi(DanteValore lista, DanteValore elemento) {
    DanteLista* l = lista.v.lista;
    if (l->lunghezza == l->capacita) {
        l->capacita = l->capacita ? l->capacita * 2 : 8;
        l->elementi = (DanteValore*)realloc(l->elementi, l->capacita * sizeof(DanteValore));
        if (!l->elementi) { fprintf(stderr, "Errore: memoria esaurita\n"); exit(1); }
    }
    l->elementi[l->lunghezza++] = elemento;
    return lista;
}
/* formato numero identico all'interprete (stile JS: cifra più corta che
   riletta dà lo stesso double; notazione decimale tra 1e-6 e 1e21) */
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
DANTE_RUNTIME void dante_stampa_valore(DanteValore x) {
    switch (x.tipo) {
        case DANTE_NUMERO: { char* s = dante_formatta_numero(x.v.numero); fputs(s, stdout); break; }
        case DANTE_TESTO: fputs(x.v.testo, stdout); break;
        case DANTE_BOOLEANO: fputs(x.v.booleano ? "vero" : "falso", stdout); break;
        case DANTE_LISTA:
            putchar('[');
            for (size_t i = 0; i < x.v.lista->lunghezza; i++) {
                if (i) fputs(", ", stdout);
                dante_stampa_valore(x.v.lista->elementi[i]);
            }
            putchar(']');
            break;
        case DANTE_FORSE:
            if (x.presente) dante_stampa_valore(*x.v.dentro); else fputs("niente", stdout);
            break;
        default: fputs("niente", stdout); break;
    }
}
DANTE_RUNTIME char* dante_copia_testo(const char* s) {
    char* r = (char*)dante_alloc(strlen(s) + 1); strcpy(r, s); return r;
}
DANTE_RUNTIME DanteValore dante_concatena(DanteValore a, DanteValore b) {
    const char* sa = a.tipo == DANTE_TESTO ? a.v.testo : dante_formatta_numero(a.v.numero);
    const char* sb = b.tipo == DANTE_TESTO ? b.v.testo : dante_formatta_numero(b.v.numero);
    char* r = (char*)dante_alloc(strlen(sa) + strlen(sb) + 1);
    strcpy(r, sa); strcat(r, sb);
    return dante_testo(r);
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
    if (x.tipo == DANTE_LISTA) return (double)x.v.lista->lunghezza;
    double n = 0; const char* p = x.v.testo;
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
DANTE_RUNTIME int dante_uguali(DanteValore a, DanteValore b) {
    if (a.tipo == DANTE_FORSE || b.tipo == DANTE_FORSE) {
        if (a.tipo == DANTE_FORSE && b.tipo == DANTE_FORSE)
            return a.presente == b.presente && (!a.presente || dante_uguali(*a.v.dentro, *b.v.dentro));
        DanteValore f = a.tipo == DANTE_FORSE ? a : b;
        DanteValore altro = a.tipo == DANTE_FORSE ? b : a;
        if (altro.tipo == DANTE_NIENTE) return !f.presente;
        return f.presente && dante_uguali(*f.v.dentro, altro);
    }
    if (a.tipo != b.tipo) return 0;
    switch (a.tipo) {
        case DANTE_NUMERO: return a.v.numero == b.v.numero;
        case DANTE_TESTO: return strcmp(a.v.testo, b.v.testo) == 0;
        case DANTE_BOOLEANO: return a.v.booleano == b.v.booleano;
        case DANTE_LISTA: return a.v.lista == b.v.lista;
        default: return 1;
    }
}
DANTE_RUNTIME DanteValore dante_indice(DanteValore x, DanteValore indice, int riga, int colonna) {
    double i = indice.v.numero;
    double lunghezza = dante_lunghezza(x);
    if (!(i == floor(i)) || i < 0 || i >= lunghezza) {
        char* si = dante_formatta_numero(i);
        fprintf(stderr, "Errore: Riga %d, colonna %d: indice %s fuori dalla lista (ha %d elementi, da 0 a %d)\n",
                riga, colonna, si, (int)lunghezza, (int)lunghezza - 1);
        exit(1);
    }
    if (x.tipo == DANTE_LISTA) return x.v.lista->elementi[(size_t)i];
    const char* p = x.v.testo;
    for (long n = 0; n < (long)i; n++) dante_prossimo_carattere(&p);
    const char* fine = p;
    dante_prossimo_carattere(&fine);
    char* r = (char*)dante_alloc((size_t)(fine - p) + 1);
    memcpy(r, p, (size_t)(fine - p)); r[fine - p] = '\0';
    return dante_testo(r);
}
DANTE_RUNTIME DanteValore dante_dividi(DanteValore a, DanteValore b, int riga, int colonna) {
    if (b.v.numero == 0) dante_errore(riga, colonna, "divisione per zero: non si può dividere per 0");
    return dante_numero(a.v.numero / b.v.numero);
}
DANTE_RUNTIME DanteValore dante_modulo(DanteValore a, DanteValore b, int riga, int colonna) {
    if (b.v.numero == 0) dante_errore(riga, colonna, "resto per zero: non si può dividere per 0");
    return dante_numero(fmod(a.v.numero, b.v.numero));
}
DANTE_RUNTIME DanteValore dante_converti_numero(DanteValore x, int riga, int colonna) {
    if (x.tipo == DANTE_NUMERO) return x;
    const char* s = x.v.testo;
    while (isspace((unsigned char)*s)) s++;
    const char* p = s;
    if (*p == '+' || *p == '-') p++;
    int valido = *p && !(p[0] == '0' && (p[1] == 'x' || p[1] == 'X'));
    char* fine = NULL;
    double n = valido ? strtod(s, &fine) : 0;
    if (valido) { while (fine && isspace((unsigned char)*fine)) fine++; }
    if (!valido || !fine || *fine || fine == s) {
        fprintf(stderr, "Errore: Riga %d, colonna %d: \"%s\" non è un numero valido\n", riga, colonna, x.v.testo);
        exit(1);
    }
    return dante_numero(n);
}
DANTE_RUNTIME DanteValore dante_converti_testo(DanteValore x) {
    if (x.tipo == DANTE_TESTO) return x;
    if (x.tipo == DANTE_BOOLEANO) return dante_testo(dante_copia_testo(x.v.booleano ? "vero" : "falso"));
    return dante_testo(dante_formatta_numero(x.v.numero));
}
DANTE_RUNTIME DanteValore dante_casuale(DanteValore min, DanteValore max, int riga, int colonna) {
    double a = min.v.numero, b = max.v.numero;
    if (!(a == floor(a)) || !(b == floor(b)) || a > b) {
        char* sa = dante_formatta_numero(a); char* sb = dante_formatta_numero(b);
        fprintf(stderr, "Errore: Riga %d, colonna %d: casuale() vuole due numeri interi con minimo <= massimo, non %s e %s\n",
                riga, colonna, sa, sb);
        exit(1);
    }
    double intervallo = b - a + 1;
    double r = intervallo <= 2147483647.0
        ? (double)(rand() % (long)intervallo)
        : floor(((double)rand() / ((double)RAND_MAX + 1.0)) * intervallo);
    return dante_numero(a + r);
}
DANTE_RUNTIME DanteValore dante_arrotonda(DanteValore x) {
    double f = floor(x.v.numero);
    return dante_numero(x.v.numero - f >= 0.5 ? f + 1 : f);
}
DANTE_RUNTIME DanteValore dante_chiedi(const char* domanda) {
    if (domanda[0]) { printf("%s ", domanda); fflush(stdout); }
    size_t capacita = 128, lunghezza = 0;
    char* r = (char*)dante_alloc(capacita);
    int c;
    while ((c = getchar()) != EOF && c != '\n') {
        if (lunghezza + 1 >= capacita) {
            capacita *= 2;
            r = (char*)realloc(r, capacita);
            if (!r) { fprintf(stderr, "Errore: memoria esaurita\n"); exit(1); }
        }
        r[lunghezza++] = (char)c;
    }
    if (lunghezza && r[lunghezza - 1] == '\r') lunghezza--;
    r[lunghezza] = '\0';
    return dante_testo(r);
}
DANTE_RUNTIME void dante_controlla_profondita(int riga, int colonna) {
    if (++dante_profondita > 1000)
        dante_errore(riga, colonna, "troppe chiamate annidate (oltre 1000): forse una funzione chiama se stessa senza fermarsi?");
}
`;

function nomeC(prefisso, nome) {
  let out = prefisso;
  for (const ch of nome) {
    if (/[A-Za-z0-9_]/.test(ch)) out += ch;
    else out += `_u${ch.codePointAt(0).toString(16)}_`;
  }
  return out;
}
const tempC = (t) => t.replace('%', '');
function posizione(span) {
  return span ? [span.riga || 1, span.colonna || 1] : [1, 1];
}
function costanteC(istr) {
  const v = istr.valore;
  if (v === null) return istr.tipo && istr.tipo.startsWith('forse ') ? 'dante_forse_assente()' : 'dante_niente()';
  if (typeof v === 'string') return `dante_testo(dante_copia_testo(${JSON.stringify(v)}))`;
  if (typeof v === 'boolean') return `dante_booleano(${v ? 1 : 0})`;
  if (Array.isArray(v)) return 'dante_lista_vuota()';
  if (Number.isNaN(v)) return 'dante_numero(NAN)';
  if (!Number.isFinite(v)) return `dante_numero(${v > 0 ? 'INFINITY' : '-INFINITY'})`;
  return `dante_numero(${String(v)})`;
}

function istruzioneC(istr, pad) {
  const [riga, colonna] = posizione(istr.span);
  const ops = istr.operandi.map(tempC);
  const decl = (expr) => `${pad}DanteValore ${tempC(istr.risultato)} DANTE_MAI_USATA = ${expr};`;
  switch (istr.op) {
    case 'costante': return decl(costanteC(istr));
    case 'leggi_variabile':
      return decl(istr.ambito === 'globale' ? nomeC('dg_', istr.nome) : nomeC('dv_', istr.nome));
    case 'scrivi_variabile':
      return `${pad}${istr.ambito === 'globale' ? nomeC('dg_', istr.nome) : nomeC('dv_', istr.nome)} = ${ops[0]};`;
    case 'somma': return decl(`dante_numero(${ops[0]}.v.numero + ${ops[1]}.v.numero)`);
    case 'sottrai': return decl(`dante_numero(${ops[0]}.v.numero - ${ops[1]}.v.numero)`);
    case 'moltiplica': return decl(`dante_numero(${ops[0]}.v.numero * ${ops[1]}.v.numero)`);
    case 'dividi': return decl(`dante_dividi(${ops[0]}, ${ops[1]}, ${riga}, ${colonna})`);
    case 'modulo': return decl(`dante_modulo(${ops[0]}, ${ops[1]}, ${riga}, ${colonna})`);
    case 'concatena': return decl(`dante_concatena(${ops[0]}, ${ops[1]})`);
    case 'uguale': return decl(`dante_booleano(dante_uguali(${ops[0]}, ${ops[1]}))`);
    case 'diverso': return decl(`dante_booleano(!dante_uguali(${ops[0]}, ${ops[1]}))`);
    case 'maggiore': case 'minore': case 'maggiore_uguale': case 'minore_uguale': {
      const segno = { maggiore: '>', minore: '<', maggiore_uguale: '>=', minore_uguale: '<=' }[istr.op];
      const confronto = istr.tipiOperandi[0] === 'testo'
        ? `dante_confronta_testi(${ops[0]}.v.testo, ${ops[1]}.v.testo) ${segno} 0`
        : `${ops[0]}.v.numero ${segno} ${ops[1]}.v.numero`;
      return decl(`dante_booleano(${confronto})`);
    }
    case 'nega': return decl(`dante_numero(-${ops[0]}.v.numero)`);
    case 'non': return decl(`dante_booleano(!${ops[0]}.v.booleano)`);
    case 'chiamata':
      return [
        `${pad}dante_controlla_profondita(${riga}, ${colonna});`,
        decl(`${nomeC('df_', istr.nome)}(${ops.join(', ')})`),
        `${pad}dante_profondita--;`,
      ].join('\n');
    case 'lunghezza': return decl(`dante_numero(dante_lunghezza(${ops[0]}))`);
    case 'aggiungi': return decl(`dante_aggiungi(${ops[0]}, ${ops[1]})`);
    case 'converti_numero': return decl(`dante_converti_numero(${ops[0]}, ${riga}, ${colonna})`);
    case 'converti_testo': return decl(`dante_converti_testo(${ops[0]})`);
    case 'casuale': return decl(`dante_casuale(${ops[0]}, ${ops[1]}, ${riga}, ${colonna})`);
    case 'arrotonda': return decl(`dante_arrotonda(${ops[0]})`);
    case 'oppure': return decl(`(${ops[0]}.presente ? *${ops[0]}.v.dentro : ${ops[1]})`);
    case 'chiedi': return decl(`dante_chiedi(${JSON.stringify(istr.domanda)})`);
    case 'lista': {
      const righe = [decl('dante_lista_vuota()')];
      for (const op of ops) righe.push(`${pad}dante_aggiungi(${tempC(istr.risultato)}, ${op});`);
      return righe.join('\n');
    }
    case 'indice': return decl(`dante_indice(${ops[0]}, ${ops[1]}, ${riga}, ${colonna})`);
    case 'crea_forse': return decl(`dante_forse(${ops[0]})`);
    case 'forse_presente': return decl(`dante_booleano(${ops[0]}.presente)`);
    case 'forse_valore': return decl(`dante_forse_valore(${ops[0]}, ${riga}, ${colonna})`);
    case 'copia': return decl(ops[0]);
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

function funzioneC(fn) {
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
    const init = locale.parametro ? nomeC('dp_', locale.nome) : 'dante_niente()';
    righe.push(`${pad}DanteValore ${nomeC('dv_', locale.nome)} DANTE_MAI_USATA = ${init};`);
  }
  for (const blocco of fn.blocchi) {
    if (destinazioni.has(blocco.nome)) righe.push(`${blocco.nome.replace(/\./g, '_')}:;`);
    for (const istr of blocco.istruzioni) righe.push(istruzioneC(istr, pad));
    const t = blocco.terminatore;
    if (t.tipo === 'salto') righe.push(`${pad}goto ${t.destinazione.replace(/\./g, '_')};`);
    else if (t.tipo === 'salto_se')
      righe.push(`${pad}if (${tempC(t.condizione)}.v.booleano) goto ${t.vero.replace(/\./g, '_')}; else goto ${t.falso.replace(/\./g, '_')};`);
    else if (t.tipo === 'restituisci')
      righe.push(`${pad}return ${t.valore ? tempC(t.valore) : 'dante_niente()'};`);
    else righe.push(`${pad}return dante_niente();`);
  }
  righe.push('}');
  return righe.join('\n');
}

function generaCDaIR(programma) {
  verificaIR(programma);
  const prototipi = programma.funzioni
    .filter((fn) => !fn.principale)
    .map((fn) => `DANTE_RUNTIME DanteValore ${nomeC('df_', fn.nome)}(${fn.parametri.map((p) => `DanteValore ${nomeC('dp_', p.nome)}`).join(', ') || 'void'});`)
    .join('\n');
  const globali = programma.globali
    .map((g) => `static DanteValore ${nomeC('dg_', g.nome)}; /* ${g.tipo} */`)
    .join('\n');
  const funzioni = programma.funzioni.map(funzioneC).join('\n\n');
  return `/* Generato dal compilatore Dante (backend C, ABI in docs/ABI.md).
   Non modificare a mano: rigenera dal sorgente .dante. */
${RUNTIME_C}
${globali ? globali + '\n' : ''}${prototipi ? prototipi + '\n\n' : ''}${funzioni}

int main(void) {
    srand((unsigned)time(NULL));
    dante_principale();
    return 0;
}
`;
}

function generaC(sorgente, nomeFile) {
  return generaCDaIR(generaIR(sorgente, nomeFile));
}

module.exports = { generaC, generaCDaIR };

});
__danteDefinisci("src/cli.js", function (module, exports, require) {
'use strict';
// CLI Dante (solo Node): esegui, --controlla, --ir, --compila.
// Codici di uscita: 0 ok; 1 errore Dante o compilazione C fallita;
// 2 uso sbagliato o file sorgente non trovato.
const { ErroreDante } = require('./errori.js');
const { controllaTipi } = require('./tipi.js');
const { eseguiDante } = require('./interprete.js');
const { generaIR, stampaIR } = require('./ir.js');
const { generaC } = require('./backend-c.js');

const VERSIONE = 'Dante 0.4.0';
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

});
__danteDefinisci("src/index.js", function (module, exports, require) {
'use strict';
// Punto di ingresso pubblico di Dante (bundle dante.js, playground, test).
const { ErroreDante } = require('./errori.js');
const { tokenizza } = require('./lexer.js');
const { Parser, analizzaSintassi } = require('./parser.js');
const { ControlloreTipi, controllaTipi } = require('./tipi.js');
const { Interprete, eseguiDante } = require('./interprete.js');
const { generaIR, abbassaProgramma, verificaIR, stampaIR } = require('./ir.js');
const { generaC, generaCDaIR } = require('./backend-c.js');
const { avviaCLI, VERSIONE } = require('./cli.js');

module.exports = {
  ErroreDante, tokenizza, Parser, analizzaSintassi,
  ControlloreTipi, controllaTipi, Interprete, eseguiDante,
  generaIR, abbassaProgramma, verificaIR, stampaIR,
  generaC, generaCDaIR, avviaCLI, VERSIONE,
};

});
const __dante = __danteCarica('src/index.js');
if (typeof module !== 'undefined' && module.exports) {
  module.exports = __dante;
  if (require.main === module) __dante.avviaCLI(process.argv.slice(2));
}
if (typeof window !== 'undefined') window.Dante = __dante;

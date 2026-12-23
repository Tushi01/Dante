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

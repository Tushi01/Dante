// Dante — linguaggio di programmazione italiano. Interprete leggero, zero dipendenze.
// Funziona in Node (CLI + test) e nel browser (playground).
'use strict';

class ErroreDante extends Error {
  constructor(messaggio, riga) {
    super(riga ? `Riga ${riga}: ${messaggio}` : messaggio);
    this.riga = riga;
  }
}

// ---------- Lexer ----------
const PAROLE_CHIAVE = new Set([
  'se', 'altrimenti', 'mentre', 'ripeti', 'volte', 'per', 'in',
  'funzione', 'restituisci', 'scrivi', 'chiedi', 'vero', 'falso', 'niente', 'forse',
  'e', 'o', 'non', 'salta', 'fermati',
]);

function tokenizza(sorgente) {
  // Blocchi con graffe { } come Rust/Go: l'indentazione è solo estetica.
  // Le istruzioni finiscono a fine riga, con ; oppure davanti a }.
  const token = [];
  let i = 0, riga = 1;
  while (i < sorgente.length) {
    const c = sorgente[i];
    if (c === '\n') { token.push({ tipo: 'FINE_RIGA', riga }); riga++; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '#') { while (i < sorgente.length && sorgente[i] !== '\n') i++; continue; }
    if (c === '"') {
      let j = i + 1, valore = '';
      while (j < sorgente.length && sorgente[j] !== '"' && sorgente[j] !== '\n') {
        if (sorgente[j] === '\\' && j + 1 < sorgente.length) {
          const esc = sorgente[j + 1];
          valore += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc;
          j += 2;
        } else { valore += sorgente[j]; j++; }
      }
      if (j >= sorgente.length || sorgente[j] === '\n')
        throw new ErroreDante('testo non chiuso: manca la virgoletta finale (")', riga);
      token.push({ tipo: 'TESTO', valore, riga });
      i = j + 1; continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < sorgente.length && /[0-9.]/.test(sorgente[j])) j++;
      const num = Number(sorgente.slice(i, j));
      if (Number.isNaN(num)) throw new ErroreDante(`numero non valido: "${sorgente.slice(i, j)}"`, riga);
      token.push({ tipo: 'NUMERO', valore: num, riga });
      i = j; continue;
    }
    if (/[A-Za-zÀ-ÖØ-öø-ÿ_]/.test(c)) {
      let j = i;
      while (j < sorgente.length && /[A-Za-zÀ-ÖØ-öø-ÿ0-9_]/.test(sorgente[j])) j++;
      const parola = sorgente.slice(i, j);
      token.push(PAROLE_CHIAVE.has(parola)
        ? { tipo: parola.toUpperCase(), valore: parola, riga }
        : { tipo: 'NOME', valore: parola, riga });
      i = j; continue;
    }
    const due = sorgente.slice(i, i + 2);
    if (due === '->') { token.push({ tipo: '->', valore: '->', riga }); i += 2; continue; }
    if (['==', '!=', '>=', '<=', '+=', '-=', '*=', '/='].includes(due)) {
      token.push({ tipo: due, valore: due, riga }); i += 2; continue;
    }
    if ('+-*/%=<>(),:[]{};'.includes(c)) {
      token.push({ tipo: c, valore: c, riga }); i++; continue;
    }
    throw new ErroreDante(`carattere non riconosciuto: "${c}"`, riga);
  }
  token.push({ tipo: 'FINE', riga });
  return token;
}

// ---------- Parser ----------
class Parser {
  constructor(token) { this.token = token; this.pos = 0; }
  guarda() { return this.token[this.pos]; }
  avanza() { return this.token[this.pos++]; }
  accetta(tipo) { if (this.guarda().tipo === tipo) { this.pos++; return true; } return false; }
  aspetta(tipo, messaggio) {
    const t = this.guarda();
    if (t.tipo !== tipo) throw new ErroreDante(messaggio || `mi aspettavo "${tipo}" ma ho trovato "${t.valore || t.tipo}"`, t.riga);
    return this.avanza();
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
      throw new ErroreDante('in Dante i blocchi usano le graffe, come Rust e Go: scrivi { ... } invece dei due punti con indentazione', this.guarda().riga);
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
        return { tipo: 'scrivi', argomenti, riga: t.riga };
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
        return { tipo: 'se', rami, altrimenti, riga: t.riga };
      }
      case 'MENTRE': {
        this.avanza();
        const condizione = this.espressione();
        return { tipo: 'mentre', condizione, corpo: this.blocco(), riga: t.riga };
      }
      case 'RIPETI': {
        this.avanza();
        const volte = this.espressione();
        this.aspetta('VOLTE', 'dopo il numero scrivi "volte", esempio: ripeti 3 volte { ... }');
        return { tipo: 'ripeti', volte, corpo: this.blocco(), riga: t.riga };
      }
      case 'PER': {
        this.avanza();
        const variabile = this.aspetta('NOME', 'dopo "per" serve il nome della variabile').valore;
        this.aspetta('IN', 'manca "in", esempio: per frutto in frutta { ... }');
        const lista = this.espressione();
        return { tipo: 'per', variabile, lista, corpo: this.blocco(), riga: t.riga };
      }
      case 'FUNZIONE': {
        this.avanza();
        const nome = this.aspetta('NOME', 'dopo "funzione" serve il nome').valore;
        this.aspetta('(', 'manca la parentesi aperta dopo il nome della funzione');
        const parametri = [];
        const leggiParametro = () => {
          const nomeP = this.aspetta('NOME', 'parametro non valido').valore;
          let tipoP = null;
          if (this.accetta(':')) tipoP = this.tipo();
          parametri.push({ nome: nomeP, tipo: tipoP });
        };
        if (this.guarda().tipo !== ')') {
          leggiParametro();
          while (this.accetta(',')) leggiParametro();
        }
        this.aspetta(')', 'manca la parentesi chiusa');
        let tipoRestituito = null;
        if (this.accetta('->')) tipoRestituito = this.tipo();
        return { tipo: 'funzione', nome, parametri, tipoRestituito, corpo: this.blocco(), riga: t.riga };
      }
      case 'RESTITUISCI': {
        this.avanza();
        const valore = ['FINE_RIGA', ';', '}'].includes(this.guarda().tipo) ? null : this.espressione();
        this.fineRiga();
        return { tipo: 'restituisci', valore, riga: t.riga };
      }
      case 'SALTA': this.avanza(); this.fineRiga(); return { tipo: 'salta', riga: t.riga };
      case 'FERMATI': this.avanza(); this.fineRiga(); return { tipo: 'fermati', riga: t.riga };
      case 'NOME': {
        const nome = this.avanza().valore;
        let tipoDichiarato = null;
        if (this.guarda().tipo === ':') { this.avanza(); tipoDichiarato = this.tipo(); }
        if (['=', '+=', '-=', '*=', '/='].includes(this.guarda().tipo)) {
          const operatore = this.avanza().tipo;
          const valore = this.espressione();
          this.fineRiga();
          return { tipo: 'assegna', nome, operatore, valore, tipoDichiarato, riga: t.riga };
        }
        if (tipoDichiarato) throw new ErroreDante('dopo il tipo serve = e un valore', t.riga);
        // chiamata di funzione come istruzione
        this.pos--;
        const expr = this.espressione();
        this.fineRiga();
        return { tipo: 'espressione', expr, riga: t.riga };
      }
      default: {
        const expr = this.espressione();
        this.fineRiga();
        return { tipo: 'espressione', expr, riga: t.riga };
      }
    }
  }

  tipo() {
    let forse = false;
    if (this.accetta('FORSE')) forse = true;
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
    throw new ErroreDante(`non capisco "${this.guarda().valore || tipo}" a fine riga: vai a capo, usa ; oppure chiudi il blocco con }`, this.guarda().riga);
  }

  espressione() { return this.oLogico(); }
  oLogico() {
    let sx = this.eLogico();
    while (this.guarda().tipo === 'O') { const riga = this.avanza().riga; sx = { tipo: 'binaria', op: 'o', sx, dx: this.eLogico(), riga }; }
    return sx;
  }
  eLogico() {
    let sx = this.confronto();
    while (this.guarda().tipo === 'E') { const riga = this.avanza().riga; sx = { tipo: 'binaria', op: 'e', sx, dx: this.confronto(), riga }; }
    return sx;
  }
  confronto() {
    let sx = this.addizione();
    while (['==', '!=', '>', '<', '>=', '<='].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = { tipo: 'binaria', op: op.tipo, sx, dx: this.addizione(), riga: op.riga };
    }
    return sx;
  }
  addizione() {
    let sx = this.moltiplicazione();
    while (['+', '-'].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = { tipo: 'binaria', op: op.tipo, sx, dx: this.moltiplicazione(), riga: op.riga };
    }
    return sx;
  }
  moltiplicazione() {
    let sx = this.unaria();
    while (['*', '/', '%'].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = { tipo: 'binaria', op: op.tipo, sx, dx: this.unaria(), riga: op.riga };
    }
    return sx;
  }
  unaria() {
    const t = this.guarda();
    if (t.tipo === '-') { this.avanza(); return { tipo: 'unaria', op: '-', expr: this.unaria(), riga: t.riga }; }
    if (t.tipo === 'NON') { this.avanza(); return { tipo: 'unaria', op: 'non', expr: this.unaria(), riga: t.riga }; }
    return this.postfissa();
  }
  postfissa() {
    let expr = this.primaria();
    while (true) {
      if (this.guarda().tipo === '[') {
        const riga = this.avanza().riga;
        this.saltaSeparatori();
        const indice = this.espressione();
        this.saltaSeparatori();
        this.aspetta(']', 'manca la parentesi quadra chiusa (])');
        expr = { tipo: 'indice', lista: expr, indice, riga };
      } else if (this.guarda().tipo === '(' && expr.tipo === 'nome') {
        const riga = this.avanza().riga;
        const argomenti = [];
        this.saltaSeparatori();
        if (this.guarda().tipo !== ')') {
          argomenti.push(this.espressione());
          while (this.accetta(',')) { this.saltaSeparatori(); argomenti.push(this.espressione()); }
        }
        this.saltaSeparatori();
        this.aspetta(')', 'manca la parentesi chiusa');
        expr = { tipo: 'chiamata', nome: expr.nome, argomenti, riga };
      } else break;
    }
    return expr;
  }
  primaria() {
    const t = this.avanza();
    switch (t.tipo) {
      case 'NUMERO': case 'TESTO': return { tipo: 'letterale', valore: t.valore, riga: t.riga };
      case 'VERO': return { tipo: 'letterale', valore: true, riga: t.riga };
      case 'FALSO': return { tipo: 'letterale', valore: false, riga: t.riga };
      case 'NIENTE': return { tipo: 'letterale', valore: null, riga: t.riga };
      case 'NOME': return { tipo: 'nome', nome: t.valore, riga: t.riga };
      case 'CHIEDI': {
        const domanda = this.guarda().tipo === 'TESTO' ? this.avanza().valore : '';
        return { tipo: 'chiedi', domanda, riga: t.riga };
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
        return { tipo: 'lista', elementi, riga: t.riga };
      }
      default:
        throw new ErroreDante(`non mi aspettavo "${t.valore || t.tipo}" qui`, t.riga);
    }
  }
}

// ---------- Interprete ----------
class Restituisci { constructor(valore) { this.valore = valore; } }
class Salta {}
class Fermati {}

function nomeTipo(v) {
  if (v === null) return 'forse';
  if (Array.isArray(v)) return 'lista';
  return { number: 'numero', string: 'testo', boolean: 'vero/falso' }[typeof v] || typeof v;
}
function inTesto(v) {
  if (v === null) return 'niente';
  if (v === true) return 'vero';
  if (v === false) return 'falso';
  if (Array.isArray(v)) return '[' + v.map(inTesto).join(', ') + ']';
  return String(v);
}
function vero(v) { return v !== false && v !== null && v !== 0 && v !== ''; }

class Ambiente {
  constructor(genitore = null) { this.valori = new Map(); this.genitore = genitore; }
  definisci(nome, valore) { this.valori.set(nome, valore); }
  assegna(nome, valore) {
    if (this.valori.has(nome)) { this.valori.set(nome, valore); return; }
    if (this.genitore && this.genitore.esiste(nome)) { this.genitore.assegna(nome, valore); return; }
    this.valori.set(nome, valore);
  }
  esiste(nome) { return this.valori.has(nome) || (this.genitore ? this.genitore.esiste(nome) : false); }
  leggi(nome, riga) {
    if (this.valori.has(nome)) return this.valori.get(nome);
    if (this.genitore) return this.genitore.leggi(nome, riga);
    throw new ErroreDante(`la variabile "${nome}" non esiste: l'hai creata prima di usarla?`, riga);
  }
}

const LIMITE_PASSI = 2000000;

class Interprete {
  constructor(opzioni = {}) {
    this.scrivi = opzioni.scrivi || ((testo) => console.log(testo));
    this.chiedi = opzioni.chiedi || (() => '');
    this.passi = 0;
    this.globale = new Ambiente();
    this.installaIncorporate();
  }
  installaIncorporate() {
    const inc = {
      lunghezza: (x) => {
        if (Array.isArray(x) || typeof x === 'string') return x.length;
        throw new ErroreDante(`lunghezza() vuole una lista o un testo, non un ${nomeTipo(x)}`);
      },
      aggiungi: (lista, elemento) => {
        if (!Array.isArray(lista)) throw new ErroreDante('aggiungi() vuole una lista come primo argomento');
        lista.push(elemento); return lista;
      },
      numero: (x) => {
        const n = Number(x);
        if (Number.isNaN(n)) throw new ErroreDante(`"${inTesto(x)}" non è un numero valido`);
        return n;
      },
      testo: (x) => inTesto(x),
      casuale: (min, max) => Math.floor(Math.random() * (max - min + 1)) + min,
      arrotonda: (x) => Math.round(x),
      oppure: (x, alternativa) => (x === null ? alternativa : x),
    };
    for (const [nome, fn] of Object.entries(inc))
      this.globale.definisci(nome, { incorporata: fn });
  }
  passo(riga) {
    if (++this.passi > LIMITE_PASSI)
      throw new ErroreDante('il programma gira da troppo tempo: forse un ciclo non finisce mai?', riga);
  }
  esegui(sorgente) {
    const istruzioni = new Parser(tokenizza(sorgente)).programma();
    this.eseguiBlocco(istruzioni, this.globale);
  }
  eseguiBlocco(istruzioni, ambiente) {
    for (const istr of istruzioni) this.eseguiIstruzione(istr, ambiente);
  }
  eseguiIstruzione(istr, ambiente) {
    this.passo(istr.riga);
    switch (istr.tipo) {
      case 'scrivi':
        this.scrivi(istr.argomenti.map((a) => inTesto(this.valuta(a, ambiente))).join(' '));
        break;
      case 'assegna': {
        let valore = this.valuta(istr.valore, ambiente);
        if (istr.operatore !== '=') {
          const attuale = ambiente.leggi(istr.nome, istr.riga);
          valore = this.operatoreBinario(istr.operatore[0], attuale, valore, istr.riga);
        }
        ambiente.assegna(istr.nome, valore);
        break;
      }
      case 'se': {
        for (const ramo of istr.rami) {
          if (vero(this.valuta(ramo.condizione, ambiente))) { this.eseguiBlocco(ramo.corpo, ambiente); return; }
        }
        if (istr.altrimenti) this.eseguiBlocco(istr.altrimenti, ambiente);
        break;
      }
      case 'mentre':
        while (vero(this.valuta(istr.condizione, ambiente))) {
          this.passo(istr.riga);
          try { this.eseguiBlocco(istr.corpo, ambiente); }
          catch (e) { if (e instanceof Salta) continue; if (e instanceof Fermati) break; throw e; }
        }
        break;
      case 'ripeti': {
        const volte = this.valuta(istr.volte, ambiente);
        if (typeof volte !== 'number') throw new ErroreDante(`ripeti vuole un numero, non un ${nomeTipo(volte)}`, istr.riga);
        for (let i = 0; i < volte; i++) {
          this.passo(istr.riga);
          try { this.eseguiBlocco(istr.corpo, ambiente); }
          catch (e) { if (e instanceof Salta) continue; if (e instanceof Fermati) break; throw e; }
        }
        break;
      }
      case 'per': {
        const lista = this.valuta(istr.lista, ambiente);
        if (!Array.isArray(lista) && typeof lista !== 'string')
          throw new ErroreDante(`per...in vuole una lista, non un ${nomeTipo(lista)}`, istr.riga);
        for (const elemento of lista) {
          this.passo(istr.riga);
          ambiente.assegna(istr.variabile, elemento);
          try { this.eseguiBlocco(istr.corpo, ambiente); }
          catch (e) { if (e instanceof Salta) continue; if (e instanceof Fermati) break; throw e; }
        }
        break;
      }
      case 'funzione':
        ambiente.definisci(istr.nome, { parametri: istr.parametri, corpo: istr.corpo, ambiente });
        break;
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
      case 'nome': return ambiente.leggi(expr.nome, expr.riga);
      case 'lista': return expr.elementi.map((e) => this.valuta(e, ambiente));
      case 'chiedi': return this.chiedi(expr.domanda);
      case 'indice': {
        const lista = this.valuta(expr.lista, ambiente);
        const indice = this.valuta(expr.indice, ambiente);
        if (!Array.isArray(lista) && typeof lista !== 'string')
          throw new ErroreDante(`puoi prendere un elemento solo da una lista o un testo, non da un ${nomeTipo(lista)}`, expr.riga);
        if (typeof indice !== 'number' || indice < 0 || indice >= lista.length)
          throw new ErroreDante(`indice ${inTesto(indice)} fuori dalla lista (ha ${lista.length} elementi, da 0 a ${lista.length - 1})`, expr.riga);
        return lista[indice];
      }
      case 'unaria': {
        const v = this.valuta(expr.expr, ambiente);
        if (expr.op === 'non') return !vero(v);
        if (typeof v !== 'number') throw new ErroreDante(`non posso cambiare segno a un ${nomeTipo(v)}`, expr.riga);
        return -v;
      }
      case 'binaria': {
        if (expr.op === 'e') return vero(this.valuta(expr.sx, ambiente)) && vero(this.valuta(expr.dx, ambiente));
        if (expr.op === 'o') return vero(this.valuta(expr.sx, ambiente)) || vero(this.valuta(expr.dx, ambiente));
        return this.operatoreBinario(expr.op, this.valuta(expr.sx, ambiente), this.valuta(expr.dx, ambiente), expr.riga);
      }
      case 'chiamata': {
        const fn = ambiente.leggi(expr.nome, expr.riga);
        const argomenti = expr.argomenti.map((a) => this.valuta(a, ambiente));
        if (fn && fn.incorporata) {
          try { return fn.incorporata(...argomenti); }
          catch (e) { if (e instanceof ErroreDante && !e.riga) e.riga = expr.riga, e.message = `Riga ${expr.riga}: ${e.message}`; throw e; }
        }
        if (!fn || !fn.corpo) throw new ErroreDante(`"${expr.nome}" non è una funzione`, expr.riga);
        if (argomenti.length !== fn.parametri.length)
          throw new ErroreDante(`la funzione "${expr.nome}" vuole ${fn.parametri.length} argomenti, ne hai dati ${argomenti.length}`, expr.riga);
        const locale = new Ambiente(fn.ambiente);
        fn.parametri.forEach((p, i) => locale.definisci(p.nome, argomenti[i]));
        try { this.eseguiBlocco(fn.corpo, locale); }
        catch (e) { if (e instanceof Restituisci) return e.valore; throw e; }
        return null;
      }
    }
  }
  operatoreBinario(op, sx, dx, riga) {
    if (op === '==') return sx === dx;
    if (op === '!=') return sx !== dx;
    if (op === '+') {
      if (typeof sx === 'string' || typeof dx === 'string') return inTesto(sx) + inTesto(dx);
      if (typeof sx === 'number' && typeof dx === 'number') return sx + dx;
      throw new ErroreDante(`non posso sommare un ${nomeTipo(sx)} e un ${nomeTipo(dx)}`, riga);
    }
    if (['>', '<', '>=', '<='].includes(op)) {
      if (typeof sx !== typeof dx || (typeof sx !== 'number' && typeof sx !== 'string'))
        throw new ErroreDante(`non posso confrontare un ${nomeTipo(sx)} con un ${nomeTipo(dx)}`, riga);
      return { '>': sx > dx, '<': sx < dx, '>=': sx >= dx, '<=': sx <= dx }[op];
    }
    if (typeof sx !== 'number' || typeof dx !== 'number')
      throw new ErroreDante(`l'operazione "${op}" vuole numeri, non ${nomeTipo(sx)} e ${nomeTipo(dx)}`, riga);
    if ((op === '/' || op === '%') && dx === 0)
      throw new ErroreDante('divisione per zero: non si può dividere per 0', riga);
    return { '-': sx - dx, '*': sx * dx, '/': sx / dx, '%': sx % dx }[op];
  }
}

// ---------- Controllo dei tipi (statico, sicuro) ----------
// Tipi: numero, testo, booleano, lista[T], forse T, niente, sconosciuto.
// Niente null: un valore che può mancare è "forse T" e va controllato.
const TIPI_BASE = new Set(['numero', 'testo', 'booleano']);
const eForse = (t) => typeof t === 'string' && t.startsWith('forse ');
const dentroForse = (t) => t.slice(6);

function compatibile(atteso, ottenuto) {
  if (!atteso || !ottenuto || atteso === 'sconosciuto' || ottenuto === 'sconosciuto') return true;
  if (atteso === ottenuto) return true;
  if (eForse(atteso) && (ottenuto === 'niente' || compatibile(dentroForse(atteso), ottenuto))) return true;
  if (atteso.startsWith('lista[') && ottenuto === 'lista[sconosciuto]') return true;
  return false;
}

class ControlloreTipi {
  constructor() {
    this.funzioni = new Map();
    this.incorporate = {
      lunghezza: { parametri: ['sconosciuto'], restituisce: 'numero' },
      aggiungi: { parametri: ['sconosciuto', 'sconosciuto'], restituisce: 'sconosciuto' },
      numero: { parametri: ['sconosciuto'], restituisce: 'numero' },
      testo: { parametri: ['sconosciuto'], restituisce: 'testo' },
      casuale: { parametri: ['numero', 'numero'], restituisce: 'numero' },
      arrotonda: { parametri: ['numero'], restituisce: 'numero' },
      oppure: { parametri: ['sconosciuto', 'sconosciuto'], restituisce: 'sconosciuto' },
    };
  }
  controlla(istruzioni) {
    // prima passata: firme delle funzioni (così la ricorsione si controlla)
    for (const istr of istruzioni) if (istr.tipo === 'funzione')
      this.funzioni.set(istr.nome, {
        parametri: istr.parametri.map((p) => p.tipo || 'sconosciuto'),
        restituisce: istr.tipoRestituito || 'sconosciuto',
      });
    this.blocco(istruzioni, new Map(), null);
  }
  blocco(istruzioni, ambiente, tipoRestituitoAtteso) {
    for (const istr of istruzioni) this.istruzione(istr, ambiente, tipoRestituitoAtteso);
  }
  errore(messaggio, riga) { throw new ErroreDante(messaggio, riga); }
  istruzione(istr, ambiente, atteso) {
    switch (istr.tipo) {
      case 'scrivi': istr.argomenti.forEach((a) => this.tipoDi(a, ambiente)); break;
      case 'assegna': {
        const ottenuto = this.tipoDi(istr.valore, ambiente);
        const dichiarato = istr.tipoDichiarato;
        if (dichiarato) this.validaTipo(dichiarato, istr.riga);
        const esistente = ambiente.get(istr.nome);
        const tipoFinale = dichiarato || esistente || ottenuto;
        if (istr.operatore !== '=' && esistente && !compatibile(esistente, ottenuto))
          this.errore(`"${istr.nome}" è di tipo ${esistente}, non puoi aggiornarla con un ${ottenuto}`, istr.riga);
        if (!compatibile(tipoFinale, ottenuto))
          this.errore(`"${istr.nome}" è dichiarata ${tipoFinale} ma le assegni un ${ottenuto}: in Dante i tipi non si mescolano`, istr.riga);
        if (esistente && dichiarato && esistente !== dichiarato)
          this.errore(`"${istr.nome}" era già di tipo ${esistente}, non può diventare ${dichiarato}`, istr.riga);
        ambiente.set(istr.nome, tipoFinale);
        istr.tipoVariabile = tipoFinale;
        break;
      }
      case 'se': {
        for (const ramo of istr.rami) {
          const t = this.tipoDi(ramo.condizione, ambiente);
          if (t !== 'booleano' && t !== 'sconosciuto')
            this.errore(`la condizione di "se" deve essere vero o falso (booleano), non ${t}`, istr.riga);
          const ambRamo = new Map(ambiente);
          this.restringi(ramo.condizione, ambRamo, true);
          this.blocco(ramo.corpo, ambRamo, atteso);
          for (const [k, v] of ambRamo) if (!ambiente.has(k)) ambiente.set(k, v);
        }
        if (istr.altrimenti) {
          const ambAlt = new Map(ambiente);
          const ultima = istr.rami[istr.rami.length - 1].condizione;
          this.restringi(ultima, ambAlt, false);
          this.blocco(istr.altrimenti, ambAlt, atteso);
          for (const [k, v] of ambAlt) if (!ambiente.has(k)) ambiente.set(k, v);
        }
        break;
      }
      case 'mentre': {
        const t = this.tipoDi(istr.condizione, ambiente);
        if (t !== 'booleano' && t !== 'sconosciuto')
          this.errore(`la condizione di "mentre" deve essere booleano, non ${t}`, istr.riga);
        this.blocco(istr.corpo, ambiente, atteso);
        break;
      }
      case 'ripeti': {
        const t = this.tipoDi(istr.volte, ambiente);
        if (t !== 'numero' && t !== 'sconosciuto')
          this.errore(`ripeti vuole un numero di volte, non ${t}`, istr.riga);
        this.blocco(istr.corpo, ambiente, atteso);
        break;
      }
      case 'per': {
        const t = this.tipoDi(istr.lista, ambiente);
        let elemento = 'sconosciuto';
        if (t.startsWith('lista[')) elemento = t.slice(6, -1);
        else if (t === 'testo') elemento = 'testo';
        else if (t !== 'sconosciuto') this.errore(`per...in vuole una lista, non ${t}`, istr.riga);
        ambiente.set(istr.variabile, elemento);
        istr.tipoElemento = elemento;
        this.blocco(istr.corpo, ambiente, atteso);
        break;
      }
      case 'funzione': {
        istr.parametri.forEach((p) => { if (p.tipo) this.validaTipo(p.tipo, istr.riga); });
        if (istr.tipoRestituito) this.validaTipo(istr.tipoRestituito, istr.riga);
        const locale = new Map(ambiente);
        istr.parametri.forEach((p) => locale.set(p.nome, p.tipo || 'sconosciuto'));
        this.blocco(istr.corpo, locale, istr.tipoRestituito);
        break;
      }
      case 'restituisci': {
        const t = istr.valore ? this.tipoDi(istr.valore, ambiente) : 'niente';
        if (atteso && !compatibile(atteso, t))
          this.errore(`la funzione dichiara di restituire ${atteso} ma restituisce ${t}`, istr.riga);
        break;
      }
      case 'espressione': this.tipoDi(istr.expr, ambiente); break;
      case 'salta': case 'fermati': break;
    }
  }
  // se x != niente { ... }: dentro il ramo x è sicuramente presente (non più forse)
  restringi(condizione, ambiente, ramoVero) {
    if (condizione.tipo !== 'binaria') return;
    const { op, sx, dx } = condizione;
    const nome = sx.tipo === 'nome' && dx.tipo === 'letterale' && dx.valore === null ? sx.nome
      : dx.tipo === 'nome' && sx.tipo === 'letterale' && sx.valore === null ? dx.nome : null;
    if (!nome) return;
    const presente = (op === '!=') === ramoVero;
    const t = ambiente.get(nome);
    if (presente && t && eForse(t)) ambiente.set(nome, dentroForse(t));
  }
  validaTipo(t, riga) {
    const base = eForse(t) ? dentroForse(t) : t;
    if (TIPI_BASE.has(base)) return;
    if (base.startsWith('lista[')) { this.validaTipo(base.slice(6, -1), riga); return; }
    this.errore(`tipo sconosciuto "${t}": usa numero, testo, booleano, lista[...] o forse numero`, riga);
  }
  tipoDi(expr, ambiente) {
    switch (expr.tipo) {
      case 'letterale':
        return expr.valore === null ? 'niente'
          : typeof expr.valore === 'number' ? 'numero'
          : typeof expr.valore === 'string' ? 'testo' : 'booleano';
      case 'nome': {
        const t = ambiente.get(expr.nome);
        if (!t && !this.funzioni.has(expr.nome) && !this.incorporate[expr.nome])
          this.errore(`la variabile "${expr.nome}" non esiste: l'hai creata prima di usarla?`, expr.riga);
        return t || 'sconosciuto';
      }
      case 'lista': {
        if (!expr.elementi.length) return 'lista[sconosciuto]';
        const primo = this.tipoDi(expr.elementi[0], ambiente);
        for (const e of expr.elementi.slice(1)) {
          const t = this.tipoDi(e, ambiente);
          if (!compatibile(primo, t) && !compatibile(t, primo))
            this.errore(`lista con tipi misti (${primo} e ${t}): in Dante una lista ha un solo tipo`, expr.riga);
        }
        return `lista[${primo}]`;
      }
      case 'chiedi': return 'testo';
      case 'indice': {
        const t = this.tipoDi(expr.lista, ambiente);
        const ti = this.tipoDi(expr.indice, ambiente);
        if (ti !== 'numero' && ti !== 'sconosciuto')
          this.errore(`l'indice di una lista deve essere un numero, non ${ti}`, expr.riga);
        if (t.startsWith('lista[')) return t.slice(6, -1);
        if (t === 'testo') return 'testo';
        if (t !== 'sconosciuto') this.errore(`puoi prendere un elemento solo da una lista, non da ${t}`, expr.riga);
        return 'sconosciuto';
      }
      case 'unaria': {
        const t = this.tipoDi(expr.expr, ambiente);
        if (expr.op === 'non') {
          if (t !== 'booleano' && t !== 'sconosciuto') this.errore(`"non" vuole un booleano, non ${t}`, expr.riga);
          return 'booleano';
        }
        if (t !== 'numero' && t !== 'sconosciuto') this.errore(`non posso cambiare segno a ${t}`, expr.riga);
        return 'numero';
      }
      case 'binaria': {
        const sx = this.tipoDi(expr.sx, ambiente);
        const dx = this.tipoDi(expr.dx, ambiente);
        if (eForse(sx) || eForse(dx)) {
          if (['==', '!='].includes(expr.op)) return 'booleano';
          const colpevole = eForse(sx) ? sx : dx;
          this.errore(`questo valore è "${colpevole}": potrebbe essere niente. Controllalo prima con "se x != niente { ... }" oppure usa oppure(x, valore_di_riserva)`, expr.riga);
        }
        if (expr.op === 'e' || expr.op === 'o') {
          if ((sx !== 'booleano' && sx !== 'sconosciuto') || (dx !== 'booleano' && dx !== 'sconosciuto'))
            this.errore(`"${expr.op}" collega valori booleani, non ${sx} e ${dx}`, expr.riga);
          return 'booleano';
        }
        if (expr.op === '+') {
          if (sx === 'testo' || dx === 'testo') return 'testo';
          if (sx === 'numero' && dx === 'numero') return 'numero';
          if (sx === 'sconosciuto' || dx === 'sconosciuto') return 'sconosciuto';
          this.errore(`non posso sommare ${sx} e ${dx}`, expr.riga);
        }
        if (['==', '!=', '>', '<', '>=', '<='].includes(expr.op)) {
          if (sx !== 'sconosciuto' && dx !== 'sconosciuto' && sx !== dx && sx !== 'niente' && dx !== 'niente')
            this.errore(`non posso confrontare ${sx} con ${dx}: tipi diversi`, expr.riga);
          return 'booleano';
        }
        if ((sx !== 'numero' && sx !== 'sconosciuto') || (dx !== 'numero' && dx !== 'sconosciuto'))
          this.errore(`l'operazione "${expr.op}" vuole numeri, non ${sx} e ${dx}`, expr.riga);
        return 'numero';
      }
      case 'chiamata': {
        const firma = this.funzioni.get(expr.nome) || this.incorporate[expr.nome];
        if (!firma) this.errore(`la funzione "${expr.nome}" non esiste: l'hai definita?`, expr.riga);
        const tipiArg = expr.argomenti.map((a) => this.tipoDi(a, ambiente));
        if (tipiArg.length !== firma.parametri.length)
          this.errore(`la funzione "${expr.nome}" vuole ${firma.parametri.length} argomenti, ne hai dati ${tipiArg.length}`, expr.riga);
        tipiArg.forEach((t, i) => {
          if (!compatibile(firma.parametri[i], t))
            this.errore(`argomento ${i + 1} di "${expr.nome}": serve ${firma.parametri[i]}, hai dato ${t}`, expr.riga);
        });
        if (expr.nome === 'oppure') return eForse(tipiArg[0]) ? dentroForse(tipiArg[0]) : tipiArg[0];
        if (expr.nome === 'aggiungi') return tipiArg[0];
        return firma.restituisce;
      }
    }
    return 'sconosciuto';
  }
}

function controllaTipi(sorgente) {
  const istruzioni = new Parser(tokenizza(sorgente)).programma();
  new ControlloreTipi().controlla(istruzioni);
  return istruzioni;
}

// ---------- Compilatore nativo (prototipo: Dante -> C -> gcc) ----------
// Sottoinsieme compilabile oggi: numero/testo/booleano/forse, funzioni,
// cicli, condizioni, chiedi/scrivi. Le liste arrivano col backend completo:
// il compilatore lo dice in italiano invece di generare codice sbagliato.
function generaC(sorgente) {
  const istruzioni = controllaTipi(sorgente);
  const tipi = new Map();
  const funzioni = new Map();
  for (const istr of istruzioni) if (istr.tipo === 'funzione') funzioni.set(istr.nome, istr);
  let contatore = 0;
  let tipoRitornoCorrente = null;
  const tipoC = (t) => ({ numero: 'double', testo: 'char*', booleano: 'int' }[t] || null);
  function nonSupportato(cosa, riga) {
    throw new ErroreDante(`il compilatore nativo non supporta ancora ${cosa} (l'interprete sì): è nella roadmap`, riga);
  }
  function tipoExpr(expr, ambiente) {
    // riusa il controllore per conoscere il tipo di ogni espressione
    const c = new ControlloreTipi();
    c.funzioni = new Map([...funzioni].map(([n, f]) => [n, {
      parametri: f.parametri.map((p) => p.tipo || 'sconosciuto'),
      restituisce: f.tipoRestituito || 'sconosciuto',
    }]));
    return c.tipoDi(expr, ambiente);
  }
  function exprC(expr, ambiente) {
    switch (expr.tipo) {
      case 'letterale':
        if (expr.valore === null) return 'NULL';
        if (typeof expr.valore === 'string') return JSON.stringify(expr.valore);
        if (typeof expr.valore === 'boolean') return expr.valore ? '1' : '0';
        return String(expr.valore);
      case 'nome': return expr.nome;
      case 'chiedi': return `dante_chiedi(${JSON.stringify(expr.domanda)})`;
      case 'unaria': return expr.op === 'non' ? `(!${exprC(expr.expr, ambiente)})` : `(-${exprC(expr.expr, ambiente)})`;
      case 'binaria': {
        const sx = exprC(expr.sx, ambiente), dx = exprC(expr.dx, ambiente);
        const tsx = tipoExpr(expr.sx, ambiente), tdx = tipoExpr(expr.dx, ambiente);
        if (expr.op === 'e') return `(${sx} && ${dx})`;
        if (expr.op === 'o') return `(${sx} || ${dx})`;
        if (expr.op === '+' && (tsx === 'testo' || tdx === 'testo')) {
          const a = tsx === 'testo' ? sx : `dante_testo_numero(${sx})`;
          const b = tdx === 'testo' ? dx : `dante_testo_numero(${dx})`;
          return `dante_concat(${a}, ${b})`;
        }
        if ((expr.op === '==' || expr.op === '!=') && tsx === 'testo')
          return `(strcmp(${sx}, ${dx}) ${expr.op === '==' ? '==' : '!='} 0)`;
        return `(${sx} ${expr.op === '%' ? 'fmod' : expr.op} ${dx})`.replace('fmod', '%');
      }
      case 'chiamata': {
        const args = expr.argomenti.map((a) => exprC(a, ambiente)).join(', ');
        const inc = { numero: 'atof', casuale: 'dante_casuale', arrotonda: 'round',
          lunghezza: 'dante_lunghezza', testo: 'dante_testo_numero' };
        if (expr.nome === 'oppure') {
          const a = exprC(expr.argomenti[0], ambiente);
          const b = exprC(expr.argomenti[1], ambiente);
          const t = tipoExpr(expr.argomenti[1], ambiente);
          return t === 'testo' ? `(${a} ? ${a} : ${b})` : `dante_oppure_numero(${a}, ${b})`;
        }
        if (inc[expr.nome]) return `${inc[expr.nome]}(${args})`;
        if (funzioni.has(expr.nome)) return `${expr.nome}(${args})`;
        return nonSupportato(`la funzione "${expr.nome}"`, expr.riga);
      }
      default: return nonSupportato('questa espressione (liste/indici)', expr.riga);
    }
  }
  function bloccoC(istruzioniBlocco, ambiente, indent) {
    return istruzioniBlocco.map((i) => istrC(i, ambiente, indent)).join('\n');
  }
  function istrC(istr, ambiente, indent) {
    const pad = '    '.repeat(indent);
    switch (istr.tipo) {
      case 'scrivi': {
        const parti = istr.argomenti.map((a) => {
          const t = tipoExpr(a, ambiente);
          const e = exprC(a, ambiente);
          if (t === 'testo') return `printf("%s", ${e});`;
          if (t === 'booleano') return `printf("%s", ${e} ? "vero" : "falso");`;
          if (eForse(t)) return `if (${e}) printf("%g", *${e}); else printf("niente");`;
          return `printf("%g", ${e});`;
        });
        return pad + parti.join(` printf(" "); `) + ' printf("\\n");';
      }
      case 'assegna': {
        const t = istr.tipoVariabile || tipoExpr(istr.valore, ambiente);
        if (t.startsWith('lista')) nonSupportato('le liste', istr.riga);
        const valore = exprC(istr.valore, ambiente);
        if (!ambiente.has(istr.nome)) {
          ambiente.set(istr.nome, t);
          if (eForse(t)) {
            if (dentroForse(t) !== 'numero') nonSupportato(`il tipo ${t}`, istr.riga);
            const tv = tipoExpr(istr.valore, ambiente);
            const init = tv === 'niente' ? 'NULL'
              : eForse(tv) ? valore : `dante_forse_numero(${valore})`;
            return `${pad}double* ${istr.nome} = ${init};`;
          }
          const tc = tipoC(t);
          if (!tc) nonSupportato(`il tipo ${t}`, istr.riga);
          return `${pad}${tc} ${istr.nome} = ${valore};`;
        }
        return `${pad}${istr.nome} ${istr.operatore} ${valore};`;
      }
      case 'se': {
        let out = '';
        istr.rami.forEach((ramo, i) => {
          out += `${pad}${i ? 'else ' : ''}if (${exprC(ramo.condizione, ambiente)}) {\n${bloccoC(ramo.corpo, ambiente, indent + 1)}\n${pad}}`;
          if (i < istr.rami.length - 1 || istr.altrimenti) out += '\n';
        });
        if (istr.altrimenti) out += `${pad}else {\n${bloccoC(istr.altrimenti, ambiente, indent + 1)}\n${pad}}`;
        return out;
      }
      case 'mentre':
        return `${pad}while (${exprC(istr.condizione, ambiente)}) {\n${bloccoC(istr.corpo, ambiente, indent + 1)}\n${pad}}`;
      case 'ripeti': {
        const v = `_ripeti${contatore++}`;
        return `${pad}for (int ${v} = 0; ${v} < ${exprC(istr.volte, ambiente)}; ${v}++) {\n${bloccoC(istr.corpo, ambiente, indent + 1)}\n${pad}}`;
      }
      case 'per': return nonSupportato('per...in sulle liste', istr.riga);
      case 'restituisci': {
        if (!istr.valore) return `${pad}return;`;
        const e = exprC(istr.valore, ambiente);
        if (tipoRitornoCorrente && eForse(tipoRitornoCorrente)) {
          const tv = tipoExpr(istr.valore, ambiente);
          if (tv === 'niente') return `${pad}return NULL;`;
          if (!eForse(tv)) return `${pad}return dante_forse_numero(${e});`;
        }
        return `${pad}return ${e};`;
      }
      case 'salta': return `${pad}continue;`;
      case 'fermati': return `${pad}break;`;
      case 'espressione': return `${pad}${exprC(istr.expr, ambiente)};`;
      case 'funzione': return '';
      default: return nonSupportato(istr.tipo, istr.riga);
    }
  }
  const ambienteGlobale = new Map();
  let corpoFunzioni = '';
  for (const [nome, f] of funzioni) {
    const ambiente = new Map();
    const tipoCCompleto = (t) => eForse(t)
      ? (dentroForse(t) === 'numero' ? 'double*' : nonSupportato(`il tipo ${t}`, f.riga))
      : (tipoC(t) || 'double');
    const params = f.parametri.map((p) => {
      const t = p.tipo || 'numero';
      ambiente.set(p.nome, t);
      return `${tipoCCompleto(t)} ${p.nome}`;
    }).join(', ');
    const ritorno = tipoCCompleto(f.tipoRestituito || 'numero');
    tipoRitornoCorrente = f.tipoRestituito;
    corpoFunzioni += `${ritorno} ${nome}(${params || 'void'}) {\n${bloccoC(f.corpo, ambiente, 1)}\n}\n\n`;
    tipoRitornoCorrente = null;
  }
  const corpoMain = bloccoC(istruzioni.filter((i) => i.tipo !== 'funzione'), ambienteGlobale, 1);
  return `#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <time.h>

static char* dante_concat(const char* a, const char* b) {
    char* r = malloc(strlen(a) + strlen(b) + 1);
    strcpy(r, a); strcat(r, b); return r;
}
static char* dante_testo_numero(double n) {
    char* r = malloc(64); snprintf(r, 64, "%g", n); return r;
}
static char* dante_chiedi(const char* domanda) {
    printf("%s ", domanda); fflush(stdout);
    char* r = malloc(1024);
    if (!fgets(r, 1024, stdin)) r[0] = '\\0';
    r[strcspn(r, "\\n")] = '\\0'; return r;
}
static double dante_casuale(double min, double max) {
    return min + rand() % (int)(max - min + 1);
}
static double dante_lunghezza(const char* s) { return strlen(s); }
static double* dante_forse_numero(double n) { double* p = malloc(sizeof(double)); *p = n; return p; }
static double dante_oppure_numero(double* p, double alternativa) { return p ? *p : alternativa; }

${corpoFunzioni}int main(void) {
    srand(time(NULL));
${corpoMain}
    return 0;
}
`;
}

function eseguiDante(sorgente, opzioni = {}) {
  const righe = [];
  const interprete = new Interprete({
    scrivi: opzioni.scrivi || ((t) => righe.push(t)),
    chiedi: opzioni.chiedi || (() => ''),
  });
  controllaTipi(sorgente);
  interprete.esegui(sorgente);
  return righe;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { eseguiDante, ErroreDante, Interprete, tokenizza, controllaTipi, generaC };
  if (require.main === module) {
    const fs = require('fs');
    const compila = process.argv[2] === '--compila';
    const file = compila ? process.argv[3] : process.argv[2];
    if (!file) { console.error('Uso: node dante.js [--compila] programma.dante [eseguibile]'); process.exit(1); }
    if (compila) {
      try {
        const codiceC = generaC(fs.readFileSync(file, 'utf8'));
        const eseguibile = process.argv[4] || file.replace(/\.dante$/, '');
        fs.writeFileSync(eseguibile + '.c', codiceC);
        require('child_process').execFileSync('gcc', ['-O2', '-o', eseguibile, eseguibile + '.c', '-lm'], { stdio: 'inherit' });
        console.log('Compilato: ' + eseguibile + ' (sorgente C: ' + eseguibile + '.c)');
      } catch (e) { console.error('Errore: ' + e.message); process.exit(1); }
      process.exit(0);
    }
    try {
      eseguiDante(fs.readFileSync(file, 'utf8'), {
        scrivi: (t) => console.log(t),
        chiedi: (domanda) => {
          process.stdout.write(domanda + ' ');
          let riga = '';
          const buf = Buffer.alloc(1);
          while (fs.readSync(0, buf, 0, 1, null) > 0) {
            const c = buf.toString('utf8');
            if (c === '\n') break;
            riga += c;
          }
          return riga.trim();
        },
      });
    } catch (e) {
      console.error('Errore: ' + e.message);
      process.exit(1);
    }
  }
}
if (typeof window !== 'undefined') window.Dante = { eseguiDante, ErroreDante, controllaTipi, generaC };

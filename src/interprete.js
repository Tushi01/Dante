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

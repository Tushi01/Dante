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

'use strict';
// Dante Systems (sperimentale): profilo freestanding x86_64-none.
// Frontend condiviso (lexer/parser/controllo tipi), IR systems tipizzata
// e verificata, backend C freestanding senza libc e senza runtime
// standard. Subset dichiarato: tipi fissi, booleano, puntatori raw,
// funzioni, se/mentre, pericoloso, intrinseci porta/volatile.
// Tutto il resto è rifiutato con diagnostica, mai simulato.
const { ErroreDante } = require('./errori.js');
const {
  controllaTipi, TIPI_BASSI, eBasso, ePuntatore, dentroPuntatore,
} = require('./tipi.js');

const TARGET = {
  nome: 'x86_64-none', architettura: 'x86-64', abi: 'SysV',
  endian: 'little', bitPuntatore: 64, formatoOggetto: 'ELF64',
};

function layoutTipo(tipo, definizioni) {
  if (eBasso(tipo)) { const b = TIPI_BASSI[tipo].bit / 8; return { dimensione: b, allineamento: b }; }
  if (tipo === 'booleano') return { dimensione: 1, allineamento: 1 };
  if (ePuntatore(tipo)) return { dimensione: 8, allineamento: 8 };
  const def = definizioni && definizioni.strutture.get(tipo);
  if (def) {
    let offset = 0, allineamento = 1;
    for (const campo of def.campi) {
      const l = layoutTipo(campo.tipo, definizioni);
      if (!l) return null;
      offset = Math.ceil(offset / l.allineamento) * l.allineamento + l.dimensione;
      allineamento = Math.max(allineamento, l.allineamento);
    }
    return {
      dimensione: Math.ceil(offset / allineamento) * allineamento,
      allineamento,
    };
  }
  return null;
}

const INTRINSECI = ['leggi_porta_u8', 'scrivi_porta_u8', 'leggi_porta_u32',
  'scrivi_porta_u32', 'leggi_volatile', 'scrivi_volatile', 'carica_idt',
  'abilita_interrupt', 'disabilita_interrupt', 'rimappa_pic',
  'smaschera_irq', 'maschera_irq', 'info_multiboot',
  'magic_multiboot', 'inizio_heap', 'fine_heap', 'cambia_contesto',
  'leggi_flag_interrupt', 'in_handler', 'trampolino_fine'];
const ARITA_INTRINSECI = { leggi_porta_u8: 1, scrivi_porta_u8: 2,
  leggi_porta_u32: 1, scrivi_porta_u32: 2, leggi_volatile: 1,
  scrivi_volatile: 2, carica_idt: 0, abilita_interrupt: 0,
  disabilita_interrupt: 0, rimappa_pic: 0, smaschera_irq: 1,
  maschera_irq: 1, info_multiboot: 0, magic_multiboot: 0,
  inizio_heap: 0, fine_heap: 0, cambia_contesto: 2,
  leggi_flag_interrupt: 0, in_handler: 0, trampolino_fine: 0 };

class Abbassatore {
  constructor(definizioni) {
    this.definizioni = definizioni;
    this.funzioni = new Map();
    this.globali = new Map();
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
    return {
      target: TARGET.nome,
      globali: globali.map((g) => ({
        nome: g.nome, tipo: g.tipoVariabile,
        valore: this.costanteGlobale(g),
      })),
      funzioni: funzioni.map((f) => ({
        nome: f.nome,
        parametri: f.parametri.map((p) => ({ nome: p.nome, tipo: p.tipoRisolto })),
        restituisce: f.firma.restituisce,
        corpo: this.blocco(f.corpo, new Map(f.parametri.map((p) => [p.nome, p.tipoRisolto])), 0),
      })),
    };
  }
  costanteGlobale(g) {
    const v = g.valore;
    if (v.tipo === 'letterale' && (typeof v.valore === 'number' || typeof v.valore === 'boolean'))
      return v.valore;
    if (v.tipo === 'unaria' && v.op === '-' && v.expr.tipo === 'letterale')
      return -v.expr.valore;
    if (v.tipo === 'chiamata' && v.conversioneBassa &&
        v.argomenti[0].tipo === 'letterale')
      return v.argomenti[0].valore;
    this.errore(`la globale "${g.nome}" nel profilo freestanding vuole un inizializzatore costante (letterale o conversione di letterale)`, g);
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

// Verificatore indipendente: tipi concreti, entry, pericoloso sugli
// intrinseci/deref, dimensione ricalcolata. IR a mano invalida = rifiuto.
function verificaIRSystems(ir) {
  const errore = (m) => { throw new ErroreDante(`IR systems non valida: ${m}`); };
  if (!ir || ir.target !== TARGET.nome) errore('target mancante o sconosciuto');
  if (!Array.isArray(ir.funzioni) || !Array.isArray(ir.globali))
    errore('funzioni/globali devono essere liste');
  const NOME_OK = /^[\p{L}_][\p{L}\p{M}\p{N}_]*(\.[\p{L}_][\p{L}\p{M}\p{N}_]*)*$/u;
  const tipoOk = (t) => eBasso(t) || t === 'booleano' || t === 'niente' ||
    (ePuntatore(t) && tipoOk(dentroPuntatore(t)));
  const avii = ir.funzioni.filter((f) => f && f.nome === 'avvio');
  if (avii.length !== 1 || !Array.isArray(avii[0].parametri) ||
      avii[0].parametri.length || avii[0].restituisce !== 'niente')
    errore('entry avvio() mancante, duplicata o con firma sbagliata');
  const firme = new Map();
  for (const f of ir.funzioni) {
    if (!f || !NOME_OK.test(f.nome || '') || firme.has(f.nome) ||
        !Array.isArray(f.parametri) || !Array.isArray(f.corpo))
      errore(`funzione malformata o duplicata: ${f && f.nome}`);
    firme.set(f.nome, f);
  }
  const globali = new Map();
  for (const g of ir.globali) {
    if (!g || !NOME_OK.test(g.nome || '') || globali.has(g.nome) || !tipoOk(g.tipo) ||
        g.tipo === 'niente' ||
        !(typeof g.valore === 'boolean' ||
          (typeof g.valore === 'number' && Number.isFinite(g.valore))))
      errore(`globale malformata: ${g && g.nome}`);
    globali.set(g.nome, g.tipo);
  }
  const OP_BINARIE = ['+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>',
    '==', '!=', '>', '<', '>=', '<=', 'e', 'o'];
  const visitaExpr = (e, pericoloso, locali) => {
    if (!e || typeof e !== 'object') errore('espressione malformata');
    if (e.op === 'letterale') {
      if (!(typeof e.valore === 'boolean' ||
            (typeof e.valore === 'number' && Number.isFinite(e.valore))))
        errore('letterale non finito');
      if (e.tipo !== 'numero' && !tipoOk(e.tipo)) errore(`letterale tipo ${e.tipo}`);
      return;
    }
    if (!tipoOk(e.tipo)) errore(`tipo non concreto ${e.tipo}`);
    if (e.op === 'nome') {
      if (!NOME_OK.test(e.nome || '') ||
          (!locali.has(e.nome) && !globali.has(e.nome)))
        errore(`nome non dichiarato ${e.nome}`);
      return;
    }
    if (e.op === 'dimensione') {
      const layout = layoutTipo(e.tipoArgomento, null);
      if (!layout) errore(`dimensione di tipo senza layout noto: ${e.tipoArgomento}`);
      const atteso = e.operazione === 'dimensione_di' ? layout.dimensione : layout.allineamento;
      if (e.valore !== atteso)
        errore(`dimensione_di(${e.tipoArgomento}) dichiara ${e.valore}, layout ${atteso}`);
      return;
    }
    if (e.op === 'binaria' && !OP_BINARIE.includes(e.operatore))
      errore(`operatore binario sconosciuto ${e.operatore}`);
    if (e.op === 'unaria' && !['*', '~', '-', 'non'].includes(e.operatore))
      errore(`operatore unario sconosciuto ${e.operatore}`);
    if (e.op === 'indirizzo_funzione') {
      if (!pericoloso) errore('indirizzo_funzione fuori da pericoloso');
      const f = firme.get(e.nome);
      if (!f || f.parametri.length || f.restituisce !== 'niente' ||
          e.nome === 'avvio' || e.tipo !== 'usize')
        errore(`indirizzo_funzione: ${e.nome} non è una funzione () -> niente`);
      return;
    }
    if (!['binaria', 'unaria', 'chiamata', 'conversione', 'conversione_puntatore'].includes(e.op))
      errore(`op espressione sconosciuta ${e.op}`);
    if (e.op === 'chiamata') {
      if (!NOME_OK.test(e.nome || '') || !Array.isArray(e.argomenti))
        errore(`chiamata malformata ${e.nome}`);
      const intrinseco = INTRINSECI.includes(e.nome);
      if (intrinseco && !pericoloso) errore(`intrinseco ${e.nome} fuori da pericoloso`);
      if (!intrinseco && !firme.has(e.nome))
        errore(`chiamata a funzione sconosciuta ${e.nome}`);
      const arita = intrinseco ? ARITA_INTRINSECI[e.nome]
        : firme.get(e.nome).parametri.length;
      if (e.argomenti.length !== arita) errore(`arità sbagliata per ${e.nome}`);
      if (intrinseco) {
        const attesi = { leggi_porta_u8: ['u16'], scrivi_porta_u8: ['u16', 'u8'],
          leggi_porta_u32: ['u16'], scrivi_porta_u32: ['u16', 'u32'],
          carica_idt: [], abilita_interrupt: [], disabilita_interrupt: [],
          rimappa_pic: [], smaschera_irq: ['u8'], maschera_irq: ['u8'],
          info_multiboot: [], magic_multiboot: [], inizio_heap: [],
          fine_heap: [], cambia_contesto: ['puntatore[usize]', 'usize'],
          leggi_flag_interrupt: [], in_handler: [], trampolino_fine: [] }[e.nome];
        const ritorno = { leggi_porta_u8: 'u8', leggi_porta_u32: 'u32',
          info_multiboot: 'puntatore[u8]', magic_multiboot: 'u32',
          inizio_heap: 'usize', fine_heap: 'usize',
          leggi_flag_interrupt: 'booleano', in_handler: 'booleano',
          trampolino_fine: 'usize' }[e.nome] || 'niente';
        if (!e.nome.endsWith('_volatile') && e.tipo !== ritorno)
          errore(`${e.nome} restituisce ${ritorno}, non ${e.tipo}`);
        if (attesi) attesi.forEach((t, i) => {
          if (e.argomenti[i].tipo !== t)
            errore(`${e.nome} argomento ${i + 1}: tipo ${e.argomenti[i].tipo} != ${t}`);
        });
        if (e.nome === 'leggi_volatile' || e.nome === 'scrivi_volatile') {
          const p = e.argomenti[0].tipo;
          if (!ePuntatore(p)) errore(`${e.nome} vuole puntatore[T], non ${p}`);
          if (e.nome === 'leggi_volatile' && e.tipo !== dentroPuntatore(p))
            errore(`leggi_volatile restituisce ${dentroPuntatore(p)}, non ${e.tipo}`);
          if (e.nome === 'scrivi_volatile' && e.argomenti[1].tipo !== dentroPuntatore(p))
            errore(`scrivi_volatile valore ${e.argomenti[1].tipo} != ${dentroPuntatore(p)}`);
        }
      }
    }
    if (e.op === 'unaria' && e.operatore === '*' && !pericoloso)
      errore('dereferenziazione fuori da pericoloso');
    if (e.op === 'conversione_puntatore' && !pericoloso)
      errore('conversione a puntatore fuori da pericoloso');
    if (e.op === 'conversione') {
      const da = e.expr && e.expr.tipo;
      if (ePuntatore(da || '') &&
          (!pericoloso || (e.tipo !== 'usize' && e.tipo !== 'isize')))
        errore('conversione puntatore->intero solo usize/isize in pericoloso');
      if (ePuntatore(e.tipo))
        errore('conversione a puntatore solo via conversione_puntatore');
    }
    for (const k of ['sx', 'dx', 'expr']) if (e[k]) visitaExpr(e[k], pericoloso, locali);
    (e.argomenti || []).forEach((a) => visitaExpr(a, pericoloso, locali));
  };
  const visitaBlocco = (corpo, pericoloso, locali, f) => {
    if (!Array.isArray(corpo)) errore('corpo non è una lista');
    for (const i of corpo) {
      if (!i || typeof i !== 'object') errore('istruzione malformata');
      if (i.op === 'pericoloso') visitaBlocco(i.corpo, true, locali, f);
      else if (i.op === 'se') {
        if (!Array.isArray(i.rami)) errore('se senza rami');
        i.rami.forEach((r) => {
          visitaExpr(r.condizione, pericoloso, locali);
          if (r.condizione.tipo !== 'booleano') errore('condizione se non booleana');
          visitaBlocco(r.corpo, pericoloso, locali, f);
        });
        if (i.altrimenti) visitaBlocco(i.altrimenti, pericoloso, locali, f);
      } else if (i.op === 'mentre') {
        visitaExpr(i.condizione, pericoloso, locali);
        if (i.condizione.tipo !== 'booleano') errore('condizione mentre non booleana');
        visitaBlocco(i.corpo, pericoloso, locali, f);
      } else if (i.op === 'assegna') {
        if (!NOME_OK.test(i.nome || '') || !tipoOk(i.tipo)) errore(`assegna malformata ${i.nome}`);
        if (i.globale !== undefined && typeof i.globale !== 'boolean')
          errore(`assegna ${i.nome}: globale non booleano`);
        if (i.globale && (!globali.has(i.nome) || globali.get(i.nome) !== i.tipo))
          errore(`assegna globale ${i.nome}: non è una globale di tipo ${i.tipo}`);
        visitaExpr(i.expr, pericoloso, locali);
        if (i.expr.tipo !== i.tipo && !(eBasso(i.tipo) && i.expr.tipo === 'numero'))
          errore(`assegna ${i.nome}: tipo ${i.expr.tipo} != ${i.tipo}`);
        if (!i.globale) locali.add(i.nome);
      } else if (i.op === 'scrivi_puntatore') {
        if (!pericoloso) errore('scrittura via puntatore fuori da pericoloso');
        visitaExpr(i.puntatore, pericoloso, locali);
        visitaExpr(i.expr, pericoloso, locali);
      } else if (i.op === 'restituisci') {
        if (i.expr) visitaExpr(i.expr, pericoloso, locali);
        if ((f.restituisce === 'niente') !== !i.expr)
          errore(`restituisci incoerente in ${f.nome}`);
      } else if (i.op === 'espressione') visitaExpr(i.expr, pericoloso, locali);
      else if (i.op !== 'salta' && i.op !== 'fermati')
        errore(`istruzione sconosciuta ${i.op}`);
    }
  };
  for (const [nome, tipi] of [['gestore_eccezione', ['u64', 'u64']],
      ['gestore_interrupt', ['u64']]]) {
    const g = firme.get(nome);
    if (g && (g.parametri.map((x) => x.tipo).join() !== tipi.join() ||
        g.restituisce !== 'niente'))
      errore(`firma ${nome} deve essere (${tipi.join(', ')}) -> niente`);
  }
  for (const f of ir.funzioni) {
    const locali = new Set();
    if (new Set(f.parametri.map((p) => p && p.nome)).size !== f.parametri.length)
      errore(`parametri duplicati in ${f.nome}`);
    f.parametri.forEach((p) => {
      if (!p || !NOME_OK.test(p.nome || '') || !tipoOk(p.tipo) || p.tipo === 'niente')
        errore(`parametro malformato ${p && p.nome}`);
      locali.add(p.nome);
    });
    if (!tipoOk(f.restituisce)) errore(`ritorno ${f.nome}: ${f.restituisce}`);
    visitaBlocco(f.corpo, false, locali, f);
  }
  return ir;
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
        return `(${tipoC(e.tipo)})(-${exprC(e.expr)})`;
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
          // puntatore valutato una volta sola (statement expression GNU)
          const tipoPtr = tipoC(i.puntatore.tipo);
          const nomeP = nomeC('dv_', '__p');
          locali.add('__p');
          const valoreP = exprC({ op: 'binaria', operatore: i.operatore.slice(0, -1),
            tipo: i.expr.tipo,
            sx: { op: 'unaria', operatore: '*', tipo: i.expr.tipo,
              expr: { op: 'nome', nome: '__p', tipo: i.puntatore.tipo } },
            dx: i.expr });
          locali.delete('__p');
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
    '/* M12: switch cooperativo, assembly in BOOT_ASM (registri callee-saved + rflags). */',
    'extern void dante_cambia_contesto(uintptr_t* salva_rsp, uintptr_t nuovo_rsp);',
    'extern void dante_trampolino_fine(void);',
    'volatile int dante_in_handler;',
    'static inline _Bool dante_leggi_flag_interrupt(void) {',
    '    uint64_t flag;',
    '    __asm__ volatile ("pushfq; pop %0" : "=r"(flag) :: "memory");',
    '    return (flag & 0x200) != 0;',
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
    '        dante_idt[i].ist = 0;',
    '        dante_idt[i].tipo = 0x8E; /* interrupt gate, ring 0 */',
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
    '    if (irq >= 16) { for (;;) __asm__ volatile ("cli; hlt"); }',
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
    '    if (irq >= 16) { for (;;) __asm__ volatile ("cli; hlt"); }',
    '    if (!dante_pic_rimappato) dante_rimappa_pic();',
    '    if (irq < 8) dante_scrivi_porta_u8(0x21,',
    '        (uint8_t)(dante_leggi_porta_u8(0x21) | (1u << irq)));',
    '    else if (irq < 16) dante_scrivi_porta_u8(0xA1,',
    '        (uint8_t)(dante_leggi_porta_u8(0xA1) | (1u << (irq - 8))));',
    '}',
    'static inline void dante_trap_se_zero(int64_t divisore) {',
    '    if (divisore == 0) { for (;;) __asm__ volatile ("cli; hlt"); }',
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
    'void dante_gestore(uint64_t vettore, uint64_t codice) {',
    '    dante_in_handler++;',
    haEccezioni
      ? '    if (vettore < 32) { df_gestore__eccezione(vettore, codice); dante_in_handler--; return; }'
      : '    if (vettore < 32) { for (;;) __asm__ volatile ("cli; hlt"); }',
    haInterrupt
      ? '    df_gestore__interrupt(vettore);'
      : '    (void)codice;',
    '    dante_in_handler--;',
    '    /* EOI PIC automatico per IRQ rimappati 32-47, dichiarato. */',
    '    if (vettore >= 40 && vettore < 48) dante_scrivi_porta_u8(0xA0, 0x20);',
    '    if (vettore >= 32 && vettore < 48) dante_scrivi_porta_u8(0x20, 0x20);',
    '}',
    'void dante_avvio(void) { df_avvio(); }');
  return parti.join('\n') + '\n';
}

const BOOT_ASM = String.raw`
/* Stub di entry Dante Systems: unico assembly, solo boot.
   Multiboot1 (QEMU -kernel) -> long mode -> dante_avvio (Dante). */
.set MB_MAGIC, 0x1BADB002
.section .multiboot, "a"
.align 4
.long MB_MAGIC
.long 0
.long -MB_MAGIC
.section .bss
.align 4096
pml4: .skip 4096
pdpt: .skip 4096
pd: .skip 4096
.align 16
stack_bottom: .skip 65536
stack_top:
.section .data
.align 4
.global dante_mb_magic
dante_mb_magic: .long 0
.global dante_mb_info
dante_mb_info: .long 0
.section .rodata
.align 8
gdt64:
.quad 0
.quad 0x00AF9A000000FFFF
.quad 0x00AF92000000FFFF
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
    mov $__bss_start, %edi
    mov $__bss_end, %ecx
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
    wrmsr
    mov %cr0, %eax
    and $0xFFFFFFF3, %eax
    or $0x80000003, %eax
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
/* Context switch cooperativo M12: assembly giustificato, in C non si
   può cambiare rsp. Salva rflags+callee-saved sul vecchio stack,
   salva rsp in *rdi, carica rsp da rsi, ripristina e ret.
   Frame iniziale di un task (costruito dallo scheduler Dante):
   [r15 r14 r13 r12 rbx rbp rflags ingresso ritorno] verso l'alto. */
.global dante_cambia_contesto
dante_cambia_contesto:
    pushfq
    push %rbp
    push %rbx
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
    pop %rbx
    pop %rbp
    popfq
    ret
/* Trampolino fine task: il ret dell'ingresso lascia rsp %16==0,
   l'ABI vuole 8 all'entry. Riallinea e chiama df_task__fine (weak:
   senza task_fine nel programma, trap dichiarato). */
.weak df_task__fine
.global dante_trampolino_fine
dante_trampolino_fine:
    sub $8, %rsp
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
    cld
    call dante_gestore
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

const LINKER_SCRIPT = `ENTRY(_start)
SECTIONS {
  . = 0x100000;
  .multiboot : SUBALIGN(1) { *(.multiboot) *(.text.boot) }
  .text : { *(.text) }
  ASSERT(_start == 0x10000c, "_start deve stare subito dopo header Multiboot1")
  .rodata : { *(.rodata) }
  .data : { *(.data) }
  .bss : {
    __bss_start = .;
    *(.bss) *(COMMON)
    __bss_end = .;
  }
  . = ALIGN(4096);
  .heap (NOLOAD) : {
    __heap_start = .;
    . += 0x100000;
    __heap_end = .;
  }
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
.long 0
.long -MB_MAGIC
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

const WRAPPER_LINKER = `ENTRY(_start)
SECTIONS {
  . = 0x400000;
  .multiboot : { *(.multiboot) }
  .text : { *(.text) }
  .rodata : { *(.rodata) }
}
`;

module.exports = {
  TARGET, layoutTipo, generaIRSystems, verificaIRSystems,
  generaCFreestanding, BOOT_ASM, LINKER_SCRIPT, WRAPPER_ASM, WRAPPER_LINKER,
};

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

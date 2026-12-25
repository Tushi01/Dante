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

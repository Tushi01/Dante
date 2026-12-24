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

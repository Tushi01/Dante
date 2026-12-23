'use strict';
// Linter Dante (0.7): avvisi in italiano su un singolo file (gli import non
// vengono seguiti: si analizza il file scritto dall'utente, non i moduli).
// Regole: variabile-non-usata, funzione-non-usata, codice-irraggiungibile,
// ombra (parametro/cattura che nasconde un nome esterno), nome-non-conforme
// (variabili/funzioni in minuscolo_con_trattini, tipi in Maiuscolo).
// I nomi che iniziano con _ sono esenti (convenzione "so che non lo uso").
const { analizzaSintassi } = require('./parser.js');
const { creaDiagnostica } = require('./diagnostica.js');

const NOME_MINUSCOLO = /^[a-zà-öø-ÿ][a-zà-öø-ÿ0-9_]*$/;
const NOME_TIPO = /^[A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ0-9]*$/;

function analizzaDante(sorgente, nomeFile) {
  const istruzioni = analizzaSintassi(sorgente, nomeFile);
  return analizzaAST(istruzioni, nomeFile);
}

function analizzaAST(istruzioni, nomeFile) {
  const avvisi = [];
  const avviso = (codice, messaggio, nodo) => avvisi.push(creaDiagnostica({
    file: nomeFile || (nodo && nodo.span && nodo.span.nomeFile) || null,
    riga: nodo ? nodo.riga : null, colonna: nodo ? nodo.colonna : null,
    severita: 'avviso', messaggio, codice,
  }));
  const controllaNome = (nome, nodo, cosa, tipo) => {
    if (nome.startsWith('_') || nome.includes('.')) return;
    if (tipo && !NOME_TIPO.test(nome))
      avviso('nome-non-conforme',
        `${cosa} "${nome}": i nomi dei tipi si scrivono con la maiuscola iniziale, esempio Persona`, nodo);
    else if (!tipo && !NOME_MINUSCOLO.test(nome))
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
  function controllaNomeScope(scope, nome, nodo, cosa) {
    if (scope.nomiControllati.has(nome)) return;
    scope.nomiControllati.add(nome);
    controllaNome(nome, nodo, cosa, false);
  }
  // dichiara in anticipo le locali di un corpo (slot Dante: esistono da
  // inizio funzione/programma), così le letture si risolvono bene
  function raccogliDichiarazioni(corpo, scope) {
    for (const istr of corpo) {
      if (istr.tipo === 'assegna' && istr.nome && !istr.destinazione)
        dichiara(scope, istr.nome, istr, { pubblica: !!istr.pubblica });
      if (istr.tipo === 'per') dichiara(scope, istr.variabile, istr, {});
      if (istr.tipo === 'scegli')
        for (const caso of istr.casi) {
          if (caso.modello.nome && caso.modello.nome !== '_')
            dichiara(scope, caso.modello.nome, caso.modello, {});
          (caso.modello.nomi || []).forEach((n) => {
            if (n !== '_') dichiara(scope, n, caso.modello, {});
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
        if (expr.oggetto) visitaEspressione(expr.oggetto, scope, chiamante);
        expr.argomenti.forEach((a) => visitaEspressione(a, scope, chiamante));
        (expr.argomentiNominati || []).forEach((a) =>
          visitaEspressione(a.valore, scope, chiamante));
        break;
      case 'campo':
        // Nome.Variante: Nome è un tipo, non una variabile letta
        if (!(expr.oggetto.tipo === 'nome' &&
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
  function bloccoTermina(corpo) {
    for (const istr of corpo) {
      if (['restituisci', 'fermati', 'salta'].includes(istr.tipo)) return true;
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
        visitaEspressione(istr.valore, scope, chiamante);
        if (istr.destinazione) visitaEspressione(istr.destinazione, scope, chiamante);
        else {
          if (istr.operatore !== '=') leggi(scope, istr.nome);
          dichiara(scope, istr.nome, istr, { pubblica: !!istr.pubblica });
          controllaNomeScope(scope, istr.nome, istr, 'la variabile');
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
        dichiara(scope, istr.variabile, istr, {});
        controllaNomeScope(scope, istr.variabile, istr, 'la variabile del ciclo');
        visitaBlocco(istr.corpo, scope, chiamante);
        break;
      }
      case 'scegli': {
        visitaEspressione(istr.valore, scope, chiamante);
        for (const caso of istr.casi) {
          const nomi = [];
          if (caso.modello.nome && caso.modello.nome !== '_') nomi.push(caso.modello.nome);
          (caso.modello.nomi || []).forEach((n) => { if (n !== '_') nomi.push(n); });
          for (const nome of nomi) {
            if (scope !== scopeGlobale && scope.parametri && scope.parametri.has(nome))
              avviso('ombra',
                `il nome catturato "${nome}" nasconde il parametro con lo stesso nome: usa un altro nome`,
                caso.modello);
            dichiara(scope, nome, caso.modello, {});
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
    if (!decl.pubblica && !nome.startsWith('_') && !scopeGlobale.letture.has(nome))
      avviso('variabile-non-usata',
        `la variabile "${nome}" è creata ma non viene mai letta: rimuovila o rinominala in _${nome}`,
        decl.nodo);
  for (const { nome: nomeFn, scope } of scopeFunzioni)
    for (const [nome, decl] of scope.dichiarazioni)
      if (!nome.startsWith('_') && !scope.letture.has(nome))
        avviso('variabile-non-usata',
          decl.parametro
            ? `il parametro "${nome}" della funzione "${nomeFn}" non viene mai letto`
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

  avvisi.sort((a, b) => (a.riga - b.riga) || (a.colonna - b.colonna) ||
    a.codice.localeCompare(b.codice));
  // niente doppioni (stessa regola, stesso posto: es. nome controllato 2 volte)
  return avvisi.filter((a, i) => i === 0 ||
    JSON.stringify(a) !== JSON.stringify(avvisi[i - 1]));
}

module.exports = { analizzaDante, analizzaAST };

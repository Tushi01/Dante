'use strict';
// Moduli e import (0.6, alias Milestone D): `importa "file.dante"` a primo
// livello, percorso relativo al file che importa. Solo le dichiarazioni
// `pubblica` di un modulo sono visibili fuori; le altre sono private e
// rinominate internamente (modulo.nome) così non collidono né si vedono:
// nominare un privato indovinando il prefisso (modulo.Tipo) è un errore,
// non un accesso (chiusura del leak §3.4 della proposta D).
// Import piatto (come sempre): i nomi pubblici entrano nello spazio del
// file che importa, transitivamente attraverso gli import piatti; due
// nomi piatti uguali da moduli diversi nello stesso file sono un errore.
// Import con alias: `importa "file.dante" come nome` NON mette i nomi
// nello spazio piatto; si usano qualificati (nome.funzione(),
// nome.Struttura(...), nome.Enum.Variante, nome.costante, tipo
// nome.Struttura), così le collisioni si evitano. `pubblica importa`
// ri-esporta: piatto ri-esporta i nomi, `come nome` ri-esporta il
// namespace (altro.nome.funzione()).
// Internamente un nome pubblico resta senza prefisso solo se il modulo
// è raggiungibile dal programma principale con soli import piatti
// (comportamento e stampa dei tipi invariati); altrimenti è
// prefisso.nome, così moduli incapsulati da un alias non collidono con
// lo spazio piatto. Ogni file si carica una volta sola, i cicli sono un
// errore, il codice di primo livello di un modulo gira prima di quello
// di chi lo importa, in ordine di import.
const { ErroreDante } = require('./errori.js');
const { analizzaSintassi } = require('./parser.js');
const { trovaManifesto } = require('./progetto.js');

function fsNode() {
  try { return require('fs'); } catch { return null; }
}
function pathNode() {
  try { return require('path'); } catch { return null; }
}

const TIPI_BASE = new Set(['numero', 'testo', 'booleano', 'niente',
  'lista', 'dizionario', 'esito', 'forse']);

function dichiarazioniModulo(istruzioni) {
  const decl = [];
  for (const istr of istruzioni) {
    if (['funzione', 'struttura', 'enumerazione'].includes(istr.tipo))
      decl.push({ nome: istr.nome, tipo: istr.tipo, pubblica: !!istr.pubblica, costante: false, nodo: istr });
    else if (istr.tipo === 'assegna' && istr.nome && istr.operatore === '=' &&
             !decl.some((d) => d.nome === istr.nome))
      decl.push({ nome: istr.nome, tipo: 'variabile', pubblica: !!istr.pubblica, costante: !!istr.costante, nodo: istr });
  }
  return decl;
}
// tutte le globali di un file (anche dichiarate in rami/cicli di primo
// livello): nome -> { costante, nodo }
function globaliModulo(istruzioni, mappa = new Map()) {
  const segna = (nome, nodo, costante = false) => {
    if (!nome || nome === '_') return;
    if (!mappa.has(nome)) mappa.set(nome, { costante, nodo });
    else if (costante) mappa.get(nome).costante = true;
  };
  for (const istr of istruzioni) {
    if (istr.tipo === 'funzione') continue;
    if (istr.tipo === 'assegna' && istr.nome) segna(istr.nome, istr, !!istr.costante);
    if (istr.tipo === 'per') segna(istr.variabile, istr);
    if (istr.tipo === 'scegli') {
      for (const caso of istr.casi) {
        if (caso.modello.nome) segna(caso.modello.nome, caso.modello);
        (caso.modello.nomi || []).forEach((n) => segna(n, caso.modello));
        globaliModulo(caso.corpo, mappa);
      }
    }
    if (istr.rami) istr.rami.forEach((r) => globaliModulo(r.corpo, mappa));
    if (istr.altrimenti && Array.isArray(istr.altrimenti)) globaliModulo(istr.altrimenti, mappa);
    if (istr.corpo) globaliModulo(istr.corpo, mappa);
  }
  return mappa;
}
// nomi locali di una funzione con il loro ruolo (per ombre e conflitti
// con nomi importati piatti / alias)
// Globale systems: stato kernel riassegnabile (tipo fisso/puntatore/
// booleano, annotato o inferito da conversione/letterale).
function eGlobaleSystems(voce) {
  if (!voce || voce.tipo !== 'variabile' || voce.costante || !voce.nodo) return false;
  const t = voce.nodo.tipoDichiarato;
  if (t) return /^(u8|u16|u32|u64|i8|i16|i32|i64|usize|isize|booleano)$/.test(t) ||
    t.startsWith('puntatore[');
  const v = voce.nodo.valore;
  return !!(v && ((v.tipo === 'chiamata' &&
    /^(u8|u16|u32|u64|i8|i16|i32|i64|usize|isize)$/.test(v.nome)) ||
    (v.tipo === 'letterale' && typeof v.valore === 'boolean')));
}

function localiFunzione(fn) {
  const dettaglio = { nomi: new Set(), parametri: [], assegnazioni: [], cicli: [], catture: [] };
  const segna = (elenco, nome, nodo) => {
    if (!nome || nome === '_') return;
    dettaglio.nomi.add(nome);
    elenco.push({ nome, nodo });
  };
  fn.parametri.forEach((p) => segna(dettaglio.parametri, p.nome, p));
  const visita = (istruzioni) => {
    for (const istr of istruzioni) {
      if (istr.tipo === 'assegna' && istr.nome) segna(dettaglio.assegnazioni, istr.nome, istr);
      if (istr.tipo === 'per') segna(dettaglio.cicli, istr.variabile, istr);
      if (istr.tipo === 'scegli') {
        for (const caso of istr.casi) {
          if (caso.modello.nome) segna(dettaglio.catture, caso.modello.nome, caso.modello);
          (caso.modello.nomi || []).forEach((n) => segna(dettaglio.catture, n, caso.modello));
        }
      }
      if (istr.rami) istr.rami.forEach((r) => visita(r.corpo));
      if (istr.altrimenti && Array.isArray(istr.altrimenti)) visita(istr.altrimenti);
      if (istr.corpo && istr.tipo !== 'funzione') visita(istr.corpo);
      if (istr.casi) istr.casi.forEach((c) => visita(c.corpo));
    }
  };
  visita(fn.corpo);
  return dettaglio;
}

// Cartelle candidate della libreria standard (0.8): importa "std/testo.dante"
// si risolve in <libreria>/testo.dante. Ordine: DANTE_LIBRERIA, libreria/
// accanto al bundle dante.js, libreria/ alla radice del repo (src/).
function radiciLibreria(opzioni, istr) {
  const path = pathNode();
  if (!path) return [];
  if (opzioni.libreriaStd) return [opzioni.libreriaStd];
  const daAmbiente = typeof process !== 'undefined' && process.env
    ? process.env.DANTE_LIBRERIA : null;
  if (daAmbiente !== undefined && daAmbiente !== null) {
    // D-26: DANTE_LIBRERIA impostata e' autorevole: se non e' una
    // cartella esistente e' un errore italiano, non un fallback
    // silenzioso alla libreria del bundle
    const fs = fsNode();
    let valida = false;
    try { valida = !!fs && fs.statSync(daAmbiente).isDirectory(); }
    catch { valida = false; }
    if (!valida)
      throw new ErroreDante(
        `DANTE_LIBRERIA non valida: "${daAmbiente}" non è una cartella esistente (correggila o rimuovila per usare la libreria standard inclusa)`,
        istr && istr.span);
    return [daAmbiente];
  }
  const radici = [];
  if (typeof __dirname !== 'undefined') {
    radici.push(path.join(__dirname, 'libreria'));
    radici.push(path.join(__dirname, '..', 'libreria'));
  }
  return radici;
}

// Carica sorgente + moduli importati e restituisce le istruzioni unite
// (moduli prima, in ordine di dipendenza), con metadatiModuli allegati
// per il linter (origineStd, usi transitivi, usi di primitive interne).
// opzioni.leggiFile(percorso) può sostituire la lettura da disco (test);
// senza file system (playground) importa dà un errore italiano chiaro.
// Percorsi speciali (0.8): "std/<modulo>.dante" dalla libreria standard
// e "<nome-dipendenza>/<modulo>.dante" da dante.toml (src/progetto.js).
function caricaProgramma(sorgente, nomeFile, opzioni = {}) {
  const istruzioni = analizzaSintassi(sorgente, nomeFile);
  const fs = fsNode();
  const path = pathNode();
  const filePrincipale = nomeFile && path ? path.resolve(nomeFile) : nomeFile;
  const principale = creaRecord({
    percorso: filePrincipale || null,
    canonico: filePrincipale || '<principale>',
    istruzioni, principale: true, origineStd: false,
  });
  if (!istruzioni.some((i) => i.tipo === 'importa')) {
    istruzioni.metadatiModuli = {
      principale: infoRecord(principale), moduli: [],
      usiTransitivi: [], usiPrimitive: [],
    };
    return istruzioni;
  }
  const leggiFile = opzioni.leggiFile || ((percorso) => {
    if (!fs) return null;
    return fs.readFileSync(percorso, 'utf8');
  });
  const records = new Map(); // canonico -> record modulo
  const ordinePost = []; // moduli in ordine di dipendenza
  const prefissiUsati = new Set();
  const manifesti = new Map();

  function creaRecord({ percorso, canonico, istruzioni: istrs, principale: ePrincipale, origineStd }) {
    const dichiarazioni = new Map();
    for (const decl of dichiarazioniModulo(istrs))
      if (!dichiarazioni.has(decl.nome)) dichiarazioni.set(decl.nome, decl);
    const globali = globaliModulo(istrs);
    const nomiPubblici = new Set(
      [...dichiarazioni.values()].filter((d) => d.pubblica).map((d) => d.nome));
    const privati = new Map(); // nome -> { tipo, costante, nodo }
    for (const decl of dichiarazioni.values())
      if (!decl.pubblica) privati.set(decl.nome, decl);
    for (const [nome, info] of globali)
      if (!nomiPubblici.has(nome) && !privati.has(nome))
        privati.set(nome, { nome, tipo: 'variabile', pubblica: false, costante: info.costante, nodo: info.nodo });
    return {
      percorso, canonico, istruzioni: istrs, principale: !!ePrincipale,
      origineStd: !!origineStd, percorsoStd: null, percorsoDipendenza: null,
      dichiarazioni, globali, privati,
      importazioni: [], esportazioni: new Map(), aliasEsportati: new Map(),
      prefisso: null, espostoPiatto: false, interni: new Map(), scope: null,
      usiTransitivi: [], usiPrimitive: [],
    };
  }
  function infoRecord(record) {
    return {
      percorso: record.percorso, prefisso: record.prefisso,
      principale: record.principale, origineStd: record.origineStd,
      importazioni: record.importazioni.map((e) => ({
        percorso: e.scritto, alias: e.alias, pubblica: e.pubblica,
        modulo: e.a ? e.a.percorso : null,
        origineStd: e.a ? e.a.origineStd : false,
      })),
      esportazioni: [...record.esportazioni.keys()],
      aliasEsportati: [...record.aliasEsportati.keys()],
    };
  }
  const base = (percorso) => (percorso && path ? path.basename(percorso) : 'modulo');
  const internoVoce = (voce) => voce.origine.interni.get(voce.nome) || voce.nome;
  const chiaveVoce = (voce) => `${voce.origine.canonico}:${voce.nome}`;

  // D-13: contenimento sul percorso reale: un symlink dentro la
  // dipendenza (o la libreria) non può puntare fuori
  function dentroReale(dirBase, candidato) {
    if (!fs || !fs.existsSync(candidato)) return true;
    try {
      const baseReale = fs.realpathSync(dirBase);
      const reale = fs.realpathSync(candidato);
      return reale.startsWith(baseReale + path.sep);
    } catch { return true; }
  }
  // risolve il percorso scritto in importa: { percorso, tipo, scritto }
  // tipo: 'std' (flag origineStd), 'dipendenza' o 'locale'
  function risolviImport(istr, fileCorrente) {
    const scritto = istr.percorso.replace(/\\/g, '/');
    if (scritto.startsWith('std/')) {
      const resto = scritto.slice(4);
      for (const radice of radiciLibreria(opzioni, istr)) {
        const candidato = path.resolve(radice, resto);
        if (!candidato.startsWith(path.resolve(radice) + path.sep)) break;
        if (fs && fs.existsSync(candidato)) {
          if (!dentroReale(radice, candidato))
            throw new ErroreDante(
              `import fuori dalla libreria standard: "${scritto}"`, istr.span);
          return { percorso: candidato, tipo: 'std', scritto };
        }
        if (!fs) return { percorso: candidato, tipo: 'std', scritto };
      }
      throw new ErroreDante(
        `modulo della libreria standard non trovato: "${scritto}" (moduli: std/file.dante, std/testo.dante, std/matematica.dante, std/collezioni.dante, std/tempo.dante, std/json.dante, std/csv.dante, std/processo.dante; cercato in ${radiciLibreria(opzioni, istr).join(', ') || 'nessuna cartella libreria'})`,
        istr.span);
    }
    if (!fileCorrente)
      throw new ErroreDante(
        '"importa" funziona solo eseguendo un file .dante da terminale: nel playground i moduli non sono disponibili',
        istr.span);
    const primoSegmento = scritto.split('/')[0];
    if (scritto.includes('/') && !scritto.startsWith('.')) {
      const dirCorrente = path.dirname(fileCorrente);
      if (!manifesti.has(dirCorrente)) manifesti.set(dirCorrente, trovaManifesto(dirCorrente));
      const trovato = manifesti.get(dirCorrente);
      const dep = trovato && trovato.manifesto.dipendenze.find((d) => d.nome === primoSegmento);
      if (dep) {
        const dirDep = dep.percorso
          ? path.resolve(trovato.dir, dep.percorso)
          : path.join(trovato.dir, '.dante', 'dipendenze', dep.nome);
        const candidato = path.resolve(dirDep, scritto.slice(primoSegmento.length + 1));
        if (!candidato.startsWith(dirDep + path.sep) ||
            !dentroReale(dirDep, candidato))
          throw new ErroreDante(
            `import fuori dalla dipendenza "${dep.nome}": "${scritto}"`, istr.span);
        if (!dep.percorso && fs && !fs.existsSync(dirDep))
          throw new ErroreDante(
            `dipendenza git "${dep.nome}" non installata: esegui "dante installa" nella cartella del progetto`,
            istr.span);
        return { percorso: candidato, tipo: 'dipendenza', scritto };
      }
    }
    return { percorso: path.resolve(path.dirname(fileCorrente), scritto), tipo: 'locale', scritto };
  }

  // scoperta del grafo: ogni file letto e analizzato una volta sola;
  // prefisso assegnato in post-ordine (come prima degli alias)
  function scopri(record, catena) {
    for (const istr of record.istruzioni) {
      if (istr.tipo !== 'importa') continue;
      if (!path)
        throw new ErroreDante(
          '"importa" funziona solo eseguendo un file .dante da terminale: nel playground i moduli non sono disponibili',
          istr.span);
      if (!/\.dante$/i.test(istr.percorso.replace(/\\/g, '/')))
        throw new ErroreDante(
          `importa accetta solo file .dante: "${istr.percorso}" non lo è (rinomina il modulo in .dante o correggi il percorso)`,
          istr.span);
      const risolto = risolviImport(istr, record.percorso);
      let canonico = risolto.percorso;
      try { if (fs) canonico = fs.realpathSync(risolto.percorso); } catch { /* sotto: errore chiaro */ }
      if (catena.some((r) => r.canonico === canonico))
        throw new ErroreDante(
          `import circolare: ${[...catena.map((r) => base(r.percorso)), base(risolto.percorso)].join(' importa ')}: i moduli non possono importarsi a vicenda`,
          istr.span);
      const arco = {
        istr, da: record, a: null, alias: istr.alias || null,
        pubblica: !!istr.pubblica, scritto: istr.percorso,
        tipoRisoluzione: risolto.tipo,
      };
      record.importazioni.push(arco);
      if (records.has(canonico)) {
        arco.a = records.get(canonico);
      } else {
        let testoModulo;
        try {
          testoModulo = leggiFile(risolto.percorso);
        } catch (e) {
          if (e && e.code === 'ENOENT')
            throw new ErroreDante(
              `modulo non trovato: "${istr.percorso}" (cercato in ${path.dirname(risolto.percorso)})`, istr.span);
          throw new ErroreDante(`non riesco a leggere il modulo "${istr.percorso}": ${e.message}`, istr.span);
        }
        if (testoModulo === null || testoModulo === undefined)
          throw new ErroreDante(
            '"importa" funziona solo eseguendo un file .dante da terminale: nel playground i moduli non sono disponibili',
            istr.span);
        const modulo = creaRecord({
          percorso: risolto.percorso, canonico,
          istruzioni: analizzaSintassi(testoModulo, risolto.percorso),
          principale: false, origineStd: risolto.tipo === 'std',
        });
        records.set(canonico, modulo);
        arco.a = modulo;
        scopri(modulo, [...catena, modulo]);
        let prefisso = base(risolto.percorso).replace(/\.dante$/i, '')
          .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9_]/g, '_');
        if (prefissiUsati.has(prefisso)) {
          let n = 2;
          while (prefissiUsati.has(prefisso + n)) n++;
          prefisso = prefisso + n;
        }
        prefissiUsati.add(prefisso);
        modulo.prefisso = prefisso;
        ordinePost.push(modulo);
      }
      if (risolto.tipo === 'std') {
        arco.a.origineStd = true;
        if (!arco.a.percorsoStd) arco.a.percorsoStd = risolto.scritto;
      }
      if (risolto.tipo === 'dipendenza' && !arco.a.percorsoDipendenza)
        arco.a.percorsoDipendenza = risolto.scritto;
    }
  }
  principale.prefisso = base(filePrincipale).replace(/\.dante$/i, '')
    .replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9_]/g, '_') || 'principale';
  scopri(principale, [principale]);
  const tutti = [principale, ...ordinePost];

  // origineStd si propaga agli import locali di un modulo std (helper
  // della libreria): il flag viene dal caricamento via std/, mai dal
  // percorso scritto nel sorgente utente
  for (let cambiato = true; cambiato;) {
    cambiato = false;
    for (const record of tutti) {
      if (!record.origineStd) continue;
      for (const arco of record.importazioni)
        if (arco.tipoRisoluzione === 'locale' && arco.a && !arco.a.origineStd) {
          arco.a.origineStd = true;
          cambiato = true;
        }
    }
  }
  // esposto piatto: raggiungibile dal principale con soli import piatti
  {
    const visitati = new Set();
    const visita = (record) => {
      for (const arco of record.importazioni) {
        if (arco.alias || !arco.a) continue;
        arco.a.espostoPiatto = true;
        if (!visitati.has(arco.a.canonico)) {
          visitati.add(arco.a.canonico);
          visita(arco.a);
        }
      }
    };
    visita(principale);
  }
  // nomi interni
  for (const record of tutti) {
    const nomi = new Set([...record.dichiarazioni.keys(), ...record.globali.keys()]);
    for (const nome of nomi) {
      const decl = record.dichiarazioni.get(nome);
      const pubblica = !!(decl && decl.pubblica);
      record.interni.set(nome,
        record.principale || (pubblica && record.espostoPiatto)
          ? nome
          : `${record.prefisso}.${nome}`);
    }
  }
  // esportazioni (proprie pubbliche + ri-esportazioni), in post-ordine
  for (const record of ordinePost) {
    for (const decl of record.dichiarazioni.values())
      if (decl.pubblica)
        record.esportazioni.set(decl.nome, {
          nome: decl.nome, tipo: decl.tipo, costante: decl.costante,
          pubblica: true, proprio: true, origine: record, nodo: decl.nodo,
        });
    for (const arco of record.importazioni) {
      if (!arco.pubblica || !arco.a) continue;
      if (arco.alias) {
        const esistente = record.aliasEsportati.get(arco.alias);
        if (esistente && esistente.target !== arco.a)
          throw new ErroreDante(
            `l'alias "${arco.alias}" è ri-esportato da due moduli diversi in ${base(record.percorso)}: scegli un altro alias`,
            arco.istr.span);
        if (record.esportazioni.has(arco.alias))
          throw new ErroreDante(
            `l'alias ri-esportato "${arco.alias}" collide con il nome pubblico "${arco.alias}" di ${base(record.percorso)}: scegli un altro alias`,
            arco.istr.span);
        record.aliasEsportati.set(arco.alias, { target: arco.a, istr: arco.istr, da: record });
      } else {
        for (const voce of arco.a.esportazioni.values()) {
          const esistente = record.esportazioni.get(voce.nome);
          if (esistente && chiaveVoce(esistente) !== chiaveVoce(voce))
            throw new ErroreDante(
              `il nome pubblico "${voce.nome}" è esportato da due moduli (${base(esistente.origine.percorso)} e ${base(voce.origine.percorso)}): rinomina uno dei due oppure ri-esporta uno dei due con "pubblica importa ... come nome"`,
              (voce.nodo && voce.nodo.span) || arco.istr.span);
          if (record.aliasEsportati.has(voce.nome))
            throw new ErroreDante(
              `il nome ri-esportato "${voce.nome}" collide con l'alias ri-esportato "${voce.nome}" di ${base(record.percorso)}: scegli un altro alias`,
              arco.istr.span);
          if (!esistente)
            record.esportazioni.set(voce.nome, { ...voce, proprio: false, riesportata: true, via: record });
        }
        for (const [alias, info] of arco.a.aliasEsportati) {
          const esistente = record.aliasEsportati.get(alias);
          if (esistente && esistente.target !== info.target)
            throw new ErroreDante(
              `l'alias "${alias}" è ri-esportato da due moduli diversi in ${base(record.percorso)}: scegli un altro alias`,
              arco.istr.span);
          if (!esistente && !record.esportazioni.has(alias))
            record.aliasEsportati.set(alias, { ...info, via: record });
        }
      }
    }
  }

  // --- scope di un file: nomi piatti visibili, alias, privati importati
  function vocePropria(record, nome) {
    const decl = record.dichiarazioni.get(nome);
    const globale = record.globali.get(nome);
    return {
      nome, tipo: decl ? decl.tipo : 'variabile',
      costante: !!(decl ? decl.costante : globale && globale.costante),
      pubblica: !!(decl && decl.pubblica), proprio: true,
      origine: record, nodo: decl ? decl.nodo : globale && globale.nodo,
      diretta: true, via: null,
    };
  }
  function calcolaScope(record) {
    const nomiPiatti = new Map();
    const alias = new Map(); // alias -> { target, diretta, via, istr }
    const privati = new Map(); // nome -> { origine, tipo, costante }
    const segnaPrivati = (modulo) => {
      for (const [nome, info] of modulo.privati)
        if (!privati.has(nome))
          privati.set(nome, { origine: modulo, tipo: info.tipo, costante: info.costante });
    };
    const aggiungiVoce = (voceGrezza, diretta, via) => {
      // proprio = dichiarato in questo file (non nel modulo di origine)
      const voce = { ...voceGrezza, proprio: voceGrezza.origine === record };
      const esistente = nomiPiatti.get(voce.nome);
      if (!esistente) {
        nomiPiatti.set(voce.nome, { ...voce, diretta, via });
        return;
      }
      if (chiaveVoce(esistente) === chiaveVoce(voce)) {
        if (diretta && !esistente.diretta) {
          esistente.diretta = true;
          esistente.via = via;
        }
        return;
      }
      // un nome privato proprio fa ombra al nome piatto importato
      if (esistente.proprio && !esistente.pubblica && !record.principale) return;
      if (voce.proprio && !voce.pubblica && !record.principale) {
        nomiPiatti.set(voce.nome, { ...voce, diretta, via });
        return;
      }
      if (record.principale && (esistente.proprio || voce.proprio)) {
        const importata = esistente.proprio ? voce : esistente;
        throw new ErroreDante(
          `"${voce.nome}" è già importato da ${base(importata.origine.percorso)}: scegli un altro nome nel programma principale oppure importa il modulo con "come nome" e usalo qualificato`,
          ((esistente.proprio ? esistente.nodo : voce.nodo) || {}).span || null);
      }
      throw new ErroreDante(
        `il nome pubblico "${voce.nome}" è esportato da due moduli (${base(esistente.origine.percorso)} e ${base(voce.origine.percorso)}): rinomina uno dei due oppure importa uno dei due con "come nome" e usalo qualificato`,
        (voce.nodo && voce.nodo.span) || null);
    };
    const aggiungiAlias = (nomeAlias, target, diretta, via, istr) => {
      if (nomeAlias.startsWith('_'))
        throw new ErroreDante(
          `l'alias "${nomeAlias}" non è valido: i nomi con prefisso _ sono riservati alle primitive interne della libreria standard`,
          istr && istr.span);
      const esistente = alias.get(nomeAlias);
      if (esistente) {
        if (esistente.target !== target)
          throw new ErroreDante(
            `l'alias "${nomeAlias}" è già usato per il modulo ${base(esistente.target.percorso)}: scegli un altro alias per ${base(target.percorso)}`,
            istr && istr.span);
        if (diretta && !esistente.diretta) esistente.diretta = true;
        return;
      }
      alias.set(nomeAlias, { target, diretta, via, istr });
    };
    // nomi propri prima (i privati fanno ombra agli importati piatti)
    const nomiPropri = new Set([...record.dichiarazioni.keys(), ...record.globali.keys()]);
    for (const nome of nomiPropri) aggiungiVoce(vocePropria(record, nome), true, null);
    // chiusura piatta: esportazioni dirette + transitive via import piatti
    const visitati = new Map(); // canonico -> diretta già processata
    const visitaPiatta = (modulo, diretta, viaIntermedio) => {
      const gia = visitati.get(modulo.canonico);
      if (gia === true || (gia === false && !diretta)) {
        // già processato con almeno la stessa diretta: niente da fare,
        // ma i privati vanno comunque segnati una volta
        if (gia === undefined) segnaPrivati(modulo);
        return;
      }
      visitati.set(modulo.canonico, diretta);
      segnaPrivati(modulo);
      // via = modulo intermedio diretto da cui il nome transitivo
      // arriva in questo file (per l'avviso deprecato)
      const via = diretta ? modulo : viaIntermedio;
      for (const voce of modulo.esportazioni.values())
        aggiungiVoce(voce, diretta, via);
      for (const [nomeAlias, info] of modulo.aliasEsportati)
        aggiungiAlias(nomeAlias, info.target, diretta, via, info.istr);
      for (const arco of modulo.importazioni)
        if (!arco.alias && arco.a)
          visitaPiatta(arco.a, false, diretta ? modulo : viaIntermedio);
    };
    const aliasDiretti = new Set();
    for (const arco of record.importazioni) {
      if (!arco.a) continue;
      if (arco.alias) {
        if (aliasDiretti.has(arco.alias))
          throw new ErroreDante(
            `alias "${arco.alias}" duplicato: ogni alias di modulo si dichiara una volta sola in un file`,
            arco.istr.span);
        aliasDiretti.add(arco.alias);
        aggiungiAlias(arco.alias, arco.a, true, null, arco.istr);
        segnaPrivati(arco.a);
      } else {
        visitaPiatta(arco.a, true);
      }
    }
    // conflitti alias / nomi piatti e locali
    const localiPerFunzione = [];
    for (const istr of record.istruzioni)
      if (istr.tipo === 'funzione')
        localiPerFunzione.push({ fn: istr, dettaglio: localiFunzione(istr) });
    for (const [nomeAlias, info] of alias) {
      const voce = nomiPiatti.get(nomeAlias);
      if (voce)
        throw new ErroreDante(
          voce.proprio
            ? `l'alias "${nomeAlias}" collide con ${voce.tipo === 'variabile' ? 'la variabile' : `la dichiarazione`} "${nomeAlias}" di questo file: scegli un altro alias per il modulo ${base(info.target.percorso)}`
            : `l'alias "${nomeAlias}" collide con il nome piatto "${nomeAlias}" importato da ${base(voce.origine.percorso)}: scegli un altro alias`,
          info.istr && info.istr.span);
      for (const { dettaglio } of localiPerFunzione) {
        const locale = [...dettaglio.parametri, ...dettaglio.assegnazioni,
          ...dettaglio.cicli, ...dettaglio.catture].find((l) => l.nome === nomeAlias);
        if (locale)
          throw new ErroreDante(
            `l'alias "${nomeAlias}" collide con il nome locale "${nomeAlias}" usato in questo file: scegli un altro alias per il modulo ${base(info.target.percorso)}`,
            locale.nodo && locale.nodo.span);
      }
    }
    // conflitti locali / nomi piatti importati o pubblici propri: la
    // semantica interna di un modulo non deve dipendere da come viene
    // importato (piatto o come alias)
    for (const { fn, dettaglio } of localiPerFunzione) {
      for (const parametro of dettaglio.parametri) {
        const voce = nomiPiatti.get(parametro.nome);
        if (voce && voce.tipo === 'funzione' && (!voce.proprio || voce.pubblica))
          throw new ErroreDante(
            `il parametro "${parametro.nome}" ha lo stesso nome di una funzione: scegli un altro nome`,
            parametro.nodo && parametro.nodo.span);
      }
      const localiDichiarati = [...dettaglio.assegnazioni, ...dettaglio.cicli, ...dettaglio.catture];
      for (const locale of localiDichiarati) {
        const voce = nomiPiatti.get(locale.nome);
        if (!voce) continue;
        if (voce.proprio && !voce.pubblica && !record.principale) continue; // ombra sul privato proprio
        // globale propria dichiarata dopo la funzione: la locale la
        // precede nel testo e resta lecita (semantica storica)
        if (voce.proprio && voce.tipo === 'variabile' && voce.nodo && voce.nodo.span &&
            fn.span && voce.nodo.span.inizio > fn.span.inizio) continue;
        // Eccezione systems (come in tipi.js): globale di tipo
        // fisso/puntatore/booleano è stato kernel, riassegnabile.
        if (eGlobaleSystems(voce)) continue;
        const span = locale.nodo && locale.nodo.span;
        if (voce.costante)
          throw new ErroreDante(
            `"${locale.nome}" è una costante: non si può riassegnare. Il legame è fisso, ma il contenuto resta modificabile (esempio aggiungi su una lista costante)`,
            span);
        if (voce.tipo === 'funzione')
          throw new ErroreDante(
            `"${locale.nome}" è già il nome di una funzione: una variabile non può chiamarsi così`, span);
        if (voce.tipo === 'struttura' || voce.tipo === 'enumerazione')
          throw new ErroreDante(
            `"${locale.nome}" è già il nome di un tipo: una variabile non può chiamarsi così`, span);
        throw new ErroreDante(
          `"${locale.nome}" è una variabile globale: dentro una funzione le globali si leggono ma non si riassegnano, usa un altro nome per la variabile locale`,
          span);
      }
    }
    record.scope = { nomiPiatti, alias, privati, localiPerFunzione };
    return record.scope;
  }
  for (const record of tutti) calcolaScope(record);

  // --- riscrittura dei riferimenti di un file sui nomi interni
  function percorsoImportDiretto(daRecord, origine) {
    if (origine.percorsoStd) return origine.percorsoStd;
    if (origine.percorsoDipendenza) return origine.percorsoDipendenza;
    if (!daRecord.percorso || !origine.percorso || !path) return base(origine.percorso);
    const relativo = path.relative(path.dirname(daRecord.percorso), origine.percorso)
      .split(path.sep).join('/');
    return relativo || base(origine.percorso);
  }
  function riscriviRecord(record) {
    const scope = record.scope;
    const errore = (messaggio, nodo) => {
      throw new ErroreDante(messaggio, nodo && nodo.span ? nodo.span : null);
    };
    const registraUsoPiatto = (voce, nodo) => {
      if (!voce || voce.proprio || voce.diretta) return;
      record.usiTransitivi.push({
        nome: voce.nome, file: record.percorso,
        riga: nodo ? nodo.riga : null, colonna: nodo ? nodo.colonna : null,
        span: nodo ? nodo.span : null, origineStd: record.origineStd,
        origine: voce.origine.percorso,
        via: voce.via ? voce.via.percorso : null,
        suggerimento: percorsoImportDiretto(record, voce.origine),
      });
    };
    const errorePrivato = (nome, origine, nodo, visualizzato) => {
      errore(
        `"${visualizzato || nome}" è privata in ${base(origine.percorso)}: solo le dichiarazioni "pubblica" sono visibili fuori dal modulo, rendila pubblica per usarla da qui`,
        nodo);
    };
    const moduloIndovinato = (nome) => ordinePost.find((m) =>
      m.prefisso === nome ||
      base(m.percorso).replace(/\.dante$/i, '') === nome);
    const erroreQualificatore = (parti, nodo) => {
      const primo = parti[0];
      const catena = parti.join('.');
      const voce = scope.nomiPiatti.get(primo);
      if (voce && (voce.tipo === 'struttura' || voce.tipo === 'enumerazione') &&
          parti.length > 2)
        errore(`"${catena}" non è un nome valido: ${primo} è un tipo, usa ${primo}.${parti[1]} per la variante oppure dichiara un alias di modulo`, nodo);
      const candidato = moduloIndovinato(primo);
      if (candidato && parti[1] && candidato.privati.has(parti[1]))
        errore(
          `"${catena}" è privata in ${base(candidato.percorso)}: i nomi privati non sono accessibili fuori dal modulo, nemmeno indovinando il prefisso; rendila pubblica e importala (piatta o con "come ${primo}")`,
          nodo);
      if (candidato)
        errore(
          `"${primo}" non è un alias di modulo dichiarato in questo file: per l'accesso qualificato scrivi importa "${percorsoImportDiretto(record, candidato)}" come ${primo}, oppure usa il nome pubblico senza prefisso se lo importi piatto`,
          nodo);
      errore(
        `"${primo}" non è un alias di modulo dichiarato in questo file: l'accesso qualificato richiede importa "..." come ${primo}`,
        nodo);
    };
    // risolve alias[.sottomodulo...].membro: restituisce modulo, voce
    // (o null se privato/mancante, con errore già sollevato), resto
    function risolviQualificato(parti, nodo, { tipoAtteso = false } = {}) {
      const infoAlias = scope.alias.get(parti[0]);
      let modulo = infoAlias.target;
      let consumati = 1;
      // segmenti namespace ri-esportati (alias.sottomodulo.membro)
      while (consumati < parti.length - 1 &&
             modulo.aliasEsportati.has(parti[consumati])) {
        modulo = modulo.aliasEsportati.get(parti[consumati]).target;
        consumati++;
      }
      if (consumati >= parti.length)
        errore(`"${parti.join('.')}" è un modulo: usa un suo nome pubblico, esempio ${parti.join('.')}.funzione()`, nodo);
      const membro = parti[consumati];
      const visualizzato = parti.slice(0, consumati + 1).join('.');
      const voce = modulo.esportazioni.get(membro);
      if (!voce) {
        if (modulo.privati.has(membro))
          errorePrivato(membro, modulo, nodo, visualizzato);
        const pubblici = [...modulo.esportazioni.keys()];
        errore(
          `"${parti.slice(0, consumati).join('.')}" non ha un nome pubblico "${membro}"` +
            (pubblici.length ? ` (nomi pubblici: ${pubblici.join(', ')})` : ' (il modulo non esporta nomi)'),
          nodo);
      }
      if (!infoAlias.diretta && !record.origineStd) {
        record.usiTransitivi.push({
          nome: parti[0], file: record.percorso,
          riga: nodo ? nodo.riga : null, colonna: nodo ? nodo.colonna : null,
          span: nodo ? nodo.span : null, origineStd: record.origineStd,
          origine: infoAlias.target.percorso,
          via: infoAlias.via ? infoAlias.via.percorso : null,
          suggerimento: percorsoImportDiretto(record, infoAlias.target),
          alias: true,
        });
      }
      return { modulo, voce, membro, visualizzato, resto: parti.slice(consumati + 1) };
    }
    function riscriviTipo(tipo, nodo, pubblicaDi = null) {
      if (!tipo) return tipo;
      return tipo.replace(/[\p{L}_][\p{L}\p{M}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{M}\p{N}_]*)*/gu,
        (catena) => {
          const parti = catena.split('.');
          if (parti.length > 1) {
            if (!scope.alias.has(parti[0])) erroreQualificatore(parti, nodo);
            const { voce } = risolviQualificato(parti, nodo, { tipoAtteso: true });
            if (voce.tipo !== 'struttura' && voce.tipo !== 'enumerazione')
              errore(`"${catena}" non è un tipo: è ${voce.tipo === 'funzione' ? 'una funzione' : 'una variabile'} pubblica del modulo`, nodo);
            return internoVoce(voce);
          }
          const nome = parti[0];
          if (TIPI_BASE.has(nome)) return nome;
          const voce = scope.nomiPiatti.get(nome);
          if (voce && (voce.tipo === 'struttura' || voce.tipo === 'enumerazione')) {
            if (pubblicaDi && voce.proprio && !voce.pubblica)
              errore(
                `"${pubblicaDi}" è pubblica ma usa un tipo privato del modulo in "${tipo}": rendi pubblico anche quel tipo o cambia la firma`,
                nodo);
            registraUsoPiatto(voce, nodo);
            return internoVoce(voce);
          }
          if (!voce && scope.privati.has(nome))
            errorePrivato(nome, scope.privati.get(nome).origine, nodo);
          return nome;
        });
    }
    const nodoNome = (nomeInterno, visualizzato, riferimento) => ({
      tipo: 'nome', nome: nomeInterno, nomeVisualizzato: visualizzato,
      riga: riferimento.riga, colonna: riferimento.colonna, span: riferimento.span,
    });
    function appiattisciCampo(expr) {
      const parti = [];
      let corrente = expr;
      while (corrente && corrente.tipo === 'campo') {
        parti.unshift(corrente.campo);
        corrente = corrente.oggetto;
      }
      if (!corrente || corrente.tipo !== 'nome') return null;
      return [corrente.nome, ...parti];
    }
    function catenaCampi(radice, campi, riferimento) {
      let corrente = radice;
      for (const campo of campi)
        corrente = {
          tipo: 'campo', oggetto: corrente, campo,
          riga: riferimento.riga, colonna: riferimento.colonna, span: riferimento.span,
        };
      return corrente;
    }
    function riscriviQualificatoCampo(expr, parti) {
      const { voce, visualizzato, resto } = risolviQualificato(parti, expr);
      if (!resto.length) {
        if (voce.tipo === 'variabile')
          return nodoNome(internoVoce(voce), visualizzato, expr);
        if (voce.tipo === 'funzione')
          errore(`"${visualizzato}" è una funzione: chiamala con le parentesi, esempio ${visualizzato}(...)`, expr);
        if (voce.tipo === 'struttura')
          errore(`"${visualizzato}" è una struttura: creala con i campi nominati, esempio ${visualizzato}(campo: valore)`, expr);
        errore(`"${visualizzato}" è una enumerazione: usa una variante, esempio ${visualizzato}.${'Variante'}`, expr);
      }
      if (voce.tipo === 'enumerazione' && resto.length === 1) {
        expr.oggetto = nodoNome(internoVoce(voce), visualizzato, expr);
        expr.campo = resto[0];
        return expr;
      }
      if (voce.tipo === 'variabile')
        return catenaCampi(nodoNome(internoVoce(voce), visualizzato, expr), resto, expr);
      errore(
        `"${visualizzato}" è ${voce.tipo === 'funzione' ? 'una funzione' : voce.tipo === 'struttura' ? 'una struttura' : 'una enumerazione'}: non ha un campo "${resto[0]}"`,
        expr);
      return expr;
    }
    function riscriviArgomenti(expr, locali) {
      // indirizzo_funzione(nome): argomento nome nudo di funzione, non
      // un'espressione variabile; riscrivi sul nome interno del modulo
      if (expr.nome === 'indirizzo_funzione' && expr.argomenti.length === 1 &&
          expr.argomenti[0].tipo === 'nome') {
        const voce = scope.nomiPiatti.get(expr.argomenti[0].nome);
        if (voce && voce.tipo === 'funzione') {
          registraUsoPiatto(voce, expr.argomenti[0]);
          expr.argomenti[0].nome = internoVoce(voce);
        }
        return;
      }
      expr.argomenti = expr.argomenti.map((a) => riscriviEspressione(a, locali));
      (expr.argomentiNominati || []).forEach((a) => {
        a.valore = riscriviEspressione(a.valore, locali);
      });
    }
    function riscriviEspressione(expr, locali) {
      if (!expr || typeof expr !== 'object') return expr;
      switch (expr.tipo) {
        case 'nome': {
          if (locali && locali.has(expr.nome)) return expr;
          const voce = scope.nomiPiatti.get(expr.nome);
          if (voce) {
            if (voce.tipo === 'variabile') {
              registraUsoPiatto(voce, expr);
              if (internoVoce(voce) !== expr.nome) expr.nomeVisualizzato = expr.nome;
              expr.nome = internoVoce(voce);
              return expr;
            }
            if (voce.tipo === 'funzione')
              errore(`"${expr.nome}" è una funzione: chiamala con le parentesi, esempio ${expr.nome}(...)`, expr);
            if (voce.tipo === 'struttura')
              errore(`"${expr.nome}" è una struttura: creala con i campi nominati, esempio ${expr.nome}(campo: valore)`, expr);
            errore(`"${expr.nome}" è una enumerazione: usa una variante, esempio ${expr.nome}.Variante`, expr);
          }
          if (scope.privati.has(expr.nome))
            errorePrivato(expr.nome, scope.privati.get(expr.nome).origine, expr);
          return expr;
        }
        case 'campo': {
          const parti = appiattisciCampo(expr);
          if (parti && scope.alias.has(parti[0]) && !(locali && locali.has(parti[0])))
            return riscriviQualificatoCampo(expr, parti);
          if (parti && !(locali && locali.has(parti[0]))) {
            const voce = scope.nomiPiatti.get(parti[0]);
            if (voce && voce.tipo === 'enumerazione' && parti.length === 2) {
              registraUsoPiatto(voce, expr);
              expr.oggetto.nome = internoVoce(voce);
              return expr;
            }
            if (voce && (voce.tipo === 'funzione' || voce.tipo === 'struttura'))
              errore(`"${parti[0]}" è ${voce.tipo === 'funzione' ? 'una funzione' : 'una struttura'}: non ha un campo "${parti[1]}"`, expr);
            if (!voce && (scope.privati.has(parti[0]) || moduloIndovinato(parti[0])))
              erroreQualificatore(parti, expr);
          }
          expr.oggetto = riscriviEspressione(expr.oggetto, locali);
          return expr;
        }
        case 'chiamata': {
          if (expr.oggetto) {
            const partiOggetto = expr.oggetto.tipo === 'nome'
              ? [expr.oggetto.nome]
              : appiattisciCampo(expr.oggetto);
            const parti = partiOggetto ? [...partiOggetto, expr.variante] : null;
            if (parti && scope.alias.has(parti[0]) && !(locali && locali.has(parti[0]))) {
              const { voce, visualizzato, resto } = risolviQualificato(parti, expr);
              if (!resto.length && (voce.tipo === 'funzione' || voce.tipo === 'struttura')) {
                expr.nome = internoVoce(voce);
                expr.nomeVisualizzato = visualizzato;
                expr.oggetto = null;
                expr.variante = null;
              } else if (resto.length === 1 && voce.tipo === 'enumerazione') {
                expr.oggetto = nodoNome(internoVoce(voce), visualizzato, expr);
                expr.variante = resto[0];
              } else if (!resto.length && voce.tipo === 'enumerazione') {
                errore(`"${visualizzato}" è una enumerazione: usa una variante, esempio ${visualizzato}.Variante(...)`, expr);
              } else if (!resto.length && voce.tipo === 'variabile') {
                errore(`"${visualizzato}" è una variabile${voce.costante ? ' costante' : ''}, non una funzione`, expr);
              } else {
                // chiamata di campo su valore qualificato: la rifiuta il
                // controllo tipi con il suo messaggio
                expr.oggetto = riscriviEspressione(expr.oggetto, locali);
              }
              riscriviArgomenti(expr, locali);
              return expr;
            }
            if (expr.oggetto.tipo === 'nome' && !(locali && locali.has(expr.oggetto.nome))) {
              const voce = scope.nomiPiatti.get(expr.oggetto.nome);
              if (voce && voce.tipo === 'enumerazione') {
                registraUsoPiatto(voce, expr);
                expr.oggetto.nome = internoVoce(voce);
                riscriviArgomenti(expr, locali);
                return expr;
              }
              if (!voce && (scope.privati.has(expr.oggetto.nome) ||
                  moduloIndovinato(expr.oggetto.nome)))
                erroreQualificatore([expr.oggetto.nome, expr.variante], expr);
            }
            expr.oggetto = riscriviEspressione(expr.oggetto, locali);
            riscriviArgomenti(expr, locali);
            return expr;
          }
          // chiamata con nome piatto
          if (expr.nome && expr.nome.startsWith('_') &&
              !(locali && locali.has(expr.nome)) && !scope.nomiPiatti.has(expr.nome))
            record.usiPrimitive.push({
              nome: expr.nome, file: record.percorso,
              riga: expr.riga, colonna: expr.colonna, span: expr.span,
              origineStd: record.origineStd,
            });
          const voce = expr.nome ? scope.nomiPiatti.get(expr.nome) : null;
          if (voce && !(locali && locali.has(expr.nome) && voce.tipo !== 'struttura')) {
            if (voce.tipo === 'funzione' || voce.tipo === 'struttura') {
              registraUsoPiatto(voce, expr);
              if (internoVoce(voce) !== expr.nome) expr.nomeVisualizzato = expr.nome;
              expr.nome = internoVoce(voce);
            } else if (voce.tipo === 'enumerazione') {
              errore(`"${expr.nome}" è una enumerazione: usa una variante, esempio ${expr.nome}.Variante`, expr);
            } else if (!(locali && locali.has(expr.nome))) {
              errore(`"${expr.nome}" è una variabile${voce.costante ? ' costante' : ''}, non una funzione`, expr);
            }
          } else if (!voce && expr.nome && !(locali && locali.has(expr.nome)) &&
                     scope.privati.has(expr.nome)) {
            errorePrivato(expr.nome, scope.privati.get(expr.nome).origine, expr);
          }
          riscriviArgomenti(expr, locali);
          return expr;
        }
        case 'indice':
          expr.lista = riscriviEspressione(expr.lista, locali);
          expr.indice = riscriviEspressione(expr.indice, locali);
          return expr;
        case 'binaria':
          expr.sx = riscriviEspressione(expr.sx, locali);
          expr.dx = riscriviEspressione(expr.dx, locali);
          return expr;
        case 'unaria': case 'prova': case 'conversione_puntatore':
          expr.expr = riscriviEspressione(expr.expr, locali);
          return expr;
        case 'lista':
          expr.elementi = expr.elementi.map((e) => riscriviEspressione(e, locali));
          return expr;
        case 'dizionario':
          expr.coppie.forEach((c) => {
            c.chiave = riscriviEspressione(c.chiave, locali);
            c.valore = riscriviEspressione(c.valore, locali);
          });
          return expr;
        default:
          return expr; // letterale, chiedi
      }
    }

    function riscriviDestinazione(istr, locali) {
      const dest = istr.destinazione;
      const parti = dest.tipo === 'campo' ? appiattisciCampo(dest) : null;
      if (parti && scope.alias.has(parti[0]) && !(locali && locali.has(parti[0]))) {
        const { voce, visualizzato, resto } = risolviQualificato(parti, dest);
        if (!resto.length) {
          if (voce.tipo !== 'variabile')
            errore(`"${visualizzato}" è ${voce.tipo === 'funzione' ? 'una funzione' : 'un tipo'}: non si può assegnare`, dest);
          // assegnazione alla globale qualificata stessa (costante:
          // la rifiuta il controllo tipi con nomeVisualizzato)
          istr.nome = internoVoce(voce);
          istr.nomeVisualizzato = visualizzato;
          istr.destinazione = null;
          return;
        }
        if (voce.tipo === 'variabile') {
          istr.destinazione = catenaCampi(
            nodoNome(internoVoce(voce), visualizzato, dest), resto, dest);
          return;
        }
        errore(`"${visualizzato}" non ha un campo assegnabile "${resto[0]}"`, dest);
      }
      istr.destinazione = riscriviEspressione(dest, locali);
    }
    function riscriviBlocco(istruzioniBlocco, locali, primoLivello) {
      for (const istr of istruzioniBlocco) riscriviIstruzione(istr, locali, primoLivello);
    }
    function riscriviIstruzione(istr, locali, primoLivello) {
      switch (istr.tipo) {
        case 'importa':
          return; // primo livello: rimosso in assemblaggio; annidato: errore tipi
        case 'funzione': {
          const pubblicaDi = istr.pubblica && primoLivello ? istr.nome : null;
          istr.parametri.forEach((p) => { p.tipo = riscriviTipo(p.tipo, istr, pubblicaDi); });
          istr.tipoRestituito = riscriviTipo(istr.tipoRestituito, istr, pubblicaDi);
          if (primoLivello && record.interni.has(istr.nome)) {
            if (record.interni.get(istr.nome) !== istr.nome)
              istr.nomeVisualizzato = istr.nome;
            istr.nome = record.interni.get(istr.nome);
          }
          const dettaglio = scope.localiPerFunzione.find((l) => l.fn === istr);
          const det = dettaglio ? dettaglio.dettaglio : localiFunzione(istr);
          const localiEffettivi = new Set(det.nomi);
          const ombre = new Set([...det.parametri, ...det.cicli, ...det.catture]
            .map((l) => l.nome));
          for (const nome of localiEffettivi)
            if (!ombre.has(nome) && eGlobaleSystems(scope.nomiPiatti.get(nome)))
              localiEffettivi.delete(nome);
          riscriviBlocco(istr.corpo, localiEffettivi, false);
          return;
        }
        case 'struttura': {
          const pubblicaDi = istr.pubblica && primoLivello ? istr.nome : null;
          istr.campi.forEach((c) => { c.tipo = riscriviTipo(c.tipo, c, pubblicaDi); });
          if (primoLivello && record.interni.has(istr.nome)) istr.nome = record.interni.get(istr.nome);
          return;
        }
        case 'enumerazione': {
          const pubblicaDi = istr.pubblica && primoLivello ? istr.nome : null;
          istr.varianti.forEach((v) => {
            v.tipi = v.tipi.map((t) => riscriviTipo(t, v, pubblicaDi));
          });
          if (primoLivello && record.interni.has(istr.nome)) istr.nome = record.interni.get(istr.nome);
          return;
        }
        case 'assegna': {
          const pubblicaDi = istr.pubblica && primoLivello ? istr.nome : null;
          istr.tipoDichiarato = riscriviTipo(istr.tipoDichiarato, istr, pubblicaDi);
          istr.valore = riscriviEspressione(istr.valore, locali);
          if (istr.destinazione) riscriviDestinazione(istr, locali);
          else if (locali && istr.nome && !locali.has(istr.nome) &&
              eGlobaleSystems(scope.nomiPiatti.get(istr.nome))) {
            const interno = internoVoce(scope.nomiPiatti.get(istr.nome));
            if (interno !== istr.nome) istr.nomeVisualizzato = istr.nome;
            istr.nome = interno;
          } else if (!locali && istr.nome && record.interni.has(istr.nome)) {
            if (record.interni.get(istr.nome) !== istr.nome)
              istr.nomeVisualizzato = istr.nome;
            istr.nome = record.interni.get(istr.nome);
          }
          return;
        }
        case 'per': {
          istr.lista = riscriviEspressione(istr.lista, locali);
          if (!locali && record.interni.has(istr.variabile)) {
            if (record.interni.get(istr.variabile) !== istr.variabile)
              istr.nomeVisualizzato = istr.variabile;
            istr.variabile = record.interni.get(istr.variabile);
          }
          riscriviBlocco(istr.corpo, locali, false);
          return;
        }
        case 'scegli': {
          istr.valore = riscriviEspressione(istr.valore, locali);
          for (const caso of istr.casi) {
            const modello = caso.modello;
            if (modello.tipo === 'variante')
              modello.nomeTipo = riscriviTipo(modello.nomeTipo, modello);
            if (!locali) {
              const rinominaCattura = (nome) =>
                nome && nome !== '_' && record.interni.has(nome)
                  ? record.interni.get(nome) : nome;
              if (modello.nome) modello.nome = rinominaCattura(modello.nome);
              if (modello.nomi) modello.nomi = modello.nomi.map(rinominaCattura);
            }
            riscriviBlocco(caso.corpo, locali, false);
          }
          return;
        }
        case 'se':
          for (const ramo of istr.rami) {
            ramo.condizione = riscriviEspressione(ramo.condizione, locali);
            riscriviBlocco(ramo.corpo, locali, false);
          }
          if (istr.altrimenti) riscriviBlocco(istr.altrimenti, locali, false);
          return;
        case 'mentre':
          istr.condizione = riscriviEspressione(istr.condizione, locali);
          riscriviBlocco(istr.corpo, locali, false);
          return;
        case 'ripeti':
          istr.volte = riscriviEspressione(istr.volte, locali);
          riscriviBlocco(istr.corpo, locali, false);
          return;
        case 'pericoloso':
          riscriviBlocco(istr.corpo, locali, false);
          return;
        case 'scrivi':
          istr.argomenti = istr.argomenti.map((a) => riscriviEspressione(a, locali));
          return;
        case 'restituisci':
          if (istr.valore) istr.valore = riscriviEspressione(istr.valore, locali);
          return;
        case 'espressione':
          istr.expr = riscriviEspressione(istr.expr, locali);
          return;
        default:
          return; // salta, fermati
      }
    }
    riscriviBlocco(record.istruzioni, null, true);
  }
  for (const record of [...ordinePost, principale]) riscriviRecord(record);

  const uniti = [];
  for (const record of [...ordinePost, principale]) {
    for (const istr of record.istruzioni) {
      if (istr.tipo === 'importa') continue;
      istr.origineStd = record.origineStd;
      istr.fileModulo = record.percorso;
      uniti.push(istr);
    }
  }
  uniti.metadatiModuli = {
    principale: infoRecord(principale),
    moduli: ordinePost.map(infoRecord),
    usiTransitivi: tutti.flatMap((r) => r.usiTransitivi),
    usiPrimitive: tutti.flatMap((r) => r.usiPrimitive),
  };
  return uniti;
}

module.exports = { caricaProgramma, radiciLibreria };

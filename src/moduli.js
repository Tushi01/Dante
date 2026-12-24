'use strict';
// Moduli e import (0.6): `importa "file.dante"` a primo livello, percorso
// relativo al file che importa. Solo le dichiarazioni `pubblica` di un
// modulo sono visibili fuori; le altre sono private del modulo e vengono
// rinominate internamente (modulo.nome) così non collidono né si vedono.
// I nomi pubblici importati entrano nello spazio dei nomi del programma
// (niente prefisso): se due moduli esportano lo stesso nome è un errore.
// Gli import sono transitivi e ogni file si carica una volta sola; i cicli
// di import sono un errore. Il codice di primo livello di un modulo gira
// prima di quello di chi lo importa, in ordine di import.
const { ErroreDante } = require('./errori.js');
const { analizzaSintassi } = require('./parser.js');
const { trovaManifesto } = require('./progetto.js');

function fsNode() {
  try { return require('fs'); } catch { return null; }
}
function pathNode() {
  try { return require('path'); } catch { return null; }
}

// rinomina i riferimenti a nomi privati dentro un modulo; i nomi locali
// (parametri, variabili di funzione, catture) fanno ombra e non si toccano
function rinominaTipo(tipo, mappa) {
  if (!tipo) return tipo;
  return tipo.replace(/[\p{L}_][\p{L}\p{M}\p{N}_]*/gu,
    (parola) => mappa.get(parola) || parola);
}
function nomiLocaliFunzione(fn) {
  const locali = new Set(fn.parametri.map((p) => p.nome));
  const visita = (istruzioni) => {
    for (const istr of istruzioni) {
      if (istr.tipo === 'assegna' && istr.nome) locali.add(istr.nome);
      if (istr.tipo === 'per') locali.add(istr.variabile);
      if (istr.tipo === 'scegli') {
        for (const caso of istr.casi) {
          if (caso.modello.nome && caso.modello.nome !== '_') locali.add(caso.modello.nome);
          (caso.modello.nomi || []).forEach((n) => { if (n !== '_') locali.add(n); });
        }
      }
      if (istr.rami) istr.rami.forEach((r) => visita(r.corpo));
      if (istr.altrimenti) visita(istr.altrimenti);
      if (istr.corpo && istr.tipo !== 'funzione') visita(istr.corpo);
      if (istr.casi) istr.casi.forEach((c) => visita(c.corpo));
    }
  };
  visita(fn.corpo);
  return locali;
}
function rinominaEspressione(expr, mappa, locali) {
  if (!expr || typeof expr !== 'object') return;
  if (expr.tipo === 'nome' && !locali.has(expr.nome) && mappa.has(expr.nome))
    expr.nome = mappa.get(expr.nome);
  if (expr.tipo === 'chiamata') {
    if (expr.nome && !locali.has(expr.nome) && mappa.has(expr.nome))
      expr.nome = mappa.get(expr.nome);
    if (expr.oggetto && expr.oggetto.tipo === 'nome' && mappa.has(expr.oggetto.nome))
      expr.oggetto.nome = mappa.get(expr.oggetto.nome);
  }
  if (expr.tipo === 'campo' && expr.oggetto && expr.oggetto.tipo === 'nome' &&
      !locali.has(expr.oggetto.nome) && mappa.has(expr.oggetto.nome))
    expr.oggetto.nome = mappa.get(expr.oggetto.nome);
  for (const chiave of Object.keys(expr)) {
    const v = expr[chiave];
    if (Array.isArray(v)) v.forEach((e) => rinominaEspressione(e && e.valore ? e.valore : e, mappa, locali));
    else if (v && typeof v === 'object' && v.tipo) rinominaEspressione(v, mappa, locali);
  }
  if (expr.coppie) expr.coppie.forEach((c) => {
    rinominaEspressione(c.chiave, mappa, locali);
    rinominaEspressione(c.valore, mappa, locali);
  });
}
function rinominaIstruzioni(istruzioni, mappa, locali) {
  for (const istr of istruzioni) {
    if (istr.tipo === 'funzione') {
      istr.parametri.forEach((p) => { p.tipo = rinominaTipo(p.tipo, mappa); });
      istr.tipoRestituito = rinominaTipo(istr.tipoRestituito, mappa);
      rinominaIstruzioni(istr.corpo, mappa, nomiLocaliFunzione(istr));
      continue;
    }
    if (istr.tipo === 'struttura') {
      istr.campi.forEach((c) => { c.tipo = rinominaTipo(c.tipo, mappa); });
      continue;
    }
    if (istr.tipo === 'enumerazione') {
      istr.varianti.forEach((v) => { v.tipi = v.tipi.map((t) => rinominaTipo(t, mappa)); });
      continue;
    }
    if (istr.tipo === 'assegna') {
      istr.tipoDichiarato = rinominaTipo(istr.tipoDichiarato, mappa);
      // al primo livello del modulo il nome assegnato è la globale stessa:
      // se è privata va rinominata; dentro una funzione è una locale
      if (istr.nome && !locali.has(istr.nome) && mappa.has(istr.nome))
        istr.nome = mappa.get(istr.nome);
      if (istr.destinazione) rinominaEspressione(istr.destinazione, mappa, locali);
      rinominaEspressione(istr.valore, mappa, locali);
      continue;
    }
    if (istr.tipo === 'scegli') {
      rinominaEspressione(istr.valore, mappa, locali);
      for (const caso of istr.casi) {
        if (caso.modello.tipo === 'variante' && mappa.has(caso.modello.nomeTipo))
          caso.modello.nomeTipo = mappa.get(caso.modello.nomeTipo);
        // cattura al primo livello del modulo: è una globale privata
        if (caso.modello.nome && caso.modello.nome !== '_' &&
            !locali.has(caso.modello.nome) && mappa.has(caso.modello.nome))
          caso.modello.nome = mappa.get(caso.modello.nome);
        if (caso.modello.nomi)
          caso.modello.nomi = caso.modello.nomi.map((n) =>
            n !== '_' && !locali.has(n) && mappa.has(n) ? mappa.get(n) : n);
        rinominaIstruzioni(caso.corpo, mappa, locali);
      }
      continue;
    }
    if (istr.tipo === 'per' && !locali.has(istr.variabile) && mappa.has(istr.variabile))
      istr.variabile = mappa.get(istr.variabile);
    for (const chiave of ['argomenti', 'condizione', 'volte', 'lista', 'expr', 'valore'])
      if (istr[chiave]) {
        const v = istr[chiave];
        if (Array.isArray(v)) v.forEach((e) => rinominaEspressione(e, mappa, locali));
        else rinominaEspressione(v, mappa, locali);
      }
    if (istr.rami) istr.rami.forEach((r) => {
      rinominaEspressione(r.condizione, mappa, locali);
      rinominaIstruzioni(r.corpo, mappa, locali);
    });
    if (istr.altrimenti) rinominaIstruzioni(istr.altrimenti, mappa, locali);
    if (istr.corpo) rinominaIstruzioni(istr.corpo, mappa, locali);
  }
}

function dichiarazioniModulo(istruzioni) {
  const decl = [];
  for (const istr of istruzioni) {
    if (['funzione', 'struttura', 'enumerazione'].includes(istr.tipo))
      decl.push({ nome: istr.nome, pubblica: !!istr.pubblica, nodo: istr });
    else if (istr.tipo === 'assegna' && istr.nome && istr.operatore === '=' &&
             !decl.some((d) => d.nome === istr.nome))
      decl.push({ nome: istr.nome, pubblica: !!istr.pubblica, nodo: istr });
  }
  return decl;
}
// tutte le globali di un modulo (anche dichiarate in rami/cicli di primo
// livello): se non sono pubbliche sono private e vanno rinominate
function globaliModulo(istruzioni, nomi = new Set()) {
  for (const istr of istruzioni) {
    if (istr.tipo === 'funzione') continue;
    if (istr.tipo === 'assegna' && istr.nome) nomi.add(istr.nome);
    if (istr.tipo === 'per') nomi.add(istr.variabile);
    if (istr.tipo === 'scegli') {
      for (const caso of istr.casi) {
        if (caso.modello.nome && caso.modello.nome !== '_') nomi.add(caso.modello.nome);
        (caso.modello.nomi || []).forEach((n) => { if (n !== '_') nomi.add(n); });
        globaliModulo(caso.corpo, nomi);
      }
    }
    if (istr.rami) istr.rami.forEach((r) => globaliModulo(r.corpo, nomi));
    if (istr.altrimenti) globaliModulo(istr.altrimenti, nomi);
    if (istr.corpo) globaliModulo(istr.corpo, nomi);
  }
  return nomi;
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
  // impostata anche vuota ("") conta: e' autorevole e non e' una
  // cartella, quindi errore, non fallback silenzioso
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
// (moduli prima, in ordine di dipendenza). opzioni.leggiFile(percorso)
// può sostituire la lettura da disco (test); senza file system (playground)
// importa dà un errore italiano chiaro. Percorsi speciali (0.8):
// "std/<modulo>.dante" dalla libreria standard e
// "<nome-dipendenza>/<modulo>.dante" da dante.toml (vedi src/progetto.js).
function caricaProgramma(sorgente, nomeFile, opzioni = {}) {
  const istruzioni = analizzaSintassi(sorgente, nomeFile);
  if (!istruzioni.some((i) => i.tipo === 'importa')) return istruzioni;
  const fs = fsNode();
  const path = pathNode();
  const leggiFile = opzioni.leggiFile || ((percorso) => {
    if (!fs) return null;
    return fs.readFileSync(percorso, 'utf8');
  });
  const uniti = [];
  const caricati = new Set();
  const pubblici = new Map(); // nome -> file che lo esporta
  const prefissiUsati = new Set();
  const manifesti = new Map(); // dir -> trovaManifesto (cache)
  // D-13: contenimento sul percorso reale: un symlink dentro la
  // dipendenza (o la libreria) non può puntare fuori
  function dentroReale(dirBase, candidato) {
    if (!fs || !fs.existsSync(candidato)) return true; // sotto: non trovato
    try {
      const base = fs.realpathSync(dirBase);
      const reale = fs.realpathSync(candidato);
      return reale.startsWith(base + path.sep);
    } catch { return true; }
  }
  // risolve il percorso scritto in importa in un percorso assoluto
  function risolviImport(istr, fileCorrente) {
    // D-07: percorsi scritti con backslash (abitudine Windows) valgono
    // come con slash, anche per std/ e dipendenze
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
          return candidato;
        }
        if (!fs) return candidato;
      }
      throw new ErroreDante(
        `modulo della libreria standard non trovato: "${scritto}" (moduli: std/file.dante, std/testo.dante, std/matematica.dante, std/collezioni.dante, std/tempo.dante; cercato in ${radiciLibreria(opzioni, istr).join(', ') || 'nessuna cartella libreria'})`,
        istr.span);
    }
    if (!fileCorrente)
      throw new ErroreDante(
        '"importa" funziona solo eseguendo un file .dante da terminale: nel playground i moduli non sono disponibili',
        istr.span);
    // dipendenza di progetto: "nome-dipendenza/modulo.dante" da dante.toml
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
        return candidato;
      }
    }
    return path.resolve(path.dirname(fileCorrente), scritto);
  }
  function carica(istrs, fileCorrente, catena) {
    for (const istr of istrs) {
      if (istr.tipo !== 'importa') continue;
      if (!path)
        throw new ErroreDante(
          '"importa" funziona solo eseguendo un file .dante da terminale: nel playground i moduli non sono disponibili',
          istr.span);
      // D-28: importa accetta solo file .dante (estensione
      // case-insensitive: .DANTE vale come .dante, come su Windows)
      if (!/\.dante$/i.test(istr.percorso.replace(/\\/g, '/')))
        throw new ErroreDante(
          `importa accetta solo file .dante: "${istr.percorso}" non lo è (rinomina il modulo in .dante o correggi il percorso)`,
          istr.span);
      const percorso = risolviImport(istr, fileCorrente);
      let canonico = percorso;
      try { if (fs) canonico = fs.realpathSync(percorso); } catch { /* sotto: errore chiaro */ }
      if (catena.includes(canonico))
        throw new ErroreDante(
          `import circolare: ${[...catena, canonico].map((f) => path.basename(f)).join(' importa ')}: i moduli non possono importarsi a vicenda`,
          istr.span);
      if (caricati.has(canonico)) continue;
      let testoModulo;
      try {
        testoModulo = leggiFile(percorso);
      } catch (e) {
        if (e && e.code === 'ENOENT')
          throw new ErroreDante(
            `modulo non trovato: "${istr.percorso}" (cercato in ${path.dirname(percorso)})`, istr.span);
        throw new ErroreDante(`non riesco a leggere il modulo "${istr.percorso}": ${e.message}`, istr.span);
      }
      if (testoModulo === null || testoModulo === undefined)
        throw new ErroreDante(
          '"importa" funziona solo eseguendo un file .dante da terminale: nel playground i moduli non sono disponibili',
          istr.span);
      caricati.add(canonico);
      const istrModulo = analizzaSintassi(testoModulo, percorso);
      carica(istrModulo, percorso, [...catena, canonico]);
      // visibilità: private rinominate modulo.nome, pubbliche senza prefisso
      let prefisso = path.basename(percorso).replace(/\.dante$/i, '').replace(/[^A-Za-zÀ-ÖØ-öø-ÿ0-9_]/g, '_');
      if (prefissiUsati.has(prefisso)) {
        let n = 2;
        while (prefissiUsati.has(prefisso + n)) n++;
        prefisso = prefisso + n;
      }
      prefissiUsati.add(prefisso);
      const mappa = new Map();
      const nomiPubblici = new Set();
      for (const decl of dichiarazioniModulo(istrModulo)) {
        if (decl.pubblica) {
          if (pubblici.has(decl.nome))
            throw new ErroreDante(
              `il nome pubblico "${decl.nome}" è esportato da due moduli (${path.basename(pubblici.get(decl.nome))} e ${path.basename(percorso)}): rinomina uno dei due`,
              decl.nodo.span);
          pubblici.set(decl.nome, percorso);
          nomiPubblici.add(decl.nome);
        } else if (['funzione', 'struttura', 'enumerazione'].includes(decl.nodo.tipo)) {
          mappa.set(decl.nome, `${prefisso}.${decl.nome}`);
          decl.nodo.nome = `${prefisso}.${decl.nome}`;
        }
      }
      for (const nome of globaliModulo(istrModulo))
        if (!nomiPubblici.has(nome) && !mappa.has(nome))
          mappa.set(nome, `${prefisso}.${nome}`);
      // una dichiarazione pubblica non può esporre un tipo privato del modulo
      const tipiPrivati = new Set([...mappa.keys()].filter((n) =>
        istrModulo.some((i) => ['struttura', 'enumerazione'].includes(i.tipo) &&
          i.nome === `${prefisso}.${n}`)));
      for (const istr of istrModulo) {
        if (!istr.pubblica) continue;
        const tipiEsposti = istr.tipo === 'funzione'
          ? [...istr.parametri.map((p) => p.tipo), istr.tipoRestituito]
          : istr.tipo === 'struttura' ? istr.campi.map((c) => c.tipo)
          : istr.tipo === 'enumerazione' ? istr.varianti.flatMap((v) => v.tipi)
          : [istr.tipoDichiarato];
        for (const t of tipiEsposti)
          if (t && [...tipiPrivati].some((p) => new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}_])${p}([^\\p{L}\\p{M}\\p{N}_]|$)`, 'u').test(t)))
            throw new ErroreDante(
              `"${istr.nome}" è pubblica ma usa un tipo privato del modulo in "${t}": rendi pubblico anche quel tipo o cambia la firma`,
              istr.span);
      }
      if (mappa.size) rinominaIstruzioni(istrModulo, mappa, new Set());
      uniti.push(...istrModulo.filter((i) => i.tipo !== 'importa'));
    }
  }
  const filePrincipale = nomeFile && path ? path.resolve(nomeFile) : nomeFile;
  carica(istruzioni, filePrincipale, filePrincipale ? [filePrincipale] : []);
  // un nome pubblico importato non può collidere con una dichiarazione del
  // programma principale
  for (const decl of dichiarazioniModulo(istruzioni)) {
    if (pubblici.has(decl.nome))
      throw new ErroreDante(
        `"${decl.nome}" è già importato da ${path.basename(pubblici.get(decl.nome))}: scegli un altro nome nel programma principale`,
        decl.nodo.span);
  }
  return [...uniti, ...istruzioni.filter((i) => i.tipo !== 'importa')];
}

module.exports = { caricaProgramma };

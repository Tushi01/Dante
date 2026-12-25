'use strict';
// Interprete Dante: riferimento semantico, stessa semantica di IR/backend.
// Scope = funzione o programma (i blocchi non creano scope); le funzioni
// leggono le globali dichiarate prima di loro, le assegnazioni locali non
// toccano le globali. Valori: numero/testo/booleano/forse per copia,
// lista per riferimento condiviso (aggiungi si vede da ogni alias).
const { ErroreDante } = require('./errori.js');
const { controllaTipi, layoutTipo } = require('./tipi.js');

class Restituisci { constructor(valore) { this.valore = valore; } }
class Salta {}
class Fermati {}
// esci(codice) di std/processo.dante: non è un errore del programma, è
// la sua uscita normale con codice. L'interprete la segnala con questa
// eccezione tipizzata (campo codiceUscita); la CLI la traduce nel codice
// di uscita del processo, chi usa eseguiDante la cattura e legge il campo
// (docs/API.md). Il nativo chiama exit(codice) dopo il flush.
class UscitaDante extends Error {
  constructor(codiceUscita, span) {
    super(`uscita dal programma con codice ${codiceUscita}`);
    this.name = 'UscitaDante';
    this.codiceUscita = codiceUscita;
    this.codice = 'dante.uscita';
    this.span = span || null;
    this.riga = span ? span.riga ?? null : null;
    this.colonna = span ? span.colonna ?? null : null;
    this.nomeFile = span ? span.nomeFile || null : null;
  }
}

function nomeTipo(v) {
  if (v === null) return 'niente';
  if (Array.isArray(v)) return 'lista';
  if (v instanceof Map) return 'dizionario';
  if (v && v.__dante) return v.__dante;
  return { number: 'numero', string: 'testo', boolean: 'booleano' }[typeof v] || typeof v;
}
// profondità massima di stampa (SPECIFICA): lista/dizionario/struttura/
// enumerazione/esito consumano un livello per i valori contenuti, il
// forse è trasparente (qui è il valore stesso o niente); oltre 100 il
// valore composto diventa ..., niente/booleano sempre per intero. Così
// i valori ciclici si stampano con ... invece di girare per sempre,
// byte a byte come nel nativo (dante_stampa_prof)
const PROFONDITA_STAMPA = 100;
function inTesto(v, profondita = 0) {
  if (v === null) return 'niente';
  if (v === true) return 'vero';
  if (v === false) return 'falso';
  if (profondita > PROFONDITA_STAMPA) return '...';
  if (Array.isArray(v)) return '[' + v.map((e) => inTesto(e, profondita + 1)).join(', ') + ']';
  if (v instanceof Map)
    return '{' + [...v.entries()].map(([k, val]) =>
      inTesto(k, profondita + 1) + ': ' + inTesto(val, profondita + 1)).join(', ') + '}';
  if (v && v.__dante === 'struttura')
    return v.tipo + ' { ' + Object.entries(v.campi).map(([k, val]) =>
      k + ': ' + inTesto(val, profondita + 1)).join(', ') + (Object.keys(v.campi).length ? ' }' : '}');
  if (v && v.__dante === 'enumerazione')
    return v.tipo + '.' + v.variante + (v.valori.length
      ? '(' + v.valori.map((e) => inTesto(e, profondita + 1)).join(', ') + ')' : '');
  if (v && v.__dante === 'esito')
    return v.riuscito ? inTesto(v.valore, profondita + 1) : 'errore: ' + v.valore;
  return String(v); // formato numero: stessa regola del backend C (stile JS)
}
function caratteri(testo) { return [...testo]; } // punti di codice Unicode
// Grammatica di numero()/numero_da_testo, identica al backend C:
// decimale o inf/Infinity, spazi ai bordi; "nan" non è valido.
// Restituisce null se il testo non è un numero.
function analizzaNumeroTesto(x) {
  const pulito = String(x).trim();
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(pulito) &&
      !/^[+-]?(Infinity|inf)$/i.test(pulito))
    return null;
  return Number(pulito.replace(/inf(inity)?$/i, 'Infinity'));
}
function confrontaTesti(a, b) {
  const ca = caratteri(a), cb = caratteri(b);
  for (let i = 0; i < Math.min(ca.length, cb.length); i++) {
    const d = ca[i].codePointAt(0) - cb[i].codePointAt(0);
    if (d) return d;
  }
  return ca.length - cb.length;
}
function uguali(sx, dx) {
  // liste, dizionari e strutture: identità (stesso oggetto); enumerazioni
  // ed esiti: contenuto, a qualunque profondità (niente limite 100: B12).
  // Visita iterativa con coppie già viste (coinduttiva): valori profondi
  // non usano lo stack JS, sottovalori condivisi non si riesaminano in
  // modo esponenziale e un ciclo — possibile solo attraverso liste/
  // dizionari/strutture, confrontati per identità — termina sempre.
  const contenitore = (v) =>
    !!v && (v.__dante === 'enumerazione' || v.__dante === 'esito');
  if (!contenitore(sx) && !contenitore(dx)) return sx === dx;
  const pila = [[sx, dx]];
  const visitate = new Map(); // oggetto sx -> Set di oggetti dx
  while (pila.length) {
    const [a, b] = pila.pop();
    if (a === b) continue;
    const aEnum = !!a && a.__dante === 'enumerazione';
    const bEnum = !!b && b.__dante === 'enumerazione';
    const aEsito = !!a && a.__dante === 'esito';
    const bEsito = !!b && b.__dante === 'esito';
    if (!aEnum && !aEsito && !bEnum && !bEsito) {
      if (a !== b) return false;
      continue;
    }
    if (aEnum !== bEnum || aEsito !== bEsito) return false;
    if (aEnum && (a.tipo !== b.tipo || a.variante !== b.variante ||
        a.valori.length !== b.valori.length)) return false;
    if (aEsito && a.riuscito !== b.riuscito) return false;
    let visti = visitate.get(a);
    if (!visti) { visti = new Set(); visitate.set(a, visti); }
    if (visti.has(b)) continue;
    visti.add(b);
    if (aEnum)
      for (let i = 0; i < a.valori.length; i++) pila.push([a.valori[i], b.valori[i]]);
    else pila.push([a.valore, b.valore]);
  }
  return true;
}
function valorePredefinito(tipo, definizioni) {
  if (!tipo || tipo.startsWith('forse ') || tipo === 'niente') return null;
  if (tipo === 'numero') return 0;
  // F5: tipi fissi/puntatore default 0 come nel C freestanding
  // (prima: niente nell'interprete, 0 nel kernel: divergenza)
  if (['u8','u16','u32','u64','i8','i16','i32','i64','usize','isize'].includes(tipo) ||
      tipo.startsWith('puntatore[')) return 0;
  if (tipo === 'testo') return '';
  if (tipo === 'booleano') return false;
  if (tipo.startsWith('lista[')) return [];
  if (tipo.startsWith('dizionario[')) return new Map();
  if (tipo.startsWith('esito[')) return { __dante: 'esito', riuscito: false, valore: 'nessun valore' };
  if (definizioni && definizioni.strutture.has(tipo)) {
    const campi = {};
    for (const campo of definizioni.strutture.get(tipo).campi)
      campi[campo.nome] = valorePredefinito(campo.tipo, definizioni);
    return { __dante: 'struttura', tipo, campi };
  }
  if (definizioni && definizioni.enumerazioni.has(tipo)) {
    const prima = definizioni.enumerazioni.get(tipo).varianti[0];
    return {
      __dante: 'enumerazione', tipo, variante: prima.nome,
      valori: prima.tipi.map((t) => valorePredefinito(t, definizioni)),
    };
  }
  return null;
}
// slot dichiarati in un corpo (assegnazioni e variabili per), con tipo noto
function raccogliSlot(istruzioni, slot = new Map()) {
  for (const istr of istruzioni) {
    if (istr.tipo === 'assegna' && istr.nome && istr.operatore === '=' && !istr.globaleSystems && !slot.has(istr.nome))
      slot.set(istr.nome, istr.tipoVariabile || 'numero');
    if (istr.tipo === 'per') {
      if (!slot.has(istr.variabile)) slot.set(istr.variabile, istr.tipoElemento);
      raccogliSlot(istr.corpo, slot);
    }
    if (istr.tipo === 'se') {
      istr.rami.forEach((r) => raccogliSlot(r.corpo, slot));
      if (istr.altrimenti) raccogliSlot(istr.altrimenti, slot);
    }
    if (istr.tipo === 'scegli') {
      for (const caso of istr.casi) {
        const modello = caso.modello;
        if (modello.nome && modello.nome !== '_' && !slot.has(modello.nome))
          slot.set(modello.nome, modello.tipoCattura || 'numero');
        if (modello.nomi) modello.nomi.forEach((nome, i) => {
          if (nome !== '_' && !slot.has(nome))
            slot.set(nome, (modello.tipiValori || [])[i] || 'numero');
        });
        raccogliSlot(caso.corpo, slot);
      }
    }
    if (['mentre', 'ripeti', 'pericoloso'].includes(istr.tipo)) raccogliSlot(istr.corpo, slot);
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

// Primitive interne della libreria standard (0.8): i moduli in libreria/
// le avvolgono con nomi pubblici italiani. Stessa semantica del runtime C
// (src/backend-c.js); gli errori di file sono valori esito, mai eccezioni.
// Nel browser (playground) il file system non c'è: le funzioni su file
// restituiscono esito di errore, le altre funzionano.
// Confine di input (C-09): il testo Dante è UTF-8 valido senza NUL.
// Byte che arrivano da file/stdin (e, in futuro, argomenti) si decodificano
// come TextDecoder non fatale: ogni sequenza UTF-8 invalida o troncata
// diventa U+FFFD secondo le regole WHATWG, e anche il byte NUL diventa
// U+FFFD invece di troncare. Il runtime C fa lo stesso
// (dante_testo_sanitizzato). ignoreBOM: un BOM resta U+FEFF, come prima.
function decodificaTestoInput(byte) {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(byte)
    .replaceAll('\0', '\uFFFD');
}
// Stessa regola per testi già decodificati dal sistema (argomenti,
// variabili d'ambiente, cartella corrente via Node): NUL e surrogati
// solitari diventano U+FFFD, come i byte invalidi nel nativo (C-09).
function sanitizzaTestoInput(testo) {
  return [...String(testo)].map((c) => {
    const cp = c.codePointAt(0);
    return cp === 0 || (cp >= 0xd800 && cp <= 0xdfff) ? '\uFFFD' : c;
  }).join('');
}
function fsNode() {
  try { return require('fs'); } catch { return null; }
}
function primitiveLibreria(opzioniProcesso = {}) {
  const fs = fsNode();
  const successo = (valore) => ({ __dante: 'esito', riuscito: true, valore });
  const errore = (messaggio) => ({ __dante: 'esito', riuscito: false, valore: messaggio });
  // maiuscolo/minuscolo: ASCII + latino-1, come il runtime C (SPECIFICA)
  const cambiaCaso = (testo, maiuscolo) => [...testo].map((c) => {
    const cp = c.codePointAt(0);
    if (maiuscolo) {
      if (cp >= 0x61 && cp <= 0x7a) return String.fromCodePoint(cp - 32);
      if ((cp >= 0xe0 && cp <= 0xf6) || (cp >= 0xf8 && cp <= 0xfe))
        return String.fromCodePoint(cp - 32);
      if (cp === 0xff) return 'Ÿ';
      return c;
    }
    if (cp >= 0x41 && cp <= 0x5a) return String.fromCodePoint(cp + 32);
    if ((cp >= 0xc0 && cp <= 0xd6) || (cp >= 0xd8 && cp <= 0xde))
      return String.fromCodePoint(cp + 32);
    if (cp === 0x178) return 'ÿ';
    return c;
  }).join('');
  return {
    _leggi_file: (percorso) => {
      if (!fs) return errore(`non riesco a leggere il file "${percorso}"`);
      try { return successo(decodificaTestoInput(fs.readFileSync(percorso))); }
      catch { return errore(`non riesco a leggere il file "${percorso}"`); }
    },
    _scrivi_file: (percorso, contenuto) => {
      if (!fs) return errore(`non riesco a scrivere il file "${percorso}"`);
      try { fs.writeFileSync(percorso, contenuto, 'utf8'); return successo(true); }
      catch { return errore(`non riesco a scrivere il file "${percorso}"`); }
    },
    _aggiungi_a_file: (percorso, contenuto) => {
      if (!fs) return errore(`non riesco ad aggiungere al file "${percorso}"`);
      try { fs.appendFileSync(percorso, contenuto, 'utf8'); return successo(true); }
      catch { return errore(`non riesco ad aggiungere al file "${percorso}"`); }
    },
    _esiste: (percorso) => !!fs && fs.existsSync(percorso),
    _elenca_cartella: (percorso) => {
      if (!fs) return errore(`non riesco a elencare la cartella "${percorso}"`);
      try {
        // nomi non UTF-8: Node li decodifica già con U+FFFD, come il
        // sanitizzatore C su d_name; il NUL nei nomi è impossibile
        return successo(fs.readdirSync(percorso)
          .map((nome) => nome.replaceAll('\0', '\uFFFD'))
          .sort(confrontaTesti));
      } catch { return errore(`non riesco a elencare la cartella "${percorso}"`); }
    },
    _crea_cartella: (percorso) => {
      if (!fs) return errore(`non riesco a creare la cartella "${percorso}"`);
      try {
        if (fs.existsSync(percorso) && fs.statSync(percorso).isDirectory())
          return successo(true);
        fs.mkdirSync(percorso);
        return successo(true);
      } catch { return errore(`non riesco a creare la cartella "${percorso}"`); }
    },
    _rimuovi_file: (percorso) => {
      if (!fs) return errore(`non riesco a rimuovere il file "${percorso}"`);
      try { fs.unlinkSync(percorso); return successo(true); }
      catch { return errore(`non riesco a rimuovere il file "${percorso}"`); }
    },
    _maiuscolo: (testo) => cambiaCaso(testo, true),
    _minuscolo: (testo) => cambiaCaso(testo, false),
    _taglia_spazi: (testo) => testo.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, ''),
    _dividi: (testo, separatore, nodo) => {
      if (separatore === '')
        throw new ErroreDante('dividi() vuole un separatore non vuoto', nodo && nodo.span);
      return testo.split(separatore);
    },
    _unisci: (lista, separatore) => lista.join(separatore),
    _contiene_testo: (testo, pezzo) => testo.includes(pezzo),
    _inizia_con: (testo, prefisso) => testo.startsWith(prefisso),
    _finisce_con: (testo, suffisso) => testo.endsWith(suffisso),
    _sostituisci: (testo, vecchio, nuovo) =>
      vecchio === '' ? testo : testo.split(vecchio).join(nuovo),
    _radice: (x) => Math.sqrt(x),
    _assoluto: (x) => Math.abs(x),
    _pavimento: (x) => Math.floor(x),
    _soffitto: (x) => Math.ceil(x),
    _seno: (x) => Math.sin(x),
    _coseno: (x) => Math.cos(x),
    _potenza: (base, esponente) => Math.pow(base, esponente),
    _minimo: (a, b) => Math.min(a, b),
    _massimo: (a, b) => Math.max(a, b),
    _ora: () => Math.floor(Date.now() / 1000),
    _ora_ms: () => Date.now(),
    _logaritmo: (x) => Math.log(x),
    _tangente: (x) => Math.tan(x),
    _codice_carattere: (testo, nodo) => {
      const primo = caratteri(testo)[0];
      if (primo === undefined)
        throw new ErroreDante('codice_carattere() vuole un testo non vuoto', nodo && nodo.span);
      return primo.codePointAt(0);
    },
    _carattere_da_codice: (codice) => {
      // NUL (0) escluso: il testo Dante non lo contiene (SPECIFICA);
      // surrogati D800-DFFF non sono codepoint Unicode validi
      if (!Number.isInteger(codice) || codice < 1 || codice > 0x10FFFF ||
          (codice >= 0xD800 && codice <= 0xDFFF))
        return errore(`codice carattere non valido: ${inTesto(codice)}`);
      return successo(String.fromCodePoint(codice));
    },
    _numero_esito: (testo) => {
      const valore = analizzaNumeroTesto(testo);
      return valore === null
        ? errore(`"${testo}" non è un numero valido`) : successo(valore);
    },
    _aspetta: (secondi, nodo) => {
      // +Infinity è un errore, come nel nativo: aspettare per sempre
      // non è un'attesa. NaN e valori <= 0 non aspettano, in entrambi.
      if (secondi === Infinity)
        throw new ErroreDante('aspetta() vuole un numero di secondi finito, non Infinity', nodo && nodo.span);
      // clamp come il runtime C (cast sicuri, niente UB): oltre ~31
      // anni l'attesa è comunque effettivamente infinita
      const fine = Date.now() + Math.min(Math.max(0, secondi), 1000000000) * 1000;
      while (Date.now() < fine) { /* blocca: vedi SPECIFICA */ }
      return null;
    },
    // std/processo.dante: argomenti/ambiente/stderr/uscita/cartella.
    // Nel playground argomenti è [] e l'ambiente è vuoto (nessun
    // process); cartella_corrente è un errore runtime posizionato.
    _argomenti: () => (opzioniProcesso.argomenti || [])
      .map((a) => sanitizzaTestoInput(a)),
    _variabile_ambiente: (nome) => {
      if (!nome || nome.includes('=') || nome.includes('\0')) return null;
      const ambiente = opzioniProcesso.ambiente !== undefined
        ? opzioniProcesso.ambiente
        : (typeof process !== 'undefined' && process.env ? process.env : {});
      if (!Object.prototype.hasOwnProperty.call(ambiente, nome)) return null;
      const valore = ambiente[nome];
      return valore === undefined || valore === null
        ? null : sanitizzaTestoInput(valore);
    },
    _scrivi_errore: (messaggio) => {
      opzioniProcesso.scriviErrore(messaggio);
      return null;
    },
    _esci: (codice, nodo) => {
      if (!Number.isInteger(codice) || codice < 0 || codice > 255)
        throw new ErroreDante(
          `esci() vuole un codice intero tra 0 e 255, non ${inTesto(codice)}`,
          nodo && nodo.span);
      throw new UscitaDante(codice, nodo && nodo.span);
    },
    _cartella_corrente: (nodo) => {
      try {
        if (typeof process === 'undefined' || !process.cwd) throw new Error();
        return sanitizzaTestoInput(process.cwd());
      } catch {
        throw new ErroreDante('non riesco a leggere la cartella corrente',
          nodo && nodo.span);
      }
    },
    _inverti: (lista) => [...lista].reverse(),
    // Array.sort e' stabile e O(n log n) (spec ES2019): stesso ordine del
    // merge sort nativo; NaN per ultimo, NaN contro NaN pari (B8: prima
    // tornava 1 anche tra due NaN, comparatore incoerente)
    _ordina: (lista) => [...lista].sort((a, b) =>
      typeof a === 'string' ? confrontaTesti(a, b)
        : (Number.isNaN(a) ? (Number.isNaN(b) ? 0 : 1)
          : Number.isNaN(b) ? -1 : a < b ? -1 : a > b ? 1 : 0)),
    _primo: (lista) => (lista.length ? lista[0] : null),
    _ultimo: (lista) => (lista.length ? lista[lista.length - 1] : null),
  };
}

// Limite di passi dell'interprete (C-14): default invariato, configurabile
// con opzioni.limitePassi (la CLI lo legge da DANTE_LIMITE_PASSI; 0 =
// nessun limite). Il playground non passa l'opzione: default. Il nativo
// non ha nessun limite di passi.
const LIMITE_PASSI = 2000000;
const LIMITE_PROFONDITA = 1000;

// Opzioni di eseguiDante/Interprete validate (revisione B/C): niente
// coercizioni silenziose (argomenti "abc" iterato carattere per
// carattere, limitePassi "10" o -1 che disattiva il limite senza
// dirlo, ambiente con valori numero convertiti in testo...). Ogni
// opzione presente deve avere il tipo documentato in docs/API.md,
// altrimenti ErroreDante in italiano prima di eseguire nulla.
// limitePassi: intero >= 0, oppure Infinity; 0 e Infinity valgono
// entrambi "nessun limite" (0 e' la forma storica di CLI/env).
function descriviOpzione(valore) {
  if (valore === null) return 'null';
  if (Array.isArray(valore)) return 'una lista';
  return { string: 'un testo', number: 'un numero',
    boolean: 'un booleano', function: 'una funzione',
    object: 'un oggetto', undefined: 'undefined' }[typeof valore] ||
    typeof valore;
}
function validaOpzioniInterprete(opzioni) {
  if (!opzioni || typeof opzioni !== 'object' || Array.isArray(opzioni))
    throw new ErroreDante(
      `le opzioni di eseguiDante devono essere un oggetto, non ${descriviOpzione(opzioni)}`);
  for (const nome of ['scrivi', 'scriviErrore', 'chiedi'])
    if (opzioni[nome] !== undefined && typeof opzioni[nome] !== 'function')
      throw new ErroreDante(
        `opzioni.${nome} deve essere una funzione, non ${descriviOpzione(opzioni[nome])}`);
  if (opzioni.traccia !== undefined && opzioni.traccia !== null &&
      typeof opzioni.traccia !== 'function')
    throw new ErroreDante(
      `opzioni.traccia deve essere una funzione o null, non ${descriviOpzione(opzioni.traccia)}`);
  if (opzioni.nomeFile !== undefined && typeof opzioni.nomeFile !== 'string')
    throw new ErroreDante(
      `opzioni.nomeFile deve essere un testo, non ${descriviOpzione(opzioni.nomeFile)}`);
  if (opzioni.argomenti !== undefined) {
    if (!Array.isArray(opzioni.argomenti))
      throw new ErroreDante(
        `opzioni.argomenti deve essere una lista di testi, non ${descriviOpzione(opzioni.argomenti)}`);
    for (let i = 0; i < opzioni.argomenti.length; i++)
      if (typeof opzioni.argomenti[i] !== 'string')
        throw new ErroreDante(
          `opzioni.argomenti[${i}] deve essere un testo, non ${descriviOpzione(opzioni.argomenti[i])}`);
  }
  if (opzioni.ambiente !== undefined) {
    if (!opzioni.ambiente || typeof opzioni.ambiente !== 'object' ||
        Array.isArray(opzioni.ambiente) || opzioni.ambiente instanceof Map)
      throw new ErroreDante(
        `opzioni.ambiente deve essere un oggetto nome -> testo, non ${descriviOpzione(opzioni.ambiente)}`);
    for (const [nome, valore] of Object.entries(opzioni.ambiente))
      if (typeof valore !== 'string')
        throw new ErroreDante(
          `opzioni.ambiente["${nome}"] deve essere un testo, non ${descriviOpzione(valore)}`);
  }
  if (opzioni.limitePassi !== undefined &&
      opzioni.limitePassi !== Infinity &&
      !(Number.isInteger(opzioni.limitePassi) && opzioni.limitePassi >= 0))
    throw new ErroreDante(
      'opzioni.limitePassi deve essere un intero >= 0 oppure Infinity ' +
      `(0 e Infinity = nessun limite), non ${descriviOpzione(opzioni.limitePassi)}` +
      (typeof opzioni.limitePassi === 'number' ? ` (${opzioni.limitePassi})` : ''));
}

// Wrap a dimensione fissa via BigInt: esatto anche a 64 bit.
function avvolgiBasso(tipo, v) {
  const bit = BigInt({ u8: 8, u16: 16, u32: 32, u64: 64, i8: 8, i16: 16,
    i32: 32, i64: 64, usize: 64, isize: 64 }[tipo]);
  let r = typeof v === 'bigint' ? v
    : BigInt(Math.trunc(v === true ? 1 : v === false ? 0 : v));
  const modulo = 1n << bit;
  r = ((r % modulo) + modulo) % modulo;
  if (tipo.startsWith('i') && r >= (1n << (bit - 1n))) r -= modulo;
  return r <= BigInt(Number.MAX_SAFE_INTEGER) &&
    r >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(r) : r;
}

class Interprete {
  constructor(opzioni = {}) {
    validaOpzioniInterprete(opzioni);
    this.scrivi = opzioni.scrivi !== undefined
      ? opzioni.scrivi : ((testo) => console.log(testo));
    this.scriviErrore = opzioni.scriviErrore !== undefined
      ? opzioni.scriviErrore : ((testo) => {
        if (typeof process !== 'undefined' && process.stderr)
          process.stderr.write(testo + '\n');
        else console.error(testo);
      });
    this.argomentiProgramma = opzioni.argomenti !== undefined
      ? opzioni.argomenti : [];
    this.ambiente = opzioni.ambiente; // undefined = ambiente del processo
    this.chiedi = opzioni.chiedi !== undefined ? opzioni.chiedi : (() => '');
    this.passi = 0;
    this.limitePassi = opzioni.limitePassi === undefined
      ? LIMITE_PASSI
      : opzioni.limitePassi === 0 ? Infinity : opzioni.limitePassi; // Infinity resta Infinity
    this.profondita = 0;
    this.globale = new Ambiente(null, true);
    this.traccia = opzioni.traccia || null; // 0.7: --traccia (debugger minimo)
    this.funzioni = new Map();
    this.definizioni = opzioni.definizioni || null;
    this.installaIncorporate();
  }
  installaIncorporate() {
    const inc = {
      lunghezza: (x) => (Array.isArray(x) || x instanceof Map ? (x.length ?? x.size) : caratteri(x).length),
      successo: (x) => ({ __dante: 'esito', riuscito: true, valore: x }),
      errore: (messaggio) => ({ __dante: 'esito', riuscito: false, valore: messaggio }),
      // dizionario = Map JS: hash, ordine di inserimento, SameValueZero
      // (NaN ritrovabile, -0/+0 stessa chiave) come l'indice nativo (B8)
      chiavi: (d) => [...d.keys()],
      contiene: (d, chiave) => d.has(chiave),
      rimuovi: (d, chiave) => d.delete(chiave),
      aggiungi: (lista, elemento) => { lista.push(elemento); return lista; },
      numero: (x, nodo) => {
        if (typeof x === 'number') return x;
        const valore = analizzaNumeroTesto(x);
        if (valore === null)
          throw new ErroreDante(`"${inTesto(x)}" non è un numero valido`, nodo && nodo.span);
        return valore;
      },
      testo: (x) => inTesto(x),
      casuale: (min, max, nodo) => {
        // isInteger rifiuta già NaN/±Infinity; anche l'intervallo deve
        // restare finito (casuale(-1e308, 1e308) traboccherebbe), come
        // nel runtime C
        if (!Number.isInteger(min) || !Number.isInteger(max) || min > max ||
            !Number.isFinite(max - min + 1))
          throw new ErroreDante(`casuale() vuole due numeri interi con minimo <= massimo, non ${inTesto(min)} e ${inTesto(max)}`, nodo && nodo.span);
        return Math.floor(Math.random() * (max - min + 1)) + min;
      },
      arrotonda: (x) => Math.round(x),
      oppure: (x, alternativa) => (x === null ? alternativa : x),
      // 0.7: verifica(condizione, messaggio) per `dante testa`
      verifica: (condizione, messaggio, nodo) => {
        if (condizione !== true)
          throw new ErroreDante(`verifica fallita: ${messaggio}`, nodo && nodo.span, null, 'dante.verifica');
        return null;
      },
      ...primitiveLibreria({
        argomenti: this.argomentiProgramma,
        ambiente: this.ambiente,
        scriviErrore: this.scriviErrore,
      }),
    };
    this.incorporate = inc;
  }
  passo(nodo) {
    if (++this.passi > this.limitePassi)
      throw new ErroreDante(
        `limite di passi dell'interprete superato (${this.limitePassi} passi): ` +
        'è un limite dell\'interprete, non necessariamente un ciclo infinito; ' +
        'alzalo con DANTE_LIMITE_PASSI=<n> (0 = nessun limite) oppure ' +
        'compila in nativo con "dante costruisci"',
        nodo && nodo.span);
  }
  eseguiIstruzioni(istruzioni) {
    if (istruzioni.definizioni) this.definizioni = istruzioni.definizioni;
    for (const istr of istruzioni) if (istr.tipo === 'funzione') this.funzioni.set(istr.nome, istr);
    // globali pre-dichiarate con valore predefinito del loro tipo
    for (const [nome, tipo] of raccogliSlot(istruzioni.filter((i) => i.tipo !== 'funzione')))
      if (!this.globale.valori.has(nome)) this.globale.definisci(nome, valorePredefinito(tipo, this.definizioni));
    this.eseguiBlocco(istruzioni, this.globale);
  }
  eseguiBlocco(istruzioni, ambiente) {
    for (const istr of istruzioni) this.eseguiIstruzione(istr, ambiente);
  }
  eseguiIstruzione(istr, ambiente) {
    this.passo(istr);
    if (this.traccia && !['funzione', 'struttura', 'enumerazione', 'importa'].includes(istr.tipo))
      this.traccia({
        tipo: istr.tipo, riga: istr.riga, colonna: istr.colonna,
        file: (istr.span && istr.span.nomeFile) || null,
      });
    switch (istr.tipo) {
      case 'scrivi':
        this.scrivi(istr.argomenti.map((a) => inTesto(this.valuta(a, ambiente))).join(' '));
        break;
      case 'assegna': {
        if (istr.destinazione) { this.assegnaDestinazione(istr, ambiente); break; }
        let valore = this.valuta(istr.valore, ambiente);
        if (istr.operatore !== '=')
          valore = this.operatoreBinario(istr.operatore.slice(0, -1), ambiente.leggi(istr.nome, istr), valore, istr);
        if (istr.globaleSystems) this.globale.assegna(istr.nome, valore);
        else ambiente.assegna(istr.nome, valore);
        break;
      }
      case 'scegli': this.eseguiScegli(istr, ambiente); break;
      case 'pericoloso': this.eseguiBlocco(istr.corpo, ambiente); break;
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
        // dizionario: chiavi in ordine di inserimento, fotografia all'inizio
        const elementi = typeof lista === 'string' ? caratteri(lista)
          : lista instanceof Map ? [...lista.keys()] : null;
        // lista: iterazione "viva", gli aggiungi durante il ciclo si vedono
        for (let i = 0; i < (elementi ? elementi.length : lista.length); i++) {
          this.passo(istr);
          ambiente.assegna(istr.variabile, elementi ? elementi[i] : lista[i]);
          try { this.eseguiBlocco(istr.corpo, ambiente); }
          catch (e) { if (e instanceof Salta) continue; if (e instanceof Fermati) break; throw e; }
        }
        break;
      }
      case 'funzione': case 'struttura': case 'enumerazione': case 'importa':
        break; // definizioni a primo livello, già registrate
      case 'restituisci':
        throw new Restituisci(istr.valore ? this.valuta(istr.valore, ambiente) : null);
      case 'salta': throw new Salta();
      case 'fermati': throw new Fermati();
      case 'espressione': this.valuta(istr.expr, ambiente); break;
    }
  }
  // p.eta = 21, lista[0] = 9, diz["a"] = 1 (anche += ecc.): oggetto e
  // indice/chiave si valutano una volta sola, prima del valore
  eseguiScegli(istr, ambiente) {
    const valore = this.valuta(istr.valore, ambiente);
    for (const caso of istr.casi) {
      const modello = caso.modello;
      let corrisponde = false;
      const catture = [];
      if (modello.tipo === 'altrimenti') corrisponde = true;
      else if (modello.tipo === 'cattura') {
        corrisponde = true;
        if (modello.nome !== '_') catture.push([modello.nome, valore]);
      } else if (modello.tipo === 'letterale') {
        corrisponde = uguali(valore, modello.valore);
      } else if (modello.tipo === 'variante') {
        corrisponde = valore && valore.__dante === 'enumerazione' &&
          valore.tipo === modello.nomeTipo && valore.variante === modello.variante;
        if (corrisponde) modello.nomi.forEach((nome, i) => {
          if (nome !== '_') catture.push([nome, valore.valori[i]]);
        });
      } else if (modello.tipo === 'successo' || modello.tipo === 'errore') {
        corrisponde = valore && valore.__dante === 'esito' &&
          valore.riuscito === (modello.tipo === 'successo');
        if (corrisponde && modello.nome !== '_') catture.push([modello.nome, valore.valore]);
      }
      if (corrisponde) {
        for (const [nome, v] of catture) ambiente.assegna(nome, v);
        this.eseguiBlocco(caso.corpo, ambiente);
        return;
      }
    }
  }
  assegnaDestinazione(istr, ambiente) {
    const dest = istr.destinazione;
    let leggi, scrivi;
    if (dest.tipo === 'campo') {
      const oggetto = this.valuta(dest.oggetto, ambiente);
      leggi = () => oggetto.campi[dest.campo];
      scrivi = (v) => { oggetto.campi[dest.campo] = v; };
    } else {
      const oggetto = this.valuta(dest.lista, ambiente);
      const indice = this.valuta(dest.indice, ambiente);
      if (oggetto instanceof Map) {
        leggi = () => {
          if (!oggetto.has(indice))
            throw new ErroreDante(`la chiave ${inTesto(indice)} non è nel dizionario`, dest.span);
          return oggetto.get(indice);
        };
        scrivi = (v) => oggetto.set(indice, v);
      } else {
        const controlla = () => {
          if (!Number.isInteger(indice) || indice < 0 || indice >= oggetto.length)
            throw new ErroreDante(`indice ${inTesto(indice)} fuori dalla lista (ha ${oggetto.length} elementi, da 0 a ${oggetto.length - 1})`, dest.span);
        };
        leggi = () => { controlla(); return oggetto[indice]; };
        scrivi = (v) => { controlla(); oggetto[indice] = v; };
      }
    }
    const attuale = istr.operatore !== '=' ? leggi() : null;
    let valore = this.valuta(istr.valore, ambiente);
    if (istr.operatore !== '=')
      valore = this.operatoreBinario(istr.operatore.slice(0, -1), attuale, valore, istr);
    scrivi(valore);
  }
  valuta(expr, ambiente) {
    switch (expr.tipo) {
      case 'letterale': return expr.valore;
      case 'nome': return ambiente.leggi(expr.nome, expr);
      case 'lista': return expr.elementi.map((e) => this.valuta(e, ambiente));
      case 'dizionario': {
        const d = new Map();
        for (const coppia of expr.coppie)
          d.set(this.valuta(coppia.chiave, ambiente), this.valuta(coppia.valore, ambiente));
        return d;
      }
      case 'campo': {
        if (expr.varianteInfo)
          return { __dante: 'enumerazione', tipo: expr.varianteInfo.nomeTipo, variante: expr.varianteInfo.variante, valori: [] };
        return this.valuta(expr.oggetto, ambiente).campi[expr.campo];
      }
      case 'prova': {
        const esito = this.valuta(expr.expr, ambiente);
        if (!esito.riuscito) throw new Restituisci(esito); // propaga l'errore
        return esito.valore;
      }
      case 'chiedi': return this.chiedi(expr.domanda);
      case 'indice': {
        const lista = this.valuta(expr.lista, ambiente);
        const indice = this.valuta(expr.indice, ambiente);
        if (lista instanceof Map) return lista.has(indice) ? lista.get(indice) : null;
        const elementi = typeof lista === 'string' ? caratteri(lista) : lista;
        if (!Number.isInteger(indice) || indice < 0 || indice >= elementi.length)
          throw new ErroreDante(`indice ${inTesto(indice)} fuori dalla lista (ha ${elementi.length} elementi, da 0 a ${elementi.length - 1})`, expr.span);
        return elementi[indice];
      }
      case 'unaria': {
        if (expr.op === '*')
          throw new ErroreDante('dereferenziare un puntatore richiede il profilo freestanding: compila con --target x86_64-none', expr.span);
        const v = this.valuta(expr.expr, ambiente);
        // F7: ~ e - su tipi fissi con wrap definito, come freestanding
        const BASSI = ['u8','u16','u32','u64','i8','i16','i32','i64','usize','isize'];
        if ((expr.op === '~' || expr.op === '-') && BASSI.includes(expr.tipoInferito)) {
          const b = typeof v === 'bigint' ? v : BigInt(Math.trunc(v));
          return avvolgiBasso(expr.tipoInferito, expr.op === '~' ? ~b : -b);
        }
        if (expr.op === '~') return ~v;
        return expr.op === 'non' ? v !== true : -v;
      }
      case 'conversione_puntatore':
        throw new ErroreDante('i puntatori raw richiedono il profilo freestanding: compila con --target x86_64-none', expr.span);
      case 'binaria': {
        if (expr.op === 'e')
          return this.valuta(expr.sx, ambiente) === true && this.valuta(expr.dx, ambiente) === true;
        if (expr.op === 'o')
          return this.valuta(expr.sx, ambiente) === true || this.valuta(expr.dx, ambiente) === true;
        return this.operatoreBinario(expr.op, this.valuta(expr.sx, ambiente), this.valuta(expr.dx, ambiente), expr);
      }
      case 'chiamata': return this.valutaChiamata(expr, ambiente);
    }
    throw new ErroreDante('espressione non riconosciuta', expr.span);
  }
  valutaChiamata(expr, ambiente) {
    if (expr.costruzione) {
      const campi = {};
      // i campi si valutano nell'ordine scritto, si conservano in
      // ordine di definizione (stampa stabile)
      const valori = new Map(expr.argomentiNominati.map((a) =>
        [a.nome, this.valuta(a.valore, ambiente)]));
      for (const campo of expr.costruzione.campi) campi[campo.nome] = valori.get(campo.nome);
      return { __dante: 'struttura', tipo: expr.costruzione.nomeTipo, campi };
    }
    if (expr.varianteInfo) {
      return {
        __dante: 'enumerazione', tipo: expr.varianteInfo.nomeTipo,
        variante: expr.varianteInfo.variante,
        valori: expr.argomenti.map((a) => this.valuta(a, ambiente)),
      };
    }
    if (['leggi_porta_u8', 'scrivi_porta_u8', 'leggi_porta_u16', 'scrivi_porta_u16', 'leggi_porta_u32', 'scrivi_porta_u32',
  'leggi_volatile', 'scrivi_volatile', 'carica_idt', 'abilita_interrupt',
  'disabilita_interrupt', 'rimappa_pic',
  'smaschera_irq', 'maschera_irq', 'info_multiboot',
  'magic_multiboot', 'inizio_heap', 'fine_heap', 'cambia_contesto',
  'indirizzo_funzione', 'leggi_flag_interrupt', 'in_handler',
  'trampolino_fine', 'frame_interrotto', 'campo_frame', 'cambia_stack_interrotto',
  'leggi_cr0', 'leggi_cr2', 'leggi_cr3', 'leggi_cr4', 'scrivi_cr3',
  'invalida_tlb', 'abilita_nx', 'cpuid_eax', 'cpuid_edx', 'cpuid_ecx', 'inizio_testo',
  'fine_testo', 'inizio_dati', 'fine_dati', 'guardia_stack',
  'chiama_indirizzo', 'imposta_rsp0', 'leggi_rsp0',
  'syscall_utente', 'memoria_utente', 'scrivi_byte_utente',
  'leggi_byte_utente'].includes(expr.nome))
      throw new ErroreDante(`"${expr.nome}" è un intrinseco hardware: richiede il profilo freestanding (--target x86_64-none), non l'interprete`, expr.span);
    if (expr.nome === 'dimensione_di' || expr.nome === 'allineamento_di') {
      const layout = layoutTipo(expr.tipoArgomento, this.definizioni);
      if (!layout)
        throw new ErroreDante(`${expr.nome}(${expr.tipoArgomento}) non ha layout systems definito`, expr.span);
      return expr.nome === 'dimensione_di' ? layout.dimensione : layout.allineamento;
    }
    if (expr.conversioneBassa) {
      const v = this.valuta(expr.argomenti[0], ambiente);
      return avvolgiBasso(expr.conversioneBassa, v);
    }
    const argomenti = [];
    for (const a of expr.argomenti) argomenti.push(this.valuta(a, ambiente));
    if (this.incorporate[expr.nome]) return this.incorporate[expr.nome](...argomenti, expr);
    const fn = this.funzioni.get(expr.nome);
    if (!fn) throw new ErroreDante(`la funzione "${expr.nome}" non esiste: l'hai definita?`, expr.span);
    if (this.traccia)
      this.traccia({
        tipo: 'chiamata', nome: expr.nome, riga: expr.riga, colonna: expr.colonna,
        file: (expr.span && expr.span.nomeFile) || null,
      });
    if (++this.profondita > LIMITE_PROFONDITA) {
      this.profondita--;
      throw new ErroreDante(`troppe chiamate annidate (oltre ${LIMITE_PROFONDITA}): forse una funzione chiama se stessa senza fermarsi?`, expr.span);
    }
    const locale = new Ambiente(this.globale, true);
    fn.parametri.forEach((p, i) => locale.definisci(p.nome, argomenti[i]));
    for (const [nome, tipo] of raccogliSlot(fn.corpo))
      if (!locale.valori.has(nome)) locale.definisci(nome, valorePredefinito(tipo, this.definizioni));
    try {
      for (const istr of fn.corpo) this.eseguiIstruzione(istr, locale);
    } catch (e) {
      if (e instanceof Restituisci) return e.valore;
      // rete di sicurezza: se lo stack JS finisce prima del limite Dante
      // (frame più grandi dopo l'ottimizzazione JIT), stesso errore italiano
      if (e instanceof RangeError && this.profondita > 100)
        throw new ErroreDante(`troppe chiamate annidate (oltre ${LIMITE_PROFONDITA}): forse una funzione chiama se stessa senza fermarsi?`, expr.span);
      throw e;
    } finally { this.profondita--; }
    return null;
  }
  operatoreBinario(op, sx, dx, nodo) {
    const span = nodo && nodo.span;
    // systems: aritmetica a dimensione fissa con wrap definito
    const tipoBasso = nodo && nodo.tipoInferito;
    const BASSI = { u8: 8, u16: 16, u32: 32, u64: 64, i8: 8, i16: 16, i32: 32, i64: 64, usize: 64, isize: 64 };
    if (BASSI[tipoBasso] && ['+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>'].includes(op)) {
      const a = BigInt(Math.trunc(sx === true ? 1 : sx === false ? 0 : Number(sx))),
        b = typeof dx === 'bigint' ? dx : BigInt(Math.trunc(Number(dx)));
      const aa = typeof sx === 'bigint' ? sx : a;
      if ((op === '/' || op === '%') && b === 0n)
        throw new ErroreDante('divisione per zero: non si può dividere per 0', span);
      const bit = BigInt(BASSI[tipoBasso]);
      const conteggio = b & (bit - 1n); // mascherato, come freestanding
      let r = { '+': aa + b, '-': aa - b, '*': aa * b,
        '/': aa / b, '%': aa % b, '&': aa & b, '|': aa | b, '^': aa ^ b,
        '<<': aa << conteggio, '>>': aa >> conteggio }[op];
      return avvolgiBasso(tipoBasso, r);
    }
    if (op === '==') return uguali(sx, dx);
    if (op === '!=') return !uguali(sx, dx);
    if (op === '+') {
      if (typeof sx === 'string' || typeof dx === 'string') return inTesto(sx) + inTesto(dx);
      return sx + dx;
    }
    if (['>', '<', '>=', '<='].includes(op)) {
      // numeri: confronto diretto IEEE, così con NaN tutti i confronti
      // d'ordine sono falsi (come nel nativo); ridurli a un segno
      // renderebbe <= e >= veri con NaN
      if (typeof sx !== 'string')
        return { '>': sx > dx, '<': sx < dx, '>=': sx >= dx, '<=': sx <= dx }[op];
      const c = confrontaTesti(sx, dx);
      return { '>': c > 0, '<': c < 0, '>=': c >= 0, '<=': c <= 0 }[op];
    }
    if ((op === '/' || op === '%') && dx === 0)
      throw new ErroreDante(op === '/' ? 'divisione per zero: non si può dividere per 0' : 'resto per zero: non si può dividere per 0', span);
    return { '-': sx - dx, '*': sx * dx, '/': sx / dx, '%': sx % dx }[op];
  }
}

function eseguiDante(sorgente, opzioni = {}) {
  validaOpzioniInterprete(opzioni); // prima di tutto: uso API sbagliato
  const righe = [];
  const istruzioni = controllaTipi(sorgente, opzioni.nomeFile, opzioni);
  const interprete = new Interprete({
    scrivi: opzioni.scrivi !== undefined
      ? opzioni.scrivi : ((t) => righe.push(t)),
    chiedi: opzioni.chiedi,
    traccia: opzioni.traccia !== undefined ? opzioni.traccia : null,
    limitePassi: opzioni.limitePassi,
    argomenti: opzioni.argomenti,
    ambiente: opzioni.ambiente,
    scriviErrore: opzioni.scriviErrore,
  });
  interprete.eseguiIstruzioni(istruzioni);
  return righe;
}

module.exports = {
  Interprete, eseguiDante, inTesto, nomeTipo, valorePredefinito, raccogliSlot,
  decodificaTestoInput, sanitizzaTestoInput, UscitaDante,
  LIMITE_PASSI, LIMITE_PROFONDITA,
};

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
    if (istr.tipo === 'assegna' && istr.nome && istr.operatore === '=' && !slot.has(istr.nome))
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
function fsNode() {
  try { return require('fs'); } catch { return null; }
}
function primitiveLibreria() {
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
    _inverti: (lista) => [...lista].reverse(),
    _ordina: (lista) => [...lista].sort((a, b) =>
      typeof a === 'string' ? confrontaTesti(a, b)
        : (Number.isNaN(a) ? 1 : Number.isNaN(b) ? -1 : a < b ? -1 : a > b ? 1 : 0)),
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

class Interprete {
  constructor(opzioni = {}) {
    this.scrivi = opzioni.scrivi || ((testo) => console.log(testo));
    this.chiedi = opzioni.chiedi || (() => '');
    this.passi = 0;
    this.limitePassi = opzioni.limitePassi === undefined
      ? LIMITE_PASSI
      : opzioni.limitePassi === 0 ? Infinity : opzioni.limitePassi;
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
      chiavi: (d) => [...d.keys()],
      contiene: (d, chiave) => d.has(chiave),
      rimuovi: (d, chiave) => d.delete(chiave),
      aggiungi: (lista, elemento) => { lista.push(elemento); return lista; },
      numero: (x, nodo) => {
        if (typeof x === 'number') return x;
        const pulito = String(x).trim();
        // stessa grammatica del backend C: decimale o inf/Infinity,
        // spazi Unicode ai bordi (trim); "nan" è un errore in entrambi
        if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(pulito) &&
            !/^[+-]?(Infinity|inf)$/i.test(pulito))
          throw new ErroreDante(`"${inTesto(x)}" non è un numero valido`, nodo && nodo.span);
        return Number(pulito.replace(/inf(inity)?$/i, 'Infinity'));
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
      ...primitiveLibreria(),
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
          valore = this.operatoreBinario(istr.operatore[0], ambiente.leggi(istr.nome, istr), valore, istr);
        ambiente.assegna(istr.nome, valore);
        break;
      }
      case 'scegli': this.eseguiScegli(istr, ambiente); break;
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
      valore = this.operatoreBinario(istr.operatore[0], attuale, valore, istr);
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
  const righe = [];
  const istruzioni = controllaTipi(sorgente, opzioni.nomeFile, opzioni);
  const interprete = new Interprete({
    scrivi: opzioni.scrivi || ((t) => righe.push(t)),
    chiedi: opzioni.chiedi || (() => ''),
    traccia: opzioni.traccia || null,
    limitePassi: opzioni.limitePassi,
  });
  interprete.eseguiIstruzioni(istruzioni);
  return righe;
}

module.exports = {
  Interprete, eseguiDante, inTesto, nomeTipo, valorePredefinito, raccogliSlot,
  decodificaTestoInput,
  LIMITE_PASSI, LIMITE_PROFONDITA,
};

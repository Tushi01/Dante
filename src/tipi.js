'use strict';
// Controllo dei tipi statico (0.2): definisce la semantica supportata in modo
// identico per interprete, IR e backend C. Annota l'AST con tipoInferito su
// ogni espressione, tipoVariabile sulle assegnazioni e firma sulle funzioni.
// Tipi: numero, testo, booleano, lista[T], forse T, niente, sconosciuto
// (solo interno: lista vuota non ancora raffinata). Niente null.
const { ErroreDante } = require('./errori.js');
const { caricaProgramma } = require('./moduli.js');

const TIPI_BASE = new Set(['numero', 'testo', 'booleano']);
const NOMI_RISERVATI = new Set([
  'lunghezza', 'aggiungi', 'numero', 'testo', 'casuale', 'arrotonda', 'oppure',
  'booleano', 'lista',
  // 0.6
  'successo', 'errore', 'chiavi', 'contiene', 'rimuovi', 'dizionario', 'esito',
  // 0.7/0.8 (verifica + primitive interne con prefisso _)
  'verifica',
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
  '_inverti', '_ordina', '_primo', '_ultimo',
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
  return [dentro, 'sconosciuto'];
}

function compatibile(atteso, ottenuto) {
  if (!atteso || !ottenuto || atteso === 'sconosciuto' || ottenuto === 'sconosciuto') return true;
  if (atteso === ottenuto) return true;
  if (eForse(atteso) && eForse(ottenuto)) return compatibile(dentroForse(atteso), dentroForse(ottenuto));
  if (eForse(atteso) && (ottenuto === 'niente' || compatibile(dentroForse(atteso), ottenuto))) return true;
  // lista vuota non raffinata: compatibile con qualunque lista (il tipo si raffina)
  if (eLista(atteso) && eLista(ottenuto) &&
      (dentroLista(atteso) === 'sconosciuto' || dentroLista(ottenuto) === 'sconosciuto')) return true;
  if (eDizionario(atteso) && eDizionario(ottenuto)) {
    const [ca, va] = partiDizionario(atteso);
    const [co, vo] = partiDizionario(ottenuto);
    return (ca === co || ca === 'sconosciuto' || co === 'sconosciuto') &&
      compatibile(va, vo);
  }
  // errore("...") è esito[sconosciuto]: compatibile con ogni esito[T]
  if (eEsito(atteso) && eEsito(ottenuto))
    return dentroEsito(ottenuto) === 'sconosciuto' ||
      compatibile(dentroEsito(atteso), dentroEsito(ottenuto));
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
  if (eForse(a) && eForse(b)) {
    const dentro = unifica(dentroForse(a), dentroForse(b));
    return dentro ? `forse ${dentro}` : null;
  }
  if (eLista(a) && eLista(b)) {
    const dentro = unifica(dentroLista(a), dentroLista(b));
    return dentro ? `lista[${dentro}]` : null;
  }
  if (eDizionario(a) && eDizionario(b)) {
    const [ca, va] = partiDizionario(a);
    const [co, vo] = partiDizionario(b);
    const chiave = unifica(ca, co);
    const valore = unifica(va, vo);
    return chiave && valore ? `dizionario[${chiave}, ${valore}]` : null;
  }
  if (eEsito(a) && eEsito(b)) {
    const dentro = unifica(dentroEsito(a), dentroEsito(b));
    return dentro ? `esito[${dentro}]` : null;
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
  if (attuale === 'dizionario[sconosciuto, sconosciuto]' && eDizionario(nuovo)) return nuovo;
  if (attuale === 'esito[sconosciuto]' && eEsito(nuovo)) return nuovo;
  return attuale;
}

class ControlloreTipi {
  constructor() {
    this.funzioni = new Map(); // nome -> { parametri: [tipi], restituisce, nodo }
    this.strutture = new Map(); // nome -> { campi: [{nome, tipo}], nodo }
    this.enumerazioni = new Map(); // nome -> { varianti: [{nome, tipi}], nodo }
  }
  errore(messaggio, nodo) { throw new ErroreDante(messaggio, nodo && nodo.span ? nodo.span : nodo); }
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
    const contesto = { inFunzione: false, cicli: 0, tipoRestituito: null, nomeFunzione: null, globali: new Set(), locali: new Set() };
    this.blocco(istruzioni, new Map(), contesto, true);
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
      if (['mentre', 'ripeti', 'per'].includes(istr.tipo) && this.haRestituzioneConValore(istr.corpo)) return true;
      if (istr.tipo === 'scegli' && istr.casi.some((c) => this.haRestituzioneConValore(c.corpo))) return true;
    }
    return false;
  }
  garantisceRestituzione(istruzioni) {
    for (const istr of istruzioni) {
      if (istr.tipo === 'restituisci' && istr.valore) return true;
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
  controllaNomeVariabile(nome, nodo, contesto) {
    this.controllaNomeDichiarabile(nome, nodo, 'la variabile');
    if (this.funzioni.has(nome))
      this.errore(`"${nome}" è già il nome di una funzione: una variabile non può chiamarsi così`, nodo);
    if (this.strutture.has(nome) || this.enumerazioni.has(nome))
      this.errore(`"${nome}" è già il nome di un tipo: una variabile non può chiamarsi così`, nodo);
    if (contesto.inFunzione && contesto.globali.has(nome) && !contesto.locali.has(nome))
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
      case 'assegna': {
        if (istr.destinazione) {
          // campo di struttura o elemento di lista/dizionario: si modifica
          // il contenuto, anche di una globale dentro una funzione (come
          // aggiungi su una lista globale); il nome non viene riassegnato
          const tipoDest = this.tipoDestinazione(istr, ambiente, contesto);
          const ottenuto = this.tipoDi(istr.valore, ambiente, contesto);
          if (istr.operatore !== '=') {
            const risultato = this.tipoBinaria(istr.operatore[0], tipoDest, ottenuto, istr);
            if (!compatibile(tipoDest, risultato))
              this.errore(`questa destinazione è di tipo ${tipoDest}, non puoi aggiornarla con un ${risultato}`, istr);
          } else if (!compatibile(tipoDest, ottenuto)) {
            this.errore(`questa destinazione è di tipo ${tipoDest} ma le assegni un ${ottenuto}: in Dante i tipi non si mescolano`, istr);
          }
          // dizionario vuoto non raffinato: la prima assegnazione a chiave
          // ne fissa chiave e valore (come aggiungi per le liste vuote)
          const dest = istr.destinazione;
          if (dest.tipo === 'indice' && dest.lista.tipo === 'nome' &&
              ambiente.get(dest.lista.nome) === 'dizionario[sconosciuto, sconosciuto]')
            ambiente.set(dest.lista.nome, `dizionario[${dest.tipoIndice}, ${ottenuto}]`);
          break;
        }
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
        istr.tipoSorgente = t;
        let elemento;
        if (eLista(t)) elemento = dentroLista(t);
        else if (t === 'testo') elemento = 'testo';
        else if (eDizionario(t)) elemento = partiDizionario(t)[0]; // chiavi, in ordine di inserimento
        else this.errore(`per...in vuole una lista, un testo o un dizionario (ne visita le chiavi), non ${t}`, istr.lista);
        const esistente = ambiente.get(istr.variabile);
        this.controllaNomeVariabile(istr.variabile, istr, contesto);
        if (contesto.inFunzione) contesto.locali.add(istr.variabile);
        // scope = funzione o programma, i blocchi non creano scope: riusare
        // nel ciclo una variabile/parametro di altro tipo è un errore anche
        // dentro una funzione, come a livello globale e nelle catture di
        // scegli (audit A2); stesso tipo e raffinamento da vuoto restano ok
        if (raffina(esistente, elemento) !== elemento && esistente !== elemento)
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
  // tipo della destinazione di un'assegnazione a campo/elemento; annota
  // istr.tipoDestinazione e i tipi di oggetto/indice per IR e interprete
  tipoDestinazione(istr, ambiente, contesto) {
    const dest = istr.destinazione;
    if (dest.tipo === 'campo') {
      const tOggetto = this.tipoDi(dest.oggetto, ambiente, contesto);
      const def = this.strutture.get(tOggetto);
      if (!def)
        this.errore(`puoi assegnare un campo solo a una struttura, non a ${tOggetto}`, dest);
      const indice = def.campi.findIndex((c) => c.nome === dest.campo);
      if (indice < 0)
        this.errore(`la struttura ${tOggetto} non ha un campo "${dest.campo}" (campi: ${def.campi.map((c) => c.nome).join(', ') || 'nessuno'})`, dest);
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
      if (tIndice !== 'numero')
        this.errore(`l'indice di una lista deve essere un numero, non ${tIndice}`, dest.indice);
      istr.tipoDestinazione = dentroLista(tOggetto);
      return istr.tipoDestinazione;
    }
    if (eDizionario(tOggetto)) {
      const [chiave, valore] = partiDizionario(tOggetto);
      if (chiave !== 'sconosciuto' && tIndice !== chiave)
        this.errore(`la chiave di questo dizionario deve essere ${chiave}, non ${tIndice}`, dest.indice);
      dest.tipoIndice = tIndice;
      istr.tipoDestinazione = valore;
      return valore;
    }
    this.errore(`puoi assegnare un elemento solo a una lista o un dizionario, non a ${tOggetto}`, dest);
  }
  registraCattura(nome, tipo, ambiente, contesto, nodo) {
    if (nome === '_') return;
    this.controllaNomeVariabile(nome, nodo, contesto);
    if (contesto.inFunzione) contesto.locali.add(nome);
    const esistente = ambiente.get(nome);
    if (esistente && raffina(esistente, tipo) !== tipo && esistente !== tipo)
      this.errore(`"${nome}" è già di tipo ${esistente}, ma qui cattura un valore ${tipo}: usa un altro nome`, nodo);
    ambiente.set(nome, tipo);
  }
  controllaScegli(istr, ambiente, contesto) {
    const t = this.tipoDi(istr.valore, ambiente, contesto);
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
            this.errore(`caso niente: il valore di "scegli" è ${t}, non un forse: niente non può capitare`, modello);
          copertoNiente = true;
        } else if (!compatibile(t, tv) && !(eForse(t) && dentroForse(t) === tv)) {
          this.errore(`caso ${JSON.stringify(modello.valore)}: il valore di "scegli" è ${t}, non ${tv}`, modello);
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
          this.errore(`l'enumerazione ${t} non ha una variante "${modello.variante}" (varianti: ${def.varianti.map((v) => v.nome).join(', ')})`, modello);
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
    this.errore(`tipo sconosciuto "${t}": usa numero, testo, booleano, lista[...], dizionario[testo, numero], esito[numero], forse numero o una struttura/enumerazione definita`, nodo);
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
        if (this.strutture.has(expr.nome))
          this.errore(`"${expr.nome}" è una struttura: creala con i campi nominati, esempio ${expr.nome}(campo: valore)`, expr);
        if (this.enumerazioni.has(expr.nome))
          this.errore(`"${expr.nome}" è una enumerazione: usa una variante, esempio ${expr.nome}.${this.enumerazioni.get(expr.nome).varianti[0].nome}`, expr);
        this.errore(`la variabile "${expr.nome}" non esiste: l'hai creata prima di usarla?`, expr);
        break;
      }
      case 'dizionario': {
        if (!expr.coppie.length) {
          expr.tipoChiave = 'sconosciuto'; expr.tipoValore = 'sconosciuto';
          return 'dizionario[sconosciuto, sconosciuto]';
        }
        let chiave = null, valore = null;
        for (const coppia of expr.coppie) {
          const tc = this.tipoDi(coppia.chiave, ambiente, contesto);
          const tv = this.tipoDi(coppia.valore, ambiente, contesto);
          if (!TIPI_BASE.has(tc))
            this.errore(`la chiave di un dizionario deve essere testo, numero o booleano, non ${tc}`, coppia.chiave);
          chiave = chiave === null ? tc : unifica(chiave, tc);
          if (!chiave) this.errore('dizionario con chiavi di tipi misti: un dizionario ha un solo tipo di chiave', expr);
          valore = valore === null ? tv : unifica(valore, tv);
          if (!valore) this.errore('dizionario con valori di tipi misti: un dizionario ha un solo tipo di valore', expr);
        }
        if (valore === 'niente')
          this.errore('un dizionario di soli niente non ha senso: dichiara il tipo, esempio d: dizionario[testo, forse numero] = {"a": niente}', expr);
        expr.tipoChiave = chiave; expr.tipoValore = valore;
        return `dizionario[${chiave}, ${valore}]`;
      }
      case 'campo': {
        // Nome.Variante di una enumerazione (senza valori)
        if (expr.oggetto.tipo === 'nome' && this.enumerazioni.has(expr.oggetto.nome)) {
          const def = this.enumerazioni.get(expr.oggetto.nome);
          const indice = def.varianti.findIndex((v) => v.nome === expr.campo);
          if (indice < 0)
            this.errore(`l'enumerazione ${expr.oggetto.nome} non ha una variante "${expr.campo}" (varianti: ${def.varianti.map((v) => v.nome).join(', ')})`, expr);
          if (def.varianti[indice].tipi.length)
            this.errore(`la variante ${expr.oggetto.nome}.${expr.campo} porta ${def.varianti[indice].tipi.length} valori: scrivi ${expr.oggetto.nome}.${expr.campo}(...)`, expr);
          expr.varianteInfo = { nomeTipo: expr.oggetto.nome, variante: expr.campo, indice };
          return expr.oggetto.nome;
        }
        const tOggetto = this.tipoDi(expr.oggetto, ambiente, contesto);
        if (eForse(tOggetto))
          this.errore(`questo valore è "${tOggetto}": potrebbe essere niente. Controllalo prima con "se x != niente { ... }"`, expr);
        const def = this.strutture.get(tOggetto);
        if (!def)
          this.errore(`puoi leggere un campo solo da una struttura, non da ${tOggetto}`, expr);
        const indice = def.campi.findIndex((c) => c.nome === expr.campo);
        if (indice < 0)
          this.errore(`la struttura ${tOggetto} non ha un campo "${expr.campo}" (campi: ${def.campi.map((c) => c.nome).join(', ') || 'nessuno'})`, expr);
        expr.indiceCampo = indice;
        expr.nomeTipoStruttura = tOggetto;
        return def.campi[indice].tipo;
      }
      case 'prova': {
        const t = this.tipoDi(expr.expr, ambiente, contesto);
        if (!eEsito(t))
          this.errore(`"prova" vuole un esito[...], non ${t}: esempio x = prova dividi(10, 2)`, expr);
        if (!contesto.inFunzione)
          this.errore('"prova" si usa solo dentro una funzione che restituisce un esito[...]: nel programma principale gestisci l\'esito con "scegli"', expr);
        if (!eEsito(contesto.tipoRestituito))
          this.errore(`"prova" propaga l'errore restituendolo, quindi la funzione "${contesto.nomeFunzione}" deve restituire un esito[...], non ${contesto.tipoRestituito}`, expr);
        expr.tipoEsito = t;
        return dentroEsito(t);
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
        expr.tipoOggetto = t;
        if (eDizionario(t)) {
          const [chiave, valore] = partiDizionario(t);
          if (chiave !== 'sconosciuto' && ti !== chiave)
            this.errore(`la chiave di questo dizionario deve essere ${chiave}, non ${ti}`, expr.indice);
          // chiave assente = niente: leggere un dizionario dà un forse.
          // Se il valore è già forse V, chiave assente e valore niente
          // coincidono: il risultato è forse V, mai "forse forse V" (C-01)
          return eForse(valore) ? valore : `forse ${valore}`;
        }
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
        (eLista(sx) && eLista(dx) && compatibile(sx, dx)) ||
        (eDizionario(sx) && eDizionario(dx) && compatibile(sx, dx)) ||
        (eEsito(sx) && eEsito(dx) && compatibile(sx, dx));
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
    // costruzione di una variante con valori: Forma.Cerchio(3)
    if (expr.oggetto) {
      if (expr.oggetto.tipo !== 'nome' || !this.enumerazioni.has(expr.oggetto.nome))
        this.errore('qui puoi chiamare solo una variante di enumerazione, esempio Forma.Cerchio(3): i campi di una struttura non sono funzioni', expr);
      if (expr.argomentiNominati && expr.argomentiNominati.length)
        this.errore('i valori di una variante si danno in ordine, senza nome', expr);
      const def = this.enumerazioni.get(expr.oggetto.nome);
      const indice = def.varianti.findIndex((v) => v.nome === expr.variante);
      if (indice < 0)
        this.errore(`l'enumerazione ${expr.oggetto.nome} non ha una variante "${expr.variante}" (varianti: ${def.varianti.map((v) => v.nome).join(', ')})`, expr);
      const variante = def.varianti[indice];
      if (expr.argomenti.length !== variante.tipi.length)
        this.errore(`la variante ${expr.oggetto.nome}.${variante.nome} vuole ${variante.tipi.length} valori (${variante.tipi.join(', ') || 'nessuno'}), ne hai dati ${expr.argomenti.length}`, expr);
      expr.argomenti.forEach((a, i) => {
        const t = this.tipoDi(a, ambiente, contesto);
        if (!compatibile(variante.tipi[i], t))
          this.errore(`valore ${i + 1} di ${expr.oggetto.nome}.${variante.nome}: serve ${variante.tipi[i]}, hai dato ${t}`, a);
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
          this.errore(`la struttura ${expr.nome} non ha un campo "${arg.nome}" (campi: ${def.campi.map((c) => c.nome).join(', ') || 'nessuno'})`, arg);
        const t = this.tipoDi(arg.valore, ambiente, contesto);
        if (!compatibile(campo.tipo, t))
          this.errore(`campo "${arg.nome}" di ${expr.nome}: serve ${campo.tipo}, hai dato ${t}`, arg.valore);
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
          if (!compatibile(firmaP.argomenti[i], t))
            this.errore(`argomento ${i + 1} di "${nome.replace(/^_/, '')}": serve ${firmaP.argomenti[i]}, hai dato ${t}`, expr);
        });
        return firmaP.restituisce;
      }
      if (nome === '_inverti' || nome === '_ordina' || nome === '_primo' || nome === '_ultimo') {
        arity(1);
        if (!eLista(tipiArg[0]))
          this.errore(`"${nome.slice(1)}" vuole una lista, non ${tipiArg[0]}`, expr);
        if (nome === '_ordina' && !['numero', 'testo', 'sconosciuto'].includes(dentroLista(tipiArg[0])))
          this.errore(`"ordina" ordina liste di numeri o di testi, non ${tipiArg[0]}`, expr);
        if (nome === '_primo' || nome === '_ultimo') {
          // lista vuota = niente: come la lettura da dizionario (C-01),
          // su lista[forse V] il risultato è forse V, mai "forse forse V"
          const elemento = dentroLista(tipiArg[0]);
          return eForse(elemento) ? elemento : `forse ${elemento}`;
        }
        return tipiArg[0];
      }
      switch (nome) {
        case 'lunghezza':
          arity(1);
          if (!eLista(tipiArg[0]) && !eDizionario(tipiArg[0]) && tipiArg[0] !== 'testo')
            this.errore(`lunghezza() vuole una lista, un testo o un dizionario, non ${tipiArg[0]}`, expr);
          return 'numero';
        case 'successo':
          arity(1);
          // successo(niente) vale per esito[forse T]: il tipo si raffina
          // dall'assegnazione/ritorno, come errore(...)
          if (tipiArg[0] === 'niente') return 'esito[forse sconosciuto]';
          return `esito[${tipiArg[0]}]`;
        case 'errore':
          arity(1);
          if (tipiArg[0] !== 'testo')
            this.errore(`errore() vuole un messaggio di testo, non ${tipiArg[0]}`, expr);
          return 'esito[sconosciuto]';
        case 'chiavi':
          arity(1);
          if (!eDizionario(tipiArg[0]))
            this.errore(`chiavi() vuole un dizionario, non ${tipiArg[0]}`, expr);
          return `lista[${partiDizionario(tipiArg[0])[0]}]`;
        case 'contiene': case 'rimuovi': {
          arity(2);
          if (!eDizionario(tipiArg[0]))
            this.errore(`${nome}() vuole un dizionario come primo argomento, non ${tipiArg[0]}`, expr);
          const chiave = partiDizionario(tipiArg[0])[0];
          if (chiave !== 'sconosciuto' && tipiArg[1] !== chiave)
            this.errore(`${nome}(): la chiave deve essere ${chiave}, hai dato ${tipiArg[1]}`, expr);
          return 'booleano';
        }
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

function controllaTipi(sorgente, nomeFile, opzioni = {}) {
  const istruzioni = caricaProgramma(sorgente, nomeFile, opzioni);
  new ControlloreTipi().controlla(istruzioni);
  return istruzioni;
}

module.exports = {
  ControlloreTipi, controllaTipi, compatibile, unifica, raffina,
  eForse, dentroForse, eLista, dentroLista, eEsito, dentroEsito,
  eDizionario, partiDizionario, INCORPORATE, NOMI_RISERVATI, PRIMITIVE,
};

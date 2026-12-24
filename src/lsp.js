'use strict';
// Language Server Protocol (0.7): server su stdio, JSON-RPC con framing
// Content-Length. Supporto onesto e minimo: initialize, sincronizzazione
// completa dei documenti (didOpen/didChange/didClose) con
// publishDiagnostics (errori di sintassi/tipi + avvisi del linter),
// hover, completion e documentSymbol. Niente rename/formatting LSP,
// niente riferimenti: vedi SPECIFICA.md.
const { analizzaSintassi } = require('./parser.js');
const { controllaTipi } = require('./tipi.js');
const { analizzaAST } = require('./analizza.js');
const { diagnosticaDaErrore } = require('./diagnostica.js');
const { ErroreDante } = require('./errori.js');

const DESCRIZIONI = {
  scrivi: 'scrivi valori... — stampa valori separati da spazio e va a capo',
  chiedi: 'chiedi "domanda" — legge una riga da tastiera (testo)',
  se: 'se condizione { ... } altrimenti { ... }',
  mentre: 'mentre condizione { ... } — ciclo con condizione',
  ripeti: 'ripeti N volte { ... }',
  per: 'per elemento in lista { ... }',
  funzione: 'funzione nome(parametri) -> tipo { ... }',
  restituisci: 'restituisci valore — esce dalla funzione',
  struttura: 'struttura Nome { campo: tipo }',
  enumerazione: 'enumerazione Nome { Variante, Altra(numero) }',
  scegli: 'scegli valore { caso ... { } altrimenti { } } — pattern matching esaustivo',
  importa: 'importa "modulo.dante" — anche "std/testo.dante" e dipendenze di progetto',
  pubblica: 'pubblica — rende visibile fuori dal modulo',
  costante: 'costante nome = valore — legame fisso: il nome non si riassegna, il contenuto resta modificabile',
  come: 'importa "modulo.dante" come nome — i nomi pubblici si usano qualificati: nome.funzione()',
  prova: 'prova esito — propaga l\'errore alla funzione chiamante',
  forse: 'forse T — un valore che può essere niente (niente null in Dante)',
  niente: 'niente — il valore assente di un forse',
  lunghezza: 'lunghezza(x) -> numero — elementi di lista/dizionario o caratteri di testo',
  aggiungi: 'aggiungi(lista, elemento) — aggiunge in fondo alla lista',
  numero: 'numero(testo) -> numero — converte un testo in numero',
  testo: 'testo(x) -> testo — converte numero/booleano in testo',
  casuale: 'casuale(minimo, massimo) -> numero — intero casuale inclusivo',
  arrotonda: 'arrotonda(x) -> numero — intero più vicino',
  oppure: 'oppure(forse, riserva) — valore presente o riserva',
  successo: 'successo(valore) -> esito[T]',
  errore: 'errore("messaggio") -> esito[T]',
  chiavi: 'chiavi(dizionario) -> lista delle chiavi',
  contiene: 'contiene(dizionario, chiave) -> booleano',
  rimuovi: 'rimuovi(dizionario, chiave) -> booleano',
  verifica: 'verifica(condizione, "messaggio") — ferma il programma se è falsa (per dante testa)',
  // D-25: TUTTI i nomi pubblici std (coerenza con libreria/*.dante
  // verificata dai test: se la stdlib cresce, aggiorna qui e in analizza.js)
  leggi_file: 'leggi_file(percorso) -> esito[testo] — da std/file.dante',
  scrivi_file: 'scrivi_file(percorso, contenuto) -> esito[booleano] — da std/file.dante',
  aggiungi_a_file: 'aggiungi_a_file(percorso, contenuto) -> esito[booleano] — da std/file.dante',
  esiste: 'esiste(percorso) -> booleano — da std/file.dante',
  elenca_cartella: 'elenca_cartella(percorso) -> esito[lista[testo]] — da std/file.dante',
  crea_cartella: 'crea_cartella(percorso) -> esito[booleano] — un livello, da std/file.dante',
  rimuovi_file: 'rimuovi_file(percorso) -> esito[booleano] — da std/file.dante',
  maiuscolo: 'maiuscolo(testo) -> testo — da std/testo.dante',
  minuscolo: 'minuscolo(testo) -> testo — da std/testo.dante',
  taglia_spazi: 'taglia_spazi(testo) -> testo — da std/testo.dante',
  dividi: 'dividi(testo, separatore) -> lista[testo] — da std/testo.dante',
  unisci: 'unisci(lista[testo], separatore) -> testo — da std/testo.dante',
  contiene_testo: 'contiene_testo(testo, pezzo) -> booleano — da std/testo.dante',
  inizia_con: 'inizia_con(testo, prefisso) -> booleano — da std/testo.dante',
  finisce_con: 'finisce_con(testo, suffisso) -> booleano — da std/testo.dante',
  sostituisci: 'sostituisci(testo, vecchio, nuovo) -> testo — da std/testo.dante',
  codice_carattere: 'codice_carattere(testo) -> numero — codepoint del primo carattere, da std/testo.dante',
  carattere_da_codice: 'carattere_da_codice(codice) -> esito[testo] — da std/testo.dante',
  numero_da_testo: 'numero_da_testo(testo) -> esito[numero] — come numero() ma esito, da std/testo.dante',
  sottotesto: 'sottotesto(testo, inizio, lunghezza) -> esito[testo] — per codepoint, da std/testo.dante',
  ripeti_testo: 'ripeti_testo(testo, volte) -> testo — da std/testo.dante',
  riempi_a_sinistra: 'riempi_a_sinistra(testo, larghezza, riempimento) -> testo — da std/testo.dante',
  riempi_a_destra: 'riempi_a_destra(testo, larghezza, riempimento) -> testo — da std/testo.dante',
  pi_greco: 'pi_greco -> numero — costante, da std/matematica.dante',
  radice: 'radice(x) -> numero — da std/matematica.dante',
  potenza: 'potenza(base, esponente) -> numero — da std/matematica.dante',
  assoluto: 'assoluto(x) -> numero — da std/matematica.dante',
  minimo: 'minimo(a, b) -> numero — da std/matematica.dante',
  massimo: 'massimo(a, b) -> numero — da std/matematica.dante',
  pavimento: 'pavimento(x) -> numero — intero sotto, da std/matematica.dante',
  soffitto: 'soffitto(x) -> numero — intero sopra, da std/matematica.dante',
  seno: 'seno(angolo) -> numero — radianti, da std/matematica.dante',
  coseno: 'coseno(angolo) -> numero — radianti, da std/matematica.dante',
  logaritmo: 'logaritmo(x) -> numero — naturale, da std/matematica.dante',
  tangente: 'tangente(angolo) -> numero — radianti, da std/matematica.dante',
  inverti_numeri: 'inverti_numeri(lista[numero]) -> lista[numero] — da std/collezioni.dante',
  inverti_testi: 'inverti_testi(lista[testo]) -> lista[testo] — da std/collezioni.dante',
  ordina_numeri: 'ordina_numeri(lista[numero]) -> lista[numero] — da std/collezioni.dante',
  ordina_testi: 'ordina_testi(lista[testo]) -> lista[testo] — da std/collezioni.dante',
  primo_numero: 'primo_numero(lista[numero]) -> forse numero — da std/collezioni.dante',
  primo_testo: 'primo_testo(lista[testo]) -> forse testo — da std/collezioni.dante',
  ultimo_numero: 'ultimo_numero(lista[numero]) -> forse numero — da std/collezioni.dante',
  ultimo_testo: 'ultimo_testo(lista[testo]) -> forse testo — da std/collezioni.dante',
  somma_numeri: 'somma_numeri(lista[numero]) -> numero — da std/collezioni.dante',
  media_numeri: 'media_numeri(lista[numero]) -> esito[numero] — da std/collezioni.dante',
  contiene_numero: 'contiene_numero(lista[numero], cercato) -> booleano — da std/collezioni.dante',
  contiene_elemento: 'contiene_elemento(lista[testo], cercato) -> booleano — da std/collezioni.dante',
  ora: 'ora() -> numero — secondi Unix, da std/tempo.dante',
  ora_millisecondi: 'ora_millisecondi() -> numero — millisecondi Unix, da std/tempo.dante',
  formatta_data_utc: 'formatta_data_utc(secondi) -> esito[testo] — ISO 8601 UTC 1970..9999, da std/tempo.dante',
  aspetta: 'aspetta(secondi) — pausa, da std/tempo.dante',
  argomenti: 'argomenti() -> lista[testo] — argomenti del programma, da std/processo.dante',
  variabile_ambiente: 'variabile_ambiente(nome) -> forse testo — da std/processo.dante',
  scrivi_errore: 'scrivi_errore(messaggio) — scrive su stderr, da std/processo.dante',
  esci: 'esci(codice) — termina con codice intero 0..255, da std/processo.dante',
  cartella_corrente: 'cartella_corrente() -> testo — cartella di lavoro, da std/processo.dante',
  Json: 'Json — enumerazione dei valori JSON (Nullo, Vero, Falso, Numero, Testo, Lista, Oggetto), da std/json.dante',
  analizza_json: 'analizza_json(testo) -> esito[Json] — RFC 8259 stretto, da std/json.dante',
  serializza_json: 'serializza_json(Json) -> esito[testo] — compatto, da std/json.dante',
  json_campo: 'json_campo(Json, nome) -> forse Json — da std/json.dante',
  come_numero: 'come_numero(Json) -> forse numero — da std/json.dante',
  come_testo: 'come_testo(Json) -> forse testo — da std/json.dante',
  come_booleano: 'come_booleano(Json) -> forse booleano — da std/json.dante',
  come_lista: 'come_lista(Json) -> forse lista[Json] — da std/json.dante',
  come_oggetto: 'come_oggetto(Json) -> forse dizionario[testo, Json] — da std/json.dante',
  analizza_csv: 'analizza_csv(testo) -> esito[lista[lista[testo]]] — RFC 4180, da std/csv.dante',
  analizza_csv_con: 'analizza_csv_con(testo, separatore) -> esito[lista[lista[testo]]] — da std/csv.dante',
  serializza_csv: 'serializza_csv(righe) -> testo — quoting minimo, LF, da std/csv.dante',
  csv_con_intestazioni: 'csv_con_intestazioni(testo) -> esito[lista[dizionario[testo, testo]]] — da std/csv.dante',
};
const PAROLE_COMPLETAMENTO = [
  'se', 'altrimenti', 'mentre', 'ripeti', 'volte', 'per', 'in', 'funzione',
  'restituisci', 'scrivi', 'chiedi', 'vero', 'falso', 'niente', 'forse',
  'e', 'o', 'non', 'salta', 'fermati', 'importa', 'pubblica', 'struttura',
  'enumerazione', 'scegli', 'caso', 'prova', 'costante', 'come',
];

function percorsoDaUri(uri) {
  if (!uri || typeof uri !== 'string' || !uri.startsWith('file://')) return null;
  try {
    const u = new URL(uri);
    let percorso = decodeURIComponent(u.pathname);
    // Windows: file:///C:/... -> C:/... (niente slash prima del drive)
    percorso = percorso.replace(/^\/([A-Za-z]:)(?=\/|$)/, '$1');
    // UNC: file://server/share/... -> //server/share/...
    if (u.hostname && u.hostname !== 'localhost')
      percorso = '//' + u.hostname + percorso;
    return percorso;
  } catch { return null; }
}

function simboliDocumento(istruzioni) {
  const simboli = [];
  const intervallo = (nodo, lunghezzaNome, scarto = 0) => ({
    start: { line: (nodo.riga || 1) - 1, character: (nodo.colonna || 1) - 1 + scarto },
    end: {
      line: (nodo.riga || 1) - 1,
      character: (nodo.colonna || 1) - 1 + scarto + (lunghezzaNome || 1),
    },
  });
  // D-25: selectionRange sul NOME dichiarato, non sulla parola chiave
  // (nodo.colonna punta alla parola chiave: funzione/struttura/...)
  const intervalloNome = (istr) =>
    intervallo(istr, istr.nome.length, istr.tipo.length + 1);
  for (const istr of istruzioni) {
    if (istr.tipo === 'importa' && istr.alias) {
      const scarto = 'importa '.length + istr.percorso.length + 2 + ' come '.length;
      simboli.push({
        name: istr.alias, kind: 2, // Module
        detail: `importa "${istr.percorso}" come ${istr.alias}`,
        range: intervallo(istr, scarto + istr.alias.length),
        selectionRange: intervallo(istr, istr.alias.length, scarto),
      });
    } else if (istr.tipo === 'funzione') {
      const parametri = istr.parametri.map((p) =>
        p.nome + (p.tipo ? `: ${p.tipo}` : '')).join(', ');
      simboli.push({
        name: istr.nome, kind: 12, // Function
        detail: `funzione ${istr.nome}(${parametri})` +
          (istr.tipoRestituito ? ` -> ${istr.tipoRestituito}` : ''),
        range: intervallo(istr, 8 + 1 + istr.nome.length),
        selectionRange: intervalloNome(istr),
      });
    } else if (istr.tipo === 'struttura' || istr.tipo === 'enumerazione') {
      const membri = istr.tipo === 'struttura' ? istr.campi : istr.varianti;
      simboli.push({
        name: istr.nome, kind: istr.tipo === 'struttura' ? 23 : 10, // Struct/Enum
        detail: istr.tipo,
        range: intervallo(istr, istr.tipo.length + 1 + istr.nome.length),
        selectionRange: intervalloNome(istr),
        children: membri.map((m) => ({
          name: m.nome, kind: istr.tipo === 'struttura' ? 8 : 22, // Field/EnumMember
          detail: istr.tipo === 'struttura' ? m.tipo : m.tipi.join(', '),
          range: intervallo(m, m.nome.length),
          selectionRange: intervallo(m, m.nome.length),
        })),
      });
    } else if (istr.tipo === 'assegna' && istr.nome && !istr.destinazione &&
               !simboli.some((s) => s.name === istr.nome)) {
      // "costante nome": la colonna del nodo punta a "costante"
      const scarto = istr.costante ? 'costante '.length : 0;
      simboli.push({
        name: istr.nome, kind: istr.costante ? 14 : 13, // Constant/Variable
        detail: (istr.costante ? 'costante ' : '') +
          (istr.tipoDichiarato || (istr.costante ? '' : 'variabile')).trim(),
        range: intervallo(istr, scarto + istr.nome.length),
        selectionRange: intervallo(istr, istr.nome.length, scarto),
      });
    }
  }
  return simboli;
}

// creaServerLSP({ invia(messaggio), esci(codice) }) -> { ricevi(messaggio) }
// Separato dal trasporto stdio così i test lo guidano in processo e via
// processo figlio con JSON-RPC scriptato.
function creaServerLSP(opzioni = {}) {
  const invia = opzioni.invia || (() => {});
  const esci = opzioni.esci || (() => {});
  const documenti = new Map(); // uri -> testo
  let chiusuraRichiesta = false;

  function diagnostiche(uri, testo) {
    const percorso = percorsoDaUri(uri);
    const risultato = [];
    let istruzioni = null;
    try {
      istruzioni = analizzaSintassi(testo, percorso || undefined);
    } catch (e) {
      risultato.push(diagnosticaDaErrore(e, percorso));
    }
    if (istruzioni) {
      let metadatiModuli = null;
      try {
        metadatiModuli = controllaTipi(testo, percorso || undefined).metadatiModuli;
      } catch (e) {
        if (e instanceof ErroreDante) risultato.push(diagnosticaDaErrore(e, percorso));
      }
      for (const avviso of analizzaAST(istruzioni, percorso || undefined,
        { metadatiModuli, soloFile: percorso || undefined }))
        risultato.push(avviso);
    }
    return risultato.map((d) => ({
      range: {
        start: { line: Math.max(0, (d.riga || 1) - 1), character: Math.max(0, (d.colonna || 1) - 1) },
        end: { line: Math.max(0, (d.riga || 1) - 1), character: Math.max(0, (d.colonna || 1)) },
      },
      severity: d.severita === 'avviso' ? 2 : 1,
      code: d.codice, source: 'dante', message: d.messaggio,
    }));
  }
  function pubblicaDiagnostiche(uri) {
    invia({
      jsonrpc: '2.0', method: 'textDocument/publishDiagnostics',
      params: { uri, diagnostics: diagnostiche(uri, documenti.get(uri) || '') },
    });
  }
  function parolaA(uri, posizione) {
    const testo = documenti.get(uri) || '';
    const riga = testo.split('\n')[posizione.line] || '';
    let inizio = posizione.character;
    let fine = posizione.character;
    const carattereNome = /[\p{L}\p{M}\p{N}_]/u;
    while (inizio > 0 && carattereNome.test(riga[inizio - 1])) inizio--;
    while (fine < riga.length && carattereNome.test(riga[fine])) fine++;
    // NFC come lexer/simboli/completion: hover su un nome NFD trova
    // il simbolo dichiarato (normalizzato NFC dal lexer)
    return riga.slice(inizio, fine).normalize('NFC');
  }

  function ricevi(messaggio) {
    if (!messaggio || typeof messaggio !== 'object' || Array.isArray(messaggio)) {
      invia({ jsonrpc: '2.0', id: null,
        error: { code: -32600, message: 'richiesta non valida: atteso un oggetto JSON-RPC' } });
      return;
    }
    const { id, method, params } = messaggio;
    let risposto = false;
    const rispondi = (result) => {
      if (id !== undefined && !risposto) {
        risposto = true;
        invia({ jsonrpc: '2.0', id, result });
      }
    };
    const rispondiErrore = (code, message) => {
      if (id !== undefined && !risposto) {
        risposto = true;
        invia({ jsonrpc: '2.0', id, error: { code, message } });
      }
    };
    if (typeof method !== 'string' || !method) {
      rispondiErrore(-32600, 'richiesta non valida: metodo mancante');
      return;
    }
    // validazione params per i metodi che li dereferenziano (audit D-15):
    // richiesta malformata = -32602, mai nessuna risposta / client appeso
    const metodiDocumento = ['textDocument/didOpen', 'textDocument/didChange',
      'textDocument/didClose', 'textDocument/hover',
      'textDocument/completion', 'textDocument/documentSymbol'];
    if (metodiDocumento.includes(method)) {
      const td = params && params.textDocument;
      const posizioneOk = method !== 'textDocument/hover' ||
        (params && params.position && Number.isInteger(params.position.line) &&
         Number.isInteger(params.position.character));
      const testoOk = method !== 'textDocument/didOpen' ||
        typeof (td && td.text) === 'string';
      if (!td || typeof td.uri !== 'string' || !posizioneOk || !testoOk) {
        rispondiErrore(-32602, `parametri non validi per ${method}`);
        return;
      }
    }
    try {
      gestisci(id, method, params, rispondi, rispondiErrore);
    } catch (e) {
      rispondiErrore(-32603, `errore interno dante-lsp: ${e && e.message ? e.message : e}`);
    }
  }
  function gestisci(id, method, params, rispondi, rispondiErrore) {
    switch (method) {
      case 'initialize':
        rispondi({
          capabilities: {
            textDocumentSync: 1, // Full
            hoverProvider: true,
            completionProvider: { triggerCharacters: ['.'] },
            documentSymbolProvider: true,
          },
          serverInfo: { name: 'dante-lsp', version: opzioni.versione || '1.2.0' },
        });
        break;
      case 'initialized': break;
      case 'shutdown':
        chiusuraRichiesta = true;
        rispondi(null);
        break;
      case 'exit':
        esci(chiusuraRichiesta ? 0 : 1);
        break;
      case 'textDocument/didOpen':
        documenti.set(params.textDocument.uri, params.textDocument.text);
        pubblicaDiagnostiche(params.textDocument.uri);
        break;
      case 'textDocument/didChange': {
        const cambiamenti = params.contentChanges || [];
        if (cambiamenti.length)
          documenti.set(params.textDocument.uri,
            cambiamenti[cambiamenti.length - 1].text);
        pubblicaDiagnostiche(params.textDocument.uri);
        break;
      }
      case 'textDocument/didClose':
        documenti.delete(params.textDocument.uri);
        invia({
          jsonrpc: '2.0', method: 'textDocument/publishDiagnostics',
          params: { uri: params.textDocument.uri, diagnostics: [] },
        });
        break;
      case 'textDocument/hover': {
        const parola = parolaA(params.textDocument.uri, params.position);
        let descrizione = DESCRIZIONI[parola] || null;
        if (!descrizione && parola) {
          try {
            const istruzioni = analizzaSintassi(documenti.get(params.textDocument.uri) || '');
            const simbolo = simboliDocumento(istruzioni).find((s) => s.name === parola);
            if (simbolo) descrizione = simbolo.detail;
          } catch { /* documento non valido: niente hover */ }
        }
        rispondi(descrizione
          ? { contents: { kind: 'markdown', value: '```dante\n' + descrizione + '\n```' } }
          : null);
        break;
      }
      case 'textDocument/completion': {
        const elementi = [
          ...PAROLE_COMPLETAMENTO.map((p) => ({ label: p, kind: 14 })), // Keyword
          ...Object.keys(DESCRIZIONI)
            .filter((p) => !PAROLE_COMPLETAMENTO.includes(p))
            .map((p) => ({ label: p, kind: 3, detail: DESCRIZIONI[p] })), // Function
        ];
        try {
          const istruzioni = analizzaSintassi(documenti.get(params.textDocument.uri) || '');
          for (const simbolo of simboliDocumento(istruzioni))
            if (!elementi.some((e) => e.label === simbolo.name))
              elementi.push({ label: simbolo.name, kind: 6, detail: simbolo.detail });
        } catch { /* documento non valido: solo parole chiave */ }
        rispondi(elementi);
        break;
      }
      case 'textDocument/documentSymbol': {
        let simboli = [];
        try {
          simboli = simboliDocumento(
            analizzaSintassi(documenti.get(params.textDocument.uri) || ''));
        } catch { simboli = []; }
        rispondi(simboli);
        break;
      }
      default:
        rispondiErrore(-32601, `metodo non supportato da dante-lsp: ${method}`);
        break;
    }
  }
  return { ricevi, documenti };
}

// trasporto stdio: framing Content-Length come da specifica LSP
function avviaLSP(opzioni = {}) {
  const server = creaServerLSP({
    versione: opzioni.versione,
    invia: (messaggio) => {
      const corpo = JSON.stringify(messaggio);
      process.stdout.write(
        `Content-Length: ${Buffer.byteLength(corpo, 'utf8')}\r\n\r\n${corpo}`);
    },
    esci: (codice) => process.exit(codice),
  });
  let buffer = Buffer.alloc(0);
  process.stdin.on('data', (pezzo) => {
    buffer = Buffer.concat([buffer, pezzo]);
    for (;;) {
      const fineIntestazione = buffer.indexOf('\r\n\r\n');
      if (fineIntestazione < 0) return;
      const intestazione = buffer.slice(0, fineIntestazione).toString('utf8');
      const m = /Content-Length:\s*(\d+)/i.exec(intestazione);
      if (!m) { buffer = buffer.slice(fineIntestazione + 4); continue; }
      const lunghezza = parseInt(m[1], 10);
      const inizio = fineIntestazione + 4;
      if (buffer.length < inizio + lunghezza) return;
      const corpo = buffer.slice(inizio, inizio + lunghezza).toString('utf8');
      buffer = buffer.slice(inizio + lunghezza);
      let messaggio;
      try { messaggio = JSON.parse(corpo); } catch {
        const risposta = JSON.stringify({ jsonrpc: '2.0', id: null,
          error: { code: -32700, message: 'errore di parsing JSON' } });
        process.stdout.write(
          `Content-Length: ${Buffer.byteLength(risposta, 'utf8')}\r\n\r\n${risposta}`);
        continue;
      }
      server.ricevi(messaggio);
    }
  });
  process.stdin.on('end', () => process.exit(0));
}

module.exports = { creaServerLSP, avviaLSP, simboliDocumento, percorsoDaUri, DESCRIZIONI };

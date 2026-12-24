'use strict';
// Progetti realistici (esempi/progetti/): ogni caso gira in una sandbox
// separata per interprete e nativo (compilato una volta per progetto),
// con gli stessi argomenti, ambiente e file di partenza. Stdout,
// stderr, codice di uscita e albero dei file finale devono coincidere
// tra i due motori E con il golden dichiarato nel caso: così un bug
// condiviso dai due motori non passa in silenzio. Senza compilatore C
// la parte nativa salta (SKIP dichiarato, interprete contro golden).
// Uso: node test/progetti.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { eseguiDante, generaC, ErroreDante, UscitaDante, scegliCompilatoreC } = require('../dante.js');

const RADICE = path.join(__dirname, '..');
const NOTE = 'prima riga\nseconda riga con caffè\n';
const ELENCO = 'pane latte uova';
const VENDITE = '[{"prodotto": "penna", "categoria": "cancelleria", "quantita": 3, "prezzo": 2.5}, {"prodotto": "quaderno", "categoria": "cancelleria", "quantita": 2, "prezzo": 2.5}, {"prodotto": "caffè", "categoria": "alimentari", "quantita": 1, "prezzo": 9}, {"prodotto": "pane", "categoria": "alimentari", "quantita": 4, "prezzo": 1.5}]';
const RIEPILOGO = '{"vendite":4,"categorie":{"cancelleria":{"pezzi":5,"ricavo":12.5},"alimentari":{"pezzi":5,"ricavo":15}},"totale":27.5}';
const SPESE = 'data,categoria,descrizione,importo\n2026-12-01,casa,"affitto, dicembre",650\n2026-12-03,cibo,spesa al mercato,42.5\n2026-12-05,casa,lampadina,4\n2026-12-07,casa,bolletta luce,87.5\n2026-12-09,cibo,caffè,3\n';
const ORIGINE = 'contenuto da copiare e spostare\nseconda riga\n';
const PRENOTAZIONI = 'sala-rossa;Ada;4;confermata\nsala-rossa;Beppe;2;in-attesa\nsala-blu;Carla;3;confermata\nsala-blu;Dario;1;annullata\nsala-rossa;Elena;2;confermata\n';
const USCITA_PRENOTAZIONI = 'prenotazioni: 5\nsala-blu: 3 posti occupati su 6 (3 liberi)\nsala-rossa: 6 posti occupati su 8 (2 liberi)\nannullata: 1\nconfermata: 3\nin-attesa: 1\nconfermati: Ada, Carla, Elena\n';
const USO_GESTORE = 'uso: gestore-file elenca <cartella> | crea-cartella <cartella> | copia <da> <a> | sposta <da> <a>';

// prepara: { percorsoRelativo: contenuto }; cartelle: [percorsi];
// atteso: stdout/stderr/codice golden; albero: file e cartelle finali
// (le cartelle hanno la chiave con "/" finale e contenuto vuoto).
const PROGETTI = {
  'report-cli': [
    {
      nome: 'report con titolo e uscita da ambiente',
      argomenti: ['dati/note.txt', 'dati/elenco.txt'],
      ambiente: { REPORT_TITOLO: 'Report settimanale', REPORT_USCITA: 'uscita.txt' },
      prepara: { 'dati/note.txt': NOTE, 'dati/elenco.txt': ELENCO },
      atteso: { stdout: 'report scritto in uscita.txt\n', stderr: '', codice: 0 },
      albero: {
        'dati/': '', 'dati/elenco.txt': ELENCO, 'dati/note.txt': NOTE,
        'uscita.txt': 'Report settimanale\ndati/note.txt: 2 righe, 6 parole, 34 caratteri\ndati/elenco.txt: 1 righe, 3 parole, 15 caratteri\ntotale: 3 righe, 9 parole, 49 caratteri\n',
      },
    },
    {
      nome: 'report con valori predefiniti senza ambiente',
      argomenti: ['dati/elenco.txt'],
      ambiente: { REPORT_TITOLO: null, REPORT_USCITA: null },
      prepara: { 'dati/elenco.txt': ELENCO },
      atteso: { stdout: 'report scritto in report.txt\n', stderr: '', codice: 0 },
      albero: {
        'dati/': '', 'dati/elenco.txt': ELENCO,
        'report.txt': 'Report\ndati/elenco.txt: 1 righe, 3 parole, 15 caratteri\ntotale: 1 righe, 3 parole, 15 caratteri\n',
      },
    },
    {
      nome: 'report senza argomenti: uso su stderr, codice 2',
      argomenti: [],
      atteso: { stdout: '', stderr: 'uso: report-cli <file> [file...]\n', codice: 2 },
      albero: {},
    },
    {
      nome: 'report con file mancante: errore, codice 1, nessun report',
      argomenti: ['dati/manca.txt'],
      atteso: { stdout: '', stderr: 'errore: non riesco a leggere il file "dati/manca.txt"\n', codice: 1 },
      albero: {},
    },
  ],
  'elaboratore-json': [
    {
      nome: 'json: aggregazione per categoria su stdout',
      argomenti: ['dati/vendite.json'],
      prepara: { 'dati/vendite.json': VENDITE },
      atteso: { stdout: RIEPILOGO + '\n', stderr: '', codice: 0 },
      albero: { 'dati/': '', 'dati/vendite.json': VENDITE },
    },
    {
      nome: 'json: riepilogo scritto su file',
      argomenti: ['dati/vendite.json', 'riepilogo.json'],
      prepara: { 'dati/vendite.json': VENDITE },
      atteso: { stdout: 'riepilogo scritto in riepilogo.json\n', stderr: '', codice: 0 },
      albero: { 'dati/': '', 'dati/vendite.json': VENDITE, 'riepilogo.json': RIEPILOGO + '\n' },
    },
    {
      nome: 'json non valido: errore con posizione, codice 1',
      argomenti: ['dati/rotto.json'],
      prepara: { 'dati/rotto.json': '{"vendite":' },
      atteso: { stdout: '', stderr: 'errore: JSON non valido a riga 1, colonna 12: mi aspettavo un valore JSON\n', codice: 1 },
      albero: { 'dati/': '', 'dati/rotto.json': '{"vendite":' },
    },
    {
      nome: 'json con forma sbagliata: errore sulla vendita, codice 1',
      argomenti: ['dati/forma.json'],
      prepara: { 'dati/forma.json': '[{"prodotto":"penna"}]' },
      atteso: { stdout: '', stderr: 'errore: vendita 0: servono prodotto e categoria (testo) e quantita e prezzo (numero)\n', codice: 1 },
      albero: { 'dati/': '', 'dati/forma.json': '[{"prodotto":"penna"}]' },
    },
    {
      nome: 'json senza argomenti: uso, codice 2',
      argomenti: [],
      atteso: { stdout: '', stderr: 'uso: elaboratore-json <vendite.json> [riepilogo.json]\n', codice: 2 },
      albero: {},
    },
  ],
  'strumento-csv': [
    {
      nome: 'csv: filtro categoria e soglia, totale su stderr',
      argomenti: ['dati/spese.csv', 'casa', '10'],
      prepara: { 'dati/spese.csv': SPESE },
      atteso: {
        stdout: 'data,categoria,descrizione,importo\n2026-12-01,casa,"affitto, dicembre",650\n2026-12-07,casa,bolletta luce,87.5\n',
        stderr: 'righe: 2, totale: 737.5\n', codice: 0,
      },
      albero: { 'dati/': '', 'dati/spese.csv': SPESE },
    },
    {
      nome: 'csv: nessuna riga sopra soglia, solo intestazioni',
      argomenti: ['dati/spese.csv', 'cibo', '100'],
      prepara: { 'dati/spese.csv': SPESE },
      atteso: {
        stdout: 'data,categoria,descrizione,importo\n',
        stderr: 'righe: 0, totale: 0\n', codice: 0,
      },
      albero: { 'dati/': '', 'dati/spese.csv': SPESE },
    },
    {
      nome: 'csv: importo non numerico nel file, codice 1',
      argomenti: ['dati/spese.csv', 'casa', '1'],
      prepara: { 'dati/spese.csv': 'data,categoria,descrizione,importo\n2026-12-01,casa,affitto,abc\n' },
      atteso: { stdout: '', stderr: 'errore: "abc" non è un numero valido\n', codice: 1 },
      albero: { 'dati/': '', 'dati/spese.csv': 'data,categoria,descrizione,importo\n2026-12-01,casa,affitto,abc\n' },
    },
    {
      nome: 'csv: soglia non numerica, codice 2',
      argomenti: ['dati/spese.csv', 'casa', 'abc'],
      prepara: { 'dati/spese.csv': SPESE },
      atteso: { stdout: '', stderr: 'errore: importo minimo non numerico: abc\n', codice: 2 },
      albero: { 'dati/': '', 'dati/spese.csv': SPESE },
    },
    {
      nome: 'csv senza argomenti: uso, codice 2',
      argomenti: [],
      atteso: { stdout: '', stderr: 'uso: strumento-csv <spese.csv> <categoria> <importo-minimo>\n', codice: 2 },
      albero: {},
    },
  ],
  'gestore-file': [
    {
      nome: 'gestore: elenca ordinato',
      argomenti: ['elenca', 'dati'],
      prepara: { 'dati/origine.txt': ORIGINE, 'dati/altro.txt': 'altro\n' },
      atteso: { stdout: 'altro.txt\norigine.txt\nfatto\n', stderr: '', codice: 0 },
      albero: { 'dati/': '', 'dati/altro.txt': 'altro\n', 'dati/origine.txt': ORIGINE },
    },
    {
      nome: 'gestore: copia crea il file di destinazione',
      argomenti: ['copia', 'dati/origine.txt', 'copia.txt'],
      prepara: { 'dati/origine.txt': ORIGINE },
      atteso: { stdout: 'copiato dati/origine.txt in copia.txt\nfatto\n', stderr: '', codice: 0 },
      albero: { 'copia.txt': ORIGINE, 'dati/': '', 'dati/origine.txt': ORIGINE },
    },
    {
      nome: 'gestore: sposta rimuove l\'originale dopo la copia',
      argomenti: ['sposta', 'copia.txt', 'archivio/copia.txt'],
      prepara: { 'copia.txt': ORIGINE },
      cartelle: ['archivio'],
      atteso: { stdout: 'spostato copia.txt in archivio/copia.txt\nfatto\n', stderr: '', codice: 0 },
      albero: { 'archivio/': '', 'archivio/copia.txt': ORIGINE },
    },
    {
      nome: 'gestore: crea-cartella',
      argomenti: ['crea-cartella', 'archivio'],
      atteso: { stdout: 'cartella pronta: archivio\nfatto\n', stderr: '', codice: 0 },
      albero: { 'archivio/': '' },
    },
    {
      nome: 'gestore: copia di file mancante, codice 1, nessuna destinazione',
      argomenti: ['copia', 'dati/manca.txt', 'copia.txt'],
      atteso: { stdout: '', stderr: 'errore: non riesco a leggere il file "dati/manca.txt"\n', codice: 1 },
      albero: {},
    },
    {
      nome: 'gestore: comando sconosciuto, uso e codice 2',
      argomenti: ['rinomina', 'a.txt', 'b.txt'],
      atteso: { stdout: '', stderr: 'errore: ' + USO_GESTORE + '\n', codice: 2 },
      albero: {},
    },
  ],
  'prenotazioni': [
    {
      nome: 'prenotazioni: raggruppamento, capienze e cerca trovata',
      argomenti: ['dati/prenotazioni.txt', 'Ada'],
      prepara: { 'dati/prenotazioni.txt': PRENOTAZIONI },
      atteso: { stdout: USCITA_PRENOTAZIONI + 'cerca Ada: sala-rossa confermata 4 posti\n', stderr: '', codice: 0 },
      albero: { 'dati/': '', 'dati/prenotazioni.txt': PRENOTAZIONI },
    },
    {
      nome: 'prenotazioni: cerca assente è un forse niente',
      argomenti: ['dati/prenotazioni.txt', 'Zoe'],
      prepara: { 'dati/prenotazioni.txt': PRENOTAZIONI },
      atteso: { stdout: USCITA_PRENOTAZIONI + 'cerca Zoe: nessuna prenotazione\n', stderr: '', codice: 0 },
      albero: { 'dati/': '', 'dati/prenotazioni.txt': PRENOTAZIONI },
    },
    {
      nome: 'prenotazioni: sala sconosciuta con numero di riga, codice 1',
      argomenti: ['dati/rotte.txt'],
      prepara: { 'dati/rotte.txt': 'sala-verde;Ada;2;confermata\n' },
      atteso: { stdout: '', stderr: 'errore: riga 1: sala sconosciuta sala-verde\n', codice: 1 },
      albero: { 'dati/': '', 'dati/rotte.txt': 'sala-verde;Ada;2;confermata\n' },
    },
    {
      nome: 'prenotazioni senza argomenti: uso, codice 2',
      argomenti: [],
      atteso: { stdout: '', stderr: 'uso: prenotazioni <prenotazioni.txt> [nome]\n', codice: 2 },
      albero: {},
    },
  ],
};

function preparaSandbox(caso) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-progetto-'));
  for (const cartella of caso.cartelle || [])
    fs.mkdirSync(path.join(dir, cartella), { recursive: true });
  for (const [rel, contenuto] of Object.entries(caso.prepara || {})) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), contenuto);
  }
  return dir;
}

function istantanea(dir) {
  const albero = {};
  const visita = (rel) => {
    for (const voce of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const percorso = rel ? rel + '/' + voce.name : voce.name;
      if (voce.isDirectory()) { albero[percorso + '/'] = ''; visita(percorso); }
      else albero[percorso] = fs.readFileSync(path.join(dir, percorso), 'utf8');
    }
  };
  visita('');
  return albero;
}

function ambienteInterprete(caso) {
  const ambiente = {};
  for (const [nome, valore] of Object.entries(caso.ambiente || {}))
    if (valore !== null) ambiente[nome] = valore;
  return ambiente;
}

function ambienteNativo(caso) {
  const ambiente = { ...process.env };
  for (const [nome, valore] of Object.entries(caso.ambiente || {})) {
    if (valore === null) delete ambiente[nome];
    else ambiente[nome] = valore;
  }
  return ambiente;
}

function eseguiInterprete(principale, sorgente, caso, sandbox) {
  let stdout = '', stderr = '';
  const cwdPrima = process.cwd();
  process.chdir(sandbox);
  try {
    eseguiDante(sorgente, {
      nomeFile: principale,
      scrivi: (t) => { stdout += t + '\n'; },
      scriviErrore: (t) => { stderr += t + '\n'; },
      argomenti: caso.argomenti,
      ambiente: ambienteInterprete(caso),
      chiedi: () => '',
    });
    return { stdout, stderr, codice: 0 };
  } catch (e) {
    if (e instanceof UscitaDante) return { stdout, stderr, codice: e.codiceUscita };
    if (e instanceof ErroreDante)
      return { stdout, stderr: stderr + 'Errore: ' + e.message + '\n', codice: 1 };
    throw e;
  } finally {
    process.chdir(cwdPrima);
  }
}

function eseguiProgetti() {
  const scelta = scegliCompilatoreC();
  const compilatore = scelta.compilatore;
  const haCC = !!compilatore &&
    (() => { const r = spawnSync(compilatore, ['--version'],
      { encoding: 'utf8', timeout: 10000 });
      return !r.error && r.status === 0; })();
  const totaleCasi = Object.values(PROGETTI).reduce((n, casi) => n + casi.length, 0);
  if (!haCC)
    console.log(`SKIP progetti nativi: compilatore C non disponibile (provati: ${scelta.tentati.join(', ')}; interprete verificato contro i golden)`);
  const falliti = [];
  // i dati di esempio nel repo devono restare quelli dei golden:
  // se cambiano, aggiorna costanti e attesi insieme, non in silenzio
  const datiAttesi = {
    'report-cli/dati/note.txt': NOTE,
    'report-cli/dati/elenco.txt': ELENCO,
    'elaboratore-json/dati/vendite.json': VENDITE,
    'strumento-csv/dati/spese.csv': SPESE,
    'gestore-file/dati/origine.txt': ORIGINE,
    'prenotazioni/dati/prenotazioni.txt': PRENOTAZIONI,
  };
  for (const [rel, contenuto] of Object.entries(datiAttesi)) {
    const reale = fs.readFileSync(
      path.join(RADICE, 'esempi', 'progetti', rel), 'utf8');
    if (reale !== contenuto)
      falliti.push(`dati di esempio cambiati: esempi/progetti/${rel} (aggiorna le costanti in test/progetti.js)`);
  }
  let passati = 0;
  const dirBuild = haCC ? fs.mkdtempSync(path.join(os.tmpdir(), 'dante-progetti-build-')) : null;
  const estExe = process.platform === 'win32' ? '.exe' : '';
  const normalizza = (s) => (s || '').replace(/\r\n/g, '\n');
  try {
    for (const [progetto, casi] of Object.entries(PROGETTI)) {
      const principale = path.join(RADICE, 'esempi', 'progetti', progetto, 'principale.dante');
      const sorgente = fs.readFileSync(principale, 'utf8');
      let eseguibile = null;
      if (haCC) {
        const base = path.join(dirBuild, progetto);
        fs.writeFileSync(base + '.c', generaC(sorgente, principale));
        // -O0: il confronto è semantico e la conformità copre già -O2;
        // con le stdlib JSON/CSV in linea -O2 costava ~19s di suite.
        const compilazione = spawnSync(compilatore,
          ['-std=c11', '-O0', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-Werror', '-o', base + estExe, base + '.c', '-lm'],
          { encoding: 'utf8', timeout: 120000 });
        if (compilazione.status !== 0) {
          falliti.push(`${progetto}: compilazione C fallita\n${compilazione.stderr}`);
          continue;
        }
        eseguibile = base + estExe;
      }
      for (const caso of casi) {
        const sandboxInterp = preparaSandbox(caso);
        let ottenutoInterp, alberoInterp;
        try {
          ottenutoInterp = eseguiInterprete(principale, sorgente, caso, sandboxInterp);
          alberoInterp = istantanea(sandboxInterp);
        } finally { fs.rmSync(sandboxInterp, { recursive: true, force: true }); }
        if (JSON.stringify(ottenutoInterp) !== JSON.stringify(caso.atteso) ||
            JSON.stringify(alberoInterp) !== JSON.stringify(caso.albero)) {
          falliti.push(`${progetto} / ${caso.nome}: interprete diverso dal golden\n  golden     ${JSON.stringify({ ...caso.atteso, albero: caso.albero })}\n  interprete ${JSON.stringify({ ...ottenutoInterp, albero: alberoInterp })}`);
          continue;
        }
        if (!haCC) { passati++; continue; }
        const sandboxNativo = preparaSandbox(caso);
        let ottenutoNativo, alberoNativo;
        try {
          const esecuzione = spawnSync(eseguibile, caso.argomenti, {
            cwd: sandboxNativo, encoding: 'utf8', timeout: 10000,
            env: ambienteNativo(caso),
          });
          ottenutoNativo = {
            stdout: normalizza(esecuzione.stdout),
            stderr: normalizza(esecuzione.stderr),
            codice: esecuzione.status,
          };
          alberoNativo = istantanea(sandboxNativo);
        } finally { fs.rmSync(sandboxNativo, { recursive: true, force: true }); }
        if (JSON.stringify(ottenutoNativo) === JSON.stringify(ottenutoInterp) &&
            JSON.stringify(alberoNativo) === JSON.stringify(alberoInterp)) passati++;
        else falliti.push(`${progetto} / ${caso.nome}:\n  interprete ${JSON.stringify({ ...ottenutoInterp, albero: alberoInterp })}\n  nativo     ${JSON.stringify({ ...ottenutoNativo, albero: alberoNativo })}`);
      }
    }
  } finally {
    if (dirBuild) fs.rmSync(dirBuild, { recursive: true, force: true });
  }
  return { passati, saltati: haCC ? 0 : totaleCasi, falliti, totale: totaleCasi };
}

if (require.main === module) {
  const r = eseguiProgetti();
  r.falliti.forEach((f) => console.error('FAIL progetti', f));
  console.log(`progetti: ${r.passati} PASS, ${r.falliti.length} FAIL, ${r.saltati} SKIP`);
  process.exit(r.falliti.length ? 1 : 0);
}
module.exports = { eseguiProgetti, PROGETTI };

'use strict';
// Test di memoria (0.5): i programmi di conformità compilati con
// ASan+UBSan+LSan+float-cast-overflow (quest'ultimo non è in
// -fsanitize=undefined di gcc e copre i cast double fuori range,
// audit B4; -DDANTE_VERIFICA_MEMORIA spegne il registro dei blocchi,
// così LeakSanitizer vede i leak veri del conteggio dei riferimenti) devono
// dare lo stesso risultato dell'interprete senza report dei sanitizer.
// In più: fallimento di allocazione simulato (DANTE_LIMITE_ALLOCAZIONI),
// allocazioni vive a fine programma (DANTE_STATISTICHE_MEMORIA) e il limite
// onesto dei cicli (il conteggio non li raccoglie: docs/MEMORIA.md).
// Se compilatore o sanitizer non sono disponibili, salta con messaggio.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { generaC, scegliCompilatoreC } = require('../dante.js');
const { PROGRAMMI, eseguiInterprete } = require('./conformita.js');
const EST_EXE = process.platform === 'win32' ? '.exe' : '';

// Regressioni audit 1.0.2: B1 (temporanei heap vivi attraverso una prova
// in errore, anche in ciclo di retry e con doppia prova/aliasing/lista
// viva) e B2 (rilascio di catene profonde: 200.000 nodi struttura/forse,
// enumerazione annidata e lista larga che fa crescere la worklist).
// Girano sotto sanitizer come gli altri e in più con
// DANTE_STATISTICHE_MEMORIA (allocazioni vive attese: 0), così il leak B1
// è verificato anche dove LSan non esiste (macOS).
const PROGRAMMA_PROVA_TEMPORANEI = [
  'funzione crea() -> testo { restituisci "temporaneo-lungo" }',
  'funzione dividi(a: numero, b: numero) -> esito[numero] {',
  '    se b == 0 { restituisci errore("zero") }',
  '    restituisci successo(a / b)',
  '}',
  'funzione calcola(b: numero) -> esito[testo] {',
  '    restituisci successo(crea() + testo(prova dividi(10, b)) + testo(prova dividi(20, b)))',
  '}',
  'funzione con_alias(b: numero) -> esito[testo] {',
  '    locale = crea()',
  '    restituisci successo(locale + testo(prova dividi(10, b)))',
  '}',
  'funzione con_lista(b: numero) -> esito[lista[testo]] {',
  '    restituisci successo(aggiungi(["primo"], testo(prova dividi(10, b))))',
  '}',
  'i = 0',
  'mentre i < 100 {',
  '    se i % 2 == 0 { scrivi calcola(0), con_alias(0), con_lista(0) }',
  '    altrimenti { scrivi calcola(2), con_alias(2), con_lista(2) }',
  '    i += 1',
  '}',
].join('\n');
const PROGRAMMA_CATENA_PROFONDA = [
  'struttura Nodo { valore: numero',
  '    prossimo: forse Nodo }',
  'n: forse Nodo = niente',
  'i = 0',
  'mentre i < 200000 {',
  '    n = Nodo(valore: i, prossimo: n)',
  '    i += 1',
  '}',
  'scrivi "costruita", i',
  'n = niente',
  'scrivi "rilasciata"',
].join('\n');
const PROGRAMMA_PROFONDA_LARGA = [
  'enumerazione Albero { Foglia',
  '    Nodo(Albero) }',
  'a = Albero.Foglia',
  'i = 0',
  'mentre i < 200000 {',
  '    a = Albero.Nodo(a)',
  '    i += 1',
  '}',
  'scrivi "enum costruita", i',
  'a = Albero.Foglia',
  'scrivi "enum rilasciata"',
  'l: lista[testo] = []',
  'i = 0',
  'mentre i < 50000 {',
  '    aggiungi(l, "elemento-" + testo(i))',
  '    i += 1',
  '}',
  'scrivi "lista costruita", lunghezza(l)',
  'l = []',
  'scrivi "lista rilasciata"',
].join('\n');
// B10: stdlib con file/chiedi/testo/collezioni/matematica sotto
// sanitizer, con allocazioni vive 0 e nello sweep di fallimento
// allocazione (prima lo sweep copriva solo il programma ricco)
const PROGRAMMA_STDLIB = [
  'importa "std/file.dante"',
  'importa "std/testo.dante"',
  'importa "std/collezioni.dante"',
  'importa "std/matematica.dante"',
  'scrivi scrivi_file("dante-memoria-std.txt", "caffè")',
  'letto = leggi_file("dante-memoria-std.txt")',
  'scegli letto {',
  '    caso successo(t) { scrivi t, maiuscolo(t), lunghezza(t) }',
  '    caso errore(m) { scrivi m }',
  '}',
  'nome = chiedi "Nome?"',
  'scrivi nome, lunghezza(nome)',
  'scrivi ordina_numeri([3, 1, 2]), potenza(minimo(-0, 0), -1)',
  'scrivi elenca_cartella("cartella-inesistente-memoria")',
  'scrivi rimuovi_file("dante-memoria-std.txt")',
].join('\n');
// B8: indice hash (crescita/rehash, rimuovi con ricostruzione, chiavi che
// collidono nei 10 bit bassi di FNV-1a 64 non seminato: il seme per
// dizionario deve renderle innocue) e buffer ausiliario di ordina, sotto
// sanitizer e con allocazioni vive 0
const CHIAVI_COLLISIONE_FNV = [
  'collisione-1445', 'collisione-1870', 'collisione-2149', 'collisione-2343',
  'collisione-2422', 'collisione-2978', 'collisione-4244', 'collisione-4442',
  'collisione-4723', 'collisione-5346', 'collisione-7700', 'collisione-9135',
  'collisione-9782', 'collisione-9904', 'collisione-10463', 'collisione-10702',
  'collisione-11639', 'collisione-11907', 'collisione-12164', 'collisione-12955',
  'collisione-13057', 'collisione-14225', 'collisione-14892', 'collisione-15091',
  'collisione-15468', 'collisione-16021', 'collisione-16876', 'collisione-18140',
  'collisione-19129', 'collisione-19536', 'collisione-19918', 'collisione-20086',
];
const PROGRAMMA_B8 = [
  'importa "std/collezioni.dante"',
  'd: dizionario[testo, numero] = {}',
  'i = 0',
  'mentre i < 20000 { d["chiave-" + testo(i)] = i',
  '    i += 1 }',
  `collisioni = [${CHIAVI_COLLISIONE_FNV.map((k) => JSON.stringify(k)).join(', ')}]`,
  'per k in collisioni { d[k] = -1 }',
  'somma = 0',
  'per k in chiavi(d) { somma += oppure(d[k], 0) }',
  'scrivi lunghezza(d), somma',
  'i = 0',
  'mentre i < 200 { rimuovi(d, "chiave-" + testo(i * 100))',
  '    i += 1 }',
  'per k in collisioni { rimuovi(d, k) }',
  'scrivi lunghezza(d), contiene(d, "chiave-0"), contiene(d, "chiave-1"), oppure(d["chiave-19999"], -1)',
  'd = {}',
  'scrivi lunghezza(d)',
  'l: lista[numero] = []',
  'i = 20000',
  'mentre i > 0 { aggiungi(l, i)',
  '    i -= 1 }',
  'ordinata = ordina_numeri(l)',
  'scrivi lunghezza(ordinata), ordinata[0], ordinata[19999], l[0]',
  'l = []',
  'ordinata = []',
  'scrivi lunghezza(l), lunghezza(ordinata)',
].join('\n');
// B8: poche allocazioni, cosi' lo sweep DANTE_LIMITE_ALLOCAZIONI 0..60
// colpisce anche nascita/rehash dell'indice e buffer di ordina
const PROGRAMMA_B8_ALLOCAZIONI = [
  'importa "std/collezioni.dante"',
  'd: dizionario[numero, numero] = {}',
  'i = 0',
  'mentre i < 100 { d[i] = i * 2',
  '    i += 1 }',
  'scrivi lunghezza(d), oppure(d[99], -1), rimuovi(d, 50), lunghezza(d)',
  'l: lista[numero] = []',
  'i = 100',
  'mentre i > 0 { aggiungi(l, i)',
  '    i -= 1 }',
  'scrivi ordina_numeri(l)[0], ordina_numeri(l)[99]',
].join('\n');
const PROGRAMMI_VIVE_ZERO = [
  ['dizionario hash e ordina grandi (B8)', PROGRAMMA_B8],
  ['prova con temporanei vivi (B1)', PROGRAMMA_PROVA_TEMPORANEI],
  ['catena profonda 200000 (B2)', PROGRAMMA_CATENA_PROFONDA],
  ['enum profonda e lista larga (B2)', PROGRAMMA_PROFONDA_LARGA],
  ['stdlib file/chiedi (B10)', PROGRAMMA_STDLIB, ['risposta']],
];

const PROGRAMMI_MEMORIA = [
  ...PROGRAMMI_VIVE_ZERO,
  ['aliasing struttura/lista/dizionario', [
    'struttura Scatola { contenuto: lista[testo] }',
    's = Scatola(contenuto: ["a"])',
    'alias = s',
    'aggiungi(alias.contenuto, "b")',
    'd = {"s": s}',
    'scrivi s, d["s"]',
    's = Scatola(contenuto: [])',
    'scrivi alias, s',
  ].join('\n')],
  ['lifetime: ritorni anticipati e prova', [
    'funzione dividi(a: numero, b: numero) -> esito[testo] {',
    '    se b == 0 { restituisci errore("zero") }',
    '    restituisci successo("risultato " + testo(a / b))',
    '}',
    'funzione calcola(b: numero) -> esito[testo] {',
    '    locale = ["uno", "due", "tre"]',
    '    x = prova dividi(10, b)',
    '    restituisci successo(x + " " + locale[1])',
    '}',
    'scrivi calcola(2), calcola(0)',
  ].join('\n')],
  ['cleanup: salta/fermati e sovrascritture', [
    'i = 0',
    'mentre i < 100 {',
    '    i += 1',
    '    se i == 50 { salta }',
    '    se i == 99 { fermati }',
    '    s = "giro " + testo(i)',
    '    l = [s, s + "!"]',
    '}',
    'scrivi i, s, l',
  ].join('\n')],
  ['cleanup: contenitori annidati sostituiti', [
    'd: dizionario[testo, lista[dizionario[testo, numero]]] = {}',
    'i = 0',
    'mentre i < 30 {',
    '    d["k" + testo(i)] = [{"v": i}]',
    '    i += 1',
    '}',
    'scrivi lunghezza(d), d["k29"]',
    'd = {}',
    'scrivi lunghezza(d)',
  ].join('\n')],
];

const PROGRAMMA_RICCO = [
  'struttura Persona { nome: testo',
  '    amici: lista[testo] }',
  'enumerazione Forma { Cerchio(numero)',
  '    Quadrato(numero) }',
  'funzione dividi(a: numero, b: numero) -> esito[numero] {',
  '    se b == 0 { restituisci errore("zero") }',
  '    restituisci successo(a / b)',
  '}',
  'p = Persona(nome: "Tushi", amici: ["Ada", "Leo"])',
  'd = {"persona": p.nome, "citta": "Roma"}',
  'f = Forma.Cerchio(3)',
  'scegli f { caso Forma.Cerchio(r) { scrivi p, d, r } altrimenti { scrivi "altro" } }',
  'scrivi dividi(10, 2), dividi(1, 0), chiavi(d)',
].join('\n');

function eseguiFile(file, argomenti, opzioni = {}) {
  return new Promise((risolvi) => {
    const processo = spawn(file, argomenti, { env: opzioni.env || process.env });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => processo.kill('SIGKILL'), 20000);
    processo.stdout.on('data', (d) => { stdout += d; });
    processo.stderr.on('data', (d) => { stderr += d; });
    processo.on('error', () => { clearTimeout(timer); risolvi({ stdout, stderr, codice: null }); });
    processo.on('close', (codice) => { clearTimeout(timer); risolvi({ stdout, stderr, codice }); });
    processo.stdin.end(opzioni.input || '');
  });
}
async function inParallelo(elementi, quanti, funzione) {
  const risultati = new Array(elementi.length);
  let prossimo = 0;
  async function lavoratore() {
    while (prossimo < elementi.length) {
      const i = prossimo++;
      risultati[i] = await funzione(elementi[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(quanti, elementi.length) }, lavoratore));
  return risultati;
}
function reportSanitizer(stderr) {
  return /AddressSanitizer|LeakSanitizer|runtime error:|sanitizer/i.test(stderr);
}

async function eseguiMemoria() {
  const scelta = scegliCompilatoreC();
  const compilatore = scelta.compilatore;
  const falliti = [];
  let passati = 0;
  let saltati = 0;
  const casi = [...PROGRAMMI, ...PROGRAMMI_MEMORIA];
  const provaCc = compilatore
    ? spawnSync(compilatore, ['--version'],
        { encoding: 'utf8', timeout: 10000 })
    : { error: new Error('nessun compilatore'), status: null };
  if (provaCc.error || provaCc.status !== 0) {
    // senza cc resta verificabile la centralizzazione nel C generato
    const cRicco = generaC(PROGRAMMA_RICCO);
    const conta = (testo, pezzo) => testo.split(pezzo).length - 1;
    const ok = conta(cRicco, 'malloc(') === 2 && conta(cRicco, 'realloc(') === 2 &&
      conta(cRicco, 'free(') === 3 && cRicco.includes('dante_alloc');
    console.log(`SKIP memoria nativa: compilatore C non disponibile (provati: ${scelta.tentati.join(', ')})`);
    return { passati: ok ? 1 : 0, saltati: casi.length + 3 + PROGRAMMI_VIVE_ZERO.length,
      falliti: ok ? [] : ['allocazioni non centralizzate nel runtime C generato'] };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-memoria-'));
  try {
    // centralizzazione allocazioni nel C generato
    const cRicco = generaC(PROGRAMMA_RICCO);
    const conta = (testo, pezzo) => testo.split(pezzo).length - 1;
    if (conta(cRicco, 'malloc(') === 2 && conta(cRicco, 'realloc(') === 2 &&
        conta(cRicco, 'free(') === 3 &&
        cRicco.includes('dante_alloc') && cRicco.includes('dante_rialloca') &&
        cRicco.includes('dante_libera') && cRicco.includes('dante_rilascia'))
      passati++;
    else falliti.push('allocazioni non centralizzate nel runtime C generato');

    // sonda sanitizer
    const sondaC = path.join(dir, 'sonda.c');
    fs.writeFileSync(sondaC, generaC('scrivi "sonda"'));
    const sonda = spawnSync(compilatore,
      ['-std=c11', '-O1', '-g', '-fsanitize=address,undefined,float-cast-overflow',
       '-fno-sanitize-recover=all', '-DDANTE_VERIFICA_MEMORIA',
       '-o', path.join(dir, 'sonda' + EST_EXE), sondaC, '-lm'],
      { encoding: 'utf8' });
    const sanitizerOk = sonda.status === 0 &&
      spawnSync(path.join(dir, 'sonda' + EST_EXE), [], { encoding: 'utf8' }).status === 0;
    if (!sanitizerOk) {
      console.log(process.platform === 'win32'
        ? 'SKIP sanitizer: ASan/UBSan/float-cast-overflow non disponibili su Windows/MinGW (conformità e memoria in build normale girano davvero)'
        : 'SKIP sanitizer: ASan/UBSan/float-cast-overflow non disponibili con questo compilatore');
      saltati += casi.length;
    } else {
      // esci() termina il processo senza svolgere gli scope (valori vivi
      // liberati dal registro/OS): sotto LSan sarebbe un "leak" intenzionale
      // e dichiarato, quindi quei casi saltano il sanitizer con SKIP contato
      // (la conformità normale li esegue in entrambi i motori)
      const casiSanitizer = casi.filter((c) => !(c[4] && c[4].esciSanitizer));
      saltati += casi.length - casiSanitizer.length;
      const risultati = await inParallelo(casiSanitizer, 4, async ([nome, codice, risposte = [], , opzioni = {}], indice) => {
        const base = path.join(dir, 'caso' + indice);
        fs.writeFileSync(base + '.c', generaC(codice));
        const compilazione = await eseguiFile(compilatore,
          ['-std=c11', '-O1', '-g', '-Wall', '-Wextra', '-Wno-infinite-recursion',
           '-fsanitize=address,undefined,float-cast-overflow', '-fno-sanitize-recover=all',
           '-DDANTE_VERIFICA_MEMORIA', '-o', base + EST_EXE, base + '.c', '-lm'], {});
        if (compilazione.codice !== 0)
          return `${nome}: compilazione sanitizer fallita\n${compilazione.stderr}`;
        const atteso = eseguiInterprete(codice, risposte, opzioni);
        const ambienteNativo = { ...process.env,
          ASAN_OPTIONS: process.platform === 'linux' ? 'detect_leaks=1' : 'detect_leaks=0' }; // LSan non esiste su macOS
        for (const [nomeVar, valore] of Object.entries(opzioni.ambiente || {})) {
          if (valore === null) delete ambienteNativo[nomeVar];
          else ambienteNativo[nomeVar] = valore;
        }
        const ottenuto = await eseguiFile(base + EST_EXE, opzioni.argomenti || [], {
          input: risposte.join('\n') + (risposte.length ? '\n' : ''),
          env: ambienteNativo,
        });
        if (reportSanitizer(ottenuto.stderr))
          return `${nome}: report sanitizer\n${ottenuto.stderr.slice(0, 2000)}`;
        if (JSON.stringify(atteso) !== JSON.stringify(ottenuto))
          return `${nome}:\n  interprete ${JSON.stringify(atteso)}\n  nativo     ${JSON.stringify(ottenuto)}`;
        return null;
      });
      for (const r of risultati) {
        if (r) falliti.push(r);
        else passati++;
      }
    }

    // programma ricco: allocazioni vive 0 a fine esecuzione (build normale)
    const riccoC = path.join(dir, 'ricco.c');
    fs.writeFileSync(riccoC, cRicco);
    const riccoExe = path.join(dir, 'ricco' + EST_EXE);
    const compRicco = spawnSync(compilatore,
      ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-Werror',
       '-o', riccoExe, riccoC, '-lm'], { encoding: 'utf8' });
    if (compRicco.status !== 0) {
      falliti.push('compilazione programma ricco fallita\n' + compRicco.stderr);
    } else {
      const esecuzione = spawnSync(riccoExe, [], {
        encoding: 'utf8',
        env: { ...process.env, DANTE_STATISTICHE_MEMORIA: '1' },
      });
      if (esecuzione.status === 0 && esecuzione.stderr.includes('allocazioni vive: 0'))
        passati++;
      else
        falliti.push(`allocazioni vive a fine programma: ${JSON.stringify(esecuzione.stderr)}`);
    }

    // regressioni B1/B2 in build normale: allocazioni vive 0 a fine
    // programma (il leak B1 e il crash B2 non devono tornare)
    for (const [nome, codice, risposte = []] of PROGRAMMI_VIVE_ZERO) {
      const base = path.join(dir, 'vive-' + nome.replace(/[^a-z0-9]+/gi, '-'));
      fs.writeFileSync(base + '.c', generaC(codice));
      const compilazione = spawnSync(compilatore,
        ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-Werror',
         '-o', base + EST_EXE, base + '.c', '-lm'], { encoding: 'utf8' });
      if (compilazione.status !== 0) {
        falliti.push(`${nome}: compilazione fallita\n${compilazione.stderr}`);
        continue;
      }
      const esecuzione = spawnSync(base + EST_EXE, [], {
        encoding: 'utf8', timeout: 20000,
        input: risposte.join('\n') + (risposte.length ? '\n' : ''),
        env: { ...process.env, DANTE_STATISTICHE_MEMORIA: '1' },
      });
      if (esecuzione.status === 0 &&
          (esecuzione.stderr || '').includes('allocazioni vive: 0'))
        passati++;
      else
        falliti.push(`${nome}: attese allocazioni vive 0, ottenuto codice ${esecuzione.status}, stderr ${JSON.stringify(esecuzione.stderr)}`);
    }

    // fallimento di allocazione a ogni punto: successo o "memoria esaurita",
    // mai crash né report sanitizer
    const exeAlloc = sanitizerOk ? path.join(dir, 'ricco-san' + EST_EXE) : riccoExe;
    if (sanitizerOk) {
      const comp = spawnSync(compilatore,
        ['-std=c11', '-O1', '-g', '-fsanitize=address,undefined,float-cast-overflow',
         '-fno-sanitize-recover=all', '-DDANTE_VERIFICA_MEMORIA',
         '-o', exeAlloc, riccoC, '-lm'], { encoding: 'utf8' });
      if (comp.status !== 0) falliti.push('compilazione sanitizer programma ricco fallita');
    }
    // sweep su programma ricco e su stdlib file/chiedi (B10): a ogni
    // limite successo o "memoria esaurita", mai crash né sanitizer
    const sweepAllocazioni = (exe, input) => {
      for (let limite = 0; limite <= 60; limite++) {
        const esecuzione = spawnSync(exe, [], {
          encoding: 'utf8', timeout: 10000, input,
          env: { ...process.env, DANTE_LIMITE_ALLOCAZIONI: String(limite) },
        });
        const pulito = !reportSanitizer(esecuzione.stderr || '');
        const atteso = esecuzione.status === 0 ||
          (esecuzione.status === 1 && (esecuzione.stderr || '').includes('Errore: memoria esaurita'));
        if (!pulito || !atteso) {
          falliti.push(`fallimento allocazione ${path.basename(exe)} al limite ${limite}: codice ${esecuzione.status}\n${(esecuzione.stderr || '').slice(0, 1000)}`);
          return false;
        }
      }
      return true;
    };
    if (sweepAllocazioni(exeAlloc, '')) passati++;
    const stdlibC = path.join(dir, 'stdlib.c');
    fs.writeFileSync(stdlibC, generaC(PROGRAMMA_STDLIB));
    const exeAllocStdlib = path.join(dir, 'stdlib-alloc' + EST_EXE);
    const compStdlib = spawnSync(compilatore, sanitizerOk
      ? ['-std=c11', '-O1', '-g', '-fsanitize=address,undefined,float-cast-overflow',
         '-fno-sanitize-recover=all', '-DDANTE_VERIFICA_MEMORIA',
         '-o', exeAllocStdlib, stdlibC, '-lm']
      : ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wno-infinite-recursion',
         '-Werror', '-o', exeAllocStdlib, stdlibC, '-lm'],
      { encoding: 'utf8' });
    if (compStdlib.status !== 0)
      falliti.push('compilazione programma stdlib fallita\n' + compStdlib.stderr);
    else if (sweepAllocazioni(exeAllocStdlib, 'risposta\n')) passati++;
    // B8: fallimento allocazione su indice hash e buffer di ordina
    const b8C = path.join(dir, 'b8-alloc.c');
    fs.writeFileSync(b8C, generaC(PROGRAMMA_B8_ALLOCAZIONI));
    const exeAllocB8 = path.join(dir, 'b8-alloc');
    const compB8 = spawnSync(compilatore, sanitizerOk
      ? ['-std=c11', '-O1', '-g', '-fsanitize=address,undefined,float-cast-overflow',
         '-fno-sanitize-recover=all', '-DDANTE_VERIFICA_MEMORIA',
         '-o', exeAllocB8, b8C, '-lm']
      : ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wno-infinite-recursion',
         '-Werror', '-o', exeAllocB8, b8C, '-lm'],
      { encoding: 'utf8' });
    if (compB8.status !== 0)
      falliti.push('compilazione programma B8 allocazioni fallita\n' + compB8.stderr);
    else if (sweepAllocazioni(exeAllocB8, '')) passati++;

    // limite onesto: un ciclo di riferimenti non viene raccolto dal
    // conteggio (allocazioni vive > 0), ma stampa e uscita restano pulite
    const cicloC = path.join(dir, 'ciclo.c');
    fs.writeFileSync(cicloC, generaC([
      'struttura Nodo { nome: testo',
      '    figli: lista[Nodo] }',
      'n = Nodo(nome: "radice", figli: [])',
      'aggiungi(n.figli, n)',
      'scrivi n',
    ].join('\n')));
    const cicloExe = path.join(dir, 'ciclo' + EST_EXE);
    const compCiclo = spawnSync(compilatore,
      ['-std=c11', '-O2', '-o', cicloExe, cicloC, '-lm'], { encoding: 'utf8' });
    if (compCiclo.status !== 0) {
      falliti.push('compilazione programma con ciclo fallita');
    } else {
      const esecuzione = spawnSync(cicloExe, [], {
        encoding: 'utf8',
        env: { ...process.env, DANTE_STATISTICHE_MEMORIA: '1' },
      });
      const vive = /allocazioni vive: (\d+)/.exec(esecuzione.stderr || '');
      if (esecuzione.status === 0 && esecuzione.stdout.includes('...') &&
          vive && Number(vive[1]) > 0)
        passati++;
      else
        falliti.push(`ciclo di riferimenti: atteso limite documentato (vive > 0), ottenuto ${JSON.stringify(esecuzione)}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.join(process.cwd(), 'dante-memoria-std.txt'),
      { force: true });
    fs.rmSync(path.join(process.cwd(), 'dante-conformita-elenca'),
      { recursive: true, force: true });
    fs.rmSync(path.join(process.cwd(), 'dante-conformita-cartella'),
      { recursive: true, force: true });
  }
  return { passati, saltati, falliti };
}

if (require.main === module) {
  eseguiMemoria().then((r) => {
    r.falliti.forEach((f) => console.error('FAIL memoria', f));
    console.log(`memoria: ${r.passati} PASS, ${r.falliti.length} FAIL, ${r.saltati} SKIP`);
    process.exit(r.falliti.length ? 1 : 0);
  }).catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { eseguiMemoria, PROGRAMMI_MEMORIA };

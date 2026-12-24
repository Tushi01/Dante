'use strict';
// Test di memoria (0.5): i programmi di conformità compilati con
// ASan+UBSan+LSan (-DDANTE_VERIFICA_MEMORIA spegne il registro dei blocchi,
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
const { generaC } = require('../dante.js');
const { PROGRAMMI, eseguiInterprete } = require('./conformita.js');

const PROGRAMMI_MEMORIA = [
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
  const compilatore = process.env.DANTE_CC || process.env.CC || 'cc';
  const falliti = [];
  let passati = 0;
  let saltati = 0;
  const casi = [...PROGRAMMI, ...PROGRAMMI_MEMORIA];
  const provaCc = spawnSync(compilatore, ['--version'], { encoding: 'utf8' });
  if (provaCc.error) {
    // senza cc resta verificabile la centralizzazione nel C generato
    const cRicco = generaC(PROGRAMMA_RICCO);
    const conta = (testo, pezzo) => testo.split(pezzo).length - 1;
    const ok = conta(cRicco, 'malloc(') === 2 && conta(cRicco, 'realloc(') === 2 &&
      conta(cRicco, 'free(') === 3 && cRicco.includes('dante_alloc');
    console.log(`SKIP memoria nativa: compilatore C "${compilatore}" non disponibile`);
    return { passati: ok ? 1 : 0, saltati: casi.length + 3,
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
      ['-std=c11', '-O1', '-g', '-fsanitize=address,undefined',
       '-fno-sanitize-recover=all', '-DDANTE_VERIFICA_MEMORIA',
       '-o', path.join(dir, 'sonda'), sondaC, '-lm'],
      { encoding: 'utf8' });
    const sanitizerOk = sonda.status === 0 &&
      spawnSync(path.join(dir, 'sonda'), [], { encoding: 'utf8' }).status === 0;
    if (!sanitizerOk) {
      console.log('SKIP sanitizer: ASan/UBSan non disponibili con questo compilatore');
      saltati += casi.length;
    } else {
      const risultati = await inParallelo(casi, 4, async ([nome, codice, risposte = []], indice) => {
        const base = path.join(dir, 'caso' + indice);
        fs.writeFileSync(base + '.c', generaC(codice));
        const compilazione = await eseguiFile(compilatore,
          ['-std=c11', '-O1', '-g', '-Wall', '-Wextra', '-Wno-infinite-recursion',
           '-fsanitize=address,undefined', '-fno-sanitize-recover=all',
           '-DDANTE_VERIFICA_MEMORIA', '-o', base, base + '.c', '-lm'], {});
        if (compilazione.codice !== 0)
          return `${nome}: compilazione sanitizer fallita\n${compilazione.stderr}`;
        const atteso = eseguiInterprete(codice, risposte);
        const ottenuto = await eseguiFile(base, [], {
          input: risposte.join('\n') + (risposte.length ? '\n' : ''),
          env: { ...process.env, ASAN_OPTIONS: process.platform === 'linux' ? 'detect_leaks=1' : 'detect_leaks=0' }, // LSan non esiste su macOS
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
    const riccoExe = path.join(dir, 'ricco');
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

    // fallimento di allocazione a ogni punto: successo o "memoria esaurita",
    // mai crash né report sanitizer
    const exeAlloc = sanitizerOk ? path.join(dir, 'ricco-san') : riccoExe;
    if (sanitizerOk) {
      const comp = spawnSync(compilatore,
        ['-std=c11', '-O1', '-g', '-fsanitize=address,undefined',
         '-fno-sanitize-recover=all', '-DDANTE_VERIFICA_MEMORIA',
         '-o', exeAlloc, riccoC, '-lm'], { encoding: 'utf8' });
      if (comp.status !== 0) falliti.push('compilazione sanitizer programma ricco fallita');
    }
    let allocOk = true;
    for (let limite = 0; limite <= 60 && allocOk; limite++) {
      const esecuzione = spawnSync(exeAlloc, [], {
        encoding: 'utf8', timeout: 10000,
        env: { ...process.env, DANTE_LIMITE_ALLOCAZIONI: String(limite) },
      });
      const pulito = !reportSanitizer(esecuzione.stderr || '');
      const atteso = esecuzione.status === 0 ||
        (esecuzione.status === 1 && (esecuzione.stderr || '').includes('Errore: memoria esaurita'));
      if (!pulito || !atteso) {
        allocOk = false;
        falliti.push(`fallimento allocazione al limite ${limite}: codice ${esecuzione.status}\n${(esecuzione.stderr || '').slice(0, 1000)}`);
      }
    }
    if (allocOk) passati++;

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
    const cicloExe = path.join(dir, 'ciclo');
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

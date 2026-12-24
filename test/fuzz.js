'use strict';
// Fuzz economico e deterministico (seed fisso, niente casualità vera):
// 1) differenziale: programmi Dante validi generati da template con
//    valori casuali (numeri, testi, liste, dizionari, forse, esito,
//    enumerazioni/strutture, controllo, ricorsione, errori runtime)
//    girano in interprete e nativo; stdout, stderr e codice di uscita
//    devono coincidere. Default 200 casi (compilazione nativa -O0:
//    qualche minuto); in suite ne girano 12, uno per template.
// 2) parser/tipi: mutazioni a byte degli esempi (cancella, inserisci,
//    sostituisci, tronca, duplica) passate a controllaTipi senza
//    eseguire niente: esito ammesso solo successo o ErroreDante, mai
//    un crash JS con stack. Default 500 casi, anche in suite (~1s).
// Una divergenza o un crash salva la riproduzione in
// fuzz-divergenza-<seed>-<caso>.dante / fuzz-parser-<seed>-<caso>.dante
// nella cartella corrente e fa fallire lo script.
// Uso: node test/fuzz.js [--casi N] [--parser N] [--seed S]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  eseguiDante, generaC, controllaTipi, ErroreDante, UscitaDante,
  scegliCompilatoreC,
} = require('../dante.js');

const RADICE = path.join(__dirname, '..');
const SEED_PREDEFINITO = 20261224;

// mulberry32: PRNG piccolo e stabile tra versioni di Node.
function creaCasuale(seed) {
  let stato = seed >>> 0;
  return () => {
    stato = (stato + 0x6D2B79F5) >>> 0;
    let t = stato;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function aiuti(casuale) {
  const intero = (min, max) => min + Math.floor(casuale() * (max - min + 1));
  const scelta = (lista) => lista[Math.floor(casuale() * lista.length)];
  // letterali Dante validi: interi e mezzi/quarti esatti in binario
  const numero = () => scelta([
    () => String(intero(-50, 50)),
    () => String(intero(-20, 20)) + '.5',
    () => String(intero(0, 9)) + '.25',
    () => String(intero(100, 9999)),
  ])();
  const divisore = () => String(scelta([1, 2, 3, 4, 5, 7, 8, 10, -2, -3]));
  const parola = () => scelta(
    ['pane', 'caffè', 'città', 'Ada', 'Dante', 'sole', 'luna', 'x', 'àè', '😀', 'a b', '']);
  const testo = () => JSON.stringify(parola());
  const listaNumeri = () => '[' +
    Array.from({ length: intero(1, 6) }, () => numero()).join(', ') + ']';
  const listaTesti = () => '[' +
    Array.from({ length: intero(1, 5) }, () => testo()).join(', ') + ']';
  return { intero, scelta, numero, divisore, parola, testo, listaNumeri, listaTesti };
}

// Ogni template genera un programma valido per costruzione; i valori
// cambiano col seed. Niente casuale(), ora(), file o ambiente: il
// confronto interprete/nativo deve essere deterministico.
const TEMPLATE = [
  (h) => [
    `a = ${h.numero()}`,
    `b = ${h.numero()}`,
    `scrivi a + b * 3, (a - b) / ${h.divisore()}, a % ${h.divisore()}`,
    `scrivi a > b, a == b, a <= b, -a, arrotonda(a + 0.5), arrotonda(b - 0.5)`,
    `scrivi numero(testo(a)), testo(b) + "!"`,
  ].join('\n'),
  (h) => [
    `s = ${h.testo()}`,
    `t = ${h.testo()}`,
    'scrivi s + "-" + t, lunghezza(s), lunghezza(t), s == t, s < t',
    'se lunghezza(s) > 0 { scrivi s[0], s[lunghezza(s) - 1] }',
    'vocali = 0',
    'per c in s + t { se c == "a" o c == "e" o c == "è" { vocali += 1 } }',
    'scrivi "vocali", vocali',
  ].join('\n'),
  (h) => [
    `numeri = ${h.listaNumeri()}`,
    `aggiungi(numeri, ${h.numero()})`,
    'alias = numeri',
    `aggiungi(alias, ${h.numero()})`,
    'somma = 0',
    'massimo = numeri[0]',
    'per n in numeri { somma += n; se n > massimo { massimo = n } }',
    'scrivi numeri, lunghezza(numeri), somma, massimo',
  ].join('\n'),
  (h) => [
    `parole = ${h.listaTesti()}`,
    'conteggi: dizionario[testo, numero] = {}',
    'per p in parole { conteggi[p] = oppure(conteggi[p], 0) + 1 }',
    'scrivi conteggi, lunghezza(conteggi), chiavi(conteggi)',
    `scrivi contiene(conteggi, ${h.testo()}), rimuovi(conteggi, ${h.testo()}), conteggi`,
  ].join('\n'),
  (h) => [
    `d = {${h.intero(1, 9)}: ${h.testo()}, ${h.intero(10, 19)}: ${h.testo()}}`,
    `d[${h.intero(20, 29)}] = ${h.testo()}`,
    'scrivi d, lunghezza(d)',
    `scrivi d[${h.intero(1, 29)}], oppure(d[${h.intero(30, 39)}], "assente")`,
    `scegli d[${h.intero(1, 29)}] { caso niente { scrivi "vuoto" } caso v { scrivi "pieno", v } }`,
  ].join('\n'),
  (h) => [
    'funzione cerca(l: lista[numero], cercato: numero) -> forse numero {',
    '    per n in l { se n == cercato { restituisci n } }',
    '    restituisci niente',
    '}',
    `numeri = ${h.listaNumeri()}`,
    `trovato = cerca(numeri, ${h.numero()})`,
    'scrivi trovato, oppure(trovato, -1)',
    'se trovato != niente { scrivi "trovato", trovato + 1 } altrimenti { scrivi "non trovato" }',
    `misti = [${h.numero()}, niente, ${h.numero()}]`,
    'per v in misti { scrivi oppure(v, 0) }',
    'scrivi misti',
  ].join('\n'),
  (h) => [
    'funzione dividi(a: numero, b: numero) -> esito[numero] {',
    '    se b == 0 { restituisci errore("divisione per zero") }',
    '    restituisci successo(a / b)',
    '}',
    'funzione doppio_diviso(a: numero, b: numero) -> esito[numero] {',
    '    q = prova dividi(a, b)',
    '    restituisci successo(q * 2)',
    '}',
    `scrivi dividi(${h.numero()}, ${h.scelta([h.divisore(), '0'])})`,
    `scegli doppio_diviso(${h.numero()}, ${h.scelta([h.divisore(), '0'])}) {`,
    '    caso successo(v) { scrivi "ok", v }',
    '    caso errore(m) { scrivi "errore", m }',
    '}',
  ].join('\n'),
  (h) => [
    'enumerazione Forma { Cerchio(numero)',
    '    Quadrato(numero)',
    '    Rettangolo(numero, numero) }',
    'struttura Punto { x: numero',
    '    y: numero }',
    'funzione misura(f: Forma) -> numero {',
    '    scegli f {',
    '        caso Forma.Cerchio(r) { restituisci r * r * 3 }',
    '        caso Forma.Quadrato(l) { restituisci l * l }',
    '        caso Forma.Rettangolo(base, altezza) { restituisci base * altezza }',
    '    }',
    '}',
    `forme = [Forma.Cerchio(${h.numero()}), Forma.Quadrato(${h.numero()}), Forma.Rettangolo(${h.numero()}, ${h.numero()})]`,
    'per f in forme { scrivi f, misura(f) }',
    `p = Punto(x: ${h.numero()}, y: ${h.numero()})`,
    'p.x += 1',
    'scrivi p, p.x + p.y, p == Punto(x: p.x, y: p.y)',
  ].join('\n'),
  (h) => [
    `limite = ${h.intero(3, 12)}`,
    'i = 0',
    'somma = 0',
    'mentre i < limite {',
    '    i += 1',
    `    se i == ${h.intero(2, 5)} { salta }`,
    `    se i == ${h.intero(8, 14)} { fermati }`,
    '    somma += i',
    '}',
    'scrivi "somma", somma, "i", i',
    `ripeti ${h.intero(0, 4)} volte { scrivi "giro" }`,
    'se falso e 1 / 0 == 0 { scrivi "mai" } altrimenti { scrivi "cortocircuito" }',
    'se vero o 1 / 0 == 0 { scrivi "anche" }',
  ].join('\n'),
  (h) => [
    'funzione fib(n: numero) -> numero {',
    '    se n < 2 { restituisci n }',
    '    restituisci fib(n - 1) + fib(n - 2)',
    '}',
    'funzione pari(n: numero) -> booleano { se n == 0 { restituisci vero } restituisci dispari(n - 1) }',
    'funzione dispari(n: numero) -> booleano { se n == 0 { restituisci falso } restituisci pari(n - 1) }',
    `scrivi fib(${h.intero(0, 12)}), pari(${h.intero(0, 20)}), dispari(${h.intero(0, 20)})`,
  ].join('\n'),
  (h) => [
    `scrivi ${h.listaNumeri()}, ${h.listaTesti()}`,
    `scrivi {"a": ${h.numero()}, "b": ${h.numero()}}, ${h.scelta(['vero', 'falso'])}, niente`,
    `scrivi successo(${h.numero()}), errore(${h.testo()})`,
    `scrivi numero(${JSON.stringify(String(h.intero(-99, 99)))}), testo(${h.numero()}), testo(vero)`,
    `x: forse testo = ${h.scelta([h.testo(), 'niente'])}`,
    'scrivi x, oppure(x, "riserva")',
  ].join('\n'),
  (h) => [
    `scrivi "prima", ${h.numero()}`,
    h.scelta([
      'x = 1 / 0',
      'x = 5 % 0',
      `l = ${h.listaNumeri()}\nscrivi l[lunghezza(l) + ${h.intero(1, 5)}]`,
      `scrivi numero(${JSON.stringify(h.parola() + 'xyz')})`,
    ]),
    'scrivi "dopo"',
  ].join('\n'),
];

function generaProgramma(seed, indice) {
  const casuale = creaCasuale(seed + indice * 7919);
  const template = indice % TEMPLATE.length;
  const corpo = TEMPLATE[template](aiuti(casuale));
  return `# fuzz differenziale seed=${seed} caso=${indice} template=${template}\n` + corpo + '\n';
}

function eseguiInterprete(codice) {
  let stdout = '', stderr = '';
  try {
    eseguiDante(codice, {
      scrivi: (t) => { stdout += t + '\n'; },
      scriviErrore: (t) => { stderr += t + '\n'; },
      chiedi: () => '',
    });
    return { stdout, stderr, codice: 0 };
  } catch (e) {
    if (e instanceof UscitaDante) return { stdout, stderr, codice: e.codiceUscita };
    if (e instanceof ErroreDante)
      return { stdout, stderr: stderr + 'Errore: ' + e.message + '\n', codice: 1 };
    throw e;
  }
}

function salvaRiproduzione(nome, codice) {
  const percorso = path.join(process.cwd(), nome);
  fs.writeFileSync(percorso, codice);
  return percorso;
}

function fuzzDifferenziale(seed, casi, falliti) {
  const scelta = scegliCompilatoreC();
  const compilatore = scelta.compilatore;
  const haCC = !!compilatore &&
    (() => { const r = spawnSync(compilatore, ['--version'],
      { encoding: 'utf8', timeout: 10000 });
      return !r.error && r.status === 0; })();
  if (!haCC) {
    console.log(`SKIP fuzz differenziale: compilatore C non disponibile (provati: ${scelta.tentati.join(', ')})`);
    return { passati: 0, saltati: casi, totale: casi };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-fuzz-'));
  const estExe = process.platform === 'win32' ? '.exe' : '';
  const normalizza = (s) => (s || '').replace(/\r\n/g, '\n');
  let passati = 0;
  try {
    for (let i = 0; i < casi && falliti.length < 5; i++) {
      const codice = generaProgramma(seed, i);
      let atteso;
      try {
        atteso = eseguiInterprete(codice);
      } catch (e) {
        const percorso = salvaRiproduzione(`fuzz-divergenza-${seed}-${i}.dante`, codice);
        falliti.push(`caso ${i}: crash interprete (${e.message}); riproduzione: ${percorso}`);
        continue;
      }
      const base = path.join(dir, 'caso' + i);
      let c;
      try {
        c = generaC(codice);
      } catch (e) {
        const percorso = salvaRiproduzione(`fuzz-divergenza-${seed}-${i}.dante`, codice);
        falliti.push(`caso ${i}: generaC ha lanciato (${e.message}); riproduzione: ${percorso}`);
        continue;
      }
      fs.writeFileSync(base + '.c', c);
      const compilazione = spawnSync(compilatore,
        ['-std=c11', '-O0', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-Werror', '-o', base + estExe, base + '.c', '-lm'],
        { encoding: 'utf8', timeout: 30000 });
      if (compilazione.status !== 0) {
        const percorso = salvaRiproduzione(`fuzz-divergenza-${seed}-${i}.dante`, codice);
        falliti.push(`caso ${i}: compilazione C fallita; riproduzione: ${percorso}\n${compilazione.stderr}`);
        continue;
      }
      const esecuzione = spawnSync(base + estExe, [], {
        encoding: 'utf8', timeout: 5000, input: '',
      });
      const ottenuto = {
        stdout: normalizza(esecuzione.stdout),
        stderr: normalizza(esecuzione.stderr),
        codice: esecuzione.status,
      };
      if (JSON.stringify(atteso) === JSON.stringify(ottenuto)) passati++;
      else {
        const percorso = salvaRiproduzione(`fuzz-divergenza-${seed}-${i}.dante`, codice);
        falliti.push(`caso ${i}: divergenza; riproduzione: ${percorso}\n  interprete ${JSON.stringify(atteso)}\n  nativo     ${JSON.stringify(ottenuto)}`);
      }
      fs.rmSync(base + '.c', { force: true });
      fs.rmSync(base + estExe, { force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { passati, saltati: 0, totale: casi };
}

function esempiDante(dir) {
  const trovati = [];
  for (const voce of fs.readdirSync(dir, { withFileTypes: true })) {
    const percorso = path.join(dir, voce.name);
    if (voce.isDirectory()) trovati.push(...esempiDante(percorso));
    else if (voce.name.endsWith('.dante')) trovati.push(percorso);
  }
  return trovati.sort();
}

function fuzzParser(seed, casi, falliti) {
  const corpus = esempiDante(path.join(RADICE, 'esempi'))
    .map((percorso) => ({ percorso, byte: fs.readFileSync(percorso) }));
  const casuale = creaCasuale(seed ^ 0x9E3779B9);
  const alfabeto = '{}()[]"+-*/%=<>! abcdef\n\t#;.,:';
  let successi = 0, errori = 0;
  for (let i = 0; i < casi && falliti.length < 5; i++) {
    const sorgente = corpus[Math.floor(casuale() * corpus.length)];
    let byte = Buffer.from(sorgente.byte);
    const mutazioni = 1 + Math.floor(casuale() * 4);
    for (let k = 0; k < mutazioni; k++) {
      const posizione = Math.floor(casuale() * Math.max(1, byte.length));
      const tipo = Math.floor(casuale() * 5);
      if (tipo === 0 && byte.length > 1)
        byte = Buffer.concat([byte.subarray(0, posizione), byte.subarray(posizione + 1)]);
      else if (tipo === 1)
        byte = Buffer.concat([byte.subarray(0, posizione),
          Buffer.from(alfabeto[Math.floor(casuale() * alfabeto.length)]),
          byte.subarray(posizione)]);
      else if (tipo === 2 && byte.length)
        byte[posizione] = alfabeto.charCodeAt(Math.floor(casuale() * alfabeto.length));
      else if (tipo === 3)
        byte = byte.subarray(0, posizione);
      else if (byte.length > 2) {
        const inizio = Math.floor(casuale() * byte.length);
        const fine = Math.min(byte.length, inizio + 1 + Math.floor(casuale() * 20));
        byte = Buffer.concat([byte.subarray(0, posizione),
          byte.subarray(inizio, fine), byte.subarray(posizione)]);
      }
    }
    // decodifica lossy come da file: byte non UTF-8 diventano U+FFFD;
    // si controllano sintassi e tipi senza eseguire il programma
    const codice = byte.toString('utf8');
    try {
      controllaTipi(codice, sorgente.percorso);
      successi++;
    } catch (e) {
      if (e instanceof ErroreDante) errori++;
      else {
        const percorso = salvaRiproduzione(`fuzz-parser-${seed}-${i}.dante`, codice);
        falliti.push(`parser caso ${i} (da ${path.relative(RADICE, sorgente.percorso)}): crash non-ErroreDante (${e.message}); riproduzione: ${percorso}`);
      }
    }
  }
  return { casi, successi, errori, crash: falliti.length };
}

function eseguiFuzz(opzioni = {}) {
  const seed = opzioni.seed ?? SEED_PREDEFINITO;
  const casiDifferenziali = opzioni.casiDifferenziali ?? 200;
  const casiParser = opzioni.casiParser ?? 500;
  const falliti = [];
  const differenziale = fuzzDifferenziale(seed, casiDifferenziali, falliti);
  const parser = fuzzParser(seed, casiParser, falliti);
  // conteggio suite: un PASS per caso differenziale + uno per l'intero
  // fuzz parser (500 mutazioni non devono gonfiare il totale)
  const passati = differenziale.passati + (parser.crash === 0 ? 1 : 0);
  return {
    passati, saltati: differenziale.saltati, falliti,
    differenziale, parser, seed,
  };
}

if (require.main === module) {
  const opzioni = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const valore = Number(argv[i + 1]);
    if (!['--casi', '--parser', '--seed'].includes(flag) ||
        !Number.isInteger(valore) || valore < 0) {
      console.error('Uso: node test/fuzz.js [--casi N] [--parser N] [--seed S]');
      process.exit(2);
    }
    if (flag === '--casi') opzioni.casiDifferenziali = valore;
    if (flag === '--parser') opzioni.casiParser = valore;
    if (flag === '--seed') opzioni.seed = valore;
    i++;
  }
  const inizio = Date.now();
  const r = eseguiFuzz(opzioni);
  r.falliti.forEach((f) => console.error('FAIL fuzz', f));
  console.log(`fuzz differenziale: ${r.differenziale.passati}/${r.differenziale.totale} PASS, ${r.differenziale.saltati} SKIP (seed ${r.seed})`);
  console.log(`fuzz parser: ${r.parser.casi} casi, ${r.parser.successi} successi, ${r.parser.errori} ErroreDante, ${r.parser.crash} crash`);
  console.log(`fuzz: ${r.passati} PASS, ${r.falliti.length} FAIL, ${r.saltati} SKIP (${((Date.now() - inizio) / 1000).toFixed(1)}s)`);
  process.exit(r.falliti.length ? 1 : 0);
}
module.exports = { eseguiFuzz, generaProgramma, TEMPLATE };

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const os = require('os');
const {
  eseguiDante, generaC, generaIR, stampaIR, verificaIR, tokenizza,
} = require('../dante.js');
let passati = 0;
function prova(nome, fn) { fn(); passati++; console.log('PASS', nome); }
function esegui(codice, risposte = []) {
  let i = 0;
  return eseguiDante(codice, { chiedi: () => risposte[i++] ?? '' });
}

prova('scrivi e variabili', () => assert.deepStrictEqual(esegui('x = 2 + 3\nscrivi x'), ['5']));
prova('testo e concatenazione', () => assert.deepStrictEqual(esegui('nome = "Tushi"\nscrivi "Ciao " + nome'), ['Ciao Tushi']));
prova('se/altrimenti se/altrimenti', () => {
  const cod = 'voto = 16\nse voto >= 18 {\n    scrivi "promosso"\n} altrimenti se voto >= 15 {\n    scrivi "quasi"\n} altrimenti {\n    scrivi "bocciato"\n}';
  assert.deepStrictEqual(esegui(cod), ['quasi']);
});
prova('mentre con contatore', () => assert.deepStrictEqual(
  esegui('i = 1\nmentre i <= 3 {\n    scrivi i\n    i += 1\n}'), ['1', '2', '3']));
prova('ripeti volte', () => assert.deepStrictEqual(
  esegui('ripeti 3 volte {\n    scrivi "ciao"\n}'), ['ciao', 'ciao', 'ciao']));
prova('per in lista + indice + lunghezza', () => assert.deepStrictEqual(
  esegui('frutta = ["mela", "pera"]\nscrivi lunghezza(frutta), frutta[1]\nper f in frutta {\n    scrivi f\n}'),
  ['2 pera', 'mela', 'pera']));
prova('funzione e restituisci', () => assert.deepStrictEqual(
  esegui('funzione doppio(n) {\n    restituisci n * 2\n}\nscrivi doppio(21)'), ['42']));
prova('ricorsione fibonacci', () => assert.deepStrictEqual(
  esegui('funzione fib(n) {\n    se n < 2 {\n        restituisci n\n    }\n    restituisci fib(n - 1) + fib(n - 2)\n}\nscrivi fib(10)'), ['55']));
prova('logica e/o/non', () => assert.deepStrictEqual(
  esegui('se vero e non falso {\n    scrivi "sì"\n}\nse falso o vero {\n    scrivi "anche"\n}'), ['sì', 'anche']));
prova('chiedi + numero', () => assert.deepStrictEqual(
  esegui('eta = numero(chiedi "Età?")\nscrivi eta + 1', ['20']), ['21']));
prova('commenti e salta/fermati', () => assert.deepStrictEqual(
  esegui('# commento\nper i in [1, 2, 3, 4] {\n    se i == 2 { salta }\n    se i == 4 { fermati }\n    scrivi i\n}'),
  ['1', '3']));
prova('errore variabile inesistente in italiano', () => assert.throws(
  () => esegui('scrivi pippo'), /Riga 1, colonna 8: la variabile "pippo" non esiste/));
prova('errore divisione per zero', () => assert.throws(
  () => esegui('x = 1 / 0'), /divisione per zero/));
prova('errore graffa aperta mancante', () => assert.throws(
  () => esegui('se vero\n    scrivi "x"'), /graffa aperta/));
prova('errore vecchia sintassi a due punti guidata alle graffe', () => assert.throws(
  () => esegui('se vero:\n    scrivi "x"'), /blocchi usano le graffe/));
prova('errore graffa chiusa mancante', () => assert.throws(
  () => esegui('se vero {\n    scrivi "x"'), /graffa chiusa/));
prova('blocco su una riga con altrimenti', () => assert.deepStrictEqual(
  esegui('voto = 24\nse voto > 18 { scrivi "promosso" } altrimenti { scrivi "bocciato" }'), ['promosso']));
prova('altrimenti a capo dopo graffa chiusa', () => assert.deepStrictEqual(
  esegui('se falso {\n    scrivi "no"\n}\naltrimenti {\n    scrivi "sì"\n}'), ['sì']));
prova('blocchi annidati e punto e virgola opzionale', () => assert.deepStrictEqual(
  esegui('per i in [1, 2] { se i == 2 { scrivi i }; scrivi "giro" }'), ['giro', '2', 'giro']));
prova('indentazione libera, non significativa', () => assert.deepStrictEqual(
  esegui('se vero {\nscrivi "a"\n        scrivi "b"\n}'), ['a', 'b']));
prova('errore testo non chiuso', () => assert.throws(
  () => esegui('scrivi "ciao'), /virgoletta/));
prova('ciclo infinito fermato', () => assert.throws(
  () => esegui('mentre vero {\n    x = 1\n}'), /troppo tempo/));

prova('tipi: annotazione corretta', () => assert.deepStrictEqual(
  esegui('voto: numero = 24\nscrivi voto'), ['24']));
prova('tipi: assegnazione sbagliata bloccata', () => assert.throws(
  () => esegui('voto: numero = "ventiquattro"'), /è di tipo numero ma le assegni un testo/));
prova('tipi: condizione non booleana bloccata', () => assert.throws(
  () => esegui('se 5 {\n    scrivi "x"\n}'), /deve essere vero o falso/));
prova('tipi: lista mista bloccata', () => assert.throws(
  () => esegui('x = [1, "due"]'), /tipi misti/));
prova('tipi: funzione tipizzata, argomento sbagliato', () => assert.throws(
  () => esegui('funzione doppio(n: numero) -> numero {\n    restituisci n * 2\n}\nscrivi doppio("tre")'),
  /serve numero, hai dato testo/));
prova('forse: uso senza controllo bloccato', () => assert.throws(
  () => esegui('x: forse numero = niente\nscrivi x + 1'), /potrebbe essere niente/));
prova('forse: controllo con se != niente', () => assert.deepStrictEqual(
  esegui('x: forse numero = 7\nse x != niente {\n    scrivi x + 1\n}'), ['8']));
prova('forse: oppure con riserva', () => assert.deepStrictEqual(
  esegui('x: forse numero = niente\nscrivi oppure(x, 18)'), ['18']));
prova('niente null: nulla non esiste', () => assert.throws(
  () => esegui('x = nulla\nscrivi x'), /non esiste/));
prova('compilatore: genera C per fibonacci (ABI DanteValore)', () => {
  const c = generaC(fs.readFileSync(path.join(__dirname, '..', 'esempi', 'fibonacci.dante'), 'utf8'));
  assert.ok(c.includes('DanteValore df_fib(DanteValore dp_n)') && c.includes('int main'));
});
prova('compilatore: forse numero in funzione usa DanteValore forse', () => {
  const c = generaC(fs.readFileSync(path.join(__dirname, '..', 'esempi', 'forse.dante'), 'utf8'));
  assert.ok(c.includes('DanteValore df_cerca_voto(DanteValore dp_nome)') && c.includes('dante_forse_assente()'));
});
prova('compilatore: liste supportate nel backend nativo', () => {
  const c = generaC('spesa = ["pane"]\nper cosa in spesa {\n    scrivi cosa\n}');
  assert.ok(c.includes('dante_aggiungi') && c.includes('dante_lista_vuota'));
});
prova('compilatore: C generato deterministico', () => {
  const cod = 'x = [1, 2]\nscrivi x';
  assert.strictEqual(generaC(cod), generaC(cod));
});

// Esempi veri, eseguiti con risposte finte
const risposteEsempi = {
  'ciao-mondo.dante': ['Tushi'], 'voto.dante': ['24'], 'tabellina.dante': ['7'],
  'spesa.dante': [], 'fibonacci.dante': [], 'forse.dante': [],
};
for (const [file, risposte] of Object.entries(risposteEsempi)) {
  prova('esempio ' + file, () => {
    const out = esegui(fs.readFileSync(path.join(__dirname, '..', 'esempi', file), 'utf8'), risposte);
    assert.ok(out.length > 0, 'nessun output');
    console.log('   >', out.slice(0, 3).join(' | '));
  });
}

// ---------- 0.2: stabilizzazione (regole documentate in SPECIFICA.md) ----------
prova('precedenze operatori', () => {
  assert.deepStrictEqual(esegui('scrivi 2 + 3 * 4, (2 + 3) * 4, 10 - 4 - 3'), ['14 20 3']);
  assert.deepStrictEqual(esegui('scrivi vero o falso e falso, non vero e falso'), ['vero falso']);
  assert.deepStrictEqual(esegui('scrivi 1 + 2 == 3 e 4 > 2'), ['vero']);
});
prova('errori con file:riga:colonna', () => assert.throws(
  () => eseguiDante('scrivi pippo', { nomeFile: 'prova.dante' }), /prova\.dante:1:8: la variabile "pippo"/));
prova('lexer: span dei token', () => {
  const t = tokenizza('x = "ciao"\nscrivi x');
  assert.deepStrictEqual([t[0].riga, t[0].colonna, t[2].valore, t[2].span.fineColonna], [1, 1, 'ciao', 11]);
});
prova('scope funzione: ramo non eseguito dà valore predefinito', () => assert.deepStrictEqual(
  esegui('se falso { y = 5 }\nscrivi y'), ['0']));
prova('scope: variabile per visibile dopo il ciclo', () => assert.deepStrictEqual(
  esegui('per i in [10, 20] { }\nscrivi i'), ['20']));
prova('globali lette nelle funzioni, parametro fa ombra', () => assert.deepStrictEqual(
  esegui('base = 100\nfunzione leggi() -> numero { restituisci base + 1 }\nfunzione ombra(base: numero) -> numero { restituisci base }\nscrivi leggi(), ombra(3), base'),
  ['101 3 100']));
prova('valori: lista per riferimento, numero per copia', () => assert.deepStrictEqual(
  esegui('a = [1]\nb = a\naggiungi(b, 2)\nx = 5\ny = x\ny = 9\nscrivi a, x'), ['[1, 2] 5']));
prova('forse: restringimento in mentre e con o', () => assert.deepStrictEqual(
  esegui('x: forse numero = 3\nmentre x != niente {\n    scrivi x\n    x = niente\n}\nse x == niente o x > 5 { scrivi "ok" }'),
  ['3', 'ok']));
prova('lista vuota raffinata da aggiungi', () => assert.deepStrictEqual(
  esegui('x = []\naggiungi(x, 7)\nscrivi x[0] + 1'), ['8']));
prova('testo unicode: lunghezza e indice per carattere', () => assert.deepStrictEqual(
  esegui('scrivi lunghezza("caffè"), "caffè"[4]'), ['5 è']));
prova('conversioni numero/testo', () => assert.deepStrictEqual(
  esegui('scrivi numero(" 42 "), numero("1e3"), testo(vero)'), ['42 1000 vero']));
prova('arrotonda verso +infinito a metà', () => assert.deepStrictEqual(
  esegui('scrivi arrotonda(2.5), arrotonda(-2.5)'), ['3 -2']));
prova('casuale dentro intervallo', () => {
  const [r] = esegui('scrivi casuale(1, 6)');
  assert.ok(Number(r) >= 1 && Number(r) <= 6 && Number.isInteger(Number(r)));
});
const negativi = [
  ['restituisci fuori da funzione', 'restituisci 5', /solo dentro una funzione/],
  ['salta fuori da ciclo', 'salta', /solo dentro un ciclo/],
  ['funzione annidata', 'funzione a() {\n    funzione b() { }\n}', /primo livello/],
  ['funzione duplicata', 'funzione a() { }\nfunzione a() { }', /già definita/],
  ['variabile con nome di funzione', 'funzione a() { }\na = 5', /nome di una funzione/],
  ['nome riservato', 'lunghezza = 5', /nome riservato/],
  ['globale riassegnata in funzione', 'x = 1\nfunzione f() { x = 2 }', /non si riassegnano/],
  ['confronto ordine tra booleani', 'scrivi vero > falso', /due numeri o due testi/],
  ['testo + booleano', 'scrivi "x" + vero', /non posso sommare/],
  ['aggiungi tipo sbagliato', 'x = [1]\naggiungi(x, "a")', /non puoi aggiungerci/],
  ['oppure su non-forse', 'scrivi oppure(5, 3)', /vuole un valore "forse/],
  ['lunghezza di numero', 'scrivi lunghezza(5)', /vuole una lista o un testo/],
  ['numero di booleano', 'scrivi numero(vero)', /converte un testo/],
  ['parametro senza tipo è numero', 'funzione f(n) { restituisci n }\nscrivi f("a")', /serve numero, hai dato testo/],
  ['funzione senza restituzione garantita', 'funzione f(n: numero) -> numero {\n    se n > 0 { restituisci n }\n}\nscrivi f(1)', /potrebbe finire senza restituire/],
  ['restituisci nudo in funzione con valore', 'funzione f() -> numero { restituisci }', /deve restituire un numero/],
  ['chiamata di variabile', 'x = 5\nscrivi x()', /non una funzione/],
  ['funzione usata come valore', 'funzione f() { }\nscrivi f', /chiamala con le parentesi/],
  ['indice con testo', 'x = [1]\nscrivi x["a"]', /indice.*deve essere un numero/],
  ['per su numero', 'per i in 5 { scrivi i }', /vuole una lista o un testo/],
  ['composto su variabile inesistente', 'x += 1', /non esiste ancora/],
  ['tipo sconosciuto', 'x: pippo = 5', /tipo sconosciuto/],
  ['tipo forse niente invalido', 'x: forse niente = niente', /tipo non valido/],
  ['assegnazione cambia tipo', 'x = 5\nx = "a"', /è di tipo numero ma le assegni un testo/],
  ['globale dichiarata dopo la funzione', 'funzione f() -> numero { restituisci x }\nx = 5\nscrivi f()', /non esiste/],
  ['numero letterale malformato', 'x = 1.', /dopo il punto servono cifre/],
];
for (const [nome, codice, atteso] of negativi)
  prova('negativo: ' + nome, () => assert.throws(() => esegui(codice), atteso));

// ---------- 0.3: IR tipizzata, verificatore, stampante ----------
prova('IR: programma valido -> IR verificata e stampata', () => {
  const ir = generaIR(fs.readFileSync(path.join(__dirname, '..', 'esempi', 'fibonacci.dante'), 'utf8'));
  assert.strictEqual(verificaIR(ir), true);
  const testo = stampaIR(ir);
  assert.ok(testo.includes('funzione fib(n: numero) -> numero'));
  assert.ok(testo.includes('salto_se') && testo.includes('restituisci'));
  assert.ok(testo.includes('funzione principale() -> niente'));
  const fib = ir.funzioni.find((f) => f.nome === 'fib');
  assert.ok(fib.blocchi.every((b) => b.terminatore));
});
prova('IR: liste e forse diventano operazioni esplicite', () => {
  const testo = stampaIR(generaIR('x: forse lista[numero] = [1]\naggiungi(oppure(x, []), 2)'));
  assert.ok(testo.includes('crea_forse') && testo.includes('lista') && testo.includes('oppure'));
});
function irMinima(blocchi, extra = {}) {
  return {
    globali: [],
    funzioni: [{
      nome: 'principale', parametri: [], tipoRestituito: 'niente',
      locali: [], blocchi, principale: true, ...extra,
    }],
  };
}
prova('IR verificatore: salto a blocco inesistente', () => assert.throws(
  () => verificaIR(irMinima([{ nome: 'ingresso', istruzioni: [], terminatore: { tipo: 'salto', destinazione: 'mai' } }])),
  /IR non valida: salto a blocco inesistente/));
prova('IR verificatore: temporaneo non definito', () => assert.throws(
  () => verificaIR(irMinima([{
    nome: 'ingresso',
    istruzioni: [{ op: 'stampa', operandi: ['%t9'], tipiOperandi: ['numero'], tipo: null, risultato: null }],
    terminatore: { tipo: 'fine' },
  }])), /senza definizione/));
prova('IR verificatore: tipi operandi sbagliati', () => assert.throws(
  () => verificaIR(irMinima([{
    nome: 'ingresso',
    istruzioni: [
      { op: 'costante', valore: 'a', operandi: [], tipiOperandi: [], tipo: 'testo', risultato: '%t1' },
      { op: 'costante', valore: 'b', operandi: [], tipiOperandi: [], tipo: 'testo', risultato: '%t2' },
      { op: 'somma', operandi: ['%t1', '%t2'], tipiOperandi: ['testo', 'testo'], tipo: 'numero', risultato: '%t3' },
    ],
    terminatore: { tipo: 'fine' },
  }])), /somma vuole operandi numero/));
prova('IR verificatore: blocco senza terminatore', () => assert.throws(
  () => verificaIR(irMinima([{ nome: 'ingresso', istruzioni: [], terminatore: null }])),
  /senza terminatore/));
prova('bundle dante.js aggiornato rispetto a src/', () => {
  const { costruisciBundle } = require('../costruisci.js');
  assert.strictEqual(fs.readFileSync(path.join(__dirname, '..', 'dante.js'), 'utf8'), costruisciBundle());
});

// ---------- 0.4: CLI, exit code, diagnostica compilazione ----------
prova('CLI: --ir, --controlla, errori ed exit code', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-cli-'));
  try {
    const file = path.join(dir, 'prova.dante');
    fs.writeFileSync(file, 'x = [1, 2]\nscrivi x\n');
    const dante = path.join(__dirname, '..', 'dante.js');
    const ir = execFileSync('node', [dante, '--ir', file], { encoding: 'utf8' });
    assert.ok(ir.includes('funzione principale()'));
    assert.ok(execFileSync('node', [dante, '--controlla', file], { encoding: 'utf8' }).includes('OK'));
    fs.writeFileSync(file, 'scrivi pippo\n');
    const errore = spawnSync('node', [dante, file], { encoding: 'utf8' });
    assert.strictEqual(errore.status, 1);
    assert.ok(errore.stderr.includes(`${file}:1:8:`));
    const mancante = spawnSync('node', [dante, path.join(dir, 'mai.dante')], { encoding: 'utf8' });
    assert.strictEqual(mancante.status, 2);
    fs.writeFileSync(file, 'scrivi "ciao"\n');
    const senzaCc = spawnSync('node', [dante, '--compila', file, path.join(dir, 'prova')], {
      encoding: 'utf8', env: { ...process.env, DANTE_CC: '/nonexistent/cc-dante' },
    });
    assert.strictEqual(senzaCc.status, 1);
    assert.ok(senzaCc.stderr.includes('compilatore C non trovato'));
    assert.ok(fs.existsSync(path.join(dir, 'prova.c')), 'sorgente C conservato');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- conformità interprete <-> nativo ----------
const conformita = require('./conformita.js').eseguiConformita();
for (const fallito of conformita.falliti) console.error('FAIL conformità', fallito);
assert.strictEqual(conformita.falliti.length, 0, 'conformità interprete/nativo');
passati += conformita.passati;
console.log(`PASS conformità interprete <-> nativo (${conformita.passati} programmi, ${conformita.saltati} saltati)`);

console.log(`\n${passati} test PASS, 0 FAIL`);

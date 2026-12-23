const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { eseguiDante, generaC } = require('../dante.js');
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
  () => esegui('scrivi pippo'), /Riga 1: la variabile "pippo" non esiste/));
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
  () => esegui('voto: numero = "ventiquattro"'), /dichiarata numero ma le assegni un testo/));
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
prova('compilatore: genera C per fibonacci', () => {
  const c = generaC(fs.readFileSync(path.join(__dirname, '..', 'esempi', 'fibonacci.dante'), 'utf8'));
  assert.ok(c.includes('double fib(double n)') && c.includes('int main'));
});
prova('compilatore: forse numero in funzione diventa puntatore C', () => {
  const c = generaC(fs.readFileSync(path.join(__dirname, '..', 'esempi', 'forse.dante'), 'utf8'));
  assert.ok(c.includes('double* cerca_voto(char* nome)') && c.includes('return NULL;'));
});
prova('compilatore: liste dichiarate non supportate', () => assert.throws(
  () => generaC('spesa = ["pane"]\nper cosa in spesa {\n    scrivi cosa\n}'), /non supporta ancora/));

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
console.log(`\n${passati} test PASS, 0 FAIL`);

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const os = require('os');
const {
  eseguiDante, generaC, generaCDaIR, generaIR, stampaIR, verificaIR, tokenizza, ErroreDante,
  scegliCompilatoreC,
} = require('../dante.js');
let passati = 0;
let saltati = 0;
function prova(nome, fn) {
  try { fn(); } catch (e) { console.error('FAIL', nome); throw e; }
  passati++; console.log('PASS', nome);
}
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
prova('ciclo infinito fermato dal limite di passi', () => assert.throws(
  () => esegui('mentre vero {\n    x = 1\n}'),
  /limite di passi dell'interprete superato \(2000000 passi\).*DANTE_LIMITE_PASSI/));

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
  assert.ok(c.includes('DanteValore df_cerca__voto(DanteValore dp_nome)') && c.includes('dante_forse_assente()'));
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
  'persona.dante': [], 'semaforo.dante': [], 'dizionario.dante': [], 'esito.dante': [],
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
  ['lunghezza di numero', 'scrivi lunghezza(5)', /vuole una lista, un testo o un dizionario/],
  ['numero di booleano', 'scrivi numero(vero)', /converte un testo/],
  ['parametro senza tipo è numero', 'funzione f(n) { restituisci n }\nscrivi f("a")', /serve numero, hai dato testo/],
  ['funzione senza restituzione garantita', 'funzione f(n: numero) -> numero {\n    se n > 0 { restituisci n }\n}\nscrivi f(1)', /potrebbe finire senza restituire/],
  ['restituisci nudo in funzione con valore', 'funzione f() -> numero { restituisci }', /deve restituire un numero/],
  ['chiamata di variabile', 'x = 5\nscrivi x()', /non una funzione/],
  ['funzione usata come valore', 'funzione f() { }\nscrivi f', /chiamala con le parentesi/],
  ['indice con testo', 'x = [1]\nscrivi x["a"]', /indice.*deve essere un numero/],
  ['per su numero', 'per i in 5 { scrivi i }', /vuole una lista, un testo o un dizionario/],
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
prova('IR a mano: niente injection C da nomi tipo/globali (revisione finale F1/F3)', () => {
  const ostile = 'x*/ int hacked(void){return 42;} /*';
  const ir = irMinima([{ nome: 'ingresso', istruzioni: [], terminatore: { tipo: 'fine' } }]);
  ir.globali = [{ nome: 'g', tipo: ostile }];
  ir.definizioni = { strutture: [{ nome: ostile, campi: [] }], enumerazioni: [] };
  assert.strictEqual(verificaIR(ir), true);
  assert.ok(!generaCDaIR(ir).includes('hacked'), 'il tipo non deve finire interpolato nel C');
  // costante testo con controllo C0 senza escape C valido: rifiutata
  assert.throws(() => verificaIR(irMinima([{
    nome: 'ingresso',
    istruzioni: [{ op: 'costante', valore: 'a\x01b', operandi: [], tipiOperandi: [], tipo: 'testo', risultato: '%t1' }],
    terminatore: { tipo: 'fine' },
  }])), /costante testo/);
  // etichette che collidono dopo punti->underscore: rifiutate
  assert.throws(() => verificaIR(irMinima([
    { nome: 'se.vero.3', istruzioni: [], terminatore: { tipo: 'fine' } },
    { nome: 'se_vero_3', istruzioni: [], terminatore: { tipo: 'fine' } },
  ])), /stessa etichetta C/);
  // slot segnato parametro senza essere parametro: rifiutato
  const fantasma = irMinima([{ nome: 'ingresso', istruzioni: [], terminatore: { tipo: 'fine' } }]);
  fantasma.funzioni[0].locali = [{ nome: 'fantasma', tipo: 'numero', parametro: true }];
  assert.throws(() => verificaIR(fantasma), /segnato parametro/);
  // globali assenti: ErroreDante, non TypeError grezzo dal backend
  const senzaGlobali = irMinima([{ nome: 'ingresso', istruzioni: [], terminatore: { tipo: 'fine' } }]);
  delete senzaGlobali.globali;
  assert.throws(() => verificaIR(senzaGlobali), /"globali" deve essere una lista/);
});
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
    // DANTE_CC inesistente: avviso e ripiego su un compilatore vero se
    // esiste (una variabile stantia non blocca); senza nessun
    // compilatore raggiungibile (PATH vuoto) errore chiaro.
    const ripiego = spawnSync('node', [dante, '--compila', file, path.join(dir, 'prova')], {
      encoding: 'utf8', env: { ...process.env, DANTE_CC: '/nonexistent/cc-dante' },
    });
    if (scegliCompilatoreC().compilatore) {
      assert.strictEqual(ripiego.status, 0, ripiego.stderr);
      assert.ok(ripiego.stderr.includes('non utilizzabile'), ripiego.stderr);
    } else {
      assert.strictEqual(ripiego.status, 1);
      assert.ok(ripiego.stderr.includes('compilatore C non trovato'));
    }
    const senzaCc = spawnSync(process.execPath, [dante, '--compila', file, path.join(dir, 'prova2')], {
      encoding: 'utf8',
      env: { ...process.env, DANTE_CC: '/nonexistent/cc-dante', CC: '', PATH: dir },
    });
    assert.strictEqual(senzaCc.status, 1, senzaCc.stderr);
    assert.ok(senzaCc.stderr.includes('compilatore C non trovato'), senzaCc.stderr);
    // su Windows l'eseguibile prende .exe e il sorgente C e' prova.exe.c
    const nomeC = process.platform === 'win32' ? 'prova.exe.c' : 'prova.c';
    assert.ok(fs.existsSync(path.join(dir, nomeC)), 'sorgente C conservato');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

prova('scegliCompilatoreC: DANTE_CC rotto scartato, ripiego cc/gcc/clang', () => {
  const ok = (n) => n === 'gcc';
  const scelta = scegliCompilatoreC({
    ambiente: { DANTE_CC: 'cc-non-disponibile-su-windows' }, prova: ok,
  });
  assert.strictEqual(scelta.compilatore, 'gcc');
  assert.deepStrictEqual(scelta.scartati, ['cc-non-disponibile-su-windows', 'cc']);
  const nessuno = scegliCompilatoreC({
    ambiente: { DANTE_CC: 'x', CC: 'y' }, prova: () => false,
  });
  assert.strictEqual(nessuno.compilatore, null);
  assert.deepStrictEqual(nessuno.tentati, ['x', 'y', 'cc', 'gcc', 'clang']);
  const configurato = scegliCompilatoreC({
    ambiente: { DANTE_CC: 'mio-cc' }, prova: (n) => n === 'mio-cc',
  });
  assert.strictEqual(configurato.compilatore, 'mio-cc');
  assert.deepStrictEqual(configurato.scartati, []);
});

// ---------- 0.6: strutture, enumerazioni, scegli, dizionari, esito ----------
prova('struttura: creazione, campo, alias condiviso', () => assert.deepStrictEqual(
  esegui('struttura Persona { nome: testo\n eta: numero }\np = Persona(nome: "Tushi", eta: 20)\nq = p\nq.eta += 1\nscrivi p, p.eta'),
  ['Persona { nome: Tushi, eta: 21 } 21']));
prova('enumerazione con valori + scegli catture', () => assert.deepStrictEqual(
  esegui('enumerazione Forma { Cerchio(numero)\n Quadrato(numero) }\nf = Forma.Quadrato(4)\nscegli f {\n caso Forma.Cerchio(r) { scrivi "cerchio", r }\n caso Forma.Quadrato(lato) { scrivi "quadrato", lato * lato }\n}'),
  ['quadrato 16']));
prova('scegli esaustivo booleano e altrimenti', () => assert.deepStrictEqual(
  esegui('scegli falso { caso vero { scrivi "sì" } caso falso { scrivi "no" } }\nscegli 9 { caso 1 { scrivi "uno" } altrimenti { scrivi "altro" } }'),
  ['no', 'altro']));
prova('dizionario: lettura forse, chiavi, rimuovi', () => assert.deepStrictEqual(
  esegui('d = {"pane": 2}\nd["latte"] = 1\nscrivi oppure(d["pane"], 0), d["vino"], chiavi(d), rimuovi(d, "pane"), d'),
  ['2 niente [pane, latte] vero {latte: 1}']));
prova('esito e prova: propagazione', () => assert.deepStrictEqual(
  esegui('funzione dividi(a: numero, b: numero) -> esito[numero] {\n se b == 0 { restituisci errore("zero") }\n restituisci successo(a / b)\n}\nfunzione calcola(b: numero) -> esito[numero] {\n x = prova dividi(10, b)\n restituisci successo(x + 1)\n}\nscrivi calcola(2), calcola(0)'),
  ['6 errore: zero']));
prova('assegnazione a elemento lista/dizionario', () => assert.deepStrictEqual(
  esegui('l = [1, 2]\nl[0] = 9\nd = {"a": 1}\nd["a"] += 4\nscrivi l, d'), ['[9, 2] {a: 5}']));
prova('IR: nuove operazioni esplicite e verificata', () => {
  const ir = generaIR('struttura Persona { eta: numero }\np = Persona(eta: 20)\nd = {"a": p.eta}\nscrivi oppure(d["a"], 0)');
  assert.strictEqual(verificaIR(ir), true);
  const testo = stampaIR(ir);
  assert.ok(testo.includes('struttura Persona { eta: numero }'));
  assert.ok(testo.includes('= struttura Persona') && testo.includes('= dizionario'));
  assert.ok(testo.includes('= chiave'));
});
const negativi06 = [
  ['struttura campo mancante', 'struttura Persona { nome: testo\n eta: numero }\np = Persona(nome: "x")', /mancano i campi: eta/],
  ['struttura campo sconosciuto', 'struttura Persona { nome: testo }\np = Persona(nome: "x", peso: 1)', /non ha un campo "peso"/],
  ['struttura campo tipo sbagliato', 'struttura Persona { eta: numero }\np = Persona(eta: "venti")', /serve numero, hai dato testo/],
  ['struttura argomenti posizionali', 'struttura Persona { eta: numero }\np = Persona(20)', /campi si danno con il nome/],
  ['campo inesistente', 'struttura Persona { eta: numero }\np = Persona(eta: 20)\nscrivi p.peso', /non ha un campo "peso"/],
  ['struttura ricorsiva diretta', 'struttura Nodo { figlio: Nodo }', /tipo ricorsivo diretto/],
  ['struttura duplicata', 'struttura P { x: numero }\nstruttura P { y: numero }', /già definito/],
  ['variabile con nome di tipo', 'struttura Persona { eta: numero }\nPersona = 5', /nome di un tipo/],
  ['enumerazione variante sconosciuta', 'enumerazione Colore { Rosso }\nc = Colore.Blu', /non ha una variante "Blu"/],
  ['variante con valori senza parentesi', 'enumerazione Forma { Cerchio(numero) }\nf = Forma.Cerchio', /porta 1 valori/],
  ['variante valori sbagliati', 'enumerazione Forma { Cerchio(numero) }\nf = Forma.Cerchio("tre")', /serve numero, hai dato testo/],
  ['scegli non esaustivo', 'enumerazione Colore { Rosso\n Verde }\nscegli Colore.Rosso { caso Colore.Rosso { scrivi 1 } }', /non copre tutti i casi/],
  ['scegli caso ripetuto', 'scegli 1 { caso 1 { scrivi 1 } caso 1 { scrivi 2 } altrimenti { scrivi 3 } }', /caso ripetuto/],
  ['scegli caso irraggiungibile', 'scegli 1 { altrimenti { scrivi 1 } caso 1 { scrivi 2 } }', /ultimo caso|non si raggiunge/],
  ['scegli su lista', 'scegli [1] { altrimenti { scrivi 1 } }', /"scegli" vuole/],
  ['scegli variante di altro tipo', 'enumerazione A { Uno }\nenumerazione B { Uno }\nscegli A.Uno { caso B.Uno { scrivi 1 } altrimenti { scrivi 2 } }', /non B/],
  ['dizionario chiavi miste', 'd = {"a": 1, 2: 3}', /chiavi di tipi misti/],
  ['dizionario chiave tipo sbagliato', 'd = {"a": 1}\nscrivi d[1]', /chiave.*deve essere testo/],
  ['dizionario valore tipo sbagliato', 'd = {"a": 1}\nd["b"] = "x"', /è di tipo numero ma le assegni un testo/],
  ['chiavi su non dizionario', 'scrivi chiavi([1])', /chiavi\(\) vuole un dizionario/],
  ['successo senza argomenti', 'x = successo()', /vuole 1 argomenti/],
  ['errore non testo', 'x = errore(404)', /errore\(\) vuole un messaggio di testo/],
  ['prova su non esito', 'funzione f() -> esito[numero] { x = prova 5\n restituisci successo(x) }', /"prova" vuole un esito/],
  ['prova nel principale', 'funzione f() -> esito[numero] { restituisci successo(1) }\nx = prova f()', /solo dentro una funzione/],
  ['prova funzione non esito', 'funzione g() -> esito[numero] { restituisci successo(1) }\nfunzione f() -> numero { x = prova g()\n restituisci x }', /deve restituire un esito/],
  ['esito usato come numero', 'funzione f() -> esito[numero] { restituisci successo(1) }\nscrivi f() + 1', /potrebbe essere niente|non posso sommare/],
  ['importa nel playground', 'importa "utilita.dante"\nscrivi 1', /solo eseguendo un file/],
  ['pubblica su istruzione sbagliata', 'pubblica scrivi "x"', /"pubblica" si mette solo/],
  ['struttura dentro funzione', 'funzione f() { struttura P { x: numero } }', /primo livello/],
];
for (const [nome, codice, atteso] of negativi06)
  prova('negativo 0.6: ' + nome, () => assert.throws(() => esegui(codice), atteso));

// ---------- 0.6: moduli e import con visibilità ----------
prova('moduli: pubblica/privata, tipi pubblici, nativo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-moduli-'));
  try {
    fs.writeFileSync(path.join(dir, 'matematica.dante'), [
      'funzione quadrato(n: numero) -> numero { restituisci n * n }',
      'pubblica funzione ipotenusa(a: numero, b: numero) -> numero {',
      '    restituisci quadrato(a) + quadrato(b)',
      '}',
      'pubblica struttura Punto { x: numero',
      '    y: numero }',
      'segreto = 99',
      'pubblica risposta = 42',
    ].join('\n'));
    const principale = path.join(dir, 'principale.dante');
    const sorgente = 'importa "matematica.dante"\np = Punto(x: 3, y: 4)\nscrivi ipotenusa(p.x, p.y), risposta';
    fs.writeFileSync(principale, sorgente);
    assert.deepStrictEqual(
      eseguiDante(sorgente, { nomeFile: principale }), ['25 42']);
    // privata non visibile fuori dal modulo
    assert.throws(
      () => eseguiDante('importa "matematica.dante"\nscrivi quadrato(3)', { nomeFile: principale }),
      /"quadrato" è privata in matematica\.dante/);
    assert.throws(
      () => eseguiDante('importa "matematica.dante"\nscrivi segreto', { nomeFile: principale }),
      /"segreto" è privata in matematica\.dante/);
    // nativo via CLI --compila (se c'è cc)
    if (scegliCompilatoreC().compilatore) {
      const exe = path.join(dir, 'principale');
      const compila = spawnSync('node',
        [path.join(__dirname, '..', 'dante.js'), '--compila', principale, exe],
        { encoding: 'utf8' });
      assert.strictEqual(compila.status, 0, compila.stderr);
      const esecuzione = spawnSync(exe, [], {
        encoding: 'utf8',
        env: { ...process.env, DANTE_STATISTICHE_MEMORIA: '1' },
      });
      assert.strictEqual(esecuzione.stdout, '25 42\n');
      assert.ok(esecuzione.stderr.includes('allocazioni vive: 0'), esecuzione.stderr);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
prova('moduli: ciclo, mancante, collisione pubblica, tipo privato esposto', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-moduli2-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.dante'), 'importa "b.dante"\npubblica x = 1');
    fs.writeFileSync(path.join(dir, 'b.dante'), 'importa "a.dante"\npubblica y = 2');
    const principale = path.join(dir, 'principale.dante');
    assert.throws(
      () => eseguiDante('importa "a.dante"', { nomeFile: principale }),
      /import circolare/);
    assert.throws(
      () => eseguiDante('importa "mai.dante"', { nomeFile: principale }),
      /modulo non trovato/);
    fs.writeFileSync(path.join(dir, 'c.dante'), 'pubblica funzione f() -> numero { restituisci 1 }');
    fs.writeFileSync(path.join(dir, 'd.dante'), 'pubblica funzione f() -> numero { restituisci 2 }');
    assert.throws(
      () => eseguiDante('importa "c.dante"\nimporta "d.dante"', { nomeFile: principale }),
      /esportato da due moduli/);
    fs.writeFileSync(path.join(dir, 'e.dante'), [
      'struttura Segreta { x: numero }',
      'pubblica funzione crea() -> Segreta { restituisci Segreta(x: 1) }',
    ].join('\n'));
    assert.throws(
      () => eseguiDante('importa "e.dante"', { nomeFile: principale }),
      /usa un tipo privato/);
    // import annidato relativo alla sottocartella + dedup (diamante)
    fs.mkdirSync(path.join(dir, 'sotto'));
    fs.writeFileSync(path.join(dir, 'sotto', 'base.dante'),
      'scrivi "base caricata"\npubblica valore = 7');
    fs.writeFileSync(path.join(dir, 'sotto', 'mezzo.dante'),
      'importa "base.dante"\npubblica doppio = valore * 2');
    assert.deepStrictEqual(
      eseguiDante('importa "sotto/mezzo.dante"\nimporta "sotto/base.dante"\nscrivi doppio, valore',
        { nomeFile: principale }),
      ['base caricata', '14 7']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
prova('esempio moduli in esempi/moduli', () => {
  const file = path.join(__dirname, '..', 'esempi', 'moduli', 'principale.dante');
  assert.deepStrictEqual(
    eseguiDante(fs.readFileSync(file, 'utf8'), { nomeFile: file }),
    ['punto: Punto { x: 3, y: 4 }', 'ipotenusa al quadrato: 25', 'costante dal modulo: 42']);
});

// ---------- audit 1.0.2, gruppo G2: frontend/tipi (A2, A3, A4, A6, C-01) ----------
// A2: scope = funzione o programma; riusare nel per una variabile/parametro
// di altro tipo è errore italiano con posizione anche dentro una funzione
// (prima: controlla/esegui ok, IR errore interno). Stesso tipo e
// raffinamento da contenitore vuoto restano validi.
prova('A2: per riusa variabile di altro tipo in funzione', () => assert.throws(
  () => esegui('funzione f() -> numero {\n    x = 1\n    per x in ["a"] { scrivi x }\n    restituisci 0\n}\nscrivi f()'),
  /Riga 3, colonna 5: "x" è già di tipo numero, ma il ciclo le assegna valori testo/));
prova('A2: per riusa parametro di altro tipo', () => assert.throws(
  () => esegui('funzione f(p: numero) -> numero {\n    per p in ["a"] { scrivi p }\n    restituisci 0\n}\nscrivi f(3)'),
  /"p" è già di tipo numero, ma il ciclo le assegna valori testo/));
prova('A2: per stesso tipo e raffinamento in funzione restano validi', () => {
  assert.deepStrictEqual(
    esegui('funzione f() {\n    x = 1\n    per x in [2, 3] { scrivi x }\n    y = []\n    per y in [[4]] { scrivi y }\n}\nf()'),
    ['2', '3', '[4]']);
  assert.ok(generaC('funzione f() { x = 1\n per x in [2] { scrivi x } }\nf()').includes('int main'));
});
// A3: solo la funzione principale è riservata; variabile/parametro omonimi
// restano validi in interprete, IR e nativo (sonda 33)
prova('A3: funzione principale riservata con posizione', () => assert.throws(
  () => esegui('funzione principale() {\n    scrivi "ciao"\n}\nprincipale()'),
  /Riga 1, colonna 1: "principale" è un nome riservato/));
prova('A3: variabile e parametro principale restano validi', () => {
  assert.deepStrictEqual(esegui('principale = 42\nscrivi principale'), ['42']);
  assert.deepStrictEqual(
    esegui('funzione f(principale: numero) -> numero { restituisci principale }\nscrivi f(7)'), ['7']);
  assert.ok(generaC('principale = 42\nscrivi principale').includes('int main'));
});
// A4: annidamento estremo = errore Dante italiano con posizione, mai
// RangeError; programmi profondi ma normali restano validi
prova('A4: input molto annidato dà errore Dante, non RangeError', () => {
  const casi = [
    'scrivi ' + '('.repeat(900) + '1' + ')'.repeat(900),
    'scrivi ' + Array(5000).fill('1').join('+'),
    'se vero {'.repeat(2000) + 'scrivi 1' + '}'.repeat(2000),
    'scrivi ' + '['.repeat(2000) + '1' + ']'.repeat(2000),
    'scrivi ' + '-'.repeat(10000) + '1',
    'scrivi ' + 'non '.repeat(5000) + 'vero',
    'funzione f(n: numero) -> numero { restituisci n }\nscrivi ' + 'f('.repeat(5000) + '1' + ')'.repeat(5000),
    'x: ' + 'lista['.repeat(2000) + 'numero' + ']'.repeat(2000) + ' = []\nscrivi 1',
  ];
  for (const codice of casi)
    assert.throws(() => esegui(codice),
      (e) => !(e instanceof RangeError) && /Riga \d+, colonna \d+: programma troppo annidato/.test(e.message));
});
prova('A4: programmi profondi ma normali restano validi', () => {
  assert.deepStrictEqual(esegui('scrivi ' + '('.repeat(100) + '1' + ')'.repeat(100)), ['1']);
  assert.deepStrictEqual(esegui('scrivi ' + Array(200).fill('1').join('+')), ['200']);
  assert.deepStrictEqual(esegui('se vero {'.repeat(100) + 'scrivi 1' + '}'.repeat(100)), ['1']);
  assert.deepStrictEqual(esegui('x = ' + '['.repeat(50) + '1' + ']'.repeat(50) + '\nscrivi 1'), ['1']);
});
// A6: BOM UTF-8 iniziale saltato, posizioni intatte
prova('A6: BOM UTF-8 iniziale accettato', () => {
  assert.deepStrictEqual(esegui('\ufeffscrivi "ciao"'), ['ciao']);
  assert.throws(() => esegui('\ufeffscrivi pippo'), /Riga 1, colonna 8: la variabile "pippo"/);
});
// C-01: lettura dizionario[K, forse V] è forse V in tipi, IR e nativo;
// chiave assente e valore niente coincidono. Stessa radice per _primo/_ultimo
prova('C-01: dizionario di forse leggibile e compilabile', () => {
  const codice = 'd: dizionario[testo, forse numero] = {}\nd["a"] = niente\nd["b"] = 5\n' +
    'scrivi d["a"], d["b"], d["c"], oppure(d["a"], 0), oppure(d["b"], 0)';
  assert.deepStrictEqual(esegui(codice), ['niente 5 niente 0 5']);
  const ir = stampaIR(generaIR(codice));
  assert.ok(ir.includes('chiave') && !ir.includes('forse forse'), ir);
  assert.ok(generaC(codice).includes('dante_chiave'));
});
prova('C-01: _primo/_ultimo su lista di forse', () => {
  const codice = 'l: lista[forse numero] = [niente, 3]\nvuota: lista[forse numero] = []\n' +
    'scrivi _primo(l), _ultimo(l), _primo(vuota)';
  assert.deepStrictEqual(esegui(codice), ['niente 3 niente']);
  assert.ok(!stampaIR(generaIR(codice)).includes('forse forse'));
  assert.ok(generaC(codice).includes('dante_primo'));
});

// ---------- A1 (1.1.0): metavariabili e vincoli, niente sconosciuto ----------
// Un contenitore vuoto ha un solo tipo di contenuto, condiviso da tutti
// gli alias: usi incompatibili sono errori statici con due posizioni,
// mai divergenze silenziose interprete/nativo (audit A1/A8).
const a1Rifiutati = [
  ['critico alias', 'x = []\ny = x\naggiungi(x, 1)\naggiungi(y, "due")\nscrivi x[1] + 1'],
  ['annidato', 'x = [[]]\naggiungi(x[0], 1)\naggiungi(x[0], "due")'],
  ['dizionario alias', 'd = {}\naltro = d\nd["a"] = 1\naltro["b"] = "due"'],
  ['esiti in lista', 'x = [errore("e")]\naggiungi(x, successo(1))\naggiungi(x, successo("due"))'],
  ['globale in funzione', 'x = []\nfunzione sporca() { aggiungi(x, "due") }\naggiungi(x, 1)\nsporca()'],
  ['annotazione alias', 'x = []\ny: lista[testo] = x\naggiungi(x, 1)'],
  ['parametro', 'funzione sporca(p: lista[testo]) { aggiungi(p, "due") }\nx = []\nsporca(x)\naggiungi(x, 1)'],
  ['ritorno', 'x = []\nfunzione dammi() -> lista[testo] { restituisci x }\naggiungi(x, 1)'],
  ['campo struttura', 'struttura Scatola { numeri: lista[numero] }\nx = []\ns = Scatola(numeri: x)\naggiungi(x, "due")'],
  ['variante enum', 'enumerazione C { Numeri(lista[numero]), Vuoto }\nx = []\nc = C.Numeri(x)\naggiungi(x, "due")'],
  ['valore dizionario', 'x = []\nd: dizionario[testo, lista[numero]] = {"a": x}\naggiungi(x, "due")'],
  ['annidato oppure', 'd = {"a": []}\naggiungi(oppure(d["a"], []), 1)\naggiungi(oppure(d["a"], []), "due")'],
  ['oppure dizionario di dizionari come lista', 'd = {"a": {}}\ninterno = oppure(d["a"], {})\naggiungi(interno, 1)\nscrivi d, interno'],
  ['oppure _primo come lista', 'x = []\nw = oppure(_primo(x), {})\naggiungi(w, 1)\nscrivi w'],
  ['oppure dizionario di dizionari tipi misti', 'd = {"a": {}}\ninterno = oppure(d["a"], {})\ninterno["x"] = 1\nd["b"] = {"y": "due"}\nscrivi interno'],
  ['esito di lista vuota', 'x = []\nesito1 = successo(x)\naggiungi(x, "due")\nscegli esito1 { caso successo(v) { aggiungi(v, 1) } caso errore(m) { scrivi m } }'],
  ['chiavi dizionario', 'd = {}\naltro = d\nd[1] = "uno"\naltro["due"] = 2'],
  ['alias in ramo', 'se vero { x = []\ny = x }\naggiungi(x, 1)\naggiungi(y, "due")'],
  ['alias in ciclo', 'x = []\ny = x\nripeti 2 volte { aggiungi(y, "due") }\naggiungi(x, 1)'],
  ['dizionario di esiti', 'd = {"a": errore("x")}\nd["b"] = successo(1)\nd["c"] = successo("due")'],
  ['covarianza dizionario forse', 'd: dizionario[testo, numero] = {"a": 1}\ne: dizionario[testo, forse numero] = d'],
  ['covarianza esito in dizionario', 'd: dizionario[testo, esito[numero]] = {}\ne: dizionario[testo, esito[forse numero]] = d'],
  ['contiene se stesso', 'x = []\naggiungi(x, x)'],
  ['pubblica irrisolta', 'pubblica x = []\nscrivi x'],
  ['uguaglianza vincola', 'x = []\nscrivi x == [1]\naggiungi(x, "due")'],
  ['contiene vincola chiave', 'd = {}\nscrivi contiene(d, "a")\nd[1] = "uno"'],
  ['rami tipi diversi', 'se vero { x = []\naggiungi(x, 1) } altrimenti { x = []\naggiungi(x, "due") }'],
];
for (const [nome, codice] of a1Rifiutati)
  prova(`A1 rifiutato: ${nome}`, () => assert.throws(() => esegui(codice),
    (e) => !/sconosciuto|\?\d+/.test(e.message) && /Riga \d+/.test(e.message)));
prova('A1: diagnostica con due posizioni', () => assert.throws(
  () => esegui('x = []\ny = x\naggiungi(x, 1)\naggiungi(y, "due")'),
  /Riga 4.*già determinato a riga 3.*tutti gli alias/s));
prova('A1: idioma libero e alias coerente restano validi', () => {
  assert.deepStrictEqual(esegui('x = []\naggiungi(x, 1)\nscrivi x[0] + 1'), ['2']);
  assert.deepStrictEqual(esegui('x = []\ny = x\naggiungi(x, 1)\naggiungi(y, 2)\nscrivi x'), ['[1, 2]']);
  assert.deepStrictEqual(esegui('d = {}\nd["a"] = 1\nscrivi oppure(d["a"], 0) + 1'), ['2']);
});
prova('A1/A8: casi coerenti prima rifiutati ora validi', () => {
  assert.deepStrictEqual(esegui('x: lista[lista[numero]] = [[]]\naggiungi(x[0], 1)\nscrivi x'), ['[[1]]']);
  assert.deepStrictEqual(esegui('x = [successo(niente), successo(1)]\nscrivi x'), ['[niente, 1]']);
  assert.deepStrictEqual(
    esegui('d: dizionario[testo, forse numero] = {"a": niente}\nscrivi oppure(d["a"], 0)'), ['0']);
  assert.deepStrictEqual(
    esegui('d = {}\nse vero { d["a"] = 1 }\nd["b"] = 2\nscrivi oppure(d["a"], 0) + oppure(d["b"], 0)'), ['3']);
  assert.deepStrictEqual(
    esegui('x = []\nper elemento in x { scrivi elemento + 1 }\naggiungi(x, 1)\nscrivi x[0] + 1'), ['2']);
  // oppure su dizionario di dizionari vuoti: gli usi vincolano il
  // contenitore originale, coerente valido e identico in nativo (A1)
  assert.deepStrictEqual(
    esegui('d = {"a": {}}\ninterno = oppure(d["a"], {})\ninterno["x"] = 1\nscrivi interno, d'),
    ['{x: 1} {a: {x: 1}}']);
  assert.deepStrictEqual(
    esegui('d = {"a": {}}\ninterno = oppure(d["a"], {})\ninterno[1] = "uno"\nscrivi oppure(interno[1], "") + "!"'),
    ['uno!']);
});
prova('A1: niente e valore coesistono come forse, in ogni ordine', () => {
  assert.deepStrictEqual(
    esegui('x = []\naggiungi(x, niente)\naggiungi(x, 1)\nscrivi x, oppure(x[0], 0) + 1'), ['[niente, 1] 1']);
  assert.deepStrictEqual(
    esegui('x = []\naggiungi(x, 1)\naggiungi(x, niente)\nscrivi x'), ['[1, niente]']);
  assert.deepStrictEqual(
    esegui('d = {}\nd["a"] = 1\nd["b"] = niente\nscrivi oppure(d["a"], 0) + 1, oppure(d["b"], 0)'), ['2 0']);
});
prova('A1: vuoto mai determinato usa il default numero, IR concreta', () => {
  assert.deepStrictEqual(esegui('x = []\nd = {}\nscrivi x, lunghezza(x), d, chiavi(d)'),
    ['[] 0 {} []']);
  const ir = stampaIR(generaIR('x = []\nd = {}\nesito1 = errore("e")\nscrivi x, d, esito1'));
  assert.ok(!/sconosciuto|\?\d+/.test(ir), ir);
  assert.ok(ir.includes('lista[numero]') && ir.includes('dizionario[numero, numero]'), ir);
});
prova('A1: cattura di errore mai determinato vale 0 dopo scegli', () =>
  assert.deepStrictEqual(
    esegui('esito1 = errore("x")\nscegli esito1 { caso successo(v) { scrivi v } caso errore(m) { scrivi m } }\nscrivi v'),
    ['x', '0']));
prova('A1: verificatore IR rifiuta tipi non concreti e copie incoerenti', () => {
  const muta = (codice, fn) => { const ir = generaIR(codice); fn(ir); return ir; };
  assert.throws(() => verificaIR(muta('x = []\nscrivi x', (ir) => {
    ir.globali[0].tipo = 'lista[sconosciuto]';
  })), /tipo globale non valido/);
  assert.throws(() => verificaIR(muta('x = []\nscrivi x', (ir) => {
    ir.funzioni[0].blocchi[0].istruzioni[0].tipo = 'lista[?1]';
  })), /tipo risultato non valido/);
  assert.throws(() => verificaIR(muta('x = 1\nscrivi x', (ir) => {
    const istr = ir.funzioni[0].blocchi[0].istruzioni;
    istr.splice(1, 0, { op: 'copia', operandi: [istr[0].risultato],
      tipiOperandi: ['numero'], tipo: 'forse numero', risultato: '%t99', span: null });
  })), /copia incoerente/);
  assert.throws(() => verificaIR(muta('x = [1]\nscrivi x', (ir) => {
    const istr = ir.funzioni[0].blocchi[0].istruzioni;
    const lista = istr.find((i) => i.op === 'lista' && i.operandi.length);
    lista.tipiOperandi = ['testo'];
    const elemento = istr.find((i) => i.risultato === lista.operandi[0]);
    elemento.tipo = 'testo'; elemento.valore = 'uno';
  })), /elemento testo in lista\[numero\]/);
});
// A5/A12 (matrice audit, corretti ma senza test permanente): il
// verificatore IR rifiuta costanti incoerenti, parametro diverso dallo
// slot locale e valori grezzi dove serve un forse (scrittura, ritorno,
// argomento di chiamata); IR strutturalmente malformata è un
// ErroreDante con codice, mai un TypeError JS.
prova('A5/A12: verificatore IR rifiuta incoerenze e IR malformata', () => {
  const muta = (codice, fn) => { const ir = generaIR(codice); fn(ir); return ir; };
  for (const valore of ['uno', null, {}])
    assert.throws(() => verificaIR(muta('x = 1\nscrivi x', (ir) => {
      ir.funzioni[0].blocchi[0].istruzioni[0].valore = valore;
    })), /costante .* incoerente col tipo numero/);
  assert.throws(() => verificaIR(muta(
    'funzione f(n: numero) -> numero { restituisci n }\nscrivi f(1)', (ir) => {
      ir.funzioni.find((f) => f.nome === 'f').parametri[0].tipo = 'testo';
    })), /parametro "n" di tipo testo ma slot locale di tipo numero/);
  assert.throws(() => verificaIR(muta('x: forse numero = 1\nscrivi x', (ir) => {
    const sv = ir.funzioni[0].blocchi[0].istruzioni
      .filter((i) => i.op === 'scrivi_variabile')[1];
    sv.operandi = ['%t2']; sv.tipiOperandi = ['numero'];
  })), /scrittura di numero nello slot x di tipo forse numero/);
  assert.throws(() => verificaIR(muta(
    'funzione f() -> forse numero { restituisci 1 }\nscrivi f()', (ir) => {
      const terminatore = ir.funzioni.find((f) => f.nome === 'f')
        .blocchi[0].terminatore;
      terminatore.valore = '%t1'; terminatore.tipoValore = 'numero';
    })), /"f" restituisce numero invece di forse numero/);
  assert.throws(() => verificaIR(muta(
    'funzione g(n: forse numero) -> numero { restituisci oppure(n, 0) }\nscrivi g(1)',
    (ir) => {
      const chiamata = ir.funzioni.find((f) => f.principale)
        .blocchi[0].istruzioni.find((i) => i.op === 'chiamata');
      chiamata.operandi = ['%t1']; chiamata.tipiOperandi = ['numero'];
    })), /argomento 1 di g: numero invece di forse numero/);
  const malformate = [
    { globali: [], funzioni: [null] },
    { globali: [], funzioni: [{ nome: 'principale', parametri: [],
      tipoRestituito: 'niente', locali: [], principale: true }] },
    muta('scrivi 1', (ir) => {
      ir.funzioni.push(JSON.parse(JSON.stringify(ir.funzioni[0])));
    }),
  ];
  for (const ir of malformate)
    assert.throws(() => verificaIR(ir),
      (e) => e instanceof ErroreDante && e.codice === 'dante.ir-non-valida');
});
prova('A1: pubblica determinata nel modulo resta valida', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-a1-'));
  try {
    fs.writeFileSync(path.join(dir, 'modulo.dante'),
      'pubblica x = []\npubblica funzione riempi() { aggiungi(x, 1) }\n');
    const main = path.join(dir, 'main.dante');
    fs.writeFileSync(main, 'importa "modulo.dante"\nriempi()\naggiungi(x, 2)\nscrivi x\n');
    assert.deepStrictEqual(eseguiDante(fs.readFileSync(main, 'utf8'), { nomeFile: main }), ['[1, 2]']);
    fs.writeFileSync(path.join(dir, 'modulo.dante'), 'pubblica x = []\n');
    fs.writeFileSync(main, 'importa "modulo.dante"\naggiungi(x, 1)\nscrivi x\n');
    assert.throws(
      () => eseguiDante(fs.readFileSync(main, 'utf8'), { nomeFile: main }),
      /è pubblica ma il suo tipo non è determinato nel modulo/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// N1 (1.1.1): la chiave di un dizionario vuoto ha un dominio ristretto
// (testo|numero|booleano) validato al legame della metavariabile, come
// letterale e annotazione: errore statico italiano posizionato in
// controlla/esegui/ir, mai errore interno del verificatore IR.
const n1Rifiutati = [
  ['scrittura chiave lista', 'd = {}\nd[[1]] = "uno"'],
  ['alias', 'd = {}\naltro = d\naltro[[1]] = "uno"'],
  ['lettura vincola', 'd = {}\nscrivi oppure(d[[1]], "x")'],
  ['chiave niente', 'd = {}\nd[niente] = 1'],
  ['chiave dizionario annidato', 'd = {}\naltro = {}\nd[altro] = 1'],
  ['chiave struttura', 'struttura P { x: numero }\nd = {}\nd[P(x: 1)] = 1'],
  ['chiave esito', 'd = {}\nd[successo(1)] = 1'],
  ['chiave forse', 'x: forse numero = 1\nd = {}\nd[x] = 1'],
  ['via funzione', 'funzione riempi(d: dizionario[testo, numero]) { d["a"] = 1 }\nd = {}\nriempi(d)\nd[[1]] = 2'],
  ['contiene chiave lista', 'd = {}\nscrivi contiene(d, [1])'],
  ['chiavi vincola', 'd = {}\naggiungi(chiavi(d), [1])'],
  ['chiave da elemento vuoto', 'x = []\nd = {x[0]: 1}\naggiungi(x, [1])'],
  ['per sulle chiavi', 'd = {}\nper k in d { aggiungi(k, 1) }'],
];
for (const [nome, codice] of n1Rifiutati)
  prova(`N1 rifiutato: ${nome}`, () => {
    assert.throws(() => esegui(codice),
      /Riga \d+, colonna \d+: la chiave di (un|questo) dizionario deve essere/);
    assert.throws(() => generaIR(codice), /la chiave di (un|questo) dizionario/);
  });
prova('N1: chiave scalare su dizionario vuoto resta valida', () => {
  assert.deepStrictEqual(esegui('d = {}\nd[1] = "uno"\nscrivi oppure(d[1], "")'), ['uno']);
  assert.deepStrictEqual(esegui('d = {}\nd[vero] = 1\nscrivi chiavi(d)'), ['[vero]']);
  assert.ok(generaC('d = {}\nd["a"] = 1\nscrivi d').includes('int main'));
});
// A12/A5 (1.1.1): verificatore IR su IR mutata a mano (promozione
// sonda 50): invarianti strutturali e malformazioni = ErroreDante
// italiano, mai TypeError JS; costante incoerente, parametro != slot e
// forse implicito in scrittura/ritorno/chiamata rifiutati.
prova('A12/A5: verificatore IR rifiuta IR invalida o malformata', () => {
  const ricco = [
    'struttura Persona { nome: testo',
    '    eta: numero }',
    'enumerazione Forma { Cerchio(numero)',
    '    Etichetta(testo) }',
    'funzione saluta(p: Persona) -> testo { restituisci p.nome }',
    'persona = Persona(nome: "Tushi", eta: 20)',
    'forma = Forma.Cerchio(3)',
    'scegli forma {',
    '    caso Forma.Cerchio(r) { scrivi r }',
    '    caso Forma.Etichetta(t) { scrivi t }',
    '}',
    'scrivi saluta(persona)',
  ].join('\n');
  const muta = (fn, codice = ricco) => {
    const ir = structuredClone(generaIR(codice));
    fn(ir);
    return ir;
  };
  const principale = (ir) => ir.funzioni.find((f) => f.principale);
  const tutteIstruzioni = (ir) =>
    ir.funzioni.flatMap((f) => f.blocchi.flatMap((b) => b.istruzioni));
  const casi = [
    ['due principale', muta((ir) => ir.funzioni.push(structuredClone(principale(ir))))],
    ['principale con parametri', muta((ir) => principale(ir).parametri.push({ nome: 'x', tipo: 'numero' }))],
    ['principale con ritorno numero', muta((ir) => { principale(ir).tipoRestituito = 'numero'; })],
    ['struttura duplicata', muta((ir) => ir.definizioni.strutture.push(structuredClone(ir.definizioni.strutture[0])))],
    ['campi duplicati', muta((ir) => ir.definizioni.strutture[0].campi.push({ nome: 'eta', tipo: 'numero' }))],
    ['enumerazione senza varianti', muta((ir) => { ir.definizioni.enumerazioni[0].varianti = []; })],
    ['variante duplicata', muta((ir) => ir.definizioni.enumerazioni[0].varianti.push({ nome: 'Cerchio', tipi: [] }))],
    ['struttura ricorsiva diretta', muta((ir) => ir.definizioni.strutture.push(
      { nome: 'Nodo', campi: [{ nome: 'figlio', tipo: 'Nodo' }] }))],
    ['variante_valore altra variante', muta((ir) => {
      tutteIstruzioni(ir).find((i) => i.op === 'variante_valore').indiceVariante = 1;
    })],
    ['variante_valore senza indiceVariante', muta((ir) => {
      delete tutteIstruzioni(ir).find((i) => i.op === 'variante_valore').indiceVariante;
    })],
    ['salto ingresso da ingresso', irMinima([{
      nome: 'ingresso', istruzioni: [],
      terminatore: { tipo: 'salto', destinazione: 'ingresso' },
    }])],
    ['op struttura campi sbagliati', muta((ir) => {
      tutteIstruzioni(ir).find((i) => i.op === 'struttura').campi = ['sbagliato', 'eta'];
    })],
    ['op struttura campi invertiti', muta((ir) => {
      tutteIstruzioni(ir).find((i) => i.op === 'struttura').campi = ['eta', 'nome'];
    })],
    ['funzione null', muta((ir) => ir.funzioni.push(null))],
    ['istruzione null', muta((ir) => principale(ir).blocchi[0].istruzioni.push(null))],
    ['operandi non array', muta((ir) => { principale(ir).blocchi[0].istruzioni[0].operandi = '%t1'; })],
    ['blocchi mancanti', muta((ir) => { delete principale(ir).blocchi; })],
    ['blocchi vuoti', muta((ir) => { principale(ir).blocchi = []; })],
    ['terminatore non oggetto', muta((ir) => { principale(ir).blocchi[0].terminatore = 'fine'; })],
    ['globali non array', muta((ir) => { ir.globali = {}; })],
    ['costante testo incoerente', muta((ir) => {
      const c = tutteIstruzioni(ir).find((i) => i.op === 'costante' && i.tipo === 'numero');
      c.valore = 'uno';
    })],
    ['costante null incoerente', muta((ir) => {
      const c = tutteIstruzioni(ir).find((i) => i.op === 'costante' && i.tipo === 'numero');
      c.valore = null;
    })],
    ['costante oggetto incoerente', muta((ir) => {
      const c = tutteIstruzioni(ir).find((i) => i.op === 'costante' && i.tipo === 'testo');
      c.valore = { x: 1 };
    })],
    ['parametro diverso da slot', muta((ir) => {
      const f = ir.funzioni.find((fn) => fn.nome === 'saluta');
      f.locali.find((l) => l.nome === 'p').tipo = 'numero';
    })],
    ['forse implicito in scrittura', muta((ir) => {
      const istr = principale(ir).blocchi[0].istruzioni;
      const c = istr.find((i) => i.op === 'costante' && i.tipo === 'forse numero');
      c.tipo = 'numero'; c.valore = 1;
      const s = istr.find((i) => i.op === 'scrivi_variabile' && i.nome === 'x');
      s.tipiOperandi = ['numero'];
    }, 'x: forse numero = niente\nscrivi x')],
    ['forse implicito in ritorno', muta((ir) => {
      const f = ir.funzioni.find((fn) => fn.nome === 'f');
      const blocco = f.blocchi.find((b) => b.terminatore.tipo === 'restituisci' && b.terminatore.valore);
      const crea = blocco.istruzioni.find((i) => i.op === 'crea_forse');
      blocco.terminatore.valore = crea.operandi[0];
      blocco.terminatore.tipoValore = 'numero';
    }, 'funzione f() -> forse numero { restituisci 1 }\nscrivi f()')],
    ['forse implicito in chiamata', muta((ir) => {
      const istr = principale(ir).blocchi.flatMap((b) => b.istruzioni);
      const chiamata = istr.find((i) => i.op === 'chiamata');
      const crea = istr.find((i) => i.op === 'crea_forse');
      chiamata.operandi = [crea.operandi[0]];
      chiamata.tipiOperandi = ['numero'];
    }, 'funzione g(x: forse numero) -> numero { restituisci oppure(x, 0) }\nscrivi g(1)')],
  ];
  for (const [nome, ir] of casi)
    assert.throws(() => verificaIR(ir),
      (e) => e instanceof ErroreDante && /IR non valida:/.test(e.message), nome);
  for (const malformata of [null, undefined, 'ir', 42, [], {}, { funzioni: 'x' }])
    assert.throws(() => verificaIR(malformata),
      (e) => e instanceof ErroreDante && /IR non valida:/.test(e.message));
  assert.strictEqual(verificaIR(generaIR(ricco)), true);
});
// Revisione indipendente A: la forma di domanda/span/nomi/temporanei/
// costanti testo e' validata prima del backend C (niente C invalido,
// injection o segfault da IR a mano via generaCDaIR)
prova('IR: domanda/span/temporanei/blocchi/costanti ostili rifiutati', () => {
  const codice = 'x = chiedi "nome?"\nse x == "a" { scrivi "ciao" } altrimenti { scrivi x }';
  const muta = (fn) => {
    const ir = structuredClone(generaIR(codice));
    fn(ir, ir.funzioni.find((f) => f.principale));
    return ir;
  };
  const istruzioni = (ir) =>
    ir.funzioni.flatMap((f) => f.blocchi.flatMap((b) => b.istruzioni));
  const casi = [
    ['domanda numero', muta((ir) => {
      istruzioni(ir).find((i) => i.op === 'chiedi').domanda = 42; })],
    ['domanda null', muta((ir) => {
      istruzioni(ir).find((i) => i.op === 'chiedi').domanda = null; })],
    ['domanda oggetto', muta((ir) => {
      istruzioni(ir).find((i) => i.op === 'chiedi').domanda = {}; })],
    ['domanda con NUL', muta((ir) => {
      istruzioni(ir).find((i) => i.op === 'chiedi').domanda = 'a\0b'; })],
    ['costante testo con NUL', muta((ir) => {
      istruzioni(ir).find((i) => i.op === 'costante' && i.tipo === 'testo')
        .valore = 'a\0b'; })],
    ['costante testo con surrogato solitario', muta((ir) => {
      istruzioni(ir).find((i) => i.op === 'costante' && i.tipo === 'testo')
        .valore = 'a\ud800b'; })],
    ['temporaneo risultato iniettabile', muta((ir) => {
      istruzioni(ir).find((i) => i.risultato).risultato = '%t1; evil()'; })],
    ['temporaneo operando con newline', muta((ir) => {
      istruzioni(ir).find((i) => i.operandi.length).operandi[0] =
        '%t1\nsystem("id")'; })],
    ['blocco con nome iniettabile', muta((ir, principale) => {
      principale.blocchi[1].nome = 'b; evil'; })],
    ['destinazione salto iniettabile', muta((ir, principale) => {
      principale.blocchi[0].terminatore.vero = 'b; evil'; })],
    ['span riga stringa con newline', muta((ir) => {
      istruzioni(ir)[0].span = { riga: '1\nsystem("id")', colonna: 1 }; })],
    ['span colonna negativa', muta((ir) => {
      istruzioni(ir)[0].span = { riga: 1, colonna: -1 }; })],
    ['span nomeFile non testo', muta((ir) => {
      istruzioni(ir)[0].span = { riga: 1, colonna: 1, nomeFile: 42 }; })],
    ['span terminatore riga frazionaria', muta((ir, principale) => {
      principale.blocchi[0].terminatore.span = { riga: 1.5, colonna: 1 }; })],
  ];
  for (const [nome, ir] of casi) {
    assert.throws(() => verificaIR(ir),
      (e) => e instanceof ErroreDante && /IR non valida:/.test(e.message), nome);
    assert.throws(() => generaCDaIR(ir),
      (e) => e instanceof ErroreDante, nome + ' (backend)');
  }
  // getter ostile che lancia un Error generico: ErroreDante italiano
  const ostile = muta(() => {});
  Object.defineProperty(ostile, 'funzioni', {
    get() { throw new Error('boom generico'); },
  });
  assert.throws(() => verificaIR(ostile),
    (e) => e instanceof ErroreDante && /IR non valida:/.test(e.message) &&
      !/boom/.test(e.message));
  // domanda assente (undefined) resta valida e genera dante_chiedi("")
  const senzaDomanda = muta((ir) => {
    delete istruzioni(ir).find((i) => i.op === 'chiedi').domanda; });
  assert.strictEqual(verificaIR(senzaDomanda), true);
  assert.ok(generaCDaIR(senzaDomanda).includes('dante_chiedi("")'));
  // nomeFile ostile nelle opzioni del backend
  assert.throws(() => generaCDaIR(generaIR(codice), { nomeFile: 42 }),
    (e) => e instanceof ErroreDante);
});
// A9 (1.1.1): il restringimento forse attraversa "altrimenti se" e
// "altrimenti" (negazione di tutte le condizioni precedenti)
prova('A9: altrimenti se restringe forse', () => {
  const codice = (x) => `x: forse numero = ${x}\n` +
    'se x == niente { scrivi "assente" } altrimenti se x > 5 { scrivi "grande", x + 1 } ' +
    'altrimenti { scrivi "piccolo", x + 1 }';
  assert.deepStrictEqual(esegui(codice('niente')), ['assente']);
  assert.deepStrictEqual(esegui(codice('7')), ['grande 8']);
  assert.deepStrictEqual(esegui(codice('3')), ['piccolo 4']);
  assert.ok(generaC(codice('7')).includes('int main'));
  // catena più lunga e condizione composta con e
  assert.deepStrictEqual(esegui(
    'x: forse numero = 7\nse x == niente { scrivi 0 } altrimenti se x > 10 { scrivi 1 } ' +
    'altrimenti se x > 5 e x < 10 { scrivi x } altrimenti { scrivi 2 }'), ['7']);
});
prova('A9: negativi, riassegnazione invalida il restringimento', () => {
  // nel ramo dove x è niente non si può usarlo come numero
  assert.throws(() => esegui(
    'x: forse numero = niente\nse x != niente { scrivi x } altrimenti se x > 5 { scrivi x }'),
    /potrebbe essere niente/);
  // riassegnare niente dentro il ramo ristretto torna forse
  assert.throws(() => esegui(
    'x: forse numero = 7\nse x == niente { scrivi 0 } altrimenti { x = niente\nscrivi x + 1 }'),
    /potrebbe essere niente/);
  // riassegnazione nel primo ramo non invalida gli altri rami
  assert.deepStrictEqual(esegui(
    'x: forse numero = 7\nse x == niente { x = 1\nscrivi x } altrimenti se x > 5 { scrivi x + 1 }'),
    ['8']);
});
// A10 (1.1.1): identificatori Unicode (greco, NFD normalizzato NFC),
// carattere invalido con codepoint e senza invisibili nel messaggio
prova('A10: nomi greci e NFD accettati, stesso nome NFC/NFD', () => {
  assert.deepStrictEqual(esegui('α = 2\nβ = 3\nscrivi α + β'), ['5']);
  assert.deepStrictEqual(esegui('funzione Δ(n: numero) -> numero { restituisci n * 2 }\nscrivi Δ(21)'), ['42']);
  const nfd = 'citta\u0300 = "Roma"\nscrivi città';
  assert.deepStrictEqual(esegui(nfd), ['Roma']);
  assert.deepStrictEqual(esegui('città = "Roma"\nscrivi citta\u0300'), ['Roma']);
  assert.ok(generaC('α = 2\nscrivi α').includes('int main'));
});
prova('A10: carattere invalido con codepoint, niente invisibili', () => {
  assert.throws(() => esegui('x = 1 \u0301'), /carattere non riconosciuto \(U\+0301\)/);
  assert.throws(() => esegui('scrivi \u{1F600}'), /carattere non riconosciuto: "\u{1F600}" \(U\+1F600\)/u);
  assert.throws(() => esegui('x = 1 $ 2'), /carattere non riconosciuto: "\$" \(U\+0024\)/);
});
// A11 (1.1.1): codici diagnostica per classe, posizione sull'argomento,
// messaggi senza token interni (FINE_RIGA/FINE)
prova('A11: codici diagnostica per classe', () => {
  const codiceDi = (codice) => {
    try { esegui(codice); } catch (e) { return e.codice; }
    throw new Error('nessun errore per: ' + codice);
  };
  assert.strictEqual(codiceDi('se vero scrivi 1'), 'dante.sintassi');
  assert.strictEqual(codiceDi('x = "non chiuso'), 'dante.sintassi');
  assert.strictEqual(codiceDi('x: numero = "a"'), 'dante.tipo');
  assert.strictEqual(codiceDi('scrivi pippo'), 'dante.nome-non-definito');
  assert.strictEqual(codiceDi('scrivi pippo()'), 'dante.nome-non-definito');
  assert.strictEqual(codiceDi('x: pippo = 5'), 'dante.nome-non-definito');
  assert.strictEqual(codiceDi('x = 1 / 0'), 'dante.errore');
  assert.throws(() => verificaIR(null),
    (e) => e.codice === 'dante.ir-non-valida');
});
prova('A11: errore argomento posizionato sull\'argomento', () => {
  assert.throws(
    () => esegui('funzione doppio(n: numero) -> numero { restituisci n * 2 }\nscrivi doppio("due")'),
    /Riga 2, colonna 15: argomento 1 di "doppio": serve numero, hai dato testo/);
  assert.throws(() => esegui('scrivi lunghezza(5)'),
    /Riga 1, colonna 18: lunghezza\(\) vuole/);
  assert.throws(() => esegui('x = [1]\naggiungi(x, "due")'),
    /Riga 2, colonna 13: la lista è di tipo/);
});
prova('A11: niente token interni nei messaggi di sintassi', () => {
  assert.throws(() => esegui('scrivi 1 +\nscrivi 2'),
    (e) => /non mi aspettavo la fine della riga qui/.test(e.message) &&
      !/FINE_RIGA|FINE/.test(e.message));
  assert.throws(() => esegui('funzione f('),
    (e) => !/FINE_RIGA|FINE/.test(e.message));
});
// A13 (1.1.1): chiavi duplicate, escape veri, letterale enorme
prova('A13: chiave letterale duplicata è errore statico', () => {
  assert.throws(() => esegui('d = {"a": 1, "a": 2}'),
    /Riga 1, colonna 14: chiave duplicata nel dizionario: "a"/);
  assert.throws(() => esegui('d = {1: "uno", 1: "due"}'), /chiave duplicata/);
  assert.throws(() => esegui('d = {vero: 1, vero: 2}'), /chiave duplicata/);
  // chiavi calcolate duplicate: runtime, sostituisce come prima
  assert.deepStrictEqual(esegui('k = "a"\nd = {k: 1}\nd[k] = 2\nscrivi d'), ['{a: 2}']);
});
prova('A13: escape veri e escape ignoti rifiutati', () => {
  assert.deepStrictEqual(esegui('scrivi lunghezza("a\\rb"), lunghezza("a\\tb"), "a\\\\b", "a\\"b"'),
    ['3 3 a\\b a"b']);
  assert.throws(() => esegui('scrivi "a\\xb"'),
    /Riga 1, colonna 10: escape non riconosciuto "\\x"/);
  assert.throws(() => esegui('scrivi "a\\0b"'), /escape non riconosciuto "\\0"/);
});
prova('lexer: CR grezzo in un letterale testo è a capo come LF', () => {
  assert.throws(() => esegui('scrivi "a\rb"'), /testo non chiuso/);
  assert.throws(() => esegui('scrivi "a\r\nb"'), /testo non chiuso/);
  assert.throws(() => esegui('scrivi "a\nb"'), /testo non chiuso/);
  // l'escape \r resta il modo per scrivere un CR nel testo
  assert.deepStrictEqual(esegui('scrivi lunghezza("a\\rb")'), ['3']);
});
prova('A13: letterale oltre il massimo double è errore statico', () => {
  assert.throws(() => esegui('x = ' + '9'.repeat(400)),
    /Riga 1, colonna 5: numero troppo grande/);
  assert.deepStrictEqual(esegui('scrivi 1000000000000000000000'), ['1e+21']);
});
// A14 (1.1.1): generics rimandati detti, CR solo, virgola finale, %=
prova('A14: generics rifiutati dicendo che sono rimandati', () => {
  for (const codice of [
    'funzione primo[T](l: lista[T]) -> T { restituisci l[0] }',
    'struttura Scatola[T] { valore: T }',
    'enumerazione Esito[T] { Ok(T) }',
    'x: Scatola[numero] = niente',
  ])
    assert.throws(() => esegui(codice), /tipi generici definiti dall'utente.*sono rimandati/);
});
prova('A14: CR solo come fine riga, CRLF invariato', () => {
  assert.deepStrictEqual(esegui('x = 1\rscrivi x + 1\r'), ['2']);
  assert.deepStrictEqual(esegui('# commento\rx = 2\rscrivi x'), ['2']);
  assert.deepStrictEqual(esegui('x = 1\r\nscrivi x + 1\r\n'), ['2']);
  assert.throws(() => esegui('x = 1\rscrivi pippo'), /Riga 2, colonna 8/);
});
prova('A14: virgola finale e operatore %=', () => {
  assert.deepStrictEqual(esegui(
    'x = [1, 2,]\nd = {"a": 1,}\nfunzione f(a: numero,) -> numero { restituisci a }\n' +
    'scrivi x, d, f(3,)'), ['[1, 2] {a: 1} 3']);
  assert.deepStrictEqual(esegui('x = 10\nx %= 3\nscrivi x'), ['1']);
  assert.deepStrictEqual(esegui('l = [10]\nl[0] %= 4\nscrivi l'), ['[2]']);
  assert.ok(generaC('x = 10\nx %= 3\nscrivi x').includes('int main'));
});
prova('N1: dominio ordinabile di _ordina validato al legame', () => {
  assert.throws(() => esegui('x = []\n_ordina(x)\naggiungi(x, vero)'),
    /"ordina" ordina liste di numeri o di testi, non booleano/);
  assert.deepStrictEqual(esegui('x = []\naggiungi(x, 2)\naggiungi(x, 1)\nscrivi _ordina(x)'), ['[1, 2]']);
});

// ---------- Milestone D: alias moduli, ri-esportazione, leak privati ----------
prova('D alias: qualificati, collisione massimo evitata, tipi annotati', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-alias-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.dante'), [
      'pubblica funzione massimo(x: numero, y: numero) -> numero { restituisci x }',
      'pubblica struttura Punto { x: numero',
      '    y: numero }',
      'pubblica enumerazione Colore { Rosso',
      '    Verde(numero) }',
      'pubblica costante LIMITE = 10',
      'pubblica contatore = 1',
    ].join('\n'));
    fs.writeFileSync(path.join(dir, 'b.dante'),
      'pubblica funzione massimo(x: numero, y: numero) -> numero { restituisci y }\n' +
      'pubblica costante LIMITE = 20\n');
    const principale = path.join(dir, 'principale.dante');
    assert.deepStrictEqual(eseguiDante([
      'importa "a.dante" come a',
      'importa "b.dante" come b',
      'p: a.Punto = a.Punto(x: 3, y: 4)',
      'c: a.Colore = a.Colore.Verde(5)',
      'a.contatore += 1',
      'scrivi a.massimo(1, 2), b.massimo(1, 2), a.LIMITE, b.LIMITE, p.x, a.contatore',
      'scegli c { caso a.Colore.Rosso { scrivi 0 } caso a.Colore.Verde(v) { scrivi v } }',
    ].join('\n'), { nomeFile: principale }), ['1 2 10 20 3 2', '5']);
    // i nomi alias non entrano nello spazio piatto
    assert.throws(() => eseguiDante(
      'importa "a.dante" come a\nscrivi massimo(1, 2)', { nomeFile: principale }),
      /la funzione "massimo" non esiste/);
    // costante qualificata non riassegnabile; alias duplicato/conflitto
    assert.throws(() => eseguiDante(
      'importa "a.dante" come a\na.LIMITE = 3', { nomeFile: principale }),
      /"a\.LIMITE" è una costante/);
    assert.throws(() => eseguiDante(
      'importa "a.dante" come a\nimporta "b.dante" come a', { nomeFile: principale }),
      /alias "a" duplicato/);
    assert.throws(() => eseguiDante(
      'importa "a.dante" come massimo\nmassimo = 3\nscrivi massimo.LIMITE',
      { nomeFile: principale }), /alias "massimo" collide/);
    // import piatto invariato, collisione piatta resta errore
    assert.deepStrictEqual(eseguiDante(
      'importa "a.dante"\nscrivi massimo(1, 2), LIMITE', { nomeFile: principale }),
      ['1 10']);
    assert.throws(() => eseguiDante(
      'importa "a.dante"\nimporta "b.dante"\nscrivi massimo(1, 2)',
      { nomeFile: principale }), /esportato da due moduli/);
    // std con alias (anche alias "testo", nome riservato come funzione)
    assert.deepStrictEqual(eseguiDante(
      'importa "std/matematica.dante" come matematica\n' +
      'importa "std/testo.dante" come testo\n' +
      'scrivi matematica.massimo(3, 7), testo.maiuscolo("ciao"), testo(42)',
      { nomeFile: principale }), ['7 CIAO 42']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
prova('D leak: tipo/funzione/variabile privati non nominabili indovinando il prefisso', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-leak-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.dante'), [
      'struttura Segreto { x: numero }',
      'enumerazione Nascosto { Uno }',
      'funzione segreta() -> numero { restituisci 9 }',
      'segreto_valore = 9',
      'pubblica funzione pubblica_f() -> numero { restituisci 2 }',
    ].join('\n'));
    const principale = path.join(dir, 'principale.dante');
    for (const codice of [
      'importa "a.dante"\nx: lista[a.Segreto] = []\nscrivi lunghezza(x)',
      'importa "a.dante"\nx: forse a.Segreto = niente\nscrivi x',
      'importa "a.dante" come a\nx: a.Segreto = a.Segreto(x: 1)',
      'importa "a.dante"\nscrivi a.segreta()',
      'importa "a.dante" come a\nscrivi a.segreta()',
      'importa "a.dante"\nscrivi a.segreto_valore',
      'importa "a.dante"\nscrivi a.Nascosto.Uno',
      'importa "a.dante"\nscrivi segreta()',
    ])
      assert.throws(() => eseguiDante(codice, { nomeFile: principale }),
        /è privata in a\.dante/, codice);
    // qualificato su nome che non è un alias dichiarato
    assert.throws(() => eseguiDante(
      'importa "a.dante"\nscrivi a.pubblica_f()', { nomeFile: principale }),
      /"a" non è un alias di modulo dichiarato/);
    assert.throws(() => eseguiDante(
      'scrivi pippo.f()', { nomeFile: principale }),
      /"pippo" non è un alias di modulo dichiarato/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
prova('D ri-esportazione: pubblica importa piatto e come namespace', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-riesporta-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.dante'),
      'pubblica funzione massimo(x: numero, y: numero) -> numero { restituisci x }\n' +
      'pubblica struttura Punto { x: numero }\n');
    fs.writeFileSync(path.join(dir, 'b.dante'),
      'pubblica funzione massimo(x: numero, y: numero) -> numero { restituisci y }\n');
    fs.writeFileSync(path.join(dir, 'facciata.dante'),
      'pubblica importa "a.dante"\npubblica importa "b.dante" come b\n');
    const principale = path.join(dir, 'principale.dante');
    assert.deepStrictEqual(eseguiDante(
      'importa "facciata.dante" come f\np: f.Punto = f.Punto(x: 1)\n' +
      'scrivi f.massimo(1, 2), f.b.massimo(1, 2), p.x',
      { nomeFile: principale }), ['1 2 1']);
    assert.deepStrictEqual(eseguiDante(
      'importa "facciata.dante"\nscrivi massimo(1, 2), b.massimo(1, 2)',
      { nomeFile: principale }), ['1 2']);
    // transitivo piatto invariato; alias incapsula le dipendenze piatte
    fs.writeFileSync(path.join(dir, 'base.dante'),
      'pubblica funzione valore() -> numero { restituisci 7 }\n');
    fs.writeFileSync(path.join(dir, 'mezzo.dante'),
      'importa "base.dante"\npubblica funzione doppio() -> numero { restituisci valore() * 2 }\n');
    fs.writeFileSync(path.join(dir, 'altro.dante'),
      'pubblica funzione valore() -> numero { restituisci 99 }\n');
    assert.deepStrictEqual(eseguiDante(
      'importa "mezzo.dante"\nscrivi doppio(), valore()', { nomeFile: principale }),
      ['14 7']);
    assert.deepStrictEqual(eseguiDante(
      'importa "mezzo.dante" come m\nimporta "altro.dante"\nscrivi m.doppio(), valore()',
      { nomeFile: principale }), ['14 99']);
    // locale omonima di una globale dichiarata dopo la funzione: lecita
    assert.deepStrictEqual(eseguiDante(
      'funzione f() -> numero { valore = 1\n    restituisci valore }\n' +
      'valore = 2\nscrivi f(), valore'), ['1 2']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- Milestone D: costanti contestuali ----------
prova('D costanti: globale, locale, annotata, contenuto mutabile', () => {
  assert.deepStrictEqual(esegui([
    'costante LIMITE = 100',
    'costante nome: testo = "Tushi"',
    'costante voti = []',
    'aggiungi(voti, 30)',
    'voti[0] += 1',
    'funzione leggi() -> numero { restituisci LIMITE }',
    'funzione locale() -> numero { costante x = 4\n restituisci x }',
    'scrivi LIMITE, nome, voti, leggi(), locale()',
  ].join('\n')), ['100 Tushi [31] 100 4']);
  // forse costante si restringe come una variabile
  assert.deepStrictEqual(esegui(
    'costante x: forse numero = 7\nse x != niente { scrivi x + 1 }'), ['8']);
  // parametro omonimo di una costante globale la nasconde (riassegnabile)
  assert.deepStrictEqual(esegui([
    'costante base = 10',
    'funzione ombra(base: numero) -> numero { base += 1\n restituisci base }',
    'scrivi ombra(3), base',
  ].join('\n')), ['4 10']);
});
prova('D costanti: riassegnazione, +=, per, cattura, ridichiarazione rifiutati', () => {
  for (const codice of [
    'costante x = 1\nx = 2',
    'costante x = 1\nx += 1',
    'costante x = 1\nper x in [2] { scrivi x }',
    'costante v = 1\nscegli successo(2) { caso successo(v) { scrivi v } caso errore(m) { scrivi m } }',
    'costante x = 1\nfunzione f() { x = 2 }',
    'funzione f() { costante x = 1\n x = 2 }',
  ])
    assert.throws(() => esegui(codice), /è una costante:/, codice);
  assert.throws(() => esegui('costante x = 1\ncostante x = 2'),
    /esiste già: una costante si dichiara una volta sola/);
  assert.throws(() => esegui('x = 1\ncostante x = 2'), /esiste già/);
});
prova('D costanti: "costante" resta un nome lecito dove lo era', () => {
  assert.deepStrictEqual(esegui('costante = 5\ncostante += 1\nscrivi costante'), ['6']);
  assert.deepStrictEqual(esegui(
    'funzione costante() -> numero { restituisci 3 }\nscrivi costante()'), ['3']);
  assert.deepStrictEqual(esegui('costante: numero = 5\nscrivi costante'), ['5']);
  assert.deepStrictEqual(esegui('costante costante = 5\nscrivi costante'), ['5']);
});

// ---------- conformità interprete <-> nativo ----------
const conformita = require('./conformita.js').eseguiConformita();
for (const fallito of conformita.falliti) console.error('FAIL conformità', fallito);
assert.strictEqual(conformita.falliti.length, 0, 'conformità interprete/nativo');
passati += conformita.passati; saltati += conformita.saltati;
console.log(conformita.saltati
  ? `PASS conformità interprete/golden (${conformita.passati} programmi, nativo SKIP senza cc)`
  : `PASS conformità interprete <-> nativo (${conformita.passati} programmi)`);

// ---------- 0.5: memoria (sanitizer, allocazioni, cicli) ----------
const memoria = spawnSync('node', [path.join(__dirname, 'memoria.js')], { encoding: 'utf8' });
process.stdout.write(memoria.stdout || '');
if (memoria.stderr) process.stderr.write(memoria.stderr);
assert.strictEqual(memoria.status, 0, 'test di memoria/sanitizer');
const conteggioMemoria = /memoria: (\d+) PASS, \d+ FAIL, (\d+) SKIP/.exec(memoria.stdout || '');
passati += conteggioMemoria ? Number(conteggioMemoria[1]) : 0;
saltati += conteggioMemoria ? Number(conteggioMemoria[2]) : 0;

// ---------- Dante Systems: freestanding x86_64-none (M1) ----------
// Spawn come memoria: conteggi PASS/SKIP sommati alla suite. Senza
// qemu/toolchain le prove boot sono SKIP disaggregati e dichiarati,
// mai PASS; il job CI sistemi (ubuntu+qemu) ha gate 0 SKIP.
const sistemi = spawnSync('node', [path.join(__dirname, 'sistemi.js')], { encoding: 'utf8' });
process.stdout.write(sistemi.stdout || '');
if (sistemi.stderr) process.stderr.write(sistemi.stderr);
assert.strictEqual(sistemi.status, 0, 'test Dante Systems freestanding');
const conteggioSistemi = /sistemi: (\d+) PASS, \d+ FAIL, (\d+) SKIP/.exec(sistemi.stdout || '');
assert.ok(conteggioSistemi, 'conteggio sistemi presente nell\'output');
passati += Number(conteggioSistemi[1]);
saltati += Number(conteggioSistemi[2]);

// ---------- 0.7: esperienza sviluppatore (CLI/formatter/linter/LSP/debug) ----------
const strumenti = require('./strumenti.js').eseguiStrumenti();
passati += strumenti.passati; saltati += strumenti.saltati;
console.log('PASS strumenti 0.7 (CLI, formatter, linter, diagnostica, LSP, debug)');

// ---------- 0.8: ecosistema (libreria standard, progetti, tutorial) ----------
const ecosistema = require('./ecosistema.js').eseguiEcosistema();
passati += ecosistema.passati; saltati += ecosistema.saltati;
console.log('PASS ecosistema 0.8 (libreria standard, pacchetti, tutorial)');

// ---------- 1.0: stabilita' (versioni, API congelate, installazione, release) ----------
const stabilita = require('./stabilita.js').eseguiStabilita();
passati += stabilita.passati; saltati += stabilita.saltati;
console.log('PASS stabilita 1.0 (versioni, API, installazione, release deterministica)');

// ---------- progetti realistici e fuzz (testing professionale) ----------
// 5 progetti in esempi/progetti/ con golden ed effetti su file, più
// fuzz ridotto: 12 programmi differenziali (uno per template) e 500
// mutazioni parser/tipi. Il fuzz completo (200 casi) è a mano:
// node test/fuzz.js (o npm run fuzz).
const progetti = require('./progetti.js').eseguiProgetti();
for (const fallito of progetti.falliti) console.error('FAIL progetti', fallito);
assert.strictEqual(progetti.falliti.length, 0, 'progetti realistici');
passati += progetti.passati; saltati += progetti.saltati;
console.log(progetti.saltati
  ? `PASS progetti realistici (${progetti.passati} casi, nativo SKIP senza cc)`
  : `PASS progetti realistici interprete <-> nativo (${progetti.passati} casi, effetti inclusi)`);
const fuzz = require('./fuzz.js').eseguiFuzz({ casiDifferenziali: 12, casiParser: 500 });
for (const fallito of fuzz.falliti) console.error('FAIL fuzz', fallito);
assert.strictEqual(fuzz.falliti.length, 0, 'fuzz differenziale/parser');
passati += fuzz.passati; saltati += fuzz.saltati;
console.log(`PASS fuzz ridotto (${fuzz.differenziale.passati} differenziali, ${fuzz.parser.casi} mutazioni parser, 0 crash)`);

console.log(`\n${passati} test PASS, 0 FAIL, ${saltati} SKIP`);

'use strict';
// Test 0.7 esperienza sviluppatore: CLI stabile + compatibilità, formatter
// (idempotente, preserva semantica e commenti), linter, diagnostica JSON,
// LSP (in processo e via JSON-RPC scriptato su stdio), debug -g/#line e
// traccia interprete.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  eseguiDante, formattaDante, analizzaDante, creaServerLSP, generaC, percorsoDaUri,
} = require('../dante.js');

const RADICE = path.join(__dirname, '..');
const DANTE = path.join(RADICE, 'dante.js');
const haCC = !spawnSync(process.env.DANTE_CC || process.env.CC || 'cc', ['--version']).error;
const EST_EXE = process.platform === 'win32' ? '.exe' : '';
let passati = 0;
let saltati = 0;
function prova(nome, fn) {
  let esito;
  try { esito = fn(); } catch (e) { console.error('FAIL', nome); throw e; }
  // F-05: uno SKIP non è un PASS e non deve gonfiare i conteggi
  if (esito === 'SKIP') { saltati++; console.log('SKIP', nome); return; }
  passati++; console.log('PASS', nome);
}
function cli(argomenti, opzioni = {}) {
  return spawnSync('node', [DANTE, ...argomenti],
    { encoding: 'utf8', timeout: 30000, ...opzioni });
}
function dirTemp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dante-strumenti-')); }

function eseguiStrumenti() {
  passati = 0;
  saltati = 0;

  // ---------- CLI: sottocomandi e compatibilità 0.6 ----------
  prova('cli: versione e --versione', () => {
    assert.strictEqual(cli(['versione']).stdout.trim(), 'Dante 1.1.0');
    assert.strictEqual(cli(['--versione']).stdout.trim(), 'Dante 1.1.0');
    assert.strictEqual(cli(['-v']).status, 0);
  });
  prova('cli: aiuto elenca i sottocomandi', () => {
    const r = cli(['--aiuto']);
    assert.strictEqual(r.status, 0);
    for (const comando of ['controlla', 'esegui', 'costruisci', 'testa',
      'formatta', 'analizza', 'nuovo', 'installa', 'lsp'])
      assert.ok(r.stdout.includes(comando), comando);
  });
  prova('cli: esegui, file diretto, controlla e --controlla', () => {
    const spesa = path.join(RADICE, 'esempi', 'spesa.dante');
    assert.ok(cli(['esegui', spesa]).stdout.includes('Devi comprare'));
    assert.ok(cli([spesa]).stdout.includes('Devi comprare'));
    assert.strictEqual(cli(['controlla', spesa]).status, 0);
    assert.strictEqual(cli(['--controlla', spesa]).status, 0);
  });
  prova('cli: ir e --ir', () => {
    const fib = path.join(RADICE, 'esempi', 'fibonacci.dante');
    assert.ok(cli(['ir', fib]).stdout.includes('funzione fib'));
    assert.ok(cli(['--ir', fib]).stdout.includes('funzione fib'));
  });
  prova('cli: costruisci e --compila producono eseguibili', () => {
    if (!haCC) { console.log('   SKIP nativo: cc non disponibile'); return 'SKIP'; }
    const dir = dirTemp();
    try {
      const sorgente = path.join(dir, 'ciao.dante');
      fs.writeFileSync(sorgente, 'scrivi "ciao nativo"\n');
      const exe1 = path.join(dir, 'ciao1' + EST_EXE);
      assert.strictEqual(cli(['costruisci', sorgente, exe1]).status, 0);
      assert.strictEqual(spawnSync(exe1, [], { encoding: 'utf8' }).stdout, 'ciao nativo\n');
      const exe2 = path.join(dir, 'ciao2' + EST_EXE);
      assert.strictEqual(cli(['--compila', sorgente, exe2]).status, 0);
      assert.strictEqual(spawnSync(exe2, [], { encoding: 'utf8' }).stdout, 'ciao nativo\n');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('cli: codici di uscita uso/file/errore', () => {
    assert.strictEqual(cli(['comando-sconosciuto']).status, 2);
    assert.strictEqual(cli(['esegui', '/mai/esistito.dante']).status, 2);
    const dir = dirTemp();
    try {
      const rotto = path.join(dir, 'rotto.dante');
      fs.writeFileSync(rotto, 'scrivi pippo\n');
      assert.strictEqual(cli(['controlla', rotto]).status, 1);
      assert.strictEqual(cli(['esegui', rotto]).status, 1);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('cli: diagnostica JSON controlla ok/errore', () => {
    const dir = dirTemp();
    try {
      const ok = path.join(dir, 'ok.dante');
      fs.writeFileSync(ok, 'x = 1\nscrivi x\n');
      const rOk = cli(['controlla', '--json', ok]);
      assert.strictEqual(rOk.status, 0);
      assert.deepStrictEqual(JSON.parse(rOk.stdout), { ok: true, diagnostiche: [] });
      const rotto = path.join(dir, 'rotto.dante');
      fs.writeFileSync(rotto, 'scrivi pippo\n');
      const r = cli(['controlla', '--json', rotto]);
      assert.strictEqual(r.status, 1);
      const json = JSON.parse(r.stdout);
      assert.strictEqual(json.ok, false);
      assert.deepStrictEqual(
        Object.keys(json.diagnostiche[0]).sort(),
        ['codice', 'colonna', 'file', 'messaggio', 'riga', 'severita']);
      assert.strictEqual(json.diagnostiche[0].severita, 'errore');
      assert.strictEqual(json.diagnostiche[0].riga, 1);
      assert.strictEqual(json.diagnostiche[0].colonna, 8);
      assert.ok(json.diagnostiche[0].messaggio.includes('pippo'));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('cli: --traccia su stderr, output pulito su stdout', () => {
    const r = cli(['esegui', '--traccia', path.join(RADICE, 'esempi', 'spesa.dante')]);
    assert.strictEqual(r.status, 0);
    assert.ok(r.stdout.includes('Devi comprare'));
    assert.ok(!r.stdout.includes('[traccia]'));
    assert.ok(r.stderr.includes('[traccia]') && r.stderr.includes('scrivi'));
  });
  prova('cli: costruisci --debug ha simboli e #line Dante', () => {
    if (!haCC) { console.log('   SKIP nativo: cc non disponibile'); return 'SKIP'; }
    const dir = dirTemp();
    try {
      const sorgente = path.join(dir, 'debug.dante');
      fs.writeFileSync(sorgente, 'x = 40\nscrivi x + 2\n');
      const exe = path.join(dir, 'debug-bin' + EST_EXE);
      const r = cli(['costruisci', '--debug', sorgente, exe]);
      assert.strictEqual(r.status, 0, r.stderr);
      assert.strictEqual(spawnSync(exe, [], { encoding: 'utf8' }).stdout, '42\n');
      const c = fs.readFileSync(exe + '.c', 'utf8');
      assert.ok(c.includes('#line 2'), 'manca #line verso il sorgente Dante');
      assert.ok(c.includes('debug.dante'));
      // simboli di debug nel binario (readelf o nm, se disponibili)
      const readelf = spawnSync('readelf', ['-S', exe], { encoding: 'utf8' });
      if (!readelf.error)
        assert.ok(readelf.stdout.includes('.debug_info'), 'manca .debug_info');
      else {
        const nm = spawnSync('nm', [exe], { encoding: 'utf8' });
        if (!nm.error) assert.ok(nm.stdout.includes('dante_principale'));
      }
      // senza --debug niente #line (C deterministico come prima)
      assert.ok(!generaC('scrivi 1', 'x.dante').includes('#line'));
      assert.ok(generaC('scrivi 1', 'x.dante', { debug: true }).includes('#line 1'));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  // regressioni audit 1.0.2 gruppo G1: errori runtime nativi con nome
  // file (C-11), rimuovi_file che non cancella cartelle (C-10/D-01),
  // aspetta(Infinity) errore coerente (B4)
  prova('cli: errori runtime nativi con nome file (principale, modulo, stdlib)', () => {
    if (!haCC) { console.log('   SKIP nativo: cc non disponibile'); return 'SKIP'; }
    const dir = dirTemp();
    try {
      const casi = [
        ['principale.dante', 'scrivi "prima"\nx = 1 / 0\n', null],
        ['usa-modulo.dante', 'importa "modulo.dante"\nscrivi esplodi()\n',
          ['modulo.dante', 'pubblica funzione esplodi() -> numero { restituisci 1 / 0 }\n']],
        ['usa-stdlib.dante', 'importa "std/testo.dante"\nscrivi dividi("abc", "")\n', null],
      ];
      for (const [nome, sorgente, modulo] of casi) {
        if (modulo) fs.writeFileSync(path.join(dir, modulo[0]), modulo[1]);
        const file = path.join(dir, nome);
        fs.writeFileSync(file, sorgente);
        const interprete = cli(['esegui', file]);
        const exe = path.join(dir, nome.replace('.dante', '') + EST_EXE);
        assert.strictEqual(cli(['costruisci', file, exe]).status, 0);
        const nativo = spawnSync(exe, [], { encoding: 'utf8' });
        assert.strictEqual(interprete.status, 1, nome);
        assert.strictEqual(nativo.status, 1, nome);
        assert.strictEqual(nativo.stdout, interprete.stdout, nome);
        assert.strictEqual(nativo.stderr.replace(/\r\n/g, '\n'), interprete.stderr, nome);
        assert.ok(/\.dante:\d+:\d+:/.test(nativo.stderr),
          `${nome}: manca file:riga:colonna in ${nativo.stderr}`);
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('cli: rimuovi_file non cancella cartelle, rimuove file e collegamenti', () => {
    if (!haCC) { console.log('   SKIP nativo: cc non disponibile'); return 'SKIP'; }
    const dir = dirTemp();
    try {
      const sorgente = [
        'importa "std/file.dante"',
        'scrivi rimuovi_file("cartella-vuota"), esiste("cartella-vuota")',
        'scrivi rimuovi_file("file.txt"), esiste("file.txt")',
      ].join('\n') + '\n';
      const file = path.join(dir, 'rimuovi.dante');
      fs.writeFileSync(file, sorgente);
      const exe = path.join(dir, 'rimuovi' + EST_EXE);
      assert.strictEqual(cli(['costruisci', file, exe]).status, 0);
      const prepara = () => {
        fs.mkdirSync(path.join(dir, 'cartella-vuota'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'file.txt'), 'x');
      };
      prepara();
      const interprete = cli(['esegui', file], { cwd: dir });
      assert.ok(fs.existsSync(path.join(dir, 'cartella-vuota')),
        'interprete: cartella cancellata');
      prepara();
      const nativo = spawnSync(exe, [], { encoding: 'utf8', cwd: dir });
      assert.ok(fs.existsSync(path.join(dir, 'cartella-vuota')),
        'nativo: cartella cancellata');
      assert.strictEqual(nativo.stdout, interprete.stdout);
      assert.ok(nativo.stdout.includes('errore: non riesco a rimuovere il file "cartella-vuota" vero'));
      // collegamento a una cartella: si rimuove il collegamento, non la cartella
      let collegamento = process.platform !== 'win32'; // junction Windows: NOT TESTED
      try {
        fs.symlinkSync(path.join(dir, 'cartella-vuota'),
          path.join(dir, 'collegamento'), 'junction');
      } catch { collegamento = false; }
      if (collegamento) {
        const sorgenteLink = 'importa "std/file.dante"\n' +
          'scrivi rimuovi_file("collegamento"), esiste("collegamento"), esiste("cartella-vuota")\n';
        fs.writeFileSync(file, sorgenteLink);
        const exeLink = path.join(dir, 'rimuovi-link' + EST_EXE);
        assert.strictEqual(cli(['costruisci', file, exeLink]).status, 0);
        const interpLink = cli(['esegui', file], { cwd: dir });
        fs.symlinkSync(path.join(dir, 'cartella-vuota'),
          path.join(dir, 'collegamento'), 'junction');
        const nativoLink = spawnSync(exeLink, [], { encoding: 'utf8', cwd: dir });
        assert.strictEqual(nativoLink.stdout, interpLink.stdout);
        assert.strictEqual(nativoLink.stdout, 'vero falso vero\n');
        assert.ok(fs.existsSync(path.join(dir, 'cartella-vuota')));
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('cli: aspetta(Infinity) errore identico nei due motori', () => {
    if (!haCC) { console.log('   SKIP nativo: cc non disponibile'); return 'SKIP'; }
    const dir = dirTemp();
    try {
      const file = path.join(dir, 'aspetta.dante');
      fs.writeFileSync(file,
        'importa "std/tempo.dante"\naspetta(numero("inf"))\nscrivi "mai"\n');
      const interprete = cli(['esegui', file]);
      const exe = path.join(dir, 'aspetta' + EST_EXE);
      assert.strictEqual(cli(['costruisci', file, exe]).status, 0);
      const nativo = spawnSync(exe, [], { encoding: 'utf8', timeout: 10000 });
      assert.strictEqual(interprete.status, 1);
      assert.strictEqual(nativo.status, 1);
      assert.strictEqual(nativo.stderr.replace(/\r\n/g, '\n'), interprete.stderr);
      assert.ok(nativo.stderr.includes('aspetta() vuole un numero di secondi finito'));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('cli: nuovo crea progetto eseguibile e testabile', () => {
    const dir = dirTemp();
    try {
      const r = cli(['nuovo', 'mio-progetto'], { cwd: dir });
      assert.strictEqual(r.status, 0, r.stderr);
      const progetto = path.join(dir, 'mio-progetto');
      for (const file of ['dante.toml', 'principale.dante', 'test/prova.dante'])
        assert.ok(fs.existsSync(path.join(progetto, file)), file);
      const esegui = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(esegui.status, 0, esegui.stderr);
      assert.ok(esegui.stdout.includes('Ciao dal progetto mio-progetto'));
      const testa = cli(['testa'], { cwd: progetto });
      assert.strictEqual(testa.status, 0, testa.stdout + testa.stderr);
      assert.ok(testa.stdout.includes('PASS prova.dante'));
      // secondo nuovo sulla stessa cartella: uso sbagliato
      assert.strictEqual(cli(['nuovo', 'mio-progetto'], { cwd: dir }).status, 2);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('cli: testa con verifica fallita esce 1', () => {
    const dir = dirTemp();
    try {
      fs.mkdirSync(path.join(dir, 'test'));
      fs.writeFileSync(path.join(dir, 'dante.toml'),
        '[progetto]\nnome = "p"\ningresso = "principale.dante"\n');
      fs.writeFileSync(path.join(dir, 'principale.dante'), 'scrivi 1\n');
      fs.writeFileSync(path.join(dir, 'test', 'ok.dante'),
        'verifica(1 == 1, "ok")\n');
      fs.writeFileSync(path.join(dir, 'test', 'ko.dante'),
        'verifica(1 == 2, "uno non è due")\n');
      const r = cli(['testa'], { cwd: dir });
      assert.strictEqual(r.status, 1);
      assert.ok(r.stdout.includes('PASS ok.dante'));
      assert.ok(r.stdout.includes('FAIL ko.dante'));
      assert.ok(r.stdout.includes('verifica fallita: uno non è due'));
      assert.ok(r.stdout.includes('test: 1 PASS, 1 FAIL'));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  prova('cli D-09: argomenti/flag in eccesso o sconosciuti exit 2', () => {
    const dir = dirTemp();
    try {
      const ok = path.join(dir, 'ok.dante');
      fs.writeFileSync(ok, 'scrivi 1\n');
      const casi = [
        ['esegui', ok, 'extra'], ['esegui', ok, '--sconosciuto'],
        ['esegui', '--debug', ok], ['controlla', ok, 'extra'],
        ['controlla', '--traccia', ok], ['analizza', '--scrivi', ok],
        ['ir', ok, 'extra'], ['versione', 'extra'], ['--versione', 'extra'],
        ['aiuto', 'extra'], ['--aiuto', 'extra'], ['lsp', 'extra'],
        ['nuovo', 'a', 'b'], ['installa', dir, 'extra'],
        ['testa', dir, 'extra'], ['formatta', '--scrivi', '--verifica', ok],
        ['costruisci', ok, 'exe', 'extra'],
        ['costruisci', ok, 'exe', '--uscita', 'altro'],
        ['costruisci', ok, '--uscita'], ['costruisci', ok, '--uscita=exe'],
        ['--json'], [ok, 'extra'], ['esegui', ok, '--'],
      ];
      for (const argomenti of casi) {
        const r = cli(argomenti, { cwd: dir });
        assert.strictEqual(r.status, 2,
          `${argomenti.join(' ')}: exit ${r.status} ${r.stdout} ${r.stderr}`);
        assert.ok(r.stderr.includes('Errore:'), argomenti.join(' '));
      }
      // le forme documentate continuano a funzionare
      assert.strictEqual(cli(['esegui', '--json', ok]).status, 0);
      assert.strictEqual(cli(['esegui', ok, '--traccia']).status, 0);
      assert.strictEqual(cli([ok, '--traccia']).status, 0);
      assert.strictEqual(cli(['--controlla', '--json', ok]).status, 0);
      if (haCC) {
        assert.strictEqual(
          cli(['costruisci', ok, '--uscita', path.join(dir, 'via-uscita' + EST_EXE)]).status, 0);
        assert.strictEqual(
          cli(['costruisci', ok, '-o', path.join(dir, 'via-o' + EST_EXE)]).status, 0);
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('cli D-03: costruisci rifiuta sorgente e file esistenti', () => {
    if (!haCC) { console.log('   SKIP nativo: cc non disponibile'); return 'SKIP'; }
    const dir = dirTemp();
    try {
      const sorgente = path.join(dir, 'ok.dante');
      fs.writeFileSync(sorgente, 'scrivi 1\n');
      // uscita == sorgente: rifiuto, sorgente intatto
      let r = cli(['costruisci', sorgente, sorgente]);
      assert.strictEqual(r.status, 2, r.stderr);
      assert.ok(r.stderr.includes('rifiuto di sovrascrivere il sorgente'), r.stderr);
      assert.strictEqual(fs.readFileSync(sorgente, 'utf8'), 'scrivi 1\n');
      // eseguibile preesistente non Dante: rifiuto, contenuto intatto
      const esistente = path.join(dir, 'esistente' + EST_EXE);
      fs.writeFileSync(esistente, 'prezioso\n');
      r = cli(['costruisci', sorgente, esistente]);
      assert.strictEqual(r.status, 2, r.stderr);
      assert.strictEqual(fs.readFileSync(esistente, 'utf8'), 'prezioso\n');
      // .c scritto a mano accanto all'uscita di default: rifiuto
      fs.writeFileSync(path.join(dir, 'ok.c'), '/* mio C */\n');
      r = cli(['costruisci', sorgente], { cwd: dir });
      assert.strictEqual(r.status, 2, r.stderr);
      assert.strictEqual(fs.readFileSync(path.join(dir, 'ok.c'), 'utf8'), '/* mio C */\n');
      assert.ok(!fs.existsSync(path.join(dir, 'ok' + EST_EXE)));
      // flusso normale + ricostruzione dello stesso eseguibile Dante: ok
      const exe = path.join(dir, 'prog' + EST_EXE);
      assert.strictEqual(cli(['costruisci', sorgente, exe]).status, 0);
      fs.writeFileSync(sorgente, 'scrivi 2\n');
      assert.strictEqual(cli(['costruisci', sorgente, exe]).status, 0);
      assert.strictEqual(spawnSync(exe, [], { encoding: 'utf8' }).stdout, '2\n');
      // symlink come uscita: rifiuto, bersaglio intatto
      const bersaglio = path.join(dir, 'bersaglio.txt');
      fs.writeFileSync(bersaglio, 'intatto\n');
      const link = path.join(dir, 'link' + EST_EXE);
      try { fs.symlinkSync(bersaglio, link); } catch { /* Windows senza privilegi */ }
      if (fs.existsSync(link) && fs.lstatSync(link).isSymbolicLink()) {
        r = cli(['costruisci', sorgente, link]);
        assert.strictEqual(r.status, 2, r.stderr);
        assert.strictEqual(fs.readFileSync(bersaglio, 'utf8'), 'intatto\n');
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('cli D-11: formatta/analizza/ir non bloccati da lockfile stantio', () => {
    const dir = dirTemp();
    try {
      const dep = path.join(dir, 'dep');
      fs.mkdirSync(dep);
      fs.writeFileSync(path.join(dep, 'lib.dante'), 'pubblica funzione uno() -> numero { restituisci 1 }\n');
      fs.writeFileSync(path.join(dir, 'dante.toml'),
        '[progetto]\nnome = "p"\ningresso = "principale.dante"\n\n[dipendenze]\ndep = { percorso = "dep" }\n');
      fs.writeFileSync(path.join(dir, 'principale.dante'), 'scrivi 1\n');
      // blocco stantio (dipendenza cambiata dopo installa): esegui deve
      // fallire, formatta/analizza/ir no
      assert.strictEqual(cli(['installa', dir]).status, 0);
      fs.appendFileSync(path.join(dep, 'lib.dante'), '# cambiata\n');
      let r = cli(['esegui', path.join(dir, 'principale.dante')]);
      assert.notStrictEqual(r.status, 0, r.stdout + r.stderr);
      r = cli(['formatta', '--verifica', path.join(dir, 'principale.dante')]);
      assert.strictEqual(r.status, 0, r.stdout + r.stderr);
      r = cli(['analizza', path.join(dir, 'principale.dante')]);
      assert.strictEqual(r.status, 0, r.stdout + r.stderr);
      r = cli(['ir', path.join(dir, 'principale.dante')]);
      assert.strictEqual(r.status, 0, r.stdout + r.stderr);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('cli D-20/D-10: testa inesistente, nuovo su file, esegui cartella', () => {
    const dir = dirTemp();
    try {
      fs.mkdirSync(path.join(dir, 'test'));
      fs.writeFileSync(path.join(dir, 'dante.toml'),
        '[progetto]\nnome = "p"\ningresso = "principale.dante"\n');
      fs.writeFileSync(path.join(dir, 'principale.dante'), 'scrivi 1\n');
      fs.writeFileSync(path.join(dir, 'test', 'prova.dante'),
        'verifica(vero, "ok")\n');
      // cartella esplicita inesistente: errore, niente test dell'antenato
      let r = cli(['testa', path.join(dir, 'non-esiste')]);
      assert.strictEqual(r.status, 2, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('cartella non trovata'), r.stderr);
      assert.ok(!r.stdout.includes('PASS'), r.stdout);
      // file non .dante come argomento di testa
      r = cli(['testa', path.join(dir, 'dante.toml')]);
      assert.strictEqual(r.status, 2, r.stderr);
      // cartella esistente del progetto: continua a funzionare
      r = cli(['testa', dir]);
      assert.strictEqual(r.status, 0, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('PASS prova.dante'));
      // nuovo su un file esistente: italiano, niente stack/ENOTDIR
      fs.writeFileSync(path.join(dir, 'unfile'), 'x\n');
      r = cli(['nuovo', 'unfile'], { cwd: dir });
      assert.strictEqual(r.status, 2, r.stderr);
      assert.ok(r.stderr.includes('non è una cartella'), r.stderr);
      assert.ok(!/ENOTDIR|at Object/.test(r.stderr), r.stderr);
      // esegui su cartella: italiano, niente EISDIR grezzo
      r = cli(['esegui', dir]);
      assert.strictEqual(r.status, 2, r.stderr);
      assert.ok(r.stderr.includes('è una cartella'), r.stderr);
      assert.ok(!r.stderr.includes('EISDIR'), r.stderr);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('moduli D-07: import con backslash locale e std', () => {
    const dir = dirTemp();
    try {
      fs.mkdirSync(path.join(dir, 'sub'));
      fs.writeFileSync(path.join(dir, 'sub', 'c.dante'),
        'pubblica funzione f() -> numero { restituisci 7 }\n');
      const main = path.join(dir, 'main.dante');
      fs.writeFileSync(main,
        'importa "sub\\\\c.dante"\nimporta "std\\\\testo.dante"\n' +
        'scrivi f(), maiuscolo("a")\n');
      const r = cli(['esegui', main]);
      assert.strictEqual(r.status, 0, r.stderr);
      assert.strictEqual(r.stdout.trim(), '7 A');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // ---------- formatter ----------
  const fileEsempi = fs.readdirSync(path.join(RADICE, 'esempi'))
    .filter((f) => f.endsWith('.dante')).sort();
  prova('formatta: idempotente su esempi e libreria', () => {
    const file = [
      ...fileEsempi.map((f) => path.join(RADICE, 'esempi', f)),
      ...fs.readdirSync(path.join(RADICE, 'libreria'))
        .map((f) => path.join(RADICE, 'libreria', f)),
      path.join(RADICE, 'esempi', 'moduli', 'matematica.dante'),
      path.join(RADICE, 'esempi', 'moduli', 'principale.dante'),
      path.join(RADICE, 'esempi', 'libreria', 'principale.dante'),
    ];
    for (const f of file) {
      const sorgente = fs.readFileSync(f, 'utf8');
      const una = formattaDante(sorgente, f);
      assert.strictEqual(formattaDante(una, f), una, `non idempotente: ${f}`);
    }
  });
  prova('formatta: conserva commenti e semantica degli esempi', () => {
    const risposte = {
      'ciao-mondo.dante': ['Tushi'], 'voto.dante': ['24'],
      'tabellina.dante': ['7'], 'indovina.dante': null,
    };
    for (const f of fileEsempi) {
      const sorgente = fs.readFileSync(path.join(RADICE, 'esempi', f), 'utf8');
      const formattato = formattaDante(sorgente, f);
      const commentiOriginali = sorgente.split('\n')
        .filter((r) => r.trim().startsWith('#')).map((r) => r.trim());
      for (const commento of commentiOriginali)
        assert.ok(formattato.includes(commento), `${f}: commento perso ${commento}`);
      if (risposte[f] === null) continue; // indovina: casuale
      const risposteFile = risposte[f] || [];
      const eseguiCon = (codice) => {
        let i = 0;
        return eseguiDante(codice, { chiedi: () => risposteFile[i++] ?? '' });
      };
      assert.deepStrictEqual(eseguiCon(formattato), eseguiCon(sorgente),
        `semantica cambiata: ${f}`);
    }
  });
  prova('formatta: esempi formattati passano il nativo (conformità)', () => {
    const cc = spawnSync(process.env.DANTE_CC || process.env.CC || 'cc', ['--version']);
    if (cc.error) { console.log('   SKIP nativo: cc non disponibile'); return 'SKIP'; }
    const dir = dirTemp();
    try {
      const risposte = { 'ciao-mondo.dante': ['Tushi'], 'voto.dante': ['24'], 'tabellina.dante': ['7'] };
      for (const f of fileEsempi) {
        if (f === 'indovina.dante') continue;
        const sorgente = fs.readFileSync(path.join(RADICE, 'esempi', f), 'utf8');
        const formattato = formattaDante(sorgente, f);
        let i = 0;
        const atteso = eseguiDante(formattato,
          { chiedi: () => (risposte[f] || [])[i++] ?? '' });
        const base = path.join(dir, f.replace('.dante', ''));
        fs.writeFileSync(base + '.c', generaC(formattato, f));
        const compilazione = spawnSync(process.env.DANTE_CC || process.env.CC || 'cc',
          ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-o', base, base + '.c', '-lm'],
          { encoding: 'utf8' });
        assert.strictEqual(compilazione.status, 0, `${f}: ${compilazione.stderr}`);
        const esecuzione = spawnSync(base, [],
          { input: (risposte[f] || []).join('\n') + '\n', encoding: 'utf8' });
        // chiedi stampa la domanda su stdout nel nativo: si confronta la coda
        for (const riga of atteso)
          assert.ok(esecuzione.stdout.includes(riga), `${f}: manca "${riga}"`);
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('formatta: precedenze, costrutti e casi limite', () => {
    const casi = [
      'x=1+2*3\nscrivi x',
      'scrivi (1+2)*3,non vero e falso,1<2 e 3<4',
      'se vero{scrivi "a"}altrimenti se falso{scrivi "b"}altrimenti{scrivi "c"}',
      'funzione f(a:numero,b:testo)->numero{restituisci a}\nscrivi f(1,"x")',
      'struttura Persona{nome:testo eta:numero}\np=Persona(nome:"Tushi",eta:20)\nscrivi p.nome',
      'enumerazione Forma{Cerchio(numero) Quadrato}\nscegli Forma.Cerchio(3){caso Forma.Cerchio(r){scrivi r}caso Forma.Quadrato{scrivi 0}}',
      'd={"a":1}\nscrivi oppure(d["a"],0),[1,2][0]',
      '# commento iniziale\n\n\nx = 1 # commento in linea\n\nscrivi x\n# commento finale',
      'mentre falso { scrivi 1 }\nripeti 2 volte { scrivi 2 }\nper i in [1] { scrivi i }',
      'x: forse numero = niente\nscrivi x == niente',
      'scrivi 1000000000000000000000, 0.0000001, "a\\nb"',
      'pubblica funzione f() -> numero { restituisci 1 }\npubblica risposta = 42',
      '',
      '# solo commento',
    ];
    for (const codice of casi) {
      const una = formattaDante(codice);
      assert.strictEqual(formattaDante(una), una, `non idempotente: ${JSON.stringify(codice)} -> ${JSON.stringify(una)}`);
      if (codice && !codice.startsWith('pubblica'))
        assert.deepStrictEqual(eseguiDante(una), eseguiDante(codice),
          `semantica: ${JSON.stringify(codice)}`);
    }
    assert.ok(formattaDante('# ciao\nx=1').startsWith('# ciao\nx = 1'));
  });
  prova('cli: formatta stdout, --scrivi e --verifica', () => {
    const dir = dirTemp();
    try {
      const file = path.join(dir, 'brutto.dante');
      fs.writeFileSync(file, 'x=1\nscrivi x\n');
      assert.strictEqual(cli(['formatta', file]).stdout, 'x = 1\nscrivi x\n');
      assert.strictEqual(cli(['formatta', '--verifica', file]).status, 1);
      assert.strictEqual(cli(['formatta', '--scrivi', file]).status, 0);
      assert.strictEqual(fs.readFileSync(file, 'utf8'), 'x = 1\nscrivi x\n');
      assert.strictEqual(cli(['formatta', '--verifica', file]).status, 0);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // ---------- linter ----------
  prova('analizza: variabile e funzione non usate, _ esente, pubblica esente', () => {
    const avvisi = analizzaDante([
      'usata = 1',
      'mai_letta = 2',
      '_ignorata = 3',
      'pubblica esportata = 4',
      'funzione helper() -> numero { restituisci 1 }',
      'pubblica funzione api() -> numero { restituisci 2 }',
      'scrivi usata',
    ].join('\n'), 'prova.dante');
    const codici = avvisi.map((a) => a.codice + ':' + a.messaggio);
    assert.ok(codici.some((c) => c.startsWith('variabile-non-usata') && c.includes('mai_letta')));
    assert.ok(codici.some((c) => c.startsWith('funzione-non-usata') && c.includes('helper')));
    assert.ok(!codici.some((c) => c.includes('_ignorata') || c.includes('esportata') || c.includes('"api"')));
    for (const a of avvisi) {
      assert.strictEqual(a.severita, 'avviso');
      assert.strictEqual(a.file, 'prova.dante');
      assert.ok(a.riga >= 1 && a.colonna >= 1);
    }
  });
  prova('analizza: codice irraggiungibile dopo restituisci e se esaustivo', () => {
    const avvisi = analizzaDante([
      'funzione f(x: numero) -> numero {',
      '    se x > 0 { restituisci 1 } altrimenti { restituisci 2 }',
      '    scrivi "mai"',
      '}',
      'scrivi f(1)',
    ].join('\n'));
    assert.ok(avvisi.some((a) => a.codice === 'codice-irraggiungibile' && a.riga === 3));
  });
  prova('analizza: ombra parametro su globale e nomi non conformi', () => {
    const avvisi = analizzaDante([
      'base = 10',
      'funzione f(base: numero) -> numero { restituisci base }',
      'struttura persona { Nome: testo }',
      'VotoFinale = f(base)',
      'scrivi VotoFinale',
    ].join('\n'));
    assert.ok(avvisi.some((a) => a.codice === 'ombra' && a.messaggio.includes('base')));
    assert.ok(avvisi.some((a) => a.codice === 'nome-non-conforme' && a.messaggio.includes('persona')));
    assert.ok(avvisi.some((a) => a.codice === 'nome-non-conforme' && a.messaggio.includes('VotoFinale')));
  });
  prova('cli: analizza exit 0 pulito, 1 con avvisi, JSON', () => {
    const dir = dirTemp();
    try {
      const pulito = path.join(dir, 'pulito.dante');
      fs.writeFileSync(pulito, 'x = 1\nscrivi x\n');
      assert.strictEqual(cli(['analizza', pulito]).status, 0);
      const sporco = path.join(dir, 'sporco.dante');
      fs.writeFileSync(sporco, 'mai_letta = 1\nscrivi 2\n');
      const r = cli(['analizza', sporco]);
      assert.strictEqual(r.status, 1);
      assert.ok(r.stdout.includes('variabile-non-usata'));
      const rJson = cli(['analizza', '--json', sporco]);
      assert.strictEqual(rJson.status, 1);
      const json = JSON.parse(rJson.stdout);
      assert.strictEqual(json.ok, false);
      assert.strictEqual(json.diagnostiche[0].codice, 'variabile-non-usata');
      assert.strictEqual(json.diagnostiche[0].severita, 'avviso');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // ---------- LSP ----------
  prova('lsp: initialize, diagnostica, hover, completion, simboli', () => {
    const inviati = [];
    let codiceUscita = null;
    const server = creaServerLSP({
      invia: (m) => inviati.push(m),
      esci: (c) => { codiceUscita = c; },
    });
    server.ricevi({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    const init = inviati.find((m) => m.id === 1);
    assert.strictEqual(init.result.capabilities.textDocumentSync, 1);
    assert.strictEqual(init.result.capabilities.hoverProvider, true);
    assert.strictEqual(init.result.serverInfo.name, 'dante-lsp');

    const uri = 'file:///tmp/prova.dante';
    server.ricevi({
      jsonrpc: '2.0', method: 'textDocument/didOpen',
      params: { textDocument: { uri, text: 'scrivi pippo\nmai_letta = 1\n' } },
    });
    const diag = inviati.find((m) => m.method === 'textDocument/publishDiagnostics');
    assert.ok(diag.params.diagnostics.some((d) => d.severity === 1 &&
      d.message.includes('pippo') && d.range.start.line === 0));
    assert.ok(diag.params.diagnostics.some((d) => d.severity === 2 &&
      d.code === 'variabile-non-usata'));

    server.ricevi({
      jsonrpc: '2.0', method: 'textDocument/didChange',
      params: {
        textDocument: { uri },
        contentChanges: [{ text: 'funzione doppio(n: numero) -> numero {\n    restituisci n * 2\n}\nscrivi doppio(21)\n' }],
      },
    });
    const diag2 = inviati.filter((m) => m.method === 'textDocument/publishDiagnostics').pop();
    assert.deepStrictEqual(diag2.params.diagnostics, []);

    server.ricevi({
      jsonrpc: '2.0', id: 2, method: 'textDocument/hover',
      params: { textDocument: { uri }, position: { line: 3, character: 8 } },
    });
    const hover = inviati.find((m) => m.id === 2);
    assert.ok(hover.result.contents.value.includes('doppio'));

    server.ricevi({
      jsonrpc: '2.0', id: 3, method: 'textDocument/completion',
      params: { textDocument: { uri }, position: { line: 3, character: 0 } },
    });
    const completion = inviati.find((m) => m.id === 3);
    assert.ok(completion.result.some((e) => e.label === 'scrivi'));
    assert.ok(completion.result.some((e) => e.label === 'doppio'));
    assert.ok(completion.result.some((e) => e.label === 'lunghezza'));

    server.ricevi({
      jsonrpc: '2.0', id: 4, method: 'textDocument/documentSymbol',
      params: { textDocument: { uri } },
    });
    const simboli = inviati.find((m) => m.id === 4);
    assert.ok(simboli.result.some((s) => s.name === 'doppio' && s.kind === 12));

    server.ricevi({ jsonrpc: '2.0', id: 5, method: 'metodo/inesistente', params: {} });
    assert.strictEqual(inviati.find((m) => m.id === 5).error.code, -32601);

    server.ricevi({ jsonrpc: '2.0', id: 6, method: 'shutdown' });
    assert.strictEqual(inviati.find((m) => m.id === 6).result, null);
    server.ricevi({ jsonrpc: '2.0', method: 'exit' });
    assert.strictEqual(codiceUscita, 0);
  });
  prova('lsp D-08/D-15: URI Windows/UNC e richieste malformate rispondono', () => {
    assert.strictEqual(percorsoDaUri('file:///C:/progetti/mio%20progetto/a.dante'),
      'C:/progetti/mio progetto/a.dante');
    assert.strictEqual(percorsoDaUri('file:///c%3A/a.dante'), 'c:/a.dante');
    assert.strictEqual(percorsoDaUri('file://server/share/a.dante'), '//server/share/a.dante');
    assert.strictEqual(percorsoDaUri('file:///tmp/a.dante'), '/tmp/a.dante');
    const inviati = [];
    const server = creaServerLSP({ invia: (m) => inviati.push(m), esci: () => {} });
    server.ricevi({ jsonrpc: '2.0', id: 9, method: 'textDocument/hover' });
    server.ricevi({ jsonrpc: '2.0', id: 10, method: 'textDocument/hover', params: {} });
    server.ricevi({ jsonrpc: '2.0', method: 'textDocument/didOpen' });
    server.ricevi(null);
    server.ricevi({ jsonrpc: '2.0', id: 11 });
    assert.strictEqual(inviati.find((m) => m.id === 9).error.code, -32602);
    assert.strictEqual(inviati.find((m) => m.id === 10).error.code, -32602);
    assert.strictEqual(inviati.find((m) => m.id === 11).error.code, -32600);
    assert.ok(inviati.some((m) => m.id === null && m.error.code === -32600));
    // il server resta vivo e risponde dopo le richieste malformate
    server.ricevi({ jsonrpc: '2.0', id: 12, method: 'initialize', params: {} });
    assert.ok(inviati.find((m) => m.id === 12).result.capabilities.hoverProvider);
  });
  prova('lsp: protocollo JSON-RPC scriptato su stdio', () => {
    const messaggi = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { capabilities: {} } },
      { jsonrpc: '2.0', method: 'initialized', params: {} },
      {
        jsonrpc: '2.0', method: 'textDocument/didOpen',
        params: {
          textDocument: {
            uri: 'file:///tmp/lsp.dante', languageId: 'dante', version: 1,
            text: 'x: numero = "testo"\n',
          },
        },
      },
      {
        jsonrpc: '2.0', id: 2, method: 'textDocument/hover',
        params: {
          textDocument: { uri: 'file:///tmp/lsp.dante' },
          position: { line: 0, character: 0 },
        },
      },
      { jsonrpc: '2.0', id: 3, method: 'shutdown' },
      { jsonrpc: '2.0', method: 'exit' },
    ];
    const input = messaggi.map((m) => {
      const corpo = JSON.stringify(m);
      return `Content-Length: ${Buffer.byteLength(corpo)}\r\n\r\n${corpo}`;
    }).join('');
    const r = spawnSync('node', [DANTE, 'lsp'],
      { input, encoding: 'utf8', timeout: 30000 });
    assert.strictEqual(r.status, 0, r.stderr);
    const risposte = [];
    let resto = Buffer.from(r.stdout, 'utf8');
    while (resto.length) {
      const fine = resto.indexOf('\r\n\r\n');
      assert.ok(fine > 0, 'framing LSP rotto');
      const lunghezza = parseInt(
        /Content-Length: (\d+)/.exec(resto.slice(0, fine).toString('utf8'))[1], 10);
      risposte.push(JSON.parse(
        resto.slice(fine + 4, fine + 4 + lunghezza).toString('utf8')));
      resto = resto.slice(fine + 4 + lunghezza);
    }
    assert.ok(risposte.some((m) => m.id === 1 && m.result.serverInfo.name === 'dante-lsp'));
    const diag = risposte.find((m) => m.method === 'textDocument/publishDiagnostics');
    assert.ok(diag.params.diagnostics.length >= 1);
    assert.strictEqual(diag.params.diagnostics[0].severity, 1);
    assert.ok(diag.params.diagnostics[0].message.includes('numero'));
    assert.ok(risposte.some((m) => m.id === 3 && m.result === null));
  });

  return { passati, saltati };
}

if (require.main === module) {
  const n = eseguiStrumenti();
  console.log(`strumenti: ${n.passati} PASS, 0 FAIL, ${n.saltati} SKIP`);
}
module.exports = { eseguiStrumenti };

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
  UscitaDante, scegliCompilatoreC, ErroreDante,
} = require('../dante.js');

const RADICE = path.join(__dirname, '..');
const DANTE = path.join(RADICE, 'dante.js');
const haCC = !!scegliCompilatoreC().compilatore;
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
    assert.strictEqual(cli(['versione']).stdout.trim(), 'Dante 1.3.0');
    assert.strictEqual(cli(['--versione']).stdout.trim(), 'Dante 1.3.0');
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
      if (!readelf.error && readelf.status === 0 && readelf.stdout)
        // ELF: .debug_info; PE/COFF (Windows): sezioni .debug$*
        assert.ok(/\.debug(_info|\$|_line|_abbrev|_aranges|_ranges)/.test(readelf.stdout),
          'mancano sezioni di debug: ' + readelf.stdout.slice(0, 400));
      else {
        // readelf assente o incapace sul formato (PE): simboli via nm
        const nm = spawnSync('nm', [exe], { encoding: 'utf8' });
        if (!nm.error && nm.status === 0)
          assert.ok(nm.stdout.includes('dante_principale'),
            'manca simbolo dante_principale');
        else
          assert.ok(fs.readFileSync(exe).includes('dante_principale'),
            'manca simbolo dante_principale nel binario');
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
  // C-09: NUL e UTF-8 invalido ai confini di input (leggi_file, chiedi,
  // nomi di elenca_cartella) diventano U+FFFD in entrambi i motori,
  // mai troncamenti silenziosi; nel sorgente il NUL è un errore
  prova('cli C-09: NUL e UTF-8 invalido da file e stdin identici nei due motori', () => {
    if (!haCC) { console.log('   SKIP nativo: cc non disponibile'); return 'SKIP'; }
    const dir = dirTemp();
    try {
      const FFFD = '\uFFFD';
      // valido (caffè, emoji), NUL, 0xFF/0xFE, overlong C0 AF e
      // E0 80 80, surrogato ED A0 80, oltre U+10FFFF F4 90 80 80,
      // sequenza interrotta F0 9F 92 '(' e troncata a fine file E2 82
      const dati = Buffer.concat([
        Buffer.from('caffè😀|a', 'utf8'), Buffer.from([0]),
        Buffer.from('b', 'utf8'), Buffer.from([0xff, 0xfe]),
        Buffer.from('|', 'utf8'), Buffer.from([0xc0, 0xaf]),
        Buffer.from('|', 'utf8'), Buffer.from([0xe0, 0x80, 0x80]),
        Buffer.from('|', 'utf8'), Buffer.from([0xed, 0xa0, 0x80]),
        Buffer.from('|', 'utf8'), Buffer.from([0xf4, 0x90, 0x80, 0x80]),
        Buffer.from('|', 'utf8'), Buffer.from([0xf0, 0x9f, 0x92, 0x28]),
        Buffer.from('|', 'utf8'), Buffer.from([0xe2, 0x82]),
      ]);
      const atteso = 'caffè😀|a' + FFFD + 'b' + FFFD + FFFD + '|' +
        FFFD + FFFD + '|' + FFFD.repeat(3) + '|' + FFFD.repeat(3) +
        '|' + FFFD.repeat(4) + '|' + FFFD + '(|' + FFFD;
      fs.writeFileSync(path.join(dir, 'dati.bin'), dati);
      fs.mkdirSync(path.join(dir, 'cartella'));
      fs.writeFileSync(path.join(dir, 'cartella', 'normale.txt'), 'x');
      if (process.platform === 'linux') {
        // nome file non UTF-8: a<0xFF>b -> a<U+FFFD>b in entrambi.
        // Solo Linux: APFS (macOS) rifiuta nomi non UTF-8 con EILSEQ
        // e Windows li vieta, quindi li' il caso non puo' esistere
        // (CI macOS run 51623080862); il resto del test gira ovunque
        const percorso = Buffer.concat([
          Buffer.from(path.join(dir, 'cartella') + path.sep + 'a'),
          Buffer.from([0xff]), Buffer.from('b')]);
        fs.writeFileSync(percorso, 'x');
      }
      const file = path.join(dir, 'utf8.dante');
      fs.writeFileSync(file, [
        'importa "std/file.dante"',
        'letto = leggi_file("dati.bin")',
        'scegli letto {',
        '    caso successo(t) {',
        '        scrivi lunghezza(t), t',
        '        scrivi scrivi_file("uscita.bin", t)',
        '    }',
        '    caso errore(m) { scrivi m }',
        '}',
        'nome = chiedi',
        'scrivi lunghezza(nome), nome',
        'scrivi elenca_cartella("cartella")',
      ].join('\n') + '\n');
      const stdin = Buffer.concat([
        Buffer.from('ab'), Buffer.from([0]), Buffer.from('cd'),
        Buffer.from([0xff, 0x0a])]);
      const exe = path.join(dir, 'utf8' + EST_EXE);
      assert.strictEqual(cli(['costruisci', file, exe]).status, 0);
      const interprete = cli(['esegui', file], { cwd: dir, input: stdin });
      const uscitaInterprete = fs.readFileSync(path.join(dir, 'uscita.bin'));
      const nativo = spawnSync(exe, [],
        { encoding: 'utf8', cwd: dir, input: stdin });
      const uscitaNativo = fs.readFileSync(path.join(dir, 'uscita.bin'));
      assert.strictEqual(interprete.status, 0, interprete.stderr);
      assert.strictEqual(nativo.status, 0, nativo.stderr);
      assert.strictEqual(nativo.stdout, interprete.stdout);
      assert.strictEqual(nativo.stderr, interprete.stderr);
      assert.ok(interprete.stdout.includes(
        [...atteso].length + ' ' + atteso + '\n'), interprete.stdout);
      assert.ok(interprete.stdout.includes('6 ab' + FFFD + 'cd' + FFFD));
      assert.deepStrictEqual(uscitaInterprete, Buffer.from(atteso, 'utf8'));
      assert.deepStrictEqual(uscitaNativo, uscitaInterprete);
      // numero(chiedi) con NUL: errore identico, niente 42 silenzioso
      fs.writeFileSync(file, 'scrivi numero(chiedi)\n');
      const exeNumero = path.join(dir, 'utf8-numero' + EST_EXE);
      assert.strictEqual(cli(['costruisci', file, exeNumero]).status, 0);
      const stdinNumero = Buffer.concat([
        Buffer.from('42'), Buffer.from([0]), Buffer.from('junk\n')]);
      const interpNumero = cli(['esegui', file], { cwd: dir, input: stdinNumero });
      const nativoNumero = spawnSync(exeNumero, [],
        { encoding: 'utf8', cwd: dir, input: stdinNumero });
      assert.strictEqual(interpNumero.status, 1);
      assert.strictEqual(nativoNumero.status, 1);
      assert.strictEqual(nativoNumero.stderr.replace(/\r\n/g, '\n'),
        interpNumero.stderr);
      assert.ok(interpNumero.stderr.includes('"42' + FFFD + 'junk"'));
      // NUL nel sorgente (anche in un letterale): errore lessicale
      fs.writeFileSync(file,
        Buffer.concat([Buffer.from('scrivi "a'), Buffer.from([0]),
          Buffer.from('b"\n')]));
      const sorgenteNul = cli(['controlla', file]);
      assert.strictEqual(sorgenteNul.status, 1);
      assert.ok(sorgenteNul.stderr.includes('carattere NUL'),
        sorgenteNul.stderr);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  // C-14: limite di passi dell'interprete configurabile via
  // DANTE_LIMITE_PASSI (0 = nessun limite), messaggio onesto
  prova('cli C-14: DANTE_LIMITE_PASSI alza o toglie il limite di passi', () => {
    const dir = dirTemp();
    try {
      const file = path.join(dir, 'pesante.dante');
      fs.writeFileSync(file,
        'i = 0\nmentre i < 2000000 {\n    i += 1\n}\nscrivi i\n');
      const conEnv = (valore) => cli(['esegui', file], {
        env: { ...process.env, DANTE_LIMITE_PASSI: valore } });
      const envSenza = { ...process.env };
      delete envSenza.DANTE_LIMITE_PASSI;
      const def = cli(['esegui', file], { env: envSenza });
      assert.strictEqual(def.status, 1);
      assert.ok(def.stderr.includes(
        "limite di passi dell'interprete superato (2000000 passi)"),
        def.stderr);
      assert.ok(def.stderr.includes('DANTE_LIMITE_PASSI=<n>'));
      assert.ok(def.stderr.includes('dante costruisci'));
      const alzato = conEnv('10000000');
      assert.strictEqual(alzato.status, 0, alzato.stderr);
      assert.strictEqual(alzato.stdout, '2000000\n');
      // spazi ai bordi tollerati (trim documentato) e valori oltre
      // 2^53 clampati, non errore ne' overflow
      assert.strictEqual(conEnv(' 10000000 ').status, 0);
      assert.strictEqual(conEnv('9'.repeat(30)).status, 0);
      const nessuno = conEnv('0');
      assert.strictEqual(nessuno.status, 0, nessuno.stderr);
      assert.strictEqual(nessuno.stdout, '2000000\n');
      const basso = conEnv('10');
      assert.strictEqual(basso.status, 1);
      assert.ok(basso.stderr.includes('superato (10 passi)'), basso.stderr);
      for (const invalido of ['abc', '-1', '1.5', '']) {
        const r = conEnv(invalido);
        assert.strictEqual(r.status, 2, invalido);
        assert.ok(r.stderr.includes('DANTE_LIMITE_PASSI deve essere'),
          r.stderr);
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  // B13: pipe chiusa (stdout chiuso da head): interprete e nativo
  // escono 141 (128+SIGPIPE) con stderr vuoto, nessuno dei due exit 0
  prova('cli B13: pipe chiusa exit 141 in interprete e nativo', () => {
    if (!haCC || process.platform === 'win32') {
      console.log('   SKIP pipe POSIX non verificabile qui');
      return 'SKIP';
    }
    const dir = dirTemp();
    try {
      const file = path.join(dir, 'stampa.dante');
      fs.writeFileSync(file,
        'i = 0\nmentre i < 100000 {\n    scrivi i\n    i += 1\n}\n');
      const exe = path.join(dir, 'stampa' + EST_EXE);
      assert.strictEqual(cli(['costruisci', file, exe]).status, 0);
      const inPipe = (comando, nomeErr) => {
        const err = path.join(dir, nomeErr);
        const r = spawnSync('bash', ['-c',
          `${comando} 2>"${err}" | head -n 2; echo \${PIPESTATUS[0]}`],
          { encoding: 'utf8', timeout: 30000 });
        return { stdout: r.stdout, stderr: fs.readFileSync(err, 'utf8') };
      };
      const interprete = inPipe(`node "${DANTE}" esegui "${file}"`, 'err-i.txt');
      const nativo = inPipe(`"${exe}"`, 'err-n.txt');
      assert.strictEqual(interprete.stdout, '0\n1\n141\n');
      assert.strictEqual(nativo.stdout, interprete.stdout);
      assert.strictEqual(interprete.stderr, '');
      assert.strictEqual(nativo.stderr, '');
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
        ['--json'], [ok, 'extra'],
        // "--" e gli argomenti del programma: solo "esegui", non testa/altri
        ['testa', '--', 'x'], ['controlla', ok, '--', 'x'],
        ['costruisci', ok, '--', 'x'], ['versione', '--', 'x'], ['--', 'x'],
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
      // "--" senza argomenti è valido: argomenti() è la lista vuota
      assert.strictEqual(cli(['esegui', ok, '--']).status, 0);
      if (haCC) {
        assert.strictEqual(
          cli(['costruisci', ok, '--uscita', path.join(dir, 'via-uscita' + EST_EXE)]).status, 0);
        assert.strictEqual(
          cli(['costruisci', ok, '-o', path.join(dir, 'via-o' + EST_EXE)]).status, 0);
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('cli processo: argomenti dopo --, ambiente, stderr, esci, cartella', () => {
    const dir = dirTemp();
    try {
      const programma = path.join(dir, 'cli.dante');
      fs.writeFileSync(programma, [
        'importa "std/processo.dante"',
        'scrivi argomenti()',
        'scrivi variabile_ambiente("DANTE_PROVA_CLI")',
        'scrivi cartella_corrente()',
        'scrivi_errore("avviso su stderr")',
        'esci(7)',
        'scrivi "mai"',
        '',
      ].join('\n'));
      const env = { ...process.env, DANTE_PROVA_CLI: 'dall-ambiente' };
      // flag Dante dopo -- sono del programma; exit code dal programma
      let r = cli(['esegui', programma, '--', 'a', '--json', '--traccia'],
        { cwd: dir, env });
      assert.strictEqual(r.status, 7, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('[a, --json, --traccia]'), r.stdout);
      assert.ok(r.stdout.includes('dall-ambiente'), r.stdout);
      assert.ok(!r.stdout.includes('mai'), r.stdout);
      assert.strictEqual(r.stderr.replace(/\r\n/g, '\n'), 'avviso su stderr\n');
      // cartella corrente: stessa cartella (realpath: /tmp è un symlink su macOS)
      const cwdStampata = r.stdout.replace(/\r\n/g, '\n').trim().split('\n')[2];
      const normalizza = (x) => x.replace(/\\/g, '/').toLowerCase();
      assert.strictEqual(normalizza(cwdStampata),
        normalizza(fs.realpathSync(dir)));
      // senza -- nessun argomento; file diretto con -- funziona
      r = cli(['esegui', programma], { cwd: dir, env });
      assert.strictEqual(r.status, 7);
      assert.ok(r.stdout.startsWith('[]'), r.stdout);
      r = cli([programma, '--', 'solo'], { cwd: dir, env });
      assert.strictEqual(r.status, 7);
      assert.ok(r.stdout.includes('[solo]'), r.stdout);
      // progetto: dante esegui -- a b
      fs.writeFileSync(path.join(dir, 'dante.toml'),
        '[progetto]\nnome = "prova-processo"\ningresso = "cli.dante"\n\n[dipendenze]\n');
      r = cli(['esegui', '--', 'del', 'progetto'], { cwd: dir, env });
      assert.strictEqual(r.status, 7, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('[del, progetto]'), r.stdout);
      // esempio vero esempi/processo.dante: uso su stderr + esci(2)
      const esempio = path.join(RADICE, 'esempi', 'processo.dante');
      r = cli(['esegui', esempio], { cwd: dir, env });
      assert.strictEqual(r.status, 2, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('uso: processo'), r.stderr);
      r = cli(['esegui', esempio, '--', 'Ada', 'Grace'], { cwd: dir, env });
      assert.strictEqual(r.status, 0, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('Ciao, Ada'), r.stdout);
      assert.ok(r.stdout.includes('Ciao, Grace'), r.stdout);
      // nativo: stessi argomenti/ambiente/stderr/codice/cartella
      if (haCC) {
        const exe = path.join(dir, 'cli-nativo' + EST_EXE);
        assert.strictEqual(cli(['costruisci', programma, exe]).status, 0);
        const nativo = spawnSync(exe, ['a', '--json', '--traccia'],
          { cwd: dir, env, encoding: 'utf8' });
        assert.strictEqual(nativo.status, 7, nativo.stdout + nativo.stderr);
        assert.ok(nativo.stdout.includes('[a, --json, --traccia]'), nativo.stdout);
        assert.ok(nativo.stdout.includes('dall-ambiente'), nativo.stdout);
        assert.strictEqual(nativo.stderr.replace(/\r\n/g, '\n'),
          'avviso su stderr\n');
        const cwdNativa = nativo.stdout.replace(/\r\n/g, '\n').trim().split('\n')[2];
        assert.strictEqual(normalizza(cwdNativa), normalizza(fs.realpathSync(dir)));
        // statistiche memoria anche uscendo con esci()
        const stats = spawnSync(exe, [], {
          cwd: dir, encoding: 'utf8',
          env: { ...env, DANTE_STATISTICHE_MEMORIA: '1' },
        });
        assert.strictEqual(stats.status, 7);
        assert.ok(/allocazioni vive: \d+/.test(stats.stderr), stats.stderr);
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  prova('processo API: UscitaDante tipizzata, ambiente e argomenti in eseguiDante', () => {
    const righe = [];
    const errori = [];
    let uscita = null;
    try {
      eseguiDante([
        'importa "std/processo.dante"',
        'scrivi argomenti(), variabile_ambiente("X")',
        'scrivi_errore("ops")',
        'esci(3)',
      ].join('\n'), {
        scrivi: (t) => righe.push(t),
        scriviErrore: (t) => errori.push(t),
        argomenti: ['a\0b', 'c'],
        ambiente: { X: 'valore\0con-nul' },
      });
    } catch (e) { uscita = e; }
    assert.ok(uscita instanceof UscitaDante, String(uscita));
    assert.strictEqual(uscita.codiceUscita, 3);
    // NUL in argomenti/ambiente diventa U+FFFD (C-09)
    assert.deepStrictEqual(righe, ['[a\uFFFDb, c] valore\uFFFDcon-nul']);
    assert.deepStrictEqual(errori, ['ops']);
    // ambiente esplicito vuoto: niente, anche se il processo ce l'ha
    assert.deepStrictEqual(eseguiDante(
      'importa "std/processo.dante"\nscrivi variabile_ambiente("PATH")',
      { ambiente: {} }), ['niente']);
    // esci con codice invalido: errore Dante posizionato, non uscita
    assert.throws(() => eseguiDante(
      'importa "std/processo.dante"\nesci(-1)'),
      /esci\(\) vuole un codice intero tra 0 e 255, non -1/);
  });

  prova('processo API: opzioni eseguiDante validate, niente coercizioni', () => {
    const programma = 'importa "std/processo.dante"\nscrivi argomenti(), variabile_ambiente("X")';
    // forme valide: default, vuote, limitePassi 0 e Infinity (nessun limite)
    assert.deepStrictEqual(eseguiDante(programma,
      { argomenti: [], ambiente: {}, limitePassi: 0 }), ['[] niente']);
    assert.deepStrictEqual(eseguiDante(programma,
      { argomenti: ['a'], ambiente: { X: '' }, limitePassi: Infinity }),
      ['[a] ']);
    assert.deepStrictEqual(eseguiDante('scrivi 1', { limitePassi: 100 }), ['1']);
    const invalidi = [
      [null, /opzioni di eseguiDante devono essere un oggetto/],
      [{ argomenti: 'abc' }, /opzioni\.argomenti deve essere una lista di testi/],
      [{ argomenti: ['a', 2] }, /opzioni\.argomenti\[1\] deve essere un testo/],
      [{ argomenti: null }, /opzioni\.argomenti deve essere una lista di testi/],
      [{ scriviErrore: 'stderr' }, /opzioni\.scriviErrore deve essere una funzione/],
      [{ scrivi: 1 }, /opzioni\.scrivi deve essere una funzione/],
      [{ chiedi: 'domanda' }, /opzioni\.chiedi deve essere una funzione/],
      [{ ambiente: 'X=1' }, /opzioni\.ambiente deve essere un oggetto nome -> testo/],
      [{ ambiente: ['X'] }, /opzioni\.ambiente deve essere un oggetto nome -> testo/],
      [{ ambiente: { X: 1 } }, /opzioni\.ambiente\["X"\] deve essere un testo/],
      [{ ambiente: { X: null } }, /opzioni\.ambiente\["X"\] deve essere un testo/],
      [{ limitePassi: -1 }, /opzioni\.limitePassi deve essere un intero >= 0 oppure Infinity/],
      [{ limitePassi: 1.5 }, /opzioni\.limitePassi deve essere un intero >= 0 oppure Infinity/],
      [{ limitePassi: NaN }, /opzioni\.limitePassi deve essere un intero >= 0 oppure Infinity/],
      [{ limitePassi: '10' }, /opzioni\.limitePassi deve essere un intero >= 0 oppure Infinity/],
      [{ limitePassi: -Infinity }, /opzioni\.limitePassi deve essere un intero >= 0 oppure Infinity/],
    ];
    for (const [opzioni, atteso] of invalidi)
      assert.throws(() => eseguiDante(programma, opzioni),
        (e) => e instanceof ErroreDante && atteso.test(e.message),
        JSON.stringify(opzioni));
  });

  prova('cli processo: testa con esci(0) passa, esci(2) fallisce', () => {
    const dir = dirTemp();
    try {
      const ok = path.join(dir, 'ok.dante');
      fs.writeFileSync(ok, 'importa "std/processo.dante"\nverifica(vero, "x")\nesci(0)\n');
      let r = cli(['testa', ok]);
      assert.strictEqual(r.status, 0, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('PASS ok.dante'), r.stdout);
      const ko = path.join(dir, 'ko.dante');
      fs.writeFileSync(ko, 'importa "std/processo.dante"\nesci(2)\n');
      r = cli(['testa', ko]);
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stdout.includes('uscita con codice 2'), r.stdout);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  prova('compilatore C: selezione DANTE_CC/CC, POSIX cc, Windows cc/gcc/clang', () => {
    // ogni candidato è sondato: DANTE_CC non funzionante è scartato
    // (campo scartati, avviso in compilaNativo) e si ripiega sul vero
    assert.deepStrictEqual(
      scegliCompilatoreC({ ambiente: { DANTE_CC: '/x/cc', CC: 'gcc' },
        piattaforma: 'win32', prova: (nome) => nome === 'gcc' }),
      { compilatore: 'gcc', tentati: ['/x/cc', 'gcc'], scartati: ['/x/cc'] });
    assert.deepStrictEqual(
      scegliCompilatoreC({ ambiente: { DANTE_CC: '/x/cc' },
        piattaforma: 'win32', prova: (nome) => nome === '/x/cc' }),
      { compilatore: '/x/cc', tentati: ['/x/cc'], scartati: [] });
    assert.deepStrictEqual(
      scegliCompilatoreC({ ambiente: { CC: 'clang' }, piattaforma: 'win32',
        prova: (nome) => nome === 'clang' }),
      { compilatore: 'clang', tentati: ['clang'], scartati: [] });
    // ordine cc, gcc, clang con sonda --version, su ogni piattaforma
    assert.deepStrictEqual(
      scegliCompilatoreC({ ambiente: {}, piattaforma: 'linux',
        prova: (nome) => nome === 'cc' }),
      { compilatore: 'cc', tentati: ['cc'], scartati: [] });
    assert.deepStrictEqual(
      scegliCompilatoreC({ ambiente: {}, piattaforma: 'win32',
        prova: (nome) => nome === 'gcc' }),
      { compilatore: 'gcc', tentati: ['cc', 'gcc'], scartati: ['cc'] });
    assert.deepStrictEqual(
      scegliCompilatoreC({ ambiente: {}, piattaforma: 'win32',
        prova: (nome) => nome === 'clang' }),
      { compilatore: 'clang', tentati: ['cc', 'gcc', 'clang'],
        scartati: ['cc', 'gcc'] });
    assert.deepStrictEqual(
      scegliCompilatoreC({ ambiente: {}, piattaforma: 'win32',
        prova: () => false }),
      { compilatore: null, tentati: ['cc', 'gcc', 'clang'],
        scartati: ['cc', 'gcc', 'clang'] });
  });

  prova('compilatore C: sonda vera richiede stato 0 e timeout', () => {
    if (process.platform === 'win32') {
      console.log('   SKIP sonda compilatore finto: script POSIX');
      return 'SKIP';
    }
    const dir = dirTemp();
    const percorsoPrima = process.env.PATH;
    try {
      // cc omonimo che fallisce, gcc che risponde: deve scegliere gcc
      // (prima bastava che cc esistesse, stato di uscita ignorato)
      fs.writeFileSync(path.join(dir, 'cc'), '#!/bin/sh\nexit 1\n');
      fs.writeFileSync(path.join(dir, 'gcc'),
        '#!/bin/sh\necho gcc-finto 1.0\n');
      fs.chmodSync(path.join(dir, 'cc'), 0o755);
      fs.chmodSync(path.join(dir, 'gcc'), 0o755);
      process.env.PATH = dir + path.delimiter + percorsoPrima;
      assert.deepStrictEqual(
        scegliCompilatoreC({ ambiente: {}, piattaforma: 'win32' }),
        { compilatore: 'gcc', tentati: ['cc', 'gcc'], scartati: ['cc'] });
      // cc che si blocca: timeout della sonda, si passa oltre
      fs.writeFileSync(path.join(dir, 'cc'), '#!/bin/sh\nsleep 5\n');
      const inizio = Date.now();
      assert.deepStrictEqual(
        scegliCompilatoreC({ ambiente: {}, piattaforma: 'win32',
          timeoutSonda: 200 }),
        { compilatore: 'gcc', tentati: ['cc', 'gcc'], scartati: ['cc'] });
      assert.ok(Date.now() - inizio < 4000, 'sonda senza timeout');
    } finally {
      process.env.PATH = percorsoPrima;
      fs.rmSync(dir, { recursive: true, force: true });
    }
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
      'processo.dante': null, // esempio CLI: provato con argomenti sotto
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
    if (!haCC) { console.log('   SKIP nativo: compilatore C non disponibile'); return 'SKIP'; }
    const dir = dirTemp();
    try {
      const risposte = { 'ciao-mondo.dante': ['Tushi'], 'voto.dante': ['24'], 'tabellina.dante': ['7'] };
      for (const f of fileEsempi) {
        if (f === 'indovina.dante' || f === 'processo.dante') continue;
        const sorgente = fs.readFileSync(path.join(RADICE, 'esempi', f), 'utf8');
        const formattato = formattaDante(sorgente, f);
        let i = 0;
        const atteso = eseguiDante(formattato,
          { chiedi: () => (risposte[f] || [])[i++] ?? '' });
        const base = path.join(dir, f.replace('.dante', ''));
        fs.writeFileSync(base + '.c', generaC(formattato, f));
        const compilazione = spawnSync(scegliCompilatoreC().compilatore,
          ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-o', base + EST_EXE, base + '.c', '-lm'],
          { encoding: 'utf8' });
        assert.strictEqual(compilazione.status, 0, `${f}: ${compilazione.stderr}`);
        const esecuzione = spawnSync(base + EST_EXE, [],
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

  prova('formatta D-23: commento in coda resta sulla stessa riga', () => {
    const casi = [
      'x = 1 # commento in coda\nscrivi x\n',
      'funzione f() -> numero { # testa\n    restituisci 1 # uno\n} # fine\nscrivi f()\n',
      'se vero {\n    scrivi 1\n} # ramo\nscrivi 2\n',
      'per i in [1, 2] { # ciclo\n    scrivi i\n}\n',
    ];
    for (const codice of casi) {
      assert.strictEqual(formattaDante(codice), codice, codice);
      assert.strictEqual(formattaDante(formattaDante(codice)), codice);
    }
    // commento proprio resta su riga propria
    assert.strictEqual(formattaDante('# testa\nx=1\n'), '# testa\nx = 1\n');
  });
  prova('cli D-14: formatta --verifica accetta CRLF, --scrivi scrive LF', () => {
    const dir = dirTemp();
    try {
      const file = path.join(dir, 'crlf.dante');
      fs.writeFileSync(file, 'x = 1\r\nscrivi x\r\n');
      assert.strictEqual(cli(['formatta', '--verifica', file]).status, 0);
      fs.writeFileSync(file, 'x=1\r\nscrivi x\r\n');
      assert.strictEqual(cli(['formatta', '--verifica', file]).status, 1,
        'CRLF non deve mascherare codice non formattato');
      assert.strictEqual(cli(['formatta', '--scrivi', file]).status, 0);
      assert.strictEqual(fs.readFileSync(file, 'utf8'), 'x = 1\nscrivi x\n');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  prova('D formatta/analizza: costante e come conservati, nome maiuscolo conforme', () => {
    const codice = 'pubblica costante LIMITE: numero = 100\n' +
      'importa "std/testo.dante" come testo\n' +
      'pubblica importa "std/matematica.dante" come matematica\n' +
      'scrivi LIMITE, testo.maiuscolo("ciao")\n';
    assert.strictEqual(formattaDante(codice), codice);
    assert.strictEqual(formattaDante(formattaDante(codice)), codice);
    // LIMITE maiuscolo è conforme per una costante; NomeMisto no
    const avvisi = analizzaDante(
      'costante LIMITE = 100\ncostante NomeMisto = 1\nscrivi LIMITE, NomeMisto\n');
    assert.ok(!avvisi.some((a) => a.messaggio.includes('"LIMITE"')), JSON.stringify(avvisi));
    assert.ok(avvisi.some((a) => a.codice === 'nome-non-conforme' &&
      a.messaggio.includes('NomeMisto')));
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

  prova('analizza D-24: per/catture non lette esenti, mentre vero, import std', () => {
    const puliti = [
      'per i in [1, 2] { scrivi 1 }\n',
      'x: forse numero = 5\nscegli x { caso c { scrivi 1 } caso niente { scrivi 0 } }\n',
      'funzione f() -> numero { mentre vero { fermati } restituisci 1 }\nscrivi f()\n',
      'importa "std/testo.dante"\nscrivi maiuscolo("a")\n',
      'importa "std/matematica.dante"\nscrivi pi_greco\n',
    ];
    for (const codice of puliti)
      assert.deepStrictEqual(analizzaDante(codice), [], codice);
    const irraggiungibile = analizzaDante(
      'funzione f() -> numero {\n    mentre vero { restituisci 1 }\n    scrivi 2\n}\nscrivi f()\n');
    assert.ok(irraggiungibile.some((a) =>
      a.codice === 'codice-irraggiungibile' && a.riga === 3),
      JSON.stringify(irraggiungibile));
    const importInutile = analizzaDante(
      'importa "std/testo.dante"\nscrivi 1\n');
    assert.ok(importInutile.some((a) => a.codice === 'import-non-usato'));
    // una variabile normale non letta resta segnalata
    assert.ok(analizzaDante('mai_letta = 1\nscrivi 2\n')
      .some((a) => a.codice === 'variabile-non-usata'));
  });

  prova('D avvisi: primitive _ deprecate, mappa completa, libreria esente', () => {
    const { MAPPA_PRIMITIVE } = require('../src/analizza.js');
    const { INCORPORATE } = require('../src/tipi.js');
    // mappa completa: ogni primitiva _nome ha wrapper pubblico suggerito
    for (const nome of INCORPORATE.filter((n) => n.startsWith('_')))
      assert.ok(MAPPA_PRIMITIVE[nome], `manca wrapper per ${nome}`);
    const avvisi = analizzaDante('scrivi _maiuscolo("ciao"), _ordina([2, 1])\n');
    assert.strictEqual(avvisi.length, 2, JSON.stringify(avvisi));
    assert.ok(avvisi.every((a) => a.codice === 'deprecato' && a.severita === 'avviso'));
    assert.ok(avvisi[0].messaggio.includes('importa "std/testo.dante" e usa maiuscolo(...)'));
    assert.ok(avvisi[1].messaggio.includes('ordina_numeri/ordina_testi'));
    // wrapper pubblico: nessun avviso; libreria analizzata diretta: esente
    assert.deepStrictEqual(analizzaDante(
      'importa "std/testo.dante"\nscrivi maiuscolo("ciao")\n'), []);
    const percorsoLibreria = path.join(RADICE, 'libreria', 'testo.dante');
    assert.deepStrictEqual(analizzaDante(
      fs.readFileSync(percorsoLibreria, 'utf8'), percorsoLibreria), []);
  });

  prova('D avvisi: nome solo transitivo deprecato, diretto pulito', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-transitivo-'));
    try {
      fs.writeFileSync(path.join(dir, 'base.dante'),
        'pubblica funzione valore() -> numero { restituisci 7 }\n');
      fs.writeFileSync(path.join(dir, 'mezzo.dante'),
        'importa "base.dante"\n' +
        'pubblica funzione doppio() -> numero { restituisci valore() * 2 }\n');
      const principale = path.join(dir, 'principale.dante');
      const avvisi = analizzaDante(
        'importa "mezzo.dante"\nscrivi doppio(), valore()\n', principale);
      assert.strictEqual(avvisi.length, 1, JSON.stringify(avvisi));
      assert.strictEqual(avvisi[0].codice, 'deprecato');
      assert.ok(avvisi[0].messaggio.includes(
        '"valore" arriva da base.dante importato da mezzo.dante'));
      assert.ok(avvisi[0].messaggio.includes('importa direttamente "base.dante"'));
      // import diretto dello stesso nome: nessun avviso
      assert.deepStrictEqual(analizzaDante(
        'importa "mezzo.dante"\nimporta "base.dante"\nscrivi doppio(), valore()\n',
        principale), []);
      // alias incapsula: nessun nome transitivo disponibile
      assert.deepStrictEqual(analizzaDante(
        'importa "mezzo.dante" come m\nscrivi m.doppio()\n', principale), []);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  prova('D avvisi: scope-blocco per blocco, per e cattura usati fuori', () => {
    const positivi = [
      'se vero { y = 1 }\nscrivi y\n',
      'per i in [1, 2] { scrivi i }\nscrivi i\n',
      'x: forse numero = 5\nscegli x { caso c { scrivi c } caso niente { scrivi 0 } }\nscrivi c\n',
      'funzione f() -> numero { se vero { y = 1 } restituisci y }\nscrivi f()\n',
    ];
    for (const codice of positivi) {
      const avvisi = analizzaDante(codice);
      assert.ok(avvisi.some((a) => a.codice === 'scope-blocco'),
        `${codice} -> ${JSON.stringify(avvisi)}`);
    }
    const puliti = [
      'y = 0\nse vero { y = 1 }\nscrivi y\n',
      'i = 0\nper i in [1, 2] { scrivi i }\nscrivi i\n',
      'se vero { y = 1\n    scrivi y }\n',
      'c = 0\nx: forse numero = 5\nscegli x { caso c { scrivi c } caso niente { scrivi 0 } }\nscrivi c\n',
    ];
    for (const codice of puliti)
      assert.deepStrictEqual(analizzaDante(codice), [], codice);
  });

  prova('lsp D-25: hover/completion per tutti i nomi std, selectionRange sul nome', () => {
    const { DESCRIZIONI } = require('../src/lsp.js');
    const { NOMI_STD } = require('../src/analizza.js');
    // coerenza: i pubblici reali di libreria/*.dante sono coperti
    const pubblici = [];
    for (const file of fs.readdirSync(path.join(RADICE, 'libreria'))) {
      const testo = fs.readFileSync(path.join(RADICE, 'libreria', file), 'utf8');
      for (const m of testo.matchAll(/^pubblica (?:funzione |enumerazione |struttura )?([A-Za-z_][A-Za-z0-9_]*)/gm))
        pubblici.push([`std/${file}`, m[1]]);
    }
    assert.ok(pubblici.length >= 40, `pubblici std: ${pubblici.length}`);
    for (const [modulo, nome] of pubblici) {
      assert.ok(DESCRIZIONI[nome], `hover mancante per ${nome} (${modulo})`);
      assert.ok((NOMI_STD[modulo] || []).includes(nome),
        `linter: ${nome} mancante in NOMI_STD[${modulo}]`);
    }
    const inviati = [];
    const server = creaServerLSP({ invia: (m) => inviati.push(m) });
    const uri = 'file:///tmp/d25.dante';
    const righe = pubblici.map(([, nome]) => `scrivi ${nome}`);
    server.ricevi({ jsonrpc: '2.0', method: 'textDocument/didOpen',
      params: { textDocument: { uri, text: righe.join('\n') + '\n' } } });
    pubblici.forEach(([, nome], i) => {
      server.ricevi({ jsonrpc: '2.0', id: 100 + i,
        method: 'textDocument/hover',
        params: { textDocument: { uri },
          position: { line: i, character: 8 } } });
      const risposta = inviati.find((m) => m.id === 100 + i);
      assert.ok(risposta.result, `hover nullo per ${nome}`);
    });
    server.ricevi({ jsonrpc: '2.0', id: 999,
      method: 'textDocument/completion',
      params: { textDocument: { uri } } });
    const etichette = inviati.find((m) => m.id === 999)
      .result.map((e) => e.label);
    for (const [, nome] of pubblici)
      assert.ok(etichette.includes(nome), `completion mancante: ${nome}`);
    // selectionRange sul nome dichiarato, non sulla parola chiave
    const uri2 = 'file:///tmp/d25b.dante';
    server.ricevi({ jsonrpc: '2.0', method: 'textDocument/didOpen',
      params: { textDocument: { uri: uri2,
        text: 'pubblica funzione saluta() {}\nstruttura Persona { nome: testo }\n' } } });
    server.ricevi({ jsonrpc: '2.0', id: 1000,
      method: 'textDocument/documentSymbol',
      params: { textDocument: { uri: uri2 } } });
    const simboli = inviati.find((m) => m.id === 1000).result;
    const saluta = simboli.find((x) => x.name === 'saluta');
    assert.deepStrictEqual(
      [saluta.selectionRange.start.character, saluta.selectionRange.end.character],
      [18, 24]);
    const persona = simboli.find((x) => x.name === 'Persona');
    assert.deepStrictEqual(
      [persona.selectionRange.start.character, persona.selectionRange.end.character],
      [10, 17]);
  });

  prova('lsp: hover su nome NFD trova il simbolo NFC', () => {
    const inviati = [];
    const server = creaServerLSP({ invia: (m) => inviati.push(m) });
    const uri = 'file:///tmp/nfd.dante';
    // dichiarazione e uso in forma NFD (citta + accento combinante)
    const nfd = 'citta\u0300';
    server.ricevi({
      jsonrpc: '2.0', method: 'textDocument/didOpen',
      params: { textDocument: { uri,
        text: `funzione ${nfd}() -> testo { restituisci "Roma" }\nscrivi ${nfd}()\n` } },
    });
    server.ricevi({
      jsonrpc: '2.0', id: 7, method: 'textDocument/hover',
      params: { textDocument: { uri }, position: { line: 1, character: 9 } },
    });
    const hover = inviati.find((m) => m.id === 7);
    assert.ok(hover.result, 'hover nullo su nome NFD');
    assert.ok(hover.result.contents.value.includes('città'),
      hover.result.contents.value);
  });

  prova('moduli D-26/D-28: DANTE_LIBRERIA invalida e importa non-.dante', () => {
    const dir = dirTemp();
    try {
      const programma = path.join(dir, 'programma.dante');
      fs.writeFileSync(programma,
        'importa "std/testo.dante"\nscrivi maiuscolo("a")\n');
      let r = cli(['esegui', programma], {
        env: { ...process.env, DANTE_LIBRERIA: path.join(dir, 'inesistente') } });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('DANTE_LIBRERIA non valida'), r.stderr);
      assert.ok(!r.stdout.includes('A'), 'niente fallback silenzioso');
      // cartella valida ma vuota: autorevole, niente fallback al bundle
      fs.mkdirSync(path.join(dir, 'vuota'));
      r = cli(['esegui', programma], {
        env: { ...process.env, DANTE_LIBRERIA: path.join(dir, 'vuota') } });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('non trovato'), r.stderr);
      // DANTE_LIBRERIA impostata vuota: autorevole, errore italiano
      fs.writeFileSync(programma,
        'importa "std/testo.dante"\nscrivi maiuscolo("a")\n');
      r = cli(['esegui', programma], {
        env: { ...process.env, DANTE_LIBRERIA: '' } });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('DANTE_LIBRERIA non valida'), r.stderr);
      assert.ok(!r.stdout.includes('A'), 'niente fallback silenzioso');
      // D-28: solo .dante, estensione case-insensitive
      fs.writeFileSync(path.join(dir, 'b.txt'),
        'pubblica funzione sette() -> numero { restituisci 7 }\n');
      fs.writeFileSync(programma, 'importa "b.txt"\nscrivi sette()\n');
      r = cli(['esegui', programma]);
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('solo file .dante'), r.stderr);
      fs.writeFileSync(programma, 'importa "b"\nscrivi sette()\n');
      assert.strictEqual(cli(['esegui', programma]).status, 1);
      fs.writeFileSync(path.join(dir, 'sette.DANTE'),
        'pubblica funzione sette() -> numero { restituisci 7 }\n');
      fs.writeFileSync(programma, 'importa "sette.DANTE"\nscrivi sette()\n');
      r = cli(['esegui', programma]);
      assert.strictEqual(r.status, 0, r.stderr);
      assert.strictEqual(r.stdout.trim(), '7');
      // anche il file diretto da riga di comando accetta .DANTE
      r = cli([path.join(dir, 'sette.DANTE')]);
      assert.strictEqual(r.status, 0, r.stderr);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  return { passati, saltati };
}

if (require.main === module) {
  const n = eseguiStrumenti();
  console.log(`strumenti: ${n.passati} PASS, 0 FAIL, ${n.saltati} SKIP`);
}
module.exports = { eseguiStrumenti };

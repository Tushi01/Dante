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
  eseguiDante, formattaDante, analizzaDante, creaServerLSP, generaC,
} = require('../dante.js');

const RADICE = path.join(__dirname, '..');
const DANTE = path.join(RADICE, 'dante.js');
const haCC = !spawnSync(process.env.DANTE_CC || process.env.CC || 'cc', ['--version']).error;
const EST_EXE = process.platform === 'win32' ? '.exe' : '';
let passati = 0;
function prova(nome, fn) {
  try { fn(); } catch (e) { console.error('FAIL', nome); throw e; }
  passati++; console.log('PASS', nome);
}
function cli(argomenti, opzioni = {}) {
  return spawnSync('node', [DANTE, ...argomenti],
    { encoding: 'utf8', timeout: 30000, ...opzioni });
}
function dirTemp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dante-strumenti-')); }

function eseguiStrumenti() {
  passati = 0;

  // ---------- CLI: sottocomandi e compatibilità 0.6 ----------
  prova('cli: versione e --versione', () => {
    assert.strictEqual(cli(['versione']).stdout.trim(), 'Dante 1.0.2');
    assert.strictEqual(cli(['--versione']).stdout.trim(), 'Dante 1.0.2');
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
    if (!haCC) { console.log('   SKIP nativo: cc non disponibile'); return; }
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
    if (!haCC) { console.log('   SKIP nativo: cc non disponibile'); return; }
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
    if (cc.error) { console.log('   SKIP nativo: cc non disponibile'); return; }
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

  return passati;
}

if (require.main === module) {
  const n = eseguiStrumenti();
  console.log(`strumenti: ${n} PASS, 0 FAIL`);
}
module.exports = { eseguiStrumenti };

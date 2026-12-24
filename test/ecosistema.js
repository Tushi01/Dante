'use strict';
// Test 0.8 ecosistema: libreria standard (interprete e nativo, stessi
// risultati), manifesto dante.toml, dipendenze percorso/git con lockfile
// dante.blocco (offline: git da repository locale), tutorial testato.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  eseguiDante, generaC, leggiManifesto, risolviDipendenze, scegliCompilatoreC,
} = require('../dante.js');

const RADICE = path.join(__dirname, '..');
const DANTE = path.join(RADICE, 'dante.js');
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
    { encoding: 'utf8', timeout: 60000, ...opzioni });
}
function dirTemp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'dante-ecosistema-')); }
// Su Windows i file in .git sono read-only e rmSync puo' fallire EPERM:
// rendi scrivibile tutto prima di rimuovere (solo pulizia dei test).
function rimuoviDir(dir) {
  const rendiScrivibile = (p) => {
    try { fs.chmodSync(p, 0o700); } catch { /* gia' rimosso */ }
    let voci = [];
    try { voci = fs.readdirSync(p, { withFileTypes: true }); } catch { return; }
    for (const v of voci) if (v.isDirectory()) rendiScrivibile(path.join(p, v.name));
    else try { fs.chmodSync(path.join(p, v.name), 0o600); } catch { /* idem */ }
  };
  rendiScrivibile(dir);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
const haCC = !!scegliCompilatoreC().compilatore;
const EST_EXE = process.platform === 'win32' ? '.exe' : '';

// esegue lo stesso programma in interprete e nativo (cwd = dir) e confronta
function confrontaNativo(nome, codice, dir) {
  const file = path.join(dir, 'programma.dante');
  fs.writeFileSync(file, codice);
  const cwdPrima = process.cwd();
  let atteso;
  try {
    process.chdir(dir); // i percorsi relativi del programma sono in dir
    atteso = eseguiDante(codice, { nomeFile: file });
  } finally { process.chdir(cwdPrima); }
  if (!haCC) return atteso;
  const exe = path.join(dir, 'programma-bin' + EST_EXE);
  const compilazione = cli(['costruisci', file, exe], { cwd: dir });
  assert.strictEqual(compilazione.status, 0, `${nome}: ${compilazione.stderr}`);
  const esecuzione = spawnSync(exe, [], { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(esecuzione.status, 0, `${nome}: ${esecuzione.stderr}`);
  assert.strictEqual(esecuzione.stdout.replace(/\r\n/g, '\n'), atteso.join('\n') + '\n',
    `${nome}: nativo diverso dall'interprete`);
  return atteso;
}

function eseguiEcosistema() {
  passati = 0;
  saltati = 0;

  prova('stdlib: esempio libreria principale', () => {
    const file = path.join(RADICE, 'esempi', 'libreria', 'principale.dante');
    const out = eseguiDante(fs.readFileSync(file, 'utf8'), { nomeFile: file });
    assert.ok(out[0].includes('TUSHI'));
    assert.ok(out.some((r) => r.includes('ipotenusa: 5')));
    assert.ok(out.some((r) => r.includes('media: 24.75')));
  });
  prova('stdlib B: esempio libreria json-csv', () => {
    const file = path.join(RADICE, 'esempi', 'libreria', 'json-csv.dante');
    const out = eseguiDante(fs.readFileSync(file, 'utf8'), { nomeFile: file });
    assert.ok(out.some((r) => r.includes('nome: Ada')), out.join(' | '));
    assert.ok(out.some((r) => r.includes('2023-11-14T22:13:20Z')));
  });
  prova('stdlib: file/cartelle interprete e nativo identici', () => {
    const dir = dirTemp();
    try {
      const out = confrontaNativo('file', [
        'importa "std/file.dante"',
        'scrivi crea_cartella("dati"), crea_cartella("dati")',
        'scrivi scrivi_file("dati/a.txt", "alfa"), scrivi_file("dati/b.txt", "beta")',
        'scrivi aggiungi_a_file("dati/a.txt", "!"), leggi_file("dati/a.txt")',
        'scrivi elenca_cartella("dati"), esiste("dati/a.txt"), esiste("dati/mai.txt")',
        'scrivi leggi_file("mai.txt")',
        'scrivi elenca_cartella("mai-cartella")',
        'scrivi rimuovi_file("dati/b.txt"), rimuovi_file("dati/b.txt"), elenca_cartella("dati")',
      ].join('\n'), dir);
      assert.deepStrictEqual(out, [
        'vero vero', 'vero vero', 'vero alfa!', '[a.txt, b.txt] vero falso',
        'errore: non riesco a leggere il file "mai.txt"',
        'errore: non riesco a elencare la cartella "mai-cartella"',
        'vero errore: non riesco a rimuovere il file "dati/b.txt" [a.txt]',
      ]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('stdlib: testo/matematica/collezioni/tempo nativo identico', () => {
    const dir = dirTemp();
    try {
      const out = confrontaNativo('std', [
        'importa "std/testo.dante"',
        'importa "std/matematica.dante"',
        'importa "std/collezioni.dante"',
        'importa "std/tempo.dante"',
        'scrivi maiuscolo("città"), minuscolo("CITTÀ"), sostituisci("a-a", "a", "b")',
        'scrivi dividi("1;2;3", ";"), unisci([], ","), contiene_testo("abc", "")',
        'scrivi radice(2) > 1.41, potenza(9, 0.5), soffitto(-1.5), massimo(-1, -5)',
        'scrivi ordina_testi(["b", "à", "a"]), inverti_testi([]), ultimo_numero([7])',
        'scrivi ora() > 1700000000',
        'aspetta(0.01)',
        'scrivi "fine"',
      ].join('\n'), dir);
      assert.strictEqual(out[out.length - 1], 'fine');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('stdlib: dividi con separatore vuoto è errore in entrambi', () => {
    assert.throws(
      () => eseguiDante('importa "std/testo.dante"\nscrivi dividi("abc", "")'),
      /separatore non vuoto/);
    if (haCC) {
      const dir = dirTemp();
      try {
        const file = path.join(dir, 'p.dante');
        fs.writeFileSync(file, 'importa "std/testo.dante"\nscrivi dividi("abc", "")\n');
        const exe = path.join(dir, 'p-bin' + EST_EXE);
        assert.strictEqual(cli(['costruisci', file, exe]).status, 0);
        const r = spawnSync(exe, [], { encoding: 'utf8' });
        assert.strictEqual(r.status, 1);
        assert.ok(r.stderr.includes('separatore non vuoto'), r.stderr);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  });
  prova('stdlib: modulo std sconosciuto e nomi riservati', () => {
    assert.throws(() => eseguiDante('importa "std/rete.dante"\nscrivi 1'),
      /libreria standard non trovato.*std\/json\.dante, std\/csv\.dante, std\/processo\.dante/);
    assert.throws(() => eseguiDante('verifica = 1'), /nome riservato/);
    assert.throws(() => eseguiDante('_leggi_file = 1'), /nome riservato/);
    assert.throws(
      () => eseguiDante('importa "std/testo.dante"\nscrivi maiuscolo(5)'),
      /serve testo, hai dato numero/);
  });
  prova('stdlib: DANTE_LIBRERIA sposta la radice', () => {
    const dir = dirTemp();
    try {
      fs.mkdirSync(path.join(dir, 'mia-libreria'));
      fs.writeFileSync(path.join(dir, 'mia-libreria', 'extra.dante'),
        'pubblica funzione risposta() -> numero { restituisci 42 }\n');
      const file = path.join(dir, 'p.dante');
      fs.writeFileSync(file, 'importa "std/extra.dante"\nscrivi risposta()\n');
      const r = cli(['esegui', file],
        { env: { ...process.env, DANTE_LIBRERIA: path.join(dir, 'mia-libreria') } });
      assert.strictEqual(r.status, 0, r.stderr);
      assert.strictEqual(r.stdout.trim(), '42');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // ---------- manifesto ----------
  prova('manifesto: lettura valida con dipendenze', () => {
    const m = leggiManifesto([
      '# commento',
      '[progetto]',
      'nome = "mio"',
      'versione = "1.2.3"',
      'ingresso = "src/principale.dante"',
      '',
      '[dipendenze]',
      'utilita = { percorso = "../utilita" }',
      'rete = { git = "https://esempio/rete.git", revisione = "abc123" }',
    ].join('\n'));
    assert.strictEqual(m.nome, 'mio');
    assert.strictEqual(m.ingresso, 'src/principale.dante');
    assert.deepStrictEqual(m.dipendenze, [
      { nome: 'utilita', percorso: '../utilita', git: null, revisione: null },
      { nome: 'rete', percorso: null, git: 'https://esempio/rete.git', revisione: 'abc123' },
    ]);
  });
  prova('manifesto: errori italiani chiari', () => {
    assert.throws(() => leggiManifesto('[altro]\nnome = "x"'), /sezione sconosciuta/);
    assert.throws(() => leggiManifesto('[progetto]\nversione = "1"'), /manca nome/);
    assert.throws(() => leggiManifesto('[progetto]\nnome = 42'), /valore non supportato/);
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "x"\n[dipendenze]\na = "../a"'), /percorso = /);
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "x"\n[dipendenze]\na = { percorso = "../a", git = "u" }'),
      /esattamente uno/);
    assert.throws(() => leggiManifesto('[progetto]\nnome = "x"\ncolore = "rosso"'),
      /chiave sconosciuta/);
    // ingresso deve essere .dante come per importa (D-28)
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "x"\ningresso = "principale.txt"'),
      /ingresso non valido.*file \.dante/);
    assert.strictEqual(leggiManifesto(
      '[progetto]\nnome = "x"\ningresso = "Principale.DANTE"').ingresso,
      'Principale.DANTE');
    // "std" e' riservato alla libreria standard
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "x"\n[dipendenze]\nstd = { percorso = "../std" }'),
      /"std" è riservato alla libreria standard/);
  });

  // ---------- pacchetti: percorso locale + blocco ----------
  prova('pacchetti: dipendenza percorso, installa, blocco, import', () => {
    const dir = dirTemp();
    try {
      const dep = path.join(dir, 'utilita');
      fs.mkdirSync(dep);
      fs.writeFileSync(path.join(dep, 'saluti.dante'),
        'pubblica funzione saluta(nome: testo) -> testo {\n' +
        '    restituisci "Ciao " + nome\n}\n');
      const progetto = path.join(dir, 'app');
      fs.mkdirSync(progetto);
      fs.writeFileSync(path.join(progetto, 'dante.toml'), [
        '[progetto]', 'nome = "app"', 'ingresso = "principale.dante"', '',
        '[dipendenze]', 'utilita = { percorso = "../utilita" }', '',
      ].join('\n'));
      fs.writeFileSync(path.join(progetto, 'principale.dante'),
        'importa "utilita/saluti.dante"\nscrivi saluta("Tushi")\n');

      const installa = cli(['installa'], { cwd: progetto });
      assert.strictEqual(installa.status, 0, installa.stderr);
      const blocco = JSON.parse(
        fs.readFileSync(path.join(progetto, 'dante.blocco'), 'utf8'));
      assert.strictEqual(blocco.dipendenze[0].nome, 'utilita');
      assert.strictEqual(blocco.dipendenze[0].tipo, 'percorso');
      assert.ok(/^[0-9a-f]{64}$/.test(blocco.dipendenze[0].impronta));

      const esegui = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(esegui.status, 0, esegui.stderr);
      assert.strictEqual(esegui.stdout.trim(), 'Ciao Tushi');

      // dipendenza cambiata: il blocco la segnala, installa la riblocca
      fs.writeFileSync(path.join(dep, 'saluti.dante'),
        'pubblica funzione saluta(nome: testo) -> testo {\n' +
        '    restituisci "Ehi " + nome\n}\n');
      const cambiata = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(cambiata.status, 1);
      assert.ok(cambiata.stderr.includes('dante.blocco'), cambiata.stderr);
      assert.strictEqual(cli(['installa'], { cwd: progetto }).status, 0);
      assert.strictEqual(cli(['esegui'], { cwd: progetto }).stdout.trim(), 'Ehi Tushi');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('pacchetti: dipendenza git locale bloccata al commit', () => {
    const git = spawnSync('git', ['--version']);
    if (git.error) { console.log('   SKIP git non disponibile'); return 'SKIP'; }
    const dir = dirTemp();
    try {
      const dep = path.join(dir, 'libreria-git');
      fs.mkdirSync(dep);
      fs.writeFileSync(path.join(dep, 'numeri.dante'),
        'pubblica funzione doppio(n: numero) -> numero { restituisci n * 2 }\n');
      const gitIn = (cwd, args) => {
        const r = spawnSync('git', ['-c', 'user.email=test@dante', '-c',
          'user.name=Test Dante', ...args], { cwd, encoding: 'utf8' });
        assert.strictEqual(r.status, 0, r.stderr);
        return r.stdout.trim();
      };
      gitIn(dep, ['init', '--quiet']);
      gitIn(dep, ['add', '.']);
      gitIn(dep, ['commit', '--quiet', '-m', 'primo']);
      const commit = gitIn(dep, ['rev-parse', 'HEAD']);

      const progetto = path.join(dir, 'app');
      fs.mkdirSync(progetto);
      fs.writeFileSync(path.join(progetto, 'dante.toml'), [
        '[progetto]', 'nome = "app"', 'ingresso = "principale.dante"', '',
        '[dipendenze]',
        `numeri = { git = ${JSON.stringify(dep)}, revisione = "${commit}" }`, '',
      ].join('\n'));
      fs.writeFileSync(path.join(progetto, 'principale.dante'),
        'importa "numeri/numeri.dante"\nscrivi doppio(21)\n');

      // senza installa: errore chiaro, niente rete
      const prima = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(prima.status, 1);
      assert.ok(prima.stderr.includes('installa'), prima.stderr);

      const installa = cli(['installa'], { cwd: progetto });
      assert.strictEqual(installa.status, 0, installa.stderr);
      const blocco = JSON.parse(
        fs.readFileSync(path.join(progetto, 'dante.blocco'), 'utf8'));
      assert.strictEqual(blocco.dipendenze[0].revisione, commit);
      assert.ok(fs.existsSync(
        path.join(progetto, '.dante', 'dipendenze', 'numeri', 'numeri.dante')));
      const esegui = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(esegui.status, 0, esegui.stderr);
      assert.strictEqual(esegui.stdout.trim(), '42');

      // risoluzione diretta (API) coerente col blocco
      const risoluzione = risolviDipendenze(progetto);
      assert.strictEqual(risoluzione.dipendenze[0].revisione, commit);
    } finally { rimuoviDir(dir); }
  });
  prova('pacchetti: costruisci dal manifesto usa nome progetto', () => {
    if (!haCC) return;
    const dir = dirTemp();
    try {
      fs.writeFileSync(path.join(dir, 'dante.toml'),
        '[progetto]\nnome = "saluto"\ningresso = "principale.dante"\n');
      fs.writeFileSync(path.join(dir, 'principale.dante'), 'scrivi "saluto"\n');
      const r = cli(['costruisci'], { cwd: dir });
      assert.strictEqual(r.status, 0, r.stderr);
      assert.strictEqual(
        spawnSync(path.join(dir, 'saluto' + EST_EXE), [], { encoding: 'utf8' }).stdout.replace(/\r\n/g, '\n'),
        'saluto\n');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  prova('manifesto D-04/D-12: nome, ingresso, git e revisione validati', () => {
    assert.throws(() => leggiManifesto('[progetto]\nnome = "../fuga"'),
      /nome di progetto non valido/);
    assert.throws(() => leggiManifesto('[progetto]\nnome = "a/b"'),
      /nome di progetto non valido/);
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "p"\ningresso = "../fuori.dante"'),
      /ingresso non valido/);
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "p"\ningresso = "/assoluto.dante"'),
      /ingresso non valido/);
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "p"\n[dipendenze]\na = { git = "--upload-pack=x" }'),
      /git non valido/);
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "p"\n[dipendenze]\na = { git = "u", revisione = "--detach" }'),
      /revisione non valida/);
    // ingresso con backslash Windows: normalizzato, dentro il progetto
    assert.strictEqual(leggiManifesto(
      '[progetto]\nnome = "p"\ningresso = "src\\\\principale.dante"').ingresso,
      'src/principale.dante');
  });
  prova('pacchetti D-04: nome/ingresso fuori progetto rifiutati da CLI', () => {
    const dir = dirTemp();
    try {
      const progetto = path.join(dir, 'prog');
      fs.mkdirSync(progetto);
      fs.writeFileSync(path.join(progetto, 'principale.dante'), 'scrivi 1\n');
      fs.writeFileSync(path.join(dir, 'fuori.dante'), 'scrivi 99\n');
      fs.writeFileSync(path.join(progetto, 'dante.toml'),
        '[progetto]\nnome = "../fuga"\ningresso = "principale.dante"\n');
      let r = cli(['costruisci'], { cwd: progetto });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('nome di progetto non valido'), r.stderr);
      assert.ok(!fs.existsSync(path.join(dir, 'fuga' + EST_EXE)));
      assert.ok(!fs.existsSync(path.join(dir, 'fuga.c')));
      fs.writeFileSync(path.join(progetto, 'dante.toml'),
        '[progetto]\nnome = "prog"\ningresso = "../fuori.dante"\n');
      r = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('ingresso non valido'), r.stderr);
      assert.ok(!r.stdout.includes('99'));
      // ingresso symlink verso fuori: rifiutato sul percorso reale
      try {
        fs.symlinkSync(path.join(dir, 'fuori.dante'),
          path.join(progetto, 'link.dante'));
      } catch { /* Windows senza privilegi */ }
      if (fs.existsSync(path.join(progetto, 'link.dante'))) {
        fs.writeFileSync(path.join(progetto, 'dante.toml'),
          '[progetto]\nnome = "prog"\ningresso = "link.dante"\n');
        r = cli(['esegui'], { cwd: progetto });
        assert.strictEqual(r.status, 2, r.stdout + r.stderr);
        assert.ok(r.stderr.includes('fuori dal progetto'), r.stderr);
        assert.ok(!r.stdout.includes('99'));
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('pacchetti D-13/D-07/D-05/D-10: symlink, backslash, CRLF, blocco', () => {
    const dir = dirTemp();
    try {
      const progetto = path.join(dir, 'app');
      fs.mkdirSync(path.join(progetto, 'dep'), { recursive: true });
      fs.writeFileSync(path.join(progetto, 'dante.toml'), [
        '[progetto]', 'nome = "app"', 'ingresso = "principale.dante"', '',
        '[dipendenze]', 'dep = { percorso = "dep" }', '',
      ].join('\n'));
      fs.writeFileSync(path.join(progetto, 'dep', 'lib.dante'),
        'pubblica funzione g() -> numero { restituisci 42 }\n');
      // import dep con backslash (D-07)
      fs.writeFileSync(path.join(progetto, 'principale.dante'),
        'importa "dep\\\\lib.dante"\nscrivi g()\n');
      assert.strictEqual(cli(['installa'], { cwd: progetto }).status, 0);
      let r = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(r.status, 0, r.stderr);
      assert.strictEqual(r.stdout.trim(), '42');
      // stesso contenuto con CRLF: impronta invariata (D-05)
      fs.writeFileSync(path.join(progetto, 'dep', 'lib.dante'),
        'pubblica funzione g() -> numero { restituisci 42 }\r\n');
      r = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(r.status, 0, r.stderr);
      assert.strictEqual(r.stdout.trim(), '42');
      // contenuto davvero cambiato: il blocco lo segnala ancora
      fs.writeFileSync(path.join(progetto, 'dep', 'lib.dante'),
        'pubblica funzione g() -> numero { restituisci 43 }\n');
      r = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('dante.blocco'), r.stderr);
      assert.strictEqual(cli(['installa'], { cwd: progetto }).status, 0);
      // symlink dentro la dipendenza verso fuori: rifiutato (D-13)
      fs.writeFileSync(path.join(dir, 'fuori-lib.dante'),
        'pubblica funzione h() -> numero { restituisci 99 }\n');
      try {
        fs.symlinkSync(path.join(dir, 'fuori-lib.dante'),
          path.join(progetto, 'dep', 'fuori.dante'));
      } catch { /* Windows senza privilegi */ }
      if (fs.existsSync(path.join(progetto, 'dep', 'fuori.dante'))) {
        fs.writeFileSync(path.join(progetto, 'principale.dante'),
          'importa "dep/fuori.dante"\nscrivi h()\n');
        assert.strictEqual(cli(['installa'], { cwd: progetto }).status, 0);
        r = cli(['esegui'], { cwd: progetto });
        assert.strictEqual(r.status, 1, r.stdout + r.stderr);
        assert.ok(r.stderr.includes('import fuori dalla dipendenza'), r.stderr);
        assert.ok(!r.stdout.includes('99'));
        fs.rmSync(path.join(progetto, 'dep', 'fuori.dante'));
      }
      // blocco strutturalmente invalido: italiano, niente stack (D-10)
      fs.writeFileSync(path.join(progetto, 'principale.dante'),
        'importa "dep/lib.dante"\nscrivi g()\n');
      assert.strictEqual(cli(['installa'], { cwd: progetto }).status, 0);
      fs.writeFileSync(path.join(progetto, 'dante.blocco'),
        '{"versione":1,"progetto":"app","dipendenze":{}}\n');
      r = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('dante.blocco non è valido'), r.stderr);
      assert.ok(!/TypeError|at Object/.test(r.stderr), r.stderr);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  prova('pacchetti D-02/D-12: cambio URL git rilevato, blocco coerente', () => {
    const git = spawnSync('git', ['--version']);
    if (git.error) { console.log('   SKIP git non disponibile'); return 'SKIP'; }
    const dir = dirTemp();
    try {
      const gitIn = (cwd, args) => {
        const r = spawnSync('git', ['-c', 'user.email=test@dante', '-c',
          'user.name=Test Dante', ...args], { cwd, encoding: 'utf8' });
        assert.strictEqual(r.status, 0, r.stderr);
        return r.stdout.trim();
      };
      const creaRepo = (nome, valore) => {
        const repo = path.join(dir, nome);
        fs.mkdirSync(repo);
        fs.writeFileSync(path.join(repo, 'lib.dante'),
          `pubblica funzione v() -> numero { restituisci ${valore} }\n`);
        gitIn(repo, ['init', '--quiet']);
        gitIn(repo, ['add', '.']);
        gitIn(repo, ['commit', '--quiet', '-m', 'primo']);
        return { repo, commit: gitIn(repo, ['rev-parse', 'HEAD']) };
      };
      const uno = creaRepo('repo1', 1);
      const due = creaRepo('repo2', 2);
      const progetto = path.join(dir, 'app');
      fs.mkdirSync(progetto);
      fs.writeFileSync(path.join(progetto, 'principale.dante'),
        'importa "dep/lib.dante"\nscrivi v()\n');
      const manifesto = (url, revisione) => fs.writeFileSync(
        path.join(progetto, 'dante.toml'), [
          '[progetto]', 'nome = "app"', 'ingresso = "principale.dante"', '',
          '[dipendenze]',
          `dep = { git = ${JSON.stringify(url)}` +
            (revisione ? `, revisione = "${revisione}"` : '') + ' }', '',
        ].join('\n'));
      const blocco = () => JSON.parse(
        fs.readFileSync(path.join(progetto, 'dante.blocco'), 'utf8'));
      manifesto(uno.repo, uno.commit);
      assert.strictEqual(cli(['installa'], { cwd: progetto }).status, 0);
      assert.strictEqual(cli(['esegui'], { cwd: progetto }).stdout.trim(), '1');
      // cambio URL+revisione: esegui senza installa lo rileva
      manifesto(due.repo, due.commit);
      let r = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('URL git'), r.stderr);
      // installa aggiorna davvero clone e blocco
      r = cli(['installa'], { cwd: progetto });
      assert.strictEqual(r.status, 0, r.stderr);
      assert.strictEqual(blocco().dipendenze[0].git, due.repo);
      assert.strictEqual(blocco().dipendenze[0].revisione, due.commit);
      assert.strictEqual(cli(['esegui'], { cwd: progetto }).stdout.trim(), '2');
      // URL nuova con revisione del vecchio repo: rifiuto, blocco intatto
      manifesto(uno.repo, due.commit);
      r = cli(['installa'], { cwd: progetto });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('non trovata'), r.stderr);
      assert.strictEqual(blocco().dipendenze[0].git, due.repo);
      assert.strictEqual(blocco().dipendenze[0].revisione, due.commit);
      // senza revisione: HEAD diventa quello del nuovo URL
      manifesto(uno.repo, null);
      r = cli(['installa'], { cwd: progetto });
      assert.strictEqual(r.status, 0, r.stderr);
      assert.strictEqual(blocco().dipendenze[0].git, uno.repo);
      assert.strictEqual(blocco().dipendenze[0].revisione, uno.commit);
      assert.strictEqual(cli(['esegui'], { cwd: progetto }).stdout.trim(), '1');
      // blocco con URL diversa dal manifesto: rifiutato in verifica
      const b = blocco();
      b.dipendenze[0].git = due.repo;
      fs.writeFileSync(path.join(progetto, 'dante.blocco'),
        JSON.stringify(b, null, 2) + '\n');
      r = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('dante.blocco'), r.stderr);
      // D-12: revisione-opzione e URL-opzione rifiutati prima di git
      manifesto(uno.repo, '--detach');
      r = cli(['installa'], { cwd: progetto });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('revisione non valida'), r.stderr);
      manifesto('--upload-pack=echo-pwned', null);
      r = cli(['installa'], { cwd: progetto });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('git non valido'), r.stderr);
    } finally { rimuoviDir(dir); }
  });

  // ---------- tutorial: ogni snippet dante gira, dante-errore fallisce ----------
  prova('tutorial: snippet testati', () => {
    const tutorial = fs.readFileSync(path.join(RADICE, 'docs', 'TUTORIAL.md'), 'utf8');
    const blocchi = [...tutorial.matchAll(/```(dante(?:-errore)?)\n([\s\S]*?)```/g)];
    assert.ok(blocchi.length >= 10, `pochi snippet nel tutorial: ${blocchi.length}`);
    const dir = dirTemp();
    const cwdPrima = process.cwd();
    try {
      process.chdir(dir);
      blocchi.forEach((blocco, i) => {
        const [, tipo, codice] = blocco;
        const file = path.join(dir, `snippet${i}.dante`);
        fs.writeFileSync(file, codice);
        if (tipo === 'dante-errore')
          assert.throws(() => eseguiDante(codice, { nomeFile: file }),
            undefined, `snippet ${i} doveva fallire`);
        else
          eseguiDante(codice, { nomeFile: file, chiedi: () => 'Tushi' });
      });
    } finally {
      process.chdir(cwdPrima);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  prova('manifesto D-21: chiave duplicata, versione, escape+commento', () => {
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "a"\nnome = "b"'), /chiave "nome" ripetuta/);
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "a"\n[progetto]\nversione = "1.0.0"'),
      /sezione "\[progetto\]" ripetuta/);
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "a"\nversione = "banana"'), /versione non valida/);
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "a"\nversione = "1.2"'), /versione non valida/);
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "x"\n[dipendenze]\na = { percorso = "../a", percorso = "../b" }'),
      /chiave "percorso" ripetuta/);
    // escape + # dentro le virgolette: il # è testo, non commento
    const m = leggiManifesto(
      '[progetto]\nnome = "app" # commento vero\ningresso = "a\\" # b.dante"');
    assert.strictEqual(m.nome, 'app');
    assert.strictEqual(m.ingresso, 'a" # b.dante');
    // escape invalido: errore che nomina gli escape ammessi
    assert.throws(() => leggiManifesto(
      '[progetto]\nnome = "a\\d"'), /escape ammessi/);
  });

  prova('pacchetti D-22/D-05: blocco rigoroso, impronta copre gli asset', () => {
    const dir = dirTemp();
    try {
      const progetto = path.join(dir, 'app');
      const dep = path.join(dir, 'utilita');
      fs.mkdirSync(progetto); fs.mkdirSync(dep);
      fs.writeFileSync(path.join(dep, 'lib.dante'),
        'pubblica funzione g() -> numero { restituisci 42 }\n');
      fs.writeFileSync(path.join(dep, 'dati.txt'), 'asset v1\n');
      fs.writeFileSync(path.join(progetto, 'dante.toml'),
        '[progetto]\nnome = "app"\nversione = "0.1.0"\n' +
        'ingresso = "principale.dante"\n\n[dipendenze]\n' +
        'utilita = { percorso = "../utilita" }\n');
      fs.writeFileSync(path.join(progetto, 'principale.dante'),
        'importa "utilita/lib.dante"\nscrivi g()\n');
      assert.strictEqual(cli(['installa'], { cwd: progetto }).status, 0);
      assert.strictEqual(cli(['esegui'], { cwd: progetto }).stdout.trim(), '42');
      const fileBlocco = path.join(progetto, 'dante.blocco');
      const originale = fs.readFileSync(fileBlocco, 'utf8');
      const manometti = (fn) => {
        const b = JSON.parse(originale); fn(b);
        fs.writeFileSync(fileBlocco, JSON.stringify(b, null, 2) + '\n');
        const r = cli(['esegui'], { cwd: progetto });
        assert.strictEqual(r.status, 1, r.stdout + r.stderr);
        assert.ok(r.stderr.includes('dante.blocco'), r.stderr);
        assert.ok(!r.stdout.includes('42'), 'niente esecuzione con blocco incoerente');
      };
      manometti((b) => { b.progetto = 'altro'; });
      manometti((b) => { b.versione = 99; });
      manometti((b) => {
        b.dipendenze.push({ nome: 'fantasma', tipo: 'percorso',
          percorso: '../fantasma', impronta: '0'.repeat(64) });
      });
      manometti((b) => { b.dipendenze = []; });
      manometti((b) => { b.dipendenze[0].tipo = 'git'; });
      manometti((b) => { b.dipendenze[0].percorso = '../altrove'; });
      manometti((b) => { b.dipendenze.push({ ...b.dipendenze[0] }); });
      fs.writeFileSync(fileBlocco, originale);
      assert.strictEqual(cli(['esegui'], { cwd: progetto }).status, 0);
      // D-05 residuo: modificare un asset non-.dante rompe la verifica
      fs.writeFileSync(path.join(dep, 'dati.txt'), 'asset v2\n');
      let r = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
      assert.ok(r.stderr.includes('impronta diversa'), r.stderr);
      assert.strictEqual(cli(['installa'], { cwd: progetto }).status, 0);
      assert.strictEqual(cli(['esegui'], { cwd: progetto }).status, 0);
      // nuovo file asset: anche lui entra nell'impronta
      fs.writeFileSync(path.join(dep, 'nuovo.bin'), Buffer.from([1, 2, 3]));
      r = cli(['esegui'], { cwd: progetto });
      assert.strictEqual(r.status, 1, r.stdout + r.stderr);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  prova('pacchetti: blocco verificato anche senza dipendenze', () => {
    const dir = dirTemp();
    try {
      const progetto = path.join(dir, 'app');
      fs.mkdirSync(progetto);
      // niente sezione [dipendenze]
      fs.writeFileSync(path.join(progetto, 'dante.toml'),
        '[progetto]\nnome = "app"\nversione = "0.1.0"\n' +
        'ingresso = "principale.dante"\n');
      fs.writeFileSync(path.join(progetto, 'principale.dante'),
        'scrivi 42\n');
      const fileBlocco = path.join(progetto, 'dante.blocco');
      // senza blocco: esegue
      assert.strictEqual(cli(['esegui'], { cwd: progetto }).stdout.trim(), '42');
      const ostili = [
        ['non JSON', 'questo non e json'],
        ['versione 2', JSON.stringify(
          { versione: 2, progetto: 'app', dipendenze: [] })],
        ['progetto diverso', JSON.stringify(
          { versione: 1, progetto: 'altro', dipendenze: [] })],
        ['dipendenza extra', JSON.stringify({ versione: 1, progetto: 'app',
          dipendenze: [{ nome: 'fantasma', tipo: 'percorso',
            percorso: '../fantasma', impronta: '0'.repeat(64) }] })],
        ['dipendenze non lista', JSON.stringify(
          { versione: 1, progetto: 'app', dipendenze: {} })],
        ['dipendenze null', JSON.stringify(
          { versione: 1, progetto: 'app', dipendenze: null })],
        ['blocco null', 'null'],
        ['blocco lista', '[]'],
      ];
      for (const [nome, contenuto] of ostili) {
        fs.writeFileSync(fileBlocco, contenuto + '\n');
        const r = cli(['esegui'], { cwd: progetto });
        assert.strictEqual(r.status, 1, nome + ': ' + r.stdout + r.stderr);
        assert.ok(r.stderr.includes('dante.blocco'), nome + ': ' + r.stderr);
        assert.ok(!r.stdout.includes('42'),
          nome + ': niente esecuzione con blocco ostile');
      }
      // anche testa passa dalla stessa verifica
      fs.mkdirSync(path.join(progetto, 'test'));
      fs.writeFileSync(path.join(progetto, 'test', 'prova.dante'),
        'verifica(vero, "ok")\n');
      fs.writeFileSync(fileBlocco, 'non json\n');
      assert.strictEqual(cli(['testa'], { cwd: progetto }).status, 1);
      // blocco valido senza dipendenze: accettato (scritto da installa
      // e nella forma a mano equivalente)
      assert.strictEqual(cli(['installa'], { cwd: progetto }).status, 0);
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(fileBlocco, 'utf8')),
        { versione: 1, progetto: 'app', dipendenze: [] });
      assert.strictEqual(cli(['esegui'], { cwd: progetto }).stdout.trim(), '42');
      fs.writeFileSync(fileBlocco, JSON.stringify(
        { versione: 1, progetto: 'app', dipendenze: [] }) + '\n');
      assert.strictEqual(cli(['esegui'], { cwd: progetto }).status, 0);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  return { passati, saltati };
}

if (require.main === module) {
  const n = eseguiEcosistema();
  console.log(`ecosistema: ${n.passati} PASS, 0 FAIL, ${n.saltati} SKIP`);
}
module.exports = { eseguiEcosistema };

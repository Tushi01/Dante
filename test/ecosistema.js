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
  eseguiDante, generaC, leggiManifesto, risolviDipendenze,
} = require('../dante.js');

const RADICE = path.join(__dirname, '..');
const DANTE = path.join(RADICE, 'dante.js');
let passati = 0;
function prova(nome, fn) {
  try { fn(); } catch (e) { console.error('FAIL', nome); throw e; }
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
const haCC = !spawnSync(process.env.DANTE_CC || process.env.CC || 'cc',
  ['--version']).error;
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

  prova('stdlib: esempio libreria principale', () => {
    const file = path.join(RADICE, 'esempi', 'libreria', 'principale.dante');
    const out = eseguiDante(fs.readFileSync(file, 'utf8'), { nomeFile: file });
    assert.ok(out[0].includes('TUSHI'));
    assert.ok(out.some((r) => r.includes('ipotenusa: 5')));
    assert.ok(out.some((r) => r.includes('media: 24.75')));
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
      /libreria standard non trovato/);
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
    if (git.error) { console.log('   SKIP git non disponibile'); return; }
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

  return passati;
}

if (require.main === module) {
  const n = eseguiEcosistema();
  console.log(`ecosistema: ${n} PASS, 0 FAIL`);
}
module.exports = { eseguiEcosistema };

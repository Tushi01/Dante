'use strict';
// Test 1.0 stabilita': versioni allineate (package.json, CLI, specifica,
// changelog), API pubbliche congelate documentate in docs/API.md,
// installazione riproducibile (installa.sh) e artefatti di release
// deterministici con SHA256SUMS corretti (rilascio.js).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const { VERSIONE, VERSIONE_NUMERICA } = require('../dante.js');

const RADICE = path.join(__dirname, '..');
let passati = 0;
let saltati = 0;
function prova(nome, fn) {
  let esito;
  try { esito = fn(); } catch (e) { console.error('FAIL', nome); throw e; }
  // F-05: uno SKIP non è un PASS e non deve gonfiare i conteggi
  if (esito === 'SKIP') { saltati++; console.log('SKIP', nome); return; }
  passati++; console.log('PASS', nome);
}
function leggi(rel) { return fs.readFileSync(path.join(RADICE, rel), 'utf8'); }

function eseguiStabilita() {
  passati = 0;
  saltati = 0;

  prova('stabilita: versioni allineate a 1.2.0', () => {
    assert.strictEqual(VERSIONE, 'Dante 1.2.0');
    assert.strictEqual(VERSIONE_NUMERICA, '1.2.0');
    assert.strictEqual(JSON.parse(leggi('package.json')).version, '1.2.0');
    assert.ok(leggi('SPECIFICA.md').startsWith('# Specifica di Dante (v1.1)'),
      'SPECIFICA.md deve dichiarare v1.1');
    assert.ok(leggi('CHANGELOG.md').includes('## [1.2.0]'),
      'CHANGELOG.md deve avere la sezione 1.2.0');
    const bin = spawnSync('node', [path.join(RADICE, 'bin', 'dante.js'), 'versione'],
      { encoding: 'utf8' });
    assert.strictEqual(bin.stdout.trim(), 'Dante 1.2.0');
  });

  prova('stabilita: API congelate documentate in docs/API.md', () => {
    const api = leggi('docs/API.md');
    for (const comando of ['controlla', 'esegui', 'costruisci', 'testa',
      'versione', 'formatta', 'analizza', 'nuovo', 'installa', 'lsp', 'ir'])
      assert.ok(api.includes(`dante ${comando}`), `API.md: manca dante ${comando}`);
    for (const modulo of ['std/file.dante', 'std/testo.dante',
      'std/matematica.dante', 'std/collezioni.dante', 'std/tempo.dante',
      'std/json.dante', 'std/csv.dante', 'std/processo.dante'])
      assert.ok(api.includes(modulo), `API.md: manca ${modulo}`);
    for (const codice of ['dante.errore', 'dante.sintassi', 'dante.tipo',
      'dante.nome-non-definito', 'dante.ir-non-valida',
      'dante.manifesto', 'dante.dipendenze',
      'dante.verifica', 'variabile-non-usata', 'funzione-non-usata',
      'codice-irraggiungibile', 'ombra', 'nome-non-conforme'])
      assert.ok(api.includes(codice), `API.md: manca codice ${codice}`);
    for (const formato of ['dante.toml', 'dante.blocco'])
      assert.ok(api.includes(formato), `API.md: manca ${formato}`);
  });

  prova('stabilita: release deterministica con SHA256SUMS corretti', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-rilascio-'));
    try {
      const uscite = [path.join(dir, 'a'), path.join(dir, 'b')];
      for (const uscita of uscite) {
        const r = spawnSync('node',
          [path.join(RADICE, 'rilascio.js'), '--uscita', uscita],
          { encoding: 'utf8', timeout: 60000 });
        assert.strictEqual(r.status, 0, r.stderr);
      }
      const somme = uscite.map((u) => fs.readFileSync(path.join(u, 'SHA256SUMS'), 'utf8'));
      assert.strictEqual(somme[0], somme[1], 'due release devono essere identiche');
      for (const riga of somme[0].trim().split('\n')) {
        const [impronta, nome] = riga.split(/\s+/);
        const contenuto = fs.readFileSync(path.join(uscite[0], nome));
        assert.strictEqual(
          crypto.createHash('sha256').update(contenuto).digest('hex'), impronta, nome);
      }
      const tar = zlib.gunzipSync(
        fs.readFileSync(path.join(uscite[0], 'dante-1.2.0.tar.gz')));
      assert.ok(tar.includes('dante-1.0.3/dante.js'), 'tarball senza dante.js');
      assert.ok(tar.includes('dante-1.2.0/libreria/testo.dante'),
        'tarball senza libreria standard');
      const zip = fs.readFileSync(path.join(uscite[0], 'dante-1.2.0.zip'));
      assert.strictEqual(zip.readUInt32LE(0), 0x04034b50, 'zip: firma locale');
      assert.ok(zip.includes('dante-1.2.0/installa.ps1'), 'zip senza installa.ps1');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  prova('stabilita: release indipendente da .github (clone pulito)', () => {
    // Regressione 1.0.1: con .github in CARTELLE, un clone senza
    // workflow (come GitHub, permesso Workflows assente) crashava
    // con ENOENT in rilascio.js; localmente il bug era mascherato.
    const { elencoFile } = require('../rilascio.js');
    assert.ok(!elencoFile().some((f) => f.startsWith('.github/')),
      'la release non deve includere .github');
  });

  prova('stabilita F-01: playground.html contiene il bundle corrente', () => {
    assert.ok(leggi('playground.html').includes(leggi('dante.js')),
      'playground stale: rigenera con python3 costruisci-playground.py');
  });

  prova('stabilita: installa.sh installa comando e libreria standard', () => {
    if (process.platform === 'win32') {
      console.log('   SKIP installa.sh su Windows (installa.ps1 in CI)');
      return 'SKIP';
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-installa-'));
    try {
      const prefisso = path.join(dir, 'prefisso');
      const r = spawnSync('sh',
        [path.join(RADICE, 'installa.sh'), '--prefisso', prefisso],
        { encoding: 'utf8', timeout: 60000 });
      assert.strictEqual(r.status, 0, r.stderr);
      const dante = path.join(prefisso, 'bin', 'dante');
      const versione = spawnSync(dante, ['versione'], { encoding: 'utf8' });
      assert.strictEqual(versione.stdout.trim(), 'Dante 1.2.0');
      const programma = path.join(dir, 'prova.dante');
      fs.writeFileSync(programma,
        'importa "std/testo.dante"\nscrivi maiuscolo("installato")\n');
      const esegui = spawnSync(dante, ['esegui', programma],
        { encoding: 'utf8', cwd: dir });
      assert.strictEqual(esegui.stdout.trim(), 'INSTALLATO', esegui.stderr);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  prova('stabilita F-04/F-10: manifest release esplicito, argomenti rigorosi', () => {
    const { ELENCO_RELEASE } = require('../rilascio.js');
    assert.strictEqual(ELENCO_RELEASE.length, 121,
      'la release ha 121 file (119 con progetti realistici: 100 + 17 file in esempi/progetti/ + test/progetti.js + test/fuzz.js; +2 perf: test/benchmark.js + docs/PERFORMANCE.md): aggiunte solo deliberate nel manifest');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-manifest-'));
    try {
      const copia = path.join(dir, 'copia');
      for (const rel of ELENCO_RELEASE) {
        fs.mkdirSync(path.dirname(path.join(copia, rel)), { recursive: true });
        fs.copyFileSync(path.join(RADICE, rel), path.join(copia, rel));
      }
      const rilascia = (extra = {}, env = {}) => spawnSync('node',
        [path.join(copia, 'rilascio.js'), '--uscita', path.join(dir, 'dist')],
        { encoding: 'utf8', timeout: 60000, env: { ...process.env, ...env }, ...extra });
      assert.strictEqual(rilascia().status, 0, 'copia pulita deve rilasciare');
      // file estraneo anche con estensione innocua (.txt/.md privati)
      fs.writeFileSync(path.join(copia, 'docs', 'APPUNTI-PRIVATI.txt'), 'segreto');
      let r = rilascia();
      assert.notStrictEqual(r.status, 0);
      assert.ok(r.stderr.includes('file estraneo docs/APPUNTI-PRIVATI.txt'), r.stderr);
      fs.rmSync(path.join(copia, 'docs', 'APPUNTI-PRIVATI.txt'));
      // file elencato mancante
      fs.rmSync(path.join(copia, 'docs', 'API.md'));
      r = rilascia();
      assert.notStrictEqual(r.status, 0);
      assert.ok(r.stderr.includes('docs/API.md'), r.stderr);
      fs.copyFileSync(path.join(RADICE, 'docs', 'API.md'),
        path.join(copia, 'docs', 'API.md'));
      // symlink nelle cartelle rifiutato
      if (process.platform !== 'win32') {
        fs.symlinkSync(path.join(copia, 'README.md'),
          path.join(copia, 'docs', 'collegamento.md'));
        r = rilascia();
        assert.notStrictEqual(r.status, 0);
        assert.ok(r.stderr.includes('symlink'), r.stderr);
        fs.rmSync(path.join(copia, 'docs', 'collegamento.md'));
      }
      // F-10: flag ignoto / --uscita senza valore = uso exit 2, niente stack
      for (const argomenti of [['--banana'], ['--uscita'], ['extra']]) {
        const uso = spawnSync('node',
          [path.join(copia, 'rilascio.js'), ...argomenti], { encoding: 'utf8' });
        assert.strictEqual(uso.status, 2, argomenti.join(' '));
        assert.ok(uso.stderr.includes('Uso: node rilascio.js'), uso.stderr);
        assert.ok(!uso.stderr.includes('at Object.'), 'niente stack trace');
      }
      // --uscita dentro una cartella del manifest: rifiutata, niente
      // artefatti scritti nell'albero sorgente
      for (const dentro of ['src', 'docs', path.join('esempi', 'moduli')]) {
        const rUscita = spawnSync('node',
          [path.join(copia, 'rilascio.js'), '--uscita',
           path.join(copia, dentro, 'dist')],
          { encoding: 'utf8', timeout: 60000 });
        assert.notStrictEqual(rUscita.status, 0, dentro);
        assert.ok(rUscita.stderr.includes('cartella del manifest'),
          rUscita.stderr);
        assert.ok(!fs.existsSync(path.join(copia, dentro, 'dist')), dentro);
      }
      // F-10: SOURCE_DATE_EPOCH invalido = errore italiano
      for (const valore of ['abc', '-5', '1.5']) {
        const epoch = rilascia({}, { SOURCE_DATE_EPOCH: valore });
        assert.notStrictEqual(epoch.status, 0, valore);
        assert.ok(epoch.stderr.includes('SOURCE_DATE_EPOCH non valido'), epoch.stderr);
      }
      assert.strictEqual(rilascia({}, { SOURCE_DATE_EPOCH: '1700000000' }).status, 0);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  prova('stabilita F-09: costruisci rifiuta src/ fuori dalla lista MODULI', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-costruisci-'));
    try {
      fs.copyFileSync(path.join(RADICE, 'costruisci.js'),
        path.join(dir, 'costruisci.js'));
      fs.mkdirSync(path.join(dir, 'src'));
      for (const nome of fs.readdirSync(path.join(RADICE, 'src')))
        fs.copyFileSync(path.join(RADICE, 'src', nome), path.join(dir, 'src', nome));
      assert.strictEqual(spawnSync('node', [path.join(dir, 'costruisci.js')],
        { encoding: 'utf8' }).status, 0);
      fs.writeFileSync(path.join(dir, 'src', 'nuovo-modulo.js'), "'use strict';\n");
      const r = spawnSync('node', [path.join(dir, 'costruisci.js')],
        { encoding: 'utf8' });
      assert.notStrictEqual(r.status, 0);
      assert.ok(r.stderr.includes('src/nuovo-modulo.js'), r.stderr);
      const uso = spawnSync('node',
        [path.join(dir, 'costruisci.js'), '--banana'], { encoding: 'utf8' });
      assert.strictEqual(uso.status, 2);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  prova('stabilita F-11/F-18: installa.sh rigoroso, notice MIT in bundle e C', () => {
    assert.ok(leggi('dante.js').includes('Copyright (c) 2026 Tushi'),
      'bundle senza notice MIT');
    assert.ok(leggi('dante.js').includes('licenza MIT'));
    const { generaC } = require('../dante.js');
    assert.ok(generaC('scrivi 1').includes('Copyright (c) 2026 Tushi'),
      'runtime C senza notice MIT');
    if (process.platform === 'win32') return 'SKIP';
    const script = path.join(RADICE, 'installa.sh');
    for (const argomenti of [['--banana'], ['--prefisso'], ['extra']]) {
      const r = spawnSync('sh', [script, ...argomenti], { encoding: 'utf8' });
      assert.strictEqual(r.status, 2, argomenti.join(' '));
      assert.ok(!r.stdout.includes('Installato'), 'niente falso successo');
    }
    const senzaHome = { ...process.env };
    delete senzaHome.HOME; delete senzaHome.DANTE_PREFIX;
    const r = spawnSync('sh', [script], { encoding: 'utf8', env: senzaHome });
    assert.strictEqual(r.status, 2);
    assert.ok(r.stderr.includes('HOME non impostata'), r.stderr);
  });

  return { passati, saltati };
}

if (require.main === module) {
  const n = eseguiStabilita();
  console.log(`stabilita: ${n.passati} PASS, 0 FAIL, ${n.saltati} SKIP`);
}
module.exports = { eseguiStabilita };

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

  prova('stabilita: versioni allineate a 1.1.0', () => {
    assert.strictEqual(VERSIONE, 'Dante 1.1.0');
    assert.strictEqual(VERSIONE_NUMERICA, '1.1.0');
    assert.strictEqual(JSON.parse(leggi('package.json')).version, '1.1.0');
    assert.ok(leggi('SPECIFICA.md').startsWith('# Specifica di Dante (v1.1)'),
      'SPECIFICA.md deve dichiarare v1.1');
    assert.ok(leggi('CHANGELOG.md').includes('## [1.1.0]'),
      'CHANGELOG.md deve avere la sezione 1.1.0');
    const bin = spawnSync('node', [path.join(RADICE, 'bin', 'dante.js'), 'versione'],
      { encoding: 'utf8' });
    assert.strictEqual(bin.stdout.trim(), 'Dante 1.1.0');
  });

  prova('stabilita: API congelate documentate in docs/API.md', () => {
    const api = leggi('docs/API.md');
    for (const comando of ['controlla', 'esegui', 'costruisci', 'testa',
      'versione', 'formatta', 'analizza', 'nuovo', 'installa', 'lsp', 'ir'])
      assert.ok(api.includes(`dante ${comando}`), `API.md: manca dante ${comando}`);
    for (const modulo of ['std/file.dante', 'std/testo.dante',
      'std/matematica.dante', 'std/collezioni.dante', 'std/tempo.dante'])
      assert.ok(api.includes(modulo), `API.md: manca ${modulo}`);
    for (const codice of ['dante.errore', 'dante.manifesto', 'dante.dipendenze',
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
        fs.readFileSync(path.join(uscite[0], 'dante-1.1.0.tar.gz')));
      assert.ok(tar.includes('dante-1.0.3/dante.js'), 'tarball senza dante.js');
      assert.ok(tar.includes('dante-1.1.0/libreria/testo.dante'),
        'tarball senza libreria standard');
      const zip = fs.readFileSync(path.join(uscite[0], 'dante-1.1.0.zip'));
      assert.strictEqual(zip.readUInt32LE(0), 0x04034b50, 'zip: firma locale');
      assert.ok(zip.includes('dante-1.1.0/installa.ps1'), 'zip senza installa.ps1');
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
      assert.strictEqual(versione.stdout.trim(), 'Dante 1.1.0');
      const programma = path.join(dir, 'prova.dante');
      fs.writeFileSync(programma,
        'importa "std/testo.dante"\nscrivi maiuscolo("installato")\n');
      const esegui = spawnSync(dante, ['esegui', programma],
        { encoding: 'utf8', cwd: dir });
      assert.strictEqual(esegui.stdout.trim(), 'INSTALLATO', esegui.stderr);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  return { passati, saltati };
}

if (require.main === module) {
  const n = eseguiStabilita();
  console.log(`stabilita: ${n.passati} PASS, 0 FAIL, ${n.saltati} SKIP`);
}
module.exports = { eseguiStabilita };

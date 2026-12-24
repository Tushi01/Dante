#!/usr/bin/env node
'use strict';
// Release riproducibile di Dante (1.0): costruisce in dist/
//   dante-<versione>.tar.gz, dante-<versione>.zip, SHA256SUMS
// in modo deterministico: elenco file esplicito e ordinato, timestamp
// fissi (SOURCE_DATE_EPOCH o 0), uid/gid 0, modi normalizzati. Due
// esecuzioni sullo stesso albero producono byte identici (testato in
// test/stabilita.js). Zero dipendenze: tar/zip scritti a mano.
// Uso: node rilascio.js [--uscita CARTELLA]
// Firma GPG: processo documentato in docs/RILASCIO.md; la chiave e' di
// Tushi e non viene generata ne' usata da questo script.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const RADICE = __dirname;
const FILE = [
  'README.md', 'SPECIFICA.md', 'CHANGELOG.md', 'LICENSE', 'CONTRIBUTING.md',
  'package.json', 'dante.js', 'costruisci.js', 'costruisci-playground.py',
  'rilascio.js', 'installa.sh', 'installa.ps1', 'playground.html',
  '.gitattributes',
];
// .github esclusa di proposito: la CI non fa parte della release e su
// GitHub il workflow puo' non esserci (permesso Workflows): includerla
// rompeva la generazione in clone pulito (ENOENT) e rendeva gli
// artefatti dipendenti dalla sua presenza. Regressione: test/stabilita.js.
const CARTELLE = ['bin', 'src', 'libreria', 'esempi', 'docs', 'test'];
const ESEGUIBILI = new Set(['installa.sh', 'bin/dante.js', 'rilascio.js', 'costruisci.js']);

// F-04: nelle cartelle di release entrano solo file attesi; un file
// estraneo (privato, .DS_Store, backup) o un symlink fa fallire la
// generazione invece di finire nell'artefatto o sparire in silenzio.
const ESTENSIONI_RELEASE = new Set([
  '.js', '.md', '.dante', '.txt', '.json', '.html', '.py', '.sh', '.ps1',
]);
function elencoFile() {
  const trovati = [...FILE];
  const visita = (rel) => {
    for (const voce of fs.readdirSync(path.join(RADICE, rel), { withFileTypes: true })) {
      const percorso = `${rel}/${voce.name}`;
      if (voce.isSymbolicLink())
        throw new Error(`release: symlink non ammesso in ${percorso} (rimuovilo o sostituiscilo con un file vero)`);
      if (voce.isDirectory()) {
        if (voce.name.startsWith('.'))
          throw new Error(`release: cartella nascosta non ammessa: ${percorso}`);
        visita(percorso);
      } else if (voce.isFile()) {
        if (voce.name.startsWith('.') ||
            !ESTENSIONI_RELEASE.has(path.extname(voce.name)))
          throw new Error(`release: file inatteso ${percorso} (se deve stare nella release, aggiungi l'estensione a ESTENSIONI_RELEASE in rilascio.js)`);
        trovati.push(percorso);
      } else {
        throw new Error(`release: voce non regolare non ammessa: ${percorso}`);
      }
    }
  };
  for (const cartella of CARTELLE) visita(cartella);
  return trovati.sort();
}

function versione() {
  const pacchetto = JSON.parse(fs.readFileSync(path.join(RADICE, 'package.json'), 'utf8'));
  const { VERSIONE_NUMERICA } = require('./dante.js');
  if (pacchetto.version !== VERSIONE_NUMERICA)
    throw new Error(`versione incoerente: package.json ${pacchetto.version} != dante.js ${VERSIONE_NUMERICA} (rigenera il bundle?)`);
  const { costruisciBundle } = require('./costruisci.js');
  if (fs.readFileSync(path.join(RADICE, 'dante.js'), 'utf8') !== costruisciBundle())
    throw new Error('dante.js non aggiornato rispetto a src/: esegui node costruisci.js');
  return pacchetto.version;
}

// ---- tar (ustar) deterministico ----
function intestazioneTar(nome, dimensione, modo, mtime) {
  if (nome.length > 100) throw new Error(`nome troppo lungo per tar: ${nome}`);
  const buf = Buffer.alloc(512, 0);
  const scrivi = (testo, inizio, lunghezza) =>
    buf.write(testo, inizio, lunghezza, 'utf8');
  const ottale = (valore, inizio, lunghezza) =>
    scrivi(valore.toString(8).padStart(lunghezza - 1, '0') + '\0', inizio, lunghezza);
  scrivi(nome, 0, 100);
  ottale(modo, 100, 8);
  ottale(0, 108, 8); // uid
  ottale(0, 116, 8); // gid
  ottale(dimensione, 124, 12);
  ottale(mtime, 136, 12);
  buf.fill(0x20, 148, 156); // checksum: spazi durante il calcolo
  buf.write('0', 156, 1); // file regolare
  scrivi('ustar\0', 257, 6);
  scrivi('00', 263, 2);
  let somma = 0;
  for (const byte of buf) somma += byte;
  scrivi(somma.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return buf;
}

function creaTarGz(voci, mtime) {
  const parti = [];
  for (const voce of voci) {
    parti.push(intestazioneTar(voce.nome, voce.contenuto.length, voce.modo, mtime));
    parti.push(voce.contenuto);
    const resto = voce.contenuto.length % 512;
    if (resto) parti.push(Buffer.alloc(512 - resto, 0));
  }
  parti.push(Buffer.alloc(1024, 0)); // fine archivio
  return zlib.gzipSync(Buffer.concat(parti), { level: 9, mtime: 0 });
}

// ---- zip deterministico (deflate, data fissa 1980-01-01) ----
const TABELLA_CRC = (() => {
  const tabella = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabella[n] = c;
  }
  return tabella;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = TABELLA_CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function creaZip(voci) {
  const locali = [];
  const centrali = [];
  let offset = 0;
  for (const voce of voci) {
    const nome = Buffer.from(voce.nome, 'utf8');
    const compresso = zlib.deflateRawSync(voce.contenuto, { level: 9 });
    const crc = crc32(voce.contenuto);
    const locale = Buffer.alloc(30);
    locale.writeUInt32LE(0x04034b50, 0);
    locale.writeUInt16LE(20, 4); // versione minima
    locale.writeUInt16LE(0x0800, 6); // nomi UTF-8
    locale.writeUInt16LE(8, 8); // deflate
    locale.writeUInt16LE(0, 10); // ora DOS 00:00:00
    locale.writeUInt16LE(0x21, 12); // data DOS 1980-01-01
    locale.writeUInt32LE(crc, 14);
    locale.writeUInt32LE(compresso.length, 18);
    locale.writeUInt32LE(voce.contenuto.length, 22);
    locale.writeUInt16LE(nome.length, 26);
    locali.push(locale, nome, compresso);

    const centrale = Buffer.alloc(46);
    centrale.writeUInt32LE(0x02014b50, 0);
    centrale.writeUInt16LE(0x0314, 4); // creato su Unix, versione 20
    centrale.writeUInt16LE(20, 6);
    centrale.writeUInt16LE(0x0800, 8);
    centrale.writeUInt16LE(8, 10);
    centrale.writeUInt16LE(0, 12);
    centrale.writeUInt16LE(0x21, 14);
    centrale.writeUInt32LE(crc, 16);
    centrale.writeUInt32LE(compresso.length, 20);
    centrale.writeUInt32LE(voce.contenuto.length, 24);
    centrale.writeUInt16LE(nome.length, 28);
    centrale.writeUInt32LE((voce.modo << 16) >>> 0, 38); // attributi Unix
    centrale.writeUInt32LE(offset, 42);
    centrali.push(centrale, nome);
    offset += locale.length + nome.length + compresso.length;
  }
  const inizioCentrale = offset;
  const dimensioneCentrale = centrali.reduce((s, b) => s + b.length, 0);
  const fine = Buffer.alloc(22);
  fine.writeUInt32LE(0x06054b50, 0);
  fine.writeUInt16LE(voci.length, 8);
  fine.writeUInt16LE(voci.length, 10);
  fine.writeUInt32LE(dimensioneCentrale, 12);
  fine.writeUInt32LE(inizioCentrale, 16);
  return Buffer.concat([...locali, ...centrali, fine]);
}

function costruisciRilascio(uscita) {
  const ver = versione();
  const prefisso = `dante-${ver}`;
  const mtime = Number(process.env.SOURCE_DATE_EPOCH || 0);
  const voci = elencoFile().map((rel) => ({
    nome: `${prefisso}/${rel}`,
    contenuto: fs.readFileSync(path.join(RADICE, rel)),
    modo: ESEGUIBILI.has(rel) ? 0o755 : 0o644,
  }));
  fs.mkdirSync(uscita, { recursive: true });
  const artefatti = [
    [`${prefisso}.tar.gz`, creaTarGz(voci, mtime)],
    [`${prefisso}.zip`, creaZip(voci)],
  ];
  const righe = [];
  for (const [nome, contenuto] of artefatti) {
    fs.writeFileSync(path.join(uscita, nome), contenuto);
    const impronta = crypto.createHash('sha256').update(contenuto).digest('hex');
    righe.push(`${impronta}  ${nome}`);
    console.log(`${nome} (${contenuto.length} byte) sha256:${impronta}`);
  }
  fs.writeFileSync(path.join(uscita, 'SHA256SUMS'), righe.join('\n') + '\n');
  console.log(`SHA256SUMS scritto in ${uscita} (${voci.length} file, versione ${ver})`);
  return { versione: ver, artefatti: artefatti.map(([nome]) => nome) };
}

if (require.main === module) {
  const indice = process.argv.indexOf('--uscita');
  const uscita = indice >= 0
    ? path.resolve(process.argv[indice + 1])
    : path.join(RADICE, 'dist');
  try {
    costruisciRilascio(uscita);
  } catch (e) {
    console.error(`Errore rilascio: ${e.message}`);
    process.exit(1);
  }
}
module.exports = { costruisciRilascio, elencoFile };

'use strict';
// Benchmark Dante Systems M12 riproducibile: NON in suite obbligatoria
// (tempi su VM condivisa oscillano; la suite verifica correttezza,
// questo script misura). Uso: node test/benchmark-sistemi.js
// [--ripetizioni N]. Metodo: mediana di N ripetizioni (default 3),
// tempi host wall-clock (performance.now), QEMU TCG senza KVM,
// seriale stdio/socket, timestamp per riga per le fasi kernel.
// Ambiente stampato in testa: i numeri valgono per quella macchina,
// ordini di grandezza, non decimali. Nessuna ottimizzazione e stata
// fatta sulla base di queste misure in M12 (stabilizzazione).
// Misure: build kernel Dante OS/seriale/stress, dimensione ELF,
// boot a prompt Dante OS, syscall flood ring3 (200k tick + 1000
// scrivi, boot incluso: limite superiore per syscall), context
// switch cooperativo (100k cedi), frame alloca/libera (20k cicli),
// lettura FAT32 (4 x 512 KiB, checksum verificato), stress totale.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const RADICE = path.join(__dirname, '..');
let ripetizioni = 3;
const argomenti = process.argv.slice(2);
for (let i = 0; i < argomenti.length; i++) {
  if (argomenti[i] === '--ripetizioni')
    ripetizioni = Math.max(1, Number(argomenti[++i]) || 3);
  else { console.error(`argomento sconosciuto: ${argomenti[i]}`); process.exit(2); }
}
const mediana = (v) => {
  const o = [...v].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};
const versione = (cmd, args = ['--version']) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  return r.error ? 'assente' : (r.stdout || r.stderr).split('\n')[0].trim();
};
for (const s of ['qemu-system-x86_64', 'ld', 'objcopy'])
  if (spawnSync(s, ['--version']).error) {
    console.error(`benchmark sistemi: manca ${s}, niente misure simulate`);
    process.exit(2);
  }
const cpu = (fs.readFileSync('/proc/cpuinfo', 'utf8')
  .match(/model name\s*:\s*(.+)/) || [])[1] || 'sconosciuta';
console.log('Ambiente:');
console.log(`  CPU host: ${cpu} (${os.cpus().length} vCPU, VM condivisa)`);
console.log(`  Node ${process.version}, ${versione('clang')}`);
console.log(`  ${versione('qemu-system-x86_64')} (TCG, niente KVM)`);
console.log(`  ripetizioni: ${ripetizioni}, mediana riportata`);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-bench-'));
function costruisci(sorgente, target, nome) {
  const uscita = path.join(dir, nome + '.elf');
  const inizio = performance.now();
  const r = spawnSync(process.execPath,
    [path.join(RADICE, 'dante.js'), 'costruisci', sorgente,
     '--target', target, '--uscita', uscita],
    { encoding: 'utf8' });
  const ms = performance.now() - inizio;
  if (r.status !== 0) throw new Error(`build ${nome}: ${r.stderr.slice(-500)}`);
  return { ms, uscita, boot: path.join(dir, nome + '.boot.elf') };
}
function qemu(args, timeout = 60000) {
  const inizio = performance.now();
  const r = spawnSync('qemu-system-x86_64', args,
    { encoding: 'utf8', timeout });
  return { ms: performance.now() - inizio, stdout: r.stdout, status: r.status };
}
const serialeStdio = ['-serial', 'stdio', '-display', 'none',
  '-monitor', 'none', '-device', 'isa-debug-exit,iobase=0x501,iosize=4'];
// formatter FAT32 host dichiarato (stesso di test/sistemi.js)
function formattaFat32(percorso) {
  const totale = 70000, spc = 1, riservati = 32, nfats = 2;
  let fatsz = 1;
  for (;;) {
    const cluster = Math.floor((totale - riservati - nfats * fatsz) / spc);
    const serve = Math.ceil((cluster + 2) * 4 / 512);
    if (serve <= fatsz) break;
    fatsz = serve;
  }
  const fd = fs.openSync(percorso, 'w');
  fs.ftruncateSync(fd, totale * 512);
  const bs = Buffer.alloc(512);
  bs[0] = 0xeb; bs[1] = 0x58; bs[2] = 0x90;
  bs.write('DANTE   ', 3, 'ascii');
  bs.writeUInt16LE(512, 11); bs[13] = spc;
  bs.writeUInt16LE(riservati, 14); bs[16] = nfats;
  bs[21] = 0xf8; bs.writeUInt16LE(63, 24); bs.writeUInt16LE(255, 26);
  bs.writeUInt32LE(totale, 32); bs.writeUInt32LE(fatsz, 36);
  bs.writeUInt32LE(2, 44); bs.writeUInt16LE(1, 48);
  bs.writeUInt16LE(6, 50); bs[64] = 0x80; bs[66] = 0x29;
  bs.writeUInt32LE(0xda9e0001, 67);
  bs.write('DANTE OS   ', 71, 'ascii'); bs.write('FAT32   ', 82, 'ascii');
  bs[510] = 0x55; bs[511] = 0xaa;
  fs.writeSync(fd, bs, 0, 512, 0); fs.writeSync(fd, bs, 0, 512, 6 * 512);
  const fsinfo = Buffer.alloc(512);
  fsinfo.writeUInt32LE(0x41615252, 0); fsinfo.writeUInt32LE(0x61417272, 484);
  fsinfo.writeUInt32LE(0xffffffff, 488); fsinfo.writeUInt32LE(0xffffffff, 492);
  fsinfo.writeUInt32LE(0xaa550000, 508);
  fs.writeSync(fd, fsinfo, 0, 512, 512);
  fs.writeSync(fd, fsinfo, 0, 512, 7 * 512);
  for (let f = 0; f < nfats; f++) {
    const fat = Buffer.alloc(512);
    fat.writeUInt32LE(0x0ffffff8, 0); fat.writeUInt32LE(0xffffffff, 4);
    fat.writeUInt32LE(0x0fffffff, 8);
    fs.writeSync(fd, fat, 0, 512, (riservati + f * fatsz) * 512);
  }
  fs.closeSync(fd);
}

const risultati = [];
const registra = (nome, ms, nota) =>
  risultati.push([nome, ms, nota]);

// build + dimensioni
const sorgenti = [
  ['seriale', 'esempi/sistemi/seriale.dante'],
  ['dante-os', 'esempi/sistemi/dante-os/principale.dante'],
  ['stress', 'esempi/sistemi/stress.dante'],
  ['benchmark', 'esempi/sistemi/benchmark.dante'],
  ['utente', 'esempi/sistemi/utente.dante'],
];
const build = {};
for (const [nome, rel] of sorgenti) {
  const tempi = [];
  for (let i = 0; i < ripetizioni; i++)
    tempi.push(costruisci(path.join(RADICE, rel), 'x86_64-none', nome).ms);
  build[nome] = costruisci(path.join(RADICE, rel), 'x86_64-none', nome);
  const dimElf = fs.statSync(build[nome].uscita).size;
  const dimBoot = fs.statSync(build[nome].boot).size;
  registra(`build kernel ${nome}`, mediana(tempi),
    `ELF ${dimElf} byte, boot ${dimBoot} byte`);
}
const flood = costruisci(
  path.join(RADICE, 'esempi/sistemi/utente-flood.dante'),
  'x86_64-utente', 'utente-flood');

// boot a prompt Dante OS via socket seriale (python3, come nei test)
{
  const script = [
    'import socket,subprocess,time,os,sys',
    'ser=sys.argv[1]',
    'if os.path.exists(ser): os.unlink(ser)',
    "q=subprocess.Popen(['qemu-system-x86_64','-kernel',sys.argv[2],",
    " '-serial','unix:'+ser+',server','-display','none','-monitor','none',",
    " '-device','isa-debug-exit,iobase=0x501,iosize=4'],stderr=subprocess.DEVNULL)",
    's=socket.socket(socket.AF_UNIX)',
    'for _ in range(200):',
    '    try: s.connect(ser);break',
    '    except OSError: time.sleep(0.01)',
    's.settimeout(15); buf=b""',
    "while b'dante> ' not in buf: buf+=s.recv(4096)",
    "s.sendall(b'esci\\n')",
    "while b'DANTE-OS-OK' not in buf: buf+=s.recv(4096)",
    'q.wait(timeout=10)',
  ].join('\n');
  const tempi = [];
  for (let i = 0; i < ripetizioni; i++) {
    const inizio = performance.now();
    const r = spawnSync('python3', ['-c', script,
      path.join(dir, `bench-prompt-${i}.sock`), build['dante-os'].boot],
      { encoding: 'utf8', timeout: 30000 });
    if (r.status !== 0) throw new Error('boot prompt: ' + r.stderr);
    tempi.push(performance.now() - inizio);
  }
  registra('boot Dante OS a prompt (+esci, processo python incluso)',
    mediana(tempi), 'limite superiore, avvio python/QEMU inclusi');
}

// syscall flood ring3
{
  const tempi = [];
  for (let i = 0; i < ripetizioni; i++) {
    const r = qemu(['-kernel', build.utente.boot, '-initrd',
      flood.uscita + '.bin', ...serialeStdio], 30000);
    if (!r.stdout.includes('FLOOD-OK')) throw new Error('flood: ' + r.stdout);
    tempi.push(r.ms);
  }
  const ms = mediana(tempi);
  registra('syscall flood 200k tick + 1000 scrivi (boot incluso)', ms,
    `<= ${(ms * 1000 / 201000).toFixed(2)} us/syscall limite superiore`);
}

// fasi kernel benchmark con timestamp per riga
function fasiBenchmark(immagine) {
  return new Promise((risolvi, rifiuta) => {
    const inizio = performance.now();
    const q = spawn('qemu-system-x86_64',
      ['-kernel', build.benchmark.boot,
       '-drive', `file=${immagine},format=raw,if=ide,index=0`,
       ...serialeStdio]);
    let buf = '';
    const righe = [];
    const timer = setTimeout(() => { q.kill(); rifiuta(new Error('timeout benchmark')); }, 90000);
    q.stdout.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        righe.push([performance.now() - inizio, buf.slice(0, i)]);
        buf = buf.slice(i + 1);
      }
    });
    q.on('close', () => { clearTimeout(timer); risolvi(righe); });
    q.on('error', rifiuta);
  });
}
(async () => {
  const immagine = path.join(dir, 'bench.img');
  formattaFat32(immagine);
  // prima esecuzione prepara GRANDE.BIN (scrittura non misurata)
  let righe = await fasiBenchmark(immagine);
  if (!righe.some(([, r]) => r === 'BENCH-OK'))
    throw new Error('benchmark prepara: ' + JSON.stringify(righe));
  let checksumAtteso = 0;
  for (let i = 0; i < 524288; i++) checksumAtteso += (i * 7 + 3) % 251;
  checksumAtteso *= 4;
  const cedi = [], frame = [], fat = [];
  let switchTotali = 0;
  for (let i = 0; i < ripetizioni; i++) {
    righe = await fasiBenchmark(immagine);
    const t = Object.fromEntries(righe.map(([ms, r]) => [r.split(' ')[0], ms]));
    const rigaCedi = righe.find(([, r]) => r.startsWith('BENCH-CEDI'));
    switchTotali = Number(rigaCedi[1].split(' ')[1]);
    const rigaFat = righe.find(([, r]) => r.startsWith('BENCH-FAT32-LEGGI'));
    if (Number(rigaFat[1].split(' ')[1]) !== checksumAtteso)
      throw new Error(`checksum FAT32 ${rigaFat[1]} != ${checksumAtteso}`);
    cedi.push(t['BENCH-CEDI'] - t['BENCH-INIZIO']);
    frame.push(t['BENCH-FRAME'] - t['BENCH-CEDI']);
    fat.push(t['BENCH-FAT32-LEGGI'] - t['BENCH-FRAME']);
  }
  registra(`context switch cedi x100000 (${switchTotali} switch contati)`,
    mediana(cedi), `${(mediana(cedi) * 1000 / switchTotali).toFixed(2)} us/switch`);
  registra('frame alloca+libera x20000', mediana(frame),
    `${(mediana(frame) * 1000 / 20000).toFixed(2)} us/ciclo`);
  registra('lettura FAT32 4x512KiB (byte per byte via VFS)', mediana(fat),
    `${(2 / (mediana(fat) / 1000)).toFixed(2)} MiB/s, checksum esatto`);

  // stress totale
  {
    const tempi = [];
    for (let i = 0; i < ripetizioni; i++) {
      const img = path.join(dir, `bench-stress-${i}.img`);
      formattaFat32(img);
      const r = qemu(['-kernel', build.stress.boot,
        '-drive', `file=${img},format=raw,if=ide,index=0`,
        ...serialeStdio], 90000);
      if (!r.stdout.includes('STRESS-OK')) throw new Error('stress: ' + r.stdout);
      tempi.push(r.ms);
    }
    registra('stress M12 totale (8 task, frame, FAT32 512KiB+200 file)',
      mediana(tempi), 'transcript contatori in test/sistemi.js');
  }

  console.log('\nRisultati (mediana ms):');
  for (const [nome, ms, nota] of risultati)
    console.log(`  ${nome}: ${ms.toFixed(1)} ms (${nota})`);
})().catch((e) => { console.error('benchmark sistemi FAIL:', e.message); process.exit(1); });

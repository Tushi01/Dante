'use strict';
// Dante Systems: test permanenti profilo freestanding x86_64-none.
// SKIP dichiarati solo se manca uno strumento esterno (qemu/clang/gcc/
// objcopy/readelf): SKIP non è mai PASS.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  controllaTipi, eseguiDante, generaIR, generaIRSystems, verificaIRSystems,
  generaCFreestanding, layoutTipo, formattaDante,
} = require('../dante.js');

let passati = 0, saltati = 0;
function prova(nome, fn) {
  try { fn(); } catch (e) { console.error('FAIL', nome); throw e; }
  passati++; console.log('PASS', nome);
}
function salta(nome, motivo) { saltati++; console.log('SKIP', nome, '-', motivo); }
function haStrumento(nome) {
  return !spawnSync(nome, ['--version'], { encoding: 'utf8' }).error;
}

prova('layout tipi fissi x86_64-none', () => {
  const attesi = { u8: 1, u16: 2, u32: 4, u64: 8, i8: 1, i16: 2, i32: 4,
    i64: 8, usize: 8, isize: 8, booleano: 1 };
  for (const [tipo, dim] of Object.entries(attesi)) {
    assert.strictEqual(layoutTipo(tipo).dimensione, dim, tipo);
    assert.strictEqual(layoutTipo(tipo).allineamento, dim, tipo);
  }
  assert.strictEqual(layoutTipo('puntatore[u8]').dimensione, 8);
  assert.strictEqual(layoutTipo('testo'), null);
});

prova('dimensione_di/allineamento_di nei tipi e interprete', () => {
  assert.deepStrictEqual(
    eseguiDante('scrivi dimensione_di(u64), allineamento_di(u16), dimensione_di(booleano)'),
    ['8 2 1']);
  assert.throws(() => controllaTipi('x = dimensione_di(testo)'),
    /non per testo/);
});

prova('conversioni esplicite e wrap definito', () => {
  assert.deepStrictEqual(eseguiDante(
    'x: u8 = u8(255)\nscrivi x + u8(1), u8(u16(511)), i8(u8(200)), \'A\''),
    ['0 255 -56 65']);
  assert.throws(() => controllaTipi('x: u8 = u8(256)'), /non sta in u8/);
  assert.throws(() => controllaTipi('x: u8 = 5'), /tipi non si mescolano/);
  assert.throws(() => controllaTipi('x = u8(1) + u16(1)'), /tipi fissi diversi|non si mescolano|u8.*u16/);
});

prova('pericoloso: intrinseci e deref fuori blocco rifiutati', () => {
  assert.throws(() => controllaTipi('funzione avvio() { scrivi_porta_u8(u16(1016), u8(65)) }'),
    /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione avvio() { p: puntatore[u8] = puntatore[u8](usize(4096)) }'),
    /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione avvio(p: puntatore[u8]) -> u8 { restituisci *p }'),
    /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione avvio(p: puntatore[testo]) { pericoloso { x = *p } }'),
    /non è ammesso/);
});

prova('interprete: intrinseci hardware rifiutati, mai simulati', () => {
  assert.throws(() => eseguiDante(
    'funzione f() { pericoloso { scrivi_porta_u8(u16(1016), u8(65)) } }\nf()'),
    /intrinseco hardware/);
});

prova('IR hosted rifiuta systems con diagnostica chiara', () => {
  assert.throws(() => generaIR('x: u8 = u8(1)\nscrivi x'),
    /--target x86_64-none/);
});

prova('IR systems: entry avvio obbligatoria, niente top-level', () => {
  assert.throws(() => generaIRSystems('funzione f() {}'), /funzione avvio/);
  assert.throws(() => generaIRSystems('scrivi 1\nfunzione avvio() {}'),
    /niente codice eseguibile/);
});

prova('verificatore IR systems: IR a mano invalida rifiutata', () => {
  const base = generaIRSystems(
    'funzione avvio() { pericoloso { scrivi_porta_u8(u16(1016), u8(65)) } }');
  const fuori = JSON.parse(JSON.stringify(base));
  fuori.funzioni[0].corpo = fuori.funzioni[0].corpo[0].corpo;
  assert.throws(() => verificaIRSystems(fuori), /fuori da pericoloso/);
  const ignota = JSON.parse(JSON.stringify(base));
  ignota.funzioni[0].corpo = [{ op: 'espressione', expr: {
    op: 'chiamata', nome: 'inesistente', argomenti: [], tipo: 'niente' } }];
  assert.throws(() => verificaIRSystems(ignota), /funzione sconosciuta/);
  const dim = generaIRSystems('funzione avvio() { x: usize = dimensione_di(u64) }');
  const dimFalsa = JSON.parse(JSON.stringify(dim));
  dimFalsa.funzioni[0].corpo[0].expr.valore = 4;
  assert.throws(() => verificaIRSystems(dimFalsa), /layout 8/);
});

prova('C freestanding: niente libc/runtime standard', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'esempi', 'sistemi', 'seriale.dante'), 'utf8');
  const c = generaCFreestanding(generaIRSystems(src));
  for (const vietato of ['stdio.h', 'stdlib.h', 'string.h', 'malloc',
    'printf', 'DanteValore', 'dante_ref'])
    assert.ok(!c.includes(vietato), vietato);
  assert.ok(c.includes('dante_avvio'));
  assert.ok(c.includes('outb'));
});

prova('formatter pericoloso/bitwise/carattere idempotente', () => {
  const src = "funzione avvio() {\n    pericoloso {\n        x: u8 = 'A' & u8(0x0F) << u8(1)\n    }\n}\n";
  const una = formattaDante(src);
  assert.strictEqual(formattaDante(una), una);
});

prova('CLI target sconosciuto: errore uso, niente supportato a parole', () => {
  const r = spawnSync(process.execPath,
    [path.join(__dirname, '..', 'dante.js'), 'costruisci',
     path.join(__dirname, '..', 'esempi', 'sistemi', 'seriale.dante'),
     '--target', 'aarch64-none'],
    { encoding: 'utf8' });
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /target non supportato.*pianificati, non implementati/);
});

// SKIP disaggregati (M1): ogni prova build/boot saltata conta da sola,
// mai collassata. Toolchain allineata alla CLI: clang O gcc (fallback),
// più binutils GNU; build freestanding provata solo su Linux (ld/objcopy
// GNU), altre piattaforme SKIP dichiarati per prova.
const PROVE_QEMU = [
  'boot QEMU: seriale COM1 esatta, exit pulito',
  'boot QEMU M11a: page fault catturato da handler Dante',
  'boot QEMU M11b: timer PIT, 5 tick contati in Dante',
  'boot QEMU M12: scheduler cooperativo, interleaving esatto',
  'boot QEMU M14: Dante OS shell seriale IRQ, scheduler+ramfs+tastiera',
  'boot QEMU M11c: allocatore fisico, esaurimento e riuso',
  'boot QEMU M11b: tastiera PS/2 via sendkey',
  'boot QEMU K01: panic seriale default senza handler',
  'boot QEMU M4: CPU senza long mode, BOOT-NO-LM dichiarato',
  'boot QEMU M5: memoria virtuale W^X, demand RO/NX, unmap+TLB, guard',
  'boot QEMU K02: heap azzerato al boot',
  'boot QEMU M6: PCI enumerazione + disco ATA PIO lettura/scrittura',
  'boot QEMU M6: disco assente dichiarato, niente hang',
  'boot QEMU M6: CD-ROM ATAPI rifiutato dichiarato, niente hang',
];
const mancanti = ['ld', 'objcopy', 'readelf', 'nm']
  .filter((s) => !haStrumento(s));
if (!haStrumento('clang') && !haStrumento('gcc'))
  mancanti.push('clang/gcc');
if (process.platform !== 'linux')
  mancanti.push(`piattaforma ${process.platform} (build freestanding provata su Linux)`);
if (mancanti.length) {
  salta('build freestanding ELF64 senza dipendenze dinamiche',
    `mancano: ${mancanti.join(', ')}`);
  salta('M3 ELF W^X, alias target, --mappa, build deterministica',
    `mancano: ${mancanti.join(', ')}`);
  for (const nome of PROVE_QEMU)
    salta(nome, `mancano: ${mancanti.join(', ')}`);
} else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-systems-'));
  const uscita = path.join(dir, 'kernel.elf');
  prova('build freestanding ELF64 senza dipendenze dinamiche', () => {
    const r = spawnSync(process.execPath,
      [path.join(__dirname, '..', 'dante.js'), 'costruisci',
       path.join(__dirname, '..', 'esempi', 'sistemi', 'seriale.dante'),
       '--target', 'x86_64-none', '--uscita', uscita],
      { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    const intestazione = spawnSync('readelf', ['-h', uscita], { encoding: 'utf8' }).stdout;
    assert.match(intestazione, /Class:\s+ELF64/);
    assert.match(intestazione, /Machine:\s+Advanced Micro Devices X86-64/);
    const segmenti = spawnSync('readelf', ['-l', uscita], { encoding: 'utf8' }).stdout;
    assert.ok(!/INTERP|DYNAMIC/.test(segmenti), segmenti);
    const indefiniti = spawnSync('nm', ['-u', uscita], { encoding: 'utf8' }).stdout.trim();
    assert.strictEqual(indefiniti, '');
    const simboli = spawnSync('nm', [uscita], { encoding: 'utf8' }).stdout;
    assert.match(simboli, / T _start$/m);
    assert.match(simboli, / T dante_avvio$/m);
    assert.ok(fs.existsSync(path.join(dir, 'kernel.boot.elf')));
  });
  prova('M3 ELF W^X, alias target, --mappa, build deterministica', () => {
    const crypto = require('crypto');
    const hash = (f) => crypto.createHash('sha256')
      .update(fs.readFileSync(f)).digest('hex');
    // segmenti kernel: RX + RW, mai W+E insieme; wrapper RX + R
    for (const [file, attesi] of [[uscita, ['R E', 'RW']],
        [path.join(dir, 'kernel.boot.elf'), ['R E', 'R']]]) {
      const seg = spawnSync('readelf', ['-lW', file], { encoding: 'utf8' }).stdout;
      const load = seg.split('\n').filter((r) => / LOAD /.test(r))
        .map((r) => r.trim().match(/(RWE|R E|RW|R)\s+0x[0-9a-f]+$/)[1]);
      assert.deepStrictEqual(load, attesi, seg);
      assert.ok(!/RWE|R W E/.test(seg), seg);
    }
    const sezioni = spawnSync('readelf', ['-SW', uscita], { encoding: 'utf8' }).stdout;
    assert.match(sezioni, /\.text\s+PROGBITS\s+\S+\s+\S+\s+\S+\s+\S+\s+AX/);
    assert.match(sezioni, /\.rodata\s+PROGBITS\s+\S+\s+\S+\s+\S+\s+\S+\s+A\s/);
    assert.match(sezioni, /\.data\s+PROGBITS\s+\S+\s+\S+\s+\S+\s+\S+\s+WA/);
    assert.match(sezioni, /\.bss\s+NOBITS\s+\S+\s+\S+\s+\S+\s+\S+\s+WA/);
    const simboli = spawnSync('nm', [uscita], { encoding: 'utf8' }).stdout;
    for (const sym of ['__inizio_testo', '__fine_testo', '__inizio_dati', '__fine_dati'])
      assert.match(simboli, new RegExp(' ' + sym + '$', 'm'), sym);
    // alias + mappa + determinismo byte-identico a parita di uscita
    const prima = [hash(uscita), hash(path.join(dir, 'kernel.boot.elf'))];
    const r = spawnSync(process.execPath,
      [path.join(__dirname, '..', 'dante.js'), 'costruisci',
       path.join(__dirname, '..', 'esempi', 'sistemi', 'seriale.dante'),
       '--target', 'x86_64-freestanding', '--mappa', '--uscita', uscita],
      { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /mappa simboli:/);
    assert.deepStrictEqual(
      [hash(uscita), hash(path.join(dir, 'kernel.boot.elf'))], prima);
    const mappaTesto = fs.readFileSync(uscita + '.map', 'utf8');
    assert.match(mappaTesto, /__inizio_testo/);
    assert.match(mappaTesto, /\.text/);
    // incompatibili dichiarate, exit 2
    for (const [args, atteso] of [
        [['--mappa'], /--mappa è solo per il target freestanding/],
        [['--target', 'x86_64-none', '--debug'], /--debug non è supportato/],
        [['--target', 'x86_64-freestanding', '--target', 'x86_64-none'],
          /--target è stato dato due volte/]]) {
      const e = spawnSync(process.execPath,
        [path.join(__dirname, '..', 'dante.js'), 'costruisci',
         path.join(__dirname, '..', 'esempi', 'sistemi', 'seriale.dante'),
         ...args, '--uscita', path.join(dir, 'incompatibile.elf')],
        { encoding: 'utf8' });
      assert.strictEqual(e.status, 2, e.stdout + e.stderr);
      assert.match(e.stderr, atteso);
    }
    // feature hosted incompatibile col freestanding: rifiuto, non simulazione
    assert.throws(() => generaIRSystems(
      'funzione avvio() { x: testo = "ciao" }'), /non supporta il tipo testo/);
  });
  if (!haStrumento('qemu-system-x86_64')) {
    for (const nome of PROVE_QEMU)
      salta(nome, 'qemu-system-x86_64 assente');
  } else {
    prova('boot QEMU: seriale COM1 esatta, exit pulito', () => {
      const r = spawnSync('qemu-system-x86_64',
        ['-kernel', path.join(dir, 'kernel.boot.elf'),
         '-serial', 'stdio', '-display', 'none', '-monitor', 'none',
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 15000 });
      assert.strictEqual(r.stdout, 'DANTE-SYSTEMS-OK\n');
      assert.strictEqual(r.status, 1); // isa-debug-exit: (0<<1)|1
    });
    prova('boot QEMU M11a: page fault catturato da handler Dante', () => {
      const uscitaEcc = path.join(dir, 'eccezioni.elf');
      const b = spawnSync(process.execPath,
        [path.join(__dirname, '..', 'dante.js'), 'costruisci',
         path.join(__dirname, '..', 'esempi', 'sistemi', 'eccezioni.dante'),
         '--target', 'x86_64-none', '--uscita', uscitaEcc],
        { encoding: 'utf8' });
      assert.strictEqual(b.status, 0, b.stderr);
      const r = spawnSync('qemu-system-x86_64',
        ['-kernel', path.join(dir, 'eccezioni.boot.elf'),
         '-serial', 'stdio', '-display', 'none', '-monitor', 'none',
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 15000 });
      assert.strictEqual(r.stdout, 'ECCEZIONE-14-0-2147483648\n');
      assert.strictEqual(r.status, 1);
    });
    const costruisciEsempio = (nome) => {
      const uscita = path.join(dir, nome + '.elf');
      const b = spawnSync(process.execPath,
        [path.join(__dirname, '..', 'dante.js'), 'costruisci',
         path.join(__dirname, '..', 'esempi', 'sistemi', nome + '.dante'),
         '--target', 'x86_64-none', '--uscita', uscita],
        { encoding: 'utf8' });
      assert.strictEqual(b.status, 0, b.stderr);
      return path.join(dir, nome + '.boot.elf');
    };
    prova('boot QEMU M11b: timer PIT, 5 tick contati in Dante', () => {
      const r = spawnSync('qemu-system-x86_64',
        ['-kernel', costruisciEsempio('timer'),
         '-serial', 'stdio', '-display', 'none', '-monitor', 'none',
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 15000 });
      assert.strictEqual(r.stdout, 'TIMER-5\n');
      assert.strictEqual(r.status, 1);
    });
    prova('boot QEMU M12: scheduler cooperativo, interleaving esatto', () => {
      const r = spawnSync('qemu-system-x86_64',
        ['-kernel', costruisciEsempio('scheduler'),
         '-serial', 'stdio', '-display', 'none', '-monitor', 'none',
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 15000 });
      // A dorme 20 tick dopo A2: B3 esce prima di A3 (sleep reale su PIT),
      // locali A/B sopravvivono a cedi/sleep (stack separati, canarino ok).
      assert.strictEqual(r.stdout, 'A1\nB1\nA2\nB2\nB3\nA3\nSCHED-OK\n');
      assert.strictEqual(r.status, 1);
    });
    if (!haStrumento('python3')) {
      salta('boot QEMU M14: Dante OS shell seriale IRQ, scheduler+ramfs+tastiera',
        'python3 assente per socket seriale/monitor QEMU');
    } else prova('boot QEMU M14: Dante OS shell seriale IRQ, scheduler+ramfs+tastiera', () => {
      const uscitaOs = path.join(dir, 'principale.elf');
      const b = spawnSync(process.execPath,
        [path.join(__dirname, '..', 'dante.js'), 'costruisci',
         path.join(__dirname, '..', 'esempi', 'sistemi', 'dante-os', 'principale.dante'),
         '--target', 'x86_64-none', '--uscita', uscitaOs],
        { encoding: 'utf8' });
      assert.strictEqual(b.status, 0, b.stderr);
      // Input seriale REALE via socket QEMU (IRQ4 -> ring -> shell task),
      // sendkey PS/2 per IRQ1; transcript esatta salvo tick/battiti
      // (valori temporali: formato e minimo asseriti, non fingere esatti).
      const script = [
        'import socket,subprocess,time,os,sys,re',
        'ser,mon=sys.argv[1],sys.argv[2]',
        '[os.unlink(f) for f in (ser,mon) if os.path.exists(f)]',
        "q=subprocess.Popen(['qemu-system-x86_64','-kernel',sys.argv[3],",
        " '-serial','unix:'+ser+',server','-display','none',",
        " '-monitor','unix:'+mon+',server,nowait',",
        " '-device','isa-debug-exit,iobase=0x501,iosize=4'],stderr=subprocess.DEVNULL)",
        's=socket.socket(socket.AF_UNIX)',
        'for _ in range(100):',
        '    try: s.connect(ser);break',
        '    except OSError: time.sleep(0.05)',
        's.settimeout(10)',
        "buf=b''",
        'def aspetta(marca):',
        '    global buf',
        '    while marca not in buf:',
        '        d=s.recv(4096)',
        "        assert d, 'seriale chiusa: '+repr(buf)",
        '        buf+=d',
        '    i=buf.index(marca)+len(marca);out,buf=buf[:i],buf[i:];return out',
        "def cmd(c,atteso):",
        '    s.sendall(c)',
        "    ottenuto=aspetta(b'dante> ')",
        '    assert ottenuto==atteso,(c,ottenuto,atteso)',
        "assert aspetta(b'dante> ')==b'Dante OS M14\\ndante> '",
        "cmd(b'aiuto\\n',b'aiuto\\ncomandi: aiuto elenco crea scrivi leggi tick task esci\\ndante> ')",
        "cmd(b'elenco\\n',b'elenco\\nnota 4\\nlog 0\\ndante> ')",
        "cmd(b'leggi nota\\n',b'leggi nota\\nCIAO\\ndante> ')",
        "cmd(b'crea x1\\n',b'crea x1\\ncreato x1\\ndante> ')",
        "cmd(b'scrivi x1 ciao mondo\\n',b'scrivi x1 ciao mondo\\nscritto x1 10\\ndante> ')",
        "cmd(b'leggi x1\\n',b'leggi x1\\nciao mondo\\ndante> ')",
        "cmd(b'boh\\n',b'boh\\nerrore: comando sconosciuto\\ndante> ')",
        "cmd(b'crea nota\\n',b'crea nota\\nerrore: crea\\ndante> ')",
        "cmd(b'crea nometoolungo\\n',b'crea nometoolungo\\nerrore: nome non valido\\ndante> ')",
        "cmd(b'leggi zz\\n',b'leggi zz\\nerrore: leggi\\ndante> ')",
        "cmd(b'scrivi x1\\n',b'scrivi x1\\nerrore: manca il testo\\ndante> ')",
        // backspace corregge: "aiutx<BS>o"
        "cmd(b'aiutx\\x7fo\\n',b'aiutx\\x08 \\x08o\\ncomandi: aiuto elenco crea scrivi leggi tick task esci\\ndante> ')",
        // F4/F5 revisione: argomenti extra, spazi/tab, byte non validi
        "cmd(b'esci adesso\\n',b'esci adesso\\nerrore: argomenti extra\\ndante> ')",
        "cmd(b'  aiuto\\n',b'  aiuto\\ncomandi: aiuto elenco crea scrivi leggi tick task esci\\ndante> ')",
        "cmd(b'aiuto\\textra\\n',b'aiuto extra\\nerrore: argomenti extra\\ndante> ')",
        "cmd(b'scrivi nota citt\\xc3\\xa0\\n',b'scrivi nota citt\\nerrore: byte non valido\\ndante> ')",
        "cmd(b'leggi nota\\n',b'leggi nota\\nCIAO\\ndante> ')",
        // riga oltre 63 byte: errore, niente overflow, shell viva dopo
        "cmd(b'x'*100+b'\\n',b'x'*63+b'\\nerrore: riga troppo lunga\\ndante> ')",
        "cmd(b'x'*70+b'\\x7f'*10+b'\\n',b'x'*63+(b'\\x08 \\x08'*3)+b'\\nerrore: comando sconosciuto\\ndante> ')",
        // ramfs pieno: 3 file presenti, altri 13 riempiono le 16 voci
        'for i in range(13):',
        "    n=('f%d'%i).encode()",
        "    cmd(b'crea '+n+b'\\n',b'crea '+n+b'\\ncreato '+n+b'\\ndante> ')",
        "cmd(b'crea zz\\n',b'crea zz\\nerrore: crea\\ndante> ')",
        "s.sendall(b'tick\\n')",
        "assert re.fullmatch(rb'tick\\ntick [0-9]+\\ndante> ',aspetta(b'dante> '))",
        // tastiera PS/2 reale + task fondo che dorme/cede mentre shell risponde
        'm=socket.socket(socket.AF_UNIX);m.connect(mon);m.recv(4096)',
        "m.sendall(b'sendkey a\\n');time.sleep(0.7);m.close()",
        "s.sendall(b'task\\n')",
        "r=aspetta(b'dante> ')",
        "assert re.fullmatch(rb'task\\ntask shell pronto\\ntask fondo battiti [1-9][0-9]*\\ntasto 30\\npersi 0\\ndante> ',r),r",
        "s.sendall(b'esci\\n')",
        "assert aspetta(b'DANTE-OS-OK\\n')==b'esci\\nfine\\nDANTE-OS-OK\\n'",
        'print(q.wait(timeout=10))',
      ].join('\n');
      const r = spawnSync('python3', ['-c', script,
        path.join(dir, 'ser14.sock'), path.join(dir, 'mon14.sock'),
        path.join(dir, 'principale.boot.elf')],
        { encoding: 'utf8', timeout: 30000 });
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);
      assert.match(r.stdout, /^1$/m);
    });
    prova('boot QEMU M11c: allocatore fisico, esaurimento e riuso', () => {
      const r = spawnSync('qemu-system-x86_64',
        ['-m', '64', '-kernel', costruisciEsempio('allocatore'),
         '-serial', 'stdio', '-display', 'none', '-monitor', 'none',
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 15000 });
      assert.strictEqual(r.stdout, 'ALLOC-OK\n');
      assert.strictEqual(r.status, 1);
    });
    if (!haStrumento('python3')) {
      salta('boot QEMU M11b: tastiera PS/2 via sendkey',
        'python3 assente per monitor QEMU');
    } else {
      prova('boot QEMU M11b: tastiera PS/2 via sendkey', () => {
        const boot = costruisciEsempio('tastiera');
        const script = [
          'import socket,subprocess,time,os,sys',
          'mon,ser=sys.argv[1],sys.argv[2]',
          '[os.unlink(f) for f in (mon,ser) if os.path.exists(f)]',
          "q=subprocess.Popen(['qemu-system-x86_64','-kernel',sys.argv[3],",
          " '-serial','file:'+ser,'-display','none',",
          " '-monitor','unix:'+mon+',server,nowait',",
          " '-device','isa-debug-exit,iobase=0x501,iosize=4'])",
          'time.sleep(1.5)',
          's=socket.socket(socket.AF_UNIX);s.connect(mon);s.recv(4096)',
          "s.sendall(b'sendkey a'+bytes([10]));time.sleep(0.5);s.close()",
          'print(q.wait(timeout=10))',
          'print(repr(open(ser).read()))',
        ].join('\n');
        const r = spawnSync('python3', ['-c', script,
          path.join(dir, 'mon.sock'), path.join(dir, 'ser.log'), boot],
          { encoding: 'utf8', timeout: 20000 });
        assert.strictEqual(r.status, 0, r.stderr + r.stdout);
        assert.match(r.stdout, /^1\n'TASTO-30\\n'$/m);
      });
    }
    const costruisciSorgente = (nome, sorgente) => {
      const file = path.join(dir, nome + '.dante');
      fs.writeFileSync(file, sorgente);
      const b = spawnSync(process.execPath,
        [path.join(__dirname, '..', 'dante.js'), 'costruisci', file,
         '--target', 'x86_64-none', '--uscita', path.join(dir, nome + '.elf')],
        { encoding: 'utf8' });
      assert.strictEqual(b.status, 0, b.stderr);
      return path.join(dir, nome + '.boot.elf');
    };
    prova('boot QEMU K01: panic seriale default senza handler', () => {
      // page fault senza gestore_eccezione: PANIC-14-0 su COM1, poi halt
      // (timeout uccide QEMU: l'halt è il comportamento atteso)
      const boot = costruisciSorgente('panico', [
        'funzione avvio() {',
        '    pericoloso {',
        '        carica_idt()',
        '        x: u8 = leggi_volatile(puntatore[u8](usize(2147483648)))',
        '        scrivi_porta_u8(u16(1016), x)',
        '    }',
        '}',
      ].join('\n'));
      const r = spawnSync('qemu-system-x86_64',
        ['-kernel', boot, '-serial', 'stdio', '-display', 'none',
         '-monitor', 'none',
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 8000 });
      assert.match(r.stdout,
        /^PANIC-14-0\nCR2=0000000080000000 RIP=[0-9a-f]{16} RSP=[0-9a-f]{16} RFLAGS=[0-9a-f]{16} RAX=[0-9a-f]{16} RBX=[0-9a-f]{16} RCX=[0-9a-f]{16} RDX=[0-9a-f]{16} RSI=[0-9a-f]{16} RDI=[0-9a-f]{16} RBP=[0-9a-f]{16}\n$/);
    });
    prova('boot QEMU K02: heap azzerato al boot', () => {
      const boot = costruisciSorgente('heapzero', [
        'funzione scrivi_byte(valore: u8) {',
        '    pericoloso {',
        '        attesa: u64 = u64(0)',
        '        mentre leggi_porta_u8(u16(1021)) & u8(32) == u8(0) e attesa < u64(100000) {',
        '            attesa = attesa + u64(1)',
        '        }',
        '        scrivi_porta_u8(u16(1016), valore)',
        '    }',
        '}',
        'funzione avvio() {',
        '    somma: u64 = u64(0)',
        '    pericoloso {',
        '        i: usize = usize(0)',
        '        mentre i < usize(1048576) {',
        '            somma = somma + u64(leggi_volatile(puntatore[u8](inizio_heap() + i)))',
        '            i = i + usize(4096)',
        '        }',
        '    }',
        '    se somma == u64(0) {',
        "        scrivi_byte('H')",
        "        scrivi_byte('E')",
        "        scrivi_byte('A')",
        "        scrivi_byte('P')",
        "        scrivi_byte('-')",
        "        scrivi_byte('0')",
        "        scrivi_byte('\\n')",
        '    }',
        '}',
      ].join('\n'));
      const r = spawnSync('qemu-system-x86_64',
        ['-kernel', boot, '-serial', 'stdio', '-display', 'none',
         '-monitor', 'none',
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 15000 });
      assert.strictEqual(r.stdout, 'HEAP-0\n');
      assert.strictEqual(r.status, 1);
    });
    prova('boot QEMU M5: memoria virtuale W^X, demand RO/NX, unmap+TLB, guard', () => {
      const r = spawnSync('qemu-system-x86_64',
        ['-m', '64', '-kernel', costruisciEsempio('memoria'),
         '-serial', 'stdio', '-display', 'none', '-monitor', 'none',
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 15000 });
      assert.strictEqual(r.stdout, 'MEMORIA-OK\n');
      assert.strictEqual(r.status, 1);
    });
    prova('boot QEMU M4: CPU senza long mode, BOOT-NO-LM dichiarato', () => {
      const r = spawnSync('qemu-system-x86_64',
        ['-cpu', 'qemu32', '-kernel', path.join(dir, 'kernel.boot.elf'),
         '-serial', 'stdio', '-display', 'none', '-monitor', 'none'],
        { encoding: 'utf8', timeout: 8000 });
      assert.strictEqual(r.stdout, 'BOOT-NO-LM\n');
    });
    prova('boot QEMU M6: PCI enumerazione + disco ATA PIO lettura/scrittura', () => {
      // immagine disco reale creata dal test: settore 0 magic DANTE-M6
      // + pattern i%251 + firma 55AA; il kernel scrive il settore 1,
      // flush, rilegge; qui si verifica anche il file dopo il boot
      // (persistenza sul supporto, non solo cache del dispositivo).
      const boot = costruisciEsempio('disco');
      const immagine = path.join(dir, 'disco-m6.img');
      const img = Buffer.alloc(1024 * 1024);
      img.write('DANTE-M6', 0, 'ascii');
      for (let i = 16; i < 510; i++) img[i] = i % 251;
      img[510] = 0x55; img[511] = 0xAA;
      fs.writeFileSync(immagine, img);
      const r = spawnSync('qemu-system-x86_64',
        ['-kernel', boot, '-serial', 'stdio', '-display', 'none',
         '-monitor', 'none', '-nic', 'none', '-vga', 'none',
         '-drive', `file=${immagine},format=raw,if=ide,index=0`,
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 20000 });
      // conta dispositivi e BAR4 dipendono dalla macchina QEMU:
      // formato asserito; host bridge e IDE sono gli ID reali noti
      assert.match(r.stdout,
        /^PCI-[0-9]+\nHOST-8086-1237\nIDE-8086-7010-BAR4-[0-9a-f]{8}\nSETTORI-2048\nDISCO-OK\n$/);
      assert.strictEqual(r.status, 1);
      const dopo = fs.readFileSync(immagine);
      assert.strictEqual(dopo.toString('ascii', 0, 8), 'DANTE-M6');
      assert.strictEqual(dopo.toString('ascii', 512, 520), 'SCRITTO!');
      for (let i = 8; i < 512; i++)
        assert.strictEqual(dopo[512 + i], 255 - (i % 256), `byte ${i}`);
    });
    prova('boot QEMU M6: disco assente dichiarato, niente hang', () => {
      const r = spawnSync('qemu-system-x86_64',
        ['-kernel', path.join(dir, 'disco.boot.elf'),
         '-serial', 'stdio', '-display', 'none', '-monitor', 'none',
         '-nic', 'none', '-vga', 'none',
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 20000 });
      assert.match(r.stdout,
        /^PCI-[0-9]+\nHOST-8086-1237\nIDE-8086-7010-BAR4-[0-9a-f]{8}\nDISCO-ASSENTE-4\n$/);
      assert.strictEqual(r.status, 1);
    });
    prova('boot QEMU M6: CD-ROM ATAPI rifiutato dichiarato, niente hang', () => {
      // revisione avversaria M6: ATAPI sul master primario non deve
      // essere scambiato per disco ATA ne bloccare IDENTIFY
      const cd = path.join(dir, 'cd-m6.iso');
      fs.writeFileSync(cd, Buffer.alloc(1024 * 1024));
      const r = spawnSync('qemu-system-x86_64',
        ['-kernel', path.join(dir, 'disco.boot.elf'),
         '-serial', 'stdio', '-display', 'none', '-monitor', 'none',
         '-nic', 'none', '-vga', 'none',
         '-drive', `file=${cd},format=raw,if=ide,index=0,media=cdrom`,
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 20000 });
      assert.match(r.stdout,
        /^PCI-[0-9]+\nHOST-8086-1237\nIDE-8086-7010-BAR4-[0-9a-f]{8}\nDISCO-ASSENTE-4\n$/);
      assert.strictEqual(r.status, 1);
    });
  }
}

prova('M11a IDT: intrinseci pericolosi, firma handler, IR a mano', () => {
  assert.throws(() => controllaTipi('funzione avvio() { carica_idt() }'),
    /pericoloso/);
  assert.throws(() => generaIRSystems(
    'funzione gestore_eccezione(v: u8) {}\nfunzione avvio() {}'),
    /gestore_eccezione deve avere firma/);
  const ir = generaIRSystems(
    'funzione avvio() { pericoloso { carica_idt() } }');
  const fuori = JSON.parse(JSON.stringify(ir));
  fuori.funzioni[0].corpo = fuori.funzioni[0].corpo[0].corpo;
  assert.throws(() => verificaIRSystems(fuori), /fuori da pericoloso/);
  const c = generaCFreestanding(generaIRSystems(fs.readFileSync(
    path.join(__dirname, '..', 'esempi', 'sistemi', 'eccezioni.dante'), 'utf8')));
  assert.ok(c.includes('lidt') && c.includes('df_gestore__eccezione'));
});

prova('M11a revisione: globale systems volatile/riassegnabile, IR firma', () => {
  const src = `tick: u64 = u64(0)
funzione gestore_interrupt(vettore: u64) { tick = tick + u64(1) }
funzione avvio() { mentre tick < u64(5) {} }`;
  const c = generaCFreestanding(generaIRSystems(src));
  assert.ok(c.includes('volatile uint64_t dg_tick'));
  assert.ok(c.includes('dg_tick ='));
  assert.ok(!c.includes('dv_tick'));
  const ir = generaIRSystems(
    'funzione gestore_eccezione(v: u64, c: u64) {}\nfunzione avvio() {}');
  ir.funzioni[0].parametri[0].tipo = 'u8';
  assert.throws(() => verificaIRSystems(ir), /firma gestore_eccezione/);
  const ir2 = generaIRSystems(
    'funzione avvio() { pericoloso { scrivi_porta_u32(u16(1280), u32(0)) } }');
  ir2.funzioni[0].corpo[0].corpo[0].expr.argomenti[1].tipo = 'booleano';
  assert.throws(() => verificaIRSystems(ir2), /scrivi_porta_u32 argomento 2|conversione a tipo non fisso/);
});

prova('M11b PIC: intrinseci pericolosi e tipi', () => {
  assert.throws(() => controllaTipi('funzione avvio() { rimappa_pic() }'),
    /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione avvio() { pericoloso { smaschera_irq(u16(1)) } }'), /smaschera_irq/);
});

prova('M11c Multiboot/heap: intrinseci pericolosi, usize(puntatore)', () => {
  assert.throws(() => controllaTipi('funzione avvio() { x: u32 = magic_multiboot() }'),
    /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione avvio(p: puntatore[u8]) { x: usize = usize(p) }'), /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione avvio(p: puntatore[u8]) { pericoloso { x: u32 = u32(p) } }'),
    /solo a usize/);
});

prova('regressioni revisione: shift/div/64bit/scope/bool', () => {
  assert.deepStrictEqual(eseguiDante(
    "scrivi i8(-128) >> u8(1), u32(1) << u32(32), u64(5) + u64(2), i8(-128) / i8(-1)"),
    ['-64 1 7 -128']);
  assert.throws(() => controllaTipi('x = u64(0xFFFFFFFFFFFFFFFF)'),
    /interi esatti/);
  assert.deepStrictEqual(eseguiDante('x: bool = vero\nscrivi x'), ['vero']);
  const src = `funzione avvio() {
    se vero { x: u8 = u8(1) }
    y: u8 = x
    pericoloso { scrivi_porta_u8(u16(1016), y) }
}`;
  assert.ok(generaCFreestanding(generaIRSystems(src)).includes('dv_x'));
  assert.throws(() => generaIRSystems('g: u8 = u8(1)\ng = u8(2)\nfunzione avvio() {}'),
    /due volte/);
  const ir = generaIRSystems('funzione avvio() {}');
  ir.funzioni[0].nome = 'avvio; evil()';
  assert.throws(() => verificaIRSystems(ir), /IR systems non valida/);
});

prova('M12 contesto: intrinseci pericolosi, firma entry, IR a mano', () => {
  assert.throws(() => controllaTipi(
    'funzione avvio() { cambia_contesto(puntatore[usize](usize(4096)), usize(8192)) }'),
    /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione task_a() {}\nfunzione avvio() { x: usize = indirizzo_funzione(task_a) }'),
    /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione task_a(n: u64) {}\nfunzione avvio() { pericoloso { x: usize = indirizzo_funzione(task_a) } }'),
    /indirizzo_funzione/);
  assert.throws(() => controllaTipi(
    'funzione avvio() { pericoloso { x: usize = indirizzo_funzione(avvio) } }'),
    /indirizzo_funzione/);
  assert.throws(() => controllaTipi(
    'funzione avvio() { pericoloso { cambia_contesto(usize(4096), usize(8192)) } }'),
    /cambia_contesto/);
  // revisione M12: argomento extra a indirizzo_funzione non ingoiato
  assert.throws(() => controllaTipi(
    'funzione task_a() {}\nfunzione avvio() { pericoloso { x: usize = indirizzo_funzione(task_a, inesistente) } }'),
    /indirizzo_funzione/);
  assert.throws(() => controllaTipi('funzione avvio() { x: booleano = in_handler() }'),
    /pericoloso/);
  const ir = generaIRSystems(
    'funzione task_a() {}\nfunzione avvio() { pericoloso { x: usize = indirizzo_funzione(task_a) } }');
  const fuori = JSON.parse(JSON.stringify(ir));
  fuori.funzioni[1].corpo = fuori.funzioni[1].corpo[0].corpo;
  assert.throws(() => verificaIRSystems(fuori), /fuori da pericoloso/);
  const ignota = JSON.parse(JSON.stringify(ir));
  ignota.funzioni[1].corpo[0].corpo[0].expr.nome = 'inesistente';
  assert.throws(() => verificaIRSystems(ignota), /indirizzo_funzione/);
  const c = generaCFreestanding(generaIRSystems(fs.readFileSync(
    path.join(__dirname, '..', 'esempi', 'sistemi', 'scheduler.dante'), 'utf8')));
  assert.ok(c.includes('dante_cambia_contesto'));
  assert.ok(c.includes('(uintptr_t)df_task__a'));
});

prova('M13 moduli systems: globale privata riassegnata, pericoloso riscritto', () => {
  const dirM = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-mod-'));
  fs.writeFileSync(path.join(dirM, 'stato.dante'), [
    'contatore: u64 = u64(0)',
    'pubblica funzione inc() { contatore = contatore + u64(1) }',
    'pubblica funzione leggi() -> u64 { restituisci contatore }',
    'pubblica funzione leggi_pericoloso() -> u64 {',
    '    pericoloso { restituisci leggi_volatile(puntatore[u64](usize(4096))) }',
    '    restituisci u64(0)',
    '}',
  ].join('\n'));
  const principale = path.join(dirM, 'principale.dante');
  fs.writeFileSync(principale,
    'importa "stato.dante"\nfunzione avvio() { inc() }');
  const ir = generaIRSystems(fs.readFileSync(principale, 'utf8'), principale);
  const inc = ir.funzioni.find((f) => f.nome === 'inc');
  assert.strictEqual(inc.corpo[0].nome, 'stato.contatore');
  const c = generaCFreestanding(ir);
  assert.ok(c.includes('dg_stato_u2e_contatore'));
  assert.ok(!c.includes('dv_contatore'));
});

prova('M14 divergenza chiusa: globale systems riassegnata in interprete e IR', () => {
  // Prima: interprete hosted creava un'ombra locale (stampava 0),
  // freestanding scriveva la globale. Ora stessa semantica ovunque.
  assert.deepStrictEqual(eseguiDante(
    'tick: u64 = u64(0)\nfunzione inc() { tick = tick + u64(1) }\ninc()\ninc()\nscrivi tick'),
    ['2']);
  assert.deepStrictEqual(eseguiDante(
    'pronto: booleano = falso\nfunzione attiva() { pronto = vero }\nattiva()\nscrivi pronto'),
    ['vero']);
  assert.deepStrictEqual(eseguiDante(
    'n: u32 = u32(5)\nfunzione piu() { n += u32(2) }\npiu()\nscrivi n'), ['7']);
  // parametro omonimo resta ombra lecita, globale intatta
  assert.deepStrictEqual(eseguiDante(
    'tick: u64 = u64(9)\nfunzione ombra(tick: u64) -> u64 { tick = tick + u64(1)\n restituisci tick }\nscrivi ombra(u64(1)), tick'),
    ['2 9']);
  // globale numero: regola standard invariata (errore)
  assert.throws(() => eseguiDante('x = 1\nfunzione f() { x = 2 }\nf()'),
    /non si riassegnano/);
  const ir = generaIR(
    'pronto: booleano = falso\nfunzione attiva() { pronto = vero }\nattiva()\nscrivi pronto');
  assert.ok(JSON.stringify(ir).includes('"ambito":"globale"'));
  // F1 revisione: globale dichiarata DOPO la funzione = slot locale
  // in interprete e nel C freestanding (mai dg_ scritto in silenzio)
  assert.deepStrictEqual(eseguiDante(
    'funzione imposta() { tick = u64(7)\n scrivi tick }\ntick: u64 = u64(0)\nimposta()\nscrivi tick'),
    ['7', '0']);
  const cDopo = generaCFreestanding(generaIRSystems(
    'funzione imposta() { tick = u64(7) }\ntick: u64 = u64(0)\nfunzione avvio() { imposta() }'));
  assert.ok(cDopo.includes('dv_tick = (uint64_t)(7)'));
  assert.ok(!cDopo.includes('dg_tick = (uint64_t)(7)'));
  // F3 revisione: locale annotata omonima = ombra lecita, globale intatta
  assert.deepStrictEqual(eseguiDante(
    'pronto: booleano = vero\nfunzione f() -> booleano { pronto: booleano = falso\n restituisci pronto }\nscrivi f(), pronto'),
    ['falso vero']);
  // F2 revisione: per/cattura omonimi di globale systems = errore statico
  assert.throws(() => eseguiDante(
    'pronto: booleano = falso\nfunzione f() { pronto = vero\n per pronto in [falso] {} }\nf()'),
    /globale systems/);
});

prova('M14 moduli: indirizzo_funzione con importa non è variabile', () => {
  const dirM = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-mod2-'));
  fs.writeFileSync(path.join(dirM, 'mod.dante'), 'pubblica funzione inc() {}');
  const principale = path.join(dirM, 'principale.dante');
  fs.writeFileSync(principale, [
    'importa "mod.dante"',
    'funzione task_a() {}',
    'funzione avvio() { pericoloso { x: usize = indirizzo_funzione(task_a) } }',
  ].join('\n'));
  const ir = generaIRSystems(fs.readFileSync(principale, 'utf8'), principale);
  assert.ok(JSON.stringify(ir).includes('"op":"indirizzo_funzione","nome":"task_a"'));
});

prova('P0 F2/F3: verificatore IR coerenza tipi completa, niente iniezione C', () => {
  const muta = (src, fn) => {
    const ir = generaIRSystems(src);
    fn(ir);
    assert.throws(() => verificaIRSystems(ir), /IR systems non valida/);
  };
  // F3: operatore scrivi_puntatore fuori whitelist = iniezione C
  muta('funzione avvio() { pericoloso { p: puntatore[u8] = puntatore[u8](usize(4096))\n *p += u8(1) } }',
    (ir) => { ir.funzioni[0].corpo[0].corpo[1].operatore = '; evil();//'; });
  muta('funzione avvio() { pericoloso { p: puntatore[u8] = puntatore[u8](usize(4096))\n *p = u8(1) } }',
    (ir) => { ir.funzioni[0].corpo[0].corpo[1].expr.tipo = 'u64'; });
  // F2: binaria operandi incoerenti, letterale/globale fuori range
  muta('funzione avvio() { x: u8 = u8(1) + u8(2) }',
    (ir) => { ir.funzioni[0].corpo[0].expr.dx.tipo = 'u64'; });
  muta('funzione avvio() { x: u8 = u8(1) }',
    (ir) => { ir.funzioni[0].corpo[0].expr = { op: 'letterale', valore: 999, tipo: 'u8' }; });
  muta('g: u8 = u8(1)\nfunzione avvio() {}',
    (ir) => { ir.globali[0].valore = 999; });
  muta('funzione avvio() { x: u8 = u8(1)\n y: u64 = u64(x) }',
    (ir) => { ir.funzioni[0].corpo[1].expr.expr.tipo = 'u16'; }); // nome usato != dichiarato
  muta('funzione avvio() { mentre vero { fermati } }',
    (ir) => { ir.funzioni[0].corpo = ir.funzioni[0].corpo[0].corpo; }); // break fuori ciclo
  muta('funzione f() -> u8 { restituisci u8(1) }\nfunzione avvio() {}',
    (ir) => { ir.funzioni[0].corpo[0].expr.tipo = 'u64'; }); // ritorno incoerente
  muta('funzione f(a: u8) -> u8 { restituisci a }\nfunzione avvio() { x: u8 = f(u8(1)) }',
    (ir) => { ir.funzioni[1].corpo[0].expr.argomenti[0].tipo = 'u64'; }); // argomento chiamata
  muta('funzione task_fine() {}\nfunzione avvio() {}',
    (ir) => { ir.funzioni[0].parametri = [{ nome: 'a', tipo: 'u8' }]; }); // firma task_fine
  muta('funzione avvio() { x: booleano = vero }',
    (ir) => { ir.funzioni[0].corpo[0].expr = { op: 'binaria', operatore: '+', tipo: 'booleano',
      sx: { op: 'letterale', valore: true, tipo: 'booleano' },
      dx: { op: 'letterale', valore: true, tipo: 'booleano' } }; });
  muta('funzione avvio() { pericoloso { p: puntatore[u8] = puntatore[u8](usize(4096))\n x: u8 = leggi_volatile(p) } }',
    (ir) => { ir.funzioni[0].corpo[0].corpo[1].expr.tipo = 'u64'; });
});

prova('P0 F1: CLI --target protegge ancillari e symlink al sorgente', () => {
  const dirF = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-f1-'));
  const sorgente = path.join(dirF, 'kernel.dante');
  const testo = 'funzione avvio() {}\n';
  fs.writeFileSync(sorgente, testo);
  const costruisci = () => spawnSync(process.execPath,
    [path.join(__dirname, '..', 'dante.js'), 'costruisci', sorgente,
     '--target', 'x86_64-none', '--uscita', path.join(dirF, 'kernel.elf')],
    { encoding: 'utf8' });
  // symlink ancillare -> sorgente: rifiuto, sorgente intatto
  fs.symlinkSync(sorgente, path.join(dirF, 'kernel.elf.boot.S'));
  let r = costruisci();
  assert.strictEqual(r.status, 2, r.stderr);
  assert.match(r.stderr, /sorgente|collegamento simbolico/);
  assert.strictEqual(fs.readFileSync(sorgente, 'utf8'), testo);
  fs.unlinkSync(path.join(dirF, 'kernel.elf.boot.S'));
  // ancillare prezioso scritto a mano: rifiuto, contenuto intatto
  fs.writeFileSync(path.join(dirF, 'kernel.elf.ld'), 'PREZIOSO');
  r = costruisci();
  assert.strictEqual(r.status, 2, r.stderr);
  assert.strictEqual(fs.readFileSync(path.join(dirF, 'kernel.elf.ld'), 'utf8'), 'PREZIOSO');
  fs.unlinkSync(path.join(dirF, 'kernel.elf.ld'));
  fs.writeFileSync(path.join(dirF, 'kernel.boot.elf'), 'PREZIOSO');
  r = costruisci();
  assert.strictEqual(r.status, 2, r.stderr);
  assert.strictEqual(fs.readFileSync(path.join(dirF, 'kernel.boot.elf'), 'utf8'), 'PREZIOSO');
  assert.strictEqual(fs.readFileSync(sorgente, 'utf8'), testo);
});

prova('P1 F4-F8/F10: dimensione struttura/puntatore, default, ombra, __p, wrap, globali', () => {
  // F4
  assert.deepStrictEqual(eseguiDante(
    'struttura P { a: u8, b: u64, c: u8 }\nscrivi dimensione_di(P), allineamento_di(P), dimensione_di(puntatore[u8])'),
    ['24 8 8']);
  assert.ok(generaIRSystems(
    'struttura P { a: u8, b: u64 }\nfunzione avvio() { x: usize = dimensione_di(P) }'));
  assert.throws(() => controllaTipi(
    'struttura P { a: testo }\nscrivi dimensione_di(P)'), /dimensione_di/);
  // F5 default + ombra dopo lettura
  assert.deepStrictEqual(eseguiDante(
    'funzione f() -> u8 { se falso { x: u8 = u8(1) }\n restituisci x }\nscrivi f()'), ['0']);
  assert.throws(() => eseguiDante(
    'tick: u64 = u64(9)\nfunzione f() -> u64 { y: u64 = tick\n tick: u64 = u64(5)\n restituisci y }\nscrivi f()'),
    /già stata letta/);
  // F6 __p utente non collide col temporaneo
  const cP = generaCFreestanding(generaIRSystems(
    'funzione avvio() { __p: u8 = u8(7)\n pericoloso { p: puntatore[u8] = puntatore[u8](usize(4096))\n *p += __p } }'));
  assert.ok(cP.includes('dv_____p = (uint8_t)(7)'));
  assert.ok(!cP.includes('uint8_t* dv_____p'));
  // F7/F8 wrap interprete e negazione unsigned nel C
  assert.deepStrictEqual(eseguiDante('scrivi ~u8(0), -i8(-128), ~i8(0)'),
    ['255 -128 -1']);
  const cNeg = generaCFreestanding(generaIRSystems(
    'funzione f(x: i64) -> i64 { restituisci -x }\nfunzione avvio() {}'));
  assert.ok(cNeg.includes('return (int64_t)(-(uint64_t)(dv_x));'));
  // F10 globali costanti complete
  assert.deepStrictEqual(
    generaIRSystems('g: i8 = i8(-5)\nfunzione avvio() {}').globali[0].valore, -5);
  assert.deepStrictEqual(
    generaIRSystems('a: u64 = u64(7)\nb: u64 = a + u64(1)\nfunzione avvio() {}')
      .globali.map((g) => g.valore), [7, 8]);
  assert.deepStrictEqual(
    generaIRSystems('g: puntatore[u8] = puntatore[u8](usize(4096))\nfunzione avvio() {}')
      .globali[0].valore, 4096);
  assert.deepStrictEqual(
    generaIRSystems('g: usize = dimensione_di(u64)\nfunzione avvio() {}')
      .globali[0].valore, 8);
});

prova('K01/K03: panic, IST1/TSS, allineamenti stub/trampolino nel generato', () => {
  const c = generaCFreestanding(generaIRSystems('funzione avvio() {}'));
  assert.ok(c.includes('PANIC-'));
  assert.ok(c.includes('dante_panic(vettore, codice, frame)'));
  assert.ok(c.includes('(i == 8) ? 1 : 0'));
  assert.ok(c.includes('ltr'));
  assert.ok(c.includes('dante_ist1_top'));
});

prova('M4 intrinseci CR/CPUID/NX/TLB/confini: pericoloso e tipi', () => {
  assert.throws(() => controllaTipi('funzione avvio() { x: u64 = leggi_cr2() }'),
    /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione avvio() { pericoloso { scrivi_cr3(u32(4096)) } }'),
    /scrivi_cr3.*u64/);
  assert.throws(() => controllaTipi(
    'funzione avvio() { pericoloso { invalida_tlb(u64(4096)) } }'),
    /invalida_tlb.*usize/);
  assert.throws(() => eseguiDante(
    'funzione f() { pericoloso { x: u64 = leggi_cr3() } }\nf()'),
    /intrinseco hardware/);
  assert.throws(() => generaIR(
    'funzione avvio() { pericoloso { x: u64 = leggi_cr2() } }'),
    /--target x86_64-none/);
  const ir = generaIRSystems(`funzione avvio() {
    pericoloso {
        a: u64 = leggi_cr0() + leggi_cr4()
        b: booleano = abilita_nx()
        c: u32 = cpuid_edx(u32(2147483649)) & cpuid_ecx(u32(1))
        d: usize = fine_testo() - inizio_testo() + guardia_stack()
        invalida_tlb(usize(4096))
        chiama_indirizzo(usize(4096))
    }
}`);
  const c = generaCFreestanding(ir);
  for (const atteso of ['dante_leggi_cr0()', 'dante_abilita_nx()',
      'dante_cpuid_edx(', 'invlpg', '__inizio_testo', 'dante_stack_guard'])
    assert.ok(c.includes(atteso), atteso);
  // IR a mano: intrinseco fuori pericoloso / tipo ritorno falso
  const fuori = JSON.parse(JSON.stringify(generaIRSystems(
    'funzione avvio() { pericoloso { x: u64 = leggi_cr2() } }')));
  fuori.funzioni[0].corpo = fuori.funzioni[0].corpo[0].corpo;
  assert.throws(() => verificaIRSystems(fuori), /fuori da pericoloso/);
  const tipoFalso = JSON.parse(JSON.stringify(generaIRSystems(
    'funzione avvio() { pericoloso { x: booleano = abilita_nx() } }')));
  tipoFalso.funzioni[0].corpo[0].corpo[0].expr.tipo = 'u64';
  assert.throws(() => verificaIRSystems(tipoFalso), /abilita_nx restituisce booleano/);
});

prova('M6 intrinseci porta u16 e moduli driver pci/disco/pit', () => {
  assert.throws(() => controllaTipi(
    'funzione avvio() { x: u16 = leggi_porta_u16(u16(496)) }'), /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione avvio() { pericoloso { scrivi_porta_u16(u16(496), u8(1)) } }'),
    /scrivi_porta_u16" vuole \(u16, u16\)/);
  assert.throws(() => eseguiDante(
    'funzione f() { pericoloso { x: u16 = leggi_porta_u16(u16(496)) } }\nf()'),
    /intrinseco hardware/);
  const ir = generaIRSystems(
    'funzione avvio() {\n pericoloso {\n  x: u16 = leggi_porta_u16(u16(496))\n  scrivi_porta_u16(u16(496), x)\n }\n}');
  const fuori = JSON.parse(JSON.stringify(ir));
  fuori.funzioni[0].corpo = fuori.funzioni[0].corpo[0].corpo;
  assert.throws(() => verificaIRSystems(fuori), /fuori da pericoloso/);
  const tipoFalso = JSON.parse(JSON.stringify(ir));
  tipoFalso.funzioni[0].corpo[0].corpo[0].expr.tipo = 'u32';
  assert.throws(() => verificaIRSystems(tipoFalso),
    /leggi_porta_u16 restituisce u16/);
  // moduli driver M6 composti: C con inw/outw e porte config PCI,
  // nessuna logica hardware fuori da pericoloso (verificatore IR)
  const principale = path.join(__dirname, '..', 'esempi', 'sistemi', 'disco.dante');
  const c = generaCFreestanding(generaIRSystems(
    fs.readFileSync(principale, 'utf8'), principale));
  for (const atteso of ['inw', 'outw', 'dante_leggi_porta_u16',
      'dante_scrivi_porta_u32', 'df_pci__inizializza',
      'df_disco__leggi', 'df_disco__scrivi'])
    assert.ok(c.includes(atteso), atteso);
});

console.log(`\nsistemi: ${passati} PASS, 0 FAIL, ${saltati} SKIP`);

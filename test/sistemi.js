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
  controllaTipi, eseguiDante, generaIR, generaIRSystems, verificaIRSystems, verificaUtente,
  generaCFreestanding, layoutTipo, formattaDante, ErroreDante,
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
  'boot QEMU M7: preemption PIT, mutex esatto, race senza lock',
  'boot QEMU M8: Dante OS shell con task busy, preemption+ramfs+tastiera',
  'boot QEMU M11c: allocatore fisico, esaurimento e riuso',
  'boot QEMU M11b: tastiera PS/2 via sendkey',
  'boot QEMU K01: panic seriale default senza handler',
  'boot QEMU M7 sonde: switch da eccezione rifiutato, canarino ferma, guard overflow task',
  'boot QEMU M4: CPU senza long mode, BOOT-NO-LM dichiarato',
  'boot QEMU M5: memoria virtuale W^X, demand RO/NX, unmap+TLB, guard',
  'boot QEMU K02: heap azzerato al boot',
  'boot QEMU M6: PCI enumerazione + disco ATA PIO lettura/scrittura',
  'boot QEMU M6: disco assente dichiarato, niente hang',
  'boot QEMU M6: CD-ROM ATAPI rifiutato dichiarato, niente hang',
  'boot QEMU M8: processo utente syscall/esci, CR3/RSP0 ripristinati',
  'boot QEMU M8 sonde: syscall ostili rifiutate, fault kernel isolato',
  'boot QEMU M8: stack utente overflow su guard page',
  'boot QEMU M8: Dante OS busy ring3, shell risponde, uccidi',
  'boot QEMU M9: FAT32 persistenza boot1/boot2, verifica host immagine',
  'boot QEMU M9 sonde: BPB ostile, catena loop, cluster fuori range, disco assente',
  'boot QEMU M9: shell disco/subdir + utente syscall leggi_percorso, riavvio',
  'boot QEMU M10: shell completa info/memoria/processi/file/pulisci, sonde esegui',
  'boot QEMU M10: esegui UNO+DUE concorrenti da FAT32, riavvia persistenza, spegni busy',
  'boot QEMU M11: diagnostica log/irq/dump/simboli/diag, sonde overflow/invalido',
  'boot QEMU M11: panic report shell e in handler IRQ',
  'boot QEMU M12 stress: 8 task busy/mutex/cedi-dormi, frame, FAT32 grande+200 file',
  'boot QEMU M12 stress: flood syscall ring3 200k tick + 1000 scrivi + 100 invalide',
  'boot QEMU M12 fuzz BPB seedato: 16 mutazioni critiche, mount errore 7, niente hang',
  'boot QEMU M12 fuzz/flood shell seriale seedato, shell viva',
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
    assert.match(r.stdout, /simboli: .*\.simboli, mappa linker:/);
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
    prova('boot QEMU M7: preemption PIT, mutex esatto, race senza lock', () => {
      const r = spawnSync('qemu-system-x86_64',
        ['-kernel', costruisciEsempio('preemption'),
         '-serial', 'stdio', '-display', 'none', '-monitor', 'none',
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 15000 });
      // busy mai cede ma testimone avanza (preemption>=1); mutex
      // conteso totale esatto 400; senza lock aggiornamenti persi
      // (0<race<100); dormi scadenza e finito mai risvegliato.
      assert.match(r.stdout,
        /^BUSY giri [1-9][0-9]* preemption [1-9][0-9]*\nMUTEX 400 attese [1-9][0-9]*\nRACE ([1-9]|[1-9][0-9])\nDORMI-OK\nPREEMPTION-OK\n$/, r.stdout);
      assert.strictEqual(r.status, 1);
    });
    if (!haStrumento('python3')) {
      salta('boot QEMU M8: Dante OS shell con task busy, preemption+ramfs+tastiera',
        'python3 assente per socket seriale/monitor QEMU');
    } else prova('boot QEMU M8: Dante OS shell con task busy, preemption+ramfs+tastiera', () => {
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
        '        try: d=s.recv(4096)',
        '        except socket.timeout: raise AssertionError(repr(buf))',
        "        assert d, 'seriale chiusa: '+repr(buf)",
        '        buf+=d',
        '    i=buf.index(marca)+len(marca);out,buf=buf[:i],buf[i:];return out',
        "def cmd(c,atteso):",
        '    s.sendall(c)',
        "    ottenuto=aspetta(b'dante> ')",
        '    assert ottenuto==atteso,(c,ottenuto,atteso)',
        "assert aspetta(b'dante> ')==b'Dante OS M11\\ndante> '",
        "cmd(b'aiuto\\n',b'aiuto\\ncomandi: aiuto pulisci info memoria processi file elenco crea scrivi leggi cancella monta esegui tick task utente uccidi riavvia spegni esci log irq dump simboli diag\\ndante> ')",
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
        "cmd(b'aiutx\\x7fo\\n',b'aiutx\\x08 \\x08o\\ncomandi: aiuto pulisci info memoria processi file elenco crea scrivi leggi cancella monta esegui tick task utente uccidi riavvia spegni esci log irq dump simboli diag\\ndante> ')",
        // F4/F5 revisione: argomenti extra, spazi/tab, byte non validi
        "cmd(b'esci adesso\\n',b'esci adesso\\nerrore: argomenti extra\\ndante> ')",
        "cmd(b'  aiuto\\n',b'  aiuto\\ncomandi: aiuto pulisci info memoria processi file elenco crea scrivi leggi cancella monta esegui tick task utente uccidi riavvia spegni esci log irq dump simboli diag\\ndante> ')",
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
        "assert re.fullmatch(rb'task\\ntask shell pronto\\ntask fondo battiti [1-9][0-9]*\\ntask busy giri [1-9][0-9]*\\npreemption [1-9][0-9]*\\ntasto 30\\npersi 0\\ndante> ',r),r",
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
        /^PANIC-14-0\nCR2=0000000080000000 RIP=[0-9a-f]{16} RSP=[0-9a-f]{16} RFLAGS=[0-9a-f]{16}\nRAX=[0-9a-f]{16} RBX=[0-9a-f]{16} RCX=[0-9a-f]{16} RDX=[0-9a-f]{16} RSI=[0-9a-f]{16} RDI=[0-9a-f]{16} RBP=[0-9a-f]{16}\nR8=[0-9a-f]{16} R9=[0-9a-f]{16} R10=[0-9a-f]{16} R11=[0-9a-f]{16} R12=[0-9a-f]{16} R13=[0-9a-f]{16} R14=[0-9a-f]{16} R15=[0-9a-f]{16} CS=[0-9a-f]{16} SS=[0-9a-f]{16}\n$/);
    });
    prova('boot QEMU M7 sonde: switch da eccezione rifiutato, canarino ferma, guard overflow task', () => {
      const qemu = (boot, timeout) => spawnSync('qemu-system-x86_64',
        ['-kernel', boot, '-serial', 'stdio', '-display', 'none',
         '-monitor', 'none',
         '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout });
      const scrivi = [
        'funzione scrivi_byte(v: u8) { pericoloso {',
        '    a: u64 = u64(0)',
        '    mentre leggi_porta_u8(u16(1021)) & u8(32) == u8(0) e a < u64(100000) { a = a + u64(1) }',
        '    scrivi_porta_u8(u16(1016), v) } }',
      ];
      // A: da gestore_eccezione frame=0 e switch rifiutato (mai iret
      // su frame fabbricato da un fault), poi exit pulito
      const ecc = costruisciSorgente('sonda-ecc', [...scrivi,
        'funzione gestore_eccezione(vettore: u64, codice: u64) {',
        '    pericoloso {',
        '        se frame_interrotto() == usize(0) e cambia_stack_interrotto(usize(4096)) == falso {',
        "            scrivi_byte('E')", "            scrivi_byte('C')",
        "            scrivi_byte('C')", "            scrivi_byte('-')",
        "            scrivi_byte('O')", "            scrivi_byte('K')",
        "            scrivi_byte('\\n')",
        '        }',
        '        scrivi_porta_u32(u16(1281), u32(0))',
        '    }',
        '    mentre vero { }',
        '}',
        'funzione avvio() { pericoloso { carica_idt()',
        '    x: u8 = leggi_volatile(puntatore[u8](usize(2147483648)))',
        '    scrivi_porta_u8(u16(1016), x) } }',
      ].join('\n'));
      const re = qemu(ecc, 15000);
      assert.strictEqual(re.stdout, 'ECC-OK\n');
      assert.strictEqual(re.status, 1);
      const rel = (nome) => path.relative(dir, path.join(__dirname, '..',
        'esempi', 'sistemi', 'dante-os', nome)).split(path.sep).join('/');
      // B: canarino schiacciato -> commuta ferma (halt), niente DOPO
      const can = costruisciSorgente('sonda-canarino', [
        `importa "${rel('scheduler.dante')}"`, ...scrivi,
        'funzione gestore_interrupt(vettore: u64) { scheduler_tick_irq() }',
        'funzione task_fine() { scheduler_task_fine() }',
        'funzione task_cattivo() {',
        "    scrivi_byte('P')", "    scrivi_byte('R')",
        "    scrivi_byte('I')", "    scrivi_byte('M')",
        "    scrivi_byte('A')", "    scrivi_byte('\\n')",
        '    pericoloso { scrivi_volatile(puntatore[usize](inizio_heap() + usize(65536)), usize(0)) }',
        '    scheduler_cedi()',
        "    scrivi_byte('D')", "    scrivi_byte('O')",
        "    scrivi_byte('P')", "    scrivi_byte('O')",
        "    scrivi_byte('\\n')",
        '}',
        'funzione avvio() { pericoloso { carica_idt()',
        '    scheduler_inizializza(inizio_heap(), inizio_heap() + usize(65536), usize(16384), usize(16384), u64(2))',
        '    scheduler_crea_task(u64(1), indirizzo_funzione(task_cattivo))',
        '    abilita_interrupt() }',
        '    scheduler_attendi() }',
      ].join('\n'));
      const rc = qemu(can, 8000);
      assert.strictEqual(rc.stdout, 'PRIMA\n', rc.stdout);
      assert.strictEqual(rc.error && rc.error.code, 'ETIMEDOUT', 'halt canarino');
      // C: ricorsione infinita su stack task con guard page scollegata
      // (VM M5): #PF sulla guard, panic informato, non corruzione
      const grd = costruisciSorgente('sonda-guard', [
        `importa "${rel('scheduler.dante')}"`,
        `importa "${rel('memoria.dante')}"`, ...scrivi,
        'funzione gestore_interrupt(vettore: u64) { scheduler_tick_irq() }',
        'funzione task_fine() { scheduler_task_fine() }',
        // ricorsione indiretta: il compilatore C non la trasforma
        // in ciclo, ogni livello consuma stack davvero
        'profondita: u64 = u64(0)',
        'funzione ricorri() {',
        '    profondita = profondita + u64(1)',
        '    pericoloso { chiama_indirizzo(indirizzo_funzione(ricorri)) }',
        '    profondita = profondita - u64(1)',
        '}',
        'funzione task_ricorsivo() { ricorri() }',
        'funzione avvio() { pericoloso { carica_idt()',
        '    memoria_inizializza()',
        '    scollega_guardia(inizio_heap() + usize(65536))',
        '    scheduler_inizializza(inizio_heap(), inizio_heap() + usize(69632), usize(20480), usize(16384), u64(2))',
        '    scheduler_crea_task(u64(1), indirizzo_funzione(task_ricorsivo))',
        '    abilita_interrupt() }',
        '    scheduler_attendi() }',
      ].join('\n'));
      const rg = qemu(grd, 8000);
      // #PF sulla guard, consegna sul medesimo stack -> #DF su IST1:
      // panic informato (8 o 14), mai corruzione silenziosa
      assert.match(rg.stdout, /^PANIC-(8|14)-[0-9]+\nCR2=[0-9a-f]{16} /, rg.stdout);
      assert.strictEqual(rg.error && rg.error.code, 'ETIMEDOUT', 'halt guard');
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
    const costruisciUtente = (nome) => {
      const uscitaU = path.join(dir, nome + '.elf');
      const b = spawnSync(process.execPath,
        [path.join(__dirname, '..', 'dante.js'), 'costruisci',
         path.join(__dirname, '..', 'esempi', 'sistemi', nome + '.dante'),
         '--target', 'x86_64-utente', '--uscita', uscitaU],
        { encoding: 'utf8' });
      assert.strictEqual(b.status, 0, b.stderr);
      return uscitaU + '.bin';
    };
    const bootUtente = costruisciEsempio('utente');
    const qemuUtente = (bin) => spawnSync('qemu-system-x86_64',
      ['-kernel', bootUtente, '-initrd', bin,
       '-serial', 'stdio', '-display', 'none', '-monitor', 'none',
       '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
      { encoding: 'utf8', timeout: 20000 });
    prova('boot QEMU M8: processo utente syscall/esci, CR3/RSP0 ripristinati', () => {
      const r = qemuUtente(costruisciUtente('utente-buono'));
      assert.strictEqual(r.stdout,
        'SONDA-FRAME-OK\nSONDA-KERNEL-OK\nUTENTE-CIAO\nTICK-OK\nRAMFS-UTENTE\n' +
        'UTENTE-ESCI-7\nSHELL-VIVA\nCR3-OK\nRSP0-OK\nFRAME-OK\nUTENTE-OK\n');
      assert.strictEqual(r.status, 1);
    });
    prova('boot QEMU M8 sonde: syscall ostili rifiutate, fault kernel isolato', () => {
      const r = qemuUtente(costruisciUtente('utente-ostile'));
      assert.strictEqual(r.stdout,
        'SONDA-FRAME-OK\nSONDA-KERNEL-OK\nSONDA-PTR-OK\nSONDA-LEN-OK\nSONDA-NUM-OK\n' +
        'SONDA-FILE-OK\nSONDA-GUARD-OK\nSONDA-ALLOC-OK\nSONDA-RX-OK\n' +
        'UTENTE-FAULT-14-5-CR2-1048576\nUTENTE-ESCI-142\n' +
        'SHELL-VIVA\nCR3-OK\nRSP0-OK\nFRAME-OK\nUTENTE-OK\n');
      assert.strictEqual(r.status, 1);
    });
    prova('boot QEMU M8: stack utente overflow su guard page', () => {
      const r = qemuUtente(costruisciUtente('utente-stack'));
      assert.match(r.stdout,
        /^SONDA-FRAME-OK\nSONDA-KERNEL-OK\nUTENTE-FAULT-14-6-CR2-1073758[0-9]{3}\nUTENTE-ESCI-142\nSHELL-VIVA\nCR3-OK\nRSP0-OK\nFRAME-OK\nUTENTE-OK\n$/,
        r.stdout);
      assert.strictEqual(r.status, 1);
    });
    if (!haStrumento('python3')) {
      salta('boot QEMU M8: Dante OS busy ring3, shell risponde, uccidi',
        'python3 assente per socket seriale QEMU');
    } else prova('boot QEMU M8: Dante OS busy ring3, shell risponde, uccidi', () => {
      const binBusy = costruisciUtente('utente-busy');
      const script = [
        'import socket,subprocess,time,os,sys,re',
        'ser=sys.argv[1]',
        '[os.unlink(f) for f in (ser,) if os.path.exists(f)]',
        "q=subprocess.Popen(['qemu-system-x86_64','-kernel',sys.argv[2],",
        " '-initrd',sys.argv[3],'-serial','unix:'+ser+',server',",
        " '-display','none','-monitor','none',",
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
        '        try: d=s.recv(4096)',
        '        except socket.timeout: raise AssertionError(repr(buf))',
        "        assert d, 'seriale chiusa: '+repr(buf)",
        '        buf+=d',
        '    i=buf.index(marca)+len(marca);out,buf=buf[:i],buf[i:];return out',
        "assert aspetta(b'dante> ')==b'Dante OS M11\\ndante> '",
        "s.sendall(b'utente\\n')",
        "assert aspetta(b'dante> ')==b'UTENTE-BUSY\\nutente\\nutente attivo\\ndante> '",
        "s.sendall(b'task\\n')",
        "r=aspetta(b'dante> ')",
        "assert re.fullmatch(rb'task\\ntask shell pronto\\ntask fondo battiti [0-9]+\\ntask busy giri [1-9][0-9]*\\npreemption [1-9][0-9]*\\ntasto 0\\npersi 0\\ndante> ',r),r",
        "s.sendall(b'uccidi\\n')",
        "assert aspetta(b'dante> ')==b'uccidi\\nucciso\\nleak 0\\ndante> '",
        "s.sendall(b'utente\\n')",
        "assert aspetta(b'dante> ')==b'utente\\nutente assente\\ndante> '",
        "s.sendall(b'esci\\n')",
        "assert aspetta(b'DANTE-OS-OK\\n')==b'esci\\nfine\\nDANTE-OS-OK\\n'",
        'print(q.wait(timeout=10))',
      ].join('\n');
      const r = spawnSync('python3', ['-c', script,
        path.join(dir, 'ser-m8.sock'),
        path.join(dir, 'principale.boot.elf'), binBusy],
        { encoding: 'utf8', timeout: 30000 });
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);
      assert.match(r.stdout, /^1$/m);
    });
    // M9: formatter FAT32 host dichiarato (mkfs.fat/mtools assenti
    // in questo ambiente): immagine riproducibile 70000 settori,
    // spc 1, riservati 32, 2 FAT, cluster >65525 (FAT32 vero).
    // Verifica host indipendente: parser FAT32 in JS sotto.
    const formattaFat32 = (percorso) => {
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
        fat.writeUInt32LE(0x0fffffff, 8); // cluster radice 2, EOC
        fs.writeSync(fd, fat, 0, 512, (riservati + f * fatsz) * 512);
      }
      fs.closeSync(fd);
      return { totale, spc, riservati, nfats, fatsz };
    };
    const leggiFat32Host = (percorso) => {
      const img = fs.readFileSync(percorso);
      const riservati = img.readUInt16LE(14), nfats = img[16];
      const fatsz = img.readUInt32LE(36), spc = img[13];
      const inizioDati = riservati + nfats * fatsz;
      const voceFat = (cl, f = 0) =>
        img.readUInt32LE((riservati + f * fatsz) * 512 + cl * 4) & 0x0fffffff;
      const catena = (cl) => {
        const out = [];
        while (cl < 0x0ffffff8) {
          assert.ok(cl >= 2 && cl < 70000, `cluster ${cl}`);
          out.push(cl); cl = voceFat(cl);
          assert.ok(out.length < 10000, 'catena senza fine');
        }
        return out;
      };
      const voci = (cl) => {
        const out = [];
        for (const c of catena(cl)) for (let sec = 0; sec < spc; sec++) {
          const base = (inizioDati + (c - 2) * spc + sec) * 512;
          for (let i = 0; i < 16; i++) {
            const e = img.subarray(base + i * 32, base + i * 32 + 32);
            if (e[0] === 0) return out;
            if (e[0] === 0xe5 || (e[11] & 0x3f) === 0x0f || (e[11] & 8)) continue;
            out.push({ nome: e.subarray(0, 11).toString('ascii'),
              attr: e[11], cluster: (e.readUInt16LE(20) << 16) | e.readUInt16LE(26),
              dimensione: e.readUInt32LE(28), data: e.readUInt16LE(16) });
          }
        }
        return out;
      };
      const leggi = (cl, dim) => Buffer.concat(catena(cl).map((c) =>
        img.subarray((inizioDati + (c - 2) * spc) * 512,
          (inizioDati + (c - 2) * spc + spc) * 512))).subarray(0, dim);
      return { img, riservati, fatsz, voci, leggi, catena };
    };
    const qemuDisco = (boot, immagine, extra = []) => spawnSync('qemu-system-x86_64',
      ['-kernel', boot, '-drive', `file=${immagine},format=raw,if=ide,index=0`,
       '-serial', 'stdio', '-display', 'none', '-monitor', 'none',
       '-device', 'isa-debug-exit,iobase=0x501,iosize=4', ...extra],
      { encoding: 'utf8', timeout: 30000 });
    prova('boot QEMU M9: FAT32 persistenza boot1/boot2, verifica host immagine', () => {
      const boot = costruisciEsempio('fat32');
      const immagine = path.join(dir, 'fat32-m9.img');
      formattaFat32(immagine);
      // boot1: sonde VFS/ramfs, subdir, file 5000 byte multi-cluster,
      // cancellazione/riuso, PERSIST.TXT 3000 byte pattern
      let r = qemuDisco(boot, immagine);
      assert.strictEqual(r.stdout, 'FAT32-OK\n', r.stdout);
      assert.strictEqual(r.status, 1);
      // verifica host indipendente dell'immagine scritta dal kernel
      const host = leggiFat32Host(immagine);
      const radice = host.voci(2);
      assert.deepStrictEqual(radice.map((v) => v.nome),
        ['SUB        ', 'NUOVO   TXT', 'PERSIST TXT']);
      const persist = radice[2];
      assert.strictEqual(persist.dimensione, 3000);
      assert.strictEqual(persist.data, 23585); // 2026-01-01 dichiarato
      const contenuto = host.leggi(persist.cluster, 3000);
      for (let i = 0; i < 3000; i++)
        assert.strictEqual(contenuto[i], (i * 7 + 3) % 251, `byte ${i}`);
      assert.ok(host.catena(persist.cluster).length >= 6, 'multi-cluster');
      const sub = host.voci(radice[0].cluster)
        .filter((v) => !v.nome.startsWith('.'));
      assert.strictEqual(sub.length, 1);
      assert.strictEqual(sub[0].nome, 'DATI    BIN');
      const dati = host.leggi(sub[0].cluster, 5000);
      for (let i = 0; i < 5000; i++)
        assert.strictEqual(dati[i], i % 251, `dati byte ${i}`);
      // seconda FAT specchiata identica alla prima
      const f1 = host.img.subarray(host.riservati * 512,
        (host.riservati + host.fatsz) * 512);
      const f2 = host.img.subarray((host.riservati + host.fatsz) * 512,
        (host.riservati + 2 * host.fatsz) * 512);
      assert.ok(f1.equals(f2), 'FAT2 specchio');
      // boot2 stessa immagine: persistenza provata dal kernel
      r = qemuDisco(boot, immagine);
      assert.strictEqual(r.stdout, 'FAT32-PERSISTE-OK\n', r.stdout);
      assert.strictEqual(r.status, 1);
    });
    prova('boot QEMU M9 sonde: BPB ostile, catena loop, cluster fuori range, disco assente', () => {
      const boot = path.join(dir, 'fat32.boot.elf');
      const variante = (nome, modifica) => {
        const immagine = path.join(dir, nome + '.img');
        const geo = formattaFat32(immagine);
        const fd = fs.openSync(immagine, 'r+');
        modifica(fd, geo);
        fs.closeSync(fd);
        return immagine;
      };
      const scriviVoce = (fd, geo, nome, cluster, dim) => {
        const e = Buffer.alloc(32);
        e.write(nome, 0, 'ascii'); e[11] = 0x20;
        e.writeUInt16LE(cluster >> 16, 20); e.writeUInt16LE(cluster & 0xffff, 26);
        e.writeUInt32LE(dim, 28);
        const inizioDati = geo.riservati + geo.nfats * geo.fatsz;
        fs.writeSync(fd, e, 0, 32, inizioDati * 512);
      };
      // catena in loop: apri/cancella errore 7, FAT intatta dopo
      let immagine = variante('fat32-loop', (fd, geo) => {
        scriviVoce(fd, geo, 'LOOP    TXT', 3, 100);
        const v = Buffer.alloc(4); v.writeUInt32LE(3, 0);
        for (let f = 0; f < 2; f++)
          fs.writeSync(fd, v, 0, 4, (geo.riservati + f * geo.fatsz) * 512 + 12);
      });
      let r = qemuDisco(boot, immagine);
      assert.strictEqual(r.stdout, 'FAT32-OSTILE-0\n', r.stdout);
      assert.strictEqual(leggiFat32Host(immagine).img
        .readUInt32LE(32 * 512 + 12), 3, 'FAT loop intatta');
      // cluster primo fuori range nella voce
      immagine = variante('fat32-fuori', (fd, geo) =>
        scriviVoce(fd, geo, 'FUORI   TXT', 999999, 100));
      r = qemuDisco(boot, immagine);
      assert.strictEqual(r.stdout, 'FAT32-OSTILE-0\n', r.stdout);
      // BPB ostili: ogni campo corrotto = mount errore 7, niente hang
      const bpb = [
        ['spc-non-potenza', 13, (b) => b.writeUInt8(3, 0)],
        ['fatsz-zero', 36, (b) => b.writeUInt32LE(0, 0)],
        ['radice-fuori', 44, (b) => b.writeUInt32LE(999999, 0)],
        ['firma', 510, (b) => b.writeUInt8(0, 0)],
        ['totale-oltre-disco', 32, (b) => b.writeUInt32LE(999999, 0)],
        ['bps-1024', 11, (b) => b.writeUInt16LE(1024, 0)],
        ['nfats-zero', 16, (b) => b.writeUInt8(0, 0)],
        ['riservati-zero', 14, (b) => b.writeUInt16LE(0, 0)],
      ];
      for (const [nome, offset, scrivi] of bpb) {
        immagine = variante('fat32-bpb-' + nome, (fd) => {
          const b = Buffer.alloc(4); scrivi(b);
          fs.writeSync(fd, b, 0, 4, offset);
        });
        r = qemuDisco(boot, immagine);
        assert.strictEqual(r.stdout, 'FAT32-ERRORE-7\n', nome + ': ' + r.stdout);
      }
      // disco pieno: FAT tutta allocata tranne radice, PIENO.TXT
      // presente; crea voce ok, allocazione cluster = errore 5
      immagine = variante('fat32-pieno', (fd, geo) => {
        scriviVoce(fd, geo, 'PIENO   TXT', 0, 0);
        const cluster = Math.floor((geo.totale - geo.riservati -
          geo.nfats * geo.fatsz) / geo.spc);
        const blocco = Buffer.alloc(512, 0xff);
        for (let f = 0; f < 2; f++)
          for (let sec = 0; sec < geo.fatsz; sec++)
            fs.writeSync(fd, blocco, 0, 512,
              (geo.riservati + f * geo.fatsz + sec) * 512);
        const testa = Buffer.alloc(12);
        testa.writeUInt32LE(0x0ffffff8, 0); testa.writeUInt32LE(0xffffffff, 4);
        testa.writeUInt32LE(0x0fffffff, 8);
        for (let f = 0; f < 2; f++)
          fs.writeSync(fd, testa, 0, 12, (geo.riservati + f * geo.fatsz) * 512);
        assert.ok(cluster > 65525);
      });
      r = qemuDisco(boot, immagine);
      assert.strictEqual(r.stdout, 'FAT32-PIENO-0\n', r.stdout);
      // disco assente: errore 5 dichiarato
      r = spawnSync('qemu-system-x86_64',
        ['-kernel', boot, '-serial', 'stdio', '-display', 'none',
         '-monitor', 'none', '-device', 'isa-debug-exit,iobase=0x501,iosize=4'],
        { encoding: 'utf8', timeout: 30000 });
      assert.strictEqual(r.stdout, 'FAT32-ERRORE-5\n', r.stdout);
    });
    if (!haStrumento('python3')) {
      salta('boot QEMU M9: shell disco/subdir + utente syscall leggi_percorso, riavvio',
        'python3 assente per socket seriale QEMU');
    } else prova('boot QEMU M9: shell disco/subdir + utente syscall leggi_percorso, riavvio', () => {
      const immagine = path.join(dir, 'fat32-shell.img');
      formattaFat32(immagine);
      const bOs = spawnSync(process.execPath,
        [path.join(__dirname, '..', 'dante.js'), 'costruisci',
         path.join(__dirname, '..', 'esempi', 'sistemi', 'dante-os', 'principale.dante'),
         '--target', 'x86_64-none', '--uscita', path.join(dir, 'principale.elf')],
        { encoding: 'utf8' });
      assert.strictEqual(bOs.status, 0, bOs.stderr);
      const binVfs = costruisciUtente('utente-vfs');
      const script = [
        'import socket,subprocess,time,os,sys,re',
        'ser,boot,img,initrd=sys.argv[1],sys.argv[2],sys.argv[3],sys.argv[4]',
        'def avvia(con_utente):',
        '    if os.path.exists(ser): os.unlink(ser)',
        "    args=['qemu-system-x86_64','-kernel',boot,'-drive','file='+img+',format=raw,if=ide,index=0',",
        "     '-serial','unix:'+ser+',server','-display','none','-monitor','none',",
        "     '-device','isa-debug-exit,iobase=0x501,iosize=4']",
        '    if con_utente: args+=["-initrd",initrd]',
        '    q=subprocess.Popen(args,stderr=subprocess.DEVNULL)',
        '    s=socket.socket(socket.AF_UNIX)',
        '    for _ in range(100):',
        '        try: s.connect(ser);break',
        '        except OSError: time.sleep(0.05)',
        '    s.settimeout(30)',
        '    return q,s',
        "buf=b''",
        'def aspetta(s,marca):',
        '    global buf',
        '    while marca not in buf:',
        '        try: d=s.recv(4096)',
        '        except socket.timeout: raise AssertionError(repr(buf))',
        "        assert d, 'seriale chiusa: '+repr(buf)",
        '        buf+=d',
        '    i=buf.index(marca)+len(marca);out,buf=buf[:i],buf[i:];return out',
        'def cmd(s,c,atteso):',
        '    s.sendall(c)',
        "    ottenuto=aspetta(s,b'dante> ')",
        '    assert ottenuto==atteso,(c,ottenuto,atteso)',
        '# boot1 shell: monta, file+subdir su disco, cancella',
        'q,s=avvia(False)',
        "assert aspetta(s,b'dante> ')==b'Dante OS M11\\ndante> '",
        "cmd(s,b'monta\\n',b'monta\\nmontato disco\\ndante> ')",
        "cmd(s,b'elenco /disco\\n',b'elenco /disco\\ndante> ')",
        "cmd(s,b'crea /disco/SHELL.TXT\\n',b'crea /disco/SHELL.TXT\\ncreato /disco/SHELL.TXT\\ndante> ')",
        "cmd(s,b'scrivi /disco/SHELL.TXT ciao disco\\n',b'scrivi /disco/SHELL.TXT ciao disco\\nscritto /disco/SHELL.TXT 10\\ndante> ')",
        "cmd(s,b'leggi /disco/SHELL.TXT\\n',b'leggi /disco/SHELL.TXT\\nciao disco\\ndante> ')",
        "cmd(s,b'crea /disco/SUB/\\n',b'crea /disco/SUB/\\ncreato /disco/SUB/\\ndante> ')",
        "cmd(s,b'crea /disco/SUB/DENTRO.TXT\\n',b'crea /disco/SUB/DENTRO.TXT\\ncreato /disco/SUB/DENTRO.TXT\\ndante> ')",
        "cmd(s,b'scrivi /disco/SUB/DENTRO.TXT dentro sub\\n',b'scrivi /disco/SUB/DENTRO.TXT dentro sub\\nscritto /disco/SUB/DENTRO.TXT 10\\ndante> ')",
        "cmd(s,b'elenco /disco\\n',b'elenco /disco\\nSHELL.TXT 10\\nSUB/ 0\\ndante> ')",
        "cmd(s,b'elenco /disco/SUB\\n',b'elenco /disco/SUB\\nDENTRO.TXT 10\\ndante> ')",
        "cmd(s,b'cancella /disco/SUB/DENTRO.TXT\\n',b'cancella /disco/SUB/DENTRO.TXT\\ncancellato /disco/SUB/DENTRO.TXT\\ndante> ')",
        "cmd(s,b'crea /disco/CON.TXT\\n',b'crea /disco/CON.TXT\\nerrore: nome non valido\\ndante> ')",
        "cmd(s,b'leggi /disco/NOPE.TXT\\n',b'leggi /disco/NOPE.TXT\\nerrore: leggi\\ndante> ')",
        "s.sendall(b'esci\\n')",
        "assert aspetta(s,b'DANTE-OS-OK\\n')==b'esci\\nfine\\nDANTE-OS-OK\\n'",
        'assert q.wait(timeout=10)==1',
        '# boot2 stessa immagine: utente ring3 legge via syscall 6,',
        '# shell rilegge: persistenza attraverso riavvio',
        'buf=b\'\'',
        'q,s=avvia(True)',
        "r=aspetta(s,b'VFS-NONULL-7\\n')",
        "assert re.fullmatch(rb'Dante OS M11\\n(dante> )?ciao disco\\nVFS-ERRORE-7\\nVFS-PTR-2\\nVFS-NONULL-7\\n',r),r",
        "s.sendall(b'leggi /disco/SHELL.TXT\\n')",
        "r=aspetta(s,b'dante> ')",
        "assert re.fullmatch(rb'(dante> )?leggi /disco/SHELL\\.TXT\\nciao disco\\ndante> ',r),r",
        "cmd(s,b'utente\\n',b'utente\\nutente finito 0\\ndante> ')",
        "s.sendall(b'esci\\n')",
        "assert aspetta(s,b'DANTE-OS-OK\\n')==b'esci\\nfine\\nDANTE-OS-OK\\n'",
        'assert q.wait(timeout=10)==1',
        'print(1)',
      ].join('\n');
      const r = spawnSync('python3', ['-c', script,
        path.join(dir, 'ser-m9.sock'),
        path.join(dir, 'principale.boot.elf'), immagine, binVfs],
        { encoding: 'utf8', timeout: 90000 });
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);
      assert.match(r.stdout, /^1$/m);
      // host: SHELL.TXT persistito con contenuto esatto
      const host = leggiFat32Host(immagine);
      const shell = host.voci(2).find((v) => v.nome === 'SHELL   TXT');
      assert.ok(shell, 'SHELL.TXT host');
      assert.strictEqual(host.leggi(shell.cluster, shell.dimensione)
        .toString('ascii'), 'ciao disco');
    });

    // M10: writer FAT32 host dichiarato (stesso formatter M9):
    // inserisce file nella radice con catene FAT specchiate, per
    // caricare programmi DNTE veri da eseguire via shell/VFS.
    const scriviFileFat32Host = (percorso, geo, nome83, contenuto) => {
      const img = fs.readFileSync(percorso);
      const inizioDati = geo.riservati + geo.nfats * geo.fatsz;
      const voceFat = (cl) => img.readUInt32LE(geo.riservati * 512 + cl * 4) & 0x0fffffff;
      const cluster = [];
      for (let cl = 3; cluster.length < Math.ceil(contenuto.length / 512); cl++)
        if (voceFat(cl) === 0) cluster.push(cl);
      const fd = fs.openSync(percorso, 'r+');
      cluster.forEach((cl, i) => {
        const settore = Buffer.alloc(512);
        contenuto.copy(settore, 0, i * 512, (i + 1) * 512);
        fs.writeSync(fd, settore, 0, 512, (inizioDati + (cl - 2)) * 512);
        const prossimo = i + 1 < cluster.length ? cluster[i + 1] : 0x0fffffff;
        for (let f = 0; f < geo.nfats; f++) {
          const v = Buffer.alloc(4); v.writeUInt32LE(prossimo, 0);
          fs.writeSync(fd, v, 0, 4, (geo.riservati + f * geo.fatsz) * 512 + cl * 4);
        }
      });
      const radice = inizioDati * 512;
      let slot = -1;
      for (let i = 0; i < 16; i++) if (img[radice + i * 32] === 0) { slot = i; break; }
      assert.ok(slot >= 0, 'slot radice libero');
      const voce = Buffer.alloc(32);
      voce.write(nome83, 0, 'ascii'); voce[11] = 0x20;
      voce.writeUInt16LE(cluster[0] >> 16, 20);
      voce.writeUInt16LE(cluster[0] & 0xffff, 26);
      voce.writeUInt32LE(contenuto.length, 28);
      fs.writeSync(fd, voce, 0, 32, radice + slot * 32);
      fs.closeSync(fd);
    };
    const programmaDnte = (nome) => {
      const bin = fs.readFileSync(costruisciUtente(nome));
      const testa = Buffer.alloc(16);
      testa.write('DNTE', 0, 'ascii'); testa[4] = 1;
      return Buffer.concat([testa, bin]);
    };
    if (!haStrumento('python3')) {
      salta('boot QEMU M10: shell completa info/memoria/processi/file/pulisci, sonde esegui',
        'python3 assente per socket seriale QEMU');
    } else prova('boot QEMU M10: shell completa info/memoria/processi/file/pulisci, sonde esegui', () => {
      const script = [
        'import socket,subprocess,time,os,sys,re',
        'ser=sys.argv[1]',
        'if os.path.exists(ser): os.unlink(ser)',
        "q=subprocess.Popen(['qemu-system-x86_64','-kernel',sys.argv[2],",
        " '-serial','unix:'+ser+',server','-display','none','-monitor','none',",
        " '-device','isa-debug-exit,iobase=0x501,iosize=4'],stderr=subprocess.DEVNULL)",
        's=socket.socket(socket.AF_UNIX)',
        'for _ in range(100):',
        '    try: s.connect(ser);break',
        '    except OSError: time.sleep(0.05)',
        's.settimeout(15)',
        "buf=b''",
        'def aspetta(marca):',
        '    global buf',
        '    while marca not in buf:',
        '        d=s.recv(4096); assert d, repr(buf); buf+=d',
        '    i=buf.index(marca)+len(marca);out,buf=buf[:i],buf[i:];return out',
        'def cmd(c,atteso):',
        '    s.sendall(c); ottenuto=aspetta(b\'dante> \')',
        '    assert ottenuto==atteso,(c,ottenuto,atteso)',
        "assert aspetta(b'dante> ')==b'Dante OS M11\\ndante> '",
        "cmd(b'pulisci\\n',b'pulisci\\n\\x1b[2J\\x1b[Hdante> ')",
        "s.sendall(b'info\\n'); r=aspetta(b'dante> ')",
        "assert re.fullmatch(rb'info\\ncpu max [0-9]+\\ncr0 [0-9]+ cr3 [0-9]+ cr4 [0-9]+\\ntick [0-9]+ preemption [1-9][0-9]* switch [0-9]+\\ndante> ',r),r",
        "s.sendall(b'memoria\\n'); r=aspetta(b'dante> ')",
        "assert re.fullmatch(rb'memoria\\nframe liberi [1-9][0-9]*\\nheap byte 1048576\\nvm attiva 1 nx 1\\nframe totali [1-9][0-9]* alloc [0-9]+ libera [0-9]+ in uso [0-9]+\\ndante> ',r),r",
        "s.sendall(b'processi\\n'); r=aspetta(b'dante> ')",
        "assert re.fullmatch(rb'processi\\nslot 0 idle (pronto|esecuzione)\\nslot 1 shell esecuzione\\nslot 2 fondo (dormiente|pronto)\\nslot 3 busy (pronto|esecuzione)\\nslot 4 utente vuoto\\nslot 5 utente2 vuoto\\ndante> ',r),r",
        "cmd(b'file\\n',b'file\\nnota 4\\nlog 0\\ndante> ')",
        "cmd(b'file /ram\\n',b'file /ram\\nnota 4\\nlog 0\\ndante> ')",
        // sonde esegui: assente=1, testo ramfs senza magic=2,
        // percorso ostile, argomenti extra, overflow riga
        "cmd(b'esegui /disco/UNO.BIN\\n',b'esegui /disco/UNO.BIN\\nerrore: esegui 1\\ndante> ')",
        "cmd(b'esegui nota\\n',b'esegui nota\\nerrore: esegui 2\\ndante> ')",
        "cmd(b'esegui ../etc\\n',b'esegui ../etc\\nerrore: nome non valido\\ndante> ')",
        "cmd(b'esegui nota extra\\n',b'esegui nota extra\\nerrore: argomenti extra\\ndante> ')",
        "cmd(b'info extra\\n',b'info extra\\nerrore: argomenti extra\\ndante> ')",
        "cmd(b'esegui '+b'x'*80+b'\\n',b'esegui '+b'x'*56+b'\\nerrore: riga troppo lunga\\ndante> ')",
        "cmd(b'utente\\n',b'utente\\nutente assente\\ndante> ')",
        "s.sendall(b'esci\\n')",
        "assert aspetta(b'DANTE-OS-OK\\n')==b'esci\\nfine\\nDANTE-OS-OK\\n'",
        'print(q.wait(timeout=10))',
      ].join('\n');
      const r = spawnSync('python3', ['-c', script,
        path.join(dir, 'ser-m10.sock'),
        path.join(dir, 'principale.boot.elf')],
        { encoding: 'utf8', timeout: 60000 });
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);
      assert.match(r.stdout, /^1$/m);
    });
    if (!haStrumento('python3')) {
      salta('boot QEMU M10: esegui UNO+DUE concorrenti da FAT32, riavvia persistenza, spegni busy',
        'python3 assente per socket seriale QEMU');
    } else prova('boot QEMU M10: esegui UNO+DUE concorrenti da FAT32, riavvia persistenza, spegni busy', () => {
      const immagine = path.join(dir, 'fat32-m10.img');
      const geo = formattaFat32(immagine);
      scriviFileFat32Host(immagine, geo, 'UNO     BIN', programmaDnte('programma-uno'));
      scriviFileFat32Host(immagine, geo, 'DUE     BIN', programmaDnte('programma-due'));
      scriviFileFat32Host(immagine, geo, 'TESTO   TXT', Buffer.from('non un programma'));
      const script = [
        'import socket,subprocess,time,os,sys,re',
        'ser,boot,img=sys.argv[1],sys.argv[2],sys.argv[3]',
        'if os.path.exists(ser): os.unlink(ser)',
        "q=subprocess.Popen(['qemu-system-x86_64','-kernel',boot,",
        " '-drive','file='+img+',format=raw,if=ide,index=0',",
        " '-serial','unix:'+ser+',server','-display','none','-monitor','none',",
        " '-device','isa-debug-exit,iobase=0x501,iosize=4'],stderr=subprocess.DEVNULL)",
        's=socket.socket(socket.AF_UNIX)',
        'for _ in range(100):',
        '    try: s.connect(ser);break',
        '    except OSError: time.sleep(0.05)',
        's.settimeout(30)',
        "buf=b''",
        'def aspetta(marca):',
        '    global buf',
        '    while marca not in buf:',
        '        d=s.recv(4096); assert d, repr(buf); buf+=d',
        '    i=buf.index(marca)+len(marca);out,buf=buf[:i],buf[i:];return out',
        "assert aspetta(b'dante> ')==b'Dante OS M11\\ndante> '",
        // file su disco + esegui non eseguibile (magic assente)
        "s.sendall(b'file /disco\\n'); r=aspetta(b'dante> ')",
        "assert b'UNO.BIN 8472\\n' in r and b'DUE.BIN 8472\\n' in r and b'TESTO.TXT 16\\n' in r,r",
        "s.sendall(b'esegui /disco/TESTO.TXT\\n')",
        "assert aspetta(b'dante> ')==b'esegui /disco/TESTO.TXT\\nerrore: esegui 2\\ndante> '",
        "s.sendall(b'crea /disco/SUB/\\n')",
        "assert aspetta(b'dante> ')==b'crea /disco/SUB/\\ncreato /disco/SUB/\\ndante> '",
        "s.sendall(b'esegui /disco/SUB\\n')",
        "assert aspetta(b'dante> ')==b'esegui /disco/SUB\\nerrore: esegui 2\\ndante> '",
        // due programmi concorrenti slot 4+5: DUE (10 tick)
        // finisce prima di UNO (30 tick), isolamento AS separati
        "s.sendall(b'esegui /disco/UNO.BIN\\n')",
        "r=aspetta(b'eseguito /disco/UNO.BIN slot 4\\n')",
        "s.sendall(b'esegui /disco/DUE.BIN\\n')",
        "r+=aspetta(b'UNO-FINE\\n')",
        "assert b'eseguito /disco/DUE.BIN slot 5\\n' in r,r",
        "assert b'PROGRAMMA-UNO\\n' in r and b'PROGRAMMA-DUE\\n' in r,r",
        "assert r.index(b'DUE-FINE\\n')<r.index(b'UNO-FINE\\n'),r",
        "s.sendall(b'utente\\n'); r=aspetta(b'dante> ')",
        "assert r.endswith(b'utente finito 11\\nutente2 finito 22\\ndante> '),r",
        "s.sendall(b'processi\\n'); r=aspetta(b'dante> ')",
        "assert b'slot 4 utente finito\\n' in r and b'slot 5 utente2 finito\\n' in r,r",
        // riavvia vero (8042): banner di nuovo, file persistito
        "s.sendall(b'crea /disco/PERS.TXT\\n'); aspetta(b'dante> ')",
        "s.sendall(b'scrivi /disco/PERS.TXT dopo riavvio\\n'); aspetta(b'dante> ')",
        "s.sendall(b'riavvia\\n')",
        "r=aspetta(b'Dante OS M11\\n')",
        "assert b'riavvio\\n' in r,r",
        "aspetta(b'dante> ')",
        "s.sendall(b'leggi /disco/PERS.TXT\\n')",
        "assert aspetta(b'dante> ')==b'leggi /disco/PERS.TXT\\ndopo riavvio\\ndante> '",
        // riuso slot sequenziale dopo riavvio
        "s.sendall(b'esegui /disco/UNO.BIN\\n')",
        "r=aspetta(b'UNO-FINE\\n')",
        "assert b'eseguito /disco/UNO.BIN slot 4\\n' in r,r",
        // spegni con programma attivo + busy kernel: sync+exit 3
        "s.sendall(b'esegui /disco/DUE.BIN\\nspegni\\n')",
        "r=aspetta(b'spegnimento\\n')",
        'print(q.wait(timeout=10))',
      ].join('\n');
      const r = spawnSync('python3', ['-c', script,
        path.join(dir, 'ser-m10b.sock'),
        path.join(dir, 'principale.boot.elf'), immagine],
        { encoding: 'utf8', timeout: 90000 });
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);
      assert.match(r.stdout, /^3$/m);
    });
    if (!haStrumento('python3')) {
      salta('boot QEMU M11: diagnostica log/irq/dump/simboli/diag, sonde overflow/invalido',
        'python3 assente per socket seriale QEMU');
      salta('boot QEMU M11: panic report shell e in handler IRQ',
        'python3 assente per socket seriale QEMU');
    } else {
    prova('boot QEMU M11: diagnostica log/irq/dump/simboli/diag, sonde overflow/invalido', () => {
      // M11 simboli host: .simboli generata in build == nm ELF,
      // readelf conferma symtab; risoluzione host indirizzo->nome
      const simboli = new Map(fs.readFileSync(
        path.join(dir, 'principale.elf.simboli'), 'utf8').trim().split('\n')
        .map((r) => { const [a, n] = r.split(' '); return [n, parseInt(a, 16)]; }));
      const nm = spawnSync('nm', [path.join(dir, 'principale.elf')],
        { encoding: 'utf8' });
      assert.strictEqual(nm.status, 0, nm.stderr);
      let confrontati = 0;
      for (const riga of nm.stdout.trim().split('\n')) {
        const parti = riga.split(' ');
        if (parti.length === 3 && parti[1] !== 'U') {
          assert.strictEqual(simboli.get(parti[2]), parseInt(parti[0], 16), riga);
          confrontati++;
        }
      }
      assert.ok(confrontati > 100, `simboli confrontati ${confrontati}`);
      assert.ok(simboli.has('df_avvio') && simboli.has('dante_gestore'));
      const readelf = spawnSync('readelf', ['-S', path.join(dir, 'principale.elf')],
        { encoding: 'utf8' });
      assert.match(readelf.stdout, /\.symtab/);
      const script = [
        'import socket,subprocess,time,os,sys,re',
        'ser=sys.argv[1]',
        'if os.path.exists(ser): os.unlink(ser)',
        "q=subprocess.Popen(['qemu-system-x86_64','-kernel',sys.argv[2],",
        " '-serial','unix:'+ser+',server','-display','none','-monitor','none',",
        " '-device','isa-debug-exit,iobase=0x501,iosize=4'],stderr=subprocess.DEVNULL)",
        's=socket.socket(socket.AF_UNIX)',
        'for _ in range(100):',
        '    try: s.connect(ser);break',
        '    except OSError: time.sleep(0.05)',
        's.settimeout(15)',
        "buf=b''",
        'def aspetta(marca):',
        '    global buf',
        '    while marca not in buf:',
        '        d=s.recv(4096); assert d, repr(buf); buf+=d',
        '    i=buf.index(marca)+len(marca);out,buf=buf[:i],buf[i:];return out',
        'def cmd(c,atteso):',
        "    s.sendall(c); ottenuto=aspetta(b'dante> ')",
        '    assert ottenuto==atteso,(c,ottenuto,atteso)',
        "assert aspetta(b'dante> ')==b'Dante OS M11\\ndante> '",
        "cmd(b'log\\n',b'log\\nlog totale 1 persi 0\\nlivello 0 tick 0 codice 1 valore 11\\ndante> ')",
        "s.sendall(b'irq\\n'); r=aspetta(b'dante> ')",
        "assert re.fullmatch(rb'irq\\nirq 32 [1-9][0-9]*\\nirq 36 [1-9][0-9]*\\ndante> ',r),r",
        "s.sendall(b'simboli\\n'); r=aspetta(b'dante> ')",
        "assert re.fullmatch(rb'simboli\\ntesto 0000000000100000 [0-9a-f]{16}\\ndati [0-9a-f]{16} [0-9a-f]{16}\\n(ancora (shell|fondo|busy|spegni|riavvia|prompt) [0-9a-f]{16}\\n){6}dante> ',r),r",
        "s.sendall(b'diag\\n'); r=aspetta(b'dante> ')",
        "assert re.fullmatch(rb'diag\\ndiagnostica\\nframe totali [1-9][0-9]* liberi [1-9][0-9]* alloc [0-9]+ libera [0-9]+ in uso [0-9]+\\nheap byte 1048576\\nultimo switch [0-5] [0-5] tick [0-9]+ tipo [123]\\n(switch [0-5] [0-9]+\\n){6}frame utente 0 0\\nlog totale [0-9]+ persi 0\\ndante> ',r),r",
        // dump valido: header Multiboot a 0x100000, byte esatti
        "cmd(b'dump 100000 16\\n',b'dump 100000 16\\ndump 0000000000100000\\n02 b0 ad 1b 02 00 00 00 fc 4f 52 e4 fa a3 00 d0\\ndante> ')",
        // sonde dump: nulla, regione utente, lunghezza eccessiva,
        // indirizzo non esadecimale, argomenti mancanti/extra
        "cmd(b'dump 0 16\\n',b'dump 0 16\\nerrore: dump\\ndante> ')",
        "cmd(b'dump 40000000 16\\n',b'dump 40000000 16\\nerrore: dump\\ndante> ')",
        "cmd(b'dump 100000 9999\\n',b'dump 100000 9999\\nerrore: dump\\ndante> ')",
        "cmd(b'dump zz 16\\n',b'dump zz 16\\nerrore: dump\\ndante> ')",
        "cmd(b'dump 100000\\n',b'dump 100000\\nerrore: dump\\ndante> ')",
        "cmd(b'dump 100000 16 extra\\n',b'dump 100000 16 extra\\nerrore: dump\\ndante> ')",
        // overflow ring log: 40 voci in ring 32, persi contati,
        // piu vecchia presente = valore 8 (1 boot + 40 - 32 - 1)
        "cmd(b'logprova\\n',b'logprova\\nlogprova 40\\ndante> ')",
        "s.sendall(b'log\\n'); r=aspetta(b'dante> ')",
        "assert r.startswith(b'log\\nlog totale 41 persi 9\\n'),r",
        "assert b'codice 90 valore 8\\n' in r and b'codice 90 valore 39\\n' in r,r",
        "assert b'codice 1 valore 11' not in r,r",
        "s.sendall(b'esci\\n')",
        "assert aspetta(b'DANTE-OS-OK\\n')==b'esci\\nfine\\nDANTE-OS-OK\\n'",
        'print(q.wait(timeout=10))',
      ].join('\n');
      const r = spawnSync('python3', ['-c', script,
        path.join(dir, 'ser-m11.sock'),
        path.join(dir, 'principale.boot.elf')],
        { encoding: 'utf8', timeout: 60000 });
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);
      assert.match(r.stdout, /^1$/m);
      // M11 stub GDB QEMU provato via protocollo RSP grezzo
      // (client gdb assente nell ambiente: NOT TESTED dichiarato
      // in docs/DEBUG.md, istruzioni esatte li)
      const stub = [
        'import socket,subprocess,time,sys',
        "q=subprocess.Popen(['qemu-system-x86_64','-kernel',sys.argv[1],",
        " '-serial','none','-display','none','-monitor','none','-s','-S'],",
        ' stderr=subprocess.DEVNULL)',
        'time.sleep(1)',
        "s=socket.create_connection(('127.0.0.1',1234),timeout=5)",
        'def pkt(d):',
        "    c=sum(d.encode())%256; s.sendall(('$%s#%02x'%(d,c)).encode())",
        '    time.sleep(0.3); return s.recv(65536)',
        "assert b'PacketSize' in pkt('qSupported')",
        "assert b'T05' in pkt('?')",
        "assert b'OK' in pkt('Z0,10000c,1')",
        "assert b'OK' in pkt('z0,10000c,1')",
        "pkt('D'); q.kill(); print('stub-ok')",
      ].join('\n');
      const g = spawnSync('python3', ['-c', stub,
        path.join(dir, 'principale.boot.elf')],
        { encoding: 'utf8', timeout: 30000 });
      assert.strictEqual(g.status, 0, g.stderr + g.stdout);
      assert.match(g.stdout, /stub-ok/);
    });
    prova('boot QEMU M12 stress: 8 task busy/mutex/cedi-dormi, frame, FAT32 grande+200 file', () => {
      const boot = costruisciEsempio('stress');
      const immagine = path.join(dir, 'fat32-stress.img');
      formattaFat32(immagine);
      const r = qemuDisco(boot, immagine);
      assert.match(r.stdout,
        /^BUSY8 giri-min [1-9][0-9]* preemption (4[0-9]|[5-9][0-9]|[0-9]{3,})\nMUTEX8 4000 attese [1-9][0-9]*\nCICLI8 1600 switch [0-9]+\nFRAME 12800 liberi [0-9]+\nFAT32-GRANDE 524288\nFAT32-FILE200\nSTRESS-OK\n$/,
        r.stdout);
      assert.strictEqual(r.status, 1);
      // verifica host indipendente: GRANDE.BIN 524288 pattern esatto,
      // 200 file cancellati, resta solo GRANDE nella radice
      const host = leggiFat32Host(immagine);
      const radice = host.voci(2);
      assert.deepStrictEqual(radice.map((v) => v.nome), ['GRANDE  BIN']);
      assert.strictEqual(radice[0].dimensione, 524288);
      const contenuto = host.leggi(radice[0].cluster, 524288);
      for (let i = 0; i < 524288; i++)
        assert.strictEqual(contenuto[i], (i * 7 + 3) % 251, `byte ${i}`);
    });
    prova('boot QEMU M12 stress: flood syscall ring3 200k tick + 1000 scrivi + 100 invalide', () => {
      const r = qemuUtente(costruisciUtente('utente-flood'));
      const x = (r.stdout.match(/x/g) || []).length;
      assert.strictEqual(x, 1000, r.stdout.slice(0, 200));
      assert.strictEqual(r.stdout.replace(/x/g, ''),
        'SONDA-FRAME-OK\nSONDA-KERNEL-OK\nFLOOD-OK\nUTENTE-ESCI-9\n' +
        'SHELL-VIVA\nCR3-OK\nRSP0-OK\nFRAME-OK\nUTENTE-OK\n');
      assert.strictEqual(r.status, 1);
    });
    prova('boot QEMU M12 fuzz BPB seedato: 16 mutazioni critiche, mount errore 7, niente hang', () => {
      // mulberry32 seed fisso: campi BPB critici con valori ostili
      // generati, non scelti a mano uno per uno (M9 copre i casi base)
      let stato = 20261225 >>> 0;
      const casuale = () => {
        stato = (stato + 0x6D2B79F5) >>> 0;
        let t = stato;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const campi = [
        [11, 2, [0, 256, 1024, 2048, 65535]],       // byte per settore
        [13, 1, [0, 3, 5, 6, 7, 9, 255]],           // settori per cluster
        [14, 2, [0]],                               // riservati
        [16, 1, [0, 3, 255]],                       // numero FAT
        [32, 4, [0, 100, 70001, 999999, 4294967295]], // totale settori
        [36, 4, [0, 1, 999999, 4294967295]],        // dimensione FAT
        [44, 4, [0, 1, 999999, 4294967295]],        // cluster radice
        [510, 2, [0, 0x1234, 0x55aa]],              // firma
      ];
      for (let caso = 0; caso < 16; caso++) {
        const [offset, dim, valori] =
          campi[Math.floor(casuale() * campi.length)];
        const valore = valori[Math.floor(casuale() * valori.length)];
        const immagine = path.join(dir, `fat32-fuzz-bpb-${caso}.img`);
        formattaFat32(immagine);
        const fd = fs.openSync(immagine, 'r+');
        const b = Buffer.alloc(4);
        if (dim === 1) b.writeUInt8(valore, 0);
        else if (dim === 2) b.writeUInt16LE(valore, 0);
        else b.writeUInt32LE(valore, 0);
        fs.writeSync(fd, b, 0, dim, offset);
        fs.closeSync(fd);
        const r = qemuDisco(path.join(dir, 'fat32.boot.elf'), immagine);
        assert.strictEqual(r.stdout, 'FAT32-ERRORE-7\n',
          `caso ${caso} offset ${offset} valore ${valore}: ${r.stdout}`);
        assert.strictEqual(r.status, 1, `caso ${caso}`);
      }
    });
    if (!haStrumento('python3')) {
      salta('boot QEMU M12 fuzz/flood shell seriale seedato, shell viva',
        'python3 assente per socket seriale QEMU');
    } else prova('boot QEMU M12 fuzz/flood shell seriale seedato, shell viva', () => {
      // 300 righe spazzatura seedate (~13,6 KiB, byte 1-127, righe
      // anche oltre 63 byte) flood in blocchi da 25: il ring RX 256
      // perde byte (persi contati, dichiarato), la shell deve
      // rispondere a tick dopo ogni blocco e chiudere pulita
      const script = [
        'import socket,subprocess,time,os,sys,random',
        'ser=sys.argv[1]',
        'if os.path.exists(ser): os.unlink(ser)',
        "q=subprocess.Popen(['qemu-system-x86_64','-kernel',sys.argv[2],",
        " '-serial','unix:'+ser+',server','-display','none','-monitor','none',",
        " '-device','isa-debug-exit,iobase=0x501,iosize=4'],stderr=subprocess.DEVNULL)",
        's=socket.socket(socket.AF_UNIX)',
        'for _ in range(100):',
        '    try: s.connect(ser);break',
        '    except OSError: time.sleep(0.05)',
        'buf=b""',
        'def aspetta(marca,timeout=15):',
        '    global buf',
        '    s.settimeout(timeout)',
        '    while marca not in buf:',
        '        d=s.recv(8192); assert d, repr(buf[-500:]); buf+=d',
        '    i=buf.index(marca)+len(marca);out,buf=buf[:i],buf[i:];return out',
        "assert aspetta(b'dante> ')==b'Dante OS M11\\ndante> '",
        'rng=random.Random(20261225)',
        'alfabeto=bytes(range(1,128))',
        'for blocco in range(12):',
        '    righe=[]',
        '    for _ in range(25):',
        '        n=rng.randrange(0,90)',
        '        riga=bytes(rng.choice(alfabeto) for _ in range(n))',
        "        riga=riga.replace(b'\\n',b' ').replace(b'\\r',b' ')",
        '        righe.append(riga)',
        "    s.sendall(b'\\n'.join(righe)+b'\\n')",
        '    # flood: ring RX 256 puo perdere byte (persi contati):',
        '    # la shell deve rispondere a tick entro 10 tentativi',
        '    vivo=False',
        '    for tentativo in range(10):',
        '        time.sleep(0.2)',
        "        s.sendall(b'\\ntick\\n')",
        '        try:',
        "            r=aspetta(b'\\ntick ',timeout=3)",
        "            r+=aspetta(b'dante> ',timeout=3)",
        "            assert b'PANIC' not in r, r[-500:]",
        '            vivo=True;break',
        '        except (socket.timeout,TimeoutError):',
        '            continue',
        "    assert vivo, 'shell non risponde dopo flood blocco %d'%blocco",
        "s.sendall(b'esci\\n')",
        "assert aspetta(b'DANTE-OS-OK\\n').endswith(b'esci\\nfine\\nDANTE-OS-OK\\n')",
        'print(q.wait(timeout=10))',
      ].join('\n');
      const r = spawnSync('python3', ['-c', script,
        path.join(dir, 'ser-m12-shell.sock'),
        path.join(dir, 'principale.boot.elf')],
        { encoding: 'utf8', timeout: 90000 });
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);
      assert.match(r.stdout, /^1$/m);
    });
    prova('boot QEMU M11: panic report shell e in handler IRQ', () => {
      const script = [
        'import socket,subprocess,time,os,sys,re',
        'def boot(comando):',
        '    ser=sys.argv[1]',
        '    if os.path.exists(ser): os.unlink(ser)',
        "    q=subprocess.Popen(['qemu-system-x86_64','-kernel',sys.argv[2],",
        "     '-serial','unix:'+ser+',server','-display','none','-monitor','none',",
        "     '-device','isa-debug-exit,iobase=0x501,iosize=4'],stderr=subprocess.DEVNULL)",
        '    s=socket.socket(socket.AF_UNIX)',
        '    for _ in range(100):',
        '        try: s.connect(ser);break',
        '        except OSError: time.sleep(0.05)',
        '    s.settimeout(10); buf=b""',
        '    def aspetta(marca):',
        '        nonlocal buf',
        '        while marca not in buf:',
        '            d=s.recv(4096); assert d, repr(buf); buf+=d',
        '        i=buf.index(marca)+len(marca);out,buf=buf[:i],buf[i:];return out',
        "    assert aspetta(b'dante> ')==b'Dante OS M11\\ndante> '",
        "    s.sendall(comando+b'\\n')",
        "    r=aspetta(b'traccia')",
        '    r+=aspetta(b"\\n")',
        '    q.kill(); q.wait(timeout=10); s.close()',
        '    return r',
        "r=boot(b'panico')",
        "assert re.search(rb'PANIC-14-0\\nCR2=0000000000000000 RIP=[0-9a-f]{16} RSP=[0-9a-f]{16} RFLAGS=[0-9a-f]{16}\\nRAX=[0-9a-f]{16} RBX=[0-9a-f]{16} RCX=[0-9a-f]{16} RDX=[0-9a-f]{16} RSI=[0-9a-f]{16} RDI=[0-9a-f]{16} RBP=[0-9a-f]{16}\\nR8=[0-9a-f]{16} R9=[0-9a-f]{16} R10=[0-9a-f]{16} R11=[0-9a-f]{16} R12=[0-9a-f]{16} R13=[0-9a-f]{16} R14=[0-9a-f]{16} R15=[0-9a-f]{16} CS=0000000000000008 SS=0000000000000010\\ntask 1 tick [0-9]+\\nsimbolo (shell|fondo|busy|spegni|riavvia|prompt)\\+[0-9]+\\ntraccia( [0-9a-f]{16})+\\n$',r),r",
        "r=boot(b'panicoh')",
        "assert b'panicoh armato\\n' in r,r",
        "assert re.search(rb'PANIC-14-0\\nCR2=0000000000000000 RIP=[0-9a-f]{16} .*\\ntask [0-5] tick [0-9]+\\nsimbolo (ignoto|(shell|fondo|busy|spegni|riavvia|prompt)\\+[0-9]+)\\ntraccia( [0-9a-f]{16})+\\n$',r,re.S),r",
        "print('panic-ok')",
      ].join('\n');
      const r = spawnSync('python3', ['-c', script,
        path.join(dir, 'ser-m11-panic.sock'),
        path.join(dir, 'principale.boot.elf')],
        { encoding: 'utf8', timeout: 60000 });
      assert.strictEqual(r.status, 0, r.stderr + r.stdout);
      assert.match(r.stdout, /panic-ok/);
    });
    }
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
  const percorsoSched = path.join(__dirname, '..', 'esempi', 'sistemi', 'scheduler.dante');
  const c = generaCFreestanding(generaIRSystems(
    fs.readFileSync(percorsoSched, 'utf8'), percorsoSched));
  assert.ok(c.includes('dante_cambia_contesto'));
  assert.ok(c.includes('(uintptr_t)df_task__a'));
});

prova('M7 preemption: intrinseci frame/switch tipizzati e rifiutati fuori', () => {
  assert.throws(() => controllaTipi(
    'funzione avvio() { x: usize = frame_interrotto() }'), /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione avvio() { pericoloso { x: booleano = cambia_stack_interrotto(u64(4096)) } }'),
    /cambia_stack_interrotto/);
  assert.throws(() => eseguiDante(
    'funzione f() { pericoloso { x: usize = frame_interrotto() } }\nf()'),
    /intrinseco hardware/);
  const ir = generaIRSystems('funzione gestore_interrupt(vettore: u64) {\n' +
    ' pericoloso { f: usize = frame_interrotto()\n' +
    ' ok: booleano = cambia_stack_interrotto(f) } }\nfunzione avvio() {}');
  const c = generaCFreestanding(ir);
  assert.ok(c.includes('dante_frame_irq'));
  assert.ok(c.includes('dante_cambia_stack_interrotto'));
  // IR a mano: tipo ritorno falso rifiutato dal verificatore
  const falso = JSON.parse(JSON.stringify(ir));
  falso.funzioni[0].corpo[0].corpo[1].expr.tipo = 'usize';
  assert.throws(() => verificaIRSystems(falso), /cambia_stack_interrotto restituisce booleano/);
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

prova('M8 ring3/syscall: intrinseci ABI sicuri, rsp0 pericoloso, target utente', () => {
  // ABI utente fuori da pericoloso, tipi verificati
  const ir = generaIRSystems(
    'funzione avvio() { x: u64 = syscall_utente(u64(2), u64(0), u64(0), u64(0))\n' +
    ' y: usize = memoria_utente()\n z: booleano = scrivi_byte_utente(u64(0), u8(65)) }');
  verificaUtente(ir);
  const c = generaCFreestanding(ir);
  assert.ok(c.includes('int $0x80'));
  assert.ok(c.includes('0xEE')); // gate IDT 128 DPL3
  assert.throws(() => controllaTipi(
    'funzione avvio() { x: u64 = syscall_utente(u64(2)) }'), /syscall_utente/);
  assert.throws(() => controllaTipi(
    'funzione avvio() { imposta_rsp0(u64(0)) }'), /pericoloso/);
  assert.throws(() => eseguiDante(
    'funzione f() { x: u64 = syscall_utente(u64(2), u64(0), u64(0), u64(0)) }\nf()'),
    /intrinseco hardware/);
  // target utente: hardware e handler kernel rifiutati
  assert.throws(() => verificaUtente(generaIRSystems(
    'funzione avvio() { pericoloso { scrivi_porta_u8(u16(1016), u8(65)) } }')),
    /vietato nel target x86_64-utente/);
  assert.throws(() => verificaUtente(generaIRSystems(
    'funzione avvio() { pericoloso { x: u64 = leggi_cr3() } }')),
    /vietato nel target x86_64-utente/);
  assert.throws(() => verificaUtente(generaIRSystems(
    'funzione gestore_interrupt(v: u64) {}\nfunzione avvio() {}')),
    /vietata nel target x86_64-utente/);
  // IR a mano: syscall con tipo ritorno falso rifiutata
  const falso = JSON.parse(JSON.stringify(ir));
  falso.funzioni[0].corpo[0].expr.tipo = 'u32';
  assert.throws(() => verificaIRSystems(falso), /syscall_utente restituisce u64/);
  // GDT utente DPL3 nello stub boot
  const sistemi = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'sistemi.js'), 'utf8');
  assert.ok(sistemi.includes('0x00CFF2000000FFFF')); // dati utente 0x28
  assert.ok(sistemi.includes('0x00AFFA000000FFFF')); // codice utente 0x30
});


prova('M9 VFS/FAT32: moduli composti, nomi 8.3 nel C freestanding', () => {
  const principale = path.join(__dirname, '..', 'esempi', 'sistemi', 'fat32.dante');
  const c = generaCFreestanding(generaIRSystems(
    fs.readFileSync(principale, 'utf8'), principale));
  for (const atteso of ['df_fat32__monta', 'df_fat32__apri',
      'df_fat32__scrivi__byte', 'df_vfs__risolvi__percorso',
      'df_vfs__monta', 'df_ramfs__crea'])
    assert.ok(c.includes(atteso), atteso);
  // niente libc nel percorso filesystem
  for (const vietato of ['fopen', 'malloc', 'printf'])
    assert.ok(!c.includes(vietato), vietato);
});

prova('M11 campo_frame: intrinseco pericoloso, tipi e IR a mano', () => {
  assert.throws(() => controllaTipi(
    'funzione avvio() { x: u64 = campo_frame(u64(17)) }'), /pericoloso/);
  assert.throws(() => controllaTipi(
    'funzione avvio() { pericoloso { x: u64 = campo_frame(u8(17)) } }'),
    /campo_frame/);
  assert.throws(() => eseguiDante(
    'funzione f() { pericoloso { x: u64 = campo_frame(u64(0)) } }\nf()'),
    /intrinseco hardware/);
  const ir = generaIRSystems(
    'funzione gestore_eccezione(v: u64, c: u64) { pericoloso { x: u64 = campo_frame(u64(17)) } }\nfunzione avvio() {}');
  const c = generaCFreestanding(ir);
  assert.ok(c.includes('dante_campo_frame'));
  assert.ok(c.includes('dante_frame_corrente'));
  const falso = JSON.parse(JSON.stringify(ir));
  falso.funzioni[0].corpo[0].corpo[0].expr.tipo = 'u32';
  assert.throws(() => verificaIRSystems(falso), /campo_frame restituisce u64/);
  assert.throws(() => verificaUtente(generaIRSystems(
    'funzione avvio() { pericoloso { x: u64 = campo_frame(u64(0)) } }')),
    /vietato nel target x86_64-utente/);
});

prova('M12 fuzz parser/tipi/IR systems seedato: mutazioni esempi, mai crash JS', () => {
  // mulberry32 seed fisso, corpus = tutti gli esempi systems +
  // moduli dante-os; mutazioni cancella/inserisci/sostituisci/
  // duplica/trunca. Esito ammesso: IR valida o ErroreDante.
  // Un crash JS (TypeError/RangeError/stack) = bug, riproducibile
  // da seed+caso stampati nell'assert.
  let stato = 20261225 >>> 0;
  const casuale = () => {
    stato = (stato + 0x6D2B79F5) >>> 0;
    let t = stato;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const intero = (n) => Math.floor(casuale() * n);
  const radice = path.join(__dirname, '..', 'esempi', 'sistemi');
  const file = [];
  for (const f of fs.readdirSync(radice).sort())
    if (f.endsWith('.dante')) file.push(path.join(radice, f));
  for (const f of fs.readdirSync(path.join(radice, 'dante-os')).sort())
    if (f.endsWith('.dante')) file.push(path.join(radice, 'dante-os', f));
  const sorgenti = file.map((f) => fs.readFileSync(f, 'utf8'));
  const alfabeto = '{}()=+-*/%<>&|!~^;:,.[]"\n abcdefgilmnoprstuvxyz0123456789_\'#';
  let validi = 0, rifiutati = 0;
  const inizio = Date.now();
  for (let caso = 0; caso < 1500; caso++) {
    let src = sorgenti[intero(sorgenti.length)];
    const mutazioni = 1 + intero(8);
    for (let m = 0; m < mutazioni; m++) {
      const pos = intero(src.length + 1), tipo = intero(5);
      if (tipo === 0) src = src.slice(0, pos) + src.slice(pos + 1 + intero(20));
      else if (tipo === 1) src = src.slice(0, pos) + alfabeto[intero(alfabeto.length)] + src.slice(pos);
      else if (tipo === 2) src = src.slice(0, pos) + alfabeto[intero(alfabeto.length)] + src.slice(pos + 1);
      else if (tipo === 3) src = src.slice(0, pos);
      else {
        const da = intero(src.length);
        src = src.slice(0, pos) + src.slice(da, da + 30) + src.slice(pos);
      }
    }
    try {
      generaIRSystems(src, file[0]);
      validi++;
    } catch (e) {
      assert.ok(e instanceof ErroreDante,
        `caso ${caso} seed 20261225: crash ${e.constructor.name}: ${e.message}`);
      rifiutati++;
    }
    assert.ok(Date.now() - inizio < 60000, 'timeout fuzz parser/tipi');
  }
  assert.strictEqual(validi + rifiutati, 1500);
  console.log(`  fuzz parser/tipi/IR: 1500 casi, ${validi} validi, ${rifiutati} ErroreDante, 0 crash`);
});

prova('M12 fuzz IR a mano ostile seedato: verificatore e C, mai crash/iniezione', () => {
  let stato = 987654321 >>> 0;
  const casuale = () => {
    stato = (stato + 0x6D2B79F5) >>> 0;
    let t = stato;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const intero = (n) => Math.floor(casuale() * n);
  const base = generaIRSystems(
    'g: u64 = u64(7)\n' +
    'funzione doppio(x: u64) -> u64 { restituisci x * u64(2) }\n' +
    'funzione avvio() {\n' +
    '  a: u64 = doppio(g)\n  i: u64 = u64(0)\n' +
    '  mentre i < u64(10) { a = a + i; i = i + u64(1) }\n' +
    '  se a > u64(3) { a = a - u64(1) } altrimenti { a = u64(0) }\n' +
    '  pericoloso {\n' +
    '    p: puntatore[u8] = puntatore[u8](usize(1048576))\n' +
    '    *p = u8(a)\n    scrivi_porta_u8(u16(1016), *p)\n  }\n}');
  const ostili = [null, true, false, 0, -1, 1e18, Number.MAX_SAFE_INTEGER,
    '', '"; EVIL();//', 'u8', 'u64', 'testo', 'puntatore[u8]', 'avvio',
    'inesistente', '+', ';', '__proto__', [], {}, [1, 2],
    { op: 'chiamata' }, 'niente', 'booleano', 3.5, 'pericoloso',
    'scrivi_porta_u8'];
  const percorsi = (o, out) => {
    if (o && typeof o === 'object')
      for (const k of Object.keys(o)) { out.push([o, k]); percorsi(o[k], out); }
    return out;
  };
  let accettate = 0, rifiutate = 0;
  const inizio = Date.now();
  for (let caso = 0; caso < 3000; caso++) {
    const ir = JSON.parse(JSON.stringify(base));
    const ps = percorsi(ir, []);
    const mutazioni = 1 + intero(4);
    for (let m = 0; m < mutazioni; m++) {
      const [o, k] = ps[intero(ps.length)];
      o[k] = JSON.parse(JSON.stringify(ostili[intero(ostili.length)]));
    }
    try {
      const c = generaCFreestanding(ir);
      assert.ok(!c.includes('EVIL'), `caso ${caso}: iniezione nel C`);
      accettate++;
    } catch (e) {
      assert.ok(e instanceof ErroreDante,
        `caso ${caso} seed 987654321: crash ${e.constructor.name}: ${e.message}`);
      rifiutate++;
    }
    assert.ok(Date.now() - inizio < 30000, 'timeout fuzz IR');
  }
  assert.strictEqual(accettate + rifiutate, 3000);
  console.log(`  fuzz IR ostile: 3000 casi, ${accettate} accettate, ${rifiutate} ErroreDante, 0 crash, 0 iniezioni`);
  // regressioni dei crash trovati dal fuzz M12 (14/5000 prima del fix)
  const nomeBool = JSON.parse(JSON.stringify(base));
  nomeBool.globali[0].nome = true;
  assert.throws(() => verificaIRSystems(nomeBool), /globale malformata/);
  const struttureNumero = JSON.parse(JSON.stringify(base));
  struttureNumero.strutture = 3.5;
  assert.throws(() => verificaIRSystems(struttureNumero), /strutture deve essere una lista/);
  const ramoNullo = JSON.parse(JSON.stringify(base));
  ramoNullo.funzioni[1].corpo[3].rami[0] = null;
  assert.throws(() => verificaIRSystems(ramoNullo), /ramo se malformato/);
  let profonda = { op: 'letterale', valore: 1, tipo: 'numero' };
  for (let i = 0; i < 5000; i++)
    profonda = { op: 'binaria', operatore: '+', tipo: 'u64',
      sx: { op: 'conversione', tipo: 'u64', expr: profonda },
      dx: { op: 'conversione', tipo: 'u64',
        expr: { op: 'letterale', valore: 1, tipo: 'numero' } } };
  const annidata = JSON.parse(JSON.stringify(base));
  annidata.funzioni[1].corpo[0].expr = profonda;
  assert.throws(() => verificaIRSystems(annidata), /annidamento troppo profondo|binaria/);
});

console.log(`\nsistemi: ${passati} PASS, 0 FAIL, ${saltati} SKIP`);


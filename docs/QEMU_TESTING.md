# Test QEMU — Dante Systems

Le prove freestanding vivono in `test/sistemi.js` e girano anche
dalla suite principale (`node test/test.js` le spawna come
`test/memoria.js` e somma PASS/SKIP ai conteggi totali).

```sh
node test/sistemi.js     # oppure: npm run sistemi
node test/test.js        # suite completa, sistemi inclusi
```

## Strumenti

| Strumento | Serve per | Se manca |
|---|---|---|
| `clang` **o** `gcc` | compilare C freestanding (fallback come la CLI) | SKIP disaggregati build+boot |
| `ld`, `objcopy`, `readelf`, `nm` (binutils GNU) | link, payload, verifica ELF | SKIP disaggregati build+boot |
| `qemu-system-x86_64` | boot veri (seriale, eccezioni, timer, scheduler, allocatore, tastiera, Dante OS) | 1 SKIP per ogni prova boot |
| `python3` | socket seriale/monitor QEMU (shell M14, sendkey tastiera) | SKIP di quelle 2 prove |

Build/boot freestanding sono provati solo su Linux (binutils GNU);
su macOS/Windows le prove build/boot sono SKIP dichiarati per prova,
le prove tipi/IR/C girano ovunque. SKIP non è mai PASS: il conteggio
finale `sistemi: N PASS, 0 FAIL, M SKIP` dice esattamente quante
prove non sono girate.

Installazione su Ubuntu/Debian:

```sh
sudo apt-get install -y --no-install-recommends \
  qemu-system-x86 clang binutils python3
```

## CI

`.github/workflows/ci.yml` ha un job `sistemi` (ubuntu, Node 22) che
installa qemu+clang+binutils+python3 e richiede **0 SKIP**
(`grep '^sistemi: [1-9][0-9]* PASS, 0 FAIL, 0 SKIP$'`): se uno
strumento manca o una prova boot salta, il job è rosso.

Nota dichiarata: il file workflow è pronto in locale, ma il push di
`.github/workflows/*` via connettore GitHub non è possibile senza
permesso `workflows`: va pushato da Tushi o con credenziali con
scope workflow. Finché non è pushato, il gate QEMU in CI è
**NOT TESTED in CI** (provato in locale).

## Cosa provano i boot

Output seriale COM1 confrontato byte a byte (transcript Dante OS
esatta salvo tick/battiti, valori temporali asseriti per
formato/minimo), uscita pulita via `isa-debug-exit` (status 1),
input reale: seriale via socket Unix (IRQ4) e tastiera PS/2 via
monitor `sendkey` (IRQ1). M6: boot con immagine disco IDE raw creata
dal test (magic/pattern, scrittura settore verificata anche nel file
dopo il boot), boot senza disco e con CD-ROM ATAPI (errore dichiarato,
niente hang), enumerazione PCI con ID reali host/IDE asseriti.
Timeout su ogni boot: un hang è un FAIL, non un'attesa infinita.
M7: preemption PIT (busy preemptato, mutex esatto sotto contesa,
race senza lock < totale, dormi/finito), Dante OS con task busy e
shell che risponde, sonde avversarie (switch da eccezione
rifiutato, canarino, guard overflow task). M8: ring3/syscall
buono/ostile/stack/busy. M9: FAT32 persistenza boot1/boot2 con
verifica host dell'immagine, sonde BPB/loop/pieno. M10: shell
completa, esegui UNO/DUE concorrenti, riavvia/spegni. M11:
diagnostica log/irq/dump/simboli, panic shell e in handler, stub
GDB RSP. M12: fuzz seedato parser/IR/BPB/shell, stress 8 task/
frame/FAT32, flood syscall; benchmark separato
`node test/benchmark-sistemi.js` (docs/PERFORMANCE.md).

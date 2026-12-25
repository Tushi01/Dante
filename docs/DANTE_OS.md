# Dante OS — struttura modulare e shell (M10)

Dante OS è il kernel composto in `esempi/sistemi/dante-os/`:
logica in Dante, assembly solo negli stub interrupt/switch/boot
giustificati (docs/SYSTEMS_AUDIT.md). Nessun rewrite in M10: la
struttura esistente M5–M9 è documentata e completata con shell
piena, loader programmi da VFS e due slot utente concorrenti.

## Moduli

| Modulo | Responsabilità | Interfaccia pubblica (nomi italiani) |
|---|---|---|
| `principale.dante` | kernel: boot/composizione, handler IRQ/eccezioni, task shell/fondo/busy, shell seriale | `avvio`, `gestore_interrupt`, `gestore_eccezione` |
| `seriale.dante` | driver COM1 TX polling + RX IRQ4 ring 256 B | `seriale_inizializza/scrivi_byte/scrivi_u64/leggi/persi` |
| `tastiera.dante` | driver PS/2 IRQ1, ultimo scancode | `tastiera_inizializza/gestisci/ultimo` |
| `pit.dante` | driver PIT 100 Hz IRQ0 | `pit_inizializza` |
| `pci.dante` | enumerazione PCI config 0xCF8/0xCFC | `pci_inizializza/conta/...` |
| `disco.dante` | driver ATA PIO LBA28, settori+flush | `disco_inizializza/leggi_settore/scrivi_settore` |
| `memoria.dante` | allocatore frame bitmap + page table W^X, guard, NX | `memoria_inizializza/attiva/nx`, `alloca_frame/libera_frame/frame_liberi`, `mappa_pagina/scollega_guardia` |
| `scheduler.dante` | scheduler preemptive RR, stati, quanto, mutex FIFO, CR3/rsp0 per switch | `scheduler_inizializza/crea_task/crea_task_utente/cedi/dormi/tick/preemption/switch/stato/uccidi` |
| `processo.dante` | processi ring3: AS separato, loader modulo/VFS, syscall int 0x80, fault/kill | `processo_inizializza/crea/esegui_vfs/stato/codice/uccidi/gestisci_syscall/fault` |
| `ramfs.dante` | filesystem RAM 16 file × 4096 B, nomi 1–4 char | `ramfs_crea/leggi/scrivi/esiste/...` |
| `fat32.dante` | FAT32 su ATA: BPB validato, catene anti-loop, subdir, cache+specchio FAT2 | `fat32_monta/apri/leggi_byte/scrivi_byte/...` |
| `vfs.dante` | VFS: montaggi `/ram` e `/disco`, percorsi, errori-valore 0–8 | `vfs_monta/conta/apri/leggi_byte/scrivi_byte/chiudi/sincronizza/risolvi_percorso` |

Layout heap a partizioni fisse dichiarate (docs/DRIVER.md):
tabella scheduler, stack+guard task kernel, RX+riga shell,
ramfs, tabella PCI, buffer disco, cache FAT32, percorso VFS,
stack kernel utente slot 4 (221184) e slot 5 (245760, cima
262144 = bitmap allocatore), tabella processi, bitmap a 256 KiB.

Slot scheduler: 0 idle, 1 shell, 2 fondo dormiente, 3 busy che
non cede mai (prova preemption), 4 e 5 processi utente ring3.

## Shell

Riga max 63 byte: oltre, `errore: riga troppo lunga` e scarto;
byte non validi, argomenti extra, nomi invalidi = errori
espliciti, mai overflow o perdite silenziose. Ogni comando
invoca il sottosistema vero, niente risposte simulate.

| Comando | Sottosistema reale |
|---|---|
| `aiuto` | elenco comandi |
| `pulisci` | sequenza ANSI ESC[2J ESC[H sulla seriale |
| `info` | `cpuid_eax(0)`, CR0/CR3/CR4 da intrinseci, tick/preemption/switch scheduler |
| `memoria` | `frame_liberi` allocatore, dimensione heap, VM attiva/NX modulo memoria |
| `processi` | `scheduler_stato` di ogni slot 0–5 con nome/stato |
| `file [PERCORSO]` / `elenco [PERCORSO]` | VFS `vfs_conta/voce_campo` (ramfs o FAT32) |
| `crea/scrivi/leggi/cancella PERCORSO [TESTO]` | VFS ramfs/FAT32, percorsi `/ram/NOME`, `/disco/[SUB/]FILE.EXT` |
| `monta` | mount FAT32 (automount al boot se BPB valido) |
| `esegui PERCORSO` | loader VFS → processo ring3 slot libero 4/5 (sotto) |
| `tick` / `task` | contatori scheduler, battiti fondo, giri busy, tasto PS/2, byte persi RX |
| `utente` / `uccidi` | stato/codice processi utente, terminazione+libera AS |
| `riavvia` | sync VFS, uccidi utenti, reset controller 8042 (0xFE su 0x64): QEMU riavvia davvero, FS persistito |
| `spegni` | sync VFS, uccidi utenti, QEMU isa-debug-exit 0x501 valore 1 (exit 3); ACPI hardware reale NOT TESTED |
| `esci` | fine shell, `DANTE-OS-OK` se preemption/busy provati |

Se la sync VFS fallisce, `riavvia`/`spegni` si rifiutano
(`errore: sync`): mai perdere dati in silenzio.

## Programmi utente (`esegui`)

Formato file eseguibile DNTE v1 (docs/UTENTE.md): header 16 byte
(`DNTE`, versione 1, riservati zero) + binario piatto
`--target x86_64-utente` max 12288 byte; file totale 17..12304.
`esegui` valida tipo (cartella rifiutata), dimensione e magic
prima di allocare; copia dal VFS aperto (ramfs o FAT32) in frame
propri, chiude il file, poi attiva il task ring3: il programma
non parte con il file ancora aperto. Errori: `errore: esegui 1`
assente/non apribile, `2` non eseguibile, `3` entrambi gli slot
utente occupati (mai preemption forzata di un programma attivo).

Esempi: `esempi/sistemi/programma-uno.dante` (attende 30 tick,
`esci(11)`) e `programma-due.dante` (10 tick, `esci(22)`):
lanciati insieme occupano slot 4+5 con address space separati,
due finisce prima di uno; slot riusabile in sequenza dopo la
fine. Isolamento M8 invariato: kernel supervisor, codice RX,
dati/stack RW+NX, guard, syscall validate, fault = terminazione
del solo processo.

## Funzionalità | Stato | Prova

| Funzionalità | Stato | Prova |
|---|---|---|
| Struttura modulare kernel/driver/memoria/scheduler/processo/FS/shell/programmi | fatto | tabella moduli sopra, nomi italiani coerenti, nessun rewrite M10 |
| Shell completa aiuto/pulisci/info/memoria/processi/file/leggi/scrivi/esegui/riavvia/spegni + esistenti | fatto | transcript QEMU socket M10: ANSI esatta, info CPU/CR reali, memoria frame/heap/VM, processi slot/stati, file ramfs |
| `esegui` loader da FAT32 (e ramfs via stesso VFS) header DNTE | fatto | UNO.BIN/DUE.BIN su immagine FAT32 host, eseguiti ring3 da shell |
| 2 programmi utente concorrenti + riuso sequenziale slot | fatto | slot 4+5, DUE-FINE prima di UNO-FINE, codici 11/22, riesecuzione post-riavvio slot 4 |
| Riavvio reale con persistenza | fatto | `riavvia` 8042: banner M11 di nuovo, PERS.TXT riletto esatto |
| Spegni con task busy + programma attivo | fatto | sync + isa-debug-exit, QEMU exit 3 distinto da `esci`=1 |
| Sonde avversarie shell | fatto | esegui assente 1, testo/cartella senza magic 2, `../etc` nome non valido, argomenti extra, riga 80 byte overflow rifiutata, shell viva dopo |
| ACPI spegnimento hardware reale, GRUB/Limine, APIC | non fatto | dichiarati: QEMU isa-debug-exit/8042, boot Multiboot1, PIC |
| CI QEMU, hardware reale | NOT TESTED | ci.yml escluso dal push (permesso workflows), QEMU 8.2.2 locale |

## M11 tooling/debug

Modulo `diagnostica.dante` (heap+202240, 4096 B: ring log,
contatori vettore, ancore simboli), dettaglio e limiti in
docs/DEBUG.md. Shell aggiuntiva: `log`, `irq`,
`dump INDIRIZZO_ESADecimale LUNGHEZZA`, `simboli`, `diag`,
sonde `logprova`/`panico`/`panicoh`; `memoria` con statistiche
frame, `uccidi` con `leak N`. Banner `Dante OS M11`.

| Funzionalità | Stato | Prova |
|---|---|---|
| Panic report vettore/codice/CR2/RIP/RSP/RFLAGS/GPR/CS/SS/task/tick | fatto | QEMU `panico`: formato stabile asserito, CS=8 SS=16, task 1 |
| Panic in handler IRQ | fatto | QEMU `panicoh`: fault in IRQ0, report completo, halt |
| Stack trace frame pointer validata, limiti dichiarati | fatto | traccia indirizzi in testo asserita; best-effort docs/DEBUG.md |
| Mappa simboli build nome->indirizzo, risoluzione ancora in panic/shell | fatto | `.simboli` == nm, readelf symtab, `simboli` ancore vere |
| Log livelli + ring consultabile, overflow contato | fatto | `log` boot; `logprova` 40 voci ring 32, persi 9, rotazione |
| Contatori interrupt per vettore, tracing scheduler | fatto | `irq` 32/36 nonzero; `diag` ultimo switch tipo, switch per slot |
| Dump sicuro solo kernel mappato, sonde invalide | fatto | dump 0x100000 byte Multiboot esatti; nulla/utente/lunghezza/extra rifiutati |
| Statistiche frame/heap, leak check processo ucciso | fatto | `diag`/`memoria` totali/alloc/libera/in uso; `uccidi` leak 0 busy ring3 |
| Stub GDB QEMU -s breakpoint entry | fatto (RSP) | protocollo grezzo qSupported/Z0 0x10000c OK nel test |
| Client gdb, DWARF, hardware reale, CI QEMU | NOT TESTED | gdb assente dichiarato, istruzioni esatte docs/DEBUG.md; ci.yml escluso permesso workflows |

## M12 stabilizzazione (fuzz/stress/benchmark)

Prove permanenti in `test/sistemi.js`: fuzz seedato parser/tipi/IR
(1500 mutazioni), IR a mano ostile (3000, regressioni dei crash
trovati), BPB FAT32 (16 mutazioni QEMU), flood shell seriale
(300 righe ~13,6 KiB: byte persi contati nel ring RX, shell viva
dopo ogni blocco). Stress `esempi/sistemi/stress.dante`: 8 task
busy/mutex/cedi-dormi con contatori esatti, allocatore frame
50x256, FAT32 file 512 KiB + 200 file; flood syscall ring3
`esempi/sistemi/utente-flood.dante` (200k tick + 1000 scrivi).
Benchmark `node test/benchmark-sistemi.js`, numeri e metodo in
docs/PERFORMANCE.md; audit finale 13 criteri in
docs/SYSTEMS_AUDIT.md. Versione proposta RC: Dante 1.3.0-rc.1
(Systems), dichiarata senza tag/release/merge.

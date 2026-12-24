# Dante Systems 2.0 — Audit M0 e piano M1–M12

Audit del profilo freestanding `x86_64-none` sul branch
`feat/systems-bare-metal` @ `5e4cc6b` (dopo M11–M14: IDT/eccezioni,
timer/tastiera, allocatore fisico, scheduler cooperativo, driver e
ramfs modulari, Dante OS con shell seriale). Tre revisori indipendenti
(CI/test, compilatore, kernel); ogni finding sotto è stato riprodotto
sul codice, non dedotto. Questo documento è la base di Systems 2.0:
M1 (CI/test) e M2 (hardening compilatore + kernel base) chiudono i
finding P0/P1 e la base kernel; il resto è pianificato M3–M12.

Regole di lavoro (invariate): niente merge/tag/release senza
approvazione esplicita di Tushi, commit piccoli con regressione
permanente per ogni fix, SKIP mai contato come PASS, limiti dichiarati
NOT TESTED quando una prova non è girata davvero.

## Stato al momento dell'audit

Funziona e provato in QEMU (seriale esatta, `test/sistemi.js`):
boot Multiboot1 → long mode, tipi fissi `u8..isize`, `puntatore[T]`,
blocco `pericoloso`, intrinseci porta/volatile/IDT/PIC/PIT/PS-2/
Multiboot/heap/contesto, handler Dante `gestore_eccezione`/
`gestore_interrupt`, allocatore fisico da mappa Multiboot, scheduler
cooperativo con `cedi`/`dormi`, moduli nel freestanding, Dante OS
(scheduler + timer + tastiera + seriale IRQ + ramfs + shell) con
transcript seriale esatta salvo valori temporali.

Non esiste / non provato: preemption, ring 3, memoria virtuale oltre
identity-map 1 GiB, APIC, IST/TSS, panic seriale, malloc generale,
AArch64/RISC-V, LLVM, hardware reale, bootloader vero (Limine/GRUB),
ownership/borrowing. QEMU è l'unica piattaforma di verifica.

## Matrice test (stato audit)

| Prova | Dove | In suite principale | In CI | Note |
|---|---|---|---|---|
| Tipi/layout/conversioni/pericoloso | `test/sistemi.js` | **no** | **no** | finding CI-1 |
| IR systems a mano invalida | `test/sistemi.js` | no | no | copertura parziale (F2/F3) |
| C freestanding senza libc | `test/sistemi.js` | no | no | |
| Build ELF64, nm/readelf | `test/sistemi.js` | no | no | richiede clang rigido (CI-4) |
| Boot QEMU seriale/eccezioni/timer | `test/sistemi.js` | no | no | QEMU assente in CI (CI-2) |
| Boot QEMU scheduler/allocatore | `test/sistemi.js` | no | no | |
| Boot QEMU tastiera/Dante OS shell | `test/sistemi.js` | no | no | python3 senza gate (CI-5) |
| Suite standard (interprete/nativo) | `test/test.js` | sì | sì 6 job | PR #8: 5/6, macOS Node 22 cancelled (CI-7) |

SKIP: se mancano gli strumenti, 7 prove QEMU collassano in 1–2 SKIP
(CI-3): il conteggio non dice quante prove non sono girate.

## Finding CI/test

| ID | Sev | Finding | Prova |
|---|---|---|---|
| CI-1 | P1 | `test/sistemi.js` non eseguito da `test/test.js` né da CI: regressioni systems invisibili al gate unico | grep in `test/test.js`, `.github/workflows/ci.yml`: nessun riferimento |
| CI-2 | P1 | QEMU non installato in CI: nessun boot provato in CI | `ci.yml` senza qemu |
| CI-3 | P2 | SKIP collassati: strumenti mancanti = 2 SKIP per 7+ prove; qemu assente = 1 SKIP per 7 prove | `test/sistemi.js` rami `mancanti`/qemu |
| CI-4 | P2 | Harness richiede clang rigido mentre la CLI ha fallback gcc | `strumenti = ['clang', ...]` in `test/sistemi.js` vs fallback in `src/cli.js` |
| CI-5 | P2 | Prove M14/tastiera usano python3; M14 senza gate python3 (crash invece di SKIP dichiarato) | spawn `python3` diretto nel test M14 |
| CI-6 | P2 | Docs stantii: BARE_METAL (niente interrupt/mappa), UNSAFE (intrinseci parziali), SPECIFICA (intrinseci parziali), API (versione 1.1.0, niente `--target`), CONTRIBUTING (15 moduli, niente sistemi), claim `RAMFS-OK` morto (M13 sostituito da transcript M14) | lettura docs vs codice |
| CI-7 | P3 | PR #8 CI 5/6: macOS Node 22 cancelled per capacità runner, nessun test eseguito in quel job | run CI PR #8; dichiarato, non un fallimento del codice |

## Finding compilatore

| ID | Sev | Finding | Prova (riproduzione) |
|---|---|---|---|
| F1 | **P0** | CLI `--target` sovrascrive file ancillari (`.boot.S`, `.ld`, `.wrapper.*`, `.boot.elf`, `.o`, `.payload.bin`) senza protezione D-03: symlink ancillare → sorgente = perdita dati | `compilaFreestanding` scrive ancillari senza `verificaUscitaCostruisci` su di essi |
| F2 | **P0** | Verificatore IR systems non verifica coerenza tipi: IR a mano incoerente accettata (binaria dx tipo diverso, letterale fuori range, globale fuori range, `fermati` fuori ciclo, ritorno tipo sbagliato, firma `task_fine`, argomenti chiamata) | mutazioni IR in audit: `verificaIRSystems` accetta |
| F3 | **P0** | Iniezione C via operatore `scrivi_puntatore` non in whitelist: `operatore` arbitrario finisce nel C generato | IR con `operatore: "; evil();//"` → C contiene il testo |
| F4 | P1 | `dimensione_di(struttura)` rotto in interprete e IR (verificatore senza layout strutture); `dimensione_di(puntatore[T])` non scrivibile (parser) nonostante SPECIFICA lo dichiari | `dimensione_di(P)` errore interprete/IR; `dimensione_di(puntatore[u8])` errore sintassi |
| F5 | P1 | Ombra locale annotata dichiarata dopo l'uso del nome: le letture precedenti leggono lo slot locale (default), non la globale; default tipi bassi divergenti: interprete `niente`, C freestanding `0` | `y = tick; tick: u64 = 5` → y=0; lettura prima di assegnazione in ramo: interprete `niente`, C `0` |
| F6 | P1 | Temporaneo `__p` di `*p += v` collide con variabile utente `__p`: semantica sbagliata in silenzio | C generato: `dv_____p` temp nasconde `dv_____p` utente |
| F7 | P1 | Interprete `~` e `-` senza wrap a dimensione fissa | `~u8(0)` → `-1` invece di `255`; `-i8(-128)` → `128` |
| F8 | P1 | Negazione i64 `INT64_MIN` in C: `-(int64_t)INT64_MIN` è UB | emitter unaria `-` senza percorso unsigned |
| F10 | P1 | Globali systems: inizializzatori poveri (niente `i8(-5)`, niente espressioni costanti, niente puntatore costante) | `g: i8 = i8(-5)` rifiutata da `costanteGlobale` |
| F14 | P1 | CLI fragile: warning del compilatore C ingoiati in freestanding (stderr mostrato solo a fallimento), errori non-Dante = stack trace grezzo | `esegui()` in `compilaFreestanding`; `throw e` in `avviaCLI` |
| F15 | P1 | Flag `-fno-strict-aliasing`/`-fno-delete-null-pointer-checks` assenti nel freestanding (puntatori raw/volatile: il compilatore può assumere aliasing/null) | lista flag in `compilaFreestanding` |

(F9, F11–F13: numerazione dei revisori, nessun finding aperto con
quei numeri in questa tornata.)

## Finding kernel

| ID | Sev | Finding | Prova |
|---|---|---|---|
| K01 | P1 | Nessun panic/IST: eccezione senza handler = `cli; hlt` muto; double fault senza IST = triple fault; canarino stack rileva ma non ferma (`ok = falso`, esecuzione continua) | dispatcher in `src/sistemi.js`; `controlla_canarino` negli esempi |
| K02 | P1 | Heap non azzerato (`.heap` NOLOAD fuori da BSS); partizioni heap magiche senza assert (offset 64/96/128 KiB a mano in 4 file); allocatore non componibile: bitmap a `inizio_heap()` collide con tabella scheduler a `inizio_heap()`; `inizializzato = vero` prima della validazione magic Multiboot (init fallita = mai ritentabile, allocazioni su bitmap non valida) | linker script + boot asm; `allocatore.dante`, `principale.dante`, `ramfs.dante`, `seriale.dante` |
| K03 | P1 | Allineamento trampolino/stub IDT sbagliato: `dante_trampolino_fine` sottrae 8 e chiama `task_fine` con rsp%16=0 all'entry (ABI vuole 8); stub comune chiama `dante_gestore` senza allineare rsp (contesto interrotto arbitrario) | conteggio frame in BOOT_ASM |
| K04 | P1 | `dormi()` da handler (o `cedi()` in handler) congela senza EOI: trap muto, tick morto | `dormi` senza guardia `in_handler`; `cedi` trap `cli; hlt` |
| K05 | P2 | Race allocatore/ramfs (nessuna guardia contesto handler); TX seriale polling senza timeout (UART guasta = hang); drain RX illimitato in handler (flood = handler infinito, EOI mai) | esempi dante-os/allocatore |
| K07 | P2 | `salta_lf` shell non resettato da backspace/byte invalidi (LF successivo ingoiato a torto); IRQ spurio PIC (7/15) non gestito: EOI sbagliato | `task_shell`; dispatcher EOI incondizionato |

(K06: numerazione revisori, nessun finding aperto.)

## Priorità

1. **P0 (M2)**: F1, F2, F3 — perdita dati e iniezione/coerenza IR.
2. **M1**: CI-1..CI-6 — senza gate, ogni fix successivo è invisibile.
3. **P1 compilatore (M2)**: F4, F5, F6, F7, F8, F10, F14, F15.
4. **Kernel base (M2)**: K01 (panic seriale; IST/TSS se provabile),
   K02 (heap azzerato, layout assert, bitmap componibile, init dopo
   validazione), K03, K04, K07 `salta_lf`; K05 guardie/timeout/drain
   limitato dove fattibile senza riscrivere i driver.
5. **M3+**: il resto del piano sotto.

## Piano M1–M12 (Systems 2.0)

| Milestone | Contenuto | Gate |
|---|---|---|
| M1 | CI/test: sistemi in suite principale, SKIP disaggregati, gate python3, toolchain fallback allineato, job CI ubuntu sistemi con qemu+clang+binutils e gate 0 SKIP, docs QEMU_TESTING/CONTRIBUTING | suite completa locale con conteggi sommati; workflow locale pronto (push workflow non possibile via connettore: dichiarato) |
| M2 | Hardening: P0 F1–F3, P1 F4–F8/F10/F14/F15, kernel base K01–K05/K07 (panic, heap zero, layout, allineamenti, guardie) | regressione permanente per fix; sistemi completo con QEMU; suite standard completa |
| M3 | IST/TSS completi (double fault, NMI), panic con registri/CR2, stack guard page con paging 4 KiB | QEMU: double fault catturato, non triple |
| M4 | Memoria virtuale: page table proprie, mappa kernel/user, allocatore heap generale (malloc/free) componibile | QEMU + test allocatore ostile |
| M5 | Scheduler preemptive da timer, priorità, sleep/wait queue | QEMU interleaving deterministico |
| M6 | Ring 3 + syscall (int 0x80/syscall), processi utente isolati | QEMU: user fault non uccide kernel |
| M7 | Driver: APIC/IOAPIC, tastiera layout completo, seriale DMA/IRQ TX | QEMU sendkey/seriale |
| M8 | Filesystem: ramfs con directory/nomi lunghi, VFS minimo, disco virtio-blk lettura | QEMU transcript |
| M9 | Ownership/borrowing proposta → prototipo (riferimenti sicuri lessicali) | design doc + test negativi |
| M10 | Bootloader vero (Limine) + Multiboot2, mappa memoria completa | QEMU Limine boot |
| M11 | AArch64-none (stesso subset, QEMU virt) | boot seriale AArch64 |
| M12 | Hardware reale: boot su macchina fisica, stabilizzazione, release candidate Systems | prova su hardware dichiarata |

Ogni milestone: una alla volta, test QEMU reali prima di dichiararla,
limiti NOT TESTED espliciti. Nessuna milestone autorizza merge/release.

## Esiti M1/M2 (Systems 2.0, questo branch)

- M1: `test/sistemi.js` spawnato da `test/test.js` con conteggi
  sommati, SKIP disaggregati per prova, gate python3, toolchain
  clang-o-gcc, script `npm run sistemi`, job CI ubuntu sistemi con
  qemu+clang+binutils e gate 0 SKIP in `.github/workflows/ci.yml`
  (file locale pronto; push workflow via connettore non possibile
  senza permesso `workflows`: dichiarato, CI QEMU NOT TESTED finché
  Tushi non lo pusha), `docs/QEMU_TESTING.md`.
- M2 P0: F1 ancillari CLI protetti (symlink/preziosi/sorgente),
  F2/F3 verificatore IR coerenza tipi completa + whitelist
  operatori ovunque.
- M2 P1: F4 dimensione struttura/puntatore, F5 default 0 + ombra
  dopo lettura errore, F6 temporaneo senza collisione, F7 wrap
  interprete, F8 negazione unsigned, F10 globali costanti complete,
  F14 warning visibili/errori puliti, F15 flag
  `-fno-strict-aliasing -fno-delete-null-pointer-checks`.
- M2 kernel: K01 panic seriale default + IST1/TSS double fault +
  canarino che ferma, K02 heap azzerato/layout assert/bitmap a
  256 KiB componibile/init dopo validazione, K03 allineamenti
  stub/trampolino, K04 guardie dormi/cedi handler, K05 guardie
  handler allocatore/ramfs + TX timeout + drain RX limitato,
  K07 salta_lf + IRQ spurio PIC.
- Resta M3+: CR2/registri panic, guard page, preemption, ring 3,
  memoria virtuale, APIC, Limine, AArch64, hardware reale
  (NOT TESTED), ownership.

## Esiti M3/M4/M5 (Systems 2.0, questo branch)

Nota: la missione M3-M5 ha ridefinito le milestone rispetto alla
tabella M1-M12 sopra (M3 backend ELF, M4 boot, M5 memoria
virtuale): gli esiti sotto seguono la missione, la tabella resta
il piano originale per il resto (preemption, ring3, APIC, Limine,
AArch64, hardware reale: NOT TESTED).

- M3 backend ELF: segmenti PT_LOAD W^X (testo+rodata RX,
  dati+bss+heap RW a pagina separata, wrapper RX+R, mai RWE,
  warning ld fatale), simboli confini `__inizio/__fine_testo/dati`,
  alias CLI `x86_64-freestanding`, `--mappa` opzionale protetta
  come ancillare, determinismo doppia build byte-identica provato,
  incompatibili `--debug`/`--mappa` fuori contesto = errore d'uso.
- M4 boot: guardia CPUID (long mode/PAE/MSR, `BOOT-NO-LM` provato
  QEMU `-cpu qemu32`), flag Multiboot bit1 mappa richiesta, GDT
  esplicita documentata, CR0 WP, EFER.NXE da CPUID, panic con
  CR2/RIP/RSP/RFLAGS/registri dal frame stub, intrinseci
  pericoloso tipizzati `leggi_cr0/cr2/cr3/cr4`, `scrivi_cr3`,
  `invalida_tlb`, `abilita_nx`, `cpuid_eax/edx/ecx`, confini ELF,
  `guardia_stack`, `chiama_indirizzo`; guard page stack boot
  riservata e scollegata dalla VM.
- M5 memoria virtuale: modulo Dante `dante-os/memoria.dante`
  (allocatore frame bitmap + PML4/PDPT/PD/PT, split 2 MiB,
  identity 1 GiB RW+NX, testo RX, dati RW+NX, pagina nulla/guard
  scollegate, verifica prima di CR3), API mappa/scollega/permessi
  con W^X imposto e rifiuti anti-alias/remap kernel/frame tabella,
  TLB `invlpg`, demand/recupero da handler; Dante OS la attiva
  allo boot con guard task scollegate e allocatore componibile.
  QEMU `MEMORIA-OK`: mappa nuova scrivi/leggi, RO/NX fault
  catturati e recuperati, unmap+TLB, guard overflow, sonde ostili,
  esaurimento frame pulito. Revisione avversaria interna inclusa
  (alias PT/dati, cpuid_eax per NX, hint allocatore a cavallo di
  byte).
- Limiti onesti: identity 1 GiB, niente ring3/preemption/APIC/
  malloc, single-core, handler demand scritto dal kernel, boot
  RWX transitorio se la VM non viene inizializzata, hardware
  reale e CI QEMU NOT TESTED (workflow non pushato).

## Esiti M6 (Systems 2.0, questo branch)

Nota: anche M6 segue la missione (interrupt/driver), non la tabella
M1-M12 sopra (ring 3 resta NOT TESTED).

- Interfaccia driver modulare in Dante (`docs/DRIVER.md`):
  `<nome>_inizializza -> u64` idempotente, codici errore
  1/2/3/4/5 dichiarati, sincronizzazione per driver; COM1/PS2
  allineati, PIT estratto da principale in `pit.dante`.
- PCI reale: config meccanismo 1 via intrinseci u32 esistenti,
  scan 256x32xfunzioni multifunzione, vendor/device/classe/BAR0-5
  in tabella heap verificata (32 voci + troncati), argomenti fuori
  range rifiutati, coppia indirizzo+dati atomica cli/IF.
- Block device ATA PIO LBA28 (scelta motivata vs virtio-blk legacy
  in docs/DRIVER.md), nuovi intrinseci tipizzati porta u16
  verificati in tipi/IR/interprete/emitter; IDENTIFY, lettura/
  scrittura settore, FLUSH, timeout limitati, buffer del driver.
- APIC valutato e rimandato dichiarato: MMIO 0xFEE00000 fuori
  identity map, `mappa_pagina` rifiuta pa>=1 GiB e manca PCD/PWT;
  servono mappa_mmio dedicata, intrinseci MSR, ACPI MADT per
  IOAPIC. PIC resta, nessuna simulazione.
- Revisione avversaria: race config/IRQ (fix cli atomico +
  regressione QEMU 1 kHz handler legge config), ERR dopo FLUSH
  non controllato (fix), buffer disco da handler (guard),
  ATAPI/slave-assente sonde QEMU pulite. Reviewer indipendente non
  spawnabile a questa profondita: revisione con sonde concrete,
  dichiarata.
- Test QEMU reali: sistemi 42 PASS/0 FAIL/0 SKIP (PCI host/IDE
  reali, DISCO-OK con scrittura verificata nel file immagine,
  DISCO-ASSENTE-4 senza disco e con ATAPI). Suite completa: vedi
  STATO. Limiti: niente virtio/DMA/APIC/filesystem su disco,
  hardware reale e CI QEMU NOT TESTED.

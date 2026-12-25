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

## Esiti M7 (Systems 2.0, questo branch)

Nota: M7 segue la missione (scheduler preemption), non la tabella
M1-M12 sopra (ring 3 resta NOT TESTED). Reviewer indipendente non
spawnabile a questa profondita: revisione avversaria con sonde
concrete QEMU, dichiarata.

| Funzionalita | Stato | Prova |
|---|---|---|
| Preemption PIT IRQ0, busy mai cede | fatto | QEMU `preemption.dante`: BUSY giri/preemption >= 1, testimone avanza e ferma busy |
| Frame unificato IRQ/cooperativo, GPR/rflags/IF | fatto | busy locale esatto, sonda cli (tick/preemption fermi a IF=0), interleaving M12 esatto preemption 0 |
| EOI una volta prima dello switch | fatto | tick continua per 400 incrementi mutex a attesa tick; IRQ1/IRQ4 Dante OS dopo preemption |
| Guard handler (cedi/dormi/mutex rifiutati) | fatto | sonda in IRQ0 `preemption.dante`; switch da eccezione rifiutato `ECC-OK` |
| Stati/quanto/dormi/cedi compatibili | fatto | dormi scadenza >= 50 tick, stato dormiente osservato, finito mai risvegliato, quanto 0 rifiutato |
| Mutex FIFO con blocco, contesa reale | fatto | QEMU MUTEX 400 esatto, attese > 0 (attesa tick in sezione critica) |
| Race senza lock controllata | fatto | QEMU RACE < 100 (leggi-aspetta 4 tick-scrivi, aggiornamenti persi) |
| Dante OS shell con task busy | fatto | transcript socket: task busy giri >= 1, preemption >= 1, shell risponde, DANTE-OS-OK |
| Canarino/guard overflow task | fatto | canarino schiacciato halt senza DOPO; ricorsione indiretta guard PANIC-8 IST CR2 guard |
| Priorita/priority inheritance/SMP | non fatto | round-robin dichiarato, single-core |
| Ring3/syscall/isolamento | fatto in M8 | tabella Esiti M8 sotto |
| Semaforo separato | non fatto | coda di attesa del mutex; semaforo dichiarato assente |
| Handler IST dedicato IRQ | valutato, non fatto | handler su stack task limitato + guard/canary; IST1 solo #DF, dichiarato |

- Intrinseci nuovi tipizzati `frame_interrotto`/
  `cambia_stack_interrotto` verificati in tipi/IR/interprete/
  emitter; switch solo IRQ 32-47 primo livello (annidato/eccezione
  frame 0, rifiuto), assembly confinato stub/switch giustificato,
  logica scheduler/mutex in Dante.
- Limiti onesti: niente priorita/inheritance (cli o mutex lungo
  ritarda), proprietario mutex che finisce blocca i waiter,
  deadlock tutti-bloccati = attesa dichiarata, stampe da task
  multipli possono intrecciarsi, hardware reale e CI QEMU NOT
  TESTED (workflow non pushato).

## Esiti M8 (Systems 2.0, questo branch)

Nota: M8 segue la missione (ring3/syscall/isolamento). Reviewer
indipendente non spawnabile a questa profondita: revisione
avversaria con sonde concrete QEMU, dichiarata. ABI in
docs/UTENTE.md (int 0x80 valutato contro syscall/sysret).

| Funzionalita | Stato | Prova |
|---|---|---|
| GDT utente DPL3, TSS rsp0 per task, iretq ring3 | fatto | QEMU utente-buono: UTENTE-CIAO da ring3, RSP0-OK sopravvissuto |
| AS separato per processo, kernel supervisor, user RX/RW+NX, guard | fatto | utente-ostile: accesso kernel UTENTE-FAULT-14-5-CR2-1048576, shell viva |
| CR3 switch scheduler, niente leak | fatto | CR3-OK + FRAME-OK (frame liberi identici dopo libera) in ogni boot utente |
| Programma utente Dante freestanding, loader modulo Multiboot | fatto | --target x86_64-utente, hardware rifiutato a compile-time (unit), -initrd caricato |
| Syscall ABI scrivi/tick/esci/alloca/leggi_file | fatto | utente-buono transcript esatta: TICK-OK, RAMFS-UTENTE, UTENTE-ESCI-7 |
| Validazione puntatori sonde ostili | fatto | SONDA-PTR/LEN/NUM/FILE/GUARD/OVERFLOW/ALLOC/RX/KERNEL/FRAME-OK, kernel sopravvive |
| Stack utente overflow guard | fatto | utente-stack UTENTE-FAULT-14-6 CR2 in guard, shell viva |
| Preemption processo busy, shell risponde | fatto | Dante OS -initrd busy: utente attivo, task preemption>=1, uccidi, DANTE-OS-OK |
| Rientro syscall | fatto | gate interrupt IF=0 + flag rientro -6 + sonda frame/kernel; rientro annidato impossibile per costruzione dichiarato |
| fork/exec/segnali/SMEP/SMAP/priorita | non fatto | limiti dichiarati docs/UTENTE.md |

## Esiti M9 (Systems 2.0, questo branch)

Nota: M9 segue la missione (VFS/storage/FAT32). Reviewer
indipendente non spawnabile a questa profondita: revisione
avversaria con sonde concrete QEMU, dichiarata. Dettaglio e
tabella completa in docs/VFS.md.

| Funzionalita | Stato | Prova |
|---|---|---|
| VFS mount/file/cartella/metadati/errori valori, ramfs dietro VFS | fatto | QEMU fat32.dante ramfs via VFS, codici 3/4, leggi_file syscall invariata |
| FAT32 BPB parse validato stretto | fatto | 8 varianti BPB ostili mount errore 7, disco assente 5 |
| FAT chain, root+subdir, crea/leggi/scrivi/cancella, riuso | fatto | SUB/DATI.BIN 5000 byte, estensione directory 20 file, TEMP/NUOVO riuso slot, gap azzerato |
| Persistenza riavvio stessa immagine | fatto | boot1 FAT32-OK scrive PERSIST.TXT 3000 byte, boot2 FAT32-PERSISTE-OK contenuto esatto, parser host indipendente + FAT2 specchio |
| Shell file VFS/FAT monta/elenco/crea/scrivi/leggi/cancella | fatto | transcript socket boot1/boot2, subdir, cancella cartella non vuota rifiutata |
| Syscall utente leggi_percorso (ABI v1 estesa n.6, -7) | fatto | utente-vfs ring3 legge SHELL.TXT post-riavvio, sonde assente -7, ptr kernel -2, senza terminatore -7 |
| Sonde avversarie loop/fuori range/pieno/nomi invalidi | fatto | catena loop e cluster 999999 errore 7 FAT intatta, disco pieno errore 5, CON/minuscolo/spazio errore 2 |
| LFN/partizioni/journaling/RTC | non fatto | 8.3 e timestamp fisso 2026-01-01 dichiarati docs/VFS.md |
| mkfs.fat/mtools/fsck.fat host | NOT TESTED | assenti nell'ambiente: formatter+parser host dichiarati nel test |

## Esiti M10 (Systems 2.0, questo branch)

Nota: M10 segue la missione (Dante OS modulare/shell/programmi).
Reviewer indipendente non spawnabile a questa profondita:
revisione avversaria con sonde concrete QEMU, dichiarata.
Dettaglio e tabella completa in docs/DANTE_OS.md. Push snapshot
M6-M9 rilanciato a inizio M10: carta approvazione scaduta, non
eseguito, remote invariato 0f4afd8, proseguito locale.

| Funzionalita | Stato | Prova |
|---|---|---|
| Struttura modulare documentata, nomi italiani, niente rewrite | fatto | docs/DANTE_OS.md tabella moduli/API/layout/slot |
| Shell aiuto/pulisci/info/memoria/processi/file + esistenti | fatto | transcript QEMU M10: ANSI esatta, CPUID/CR reali, frame/heap/VM, stati slot 0-5 |
| esegui loader DNTE da FAT32/ramfs via VFS, validazione magic/dim/tipo | fatto | UNO.BIN/DUE.BIN da immagine FAT32; testo/cartella errore 2, assente 1 |
| 2 programmi utente concorrenti AS separati + riuso sequenziale | fatto | slot 4+5, DUE-FINE prima UNO-FINE, codici 11/22, slot occupati errore 3, riesecuzione post-riavvio |
| Riavvia 8042 con persistenza, spegni busy isa-debug-exit | fatto | banner M10 di nuovo + PERS.TXT esatto; spegni con programma attivo exit QEMU 3 |
| Sonde shell ostili/overflow | fatto | ../etc, argomenti extra, riga lunga, shell viva dopo |
| ACPI/hardware reale/CI QEMU | NOT TESTED | dichiarati, ci.yml escluso permesso workflows |

## Esiti M11 (Systems 2.0, questo branch)

Nota: M11 segue la missione (tooling/debug). Reviewer
indipendente non spawnabile a questa profondita: revisione
avversaria con sonde concrete QEMU, dichiarata. Dettaglio e
tabella completa in docs/DEBUG.md e docs/DANTE_OS.md. Push
snapshot M7-M10 rilanciato a inizio M11: carta approvazione
scaduta (timeout), non eseguito, remote invariato 0f4afd8,
proseguito locale; ci.yml escluso dichiarato.

| Funzionalita | Stato | Prova |
|---|---|---|
| Panic report completo + campo_frame | fatto | QEMU panico/panicoh formato stabile, task/tick, GPR/CS/SS |
| Stack trace validata best-effort | fatto | frame pointer kernel, RBP/ritorni validati, limiti dichiarati |
| Simboli build + risoluzione ancora | fatto | .simboli == nm, readelf symtab, shell simboli |
| Log livelli/ring + overflow | fatto | logprova 40/32 persi 9 rotazione asserita |
| Contatori IRQ + tracing scheduler | fatto | irq vettori, diag ultimo switch/per slot |
| Dump sicuro + sonde | fatto | byte Multiboot esatti, invalido/utente/extra rifiutati |
| Allocazioni statistiche + leak ucciso | fatto | diag/memoria, uccidi leak 0, rollback syscall frame |
| Stub GDB QEMU | fatto (RSP) | qSupported/Z0 entry OK via protocollo grezzo |
| Client gdb/DWARF/hardware/CI QEMU | NOT TESTED | gdb assente, istruzioni docs/DEBUG.md |

## Esiti M12 (Systems 2.0, questo branch)

Nota: M12 segue la missione (stabilizzazione finale). Reviewer
indipendente non spawnabile a questa profondita: fuzz/stress con
sonde concrete e regressioni permanenti, dichiarati. Push snapshot
M7-M11 rilanciato a inizio M12: carta approvazione scaduta, non
eseguito, remote invariato 0f4afd8, proseguito locale;
ci.yml escluso dichiarato (permesso workflows).

| Funzionalita | Stato | Prova |
|---|---|---|
| Fuzz parser/tipi/IR systems seedato | fatto | 1500 mutazioni seed 20261225 su esempi+moduli: solo IR valida o ErroreDante, 0 crash JS, timeout 60 s |
| Fuzz IR a mano ostile seedato | fatto | 3000 mutazioni seed 987654321: verificatore+C, 0 crash, 0 iniezioni; bug trovati e corretti con regressioni (nome non-stringa coercito da regex, strutture non-lista, ramo se nullo, annidamento patologico) |
| Fuzz BPB FAT32 seedato | fatto | 16 mutazioni campi critici QEMU: mount errore 7 esatto, niente hang |
| Fuzz/flood shell seriale seedato | fatto | 300 righe ~13,6 KiB flood QEMU: byte persi contati nel ring RX, shell risponde a tick dopo ogni blocco, esci pulito |
| Stress scheduler/preemption | fatto | 8 task busy avanzano solo per preemption (>=40), mutex 8x500=4000 esatto attese>0, cedi/dormi 8x200=1600 esatto |
| Stress allocatore frame | fatto | 50 cicli x 256 frame, nessun duplicato, frame_liberi invariante, statistiche alloc/libera +12800 esatte |
| Stress FAT32 | fatto | GRANDE.BIN 524288 byte pattern esatto (verifica host indipendente), 200 file crea/scrivi/leggi/cancella, conteggi directory esatti |
| Stress syscall/seriale flood | fatto | ring3 200000 tick + 1000 scrivi da 1 byte contati esatti + 100 syscall invalide errore negativo, kernel sopravvive |
| Benchmark riproducibili | fatto | `node test/benchmark-sistemi.js`: build/ELF/boot prompt/syscall/cedi/frame/lettura FAT32/stress, metodo+ambiente dichiarati in docs/PERFORMANCE.md; nessuna ottimizzazione senza misura in M12 |
| Release candidate locale | fatto | archivi riproducibili x2 byte-identici + checksum, installazione pulita da archivio con esempio systems, bundle git verificato (dettagli docs/RILASCIO.md) |
| Hardware reale/CI QEMU/client gdb | NOT TESTED | dichiarati: QEMU 8.2.2 locale TCG, ci.yml escluso permesso workflows, gdb assente |

## Audit finale Systems 2.0 (13 criteri, M0-M12)

Versione proposta per la release candidate systems:
**Dante 1.3.0-rc.1 (Systems)**, dichiarata e non rilasciata:
nessun tag, nessuna GitHub release, nessun merge senza
approvazione esplicita di Tushi. `package.json` resta 1.2.0.

| # | Criterio | Stato | Prova |
|---|---|---|---|
| M0 | Audit stato/finding/piano riprodotti sul codice | PASS | questo documento, finding CI/F/K con prova |
| M1 | Test systems in suite principale, SKIP disaggregati, gate QEMU | PASS locale / NOT TESTED CI | suite completa locale sistemi inclusi 0 SKIP; ci.yml locale pronto ma non pushato (permesso workflows) |
| M2 | Hardening compilatore+kernel base (P0/P1, panic, heap) | PASS | regressioni permanenti test/sistemi.js, QEMU PANIC/HEAP |
| M3 | Backend ELF W^X deterministico | PASS | segmenti RX/RW readelf, doppia build byte-identica |
| M4 | Boot robusto CPUID/GDT/CR/panic registri | PASS | QEMU BOOT-NO-LM, panic CR2/RIP/RSP/RFLAGS/GPR |
| M5 | Memoria virtuale Dante W^X/guard/demand | PASS | QEMU MEMORIA-OK, sonde ostili, esaurimento frame |
| M6 | Driver modulari PCI/ATA PIO/PIT | PASS | QEMU PCI ID reali, DISCO-OK scrittura verificata host, assente/ATAPI dichiarati; APIC/virtio rimandati motivati |
| M7 | Scheduler preemptive + mutex FIFO | PASS | QEMU busy preemptato, mutex 400 esatto, race < totale, stress M12 8 task |
| M8 | Ring3/syscall/isolamento AS per processo | PASS | QEMU buono/ostile/stack/busy, sonde puntatori, leak frame 0, flood M12 |
| M9 | VFS + FAT32 persistente | PASS | QEMU boot1/boot2 persistenza, verifica host immagine, sonde BPB/loop/pieno, fuzz BPB M12 |
| M10 | Dante OS modulare, shell completa, programmi VFS | PASS | transcript shell QEMU, esegui UNO/DUE concorrenti, riavvia/spegni reali |
| M11 | Tooling/debug panic/log/simboli/dump/GDB stub | PASS / NOT TESTED client gdb | QEMU diagnostica/panic handler, .simboli == nm, RSP grezzo; gdb/DWARF assenti dichiarati |
| M12 | Stabilizzazione fuzz/stress/benchmark/RC locale | PASS / NOT TESTED hardware+CI | tabella Esiti M12 sopra, benchmark docs/PERFORMANCE.md, RC riproducibile locale |

Limiti residui dichiarati (dettaglio docs/LIMITI.md): subset
systems sperimentale, identity-map 1 GiB, niente APIC/virtio/
DMA/SMP/priorita/fork-exec da utente/LFN/journaling/ACPI,
ownership solo design, boot Multiboot1 QEMU non hardware reale,
letterali oltre 2^53-1 rifiutati, CI QEMU e hardware reale
NOT TESTED.

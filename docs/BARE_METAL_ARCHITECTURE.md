# Architettura bare-metal

Pipeline: frontend Dante (lexer/parser/controllo tipi condivisi) ->
IR systems tipizzata e verificata (`src/sistemi.js`) -> C freestanding
(solo `stdint.h`/`stddef.h`, niente libc, niente refcount) -> oggetto
x86-64 -> ELF64 con linker script generato (base 0x100000, sezioni
`.multiboot/.text/.rodata/.data/.bss/.heap`, simboli confini
testo/dati/BSS/heap/stack) -> immagine di boot Multiboot1 per QEMU.
Segmenti W^X (M3): PT_LOAD testo+rodata RX e dati+bss+heap RW a
pagina separata, mai RWE (warning ld = errore, `--fatal-warnings`);
wrapper ELF32 RX + payload R. Alias `--target x86_64-freestanding`,
`--mappa` per la mappa simboli del linker, build deterministica
byte-identica a parita di uscita (test permanente).

Stub assembly (unico assembly, giustificato): header Multiboot1 con
flag bit1 (richiesta mappa memoria), guardia CPUID (CPUID presente,
long mode, PAE, MSR; senza: `BOOT-NO-LM` seriale e halt, provato
QEMU `-cpu qemu32`), NX registrato da CPUID per EFER.NXE, stack con
guard page riservata sotto, azzeramento BSS/heap, page table
identity-map 1 GiB (pagine 2 MiB, fase transitoria RWX dichiarata
finche la memoria virtuale Dante non cambia CR3), CR0 PG+WP,
PAE + EFER.LME (+NXE se supportato) + paging, GDT 64-bit esplicita
(nullo/codice RX ring0/dati RW/TSS, descrittori documentati nel
generato), far jump, segmenti, chiamata a
`dante_avvio`, poi `isa-debug-exit` (solo test) o halt; più stub IDT
256 vettori e context switch cooperativo/preemptive (frame unificato). Nessuna logica kernel in
assembly oltre entry/stub/switch: handler e scheduler sono Dante.

Verifica binario: ELF64 EXEC x86-64, nessun PT_INTERP/PT_DYNAMIC,
nessun simbolo indefinito, entry e sezioni attesi (`readelf`/`nm` nei
test). QEMU: seriale COM1 catturata e confrontata, timeout, uscita
pulita via isa-debug-exit nei test.

Interrupt/timer/tastiera (M11), allocatore fisico da mappa Multiboot
(M11c), scheduler preemptive (M12/M7) e Dante OS con shell seriale
(M14) sono implementati e provati in QEMU: vedi
`docs/SYSTEMS_PROGRAMMING.md`. Audit e piano Systems 2.0:
`docs/SYSTEMS_AUDIT.md`.

Heap azzerato al boot, panic seriale default con CR2 e registri
(RIP/RSP/RFLAGS/RAX-RDI/RBP dal frame stub, M4), IST1/TSS per
double fault, IRQ spurio PIC gestito (Systems 2.0 M2-M4,
`docs/SYSTEMS_AUDIT.md`). Memoria virtuale in Dante (M5, modulo
`esempi/sistemi/dante-os/memoria.dante`): page table proprie
PML4/PDPT/PD/PT, identity 1 GiB RW+NX con split 4 KiB, testo RX,
dati RW+NX, pagina nulla e guard stack/boot/task scollegate,
mappa/scollega/permessi con W^X imposto dall'API, TLB invalida con
`invlpg`, recupero demand da handler; Dante OS la attiva allo boot
con allocatore frame componibile.

Limiti dichiarati: identity-map 1 GiB (oltre serve mappa esplicita),
heap/stack fissi da linker script, boot Multiboot1 via wrapper
ELF32 solo per QEMU, niente APIC/malloc generale (ring3/syscall M8: docs/UTENTE.md;
VFS/FAT32 M9: docs/VFS.md),
single-core preemptive round-robin, hardware reale NOT TESTED. Programmi che
non chiamano `memoria_inizializza()` restano sulla identity-map di
boot RWX: dichiarato, i segmenti ELF sono W^X comunque.

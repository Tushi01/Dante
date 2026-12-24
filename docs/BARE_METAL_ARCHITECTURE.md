# Architettura bare-metal

Pipeline: frontend Dante (lexer/parser/controllo tipi condivisi) ->
IR systems tipizzata e verificata (`src/sistemi.js`) -> C freestanding
(solo `stdint.h`/`stddef.h`, niente libc, niente refcount) -> oggetto
x86-64 -> ELF64 con linker script generato (base 0x100000, sezioni
`.multiboot/.text/.rodata/.data/.bss`, simboli BSS/heap/stack) ->
immagine di boot Multiboot1 per QEMU.

Stub assembly (unico assembly, giustificato): header Multiboot1,
stack, azzeramento BSS, page table identity-map 1 GiB (pagine 2 MiB),
PAE + EFER.LME + paging, GDT 64-bit, far jump, segmenti, chiamata a
`dante_avvio`, poi `isa-debug-exit` (solo test) o halt; più stub IDT
256 vettori e context switch cooperativo. Nessuna logica kernel in
assembly oltre entry/stub/switch: handler e scheduler sono Dante.

Verifica binario: ELF64 EXEC x86-64, nessun PT_INTERP/PT_DYNAMIC,
nessun simbolo indefinito, entry e sezioni attesi (`readelf`/`nm` nei
test). QEMU: seriale COM1 catturata e confrontata, timeout, uscita
pulita via isa-debug-exit nei test.

Interrupt/timer/tastiera (M11), allocatore fisico da mappa Multiboot
(M11c), scheduler cooperativo (M12) e Dante OS con shell seriale
(M14) sono implementati e provati in QEMU: vedi
`docs/SYSTEMS_PROGRAMMING.md`. Audit e piano Systems 2.0:
`docs/SYSTEMS_AUDIT.md`.

Heap azzerato al boot, panic seriale default, IST1/TSS per double
fault, IRQ spurio PIC gestito (Systems 2.0 M2, `docs/SYSTEMS_AUDIT.md`).

Limiti dichiarati: identity-map 1 GiB, un solo PT_LOAD RWX, heap/stack
fissi da linker script, boot Multiboot1 via wrapper ELF32 solo per
QEMU, niente preemption/ring 3/memoria virtuale/APIC, CR2/registri
non esposti, hardware reale NOT TESTED.

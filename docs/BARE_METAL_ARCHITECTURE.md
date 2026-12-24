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
`dante_avvio`, poi `isa-debug-exit` (solo test) o halt. Nessuna logica
kernel in assembly oltre l'entry.

Verifica binario: ELF64 EXEC x86-64, nessun PT_INTERP/PT_DYNAMIC,
nessun simbolo indefinito, entry e sezioni attesi (`readelf`/`nm` nei
test). QEMU: seriale COM1 catturata e confrontata, timeout, uscita
pulita via isa-debug-exit nei test.

Limiti dichiarati: identity-map 1 GiB, un solo PT_LOAD RWX, heap/stack
fissi da linker script, niente memory map Multiboot letta ancora,
niente interrupt/timer/tastiera finché M11 non li prova.

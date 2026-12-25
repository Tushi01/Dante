# Target

Target espliciti implementati: `x86_64-none` (alias
`x86_64-freestanding`: kernel x86-64, SysV, little-endian,
puntatore 8 byte, ELF64 W^X, entry `avvio`, boot Multiboot1 QEMU,
seriale COM1) e `x86_64-utente` (programma ring3 binario piatto,
solo ABI syscall sicura, intrinseci hardware rifiutati a compile
time, docs/UTENTE.md). Selezione CLI:
`dante costruisci file.dante --target x86_64-none`.
Target sconosciuto = errore d'uso, mai fallback silenzioso.

Pianificati e NON supportati finché non esistono test reali:
`x86_64-linux` come target esplicito (oggi è il profilo hosted
implicito), `aarch64-none`, `riscv64-none`. LLVM: valutazione futura
dopo IR/semantica stabili, non introdotto.

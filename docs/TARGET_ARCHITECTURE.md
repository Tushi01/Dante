# Target

Target esplicito unico implementato: `x86_64-none` (x86-64, SysV,
little-endian, puntatore 8 byte, ELF64, entry `avvio`, seriale COM1).
Selezione CLI: `dante costruisci file.dante --target x86_64-none`.
Target sconosciuto = errore d'uso, mai fallback silenzioso.

Pianificati e NON supportati finché non esistono test reali:
`x86_64-linux` come target esplicito (oggi è il profilo hosted
implicito), `aarch64-none`, `riscv64-none`. LLVM: valutazione futura
dopo IR/semantica stabili, non introdotto.

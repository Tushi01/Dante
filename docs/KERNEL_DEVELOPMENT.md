# Sviluppo kernel con Dante

Primo risultato (M9): programma Dante freestanding x86-64 avviato in
QEMU che scrive su seriale COM1. Esempio: `esempi/sistemi/seriale.dante`.

```text
dante costruisci esempi/sistemi/seriale.dante --target x86_64-none --uscita /tmp/kernel.elf
qemu-system-x86_64 -kernel /tmp/kernel.boot.elf -serial stdio -display none \
  -device isa-debug-exit,iobase=0x501,iosize=4
```

Fatto: M10 kernel minimo seriale; M11a IDT/eccezioni; M11b timer
PIT + tastiera PS/2 con rimappatura PIC; M11c allocatore fisico
da mappa Multiboot; M12/M7 scheduler preemptive con task su stack
separati, cedi/dormi su tick; M13 Dante OS modulare
(`esempi/sistemi/dante-os/`: driver seriale/tastiera e ramfs come
moduli Dante importati); M14 Dante OS composto: shell su seriale
COM1 (RX a IRQ4 con ring buffer) che compone scheduler, timer,
tastiera e ramfs, transcript QEMU esatta in `test/sistemi.js`.
Systems 2.0: audit M0 in `docs/SYSTEMS_AUDIT.md`, poi M1 (CI/test con
QEMU), M2 (hardening compilatore/kernel base), M3 backend ELF W^X,
M4 boot/panic registri, M5 memoria virtuale Dante, M6 driver
modulari PCI + disco ATA PIO (`docs/DRIVER.md`, APIC/virtio rimandati
dichiarati), M7 scheduler preemptive+mutex, M8 ring3/syscall/
isolamento (`docs/UTENTE.md`), M9 VFS+FAT32 persistente
(`docs/VFS.md`), M10 Dante OS shell completa+programmi
(`docs/DANTE_OS.md`), M11 tooling/debug (`docs/DEBUG.md`), M12
stabilizzazione fuzz/stress/benchmark/RC locale (audit finale 13
criteri in `docs/SYSTEMS_AUDIT.md`, versione proposta Dante
1.3.0-rc.1 Systems senza tag/release). Test:
`node test/sistemi.js` (vedi `docs/QEMU_TESTING.md`),
benchmark `node test/benchmark-sistemi.js`.
Bootloader dedicato (Limine o proprio) solo dopo la base stabile:
oggi boot Multiboot1 via QEMU, dichiarato.

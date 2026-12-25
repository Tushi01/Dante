# Modello unsafe: blocco `pericoloso`

`pericoloso { ... }` è l'unico contesto dove sono ammessi:
dereferenziazione/scrittura via puntatore, creazione di puntatore da
intero, conversione puntatore→usize/isize, intrinseci hardware.
Fuori dal blocco il controllo tipi rifiuta queste operazioni con
diagnostica posizionata; il verificatore IR systems li rifiuta anche
in IR costruita a mano.

Il blocco è esplicito e delimitato; annidarlo è ammesso e ridondante.
Non disabilita il controllo tipi: tipi fissi, firme e conversioni
restano verificati. Non garantisce che un indirizzo sia valido,
allineato o non aliasato: quella è responsabilità del programmatore,
dichiarata qui e in LIMITI.md.

Intrinseci verificati (corrispondono a istruzioni reali, non testo
concatenato): `inb/outb/inw/outw/inl/outl` per porte u8/u16/u32,
load/store volatile, `lidt` (con maschera PIC), `sti/cli`,
rimappatura/maschera PIC, info/magic Multiboot, inizio/fine heap,
context switch cooperativo/preemptive, frame interrotto e
`campo_frame`, indirizzo funzione, flag interrupt, in-handler,
trampolino fine task, registri CR0/CR2/CR3/CR4, `scrivi_cr3`,
`invalida_tlb`, `abilita_nx`, CPUID, confini ELF, guardia stack,
`chiama_indirizzo`, `imposta_rsp0/leggi_rsp0` (elenco completo in
`docs/SYSTEMS_PROGRAMMING.md`). Fuori da `pericoloso` solo l'ABI
utente ring3 sicura (`syscall_utente`, `memoria_utente`,
`scrivi_byte_utente`, `leggi_byte_utente`, docs/UTENTE.md).
Barriere, atomiche e assembly inline sono pianificati, non
implementati. IR a mano ostile: il verificatore rifiuta con
ErroreDante, mai crash JS (fuzz M12 in test/sistemi.js).

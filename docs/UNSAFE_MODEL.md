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
concatenato): `inb/outb/inl/outl` per porte u8/u32, load/store
volatile, `lidt` (con maschera PIC), `sti/cli`, rimappatura/maschera
PIC, info/magic Multiboot, inizio/fine heap, context switch
cooperativo, indirizzo funzione, flag interrupt, in-handler,
trampolino fine task (elenco completo in
`docs/SYSTEMS_PROGRAMMING.md`). Barriere, atomiche, registri CPU
(CR2 incluso) e assembly inline sono pianificati, non implementati.

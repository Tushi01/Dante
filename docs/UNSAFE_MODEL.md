# Modello unsafe: blocco `pericoloso`

`pericoloso { ... }` è l'unico contesto dove sono ammessi:
dereferenziazione/scrittura via puntatore, creazione di puntatore da
intero, intrinseci porta/volatile. Fuori dal blocco il controllo tipi
rifiuta queste operazioni con diagnostica posizionata.

Il blocco è esplicito e delimitato; annidarlo è ammesso e ridondante.
Non disabilita il controllo tipi: tipi fissi, firme e conversioni
restano verificati. Non garantisce che un indirizzo sia valido,
allineato o non aliasato: quella è responsabilità del programmatore,
dichiarata qui e in LIMITI.md.

Intrinseci verificati (corrispondono a istruzioni reali, non testo
concatenato): `inb/outb/inl/outl` per porte u8/u32, load/store
volatile, `lidt` (con maschera PIC), `sti/cli`. Barriere, atomiche,
registri CPU e assembly inline sono pianificati (M4), non
implementati in questa fetta.

# Modello di memoria

Profilo standard: reference counting, cicli non raccolti (LIMITI.md).
Profilo systems/freestanding: nessuna allocazione implicita, nessun
refcount, nessuna libc. Valori bassi e puntatori sono copie bit a bit;
le strutture del profilo standard non sono ancora ammesse nel subset
freestanding (diagnostica esplicita). Memoria esplicita in Dante
(modulo `dante-os/memoria.dante`): allocatore frame bitmap da mappa
Multiboot, page table proprie W^X con guard page e NX, address
space separato per processo ring3 (kernel supervisor, utente
RX/RW+NX); niente malloc generale, partizioni heap fisse dichiarate
per modulo (docs/DANTE_OS.md).

Ownership/borrowing: proposta, non implementata. Direzione
conservativa: puntatori raw solo in `pericoloso`; riferimenti sicuri
con durata lessicale da progettare con alternative documentate prima
di qualunque sintassi definitiva. Nessuna promessa di memory safety
nel codice `pericoloso`: il compilatore verifica tipi e confini del
blocco, non la validità degli indirizzi.

Layout: dimensione/allineamento fissi per target (x86-64: puntatore e
usize/isize 8 byte). Strutture packed/trasparenti e array fissi sono
pianificati, non implementati in questa fetta.

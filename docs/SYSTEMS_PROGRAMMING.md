# Dante Systems — programmazione di sistema (sperimentale)

Stato: branch `feat/systems-bare-metal`, profilo separato dal profilo
standard. Niente in questo documento è supportato senza test: vedi
`test/sistemi.js` e `docs/LIMITI.md`.

## Obiettivo e confini

Dante Systems aggiunge al linguaggio: tipi interi a dimensione fissa,
puntatori raw, blocco `pericoloso` esplicito, intrinseci hardware
verificati e un profilo freestanding `x86_64-none` senza libc e senza
runtime standard. Il profilo standard (interprete, backend C hosted,
refcount) non cambia semantica.

Fuori ambito finché non provato: AArch64, RISC-V, LLVM, driver reali,
hardware fisico. QEMU è la piattaforma di verifica corrente.

## Sintassi sperimentale (dichiarata, può cambiare prima di una release)

```dante
funzione avvio() {
    porta: u16 = u16(0x3F8)
    pericoloso {
        scrivi_porta_u8(porta, u8(65))
    }
}
```

- Tipi: `u8 u16 u32 u64 i8 i16 i32 i64 usize isize` più `booleano`
  esistente. `u128/i128/f32/f64/char` sono pianificati, non implementati.
- Conversioni esplicite: `u8(x)`, `u64(x)` ecc. Nessuna conversione
  implicita tra tipi fissi diversi o da `numero`, letterali inclusi:
  `x: u8 = u8(65)`, mai `x: u8 = 65`. Letterali oltre 2^53-1
  rifiutati (limite dichiarato). Shift: conteggio mascherato modulo
  larghezza, `>>` con segno aritmetico.
- `puntatore[T]`: puntatore raw. Creazione da intero solo in
  `pericoloso` con `puntatore[T](indirizzo)`; dereferenziazione `*p`
  e scrittura `*p = v` solo in `pericoloso`.
- `dimensione_di(T)` e `allineamento_di(T)` restituiscono `usize` e
  sono costanti di compilazione per il target: tipi fissi, `booleano`,
  `puntatore[T]`, strutture di campi fissi (layout SysV, padding
  incluso), uguali in interprete e freestanding.
- Globali systems: inizializzatori costanti completi (espressioni con
  wrap, `i8(-5)`, `dimensione_di(...)`, puntatore costante
  `puntatore[u8](usize(4096))`, riferimento a globale precedente).
- Intrinseci (solo in `pericoloso`): `leggi_porta_u8(u16) -> u8`,
  `scrivi_porta_u8(u16, u8)`, `leggi_porta_u16(u16) -> u16`,
  `scrivi_porta_u16(u16, u16)` (M6, data port ATA), `leggi_porta_u32(u16) -> u32`,
  `scrivi_porta_u32(u16, u32)`, `leggi_volatile(puntatore[T]) -> T`,
  `scrivi_volatile(puntatore[T], T)`, `carica_idt()`,
  `abilita_interrupt()`, `disabilita_interrupt()`, `rimappa_pic()`,
  `smaschera_irq(u8)`, `maschera_irq(u8)`, `info_multiboot() ->
  puntatore[u8]`, `magic_multiboot() -> u32`, `inizio_heap() ->
  usize`, `fine_heap() -> usize`, `cambia_contesto(puntatore[usize], usize)`,
  `indirizzo_funzione(nome) -> usize` (nome nudo di funzione
  `() -> niente`), `leggi_flag_interrupt() -> booleano`,
  `in_handler() -> booleano`, `trampolino_fine() -> usize`,
  `leggi_cr0/cr2/cr3/cr4() -> u64`, `scrivi_cr3(u64)`,
  `invalida_tlb(usize)`, `abilita_nx() -> booleano` (falso dichiarato
  se CPUID non offre NX), `cpuid_eax/edx/ecx(u32) -> u32`,
  `inizio_testo/fine_testo/inizio_dati/fine_dati/guardia_stack() ->
  usize` (confini ELF W^X e guard page stack boot),
  `chiama_indirizzo(usize)`. Conversione `usize(puntatore)`
  solo in `pericoloso`.
- Operatori bit a bit su interi fissi: `& | ^ << >>` e `~` unario.
  Letterali esadecimali `0x...` e carattere `'A'` (tipo `u8`).

## Entry freestanding

`funzione avvio()` senza parametri e senza ritorno è l'entry del
profilo freestanding. Nel profilo standard `avvio` è una funzione
ordinaria. Costruisci con:

```text
dante costruisci kernel.dante --target x86_64-none --uscita kernel.elf
```

Alias dichiarato `--target x86_64-freestanding`; `--mappa` scrive
`<uscita>.map` (mappa simboli linker, ancillare protetto come gli
altri); `--debug`/`--mappa` fuori contesto sono errori d'uso.
Segmenti ELF W^X: testo+rodata RX, dati+bss+heap RW a pagina
separata, wrapper RX+R, mai RWE; simboli sempre presenti; due build
dello stesso sorgente con la stessa uscita sono byte-identiche
(provato).

L'uscita è un ELF64 freestanding più un'immagine di boot Multiboot1
per QEMU (`kernel.boot.elf`): QEMU `-kernel` accetta solo ELF32
Multiboot1, quindi un wrapper minimo copia il payload x86-64 a
0x100000 e salta allo stub che entra in long mode. Il kernel Dante è
il payload ELF64; il wrapper non contiene logica del kernel.

## Eccezioni e interrupt (M11a)

`carica_idt()` installa una IDT a 256 vettori (interrupt gate ring 0,
selettore codice del boot) e maschera tutti gli IRQ del PIC: senza
rimappatura IRQ0-7 cadrebbero sui vettori eccezione 8-15. Stub
assembly minimi (salvataggio registri, `iretq`) chiamano handler
scritti in Dante, per convenzione di nome e firma fissa verificata:

```dante
funzione gestore_eccezione(vettore: u64, codice: u64) { ... }
funzione gestore_interrupt(vettore: u64) { ... }
```

Vettori 0-31 vanno a `gestore_eccezione` (codice errore CPU, 0 se il
vettore non ne ha); senza handler dichiarato il default è **panic
seriale** `PANIC-<vettore>-<codice>` su COM1 e halt (K01, provato in
QEMU: page fault senza handler = `PANIC-14-0`), mai `cli; hlt` muto.
Double fault (vettore 8) gira su stack IST1 dedicato via TSS
(selettore 0x18, `ltr` in `carica_idt`). IRQ spurio PIC 7/15
riconosciuto via ISR. Canarino stack rotto = `PANIC-CANARINO` e
halt, `cedi()` in handler = `PANIC-HANDLER`, `dormi()` in handler
ritorna subito (EOI mai congelato). Se l'handler ritorna,
`iretq` riesegue l'istruzione che ha faultato: per un page fault non
risolto è un loop di eccezioni, responsabilità del kernel. Vettori
32-255 vanno a `gestore_interrupt` se dichiarato; per IRQ PIC
rimappati (32-47) il dispatcher manda EOI automatico dopo l'handler.
Ordine dichiarato: `carica_idt()` poi `abilita_interrupt()`
(quest'ultimo carica l'IDT se manca, mai `sti` a vuoto). Le globali
systems sono `volatile` e riassegnabili in funzione: sono lo stato
condiviso con gli handler (tick, contatori). Divisione per zero nel
subset systems è un trap software (`PANIC-DIV0`), non raggiunge
`gestore_eccezione` vettore 0: dichiarato. Esempio provato in
QEMU: `esempi/sistemi/eccezioni.dante` (page fault deliberato,
seriale `ECCEZIONE-14-0-2147483648`, CR2 letto con `leggi_cr2()` in
handler). Senza handler il panic stampa anche CR2/RIP/RSP/RFLAGS e
registri generali dal frame stub (M4). CPU senza long mode:
`BOOT-NO-LM` seriale e halt dalla guardia CPUID di boot.

## Timer e tastiera (M11b)

`rimappa_pic()` rimappa il PIC 8259: IRQ0-15 su vettori 32-47, tutti
mascherati; `smaschera_irq(n)`/`maschera_irq(n)` gestiscono la
maschera (cascade slave inclusa). Ordine: `carica_idt()`,
`rimappa_pic()`, configura il device, `smaschera_irq(n)`,
`abilita_interrupt()`. EOI automatico del dispatcher dopo
`gestore_interrupt`. Esempi provati in QEMU: `timer.dante` (PIT
~100 Hz, 5 tick contati su globale volatile, `TIMER-5`),
`tastiera.dante` (PS/2 IRQ1, scancode da porta 0x60, `TASTO-30`
per il tasto A via monitor QEMU `sendkey`). APIC, scancode set
completo e layout tastiera: non implementati, dichiarati. Gli
handler devono essere corti: EOI parte dopo il ritorno, un handler
più lento del periodo affama il main (semantica 8259 dichiarata).
`smaschera_irq` prima di `rimappa_pic()` rimappa da solo; irq >= 16
è un trap. `maschera_irq(2)` chiude la cascade slave.

## Allocatore fisico (M11c)

Lo stub di boot conserva magic e puntatore info Multiboot1
(`magic_multiboot()`, `info_multiboot()`); il linker riserva 1 MiB
di heap dopo `.bss` (`inizio_heap()`/`fine_heap()`).
`esempi/sistemi/allocatore.dante` è un frame allocator in Dante:
bitmap 1 bit/frame (max 1 GiB identity-map) a `inizio_heap()+256 KiB`
(componibile con scheduler/ramfs, K02), RAM utilizzabile dalla mappa
Multiboot, frame sotto `fine_heap()` riservati. Heap azzerato al
boot (provato `HEAP-0` in QEMU); `inizializzato` solo dopo
validazione magic/info/mappa; allocazioni mai da handler. Provato in QEMU `-m 64`: allocazioni distinte allineate,
riuso dopo free, esaurimento completo, `ALLOC-OK`. Allocatore
heap generale (malloc): non implementato; memoria virtuale sotto.

## Scheduler cooperativo (M12)

`cambia_contesto(salva_rsp, nuovo_rsp)` è l'unico context switch:
assembly giustificato (in C non si cambia `rsp`), salva
rflags + registri callee-saved sul vecchio stack e ripristina dal
nuovo. Frame iniziale di un task, verso l'alto: r15 r14 r13 r12
rbx rbp rflags ingresso ritorno. `indirizzo_funzione(task_a)`
dà l'ingresso senza puntatori a funzione nel linguaggio.

`esempi/sistemi/scheduler.dante` è uno scheduler **cooperativo
dichiarato, non preemptive**: task kernel con stack separati su
heap (16 KiB, canarino a base stack: controllo diagnostico
best-effort; in Dante OS gli stack task hanno anche guard page
scollegata dalla memoria virtuale M5, overflow = #PF/panic con
CR2; l'esempio scheduler standalone resta su identity-map di boot
senza guard, dichiarato), `cedi()` volontario
round-robin che preserva l'IF del chiamante, `dormi(tick)`
svegliato dal tick PIT (solo da task). L'handler IRQ conta solo
i tick; `cedi()` dentro un handler è un trap dichiarato
(`in_handler()`), perché l'EOI PIC parte dopo il ritorno
dell'handler e switchare lì congelerebbe il tick. Un task che
non cede affama gli altri (semantica cooperativa dichiarata).
Il ritorno di un task passa da `trampolino_fine()` (riallinea
rsp per l'ABI, chiama `task_fine`). Provato in QEMU con output
seriale esatto `A1 B1 A2 B2 B3 A3 SCHED-OK`: A dorme 20 tick dopo
A2, quindi B3 esce prima di A3; i locali sopravvivono a
cedi/sleep. Processi utente, ring 3, preemption da timer e
priorità: non implementati.

## Driver e ramfs modulari (M13)

I moduli Dante (`importa "file.dante"`, dichiarazioni `pubblica`)
funzionano anche nel profilo freestanding: il caricamento appiattisce
le dichiarazioni, i nomi privati di modulo (`ramfs.voce`) sono
codificati in C in modo iniettivo. Una globale di modulo di tipo
fisso/puntatore è stato kernel riassegnabile, come nel file singolo.

`esempi/sistemi/dante-os/` è il seme di Dante OS: `seriale.dante`
(driver COM1), `tastiera.dante` (driver PS/2 con stato privato,
`tastiera_gestisci()` chiamata da `gestore_interrupt` su vettore
33, prefisso 0xE0 tracciato, lettura atomica), `ramfs.dante`
(filesystem in RAM: directory fissa 16 file, nome u64 con helper
per 4 caratteri, 4096 byte per file azzerati alla creazione,
crea/scrivi/leggi/dimensione/cancella/conta con errori come
valori; prima di `ramfs_inizializza()` tutto è rifiutato e
inizializzare due volte non formatta), `principale.dante`
(kernel che li importa e cabla IRQ1). Layout heap a partizioni
fisse dichiarato con assert: tabella 0..64 KiB, stack task+guard
64..104 KiB, ring RX/riga shell 104..128 KiB, ramfs a
`inizio_heap()+128 KiB`
(128..193 KiB), bitmap allocatore a `inizio_heap()+256 KiB`:
componibili senza collisioni (K02). Provato in QEMU come parte del kernel composto M14 (transcript
shell esatta, sendkey PS/2 incluso; il vecchio output `RAMFS-OK`
M13 non esiste più). Directory
annidate, persistenza, permessi e nomi lunghi: non implementati.
`gestore_*`/`task_fine` dichiarati in un modulo sono rifiutati con
diagnostica: vanno nel file principale.

## Dante OS composto e shell seriale (M14)

`principale.dante` compone tutto in un kernel unico: scheduler
cooperativo con task shell (slot 1) e task di fondo (slot 2, dorme
30 tick e cede mentre la shell risponde), timer PIT IRQ0, tastiera
PS/2 IRQ1, seriale COM1 con RX a interrupt IRQ4 e ring buffer da
256 byte (produttore unico handler, consumatore unico shell,
lettura atomica con IF preservato; ring pieno = byte scartato e
contato, mai overflow), ramfs. La shell legge comandi reali dalla
seriale: `aiuto`, `elenco`, `crea NOME`, `scrivi NOME TESTO`,
`leggi NOME`, `tick`, `task`, `esci` (nomi ramfs 1-4 caratteri
[a-z0-9]); errori come messaggi (argomenti extra e byte non validi inclusi),
riga massima 63 byte con scarto oltre il limite e backspace che
corregge anche l'eccesso, `task` mostra anche i byte RX persi. Layout
heap a partizioni fisse con assert: tabella 0..64 KiB, stack
task+guard 64..104 KiB, ring RX e riga shell a 104 KiB, ramfs a
128 KiB, bitmap allocatore a 256 KiB. Allo boot attiva la memoria
virtuale M5 (sotto) e scollega le guard page task: la shell gira
su page table Dante W^X (transcript invariata, provato). TX seriale con timeout limitato, drain RX
limitato per IRQ, mutazioni ramfs/allocatore mai da handler. Provato in QEMU con
input seriale via socket e sendkey PS/2: transcript esatta
(tick/battiti asseriti per formato/minimo, sono valori temporali),
input ostile e ramfs pieno inclusi, uscita pulita `DANTE-OS-OK`.
Niente comando cancella in shell, niente directory/persistenza,
scheduler cooperativo dichiarato: un task che non cede affama la
shell (input IRQ resta nel ring finché non trabocca, poi scartato
e contato).

Semantica globale systems: una globale di tipo fisso/puntatore/
booleano dichiarata prima della funzione e riassegnata in funzione
scrive la globale in interprete, IR hosted e freestanding
(divergenza storica dell'interprete chiusa in M14, revisione
avversaria inclusa); dichiarata dopo la funzione è uno slot locale
in tutti i motori, locale annotata omonima è ombra lecita,
parametro omonimo idem, `per`/cattura omonimi sono errore statico,
globale `numero` resta non riassegnabile in funzione. Dichiara lo
stato kernel prima delle funzioni che lo usano.

## Memoria virtuale (Systems 2.0 M5)

Modulo Dante componibile `esempi/sistemi/dante-os/memoria.dante`
(allocatore frame bitmap da mappa Multiboot + page table proprie),
importato da Dante OS e dall'esempio `esempi/sistemi/memoria.dante`.
API pubblica: `memoria_inizializza() -> booleano`,
`memoria_attiva()/memoria_nx() -> booleano`,
`alloca_frame() -> usize`, `libera_frame(usize)`,
`frame_liberi() -> u64`,
`mappa_pagina(va, pa, scrivibile, eseguibile) -> booleano`,
`scollega_pagina(va) -> booleano`, `scollega_guardia(va)` (solo
heap, guard task), `pagina_presente/scrivibile/eseguibile(va)`,
`indirizzo_fisico(va) -> usize`.

`memoria_inizializza` costruisce PML4/PDPT/PD/PT in frame allocati:
identity 0..1 GiB RW+NX con pagine grandi 2 MiB, split a 4 KiB
dove serve, testo RX, dati/heap RW+NX, pagina nulla e guard page
stack boot scollegate, verifica W^X/guard e solo allora `scrivi_cr3`:
fallimento = resta la identity-map di boot e restituisce `falso`.
W^X imposto dall'API: `mappa_pagina` rifiuta scrivibile+eseguibile,
remap del testo kernel, alias scrivibile su testo o frame tabella
(registro tabelle, max 512), eseguibile sui dati kernel, indirizzi
non allineati/non canonici; `scollega_pagina` rifiuta testo/dati
kernel. Ogni mappa/scollega invalida la TLB (`invlpg`). Contratti:
frame tabella non liberabili (rifiutati), mappa da handler solo se
le tabelle intermedie esistono (allocatore mai da handler), niente
bit utente/ring3, VA canonici bassi, PA < 1 GiB, single-core.

Provato in QEMU (`MEMORIA-OK`, -m 64): mappa pagina nuova
scrivi/leggi via VA e fisico, violazioni RO (codice 3) e NX
(codice 17) catturate con recupero demand in handler Dante
(rimappa + iretq riesegue), unmap+TLB (lettura dopo scollega
faulta codice 0 nonostante accesso precedente), guard page stack
(scrittura da overflow faulta codice 2 e recupera), sonde ostili
alias/remap/scollega kernel rifiutate, esaurimento frame con
mappa fallita pulita. Dante OS gira con VM attiva e guard task
scollegate (transcript shell esatta). Limiti: niente demand
automatico generico (lo scrive l'handler del kernel), niente
swap/COW/processi, malloc generale assente.

## Driver PCI e disco (Systems 2.0 M6)

Architettura e interfaccia comune in `docs/DRIVER.md`
(`<nome>_inizializza -> u64` codice errore, idempotente, errori come
valori, sincronizzazione dichiarata per driver). Moduli nuovi:
`pit.dante` (PIT estratto da principale), `pci.dante` (enumerazione
meccanismo 1 0xCF8/0xCFC, scan bus/slot/funzioni multifunzione,
vendor/device/classe/BAR letti, coppia config atomica cli/IF),
`disco.dante` (ATA PIO LBA28 master primario, IDENTIFY, lettura/
scrittura settore con FLUSH, timeout limitati). Scelta ATA invece di
virtio-blk legacy e APIC rimandato (MMIO fuori identity map,
`mappa_pagina` rifiuta pa>=1 GiB e manca PCD/PWT, servono
`mappa_mmio`+MSR+ACPI MADT; PIC resta): motivazioni in
`docs/DRIVER.md`. Dante OS compone pit/pci/disco allo boot con IF=0
e VM attiva (disco assente lecito). Provato in QEMU
(`esempi/sistemi/disco.dante`): host 8086:1237 e IDE 8086:7010 reali
con BAR4, magic/pattern settore 0, scrittura settore 1 verificata
anche nel file immagine, disco assente e ATAPI errore dichiarato,
race config/IRQ a 1 kHz senza letture incrociate.

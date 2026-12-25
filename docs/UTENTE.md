# Dante Systems M8 — processi utente ring3 e syscall ABI

Stato: implementato e provato in QEMU (`test/sistemi.js`, prove
M8). Niente simulazioni: iretq reale a ring3, address space per
processo, fault utente catturato con kernel/shell sopravvissuti.

## Scelta meccanismo: int 0x80, non syscall/sysret

Valutati entrambi. `syscall`/`sysret` richiedono MSR STAR/LSTAR/
SFMASK, `swapgs`, e soprattutto non cambiano stack: serve un
trampolino assembly che salvi registri su stack utente non fidato
o su stack kernel per-CPU, con finestre di rientro delicate.
`int 0x80` con gate IDT DPL3 (vettore 128, interrupt gate) usa lo
stub e il frame unificato esistenti, il cambio stack a TSS.rsp0 e
l'azzeramento IF sono hardware, e lo switch di terminazione riusa
`cambia_stack_interrotto`. Costo: più lento di `syscall`, irrilevante
a questa scala. L'ordine GDT (dati utente 0x28 prima di codice
utente 0x30) resta compatibile con STAR se si migrerà.

## Layout address space utente

Ogni processo ha PML4/PDPT proprie. PDPT[0] punta alla PD kernel
condivisa (identity 0..1 GiB, supervisor: bit U=0 a ogni livello
kernel, da ring3 ogni accesso kernel è page fault). PDPT[1] è la
regione utente del processo, una PT sola (tetto dichiarato):

| VA | Contenuto | Permessi |
|---|---|---|
| `0x40000000` | codice (2 pagine) | RX utente |
| `0x40002000` | buffer syscall 256 B + dati/bss | RW+NX utente |
| `0x40003000` | guard stack | scollegata |
| `0x40004000..0x40006000` | stack utente | RW+NX utente |
| `0x40010000..0x40200000` | allocazioni `alloca` (bump) | RW+NX utente |

W^X sempre: nessuna pagina utente scrivibile ed eseguibile.
Lo scheduler applica a ogni switch CR3 del prossimo task e
TSS.rsp0 = cima del suo stack kernel (idle incluso): IRQ e
syscall da ring3 atterrano sullo stack kernel del processo.

## Programma utente

Compilato in Dante con `--target x86_64-utente`: entry `avvio()`
a `0x40000000`, binario piatto max 12288 byte (codice 2 pagine +
dati), caricato dal kernel dal modulo Multiboot1 (QEMU
`-initrd programma.elf.bin`), copiato in frame propri dopo aver
riservato i frame del modulo. Niente parsing ELF nel kernel:
formato piatto dichiarato. Se `avvio()` ritorna, lo stub entry
chiama `esci(0)`.

M10: lo stesso binario si esegue da filesystem con la shell
`esegui PERCORSO` (docs/DANTE_OS.md) se il file ha header DNTE
v1: 16 byte (`DNTE`, versione 1, riservati zero) + binario
piatto, totale 17..12304 byte, su ramfs o FAT32 via VFS. Tipo
cartella, dimensione o magic invalidi = `errore: esegui 2`
prima di allocare; assente = 1; slot utente 4+5 entrambi attivi
= 3. Due programmi concorrenti con AS separati sono provati in
QEMU (`programma-uno`/`programma-due` da FAT32, codici 11/22).

Intrinseci hardware (porte, CR, IDT, PIC, contesto, heap,
Multiboot) e handler kernel sono rifiutati a compile-time nel
target utente. Restano l'ABI sicura sotto e deref `pericoloso`
della propria memoria (ring3 lo confina: fault = terminazione).

Intrinseci ABI (leciti fuori da `pericoloso`, nomi riservati):

- `syscall_utente(numero, a1, a2, a3: u64) -> u64`
- `memoria_utente() -> usize` — buffer a `0x40002000`
- `scrivi_byte_utente(indice: u64, valore: u8) -> booleano`
  (indice < 256, altrimenti `falso`)
- `leggi_byte_utente(indice: u64) -> u64` (256 se fuori range)

## Syscall ABI v1 (stabile in M8, estesa in M9 con la 6)

Registri: `rax` numero, `rdi`/`rsi`/`rdx` argomenti, risultato
in `rax`. Errori: valori negativi in complemento a due
(`risultato + codice == 0` per il codice). Puntatori validati
pagina per pagina prima di ogni copia: range utente, overflow
`ptr+lunghezza`, presente+U, scrivibile se il kernel scrive.
Lunghezza max 4096 per chiamata.

| Numero | Nome | Argomenti | Risultato |
|---|---|---|---|
| 1 | scrivi | ptr, lunghezza | byte scritti su seriale |
| 2 | tick | — | tick scheduler corrente |
| 3 | esci | codice | mai ritorna, processo terminato |
| 4 | alloca | pagine (1..16) | VA base RW+NX |
| 5 | leggi_file | nome ramfs impacchettato, ptr, lunghezza | byte copiati |
| 6 | leggi_percorso (M9) | ptr percorso VFS null-terminato (max 63 byte), ptr, lunghezza | byte copiati |

| Errore | Significato |
|---|---|
| -1 | numero syscall invalido |
| -2 | puntatore invalido (range/overflow/permessi/guard) |
| -3 | lunghezza > 4096 |
| -4 | file ramfs non trovato |
| -5 | memoria: pagine 0 o >16, frame esauriti, tetto regione |
| -6 | rientro syscall o syscall da task kernel |
| -7 | percorso VFS invalido, non trovato o file occupato (M9, solo syscall 6) |

## Terminazione e fault

- `esci(codice)`: stato finito, switch al prossimo task, frame
  liberati dopo (mai mentre CR3 punta all'AS), codice conservato.
- Fault ring3 (accesso kernel, guard stack, #GP): seriale esatta
  `UTENTE-FAULT-<vettore>-<codice>-CR2-<cr2 decimale>`, processo
  terminato con codice `128+vettore`, kernel e shell sopravvivono.
- `uccidi` da shell Dante OS: terminazione da task kernel, AS
  liberato, codice 137. `utente` mostra assente/attivo/finito.
- Preemption PIT integrata: processo busy ring3 preemptato,
  shell risponde (transcript QEMU in `test/sistemi.js`).

## Limiti dichiarati

Un solo modulo utente per boot più loader VFS `esegui` (2 slot
utente shell 4+5), max 8 slot processo, una PT
utente (allocazioni sotto `0x40200000`, niente `libera` utente,
bump senza riuso), niente fork/exec/segnali/pipe, niente
SMEP/SMAP (il kernel non esegue pagine utente per costruzione,
ma il bit non è attivato), niente priorità, single-core,
hardware reale e CI QEMU NOT TESTED. Lettura ramfs da syscall
può interlacciarsi con scritture shell a confine di tick
(contenuto può strapparsi, dichiarato). La syscall 6 M9 passa
per il VFS con lock a interrupt disabilitati e un solo file
aperto: se la shell sta usando un file, errore -7 dichiarato
(docs/VFS.md).

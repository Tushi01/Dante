# Debug e diagnostica Dante Systems (M11)

Tooling reale, niente simulazioni: panic report su seriale,
mappa simboli generata in build, log kernel a livelli con ring
buffer, contatori interrupt, tracing scheduler, dump memoria
sicuro, statistiche allocazioni con leak check, stub GDB QEMU.
Logica in Dante (`esempi/sistemi/dante-os/diagnostica.dante` +
shell in `principale.dante`); assembly solo stub/switch/boot
gia giustificati.

## Panic report

Formato stabile su COM1, asserito in QEMU (`test/sistemi.js`,
comandi shell sonda `panico` e `panicoh`):

```
PANIC-<vettore>-<codice>
CR2=<hex16> RIP=<hex16> RSP=<hex16> RFLAGS=<hex16>
RAX=.. RBX=.. RCX=.. RDX=.. RSI=.. RDI=.. RBP=..
R8=.. R9=.. R10=.. R11=.. R12=.. R13=.. R14=.. R15=.. CS=.. SS=..
task <slot corrente> tick <tick scheduler>
simbolo <ancora>+<scostamento>   (oppure: simbolo ignoto)
traccia <indirizzo ritorno> ...  (oppure: traccia vuota)
```

Valori dal frame interrotto vero via intrinseco pericoloso
`campo_frame(indice) -> u64` (indici 0..21: r15..rax, vettore,
codice, rip, cs, rflags, rsp, ss; fuori handler o indice fuori
range = 0 dichiarato). A differenza di `frame_interrotto()`
(solo frame switchabile IRQ/syscall/fault ring3), `campo_frame`
legge anche il frame di un'eccezione kernel o di un handler
annidato. Il panic default senza `gestore_eccezione` stampa lo
stesso nucleo vettore/codice/CR2/RIP/RSP/RFLAGS/GPR/CS/SS
(senza task/tick/simbolo/traccia: niente scheduler garantito).

Stack trace best-effort dichiarato: catena frame pointer
(`-fno-omit-frame-pointer` nel target kernel; escluso nel
target utente, 2 pagine RX strette), massimo 8 passi, ogni RBP
validato (allineato, in dati/heap kernel, pagine presenti,
strettamente crescente) e ogni indirizzo di ritorno validato
dentro il testo kernel prima di stamparlo. Limiti onesti: a
-O2 funzioni foglia/inline possono mancare dalla catena, la
coda della catena puo includere un ritorno spurio validato solo
come "in testo", niente simboli inventati: gli indirizzi grezzi
si risolvono con la mappa `.simboli` host (sotto).

`panicoh` arma un fault al prossimo IRQ0: prova che il report
funziona anche con fault dentro un handler interrupt (task
interrotto e tick riportati, poi halt: mai ripresa silenziosa).

## Simboli

Ogni build freestanding/utente genera `<uscita>.simboli`:
righe `indirizzo nome` ordinate, dalla symtab ELF letta dal
compilatore (nessuna dipendenza da `nm` in build; symtab
assente = errore esplicito). Il test la verifica contro
`nm` (ogni simbolo definito, stesso indirizzo) e `readelf -S`
(symtab presente). Risoluzione host: cerca la riga con il piu
grande indirizzo <= RIP/traccia.

In kernel la shell `simboli` stampa intervalli testo/dati e le
ancore registrate al boot (indirizzi veri di
task_shell/task_fondo/task_busy/sistema_spegni/sistema_riavvia/
prompt via `indirizzo_funzione`). La risoluzione in panic e
all'ancora piu vicina sotto con scostamento esplicito:
best-effort dichiarato, non e la symtab completa (embeddarla
richiederebbe build a due passaggi; la mappa completa e il
file `.simboli`).

## Log kernel

Ring buffer 32 voci in partizione heap fissa
(`inizio_heap+202240`, prima della guard slot 4), voce =
livello/tick/codice/valore. Livelli: 0 info, 1 avviso,
2 errore, 3 debug (fuori range = clamp a errore, dichiarato).
Sovrascrittura della voce piu vecchia contata (`persi`), mai
perdita silenziosa. Codici: 1 boot, 3 esegui (valore = codice
esito), 4 uccidi (valore = frame posseduti), 5 monta (valore =
codice), 6 panic kernel (valore = vettore), 7 fault utente
(valore = vettore), 90 sonda overflow `logprova` (40 voci
debug: ring pieno, persi e rotazione asseriti in QEMU).
Shell `log`: totale/persi + voci dalla piu vecchia.

## Interrupt e scheduler

Contatori per vettore 0..255 degli ingressi handler Dante
(eccezioni, IRQ, syscall 128); shell `irq` stampa i vettori
nonzero 0..47 e 128. Limite dichiarato: IRQ spuri PIC filtrati
dal dispatcher prima dell'handler non sono contati.

Tracing scheduler: contatori switch/preemption esistenti +
switch per slot e ultimo evento (da/a/tick/tipo: 1 cooperativo,
2 preemption, 3 termina da frame). Shell `diag` li stampa con
statistiche frame/heap, frame utente per slot e stato log.

## Dump memoria e allocazioni

Shell `dump INDIRIZZO_ESADecimale LUNGHEZZA_DECIMALE`: max 256
byte, solo intervallo testo/dati/heap kernel con ogni pagina
presente nelle page table kernel; nulla, regione utente
(>= 0x40000000), guard page, overflow lunghezza e argomenti
malformati = `errore: dump`. La shell e la console
privilegiata: dentro il kernel mappato non c'e redazione
(dichiarato: niente segreti kernel separati da proteggere da
chi ha gia la console seriale; l'utente ring3 non ha accesso
alla shell ne a `dump`).

Statistiche allocatore (`memoria`/`diag`): frame totali a
init, liberi, allocazioni riuscite, liberazioni effettive
(solo transizioni usato->libero), in uso; heap byte. Leak
check: `uccidi` stampa `leak N` = frame posseduti dagli slot
utente meno frame effettivamente tornati liberi (0 atteso,
asserito con processo busy ring3). Rollback syscall con
tabella frame piena libera il frame via `libera_frame_syscall`
(specchio di `alloca_frame_syscall`, solo handler syscall
IF=0; `libera_frame` resta vietata in IRQ).

## GDB / QEMU

Stub QEMU provato host-side via protocollo RSP grezzo nel test
(`-s -S`, `qSupported`, stop reply, breakpoint software a
0x10000c inserito/rimosso: OK). Client `gdb` NON TESTED:
assente nell'ambiente di sviluppo (niente `gdb`/`gdb-multiarch`/
`lldb`), dichiarato, non simulato. Istruzioni esatte con gdb
installato:

```
node dante.js costruisci esempi/sistemi/dante-os/principale.dante \
  --target x86_64-none --uscita /tmp/principale.elf
qemu-system-x86_64 -kernel /tmp/principale.boot.elf \
  -serial stdio -display none -s -S &
gdb /tmp/principale.elf \
  -ex 'target remote :1234' \
  -ex 'break *0x10000c' \
  -ex 'continue'
```

Note oneste: l'ELF kernel e linkato a 0x100000 (entry payload
0x10000c dopo l'header Multiboot1), i simboli sono quelli C
generati (`df_*` per le funzioni Dante, mappa `.simboli` per
la risoluzione rapida); niente DWARF/righe Dante nel target
freestanding (`--debug` rifiutato dichiarato, simboli ELF
sempre presenti). Il wrapper Multiboot ELF32 copia il payload
a 0x100000: breakpoint prima della copia vanno sul wrapper,
non sul kernel.

## Limiti

Hardware reale e CI QEMU NOT TESTED (ci.yml escluso dal push,
permesso workflows). Niente DWARF, niente breakpoint hardware
provati, niente dump core, niente tracing per-istruzione.
Reviewer indipendente non spawnabile a questa profondita:
revisione avversaria con sonde concrete QEMU, dichiarata.

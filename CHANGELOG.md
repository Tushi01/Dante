# Changelog di Dante

Formato ispirato a Keep a Changelog; versioni SemVer con la policy in
`docs/COMPATIBILITA.md` (pre-1.0 le minori potevano rompere, da 1.0 le
API pubbliche di `docs/API.md` sono congelate dentro la major).
Le fasi sono quelle di `docs/ROADMAP_TECNICA.md`: alcune fasi sono
state rilasciate insieme (0.2–0.4 in v0.4, 0.5–0.6 in v0.6, 0.7–0.8
in v0.8).

## [Non rilasciato] - Dante Systems (branch feat/systems-bare-metal)
Systems 2.0 M12: stabilizzazione finale. Fuzz deterministico
seedato parser/tipi/IR (1500 mutazioni) e IR a mano ostile (3000:
bug verificatore trovati e corretti con regressioni, mai crash
JS/iniezione C), fuzz BPB FAT32 (16 QEMU) e flood shell seriale
seedato; stress QEMU 8 task busy/mutex/cedi-dormi contatori
esatti, allocatore frame 50x256, FAT32 512 KiB + 200 file, flood
syscall ring3 200k tick + 1000 scrivi (esempi/sistemi/stress.dante,
utente-flood.dante); benchmark riproducibile
test/benchmark-sistemi.js (build/ELF/boot/syscall/cedi/frame/
lettura FAT32, metodo+ambiente in docs/PERFORMANCE.md, nessuna
ottimizzazione senza misura); audit finale 13 criteri M0-M12 in
docs/SYSTEMS_AUDIT.md; versione proposta RC Dante 1.3.0-rc.1
(Systems) dichiarata senza tag/release/merge; RC locale archivi
riproducibili verificati. Hardware reale/CI QEMU/client gdb
NOT TESTED dichiarati.
Systems 2.0 M11: tooling/debug (docs/DEBUG.md): panic report
stabile vettore/codice/CR2/RIP/RSP/RFLAGS/GPR/CS/SS/task/tick/
simbolo ancora/traccia frame pointer validata (intrinseco
campo_frame nome riservato nuovo), mappa .simboli generata in
build da symtab ELF verificata contro nm/readelf, log kernel
livelli+ring 32 con persi contati, contatori interrupt per
vettore, tracing scheduler ultimo switch/per slot, shell
log/irq/dump sicuro/simboli/diag, statistiche frame e leak
check uccidi, stub GDB QEMU provato via RSP (client gdb NOT
TESTED dichiarato: assente nell ambiente); sonde QEMU dump
invalido/overflow log/panic in handler in test/sistemi.js
(sistemi 59/0/0).
Systems 2.0 M10: Dante OS modulare documentato (docs/DANTE_OS.md:
kernel/driver/memoria/scheduler/processo/filesystem/shell/
programmi), shell completa pulisci/info/memoria/processi/file/
esegui/riavvia/spegni su sottosistemi veri (CPUID/CR, allocatore,
scheduler, VFS), loader programmi utente DNTE da ramfs/FAT32 con
2 slot ring3 concorrenti (programma-uno/due, codici 11/22),
riavvio 8042 con persistenza FAT32 e spegnimento isa-debug-exit
QEMU (ACPI NOT TESTED dichiarato); transcript/sonde avversarie
QEMU in test/sistemi.js.
Systems 2.0 M9: VFS in Dante (montaggi ram/disco, errori come
valori, risoluzione percorsi condivisa shell/syscall), FAT32
persistente su ATA PIO (BPB validato stretto, catene con limite
anti-loop, directory radice+sottocartelle, nomi 8.3 senza LFN
dichiarato, timestamp fisso dichiarato, cache settore con
specchio seconda FAT), shell monta/cancella e percorsi
/ram e /disco, syscall 6 leggi_percorso (estensione ABI v1,
errore -7); prove QEMU boot1/boot2 stessa immagine con verifica
host indipendente, sonde BPB ostile/catena loop/cluster fuori
range/disco assente in test/sistemi.js (docs/VFS.md).
Systems 2.0 M8: processi utente ring3 con address space separato
per processo (kernel supervisor, codice RX, dati/stack RW+NX,
guard), GDT utente DPL3, TSS rsp0 e CR3 applicati dallo scheduler
a ogni switch, syscall int 0x80 con ABI documentata
(docs/UTENTE.md: scrivi/tick/esci/alloca/leggi_file, errori
negativi, validazione puntatori pagina per pagina), target
--target x86_64-utente (intrinseci hardware rifiutati), loader da
modulo Multiboot, fault ring3 con terminazione processo e shell
sopravvissuta, Dante OS slot processo + comandi utente/uccidi;
prove QEMU buono/ostile/stack/busy in test/sistemi.js.
Systems 2.0 M7: scheduler preemptive da PIT IRQ0 (frame IRQ/
cooperativo unificato 176 byte, intrinseci frame_interrotto/
cambia_stack_interrotto nomi riservati nuovi, EOI prima dello
switch, guard handler ridefinita), modulo scheduler Dante (stati
pronto/esecuzione/dormiente/bloccato/finito, quanto configurabile,
cedi/dormi compatibili), mutex con coda FIFO e trasferimento di
proprieta, Dante OS con task busy che non cede mai e shell che
risponde per preemption; prove QEMU busy/mutex 400 esatto/race
senza lock/dormi/sonde avversarie in test/sistemi.js.
Systems 2.0 M6: driver modulari Dante (interfaccia
inizializza->codice errore in docs/DRIVER.md), PIT estratto in
modulo, enumerazione PCI reale (config 0xCF8/0xCFC, BAR letti,
coppia config atomica rispetto a IRQ), block device ATA PIO LBA28
(IDENTIFY, lettura/scrittura settore+flush provate in QEMU su
immagine file, assente/ATAPI dichiarati), intrinseci porta u16
(nomi riservati nuovi, breaking minore dichiarato). virtio-blk e
APIC rimandati con motivazione tecnica (docs/DRIVER.md), PIC resta.
Systems 2.0 M3-M5: backend ELF W^X (segmenti RX/RW, alias
x86_64-freestanding, --mappa, build deterministica), boot con
guardia CPUID/long-mode (BOOT-NO-LM), flag Multiboot mappa, GDT
documentata, panic con CR2/registri, intrinseci tipizzati
CR/CPUID/NX/TLB/confini ELF (nomi riservati nuovi, breaking minore
dichiarato), memoria virtuale in Dante (page table proprie,
mappa/scollega/permessi W^X, demand RO/NX da handler, unmap+TLB,
guard page boot/task, allocatore componibile in Dante OS).
Systems 2.0 M0-M2 (audit `docs/SYSTEMS_AUDIT.md`): M1 sistemi in
suite principale + job CI QEMU gate 0 SKIP (workflow locale, push
dichiarato bloccato senza permesso workflows); M2 P0 protezione
ancillari CLI e verificatore IR coerenza tipi, P1 dimensione
struttura/puntatore, default/ombra, temporaneo __p, wrap
interprete, negazione unsigned, globali costanti, warning/errori
CLI, flag anti-aliasing; kernel base panic seriale, IST1/TSS,
heap azzerato, layout assert, bitmap componibile, guardie
handler, TX timeout/drain limitato, salta_lf, IRQ spurio.
Profilo freestanding sperimentale x86_64-none: tipi fissi, puntatori
raw, blocco `pericoloso`, intrinseci porta/volatile, IR systems
verificata, emitter C senza libc, boot Multiboot1 in QEMU con seriale
COM1 (test/sistemi.js). Breaking minore dichiarato: nomi dei tipi
fissi/intrinseci e `pericoloso` riservati. Nessun merge/rilascio
senza approvazione. M11: IDT/eccezioni, PIC/PIT/PS2, allocatore
fisico Multiboot. M12: scheduler cooperativo (cambia_contesto,
indirizzo_funzione riservati), task su stack separati, dormi su
tick, output QEMU esatto in test/sistemi.js. M13: moduli Dante nel
freestanding (nomi modulo codificati in C, globali systems di modulo
riassegnabili), Dante OS modulare con driver seriale/tastiera e
ramfs in RAM. M14: Dante OS composto con shell
seriale IRQ (aiuto/elenco/crea/scrivi/leggi/tick/task/esci),
scheduler+timer+tastiera+ramfs in un kernel, transcript QEMU
esatta; globale systems riassegnata uguale in interprete/IR/
freestanding (divergenza chiusa).

## [1.2.0] - 2026-12-24
libreria standard JSON/CSV/testo/tempo; Milestone D: costanti, alias
moduli, avvisi linter

Aggiunte **minor additive** secondo SemVer (nuova sintassi contestuale
e nuovi codici di avviso, nessun cambio di significato per i programmi
validi); la versione resta invariata in questo branch. Unica
correzione con eccezione dichiarata: la chiusura del leak dei tipi
privati (vedi sotto e `docs/COMPATIBILITA.md`).

### Aggiunto (Milestone D)
- **Costanti contestuali**: `costante nome = espressione`,
  `costante nome: tipo = ...`, `pubblica costante` nei moduli, locali
  in funzione e globali leggibili nelle funzioni. Legame fisso:
  riassegnazione, `+=` ecc., uso come variabile `per`/cattura `scegli`
  e ridichiarazione sono errori statici italiani posizionati; il
  contenuto resta modificabile (`aggiungi` su lista costante lecito).
  `costante` è parola contestuale: una variabile/funzione chiamata
  `costante` resta lecita dove lo era.
- **Alias di modulo**: `importa "modulo.dante" come nome` con accesso
  qualificato `nome.funzione()`, `nome.Struttura(...)`,
  `nome.Enum.Variante` (anche in `caso` e nei tipi `nome.Tipo`),
  `nome.costante`/variabile pubblica anche in assegnazione. I nomi
  non entrano nello spazio piatto (due moduli con lo stesso `massimo`
  coesistono); import piatto invariato; alias duplicato o in conflitto
  con nomi locali = errore italiano; qualificato su non-alias =
  errore chiaro. Le dipendenze piatte di un modulo importato come
  alias restano incapsulate.
- **Ri-esportazione**: `pubblica importa "modulo.dante"` (nomi
  pubblici) e `pubblica importa "modulo.dante" come nome` (namespace).
- **Avvisi linter** (non errori, `analizza` esce 1 come per gli altri
  avvisi): `deprecato` per uso di primitive interne `_nome` da codice
  utente con wrapper pubblico `std/` suggerito (mappa completa; mai
  dentro la libreria caricata via `std/`) e per nomi solo transitivi
  da dipendenze indirette con import diretto suggerito;
  `scope-blocco` per variabile dichiarata in un blocco / variabile di
  `per` / cattura di `scegli` letta fuori (semantica invariata).
  Codici documentati in `docs/API.md`. Formatter, LSP (hover/
  completion/simboli) e analizza coerenti con costanti e alias.
- Generics utente, visibilità moduli solo-diretta e scope di blocco
  semantico restano rimandati (decisioni da major): qui solo avvisi.

### Corretto (Milestone D, eccezione dichiarata)
- **Leak tipi privati chiuso**: un tipo non `pubblica` non è più
  nominabile da fuori indovinando il prefisso interno
  (`lista[modulo.TipoPrivato]` in annotazione era accettato); ora è un
  errore statico che dichiara il nome privato nel modulo. Stessa
  onestà per funzione/variabile/enumerazione privata usata da fuori
  (prima messaggi fuorvianti "non esiste"/variante).

### Aggiunto
- `std/processo.dante`: `argomenti() -> lista[testo]`,
  `variabile_ambiente(nome) -> forse testo` (nome vuoto/con `=`/con NUL
  = `niente`), `scrivi_errore(messaggio)` (stderr + fine riga, flush),
  `esci(codice)` (intero 0..255, altrimenti errore runtime con
  posizione; flush stdout/stderr e uscita immediata),
  `cartella_corrente() -> testo`. Stessa semantica interprete/nativo
  (conformità con argv/ambiente/stderr/codice in entrambi i motori);
  decodifica UTF-8 con U+FFFD per argomenti/ambiente/cartella (C-09).
  Avviare altri processi resta non supportato (design separato).
- CLI: argomenti del programma dopo `--`
  (`dante esegui programma.dante -- a b`, progetto `dante esegui -- a b`;
  dopo `--` anche le flag Dante sono del programma; `--` solo per
  `esegui`, non per `testa`). `esci(codice)` diventa il codice di uscita
  della CLI; in `testa` `esci(0)` passa ed `esci(n>0)` fallisce.
  Esempio `esempi/processo.dante` (manifest release 95 → 100 file con json/csv).
- API JavaScript: `eseguiDante` accetta `opzioni.argomenti`,
  `opzioni.ambiente`, `opzioni.scriviErrore`; `esci()` solleva
  `UscitaDante` con campo `codiceUscita` (docs/API.md).
- Runtime C Windows wide (UTF-16 → UTF-8, niente codepage ANSI):
  `elenca_cartella` (`FindFirstFileW`), `crea_cartella`
  (`CreateDirectoryW`), `rimuovi_file` (`DeleteFileW`, sulle cartelle
  fallisce), `esiste`/apertura file wide, `aspetta` con `Sleep`
  (niente busy-wait), argomenti da `CommandLineToArgvW` (ripiego argv
  ANSI), ambiente/cartella corrente wide. `main` C sempre
  `main(int argc, char** argv)`.
- Scelta del compilatore C robusta: candidati `DANTE_CC`, `CC`, `cc`,
  `gcc`, `clang` sondati con `--version`; un `DANTE_CC`/`CC` che punta
  a un eseguibile inesistente o non funzionante viene segnalato
  (avviso) e ignorato se un compilatore vero esiste, invece di
  bloccare la compilazione. Cambio di comportamento dichiarato:
  prima un `DANTE_CC` invalido era un errore anche con `cc` presente.
  Così anche un workflow CI con `DANTE_CC` stantio compila davvero
  (MinGW `gcc` su windows-latest) invece di saltare il nativo.
  MinGW e `installa.sh`. Windows nativo **in verifica in CI su questo
  branch, non dichiarato supportato** finché la CI non è verde.
- `std/json.dante` (puro Dante): enumerazione `Json`, `analizza_json`
  RFC 8259 stretto con errori esito posizionati (riga/colonna),
  `serializza_json` compatto (NaN/Infinity = esito), `json_campo` e
  `come_numero/testo/booleano/lista/oggetto`. Limiti dichiarati:
  annidamento 200 contenitori, overflow double e `\u0000` rifiutati,
  chiavi duplicate: vince l'ultima.
- `std/csv.dante` (puro Dante): `analizza_csv`, `analizza_csv_con`
  (separatore singolo carattere), `serializza_csv` (quoting minimo,
  LF), `csv_con_intestazioni`. Stretto: virgolette in campo non
  quotato = errore esito con riga.
- `std/testo.dante`: `codice_carattere` (vuoto = errore runtime
  posizionato), `carattere_da_codice -> esito[testo]` (NUL/surrogati/
  fuori range = esito), `numero_da_testo -> esito[numero]` (chiude
  D-18), `sottotesto -> esito[testo]` per codepoint, `ripeti_testo`,
  `riempi_a_sinistra/destra` (tetto 100000 di caratteri).
- `std/matematica.dante`: `logaritmo` (naturale) e `tangente`.
- `std/tempo.dante`: `ora_millisecondi` e `formatta_data_utc`
  (ISO 8601 UTC 1970..9999, fuori intervallo = esito).
- Esempio `esempi/libreria/json-csv.dante`; linter/LSP aggiornati con
  tutti i nuovi nomi pubblici (coerenza verificata dai test).
- Collezioni invariate in questa milestone: `ordina` O(n log n) è
  lavoro di performance separato (B8), dichiarato.

### Incompatibilità dichiarate
- `dante esegui programma.dante --` non è più un errore d'uso: è
  `argomenti()` vuota. `dante esegui programma.dante extra` resta
  errore d'uso exit 2, ora con il suggerimento di usare `--`.

## [1.1.1] - 2026-12-24

Consolidamento Milestone A dopo la matrice di stato dell'audit 1.0.2
riprodotta su 1.1.0: correttezza, conformità interprete/nativo,
strumenti e distribuzione. Nessuna nuova funzionalità di linguaggio
oltre virgola finale e `%=`; incompatibilità dichiarate sotto.
Windows nativo resta **NOT TESTED**.

### Corretto
- N1: chiave di dizionario vuoto vincolata a tipo non-chiave
  (`d = {}; d[[1]] = ...`) è ora un errore statico italiano
  posizionato in `controlla`/`esegui`/`ir`, non più un errore interno
  del verificatore IR; dominio ristretto validato al legame della
  metavariabile (anche elemento di `_ordina`).
- A12/A5: verificatore IR rifiuta IR malformata/strutturalmente
  invalida con `ErroreDante` italiano (mai `TypeError` JS): due
  `principale`, principale con parametri/ritorno, definizioni e
  campi/varianti duplicati, enumerazione senza varianti, ricorsione
  diretta, campi op `struttura` incoerenti, `variante_valore` senza
  `indiceVariante` coerente, costante incoerente, `forse` implicito.
- A9: restringimento `forse` attraverso `altrimenti se`/`altrimenti`.
- A10: identificatori Unicode (greco, NFD normalizzato NFC);
  carattere invalido con codepoint, senza invisibili nel messaggio.
- A11: codici diagnostica per classe (`dante.sintassi`, `dante.tipo`,
  `dante.nome-non-definito`, `dante.ir-non-valida`), errore argomento
  posizionato sull'argomento, messaggi senza token interni.
- A14: generics utente rifiutati dicendo che sono rimandati; file con
  CR solo accettati come fine riga; virgola finale in liste,
  dizionari, chiamate e parametri; operatore composto `%=`.

### Incompatibilità dichiarate
- A13: escape ignoti nei testi (`\x`, `\0`, ...) ora sono errori
  posizionati (prima valevano il carattere nudo); `\r` è un vero
  ritorno carrello (prima valeva `r`). Escape validi: `\n \r \t \\ \"`.
- A13: chiave letterale duplicata in un dizionario è un errore
  statico (prima vinceva l'ultima in silenzio).
- A13: letterale numerico oltre il massimo double è un errore
  statico (prima `Infinity` silenzioso).

### Backend, conformità, memoria

### Corretto
- C-12: profondità di stampa con conteggio definito in SPECIFICA
  (`forse` trasparente, `esito` consuma un livello, limite 100):
  strutture cicliche con `forse` identiche byte a byte nei due motori
  (prima il nativo stampava la metà dei livelli).
- C-13: `minimo`/`massimo`/`arrotonda` nel nativo come
  `Math.min`/`Math.max`/`Math.round`, segno dello zero incluso
  (`arrotonda(-0.5)` è `-0`, tra `-0` e `+0` il minimo è `-0` e il
  massimo `+0`); NaN/infiniti invariati.
- C-09: testo ai confini di input con semantica unica dichiarata —
  UTF-8 invalido o troncato e byte NUL da `chiedi`/stdin, `leggi_file`
  e nomi di `elenca_cartella` diventano U+FFFD in entrambi i motori
  (regole TextDecoder/WHATWG), mai troncamenti silenziosi nel nativo.
- B12: uguaglianza per contenuto di enumerazioni/esiti a qualunque
  profondità (visita iterativa con coppie visitate in entrambi i
  motori); prima oltre profondità 100 valori uguali risultavano diversi.
- B13: pipe chiusa su stdout: anche l'interprete CLI termina con
  codice 141 (128 + SIGPIPE) e stderr vuoto, come il nativo.
- C-14: limite di passi dell'interprete configurabile con
  `DANTE_LIMITE_PASSI=<n>` (`0` = nessun limite, default 2 milioni
  invariato, valore invalido = exit 2); il messaggio dichiara che è un
  limite dell'interprete e come alzarlo o compilare in nativo.
- B10: copertura memoria allargata — speciali NaN/infinito/`-0` in
  contenitori e programma stdlib con file/`chiedi` sotto sanitizer,
  con allocazioni vive 0 e nello sweep di fallimento allocazione.

### Incompatibilità dichiarate
- Un NUL nel sorgente (anche in un letterale o un commento) è ora un
  errore lessicale: prima l'interprete lo conservava nel testo e il
  nativo troncava in silenzio.
- Programmi che leggevano file/stdin con NUL o UTF-8 invalido vedono
  ora U+FFFD in entrambi i motori (prima: interprete conservava il
  NUL, nativo troncava o conservava byte grezzi).
- L'output di `scrivi` su strutture cicliche/profonde con `forse` nel
  nativo è più lungo (conteggio allineato all'interprete); copie
  profonde di enumerazioni/esiti ora risultano uguali se lo sono.
- `dante esegui ... | head` esce 141 invece di 0 a pipe chiusa.
- Il messaggio del limite di passi è cambiato (testo non congelato).
### Strumenti, pacchetti, distribuzione, docs

Consolidamento strumenti/pacchetti/distribuzione sopra la 1.1.0
(versione invariata finché non viene rilasciata).

### Corretto
- D-14: `formatta --verifica` accetta file CRLF/CR già formattati;
  `--scrivi` scrive sempre LF (documentato).
- D-23: il formatter conserva il commento in coda sulla stessa riga.
- F-04: `rilascio.js` usa un manifest esplicito (`ELENCO_RELEASE`,
  95 file come la 1.1.0): file estraneo nelle cartelle (anche
  `.txt`/`.md`), file elencato mancante o symlink = errore.
- F-10: `rilascio.js` rifiuta argomenti ignoti/`--uscita` senza
  valore (uso, exit 2) e valida `SOURCE_DATE_EPOCH` (intero >= 0).
- F-09: `costruisci.js` verifica che la lista `MODULI` coincida con
  `src/*.js` e rifiuta argomenti ignoti.
- D-21: `dante.toml` rifiuta chiavi/sezioni duplicate e `versione`
  non `x.y.z`; escape `\"` e commenti `#` gestiti correttamente.
- D-22: verifica di `dante.blocco` rigorosa (progetto, formato,
  dipendenze extra/mancanti/duplicate, tipo e campi incoerenti):
  niente esecuzione con blocco che non descrive il progetto.
- D-05 (residuo): l'impronta di una dipendenza percorso copre tutti
  i file regolari, non solo i `.dante` (symlink non seguiti).
- D-24: linter senza falsi positivi per variabile `per` e catture
  `scegli` non lette; segnala codice dopo `mentre vero` senza
  `fermati` e import `std/` mai usati (nuovo codice
  `import-non-usato`).
- D-25: hover/completion LSP per tutti i nomi pubblici `std/`
  (coerenza con `libreria/*.dante` verificata dai test);
  `selectionRange` sul nome dichiarato, non sulla parola chiave.
- D-26: `DANTE_LIBRERIA` inesistente/non valida = errore italiano;
  se impostata è autorevole, niente fallback silenzioso.
- D-28: `importa` accetta solo file `.dante`. Import locali
  assoluti/`../` restano ammessi per scelta (documentato in
  SPECIFICA e `docs/LIMITI.md`).
- F-11: `installa.sh` argomenti rigorosi, `HOME` assente con
  messaggio italiano, niente falso successo; `installa.ps1`
  allineato (NOT TESTED: niente PowerShell nell'ambiente di test).
- F-18: notice Copyright/MIT nel bundle `dante.js` e nel runtime C
  generato.
- Docs: `docs/LIMITI.md` aggiornato a 1.1 con NOT TESTED onesti
  (Windows nativo, Node 18, browser/playground, npm, GPG),
  `docs/RILASCIO.md` (CI installa dal checkout), divergenze note
  richiamate da SPECIFICA/CONTRIBUTING, tutorial e moduli corretti.

### Incompatibilità dichiarate
- `importa "file.txt"` (o senza estensione) ora è un errore:
  rinomina il modulo in `.dante`.
- `DANTE_LIBRERIA` impostata ma invalida/incompleta non ricade più
  sulla libreria inclusa: correggila o rimuovila.
- `dante.toml` con chiavi duplicate o `versione` non `x.y.z` e
  `dante.blocco` incoerente col manifesto ora sono rifiutati.
- L'impronta delle dipendenze cambia (copre tutti i file):
  rigenera `dante.blocco` con `dante installa`.
- `dante analizza` può segnalare il nuovo `import-non-usato`
  (exit 1) su import `std/` mai usati.

## [1.1.0] - 2026-12-24

Minor con **eccezione di compatibilità dichiarata** (policy in
`docs/COMPATIBILITA.md`): chiude l'audit **A1**, il buco di soundness
`sconosciuto` + aliasing lasciato aperto in 1.0.3. Specifica v1.1.
Windows nativo resta **NOT TESTED** (SKIP dichiarato).

### Corretto
- A1: ogni contenitore vuoto (`[]`, `{}`, `errore(...)`,
  `successo(niente)`) nasce con una metavariabile di tipo condivisa da
  tutti gli alias; annotazioni, inserimenti, assegnazioni, parametri,
  ritorni, campi, varianti e letture aggiungono vincoli sullo stesso
  tipo. Usi incompatibili sono errori statici italiani che citano
  entrambe le posizioni determinanti, mai divergenze silenziose
  interprete/nativo. Il caso critico dell'audit
  (`x = []; y = x; aggiungi(x, 1); aggiungi(y, "due")`) è rifiutato.
- `sconosciuto` sparisce da AST tipizzata e IR; il verificatore IR
  rifiuta tipi non concreti e richiede uguaglianza di rappresentazione
  (unica conversione residua: `esito[T]` → `esito[forse T]`).
- A8 come conseguenza diretta: casi coerenti prima rifiutati ora
  accettati (annidati annotati `[[]]`, `[successo(niente),
  successo(1)]`, `dizionario[testo, forse numero] = {"a": niente}`,
  lettura/iterazione prima del riempimento coerente).

### Incompatibilità dichiarate
- Programmi che mescolavano tipi incompatibili attraverso alias di
  contenitori vuoti (prima accettati per errore) ora sono rifiutati:
  rendere coerenti gli usi o annotare il tipo.
- Contenitori mutabili invarianti anche per `forse`:
  `dizionario[K, V]` non è più assegnabile a `dizionario[K, forse V]`.
- Una `pubblica` il cui tipo non è determinato dentro il modulo
  richiede annotazione (l'API pubblica non dipende da chi importa).
- La cattura di un `errore(...)` mai determinato vale `0` dopo
  `scegli` (default `numero` coerente coi parametri, prima `niente`).
- Contenere se stesso (`x = []; aggiungi(x, x)`) è rifiutato con
  suggerimento di struttura ricorsiva.

### Compatibilità misurata
- Corpus riverificato eseguendo: esempi, libreria standard,
  conformità interprete ↔ nativo e i sei progetti realistici
  dell'audit girano identici; **zero rotture** misurate.
- Tipo mai determinato: default `numero`, come i parametri senza
  annotazione; l'idioma libero `x = []; aggiungi(x, 1)` è invariato.

### Limiti residui
- Windows nativo NOT TESTED; cicli di riferimenti non raccolti;
  dizionari a ricerca lineare; niente argv/stderr/exit code per i
  programmi Dante; generics definiti dall'utente rimandati.

## [1.0.3] - 2026-12-24

Patch di correttezza dopo l'audit tecnico completo del 2026-12-24
(~85 problemi unici, sei progetti realistici, oltre 250 sonde).
Nessuna nuova funzionalità, nessuna riscrittura, semantica invariata
salvo i casi sotto documentati in cui l'accettazione precedente era
incoerente tra interprete e nativo. Ogni correzione ha un test di
regressione permanente; le sonde dell'audit pertinenti sono diventate
test. Windows nativo resta **NOT TESTED** (SKIP dichiarato).

### Corretto
- Backend C: letterali interi fuori range C emessi in forma double
  (C-02); codifica dei nomi C iniettiva, `aè` e `a_ue8_` non sono più
  lo stesso simbolo (C-03); lettura `dizionario[K, forse V]` senza
  `forse forse` (C-01); chiave `NaN` ritrovabile come nell'interprete
  (C-04); confronti con `NaN` IEEE in entrambi i motori (C-05);
  grammatica di `numero()` identica (niente `nan`/hex nel nativo,
  spazi Unicode ai bordi in entrambi) (C-06); `casuale`/`aspetta` con
  infiniti o intervalli che traboccano sono errori coerenti, niente
  cast fuori range (C-07, B4); `rimuovi_file` non cancella directory
  (C-10); errori runtime nativi con nome file `file:riga:colonna`
  come l'interprete (C-11); `scrivi` formatta ogni argomento al
  momento della valutazione, una mutazione successiva nello stesso
  `scrivi` non cambia l'output precedente.
- Frontend/tipi: riuso di variabile/parametro in `per` con tipo
  diverso è errore italiano con posizione in tutti i motori (A2);
  `funzione principale()` è nome riservato con errore posizionato
  (A3); programmi annidati oltre 300 livelli danno errore Dante
  italiano invece di stack trace JavaScript (A4); BOM UTF-8 accettato
  (A6); `_primo`/`_ultimo` su `lista[forse V]` compilabili.
- Memoria: niente leak dei temporanei vivi attraverso `prova` in
  errore (B1, verificato LSan); rilascio iterativo, niente segfault
  su catene da 200.000 nodi e stdout flushato prima degli errori
  runtime (B2).
- CLI/progetti: `costruisci` rifiuta di sovrascrivere sorgente e file
  esistenti (D-03); `nome`/`ingresso` del manifesto validati, niente
  scritture fuori progetto (D-04); cambio URL git rilevato e lockfile
  coerente URL+revisione (D-02); opzioni git non iniettabili (D-12);
  symlink di dipendenza contenuti via realpath (D-13); `testa` su
  cartella inesistente fallisce (D-20); argomenti/flag sconosciuti o
  in eccesso sono errori d'uso exit 2 (D-09); import con backslash
  normalizzati (D-07); impronta lockfile insensibile a CRLF (D-05);
  errori italiani invece di stack trace per blocco invalido, `nuovo`
  su file, `esegui` su cartella (D-10); `formatta`/`analizza`/`ir`/
  `controlla` non bloccati da lockfile stantio (D-11).
- LSP: URI Windows `file:///C:/...` e UNC corretti (D-08); richieste
  malformate rispondono `-32600/-32602/-32603` e JSON rotto `-32700`,
  niente client appeso (D-15).
- Distribuzione/test: gate anti-drift del playground (F-01);
  `installa.sh` con prefissi contenenti `$`/`"` funzionante (F-03);
  la release rifiuta file estranei e symlink nelle cartelle invece
  di includerli o ometterli in silenzio (F-04); gli SKIP sono
  conteggiati separati dai PASS in tutta la suite (F-05).

### Incompatibilità documentate
- Programmi con `per` che riusa una variabile/parametro di altro
  tipo, o che definiscono `funzione principale()`: prima accettati
  da `controlla`/`esegui` ma non compilabili in nativo, ora rifiutati
  subito con errore italiano posizionato (A2, A3).
- Programmi annidati oltre 300 livelli: errore italiano invece di
  crash o accettazione (A4). `aspetta(+Infinity)` è errore in
  entrambi i motori (prima l'interprete si appendeva e il nativo
  ritornava). Argomenti CLI in eccesso non sono più ignorati (D-09).

### Aperto, dichiarato
- **A1 (critico)**: soundness di `sconosciuto` con aliasing. Non
  corretto in 1.0.3 perché richiede una decisione semantica: la
  proposta tecnica (metavariabili + vincoli, zero rotture misurate
  sul corpus) attende approvazione. Vedi `docs/LIMITI.md`.
- Cicli di riferimenti non raccolti, dizionari lineari, niente
  argv/stderr/exit code, generics rimandati: limiti dichiarati
  invariati in `docs/LIMITI.md`.

## [1.0.2] - 2026-12-24

Patch correttiva dopo la prima run CI su GitHub (workflow aggiunto
manualmente da Tushi): suite completa verde su ubuntu e macOS (nativo
clang incluso), ma step installazione Unix fallito su entrambi
(ubuntu exit 126, macOS exit 1) e suite fallita su Windows.

**Verifica CI completa (2026-12-24):** dopo i fix qui sotto e
l'aggiornamento del workflow a `sh ./installa.sh` (commit `d786b60`),
la run [51561894690](https://github.com/Tushi01/Dante/actions/runs/51561894690) è chiusa
**verde su tutti e 6 i job** (ubuntu/macos/windows × Node 20/22):
suite completa verde sulle tre piattaforme, nativo macOS clang
testato, installazione verificata su Linux, macOS e Windows,
artefatti di release deterministici verificati in CI (ubuntu Node 22).
Al primo tentativo i job macOS erano stati cancellati da GitHub per
capacità runner (nessuno step eseguito); il re-run dei job cancellati
è passato su entrambi, step di installazione Unix incluso. Su Windows
restano testati interprete e strumenti: la compilazione nativa è
ancora **NOT TESTED** (SKIP dichiarato, runtime Win32 stub). Con
questa verifica 1.0.2 è dichiarata stabile.

### Corretto
- Windows: il test di dipendenza git scriveva in `dante.toml` il
  percorso temporaneo `C:\Users\...` senza escape: in TOML/JSON `\`
  è un escape, quindi il manifesto era "testo non valido" e la suite
  falliva. Il test ora usa `JSON.stringify` per il percorso, con
  regressione dedicata; il messaggio di errore del manifesto spiega
  ora di usare `/` o raddoppiare le `\` nei percorsi Windows. La
  pulizia del test git rende scrivibili i file `.git` read-only prima
  di rimuoverli (su Windows `rmSync` può fallire con EPERM).
- Installazione Unix: `installa.sh` usava `dirname --`/`cd --`, che
  `dirname` BSD/macOS non accetta come opzione; rimossi i `--`.
  `chmod 755` esplicito per `bin/dante` invece di `chmod +x`
  (indipendente da umask). La CI deve invocare `sh ./installa.sh`:
  il push snapshot non preserva il bit eseguibile (ubuntu exit 126),
  quindi `./installa.sh` da clone GitHub non è garantito; README
  allineato a `sh installa.sh`. Prefisso relativo reso assoluto
  (il wrapper deve funzionare da ogni cartella). `installa.ps1`
  (mai eseguito in CI finora): versione Node letta senza virgolette
  interne (PowerShell 5.1), `libreria` validata prima di cancellare
  la precedente, exit code del wrapper controllato (niente falso
  "Installato").
- Documentazione allineata ai risultati CI reali: prima run rossa
  registrata com'è andata, poi run verde completa del 2026-12-24
  (6/6 job, link sopra); macOS nativo testato, Windows nativo resta
  NOT TESTED (SKIP dichiarato in CI).

## [1.0.1] - 2026-12-24

Patch correttiva dopo audit esterno sulla 1.0.0 pubblicata su GitHub.

### Corretto
- `rilascio.js` includeva `.github` tra le cartelle della release:
  in un clone pulito da GitHub, dove il workflow non è presente (il
  push non ha il permesso Workflows), la generazione crashava con
  `ENOENT` e `test/stabilita.js` falliva. `.github` è ora esclusa
  dagli artefatti (la CI non fa parte della release), con test di
  regressione in `test/stabilita.js`.
- Documentazione allineata sulla CI: il workflow è definito
  localmente, **non è presente su GitHub e non è mai stato
  eseguito**; macOS/Windows nativi restano **NOT TESTED**. Per
  attivare la CI Tushi deve aggiungere `.github/workflows/ci.yml`
  manualmente su GitHub.

## [1.0.0] - 2026-12-23

Fase 1.0 stabilità: specifica versionata e API congelate, CI
multipiattaforma, installazione e release riproducibili.

### Aggiunto
- `docs/API.md`: API pubbliche congelate (CLI, linguaggio, libreria
  standard, codici diagnostici, `dante.toml`/`dante.blocco`, LSP).
- CI multipiattaforma `.github/workflows/ci.yml` (ubuntu/macos/windows
  × Node 20/22): suite completa, formattazione, esempi, installatori,
  determinismo release. Esecuzione su GitHub NOT TESTED fino al push.
- Casi golden di conformità in `test/conformita/*.dante` con output
  atteso congelato; senza compilatore C l'interprete è verificato
  contro i golden e il nativo salta con SKIP dichiarato.
- `package.json` con comando `dante` (`bin/dante.js`), installatori
  `installa.sh` / `installa.ps1`, release deterministica `rilascio.js`
  (tar.gz + zip + `SHA256SUMS`).
- `docs/LIMITI.md` (limiti e NOT TESTED), `docs/RILASCIO.md`
  (artefatti, template note, processo firma GPG; release 1.0 non
  firmate, chiave di Tushi), questo changelog, `test/stabilita.js`.

### Corretto
- Cortocircuito `e`/`o` dopo altri operandi già valutati
  (`scrivi 1, vero e falso`, argomenti di chiamata, liste, dizionari,
  assegnazioni a campo/chiave/indice) faceva fallire la generazione IR
  nativa: gli operandi che attraversano un cortocircuito ora passano
  da uno slot interno. Caso di regressione in conformità.

## [0.8.0] - 2026-12-23

Fasi 0.7 esperienza sviluppatore e 0.8 ecosistema.

### Aggiunto
- CLI stabile a sottocomandi (`controlla|esegui|costruisci|testa|
  versione|formatta|analizza|nuovo|installa|lsp|ir`), formatter
  idempotente, linter italiano, diagnostica strutturata JSON, LSP su
  stdio, debug `-g`/`#line` + `--traccia`, `verifica` per i test.
- Libreria standard `std/` (file, testo, matematica, collezioni,
  tempo) coerente interprete ↔ nativo.
- Progetti `dante.toml` con dipendenze percorso/git bloccate in
  `dante.blocco` (impronta SHA-256 / commit esatto).
- Tutorial `docs/TUTORIAL.md` con snippet testati, policy di
  compatibilità/deprecazione `docs/COMPATIBILITA.md`.

## [0.6.0] - 2026-12-23

Fasi 0.5 runtime/memoria e 0.6 funzionalità general purpose.

### Aggiunto
- Runtime nativo a conteggio dei riferimenti, allocazione
  centralizzata, strategia in `docs/MEMORIA.md`; sanitizer
  ASan/UBSan/LSan e fallimenti di allocazione simulati in
  `test/memoria.js`. Limite dichiarato: cicli non raccolti.
- Moduli `importa` con visibilità `pubblica`, `struttura`,
  `enumerazione`, pattern matching `scegli`/`caso`, `dizionario[K, V]`,
  errori come valori `esito[T]` con propagazione `prova`.
- Generics definiti dall'utente rimandati con decisione documentata.

## [0.4.0] - 2026-12-23

Fasi 0.2 stabilizzazione, 0.3 frontend modulare/IR, 0.4 backend C.

### Aggiunto
- Specifica completa `SPECIFICA.md`, errori standardizzati
  `file:riga:colonna`, conformità automatica interprete ↔ nativo.
- Frontend modulare in `src/`, IR tipizzata con verificatore e
  stampante (`dante ir`), bundle zero-dipendenze `dante.js`.
- Backend C completo (liste incluse), ABI in `docs/ABI.md`,
  piattaforma nativa verificata: Linux.

## [0.1.0] - 2026-12-23

### Aggiunto
- Prima versione: interprete, playground browser, esempi e test;
  poi tipizzazione statica, `forse` senza null, compilatore Dante→C e
  blocchi con graffe `{ }` come Rust/Go (sostituiscono la sintassi a
  indentazione/due punti, con errore che spiega la migrazione).

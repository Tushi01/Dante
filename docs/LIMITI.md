# Limiti e funzionalità supportate di Dante 1.1

Documento onesto di riferimento: cosa Dante 1.3.0 fa, cosa non fa, e cosa
è **NOT TESTED**. Regola di progetto: nessuna funzionalità è dichiarata
supportata senza implementazione, documentazione e test
(`docs/ROADMAP_TECNICA.md`).

## Supportato e testato

- Linguaggio completo di `SPECIFICA.md` v1.2 in interprete e nativo
  (backend C11): tipi statici, `forse` senza null, `esito`/`prova`,
  strutture, enumerazioni, `scegli`/`caso`, dizionari, moduli con
  `pubblica`, costanti contestuali a legame fisso, alias di modulo
  `come` con accesso qualificato e ri-esportazione `pubblica importa`
  (Milestone D), libreria standard `std/`
  (file, testo, matematica,
  collezioni, tempo, json, csv, processo: argomenti, ambiente, stderr,
  codice di uscita, cartella corrente — aggiunte 1.2.0).
- Conformità automatica interprete ↔ nativo (stdout/stderr/codice di
  uscita identici) inclusi casi golden con output congelato in
  `test/conformita/`; sanitizer ASan/UBSan/LSan su Linux.
- Strumenti: CLI a sottocomandi, formatter idempotente, linter,
  diagnostica JSON, LSP minimo, debug `-g`/`#line` + `--traccia`,
  progetti `dante.toml` con dipendenze percorso/git bloccate in
  `dante.blocco`, tutorial con snippet eseguiti dai test.
- Piattaforme native verificate: **Linux** (gcc/clang) e **macOS**
  (clang). CI multipiattaforma in `.github/workflows/ci.yml`
  (ubuntu/macos/windows × Node 20/22, aggiunto su GitHub manualmente
  da Tushi: il push non ha il permesso Workflows) attiva e verde su
  tutti e 6 i job il 2026-12-24 ([run 51561894690](https://github.com/Tushi01/Dante/actions/runs/51561894690)): suite
  completa verde sulle tre piattaforme, installazione verificata su
  Linux, macOS e Windows, release deterministica verificata in CI.
  1.3.0 è la versione corrente (minor Systems sopra la 1.2.0;
  consolidamento 1.1.1, audit A1 chiuso in 1.1.0, vedi CHANGELOG); i NOT TESTED dichiarati sono
  sotto (nativo Windows in verifica in CI su questo branch, Node 18,
  browser/playground, npm, GPG).

## Limiti del linguaggio

- **Generics definiti dall'utente: non implementati** (decisione in
  `SPECIFICA.md`). Disponibili i parametrici incorporati `lista[T]`,
  `forse T`, `dizionario[K, V]`, `esito[T]`; le funzioni su collezioni
  della libreria standard sono tipizzate per elemento
  (`ordina_numeri`/`ordina_testi`, ecc.).
- Niente classi/metodi, niente interfacce/trait, niente closure di
  prima classe, niente eccezioni (errori come valori `esito[T]`),
  niente thread/async, niente rete nella libreria standard.
- Costanti: il legame è fisso ma il **contenuto è modificabile**
  (`aggiungi` su una lista costante, campo di struttura costante):
  non è un'immutabilità profonda. Alias di modulo: la stampa di un
  valore di tipo qualificato usa il nome del modulo (`a.Punto { ... }`
  dal file `a.dante`), non l'alias scelto; una firma pubblica che
  espone un tipo pubblico di un altro modulo richiede che chi la
  nomina importi quel modulo (o che il modulo lo ri-esporti con
  `pubblica importa`). Primitive interne `_nome` e nomi solo
  transitivi sono deprecati con avviso linter ma funzionanti dentro
  la major 1.
- **Processi esterni: non supportati.** `std/processo.dante` copre
  argomenti, ambiente, stderr, codice di uscita e cartella corrente,
  ma avviare altri programmi (spawn/exec, pipe, segnali) richiede un
  design separato (niente shell, argomenti strutturati) e non è in
  questo giro. `esci(codice)` termina subito senza svolgere gli scope:
  i valori ancora vivi li libera il registro del runtime o il sistema
  operativo a fine processo.
- Scope = funzione o programma (i blocchi non creano scope; il linter
  avvisa `scope-blocco` sulle letture fuori dal blocco dichiarante,
  senza cambiare la semantica); funzioni,
  strutture ed enumerazioni solo a primo livello; dentro una funzione
  le globali si leggono ma non si riassegnano.
- `numero` è un double: niente interi a precisione arbitraria;
  letterali senza notazione esponenziale nel sorgente, oltre il
  massimo double errore statico (mai `Infinity` silenzioso).
- Confronto con `niente`: `niente == x` è lecito anche se `x` non è
  un `forse` (risultato sempre falso, `!=` sempre vero); non è un
  errore statico, per non rompere il controllo di presenza generico.
- Chiamate annidate oltre 1000 = errore; l'interprete ferma i
  programmi oltre 2 milioni di passi, il nativo no. Il limite è
  configurabile con `DANTE_LIMITE_PASSI=<n>` (`0` = nessun limite) e il
  messaggio lo dichiara come limite dell'interprete.
- `seno`/`coseno`/`tangente`/`logaritmo`/`radice`/`potenza` usano
  libm/`Math` della piattaforma: l'ultimo bit può differire tra
  interprete e nativo (domini NaN/Infinity identici).
- JSON: `analizza_json` accetta al massimo 200 contenitori
  annidati, numeri che traboccano il double e `\u0000` rifiutati
  come esito, chiavi duplicate: vince l'ultima; `serializza_json`
  è iterativa (pila esplicita, nessuna chiamata per livello), quindi
  un `Json` costruito più profondo dei 200 si serializza uguale in
  interprete e nativo (verificato a 900 livelli) finché c'è memoria.
  Un `Json` ciclico costruito a mano (impossibile da `analizza_json`)
  non viene rilevato da `serializza_json`: l'interprete si ferma al
  limite passi, il nativo continua a produrre output (limite dichiarato,
  revisione finale 2026-12-24). CSV stretto: virgolette in un
  campo non quotato = errore esito (niente letterale stile Excel);
  una riga senza campi non è rappresentabile in serializzazione.
  Date solo UTC 1970..9999, niente fusi orari né parsing di date.
  `ora_millisecondi` nel nativo Windows (non ancora certificato) usa
  `GetSystemTimeAsFileTime`: valore in millisecondi Unix, granularità
  dell'orologio di sistema.
- Costi del testo: `per carattere in testo` è lineare (caratteri
  materializzati una volta all'inizio del ciclo, fotografia come
  per le chiavi di dizionario); `lunghezza(testo)` è O(n) e
  `testo[i]` è O(i) per accesso, quindi un ciclo manuale con indice
  su un testo grande resta quadratico — dichiarato, non nascosto
  (`docs/PERFORMANCE.md`). JSON/CSV da ~100 KB girano in frazioni di
  secondo nel nativo; nell'interprete il limite di passi di default
  (2 milioni) può fermare un `analizza_json` da 100 KB: alzarlo con
  `DANTE_LIMITE_PASSI` o compilare in nativo.
- `maiuscolo`/`minuscolo` coprono ASCII e latino-1; oltre (es. `ß`)
  il carattere resta invariato. Il testo Dante è UTF-8 senza NUL: ai
  confini di input (`chiedi`, `leggi_file`, nomi di `elenca_cartella`)
  byte invalidi e NUL diventano U+FFFD in entrambi i motori; nel
  sorgente un NUL è un errore lessicale. La stessa decodifica vale per
  argomenti, valori d'ambiente e cartella corrente di
  `std/processo.dante`.

## Limiti di memoria e runtime

- Memoria automatica a **conteggio dei riferimenti** nel nativo
  (`docs/MEMORIA.md`): i **cicli di riferimenti non vengono raccolti**
  (restano allocati fino a fine processo, test dedicato).
- Ownership esplicita opt-in: **design futuro, non implementata**.
  Dante non dichiara una prova formale di memory safety: dichiara
  sicurezza automatica nei percorsi coperti dai sanitizer.
- Il rilascio dei valori è iterativo (niente segfault su catene
  profonde, corretto in 1.0.3); dizionari con indice hash oltre 16
  chiavi (ricerca/inserimento O(1) ammortizzati, `rimuovi` O(n);
  `docs/PERFORMANCE.md`). Il frontend rifiuta programmi annidati oltre
  300 livelli con errore italiano (1.0.3).
- **Soundness dei contenitori vuoti (audit A1, chiuso in 1.1.0)**:
  metavariabili + vincoli danno a ogni contenitore vuoto un solo tipo
  di contenuto condiviso da tutti gli alias; `sconosciuto` non esiste
  più in AST/IR e il verificatore IR rifiuta tipi non concreti.
  Limiti residui del modello, dichiarati: un contenitore creato in un
  ciclo e riempito con tipi diversi in giri/rami diversi è rifiutato;
  una `pubblica` irrisolta nel modulo richiede annotazione; un tipo
  mai determinato vale `numero` per default.
- Backend solo C: **niente LLVM** (futuro, non promesso). MSVC non
  supportato: serve un compilatore C11 gcc/clang (MinGW su Windows:
  in verifica in CI su questo branch, vedi sotto).

## Limiti di strumenti ed ecosistema

- Diagnostica singola: sintassi e controllo tipi si fermano al primo
  errore (codici per classe in `docs/API.md`), niente recupero
  multi-errore nel parser.
- LSP minimo: niente rename, riferimenti, formatting LSP o analisi
  multi-file; hover/completion coprono parole chiave, incorporate e
  tutti i nomi pubblici `std/`.
- Niente debugger interattivo Dante (niente breakpoint/step): solo
  simboli nativi `-g`/`#line` per gdb e traccia interprete.
- Linter a singolo file (non segue gli import), analisi approssimata.
- Pacchetti: niente registro, niente risoluzione di versioni
  transitive, un solo manifesto per progetto; le dipendenze git
  richiedono il `git` di sistema e toccano la rete solo in
  `dante installa`.
- Playground browser: `importa` non disponibile (moduli solo da
  terminale).
- Import locali liberi per scelta: `importa` accetta solo file
  `.dante`, ma percorsi assoluti e `../` locali sono ammessi (solo
  `std/` e dipendenze di progetto sono contenuti nella loro
  cartella). Chi esegue un programma controlla il suo albero.
- Release finora **non firmate**: infrastruttura di firma non
  disponibile (chiave GPG di Tushi, mai generata da Muse). Processo
  di firma documentato in `docs/RILASCIO.md`; gli artefatti hanno
  impronte SHA-256 in `SHA256SUMS`.

## NOT TESTED (dichiarato, non nascosto)

- **CI su GitHub**: non è più NOT TESTED. Workflow aggiunto
  manualmente da Tushi (l'app che fa il push non ha il permesso
  Workflows); prima run il 2026-12-24 rossa (installazione Unix e
  suite Windows fallite), fix in 1.0.2, poi run
  [51561894690](https://github.com/Tushi01/Dante/actions/runs/51561894690) verde su tutti e 6 i job lo stesso giorno.
- **macOS nativo**: testato. Suite completa con nativo clang e step
  di installazione Unix verdi in CI il 2026-12-24 (Node 20 e 22).
- **Windows nativo**: interprete e strumenti girano con Node e sono
  verdi in CI dal 2026-12-24. Il runtime Win32 wide è implementato su
  questo branch (`elenca_cartella`/`crea_cartella`/`rimuovi_file`,
  `aspetta` con `Sleep`, argomenti/ambiente/cartella corrente in
  UTF-8, CLI che prova `cc`/`gcc`/`clang`) e la CI Windows non salta
  più il nativo con un `DANTE_CC` finto: **in verifica in CI su questo
  branch, NOT TESTED in locale** (nessun compilatore Windows
  nell'ambiente di sviluppo; sintassi del ramo `_WIN32` controllata
  con header stub). Percorsi Windows oltre MAX_PATH (260): gli
  assoluti (disco o UNC) lunghi senza componenti `.`/`..` ricevono
  il prefisso `\\?\` nel runtime nativo; restano fuori i relativi
  lunghi e gli assoluti lunghi con `.`/`..` (con `\\?\` Win32 non
  li risolverebbe), che possono fallire come esito di errore. Windows nativo **non è dichiarato supportato**
  finché la CI non è verde con i PASS nativi nei log; i sanitizer su
  MinGW restano SKIP dichiarato e contato.
- **Firma GPG delle release**: processo documentato, nessuna firma
  prodotta (custodia chiave di Tushi).
- **Node 18**: `package.json` dichiara `node >= 18`, ma la CI gira
  Node 20/22: Node 18 è NOT TESTED.
- **Browser/playground**: nessun test in un browser vero; la suite
  verifica solo che `playground.html` contenga il bundle corrente
  (gate anti-drift), non che la pagina funzioni in un browser.
- **npm**: pubblicazione su npm e `npm link`/`npm install` dal
  pacchetto sono NOT TESTED (nessun canale npm attivo).
- **Dante Systems (sperimentale, rilasciato in 1.3.0)**: profilo
  freestanding `x86_64-none` con subset systems (tipi fissi,
  puntatori, `pericoloso`, intrinseci porta/volatile, IDT/eccezioni
  con handler Dante M11a, scheduler preemptive M12/M7 (mutex FIFO), Dante OS
  composto con shell seriale M14), boot QEMU
  Multiboot1 con wrapper ELF32, seriale COM1 verificata da
  `test/sistemi.js`. NON supportati e rifiutati con diagnostica:
  tipi heap/`numero`/`testo` nel freestanding, strutture
  come valori systems completi, malloc generale, APIC, layout tastiera, priorita scheduler,
  AArch64/RISC-V (pianificati), LLVM. Systems 2.0 M3-M5: segmenti
  ELF W^X, guardia CPUID, panic CR2/registri, intrinseci
  CR/CPUID/NX/TLB, memoria virtuale Dante con guard page e demand
  da handler (modulo memoria, Dante OS la attiva). Systems 2.0 M6:
  processi ring3/syscall M8 (docs/UTENTE.md, limiti li), driver modulari pit/pci (enumerazione reale, BAR letti) e disco
  ATA PIO LBA28 (lettura/scrittura settore provate in QEMU su
  immagine file), intrinseci porta u16; virtio-blk e APIC rimandati
  dichiarati (docs/DRIVER.md), disco solo master primario LBA28
  polling; Systems 2.0 M9: VFS + FAT32 persistente su disco
  (docs/VFS.md: 8.3 senza LFN, timestamp fisso, max file 4 MiB,
  un file aperto, niente partizioni/journaling); Systems 2.0
  M10: Dante OS modulare/shell completa/esegui DNTE da VFS con 2
  slot utente concorrenti, riavvia 8042 e spegni isa-debug-exit
  QEMU (docs/DANTE_OS.md: ACPI hardware reale NOT TESTED, niente
  fork/exec da processo utente, max 2 programmi shell insieme);
  Systems 2.0 M11: tooling/debug panic/log/simboli/dump (client
  gdb e DWARF NOT TESTED, docs/DEBUG.md); Systems 2.0 M12:
  stabilizzazione fuzz/stress/benchmark/release locale, versione
  Dante 1.3.0 (Systems) rilasciata il 2026-12-25,
  audit finale in docs/SYSTEMS_AUDIT.md;
  programmi che
  non la inizializzano restano su identity-map boot RWX dichiarata.
  Identity-map 1 GiB, stack
  64 KiB fisso, mappa Multiboot letta dall'allocatore: adatto a QEMU,
  non ancora a hardware reale. Letterali interi oltre 2^53-1 rifiutati in conversione (niente letterali 64-bit pieni). Niente `&variabile`, `p[i]`. Ownership/borrowing: proposta
  documentata in docs/MEMORY_MODEL.md, non implementata.

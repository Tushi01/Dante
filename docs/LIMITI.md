# Limiti e funzionalità supportate di Dante 1.1

Documento onesto di riferimento: cosa Dante 1.1.1 fa, cosa non fa, e cosa
è **NOT TESTED**. Regola di progetto: nessuna funzionalità è dichiarata
supportata senza implementazione, documentazione e test
(`docs/ROADMAP_TECNICA.md`).

## Supportato e testato

- Linguaggio completo di `SPECIFICA.md` v1.1 in interprete e nativo
  (backend C11): tipi statici, `forse` senza null, `esito`/`prova`,
  strutture, enumerazioni, `scegli`/`caso`, dizionari, moduli con
  `pubblica`, libreria standard `std/` (file, testo, matematica,
  collezioni, tempo).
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
  1.1.1 è la versione corrente (minor con eccezione dichiarata che
  chiude l'audit A1, vedi CHANGELOG); i NOT TESTED dichiarati sono
  sotto (nativo Windows, Node 18, browser/playground, npm, GPG).

## Limiti del linguaggio

- **Generics definiti dall'utente: non implementati** (decisione in
  `SPECIFICA.md`). Disponibili i parametrici incorporati `lista[T]`,
  `forse T`, `dizionario[K, V]`, `esito[T]`; le funzioni su collezioni
  della libreria standard sono tipizzate per elemento
  (`ordina_numeri`/`ordina_testi`, ecc.).
- Niente classi/metodi, niente interfacce/trait, niente closure di
  prima classe, niente eccezioni (errori come valori `esito[T]`),
  niente forma costante (tutte le variabili sono riassegnabili),
  niente thread/async, niente rete nella libreria standard.
- Scope = funzione o programma (i blocchi non creano scope); funzioni,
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
- `seno`/`coseno`/`radice`/`potenza` usano libm/`Math` della
  piattaforma: l'ultimo bit può differire tra interprete e nativo.
- `maiuscolo`/`minuscolo` coprono ASCII e latino-1; oltre (es. `ß`)
  il carattere resta invariato. Il testo Dante è UTF-8 senza NUL: ai
  confini di input (`chiedi`, `leggi_file`, nomi di `elenca_cartella`)
  byte invalidi e NUL diventano U+FFFD in entrambi i motori; nel
  sorgente un NUL è un errore lessicale.

## Limiti di memoria e runtime

- Memoria automatica a **conteggio dei riferimenti** nel nativo
  (`docs/MEMORIA.md`): i **cicli di riferimenti non vengono raccolti**
  (restano allocati fino a fine processo, test dedicato).
- Ownership esplicita opt-in: **design futuro, non implementata**.
  Dante non dichiara una prova formale di memory safety: dichiara
  sicurezza automatica nei percorsi coperti dai sanitizer.
- Il rilascio dei valori è iterativo (niente segfault su catene
  profonde, corretto in 1.0.3); dizionari a ricerca lineare
  (niente hash map). Il frontend rifiuta programmi annidati oltre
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
  NOT TESTED, vedi sotto).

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
- **Windows nativo**: interprete e strumenti girano con Node; la
  compilazione nativa è NOT TESTED e `elenca_cartella` /
  `crea_cartella` nel runtime C sono stub che restituiscono errore
  su Windows (`#ifdef _WIN32` in `src/backend-c.js`). La CI Windows
  testa interprete/strumenti/installatore saltando il nativo con SKIP
  dichiarato finché il runtime Win32 non è implementato. La suite
  Windows (interprete/strumenti) e l'installatore sono verdi in CI
  dal 2026-12-24, dopo i fix 1.0.2.
- **Firma GPG delle release**: processo documentato, nessuna firma
  prodotta (custodia chiave di Tushi).
- **Node 18**: `package.json` dichiara `node >= 18`, ma la CI gira
  Node 20/22: Node 18 è NOT TESTED.
- **Browser/playground**: nessun test in un browser vero; la suite
  verifica solo che `playground.html` contenga il bundle corrente
  (gate anti-drift), non che la pagina funzioni in un browser.
- **npm**: pubblicazione su npm e `npm link`/`npm install` dal
  pacchetto sono NOT TESTED (nessun canale npm attivo).

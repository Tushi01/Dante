# Limiti e funzionalità supportate di Dante 1.0

Documento onesto di riferimento: cosa Dante 1.0 fa, cosa non fa, e cosa
è **NOT TESTED**. Regola di progetto: nessuna funzionalità è dichiarata
supportata senza implementazione, documentazione e test
(`docs/ROADMAP_TECNICA.md`).

## Supportato e testato

- Linguaggio completo di `SPECIFICA.md` v1.0 in interprete e nativo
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
- Piattaforma nativa verificata localmente: **Linux** (gcc/clang).
  CI multipiattaforma definita localmente in `.github/workflows/ci.yml`
  (ubuntu/macos/windows × Node 20/22), ma il workflow **non è presente
  su GitHub** (il push non ha il permesso Workflows) e non è mai stata
  eseguita: i suoi risultati sono **NOT TESTED** (vedi sotto).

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
  letterali senza notazione esponenziale nel sorgente.
- Chiamate annidate oltre 1000 = errore; l'interprete ferma i
  programmi oltre 2 milioni di passi, il nativo no.
- `seno`/`coseno`/`radice`/`potenza` usano libm/`Math` della
  piattaforma: l'ultimo bit può differire tra interprete e nativo.
- `maiuscolo`/`minuscolo` coprono ASCII e latino-1; oltre (es. `ß`)
  il carattere resta invariato. I file sono testo UTF-8 senza NUL
  (un NUL tronca il testo nel nativo).

## Limiti di memoria e runtime

- Memoria automatica a **conteggio dei riferimenti** nel nativo
  (`docs/MEMORIA.md`): i **cicli di riferimenti non vengono raccolti**
  (restano allocati fino a fine processo, test dedicato).
- Ownership esplicita opt-in: **design futuro, non implementata**.
  Dante non dichiara una prova formale di memory safety: dichiara
  sicurezza automatica nei percorsi coperti dai sanitizer.
- Annidamenti estremi possono esaurire lo stack C nel rilascio
  ricorsivo; dizionari a ricerca lineare (niente hash map).
- Backend solo C: **niente LLVM** (futuro, non promesso). MSVC non
  supportato: serve un compilatore C11 gcc/clang (MinGW su Windows:
  NOT TESTED, vedi sotto).

## Limiti di strumenti ed ecosistema

- LSP minimo: niente rename, riferimenti, formatting LSP o analisi
  multi-file; hover/completion di base.
- Niente debugger interattivo Dante (niente breakpoint/step): solo
  simboli nativi `-g`/`#line` per gdb e traccia interprete.
- Linter a singolo file (non segue gli import), analisi approssimata.
- Pacchetti: niente registro, niente risoluzione di versioni
  transitive, un solo manifesto per progetto; le dipendenze git
  richiedono il `git` di sistema e toccano la rete solo in
  `dante installa`.
- Playground browser: `importa` non disponibile (moduli solo da
  terminale).
- Release **non firmate** in 1.0: infrastruttura di firma non
  disponibile (chiave GPG di Tushi, mai generata da Muse). Processo
  di firma documentato in `docs/RILASCIO.md`; gli artefatti hanno
  impronte SHA-256 in `SHA256SUMS`.

## NOT TESTED (dichiarato, non nascosto)

- **CI su GitHub**: workflow scritto e YAML validato localmente, ma
  **non presente nel repository GitHub** (l'app che fa il push non ha
  il permesso Workflows) e mai eseguito. Per attivarla Tushi deve
  aggiungere `.github/workflows/ci.yml` manualmente su GitHub. Fino
  ad allora macOS e Windows restano NOT TESTED.
- **macOS nativo**: C11 portabile e CI locale con clang+ASan/UBSan
  pronta (LSan non esiste su macOS), ma nessuna esecuzione verificata.
- **Windows nativo**: interprete e strumenti girano con Node; la
  compilazione nativa è NOT TESTED e `elenca_cartella` /
  `crea_cartella` nel runtime C sono stub che restituiscono errore
  su Windows (`#ifdef _WIN32` in `src/backend-c.js`). La CI Windows
  definita localmente, se attivata, testerebbe
  interprete/strumenti/installatore saltando il nativo con SKIP
  dichiarato finché il runtime Win32 non è implementato.
- **Firma GPG delle release**: processo documentato, nessuna firma
  prodotta (custodia chiave di Tushi).

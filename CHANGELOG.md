# Changelog di Dante

Formato ispirato a Keep a Changelog; versioni SemVer con la policy in
`docs/COMPATIBILITA.md` (pre-1.0 le minori potevano rompere, da 1.0 le
API pubbliche di `docs/API.md` sono congelate dentro la major).
Le fasi sono quelle di `docs/ROADMAP_TECNICA.md`: alcune fasi sono
state rilasciate insieme (0.2–0.4 in v0.4, 0.5–0.6 in v0.6, 0.7–0.8
in v0.8).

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

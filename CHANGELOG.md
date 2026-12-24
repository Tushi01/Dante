# Changelog di Dante

Formato ispirato a Keep a Changelog; versioni SemVer con la policy in
`docs/COMPATIBILITA.md` (pre-1.0 le minori potevano rompere, da 1.0 le
API pubbliche di `docs/API.md` sono congelate dentro la major).
Le fasi sono quelle di `docs/ROADMAP_TECNICA.md`: alcune fasi sono
state rilasciate insieme (0.2–0.4 in v0.4, 0.5–0.6 in v0.6, 0.7–0.8
in v0.8).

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

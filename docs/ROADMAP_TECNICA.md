# Roadmap tecnica di Dante

## Visione

Dante è un linguaggio general purpose, con sintassi in italiano e compilazione nativa. Il progetto deve privilegiare semantica prevedibile, diagnostica chiara, portabilità e strumenti affidabili. La sintassi non deve crescere più velocemente dell'implementazione.

## Strategia del compilatore

Il compilatore sarà organizzato in livelli indipendenti:

1. Frontend: sorgente, lexer, parser, AST, risoluzione dei nomi e controllo dei tipi.
2. IR: rappresentazione intermedia tipizzata, indipendente dal backend.
3. Backend: inizialmente C come percorso nativo incrementale; LLVM è un backend futuro, non un prerequisito.
4. Runtime: operazioni e tipi che richiedono supporto a runtime, con regole esplicite di memoria.
5. Toolchain: CLI, linker, diagnostica, test, formatter, LSP e package manager.

Il backend C esistente resta utile durante la transizione, ma non deve diventare il modello semantico del linguaggio. L'IR deve essere il contratto tra frontend e backend.

## Fasi e criteri di completamento

### 0.2 — Stabilizzazione del linguaggio ✅ completata (v0.4)

Specificazione completa in `SPECIFICA.md` (grammatica, precedenze, conversioni, mutabilità, scope/shadowing/visibilità/return/valori), errori standardizzati `file:riga:colonna`, test positivi e negativi per regola e conformità automatica interprete ↔ nativo in `test/conformita.js`.
- Documentare grammatica, precedenza degli operatori, conversioni e regole di mutabilità.
- Definire scope, shadowing, visibilità, return e comportamento dei valori.
- Rendere coerenti interprete, type checker e compilatore C per il sottoinsieme supportato.
- Standardizzare gli errori con posizione sorgente e messaggi riproducibili.
- Aggiungere test di regressione per ogni regola documentata.

**Completata quando:** ogni costrutto dichiarato supportato ha test positivi e negativi e lo stesso risultato nell'interprete e nel percorso compilato.

### 0.3 — Frontend modulare e IR ✅ completata (v0.4)

Moduli in `src/` (lexer, parser, tipi, interprete, ir, backend-c, cli) con bundle `dante.js` generato da `costruisci.js`; span sorgente su token e AST; IR tipizzata con blocchi di base, terminatori e operazioni esplicite, verificatore (tipi/definizioni/usi/flusso) e stampante (`node dante.js --ir`).
- Separare lexer, parser, AST, analisi semantica e generazione codice in moduli.
- Conservare span sorgente su token e nodi AST.
- Introdurre una IR tipizzata con blocchi di base, terminatori e operazioni esplicite.
- Aggiungere verifica interna della IR (tipi, definizioni, usi e flusso di controllo).
- Scrivere test dell'IR senza dipendere da un backend.

**Completata quando:** un programma valido può essere tradotto in IR verificata e stampata in forma leggibile.

### 0.4 — Backend nativo affidabile ✅ completata su Linux (v0.4)

Backend C completo per tutto il linguaggio di questa versione, liste incluse; ABI in `docs/ABI.md`; exit code e diagnostica italiana per errori del compilatore C e linking; compilazione riproducibile su Linux verificata dalla suite di conformità. macOS e Windows allora **NOT TESTED** (C11 portabile, nessuna CI ancora); macOS nativo verificato poi in CI con 1.0.2 (2026-12-24), Windows nativo resta NOT TESTED.
- Definire l'ABI interna e la convenzione di chiamata.
- Completare il backend C per tutte le funzionalità incluse nella versione del linguaggio.
- Gestire correttamente exit code, errori del compilatore C e linking.
- Rendere riproducibile la compilazione su Linux, macOS e Windows, nei limiti degli strumenti disponibili.
- Confrontare automaticamente output e risultati del backend con l'interprete.

**Completata quando:** tutti i programmi del sottoinsieme supportato compilano e superano la suite end-to-end sulle piattaforme dichiarate.

### 0.5 — Runtime e memoria ✅ completata (v0.6)

Strategia specificata in `docs/MEMORIA.md` prima di qualsiasi promessa:
ownership via di mezzo — conteggio dei riferimenti automatico nel runtime
C, ownership esplicita opt-in solo come design futuro. Allocazione/
riallocazione/rilascio centralizzati (`dante_alloc`/`dante_rialloca`/
`dante_libera`), rappresentazione documentata per testo/lista/forse e per
i tipi 0.6, proprietà meccanica di temporanei/slot/parametri/ritorni.
`test/memoria.js`: tutti i programmi di conformità compilati con
ASan/UBSan/LSan (registro blocchi spento con `DANTE_VERIFICA_MEMORIA`),
fallimenti di allocazione simulati a ogni punto
(`DANTE_LIMITE_ALLOCAZIONI`), zero allocazioni vive a fine programma,
aliasing/lifetime/cleanup mirati; skip grazioso senza compilatore o
sanitizer. Limite onesto: i cicli di riferimenti non vengono raccolti
(test dedicato, documentato).
- Specificare ownership, borrowing o una strategia alternativa prima di promettere memory safety.
- Centralizzare allocazione, riallocazione e rilascio nel runtime.
- Definire la rappresentazione di stringhe, liste e valori opzionali.
- Testare errori di allocazione, lifetime, aliasing e cleanup.
- Usare sanitizer e strumenti di analisi della memoria nella CI dove disponibili.

**Completata quando:** ogni tipo runtime ha una strategia documentata di gestione memoria e i test non mostrano leak o accessi invalidi nei percorsi coperti.

### 0.6 — Funzionalità general purpose ✅ completata (v0.6, generics rimandati)

Moduli `importa "file.dante"` con visibilità `pubblica`/privata e spazio
dei nomi senza prefisso con collisioni controllate; `struttura`,
`enumerazione` (anche con valori) e pattern matching `scegli`/`caso`
esaustivo; `dizionario[K, V]` con lettura `forse`; errori come valori
`esito[T]` con `successo`/`errore` e propagazione `prova`, coerenti con
`forse`/niente null. Ogni funzionalità ha implementazione in interprete,
IR verificata e backend C, documentazione in `SPECIFICA.md`, esempi in
`esempi/` e test positivi/negativi più conformità interprete ↔ nativo.
**Generics definiti dall'utente rimandati con decisione documentata**
(SPECIFICA.md): la roadmap li prevede solo dopo aver stabilizzato i tipi;
il sottoinsieme sicuro disponibile sono i parametrici incorporati
`lista[T]`, `forse T`, `dizionario[K, V]`, `esito[T]`. Da rivedere dopo 0.7.
- Aggiungere moduli e import con regole di visibilità.
- Progettare struct, enum e pattern matching.
- Aggiungere dizionari e generics solo dopo aver stabilizzato il sistema dei tipi.
- Definire gestione degli errori e propagazione.
- Mantenere compatibilità tra interprete, IR e backend.

### 0.7 — Esperienza sviluppatore ✅ completata (v0.8)

CLI stabile a sottocomandi (`controlla|esegui|costruisci|testa|versione|
formatta|analizza|nuovo|installa|lsp|ir`, compatibilità flag 0.6),
formatter idempotente che conserva commenti e semantica, linter italiano
(non usati, irraggiungibile, ombra, nomi), diagnostica strutturata JSON
(`{file, riga, colonna, severita, messaggio, codice}`), LSP su stdio
(diagnostica, hover, completion, documentSymbol; protocollo testato via
JSON-RPC scriptato), debug con simboli `-g` + `#line` verso il sorgente
Dante e traccia interprete `--traccia`. Limiti onesti in SPECIFICA.md:
niente debugger interattivo Dante, LSP minimo senza rename/riferimenti.
- Stabilizzare la CLI: check, run, build, test e informazioni di versione.
- Aggiungere formatter e linter.
- Pubblicare diagnostica strutturata e Language Server Protocol.
- Introdurre debugger e simboli di debug quando il backend li supporta.

### 0.8 — Ecosistema ✅ completata (v0.8)

Libreria standard in `libreria/` (`importa "std/file.dante"` ecc.: file/
filesystem, testo, matematica, collezioni, tempo) coerente interprete ↔
nativo e coperta da conformità; manifesto `dante.toml` (sottoinsieme
TOML) + package manager basilare (`dante nuovo`, `dante installa`,
dipendenze percorso/git bloccate in `dante.blocco` con impronta SHA-256
o commit esatto, test offline con percorso locale e git locale);
tutorial `docs/TUTORIAL.md` con snippet eseguiti dai test; policy di
compatibilità/deprecazione in `docs/COMPATIBILITA.md`. Limiti onesti in
SPECIFICA.md: niente registro pacchetti né risoluzione transitiva,
collezioni tipizzate per elemento finché i generics sono rimandati.
- Libreria standard con I/O, filesystem, collezioni e utilità.
- Manifesto di progetto e package manager con dipendenze bloccate.
- Documentazione, tutorial ed esempi versionati.
- Policy di compatibilità e processo di deprecazione.

### 1.0 — Stabilità ✅ completata (v1.0.0)

Specifica versionata (**specifica 1.0, linguaggio/strumenti 1.0.0**) e
API pubbliche congelate in `docs/API.md` (CLI, superficie linguaggio,
libreria standard, codici diagnostici, formati `dante.toml`/
`dante.blocco`, LSP), policy 1.0 in `docs/COMPATIBILITA.md`. CI
multipiattaforma `.github/workflows/ci.yml`
(ubuntu/macos/windows × Node 20/22: suite completa, formattazione,
esempi, installatori, determinismo release; workflow aggiunto su
GitHub manualmente da Tushi — il push non ha il permesso Workflows —
**prima run il 2026-12-24** rossa su installazione Unix e suite
Windows, fix in 1.0.2, poi **run verde su tutti e 6 i job** lo
stesso giorno: [51561894690](https://github.com/Tushi01/Dante/actions/runs/51561894690); macOS nativo testato, Windows in
CI testa interprete/strumenti con nativo SKIP dichiarato, Windows
nativo NOT TESTED).
Suite di regressione con gate unico `node test/test.js`, conformità
con casi golden a output congelato in `test/conformita/` (interprete
verificato contro i golden anche senza compilatore C). Installazione
riproducibile (`package.json` con comando `dante`, `installa.sh`,
`installa.ps1`) e release deterministiche `rilascio.js` (tar.gz/zip +
`SHA256SUMS`, byte identici a parità di albero). Release firmate:
**infrastruttura non disponibile** in 1.0 (chiave GPG di Tushi, mai
generata da Muse): processo documentato in `docs/RILASCIO.md`,
artefatti non firmati dichiarati. Limiti e funzionalità supportate in
`docs/LIMITI.md`, storia in `CHANGELOG.md`. Audit finale 1.0 ha trovato
e corretto un bug IR (cortocircuito `e`/`o` dopo altri operandi) con
caso di regressione in conformità.
- Specifica del linguaggio versionata e API pubbliche congelate.
- CI multipiattaforma, suite di regressione e test di conformità.
- Installazione riproducibile e release firmate, se infrastruttura disponibile.
- Documentazione completa dei limiti e delle funzionalità supportate.

**Completata quando:** specifica/API congelate e documentate, CI
definita per le tre piattaforme, installazione e artefatti
riproducibili verificati dalla suite, limiti dichiarati. Condizione
chiusa anche in CI: workflow aggiunto su GitHub manualmente da Tushi,
prima run rossa il 2026-12-24, fix 1.0.2 e run verde completa
(6/6 job) lo stesso giorno; macOS nativo testato, Windows nativo
NOT TESTED dichiarato.

### 1.1 — Soundness dei contenitori vuoti ✅ completata (v1.1.0)

Chiusura audit A1 con metavariabili + vincoli: un solo tipo di
contenuto per contenitore vuoto, condiviso da tutti gli alias;
`sconosciuto` eliminato da AST/IR, verificatore IR a uguaglianza di
rappresentazione. Minor con eccezione di compatibilità dichiarata
(`docs/COMPATIBILITA.md`), specifica v1.1, corpus riverificato con
zero rotture misurate. Windows nativo resta NOT TESTED.

## Regole di progetto

- Non dichiarare una funzionalità supportata finché non esistono implementazione, documentazione e test.
- Non dichiarare Dante memory-safe finché il modello di memoria non lo garantisce e verifica.
- Evitare ottimizzazioni premature: prima correttezza e misurazioni, poi prestazioni.
- Non aggiungere un backend LLVM finché IR, runtime e semantica non sono stabili.
- Ogni cambiamento semantico deve aggiornare specifica, test e diagnostica nella stessa modifica.

## Prossimo traguardo concreto

Fasi 0.2–1.0 completate (v1.0.0) mantenendo la suite verde ed
estendendola (conformità interprete ↔ nativo con golden, sanitizer,
strumenti, ecosistema, stabilità/installazione/release inclusi).
La run CI verde completa è arrivata il 2026-12-24 (6/6 job, dopo i
fix 1.0.2 e l'aggiornamento manuale del workflow da parte di Tushi):
NOT TESTED macOS chiuso, resta Windows nativo. Prossimo: rivalutare i
generics definiti dall'utente
e il runtime Win32 (`elenca_cartella`/`crea_cartella` nativi) con
l'uso reale, dentro le garanzie di compatibilità 1.x.

## Dante Systems 2.0 (branch feat/systems-bare-metal, non rilasciato)

M0 audit, M1 test/CI QEMU locale, M2 hardening, M3 backend ELF
W^X, M4 boot/panic, M5 memoria virtuale, M6 driver PCI/ATA, M7
preemption+mutex, M8 ring3/syscall, M9 VFS/FAT32, M10 Dante OS
shell/programmi, M11 tooling/debug, M12 stabilizzazione
fuzz/stress/benchmark/RC locale: audit finale 13 criteri in
docs/SYSTEMS_AUDIT.md, versione proposta Dante 1.3.0-rc.1
(Systems) senza tag/release/merge. Prossimi candidati dichiarati,
non promessi: CI QEMU pushato (permesso workflows), hardware
reale, APIC/virtio, bootloader vero, ownership prototipo,
AArch64/RISC-V.

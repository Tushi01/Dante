# Dante — il codice che parla italiano

Dante è un linguaggio di programmazione pensato in italiano, per chi inizia:
parole chiave corte in italiano, simboli dove sono più chiari, errori spiegati
in italiano umano. Il padre della lingua italiana diventa il padre del codice
italiano. I programmi Dante hanno estensione `.dante`.

```dante
nome = chiedi "Come ti chiami?"
voto = numero(chiedi "Che voto hai preso?")
se voto >= 18 {
    scrivi "Promosso, " + nome + "!"
} altrimenti {
    scrivi "Bocciato, ma non mollare."
}
```

**Versione 1.2.0** (specifica v1.2): API pubbliche congelate dentro la
major 1 ([docs/API.md](docs/API.md)), policy in
[docs/COMPATIBILITA.md](docs/COMPATIBILITA.md), limiti onesti e NOT
TESTED in [docs/LIMITI.md](docs/LIMITI.md), storia in
[CHANGELOG.md](CHANGELOG.md).

## Provalo subito

Apri `playground.html` nel browser: editor con evidenziazione, pulsante
**Esegui**, console ed esempi pronti (ciao mondo, voto, tabellina,
indovina il numero, lista della spesa, fibonacci, forse, persona,
semaforo, dizionario, esito). Nessuna installazione, gira anche su
hardware umile. I moduli (`importa`) funzionano da terminale:
`node dante.js esempi/moduli/principale.dante`.

## Installazione

Serve **Node.js >= 18**. Per compilare in nativo serve anche un
compilatore C (`cc`/`gcc`/`clang`; su Windows la compilazione nativa è
in verifica in CI su questo branch, interprete e strumenti funzionano).

```sh
# Linux/macOS, dal repository o dal tarball di release:
sh installa.sh                # in ~/.local (o --prefisso CARTELLA)
dante versione                # Dante 1.2.0

# Windows (PowerShell), dal repository o dallo zip di release:
# .\installa.ps1              # in %LOCALAPPDATA%\Dante

# Senza installare, dal repository:
node dante.js versione
npm link                      # espone il comando dante (package.json)
```

Artefatti di release riproducibili (tar.gz/zip + `SHA256SUMS`):
`node rilascio.js`, dettagli e firma GPG in
[docs/RILASCIO.md](docs/RILASCIO.md) (release finora non firmate: la
chiave è di Tushi, processo documentato).

## Da terminale

```sh
dante esegui esempi/ciao-mondo.dante   # interprete
dante controlla esempi/voto.dante      # solo sintassi + tipi
dante ir esempi/fibonacci.dante        # IR tipizzata verificata
dante costruisci esempi/spesa.dante    # eseguibile nativo via C
./esempi/spesa
dante esegui esempi/moduli/principale.dante   # moduli e import
dante esegui esempi/libreria/principale.dante # libreria standard
dante formatta --scrivi programma.dante       # formatter
dante analizza programma.dante                # linter italiano
dante nuovo mio-progetto                      # progetto + dante.toml
cd mio-progetto && dante esegui && dante testa
node test/test.js                             # tutta la suite (gate unico)
```

CLI completa: `controlla|esegui|costruisci|testa|versione|formatta|
analizza|nuovo|installa|lsp|ir` (le vecchie flag `--compila/--ir/
--controlla` funzionano ancora). Libreria standard con
`importa "std/file.dante"` (moduli std: file, testo, matematica,
collezioni, tempo, json, csv, processo — argomenti dopo `--`,
ambiente, stderr, codice di uscita, cartella corrente),
progetti con `dante.toml` e dipendenze bloccate in `dante.blocco`,
tutorial in [docs/TUTORIAL.md](docs/TUTORIAL.md).

## Sicuro e compilato

Dante è **staticamente tipizzato e sicuro, stile Rust/Go**: tipi controllati
prima dell'esecuzione, **niente null** (un valore che può mancare è
`forse numero` e va gestito), errori come valori `esito[T]` con
propagazione `prova`, strutture, enumerazioni con pattern matching
`scegli`/`caso`, dizionari e moduli con visibilità `pubblica`, errori in
italiano umano con posizione `file:riga:colonna`. E **compila in nativo**:
frontend modulare → IR tipizzata verificata → backend C → `cc`, con
memoria automatica a conteggio dei riferimenti verificata con sanitizer.

## Stato e limiti

**v1.1.0** (minor con eccezione dichiarata: chiude il buco di soundness A1 `sconosciuto` + aliasing con metavariabili e vincoli, vedi CHANGELOG): tutte le fasi roadmap 0.2–1.0 completate (stabilizzazione,
frontend modulare + IR, backend C, runtime/memoria a conteggio dei
riferimenti, funzionalità general purpose, esperienza sviluppatore,
ecosistema, stabilità con specifica/API congelate, CI multipiattaforma
attiva su GitHub e installazione/release riproducibili). Interprete zero-dipendenze per
il playground, bundle `dante.js` generato da `src/` con
`node costruisci.js`. La suite (`node test/test.js`) include la
**conformità automatica interprete ↔ nativo** con casi golden a output
congelato e i **sanitizer ASan/UBSan/LSan** su Linux; senza compilatore
C le parti native saltano con SKIP dichiarato.

Limiti dichiarati (elenco completo in [docs/LIMITI.md](docs/LIMITI.md)):
generics definiti dall'utente rimandati, niente classi/metodi/rete/
thread, cicli di riferimenti non raccolti, ownership esplicita solo
design futuro, LSP minimo, niente debugger interattivo, niente registro
pacchetti. Piattaforme native verificate: **Linux** e **macOS**
(clang); CI ubuntu/macos/windows in `.github/workflows/ci.yml`
(aggiunto su GitHub manualmente da Tushi, il push non ha il permesso
Workflows) attiva e verde su tutti e 6 i job: per la 1.1.0
[run 51596927063](https://github.com/Tushi01/Dante/actions/runs/51596927063)
e, dopo il merge su main,
[run 51600745035](https://github.com/Tushi01/Dante/actions/runs/51600745035),
il 2026-12-24. Suite completa verde sulle tre piattaforme,
installazione dal checkout verificata su Linux, macOS e Windows,
release deterministica verificata in CI. Su Windows interprete e
strumenti sono testati; la compilazione nativa (runtime Win32 wide
implementato su questo branch) è **in verifica in CI** e non è ancora
dichiarata supportata. **1.2.0 è la versione corrente** (dettagli e
NOT TESTED in [docs/LIMITI.md](docs/LIMITI.md)); processo/Windows e
libreria JSON/CSV sono aggiunte della 1.2.0.
Blocchi con graffe `{ }` come Rust e Go; versatile come Rust: scuola,
app, sistemi (TushiOS), giochi.

**Dante Systems (sperimentale, branch `feat/systems-bare-metal`,
non rilasciato):** profilo freestanding `x86_64-none` e programmi
ring3 `x86_64-utente`, Dante OS modulare in Dante (scheduler
preemptive, memoria virtuale W^X, driver PCI/ATA, VFS/FAT32,
shell seriale, tooling/debug), provato in QEMU da
`node test/sistemi.js`; fuzz/stress/benchmark M12 in
`test/benchmark-sistemi.js` e docs/PERFORMANCE.md. Audit finale e
versione proposta RC (Dante 1.3.0-rc.1 Systems, nessun tag/release)
in [docs/SYSTEMS_AUDIT.md](docs/SYSTEMS_AUDIT.md), limiti e NOT
TESTED (hardware reale, CI QEMU) in [docs/LIMITI.md](docs/LIMITI.md).

Specifica completa in [SPECIFICA.md](SPECIFICA.md), API congelate in
[docs/API.md](docs/API.md), tutorial in
[docs/TUTORIAL.md](docs/TUTORIAL.md), compatibilità in
[docs/COMPATIBILITA.md](docs/COMPATIBILITA.md), limiti in
[docs/LIMITI.md](docs/LIMITI.md), roadmap in
[docs/ROADMAP_TECNICA.md](docs/ROADMAP_TECNICA.md), architettura in
[docs/ARCHITETTURA_COMPILATORE.md](docs/ARCHITETTURA_COMPILATORE.md),
memoria in [docs/MEMORIA.md](docs/MEMORIA.md), rilascio in
[docs/RILASCIO.md](docs/RILASCIO.md).

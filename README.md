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

## Provalo subito

Apri `playground.html` nel browser: editor con evidenziazione, pulsante
**Esegui**, console e 11 esempi pronti (ciao mondo, voto, tabellina,
indovina il numero, lista della spesa, fibonacci, forse, persona,
semaforo, dizionario, esito). Nessuna installazione, gira anche su
hardware umile. I moduli (`importa`) funzionano da terminale:
`node dante.js esempi/moduli/principale.dante`.

## Da terminale

```sh
node dante.js esegui esempi/ciao-mondo.dante # interprete
node dante.js controlla esempi/voto.dante    # solo sintassi + tipi
node dante.js ir esempi/fibonacci.dante      # IR tipizzata verificata
node dante.js costruisci esempi/spesa.dante  # eseguibile nativo via C
./esempi/spesa
node dante.js esegui esempi/moduli/principale.dante   # moduli e import
node dante.js esegui esempi/libreria/principale.dante # libreria standard
node dante.js formatta --scrivi programma.dante       # formatter
node dante.js analizza programma.dante                # linter italiano
node dante.js nuovo mio-progetto                      # progetto + dante.toml
node test/test.js                                     # tutta la suite
```

CLI completa: `controlla|esegui|costruisci|testa|versione|formatta|
analizza|nuovo|installa|lsp|ir` (le vecchie flag `--compila/--ir/
--controlla` funzionano ancora). Libreria standard con
`importa "std/file.dante"` (file, testo, matematica, collezioni, tempo),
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

## Stato

**v0.8**: fasi roadmap 0.2 (stabilizzazione), 0.3 (frontend modulare in
`src/`, IR tipizzata con verificatore e stampante), 0.4 (backend C
completo, ABI in `docs/ABI.md`), 0.5 (runtime e memoria: conteggio dei
riferimenti, allocazione centralizzata, sanitizer in `test/memoria.js`,
strategia e limiti in `docs/MEMORIA.md`), 0.6 (moduli/import con
visibilità, strutture, enumerazioni, pattern matching, dizionari,
`esito`/`prova`; generics definiti dall'utente rimandati con decisione
documentata in SPECIFICA.md), 0.7 (CLI stabile a sottocomandi, formatter
idempotente, linter italiano, diagnostica JSON, LSP su stdio, debug
`-g`/`#line` + `--traccia`) e 0.8 (libreria standard `std/` interprete +
nativo, progetti `dante.toml` con dipendenze percorso/git bloccate in
`dante.blocco`, tutorial testato, policy di compatibilità) completate. Interprete zero-dipendenze per
il playground, bundle `dante.js` generato da `src/` con
`node costruisci.js`. La suite (`node test/test.js`) include la
**conformità automatica interprete ↔ nativo** e i **sanitizer
ASan/UBSan/LSan** su tutti i programmi di conformità.
Piattaforma nativa verificata: Linux; macOS/Windows **NOT TESTED**.
Blocchi con graffe `{ }` come Rust e Go; ownership via di mezzo: sicurezza
automatica di base (conteggio dei riferimenti), ownership esplicita
opt-in solo dove serviranno prestazioni vere (design futuro, non
implementata; i cicli di riferimenti non vengono raccolti).
Versatile come Rust: scuola, app, sistemi (TushiOS), giochi.

Specifica completa in [SPECIFICA.md](SPECIFICA.md), tutorial in
[docs/TUTORIAL.md](docs/TUTORIAL.md), compatibilità in
[docs/COMPATIBILITA.md](docs/COMPATIBILITA.md), roadmap in
[docs/ROADMAP_TECNICA.md](docs/ROADMAP_TECNICA.md), architettura in
[docs/ARCHITETTURA_COMPILATORE.md](docs/ARCHITETTURA_COMPILATORE.md),
memoria in [docs/MEMORIA.md](docs/MEMORIA.md).

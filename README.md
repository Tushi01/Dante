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
**Esegui**, console e 7 esempi pronti (ciao mondo, voto, tabellina, indovina
il numero, lista della spesa, fibonacci, forse). Nessuna installazione, gira
anche su hardware umile.

## Da terminale

```sh
node dante.js esempi/ciao-mondo.dante        # esegui (interprete)
node dante.js --controlla esempi/voto.dante  # solo sintassi + tipi
node dante.js --ir esempi/fibonacci.dante    # IR tipizzata verificata
node dante.js --compila esempi/spesa.dante   # eseguibile nativo via C
./esempi/spesa
node test/test.js                            # tutti i test + conformità
```

## Sicuro e compilato

Dante è **staticamente tipizzato e sicuro, stile Rust/Go**: tipi controllati
prima dell'esecuzione, **niente null** (un valore che può mancare è
`forse numero` e va gestito), errori in italiano umano con posizione
`file:riga:colonna`. E **compila in nativo**: frontend modulare → IR
tipizzata verificata → backend C (liste incluse) → `cc`, veloce come Go.

## Stato

**v0.4**: fasi roadmap 0.2 (stabilizzazione: specifica completa, semantica
coerente), 0.3 (frontend modulare in `src/`, IR tipizzata con verificatore
e stampante) e 0.4 (backend C completo, ABI documentata in `docs/ABI.md`)
completate. Interprete zero-dipendenze per il playground, bundle `dante.js`
generato da `src/` con `node costruisci.js`. La suite (`node test/test.js`)
include la **conformità automatica interprete ↔ nativo**: gli stessi
programmi (esempi inclusi) devono dare stesso stdout, stderr ed exit code.
Piattaforma nativa verificata: Linux; macOS/Windows **NOT TESTED**.
Blocchi con graffe `{ }` come Rust e Go; ownership via di mezzo: sicurezza
automatica di base, ownership solo dove servono prestazioni vere (runtime e
memoria sono la fase 0.5; Dante non è ancora dichiarato memory-safe).
Versatile come Rust: scuola, app, sistemi (TushiOS), giochi.

Specifica completa in [SPECIFICA.md](SPECIFICA.md), roadmap in
[docs/ROADMAP_TECNICA.md](docs/ROADMAP_TECNICA.md), architettura in
[docs/ARCHITETTURA_COMPILATORE.md](docs/ARCHITETTURA_COMPILATORE.md).

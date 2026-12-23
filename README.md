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
**Esegui**, console e 6 esempi pronti (ciao mondo, voto, tabellina, indovina
il numero, lista della spesa, fibonacci). Nessuna installazione, gira anche
su hardware umile.

## Da terminale

```sh
node dante.js esempi/ciao-mondo.dante
node test/test.js
```

## Sicuro e compilato

Dante è **staticamente tipizzato e sicuro, stile Rust/Go**: tipi controllati
prima dell'esecuzione, **niente null** (un valore che può mancare è
`forse numero` e va gestito), errori in italiano umano. E **compila in
nativo**: il prototipo traduce in C e compila con gcc, veloce come Go.

```sh
node dante.js --compila esempi/fibonacci.dante
./fibonacci
```

## Stato

Prototipo funzionante: interprete leggero per il playground (zero dipendenze),
controllore dei tipi statico, compilatore Dante→C per un sottoinsieme del
linguaggio, 40 test verdi. Blocchi con graffe `{ }` come Rust e Go;
ownership via di mezzo: sicurezza automatica di base, ownership solo
dove servono prestazioni vere (vedi SPECIFICA.md). Versatile come Rust: scuola, app, sistemi
(TushiOS), giochi — non una nicchia sola.

Specifica completa in [SPECIFICA.md](SPECIFICA.md).

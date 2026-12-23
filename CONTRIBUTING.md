# Contribuire a Dante

Grazie per l'interesse! Dante è un linguaggio di programmazione italiano,
staticamente tipizzato e sicuro, con filosofia stile Rust: versatile,
veloce, niente null.

## Principi

- **Italiano tecnico, parole chiave corte**: `se`, `altrimenti`, `mentre`,
  `funzione`, `scrivi`, `chiedi`. Simboli dove sono più chiari.
- **Errori in italiano umano**, sempre con numero di riga e spiegazione.
- **Sicurezza prima**: tipi statici, `forse` invece di null, ownership via
  di mezzo (sicurezza automatica di base, ownership solo dove serve).
- **Leggero**: zero dipendenze, gira anche su hardware umile.

## Sviluppo

```sh
node dante.js esempi/ciao-mondo.dante   # esegui un esempio
node test/test.js                       # tutti i test
node dante.js --compila esempi/fibonacci.dante
python3 costruisci-playground.py        # rigenera playground.html
```

Ogni modifica al linguaggio deve arrivare con test in `test/test.js` e,
se cambia la sintassi, con esempi aggiornati in `esempi/` e specifica
aggiornata in `SPECIFICA.md`.

## Roadmap

- Classi e dizionari
- Moduli e libreria standard (file, rete)
- Liste nel backend nativo
- Backend LLVM valutato in crescita
- Scripting per TushiOS

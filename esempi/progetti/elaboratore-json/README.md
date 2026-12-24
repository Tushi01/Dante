# Elaboratore JSON

Legge una lista JSON di vendite (`prodotto`, `categoria`, `quantita`,
`prezzo`), valida la forma di ogni voce, aggrega pezzi e ricavo per
categoria in dizionari e serializza il riepilogo con
`std/json.dante`.

```sh
dante esegui esempi/progetti/elaboratore-json/principale.dante -- \
  esempi/progetti/elaboratore-json/dati/vendite.json
# {"vendite":4,"categorie":{"cancelleria":{"pezzi":5,"ricavo":12.5},...},"totale":...}

dante esegui esempi/progetti/elaboratore-json/principale.dante -- \
  esempi/progetti/elaboratore-json/dati/vendite.json riepilogo.json
```

JSON non valido, forma sbagliata o file illeggibile: messaggio su
stderr e codice di uscita 1. Numero di argomenti sbagliato: uso su
stderr e codice 2.

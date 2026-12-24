# Strumento CSV

Legge un CSV di spese con intestazioni
(`data,categoria,descrizione,importo`) usando `csv_con_intestazioni`
di `std/csv.dante`, filtra per categoria e importo minimo e scrive il
CSV risultante su stdout con `serializza_csv`. Il conteggio e il
totale filtrato vanno su stderr, così stdout si può reindirizzare in
un file.

```sh
dante esegui esempi/progetti/strumento-csv/principale.dante -- \
  esempi/progetti/strumento-csv/dati/spese.csv casa 10 > filtrate.csv
```

CSV non valido, intestazioni sbagliate o importo non numerico:
messaggio su stderr e codice 1 (2 per uso e soglia non numerica).

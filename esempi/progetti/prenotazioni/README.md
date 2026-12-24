# Prenotazioni

Applicazione con modulo proprio (`modello.dante`: struttura
`Prenotazione`, enumerazione `Stato`, conversioni), collezioni e
dizionari: legge righe `sala;nome;posti;stato`, raggruppa per sala,
conta gli stati, calcola i posti occupati rispetto alla capienza e
cerca una prenotazione per nome restituendo un `forse Prenotazione`.

```sh
dante esegui esempi/progetti/prenotazioni/principale.dante -- \
  esempi/progetti/prenotazioni/dati/prenotazioni.txt Ada
```

Riga malformata, sala o stato sconosciuti, posti non interi positivi:
messaggio con il numero di riga su stderr e codice 1. Solo le
prenotazioni confermate occupano posti.

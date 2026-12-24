# Gestore file/cartelle

Quattro comandi su `std/file.dante`, con errori come valori `esito`
gestiti fino a stderr e codice di uscita:

```sh
dante esegui esempi/progetti/gestore-file/principale.dante -- elenca dati
dante esegui esempi/progetti/gestore-file/principale.dante -- crea-cartella archivio
dante esegui esempi/progetti/gestore-file/principale.dante -- copia dati/origine.txt copia.txt
dante esegui esempi/progetti/gestore-file/principale.dante -- sposta copia.txt archivio/copia.txt
```

`sposta` è composto da lettura, scrittura e rimozione: l'originale
viene rimosso solo dopo che la copia è riuscita. Comando o numero di
argomenti sbagliato: uso su stderr e codice 2; errore di file:
messaggio su stderr e codice 1.

# Report CLI

Conta righe, parole e caratteri dei file passati come argomenti e
scrive un report su file. Mostra argomenti, ambiente, stderr e codici
di uscita (`std/processo.dante`) con lettura/scrittura file
(`std/file.dante`).

```sh
dante esegui esempi/progetti/report-cli/principale.dante -- \
  esempi/progetti/report-cli/dati/note.txt \
  esempi/progetti/report-cli/dati/elenco.txt
REPORT_TITOLO="Report settimanale" REPORT_USCITA=uscita.txt \
  dante esegui esempi/progetti/report-cli/principale.dante -- \
  esempi/progetti/report-cli/dati/note.txt
```

Senza argomenti stampa l'uso su stderr ed esce con codice 2; un file
illeggibile è un errore su stderr con codice 1 e nessun report viene
scritto. Senza variabili d'ambiente il titolo è `Report` e l'uscita è
`report.txt` nella cartella corrente.

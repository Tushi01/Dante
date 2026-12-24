# Casi di conformità (golden)

Ogni `NN-nome.dante` ha un `NN-nome.atteso.txt` con lo stdout esatto
atteso (e, per i programmi che devono fallire, un `NN-nome.stderr.txt`
con lo stderr esatto e codice di uscita 1). Il runner `../conformita.js`
verifica che **interprete e programma nativo** producano entrambi
esattamente quel risultato: senza compilatore C verifica l'interprete
contro il golden e salta la parte nativa (SKIP dichiarato).

Gli altri casi di conformità (programmi inline + esempi veri) sono in
`../conformita.js`: lì l'atteso è l'output dell'interprete, confrontato
con stdout/stderr/codice del nativo. Aggiungi un caso golden qui quando
il comportamento deve restare congelato anche se l'interprete cambia.

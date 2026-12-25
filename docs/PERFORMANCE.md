# Performance di Dante (B8, 2026-12-24)

Benchmark riproducibile: `node test/benchmark.js [--ripetizioni N]
[--solo filtro]` (fuori dalla suite obbligatoria: la versione "prima"
a 50k ci mette minuti). Ogni caso gira in interprete e in nativo
(`cc -O2`), mediana di 3 ripetizioni, output dei due motori verificato
identico. Macchina di misura: VM condivisa (carico parallelo variabile,
quindi i tempi piccoli oscillano anche di 2-3x tra esecuzioni: contano
gli ordini di grandezza, non i decimali), Node v24.22.1, cc 13.3.0.

Note di misura: "ricerca" include la costruzione del dizionario (in
Dante non c'e' un cronometro sub-secondo per isolare le fasi) con piu'
giri di ricerca; "ordina" ripete l'ordinamento dentro il programma e
riporta il tempo per singolo ordinamento (la costruzione della lista
resta inclusa e a 50k domina il "dopo"); concatenazione e'
`s = s + "x"` in ciclo.

## Prima -> dopo (ms, mediana di 3)

"Prima" = base `audit/1.1.1-consolidation` (dizionario lineare,
insertion sort, `unisci` con `strcat` in ciclo). "Dopo" = indice hash
dizionario, merge sort stabile, `unisci` lineare. L'interprete usava
gia' `Map` e `Array.sort` stabile: le sue colonne sono il riferimento
di confronto, non un'ottimizzazione.

| caso | interprete prima | interprete dopo | nativo prima | nativo dopo |
|---|---:|---:|---:|---:|
| dizionario testo inserimento 1000 | 2.36 | 4.51 | 7.00 | 3.04 |
| dizionario testo ricerca x20 1000 (con costruzione) | 9.75 | 26.88 | 100.17 | 7.60 |
| dizionario numero inserimento 1000 | 0.98 | 1.29 | 4.84 | 2.32 |
| dizionario numero ricerca x20 1000 (con costruzione) | 6.13 | 6.38 | 62.53 | 5.96 |
| ordina numeri inversi 1000 (per ordinamento) | 0.08 | 0.13 | 0.62 | 0.06 |
| ordina testi 1000 (per ordinamento) | 0.33 | 0.34 | 10.76 | 1.27 |
| testo concatenazione 1000 | 0.46 | 0.88 | 2.01 | 2.69 |
| testo unisci 1000 | 1.41 | 1.58 | 1.91 | 2.74 |
| lista aggiungi 1000 | 0.86 | 0.78 | 1.68 | 1.62 |
| dizionario testo inserimento 10000 | 9.11 | 25.43 | 411.05 | 14.12 |
| dizionario testo ricerca x5 10000 (con costruzione) | 20.87 | 75.35 | 2608.18 | 87.86 |
| dizionario numero inserimento 10000 | 3.89 | 7.57 | 271.13 | 3.39 |
| dizionario numero ricerca x5 10000 (con costruzione) | 17.01 | 18.86 | 1674.98 | 12.06 |
| ordina numeri inversi 10000 (per ordinamento) | 1.00 | 0.95 | 57.33 | 0.77 |
| ordina testi 10000 (per ordinamento) | 4.29 | 19.44 | 1110.69 | 18.03 |
| testo concatenazione 10000 | 2.38 | 2.35 | 4.36 | 4.40 |
| testo unisci 10000 | 4.93 | 4.46 | 12.35 | 4.85 |
| lista aggiungi 10000 | 3.23 | 2.92 | 2.28 | 2.23 |
| dizionario testo inserimento 50000 | 37.31 | 101.75 | 13720.37 | 183.13 |
| dizionario testo ricerca x2 50000 (con costruzione) | 99.48 | 174.03 | 48182.22 | 296.07 |
| dizionario numero inserimento 50000 | 24.80 | 15.94 | 9385.74 | 10.88 |
| dizionario numero ricerca x2 50000 (con costruzione) | 78.11 | 96.97 | 27386.78 | 78.74 |
| ordina numeri inversi 50000 (per ordinamento) | 31.52 | 17.30 | 1926.81 | 10.18 |
| ordina testi 50000 (per ordinamento) | 76.22 | 117.89 | 41158.22 | 219.88 |
| testo concatenazione 50000 | 67.20 | 27.45 | 95.97 | 97.37 |
| testo unisci 50000 | 22.69 | 77.97 | 490.80 | 19.85 |
| lista aggiungi 50000 | 14.29 | 25.89 | 4.85 | 6.39 |
| avvio interprete (processo node + CLI) | 191.12 | 188.74 | - | - |
| avvio nativo (processo) | - | - | 1.74 | 1.99 |
| compilazione generaC (Dante->C) | 0.41 | 0.35 | - | - |
| compilazione cc -O2 (C->nativo) | - | - | 681.25 | 790.80 |

## Lettura onesta

- Dizionario nativo 50k chiavi testo: inserimento 13,7 s -> 0,18 s,
  ricerca (con costruzione) 48,2 s -> 0,30 s. Chiavi numero:
  inserimento 9,4 s -> 11 ms. Il residuo testo e' soprattutto
  costruire le chiavi (`"chiave-" + testo(i)`), non la tabella.
- `ordina` 50k: numeri inversi 1,93 s -> 10 ms, testi 41,2 s ->
  0,22 s (costruzione lista inclusa). Stabile in entrambi i motori,
  `NaN` per ultimo.
- `unisci` 50k pezzi: 491 ms -> 20 ms (`strcat` in ciclo era
  quadratico sulla lunghezza totale).
- Concatenazione in ciclo resta quadratica per costruzione (testi
  immutabili, ogni `+` copia): 50k `s = s + "x"` ~97 ms nativi prima
  e dopo. Per costruire testi grandi usare `unisci` su una lista.
- `aggiungi`, avvio (interprete ~190 ms di processo Node+CLI, nativo
  ~2 ms) e compilazione (`generaC` <1 ms sul programma rappresentativo,
  `cc -O2` ~0,7 s, dominato dal runtime C incluso in ogni programma)
  non cambiano in modo misurabile.
- `rimuovi` su dizionario resta O(n) (scorrimento per l'ordine di
  inserimento + ricostruzione indice): rimuovere molte chiavi da un
  dizionario grande resta quadratico nel numero di rimozioni.

## Revisione B/C: `per carattere in testo` lineare (2026-12-24)

L'abbassamento IR di `per c in testo` usava `lunghezza(testo)` +
`testo[indice]` a ogni giro: entrambe riscansionano il testo UTF-8
da capo, quindi O(n^2) nel nativo (l'interprete materializzava già
`[...testo]` una volta). Ora l'IR emette l'operazione `caratteri`
(testo -> `lista[testo]`, un solo passaggio, fotografia all'inizio:
il testo è immutabile e la lista interna non è osservabile) e il
ciclo itera su quella, come per le chiavi di dizionario. Misure
sulla stessa VM, programma JSON `{"dati":"aaa…"}` con
`analizza_json` + `serializza_json` (prima/dopo, singola esecuzione
nativa; benchmark `--solo` per il dopo, mediana di 3):

| caso | interprete ms | nativo prima ms | nativo dopo ms |
|---|---:|---:|---:|
| json analizza+serializza 32000 | ~320 | 10948 | 37 |
| json analizza+serializza 100000 | ~700 | 115993 | 118 |
| testo per carattere 32000 | 34 | — | 15 |
| testo per carattere 100000 | 57 | — | 37 |
| csv analizza+serializza 5000 righe (~44 KB) | 197 | — | 83 |

Costi del testo che restano dichiarati: `lunghezza(testo)` è O(n)
(conta i punti di codice) e `testo[i]` è O(i) (scansione dall'inizio
fino al carattere i-esimo): un ciclo utente `mentre i < lunghezza(t)
{ t[i] }` resta quindi quadratico per costruzione — per scorrere un
testo usare `per carattere in testo`, che è lineare. La
concatenazione in ciclo resta quadratica (vedi sopra): per testi
grandi `unisci`.

## Dante Systems M12 (2026-12-25)

Benchmark riproducibile: `node test/benchmark-sistemi.js
[--ripetizioni N]` (fuori dalla suite obbligatoria). Metodo:
mediana di 3 ripetizioni, tempi host wall-clock, QEMU 8.2.2 TCG
senza KVM, seriale stdio/socket, timestamp per riga per le fasi
kernel (`esempi/sistemi/benchmark.dante`), checksum FAT32
verificato. Ambiente: VM condivisa AMD EPYC 9D25 (4 vCPU),
Node v24.22.1, clang 23.1.8. I tempi piccoli oscillano su VM
condivisa: ordini di grandezza, non decimali. Nessuna
ottimizzazione e stata fatta in M12 sulla base di queste misure
(stabilizzazione: prima misura, poi eventuale ottimizzazione
motivata in una milestone successiva).

| caso | mediana | nota |
|---|---:|---|
| build kernel seriale | 361,6 ms | ELF 28952 byte, boot 21048 byte |
| build kernel Dante OS | 2171,3 ms | ELF 154832 byte, boot 127564 byte |
| build kernel stress | 1423,8 ms | ELF 101248 byte, boot 78408 byte |
| boot Dante OS a prompt (+esci) | 452,6 ms | limite superiore: processo python e avvio QEMU inclusi |
| syscall flood 200k tick + 1000 scrivi | 224,5 ms | boot incluso: <= 1,12 us/syscall limite superiore |
| context switch cedi x100000 | 57,0 ms | 150003 switch contati (idle incluso): 0,38 us/switch |
| frame alloca+libera x20000 | 2,2 ms | 0,11 us/ciclo |
| lettura FAT32 4x512 KiB byte per byte VFS | 614,7 ms | 3,25 MiB/s, checksum esatto |
| stress M12 totale | 1687,5 ms | 8 task, frame, FAT32 512 KiB + 200 file |

Preemption: quanto configurabile in tick PIT (Dante OS 2 tick a
100 Hz, stress 1 tick a 1000 Hz); la prova M12 asserisce
preemption >= 40 con 8 task busy che avanzano tutti, il costo
per switch e quello cooperativo sopra (stesso frame/switch).
Lettura FAT32 byte-per-byte via VFS e il percorso reale della
shell/syscall: 3,25 MiB/s in TCG e il limite dichiarato attuale,
un percorso a blocchi sarebbe un'ottimizzazione da misurare
prima/dopo, non fatta in M12.

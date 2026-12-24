# Memoria e runtime di Dante (0.5)

Questo documento specifica la strategia di memoria **prima** di qualsiasi
promessa di sicurezza: cosa è garantito, come, e cosa non lo è.

## Strategia scelta: ownership via di mezzo

Dante adotta la via di mezzo decisa da Tushi:

- **Sicurezza automatica di base**: il programmatore non alloca, non libera
  e non dichiara ownership. Nel runtime nativo (backend C) i valori heap
  sono gestiti con **conteggio dei riferimenti** (reference counting)
  deterministico: un oggetto viene liberato appena l'ultimo riferimento
  sparisce, senza pause di garbage collector.
- **Ownership esplicita opt-in in futuro**: dove serviranno prestazioni
  vere (es. TushiOS, giochi) si potrà aggiungere una forma esplicita di
  ownership/borrowing che eviti il conteggio. **Non è implementata** in
  questa versione: è una direzione di design, non una funzionalità.
- Nell'interprete (playground, sviluppo) la memoria è quella del garbage
  collector JavaScript; la semantica osservabile è la stessa.

## Rappresentazione dei valori (nativo)

Ogni valore Dante è una struct `DanteValore` passata per valore (ABI in
`docs/ABI.md`): `numero` e `booleano` vivono inline; `testo`, `lista`,
`forse` presente, `dizionario`, `struttura`, `enumerazione` ed `esito`
puntano a un `DanteOggetto` heap con contatore dei riferimenti.
`forse` assente (`niente`) è un puntatore nullo con tag `FORSE`: non
esiste un null utilizzabile dal programmatore.

| Tipo | Rappresentazione heap | Mutabilità |
|---|---|---|
| `testo` | buffer UTF-8 NUL-terminato | immutabile (`+` crea un testo nuovo) |
| `lista[T]` | array dinamico di `DanteValore`, crescita ×2 | condivisa tra alias, `aggiungi`/assegnazione a indice |
| `dizionario[K, V]` | coppie chiave/valore in ordine di inserimento; indice hash chiave→posizione oltre 16 chiavi (tabella aperta, rehash a carico 0.7, seme per dizionario) | condiviso tra alias |
| `struttura` | array di campi + nomi statici | condivisa tra alias, campi riassegnabili |
| `enumerazione` | indice variante + array dei valori portati | immutabile |
| `forse T` | contenitore con il valore presente, o puntatore nullo | immutabile |
| `esito[T]` | contenitore con flag riuscito + valore/messaggio | immutabile |

## Regole di proprietà nel codice generato

La convenzione è meccanica e verificabile nella IR/backend:

- Ogni temporaneo IR, slot locale/globale, parametro e campo/elemento
  contenuto in un contenitore **possiede un riferimento**.
- Chi copia un valore lo **ritiene** (`dante_ritieni`): lettura di slot,
  copia, passaggio a contenitore, campo, chiave, variante, `forse`/`esito`.
- Chi sovrascrive **rilascia** il vecchio valore (`dante_assegna_slot`,
  `dante_imposta_campo/chiave/indice`): prima ritiene il nuovo, poi
  rilascia il vecchio, così l'auto-assegnazione (`x = x`) è sicura.
- I temporanei IR vivono in un solo blocco: il backend li rilascia dopo
  l'ultimo uso nel blocco; i risultati inutilizzati si rilasciano subito.
- Gli slot locali (parametri inclusi) si rilasciano a ogni `restituisci`
  e a ogni propagazione `prova`, insieme ai temporanei del blocco vivi
  attraverso la `prova` (il cui ultimo uso è dopo di essa); gli slot
  globali e locali del programma principale si rilasciano alla fine. Il
  valore restituito trasferisce la proprietà al chiamante.
- Le operazioni del runtime prendono gli operandi **in prestito** e
  restituiscono un riferimento posseduto dal chiamante, salvo
  `dante_como_forse`, che prende possesso del suo argomento.

## Allocazione centralizzata e fallimenti

Tutte le allocazioni passano da `dante_alloc` / `dante_alloc_array` /
`dante_rialloca` / `dante_rialloca_array` e tutti i rilasci da
`dante_libera` / `dante_rilascia`: nel C generato `malloc`/`realloc`/`free`
compaiono solo dentro queste funzioni (verificato da `test/memoria.js`).
Le dimensioni degli array sono controllate contro l'overflow di `size_t`
prima di allocare; la crescita dei contenitori controlla l'overflow del
raddoppio.

Se un'allocazione fallisce, il programma stampa `Errore: memoria
esaurita` su stderr ed esce con codice 1, dopo aver liberato i blocchi
registrati (registro interno dei blocchi vivi, usato solo per l'uscita
pulita in caso di errore fatale). Lo stesso vale per gli altri errori
runtime (divisione per zero, indice fuori lista, chiave assente, ...).

Ganci di test (variabili d'ambiente, non parte del linguaggio):

- `DANTE_LIMITE_ALLOCAZIONI=N`: l'allocazione numero N+1 fallisce, per
  verificare ogni punto di fallimento.
- `DANTE_STATISTICHE_MEMORIA=1`: a fine programma stampa su stderr
  `allocazioni vive: N` (0 se il conteggio ha liberato tutto).

## Verifica: sanitizer

`test/memoria.js` (incluso in `node test/test.js`):

- compila **tutti i programmi di conformità** più programmi mirati
  (aliasing, lifetime, cleanup con `salta`/`fermati`, ritorni anticipati,
  propagazione `prova`, sovrascritture) con
  `-fsanitize=address,undefined -fno-sanitize-recover=all` e
  `-DDANTE_VERIFICA_MEMORIA`, che spegne il registro dei blocchi così
  LeakSanitizer vede i leak veri del conteggio dei riferimenti;
- confronta stdout, stderr e codice di uscita con l'interprete e rifiuta
  qualsiasi report ASan/UBSan/LSan;
- fa fallire l'allocazione a ogni limite da 0 a 60 su un programma che
  usa strutture, enumerazioni, dizionari ed esiti e su uno che usa la
  libreria standard con file e `chiedi`: esito atteso è sempre
  successo oppure `Errore: memoria esaurita` con codice 1, mai un crash;
- verifica `allocazioni vive: 0` a fine programma nella build normale;
- se compilatore o sanitizer non sono disponibili, salta con un messaggio
  chiaro (SKIP), senza fingere una verifica.

## Limiti onesti

- **Cicli di riferimenti**: il conteggio non li raccoglie. Una struttura
  che contiene se stessa via `lista`/`dizionario` (es.
  `aggiungi(n.figli, n)`) resta allocata fino a fine processo
  (`allocazioni vive > 0`, verificato da un test dedicato). La stampa ha
  un limite di profondità (100) e l'uguaglianza di enumerazioni/esiti è
  iterativa con coppie visitate (a qualunque profondità, cicli compresi):
  nessuna delle due gira per sempre, ma la memoria del ciclo non viene
  recuperata. Un raccoglitore
  di cicli è lavoro futuro, non promesso.
- **Strutture molto profonde**: il rilascio è iterativo (worklist
  esplicita), quindi catene di centinaia di migliaia di nodi si liberano
  senza usare lo stack C; la stampa è ricorsiva con limite di profondità
  100, l'uguaglianza di enumerazioni/esiti è iterativa con coppie visitate
  e senza limite di profondità. Le chiamate di funzione sono limitate a 1000.
  Resta il limite di memoria fisica: costruire la struttura profonda
  richiede comunque la sua memoria, e la worklist di rilascio cresce su
  heap quando molti oggetti sono pendenti insieme (contenitori larghi).
- **Nessuna concorrenza**: il conteggio non è atomico; Dante non ha
  thread in questa versione.
- **Dizionario**: ricerca/inserimento O(1) ammortizzati oltre 16 chiavi
  (indice hash, B8; sotto la soglia ricerca lineare, nessuna allocazione
  extra). `rimuovi` resta O(n): scorrimento per preservare l'ordine di
  inserimento più ricostruzione dell'indice. `ordina_numeri/testi` è un
  merge sort stabile O(n log n) con buffer ausiliario O(n) nel nativo
  (l'interprete usa `Map` e `Array.sort`, già hash/stabile). Misure in
  `docs/PERFORMANCE.md`, benchmark riproducibile in `test/benchmark.js`
  (fuori dalla suite obbligatoria).
- Dante dichiara sicurezza di memoria **automatica nei percorsi coperti
  dai test con sanitizer**, non una prova formale: niente use-after-free,
  double-free o leak in quei percorsi, verificati a ogni esecuzione della
  suite. L'ownership esplicita opt-in resta design futuro.

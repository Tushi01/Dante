# Specifica di Dante (v0.4)

Dante è un linguaggio general purpose con sintassi in italiano tecnico:
parole chiave corte, blocchi con graffe `{ }` come Rust e Go, tipizzazione
statica sicura, niente null (`forse`/`niente`), compilazione nativa via C.
Questa specifica descrive **solo** ciò che è implementato e testato
(interprete, IR e backend C hanno la stessa semantica: la suite di
conformità in `test/conformita.js` li confronta programma per programma).

Stato roadmap: **0.2 stabilizzazione, 0.3 frontend modulare e IR,
0.4 backend nativo completate** (vedi `docs/ROADMAP_TECNICA.md`).
Piattaforma nativa verificata: **Linux** (cc/gcc). macOS e Windows:
**NOT TESTED** (vedi sotto).

## Grammatica

```ebnf
programma     := { istruzione }
istruzione    := "scrivi" espressione { "," espressione }
               | "se" espressione blocco
                 { "altrimenti" "se" espressione blocco }
                 [ "altrimenti" blocco ]
               | "mentre" espressione blocco
               | "ripeti" espressione "volte" blocco
               | "per" NOME "in" espressione blocco
               | "funzione" NOME "(" [ parametro { "," parametro } ] ")"
                 [ "->" tipo ] blocco
               | "restituisci" [ espressione ]
               | "salta" | "fermati"
               | NOME [ ":" tipo ] ("=" | "+=" | "-=" | "*=" | "/=") espressione
               | espressione
parametro     := NOME [ ":" tipo ]
blocco        := "{" { istruzione } "}"
tipo          := "numero" | "testo" | "booleano" | "niente"
               | "lista" "[" tipo "]" | "forse" tipo   (* forse niente è vietato *)
espressione   := o_logico
o_logico      := e_logico { "o" e_logico }
e_logico      := confronto { "e" confronto }
confronto     := addizione { ("=="|"!="|">"|"<"|">="|"<=") addizione }
addizione     := moltiplicazione { ("+"|"-") moltiplicazione }
moltiplicazione := unaria { ("*"|"/"|"%") unaria }
unaria        := ("-" | "non") unaria | postfissa
postfissa     := primaria { "[" espressione "]" | "(" [ argomenti ] ")" }
primaria      := NUMERO | TESTO | "vero" | "falso" | "niente" | NOME
               | "chiedi" [ TESTO ] | "(" espressione ")"
               | "[" [ espressione { "," espressione } ] "]"
```

- Le istruzioni finiscono a fine riga o con `;` opzionale; davanti a `}`
  il separatore non serve. L'indentazione è solo estetica.
- Commenti con `#` fino a fine riga.
- Letterali numero: cifre con parte decimale opzionale (`12`, `12.5`);
  niente notazione esponenziale nel sorgente (`numero("1e3")` la accetta).
- Letterali testo: virgolette doppie, escape `\n`, `\t`, `\\`, `\"`
  (un `\x` sconosciuto vale `x`). Un testo non può andare a capo.
- Nomi: lettere (anche accentate), cifre e `_`, non iniziano con cifra.
  Parole chiave: `se altrimenti mentre ripeti volte per in funzione
  restituisci scrivi chiedi vero falso niente forse e o non salta fermati`.
  Nomi riservati (non dichiarabili): `lunghezza aggiungi numero testo
  casuale arrotonda oppure booleano lista`.

### Precedenza degli operatori (dalla più debole)

| Livello | Operatori | Associatività |
|---|---|---|
| 1 | `o` | sinistra |
| 2 | `e` | sinistra |
| 3 | `== != > < >= <=` | sinistra (ma `1 < 2 < 3` è errore di tipo) |
| 4 | `+ -` | sinistra |
| 5 | `* / %` | sinistra |
| 6 | `-x`, `non x` (unari) | destra |
| 7 | indice `x[i]`, chiamata `f(...)` | sinistra |

`e`/`o` sono a **cortocircuito**: la destra si valuta solo se serve.
Gli argomenti e gli operandi si valutano da sinistra a destra.

## Tipi

`numero` (doppia precisione, interi e decimali), `testo` (Unicode),
`booleano` (`vero`/`falso`), `lista[T]`, `forse T`, `niente`.
Il controllo dei tipi è statico e avviene prima dell'esecuzione, identico
per interprete e compilatore.

- Una variabile prende il tipo dal primo valore assegnato, o dall'annotazione
  (`voto: numero = 24`). Riassegnarla con un altro tipo è un errore.
- Parametro senza annotazione = `numero`. Funzione senza `-> tipo`:
  restituisce `numero` se ha un `restituisci` con valore, altrimenti
  `niente`. Per altri tipi l'annotazione è obbligatoria e dichiarata.
- Una funzione che restituisce un valore deve restituirlo in **tutti** i
  rami (`se`/`altrimenti` completi o `restituisci` finale), altrimenti è
  un errore statico.
- Le liste hanno un solo tipo di elemento: `[1, "due"]` è un errore;
  `[1, niente]` è `lista[forse numero]`. `x = []` ha elemento sconosciuto
  finché `aggiungi(x, ...)` o una riassegnazione lo raffina; con annotazione
  (`x: lista[numero] = []`) il tipo è subito noto.
- Condizioni di `se`/`mentre`: solo `booleano` (niente verità implicita).
- `+`: numero+numero, testo+testo, testo+numero, numero+testo (il numero
  si formatta come in `scrivi`). Altri tipi: errore, usa `testo(...)`.
  `- * / %`: solo numeri. `/` è divisione decimale (`7 / 2` = `3.5`),
  `%` è il resto con segno del dividendo (`-10 % 3` = `-1`).
  Divisione o resto per zero: errore a runtime, in italiano, exit code 1.
- Confronti di ordine: due numeri o due testi (ordine per punto di codice
  Unicode). `==`/`!=`: tipi uguali (o `forse` con il suo contenuto/`niente`);
  i testi si confrontano per contenuto, le liste per identità (stessa lista).
- Assegnazioni composte `+= -= *= /=`: come `x = x <op> valore`, il tipo
  di `x` non cambia (`testo += numero` concatena). La variabile deve esistere.

### Niente null: `forse`

Un valore che può mancare è `forse T`; il vuoto è `niente`. Usare un
`forse` dove serve `T` è un errore statico. Modi per gestirlo:

- controllo: `se x != niente { ... }` — dentro il ramo `x` è `T`
  (vale anche per `altrimenti` di `se x == niente`, per `mentre x != niente`
  e dentro `e`/`o`: `x != niente e x > 5`). Nel ramo ristretto si può
  riassegnare `x = niente` o `x += 1`: lo slot resta `forse T`.
- riserva: `oppure(x, valore)` restituisce `T`.
- confronto: `x == niente`, `x == 7`, `x == y` sono sempre leciti.

Assegnare un `T` o `niente` a uno slot `forse T` è lecito (conversione
esplicita nella IR: `crea_forse`).

## Scope, mutabilità, valori, return

- **Scope = funzione o programma**: i blocchi `{ }` non creano scope.
  Una variabile dichiarata in un ramo o in un ciclo resta visibile dopo;
  se il ramo non è stato eseguito vale il **valore predefinito** del tipo
  (`0`, `""`, `falso`, `[]`, `niente` per `forse`). Leggere una variabile
  prima della sua prima assegnazione nel testo è un errore statico.
- **Funzioni solo a primo livello**, definite una volta sola; possono
  chiamarsi tra loro anche in avanti (ricorsione mutua) e leggere le
  **globali dichiarate prima della definizione**. Dentro una funzione le
  globali si leggono ma **non si riassegnano** (errore statico: usa un nome
  locale diverso); i parametri possono fare ombra a una globale.
  Una variabile non può avere il nome di una funzione, e viceversa.
- La variabile di `per` vive nello scope corrente e dopo il ciclo conserva
  l'ultimo valore; se esisteva già deve avere lo stesso tipo dell'elemento.
- **Mutabilità**: tutte le variabili sono riassegnabili (stesso tipo);
  non c'è ancora una forma costante. I testi sono immutabili (`+` crea un
  testo nuovo). Non esiste assegnazione a indice (`x[0] = ...`): si usa
  `aggiungi`.
- **Valori**: `numero`, `testo`, `booleano`, `forse` si copiano;
  `lista` è per **riferimento condiviso**: `b = a; aggiungi(b, 2)` si vede
  anche in `a`, anche passando la lista a una funzione. `per` su lista è
  "vivo": gli `aggiungi` durante il ciclo vengono visitati. `per` su testo
  itera i caratteri Unicode. La lista/testo di `per` e il numero di
  `ripeti` si valutano una volta sola; `ripeti 2.5 volte` fa 3 giri
  (`i < 2.5`), `ripeti` negativo o zero non gira.
- `restituisci` solo dentro una funzione; `salta`/`fermati` solo dentro
  un ciclo. Codice dopo `restituisci` è irraggiungibile ma controllato.
- Limiti: chiamate annidate oltre **1000** = errore italiano (interprete e
  nativo). L'interprete ferma anche i programmi oltre 2 milioni di passi;
  il nativo no (un ciclo infinito nativo gira finché lo fermi tu).

## Funzioni incorporate e conversioni

| Funzione | Tipo | Note |
|---|---|---|
| `lunghezza(x)` | lista/testo → numero | caratteri Unicode per il testo |
| `aggiungi(lista, el)` | lista[T], T → lista[T] | modifica in posto, restituisce la lista |
| `numero(x)` | testo/numero → numero | spazi ai bordi ok, esponente ok; testo non valido = errore runtime |
| `testo(x)` | numero/testo/booleano → testo | stesso formato di `scrivi` |
| `casuale(min, max)` | numero, numero → numero | interi inclusi, `min <= max` altrimenti errore runtime |
| `arrotonda(x)` | numero → numero | metà verso +infinito (`arrotonda(-2.5)` = `-2`) |
| `oppure(x, riserva)` | forse T, T → T | |

`chiedi "domanda"` stampa `domanda ` (se non vuota) e legge una riga da
stdin, restituita senza il newline finale (spazi conservati); a fine input
restituisce `""`. Nel playground usa la finestra del browser.
`scrivi a, b` stampa i valori separati da uno spazio e va a capo; liste e
`forse` si stampano ricorsivamente (`[1, niente]`, `niente`).
Formato dei numeri: cifra più corta che riletta dà lo stesso valore,
notazione decimale tra `0.000001` e `1e21` escluso (come JavaScript),
identico in interprete e nativo. Indici: interi da 0, fuori intervallo o
frazionari = errore runtime italiano con posizione.

## Errori

Formato standardizzato, sempre in italiano umano:

- con file: `programma.dante:3:5: messaggio`
- senza file (playground): `Riga 3, colonna 5: messaggio`

Vale per errori di sintassi, di tipo e di runtime, in interprete e nel
programma nativo (che stampa su stderr ed esce con codice 1).
La CLI esce con 0 (ok), 1 (errore Dante o compilazione C), 2 (uso
sbagliato o file non trovato).

## Architettura e compilazione nativa

Pipeline: lexer → parser (AST con span sorgente) → controllo tipi →
**IR tipizzata** (blocchi di base, terminatori, operazioni esplicite,
verificatore interno) → backend C → `cc`. Moduli in `src/`
(`lexer.js`, `parser.js`, `tipi.js`, `interprete.js`, `ir.js`,
`backend-c.js`, `cli.js`); `node costruisci.js` li concatena nel bundle
zero-dipendenze `dante.js` usato da CLI, test e playground.

```sh
node dante.js programma.dante                  # interprete
node dante.js --controlla programma.dante      # solo sintassi + tipi
node dante.js --ir programma.dante             # IR verificata, leggibile
node dante.js --compila programma.dante [exe]  # nativo via C
```

Il backend C copre **tutto** il linguaggio di questa versione, liste
incluse. ABI e convenzione di chiamata: `docs/ABI.md`. Il compilatore C si
sceglie con `DANTE_CC` (o `CC`), default `cc`, flag
`-std=c11 -O2 -Wall -Wextra -Wno-infinite-recursion ... -lm`; il sorgente
C generato resta accanto all'eseguibile (`<exe>.c`) ed è deterministico
(stesso sorgente Dante → stesso C). Se `cc` manca o fallisce, la CLI lo
dice in italiano, mostra l'output del compilatore ed esce con 1.

Piattaforme: Linux verificata con la suite di conformità. macOS (clang) e
Windows (MinGW gcc): il C generato è C11 portabile e l'eseguibile prende
`.exe` su Windows, ma sono **NOT TESTED** — nessuna CI multipiattaforma
ancora (roadmap 1.0). MSVC non è supportato.

## Ownership e limiti onesti

Via di mezzo: sicurezza automatica di base, ownership esplicita opt-in in
futuro dove servono prestazioni (design, non implementata). Oggi il
runtime C alloca senza liberare (la strategia di memoria è la fase 0.5):
**Dante non è ancora dichiarato memory-safe**. Niente classi/oggetti,
dizionari, moduli, file o rete (fasi 0.6–0.8). L'interprete è il
riferimento semantico per playground e sviluppo; la produzione è il nativo.

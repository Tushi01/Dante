# Specifica di Dante (v1.1)

Dante è un linguaggio general purpose con sintassi in italiano tecnico:
parole chiave corte, blocchi con graffe `{ }` come Rust e Go, tipizzazione
statica sicura, niente null (`forse`/`niente`), compilazione nativa via C.
**Versione specifica: 1.2. Versione linguaggio/strumenti: 1.3.0**
(`dante versione` stampa `Dante 1.3.0`). La 1.1 chiude il buco di
soundness A1 con un'eccezione di compatibilità dichiarata
(`docs/COMPATIBILITA.md`): programmi che mescolavano tipi attraverso
alias di contenitori vuoti, prima accettati per errore, ora sono
rifiutati dal controllo statico. Da 1.0 le API pubbliche sono
congelate dentro la major 1: elenco in `docs/API.md`, policy in
`docs/COMPATIBILITA.md`, limiti e NOT TESTED in `docs/LIMITI.md`.
Questa specifica descrive **solo** ciò che è implementato e testato
(interprete, IR e backend C hanno la stessa semantica, con le
divergenze note dichiarate in `docs/LIMITI.md`: limite di 2 milioni
di passi solo nell'interprete, ultimo bit libm/`Math`. La suite di
conformità in `test/conformita.js`, inclusi i casi golden con output congelato in
`test/conformita/`, li confronta programma per programma).

Stato roadmap: **0.2 stabilizzazione, 0.3 frontend modulare e IR,
0.4 backend nativo, 0.5 runtime e memoria (conteggio dei riferimenti,
`docs/MEMORIA.md`), 0.6 funzionalità general purpose, 0.7 esperienza
sviluppatore (CLI stabile, formatter, linter, diagnostica JSON, LSP,
debug), 0.8 ecosistema (libreria standard, progetti/dipendenze, tutorial,
policy di compatibilità) e 1.0 stabilità (specifica versionata, API
congelate, CI multipiattaforma, installazione/release riproducibili)
completate** (generics definiti dall'utente rimandati, vedi sotto;
`docs/ROADMAP_TECNICA.md`).
Piattaforme native verificate: **Linux** (cc/gcc) e **macOS**
(clang). CI multipiattaforma (`.github/workflows/ci.yml`, aggiunto su
GitHub manualmente da Tushi: permesso Workflows assente nel push)
attiva e verde su tutti e 6 i job (ubuntu/macos/windows × Node 20/22)
il 2026-12-24 ([run 51561894690](https://github.com/Tushi01/Dante/actions/runs/51561894690)): suite completa verde sulle tre
piattaforme, installazione verificata su Linux, macOS e Windows,
release deterministica verificata in CI. Su Windows interprete e
strumenti sono testati; la compilazione nativa Windows (runtime Win32
wide) è **in verifica in CI su questo branch** e non è ancora dichiarata
supportata (vedi sotto e `docs/LIMITI.md`). 1.3.0 è la versione
corrente (minor Systems; la 1.2.0 ha aggiunto processo, JSON/CSV,
costanti contestuali,
alias di modulo `come` con ri-esportazione, avvisi linter
`deprecato`/`scope-blocco`; consolidamento 1.1.1 e minor A1 in 1.1.0,
vedi CHANGELOG).

## Grammatica

```ebnf
programma     := { istruzione }
istruzione    := "importa" TESTO [ "come" NOME ]
               | "pubblica" "importa" TESTO [ "come" NOME ]   (* ri-esportazione *)
               | "pubblica" (funzione | struttura | enumerazione | assegnazione
                             | "costante" NOME [ ":" tipo ] "=" espressione)
               | "costante" NOME [ ":" tipo ] "=" espressione  (* contestuale *)
               | "struttura" NOME "{" { NOME ":" tipo } "}"
               | "enumerazione" NOME "{" { NOME [ "(" tipo { "," tipo } ")" ] } "}"
               | "scegli" espressione "{" { caso } "}"
               | "scrivi" espressione { "," espressione }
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
               | destinazione ("=" | "+=" | "-=" | "*=" | "/=" | "%=") espressione
               | NOME ":" tipo "=" espressione
               | espressione
caso          := "caso" modello blocco | "altrimenti" blocco
modello       := NUMERO | "-" NUMERO | TESTO | "vero" | "falso" | "niente"
               | NOME { "." NOME } "." NOME [ "(" [ NOME { "," NOME } ] ")" ]
                 (* Enumerazione.Variante o alias.Enumerazione.Variante *)
               | ("successo" | "errore") "(" NOME ")"
               | NOME
destinazione  := NOME { "." NOME | "[" espressione "]" }
parametro     := NOME [ ":" tipo ]
blocco        := "{" { istruzione } "}"
tipo          := "numero" | "testo" | "booleano" | "niente"
               | "lista" "[" tipo "]" | "forse" tipo   (* forse niente è vietato *)
               | "dizionario" "[" tipo "," tipo "]" | "esito" "[" tipo "]"
               | NOME { "." NOME }   (* struttura/enumerazione, anche alias.Tipo *)
espressione   := o_logico
o_logico      := e_logico { "o" e_logico }
e_logico      := confronto { "e" confronto }
confronto     := addizione { ("=="|"!="|">"|"<"|">="|"<=") addizione }
addizione     := moltiplicazione { ("+"|"-") moltiplicazione }
moltiplicazione := unaria { ("*"|"/"|"%") unaria }
unaria        := ("-" | "non" | "prova") unaria | postfissa
postfissa     := primaria { "[" espressione "]" | "." NOME
               | "(" [ argomenti ] ")" }
argomenti     := argomento { "," argomento }
argomento     := espressione | NOME ":" espressione  (* solo strutture *)
primaria      := NUMERO | TESTO | "vero" | "falso" | "niente" | NOME
               | "chiedi" [ TESTO ] | "(" espressione ")"
               | "[" [ espressione { "," espressione } ] "]"
               | "{" [ espressione ":" espressione
                       { "," espressione ":" espressione } ] "}"
```

- Le istruzioni finiscono a fine riga o con `;` opzionale; davanti a `}`
  il separatore non serve. L'indentazione è solo estetica. Fine riga:
  LF, CRLF o CR solo. Virgola finale ammessa in liste, dizionari,
  argomenti di chiamata e parametri di funzione.
- Commenti con `#` fino a fine riga (niente commenti di blocco).
- Letterali numero: cifre con parte decimale opzionale (`12`, `12.5`);
  niente notazione esponenziale nel sorgente (`numero("1e3")` la accetta).
  Oltre il massimo rappresentabile (circa 1.8e308) è un errore statico,
  mai `Infinity` silenzioso.
- Letterali testo: virgolette doppie, escape `\n`, `\r`, `\t`, `\\`,
  `\"`; un escape sconosciuto (es. `\x`) è un errore posizionato.
  Un testo non può andare a capo.
- Nomi: lettere Unicode di ogni alfabeto (accentate, greche, ...),
  segni combinanti (la forma NFD è accettata e normalizzata NFC:
  `città` precomposta e NFD sono lo stesso nome), cifre e `_`, non
  iniziano con cifra. Un carattere non valido è un errore con il suo
  codepoint (es. `U+0301`), senza caratteri invisibili nel messaggio.
  Parole chiave: `se altrimenti mentre ripeti volte per in funzione
  restituisci scrivi chiedi vero falso niente forse e o non salta fermati
  importa pubblica struttura enumerazione scegli caso prova`.
  `costante` e `come` sono parole **contestuali**, non riservate:
  `costante` è riconosciuta solo a inizio istruzione nella forma
  `costante NOME (=|:)` e `come` solo dopo il percorso di `importa`;
  una variabile o funzione chiamata `costante` (o `come`) resta lecita
  dove lo era prima (`costante = 5`, `funzione costante() ...`).
  Nomi riservati (non dichiarabili): `lunghezza aggiungi numero testo
  casuale arrotonda oppure booleano lista successo errore chiavi contiene
  rimuovi dizionario esito`.

### Precedenza degli operatori (dalla più debole)

| Livello | Operatori | Associatività |
|---|---|---|
| 1 | `o` | sinistra |
| 2 | `e` | sinistra |
| 3 | `== != > < >= <=` | sinistra (ma `1 < 2 < 3` è errore di tipo) |
| 4 | `+ -` | sinistra |
| 5 | `* / %` | sinistra |
| 6 | `-x`, `non x` (unari) | destra |
| 7 | indice `x[i]`, campo `x.campo`, chiamata `f(...)` | sinistra |

`e`/`o` sono a **cortocircuito**: la destra si valuta solo se serve.
Gli argomenti e gli operandi si valutano da sinistra a destra.

## Tipi

`numero` (doppia precisione, interi e decimali), `testo` (Unicode),
`booleano` (`vero`/`falso`), `lista[T]`, `forse T`,
`dizionario[K, V]`, `esito[T]`, strutture ed enumerazioni definite dal
programma, `niente`.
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
  `[1, niente]` è `lista[forse numero]`. `x = []` nasce con un tipo di
  elemento da determinare, **condiviso da tutti gli alias**: annotazioni,
  `aggiungi`, assegnazioni, parametri, ritorni e letture lo determinano
  insieme; usi incompatibili sono un errore statico che cita entrambe le
  posizioni, mai una divergenza silenziosa interprete/nativo. Se nessun
  uso lo determina, vale il default `numero` (come i parametri senza
  annotazione); l'annotazione (`x: lista[numero] = []`) resta sempre
  possibile ed è obbligatoria solo per una `pubblica` il cui tipo non è
  determinato dentro il modulo. `aggiungi(x, niente)` e
  `aggiungi(x, 1)`, in ogni ordine, danno `lista[forse numero]`.
  Contenere se stesso (`x = []; aggiungi(x, x)`) è rifiutato: usa una
  struttura ricorsiva. Stessa regola per `{}`, `errore(...)` e
  `successo(niente)`.
- Condizioni di `se`/`mentre`: solo `booleano` (niente verità implicita).
- `+`: numero+numero, testo+testo, testo+numero, numero+testo (il numero
  si formatta come in `scrivi`). Altri tipi: errore, usa `testo(...)`.
  `- * / %`: solo numeri. `/` è divisione decimale (`7 / 2` = `3.5`),
  `%` è il resto con segno del dividendo (`-10 % 3` = `-1`).
  Divisione o resto per zero: errore a runtime, in italiano, exit code 1.
- Confronti di ordine: due numeri o due testi (ordine per punto di codice
  Unicode). `==`/`!=`: tipi uguali (o `forse` con il suo contenuto/`niente`);
  i testi, le enumerazioni e gli esiti si confrontano per contenuto, liste,
  dizionari e strutture per identità (stesso oggetto). L'uguaglianza per
  contenuto di enumerazioni ed esiti vale a **qualunque profondità** (non
  c'è un limite oltre il quale valori uguali risultano diversi): la visita
  è iterativa con coppie già viste, quindi valori profondi, sottovalori
  condivisi e cicli attraverso liste/dizionari/strutture (confrontati per
  identità) terminano sempre, identici in interprete e nativo.
- Assegnazioni composte `+= -= *= /= %=`: come `x = x <op> valore`, il tipo
  di `x` non cambia (`testo += numero` concatena). La variabile deve esistere.

### Niente null: `forse`

Un valore che può mancare è `forse T`; il vuoto è `niente`. Usare un
`forse` dove serve `T` è un errore statico. Modi per gestirlo:

- controllo: `se x != niente { ... }` — dentro il ramo `x` è `T`
  (vale anche per `altrimenti` e per le condizioni e i corpi di
  `altrimenti se` dopo `se x == niente`, per `mentre x != niente`
  e dentro `e`/`o`: `x != niente e x > 5`). Nel ramo ristretto si può
  riassegnare `x = niente` o `x += 1`: lo slot resta `forse T` e dopo
  `x = niente` il restringimento non vale più.
- riserva: `oppure(x, valore)` restituisce `T`.
- confronto: `x == niente`, `x == 7`, `x == y` sono sempre leciti.

Assegnare un `T` o `niente` a uno slot `forse T` è lecito (conversione
esplicita nella IR: `crea_forse`).

### Strutture ed enumerazioni

```dante
struttura Persona {
    nome: testo
    eta: numero
}
p = Persona(nome: "Tushi", eta: 20)   # tutti i campi, con il nome
p.eta += 1
scrivi p, p.nome

enumerazione Forma {
    Cerchio(numero)
    Quadrato(numero)
}
f = Forma.Cerchio(3)
```

- Definizioni solo a primo livello, una volta sola; i tipi possono
  riferirsi tra loro in avanti. Campi/varianti ripetuti: errore.
- Creazione struttura: tutti i campi esattamente una volta, con il nome,
  tipi controllati; gli argomenti si valutano nell'ordine scritto.
  Lettura/scrittura campo con `p.eta`; campo inesistente: errore statico
  con l'elenco dei campi.
- Varianti senza valori: `Colore.Rosso`; con valori:
  `Forma.Cerchio(3)` (tipi e numero controllati).
- Ricorsione diretta vietata (`struttura Nodo { figlio: Nodo }` darebbe un
  valore predefinito infinito): passa da `forse Nodo`, `lista[Nodo]` o
  `dizionario[...]`; stessa regola per la prima variante di una
  enumerazione.
- Valore predefinito: struttura con campi predefiniti, prima variante
  della enumerazione (con valori predefiniti).
- Stampa: `Persona { nome: Tushi, eta: 21 }`, `Forma.Cerchio(3)`,
  `Colore.Rosso`. Profondità di stampa limitata a 100 (`...` oltre, per i
  valori ciclici).

### Pattern matching: `scegli`/`caso`

```dante
scegli forma {
    caso Forma.Cerchio(raggio) { scrivi "cerchio", raggio }
    caso Forma.Quadrato(lato) { scrivi "quadrato", lato }
}
scegli voto {
    caso 30 { scrivi "eccellente" }
    caso v { scrivi "voto", v }
}
```

- Il valore scelto può essere numero, testo, booleano, enumerazione,
  `esito` o `forse`; per liste/dizionari/strutture usa `se`.
- Modelli: letterali (anche `-3`, `niente` per i `forse`), varianti con
  catture dei valori (`_` per ignorare), `successo(nome)`/`errore(nome)`
  per gli esiti, un nome che cattura tutto, `altrimenti` (ultimo).
- **Esaustività obbligatoria**: enumerazione con tutte le varianti, esito
  con `successo`+`errore`, booleano con `vero`+`falso`, oppure una cattura
  totale/`altrimenti`; altrimenti errore statico. Casi ripetuti o
  irraggiungibili: errore statico.
- Le catture vivono nello scope corrente (come la variabile di `per`):
  dopo `scegli` conservano l'ultimo valore o il predefinito. Dopo
  `caso niente`, la cattura di un `forse T` è `T` (ristretta).
- `scegli` in cui ogni caso restituisce garantisce la restituzione della
  funzione.

### Dizionari

```dante
prezzi = {"pane": 2, "latte": 1}
prezzi["uova"] = 6
scrivi oppure(prezzi["pane"], 0), prezzi["vino"]   # 2 niente
per prodotto in prezzi { scrivi prodotto }
```

- Tipo `dizionario[K, V]`: chiave solo `testo`, `numero` o `booleano`;
  un solo tipo di chiave e di valore (letterali misti: errore; valori
  `niente` misti a valori veri danno `forse V`, come le liste).
  `{}` vuoto nasce con tipi di chiave e valore da determinare, condivisi
  da tutti gli alias e determinati da tutti gli usi insieme, come `[]`
  (default `numero` se irrisolti, annotazione obbligatoria solo per
  `pubblica` irrisolta nel modulo). I contenitori mutabili sono
  invarianti: `dizionario[K, V]` non è assegnabile a
  `dizionario[K, forse V]`. Una chiave letterale ripetuta nel
  letterale (`{"a": 1, "a": 2}`) è un errore statico; chiavi calcolate
  duplicate a runtime sostituiscono il valore (posizione invariata).
- Leggere `d[chiave]` dà **`forse V`**: chiave assente = `niente`, mai
  un errore e mai null. Scrivere `d[chiave] = valore` inserisce o
  sostituisce (la posizione di inserimento resta la prima).
  `d[chiave] += 1` su chiave assente è un errore runtime italiano.
- `lunghezza(d)`, `chiavi(d)` (lista in ordine di inserimento),
  `contiene(d, chiave)`, `rimuovi(d, chiave)` (restituisce `booleano`).
  `per k in d` visita le chiavi in ordine di inserimento, fotografate
  all'inizio del ciclo.
- Stampa: `{pane: 2, latte: 1}`; vuoto `{}`. Valore predefinito: `{}`.

### Errori come valori: `esito` e `prova`

Gli errori prevedibili sono valori, in coerenza con `forse`/niente null
(niente eccezioni `prova/cattura/lancia`):

```dante
funzione dividi(a: numero, b: numero) -> esito[numero] {
    se b == 0 { restituisci errore("divisione per zero") }
    restituisci successo(a / b)
}
funzione calcola() -> esito[numero] {
    x = prova dividi(10, 2)     # se è errore, lo restituisce subito
    restituisci successo(x + 1)
}
scegli calcola() {
    caso successo(valore) { scrivi valore }
    caso errore(messaggio) { scrivi "errore:", messaggio }
}
```

- `esito[T]` è `successo(valore)` oppure `errore("messaggio")` (messaggio
  sempre `testo`). `errore(...)` è compatibile con ogni `esito[T]`.
- `prova espressione`: se l'esito è un successo ne estrae il valore `T`;
  se è un errore, la funzione corrente restituisce subito quell'errore
  (propagazione, come il `?` di Rust). Solo dentro funzioni che
  restituiscono `esito[...]`; nel programma principale gestisci l'esito
  con `scegli`.
- Stampa: successo stampa il valore, errore stampa `errore: messaggio`.
  Valore predefinito: `errore("nessun valore")`.
- Gli errori non prevedibili (divisione per zero non controllata, indice
  fuori lista, memoria esaurita) restano errori runtime italiani con
  posizione ed exit code 1.

### Moduli e import

```dante
# matematica.dante
funzione quadrato(n: numero) -> numero { restituisci n * n }
pubblica funzione ipotenusa(a: numero, b: numero) -> numero {
    restituisci quadrato(a) + quadrato(b)
}
pubblica struttura Punto { x: numero
    y: numero }
pubblica risposta = 42

# principale.dante
importa "matematica.dante"
p = Punto(x: 3, y: 4)
scrivi ipotenusa(p.x, p.y), risposta
```

- `importa "percorso.dante"` solo a primo livello e solo file `.dante`
  (estensione case-insensitive: `.DANTE` vale come `.dante`, come su
  Windows; lo stesso vale per l'`ingresso` del manifesto e per il
  file dato alla CLI); percorso relativo al file che importa. Funziona da terminale
  (interprete, `controlla`, `ir`, `costruisci`); nel playground è un
  errore italiano chiaro. Percorsi speciali (0.8):
  `importa "std/<modulo>.dante"` dalla libreria standard e
  `importa "<nome-dipendenza>/<modulo>.dante"` dalle dipendenze
  dichiarate in `dante.toml` (vedi sotto): questi due sono contenuti
  nella loro cartella (symlink verso fuori rifiutati). Gli import
  locali invece sono liberi per scelta: percorsi assoluti e `../`
  sono ammessi, come in molti linguaggi — chi esegue il programma
  controlla il suo albero di file (vedi `docs/LIMITI.md`).
  `DANTE_LIBRERIA`, se impostata (anche vuota), è la cartella della
  libreria standard ed è autorevole: se non è una cartella esistente
  è un errore, senza fallback silenzioso alla copia inclusa. Una
  dipendenza non può chiamarsi `std`: il nome è riservato alla
  libreria standard.
- **Visibilità**: solo le dichiarazioni con `pubblica` (funzione,
  struttura, enumerazione, variabile globale, `pubblica costante`)
  sono visibili fuori dal modulo. Le altre sono private: non
  accessibili da fuori in nessun modo — né con il nome piatto, né
  qualificato indovinando il prefisso interno (`modulo.TipoPrivato` in
  un'annotazione è un errore statico che dichiara il nome privato in
  quel modulo), né tramite un alias. Una dichiarazione pubblica non
  può esporre un tipo privato del modulo nella sua firma.
- **Spazio dei nomi piatto**: con `importa "modulo.dante"` i nomi
  pubblici importati si usano senza prefisso; se due moduli esportano
  lo stesso nome, o il programma principale lo dichiara, è un errore
  statico (il messaggio suggerisce l'alias).
- **Alias di modulo**: `importa "modulo.dante" come nome` non porta
  nessun nome nello spazio piatto: si usa l'accesso qualificato
  `nome.funzione()`, `nome.Struttura(campo: ...)`,
  `nome.Enum.Variante` (anche in `caso nome.Enum.Variante` e nei tipi,
  es. `p: nome.Punto`, `lista[nome.Punto]`), `nome.costante` e
  `nome.variabile` pubblica (anche in assegnazione/`+=`; una costante
  qualificata non è riassegnabile). Così due moduli che esportano lo
  stesso nome (es. due `massimo`) coesistono. Lo stesso modulo può
  essere importato sia piatto sia come alias, o con due alias diversi;
  un alias duplicato, o in conflitto con una dichiarazione o un nome
  locale del file, è un errore statico italiano. Un accesso
  qualificato su un nome che non è un alias dichiarato è un errore
  chiaro che suggerisce `come`. L'alias è contestuale come namespace:
  `importa "std/testo.dante" come testo` coesiste con la conversione
  `testo(42)`. Le dipendenze piatte di un modulo importato come alias
  restano incapsulate: non entrano nello spazio piatto di chi importa.
- **Ri-esportazione**: `pubblica importa "modulo.dante"` ri-esporta i
  nomi pubblici del modulo come propri; `pubblica importa
  "modulo.dante" come nome` ri-esporta il namespace (`facciata.nome.f()`
  se la facciata è importata come alias, `nome.f()` se è importata
  piatta). I conflitti tra nomi ri-esportati, propri e alias sono
  errori statici.
- Gli import piatti sono transitivi (i nomi pubblici delle dipendenze
  piatte sono visibili a chi importa) ma l'uso di un nome **solo
  transitivo** è deprecato: il linter lo avvisa (`deprecato`) e
  suggerisce l'import diretto o la ri-esportazione; resta funzionante
  dentro la major 1 (rimozione/restrizione solo in una major, vedi
  `docs/COMPATIBILITA.md`). Ogni file si carica **una volta sola**
  (import a diamante incluso); i cicli di import sono un errore con la
  catena. Il codice di primo livello di un modulo gira prima di quello di
  chi lo importa, in ordine di import; le funzioni di un modulo leggono
  le globali del modulo dichiarate prima di loro, come nel programma
  principale. Errori nei moduli riportano il file del modulo.
- Esempio completo in `esempi/moduli/`.

### Generics: decisione

I generics definiti dall'utente (`struttura Scatola[T]`,
`funzione primo[T](...)`) sono **rimandati**: la roadmap li prevede solo
dopo aver stabilizzato il sistema dei tipi, e introdurli ora (inferenza,
sostituzione, monomorfizzazione nella IR) rischierebbe di destabilizzare
proprio i tipi appena aggiunti. Il sottoinsieme sicuro già disponibile
sono i tipi parametrici incorporati `lista[T]`, `forse T`,
`dizionario[K, V]`, `esito[T]`, controllati staticamente in interprete,
IR e backend. Decisione confermata per 1.0 (API congelate senza generics utente):
da rivedere in una futura minor/major con il sistema dei tipi in uso
reale; aggiungerli in modo compatibile è possibile, rimuoverli no.

## Scope, mutabilità, valori, return

- **Scope = funzione o programma**: i blocchi `{ }` non creano scope.
  Una variabile dichiarata in un ramo o in un ciclo resta visibile dopo;
  se il ramo non è stato eseguito vale il **valore predefinito** del tipo
  (`0`, `""`, `falso`, `[]`, `{}`, `niente` per `forse`,
  `errore("nessun valore")` per `esito`, struttura con campi predefiniti,
  prima variante per le enumerazioni). Leggere una variabile
  prima della sua prima assegnazione nel testo è un errore statico.
- **Funzioni, strutture ed enumerazioni solo a primo livello**, definite
  una volta sola; le funzioni possono
  chiamarsi tra loro anche in avanti (ricorsione mutua) e leggere le
  **globali dichiarate prima della definizione**. Dentro una funzione le
  globali si leggono ma **non si riassegnano** (errore statico: usa un nome
  locale diverso); i parametri possono fare ombra a una globale.
  Una variabile non può avere il nome di una funzione, e viceversa.
- La variabile di `per` vive nello scope corrente e dopo il ciclo conserva
  l'ultimo valore; se esisteva già deve avere lo stesso tipo dell'elemento.
- **Mutabilità e costanti**: le variabili sono riassegnabili (stesso
  tipo). `costante nome = espressione` (anche `costante nome: tipo =
  ...`, locale in funzione, globale, `pubblica costante` in un modulo)
  dichiara un **legame fisso**: riassegnare il nome, usarlo con
  `+=`/`-=`/`*=`/`/=`/`%=`, come variabile di `per` o come cattura di
  `scegli`, ridichiararlo, o assegnarlo dentro una funzione se è una
  costante globale, è un errore statico italiano posizionato. Il
  **contenuto resta modificabile**: `costante voti = []` poi
  `aggiungi(voti, 30)`, `voti[0] += 1` e l'assegnazione a un campo di
  una struttura costante sono leciti — è fisso il legame, non il
  valore. Una globale costante si legge dentro le funzioni; un
  parametro omonimo la nasconde e resta riassegnabile. Lo scope resta
  funzione/programma: una costante dichiarata in un ramo/ciclo è
  dichiarata una sola volta nel testo dello scope (in un ciclo
  l'assegnazione iniziale gira a ogni giro). I testi sono immutabili
  (`+` crea un
  testo nuovo). Si può assegnare a campo (`p.eta = 21`), a elemento di
  lista (`x[0] = ...`, indice controllato) e a chiave di dizionario
  (`d["a"] = ...`), anche con `+=` ecc.; oggetto e indice/chiave si
  valutano una volta sola, prima del valore. Modificare il contenuto di
  una globale dentro una funzione è lecito (come `aggiungi` su una lista
  globale); riassegnare il nome no.
- **Valori**: `numero`, `testo`, `booleano`, `forse`, `enumerazione` ed
  `esito` si copiano (i valori contenuti condivisi restano condivisi);
  `lista`, `dizionario` e `struttura` sono per **riferimento condiviso**:
  `b = a; aggiungi(b, 2)` si vede anche in `a`, anche passando il valore a
  una funzione. `per` su lista è "vivo": gli `aggiungi` durante il ciclo
  vengono visitati. `per` su testo itera i caratteri Unicode, `per` su
  dizionario le chiavi fotografate all'inizio. La sorgente di `per` e il numero di
  `ripeti` si valutano una volta sola; `ripeti 2.5 volte` fa 3 giri
  (`i < 2.5`), `ripeti` negativo o zero non gira.
- `restituisci` solo dentro una funzione; `salta`/`fermati` solo dentro
  un ciclo. Codice dopo `restituisci` è irraggiungibile ma controllato.
- Limiti: chiamate annidate oltre **1000** = errore italiano (interprete e
  nativo). L'interprete ferma anche i programmi oltre 2 milioni di passi;
  il nativo no (un ciclo infinito nativo gira finché lo fermi tu). È un
  limite dell'interprete, non un errore del programma: si alza con la
  variabile d'ambiente `DANTE_LIMITE_PASSI=<n>` (`0` = nessun limite;
  spazi ai bordi tollerati, valori oltre 2^53 clampati a
  `Number.MAX_SAFE_INTEGER`; vale per `dante esegui` e `dante testa`,
  il playground resta al default), e il messaggio d'errore lo dichiara
  e suggerisce l'alternativa di compilare in nativo.

## Funzioni incorporate e conversioni

| Funzione | Tipo | Note |
|---|---|---|
| `lunghezza(x)` | lista/testo/dizionario → numero | caratteri Unicode per il testo |
| `successo(x)` | T → esito[T] | |
| `errore(messaggio)` | testo → esito[T] | compatibile con ogni esito |
| `chiavi(d)` | dizionario[K, V] → lista[K] | ordine di inserimento |
| `contiene(d, chiave)` | dizionario, K → booleano | |
| `rimuovi(d, chiave)` | dizionario, K → booleano | vero se c'era |
| `aggiungi(lista, el)` | lista[T], T → lista[T] | modifica in posto, restituisce la lista |
| `numero(x)` | testo/numero → numero | spazi ai bordi ok (anche Unicode, es. NBSP), esponente e `inf`/`Infinity` ok, `nan` no; testo non valido = errore runtime, stessa grammatica in interprete e nativo |
| `testo(x)` | numero/testo/booleano → testo | stesso formato di `scrivi` |
| `casuale(min, max)` | numero, numero → numero | interi finiti inclusi, `min <= max` e intervallo finito altrimenti errore runtime (NaN/infiniti inclusi), in entrambi i motori |
| `arrotonda(x)` | numero → numero | metà verso +infinito (`arrotonda(-2.5)` = `-2`); NaN/infiniti invariati, `arrotonda(-0.5)` è `-0` (come `Math.round`; osservabile con `potenza(x, -1)`) |
| `oppure(x, riserva)` | forse T, T → T | |
| `verifica(condizione, messaggio)` | booleano, testo → niente | 0.7: se falsa, errore runtime `verifica fallita: messaggio`; per `dante testa` |

`chiedi "domanda"` stampa `domanda ` (se non vuota) e legge una riga da
stdin, restituita senza il newline finale (spazi conservati); a fine input
restituisce `""`. Nel playground usa la finestra del browser.
**Testo ai confini di input**: il testo Dante è UTF-8 valido senza NUL.
Byte che arrivano da `chiedi`/stdin, da `leggi_file` o dai nomi di
`elenca_cartella` si decodificano in entrambi i motori come un
`TextDecoder` non fatale (regole WHATWG): ogni sequenza UTF-8 invalida o
troncata — byte `0xFF`, overlong, surrogati UTF-8, sequenze tagliate a
fine input — diventa U+FFFD (un solo U+FFFD per la parte valida massima
di una sequenza troncata), e anche il byte NUL diventa U+FFFD invece di
troncare il testo. Un BOM in input resta U+FEFF. Nel sorgente, invece,
un NUL (anche in un letterale o un commento) è un errore lessicale;
byte UTF-8 invalidi nel sorgente sono decodificati in silenzio come
U+FFFD (decodifica non fatale, prima del lexer: interprete e nativo
vedono lo stesso testo; in un letterale o commento resta il carattere
U+FFFD, fuori è un carattere non riconosciuto).
`scrivi a, b` stampa i valori separati da uno spazio e va a capo; liste,
dizionari, strutture, enumerazioni, `forse` ed esiti si stampano
ricorsivamente (`[1, niente]`, `{pane: 2}`, `Persona { eta: 21 }`,
`Forma.Cerchio(3)`, `errore: zero`), con profondità massima 100: ogni
lista/dizionario/struttura/enumerazione/esito consuma un livello per i
valori contenuti, il wrapper `forse` è trasparente (non consuma
livelli), oltre il limite il valore composto si stampa `...`, mentre
`niente` e i booleani si stampano sempre per intero. Il conteggio è
identico in interprete e nativo, anche su strutture cicliche.
Formato dei numeri: cifra più corta che riletta dà lo stesso valore,
notazione decimale tra `0.000001` e `1e21` escluso (come JavaScript),
identico in interprete e nativo. Indici: interi da 0, fuori intervallo o
frazionari = errore runtime italiano con posizione. Se stdout è una pipe
chiusa dal lettore (es. `programma | head`), entrambi i motori terminano
con codice 141 (128 + SIGPIPE) e stderr vuoto; altri errori di scrittura
su stdout (es. disco pieno) sono ignorati in entrambi.

## Errori

Formato standardizzato, sempre in italiano umano:

- con file: `programma.dante:3:5: messaggio`
- senza file (playground): `Riga 3, colonna 5: messaggio`

Vale per errori di sintassi, di tipo e di runtime, in interprete e nel
programma nativo (che stampa su stderr ed esce con codice 1).
La CLI esce con 0 (ok), 1 (errore Dante, avvisi del linter, test falliti
o compilazione C), 2 (uso sbagliato o file non trovato).

**Diagnostica strutturata (0.7)**: ogni errore/avviso ha la forma stabile
`{file, riga, colonna, severita, messaggio, codice}` (riga/colonna
1-based, `severita` è `errore` o `avviso`, `codice` è stabile, es.
`dante.errore`, `variabile-non-usata`). `dante controlla --json` e
`dante analizza --json` stampano `{"ok": bool, "diagnostiche": [...]}`;
`dante esegui --json` stampa la diagnostica JSON su stderr in caso di
errore, lasciando stdout al programma. La stessa forma alimenta il LSP.

## Architettura e compilazione nativa

Pipeline: lexer → parser (AST con span sorgente) → moduli/import →
controllo tipi → **IR tipizzata** (blocchi di base, terminatori,
operazioni esplicite incluse strutture/enumerazioni/dizionari/esiti e
primitive della libreria standard, verificatore interno) → backend C →
`cc`. Moduli in `src/` (`errori.js`, `diagnostica.js`, `lexer.js`,
`parser.js`, `progetto.js`, `moduli.js`, `tipi.js`, `interprete.js`,
`ir.js`, `backend-c.js`, `formatta.js`, `analizza.js`, `lsp.js`,
`cli.js`, `index.js`); `node costruisci.js` li concatena nel bundle
zero-dipendenze `dante.js` usato da CLI, test e playground.

```sh
node dante.js esegui programma.dante           # interprete
node dante.js controlla programma.dante        # solo sintassi + tipi
node dante.js ir programma.dante               # IR verificata, leggibile
node dante.js costruisci programma.dante [exe] # nativo via C
```

Il backend C copre **tutto** il linguaggio di questa versione, moduli
inclusi (uniti in un unico programma prima della IR). ABI e convenzione
di chiamata: `docs/ABI.md`; memoria: `docs/MEMORIA.md`. Il compilatore C si
sceglie con `DANTE_CC` (o `CC`); senza, `cc` su POSIX e `cc` → `gcc` →
`clang` su Windows (sonda `--version`, errore italiano con i tentati), flag
`-std=c11 -O2 -Wall -Wextra -Wno-infinite-recursion ... -lm`; il sorgente
C generato resta accanto all'eseguibile (`<exe>.c`) ed è deterministico
(stesso sorgente Dante → stesso C). Se `cc` manca o fallisce, la CLI lo
dice in italiano, mostra l'output del compilatore ed esce con 1.

Piattaforme: Linux e macOS (clang) verificate con la suite di
conformità in CI. Windows: l'eseguibile prende `.exe`, il runtime usa
le API Win32 wide convertite in UTF-8 (nomi file, argomenti, ambiente,
cartella corrente; niente codepage ANSI) e la compilazione nativa è
**in verifica in CI su questo branch**: non è dichiarata supportata
finché la CI Windows non è verde con i PASS nativi (sanitizer assenti
su MinGW = SKIP dichiarato e contato). La CI multipiattaforma è in
`.github/workflows/ci.yml` (ubuntu/macos/windows × Node 20/22,
aggiunto su GitHub manualmente da Tushi: permesso Workflows assente
nel push), attiva e verde su tutti e 6 i job il 2026-12-24
([run 51561894690](https://github.com/Tushi01/Dante/actions/runs/51561894690)), installazione e release deterministica
incluse. MSVC non è supportato: serve gcc/clang (MinGW su Windows).
Il `main` C generato è sempre `main(int argc, char** argv)` e registra
gli argomenti anche se il programma non importa `std/processo.dante`
(ABI interna in `docs/ABI.md`).

## Strumenti di sviluppo (0.7)

CLI stabile (sottocomandi; le flag 0.6 `--compila/--ir/--controlla/
--versione` e il file `.dante` diretto restano supportati):

| Comando | Cosa fa | Uscita |
|---|---|---|
| `dante esegui [file] [--traccia] [--json] [-- argomenti...]` | interprete; senza file usa l'ingresso di `dante.toml`; dopo `--` tutto è del programma (`argomenti()`), anche le flag Dante | 0/1/2, o il codice di `esci(codice)` |
| `dante controlla [file] [--json]` | sintassi + tipi | 0 ok, 1 errore |
| `dante costruisci [file] [exe] [--debug] [--uscita exe]` | nativo via C | 0/1 |
| `dante testa [file|cartella]` | esegue `test/*.dante` del progetto (o un file) | 0, 1 se un test fallisce, 2 se nessun test |
| `dante formatta [file] [--scrivi|--verifica]` | formatter canonico | 0; `--verifica` esce 1 se da riformattare |
| `dante analizza [file] [--json]` | linter | 0 pulito, 1 con avvisi o errori |
| `dante ir file` | IR tipizzata verificata | 0/1 |
| `dante nuovo <nome>` | crea progetto (`dante.toml`, principale, `test/`) | 0, 2 se esiste |
| `dante installa [cartella]` | risolve dipendenze, scrive `dante.blocco` | 0/1 |
| `dante lsp` | server LSP su stdio | — |
| `dante versione` | `Dante 1.3.0` | 0 |

- **Formatter**: indentazione 4 spazi, graffe sulla stessa riga, una
  istruzione per riga; conserva commenti (anche in coda sulla stessa
  riga) e righe vuote (massimo una). `--verifica` accetta file con
  fine-riga CRLF/CR già formattati; `--scrivi` scrive sempre LF.
  Proprietà testate: **idempotente** (`formatta(formatta(x)) ==
  formatta(x)` su esempi e libreria) e **preserva la semantica** (gli
  esempi formattati danno lo stesso output in interprete e nativo).
- **Linter** (`analizza`; prima controlla i tipi): avvisi italiani con
  codice stabile — `variabile-non-usata` (anche parametri e costanti),
  `funzione-non-usata`, `codice-irraggiungibile` (dopo
  `restituisci`/`fermati`/`salta`, un `se`/`scegli` che esce sempre o
  un `mentre vero` senza `fermati`), `ombra` (parametro o cattura che
  nasconde un nome esterno), `nome-non-conforme`
  (variabili/funzioni/alias in `minuscolo_con_trattini`, costanti anche
  `MAIUSCOLO_CON_TRATTINI`, tipi/varianti con maiuscola iniziale),
  `import-non-usato` (modulo `std/` importato senza usare nessuno dei
  suoi nomi, o alias mai usato qualificato; `pubblica importa` è
  esente perché ri-esportare è un uso), `deprecato` (uso di una
  primitiva interna `_nome` da codice utente, con il suggerimento del
  wrapper pubblico `std/` da importare; uso di un nome solo transitivo
  da una dipendenza indiretta, con il suggerimento dell'import
  diretto), `scope-blocco` (variabile dichiarata dentro un blocco,
  variabile di `per` o cattura di `scegli` letta fuori dal blocco:
  oggi è lecito perché lo scope è funzione/programma, l'avviso prepara
  un eventuale scope di blocco futuro). Gli avvisi `deprecato` e
  `scope-blocco` seguono gli import nei moduli utente (mai dentro la
  libreria standard caricata via `std/`); le altre regole guardano il
  singolo file. I nomi con prefisso `_`, le dichiarazioni `pubblica`,
  la variabile di un `per` e le catture di `scegli` sono esenti dalle
  regole di non-uso. È un'analisi sintattica approssimata per scope
  funzione/programma, non un'analisi di flusso completa. Con avvisi
  `analizza` esce 1, come per gli altri avvisi.
- **LSP** (`dante lsp`, JSON-RPC su stdio con framing Content-Length):
  `initialize` (sincronizzazione completa), `didOpen/didChange/didClose`
  con `publishDiagnostics` (errori sintassi/tipi + avvisi linter),
  `hover`, `completion` (parole chiave, incorporate, simboli del
  documento), `documentSymbol`, `shutdown`/`exit`. Limiti onesti: niente
  rename, riferimenti, formatting LSP o analisi multi-file; hover e
  completamento coprono parole chiave, incorporate, tutti i nomi
  pubblici `std/` e i simboli locali.
- **Debug**: `costruisci --debug` compila con `-g -O0` e direttive
  `#line` che mappano il C generato sulle righe del sorgente Dante, così
  gdb mostra simboli e righe Dante (testato: `.debug_info` presente,
  `#line` nel C). `esegui --traccia` stampa su stderr ogni istruzione
  eseguita e ogni chiamata (`[traccia] file:riga: tipo`). Limite onesto:
  **non c'è un debugger interattivo** (niente breakpoint/step di Dante);
  il sottoinsieme è simboli nativi + traccia interprete.

## Libreria standard e progetti (0.8)

Moduli Dante in `libreria/`, importati con `importa "std/<modulo>.dante"`
(risoluzione: `DANTE_LIBRERIA`, poi `libreria/` accanto a `dante.js`,
poi alla radice del repo; nel playground `importa` resta non disponibile).
Ogni funzione è implementata coerentemente in interprete e nativo
(runtime C) e coperta da conformità: i moduli avvolgono primitive interne
con prefisso `_` (non API pubbliche, nomi riservati).

| Modulo | Funzioni pubbliche |
|---|---|
| `std/file.dante` | `leggi_file(percorso) -> esito[testo]`, `scrivi_file`, `aggiungi_a_file` (`esito[booleano]`), `esiste(percorso) -> booleano`, `elenca_cartella(percorso) -> esito[lista[testo]]` (nomi ordinati, senza `.`/`..`), `crea_cartella` (un livello; se esiste è successo), `rimuovi_file` (solo file/collegamenti: su una cartella è un errore `esito`, in entrambi i motori) |
| `std/testo.dante` | `maiuscolo`, `minuscolo`, `taglia_spazi`, `dividi(testo, separatore) -> lista[testo]`, `unisci(lista[testo], separatore)`, `contiene_testo`, `inizia_con`, `finisce_con`, `sostituisci`, `codice_carattere(testo) -> numero` (codepoint del primo carattere; vuoto = errore runtime), `carattere_da_codice(numero) -> esito[testo]` (0/NUL, surrogati e fuori range = esito), `numero_da_testo(testo) -> esito[numero]` (grammatica di `numero()` senza fermare il programma), `sottotesto(testo, inizio, lunghezza) -> esito[testo]` (per codepoint, stretto: fuori limiti = esito), `ripeti_testo(testo, volte)`, `riempi_a_sinistra/destra(testo, larghezza, riempimento)` (tetto 100000 di caratteri) |
| `std/matematica.dante` | `pi_greco`, `radice`, `potenza`, `assoluto`, `minimo`, `massimo` (come `Math.min`/`Math.max`: NaN si propaga, tra `-0` e `+0` il minimo è `-0` e il massimo `+0`), `pavimento`, `soffitto`, `seno`, `coseno`, `tangente` (radianti), `logaritmo` (naturale: `logaritmo(0)` è `-Infinity`, negativo è NaN) |
| `std/collezioni.dante` | `inverti_numeri/testi`, `ordina_numeri/testi` (crescente, lista nuova, stabile: gli elementi pari — anche `-0`/`+0` — restano in ordine originale; `NaN` va per ultimo), `primo_numero/testo`, `ultimo_numero/testo` (`forse`), `somma_numeri`, `media_numeri -> esito[numero]`, `contiene_numero`, `contiene_elemento` |
| `std/tempo.dante` | `ora() -> numero` (secondi Unix interi), `ora_millisecondi() -> numero`, `formatta_data_utc(secondi) -> esito[testo]` (ISO 8601 UTC, 1970..9999, fuori intervallo = esito; solo UTC, niente fusi), `aspetta(secondi)` (blocca il programma; `aspetta(Infinity)` è un errore runtime, NaN/negativi non aspettano, attese enormi sono clampate uguale nei due motori) |
| `std/json.dante` | enumerazione `Json` (`Nullo`, `Vero`, `Falso`, `Numero(numero)`, `Testo(testo)`, `Lista(lista[Json])`, `Oggetto(dizionario[testo, Json])`), `analizza_json(testo) -> esito[Json]` (RFC 8259 stretto, errori con riga/colonna), `serializza_json(Json) -> esito[testo]` (compatto; NaN/Infinity = esito), `json_campo(Json, nome) -> forse Json`, `come_numero/testo/booleano/lista/oggetto(Json) -> forse T` |
| `std/csv.dante` | `analizza_csv(testo) -> esito[lista[lista[testo]]]`, `analizza_csv_con(testo, separatore)`, `serializza_csv(righe) -> testo` (quoting minimo, LF), `csv_con_intestazioni(testo) -> esito[lista[dizionario[testo, testo]]]` |
| `std/processo.dante` | `argomenti() -> lista[testo]` (senza nome programma, lista nuova a ogni chiamata), `variabile_ambiente(nome) -> forse testo`, `scrivi_errore(messaggio)` (stderr + fine riga, flush), `esci(codice)` (intero 0..255), `cartella_corrente() -> testo` |

**Processo** (`std/processo.dante`): `argomenti()` è `[]` senza `--`
nella CLI (`dante esegui programma.dante -- a b`, nel progetto
`dante esegui -- a b`; `--` è valido solo per `esegui`, non per
`testa`) e `argv[1..]` nel nativo; nel playground è `[]`.
`variabile_ambiente` restituisce `niente` se la variabile manca o il
nome è vuoto/con `=`/con NUL (mai un errore); maiuscole/minuscole del
nome seguono il sistema operativo. `scrivi_errore` scrive su stderr con
fine riga e flush immediato (stdout svuotato prima, ordine conservato).
`esci(codice)` richiede un intero tra 0 e 255: fuori intervallo o non
intero (NaN incluso) è un errore runtime con posizione (come `dividi` e
`aspetta`, la posizione può essere dentro il modulo standard); se il
codice è valido svuota stdout/stderr e termina subito con quel codice,
senza svolgere gli scope (i valori vivi li libera il registro del
runtime o il sistema operativo a fine processo). `cartella_corrente()`
è il percorso assoluto della cartella di lavoro; se non è leggibile è
un errore runtime con posizione (nel playground non è disponibile).
Argomenti, valori d'ambiente e cartella corrente seguono la decodifica
ai confini di input: UTF-8 invalido e NUL diventano U+FFFD in entrambi
i motori. **Avviare altri processi non è supportato** (niente spawn:
design separato, vedi `docs/LIMITI.md`).

Semantica e limiti dichiarati: gli errori di file sono **valori `esito`**
con messaggio italiano deterministico (`non riesco a leggere il file
"..."`), mai eccezioni; `dividi` con separatore vuoto è un errore runtime
con posizione (dentro la libreria: la riga indicata è quella del modulo
standard). `maiuscolo`/`minuscolo` coprono ASCII e latino-1 (`caffè` →
`CAFFÈ`, `ÿ` ↔ `Ÿ`); oltre (es. `ß`) il carattere resta invariato, in
interprete e nativo. `taglia_spazi` taglia spazio/tab/CR/LF. I file letti con `leggi_file`
seguono la decodifica ai confini di input descritta sopra (UTF-8
invalido e NUL diventano U+FFFD in entrambi i motori); `scrivi_file`
scrive il testo Dante così com'è, in UTF-8. Le funzioni
su collezioni sono tipizzate per elemento (numeri/testi) perché i
generics utente sono rimandati. `seno`/`coseno`/`tangente`/`logaritmo`/
`radice`/`potenza` usano la libm/`Math` della piattaforma: l'ultimo bit
può differire tra interprete e nativo su valori non esatti (i domini
NaN/Infinity sono gli stessi). JSON è stretto RFC 8259: numeri solo
nella grammatica JSON, escape completi con coppie surrogate, controlli
sotto U+0020 rifiutati nelle stringhe, contenuto dopo il valore
rifiutato; limiti dichiarati: annidamento massimo 200 contenitori,
numeri che traboccano il double rifiutati, `\u0000` rifiutato (il testo
Dante non contiene NUL), chiavi duplicate: vince l'ultima. La
serializzazione è compatta con Unicode diretto; `-0` diventa `0`.
CSV è stretto RFC 4180: virgolette in un campo non quotato e caratteri
dopo la virgoletta di chiusura sono errori `esito` con riga fisica
(niente letterale stile Excel); fini riga CRLF/LF/CR, a-capo finale
senza riga extra, riga vuota in mezzo = un campo vuoto, testo vuoto =
zero righe. `formatta_data_utc` copre solo UTC 1970..9999.

**Progetti**: `dante.toml` è un sottoinsieme TOML (sezioni `[progetto]`
con `nome` obbligatorio, `versione`, `ingresso` default
`principale.dante`; `[dipendenze]` con tabelle inline; valori solo testi
tra virgolette; commenti `#`; errori italiani con riga):

```toml
[progetto]
nome = "mio-progetto"
versione = "0.1.0"
ingresso = "principale.dante"

[dipendenze]
utilita = { percorso = "../utilita" }
rete = { git = "https://esempio/rete.git", revisione = "abc123" }
```

`dante installa` risolve le dipendenze e scrive **`dante.blocco`**
(JSON, versione 1): per `percorso` l'impronta SHA-256 di **tutti i
file regolari** della dipendenza (ricorsiva, asset non-`.dante`
inclusi: fine-riga normalizzati solo per i `.dante`, gli altri file
con i byte grezzi; dei symlink entra il percorso bersaglio), per
`git` il commit esatto (clona/aggiorna in
`.dante/dipendenze/<nome>` con il `git` di sistema, checkout della
`revisione` se dichiarata). Nel codice:
`importa "<nome-dipendenza>/<modulo>.dante"`. `esegui/controlla/
costruisci/testa` senza file usano l'ingresso del manifesto trovato
salendo dalla cartella corrente; `esegui`, `costruisci` e `testa`
**verificano il blocco** se esiste, anche in un progetto senza
dipendenze (blocco incoerente, dipendenza cambiata o commit diverso
= errore che chiede `dante installa`); senza blocco le dipendenze
locali funzionano comunque e quelle git devono essere già installate. Offline: le dipendenze
`percorso` non toccano mai la rete; quelle `git` la toccano solo in
`installa` se mancano o vanno aggiornate (i test usano un repository git
locale). Limiti: niente registro pacchetti, niente risoluzione di
versioni transitive (le dipendenze delle dipendenze non vengono
installate automaticamente), un solo manifesto per progetto.

Compatibilità, deprecazioni e cosa è API pubblica: `docs/COMPATIBILITA.md`.
Tutorial con snippet testati: `docs/TUTORIAL.md`.

## Ownership e limiti onesti

Via di mezzo (fase 0.5, `docs/MEMORIA.md`): sicurezza automatica di base
con **conteggio dei riferimenti** nel runtime nativo — allocazione
centralizzata, rilascio deterministico a ogni sovrascrittura/uscita di
scope/ritorno, errori fatali con uscita pulita — e ownership esplicita
opt-in in futuro dove servono prestazioni (design, **non implementata**).
Verifica: tutti i programmi di conformità compilati con ASan/UBSan/LSan
in `test/memoria.js`, fallimenti di allocazione simulati a ogni punto,
zero allocazioni vive a fine programma nei percorsi coperti. Limiti
dichiarati: i **cicli di riferimenti non vengono raccolti** (restano
allocati fino a fine processo), dizionari con indice hash oltre 16
chiavi (O(1) ammortizzato, `rimuovi` O(n); `docs/PERFORMANCE.md`),
niente thread. Dante dichiara sicurezza di memoria automatica nei percorsi
coperti dai sanitizer, non una prova formale.

Altri limiti: generics definiti dall'utente rimandati (vedi decisione
sopra), niente classi/metodi, niente rete; scope di blocco e
visibilità solo-diretta dei moduli restano decisioni future (per ora
avvisi `scope-blocco`/`deprecato`, semantica invariata).
Elenco completo e onesto (inclusi NOT TESTED: Windows nativo in
verifica in CI, firma GPG delle release) in `docs/LIMITI.md`.
L'interprete è il riferimento semantico per playground e sviluppo;
la produzione è il nativo.

## Dante Systems (sperimentale, rilasciato in 1.3.0)

Profilo separato, sintassi sperimentale non congelata che può
cambiare in una minor futura dichiarata. Tipi fissi
`u8 u16 u32 u64 i8 i16 i32 i64 usize isize`
(`usize`/`isize` 64 bit su x86_64-none), `bool` alias di `booleano`,
`puntatore[T]`. Conversioni solo esplicite (`u8(x)`), letterali fuori
intervallo rifiutati staticamente, nessun mixing tra tipi fissi.
Overflow: wrap in complemento a due definito; divisione/modulo per
zero nel profilo freestanding: trap (halt), mai UB. Conversione da
`numero`: troncamento verso zero poi wrap. Operatori bitwise
`& | ^ << >>` e unario `~`, letterali esadecimali `0x...`, carattere
`'A'` di tipo `u8`. `dimensione_di(T)`/`allineamento_di(T)` per tipi
fissi, `booleano`, `puntatore[T]` e strutture di campi fissi:
layout C SysV x86-64, uguale in interprete e freestanding.
Globali systems: inizializzatori costanti completi (espressioni,
negativi, `dimensione_di`, puntatore costante, riferimento a
globale costante precedente). `~` e negazione con wrap definito
anche nell'interprete; ombra locale annotata dopo una lettura del
nome = errore statico; default tipi fissi = 0 ovunque. Blocco
`pericoloso { ... }`: solo lì dereferenziazione `*p`, assegnazione
`*p = v`, conversione `puntatore[T](indirizzo)`, conversione
puntatore→`usize`/`isize` e intrinseci hardware (porta/volatile,
IDT/PIC, Multiboot/heap, contesto, registri controllo/CPUID/NX/TLB,
confini ELF: elenco in
`docs/SYSTEMS_PROGRAMMING.md`); fuori, diagnostica italiana. Dereferenziabili solo
tipi fissi e puntatori. Entry freestanding: `funzione avvio()` senza
parametri né ritorno; primo livello solo funzioni, globali systems
costanti e definizioni di tipo. CLI:
`dante costruisci kernel.dante --target x86_64-none --uscita kernel.elf`
produce ELF64 freestanding W^X (testo RX, dati RW, niente
libc/runtime/refcount; alias target `x86_64-freestanding`,
`--mappa` mappa simboli) più
`kernel.boot.elf` Multiboot1 per QEMU. I nomi dei tipi fissi e degli
intrinseci sono riservati: breaking minore dichiarato per programmi
che li usavano come identificatori. Processi utente ring3 M8: `--target x86_64-utente` compila un
programma Dante ring3 (intrinseci hardware rifiutati, ABI syscall
`syscall_utente`/`memoria_utente`/`scrivi_byte_utente`/
`leggi_byte_utente` fuori da `pericoloso`), caricato dal kernel
da modulo Multiboot in address space separato; syscall `int 0x80`
scrivi/tick/esci/alloca/leggi_file/leggi_percorso (M9, VFS
ramfs+FAT32 docs/VFS.md) con validazione puntatori,
fault utente = terminazione processo. ABI e limiti:
docs/UTENTE.md. Dettagli: docs/SYSTEMS_PROGRAMMING.md,
docs/UNSAFE_MODEL.md, docs/TARGET_ARCHITECTURE.md.

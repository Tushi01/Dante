# Specifica di Dante (prototipo v0.1)

## Filosofia

- **Italiano tecnico, parole chiave corte**: `se voto > 18 { ... }` — si legge
  come italiano, resta codice vero.
- **Errori in italiano umano**, con numero di riga: «Riga 3: la variabile
  "pippo" non esiste: l'hai creata prima di usarla?», mai geroglifici.
- **Leggero per scelta**: zero dipendenze, gira su hardware umile, stessa
  filosofia di TushiOS.
- **Blocchi con graffe `{ }`, come Rust e Go**: l'indentazione è solo
  estetica, un blocco può stare su una riga (`se voto > 18 { scrivi "promosso" }`).
  Le istruzioni finiscono a fine riga o con `;` opzionale. Commenti con `#`.

## Parole chiave

| Parola | Uso |
|---|---|
| `se` / `altrimenti se` / `altrimenti` | condizioni |
| `mentre` | ciclo con condizione |
| `ripeti N volte` | ciclo contato |
| `per x in lista` | ciclo su lista o testo |
| `funzione nome(a, b)` / `restituisci` | funzioni |
| `scrivi` | stampa (più argomenti separati da virgola) |
| `chiedi "domanda"` | input dell'utente (restituisce testo) |
| `vero` / `falso` | valori logici |
| `forse T` / `niente` | valore che può mancare / vuoto (niente null) |
| `e` / `o` / `non` | operatori logici |
| `salta` / `fermati` | salta un giro / esci dal ciclo |

## Tipi

`numero` (interi e decimali), `testo` (virgolette doppie, `+` concatena),
`booleano`, `lista[T]` (`[1, 2, 3]`, indice da 0: `lista[0]`), `forse T`.

Operatori: `+ - * / %`, confronti `== != > < >= <=`, assegnazione `=` e
composta `+= -= *= /=`. Precedenza standard, parentesi per raggruppare.

## Funzioni incorporate

`lunghezza(x)`, `aggiungi(lista, elemento)`, `numero(x)`, `testo(x)`,
`casuale(min, max)`, `arrotonda(x)`.

## Errori

Ogni errore dice riga e causa in italiano, con il rimedio quando esiste:
graffa aperta/chiusa mancante, virgoletta non chiusa, variabile inesistente, divisione
per zero, indice fuori lista, argomenti sbagliati, ciclo infinito fermato
dopo 2 milioni di passi.

## Limiti del prototipo (onesti)

Niente classi/oggetti, dizionari, moduli, file o rete. Il backend nativo
copre un sottoinsieme (vedi sotto); il playground usa l'interprete. Le funzioni vedono le variabili globali e i propri parametri.
`chiedi` nel playground usa una finestra di dialogo del browser.

## Tipizzazione statica e sicurezza (stile Rust/Go)

Dante è **staticamente tipizzato e sicuro**: il controllore dei tipi verifica
il programma *prima* di eseguirlo e blocca gli errori di tipo con messaggi in
italiano umano. Annotazioni esplicite dove servono, inferenza dove è ovvio:

```dante
voto: numero = 24
funzione doppio(n: numero) -> numero {
    restituisci n * 2
}
```

Tipi: `numero`, `testo`, `booleano`, `lista[T]`, `forse T`.
Condizioni solo booleane, liste di un solo tipo, confronti tra tipi uguali,
argomenti delle funzioni controllati.

### Niente null: `forse`

In Dante **null non esiste**. Un valore che può mancare è `forse numero` e
il compilatore ti obbliga a gestirlo: o lo controlli (`se x != niente { ... }` —
dentro il ramo x è sicuramente presente), o dai una riserva
(`oppure(x, 18)`). Usarlo senza controllo è un errore a tempo di compilazione,
non un crash a sorpresa. È la stessa idea di `Option` in Rust, detta in italiano.

## Compilato nativo

Dante punta a **compilare in nativo, veloce come Go**: niente interprete in
produzione. Il prototipo già compila un sottoinsieme (numero/testo/booleano/
forse, funzioni, cicli, condizioni, chiedi/scrivi) in C e poi in eseguibile
con gcc:

```sh
node dante.js --compila esempi/fibonacci.dante
./fibonacci
```

Le liste nel backend nativo sono in roadmap (il compilatore lo dichiara in
italiano invece di generare codice sbagliato); nel playground gira
l'interprete con lo stesso controllo dei tipi. Roadmap backend: C oggi,
valutazione LLVM quando il linguaggio cresce.

## Ownership: via di mezzo

Come Rust, Dante è sicuro senza che il programmatore gestisca la memoria a
mano — ma senza il muro dell'ownership obbligatoria ovunque. La scelta di
design è la **via di mezzo**:

- **Di base, sicurezza automatica**: chi scrive Dante normale non pensa a
  proprietari, prestiti o durate. La memoria è gestita dal linguaggio
  (nel prototipo dall'interprete; nel backend nativo la gestione automatica
  completa è in roadmap — oggi il C generato alloca senza liberare tutto).
- **Ownership solo quando serve**: dove le prestazioni contano davvero
  (sistemi, giochi, componenti di TushiOS), Dante crescerà con strumenti di
  ownership espliciti e opt-in, controllati dal compilatore come in Rust,
  senza imporli a chi scrive un programma scolastico o uno strumento.

Risultato: sicuro di default, veloce quando lo chiedi, mai un muro per chi
inizia. Nel prototipo di oggi vale la parte automatica; la sintassi di
ownership è design futuro, non ancora implementata.

## Filosofia: versatile come Rust

Dante non è un linguaggio "solo per la scuola": come Rust, vuole crescere in
**tutte le direzioni** — didattica, app e strumenti, sistemi (lo scripting di
TushiOS), giochi. Sicurezza e prestazioni da linguaggio serio, parole chiave
italiane ed errori amichevoli da linguaggio per umani.

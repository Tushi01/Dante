# ABI interna e backend C di Dante (0.4)

Il backend C traduce la IR tipizzata verificata (`src/ir.js`) in C11.
Questo documento fissa la rappresentazione dei valori e la convenzione di
chiamata **interne** (tra funzioni Dante e runtime generato nello stesso
file C): non è un'ABI stabile verso l'esterno e può cambiare tra versioni.

## Rappresentazione dei valori

Ogni valore Dante è una struct passata **per valore**:

```c
typedef struct DanteValore DanteValore;
typedef struct {
    DanteValore* elementi;
    size_t lunghezza;
    size_t capacita;
} DanteLista;
struct DanteValore {
    int tipo;      /* DANTE_NIENTE=0, NUMERO, TESTO, BOOLEANO, LISTA, FORSE */
    int presente;  /* solo per FORSE: 1 se c'è un valore */
    union {
        double numero;
        char* testo;          /* UTF-8, NUL-terminato, immutabile */
        int booleano;         /* 0/1 */
        DanteLista* lista;    /* array dinamico di DanteValore, condiviso */
        DanteValore* dentro;  /* valore presente di un forse (heap) */
    } v;
};
```

| Tipo Dante | Rappresentazione |
|---|---|
| `numero` | `tipo=NUMERO`, `v.numero` (double IEEE 754) |
| `testo` | `tipo=TESTO`, `v.testo` (copia heap, mai modificata) |
| `booleano` | `tipo=BOOLEANO`, `v.booleano` 0/1 |
| `lista[T]` | `tipo=LISTA`, `v.lista` condiviso tra alias; elementi `DanteValore` |
| `forse T` | `tipo=FORSE`; `presente=0` = niente, altrimenti `v.dentro` punta a una copia heap del valore `T` |
| `niente` | `tipo=NIENTE` (anche il valore zero della struct) |

Il tag `tipo` è ridondante rispetto ai tipi statici della IR: serve a
stampa, uguaglianza e operazioni generiche del runtime. Le operazioni
tipizzate della IR accedono direttamente al campo giusto.

## Convenzione di chiamata

- Ogni funzione Dante `f` diventa `static DanteValore df_f(DanteValore dp_a, ...)`:
  argomenti per valore da sinistra a destra, risultato per valore
  (anche le funzioni `niente` restituiscono un `DanteValore` niente).
  Prototipi emessi prima delle definizioni: ricorsione mutua ammessa.
- Il corpo del programma è `dante_principale(void)`; `main` semina `rand()`
  con `time(NULL)`, lo chiama e restituisce 0.
- Variabili globali: `static DanteValore dg_nome;` (zero = niente),
  inizializzate ai valori predefiniti all'inizio di `dante_principale`
  nell'ordine di dichiarazione. Locali e parametri: slot `dv_nome`
  inizializzati da parametro o valore predefinito. I nomi utente non ASCII
  o in conflitto col C sono codificati (`dv_citt_ue0_`), prefissi `df_`/
  `dv_`/`dg_`/`dp_` evitano collisioni col runtime `dante_*`.
- Profondità di chiamata: contatore globale incrementato prima di ogni
  chiamata utente e decrementato dopo; oltre 1000, errore italiano con
  posizione della chiamata ed `exit(1)`, come nell'interprete.
- Errori runtime (divisione per zero, indice fuori lista, `numero()`
  non valido, `casuale()` non valido, memoria esaurita): messaggio su
  stderr nel formato `Errore: Riga R, colonna C: ...` ed `exit(1)`.
  Successo: exit code 0.

## Runtime e memoria

Il runtime è generato nello stesso file C (nessuna libreria da linkare
oltre a libm): concatenazione e formato numeri (identico all'interprete),
lunghezza/indice/confronto testi per punti di codice Unicode, liste
dinamiche con crescita ×2, `chiedi` con lettura riga dinamica.
Le allocazioni **non vengono liberate** in questa versione: la strategia
di memoria (ownership via di mezzo) è la fase 0.5 della roadmap e Dante
non è ancora dichiarato memory-safe. Nessun comportamento indefinito C
nei percorsi coperti: divisione/modulo per zero, indici e conversioni
sono controllati prima dell'operazione.

## Compilazione

`node dante.js --compila programma.dante [eseguibile]` genera
`<eseguibile>.c` (deterministico: stesso sorgente → stesso C) e lo compila
con `$DANTE_CC` o `$CC` o `cc`:
`-std=c11 -O2 -Wall -Wextra -Wno-infinite-recursion -o <exe> <exe>.c -lm`.
Compilatore assente o fallito: diagnostica italiana, output del
compilatore mostrato, sorgente C conservato, exit code 1.
Verificato su Linux (gcc 13). macOS/Windows: **NOT TESTED**.

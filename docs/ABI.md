# ABI interna e backend C di Dante (0.6)

Il backend C traduce la IR tipizzata verificata (`src/ir.js`) in C11.
Questo documento fissa la rappresentazione dei valori e la convenzione di
chiamata **interne** (tra funzioni Dante e runtime generato nello stesso
file C): non è un'ABI stabile verso l'esterno e può cambiare tra versioni.

## Rappresentazione dei valori

Ogni valore Dante è una struct passata **per valore**:

```c
typedef struct DanteValore DanteValore;
typedef struct DanteOggetto DanteOggetto;
struct DanteValore {
    int tipo;  /* DANTE_NIENTE=0, NUMERO, TESTO, BOOLEANO, LISTA, FORSE,
                  DIZIONARIO, STRUTTURA, ENUMERAZIONE, ESITO */
    union {
        double numero;
        int booleano;           /* 0/1 */
        DanteOggetto* oggetto;  /* tipi heap, con conteggio riferimenti */
    } v;
};
struct DanteOggetto {
    long riferimenti;
    int tipo;
    union {
        char* testo;  /* UTF-8, NUL-terminato, immutabile */
        struct { DanteValore* elementi; size_t lunghezza; size_t capacita; } lista;
        struct { DanteValore *chiavi, *valori; size_t lunghezza, capacita;
                 size_t *indici, capacita_indici; uint64_t seme_indici; } dizionario;
        struct { const char* nome; const char** nomi_campi;
                 DanteValore* campi; size_t numero_campi; } struttura;
        struct { const char* nome_tipo; const char* nome_variante; int indice;
                 DanteValore* valori; size_t numero_valori; } enumerazione;
        struct { DanteValore dentro; int riuscito; } contenitore; /* forse/esito */
    } v;
};
```

| Tipo Dante | Rappresentazione |
|---|---|
| `numero` | `tipo=NUMERO`, `v.numero` (double IEEE 754) |
| `testo` | `tipo=TESTO`, oggetto con buffer UTF-8 immutabile |
| `booleano` | `tipo=BOOLEANO`, `v.booleano` 0/1 |
| `lista[T]` | `tipo=LISTA`, oggetto condiviso tra alias; elementi `DanteValore` |
| `dizionario[K, V]` | `tipo=DIZIONARIO`, coppie chiave/valore in ordine di inserimento; oltre 16 chiavi un indice hash aperto (chiave → posizione, seme per dizionario) rende ricerca/inserimento O(1) ammortizzati senza cambiare l'ordine |
| `struttura` | `tipo=STRUTTURA`, array di campi + nomi statici |
| `enumerazione` | `tipo=ENUMERAZIONE`, indice variante + valori portati |
| `forse T` | `tipo=FORSE`; oggetto nullo = niente, altrimenti contenitore con il valore `T` |
| `esito[T]` | `tipo=ESITO`, contenitore con flag `riuscito` + valore o messaggio |
| `niente` | `tipo=NIENTE` (anche il valore zero della struct) |

Il tag `tipo` è ridondante rispetto ai tipi statici della IR: serve a
stampa, uguaglianza e operazioni generiche del runtime. Le operazioni
tipizzate della IR accedono direttamente al campo giusto.

## Convenzione di chiamata

- Ogni funzione Dante `f` diventa `static DanteValore df_f(DanteValore dp_a, ...)`:
  argomenti per valore da sinistra a destra, risultato per valore
  (anche le funzioni `niente` restituiscono un `DanteValore` niente).
  Prototipi emessi prima delle definizioni: ricorsione mutua ammessa.
- Il corpo del programma è `dante_principale(void)`; `main` è sempre
  `int main(int argc, char** argv)` (anche se il programma non importa
  `std/processo.dante`): registra `argc`/`argv` per `argomenti()`,
  semina `rand()` con `time(NULL)`, chiama `dante_principale` e
  restituisce 0. Su Windows `argomenti()` rilegge la riga di comando
  wide (`CommandLineToArgvW` → UTF-8, ripiego sugli argv ANSI se la
  conversione fallisce).
- Variabili globali: `static DanteValore dg_nome;` (zero = niente),
  inizializzate ai valori predefiniti all'inizio di `dante_principale`
  nell'ordine di dichiarazione (moduli inclusi, uniti prima della IR;
  i nomi privati di modulo sono `modulo.nome`, codificati come gli altri).
  Locali e parametri: slot `dv_nome` inizializzati da parametro o valore
  predefinito. I nomi utente sono codificati in modo iniettivo: `_`
  diventa `__` e ogni carattere non `[A-Za-z0-9]` diventa `_u<hex>_`
  (`città` → `dv_citt_ue0_`, distinto da `citt_ue0_` → `dv_citt__ue0__`);
  prefissi `df_`/`dv_`/`dg_`/`dp_` evitano collisioni col runtime
  `dante_*`.
- **Proprietà (0.5)**: ogni temporaneo IR, slot e parametro possiede un
  riferimento agli oggetti heap. I parametri arrivano in prestito e lo
  slot locale li ritiene; il valore restituito trasferisce la proprietà
  al chiamante; `prova` su errore libera gli slot locali e restituisce
  l'esito. Dettagli e limiti in `docs/MEMORIA.md`.
- Profondità di chiamata: contatore globale incrementato prima di ogni
  chiamata utente e decrementato dopo; oltre 1000, errore italiano con
  posizione della chiamata ed `exit(1)`, come nell'interprete.
- Errori runtime (divisione per zero, indice fuori lista, chiave assente
  in assegnazione composta, `numero()` non valido, `casuale()` non
  valido, memoria esaurita): messaggio su stderr nel formato
  `Errore: file:R:C: ...` quando il nome file è noto (moduli e libreria
  standard inclusi, come l'interprete via CLI), altrimenti
  `Errore: Riga R, colonna C: ...` (memoria esaurita senza posizione),
  blocchi registrati liberati, `exit(1)`. Successo: exit code 0.
  `esci(codice)` di `std/processo.dante` (intero 0..255, altrimenti
  errore runtime con posizione ed `exit(1)`): flush di stdout/stderr,
  statistiche memoria se `DANTE_STATISTICHE_MEMORIA` è impostata (come
  a fine `main`), blocchi registrati liberati, `exit(codice)` senza
  svolgere gli scope.

## Runtime e memoria

Il runtime è generato nello stesso file C (nessuna libreria da linkare
oltre a libm): concatenazione e formato numeri (identico all'interprete),
lunghezza/indice/confronto testi per punti di codice Unicode, liste e
dizionari dinamici con crescita ×2, `chiedi` con lettura riga dinamica.
Memoria a **conteggio dei riferimenti** (0.5): allocazione/riallocazione/
rilascio centralizzati in `dante_alloc`/`dante_rialloca`/`dante_libera`,
rilascio deterministico di temporanei, slot e contenitori; verifica con
ASan/UBSan/LSan su tutti i programmi di conformità in `test/memoria.js`.
Strategia, ganci di test e limiti onesti (cicli non raccolti) in
`docs/MEMORIA.md`. Nessun comportamento indefinito C nei percorsi
coperti: divisione/modulo per zero, indici, chiavi e conversioni sono
controllati prima dell'operazione.

## Compilazione

`node dante.js --compila programma.dante [eseguibile]` genera
`<eseguibile>.c` (deterministico: stesso sorgente → stesso C) e lo compila
con `$DANTE_CC` o `$CC`, poi `cc`/`gcc`/`clang` provati in ordine (un valore configurato non funzionante è segnalato e ignorato se un compilatore vero esiste)
provati in ordine su Windows:
`-std=c11 -O2 -Wall -Wextra -Wno-infinite-recursion -o <exe> <exe>.c -lm`.
Compilatore assente o fallito: diagnostica italiana (con i compilatori
provati), output del compilatore mostrato, sorgente C conservato, exit
code 1. Il runtime Windows usa le API wide (`FindFirstFileW`,
`CreateDirectoryW`, `DeleteFileW`, `Sleep`, `GetEnvironmentVariableW`,
`GetCurrentDirectoryW`, `_wfopen`) convertite in UTF-8, con
`WIN32_LEAN_AND_MEAN` e `NOMINMAX`; MSVC non è supportato.
Verificato su Linux (gcc 13) e su macOS (clang, CI 2026-12-24).
Windows: **in verifica in CI su questo branch, NOT TESTED in locale**.

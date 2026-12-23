# Architettura del compilatore Dante

## Stato

Implementata in v0.4 (fasi roadmap 0.2–0.4): moduli in `src/`
(`lexer.js`, `parser.js`, `tipi.js`, `interprete.js`, `ir.js`,
`backend-c.js`, `cli.js`) concatenati da `costruisci.js` nel bundle
zero-dipendenze `dante.js`; IR tipizzata verificata come contratto tra
frontend e backend C completo (liste incluse, ABI in `docs/ABI.md`);
conformità automatica interprete ↔ nativo in `test/conformita.js`.
Linux verificata; macOS/Windows NOT TESTED. LLVM resta futuro.

## Decisione

Dante adotterà un'architettura a frontend condiviso, rappresentazione intermedia (IR) e backend sostituibili.

Il primo obiettivo è mantenere il backend C come percorso di compilazione nativa incrementale. LLVM potrà essere aggiunto in seguito come backend alternativo quando la IR e il runtime saranno sufficientemente maturi.

## Pipeline

```text
Sorgente .dante
    |
    v
Lexer -> Parser -> AST
                  |
                  v
          Analisi semantica
          - risoluzione nomi
          - scope
          - controllo tipi
                  |
                  v
             IR tipizzata
                  |
          +-------+--------+
          |                |
          v                v
      Backend C       Backend LLVM
      (iniziale)       (futuro)
          |                |
          +-------+--------+
                  |
                  v
          Runtime + linker
                  |
                  v
          Eseguibile nativo
```

## Responsabilità dei livelli

### Frontend
Il frontend definisce il significato dei programmi Dante. Deve essere indipendente dal linguaggio di implementazione del compilatore e dal backend scelto.

- Lexer: token e span sorgente.
- Parser: AST e diagnostica sintattica.
- Analisi semantica: simboli, scope, risoluzione dei nomi e tipi.
- Nessun dettaglio specifico di C o LLVM deve entrare nell'AST pubblico.

### IR
La IR è il contratto interno tra frontend e backend.

La prima versione (implementata) è piccola e verificabile:
- costanti e valori tipizzati;
- lettura e scrittura di variabili locali;
- operazioni aritmetiche e confronti;
- chiamate e ritorni;
- blocchi di base e salti condizionali;
- span sorgente per diagnostica e debug.

La IR non deve replicare meccanicamente la sintassi Dante. Deve rendere espliciti tipi e flusso di controllo. Ogni funzione di generazione IR deve produrre una IR validabile da un verificatore.

### Backend C
Il backend C traduce la IR in C, quindi delega compilazione nativa e linking a un compilatore C installato. Il C generato è un dettaglio implementativo, non una specifica del linguaggio.

Il backend deve:
- supportare solo operazioni IR dichiarate;
- fallire con diagnostica chiara sulle operazioni non supportate;
- evitare di duplicare il controllo dei tipi;
- usare un runtime Dante per le operazioni con gestione memoria;
- non generare codice che dipenda da comportamento indefinito del C.

### Backend LLVM futuro
LLVM sarà valutato quando:
- la IR è stabile e verificata;
- la semantica dei tipi e delle chiamate è definita;
- il runtime e l'ABI sono documentati;
- esiste una suite di conformità indipendente dal backend.

## Runtime e memoria

La strategia di memoria è una decisione di linguaggio, non un dettaglio da lasciare al backend. Prima di introdurre ownership, borrowing, garbage collection o reference counting, documentare i compromessi e creare test mirati.

Fino a quel momento, non dichiarare Dante memory-safe. Tutte le allocazioni native devono avere responsabilità e lifetime espliciti nel runtime.

## Compatibilità

L'interprete, se mantenuto, è uno strumento di sviluppo e un riferimento semantico, non una seconda definizione del linguaggio. I test di conformità devono eseguire gli stessi programmi attraverso interprete e backend nativo e confrontare risultati ed errori osservabili.

## Criteri per accettare modifiche architetturali

- La modifica ha test automatici.
- Non introduce dipendenze dal backend nel frontend.
- Gli errori indicano file, riga e colonna quando disponibili.
- Le funzionalità non supportate falliscono esplicitamente.
- La documentazione descrive il comportamento effettivamente implementato.

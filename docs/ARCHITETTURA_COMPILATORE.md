# Architettura del compilatore Dante

## Stato

Implementata e congelata in v1.0 (fasi roadmap 0.2–1.0): moduli in `src/`
(`errori.js`, `diagnostica.js`, `lexer.js`, `parser.js`, `progetto.js`,
`moduli.js`, `tipi.js`, `interprete.js`, `ir.js`, `backend-c.js`,
`formatta.js`, `analizza.js`, `lsp.js`, `cli.js`, `index.js`) concatenati
da `costruisci.js` nel bundle zero-dipendenze `dante.js`; IR tipizzata
verificata come contratto tra frontend e backend C completo (strutture,
enumerazioni, dizionari, esiti, moduli e primitive della libreria
standard inclusi, ABI in `docs/ABI.md`); runtime nativo a conteggio dei
riferimenti (`docs/MEMORIA.md`); libreria standard in `libreria/*.dante`
sopra primitive interne `_nome` (interprete + IR + runtime C); toolchain
0.7 (CLI, formatter, linter, diagnostica JSON, LSP, debug) e progetti
0.8 (`dante.toml`/`dante.blocco`) sopra lo stesso frontend. Conformità
automatica interprete ↔ nativo in `test/conformita.js` (casi golden in
`test/conformita/`), sanitizer in `test/memoria.js`, strumenti in
`test/strumenti.js`, ecosistema in `test/ecosistema.js`, stabilità
1.0 in `test/stabilita.js`; CI in `.github/workflows/ci.yml` (su
GitHub aggiunto manualmente da Tushi; prima run 2026-12-24: suite
verde ubuntu/macOS, install Unix e suite Windows falliti, fix in
corso). Linux verificata; macOS/Windows NOT TESTED fino a run verde.
LLVM resta futuro. Generics definiti dall'utente rimandati (decisione in
`SPECIFICA.md`).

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

La strategia di memoria è una decisione di linguaggio, non un dettaglio
da lasciare al backend. Decisione presa in 0.5 (`docs/MEMORIA.md`):
ownership via di mezzo — conteggio dei riferimenti automatico nel runtime
C come base sicura, ownership esplicita opt-in come design futuro per le
prestazioni. Allocazione centralizzata, proprietà meccanica di
temporanei/slot/parametri/ritorni nella generazione C, verifica con
sanitizer su tutti i programmi di conformità. Limiti dichiarati: cicli di
riferimenti non raccolti, niente thread. Dante dichiara sicurezza di
memoria automatica nei percorsi coperti dai test, non una prova formale.

## Compatibilità

L'interprete, se mantenuto, è uno strumento di sviluppo e un riferimento semantico, non una seconda definizione del linguaggio. I test di conformità devono eseguire gli stessi programmi attraverso interprete e backend nativo e confrontare risultati ed errori osservabili.

## Criteri per accettare modifiche architetturali

- La modifica ha test automatici.
- Non introduce dipendenze dal backend nel frontend.
- Gli errori indicano file, riga e colonna quando disponibili.
- Le funzionalità non supportate falliscono esplicitamente.
- La documentazione descrive il comportamento effettivamente implementato.

# Contribuire a Dante

Grazie per l'interesse! Dante è un linguaggio di programmazione italiano,
staticamente tipizzato e sicuro, con filosofia stile Rust: versatile,
veloce, niente null.

## Principi

- **Italiano tecnico, parole chiave corte**: `se`, `altrimenti`, `mentre`,
  `funzione`, `scrivi`, `chiedi`. Simboli dove sono più chiari.
- **Errori in italiano umano**, sempre con posizione `file:riga:colonna`.
- **Sicurezza prima**: tipi statici, `forse` invece di null, ownership via
  di mezzo (sicurezza automatica di base, ownership solo dove serve).
- **Leggero**: zero dipendenze, gira anche su hardware umile.
- **Coerenza**: interprete, IR e backend C hanno la stessa semantica;
  ogni regola in SPECIFICA.md ha test positivi e negativi, e i programmi
  di conformità devono dare lo stesso risultato in interprete e nativo.

## Sviluppo

Il codice vive in moduli CommonJS in `src/`; `dante.js` è il bundle
generato (CLI + playground), non si modifica a mano.

```sh
node costruisci.js                      # src/ -> dante.js (dopo ogni modifica a src/)
node dante.js esempi/ciao-mondo.dante   # esegui un esempio
node dante.js --ir esempi/fibonacci.dante
node dante.js --compila esempi/spesa.dante
node test/test.js                       # test + conformità + sanitizer
node test/conformita.js                 # solo conformità (salta senza cc)
node test/memoria.js                    # solo sanitizer/memoria (skip grazioso)
python3 costruisci-playground.py        # rigenera playground.html
```

Moduli: `src/errori.js` (diagnostica), `src/lexer.js`, `src/parser.js`
(AST con span), `src/moduli.js` (import e visibilità), `src/tipi.js`
(controllo tipi = semantica supportata), `src/interprete.js`, `src/ir.js`
(IR tipizzata, verificatore, stampante), `src/backend-c.js` (runtime C a
conteggio dei riferimenti, `docs/MEMORIA.md`), `src/cli.js`,
`src/index.js`.

Ogni modifica al linguaggio deve arrivare con test in `test/test.js`
(positive e negative per la regola toccata), un caso di conformità in
`test/conformita.js` se il comportamento è osservabile, specifica aggiornata
in `SPECIFICA.md` ed esempi aggiornati in `esempi/` se cambia la sintassi.
Poi rigenera bundle e playground.

## Roadmap

- [x] 0.2 Stabilizzazione del linguaggio
- [x] 0.3 Frontend modulare e IR
- [x] 0.4 Backend nativo affidabile (Linux verificata; macOS/Windows NOT TESTED)
- [x] 0.5 Runtime e memoria (conteggio dei riferimenti, sanitizer)
- [x] 0.6 Funzionalità general purpose (moduli, strutture, enumerazioni,
  scegli, dizionari, esito; generics utente rimandati, vedi SPECIFICA.md)
- [ ] 0.7 Esperienza sviluppatore (CLI stabile, formatter, LSP)
- [ ] 0.8 Ecosistema (libreria standard, package manager)
- [ ] 1.0 Stabilità (CI multipiattaforma, specifica versionata)

Dettagli in `docs/ROADMAP_TECNICA.md` e `docs/ARCHITETTURA_COMPILATORE.md`;
ABI del backend C in `docs/ABI.md`, memoria in `docs/MEMORIA.md`.

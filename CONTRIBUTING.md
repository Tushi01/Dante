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
- **Coerenza**: interprete, IR e backend C hanno la stessa semantica
  (divergenze note in `docs/LIMITI.md`: passi interprete, libm);
  ogni regola in SPECIFICA.md ha test positivi e negativi, e i programmi di conformità devono dare lo stesso
  risultato in interprete e nativo.

## Sviluppo

Il codice vive in moduli CommonJS in `src/`; `dante.js` è il bundle
generato (CLI + playground), non si modifica a mano.

```sh
node costruisci.js                      # src/ -> dante.js (dopo ogni modifica a src/)
node dante.js esegui esempi/ciao-mondo.dante
node dante.js ir esempi/fibonacci.dante
node dante.js costruisci esempi/spesa.dante
node dante.js formatta --verifica esempi/spesa.dante
node dante.js analizza esempi/spesa.dante
node test/test.js                       # tutta la suite
node test/conformita.js                 # solo conformità (salta senza cc)
node test/memoria.js                    # solo sanitizer/memoria (skip grazioso)
node test/strumenti.js                  # solo 0.7 (CLI/formatter/linter/LSP)
node test/ecosistema.js                 # solo 0.8 (libreria/pacchetti/tutorial)
node test/sistemi.js                    # Dante Systems freestanding (QEMU se presente, SKIP dichiarati)
python3 costruisci-playground.py        # rigenera playground.html
```

Moduli (16, elenco verificato da `costruisci.js` contro `src/`):
`src/errori.js`, `src/diagnostica.js`, `src/lexer.js`, `src/parser.js`
(AST con span), `src/progetto.js` (manifesto/dipendenze/blocco),
`src/moduli.js` (import e visibilità), `src/tipi.js` (controllo tipi
= semantica supportata), `src/interprete.js`, `src/ir.js` (IR
tipizzata, verificatore, stampante), `src/backend-c.js` (runtime C a
conteggio dei riferimenti, `docs/MEMORIA.md`), `src/formatta.js`,
`src/analizza.js` (linter), `src/lsp.js`, `src/sistemi.js`
(profilo freestanding x86_64-none: IR systems, verificatore, C senza
libc, boot/IDT/switch assembly), `src/cli.js`,
`src/index.js`.

Ogni modifica al linguaggio deve arrivare con test in `test/test.js`
(positive e negative per la regola toccata), un caso di conformità in
`test/conformita.js` se il comportamento è osservabile, specifica aggiornata
in `SPECIFICA.md` ed esempi aggiornati in `esempi/` se cambia la sintassi.
Poi rigenera bundle e playground.

## Roadmap

- [x] 0.2 Stabilizzazione del linguaggio
- [x] 0.3 Frontend modulare e IR
- [x] 0.4 Backend nativo affidabile (Linux verificata allora; macOS nativo verificato in CI con 1.0.2, Windows nativo NOT TESTED)
- [x] 0.5 Runtime e memoria (conteggio dei riferimenti, sanitizer)
- [x] 0.6 Funzionalità general purpose (moduli, strutture, enumerazioni,
  scegli, dizionari, esito; generics utente rimandati, vedi SPECIFICA.md)
- [x] 0.7 Esperienza sviluppatore (CLI stabile, formatter, linter,
  diagnostica JSON, LSP, debug)
- [x] 0.8 Ecosistema (libreria standard, progetti/dipendenze bloccate,
  tutorial testato, policy di compatibilità)
- [x] 1.0 Stabilità (specifica/API congelate, CI multipiattaforma
  attiva e verde 6/6 job il 2026-12-24, installazione/release
  riproducibili verificate in CI; macOS nativo testato, Windows
  nativo NOT TESTED, vedi docs/LIMITI.md)

Dettagli in `docs/ROADMAP_TECNICA.md` e `docs/ARCHITETTURA_COMPILATORE.md`;
ABI del backend C in `docs/ABI.md`, memoria in `docs/MEMORIA.md`,
compatibilità/deprecazione in `docs/COMPATIBILITA.md`, API congelate in
`docs/API.md` (da 1.0 niente cambiamenti incompatibili in 1.x), limiti
in `docs/LIMITI.md`, rilascio in `docs/RILASCIO.md`, tutorial in
`docs/TUTORIAL.md` (gli snippet `dante` sono eseguiti dai test: se li
tocchi, devono continuare a girare). Gate unico: `node test/test.js` (include `test/sistemi.js`: vedi
`docs/QEMU_TESTING.md` e audit `docs/SYSTEMS_AUDIT.md`).

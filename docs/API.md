# API pubbliche congelate di Dante 1.0

Da Dante **1.0.0** le superfici elencate qui sono **congelate dentro la
major 1**: possono crescere in modo compatibile (nuovi comandi, nuove
funzioni di libreria, nuovi codici), ma non cambiare significato né
essere rimosse senza una nuova major. La policy completa è in
`docs/COMPATIBILITA.md`; la semantica del linguaggio in `SPECIFICA.md`
(**versione specifica 1.1**, versione linguaggio/strumenti **1.1.0**,
`dante versione` stampa `Dante 1.1.0`).

## CLI

Codici di uscita congelati: **0** ok, **1** errore del programma /
avvisi del linter / test falliti / compilazione C fallita, **2** uso
sbagliato o file sorgente non trovato.

| Comando | Contratto |
|---|---|
| `dante esegui [file] [--traccia] [--json]` | Interprete; senza file usa l'ingresso di `dante.toml`. `--traccia` su stderr, `--json` diagnostica JSON su stderr in caso di errore |
| `dante controlla [file] [--json]` | Sintassi + tipi; `--json` stampa `{"ok": bool, "diagnostiche": [...]}` |
| `dante costruisci [file] [eseguibile] [--debug] [--uscita eseguibile]` | Nativo via C (`DANTE_CC`, poi `CC`, poi `cc`/`gcc`/`clang` provati in ordine; un `DANTE_CC`/`CC` non funzionante è segnalato e ignorato se un compilatore vero esiste); sorgente C in `<eseguibile>.c`; `--debug` = `-g -O0` + `#line` Dante |
| `dante testa [file\|cartella]` | Esegue `test/*.dante` del progetto (o un file) con `verifica(condizione, messaggio)`; 1 se un test fallisce, 2 se nessun test |
| `dante formatta [file] [--scrivi\|--verifica]` | Formatter canonico idempotente; `--verifica` esce 1 se il file è da riformattare |
| `dante analizza [file] [--json]` | Linter italiano; 0 pulito, 1 con avvisi o errori |
| `dante ir file` | Stampa la IR tipizzata verificata (forma testuale **non** congelata) |
| `dante nuovo <nome>` | Crea progetto: `dante.toml`, `principale.dante`, `test/prova.dante` |
| `dante installa [cartella]` | Risolve le dipendenze e scrive `dante.blocco` |
| `dante lsp` | Server LSP su stdio (sottoinsieme sotto) |
| `dante versione` | Stampa `Dante 1.1.0` |
| `dante aiuto` / `dante --aiuto` | Aiuto CLI |

Compatibilità congelata: `dante programma.dante` (esegui) e le flag
`--compila`, `--ir`, `--controlla`, `--versione`, `-v`, `-h`, `--help`.

Variabili d'ambiente: `DANTE_CC`/`CC` (compilatore C), `DANTE_LIBRERIA`
(radice alternativa della libreria standard), `DANTE_LIMITE_PASSI`
(limite di passi dell'interprete per `esegui`/`testa`: intero `>= 0`,
`0` = nessun limite, default 2000000; valore invalido = exit 2). Le variabili di debug del
runtime nativo (`DANTE_STATISTICHE_MEMORIA`, `DANTE_LIMITE_ALLOCAZIONI`,
`DANTE_VERIFICA_MEMORIA`) sono strumenti di test, **non** API congelate.

## Superficie del linguaggio

Congelati: grammatica, precedenze e semantica di `SPECIFICA.md` v1.1 (la 1.1 dichiara l'eccezione A1 in `docs/COMPATIBILITA.md`).

- Parole chiave: `se altrimenti mentre ripeti volte per in funzione
  restituisci scrivi chiedi vero falso niente forse e o non salta
  fermati importa pubblica struttura enumerazione scegli caso prova`.
- Nomi riservati (non dichiarabili): `lunghezza aggiungi numero testo
  casuale arrotonda oppure booleano lista successo errore chiavi
  contiene rimuovi dizionario esito verifica` e le primitive interne
  con prefisso `_` (non API).
- Tipi: `numero`, `testo`, `booleano`, `niente`, `lista[T]`, `forse T`,
  `dizionario[K, V]`, `esito[T]`, strutture ed enumerazioni definite dal
  programma. Niente null: un valore che può mancare è `forse T`.
- Funzioni incorporate: `lunghezza`, `aggiungi`, `numero`, `testo`,
  `casuale`, `arrotonda`, `oppure`, `successo`, `errore`, `chiavi`,
  `contiene`, `rimuovi`, `verifica` (firme in `SPECIFICA.md`).
- Moduli: `importa "percorso.dante"`, `importa "std/<modulo>.dante"`,
  `importa "<dipendenza>/<modulo>.dante"`; visibilità con `pubblica`.
- Formato errori: `file:riga:colonna: messaggio` in italiano (testo del
  messaggio non congelato parola per parola; posizione e lingua sì).

## Libreria standard

Importata con `importa "std/<modulo>.dante"`; firme congelate:

- `std/file.dante`: `leggi_file(percorso) -> esito[testo]`,
  `scrivi_file(percorso, contenuto) -> esito[booleano]`,
  `aggiungi_a_file(percorso, contenuto) -> esito[booleano]`,
  `esiste(percorso) -> booleano`,
  `elenca_cartella(percorso) -> esito[lista[testo]]`,
  `crea_cartella(percorso) -> esito[booleano]`,
  `rimuovi_file(percorso) -> esito[booleano]`.
- `std/testo.dante`: `maiuscolo`, `minuscolo`, `taglia_spazi`,
  `dividi(testo, separatore) -> lista[testo]`,
  `unisci(pezzi, separatore) -> testo`, `contiene_testo`, `inizia_con`,
  `finisce_con`, `sostituisci` (tutti `testo -> testo`/`booleano` come in
  `SPECIFICA.md`).
- `std/matematica.dante`: `pi_greco`, `radice`, `potenza`, `assoluto`,
  `minimo`, `massimo`, `pavimento`, `soffitto`, `seno`, `coseno`.
- `std/collezioni.dante`: `inverti_numeri`, `inverti_testi`,
  `ordina_numeri`, `ordina_testi`, `primo_numero`, `primo_testo`,
  `ultimo_numero`, `ultimo_testo`, `somma_numeri`,
  `media_numeri -> esito[numero]`, `contiene_numero`, `contiene_elemento`.
- `std/tempo.dante`: `ora() -> numero` (secondi Unix interi),
  `aspetta(secondi)` (blocca il programma).

## Diagnostica strutturata

Forma congelata di ogni errore/avviso (CLI `--json` e LSP):
`{file, riga, colonna, severita, messaggio, codice}` con riga/colonna
1-based (o `null`), `severita` in `errore|avviso`. Codici stabili 1.0:

- Errori: `dante.sintassi` (lexer/parser), `dante.tipo` (controllo
  dei tipi), `dante.nome-non-definito` (variabile, funzione, tipo,
  campo o variante che non esiste), `dante.ir-non-valida`
  (verificatore IR), `dante.errore` (runtime e altri errori generici),
  `dante.manifesto` (errori `dante.toml`), `dante.dipendenze`
  (risoluzione/blocco dipendenze), `dante.verifica` (`verifica` fallita).
  La diagnostica è singola: il controllo si ferma al primo errore
  (niente recupero multi-errore, vedi `docs/LIMITI.md`).
- Avvisi del linter: `variabile-non-usata`, `funzione-non-usata`,
  `codice-irraggiungibile`, `ombra`, `nome-non-conforme`,
  `import-non-usato` (solo moduli `std/`).
- `deprecato` è riservato per future deprecazioni (nessuna in 1.0,
  non viene emesso).

## Formati di progetto

- **`dante.toml`** (sottoinsieme TOML): sezioni `[progetto]` con chiavi
  `nome` (obbligatoria), `versione`, `ingresso` (default
  `principale.dante`); `[dipendenze]` con tabelle inline
  `{ percorso = "..." }` oppure `{ git = "...", revisione = "..." }`;
  valori solo testi tra virgolette doppie; commenti `#`.
- **`dante.blocco`** (JSON, `versione: 1`): `{versione, progetto,
  dipendenze: [{nome, tipo: "percorso", percorso, impronta} |
  {nome, tipo: "git", git, revisione}]}` dove `impronta` è lo SHA-256
  di tutti i file regolari della dipendenza (ricorsiva, asset
  non-`.dante` inclusi) e `revisione` il commit esatto.
  Un lettore 1.x deve accettare blocchi `versione: 1`.

## LSP (sottoinsieme congelato)

JSON-RPC su stdio con framing Content-Length: `initialize`
(sincronizzazione completa), `textDocument/didOpen|didChange|didClose`
con `publishDiagnostics`, `textDocument/hover`,
`textDocument/completion`, `textDocument/documentSymbol`,
`shutdown`/`exit`. Rename, riferimenti e formatting LSP non esistono in
1.0 (vedi `docs/LIMITI.md`).

## Non congelati (possono cambiare in 1.x)

Primitive interne `_nome`, IR stampata, C generato, ABI interna
(`docs/ABI.md`), testo esatto dei messaggi, variabili di debug del
runtime, layout interno di `dist/`, API JavaScript del bundle
`dante.js` (usata da playground e test del repo, non un SDK pubblico).

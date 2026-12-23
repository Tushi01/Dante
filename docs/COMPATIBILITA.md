# Compatibilità e deprecazione di Dante

Dante segue il versionamento semantico (SemVer) con la regola pre-1.0
dichiarata qui sotto. Questo documento è la policy: se una modifica la
viola, o cambia la policy in questo file nella stessa modifica, o non si fa.

## Versioni

- La versione del linguaggio/strumenti è quella di `dante versione`
  (es. `Dante 0.8.0`) e sta in `src/cli.js` (`VERSIONE`).
- **Pre-1.0 (ora)**: le versioni minori `0.X` possono contenere cambiamenti
  incompatibili, ma solo se documentati qui e in `SPECIFICA.md` nella
  stessa modifica, con la migrazione spiegata. Le patch `0.X.Y` sono solo
  correzioni compatibili.
- **Da 1.0**: `MAJOR` per cambiamenti incompatibili, `MINOR` per aggiunte
  compatibili, `PATCH` per correzioni. La specifica del linguaggio e le
  API pubbliche (CLI, libreria standard, formato `dante.toml`/`dante.blocco`,
  diagnostica JSON) sono congelate dentro una major.

## Cosa è API pubblica

- Sintassi e semantica descritte in `SPECIFICA.md`.
- Sottocomandi e flag della CLI (`controlla|esegui|costruisci|testa|
  versione|formatta|analizza|nuovo|installa|lsp|ir`, `--json`, `--traccia`,
  `--debug`) e i loro codici di uscita (0/1/2).
- Funzioni pubbliche della libreria standard (`importa "std/..."`) e le
  funzioni incorporate documentate.
- Formato di `dante.toml` e `dante.blocco`, forma della diagnostica JSON
  (`{file, riga, colonna, severita, messaggio, codice}`) e i codici stabili
  di errore/avviso.
- **Non** sono API pubbliche: le primitive interne con prefisso `_`
  (es. `_leggi_file`), la IR stampata da `dante ir`, il C generato,
  i messaggi di errore parola per parola (restano in italiano e con
  posizione, ma il testo può migliorare), l'ABI interna (`docs/ABI.md`).

## Processo di deprecazione

1. La funzionalità viene marcata **deprecata** in `SPECIFICA.md` e in
   questo file, con l'alternativa consigliata.
2. Per almeno **una versione minore** continua a funzionare; dove è
   rilevabile staticamente, `dante analizza` emette un avviso del linter
   con codice `deprecato` che spiega la migrazione.
3. La rimozione avviene solo nella versione minore successiva (pre-1.0) o
   nella major successiva (da 1.0), documentata nelle note della versione.
4. Le eccezioni (bug di sicurezza o semantica evidentemente sbagliata)
   vanno dichiarate come tali qui sotto, non fatte in silenzio.

## Cambiamenti incompatibili già avvenuti

- **0.8**: nuovi nomi riservati `verifica` (funzione incorporata per i
  test) e le primitive interne `_...` della libreria standard: un programma
  che usava `verifica` come nome proprio deve rinominarlo. Aggiunti i
  sottocomandi CLI; le flag 0.6 (`--compila/--ir/--controlla/--versione`)
  restano supportate come compatibilità e non sono deprecate.
- **0.6**: parole chiave `importa`, `pubblica`, `struttura`,
  `enumerazione`, `scegli`, `caso`, `prova` e nomi incorporati
  `successo`, `errore`, `chiavi`, `contiene`, `rimuovi` riservati.
- **Pre-0.6**: blocchi con graffe `{ }` al posto dell'indentazione con
  due punti (la vecchia sintassi dà un errore che spiega la migrazione).

## Deprecazioni in corso

Nessuna.

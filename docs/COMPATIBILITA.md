# Compatibilità e deprecazione di Dante

Dante segue il versionamento semantico (SemVer). Da **1.0.0** le API
pubbliche elencate in `docs/API.md` sono congelate dentro la major 1.
Questo documento è la policy: se una modifica la viola, o cambia la
policy in questo file nella stessa modifica, o non si fa.

## Versioni

- La versione del linguaggio/strumenti è quella di `dante versione`
  (`Dante 1.1.0`) e sta in `src/cli.js` (`VERSIONE`/`VERSIONE_NUMERICA`),
  allineata a `package.json` e alla versione specifica in
  `SPECIFICA.md` (v1.1); `test/stabilita.js` verifica l'allineamento.
- **Pre-1.0 (storia)**: le minori `0.X` potevano contenere cambiamenti
  incompatibili documentati qui sotto. Le patch erano solo correzioni.
- **Da 1.0 (ora)**: `MAJOR` per cambiamenti incompatibili, `MINOR` per
  aggiunte compatibili (nuovi comandi/funzioni/codici, mai cambi di
  significato), `PATCH` per correzioni. La specifica del linguaggio e
  le API pubbliche (`docs/API.md`: CLI, libreria standard, formato
  `dante.toml`/`dante.blocco`, diagnostica JSON e codici, LSP) sono
  congelate dentro una major: un programma 1.0 valido resta valido e
  con lo stesso significato in ogni 1.x.

## Cosa è API pubblica

L'elenco congelato e completo è in `docs/API.md`. In sintesi:

- Sintassi e semantica descritte in `SPECIFICA.md` v1.1.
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
2. Per almeno **una versione minore** continua a funzionare. Il codice
   diagnostico `deprecato` è riservato a questo scopo: in 1.0 non ci
   sono deprecazioni e non viene emesso; la prima deprecazione
   rilevabile staticamente dovrà aggiungere l'avviso del linter con
   quel codice nella stessa modifica.
3. La rimozione avviene solo nella major successiva (da 1.0),
   documentata nelle note della versione e in `CHANGELOG.md`.
4. Le eccezioni (bug di sicurezza o semantica evidentemente sbagliata)
   vanno dichiarate come tali qui sotto, non fatte in silenzio.

## Deprecazioni in corso

- **Primitive interne `_nome` usate da codice utente** (avviso linter
  `deprecato` con il wrapper pubblico `std/` suggerito, Milestone D
  non rilasciata): non sono mai state API pubblica; continuano a
  funzionare dentro la major 1, la rimozione/restrizione è solo in
  una major successiva.
- **Nomi solo transitivi** da dipendenze piatte indirette (avviso
  linter `deprecato` con import diretto suggerito): la visibilità
  transitiva resta attiva dentro la major 1; renderla solo-diretta è
  una decisione da major.
- **Chiusura del leak dei tipi privati** (Milestone D): nominare un
  tipo privato di un modulo indovinando il prefisso interno
  (`modulo.TipoPrivato`) era accettato per errore contro la specifica
  di visibilità; ora è un errore statico che dichiara il nome privato.
  Eccezione dichiarata come correzione di semantica evidentemente
  sbagliata (punto 4 del processo), stessa classe dell'audit A1.

## Cambiamenti incompatibili già avvenuti

- **1.1.0 (eccezione dichiarata, audit A1)**: un contenitore vuoto
  (`[]`, `{}`, `errore(...)`, `successo(niente)`) ha ora un solo tipo
  di contenuto condiviso da tutti gli alias, determinato da tutti gli
  usi insieme (metavariabili + vincoli). Programmi che mescolavano
  tipi incompatibili attraverso alias — prima accettati per errore,
  con divergenza silenziosa interprete/nativo — sono ora rifiutati
  dal controllo statico con entrambe le posizioni citate; la correzione
  è rendere coerenti gli usi o annotare il tipo. Conseguenze dichiarate:
  contenitori mutabili invarianti anche per `forse`
  (`dizionario[K, V]` non assegnabile a `dizionario[K, forse V]`);
  una `pubblica` il cui tipo non è determinato dentro il modulo richiede
  annotazione; la cattura di un `errore(...)` mai determinato vale `0`
  dopo `scegli` (default `numero`, prima `niente`). In compenso casi
  coerenti prima rifiutati sono ora accettati (annidati annotati,
  `[successo(niente), successo(1)]`, dizionario `forse` da letterale).
  Corpus misurato (esempi, libreria, conformità, sei progetti
  realistici dell'audit): zero rotture.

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

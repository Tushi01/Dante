# Rilascio di Dante: artefatti, impronte e firma

## Artefatti riproducibili

```sh
node test/test.js        # gate unico: deve essere verde
node rilascio.js         # scrive dist/dante-<versione>.tar.gz, .zip, SHA256SUMS
```

`rilascio.js` è deterministico (manifest esplicito `ELENCO_RELEASE`
nel codice: file estranei nelle cartelle, file elencati mancanti o
symlink fanno fallire la generazione; `--uscita` dentro una cartella
del manifest, es. `src/`, è rifiutata; elenco ordinato,
timestamp fissi da `SOURCE_DATE_EPOCH` o 0, uid/gid 0, modi
normalizzati): due esecuzioni sullo stesso albero producono byte
identici e quindi le stesse impronte in `dist/SHA256SUMS`. La cartella
`.github/` non fa parte degli artefatti: la generazione funziona anche
in un clone senza workflow. La suite
(`test/stabilita.js`) verifica determinismo e impronte a ogni run.
Verifica da parte di chi scarica:

```sh
sha256sum -c SHA256SUMS   # Linux; macOS: shasum -a 256 -c SHA256SUMS
```

Installazione dagli artefatti: estrai tarball/zip, poi
`sh installa.sh` (Linux/macOS) o `installa.ps1` (Windows); serve
Node.js >= 18. Onestà: la CI verifica l'installazione **dal
checkout** del repository (stessi script e file), non estraendo gli
artefatti tarball/zip pubblicati. Da repository: `npm link` o
`node bin/dante.js` espongono il comando `dante` dichiarato in
`package.json` (npm stesso è NOT TESTED, vedi `docs/LIMITI.md`).

## Note di rilascio (template)

Ogni release pubblica le note con questa forma (la sezione
corrispondente di `CHANGELOG.md` è la fonte):

```markdown
# Dante X.Y.Z

## Novità
- ...

## Correzioni
- ...

## Compatibilità
- Cambiamenti incompatibili: nessuno / elenco con migrazione.
- Deprecazioni: nessuna / elenco (policy in docs/COMPATIBILITA.md).

## Artefatti
- dante-X.Y.Z.tar.gz / dante-X.Y.Z.zip + SHA256SUMS
- Piattaforme verificate: ... (NOT TESTED dichiarato per il resto)
- Firma: non firmata / SHA256SUMS.asc (GPG)
```

## Firma GPG (processo; chiave di Tushi)

Stato attuale (1.2.0): **release non firmate** — l'infrastruttura di firma non è
disponibile e la custodia della chiave è di Tushi: Muse non genera,
non custodisce e non usa chiavi private. Quando Tushi avrà una chiave
GPG di release, il processo è:

1. Genera gli artefatti e verifica la suite verde (sopra).
2. Tushi firma le impronte (firma distaccata ASCII-armored):
   `gpg --armor --detach-sign dist/SHA256SUMS`
   producendo `dist/SHA256SUMS.asc`.
3. Pubblica artefatti, `SHA256SUMS` e `SHA256SUMS.asc` insieme, e
   l'impronta (fingerprint) della chiave pubblica nel README/repo.
4. Chi scarica verifica: `gpg --verify SHA256SUMS.asc SHA256SUMS`
   e poi `sha256sum -c SHA256SUMS`.

Firmare `SHA256SUMS` (non i singoli artefatti) copre tutti gli
artefatti con una sola firma, purché le impronte siano verificate.

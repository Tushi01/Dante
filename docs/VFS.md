# Dante OS M9 — VFS, ramfs e FAT32 persistente

Stato: implementato e provato in QEMU (`test/sistemi.js`, prove
M9). Niente simulazioni: FAT32 reale su disco ATA PIO, scrittura
al boot1 e rilettura esatta al boot2 sulla stessa immagine,
verifica host indipendente dell'immagine (parser FAT32 nel test;
`mkfs.fat`/`mtools`/`fsck.fat` assenti in questo ambiente,
formatter host dichiarato nel test).

## VFS (`esempi/sistemi/dante-os/vfs.dante`)

Interfaccia unica in Dante sopra due montaggi:

| Montaggio | Nome percorso | Backend |
|---|---|---|
| 0 | `/ram` (o nome nudo) | ramfs esistente, invariata dietro VFS |
| 1 | `/disco` | FAT32 su ATA PIO (`fat32.dante`) |

Operazioni: `vfs_monta`, `vfs_montato`, `vfs_conta`,
`vfs_voce_campo` (metadati: nome1, nome2, dimensione, tipo
0=file/1=cartella, data grezza, cluster), `vfs_cerca_campo`,
`vfs_cartella_cluster`, `vfs_crea`, `vfs_crea_cartella`,
`vfs_cancella`, `vfs_tronca`, `vfs_apri`, `vfs_leggi_byte`,
`vfs_scrivi_byte`, `vfs_dimensione_aperta`, `vfs_sincronizza`,
`vfs_chiudi`, risoluzione percorso `vfs_risolvi_percorso`.
Errori come valori `u64`, mai panic/hang per condizioni attese:

| Codice | Significato |
|---|---|
| 0 | ok |
| 1 | non montato / nessun file aperto |
| 2 | nome o argomento invalido |
| 3 | non trovato |
| 4 | esiste già |
| 5 | pieno / disco assente / errore IO |
| 6 | chiamato da handler IRQ |
| 7 | volume corrotto (BPB, catena FAT, voce) |
| 8 | non supportato / occupato / cartella non vuota |

Nomi: ramfs 1-4 caratteri `[a-z0-9]` impacchettati in `nome1`
(compatibilità M13/M14, syscall `leggi_file` invariata); disco
8.3 (`nome1` base 8 caratteri con spazi, `nome2` estensione 3
con spazi, helper `fat32_nome8` per i letterali oltre 2^53).
Cartella = cluster directory FAT32 (0 = radice); ramfs accetta
solo la radice (niente sottocartelle, dichiarato).

Un solo file aperto in tutto il VFS (dichiarato): apertura
concorrente, `cancella`/`tronca` con file aperto = errore 8.
Ogni operazione pubblica gira con interrupt disabilitati (IF
preservato): shell e syscall utente non si interlacciano dentro
un'operazione; prezzo dichiarato: IRQ ritardati durante le
operazioni disco (byte seriali persi contati dal driver).
La syscall `leggi_percorso` gira in handler con IF=0 (gate
interrupt, nessun rientro IRQ): il contesto è dichiarato a
`fat32_consenti_syscall`/`disco_consenti_syscall`, la guardia
handler resta attiva per gli IRQ veri.

Percorsi: buffer 64 byte in heap (`inizio_heap+201728`), shell e
syscall copiano il percorso e risolvono con la stessa logica:
`/disco/SUB/FILE.TXT`, `/ram/nota`, nome nudo = file ramfs,
barra finale = cartella da creare, solo montaggio = radice.
Componenti `.`/`..` rifiutati (dichiarato).

## FAT32 (`esempi/sistemi/dante-os/fat32.dante`)

- Mount con BPB validato stretto: salto, firma 0x55AA, byte per
  settore 512, settori per cluster potenza di due 1..128,
  riservati ≥1, FAT 1..4, root entries e FAT-size-16 a zero
  (altrimenti non è FAT32), media, totale settori ≤ disco,
  firma estesa 0x29, stringa `FAT32   `, cluster radice in
  range, FAT abbastanza grande da coprire tutti i cluster.
  Ogni campo ostile = errore 7 al mount, nessuna scrittura.
  Volumi con layout FAT32 ma meno di 65525 cluster sono accettati
  (dichiarato); l'immagine del test è FAT32 vero (68874 cluster).
- Catene FAT percorse con limite passi = numero cluster: loop =
  errore 7, mai hang; cluster fuori range e bad cluster
  rifiutati prima dell'uso. Cancellazione: l'intera catena è
  validata prima di liberare, su corruzione la FAT resta intatta.
- Directory radice e sottocartelle (catena di cluster, estensione
  automatica), voci `.`/`..`, cancellazione cartella solo se
  vuota, slot cancellati riusati, cluster riusati.
- File: crea/leggi/scrivi per byte con offset, estensione
  multi-cluster, buchi azzerati esplicitamente (mai residui di
  file cancellati), tronca, cancella, dimensione max 4 MiB
  dichiarata, voce con dimensione oltre la catena = corrotto (7).
- Cache di un settore in heap (`inizio_heap+201216`): flush con
  FLUSH CACHE ATA a ogni cambio settore sporco, scritture FAT
  specchiate sulla seconda FAT, FSInfo marcato "sconosciuto"
  (0xFFFFFFFF) alla sincronizzazione dopo una mutazione invece
  di un conteggio stantio.
- Nomi 8.3 dichiarati: LFN assente (voci LFN esistenti saltate
  in lettura, mai create), minuscole convertite in maiuscole dai
  percorsi, nomi riservati CON/PRN/AUX/NUL/COM1-9/LPT1-9
  rifiutati. Timestamp fisso dichiarato 2026-01-01 00:00:00
  (niente RTC): data grezza 23585 nei metadati.
- Niente partizioni (volume a settore 0), niente journaling:
  una scrittura interrotta a metà può lasciare il volume
  incoerente (dichiarato). Sincronizzazione esplicita a
  `chiudi`/`sincronizza`; la shell chiude a ogni comando.

## Shell e syscall

Shell Dante OS: `monta`, `elenco [PERCORSO]`, `crea PERCORSO`
(barra finale = cartella), `scrivi PERCORSO TESTO` (file deve
esistere, contenuto sostituito), `leggi PERCORSO` (max 4096 byte
stampati, dichiarato), `cancella PERCORSO`. Mount FAT32
automatico al boot se il disco è presente e il BPB è valido;
`monta` riprova e mostra il codice errore. Nomi nudi = ramfs,
transcript M14 compatibile.

Syscall ABI v1 estesa (docs/UTENTE.md): numero 6
`leggi_percorso(ptr_nome, ptr_out, lunghezza)`, percorso VFS
null-terminato max 63 byte, errore -7 percorso invalido/non
trovato/occupato. Numeri 1-5 invariati.

## Prove

| Funzionalità | Stato | Prova |
|---|---|---|
| VFS mount/file/cartella/metadati/errori valori | fatto | QEMU `fat32.dante`: ramfs dietro VFS crea/scrivi/leggi/cancella, codici 3/4 |
| FAT32 BPB validato, mount | fatto | sonde BPB ostili x6 = errore 7, disco assente = 5 |
| Crea/leggi/scrivi/cancella, subdir, multi-cluster | fatto | SUB/DATI.BIN 5000 byte pattern esatto, host parser |
| Persistenza riavvio stessa immagine | fatto | boot1 FAT32-OK, boot2 FAT32-PERSISTE-OK, PERSIST.TXT 3000 byte esatti host+kernel |
| Cancellazione e riuso slot/cluster | fatto | TEMP cancellato, NUOVO riusa, elenco host esatto |
| Catena loop / cluster fuori range | fatto | errore 7, FAT intatta verificata host |
| Nomi invalidi/riservati | fatto | CON.TXT errore 2 kernel e shell |
| Shell file su VFS/FAT + subdir | fatto | transcript socket boot1/boot2 esatta |
| Syscall utente leggi_percorso | fatto | utente-vfs ring3 legge SHELL.TXT, sonde -7/-2 |
| LFN, partizioni, journaling, RTC | non fatto | limiti dichiarati sopra |
| fsck.fat/mtools host | NOT TESTED | assenti nell'ambiente; parser host indipendente nel test |
| Hardware reale, CI QEMU | NOT TESTED | workflow non pushato, dichiarato |

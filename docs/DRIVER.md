# Dante OS — architettura driver (M6)

Driver modulari in Dante in `esempi/sistemi/dante-os/`, composti da
`principale.dante`. Assembly/C restano confinati a bootstrap e
intrinseci hardware verificati (`pericoloso`): la logica dei driver
è Dante.

## Interfaccia comune

- Ogni driver espone `<nome>_inizializza(...) -> u64`: codice errore
  `0` = ok. Idempotente: una seconda chiamata non reinizializza né
  distrugge stato (seriale/pci/disco) o lo azzera in modo dichiarato
  (tastiera). Inizializzazione solo da `avvio`/main, mai da handler.
- Errori come valori `u64`, mai panic/hang per condizioni attese:
  `1` non inizializzato o partizione heap non valida, `2` argomento
  fuori range, `3` timeout (attese sempre limitate), `4` dispositivo
  assente o errore hardware, `5` chiamato da handler IRQ.
- Sincronizzazione dichiarata per driver: produttore/consumatore
  unico per i ring IRQ (seriale/tastiera, leggi-e-azzera atomico con
  IF preservato), polling sincrono a chiamante unico per pci/disco
  (niente IRQ del dispositivo, IF mai lasciato diverso da come
  trovato), programmazione one-shot per pit.
- Stato privato nel modulo (globali systems non `pubblica`), buffer
  di proprietà del driver in partizioni heap fisse verificate contro
  `fine_heap` e contro le partizioni vicine: nessun puntatore del
  chiamante viene scritto.
- Layout heap Dante OS: tabella+stack scheduler 0..124 KiB, ring
  RX+riga shell 104..128 KiB, ramfs 128 KiB..197632, tabella PCI
  197632..200704, buffer disco 200704..201216, cache settore
  FAT32 201216..201728, buffer percorso VFS 201728..201792,
  guard stack kernel utente slot 4 a 217088 (stack 221184), tabella processi 237568, guard slot 5 a 241664 (stack 245760..262144), bitmap allocatore 256 KiB. Partizioni fisse dichiarate, niente proprietà dinamica.

## Driver

| Funzionalità | Stato | Prova |
|---|---|---|
| COM1 seriale TX polling con timeout, RX IRQ4 ring 256B, persi contati | implementato M13/M14, `seriale_inizializza -> u64` M6 | QEMU M14 shell socket+sendkey, transcript esatta |
| PS/2 tastiera IRQ1, E0, leggi-e-azzera atomico | implementato M13, `tastiera_inizializza -> u64` M6 | QEMU M14 sendkey, M11b TASTO-30 |
| PIT 8254 canale 0 modo 3, divisore validato 1..65536 | modulo `pit.dante` M6 (prima inline in principale) | QEMU M14 tick shell, M11b TIMER-5, race M6 a 1 kHz |
| PCI enumerazione meccanismo 1 (0xCF8/0xCFC), scan 256 bus × 32 slot × funzioni multifunzione, vendor/device/classe/BAR0-5 letti, tabella 32 voci + troncati contati | implementato M6 `pci.dante` | QEMU M6: host 8086:1237 a 00:00.0 classe bridge, IDE 8086:7010 classe mass-storage, BAR4 IO letto; argomenti fuori range rifiutati; coppia config atomica cli/IF provata con IRQ concorrente |
| Block device ATA PIO LBA28 master primario: IDENTIFY, settori totali, lettura/scrittura 1 settore, FLUSH CACHE, timeout limitati, ERR/DF con registro errore | implementato M6 `disco.dante`, intrinseci `leggi/scrivi_porta_u16` nuovi | QEMU M6: magic+pattern settore 0 verificati, scrittura settore 1+flush+rilettura e byte verificati nel file immagine dal test; disco assente e CD-ROM ATAPI = errore 4 dichiarato, niente hang |
| Filesystem FAT32 su ATA PIO via VFS (M9, docs/VFS.md) | implementato `fat32.dante`+`vfs.dante`, mount automatico boot + shell monta | QEMU boot1/boot2 persistenza, verifica host immagine, sonde BPB/loop |
| virtio-blk | NON implementato, rimandato dichiarato | — |
| APIC locale / IOAPIC | NON implementato, rimandato dichiarato (PIC resta) | — |
| DMA, bus mastering, MSI | NON implementati | — |

## Scelta block device: ATA PIO invece di virtio-blk legacy

ATA PIO sul canale primario legacy (porte 0x1F0..0x1F7) non richiede
BAR/MMIO, negoziazione feature, virtqueue in memoria DMA-coerente né
descriptor chain: polling deterministico, superficie di race minima,
verificabile in QEMU (piix3-ide) con immagine raw. virtio-blk legacy
richiederebbe BAR0 IO da PCI, reset/feature/queue setup e buffer DMA
con barriere: più codice e più modi di sbagliare per la stessa prova
di lettura/scrittura settore. Rimandato a quando serviranno DMA o
prestazioni; l'interfaccia `disco_*` (settori, buffer del driver,
codici errore) è il confine da mantenere.

Limiti ATA dichiarati: solo master primario, solo LBA28 (≤2^28
settori), un settore per chiamata, polling (CPU occupata durante il
trasferimento), niente ATAPI, niente slave/secondario, timeout in
iterazioni di lettura status (non tempo calibrato: su QEMU il
dispositivo risponde sempre, il percorso timeout è limitato per
costruzione ma NOT TESTED a runtime).

## APIC: valutato e rimandato

Local APIC timer e IOAPIC sono MMIO a 0xFEE00000/0xFEC00000, fuori
dall'identity map 1 GiB. `mappa_pagina` (M5) rifiuta deliberatamente
`pa >= 1 GiB` (guardia anti-alias) e non imposta i bit PCD/PWT:
mappare APIC con quella API darebbe una pagina cacheable WB, sbagliata
per MMIO. Servono prima: una `mappa_mmio` dedicata (allowlist fisico,
PCD/PWT, mai eseguibile), intrinseci MSR tipizzati per
IA32_APIC_BASE, e per IOAPIC il parsing ACPI MADT (indirizzi e
override IRQ non assumibili) più disabilitazione PIC e vettore
spurio. Indebolire la guardia M5 per farci passare APIC sarebbe la
scorciatoia sbagliata. Il PIC 8259 rimappato resta il controllore
interrupt: provato da M11b/M14. APIC è il candidato naturale dopo
`mappa_mmio`, che serve anche ai BAR MMIO PCI.

## Limiti onesti M6

- PCI: niente sizing BAR (scritture 0xFFFFFFFF evitate di proposito),
  niente assegnazione risorse, niente capability/PCIe ECAM, tabella
  fissa 32 dispositivi (oltre: contati, non registrati), config
  space solo meccanismo 1.
- Disco: vedi limiti ATA sopra. Da M9 filesystem FAT32 su disco
  via VFS (docs/VFS.md), volume a settore 0, nessuna partizione.
- QEMU i440fx/piix3 è la piattaforma provata; hardware reale
  NOT TESTED. CI QEMU NOT TESTED (workflow non pushato, dichiarato).

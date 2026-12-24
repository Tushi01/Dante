# Tutorial di Dante (v1.0)

Dante è un linguaggio di programmazione con sintassi in italiano: parole
chiave corte, blocchi con graffe come Rust e Go, tipi statici sicuri,
niente null, compilazione nativa. Questo tutorial è **testato**: ogni
blocco di codice `dante` qui sotto viene eseguito dalla suite
(`test/ecosistema.js`), e i blocchi `dante-errore` devono fallire con un
errore italiano. Gli esempi completi sono in `esempi/`, la specifica in
`SPECIFICA.md`.

Provalo subito: apri `playground.html` nel browser, oppure da terminale:

```sh
node dante.js esegui esempi/spesa.dante     # interprete
node dante.js controlla esempi/voto.dante   # solo sintassi + tipi
node dante.js costruisci esempi/spesa.dante # eseguibile nativo via C
node dante.js versione                      # Dante 1.0.0
```

## 1. Scrivi, variabili, chiedi

```dante
nome = "Tushi"
voto = 24
scrivi "Ciao " + nome + ", voto:", voto
verifica(voto >= 18, "promosso")
```

`chiedi "domanda"` legge una riga da tastiera (sempre testo: convertila
con `numero(...)` se ti serve un numero).

```dante
nome = chiedi "Come ti chiami?"
scrivi "Ciao", nome
```

## 2. Decisioni e cicli

```dante
voto = 16
se voto >= 18 {
    scrivi "Promosso!"
} altrimenti se voto >= 15 {
    scrivi "Quasi: riprova, ci sei vicino."
} altrimenti {
    scrivi "Bocciato, ma non mollare."
}

totale = 0
per i in [1, 2, 3, 4] {
    totale += i
}
verifica(totale == 10, "somma 1..4")
ripeti 3 volte {
    scrivi "ciao"
}
```

## 3. Funzioni e tipi

Le annotazioni di tipo sono facoltative per i parametri (senza, sono
`numero`), ma consigliate: gli errori si scoprono prima di eseguire.

```dante
funzione doppio(n: numero) -> numero {
    restituisci n * 2
}

funzione saluta(nome: testo) -> testo {
    restituisci "Ciao " + nome
}

scrivi doppio(21), saluta("Tushi")
verifica(doppio(21) == 42, "doppio")
```

I tipi non si mescolano: questo programma viene rifiutato prima di partire.

```dante-errore
voto: numero = "ventiquattro"
scrivi voto
```

## 4. Liste e dizionari

```dante
spesa = ["pane", "latte"]
aggiungi(spesa, "uova")
scrivi lunghezza(spesa), spesa[0], spesa

prezzi = {"pane": 2, "latte": 1}
prezzi["uova"] = 3
scrivi oppure(prezzi["pane"], 0), prezzi["vino"], contiene(prezzi, "latte")
verifica(lunghezza(prezzi) == 3, "tre prodotti")
```

Leggere una chiave assente dà `niente`, mai un crash: è un `forse numero`.

## 5. Niente null: forse

Un valore che può mancare è `forse numero` e va gestito esplicitamente.

```dante
funzione cerca_voto(nome: testo) -> forse numero {
    se nome == "Tushi" {
        restituisci 30
    }
    restituisci niente
}

voto = cerca_voto("Tushi")
se voto != niente {
    scrivi "Voto trovato:", voto
}
scrivi "Con riserva:", oppure(cerca_voto("Sconosciuto"), 18)
```

## 6. Strutture, enumerazioni, scegli

```dante
struttura Persona {
    nome: testo
    eta: numero
}

enumerazione Semaforo {
    Rosso
    Giallo
    Verde
}

tushi = Persona(nome: "Tushi", eta: 20)
tushi.eta += 1
scrivi tushi

scegli Semaforo.Verde {
    caso Semaforo.Rosso { scrivi "fermati" }
    caso Semaforo.Giallo { scrivi "rallenta" }
    caso Semaforo.Verde { scrivi "vai" }
}
```

`scegli` è esaustivo: se manca un caso, il compilatore te lo dice.

## 7. Errori come valori: esito e prova

```dante
funzione dividi(a: numero, b: numero) -> esito[numero] {
    se b == 0 {
        restituisci errore("divisione per zero")
    }
    restituisci successo(a / b)
}

funzione media(totale: numero, quanti: numero) -> esito[numero] {
    risultato = prova dividi(totale, quanti)
    restituisci successo(risultato * 2)
}

scegli media(10, 2) {
    caso successo(valore) { scrivi "risultato:", valore }
    caso errore(messaggio) { scrivi "errore:", messaggio }
}
scrivi media(10, 0)
```

## 8. Moduli tuoi e libreria standard

Un modulo è un file `.dante`: solo le dichiarazioni `pubblica` si vedono
fuori. La libreria standard si importa con il prefisso `std/` (da
terminale e nel nativo; nel playground i moduli non sono disponibili).

```dante
importa "std/testo.dante"
importa "std/matematica.dante"
importa "std/collezioni.dante"

scrivi maiuscolo("caffè"), dividi("pane,latte", ",")
scrivi radice(16), potenza(2, 10), pi_greco
voti = [24, 30, 18]
scrivi ordina_numeri(voti), media_numeri(voti), primo_numero(voti)
verifica(media_numeri(voti) == successo(24), "media dei voti")
```

File e cartelle restituiscono `esito`: gli errori sono valori, non crash.

```dante
importa "std/file.dante"

funzione leggi_tutto(percorso: testo) -> esito[testo] {
    contenuto = prova leggi_file(percorso)
    restituisci successo(contenuto)
}

scrivi scrivi_file("appunti.txt", "ciao file")
scrivi leggi_tutto("appunti.txt"), esiste("appunti.txt")
scrivi leggi_file("mai-esistito.txt")
```

Moduli della libreria: `std/file.dante` (leggi_file, scrivi_file,
aggiungi_a_file, esiste, elenca_cartella, crea_cartella, rimuovi_file),
`std/testo.dante` (maiuscolo, minuscolo, taglia_spazi, dividi, unisci,
contiene_testo, inizia_con, finisce_con, sostituisci),
`std/matematica.dante` (radice, potenza, assoluto, minimo, massimo,
pavimento, soffitto, seno, coseno, pi_greco), `std/collezioni.dante`
(inverti/ordina/primo/ultimo per numeri e testi, somma_numeri,
media_numeri, contiene_numero, contiene_elemento), `std/tempo.dante`
(ora, aspetta).

## 9. Strumenti: formatta, analizza, testa, debug

```sh
node dante.js formatta programma.dante            # stampa formattato
node dante.js formatta --scrivi programma.dante   # riscrive il file
node dante.js analizza programma.dante            # linter (avvisi italiani)
node dante.js controlla --json programma.dante    # diagnostica JSON
node dante.js esegui --traccia programma.dante    # traccia riga per riga
node dante.js costruisci --debug programma.dante  # simboli -g per gdb
node dante.js lsp                                 # server LSP per editor
```

I test sono file `.dante` in `test/` che usano `verifica(condizione,
"messaggio")`: se una verifica è falsa, il test fallisce.

```dante
funzione quadrato(n: numero) -> numero {
    restituisci n * n
}

verifica(quadrato(5) == 25, "quadrato di 5")
verifica(quadrato(0) == 0, "quadrato di 0")
scrivi "tutti i test ok"
```

## 10. Progetti e dipendenze

```sh
node dante.js nuovo mio-progetto   # crea dante.toml + principale + test
cd mio-progetto
node ../dante.js esegui            # senza file: ingresso dal manifesto
node ../dante.js testa             # esegue test/*.dante
node ../dante.js installa          # risolve dipendenze, scrive dante.blocco
```

Il manifesto `dante.toml` dichiara nome, ingresso e dipendenze (percorso
locale o git con revisione bloccata); `dante.blocco` blocca impronte e
commit, così il progetto si ricostruisce uguale ovunque, anche offline
per le dipendenze locali:

```toml
[progetto]
nome = "mio-progetto"
versione = "0.1.0"
ingresso = "principale.dante"

[dipendenze]
utilita = { percorso = "../utilita" }
rete = { git = "https://esempio/rete.git", revisione = "abc123" }
```

Poi nel codice: `importa "utilita/saluti.dante"`.

## Dove andare dopo

- `SPECIFICA.md`: grammatica, tipi, semantica, strumenti, limiti onesti.
- `docs/COMPATIBILITA.md`: versioni e processo di deprecazione.
- `esempi/`: programmi completi, inclusi moduli e libreria standard.
- `docs/ROADMAP_TECNICA.md`: dove sta andando Dante (prossimo: 1.0).

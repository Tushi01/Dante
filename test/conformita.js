'use strict';
// Harness di conformità (0.2/0.4, golden 1.0): gli stessi programmi girano
// nell'interprete e compilati in nativo via C; stdout, stderr e codice di
// uscita devono coincidere. I casi in conformita/*.dante hanno anche lo
// stdout atteso congelato in *.atteso.txt (vedi conformita/LEGGIMI.md) e
// vengono verificati contro il golden anche senza compilatore C: senza cc
// la parte nativa salta con un messaggio chiaro (SKIP, non PASS).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { eseguiDante, generaC, ErroreDante, scegliCompilatoreC,
} = require('../dante.js');

const PROGRAMMI = [
  ['aritmetica e precedenze', 'scrivi 2 + 3 * 4\nscrivi (2 + 3) * 4\nscrivi 10 - 4 - 3\nscrivi -2 * 3'],
  ['formato numeri', [
    'scrivi 0.1 + 0.2', 'scrivi 1 / 3', 'scrivi 1234567',
    'scrivi 1000000 * 1000000 * 1000000 * 1000', 'scrivi 1 / 1000000',
    'scrivi 1 / 10000000', 'scrivi 2.5', 'scrivi 0 * -1',
    'scrivi 10 % 3', 'scrivi -10 % 3', 'scrivi 7 / 2',
  ].join('\n')],
  ['testi e unicode', 'scrivi lunghezza("caffè"), "caffè"[4]\nper c in "aèb" { scrivi c }\nscrivi "à" > "z"\nscrivi "a\\nb"'],
  ['nomi greci e NFD (A10)', 'α = 2\nβ = 3\ncitta\u0300 = "Roma"\nscrivi α + β, città'],
  ['virgola finale e %= (A14)', 'x = [1, 2,]\nn = 10\nn %= 3\nscrivi x, n'],
  ['CR solo fine riga (A14)', 'x = 1\rscrivi x + 1\r'],
  ['concatenazioni', 'scrivi "voto: " + 30\nscrivi 30 + " punti"\nx = "ciao"\nx += 3\nscrivi x'],
  ['liste base', 'spesa = ["pane", "latte"]\naggiungi(spesa, "uova")\nscrivi lunghezza(spesa), spesa[0], spesa\nper cosa in spesa { scrivi "-", cosa }'],
  ['scrivi: istantanea prima di mutazione nello stesso scrivi (audit C-04 residuo)', 'd = {"a": 1}\nscrivi d, rimuovi(d, "a")\nscrivi d\nx = [1, 2]\nfunzione muta(l: lista[numero]) -> booleano { aggiungi(l, 3); restituisci vero }\nscrivi x, muta(x)\nscrivi x'],
  ['liste alias e annidate', 'a = [1, 2]\nb = a\naggiungi(b, 3)\nscrivi a, lunghezza(a)\ngriglia = [[1, 2], [3]]\nscrivi griglia, griglia[1][0]'],
  ['lista vuota annotata e raffinata', 'x: lista[numero] = []\naggiungi(x, 7)\ny = []\naggiungi(y, "a")\nscrivi x, y[0], lunghezza(y)'],
  ['per su lista viva', 'l = [1, 2]\nper x in l {\n    se lunghezza(l) < 5 { aggiungi(l, x + 10) }\n    scrivi x\n}\nscrivi l'],
  ['forse numero', 'x: forse numero = niente\nscrivi x, oppure(x, 18), x == niente\ny: forse numero = 7\nse y != niente e y > 5 { scrivi y + 1 }\nscrivi y == 7, y != 8'],
  ['forse testo booleano lista', 't: forse testo = "ciao"\nb: forse booleano = niente\nl: forse lista[numero] = [1, 2]\nscrivi t, b, l, oppure(b, vero)'],
  ['forse riassegnato nel ramo ristretto', 'x: forse numero = 3\nmentre x != niente {\n    scrivi x\n    x += 1\n    se x > 4 { x = niente }\n}\nse x == niente { scrivi "finito" }'],
  ['forse restringimento altrimenti se (A9)', 'funzione descrivi(x: forse numero) -> testo {\n    se x == niente { restituisci "assente" } altrimenti se x > 5 { restituisci "grande" } altrimenti { restituisci "piccolo" }\n}\nscrivi descrivi(niente), descrivi(7), descrivi(3)'],
  ['lista di forse', 'voti = [30, niente, 18]\nper v in voti { scrivi oppure(v, 0) }\nscrivi voti'],
  ['controllo di flusso', 'i = 0\nmentre i < 6 {\n    i += 1\n    se i == 2 { salta }\n    se i == 5 { fermati }\n    scrivi i\n}\nripeti 2.5 volte { scrivi "giro" }\nripeti -1 volte { scrivi "mai" }\nscrivi "fine"'],
  ['cortocircuito e/o', 'se falso e 1 / 0 == 0 { scrivi "no" } altrimenti { scrivi "ok e" }\nse vero o 1 / 0 == 0 { scrivi "ok o" }'],
  ['funzioni e ricorsione mutua', [
    'funzione pari(n: numero) -> booleano { se n == 0 { restituisci vero } restituisci dispari(n - 1) }',
    'funzione dispari(n: numero) -> booleano { se n == 0 { restituisci falso } restituisci pari(n - 1) }',
    'scrivi pari(10), dispari(7)',
  ].join('\n')],
  ['funzione void, globale letta, parametro ombra', [
    'base = 100',
    'funzione saluta(base: testo) { scrivi "ciao", base }',
    'funzione leggi() -> numero { restituisci base + 1 }',
    'saluta("Tushi")',
    'scrivi leggi(), base',
  ].join('\n')],
  ['funzione con lista per riferimento', 'funzione riempi(l: lista[numero]) { aggiungi(l, 99) }\nx = [1]\nriempi(x)\nscrivi x'],
  ['scope: ramo non eseguito e per dopo il ciclo', [
    'se falso { y = 5 }',
    'scrivi y',
    'per i in [10, 20] { scrivi i }',
    'scrivi "ultimo", i',
    'se vero { z = "dentro" }',
    'scrivi z',
  ].join('\n')],
  ['conversioni', 'scrivi numero(" 42 "), numero("1e3"), numero(7), testo(30), testo(vero), arrotonda(2.5), arrotonda(-2.5), arrotonda(-2.6)'],
  ['chiedi con risposte', 'nome = chiedi "Come ti chiami?"\neta = numero(chiedi "Età?")\nscrivi "Ciao", nome, eta + 1', ['Tushi', '20']],
  ['programma vuoto', '# solo un commento\n'],
  ['errore divisione per zero', 'scrivi "prima"\nx = 1 / 0\nscrivi "dopo"'],
  ['errore resto per zero', 'x = 5 % 0'],
  ['errore indice fuori lista', 'l = [1, 2]\nscrivi l[5]'],
  ['errore indice frazionario', 'l = [1, 2]\nscrivi l[0.5]'],
  ['errore numero non valido', 'x = numero("abc")\nscrivi x'],
  ['errore casuale non valido', 'x = casuale(5, 1)\nscrivi x'],
  ['errore ricorsione infinita', 'funzione gira(n: numero) -> numero { restituisci gira(n + 1) }\nscrivi gira(0)'],
  // 0.6: strutture, enumerazioni, scegli, dizionari, esito
  ['struttura base e alias', [
    'struttura Persona { nome: testo',
    '    eta: numero }',
    'p = Persona(nome: "Tushi", eta: 20)',
    'q = p',
    'q.eta += 1',
    'scrivi p, p.nome, p.eta, p == q',
    'altra = Persona(eta: 30, nome: "Ada")',
    'scrivi altra, p == altra',
  ].join('\n')],
  ['struttura annidata e lista di strutture', [
    'struttura Punto { x: numero',
    '    y: numero }',
    'struttura Segmento { inizio: Punto',
    '    fine: Punto }',
    's = Segmento(inizio: Punto(x: 0, y: 0), fine: Punto(x: 3, y: 4))',
    's.fine.x = 30',
    'scrivi s, s.inizio.x, s.fine.x',
  ].join('\n')],
  ['tipo ricorsivo via lista', [
    'struttura Nodo { valore: numero',
    '    figli: lista[Nodo] }',
    'radice = Nodo(valore: 1, figli: [Nodo(valore: 2, figli: [])])',
    'aggiungi(radice.figli, Nodo(valore: 3, figli: []))',
    'scrivi radice.valore, lunghezza(radice.figli), radice.figli[1].valore',
  ].join('\n')],
  ['enumerazione semplice e scegli esaustivo', [
    'enumerazione Colore { Rosso',
    '    Verde',
    '    Blu }',
    'funzione nome(c: Colore) -> testo {',
    '    scegli c {',
    '        caso Colore.Rosso { restituisci "rosso" }',
    '        caso Colore.Verde { restituisci "verde" }',
    '        caso Colore.Blu { restituisci "blu" }',
    '    }',
    '}',
    'per c in [Colore.Rosso, Colore.Blu] { scrivi c, nome(c), c == Colore.Rosso }',
  ].join('\n')],
  ['enumerazione con valori e catture', [
    'enumerazione Forma { Cerchio(numero)',
    '    Rettangolo(numero, numero) }',
    'per f in [Forma.Cerchio(3), Forma.Rettangolo(2, 5)] {',
    '    scegli f {',
    '        caso Forma.Cerchio(r) { scrivi "cerchio", r }',
    '        caso Forma.Rettangolo(base, altezza) { scrivi "rettangolo", base * altezza }',
    '    }',
    '}',
    'scrivi Forma.Cerchio(3) == Forma.Cerchio(3), Forma.Cerchio(3) == Forma.Cerchio(4)',
  ].join('\n')],
  ['scegli su numero testo booleano', [
    'scegli 2 { caso 1 { scrivi "uno" } caso 2 { scrivi "due" } altrimenti { scrivi "altro" } }',
    'scegli "ciao" { caso "ciao" { scrivi "saluto" } altrimenti { scrivi "altro" } }',
    'scegli vero { caso vero { scrivi "sì" } caso falso { scrivi "no" } }',
    'scegli -3 { caso -3 { scrivi "meno tre" } altrimenti { scrivi "altro" } }',
    'scegli 9 { caso n { scrivi "catturato", n } }',
  ].join('\n')],
  ['scegli su forse con cattura ristretta', [
    'x: forse numero = niente',
    'scegli x { caso niente { scrivi "vuoto" } caso v { scrivi "pieno", v } }',
    'x = 7',
    'scegli x { caso niente { scrivi "vuoto" } caso v { scrivi "pieno", v + 1 } }',
  ].join('\n')],
  ['dizionario completo', [
    'd = {"pane": 2, "latte": 1}',
    'd["uova"] = 6',
    'd["pane"] += 1',
    'scrivi d, lunghezza(d), oppure(d["pane"], 0), d["vino"], contiene(d, "latte")',
    'per k in d { scrivi k, oppure(d[k], 0) }',
    'scrivi rimuovi(d, "latte"), rimuovi(d, "vino"), chiavi(d), d',
  ].join('\n')],
  ['dizionario vuoto annotato e chiavi numero', [
    'd: dizionario[numero, testo] = {}',
    'd[1] = "uno"',
    'd[2] = "due"',
    'scrivi d, oppure(d[2], "?"), d[3]',
    'vuoto: dizionario[testo, numero] = {}',
    'scrivi vuoto, lunghezza(vuoto)',
  ].join('\n')],
  ['dizionario vuoto raffinato da assegnazione', 'd = {}\nd["a"] = 1\nd["b"] = 2\nscrivi d, oppure(d["a"], 0)'],
  // A1 (1.1.0): metavariabili condivise dagli alias, casi A8 accettati
  ['A1 alias coerente contenitore vuoto', 'x = []\ny = x\naggiungi(x, 1)\naggiungi(y, 2)\nscrivi x, y'],
  ['A1 annidato annotato e niente+valore', 'x: lista[lista[numero]] = [[]]\naggiungi(x[0], 1)\ny = []\naggiungi(y, niente)\naggiungi(y, 2)\nscrivi x, y, oppure(y[0], 0) + 1'],
  ['A1 esiti e dizionario forse da letterale', 'x = [successo(niente), successo(1)]\nd: dizionario[testo, forse numero] = {"a": niente}\nscrivi x, oppure(d["a"], 0)'],
  ['A1 lettura prima del riempimento', 'x = []\nper elemento in x { scrivi elemento + 1 }\naggiungi(x, 1)\nscrivi x[0] + 1'],
  ['A1 vuoto mai riempito default numero', 'x = []\nd = {}\nscrivi x, lunghezza(x), d, chiavi(d), _primo(x)'],
  // audit C-01: chiave assente e valore niente coincidono (forse V, non forse forse V)
  ['dizionario di forse: lettura, chiave assente, scegli', [
    'd: dizionario[testo, forse numero] = {}',
    'd["a"] = niente',
    'd["b"] = 5',
    'scrivi d, d["a"], d["b"], d["c"], oppure(d["a"], 0), oppure(d["b"], 0), contiene(d, "a"), contiene(d, "c")',
    'scegli d["b"] { caso niente { scrivi "niente" } caso v { scrivi v } }',
    'scegli d["c"] { caso niente { scrivi "niente" } caso v { scrivi v } }',
  ].join('\n')],
  ['esito successo errore e scegli', [
    'funzione dividi(a: numero, b: numero) -> esito[numero] {',
    '    se b == 0 { restituisci errore("divisione per zero") }',
    '    restituisci successo(a / b)',
    '}',
    'scrivi dividi(8, 2), dividi(1, 0)',
    'scegli dividi(9, 3) { caso successo(v) { scrivi "ok", v } caso errore(m) { scrivi "ko", m } }',
    'scegli dividi(9, 0) { caso successo(v) { scrivi "ok", v } caso errore(m) { scrivi "ko", m } }',
    'scrivi dividi(8, 2) == dividi(8, 2), dividi(1, 0) == dividi(2, 0)',
  ].join('\n')],
  ['prova propaga errore', [
    'funzione dividi(a: numero, b: numero) -> esito[numero] {',
    '    se b == 0 { restituisci errore("zero!") }',
    '    restituisci successo(a / b)',
    '}',
    'funzione calcola(b: numero) -> esito[numero] {',
    '    x = prova dividi(10, b)',
    '    restituisci successo(x + 1)',
    '}',
    'scrivi calcola(2), calcola(0)',
  ].join('\n')],
  ['assegnazioni a elemento e campo composte', [
    'l = [1, 2, 3]',
    'l[0] = 9',
    'l[1] += 10',
    'd = {"a": 5}',
    'd["a"] *= 2',
    'scrivi l, d',
  ].join('\n')],
  ['valori predefiniti nuovi tipi', [
    'struttura Persona { nome: testo',
    '    eta: numero }',
    'enumerazione Colore { Rosso',
    '    Verde }',
    'se falso { p = Persona(nome: "x", eta: 1) }',
    'se falso { c = Colore.Verde }',
    'se falso { d: dizionario[testo, numero] = {"a": 1} }',
    'se falso { es: esito[numero] = successo(1) }',
    'scrivi p, c, d, es',
  ].join('\n')],
  ['forse struttura ed esito di lista', [
    'struttura Persona { nome: testo }',
    'p: forse Persona = niente',
    'scrivi p',
    'p = Persona(nome: "Tushi")',
    'se p != niente { scrivi p.nome }',
    'funzione numeri(ok: booleano) -> esito[lista[numero]] {',
    '    se ok { restituisci successo([1, 2]) }',
    '    restituisci errore("niente numeri")',
    '}',
    'scrivi numeri(vero), numeri(falso)',
  ].join('\n')],
  ['combinazioni tipi nuovi', [
    'struttura Persona { nome: testo',
    '    amici: lista[testo] }',
    'enumerazione Risultato { Ok(Persona)',
    '    Ko(testo) }',
    'funzione f() -> esito[numero] { restituisci successo(40) }',
    'funzione calcola() -> esito[numero] { restituisci successo(1 + prova f()) }',
    'scrivi calcola()',
    'p = Persona(nome: "Tushi", amici: ["Ada"])',
    'p.amici[0] = "Leo"',
    'persone = [p]',
    'persone[0].nome = "Tushi2"',
    'scrivi p',
    'ris = Risultato.Ok(p)',
    'scegli ris { caso Risultato.Ok(persona) { scrivi persona.nome } caso Risultato.Ko(m) { scrivi m } }',
    'x: forse esito[numero] = successo(3)',
    'y: esito[forse numero] = successo(niente)',
    'scrivi x, y',
  ].join('\n')],
  ['errore chiave assente in composto', 'd = {"a": 1}\nd["b"] += 1'],
  ['errore assegnazione indice fuori lista', 'l = [1, 2]\nl[5] = 9'],
  // 0.8: libreria standard via importa "std/..." (interprete e nativo)
  ['libreria std testo', [
    'importa "std/testo.dante"',
    'scrivi maiuscolo("caffè"), minuscolo("CAFFÈ"), taglia_spazi("  ciao  ")',
    'scrivi dividi("a,b,,c", ","), unisci(["x", "y"], "-"), dividi("", ",")',
    'scrivi contiene_testo("ciao mondo", "mondo"), inizia_con("ciao", "ci"), finisce_con("ciao", "ao")',
    'scrivi sostituisci("a-b-a", "a", "x"), sostituisci("abc", "", "x")',
  ].join('\n')],
  ['libreria std matematica e collezioni', [
    'importa "std/matematica.dante"',
    'importa "std/collezioni.dante"',
    'scrivi radice(16), potenza(2, 10), assoluto(-3), minimo(3, 7), massimo(3, 7)',
    'scrivi pavimento(2.9), soffitto(2.1), pavimento(-2.1), seno(0), coseno(0), pi_greco',
    'scrivi ordina_numeri([3, 1, 2]), ordina_testi(["pera", "mela"]), inverti_numeri([1, 2])',
    'scrivi primo_numero([]), ultimo_testo(["a", "b"]), somma_numeri([1, 2, 3])',
    'scrivi media_numeri([10, 20]), media_numeri([]), contiene_elemento(["a"], "a")',
  ].join('\n')],
  ['libreria std file e tempo', [
    'importa "std/file.dante"',
    'importa "std/tempo.dante"',
    'scrivi scrivi_file("dante-conformita-std.txt", "ciao file")',
    'scrivi aggiungi_a_file("dante-conformita-std.txt", "!")',
    'scrivi leggi_file("dante-conformita-std.txt"), esiste("dante-conformita-std.txt")',
    'scrivi leggi_file("dante-mai-esistito-xyz.txt"), esiste("dante-mai-esistito-xyz.txt")',
    'scrivi ora() > 0',
    'aspetta(0)',
    'scrivi rimuovi_file("dante-conformita-std.txt"), esiste("dante-conformita-std.txt")',
  ].join('\n')],
  ['verifica ok e fallita', 'verifica(2 + 2 == 4, "matematica")\nscrivi "ok"\nverifica(1 > 2, "uno non è maggiore di due")'],
  ['memoria: sovrascritture e alias in ciclo', [
    'struttura Scatola { contenuto: lista[testo] }',
    's = Scatola(contenuto: ["a"])',
    'i = 0',
    'mentre i < 50 {',
    '    s.contenuto = ["x" + testo(i), "y"]',
    '    t = "testo numero " + testo(i)',
    '    d = {"k": [i, i + 1]}',
    '    i += 1',
    '}',
    'scrivi s, t, d',
  ].join('\n')],
  // regressione 1.0: cortocircuito e/o dopo altri operandi gia' valutati
  // (temporanei che attraversano blocchi IR: scrivi/chiamata/lista/
  // dizionario/confronto/assegnazione a campo e chiave, anche in ciclo)
  ['cortocircuito dopo altri operandi', [
    'struttura Interruttore { nome: testo attivo: booleano }',
    'funzione descrivi(nome: testo, acceso: booleano) -> testo {',
    '    se acceso { restituisci nome + " acceso" }',
    '    restituisci nome + " spento"',
    '}',
    's = Interruttore(nome: "luce", attivo: falso)',
    'stati = {"luce": falso}',
    'i = 0',
    'mentre i < 3 {',
    '    s.attivo = i > 0 e i < 2',
    '    stati["luce"] = falso o s.attivo',
    '    scrivi i, s.attivo e vero, [vero, falso e vero], stati',
    '    scrivi descrivi("lampada", i == 1 e vero), vero == (falso o vero)',
    '    i += 1',
    '}',
    'scrivi s, stati',
  ].join('\n')],
  // regressioni audit 1.0.2 gruppo G1 (backend C / divergenze numeriche):
  // girano anche sotto sanitizer via test/memoria.js
  ['audit C-02/C-03 letterali grandi e nomi accentati', [
    'scrivi 100000000000000000000, 18446744073709551616, 999999999999999900000',
    'aè = 1',
    'a_ue8_ = 2',
    'funzione cafè() -> numero { restituisci aè }',
    'funzione caf_ue8_() -> numero { restituisci a_ue8_ }',
    'funzione locali() -> numero {',
    '    bè = 10',
    '    b_ue8_ = 20',
    '    restituisci bè + b_ue8_',
    '}',
    'scrivi aè, a_ue8_, cafè(), caf_ue8_(), locali()',
  ].join('\n')],
  ['audit C-04/C-05 chiave NaN e confronti NaN', [
    'inf = numero("inf")',
    'nan = inf - inf',
    'd: dizionario[numero, numero] = {}',
    'd[nan] = 1',
    'd[nan] = 2',
    'scrivi lunghezza(d), d, contiene(d, nan), oppure(d[nan], 0)',
    'scrivi rimuovi(d, nan), lunghezza(d)',
    'scrivi nan <= nan, nan >= nan, nan < nan, nan > nan, nan == nan, nan != nan',
  ].join('\n')],
  ['audit C-06 numero grammatica condivisa',
    'scrivi numero("\u00a042\u00a0"), numero("inf"), numero("-Infinity"), numero(" +.5 "), numero("5.")'],
  ['audit C-06 errore numero nan', 'scrivi numero("nan")'],
  ['audit C-06 errore numero nan con parentesi', 'scrivi numero("nan(123)")'],
  ['audit C-06 errore numero esadecimale', 'scrivi numero("0x10")'],
  ['audit C-07 errore casuale infinito', 'inf = numero("inf")\nscrivi casuale(inf, inf)'],
  ['audit C-07 errore casuale meno infinito', 'inf = numero("inf")\nscrivi casuale(-inf, -inf)'],
  ['audit C-07 errore casuale NaN', 'inf = numero("inf")\nscrivi casuale(inf - inf, 5)'],
  ['audit C-07 errore casuale intervallo che trabocca',
    'scrivi casuale(-numero("1e308"), numero("1e308"))'],
  ['audit B4 errore aspetta infinito', [
    'importa "std/tempo.dante"',
    'aspetta(numero("inf"))',
    'scrivi "mai"',
  ].join('\n')],
  ['audit B4 aspetta NaN e negativo non aspettano', [
    'importa "std/tempo.dante"',
    'inf = numero("inf")',
    'aspetta(inf - inf)',
    'aspetta(-5)',
    'aspetta(0)',
    'scrivi "ok"',
  ].join('\n')],
  // C-12: il forse è trasparente nella profondità di stampa, l'esito
  // consuma un livello; struttura ciclica identica byte a byte
  ['C-12 stampa ciclica con forse trasparente', [
    'struttura Nodo { valore: numero',
    '    figlio: forse Nodo }',
    'n = Nodo(valore: 1, figlio: niente)',
    'n.figlio = n',
    'scrivi n',
  ].join('\n')],
  ['C-12 stampa profonda enumerazione ed esito', [
    'enumerazione Albero { Foglia(numero)',
    '    Nodo(Albero) }',
    'a = Albero.Foglia(7)',
    'i = 0',
    'mentre i < 150 {',
    '    a = Albero.Nodo(a)',
    '    i += 1',
    '}',
    'scrivi a',
    'scrivi successo(a), errore("guasto")',
  ].join('\n')],
  // C-13: segno dello zero come Math.min/max/round, osservabile via
  // potenza(x, -1); NaN/infiniti invariati (B10: anche in contenitori,
  // sotto sanitizer via test/memoria.js)
  ['C-13 segno zero minimo massimo arrotonda', [
    'importa "std/matematica.dante"',
    'inf = numero("inf")',
    'nan = inf - inf',
    'scrivi potenza(minimo(-0, 0), -1), potenza(minimo(0, -0), -1)',
    'scrivi potenza(massimo(-0, 0), -1), potenza(massimo(0, -0), -1)',
    'scrivi potenza(minimo(-0, -0), -1), potenza(massimo(-0, -0), -1)',
    'scrivi potenza(arrotonda(-0.5), -1), potenza(arrotonda(-0.4), -1), potenza(arrotonda(0.5), -1)',
    'scrivi arrotonda(-1.5), arrotonda(2.5), arrotonda(nan), arrotonda(inf), arrotonda(-inf)',
    'scrivi minimo(nan, 1), massimo(1, nan), minimo(inf, 1), massimo(-inf, 1)',
  ].join('\n')],
  ['B10 speciali NaN infinito -0 in contenitori', [
    'importa "std/collezioni.dante"',
    'struttura Misura { valore: numero }',
    'enumerazione Esito { Valore(numero) }',
    'inf = numero("inf")',
    'nan = inf - inf',
    'l = [nan, inf, -inf, -0, 0, 1]',
    'scrivi l, ordina_numeri(l)',
    'd: dizionario[numero, testo] = {}',
    'd[nan] = "nan"',
    'd[inf] = "inf"',
    'd[-0] = "zero"',
    'scrivi lunghezza(d), contiene(d, nan), oppure(d[0], "?"), chiavi(d)',
    'scrivi Misura(valore: nan), Esito.Valore(inf), successo(-0), errore("x")',
    'scrivi Esito.Valore(nan) == Esito.Valore(nan), Esito.Valore(-0) == Esito.Valore(0)',
  ].join('\n')],
  // B12: uguaglianza per contenuto di enumerazioni/esiti a qualunque
  // profondità (prima: falso oltre 100 anche se uguali), con coppie
  // visitate per i sottovalori condivisi; cicli via strutture/liste
  // restano identità e terminano
  ['B12 uguaglianza enum profonda oltre 100', [
    'enumerazione Albero { Foglia(numero)',
    '    Nodo(Albero) }',
    'a = Albero.Foglia(7)',
    'b = Albero.Foglia(7)',
    'c = Albero.Foglia(8)',
    'i = 0',
    'mentre i < 5000 {',
    '    a = Albero.Nodo(a)',
    '    b = Albero.Nodo(b)',
    '    c = Albero.Nodo(c)',
    '    i += 1',
    '}',
    'scrivi a == b, a == c, a != c, successo(a) == successo(b)',
  ].join('\n')],
  ['B12 uguaglianza enum condivisa e ciclica via struttura', [
    'enumerazione Albero { Foglia(numero)',
    '    Coppia(Albero, Albero) }',
    'struttura Nodo { figli: lista[Nodo] }',
    'enumerazione Scatola { Dentro(Nodo) }',
    'a = Albero.Foglia(1)',
    'b = Albero.Foglia(1)',
    'i = 0',
    'mentre i < 60 {',
    '    a = Albero.Coppia(a, a)',
    '    b = Albero.Coppia(b, b)',
    '    i += 1',
    '}',
    'n = Nodo(figli: [])',
    'aggiungi(n.figli, n)',
    'm = Nodo(figli: [])',
    'aggiungi(m.figli, m)',
    'scrivi a == b, n == n, n == m',
    'scrivi Scatola.Dentro(n) == Scatola.Dentro(n), Scatola.Dentro(n) == Scatola.Dentro(m)',
  ].join('\n')],
  ['audit C-10 rimuovi_file non cancella cartelle', [
    'importa "std/file.dante"',
    'scrivi crea_cartella("dante-conformita-cartella")',
    'scrivi rimuovi_file("dante-conformita-cartella"), esiste("dante-conformita-cartella")',
  ].join('\n')],
];

function eseguiInterprete(codice, risposte) {
  let stdout = '', i = 0;
  try {
    eseguiDante(codice, {
      scrivi: (t) => { stdout += t + '\n'; },
      chiedi: (domanda) => {
        if (domanda) stdout += domanda + ' ';
        return risposte[i++] ?? '';
      },
    });
    return { stdout, stderr: '', codice: 0 };
  } catch (e) {
    if (e instanceof ErroreDante)
      return { stdout, stderr: 'Errore: ' + e.message + '\n', codice: 1 };
    throw e;
  }
}

function casiGolden() {
  const dir = path.join(__dirname, 'conformita');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.dante')).sort()
    .map((file) => {
      const base = file.replace(/\.dante$/, '');
      const stderrFile = path.join(dir, base + '.stderr.txt');
      const atteso = {
        stdout: fs.readFileSync(path.join(dir, base + '.atteso.txt'), 'utf8'),
        stderr: fs.existsSync(stderrFile)
          ? fs.readFileSync(stderrFile, 'utf8') : '',
        codice: fs.existsSync(stderrFile) ? 1 : 0,
      };
      return ['golden ' + base,
        fs.readFileSync(path.join(dir, file), 'utf8'), [], atteso];
    });
}

function eseguiConformita() {
  const compilatore = scegliCompilatoreC().compilatore;
  const haCC = !spawnSync(compilatore, ['--version'], { encoding: 'utf8' }).error;
  if (!haCC)
    console.log(`SKIP conformità nativa: compilatore C "${compilatore}" non disponibile (interprete verificato contro i golden)`);
  const casi = [...PROGRAMMI, ...casiGolden()];
  // esempi veri (indovina escluso: casuale non è deterministico)
  const risposteEsempi = {
    'ciao-mondo.dante': ['Tushi'], 'voto.dante': ['24'], 'tabellina.dante': ['7'],
    'spesa.dante': [], 'fibonacci.dante': [], 'forse.dante': [],
    'persona.dante': [], 'semaforo.dante': [], 'dizionario.dante': [], 'esito.dante': [],
  };
  for (const [file, risposte] of Object.entries(risposteEsempi))
    casi.push(['esempio ' + file, fs.readFileSync(path.join(__dirname, '..', 'esempi', file), 'utf8'), risposte]);
  const falliti = [];
  let passati = 0;
  const dir = haCC ? fs.mkdtempSync(path.join(os.tmpdir(), 'dante-conformita-')) : null;
  const estExe = process.platform === 'win32' ? '.exe' : '';
  const normalizza = (s) => (s || '').replace(/\r\n/g, '\n');
  try {
    casi.forEach(([nome, codice, risposte = [], golden], indice) => {
      const atteso = eseguiInterprete(codice, risposte);
      if (golden && JSON.stringify(atteso) !== JSON.stringify(golden)) {
        falliti.push(`${nome}: interprete diverso dal golden\n  golden     ${JSON.stringify(golden)}\n  interprete ${JSON.stringify(atteso)}`);
        return;
      }
      if (!haCC) { passati++; return; } // solo interprete (golden se presente)
      const base = path.join(dir, 'caso' + indice);
      fs.writeFileSync(base + '.c', generaC(codice));
      const compilazione = spawnSync(compilatore,
        ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-Werror', '-o', base + estExe, base + '.c', '-lm'],
        { encoding: 'utf8' });
      if (compilazione.status !== 0) {
        falliti.push(`${nome}: compilazione C fallita\n${compilazione.stderr}`);
        return;
      }
      const esecuzione = spawnSync(base + estExe, [], {
        input: risposte.join('\n') + (risposte.length ? '\n' : ''),
        encoding: 'utf8', timeout: 10000,
      });
      const ottenuto = {
        stdout: normalizza(esecuzione.stdout),
        stderr: normalizza(esecuzione.stderr),
        codice: esecuzione.status,
      };
      if (JSON.stringify(atteso) === JSON.stringify(ottenuto)) passati++;
      else falliti.push(`${nome}:\n  interprete ${JSON.stringify(atteso)}\n  nativo     ${JSON.stringify(ottenuto)}`);
    });
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.join(process.cwd(), 'dante-conformita-std.txt'), { force: true });
    fs.rmSync(path.join(process.cwd(), 'dante-conformita-cartella'),
      { recursive: true, force: true });
  }
  return { passati, saltati: haCC ? 0 : casi.length, falliti, totale: casi.length };
}

if (require.main === module) {
  const r = eseguiConformita();
  r.falliti.forEach((f) => console.error('FAIL conformità', f));
  console.log(`conformità: ${r.passati} PASS, ${r.falliti.length} FAIL, ${r.saltati} SKIP`);
  process.exit(r.falliti.length ? 1 : 0);
}
module.exports = { eseguiConformita, PROGRAMMI, eseguiInterprete };

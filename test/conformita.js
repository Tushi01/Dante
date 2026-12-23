'use strict';
// Harness di conformità (0.2/0.4): gli stessi programmi girano nell'interprete
// e compilati in nativo via C; stdout, stderr e codice di uscita devono
// coincidere. Se non c'è un compilatore C, salta con un messaggio chiaro.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { eseguiDante, generaC, ErroreDante } = require('../dante.js');

const PROGRAMMI = [
  ['aritmetica e precedenze', 'scrivi 2 + 3 * 4\nscrivi (2 + 3) * 4\nscrivi 10 - 4 - 3\nscrivi -2 * 3'],
  ['formato numeri', [
    'scrivi 0.1 + 0.2', 'scrivi 1 / 3', 'scrivi 1234567',
    'scrivi 1000000 * 1000000 * 1000000 * 1000', 'scrivi 1 / 1000000',
    'scrivi 1 / 10000000', 'scrivi 2.5', 'scrivi 0 * -1',
    'scrivi 10 % 3', 'scrivi -10 % 3', 'scrivi 7 / 2',
  ].join('\n')],
  ['testi e unicode', 'scrivi lunghezza("caffè"), "caffè"[4]\nper c in "aèb" { scrivi c }\nscrivi "à" > "z"\nscrivi "a\\nb"'],
  ['concatenazioni', 'scrivi "voto: " + 30\nscrivi 30 + " punti"\nx = "ciao"\nx += 3\nscrivi x'],
  ['liste base', 'spesa = ["pane", "latte"]\naggiungi(spesa, "uova")\nscrivi lunghezza(spesa), spesa[0], spesa\nper cosa in spesa { scrivi "-", cosa }'],
  ['liste alias e annidate', 'a = [1, 2]\nb = a\naggiungi(b, 3)\nscrivi a, lunghezza(a)\ngriglia = [[1, 2], [3]]\nscrivi griglia, griglia[1][0]'],
  ['lista vuota annotata e raffinata', 'x: lista[numero] = []\naggiungi(x, 7)\ny = []\naggiungi(y, "a")\nscrivi x, y[0], lunghezza(y)'],
  ['per su lista viva', 'l = [1, 2]\nper x in l {\n    se lunghezza(l) < 5 { aggiungi(l, x + 10) }\n    scrivi x\n}\nscrivi l'],
  ['forse numero', 'x: forse numero = niente\nscrivi x, oppure(x, 18), x == niente\ny: forse numero = 7\nse y != niente e y > 5 { scrivi y + 1 }\nscrivi y == 7, y != 8'],
  ['forse testo booleano lista', 't: forse testo = "ciao"\nb: forse booleano = niente\nl: forse lista[numero] = [1, 2]\nscrivi t, b, l, oppure(b, vero)'],
  ['forse riassegnato nel ramo ristretto', 'x: forse numero = 3\nmentre x != niente {\n    scrivi x\n    x += 1\n    se x > 4 { x = niente }\n}\nse x == niente { scrivi "finito" }'],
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

function eseguiConformita() {
  const compilatore = process.env.DANTE_CC || process.env.CC || 'cc';
  const prova = spawnSync(compilatore, ['--version'], { encoding: 'utf8' });
  if (prova.error) {
    console.log(`SKIP conformità nativa: compilatore C "${compilatore}" non disponibile`);
    return { passati: 0, saltati: PROGRAMMI.length, falliti: [] };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-conformita-'));
  const falliti = [];
  let passati = 0;
  const casi = [...PROGRAMMI];
  // esempi veri (indovina escluso: casuale non è deterministico)
  const risposteEsempi = {
    'ciao-mondo.dante': ['Tushi'], 'voto.dante': ['24'], 'tabellina.dante': ['7'],
    'spesa.dante': [], 'fibonacci.dante': [], 'forse.dante': [],
  };
  for (const [file, risposte] of Object.entries(risposteEsempi))
    casi.push(['esempio ' + file, fs.readFileSync(path.join(__dirname, '..', 'esempi', file), 'utf8'), risposte]);
  try {
    casi.forEach(([nome, codice, risposte = []], indice) => {
      const atteso = eseguiInterprete(codice, risposte);
      const base = path.join(dir, 'caso' + indice);
      fs.writeFileSync(base + '.c', generaC(codice));
      const compilazione = spawnSync(compilatore,
        ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-Werror', '-o', base, base + '.c', '-lm'],
        { encoding: 'utf8' });
      if (compilazione.status !== 0) {
        falliti.push(`${nome}: compilazione C fallita\n${compilazione.stderr}`);
        return;
      }
      const esecuzione = spawnSync(base, [], {
        input: risposte.join('\n') + (risposte.length ? '\n' : ''),
        encoding: 'utf8', timeout: 10000,
      });
      const ottenuto = {
        stdout: esecuzione.stdout || '',
        stderr: esecuzione.stderr || '',
        codice: esecuzione.status,
      };
      if (JSON.stringify(atteso) === JSON.stringify(ottenuto)) passati++;
      else falliti.push(`${nome}:\n  interprete ${JSON.stringify(atteso)}\n  nativo     ${JSON.stringify(ottenuto)}`);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { passati, saltati: 0, falliti, totale: casi.length };
}

if (require.main === module) {
  const r = eseguiConformita();
  r.falliti.forEach((f) => console.error('FAIL conformità', f));
  console.log(`conformità: ${r.passati} PASS, ${r.falliti.length} FAIL, ${r.saltati} SKIP`);
  process.exit(r.falliti.length ? 1 : 0);
}
module.exports = { eseguiConformita, PROGRAMMI };

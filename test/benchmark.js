'use strict';
// Benchmark riproducibile Dante (B8): NON fa parte della suite obbligatoria
// (npm test non lo esegue: a 50k le versioni lineari/quadratche ci mettono
// minuti). Uso: node test/benchmark.js [--ripetizioni N] [--solo filtro]
// Ogni caso gira in interprete (in-process, limitePassi 0) e in nativo
// (compilato una volta con cc -O2, poi eseguito): si riporta la mediana
// dei tempi in ms. L'output dei due motori deve coincidere (checksum),
// altrimenti il benchmark fallisce invece di riportare numeri falsi.
// Note di misura oneste:
// - "ricerca" include la costruzione del dizionario (in Dante non c'e'
//   un cronometro sub-secondo per isolare le fasi dall'interno); le
//   ricerche sono ripetute piu' giri cosi' da dominare sulla costruzione
//   quando la ricerca e' lineare.
// - "ordina" ripete l'ordinamento dentro il programma (50/5/1 volte per
//   1k/10k/50k) e il tempo riportato e' per singolo ordinamento, cosi'
//   i casi piccoli non misurano solo l'avvio.
// - concatenazione: s = s + "x" in ciclo (copia quadratica nel nativo;
//   l'interprete JS puo' usare rope/cons-string di V8: e' il suo tempo
//   reale, non un confronto alla pari sull'algoritmo).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { eseguiDante, generaC } = require('../dante.js');

const argomenti = process.argv.slice(2);
let ripetizioni = 3;
let solo = '';
for (let i = 0; i < argomenti.length; i++) {
  if (argomenti[i] === '--ripetizioni') ripetizioni = Math.max(1, Number(argomenti[++i]) || 3);
  else if (argomenti[i] === '--solo') solo = argomenti[++i] || '';
  else { console.error(`argomento sconosciuto: ${argomenti[i]}`); process.exit(2); }
}

const mediana = (tempi) => {
  const ordinati = [...tempi].sort((a, b) => a - b);
  const m = Math.floor(ordinati.length / 2);
  return ordinati.length % 2 ? ordinati[m] : (ordinati[m - 1] + ordinati[m]) / 2;
};
function misura(fn, volte) {
  const tempi = [];
  let uscita;
  for (let i = 0; i < volte; i++) {
    const inizio = performance.now();
    uscita = fn();
    tempi.push(performance.now() - inizio);
  }
  return { ms: mediana(tempi), uscita };
}

const casi = [];
const aggiungiCaso = (nome, codice, divisore = 1) => casi.push({ nome, codice, divisore });

for (const n of [1000, 10000, 50000]) {
  const giriRicerca = n <= 1000 ? 20 : n <= 10000 ? 5 : 2;
  aggiungiCaso(`dizionario testo inserimento ${n}`, `
d: dizionario[testo, numero] = {}
i = 0
mentre i < ${n} { d["chiave-" + testo(i)] = i
    i += 1 }
scrivi lunghezza(d), oppure(d["chiave-${n - 1}"], -1)`);
  aggiungiCaso(`dizionario testo ricerca x${giriRicerca} ${n} (con costruzione)`, `
d: dizionario[testo, numero] = {}
i = 0
mentre i < ${n} { d["chiave-" + testo(i)] = i
    i += 1 }
k = chiavi(d)
somma = 0
g = 0
mentre g < ${giriRicerca} {
    per c in k { somma += oppure(d[c], 0) }
    g += 1 }
scrivi somma`);
  aggiungiCaso(`dizionario numero inserimento ${n}`, `
d: dizionario[numero, numero] = {}
i = 0
mentre i < ${n} { d[i] = i * 2
    i += 1 }
scrivi lunghezza(d), oppure(d[${n - 1}], -1)`);
  aggiungiCaso(`dizionario numero ricerca x${giriRicerca} ${n} (con costruzione)`, `
d: dizionario[numero, numero] = {}
i = 0
mentre i < ${n} { d[i] = i * 2
    i += 1 }
k = chiavi(d)
somma = 0
g = 0
mentre g < ${giriRicerca} {
    per c in k { somma += oppure(d[c], 0) }
    g += 1 }
scrivi somma`);
  const giriOrdina = Math.max(1, Math.round(50000 / n));
  aggiungiCaso(`ordina numeri inversi ${n} (per ordinamento)`, `
importa "std/collezioni.dante"
l: lista[numero] = []
i = ${n}
mentre i > 0 { aggiungi(l, i)
    i -= 1 }
ordinata: lista[numero] = []
g = 0
mentre g < ${giriOrdina} { ordinata = ordina_numeri(l)
    g += 1 }
scrivi lunghezza(ordinata), ordinata[0], ordinata[${n - 1}]`, giriOrdina);
  aggiungiCaso(`ordina testi ${n} (per ordinamento)`, `
importa "std/collezioni.dante"
l: lista[testo] = []
i = ${n}
mentre i > 0 { aggiungi(l, "testo-" + testo(i))
    i -= 1 }
ordinata: lista[testo] = []
g = 0
mentre g < ${giriOrdina} { ordinata = ordina_testi(l)
    g += 1 }
scrivi lunghezza(ordinata), ordinata[0]`, giriOrdina);
  aggiungiCaso(`testo concatenazione ${n}`, `
s = ""
i = 0
mentre i < ${n} { s = s + "x"
    i += 1 }
scrivi lunghezza(s)`);
  aggiungiCaso(`testo unisci ${n}`, `
importa "std/testo.dante"
l: lista[testo] = []
i = 0
mentre i < ${n} { aggiungi(l, "abcdefghij")
    i += 1 }
scrivi lunghezza(unisci(l, ","))`);
  aggiungiCaso(`lista aggiungi ${n}`, `
l: lista[numero] = []
i = 0
mentre i < ${n} { aggiungi(l, i)
    i += 1 }
scrivi lunghezza(l), l[${n - 1}]`);
}

// Revisione B/C: per carattere su testo (prima O(n^2) nativo) e i
// giri JSON/CSV grandi che lo esercitano tramite la libreria.
for (const n of [32000, 100000]) {
  aggiungiCaso(`testo per carattere ${n}`, `
importa "std/testo.dante"
sorgente = ripeti_testo("a", ${n})
conta = 0
per carattere in sorgente { conta += 1 }
scrivi conta`);
  aggiungiCaso(`json analizza+serializza ${n}`, `
importa "std/json.dante"
importa "std/testo.dante"
funzione giro(t: testo) -> esito[testo] {
    valore = prova analizza_json(t)
    restituisci serializza_json(valore)
}
sorgente = "{\\"dati\\":\\"" + ripeti_testo("a", ${n}) + "\\"}"
scrivi giro(sorgente) == successo(sorgente)`);
}
aggiungiCaso('csv analizza+serializza 5000 righe', `
importa "std/csv.dante"
importa "std/testo.dante"
righe: lista[testo] = []
i = 0
mentre i < 5000 { aggiungi(righe, "nome" + testo(i) + "," + testo(i))
    i += 1 }
sorgente = unisci(righe, "\\n")
funzione giro(t: testo) -> esito[numero] {
    tabella = prova analizza_csv(t)
    restituisci successo(lunghezza(serializza_csv(tabella)))
}
scrivi lunghezza(sorgente), giro(sorgente)`);

const cartella = fs.mkdtempSync(path.join(os.tmpdir(), 'dante-benchmark-'));
const compilatore = process.env.DANTE_CC || process.env.CC || 'cc';
function compila(nome, codice) {
  const fileC = path.join(cartella, nome + '.c');
  const eseguibile = path.join(cartella, nome + (process.platform === 'win32' ? '.exe' : ''));
  fs.writeFileSync(fileC, generaC(codice, nome + '.dante'));
  const r = spawnSync(compilatore,
    ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wno-infinite-recursion', '-o', eseguibile, fileC, '-lm'],
    { encoding: 'utf8' });
  if (r.error || r.status !== 0)
    throw new Error(`compilazione ${nome} fallita: ${r.error ? r.error.message : r.stderr}`);
  return eseguibile;
}
function eseguiNativo(eseguibile) {
  const r = spawnSync(eseguibile, [], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`nativo ${eseguibile} uscito ${r.status}: ${r.stderr}`);
  return r.stdout.trimEnd().split('\n');
}

console.log(`# benchmark Dante: mediana di ${ripetizioni} ripetizioni, node ${process.version}, ${compilatore} -O2`);
console.log('| caso | interprete ms | nativo ms |');
console.log('|---|---:|---:|');
let indice = 0;
for (const caso of casi) {
  if (solo && !caso.nome.includes(solo)) continue;
  const nomeFile = 'caso' + (indice++);
  const eseguibile = compila(nomeFile, caso.codice);
  const interp = misura(
    () => eseguiDante(caso.codice, { limitePassi: 0 }), ripetizioni);
  const nativo = misura(() => eseguiNativo(eseguibile), ripetizioni);
  if (JSON.stringify(interp.uscita) !== JSON.stringify(nativo.uscita))
    throw new Error(`output diversi per "${caso.nome}": interprete ${interp.uscita} nativo ${nativo.uscita}`);
  console.log(`| ${caso.nome} | ${(interp.ms / caso.divisore).toFixed(2)} | ${(nativo.ms / caso.divisore).toFixed(2)} |`);
}

// Avvio e compilazione: ripetizioni in piu' perche' sono tempi brevi.
const volteAvvio = Math.max(ripetizioni, 11);
if (!solo || 'avvio'.includes(solo) || 'compilazione'.includes(solo)) {
  const ciao = 'scrivi "ciao"';
  const fileDante = path.join(cartella, 'ciao.dante');
  fs.writeFileSync(fileDante, ciao + '\n');
  const eseguibileCiao = compila('ciao', ciao);
  const avvioInterp = misura(() => {
    const r = spawnSync(process.execPath,
      [path.join(__dirname, '..', 'bin', 'dante.js'), 'esegui', fileDante], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error('avvio interprete fallito: ' + r.stderr);
    return r.stdout;
  }, volteAvvio);
  const avvioNativo = misura(() => eseguiNativo(eseguibileCiao), volteAvvio);
  console.log(`| avvio interprete (processo node + CLI) | ${avvioInterp.ms.toFixed(2)} | - |`);
  console.log(`| avvio nativo (processo) | - | ${avvioNativo.ms.toFixed(2)} |`);
  const codiceRappresentativo = casi.find((c) => c.nome.includes('dizionario testo inserimento 10000')).codice;
  const genera = misura(() => generaC(codiceRappresentativo, 'rappresentativo.dante'), volteAvvio);
  const fileC = path.join(cartella, 'rappresentativo.c');
  fs.writeFileSync(fileC, generaC(codiceRappresentativo, 'rappresentativo.dante'));
  const compilaC = misura(() => {
    const r = spawnSync(compilatore,
      ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wno-infinite-recursion',
       '-o', path.join(cartella, 'rappresentativo'), fileC, '-lm'],
      { encoding: 'utf8' });
    if (r.status !== 0) throw new Error('compilazione C fallita: ' + r.stderr);
  }, ripetizioni);
  console.log(`| compilazione generaC (Dante->C) | ${genera.ms.toFixed(2)} | - |`);
  console.log(`| compilazione cc -O2 (C->nativo) | - | ${compilaC.ms.toFixed(2)} |`);
}
fs.rmSync(cartella, { recursive: true, force: true });

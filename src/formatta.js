'use strict';
// Formatter Dante (0.7): stampa l'AST in forma canonica (indentazione 4
// spazi, graffe sulla stessa riga, una istruzione per riga), conservando
// commenti e righe vuote (al massimo una). Proprietà verificate dai test:
// idempotente (formatta(formatta(x)) == formatta(x)) e preserva la
// semantica (gli esempi formattati passano conformità interprete/nativo).
const { analizzaSintassi } = require('./parser.js');

function rigaFine(nodo) {
  let fine = nodo && nodo.riga ? nodo.riga : 0;
  const visita = (v) => {
    if (!v || typeof v !== 'object') return;
    if (v.span && v.span.fineRiga) fine = Math.max(fine, v.span.fineRiga);
    if (typeof v.fineRiga === 'number') fine = Math.max(fine, v.fineRiga);
    for (const chiave of Object.keys(v)) {
      if (chiave === 'span') continue;
      const figlio = v[chiave];
      if (Array.isArray(figlio)) {
        if (typeof figlio.fineRiga === 'number') fine = Math.max(fine, figlio.fineRiga);
        figlio.forEach(visita);
      } else if (figlio && typeof figlio === 'object') visita(figlio);
    }
  };
  visita(nodo);
  return fine;
}

function testoCitato(valore) {
  let out = '"';
  for (const c of valore) {
    if (c === '"') out += '\\"';
    else if (c === '\\') out += '\\\\';
    else if (c === '\n') out += '\\n';
    else if (c === '\r') out += '\\r';
    else if (c === '\t') out += '\\t';
    else out += c;
  }
  return out + '"';
}

// numero in forma decimale semplice (il lexer non accetta 1e+21)
function numeroStampato(valore) {
  const s = String(valore);
  if (!/[eE]/.test(s)) return s;
  const [mantissa, esponenteTesto] = s.split(/[eE]/);
  const esponente = parseInt(esponenteTesto, 10);
  const negativo = mantissa.startsWith('-');
  const cifre = mantissa.replace('-', '').replace('.', '');
  const cifreIntere = (mantissa.replace('-', '').split('.')[0] || '').length;
  const punto = cifreIntere + esponente;
  let out;
  if (punto <= 0) out = '0.' + '0'.repeat(-punto) + cifre;
  else if (punto >= cifre.length) out = cifre + '0'.repeat(punto - cifre.length);
  else out = cifre.slice(0, punto) + '.' + cifre.slice(punto);
  return (negativo ? '-' : '') + out;
}

const PRECEDENZA = { o: 1, e: 2, '==': 3, '!=': 3, '>': 3, '<': 3, '>=': 3, '<=': 3,
  '&': 4, '|': 4, '^': 4, '<<': 5, '>>': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7 };

function espressione(expr, contesto = 0) {
  switch (expr.tipo) {
    case 'letterale':
      if (expr.valore === null) return 'niente';
      if (expr.valore === true) return 'vero';
      if (expr.valore === false) return 'falso';
      if (expr.carattere) {
        const speciali = { 10: '\\n', 13: '\\r', 9: '\\t', 92: '\\\\', 39: "\\'", 0: '\\0' };
        return `'${speciali[expr.valore] ?? String.fromCharCode(expr.valore)}'`;
      }
      if (typeof expr.valore === 'string') return testoCitato(expr.valore);
      return numeroStampato(expr.valore);
    case 'nome': return expr.nome;
    case 'chiedi': return expr.domanda ? `chiedi ${testoCitato(expr.domanda)}` : 'chiedi';
    case 'lista': return `[${expr.elementi.map((e) => espressione(e)).join(', ')}]`;
    case 'dizionario':
      return `{${expr.coppie.map((c) =>
        `${espressione(c.chiave)}: ${espressione(c.valore)}`).join(', ')}}`;
    case 'campo': return `${espressione(expr.oggetto, 9)}.${expr.campo}`;
    case 'indice': return `${espressione(expr.lista, 9)}[${espressione(expr.indice)}]`;
    case 'chiamata': {
      const argomenti = [
        ...expr.argomenti.map((a) => espressione(a)),
        ...(expr.argomentiNominati || []).map((a) => `${a.nome}: ${espressione(a.valore)}`),
      ].join(', ');
      if (expr.oggetto) return `${espressione(expr.oggetto, 9)}.${expr.variante}(${argomenti})`;
      return `${expr.nome}(${argomenti})`;
    }
    case 'unaria': {
      const p = 8;
      const testo = expr.op === 'non'
        ? `non ${espressione(expr.expr, p)}` : `${expr.op}${espressione(expr.expr, p)}`;
      return p < contesto ? `(${testo})` : testo;
    }
    case 'conversione_puntatore':
      return `${expr.tipoPuntatore}(${espressione(expr.expr)})`;
    case 'prova': {
      const testo = `prova ${espressione(expr.expr, 8)}`;
      return 8 < contesto ? `(${testo})` : testo;
    }
    case 'binaria': {
      const p = PRECEDENZA[expr.op];
      const testo = `${espressione(expr.sx, p)} ${expr.op} ${espressione(expr.dx, p + 1)}`;
      return p < contesto ? `(${testo})` : testo;
    }
    default: throw new Error(`formatter: espressione non riconosciuta "${expr.tipo}"`);
  }
}

function modello(m) {
  switch (m.tipo) {
    case 'altrimenti': return null;
    case 'letterale': return espressione(m);
    case 'cattura': return m.nome;
    case 'variante':
      return `${m.nomeTipo}.${m.variante}` +
        (m.nomi && m.nomi.length ? `(${m.nomi.join(', ')})` : '');
    case 'successo': case 'errore': return `${m.tipo}(${m.nome})`;
    default: throw new Error(`formatter: modello non riconosciuto "${m.tipo}"`);
  }
}

class Formattatore {
  constructor(commenti) {
    this.commenti = [...commenti].sort((a, b) => a.riga - b.riga);
    this.righe = [];
    this.ultimaRigaOriginale = null; // fine dell'ultimo elemento stampato
  }
  emetti(livello, testo, rigaOriginale, fineOriginale) {
    if (this.righe.length && rigaOriginale !== null &&
        this.ultimaRigaOriginale !== null &&
        rigaOriginale - this.ultimaRigaOriginale > 1)
      this.righe.push('');
    this.righe.push('    '.repeat(livello) + testo);
    if (fineOriginale !== null && fineOriginale !== undefined)
      this.ultimaRigaOriginale = fineOriginale;
    else if (rigaOriginale !== null) this.ultimaRigaOriginale = rigaOriginale;
  }
  // commenti con riga < limite (o tutti se limite null) al livello dato
  commentiPrimaDi(limite, livello) {
    while (this.commenti.length &&
           (limite === null || this.commenti[0].riga < limite)) {
      const c = this.commenti.shift();
      // D-23: commento in coda (codice prima sulla stessa riga) resta
      // attaccato all'ultima riga stampata di quella riga originale
      if (c.inCoda && this.righe.length &&
          c.riga === this.ultimaRigaOriginale &&
          this.righe[this.righe.length - 1] !== '') {
        this.righe[this.righe.length - 1] += ' ' + c.testo;
      } else this.emetti(livello, c.testo, c.riga, c.riga);
    }
  }
  // sostituisce l'ultima riga (graffa di chiusura) conservando un
  // eventuale commento in coda già attaccato (D-23)
  riscriviUltima(livello, testo) {
    const vecchia = this.righe[this.righe.length - 1] || '';
    const m = /\s+(#.*)$/.exec(vecchia);
    this.righe[this.righe.length - 1] =
      '    '.repeat(livello) + testo + (m ? ' ' + m[1] : '');
  }
  blocco(istruzioni, livello) {
    for (const istr of istruzioni) {
      this.commentiPrimaDi(istr.riga, livello);
      this.istruzione(istr, livello);
    }
    if (istruzioni.fineRiga) this.commentiPrimaDi(istruzioni.fineRiga, livello);
  }
  // { corpo } con graffe; intestazione già pronta senza graffa
  corpoConGraffe(intestazione, corpo, livello, istr) {
    if (!corpo.length && !this.commenti.some((c) =>
      corpo.fineRiga && c.riga < corpo.fineRiga && c.riga > istr.riga)) {
      this.emetti(livello, `${intestazione} { }`, istr.riga, rigaFine(istr));
      return;
    }
    this.emetti(livello, `${intestazione} {`, istr.riga, istr.riga);
    this.blocco(corpo, livello + 1);
    this.emetti(livello, '}', null, rigaFine(istr));
  }
  istruzione(istr, livello) {
    const pubblica = istr.pubblica ? 'pubblica ' : '';
    switch (istr.tipo) {
      case 'scrivi':
        this.emetti(livello,
          `scrivi ${istr.argomenti.map((a) => espressione(a)).join(', ')}`,
          istr.riga, rigaFine(istr));
        break;
      case 'assegna': {
        const destinazione = istr.destinazione
          ? espressione(istr.destinazione)
          : istr.nome + (istr.tipoDichiarato ? `: ${istr.tipoDichiarato}` : '');
        const costante = istr.costante ? 'costante ' : '';
        this.emetti(livello,
          `${pubblica}${costante}${destinazione} ${istr.operatore} ${espressione(istr.valore)}`,
          istr.riga, rigaFine(istr));
        break;
      }
      case 'espressione':
        this.emetti(livello, espressione(istr.expr), istr.riga, rigaFine(istr));
        break;
      case 'restituisci':
        this.emetti(livello,
          'restituisci' + (istr.valore ? ` ${espressione(istr.valore)}` : ''),
          istr.riga, rigaFine(istr));
        break;
      case 'salta': case 'fermati':
        this.emetti(livello, istr.tipo, istr.riga, istr.riga);
        break;
      case 'importa':
        this.emetti(livello,
          `${pubblica}importa ${testoCitato(istr.percorso)}` +
            (istr.alias ? ` come ${istr.alias}` : ''),
          istr.riga, istr.riga);
        break;
      case 'se': {
        istr.rami.forEach((ramo, i) => {
          const intestazione = i === 0
            ? `se ${espressione(ramo.condizione)}`
            : `} altrimenti se ${espressione(ramo.condizione)}`;
          if (i === 0) this.emetti(livello, `${intestazione} {`, istr.riga, istr.riga);
          else this.riscriviUltima(livello, `${intestazione} {`);
          this.blocco(ramo.corpo, livello + 1);
          this.emetti(livello, '}', null, ramo.corpo.fineRiga);
        });
        if (istr.altrimenti) {
          this.riscriviUltima(livello, '} altrimenti {');
          this.blocco(istr.altrimenti, livello + 1);
          this.emetti(livello, '}', null, istr.altrimenti.fineRiga);
        }
        this.ultimaRigaOriginale = rigaFine(istr);
        break;
      }
      case 'pericoloso':
        this.corpoConGraffe('pericoloso', istr.corpo, livello, istr);
        break;
      case 'mentre':
        this.corpoConGraffe(`mentre ${espressione(istr.condizione)}`, istr.corpo, livello, istr);
        break;
      case 'ripeti':
        this.corpoConGraffe(`ripeti ${espressione(istr.volte)} volte`, istr.corpo, livello, istr);
        break;
      case 'per':
        this.corpoConGraffe(`per ${istr.variabile} in ${espressione(istr.lista)}`,
          istr.corpo, livello, istr);
        break;
      case 'funzione': {
        const parametri = istr.parametri.map((p) =>
          p.nome + (p.tipo ? `: ${p.tipo}` : '')).join(', ');
        const ritorno = istr.tipoRestituito ? ` -> ${istr.tipoRestituito}` : '';
        this.corpoConGraffe(
          `${pubblica}funzione ${istr.nome}(${parametri})${ritorno}`,
          istr.corpo, livello, istr);
        break;
      }
      case 'struttura': {
        this.emetti(livello, `${pubblica}struttura ${istr.nome} {`, istr.riga, istr.riga);
        for (const campo of istr.campi) {
          this.commentiPrimaDi(campo.riga, livello + 1);
          this.emetti(livello + 1, `${campo.nome}: ${campo.tipo}`, campo.riga, campo.riga);
        }
        if (istr.fineRiga) this.commentiPrimaDi(istr.fineRiga, livello + 1);
        this.emetti(livello, '}', null, rigaFine(istr));
        break;
      }
      case 'enumerazione': {
        this.emetti(livello, `${pubblica}enumerazione ${istr.nome} {`, istr.riga, istr.riga);
        for (const variante of istr.varianti) {
          this.commentiPrimaDi(variante.riga, livello + 1);
          const tipi = variante.tipi.length ? `(${variante.tipi.join(', ')})` : '';
          this.emetti(livello + 1, `${variante.nome}${tipi}`, variante.riga, variante.riga);
        }
        if (istr.fineRiga) this.commentiPrimaDi(istr.fineRiga, livello + 1);
        this.emetti(livello, '}', null, rigaFine(istr));
        break;
      }
      case 'scegli': {
        this.emetti(livello, `scegli ${espressione(istr.valore)} {`, istr.riga, istr.riga);
        for (const caso of istr.casi) {
          const m = modello(caso.modello);
          const intestazione = m === null ? 'altrimenti' : `caso ${m}`;
          const rigaCaso = caso.modello.riga || istr.riga;
          this.commentiPrimaDi(rigaCaso, livello + 1);
          this.emetti(livello + 1, `${intestazione} {`, rigaCaso, rigaCaso);
          this.blocco(caso.corpo, livello + 2);
          this.emetti(livello + 1, '}', null, caso.corpo.fineRiga);
        }
        if (istr.fineRiga) this.commentiPrimaDi(istr.fineRiga, livello + 1);
        this.emetti(livello, '}', null, rigaFine(istr));
        break;
      }
      default:
        throw new Error(`formatter: istruzione non riconosciuta "${istr.tipo}"`);
    }
  }
}

function formattaDante(sorgente, nomeFile) {
  const commenti = [];
  const istruzioni = analizzaSintassi(sorgente, nomeFile, { commenti });
  const formattatore = new Formattatore(commenti);
  formattatore.blocco(istruzioni, 0);
  formattatore.commentiPrimaDi(null, 0);
  if (!formattatore.righe.length) return '';
  return formattatore.righe.join('\n') + '\n';
}

module.exports = { formattaDante };

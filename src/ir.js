'use strict';
// IR tipizzata di Dante (0.3): contratto tra frontend e backend.
// Funzioni con blocchi di base, istruzioni esplicite tipizzate (temporanei
// %tN definiti e usati nello stesso blocco; i valori che attraversano i
// blocchi vivono in slot locali/globali) e terminatori espliciti.
// e/o a cortocircuito diventano salti; forse diventa crea_forse/oppure/
// forse_valore espliciti. Verificatore e stampante indipendenti dal backend.
const { ErroreDante } = require('./errori.js');
const { controllaTipi, eForse, dentroForse, eLista, dentroLista, compatibile, INCORPORATE } = require('./tipi.js');
const { raccogliSlot, valorePredefinito } = require('./interprete.js');

const OPS_BINARIE = {
  '+': 'somma', '-': 'sottrai', '*': 'moltiplica', '/': 'dividi', '%': 'modulo',
  '==': 'uguale', '!=': 'diverso', '>': 'maggiore', '<': 'minore',
  '>=': 'maggiore_uguale', '<=': 'minore_uguale',
};

class GeneratoreFunzione {
  constructor(nome, parametri, tipoRestituito, locali, globali, firme, principale, span) {
    this.nome = nome; this.parametri = parametri; this.tipoRestituito = tipoRestituito;
    this.locali = locali; // Map nome -> tipo (parametri inclusi)
    this.globali = globali; this.firme = firme; this.principale = principale; this.span = span;
    this.blocchi = []; this.contatoreTemp = 0; this.contatoreBlocco = 0; this.contatoreSlot = 0;
    this.cicli = [];
    this.corrente = this.nuovoBlocco('ingresso');
  }
  nuovoBlocco(base) {
    const nome = base === 'ingresso' ? 'ingresso' : `${base}.${++this.contatoreBlocco}`;
    const blocco = { nome, istruzioni: [], terminatore: null };
    this.blocchi.push(blocco);
    return blocco;
  }
  vaiA(blocco) { this.corrente = blocco; }
  emetti(op, campi = {}) {
    const istr = { op, operandi: [], tipiOperandi: [], tipo: null, risultato: null, span: null, ...campi };
    if (istr.tipo !== null || campi.conRisultato) istr.risultato = `%t${++this.contatoreTemp}`;
    this.corrente.istruzioni.push(istr);
    return istr.risultato;
  }
  termina(terminatore) { this.corrente.terminatore = terminatore; }
  slotInterno(base, tipo) {
    const nome = `$${base}${++this.contatoreSlot}`;
    this.locali.set(nome, tipo);
    return nome;
  }
  costante(valore, tipo, span) {
    return { temp: this.emetti('costante', { valore, tipo, span }), tipo };
  }
  leggi(nome, tipoAtteso, span) {
    const ambito = this.locali.has(nome) ? 'locale' : 'globale';
    const tipoSlot = ambito === 'locale' ? this.locali.get(nome) : this.globali.get(nome);
    let temp = this.emetti('leggi_variabile', { nome, ambito, tipo: tipoSlot, span });
    let tipo = tipoSlot;
    if (tipoAtteso && eForse(tipoSlot) && tipoAtteso === dentroForse(tipoSlot)) {
      temp = this.emetti('forse_valore', { operandi: [temp], tipiOperandi: [tipoSlot], tipo: tipoAtteso, span });
      tipo = tipoAtteso;
    } else if (tipoAtteso && tipo !== tipoAtteso && compatibile(tipoAtteso, tipo)) {
      // es. slot lista[sconosciuto] raffinata da aggiungi: copia tipizzata
      temp = this.emetti('copia', { operandi: [temp], tipiOperandi: [tipo], tipo: tipoAtteso, span });
      tipo = tipoAtteso;
    }
    return { temp, tipo };
  }
  scriviSlot(nome, ambito, valore, span) {
    this.emetti('scrivi_variabile', {
      nome, ambito, operandi: [valore.temp], tipiOperandi: [valore.tipo], span,
    });
  }
  // rende esplicita la conversione verso il tipo atteso (forse, lista vuota)
  converti(valore, atteso, span) {
    if (!atteso || valore.tipo === atteso) return valore;
    if (eForse(atteso) && valore.tipo === dentroForse(atteso))
      return { temp: this.emetti('crea_forse', { operandi: [valore.temp], tipiOperandi: [valore.tipo], tipo: atteso, span }), tipo: atteso };
    if (eForse(atteso) && valore.tipo === 'niente')
      return this.costante(null, atteso, span);
    if (eLista(atteso) && valore.tipo === 'lista[sconosciuto]')
      return { temp: this.emetti('copia', { operandi: [valore.temp], tipiOperandi: [valore.tipo], tipo: atteso, span }), tipo: atteso };
    return valore;
  }
  ambitoDi(nome) { return this.principale ? 'globale' : 'locale'; }

  blocco(istruzioni) {
    for (const istr of istruzioni) {
      if (this.corrente.terminatore) this.vaiA(this.nuovoBlocco('irraggiungibile'));
      this.istruzione(istr);
    }
  }
  istruzione(istr) {
    const span = istr.span;
    switch (istr.tipo) {
      case 'scrivi': {
        const valori = istr.argomenti.map((a) => this.espressione(a));
        this.emetti('stampa', {
          operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo), span,
        });
        break;
      }
      case 'assegna': {
        let valore = this.espressione(istr.valore);
        if (istr.operatore !== '=') {
          const attuale = this.leggi(istr.nome, istr.tipoVista || istr.tipoVariabile, span);
          valore = this.binaria(istr.operatore[0], attuale, valore, istr);
        }
        valore = this.converti(valore, istr.tipoVariabile, span);
        this.scriviSlot(istr.nome, this.ambitoDi(istr.nome), valore, span);
        break;
      }
      case 'se': {
        const fine = this.nuovoBlocco('se.fine');
        istr.rami.forEach((ramo, i) => {
          const condizione = this.espressione(ramo.condizione);
          const bloccoVero = this.nuovoBlocco('se.vero');
          const bloccoProssimo = i === istr.rami.length - 1 && !istr.altrimenti
            ? fine : this.nuovoBlocco('se.prossimo');
          this.termina({ tipo: 'salto_se', condizione: condizione.temp, vero: bloccoVero.nome, falso: bloccoProssimo.nome, span });
          this.vaiA(bloccoVero);
          this.blocco(ramo.corpo);
          if (!this.corrente.terminatore) this.termina({ tipo: 'salto', destinazione: fine.nome, span });
          this.vaiA(bloccoProssimo);
        });
        if (istr.altrimenti) {
          this.blocco(istr.altrimenti);
          if (!this.corrente.terminatore) this.termina({ tipo: 'salto', destinazione: fine.nome, span });
        }
        this.vaiA(fine);
        break;
      }
      case 'mentre': {
        const cond = this.nuovoBlocco('mentre.condizione');
        const corpo = this.nuovoBlocco('mentre.corpo');
        const fine = this.nuovoBlocco('mentre.fine');
        this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(cond);
        const condizione = this.espressione(istr.condizione);
        this.termina({ tipo: 'salto_se', condizione: condizione.temp, vero: corpo.nome, falso: fine.nome, span });
        this.vaiA(corpo);
        this.cicli.push({ continua: cond.nome, esci: fine.nome });
        this.blocco(istr.corpo);
        this.cicli.pop();
        if (!this.corrente.terminatore) this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(fine);
        break;
      }
      case 'ripeti': {
        const volte = this.espressione(istr.volte);
        const slotLimite = this.slotInterno('limite', 'numero');
        const slotContatore = this.slotInterno('contatore', 'numero');
        this.scriviSlot(slotLimite, 'locale', volte, span);
        this.scriviSlot(slotContatore, 'locale', this.costante(0, 'numero', span), span);
        const cond = this.nuovoBlocco('ripeti.condizione');
        const corpo = this.nuovoBlocco('ripeti.corpo');
        const incremento = this.nuovoBlocco('ripeti.incremento');
        const fine = this.nuovoBlocco('ripeti.fine');
        this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(cond);
        const contatore = this.leggi(slotContatore, 'numero', span);
        const limite = this.leggi(slotLimite, 'numero', span);
        const condizione = this.binaria('<', contatore, limite, istr);
        this.termina({ tipo: 'salto_se', condizione: condizione.temp, vero: corpo.nome, falso: fine.nome, span });
        this.vaiA(corpo);
        this.cicli.push({ continua: incremento.nome, esci: fine.nome });
        this.blocco(istr.corpo);
        this.cicli.pop();
        if (!this.corrente.terminatore) this.termina({ tipo: 'salto', destinazione: incremento.nome, span });
        this.vaiA(incremento);
        const c2 = this.leggi(slotContatore, 'numero', span);
        const uno = this.costante(1, 'numero', span);
        this.scriviSlot(slotContatore, 'locale', this.binaria('+', c2, uno, istr), span);
        this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(fine);
        break;
      }
      case 'per': {
        const lista = this.espressione(istr.lista);
        const slotLista = this.slotInterno('lista', lista.tipo);
        const slotIndice = this.slotInterno('indice', 'numero');
        this.scriviSlot(slotLista, 'locale', lista, span);
        this.scriviSlot(slotIndice, 'locale', this.costante(0, 'numero', span), span);
        const cond = this.nuovoBlocco('per.condizione');
        const corpo = this.nuovoBlocco('per.corpo');
        const incremento = this.nuovoBlocco('per.incremento');
        const fine = this.nuovoBlocco('per.fine');
        this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(cond);
        const indice = this.leggi(slotIndice, 'numero', span);
        const listaOra = this.leggi(slotLista, lista.tipo, span);
        const lunghezza = {
          temp: this.emetti('lunghezza', { operandi: [listaOra.temp], tipiOperandi: [lista.tipo], tipo: 'numero', span }),
          tipo: 'numero',
        };
        const condizione = this.binaria('<', indice, lunghezza, istr);
        this.termina({ tipo: 'salto_se', condizione: condizione.temp, vero: corpo.nome, falso: fine.nome, span });
        this.vaiA(corpo);
        const listaCorpo = this.leggi(slotLista, lista.tipo, span);
        const indiceCorpo = this.leggi(slotIndice, 'numero', span);
        const elemento = {
          temp: this.emetti('indice', {
            operandi: [listaCorpo.temp, indiceCorpo.temp],
            tipiOperandi: [lista.tipo, 'numero'], tipo: istr.tipoElemento, span,
          }),
          tipo: istr.tipoElemento,
        };
        const tipoSlotPer = this.locali.get(istr.variabile) || this.globali.get(istr.variabile);
        this.scriviSlot(istr.variabile, this.ambitoDi(istr.variabile),
          this.converti(elemento, tipoSlotPer, span), span);
        this.cicli.push({ continua: incremento.nome, esci: fine.nome });
        this.blocco(istr.corpo);
        this.cicli.pop();
        if (!this.corrente.terminatore) this.termina({ tipo: 'salto', destinazione: incremento.nome, span });
        this.vaiA(incremento);
        const i2 = this.leggi(slotIndice, 'numero', span);
        const uno = this.costante(1, 'numero', span);
        this.scriviSlot(slotIndice, 'locale', this.binaria('+', i2, uno, istr), span);
        this.termina({ tipo: 'salto', destinazione: cond.nome, span });
        this.vaiA(fine);
        break;
      }
      case 'restituisci': {
        if (!istr.valore) { this.termina({ tipo: 'restituisci', valore: null, span }); break; }
        const valore = this.converti(this.espressione(istr.valore), this.tipoRestituito, span);
        this.termina({ tipo: 'restituisci', valore: valore.temp, tipoValore: valore.tipo, span });
        break;
      }
      case 'salta':
        this.termina({ tipo: 'salto', destinazione: this.cicli[this.cicli.length - 1].continua, span });
        break;
      case 'fermati':
        this.termina({ tipo: 'salto', destinazione: this.cicli[this.cicli.length - 1].esci, span });
        break;
      case 'espressione': this.espressione(istr.expr); break;
      case 'funzione': break;
    }
  }
  binaria(op, sx, dx, nodo) {
    const nomeOp = op === '+' && (sx.tipo === 'testo' || dx.tipo === 'testo') ? 'concatena' : OPS_BINARIE[op];
    const tipo = ['uguale', 'diverso', 'maggiore', 'minore', 'maggiore_uguale', 'minore_uguale'].includes(nomeOp)
      ? 'booleano' : nomeOp === 'concatena' ? 'testo' : 'numero';
    return {
      temp: this.emetti(nomeOp, {
        operandi: [sx.temp, dx.temp], tipiOperandi: [sx.tipo, dx.tipo], tipo, span: nodo.span,
      }),
      tipo,
    };
  }
  espressione(expr) {
    const span = expr.span;
    switch (expr.tipo) {
      case 'letterale': return this.costante(expr.valore, expr.tipoInferito, span);
      case 'nome': return this.leggi(expr.nome, expr.tipoInferito, span);
      case 'chiedi':
        return { temp: this.emetti('chiedi', { domanda: expr.domanda, tipo: 'testo', span }), tipo: 'testo' };
      case 'lista': {
        const elemento = expr.elementi.length ? expr.tipoElemento : 'sconosciuto';
        const valori = expr.elementi.map((e) => this.converti(this.espressione(e), elemento, span));
        return {
          temp: this.emetti('lista', {
            operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo),
            tipo: expr.tipoInferito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'indice': {
        const lista = this.espressione(expr.lista);
        const indice = this.espressione(expr.indice);
        return {
          temp: this.emetti('indice', {
            operandi: [lista.temp, indice.temp], tipiOperandi: [lista.tipo, indice.tipo],
            tipo: expr.tipoInferito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'unaria': {
        const v = this.espressione(expr.expr);
        const op = expr.op === 'non' ? 'non' : 'nega';
        return {
          temp: this.emetti(op, { operandi: [v.temp], tipiOperandi: [v.tipo], tipo: expr.tipoInferito, span }),
          tipo: expr.tipoInferito,
        };
      }
      case 'binaria': {
        if (expr.op === 'e' || expr.op === 'o') return this.logicaCortocircuito(expr);
        const sx = this.espressione(expr.sx);
        const dx = this.espressione(expr.dx);
        return this.binaria(expr.op, sx, dx, expr);
      }
      case 'chiamata': return this.chiamata(expr);
    }
    throw new ErroreDante('espressione non riconosciuta nella generazione IR', span);
  }
  logicaCortocircuito(expr) {
    const span = expr.span;
    const slot = this.slotInterno('logico', 'booleano');
    const sx = this.espressione(expr.sx);
    const bloccoDx = this.nuovoBlocco(expr.op === 'e' ? 'e.destra' : 'o.destra');
    const bloccoCorto = this.nuovoBlocco(expr.op === 'e' ? 'e.corto' : 'o.corto');
    const fine = this.nuovoBlocco(expr.op === 'e' ? 'e.fine' : 'o.fine');
    this.termina({
      tipo: 'salto_se', condizione: sx.temp,
      vero: expr.op === 'e' ? bloccoDx.nome : bloccoCorto.nome,
      falso: expr.op === 'e' ? bloccoCorto.nome : bloccoDx.nome, span,
    });
    this.vaiA(bloccoCorto);
    this.scriviSlot(slot, 'locale', this.costante(expr.op === 'o', 'booleano', span), span);
    this.termina({ tipo: 'salto', destinazione: fine.nome, span });
    this.vaiA(bloccoDx);
    const dx = this.espressione(expr.dx);
    this.scriviSlot(slot, 'locale', dx, span);
    this.termina({ tipo: 'salto', destinazione: fine.nome, span });
    this.vaiA(fine);
    return this.leggi(slot, 'booleano', span);
  }
  chiamata(expr) {
    const span = expr.span;
    const nome = expr.nome;
    if (INCORPORATE.includes(nome)) {
      const argomenti = expr.argomenti.map((a) => this.espressione(a));
      const op = { lunghezza: 'lunghezza', aggiungi: 'aggiungi', numero: 'converti_numero',
        testo: 'converti_testo', casuale: 'casuale', arrotonda: 'arrotonda', oppure: 'oppure' }[nome];
      let args = argomenti;
      if (nome === 'aggiungi' && argomenti[0].tipo === 'lista[sconosciuto]')
        args = [this.converti(argomenti[0], expr.tipoInferito, span), argomenti[1]];
      if (nome === 'oppure' && argomenti[0].tipo === 'niente')
        args = [this.costante(null, `forse ${expr.tipoInferito}`, span), argomenti[1]];
      return {
        temp: this.emetti(op, {
          operandi: args.map((a) => a.temp), tipiOperandi: args.map((a) => a.tipo),
          tipo: expr.tipoInferito, span,
        }),
        tipo: expr.tipoInferito,
      };
    }
    const firma = this.firme.get(nome);
    const argomenti = expr.argomenti.map((a, i) => this.converti(this.espressione(a), firma.parametri[i], span));
    return {
      temp: this.emetti('chiamata', {
        nome, operandi: argomenti.map((a) => a.temp), tipiOperandi: argomenti.map((a) => a.tipo),
        tipo: firma.restituisce, span,
      }),
      tipo: firma.restituisce,
    };
  }
  chiudi() {
    if (!this.corrente.terminatore) {
      if (this.principale) this.termina({ tipo: 'fine', span: this.span });
      else if (this.tipoRestituito === 'niente') this.termina({ tipo: 'restituisci', valore: null, span: this.span });
      else {
        // irraggiungibile se il controllo tipi ha garantito la restituzione
        const v = this.costante(valorePredefinito(this.tipoRestituito), this.tipoRestituito, this.span);
        this.termina({ tipo: 'restituisci', valore: v.temp, tipoValore: v.tipo, span: this.span });
      }
    }
    // ordine leggibile: visita in ampiezza dai terminatori, irraggiungibili in fondo
    const perNome = new Map(this.blocchi.map((b) => [b.nome, b]));
    const ordinati = []; const visti = new Set(); const coda = [this.blocchi[0]];
    while (coda.length) {
      const b = coda.shift();
      if (!b || visti.has(b.nome)) continue;
      visti.add(b.nome); ordinati.push(b);
      const t = b.terminatore;
      const dest = t.tipo === 'salto' ? [t.destinazione] : t.tipo === 'salto_se' ? [t.vero, t.falso] : [];
      dest.forEach((d) => coda.push(perNome.get(d)));
    }
    for (const b of this.blocchi) if (!visti.has(b.nome)) ordinati.push(b);
    this.blocchi = ordinati;
    return {
      nome: this.nome, parametri: this.parametri, tipoRestituito: this.tipoRestituito,
      locali: [...this.locali.entries()].map(([nome, tipo]) => ({
        nome, tipo, parametro: this.parametri.some((p) => p.nome === nome),
      })),
      blocchi: this.blocchi, principale: !!this.principale, span: this.span,
    };
  }
}

function abbassaProgramma(istruzioni) {
  const firme = new Map();
  for (const istr of istruzioni) if (istr.tipo === 'funzione') firme.set(istr.nome, istr.firma);
  const corpoPrincipale = istruzioni.filter((i) => i.tipo !== 'funzione');
  const globali = raccogliSlot(corpoPrincipale);
  const funzioni = [];
  for (const istr of istruzioni) {
    if (istr.tipo !== 'funzione') continue;
    const locali = new Map(istr.parametri.map((p) => [p.nome, p.tipoRisolto]));
    for (const [nome, tipo] of raccogliSlot(istr.corpo)) if (!locali.has(nome)) locali.set(nome, tipo);
    const gen = new GeneratoreFunzione(
      istr.nome,
      istr.parametri.map((p) => ({ nome: p.nome, tipo: p.tipoRisolto })),
      istr.firma.restituisce, locali, globali, firme, false, istr.span);
    for (const [nome, tipo] of locali)
      if (!istr.parametri.some((p) => p.nome === nome))
        gen.scriviSlot(nome, 'locale', gen.costante(valorePredefinito(tipo), tipo, istr.span), istr.span);
    gen.blocco(istr.corpo);
    funzioni.push(gen.chiudi());
  }
  const genMain = new GeneratoreFunzione('principale', [], 'niente', new Map(), globali, firme, true, null);
  for (const [nome, tipo] of globali)
    genMain.scriviSlot(nome, 'globale', genMain.costante(valorePredefinito(tipo), tipo, null), null);
  genMain.blocco(corpoPrincipale);
  funzioni.push(genMain.chiudi());
  return {
    funzioni,
    globali: [...globali.entries()].map(([nome, tipo]) => ({ nome, tipo })),
  };
}

function generaIR(sorgente, nomeFile) {
  const programma = abbassaProgramma(controllaTipi(sorgente, nomeFile));
  verificaIR(programma);
  return programma;
}

// ---------- Verificatore IR ----------
function tipoValidoIR(t) {
  if (['numero', 'testo', 'booleano', 'niente', 'sconosciuto'].includes(t)) return true;
  if (eForse(t)) return dentroForse(t) !== 'niente' && !eForse(dentroForse(t)) && tipoValidoIR(dentroForse(t));
  if (eLista(t)) return tipoValidoIR(dentroLista(t));
  return false;
}
function verificaIR(programma) {
  const errore = (msg, span) => { throw new ErroreDante(`IR non valida: ${msg}`, span || null); };
  if (!programma || !Array.isArray(programma.funzioni) || !programma.funzioni.length)
    errore('nessuna funzione');
  const firme = new Map();
  for (const fn of programma.funzioni) {
    if (firme.has(fn.nome)) errore(`funzione "${fn.nome}" duplicata`, fn.span);
    firme.set(fn.nome, fn);
  }
  if (![...firme.values()].some((f) => f.principale)) errore('manca la funzione principale');
  const globali = new Map();
  for (const g of programma.globali || []) {
    if (globali.has(g.nome)) errore(`variabile globale "${g.nome}" duplicata`);
    if (!tipoValidoIR(g.tipo)) errore(`tipo globale non valido "${g.tipo}"`);
    globali.set(g.nome, g.tipo);
  }
  for (const fn of programma.funzioni) verificaFunzione(fn, firme, globali, errore);
  return true;
}
function verificaFunzione(fn, firme, globali, errore) {
  if (!tipoValidoIR(fn.tipoRestituito)) errore(`tipo restituito non valido in "${fn.nome}"`, fn.span);
  const locali = new Map();
  for (const l of fn.locali) {
    if (locali.has(l.nome)) errore(`slot locale "${l.nome}" duplicato in "${fn.nome}"`, fn.span);
    if (!tipoValidoIR(l.tipo)) errore(`tipo locale non valido "${l.tipo}"`, fn.span);
    locali.set(l.nome, l.tipo);
  }
  for (const p of fn.parametri)
    if (!locali.has(p.nome)) errore(`parametro "${p.nome}" senza slot locale in "${fn.nome}"`, fn.span);
  if (!fn.blocchi.length || fn.blocchi[0].nome !== 'ingresso')
    errore(`la funzione "${fn.nome}" deve iniziare dal blocco ingresso`, fn.span);
  const nomiBlocchi = new Set();
  for (const b of fn.blocchi) {
    if (nomiBlocchi.has(b.nome)) errore(`blocco "${b.nome}" duplicato in "${fn.nome}"`, fn.span);
    nomiBlocchi.add(b.nome);
    if (!b.terminatore) errore(`blocco "${b.nome}" senza terminatore in "${fn.nome}"`, fn.span);
  }
  const definiti = new Set();
  for (const blocco of fn.blocchi) {
    const tipiTemp = new Map(); // temporanei definiti in questo blocco
    const usa = (temp, span) => {
      if (!tipiTemp.has(temp))
        errore(`temporaneo ${temp} usato nel blocco ${blocco.nome} senza definizione precedente nello stesso blocco`, span);
      return tipiTemp.get(temp);
    };
    for (const istr of blocco.istruzioni) {
      verificaIstruzione(istr, { fn, firme, globali, locali, usa, errore });
      if (istr.risultato) {
        if (definiti.has(istr.risultato)) errore(`temporaneo ${istr.risultato} definito due volte`, istr.span);
        definiti.add(istr.risultato);
        tipiTemp.set(istr.risultato, istr.tipo);
      }
    }
    const t = blocco.terminatore;
    if (t.tipo === 'salto') {
      if (!nomiBlocchi.has(t.destinazione)) errore(`salto a blocco inesistente "${t.destinazione}"`, t.span);
    } else if (t.tipo === 'salto_se') {
      if (usa(t.condizione, t.span) !== 'booleano') errore('salto_se con condizione non booleana', t.span);
      for (const d of [t.vero, t.falso])
        if (!nomiBlocchi.has(d)) errore(`salto_se a blocco inesistente "${d}"`, t.span);
    } else if (t.tipo === 'restituisci') {
      if (fn.principale) errore('restituisci nella funzione principale', t.span);
      if (fn.tipoRestituito === 'niente') {
        if (t.valore) errore(`"${fn.nome}" restituisce niente ma il terminatore ha un valore`, t.span);
      } else {
        if (!t.valore) errore(`"${fn.nome}" deve restituire ${fn.tipoRestituito} ma il terminatore è vuoto`, t.span);
        const tv = usa(t.valore, t.span);
        if (tv !== fn.tipoRestituito && !compatibile(fn.tipoRestituito, tv))
          errore(`"${fn.nome}" restituisce ${tv} invece di ${fn.tipoRestituito}`, t.span);
      }
    } else if (t.tipo === 'fine') {
      if (!fn.principale) errore(`terminatore fine fuori dalla funzione principale`, t.span);
    } else errore(`terminatore sconosciuto "${t.tipo}"`, t.span);
  }
}
function verificaIstruzione(istr, ctx) {
  const { fn, firme, globali, locali, usa, errore } = ctx;
  const tipi = istr.operandi.map((o) => usa(o, istr.span));
  if (tipi.length !== (istr.tipiOperandi || []).length)
    errore(`operazione ${istr.op}: tipiOperandi incoerenti`, istr.span);
  tipi.forEach((t, i) => {
    if (t !== istr.tipiOperandi[i])
      errore(`operazione ${istr.op}: operando ${i + 1} dichiarato ${istr.tipiOperandi[i]} ma definito ${t}`, istr.span);
  });
  const arity = (n) => { if (tipi.length !== n) errore(`operazione ${istr.op}: vuole ${n} operandi, ne ha ${tipi.length}`, istr.span); };
  const risultato = (atteso) => {
    if (!istr.risultato) errore(`operazione ${istr.op} senza risultato`, istr.span);
    if (atteso && istr.tipo !== atteso) errore(`operazione ${istr.op}: tipo risultato ${istr.tipo}, atteso ${atteso}`, istr.span);
    if (!tipoValidoIR(istr.tipo)) errore(`operazione ${istr.op}: tipo risultato non valido "${istr.tipo}"`, istr.span);
  };
  switch (istr.op) {
    case 'costante': arity(0); risultato(); break;
    case 'leggi_variabile': {
      arity(0);
      const slot = istr.ambito === 'locale' ? locali : istr.ambito === 'globale' ? globali : null;
      if (!slot || !slot.has(istr.nome)) errore(`lettura di slot inesistente "${istr.nome}" (${istr.ambito})`, istr.span);
      risultato(slot.get(istr.nome));
      break;
    }
    case 'scrivi_variabile': {
      arity(1);
      if (istr.risultato) errore('scrivi_variabile non deve avere risultato', istr.span);
      const slot = istr.ambito === 'locale' ? locali : istr.ambito === 'globale' ? globali : null;
      if (!slot || !slot.has(istr.nome)) errore(`scrittura di slot inesistente "${istr.nome}" (${istr.ambito})`, istr.span);
      if (!compatibile(slot.get(istr.nome), tipi[0]) && slot.get(istr.nome) !== tipi[0])
        errore(`scrittura di ${tipi[0]} nello slot ${istr.nome} di tipo ${slot.get(istr.nome)}`, istr.span);
      break;
    }
    case 'somma': case 'sottrai': case 'moltiplica': case 'dividi': case 'modulo':
      arity(2); risultato('numero');
      if (tipi.some((t) => t !== 'numero')) errore(`${istr.op} vuole operandi numero`, istr.span);
      break;
    case 'concatena':
      arity(2); risultato('testo');
      if (tipi.some((t) => t !== 'testo' && t !== 'numero')) errore('concatena vuole operandi testo o numero', istr.span);
      break;
    case 'uguale': case 'diverso':
      arity(2); risultato('booleano');
      if (!(tipi[0] === tipi[1] || tipi.includes('niente') ||
            (eForse(tipi[0]) && compatibile(tipi[0], tipi[1])) ||
            (eForse(tipi[1]) && compatibile(tipi[1], tipi[0])) ||
            (eLista(tipi[0]) && eLista(tipi[1]) && compatibile(tipi[0], tipi[1]))))
        errore(`${istr.op} tra tipi incompatibili ${tipi[0]} e ${tipi[1]}`, istr.span);
      break;
    case 'maggiore': case 'minore': case 'maggiore_uguale': case 'minore_uguale':
      arity(2); risultato('booleano');
      if (!((tipi[0] === 'numero' && tipi[1] === 'numero') || (tipi[0] === 'testo' && tipi[1] === 'testo')))
        errore(`${istr.op} vuole due numeri o due testi`, istr.span);
      break;
    case 'nega': arity(1); risultato('numero'); if (tipi[0] !== 'numero') errore('nega vuole numero', istr.span); break;
    case 'non': arity(1); risultato('booleano'); if (tipi[0] !== 'booleano') errore('non vuole booleano', istr.span); break;
    case 'chiamata': {
      const firma = firme.get(istr.nome);
      if (!firma || firma.principale) errore(`chiamata a funzione inesistente "${istr.nome}"`, istr.span);
      arity(firma.parametri.length);
      firma.parametri.forEach((p, i) => {
        if (!compatibile(p.tipo, tipi[i])) errore(`argomento ${i + 1} di ${istr.nome}: ${tipi[i]} invece di ${p.tipo}`, istr.span);
      });
      risultato(firma.tipoRestituito);
      break;
    }
    case 'lunghezza':
      arity(1); risultato('numero');
      if (!eLista(tipi[0]) && tipi[0] !== 'testo') errore('lunghezza vuole lista o testo', istr.span);
      break;
    case 'aggiungi':
      arity(2); risultato();
      if (!eLista(tipi[0]) || istr.tipo !== tipi[0]) errore('aggiungi vuole una lista e restituisce la stessa lista', istr.span);
      if (dentroLista(tipi[0]) !== 'sconosciuto' && !compatibile(dentroLista(tipi[0]), tipi[1]))
        errore(`aggiungi di ${tipi[1]} in ${tipi[0]}`, istr.span);
      break;
    case 'converti_numero':
      arity(1); risultato('numero');
      if (tipi[0] !== 'testo' && tipi[0] !== 'numero') errore('converti_numero vuole testo o numero', istr.span);
      break;
    case 'converti_testo':
      arity(1); risultato('testo');
      if (!['numero', 'testo', 'booleano'].includes(tipi[0])) errore('converti_testo vuole numero, testo o booleano', istr.span);
      break;
    case 'casuale': arity(2); risultato('numero'); if (tipi.some((t) => t !== 'numero')) errore('casuale vuole numeri', istr.span); break;
    case 'arrotonda': arity(1); risultato('numero'); if (tipi[0] !== 'numero') errore('arrotonda vuole numero', istr.span); break;
    case 'oppure':
      arity(2); risultato();
      if (!eForse(tipi[0]) || istr.tipo !== dentroForse(tipi[0]) || !compatibile(istr.tipo, tipi[1]))
        errore(`oppure incoerente: ${tipi[0]}, riserva ${tipi[1]}, risultato ${istr.tipo}`, istr.span);
      break;
    case 'chiedi': arity(0); risultato('testo'); break;
    case 'lista':
      risultato();
      if (!eLista(istr.tipo)) errore('lista con tipo risultato non lista', istr.span);
      tipi.forEach((t) => {
        if (dentroLista(istr.tipo) !== 'sconosciuto' && t !== dentroLista(istr.tipo) && !compatibile(dentroLista(istr.tipo), t))
          errore(`elemento ${t} in ${istr.tipo}`, istr.span);
      });
      break;
    case 'indice':
      arity(2); risultato();
      if (tipi[1] !== 'numero') errore('indice con indice non numero', istr.span);
      if (eLista(tipi[0])) { if (istr.tipo !== dentroLista(tipi[0])) errore(`indice di ${tipi[0]} restituisce ${istr.tipo}`, istr.span); }
      else if (tipi[0] === 'testo') { if (istr.tipo !== 'testo') errore('indice di testo deve restituire testo', istr.span); }
      else errore(`indice su ${tipi[0]}`, istr.span);
      break;
    case 'crea_forse':
      arity(1); risultato();
      if (!eForse(istr.tipo) || dentroForse(istr.tipo) !== tipi[0]) errore(`crea_forse incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'forse_presente':
      arity(1); risultato('booleano');
      if (!eForse(tipi[0]) && tipi[0] !== 'niente') errore('forse_presente vuole un forse', istr.span);
      break;
    case 'forse_valore':
      arity(1); risultato();
      if (!eForse(tipi[0]) || dentroForse(tipi[0]) !== istr.tipo) errore(`forse_valore incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'copia':
      arity(1); risultato();
      if (!compatibile(istr.tipo, tipi[0]) && istr.tipo !== tipi[0]) errore(`copia incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'stampa':
      if (istr.risultato) errore('stampa non deve avere risultato', istr.span);
      if (!tipi.length) errore('stampa senza valori', istr.span);
      break;
    default: errore(`operazione IR sconosciuta "${istr.op}"`, istr.span);
  }
}

// ---------- Stampante IR ----------
function formattaCostante(valore, tipo) {
  if (valore === null) return 'niente';
  if (typeof valore === 'string') return JSON.stringify(valore);
  if (typeof valore === 'boolean') return valore ? 'vero' : 'falso';
  if (Array.isArray(valore)) return '[]';
  return String(valore);
}
function stampaIR(programma) {
  const righe = [];
  for (const g of programma.globali) righe.push(`globale ${g.nome}: ${g.tipo}`);
  if (programma.globali.length) righe.push('');
  for (const fn of programma.funzioni) {
    const params = fn.parametri.map((p) => `${p.nome}: ${p.tipo}`).join(', ');
    righe.push(`funzione ${fn.nome}(${params}) -> ${fn.tipoRestituito} {`);
    const locali = fn.locali.filter((l) => !l.parametro);
    if (locali.length) righe.push(`  locali: ${locali.map((l) => `${l.nome}: ${l.tipo}`).join(', ')}`);
    for (const blocco of fn.blocchi) {
      righe.push(`${blocco.nome}:`);
      for (const istr of blocco.istruzioni) {
        let dettaglio = '';
        if (istr.op === 'costante') dettaglio = ' ' + formattaCostante(istr.valore, istr.tipo);
        else if (istr.op === 'leggi_variabile' || istr.op === 'scrivi_variabile')
          dettaglio = ` ${istr.ambito} ${istr.nome}`;
        else if (istr.op === 'chiamata') dettaglio = ' ' + istr.nome;
        else if (istr.op === 'chiedi') dettaglio = ' ' + JSON.stringify(istr.domanda);
        const operandi = istr.operandi.length ? ' ' + istr.operandi.join(', ') : '';
        const tipo = istr.tipo ? ` : ${istr.tipo}` : '';
        righe.push(istr.risultato
          ? `  ${istr.risultato} = ${istr.op}${dettaglio}${operandi}${tipo}`
          : `  ${istr.op}${dettaglio}${operandi}${tipo}`);
      }
      const t = blocco.terminatore;
      if (t.tipo === 'salto') righe.push(`  salto ${t.destinazione}`);
      else if (t.tipo === 'salto_se') righe.push(`  salto_se ${t.condizione}, ${t.vero}, ${t.falso}`);
      else if (t.tipo === 'restituisci') righe.push(`  restituisci${t.valore ? ' ' + t.valore : ''}`);
      else righe.push('  fine');
    }
    righe.push('}', '');
  }
  return righe.join('\n').trimEnd() + '\n';
}

module.exports = { generaIR, abbassaProgramma, verificaIR, stampaIR };

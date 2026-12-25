'use strict';
// IR tipizzata di Dante (0.3): contratto tra frontend e backend.
// Funzioni con blocchi di base, istruzioni esplicite tipizzate (temporanei
// %tN definiti e usati nello stesso blocco; i valori che attraversano i
// blocchi vivono in slot locali/globali) e terminatori espliciti.
// e/o a cortocircuito diventano salti; forse diventa crea_forse/oppure/
// forse_valore espliciti. Verificatore e stampante indipendenti dal backend.
const { ErroreDante } = require('./errori.js');
const {
  controllaTipi, eForse, dentroForse, eLista, dentroLista, eEsito, dentroEsito,
  eDizionario, partiDizionario, compatibile, INCORPORATE, PRIMITIVE,
} = require('./tipi.js');
const { raccogliSlot } = require('./interprete.js');

const OPS_BINARIE = {
  '+': 'somma', '-': 'sottrai', '*': 'moltiplica', '/': 'dividi', '%': 'modulo',
  '==': 'uguale', '!=': 'diverso', '>': 'maggiore', '<': 'minore',
  '>=': 'maggiore_uguale', '<=': 'minore_uguale',
};

class GeneratoreFunzione {
  constructor(nome, parametri, tipoRestituito, locali, globali, firme, principale, span, definizioni) {
    this.nome = nome; this.parametri = parametri; this.tipoRestituito = tipoRestituito;
    this.definizioni = definizioni || { strutture: new Map(), enumerazioni: new Map() };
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
      // conversione immutabile residua (esito[T] -> esito[forse T]):
      // stessa rappresentazione, copia tipizzata esplicita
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
  // e/o a cortocircuito cambia blocco IR: un temporaneo definito prima e
  // usato dopo violerebbe l'invariante "definito e usato nello stesso
  // blocco" (e il backend lo rilascerebbe troppo presto). I valori che
  // devono attraversare un cortocircuito successivo vanno in uno slot
  // interno e ricaricati nel blocco finale (bug 1.0: scrivi 1, vero e falso).
  contieneCortocircuito(expr, visti = new Set()) {
    if (Array.isArray(expr))
      return expr.some((e) => this.contieneCortocircuito(e, visti));
    if (!expr || typeof expr !== 'object' || visti.has(expr)) return false;
    visti.add(expr); // l'AST annotato puo' avere riferimenti circolari
    if (expr.tipo === 'binaria' && (expr.op === 'e' || expr.op === 'o')) return true;
    return Object.entries(expr).some(([chiave, valore]) =>
      chiave !== 'span' && this.contieneCortocircuito(valore, visti));
  }
  // se exprSuccessiva puo' cambiare blocco, spilla valori in slot e
  // restituisce la funzione che li ricarica nel blocco corrente
  proteggi(valori, exprSuccessiva, span) {
    if (!this.contieneCortocircuito(exprSuccessiva)) return () => valori;
    const slot = valori.map((v) => {
      const nome = this.slotInterno('operando', v.tipo);
      this.scriviSlot(nome, 'locale', v, span);
      return [nome, v.tipo];
    });
    return () => slot.map(([nome, tipo]) => this.leggi(nome, tipo, span));
  }
  // valuta operandi da sinistra a destra (trasforma applicata subito a
  // ciascuno), proteggendo quelli seguiti da un cortocircuito
  valutaSequenza(exprs, trasforma, span) {
    const ricariche = exprs.map((expr, i) => {
      let valore = this.espressione(expr);
      if (trasforma) valore = trasforma(valore, i);
      const ricarica = this.proteggi([valore], exprs.slice(i + 1), span);
      return () => ricarica()[0];
    });
    return ricariche.map((ricarica) => ricarica());
  }
  // rende esplicita la conversione verso il tipo atteso (forse, esito[T]
  // verso esito[forse T]); i contenitori mutabili sono invarianti
  converti(valore, atteso, span) {
    if (!atteso || valore.tipo === atteso) return valore;
    if (eForse(atteso)) {
      if (valore.tipo === 'niente') return this.costante(null, atteso, span);
      const dentro = this.converti(valore, dentroForse(atteso), span);
      if (dentro.tipo === dentroForse(atteso))
        return { temp: this.emetti('crea_forse', { operandi: [dentro.temp], tipiOperandi: [dentro.tipo], tipo: atteso, span }), tipo: atteso };
      return valore;
    }
    if (eEsito(atteso) && eEsito(valore.tipo) && compatibile(atteso, valore.tipo))
      return { temp: this.emetti('copia', { operandi: [valore.temp], tipiOperandi: [valore.tipo], tipo: atteso, span }), tipo: atteso };
    return valore;
  }
  // valore predefinito di un tipo come operazioni IR esplicite
  predefinito(tipo, span) {
    if (!tipo || tipo === 'niente')
      return this.costante(null, tipo || 'niente', span);
    if (eForse(tipo)) return this.costante(null, tipo, span);
    if (tipo === 'numero') return this.costante(0, tipo, span);
    if (tipo === 'testo') return this.costante('', tipo, span);
    if (tipo === 'booleano') return this.costante(false, tipo, span);
    if (eLista(tipo))
      return { temp: this.emetti('lista', { operandi: [], tipiOperandi: [], tipo, span }), tipo };
    if (eDizionario(tipo))
      return { temp: this.emetti('dizionario', { operandi: [], tipiOperandi: [], tipo, span }), tipo };
    if (eEsito(tipo)) {
      const messaggio = this.costante('nessun valore', 'testo', span);
      return {
        temp: this.emetti('esito_errore', {
          operandi: [messaggio.temp], tipiOperandi: ['testo'], tipo, span,
        }),
        tipo,
      };
    }
    if (this.definizioni.strutture.has(tipo)) {
      const def = this.definizioni.strutture.get(tipo);
      const valori = def.campi.map((c) => this.predefinito(c.tipo, span));
      return {
        temp: this.emetti('struttura', {
          nomeTipo: tipo, campi: def.campi.map((c) => c.nome),
          operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo),
          tipo, span,
        }),
        tipo,
      };
    }
    if (this.definizioni.enumerazioni.has(tipo)) {
      const prima = this.definizioni.enumerazioni.get(tipo).varianti[0];
      const valori = prima.tipi.map((t) => this.predefinito(t, span));
      return {
        temp: this.emetti('enumerazione', {
          nomeTipo: tipo, variante: prima.nome, indiceVariante: 0,
          operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo),
          tipo, span,
        }),
        tipo,
      };
    }
    return this.costante(null, tipo, span);
  }
  ambitoDi(nome, istr) {
    if (this.principale || (istr && istr.globaleSystems)) return 'globale';
    return 'locale';
  }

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
        // formatta subito ogni argomento (istantanea testuale, come
        // l'interprete): una mutazione in un argomento successivo dello
        // stesso scrivi non deve cambiare ciò che si stampa prima
        const valori = this.valutaSequenza(istr.argomenti, (v) => ({
          temp: this.emetti('formatta', {
            operandi: [v.temp], tipiOperandi: [v.tipo], tipo: 'testo', span,
          }), tipo: 'testo',
        }), span);
        this.emetti('stampa', {
          operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo), span,
        });
        break;
      }
      case 'assegna': {
        if (istr.destinazione) { this.assegnaDestinazione(istr); break; }
        let valore = this.espressione(istr.valore);
        if (istr.operatore !== '=') {
          const attuale = this.leggi(istr.nome, istr.tipoVista || istr.tipoVariabile, span);
          valore = this.binaria(istr.operatore.slice(0, -1), attuale, valore, istr);
        }
        valore = this.converti(valore, istr.tipoVariabile, span);
        this.scriviSlot(istr.nome, this.ambitoDi(istr.nome, istr), valore, span);
        break;
      }
      case 'scegli': this.scegli(istr); break;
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
        let lista = this.espressione(istr.lista);
        if (lista.tipo === 'testo') {
          // per su testo: materializza i caratteri una volta sola in
          // lista[testo] (fotografia, testo immutabile) e itera su
          // quella: lunghezza+indice sul testo riscansionavano da capo
          // a ogni giro, O(n^2) nel nativo (JSON/CSV grandi). Stessa
          // semantica dell'interprete, che fa [...testo] all'inizio.
          lista = {
            temp: this.emetti('caratteri', {
              operandi: [lista.temp], tipiOperandi: ['testo'],
              tipo: 'lista[testo]', span,
            }),
            tipo: 'lista[testo]',
          };
        }
        if (eDizionario(lista.tipo)) {
          // per su dizionario visita le chiavi (fotografia all'inizio)
          const tipoChiavi = `lista[${partiDizionario(lista.tipo)[0]}]`;
          lista = {
            temp: this.emetti('chiavi', {
              operandi: [lista.temp], tipiOperandi: [lista.tipo], tipo: tipoChiavi, span,
            }),
            tipo: tipoChiavi,
          };
        }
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
      case 'funzione': case 'struttura': case 'enumerazione': case 'importa': break;
    }
  }
  assegnaDestinazione(istr) {
    const dest = istr.destinazione;
    const span = dest.span || istr.span; // stessa posizione dell'interprete
    const tipoDest = istr.tipoDestinazione;
    let imposta;
    if (dest.tipo === 'campo') {
      const oggetto = this.espressione(dest.oggetto);
      let attuale = null;
      if (istr.operatore !== '=')
        attuale = {
          temp: this.emetti('campo', {
            campo: dest.campo, indiceCampo: dest.indiceCampo, nomeTipo: dest.nomeTipoStruttura,
            operandi: [oggetto.temp], tipiOperandi: [oggetto.tipo], tipo: tipoDest, span,
          }),
          tipo: tipoDest,
        };
      const ricarica = this.proteggi(attuale ? [oggetto, attuale] : [oggetto], istr.valore, span);
      let valore = this.espressione(istr.valore);
      const [oggettoOra, attualeOra] = ricarica();
      if (attualeOra) valore = this.binaria(istr.operatore.slice(0, -1), attualeOra, valore, istr);
      valore = this.converti(valore, tipoDest, span);
      imposta = () => this.emetti('imposta_campo', {
        campo: dest.campo, indiceCampo: dest.indiceCampo, nomeTipo: dest.nomeTipoStruttura,
        operandi: [oggettoOra.temp, valore.temp], tipiOperandi: [oggettoOra.tipo, valore.tipo], span,
      });
    } else if (eDizionario(dest.tipoOggetto)) {
      const oggetto = this.espressione(dest.lista);
      const chiave = this.espressione(dest.indice);
      let attuale = null;
      if (istr.operatore !== '=')
        attuale = {
          temp: this.emetti('chiave_valore', {
            operandi: [oggetto.temp, chiave.temp],
            tipiOperandi: [oggetto.tipo, chiave.tipo], tipo: tipoDest, span,
          }),
          tipo: tipoDest,
        };
      const ricarica = this.proteggi(
        attuale ? [oggetto, chiave, attuale]
          : [oggetto, chiave], istr.valore, span);
      let valore = this.espressione(istr.valore);
      const [oggettoOra, chiaveOra, attualeOra] = ricarica();
      if (attualeOra) valore = this.binaria(istr.operatore.slice(0, -1), attualeOra, valore, istr);
      valore = this.converti(valore, tipoDest, span);
      imposta = () => this.emetti('imposta_chiave', {
        operandi: [oggettoOra.temp, chiaveOra.temp, valore.temp],
        tipiOperandi: [oggettoOra.tipo, chiaveOra.tipo, valore.tipo], span,
      });
    } else {
      const oggetto = this.espressione(dest.lista);
      const indice = this.espressione(dest.indice);
      let attuale = null;
      if (istr.operatore !== '=')
        attuale = {
          temp: this.emetti('indice', {
            operandi: [oggetto.temp, indice.temp],
            tipiOperandi: [oggetto.tipo, indice.tipo], tipo: tipoDest, span,
          }),
          tipo: tipoDest,
        };
      const ricarica = this.proteggi(
        attuale ? [oggetto, indice, attuale]
          : [oggetto, indice], istr.valore, span);
      let valore = this.espressione(istr.valore);
      const [oggettoOra, indiceOra, attualeOra] = ricarica();
      if (attualeOra) valore = this.binaria(istr.operatore.slice(0, -1), attualeOra, valore, istr);
      valore = this.converti(valore, tipoDest, span);
      imposta = () => this.emetti('imposta_indice', {
        operandi: [oggettoOra.temp, indiceOra.temp, valore.temp],
        tipiOperandi: [oggettoOra.tipo, indiceOra.tipo, valore.tipo], span,
      });
    }
    imposta();
  }
  scegli(istr) {
    const span = istr.span;
    const valore = this.espressione(istr.valore);
    const slot = this.slotInterno('scegli', istr.tipoValore);
    this.scriviSlot(slot, 'locale', valore, span);
    const fine = this.nuovoBlocco('scegli.fine');
    const assegnaCattura = (nome, valoreCattura) => {
      if (nome === '_') return;
      const tipoSlot = this.locali.get(nome) || this.globali.get(nome);
      this.scriviSlot(nome, this.ambitoDi(nome),
        this.converti(valoreCattura, tipoSlot, span), span);
    };
    istr.casi.forEach((caso, indiceCaso) => {
      const modello = caso.modello;
      const ultimo = indiceCaso === istr.casi.length - 1;
      let bloccoCorpo = null;
      let bloccoProssimo = null;
      if (modello.tipo !== 'altrimenti' && modello.tipo !== 'cattura') {
        const scrutinee = this.leggi(slot, istr.tipoValore, span);
        let condizione;
        if (modello.tipo === 'letterale') {
          const tipoCostante = modello.valore === null ? istr.tipoValore
            : typeof modello.valore === 'number' ? 'numero'
            : typeof modello.valore === 'string' ? 'testo' : 'booleano';
          condizione = this.binaria('==', scrutinee,
            this.costante(modello.valore, tipoCostante, span), istr);
        } else if (modello.tipo === 'variante') {
          condizione = {
            temp: this.emetti('variante_uguale', {
              indiceVariante: modello.indiceVariante,
              operandi: [scrutinee.temp], tipiOperandi: [scrutinee.tipo],
              tipo: 'booleano', span,
            }),
            tipo: 'booleano',
          };
        } else { // successo / errore
          const riuscito = {
            temp: this.emetti('esito_riuscito', {
              operandi: [scrutinee.temp], tipiOperandi: [scrutinee.tipo],
              tipo: 'booleano', span,
            }),
            tipo: 'booleano',
          };
          condizione = modello.tipo === 'successo' ? riuscito : {
            temp: this.emetti('non', {
              operandi: [riuscito.temp], tipiOperandi: ['booleano'],
              tipo: 'booleano', span,
            }),
            tipo: 'booleano',
          };
        }
        bloccoCorpo = this.nuovoBlocco('caso.vero');
        bloccoProssimo = ultimo ? fine : this.nuovoBlocco('caso.prossimo');
        this.termina({
          tipo: 'salto_se', condizione: condizione.temp,
          vero: bloccoCorpo.nome, falso: bloccoProssimo.nome, span,
        });
        this.vaiA(bloccoCorpo);
      }
      // catture del modello
      if (modello.tipo === 'cattura') {
        assegnaCattura(modello.nome, this.leggi(slot, modello.tipoCattura, span));
      } else if (modello.tipo === 'successo' || modello.tipo === 'errore') {
        const scrutinee = this.leggi(slot, istr.tipoValore, span);
        assegnaCattura(modello.nome, {
          temp: this.emetti(modello.tipo === 'successo' ? 'esito_valore' : 'esito_messaggio', {
            operandi: [scrutinee.temp], tipiOperandi: [scrutinee.tipo],
            tipo: modello.tipoCattura, span,
          }),
          tipo: modello.tipoCattura,
        });
      } else if (modello.tipo === 'variante') {
        modello.nomi.forEach((nome, i) => {
          if (nome === '_') return;
          const scrutinee = this.leggi(slot, istr.tipoValore, span);
          assegnaCattura(nome, {
            temp: this.emetti('variante_valore', {
              indiceValore: i, indiceVariante: modello.indiceVariante,
              operandi: [scrutinee.temp], tipiOperandi: [scrutinee.tipo],
              tipo: modello.tipiValori[i], span,
            }),
            tipo: modello.tipiValori[i],
          });
        });
      }
      this.blocco(caso.corpo);
      if (!this.corrente.terminatore)
        this.termina({ tipo: 'salto', destinazione: fine.nome, span });
      if (bloccoProssimo && bloccoProssimo !== fine) this.vaiA(bloccoProssimo);
    });
    this.vaiA(fine);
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
        const elemento = expr.tipoElemento;
        const valori = this.valutaSequenza(expr.elementi,
          (v) => this.converti(v, elemento, span), span);
        return {
          temp: this.emetti('lista', {
            operandi: valori.map((v) => v.temp), tipiOperandi: valori.map((v) => v.tipo),
            tipo: expr.tipoInferito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'dizionario': {
        const exprs = expr.coppie.flatMap((c) => [c.chiave, c.valore]);
        const valori = this.valutaSequenza(exprs,
          (v, i) => (i % 2 ? this.converti(v, expr.tipoValore, span) : v), span);
        const operandi = valori.map((v) => v.temp);
        const tipiOperandi = valori.map((v) => v.tipo);
        return {
          temp: this.emetti('dizionario', {
            operandi, tipiOperandi, tipo: expr.tipoInferito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'campo': {
        if (expr.varianteInfo) {
          return {
            temp: this.emetti('enumerazione', {
              nomeTipo: expr.varianteInfo.nomeTipo, variante: expr.varianteInfo.variante,
              indiceVariante: expr.varianteInfo.indice,
              operandi: [], tipiOperandi: [], tipo: expr.tipoInferito, span,
            }),
            tipo: expr.tipoInferito,
          };
        }
        const oggetto = this.espressione(expr.oggetto);
        return {
          temp: this.emetti('campo', {
            campo: expr.campo, indiceCampo: expr.indiceCampo, nomeTipo: expr.nomeTipoStruttura,
            operandi: [oggetto.temp], tipiOperandi: [oggetto.tipo],
            tipo: expr.tipoInferito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'prova': {
        const esito = this.espressione(expr.expr);
        return {
          temp: this.emetti('prova', {
            operandi: [esito.temp], tipiOperandi: [esito.tipo],
            tipo: expr.tipoInferito, tipoRestituito: this.tipoRestituito, span,
          }),
          tipo: expr.tipoInferito,
        };
      }
      case 'indice': {
        const [lista, indice] = this.valutaSequenza([expr.lista, expr.indice], null, span);
        const op = eDizionario(lista.tipo) ? 'chiave' : 'indice';
        return {
          temp: this.emetti(op, {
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
        const [sx, dx] = this.valutaSequenza([expr.sx, expr.dx], null, span);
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
    if (expr.costruzione) {
      // campi valutati nell'ordine scritto, operandi in ordine di definizione
      const valutati = this.valutaSequenza(
        expr.argomentiNominati.map((a) => a.valore),
        (v, i) => this.converti(v,
          expr.costruzione.campi.find((c) => c.nome === expr.argomentiNominati[i].nome).tipo, span),
        span);
      const valori = new Map(expr.argomentiNominati.map((a, i) => [a.nome, valutati[i]]));
      const ordinati = expr.costruzione.campi.map((c) => valori.get(c.nome));
      return {
        temp: this.emetti('struttura', {
          nomeTipo: expr.costruzione.nomeTipo,
          campi: expr.costruzione.campi.map((c) => c.nome),
          operandi: ordinati.map((v) => v.temp),
          tipiOperandi: ordinati.map((v) => v.tipo),
          tipo: expr.tipoInferito, span,
        }),
        tipo: expr.tipoInferito,
      };
    }
    if (expr.varianteInfo) {
      const argomenti = this.valutaSequenza(expr.argomenti,
        (v, i) => this.converti(v, expr.varianteInfo.tipi[i], span), span);
      return {
        temp: this.emetti('enumerazione', {
          nomeTipo: expr.varianteInfo.nomeTipo, variante: expr.varianteInfo.variante,
          indiceVariante: expr.varianteInfo.indice,
          operandi: argomenti.map((a) => a.temp),
          tipiOperandi: argomenti.map((a) => a.tipo),
          tipo: expr.tipoInferito, span,
        }),
        tipo: expr.tipoInferito,
      };
    }
    if (INCORPORATE.includes(nome)) {
      const argomenti = this.valutaSequenza(expr.argomenti, null, span);
      const op = { lunghezza: 'lunghezza', aggiungi: 'aggiungi', numero: 'converti_numero',
        testo: 'converti_testo', casuale: 'casuale', arrotonda: 'arrotonda', oppure: 'oppure',
        successo: 'esito_successo', errore: 'esito_errore', chiavi: 'chiavi',
        contiene: 'contiene', rimuovi: 'rimuovi' }[nome]
        || (nome === '_dividi' ? 'dividi_testo' : nome.replace(/^_/, ''));
        // 0.7/0.8: verifica e primitive std (dividi aritmetica già esiste)
      let args = argomenti;
      if (nome === 'aggiungi')
        args = [argomenti[0], this.converti(argomenti[1], dentroLista(expr.tipoInferito), span)];
      if (nome === 'successo')
        args = [this.converti(argomenti[0], dentroEsito(expr.tipoInferito), span)];
      if (nome === 'oppure' && argomenti[0].tipo !== 'niente')
        args = [argomenti[0], this.converti(argomenti[1], expr.tipoInferito, span)];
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
    const argomenti = this.valutaSequenza(expr.argomenti,
      (v, i) => this.converti(v, firma.parametri[i], span), span);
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
        const v = this.predefinito(this.tipoRestituito, this.span);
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
  const definizioni = istruzioni.definizioni ||
    { strutture: new Map(), enumerazioni: new Map() };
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
      istr.firma.restituisce, locali, globali, firme, false, istr.span, definizioni);
    for (const [nome, tipo] of locali)
      if (!istr.parametri.some((p) => p.nome === nome))
        gen.scriviSlot(nome, 'locale', gen.predefinito(tipo, istr.span), istr.span);
    gen.blocco(istr.corpo);
    funzioni.push(gen.chiudi());
  }
  const genMain = new GeneratoreFunzione('principale', [], 'niente', new Map(), globali, firme, true, null, definizioni);
  for (const [nome, tipo] of globali)
    genMain.scriviSlot(nome, 'globale', genMain.predefinito(tipo, null), null);
  genMain.blocco(corpoPrincipale);
  funzioni.push(genMain.chiudi());
  return {
    funzioni,
    globali: [...globali.entries()].map(([nome, tipo]) => ({ nome, tipo })),
    definizioni: {
      strutture: [...definizioni.strutture.entries()].map(([nome, def]) => ({
        nome, campi: def.campi.map((c) => ({ nome: c.nome, tipo: c.tipo })),
      })),
      enumerazioni: [...definizioni.enumerazioni.entries()].map(([nome, def]) => ({
        nome, varianti: def.varianti.map((v) => ({ nome: v.nome, tipi: v.tipi })),
      })),
    },
  };
}

function generaIR(sorgente, nomeFile, opzioni = {}) {
  const istruzioni = controllaTipi(sorgente, nomeFile, opzioni);
  // systems non passa dall'IR hosted: rifiuto chiaro, mai crash
  const cercaSystems = (v, visti = new Set()) => {
    if (!v || typeof v !== 'object' || visti.has(v)) return null;
    visti.add(v);
    if (v.tipo === 'pericoloso' || v.tipo === 'conversione_puntatore' ||
        v.conversioneBassa || v.tipoArgomento ||
        ['leggi_porta_u8', 'scrivi_porta_u8', 'leggi_porta_u16', 'scrivi_porta_u16', 'leggi_porta_u32', 'scrivi_porta_u32',
  'leggi_volatile', 'scrivi_volatile', 'carica_idt', 'abilita_interrupt',
  'disabilita_interrupt', 'rimappa_pic',
  'smaschera_irq', 'maschera_irq', 'info_multiboot',
  'magic_multiboot', 'inizio_heap', 'fine_heap', 'cambia_contesto',
  'indirizzo_funzione', 'leggi_flag_interrupt', 'in_handler',
  'trampolino_fine', 'frame_interrotto', 'campo_frame', 'cambia_stack_interrotto',
  'leggi_cr0', 'leggi_cr2', 'leggi_cr3', 'leggi_cr4', 'scrivi_cr3',
  'invalida_tlb', 'abilita_nx', 'cpuid_eax', 'cpuid_edx', 'cpuid_ecx', 'inizio_testo',
  'fine_testo', 'inizio_dati', 'fine_dati', 'guardia_stack',
  'chiama_indirizzo', 'imposta_rsp0', 'leggi_rsp0',
  'syscall_utente', 'memoria_utente', 'scrivi_byte_utente',
  'leggi_byte_utente'].includes(v.nome) ||
        (typeof v.tipoInferito === 'string' &&
          /^(u8|u16|u32|u64|i8|i16|i32|i64|usize|isize|puntatore\[)/.test(v.tipoInferito)))
      return v;
    for (const figlio of Object.values(v)) {
      if (Array.isArray(figlio)) {
        for (const e of figlio) { const r = cercaSystems(e, visti); if (r) return r; }
      } else { const r = cercaSystems(figlio, visti); if (r) return r; }
    }
    return null;
  };
  const nodoSystems = cercaSystems(istruzioni);
  if (nodoSystems)
    throw new ErroreDante(
      'questo programma usa Dante Systems (tipi fissi, puntatori, pericoloso o intrinseci): compila con dante costruisci --target x86_64-none, il profilo hosted non lo supporta',
      nodoSystems.span);
  const programma = abbassaProgramma(istruzioni);
  verificaIR(programma);
  return programma;
}

// ---------- Verificatore IR ----------
function tipoValidoIR(t, definizioni) {
  // A1: nessun tipo non concreto in IR (niente sconosciuto, niente ?n)
  if (['numero', 'testo', 'booleano', 'niente'].includes(t)) return true;
  if (typeof t !== 'string') return false;
  if (eForse(t)) return dentroForse(t) !== 'niente' && !eForse(dentroForse(t)) && tipoValidoIR(dentroForse(t), definizioni);
  if (eLista(t)) return dentroLista(t) !== 'niente' && tipoValidoIR(dentroLista(t), definizioni);
  if (eEsito(t)) return dentroEsito(t) !== 'niente' && !eEsito(dentroEsito(t)) && tipoValidoIR(dentroEsito(t), definizioni);
  if (eDizionario(t)) {
    const [chiave, valore] = partiDizionario(t);
    return ['numero', 'testo', 'booleano'].includes(chiave) &&
      valore !== 'niente' && tipoValidoIR(valore, definizioni);
  }
  if (definizioni && (definizioni.strutture.has(t) || definizioni.enumerazioni.has(t))) return true;
  return false;
}
function definizioniIR(programma) {
  const def = programma.definizioni || { strutture: [], enumerazioni: [] };
  return {
    strutture: new Map((def.strutture || []).map((s) => [s.nome, s])),
    enumerazioni: new Map((def.enumerazioni || []).map((e) => [e.nome, e])),
  };
}
// Validazione strutturale (A12): IR costruita/mutata a mano con campi
// mancanti o di tipo sbagliato deve dare ErroreDante italiano, mai un
// TypeError JS. Qui solo la forma e gli invarianti dichiarativi
// (principale unica senza parametri, definizioni senza duplicati,
// niente cicli diretti di tipi); tipi e flusso restano sotto. La forma
// copre anche tutto cio' che il backend C interpola senza escape
// (temporanei, etichette di blocco, riga/colonna degli span) o come
// letterale C (domanda di chiedi, costanti testo, nomi): senza, una IR
// a mano via API generava C invalido o iniettabile. I nomi di
// funzione/slot/tipo sono gia' codificati dal backend (nomeC) o
// confrontati con le definizioni, ma NUL/surrogati solitari li
// renderebbero letterali C invalidi: rifiutati qui.
// testo rappresentabile come letterale C: niente NUL (troncherebbe)
// e niente surrogati solitari (JSON.stringify li emette come \ud800,
// escape universale invalido in C). Usato anche dal backend per nomeFile.
function testoSicuroIR(v) {
  if (typeof v !== 'string' || v.includes('\0')) return false;
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    // C0 senza escape C valido (JSON.stringify emette \u0001, che gcc
    // rifiuta): ammessi solo \b \t \n \f \r
    if (c < 0x20 && ![8, 9, 10, 12, 13].includes(c)) return false;
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = v.charCodeAt(i + 1);
      if (!(d >= 0xdc00 && d <= 0xdfff)) return false;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return false;
  }
  return true;
}
function validaStrutturaIR(programma, errore) {
  const oggetto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const stringa = (v) => typeof v === 'string' && v.length > 0;
  const nomeSicuro = (v) => stringa(v) && testoSicuroIR(v);
  // formati reali generati dal frontend: temporanei %tN, blocchi
  // "ingresso" oppure "<base[.segmento]>.N" (se.vero.3, e.fine.12);
  // per IR a mano anche un identificatore semplice (etichetta C sicura)
  const temporaneo = (v) => typeof v === 'string' && /^%t\d+$/.test(v);
  const nomeBlocco = (v) => typeof v === 'string' &&
    /^([A-Za-z_][A-Za-z0-9_]*|[a-z]+(\.[a-z]+)*\.\d+)$/.test(v);
  const interoNonNegativo = (v) => Number.isInteger(v) && v >= 0 && v <= 2147483647;
  // span (dove presente): riga/colonna e affini interi >= 0, nomeFile
  // testo sicuro o null; finiscono interpolati nel C (posizione, #line)
  const validaSpan = (span, dove) => {
    if (span === undefined || span === null) return;
    if (!oggetto(span)) errore(`struttura malformata: span di ${dove} non è un oggetto`);
    for (const campo of ['riga', 'colonna', 'fineRiga', 'fineColonna', 'inizio', 'fine'])
      if (span[campo] !== undefined && !interoNonNegativo(span[campo]))
        errore(`struttura malformata: span di ${dove} con "${campo}" non intero >= 0`);
    if (span.nomeFile !== undefined && span.nomeFile !== null &&
        !testoSicuroIR(span.nomeFile))
      errore(`struttura malformata: span di ${dove} con "nomeFile" non testuale sicuro`);
  };
  if (!oggetto(programma)) errore('struttura malformata: atteso un oggetto programma');
  if (!Array.isArray(programma.funzioni) || !programma.funzioni.length)
    errore('nessuna funzione');
  if (!Array.isArray(programma.globali))
    errore('struttura malformata: "globali" deve essere una lista (anche vuota)');
  for (const g of programma.globali || [])
    if (!oggetto(g) || !nomeSicuro(g.nome) || !stringa(g.tipo))
      errore('struttura malformata: variabile globale senza nome/tipo testuali');
  const def = programma.definizioni === undefined
    ? { strutture: [], enumerazioni: [] } : programma.definizioni;
  if (!oggetto(def) ||
      (def.strutture !== undefined && !Array.isArray(def.strutture)) ||
      (def.enumerazioni !== undefined && !Array.isArray(def.enumerazioni)))
    errore('struttura malformata: "definizioni" con liste strutture/enumerazioni');
  const nomiTipi = new Set();
  const archi = new Map(); // tipo -> tipi contenuti direttamente (default infinito)
  for (const s of def.strutture || []) {
    if (!oggetto(s) || !nomeSicuro(s.nome) || !Array.isArray(s.campi))
      errore('struttura malformata: definizione di struttura senza nome/campi');
    if (nomiTipi.has(s.nome)) errore(`definizione del tipo "${s.nome}" duplicata`);
    nomiTipi.add(s.nome);
    const campi = new Set();
    for (const c of s.campi) {
      if (!oggetto(c) || !nomeSicuro(c.nome) || !stringa(c.tipo))
        errore(`struttura malformata: campo di "${s.nome}" senza nome/tipo testuali`);
      if (campi.has(c.nome)) errore(`campo "${c.nome}" duplicato nella struttura "${s.nome}"`);
      campi.add(c.nome);
    }
    archi.set(s.nome, s.campi.map((c) => c.tipo));
  }
  for (const e of def.enumerazioni || []) {
    if (!oggetto(e) || !nomeSicuro(e.nome) || !Array.isArray(e.varianti))
      errore('struttura malformata: definizione di enumerazione senza nome/varianti');
    if (nomiTipi.has(e.nome)) errore(`definizione del tipo "${e.nome}" duplicata`);
    nomiTipi.add(e.nome);
    if (!e.varianti.length) errore(`enumerazione "${e.nome}" senza varianti`);
    const varianti = new Set();
    for (const v of e.varianti) {
      if (!oggetto(v) || !nomeSicuro(v.nome) || !Array.isArray(v.tipi) ||
          !v.tipi.every(stringa))
        errore(`struttura malformata: variante di "${e.nome}" senza nome/tipi testuali`);
      if (varianti.has(v.nome)) errore(`variante "${v.nome}" duplicata nella enumerazione "${e.nome}"`);
      varianti.add(v.nome);
    }
    archi.set(e.nome, e.varianti[0].tipi);
  }
  // ciclo diretto struttura/enumerazione: valore predefinito infinito
  const stato = new Map();
  const visita = (nome, percorso) => {
    if (stato.get(nome) === 2) return;
    if (stato.get(nome) === 1)
      errore(`tipo ricorsivo diretto (${[...percorso, nome].join(' contiene ')}): passa da forse/lista/dizionario`);
    stato.set(nome, 1);
    for (const vicino of archi.get(nome) || [])
      if (archi.has(vicino)) visita(vicino, [...percorso, nome]);
    stato.set(nome, 2);
  };
  for (const nome of archi.keys()) visita(nome, []);
  let principali = 0;
  for (const fn of programma.funzioni) {
    if (!oggetto(fn) || !nomeSicuro(fn.nome) || !Array.isArray(fn.parametri) ||
        !stringa(fn.tipoRestituito) || !Array.isArray(fn.locali) ||
        !Array.isArray(fn.blocchi) || !fn.blocchi.length)
      errore('struttura malformata: funzione senza nome/parametri/tipoRestituito/locali/blocchi');
    validaSpan(fn.span, `funzione "${fn.nome}"`);
    const parametri = new Set();
    for (const p of fn.parametri) {
      if (!oggetto(p) || !nomeSicuro(p.nome) || !stringa(p.tipo))
        errore(`struttura malformata: parametro di "${fn.nome}" senza nome/tipo testuali`, fn.span);
      if (parametri.has(p.nome)) errore(`parametro "${p.nome}" duplicato in "${fn.nome}"`, fn.span);
      parametri.add(p.nome);
    }
    for (const l of fn.locali) {
      if (!oggetto(l) || !nomeSicuro(l.nome) || !stringa(l.tipo))
        errore(`struttura malformata: slot locale di "${fn.nome}" senza nome/tipo testuali`, fn.span);
      if (l.parametro !== undefined && typeof l.parametro !== 'boolean')
        errore(`struttura malformata: slot locale "${l.nome}" di "${fn.nome}" con "parametro" non booleano`, fn.span);
      if (l.parametro && !parametri.has(l.nome))
        errore(`struttura malformata: slot locale "${l.nome}" di "${fn.nome}" segnato parametro ma non e' un parametro`, fn.span);
    }
    if (fn.principale) {
      principali++;
      if (fn.nome !== 'principale')
        errore(`funzione principale con nome "${fn.nome}": deve chiamarsi "principale"`, fn.span);
      if (fn.parametri.length)
        errore('la funzione principale non deve avere parametri', fn.span);
      if (fn.tipoRestituito !== 'niente')
        errore(`la funzione principale deve restituire niente, non ${fn.tipoRestituito}`, fn.span);
    } else if (fn.nome === 'principale') {
      errore('funzione "principale" senza il contrassegno principale', fn.span);
    }
    const etichetteC = new Set();
    for (const b of fn.blocchi) {
      if (oggetto(b) && typeof b.nome === 'string') {
        const etichetta = b.nome.replace(/\./g, '_');
        if (etichetteC.has(etichetta))
          errore(`struttura malformata: blocchi di "${fn.nome}" con la stessa etichetta C "${etichetta}"`, fn.span);
        etichetteC.add(etichetta);
      }
      if (!oggetto(b) || !nomeBlocco(b.nome) || !Array.isArray(b.istruzioni))
        errore(`struttura malformata: blocco di "${fn.nome}" senza nome valido (ingresso, base.N o identificatore) o senza istruzioni`, fn.span);
      for (const istr of b.istruzioni) {
        if (!oggetto(istr) || !stringa(istr.op) ||
            !Array.isArray(istr.operandi) || !istr.operandi.every(temporaneo) ||
            !Array.isArray(istr.tipiOperandi) || !istr.tipiOperandi.every(stringa) ||
            (istr.risultato != null && !temporaneo(istr.risultato)) ||
            (istr.tipo != null && !stringa(istr.tipo)))
          errore(`struttura malformata: istruzione del blocco ${b.nome} in "${fn.nome}" senza op/operandi/tipiOperandi validi (temporanei %tN)`, fn.span);
        validaSpan(istr.span, `istruzione ${istr.op} del blocco ${b.nome} in "${fn.nome}"`);
        // campi interpolati nel C come letterali/indici: forma esatta
        if (istr.op === 'chiedi' && istr.domanda !== undefined &&
            !testoSicuroIR(istr.domanda))
          errore(`struttura malformata: "domanda" di chiedi deve essere un testo senza NUL/surrogati solitari (o assente)`, istr.span);
        if (istr.op === 'costante' && typeof istr.valore === 'string' &&
            !testoSicuroIR(istr.valore))
          errore('struttura malformata: costante testo con NUL o surrogati solitari', istr.span);
        for (const campo of ['indiceCampo', 'indiceVariante', 'indiceValore'])
          if (istr[campo] !== undefined && !interoNonNegativo(istr[campo]))
            errore(`struttura malformata: "${campo}" di ${istr.op} non è un intero >= 0`, istr.span);
      }
      const t = b.terminatore;
      if (t != null && (!oggetto(t) || !stringa(t.tipo) ||
          (t.tipo === 'salto' && !nomeBlocco(t.destinazione)) ||
          (t.tipo === 'salto_se' && (!temporaneo(t.condizione) ||
            !nomeBlocco(t.vero) || !nomeBlocco(t.falso))) ||
          (t.tipo === 'restituisci' && t.valore != null && !temporaneo(t.valore))))
        errore(`struttura malformata: terminatore del blocco ${b.nome} in "${fn.nome}"`, fn.span);
      if (t != null) validaSpan(t.span, `terminatore del blocco ${b.nome} in "${fn.nome}"`);
    }
  }
  if (principali > 1) errore('più di una funzione principale');
}
function verificaIR(programma) {
  try {
    return verificaIRInterna(programma);
  } catch (e) {
    if (e instanceof ErroreDante) throw e;
    // rete di sicurezza A12: mai errori JS grezzi all'utente, nemmeno
    // da getter ostili o valori lanciati non-Error in una IR a mano
    throw new ErroreDante('IR non valida: struttura malformata (campi mancanti, di tipo sbagliato o annidamento eccessivo)', null, null, 'dante.ir-non-valida');
  }
}
function verificaIRInterna(programma) {
  const errore = (msg, span) => { throw new ErroreDante(`IR non valida: ${msg}`, span || null, null, 'dante.ir-non-valida'); };
  validaStrutturaIR(programma, errore);
  const firme = new Map();
  for (const fn of programma.funzioni) {
    if (firme.has(fn.nome)) errore(`funzione "${fn.nome}" duplicata`, fn.span);
    firme.set(fn.nome, fn);
  }
  if (![...firme.values()].some((f) => f.principale)) errore('manca la funzione principale');
  const definizioni = definizioniIR(programma);
  for (const [nome, def] of definizioni.strutture)
    def.campi.forEach((c) => {
      if (!tipoValidoIR(c.tipo, definizioni)) errore(`campo ${nome}.${c.nome} di tipo non valido "${c.tipo}"`);
    });
  for (const [nome, def] of definizioni.enumerazioni)
    def.varianti.forEach((v) => v.tipi.forEach((t) => {
      if (!tipoValidoIR(t, definizioni)) errore(`variante ${nome}.${v.nome} con tipo non valido "${t}"`);
    }));
  const globali = new Map();
  for (const g of programma.globali || []) {
    if (globali.has(g.nome)) errore(`variabile globale "${g.nome}" duplicata`);
    if (!tipoValidoIR(g.tipo, definizioni)) errore(`tipo globale non valido "${g.tipo}"`);
    globali.set(g.nome, g.tipo);
  }
  for (const fn of programma.funzioni) verificaFunzione(fn, firme, globali, definizioni, errore);
  return true;
}
function verificaFunzione(fn, firme, globali, definizioni, errore) {
  if (!tipoValidoIR(fn.tipoRestituito, definizioni)) errore(`tipo restituito non valido in "${fn.nome}"`, fn.span);
  const locali = new Map();
  for (const l of fn.locali) {
    if (locali.has(l.nome)) errore(`slot locale "${l.nome}" duplicato in "${fn.nome}"`, fn.span);
    if (!tipoValidoIR(l.tipo, definizioni)) errore(`tipo locale non valido "${l.tipo}"`, fn.span);
    locali.set(l.nome, l.tipo);
  }
  for (const p of fn.parametri) {
    if (!locali.has(p.nome)) errore(`parametro "${p.nome}" senza slot locale in "${fn.nome}"`, fn.span);
    if (locali.get(p.nome) !== p.tipo)
      errore(`parametro "${p.nome}" di tipo ${p.tipo} ma slot locale di tipo ${locali.get(p.nome)} in "${fn.nome}"`, fn.span);
    if (!tipoValidoIR(p.tipo, definizioni)) errore(`tipo parametro non valido "${p.tipo}"`, fn.span);
  }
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
      verificaIstruzione(istr, { fn, firme, globali, locali, definizioni, usa, errore });
      if (istr.risultato) {
        if (definiti.has(istr.risultato)) errore(`temporaneo ${istr.risultato} definito due volte`, istr.span);
        definiti.add(istr.risultato);
        tipiTemp.set(istr.risultato, istr.tipo);
      }
    }
    const t = blocco.terminatore;
    if (t.tipo === 'salto') {
      if (!nomiBlocchi.has(t.destinazione)) errore(`salto a blocco inesistente "${t.destinazione}"`, t.span);
      if (blocco.nome === 'ingresso' && t.destinazione === 'ingresso')
        errore('salto dal blocco ingresso a se stesso', t.span);
    } else if (t.tipo === 'salto_se') {
      if (usa(t.condizione, t.span) !== 'booleano') errore('salto_se con condizione non booleana', t.span);
      for (const d of [t.vero, t.falso]) {
        if (!nomiBlocchi.has(d)) errore(`salto_se a blocco inesistente "${d}"`, t.span);
        if (blocco.nome === 'ingresso' && d === 'ingresso')
          errore('salto dal blocco ingresso a se stesso', t.span);
      }
    } else if (t.tipo === 'restituisci') {
      if (fn.principale) errore('restituisci nella funzione principale', t.span);
      if (fn.tipoRestituito === 'niente') {
        if (t.valore) errore(`"${fn.nome}" restituisce niente ma il terminatore ha un valore`, t.span);
      } else {
        if (!t.valore) errore(`"${fn.nome}" deve restituire ${fn.tipoRestituito} ma il terminatore è vuoto`, t.span);
        const tv = usa(t.valore, t.span);
        if (t.tipoValore !== undefined && t.tipoValore !== tv)
          errore(`"${fn.nome}": tipoValore dichiarato ${t.tipoValore} ma il valore è ${tv}`, t.span);
        if (tv !== fn.tipoRestituito)
          errore(`"${fn.nome}" restituisce ${tv} invece di ${fn.tipoRestituito}`, t.span);
      }
    } else if (t.tipo === 'fine') {
      if (!fn.principale) errore(`terminatore fine fuori dalla funzione principale`, t.span);
    } else errore(`terminatore sconosciuto "${t.tipo}"`, t.span);
  }
}
function verificaIstruzione(istr, ctx) {
  const { fn, firme, globali, locali, definizioni, usa, errore } = ctx;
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
    if (!tipoValidoIR(istr.tipo, definizioni)) errore(`operazione ${istr.op}: tipo risultato non valido "${istr.tipo}"`, istr.span);
  };
  switch (istr.op) {
    case 'costante': {
      arity(0); risultato();
      const v = istr.valore, t = istr.tipo;
      const coerente =
        t === 'numero' ? typeof v === 'number'
        : t === 'testo' ? typeof v === 'string'
        : t === 'booleano' ? typeof v === 'boolean'
        : t === 'niente' || eForse(t) ? v === null
        : false;
      if (!coerente) errore(`costante ${JSON.stringify(v)} incoerente col tipo ${t}`, istr.span);
      break;
    }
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
      if (slot.get(istr.nome) !== tipi[0])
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
            (eForse(tipi[0]) && dentroForse(tipi[0]) === tipi[1]) ||
            (eForse(tipi[1]) && dentroForse(tipi[1]) === tipi[0])))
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
        if (p.tipo !== tipi[i]) errore(`argomento ${i + 1} di ${istr.nome}: ${tipi[i]} invece di ${p.tipo}`, istr.span);
      });
      risultato(firma.tipoRestituito);
      break;
    }
    case 'lunghezza':
      arity(1); risultato('numero');
      if (!eLista(tipi[0]) && !eDizionario(tipi[0]) && tipi[0] !== 'testo')
        errore('lunghezza vuole lista, testo o dizionario', istr.span);
      break;
    case 'aggiungi':
      arity(2); risultato();
      if (!eLista(tipi[0]) || istr.tipo !== tipi[0]) errore('aggiungi vuole una lista e restituisce la stessa lista', istr.span);
      if (dentroLista(tipi[0]) !== tipi[1])
        errore(`aggiungi di ${tipi[1]} in ${tipi[0]}`, istr.span);
      break;
    case 'converti_numero':
      arity(1); risultato('numero');
      if (tipi[0] !== 'testo' && tipi[0] !== 'numero') errore('converti_numero vuole testo o numero', istr.span);
      break;
    case 'formatta':
      arity(1); risultato('testo');
      break;
    case 'converti_testo':
      arity(1); risultato('testo');
      if (!['numero', 'testo', 'booleano'].includes(tipi[0])) errore('converti_testo vuole numero, testo o booleano', istr.span);
      break;
    case 'casuale': arity(2); risultato('numero'); if (tipi.some((t) => t !== 'numero')) errore('casuale vuole numeri', istr.span); break;
    case 'arrotonda': arity(1); risultato('numero'); if (tipi[0] !== 'numero') errore('arrotonda vuole numero', istr.span); break;
    case 'oppure':
      arity(2); risultato();
      if (!eForse(tipi[0]) || istr.tipo !== dentroForse(tipi[0]) || istr.tipo !== tipi[1])
        errore(`oppure incoerente: ${tipi[0]}, riserva ${tipi[1]}, risultato ${istr.tipo}`, istr.span);
      break;
    case 'chiedi': arity(0); risultato('testo'); break;
    case 'lista':
      risultato();
      if (!eLista(istr.tipo)) errore('lista con tipo risultato non lista', istr.span);
      tipi.forEach((t) => {
        if (t !== dentroLista(istr.tipo))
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
      // unica conversione residua: esito[T] -> esito[forse T] (stessa
      // rappresentazione); tutto il resto è uguaglianza o crea_forse
      if (!(eEsito(istr.tipo) && eEsito(tipi[0]) && istr.tipo !== tipi[0] &&
            compatibile(istr.tipo, tipi[0])))
        errore(`copia incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'struttura': {
      risultato(istr.nomeTipo);
      const def = definizioni.strutture.get(istr.nomeTipo);
      if (!def) errore(`struttura sconosciuta "${istr.nomeTipo}"`, istr.span);
      // i nomi dei campi devono coincidere con la definizione, in ordine
      const nomiAttesi = def.campi.map((c) => c.nome);
      if (!Array.isArray(istr.campi) ||
          istr.campi.length !== nomiAttesi.length ||
          istr.campi.some((nome, i) => nome !== nomiAttesi[i]))
        errore(`operazione struttura ${istr.nomeTipo}: campi [${Array.isArray(istr.campi) ? istr.campi.join(', ') : '?'}] incoerenti con la definizione (campi: ${nomiAttesi.join(', ') || 'nessuno'})`, istr.span);
      arity(def.campi.length);
      def.campi.forEach((campo, i) => {
        if (campo.tipo !== tipi[i])
          errore(`campo ${istr.nomeTipo}.${campo.nome}: ${tipi[i]} invece di ${campo.tipo}`, istr.span);
      });
      break;
    }
    case 'enumerazione': {
      risultato(istr.nomeTipo);
      const def = definizioni.enumerazioni.get(istr.nomeTipo);
      if (!def) errore(`enumerazione sconosciuta "${istr.nomeTipo}"`, istr.span);
      const variante = def.varianti[istr.indiceVariante];
      if (!variante || variante.nome !== istr.variante)
        errore(`variante ${istr.nomeTipo}.${istr.variante} incoerente`, istr.span);
      arity(variante.tipi.length);
      variante.tipi.forEach((t, i) => {
        if (t !== tipi[i])
          errore(`valore ${i + 1} di ${istr.nomeTipo}.${istr.variante}: ${tipi[i]} invece di ${t}`, istr.span);
      });
      break;
    }
    case 'campo': {
      arity(1); risultato();
      const def = definizioni.strutture.get(tipi[0]);
      if (!def) errore(`campo su tipo non struttura ${tipi[0]}`, istr.span);
      const campo = def.campi[istr.indiceCampo];
      if (!campo || campo.nome !== istr.campo || istr.tipo !== campo.tipo)
        errore(`campo ${tipi[0]}.${istr.campo} incoerente`, istr.span);
      break;
    }
    case 'imposta_campo': {
      arity(2);
      if (istr.risultato) errore('imposta_campo non deve avere risultato', istr.span);
      const def = definizioni.strutture.get(tipi[0]);
      if (!def) errore(`imposta_campo su tipo non struttura ${tipi[0]}`, istr.span);
      const campo = def.campi[istr.indiceCampo];
      if (!campo || campo.nome !== istr.campo || campo.tipo !== tipi[1])
        errore(`imposta_campo ${tipi[0]}.${istr.campo} con ${tipi[1]} incoerente`, istr.span);
      break;
    }
    case 'dizionario': {
      risultato();
      if (!eDizionario(istr.tipo)) errore('dizionario con tipo risultato non dizionario', istr.span);
      if (tipi.length % 2) errore('dizionario con operandi dispari (servono coppie chiave/valore)', istr.span);
      const [chiave, valore] = partiDizionario(istr.tipo);
      for (let i = 0; i < tipi.length; i += 2) {
        if (tipi[i] !== chiave)
          errore(`chiave ${tipi[i]} in ${istr.tipo}`, istr.span);
        if (tipi[i + 1] !== valore)
          errore(`valore ${tipi[i + 1]} in ${istr.tipo}`, istr.span);
      }
      break;
    }
    case 'chiave': case 'chiave_valore': {
      arity(2); risultato();
      if (!eDizionario(tipi[0])) errore(`${istr.op} su ${tipi[0]}, non un dizionario`, istr.span);
      const [chiave, valore] = partiDizionario(tipi[0]);
      if (tipi[1] !== chiave)
        errore(`${istr.op} con chiave ${tipi[1]} invece di ${chiave}`, istr.span);
      // chiave assente e valore niente coincidono: su dizionario[K, forse V]
      // la lettura è forse V, mai "forse forse V" (audit C-01)
      const atteso = istr.op === 'chiave'
        ? (eForse(valore) ? valore : `forse ${valore}`) : valore;
      if (istr.tipo !== atteso) errore(`${istr.op} di ${tipi[0]} restituisce ${istr.tipo}, atteso ${atteso}`, istr.span);
      break;
    }
    case 'imposta_chiave': {
      arity(3);
      if (istr.risultato) errore('imposta_chiave non deve avere risultato', istr.span);
      if (!eDizionario(tipi[0])) errore(`imposta_chiave su ${tipi[0]}`, istr.span);
      const [chiave, valore] = partiDizionario(tipi[0]);
      if (tipi[1] !== chiave)
        errore(`imposta_chiave con chiave ${tipi[1]} invece di ${chiave}`, istr.span);
      if (valore !== tipi[2])
        errore(`imposta_chiave con valore ${tipi[2]} in ${tipi[0]}`, istr.span);
      break;
    }
    case 'imposta_indice': {
      arity(3);
      if (istr.risultato) errore('imposta_indice non deve avere risultato', istr.span);
      if (!eLista(tipi[0]) || tipi[1] !== 'numero' || dentroLista(tipi[0]) !== tipi[2])
        errore(`imposta_indice incoerente: ${tipi.join(', ')}`, istr.span);
      break;
    }
    case 'esito_successo':
      arity(1); risultato();
      if (!eEsito(istr.tipo) || dentroEsito(istr.tipo) !== tipi[0])
        errore(`esito_successo incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'esito_errore':
      arity(1); risultato();
      if (tipi[0] !== 'testo' || !eEsito(istr.tipo))
        errore(`esito_errore incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'esito_riuscito':
      arity(1); risultato('booleano');
      if (!eEsito(tipi[0])) errore(`esito_riuscito su ${tipi[0]}`, istr.span);
      break;
    case 'esito_valore':
      arity(1); risultato();
      if (!eEsito(tipi[0]) || dentroEsito(tipi[0]) !== istr.tipo)
        errore(`esito_valore incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'esito_messaggio':
      arity(1); risultato('testo');
      if (!eEsito(tipi[0])) errore(`esito_messaggio su ${tipi[0]}`, istr.span);
      break;
    case 'prova':
      arity(1); risultato();
      if (!eEsito(tipi[0]) || dentroEsito(tipi[0]) !== istr.tipo)
        errore(`prova incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      if (!eEsito(istr.tipoRestituito) || istr.tipoRestituito !== fn.tipoRestituito)
        errore('prova fuori da una funzione che restituisce esito[...]', istr.span);
      break;
    case 'variante_uguale': {
      arity(1); risultato('booleano');
      const def = definizioni.enumerazioni.get(tipi[0]);
      if (!def || !def.varianti[istr.indiceVariante])
        errore(`variante_uguale incoerente su ${tipi[0]}`, istr.span);
      break;
    }
    case 'variante_valore': {
      arity(1); risultato();
      const def = definizioni.enumerazioni.get(tipi[0]);
      // indiceVariante obbligatorio (A12): senza, un indice di un'altra
      // variante con lo stesso tipo passava in silenzio. La guardia
      // (variante_uguale che domina) resta garantita dal frontend:
      // vedi docs/ARCHITETTURA_COMPILATORE.md, sezione IR.
      const variante = def && def.varianti[istr.indiceVariante];
      if (!variante || variante.tipi[istr.indiceValore] !== istr.tipo)
        errore(`variante_valore incoerente su ${tipi[0]}: variante ${variante ? variante.nome : '?'} valore ${istr.indiceValore} non è ${istr.tipo}`, istr.span);
      break;
    }
    case 'chiavi':
      arity(1); risultato();
      if (!eDizionario(tipi[0]) || istr.tipo !== `lista[${partiDizionario(tipi[0])[0]}]`)
        errore(`chiavi incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'caratteri':
      arity(1); risultato('lista[testo]');
      if (tipi[0] !== 'testo')
        errore(`caratteri incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    case 'contiene': case 'rimuovi': {
      arity(2); risultato('booleano');
      if (!eDizionario(tipi[0])) errore(`${istr.op} su ${tipi[0]}`, istr.span);
      const chiave = partiDizionario(tipi[0])[0];
      if (tipi[1] !== chiave)
        errore(`${istr.op} con chiave ${tipi[1]} invece di ${chiave}`, istr.span);
      break;
    }
    case 'inverti': case 'ordina':
      arity(1); risultato();
      if (!eLista(tipi[0]) || istr.tipo !== tipi[0])
        errore(`${istr.op} incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      if (istr.op === 'ordina' && !['numero', 'testo'].includes(dentroLista(tipi[0])))
        errore(`ordina su ${tipi[0]}`, istr.span);
      break;
    case 'primo': case 'ultimo': {
      arity(1); risultato();
      // lista vuota e elemento niente coincidono (come C-01 per i dizionari)
      const elemento = eLista(tipi[0]) ? dentroLista(tipi[0]) : null;
      const atteso = elemento && (eForse(elemento) ? elemento : `forse ${elemento}`);
      if (!eLista(tipi[0]) || istr.tipo !== atteso)
        errore(`${istr.op} incoerente: ${tipi[0]} -> ${istr.tipo}`, istr.span);
      break;
    }
    default: {
      // 0.7/0.8: verifica e primitive della libreria standard, firme in tipi.js
      const firmaP = PRIMITIVE[istr.op] || PRIMITIVE['_' + istr.op] ||
        (istr.op === 'dividi_testo' ? PRIMITIVE._dividi : null);
      if (!firmaP) errore(`operazione IR sconosciuta "${istr.op}"`, istr.span);
      arity(firmaP.argomenti.length);
      risultato(firmaP.restituisce);
      firmaP.argomenti.forEach((atteso, i) => {
        if (atteso !== tipi[i])
          errore(`${istr.op}: argomento ${i + 1} ${tipi[i]} invece di ${atteso}`, istr.span);
      });
      break;
    }
    case 'stampa':
      if (istr.risultato) errore('stampa non deve avere risultato', istr.span);
      if (!tipi.length) errore('stampa senza valori', istr.span);
      break;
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
  const def = programma.definizioni || { strutture: [], enumerazioni: [] };
  for (const s of def.strutture || [])
    righe.push(`struttura ${s.nome} { ${s.campi.map((c) => `${c.nome}: ${c.tipo}`).join(', ')} }`);
  for (const e of def.enumerazioni || [])
    righe.push(`enumerazione ${e.nome} { ${e.varianti.map((v) =>
      v.nome + (v.tipi.length ? `(${v.tipi.join(', ')})` : '')).join(', ')} }`);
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
        else if (istr.op === 'struttura') dettaglio = ' ' + istr.nomeTipo;
        else if (istr.op === 'enumerazione') dettaglio = ` ${istr.nomeTipo}.${istr.variante}`;
        else if (istr.op === 'campo' || istr.op === 'imposta_campo') dettaglio = ' .' + istr.campo;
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

module.exports = { generaIR, abbassaProgramma, verificaIR, stampaIR, testoSicuroIR };

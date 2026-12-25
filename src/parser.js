'use strict';
// Parser Dante: AST con span sorgente su ogni nodo (campi riga/colonna/span).
// Grammatica completa e precedenze: vedi SPECIFICA.md.
const { ErroreDante } = require('./errori.js');
const { tokenizza } = require('./lexer.js');

// Guardia di profondità del frontend (audit A4): parser, controllo tipi,
// interprete, IR e formatter ricorrono sull'annidamento; oltre questo
// limite (molto sopra qualunque programma scritto a mano) si dà un errore
// Dante in italiano con posizione, mai un RangeError con stack JS grezzo.
const PROFONDITA_MASSIMA = 300;
const MESSAGGIO_PROFONDITA =
  `programma troppo annidato: superata la profondità massima di ${PROFONDITA_MASSIMA} livelli ` +
  '(parentesi, blocchi, liste o espressioni troppo annidate): ' +
  'spezzalo con variabili intermedie o funzioni più piccole';

class Parser {
  constructor(token) { this.token = token; this.pos = 0; this.profondita = 0; }
  guarda() { return this.token[this.pos]; }
  avanza() { return this.token[this.pos++]; }
  accetta(tipo) { if (this.guarda().tipo === tipo) { this.pos++; return true; } return false; }
  // descrizione umana di un token (A11): mai nomi interni come
  // FINE_RIGA/FINE/NOME nei messaggi
  descrivi(t) {
    if (t.tipo === 'FINE_RIGA') return 'la fine della riga';
    if (t.tipo === 'FINE') return 'la fine del file';
    return `"${t.valore !== undefined ? t.valore : t.tipo}"`;
  }
  descriviAtteso(tipo) {
    const nomi = { NOME: 'un nome', TESTO: 'un testo tra virgolette', NUMERO: 'un numero' };
    if (nomi[tipo]) return nomi[tipo];
    return `"${/^[A-Z_]+$/.test(tipo) ? tipo.toLowerCase() : tipo}"`;
  }
  aspetta(tipo, messaggio) {
    const t = this.guarda();
    if (t.tipo !== tipo)
      throw new ErroreDante(messaggio || `mi aspettavo ${this.descriviAtteso(tipo)} ma ho trovato ${this.descrivi(t)}`, t.span);
    return this.avanza();
  }
  // generics utente rimandati (A14): il messaggio lo dice, con rinvio
  // alla decisione in SPECIFICA, invece di un errore generico
  rifiutaGenerici(nome) {
    if (this.guarda().tipo === '[')
      throw new ErroreDante(
        `i tipi generici definiti dall'utente (come ${nome}[T]) sono rimandati a una versione futura di Dante: usa i tipi parametrici incorporati lista[T], dizionario[K, V], esito[T], forse T, oppure dichiara una struttura/enumerazione concreta`,
        this.guarda().span);
  }
  nodo(campi, tok) {
    return { ...campi, riga: tok.riga, colonna: tok.colonna, span: tok.span };
  }
  saltaSeparatori() {
    while (['FINE_RIGA', ';'].includes(this.guarda().tipo)) this.pos++;
  }
  // ogni ciclo di ricorsione del parser passa da istruzione/espressione/
  // unaria/tipo: contandoli si ferma l'annidamento prima dello stack JS
  conProfondita(leggi) {
    if (++this.profondita > PROFONDITA_MASSIMA)
      throw new ErroreDante(MESSAGGIO_PROFONDITA, this.guarda().span);
    try { return leggi(); } finally { this.profondita--; }
  }
  istruzione() { return this.conProfondita(() => this.istruzioneInterna()); }
  espressione() { return this.conProfondita(() => this.oLogico()); }
  unaria() { return this.conProfondita(() => this.unariaInterna()); }
  tipo() { return this.conProfondita(() => this.tipoInterno()); }
  programma() {
    const istruzioni = [];
    this.saltaSeparatori();
    while (this.guarda().tipo !== 'FINE') {
      istruzioni.push(this.istruzione());
      this.saltaSeparatori();
    }
    controllaProfonditaAST(istruzioni);
    return istruzioni;
  }
  blocco() {
    if (this.guarda().tipo === ':')
      throw new ErroreDante('in Dante i blocchi usano le graffe, come Rust e Go: scrivi { ... } invece dei due punti con indentazione', this.guarda().span);
    this.aspetta('{', 'manca la graffa aperta { per iniziare il blocco');
    const istruzioni = [];
    this.saltaSeparatori();
    while (this.guarda().tipo !== '}' && this.guarda().tipo !== 'FINE') {
      istruzioni.push(this.istruzione());
      this.saltaSeparatori();
    }
    const chiusa = this.aspetta('}', 'manca la graffa chiusa } per chiudere il blocco');
    istruzioni.fineRiga = chiusa.riga; // per il formatter (commenti finali)
    return istruzioni;
  }
  istruzioneInterna() {
    const t = this.guarda();
    switch (t.tipo) {
      case 'PERICOLOSO': {
        this.avanza();
        return this.nodo({ tipo: 'pericoloso', corpo: this.blocco() }, t);
      }
      case 'SCRIVI': {
        this.avanza();
        const argomenti = [this.espressione()];
        while (this.accetta(',')) argomenti.push(this.espressione());
        this.fineRiga();
        return this.nodo({ tipo: 'scrivi', argomenti }, t);
      }
      case 'SE': {
        this.avanza();
        const rami = [{ condizione: this.espressione(), corpo: this.blocco() }];
        let altrimenti = null;
        while (true) {
          const salvata = this.pos;
          this.saltaSeparatori();
          if (this.guarda().tipo !== 'ALTRIMENTI') { this.pos = salvata; break; }
          this.avanza();
          if (this.accetta('SE')) rami.push({ condizione: this.espressione(), corpo: this.blocco() });
          else { altrimenti = this.blocco(); break; }
        }
        return this.nodo({ tipo: 'se', rami, altrimenti }, t);
      }
      case 'MENTRE': {
        this.avanza();
        const condizione = this.espressione();
        return this.nodo({ tipo: 'mentre', condizione, corpo: this.blocco() }, t);
      }
      case 'RIPETI': {
        this.avanza();
        const volte = this.espressione();
        this.aspetta('VOLTE', 'dopo il numero scrivi "volte", esempio: ripeti 3 volte { ... }');
        return this.nodo({ tipo: 'ripeti', volte, corpo: this.blocco() }, t);
      }
      case 'PER': {
        this.avanza();
        const varTok = this.aspetta('NOME', 'dopo "per" serve il nome della variabile');
        this.aspetta('IN', 'manca "in", esempio: per frutto in frutta { ... }');
        const lista = this.espressione();
        return this.nodo({ tipo: 'per', variabile: varTok.valore, lista, corpo: this.blocco() }, t);
      }
      case 'FUNZIONE': {
        this.avanza();
        const nome = this.aspetta('NOME', 'dopo "funzione" serve il nome').valore;
    this.rifiutaGenerici(nome);
        this.aspetta('(', 'manca la parentesi aperta dopo il nome della funzione');
        const parametri = [];
        const leggiParametro = () => {
          const pTok = this.aspetta('NOME', 'parametro non valido');
          let tipoP = null;
          if (this.accetta(':')) tipoP = this.tipo();
          parametri.push({ nome: pTok.valore, tipo: tipoP, riga: pTok.riga, colonna: pTok.colonna, span: pTok.span });
        };
        if (this.guarda().tipo !== ')') {
          leggiParametro();
          while (this.accetta(',')) {
            if (this.guarda().tipo === ')') break; // virgola finale (A14)
            leggiParametro();
          }
        }
        this.aspetta(')', 'manca la parentesi chiusa');
        let tipoRestituito = null;
        if (this.accetta('->')) tipoRestituito = this.tipo();
        return this.nodo({ tipo: 'funzione', nome, parametri, tipoRestituito, corpo: this.blocco() }, t);
      }
      case 'RESTITUISCI': {
        this.avanza();
        const valore = ['FINE_RIGA', ';', '}'].includes(this.guarda().tipo) ? null : this.espressione();
        this.fineRiga();
        return this.nodo({ tipo: 'restituisci', valore }, t);
      }
      case 'SALTA': this.avanza(); this.fineRiga(); return this.nodo({ tipo: 'salta' }, t);
      case 'FERMATI': this.avanza(); this.fineRiga(); return this.nodo({ tipo: 'fermati' }, t);
      case 'IMPORTA': {
        this.avanza();
        const percorso = this.aspetta('TESTO', 'dopo "importa" serve il percorso del file tra virgolette, esempio: importa "utilita.dante"');
        // "come" è contestuale: importa "x.dante" come nome tiene i nomi
        // pubblici fuori dallo spazio piatto (accesso nome.funzione()).
        // Altrove "come" resta un nome lecito.
        let alias = null;
        if (this.guarda().tipo === 'NOME' && this.guarda().valore === 'come') {
          this.avanza();
          alias = this.aspetta('NOME',
            'dopo "come" serve il nome del modulo, esempio: importa "utilita.dante" come utilita').valore;
        } else if (this.guarda().tipo === 'NOME') {
          throw new ErroreDante(
            `dopo il percorso di "importa" puoi scrivere solo "come nome" per l'accesso qualificato, esempio: importa "${percorso.valore}" come modulo`,
            this.guarda().span);
        }
        this.fineRiga();
        return this.nodo({ tipo: 'importa', percorso: percorso.valore, alias }, t);
      }
      case 'PUBBLICA': {
        this.avanza();
        const decl = this.istruzione();
        if (!['funzione', 'struttura', 'enumerazione', 'importa'].includes(decl.tipo) &&
            !(decl.tipo === 'assegna' && decl.nome && decl.operatore === '='))
          throw new ErroreDante('"pubblica" si mette solo davanti a funzione, struttura, enumerazione, importa (ri-esportazione) o alla creazione di una variabile globale', t.span);
        decl.pubblica = true;
        return decl;
      }
      case 'STRUTTURA': {
        this.avanza();
        const nome = this.aspetta('NOME', 'dopo "struttura" serve il nome, esempio: struttura Persona { ... }').valore;
        this.rifiutaGenerici(nome);
        this.aspetta('{', 'manca la graffa aperta { per i campi della struttura');
        const campi = [];
        this.saltaSeparatori();
        while (this.guarda().tipo !== '}' && this.guarda().tipo !== 'FINE') {
          const cTok = this.aspetta('NOME', 'campo della struttura non valido: scrivi nome: tipo');
          this.aspetta(':', 'dopo il nome del campo serve : e il tipo, esempio: eta: numero');
          campi.push({ nome: cTok.valore, tipo: this.tipo(), riga: cTok.riga, colonna: cTok.colonna, span: cTok.span });
          if (this.guarda().tipo === ',') this.avanza();
          this.saltaSeparatori();
        }
        const chiusaS = this.aspetta('}', 'manca la graffa chiusa } della struttura');
        const nodoS = this.nodo({ tipo: 'struttura', nome, campi }, t);
        nodoS.fineRiga = chiusaS.riga;
        return nodoS;
      }
      case 'ENUMERAZIONE': {
        this.avanza();
        const nome = this.aspetta('NOME', 'dopo "enumerazione" serve il nome, esempio: enumerazione Colore { ... }').valore;
        this.rifiutaGenerici(nome);
        this.aspetta('{', 'manca la graffa aperta { per le varianti');
        const varianti = [];
        this.saltaSeparatori();
        while (this.guarda().tipo !== '}' && this.guarda().tipo !== 'FINE') {
          const vTok = this.aspetta('NOME', 'variante non valida: scrivi il nome della variante');
          const tipi = [];
          if (this.accetta('(')) {
            if (this.guarda().tipo !== ')') {
              tipi.push(this.tipo());
              while (this.accetta(',')) tipi.push(this.tipo());
            }
            this.aspetta(')', 'manca la parentesi chiusa nei valori della variante');
          }
          varianti.push({ nome: vTok.valore, tipi, riga: vTok.riga, colonna: vTok.colonna, span: vTok.span });
          if (this.guarda().tipo === ',') this.avanza();
          this.saltaSeparatori();
        }
        const chiusaE = this.aspetta('}', 'manca la graffa chiusa } della enumerazione');
        const nodoE = this.nodo({ tipo: 'enumerazione', nome, varianti }, t);
        nodoE.fineRiga = chiusaE.riga;
        return nodoE;
      }
      case 'SCEGLI': {
        this.avanza();
        const valore = this.espressione();
        this.aspetta('{', 'manca la graffa aperta { dopo il valore di "scegli"');
        const casi = [];
        this.saltaSeparatori();
        while (this.guarda().tipo !== '}' && this.guarda().tipo !== 'FINE') {
          if (this.accetta('ALTRIMENTI')) {
            casi.push({ modello: { tipo: 'altrimenti' }, corpo: this.blocco() });
          } else {
            this.aspetta('CASO', 'dentro "scegli" servono "caso ..." oppure "altrimenti"');
            const modello = this.modello();
            casi.push({ modello, corpo: this.blocco() });
          }
          this.saltaSeparatori();
        }
        const chiusaSc = this.aspetta('}', 'manca la graffa chiusa } di "scegli"');
        const nodoSc = this.nodo({ tipo: 'scegli', valore, casi }, t);
        nodoSc.fineRiga = chiusaSc.riga;
        return nodoSc;
      }
      case 'NOME': {
        // "costante" è una parola contestuale, non riservata: è una
        // dichiarazione solo nella forma costante nome = valore oppure
        // costante nome: tipo = valore. Una variabile o una funzione
        // chiamata "costante" resta lecita (costante = 5, costante()).
        if (t.valore === 'costante' &&
            this.token[this.pos + 1] && this.token[this.pos + 1].tipo === 'NOME' &&
            this.token[this.pos + 2] && ['=', ':'].includes(this.token[this.pos + 2].tipo)) {
          this.avanza(); // costante
          const nome = this.avanza().valore;
          let tipoDichiarato = null;
          if (this.accetta(':')) {
            tipoDichiarato = this.tipo();
            if (this.guarda().tipo !== '=')
              throw new ErroreDante('dopo il tipo serve = e un valore, esempio: costante limite: numero = 100', t.span);
          }
          this.aspetta('=', 'dopo il nome della costante serve = e un valore, esempio: costante limite = 100');
          const valore = this.espressione();
          this.fineRiga();
          return this.nodo({
            tipo: 'assegna', nome, destinazione: null, operatore: '=',
            valore, tipoDichiarato, costante: true,
          }, t);
        }
        // dichiarazione con tipo: nome: tipo = valore
        if (this.token[this.pos + 1] && this.token[this.pos + 1].tipo === ':') {
          const nome = this.avanza().valore;
          this.avanza(); // :
          const tipoDichiarato = this.tipo();
          if (this.guarda().tipo !== '=')
            throw new ErroreDante('dopo il tipo serve = e un valore', t.span);
          this.avanza();
          const valore = this.espressione();
          this.fineRiga();
          return this.nodo({ tipo: 'assegna', nome, destinazione: null, operatore: '=', valore, tipoDichiarato }, t);
        }
        return this.espressioneOAssegna(t);
      }
      default:
        return this.espressioneOAssegna(t);
    }
  }
  // espressione come istruzione, oppure assegnazione a variabile, campo
  // di struttura (p.eta = 21) o elemento (lista[0] = 9, diz["a"] = 1)
  espressioneOAssegna(t) {
    const expr = this.espressione();
    if (['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='].includes(this.guarda().tipo)) {
      const operatore = this.avanza().tipo;
      let radice = expr;
      while (radice.tipo === 'campo' || radice.tipo === 'indice')
        radice = radice.tipo === 'campo' ? radice.oggetto : radice.lista;
      const deref = expr.tipo === 'unaria' && expr.op === '*';
      if (!deref && (!['nome', 'campo', 'indice'].includes(expr.tipo) || radice.tipo !== 'nome'))
        throw new ErroreDante('puoi assegnare solo a una variabile, a un campo (p.eta = ...), a un elemento (lista[0] = ...) o, in un blocco pericoloso, a *puntatore', t.span);
      const valore = this.espressione();
      this.fineRiga();
      return this.nodo({
        tipo: 'assegna', nome: expr.tipo === 'nome' ? expr.nome : null,
        destinazione: expr.tipo === 'nome' ? null : expr,
        operatore, valore, tipoDichiarato: null,
      }, t);
    }
    this.fineRiga();
    return this.nodo({ tipo: 'espressione', expr }, t);
  }
  // modello di un caso in scegli: letterale, niente, Nome.Variante[(nomi)],
  // successo(nome), errore(nome), oppure un nome che cattura il valore
  modello() {
    const t = this.guarda();
    if (t.tipo === 'NUMERO' || t.tipo === 'TESTO' || t.tipo === 'VERO' || t.tipo === 'FALSO' || t.tipo === 'NIENTE') {
      this.avanza();
      const valore = t.tipo === 'VERO' ? true : t.tipo === 'FALSO' ? false
        : t.tipo === 'NIENTE' ? null : t.valore;
      return this.nodo({ tipo: 'letterale', valore }, t);
    }
    if (t.tipo === '-') {
      this.avanza();
      const n = this.aspetta('NUMERO', 'dopo - in un caso serve un numero');
      return this.nodo({ tipo: 'letterale', valore: -n.valore }, t);
    }
    const nomeTok = this.aspetta('NOME',
      'modello non valido: usa un valore (caso 1), una variante (caso Colore.Rosso), successo(nome), errore(nome) o un nome');
    if (this.guarda().tipo === '.') {
      // Colore.Rosso oppure qualificato modulo.Colore.Rosso (anche
      // modulo.sottomodulo.Colore.Rosso con ri-esportazione come)
      const parti = [nomeTok.valore];
      while (this.accetta('.'))
        parti.push(this.aspetta('NOME', 'dopo il punto serve un nome, esempio: caso modulo.Colore.Rosso').valore);
      const variante = parti.pop();
      const nomeTipo = parti.join('.');
      const nomi = [];
      if (this.accetta('(')) {
        if (this.guarda().tipo !== ')') {
          nomi.push(this.aspetta('NOME', 'nei valori della variante servono nomi da catturare (o _)').valore);
          while (this.accetta(',')) nomi.push(this.aspetta('NOME', 'nei valori della variante servono nomi da catturare (o _)').valore);
        }
        this.aspetta(')', 'manca la parentesi chiusa nel modello');
      }
      return this.nodo({ tipo: 'variante', nomeTipo, variante, nomi }, nomeTok);
    }
    if ((nomeTok.valore === 'successo' || nomeTok.valore === 'errore') && this.guarda().tipo === '(') {
      this.avanza();
      const nome = this.aspetta('NOME', `scrivi caso ${nomeTok.valore}(nome) per catturare il valore`).valore;
      this.aspetta(')', 'manca la parentesi chiusa nel modello');
      return this.nodo({ tipo: nomeTok.valore, nome }, nomeTok);
    }
    return this.nodo({ tipo: 'cattura', nome: nomeTok.valore }, nomeTok);
  }
  tipoInterno() {
    if (this.accetta('FORSE')) {
      if (this.guarda().tipo === 'NIENTE')
        throw new ErroreDante('tipo non valido "forse niente": dopo "forse" serve un tipo vero, esempio forse numero', this.guarda().span);
      return `forse ${this.tipo()}`;
    }
    if (this.accetta('NIENTE')) return 'niente';
    const nomeGrezzo = this.aspetta('NOME',
      'serve un tipo: numero, testo, booleano, lista[...], dizionario[testo, numero], esito[numero], forse numero o il nome di una struttura/enumerazione').valore;
    const nome = nomeGrezzo === 'bool' ? 'booleano' : nomeGrezzo;
    if (nome === 'puntatore') {
      this.aspetta('[', 'scrivi puntatore[u8], puntatore[u32]...');
      const interno = this.tipo();
      this.aspetta(']', 'manca la parentesi quadra chiusa nel tipo puntatore');
      return `puntatore[${interno}]`;
    }
    if (nome === 'lista' || nome === 'esito') {
      this.aspetta('[', nome === 'lista' ? 'scrivi lista[numero], lista[testo]...' : 'scrivi esito[numero], esito[testo]...');
      const interno = this.tipo();
      this.aspetta(']', 'manca la parentesi quadra chiusa nel tipo');
      return `${nome}[${interno}]`;
    }
    if (nome === 'dizionario') {
      this.aspetta('[', 'scrivi dizionario[testo, numero]: prima il tipo della chiave, poi del valore');
      const chiave = this.tipo();
      this.aspetta(',', 'nel tipo dizionario serve la virgola: dizionario[testo, numero]');
      const valore = this.tipo();
      this.aspetta(']', 'manca la parentesi quadra chiusa nel tipo dizionario');
      return `dizionario[${chiave}, ${valore}]`;
    }
    this.rifiutaGenerici(nome);
    // nome qualificato di un modulo importato come alias:
    // alias.Persona (anche alias.sottomodulo.Persona)
    if (this.guarda().tipo === '.') {
      const parti = [nome];
      while (this.accetta('.'))
        parti.push(this.aspetta('NOME', 'dopo il punto serve il nome del tipo, esempio: alias.Persona').valore);
      return parti.join('.');
    }
    return nome;
  }
  fineRiga() {
    const tipo = this.guarda().tipo;
    if (tipo === 'FINE_RIGA' || tipo === ';') { this.pos++; return; }
    if (tipo === 'FINE' || tipo === '}' || tipo === 'ALTRIMENTI') return;
    throw new ErroreDante(`non capisco ${this.descrivi(this.guarda())} a fine riga: vai a capo, usa ; oppure chiudi il blocco con }`, this.guarda().span);
  }
  // Precedenze (dalla più debole): o < e < confronti < + - < * / % < unari < indice/chiamata
  oLogico() {
    let sx = this.eLogico();
    while (this.guarda().tipo === 'O') { const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: 'o', sx, dx: this.eLogico() }, op); }
    return sx;
  }
  eLogico() {
    let sx = this.confronto();
    while (this.guarda().tipo === 'E') { const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: 'e', sx, dx: this.confronto() }, op); }
    return sx;
  }
  confronto() {
    let sx = this.bitwise();
    while (['==', '!=', '>', '<', '>=', '<='].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: op.tipo, sx, dx: this.addizione() }, op);
    }
    return sx;
  }
  bitwise() {
    let sx = this.shift();
    while (['&', '|', '^'].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: op.tipo, sx, dx: this.shift() }, op);
    }
    return sx;
  }
  shift() {
    let sx = this.addizione();
    while (['<<', '>>'].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: op.tipo, sx, dx: this.addizione() }, op);
    }
    return sx;
  }
  addizione() {
    let sx = this.moltiplicazione();
    while (['+', '-'].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: op.tipo, sx, dx: this.moltiplicazione() }, op);
    }
    return sx;
  }
  moltiplicazione() {
    let sx = this.unaria();
    while (['*', '/', '%'].includes(this.guarda().tipo)) {
      const op = this.avanza(); sx = this.nodo({ tipo: 'binaria', op: op.tipo, sx, dx: this.unaria() }, op);
    }
    return sx;
  }
  unariaInterna() {
    const t = this.guarda();
    if (t.tipo === '-') { this.avanza(); return this.nodo({ tipo: 'unaria', op: '-', expr: this.unaria() }, t); }
    if (t.tipo === '*') { this.avanza(); return this.nodo({ tipo: 'unaria', op: '*', expr: this.unaria() }, t); }
    if (t.tipo === '~') { this.avanza(); return this.nodo({ tipo: 'unaria', op: '~', expr: this.unaria() }, t); }
    if (t.tipo === 'NON') { this.avanza(); return this.nodo({ tipo: 'unaria', op: 'non', expr: this.unaria() }, t); }
    if (t.tipo === 'PROVA') {
      this.avanza();
      return this.nodo({ tipo: 'prova', expr: this.unaria() }, t);
    }
    return this.postfissa();
  }
  postfissa() {
    let expr = this.primaria();
    while (true) {
      if (this.guarda().tipo === '[') {
        const tok = this.avanza();
        this.saltaSeparatori();
        const indice = this.espressione();
        this.saltaSeparatori();
        this.aspetta(']', 'manca la parentesi quadra chiusa (])');
        expr = this.nodo({ tipo: 'indice', lista: expr, indice }, tok);
      } else if (this.guarda().tipo === '.') {
        const tok = this.avanza();
        const campo = this.aspetta('NOME', 'dopo il punto serve il nome del campo, esempio: persona.eta');
        expr = this.nodo({ tipo: 'campo', oggetto: expr, campo: campo.valore }, tok);
      } else if (this.guarda().tipo === '(' && (expr.tipo === 'nome' || expr.tipo === 'campo')) {
        const tok = this.avanza();
        const argomenti = [];
        const argomentiNominati = [];
        const leggiArgomento = () => {
          this.saltaSeparatori();
          // argomento nominato per costruire una struttura: Persona(eta: 20)
          if (this.guarda().tipo === 'NOME' && this.token[this.pos + 1] && this.token[this.pos + 1].tipo === ':') {
            const nTok = this.avanza(); this.avanza();
            argomentiNominati.push({ nome: nTok.valore, valore: this.espressione(), span: nTok.span });
          } else argomenti.push(this.espressione());
        };
        this.saltaSeparatori();
        if (this.guarda().tipo !== ')') {
          leggiArgomento();
          while (this.accetta(',')) {
            this.saltaSeparatori();
            if (this.guarda().tipo === ')') break; // virgola finale (A14)
            leggiArgomento();
          }
        }
        this.saltaSeparatori();
        this.aspetta(')', 'manca la parentesi chiusa');
        const campi = expr.tipo === 'nome'
          ? { tipo: 'chiamata', nome: expr.nome, oggetto: null, variante: null, argomenti, argomentiNominati }
          : { tipo: 'chiamata', nome: null, oggetto: expr.oggetto, variante: expr.campo, argomenti, argomentiNominati };
        expr = this.nodo(campi, expr.span ? { riga: expr.riga, colonna: expr.colonna, span: expr.span } : tok);
      } else break;
    }
    return expr;
  }
  primaria() {
    const t = this.avanza();
    switch (t.tipo) {
      case 'NUMERO': case 'TESTO': return this.nodo({ tipo: 'letterale', valore: t.valore }, t);
      case 'CARATTERE': return this.nodo({ tipo: 'letterale', valore: t.valore, carattere: true }, t);
      case 'VERO': return this.nodo({ tipo: 'letterale', valore: true }, t);
      case 'FALSO': return this.nodo({ tipo: 'letterale', valore: false }, t);
      case 'NIENTE': return this.nodo({ tipo: 'letterale', valore: null }, t);
      case 'NOME': {
        // dimensione_di(T)/allineamento_di(T): l'argomento è un tipo,
        // anche puntatore[T] (F4: non è una conversione a puntatore)
        if ((t.valore === 'dimensione_di' || t.valore === 'allineamento_di') &&
            this.guarda().tipo === '(') {
          this.avanza();
          const tipoArg = this.tipo();
          this.aspetta(')', 'manca la parentesi chiusa');
          return this.nodo({ tipo: 'chiamata', nome: t.valore, oggetto: null,
            variante: null,
            argomenti: [this.nodo({ tipo: 'nome', nome: tipoArg }, t)],
            argomentiNominati: [] }, t);
        }
        // puntatore[T](indirizzo): conversione esplicita systems
        if (t.valore === 'puntatore' && this.guarda().tipo === '[') {
          this.avanza();
          const interno = this.tipo();
          this.aspetta(']', 'manca la parentesi quadra chiusa in puntatore[...]');
          this.aspetta('(', 'dopo puntatore[T] serve (indirizzo)');
          const arg = this.espressione();
          this.aspetta(')', 'manca la parentesi chiusa');
          return this.nodo({ tipo: 'conversione_puntatore', tipoPuntatore: `puntatore[${interno}]`, expr: arg }, t);
        }
        return this.nodo({ tipo: 'nome', nome: t.valore }, t);
      }
      case 'CHIEDI': {
        const domanda = this.guarda().tipo === 'TESTO' ? this.avanza().valore : '';
        return this.nodo({ tipo: 'chiedi', domanda }, t);
      }
      case '(': {
        this.saltaSeparatori();
        const expr = this.espressione();
        this.saltaSeparatori();
        this.aspetta(')', 'manca la parentesi chiusa');
        return expr;
      }
      case '[': {
        const elementi = [];
        this.saltaSeparatori();
        if (this.guarda().tipo !== ']') {
          elementi.push(this.espressione());
          while (this.accetta(',')) {
            this.saltaSeparatori();
            if (this.guarda().tipo === ']') break; // virgola finale (A14)
            elementi.push(this.espressione());
          }
        }
        this.saltaSeparatori();
        this.aspetta(']', 'manca la parentesi quadra chiusa (])');
        return this.nodo({ tipo: 'lista', elementi }, t);
      }
      case '{': {
        // dizionario letterale: {"pane": 2, "latte": 1} ({} = vuoto)
        const coppie = [];
        this.saltaSeparatori();
        if (this.guarda().tipo !== '}') {
          const leggiCoppia = () => {
            const chiave = this.espressione();
            this.aspetta(':', 'in un dizionario ogni chiave vuole : e un valore, esempio: {"pane": 2}');
            coppie.push({ chiave, valore: this.espressione() });
          };
          leggiCoppia();
          while (this.accetta(',')) {
            this.saltaSeparatori();
            if (this.guarda().tipo === '}') break; // virgola finale (A14)
            leggiCoppia();
          }
        }
        this.saltaSeparatori();
        this.aspetta('}', 'manca la graffa chiusa } del dizionario');
        return this.nodo({ tipo: 'dizionario', coppie }, t);
      }
      default:
        throw new ErroreDante(`non mi aspettavo ${this.descrivi(t)} qui`, t.span);
    }
  }
}

// Le catene piatte (1+1+1+..., a[0][0]..., a.b.c...) il parser le legge in
// modo iterativo, ma l'AST resta profondo quanto la catena e le fasi dopo
// ci ricorrono sopra: si misura la profondità dell'AST con una pila
// esplicita (niente ricorsione qui) e si rifiuta oltre il limite (A4).
// Contano i nodi (oggetti con "tipo"); array e oggetti di servizio
// (rami, coppie, argomenti nominati) sono trasparenti.
function controllaProfonditaAST(istruzioni) {
  const pila = istruzioni.map((istr) => [istr, 1]);
  while (pila.length) {
    const [nodo, profondita] = pila.pop();
    if (profondita > PROFONDITA_MASSIMA)
      throw new ErroreDante(MESSAGGIO_PROFONDITA, nodo.span);
    for (const valore of Object.values(nodo)) {
      if (Array.isArray(valore)) {
        for (const elemento of valore)
          if (elemento && typeof elemento === 'object')
            pila.push([elemento, typeof elemento.tipo === 'string' ? profondita + 1 : profondita]);
      } else if (valore && typeof valore === 'object' && valore !== nodo.span) {
        pila.push([valore, typeof valore.tipo === 'string' ? profondita + 1 : profondita]);
      }
    }
  }
}

function analizzaSintassi(sorgente, nomeFile, opzioni = {}) {
  try {
    return new Parser(tokenizza(sorgente, nomeFile, opzioni)).programma();
  } catch (e) {
    // codice diagnostica stabile per classe (A11)
    if (e instanceof ErroreDante && e.codice === 'dante.errore') e.codice = 'dante.sintassi';
    throw e;
  }
}

module.exports = { Parser, analizzaSintassi };

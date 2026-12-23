'use strict';
// Backend C (0.4): traduce la IR verificata in C11 + runtime Dante minimo.
// Copre tutto il linguaggio di questa versione, liste incluse.
// ABI: vedi docs/ABI.md. In breve ogni valore Dante è una struct DanteValore
// passata per valore; testo e lista sono puntatori (testo immutabile, lista
// condivisa tra alias), forse contiene un puntatore al valore presente.
const { generaIR, verificaIR } = require('./ir.js');

const RUNTIME_C = String.raw`
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <time.h>
#include <ctype.h>
#if defined(__GNUC__) || defined(__clang__)
#define DANTE_RUNTIME static __attribute__((unused))
#define DANTE_MAI_USATA __attribute__((unused))
#else
#define DANTE_RUNTIME static
#define DANTE_MAI_USATA
#endif

typedef struct DanteValore DanteValore;
typedef struct {
    DanteValore* elementi;
    size_t lunghezza;
    size_t capacita;
} DanteLista;
struct DanteValore {
    int tipo;
    int presente;
    union {
        double numero;
        char* testo;
        int booleano;
        DanteLista* lista;
        DanteValore* dentro;
    } v;
};
enum { DANTE_NIENTE = 0, DANTE_NUMERO, DANTE_TESTO, DANTE_BOOLEANO, DANTE_LISTA, DANTE_FORSE };

DANTE_RUNTIME int dante_profondita = 0;

DANTE_RUNTIME void* dante_alloc(size_t n) {
    void* p = malloc(n ? n : 1);
    if (!p) { fprintf(stderr, "Errore: memoria esaurita\n"); exit(1); }
    return p;
}
DANTE_RUNTIME void dante_errore(int riga, int colonna, const char* messaggio) {
    fprintf(stderr, "Errore: Riga %d, colonna %d: %s\n", riga, colonna, messaggio);
    exit(1);
}
DANTE_RUNTIME DanteValore dante_niente(void) { DanteValore r; r.tipo = DANTE_NIENTE; r.presente = 0; r.v.numero = 0; return r; }
DANTE_RUNTIME DanteValore dante_numero(double n) { DanteValore r; r.tipo = DANTE_NUMERO; r.presente = 1; r.v.numero = n; return r; }
DANTE_RUNTIME DanteValore dante_testo(char* s) { DanteValore r; r.tipo = DANTE_TESTO; r.presente = 1; r.v.testo = s; return r; }
DANTE_RUNTIME DanteValore dante_booleano(int b) { DanteValore r; r.tipo = DANTE_BOOLEANO; r.presente = 1; r.v.booleano = b ? 1 : 0; return r; }
DANTE_RUNTIME DanteValore dante_forse(DanteValore dentro) {
    DanteValore r; r.tipo = DANTE_FORSE; r.presente = 1;
    r.v.dentro = (DanteValore*)dante_alloc(sizeof(DanteValore)); *r.v.dentro = dentro; return r;
}
DANTE_RUNTIME DanteValore dante_forse_assente(void) { DanteValore r; r.tipo = DANTE_FORSE; r.presente = 0; r.v.dentro = NULL; return r; }
DANTE_RUNTIME DanteValore dante_forse_valore(DanteValore x, int riga, int colonna) {
    if (!x.presente) dante_errore(riga, colonna, "questo valore è niente: controllalo prima con \"se x != niente { ... }\"");
    return *x.v.dentro;
}
DANTE_RUNTIME DanteValore dante_lista_vuota(void) {
    DanteLista* l = (DanteLista*)dante_alloc(sizeof(DanteLista));
    l->elementi = NULL; l->lunghezza = 0; l->capacita = 0;
    DanteValore r; r.tipo = DANTE_LISTA; r.presente = 1; r.v.lista = l; return r;
}
DANTE_RUNTIME DanteValore dante_aggiungi(DanteValore lista, DanteValore elemento) {
    DanteLista* l = lista.v.lista;
    if (l->lunghezza == l->capacita) {
        l->capacita = l->capacita ? l->capacita * 2 : 8;
        l->elementi = (DanteValore*)realloc(l->elementi, l->capacita * sizeof(DanteValore));
        if (!l->elementi) { fprintf(stderr, "Errore: memoria esaurita\n"); exit(1); }
    }
    l->elementi[l->lunghezza++] = elemento;
    return lista;
}
/* formato numero identico all'interprete (stile JS: cifra più corta che
   riletta dà lo stesso double; notazione decimale tra 1e-6 e 1e21) */
DANTE_RUNTIME char* dante_formatta_numero(double n) {
    char* r = (char*)dante_alloc(64);
    if (isnan(n)) { strcpy(r, "NaN"); return r; }
    if (isinf(n)) { strcpy(r, n > 0 ? "Infinity" : "-Infinity"); return r; }
    if (n == 0) { strcpy(r, "0"); return r; }
    char buf[64]; int prec = 17;
    for (int p = 1; p <= 17; p++) {
        snprintf(buf, sizeof(buf), "%.*e", p - 1, n);
        if (strtod(buf, NULL) == n) { prec = p; break; }
    }
    snprintf(buf, sizeof(buf), "%.*e", prec - 1, n);
    int negativo = buf[0] == '-';
    const char* s = buf + (negativo ? 1 : 0);
    char cifre[24]; int k = 0;
    for (const char* p = s; *p && *p != 'e'; p++) if (*p != '.') cifre[k++] = *p;
    while (k > 1 && cifre[k - 1] == '0') k--;
    cifre[k] = '\0';
    int esponente = atoi(strchr(s, 'e') + 1);
    int punto = esponente + 1; /* valore = cifre * 10^(punto-k) */
    char* o = r;
    if (negativo) *o++ = '-';
    if (k <= punto && punto <= 21) {
        memcpy(o, cifre, k); o += k;
        for (int i = 0; i < punto - k; i++) *o++ = '0';
    } else if (0 < punto && punto <= 21) {
        memcpy(o, cifre, punto); o += punto; *o++ = '.';
        memcpy(o, cifre + punto, k - punto); o += k - punto;
    } else if (-6 < punto && punto <= 0) {
        *o++ = '0'; *o++ = '.';
        for (int i = 0; i < -punto; i++) *o++ = '0';
        memcpy(o, cifre, k); o += k;
    } else {
        *o++ = cifre[0];
        if (k > 1) { *o++ = '.'; memcpy(o, cifre + 1, k - 1); o += k - 1; }
        o += sprintf(o, "e%c%d", punto - 1 >= 0 ? '+' : '-', punto - 1 >= 0 ? punto - 1 : 1 - punto);
    }
    *o = '\0';
    return r;
}
DANTE_RUNTIME void dante_stampa_valore(DanteValore x) {
    switch (x.tipo) {
        case DANTE_NUMERO: { char* s = dante_formatta_numero(x.v.numero); fputs(s, stdout); break; }
        case DANTE_TESTO: fputs(x.v.testo, stdout); break;
        case DANTE_BOOLEANO: fputs(x.v.booleano ? "vero" : "falso", stdout); break;
        case DANTE_LISTA:
            putchar('[');
            for (size_t i = 0; i < x.v.lista->lunghezza; i++) {
                if (i) fputs(", ", stdout);
                dante_stampa_valore(x.v.lista->elementi[i]);
            }
            putchar(']');
            break;
        case DANTE_FORSE:
            if (x.presente) dante_stampa_valore(*x.v.dentro); else fputs("niente", stdout);
            break;
        default: fputs("niente", stdout); break;
    }
}
DANTE_RUNTIME char* dante_copia_testo(const char* s) {
    char* r = (char*)dante_alloc(strlen(s) + 1); strcpy(r, s); return r;
}
DANTE_RUNTIME DanteValore dante_concatena(DanteValore a, DanteValore b) {
    const char* sa = a.tipo == DANTE_TESTO ? a.v.testo : dante_formatta_numero(a.v.numero);
    const char* sb = b.tipo == DANTE_TESTO ? b.v.testo : dante_formatta_numero(b.v.numero);
    char* r = (char*)dante_alloc(strlen(sa) + strlen(sb) + 1);
    strcpy(r, sa); strcat(r, sb);
    return dante_testo(r);
}
DANTE_RUNTIME unsigned long dante_prossimo_carattere(const char** p) {
    const unsigned char* s = (const unsigned char*)*p;
    if (!*s) return 0;
    if (*s < 0x80) { *p += 1; return *s; }
    int extra = (*s & 0xE0) == 0xC0 ? 1 : (*s & 0xF0) == 0xE0 ? 2 : (*s & 0xF8) == 0xF0 ? 3 : 0;
    unsigned long cp = extra ? (*s & (0x7F >> (extra + 1))) : *s;
    for (int i = 1; i <= extra; i++) {
        if ((s[i] & 0xC0) != 0x80) { *p += 1; return *s; }
        cp = (cp << 6) | (s[i] & 0x3F);
    }
    *p += extra + 1;
    return cp;
}
DANTE_RUNTIME double dante_lunghezza(DanteValore x) {
    if (x.tipo == DANTE_LISTA) return (double)x.v.lista->lunghezza;
    double n = 0; const char* p = x.v.testo;
    while (*p) { dante_prossimo_carattere(&p); n++; }
    return n;
}
DANTE_RUNTIME int dante_confronta_testi(const char* a, const char* b) {
    while (*a && *b) {
        unsigned long ca = dante_prossimo_carattere(&a);
        unsigned long cb = dante_prossimo_carattere(&b);
        if (ca != cb) return ca < cb ? -1 : 1;
    }
    if (*a) return 1;
    if (*b) return -1;
    return 0;
}
DANTE_RUNTIME int dante_uguali(DanteValore a, DanteValore b) {
    if (a.tipo == DANTE_FORSE || b.tipo == DANTE_FORSE) {
        if (a.tipo == DANTE_FORSE && b.tipo == DANTE_FORSE)
            return a.presente == b.presente && (!a.presente || dante_uguali(*a.v.dentro, *b.v.dentro));
        DanteValore f = a.tipo == DANTE_FORSE ? a : b;
        DanteValore altro = a.tipo == DANTE_FORSE ? b : a;
        if (altro.tipo == DANTE_NIENTE) return !f.presente;
        return f.presente && dante_uguali(*f.v.dentro, altro);
    }
    if (a.tipo != b.tipo) return 0;
    switch (a.tipo) {
        case DANTE_NUMERO: return a.v.numero == b.v.numero;
        case DANTE_TESTO: return strcmp(a.v.testo, b.v.testo) == 0;
        case DANTE_BOOLEANO: return a.v.booleano == b.v.booleano;
        case DANTE_LISTA: return a.v.lista == b.v.lista;
        default: return 1;
    }
}
DANTE_RUNTIME DanteValore dante_indice(DanteValore x, DanteValore indice, int riga, int colonna) {
    double i = indice.v.numero;
    double lunghezza = dante_lunghezza(x);
    if (!(i == floor(i)) || i < 0 || i >= lunghezza) {
        char* si = dante_formatta_numero(i);
        fprintf(stderr, "Errore: Riga %d, colonna %d: indice %s fuori dalla lista (ha %d elementi, da 0 a %d)\n",
                riga, colonna, si, (int)lunghezza, (int)lunghezza - 1);
        exit(1);
    }
    if (x.tipo == DANTE_LISTA) return x.v.lista->elementi[(size_t)i];
    const char* p = x.v.testo;
    for (long n = 0; n < (long)i; n++) dante_prossimo_carattere(&p);
    const char* fine = p;
    dante_prossimo_carattere(&fine);
    char* r = (char*)dante_alloc((size_t)(fine - p) + 1);
    memcpy(r, p, (size_t)(fine - p)); r[fine - p] = '\0';
    return dante_testo(r);
}
DANTE_RUNTIME DanteValore dante_dividi(DanteValore a, DanteValore b, int riga, int colonna) {
    if (b.v.numero == 0) dante_errore(riga, colonna, "divisione per zero: non si può dividere per 0");
    return dante_numero(a.v.numero / b.v.numero);
}
DANTE_RUNTIME DanteValore dante_modulo(DanteValore a, DanteValore b, int riga, int colonna) {
    if (b.v.numero == 0) dante_errore(riga, colonna, "resto per zero: non si può dividere per 0");
    return dante_numero(fmod(a.v.numero, b.v.numero));
}
DANTE_RUNTIME DanteValore dante_converti_numero(DanteValore x, int riga, int colonna) {
    if (x.tipo == DANTE_NUMERO) return x;
    const char* s = x.v.testo;
    while (isspace((unsigned char)*s)) s++;
    const char* p = s;
    if (*p == '+' || *p == '-') p++;
    int valido = *p && !(p[0] == '0' && (p[1] == 'x' || p[1] == 'X'));
    char* fine = NULL;
    double n = valido ? strtod(s, &fine) : 0;
    if (valido) { while (fine && isspace((unsigned char)*fine)) fine++; }
    if (!valido || !fine || *fine || fine == s) {
        fprintf(stderr, "Errore: Riga %d, colonna %d: \"%s\" non è un numero valido\n", riga, colonna, x.v.testo);
        exit(1);
    }
    return dante_numero(n);
}
DANTE_RUNTIME DanteValore dante_converti_testo(DanteValore x) {
    if (x.tipo == DANTE_TESTO) return x;
    if (x.tipo == DANTE_BOOLEANO) return dante_testo(dante_copia_testo(x.v.booleano ? "vero" : "falso"));
    return dante_testo(dante_formatta_numero(x.v.numero));
}
DANTE_RUNTIME DanteValore dante_casuale(DanteValore min, DanteValore max, int riga, int colonna) {
    double a = min.v.numero, b = max.v.numero;
    if (!(a == floor(a)) || !(b == floor(b)) || a > b) {
        char* sa = dante_formatta_numero(a); char* sb = dante_formatta_numero(b);
        fprintf(stderr, "Errore: Riga %d, colonna %d: casuale() vuole due numeri interi con minimo <= massimo, non %s e %s\n",
                riga, colonna, sa, sb);
        exit(1);
    }
    double intervallo = b - a + 1;
    double r = intervallo <= 2147483647.0
        ? (double)(rand() % (long)intervallo)
        : floor(((double)rand() / ((double)RAND_MAX + 1.0)) * intervallo);
    return dante_numero(a + r);
}
DANTE_RUNTIME DanteValore dante_arrotonda(DanteValore x) {
    double f = floor(x.v.numero);
    return dante_numero(x.v.numero - f >= 0.5 ? f + 1 : f);
}
DANTE_RUNTIME DanteValore dante_chiedi(const char* domanda) {
    if (domanda[0]) { printf("%s ", domanda); fflush(stdout); }
    size_t capacita = 128, lunghezza = 0;
    char* r = (char*)dante_alloc(capacita);
    int c;
    while ((c = getchar()) != EOF && c != '\n') {
        if (lunghezza + 1 >= capacita) {
            capacita *= 2;
            r = (char*)realloc(r, capacita);
            if (!r) { fprintf(stderr, "Errore: memoria esaurita\n"); exit(1); }
        }
        r[lunghezza++] = (char)c;
    }
    if (lunghezza && r[lunghezza - 1] == '\r') lunghezza--;
    r[lunghezza] = '\0';
    return dante_testo(r);
}
DANTE_RUNTIME void dante_controlla_profondita(int riga, int colonna) {
    if (++dante_profondita > 1000)
        dante_errore(riga, colonna, "troppe chiamate annidate (oltre 1000): forse una funzione chiama se stessa senza fermarsi?");
}
`;

function nomeC(prefisso, nome) {
  let out = prefisso;
  for (const ch of nome) {
    if (/[A-Za-z0-9_]/.test(ch)) out += ch;
    else out += `_u${ch.codePointAt(0).toString(16)}_`;
  }
  return out;
}
const tempC = (t) => t.replace('%', '');
function posizione(span) {
  return span ? [span.riga || 1, span.colonna || 1] : [1, 1];
}
function costanteC(istr) {
  const v = istr.valore;
  if (v === null) return istr.tipo && istr.tipo.startsWith('forse ') ? 'dante_forse_assente()' : 'dante_niente()';
  if (typeof v === 'string') return `dante_testo(dante_copia_testo(${JSON.stringify(v)}))`;
  if (typeof v === 'boolean') return `dante_booleano(${v ? 1 : 0})`;
  if (Array.isArray(v)) return 'dante_lista_vuota()';
  if (Number.isNaN(v)) return 'dante_numero(NAN)';
  if (!Number.isFinite(v)) return `dante_numero(${v > 0 ? 'INFINITY' : '-INFINITY'})`;
  return `dante_numero(${String(v)})`;
}

function istruzioneC(istr, pad) {
  const [riga, colonna] = posizione(istr.span);
  const ops = istr.operandi.map(tempC);
  const decl = (expr) => `${pad}DanteValore ${tempC(istr.risultato)} DANTE_MAI_USATA = ${expr};`;
  switch (istr.op) {
    case 'costante': return decl(costanteC(istr));
    case 'leggi_variabile':
      return decl(istr.ambito === 'globale' ? nomeC('dg_', istr.nome) : nomeC('dv_', istr.nome));
    case 'scrivi_variabile':
      return `${pad}${istr.ambito === 'globale' ? nomeC('dg_', istr.nome) : nomeC('dv_', istr.nome)} = ${ops[0]};`;
    case 'somma': return decl(`dante_numero(${ops[0]}.v.numero + ${ops[1]}.v.numero)`);
    case 'sottrai': return decl(`dante_numero(${ops[0]}.v.numero - ${ops[1]}.v.numero)`);
    case 'moltiplica': return decl(`dante_numero(${ops[0]}.v.numero * ${ops[1]}.v.numero)`);
    case 'dividi': return decl(`dante_dividi(${ops[0]}, ${ops[1]}, ${riga}, ${colonna})`);
    case 'modulo': return decl(`dante_modulo(${ops[0]}, ${ops[1]}, ${riga}, ${colonna})`);
    case 'concatena': return decl(`dante_concatena(${ops[0]}, ${ops[1]})`);
    case 'uguale': return decl(`dante_booleano(dante_uguali(${ops[0]}, ${ops[1]}))`);
    case 'diverso': return decl(`dante_booleano(!dante_uguali(${ops[0]}, ${ops[1]}))`);
    case 'maggiore': case 'minore': case 'maggiore_uguale': case 'minore_uguale': {
      const segno = { maggiore: '>', minore: '<', maggiore_uguale: '>=', minore_uguale: '<=' }[istr.op];
      const confronto = istr.tipiOperandi[0] === 'testo'
        ? `dante_confronta_testi(${ops[0]}.v.testo, ${ops[1]}.v.testo) ${segno} 0`
        : `${ops[0]}.v.numero ${segno} ${ops[1]}.v.numero`;
      return decl(`dante_booleano(${confronto})`);
    }
    case 'nega': return decl(`dante_numero(-${ops[0]}.v.numero)`);
    case 'non': return decl(`dante_booleano(!${ops[0]}.v.booleano)`);
    case 'chiamata':
      return [
        `${pad}dante_controlla_profondita(${riga}, ${colonna});`,
        decl(`${nomeC('df_', istr.nome)}(${ops.join(', ')})`),
        `${pad}dante_profondita--;`,
      ].join('\n');
    case 'lunghezza': return decl(`dante_numero(dante_lunghezza(${ops[0]}))`);
    case 'aggiungi': return decl(`dante_aggiungi(${ops[0]}, ${ops[1]})`);
    case 'converti_numero': return decl(`dante_converti_numero(${ops[0]}, ${riga}, ${colonna})`);
    case 'converti_testo': return decl(`dante_converti_testo(${ops[0]})`);
    case 'casuale': return decl(`dante_casuale(${ops[0]}, ${ops[1]}, ${riga}, ${colonna})`);
    case 'arrotonda': return decl(`dante_arrotonda(${ops[0]})`);
    case 'oppure': return decl(`(${ops[0]}.presente ? *${ops[0]}.v.dentro : ${ops[1]})`);
    case 'chiedi': return decl(`dante_chiedi(${JSON.stringify(istr.domanda)})`);
    case 'lista': {
      const righe = [decl('dante_lista_vuota()')];
      for (const op of ops) righe.push(`${pad}dante_aggiungi(${tempC(istr.risultato)}, ${op});`);
      return righe.join('\n');
    }
    case 'indice': return decl(`dante_indice(${ops[0]}, ${ops[1]}, ${riga}, ${colonna})`);
    case 'crea_forse': return decl(`dante_forse(${ops[0]})`);
    case 'forse_presente': return decl(`dante_booleano(${ops[0]}.presente)`);
    case 'forse_valore': return decl(`dante_forse_valore(${ops[0]}, ${riga}, ${colonna})`);
    case 'copia': return decl(ops[0]);
    case 'stampa': {
      const righe = [];
      ops.forEach((op, i) => {
        if (i) righe.push(`${pad}printf(" ");`);
        righe.push(`${pad}dante_stampa_valore(${op});`);
      });
      righe.push(`${pad}printf("\\n");`);
      return righe.join('\n');
    }
    default: throw new Error(`backend C: operazione IR non supportata "${istr.op}"`);
  }
}

function funzioneC(fn) {
  const pad = '    ';
  const nomeFn = fn.principale ? 'dante_principale' : nomeC('df_', fn.nome);
  const params = fn.parametri.map((p) => `DanteValore ${nomeC('dp_', p.nome)}`).join(', ') || 'void';
  const destinazioni = new Set();
  for (const b of fn.blocchi) {
    const t = b.terminatore;
    if (t.tipo === 'salto') destinazioni.add(t.destinazione);
    if (t.tipo === 'salto_se') { destinazioni.add(t.vero); destinazioni.add(t.falso); }
  }
  const righe = [`DANTE_RUNTIME DanteValore ${nomeFn}(${params}) {`];
  for (const locale of fn.locali) {
    const init = locale.parametro ? nomeC('dp_', locale.nome) : 'dante_niente()';
    righe.push(`${pad}DanteValore ${nomeC('dv_', locale.nome)} DANTE_MAI_USATA = ${init};`);
  }
  for (const blocco of fn.blocchi) {
    if (destinazioni.has(blocco.nome)) righe.push(`${blocco.nome.replace(/\./g, '_')}:;`);
    for (const istr of blocco.istruzioni) righe.push(istruzioneC(istr, pad));
    const t = blocco.terminatore;
    if (t.tipo === 'salto') righe.push(`${pad}goto ${t.destinazione.replace(/\./g, '_')};`);
    else if (t.tipo === 'salto_se')
      righe.push(`${pad}if (${tempC(t.condizione)}.v.booleano) goto ${t.vero.replace(/\./g, '_')}; else goto ${t.falso.replace(/\./g, '_')};`);
    else if (t.tipo === 'restituisci')
      righe.push(`${pad}return ${t.valore ? tempC(t.valore) : 'dante_niente()'};`);
    else righe.push(`${pad}return dante_niente();`);
  }
  righe.push('}');
  return righe.join('\n');
}

function generaCDaIR(programma) {
  verificaIR(programma);
  const prototipi = programma.funzioni
    .filter((fn) => !fn.principale)
    .map((fn) => `DANTE_RUNTIME DanteValore ${nomeC('df_', fn.nome)}(${fn.parametri.map((p) => `DanteValore ${nomeC('dp_', p.nome)}`).join(', ') || 'void'});`)
    .join('\n');
  const globali = programma.globali
    .map((g) => `static DanteValore ${nomeC('dg_', g.nome)}; /* ${g.tipo} */`)
    .join('\n');
  const funzioni = programma.funzioni.map(funzioneC).join('\n\n');
  return `/* Generato dal compilatore Dante (backend C, ABI in docs/ABI.md).
   Non modificare a mano: rigenera dal sorgente .dante. */
${RUNTIME_C}
${globali ? globali + '\n' : ''}${prototipi ? prototipi + '\n\n' : ''}${funzioni}

int main(void) {
    srand((unsigned)time(NULL));
    dante_principale();
    return 0;
}
`;
}

function generaC(sorgente, nomeFile) {
  return generaCDaIR(generaIR(sorgente, nomeFile));
}

module.exports = { generaC, generaCDaIR };

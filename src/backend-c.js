'use strict';
// Backend C (0.4/0.5/0.6): traduce la IR verificata in C11 + runtime Dante.
// Memoria (0.5, docs/MEMORIA.md): conteggio dei riferimenti automatico.
// Ogni DanteValore temporaneo/slot possiede un riferimento: chi copia
// ritiene (dante_ritieni), chi sovrascrive o esce di scope rilascia
// (dante_rilascia). Allocazione/riallocazione/rilascio sono centralizzati
// in dante_alloc/dante_rialloca/dante_libera. ABI: docs/ABI.md.
const { generaIR, verificaIR, testoSicuroIR } = require('./ir.js');
const { ErroreDante } = require('./errori.js');

const RUNTIME_C = String.raw`
#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <sys/stat.h>
#ifndef _WIN32
#include <dirent.h>
#include <unistd.h>
#else
/* Windows: API wide (UTF-16) convertite in UTF-8, niente codepage ANSI
   per nomi file/argomenti/ambiente/cartella corrente. NOMINMAX evita
   le macro min/max; le forme *W esplicite evitano le macro CreateFile
   e simili. MSVC non e' supportato: gcc/clang MinGW. */
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shellapi.h> /* CommandLineToArgvW (shell32, linkata da MinGW) */
#include <direct.h>
#include <wchar.h>
#include <io.h> /* _setmode: stdout/stderr binari, niente CRLF */
#include <fcntl.h> /* _O_BINARY */
#endif
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <time.h>
#include <ctype.h>
#include <stdint.h>
#include <errno.h>
#if defined(__GNUC__) || defined(__clang__)
#define DANTE_RUNTIME static __attribute__((unused))
#define DANTE_MAI_USATA __attribute__((unused))
#else
#define DANTE_RUNTIME static
#define DANTE_MAI_USATA
#endif

typedef struct DanteValore DanteValore;
typedef struct DanteOggetto DanteOggetto;
struct DanteValore {
    int tipo;
    union {
        double numero;
        int booleano;
        DanteOggetto* oggetto; /* tipi heap: testo, lista, forse, dizionario,
                                  struttura, enumerazione, esito */
    } v;
};
struct DanteOggetto {
    long riferimenti;
    int tipo;
    union {
        char* testo; /* UTF-8, NUL-terminato, immutabile */
        struct { DanteValore* elementi; size_t lunghezza; size_t capacita; } lista;
        struct { DanteValore* chiavi; DanteValore* valori;
                 size_t lunghezza; size_t capacita;
                 /* indice hash chiave -> posizione+1 (0 = vuoto), tabella
                    aperta potenza di 2; NULL finche' il dizionario e'
                    piccolo (ricerca lineare). chiavi/valori restano la
                    fonte dell'ordine di inserimento (B8). */
                 size_t* indici; size_t capacita_indici;
                 uint64_t seme_indici; } dizionario;
        struct { const char* nome; const char** nomi_campi;
                 DanteValore* campi; size_t numero_campi; } struttura;
        struct { const char* nome_tipo; const char* nome_variante; int indice;
                 DanteValore* valori; size_t numero_valori; } enumerazione;
        struct { DanteValore dentro; int riuscito; } contenitore; /* forse/esito */
    } v;
};
enum { DANTE_NIENTE = 0, DANTE_NUMERO, DANTE_TESTO, DANTE_BOOLEANO, DANTE_LISTA,
       DANTE_FORSE, DANTE_DIZIONARIO, DANTE_STRUTTURA, DANTE_ENUMERAZIONE, DANTE_ESITO };

DANTE_RUNTIME int dante_profondita = 0;
/* Argomenti del processo (std/processo.dante): main li registra sempre,
   anche se il programma non importa il modulo (ABI in docs/ABI.md). */
DANTE_RUNTIME int dante_argc = 0;
DANTE_RUNTIME char** dante_argv = NULL;
DANTE_RUNTIME long dante_allocazioni_vive = 0;
DANTE_RUNTIME long dante_limite_allocazioni = -2; /* -2 da leggere, -1 nessuno */

#ifndef DANTE_VERIFICA_MEMORIA
/* Registro dei blocchi vivi: solo per liberare tutto in caso di errore
   fatale (uscita pulita). Con DANTE_VERIFICA_MEMORIA (test sanitizer) il
   registro è spento, così LeakSanitizer vede i leak veri del conteggio. */
typedef struct DanteBlocco {
    struct DanteBlocco* precedente;
    struct DanteBlocco* successivo;
    union { long double allineamento; void* puntatore; } u;
} DanteBlocco;
DANTE_RUNTIME DanteBlocco* dante_blocchi = NULL;
DANTE_RUNTIME void dante_pulisci_tutto(void) {
    while (dante_blocchi) {
        DanteBlocco* b = dante_blocchi;
        dante_blocchi = b->successivo;
        free(b);
    }
    dante_allocazioni_vive = 0;
}
#else
DANTE_RUNTIME void dante_pulisci_tutto(void) { }
#endif
DANTE_RUNTIME void dante_uscita_errore(void) {
    fflush(stdout); /* l'output già prodotto precede l'errore anche su pipe */
    dante_pulisci_tutto();
    exit(1);
}
DANTE_RUNTIME void dante_memoria_esaurita(void) {
    fflush(stdout);
    fprintf(stderr, "Errore: memoria esaurita\n");
    dante_uscita_errore();
}
/* Gancio di test: DANTE_LIMITE_ALLOCAZIONI=N fa fallire l'allocazione N+1,
   per verificare il percorso di memoria esaurita (docs/MEMORIA.md). */
DANTE_RUNTIME int dante_puo_allocare(void) {
    if (dante_limite_allocazioni == -2) {
        const char* env = getenv("DANTE_LIMITE_ALLOCAZIONI");
        dante_limite_allocazioni = env ? atol(env) : -1;
    }
    if (dante_limite_allocazioni < 0) return 1;
    if (dante_limite_allocazioni == 0) return 0;
    dante_limite_allocazioni--;
    return 1;
}
DANTE_RUNTIME void* dante_alloc(size_t n) {
    if (n == 0) n = 1;
    if (!dante_puo_allocare()) dante_memoria_esaurita();
#ifdef DANTE_VERIFICA_MEMORIA
    void* p = malloc(n);
    if (!p) dante_memoria_esaurita();
#else
    DanteBlocco* b = (DanteBlocco*)malloc(sizeof(DanteBlocco) + n);
    if (!b) dante_memoria_esaurita();
    b->precedente = NULL;
    b->successivo = dante_blocchi;
    if (dante_blocchi) dante_blocchi->precedente = b;
    dante_blocchi = b;
    void* p = (void*)(b + 1);
#endif
    dante_allocazioni_vive++;
    return p;
}
DANTE_RUNTIME void* dante_alloc_array(size_t quanti, size_t dimensione) {
    if (dimensione && quanti > SIZE_MAX / dimensione) dante_memoria_esaurita();
    return dante_alloc(quanti * dimensione);
}
DANTE_RUNTIME void* dante_rialloca(void* p, size_t n) {
    if (!p) return dante_alloc(n);
    if (n == 0) n = 1;
    if (!dante_puo_allocare()) dante_memoria_esaurita();
#ifdef DANTE_VERIFICA_MEMORIA
    void* nuovo = realloc(p, n);
    if (!nuovo) dante_memoria_esaurita();
    return nuovo;
#else
    DanteBlocco* b = ((DanteBlocco*)p) - 1;
    DanteBlocco* nuovo = (DanteBlocco*)realloc(b, sizeof(DanteBlocco) + n);
    if (!nuovo) dante_memoria_esaurita();
    if (nuovo->precedente) nuovo->precedente->successivo = nuovo;
    else dante_blocchi = nuovo;
    if (nuovo->successivo) nuovo->successivo->precedente = nuovo;
    return (void*)(nuovo + 1);
#endif
}
DANTE_RUNTIME void* dante_rialloca_array(void* p, size_t quanti, size_t dimensione) {
    if (dimensione && quanti > SIZE_MAX / dimensione) dante_memoria_esaurita();
    return dante_rialloca(p, quanti * dimensione);
}
DANTE_RUNTIME void dante_libera(void* p) {
    if (!p) return;
    dante_allocazioni_vive--;
#ifdef DANTE_VERIFICA_MEMORIA
    free(p);
#else
    DanteBlocco* b = ((DanteBlocco*)p) - 1;
    if (b->precedente) b->precedente->successivo = b->successivo;
    else dante_blocchi = b->successivo;
    if (b->successivo) b->successivo->precedente = b->precedente;
    free(b);
#endif
}
/* Prefisso degli errori runtime: con nome file "file:riga:colonna: "
   (come l'interprete via CLI, anche per moduli e libreria standard),
   senza nome file "Riga r, colonna c: ". */
DANTE_RUNTIME void dante_prefisso_errore(const char* file, int riga, int colonna) {
    fflush(stdout);
    if (file && file[0]) fprintf(stderr, "Errore: %s:%d:%d: ", file, riga, colonna);
    else fprintf(stderr, "Errore: Riga %d, colonna %d: ", riga, colonna);
}
DANTE_RUNTIME void dante_errore(const char* file, int riga, int colonna, const char* messaggio) {
    dante_prefisso_errore(file, riga, colonna);
    fprintf(stderr, "%s\n", messaggio);
    dante_uscita_errore();
}

/* --- conteggio dei riferimenti --- */
#if defined(__GNUC__) || defined(__clang__)
#define DANTE_NOINLINE __attribute__((noinline))
#else
#define DANTE_NOINLINE
#endif
DANTE_RUNTIME DANTE_NOINLINE int dante_e_heap(DanteValore x) {
    /* heap: testo e da lista in poi (booleano ha tag tra testo e lista) */
    return (x.tipo == DANTE_TESTO || x.tipo >= DANTE_LISTA) && x.v.oggetto != NULL;
}
DANTE_RUNTIME DANTE_NOINLINE DanteValore dante_ritieni(DanteValore x) {
    if (dante_e_heap(x)) x.v.oggetto->riferimenti++;
    return x;
}
/* Rilascio iterativo con worklist esplicita (audit B2): la versione
   ricorsiva esauriva lo stack C su catene profonde (~200.000 nodi,
   SIGSEGV con stdout perso). La pila vive in un buffer locale e cresce
   su heap solo con molti oggetti pendenti (fratelli larghi); i cicli
   non raggiungono mai zero riferimenti e restano non raccolti, come
   dichiarato in docs/MEMORIA.md. */
typedef struct {
    DanteOggetto** elementi;
    DanteOggetto* locali[256];
    size_t quanti;
    size_t capacita;
} DantePilaRilascio;
DANTE_RUNTIME void dante_pila_rilascio_spingi(DantePilaRilascio* pila,
                                              DanteOggetto* o) {
    if (pila->quanti == pila->capacita) {
        size_t nuova = pila->capacita * 2;
        DanteOggetto** cresciuta = (DanteOggetto**)dante_alloc_array(
            nuova, sizeof(DanteOggetto*));
        memcpy(cresciuta, pila->elementi, pila->quanti * sizeof(DanteOggetto*));
        if (pila->elementi != pila->locali) dante_libera(pila->elementi);
        pila->elementi = cresciuta;
        pila->capacita = nuova;
    }
    pila->elementi[pila->quanti++] = o;
}
/* rilascia il riferimento posseduto dal contenitore sul figlio: se era
   l'ultimo, il figlio va in worklist per la distruzione */
DANTE_RUNTIME void dante_rilascia_figlio(DantePilaRilascio* pila, DanteValore figlio) {
    if (dante_e_heap(figlio) && --figlio.v.oggetto->riferimenti == 0)
        dante_pila_rilascio_spingi(pila, figlio.v.oggetto);
}
DANTE_RUNTIME DANTE_NOINLINE void dante_rilascia(DanteValore x) {
    if (!dante_e_heap(x)) return;
    if (--x.v.oggetto->riferimenti > 0) return;
    DantePilaRilascio pila;
    pila.elementi = pila.locali;
    pila.quanti = 0;
    pila.capacita = sizeof(pila.locali) / sizeof(pila.locali[0]);
    dante_pila_rilascio_spingi(&pila, x.v.oggetto);
    while (pila.quanti) {
        DanteOggetto* o = pila.elementi[--pila.quanti];
        switch (o->tipo) {
            case DANTE_TESTO: dante_libera(o->v.testo); break;
            case DANTE_LISTA:
                for (size_t i = 0; i < o->v.lista.lunghezza; i++)
                    dante_rilascia_figlio(&pila, o->v.lista.elementi[i]);
                dante_libera(o->v.lista.elementi);
                break;
            case DANTE_DIZIONARIO:
                for (size_t i = 0; i < o->v.dizionario.lunghezza; i++) {
                    dante_rilascia_figlio(&pila, o->v.dizionario.chiavi[i]);
                    dante_rilascia_figlio(&pila, o->v.dizionario.valori[i]);
                }
                dante_libera(o->v.dizionario.chiavi);
                dante_libera(o->v.dizionario.valori);
                dante_libera(o->v.dizionario.indici);
                break;
            case DANTE_STRUTTURA:
                for (size_t i = 0; i < o->v.struttura.numero_campi; i++)
                    dante_rilascia_figlio(&pila, o->v.struttura.campi[i]);
                dante_libera(o->v.struttura.campi);
                break;
            case DANTE_ENUMERAZIONE:
                for (size_t i = 0; i < o->v.enumerazione.numero_valori; i++)
                    dante_rilascia_figlio(&pila, o->v.enumerazione.valori[i]);
                dante_libera(o->v.enumerazione.valori);
                break;
            case DANTE_FORSE: case DANTE_ESITO:
                dante_rilascia_figlio(&pila, o->v.contenitore.dentro);
                break;
            default: break;
        }
        dante_libera(o);
    }
    if (pila.elementi != pila.locali) dante_libera(pila.elementi);
}
/* assegnazione a slot: ritiene il nuovo, rilascia il vecchio */
DANTE_RUNTIME void dante_assegna_slot(DanteValore* slot, DanteValore valore) {
    dante_ritieni(valore);
    dante_rilascia(*slot);
    *slot = valore;
}
DANTE_RUNTIME DanteOggetto* dante_nuovo_oggetto(int tipo) {
    DanteOggetto* o = (DanteOggetto*)dante_alloc(sizeof(DanteOggetto));
    o->riferimenti = 1;
    o->tipo = tipo;
    memset(&o->v, 0, sizeof(o->v));
    return o;
}
DANTE_RUNTIME DanteValore dante_valore_heap(int tipo, DanteOggetto* o) {
    DanteValore r; r.tipo = tipo; r.v.oggetto = o; return r;
}
DANTE_RUNTIME DanteValore dante_niente(void) { DanteValore r; r.tipo = DANTE_NIENTE; r.v.numero = 0; return r; }
DANTE_RUNTIME DanteValore dante_numero(double n) { DanteValore r; r.tipo = DANTE_NUMERO; r.v.numero = n; return r; }
DANTE_RUNTIME DanteValore dante_booleano(int b) { DanteValore r; r.tipo = DANTE_BOOLEANO; r.v.booleano = b ? 1 : 0; return r; }
DANTE_RUNTIME DanteValore dante_testo_prendi(char* buffer) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_TESTO);
    o->v.testo = buffer;
    return dante_valore_heap(DANTE_TESTO, o);
}
DANTE_RUNTIME DanteValore dante_testo_copia(const char* s) {
    char* buffer = (char*)dante_alloc(strlen(s) + 1);
    strcpy(buffer, s);
    return dante_testo_prendi(buffer);
}
/* Confine di input (C-09): il testo Dante è UTF-8 valido senza NUL.
   Byte da file/stdin (e, in futuro, argomenti) si decodificano come
   TextDecoder non fatale dell'interprete (regole WHATWG): ogni sequenza
   UTF-8 invalida o troncata diventa U+FFFD — un solo U+FFFD per la
   parte valida massima di una sequenza troncata — e anche il byte NUL
   diventa U+FFFD invece di troncare il testo. Le stringhe interne già
   valide (letterali, risultati di operazioni) non passano di qui.
   Con out NULL conta solo la lunghezza risultante. */
DANTE_RUNTIME size_t dante_sanitizza_utf8(const unsigned char* s, size_t n,
                                          char* out) {
    size_t i = 0, lunghezza = 0;
    while (i < n) {
        unsigned char b = s[i];
        if (b > 0 && b < 0x80) {
            if (out) out[lunghezza] = (char)b;
            lunghezza++; i++;
            continue;
        }
        int extra; /* byte di continuazione attesi */
        unsigned char minimo, massimo; /* intervallo del primo */
        if (b >= 0xc2 && b <= 0xdf) { extra = 1; minimo = 0x80; massimo = 0xbf; }
        else if (b == 0xe0) { extra = 2; minimo = 0xa0; massimo = 0xbf; }
        else if (b >= 0xe1 && b <= 0xec) { extra = 2; minimo = 0x80; massimo = 0xbf; }
        else if (b == 0xed) { extra = 2; minimo = 0x80; massimo = 0x9f; }
        else if (b == 0xee || b == 0xef) { extra = 2; minimo = 0x80; massimo = 0xbf; }
        else if (b == 0xf0) { extra = 3; minimo = 0x90; massimo = 0xbf; }
        else if (b >= 0xf1 && b <= 0xf3) { extra = 3; minimo = 0x80; massimo = 0xbf; }
        else if (b == 0xf4) { extra = 3; minimo = 0x80; massimo = 0x8f; }
        else extra = 0; /* NUL, continuazione sola, 0xc0/0xc1, 0xf5..0xff */
        int valida = extra > 0;
        int consumati = 1;
        for (int k = 1; valida && k <= extra; k++) {
            if (i + (size_t)k >= n) { consumati = (int)(n - i); valida = 0; break; }
            unsigned char c = s[i + k];
            unsigned char lo = k == 1 ? minimo : 0x80;
            unsigned char hi = k == 1 ? massimo : 0xbf;
            if (c < lo || c > hi) { consumati = k; valida = 0; break; }
            consumati = k + 1;
        }
        if (valida) {
            if (out) memcpy(out + lunghezza, s + i, (size_t)extra + 1);
            lunghezza += (size_t)extra + 1;
            i += (size_t)extra + 1;
        } else {
            if (out) memcpy(out + lunghezza, "\xef\xbf\xbd", 3);
            lunghezza += 3;
            i += (size_t)consumati;
        }
    }
    return lunghezza;
}
DANTE_RUNTIME char* dante_testo_sanitizzato(const unsigned char* s, size_t n) {
    size_t lunghezza = dante_sanitizza_utf8(s, n, NULL);
    char* r = (char*)dante_alloc(lunghezza + 1);
    dante_sanitizza_utf8(s, n, r);
    r[lunghezza] = '\0';
    return r;
}
DANTE_RUNTIME DanteValore dante_forse(DanteValore dentro) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_FORSE);
    o->v.contenitore.dentro = dante_ritieni(dentro);
    o->v.contenitore.riuscito = 1;
    return dante_valore_heap(DANTE_FORSE, o);
}
DANTE_RUNTIME DanteValore dante_forse_assente(void) {
    return dante_valore_heap(DANTE_FORSE, NULL);
}
/* prende possesso di x: lo avvolge in un forse se non lo è già */
DANTE_RUNTIME DanteValore dante_como_forse(DanteValore x) {
    if (x.tipo == DANTE_FORSE) return x;
    if (x.tipo == DANTE_NIENTE) return dante_forse_assente();
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_FORSE);
    o->v.contenitore.dentro = x;
    o->v.contenitore.riuscito = 1;
    return dante_valore_heap(DANTE_FORSE, o);
}
DANTE_RUNTIME DanteValore dante_forse_valore(DanteValore x, const char* file, int riga, int colonna) {
    if (x.tipo == DANTE_FORSE) {
        if (!x.v.oggetto)
            dante_errore(file, riga, colonna, "questo valore è niente: controllalo prima con \"se x != niente { ... }\"");
        return dante_ritieni(x.v.oggetto->v.contenitore.dentro);
    }
    return dante_ritieni(x);
}
DANTE_RUNTIME DanteValore dante_oppure(DanteValore x, DanteValore riserva) {
    if (x.tipo == DANTE_FORSE)
        return x.v.oggetto ? dante_ritieni(x.v.oggetto->v.contenitore.dentro)
                           : dante_ritieni(riserva);
    return dante_ritieni(x);
}
DANTE_RUNTIME DanteValore dante_esito_successo(DanteValore valore) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_ESITO);
    o->v.contenitore.dentro = dante_ritieni(valore);
    o->v.contenitore.riuscito = 1;
    return dante_valore_heap(DANTE_ESITO, o);
}
DANTE_RUNTIME DanteValore dante_esito_errore(DanteValore messaggio) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_ESITO);
    o->v.contenitore.dentro = dante_ritieni(messaggio);
    o->v.contenitore.riuscito = 0;
    return dante_valore_heap(DANTE_ESITO, o);
}
DANTE_RUNTIME DanteValore dante_esito_valore(DanteValore x, int avvolgi_forse) {
    DanteValore dentro = dante_ritieni(x.v.oggetto->v.contenitore.dentro);
    return avvolgi_forse ? dante_como_forse(dentro) : dentro;
}
DANTE_RUNTIME DanteValore dante_esito_messaggio(DanteValore x) {
    return dante_ritieni(x.v.oggetto->v.contenitore.dentro);
}

/* --- liste --- */
DANTE_RUNTIME DanteValore dante_lista_vuota(void) {
    return dante_valore_heap(DANTE_LISTA, dante_nuovo_oggetto(DANTE_LISTA));
}
DANTE_RUNTIME void dante_lista_aggiungi_interno(DanteOggetto* o, DanteValore elemento) {
    if (o->v.lista.lunghezza == o->v.lista.capacita) {
        size_t nuova = o->v.lista.capacita ? o->v.lista.capacita * 2 : 8;
        if (nuova < o->v.lista.capacita) dante_memoria_esaurita();
        o->v.lista.elementi = (DanteValore*)dante_rialloca_array(
            o->v.lista.elementi, nuova, sizeof(DanteValore));
        o->v.lista.capacita = nuova;
    }
    o->v.lista.elementi[o->v.lista.lunghezza++] = dante_ritieni(elemento);
}
DANTE_RUNTIME DanteValore dante_aggiungi(DanteValore lista, DanteValore elemento) {
    dante_lista_aggiungi_interno(lista.v.oggetto, elemento);
    return dante_ritieni(lista);
}
DANTE_RUNTIME void dante_controlla_indice(double i, double lunghezza, const char* file, int riga, int colonna);
DANTE_RUNTIME void dante_imposta_indice(DanteValore lista, DanteValore indice,
                                         DanteValore valore, const char* file,
                                         int riga, int colonna) {
    DanteOggetto* o = lista.v.oggetto;
    dante_controlla_indice(indice.v.numero, (double)o->v.lista.lunghezza, file, riga, colonna);
    size_t i = (size_t)indice.v.numero;
    dante_ritieni(valore);
    dante_rilascia(o->v.lista.elementi[i]);
    o->v.lista.elementi[i] = valore;
}

/* formato numero identico all'interprete (stile JS: cifra più corta che
   riletta dà lo stesso double; notazione decimale tra 1e-6 e 1e21).
   Il buffer restituito va liberato con dante_libera. */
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
/* Formattazione di un valore in testo (istantanea per scrivi): stesso
   formato di dante_stampa_valore, ma in un buffer invece che su stdout. */
static char* dante_buffer_stampa = NULL;
static size_t dante_buffer_lunghezza = 0;
static size_t dante_buffer_capacita = 0;
DANTE_RUNTIME void dante_scrivi_stampa(const char* testo) {
    if (!dante_buffer_stampa) { fputs(testo, stdout); return; }
    size_t n = strlen(testo);
    if (dante_buffer_lunghezza + n + 1 > dante_buffer_capacita) {
        size_t nuova = dante_buffer_capacita ? dante_buffer_capacita : 128;
        while (dante_buffer_lunghezza + n + 1 > nuova) nuova *= 2;
        char* b = (char*)dante_alloc(nuova);
        memcpy(b, dante_buffer_stampa, dante_buffer_lunghezza + 1);
        dante_libera(dante_buffer_stampa);
        dante_buffer_stampa = b;
        dante_buffer_capacita = nuova;
    }
    memcpy(dante_buffer_stampa + dante_buffer_lunghezza, testo, n + 1);
    dante_buffer_lunghezza += n;
}
DANTE_RUNTIME void dante_carattere_stampa(char c) {
    char s[2] = { c, '\0' };
    dante_scrivi_stampa(s);
}
/* Profondità di stampa (SPECIFICA): lista/dizionario/struttura/
   enumerazione/esito consumano un livello per i valori contenuti, il
   wrapper forse è trasparente (come nell'interprete, dove forse è il
   valore stesso o niente); oltre 100 il valore composto diventa "...",
   mentre niente/booleano si stampano sempre per intero. */
DANTE_RUNTIME void dante_stampa_prof(DanteValore x, int profondita) {
    if (x.tipo == DANTE_NIENTE ||
        (x.tipo == DANTE_FORSE && !x.v.oggetto)) {
        dante_scrivi_stampa("niente"); return;
    }
    if (x.tipo == DANTE_BOOLEANO) {
        dante_scrivi_stampa(x.v.booleano ? "vero" : "falso"); return;
    }
    if (profondita > 100) { dante_scrivi_stampa("..."); return; }
    switch (x.tipo) {
        case DANTE_NUMERO: {
            char* s = dante_formatta_numero(x.v.numero);
            dante_scrivi_stampa(s); dante_libera(s); break;
        }
        case DANTE_TESTO: dante_scrivi_stampa(x.v.oggetto->v.testo); break;
        case DANTE_BOOLEANO: dante_scrivi_stampa(x.v.booleano ? "vero" : "falso"); break;
        case DANTE_LISTA: {
            DanteOggetto* o = x.v.oggetto;
            dante_carattere_stampa('[');
            for (size_t i = 0; i < o->v.lista.lunghezza; i++) {
                if (i) dante_scrivi_stampa(", ");
                dante_stampa_prof(o->v.lista.elementi[i], profondita + 1);
            }
            dante_carattere_stampa(']');
            break;
        }
        case DANTE_DIZIONARIO: {
            DanteOggetto* o = x.v.oggetto;
            dante_carattere_stampa('{');
            for (size_t i = 0; i < o->v.dizionario.lunghezza; i++) {
                if (i) dante_scrivi_stampa(", ");
                dante_stampa_prof(o->v.dizionario.chiavi[i], profondita + 1);
                dante_scrivi_stampa(": ");
                dante_stampa_prof(o->v.dizionario.valori[i], profondita + 1);
            }
            dante_carattere_stampa('}');
            break;
        }
        case DANTE_STRUTTURA: {
            DanteOggetto* o = x.v.oggetto;
            dante_scrivi_stampa(o->v.struttura.nome);
            dante_scrivi_stampa(" { ");
            for (size_t i = 0; i < o->v.struttura.numero_campi; i++) {
                if (i) dante_scrivi_stampa(", ");
                dante_scrivi_stampa(o->v.struttura.nomi_campi[i]);
                dante_scrivi_stampa(": ");
                dante_stampa_prof(o->v.struttura.campi[i], profondita + 1);
            }
            dante_scrivi_stampa(o->v.struttura.numero_campi ? " }" : "}");
            break;
        }
        case DANTE_ENUMERAZIONE: {
            DanteOggetto* o = x.v.oggetto;
            dante_scrivi_stampa(o->v.enumerazione.nome_tipo);
            dante_carattere_stampa('.');
            dante_scrivi_stampa(o->v.enumerazione.nome_variante);
            if (o->v.enumerazione.numero_valori) {
                dante_carattere_stampa('(');
                for (size_t i = 0; i < o->v.enumerazione.numero_valori; i++) {
                    if (i) dante_scrivi_stampa(", ");
                    dante_stampa_prof(o->v.enumerazione.valori[i], profondita + 1);
                }
                dante_carattere_stampa(')');
            }
            break;
        }
        case DANTE_FORSE: /* trasparente: niente livello consumato */
            dante_stampa_prof(x.v.oggetto->v.contenitore.dentro, profondita);
            break;
        case DANTE_ESITO:
            if (x.v.oggetto->v.contenitore.riuscito)
                dante_stampa_prof(x.v.oggetto->v.contenitore.dentro, profondita + 1);
            else {
                /* il messaggio è un testo: per intero, come l'interprete */
                dante_scrivi_stampa("errore: ");
                dante_scrivi_stampa(
                    x.v.oggetto->v.contenitore.dentro.v.oggetto->v.testo);
            }
            break;
        default: dante_scrivi_stampa("niente"); break;
    }
}
DANTE_RUNTIME void dante_stampa_valore(DanteValore x) { dante_stampa_prof(x, 0); }
DANTE_RUNTIME DanteValore dante_formatta_valore(DanteValore x) {
    dante_buffer_stampa = (char*)dante_alloc(128);
    dante_buffer_stampa[0] = '\0';
    dante_buffer_lunghezza = 0;
    dante_buffer_capacita = 128;
    dante_stampa_prof(x, 0);
    char* r = dante_buffer_stampa;
    dante_buffer_stampa = NULL;
    dante_buffer_lunghezza = 0;
    dante_buffer_capacita = 0;
    return dante_testo_prendi(r);
}
DANTE_RUNTIME DanteValore dante_concatena(DanteValore a, DanteValore b) {
    char* fa = a.tipo == DANTE_TESTO ? NULL : dante_formatta_numero(a.v.numero);
    char* fb = b.tipo == DANTE_TESTO ? NULL : dante_formatta_numero(b.v.numero);
    const char* sa = a.tipo == DANTE_TESTO ? a.v.oggetto->v.testo : fa;
    const char* sb = b.tipo == DANTE_TESTO ? b.v.oggetto->v.testo : fb;
    char* r = (char*)dante_alloc(strlen(sa) + strlen(sb) + 1);
    strcpy(r, sa); strcat(r, sb);
    dante_libera(fa); dante_libera(fb);
    return dante_testo_prendi(r);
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
    if (x.tipo == DANTE_LISTA) return (double)x.v.oggetto->v.lista.lunghezza;
    if (x.tipo == DANTE_DIZIONARIO) return (double)x.v.oggetto->v.dizionario.lunghezza;
    double n = 0; const char* p = x.v.oggetto->v.testo;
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
/* Uguaglianza (SPECIFICA, B12): liste/dizionari/strutture per identità,
   enumerazioni/esiti per contenuto a qualunque profondità (niente limite
   100), forse trasparente. Visita iterativa con coppie già viste
   (coinduttiva, tabella hash sulle coppie di oggetti): valori profondi
   non usano lo stack C, sottovalori condivisi non si riesaminano in modo
   esponenziale e un ciclo — possibile solo attraverso liste/dizionari/
   strutture, confrontati per identità — termina sempre. */
DANTE_RUNTIME DanteValore dante_senza_forse(DanteValore x) {
    while (x.tipo == DANTE_FORSE) {
        if (!x.v.oggetto) return dante_niente();
        x = x.v.oggetto->v.contenitore.dentro;
    }
    return x;
}
DANTE_RUNTIME int dante_uguali_foglia(DanteValore a, DanteValore b) {
    if (a.tipo != b.tipo) return 0;
    switch (a.tipo) {
        case DANTE_NUMERO: return a.v.numero == b.v.numero;
        case DANTE_TESTO: return strcmp(a.v.oggetto->v.testo, b.v.oggetto->v.testo) == 0;
        case DANTE_BOOLEANO: return a.v.booleano == b.v.booleano;
        case DANTE_LISTA: case DANTE_DIZIONARIO: case DANTE_STRUTTURA:
            return a.v.oggetto == b.v.oggetto; /* identità, come le liste */
        default: return 1; /* niente */
    }
}
typedef struct { DanteValore a; DanteValore b; } DanteCoppiaValori;
typedef struct { DanteOggetto* a; DanteOggetto* b; } DanteCoppiaOggetti;
DANTE_RUNTIME size_t dante_hash_coppia(DanteOggetto* a, DanteOggetto* b) {
    uintptr_t x = (uintptr_t)a >> 4;
    uintptr_t y = (uintptr_t)b >> 4;
    x ^= y + 0x9e3779b97f4a7c15ULL + (x << 6) + (x >> 2);
    return (size_t)x;
}
/* 1 se la coppia era già visitata, altrimenti la registra e torna 0 */
DANTE_RUNTIME int dante_coppia_visitata(DanteCoppiaOggetti** tabella,
                                        size_t* capacita, size_t* quanti,
                                        DanteOggetto* a, DanteOggetto* b) {
    if (!*tabella) {
        *capacita = 64;
        *quanti = 0;
        *tabella = (DanteCoppiaOggetti*)dante_alloc_array(
            *capacita, sizeof(DanteCoppiaOggetti));
        memset(*tabella, 0, *capacita * sizeof(DanteCoppiaOggetti));
    }
    if ((*quanti + 1) * 10 >= *capacita * 7) {
        size_t nuova = *capacita * 2;
        DanteCoppiaOggetti* cresciuta = (DanteCoppiaOggetti*)dante_alloc_array(
            nuova, sizeof(DanteCoppiaOggetti));
        memset(cresciuta, 0, nuova * sizeof(DanteCoppiaOggetti));
        for (size_t i = 0; i < *capacita; i++) {
            if (!(*tabella)[i].a) continue;
            size_t j = dante_hash_coppia((*tabella)[i].a, (*tabella)[i].b) &
                       (nuova - 1);
            while (cresciuta[j].a) j = (j + 1) & (nuova - 1);
            cresciuta[j] = (*tabella)[i];
        }
        dante_libera(*tabella);
        *tabella = cresciuta;
        *capacita = nuova;
    }
    size_t i = dante_hash_coppia(a, b) & (*capacita - 1);
    while ((*tabella)[i].a) {
        if ((*tabella)[i].a == a && (*tabella)[i].b == b) return 1;
        i = (i + 1) & (*capacita - 1);
    }
    (*tabella)[i].a = a;
    (*tabella)[i].b = b;
    (*quanti)++;
    return 0;
}
DANTE_RUNTIME int dante_uguali(DanteValore a, DanteValore b) {
    a = dante_senza_forse(a);
    b = dante_senza_forse(b);
    int a_contenitore = a.tipo == DANTE_ENUMERAZIONE || a.tipo == DANTE_ESITO;
    int b_contenitore = b.tipo == DANTE_ENUMERAZIONE || b.tipo == DANTE_ESITO;
    if (!a_contenitore && !b_contenitore) return dante_uguali_foglia(a, b);
    DanteCoppiaValori locali[64];
    DanteCoppiaValori* pila = locali;
    size_t quanti = 0, capacita = sizeof(locali) / sizeof(locali[0]);
    DanteCoppiaOggetti* visitate = NULL;
    size_t capacita_visitate = 0, quanti_visitate = 0;
    int risultato = 1;
    pila[quanti].a = a; pila[quanti].b = b; quanti++;
    while (quanti && risultato) {
        DanteCoppiaValori coppia = pila[--quanti];
        DanteValore x = dante_senza_forse(coppia.a);
        DanteValore y = dante_senza_forse(coppia.b);
        if (x.tipo == y.tipo && dante_e_heap(x) && x.v.oggetto == y.v.oggetto)
            continue;
        int x_enum = x.tipo == DANTE_ENUMERAZIONE;
        int y_enum = y.tipo == DANTE_ENUMERAZIONE;
        int x_esito = x.tipo == DANTE_ESITO;
        int y_esito = y.tipo == DANTE_ESITO;
        if (!x_enum && !x_esito && !y_enum && !y_esito) {
            risultato = dante_uguali_foglia(x, y);
            continue;
        }
        if (x_enum != y_enum || x_esito != y_esito) { risultato = 0; break; }
        if (x_enum) {
            DanteOggetto* ox = x.v.oggetto;
            DanteOggetto* oy = y.v.oggetto;
            if (strcmp(ox->v.enumerazione.nome_tipo,
                       oy->v.enumerazione.nome_tipo) != 0 ||
                ox->v.enumerazione.indice != oy->v.enumerazione.indice ||
                ox->v.enumerazione.numero_valori !=
                    oy->v.enumerazione.numero_valori) {
                risultato = 0; break;
            }
        } else if (x.v.oggetto->v.contenitore.riuscito !=
                   y.v.oggetto->v.contenitore.riuscito) {
            risultato = 0; break;
        }
        if (dante_coppia_visitata(&visitate, &capacita_visitate,
                                  &quanti_visitate, x.v.oggetto, y.v.oggetto))
            continue;
        size_t figli = x_enum ? x.v.oggetto->v.enumerazione.numero_valori : 1;
        if (quanti + figli > capacita) {
            size_t nuova = capacita;
            while (quanti + figli > nuova) nuova *= 2;
            DanteCoppiaValori* cresciuta = (DanteCoppiaValori*)dante_alloc_array(
                nuova, sizeof(DanteCoppiaValori));
            memcpy(cresciuta, pila, quanti * sizeof(DanteCoppiaValori));
            if (pila != locali) dante_libera(pila);
            pila = cresciuta;
            capacita = nuova;
        }
        if (x_enum) {
            for (size_t i = 0; i < figli; i++) {
                pila[quanti].a = x.v.oggetto->v.enumerazione.valori[i];
                pila[quanti].b = y.v.oggetto->v.enumerazione.valori[i];
                quanti++;
            }
        } else {
            pila[quanti].a = x.v.oggetto->v.contenitore.dentro;
            pila[quanti].b = y.v.oggetto->v.contenitore.dentro;
            quanti++;
        }
    }
    if (pila != locali) dante_libera(pila);
    dante_libera(visitate);
    return risultato;
}
DANTE_RUNTIME void dante_controlla_indice(double i, double lunghezza, const char* file,
                                          int riga, int colonna) {
    if (!(i == floor(i)) || i < 0 || i >= lunghezza) {
        char* si = dante_formatta_numero(i);
        dante_prefisso_errore(file, riga, colonna);
        fprintf(stderr, "indice %s fuori dalla lista (ha %d elementi, da 0 a %d)\n",
                si, (int)lunghezza, (int)lunghezza - 1);
        dante_libera(si);
        dante_uscita_errore();
    }
}
DANTE_RUNTIME DanteValore dante_indice(DanteValore x, DanteValore indice,
                                       const char* file, int riga, int colonna,
                                       int avvolgi_forse) {
    double i = indice.v.numero;
    dante_controlla_indice(i, dante_lunghezza(x), file, riga, colonna);
    if (x.tipo == DANTE_LISTA) {
        DanteValore elemento = dante_ritieni(x.v.oggetto->v.lista.elementi[(size_t)i]);
        return avvolgi_forse ? dante_como_forse(elemento) : elemento;
    }
    const char* p = x.v.oggetto->v.testo;
    for (long n = 0; n < (long)i; n++) dante_prossimo_carattere(&p);
    const char* fine = p;
    dante_prossimo_carattere(&fine);
    char* r = (char*)dante_alloc((size_t)(fine - p) + 1);
    memcpy(r, p, (size_t)(fine - p)); r[fine - p] = '\0';
    DanteValore carattere = dante_testo_prendi(r);
    return avvolgi_forse ? dante_como_forse(carattere) : carattere;
}

/* Caratteri di un testo in lista[testo], un solo passaggio: l'IR
   abbassa "per c in testo" su questa lista, altrimenti lunghezza()
   e indice() sul testo riscansionano da capo a ogni giro (O(n^2),
   JSON/CSV da 100 KB in minuti). La lista e' interna al ciclo: le
   mutazioni del corpo non la vedono, come la fotografia
   dell'interprete ([...testo] all'inizio, testo immutabile). */
DANTE_RUNTIME DanteValore dante_caratteri(DanteValore testo) {
    DanteValore lista = dante_lista_vuota();
    const char* p = testo.v.oggetto->v.testo;
    while (*p) {
        const char* inizio = p;
        dante_prossimo_carattere(&p);
        char* r = (char*)dante_alloc((size_t)(p - inizio) + 1);
        memcpy(r, inizio, (size_t)(p - inizio));
        r[p - inizio] = '\0';
        DanteValore carattere = dante_testo_prendi(r);
        dante_lista_aggiungi_interno(lista.v.oggetto, carattere);
        dante_rilascia(carattere);
    }
    return lista;
}

/* --- dizionari --- */
DANTE_RUNTIME DanteValore dante_dizionario_vuoto(void) {
    return dante_valore_heap(DANTE_DIZIONARIO, dante_nuovo_oggetto(DANTE_DIZIONARIO));
}
/* Uguaglianza delle chiavi di dizionario: come la Map dell'interprete
   (SameValueZero), NaN è una chiave normale e si ritrova; l'operatore
   == resta IEEE (NaN == NaN è falso). */
DANTE_RUNTIME int dante_chiavi_uguali(DanteValore a, DanteValore b) {
    if (a.tipo == DANTE_NUMERO && b.tipo == DANTE_NUMERO &&
        isnan(a.v.numero) && isnan(b.v.numero)) return 1;
    return dante_uguali(a, b);
}
/* Indice hash (B8): gli array chiavi/valori restano la fonte dell'ordine
   di inserimento (chiavi(), per, stampa non cambiano); la tabella aperta
   mappa solo chiave -> posizione. Sotto la soglia si cerca in lineare,
   cosi' i dizionari piccoli non allocano nulla in piu'. Il seme e' per
   dizionario (tempo/orologio/indirizzo/contatore): collisioni calcolate
   a tavolino sul hash non seminato non si trasferiscono a un processo.
   Hash coerente con dante_chiavi_uguali (SameValueZero): NaN ha un hash
   canonico e si ritrova, -0 e +0 hanno lo stesso hash, il tipo separa
   "1" da 1 da vero. */
#define DANTE_DIZIONARIO_SOGLIA_INDICE 16
DANTE_RUNTIME uint64_t dante_mischia64(uint64_t x) { /* splitmix64 */
    x ^= x >> 30; x *= 0xbf58476d1ce4e5b9ULL;
    x ^= x >> 27; x *= 0x94d049bb133111ebULL;
    x ^= x >> 31;
    return x;
}
DANTE_RUNTIME uint64_t dante_seme_indice(DanteOggetto* o) {
    static uint64_t contatore = 0;
    uint64_t x = (uint64_t)time(NULL) * 0x9e3779b97f4a7c15ULL;
    x ^= (uint64_t)clock() + 0x9e3779b97f4a7c15ULL + (x << 6) + (x >> 2);
    x ^= (uint64_t)(uintptr_t)o + (++contatore) * 0xbf58476d1ce4e5b9ULL;
    return dante_mischia64(x);
}
DANTE_RUNTIME uint64_t dante_hash_chiave(DanteOggetto* o, DanteValore chiave) {
    uint64_t seme = o->v.dizionario.seme_indici;
    if (chiave.tipo == DANTE_TESTO) {
        const unsigned char* s = (const unsigned char*)chiave.v.oggetto->v.testo;
        uint64_t h = 14695981039346656037ULL ^ seme; /* FNV-1a 64 */
        size_t n = 0;
        while (s[n]) { h ^= s[n]; h *= 1099511628211ULL; n++; }
        return dante_mischia64(h ^ (uint64_t)n ^ 0x746573746fULL);
    }
    if (chiave.tipo == DANTE_BOOLEANO)
        return dante_mischia64(seme ^ 0x626f6f6cULL ^
                               (uint64_t)(chiave.v.booleano ? 1 : 0));
    double d = chiave.v.numero;
    uint64_t bit;
    if (isnan(d)) bit = 0x7ff8000000000000ULL; /* NaN canonico */
    else if (d == 0) bit = 0; /* -0 e +0: stessa chiave */
    else memcpy(&bit, &d, sizeof(bit));
    return dante_mischia64(seme ^ 0x6e756dULL ^ bit);
}
/* inserisce la posizione nella tabella data (deve esserci un vuoto) */
DANTE_RUNTIME void dante_indice_inserisci(DanteOggetto* o, size_t* indici,
                                          size_t capacita, size_t posizione) {
    size_t i = (size_t)dante_hash_chiave(o, o->v.dizionario.chiavi[posizione]) &
               (capacita - 1);
    while (indici[i]) i = (i + 1) & (capacita - 1);
    indici[i] = posizione + 1;
}
/* (ri)costruisce la tabella con la capacita' data; capacita 0 = la toglie
   (dizionario tornato piccolo: ricerca lineare) */
DANTE_RUNTIME void dante_dizionario_reindicizza(DanteOggetto* o, size_t capacita) {
    if (!capacita) {
        dante_libera(o->v.dizionario.indici);
        o->v.dizionario.indici = NULL;
        o->v.dizionario.capacita_indici = 0;
        return;
    }
    if (!o->v.dizionario.indici)
        o->v.dizionario.seme_indici = dante_seme_indice(o);
    size_t* nuovi = (size_t*)dante_alloc_array(capacita, sizeof(size_t));
    memset(nuovi, 0, capacita * sizeof(size_t));
    for (size_t p = 0; p < o->v.dizionario.lunghezza; p++)
        dante_indice_inserisci(o, nuovi, capacita, p);
    dante_libera(o->v.dizionario.indici);
    o->v.dizionario.indici = nuovi;
    o->v.dizionario.capacita_indici = capacita;
}
DANTE_RUNTIME long dante_dizionario_trova(DanteOggetto* o, DanteValore chiave) {
    if (!o->v.dizionario.indici) {
        for (size_t i = 0; i < o->v.dizionario.lunghezza; i++)
            if (dante_chiavi_uguali(o->v.dizionario.chiavi[i], chiave))
                return (long)i;
        return -1;
    }
    size_t capacita = o->v.dizionario.capacita_indici;
    size_t i = (size_t)dante_hash_chiave(o, chiave) & (capacita - 1);
    while (o->v.dizionario.indici[i]) {
        size_t posizione = o->v.dizionario.indici[i] - 1;
        if (dante_chiavi_uguali(o->v.dizionario.chiavi[posizione], chiave))
            return (long)posizione;
        i = (i + 1) & (capacita - 1);
    }
    return -1;
}
DANTE_RUNTIME void dante_imposta_chiave(DanteValore dizionario, DanteValore chiave,
                                        DanteValore valore) {
    DanteOggetto* o = dizionario.v.oggetto;
    long i = dante_dizionario_trova(o, chiave);
    if (i >= 0) {
        dante_ritieni(valore);
        dante_rilascia(o->v.dizionario.valori[i]);
        o->v.dizionario.valori[i] = valore;
        return;
    }
    if (o->v.dizionario.lunghezza == o->v.dizionario.capacita) {
        size_t nuova = o->v.dizionario.capacita ? o->v.dizionario.capacita * 2 : 8;
        if (nuova < o->v.dizionario.capacita) dante_memoria_esaurita();
        o->v.dizionario.chiavi = (DanteValore*)dante_rialloca_array(
            o->v.dizionario.chiavi, nuova, sizeof(DanteValore));
        o->v.dizionario.valori = (DanteValore*)dante_rialloca_array(
            o->v.dizionario.valori, nuova, sizeof(DanteValore));
        o->v.dizionario.capacita = nuova;
    }
    size_t pos = o->v.dizionario.lunghezza++;
    o->v.dizionario.chiavi[pos] = dante_ritieni(chiave);
    o->v.dizionario.valori[pos] = dante_ritieni(valore);
    /* indice: nasce oltre la soglia, cresce a fattore di carico 0.7
       (rehash completo, ammortizzato O(1) per inserimento) */
    if (!o->v.dizionario.indici) {
        if (o->v.dizionario.lunghezza > DANTE_DIZIONARIO_SOGLIA_INDICE)
            dante_dizionario_reindicizza(o, 64);
    } else if (o->v.dizionario.lunghezza * 10 >=
               o->v.dizionario.capacita_indici * 7) {
        size_t nuova = o->v.dizionario.capacita_indici * 2;
        if (nuova < o->v.dizionario.capacita_indici)
            dante_memoria_esaurita();
        dante_dizionario_reindicizza(o, nuova);
    } else {
        dante_indice_inserisci(o, o->v.dizionario.indici,
                               o->v.dizionario.capacita_indici, pos);
    }
}
DANTE_RUNTIME DanteValore dante_chiave(DanteValore dizionario, DanteValore chiave) {
    DanteOggetto* o = dizionario.v.oggetto;
    long i = dante_dizionario_trova(o, chiave);
    if (i < 0) return dante_forse_assente();
    return dante_como_forse(dante_ritieni(o->v.dizionario.valori[i]));
}
DANTE_RUNTIME DanteValore dante_chiave_valore(DanteValore dizionario, DanteValore chiave,
                                              const char* file, int riga, int colonna,
                                              int avvolgi_forse) {
    DanteOggetto* o = dizionario.v.oggetto;
    long i = dante_dizionario_trova(o, chiave);
    if (i < 0) {
        dante_prefisso_errore(file, riga, colonna);
        if (chiave.tipo == DANTE_TESTO)
            fprintf(stderr, "la chiave %s non è nel dizionario\n",
                    chiave.v.oggetto->v.testo);
        else if (chiave.tipo == DANTE_BOOLEANO)
            fprintf(stderr, "la chiave %s non è nel dizionario\n",
                    chiave.v.booleano ? "vero" : "falso");
        else {
            char* s = dante_formatta_numero(chiave.v.numero);
            fprintf(stderr, "la chiave %s non è nel dizionario\n", s);
            dante_libera(s);
        }
        dante_uscita_errore();
    }
    DanteValore valore = dante_ritieni(o->v.dizionario.valori[i]);
    return avvolgi_forse ? dante_como_forse(valore) : valore;
}
DANTE_RUNTIME DanteValore dante_contiene(DanteValore dizionario, DanteValore chiave) {
    return dante_booleano(dante_dizionario_trova(dizionario.v.oggetto, chiave) >= 0);
}
DANTE_RUNTIME DanteValore dante_rimuovi(DanteValore dizionario, DanteValore chiave) {
    DanteOggetto* o = dizionario.v.oggetto;
    long i = dante_dizionario_trova(o, chiave);
    if (i < 0) return dante_booleano(0);
    dante_rilascia(o->v.dizionario.chiavi[i]);
    dante_rilascia(o->v.dizionario.valori[i]);
    for (size_t j = (size_t)i + 1; j < o->v.dizionario.lunghezza; j++) {
        o->v.dizionario.chiavi[j - 1] = o->v.dizionario.chiavi[j];
        o->v.dizionario.valori[j - 1] = o->v.dizionario.valori[j];
    }
    o->v.dizionario.lunghezza--;
    /* lo scorrimento cambia le posizioni dopo i: l'indice si ricostruisce
       (rimuovi e' gia' O(n) per lo scorrimento che preserva l'ordine);
       tornato piccolo, il dizionario perde l'indice e torna lineare */
    if (o->v.dizionario.indici)
        dante_dizionario_reindicizza(o,
            o->v.dizionario.lunghezza > DANTE_DIZIONARIO_SOGLIA_INDICE
                ? o->v.dizionario.capacita_indici : 0);
    return dante_booleano(1);
}
DANTE_RUNTIME DanteValore dante_chiavi(DanteValore dizionario) {
    DanteValore lista = dante_lista_vuota();
    DanteOggetto* o = dizionario.v.oggetto;
    for (size_t i = 0; i < o->v.dizionario.lunghezza; i++)
        dante_lista_aggiungi_interno(lista.v.oggetto, o->v.dizionario.chiavi[i]);
    return lista;
}

/* --- strutture ed enumerazioni --- */
DANTE_RUNTIME DanteValore dante_struttura(const char* nome, size_t numero_campi,
                                          const char** nomi_campi) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_STRUTTURA);
    o->v.struttura.nome = nome;
    o->v.struttura.nomi_campi = nomi_campi;
    o->v.struttura.numero_campi = numero_campi;
    o->v.struttura.campi = numero_campi
        ? (DanteValore*)dante_alloc_array(numero_campi, sizeof(DanteValore)) : NULL;
    for (size_t i = 0; i < numero_campi; i++) o->v.struttura.campi[i] = dante_niente();
    return dante_valore_heap(DANTE_STRUTTURA, o);
}
DANTE_RUNTIME void dante_imposta_campo(DanteValore struttura, size_t indice,
                                       DanteValore valore) {
    DanteOggetto* o = struttura.v.oggetto;
    dante_ritieni(valore);
    dante_rilascia(o->v.struttura.campi[indice]);
    o->v.struttura.campi[indice] = valore;
}
DANTE_RUNTIME DanteValore dante_campo(DanteValore struttura, size_t indice,
                                      int avvolgi_forse) {
    DanteValore campo = dante_ritieni(struttura.v.oggetto->v.struttura.campi[indice]);
    return avvolgi_forse ? dante_como_forse(campo) : campo;
}
DANTE_RUNTIME DanteValore dante_enumerazione(const char* nome_tipo,
                                             const char* nome_variante, int indice,
                                             size_t numero_valori) {
    DanteOggetto* o = dante_nuovo_oggetto(DANTE_ENUMERAZIONE);
    o->v.enumerazione.nome_tipo = nome_tipo;
    o->v.enumerazione.nome_variante = nome_variante;
    o->v.enumerazione.indice = indice;
    o->v.enumerazione.numero_valori = numero_valori;
    o->v.enumerazione.valori = numero_valori
        ? (DanteValore*)dante_alloc_array(numero_valori, sizeof(DanteValore)) : NULL;
    for (size_t i = 0; i < numero_valori; i++) o->v.enumerazione.valori[i] = dante_niente();
    return dante_valore_heap(DANTE_ENUMERAZIONE, o);
}
DANTE_RUNTIME void dante_imposta_valore_variante(DanteValore enumerazione, size_t indice,
                                                 DanteValore valore) {
    DanteOggetto* o = enumerazione.v.oggetto;
    dante_ritieni(valore);
    dante_rilascia(o->v.enumerazione.valori[indice]);
    o->v.enumerazione.valori[indice] = valore;
}
DANTE_RUNTIME DanteValore dante_variante_valore(DanteValore enumerazione, size_t indice,
                                                int avvolgi_forse) {
    DanteValore valore = dante_ritieni(
        enumerazione.v.oggetto->v.enumerazione.valori[indice]);
    return avvolgi_forse ? dante_como_forse(valore) : valore;
}

DANTE_RUNTIME DanteValore dante_dividi(DanteValore a, DanteValore b, const char* file, int riga, int colonna) {
    if (b.v.numero == 0) dante_errore(file, riga, colonna, "divisione per zero: non si può dividere per 0");
    return dante_numero(a.v.numero / b.v.numero);
}
DANTE_RUNTIME DanteValore dante_modulo(DanteValore a, DanteValore b, const char* file, int riga, int colonna) {
    if (b.v.numero == 0) dante_errore(file, riga, colonna, "resto per zero: non si può dividere per 0");
    return dante_numero(fmod(a.v.numero, b.v.numero));
}
/* Spazi ai bordi di numero(): gli stessi che trim() rimuove
   nell'interprete (ASCII + spazi Unicode, NBSP incluso). */
DANTE_RUNTIME const char* dante_salta_spazi_numero(const char* p) {
    static const char* spazi_unicode[] = {
        "\xc2\xa0",             /* U+00A0 NBSP */
        "\xe1\x9a\x80",         /* U+1680 */
        "\xe2\x80\xa8", "\xe2\x80\xa9", "\xe2\x80\xaf", /* U+2028/29/2F */
        "\xe2\x81\x9f",         /* U+205F */
        "\xe3\x80\x80",         /* U+3000 */
        "\xef\xbb\xbf",         /* U+FEFF */
        NULL
    };
    for (;;) {
        if (isspace((unsigned char)*p)) { p++; continue; }
        /* U+2000..U+200A: e2 80 80..8a */
        if ((unsigned char)p[0] == 0xe2 && (unsigned char)p[1] == 0x80 &&
            (unsigned char)p[2] >= 0x80 && (unsigned char)p[2] <= 0x8a) {
            p += 3; continue;
        }
        int saltato = 0;
        for (int i = 0; spazi_unicode[i]; i++) {
            size_t n = strlen(spazi_unicode[i]);
            if (strncmp(p, spazi_unicode[i], n) == 0) { p += n; saltato = 1; break; }
        }
        if (!saltato) return p;
    }
}
DANTE_RUNTIME int dante_parola_numero(const char** p, const char* parola) {
    size_t i = 0;
    while (parola[i]) {
        if (tolower((unsigned char)(*p)[i]) != parola[i]) return 0;
        i++;
    }
    *p += i;
    return 1;
}
/* Grammatica di numero(), identica all'interprete: spazi ai bordi,
   segno facoltativo, decimale (cifre con punto/esponente facoltativi)
   oppure inf/Infinity. "nan", esadecimali e separatori sono errori. */
/* 1 se il testo è un numero valido (grammatica sopra), con il valore
   in *valore; condivisa da numero() (fatale) e numero_da_testo (esito) */
DANTE_RUNTIME int dante_analizza_numero(const char* testo, double* valore) {
    const char* s = dante_salta_spazi_numero(testo);
    const char* p = s;
    if (*p == '+' || *p == '-') p++;
    const char* q = p;
    int valido;
    if (dante_parola_numero(&q, "infinity") || dante_parola_numero(&q, "inf")) {
        valido = 1;
    } else {
        int cifre = 0;
        while (isdigit((unsigned char)*q)) { q++; cifre++; }
        if (*q == '.') {
            q++;
            while (isdigit((unsigned char)*q)) { q++; cifre++; }
        }
        valido = cifre > 0;
        if (valido && (*q == 'e' || *q == 'E')) {
            const char* e = q + 1;
            if (*e == '+' || *e == '-') e++;
            int cifre_esponente = 0;
            while (isdigit((unsigned char)*e)) { e++; cifre_esponente++; }
            if (cifre_esponente) q = e; else valido = 0;
        }
    }
    if (valido) q = dante_salta_spazi_numero(q);
    if (!valido || *q) return 0;
    *valore = strtod(s, NULL);
    return 1;
}
DANTE_RUNTIME DanteValore dante_converti_numero(DanteValore x, const char* file,
                                                int riga, int colonna) {
    if (x.tipo == DANTE_NUMERO) return x;
    double valore;
    if (!dante_analizza_numero(x.v.oggetto->v.testo, &valore)) {
        dante_prefisso_errore(file, riga, colonna);
        fprintf(stderr, "\"%s\" non è un numero valido\n", x.v.oggetto->v.testo);
        dante_uscita_errore();
    }
    return dante_numero(valore);
}
DANTE_RUNTIME DanteValore dante_numero_esito(DanteValore testo) {
    double valore;
    if (dante_analizza_numero(testo.v.oggetto->v.testo, &valore))
        return dante_esito_successo(dante_numero(valore));
    size_t n = strlen(testo.v.oggetto->v.testo) + 32;
    char* buffer = (char*)dante_alloc(n);
    snprintf(buffer, n, "\"%s\" non è un numero valido", testo.v.oggetto->v.testo);
    DanteValore messaggio = dante_testo_prendi(buffer);
    DanteValore r = dante_esito_errore(messaggio);
    dante_rilascia(messaggio);
    return r;
}
DANTE_RUNTIME DanteValore dante_converti_testo(DanteValore x) {
    if (x.tipo == DANTE_TESTO) return dante_ritieni(x);
    if (x.tipo == DANTE_BOOLEANO)
        return dante_testo_copia(x.v.booleano ? "vero" : "falso");
    return dante_testo_prendi(dante_formatta_numero(x.v.numero));
}
DANTE_RUNTIME DanteValore dante_casuale(DanteValore min, DanteValore max, const char* file,
                                        int riga, int colonna) {
    double a = min.v.numero, b = max.v.numero;
    /* isfinite: floor(inf) == inf passerebbe; anche l'intervallo deve
       restare finito (casuale(-1e308, 1e308) traboccherebbe a inf/NaN) */
    if (!isfinite(a) || !isfinite(b) || !(a == floor(a)) || !(b == floor(b)) ||
        a > b || !isfinite(b - a + 1)) {
        char* sa = dante_formatta_numero(a); char* sb = dante_formatta_numero(b);
        dante_prefisso_errore(file, riga, colonna);
        fprintf(stderr, "casuale() vuole due numeri interi con minimo <= massimo, non %s e %s\n",
                sa, sb);
        dante_libera(sa); dante_libera(sb);
        dante_uscita_errore();
    }
    double intervallo = b - a + 1;
    double r = intervallo <= 2147483647.0
        ? (double)(rand() % (long)intervallo)
        : floor(((double)rand() / ((double)RAND_MAX + 1.0)) * intervallo);
    return dante_numero(a + r);
}
/* Come Math.round dell'interprete: metà verso +infinito, NaN/infiniti
   invariati e segno dello zero conservato (arrotonda(-0.5) è -0,
   osservabile con potenza(x, -1) = -Infinity). */
DANTE_RUNTIME DanteValore dante_arrotonda(DanteValore x) {
    double v = x.v.numero;
    if (!isfinite(v) || v == 0) return dante_numero(v);
    double f = floor(v);
    double r = v - f >= 0.5 ? f + 1 : f;
    return dante_numero(r == 0 && v < 0 ? -0.0 : r);
}
DANTE_RUNTIME DanteValore dante_chiedi(const char* domanda) {
    if (domanda[0]) { printf("%s ", domanda); fflush(stdout); }
    size_t capacita = 128, lunghezza = 0;
    char* r = (char*)dante_alloc(capacita);
    int c;
    while ((c = getchar()) != EOF && c != '\n') {
        if (lunghezza + 1 >= capacita) {
            capacita *= 2;
            r = (char*)dante_rialloca(r, capacita);
        }
        r[lunghezza++] = (char)c;
    }
    if (lunghezza && r[lunghezza - 1] == '\r') lunghezza--;
    char* pulito = dante_testo_sanitizzato((const unsigned char*)r, lunghezza);
    dante_libera(r);
    return dante_testo_prendi(pulito);
}
/* --- libreria standard (0.8): primitive _nome, avvolte dai moduli in libreria/.
   Stessa semantica dell'interprete; gli errori di file sono esito. --- */
DANTE_RUNTIME DanteValore dante_testo_da(const char* s, size_t lunghezza) {
    char* buffer = (char*)dante_alloc(lunghezza + 1);
    memcpy(buffer, s, lunghezza); buffer[lunghezza] = '\0';
    return dante_testo_prendi(buffer);
}
DANTE_RUNTIME DanteValore dante_esito_errore_file(const char* prima, const char* percorso) {
    size_t n = strlen(prima) + strlen(percorso) + 2;
    char* buffer = (char*)dante_alloc(n);
    snprintf(buffer, n, "%s%s\"", prima, percorso);
    DanteValore messaggio = dante_testo_prendi(buffer);
    DanteValore r = dante_esito_errore(messaggio);
    dante_rilascia(messaggio);
    return r;
}
DANTE_RUNTIME DanteValore dante_esito_vero(void) {
    return dante_esito_successo(dante_booleano(1));
}
#ifdef _WIN32
/* Conversioni UTF-8 <-> wide per le API Win32: buffer da dante_alloc,
   da liberare con dante_libera; NULL se la conversione fallisce. Il
   testo Dante e' UTF-8 valido, quindi MB_ERR_INVALID_CHARS non scatta
   per i nomi scritti nel programma. */
DANTE_RUNTIME wchar_t* dante_win_wide_da_utf8(const char* testo) {
    int quanti = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS,
                                     testo, -1, NULL, 0);
    if (quanti <= 0) return NULL;
    wchar_t* r = (wchar_t*)dante_alloc_array((size_t)quanti, sizeof(wchar_t));
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS,
                             testo, -1, r, quanti)) {
        dante_libera(r);
        return NULL;
    }
    return r;
}
DANTE_RUNTIME char* dante_win_utf8_da_wide(const wchar_t* testo) {
    int quanti = WideCharToMultiByte(CP_UTF8, 0, testo, -1, NULL, 0, NULL, NULL);
    if (quanti <= 0) return NULL;
    char* r = (char*)dante_alloc((size_t)quanti);
    if (!WideCharToMultiByte(CP_UTF8, 0, testo, -1, r, quanti, NULL, NULL)) {
        dante_libera(r);
        return NULL;
    }
    return r;
}
/* Percorso wide per le API file: oltre ~240 caratteri un percorso
   assoluto (disco X:\... o UNC \\server\...) riceve il prefisso
   \\?\ (\\?\UNC\ per UNC), cosi' il limite MAX_PATH (260) non
   blocca percorsi lunghi validi. Solo sopra soglia e solo senza
   componenti "."/"..": con \\?\ Win32 non normalizza (niente
   risoluzione di ./.., barre "/" non convertite), quindi sotto
   soglia e con ./.. resta il percorso normale di sempre; le barre
   "/" diventano "\" nel percorso prefissato. Percorsi relativi e
   "X:" (cartella corrente del disco) restano normali: \\?\ vuole
   un percorso assoluto. Limite residuo dichiarato in docs/LIMITI.md:
   relativo lungo o assoluto lungo con ./.. puo' ancora fallire. */
DANTE_RUNTIME wchar_t* dante_win_percorso_wide(const char* percorso) {
    wchar_t* w = dante_win_wide_da_utf8(percorso);
    if (!w) return NULL;
    size_t lunghezza = wcslen(w);
    if (lunghezza < 240) return w;
    int disco = lunghezza >= 3 &&
        ((w[0] >= L'A' && w[0] <= L'Z') || (w[0] >= L'a' && w[0] <= L'z')) &&
        w[1] == L':' && (w[2] == L'\\' || w[2] == L'/');
    int unc = lunghezza >= 3 &&
        (w[0] == L'\\' || w[0] == L'/') &&
        (w[1] == L'\\' || w[1] == L'/') && w[2] != L'?' && w[2] != L'.';
    if (!disco && !unc) return w;
    size_t inizio_segmento = 0;
    for (size_t i = 0; i <= lunghezza; i++) {
        if (i == lunghezza || w[i] == L'\\' || w[i] == L'/') {
            size_t n = i - inizio_segmento;
            if ((n == 1 && w[inizio_segmento] == L'.') ||
                (n == 2 && w[inizio_segmento] == L'.' &&
                 w[inizio_segmento + 1] == L'.'))
                return w;
            inizio_segmento = i + 1;
        }
    }
    const wchar_t* prefisso = disco ? L"\\\\?\\" : L"\\\\?\\UNC\\";
    size_t inizio = unc ? 2 : 0;
    wchar_t* r = (wchar_t*)dante_alloc_array(
        wcslen(prefisso) + lunghezza - inizio + 1, sizeof(wchar_t));
    wcscpy(r, prefisso);
    wcscat(r, w + inizio);
    for (wchar_t* q = r; *q; q++) if (*q == L'/') *q = L'\\';
    dante_libera(w);
    return r;
}
#endif
/* Apertura file: su Windows percorso wide (nomi Unicode veri, non
   codepage ANSI), altrove fopen. modo e' "rb"/"ab" in entrambi. */
DANTE_RUNTIME FILE* dante_apri_file(const char* percorso, const char* modo) {
#ifdef _WIN32
    wchar_t* percorso_w = dante_win_percorso_wide(percorso);
    wchar_t* modo_w = dante_win_wide_da_utf8(modo);
    FILE* f = (percorso_w && modo_w) ? _wfopen(percorso_w, modo_w) : NULL;
    dante_libera(percorso_w);
    dante_libera(modo_w);
    return f;
#else
    return fopen(percorso, modo);
#endif
}

DANTE_RUNTIME DanteValore dante_leggi_file(DanteValore percorso) {
    const char* p = percorso.v.oggetto->v.testo;
    FILE* f = dante_apri_file(p, "rb");
    if (!f) return dante_esito_errore_file("non riesco a leggere il file \"", p);
    size_t capacita = 4096, lunghezza = 0;
    char* buffer = (char*)dante_alloc(capacita);
    for (;;) {
        if (lunghezza + 2048 >= capacita) {
            capacita *= 2;
            buffer = (char*)dante_rialloca(buffer, capacita);
        }
        size_t letti = fread(buffer + lunghezza, 1, 2048, f);
        lunghezza += letti;
        if (letti < 2048) break;
    }
    int errore_lettura = ferror(f);
    fclose(f);
    if (errore_lettura) {
        dante_libera(buffer);
        return dante_esito_errore_file("non riesco a leggere il file \"", p);
    }
    char* pulito = dante_testo_sanitizzato(
        (const unsigned char*)buffer, lunghezza);
    dante_libera(buffer);
    DanteValore testo = dante_testo_prendi(pulito);
    DanteValore r = dante_esito_successo(testo);
    dante_rilascia(testo);
    return r;
}
DANTE_RUNTIME DanteValore dante_scrivi_file_modo(DanteValore percorso,
                                                  DanteValore contenuto,
                                                  const char* modo,
                                                  const char* prima) {
    const char* p = percorso.v.oggetto->v.testo;
    const char* c = contenuto.v.oggetto->v.testo;
    FILE* f = dante_apri_file(p, modo);
    if (!f) return dante_esito_errore_file(prima, p);
    size_t n = strlen(c);
    int ok = fwrite(c, 1, n, f) == n;
    if (fclose(f) != 0) ok = 0;
    return ok ? dante_esito_vero() : dante_esito_errore_file(prima, p);
}
DANTE_RUNTIME DanteValore dante_scrivi_file(DanteValore percorso, DanteValore contenuto) {
    return dante_scrivi_file_modo(percorso, contenuto, "wb",
                                  "non riesco a scrivere il file \"");
}
DANTE_RUNTIME DanteValore dante_aggiungi_a_file(DanteValore percorso, DanteValore contenuto) {
    return dante_scrivi_file_modo(percorso, contenuto, "ab",
                                  "non riesco ad aggiungere al file \"");
}
DANTE_RUNTIME DanteValore dante_esiste(DanteValore percorso) {
#ifdef _WIN32
    wchar_t* w = dante_win_percorso_wide(percorso.v.oggetto->v.testo);
    int esiste = w && GetFileAttributesW(w) != INVALID_FILE_ATTRIBUTES;
    dante_libera(w);
    return dante_booleano(esiste);
#else
    struct stat st;
    return dante_booleano(stat(percorso.v.oggetto->v.testo, &st) == 0);
#endif
}
DANTE_RUNTIME int dante_confronta_nomi(const void* a, const void* b) {
    return strcmp(*(char* const*)a, *(char* const*)b);
}
DANTE_RUNTIME DanteValore dante_elenca_cartella(DanteValore percorso) {
    const char* p = percorso.v.oggetto->v.testo;
    char** nomi = NULL; size_t quanti = 0, capacita = 0;
#ifdef _WIN32
    if (!p[0])
        return dante_esito_errore_file("non riesco a elencare la cartella \"", p);
    wchar_t* cartella = dante_win_percorso_wide(p);
    if (!cartella)
        return dante_esito_errore_file("non riesco a elencare la cartella \"", p);
    size_t lunghezza = wcslen(cartella);
    int con_barra = lunghezza &&
        (cartella[lunghezza - 1] == L'\\' || cartella[lunghezza - 1] == L'/');
    /* "C:" e' la cartella corrente del disco C, non la radice:
       il modello e' "C:*" (con la barra diventerebbe "C:\*"). */
    int solo_disco = lunghezza == 2 && cartella[1] == L':';
    wchar_t* modello = (wchar_t*)dante_alloc_array(lunghezza + 3, sizeof(wchar_t));
    wcscpy(modello, cartella);
    wcscat(modello, con_barra || solo_disco ? L"*" : L"\\*");
    WIN32_FIND_DATAW voce;
    HANDLE ricerca = FindFirstFileW(modello, &voce);
    dante_libera(modello);
    if (ricerca == INVALID_HANDLE_VALUE) {
        DWORD errore = GetLastError();
        /* cartella esistente ma vuota (tipico: radice "C:\"):
           FindFirstFileW fallisce con ERROR_FILE_NOT_FOUND invece
           di restituire "."/"..": e' successo con lista vuota,
           come readdir su POSIX. Se la cartella non esiste (o e'
           un file) resta l'esito di errore. */
        DWORD attributi = GetFileAttributesW(cartella);
        int cartella_esiste = attributi != INVALID_FILE_ATTRIBUTES &&
            (attributi & FILE_ATTRIBUTE_DIRECTORY);
        dante_libera(cartella);
        if (errore == ERROR_FILE_NOT_FOUND && cartella_esiste) {
            DanteValore lista = dante_lista_vuota();
            DanteValore r = dante_esito_successo(lista);
            dante_rilascia(lista);
            return r;
        }
        return dante_esito_errore_file("non riesco a elencare la cartella \"", p);
    }
    dante_libera(cartella);
    for (;;) {
        if (wcscmp(voce.cFileName, L".") != 0 &&
            wcscmp(voce.cFileName, L"..") != 0) {
            char* utf8 = dante_win_utf8_da_wide(voce.cFileName);
            if (quanti == capacita) {
                capacita = capacita ? capacita * 2 : 16;
                nomi = (char**)dante_rialloca_array(nomi, capacita, sizeof(char*));
            }
            /* nome non convertibile: U+FFFD, mai saltato in silenzio
               (stessa regola dei confini di input) */
            nomi[quanti] = utf8
                ? dante_testo_sanitizzato(
                      (const unsigned char*)utf8, strlen(utf8))
                : dante_testo_sanitizzato(
                      (const unsigned char*)"\xef\xbf\xbd", 3);
            dante_libera(utf8);
            quanti++;
        }
        if (!FindNextFileW(ricerca, &voce)) break;
    }
    DWORD errore_fine = GetLastError();
    FindClose(ricerca);
    if (errore_fine != ERROR_NO_MORE_FILES) {
        /* errore a meta' elenco: esito di errore, non lista parziale */
        for (size_t i = 0; i < quanti; i++) dante_libera(nomi[i]);
        dante_libera(nomi);
        return dante_esito_errore_file("non riesco a elencare la cartella \"", p);
    }
#else
    DIR* d = opendir(p);
    if (!d) return dante_esito_errore_file("non riesco a elencare la cartella \"", p);
    struct dirent* voce;
    while ((voce = readdir(d)) != NULL) {
        if (strcmp(voce->d_name, ".") == 0 || strcmp(voce->d_name, "..") == 0) continue;
        if (quanti == capacita) {
            capacita = capacita ? capacita * 2 : 16;
            nomi = (char**)dante_rialloca_array(nomi, capacita, sizeof(char*));
        }
        nomi[quanti] = dante_testo_sanitizzato(
            (const unsigned char*)voce->d_name, strlen(voce->d_name));
        quanti++;
    }
    closedir(d);
#endif
    if (quanti > 1) qsort(nomi, quanti, sizeof(char*), dante_confronta_nomi);
    DanteValore lista = dante_lista_vuota();
    for (size_t i = 0; i < quanti; i++) {
        DanteValore nome = dante_testo_prendi(nomi[i]);
        dante_lista_aggiungi_interno(lista.v.oggetto, nome);
        dante_rilascia(nome);
    }
    dante_libera(nomi);
    DanteValore r = dante_esito_successo(lista);
    dante_rilascia(lista);
    return r;
}
DANTE_RUNTIME DanteValore dante_crea_cartella(DanteValore percorso) {
    const char* p = percorso.v.oggetto->v.testo;
#ifdef _WIN32
    wchar_t* w = dante_win_percorso_wide(p);
    if (!w) return dante_esito_errore_file("non riesco a creare la cartella \"", p);
    DWORD attributi = GetFileAttributesW(w);
    int ok = attributi != INVALID_FILE_ATTRIBUTES &&
        (attributi & FILE_ATTRIBUTE_DIRECTORY);
    if (!ok && CreateDirectoryW(w, NULL)) ok = 1;
    if (!ok && GetLastError() == ERROR_ALREADY_EXISTS) {
        /* esistente = successo solo se e' una cartella, come POSIX */
        attributi = GetFileAttributesW(w);
        ok = attributi != INVALID_FILE_ATTRIBUTES &&
            (attributi & FILE_ATTRIBUTE_DIRECTORY);
    }
    dante_libera(w);
    if (ok) return dante_esito_vero();
    return dante_esito_errore_file("non riesco a creare la cartella \"", p);
#else
    struct stat st;
    if (stat(p, &st) == 0 && S_ISDIR(st.st_mode)) return dante_esito_vero();
    if (mkdir(p, 0777) == 0) return dante_esito_vero();
    return dante_esito_errore_file("non riesco a creare la cartella \"", p);
#endif
}
DANTE_RUNTIME DanteValore dante_rimuovi_file(DanteValore percorso) {
    const char* p = percorso.v.oggetto->v.testo;
    /* unlink/DeleteFileW, non remove(): remove() cancella anche le
       cartelle vuote; rimuovi_file deve fallire sulle directory (come
       l'interprete) e rimuovere solo il collegamento se p è un symlink */
#ifdef _WIN32
    wchar_t* w = dante_win_percorso_wide(p);
    int ok = w && DeleteFileW(w);
    dante_libera(w);
    if (ok) return dante_esito_vero();
#else
    if (unlink(p) == 0) return dante_esito_vero();
#endif
    return dante_esito_errore_file("non riesco a rimuovere il file \"", p);
}
DANTE_RUNTIME DanteValore dante_cambia_caso(DanteValore testo, int maiuscolo) {
    const char* s = testo.v.oggetto->v.testo;
    size_t capacita = strlen(s) + 8, lunghezza = 0;
    char* r = (char*)dante_alloc(capacita);
    const char* p = s;
    while (*p) {
        const char* inizio = p;
        unsigned long cp = dante_prossimo_carattere(&p);
        unsigned long nuovo = cp;
        if (maiuscolo) {
            if (cp >= 0x61 && cp <= 0x7a) nuovo = cp - 32;
            else if ((cp >= 0xe0 && cp <= 0xf6) || (cp >= 0xf8 && cp <= 0xfe)) nuovo = cp - 32;
            else if (cp == 0xff) nuovo = 0x178;
        } else {
            if (cp >= 0x41 && cp <= 0x5a) nuovo = cp + 32;
            else if ((cp >= 0xc0 && cp <= 0xd6) || (cp >= 0xd8 && cp <= 0xde)) nuovo = cp + 32;
            else if (cp == 0x178) nuovo = 0xff;
        }
        char codifica[4]; size_t n;
        if (nuovo == cp) {
            n = (size_t)(p - inizio);
            memcpy(codifica, inizio, n);
        } else if (nuovo < 0x80) {
            codifica[0] = (char)nuovo; n = 1;
        } else if (nuovo < 0x800) {
            codifica[0] = (char)(0xc0 | (nuovo >> 6));
            codifica[1] = (char)(0x80 | (nuovo & 0x3f)); n = 2;
        } else {
            codifica[0] = (char)(0xe0 | (nuovo >> 12));
            codifica[1] = (char)(0x80 | ((nuovo >> 6) & 0x3f));
            codifica[2] = (char)(0x80 | (nuovo & 0x3f)); n = 3;
        }
        if (lunghezza + n + 1 > capacita) {
            capacita = (lunghezza + n + 1) * 2;
            r = (char*)dante_rialloca(r, capacita);
        }
        memcpy(r + lunghezza, codifica, n);
        lunghezza += n;
    }
    r[lunghezza] = '\0';
    return dante_testo_prendi(r);
}
DANTE_RUNTIME DanteValore dante_maiuscolo(DanteValore testo) {
    return dante_cambia_caso(testo, 1);
}
DANTE_RUNTIME DanteValore dante_minuscolo(DanteValore testo) {
    return dante_cambia_caso(testo, 0);
}
DANTE_RUNTIME DanteValore dante_taglia_spazi(DanteValore testo) {
    const char* s = testo.v.oggetto->v.testo;
    while (*s == ' ' || *s == '\t' || *s == '\r' || *s == '\n') s++;
    size_t n = strlen(s);
    while (n && (s[n - 1] == ' ' || s[n - 1] == '\t' || s[n - 1] == '\r' || s[n - 1] == '\n')) n--;
    return dante_testo_da(s, n);
}
DANTE_RUNTIME DanteValore dante_dividi_testo(DanteValore testo, DanteValore separatore,
                                              const char* file, int riga, int colonna) {
    const char* s = testo.v.oggetto->v.testo;
    const char* sep = separatore.v.oggetto->v.testo;
    if (!sep[0]) dante_errore(file, riga, colonna, "dividi() vuole un separatore non vuoto");
    DanteValore lista = dante_lista_vuota();
    size_t nsep = strlen(sep);
    const char* inizio = s;
    for (;;) {
        const char* trovato = strstr(inizio, sep);
        DanteValore pezzo = dante_testo_da(inizio,
            trovato ? (size_t)(trovato - inizio) : strlen(inizio));
        dante_lista_aggiungi_interno(lista.v.oggetto, pezzo);
        dante_rilascia(pezzo);
        if (!trovato) break;
        inizio = trovato + nsep;
    }
    return lista;
}
DANTE_RUNTIME DanteValore dante_unisci(DanteValore lista, DanteValore separatore) {
    DanteOggetto* o = lista.v.oggetto;
    const char* sep = separatore.v.oggetto->v.testo;
    /* copia con offset: strcat in ciclo rescansiona il risultato a ogni
       pezzo (O(n^2) sulla lunghezza totale, visto dal benchmark B8) */
    size_t lunghezza_sep = strlen(sep);
    size_t totale = 1;
    for (size_t i = 0; i < o->v.lista.lunghezza; i++)
        totale += strlen(o->v.lista.elementi[i].v.oggetto->v.testo) +
                  (i ? lunghezza_sep : 0);
    char* r = (char*)dante_alloc(totale);
    size_t pos = 0;
    for (size_t i = 0; i < o->v.lista.lunghezza; i++) {
        if (i) { memcpy(r + pos, sep, lunghezza_sep); pos += lunghezza_sep; }
        const char* pezzo = o->v.lista.elementi[i].v.oggetto->v.testo;
        size_t lunghezza_pezzo = strlen(pezzo);
        memcpy(r + pos, pezzo, lunghezza_pezzo);
        pos += lunghezza_pezzo;
    }
    r[pos] = '\0';
    return dante_testo_prendi(r);
}
DANTE_RUNTIME DanteValore dante_contiene_testo(DanteValore testo, DanteValore pezzo) {
    return dante_booleano(strstr(testo.v.oggetto->v.testo,
                                 pezzo.v.oggetto->v.testo) != NULL);
}
DANTE_RUNTIME DanteValore dante_inizia_con(DanteValore testo, DanteValore prefisso) {
    const char* s = testo.v.oggetto->v.testo;
    const char* p = prefisso.v.oggetto->v.testo;
    return dante_booleano(strncmp(s, p, strlen(p)) == 0);
}
DANTE_RUNTIME DanteValore dante_finisce_con(DanteValore testo, DanteValore suffisso) {
    const char* s = testo.v.oggetto->v.testo;
    const char* p = suffisso.v.oggetto->v.testo;
    size_t ns = strlen(s), np = strlen(p);
    return dante_booleano(ns >= np && strcmp(s + ns - np, p) == 0);
}
DANTE_RUNTIME DanteValore dante_sostituisci(DanteValore testo, DanteValore vecchio,
                                             DanteValore nuovo) {
    const char* s = testo.v.oggetto->v.testo;
    const char* v = vecchio.v.oggetto->v.testo;
    const char* n = nuovo.v.oggetto->v.testo;
    if (!v[0]) return dante_ritieni(testo);
    size_t capacita = strlen(s) + 16, lunghezza = 0, nv = strlen(v), nn = strlen(n);
    char* r = (char*)dante_alloc(capacita);
    const char* p = s;
    for (;;) {
        const char* trovato = strstr(p, v);
        size_t pezzo = trovato ? (size_t)(trovato - p) : strlen(p);
        size_t serve = lunghezza + pezzo + (trovato ? nn : 0) + 1;
        if (serve > capacita) {
            capacita = serve * 2;
            r = (char*)dante_rialloca(r, capacita);
        }
        memcpy(r + lunghezza, p, pezzo); lunghezza += pezzo;
        if (!trovato) break;
        memcpy(r + lunghezza, n, nn); lunghezza += nn;
        p = trovato + nv;
    }
    r[lunghezza] = '\0';
    return dante_testo_prendi(r);
}
DANTE_RUNTIME DanteValore dante_radice(DanteValore x) { return dante_numero(sqrt(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_assoluto(DanteValore x) { return dante_numero(fabs(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_pavimento(DanteValore x) { return dante_numero(floor(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_soffitto(DanteValore x) { return dante_numero(ceil(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_seno(DanteValore x) { return dante_numero(sin(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_coseno(DanteValore x) { return dante_numero(cos(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_potenza(DanteValore a, DanteValore b) {
    return dante_numero(pow(a.v.numero, b.v.numero));
}
/* Come Math.min/Math.max dell'interprete: NaN si propaga e tra -0 e
   +0 il minimo è -0, il massimo è +0, in qualunque ordine. */
DANTE_RUNTIME DanteValore dante_minimo(DanteValore a, DanteValore b) {
    double x = a.v.numero, y = b.v.numero;
    if (isnan(x) || isnan(y)) return dante_numero(NAN);
    if (x == 0 && y == 0)
        return dante_numero(signbit(x) || signbit(y) ? -0.0 : 0.0);
    return dante_numero(x < y ? x : y);
}
DANTE_RUNTIME DanteValore dante_massimo(DanteValore a, DanteValore b) {
    double x = a.v.numero, y = b.v.numero;
    if (isnan(x) || isnan(y)) return dante_numero(NAN);
    if (x == 0 && y == 0)
        return dante_numero(signbit(x) && signbit(y) ? -0.0 : 0.0);
    return dante_numero(x > y ? x : y);
}
DANTE_RUNTIME DanteValore dante_ora(void) { return dante_numero((double)time(NULL)); }
DANTE_RUNTIME DanteValore dante_ora_ms(void) {
#ifdef _WIN32
    /* FILETIME: unita' da 100 ns dal 1601-01-01; 116444736000000000 e'
       lo scarto dall'epoca Unix nelle stesse unita' */
    FILETIME ft;
    GetSystemTimeAsFileTime(&ft);
    /* con segno: con l'orologio prima del 1970 la sottrazione senza
       segno traboccava a un numero enorme invece di un ms negativo
       (l'interprete Date.now() e' negativo). Divisione per difetto,
       come il ramo POSIX. */
    long long cento_ns = (long long)(
        ((unsigned long long)ft.dwHighDateTime << 32) | ft.dwLowDateTime);
    long long scarto = cento_ns - 116444736000000000LL;
    long long ms = scarto >= 0 ? scarto / 10000LL
                               : -((-scarto + 9999LL) / 10000LL);
    return dante_numero((double)ms);
#else
    struct timespec adesso;
    clock_gettime(CLOCK_REALTIME, &adesso);
    return dante_numero((double)adesso.tv_sec * 1000.0 +
                        (double)(adesso.tv_nsec / 1000000));
#endif
}
DANTE_RUNTIME DanteValore dante_logaritmo(DanteValore x) { return dante_numero(log(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_tangente(DanteValore x) { return dante_numero(tan(x.v.numero)); }
DANTE_RUNTIME DanteValore dante_codice_carattere(DanteValore testo,
                                                 const char* file, int riga,
                                                 int colonna) {
    const char* p = testo.v.oggetto->v.testo;
    if (!*p)
        dante_errore(file, riga, colonna,
                     "codice_carattere() vuole un testo non vuoto");
    return dante_numero((double)dante_prossimo_carattere(&p));
}
DANTE_RUNTIME DanteValore dante_carattere_da_codice(DanteValore codice) {
    double c = codice.v.numero;
    /* NUL (0) escluso: il testo Dante non lo contiene; surrogati
       D800-DFFF non sono codepoint Unicode validi (come interprete) */
    if (!isfinite(c) || c != floor(c) || c < 1 || c > 0x10FFFF ||
        (c >= 0xD800 && c <= 0xDFFF)) {
        char* sc = dante_formatta_numero(c);
        size_t n = strlen(sc) + 32;
        char* buffer = (char*)dante_alloc(n);
        snprintf(buffer, n, "codice carattere non valido: %s", sc);
        dante_libera(sc);
        DanteValore messaggio = dante_testo_prendi(buffer);
        DanteValore r = dante_esito_errore(messaggio);
        dante_rilascia(messaggio);
        return r;
    }
    unsigned long cp = (unsigned long)c;
    char* r = (char*)dante_alloc(5);
    if (cp < 0x80) {
        r[0] = (char)cp; r[1] = '\0';
    } else if (cp < 0x800) {
        r[0] = (char)(0xc0 | (cp >> 6));
        r[1] = (char)(0x80 | (cp & 0x3f)); r[2] = '\0';
    } else if (cp < 0x10000) {
        r[0] = (char)(0xe0 | (cp >> 12));
        r[1] = (char)(0x80 | ((cp >> 6) & 0x3f));
        r[2] = (char)(0x80 | (cp & 0x3f)); r[3] = '\0';
    } else {
        r[0] = (char)(0xf0 | (cp >> 18));
        r[1] = (char)(0x80 | ((cp >> 12) & 0x3f));
        r[2] = (char)(0x80 | ((cp >> 6) & 0x3f));
        r[3] = (char)(0x80 | (cp & 0x3f)); r[4] = '\0';
    }
    DanteValore carattere = dante_testo_prendi(r);
    DanteValore esito = dante_esito_successo(carattere);
    dante_rilascia(carattere);
    return esito;
}
DANTE_RUNTIME DanteValore dante_aspetta(DanteValore secondi, const char* file,
                                        int riga, int colonna) {
    double s = secondi.v.numero;
    /* +Infinity è un errore (come l'interprete): aspettare per sempre
       non è un'attesa. NaN e valori <= 0 non aspettano, in entrambi. */
    if (isinf(s) && s > 0)
        dante_errore(file, riga, colonna,
                     "aspetta() vuole un numero di secondi finito, non Infinity");
    if (s > 0 && !isnan(s)) {
        /* clamp prima dei cast: 1e30 in time_t/clock_t è UB
           (float-cast-overflow); oltre ~31 anni l'attesa è comunque
           effettivamente infinita, e l'interprete clampa uguale */
        if (s > 1000000000.0) s = 1000000000.0;
#ifdef _WIN32
        /* Sleep a pezzi di un giorno: il clamp a 1e9 secondi supera i
           millisecondi di un DWORD, e niente busy-wait */
        double millisecondi = s * 1000.0;
        while (millisecondi > 0) {
            DWORD pezzo = millisecondi > 86400000.0
                ? 86400000UL : (DWORD)(millisecondi + 0.5);
            if (pezzo == 0) pezzo = 1;
            Sleep(pezzo);
            millisecondi -= (double)pezzo;
        }
#else
        struct timespec attesa;
        attesa.tv_sec = (time_t)s;
        attesa.tv_nsec = (long)((s - (double)attesa.tv_sec) * 1000000000.0);
        if (attesa.tv_nsec >= 1000000000L) { attesa.tv_sec++; attesa.tv_nsec -= 1000000000L; }
        if (attesa.tv_nsec < 0) attesa.tv_nsec = 0;
        nanosleep(&attesa, NULL);
#endif
    }
    return dante_niente();
}
DANTE_RUNTIME DanteValore dante_inverti(DanteValore lista) {
    DanteOggetto* o = lista.v.oggetto;
    DanteValore r = dante_lista_vuota();
    for (size_t i = o->v.lista.lunghezza; i > 0; i--)
        dante_lista_aggiungi_interno(r.v.oggetto, o->v.lista.elementi[i - 1]);
    return r;
}
/* Ordine di ordina: crescente, NaN per ultimo (NaN contro NaN e' pari,
   come nell'interprete); -0 e +0 sono pari, l'infinito ordina ai bordi. */
DANTE_RUNTIME int dante_confronta_elementi(DanteValore a, DanteValore b) {
    if (a.tipo == DANTE_TESTO)
        return dante_confronta_testi(a.v.oggetto->v.testo, b.v.oggetto->v.testo);
    if (isnan(a.v.numero)) return isnan(b.v.numero) ? 0 : 1;
    if (isnan(b.v.numero)) return -1;
    return a.v.numero < b.v.numero ? -1 : a.v.numero > b.v.numero ? 1 : 0;
}
/* Merge sort iterativo (bottom-up) stabile, O(n log n) (B8; prima era
   insertion sort O(n^2), stabile anche lui): a parita' si prende dalla
   meta' sinistra, cosi' gli elementi pari (anche -0/+0 e NaN tra loro)
   restano nell'ordine originale, come Array.sort dell'interprete.
   Il buffer ausiliario contiene copie degli stessi DanteValore gia'
   ritenuti dalla lista risultato: si libera il buffer, non gli elementi. */
DANTE_RUNTIME DanteValore dante_ordina(DanteValore lista) {
    DanteOggetto* o = lista.v.oggetto;
    DanteValore r = dante_lista_vuota();
    for (size_t i = 0; i < o->v.lista.lunghezza; i++)
        dante_lista_aggiungi_interno(r.v.oggetto, o->v.lista.elementi[i]);
    size_t n = r.v.oggetto->v.lista.lunghezza;
    if (n < 2) return r;
    DanteValore* elementi = r.v.oggetto->v.lista.elementi;
    DanteValore* ausiliario =
        (DanteValore*)dante_alloc_array(n, sizeof(DanteValore));
    DanteValore* sorgente = elementi;
    DanteValore* destinazione = ausiliario;
    for (size_t larghezza = 1; larghezza < n;
         larghezza = larghezza > n / 2 ? n : larghezza * 2) {
        for (size_t inizio = 0; inizio < n; inizio += 2 * larghezza) {
            size_t centro = inizio + larghezza < n ? inizio + larghezza : n;
            size_t fine = inizio + 2 * larghezza < n
                              ? inizio + 2 * larghezza : n;
            size_t sx = inizio, dx = centro, k = inizio;
            while (sx < centro && dx < fine)
                destinazione[k++] =
                    dante_confronta_elementi(sorgente[sx], sorgente[dx]) <= 0
                        ? sorgente[sx++] : sorgente[dx++];
            while (sx < centro) destinazione[k++] = sorgente[sx++];
            while (dx < fine) destinazione[k++] = sorgente[dx++];
            if (fine == n) break; /* inizio += 2*larghezza puo' traboccare */
        }
        DanteValore* scambia = sorgente;
        sorgente = destinazione;
        destinazione = scambia;
    }
    if (sorgente != elementi)
        memcpy(elementi, sorgente, n * sizeof(DanteValore));
    dante_libera(ausiliario);
    return r;
}
DANTE_RUNTIME DanteValore dante_primo(DanteValore lista) {
    DanteOggetto* o = lista.v.oggetto;
    if (!o->v.lista.lunghezza) return dante_forse_assente();
    return dante_como_forse(dante_ritieni(o->v.lista.elementi[0]));
}
DANTE_RUNTIME DanteValore dante_ultimo(DanteValore lista) {
    DanteOggetto* o = lista.v.oggetto;
    if (!o->v.lista.lunghezza) return dante_forse_assente();
    return dante_como_forse(dante_ritieni(o->v.lista.elementi[o->v.lista.lunghezza - 1]));
}
/* --- std/processo.dante: argomenti, ambiente, stderr, uscita, cwd.
   Byte da argv/ambiente/cwd si decodificano come ai confini di input
   (C-09): UTF-8 invalido e NUL diventano U+FFFD, mai troncamenti. --- */
DANTE_RUNTIME DanteValore dante_argomenti(void) {
    DanteValore lista = dante_lista_vuota();
#ifdef _WIN32
    /* argv wide dalla riga di comando vera: gli argv ANSI del main
       perderebbero i caratteri fuori codepage. Se la conversione
       fallisce, ripiego sugli argv ANSI sanitizzati come byte. */
    int quanti = 0;
    wchar_t** argomenti_w = CommandLineToArgvW(GetCommandLineW(), &quanti);
    if (argomenti_w) {
        for (int i = 1; i < quanti; i++) {
            char* utf8 = dante_win_utf8_da_wide(argomenti_w[i]);
            /* conversione fallita: U+FFFD come ai confini di input,
               mai testo vuoto silenzioso */
            DanteValore testo = dante_testo_prendi(dante_testo_sanitizzato(
                (const unsigned char*)(utf8 ? utf8 : "\xef\xbf\xbd"),
                utf8 ? strlen(utf8) : 3));
            dante_libera(utf8);
            dante_lista_aggiungi_interno(lista.v.oggetto, testo);
            dante_rilascia(testo);
        }
        LocalFree(argomenti_w);
        return lista;
    }
#endif
    for (int i = 1; i < dante_argc; i++) {
        const char* a = dante_argv[i] ? dante_argv[i] : "";
        DanteValore testo = dante_testo_prendi(dante_testo_sanitizzato(
            (const unsigned char*)a, strlen(a)));
        dante_lista_aggiungi_interno(lista.v.oggetto, testo);
        dante_rilascia(testo);
    }
    return lista;
}
DANTE_RUNTIME DanteValore dante_variabile_ambiente(DanteValore nome) {
    const char* n = nome.v.oggetto->v.testo;
    /* nome vuoto o con "=": niente, senza chiamare getenv (il testo
       Dante non contiene NUL, quindi il controllo NUL e' implicito) */
    if (!n[0] || strchr(n, '=')) return dante_forse_assente();
#ifdef _WIN32
    wchar_t* nome_w = dante_win_wide_da_utf8(n);
    if (!nome_w) return dante_forse_assente();
    DWORD quanti = GetEnvironmentVariableW(nome_w, NULL, 0);
    if (quanti == 0) { /* assente (ERROR_ENVVAR_NOT_FOUND) */
        dante_libera(nome_w);
        return dante_forse_assente();
    }
    wchar_t* valore_w = NULL;
    for (int tentativo = 0; tentativo < 16; tentativo++) {
        valore_w = (wchar_t*)dante_alloc_array(quanti, sizeof(wchar_t));
        /* scritti == 0 puo' essere il valore vuoto "" (quanti == 1,
           solo il NUL) oppure un errore/cancellazione tra le due
           chiamate: si distingue con GetLastError azzerato prima. */
        SetLastError(ERROR_SUCCESS);
        DWORD scritti = GetEnvironmentVariableW(nome_w, valore_w, quanti);
        if (scritti < quanti &&
            (scritti > 0 || GetLastError() == ERROR_SUCCESS))
            break; /* valore letto, vuoto compreso */
        dante_libera(valore_w);
        valore_w = NULL;
        if (scritti == 0) break; /* sparita tra le chiamate: niente */
        quanti = scritti; /* cresciuta tra le chiamate: riprova */
    }
    dante_libera(nome_w);
    if (!valore_w) return dante_forse_assente();
    char* utf8 = dante_win_utf8_da_wide(valore_w);
    dante_libera(valore_w);
    if (!utf8) return dante_forse_assente();
    DanteValore r = dante_como_forse(dante_testo_prendi(
        dante_testo_sanitizzato((const unsigned char*)utf8, strlen(utf8))));
    dante_libera(utf8);
    return r;
#else
    const char* valore = getenv(n);
    if (!valore) return dante_forse_assente();
    return dante_como_forse(dante_testo_prendi(dante_testo_sanitizzato(
        (const unsigned char*)valore, strlen(valore))));
#endif
}
DANTE_RUNTIME DanteValore dante_scrivi_errore(DanteValore messaggio) {
    fflush(stdout); /* l'output gia' prodotto precede l'errore anche su pipe */
    fputs(messaggio.v.oggetto->v.testo, stderr);
    fputc('\n', stderr);
    fflush(stderr);
    return dante_niente();
}
DANTE_RUNTIME DanteValore dante_esci(DanteValore codice, const char* file,
                                     int riga, int colonna) {
    double v = codice.v.numero;
    if (!(v >= 0 && v <= 255 && v == floor(v))) {
        char* numero = dante_formatta_numero(v);
        dante_prefisso_errore(file, riga, colonna);
        fprintf(stderr,
                "esci() vuole un codice intero tra 0 e 255, non %s\n", numero);
        dante_libera(numero);
        dante_uscita_errore();
    }
    fflush(stdout);
    fflush(stderr);
    if (getenv("DANTE_STATISTICHE_MEMORIA"))
        fprintf(stderr, "allocazioni vive: %ld\n", dante_allocazioni_vive);
    /* i valori ancora vivi li libera il registro (o il sistema
       operativo a fine processo): esci non svolge gli scope */
    dante_pulisci_tutto();
    exit((int)v);
    return dante_niente(); /* irraggiungibile */
}
DANTE_RUNTIME DanteValore dante_cartella_corrente(const char* file,
                                                  int riga, int colonna) {
#ifdef _WIN32
    DWORD quanti = GetCurrentDirectoryW(0, NULL);
    for (int tentativo = 0; quanti > 0 && tentativo < 16; tentativo++) {
        wchar_t* w = (wchar_t*)dante_alloc_array(quanti, sizeof(wchar_t));
        DWORD scritti = GetCurrentDirectoryW(quanti, w);
        if (scritti > 0 && scritti < quanti) {
            char* utf8 = dante_win_utf8_da_wide(w);
            dante_libera(w);
            if (utf8) {
                char* pulito = dante_testo_sanitizzato(
                    (const unsigned char*)utf8, strlen(utf8));
                dante_libera(utf8);
                return dante_testo_prendi(pulito);
            }
            break;
        }
        dante_libera(w);
        if (scritti == 0) break;
        quanti = scritti; /* cresciuta tra le chiamate: riprova */
    }
    dante_errore(file, riga, colonna,
                 "non riesco a leggere la cartella corrente");
    return dante_niente(); /* irraggiungibile */
#else
    size_t capacita = 256;
    for (;;) {
        char* buffer = (char*)dante_alloc(capacita);
        if (getcwd(buffer, capacita)) {
            char* pulito = dante_testo_sanitizzato(
                (const unsigned char*)buffer, strlen(buffer));
            dante_libera(buffer);
            return dante_testo_prendi(pulito);
        }
        int errore = errno;
        dante_libera(buffer);
        if (errore != ERANGE) break;
        capacita *= 2;
    }
    dante_errore(file, riga, colonna,
                 "non riesco a leggere la cartella corrente");
    return dante_niente(); /* irraggiungibile */
#endif
}

DANTE_RUNTIME DanteValore dante_verifica(DanteValore condizione, DanteValore messaggio,
                                         const char* file, int riga, int colonna) {
    if (!condizione.v.booleano) {
        dante_prefisso_errore(file, riga, colonna);
        fprintf(stderr, "verifica fallita: %s\n", messaggio.v.oggetto->v.testo);
        dante_uscita_errore();
    }
    return dante_niente();
}
DANTE_RUNTIME void dante_controlla_profondita(const char* file, int riga, int colonna) {
    if (++dante_profondita > 1000)
        dante_errore(file, riga, colonna, "troppe chiamate annidate (oltre 1000): forse una funzione chiama se stessa senza fermarsi?");
}
`;

// Codifica iniettiva dei nomi Dante in identificatori C: "_" diventa
// "__" e ogni altro carattere non [A-Za-z0-9] diventa "_u<hex>_", così
// "aè" (a_ue8_) e "a_ue8_" (a__ue8__) restano simboli distinti e la
// decodifica è univoca. I nomi accentati italiani restano validi.
function nomeC(prefisso, nome) {
  let out = prefisso;
  for (const ch of nome) {
    if (/[A-Za-z0-9]/.test(ch)) out += ch;
    else if (ch === '_') out += '__';
    else out += `_u${ch.codePointAt(0).toString(16)}_`;
  }
  return out;
}
const tempC = (t) => t.replace('%', '');
// [file, riga, colonna] per gli errori runtime nativi: il file viene
// dallo span (modulo/libreria inclusi), con il file principale come
// ripiego; null = formato "Riga r, colonna c" come l'interprete senza file
function posizione(span, nomeFile) {
  const file = (span && span.nomeFile) || nomeFile || null;
  return [file ? JSON.stringify(file) : 'NULL',
    span ? span.riga || 1 : 1, span ? span.colonna || 1 : 1];
}
const avvolgi = (tipo) => (tipo && tipo.startsWith('forse ') ? 1 : 0);
function costanteC(istr) {
  const v = istr.valore;
  if (v === null) return istr.tipo && istr.tipo.startsWith('forse ') ? 'dante_forse_assente()' : 'dante_niente()';
  if (typeof v === 'string') return `dante_testo_copia(${JSON.stringify(v)})`;
  if (typeof v === 'boolean') return `dante_booleano(${v ? 1 : 0})`;
  if (Array.isArray(v)) return 'dante_lista_vuota()';
  if (Number.isNaN(v)) return 'dante_numero(NAN)';
  if (!Number.isFinite(v)) return `dante_numero(${v > 0 ? 'INFINITY' : '-INFINITY'})`;
  if (Object.is(v, -0)) return 'dante_numero(-0.0)';
  // sempre forma double: String(1e20) è "100000000000000000000", che in
  // C sarebbe un letterale intero fuori range (valore sbagliato in
  // silenzio); con ".0" è il double esatto, come nell'interprete
  const testo = String(v);
  return `dante_numero(${/[.eE]/.test(testo) ? testo : testo + '.0'})`;
}

// operazioni IR della libreria standard (0.8) -> funzione runtime C
const OPS_STD_C = {
  leggi_file: 'dante_leggi_file', scrivi_file: 'dante_scrivi_file',
  aggiungi_a_file: 'dante_aggiungi_a_file', esiste: 'dante_esiste',
  elenca_cartella: 'dante_elenca_cartella', crea_cartella: 'dante_crea_cartella',
  rimuovi_file: 'dante_rimuovi_file', maiuscolo: 'dante_maiuscolo',
  minuscolo: 'dante_minuscolo', taglia_spazi: 'dante_taglia_spazi',
  unisci: 'dante_unisci', contiene_testo: 'dante_contiene_testo',
  inizia_con: 'dante_inizia_con', finisce_con: 'dante_finisce_con',
  sostituisci: 'dante_sostituisci', radice: 'dante_radice',
  assoluto: 'dante_assoluto', pavimento: 'dante_pavimento',
  soffitto: 'dante_soffitto', seno: 'dante_seno', coseno: 'dante_coseno',
  potenza: 'dante_potenza', minimo: 'dante_minimo', massimo: 'dante_massimo',
  ora: 'dante_ora', ora_ms: 'dante_ora_ms', logaritmo: 'dante_logaritmo',
  tangente: 'dante_tangente', carattere_da_codice: 'dante_carattere_da_codice',
  numero_esito: 'dante_numero_esito', argomenti: 'dante_argomenti',
  variabile_ambiente: 'dante_variabile_ambiente',
  scrivi_errore: 'dante_scrivi_errore',
  inverti: 'dante_inverti',
  ordina: 'dante_ordina', primo: 'dante_primo', ultimo: 'dante_ultimo',
};

function istruzioneC(istr, pad, ctx) {
  const [file, riga, colonna] = posizione(istr.span, ctx.nomeFile);
  const ops = istr.operandi.map(tempC);
  const risultato = istr.risultato ? tempC(istr.risultato) : null;
  const decl = (expr) => `${pad}DanteValore ${risultato} DANTE_MAI_USATA = ${expr};`;
  if (OPS_STD_C[istr.op]) return decl(`${OPS_STD_C[istr.op]}(${ops.join(', ')})`);
  if (istr.op === 'verifica')
    return decl(`dante_verifica(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna})`);
  if (istr.op === 'dividi_testo')
    return decl(`dante_dividi_testo(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna})`);
  if (istr.op === 'aspetta')
    return decl(`dante_aspetta(${ops[0]}, ${file}, ${riga}, ${colonna})`);
  if (istr.op === 'esci')
    return decl(`dante_esci(${ops[0]}, ${file}, ${riga}, ${colonna})`);
  if (istr.op === 'cartella_corrente')
    return decl(`dante_cartella_corrente(${file}, ${riga}, ${colonna})`);
  if (istr.op === 'codice_carattere')
    return decl(`dante_codice_carattere(${ops[0]}, ${file}, ${riga}, ${colonna})`);
  switch (istr.op) {
    case 'costante': return decl(costanteC(istr));
    case 'leggi_variabile':
      return decl(`dante_ritieni(${istr.ambito === 'globale' ? nomeC('dg_', istr.nome) : nomeC('dv_', istr.nome)})`);
    case 'scrivi_variabile':
      return `${pad}dante_assegna_slot(&${istr.ambito === 'globale' ? nomeC('dg_', istr.nome) : nomeC('dv_', istr.nome)}, ${ops[0]});`;
    case 'somma': return decl(`dante_numero(${ops[0]}.v.numero + ${ops[1]}.v.numero)`);
    case 'sottrai': return decl(`dante_numero(${ops[0]}.v.numero - ${ops[1]}.v.numero)`);
    case 'moltiplica': return decl(`dante_numero(${ops[0]}.v.numero * ${ops[1]}.v.numero)`);
    case 'dividi': return decl(`dante_dividi(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna})`);
    case 'modulo': return decl(`dante_modulo(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna})`);
    case 'concatena': return decl(`dante_concatena(${ops[0]}, ${ops[1]})`);
    case 'uguale': return decl(`dante_booleano(dante_uguali(${ops[0]}, ${ops[1]}))`);
    case 'diverso': return decl(`dante_booleano(!dante_uguali(${ops[0]}, ${ops[1]}))`);
    case 'maggiore': case 'minore': case 'maggiore_uguale': case 'minore_uguale': {
      const segno = { maggiore: '>', minore: '<', maggiore_uguale: '>=', minore_uguale: '<=' }[istr.op];
      const confronto = istr.tipiOperandi[0] === 'testo'
        ? `dante_confronta_testi(${ops[0]}.v.oggetto->v.testo, ${ops[1]}.v.oggetto->v.testo) ${segno} 0`
        : `${ops[0]}.v.numero ${segno} ${ops[1]}.v.numero`;
      return decl(`dante_booleano(${confronto})`);
    }
    case 'nega': return decl(`dante_numero(-${ops[0]}.v.numero)`);
    case 'non': return decl(`dante_booleano(!${ops[0]}.v.booleano)`);
    case 'chiamata':
      return [
        `${pad}dante_controlla_profondita(${file}, ${riga}, ${colonna});`,
        decl(`${nomeC('df_', istr.nome)}(${ops.join(', ')})`),
        `${pad}dante_profondita--;`,
      ].join('\n');
    case 'lunghezza': return decl(`dante_numero(dante_lunghezza(${ops[0]}))`);
    case 'aggiungi': return decl(`dante_aggiungi(${ops[0]}, ${ops[1]})`);
    case 'converti_numero': return decl(`dante_converti_numero(${ops[0]}, ${file}, ${riga}, ${colonna})`);
    case 'converti_testo': return decl(`dante_converti_testo(${ops[0]})`);
    case 'formatta': return decl(`dante_formatta_valore(${ops[0]})`);
    case 'casuale': return decl(`dante_casuale(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna})`);
    case 'arrotonda': return decl(`dante_arrotonda(${ops[0]})`);
    case 'oppure': return decl(`dante_oppure(${ops[0]}, ${ops[1]})`);
    case 'chiedi': return decl(`dante_chiedi(${JSON.stringify(istr.domanda || '')})`);
    case 'lista': {
      const righe = [decl('dante_lista_vuota()')];
      for (const op of ops) righe.push(`${pad}dante_lista_aggiungi_interno(${risultato}.v.oggetto, ${op});`);
      return righe.join('\n');
    }
    case 'indice': return decl(`dante_indice(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna}, ${avvolgi(istr.tipo)})`);
    case 'imposta_indice':
      return `${pad}dante_imposta_indice(${ops[0]}, ${ops[1]}, ${ops[2]}, ${file}, ${riga}, ${colonna});`;
    case 'crea_forse': return decl(`dante_forse(${ops[0]})`);
    case 'forse_presente':
      return decl(`dante_booleano(${ops[0]}.tipo != DANTE_FORSE || ${ops[0]}.v.oggetto != NULL)`);
    case 'forse_valore': return decl(`dante_forse_valore(${ops[0]}, ${file}, ${riga}, ${colonna})`);
    case 'copia': return decl(`dante_ritieni(${ops[0]})`);
    case 'dizionario': {
      const righe = [decl('dante_dizionario_vuoto()')];
      for (let i = 0; i < ops.length; i += 2)
        righe.push(`${pad}dante_imposta_chiave(${risultato}, ${ops[i]}, ${ops[i + 1]});`);
      return righe.join('\n');
    }
    case 'chiave': return decl(`dante_chiave(${ops[0]}, ${ops[1]})`);
    case 'chiave_valore':
      return decl(`dante_chiave_valore(${ops[0]}, ${ops[1]}, ${file}, ${riga}, ${colonna}, ${avvolgi(istr.tipo)})`);
    case 'imposta_chiave':
      return `${pad}dante_imposta_chiave(${ops[0]}, ${ops[1]}, ${ops[2]});`;
    case 'chiavi': return decl(`dante_chiavi(${ops[0]})`);
    case 'caratteri': return decl(`dante_caratteri(${ops[0]})`);
    case 'contiene': return decl(`dante_contiene(${ops[0]}, ${ops[1]})`);
    case 'rimuovi': return decl(`dante_rimuovi(${ops[0]}, ${ops[1]})`);
    case 'struttura': {
      const righe = [];
      let nomi = 'NULL';
      if (istr.campi.length) {
        nomi = `dante_nomi_${risultato}`;
        righe.push(`${pad}static const char* ${nomi}[] = { ${istr.campi.map((c) => JSON.stringify(c)).join(', ')} };`);
      }
      righe.push(decl(`dante_struttura(${JSON.stringify(istr.nomeTipo)}, ${istr.campi.length}, ${nomi})`));
      ops.forEach((op, i) => righe.push(`${pad}dante_imposta_campo(${risultato}, ${i}, ${op});`));
      return righe.join('\n');
    }
    case 'campo': return decl(`dante_campo(${ops[0]}, ${istr.indiceCampo}, ${avvolgi(istr.tipo)})`);
    case 'imposta_campo':
      return `${pad}dante_imposta_campo(${ops[0]}, ${istr.indiceCampo}, ${ops[1]});`;
    case 'enumerazione': {
      const righe = [decl(
        `dante_enumerazione(${JSON.stringify(istr.nomeTipo)}, ${JSON.stringify(istr.variante)}, ${istr.indiceVariante}, ${ops.length})`)];
      ops.forEach((op, i) =>
        righe.push(`${pad}dante_imposta_valore_variante(${risultato}, ${i}, ${op});`));
      return righe.join('\n');
    }
    case 'variante_uguale':
      return decl(`dante_booleano(${ops[0]}.v.oggetto->v.enumerazione.indice == ${istr.indiceVariante})`);
    case 'variante_valore':
      return decl(`dante_variante_valore(${ops[0]}, ${istr.indiceValore}, ${avvolgi(istr.tipo)})`);
    case 'esito_successo': return decl(`dante_esito_successo(${ops[0]})`);
    case 'esito_errore': return decl(`dante_esito_errore(${ops[0]})`);
    case 'esito_riuscito':
      return decl(`dante_booleano(${ops[0]}.v.oggetto->v.contenitore.riuscito)`);
    case 'esito_valore': return decl(`dante_esito_valore(${ops[0]}, ${avvolgi(istr.tipo)})`);
    case 'esito_messaggio': return decl(`dante_esito_messaggio(${ops[0]})`);
    case 'prova': {
      // se l'esito è un errore lo restituisce subito (propagazione),
      // liberando slot locali e temporanei del blocco vivi attraverso la
      // prova (audit B1: il loro ultimo uso è dopo, irraggiungibile in
      // questo ramo); altrimenti ne estrae il valore
      const righe = [`${pad}DanteValore ${risultato} DANTE_MAI_USATA;`];
      righe.push(`${pad}if (!${ops[0]}.v.oggetto->v.contenitore.riuscito) {`);
      for (const temp of ctx.temporaneiVivi || [])
        righe.push(`${pad}    dante_rilascia(${tempC(temp)});`);
      for (const locale of ctx.locali)
        righe.push(`${pad}    dante_rilascia(${nomeC('dv_', locale.nome)});`);
      righe.push(`${pad}    return ${ops[0]};`);
      righe.push(`${pad}}`);
      righe.push(`${pad}${risultato} = dante_esito_valore(${ops[0]}, ${avvolgi(istr.tipo)});`);
      righe.push(`${pad}dante_rilascia(${ops[0]});`);
      return righe.join('\n');
    }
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

function funzioneC(fn, globali, opzioni = {}) {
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
    const init = locale.parametro
      ? `dante_ritieni(${nomeC('dp_', locale.nome)})` : 'dante_niente()';
    righe.push(`${pad}DanteValore ${nomeC('dv_', locale.nome)} DANTE_MAI_USATA = ${init};`);
  }
  const liberaLocali = () => fn.locali.map((l) => `${pad}dante_rilascia(${nomeC('dv_', l.nome)});`);
  for (const blocco of fn.blocchi) {
    if (destinazioni.has(blocco.nome)) righe.push(`${blocco.nome.replace(/\./g, '_')}:;`);
    // ultimo uso di ogni temporaneo nel blocco: dopo, si rilascia il
    // riferimento posseduto dal temporaneo (docs/MEMORIA.md)
    const ultimoUso = new Map();
    blocco.istruzioni.forEach((istr, i) => {
      for (const op of istr.operandi) ultimoUso.set(op, i);
    });
    const definiti = [];
    blocco.istruzioni.forEach((istr, i) => {
      // 0.7 --debug: #line mappa il C generato sulle righe Dante (gdb)
      if (opzioni.debug && istr.span && istr.span.riga)
        righe.push(`#line ${istr.span.riga} ${JSON.stringify(istr.span.nomeFile || opzioni.nomeFile || 'programma.dante')}`);
      // temporanei definiti prima di una prova e usati dopo (o nel
      // terminatore): nel ramo errore vanno rilasciati lì (audit B1).
      // L'operando esito è escluso: la proprietà passa al chiamante.
      const temporaneiVivi = istr.op === 'prova'
        ? definiti.filter((temp) => temp !== istr.operandi[0] &&
            ((ultimoUso.get(temp) ?? -1) > i ||
             blocco.terminatore.valore === temp ||
             blocco.terminatore.condizione === temp))
        : [];
      righe.push(istruzioneC(istr, pad, { locali: fn.locali, temporaneiVivi, nomeFile: opzioni.nomeFile }));
      if (istr.risultato) definiti.push(istr.risultato);
      for (const op of istr.operandi) {
        if (ultimoUso.get(op) === i && istr.op !== 'prova')
          righe.push(`${pad}dante_rilascia(${tempC(op)});`);
      }
      if (istr.risultato && !ultimoUso.has(istr.risultato) &&
          !(blocco.terminatore.valore === istr.risultato) &&
          !(blocco.terminatore.condizione === istr.risultato))
        righe.push(`${pad}dante_rilascia(${tempC(istr.risultato)});`);
    });
    const t = blocco.terminatore;
    if (t.tipo === 'salto') righe.push(`${pad}goto ${t.destinazione.replace(/\./g, '_')};`);
    else if (t.tipo === 'salto_se') {
      righe.push(`${pad}{ int dante_condizione = ${tempC(t.condizione)}.v.booleano;`);
      righe.push(`${pad}  dante_rilascia(${tempC(t.condizione)});`);
      righe.push(`${pad}  if (dante_condizione) goto ${t.vero.replace(/\./g, '_')}; else goto ${t.falso.replace(/\./g, '_')}; }`);
    } else if (t.tipo === 'restituisci') {
      righe.push(...liberaLocali());
      righe.push(`${pad}return ${t.valore ? tempC(t.valore) : 'dante_niente()'};`);
    } else { /* fine: programma principale, libera locali e globali */
      righe.push(...liberaLocali());
      for (const g of [...globali].reverse())
        righe.push(`${pad}dante_rilascia(${nomeC('dg_', g.nome)});`);
      righe.push(`${pad}return dante_niente();`);
    }
  }
  righe.push('}');
  return righe.join('\n');
}

function generaCDaIR(programma, opzioni = {}) {
  verificaIR(programma);
  // nomeFile finisce come letterale C (posizione/#line): stessa forma
  // sicura degli span verificati, niente NUL/surrogati/non-testi
  const nomeFile = opzioni && opzioni.nomeFile;
  if (nomeFile !== undefined && nomeFile !== null && !testoSicuroIR(nomeFile))
    throw new ErroreDante(
      'nomeFile non valido per il backend C: serve un testo senza NUL o surrogati solitari',
      null, null, 'dante.ir-non-valida');
  const prototipi = programma.funzioni
    .filter((fn) => !fn.principale)
    .map((fn) => `DANTE_RUNTIME DanteValore ${nomeC('df_', fn.nome)}(${fn.parametri.map((p) => `DanteValore ${nomeC('dp_', p.nome)}`).join(', ') || 'void'});`)
    .join('\n');
  const globali = programma.globali
    .map((g) => `static DanteValore ${nomeC('dg_', g.nome)};`)
    .join('\n');
  const funzioni = programma.funzioni.map((fn) => funzioneC(fn, programma.globali, opzioni)).join('\n\n');
  return `/* Generato dal compilatore Dante (backend C, ABI in docs/ABI.md,
   memoria a conteggio dei riferimenti in docs/MEMORIA.md).
   Runtime: Copyright (c) 2026 Tushi, licenza MIT (vedi LICENSE).
   Non modificare a mano: rigenera dal sorgente .dante. */
${RUNTIME_C}
${globali ? globali + '\n' : ''}${prototipi ? prototipi + '\n\n' : ''}${funzioni}

int main(int argc, char** argv) {
#ifdef _WIN32
    /* Output identico su ogni piattaforma: la modalita' testo CRT
       tradurrebbe \n in \r\n, rompendo la conformita' con
       l'interprete. stdout/stderr binari (UTF-8 grezzo). */
    _setmode(_fileno(stdout), _O_BINARY);
    _setmode(_fileno(stderr), _O_BINARY);
#endif
    dante_argc = argc;
    dante_argv = argv;
    srand((unsigned)time(NULL));
    dante_principale();
    if (getenv("DANTE_STATISTICHE_MEMORIA"))
        fprintf(stderr, "allocazioni vive: %ld\\n", dante_allocazioni_vive);
    return 0;
}
`;
}

function generaC(sorgente, nomeFile, opzioni = {}) {
  return generaCDaIR(generaIR(sorgente, nomeFile, opzioni),
    { debug: !!opzioni.debug, nomeFile });
}

module.exports = { generaC, generaCDaIR };

'use strict';
// Punto di ingresso pubblico di Dante (bundle dante.js, playground, test).
const { ErroreDante } = require('./errori.js');
const { tokenizza } = require('./lexer.js');
const { Parser, analizzaSintassi } = require('./parser.js');
const { caricaProgramma } = require('./moduli.js');
const { ControlloreTipi, controllaTipi } = require('./tipi.js');
const { Interprete, eseguiDante, UscitaDante } = require('./interprete.js');
const { generaIR, abbassaProgramma, verificaIR, stampaIR } = require('./ir.js');
const { generaC, generaCDaIR } = require('./backend-c.js');
const { formattaDante } = require('./formatta.js');
const { analizzaDante, analizzaAST, MAPPA_PRIMITIVE } = require('./analizza.js');
const {
  creaDiagnostica, diagnosticaDaErrore, formattaDiagnostica,
} = require('./diagnostica.js');
const {
  leggiManifesto, trovaManifesto, risolviDipendenze, scriviBlocco, verificaBlocco,
} = require('./progetto.js');
const { creaServerLSP, avviaLSP, percorsoDaUri } = require('./lsp.js');
const { avviaCLI, VERSIONE, VERSIONE_NUMERICA, scegliCompilatoreC } = require('./cli.js');
const {
  generaIRSystems, verificaIRSystems, generaCFreestanding, layoutTipo,
  verificaUtente,
} = require('./sistemi.js');

module.exports = {
  ErroreDante, tokenizza, Parser, analizzaSintassi, caricaProgramma,
  ControlloreTipi, controllaTipi, Interprete, eseguiDante, UscitaDante,
  generaIR, abbassaProgramma, verificaIR, stampaIR,
  generaC, generaCDaIR, avviaCLI, VERSIONE, VERSIONE_NUMERICA, scegliCompilatoreC,
  formattaDante, analizzaDante, analizzaAST, MAPPA_PRIMITIVE,
  creaDiagnostica, diagnosticaDaErrore, formattaDiagnostica,
  leggiManifesto, trovaManifesto, risolviDipendenze, scriviBlocco, verificaBlocco,
  creaServerLSP, avviaLSP, percorsoDaUri,
  generaIRSystems, verificaIRSystems, generaCFreestanding, layoutTipo,
  verificaUtente,
};

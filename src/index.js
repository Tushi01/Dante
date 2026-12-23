'use strict';
// Punto di ingresso pubblico di Dante (bundle dante.js, playground, test).
const { ErroreDante } = require('./errori.js');
const { tokenizza } = require('./lexer.js');
const { Parser, analizzaSintassi } = require('./parser.js');
const { caricaProgramma } = require('./moduli.js');
const { ControlloreTipi, controllaTipi } = require('./tipi.js');
const { Interprete, eseguiDante } = require('./interprete.js');
const { generaIR, abbassaProgramma, verificaIR, stampaIR } = require('./ir.js');
const { generaC, generaCDaIR } = require('./backend-c.js');
const { avviaCLI, VERSIONE } = require('./cli.js');

module.exports = {
  ErroreDante, tokenizza, Parser, analizzaSintassi, caricaProgramma,
  ControlloreTipi, controllaTipi, Interprete, eseguiDante,
  generaIR, abbassaProgramma, verificaIR, stampaIR,
  generaC, generaCDaIR, avviaCLI, VERSIONE,
};

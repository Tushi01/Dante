#!/usr/bin/env node
'use strict';
// Punto di ingresso installabile della CLI Dante (package.json "bin").
// La libreria standard si risolve accanto al bundle dante.js (libreria/).
require('../dante.js').avviaCLI(process.argv.slice(2));

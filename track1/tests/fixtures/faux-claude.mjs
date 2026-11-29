#!/usr/bin/env node
// Faux claude -p (tests de SECOURS_CMD) : rend « claude: » suivi de l'entrée standard.
let s = '';
process.stdin.on('data', (d) => { s += d; });
process.stdin.on('end', () => process.stdout.write(`claude: ${s}`));

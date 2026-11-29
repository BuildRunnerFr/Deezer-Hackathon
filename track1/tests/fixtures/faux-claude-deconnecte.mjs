#!/usr/bin/env node
// Faux claude -p non connecté : ce que rend la vraie CLI sans compte (mesuré le 29 nov. : code 1, texte sur la sortie standard).
process.stdin.resume();
process.stdin.on('end', () => { process.stdout.write('Not logged in · Please run /login\n'); process.exit(1); });

// Mesure sur de vrais fredonnements : rang réel du bon titre dans l'index, et les 5 premiers avec leur confiance.
// Usage : node scripts/hum/essais.mjs [--index <index.json>] [--essais <dossier>] [--contours <json>] [fichier.wav=trackId ...]
//   --contours : contours déjà calculés (sortie de « rmvpe.py files ») au lieu de YIN.
// Par défaut : les essais enregistrés par /api/hum dans data/hum/essais/ du dépôt (fichiers recu-*.wav), avec les
// titres annoncés par l'équipe ci-dessous.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeWav } from '../../src/hum/wav.ts';
import { pitchContour, matchHum, explainMatch } from '../../src/hum/melody.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def; };
const indexFile = resolve(flag('index', resolve(here, '../../../data/hum/index.json')));
const essaisDir = resolve(flag('essais', resolve(here, '../../../data/hum/essais')));
const KNOWN = { 'recu-20261128-154759.wav': 3045191821, 'recu-20261128-154840.wav': 1404533132 }; // Menina de Vermelho ; Daddy chocolat
const precomputed = flag('contours') ? JSON.parse(readFileSync(resolve(flag('contours')), 'utf8')) : null;
const pairs = argv.filter((a) => a.includes('=')).map((a) => a.split('='));
const cases = pairs.length ? pairs.map(([f, id]) => [f, Number(id)]) : Object.entries(KNOWN);

const index = JSON.parse(readFileSync(indexFile, 'utf8'));
const names = new Map(index.tracks.map((t) => [t.trackId, `${t.artist} — ${t.title}`]));
console.log(`Index : ${index.tracks.length} titres (${indexFile})`);
for (const [file, id] of cases) {
  const path = file.includes('/') ? file : join(essaisDir, file);
  const key = precomputed && Object.keys(precomputed).find((k) => k.endsWith(file));
  const hum = key ? precomputed[key].map((v) => v ?? NaN) : (() => { const { samples, sampleRate } = decodeWav(readFileSync(path)); return pitchContour(samples, sampleRate); })();
  const t0 = performance.now();
  const all = matchHum(hum, index, index.tracks.length);
  const ms = performance.now() - t0;
  const rank = all.findIndex((m) => m.trackId === id) + 1;
  const detail = explainMatch(hum, index);
  console.log(`\n${file} → attendu ${names.get(id) ?? id} : rang ${rank || 'hors index ou hors pré-tri'} (${ms.toFixed(0)} ms, ${hum.filter(Number.isFinite).length} trames voisées)`);
  all.slice(0, 5).forEach((m, k) => console.log(`  ${k + 1}. ${m.score.toFixed(3)}  s=${detail[k]?.s.toFixed(2)}  ${names.get(m.trackId)}${m.trackId === id ? '  ←' : ''}`));
}

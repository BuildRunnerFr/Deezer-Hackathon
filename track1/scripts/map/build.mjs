// Régénère la carte dans data/map/ (jamais dans git) : graphe → positions → titres phares → map.json,
// puis vérifie que les artistes du pitch y sont. Usage, depuis track1/ : npm run map:build
// La première fois, environ 15 min d'appels à l'API ; ensuite tout vient du cache (data/map/cache/).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EXTRA } from './seeds.mjs';
import { readJson } from './dz.mjs';

const here = (f) => fileURLToPath(new URL(f, import.meta.url));
if (!process.argv.includes('--check')) {
  for (const step of ['fetch-graph.mjs', 'layout.mjs', 'fetch-tops.mjs', 'prepare-map.mjs']) {
    console.log(`— ${step}`);
    execFileSync(process.execPath, [here(step)], { stdio: 'inherit' });
  }
}

// Contrôle : chaque artiste du pitch est sur la carte, relié, avec un titre phare.
const map = readJson('map.json');
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const degree = new Map();
for (const [a, b] of map.links) { degree.set(a, (degree.get(a) || 0) + 1); degree.set(b, (degree.get(b) || 0) + 1); }
const byName = new Map(map.nodes.map((n, i) => [norm(n.n), i]));
let absent = 0;
for (const [genre, sub, names, weight] of EXTRA) {
  if (weight < 10) continue; // seuls les groupes du pitch
  const row = names.map((name) => {
    const i = byName.get(norm(name));
    if (i === undefined) { absent++; return `${name} ✗`; }
    const n = map.nodes[i];
    return `${name} (${map.genres[n.g]}/${n.s}, ${degree.get(i) || 0} liens${n.tid ? '' : ', sans titre'})`;
  });
  console.log(`${genre} · ${sub} : ${row.join(', ')}`);
}
console.log(`${map.nodes.length} artistes, ${map.links.length} liens, ${map.nodes.filter((n) => n.c).length} pochettes · artistes du pitch absents : ${absent}`);
process.exit(absent ? 1 : 0);

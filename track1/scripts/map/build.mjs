// Régénère la carte dans data/map/ (jamais dans git) : graphe → positions → titres phares → map.json,
// puis vérifie que les artistes du pitch y sont. Usage, depuis track1/ : npm run map:build
// La première fois, environ 15 min d'appels à l'API ; ensuite tout vient du cache (data/map/cache/).
// Projeté ML (positions par l'embedding audio CLAP lissé sur le graphe, puis t-SNE) : il faut un Python avec torch,
// transformers, librosa et scikit-learn, donné par MAP_PYTHON (sur le K8 : ~/projets/deezer/.venv/bin/python).
// Sans lui, les positions viennent des seuls liens (ou du dernier projeté calculé, s'il est dans data/map/cache/).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXTRA } from './seeds.mjs';
import { readJson } from './dz.mjs';

const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const node = (step) => { console.log(`— ${step}`); execFileSync(process.execPath, [here(step)], { stdio: 'inherit' }); };
const python = process.env.MAP_PYTHON || join(homedir(), 'projets/deezer/.venv/bin/python');
if (!process.argv.includes('--check')) {
  for (const step of ['fetch-graph.mjs', 'layout.mjs', 'fetch-tops.mjs', 'prepare-map.mjs']) node(step);
  if (existsSync(python) && !process.argv.includes('--no-ml')) {
    node('fetch-previews.mjs');
    for (const step of ['clap_embed.py', 'project.py']) { console.log(`— ${step}`); execFileSync(python, [here(step)], { stdio: 'inherit' }); }
    for (const step of ['layout.mjs', 'fetch-tops.mjs', 'prepare-map.mjs']) node(step); // seconde passe avec le projeté
  } else console.log(`— projeté ML sauté (pas de Python ${python}, ou --no-ml)`);
  node('build-atlas.mjs'); // planche de vignettes de la vue de loin (data/map/covers-atlas.jpg et .json)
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
// Sons de la démo (seeds.mjs) : chaque artiste présent, avec le titre de la démo comme titre phare.
const demo = readJson('cache/demo.json', {});
const byId = new Map(map.nodes.map((n) => [n.id, n]));
const demoMissing = [];
for (const [id, tids] of Object.entries(demo)) {
  const n = byId.get(Number(id));
  if (!n) demoMissing.push(`artiste ${id} absent`);
  else if (tids.length && !tids.includes(n.tid)) demoMissing.push(`${n.n} : titre phare ${n.tid} au lieu de ${tids[0]}`);
}
console.log(`sons de la démo : ${Object.keys(demo).length} artistes${demoMissing.length ? ', problèmes : ' + demoMissing.join(' ; ') : ', tous présents avec leur titre'}`);
absent += demoMissing.length;
console.log(`${map.nodes.length} artistes, ${map.links.length} liens, ${map.nodes.filter((n) => n.c).length} pochettes · artistes du pitch absents : ${absent}`);
process.exit(absent ? 1 : 0);

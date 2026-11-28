// Étape 1 : le graphe d'artistes.
// Graines = artistes des radios de genre Deezer (/radio/{id}/tracks) + artistes cherchés par leur nom (dont ceux du pitch).
// Voisins = /artist/{id}/related. (/genre/{id}/artists renvoie le même top France pour tous les genres.)
// Écrit data/map/cache/graph-raw.json.
import { dz, pool, writeJson } from './dz.mjs';
import { RADIOS, EXTRA } from './seeds.mjs';


const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const nodes = new Map();
const edges = [];
function addSeed(a, genre, sub, w) {
  const key = genre + '|' + sub;
  const cur = nodes.get(a.id);
  if (!cur) nodes.set(a.id, { id: a.id, name: a.name, fans: a.nb_fan, seed: true, votes: { [key]: w } });
  else { cur.seed = true; cur.votes ??= {}; cur.votes[key] = (cur.votes[key] || 0) + w; }
}

for (const [genre, rid, sub] of RADIOS) {
  const j = await dz(`/radio/${rid}/tracks?limit=100`);
  const freq = new Map();
  for (const t of j?.data || []) { const f = freq.get(t.artist.id) || { a: t.artist, n: 0 }; f.n++; freq.set(t.artist.id, f); }
  const top = [...freq.values()].sort((x, y) => y.n - x.n).slice(0, 28);
  for (const { a, n } of top) addSeed(a, genre, sub, n);
}
const missing = [];
for (const [genre, sub, names, w] of EXTRA) for (const q of names) {
  const j = await dz(`/search/artist?q=${encodeURIComponent(q)}&limit=5`);
  // le résultat dont le nom correspond exactement, sinon le premier
  const hit = (j?.data || []).find((a) => norm(a.name) === norm(q)) || j?.data?.[0];
  if (!hit) { missing.push(q); continue; }
  if (norm(hit.name) !== norm(q)) console.warn(`  « ${q} » → « ${hit.name} » (nom approché)`);
  addSeed(hit, genre, sub, w);
}
if (missing.length) console.warn('introuvables :', missing.join(', '));

const seeds = [...nodes.values()];
console.log('graines', seeds.length);
await pool(seeds, 4, async (s) => {
  const j = await dz(`/artist/${s.id}/related?limit=20`);
  if (!j) return;
  for (const a of j.data) {
    if (!nodes.has(a.id)) nodes.set(a.id, { id: a.id, name: a.name, fans: a.nb_fan });
    else nodes.get(a.id).fans ??= a.nb_fan;
    edges.push([s.id, a.id]);
  }
});
console.log('nœuds', nodes.size, 'arêtes', edges.length);
writeJson('cache/graph-raw.json', { nodes: [...nodes.values()], edges });

// Étape 1 : le graphe d'artistes.
// Graines = artistes des radios de genre Deezer (/radio/{id}/tracks) + artistes cherchés par leur nom (dont ceux du pitch).
// Voisins = /artist/{id}/related. (/genre/{id}/artists renvoie le même top France pour tous les genres.)
// Écrit data/map/cache/graph-raw.json.
import { dz, pool, writeJson } from './dz.mjs';
import { RADIOS, EXTRA, DEMO_TRACKS, DEMO_ARTISTS } from './seeds.mjs';


const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const nodes = new Map();
const edges = [];
function addSeed(a, genre, sub, w) {
  const key = genre + '|' + sub;
  const cur = nodes.get(a.id);
  if (!cur) nodes.set(a.id, { id: a.id, name: a.name, fans: a.nb_fan, seed: true, votes: { [key]: w } });
  else { cur.seed = true; cur.fans ??= a.nb_fan; cur.votes ??= {}; cur.votes[key] = (cur.votes[key] || 0) + w; }
}

for (const [genre, rid, sub] of RADIOS) {
  const j = await dz(`/radio/${rid}/tracks?limit=100`);
  const freq = new Map();
  for (const t of j?.data || []) { const f = freq.get(t.artist.id) || { a: t.artist, n: 0 }; f.n++; freq.set(t.artist.id, f); }
  const top = [...freq.values()].sort((x, y) => y.n - x.n).slice(0, 28);
  for (const { a, n } of top) addSeed(a, genre, sub, n);
}
const missing = [];
const groups = EXTRA.map(() => []); // ids trouvés, par groupe de EXTRA
for (const [k, [genre, sub, names, w]] of EXTRA.entries()) for (const q of names) {
  const j = await dz(`/search/artist?q=${encodeURIComponent(q)}&limit=5`);
  // le résultat dont le nom correspond exactement, sinon le premier
  const hit = (j?.data || []).find((a) => norm(a.name) === norm(q)) || j?.data?.[0];
  if (!hit) { missing.push(q); continue; }
  if (norm(hit.name) !== norm(q)) console.warn(`  « ${q} » → « ${hit.name} » (nom approché)`);
  addSeed(hit, genre, sub, w);
  groups[k].push(hit.id);
}
if (missing.length) console.warn('introuvables :', missing.join(', '));
// Sons de la démo : l'artiste de chaque titre devient une graine ; cache/demo.json garde { artiste: [titres] }
// pour que fetch-tops en fasse le titre phare et que build.mjs --check vérifie leur présence.
const demo = {};
for (const [genre, sub, tid] of DEMO_TRACKS) {
  const t = await dz(`/track/${tid}`);
  if (!t?.artist) { console.warn(`  titre de démo ${tid} introuvable`); continue; }
  addSeed(t.artist, genre, sub, 5);
  (demo[t.artist.id] ??= []).push(tid);
}
for (const [genre, sub, id] of DEMO_ARTISTS) {
  const a = await dz(`/artist/${id}`);
  if (!a?.id) { console.warn(`  artiste de démo ${id} introuvable`); continue; }
  addSeed(a, genre, sub, 5);
  demo[a.id] ??= [];
}
writeJson('cache/demo.json', demo);
console.log('sons de la démo', Object.keys(demo).length, 'artistes');

const seeds = [...nodes.values()];
const noRelated = new Set();
console.log('graines', seeds.length);
await pool(seeds, 4, async (s) => {
  let neighbours = (await dz(`/artist/${s.id}/related?limit=20`))?.data || [];
  if (!neighbours.length) {
    noRelated.add(s.id);
    // Petit artiste sans « similaires » (cas de MC Menor JP, l'arrivée du voyage) : on prend les artistes de sa radio.
    const radio = (await dz(`/artist/${s.id}/radio?limit=40`))?.data || [];
    const seen = new Map();
    for (const t of radio) if (t.artist.id !== s.id && !seen.has(t.artist.id)) seen.set(t.artist.id, t.artist);
    neighbours = [...seen.values()].slice(0, 20);
    console.log(`  ${s.name} : pas de similaires, ${neighbours.length} voisins pris dans sa radio`);
  }
  for (const a of neighbours) {
    if (!nodes.has(a.id)) nodes.set(a.id, { id: a.id, name: a.name, fans: a.nb_fan });
    else nodes.get(a.id).fans ??= a.nb_fan;
    edges.push([s.id, a.id]);
  }
});
// Un artiste du pitch sans « similaires » est relié aux autres artistes de son quartier : sinon ses seuls voisins
// de radio le poseraient n'importe où (MC Menor JP atterrissait dans le rap parisien, à côté de Jul).
for (const [k, [, sub, , w]] of EXTRA.entries()) {
  if (w < 10) continue;
  for (const id of groups[k]) if (noRelated.has(id)) {
    for (const other of groups[k]) if (other !== id) edges.push([id, other]);
    console.log(`  ${nodes.get(id).name} relié aux ${groups[k].length - 1} autres artistes du quartier ${sub}`);
  }
}
console.log('nœuds', nodes.size, 'arêtes', edges.length);
writeJson('cache/graph-raw.json', { nodes: [...nodes.values()], edges });

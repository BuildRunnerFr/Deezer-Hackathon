// Étape 2 : genre de chaque artiste (propagation depuis les graines) et positions (d3-force, graine fixe).
// Lit data/map/cache/graph-raw.json, écrit data/map/cache/layout.json.
// Si les embeddings du dataset sont là (near.mjs), les artistes dont les titres phares s'écoutent ensemble
// s'attirent un peu en plus de leurs liens « similaires ».
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from 'd3-force';
import { dz, pool, readJson, writeJson } from './dz.mjs';
import { readVectors, nearestPairs, vectorsFile } from './near.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './dz.mjs';

// Projeté ML (project.py) : s'il existe, il fixe les positions ; la simulation ne fait plus qu'écarter les points.
const PROJECTION = path.join(DATA, 'cache', 'projection.json');
const projection = fs.existsSync(PROJECTION) ? JSON.parse(fs.readFileSync(PROJECTION, 'utf8')) : null;

const raw = readJson('cache/graph-raw.json');
// Générateur pseudo-aléatoire à graine fixe : même graphe, même carte.
function lcg(seed) { let s = seed >>> 0; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

const deg = new Map();
for (const [a, b] of raw.edges) { deg.set(a, (deg.get(a) || 0) + 1); deg.set(b, (deg.get(b) || 0) + 1); }
// on garde les artistes reliés au moins deux fois, et toute graine reliée
const keep = raw.nodes.filter((n) => (deg.get(n.id) || 0) >= 2 || (n.seed && deg.get(n.id)));
const byId = new Map(keep.map((n) => [n.id, n]));
const indexOf = new Map(keep.map((n, i) => [n.id, i]));
const seen = new Set();
const links = [];
for (const [a, b] of raw.edges) {
  if (!byId.has(a) || !byId.has(b) || a === b) continue;
  const k = a < b ? a + '-' + b : b + '-' + a;
  if (seen.has(k)) continue;
  seen.add(k);
  links.push({ source: a, target: b });
}
const nbr = new Map(keep.map((n) => [n.id, []]));
for (const l of links) { nbr.get(l.source).push(l.target); nbr.get(l.target).push(l.source); }

// étiquettes : vote le plus fort pour une graine, puis propagation par les voisins
for (const n of keep) if (n.votes) n.label = Object.entries(n.votes).sort((a, b) => b[1] - a[1])[0][0];
for (let it = 0; it < 12; it++) {
  for (const n of keep) {
    if (n.votes) continue;
    const c = {};
    for (const m of nbr.get(n.id)) { const l = byId.get(m).label; if (l) c[l] = (c[l] || 0) + (byId.get(m).votes ? 2 : 1); }
    const best = Object.entries(c).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    if (best) n.label = best[0];
  }
}
for (const n of keep) { n.label ??= 'Pop|Hits'; [n.genre, n.sub] = n.label.split('|'); }
const genres = [...new Set(keep.map((n) => n.genre))].sort();

// voisins par les données d'écoute (facultatif) : cosinus des vecteurs des titres phares
const near = [];
const vectors = readVectors();
if (vectors) {
  const tops = await pool(keep, 4, async (n) => (await dz(`/artist/${n.id}/top?limit=3`))?.data?.find((t) => t.readable !== false)?.id);
  const items = keep.flatMap((n, i) => (vectors.has(tops[i]) ? [{ key: n.id, vector: vectors.get(tops[i]) }] : []));
  for (const [a, b] of nearestPairs(items, 3, 0.5)) if (!seen.has(a + '-' + b)) near.push({ source: a, target: b });
  console.log(`embeddings : ${items.length} artistes avec un vecteur, ${near.length} paires de voisins ajoutées`);
} else console.log(`embeddings : pas de fichier ${vectorsFile()}, mise en page par les seuls « similaires »`);

// ancres des continents : petite simulation au niveau des genres, pondérée par les liens entre genres
const gm = {};
for (const l of links) {
  const a = byId.get(l.source).genre, b = byId.get(l.target).genre;
  if (a === b) continue;
  const k = [a, b].sort().join('§');
  gm[k] = (gm[k] || 0) + 1;
}
const gsize = {};
for (const n of keep) gsize[n.genre] = (gsize[n.genre] || 0) + 1;
const gnodes = genres.map((g) => ({ id: g, r: Math.sqrt(gsize[g]) * 9 }));
const glinks = Object.entries(gm).filter(([, v]) => v >= 3).map(([k, v]) => { const [a, b] = k.split('§'); return { source: a, target: b, w: v }; });
const gsim = forceSimulation(gnodes).randomSource(lcg(7))
  .force('link', forceLink(glinks).id((d) => d.id).distance((d) => 80 + 900 / Math.sqrt(d.w)).strength((d) => Math.min(1, d.w / 60)))
  .force('charge', forceManyBody().strength(-2500))
  .force('collide', forceCollide((d) => d.r * 1.15))
  .force('x', forceX(0).strength(0.05))
  .force('y', forceY(0).strength(0.08))
  .stop();
for (let i = 0; i < 600; i++) gsim.tick();
const anchor = Object.fromEntries(gnodes.map((g) => [g.id, [g.x, g.y]]));

const placed = projection ? keep.filter((n) => projection[n.id]).length : 0;
if (projection && placed > keep.length * 0.9) {
  // positions du projeté, mises à l'échelle (étendue d'environ 1 400 unités), puis on écarte les points qui se chevauchent
  const P = keep.map((n) => projection[n.id] || [0, 0]);
  const span = Math.max(...P.map((p) => Math.abs(p[0])), ...P.map((p) => Math.abs(p[1]))) || 1;
  keep.forEach((n, i) => { n.tx = (P[i][0] / span) * 700; n.ty = (P[i][1] / span) * 700; n.x = n.tx; n.y = n.ty; });
  const spread = forceSimulation(keep).randomSource(lcg(42))
    .force('x', forceX((d) => d.tx).strength(0.4))
    .force('y', forceY((d) => d.ty).strength(0.4))
    .force('collide', forceCollide(4.2))
    .stop();
  for (let i = 0; i < 300; i++) spread.tick();
  console.log(`positions : projeté ML (${placed} artistes sur ${keep.length})`);
} else {
// positions des artistes, attirés par l'ancre de leur genre
for (const n of keep) { const [ax, ay] = anchor[n.genre]; n.x = ax + (lcg(n.id)() - 0.5) * 40; n.y = ay + (lcg(n.id * 7)() - 0.5) * 40; }
const sim = forceSimulation(keep).randomSource(lcg(42))
  .force('link', forceLink(links).id((d) => d.id).distance(14).strength(0.35))
  .force('near', forceLink(near).id((d) => d.id).distance(22).strength(0.12))
  .force('charge', forceManyBody().strength(-14).distanceMax(220))
  .force('collide', forceCollide(4.2))
  .force('x', forceX((d) => anchor[d.genre][0]).strength(0.035))
  .force('y', forceY((d) => anchor[d.genre][1]).strength(0.035))
  .stop();
for (let i = 0; i < 500; i++) sim.tick();
console.log(projection ? `positions : projeté incomplet (${placed}/${keep.length}), mise en page par les liens` : 'positions : mise en page par les liens (pas de projeté)');
}

// normalisation : centre, et l'étendue tient dans [-1000, 1000] au format 16/9
const xs = keep.map((n) => n.x), ys = keep.map((n) => n.y);
const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
const s = 2000 / Math.max(Math.max(...xs) - Math.min(...xs), ((Math.max(...ys) - Math.min(...ys)) * 16) / 9);
for (const n of keep) { n.x = Math.round((n.x - cx) * s * 10) / 10; n.y = Math.round((n.y - cy) * s * 10) / 10; }

// étiquettes des continents (genres) et des quartiers (sous-genres) : médiane des positions
// Étiquette posée sur la zone la plus dense du groupe (un genre peut former plusieurs îles dans le projeté) :
// cellule de grille qui compte le plus de membres, avec ses voisines, puis moyenne de ces membres.
const densest = (v) => {
  const C = 90, cells = new Map(), key = (x, y) => `${Math.floor(x / C)},${Math.floor(y / C)}`;
  for (const n of v) { const k = key(n.x, n.y); (cells.get(k) || cells.set(k, []).get(k)).push(n); }
  let best = null, bestCount = -1;
  for (const k of cells.keys()) {
    const [cx, cy] = k.split(',').map(Number);
    let around = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) around = around.concat(cells.get(`${cx + dx},${cy + dy}`) || []);
    if (around.length > bestCount) { bestCount = around.length; best = around; }
  }
  return { x: best.reduce((s, n) => s + n.x, 0) / best.length, y: best.reduce((s, n) => s + n.y, 0) / best.length };
};
const groupLabels = (key, min) => {
  const m = {};
  for (const n of keep) (m[n[key]] ??= []).push(n);
  return Object.entries(m).filter(([, v]) => v.length >= min).map(([k, v]) => ({ name: k, ...densest(v), n: v.length, genre: v[0].genre }));
};
const out = {
  genres,
  continents: groupLabels('genre', 15).map(({ genre, ...c }) => c),
  districts: groupLabels('sub', 12),
  nodes: keep.map((n) => ({ id: n.id, name: n.name, x: n.x, y: n.y, g: genres.indexOf(n.genre), sub: n.sub, fans: n.fans || 0, seed: !!n.seed })),
  links: links.map((l) => [indexOf.get(l.source.id ?? l.source), indexOf.get(l.target.id ?? l.target)]),
  near: near.map((l) => [indexOf.get(l.source.id ?? l.source), indexOf.get(l.target.id ?? l.target)]),
};
writeJson('cache/layout.json', out);
console.log('nœuds', out.nodes.length, 'liens', out.links.length, 'genres', genres.length);
console.log(out.continents.map((c) => `${c.name}:${c.n}`).join('  '));

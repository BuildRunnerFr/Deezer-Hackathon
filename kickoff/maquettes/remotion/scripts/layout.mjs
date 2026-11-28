// Étape 2 : étiquettes de genre (propagation) + mise en page force avec graine fixe.
import fs from 'node:fs';
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from 'd3-force';
const raw = JSON.parse(fs.readFileSync(new URL('../cache/graph-raw.json', import.meta.url)));
function lcg(seed) { let s = seed >>> 0; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
const deg = new Map(); for (const [a, b] of raw.edges) { deg.set(a, (deg.get(a) || 0) + 1); deg.set(b, (deg.get(b) || 0) + 1); }
const keep = raw.nodes.filter(n => (deg.get(n.id) || 0) >= 2 || (n.seed && deg.get(n.id)));
const byId = new Map(keep.map(n => [n.id, n]));
const seen = new Set(); const links = [];
for (const [a, b] of raw.edges) { if (!byId.has(a) || !byId.has(b) || a === b) continue; const k = a < b ? a + '-' + b : b + '-' + a; if (seen.has(k)) continue; seen.add(k); links.push({ source: a, target: b }); }
const nbr = new Map(keep.map(n => [n.id, []])); for (const l of links) { nbr.get(l.source).push(l.target); nbr.get(l.target).push(l.source); }
// étiquettes
for (const n of keep) if (n.votes) n.label = Object.entries(n.votes).sort((a, b) => b[1] - a[1])[0][0];
for (let it = 0; it < 12; it++) {
  for (const n of keep) {
    if (n.votes) continue;
    const c = {}; for (const m of nbr.get(n.id)) { const l = byId.get(m).label; if (l) c[l] = (c[l] || 0) + (byId.get(m).votes ? 2 : 1); }
    const best = Object.entries(c).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]; if (best) n.label = best[0];
  }
}
for (const n of keep) { n.label ??= 'Pop|Hits'; [n.genre, n.sub] = n.label.split('|'); }
const genres = [...new Set(keep.map(n => n.genre))].sort();
// ancres de continents : petite simulation au niveau des genres, pondérée par les liens entre genres
const gm = {}; for (const l of links) { const a = byId.get(l.source).genre, b = byId.get(l.target).genre; if (a === b) continue; const k = [a, b].sort().join('§'); gm[k] = (gm[k] || 0) + 1; }
const gsize = {}; for (const n of keep) gsize[n.genre] = (gsize[n.genre] || 0) + 1;
const gnodes = genres.map(g => ({ id: g, r: Math.sqrt(gsize[g]) * 9 }));
const glinks = Object.entries(gm).filter(([, v]) => v >= 3).map(([k, v]) => { const [a, b] = k.split('§'); return { source: a, target: b, w: v }; });
const gsim = forceSimulation(gnodes).randomSource(lcg(7))
  .force('link', forceLink(glinks).id(d => d.id).distance(d => 80 + 900 / Math.sqrt(d.w)).strength(d => Math.min(1, d.w / 60)))
  .force('charge', forceManyBody().strength(-2500)).force('collide', forceCollide(d => d.r * 1.15)).force('x', forceX(0).strength(0.05)).force('y', forceY(0).strength(0.08)).stop();
for (let i = 0; i < 600; i++) gsim.tick();
const anchor = Object.fromEntries(gnodes.map(g => [g.id, [g.x, g.y]]));
for (const n of keep) { const [ax, ay] = anchor[n.genre]; const r = lcg(n.id)(); const r2 = lcg(n.id * 7)(); n.x = ax + (r - 0.5) * 40; n.y = ay + (r2 - 0.5) * 40; }
const sim = forceSimulation(keep).randomSource(lcg(42))
  .force('link', forceLink(links).id(d => d.id).distance(14).strength(0.35))
  .force('charge', forceManyBody().strength(-14).distanceMax(220))
  .force('collide', forceCollide(4.2))
  .force('x', forceX(d => anchor[d.genre][0]).strength(0.035))
  .force('y', forceY(d => anchor[d.genre][1]).strength(0.035)).stop();
for (let i = 0; i < 500; i++) sim.tick();
// normalisation : centre, échelle pour que l'étendue tienne dans [-1000,1000]
const xs = keep.map(n => n.x), ys = keep.map(n => n.y);
const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
const s = 2000 / Math.max(Math.max(...xs) - Math.min(...xs), (Math.max(...ys) - Math.min(...ys)) * 16 / 9);
for (const n of keep) { n.x = Math.round((n.x - cx) * s * 10) / 10; n.y = Math.round((n.y - cy) * s * 10) / 10; }
// étiquettes de continents et de quartiers : médiane des positions
const med = a => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
const groupLabels = (key) => { const m = {}; for (const n of keep) (m[n[key]] ??= []).push(n); return Object.entries(m).filter(([, v]) => v.length >= 15).map(([k, v]) => ({ name: k, x: med(v.map(n => n.x)), y: med(v.map(n => n.y)), n: v.length })); };
const out = {
  genres,
  continents: groupLabels('genre'),
  districts: groupLabels('sub').map(d => ({ ...d, genre: keep.find(n => n.sub === d.name).genre })),
  nodes: keep.map(n => ({ id: n.id, name: n.name, x: n.x, y: n.y, g: genres.indexOf(n.genre), sub: n.sub, fans: n.fans || 0, seed: !!n.seed, pic: n.pic })),
  links: links.map(l => [keep.indexOf(l.source), keep.indexOf(l.target)]),
};
fs.writeFileSync(new URL('../cache/layout.json', import.meta.url), JSON.stringify(out));
console.log('noeuds', out.nodes.length, 'liens', out.links.length, 'genres', genres.length);
console.log(out.continents.map(c => `${c.name}:${c.n}@${Math.round(c.x)},${Math.round(c.y)}`).join('  '));

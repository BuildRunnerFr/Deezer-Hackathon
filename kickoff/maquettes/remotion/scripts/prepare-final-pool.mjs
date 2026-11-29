// Démo finale, étape 1 : trajet Daft Punk → Herbie Hancock → Fela Kuti, puis vivier autour pour la replanification « plus de cuivres ».
import fs from 'node:fs';
import { shortest } from './path.mjs';
import { getTracks } from './tracks.mjs';
const M = JSON.parse(fs.readFileSync(new URL('../public/data/map.json', import.meta.url)));
const idx = n => M.nodes.findIndex(x => x.n === n);
const A = idx('Daft Punk'), S = idx('Herbie Hancock'), B = idx('Fela Kuti'), H = 200;
const R1 = [...shortest(M, A, S, new Set(), H), ...shortest(M, S, B, new Set(), H).slice(1)];
const adj = new Map(); for (const [a, b] of M.links) { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }
const set = new Set(R1);
for (const r of R1.slice(3)) for (const v of adj.get(r) || []) { set.add(v); for (const w of adj.get(v) || []) set.add(w); }
const ids = [...set].sort((a, b) => (R1.includes(b) - R1.includes(a)) || ((M.nodes[b].rk || 0) - (M.nodes[a].rk || 0))).slice(0, 420);
const tr = await getTracks(ids.map(i => M.nodes[i].tid));
const pool = ids.map((i, k) => tr[k] && { idx: i, ...tr[k] }).filter(t => t && fs.existsSync(new URL(`../public/previews/${t.id}.mp3`, import.meta.url)) && !/christmas|noël|xmas/i.test(t.title));
fs.writeFileSync(new URL('../cache/final-pool.json', import.meta.url), JSON.stringify({ R1, pool }));
console.log('R1', R1.map(i => M.nodes[i].n).join(' > '));
console.log(pool.length, 'titres avec extrait,', R1.filter(i => pool.some(t => t.idx === i)).length, '/', R1.length, 'étapes couvertes');

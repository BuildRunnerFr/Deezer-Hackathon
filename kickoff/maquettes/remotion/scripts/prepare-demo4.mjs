// Démo 4 : trajet Metallica → Fela Kuti, puis escale Herbie Hancock. Chemins = Dijkstra sur le graphe.
import fs from 'node:fs';
import { shortest } from './path.mjs';
import { getTracks } from './tracks.mjs';
const M = JSON.parse(fs.readFileSync(new URL('../public/data/map.json', import.meta.url)));
const idx = n => M.nodes.findIndex(x => x.n === n);
const A = idx('Metallica'), B = idx('Fela Kuti'), S = idx('Herbie Hancock');
const direct = shortest(M, A, B); const via = [...shortest(M, A, S), ...shortest(M, S, B).slice(1)];
const ids = [...new Set([...direct, ...via])];
const tr = await getTracks(ids.map(i => M.nodes[i].tid));
const T = Object.fromEntries(ids.map((i, k) => [i, tr[k]]));
const step = i => ({ idx: i, x: M.nodes[i].x, y: M.nodes[i].y, ...T[i] });
const out = { A, B, S, direct: direct.map(step), via: via.map(step) };
fs.writeFileSync(new URL('../public/data/demo4.json', import.meta.url), JSON.stringify(out, null, 1));
for (const k of ['direct', 'via']) console.log(k, out[k].map(s => `${s.artist} – ${s.title} (${Math.round(s.x)},${Math.round(s.y)})`).join('\n  '));

// Démo 6 : vivier de l'alchimie = voisins à 2 sauts de Daft Punk et de Stevie Wonder, avec extraits.
import fs from 'node:fs';
import { getTracks } from './tracks.mjs';
const M = JSON.parse(fs.readFileSync(new URL('../public/data/map.json', import.meta.url)));
const idx = n => M.nodes.findIndex(x => x.n === n);
const adj = new Map(); for (const [a, b] of M.links) { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }
const seeds = ['Daft Punk', 'Stevie Wonder', 'Fela Kuti', 'Moby', 'Kool & The Gang'].map(idx);
const set = new Set(seeds);
for (const s of seeds) for (const v of adj.get(s) || []) { set.add(v); for (const w of adj.get(v) || []) set.add(w); }
const ids = [...set].sort((a, b) => (M.nodes[b].rk || 0) - (M.nodes[a].rk || 0)).slice(0, 220);
const tr = await getTracks(ids.map(i => M.nodes[i].tid));
const out = ids.map((i, k) => tr[k] && { idx: i, ...tr[k] }).filter(t => t && fs.existsSync(new URL(`../public/previews/${t.id}.mp3`, import.meta.url)) && !/christmas|noël|xmas/i.test(t.title));
fs.writeFileSync(new URL('../cache/demo6-pool.json', import.meta.url), JSON.stringify(out));
console.log(out.length, 'titres avec extrait');

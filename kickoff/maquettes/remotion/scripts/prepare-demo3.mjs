// Démo 3 : Flow avec arc d'énergie. Pool = voisins à deux sauts de Daft Punk ; énergie mesurée sur les extraits.
import fs from 'node:fs';
import { getTracks } from './tracks.mjs';
import { measure, energyOf } from './energy.mjs';
const M = JSON.parse(fs.readFileSync(new URL('../public/data/map.json', import.meta.url)));
const PUB = new URL('../public/', import.meta.url).pathname;
const adj = new Map(); for (const [a, b] of M.links) { (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); }
const root = M.nodes.findIndex(n => n.n === 'Daft Punk');
const hop1 = adj.get(root) || []; const pool = new Set([root, ...hop1]); for (const h of hop1) for (const k of (adj.get(h) || [])) pool.add(k);
const cand = [...pool].filter(i => M.nodes[i].tid).sort((a, b) => M.nodes[b].f - M.nodes[a].f).slice(0, 36);
console.log('pool', pool.size, 'candidats', cand.length);
const tr = await getTracks(cand.map(i => M.nodes[i].tid));
const items = [];
cand.forEach((i, k) => { const t = tr[k]; if (!t) return; const f = `${PUB}previews/${t.id}.mp3`; if (!fs.existsSync(f)) return; const m = measure(f); items.push({ idx: i, ...t, ...m, energy: energyOf(m) }); });
items.sort((a, b) => a.energy - b.energy);
console.log(items.map(t => `${t.energy.toFixed(2)}  ${t.artist} – ${t.title}  (${t.lufs} LUFS, ${Math.round(t.centroid)} Hz, bpm ${t.bpm})`).join('\n'));
fs.writeFileSync(new URL('../cache/demo3-pool.json', import.meta.url), JSON.stringify({ items, adj: [...adj].filter(([k]) => pool.has(k)) }));

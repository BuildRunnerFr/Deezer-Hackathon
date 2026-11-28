// Démo 5 : notes vocales de pochette. Playlist « Pour Léa », un titre ajouté, une note enregistrée.
import fs from 'node:fs';
import { getTracks } from './tracks.mjs';
const M = JSON.parse(fs.readFileSync(new URL('../public/data/map.json', import.meta.url)));
const idx = n => { const i = M.nodes.findIndex(x => x.n === n); if (i < 0) throw new Error(n); return i; };
const names = ['Daft Punk', "L'Impératrice", 'Angèle', 'Feu! Chatterton', 'Phoenix', 'Clara Luciani'];
const tr = await getTracks(names.map(n => M.nodes[idx(n)].tid));
fs.writeFileSync(new URL('../public/data/demo5.json', import.meta.url), JSON.stringify({ tracks: tr }, null, 1));
console.log(tr.map(t => `${t.artist} – ${t.title} (${t.dur}s)`).join('\n'));

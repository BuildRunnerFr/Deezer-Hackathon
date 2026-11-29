// Démo 6 : Daft Punk + Stevie Wonder, moins Moby, plus « cuivres ». Classements calculés sur les embeddings CLAP.
import fs from 'node:fs';
import { load, rank, cos } from './alchemy.mjs';
const D = load(); const by = n => D.P.find(t => t.artist === n);
const A = by('Daft Punk'), B = by('Stevie Wonder'), C = by('Moby'), J = by('Jamiroquai') || D.P[5], K = by('Michael Jackson') || D.P[7];
const W = D.words['brass section, horns and trumpets'];
const pack = r => r.map(({ t, s }) => { const a = cos(D.emb.get(t.id), D.emb.get(A.id)), b = cos(D.emb.get(t.id), D.emb.get(B.id)); const sh = Math.max(0.15, Math.min(0.85, (a + 1) / (a + b + 2))); return { id: t.id, title: t.title, artist: t.artist, album: t.album, dur: t.dur, score: +s.toFixed(3), shareA: +sh.toFixed(2), brass: +W.get(t.id).toFixed(2) }; });
const strip = t => ({ id: t.id, title: t.title, artist: t.artist, album: t.album });
const out = { A: strip(A), B: strip(B), C: strip(C), shelf: [A, B, C, J, K].map(strip), r1: pack(rank(D, [A, B])), r2: pack(rank(D, [A, B], [C])), r3: pack(rank(D, [A, B], [C], W, 0.1)) };
fs.writeFileSync(new URL('../public/data/demo6.json', import.meta.url), JSON.stringify(out, null, 1));
for (const k of ['r1', 'r2', 'r3']) console.log(k, out[k].map(t => `${t.artist} – ${t.title} [A ${t.shareA}, cuivres z=${t.brass}]`).join('\n   '));
console.log('shelf', out.shelf.map(t => t.artist).join(', '));

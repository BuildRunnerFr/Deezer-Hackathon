// Démo finale, étape 2 : trajet R1, puis R2 replanifié depuis Michael Jackson avec un coût qui favorise les cuivres (CLAP).
import fs from 'node:fs';
import { shortest } from './path.mjs';
import { measure, energyOf } from './energy.mjs';
const M = JSON.parse(fs.readFileSync(new URL('../public/data/map.json', import.meta.url)));
const { pool } = JSON.parse(fs.readFileSync(new URL('../cache/final-pool.json', import.meta.url)));
const E = JSON.parse(fs.readFileSync(new URL('../cache/final-clap.json', import.meta.url)));
const idx = n => M.nodes.findIndex(x => x.n === n);
const byIdx = new Map(pool.map(t => [t.idx, t]));
const avoid = new Set(M.nodes.map((_, i) => i).filter(i => !byIdx.has(i)));
const cos = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const te = E.words['brass section, horns and trumpets'];
const raw = E.audio.map(a => cos(a, te)); const mu = raw.reduce((a, b) => a + b, 0) / raw.length; const sd = Math.sqrt(raw.reduce((a, b) => a + (b - mu) ** 2, 0) / raw.length);
const z = new Map(E.ids.map((id, i) => [id, (raw[i] - mu) / sd]));
const pct = id => Math.round(100 * raw.filter(v => v > raw[E.ids.indexOf(id)]).length / raw.length);
const A = idx('Daft Punk'), S = idx('Herbie Hancock'), B = idx('Fela Kuti'), H = 200;
const route = (a, b, cost, h = H) => { const p = shortest(M, a, S, avoid, h, cost), q = shortest(M, S, b, avoid, h, cost); return [...p, ...q.slice(1)]; };
const R1 = route(A, B);
const K = R1.indexOf(idx('Nina Simone'));
// « Plus de cuivres », dit pendant Nina Simone : on cherche deux artistes cuivrés (z CLAP > 1,5) à intercaler avant l'escale,
// en gardant le trajet le plus cuivré en moyenne parmi ceux de 9 étapes au plus qui quittent l'ancien trajet tout de suite.
const zi = i => z.get(byIdx.get(i)?.id) ?? -2;
const brassy = pool.filter(t => zi(t.idx) > 1.5 && t.idx !== S && !['Michel Petrucciani', 'Fela Kuti', 'Hugh Masekela', 'Miles Davis', 'John Travolta'].includes(t.artist)).map(t => t.idx);
const P = new Map(); const sp = (a, b) => { const k = a + ':' + b; if (!P.has(k)) P.set(k, shortest(M, a, b, avoid, H)); return P.get(k); };
const cur = R1[K]; const res = [];
for (const w1 of brassy) for (const w2 of brassy) { if (w1 === w2) continue; const a = sp(cur, w1), b = sp(w1, w2), c = sp(w2, S); if (!a || !b || !c) continue; const p = [...a, ...b.slice(1), ...c.slice(1)]; if (new Set(p).size !== p.length || p.length > 9 || p[1] === R1[K + 1]) continue; const inner = p.slice(1, -1); res.push({ p, mz: inner.reduce((s, i) => s + zi(i), 0) / inner.length }); }
res.sort((u, v) => v.mz - u.mz);
const R2 = [...R1.slice(0, K), ...res[0].p, ...R1.slice(R1.indexOf(S) + 1)];
const show = r => r.map(i => `${M.nodes[i].n} (${(z.get(byIdx.get(i).id) ?? 0).toFixed(1)})`).join(' > ');
console.log('R1', show(R1)); console.log('R2', show(R2));
if (process.argv[3] !== 'write') process.exit(0);
const pack = i => { const t = byIdx.get(i); const m = measure(new URL(`../public/previews/${t.id}.mp3`, import.meta.url).pathname); return { idx: i, x: M.nodes[i].x, y: M.nodes[i].y, id: t.id, title: t.title, artist: t.artist, album: t.album, dur: t.dur, energy: energyOf(m), brass: +(z.get(t.id)).toFixed(2), brassTop: pct(t.id) }; };
const all = new Map(); for (const i of new Set([...R1, ...R2])) all.set(i, pack(i));
const firstNew = R2.filter(i => !R1.includes(i)).sort((u, v) => zi(v) - zi(u))[0]; // le plus cuivré des nouveaux
const fn = all.get(firstNew); const prev = all.get(R2[R2.indexOf(firstNew) - 1]);
const why = `${fn.artist} est un voisin direct de ${prev.artist} sur la carte Deezer, et ses cuivres sont dans le top ${Math.max(1, fn.brassTop)} % des extraits autour.`;
const out = { K, R1: R1.map(i => all.get(i)), R2: R2.map(i => all.get(i)), firstNew, why };
fs.writeFileSync(new URL('../public/data/final.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(out.R2.map(s => `${s.artist} – ${s.title} e=${s.energy} brass=${s.brass} top${s.brassTop}%`).join('\n'));
console.log('POURQUOI', why);

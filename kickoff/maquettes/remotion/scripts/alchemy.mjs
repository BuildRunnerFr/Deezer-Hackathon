// Alchimie : score = cos(A) + cos(B) − λ·cos(C) + μ·cos(mot). Embeddings CLAP réels des extraits.
import fs from 'node:fs';
export function load() {
  const P = JSON.parse(fs.readFileSync(new URL('../cache/demo6-pool.json', import.meta.url)));
  const E = JSON.parse(fs.readFileSync(new URL('../cache/demo6-clap.json', import.meta.url)));
  // centrage sur la moyenne du vivier : les écarts entre titres ressortent
  const d = E.audio[0].length, mean = new Array(d).fill(0); for (const a of E.audio) a.forEach((v, i) => mean[i] += v / E.audio.length);
  const norm = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
  const emb = new Map(E.ids.map((id, i) => [id, norm(E.audio[i].map((v, k) => v - mean[k]))]));
  // mot : cosinus brut avec l'audio, ramené en score z sur le vivier
  const words = {}; for (const [w, te] of Object.entries(E.words)) { const raw = new Map(E.ids.map((id, i) => [id, cos(E.audio[i], te)])); const vals = [...raw.values()]; const m = vals.reduce((a, b) => a + b, 0) / vals.length; const sd = Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / vals.length); words[w] = new Map([...raw].map(([id, v]) => [id, (v - m) / sd])); }
  return { P, emb, words };
}
export const cos = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
export function rank({ P, emb }, plus, minus = [], word = null, mu = 0.12, lam = 0.7, n = 6, exclude = new Set()) {
  const ex = new Set([...exclude, ...plus.map(t => t.artistId), ...minus.map(t => t.artistId)]);
  const sc = P.filter(t => !ex.has(t.artistId)).map(t => { const e = emb.get(t.id); let s = plus.reduce((x, p) => x + cos(e, emb.get(p.id)), 0) / plus.length; for (const m of minus) s -= lam * cos(e, emb.get(m.id)); if (word) s += mu * word.get(t.id); return { t, s }; });
  sc.sort((a, b) => b.s - a.s); const seen = new Set(); const out = [];
  for (const x of sc) { if (seen.has(x.t.artistId)) continue; seen.add(x.t.artistId); out.push(x); if (out.length >= n) break; }
  return out;
}

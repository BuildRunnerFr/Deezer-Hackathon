// Calibrage de la confiance du moteur mélodique, sans réseau.
// Pour des titres de l'index (data/hum/index.json), on fabrique un « fredonnement humain » à partir d'un passage
// de 8 à 10 s de leur courbe : transposition, tempo qui varie, dérive lente de justesse, vibrato, bruit, trous.
//   - positif : on cherche ce fredonnement dans l'index complet → le titre doit sortir premier et « trouvé » ;
//   - négatif : on le cherche dans l'index privé de ce titre (un son absent) → rien ne doit être « trouvé ».
// Affiche s = z' + marge sur le 2e (z' : écart standardisé corrigé de la taille de l'index), le temps par recherche, et la sigmoïde
// proposée (A, B) pour que les négatifs restent sous le seuil 0,75.
// Usage : node scripts/hum/calibrate.mjs [--out <dossier>] [--n 60] [--A 2.2 --B 1.0]
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchHum, explainMatch, CALIBRATION } from '../../src/hum/melody.ts';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : def; };
const dir = resolve(arg('out', resolve(here, '../../../data/hum')));
const N = Number(arg('n', 60));
const A = Number(arg('A', CALIBRATION.A));
const B = Number(arg('B', CALIBRATION.B));
const THRESHOLD = 0.75;
const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
console.log(`Index : ${index.tracks.length} titres`);

let seed = 12345;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

const full = (t) => {
  // courbe complète : fenêtres recollées (anciens index) ou courbe unique
  const hop = Math.round((index.hopSeconds ?? 4) / 0.04);
  if (t.contours.length === 1) return t.contours[0].map((v) => (typeof v === 'number' ? v : NaN));
  const out = [];
  t.contours.forEach((c, w) => c.forEach((v, i) => { out[w * hop + i] = typeof v === 'number' ? v : NaN; }));
  return out;
};

/** Passage le plus « chanté » (part de trames voisées tenues) de `seconds` secondes. */
function passage(c, seconds) {
  const len = Math.round(seconds / 0.04);
  let best = 0, bestScore = -1;
  for (let s = 0; s + len <= c.length; s += 5) {
    let held = 0;
    for (let i = s + 1; i < s + len; i++) if (Number.isFinite(c[i]) && Number.isFinite(c[i - 1]) && Math.abs(c[i] - c[i - 1]) < 0.35) held++;
    if (held > bestScore) { bestScore = held; best = s; }
  }
  return c.slice(best, best + len);
}

/** Déformations d'une voix qui fredonne de mémoire. */
export function humanize(c) {
  const transpose = (rand() - 0.5) * 12;
  const tempo = 0.75 + rand() * 0.6;
  const out = [];
  let t = 0, drift = 0, rate = tempo, ph = 0;
  while (t < c.length - 1) {
    const v = c[Math.floor(t)];
    drift = Math.max(-1, Math.min(1, drift + gauss() * 0.04));
    ph += (2 * Math.PI * 5.5 * 0.04);
    out.push(Number.isFinite(v) ? v + transpose + drift + 0.3 * Math.sin(ph) + gauss() * 0.25 : NaN);
    rate = Math.max(0.6, Math.min(1.6, rate + gauss() * 0.02)); // tempo qui flotte
    t += 1 / rate;
  }
  for (let k = 0; k < out.length * 0.04; k++) { // respirations : trous de 120 à 320 ms
    const at = Math.floor(rand() * out.length);
    for (let i = at; i < Math.min(out.length, at + 3 + Math.floor(rand() * 5)); i++) out[i] = NaN;
  }
  return out;
}

const sig = (z) => 1 / (1 + Math.exp(-A * (z - B)));
const pick = [...index.tracks].sort(() => rand() - 0.5).slice(0, Math.min(N, index.tracks.length));
const pos = [], neg = [];
let rank1 = 0, ms = 0, queries = 0;
for (const t of pick) {
  const hum = humanize(passage(full(t), 8 + rand() * 2));
  let t0 = performance.now();
  const p = explainMatch(hum, index);
  ms += performance.now() - t0; queries++;
  const hit = p.find((x) => x.trackId === t.trackId);
  if (p[0]?.trackId === t.trackId) rank1++;
  pos.push(hit ? hit.s : -20);
  const without = { ...index, tracks: index.tracks.filter((x) => x.trackId !== t.trackId) };
  t0 = performance.now();
  const q = explainMatch(hum, without);
  ms += performance.now() - t0; queries++;
  neg.push(q[0]?.s ?? -20);
}
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const f = (x) => x.toFixed(2);
console.log(`Recherches : ${queries}, ${(ms / queries).toFixed(0)} ms en moyenne (index préparé en mémoire)`);
console.log(`Positifs : premier ${rank1}/${pick.length} ; s du bon titre : p10 ${f(pct(pos, 0.1))}  médiane ${f(pct(pos, 0.5))}  p90 ${f(pct(pos, 0.9))}`);
console.log(`Négatifs : s du meilleur titre (faux) : médiane ${f(pct(neg, 0.5))}  p90 ${f(pct(neg, 0.9))}  p95 ${f(pct(neg, 0.95))}  max ${f(Math.max(...neg))}`);
const found = pos.filter((z) => sig(z) >= THRESHOLD).length;
const fp = neg.filter((z) => sig(z) >= THRESHOLD).length;
console.log(`Avec A=${A}, B=${B} : trouvés ${found}/${pos.length} (positifs), faux positifs ${fp}/${neg.length} (négatifs)`);
// suggestion : seuil 0,75 placé au p95 des négatifs (+0,2 de marge)
const zAt = pct(neg, 0.95) + 0.2;
const Bsug = zAt - Math.log(THRESHOLD / (1 - THRESHOLD)) / A;
console.log(`Suggestion : B = ${f(Bsug)} (s = ${f(zAt)} donne 0,75)`);
void matchHum;

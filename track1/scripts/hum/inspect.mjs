// Contrôle de l'index mélodique (data/hum/index.json et analysis.json), sans réseau.
// 1. Pour un titre (défaut : Menina de Vermelho), par seconde : part voisée, part de notes tenues
//    (trames voisées dont la hauteur bouge de moins de 0,35 demi-ton : une voix qui chante tient ses notes,
//    une voix qui rappe glisse), et les secondes les plus mélodiques.
// 2. Auto-test : pour chaque titre, on resynthétise un « fredonnement » (sinus qui suit sa courbe, transposé
//    de +3 demi-tons, ralenti de 15 %, bruité) à partir d'un passage de 8 s, puis on vérifie qu'il sort premier.
// Usage : node scripts/hum/inspect.mjs [--out <dossier>] [trackId]
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pitchContour, matchHum, FRAME_SECONDS } from '../../src/hum/melody.ts';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const outFlag = args.indexOf('--out');
const dir = outFlag >= 0 ? resolve(args[outFlag + 1]) : resolve(here, '../../../data/hum');
const focus = Number(args.find((a, i) => /^\d+$/.test(a) && i !== outFlag + 1) ?? 3045191821);
const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
const analysis = JSON.parse(readFileSync(join(dir, 'analysis.json'), 'utf8'));

// Recolle la courbe complète à partir des fenêtres (12 s tous les 4 s).
function fullContour(track) {
  const hop = Math.round(index.hopSeconds / FRAME_SECONDS);
  const out = [];
  track.contours.forEach((c, w) => c.forEach((v, i) => { out[w * hop + i] = v; }));
  return out.map((v) => (typeof v === 'number' ? v : NaN));
}

function heldPerSecond(c) {
  const per = Math.round(1 / FRAME_SECONDS);
  const rows = [];
  for (let s = 0; s * per < c.length; s++) {
    let voiced = 0, held = 0;
    for (let i = s * per; i < Math.min(c.length, (s + 1) * per); i++) {
      if (!Number.isFinite(c[i])) continue;
      voiced++;
      if (Number.isFinite(c[i - 1]) && Math.abs(c[i] - c[i - 1]) < 0.35) held++;
    }
    rows.push({ s, voiced: voiced / per, held: held / per });
  }
  return rows;
}

const track = index.tracks.find((t) => t.trackId === focus);
if (!track) { console.error(`${focus} absent de l'index`); process.exit(1); }
const c = fullContour(track);
const rows = heldPerSecond(c);
console.log(`\n${track.artist} — ${track.title} (${track.trackId})`);
console.log('s   voisé  tenu  courbe (demi-tons, une valeur par 0,2 s)');
for (const r of rows) {
  const seg = c.slice(r.s * 25, r.s * 25 + 25).filter((_, i) => i % 5 === 0).map((v) => (Number.isFinite(v) ? v.toFixed(0).padStart(3) : '  ·')).join('');
  console.log(`${String(r.s).padStart(2)}  ${r.voiced.toFixed(2)}   ${r.held.toFixed(2)} ${seg}`);
}
// meilleure fenêtre de 8 s pour la part de notes tenues
let bestStart = 0, bestHeld = -1;
for (let s = 0; s + 8 <= rows.length; s++) {
  const h = rows.slice(s, s + 8).reduce((a, r) => a + r.held, 0) / 8;
  if (h > bestHeld) { bestHeld = h; bestStart = s; }
}
const avgHeld = (t) => { const r = heldPerSecond(fullContour(t)); return r.reduce((a, x) => a + x.held, 0) / r.length; };
console.log(`\nSecondes les plus mélodiques : ${bestStart} à ${bestStart + 8} s de l'extrait (notes tenues ${(bestHeld * 100).toFixed(0)} %).`);
console.log('Part de notes tenues sur tout l\'extrait, par titre (chant > rap) :');
for (const t of [...index.tracks].sort((a, b) => avgHeld(b) - avgHeld(a))) console.log(`  ${(avgHeld(t) * 100).toFixed(0).padStart(3)} %  ${t.artist} — ${t.title}`);

// Auto-test par resynthèse
const RATE = 16000;
function resynth(contour, { transpose = 3, stretch = 1.15, base = 57 } = {}) {
  const per = Math.round(FRAME_SECONDS * stretch * RATE);
  const out = new Float32Array(contour.length * per);
  let phase = 0, seed = 7;
  for (let f = 0; f < contour.length; f++) {
    const v = contour[f];
    for (let i = 0; i < per; i++) {
      seed = (seed * 16807) % 2147483647;
      const noise = 0.03 * ((seed / 2147483647) * 2 - 1);
      if (!Number.isFinite(v)) { out[f * per + i] = noise; continue; }
      phase += (2 * Math.PI * 440 * 2 ** ((base + v + transpose - 69) / 12)) / RATE;
      out[f * per + i] = 0.5 * Math.sin(phase) + 0.2 * Math.sin(2 * phase) + noise;
    }
  }
  return out;
}
let ok = 0;
const lines = [];
for (const t of index.tracks) {
  const full = fullContour(t);
  const r = heldPerSecond(full);
  let s0 = 0, h0 = -1;
  for (let s = 0; s + 8 <= r.length; s++) { const h = r.slice(s, s + 8).reduce((a, x) => a + x.held, 0); if (h > h0) { h0 = h; s0 = s; } }
  const hum = pitchContour(resynth(full.slice(s0 * 25, (s0 + 8) * 25)), RATE);
  const res = matchHum(hum, index, 3);
  const rank = res.findIndex((x) => x.trackId === t.trackId) + 1;
  if (rank === 1) ok++;
  lines.push(`  ${rank === 1 ? '✓' : '✗'} rang ${rank || '>3'}  score ${res[0]?.score}  ${t.artist} — ${t.title} (passage ${s0}-${s0 + 8} s)`);
}
console.log(`\nAuto-test par resynthèse (+3 demi-tons, tempo −15 %) : ${ok}/${index.tracks.length} premiers`);
console.log(lines.join('\n'));
void analysis;

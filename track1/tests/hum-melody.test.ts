// Tests sans réseau du moteur de fredonnement : mélodies de synthèse (sinus + harmoniques).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pitchContour, matchHum, type MelodyIndex } from '../src/hum/melody.ts';

const RATE = 22050;

/** Une note = [demi-tons MIDI ou null pour un silence, durée en secondes]. */
type Note = [number | null, number];

function synth(notes: Note[], { transpose = 0, stretch = 1, noise = 0, seed = 1 } = {}): Float32Array {
  const total = notes.reduce((s, [, d]) => s + d * stretch, 0);
  const out = new Float32Array(Math.ceil(total * RATE));
  let pos = 0;
  let phase = 0;
  let rnd = seed;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (const [midi, dur] of notes) {
    const len = Math.round(dur * stretch * RATE);
    const hz = midi === null ? 0 : 440 * 2 ** ((midi + transpose - 69) / 12);
    for (let i = 0; i < len && pos < out.length; i++, pos++) {
      const env = Math.min(1, i / 200, (len - i) / 200);
      phase += (2 * Math.PI * hz) / RATE;
      const v = hz ? 0.5 * Math.sin(phase) + 0.25 * Math.sin(2 * phase) + 0.12 * Math.sin(3 * phase) : 0;
      out[pos] = v * env + noise * rand();
    }
  }
  return out;
}

const target: Note[] = [
  [62, 0.4], [64, 0.4], [66, 0.4], [67, 0.8], [null, 0.2], [69, 0.4], [67, 0.4], [66, 0.4], [64, 0.8], [null, 0.2],
  [62, 0.4], [69, 0.4], [71, 0.6], [69, 0.6], [null, 0.2], [67, 0.4], [66, 0.4], [64, 0.4], [62, 1.0],
];

function randomMelody(seed: number, length = 22): Note[] {
  let s = seed;
  const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const notes: Note[] = [];
  let p = 60 + Math.floor(r() * 8);
  for (let i = 0; i < length; i++) {
    if (r() < 0.12) notes.push([null, 0.2]);
    p = Math.max(52, Math.min(76, p + Math.round((r() - 0.5) * 9)));
    notes.push([p, [0.3, 0.4, 0.6, 0.8][Math.floor(r() * 4)]]);
  }
  return notes;
}

function windows(contour: number[], seconds = 12, hop = 4): number[][] {
  const frames = Math.round(seconds / 0.04);
  const step = Math.round(hop / 0.04);
  const out: number[][] = [];
  for (let s = 0; s === 0 || s + frames <= contour.length; s += step) out.push(contour.slice(s, s + frames));
  return out;
}

test('pitchContour suit une note tenue et la centre sur la médiane', () => {
  const c = pitchContour(synth([[57, 1], [64, 1]]), RATE);
  const voiced = c.filter(Number.isFinite);
  assert.ok(voiced.length > 35, `trop peu de trames voisées : ${voiced.length}`);
  const low = c.slice(5, 20).filter(Number.isFinite);
  const high = c.slice(30, 45).filter(Number.isFinite);
  const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  assert.ok(Math.abs(avg(high) - avg(low) - 7) < 0.3, `quinte attendue, écart ${avg(high) - avg(low)}`);
});

test('pitchContour marque les silences en NaN', () => {
  const c = pitchContour(synth([[60, 0.6], [null, 0.6], [60, 0.6]]), RATE);
  const middle = c.slice(18, 27);
  assert.ok(middle.every((v) => Number.isNaN(v)), `silence attendu : ${middle}`);
  const silent = pitchContour(new Float32Array(RATE), RATE);
  assert.ok(silent.length > 0 && silent.every((v) => Number.isNaN(v)));
});

test('matchHum : la mélodie transposée et étirée sort première parmi des leurres', () => {
  const tracks: MelodyIndex['tracks'] = [];
  for (let i = 0; i < 12; i++) {
    const intro = randomMelody(1000 + i, 10);
    const notes = i === 5 ? [...intro, ...target, ...randomMelody(77, 8)] : randomMelody(i + 1, 50);
    tracks.push({ trackId: 100 + i, title: `t${i}`, artist: 'a', contours: windows(pitchContour(synth(notes, { noise: 0.02, seed: i + 3 }), RATE)) });
  }
  const index: MelodyIndex = { version: 1, tracks };
  const hum = pitchContour(synth(target, { transpose: -5, stretch: 1.25, noise: 0.05, seed: 9 }), RATE);
  const res = matchHum(hum, index, 3);
  assert.equal(res.length, 3);
  assert.equal(res[0].trackId, 105, JSON.stringify(res));
  assert.ok(res[0].score > res[1].score);
});

test('matchHum : fredonnement vide ou entièrement non voisé → aucun résultat, pas d’exception', () => {
  const index: MelodyIndex = { version: 1, tracks: [{ trackId: 1, title: 't', artist: 'a', contours: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]] }] };
  assert.deepEqual(matchHum([], index), []);
  assert.deepEqual(matchHum([NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN], index), []);
});

test('matchHum accepte les null d’un index relu depuis le JSON', () => {
  const contour = [0, 0, 2, 2, null, null, 4, 4, 5, 5, 4, 4, 2, 2, 0, 0] as unknown as number[];
  const index: MelodyIndex = { version: 1, tracks: [{ trackId: 7, title: 't', artist: 'a', contours: [contour] }] };
  const res = matchHum([1, 1, 3, 3, 5, 5, 6, 6, 5, 5, 3, 3], index);
  assert.equal(res[0].trackId, 7);
  assert.ok(res[0].score >= 0 && res[0].score <= 1, String(res[0].score));
});

test('saillance : la mélodie d’un mix (mélodie + basse + bruit) est retrouvée par un fredonnement YIN', () => {
  const mix = (notes: Note[], seed: number) => {
    const lead = synth(notes, { noise: 0.03, seed });
    const total = notes.reduce((s, [, d]) => s + d, 0);
    const bassNotes: Note[] = [];
    for (let t = 0, i = 0; t < total; t += 0.5, i++) bassNotes.push([[38, 43, 45, 41][i % 4], 0.5]);
    const bass = synth(bassNotes, { seed: seed + 1 });
    return lead.map((v, i) => v + 0.6 * (bass[i] ?? 0));
  };
  const tracks: MelodyIndex['tracks'] = [];
  for (let i = 0; i < 10; i++) {
    const notes = i === 3 ? [...randomMelody(500, 8), ...target, ...randomMelody(501, 8)] : randomMelody(200 + i, 45);
    tracks.push({ trackId: i, title: `t${i}`, artist: 'a', contours: windows(pitchContour(mix(notes, i + 11), RATE, { method: 'salience' })) });
  }
  const hum = pitchContour(synth(target, { transpose: 4, stretch: 0.85, noise: 0.05, seed: 4 }), RATE);
  const res = matchHum(hum, { version: 1, tracks }, 3);
  assert.equal(res[0].trackId, 3, JSON.stringify(res));
});

// ---------- calibrage : fredonnement humanisé, son présent ou absent d'un grand index ----------

function rng(seed: number) {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return { r, g: () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()) };
}

/** Courbe « extraite d'un morceau » (30 s, trames de 40 ms) : notes, silences, bruit d'extraction et sauts parasites. */
function songContour(seed: number): number[] {
  const { r, g } = rng(seed);
  const out: number[] = [];
  let p = 0;
  while (out.length < 750) {
    if (r() < 0.1) { for (let i = 0; i < 4 + r() * 8; i++) out.push(NaN); continue; }
    p = Math.max(-7, Math.min(7, p + Math.round((r() - 0.5) * 8)));
    const len = [6, 8, 10, 15, 20][Math.floor(r() * 5)];
    for (let i = 0; i < len; i++) out.push(r() < 0.04 ? p + (r() < 0.5 ? 12 : -5) : p + g() * 0.2);
  }
  return out.slice(0, 750);
}

/** Fredonnement de mémoire d'un passage de 9 s : transposé, tempo flottant, dérive, vibrato, bruit, respirations. */
function humanHum(c: number[], seed: number): number[] {
  const { r, g } = rng(seed);
  const start = Math.floor(r() * (c.length - 225));
  const src = c.slice(start, start + 225);
  const out: number[] = [];
  const transpose = (r() - 0.5) * 12;
  let t = 0, rate = 0.75 + r() * 0.6, drift = 0, ph = 0;
  while (t < src.length - 1) {
    const v = src[Math.floor(t)];
    drift = Math.max(-1, Math.min(1, drift + g() * 0.04));
    ph += 2 * Math.PI * 5.5 * 0.04;
    out.push(Number.isFinite(v) ? v + transpose + drift + 0.3 * Math.sin(ph) + g() * 0.25 : NaN);
    rate = Math.max(0.6, Math.min(1.6, rate + g() * 0.02));
    t += 1 / rate;
  }
  return out;
}

test('calibrage : un son présent est trouvé (≥ 0,75), un son absent ne l’est pas', () => {
  const tracks: MelodyIndex['tracks'] = [];
  for (let i = 0; i < 400; i++) tracks.push({ trackId: i + 1, title: '', artist: '', contours: [songContour(1000 + i)] });
  const index: MelodyIndex = { version: 1, tracks };
  let found = 0, top1 = 0, falsePos = 0;
  for (let q = 0; q < 12; q++) {
    const id = 1 + q * 31;
    const res = matchHum(humanHum(tracks[id - 1].contours[0], 50 + q), index, 3);
    if (res[0]?.trackId === id) top1++;
    if (res[0]?.trackId === id && res[0].score >= 0.75) found++;
    const absent = matchHum(humanHum(songContour(9000 + q), 70 + q), index, 3);
    if ((absent[0]?.score ?? 0) >= 0.75) falsePos++;
  }
  assert.ok(top1 >= 10, `premiers : ${top1}/12`);
  assert.ok(found >= 9, `trouvés : ${found}/12`);
  assert.ok(falsePos <= 1, `faux positifs : ${falsePos}/12`);
});

test('titres prioritaires : un titre de la démo est cherché d’abord parmi eux, un son absent reste introuvable', () => {
  const tracks: MelodyIndex['tracks'] = [];
  for (let i = 0; i < 400; i++) tracks.push({ trackId: i + 1, title: '', artist: '', contours: [songContour(3000 + i)] });
  const priority = Array.from({ length: 20 }, (_, j) => 1 + j * 20);
  const withPriority: MelodyIndex = { version: 1, tracks, priority };
  const plain: MelodyIndex = { version: 1, tracks };
  let foundPriority = 0, foundPlain = 0, falsePos = 0;
  for (let q = 0; q < 8; q++) {
    const id = priority[q * 2];
    const hum = humanHum(tracks[id - 1].contours[0], 300 + q);
    const a = matchHum(hum, withPriority, 3);
    const b = matchHum(hum, plain, 3);
    if (a[0]?.trackId === id && a[0].score >= 0.75) foundPriority++;
    if (b[0]?.trackId === id && b[0].score >= 0.75) foundPlain++;
    if ((matchHum(humanHum(songContour(8000 + q), 400 + q), withPriority, 3)[0]?.score ?? 0) >= 0.75) falsePos++;
  }
  assert.ok(foundPriority >= foundPlain, `prioritaires ${foundPriority} < sans priorité ${foundPlain}`);
  assert.ok(foundPriority >= 5, `trouvés : ${foundPriority}/8 (sans priorité ${foundPlain}, faux positifs ${falsePos})`);
  assert.ok(falsePos <= 1, `faux positifs : ${falsePos}/8`);
});

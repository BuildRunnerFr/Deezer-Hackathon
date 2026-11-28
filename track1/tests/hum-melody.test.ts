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
  assert.ok(res[0].score > 0.9, String(res[0].score));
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

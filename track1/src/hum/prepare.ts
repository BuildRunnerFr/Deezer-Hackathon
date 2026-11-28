// Préparation d'un fredonnement avant ACRCloud. Chaque réglage a été mesuré par le banc d'essai (scripts/hum/banc.ts,
// résultats dans data/hum/banc/RESUME.md) et n'est activé par défaut que s'il améliorait le top 1 sur les fredonnements de
// synthèse ET sur les vrais essais de l'équipe (voir PREPARE_DEFAULTS).
//   trim      : retire le silence du début et de la fin (énergie par tranche de 20 ms sous un seuil relatif).
//   band      : filtre de bande voix (passe-haut 80 Hz : souffle et vibrations du téléphone ; passe-bas 4 kHz).
//   normalize : niveau RMS ramené à -20 dBFS, crête limitée à 0,95.
//   loopTo    : si le fredonnement dure moins que loopTo secondes, il est répété (fondu de 40 ms) jusqu'à cette durée.
//               L'empreinte de fredonnement d'ACRCloud analyse 12 s ; un air court répété donne plus de matière.
// Sans option, l'enregistrement est renvoyé tel quel. Un WAV illisible est renvoyé tel quel (ACRCloud tranchera).
import {decodeWav, encodeWav} from './wav.ts';

export type Treatment = {trim?: boolean; band?: boolean; normalize?: boolean; loopTo?: number};
// windows : plusieurs préparations envoyées en parallèle à ACRCloud (une requête chacune), puis fusionnées (mergeWindows).
export type PrepareOptions = Treatment & {windows?: Treatment[]};
export const PREPARE_DEFAULTS: PrepareOptions = {};

const FRAME_S = 0.02;

// Biquad (formules de Robert Bristow-Johnson), appliqué sur place.
function biquad(x: Float32Array, sr: number, type: 'hp' | 'lp', f0: number): void {
  const w = 2 * Math.PI * f0 / sr, cos = Math.cos(w), alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const b = type === 'hp' ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2] : [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  const a0 = 1 + alpha, a1 = -2 * cos, a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i];
    const y0 = (b[0] * x0 + b[1] * x1 + b[2] * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0; x[i] = y0;
  }
}

// Bornes [début, fin[ (en échantillons) de la partie non silencieuse : seuil à 10 % de la RMS des tranches fortes (95e centile),
// et au moins -50 dBFS ; on garde 100 ms avant et 150 ms après.
export function voicedBounds(x: Float32Array, sr: number): [number, number] {
  const n = Math.max(1, Math.round(FRAME_S * sr));
  const rms: number[] = [];
  for (let i = 0; i < x.length; i += n) {
    let s = 0; const end = Math.min(x.length, i + n);
    for (let j = i; j < end; j++) s += x[j] * x[j];
    rms.push(Math.sqrt(s / Math.max(1, end - i)));
  }
  const loud = [...rms].sort((a, b) => a - b)[Math.floor(rms.length * 0.95)] ?? 0;
  const threshold = Math.max(0.1 * loud, 10 ** (-50 / 20));
  const first = rms.findIndex(r => r >= threshold);
  if (first < 0) return [0, x.length];
  let last = rms.length - 1;
  while (last > first && rms[last] < threshold) last--;
  return [Math.max(0, first * n - Math.round(0.1 * sr)), Math.min(x.length, (last + 1) * n + Math.round(0.15 * sr))];
}

export function loopTo(x: Float32Array, sr: number, seconds: number): Float32Array {
  const target = Math.round(seconds * sr);
  if (x.length >= target || x.length < sr) return x; // déjà assez long, ou trop court pour une boucle crédible (< 1 s)
  const fade = Math.min(Math.round(0.04 * sr), Math.floor(x.length / 4));
  const out = new Float32Array(target);
  let pos = 0;
  while (pos < target) {
    for (let i = 0; i < x.length && pos + i < target; i++) {
      const fadeIn = pos > 0 && i < fade ? i / fade : 1;
      const v = x[i] * fadeIn;
      if (pos > 0 && i < fade) out[pos + i] += v; else out[pos + i] = v;
    }
    // la fin de chaque copie est atténuée sur `fade` échantillons, recouverts par le début de la suivante
    const end = Math.min(target, pos + x.length);
    if (end < target) for (let i = 0; i < fade; i++) out[end - fade + i] *= 1 - i / fade;
    pos += x.length - fade;
  }
  return out;
}

export function prepareHum(wav: Buffer, opts: PrepareOptions = PREPARE_DEFAULTS): Buffer[] {
  const out = (opts.windows?.length ? opts.windows : [opts]).map(t => treat(wav, t));
  return out.filter((w, i) => out.findIndex(o => o.equals(w)) === i); // deux préparations identiques : une seule requête
}

// Fusion des réponses : par titre, la meilleure confiance (et le passage donné par cette réponse-là).
export function mergeWindows<T extends {trackId: number; confidence: number}>(lists: T[][]): T[] {
  const byId = new Map<number, T>();
  for (const c of lists.flat()) {const prev = byId.get(c.trackId); if (!prev || c.confidence > prev.confidence) byId.set(c.trackId, c);}
  return [...byId.values()].sort((a, b) => b.confidence - a.confidence);
}

export function treat(wav: Buffer, opts: Treatment): Buffer {
  if (!opts.trim && !opts.band && !opts.normalize && !opts.loopTo) return wav;
  let pcm;
  try {pcm = decodeWav(wav);} catch {return wav;}
  const sr = pcm.sampleRate;
  let x: Float32Array = Float32Array.from(pcm.samples);
  if (opts.band) {
    biquad(x, sr, 'hp', 80);
    if (sr > 8500) biquad(x, sr, 'lp', 4000);
  }
  if (opts.trim) {
    const [a, b] = voicedBounds(x, sr);
    if (b - a >= sr) x = x.slice(a, b); // jamais moins d'une seconde
  }
  if (opts.normalize) {
    let s = 0, peak = 0;
    for (const v of x) {s += v * v; peak = Math.max(peak, Math.abs(v));}
    const rms = Math.sqrt(s / Math.max(1, x.length));
    if (rms > 1e-5) {
      const gain = Math.min(10 ** (-20 / 20) / rms, 0.95 / Math.max(peak, 1e-9));
      for (let i = 0; i < x.length; i++) x[i] *= gain;
    }
  }
  if (opts.loopTo) x = loopTo(x, sr, opts.loopTo);
  return encodeWav(x, sr);
}

// Moteur local de recherche par fredonnement.
// 1. pitchContour : courbe de hauteur (en demi-tons, relative à la médiane) d'un signal audio, une valeur par trame de 40 ms.
// 2. matchHum : compare la courbe d'un fredonnement aux courbes mélodiques d'un index et classe les titres.
// Fonctions pures, sans réseau. Le « contour » est une suite de hauteurs ; NaN (ou null dans le JSON) = trame non voisée
// (silence, bruit, consonne : pas de hauteur stable).

export type MelodyIndex = {
  version: 1;
  tracks: { trackId: number; title: string; artist: string; contours: number[][] }[];
};

export type HumMatch = { trackId: number; score: number };

export const FRAME_SECONDS = 0.04;
const ANALYSIS_RATE = 11025; // on ramène le signal vers ~11 kHz : assez pour une voix, 4 fois moins de calcul
const MIN_HZ = 70;
const MAX_HZ = 1000;

/** Moyenne par blocs (filtre passe-bas grossier + décimation) jusqu'à environ ANALYSIS_RATE. */
function downsample(samples: Float32Array, sampleRate: number): { x: Float32Array; rate: number } {
  const factor = Math.max(1, Math.floor(sampleRate / ANALYSIS_RATE));
  if (factor === 1) return { x: samples, rate: sampleRate };
  const n = Math.floor(samples.length / factor);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const o = i * factor;
    for (let k = 0; k < factor; k++) s += samples[o + k];
    x[i] = s / factor;
  }
  return { x, rate: sampleRate / factor };
}

/** YIN (de Cheveigné & Kawahara, 2002) sur une trame : fréquence fondamentale en Hz, ou NaN si la trame n'est pas périodique. */
function yin(x: Float32Array, start: number, w: number, tauMin: number, tauMax: number, rate: number, threshold: number): number {
  const d = new Float64Array(tauMax + 2);
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    let s = 0;
    for (let i = 0; i < w; i++) {
      const diff = x[start + i] - x[start + i + tau];
      s += diff * diff;
    }
    d[tau] = s;
  }
  // différence normalisée par la moyenne cumulée
  let running = 0;
  const cmnd = new Float64Array(tauMax + 2);
  cmnd[0] = 1;
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    running += d[tau];
    cmnd[tau] = running > 0 ? (d[tau] * tau) / running : 1;
  }
  let best = -1;
  for (let tau = tauMin; tau <= tauMax; tau++) {
    if (cmnd[tau] < threshold) {
      while (tau + 1 <= tauMax && cmnd[tau + 1] < cmnd[tau]) tau++;
      best = tau;
      break;
    }
  }
  if (best < 0) return NaN;
  // interpolation parabolique autour du minimum
  const a = cmnd[best - 1] ?? cmnd[best];
  const b = cmnd[best];
  const c = cmnd[best + 1] ?? cmnd[best];
  const den = a - 2 * b + c;
  const shift = den !== 0 ? (0.5 * (a - c)) / den : 0;
  return rate / (best + (Math.abs(shift) < 1 ? shift : 0));
}

function median(values: number[]): number {
  const v = values.filter((x) => Number.isFinite(x)).sort((p, q) => p - q);
  if (!v.length) return NaN;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** Filtre médian sur les seules trames voisées (les NaN restent NaN), qui efface les sauts d'octave isolés. */
function medianSmooth(c: number[], radius: number): number[] {
  return c.map((v, i) => {
    if (!Number.isFinite(v)) return NaN;
    const win: number[] = [];
    for (let k = i - radius; k <= i + radius; k++) if (k >= 0 && k < c.length && Number.isFinite(c[k])) win.push(c[k]);
    return median(win);
  });
}

/** Retire les îlots voisés trop courts (moins de minRun trames) : souvent des artefacts. */
function dropShortRuns(c: number[], minRun: number): number[] {
  const out = c.slice();
  let i = 0;
  while (i < out.length) {
    if (!Number.isFinite(out[i])) { i++; continue; }
    let j = i;
    while (j < out.length && Number.isFinite(out[j])) j++;
    if (j - i < minRun) for (let k = i; k < j; k++) out[k] = NaN;
    i = j;
  }
  return out;
}

/** FFT radix 2 en place (re, im de longueur puissance de 2). */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/**
 * Hauteur de la mélodie principale dans un morceau mixé (voix + instruments), par saillance harmonique :
 * pour chaque hauteur candidate (110 à 880 Hz, pas d'un quart de demi-ton) on additionne l'énergie des pics
 * du spectre situés sur ses 8 premières harmoniques. La meilleure candidate gagne ; une trame est voisée si sa
 * saillance dépasse la moyenne du morceau moins `voicing` écarts-types. Renvoie des notes MIDI (NaN si non voisé).
 */
function salienceMidi(x: Float32Array, rate: number, hop: number, voicing: number): number[] {
  const N = 2048;
  const half = N / 2;
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  const binHz = rate / N;
  const cands: number[] = [];
  for (let m = 45; m <= 81; m += 0.25) cands.push(m);
  const frames = Math.max(0, Math.floor((x.length - N) / hop) + 1);
  const best: number[] = new Array(frames).fill(NaN);
  const sal = new Float64Array(frames);
  const re = new Float64Array(N), im = new Float64Array(N), mag = new Float64Array(half);
  const peakE = new Float64Array(half);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { re[i] = x[f * hop + i] * win[i]; im[i] = 0; }
    fft(re, im);
    let maxMag = 0;
    for (let k = 0; k < half; k++) { mag[k] = Math.hypot(re[k], im[k]); if (mag[k] > maxMag) maxMag = mag[k]; }
    if (maxMag === 0) continue;
    // pics locaux entre 150 et 4000 Hz, énergie en dB au-dessus de (max − 40 dB)
    peakE.fill(0);
    const lo = Math.ceil(150 / binHz), hi = Math.min(half - 2, Math.floor(4000 / binHz));
    for (let k = lo; k <= hi; k++) {
      if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) {
        const db = 20 * Math.log10(mag[k] / maxMag) + 40;
        if (db > 0) peakE[k] = db;
      }
    }
    let bestS = 0, bestM = NaN;
    for (const m of cands) {
      const f0 = 440 * 2 ** ((m - 69) / 12);
      let s = 0;
      for (let h = 1; h <= 8; h++) {
        const center = (h * f0) / binHz;
        if (center >= hi) break;
        const tol = Math.max(1, center * 0.03); // ± un demi-ton
        let e = 0;
        for (let k = Math.max(lo, Math.floor(center - tol)); k <= Math.ceil(center + tol); k++) if (peakE[k] > e) e = peakE[k];
        s += e * 0.8 ** (h - 1);
      }
      if (s > bestS) { bestS = s; bestM = m; }
    }
    sal[f] = bestS;
    best[f] = bestM;
  }
  const active = Array.from(sal).filter((v) => v > 0);
  const mean = active.reduce((a, b) => a + b, 0) / Math.max(1, active.length);
  const sd = Math.sqrt(active.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, active.length));
  return best.map((m, f) => (sal[f] > 0 && sal[f] >= mean - voicing * sd ? m : NaN));
}

/** Ramène vers une médiane glissante (± 1 s) les valeurs qui en sont à plus de 7 demi-tons : erreurs d'octave. */
function foldOctaves(c: number[], radius: number): number[] {
  return c.map((v, i) => {
    if (!Number.isFinite(v)) return NaN;
    const local = median(c.slice(Math.max(0, i - radius), i + radius + 1));
    let out = v;
    while (out - local > 7) out -= 12;
    while (local - out > 7) out += 12;
    return out;
  });
}

export type ContourOptions = {
  /** 'yin' (défaut) pour une voix seule (le fredonnement) ; 'salience' pour un morceau mixé (les extraits Deezer). */
  method?: 'yin' | 'salience';
  threshold?: number;
  silenceRatio?: number;
  voicing?: number;
};

/**
 * Courbe de hauteur : une valeur par trame de 40 ms, en demi-tons relatifs à la médiane des trames voisées,
 * NaN si la trame est non voisée (silence ou pas de hauteur stable). Lissée par un filtre médian.
 */
export function pitchContour(samples: Float32Array, sampleRate: number, options: ContourOptions = {}): number[] {
  const threshold = options.threshold ?? 0.2;
  const silenceRatio = options.silenceRatio ?? 0.05;
  const { x, rate } = downsample(samples, sampleRate);
  if (options.method === 'salience') {
    const hop = Math.round(FRAME_SECONDS * rate);
    const midi = salienceMidi(x, rate, hop, options.voicing ?? 0.6);
    const smooth = dropShortRuns(medianSmooth(foldOctaves(midi, 25), 2), 3);
    const m = median(smooth);
    return smooth.map((v) => (Number.isFinite(v) ? Math.round((v - m) * 100) / 100 : NaN));
  }
  const hop = Math.round(FRAME_SECONDS * rate);
  const w = hop;
  const tauMin = Math.max(2, Math.floor(rate / MAX_HZ));
  const tauMax = Math.ceil(rate / MIN_HZ);
  const frames = Math.max(0, Math.floor((x.length - w - tauMax - 2) / hop) + 1);

  const rms = new Float64Array(frames);
  let maxRms = 0;
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let i = 0; i < w; i++) s += x[f * hop + i] ** 2;
    rms[f] = Math.sqrt(s / w);
    if (rms[f] > maxRms) maxRms = rms[f];
  }

  const raw: number[] = [];
  for (let f = 0; f < frames; f++) {
    if (maxRms === 0 || rms[f] < silenceRatio * maxRms) { raw.push(NaN); continue; }
    const hz = yin(x, f * hop, w, tauMin, tauMax, rate, threshold);
    raw.push(Number.isFinite(hz) && hz >= MIN_HZ && hz <= MAX_HZ ? 69 + 12 * Math.log2(hz / 440) : NaN);
  }
  const smooth = dropShortRuns(medianSmooth(raw, 2), 3);
  const m = median(smooth);
  return smooth.map((v) => (Number.isFinite(v) ? Math.round((v - m) * 100) / 100 : NaN));
}

// ---------- appariement ----------

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Prépare une courbe pour la comparaison : on ne garde que les trames voisées (les silences et les respirations
 * ne comptent pas, ce qui absorbe déjà une partie des écarts de rythme), on moyenne par paires (trames de 80 ms)
 * et on recentre sur la médiane (insensible à la tonalité).
 */
function prepare(contour: (number | null)[]): Float64Array {
  const voiced = contour.filter(isNum);
  const out: number[] = [];
  for (let i = 0; i + 1 < voiced.length; i += 2) out.push((voiced[i] + voiced[i + 1]) / 2);
  const m = median(out);
  return Float64Array.from(out, (v) => v - m);
}

const CLIP = 3; // un écart de plus de 3 demi-tons coûte autant qu'une note fausse : robuste aux erreurs d'octave
const OFFSETS = [-3, -2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3];

/**
 * DTW de sous-séquence : le fredonnement entier (h) est aligné sur une portion libre de la référence (r).
 * Pas autorisés (1,1), (1,2), (2,1) : la pente reste entre 1/2 et 2, donc on tolère un tempo deux fois
 * plus lent ou plus rapide sans laisser une note s'étaler sur tout le fredonnement.
 * Renvoie l'écart moyen en demi-tons par trame du fredonnement.
 */
function subsequenceDtw(h: Float64Array, r: Float64Array, offset: number): number {
  const n = h.length;
  const m = r.length;
  const INF = Infinity;
  let prev2 = new Float64Array(m).fill(INF);
  let prev = new Float64Array(m).fill(INF);
  let cur = new Float64Array(m);
  const cost = (i: number, j: number) => Math.min(CLIP, Math.abs(h[i] - offset - r[j]));
  for (let j = 0; j < m; j++) prev[j] = cost(0, j); // départ libre
  for (let i = 1; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const c = cost(i, j);
      let best = INF;
      if (j >= 1 && prev[j - 1] < best) best = prev[j - 1];
      if (j >= 2 && prev[j - 2] < best) best = prev[j - 2];
      if (i >= 2 && j >= 1) {
        const v = prev2[j - 1] + cost(i - 1, j);
        if (v < best) best = v;
      }
      cur[j] = best + c;
    }
    const t = prev2; prev2 = prev; prev = cur; cur = t;
  }
  let end = INF;
  for (let j = 0; j < m; j++) if (prev[j] < end) end = prev[j]; // arrivée libre
  return end / n;
}

/**
 * Classe les titres de l'index par ressemblance mélodique avec le fredonnement.
 * score ∈ ]0, 1] : 1 = même contour ; on prend la meilleure fenêtre de chaque titre.
 */
export function matchHum(hum: number[], index: MelodyIndex, k = 5): HumMatch[] {
  const h = prepare(hum);
  if (h.length < 4) return [];
  const results: HumMatch[] = [];
  for (const track of index.tracks) {
    let best = Infinity;
    for (const contour of track.contours) {
      const r = prepare(contour);
      if (r.length < Math.ceil(h.length / 2)) continue; // pente maximale 2 : la référence doit couvrir au moins n/2 trames
      for (const off of OFFSETS) {
        const d = subsequenceDtw(h, r, off);
        if (d < best) best = d;
      }
    }
    if (Number.isFinite(best)) results.push({ trackId: track.trackId, score: Math.round((1 - best / CLIP) * 1000) / 1000 });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, k);
}

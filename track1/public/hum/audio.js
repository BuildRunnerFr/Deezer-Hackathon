// Fonctions audio pures du fredonnement : sans DOM, testées par tests/hum-front.test.ts.
// Rééchantillonnage, encodage WAV, niveau, hauteur estimée, détection du silence, réponse du serveur.

/** Moyenne par paquets : `input` (Float32, `from` Hz) vers `to` Hz. Le moyennage sert de filtre anti-repliement simple. */
export function downsample(input, from, to) {
  if (to >= from) return Float32Array.from(input);
  const ratio = from / to, out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio), b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let s = 0; for (let k = a; k < b; k++) s += input[k];
    out[i] = s / Math.max(1, b - a);
  }
  return out;
}

/** Échantillons flottants (-1..1) → fichier WAV PCM 16 bits mono. Renvoie un ArrayBuffer. */
export function encodeWav(samples, rate) {
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return buf;
}

/** Niveau efficace (RMS) d'une trame. */
export function rms(frame) {
  let s = 0; for (let i = 0; i < frame.length; i++) s += frame[i] * frame[i];
  return frame.length ? Math.sqrt(s / frame.length) : 0;
}

/**
 * Hauteur fondamentale estimée par autocorrélation normalisée (voix : 70 à 1000 Hz).
 * Renvoie la fréquence en Hz, ou 0 si la trame est trop faible ou pas assez périodique.
 */
export function estimatePitch(frame, rate, { min = 70, max = 1000, gate = 0.01, clarity = 0.6 } = {}) {
  if (rms(frame) < gate) return 0;
  const lo = Math.max(2, Math.floor(rate / max)), hi = Math.min(frame.length - 2, Math.ceil(rate / min));
  let best = 0, bestLag = 0;
  const corr = new Float32Array(hi + 2);
  for (let lag = lo - 1; lag <= hi + 1; lag++) {
    let c = 0, e1 = 0, e2 = 0;
    for (let i = 0; i + lag < frame.length; i++) { c += frame[i] * frame[i + lag]; e1 += frame[i] * frame[i]; e2 += frame[i + lag] * frame[i + lag]; }
    corr[lag] = c / (Math.sqrt(e1 * e2) || 1);
  }
  // premier pic au-dessus du seuil (évite les sous-harmoniques), sinon le meilleur
  for (let lag = lo; lag <= hi; lag++) {
    if (corr[lag] > corr[lag - 1] && corr[lag] >= corr[lag + 1] && corr[lag] > best) {
      best = corr[lag]; bestLag = lag;
      if (best > 0.9) break;
    }
  }
  if (best < clarity || !bestLag) return 0;
  // interpolation parabolique autour du pic
  const a = corr[bestLag - 1], b = corr[bestLag], c = corr[bestLag + 1];
  const shift = (a - 2 * b + c) ? 0.5 * (a - c) / (a - 2 * b + c) : 0;
  return rate / (bestLag + shift);
}

/**
 * Détecteur de fin de phrase. On lui passe le niveau de chaque trame et sa durée.
 * Le seuil s'adapte au bruit des 300 premières ms (×3, au moins `floor`).
 * Renvoie { voiced, stop } : `stop` passe à true après `silenceMs` de silence une fois la voix détectée,
 * jamais avant `minMs` (une prise trop courte ne se reconnaît pas).
 */
export function createSilenceDetector({ silenceMs = 1500, minMs = 8000, floor = 0.015, calibrateMs = 300 } = {}) {
  let t = 0, noise = 0, noiseN = 0, voiced = false, quiet = 0;
  return {
    push(level, frameMs) {
      t += frameMs;
      if (t <= calibrateMs) { noise += level; noiseN++; }
      const threshold = Math.max(floor, noiseN ? (noise / noiseN) * 3 : floor);
      if (level >= threshold) { voiced = true; quiet = 0; } else if (voiced) quiet += frameMs;
      return { voiced, stop: voiced && t >= minMs && quiet >= silenceMs, threshold };
    },
    get voiced() { return voiced; },
  };
}

/** Hauteur en Hz → demi-tons MIDI (69 = la 440). */
export const hzToMidi = (hz) => 69 + 12 * Math.log2(hz / 440);

/** Regroupe les trames par tranches de `bucketMs` : { t, level, midi } (midi = null si la tranche est muette). */
export function bucketFrames(frames, bucketMs = 140) {
  const out = [];
  for (const f of frames) {
    const k = Math.floor(f.t / bucketMs);
    const b = (out[k] ??= { t: k * bucketMs, level: 0, sum: 0, n: 0, count: 0 });
    b.level = Math.max(b.level, f.level); b.count++;
    if (f.pitch > 0) { b.sum += hzToMidi(f.pitch); b.n++; }
  }
  return out.filter(Boolean).map((b) => ({ t: b.t, level: b.level, midi: b.n ? b.sum / b.n : null }));
}

/** Note MIDI → ordonnée, les aigus en haut ; `lo`/`hi` bornent la tessiture affichée. */
export function midiToY(midi, lo, hi, top, bottom) {
  const k = Math.max(0, Math.min(1, (midi - lo) / Math.max(1, hi - lo)));
  return bottom - k * (bottom - top);
}

/**
 * Résume un contour (trames { level, pitch }) en `n` barres 0..1 pour une miniature « ton air ».
 * Les trames muettes comptent pour 0 ; la hauteur est normalisée entre la plus basse et la plus haute note.
 */
export function contourBars(frames, n = 12) {
  const voiced = frames.filter((f) => f.pitch > 0).map((f) => hzToMidi(f.pitch));
  if (!voiced.length) return new Array(n).fill(0);
  const lo = Math.min(...voiced), hi = Math.max(...voiced), span = Math.max(1, hi - lo);
  return Array.from({ length: n }, (_, k) => {
    const part = frames.slice(Math.floor((k * frames.length) / n), Math.floor(((k + 1) * frames.length) / n)).filter((f) => f.pitch > 0);
    if (!part.length) return 0;
    const m = part.reduce((s, f) => s + hzToMidi(f.pitch), 0) / part.length;
    return 0.15 + 0.85 * ((m - lo) / span);
  });
}

/**
 * Remet en forme la réponse de /api/hum et /api/hum/refine :
 * { kind, transcript?, candidates: [{ trackId, title, artist, artistId?, cover?, confidence, source }], found }.
 * Candidats sans identifiant ou sans titre écartés, triés par confiance, 3 au plus.
 * Si `found` manque, il vaut « premier candidat à 0,75 ou plus ».
 */
export function normalizeResponse(data) {
  if (!data || typeof data !== 'object') throw new Error('réponse vide');
  const list = Array.isArray(data.candidates) ? data.candidates : [];
  const candidates = list
    .filter((c) => c && (typeof c.trackId === 'string' || typeof c.trackId === 'number') && String(c.trackId) && typeof c.title === 'string')
    .map((c) => ({
      trackId: String(c.trackId), title: c.title, artist: typeof c.artist === 'string' ? c.artist : '',
      artistId: c.artistId != null && c.artistId !== '' ? String(c.artistId) : undefined,
      cover: typeof c.cover === 'string' && /^https:\/\//.test(c.cover) ? c.cover : undefined,
      preview: typeof c.preview === 'string' && /^https:\/\/[a-z0-9-]+\.dzcdn\.net\//.test(c.preview) ? c.preview : undefined,
      why: typeof c.why === 'string' ? c.why : undefined,
      startMs: Number.isFinite(Number(c.startMs)) && Number(c.startMs) > 0 ? Math.round(Number(c.startMs)) : undefined,
      confidence: Math.max(0, Math.min(1, Number(c.confidence) || 0)), source: typeof c.source === 'string' ? c.source : '',
    }))
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 3);
  const found = typeof data.found === 'boolean' ? data.found && candidates.length > 0 : (candidates[0]?.confidence ?? 0) >= 0.75;
  return { kind: data.kind === 'speech' ? 'speech' : 'hum', transcript: typeof data.transcript === 'string' ? data.transcript : undefined, candidates, found };
}

/** Le mot qui accompagne la confiance sur la carte du candidat. */
export function verdict(confidence) {
  if (confidence >= 0.85) return 'Pile dessus';
  if (confidence >= 0.6) return 'Ça y ressemble';
  return 'Peut-être';
}

const bare = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]+/g, ' ').trim();
const OPENING_END = /^(deja|musique|chanson|son|morceau|titre|quoi)$/;

/**
 * Fin (en secondes) de la question d'ouverture (« Deezer, c'est quoi cette musique déjà ? »), d'après les mots datés de
 * la transcription ; 0 s'il n'y en a pas. Seule cette phrase est coupée : des paroles chantées ensuite restent, alors que
 * couper à la fin du dernier mot transcrit les retirait avec l'air.
 */
export function openingEnd(words = []) {
  const head = words.slice(0, 12).flatMap((w) => bare(w.text).split(' ').filter(Boolean).map((t) => ({ t, start: Number(w.start), stop: Number(w.stop) })));
  const has = (re) => head.some((w) => re.test(w.t));
  const asked = has(/^quoi$/) && has(/^(deezer|musique|chanson|son|morceau|titre)$/);
  if (!asked) return 0;
  const quoi = head.findIndex((w) => w.t === 'quoi');
  let end = head[quoi].stop;
  for (let i = quoi + 1; i < head.length && i <= quoi + 4; i++) {
    if (head[i].start - head[i - 1].stop > 1) break; // un silence : la phrase est finie
    if (OPENING_END.test(head[i].t)) end = head[i].stop;
  }
  return Number.isFinite(end) ? end : 0;
}

/**
 * Ce qu'il faut couper et ce qui a été dit dans la prise envoyée. Quand la voix refait une prise pour l'air seul, elle
 * garde le texte et les mots de la PREMIÈRE prise avec `speechEnd` à 0 : ils ne datent pas ce nouvel enregistrement,
 * qu'il ne faut ni couper ni croire chanté.
 */
export function takeParts(heard) {
  if (!(Number(heard?.speechEnd) > 0)) return { cut: 0, transcript: '' };
  const cut = openingEnd(heard.words);
  return { cut, transcript: sungText(heard, cut) };
}

/** Les mots transcrits après la question d'ouverture (coupée à `cut` secondes) : ce qui a été chanté, s'il y a des mots. */
export function sungText(heard, cut = 0) {
  if (!cut) return String(heard?.text || '');
  return (heard?.words || []).filter((w) => Number(w.start) >= cut - 0.05).map((w) => w.text).join(' ');
}

/** En dessous de cette durée d'air, un titre trouvé par la mélodie est présenté comme incertain (règle du lot voix). */
export const MIN_AIR_S = 7;

/** Durée de l'air : celle du WAV (PCM 16 bits mono, en-tête de 44 octets) moins la phrase dite au début. */
export function airSeconds(byteLength, sampleRate, speechEnd = 0) {
  if (!(sampleRate > 0)) return 0;
  return Math.max(0, (byteLength - 44) / 2 / sampleRate - (Number(speechEnd) || 0));
}

/**
 * Peut-on dire « Je crois que c'est … » ? Le serveur dit « trouvé », et il y a au moins 7 s d'air. Un titre reconnu aux
 * paroles ne dépend pas de la durée d'air (la phrase transcrite finit alors avec le chant).
 */
export function announceFound(found, top, air) {
  return Boolean(found) && (top?.source === 'paroles' || air >= MIN_AIR_S);
}

/** Ce que demande la voix quand rien n'est sûr : les pistes restent à l'écran. */
export const ASK_CHOICE = 'C\'est l\'un de ceux-là ? Sinon, chante-moi quelques mots ou dis-moi l\'artiste.';

/** Ce que dit la voix dès qu'un son est trouvé, juste avant que la musique parte. */
export function foundPhrase(c) {
  const who = c.artist ? `, de ${c.artist}` : '';
  return `C'est ${c.title}${who}.`;
}

/** 72000 → '1:12' (position dans le morceau complet). */
export function formatPosition(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Ce qu'affiche la petite barre pendant la prise : part de la durée minimale atteinte, et « encore 3 s… ». */
export function takeProgress(ms, minMs = 8000) {
  const left = Math.max(0, Math.ceil((minMs - ms) / 1000));
  return { ratio: Math.max(0, Math.min(1, ms / minMs)), label: left > 0 ? `encore ${left} s…` : 'tu peux t\'arrêter' };
}

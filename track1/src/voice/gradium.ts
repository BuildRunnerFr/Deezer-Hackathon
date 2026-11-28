// Appels à Gradium (voix du hackathon) pour le lot « voix » (ticket #15).
// La clé reste sur le serveur : le navigateur ne parle qu'à nos routes /api/voice/*.
// Destinations fixes, pas de redirection suivie, tailles bornées.

const TTS_URL = 'https://api.gradium.ai/api/speech/tts';
const ASR_URL = 'https://api.gradium.ai/api/speech/asr';
const MAX_AUDIO = 16 * 1024 * 1024;

export type Word = {text: string; start: number; stop: number};
export type Transcript = {text: string; words: Word[]};

export type Gradium = {
  /** Texte → son WAV (PCM 16 bits mono). `paddingBonus` règle le débit : négatif = plus vif (de -2 à 0), positif = plus lent. */
  tts(text: string, voiceId: string, paddingBonus?: number): Promise<Buffer>;
  /** Son WAV → texte, avec le début et la fin de chaque mot en secondes. */
  asr(wav: Buffer, language?: string): Promise<Transcript>;
};

async function readCapped(response: Response, max: number): Promise<Buffer> {
  if (!response.body) throw new Error('empty_upstream');
  let size = 0; const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > max) throw new Error('upstream_too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Noms propres que la transcription française écorche, relevés sur les phrases de la démo : on les remet d'aplomb,
// sinon le planificateur du lot trajet reçoit un lieu qu'il ne connaît pas (« San Paolo »).
const HEARD_FIXES: [RegExp, string][] = [
  [/\bs[aã][on]\s+pa[ou]l[oa]\b/gi, 'São Paulo'],
  [/\bmenina\s+d[eé]\s+verm[eé]l[hi]?[ao]\b/gi, 'Menina de Vermelho'],
  // Entendu en vrai (essai d'Ethan, 28 nov.) : « c'est quoi cet article » pour « c'est qui cet artiste ». Dans une appli de musique, on ne parle jamais d'article.
  [/\bcet(te)? article\b/gi, 'cet artiste'],
  [/\bc['’ ]?est quoi cet artiste\b/gi, "c'est qui cet artiste"],
];
export const fixHeard = (text: string) => HEARD_FIXES.reduce((t, [pattern, right]) => t.replace(pattern, right), text);

/** Lit la réponse de transcription : une ligne JSON par événement (`text` puis `end_text` pour chaque mot). */
export function parseTranscript(body: string): Transcript {
  const words: Word[] = [];
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let event: any;
    try { event = JSON.parse(trimmed); } catch { continue; }
    if (event?.type === 'text' && typeof event.text === 'string') {
      const start = Number(event.start_s) || 0;
      words.push({text: event.text, start, stop: start});
    } else if (event?.type === 'end_text' && words.length) {
      const last = words[words.length - 1];
      last.stop = Math.max(last.start, Number(event.stop_s) || last.start);
    }
  }
  return {text: fixHeard(words.map(w => w.text).join(' ').replace(/\s+/g, ' ').trim()), words};
}

export function createGradium(apiKey: string, fetcher: typeof fetch = fetch): Gradium {
  const headers = {'x-api-key': apiKey};
  return {
    async tts(text, voiceId, paddingBonus) {
      const response = await fetcher(TTS_URL, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
        headers: {...headers, 'Content-Type': 'application/json'},
        body: JSON.stringify({text, voice_id: voiceId, output_format: 'wav', only_audio: true, ...(paddingBonus ? {json_config: {padding_bonus: paddingBonus}} : {})}),
      });
      if (!response.ok) throw new Error('tts_failed');
      const audio = await readCapped(response, MAX_AUDIO);
      if (audio.length < 44 || audio.toString('latin1', 0, 4) !== 'RIFF') throw new Error('tts_invalid_audio');
      return audio;
    },
    async asr(wav, language = 'fr') {
      const url = ASR_URL + '?json_config=' + encodeURIComponent(JSON.stringify({language}));
      const response = await fetcher(url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
        headers: {...headers, 'Content-Type': 'audio/wav'},
        body: new Uint8Array(wav),
      });
      if (!response.ok) throw new Error('asr_failed');
      return parseTranscript((await readCapped(response, 4 * 1024 * 1024)).toString('utf8'));
    },
  };
}

/**
 * Raccourcit les silences d'un WAV PCM 16 bits : tout blanc plus long que `maxPause` secondes est ramené à cette durée
 * (les pauses entre deux phrases, surtout). La coupe se fait au milieu du silence, donc sans clic. Rend un WAV à l'en-tête propre.
 * Un fichier qu'on ne sait pas lire est rendu tel quel.
 */
export function tightenPauses(wav: Buffer, maxPause = 0.28): Buffer {
  const at = wav.indexOf('data', 12, 'latin1');
  if (wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF' || at < 0 || wav.readUInt16LE(34) !== 16 || !(maxPause > 0)) return wav;
  const channels = wav.readUInt16LE(22), rate = wav.readUInt32LE(24), frame = 2 * channels;
  const start = at + 8, frames = Math.floor((wav.length - start) / frame);
  if (!channels || !rate || frames < rate / 10) return wav;
  const win = Math.max(1, Math.round(rate * 0.02)); // fenêtres de 20 ms
  const count = Math.floor(frames / win), peaks = new Int32Array(count);
  let top = 0;
  for (let w = 0; w < count; w++) {
    let peak = 0;
    for (let i = w * win; i < (w + 1) * win; i++) { const v = Math.abs(wav.readInt16LE(start + i * frame)); if (v > peak) peak = v; }
    peaks[w] = peak; if (peak > top) top = peak;
  }
  if (!top) return wav;
  const quiet = top * 0.03, keep = Math.max(1, Math.round(maxPause / 0.02));
  const parts: Buffer[] = [];
  const push = (fromWin: number, toWin: number) => { if (toWin > fromWin) parts.push(wav.subarray(start + fromWin * win * frame, start + toWin * win * frame)); };
  let cursor = 0, run = -1;
  for (let w = 0; w <= count; w++) {
    const silent = w < count && peaks[w] < quiet;
    if (silent && run < 0) run = w;
    if (!silent && run >= 0) {
      const length = w - run;
      // Silence trop long, hors début de fichier : on garde la moitié de la pause permise de chaque côté.
      if (length > keep && run > 0 && w < count) { const half = Math.floor(keep / 2); push(cursor, run + half); cursor = w - (keep - half); }
      run = -1;
    }
  }
  push(cursor, count);
  parts.push(wav.subarray(start + count * win * frame, start + frames * frame));
  const data = Buffer.concat(parts), header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1'); header.writeUInt32LE(36 + data.length, 4); header.write('WAVEfmt ', 8, 'latin1');
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22); header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * frame, 28); header.writeUInt16LE(frame, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36, 'latin1'); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

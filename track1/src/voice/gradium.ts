// Appels à Gradium (voix du hackathon) pour le lot « voix » (ticket #15).
// La clé reste sur le serveur : le navigateur ne parle qu'à nos routes /api/voice/*.
// Destinations fixes, pas de redirection suivie, tailles bornées.

const TTS_URL = 'https://api.gradium.ai/api/speech/tts';
const ASR_URL = 'https://api.gradium.ai/api/speech/asr';
const MAX_AUDIO = 16 * 1024 * 1024;

export type Word = {text: string; start: number; stop: number};
export type Transcript = {text: string; words: Word[]};

export type Gradium = {
  /** Texte → son WAV (PCM 16 bits mono). */
  tts(text: string, voiceId: string): Promise<Buffer>;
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
    async tts(text, voiceId) {
      const response = await fetcher(TTS_URL, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
        headers: {...headers, 'Content-Type': 'application/json'},
        body: JSON.stringify({text, voice_id: voiceId, output_format: 'wav', only_audio: true}),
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

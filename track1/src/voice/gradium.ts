// Appels à Gradium (voix du hackathon) pour le lot « voix » (ticket #15).
// La clé reste sur le serveur : le navigateur ne parle qu'à nos routes /api/voice/*.
// Destinations fixes, pas de redirection suivie, tailles bornées.

const TTS_URL = 'https://api.gradium.ai/api/speech/tts';
const ASR_URL = 'https://api.gradium.ai/api/speech/asr';
const ASR_LIVE_URL = 'wss://api.gradium.ai/api/speech/asr';
const LIVE_FRAME = 3840; // 80 ms de PCM 16 bits mono à 24 kHz : la taille de morceau que Gradium attend
const MAX_AUDIO = 16 * 1024 * 1024;
const STREAM_IDLE_MS = 15_000, STREAM_TOTAL_MS = 150_000;

export type Word = {text: string; start: number; stop: number};
export type Transcript = {text: string; words: Word[]};

export type Gradium = {
  /** Texte → son WAV (PCM 16 bits mono). `paddingBonus` règle le débit : négatif = plus vif (de -2 à 0), positif = plus lent. */
  tts(text: string, voiceId: string, paddingBonus?: number): Promise<Buffer>;
  /** Comme `tts`, mais rend le son au fil de l'eau, tel que Gradium le produit (premier morceau en 0,1 s, deux fois plus vite que la lecture). */
  ttsStream?(text: string, voiceId: string, paddingBonus?: number): Promise<AsyncIterable<Uint8Array>>;
  /** Son WAV → texte, avec le début et la fin de chaque mot en secondes. */
  asr(wav: Buffer, language?: string): Promise<Transcript>;
  /** Transcription en direct : on envoie le son pendant que la personne parle, le texte est prêt 0,3 s après la fin. */
  asrLive?(language?: string): LiveAsr;
};

export type LiveAsr = {
  /** Résolue quand Gradium est prêt à recevoir le son ; rejetée si la connexion échoue. */
  ready: Promise<void>;
  /** Envoie du son PCM 16 bits mono à 24 kHz, par morceaux de taille quelconque. */
  send(pcm: Buffer): void;
  /**
   * Le texte reconnu jusqu'ici, la probabilité (0 à 1) que la personne ait fini de parler pour au moins 2 s, et
   * `failed` : Gradium a signalé une erreur ou fermé la session de lui-même (le texte risque d'être incomplet).
   */
  state(): {text: string; quiet: number | null; failed: boolean};
  /**
   * Fin du son : rend la transcription. `complete` est faux si Gradium n'a pas conclu (délai dépassé, erreur, session
   * fermée) : le texte rendu est alors ce qui était arrivé, peut-être sans les derniers mots.
   */
  finish(timeoutMs?: number): Promise<Transcript & {complete: boolean}>;
  close(): void;
};
/** Marge ajoutée au retard du modèle : un mot qui finit plus près que cela de la fin du son peut encore être en route. */
const LIVE_TAIL_MARGIN = 0.2;
type LiveSocket = {send(data: string): void; close(): void; addEventListener(type: string, listener: (event: any) => void): void};
export type SocketOpener = (url: string, headers: Record<string, string>) => LiveSocket;
// Le WebSocket de Node accepte des en-têtes (extension d'undici) : la clé part dans la poignée de main, jamais dans l'adresse.
const openLive: SocketOpener = (url, headers) => new (WebSocket as any)(url, {headers}) as LiveSocket;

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
  // La destination du pitch (« Fais-moi une playlist pour mon voyage à São Paulo ») : toutes les écritures plausibles d'une
  // transcription française (« San Paolo », « Sao Polo », « Saint-Paulo », « Saopaulo »).
  [/\b(?:s[aã][on]|saint|sant?o?)[\s-]*p(?:a[ou]|o)l[oa]\b/gi, 'São Paulo'],
  // Entendus par la boucle voix → transcription (28 nov.) : « Ménina de Vermelio », « Menina de Vermello ».
  [/\bm[eé]nina\s+d[eé]\s+verm[eé]ll?[hiy]?[ao]\b/gi, 'Menina de Vermelho'],
  // « Mets du Damso » → « Mets du damseau » ; aucun de ces mots n'existe en français.
  [/\bdams(?:eau|ot|au)\b/gi, 'Damso'],
  // « Mets Cartola » → « Mekartola » : le verbe et le nom collés. « kartola » n'est pas un mot français.
  [/\bm(?:e|é|è|ai)kartola\b/gi, 'mets Cartola'],
  [/\bkartola\b/gi, 'Cartola'],
  // « Elizeth Cardoso » → « Elisette Cardozo » : corrigé seulement quand les deux mots se suivent (Cardozo seul est un vrai nom).
  [/\b[eé]li[sz]ett?h?e?\s+cardo[sz]o\b/gi, 'Elizeth Cardoso'],
  // Entendu en vrai (essai d'Ethan, 28 nov.) : « c'est quoi cet article » pour « c'est qui cet artiste ». Dans une appli de musique, on ne parle jamais d'article.
  [/\bcet(te)? article\b/gi, 'cet artiste'],
  // Retour de Titouan (essai réel) : « MC Menor » entendu « mac menor », « mais que menor » ; le voyage partait sur Mac Miller.
  // 29 nov., entendu sur le poste du pitch : « ce son de MCMénor », en un mot et avec un accent. La carte ne le reconnaissait
  // pas et la demande de voyage échouait : l'espace devient facultative, « é » est accepté, « Jipé » aussi. Un autre
  // artiste garde son nom (MC Menor da VG, MC Menor MR).
  [/\b(?:mac|mais que|mes que|m\.?\s?c\.?)\s*m[eé]nor(?:\s+(?:jp|j\.?\s?p\.?|jip[eé]))?(?![\p{L}])(?!\s+(?:da|do|mr|mt|sp|vg)\b)/giu, 'MC Menor JP'],
  // Autre transcription entendue sur le poste du pitch, dix minutes plus tard : « ce son de McMinorve ». Ce mot n'existe pas.
  [/\bm\.?\s?c\.?\s*m[ie]nor(?:ve|v|veu)\b(?:\s+(?:jp|j\.?\s?p\.?|jip[eé]))?/gi, 'MC Menor JP'],
  [/\bc['’ ]?est quoi cet artiste\b/gi, "c'est qui cet artiste"],
];
export const fixHeard = (text: string) => HEARD_FIXES.reduce((t, [pattern, right]) => t.replace(pattern, right), text);

// Prononciation. La synthèse lit mal les noms à chiffres (« MA2X » entendu « Monsieur A de X »), les sigles
// (« PNL et SCH » entendu « PN, elle et Sacha »), « R&B », « feat. » et « / » (dit « slash »). `forSpeech` réécrit le
// texte juste avant l'appel à Gradium ; le texte affiché, lui, ne change pas.
const LETTERS: Record<string, string> = {
  A: 'a', B: 'bé', C: 'cé', D: 'dé', E: 'e', F: 'èf', G: 'gé', H: 'ache', I: 'i', J: 'ji', K: 'ka', L: 'èl', M: 'èm',
  N: 'ène', O: 'o', P: 'pé', Q: 'ku', R: 'ère', S: 'èss', T: 'té', U: 'u', V: 'vé', W: 'double-vé', X: 'iks', Y: 'i-grec', Z: 'zèd',
};
// Sigles sans voyelle qui se disent autrement que lettre à lettre.
const SAID_AS_WORD = new Set(['DJ']);
const UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
const TENS = ['', 'dix', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
/** Un nombre de 0 à 999 en toutes lettres (orthographe de 1990, avec traits d'union) ; au-delà, les chiffres un à un. */
export function frenchNumber(n: number): string {
  if (!Number.isInteger(n) || n < 0) return String(n);
  if (n > 999) return String(n).split('').map(d => UNITS[Number(d)]).join(' ');
  if (n <= 16) return UNITS[n];
  if (n < 100) {
    const ten = Math.floor(n / 10), unit = n % 10;
    if (ten === 7 || ten === 9) { const base = ten === 7 ? 'soixante' : 'quatre-vingt'; const rest = n - ten * 10 + 10; return base + (rest === 11 && ten === 7 ? '-et-' : '-') + frenchNumber(rest); }
    if (ten === 8) return unit ? 'quatre-vingt-' + UNITS[unit] : 'quatre-vingts';
    return TENS[ten] + (unit === 0 ? '' : unit === 1 ? '-et-un' : '-' + UNITS[unit]);
  }
  const hundred = Math.floor(n / 100), rest = n % 100;
  const head = hundred === 1 ? 'cent' : UNITS[hundred] + '-cent' + (rest ? '' : 's');
  return rest ? head + '-' + frenchNumber(rest) : head;
}
const spell = (letters: string) => letters.split('').map(l => LETTERS[l] ?? l).join('-');
/** Un morceau de lettres d'un nom à chiffres : une lettre seule ou sans voyelle s'épelle, sinon elle se lit comme un mot (« MA » → « Ma »). */
const letterPart = (part: string) => (part.length === 1 || !/[AEIOUY]/i.test(part) ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1).toLowerCase());
const VOWEL = /[AEIOUYÀÂÄÉÈÊËÎÏÔÖÙÛÜ]/;

/** Le texte tel que la voix doit le lire. Fonction pure ; un texte sans nom à chiffres, sigle ni symbole est rendu tel quel. */
export function forSpeech(text: string): string {
  return text
    // Deux noms d'artistes dont le chiffre se dit en anglais (fiches préparées) : « cinquante cent » et « Maroon cinq » sonnaient faux.
    .replace(/\b50 Cent\b/g, 'Fifty Cent').replace(/\bMaroon 5\b/g, 'Maroon Five')
    // R&B, RnB, R'n'B, R’n’B : « R'n'B » est entendu « Rennes B » ; « ère-ène-bi » est transcrit « R'n'B ».
    .replace(/\bR\s*(?:&|n|'n'|’n’)\s*B\b/g, 'ère-ène-bi')
    // « feat. », « ft. », « featuring » → « avec ».
    .replace(/(^|[\s(])(?:feat\.?|ft\.|featuring)(?=\s)/gi, '$1avec')
    // « Rap/Hip Hop » → « Rap et Hip Hop » (entre deux mots seulement : pas dans une date ni une adresse ; « AC/DC » reste tel quel).
    .replace(/([\p{L}'’]+)\s*\/\s*(?=(\p{L}+))/gu, (all, left: string, right: string) => (/^[A-Z]{1,3}$/.test(left) && /^[A-Z]{1,3}$/.test(right) ? all : left + ' et '))
    // « Simon & Garfunkel » → « Simon et Garfunkel ».
    .replace(/(\p{L})\s*&\s*(?=\p{L})/gu, '$1 et ')
    // Noms où lettres et chiffres se collent, avec au moins une majuscule (MA2X, U2, M83, 2Pac ; pas « 20h » ni « 3e »).
    .replace(/(?<![\p{L}\d'’])(?=[A-Za-z]*\d)(?=\d*[A-Za-z])(?=[a-z\d]*[A-Z])[A-Za-z\d]+(?![\p{L}\d])/gu, token =>
      token.match(/\d+|[A-Za-z]+/g)!.map(part => (/\d/.test(part) ? frenchNumber(Number(part)) : letterPart(part)))
        .map(part => (part.length > 1 && part === part.toUpperCase() && !VOWEL.test(part) ? spell(part) : part)).join(' '))
    // Sigles de deux à cinq majuscules sans voyelle (PNL, SCH, NTM, MHD) : épelés avec des traits d'union, « pé-ène-èl », que la transcription rend « PNL » (séparées par des espaces, les lettres sont entendues « PN, L »).
    .replace(/(?<![\p{L}\d'’&/])[B-DF-HJ-NP-TV-XZ]{2,5}(?![\p{L}\d'’&/])/gu, sigle => (SAID_AS_WORD.has(sigle) ? sigle : spell(sigle)));
}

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

export function createGradium(apiKey: string, fetcher: typeof fetch = fetch, opener: SocketOpener = openLive): Gradium {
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
    async ttsStream(text, voiceId, paddingBonus) {
      // Deux délais : `STREAM_IDLE_MS` sans rien recevoir (Gradium muet), `STREAM_TOTAL_MS` en tout. Un délai total seul
      // de 60 s coupait les phrases les plus longues (1 500 caractères ≈ 100 s de son, produites en ≈ 45 s).
      const control = new AbortController();
      const abort = () => control.abort(new Error('tts_timeout'));
      let idle = setTimeout(abort, STREAM_IDLE_MS);
      const total = setTimeout(abort, STREAM_TOTAL_MS);
      const stop = () => { clearTimeout(idle); clearTimeout(total); };
      let response: Response;
      try {
        response = await fetcher(TTS_URL, {
          method: 'POST', redirect: 'error', signal: control.signal,
          headers: {...headers, 'Content-Type': 'application/json'},
          body: JSON.stringify({text, voice_id: voiceId, output_format: 'wav', only_audio: true, ...(paddingBonus ? {json_config: {padding_bonus: paddingBonus}} : {})}),
        });
      } catch (error) { stop(); throw error; }
      if (!response.ok || !response.body) { stop(); throw new Error('tts_failed'); }
      const body = response.body as unknown as AsyncIterable<Uint8Array>;
      return (async function* () {
        try {
          for await (const chunk of body) { clearTimeout(idle); idle = setTimeout(abort, STREAM_IDLE_MS); yield chunk; }
        } finally { stop(); control.abort(); } // lecture arrêtée en route : la connexion à Gradium est rendue
      })();
    },
    asrLive(language = 'fr') {
      const socket = opener(ASR_LIVE_URL, headers);
      const words: Word[] = [];
      let quiet: number | null = null, rest: Buffer = Buffer.alloc(0), closed = false, failed = false, opened = false;
      // Retard du modèle (10 morceaux de 80 ms, annoncé par `ready`) et durée du son envoyé : voir `settled`.
      let delay = 0.8, sentBytes = 0;
      let done: ((complete: boolean) => void) | null = null;
      let ok!: () => void, ko!: (error: Error) => void;
      const ready = new Promise<void>((resolve, reject) => { ok = resolve; ko = reject; });
      ready.catch(() => {}); // l'appelant l'attend ; s'il ne l'attend pas, l'échec ne doit pas rester sans suite
      const transcript = (): Transcript => ({text: fixHeard(words.map(w => w.text).join(' ').replace(/\s+/g, ' ').trim()), words});
      const frame = (pcm: Buffer) => {
        sentBytes += pcm.length;
        try { socket.send(JSON.stringify({type: 'audio', audio: pcm.toString('base64')})); } catch { failed = true; }
      };
      const pump = () => { while (opened && !closed && rest.length >= LIVE_FRAME) { frame(rest.subarray(0, LIVE_FRAME)); rest = rest.subarray(LIVE_FRAME); } };
      // `flushed` ne garantit pas le dernier mot : Gradium rend un mot ~0,8 s de son après sa fin (mesuré le 28 nov. :
      // « … la route en » puis `flushed`, puis « musique. » 0,06 s plus tard, sur une phrase finie sans silence). On ne
      // conclut donc à `flushed` que si le son envoyé dépasse le dernier mot reconnu d'au moins ce retard ; sinon on attend
      // `end_of_stream` (0,3 s de plus), après lequel Gradium a tout rendu.
      const settled = () => sentBytes / 2 / 24000 - (words.length ? words[words.length - 1].stop : 0) >= delay + LIVE_TAIL_MARGIN;
      socket.addEventListener('open', () => {
        try { socket.send(JSON.stringify({type: 'setup', model_name: 'default', input_format: 'pcm', json_config: {language}})); } catch { failed = true; ko(new Error('asr_failed')); }
      });
      socket.addEventListener('message', event => {
        let m: any;
        try { m = JSON.parse(typeof event?.data === 'string' ? event.data : String(event?.data)); } catch { return; }
        if (m?.type === 'ready') {
          const announced = Number(m.delay_in_frames) * Number(m.frame_size) / Number(m.sample_rate);
          if (Number.isFinite(announced) && announced > 0 && announced < 5) delay = announced;
          opened = true; ok(); pump(); // le son reçu avant `ready` part maintenant
        }
        else if (m?.type === 'text' && typeof m.text === 'string') { const start = Number(m.start_s) || 0; words.push({text: m.text, start, stop: start}); }
        else if (m?.type === 'end_text' && words.length) { const last = words[words.length - 1]; last.stop = Math.max(last.start, Number(m.stop_s) || last.start); }
        else if ((m?.type === 'step' || m?.type === 'vad') && Array.isArray(m.vad)) {
          const at = m.vad.find((v: any) => Number(v?.horizon_s) === 2) ?? m.vad[m.vad.length - 1];
          const p = Number(at?.inactivity_prob);
          if (Number.isFinite(p)) quiet = Math.max(0, Math.min(1, p));
        } else if (m?.type === 'flushed') { if (settled()) done?.(true); }
        else if (m?.type === 'end_of_stream') done?.(true);
        else if (m?.type === 'error') { failed = true; ko(new Error('asr_failed')); done?.(false); }
      });
      socket.addEventListener('error', () => { failed = true; ko(new Error('asr_failed')); done?.(false); });
      // Fermée par Gradium (et non par nous) : la session est perdue, le texte risque d'être incomplet.
      socket.addEventListener('close', () => { if (!closed) failed = true; closed = true; ko(new Error('asr_closed')); done?.(false); });
      return {
        ready,
        send(pcm) {
          if (closed) return;
          rest = rest.length ? Buffer.concat([rest, pcm]) : pcm;
          pump();
        },
        state: () => ({text: transcript().text, quiet, failed}),
        finish(timeoutMs = 4000) {
          return new Promise<Transcript & {complete: boolean}>(resolve => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const end = (complete: boolean) => {
              clearTimeout(timer); done = null;
              const wasOpen = !closed; closed = true;
              if (wasOpen) { try { socket.close(); } catch { /* déjà fermé */ } }
              resolve({...transcript(), complete: complete && !failed});
            };
            if (closed || !opened || failed) return end(false);
            timer = setTimeout(() => end(false), timeoutMs);
            done = end;
            if (rest.length) { const last = Buffer.alloc(LIVE_FRAME); rest.copy(last); frame(last); rest = Buffer.alloc(0); } // dernier morceau complété par du silence
            try {
              socket.send(JSON.stringify({type: 'flush', flush_id: 1}));
              socket.send(JSON.stringify({type: 'end_of_stream'}));
            } catch { end(false); }
          });
        },
        close() { const wasOpen = !closed; closed = true; done?.(false); if (wasOpen) { try { socket.close(); } catch { /* déjà fermé */ } } },
      };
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

/** En-tête WAV PCM 16 bits exact pour `dataLength` octets de son. */
function wavHeader(rate: number, channels: number, dataLength: number): Buffer {
  const frame = 2 * channels, header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1'); header.writeUInt32LE(36 + dataLength, 4); header.write('WAVEfmt ', 8, 'latin1');
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22); header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * frame, 28); header.writeUInt16LE(frame, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36, 'latin1'); header.writeUInt32LE(dataLength, 40);
  return header;
}

/**
 * `tightenPauses` au fil de l'eau : on lui donne les morceaux du WAV à mesure qu'ils arrivent, il rend ce qu'on peut
 * envoyer tout de suite, silences longs déjà raccourcis à `maxPause` (moitié gardée avant, moitié après ; silence de
 * début et de fin réduit de même). `file()` rend à la fin le WAV complet, avec un en-tête exact : c'est ce qu'on garde
 * en cache, identique à ce qui a été entendu. Un flux qu'on ne sait pas lire passe tel quel. `maxPause` à 0 : rien n'est raccourci.
 */
const SILENCE_FLOOR = 64; // sous ce pic (sur 32 767), une fenêtre est toujours du silence, même avant la première syllabe
export function createTightener(maxPause = 0.28) {
  let rest: Buffer = Buffer.alloc(0), head: Buffer | null = null, passthrough = false;
  let rate = 0, channels = 1, win = 0, keep = 0, half = 0, top = 0, run = 0;
  const held: Buffer[] = [], pcm: Buffer[] = [], raw: Buffer[] = [];
  return {
    push(chunk: Buffer): Buffer {
      if (passthrough) { raw.push(chunk); return chunk; }
      rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      const out: Buffer[] = [];
      if (!head) {
        const at = rest.indexOf('data', 12, 'latin1');
        if (at < 0 || rest.length < at + 8) {
          if (rest.length < 4096) return Buffer.alloc(0);
          passthrough = true; raw.push(rest); const all = rest; rest = Buffer.alloc(0); return all; // pas un WAV attendu : tel quel
        }
        if (rest.toString('latin1', 0, 4) !== 'RIFF' || rest.readUInt16LE(34) !== 16 || !rest.readUInt32LE(24) || !rest.readUInt16LE(22)) {
          passthrough = true; raw.push(rest); const all = rest; rest = Buffer.alloc(0); return all;
        }
        head = rest.subarray(0, at + 8); channels = rest.readUInt16LE(22); rate = rest.readUInt32LE(24);
        win = Math.max(1, Math.round(rate * 0.02)) * 2 * channels; // fenêtres de 20 ms
        keep = Math.max(1, Math.round(maxPause / 0.02)); half = Math.floor(keep / 2);
        out.push(head); rest = rest.subarray(at + 8);
      }
      while (rest.length >= win) {
        const w = rest.subarray(0, win); rest = rest.subarray(win);
        let peak = 0;
        for (let i = 0; i + 1 < win; i += 2) { const v = Math.abs(w.readInt16LE(i)); if (v > peak) peak = v; }
        if (peak > top) top = peak;
        // Seuil relatif au plus fort pic entendu, comme tightenPauses. Le plancher fixe de 250 d'avant pesait sur une voix
        // douce (pic à 2 000, soit 12 %) : les silences mesurés commençaient 0,1 à 0,2 s plus tôt, sur la fin des mots.
        const silent = maxPause > 0 && peak < Math.max(SILENCE_FLOOR, top * 0.03);
        if (silent) {
          run++;
          if (run <= half) { out.push(w); pcm.push(w); } else { held.push(w); if (held.length > keep - half) held.shift(); } // au-delà, on ne garde que la fin du silence
        } else {
          for (const h of held) { out.push(h); pcm.push(h); }
          held.length = 0; run = 0; out.push(w); pcm.push(w);
        }
      }
      return out.length ? Buffer.concat(out) : Buffer.alloc(0);
    },
    /** Le WAV complet de ce qui a été rendu, ou `null` si rien de lisible n'est arrivé. */
    file(): Buffer | null {
      if (passthrough) { const all = Buffer.concat(raw); return all.length >= 44 && all.toString('latin1', 0, 4) === 'RIFF' ? all : null; }
      if (!head || !pcm.length) return null;
      const data = Buffer.concat(pcm);
      return Buffer.concat([wavHeader(rate, channels, data.length), data]);
    },
  };
}

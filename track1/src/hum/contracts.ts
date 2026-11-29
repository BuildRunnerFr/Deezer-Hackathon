// Coutures du lot fredonnement : types partagés et accès aux modules voisins (acr.ts, melody.ts, transcription du lot voix #15).
// Les voisins sont importés dynamiquement, avec un repli : sans acr.ts → aucun candidat ACRCloud, sans melody.ts ou sans index → aucun
// résultat mélodique. Ainsi la vérification des types passe même quand ces fichiers ne sont pas encore fusionnés.
// On y trouve aussi le petit client de l'API publique Deezer (https://api.deezer.com), sans clé, avec un cache mémoire.
import {readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';

// Un candidat : toujours un identifiant de titre Deezer. confidence entre 0 et 1.
// preview : URL de l'extrait Deezer de 30 s ; elle expire au bout d'environ 15 min, donc jamais gardée en cache disque.
// isrc : code ISRC de l'enregistrement reconnu, s'il est connu ; originalOf : identifiant de la reprise remplacée par la version de référence.
// startMs : où démarrer le morceau complet (passage fredonné moins 2 s), seulement sur le 1er candidat et si ACRCloud l'a donné.
export type Candidate = {trackId: number; title: string; artist: string; artistId?: number; cover?: string; preview?: string; isrc?: string; originalOf?: number; startMs?: number; confidence: number; source: 'acr' | 'local' | 'hum2song' | 'paroles'};
export type MelodyMatch = {trackId: number; score: number};
// Index des contours mélodiques (fabriqué par le lot mélodie), dans <dépôt>/data/hum/index.json.
export type HumIndex = {version: 1; tracks: {trackId: number; title: string; artist: string; contours: number[][]}[]};
export type MelodyModule = {
  pitchContour(samples: Float32Array, sampleRate: number): number[];
  matchHum(hum: number[], index: HumIndex, k?: number): MelodyMatch[];
};

// Imports dynamiques par chemin calculé : TypeScript ne cherche pas le fichier, qui peut manquer.
async function optional<T>(file: string): Promise<T | null> {
  try {return await import(new URL(file, import.meta.url).href) as T;} catch {return null;}
}

// ACRCloud (lot acr). Liste vide = ACRCloud a répondu « rien trouvé ». Module absent, clés absentes, erreur réseau ou refus :
// erreur 'acr_unavailable' (sans détail, qui pourrait citer une clé), et la route passe en secours sur la mélodie locale.
export async function identifyWithAcr(wav: Buffer): Promise<Candidate[]> {
  const mod = await optional<{identifyWithAcr?: (wav: Buffer) => Promise<Candidate[]>}>('./acr.ts');
  if (!mod?.identifyWithAcr) throw new Error('acr_unavailable');
  try {return await mod.identifyWithAcr(wav);} catch {throw new Error('acr_unavailable');}
}

export async function loadMelody(): Promise<MelodyModule | null> {
  const mod = await optional<Partial<MelodyModule>>('./melody.ts');
  return mod?.pitchContour && mod.matchHum ? mod as MelodyModule : null;
}

// Index lu une fois, relu seulement si le fichier change.
let indexMemo: {file: string; mtime: number; index: HumIndex} | null = null;
export function loadIndex(repoRoot: string): HumIndex | null {
  const file = join(repoRoot, 'data', 'hum', 'index.json');
  try {
    const mtime = statSync(file).mtimeMs;
    if (indexMemo?.file === file && indexMemo.mtime === mtime) return indexMemo.index;
    const index = JSON.parse(readFileSync(file, 'utf8')) as HumIndex;
    if (index?.version !== 1 || !Array.isArray(index.tracks)) return null;
    indexMemo = {file, mtime, index};
    return index;
  } catch {return null;}
}

// Score mélodique → confiance. Hypothèse (à confirmer avec le lot mélodie) : score de similarité, plus grand = plus proche,
// déjà entre 0 et 1. On le borne à [0, 1] ; un score hors bornes ou non fini compte pour 0.
export function melodyConfidence(score: number): number {
  return Number.isFinite(score) ? Math.max(0, Math.min(1, score)) : 0;
}

// Mélodie locale : contour de hauteur du fredonnement comparé à l'index. Sans module ou sans index : aucun résultat.
export async function identifyWithMelody(samples: Float32Array, sampleRate: number, repoRoot: string, k = 5): Promise<Candidate[]> {
  const melody = await loadMelody();
  const index = loadIndex(repoRoot);
  if (!melody || !index) return [];
  try {
    const hum = melody.pitchContour(samples, sampleRate);
    const byId = new Map(index.tracks.map(t => [t.trackId, t]));
    return melody.matchHum(hum, index, k).map(m => {
      const t = byId.get(m.trackId);
      return {trackId: m.trackId, title: t?.title || '', artist: t?.artist || '', confidence: melodyConfidence(m.score), source: 'local' as const};
    });
  } catch {return [];}
}

// Transcription (français), dans cet ordre :
//   0. en-tête X-Demo-Transcript (texte encodé en URL), pour la démo et les tests ;
//   1. le client Gradium du lot voix (#15) : `createGradium(apiKey).asr(wav, 'fr')` exporté par ../voice/gradium.ts, s'il est là ;
//   2. sinon (ou s'il échoue) un appel REST direct à Gradium STT (POST /api/speech/asr, réponse NDJSON, messages `text` concaténés) ;
//   3. sinon ''. Clé : GRADIUM_API_KEY (variable d'environnement). Ni la clé ni l'audio ne sont journalisés.
export const GRADIUM_ASR_URL = 'https://api.gradium.ai/api/speech/asr';
type VoiceModule = {createGradium?: (apiKey: string, fetcher?: typeof fetch) => {asr(wav: Buffer, language?: string): Promise<{text: string}>}};
export type TranscribeOptions = {env?: Record<string, string | undefined>; fetch?: typeof fetch; loadVoice?: () => Promise<VoiceModule | null>};

// Concatène les messages `text` d'une réponse NDJSON de Gradium (un objet JSON par ligne) ; un message `error` annule tout.
export function parseAsrNdjson(body: string): string {
  const parts: string[] = [];
  for (const line of body.split('\n')) {
    if (!line.trim()) continue;
    let msg: any;
    try {msg = JSON.parse(line);} catch {continue;}
    if (msg?.type === 'error') throw new Error('asr_error');
    if (msg?.type === 'text' && typeof msg.text === 'string') parts.push(msg.text);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export async function gradiumAsr(wav: Buffer, apiKey: string, fetcher: typeof fetch = fetch): Promise<string> {
  const response = await fetcher(`${GRADIUM_ASR_URL}?json_config=${encodeURIComponent(JSON.stringify({language: 'fr'}))}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
    headers: {'x-api-key': apiKey, 'Content-Type': 'audio/wav'}, body: new Uint8Array(wav),
  });
  if (!response.ok) throw new Error('asr_http_' + response.status); // jamais le corps : il peut citer la clé
  return parseAsrNdjson(await response.text());
}

export async function transcribe(wav: Buffer, demoTranscript?: string, opts: TranscribeOptions = {}): Promise<string> {
  if (demoTranscript) {try {return decodeURIComponent(demoTranscript).trim();} catch {return demoTranscript.trim();}}
  const apiKey = (opts.env || process.env).GRADIUM_API_KEY;
  if (!apiKey) return '';
  const fetcher = opts.fetch || fetch;
  const voice = await (opts.loadVoice || (() => optional<VoiceModule>('../voice/gradium.ts')))();
  if (voice?.createGradium) {
    try {return String((await voice.createGradium(apiKey, fetcher).asr(wav, 'fr'))?.text || '').trim();} catch {}
  }
  try {return await gradiumAsr(wav, apiKey, fetcher);} catch {return '';}
}

// --- API publique Deezer ---
export type TrackInfo = {
  trackId: number; title: string; artist: string; artistId?: number; cover?: string; preview?: string; isrc?: string; albumId?: number;
  releaseDate?: string; rank?: number; contributors?: string[]; genres?: string[]; fans?: number;
};
export type RelatedArtist = {artistId: number; name: string; fans?: number};
export type Deezer = {
  track(id: number): Promise<TrackInfo | null>;           // titre de base (null si l'identifiant n'existe pas chez Deezer)
  trackDetails(id: number): Promise<TrackInfo | null>;    // + genre de l'album et fans de l'artiste
  search(query: string, limit?: number): Promise<TrackInfo[]>;
  related(artistId: number): Promise<RelatedArtist[]>;
  searchArtist(name: string): Promise<RelatedArtist[]>;          // /search/artist
  artistTop(artistId: number, limit?: number): Promise<TrackInfo[]>; // /artist/{id}/top, avec les contributeurs
};

const API = 'https://api.deezer.com';
async function getJson(path: string): Promise<any> {
  const response = await fetch(API + path, {redirect: 'error', signal: AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error('deezer_http_' + response.status);
  return response.json();
}
const basic = (t: any): TrackInfo => ({
  trackId: Number(t.id), title: String(t.title || ''), artist: String(t.artist?.name || ''),
  artistId: t.artist?.id ? Number(t.artist.id) : undefined, cover: t.album?.cover_medium || undefined,
  preview: typeof t.preview === 'string' && t.preview.startsWith('https://') ? t.preview : undefined,
  isrc: typeof t.isrc === 'string' && t.isrc ? t.isrc : undefined,
  albumId: t.album?.id ? Number(t.album.id) : undefined, releaseDate: t.release_date || undefined, rank: t.rank ? Number(t.rank) : undefined,
  contributors: Array.isArray(t.contributors) ? t.contributors.map((c: any) => String(c.name)) : undefined,
});

// Client réel, mémoïsé 10 min : les URL d'extrait (preview) expirent au bout d'environ 15 min, on les reprend avant.
// Les échecs réseau ne sont pas gardés.
export const DEEZER_MEMO_MS = 10 * 60 * 1000;
export const DEEZER_GAP_MS = 120; // au moins 120 ms entre deux appels à l'API Deezer (limite de débit)
// perWindow : au plus ce nombre d'appels par fenêtre glissante de 5 s (quota Deezer : 50). Avec cette limite, l'écart
// minimal peut être court : une recherche groupe ses appels au lieu d'attendre 120 ms entre chacun.
export const DEEZER_WINDOW_MS = 5000;
export function createDeezer(fetchJson: (path: string) => Promise<any> = getJson, now: () => number = Date.now, gapMs = DEEZER_GAP_MS, perWindow = 0): Deezer {
  let nextSlot = 0;
  const slots: number[] = []; // instants réservés, pour la fenêtre glissante
  const get = async (path: string) => {
    const t = Date.now();
    let at = Math.max(t, nextSlot);
    if (perWindow > 0) {
      while (slots.length && slots[0] <= at - DEEZER_WINDOW_MS) slots.shift();
      if (slots.length >= perWindow) at = Math.max(at, slots[slots.length - perWindow] + DEEZER_WINDOW_MS);
      slots.push(at);
    }
    nextSlot = at + gapMs;
    if (at > t) await new Promise(r => setTimeout(r, at - t));
    return fetchJson(path);
  };
  const memo = new Map<string, {p: Promise<any>; at: number}>();
  const once = <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const hit = memo.get(key);
    if (hit && now() - hit.at < DEEZER_MEMO_MS) return hit.p as Promise<T>;
    const p = load(); memo.set(key, {p, at: now()}); p.catch(() => memo.delete(key));
    return p;
  };
  const track = (id: number) => once(`t${id}`, async () => {
    const t = await get(`/track/${id}`);
    return t && !t.error && t.id ? basic(t) : null;
  });
  return {
    track,
    trackDetails: id => once(`d${id}`, async () => {
      const t = await track(id);
      if (!t) return null;
      const [album, artist] = await Promise.all([
        t.albumId ? get(`/album/${t.albumId}`).catch(() => null) : null,
        t.artistId ? get(`/artist/${t.artistId}`).catch(() => null) : null,
      ]);
      return {...t, genres: album?.genres?.data?.map((g: any) => String(g.name)) || undefined, fans: artist?.nb_fan ? Number(artist.nb_fan) : undefined};
    }),
    search: (query, limit = 10) => once(`s${limit}:${query}`, async () => {
      const r = await get(`/search?${new URLSearchParams({q: query, limit: String(limit)})}`);
      return Array.isArray(r?.data) ? r.data.map(basic) : [];
    }),
    searchArtist: name => once(`a:${name}`, async () => {
      const r = await get(`/search/artist?${new URLSearchParams({q: name, limit: '5'})}`);
      return Array.isArray(r?.data) ? r.data.map((a: any) => ({artistId: Number(a.id), name: String(a.name), fans: a.nb_fan ? Number(a.nb_fan) : undefined})) : [];
    }),
    artistTop: (artistId, limit = 50) => once(`top${limit}:${artistId}`, async () => {
      const r = await get(`/artist/${artistId}/top?limit=${limit}`);
      return Array.isArray(r?.data) ? r.data.map(basic) : [];
    }),
    related: artistId => once(`r${artistId}`, async () => {
      const r = await get(`/artist/${artistId}/related?limit=10`);
      return Array.isArray(r?.data) ? r.data.map((a: any) => ({artistId: Number(a.id), name: String(a.name), fans: a.nb_fan ? Number(a.nb_fan) : undefined})) : [];
    }),
  };
}
export const DEEZER_PER_WINDOW = 40; // marge sous le quota de 50 appels par 5 s
export const deezer = createDeezer(getJson, Date.now, 20, DEEZER_PER_WINDOW);

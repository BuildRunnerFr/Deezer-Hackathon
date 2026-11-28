// Routes du lot fredonnement (chargées par loadLotRoutes dans src/app.ts, qui a déjà vérifié l'origine des POST).
//   POST /api/hum         multipart, champ `audio` (WAV PCM 16 bits)
//        → { kind: 'hum', candidates (5 au plus), found }  ou, si on a parlé au lieu de fredonner, { kind: 'speech', transcript, candidates: [], found: false }
//   POST /api/hum/refine  multipart `audio` + champ `candidates` (JSON), ou JSON { text, candidates }
//        → { kind: 'refine', transcript, candidates (3 au plus, chacun avec `why`), found, why }
// ACRCloud, la mélodie locale et la transcription tournent en parallèle. Seuls des identifiants de titres Deezer sortent.
// Chaque réponse réussie est enregistrée dans <dépôt>/data/hum/cache/ ; HUM_DEMO=1 répond depuis ce cache d'abord.
// Chaque WAV reçu est aussi gardé avec sa réponse dans <dépôt>/data/hum/essais/ (calibrage du moteur de mélodies) ; HUM_SAVE=0 le coupe.
import type {IncomingMessage, ServerResponse} from 'node:http';
import {join} from 'node:path';
import {decodeWav} from './wav.ts';
import {cacheDir, cacheKey, readCache, writeCache, essaisDir, saveTrial} from './cache.ts';
import {refine, FOUND_THRESHOLD, type RefineDeps} from './refine.ts';
import * as contracts from './contracts.ts';
import type {Candidate, Deezer} from './contracts.ts';

// Confiance à partir de laquelle on dit « trouvé » (la voix annonce le titre) ; en dessous, la voix dit « je ne trouve pas »
// et invite à préciser. 0.75 : au-dessus des fredonnements approximatifs, en dessous d'une reconnaissance ACRCloud nette.
export {FOUND_THRESHOLD};
export const MAX_CANDIDATES = 5;
const MAX_BODY = 10 * 1024 * 1024; // 12 s de WAV stéréo 48 kHz ≈ 2,3 Mo

export type HumDeps = {
  identifyWithAcr(wav: Buffer): Promise<Candidate[]>;
  identifyWithMelody(samples: Float32Array, sampleRate: number, repoRoot: string): Promise<Candidate[]>;
  transcribe(wav: Buffer, demoTranscript?: string): Promise<string>;
  deezer: Deezer;
  env: Record<string, string | undefined>;
  fetch?: typeof fetch;
  now?: () => Date;
};
const defaults: HumDeps = {
  identifyWithAcr: contracts.identifyWithAcr, identifyWithMelody: contracts.identifyWithMelody,
  transcribe: contracts.transcribe, deezer: contracts.deezer, env: process.env,
};

class BadRequest extends Error {status: number; constructor(code: string, status = 400) {super(code); this.status = status;}}

// Vrais mots ou simple fredonnement ? On retire les syllabes d'air (« la la », « hmm », « tadada ») ; il reste au moins deux mots → une précision.
const HUM_SYLLABLE = /^(?:[lndtbpm][aiouye]+|h+m+|m+h*|a+h*|o+h*|e+u*h*|hum)+$/;
export function isSpeech(transcript: string): boolean {
  const words = transcript.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z']+/g) || [];
  return words.filter(w => w.replace(/'/g, '').length >= 2 && !HUM_SYLLABLE.test(w.replace(/'/g, ''))).length >= 2;
}

// Fusion sans doublons, uniquement des identifiants Deezer. Deux sources d'accord renforcent la confiance : 1 − (1−a)(1−b).
export function mergeCandidates(lists: Candidate[][]): Candidate[] {
  const byId = new Map<number, Candidate>();
  for (const c of lists.flat()) {
    if (!Number.isInteger(c?.trackId) || c.trackId <= 0) continue;
    const confidence = Math.max(0, Math.min(1, Number(c.confidence) || 0));
    const prev = byId.get(c.trackId);
    if (!prev) {byId.set(c.trackId, {...c, confidence}); continue;}
    const agreed = prev.source !== c.source ? 1 - (1 - prev.confidence) * (1 - confidence) : Math.max(prev.confidence, confidence);
    const best = confidence > prev.confidence ? c : prev;
    byId.set(c.trackId, {
      ...best, title: best.title || prev.title || c.title, artist: best.artist || prev.artist || c.artist,
      artistId: best.artistId ?? prev.artistId ?? c.artistId, cover: best.cover || prev.cover || c.cover, confidence: Math.round(agreed * 100) / 100,
    });
  }
  return [...byId.values()].sort((a, b) => b.confidence - a.confidence);
}

// Complète titre, artiste, artistId et pochette via l'API Deezer. Un identifiant que Deezer ne connaît pas est retiré ;
// Deezer injoignable : on garde le candidat s'il a déjà un titre et un artiste.
async function complete(list: Candidate[], deezer: Deezer): Promise<Candidate[]> {
  const out = await Promise.all(list.map(async c => {
    if (c.title && c.artist && c.artistId && c.cover) return c;
    let info;
    try {info = await deezer.track(c.trackId);} catch {return c.title && c.artist ? c : null;}
    if (!info) return null;
    return {...c, title: c.title || info.title, artist: c.artist || info.artist, artistId: c.artistId ?? info.artistId, cover: c.cover || info.cover};
  }));
  return out.filter((c): c is Candidate => Boolean(c));
}

// Même œuvre, plusieurs versions (« Menina de Vermelho - Epic Intro », « … (Sped Up) », « … (HUGEL Version) ») : ACRCloud peut
// reconnaître une reprise à 100 % alors que l'utilisateur cherche l'original. Clé d'œuvre = titre en minuscules, sans accents,
// sans ce qui est entre parenthèses ou crochets ni ce qui suit « - ».
export function workKey(title: string): string {
  return title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–—]\s/)[0].replace(/[^a-z0-9]+/g, ' ').trim();
}
const hasVersionSuffix = (title: string) => /\s[-–—]\s|\(|\[/.test(title);

// Dans chaque groupe d'une même œuvre, on garde la version d'origine : d'abord celle trouvée par le moteur local, sinon le plus
// grand `rank` Deezer (/track/{id}), sinon celle sans suffixe de version. Elle hérite de la meilleure confiance du groupe.
export async function keepOriginals(list: Candidate[], deezer: Deezer): Promise<Candidate[]> {
  const groups = new Map<string, Candidate[]>();
  for (const c of list) {const k = workKey(c.title) || `#${c.trackId}`; groups.set(k, [...(groups.get(k) || []), c]);}
  const out = await Promise.all([...groups.values()].map(async group => {
    if (group.length === 1) return group[0];
    const ranks = new Map(await Promise.all(group.map(async c => [c.trackId, (await deezer.track(c.trackId).catch(() => null))?.rank ?? -1] as const)));
    const [best] = [...group].sort((a, b) =>
      Number(b.source === 'local') - Number(a.source === 'local')
      || ranks.get(b.trackId)! - ranks.get(a.trackId)!
      || Number(hasVersionSuffix(a.title)) - Number(hasVersionSuffix(b.title))
      || b.confidence - a.confidence);
    return {...best, confidence: Math.max(...group.map(c => c.confidence))};
  }));
  return out.sort((a, b) => b.confidence - a.confidence);
}

// Extraits de 30 s : URL fraîche à chaque réponse (cache mémoire Deezer de 10 min), jamais écrite dans data/hum/cache.
type Reply = {candidates?: Candidate[]; [k: string]: unknown};
export function withoutPreviews<T extends Reply>(reply: T): T {
  return Array.isArray(reply.candidates) ? {...reply, candidates: reply.candidates.map(({preview: _drop, ...c}) => c)} : reply;
}
export async function withPreviews<T extends Reply>(reply: T, deezer: Deezer): Promise<T> {
  if (!Array.isArray(reply.candidates)) return reply;
  const candidates = await Promise.all(reply.candidates.map(async c => {
    const preview = (await deezer.track(c.trackId).catch(() => null))?.preview;
    return preview ? {...c, preview} : (({preview: _drop, ...rest}) => rest)(c);
  }));
  return {...reply, candidates};
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  if (Number(req.headers['content-length']) > MAX_BODY) throw new BadRequest('body_too_large', 413);
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of req) {size += chunk.length; if (size > MAX_BODY) throw new BadRequest('body_too_large', 413); chunks.push(Buffer.from(chunk));}
  return Buffer.concat(chunks);
}

// Multipart lu par l'analyseur de formulaires intégré à Node (Request.formData), sans dépendance.
async function readForm(req: IncomingMessage, body: Buffer): Promise<{audio?: Buffer; fields: Record<string, string>}> {
  const type = String(req.headers['content-type'] || '');
  if (!type.startsWith('multipart/form-data')) throw new BadRequest('invalid_multipart');
  let form: FormData;
  try {form = await new Request('http://localhost/', {method: 'POST', headers: {'content-type': type}, body: new Uint8Array(body)}).formData();}
  catch {throw new BadRequest('invalid_multipart');}
  const fields: Record<string, string> = {}; let audio: Buffer | undefined;
  for (const [name, value] of form) {
    if (typeof value === 'string') fields[name] = value;
    else if (name === 'audio') audio = Buffer.from(await value.arrayBuffer());
  }
  return {audio, fields};
}

function parseCandidates(raw: unknown): Candidate[] {
  let list = raw;
  if (typeof raw === 'string') {try {list = JSON.parse(raw);} catch {throw new BadRequest('invalid_candidates');}}
  if (list === undefined || list === null || list === '') return [];
  if (!Array.isArray(list)) throw new BadRequest('invalid_candidates');
  return list.slice(0, 20).filter(c => c && Number.isInteger(c.trackId) && c.trackId > 0).map(c => ({
    trackId: c.trackId, title: String(c.title || ''), artist: String(c.artist || ''), artistId: Number.isInteger(c.artistId) ? c.artistId : undefined,
    cover: typeof c.cover === 'string' ? c.cover : undefined, confidence: Math.max(0, Math.min(1, Number(c.confidence) || 0)), source: c.source === 'local' ? 'local' : 'acr',
  }));
}

const header = (req: IncomingMessage, name: string) => {const v = req.headers[name]; return Array.isArray(v) ? v[0] : v;};

export function createHumServe(overrides: Partial<HumDeps> = {}) {
  const deps: HumDeps = {...defaults, ...overrides};
  return async function serve({path, req, res, root}: {path: string; url?: URL; req: IncomingMessage; res: ServerResponse; root: string}): Promise<boolean> {
    if (path !== '/api/hum' && path !== '/api/hum/refine') return false;
    const send = (status: number, data: unknown) => {res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(data));};
    const repoRoot = join(root, '..');
    const dir = cacheDir(repoRoot);
    const demo = deps.env.HUM_DEMO === '1';
    const keep = (audio: Buffer | undefined, reply: unknown) => {
      if (audio?.length && deps.env.HUM_SAVE !== '0') saveTrial(essaisDir(repoRoot), audio, reply, deps.now?.() || new Date());
    };
    try {
      if (req.method !== 'POST') throw new BadRequest('method_not_allowed', 405);
      const body = await readBody(req);
      const demoTranscript = header(req, 'x-demo-transcript');

      if (path === '/api/hum') {
        const {audio} = await readForm(req, body);
        if (!audio?.length) throw new BadRequest('missing_audio');
        let pcm;
        try {pcm = decodeWav(audio);} catch {throw new BadRequest('invalid_wav');}
        const key = cacheKey('hum', audio, demoTranscript || '');
        const cached = demo ? readCache(dir, key) : null;
        if (cached) {const out = await withPreviews(cached as Reply, deps.deezer); return keep(audio, out), send(200, out), true;}
        const [acr, local, transcript] = await Promise.all([
          deps.identifyWithAcr(audio).catch(() => [] as Candidate[]), // ACRCloud en panne : on continue avec la mélodie locale
          deps.identifyWithMelody(pcm.samples, pcm.sampleRate, repoRoot).catch(() => [] as Candidate[]),
          deps.transcribe(audio, demoTranscript).catch(() => ''),
        ]);
        const reply = isSpeech(transcript)
          ? {kind: 'speech', transcript, candidates: [], found: false}
          : await (async () => {
            const candidates = await keepOriginals(await complete(mergeCandidates([acr, local]).slice(0, MAX_CANDIDATES * 2), deps.deezer), deps.deezer);
            const top = candidates.slice(0, MAX_CANDIDATES);
            return {kind: 'hum', candidates: top, found: (top[0]?.confidence ?? 0) >= FOUND_THRESHOLD};
          })();
        writeCache(dir, key, withoutPreviews(reply as Reply));
        const out = await withPreviews(reply as Reply, deps.deezer);
        return keep(audio, out), send(200, out), true;
      }

      // /api/hum/refine
      let text = '', candidates: Candidate[] = [], audio: Buffer | undefined;
      const type = String(req.headers['content-type'] || '');
      if (type.startsWith('application/json')) {
        let json: any;
        try {json = JSON.parse(body.toString('utf8'));} catch {throw new BadRequest('invalid_json');}
        if (!json || typeof json !== 'object' || Array.isArray(json)) throw new BadRequest('invalid_json');
        text = typeof json.text === 'string' ? json.text.trim().slice(0, 500) : '';
        candidates = parseCandidates(json.candidates);
      } else {
        const form = await readForm(req, body);
        audio = form.audio; candidates = parseCandidates(form.fields.candidates);
        text = (form.fields.text || '').trim().slice(0, 500);
        if (!text && !audio?.length) throw new BadRequest('missing_audio');
      }
      const key = cacheKey('refine', audio || Buffer.alloc(0), text, demoTranscript || '', JSON.stringify(candidates.map(c => c.trackId)));
      const cached = demo ? readCache(dir, key) : null;
      if (cached) {const out = await withPreviews(cached as Reply, deps.deezer); return keep(audio, out), send(200, out), true;}
      if (!text && audio) text = await deps.transcribe(audio, demoTranscript).catch(() => '');
      if (!text) throw new BadRequest('empty_transcript');
      const refineDeps: RefineDeps = {deezer: deps.deezer, apiKey: deps.env.ANTHROPIC_API_KEY || undefined, fetch: deps.fetch, now: deps.now};
      const result = await refine(text, candidates, refineDeps);
      const reply = {kind: 'refine', transcript: text, candidates: result.candidates, found: result.found, why: result.why, engine: result.engine};
      writeCache(dir, key, withoutPreviews(reply as Reply));
      const out = await withPreviews(reply as Reply, deps.deezer);
      return keep(audio, out), send(200, out), true;
    } catch (error) {
      // Codes d'erreur seulement : ni corps reçu, ni en-têtes, ni clé.
      if (error instanceof BadRequest) return send(error.status, {error: error.message}), true;
      return send(502, {error: 'hum_failed'}), true;
    }
  };
}

export const serve = createHumServe();

// Lot humeur (#28), chargé par loadLotRoutes dans src/app.ts (qui a déjà vérifié l'origine des POST).
//   POST /api/mood/plan  JSON {text, seeds?, minutes?}
//        seeds : artistes qu'on aime (noms, ou titres du socle {artist: {name}}) ; ils colorent la sélection.
//        → {text, arc: {start, via, end, shape, duration_min, contraintes, label, points: [{t, v, a}]},
//           tracks: [{id, title, artist, album, preview, duration, bpm, mood: {v, a}, target: {v, a}, at}],
//           engine: 'gemini'|'rules', source: 'live'|'cache', bpmJumps, duration_s}
// Données dans data/mood/ (ignoré par git) : humeurs.json (scripts/mood/build.py), deezer.json (fiches), reponses.json
// (la dernière réponse réussie de chaque phrase : elle ressert quand le réseau ou la bibliothèque manque),
// trajectoires.json (ce que Gemini a compris de chaque phrase : jamais redemandé).
// MOOD_DIR remplace ce dossier ; MOOD_DEMO=1 répond depuis le cache d'abord.
import type {IncomingMessage, ServerResponse} from 'node:http';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {understand, describe, curve, phraseKey, createGeminiGate, MIN_MINUTES, MAX_MINUTES, type Trajectory, type TrajectoryStore} from './trajectory.ts';
import {loadLibrary, type Library} from './library.ts';
import {proposableSongs, type Picked} from './selector.ts';
import {createResolver, type Resolver} from './deezer.ts';
import {selectFast} from './fast.ts';
import {createJsonStore, type JsonStore} from '../room/store.ts';

export type Plan = {
  text: string;
  arc: Trajectory & {label: string; points: {t: number; v: number; a: number}[]};
  tracks: Picked[]; engine: 'gemini' | 'rules'; source: 'live' | 'cache'; bpmJumps: number; duration_s: number;
};

export type MoodDeps = {
  env: Record<string, string | undefined>;
  fetch?: typeof fetch;
  library?: () => Promise<Library>;
  resolve?: Resolver;
  answers?: JsonStore;
  trajectories?: TrajectoryStore;
  memoMs?: number;
};

const MIN_TRACKS = 4; // en dessous, la réponse en direct ne vaut rien : on sert le cache
const MAX_BODY = 32 * 1024;
const LAST = '__last__';
// La voix n'attend que 6 s : toute réponse doit partir avant 5 s, Gemini et Deezer compris.
export const BUDGET = {geminiMs: 2500, totalMs: 4000, deezerMinMs: 900, memoMs: 90_000};
export const WARM_PHRASE = 'une playlist triste qui, dans une heure, me motive';

export const cacheKey = phraseKey;

export function readSeeds(raw: unknown): string[] {
  return (Array.isArray(raw) ? raw : [])
    .map((s: any) => (typeof s === 'string' ? s : typeof s?.artist === 'string' ? s.artist : s?.artist?.name))
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .map(s => s.trim().slice(0, 80)).slice(0, 20);
}

export function createMoodServe(overrides: Partial<MoodDeps> = {}) {
  const env = overrides.env ?? process.env;
  let ready: {library: () => Promise<Library>; resolve: Resolver; answers: JsonStore; trajectories: TrajectoryStore} | undefined;
  const gate = createGeminiGate();
  // La même demande (la voix la pose, puis la page l'affiche) attend le calcul en cours ou reprend sa réponse.
  const memo = new Map<string, {at: number; result: Promise<Plan | null>}>();
  function setup(root: string) {
    if (ready) return ready;
    const dir = env.MOOD_DIR || join(root, '..', 'data', 'mood');
    const log = (message: string) => console.error('humeur :', message);
    let loading: Promise<Library> | undefined;
    ready = {
      library: overrides.library ?? (() => (loading ??= loadLibrary(join(dir, 'humeurs.json')).catch(error => {loading = undefined; throw error;}))),
      resolve: overrides.resolve ?? createResolver({store: createJsonStore(join(dir, 'deezer.json'), log), fetch: overrides.fetch, log}),
      answers: overrides.answers ?? createJsonStore(join(dir, 'reponses.json'), log),
      trajectories: overrides.trajectories ?? createJsonStore(join(dir, 'trajectoires.json'), log),
    };
    return ready;
  }

  function plan(root: string, text: string, seeds: string[], minutes?: number): Promise<Plan | null> {
    const id = JSON.stringify([cacheKey(text), seeds.map(cacheKey).sort(), minutes ?? 0]);
    const known = memo.get(id);
    if (known && Date.now() - known.at < (overrides.memoMs ?? BUDGET.memoMs)) return known.result;
    const result = compose(root, text, seeds, minutes);
    memo.set(id, {at: Date.now(), result});
    // Seule une réponse complète, calculée en direct, est reprise telle quelle.
    result.then(p => {if (!p || p.source !== 'live' || p.duration_s < p.arc.duration_min * 48) memo.delete(id);}, () => memo.delete(id));
    if (memo.size > 50) memo.delete(memo.keys().next().value!);
    return result;
  }

  /** Charge la bibliothèque avant la première demande. */
  async function load(root: string): Promise<void> {
    proposableSongs(await setup(root).library());
  }

  async function compose(root: string, text: string, seeds: string[], minutes?: number): Promise<Plan | null> {
    const started = Date.now();
    const {library, resolve, answers, trajectories} = setup(root);
    const deezerUntil = () => Math.max(started + BUDGET.totalMs, Date.now() + BUDGET.deezerMinMs);
    const key = [cacheKey(text), ...seeds.map(cacheKey).sort(), minutes ?? ''].join('|');
    const saved = () => answers.get(key) as Plan | undefined;
    // Une réponse gardée : les extraits ont expiré, on les redemande (sans réseau, on garde les anciens).
    const replay = async (hit: Plan): Promise<Plan> => {
      const lib = await library().catch(() => null);
      const known = new Map((answers.get(`${LAST}songs`) as [number, string][] | undefined) ?? []);
      const bySong = new Map(lib?.songs.map(s => [s.songId, s]) ?? []);
      const until = deezerUntil();
      const tracks = await Promise.all(hit.tracks.map(async t => {
        const song = bySong.get(known.get(t.id) ?? '');
        const fresh = song ? await resolve(song, {until, bpm: false}).catch(() => null) : null;
        return fresh && fresh.id === t.id ? {...t, preview: fresh.preview} : t;
      }));
      return {...hit, tracks, source: 'cache'};
    };
    if (env.MOOD_DEMO === '1' && saved()) return replay(saved()!);

    const {trajectory, engine} = await understand(text, {
      geminiKey: (env.GEMINI_API_KEY || '').trim() || undefined,
      models: (env.GEMINI_MODELS || '').split(',').map(m => m.trim()).filter(Boolean),
      timeoutMs: BUDGET.geminiMs,
      fetch: overrides.fetch, log: m => console.error('humeur :', m),
      cache: trajectories, gate,
    });
    if (minutes) trajectory.duration_min = minutes;
    // Gemini en panne alors qu'on a déjà une réponse à cette phrase : elle vaut mieux que les règles.
    if (engine === 'rules' && saved()?.engine === 'gemini') return replay(saved()!);

    let live: Plan | null = null;
    // Quand un style est demandé, la playlist d'une autre phrase ne peut pas servir de réponse.
    const styled = [trajectory.start, ...trajectory.via, trajectory.end].some(p => p.style);
    try {
      const songIds = new Map((answers.get(`${LAST}songs`) as [number, string][] | undefined) ?? []);
      const lib = await library();
      const selection = await selectFast(trajectory, lib, {
        seeds, resolver: resolve, until: deezerUntil,
        onFound: (song, found) => songIds.set(found.id, song.songId),
      });
      const wanted = trajectory.duration_min * 60;
      // Avec un style, une playlist tronquée peut avoir perdu son arrivée : elle doit couvrir l'essentiel de la durée.
      const enough = styled ? selection.duration_s >= wanted * 0.8 : selection.tracks.length >= MIN_TRACKS;
      if (enough || (selection.tracks.length && selection.duration_s >= wanted * 0.8)) {
        live = {text, arc: {...trajectory, label: describe(trajectory), points: curve(trajectory)}, engine, source: 'live', ...selection};
        // Une playlist tronquée par une panne ne remplace pas une réponse complète déjà gardée.
        if (selection.duration_s >= wanted * 0.8) {
          answers.set(key, live);
          answers.set(LAST, live);
          const kept = new Set(selection.tracks.map(t => t.id));
          answers.set(`${LAST}songs`, [...songIds].filter(([id]) => kept.has(id)).concat([...songIds].filter(([id]) => !kept.has(id))).slice(0, 2000));
        } else if (saved()) return replay(saved()!);
      }
    } catch (error) {console.error('humeur :', (error as Error).message);}
    if (live) return live;
    const fallback = saved() ?? (styled ? undefined : answers.get(LAST) as Plan | undefined);
    return fallback ? replay(fallback) : null;
  }

  async function serve({path, req, res, root}: {path: string; url?: URL; req: IncomingMessage; res: ServerResponse; root: string}): Promise<boolean> {
    if (path !== '/api/mood/plan') return false;
    const send = (status: number, data: unknown) => {res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(data)); return true;};
    if (req.method !== 'POST') return send(405, {error: 'method_not_allowed'});
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(415, {error: 'unsupported_content_type'});
    try {
      const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of req) {size += chunk.length; if (size > MAX_BODY) return send(413, {error: 'body_too_large'}); chunks.push(Buffer.from(chunk));}
      let body: any;
      try {body = JSON.parse(Buffer.concat(chunks).toString('utf8'));} catch {return send(400, {error: 'invalid_json'});}
      const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 300) : '';
      if (!text) return send(400, {error: 'empty_text'});
      const minutes = Number.isFinite(body.minutes) && body.minutes > 0 ? Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, Math.round(body.minutes))) : undefined;
      const result = await plan(root, text, readSeeds(body.seeds), minutes);
      return result ? send(200, result) : send(503, {error: 'mood_unavailable', hint: 'nice -n 10 uv run track1/scripts/mood/build.py'});
    } catch (error) {
      console.error('humeur :', (error as Error).message);
      return send(502, {error: 'mood_failed'});
    }
  }

  return Object.assign(serve, {
    /** Au démarrage : la bibliothèque, puis une phrase type (connexion à Gemini et à Deezer, premières fiches gardées). */
    async warm(root: string, phrase = WARM_PHRASE): Promise<void> {
      await load(root);
      await plan(root, phrase, []);
    },
  });
}

export const serve = createMoodServe();

// Préchauffage dès que le serveur charge ce lot, sans le retarder. Jamais pendant les tests, ni sans bibliothèque.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
if (!process.env.NODE_TEST_CONTEXT && existsSync(join(process.env.MOOD_DIR || join(ROOT, '..', 'data', 'mood'), 'humeurs.json'))) {
  const started = Date.now();
  setImmediate(() => serve.warm(ROOT).then(
    () => console.log(`humeur : prête (${((Date.now() - started) / 1000).toFixed(1)} s)`),
    error => console.error('humeur : préchauffage impossible :', (error as Error).message),
  ));
}

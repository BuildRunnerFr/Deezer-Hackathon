// L'espace d'écoute de la salle (maquette 6) : les vecteurs CLAP des titres et des mots, demandés au petit service
// Python src/room/clap_server.py (127.0.0.1:3297 par défaut, voir son en-tête pour le lancer) et gardés dans un
// magasin JSON (data/room/clap.json). Le jour de la démo, la salle rejoue le magasin sans Python ni réseau.
// Service injoignable : on ne rend que ce qui est en cache, et on réessaie 30 s plus tard.
import type {AudioSpace, Track} from './types.ts';
import type {JsonStore} from './store.ts';
import {ROOM_WORDS} from './words.ts';

export const DEFAULT_CLAP_URL = 'http://127.0.0.1:3297';

export type ClapOptions = {
  url?: string; // adresse du service, http://127.0.0.1:3297 par défaut
  store: JsonStore; // vecteurs gardés : `t:<id>` pour un titre, `w:<prompt>` pour un mot
  log?: (message: string, error?: unknown) => void;
  fetch?: typeof fetch;
  waitMs?: number; // attente maximale d'un appel à tracks() ; au-delà, on rend le cache et le calcul continue, 12 s par défaut
  timeoutMs?: number; // délai maximal d'un appel au service, 60 s par défaut (un lot de 100 extraits prend 15 à 25 s)
  wordTimeoutMs?: number; // délai maximal pour les mots, 5 s par défaut
  retryMs?: number; // pause après une panne du service, 30 s par défaut
  now?: () => number;
};

const BATCH = 100; // titres par appel (le service en accepte 200)
const FAILED_RETRY_MS = 10 * 60 * 1000; // un extrait illisible n'est pas redemandé avant 10 min

export type ClapSpace = AudioSpace & {
  /** true si le service a répondu à son dernier appel (ou n'a pas encore été appelé). */
  online(): boolean;
};

const WORD_BATCH = 32; // le service en accepte 64 (clap_server.py)

const PRIOR_MIN_TRACKS = 200; // en dessous, la proximité ordinaire d'un mot n'est pas fiable : pas de filtre

export function createClapSpace(opts: ClapOptions): ClapSpace {
  const base = (opts.url || DEFAULT_CLAP_URL).replace(/\/+$/, '');
  const doFetch = opts.fetch ?? globalThis.fetch;
  const log = opts.log ?? (() => {});
  const now = opts.now ?? Date.now;
  const waitMs = opts.waitMs ?? 12_000;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const wordTimeoutMs = opts.wordTimeoutMs ?? 5_000;
  const retryMs = opts.retryMs ?? 30_000;
  const {store} = opts;

  let downUntil = 0;
  const inflight = new Map<number, Promise<void>>();
  const failedUntil = new Map<number, number>();
  const wordJobs = new Map<string, Promise<void>>();

  const trackKey = (id: number) => `t:${id}`;
  const wordKey = (prompt: string) => `w:${prompt}`;
  const cached = (key: string): number[] | null => {
    const v = store.get(key);
    return isVector(v) ? v : null;
  };

  /** Un POST JSON au service ; null s'il est en panne (et on ne le rappelle pas avant `retryMs`). */
  async function post(path: string, body: unknown, ms: number): Promise<{vectors?: Record<string, unknown>} | null> {
    if (now() < downUntil) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await doFetch(base + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal: ctrl.signal});
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as {vectors?: Record<string, unknown>};
    } catch (error) {
      const why = ctrl.signal.aborted ? `pas de réponse en ${ms / 1000} s` : (error as Error).message;
      log(`écoute (CLAP) injoignable sur ${base} : ${why} ; on rend le cache et on réessaie dans ${retryMs / 1000} s`);
      downUntil = now() + retryMs;
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function startTracks(missing: Track[]) {
    const job = (async () => {
      for (let i = 0; i < missing.length; i += BATCH) {
        const batch = missing.slice(i, i + BATCH);
        const r = await post('/tracks', {tracks: batch.map((t) => ({id: t.id, preview: t.preview}))}, timeoutMs);
        if (!r) return;
        const vectors = r.vectors ?? {};
        for (const t of batch) {
          const v = vectors[String(t.id)];
          if (isVector(v)) store.set(trackKey(t.id), v);
          else failedUntil.set(t.id, now() + FAILED_RETRY_MS); // extrait illisible ou expiré
        }
      }
    })().catch((error) => log('calcul des vecteurs impossible', error));
    for (const t of missing) inflight.set(t.id, job);
    void job.finally(() => {
      for (const t of missing) if (inflight.get(t.id) === job) inflight.delete(t.id);
    });
  }

  async function tracks(list: Track[], callOpts: {waitMs?: number} = {}): Promise<Map<number, number[]>> {
    const unique = [...new Map(list.filter((t) => t && Number.isSafeInteger(t.id)).map((t) => [t.id, t])).values()];
    const missing = unique.filter((t) => !cached(trackKey(t.id)) && !inflight.has(t.id)
      && /^https:\/\//.test(t.preview || '') && (failedUntil.get(t.id) ?? 0) <= now());
    if (missing.length && now() >= downUntil) startTracks(missing);
    const pending = [...new Set(unique.map((t) => inflight.get(t.id)).filter((p) => p !== undefined))];
    if (pending.length) await raceTimeout(Promise.all(pending), Math.max(0, callOpts.waitMs ?? waitMs));
    const out = new Map<number, number[]>();
    for (const t of unique) {
      const v = cached(trackKey(t.id));
      if (v) out.set(t.id, v);
    }
    return out;
  }

  async function word(w: {id: string; prompt: string}): Promise<number[] | null> {
    const prompt = typeof w?.prompt === 'string' ? w.prompt.slice(0, 200) : '';
    if (!prompt) return null;
    const hit = cached(wordKey(prompt));
    if (hit) return hit;
    // Ce mot, plus des mots du dictionnaire pas encore calculés (WORD_BATCH en tout par appel, environ 0,5 s) : le
    // dictionnaire se remplit au fil des mots demandés, et les puces sont instantanées.
    let job = wordJobs.get(prompt);
    if (!job) {
      const others = ROOM_WORDS.map((d) => d.prompt).filter((p) => p !== prompt && !cached(wordKey(p)) && !wordJobs.has(p));
      const prompts = [prompt, ...new Set(others)].slice(0, WORD_BATCH);
      job = (async () => {
        const r = await post('/words', {words: Object.fromEntries(prompts.map((p, i) => [String(i), p]))}, wordTimeoutMs);
        prompts.forEach((p, i) => {
          const v = r?.vectors?.[String(i)];
          if (isVector(v)) store.set(wordKey(p), v);
        });
      })().finally(() => {for (const p of prompts) wordJobs.delete(p);});
      for (const p of prompts) wordJobs.set(p, job);
    }
    await job;
    return cached(wordKey(prompt));
  }

  // Proximité ordinaire d'un mot : sur tous les titres gardés, recalculée quand l'écoute en connaît 50 de plus.
  const priors = new WeakMap<number[], {n: number; mean: number; sd: number}>();
  function wordPrior(v: number[]): {mean: number; sd: number} | null {
    const keys = store.keys?.().filter((k) => k.startsWith('t:')) ?? [];
    if (keys.length < PRIOR_MIN_TRACKS) return null;
    const hit = priors.get(v);
    if (hit && keys.length < hit.n + 50) return hit;
    const cos: number[] = [];
    for (const k of keys) {
      const t = store.get(k);
      if (isVector(t) && t.length === v.length) { let s = 0; for (let i = 0; i < v.length; i++) s += t[i] * v[i]; cos.push(s); }
    }
    if (cos.length < PRIOR_MIN_TRACKS) return null;
    const mean = cos.reduce((a, b) => a + b, 0) / cos.length;
    const sd = Math.sqrt(cos.reduce((a, b) => a + (b - mean) ** 2, 0) / cos.length);
    const prior = {n: keys.length, mean, sd};
    priors.set(v, prior);
    return prior;
  }

  return {tracks, word, wordPrior, online: () => now() >= downUntil};
}

function isVector(v: unknown): v is number[] {
  return Array.isArray(v) && v.length >= 2 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
}

async function raceTimeout(p: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([p, new Promise<void>((r) => {timer = setTimeout(r, ms); timer.unref?.();})]);
  clearTimeout(timer);
}

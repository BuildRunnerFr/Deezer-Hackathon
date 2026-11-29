// Catalogue Deezer de la salle : l'API publique https://api.deezer.com (sans authentification).
// Une seule file d'attente espace les appels (Deezer coupe au-delà d'environ 50 appels en 5 s),
// les requêtes identiques simultanées sont fusionnées, et les réponses stables sont gardées en mémoire.
// Avec un magasin (`store`), chaque réponse est aussi gardée sur disque et resservie quand Deezer ne répond plus,
// refuse (quota partagé de la salle au pitch, code 4) ou tarde plus de `staleMs` (1,5 s). Seule une vraie réponse est
// gardée, jamais une erreur. Un extrait gardé dont la signature a expiré n'est pas resservi : `preview` vide, `stale`.
import type {ArtistRef, Catalog, Track} from './types.ts';
import type {JsonStore} from './store.ts';

const API = 'https://api.deezer.com';
const TRACK_TTL_MS = 10 * 60 * 1000; // les URL d'extrait expirent vers 15 min

export type CatalogOptions = {
  fetch?: typeof fetch;
  minIntervalMs?: number; // écart minimal entre deux appels, 115 ms par défaut
  now?: () => number; // horloge du cache (les tests la remplacent)
  timeoutMs?: number; // délai maximal d'un appel, 8 s par défaut
  quotaRetryMs?: number; // attente avant la relance après l'erreur de quota (code 4), 5 s par défaut
  store?: JsonStore; // réponses figées pour la démo : écrites à chaque succès, relues quand Deezer ne répond pas
  clock?: () => number; // horloge de l'espacement des appels (Date.now par défaut ; les tests en injectent une fausse)
  sleep?: (ms: number) => Promise<void>; // attente de l'espacement et de la relance de quota (les tests l'injectent)
  staleMs?: number; // au-delà, la réponse gardée sur disque est servie et l'appel finit en arrière-plan (1,5 s par défaut)
  cooldownMs?: number; // après un refus ou une lenteur, les réponses gardées partent sans appel pendant ce temps (10 s)
};

/** L'adresse d'un extrait est signée (`hdnea=exp=<secondes>`) : expirée, ou à moins de 2 min de l'être. */
export function previewExpired(url: string, nowMs: number): boolean {
  const exp = /[?&~=]exp=(\d+)/.exec(url);
  return exp ? Number(exp[1]) * 1000 < nowMs + 120_000 : false;
}

/** Un titre dont l'extrait a expiré perd son adresse et le dit (`stale`) ; les autres passent tels quels. */
function fresh(t: Track, nowMs: number): Track {
  return t.preview && previewExpired(t.preview, nowMs) ? {...t, preview: '', stale: true} : t;
}

type Cached = {value: unknown; expires: number};

export function createDeezerCatalog(opts: CatalogOptions = {}): Catalog {
  const doFetch = opts.fetch ?? globalThis.fetch;
  const gap = opts.minIntervalMs ?? 115;
  const now = opts.now ?? Date.now;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const quotaRetryMs = opts.quotaRetryMs ?? 5000;
  const clock = opts.clock ?? Date.now;
  const wait = opts.sleep ?? sleep;
  const staleMs = opts.staleMs ?? 1500;
  const cooldownMs = opts.cooldownMs ?? 10_000;
  // Deezer vient de refuser (quota) ou de tarder : jusqu'à cette heure, ce qui est gardé sur disque part sans appel,
  // pour ne pas attendre à chaque geste et ne pas user davantage le quota partagé de la salle.
  let degradedUntil = -Infinity;

  // File d'attente partagée, à deux voies : chaque appel prend un créneau au moins `gap` ms après le précédent, et
  // la voie normale (les gestes de la salle) passe toujours avant la voie lente (le préchauffage). Une seule file
  // faisait attendre un geste derrière les dizaines d'appels d'un préchauffage (bug du 28 nov. : 15 à 20 s).
  type Lane = {low: boolean};
  const waiting: {lane: Lane; go: () => void}[] = [];
  let last = -Infinity;
  let pumping = false;
  const pump = async () => {
    if (pumping) return;
    pumping = true;
    try {
      while (waiting.length) {
        const left = last + gap - clock();
        if (left > 0) await wait(left);
        let i = waiting.findIndex((w) => !w.lane.low);
        if (i < 0) i = 0;
        const [w] = waiting.splice(i, 1);
        last = clock();
        w.go();
      }
    } finally {
      pumping = false;
    }
  };
  const slot = (lane: Lane): Promise<void> => new Promise((go) => { waiting.push({lane, go}); void pump(); });

  const cache = new Map<string, Cached>();
  const inflight = new Map<string, {p: Promise<unknown>; lane: Lane}>();

  /** Un appel brut : créneau, délai maximal, une relance sur l'erreur de quota. `null` si Deezer n'a pas la donnée. */
  async function call(path: string, lane: Lane, onRefused: () => void = () => {}): Promise<any> {
    for (let attempt = 0; ; attempt++) {
      await slot(lane);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      let body: any;
      try {
        const res = await doFetch(API + path, {signal: ctrl.signal, headers: {Accept: 'application/json'}});
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        body = await res.json();
      } catch (e) {
        const why = ctrl.signal.aborted ? `pas de réponse en ${timeoutMs / 1000} s` : (e as Error).message;
        throw new Error(`Deezer injoignable (${path}) : ${why}`);
      } finally {
        clearTimeout(timer);
      }
      const err = body?.error;
      if (!err) { degradedUntil = -Infinity; return body; }
      if (err.code === 4) { degradedUntil = clock() + cooldownMs; onRefused(); }
      if (err.code === 4 && attempt === 0) {
        await wait(quotaRetryMs);
        continue;
      }
      if (err.code === 800) return null; // « no data » : l'objet n'existe pas
      throw new Error(`Deezer a refusé ${path} : ${err.message ?? 'erreur'} (code ${err.code})`);
    }
  }

  /**
   * Fusionne les requêtes identiques en cours et garde la réponse `ttl` ms (0 : pas de cache).
   * `storeFirst` : la réponse gardée sur disque est resservie avant tout appel (la première vraie réponse est figée).
   */
  function get<T>(low: boolean, path: string, ttl: number, convert: (body: any) => T, storeFirst = false): Promise<T> {
    const hit = cache.get(path);
    if (hit && hit.expires > now()) return Promise.resolve(hit.value as T);
    const stored = storeFirst ? opts.store?.get(path) : undefined;
    if (stored !== undefined && stored !== null) {
      const value = convert(stored);
      if (ttl > 0) cache.set(path, {value, expires: now() + ttl});
      return Promise.resolve(value);
    }
    const running = inflight.get(path);
    if (running) {
      if (!low) running.lane.low = false; // un geste a besoin d'un appel du préchauffage : il passe sur la voie normale
      return running.p as Promise<T>;
    }
    const saved = opts.store?.get(path);
    if (saved !== undefined && clock() < degradedUntil) return Promise.resolve(convert(saved));
    const lane: Lane = {low};
    let refused = () => {};
    // Une vraie réponse de Deezer : gardée sur disque et en mémoire, même si elle arrive après le repli.
    const network = call(path, lane, () => refused()).then(body => {
      opts.store?.set(path, body);
      const value = convert(body);
      if (ttl > 0) cache.set(path, {value, expires: now() + ttl});
      return value;
    });
    network.catch(() => {}); // perdue derrière le repli : l'échec n'est ni gardé ni signalé
    let p: Promise<T>;
    if (saved === undefined) {
      p = network; // rien de gardé : on attend Deezer, ses erreurs remontent
    } else {
      // Réponse gardée : Deezer a `staleMs` pour répondre, sinon (ou s'il refuse) on la ressert sans la remettre en cache.
      p = new Promise<T>((resolve) => {
        const fallback = () => resolve(convert(saved));
        refused = fallback; // refus de quota : la réponse gardée part tout de suite, la relance continue derrière
        const timer = setTimeout(() => { degradedUntil = clock() + cooldownMs; fallback(); }, staleMs);
        network.then(resolve, fallback).finally(() => clearTimeout(timer));
      });
    }
    // L'appel reste « en cours » jusqu'à la réponse de Deezer : pendant un repli, les demandes suivantes reçoivent la
    // réponse gardée sans relancer d'appel (le quota de la salle n'en reçoit pas un de plus).
    const done = () => { if (inflight.get(path)?.p === p) inflight.delete(path); };
    network.then(done, done);
    inflight.set(path, {p, lane});
    return p;
  }

  const fresh1 = (t: Track | null) => (t ? fresh(t, now()) : t);
  const freshAll = (ts: Track[]) => ts.map((t) => fresh(t, now()));
  const view = (low: boolean): Catalog => ({
    search: query => {
      // La recherche de Deezer ignore la casse et les espaces en trop : « the girl from ipanema » et « The Girl from
      // Ipanema » sont une seule question, donc une seule réponse gardée (Deezer coupé au pitch, 29 nov.). Une réponse
      // gardée sous une autre écriture de la même question sert de réponse gardée.
      const q = normalizeQuery(query);
      if (!q) return Promise.resolve([]);
      const path = `/search?q=${encodeURIComponent(q)}&limit=10`;
      if (opts.store && opts.store.get(path) === undefined) {
        const twin = opts.store.keys?.().find((k) => k.startsWith('/search?q=') && k.endsWith('&limit=10') && normalizeQuery(safeDecode(k.slice(10, -9))) === q);
        if (twin) opts.store.set(path, opts.store.get(twin));
      }
      return get(low, path, 0, b => toTracks(b).slice(0, 10)).then(freshAll);
    },
    track: id => get(low, `/track/${Number(id)}`, TRACK_TTL_MS, b => (b ? toTrack(b) : null)).then(fresh1),
    relatedArtists: id =>
      get(low, `/artist/${Number(id)}/related?limit=20`, Infinity, b =>
        (b?.data ?? []).filter((a: any) => a && typeof a.id === 'number').map((a: any): ArtistRef => ({id: a.id, name: String(a.name ?? '')})),
      ),
    topTracks: id => get(low, `/artist/${Number(id)}/top?limit=5`, Infinity, toTracks).then(freshAll),
    // La radio change à chaque appel : la première vraie réponse est figée sur disque et resservie d'un redémarrage
    // à l'autre, pour que le vivier du creuset et la démo restent les mêmes.
    artistRadio: id => get(low, `/artist/${Number(id)}/radio?limit=25`, Infinity, toTracks, true).then(freshAll),
    background: () => view(true),
  });
  return view(false);
}

function toTracks(body: any): Track[] {
  return (body?.data ?? []).map(toTrack).filter((t: Track | null): t is Track => t !== null);
}

/** Convertit un titre Deezer vers le type `Track` du contrat ; `null` s'il manque l'essentiel. */
export function toTrack(t: any): Track | null {
  if (!t || typeof t.id !== 'number' || !t.artist || typeof t.artist.id !== 'number') return null;
  return {
    id: t.id,
    title: String(t.title ?? ''),
    artist: {id: t.artist.id, name: String(t.artist.name ?? '')},
    album: {id: Number(t.album?.id ?? 0), title: String(t.album?.title ?? ''), cover: String(t.album?.cover_medium ?? t.album?.cover ?? '')},
    preview: String(t.preview ?? ''),
    duration: Number(t.duration ?? 0),
  };
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** Une question de recherche sous sa forme unique : minuscules, espaces simples. */
export function normalizeQuery(query: string): string {
  return query.trim().toLocaleLowerCase('fr').replace(/\s+/g, ' ');
}
function safeDecode(s: string): string {
  try { return decodeURIComponent(s); } catch { return s; }
}

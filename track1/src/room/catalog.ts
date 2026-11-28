// Catalogue Deezer de la salle : l'API publique https://api.deezer.com (sans authentification).
// Une seule file d'attente espace les appels (Deezer coupe au-delà d'environ 50 appels en 5 s),
// les requêtes identiques simultanées sont fusionnées, et les réponses stables sont gardées en mémoire.
// Avec un magasin (`store`), chaque réponse est aussi gardée sur disque et resservie quand Deezer ne répond plus.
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
};

type Cached = {value: unknown; expires: number};

export function createDeezerCatalog(opts: CatalogOptions = {}): Catalog {
  const doFetch = opts.fetch ?? globalThis.fetch;
  const gap = opts.minIntervalMs ?? 115;
  const now = opts.now ?? Date.now;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const quotaRetryMs = opts.quotaRetryMs ?? 5000;
  const clock = opts.clock ?? Date.now;
  const wait = opts.sleep ?? sleep;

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
  async function call(path: string, lane: Lane): Promise<any> {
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
      if (!err) return body;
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
    const lane: Lane = {low};
    const p = call(path, lane)
      .then(body => {
        opts.store?.set(path, body);
        return body;
      }, error => {
        const saved = opts.store?.get(path);
        if (saved === undefined) throw error;
        return saved; // réponse figée : la démo continue sans réseau
      })
      .then(body => {
        const value = convert(body);
        if (ttl > 0) cache.set(path, {value, expires: now() + ttl});
        return value;
      })
      .finally(() => inflight.delete(path));
    inflight.set(path, {p, lane});
    return p;
  }

  const view = (low: boolean): Catalog => ({
    search: query =>
      query.trim() ? get(low, `/search?q=${encodeURIComponent(query.trim())}&limit=10`, 0, b => toTracks(b).slice(0, 10)) : Promise.resolve([]),
    track: id => get(low, `/track/${Number(id)}`, TRACK_TTL_MS, b => (b ? toTrack(b) : null)),
    relatedArtists: id =>
      get(low, `/artist/${Number(id)}/related?limit=20`, Infinity, b =>
        (b?.data ?? []).filter((a: any) => a && typeof a.id === 'number').map((a: any): ArtistRef => ({id: a.id, name: String(a.name ?? '')})),
      ),
    topTracks: id => get(low, `/artist/${Number(id)}/top?limit=5`, Infinity, toTracks),
    // La radio change à chaque appel : la première vraie réponse est figée sur disque et resservie d'un redémarrage
    // à l'autre, pour que le vivier du creuset et la démo restent les mêmes.
    artistRadio: id => get(low, `/artist/${Number(id)}/radio?limit=25`, Infinity, toTracks, true),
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

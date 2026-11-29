// Métadonnées d'un titre qui n'est pas le titre phare d'un artiste de la carte (le son d'arrivée du voyage).
// Source : l'API publique Deezer (api.deezer.com/track/<id>), gardée dans data/titres.json.
// Le son du fil rouge du pitch est connu d'avance, pour que la démo tienne sans réseau.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {dataDir} from './graph.ts';

export type TrackInfo = {id: number; title: string; artist: string; artistId: number; fans?: number};
export type TrackLookup = (id: number) => Promise<TrackInfo | null>;

// « Menina de Vermelho », MC Menor JP : le son fredonné à l'étape 1 et l'arrivée à São Paulo (kickoff/pitch-fil-rouge.md).
export const ARRIVAL_TRACK: TrackInfo = {id: 3045191821, title: 'Menina de Vermelho', artist: 'MC Menor JP', artistId: 286253401, fans: 9605};

export function createTrackLookup(options: {cachePath?: string; fetchImpl?: typeof fetch} = {}): TrackLookup {
  const cachePath = options.cachePath || join(dataDir(), 'titres.json');
  const fetchImpl = options.fetchImpl || fetch;
  let cache: Record<string, TrackInfo> = {[ARRIVAL_TRACK.id]: ARRIVAL_TRACK};
  try { cache = {...cache, ...JSON.parse(readFileSync(cachePath, 'utf8'))}; } catch { /* pas encore de cache */ }
  return async (id) => {
    if (cache[id]) return cache[id];
    try {
      const res = await fetchImpl(`https://api.deezer.com/track/${id}`, {signal: AbortSignal.timeout(5000)});
      const t = await res.json() as {id?: number; title?: string; artist?: {id: number; name: string}; error?: unknown};
      if (!res.ok || t.error || !t.id || !t.title || !t.artist) return null;
      cache[id] = {id: t.id, title: t.title, artist: t.artist.name, artistId: t.artist.id};
      try { mkdirSync(dirname(cachePath), {recursive: true}); writeFileSync(cachePath, JSON.stringify(cache, null, 1)); } catch (error) { console.warn('Cache des titres non écrit', error instanceof Error ? error.message : error); }
      return cache[id];
    } catch (error) {
      console.warn('API Deezer injoignable pour le titre', id, error instanceof Error ? error.message : error);
      return null;
    }
  };
}

// Le titre phare d'un artiste sur la carte est parfois le titre d'un autre (« BANTU MENTALITÉ » est de SDM,
// avec Ninho). Le trajet explique la place de l'artiste sur la carte : il lui faut un titre dont il est l'artiste
// principal. ownTrack garde le titre de la carte s'il est bon, sinon prend le premier de son top Deezer qui l'est.
// Réponses gardées dans data/titres-artistes.json ; sans réseau, le titre de la carte reste.
export type OwnTrack = (artistId: number, trackId: number) => Promise<{id: number; title: string} | null>;
export function createOwnTrack(options: {cachePath?: string; fetchImpl?: typeof fetch; lookup?: TrackLookup} = {}): OwnTrack {
  const cachePath = options.cachePath || join(dataDir(), 'titres-artistes.json');
  const fetchImpl = options.fetchImpl || fetch;
  const lookup = options.lookup || createTrackLookup({fetchImpl});
  let cache: Record<string, {id: number; title: string} | {keep: true}> = {};
  try { cache = JSON.parse(readFileSync(cachePath, 'utf8')); } catch { /* pas encore de cache */ }
  const save = () => { try { mkdirSync(dirname(cachePath), {recursive: true}); writeFileSync(cachePath, JSON.stringify(cache, null, 1)); } catch { /* le cache en mémoire suffit */ } };
  return async (artistId, trackId) => {
    const key = `${artistId}:${trackId}`;
    const hit = cache[key];
    if (hit) return 'keep' in hit ? null : hit;
    const info = await lookup(trackId);
    if (!info) return null; // inconnu ou réseau absent : on ne tranche pas
    if (info.artistId === artistId) { cache[key] = {keep: true}; save(); return null; }
    try {
      const res = await fetchImpl(`https://api.deezer.com/artist/${artistId}/top?limit=10`, {signal: AbortSignal.timeout(5000)});
      const body = await res.json() as {data?: {id: number; title: string; artist?: {id: number}}[]; error?: unknown};
      // Un refus (quota dépassé : code 4, souvent en HTTP 200) n'est pas une réponse : rien n'est gardé.
      if (!res.ok || body.error || !Array.isArray(body.data)) return null;
      const own = body.data.find((t) => t.artist?.id === artistId);
      cache[key] = own ? {id: own.id, title: own.title} : {keep: true};
      save();
      return own ? cache[key] as {id: number; title: string} : null;
    } catch (error) {
      console.warn('API Deezer injoignable pour le top de', artistId, error instanceof Error ? error.message : error);
      return null;
    }
  };
}

// Un titre dit par l'auditeur (« Bolide allemand de SDM », « Mas que nada ») → un vrai titre Deezer.
// Recherche /search?q=track:"…", puis vérification : le titre rendu doit être celui qui est dit, et, quand un artiste
// est nommé, son artiste aussi. Sans artiste nommé, il faut au moins deux mots et un titre très écouté (sauf si
// l'auditeur a dit « le titre … ») ; à titre égal, un artiste présent sur la carte passe devant.
export type TrackSearch = (query: string, options?: {explicit?: boolean}) => Promise<TrackInfo | null>;
export const MIN_BARE_RANK = 200_000;
type Hit = {id: number; title: string; title_short?: string; rank?: number; artist?: {id: number; name: string}};

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const bare = (s: string) => plain(s.replace(/\s*[([].*$/, '').replace(/\s+-\s+.*$/, '')).replace(/^(?:le|la|les|l|un|une) /, '');
const sameArtist = (found: string, said: string) => ` ${plain(found)} `.includes(` ${plain(said)} `);

// Les découpes « titre de artiste », de la plus à droite à la plus à gauche (« La vie en rose d'Édith Piaf »).
export function splitTitle(query: string): {title: string; artist: string}[] {
  return [...query.matchAll(/\s+(?:de\s+|d['’]\s*|par\s+)/giu)].reverse()
    .map((m) => ({title: query.slice(0, m.index).trim(), artist: query.slice(m.index + m[0].length).trim()}))
    .filter((x) => x.title && x.artist);
}

export function createTrackSearch(options: {fetchImpl?: typeof fetch; onMap?: (artistId: number) => boolean; cachePath?: string} = {}): TrackSearch {
  const fetchImpl = options.fetchImpl || fetch;
  const onMap = options.onMap || (() => false);
  const search = async (q: string): Promise<Hit[]> => {
    const res = await fetchImpl(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=25`, {signal: AbortSignal.timeout(4000)});
    const body = await res.json() as {data?: Hit[]; error?: unknown};
    if (!res.ok || body.error) throw new Error('refus de l\'API Deezer'); // quota : pas un « aucun résultat »
    return body.data || [];
  };
  const best = (hits: Hit[], title: string) => hits
    .filter((h) => h.artist && (bare(h.title_short || h.title) === bare(title) || bare(h.title) === bare(title)))
    .sort((a, b) => Number(onMap(b.artist!.id)) - Number(onMap(a.artist!.id)) || (b.rank || 0) - (a.rank || 0))[0];
  const info = (h: Hit): TrackInfo => ({id: h.id, title: h.title_short || h.title, artist: h.artist!.name, artistId: h.artist!.id});
  const quoted = (s: string) => `"${s.replace(/"/g, ' ')}"`;
  const kept = diskCache<TrackInfo>(options.cachePath ?? (options.fetchImpl ? null : join(dataDir(), 'trajet', 'recherches.json')));
  return async (raw, {explicit = false} = {}) => {
    const query = raw.trim().slice(0, 120);
    if (!query) return null;
    const key = `${explicit ? '!' : ''}${plain(query)}`;
    const hit = kept.get(key);
    if (hit) return hit;
    const found = await find(query, explicit);
    if (found) kept.set(key, found); // un titre trouvé seulement : un refus ou un échec n'est jamais gardé
    return found;
  };
  async function find(query: string, explicit: boolean): Promise<TrackInfo | null> {
    try {
      for (const {title, artist} of splitTitle(query).slice(0, 2)) {
        const hit = best((await search(`track:${quoted(title)} artist:${quoted(artist)}`)).filter((h) => h.artist && sameArtist(h.artist.name, artist)), title);
        if (hit) return info(hit);
      }
      if (!explicit && plain(query).split(' ').length < 2) return null;
      const hit = best((await search(`track:${quoted(query)}`)).filter((h) => explicit || (h.rank || 0) >= MIN_BARE_RANK), query);
      return hit ? info(hit) : null;
    } catch (error) {
      console.warn('API Deezer injoignable pour la recherche de', query, error instanceof Error ? error.message : error);
      return null;
    }
  }
}

// Les artistes que Deezer rapproche d'un artiste absent de la carte : le trajet entre dans la galaxie par l'un d'eux.
export type Related = (artistId: number) => Promise<number[]>;
// Réponses gardées dans data/trajet/proches.json (le partage du quota de l'API dans la salle du pitch).
export function createRelated(options: {fetchImpl?: typeof fetch; cachePath?: string} = {}): Related {
  const fetchImpl = options.fetchImpl || fetch;
  const kept = diskCache<number[]>(options.cachePath ?? (options.fetchImpl ? null : join(dataDir(), 'trajet', 'proches.json')));
  return async (artistId) => {
    const hit = kept.get(String(artistId));
    if (hit) return hit;
    try {
      const res = await fetchImpl(`https://api.deezer.com/artist/${artistId}/related?limit=25`, {signal: AbortSignal.timeout(4000)});
      const body = await res.json() as {data?: {id: number}[]; error?: unknown};
      if (!res.ok || body.error || !Array.isArray(body.data)) return [];
      const ids = body.data.map((a) => a.id);
      kept.set(String(artistId), ids);
      return ids;
    } catch {
      return [];
    }
  };
}

// Un petit cache JSON sur disque (hors git, sous data/) : lu une fois, réécrit à chaque ajout.
// path null : en mémoire seulement (un transport de test ne doit jamais écrire dans le vrai cache de data/).
export function diskCache<T>(path: string | null) {
  let data: Record<string, T> = {};
  if (path) try { data = JSON.parse(readFileSync(path, 'utf8')); } catch { /* pas encore de cache */ }
  return {
    get: (key: string): T | undefined => data[key],
    set(key: string, value: T) {
      data[key] = value;
      if (!path) return;
      try { mkdirSync(dirname(path), {recursive: true}); writeFileSync(path, JSON.stringify(data)); } catch (error) { console.warn('Cache non écrit', path, error instanceof Error ? error.message : error); }
    },
  };
}

// Le détail d'un titre pour l'aperçu et la playlist du voyage (durée, pochette d'album) : la page le demandait titre
// par titre à l'API (31 appels d'un coup à la fin du tracé). Servi ici depuis data/trajet/titres-complets.json ;
// un titre absent est demandé à l'API (trois à la fois au plus) et gardé si la réponse est bonne. Jamais d'URL
// d'extrait : elle expire, et le lecteur du socle va chercher un extrait frais au moment de jouer.
export type TrackDetail = {id: number; title: string; duration: number; artist: {id: number; name: string}; album: {id: number; title: string; md5: string}};
export type TrackDetails = (ids: number[]) => Promise<TrackDetail[]>;
export function createTrackDetails(options: {fetchImpl?: typeof fetch; cachePath?: string; timeoutMs?: number; parallel?: number} = {}): TrackDetails {
  const fetchImpl = options.fetchImpl || fetch;
  const kept = diskCache<TrackDetail>(options.cachePath ?? (options.fetchImpl ? null : join(dataDir(), 'trajet', 'titres-complets.json')));
  const ask = async (id: number): Promise<TrackDetail | null> => {
    try {
      const res = await fetchImpl(`https://api.deezer.com/track/${id}`, {signal: AbortSignal.timeout(options.timeoutMs ?? 4000)});
      const t = await res.json() as {id?: number; title?: string; duration?: number; md5_image?: string; artist?: {id: number; name: string}; album?: {id: number; title: string; md5_image?: string}; error?: unknown};
      if (!res.ok || t.error || t.id !== id || !t.title || !t.artist) return null; // refus ou réponse incomplète : rien n'est gardé
      const detail = {id, title: t.title, duration: Number(t.duration) || 0, artist: {id: t.artist.id, name: t.artist.name}, album: {id: t.album?.id ?? 0, title: t.album?.title ?? '', md5: t.album?.md5_image ?? t.md5_image ?? ''}};
      kept.set(String(id), detail);
      return detail;
    } catch {
      return null;
    }
  };
  return async (ids) => {
    const out = new Map<number, TrackDetail>();
    const missing = ids.filter((id) => { const hit = kept.get(String(id)); if (hit) out.set(id, hit); return !hit; });
    for (let i = 0; i < missing.length; i += options.parallel ?? 3) {
      const batch = missing.slice(i, i + (options.parallel ?? 3));
      const got = await Promise.all(batch.map(ask));
      got.forEach((d) => { if (d) out.set(d.id, d); });
      if (got.every((d) => !d)) break; // l'API refuse (quota) : on n'insiste pas, la page garde titre et artiste
    }
    return ids.map((id) => out.get(id)).filter((d): d is TrackDetail => Boolean(d));
  };
}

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
      const body = await res.json() as {data?: {id: number; title: string; artist?: {id: number}}[]};
      const own = (body.data || []).find((t) => t.artist?.id === artistId);
      cache[key] = own ? {id: own.id, title: own.title} : {keep: true};
      save();
      return own ? cache[key] as {id: number; title: string} : null;
    } catch (error) {
      console.warn('API Deezer injoignable pour le top de', artistId, error instanceof Error ? error.message : error);
      return null;
    }
  };
}

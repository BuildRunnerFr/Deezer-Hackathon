// Routes serveur du lot « carte », chargées par le chargeur générique de app.ts (src/<lot>/routes.ts).
// - GET /map/data/map.json et /map/data/covers/<albumId>.jpg : lus dans data/map/ à la racine du dépôt.
// - GET /map/data/covers-atlas.jpg et covers-atlas.json : planche de vignettes de la vue de loin (build-atlas.mjs).
// - GET /map/data/perso.json : goûts de démo de la galaxie personnelle (build-perso.mjs, essai ?perso=).
// - GET /map/data/recap.mp4 : la vidéo du récap (scripts/map/recap-video.mjs), déposée à la main, jamais dans git.
//   Rien d'autre de data/map/ n'est servi (surtout pas cache/, qui garde les réponses brutes de l'API).
// - GET /map/api/preview/<trackId> : relais vers l'API publique Deezer (pas de CORS côté navigateur),
//   qui renvoie { preview, title, artist, cover }. L'URL d'extrait est signée et expire au bout d'environ
//   15 minutes : on la garde 10 minutes en mémoire.
// Les fichiers de track1/public/map/ (page, scripts) sont servis par app.ts, pas ici.
import {readFile, realpath, stat} from 'node:fs/promises';
import {join, sep} from 'node:path';
import type {IncomingMessage, ServerResponse} from 'node:http';

export type MapRequest = {path: string; url?: URL; req: IncomingMessage; res: ServerResponse; root: string};
export type PreviewReply = {status: number; data: unknown};
/** Appelle une URL de l'API Deezer et renvoie son statut HTTP et son JSON. */
export type PreviewTransport = (url: string) => Promise<PreviewReply>;
export type Preview = {preview: string; title: string; artist: string; cover: string};
export type MapRoutesOptions = {
  /** Dossier des données de la carte ; par défaut <root>/../data/map. */
  dataDir?: string;
  transport?: PreviewTransport;
  now?: () => number;
  /** Durée de vie d'un extrait en cache (ms), 10 minutes par défaut. */
  ttlMs?: number;
  maxEntries?: number;
};

class RouteError extends Error {status: number; constructor(status: number, code: string) {super(code); this.status = status;}}

const TRACK_URL = /^https:\/\/api\.deezer\.com\/track\/[1-9]\d{0,14}$/;

// Transport par défaut : seule destination permise, pas de redirection, réponse bornée.
export const fetchDeezerTrack: PreviewTransport = async (url) => {
  if (!TRACK_URL.test(url)) throw new Error('invalid_upstream');
  const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(8_000), headers: {Accept: 'application/json'}});
  if (!response.body) throw new Error('empty_upstream');
  let size = 0; const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 256 * 1024) throw new Error('upstream_too_large');
    chunks.push(chunk);
  }
  return {status: response.status, data: JSON.parse(Buffer.concat(chunks).toString())};
};

// Garde une URL seulement si elle pointe en https vers le CDN de Deezer.
function cdnUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) return '';
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.port && (u.hostname === 'dzcdn.net' || u.hostname.endsWith('.dzcdn.net')) ? u.href : '';
  } catch {return '';}
}
const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, 300) : '');

/** Relais d'extrait avec cache mémoire : trackId (chaîne de chiffres) → Preview. Les appels simultanés sont regroupés. */
export function createPreviewRelay(options: Pick<MapRoutesOptions, 'transport' | 'now' | 'ttlMs' | 'maxEntries'> = {}) {
  const transport = options.transport || fetchDeezerTrack;
  const now = options.now || Date.now;
  const ttl = options.ttlMs ?? 10 * 60_000;
  const max = options.maxEntries ?? 2000;
  const cache = new Map<string, {at: number; value: Promise<Preview>}>();
  return async function preview(trackId: string): Promise<Preview> {
    if (!/^[1-9]\d{0,14}$/.test(trackId)) throw new RouteError(400, 'invalid_track');
    const hit = cache.get(trackId);
    if (hit && now() - hit.at < ttl) return hit.value;
    cache.delete(trackId);
    const value = (async () => {
      let reply: PreviewReply;
      try {reply = await transport(`https://api.deezer.com/track/${trackId}`);} catch {throw new RouteError(502, 'upstream_failed');}
      const d = reply.data as any;
      if (reply.status !== 200 || !d || typeof d !== 'object') throw new RouteError(502, 'upstream_failed');
      if (d.error) throw new RouteError(404, 'track_not_found'); // l'API répond 200 avec { error } pour un id inconnu
      return {preview: cdnUrl(d.preview), title: text(d.title), artist: text(d.artist?.name), cover: cdnUrl(d.album?.cover_medium)};
    })();
    cache.set(trackId, {at: now(), value});
    value.catch(() => {if (cache.get(trackId)?.value === value) cache.delete(trackId);}); // un échec ne reste pas en cache
    while (cache.size > max) cache.delete(cache.keys().next().value!);
    return value;
  };
}

function sendJson(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
}

// Lit un fichier de dataDir désigné par des segments déjà validés, en refusant tout lien qui sortirait du dossier.
async function readInside(dataDir: string, parts: string[]): Promise<Buffer | null> {
  try {
    const base = await realpath(dataDir);
    const file = await realpath(join(base, ...parts));
    if (!file.startsWith(base + sep)) return null;
    if (!(await stat(file)).isFile()) return null;
    return await readFile(file);
  } catch {return null;}
}

/** Fabrique des routes de la carte, avec dossier de données et transport injectables (pour les tests). */
export function createMapRoutes(options: MapRoutesOptions = {}) {
  const preview = createPreviewRelay(options);
  return async function serveMap({path, req, res, root}: MapRequest): Promise<boolean> {
    if (!path.startsWith('/map/data/') && !path.startsWith('/map/api/')) return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') {sendJson(res, 405, {error: 'method_not_allowed'}); return true;}
    const dataDir = options.dataDir || join(root, '..', 'data', 'map');
    if (path.startsWith('/map/api/')) {
      const m = /^\/map\/api\/preview\/([^/]+)$/.exec(path);
      if (!m) {sendJson(res, 404, {error: 'not_found'}); return true;}
      try {sendJson(res, 200, await preview(m[1]));}
      catch (error) {sendJson(res, error instanceof RouteError ? error.status : 502, {error: error instanceof RouteError ? error.message : 'upstream_failed'});}
      return true;
    }
    // Liste fermée : map.json, la planche de vignettes et son index, ou une pochette nommée par un id d'album numérique.
    // Tout le reste répond 404.
    let parts: string[] | null = null, type = '';
    if (path === '/map/data/map.json') {parts = ['map.json']; type = 'application/json; charset=utf-8';}
    else if (path === '/map/data/covers-atlas.json') {parts = ['covers-atlas.json']; type = 'application/json; charset=utf-8';}
    else if (path === '/map/data/perso.json') {parts = ['perso.json']; type = 'application/json; charset=utf-8';}
    else if (path === '/map/data/covers-atlas.jpg') {parts = ['covers-atlas.jpg']; type = 'image/jpeg';}
    else if (path === '/map/data/recap.mp4') {parts = ['recap.mp4']; type = 'video/mp4';}
    else {
      const m = /^\/map\/data\/covers\/([1-9]\d{0,15})\.jpg$/.exec(path);
      if (m) {parts = ['covers', `${m[1]}.jpg`]; type = 'image/jpeg';}
    }
    const body = parts && await readInside(dataDir, parts);
    if (!body) {sendJson(res, 404, {error: 'not_found'}); return true;}
    res.statusCode = 200;
    res.setHeader('Content-Type', type);
    // Une pochette ne change pas pour un id d'album donné ; map.json et la planche, eux, peuvent être régénérés
    // (la planche, lourde, est gardée 5 minutes).
    res.setHeader('Cache-Control', parts![0] === 'covers' ? 'public, max-age=86400' : ['covers-atlas.jpg', 'recap.mp4'].includes(parts![0]) ? 'public, max-age=300' : 'no-store');
    res.setHeader('Content-Length', body.length);
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  };
}

/** Point d'entrée lu par le chargeur de app.ts. */
export const serve = createMapRoutes();

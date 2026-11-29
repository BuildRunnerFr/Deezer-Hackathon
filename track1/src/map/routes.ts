// Routes serveur du lot « carte », chargées par le chargeur générique de app.ts (src/<lot>/routes.ts).
// - GET /map/data/map.json et /map/data/covers/<albumId>.jpg : lus dans data/map/ à la racine du dépôt.
// - GET /map/data/covers-atlas.jpg et covers-atlas.json : planche de vignettes de la vue de loin (build-atlas.mjs).
// - GET /map/data/perso.json : goûts de démo de la galaxie personnelle (build-perso.mjs, essai ?perso=).
// - GET /map/data/recap.mp4 : la vidéo du récap (scripts/map/recap-video.mjs), déposée à la main, jamais dans git.
//   Rien d'autre de data/map/ n'est servi (surtout pas cache/, qui garde les réponses brutes de l'API).
// - GET /map/data/previews/<trackId>.mp3 : l'extrait de 30 s déjà téléchargé (scripts/map/fetch-previews.mjs),
//   avec les requêtes partielles (Range) que Safari exige pour l'audio.
// - GET /map/api/preview/<trackId> : renvoie { preview, title, artist, cover }. Si l'extrait est sur le disque,
//   preview pointe vers lui et l'API n'est pas appelée. Sinon, relais vers l'API publique Deezer (pas de CORS côté
//   navigateur). Au pitch, quinze équipes partagent la même adresse et le quota de l'API (50 appels par 5 s) :
//   la dernière bonne réponse est gardée sur le disque (data/map/cache/apercus.json) et resservie si l'API refuse
//   (quota, code 4, souvent en HTTP 200) ou tarde plus de 1,5 s. L'URL d'extrait est signée et expire (hdnea=exp=…,
//   environ 15 minutes) : une URL périmée n'est jamais resservie, la réponse garde alors titre et artiste, sans
//   extrait. Une erreur n'est jamais gardée.
// Les fichiers de track1/public/map/ (page, scripts) sont servis par app.ts, pas ici.
import {mkdir, readFile, realpath, rename, stat, writeFile} from 'node:fs/promises';
import {dirname, join, sep} from 'node:path';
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
  /** Dossier des extraits téléchargés (<trackId>.mp3) ; par défaut <dataDir>/previews. */
  previewDir?: string;
  /** Fichier des dernières bonnes réponses de l'API ; par défaut <dataDir>/cache/apercus.json. null : pas de disque. */
  storeFile?: string | null;
  /** Titre et artiste d'un titre connu de la carte (map.json), pour un extrait servi depuis le disque. */
  names?: (trackId: string) => Promise<{title: string; artist: string} | null>;
  /** Au-delà, une réponse gardée sert à la place de l'API (1,5 s par défaut). */
  patienceMs?: number;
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

/** Date d'expiration (ms) d'une URL d'extrait signée (hdnea=exp=<secondes>), ou null si elle n'en porte pas. */
export function previewExpiry(url: string): number | null {
  const m = /[?&~]hdnea=exp=(\d{9,11})/.exec(url) || /exp=(\d{9,11})/.exec(url);
  return m ? Number(m[1]) * 1000 : null;
}

type Kept = Preview & {at: number};

/** Les dernières bonnes réponses, en mémoire et dans un fichier JSON écrit d'un coup (tmp puis rename). */
function createStore(file: string | null, max: number) {
  let loaded: Promise<Map<string, Kept>> | null = null, timer: ReturnType<typeof setTimeout> | null = null;
  const load = () => (loaded ||= (async () => {
    const m = new Map<string, Kept>();
    if (!file) return m;
    try {
      const raw = JSON.parse(await readFile(file, 'utf8'));
      for (const [k, v] of Object.entries(raw || {})) {
        const e = v as Kept;
        if (/^[1-9]\d{0,14}$/.test(k) && e && typeof e.at === 'number') m.set(k, {at: e.at, preview: cdnUrl(e.preview), title: text(e.title), artist: text(e.artist), cover: cdnUrl(e.cover)});
      }
    } catch { /* pas encore de fichier, ou fichier abîmé : on repart de zéro */ }
    return m;
  })());
  const flush = async () => {
    timer = null;
    if (!file) return;
    try {
      const m = await load();
      await mkdir(dirname(file), {recursive: true});
      await writeFile(`${file}.tmp`, JSON.stringify(Object.fromEntries(m)));
      await rename(`${file}.tmp`, file);
    } catch (error) { console.warn('carte : les extraits gardés ne s’écrivent pas sur le disque', error); }
  };
  return {
    get: async (id: string) => (await load()).get(id) || null,
    async set(id: string, value: Kept) {
      const m = await load();
      m.delete(id); m.set(id, value);
      while (m.size > max) m.delete(m.keys().next().value!);
      if (file && !timer) timer = setTimeout(flush, 500);
    },
  };
}

/**
 * Relais d'extrait : trackId (chaîne de chiffres) → Preview. Extrait sur le disque d'abord ; sinon l'API, avec un cache
 * mémoire de 10 minutes, la dernière bonne réponse gardée sur le disque en secours, et les appels simultanés regroupés.
 */
export function createPreviewRelay(options: Pick<MapRoutesOptions, 'transport' | 'now' | 'ttlMs' | 'maxEntries' | 'previewDir' | 'storeFile' | 'names' | 'patienceMs'> = {}) {
  const transport = options.transport || fetchDeezerTrack;
  const now = options.now || Date.now;
  const ttl = options.ttlMs ?? 10 * 60_000;
  const max = options.maxEntries ?? 2000;
  const patience = options.patienceMs ?? 1500;
  const store = createStore(options.storeFile ?? null, 5000);
  const cache = new Map<string, {at: number; value: Promise<Preview>}>();
  // une URL d'extrait encore bonne pendant au moins une minute ; sinon la réponse part sans extrait
  const usable = (k: Kept): Preview => {
    const exp = k.preview ? previewExpiry(k.preview) : null;
    const alive = k.preview && (exp === null ? now() - k.at < ttl : exp - now() > 60_000);
    return {preview: alive ? k.preview : '', title: k.title, artist: k.artist, cover: k.cover};
  };
  async function onDisk(trackId: string): Promise<Preview | null> {
    if (!options.previewDir) return null;
    try {
      const st = await stat(join(options.previewDir, `${trackId}.mp3`));
      if (!st.isFile() || st.size < 1024) return null;
    } catch { return null; }
    const n = await options.names?.(trackId).catch(() => null);
    return {preview: `/map/data/previews/${trackId}.mp3`, title: n?.title || '', artist: n?.artist || '', cover: ''};
  }
  async function fromApi(trackId: string): Promise<Preview> {
    let reply: PreviewReply;
    try {reply = await transport(`https://api.deezer.com/track/${trackId}`);} catch {throw new RouteError(502, 'upstream_failed');}
    const d = reply.data as any;
    if (reply.status !== 200 || !d || typeof d !== 'object') throw new RouteError(502, 'upstream_failed');
    // l'API répond 200 avec { error } : 800 pour un id inconnu, 4 quand le quota est dépassé (et d'autres pannes)
    if (d.error) throw d.error.code === 800 ? new RouteError(404, 'track_not_found') : new RouteError(502, 'upstream_failed');
    const value = {preview: cdnUrl(d.preview), title: text(d.title), artist: text(d.artist?.name), cover: cdnUrl(d.album?.cover_medium)};
    await store.set(trackId, {...value, at: now()});
    return value;
  }
  async function resolve(trackId: string): Promise<Preview> {
    const local = await onDisk(trackId);
    if (local) return local;
    const kept = await store.get(trackId);
    const fresh = fromApi(trackId);
    if (!kept) return fresh;
    fresh.catch(() => {}); // la réponse en retard met quand même le fichier à jour
    let late: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<Preview>((ok) => { late = setTimeout(() => ok(usable(kept)), patience); });
    try { return await Promise.race([fresh, slow]); }
    catch (error) { if (error instanceof RouteError && error.status === 404) throw error; return usable(kept); }
    finally { clearTimeout(late); }
  }
  return async function preview(trackId: string): Promise<Preview> {
    if (!/^[1-9]\d{0,14}$/.test(trackId)) throw new RouteError(400, 'invalid_track');
    const hit = cache.get(trackId);
    if (hit && now() - hit.at < ttl) return hit.value;
    cache.delete(trackId);
    const value = resolve(trackId);
    cache.set(trackId, {at: now(), value});
    // un échec ne reste pas en cache, ni une réponse de secours (sans extrait, ou servie à la place de l'API)
    value.then((v) => { if (!v.preview && cache.get(trackId)?.value === value) cache.delete(trackId); }, () => {if (cache.get(trackId)?.value === value) cache.delete(trackId);});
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
  let preview: ReturnType<typeof createPreviewRelay> | null = null, names: Promise<Map<string, {title: string; artist: string}>> | null = null;
  // titre et artiste des titres de la carte, lus une fois dans map.json
  const namesOf = (dataDir: string) => (names ||= readInside(dataDir, ['map.json']).then((body) => {
    const m = new Map<string, {title: string; artist: string}>();
    try { for (const n of JSON.parse(String(body)).nodes || []) if (n?.tid) m.set(String(n.tid), {title: text(n.t), artist: text(n.n)}); } catch { /* carte absente */ }
    return m;
  }));
  return async function serveMap({path, req, res, root}: MapRequest): Promise<boolean> {
    if (!path.startsWith('/map/data/') && !path.startsWith('/map/api/')) return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') {sendJson(res, 405, {error: 'method_not_allowed'}); return true;}
    const dataDir = options.dataDir || join(root, '..', 'data', 'map');
    preview ||= createPreviewRelay({
      previewDir: join(dataDir, 'previews'), storeFile: join(dataDir, 'cache', 'apercus.json'),
      names: async (tid) => (await namesOf(dataDir)).get(tid) || null, ...options,
    });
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
      const a = /^\/map\/data\/previews\/([1-9]\d{0,14})\.mp3$/.exec(path);
      if (m) {parts = ['covers', `${m[1]}.jpg`]; type = 'image/jpeg';}
      else if (a) {parts = ['previews', `${a[1]}.mp3`]; type = 'audio/mpeg';}
    }
    const body = parts && await readInside(dataDir, parts);
    if (!body) {sendJson(res, 404, {error: 'not_found'}); return true;}
    res.statusCode = 200;
    res.setHeader('Content-Type', type);
    // Une pochette ne change pas pour un id d'album donné ; map.json et la planche, eux, peuvent être régénérés
    // (la planche, lourde, est gardée 5 minutes).
    res.setHeader('Cache-Control', ['covers', 'previews'].includes(parts![0]) ? 'public, max-age=86400' : ['covers-atlas.jpg', 'recap.mp4'].includes(parts![0]) ? 'public, max-age=300' : 'no-store');
    // requête partielle (Range : bytes=a-b, a-, -n) : Safari ne lit un son ou une vidéo qu'avec des réponses 206
    res.setHeader('Accept-Ranges', 'bytes');
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    if (range && (range[1] || range[2])) {
      const size = body.length;
      let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (!range[1]) end = size - 1;
      if (start > end || start >= size) { res.statusCode = 416; res.setHeader('Content-Range', `bytes */${size}`); res.end(); return true; }
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
      res.setHeader('Content-Length', end - start + 1);
      res.end(req.method === 'HEAD' ? undefined : body.subarray(start, end + 1));
      return true;
    }
    res.setHeader('Content-Length', body.length);
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  };
}

/** Point d'entrée lu par le chargeur de app.ts. */
export const serve = createMapRoutes();

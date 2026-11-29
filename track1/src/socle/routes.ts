// Routes serveur du socle (la réplique de la web app Deezer), chargées par le chargeur générique de app.ts.
// - GET /socle/api/<chemin>?<requête> : relais en lecture vers l'API publique https://api.deezer.com (pas de CORS
//   côté navigateur). Seuls des chemins de catalogue sont permis (search, artist, album, track, playlist, chart, genre, radio).
// - GET /socle/img?u=<url> : relais d'image depuis le CDN de Deezer (*.dzcdn.net), car la CSP du kit n'accepte que
//   les images servies par localhost.
//   Cache sur le disque (data/socle/cache/, hors git) : au pitch, quinze équipes partagent une adresse et le quota de
//   l'API (50 appels par 5 s). Une réponse valide gardée est resservie si l'API refuse, renvoie l'erreur de quota (même
//   en HTTP 200) ou tarde plus de 1,5 s. Une erreur n'est jamais gardée. Une réponse dont les liens d'extrait signés
//   ont expiré n'est jamais resservie comme fraîche ; resservie faute de mieux, ses extraits périmés sont vidés.
//   Remplir le cache avant le pitch : node track1/scripts/socle/chauffe.mjs (voir le README du socle).
// - GET /socle/data/<nom>.json : les JSON préparés de la réplique, lus dans data/socle/ à la racine du dépôt (ignoré
//   par git, fabriqué par track1/scripts/socle/construire-donnees.py). Les fichiers de track1/public/socle/ (la page)
//   sont servis par app.ts.
// - GET /socle/demo.json : {"demo": true|false}, le serveur autorise-t-il la version de démo (DEMO_PITCH=1, voir
//   demo.ts). Lu au démarrage par un onglet mis en démo (?pitch), qui l'expose aux lots par dz.demo.
import type {IncomingMessage, ServerResponse} from 'node:http';
import {createHash} from 'node:crypto';
import {access, mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDemo} from './demo.ts';

export type SocleRequest = {path: string; url?: URL; req: IncomingMessage; res: ServerResponse; root: string};
export type Upstream = {status: number; type: string; body: Buffer};
/** Va chercher une URL déjà validée et renvoie statut, type et corps (borné). */
export type Transport = (url: string, maxBytes: number) => Promise<Upstream>;

const API_PATH = /^(search(\/(track|artist|album|playlist))?|chart(\/0(\/(tracks|artists|albums|playlists))?)?|genre(\/\d{1,10}(\/artists)?)?|radio(\/\d{1,12}(\/tracks)?)?|(artist|album|track|playlist)\/[1-9]\d{0,15}(\/(top|related|albums|tracks|playlists|radio))?)$/;
const API_PARAMS = new Set(['q', 'limit', 'index', 'order', 'strict']);

/** Transport par défaut : pas de redirection, délai court, réponse bornée. */
export const fetchUpstream: Transport = async (url, maxBytes) => {
  const response = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(8_000)});
  if (!response.body) throw new Error('empty_upstream');
  let size = 0; const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('upstream_too_large');
    chunks.push(chunk);
  }
  return {status: response.status, type: response.headers.get('content-type') || '', body: Buffer.concat(chunks)};
};

/** URL d'API Deezer pour un chemin et une requête du navigateur, ou '' si refusé. */
export function apiUrl(rest: string, search: URLSearchParams): string {
  if (!API_PATH.test(rest)) return '';
  const out = new URLSearchParams();
  for (const [k, v] of search) {
    if (!API_PARAMS.has(k) || v.length > 200) return '';
    out.set(k, v);
  }
  const q = out.toString();
  return `https://api.deezer.com/${rest}${q ? '?' + q : ''}`;
}

/** Garde une URL d'image seulement si elle pointe en https vers le CDN de Deezer. */
export function imageUrl(value: string | null): string {
  if (!value || value.length > 2048) return '';
  try {
    const u = new URL(value);
    const host = u.hostname === 'dzcdn.net' || u.hostname.endsWith('.dzcdn.net');
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && host ? u.href : '';
  } catch {return '';}
}

/**
 * Pochettes remplacées dans la réplique, par empreinte md5 de l'image (clé : celle de Deezer, valeur : celle qu'on sert).
 * Choix de démo de Nicolas (28 nov.) : « Menina de Vermelho » de MC Menor JP s'affiche avec la pochette jaune du remix
 * de Don Vela (album 666339251). Le titre, l'artiste et le son restent ceux de l'original. Vider la table pour revenir
 * aux pochettes de Deezer.
 */
export const COVER_SWAPS: Record<string, string> = {fa4bd5cc4b37e4781e08083f3c3d4fde: 'e5c2a22fa41a8c7bf4a7aa96d50d2e50'};
export function swapCover(url: string): string {
  return url.replace(/\/images\/cover\/([0-9a-f]{32})\//, (m, md5: string) => (COVER_SWAPS[md5] ? `/images/cover/${COVER_SWAPS[md5]}/` : m));
}

/** Code de l'erreur que Deezer glisse dans une réponse 200 ({error: {code, message}}), ou null si c'en n'est pas une. */
export function deezerError(up: {status: number; type?: string; body: Buffer}): number | null {
  if (up.status !== 200 || up.body.length > 600 || !/json/i.test(up.type || '')) return null;
  try {
    const e = JSON.parse(up.body.toString('utf8'))?.error;
    return e && typeof e === 'object' ? Number(e.code) || 0 : null;
  } catch {return null;}
}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const DATA_FILES = new Set(['home', 'artists', 'playlists', 'library', 'search']);

/** Dossier du cache disque du relais : data/socle/cache/ à la racine du dépôt (ignoré par git avec tout data/). */
export const CACHE_DIR = fileURLToPath(new URL('../../../data/socle/cache/', import.meta.url));

/** Échéance (ms) du premier lien d'extrait signé du corps (…?hdnea=exp=<secondes>~…), ou Infinity s'il n'y en a pas. */
export function previewExpiry(body: Buffer | string): number {
  let min = Infinity;
  for (const m of String(body).matchAll(/"preview":"[^"]*?exp=(\d{9,11})/g)) min = Math.min(min, Number(m[1]) * 1000);
  return min;
}
/** Vide les liens d'extrait dont la signature a expiré (« preview »: ""), pour qu'aucun ne passe pour bon. */
export function dropExpiredPreviews(body: Buffer, at: number): Buffer {
  const text = body.toString('utf8');
  const out = text.replace(/"preview":"([^"]*?exp=(\d{9,11})[^"]*)"/g, (m, _u, exp) => (Number(exp) * 1000 <= at ? '"preview":""' : m));
  return out === text ? body : Buffer.from(out);
}

type Kept = {at: number; value: Upstream};
const good = (v: Upstream) => v.status === 200 && deezerError(v) === null;

export function createSocleRoutes(options: {transport?: Transport; now?: () => number; ttlMs?: number; maxEntries?: number; dataDir?: string; retryMs?: number; cacheDir?: string | null; mapPreviewDir?: string | null; keepPreviews?: boolean; patienceMs?: number; env?: Record<string, string | undefined>; log?: (message: string, error?: unknown) => void} = {}) {
  const transport = options.transport || fetchUpstream;
  const now = options.now || Date.now;
  const ttl = options.ttlMs ?? 5 * 60_000;
  const retryMs = options.retryMs ?? 1500;
  const patience = options.patienceMs ?? 1500;
  const max = options.maxEntries ?? 1500;
  const dir = options.cacheDir || null;
  const cache = new Map<string, Kept>();
  const fileOf = (url: string) => join(dir!, `${createHash('sha1').update(url).digest('hex')}.json`);

  const remember = (url: string, kept: Kept) => {
    cache.delete(url);
    if (cache.size >= max) cache.delete(cache.keys().next().value!);
    cache.set(url, kept);
  };
  async function load(url: string): Promise<Kept | null> {
    const hit = cache.get(url);
    if (hit || !dir) return hit || null;
    try {
      const read = JSON.parse(await readFile(fileOf(url), 'utf8'));
      if (read?.url !== url || typeof read.body !== 'string') return null;
      const kept = {at: Number(read.at) || 0, value: {status: 200, type: String(read.type || ''), body: Buffer.from(read.body, 'base64')}};
      if (!good(kept.value)) return null;
      remember(url, kept);
      return kept;
    } catch {return null;}
  }
  /** Garde une réponse valide (jamais une erreur), en mémoire et sur le disque (fichier temporaire puis renommage). */
  async function store(url: string, value: Upstream): Promise<void> {
    if (!good(value)) return;
    const kept = {at: now(), value};
    remember(url, kept);
    if (!dir) return;
    try {
      await mkdir(dir, {recursive: true});
      const file = fileOf(url);
      await writeFile(`${file}.tmp`, JSON.stringify({url, at: kept.at, type: value.type, body: value.body.toString('base64')}));
      await rename(`${file}.tmp`, file);
    } catch (error) {options.log?.('cache du socle non écrit', error);}
  }

  const get = async (url: string, maxBytes: number, kind: 'api' | 'img' = 'api'): Promise<Upstream> => {
    const kept = await load(url);
    // Une image du CDN ne change pas (son adresse porte l'empreinte md5) : gardée, elle ne redemande jamais le réseau.
    // Une réponse d'API sert telle quelle 5 minutes, tant que ses liens d'extrait ont encore plus d'une minute.
    if (kept && (kind === 'img' || (now() - kept.at < ttl && previewExpiry(kept.value.body) - now() > 60_000))) return kept.value;
    if (!kept) {
      let value = await transport(url, maxBytes);
      // Deezer répond « Quota limit exceeded » en 200 avec un corps {error} : on réessaie une fois après une pause.
      if (deezerError(value) === 4) { await wait(retryMs); value = await transport(url, maxBytes); }
      await store(url, value);
      keepPreview(url, value);
      return value;
    }
    // Une réponse gardée existe : le réseau a 1,5 s pour faire mieux, sinon elle sert (une réponse tardive est gardée).
    const network = transport(url, maxBytes).then(async (v) => (good(v) ? (await store(url, v), keepPreview(url, v), v) : null), () => null);
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<null>((done) => {timer = setTimeout(() => done(null), patience);});
    const fresh = await Promise.race([network, late]);
    clearTimeout(timer);
    if (fresh) return fresh;
    let body = dropExpiredPreviews(kept.value.body, now() + 60_000);
    // Extrait périmé d'un titre dont le MP3 a été gardé par la mise en chauffe : le MP3 local prend sa place.
    const id = /\/track\/(\d+)$/.exec(url)?.[1];
    // Le MP3 du lot carte (data/map/previews/, servi par /map/data/previews/ avec les requêtes partielles) passe d'abord.
    const local = id && body !== kept.value.body ? await localPreview(id) : '';
    if (local) body = Buffer.from(body.toString('utf8').replace('"preview":""', `"preview":"${local.replaceAll('/', '\\/')}"`));
    return {...kept.value, body};
  };

  /** Fiche d'un titre reçue en ligne : son MP3 est gardé en tâche de fond s'il ne l'est pas déjà (première lecture). */
  function keepPreview(url: string, value: Upstream) {
    const id = /\/track\/(\d+)$/.exec(url)?.[1];
    if (id && dir && good(value) && options.keepPreviews !== false) void localPreview(id).then((had) => (had ? null : preview(id))).catch(() => null);
  }

  // ---------- Extraits gardés : GET /socle/preview/<id>.mp3 ----------
  // Les liens d'extrait signés expirent en 15 min : le MP3 lui-même est gardé dans data/map/previews/ (le magasin du lot
  // carte), à la première fiche du titre reçue en ligne et par la mise en chauffe.
  // Absent du disque, il est demandé une fois (fiche du titre par le relais, puis le MP3 sur le CDN) et gardé.
  // Un seul magasin de MP3 pour l'appli : data/map/previews/ du lot carte (servi par /map/data/previews/, Range géré).
  const mapPreviews = options.mapPreviewDir || null;
  const previewDir = () => mapPreviews || join(dir!, 'previews');
  const previewFile = (id: string) => join(previewDir(), `${id}.mp3`);
  const pending = new Map<string, Promise<Buffer | null>>();
  /** Adresse locale du MP3 gardé pour ce titre, ou ''. */
  async function localPreview(id: string): Promise<string> {
    if (!dir) return '';
    try {await access(previewFile(id)); return mapPreviews ? `/map/data/previews/${id}.mp3` : `/socle/preview/${id}.mp3`;} catch {return '';}
  }
  function preview(id: string): Promise<Buffer | null> {
    if (!pending.has(id)) pending.set(id, fetchPreview(id).finally(() => pending.delete(id)));
    return pending.get(id)!;
  }
  async function fetchPreview(id: string): Promise<Buffer | null> {
    if (!dir) return null;
    try {return await readFile(previewFile(id));} catch { /* pas encore gardé */ }
    const track = await get(`https://api.deezer.com/track/${id}`, 512 * 1024);
    let link = '';
    try {link = good(track) ? String(JSON.parse(track.body.toString('utf8')).preview || '') : '';} catch { /* corps illisible */ }
    if (!imageUrl(link) || previewExpiry(`"preview":"${link}"`) <= now()) return null;
    const mp3 = await transport(link, 2 * 1024 * 1024);
    if (mp3.status !== 200 || !/^audio\//.test(mp3.type) || mp3.body.length < 1000) return null;
    try {
      await mkdir(previewDir(), {recursive: true});
      await writeFile(`${previewFile(id)}.tmp`, mp3.body);
      await rename(`${previewFile(id)}.tmp`, previewFile(id));
    } catch (error) {options.log?.('extrait du socle non écrit', error);}
    return mp3.body;
  }

  return async function serve({path, url, req, res, root}: SocleRequest): Promise<boolean> {
    if (path === '/socle/demo.json') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {res.statusCode = 405; res.end(); return true;}
      res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
      res.end(req.method === 'HEAD' ? '' : JSON.stringify({demo: isDemo(options.env ?? process.env)})); return true;
    }
    const data = /^\/socle\/data\/([a-z]+)\.json$/.exec(path);
    if (data) {
      if (!DATA_FILES.has(data[1])) return false;
      try {
        const body = await readFile(join(options.dataDir || join(root, '..', 'data', 'socle'), `${data[1]}.json`));
        res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(body);
      } catch {
        res.statusCode = 404; res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({error: 'missing_data', hint: 'python3 -I track1/scripts/socle/construire-donnees.py'}));
      }
      return true;
    }
    const mp3 = /^\/socle\/preview\/([1-9]\d{0,15})\.mp3$/.exec(path);
    if (mp3) {
      if (req.method !== 'GET' && req.method !== 'HEAD') {res.statusCode = 405; res.end(); return true;}
      const body = await preview(mp3[1]).catch(() => null);
      if (!body) {res.statusCode = 404; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({error: 'no_preview'})); return true;}
      res.setHeader('Content-Type', 'audio/mpeg'); res.setHeader('Cache-Control', 'public, max-age=86400');
      res.end(req.method === 'HEAD' ? '' : body); return true;
    }
    if (!path.startsWith('/socle/api/') && path !== '/socle/img') return false;
    const fail = (status: number, error: string) => {res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({error})); return true;};
    if (req.method !== 'GET') return fail(405, 'method_not_allowed');
    const search = url?.searchParams || new URLSearchParams();
    try {
      if (path === '/socle/img') {
        const asked = imageUrl(search.get('u'));
        if (!asked) return fail(400, 'invalid_image');
        const target = swapCover(asked);
        const up = await get(target, 2 * 1024 * 1024, 'img');
        if (up.status !== 200 || !/^image\/(jpeg|png|webp|gif)$/.test(up.type.split(';')[0])) return fail(502, 'upstream_error');
        res.setHeader('Content-Type', up.type.split(';')[0]); res.setHeader('Cache-Control', 'public, max-age=86400');
        res.end(up.body); return true;
      }
      const target = apiUrl(path.slice('/socle/api/'.length), search);
      if (!target) return fail(400, 'invalid_path');
      const up = await get(target, 512 * 1024);
      // L'erreur de quota que Deezer rend en 200 part en 502 : le navigateur voit un échec, pas une réponse.
      const ok = up.status === 200 && deezerError(up) !== 4;
      res.statusCode = ok ? 200 : 502;
      res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
      res.end(ok ? up.body : JSON.stringify({error: deezerError(up) === 4 ? 'quota' : 'upstream_error'})); return true;
    } catch {
      return fail(502, 'upstream_error');
    }
  };
}

export const serve = createSocleRoutes({cacheDir: CACHE_DIR, mapPreviewDir: fileURLToPath(new URL('../../../data/map/previews/', import.meta.url)), log: (m, e) => console.warn(`[socle] ${m}`, e)});

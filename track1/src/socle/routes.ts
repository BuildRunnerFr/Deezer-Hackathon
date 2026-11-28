// Routes serveur du socle (la réplique de la web app Deezer), chargées par le chargeur générique de app.ts.
// - GET /socle/api/<chemin>?<requête> : relais en lecture vers l'API publique https://api.deezer.com (pas de CORS
//   côté navigateur). Seuls des chemins de catalogue sont permis (search, artist, album, track, playlist, chart, genre, radio).
// - GET /socle/img?u=<url> : relais d'image depuis le CDN de Deezer (*.dzcdn.net), car la CSP du kit n'accepte que
//   les images servies par localhost.
// - GET /socle/data/<nom>.json : les JSON préparés de la réplique, lus dans data/socle/ à la racine du dépôt (ignoré
//   par git, fabriqué par track1/scripts/socle/construire-donnees.py). Les fichiers de track1/public/socle/ (la page)
//   sont servis par app.ts.
import type {IncomingMessage, ServerResponse} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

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

export function createSocleRoutes(options: {transport?: Transport; now?: () => number; ttlMs?: number; maxEntries?: number; dataDir?: string; retryMs?: number} = {}) {
  const transport = options.transport || fetchUpstream;
  const now = options.now || Date.now;
  const ttl = options.ttlMs ?? 5 * 60_000;
  const retryMs = options.retryMs ?? 1500;
  const max = options.maxEntries ?? 1500;
  const cache = new Map<string, {at: number; value: Upstream}>();
  const get = async (url: string, maxBytes: number) => {
    const hit = cache.get(url);
    if (hit && now() - hit.at < ttl) return hit.value;
    let value = await transport(url, maxBytes);
    // Deezer répond « Quota limit exceeded » en 200 avec un corps {error} : on réessaie une fois après une pause,
    // et une erreur n'est jamais gardée en cache (elle resterait servie 5 minutes).
    if (deezerError(value) === 4) { await wait(retryMs); value = await transport(url, maxBytes); }
    if (value.status === 200 && deezerError(value) === null) {
      if (cache.size >= max) cache.delete(cache.keys().next().value!);
      cache.set(url, {at: now(), value});
    }
    return value;
  };

  return async function serve({path, url, req, res, root}: SocleRequest): Promise<boolean> {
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
    if (!path.startsWith('/socle/api/') && path !== '/socle/img') return false;
    const fail = (status: number, error: string) => {res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({error})); return true;};
    if (req.method !== 'GET') return fail(405, 'method_not_allowed');
    const search = url?.searchParams || new URLSearchParams();
    try {
      if (path === '/socle/img') {
        const asked = imageUrl(search.get('u'));
        if (!asked) return fail(400, 'invalid_image');
        const target = swapCover(asked);
        const up = await get(target, 2 * 1024 * 1024);
        if (up.status !== 200 || !/^image\/(jpeg|png|webp|gif)$/.test(up.type.split(';')[0])) return fail(502, 'upstream_error');
        res.setHeader('Content-Type', up.type.split(';')[0]); res.setHeader('Cache-Control', 'public, max-age=86400');
        res.end(up.body); return true;
      }
      const target = apiUrl(path.slice('/socle/api/'.length), search);
      if (!target) return fail(400, 'invalid_path');
      const up = await get(target, 512 * 1024);
      res.statusCode = up.status === 200 ? 200 : 502;
      res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
      res.end(up.status === 200 ? up.body : JSON.stringify({error: 'upstream_error'})); return true;
    } catch {
      return fail(502, 'upstream_error');
    }
  };
}

export const serve = createSocleRoutes();

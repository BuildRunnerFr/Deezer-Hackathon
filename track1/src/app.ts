import {fetchMedia, validMedia} from './media.ts';
import {randomBytes, createHash, timingSafeEqual} from 'node:crypto';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {readFileSync, existsSync, readdirSync, statSync, realpathSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {join, extname, sep} from 'node:path';

const ORIGIN = 'http://localhost:3000';
const TOKEN_URL = 'https://oauth.deezer.com/token';
const PIPE_URL = 'https://pipe.deezer.com/api';
const COOKIE = 'unaite_sample';
const TTL = 12 * 60 * 60 * 1000;
type Json = Record<string, any>;
type Reply = {status: number; data: Json};
type Transport = (url: string, body: Json, token?: string) => Promise<Reply>;
type Session = {
  csrf: string; deadline: number; valid: boolean; generation: number;
  pending?: {state: string; verifier: string; expires: number; next?: string};
  tokens?: {access: string; refresh?: string; expires: number};
  refreshing?: Promise<void>;
};
type Options = {clientId: string; appId?: string; root?: string; now?: () => number; transport?: Transport; mediaTransport?: typeof fetchMedia; hosts?: string[]};

// Routes d'un lot : track1/src/<lot>/routes.ts exporte `async function serve({path, url, req, res, root})`,
// qui renvoie true quand elle a répondu (false pour laisser la main). path = chemin de l'URL, url = l'URL complète (URL),
// root = dossier track1/. Chargé une fois au démarrage, sans toucher à ce fichier ; les serve sont attendus l'un après l'autre.
export type LotRequest = {path: string; url: URL; req: IncomingMessage; res: ServerResponse; root: string};
export type LotServe = (request: LotRequest) => boolean | Promise<boolean>;
export async function loadLotRoutes(root: string): Promise<{name: string; serve: LotServe}[]> {
  const src = join(root, 'src');
  const names = existsSync(src) ? readdirSync(src, {withFileTypes: true}).filter(d => d.isDirectory() && existsSync(join(src, d.name, 'routes.ts'))).map(d => d.name).sort() : [];
  const loaded: {name: string; serve: LotServe}[] = [];
  for (const name of names) {
    try {
      const mod = await import(pathToFileURL(join(src, name, 'routes.ts')).href);
      if (typeof mod.serve === 'function') loaded.push({name, serve: mod.serve});
      else console.error(`src/${name}/routes.ts n'exporte pas serve({path, url, req, res, root}) : ignoré.`);
    } catch (error) {console.error(`src/${name}/routes.ts ne se charge pas, ses routes sont ignorées :`, error);} // un lot cassé ne fait pas tomber le serveur
  }
  return loaded;
}

// Fichiers statiques servis sans liste blanche : seulement ces extensions, jamais de fichier caché ni de « .. ».
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.otf': 'font/otf', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.map': 'application/json; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
};
// Sert `rel` (chemin encodé, relatif à `dir`) ; renvoie false si le fichier n'existe pas ou n'est pas servable.
export function serveStatic(dir: string, rel: string, res: ServerResponse): boolean {
  let parts: string[];
  try {parts = decodeURIComponent(rel).split('/').filter(Boolean);} catch {return false;}
  if (parts.some(p => p.startsWith('.') || p.includes('\\') || p.includes('\0'))) return false;
  try {
    const base = realpathSync(dir);
    let file = realpathSync(join(base, ...parts));
    if (file !== base && !file.startsWith(base + sep)) return false; // lien qui sort du dossier
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
    const type = TYPES[extname(file).toLowerCase()];
    if (!type || !statSync(file).isFile()) return false;
    res.setHeader('Content-Type', type); res.end(readFileSync(file)); return true;
  } catch {return false;}
}
const random = () => randomBytes(32).toString('base64url');
const equal = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
class HttpError extends Error {status: number; constructor(status: number, code: string) {super(code); this.status = status;}}

// Fixed destinations only. Redirects cannot forward bearer tokens to another host.
export const requestUpstream: Transport = async (url, body, token) => {
  if (![TOKEN_URL, PIPE_URL].includes(url)) throw new Error('invalid_upstream');
  const response = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: {'Content-Type': 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {})},
    body: JSON.stringify(body),
  });
  let size = 0; const chunks: Uint8Array[] = [];
  if (!response.body) throw new Error('empty_upstream');
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024) throw new Error('upstream_too_large');
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString());
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid_upstream');
  return {status: response.status, data};
};

const MEDIA_MAX = 32 * 1024 * 1024;
/**
 * Relais audio en flux : mêmes contrôles que fetchMedia (hôte officiel, pas de redirection, type audio, 32 Mio au plus),
 * mais chaque morceau reçu du CDN part aussitôt vers le navigateur. Aucun cookie ni jeton n'est transmis au CDN.
 */
async function streamMedia(url: string, range: string, res: ServerResponse, valid: () => boolean): Promise<void> {
  if (!validMedia(url, range)) throw new HttpError(400, 'invalid_media');
  const upstream = await fetch(url, {redirect: 'error', signal: AbortSignal.timeout(30_000), headers: range ? {Range: range} : {}});
  const type = upstream.headers.get('content-type')?.split(';')[0] || '';
  if (![200, 206].includes(upstream.status) || !upstream.body || !['audio/mpeg', 'audio/mp3', 'application/octet-stream'].includes(type)) throw new Error(`media_failed (CDN ${upstream.status}, ${type || 'sans type'})`);
  const length = Number(upstream.headers.get('content-length'));
  if (length > MEDIA_MAX) throw new Error('media_too_large');
  if (!valid()) throw new HttpError(401, 'login_required');
  res.statusCode = upstream.status;
  res.setHeader('content-type', type);
  const contentRange = upstream.headers.get('content-range');
  if (contentRange && /^bytes \d+-\d+\/\d+$/.test(contentRange)) res.setHeader('content-range', contentRange);
  if (Number.isInteger(length) && length > 0) res.setHeader('content-length', String(length));
  let size = 0, gone = false;
  // Le lecteur abandonne souvent une demande en cours (saut dans le titre, titre suivant) : on arrête alors de lire le CDN.
  const stop = () => { gone = true; };
  res.once('close', stop);
  try {
    for await (const chunk of upstream.body) {
      size += chunk.length;
      if (gone || size > MEDIA_MAX || !valid()) break; // navigateur parti, trop gros, ou session fermée : on coupe
      if (!res.write(chunk)) await new Promise<void>(resolve => { const done = () => { res.off('drain', done); res.off('close', done); resolve(); }; res.once('drain', done); res.once('close', done); });
    }
  } catch (error) {
    // Les en-têtes sont déjà partis : on ne peut plus répondre par une erreur, on ferme simplement la réponse.
    console.error('relais audio interrompu :', error instanceof Error ? error.name : 'erreur');
  } finally { res.off('close', stop); if (!res.writableEnded) res.end(); }
}

export function createApp(options: Options) {
  const sessions = new Map<string, Session>();
  const now = options.now || Date.now;
  const upstream = options.transport || requestUpstream;
  const root = options.root || fileURLToPath(new URL('../', import.meta.url));
  const sdk = join(root, 'node_modules/@deezer/sdk-player/build/umd/index.js');
  const configured = Boolean(options.clientId && !options.clientId.startsWith('YOUR_'));
  const hosts = options.hosts || ['localhost:3000'];
  const lotRoutes = loadLotRoutes(root);
  const builtin = new Set(['/api/session', '/callback', '/login', '/logout', '/api/token', '/api/refresh', '/api/pipe', '/api/media']);
  const assets: Record<string, [string, string]> = {
    '/': ['public/index.html', 'text/html; charset=utf-8'],
    '/playground': ['public/playground.html', 'text/html; charset=utf-8'],
    '/playground.mjs': ['public/playground.mjs', 'text/javascript; charset=utf-8'],
    '/playground.css': ['public/playground.css', 'text/css; charset=utf-8'],
    '/app.js': ['public/app.js', 'text/javascript; charset=utf-8'],
    '/styles.css': ['public/styles.css', 'text/css; charset=utf-8'],
    '/sdk-player.js': ['node_modules/@deezer/sdk-player/build/umd/index.js', 'text/javascript; charset=utf-8'],
  };
  function accept(session: Session, reply: Reply) {
    const d = reply.data;
    if (reply.status !== 200 || typeof d.access_token !== 'string' || !d.access_token || !Number.isFinite(Number(d.expires_in)) || Number(d.expires_in) <= 0) {
      delete session.tokens; throw new HttpError(401, 'login_required');
    }
    session.tokens = {access: d.access_token, refresh: d.refresh_token || session.tokens?.refresh, expires: now() + Number(d.expires_in) * 1000};
  }
  async function access(session: Session, force = false) {
    if (!session.valid || session.deadline < now() || !session.tokens) throw new HttpError(401, 'login_required');
    if (force || session.tokens.expires <= now() + 30_000) {
      if (!session.refreshing) {
        const generation = session.generation;
        session.refreshing = (async () => {
          try {
            if (!session.tokens?.refresh) throw new Error('missing_refresh');
            const result = await upstream(TOKEN_URL, {grant_type: 'refresh_token', client_id: options.clientId, refresh_token: session.tokens.refresh});
            if (!session.valid || session.generation !== generation || session.deadline < now()) throw new Error('stale_session');
            accept(session, result);
          } catch {if (session.generation === generation) delete session.tokens; throw new HttpError(401, 'refresh_failed');}
        })().finally(() => {delete session.refreshing;});
      }
      await session.refreshing;
    }
    if (!session.valid || session.deadline < now() || !session.tokens) throw new HttpError(401, 'login_required');
    return session.tokens.access;
  }
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://*.deezer.com https://*.dzcdn.net wss://live.deezer.com; media-src 'self' blob: https://*.deezer.com https://*.dzcdn.net; worker-src blob:; form-action 'self' https://oauth.deezer.com https://account.deezer.com; frame-ancestors 'none'; base-uri 'none'");
    const send = (status: number, data: unknown) => {res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data));};
    const redirect = (location: string) => {res.statusCode = 303; res.setHeader('Location', location); res.end();};
    const setCookie = (id: string, age = 43200) => res.setHeader('Set-Cookie', `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}`);
    try {
      if (!hosts.includes(req.headers.host || '')) throw new HttpError(403, 'forbidden');
      const url = new URL(req.url || '/', ORIGIN);
      // /socIe/ (un i majuscule) est l'adresse de la version de démo du pitch : la même page que /socle/, dont les
      // requêtes comptent comme celles de l'onglet du pitch (x-pitch, lu par isDemoRequest). Voir socle/js/demo.js.
      if (url.pathname === '/socIe') return redirect('/socIe/');
      if (url.pathname.startsWith('/socIe/')) {
        url.pathname = '/socle/' + url.pathname.slice('/socIe/'.length);
        req.url = url.pathname + url.search; req.headers['x-pitch'] = '1';
        if ((req.method === 'GET' || req.method === 'HEAD') && (url.pathname === '/socle/' || url.pathname === '/socle/index.html')) {
          // Les fichiers de la page sont chargés depuis /socle/ : un seul exemplaire de chaque module, quelle que soit l'adresse.
          const html = readFileSync(join(root, 'public', 'socle', 'index.html'), 'utf8')
            .replace(/\b(href|src)="(?![#/]|[a-z]+:)/g, '$1="/socle/').replace('name="next" value="/socle/"', 'name="next" value="/socIe/"');
          res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(html); return;
        }
      }
      const path = url.pathname;
      if (!builtin.has(path) && !assets[path]) {
        // routes des lots (src/<lot>/routes.ts), puis fichiers de public/<lot>/ et de brand/
        const write = req.method !== 'GET' && req.method !== 'HEAD';
        if (write && !hosts.some(h => req.headers.origin === `http://${h}`)) throw new HttpError(403, 'forbidden');
        for (const lot of await lotRoutes) if (await lot.serve({path, url, req, res, root})) return;
        const m = /^\/([a-z0-9][a-z0-9-]*)(\/.*)?$/.exec(path);
        if (m && (req.method === 'GET' || req.method === 'HEAD')) {
          const dir = m[1] === 'brand' ? join(root, '..', 'brand') : join(root, 'public', m[1]);
          if (m[1] !== 'brand' && existsSync(dir) && statSync(dir).isDirectory()) {
            if (!m[2]) return redirect(`/${m[1]}/`);
            if (serveStatic(dir, m[2], res)) return;
          } else if (m[1] === 'brand' && m[2] && serveStatic(dir, m[2], res)) return;
        }
      }
      for (const [id, s] of sessions) if (s.deadline < now()) {s.valid = false; sessions.delete(id);}
      const cookies = (req.headers.cookie || '').split(';').map(x => x.trim()).filter(x => x.startsWith(COOKIE + '='));
      let id = cookies.length === 1 ? cookies[0].slice(COOKIE.length + 1) : '';
      let session = sessions.get(id);
      if (req.method === 'GET') {
        if (path === '/api/session') {
          if (!session) {
            if (sessions.size >= 1000) throw new HttpError(503, 'session_limit');
            id = random(); session = {csrf: random(), deadline: now() + TTL, valid: true, generation: 0}; sessions.set(id, session); setCookie(id);
          }
          return send(200, {authenticated: Boolean(session.tokens), csrf: session.csrf, appId: options.appId || '', sdkAvailable: existsSync(sdk), configured, expiresAt: session.tokens?.expires || null});
        }
        if (path === '/callback') {
          res.setHeader('Referrer-Policy', 'no-referrer');
          const pending = session?.pending;
          if (!session || !pending || pending.expires < now() || url.searchParams.getAll('state').length !== 1 || !equal(url.searchParams.get('state') || '', pending.state) || url.searchParams.getAll('code').length !== 1) throw new HttpError(400, 'invalid_callback');
          const code = url.searchParams.get('code')!;
          if (!code || code.length > 4096) throw new HttpError(400, 'invalid_callback');
          const generation = session.generation;
          delete session.pending; // Consume before any asynchronous exchange.
          const reply = await upstream(TOKEN_URL, {grant_type: 'authorization_code', client_id: options.clientId, code, code_verifier: pending.verifier, redirect_uri: ORIGIN + '/callback'});
          if (!session.valid || sessions.get(id) !== session || session.generation !== generation || session.deadline < now()) throw new HttpError(400, 'invalid_callback');
          accept(session, reply);
          sessions.delete(id); id = random(); session.csrf = random(); sessions.set(id, session); setCookie(id);
          return redirect(pending.next || '/');
        }
        const asset = assets[path];
        if (asset && existsSync(join(root, asset[0]))) {
          res.setHeader('Content-Type', asset[1]); return res.end(readFileSync(join(root, asset[0])));
        }
        return send(404, {error: 'not_found'});
      }
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
      if (req.headers.origin !== ORIGIN || !session) throw new HttpError(403, 'forbidden');
      if (Number(req.headers['content-length']) > 65536) throw new HttpError(413, 'body_too_large');
      let size = 0; const chunks: Buffer[] = [];
      for await (const chunk of req) {size += chunk.length; if (size > 65536) throw new HttpError(413, 'body_too_large'); chunks.push(chunk);}
      const content = Buffer.concat(chunks).toString(); let body: Json;
      const type = req.headers['content-type'] || '';
      try {
        if (type.startsWith('application/json')) body = content ? JSON.parse(content) : {};
        else if (type.startsWith('application/x-www-form-urlencoded')) body = Object.fromEntries(new URLSearchParams(content));
        else throw new HttpError(415, 'unsupported_content_type');
      } catch (e) {if (e instanceof HttpError) throw e; throw new HttpError(400, 'invalid_json');}
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'invalid_json');
      const csrf = req.headers['x-csrf-token'] || body.csrf;
      if (typeof csrf !== 'string' || !equal(csrf, session.csrf)) throw new HttpError(403, 'forbidden');
      if (path === '/login') {
        if (!configured) throw new HttpError(503, 'configure_client_id');
        const verifier = randomBytes(48).toString('base64url'), state = random();
        // Connexion lancée depuis la réplique : on y revient après /callback. Seule cette adresse est acceptée (pas de redirection libre).
        const next = body.next === '/socle/' || body.next === '/socIe/' ? String(body.next) : undefined;
        session.generation++; session.pending = {verifier, state, expires: now() + 600_000, ...(next ? {next} : {})}; delete session.tokens;
        return redirect('https://oauth.deezer.com/authorize?' + new URLSearchParams({client_id: options.clientId, response_type: 'code', scope: 'all', redirect_uri: ORIGIN + '/callback', state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'}));
      }
      if (path === '/logout') {session.valid = false; session.generation++; delete session.tokens; delete session.pending; sessions.delete(id); setCookie('', 0); return send(200, {loggedOut: true});}
      if (!['/api/token', '/api/refresh', '/api/pipe', '/api/media'].includes(path)) return send(404, {error: 'not_found'});
      const token = await access(session, path === '/api/refresh');
      if (path === '/api/media') {
        if (!validMedia(body.url, body.range ?? '')) throw new HttpError(400, 'invalid_media');
        // Sans transport injecté (tests), le son est transmis au fil de l'eau : la lecture démarre dès les premiers octets,
        // au lieu d'attendre que le serveur ait téléchargé tout le morceau.
        if (!options.mediaTransport) {
          // Un refus avant le premier octet est journalisé (sans l'adresse signée) : c'est ce qui fait retomber le lecteur sur l'extrait de 30 s.
          try { return await streamMedia(body.url, body.range || '', res, () => session!.valid); }
          catch (error) { console.error('relais audio refusé :', error instanceof Error ? error.message : 'erreur', '· plage', body.range || 'entière'); throw error; }
        }
        const media = await options.mediaTransport(body.url, body.range || '');
        if (!session.valid) throw new HttpError(401, 'login_required');
        res.statusCode = media.status;
        for (const [key,value] of Object.entries(media.headers)) res.setHeader(key,value);
        return res.end(media.body);
      }
      if (path === '/api/token') return send(200, {access_token: token});
      if (path === '/api/refresh') return send(200, {refreshed: true});
      if (typeof body.query !== 'string' || !body.query.trim() || (body.variables !== undefined && (!body.variables || typeof body.variables !== 'object' || Array.isArray(body.variables)))) throw new HttpError(400, 'invalid_query');
      const reply = await upstream(PIPE_URL, {query: body.query, ...(body.variables ? {variables: body.variables} : {})}, token);
      if (reply.status !== 200) throw new HttpError(502, 'upstream_failed');
      return send(200, reply.data);
    } catch (error) {
      // Do not echo codes, tokens, upstream response bodies, or signed media URLs.
      return send(error instanceof HttpError ? error.status : 502, {error: error instanceof HttpError ? error.message : 'upstream_failed'});
    }
  };
}

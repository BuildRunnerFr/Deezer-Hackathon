// Routes du jeu pour le chargeur des lots (src/app.ts). La page elle-même est servie par la route statique (public/game/).
// - Sur /game/*, la CSP commune est élargie : pochettes du CDN Deezer (img-src) et extraits servis par nous (media-src 'self').
// - GET /game/api/preview/<id> : l'extrait de 30 s d'un titre Deezer. api.deezer.com n'envoie pas d'en-tête CORS et ses
//   URL d'extrait expirent au bout de 15 min : le serveur le télécharge une fois et le garde dans data/game/previews/
//   (ignoré par git), pour que la démo rejoue sans réseau.
import type {ServerResponse} from 'node:http';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const COVERS = 'https://cdn-images.dzcdn.net';
const MAX_PREVIEW = 2 * 1024 * 1024;

function widen(csp: string, directive: string, source: string): string {
  const re = new RegExp(`((?:^|;)\\s*${directive}\\b)([^;]*)`);
  const m = re.exec(csp);
  if (!m) return `${csp}; ${directive} ${source}`;
  return m[2].split(/\s+/).includes(source) ? csp : csp.replace(re, `$1$2 ${source}`);
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/** Va chercher l'extrait d'un titre (fiche JSON, puis le MP3 sur le CDN), ou le relit depuis le cache disque. */
export async function previewFor(id: string, cacheDir: string, fetcher: Fetcher = fetch): Promise<Buffer> {
  const file = join(cacheDir, `${id}.mp3`);
  if (existsSync(file)) return readFileSync(file);
  const info = await fetcher(`https://api.deezer.com/track/${id}`, {signal: AbortSignal.timeout(8000), redirect: 'error'});
  const track = await info.json() as {preview?: string; error?: unknown};
  const url = typeof track.preview === 'string' ? new URL(track.preview) : null;
  if (!info.ok || track.error || !url || url.protocol !== 'https:' || !/(^|\.)dzcdn\.net$/.test(url.hostname)) throw new Error('preview_unavailable');
  const audio = await fetcher(url.href, {signal: AbortSignal.timeout(10_000), redirect: 'error'});
  const body = Buffer.from(await audio.arrayBuffer());
  if (!audio.ok || !body.length || body.length > MAX_PREVIEW) throw new Error('preview_unavailable');
  mkdirSync(cacheDir, {recursive: true});
  writeFileSync(file, body);
  return body;
}

export async function serve({path, res, root, fetcher}: {path: string; res: ServerResponse; root: string; fetcher?: Fetcher}): Promise<boolean> {
  if (path !== '/game' && !path.startsWith('/game/')) return false;
  const csp = res.getHeader('Content-Security-Policy');
  if (typeof csp === 'string') res.setHeader('Content-Security-Policy', widen(widen(csp, 'img-src', COVERS), 'media-src', "'self'"));
  const m = /^\/game\/api\/preview\/(\d{1,12})$/.exec(path);
  if (!m) return false; // la route statique sert la page
  try {
    const body = await previewFor(m[1], join(root, '..', 'data', 'game', 'previews'), fetcher);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.end(body);
  } catch {
    // Pas d'extrait (réseau coupé et rien en cache, titre sans extrait) : l'écran le dit et le jeu continue sans musique.
    res.statusCode = 502; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({error: 'preview_unavailable'}));
  }
  return true;
}

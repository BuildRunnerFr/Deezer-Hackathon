// Sert la page du jeu (public/game/) sous /game/, avec une CSP qui laisse passer les pochettes du CDN Deezer
// (la CSP commune de src/app.ts ne les autorise pas). Seuls les fichiers de ce dossier sortent, jamais au-dessus.
import type {ServerResponse} from 'node:http';
import {readFileSync, existsSync, statSync} from 'node:fs';
import {join, normalize, extname, sep} from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

// Les pochettes viennent du CDN Deezer et les notes vocales sont des blob: créés par le navigateur.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: https://cdn-images.dzcdn.net; media-src 'self' blob: https://*.dzcdn.net; connect-src 'self' https://*.deezer.com https://*.dzcdn.net; frame-ancestors 'none'; base-uri 'none'";

/** Monté par le chargeur des lots (src/app.ts). Renvoie true si la requête concernait /game/ (servie ou refusée). */
export async function serve({path, root, res}: {path: string; root: string; res: ServerResponse}): Promise<boolean> {
  if (path !== '/game' && !path.startsWith('/game/')) return false;
  if (path === '/game') {res.statusCode = 308; res.setHeader('Location', '/game/'); res.end(); return true;}
  const base = join(root, 'public', 'game');
  let rel: string;
  try {rel = decodeURIComponent(path.slice('/game/'.length)) || 'index.html';} catch {rel = '';}
  const file = normalize(join(base, rel));
  const type = TYPES[extname(file)];
  if (!rel || !file.startsWith(base + sep) || !type || !existsSync(file) || !statSync(file).isFile()) {
    res.statusCode = 404; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({error: 'not_found'})); return true;
  }
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('Content-Type', type);
  res.end(readFileSync(file));
  return true;
}

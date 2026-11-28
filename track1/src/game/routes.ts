// Le jeu n'a pas de route à lui : la route statique de src/app.ts sert public/game/ sous /game/.
// Ce module élargit seulement la CSP commune pour /game/, afin d'afficher les pochettes du CDN Deezer
// (la CSP de app.ts n'autorise que 'self', data: et blob: en img-src). Il ne répond jamais lui-même.
import type {ServerResponse} from 'node:http';

const COVERS = 'https://cdn-images.dzcdn.net';

function withCovers(csp: string): string {
  if (csp.includes(COVERS)) return csp;
  return /(^|;)\s*img-src/.test(csp) ? csp.replace(/((?:^|;)\s*img-src[^;]*)/, `$1 ${COVERS}`) : `${csp}; img-src 'self' ${COVERS}`;
}

/** Monté par le chargeur des lots (src/app.ts). Renvoie toujours false : la page est servie par la route statique. */
export async function serve({path, res}: {path: string; res: ServerResponse}): Promise<boolean> {
  if (path !== '/game' && !path.startsWith('/game/')) return false;
  const csp = res.getHeader('Content-Security-Policy');
  if (typeof csp === 'string') res.setHeader('Content-Security-Policy', withCovers(csp));
  return false;
}

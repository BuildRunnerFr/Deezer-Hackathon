// Les routes de la salle du lot « collectif » (ticket #7) : une seule machine, tour par tour.
// L'état de la salle (membres, sons) vit dans la page ; le serveur ne fait que chercher et mixer, sans état.
// Le contrat est dans ./types.ts.
import type {IncomingMessage, ServerResponse} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join as joinPath, extname} from 'node:path';
import type {Catalog, Member, MixRequest, MixResponse, PairMix, PairsResponse, Seed} from './types.ts';
import {pickSource, type MixSource} from './sources.ts';
import {composePairMix, roomPairs} from './pairs.ts';
import {memoryStore, type JsonStore} from './store.ts';

export type RoomOptions = {
  catalog: Catalog;
  sources?: MixSource[]; // repli quand trackMix manque, dans l'ordre de préférence ; les similaires Deezer en dernier
  pairMixes?: JsonStore; // trackMix par paire, gardés pour rejouer la démo sans réseau ni session (data/room/)
  root?: string; // racine de track1/ (par défaut, déduite de ce fichier)
  log?: (message: string, error?: unknown) => void;
};

export type Room = {handleRequest(req: IncomingMessage, res: ServerResponse): boolean};

export const LIMITS = {members: 12, tracksPerMember: 5, nameLength: 24, queryLength: 80, bodyBytes: 64 * 1024, pairMixes: 12, pairMixTracks: 60};

// La page joue la playlist avec le SDK Deezer (servi par app.ts sur la même origine), d'où connect-src et worker-src.
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "font-src 'self'",
  "img-src 'self' data: https://*.dzcdn.net https://api.deezer.com",
  "media-src 'self' blob: https://*.dzcdn.net",
  "connect-src 'self' https://*.deezer.com https://*.dzcdn.net wss://live.deezer.com",
  "worker-src blob:", "form-action 'self' https://oauth.deezer.com https://account.deezer.com",
  "frame-ancestors 'none'", "base-uri 'none'",
].join('; ');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

// Fichiers de public/room/ servis, et rien d'autre.
const PAGES: Record<string, string> = {
  '/room/': 'public/room/index.html',
  '/room/soiree': 'public/room/soiree.html', // la soirée scénarisée de la démo (étape 4 du fil rouge)
  '/room/soiree.json': 'public/room/soiree.json',
  '/room/soiree.js': 'public/room/soiree.js',
  '/room/mix-client.js': 'public/room/mix-client.js',
  '/room/room.js': 'public/room/room.js',
  '/room/player.js': 'public/room/player.js',
  '/room/room.css': 'public/room/room.css',
};

// brand/ en lecture seule : un dossier, la profondeur permise et les extensions permises.
const BRAND_DIRS: {prefix: string; depth: number; ext: string[]}[] = [
  {prefix: 'kit', depth: 1, ext: ['.css', '.js']},
  {prefix: 'polices', depth: 2, ext: ['.ttf', '.woff', '.woff2', '.css']},
];
const SAFE_SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

/** Chemin relatif à brand/ si la demande est permise, sinon null. */
export function brandPath(rest: string): string | null {
  let decoded: string;
  try { decoded = decodeURIComponent(rest); } catch { return null; }
  if (!decoded || decoded.includes('\\') || decoded.includes('\0')) return null;
  const parts = decoded.split('/');
  if (parts.some((p) => !SAFE_SEGMENT.test(p) || p.includes('..'))) return null;
  if (parts.length === 1) return /^logo-[a-z-]+\.png$/.test(parts[0]) ? parts[0] : null;
  const dir = BRAND_DIRS.find((d) => d.prefix === parts[0]);
  if (!dir || parts.length - 1 > dir.depth) return null;
  if (!dir.ext.includes(extname(parts.at(-1)!).toLowerCase())) return null;
  return parts.join('/');
}

/** Valide le corps d'un POST /room/api/mix. Renvoie la requête nettoyée ou un message d'erreur en français. */
export function parseMixRequest(body: unknown): MixRequest | string {
  const b = body as {members?: unknown; seeds?: unknown};
  if (!b || !Array.isArray(b.members) || !Array.isArray(b.seeds)) return 'Requête de mix illisible.';
  if (b.members.length > LIMITS.members) return `La salle tient ${LIMITS.members} personnes au plus.`;
  const members: Member[] = [];
  for (const m of b.members as Partial<Member>[]) {
    const name = typeof m?.name === 'string' ? m.name.trim() : '';
    if (typeof m?.id !== 'string' || !m.id || m.id.length > 64 || !name || [...name].length > LIMITS.nameLength) return 'Une personne de la salle est mal formée.';
    if (members.some((x) => x.id === m.id)) return 'Deux personnes portent le même identifiant.';
    members.push({id: m.id, name, color: typeof m.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(m.color) ? m.color : '#A238FF'});
  }
  const seeds: MixRequest['seeds'] = [];
  for (const s of b.seeds as {trackId?: unknown; memberId?: unknown}[]) {
    const trackId = Number(s?.trackId);
    if (!Number.isSafeInteger(trackId) || trackId <= 0) return 'Un son de la salle est inconnu.';
    if (!members.some((m) => m.id === s?.memberId)) return 'Un son appartient à une personne absente.';
    seeds.push({trackId, memberId: s.memberId as string});
  }
  for (const m of members) if (seeds.filter((s) => s.memberId === m.id).length > LIMITS.tracksPerMember) return `Chacun ajoute ${LIMITS.tracksPerMember} sons au plus.`;
  // Les trackMix par paire, facultatifs : une clé de paire (identifiants triés) et des identifiants valides, sans doublon.
  const raw = Array.isArray((b as {deezerMix?: unknown}).deezerMix) ? ((b as {deezerMix: unknown[]}).deezerMix) : [];
  const deezerMix: PairMix[] = [];
  for (const p of raw.slice(0, LIMITS.pairMixes) as {key?: unknown; trackIds?: unknown}[]) {
    if (typeof p?.key !== 'string' || !/^\d+(,\d+)*$/.test(p.key) || !Array.isArray(p.trackIds)) continue;
    const trackIds = [...new Set(p.trackIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))].slice(0, LIMITS.pairMixTracks);
    if (trackIds.length) deezerMix.push({key: p.key, trackIds});
  }
  return deezerMix.length ? {members, seeds, deezerMix} : {members, seeds};
}

export function createRoom(options: RoomOptions): Room {
  const {catalog} = options;
  const sources = options.sources ?? [];
  const pairMixes = options.pairMixes ?? memoryStore();
  const cachedMix = (key: string): number[] | undefined => {
    const v = pairMixes.get(key);
    return Array.isArray(v) && v.length ? (v as number[]) : undefined;
  };
  const root = options.root || fileURLToPath(new URL('../../', import.meta.url));
  const brandRoot = joinPath(root, '..', 'brand');
  const log = options.log || ((message, error) => console.error(`[salle] ${message}`, error ?? ''));

  function headers(type: string): Record<string, string> {
    return {'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP, 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-store'};
  }
  function reply(res: ServerResponse, status: number, body: string | Buffer, type: string) {
    if (res.headersSent) return;
    res.writeHead(status, headers(type));
    res.end(body);
  }
  const json = (res: ServerResponse, status: number, data: unknown) => reply(res, status, JSON.stringify(data), TYPES['.json']);
  const notFound = (res: ServerResponse) => reply(res, 404, 'Introuvable', 'text/plain; charset=utf-8');

  async function serveFile(res: ServerResponse, file: string, head: boolean) {
    try {
      const body = await readFile(file);
      const type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
      if (head) { res.writeHead(200, {...headers(type), 'Content-Length': String(body.length)}); res.end(); return; }
      reply(res, 200, body, type);
    } catch { notFound(res); }
  }

  async function search(res: ServerResponse, url: URL) {
    const all = url.searchParams.getAll('q');
    const q = (all.length === 1 ? all[0] : '').trim();
    if (!q || q.length > LIMITS.queryLength) return json(res, 400, {error: `La recherche tient entre 1 et ${LIMITS.queryLength} caractères.`});
    try {
      const found = await catalog.search(q);
      json(res, 200, {tracks: (Array.isArray(found) ? found : []).slice(0, 10)});
    } catch (error) {
      log(`recherche impossible : ${q}`, error);
      json(res, 502, {error: 'Deezer ne répond pas, réessaie dans un instant.'});
    }
  }

  function readBody(req: IncomingMessage): Promise<string | null> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      let size = 0;
      // Au-delà de la limite, on ne garde plus rien mais on laisse finir l'envoi pour pouvoir répondre 413.
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size <= LIMITS.bodyBytes) chunks.push(c);
      });
      req.on('end', () => resolve(size > LIMITS.bodyBytes ? null : Buffer.concat(chunks).toString('utf8')));
      req.on('error', () => resolve(null));
    });
  }

  /** Lit et valide le corps JSON d'un POST de la salle ; répond lui-même en cas d'erreur et renvoie null. */
  async function readMixRequest(req: IncomingMessage, res: ServerResponse): Promise<MixRequest | null> {
    // JSON obligatoire : une page d'un autre site ne peut pas l'envoyer sans requête préalable (CORS).
    if (!(req.headers['content-type'] || '').startsWith('application/json')) { json(res, 415, {error: 'JSON attendu.'}); return null; }
    const text = await readBody(req);
    if (text === null) { json(res, 413, {error: 'Requête trop grosse.'}); return null; }
    let body: unknown;
    try { body = JSON.parse(text); } catch { json(res, 400, {error: 'Requête de mix illisible.'}); return null; }
    const request = parseMixRequest(body);
    if (typeof request === 'string') { json(res, 400, {error: request}); return null; }
    return request;
  }

  // Les paires dont la page doit demander trackMix, et celles déjà en cache (inutile de redemander).
  async function pairsRoute(req: IncomingMessage, res: ServerResponse) {
    const request = await readMixRequest(req, res);
    if (!request) return;
    const response: PairsResponse = {pairs: roomPairs(request.members, request.seeds).map((p) => ({key: p.key, seedIds: p.seedIds, cached: Boolean(cachedMix(p.key))}))};
    json(res, 200, response);
  }

  async function mixRoute(req: IncomingMessage, res: ServerResponse) {
    const request = await readMixRequest(req, res);
    if (!request) return;
    try {
      const tracks = await Promise.all([...new Set(request.seeds.map((s) => s.trackId))].map(async (id) => [id, await catalog.track(id)] as const));
      const byId = new Map(tracks);
      const missing = request.seeds.filter((s) => !byId.get(s.trackId));
      // Un son illisible fausserait la phrase « pour plaire à tout le monde » : on le dit plutôt que de l'oublier.
      if (missing.length) return json(res, 422, {error: `Deezer ne trouve plus ${missing.length > 1 ? 'des sons' : 'un son'} de la salle : retire-le et ajoute-en un autre.`});
      const seeds: Seed[] = request.seeds.map((s) => ({track: byId.get(s.trackId)!, memberId: s.memberId}));

      // 1. trackMix par paire : ce que la page vient d'envoyer (gardé pour la démo), sinon ce qui est en cache.
      for (const p of request.deezerMix ?? []) pairMixes.set(p.key, p.trackIds);
      const mixes = new Map<string, number[]>();
      for (const p of roomPairs(request.members, request.seeds)) {
        const ids = request.deezerMix?.find((x) => x.key === p.key)?.trackIds ?? cachedMix(p.key);
        if (ids) mixes.set(p.key, ids);
      }
      const ready = (await Promise.all(sources.map(async (s) => ((await s.ready().catch(() => false)) ? s : null)))).filter((s) => s !== null);
      const prox = (await ready.find((s) => s.proximity)?.proximity?.()) ?? undefined;
      const byPairs = await composePairMix(seeds, request.members, mixes, catalog, prox);
      if (byPairs) return json(res, 200, {...byPairs, source: 'deezer-mix'} satisfies MixResponse);

      // 2. Repli sans trackMix : la carte si elle est là, sinon les similaires Deezer (les trois blocs).
      const source = await pickSource(sources);
      const response: MixResponse = await source.mix(seeds, request.members, catalog);
      json(res, 200, response);
    } catch (error) {
      log('le mix a échoué', error);
      json(res, 502, {error: 'Le mix n’a pas pu se faire : Deezer ne répond pas, réessaie dans un instant.'});
    }
  }

  function handleRequest(req: IncomingMessage, res: ServerResponse): boolean {
    const raw = req.url || '';
    if (raw !== '/room' && !raw.startsWith('/room/') && !raw.startsWith('/room?')) return false;
    const method = req.method || 'GET';
    const path = raw.split('?')[0];
    if (path === '/room/api/mix' || path === '/room/api/pairs') {
      if (method !== 'POST') reply(res, 405, 'Méthode refusée', 'text/plain; charset=utf-8');
      else void (path === '/room/api/mix' ? mixRoute(req, res) : pairsRoute(req, res));
      return true;
    }
    if (method !== 'GET' && method !== 'HEAD') {
      reply(res, 405, 'Méthode refusée', 'text/plain; charset=utf-8');
      return true;
    }
    if (path === '/room') {
      res.writeHead(308, {Location: '/room/', 'X-Content-Type-Options': 'nosniff'});
      res.end();
      return true;
    }
    if (path === '/room/api/search') {
      void search(res, new URL(raw, 'http://room.local'));
      return true;
    }
    if (path.startsWith('/room/brand/')) {
      const rel = brandPath(path.slice('/room/brand/'.length));
      if (!rel) notFound(res);
      else void serveFile(res, joinPath(brandRoot, ...rel.split('/')), method === 'HEAD');
      return true;
    }
    const page = PAGES[path];
    if (!page) notFound(res);
    else void serveFile(res, joinPath(root, page), method === 'HEAD');
    return true;
  }

  return {handleRequest};
}

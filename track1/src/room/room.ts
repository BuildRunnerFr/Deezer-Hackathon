// Les routes de la salle du lot « collectif » (ticket #7) : une seule machine, tour par tour.
// L'état de la salle (membres, sons) vit dans la page ; le serveur ne fait que chercher et mixer, sans état.
// Le contrat est dans ./types.ts.
import type {IncomingMessage, ServerResponse} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join as joinPath, extname} from 'node:path';
import type {AudioSpace, Catalog, Member, MixRequest, MixResponse, MixResult, PairMix, PairsResponse, Seed, Track, WordRef, WordResponse, WordsResponse} from './types.ts';
import {pickSource, type MixSource} from './sources.ts';
import {composePairMix, roomPairs, type RoomPair, type TunedWord} from './pairs.ts';
import {memoryStore, type JsonStore} from './store.ts';
import {PAIR_CANDIDATES} from './tuning.ts';
import {ROOM_WORDS, resolveWord, wordChips, type WordDef} from './words.ts';
import {NOT_UNDERSTOOD, cleanInput, createLexicon, type Lexicon} from './lexicon.ts';
import {createTeam, type Team} from './team.ts';
import {createAlchemy, type Alchemy, type AlchemyInput, type NeighborIndex} from './alchemy.ts';
import {createFrozenMixes} from './figes.ts';

export type RoomOptions = {
  catalog: Catalog;
  sources?: MixSource[]; // repli quand trackMix manque, dans l'ordre de préférence ; les similaires Deezer en dernier
  pairMixes?: JsonStore; // trackMix par paire, gardés pour rejouer la démo sans réseau ni session (data/room/)
  space?: AudioSpace; // l'écoute (CLAP, clap.ts) : sans elle, les mots ne changent rien et le disent (tuning.applied = false)
  lexicon?: Lexicon; // les mots compris (lexicon.ts) ; par défaut le dictionnaire seul
  team?: Team; // le jeton du compte de l'équipe, pour appeler trackMix côté serveur (team.ts) ; par défaut en mémoire
  neighbors?: NeighborIndex; // les voisins du dataset (lot #14), pour élargir le vivier du creuset ; absent aujourd'hui
  alchemyBudgetMs?: number; // délai maximal du creuset avant de rendre l'ordre du vivier (25 s)
  frozenMixes?: JsonStore; // mélanges figés des gestes du pitch (figes.ts), data/room/mix-figes.json
  recordFrozenMixes?: boolean; // ROOM_FIGER_MIX=1 : écrit les mélanges des gestes du pitch encore absents du fichier
  frozenLead?: number; // ROOM_FIGER_TETE=<id> : titre en tête du premier mélange figé (s'il est dans le vivier)
  root?: string; // racine de track1/ (par défaut, déduite de ce fichier)
  log?: (message: string, error?: unknown) => void;
};

export type Room = {handleRequest(req: IncomingMessage, res: ServerResponse): boolean};

export const LIMITS = {baseTracks: 60, alchemySize: 12, minus: 5, members: 12, tracksPerMember: 5, nameLength: 24, queryLength: 80, bodyBytes: 64 * 1024, pairMixes: 12, pairMixTracks: 60, words: 12, removed: 50};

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

// Fichiers de public/room/ servis, et rien d'autre : la page tour par tour, puis les modules et les styles de la
// liste blanche (/room/<nom>.js, /room/<nom>.css). La page Soirée du socle (/socle/#/soiree) charge /room/socle.js ;
// c'est alors la CSP de la page du socle (src/app.ts) qui s'applique, pas celle de ces réponses.
// Pour un nouveau module de la page : ajouter son nom ici.
export const PAGE_MODULES = ['socle', 'room', 'mix-client', 'player'];
export const PAGE_STYLES = ['socle', 'room'];
const PAGES: Record<string, string> = {
  '/room/': 'public/room/index.html',
  ...Object.fromEntries(PAGE_MODULES.map((n) => [`/room/${n}.js`, `public/room/${n}.js`])),
  ...Object.fromEntries(PAGE_STYLES.map((n) => [`/room/${n}.css`, `public/room/${n}.css`])),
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

/**
 * Valide le corps d'un POST /room/api/mix. Renvoie la requête nettoyée ou un message d'erreur en français.
 * `known` : la porte des mots (le lexique : dictionnaire, puis mots déjà traduits) ; par défaut le dictionnaire seul.
 */
export function parseMixRequest(body: unknown, known: (word: unknown) => WordDef | null = resolveWord): MixRequest | string {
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
  const request: MixRequest = deezerMix.length ? {members, seeds, deezerMix} : {members, seeds};
  // Les mots (maquette 6) : chacun passe par le lexique ; WordRef.word devient l'identifiant du mot compris.
  const rawWords = (b as {words?: unknown}).words;
  if (rawWords !== undefined) {
    if (!Array.isArray(rawWords) || rawWords.length > LIMITS.words) return `La salle tient ${LIMITS.words} mots au plus.`;
    const words: WordRef[] = [];
    for (const w of rawWords as {word?: unknown; memberId?: unknown}[]) {
      const def = known(w?.word);
      if (!def) return NOT_UNDERSTOOD;
      if (!members.some((m) => m.id === w.memberId)) return 'Un mot appartient à une personne absente.';
      if (!words.some((x) => x.word === def.id && x.memberId === w.memberId)) words.push({word: def.id, memberId: w.memberId as string});
    }
    if (words.length) request.words = words;
  }
  // Les titres retirés par la salle : des identifiants Deezer, 50 au plus.
  const rawRemoved = (b as {removed?: unknown}).removed;
  if (rawRemoved !== undefined) {
    if (!Array.isArray(rawRemoved) || rawRemoved.length > LIMITS.removed) return `La salle retire ${LIMITS.removed} titres au plus.`;
    const removed = rawRemoved.map(Number);
    if (removed.some((id) => !Number.isSafeInteger(id) || id <= 0)) return 'Un titre retiré est inconnu.';
    if (removed.length) request.removed = [...new Set(removed)];
  }
  return request;
}

/** La requête du creuset, validée : les ingrédients, les retirés (« − moins »), les mots, et la taille du mélange. */
export type AlchemyParsed = MixRequest & {minus: MixRequest['seeds']; size: number; base: Track[]};

/** Un titre de la playlist de base, envoyé par la page : seuls les champs utiles, bornés. `null` s'il est illisible. */
function baseTrack(t: any): Track | null {
  const id = Number(t?.id), artistId = Number(t?.artist?.id);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const str = (v: unknown, n = 200) => (typeof v === 'string' ? v.slice(0, n) : '');
  return {
    id, title: str(t.title), artist: {id: Number.isSafeInteger(artistId) ? artistId : 0, name: str(t.artist?.name)},
    album: {id: Number(t.album?.id) || 0, title: str(t.album?.title), cover: str(t.album?.cover ?? t.coverUrl, 400)},
    preview: str(t.preview, 600), duration: Number(t.duration) || 0,
  };
}

/**
 * Valide le corps d'un POST /room/api/alchemy (mêmes règles que le mix pour les membres, sons, mots et trackMix).
 * `deezerMix` : une seule entrée utile, celle dont la clé est celle de tous les ingrédients.
 */
export function parseAlchemyRequest(body: unknown, known: (word: unknown) => WordDef | null = resolveWord): AlchemyParsed | string {
  const b = body as {minus?: unknown; size?: unknown; removed?: unknown; base?: unknown};
  if (!b || typeof b !== 'object') return 'Requête du creuset illisible.';
  const base = parseMixRequest({...b, removed: undefined}, known);
  if (typeof base === 'string') return base;
  const minus: MixRequest['seeds'] = [];
  if (b.minus !== undefined) {
    if (!Array.isArray(b.minus) || b.minus.length > LIMITS.minus) return `Le creuset retire ${LIMITS.minus} sons au plus.`;
    for (const s of b.minus as {trackId?: unknown; memberId?: unknown}[]) {
      const trackId = Number(s?.trackId);
      if (!Number.isSafeInteger(trackId) || trackId <= 0) return 'Un son retiré est inconnu.';
      if (!base.members.some((m) => m.id === s?.memberId)) return 'Un son retiré appartient à une personne absente.';
      if (!minus.some((x) => x.trackId === trackId)) minus.push({trackId, memberId: s.memberId as string});
    }
  }
  if (base.seeds.length > LIMITS.members) return `Le creuset tient ${LIMITS.members} sons au plus.`;
  let size = 6;
  if (b.size !== undefined) {
    size = Number(b.size);
    if (!Number.isInteger(size) || size < 1 || size > LIMITS.alchemySize) return `Le mélange tient de 1 à ${LIMITS.alchemySize} titres.`;
  }
  const playlist: Track[] = [];
  if (b.base !== undefined) {
    if (!Array.isArray(b.base) || b.base.length > LIMITS.baseTracks) return `La playlist enrichie tient ${LIMITS.baseTracks} titres au plus.`;
    for (const t of b.base) {
      const track = baseTrack(t);
      if (!track) return 'Un titre de la playlist est illisible.';
      if (!playlist.some((x) => x.id === track.id)) playlist.push(track);
    }
  }
  return {...base, minus, size, base: playlist};
}

/** Retire de la playlist les titres retirés par la salle (sauf les sons de départ), et recompte le titre de la phrase. */
export function withoutRemoved(result: MixResult, removed: Set<number>): MixResult {
  const playlist = result.playlist.filter((x) => x.seed || !removed.has(x.track.id));
  if (playlist.length === result.playlist.length) return result;
  const n = playlist.length;
  return {playlist, route: playlist.map((x) => x.track.artist.id), summary: result.summary.replace(/^\d+ titres?/, `${n} titre${n > 1 ? 's' : ''}`)};
}

/** Le catalogue vu par les replis (carte, similaires) : les titres retirés n'y sont plus proposés comme titres phares. */
function hidingRemoved(catalog: Catalog, removed: Set<number>): Catalog {
  if (!removed.size) return catalog;
  return {
    search: (q) => catalog.search(q),
    track: (id) => catalog.track(id),
    relatedArtists: (id) => catalog.relatedArtists(id),
    topTracks: async (id) => (await catalog.topTracks(id)).filter((t) => !removed.has(t.id)),
  };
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
  const {space} = options;
  const lexicon = options.lexicon ?? createLexicon();
  const team = options.team ?? createTeam({log});
  // Voie lente du catalogue pour tout ce qui est préchauffage : les gestes de la salle passent toujours devant.
  const lowCatalog: Catalog = catalog.background?.() ?? catalog;
  const alchemy: Alchemy = createAlchemy({catalog, background: lowCatalog, mixes: pairMixes, space, team, neighbors: options.neighbors, log, budgetMs: options.alchemyBudgetMs,
    frozen: options.frozenMixes ? createFrozenMixes(options.frozenMixes, {record: options.recordFrozenMixes, lead: options.frozenLead}) : undefined});

  /** Les mots de la requête, avec leur définition (déjà validés par parseMixRequest). */
  const tunedWords = (words: WordRef[]): TunedWord[] => words.flatMap((w) => {
    const def = lexicon.known(w.word);
    return def ? [{def, memberId: w.memberId}] : [];
  });

  /**
   * Les paires sans trackMix en cache : le serveur le demande lui-même avec le jeton de l'équipe, s'il en a un valide,
   * et le garde (data/room/trackmix.json). Sans jeton : rien, la salle repassera au cache puis à la carte.
   */
  async function fetchTeamMixes(pairs: RoomPair[]) {
    if (!team.status().connected) return;
    await Promise.all(pairs.filter((p) => !cachedMix(p.key)).map(async (p) => {
      const ids = await team.trackMix(p.seedIds);
      if (ids?.length) pairMixes.set(p.key, ids.slice(0, LIMITS.pairMixTracks));
    }));
  }

  /**
   * Après un mix trackMix, calcule en arrière-plan les vecteurs du vivier (sons + 20 premiers titres de chaque paire)
   * et des mots : quand quelqu'un ajoutera « cuivres », le reclassement sera instantané.
   */
  function prewarm(seeds: Seed[], pairs: RoomPair[], mixes: Map<string, number[]>, removed: Set<number>) {
    if (!space) return;
    const seedIds = new Set(seeds.map((s) => s.track.id));
    void (async () => {
      const ids = [...new Set(pairs.flatMap((p) => (mixes.get(p.key) ?? []).filter((id) => !seedIds.has(id) && !removed.has(id)).slice(0, PAIR_CANDIDATES)))];
      const tracks = (await Promise.all(ids.map((id) => catalog.track(id).catch(() => null)))).filter((t): t is Track => t !== null);
      await Promise.all([space.tracks([...seeds.map((s) => s.track), ...tracks]), space.word(ROOM_WORDS[0])]);
    })().catch((error) => log('préchauffage de l’écoute impossible', error));
  }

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
    return readRequest(req, res, parseMixRequest);
  }

  async function readRequest<T>(req: IncomingMessage, res: ServerResponse, parse: (body: unknown, known: (w: unknown) => WordDef | null) => T | string): Promise<T | null> {
    // JSON obligatoire : une page d'un autre site ne peut pas l'envoyer sans requête préalable (CORS).
    if (!(req.headers['content-type'] || '').startsWith('application/json')) { json(res, 415, {error: 'JSON attendu.'}); return null; }
    const text = await readBody(req);
    if (text === null) { json(res, 413, {error: 'Requête trop grosse.'}); return null; }
    let body: unknown;
    try { body = JSON.parse(text); } catch { json(res, 400, {error: 'Requête de mix illisible.'}); return null; }
    // Le lexique comprend tout mot tout de suite (dictionnaire, cache ou repli) : rien à attendre ici.
    const request = parse(body, lexicon.known);
    if (typeof request === 'string') { json(res, 400, {error: request}); return null; }
    return request;
  }

  // Les paires dont la page doit demander trackMix, et celles déjà en cache (inutile de redemander).
  async function pairsRoute(req: IncomingMessage, res: ServerResponse) {
    const request = await readMixRequest(req, res);
    if (!request) return;
    const pairs = roomPairs(request.members, request.seeds);
    await fetchTeamMixes(pairs);
    const response: PairsResponse = {pairs: pairs.map((p) => ({key: p.key, seedIds: p.seedIds, cached: Boolean(cachedMix(p.key))}))};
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
      const pairs = roomPairs(request.members, request.seeds);
      await fetchTeamMixes(pairs.filter((p) => !request.deezerMix?.some((x) => x.key === p.key)));
      for (const p of pairs) {
        const ids = request.deezerMix?.find((x) => x.key === p.key)?.trackIds ?? cachedMix(p.key);
        if (ids) mixes.set(p.key, ids);
      }
      const ready = (await Promise.all(sources.map(async (s) => ((await s.ready().catch(() => false)) ? s : null)))).filter((s) => s !== null);
      const prox = (await ready.find((s) => s.proximity)?.proximity?.()) ?? undefined;
      const removed = new Set(request.removed ?? []);
      const words = tunedWords(request.words ?? []);
      const byPairs = await composePairMix(seeds, request.members, mixes, catalog, prox, {space, words, removed: [...removed]});
      if (byPairs) {
        json(res, 200, {...byPairs, source: 'deezer-mix'} satisfies MixResponse);
        prewarm(seeds, pairs, mixes, removed);
        return;
      }

      // 2. Repli sans trackMix : la carte si elle est là, sinon les similaires Deezer (les trois blocs).
      // Les mots n'y changent rien (applied: false) ; les titres retirés n'y reviennent pas.
      const source = await pickSource(sources);
      const {source: used, ...result} = await source.mix(seeds, request.members, hidingRemoved(catalog, removed));
      const response: MixResponse = {...withoutRemoved(result, removed), source: used};
      if (words.length || removed.size) response.tuning = {words: [...new Set(words.map((w) => w.def.id))], removed: removed.size, applied: false};
      json(res, 200, response);
    } catch (error) {
      log('le mix a échoué', error);
      json(res, 502, {error: 'Le mix n’a pas pu se faire : Deezer ne répond pas, réessaie dans un instant.'});
    }
  }

  // POST /room/api/alchemy : le creuset (alchemy.ts).
  async function alchemyRoute(req: IncomingMessage, res: ServerResponse) {
    const request = await readRequest(req, res, parseAlchemyRequest);
    if (!request) return;
    try {
      const ids = [...new Set([...request.seeds, ...request.minus].map((s) => s.trackId))];
      const byId = new Map(await Promise.all(ids.map(async (id) => [id, await catalog.track(id).catch(() => null)] as const)));
      if (ids.some((id) => !byId.get(id))) return json(res, 422, {error: 'Deezer ne trouve plus un son du creuset : retire-le et ajoute-en un autre.'});
      const seedKey = [...new Set(request.seeds.map((s) => s.trackId))].sort((a, b) => a - b).join(',');
      const input: AlchemyInput = {
        members: request.members,
        seeds: request.seeds.map((s) => ({track: byId.get(s.trackId)!, memberId: s.memberId})),
        minus: request.minus.map((s) => ({track: byId.get(s.trackId)!, memberId: s.memberId})),
        words: tunedWords(request.words ?? []),
        deezerMix: request.deezerMix?.find((p) => p.key === seedKey)?.trackIds,
        size: request.size,
        base: request.base,
      };
      json(res, 200, await alchemy.run(input));
    } catch (error) {
      log('le creuset a échoué', error);
      json(res, 502, {error: 'Le mélange n’a pas pu se faire : Deezer ne répond pas, réessaie dans un instant.'});
    }
  }

  // POST /room/api/alchemy/warm {trackId} : préchauffe le vivier d'un son dès que la page le choisit.
  async function warmRoute(req: IncomingMessage, res: ServerResponse) {
    if (!(req.headers['content-type'] || '').startsWith('application/json')) return json(res, 415, {error: 'JSON attendu.'});
    const text = await readBody(req);
    let id = NaN;
    try { id = Number(JSON.parse(text ?? '')?.trackId); } catch {}
    if (!Number.isSafeInteger(id) || id <= 0) return json(res, 400, {error: 'Son inconnu.'});
    // Réponse immédiate : le préchauffage passe en arrière-plan, sur la voie lente du catalogue. Attendre ici bloquait
    // le navigateur (6 connexions par hôte) et le geste suivant derrière des dizaines d'appels Deezer (bug du 28 nov.).
    res.statusCode = 204; // sans corps : rien à lire côté page, la connexion se libère tout de suite
    res.setHeader('Cache-Control', 'no-store');
    res.end();
    void lowCatalog.track(id).then((track) => { if (track) alchemy.warm(track); }).catch(() => {});
  }

  // GET /room/api/word?q= : un mot tapé, compris tout de suite (dictionnaire, cache, sinon repli et traduction en
  // arrière-plan). `refined: false` : une meilleure traduction est en route, un nouvel appel dans quelques secondes
  // peut la trouver.
  function wordRoute(res: ServerResponse, url: URL) {
    const all = url.searchParams.getAll('q');
    const def = all.length === 1 && cleanInput(all[0]) ? lexicon.known(all[0]) : null;
    if (!def) return json(res, 400, {error: NOT_UNDERSTOOD});
    json(res, 200, {word: {id: def.id, label: def.label, refined: !def.rough}} satisfies WordResponse);
  }

  // POST /room/api/team-token : le jeton du compte de l'équipe, remis par une page connectée de la même origine.
  async function teamTokenRoute(req: IncomingMessage, res: ServerResponse) {
    if (!req.headers.origin || req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, {error: 'Origine refusée.'});
    if (!(req.headers['content-type'] || '').startsWith('application/json')) return json(res, 415, {error: 'JSON attendu.'});
    const text = await readBody(req);
    if (text === null) return json(res, 413, {error: 'Requête trop grosse.'});
    let body: {access_token?: unknown; expiresAt?: unknown} | null = null;
    try { body = JSON.parse(text); } catch {}
    const saved = team.save(body?.access_token, body?.expiresAt);
    if (!saved.ok) return json(res, 400, {error: 'Jeton illisible ou expiré.'});
    json(res, 200, {ok: true, expiresAt: saved.expiresAt});
  }

  function handleRequest(req: IncomingMessage, res: ServerResponse): boolean {
    const raw = req.url || '';
    if (raw !== '/room' && !raw.startsWith('/room/') && !raw.startsWith('/room?')) return false;
    const method = req.method || 'GET';
    const path = raw.split('?')[0];
    if (path === '/room/api/team-token') {
      if (method === 'POST') void teamTokenRoute(req, res);
      else if (method === 'GET') json(res, 200, team.status());
      else reply(res, 405, 'Méthode refusée', 'text/plain; charset=utf-8');
      return true;
    }
    if (path === '/room/api/alchemy' || path === '/room/api/alchemy/warm') {
      if (method !== 'POST') reply(res, 405, 'Méthode refusée', 'text/plain; charset=utf-8');
      else void (path === '/room/api/alchemy' ? alchemyRoute(req, res) : warmRoute(req, res));
      return true;
    }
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
    if (path === '/room/api/words') {
      json(res, 200, {words: wordChips()} satisfies WordsResponse);
      return true;
    }
    if (path === '/room/api/word') {
      void wordRoute(res, new URL(raw, 'http://room.local'));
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

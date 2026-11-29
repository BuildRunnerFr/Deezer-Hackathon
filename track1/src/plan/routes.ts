// Routes du lot trajet, montées par le chargeur générique de src/app.ts (lot carte #6) via serve() en bas du fichier :
//   GET /plan/api/plan?from=&via=&via=&to=&minutes=&avoid=&start=&end=  → le trajet (voir plan.ts ; start, end = titres)
//   GET /plan/api/track?q=<titre [de artiste]>&explicit=1  → { track } trouvé sur Deezer et vérifié, 404 sinon
//   GET /plan/api/match?q=<nom>&artist=&title= (ce qui joue) → { match } nom rapproché (names.ts), match null sinon
//   GET /plan/api/why?id=<trackId>                         → { id, why }
//   GET /plan/api/tracks?id=<id>&id=…                       → { tracks: [{ id, title, duration, artist, album }] } (gardés sur disque)
//   GET /plan/api/known?q=<zone>&q=…                        → { known: [vrai/faux par zone] } (la carte la reconnaît-elle ?)
//   POST /plan/api/understand {text}                        → { intent } compris par Claude Code en local (understand.ts), 503 sinon
// Préfixe /plan/ : convention du chargeur (un préfixe par lot, le dossier du lot étant src/plan/).
//   Les fichiers de public/agent/ sont servis à /agent/ par la route statique générique de src/app.ts.
import type {IncomingMessage, ServerResponse} from 'node:http';
import {loadGraph, type Graph} from './graph.ts';
import {createVerifier, type Verifier} from './humans.ts';
import {plan, why, rememberReasons, PlanError} from './plan.ts';
import {resolve} from './zones.ts';
import {isPlace, matchName} from './names.ts';
import {createOwnTrack, createRelated, createTrackDetails, createTrackSearch, type OwnTrack, type Related, type TrackDetails, type TrackLookup, type TrackSearch} from './tracks.ts';
import {createUnderstand, createZoneMapper, claudeMissing, claudeBin, warmClaude, probeClaude, type Understand, type ZoneMapper} from './understand.ts';
import {createFrozenPlans, frozenKey, isDemoTrip, isPitchTrip, createDemoTrip} from './figes.ts';
import {installGeminiSecours} from './gemini-secours.ts';

export type RouteReply = {status: number; data: unknown};

// mapZone : une zone inconnue est traduite par Claude en local puis le calcul reprend (trois fois au plus).
export function createPlanRoutes(options: {graph?: () => Graph; verify?: Verifier; mapZone?: ZoneMapper | null; own?: OwnTrack | null; search?: TrackSearch; related?: Related; tracks?: TrackLookup; details?: TrackDetails; frozen?: ReturnType<typeof createFrozenPlans>; demo?: ReturnType<typeof createDemoTrip>} = {}) {
  const graph = options.graph || (() => loadGraph());
  const frozen = options.frozen || createFrozenPlans(); // le voyage du pitch, identique sur toutes les machines (figes.ts)
  const demo = options.demo || createDemoTrip(); // la phrase de démo : la version validée par Nicolas (figes.ts)
  let verify = options.verify;
  let mapZone = options.mapZone;
  const own = options.own === undefined ? createOwnTrack() : options.own ?? undefined;
  const related = options.related || createRelated();
  let search = options.search;
  let details = options.details;
  return async (path: string, url: URL): Promise<RouteReply | null> => {
    if (!['/plan/api/plan', '/plan/api/why', '/plan/api/known', '/plan/api/track', '/plan/api/match', '/plan/api/tracks'].includes(path)) return null;
    if (path === '/plan/api/tracks') {
      // Le détail des titres d'un voyage (durée, pochette), gardé sur disque : la page ne les demande plus un par un.
      const ids = url.searchParams.getAll('id').map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 80);
      details ||= createTrackDetails();
      return {status: 200, data: {tracks: await details(ids)}};
    }
    let g: Graph;
    try { g = graph(); } catch { return {status: 503, data: {error: 'carte_absente'}}; }
    const q = url.searchParams;
    if (path === '/plan/api/known') {
      const zones = q.getAll('q').map((v) => v.trim().slice(0, 80)).slice(0, 6);
      return {status: 200, data: {known: zones.map((z) => Boolean(z && resolve(g, z)))}};
    }
    if (path === '/plan/api/track') {
      search ||= createTrackSearch({onMap: (id) => graph().byArtist.has(id)});
      const track = await search(String(q.get('q') || '').slice(0, 120), {explicit: q.get('explicit') === '1'});
      return track ? {status: 200, data: {track}} : {status: 404, data: {error: 'titre_inconnu'}};
    }
    if (path === '/plan/api/match') {
      const cut = (name: string) => String(q.get(name) || '').trim().slice(0, 80);
      return {status: 200, data: {match: matchName(cut('q'), g, {artist: cut('artist'), title: cut('title')})}};
    }
    if (path === '/plan/api/why') {
      const id = Number(q.get('id'));
      const text = Number.isSafeInteger(id) ? why(id, g) : '';
      return text ? {status: 200, data: {id, why: text}} : {status: 404, data: {error: 'titre_inconnu'}};
    }
    const list = (name: string) => q.getAll(name).map((v) => v.trim()).filter(Boolean).slice(0, 6);
    verify ||= createVerifier();
    if (mapZone === undefined) mapZone = process.env.AGENT_CLAUDE === '0' ? null : createZoneMapper({graph});
    const input = {from: q.get('from') || '', via: list('via'), to: q.get('to') || '', minutes: Number(q.get('minutes')) || undefined, avoid: list('avoid'), start: Number(q.get('start')) || undefined, end: Number(q.get('end')) || undefined};
    // La phrase de démo : le trajet figé, sinon le plus court chemin sans composition, gardé au premier calcul complet.
    // Toute phrase vers São Paulo (isPitchTrip) rend aussi ce trajet gardé, sans réseau ni modèle.
    if (isDemoTrip(input) || isPitchTrip(input)) {
      const kept = demo.get(g);
      if (kept) { rememberReasons(kept); return {status: 200, data: kept}; }
    }
    if (isDemoTrip(input)) {
      const result = await plan(input, {graph: g, verify, own, related, tracks: options.tracks, compose: false});
      demo.put(result);
      return {status: 200, data: result};
    }
    // Un voyage parti d'un titre n'est jamais figé : la clé ne dit pas le titre de départ.
    const key = input.start ? null : frozenKey(input);
    const kept = key ? frozen.get(key, g) : null;
    if (kept) { rememberReasons(kept); return {status: 200, data: kept}; }
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await plan(input, {graph: g, verify, own, related, tracks: options.tracks, compose: true});
        if (key) frozen.put(key, result);
        return {status: 200, data: result};
      } catch (error) {
        if (!(error instanceof PlanError)) throw error;
        const learned = error.message === 'zone_inconnue' && error.query && attempt < 3 && mapZone
          // Le départ n'est jamais deviné (hors ville connue) : l'agent demande « d'où on part ? ».
          && (error.query !== input.from || isPlace(error.query)) ? await mapZone(error.query) : null;
        if (!learned) return {status: 400, data: {error: error.message, ...(error.query ? {query: error.query} : {})}};
      }
    }
  };
}

// Point d'entrée du chargeur générique du lot carte (#6) : il importe chaque src/*/routes.ts et appelle serve().
// Renvoie true quand la requête a reçu sa réponse ici.
// Au démarrage du serveur : une ligne si Claude local manque (pas pendant les tests).
if (process.env.AGENT_CLAUDE !== '0' && !process.env.NODE_TEST_CONTEXT) claudeMissing(claudeBin());
// Filet général : tout appel Gemini refusé repart sur Claude local (gemini-secours.ts). Ce fichier est chargé avant
// src/voice/ (ordre alphabétique du chargeur) : le cerveau de la voix, qui garde son fetch à sa création, l'a déjà.
if (!process.env.NODE_TEST_CONTEXT) installGeminiSecours();
// Deux processus claude -p préchauffés (claude-reserve.ts) : 1 à 2 s par réponse au lieu de 2,5 à 5 s à froid.
if (process.env.AGENT_CLAUDE !== '0' && process.env.CLAUDE_RESERVE !== '0' && !process.env.NODE_TEST_CONTEXT) warmClaude();
// Une vraie question d'essai : « repli Claude : connecté » ou « NON CONNECTÉ » (le repli se coupe alors).
if (process.env.AGENT_CLAUDE !== '0' && !process.env.NODE_TEST_CONTEXT && !claudeMissing(claudeBin())) void probeClaude();
let handle: ReturnType<typeof createPlanRoutes> | undefined;
let understand: Understand | undefined;

// POST /plan/api/understand : réservé à la page de l'appli (même origine, JSON). AGENT_CLAUDE=0 le coupe.
export async function understandRoute(req: IncomingMessage, run: Understand | undefined): Promise<RouteReply> {
  const origin = req.headers.origin;
  if (origin && origin !== `http://${req.headers.host}`) return {status: 403, data: {error: 'origine_refusee'}};
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) return {status: 415, data: {error: 'json_attendu'}};
  if (!run || process.env.AGENT_CLAUDE === '0') return {status: 503, data: {error: 'claude_coupe'}};
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 4000) return {status: 413, data: {error: 'trop_long'}}; }
  let text = '';
  try { text = String(JSON.parse(body).text ?? ''); } catch { return {status: 400, data: {error: 'json_invalide'}}; }
  const intent = await run(text);
  return intent ? {status: 200, data: {intent, source: 'claude'}} : {status: 503, data: {error: 'claude_indisponible', ...(run.lastFailure ? {cause: run.lastFailure} : {})}};
}

export async function serve({path, url, req, res}: {path: string; url: URL; req: IncomingMessage; res: ServerResponse; root?: string}): Promise<boolean> {
  let reply: RouteReply | null;
  if (req.method === 'POST' && path === '/plan/api/understand') {
    understand ||= createUnderstand({graph: () => loadGraph()});
    reply = await understandRoute(req, understand);
  } else if (req.method === 'GET') {
    handle ||= createPlanRoutes();
    reply = await handle(path, url);
  } else return false;
  if (!reply) return false;
  res.statusCode = reply.status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(reply.data));
  return true;
}

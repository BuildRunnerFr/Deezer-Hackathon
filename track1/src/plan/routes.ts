// Routes du lot trajet, montées par le chargeur générique de src/app.ts (lot carte #6) via serve() en bas du fichier :
//   GET /plan/api/plan?from=&via=&via=&to=&minutes=&avoid=&end=  → le trajet (voir plan.ts ; end = titre d'arrivée)
//   GET /plan/api/why?id=<trackId>                         → { id, why }
// Préfixe /plan/ : convention du chargeur (un préfixe par lot, le dossier du lot étant src/plan/).
//   Les fichiers de public/agent/ sont servis à /agent/ par la route statique générique de src/app.ts.
import type {IncomingMessage, ServerResponse} from 'node:http';
import {loadGraph, type Graph} from './graph.ts';
import {createVerifier, type Verifier} from './humans.ts';
import {plan, why, PlanError} from './plan.ts';

export type RouteReply = {status: number; data: unknown};

export function createPlanRoutes(options: {graph?: () => Graph; verify?: Verifier} = {}) {
  const graph = options.graph || (() => loadGraph());
  let verify = options.verify;
  return async (path: string, url: URL): Promise<RouteReply | null> => {
    if (path !== '/plan/api/plan' && path !== '/plan/api/why') return null;
    let g: Graph;
    try { g = graph(); } catch { return {status: 503, data: {error: 'carte_absente'}}; }
    const q = url.searchParams;
    if (path === '/plan/api/why') {
      const id = Number(q.get('id'));
      const text = Number.isSafeInteger(id) ? why(id, g) : '';
      return text ? {status: 200, data: {id, why: text}} : {status: 404, data: {error: 'titre_inconnu'}};
    }
    const list = (name: string) => q.getAll(name).map((v) => v.trim()).filter(Boolean).slice(0, 6);
    try {
      verify ||= createVerifier();
      const result = await plan({from: q.get('from') || '', via: list('via'), to: q.get('to') || '', minutes: Number(q.get('minutes')) || undefined, avoid: list('avoid'), end: Number(q.get('end')) || undefined}, {graph: g, verify});
      return {status: 200, data: result};
    } catch (error) {
      if (error instanceof PlanError) return {status: 400, data: {error: error.message, ...(error.query ? {query: error.query} : {})}};
      throw error;
    }
  };
}

// Point d'entrée du chargeur générique du lot carte (#6) : il importe chaque src/*/routes.ts et appelle serve().
// Renvoie true quand la requête a reçu sa réponse ici.
let handle: ReturnType<typeof createPlanRoutes> | undefined;
export async function serve({path, url, req, res}: {path: string; url: URL; req: IncomingMessage; res: ServerResponse; root?: string}): Promise<boolean> {
  if (req.method !== 'GET') return false;
  handle ||= createPlanRoutes();
  const reply = await handle(path, url);
  if (!reply) return false;
  res.statusCode = reply.status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(reply.data));
  return true;
}

// Routes du lot trajet, montées par le chargeur générique de src/app.ts (lot carte #6) via serve() en bas du fichier :
//   GET /api/plan?from=&via=&via=&to=&minutes=&avoid=  → le trajet (voir plan.ts)
//   GET /api/why?id=<trackId>                         → { id, why }
//   GET /agent/<fichier>                               → les fichiers de public/agent/ (en attendant la route statique du lot carte)
import {existsSync, readFileSync} from 'node:fs';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {join} from 'node:path';
import {loadGraph, type Graph} from './graph.ts';
import {createVerifier, type Verifier} from './humans.ts';
import {plan, why, PlanError} from './plan.ts';

export type RouteReply = {status: number; data: unknown} | {status: number; file: string; type: string};

const TYPES: Record<string, string> = {
  js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', html: 'text/html; charset=utf-8', json: 'application/json; charset=utf-8',
};

export function createPlanRoutes(options: {root: string; graph?: () => Graph; verify?: Verifier}) {
  const graph = options.graph || (() => loadGraph());
  let verify = options.verify;
  return async (path: string, url: URL): Promise<RouteReply | null> => {
    if (path === '/agent' || path.startsWith('/agent/')) {
      const name = path === '/agent' || path === '/agent/' ? 'dev.html' : path.slice('/agent/'.length);
      const m = /^[a-z0-9][a-z0-9.-]*\.(js|css|html|json)$/.exec(name);
      const file = m && !name.includes('..') ? join(options.root, 'public/agent', name) : '';
      if (!m || !existsSync(file)) return {status: 404, data: {error: 'not_found'}};
      return {status: 200, file, type: TYPES[m[1]]};
    }
    if (path !== '/api/plan' && path !== '/api/why') return null;
    let g: Graph;
    try { g = graph(); } catch { return {status: 503, data: {error: 'carte_absente'}}; }
    const q = url.searchParams;
    if (path === '/api/why') {
      const id = Number(q.get('id'));
      const text = Number.isSafeInteger(id) ? why(id, g) : '';
      return text ? {status: 200, data: {id, why: text}} : {status: 404, data: {error: 'titre_inconnu'}};
    }
    const list = (name: string) => q.getAll(name).map((v) => v.trim()).filter(Boolean).slice(0, 6);
    try {
      verify ||= createVerifier();
      const result = await plan({from: q.get('from') || '', via: list('via'), to: q.get('to') || '', minutes: Number(q.get('minutes')) || undefined, avoid: list('avoid')}, {graph: g, verify});
      return {status: 200, data: result};
    } catch (error) {
      if (error instanceof PlanError) return {status: 400, data: {error: error.message, ...(error.query ? {query: error.query} : {})}};
      throw error;
    }
  };
}

// Point d'entrée du chargeur générique du lot carte (#6) : il importe chaque src/*/routes.ts et appelle serve().
// Renvoie true quand la requête a reçu sa réponse ici.
let mounted: {root: string; handle: ReturnType<typeof createPlanRoutes>} | undefined;
export async function serve({path, url, req, res, root}: {path: string; url: URL; req: IncomingMessage; res: ServerResponse; root: string}): Promise<boolean> {
  if (req.method !== 'GET') return false;
  if (mounted?.root !== root) mounted = {root, handle: createPlanRoutes({root})};
  const reply = await mounted.handle(path, url);
  if (!reply) return false;
  res.statusCode = reply.status;
  if ('file' in reply) { res.setHeader('Content-Type', reply.type); res.end(readFileSync(reply.file)); }
  else { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(reply.data)); }
  return true;
}

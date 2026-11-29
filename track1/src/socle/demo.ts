// Drapeau de la version de démo du pitch, commun à tous les lots.
// DEMO_PITCH=1 dans l'environnement du serveur l'autorise ; absent ou toute autre valeur, rien ne change.
// Le mode est par adresse : seule la page ouverte à /socIe/ (un i majuscule) est en démo, /socle/ reste la vraie appli
// (js/demo.js du socle, alias servi par app.ts). Ses fetch
// vers le serveur portent l'en-tête X-Pitch: 1 ; une requête hors fetch (audio, EventSource, WebSocket) ajoute pitch=1
// à son adresse. Côté serveur, un lot teste isDemoRequest(process.env, req).
import type {IncomingMessage} from 'node:http';

type Env = Record<string, string | undefined> | null | undefined;
/** Une requête de Node (IncomingMessage : en-têtes en objet, url relative) ou de type fetch (Request : headers.get, url absolue). */
export type DemoRequest = Pick<IncomingMessage, 'headers' | 'url'> | {headers: {get(name: string): string | null}; url?: string} | null | undefined;

/** Le serveur autorise-t-il la version de démo (DEMO_PITCH=1) ? Ne dit rien de l'onglet : voir isDemoRequest. */
export const isDemo = (env?: Env): boolean => env?.DEMO_PITCH === '1';

/** Vrai seulement si DEMO_PITCH=1 ET la requête vient d'un onglet en démo (en-tête x-pitch: 1 ou paramètre pitch=1). */
export function isDemoRequest(env: Env, req: DemoRequest): boolean {
  if (!isDemo(env) || !req) return false;
  const h = req.headers as any;
  const raw = typeof h?.get === 'function' ? h.get('x-pitch') : h?.['x-pitch'];
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (typeof header === 'string' && header.trim() === '1') return true;
  try {return new URL(req.url || '/', 'http://localhost').searchParams.get('pitch') === '1';} catch {return false;}
}

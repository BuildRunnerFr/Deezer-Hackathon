// Montage du lot « voix » (#15) par le chargeur générique de src/app.ts : il appelle serve() pour chaque requête
// hors des routes de base. On ne prend que /voice/…, /api/voice/… et /api/fiche/… (voir voice.ts).
import type {IncomingMessage, ServerResponse} from 'node:http';
import {createVoiceFromEnv, type Voice} from './voice.ts';

let voice: Promise<Voice> | undefined;

export async function serve({req, res}: {path: string; url: URL; req: IncomingMessage; res: ServerResponse; root?: string}): Promise<boolean> {
  voice ||= createVoiceFromEnv();
  return (await voice).handleRequest(req, res);
}

// Hôtes de flux audio de Deezer relayés par /api/media. Deezer sert certains morceaux depuis f-cdnt-stream.dzcdn.net
// en plus de cdnt-stream.dzcdn.net : sans relais, le navigateur va chercher le MP3 en direct, le CORS le bloque et le
// titre retombe en extrait de 30 s. La règle reste étroite : https, port par défaut, et un seul préfixe court
// (« f- », « e- ») devant cdnt-stream.dzcdn.net. Aucun autre hôte de dzcdn.net.
import {validMedia} from '../media.ts';

export const STREAM_HOST = /^(?:[a-z0-9]{1,8}-)?cdnt-stream\.dzcdn\.net$/;
const CANONICAL = 'cdnt-stream.dzcdn.net';

/** Hôte de flux accepté (protocole https, sans port explicite). */
export function streamHost(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.port && STREAM_HOST.test(u.hostname);
  } catch {return false;}
}

/**
 * Mêmes contrôles que validMedia (chemin /media/…mp3, seul paramètre hdnea, ni identifiants ni fragment, plage valide),
 * sur l'un des hôtes de flux : l'adresse est jugée par validMedia après remise sur l'hôte canonique.
 */
export function validStreamMedia(url: unknown, range: unknown = ''): url is string {
  if (!streamHost(url)) return false;
  const u = new URL(url as string);
  u.hostname = CANONICAL;
  return validMedia(u.href, range);
}

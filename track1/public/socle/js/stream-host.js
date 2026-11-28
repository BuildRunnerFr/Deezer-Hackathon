// Hôtes de flux audio de Deezer que le lecteur complet relaie par /api/media (même règle que src/socle/media-host.ts).
// Deezer sert certains morceaux depuis f-cdnt-stream.dzcdn.net en plus de cdnt-stream.dzcdn.net : sans relais, le
// navigateur irait chercher le MP3 en direct, le CORS le bloquerait et le titre retomberait en extrait de 30 s.
export const STREAM_HOST = /^(?:[a-z0-9]{1,8}-)?cdnt-stream\.dzcdn\.net$/;

/** Adresse d'un MP3 à relayer : https, port par défaut, hôte de flux, chemin /media/. */
export function isStreamMedia(url) {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.port && STREAM_HOST.test(u.hostname) && u.pathname.startsWith('/media/');
  } catch { return false; }
}

// Détails d'un titre + téléchargement immédiat de l'extrait (URL signée, 15 min).
import fs from 'node:fs';
import { dz, download, pool } from './dz.mjs';
const PUB = new URL('../public/', import.meta.url).pathname;
export async function getTrack(id, { preview = true } = {}) {
  const dest = `${PUB}previews/${id}.mp3`;
  const needDl = preview && !(fs.existsSync(dest) && fs.statSync(dest).size > 1000);
  const t = await dz(`/track/${id}`, { cache: !needDl });
  if (!t) return null;
  if (needDl && t.preview) await download(t.preview, dest);
  const cover = `${PUB}covers/${t.album.id}.jpg`; if (!fs.existsSync(cover)) await download(t.album.cover_medium, cover);
  const big = `${PUB}covers-big/${t.album.id}.jpg`; if (!fs.existsSync(big)) await download(t.album.cover_big, big);
  return { id: t.id, title: t.title_short, artist: t.artist.name, artistId: t.artist.id, album: t.album.id, albumTitle: t.album.title, dur: t.duration, bpm: t.bpm, gain: t.gain, rank: t.rank, release: t.release_date, contributors: (t.contributors || []).map(c => c.name) };
}
export async function getTracks(ids, opts) { return pool(ids, 3, id => getTrack(id, opts)); }

// Étape 3 : titre phare et pochette de chaque artiste de la carte.
// Lit data/map/cache/layout.json, écrit data/map/cache/layout-tops.json et data/map/covers/<album>.jpg.
import path from 'node:path';
import { DATA, dz, download, pool, readJson, writeJson } from './dz.mjs';

const L = readJson('cache/layout.json');
let done = 0;
const tops = await pool(L.nodes, 4, async (n) => {
  const j = await dz(`/artist/${n.id}/top?limit=3`);
  if (++done % 500 === 0) console.log('titres phares', done, '/', L.nodes.length);
  return (j?.data || []).filter((t) => t.readable !== false).map((t) => ({
    id: t.id, title: t.title_short, rank: t.rank, album: t.album.id, cover: t.album.cover_medium,
  }));
});
L.nodes.forEach((n, i) => { n.tracks = tops[i]; });
// Un artiste de la démo garde comme titre phare le titre que joue la démo (seeds.mjs, DEMO_TRACKS).
const demo = readJson('cache/demo.json', {});
for (const n of L.nodes) {
  const tid = demo[n.id]?.[0];
  if (!tid || n.tracks[0]?.id === tid) continue;
  const t = await dz(`/track/${tid}`);
  if (t?.id) n.tracks = [{ id: t.id, title: t.title_short, rank: t.rank, album: t.album.id, cover: t.album.cover_medium },
    ...n.tracks.filter((x) => x.id !== t.id)];
}
writeJson('cache/layout-tops.json', L);

const albums = new Map();
for (const n of L.nodes) if (n.tracks[0]) albums.set(n.tracks[0].album, n.tracks[0].cover);
console.log('pochettes', albums.size);
let k = 0;
await pool([...albums], 8, async ([id, url]) => {
  if (url) await download(url, path.join(DATA, 'covers', `${id}.jpg`));
  if (++k % 1000 === 0) console.log('téléchargées', k);
});

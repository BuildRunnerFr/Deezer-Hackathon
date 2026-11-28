// Étape 3 : titre phare + pochette de chaque artiste de la carte.
import fs from 'node:fs';
import { dz, download, pool } from './dz.mjs';
const L = JSON.parse(fs.readFileSync(new URL('../cache/layout.json', import.meta.url)));
const PUB = new URL('../public/', import.meta.url).pathname;
let done = 0;
const tops = await pool(L.nodes, 4, async n => {
  const j = await dz(`/artist/${n.id}/top?limit=3`);
  if (++done % 250 === 0) console.log('top', done);
  const ts = (j?.data || []).filter(t => t.readable !== false);
  return ts.map(t => ({ id: t.id, title: t.title_short, dur: t.duration, rank: t.rank, album: t.album.id, albumTitle: t.album.title, cover: t.album.cover_medium, coverBig: t.album.cover_big, artist: t.artist.name, artistId: t.artist.id, explicit: t.explicit_lyrics }));
});
L.nodes.forEach((n, i) => { n.tracks = tops[i]; });
fs.writeFileSync(new URL('../cache/layout-tops.json', import.meta.url), JSON.stringify(L));
const albums = new Map(); for (const n of L.nodes) if (n.tracks[0]) albums.set(n.tracks[0].album, n.tracks[0].cover);
console.log('pochettes', albums.size);
let k = 0;
await pool([...albums], 8, async ([id, url]) => { if (url) await download(url, `${PUB}covers/${id}.jpg`); if (++k % 500 === 0) console.log('dl', k); });
console.log('fini');

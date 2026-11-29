// Étape 4 : données compactes de la carte pour le rendu (public/data/map.json).
import fs from 'node:fs';
const L = JSON.parse(fs.readFileSync(new URL('../cache/layout-tops.json', import.meta.url)));
const PUB = new URL('../public/', import.meta.url).pathname;
const nodes = L.nodes.map(n => {
  const t = n.tracks?.[0];
  const has = t && fs.existsSync(`${PUB}covers/${t.album}.jpg`);
  return { id: n.id, n: n.name, x: n.x, y: n.y, g: n.g, s: n.sub, f: n.fans || 0, seed: n.seed ? 1 : 0, c: has ? t.album : 0, t: t ? t.title : '', tid: t ? t.id : 0, rk: t ? t.rank : 0 };
});
// fans manquants pour les graines : estimer depuis le rang du titre
for (const n of nodes) if (!n.f) n.f = Math.round((n.rk || 100000) * 2);
fs.writeFileSync(`${PUB}data/map.json`, JSON.stringify({ genres: L.genres, continents: L.continents, districts: L.districts, nodes, links: L.links }));
console.log('map.json', nodes.length, 'avec pochette', nodes.filter(n => n.c).length);

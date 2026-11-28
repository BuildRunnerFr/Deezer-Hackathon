// Étape 4 : la carte compacte que lit le navigateur, data/map/map.json.
// Format : { genres, continents, districts, nodes: [{ id, n, x, y, g, s, f, seed, c, t, tid, rk }], links: [[i, j]] }
// n = nom, g = index du genre, s = sous-genre, f = fans, c = album de la pochette (0 sans pochette), t / tid / rk = titre phare.
// near (facultatif) : paires d'artistes voisins par les données d'écoute du dataset (embeddings), à part des liens Deezer.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, readJson, writeJson } from './dz.mjs';

const L = readJson('cache/layout-tops.json');
const nodes = L.nodes.map((n) => {
  const t = n.tracks?.[0];
  const has = t && fs.existsSync(path.join(DATA, 'covers', `${t.album}.jpg`));
  return { id: n.id, n: n.name, x: n.x, y: n.y, g: n.g, s: n.sub, f: n.fans || 0, seed: n.seed ? 1 : 0, c: has ? t.album : 0, t: t ? t.title : '', tid: t ? t.id : 0, rk: t ? t.rank : 0 };
});
// fans manquants (graines venues des radios) : estimés depuis le rang du titre phare
for (const n of nodes) if (!n.f) n.f = Math.round((n.rk || 100000) * 2);
writeJson('map.json', { genres: L.genres, continents: L.continents, districts: L.districts, nodes, links: L.links, near: L.near || [] });
console.log('map.json', nodes.length, 'artistes,', L.links.length, 'liens,', nodes.filter((n) => n.c).length, 'avec pochette');

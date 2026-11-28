// Étape 1 : graphe d'artistes réel.
// Graines = artistes des radios de genre Deezer (/radio/{id}/tracks) + quelques artistes cherchés.
// Voisins = /artist/{id}/related. (/genre/{id}/artists renvoie le même top France pour tous les genres.)
import fs from 'node:fs';
import { dz, pool } from './dz.mjs';
const RADIOS = [
  ['Pop', 37151, 'Hits'], ['Pop', 30771, 'Indie'], ['Pop', 38305, 'Années 80'],
  ['Rap', 39021, 'Rap français'], ['Rap', 31021, 'Rap US'], ['Rap', 40622, 'Grime'],
  ['Rock', 37765, 'Classiques du rock'], ['Rock', 38435, 'Pause acoustique'], ['Alternative', 30781, 'Alternative'],
  ['Dance', 36891, 'Deep House'], ['Dance', 648, 'EDM'],
  ['Electro', 30851, 'Techno'], ['Electro', 38215, 'Dubstep'], ['Electro', 37635, 'Electro Swing'], ['Electro', 30621, 'Electronic'],
  ['R&B', 30881, 'R&B'], ['R&B', 38445, 'Motown'],
  ['Soul & Funk', 30831, 'Funk'], ['Soul & Funk', 30841, 'Disco'], ['Soul & Funk', 30861, 'Soul'],
  ['Folk', 42262, 'Folk'], ['Country', 42282, 'Country'], ['Blues', 30921, 'Blues'],
  ['Reggae', 31091, 'Reggae'], ['Reggae', 31121, 'Ska'],
  ['Jazz', 31031, 'Jazz'], ['Jazz', 31051, 'Jazz vocal'],
  ['Chanson française', 38395, 'Chanson française'], ['Chanson française', 38405, 'Nouvelle scène'], ['Chanson française', 42522, 'Variété française'],
  ['Classique', 30661, 'Classique'], ['Classique', 37061, 'Opéra'], ['Films', 30701, 'Musiques de films'],
  ['Metal', 30901, 'Metal'],
  ['Latino', 30941, 'Reggaeton'], ['Latino', 37051, 'Salsa'], ['Latino', 39101, 'Bossa Nova'], ['Latino', 37041, 'Tango'],
];
const EXTRA = [['Afro', 'Afro', ['Burna Boy', 'Wizkid', 'Tems', 'Fally Ipupa', 'Angélique Kidjo', 'Fela Kuti', 'Amadou & Mariam', 'Rema']],
  ['Ambient', 'Néo-classique', ['Nils Frahm', 'Ólafur Arnalds', 'Max Richter', 'Brian Eno', 'Ludovico Einaudi', 'Hania Rani']],
  ['K-pop', 'K-pop', ['BTS', 'BLACKPINK', 'NewJeans', 'Stray Kids', 'TWICE']]];
const nodes = new Map(); const edges = [];
function addSeed(a, genre, sub, w) {
  const cur = nodes.get(a.id);
  if (!cur) nodes.set(a.id, { id: a.id, name: a.name, pic: a.picture_medium, seed: true, votes: { [genre + '|' + sub]: w } });
  else { cur.seed = true; cur.votes ??= {}; cur.votes[genre + '|' + sub] = (cur.votes[genre + '|' + sub] || 0) + w; }
}
for (const [genre, rid, sub] of RADIOS) {
  const j = await dz(`/radio/${rid}/tracks?limit=100`);
  const freq = new Map();
  for (const t of j.data) { const a = t.artist; const f = freq.get(a.id) || { a, n: 0 }; f.n++; freq.set(a.id, f); }
  const top = [...freq.values()].sort((x, y) => y.n - x.n).slice(0, 28);
  for (const { a, n } of top) addSeed(a, genre, sub, n);
  console.log(sub, j.data.length, top.length);
}
for (const [genre, sub, names] of EXTRA) for (const q of names) {
  const j = await dz(`/search/artist?q=${encodeURIComponent(q)}&limit=1`);
  if (j?.data?.[0]) addSeed(j.data[0], genre, sub, 3);
}
const seeds = [...nodes.values()];
console.log('graines', seeds.length);
await pool(seeds, 4, async s => {
  const j = await dz(`/artist/${s.id}/related?limit=20`);
  if (!j) return;
  for (const a of j.data) {
    if (!nodes.has(a.id)) nodes.set(a.id, { id: a.id, name: a.name, pic: a.picture_medium, fans: a.nb_fan });
    else nodes.get(a.id).fans ??= a.nb_fan;
    edges.push([s.id, a.id]);
  }
});
console.log('noeuds', nodes.size, 'arêtes', edges.length);
fs.writeFileSync(new URL('../cache/graph-raw.json', import.meta.url), JSON.stringify({ nodes: [...nodes.values()], edges }));

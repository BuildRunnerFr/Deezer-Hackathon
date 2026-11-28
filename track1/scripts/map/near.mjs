// Voisins par les données d'écoute : les embeddings du dataset (un vecteur par titre, lot embeddings #14)
// rapprochent sur la carte les artistes dont les titres phares s'écoutent ensemble, même sans lien « similaire ».
// Fichier lu : data/embeddings/vectors.json à la racine du dépôt (jamais commité), ou EMBEDDINGS_FILE.
// Format (couture du lot embeddings) : { "version": 1, "dim": 128, "vectors": { "<deezerTrackId>": [0.12, ...] } }
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './dz.mjs';

export const vectorsFile = () => process.env.EMBEDDINGS_FILE || path.join(DATA, '..', 'embeddings', 'vectors.json');

/** Lit les vecteurs, ou renvoie null si le fichier n'existe pas encore. */
export function readVectors(file = vectorsFile()) {
  if (!fs.existsSync(file)) return null;
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  return new Map(Object.entries(json.vectors || {}).map(([id, v]) => [Number(id), v]));
}

/**
 * Paires de voisins par le cosinus de leurs vecteurs. items = [{ key, vector }] ; chaque élément garde au plus
 * k voisins de score au moins minScore. Renvoie [[keyA, keyB, score]] sans doublon (keyA < keyB), score décroissant.
 */
export function nearestPairs(items, k = 3, minScore = 0.5) {
  const unit = items.map(({ key, vector }) => {
    const norm = Math.hypot(...vector) || 1;
    return { key, v: Float64Array.from(vector, (x) => x / norm) };
  });
  const pairs = new Map();
  for (let i = 0; i < unit.length; i++) {
    const best = [];
    for (let j = 0; j < unit.length; j++) {
      if (i === j) continue;
      let dot = 0;
      const a = unit[i].v, b = unit[j].v;
      for (let d = 0; d < a.length; d++) dot += a[d] * b[d];
      if (dot < minScore) continue;
      if (best.length < k) best.push([j, dot]);
      else if (dot > best[best.length - 1][1]) best[best.length - 1] = [j, dot];
      else continue;
      best.sort((x, y) => y[1] - x[1]);
    }
    for (const [j, score] of best) {
      const [a, b] = unit[i].key < unit[j].key ? [unit[i].key, unit[j].key] : [unit[j].key, unit[i].key];
      const id = a + '-' + b;
      if (!pairs.has(id) || pairs.get(id)[2] < score) pairs.set(id, [a, b, score]);
    }
  }
  return [...pairs.values()].sort((x, y) => y[2] - x[2]);
}

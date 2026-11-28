// Les embeddings du dataset (lot #14) : un vecteur de nombres qui résume chaque titre. Deux titres proches ont des
// vecteurs qui pointent dans la même direction ; on mesure cette proximité par le cosinus (1 = identiques, 0 = sans lien).
//
// Couture avec le lot collectif (#7) : trois fonctions aux signatures fixes, identifiants de l'API publique Deezer.
// Les vecteurs viennent de `data/embeddings/vectors.json` à la racine du dépôt (jamais commité), au format
//   { "version": 1, "dim": <taille>, "vectors": { "<deezerTrackId>": [<dim nombres déjà déquantifiés>] } }
// Le chemin se surcharge par la variable d'environnement EMBEDDINGS_FILE (tests).
// Sans fichier, le module est « vide » : has → false, neighbors → [], similarity → matrice de null.
import {existsSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

type Store = {dim: number; unit: Map<number, Float64Array>};

const DEFAULT_FILE = fileURLToPath(new URL('../../../data/embeddings/vectors.json', import.meta.url));
const EMPTY: Store = {dim: 0, unit: new Map()};
let cache: {file: string; store: Store} | null = null;

function filePath(): string {
  return process.env.EMBEDDINGS_FILE || DEFAULT_FILE;
}

/** Lit le fichier de vecteurs (une fois par chemin) et normalise chaque vecteur : le cosinus devient un produit scalaire. */
function load(): Store {
  const file = filePath();
  if (cache?.file === file) return cache.store;
  let store = EMPTY;
  if (existsSync(file)) {
    const data = JSON.parse(readFileSync(file, 'utf8')) as {version?: unknown; dim?: unknown; vectors?: unknown};
    if (data?.version !== 1 || typeof data.dim !== 'number' || !data.vectors || typeof data.vectors !== 'object') {
      throw new Error(`embeddings illisibles (${file}) : { version: 1, dim, vectors } attendu`);
    }
    const dim = data.dim;
    const unit = new Map<number, Float64Array>();
    for (const [key, raw] of Object.entries(data.vectors as Record<string, unknown>)) {
      const id = Number(key);
      if (!Number.isSafeInteger(id) || !Array.isArray(raw) || raw.length !== dim) continue;
      const v = Float64Array.from(raw as number[]);
      const norm = Math.hypot(...v);
      if (!Number.isFinite(norm) || norm === 0) continue;
      for (let i = 0; i < dim; i++) v[i] /= norm;
      unit.set(id, v);
    }
    store = {dim, unit};
  }
  cache = {file, store};
  return store;
}

function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Les titres connus du dataset (pour savoir si un son ajouté a un vecteur). */
export function has(trackId: number): boolean {
  return load().unit.has(trackId);
}

/** Les k titres les plus proches de l'ensemble donné (moyenne des vecteurs), hors titres donnés, classés. */
export async function neighbors(trackIds: number[], k: number): Promise<{trackId: number; score: number}[]> {
  const {dim, unit} = load();
  const known = trackIds.map((id) => unit.get(id)).filter((v): v is Float64Array => !!v);
  if (known.length === 0 || k <= 0) return [];
  const centre = new Float64Array(dim);
  for (const v of known) for (let i = 0; i < dim; i++) centre[i] += v[i];
  const norm = Math.hypot(...centre);
  if (norm === 0) return [];
  for (let i = 0; i < dim; i++) centre[i] /= norm;
  const exclude = new Set(trackIds);
  const scored: {trackId: number; score: number}[] = [];
  for (const [trackId, v] of unit) if (!exclude.has(trackId)) scored.push({trackId, score: dot(centre, v)});
  scored.sort((x, y) => y.score - x.score || x.trackId - y.trackId);
  return scored.slice(0, k);
}

/** Cosinus entre deux listes de titres : lignes = a, colonnes = b. null si un titre n'a pas de vecteur. */
export async function similarity(a: number[], b: number[]): Promise<(number | null)[][]> {
  const {unit} = load();
  return a.map((x) => {
    const va = unit.get(x);
    return b.map((y) => {
      const vb = unit.get(y);
      return va && vb ? dot(va, vb) : null;
    });
  });
}

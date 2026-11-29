// Le réglage à l'écoute des ponts de la soirée (maquette 6, « l'alchimie ») : un mot ajouté (« cuivres ») fait
// pencher la playlist, un titre retiré ne revient pas et ses sosies reculent. Les candidats restent ceux de Deezer :
// on ne fait que reclasser les premiers titres du trackMix de chaque paire.
//
// Score d'un candidat, sur des vecteurs CLAP centrés sur la moyenne du vivier (les écarts entre titres ressortent) :
//   moyenne des cosinus avec les sons de la paire
//   − 0,7 × cosinus avec le titre retiré le plus proche
//   + μ × somme des scores z des mots (cosinus mot-titre ramené en score z sur le vivier)
//   + un petit avantage au rang dans le trackMix, pour garder le jugement de Deezer.
// Un titre sans vecteur garde sa place dans l'ordre de Deezer ; les autres se reclassent entre eux.
import type {Track} from './types.ts';

export const PAIR_CANDIDATES = 20; // titres du trackMix d'une paire mis en concurrence
export const REMOVED_WEIGHT = 0.7;
/**
 * μ, réglé le 28 nov. sur le scénario MC Menor JP / Stan Getz / Central Cee + « cuivres » de Bia (vivier réel :
 * extraits Deezer, vecteurs CLAP ; trackMix simulé par les radios d'artistes publiques, faute de session).
 * Le terme du mot pèse μ × z : à 0,25, un titre à z = 2 gagne 0,5 et passe devant tout candidat neutre, sans
 * sortir du mix de la paire ; un titre à z = 1 gagne 0,25, à peu près l'écart entre le 1er et le 17e de Deezer.
 * Mesuré : de 0,05 à 0,35, le titre le plus cuivré du mix (Chet Baker, z = 3,4) entre dans les ponts et les autres
 * restent ceux de Deezer ; à 0 il n'entre pas. On prend 0,25 pour garder de la marge quand le mix a des cuivres
 * moins marqués (z vers 1,5).
 */
export const WORD_WEIGHT = 0.25;
export const RANK_WEIGHT = 0.3; // le premier du trackMix gagne 0,3, le dernier candidat 0 : le jugement de Deezer départage
export const WORD_MENTION_Z = 1; // au-dessus, le pont dit « avec des cuivres, comme l'a demandé Bia »

/** Les vecteurs du vivier prêts à comparer. */
export type Listening = {
  /** Le vecteur centré et normalisé d'un titre, s'il en a un. */
  vector(id: number): number[] | undefined;
  /** Le score z du mot pour ce titre, sur le vivier ; undefined si le titre ou le mot n'a pas de vecteur. */
  wordZ(word: string, id: number): number | undefined;
  /** Le cosinus brut du mot avec ce titre (proximité absolue, pas relative au vivier) ; undefined sans vecteur. */
  wordCos(word: string, id: number): number | undefined;
  /** Les mots dont le vecteur est connu. */
  words: string[];
};

/**
 * Prépare le vivier : centre les vecteurs des titres sur leur moyenne, et ramène le cosinus de chaque mot avec
 * chaque titre (sur les vecteurs bruts, comme la maquette) en score z sur le vivier.
 */
export function buildListening(tracks: Map<number, number[]>, words: Map<string, number[]>, center?: number[]): Listening {
  const ids = [...tracks.keys()];
  const dim = ids.length ? tracks.get(ids[0])!.length : 0;
  const same = ids.filter((id) => tracks.get(id)!.length === dim);
  // Le centre : la moyenne des titres, ou celui que l'appelant donne (l'alchimie équilibre ses voisinages).
  const mean = center?.length === dim ? center : new Array(dim).fill(0);
  if (mean !== center) for (const id of same) tracks.get(id)!.forEach((v, i) => (mean[i] += v / same.length));
  const centered = new Map<number, number[]>();
  // Moins de deux titres : le centrage effacerait tout, on garde les vecteurs bruts.
  for (const id of same) centered.set(id, normalize(same.length >= 2 ? tracks.get(id)!.map((v, i) => v - mean[i]) : tracks.get(id)!));

  const z = new Map<string, Map<number, number>>();
  const cos = new Map<string, Map<number, number>>();
  for (const [w, wv] of words) {
    if (wv.length !== dim || !same.length) continue;
    const raw = same.map((id) => dot(tracks.get(id)!, wv));
    cos.set(w, new Map(same.map((id, i) => [id, raw[i]])));
    const m = raw.reduce((a, b) => a + b, 0) / raw.length;
    const sd = Math.sqrt(raw.reduce((a, b) => a + (b - m) ** 2, 0) / raw.length);
    z.set(w, new Map(same.map((id, i) => [id, sd > 1e-9 ? (raw[i] - m) / sd : 0])));
  }
  return {vector: (id) => centered.get(id), wordZ: (w, id) => z.get(w)?.get(id), wordCos: (w, id) => cos.get(w)?.get(id), words: [...z.keys()]};
}

export type RankContext = {
  seedIds: number[]; // les sons de la paire
  removedIds: number[]; // les titres retirés par la salle
  words: string[]; // les mots de la salle, chacun une fois (deux personnes qui mettent « cuivres » ne doublent pas le poids)
  wordWeight?: number; // μ, WORD_WEIGHT par défaut (les essais de réglage le font varier)
  rankWeight?: number; // poids du rang, RANK_WEIGHT par défaut (0 pour un vivier sans ordre, l'alchimie)
};

/** Le score d'un candidat de rang `rank` parmi `n`, ou null s'il n'a pas de vecteur. */
export function scoreCandidate(l: Listening, id: number, rank: number, n: number, ctx: RankContext): number | null {
  const v = l.vector(id);
  if (!v) return null;
  const seeds = ctx.seedIds.map((s) => l.vector(s)).filter((x) => x !== undefined);
  let score = seeds.length ? seeds.reduce((s, x) => s + dot(v, x), 0) / seeds.length : 0;
  const removed = ctx.removedIds.map((r) => l.vector(r)).filter((x) => x !== undefined);
  if (removed.length) score -= REMOVED_WEIGHT * Math.max(...removed.map((x) => dot(v, x)));
  for (const w of ctx.words) score += (ctx.wordWeight ?? WORD_WEIGHT) * (l.wordZ(w, id) ?? 0);
  return score + (ctx.rankWeight ?? RANK_WEIGHT) * (1 - rank / Math.max(1, n - 1));
}

/**
 * Reclasse les candidats d'une paire (dans l'ordre de Deezer). Les titres avec vecteur se reclassent entre eux sur les
 * places qu'ils occupaient ; un titre sans vecteur reste à sa place.
 */
export function rerank(candidates: Track[], l: Listening, ctx: RankContext): Track[] {
  const scores = candidates.map((t, i) => scoreCandidate(l, t.id, i, candidates.length, ctx));
  const slots = candidates.map((_, i) => i).filter((i) => scores[i] !== null);
  const sorted = [...slots].sort((a, b) => scores[b]! - scores[a]! || a - b);
  const out = [...candidates];
  slots.forEach((slot, k) => (out[slot] = candidates[sorted[k]]));
  return out;
}

export function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function normalize(v: number[]): number[] {
  const n = Math.hypot(...v);
  return n > 1e-12 ? v.map((x) => x / n) : v;
}

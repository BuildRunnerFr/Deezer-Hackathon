// Le creuset de la soirée (maquette 6, « l'alchimie ») : chaque pote glisse un son, la salle peut en retirer un
// (« − moins ») et ajouter un mot (« + cuivres ») ; le mélange se recompose à l'oreille, avec les embeddings CLAP.
//
// 1. Le vivier (les candidats) :
//    - trackMix sur TOUS les ingrédients à la fois (clé = identifiants triés, même cache que les paires,
//      data/room/trackmix.json) : envoyé par la page, en cache, ou demandé par le serveur avec le jeton de l'équipe ;
//    - toujours, pour marcher sans session : les titres phares des artistes similaires de chaque ingrédient et de
//      chaque retiré (API publique, catalogue en cache) ; un artiste sans similaire (MC Menor JP) prend sa radio ;
//    - plus tard, les voisins du dataset (lot #14) par l'interface NeighborIndex, sans rien changer d'autre.
// 2. Le score, celui de kickoff/maquettes/remotion/scripts/alchemy.mjs, sur les vecteurs CLAP centrés sur la moyenne
//    du vivier (tuning.ts) : moyenne des proximités avec les sons de chaque pote − 0,7 × proximité avec le retiré le
//    plus proche + μ × somme des scores z des mots. Chaque proximité est ramenée en score z sur les candidats, comme le
//    mot dans la maquette : sans cela, un pote dont le son tombe au centre du vivier ne pèse rien. Un titre par
//    artiste ; ni ingrédient, ni retiré, ni artiste d'un retiré ou d'un ingrédient (comme la maquette : le mélange fait
//    découvrir). Choix un par un, avec un bonus pour le pote le moins servi : le mélange doit plaire à tout le monde.
// 3. Les étiquettes : la part de chaque pote (shareA de prepare-demo6.mjs, généralisé à N potes), ou le mot qui a fait
//    monter le titre (« cuivres ++ » au-dessus de z = 1,5, « cuivres + » au-dessus de 0,3).
// Sans vecteurs (CLAP éteint, ou trop lent : 25 s au plus), le mélange suit l'ordre du vivier (« deezer-order ») et
// les phrases ne prétendent aucune écoute.
import type {AlchemyItem, AlchemyResponse, AlchemyTag, AudioSpace, Catalog, Member, Seed, Track} from './types.ts';
import type {JsonStore} from './store.ts';
import type {Team} from './team.ts';
import type {TunedWord} from './pairs.ts';
import {REMOVED_WEIGHT, buildListening, dot, type Listening} from './tuning.ts';
import {askedSentence, normalize, quoted} from './words.ts';
import {frozenMixKey, type FrozenMixes} from './figes.ts';

export const ALCHEMY = {
  size: 6,
  related: 10, // artistes similaires par ingrédient ou retiré
  perArtist: 3, // titres phares par artiste similaire
  radio: 15, // titres de la radio pour un artiste sans similaire
  mixLimit: 40, // titres de trackMix gardés
  /**
   * Réglages du 28 nov., sur MC Menor JP (Moi) + Stan Getz (Bia) + Central Cee (Caio) puis « cuivres » de Bia
   * (vivier réel sans session, ~100 titres, vecteurs CLAP). Les termes du score sont en scores z sur les candidats
   * (voir byEar) : sur des cosinus bruts, le jazz de Bia, au centre de ce vivier, n'avait aucun titre.
   * μ (le mot) : à 0,25, « cuivres » ne fait entrer aucun titre ; à 0,5, deux titres de plus portent « cuivres »
   * (Dizzy Gillespie entre, un remix de funk passe « cuivres + ») et le funk et la drill gardent trois titres ; à 0,7,
   * le résultat est le même, sans gain visible.
   */
  wordWeight: 0.5,
  /** Équité : bonus = poids × score z du titre pour le pote le moins servi. À 0,4, Bia a son titre dès qu'elle arrive. */
  fairWeight: 0.4,
  /**
   * Un titre dont le cosinus centré avec un retiré dépasse ce seuil sort du vivier (un sosie). Essai du 28 nov., Jul
   * retiré : ses propres voisins (Lacrim, Mister You…) sont entre 0,0 et 0,77, le funk de Moi entre 0,4 et 0,74. Un
   * seuil plus bas viderait la part de Moi ; 0,75 n'écarte que les quasi-doublons, la pénalité fait reculer le reste.
   */
  minusMax: 0.75,
  // Au-delà, on rend l'ordre du vivier plutôt que de bloquer. 9 s (Nicolas, 29 nov.) : bien avant les 20 s de la page,
  // pour qu'un son jamais écouté (Tate McRae « Housewife ») donne quand même une liste.
  budgetMs: 9_000,
  levelTwo: 1.5, // score z du mot au-dessus duquel le titre est « cuivres ++ »
  levelOne: 0.3,
  /**
   * Pastille du mot seulement si le titre est VRAIMENT proche du mot : son cosinus, en score z sur tous les titres
   * déjà écoutés (wordPrior), dépasse ce seuil. Mesure du 29 nov. (1 475 titres) : les vrais morceaux au piano sont
   * entre 5,5 et 6, la drill la plus « piano » à 2,3 ; les vrais cuivres vers 3,2, le reste sous 1,2. Le score z sur
   * le vivier (levelOne) ne suffit pas : dans un vivier de drill, le titre le plus « piano » reste de la drill
   * (retour de Titouan : « Done With Yuh Ex (Slowed) » pour « cuivres + piano »). La sélection ne change pas.
   */
  wordReal: 2.5,
};

/**
 * Couture pour les embeddings du dataset (lot #14, branche origin/lot/embeddings, module track1/src/embeddings) :
 * les plus proches voisins d'un ensemble de titres. Branché, il ajoute ses titres au vivier ; le score reste CLAP.
 */
export type NeighborIndex = {neighbors(trackIds: number[], k: number): Promise<{trackId: number; score: number}[]>};

export type AlchemyInput = {
  members: Member[];
  seeds: Seed[]; // les ingrédients, dans l'ordre d'ajout
  minus: Seed[];
  words: TunedWord[];
  deezerMix?: number[]; // trackMix de tous les ingrédients, envoyé par la page
  size?: number;
  base?: Track[]; // la playlist enrichie : ses titres sortent du vivier, chaque titre du mélange s'insère après son plus proche
};

export type AlchemyDeps = {
  catalog: Catalog;
  background?: Catalog; // voie lente du même catalogue, pour le préchauffage (par défaut, le catalogue lui-même)
  mixes: JsonStore; // data/room/trackmix.json
  space?: AudioSpace;
  team?: Team;
  neighbors?: NeighborIndex;
  log?: (message: string, error?: unknown) => void;
  budgetMs?: number;
  wordWeight?: number; // essais de réglage
  fairWeight?: number;
  now?: () => number;
  frozen?: FrozenMixes; // mélanges figés des gestes exacts du pitch (figes.ts, data/room/mix-figes.json)
};

/** D'où vient un candidat du vivier : le trackMix de tous, les similaires d'un ingrédient, ou les voisins du dataset. */
type Origin = {kind: 'mix'} | {kind: 'near'; seed: Track} | {kind: 'dataset'};

export type Alchemy = {
  run(input: AlchemyInput): Promise<AlchemyResponse>;
  /** Préchauffe le vivier d'un son seul (catalogue et vecteurs), en arrière-plan. */
  warm(track: Track): void;
};

export const mixKey = (ids: number[]) => [...new Set(ids)].sort((a, b) => a - b).join(',');

/** La valeur de la promesse, ou null si elle tarde plus de ms (la promesse continue, ses erreurs sont avalées). */
async function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Minuteur non détaché : borné par le délai et retiré dès que la course est gagnée (sinon un test isolé où tout
  // le reste attend sans fin voit Node s'arrêter avant le délai, remarque d'Ethan, 29 nov.).
  const late = new Promise<null>((resolve) => {timer = setTimeout(() => resolve(null), Math.max(0, ms));});
  try { return await Promise.race([p.catch(() => null), late]); } finally { clearTimeout(timer); }
}

export function createAlchemy(deps: AlchemyDeps): Alchemy {
  const {catalog, mixes, space, team} = deps;
  const slow = deps.background ?? catalog;
  const log = deps.log ?? (() => {});
  const now = deps.now ?? Date.now;
  const budgetMs = deps.budgetMs ?? ALCHEMY.budgetMs;
  const warmed = new Set<number>();

  /** Les candidats autour d'un son : titres phares de ses artistes similaires, ou sa radio s'il n'en a pas. */
  async function around(seed: Track, cat: Catalog = catalog): Promise<Track[]> {
    const related = (await cat.relatedArtists(seed.artist.id).catch(() => [])).slice(0, ALCHEMY.related);
    if (related.length) {
      const tops = await Promise.all(related.map((a) => cat.topTracks(a.id).catch(() => [] as Track[])));
      return tops.flatMap((list, i) => list.filter((t) => t.artist.id === related[i].id).slice(0, ALCHEMY.perArtist));
    }
    const radio = cat.artistRadio ? await cat.artistRadio(seed.artist.id).catch(() => [] as Track[]) : [];
    if (radio.length) return radio.slice(0, ALCHEMY.radio);
    return (await cat.topTracks(seed.artist.id).catch(() => [] as Track[])).slice(0, ALCHEMY.perArtist);
  }

  /** trackMix de tous les ingrédients : la page, le cache, ou le serveur avec le jeton. Jamais rien de faux en cache. */
  async function deezerMixOf(seedIds: number[], fromPage?: number[]): Promise<number[]> {
    if (!seedIds.length) return [];
    const key = mixKey(seedIds);
    if (fromPage?.length) mixes.set(key, fromPage.slice(0, 60));
    const cached = mixes.get(key);
    if (Array.isArray(cached) && cached.length) return (cached as number[]).slice(0, ALCHEMY.mixLimit);
    if (team?.status().connected) {
      const ids = await team.trackMix(seedIds);
      if (ids?.length) { mixes.set(key, ids.slice(0, 60)); return ids.slice(0, ALCHEMY.mixLimit); }
    }
    return [];
  }

  async function buildPool(input: AlchemyInput) {
    const ingredients = input.seeds.map((s) => s.track);
    const minus = input.minus.map((s) => s.track);
    const excludedIds = new Set([...ingredients, ...minus, ...(input.base ?? [])].map((t) => t.id));
    const excludedArtists = new Set([...ingredients, ...minus].map((t) => t.artist.id));
    // Deezer a parfois deux fiches pour un même artiste (« MC Menor JP » : 286253401 et 114234722) : le nom compte aussi.
    const excludedNames = new Set([...ingredients, ...minus].map((t) => normalize(t.artist.name)));
    const origin = new Map<number, Origin>();
    const pool: Track[] = [];
    const add = (t: Track | null, o: Origin) => {
      if (!t || excludedIds.has(t.id) || excludedArtists.has(t.artist.id) || excludedNames.has(normalize(t.artist.name)) || origin.has(t.id)) return;
      origin.set(t.id, o);
      pool.push(t);
    };
    const mixIds = await deezerMixOf(ingredients.map((t) => t.id), input.deezerMix);
    const [mixTracks, near, dataset] = await Promise.all([
      Promise.all(mixIds.map((id) => catalog.track(id).catch(() => null))),
      Promise.all([...ingredients, ...minus].map((t) => around(t))),
      deps.neighbors ? deps.neighbors.neighbors(ingredients.map((t) => t.id), 30).catch(() => []) : Promise.resolve([]),
    ]);
    for (const t of mixTracks) add(t, {kind: 'mix'});
    // Les similaires des ingrédients à tour de rôle (l'ordre du vivier sert sans écoute). Ceux des retirés n'entrent
    // pas : essai du 28 nov., MC Menor JP + Stan Getz − Jul sortait Lacrim, Djadja & Dinaz, Mister You et Heuss
    // L'enfoiré, le voisinage de Jul, c'est-à-dire ce que la salle venait de retirer.
    // Ils servent seulement au centre de l'écoute (balancedCenter), pour que « loin de Jul » se distingue de « loin du
    // jazz ».
    const nearIngredients = near.slice(0, ingredients.length);
    for (let i = 0; i < Math.max(0, ...nearIngredients.map((l) => l.length)); i++) nearIngredients.forEach((list, k) => add(list[i] ?? null, {kind: 'near', seed: ingredients[k]}));
    const minusNear = near.slice(ingredients.length).map((list) => list.filter((t) => !excludedIds.has(t.id)));
    for (const n of dataset) add(await catalog.track(n.trackId).catch(() => null), {kind: 'dataset'});
    return {pool, origin, ingredients, minus, minusNear, fromMix: mixIds.length > 0};
  }

  async function run(input: AlchemyInput): Promise<AlchemyResponse> {
    const start = now();
    const size = Math.max(1, Math.min(12, input.size ?? ALCHEMY.size));
    const wordIds = [...new Map(input.words.map((w) => [w.def.id, w.def])).values()];
    const recipe = recipeOf(input);
    const tuning = {words: wordIds.map((d) => d.id), removed: input.minus.length, applied: false};
    if (!input.seeds.length) {
      return {items: [], recipe, summary: 'Glissez un son dans le creuset : le mélange se composera pour plaire à tout le monde.', source: 'deezer-order', tuning};
    }
    // Un geste exact du pitch déjà joué avec écoute : le même mélange, tel quel (figes.ts).
    const frozenKey = deps.frozen ? frozenMixKey({seeds: input.seeds, minus: input.minus, words: input.words, size, base: input.base}) : null;
    const who = {seeds: input.seeds, words: input.words, members: input.members};
    const frozen = frozenKey ? deps.frozen!.get(frozenKey, who) : null;
    if (frozen) return frozen;
    for (const s of [...input.seeds, ...input.minus]) warm(s.track); // le prochain geste profitera de ce vivier
    // Le vivier lui-même a son délai (Deezer lent ou refusé sur un artiste jamais vu) : au-delà, une réponse vide, et la
    // page garde la liste d'avant. Le calcul continue en fond et remplit les caches pour le geste suivant.
    const built = await within(buildPool(input), Math.max(budgetMs - 1_000, budgetMs * 0.8));
    if (!built) {
      log('vivier trop lent : réponse vide, la page garde sa liste');
      return {items: [], recipe, summary: '', source: 'deezer-order', tuning};
    }
    const {pool, origin, ingredients, minus, minusNear, fromMix} = built;
    // Titre de tête d'un mélange à figer (figes.ts). Hors du vivier (Deezer a pu changer depuis les titres phares d'un
    // artiste), il est lu à part et écouté avec les autres : sa raison viendra de ses vrais vecteurs. Sans fiche ou sans
    // vecteur, rien n'est inventé. Seulement en écriture (ROOM_FIGER_MIX=1) : le serveur du pitch n'y passe jamais.
    const leadWanted = frozenKey ? deps.frozen!.lead(frozenKey) : undefined;
    const leadExtra = leadWanted !== undefined && !pool.some((t) => t.id === leadWanted) ? await catalog.track(leadWanted).catch(() => null) : null;
    const groups = groupsOf(input);

    // L'écoute : les vecteurs du vivier, dans le temps qui reste.
    let listening: Listening | null = null;
    const wordPriors = new Map<string, {mean: number; sd: number}>();
    if (space) {
      const left = budgetMs - (now() - start) - Math.min(300, budgetMs / 10); // de quoi classer ensuite
      const vectors = left > 0 ? await space.tracks([...ingredients, ...minus, ...pool, ...minusNear.flat(), ...(input.base ?? []), ...(leadExtra ? [leadExtra] : [])], {waitMs: left}).catch(() => new Map<number, number[]>()) : new Map<number, number[]>();
      const wordVectors = new Map<string, number[]>();
      for (const d of wordIds) {
        const v = await within(space.word(d).catch(() => null), Math.max(200, budgetMs - (now() - start)));
        if (v) wordVectors.set(d.id, v);
        const prior = v ? space.wordPrior?.(v) : null;
        if (prior && prior.sd > 1e-9) wordPriors.set(d.id, prior);
      }
      listening = buildListening(vectors, wordVectors, balancedCenter(vectors, pool, origin, minusNear));
    }
    const l = listening;
    const removedVectors = l ? minus.map((t) => l.vector(t.id)).filter((v) => v !== undefined) : [];
    // Un sosie d'un retiré (cosinus centré au-dessus du seuil) sort du vivier, quel que soit le reste de son score.
    const twins = new Set(l ? pool.filter((t) => {
      const v = l.vector(t.id);
      return v && removedVectors.some((r) => dot(v, r) > ALCHEMY.minusMax);
    }).map((t) => t.id) : []);
    const kept = pool.filter((t) => !twins.has(t.id)); // sans écoute complète, l'ordre du vivier les écarte aussi
    const vectored = l ? kept.filter((t) => l.vector(t.id)) : [];
    const applied = Boolean(l && ingredients.every((t) => l.vector(t.id)) && minus.every((t) => l.vector(t.id))
      && wordIds.every((d) => l.words.includes(d.id)) && vectored.length >= size);
    tuning.applied = applied;

    // Le titre est-il vraiment proche du mot (pas seulement le plus proche du vivier) ? Sans référence : oui.
    const close = (wordId: string, trackId: number) => {
      const prior = wordPriors.get(wordId);
      const cos = l?.wordCos(wordId, trackId);
      return !prior || cos === undefined || (cos - prior.mean) / prior.sd >= ALCHEMY.wordReal;
    };
    const ear = (inp: AlchemyInput) => byEar(vectored, l!, inp, groups, size, deps.wordWeight ?? ALCHEMY.wordWeight, deps.fairWeight ?? ALCHEMY.fairWeight, close);
    const chosen = applied ? ear(input) : byOrder(kept, origin, groups, size);
    // Titre de tête d'un mélange à figer (figes.ts) : pris dans le vivier écouté, sa raison calculée comme les autres.
    const lead = applied ? leadWanted : undefined;
    const leadTrack = lead === undefined ? undefined : vectored.find((t) => t.id === lead) ?? (leadExtra && l?.vector(leadExtra.id) ? leadExtra : undefined);
    if (leadTrack) {
      const cos = memberCosines(l!, leadTrack.id, groups);
      const first = {track: leadTrack, ...tagOf(leadTrack.id, sharesOf(cos), l!, input, groups, close)};
      chosen.splice(0, chosen.length, first, ...chosen.filter((it) => it.track.id !== leadTrack.id && normalize(it.track.artist.name) !== normalize(leadTrack.artist.name)).slice(0, size - 1));
    } else if (lead !== undefined) log(`titre de tête ${lead} introuvable ou sans écoute : mélange figé tel quel`);
    const items = l && input.base?.length ? placeAfter(chosen, input.base, l) : chosen;
    // Un mot « a fait bouger » le mélange si, sans lui, la sélection serait autre, et qu'au moins un titre entré grâce
    // à lui penche vers lui (score z au-dessus de levelOne). Sinon la phrase le dit, sans prétendre.
    const moved = new Set<string>();
    if (applied) {
      for (const d of wordIds) {
        const without = new Set(ear({...input, words: input.words.filter((w) => w.def.id !== d.id)}).map((it) => it.track.id));
        if (items.some((it) => !without.has(it.track.id) && (l!.wordZ(d.id, it.track.id) ?? 0) > ALCHEMY.levelOne && close(d.id, it.track.id))) moved.add(d.id);
      }
    }
    // Le geste suivant est souvent « retirer un de ces titres » : on préchauffe leurs voisinages en arrière-plan.
    for (const it of items) warm(it.track);
    const response: AlchemyResponse = {items, recipe, summary: summaryOf(items.length, input, groups, applied, fromMix, moved), source: applied ? 'clap' : 'deezer-order', tuning};
    if (frozenKey) deps.frozen!.put(frozenKey, response, who);
    return response;
  }

  function warm(track: Track) {
    if (!space || warmed.has(track.id)) return;
    warmed.add(track.id);
    void (async () => {
      const near = await around(track, slow);
      await space.tracks([track, ...near], {waitMs: 0});
    })().catch((error) => { warmed.delete(track.id); log('préchauffage du creuset impossible', error); });
  }

  return {run, warm};
}

/** Chaque titre du mélange s'insère après le titre de la playlist de base le plus proche à l'écoute (cosinus centré). */
export function placeAfter(items: AlchemyItem[], base: Track[], l: Pick<Listening, 'vector'>): AlchemyItem[] {
  const baseVectors = base.map((t, j) => [j, l.vector(t.id)] as const).filter((x): x is readonly [number, number[]] => x[1] !== undefined);
  if (!baseVectors.length) return items;
  return items.map((it) => {
    const v = l.vector(it.track.id);
    if (!v) return it;
    let best = baseVectors[0][0], score = -Infinity;
    for (const [j, b] of baseVectors) { const s = dot(v, b); if (s > score) { score = s; best = j; } }
    return {...it, after: best};
  });
}

/**
 * Le centre de l'écoute : la moyenne des moyennes de chaque voisinage (le mix Deezer, les similaires de chaque son,
 * le dataset), pas la moyenne brute du vivier. Essai du 28 nov. : Stan Getz amène 30 titres de jazz, MC Menor JP
 * 15 titres de sa radio ; centré sur la moyenne brute, le jazz tombait au centre et « The Girl from Ipanema »
 * ressemblait plus au funk brésilien qu'au jazz (cosinus 0,37 contre 0). Chaque voisinage pèse donc autant.
 */
function balancedCenter(vectors: Map<number, number[]>, pool: Track[], origin: Map<number, Origin>, minusNear: Track[][] = []): number[] | undefined {
  const sums = new Map<string, {sum: number[]; n: number}>();
  minusNear.forEach((list, k) => list.forEach((t) => {
    const v = vectors.get(t.id);
    if (!v) return;
    const g = sums.get(`minus:${k}`) ?? {sum: new Array(v.length).fill(0), n: 0};
    if (g.sum.length !== v.length) return;
    v.forEach((x, i) => (g.sum[i] += x));
    g.n++;
    sums.set(`minus:${k}`, g);
  }));
  for (const t of pool) {
    const v = vectors.get(t.id);
    const o = origin.get(t.id);
    if (!v || !o) continue;
    const key = o.kind === 'near' ? `near:${o.seed.id}` : o.kind;
    const g = sums.get(key) ?? {sum: new Array(v.length).fill(0), n: 0};
    if (g.sum.length !== v.length) continue;
    v.forEach((x, i) => (g.sum[i] += x));
    g.n++;
    sums.set(key, g);
  }
  const groups = [...sums.values()];
  if (groups.length < 2) return undefined;
  const dim = groups[0].sum.length;
  const center = new Array(dim).fill(0);
  for (const g of groups) if (g.sum.length === dim) g.sum.forEach((x, i) => (center[i] += x / g.n / groups.length));
  return center;
}

// ---- Les potes et leurs parts ----

type Group = {member: Member; seedIds: number[]};

function groupsOf(input: AlchemyInput): Group[] {
  const groups: Group[] = [];
  for (const s of input.seeds) {
    let g = groups.find((x) => x.member.id === s.memberId);
    if (!g) {
      const member = input.members.find((m) => m.id === s.memberId);
      if (!member) continue;
      groups.push((g = {member, seedIds: []}));
    }
    if (!g.seedIds.includes(s.track.id)) g.seedIds.push(s.track.id);
  }
  return groups;
}

/**
 * La part de chaque pote dans un titre : shareA de prepare-demo6.mjs, (cos + 1) / Σ (cos + 1), généralisé à N potes,
 * et bornée : part = plancher + (1 − N × plancher) × (cos + 1) / Σ (cos + 1), avec plancher = 0,3 / N (15 % à 85 % à
 * deux, comme la maquette ; 10 % à 80 % à trois). Puis des pourcentages entiers dont le total fait 100.
 */
export function sharesOf(cosines: number[]): number[] {
  const n = cosines.length;
  if (!n) return [];
  if (n === 1) return [100];
  const floor = 0.3 / n;
  const ceil = 1 - (n - 1) * floor;
  const w = cosines.map((c) => Math.max(0, c + 1));
  const total = w.reduce((a, b) => a + b, 0);
  const p = w.map((x) => Math.min(ceil, floor + (1 - n * floor) * (total > 0 ? x / total : 1 / n)));
  // Plus grand reste : des entiers qui font exactement 100.
  const raw = p.map((x) => x * 100);
  const out = raw.map(Math.floor);
  let rest = 100 - out.reduce((a, b) => a + b, 0);
  for (const i of raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]).map(([, i]) => i)) {
    if (rest-- <= 0) break;
    out[i]++;
  }
  return out;
}

function memberCosines(l: Listening, id: number, groups: Group[]): number[] {
  const v = l.vector(id)!;
  return groups.map((g) => {
    const vs = g.seedIds.map((s) => l.vector(s)).filter((x) => x !== undefined);
    return vs.length ? vs.reduce((a, x) => a + dot(v, x), 0) / vs.length : 0;
  });
}

// ---- Le mélange à l'oreille ----

function byEar(candidates: Track[], l: Listening, input: AlchemyInput, groups: Group[], size: number, wordWeight: number, fairWeight: number, close: (wordId: string, trackId: number) => boolean = () => true): AlchemyItem[] {
  const words = [...new Set(input.words.map((w) => w.def.id))];
  const removed = input.minus.map((s) => l.vector(s.track.id)).filter((v) => v !== undefined);
  // Chaque terme en score z sur les candidats : un pote dont le son est au centre du vivier pèse autant que les autres,
  // et le retrait comme le mot se mesurent dans la même unité.
  const cos = candidates.map((t) => memberCosines(l, t.id, groups));
  const zMember = groups.map((_, i) => zScores(cos.map((c) => c[i])));
  const zMinus = removed.length ? zScores(candidates.map((t) => Math.max(...removed.map((r) => dot(l.vector(t.id)!, r))))) : null;
  const scored = candidates.map((t, k) => {
    const z = zMember.map((zm) => zm[k]);
    let base = z.reduce((a, b) => a + b, 0) / Math.max(1, z.length);
    if (zMinus) base -= REMOVED_WEIGHT * zMinus[k];
    for (const w of words) base += wordWeight * (l.wordZ(w, t.id) ?? 0);
    return {t, base, z, cos: cos[k], shares: sharesOf(cos[k])};
  });
  const chosen: typeof scored = [];
  const artists = new Set<string>();
  while (chosen.length < size) {
    // Le pote le moins servi jusque-là (proximité moyenne la plus faible avec ses sons, parmi les titres déjà choisis) :
    // un bonus pour les titres proches de ses sons.
    const avg = groups.map((_, i) => chosen.reduce((a, c) => a + c.z[i], 0) / Math.max(1, chosen.length));
    const needy = chosen.length && groups.length > 1 ? avg.indexOf(Math.min(...avg)) : -1;
    // Chacun a au moins un titre dont il est en tête : quand il reste autant de places que de potes sans titre à eux,
    // la place suivante va à l'un d'eux. Essai du 28 nov. : MC Menor JP + Stan Getz − Jul, Jul sonne comme le funk de
    // Moi pour CLAP, et le retrait poussait les six places vers le jazz de Bia.
    const unserved = groups.map((_, i) => i).filter((i) => !chosen.some((c) => leader(c.cos) === i));
    const reserve = groups.length > 1 && unserved.length > 0 && size - chosen.length <= unserved.length;
    let best: (typeof scored)[number] | null = null;
    let bestScore = -Infinity;
    for (const strict of reserve ? [true, false] : [false]) {
      for (const c of scored) {
        if (artists.has(normalize(c.t.artist.name))) continue;
        if (strict && !unserved.includes(leader(c.cos))) continue;
        const s = c.base + (needy >= 0 ? fairWeight * c.z[needy] : 0);
        if (s > bestScore) [best, bestScore] = [c, s];
      }
      if (best) break; // personne pour le pote sans titre : la place revient au meilleur score
    }
    if (!best) break;
    chosen.push(best);
    artists.add(normalize(best.t.artist.name));
  }
  return chosen.map((c) => ({track: c.t, ...tagOf(c.t.id, c.shares, l, input, groups, close)}));
}

/** Le pote en tête d'un titre : celui dont les sons en sont le plus proches (la plus grande part). */
function leader(cos: number[]): number {
  return cos.indexOf(Math.max(...cos));
}

function zScores(xs: number[]): number[] {
  const m = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length));
  return xs.map((x) => (sd > 1e-9 ? (x - m) / sd : 0));
}

function tagOf(id: number, shares: number[], l: Listening, input: AlchemyInput, groups: Group[], close: (wordId: string, trackId: number) => boolean): {tag: AlchemyTag; reason: string} {
  let best: {def: TunedWord['def']; z: number} | null = null;
  for (const w of input.words) {
    const z = l.wordZ(w.def.id, id);
    if (z !== undefined && z > ALCHEMY.levelOne && close(w.def.id, id) && (!best || z > best.z)) best = {def: w.def, z};
  }
  if (best) {
    const names = askers(input, best.def.id);
    const level = best.z > ALCHEMY.levelTwo ? 2 : 1;
    const label = best.def.label.toLowerCase();
    return {tag: {kind: 'word', word: best.def.id, label: best.def.label, level}, reason: `${level === 2 ? 'Monte avec' : 'Penche vers'} ${label}, demandé par ${listFr(names)}`};
  }
  return sharesTag(groups.map((g, i) => ({memberId: g.member.id, pct: shares[i]})), groups);
}

function sharesTag(shares: {memberId: string; pct: number}[], groups: Group[]): {tag: AlchemyTag; reason: string} {
  const name = (id: string) => groups.find((g) => g.member.id === id)?.member.name ?? '';
  const sorted = [...shares].sort((a, b) => b.pct - a.pct);
  return {tag: {kind: 'shares', shares}, reason: sorted.map((s) => `${s.pct} % ${name(s.memberId)}`).join(', ')};
}

// ---- Sans écoute : l'ordre du vivier ----

function byOrder(pool: Track[], origin: Map<number, Origin>, groups: Group[], size: number): AlchemyItem[] {
  const out: AlchemyItem[] = [];
  const artists = new Set<string>();
  for (const t of pool) {
    if (out.length >= size) break;
    const o = origin.get(t.id)!;
    if (o.kind === 'near' && !groups.some((g) => g.seedIds.includes(o.seed.id))) continue; // similaire d'un retiré
    if (artists.has(normalize(t.artist.name))) continue;
    artists.add(normalize(t.artist.name));
    if (o.kind === 'near') {
      const owners = groups.filter((g) => g.seedIds.includes(o.seed.id));
      const pct = sharesEven(owners.length);
      const {tag} = sharesTag(owners.map((g, i) => ({memberId: g.member.id, pct: pct[i]})), groups);
      out.push({track: t, tag, reason: `Artiste proche de ${o.seed.artist.name} (similaires Deezer)`});
    } else {
      const pct = sharesEven(groups.length);
      const {tag} = sharesTag(groups.map((g, i) => ({memberId: g.member.id, pct: pct[i]})), groups);
      out.push({track: t, tag, reason: o.kind === 'mix' ? 'Choisi par Deezer à partir de tous les sons' : 'Voisin des sons dans le dataset'});
    }
  }
  return out;
}

function sharesEven(n: number): number[] {
  const base = Math.floor(100 / Math.max(1, n));
  return Array.from({length: n}, (_, i) => base + (i < 100 - base * n ? 1 : 0));
}

// ---- Recette et phrase ----

/** « MC Menor JP + Stan Getz + Central Cee − Jul + cuivres » : artistes dans l'ordre d'ajout, puis retirés, puis mots. */
export function recipeOf(input: AlchemyInput): string {
  const plus = [...new Set(input.seeds.map((s) => s.track.artist.name))].join(' + ');
  const minus = input.minus.map((s) => ` − ${s.track.artist.name}`).join('');
  const words = [...new Map(input.words.map((w) => [w.def.id, w.def])).values()].map((d) => ` + ${d.label.toLowerCase()}`).join('');
  return `${plus}${minus}${words}`.trim();
}

function summaryOf(n: number, input: AlchemyInput, groups: Group[], applied: boolean, fromMix: boolean, moved: Set<string>): string {
  const titles = `${n} titre${n > 1 ? 's' : ''}`;
  const names = listFr(groups.map((g) => g.member.name));
  const minus = input.minus.length ? `, loin ${deList(input.minus.map((s) => s.track.artist.name))}` : '';
  const pool = fromMix ? 'le mix Deezer de vos sons et leurs artistes similaires' : 'les artistes similaires de vos sons';
  if (!applied) {
    const lost = input.words.length ? ' Les mots n’ont pas pu servir : l’écoute n’était pas disponible.' : '';
    return `${titles} pour plaire à tout le monde : pris dans ${pool}, sans classement à l’écoute.${lost}`;
  }
  const head = groups.length > 1
    ? `${titles} pour plaire à tout le monde : classés à l’écoute parmi ${pool}, au plus près des sons de ${names}${minus}.`
    : `${titles} autour du son de ${names}, classés à l’écoute${minus}.`;
  const asked = [...new Map(input.words.map((w) => [w.def.id, w.def])).values()]
    .map((d) => ` ${moved.has(d.id) ? askedSentence(d, askers(input, d.id)) : `« ${quoted(d)} » n’a pas changé grand-chose.`}`).join('');
  return head + asked;
}

function askers(input: AlchemyInput, wordId: string): string[] {
  const ids = [...new Set(input.words.filter((w) => w.def.id === wordId).map((w) => w.memberId))];
  return ids.map((id) => input.members.find((m) => m.id === id)?.name).filter((x): x is string => Boolean(x));
}

function listFr(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`;
}

function deList(xs: string[]): string {
  const first = xs[0] ?? '';
  return `${/^[aeiouhàâéèêëîïôöùûüAEIOUHÀÂÉÈÊËÎÏÔÖÙÛÜ]/.test(first) ? 'd’' : 'de '}${listFr(xs)}`;
}

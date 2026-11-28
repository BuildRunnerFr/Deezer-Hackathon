// Le mix de la salle : une playlist qui passe entre les goûts de chacun et plaît à tout le monde.
//
// 1. Vivier : les artistes des sons de départ, leurs artistes similaires sur Deezer (1 saut)
//    et les similaires de leurs plus proches voisins (2 sauts), dans un budget d'appels.
// 2. Affinité d'un artiste avec un membre : sa meilleure proximité avec un artiste de départ de ce membre.
//    La proximité est isolée derrière le type `Proximity` : aujourd'hui le graphe des artistes similaires,
//    demain le graphe de la carte ou les embeddings du dataset, sans toucher au reste.
// 3. Moindre misère (recommandation de groupe) : un candidat vaut d'abord son affinité la plus basse parmi
//    les membres, puis la deuxième plus basse, et ainsi de suite (« leximin » : quand un membre est isolé,
//    un pont entre les deux autres passe encore avant l'artiste adoré d'un seul), plus un petit bonus pour
//    le membre le moins servi jusque-là.
// 4. Ordre : un trajet (plus proche voisin puis 2-opt) qui part d'un son de départ, pour que les ponts
//    tombent entre les sons de membres différents.
import type {ArtistRef, Catalog, Member, MixExtra, MixFn, MixResult, PlaylistItem, Seed, Track} from './types.ts';

// ---- Proximité (la pièce remplaçable) ----

/** Le lien entre un artiste candidat et un artiste de départ, assez précis pour écrire une phrase vraie. */
export type Link = {
  score: number; // 0 à 1
  kind: 'same' | 'neighbor' | 'near'; // le même artiste, un similaire direct, un proche plus lointain
  via?: ArtistRef; // pour « near » : l'artiste par lequel passe le lien, s'il y en a un
};

export type Proximity = {
  link(candidate: ArtistRef, seed: ArtistRef): Link | null;
  near: number; // au-dessus de ce score, le titre « rejoint » les goûts du membre
  nearWords: string; // ce que garantit ce seuil, en français, pour la phrase de synthèse
};

/** Le graphe d'artistes connu : pour chaque artiste exploré, ses similaires Deezer dans l'ordre. */
export type ArtistGraph = Map<number, ArtistRef[]>;

/** Poids d'un similaire selon son rang dans la liste Deezer : 0,9 pour le premier, 0,6 pour le dernier. */
const rankWeight = (rank: number, len: number) => 0.9 - (0.3 * rank) / Math.max(1, len - 1);

/**
 * Proximité par le graphe des artistes similaires : 1 pour l'artiste lui-même, 0,6 à 0,9 pour un similaire
 * direct (selon le rang), 0,3 à 0,5 pour deux sauts (selon le nombre de voisins communs), 0 au-delà.
 * Les liens sont lus dans les deux sens : A cite B ou B cite A. `known` : les artistes de départ, pour les nommer
 * quand ils servent d'étape à un lien à deux sauts (ils ne figurent dans aucune liste) et préférer une autre étape.
 */
export function graphProximity(graph: ArtistGraph, known: ArtistRef[] = []): Proximity {
  const nbr = new Map<number, Map<number, number>>();
  const names = new Map<number, string>(known.map(a => [a.id, a.name]));
  const seedIds = new Set(known.map(a => a.id));
  const add = (a: number, b: number, w: number) => {
    if (a === b) return;
    let m = nbr.get(a);
    if (!m) nbr.set(a, (m = new Map()));
    if ((m.get(b) ?? 0) < w) m.set(b, w);
  };
  for (const [a, list] of graph) {
    list.forEach((b, i) => {
      names.set(b.id, b.name);
      const w = rankWeight(i, list.length);
      add(a, b.id, w);
      add(b.id, a, w);
    });
  }
  return {
    near: 0.3,
    nearWords: 'à deux sauts au plus',
    link(c, s) {
      if (c.id === s.id) return {score: 1, kind: 'same'};
      const nc = nbr.get(c.id);
      const ns = nbr.get(s.id);
      if (!nc || !ns) return null;
      const direct = ns.get(c.id);
      if (direct !== undefined) return {score: direct, kind: 'neighbor'};
      const [small, big] = nc.size < ns.size ? [nc, ns] : [ns, nc];
      let count = 0;
      let best = -1;
      let via = 0;
      for (const [x, w1] of small) {
        const w2 = big.get(x);
        if (w2 === undefined) continue;
        count++;
        // Pour nommer l'étape, on préfère un artiste qui n'est pas un son de départ (« via Angèle » quand Angèle
        // est déjà dans la playlist n'apprend rien), sauf s'il est le seul chemin.
        const strength = w1 * w2 * (seedIds.has(x) ? 0.5 : 1);
        if (strength > best) [best, via] = [strength, x];
      }
      if (!count) return null;
      return {score: Math.min(0.5, 0.3 + 0.05 * (count - 1)), kind: 'near', via: {id: via, name: names.get(via) ?? ''}};
    },
  };
}

// ---- Vivier ----

export type ExploreOptions = {relatedBudget?: number; perSeed?: number};

/**
 * Explore le graphe autour des artistes de départ : leurs similaires, puis les similaires des plus proches
 * voisins, dans la limite de `relatedBudget` appels (30 par défaut, environ 3,5 s à froid avec l'espacement
 * de la file). Les voisins partagés par plusieurs membres passent en premier. Un appel qui échoue est ignoré.
 */
export async function exploreGraph(seedArtists: ArtistRef[], catalog: Catalog, opts: ExploreOptions = {}, alsoExplore: ArtistRef[] = []): Promise<ArtistGraph> {
  const budget = opts.relatedBudget ?? 30;
  const perSeed = opts.perSeed ?? 8;
  const graph: ArtistGraph = new Map();
  const fetchRelated = async (id: number) => {
    graph.set(id, await catalog.relatedArtists(id).catch(() => []));
  };
  const seeds = uniqueBy(seedArtists, a => a.id);
  await Promise.all([...seeds, ...alsoExplore.filter(a => !seeds.some(s => s.id === a.id))].map(a => fetchRelated(a.id)));

  const left = budget - seeds.length;
  if (left <= 0) return graph;
  const k = Math.min(perSeed, Math.max(1, Math.floor(left / Math.max(1, seeds.length))));
  // Combien de listes de départ citent chaque voisin : les voisins partagés sont des ponts en puissance.
  const shared = new Map<number, number>();
  for (const s of seeds) for (const n of graph.get(s.id) ?? []) shared.set(n.id, (shared.get(n.id) ?? 0) + 1);
  const chosen: number[] = [];
  const taken = new Set(seeds.map(s => s.id));
  const pick = (id: number) => {
    if (taken.has(id) || chosen.length >= left) return;
    taken.add(id);
    chosen.push(id);
  };
  for (const [id, n] of [...shared].sort((a, b) => b[1] - a[1])) if (n > 1) pick(id);
  // Puis, à tour de rôle, les voisins les mieux classés de chaque artiste de départ.
  for (let rank = 0; rank < k; rank++) for (const s of seeds) {
    const n = graph.get(s.id)?.[rank];
    if (n) pick(n.id);
  }
  await Promise.all(chosen.map(fetchRelated));
  return graph;
}

// ---- Composition ----

export type Group = {member: Member; seedArtists: ArtistRef[]};
export type Affinity = {score: number; link: Link | null; seed: ArtistRef | null};
export type Candidate = {artist: ArtistRef; affs: Affinity[]; fairness: number};
export type Item = {track: Track; artist: ArtistRef; seed: boolean; addedBy: string[]; affs: Affinity[]};

export const TARGET_SIZE = 12;

/** Le mix complet : vivier par le graphe Deezer, proximité par le graphe, puis composition. */
export const mix: MixFn = async (seeds, members, catalog, extra) => {
  const clean = cleanSeeds(seeds);
  if (!clean.length) return emptyMix();
  // Les artistes des candidats en plus (trackMix) sont explorés aussi, pour que le graphe puisse les relier aux goûts.
  const extraArtists = extraPool(extra).slice(0, 8);
  const graph = await exploreGraph(clean.map(s => s.track.artist), catalog, {}, extraArtists);
  const candidates = new Map<number, ArtistRef>();
  for (const list of graph.values()) for (const a of list) candidates.set(a.id, a);
  for (const a of extraPool(extra)) candidates.set(a.id, a);
  return composeMix(clean, members, [...candidates.values()], graphProximity(graph, clean.map(s => s.track.artist)), catalog, TARGET_SIZE, extra);
};

/** Les artistes des candidats en plus, sans doublon. */
export function extraPool(extra?: MixExtra): ArtistRef[] {
  const seen = new Map<number, ArtistRef>();
  for (const t of extra?.tracks ?? []) if (t?.artist && !seen.has(t.artist.id)) seen.set(t.artist.id, t.artist);
  return [...seen.values()];
}

/**
 * Compose la playlist à partir d'un vivier d'artistes et d'une proximité quelconques.
 * C'est le point d'entrée à réutiliser quand la proximité viendra de la carte ou des embeddings.
 */
export async function composeMix(seeds: Seed[], members: Member[], pool: ArtistRef[], prox: Proximity, catalog: Catalog, size = TARGET_SIZE, extra?: MixExtra): Promise<MixResult> {
  const clean = cleanSeeds(seeds);
  if (!clean.length) return emptyMix();
  const groups = groupSeeds(clean, members);
  const affinity = (artist: ArtistRef): Affinity[] => groups.map(g => bestAffinity(artist, g, prox));

  // Les sons de départ, un item par titre (le même titre ajouté par deux membres : un item, deux noms).
  const seedItems: Item[] = [];
  for (const s of clean) {
    const same = seedItems.find(i => i.track.id === s.track.id);
    if (same) {
      if (!same.addedBy.includes(s.memberId)) same.addedBy.push(s.memberId);
      continue;
    }
    seedItems.push({track: s.track, artist: s.track.artist, seed: true, addedBy: [s.memberId], affs: []});
  }
  for (const it of seedItems) {
    it.affs = affinity(it.artist).map((a, gi) => (it.addedBy.includes(groups[gi].member.id) ? {score: 1, link: {score: 1, kind: 'same'}, seed: it.artist} : a));
  }

  // Les candidats : hors artistes de départ, et seulement s'ils rejoignent au moins un membre.
  const seedArtistIds = new Set(seedItems.map(i => i.artist.id));
  const candidates: Candidate[] = [];
  for (const artist of uniqueBy(pool, a => a.id)) {
    if (seedArtistIds.has(artist.id)) continue;
    const affs = affinity(artist);
    const scores = affs.map(a => a.score);
    if (Math.max(...scores) < prox.near) continue;
    candidates.push({artist, affs, fairness: leximin(scores)});
  }

  // Sélection en deux temps : une liste courte un peu plus longue que nécessaire, puis on garde
  // ceux dont le titre phare a un extrait.
  const want = Math.max(size - seedItems.length, 3);
  const shortlist = selectCandidates(candidates, seedItems, groups.length, want + 4);
  // Un artiste proposé par trackMix joue le titre que Deezer a choisi ; les autres, leur titre phare.
  const preferred = new Map<number, Track>();
  for (const t of extra?.tracks ?? []) if (t?.artist && t.preview && !preferred.has(t.artist.id) && !seedItems.some(i => i.track.id === t.id)) preferred.set(t.artist.id, t);
  const tracks = await Promise.all(shortlist.map(c => preferred.get(c.artist.id) ?? pickTopTrack(c.artist, catalog, seedItems)));
  const playable = shortlist.filter((_, i) => tracks[i] !== null);
  const trackOf = new Map(shortlist.map((c, i) => [c.artist.id, tracks[i]]));
  const chosen = selectCandidates(playable, seedItems, groups.length, want);
  const added: Item[] = chosen.map(c => ({track: trackOf.get(c.artist.id)!, artist: c.artist, seed: false, addedBy: [], affs: c.affs}));

  const items = orderRoute([...seedItems, ...added], prox);
  const playlist = items.map(it => toPlaylistItem(it, groups, prox));
  return {playlist, route: items.map(it => it.artist.id), summary: summarize(added, items.length, groups, prox)};
}

/** Garde les sons valides, sans doublon exact (même titre, même membre). */
function cleanSeeds(seeds: Seed[]): Seed[] {
  return uniqueBy(
    (seeds ?? []).filter(s => s && s.track && s.track.artist && typeof s.track.artist.id === 'number'),
    s => `${s.track.id}:${s.memberId}`,
  );
}

/** Un groupe par membre ayant ajouté au moins un son, dans l'ordre de leurs premiers sons. */
function groupSeeds(seeds: Seed[], members: Member[]): Group[] {
  const groups: Group[] = [];
  for (const s of seeds) {
    let g = groups.find(x => x.member.id === s.memberId);
    if (!g) {
      const member = members.find(m => m.id === s.memberId) ?? {id: s.memberId, name: 'Quelqu’un', color: '#a238ff'};
      groups.push((g = {member, seedArtists: []}));
    }
    if (!g.seedArtists.some(a => a.id === s.track.artist.id)) g.seedArtists.push(s.track.artist);
  }
  return groups;
}

/**
 * Moindre misère départagée en leximin : la plus basse affinité compte pour 1, la suivante pour 1/2, puis 1/4…
 * Deux membres : (0,6 ; 0,6) vaut 0,9 et bat (0 ; 0,9) qui vaut 0,45. Un seul membre : son affinité.
 */
export function leximin(scores: number[]): number {
  return [...scores].sort((a, b) => a - b).reduce((s, x, i) => s + x / 2 ** i, 0);
}

function bestAffinity(artist: ArtistRef, g: Group, prox: Proximity): Affinity {
  let best: Affinity = {score: 0, link: null, seed: null};
  for (const s of g.seedArtists) {
    const link = prox.link(artist, s);
    if (link && link.score > best.score) best = {score: link.score, link, seed: s};
  }
  return best;
}

/**
 * Choisit `n` candidats un par un. Score = leximin (moindre misère d'abord) + 0,2 × l'affinité avec le
 * membre le moins servi jusque-là (pour que la playlist ne s'entasse pas autour d'un seul membre quand il
 * n'y a plus de pont).
 */
export function selectCandidates(candidates: Candidate[], seedItems: Item[], memberCount: number, n: number): Candidate[] {
  const coverage = new Array(memberCount).fill(0);
  for (const it of seedItems) it.affs.forEach((a, i) => (coverage[i] += a.score));
  const left = [...candidates];
  const out: Candidate[] = [];
  while (out.length < n && left.length) {
    const needy = coverage.indexOf(Math.min(...coverage));
    let bi = 0;
    let bs = -Infinity;
    left.forEach((c, i) => {
      const s = c.fairness + 0.2 * c.affs[needy].score;
      if (s > bs + 1e-9) [bs, bi] = [s, i];
    });
    const [c] = left.splice(bi, 1);
    c.affs.forEach((a, i) => (coverage[i] += a.score));
    out.push(c);
  }
  return out;
}

/** Le titre phare de l'artiste qui a un extrait (et qui est bien de lui), ou `null`. */
async function pickTopTrack(artist: ArtistRef, catalog: Catalog, seedItems: Item[]): Promise<Track | null> {
  const tops = await catalog.topTracks(artist.id).catch(() => [] as Track[]);
  const ok = (t: Track) => t.preview && !seedItems.some(i => i.track.id === t.id);
  return tops.find(t => ok(t) && t.artist.id === artist.id) ?? tops.find(ok) ?? null;
}

/**
 * Ordonne les titres en trajet : départ sur le premier son de départ, puis plus proche voisin, puis 2-opt.
 * Distance entre deux titres = moitié lien direct entre leurs artistes, moitié écart de leurs affinités
 * avec chaque membre. Un pont (proche de deux membres) tombe ainsi entre les sons de ces deux membres.
 */
export function orderRoute<T extends {artist: ArtistRef; affs: Affinity[]}>(items: T[], prox: Proximity): T[] {
  const n = items.length;
  if (n <= 2) return [...items];
  const d: number[][] = items.map(a =>
    items.map(b => {
      if (a === b) return 0;
      const l = Math.max(prox.link(a.artist, b.artist)?.score ?? 0, prox.link(b.artist, a.artist)?.score ?? 0);
      const gap = a.affs.reduce((s, x, i) => s + Math.abs(x.score - b.affs[i].score), 0) / Math.max(1, a.affs.length);
      return 0.5 * (1 - l) + 0.5 * gap;
    }),
  );
  const path = [0];
  const used = new Set([0]);
  while (path.length < n) {
    const last = path[path.length - 1];
    let bj = -1;
    for (let j = 0; j < n; j++) if (!used.has(j) && (bj < 0 || d[last][j] < d[last][bj])) bj = j;
    path.push(bj);
    used.add(bj);
  }
  // 2-opt sur un chemin ouvert dont le départ est fixé : on retourne path[i..j] si ça raccourcit,
  // et on déplace un titre seul ailleurs si ça raccourcit (sinon un titre peut rester coincé en bout de chemin).
  const length = (p: number[]) => p.reduce((s, x, i) => (i ? s + d[p[i - 1]][x] : 0), 0);
  for (let improved = true, rounds = 0; improved && rounds < 50; rounds++) {
    improved = false;
    for (let i = 1; i < n; i++) {
      for (let j = 1; j < n; j++) {
        if (i === j) continue;
        const moved = [...path];
        const [x] = moved.splice(i, 1);
        moved.splice(j, 0, x);
        if (length(moved) < length(path) - 1e-9) {
          path.splice(0, n, ...moved);
          improved = true;
        }
      }
    }
    for (let i = 1; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const before = d[path[i - 1]][path[i]] + (j + 1 < n ? d[path[j]][path[j + 1]] : 0);
        const after = d[path[i - 1]][path[j]] + (j + 1 < n ? d[path[i]][path[j + 1]] : 0);
        if (after < before - 1e-9) {
          path.splice(i, j - i + 1, ...path.slice(i, j + 1).reverse());
          improved = true;
        }
      }
    }
  }
  return path.map(i => items[i]);
}

// ---- Phrases ----

function toPlaylistItem(it: Item, groups: Group[], prox: Proximity): PlaylistItem {
  const joined = groups.filter((_, i) => it.affs[i].score >= prox.near);
  const memberIds = joined.map(g => g.member.id);
  if (it.seed) {
    const names = it.addedBy.map(id => groups.find(g => g.member.id === id)?.member.name ?? 'Quelqu’un');
    return {track: it.track, reason: `Ajouté par ${listFr(names)}`, memberIds: unique([...it.addedBy, ...memberIds]), seed: true};
  }
  const links = groups.map((g, i) => ({g, a: it.affs[i]})).filter(x => x.a.score >= prox.near);
  const who = links.length >= 3 && links.length === groups.length ? 'Pour tout le monde' : links.length >= 2 ? `Entre ${listFr(links.map(x => x.g.member.name))}` : `Pour ${links[0]?.g.member.name ?? 'vous'}`;
  return {track: it.track, reason: `${who} : ${describeLinks(links.map(x => x.a))}`, memberIds, seed: false};
}

/** « voisin de Daft Punk et de Fela Kuti, proche de Nina Simone via Ray Charles » */
function describeLinks(affs: Affinity[]): string {
  const neighbors = unique(affs.filter(a => a.link?.kind === 'neighbor' && a.seed).map(a => a.seed!.name));
  const parts: string[] = [];
  if (neighbors.length) parts.push(`voisin ${listFr(neighbors.map(de))}`);
  for (const a of affs) {
    if (a.link?.kind !== 'near' || !a.seed) continue;
    const via = a.link.via?.name;
    parts.push(via ? `proche ${de(a.seed.name)} via ${via}` : `proche ${de(a.seed.name)}`);
  }
  return unique(parts).join(', ');
}

/**
 * La phrase « pour plaire à tout le monde », vraie d'après les calculs : on n'affirme que ce qu'on a vérifié
 * sur les titres ajoutés (les sons de départ, eux, sont là parce que quelqu'un les a choisis).
 */
export function summarize(added: Item[], total: number, groups: Group[], prox: Proximity): string {
  const titles = `${total} titre${total > 1 ? 's' : ''}`;
  const joins = (it: Item, gi: number) => it.affs[gi].score >= prox.near;
  if (groups.length === 1) {
    const name = groups[0].member.name;
    if (!added.length) return `${titles} pour l’instant : ajoutez d’autres sons pour que la playlist passe entre vos goûts.`;
    return `${titles} autour des goûts ${de(name)}, ${prox.nearWords} de ses sons. Ajoutez les vôtres pour que la playlist passe entre vous.`;
  }
  if (!added.length) return `${titles} : les sons de chacun, sans titre ajouté pour l’instant.`;
  if (added.every(it => groups.every((_, gi) => joins(it, gi))))
    return `${titles} pour plaire à tout le monde : chaque titre ajouté est ${prox.nearWords} des goûts de chacun.`;
  const bridges = added.filter(it => groups.filter((_, gi) => joins(it, gi)).length >= 2);
  const linked = groups.filter((_, gi) => bridges.some(it => joins(it, gi)));
  const alone = groups.filter(g => !linked.includes(g));
  const pont = (n: number) => `${n} titre${n > 1 ? 's' : ''} ${n > 1 ? 'font' : 'fait'} le pont`;
  const served = (g: Group) => added.some(it => joins(it, groups.indexOf(g)));
  const place = (gs: Group[]) => (gs.every(served) ? 'la playlist leur fait une place à part' : 'la playlist garde leurs sons sans trouver de titre proche à ajouter');
  if (!bridges.length)
    return `${titles} : vos goûts n’ont pas de voisin commun ${prox.nearWords}, alors la playlist passe de l’un à l’autre${groups.every(served) ? ' en faisant une place à chacun' : ''}.`;
  if (alone.length)
    return `${titles} : ${pont(bridges.length)} entre ${listFr(linked.map(g => g.member.name))}. Les goûts ${listFr(alone.map(g => g.member.name).map(de))} sont plus loin, ${place(alone)}.`;
  return `${titles} pour plaire à tout le monde : ${pont(bridges.length)} entre vos goûts, et personne n’est laissé sans titre proche des siens.`;
}

function emptyMix(): MixResult {
  return {playlist: [], route: [], summary: 'Chacun ajoute un son à son tour : la playlist se composera pour plaire à tout le monde.'};
}

// ---- Petits outils ----

/** « de Daft Punk », « d’Aya Nakamura » */
export function de(name: string): string {
  return /^[aeiouhàâäéèêëîïôöùûüœAEIOUHÀÂÄÉÈÊËÎÏÔÖÙÛÜŒ]/.test(name) ? `d’${name}` : `de ${name}`;
}

/** « A », « A et B », « A, B et C » */
export function listFr(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`;
}

function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

function uniqueBy<T>(xs: T[], key: (x: T) => unknown): T[] {
  const seen = new Set<unknown>();
  return xs.filter(x => (seen.has(key(x)) ? false : (seen.add(key(x)), true)));
}

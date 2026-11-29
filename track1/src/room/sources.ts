// Les sources de proximité du mix, branchables : la salle prend la première source prête, sinon les similaires Deezer.
//
// - « deezer-related » : le graphe des artistes similaires de l'API publique (toujours prêt, voir mix.ts).
// - « map-graph » : le graphe de la carte du lot carte (#6), 3 900 artistes reliés. Il trouve des ponts entre des goûts
//   éloignés, là où les similaires Deezer s'arrêtent à deux sauts : on prend les artistes situés sur les plus courts
//   chemins entre les sons de membres différents (les « étapes intermédiaires » de la fiche du lot).
// - « deezer-mix » (trackMix par paire) passe avant les deux : voir pairs.ts et room.ts.
// - Les embeddings du dataset (lot #14) se brancheront ici ; la couture demandée est sur le ticket #14.
import {readFile} from 'node:fs/promises';
import type {ArtistRef, Catalog, Member, MixResult, ProximitySource, Seed} from './types.ts';
import {composeMix, mix as deezerRelatedMix, type Link, type Proximity} from './mix.ts';

/** Un mix et la source qui l'a vraiment fait (une source peut repasser aux similaires). */
export type SourcedMix = MixResult & {source: ProximitySource};

export type MixSource = {
  name: ProximitySource;
  /** true si la source peut servir maintenant (données chargées). Ne doit jamais lever. */
  ready(): Promise<boolean>;
  mix(seeds: Seed[], members: Member[], catalog: Catalog): Promise<SourcedMix>;
  /** La proximité de la source, si elle en a une hors mix (la carte : pour ranger les ponts de trackMix). */
  proximity?(): Promise<Proximity | null>;
};

/** La source par défaut : les artistes similaires de Deezer, toujours prête. */
export const deezerRelatedSource: MixSource = {
  name: 'deezer-related',
  ready: async () => true,
  mix: async (seeds, members, catalog) => ({...(await deezerRelatedMix(seeds, members, catalog)), source: 'deezer-related'}),
};

/** Choisit la première source prête dans l'ordre donné ; les similaires Deezer en dernier recours. */
export async function pickSource(sources: MixSource[]): Promise<MixSource> {
  for (const s of sources) if (await s.ready().catch(() => false)) return s;
  return deezerRelatedSource;
}

// ---- Graphe de la carte (lot #6) ----

/** Le graphe d'artistes de la carte, non orienté : identifiants Deezer d'artistes. */
export type MapGraph = {names: Map<number, string>; adj: Map<number, Set<number>>};

/**
 * Lit le graphe de la carte depuis `data/map/map.json`, produit par `npm run map:build` (lot carte, #6) :
 * `{nodes: [{id, n, …}], links: [[i, j]]}`, où `id` est l'identifiant Deezer de l'artiste, `n` son nom,
 * et `i`, `j` des indices dans `nodes`. Lève une erreur si le format ne colle pas.
 */
export function parseMapGraph(data: unknown): MapGraph {
  const d = data as {nodes?: unknown; links?: unknown};
  if (!d || !Array.isArray(d.nodes) || !Array.isArray(d.links)) throw new Error('graphe de carte illisible : nodes et links attendus');
  const names = new Map<number, string>();
  const adj = new Map<number, Set<number>>();
  const ids = (d.nodes as {id?: unknown; n?: unknown; name?: unknown}[]).map((node) => {
    const id = Number(node?.id);
    if (!Number.isSafeInteger(id)) return null;
    const name = typeof node.n === 'string' ? node.n : typeof node.name === 'string' ? node.name : '';
    names.set(id, name);
    adj.set(id, new Set());
    return id;
  });
  for (const l of d.links as unknown[]) {
    if (!Array.isArray(l) || l.length < 2) continue;
    const a = ids[Number(l[0])];
    const b = ids[Number(l[1])];
    if (a == null || b == null || a === b) continue;
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  }
  if (!adj.size) throw new Error('graphe de carte vide');
  return {names, adj};
}

/** Score selon le nombre de sauts sur la carte : 0 → 1, 1 → 0,85, 2 → 0,6, 3 → 0,4, 4 → 0,25, au-delà → 0. */
const HOP_SCORE = [1, 0.85, 0.6, 0.4, 0.25];

type Bfs = {dist: Map<number, number>; parent: Map<number, number>};

function bfs(adj: Map<number, Set<number>>, from: number, maxDepth: number): Bfs {
  const dist = new Map([[from, 0]]);
  const parent = new Map<number, number>();
  let frontier = [from];
  for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
    const next: number[] = [];
    for (const x of frontier) for (const y of adj.get(x) ?? []) {
      if (dist.has(y)) continue;
      dist.set(y, depth);
      parent.set(y, x);
      next.push(y);
    }
    frontier = next;
  }
  return {dist, parent};
}

/** Proximité par les sauts sur le graphe de la carte. `via` : l'artiste suivant sur le chemin vers la graine. */
export function mapProximity(graph: MapGraph): Proximity {
  const cache = new Map<number, Bfs>();
  const from = (id: number) => {
    let b = cache.get(id);
    if (!b) cache.set(id, (b = bfs(graph.adj, id, HOP_SCORE.length - 1)));
    return b;
  };
  return {
    near: HOP_SCORE[3],
    nearWords: 'à trois sauts au plus', // pas « sur la carte » : attachSeeds ajoute des liens similaires Deezer
    link(c, s): Link | null {
      if (c.id === s.id) return {score: 1, kind: 'same'};
      const {dist, parent} = from(s.id);
      const d = dist.get(c.id);
      if (d === undefined) return null;
      if (d === 1) return {score: HOP_SCORE[1], kind: 'neighbor'};
      const step = parent.get(c.id)!; // le voisin de c sur le plus court chemin vers s
      return {score: HOP_SCORE[d], kind: 'near', via: {id: step, name: graph.names.get(step) ?? ''}};
    },
  };
}

/** Le plus court chemin entre deux artistes (identifiants inclus aux deux bouts), ou null au-delà de maxDepth. */
export function shortestPath(graph: MapGraph, a: number, b: number, maxDepth = 8): number[] | null {
  const {dist, parent} = bfs(graph.adj, a, maxDepth);
  if (!dist.has(b)) return null;
  const path = [b];
  while (path[0] !== a) path.unshift(parent.get(path[0])!);
  return path;
}

/**
 * Le vivier par la carte : les étapes des plus courts chemins entre les artistes de membres différents
 * (les ponts), plus les voisins directs de chaque artiste de départ (pour que chacun ait aussi ses titres).
 */
export function mapPool(graph: MapGraph, seeds: Seed[]): ArtistRef[] {
  const ref = (id: number): ArtistRef => ({id, name: graph.names.get(id) ?? ''});
  const byMember = new Map<string, Set<number>>();
  for (const s of seeds) {
    if (!byMember.has(s.memberId)) byMember.set(s.memberId, new Set());
    byMember.get(s.memberId)!.add(s.track.artist.id);
  }
  const pool = new Map<number, ArtistRef>();
  const groups = [...byMember.values()].map(set => [...set]);
  for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
    for (const a of groups[i]) for (const b of groups[j]) {
      for (const id of shortestPath(graph, a, b)?.slice(1, -1) ?? []) pool.set(id, ref(id));
    }
  }
  for (const g of groups) for (const a of g) for (const n of graph.adj.get(a) ?? []) pool.set(n, ref(n));
  return [...pool.values()];
}

/**
 * Raccroche à la carte les artistes de départ qu'elle ne contient pas, par leurs similaires Deezer présents
 * sur la carte. Renvoie une copie du graphe ; un artiste sans aucun similaire sur la carte reste absent.
 */
export async function attachSeeds(graph: MapGraph, seeds: Seed[], catalog: Catalog): Promise<MapGraph> {
  const missing = [...new Map(seeds.filter(s => !graph.adj.has(s.track.artist.id)).map(s => [s.track.artist.id, s.track.artist])).values()];
  if (!missing.length) return graph;
  const adj = new Map([...graph.adj].map(([k, v]) => [k, new Set(v)]));
  const names = new Map(graph.names);
  await Promise.all(missing.map(async artist => {
    const related = await catalog.relatedArtists(artist.id).catch(() => []);
    const onMap = related.filter(r => adj.has(r.id));
    if (!onMap.length) return;
    names.set(artist.id, artist.name);
    adj.set(artist.id, new Set(onMap.map(r => r.id)));
    for (const r of onMap) adj.get(r.id)!.add(artist.id);
  }));
  return {names, adj};
}

export type MapSourceOptions = {
  file: string; // chemin de data/map/map.json (lot carte, #6)
  load?: (file: string) => Promise<string>;
  log?: (message: string, error?: unknown) => void;
};

/** La source « graphe de la carte » : prête dès que le fichier du lot carte existe et se lit. */
export function mapGraphSource(opts: MapSourceOptions): MixSource {
  const load = opts.load ?? ((f: string) => readFile(f, 'utf8'));
  let graph: Promise<MapGraph | null> | null = null;
  let retryAt = 0;
  const get = () => {
    if (!graph && Date.now() < retryAt) return Promise.resolve(null);
    return (graph ??= load(opts.file).then(text => parseMapGraph(JSON.parse(text))).catch(error => {
      // On réessaiera dans 30 s : le fichier peut apparaître pendant que le serveur tourne. Absent : normal, pas de bruit.
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') opts.log?.(`graphe de la carte illisible : ${opts.file}`, error);
      graph = null;
      retryAt = Date.now() + 30_000;
      return null;
    }));
  };
  return {
    name: 'map-graph',
    ready: async () => (await get()) !== null,
    proximity: async () => {
      const base = await get();
      return base ? mapProximity(base) : null;
    },
    async mix(seeds, members, catalog) {
      const base = await get();
      if (!base) return deezerRelatedSource.mix(seeds, members, catalog);
      const full = await attachSeeds(base, seeds, catalog);
      // Un membre dont aucun son ne se raccroche à la carte : la carte ne peut pas le servir, on repasse aux similaires.
      if (seeds.some(s => !full.adj.has(s.track.artist.id))) return deezerRelatedSource.mix(seeds, members, catalog);
      return {...(await composeMix(seeds, members, mapPool(full, seeds), mapProximity(full), catalog)), source: 'map-graph'};
    },
  };
}

// ---- Embeddings du dataset (lot #14) ----
// Couture demandée sur le ticket #14 : un module `track1/src/embeddings/index.ts` qui exporte
//   neighbors(trackIds: number[], k: number): Promise<{trackId: number; score: number}[]>
//   similarity(a: number[], b: number[]): Promise<number[][]>   (cosinus, lignes = a, colonnes = b)
// La source « embeddings » se branchera ici sur le modèle de mapGraphSource, quand ce module existera.

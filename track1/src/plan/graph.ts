// La galaxie d'artistes vue comme un graphe : chaque artiste est un nœud, chaque lien « artistes similaires » de Deezer une arête.
// La carte vient de data/map.json (produite par le lot carte, jamais commitée : données Deezer).
import {existsSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

// Champs compacts de map.json : n = nom, x/y = position, g = indice du genre, s = quartier, f = fans, t/tid = titre phare.
export type MapNode = {id: number; n: string; x: number; y: number; g: number; s: string; f: number; t?: string; tid?: number; seed?: number};
export type Area = {name: string; x: number; y: number; n: number; genre?: string};
export type MapData = {genres: string[]; continents: Area[]; districts: Area[]; nodes: MapNode[]; links: [number, number][]};

export type Graph = {
  data: MapData;
  nodes: MapNode[];
  adj: Set<number>[];            // voisins de chaque nœud (indices)
  byArtist: Map<number, number>; // identifiant d'artiste Deezer → indice
  byTrack: Map<number, number>;  // identifiant du titre phare → indice
};

export function buildGraph(data: MapData): Graph {
  const adj = data.nodes.map(() => new Set<number>());
  for (const [a, b] of data.links) {
    if (a === b || !data.nodes[a] || !data.nodes[b]) continue;
    adj[a].add(b); adj[b].add(a);
  }
  const byArtist = new Map<number, number>(), byTrack = new Map<number, number>();
  data.nodes.forEach((node, i) => {
    byArtist.set(node.id, i);
    if (node.tid) byTrack.set(node.tid, i);
  });
  return {data, nodes: data.nodes, adj, byArtist, byTrack};
}

export const dataDir = () => process.env.DATA_DIR || fileURLToPath(new URL('../../../data/', import.meta.url));
// La carte du lot carte (data/map/map.json) d'abord, sinon l'ancienne copie des maquettes (data/map.json).
export const mapPath = () => process.env.MAP_PATH || [join(dataDir(), 'map', 'map.json'), join(dataDir(), 'map.json')].find((p) => existsSync(p)) || join(dataDir(), 'map', 'map.json');

let cached: {path: string; graph: Graph} | undefined;
// Lecture paresseuse, une fois par chemin. Lève une erreur si la carte manque.
export function loadGraph(path = mapPath()): Graph {
  if (cached?.path !== path) cached = {path, graph: buildGraph(JSON.parse(readFileSync(path, 'utf8')))};
  return cached.graph;
}

export const distance = (a: {x: number; y: number}, b: {x: number; y: number}) => Math.hypot(a.x - b.x, a.y - b.y);

// La carte a des îlots (le rap français n'a aucun lien « similaire » vers le reste). Pour les traverser,
// chaque artiste peut sauter vers ses plus proches voisins sur la carte qui ne sont pas dans son îlot.
// Ces sauts ne sont pas des liens Deezer : le « pourquoi » le dit (« à deux pas de X sur la galaxie »).
const JUMPS_PER_NODE = 4;
const jumpCache = new WeakMap<Graph, number[][]>();
export function jumps(graph: Graph): number[][] {
  let cached = jumpCache.get(graph);
  if (cached) return cached;
  const island = new Array<number>(graph.nodes.length).fill(-1);
  let count = 0;
  for (let i = 0; i < graph.nodes.length; i++) {
    if (island[i] >= 0) continue;
    const stack = [i]; island[i] = count;
    while (stack.length) for (const v of graph.adj[stack.pop()!]) if (island[v] < 0) { island[v] = count; stack.push(v); }
    count++;
  }
  cached = graph.nodes.map((a, i) => {
    if (count === 1) return [];
    const best: [number, number][] = []; // [distance, indice], les plus proches hors de l'îlot
    for (let j = 0; j < graph.nodes.length; j++) {
      if (island[j] === island[i]) continue;
      const d = distance(a, graph.nodes[j]);
      if (best.length === JUMPS_PER_NODE && d >= best[best.length - 1][0]) continue;
      best.push([d, j]); best.sort((x, y) => x[0] - y[0]); if (best.length > JUMPS_PER_NODE) best.pop();
    }
    return best.map(([, j]) => j);
  });
  // Un saut se prend dans les deux sens.
  cached.forEach((list, i) => { for (const j of list) if (!cached![j].includes(i)) cached![j].push(i); });
  jumpCache.set(graph, cached);
  return cached;
}

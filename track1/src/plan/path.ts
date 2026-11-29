// Plus court chemin (algorithme de Dijkstra) dans le graphe d'artistes, porté de kickoff/maquettes/remotion/scripts/path.mjs.
// Coût d'un saut = distance sur la carte + pénalité H. Avec H = 200, le trajet préfère peu de sauts
// et évite les détours (par exemple par la pop des années 80).
import {distance, jumps, type Graph} from './graph.ts';

export const HOP_PENALTY = 200;
// Sauter d'un îlot à l'autre sans lien Deezer coûte cher : seulement quand aucun lien ne mène à destination.
export const JUMP_PENALTY = 5000;

// Tas binaire minimal sur [coût, nœud].
class Heap {
  items: [number, number][] = [];
  push(item: [number, number]) {
    const a = this.items; a.push(item);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop(): [number, number] | undefined {
    const a = this.items; if (!a.length) return undefined;
    const top = a[0], last = a.pop()!;
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

export function shortestPath(graph: Graph, from: number, to: number, avoid: Set<number> = new Set(), H = HOP_PENALTY): number[] | null {
  if (from === to) return [from];
  const dist = new Map<number, number>([[from, 0]]), prev = new Map<number, number>(), done = new Set<number>();
  const heap = new Heap(); heap.push([0, from]);
  const near = jumps(graph);
  for (let item = heap.pop(); item; item = heap.pop()) {
    const [d, u] = item;
    if (done.has(u)) continue;
    done.add(u);
    if (u === to) break;
    const edges: [number, number][] = [...[...graph.adj[u]].map((v): [number, number] => [v, H]), ...near[u].map((v): [number, number] => [v, H + JUMP_PENALTY])];
    for (const [v, extra] of edges) {
      if (done.has(v) || (avoid.has(v) && v !== to)) continue;
      const nd = d + distance(graph.nodes[u], graph.nodes[v]) + extra;
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); heap.push([nd, v]); }
    }
  }
  if (!prev.has(to)) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0])!);
  return path;
}

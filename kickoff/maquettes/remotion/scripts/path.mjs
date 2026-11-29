// Plus court chemin (Dijkstra) dans le graphe d'artistes, poids = distance sur la carte.
export function shortest(M, a, b, avoid = new Set(), H = 6, nodeCost = null) {
  const adj = new Map(); for (const [x, y] of M.links) { (adj.get(x) || adj.set(x, []).get(x)).push(y); (adj.get(y) || adj.set(y, []).get(y)).push(x); }
  const dist = new Map([[a, 0]]), prev = new Map(), done = new Set(); const q = [[0, a]];
  while (q.length) { q.sort((p, r) => p[0] - r[0]); const [d, u] = q.shift(); if (done.has(u)) continue; done.add(u); if (u === b) break;
    for (const v of adj.get(u) || []) { if (avoid.has(v)) continue; const w = Math.hypot(M.nodes[u].x - M.nodes[v].x, M.nodes[u].y - M.nodes[v].y) + H + (nodeCost ? nodeCost(v) : 0); const nd = d + w; if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); q.push([nd, v]); } } }
  if (!prev.has(b)) return null; const p = [b]; while (p[0] !== a) p.unshift(prev.get(p[0])); return p;
}

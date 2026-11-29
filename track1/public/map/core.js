// Logique pure de la carte : aucune dépendance au DOM ni au Canvas.
// Ce module s'importe aussi bien dans le navigateur que dans Node (tests, banc de mesure).
// Coordonnées : « monde » = unités de map.json (environ [-1000, 1000]) ; « écran » = pixels CSS.
// Une caméra est { x, y, z } : le centre de la vue en unités monde et z, le nombre de pixels CSS par unité.

/** @typedef {{ x: number, y: number, z: number }} Camera */
/** @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} Bounds */
/** @typedef {{ id: number, n: string, x: number, y: number, g: number, s: string, f: number, c: number, t: string, tid: number, pop: number, col: string, ci: number, bucket: number }} MapNode */

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v) => clamp(v, 0, 1);
/** Accélère puis freine (cubique). */
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);

/** Nombre maximal de pochettes dessinées par image (au-delà, le dessin dépasse 16 ms). */
export const COVER_CAP = 150;

/** Popularité entre 0 et 1, d'après le logarithme du nombre de fans (même formule que les maquettes). */
export function popularity(fans) {
  return clamp01((Math.log10((fans || 0) + 1) - 3.3) / 3.6);
}

/** Rayon d'un point (pixels CSS) selon sa popularité, le zoom et sa mise en valeur h (0 à 1). */
export function pointRadius(pop, z, h = 0) {
  return (1.1 + pop * 2.6) * Math.min(2.2, Math.pow(z, 0.45)) * (1 + h * 0.6);
}

/** Taille voulue d'une pochette (pixels CSS) avant l'écartement des voisines. */
export function coverWant(pop, z, boost = 1) {
  return Math.min(150, z * (5 + 9 * pop) * boost);
}

/**
 * Prépare la carte brute de map.json : popularité, couleur de genre, index par id d'artiste et par id de titre,
 * bornes, et écartement des étiquettes de continents qui se chevauchent. Modifie et renvoie l'objet reçu.
 * @param {any} raw contenu de map.json
 * @param {Record<string, string>} genreColors couleur par nom de genre
 */
export function prepareData(raw, genreColors = {}) {
  const palette = [];
  const colorIndex = new Map();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const nodes = raw.nodes || [];
  for (const n of nodes) {
    n.pop = popularity(n.f);
    n.col = genreColors[raw.genres?.[n.g]] || '#FFFFFF';
    if (!colorIndex.has(n.col)) { colorIndex.set(n.col, palette.length); palette.push(n.col); }
    n.ci = colorIndex.get(n.col);
    n.bucket = n.pop < 0.33 ? 0 : n.pop < 0.66 ? 1 : 2; // trois paliers d'opacité, pour dessiner les points par lots
    if (n.x < minX) minX = n.x; if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y; if (n.y > maxY) maxY = n.y;
  }
  if (!nodes.length) { minX = minY = -100; maxX = maxY = 100; }
  raw.nodes = nodes;
  raw.palette = palette;
  raw.bounds = { minX, minY, maxX, maxY };
  raw.byId = new Map(nodes.map((n, i) => [n.id, i]));
  raw.byTrack = new Map();
  nodes.forEach((n, i) => { if (n.tid) raw.byTrack.set(n.tid, i); });
  raw.links = (raw.links || []).filter(([a, b]) => a >= 0 && b >= 0 && a < nodes.length && b < nodes.length);
  // voisins de chaque artiste (liens « artistes similaires » de la carte)
  raw.adj = nodes.map(() => []);
  for (const [a, b] of raw.links) { if (a !== b) { raw.adj[a].push(b); raw.adj[b].push(a); } }
  raw.continents = raw.continents || [];
  raw.districts = raw.districts || [];
  spreadContinentLabels(raw.continents);
  return raw;
}

/** Taille de police d'une étiquette de continent (pixels CSS). */
export const continentFontSize = (t) => Math.round(22 + Math.sqrt(t.n || 0) * 0.55);

/** Zoom de la vue d'ensemble pour lequel les étiquettes de continents ne doivent pas se chevaucher. */
export const LABEL_ZOOM = 0.65;
/** Écarte les étiquettes de continents qui se chevauchent à la vue d'ensemble (boîtes estimées, converties en unités
 * monde au zoom LABEL_ZOOM), en poussant chaque paire selon l'axe où le chevauchement est le plus petit. */
export function spreadContinentLabels(list) {
  const box = (t) => { const fs = continentFontSize(t) / LABEL_ZOOM; return [t.name.length * fs * 0.45 * 1.2, fs * 1.25]; };
  for (let it = 0; it < 600; it++) for (const a of list) for (const b of list) {
    if (a === b) continue;
    const [wa, ha] = box(a), [wb, hb] = box(b);
    const ox = (wa + wb) / 2 - Math.abs(a.x - b.x), oy = (ha + hb) / 2 - Math.abs(a.y - b.y);
    if (ox <= 0 || oy <= 0) continue;
    if (oy / hb < ox / wb) a.y += (a.y < b.y || (a.y === b.y && a.x < b.x) ? -1 : 1) * Math.min(oy, 8) * 0.5;
    else a.x += (a.x < b.x || (a.x === b.x && a.y < b.y) ? -1 : 1) * Math.min(ox, 8) * 0.5;
  }
}

// ---------- caméra ----------

/** Monde vers écran pour une vue de largeur W et hauteur H (pixels CSS). */
export const toScreen = (cam, W, H, x, y) => [W / 2 + (x - cam.x) * cam.z, H / 2 + (y - cam.y) * cam.z];
/** Écran vers monde. */
export const toWorld = (cam, W, H, sx, sy) => [cam.x + (sx - W / 2) / cam.z, cam.y + (sy - H / 2) / cam.z];

/**
 * Boîte du gros de la galaxie : centiles lo et hi des positions, pour que la vue d'ensemble ne cadre pas
 * sur quelques artistes isolés aux extrémités.
 */
export function coreBounds(nodes, lo = 0.02, hi = 0.98) {
  if (!nodes.length) return { minX: -100, minY: -100, maxX: 100, maxY: 100 };
  const xs = nodes.map((n) => n.x).sort((a, b) => a - b), ys = nodes.map((n) => n.y).sort((a, b) => a - b);
  const at = (arr, q) => arr[Math.min(arr.length - 1, Math.max(0, Math.round(q * (arr.length - 1))))];
  return { minX: at(xs, lo), minY: at(ys, lo), maxX: at(xs, hi), maxY: at(ys, hi) };
}

/** Caméra qui montre toute la boîte b dans la vue, avec une marge relative pad. */
export function fitCamera(b, W, H, pad = 0.06) {
  const w = Math.max(1, b.maxX - b.minX), h = Math.max(1, b.maxY - b.minY);
  const z = Math.min(W / (w * (1 + 2 * pad)), H / (h * (1 + 2 * pad)));
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, z };
}

/** Bornes du zoom : un peu plus loin que la carte entière, jusqu'à de grosses pochettes. */
export function zoomLimits(b, W, H) {
  const fit = fitCamera(b, W, H, 0).z;
  return { min: fit * 0.6, max: Math.max(fit * 8, 28) };
}

/** Zoom « quartier » : environ 380 unités de large, de quoi voir une centaine de pochettes. */
export function districtZoom(W, H) {
  return clamp(Math.min(W / 380, H / 240), 2.5, 9);
}

/** Borne le zoom et garde le centre au-dessus de la carte. */
export function clampCamera(cam, b, limits, W, H, ins = null) {
  const z = clamp(cam.z, limits.min, limits.max);
  if (!(W > 0 && H > 0)) { const m = 80; return { x: clamp(cam.x, b.minX - m, b.maxX + m), y: clamp(cam.y, b.minY - m, b.maxY + m), z }; }
  // marges (ins) : un panneau couvre une partie de la carte ; on borne alors le centre de la zone libre
  const { dx, dy, w, h } = insetBox(W, H, ins);
  // en pixels écran : au moins un tiers de la largeur (et de la hauteur) de la zone libre reste sur la galaxie, à tout zoom
  const mx = w / (6 * z), my = h / (6 * z);
  return { x: clamp(cam.x + dx / z, b.minX - mx, b.maxX + mx) - dx / z, y: clamp(cam.y + dy / z, b.minY - my, b.maxY + my) - dy / z, z };
}

/**
 * Zone libre d'une carte W × H dont des panneaux couvrent les bords (ins = { top, right, bottom, left } en pixels) :
 * sa taille, et le décalage de son centre par rapport au centre de l'écran.
 */
export function insetBox(W, H, ins = null) {
  const t = ins?.top || 0, r = ins?.right || 0, bt = ins?.bottom || 0, l = ins?.left || 0;
  return { dx: (l - r) / 2, dy: (t - bt) / 2, w: Math.max(1, W - l - r), h: Math.max(1, H - t - bt) };
}

/** Caméra qui met le point monde (x, y) au centre de la zone libre, au zoom z. */
export function centerIn(x, y, z, W, H, ins = null) {
  const { dx, dy } = insetBox(W, H, ins);
  return { x: x - dx / z, y: y - dy / z, z };
}

/** Nouvelle caméra de zoom z telle que le point monde sous l'écran (sx, sy) y reste. */
export function zoomAt(cam, W, H, sx, sy, z) {
  const [wx, wy] = toWorld(cam, W, H, sx, sy);
  return { x: wx - (sx - W / 2) / z, y: wy - (sy - H / 2) / z, z };
}

/** Facteur de zoom pour un cran de molette (deltaY en pixels ; deltaMode 1 = lignes, 2 = pages). */
export function wheelFactor(deltaY, deltaMode = 0) {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-clamp(px, -300, 300) * 0.0022);
}

/**
 * Interpolation de van Wijk et Nuij (« Smooth and efficient zooming and panning », 2003) entre deux vues
 * [centreX, centreY, largeur visible en unités monde]. Même calcul que interpolateZoom de d3-interpolate :
 * on dézoome, on vole, on zoome. rho règle la part de dézoom (√2 par défaut).
 * Renvoie une fonction t ∈ [0, 1] → [x, y, largeur], avec sa durée naturelle en ms.
 */
export function interpolateZoom(p0, p1, rho = Math.SQRT2) {
  const rho2 = rho * rho, rho4 = rho2 * rho2;
  const [ux0, uy0, w0] = p0, [ux1, uy1, w1] = p1;
  const dx = ux1 - ux0, dy = uy1 - uy0, d2 = dx * dx + dy * dy;
  let S, at;
  if (d2 < 1e-12) {
    // Même centre : un simple zoom exponentiel.
    S = Math.log(w1 / w0) / rho;
    at = (t) => [ux0 + t * dx, uy0 + t * dy, w0 * Math.exp(rho * t * S)];
  } else {
    const d1 = Math.sqrt(d2);
    const b0 = (w1 * w1 - w0 * w0 + rho4 * d2) / (2 * w0 * rho2 * d1);
    const b1 = (w1 * w1 - w0 * w0 - rho4 * d2) / (2 * w1 * rho2 * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
    const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    S = (r1 - r0) / rho;
    at = (t) => {
      const s = t * S, c0 = Math.cosh(r0);
      const u = (w0 / (rho2 * d1)) * (c0 * Math.tanh(rho * s + r0) - Math.sinh(r0));
      return [ux0 + u * dx, uy0 + u * dy, (w0 * c0) / Math.cosh(rho * s + r0)];
    };
  }
  at.duration = (Math.abs(S) * 1000 * rho) / Math.SQRT2;
  return at;
}

/**
 * Vol de caméra de a vers b dans une vue de largeur W : caméra au temps t ∈ [0, 1] (adouci ici) et durée conseillée.
 * @returns {{ at: (t: number) => Camera, duration: number }}
 */
export function flight(a, b, W) {
  const f = interpolateZoom([a.x, a.y, W / a.z], [b.x, b.y, W / b.z]);
  const at = (t) => {
    if (t >= 1) return { x: b.x, y: b.y, z: b.z };
    const [x, y, w] = f(easeInOut(clamp01(t)));
    return { x, y, z: W / w };
  };
  return { at, duration: clamp(f.duration * 0.9, 650, 2600) };
}

// ---------- grille spatiale ----------

/**
 * Grille uniforme en format compact (une liste d'index par case) pour trouver en temps constant
 * les artistes autour d'un point ou dans la vue.
 * @param {ArrayLike<number>} xs
 * @param {ArrayLike<number>} ys
 * @param {number} cell côté d'une case en unités monde
 */
export function buildGrid(xs, ys, cell = 24) {
  const n = xs.length;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) { if (xs[i] < minX) minX = xs[i]; if (xs[i] > maxX) maxX = xs[i]; if (ys[i] < minY) minY = ys[i]; if (ys[i] > maxY) maxY = ys[i]; }
  if (!n) { minX = minY = 0; maxX = maxY = 1; }
  const cols = Math.max(1, Math.ceil((maxX - minX) / cell) + 1), rows = Math.max(1, Math.ceil((maxY - minY) / cell) + 1);
  const cellOf = new Int32Array(n), offsets = new Int32Array(cols * rows + 1), items = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const c = Math.floor((xs[i] - minX) / cell) + Math.floor((ys[i] - minY) / cell) * cols;
    cellOf[i] = c; offsets[c + 1]++;
  }
  for (let c = 0; c < cols * rows; c++) offsets[c + 1] += offsets[c];
  const fill = offsets.slice(0, -1);
  for (let i = 0; i < n; i++) items[fill[cellOf[i]]++] = i;
  return { cell, minX, minY, cols, rows, offsets, items };
}

/** Ajoute à out les index dont la case touche le rectangle monde [x0, x1] × [y0, y1]. */
export function gridQuery(g, x0, y0, x1, y1, out = []) {
  if (x1 < g.minX - g.cell || y1 < g.minY - g.cell || x0 > g.minX + g.cols * g.cell || y0 > g.minY + g.rows * g.cell) return out;
  const c0 = clamp(Math.floor((x0 - g.minX) / g.cell), 0, g.cols - 1), c1 = clamp(Math.floor((x1 - g.minX) / g.cell), 0, g.cols - 1);
  const r0 = clamp(Math.floor((y0 - g.minY) / g.cell), 0, g.rows - 1), r1 = clamp(Math.floor((y1 - g.minY) / g.cell), 0, g.rows - 1);
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const k = r * g.cols + c;
    for (let j = g.offsets[k]; j < g.offsets[k + 1]; j++) out.push(g.items[j]);
  }
  return out;
}

/**
 * Artiste sous le pointeur (sx, sy). Les pochettes passent devant (selon leur taille affichée, la pochette
 * survolée comptée agrandie), puis les points selon leur rayon, avec une tolérance de quelques pixels.
 * Coût borné : au plus COVER_CAP pochettes, puis quelques cases de grille.
 * @param {{ nodes: MapNode[], grid: any, cam: Camera, W: number, H: number, placements: {idx:number,sx:number,sy:number,size:number}[], hover?: {idx:number,k:number}|null, tolerance?: number }} s
 * @returns {number} index de l'artiste, ou -1
 */
export function hitTest(s, sx, sy) {
  // les petites pochettes (s.small) passent après les grandes, qui sont dessinées par-dessus
  const placementsAll = s.small && s.small.length ? [...s.placements, ...s.small] : s.placements;
  return hitTestIn({ ...s, placements: placementsAll }, sx, sy);
}

/** Taille affichée d'une pochette survolée (k de 0 à 1) : une grande grossit de 55 %, une petite monte à 64 px. */
export function hoverSize(p, k) {
  return p.small ? p.size + (Math.max(p.size * 1.55, 64) - p.size) * k : p.size * (1 + 0.55 * k);
}

function hitTestIn(s, sx, sy) {
  const { nodes, grid, cam, W, H, placements } = s;
  // la pochette survolée est dessinée par-dessus tout : elle passe en premier
  if (s.hover) {
    const p = placements.find((q) => q.idx === s.hover.idx);
    if (p) { const half = hoverSize(p, s.hover.k) / 2; if (Math.abs(sx - p.sx) <= half && Math.abs(sy - p.sy) <= half) return p.idx; }
  }
  for (const p of placements) {
    const half = p.size / 2;
    if (Math.abs(sx - p.sx) <= half && Math.abs(sy - p.sy) <= half) return p.idx;
  }
  const tol = s.tolerance ?? 4;
  const maxR = pointRadius(1, cam.z, 0) + tol;
  const [wx, wy] = toWorld(cam, W, H, sx, sy);
  const r = maxR / cam.z;
  const near = gridQuery(grid, wx - r, wy - r, wx + r, wy + r);
  let best = -1, bestD = Infinity;
  for (const i of near) {
    const n = nodes[i];
    const dx = W / 2 + (n.x - cam.x) * cam.z - sx, dy = H / 2 + (n.y - cam.y) * cam.z - sy;
    const d = Math.hypot(dx, dy);
    if (d <= pointRadius(n.pop, cam.z) + tol && d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// ---------- pochettes ----------

/**
 * Place les pochettes de la vue : les prioritaires puis les plus populaires d'abord, les suivantes rétrécissent
 * pour ne pas chevaucher les premières, puis disparaissent. Au plus `cap` pochettes.
 * @param {{ nodes: MapNode[], S: Float32Array, candidates: Iterable<number>, z: number, cap?: number, boost?: number, priority?: Set<number>, W: number, H: number }} o
 * S contient les positions écran (x, y) de chaque artiste, rangées à plat.
 * @returns {{ idx: number, sx: number, sy: number, size: number, a: number }[]} du plus prioritaire au moins prioritaire
 */
export function placeCovers(o) {
  const { nodes, S, z, W, H } = o;
  const cap = o.cap ?? COVER_CAP, boost = o.boost ?? 1, prio = o.priority;
  const m = 60;
  const cand = [];
  for (const i of o.candidates) {
    const n = nodes[i];
    if (!n.c) continue;
    const x = S[i * 2], y = S[i * 2 + 1];
    if (x < -m || x > W + m || y < -m || y > H + m) continue;
    if (z * (5 + 9 * n.pop) * boost < 14 && !(prio && prio.has(i))) continue;
    cand.push(i);
  }
  const rank = (i) => (prio && prio.has(i) ? 2 : 0) + nodes[i].pop;
  cand.sort((a, b) => rank(b) - rank(a) || a - b);
  const placed = [];
  for (const i of cand) {
    if (placed.length >= cap) break;
    const forced = prio ? prio.has(i) : false;
    const want = Math.max(forced ? 28 : 0, coverWant(nodes[i].pop, z, boost));
    let size = want;
    const x = S[i * 2], y = S[i * 2 + 1];
    for (const p of placed) {
      const dc = Math.max(Math.abs(p.sx - x), Math.abs(p.sy - y));
      const allow = 2 * dc - p.size - 6;
      if (allow < size) size = allow;
      if (size < 10) break;
    }
    const a = clamp01((size - 12) / 12) * clamp01((want - 14) / 10 + (forced ? 1 : 0));
    if (a <= 0) continue;
    placed.push({ idx: i, sx: x, sy: y, size, a });
  }
  return placed;
}

/**
 * Petites pochettes (8 à 24 px) qui comblent la vue autour des grandes, comme dans les maquettes : chaque candidat
 * prend la taille voulue, réduite pour ne chevaucher ni une grande ni une petite déjà posée, et disparaît sous 8 px.
 * Le test de chevauchement passe par une grille de cases de 32 px à l'écran : coût linéaire.
 * @param {{ nodes: MapNode[], S: Float32Array, candidates: Iterable<number>, z: number, W: number, H: number, taken: {idx:number,sx:number,sy:number,size:number}[], cap?: number, min?: number, max?: number, gap?: number }} o
 * @returns {{ idx: number, sx: number, sy: number, size: number, a: number, small: true }[]}
 */
export function placeSmallCovers(o) {
  const { nodes, S, z, W, H } = o;
  const cap = o.cap ?? SMALL_CAP, min = o.min ?? 8, max = o.max ?? 24, gap = o.gap ?? 3, G = 32;
  const cols = Math.ceil(W / G) + 2, rows = Math.ceil(H / G) + 2;
  const cells = new Map();
  const put = (r) => {
    const h = r.size / 2 + gap;
    const c0 = Math.max(0, Math.floor((r.sx - h) / G) + 1), c1 = Math.min(cols - 1, Math.floor((r.sx + h) / G) + 1);
    const r0 = Math.max(0, Math.floor((r.sy - h) / G) + 1), r1 = Math.min(rows - 1, Math.floor((r.sy + h) / G) + 1);
    for (let y = r0; y <= r1; y++) for (let x = c0; x <= c1; x++) { const k = y * cols + x; let l = cells.get(k); if (!l) cells.set(k, (l = [])); l.push(r); }
  };
  const used = new Set();
  for (const r of o.taken) { put(r); used.add(r.idx); }
  const cand = [];
  for (const i of o.candidates) {
    if (used.has(i) || !nodes[i].c) continue;
    const x = S[i * 2], y = S[i * 2 + 1];
    if (x < -max || x > W + max || y < -max || y > H + max) continue;
    cand.push(i);
  }
  cand.sort((a, b) => nodes[b].pop - nodes[a].pop || a - b);
  const out = [];
  for (const i of cand) {
    if (out.length >= cap) break;
    const want = Math.min(max, z * (5 + 9 * nodes[i].pop) * 0.8);
    if (want < min) continue;
    let size = want;
    const x = S[i * 2], y = S[i * 2 + 1], h = size / 2 + gap;
    const c0 = Math.max(0, Math.floor((x - h) / G) + 1), c1 = Math.min(cols - 1, Math.floor((x + h) / G) + 1);
    const r0 = Math.max(0, Math.floor((y - h) / G) + 1), r1 = Math.min(rows - 1, Math.floor((y + h) / G) + 1);
    for (let yy = r0; yy <= r1 && size >= min; yy++) for (let xx = c0; xx <= c1; xx++) {
      const l = cells.get(yy * cols + xx); if (!l) continue;
      for (const p of l) {
        const allow = 2 * Math.max(Math.abs(p.sx - x), Math.abs(p.sy - y)) - p.size - 2 * gap;
        if (allow < size) size = allow;
      }
      if (size < min) break;
    }
    if (size < min) continue;
    const r = { idx: i, sx: x, sy: y, size, a: clamp01((size - min) / 4 + 0.25), small: true };
    put(r); out.push(r);
  }
  return out;
}

/** Nombre maximal de petites pochettes par image. */
export const SMALL_CAP = 300;

/**
 * Voisins d'un artiste à mettre en lumière : les liens de la carte, triés par nombre de fans, et les noms des
 * principaux (named). mix : artistes d'un mix Deezer présents sur la carte (autres que l'artiste et ses voisins).
 */
export function focusNeighbours(data, idx, mix = [], named = 6) {
  const nb = [...new Set(data.adj?.[idx] || [])].filter((i) => i !== idx).sort((a, b) => data.nodes[b].f - data.nodes[a].f || a - b);
  const inNb = new Set(nb);
  const extra = [...new Set(mix)].filter((i) => i !== idx && !inNb.has(i));
  return { idx, nb, mix: extra, named: nb.slice(0, named) };
}

/** Point de contrôle d'un arc entre a et b, décalé sur le côté de bulge × la longueur (courbe quadratique). */
export function arcControl(ax, ay, bx, by, bulge = 0.18) {
  const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay;
  return [mx - dy * bulge, my + dx * bulge];
}

// ---------- trajets ----------

/**
 * Lissage d'une ligne brisée par une spline de Catmull-Rom qui passe par chaque point de contrôle
 * (port de smoothPath de kickoff/maquettes/remotion/scripts/geo.mjs).
 * @param {[number, number][]} ctrl
 * @returns {[number, number][]} le point de contrôle k se retrouve à l'index k × steps
 */
export function smoothPath(ctrl, closed = false, steps = 12) {
  if (ctrl.length < 2) return ctrl.map((p) => [p[0], p[1]]);
  const P = closed ? [ctrl[ctrl.length - 1], ...ctrl, ctrl[0], ctrl[1]] : [ctrl[0], ...ctrl, ctrl[ctrl.length - 1]];
  const out = [];
  for (let i = 1; i < P.length - 2; i++) for (let s = 0; s < steps; s++) {
    const t = s / steps, t2 = t * t, t3 = t2 * t;
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
  }
  out.push(closed ? out[0] : [ctrl[ctrl.length - 1][0], ctrl[ctrl.length - 1][1]]);
  return out;
}

/** Longueurs cumulées le long d'une ligne brisée (cum[0] = 0, cum[n-1] = longueur totale). */
export function pathLengths(pts) {
  const cum = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return cum;
}

/** Début de la ligne brisée jusqu'à la fraction t de sa longueur, le dernier point interpolé. */
export function slicePath(pts, cum, t) {
  if (pts.length < 2 || t >= 1) return pts;
  const L = cum[cum.length - 1] * clamp01(t);
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (cum[i] >= L) {
      const seg = cum[i] - cum[i - 1], k = seg > 0 ? (L - cum[i - 1]) / seg : 0;
      out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]);
      return out;
    }
    out.push(pts[i]);
  }
  return out;
}

/**
 * Prépare un trajet : points lissés, longueurs, et pour chaque escale la fraction de longueur où le tracé l'atteint.
 * @param {MapNode[]} nodes
 * @param {number[]} idxs index des artistes, dans l'ordre du trajet
 */
export function buildRoute(nodes, idxs, steps = 12) {
  const ctrl = idxs.map((i) => [nodes[i].x, nodes[i].y]);
  const pts = smoothPath(ctrl, false, steps);
  const cum = pathLengths(pts);
  const total = cum[cum.length - 1] || 0;
  const stops = idxs.map((idx, k) => ({ idx, t: total > 0 ? cum[Math.min(k * steps, pts.length - 1)] / total : 0 }));
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of ctrl) { bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x); bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y); }
  return { idxs, pts, cum, total, stops, bounds };
}

/** Ordre « plus proche voisin » à partir du premier artiste, pour relier une constellation sans détours. */
export function nearestNeighbourOrder(nodes, idxs) {
  const left = [...new Set(idxs)];
  if (left.length < 3) return left;
  const out = [left.shift()];
  while (left.length) {
    const a = nodes[out[out.length - 1]];
    let best = 0, bd = Infinity;
    for (let k = 0; k < left.length; k++) { const b = nodes[left[k]]; const d = (a.x - b.x) ** 2 + (a.y - b.y) ** 2; if (d < bd) { bd = d; best = k; } }
    out.push(left.splice(best, 1)[0]);
  }
  return out;
}

// ---------- outils ----------

/** Mesure des temps de dessin sur les dernières images. */
export class FrameStats {
  constructor(size = 120) { this.size = size; this.buf = []; this.last = 0; }
  push(ms) { this.last = ms; this.buf.push(ms); if (this.buf.length > this.size) this.buf.shift(); }
  summary() {
    const b = this.buf, n = b.length;
    if (!n) return { lastMs: 0, avgMs: 0, p95Ms: 0, frames: 0 };
    const sorted = [...b].sort((x, y) => x - y);
    const r = (v) => Math.round(v * 100) / 100;
    return { lastMs: r(this.last), avgMs: r(b.reduce((s, v) => s + v, 0) / n), p95Ms: r(sorted[Math.min(n - 1, Math.ceil(n * 0.95) - 1)]), frames: n };
  }
}

/** Cache « le moins récemment utilisé sort le premier ». onEvict reçoit chaque valeur chassée. */
export class LRU {
  constructor(cap, onEvict) { this.cap = cap; this.map = new Map(); this.onEvict = onEvict; }
  get(k) { const v = this.map.get(k); if (v !== undefined) { this.map.delete(k); this.map.set(k, v); } return v; }
  has(k) { return this.map.has(k); }
  set(k, v) {
    this.map.delete(k); this.map.set(k, v);
    while (this.map.size > this.cap) { const [ok, ov] = this.map.entries().next().value; this.map.delete(ok); this.onEvict?.(ov); }
  }
  clear() { if (this.onEvict) for (const v of this.map.values()) this.onEvict(v); this.map.clear(); }
  get size() { return this.map.size; }
}

// ---------- apparition de la galaxie et caméra du trajet ----------

/** Point du trajet à la fraction t de sa longueur (t entre 0 et 1). */
export function pointAt(pts, cum, t) {
  if (!pts.length) return [0, 0];
  const total = cum[cum.length - 1] || 0;
  if (t <= 0 || total <= 0) return [pts[0][0], pts[0][1]];
  if (t >= 1) return [pts[pts.length - 1][0], pts[pts.length - 1][1]];
  const L = t * total;
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < L) lo = m; else hi = m; }
  const k = (L - cum[lo]) / Math.max(1e-9, cum[hi] - cum[lo]);
  return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * k, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * k];
}

/** Durées de l'apparition (ms) : l'étoile du son seule, puis la galaxie. */
export const REVEAL = { star: 900, galaxy: 2800 };

/** Avancement de l'apparition après elapsed ms : opacité de l'étoile et avancement t (0 à 1) de la galaxie. */
export function revealPhase(elapsed, galaxy = REVEAL.galaxy, lead = REVEAL.star) {
  return { star: easeOut(clamp01(elapsed / 500)), t: clamp01((elapsed - lead) / galaxy) };
}

/**
 * Opacité du k-ième élément sur count qui s'allument l'un après l'autre (variante B) :
 * chacun met la fraction each de l'animation à s'allumer, le dernier finit à 1 - tail.
 */
export function staggerAlpha(k, count, t, each = 0.3, tail = 0.12) {
  const span = Math.max(0, 1 - each - tail), start = count > 1 ? (k / (count - 1)) * span : 0;
  return easeOut(clamp01((t - start) / each));
}

/** Plancher de visibilité de toute la galaxie : il monte à la fin pour finir sans masque, sans saut. */
export function revealFloor(t, from = 0.82) { return easeInOut(clamp01((t - from) / (1 - from))); }

/** Ordre d'allumage des continents : du plus proche de (x, y) au plus loin. */
export function continentOrder(continents, x, y) {
  return continents.map((t, k) => ({ k, d: Math.hypot(t.x - x, t.y - y) })).sort((a, b) => a.d - b.d || a.k - b.k).map((o) => o.k);
}

/** Escales où plonge la caméra C : celles demandées, sinon le départ, le milieu et l'arrivée. */
export function diveStops(idxs, focus) {
  if (focus && focus.length) return focus.filter((i) => idxs.includes(i));
  if (idxs.length <= 3) return [...idxs];
  return [idxs[0], idxs[Math.floor((idxs.length - 1) / 2)], idxs[idxs.length - 1]];
}

// ---------- story (étape 6, voir story.js) ----------
/**
 * Ligne de titre de la story. Un titre donné (showRoute(ids, { title })) l'emporte ; sinon le genre de départ et
 * d'arrivée du trajet ; sinon l'artiste de l'étoile du son.
 * @param {{ title?: string, from?: string, to?: string, artist?: string }} info
 */
export function storyTitle(info = {}) {
  if (info.title) return info.title;
  if (info.from && info.to) return info.from === info.to ? `Mon voyage en ${info.from}` : `Mon voyage : ${info.from} → ${info.to}`;
  if (info.artist) return `Mon son du moment : ${info.artist}`;
  return 'Ma galaxie musicale';
}

/** Coupe un texte en lignes d'au plus maxW pixels (au plus maxLines, la dernière finie par « … »). */
export function wrapText(measure, text, maxW, maxLines = 2) {
  const words = String(text).split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (measure(next) <= maxW || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && measure(`${last}…`) > maxW) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last.trimEnd()}…`;
  return kept;
}

/** Format vidéo enregistrable par ce navigateur : MP4 si possible (Instagram), sinon WebM. */
export function loopFormat(isSupported = (t) => globalThis.MediaRecorder?.isTypeSupported?.(t)) {
  for (const [mime, ext] of [['video/mp4;codecs=avc1', 'mp4'], ['video/mp4', 'mp4'], ['video/webm;codecs=vp9', 'webm'], ['video/webm', 'webm']]) {
    if (isSupported(mime)) return { mime, ext };
  }
  return null;
}

// Tracé du voyage : avance adoucie, 12 % d'accélération, vitesse constante au milieu, 12 % de freinage.
export const ROUTE_RAMP = 0.12, ROUTE_CAM_MS = 180;
/** Avance du trait à l'horloge (indépendante des images rendues), null s'il n'y a pas de trait ou s'il est fini. */
export function routeProgressAt(route, now) {
  if (!route || route.progress >= 1) return null;
  const p = route.dur > 0 ? routeEase(clamp01((now - route.start) / route.dur)) : 1;
  return p < 1 ? p : null;
}
export function routeEase(x) {
  const e = ROUTE_RAMP, v = 1 / (1 - e);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x < e) return (v * x * x) / (2 * e);
  if (x > 1 - e) return 1 - (v * (1 - x) ** 2) / (2 * e);
  return v * (x - e / 2);
}

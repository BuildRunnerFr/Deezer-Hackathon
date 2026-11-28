// Dessin de la carte en Canvas 2D, porté de kickoff/maquettes/remotion/src/map/draw.ts.
// Deux passes :
// - drawBase : tout ce qui ne bouge qu'avec la caméra (fond, poussière, terrain, liens, points, pochettes, étiquettes).
//   map.js la garde dans un canvas hors écran et ne la refait que si la caméra ou le contenu change.
// - drawOverlay : ce qui s'anime caméra immobile (constellation qui scintille, trajet, survol, lecture).
// Pour tenir 16 ms par image : pochettes plafonnées (COVER_CAP), préparées une fois par palier de taille dans un
// canvas déjà arrondi et ombré, étiquettes à ombre floue préparées en sprites, points dessinés par lots de couleur.
import { clamp01, pointRadius, placeCovers, slicePath, gridQuery, continentFontSize, LRU, COVER_CAP } from './core.js';

/** Canvas hors écran (OffscreenCanvas si disponible). */
export function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(Math.max(1, w), Math.max(1, h));
  const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c;
}

/** '#A238FF' + 0.5 → 'rgba(162,56,255,0.5)' */
export function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

const TIERS = [48, 96, 192]; // paliers de taille des sprites de pochette, en pixels physiques
const tierFor = (dev) => (dev <= 56 ? 48 : dev <= 112 ? 96 : 192);

/**
 * @param {{ data: any, colors: Record<string,string>, fonts: Record<string,string>, coverUrl: (albumId:number)=>string, onChange?: ()=>void }} o
 */
export function createRenderer(o) {
  const { data, colors } = o;
  const N = data.nodes;
  const font = (role) => `${o.fonts[role] || 'sans-serif'}, system-ui, sans-serif`;
  const UI = font('ui'), TITLE = font('title');
  const S = new Float32Array(N.length * 2);
  let terrain = null;
  const continentsBySize = [...data.continents].sort((a, b) => (b.n || 0) - (a.n || 0));
  let destroyed = false;

  // poussière de fond, parallaxe lente (déterministe)
  const dust = (() => { let s = 12345; const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; return Array.from({ length: 700 }, () => [r() * 6000 - 3000, r() * 4000 - 2000, r()]); })();

  // ---------- images de pochettes ----------
  const images = new LRU(900); // albumId → HTMLImageElement chargée
  const failed = new Set();
  const inflight = new Map(); // albumId → Image
  let queue = [];
  const MAX_INFLIGHT = 16;
  function pump() {
    while (inflight.size < MAX_INFLIGHT && queue.length) {
      const id = queue.shift();
      if (images.has(id) || inflight.has(id) || failed.has(id)) continue;
      const img = new Image();
      img.decoding = 'async';
      inflight.set(id, img);
      img.onload = () => { inflight.delete(id); if (destroyed) return; images.set(id, img); pump(); o.onChange?.(); };
      img.onerror = () => { inflight.delete(id); failed.add(id); pump(); };
      img.src = o.coverUrl(id);
    }
  }
  /** Remplace la file d'attente par les pochettes voulues maintenant (les plus prioritaires d'abord). */
  function want(ids) {
    queue = ids.filter((id) => !images.has(id) && !inflight.has(id) && !failed.has(id));
    pump();
  }

  // ---------- sprites de pochettes ----------
  const sprites = new Map(TIERS.map((t) => [t, new LRU(t === 48 ? 1500 : t === 96 ? 500 : 140)]));
  let missingSprites = 0;
  function buildSprite(img, tier) {
    const pad = Math.ceil(tier * 0.32), side = tier + 2 * pad;
    const cv = makeCanvas(side, side), c = cv.getContext('2d');
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = tier * 0.25; c.shadowOffsetY = tier * 0.06;
    c.beginPath(); c.roundRect(pad, pad, tier, tier, tier * 0.12); c.fillStyle = '#111'; c.fill();
    c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0;
    c.save(); c.clip(); c.drawImage(img, pad, pad, tier, tier); c.restore();
    return { cv, tier, pad, side };
  }
  /** Sprite pour une pochette affichée à devSize pixels physiques ; en construit un si le budget le permet. */
  function sprite(albumId, devSize, budget) {
    const tier = tierFor(devSize);
    let s = sprites.get(tier).get(albumId);
    if (s) return s;
    const img = images.get(albumId);
    if (img && budget.left > 0) {
      const t0 = performance.now();
      s = buildSprite(img, tier);
      sprites.get(tier).set(albumId, s);
      budget.left -= performance.now() - t0;
      return s;
    }
    if (img) missingSprites++; // image là mais budget épuisé : il faudra une image de plus
    for (const t of TIERS) { const other = sprites.get(t).get(albumId); if (other) return other; } // un autre palier, en attendant
    return null;
  }

  // ---------- sprites de texte (ombre floue calculée une fois) ----------
  const texts = new LRU(500);
  const measure = makeCanvas(8, 8).getContext('2d');
  function textSprite(str, fnt, color, blur, dpr) {
    const key = `${fnt}|${str}|${color}|${blur}|${dpr}`;
    let s = texts.get(key);
    if (s) return s;
    measure.font = fnt;
    const m = measure.measureText(str);
    const asc = m.actualBoundingBoxAscent || parseFloat(fnt) * 0.8, desc = m.actualBoundingBoxDescent || parseFloat(fnt) * 0.2;
    const pad = Math.ceil(blur * 1.6 + 2);
    const w = Math.ceil(m.width + 2 * pad), h = Math.ceil(asc + desc + 2 * pad);
    const cv = makeCanvas(Math.ceil(w * dpr), Math.ceil(h * dpr)), c = cv.getContext('2d');
    c.scale(dpr, dpr); c.font = fnt; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    if (blur) { c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = blur * dpr; }
    c.fillStyle = color; c.fillText(str, pad, pad + asc);
    s = { cv, w, h, cx: w / 2, cy: pad + (asc - desc) / 2, pad, textW: m.width };
    texts.set(key, s);
    return s;
  }
  // Nom tronqué pour tenir dans une largeur (mis en cache).
  const fits = new LRU(800);
  function fitText(c, str, w) {
    const key = `${c.font}|${str}|${Math.round(w / 6)}`;
    let v = fits.get(key);
    if (v !== undefined) return v;
    v = str;
    if (c.measureText(str).width > w) { let t = str; while (t.length > 2 && c.measureText(t + '…').width > w) t = t.slice(0, -1); v = t + '…'; }
    fits.set(key, v);
    return v;
  }

  // ---------- terrain coloré, flouté, calculé une fois ----------
  function buildTerrain() {
    const b = data.bounds;
    const x0 = b.minX - 220, y0 = b.minY - 220, x1 = b.maxX + 220, y1 = b.maxY + 220;
    const s = 0.9, w = Math.ceil((x1 - x0) * s), h = Math.ceil((y1 - y0) * s);
    const a = makeCanvas(w, h), c = a.getContext('2d');
    // Mélange normal et non additif : plusieurs couleurs de genre du kit sont des pastels presque blancs, et
    // additionnées sur 4 000 artistes elles viraient au blanc. Ici, une zone dense prend la teinte de son genre.
    for (const n of N) {
      const x = (n.x - x0) * s, y = (n.y - y0) * s, r = (34 + n.pop * 30) * s;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, hexA(n.col, 0.10)); g.addColorStop(1, hexA(n.col, 0));
      c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    const out = makeCanvas(w, h), cb = out.getContext('2d');
    cb.filter = 'blur(18px)';
    if (cb.filter === 'blur(18px)') cb.drawImage(a, 0, 0);
    else {
      // Pas de filtre Canvas (Safari) : réduire puis agrandir donne un flou comparable.
      const k = 1 / 10, sm = makeCanvas(Math.ceil(w * k), Math.ceil(h * k)), cs = sm.getContext('2d');
      cs.imageSmoothingQuality = 'high'; cs.drawImage(a, 0, 0, sm.width, sm.height);
      cb.imageSmoothingQuality = 'high'; cb.drawImage(sm, 0, 0, w, h);
    }
    terrain = { cv: out, x0, y0, s };
  }

  const glows = new Map();
  function glowSprite(color) {
    let g = glows.get(color);
    if (g) return g;
    const R = 64, cv = makeCanvas(2 * R, 2 * R), c = cv.getContext('2d');
    const gr = c.createRadialGradient(R, R, 0, R, R, R);
    gr.addColorStop(0, hexA(color, 0.95)); gr.addColorStop(0.18, hexA(color, 0.45)); gr.addColorStop(1, hexA(color, 0));
    c.fillStyle = gr; c.fillRect(0, 0, 2 * R, 2 * R);
    glows.set(color, cv);
    return cv;
  }

  const visible = [];
  const pointLots = [];
  let lastPlacements = [];

  /**
   * Passe de fond. view = { W, H, dpr, cam } ; scene : voir map.js.
   * @returns {{ idx:number, sx:number, sy:number, size:number, a:number }[]} pochettes placées
   */
  function drawBase(c, scene, view, opts = {}) {
    if (!terrain) buildTerrain();
    const { W, H, dpr, cam } = view; const z = cam.z;
    const dim = scene.dim || 0, lit = scene.lit, hl = scene.highlight ?? -1;
    const mineA = scene.mineAlpha || 0;
    const budget = { left: opts.budgetMs ?? 6 };
    // opts.profile : temps de chaque couche, rendu effectif compris (lecture d'un pixel après chaque couche)
    const prof = opts.profile;
    let tp = prof ? performance.now() : 0;
    const mark = prof ? (name) => { c.getImageData(0, 0, 1, 1); const t = performance.now(); prof[name] = (prof[name] || 0) + t - tp; tp = t; } : () => {};
    missingSprites = 0;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.fillStyle = colors.bg; c.fillRect(0, 0, W, H);

    // poussière (parallaxe), par paliers d'opacité
    const zp = Math.pow(z, 0.35);
    for (let lvl = 0; lvl < 4; lvl++) {
      c.fillStyle = `rgba(255,255,255,${0.05 + (lvl + 0.5) * 0.03})`; c.beginPath();
      for (const [x, y, k] of dust) {
        if (Math.min(3, Math.floor(k * 4)) !== lvl) continue;
        const p = 0.25 + k * 0.2;
        let sx = ((x - cam.x * p) * zp + W / 2) % 3000, sy = ((y - cam.y * p) * zp + H / 2) % 2000;
        if (sx < 0) sx += 3000; if (sy < 0) sy += 2000;
        if (sx > W || sy > H) continue;
        c.rect(sx, sy, 1 + k, 1 + k);
      }
      c.fill();
    }

    mark('fond+poussiere');
    // terrain : on ne lit que la partie visible de l'image
    {
      const T = terrain;
      const a = (0.7 - 0.45 * clamp01((z - 1.4) / 3)) * (1 - dim * 0.55);
      const wx0 = cam.x - W / 2 / z, wy0 = cam.y - H / 2 / z;
      let sx0 = (wx0 - T.x0) * T.s, sy0 = (wy0 - T.y0) * T.s, sw = (W / z) * T.s, sh = (H / z) * T.s;
      let dx = 0, dy = 0, dw = W, dh = H;
      if (sx0 < 0) { dx = (-sx0 / sw) * W; dw -= dx; sw += sx0; sx0 = 0; }
      if (sy0 < 0) { dy = (-sy0 / sh) * H; dh -= dy; sh += sy0; sy0 = 0; }
      if (sx0 + sw > T.cv.width) { const cut = sx0 + sw - T.cv.width; dw -= (cut / sw) * dw; sw -= cut; }
      if (sy0 + sh > T.cv.height) { const cut = sy0 + sh - T.cv.height; dh -= (cut / sh) * dh; sh -= cut; }
      if (sw > 1 && sh > 1 && dw > 0 && dh > 0) { c.globalAlpha = a; c.drawImage(T.cv, sx0, sy0, sw, sh, dx, dy, dw, dh); c.globalAlpha = 1; }
    }

    mark('terrain');
    // positions écran
    for (let i = 0; i < N.length; i++) { S[i * 2] = W / 2 + (N[i].x - cam.x) * z; S[i * 2 + 1] = H / 2 + (N[i].y - cam.y) * z; }
    const on = (i, m) => S[i * 2] > -m && S[i * 2] < W + m && S[i * 2 + 1] > -m && S[i * 2 + 1] < H + m;
    visible.length = 0;
    const mw = 80 / z;
    gridQuery(data.grid, cam.x - W / 2 / z - mw, cam.y - H / 2 / z - mw, cam.x + W / 2 / z + mw, cam.y + H / 2 / z + mw, visible);

    // liens
    const la = (0.05 + 0.04 * clamp01((z - 0.8) / 1.5) - 0.04 * clamp01((z - 2.5) / 3)) * (1 - dim * 0.6);
    // Un trait d'au plus un pixel physique suit le chemin rapide du moteur (« hairline ») : 61 ms → quelques ms à DPR 2.
    // Au-delà, on garde ce trait fin et on compense la largeur perdue par l'opacité.
    const devW = Math.min(1.4, 0.6 + z * 0.08) * dpr;
    c.lineWidth = Math.min(devW, 1) / dpr; c.strokeStyle = `rgba(255,255,255,${Math.min(1, la * Math.max(1, devW))})`; c.beginPath();
    for (const [a, b] of data.links) {
      // rejet exact : les deux bouts du même côté hors de l'écran, le segment ne peut pas le traverser
      const ax = S[a * 2], ay = S[a * 2 + 1], bx = S[b * 2], by = S[b * 2 + 1];
      if ((ax < 0 && bx < 0) || (ax > W && bx > W) || (ay < 0 && by < 0) || (ay > H && by > H)) continue;
      c.moveTo(ax, ay); c.lineTo(bx, by);
    }
    c.stroke();

    mark('liens');
    // lignes des constellations
    for (const L of scene.layers || []) {
      if (L.alpha <= 0 || L.order.length < 2) continue;
      c.strokeStyle = hexA(L.color, 0.7 * L.alpha); c.lineWidth = 2; c.beginPath();
      L.order.forEach((i, k) => (k ? c.lineTo(S[i * 2], S[i * 2 + 1]) : c.moveTo(S[i * 2], S[i * 2 + 1])));
      c.stroke();
    }

    // points, par lots (couleur × palier d'opacité) ; les artistes mis en valeur à part
    const nb = data.palette.length * 3;
    for (let k = 0; k < nb; k++) (pointLots[k] ||= []).length = 0;
    const special = [];
    const rz = Math.min(2.2, Math.pow(z, 0.45));
    for (const i of visible) {
      if (!on(i, 10)) continue;
      if (i === hl || (lit && lit.has(i))) { special.push(i); continue; }
      pointLots[N[i].ci * 3 + N[i].bucket].push(i);
    }
    for (let k = 0; k < nb; k++) {
      const lot = pointLots[k]; if (!lot.length) continue;
      c.globalAlpha = (0.55 + ((k % 3) * 0.33 + 0.16) * 0.45) * (1 - dim * 0.75);
      c.fillStyle = data.palette[(k / 3) | 0]; c.beginPath();
      for (const i of lot) { const r = (1.1 + N[i].pop * 2.6) * rz, x = S[i * 2], y = S[i * 2 + 1]; c.moveTo(x + r, y); c.arc(x, y, r, 0, 6.2832); }
      c.fill();
    }
    for (const i of special) {
      const h = i === hl ? 1 : 0;
      c.globalAlpha = 0.55 + N[i].pop * 0.45;
      c.fillStyle = h ? '#FFFFFF' : N[i].col; c.beginPath(); c.arc(S[i * 2], S[i * 2 + 1], pointRadius(N[i].pop, z, h), 0, 6.2832); c.fill();
    }
    c.globalAlpha = 1;

    mark('points');
    // pochettes
    const placed = placeCovers({ nodes: N, S, candidates: visible, z, W, H, cap: opts.cap ?? COVER_CAP, boost: scene.coverBoost ?? 1, priority: scene.priority });
    want(placed.map((p) => N[p.idx].c));
    let lastFont = '';
    for (let k = placed.length - 1; k >= 0; k--) {
      const p = placed[k], n = N[p.idx];
      const size = p.size, x = p.sx - size / 2, y = p.sy - size / 2;
      const keep = p.idx === hl || (lit && lit.has(p.idx));
      const alpha = p.a * (keep ? 1 : 1 - dim * 0.7);
      const s = sprite(n.c, size * dpr, budget);
      if (!s) continue;
      const sc = size / s.tier;
      c.globalAlpha = alpha;
      c.drawImage(s.cv, x - s.pad * sc, y - s.pad * sc, s.side * sc, s.side * sc);
      if (p.idx === hl) { c.strokeStyle = '#FFFFFF'; c.lineWidth = 2.5; c.beginPath(); c.roundRect(x - 3, y - 3, size + 6, size + 6, Math.max(3, size * 0.12) + 3); c.stroke(); }
      if (size > 54 && (scene.labelScale ?? 1) > 0) {
        c.globalAlpha = alpha * clamp01((size - 54) / 16);
        const f = `700 ${Math.round(Math.min(17, 11 + size * 0.05))}px ${UI}`;
        if (f !== lastFont) { c.font = f; lastFont = f; c.fillStyle = '#FFFFFF'; c.textAlign = 'center'; c.textBaseline = 'top'; }
        c.fillText(fitText(c, n.n, size + 30), p.sx, y + size + 7);
      }
    }
    c.globalAlpha = 1;

    mark('pochettes');
    // étiquettes de continents, puis de quartiers quand on zoome
    const ls = scene.labelScale ?? 1;
    const ca = (1 - clamp01((z - 1.25) / 1.0)) * (1 - dim * 0.8) * (1 - mineA * 0.6) * ls;
    if (ca > 0.01) {
      // du plus gros continent au plus petit ; une étiquette qui en chevaucherait une déjà posée est sautée
      const taken = [];
      for (const t of continentsBySize) {
        const x = W / 2 + (t.x - cam.x) * z, y = H / 2 + (t.y - cam.y) * z;
        const s = textSprite(t.name, `800 ${continentFontSize(t)}px ${TITLE}`, '#FFFFFF', 18, dpr);
        if (x + s.w < 0 || x - s.w > W || y + s.h < 0 || y - s.h > H) continue;
        const bx = [x - s.textW / 2 - 6, y - s.cy + s.pad - 2, x + s.textW / 2 + 6, y - s.cy + s.h - s.pad + 2];
        if (taken.some((b) => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1])) continue;
        taken.push(bx);
        c.globalAlpha = ca; c.drawImage(s.cv, x - s.cx, y - s.cy, s.w, s.h);
      }
    }
    const da = clamp01((z - 1.2) / 0.7) * (1 - clamp01((z - 5.5) / 2.5)) * (1 - dim * 0.8) * ls;
    if (da > 0.01) {
      const fs = Math.round(24 + Math.min(14, z * 2.2));
      for (const t of data.districts) {
        const x = W / 2 + (t.x - cam.x) * z, y = H / 2 + (t.y - cam.y) * z - 4;
        if (x < -200 || x > W + 200 || y < -60 || y > H + 60) continue;
        const s = textSprite(t.name.toUpperCase(), `800 ${fs}px ${TITLE}`, '#FFFFFF', 14, dpr);
        c.globalAlpha = da * 0.95; c.drawImage(s.cv, x - s.cx, y - s.cy, s.w, s.h);
      }
    }
    c.globalAlpha = 1;

    // noms des artistes des constellations (sans chevauchement)
    const boxes = [];
    for (const L of scene.layers || []) {
      if (L.alpha <= 0) continue;
      for (const i of L.order) {
        const x = S[i * 2], y = S[i * 2 + 1];
        if (x < -50 || x > W + 50 || y < -50 || y > H + 50) continue;
        const s = textSprite(N[i].n, `700 19px ${UI}`, L.color, 8, dpr);
        const bx = [x + 14, y - 26, x + 18 + s.textW, y - 2];
        if (boxes.some((b) => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1])) continue;
        boxes.push(bx);
        c.globalAlpha = L.alpha; c.drawImage(s.cv, x + 14 - s.pad, y - 14 - s.cy, s.w, s.h);
      }
    }
    c.globalAlpha = 1;
    mark('etiquettes');
    lastPlacements = placed;
    return placed;
  }

  /** Passe animée, par-dessus la passe de fond. now = performance.now(). */
  function drawOverlay(c, scene, view, now) {
    const { W, H, dpr, cam } = view; const z = cam.z;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sc = (i) => [W / 2 + (N[i].x - cam.x) * z, H / 2 + (N[i].y - cam.y) * z];
    const P = (pts) => pts.map(([x, y]) => [W / 2 + (x - cam.x) * z, H / 2 + (y - cam.y) * z]);
    const line = (pts) => { c.beginPath(); pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y))); };

    // constellations : halo et étoile à quatre branches qui scintillent
    for (const L of scene.layers || []) {
      if (L.alpha <= 0) continue;
      const g = glowSprite(L.color);
      L.order.forEach((i, k) => {
        const [x, y] = sc(i);
        if (x < -60 || x > W + 60 || y < -60 || y > H + 60) return;
        const tw = 0.8 + 0.2 * Math.sin(now * 0.0075 + k * 1.7), R = 46 * tw;
        c.globalAlpha = L.alpha; c.drawImage(g, x - R, y - R, 2 * R, 2 * R);
        c.fillStyle = L.color; c.beginPath();
        c.moveTo(x, y - 14 * tw); c.lineTo(x + 3, y); c.lineTo(x, y + 14 * tw); c.lineTo(x - 3, y); c.closePath();
        c.moveTo(x - 14 * tw, y); c.lineTo(x, y + 3); c.lineTo(x + 14 * tw, y); c.lineTo(x, y - 3); c.closePath(); c.fill();
        c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(x, y, 4, 0, 6.2832); c.fill();
      });
      c.globalAlpha = 1;
    }

    // ancien trajet, en pointillés
    if (scene.ghost && scene.ghost.a > 0 && scene.ghost.pts.length > 1) {
      line(P(scene.ghost.pts));
      c.strokeStyle = `rgba(255,255,255,${0.55 * scene.ghost.a})`; c.lineWidth = 2.5; c.setLineDash([4, 10]); c.lineCap = 'round'; c.stroke(); c.setLineDash([]);
    }
    // trajet en cours, dessiné jusqu'à progress
    const R = scene.route;
    if (R && R.pts.length > 1) {
      const pts = P(slicePath(R.pts, R.cum, R.progress));
      line(pts); c.lineJoin = 'round'; c.lineCap = 'round';
      c.strokeStyle = hexA(colors.purple, 0.35); c.lineWidth = 18; c.stroke();
      c.strokeStyle = colors.purple; c.lineWidth = 6; c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2; c.setLineDash([3, 14]); c.lineDashOffset = -now * 0.045; c.stroke(); c.setLineDash([]);
      const [x0, y0] = pts[0];
      c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(x0, y0, 9, 0, 6.2832); c.fill();
      c.fillStyle = colors.purple; c.beginPath(); c.arc(x0, y0, 5, 0, 6.2832); c.fill();
    }
    if (R) for (const s of R.stops) {
      const a = clamp01((R.progress - s.t) * 12 + 1);
      if (a <= 0) continue;
      const [x, y] = sc(s.idx);
      c.globalAlpha = a; c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(x, y, 7, 0, 6.2832); c.fill();
      c.fillStyle = colors.purple; c.beginPath(); c.arc(x, y, 4, 0, 6.2832); c.fill(); c.globalAlpha = 1;
    }

    // arrivée d'un vol : anneau qui pulse quelques secondes
    if (scene.marker) {
      const [x, y] = sc(scene.marker.idx);
      const pr = ((now - scene.marker.start) % 1000) / 1000;
      c.globalAlpha = 1 - pr; c.strokeStyle = colors.purple; c.lineWidth = 3; c.beginPath(); c.arc(x, y, 14 + pr * 36, 0, 6.2832); c.stroke(); c.globalAlpha = 1;
    }

    // survol : la pochette grossit (dessinée nette depuis l'image), sinon un anneau autour du point
    const placed = lastPlacements;
    const hv = scene.hover;
    if (hv && hv.idx >= 0) {
      const p = placed.find((q) => q.idx === hv.idx);
      const n = N[hv.idx];
      if (p) {
        const size = p.size * (1 + 0.55 * hv.k), x = p.sx - size / 2, y = p.sy - size / 2, r = Math.max(3, size * 0.12);
        const img = images.get(n.c);
        c.save();
        c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = size * 0.25 * dpr; c.shadowOffsetY = size * 0.06 * dpr;
        c.beginPath(); c.roundRect(x, y, size, size, r); c.fillStyle = '#111'; c.fill();
        c.restore();
        if (img) { c.save(); c.beginPath(); c.roundRect(x, y, size, size, r); c.clip(); c.drawImage(img, x, y, size, size); c.restore(); }
        c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 2; c.beginPath(); c.roundRect(x - 2, y - 2, size + 4, size + 4, r + 2); c.stroke();
      } else {
        const [x, y] = sc(hv.idx);
        c.strokeStyle = '#FFFFFF'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, pointRadius(n.pop, z) + 4 + 3 * hv.k, 0, 6.2832); c.stroke();
      }
    }

    // titre en lecture : anneau qui pulse et barres « beat », ou étiquette épinglée au bord si l'artiste est hors cadre
    const pl = scene.playing;
    if (pl && pl.idx >= 0) {
      const [x, y] = sc(pl.idx);
      const p = placed.find((q) => q.idx === pl.idx);
      let half = p ? p.size / 2 : 6;
      if (p && hv?.idx === pl.idx) half *= 1 + 0.55 * hv.k;
      const amp = pl.amp;
      if (x > -half && x < W + half && y > -half && y < H + half) {
        const e = half + 6 + amp * 10;
        c.strokeStyle = hexA(colors.purple, 0.85); c.lineWidth = 3 + amp * 4; c.beginPath(); c.roundRect(x - e, y - e, 2 * e, 2 * e, half * 0.24 + 8); c.stroke();
        const bw = Math.max(5, half * 0.1);
        pl.bins.forEach((v, k) => {
          const hh = Math.max(bw, half * 0.9 * (0.25 + v * 1.6)), bx = x - half - 24 - k * (bw + 4) - bw / 2;
          c.fillStyle = k % 2 ? colors.purple300 : colors.purple; c.beginPath(); c.ellipse(bx, y, bw / 2, hh / 2, 0, 0, 6.2832); c.fill();
        });
      } else {
        const m = 70, dx = x - W / 2, dy = y - H / 2;
        const k = Math.min((W / 2 - m - 160) / Math.abs(dx || 1), (H / 2 - m) / Math.abs(dy || 1));
        const px = W / 2 + dx * k, py = H / 2 + dy * k, ang = Math.atan2(dy, dx);
        c.save(); c.translate(px, py);
        c.font = `700 20px ${UI}`; const t1 = c.measureText(pl.title).width;
        c.font = `500 17px ${UI}`; const t2 = c.measureText(pl.artist).width;
        const bwid = Math.max(t1, t2) + 96;
        c.fillStyle = 'rgba(0,0,0,0.92)'; c.beginPath(); c.roundRect(-bwid / 2, -34, bwid, 68, 34); c.fill();
        c.strokeStyle = hexA(colors.purple, 0.9); c.lineWidth = 2; c.stroke();
        c.fillStyle = colors.purple; c.beginPath(); c.arc(-bwid / 2 + 34, 0, 20 + amp * 4, 0, 6.2832); c.fill();
        for (let b = 0; b < 3; b++) { const hh = 8 + (pl.bins[b] || 0) * 30; c.fillStyle = '#FFFFFF'; c.beginPath(); c.ellipse(-bwid / 2 + 26 + b * 8, 0, 2.6, hh / 2, 0, 0, 6.2832); c.fill(); }
        c.textAlign = 'left'; c.textBaseline = 'alphabetic';
        c.fillStyle = '#FFFFFF'; c.font = `700 20px ${UI}`; c.fillText(pl.title, -bwid / 2 + 66, -4);
        c.fillStyle = colors.mute; c.font = `500 17px ${UI}`; c.fillText(pl.artist, -bwid / 2 + 66, 19);
        c.rotate(ang); c.fillStyle = colors.purple; c.beginPath();
        const ex = Math.abs(Math.cos(ang)) * (bwid / 2) + Math.abs(Math.sin(ang)) * 34 + 8;
        c.moveTo(ex + 14, 0); c.lineTo(ex, -9); c.lineTo(ex, 9); c.closePath(); c.fill();
        c.restore();
      }
    }
    c.globalAlpha = 1;
  }

  /** Charge en avance les pochettes d'une vue future (destination d'un vol). */
  function prefetch(view, scene) {
    const { W, H, cam } = view; const z = cam.z;
    const S2 = new Float32Array(N.length * 2);
    const cand = gridQuery(data.grid, cam.x - W / 2 / z, cam.y - H / 2 / z, cam.x + W / 2 / z, cam.y + H / 2 / z);
    for (const i of cand) { S2[i * 2] = W / 2 + (N[i].x - cam.x) * z; S2[i * 2 + 1] = H / 2 + (N[i].y - cam.y) * z; }
    const placed = placeCovers({ nodes: N, S: S2, candidates: cand, z, W, H, priority: scene.priority });
    const ids = placed.map((p) => N[p.idx].c);
    queue = [...ids.filter((id) => !images.has(id) && !inflight.has(id) && !failed.has(id)), ...queue];
    pump();
    return ids;
  }

  return {
    drawBase, drawOverlay, prefetch,
    get placements() { return lastPlacements; },
    /** Travail en attente : images en cours de chargement et sprites pas encore préparés à la dernière image. */
    pending: () => inflight.size + queue.length + missingSprites,
    /** Des sprites manquent alors que leur image est chargée : une image de plus les préparera. */
    missingBuildable: () => missingSprites > 0,
    hasImage: (albumId) => images.has(albumId) || failed.has(albumId),
    clearText() { texts.clear(); fits.clear(); },
    destroy() { destroyed = true; queue = []; for (const img of inflight.values()) img.src = ''; inflight.clear(); images.clear(); for (const l of sprites.values()) l.clear(); texts.clear(); },
  };
}

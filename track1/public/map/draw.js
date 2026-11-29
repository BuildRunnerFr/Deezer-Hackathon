// Dessin de la carte en Canvas 2D, porté de kickoff/maquettes/remotion/src/map/draw.ts.
// Deux passes :
// - drawBase : tout ce qui ne bouge qu'avec la caméra (fond, poussière, terrain, liens, points, pochettes, étiquettes).
//   map.js la garde dans un canvas hors écran et ne la refait que si la caméra ou le contenu change.
// - drawOverlay : ce qui s'anime caméra immobile (constellation qui scintille, trajet, survol, lecture).
// Pour tenir 16 ms par image : pochettes plafonnées (COVER_CAP), préparées une fois par palier de taille dans un
// canvas déjà arrondi et ombré, étiquettes à ombre floue préparées en sprites, points dessinés par lots de couleur.
import { createFar, farAlpha } from './far.js';
import { drawPerso, persoLabels, persoLabelFont } from './perso.js';
import { clamp01, pointRadius, placeCovers, placeSmallCovers, hoverSize, arcControl, slicePath, gridQuery, LRU, COVER_CAP, SMALL_CAP, staggerAlpha, revealFloor } from './core.js';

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
/** Nombre maximal d'artistes invités (absents de la carte, ajoutés par map.addGuest). */
export const GUEST_ROOM = 16;

export function createRenderer(o) {
  const { data, colors } = o;
  const N = data.nodes;
  const font = (role) => `${o.fonts[role] || 'sans-serif'}, system-ui, sans-serif`;
  const UI = font('ui'), TITLE = font('title');
  // GUEST_ROOM places de plus : les artistes invités (map.addGuest) s'ajoutent à N après la création du dessin
  const S = new Float32Array((N.length + GUEST_ROOM) * 2);
  let terrain = null;
  const continentsBySize = [...data.continents].sort((a, b) => (b.n || 0) - (a.n || 0));
  const districtsBySize = [...data.districts].sort((a, b) => (b.n || 0) - (a.n || 0));
  const SMALL = font('small');
  let destroyed = false;
  const SHOW_TERRAIN = false; // halo flou sous les genres, retiré le 28 nov. (la galaxie est faite de pochettes)
  // couche des pochettes, une par artiste, à tous les zooms (far.js)
  const far = createFar({ data, S, makeCanvas, titleFont: TITLE, atlasUrl: o.atlasUrl, atlasIndexUrl: o.atlasIndexUrl, onChange: () => o.onChange?.() });

  // poussière de fond, parallaxe lente (déterministe)
  // Ciel en profondeur : trois couches d'étoiles de fond, chacune une tuile de 512 px préparée une fois par densité de
  // pixels, qui glisse à 6 %, 18 % et 40 % du déplacement de la caméra à l'écran (parallaxe). Graine fixe : même ciel partout.
  const DEEP = [{ f: 0.06, n: 300, r: 0.5 }, { f: 0.18, n: 130, r: 0.8 }, { f: 0.4, n: 46, r: 1.25 }], TILE = 512;
  // Étoiles d'une tuile, tirées une fois : [x, y, rayon, palier de couleur]. Dessinées en petits carrés (disques au-delà
  // d'un pixel physique) groupés par palier : le coût suit le nombre d'étoiles, pas la surface de l'écran (DPR 2).
  const DEEP_TONES = 6;
  const deepStars = (() => {
    let seed = 20261128;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    return DEEP.map((d) => Array.from({ length: d.n }, () => {
      const a = 0.18 + rnd() * 0.5, r = d.r * (0.6 + rnd() * 0.8), x = rnd() * TILE, y = rnd() * TILE;
      return [x, y, r, Math.min(DEEP_TONES - 1, Math.floor(((a - 0.18) / 0.5) * DEEP_TONES))];
    }));
  })();
  const toneColor = (k) => { const a = 0.18 + ((k + 0.5) / DEEP_TONES) * 0.5; return `rgba(${222 + (k % 3) * 9},${226 + (k % 2) * 12},255,${a.toFixed(3)})`; };
  const deepPaths = Array.from({ length: DEEP_TONES }, () => []);
  /** Les trois couches, tuile répétée sur l'écran avec leur parallaxe. */
  function drawDeep(c, W, H, dpr, cam, alpha = 1) {
    for (const l of deepPaths) l.length = 0;
    DEEP.forEach((d, k) => {
      let ox = (-cam.x * cam.z * d.f) % TILE, oy = (-cam.y * cam.z * d.f) % TILE;
      if (ox > 0) ox -= TILE; if (oy > 0) oy -= TILE;
      for (let ty = oy; ty < H; ty += TILE) for (let tx = ox; tx < W; tx += TILE) {
        for (const st of deepStars[k]) {
          const x = tx + st[0], y = ty + st[1];
          if (x < -2 || x > W + 2 || y < -2 || y > H + 2) continue;
          deepPaths[st[3]].push(x, y, st[2]);
        }
      }
    });
    c.globalAlpha = alpha;
    const px = 1 / dpr;
    for (let k = 0; k < DEEP_TONES; k++) {
      const l = deepPaths[k]; if (!l.length) continue;
      c.fillStyle = toneColor(k); c.beginPath();
      for (let i = 0; i < l.length; i += 3) {
        const x = l[i], y = l[i + 1], r = l[i + 2];
        if (r * dpr < 0.9) { const h = Math.max(px, r * 1.6) / 2; c.rect(x - h, y - h, 2 * h, 2 * h); }
        else { c.moveTo(x + r, y); c.arc(x, y, r, 0, 6.2832); }
      }
      c.fill();
    }
    c.globalAlpha = 1;
  }
  // Vignettage : transparent jusqu'à 45 % du demi-diagonal, puis noir à 70 % ; dégradé gardé tant que la taille ne change pas.
  let vignette = null;
  function drawVignette(c, W, H, dpr) {
    // préparé une fois par taille, à la résolution physique, puis copié 1:1 (plus rapide qu'un dégradé à chaque image)
    if (!vignette || vignette.W !== W || vignette.H !== H || vignette.dpr !== dpr) {
      const cv = makeCanvas(Math.round(W * dpr), Math.round(H * dpr)), x = cv.getContext('2d');
      x.scale(dpr, dpr);
      const R = Math.hypot(W, H) / 2, g = x.createRadialGradient(W / 2, H / 2, R * 0.45, W / 2, H / 2, R);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.7)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      vignette = { W, H, dpr, cv };
    }
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(vignette.cv, 0, 0); c.restore();
  }

  // ---------- images de pochettes ----------
  /** Image décodée hors du fil principal (sans decode() ou en cas d'échec, l'image telle quelle). */
  const decoded = (img) => (typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve());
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
      // decode() avant de s'en servir : l'image est décodée hors du fil principal, pas au premier drawImage (tâche longue)
      img.onload = () => decoded(img).then(() => { inflight.delete(id); if (destroyed) return; images.set(id, img); writeThumb(id, img); pump(); o.onChange?.(); });
      img.onerror = () => { inflight.delete(id); failed.add(id); pump(); };
      img.src = o.coverUrl(id);
    }
  }
  /** Remplace la file d'attente par les pochettes voulues maintenant (les plus prioritaires d'abord). */
  function want(ids) {
    queue = ids.filter((id) => !images.has(id) && !inflight.has(id) && !failed.has(id));
    pump();
  }

  /** Charge tout de suite la grande image d'une pochette (survol d'une petite). */
  function need(id) {
    if (images.has(id) || inflight.has(id) || failed.has(id)) return;
    queue.unshift(id); pump();
  }

  // ---------- vignettes des petites pochettes : un atlas de cases de 40 px physiques, déjà arrondies ----------
  // Chaque pochette y est copiée une seule fois ; l'image source est ensuite libérée. Les vignettes de la vue passent
  // d'abord, puis toutes les autres en tâche de fond (des plus suivis aux moins suivis).
  const TH = 40, PER_ROW = 51, PER_PAGE = PER_ROW * PER_ROW;
  const thumbPages = [], thumbs = new Map(), thumbInflight = new Map(), thumbWanted = new Set();
  let thumbQueue = [], bgQueue = [], bgTimer = 0;
  const MAX_THUMB = 8;
  function writeThumb(id, img) {
    if (thumbs.has(id) || destroyed) return;
    const k = thumbs.size, pi = Math.floor(k / PER_PAGE), j = k % PER_PAGE;
    if (!thumbPages[pi]) { const cv = makeCanvas(PER_ROW * TH, PER_ROW * TH); thumbPages[pi] = { cv, c: cv.getContext('2d') }; }
    const { c } = thumbPages[pi], x = (j % PER_ROW) * TH, y = Math.floor(j / PER_ROW) * TH;
    c.save(); c.beginPath(); c.roundRect(x + 0.5, y + 0.5, TH - 1, TH - 1, TH * 0.14); c.clip(); c.drawImage(img, x, y, TH, TH); c.restore();
    thumbs.set(id, { cv: thumbPages[pi].cv, x, y });
  }
  function pumpThumbs() {
    while (thumbInflight.size < MAX_THUMB) {
      let id = thumbQueue.shift();
      if (id === undefined) id = bgQueue.shift();
      if (id === undefined) break;
      if (thumbs.has(id) || thumbInflight.has(id) || failed.has(id)) continue;
      const big = images.get(id);
      if (big) { writeThumb(id, big); continue; }
      const img = new Image();
      img.decoding = 'async';
      thumbInflight.set(id, img);
      img.onload = () => decoded(img).then(() => { thumbInflight.delete(id); if (destroyed) return; writeThumb(id, img); if (thumbWanted.has(id)) o.onChange?.(); pumpThumbs(); });
      img.onerror = () => { thumbInflight.delete(id); failed.add(id); pumpThumbs(); };
      img.src = o.coverUrl(id);
    }
  }
  function wantThumbs(ids) {
    thumbWanted.clear();
    for (const id of ids) thumbWanted.add(id);
    thumbQueue = ids.filter((id) => !thumbs.has(id) && !thumbInflight.has(id) && !failed.has(id));
    pumpThumbs();
  }
  bgTimer = setTimeout(() => { bgQueue = N.filter((n) => n.c).sort((a, b) => b.f - a.f).map((n) => n.c); pumpThumbs(); }, 1200);

  // ---------- sprites de pochettes ----------
  const sprites = new Map(TIERS.map((t) => [t, new LRU(t === 48 ? 1500 : t === 96 ? 500 : 140)]));
  let missingSprites = 0;
  let persoActive = false; // la galaxie personnelle s'anime (voir drawOverlay)
  let drawMisses = 0; // pochettes et vignettes placées mais pas encore chargées, dans la dernière passe de fond
  let revealCache = null; // passe de fond d'une apparition A ou B, sans masque (voir drawBase)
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
  function textSprite(str, fnt, color, blur, dpr, shadow = 'rgba(0,0,0,0.9)') {
    const key = `${fnt}|${str}|${color}|${blur}|${dpr}|${shadow}`;
    let s = texts.get(key);
    if (s) return s;
    measure.font = fnt;
    const m = measure.measureText(str);
    // taille en px lue dans la police (« 700 13px … » : parseFloat donnerait 700) ; un texte sans jambage a une descente de 0
    const px = Number(/(\d+(?:\.\d+)?)px/.exec(fnt)?.[1] || 16);
    const asc = m.actualBoundingBoxAscent ?? px * 0.8, desc = m.actualBoundingBoxDescent ?? px * 0.2;
    const pad = Math.ceil(blur * 1.6 + 2);
    const w = Math.ceil(m.width + 2 * pad), h = Math.ceil(asc + desc + 2 * pad);
    const cv = makeCanvas(Math.ceil(w * dpr), Math.ceil(h * dpr)), c = cv.getContext('2d');
    c.scale(dpr, dpr); c.font = fnt; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    if (blur) { c.shadowColor = shadow; c.shadowBlur = blur * dpr; }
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
    // halo retiré : seule l'emprise sert encore (calque du plan large), sans le flou qui coûtait ~100 ms au montage
    if (!SHOW_TERRAIN) { terrain = { cv: { width: w, height: h }, x0, y0, s }; return; }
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
  let lastPlacements = [], lastSmall = [], lastTaken = [];
  /**
   * Filtre de « Ma galaxie » : place TOUTES les pochettes retenues visibles à l'écran, à la même taille, sans
   * chevauchement. On part de la taille voulue et on la réduit (jusqu'à 28 px) tant que les écarts autour des vraies
   * positions (au plus 1,2 taille, puis davantage à la taille minimale, pour un quartier dense comme le rap) ne suffisent
   * pas à séparer les pochettes. Gardé tant que la vue ne bouge pas.
   */
  let filterCache = null;
  function placeFiltered(set, W, H, z, cam) {
    const key = `${W}|${H}|${z}|${cam.x}|${cam.y}|${set.size}`;
    if (filterCache && filterCache.set === set && filterCache.key === key) return filterCache.placed;
    const pts = [];
    for (const i of set) {
      const x = S[i * 2], y = S[i * 2 + 1];
      if (N[i].c && x > -20 && x < W + 20 && y > -20 && y < H + 20) pts.push({ idx: i, x0: x, y0: y });
    }
    let out = [];
    const MIN = 28;
    for (let size = Math.min(72, Math.max(44, 30 + 6 * z)); ; size = Math.max(MIN, size * 0.88)) {
      const gap = 6, need = size + gap, lim = size * (size <= MIN ? 6 : 1.2);
      for (const p of pts) { p.sx = p.x0; p.sy = p.y0; }
      let overlaps = 0;
      for (let it = 0; it < (size <= MIN ? 240 : 60); it++) {
        overlaps = 0;
        for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
          const A = pts[a], B = pts[b], dx = B.sx - A.sx, dy = B.sy - A.sy, ox = need - Math.abs(dx), oy = need - Math.abs(dy);
          if (ox <= 0 || oy <= 0) continue;
          overlaps++;
          // on sépare le long de l'axe le moins chevauché
          if (ox < oy) { const m = (ox / 2 + 0.5) * (dx < 0 ? -1 : 1); A.sx -= m; B.sx += m; } else { const m = (oy / 2 + 0.5) * (dy < 0 ? -1 : 1) || 0.5; A.sy -= m; B.sy += m; }
        }
        for (const p of pts) {
          p.sx = p.x0 + Math.max(-lim, Math.min(lim, p.sx - p.x0)); p.sy = p.y0 + Math.max(-lim, Math.min(lim, p.sy - p.y0));
          p.sx = Math.max(size / 2 + 4, Math.min(W - size / 2 - 4, p.sx)); p.sy = Math.max(size / 2 + 4, Math.min(H - size / 2 - 4, p.sy));
        }
        if (!overlaps) break;
      }
      out = pts.map((p) => ({ idx: p.idx, sx: p.sx, sy: p.sy, size }));
      if (!overlaps || size <= MIN) break;
    }
    filterCache = { set, key, placed: out };
    return out;
  }
  const covered = new Uint8Array(N.length + GUEST_ROOM);
  // Liens dessinés : pour chaque artiste, ses 3 liens vers les voisins les plus suivis (union). À 6 400 artistes, la toile
  // garde son allure avec 30 % de traits en moins ; les voisins mis en lumière au survol et au clic utilisent tous les liens.
  const shownLinks = (() => {
    if (!data.adj) return data.links;
    const keep = new Set(), out = [];
    for (let i = 0; i < N.length; i++) {
      const best = [...new Set(data.adj[i])].sort((p, q) => N[q].f - N[p].f || p - q).slice(0, 3);
      for (const j of best) { const key = i < j ? i * N.length + j : j * N.length + i; if (!keep.has(key)) { keep.add(key); out.push(i < j ? [i, j] : [j, i]); } }
    }
    return out;
  })();

  /** Points des artistes visibles, par lots (couleur × palier d'opacité) ; les artistes mis en valeur à part. */
  function drawPoints(c, scene, z, W, H, dim, lit, hl, pa = 1) {
    const on = (i, m) => S[i * 2] > -m && S[i * 2] < W + m && S[i * 2 + 1] > -m && S[i * 2 + 1] < H + m;
    // points, par lots (couleur × palier d'opacité) ; les artistes mis en valeur à part
    const nb = data.palette.length * 3;
    for (let k = 0; k < nb; k++) (pointLots[k] ||= []).length = 0;
    const special = [];
    const rz = Math.min(2.2, Math.pow(z, 0.45));
    for (const i of visible) {
      if (!on(i, 10)) continue;
      if (i === hl || (lit && lit.has(i))) { special.push(i); continue; }
      if (covered[i]) continue;
      pointLots[N[i].ci * 3 + N[i].bucket].push(i);
    }
    for (let k = 0; k < nb; k++) {
      const lot = pointLots[k]; if (!lot.length) continue;
      c.globalAlpha = (0.55 + ((k % 3) * 0.33 + 0.16) * 0.45) * (1 - dim * 0.75) * pa * (1 - 0.8 * (scene.filterA || 0));
      if (c.globalAlpha < 0.004) continue;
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
  }

  // ---------- calque du plan large ----------
  // Terrain, liens et points de toute la galaxie, rendus une fois au repos à ce zoom, sur fond transparent.
  // Il sert tant que le zoom reste proche (0,6 à 1,7 fois) et que rien d'autre ne change (estompage, mises en valeur).
  let still = null, stillTimer = 0, lastStillUse = 0, lastView = null, lastScene = null;
  const STILL_MAX_SIDE = 4096, STILL_MAX_AREA = 3.2;
  // Le surlignage (flyTo) n'y entre pas : dans ce calque il ne pose qu'un point blanc sous la pochette de l'artiste,
  // alors que l'en tenir compte jetait le calque pendant tout le vol. Le cadre blanc de sa pochette reste dessiné à part.
  const stillKey = (scene) => `${scene.perso?.kind || ''}|${scene.dim || 0}|${scene.filterA || 0}|${(scene.layers || []).map((L) => L.color + L.alpha).join(',')}|${far.version}`;
  function stillRect(view) {
    if (!terrain) return null;
    const T = terrain, z = view.cam.z, d = view.dpr;
    const x0 = T.x0, y0 = T.y0, w = T.cv.width / T.s, h = T.cv.height / T.s;
    const pw = Math.ceil(w * z * d), ph = Math.ceil(h * z * d);
    if (pw > STILL_MAX_SIDE || ph > STILL_MAX_SIDE || pw * ph > STILL_MAX_AREA * view.W * view.H * d * d) return null;
    return { x0, y0, w, h, pw, ph };
  }
  function stillFor(scene, view) {
    const s0 = still;
    if (!s0 || scene.reveal || scene.hidden || s0.dpr !== view.dpr || s0.lit !== scene.lit || s0.key !== stillKey(scene)) return null;
    const k = view.cam.z / s0.z;
    return k > 0.6 && k < 1.7 ? s0 : null;
  }
  function buildStill(scene, view) {
    const r = stillRect(view);
    if (!r) { still = null; return false; }
    const cv = still && still.cv.width === r.pw && still.cv.height === r.ph ? still.cv : makeCanvas(r.pw, r.ph);
    const c = cv.getContext('2d');
    const W = r.pw / view.dpr, H = r.ph / view.dpr, z = view.cam.z;
    drawBase(c, { ...scene, highlight: -1 }, { W, H, dpr: view.dpr, cam: { x: r.x0 + W / 2 / z, y: r.y0 + H / 2 / z, z } }, { worldOnly: true });
    still = { cv, z, x0: r.x0, y0: r.y0, dpr: view.dpr, lit: scene.lit, key: stillKey(scene) };
    return true;
  }
  /** Prépare le calque au repos, un peu après la dernière image fixe (jamais pendant un mouvement). */
  function scheduleStill(scene, view) {
    lastView = view; lastScene = scene;
    clearTimeout(stillTimer);
    if (destroyed) return;
    stillTimer = setTimeout(() => {
      if (destroyed || !lastView || performance.now() - lastStillUse < 150) return;
      const v = lastView, sc = lastScene;
      if (still && still.z === v.cam.z && still.dpr === v.dpr && still.lit === sc.lit && still.key === stillKey(sc)) return;
      if (sc.reveal || sc.hidden) return;
      buildStill(sc, v);
    }, 180);
  }

  /**
   * Passe de fond. view = { W, H, dpr, cam } ; scene : voir map.js.
   * @returns {{ idx:number, sx:number, sy:number, size:number, a:number }[]} pochettes placées
   */
  function drawBase(c, scene, view, opts = {}) {
    if (!terrain) buildTerrain();
    const { W, H, dpr, cam } = view; const z = cam.z;
    const dim = scene.dim || 0, lit = scene.lit, hl = scene.highlight ?? -1;
    // filtre de « Ma galaxie » : fa ∈ [0, 1], les pochettes de fset restent nettes, le reste descend à 20 %
    const fa = scene.filterA || 0, fset = fa > 0 ? scene.filter?.set : null, fout = (i) => (fset && !fset.has(i) ? 1 - 0.8 * fa : 1);
    const mineA = scene.mineAlpha || 0;
    const budget = { left: opts.budgetMs ?? 6 };
    // opts.profile : temps de chaque couche, rendu effectif compris (lecture d'un pixel après chaque couche)
    const prof = opts.profile;
    let tp = prof ? performance.now() : 0;
    const mark = prof ? (name) => { c.getImageData(0, 0, 1, 1); const t = performance.now(); prof[name] = (prof[name] || 0) + t - tp; tp = t; } : () => {};
    if (!opts.worldOnly) { missingSprites = 0; drawMisses = 0; }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    // worldOnly : seulement terrain, liens et points, sur fond transparent (calque du plan large, voir buildStill)
    const worldOnly = opts.worldOnly === true;
    if (worldOnly) c.clearRect(0, 0, W, H);
    else { c.fillStyle = colors.bg; c.fillRect(0, 0, W, H); }
    // carte cachée (étape 1, avant le son trouvé) : rien que le fond
    if (scene.hidden) { lastPlacements = []; lastSmall = []; lastTaken = []; return []; }
    // Apparition A ou B : la caméra est immobile, la passe de fond ne change pas d'une image à l'autre. On la garde une
    // fois dessinée et on ne repose que le masque (une copie au lieu de 6 400 pochettes par image, même rendu).
    // Elle n'est gardée que si rien n'y manquait (pochette ou vignette encore en chargement).
    if (!scene.reveal) revealCache = null;
    const rvKey = scene.reveal && scene.reveal.kind !== 'C' && !worldOnly && !prof
      ? `${W}|${H}|${dpr}|${cam.x}|${cam.y}|${z}|${stillKey(scene)}|${scene.highlight ?? -1}|${scene.priority?.size ?? 0}|${opts.deep !== false && scene.deep !== false}`
      : null;
    if (rvKey && revealCache && revealCache.key === rvKey) {
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'copy'; c.drawImage(revealCache.cv, 0, 0); c.restore();
      scene.reveal.deep = revealCache.deep; applyReveal(c, scene.reveal, view);
      lastPlacements = revealCache.placed; lastSmall = revealCache.small; lastTaken = revealCache.taken;
      return revealCache.placed;
    }

    // ciel en profondeur (désactivable pour la mesure : opts.deep === false)
    const deep = !worldOnly && opts.deep !== false && scene.deep !== false;
    if (deep && !scene.reveal) drawDeep(c, W, H, dpr, cam);

    mark('fond+ciel');
    // En mouvement (glisser, molette, vol) au plan large : terrain, liens et points viennent du calque préparé au repos,
    // décalé (et mis à l'échelle pendant un zoom) au lieu d'être redessinés. Pochettes et étiquettes restent dessinées.
    const cached = opts.motion && !worldOnly ? stillFor(scene, view) : null;
    // couche des pochettes : elle remplace les points dès que la planche est chargée ; liens et petites pochettes
    // nettes montent en zoomant (nearA)
    far.load();
    const nearA = 1 - farAlpha(z), farOn = far.ready;
    if (cached) {
      const k = z / cached.z, dw = cached.cv.width * k, dh = cached.cv.height * k;
      let dx = (W / 2 + (cached.x0 - cam.x) * z) * dpr, dy = (H / 2 + (cached.y0 - cam.y) * z) * dpr;
      if (k === 1) { dx = Math.round(dx); dy = Math.round(dy); }
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(cached.cv, dx, dy, dw, dh); c.restore();
      lastStillUse = performance.now();
    }
    // terrain : on ne lit que la partie visible de l'image
    // plus de halo flou sous la galaxie : elle est faite de pochettes (décision du 28 nov.)
    if (!cached && SHOW_TERRAIN) {
      const T = terrain;
      const a = (0.7 - 0.45 * clamp01((z - 1.4) / 3)) * (1 - dim * 0.55) * (1 - 0.8 * fa);
      const wx0 = cam.x - W / 2 / z, wy0 = cam.y - H / 2 / z;
      let sx0 = (wx0 - T.x0) * T.s, sy0 = (wy0 - T.y0) * T.s, sw = (W / z) * T.s, sh = (H / z) * T.s;
      let dx = 0, dy = 0, dw = W, dh = H;
      if (sx0 < 0) { dx = (-sx0 / sw) * W; dw -= dx; sw += sx0; sx0 = 0; }
      if (sy0 < 0) { dy = (-sy0 / sh) * H; dh -= dy; sh += sy0; sy0 = 0; }
      if (sx0 + sw > T.cv.width) { const cut = sx0 + sw - T.cv.width; dw -= (cut / sw) * dw; sw -= cut; }
      if (sy0 + sh > T.cv.height) { const cut = sy0 + sh - T.cv.height; dh -= (cut / sh) * dh; sh -= cut; }
      if (a > 0.005 && sw > 1 && sh > 1 && dw > 0 && dh > 0) {
        // image déjà floutée de 18 px : l'échantillonnage au plus proche ne se voit pas tant qu'un pixel du terrain
        // couvre moins de 6 pixels physiques, et il coûte bien moins que le bilinéaire sur tout l'écran
        c.imageSmoothingEnabled = (z * dpr) / T.s > 6;
        c.globalAlpha = a; c.drawImage(T.cv, sx0, sy0, sw, sh, dx, dy, dw, dh); c.globalAlpha = 1;
        c.imageSmoothingEnabled = true;
      }
    }

    mark('terrain');
    // positions écran
    for (let i = 0; i < N.length; i++) { S[i * 2] = W / 2 + (N[i].x - cam.x) * z; S[i * 2 + 1] = H / 2 + (N[i].y - cam.y) * z; }
    visible.length = 0;
    const mw = 80 / z;
    gridQuery(data.grid, cam.x - W / 2 / z - mw, cam.y - H / 2 / z - mw, cam.x + W / 2 / z + mw, cam.y + H / 2 / z + mw, visible);

    if (!cached) {
    // liens
    const la = (0.05 + 0.04 * clamp01((z - 0.8) / 1.5) - 0.04 * clamp01((z - 2.5) / 3)) * (1 - dim * 0.6) * nearA * (1 - 0.8 * fa);
    // Un trait d'au plus un pixel physique suit le chemin rapide du moteur (« hairline ») : 61 ms → quelques ms à DPR 2.
    // Au-delà, on garde ce trait fin et on compense la largeur perdue par l'opacité.
    const devW = Math.min(1.4, 0.6 + z * 0.08) * dpr;
    c.lineWidth = Math.min(devW, 1) / dpr; c.strokeStyle = `rgba(255,255,255,${Math.min(1, la * Math.max(1, devW))})`; c.beginPath();
    const maxLen2 = Math.pow(Math.max(W, H) * 0.4, 2);
    for (const [a, b] of shownLinks) {
      // rejet exact : les deux bouts du même côté hors de l'écran, le segment ne peut pas le traverser
      const ax = S[a * 2], ay = S[a * 2 + 1], bx = S[b * 2], by = S[b * 2 + 1];
      if ((ax < 0 && bx < 0) || (ax > W && bx > W) || (ay < 0 && by < 0) || (ay > H && by > H)) continue;
      // un lien plus long que l'écran n'est qu'un trait pâle qui le traverse : il coûte cher et ne relie rien de visible
      const dx = bx - ax, dy = by - ay;
      if (dx * dx + dy * dy > maxLen2) continue;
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
    }
    // points de couleur seulement tant que la planche manque, puis la couche des pochettes
    const pa = farOn ? 0 : 1;
    // les pochettes nettes (et la place de leur nom) écartent les vignettes de la planche
    const farBlock = () => {
      if (worldOnly) return null;
      const out = [];
      for (const p of placed) {
        if (p.a < 0.3) continue;
        const h = p.size / 2 + 3;
        out.push([p.sx - h, p.sy - h, p.sx + h, p.sy + h + (p.size > 54 ? 26 : 0)]);
      }
      if (smallA > 0.3) for (const p of small) { if (p.a < 0.3) continue; const h = p.size / 2 + 2; out.push([p.sx - h, p.sy - h, p.sx + h, p.sy + h]); }
      return out;
    };
    const drawFarLayer = () => { if (farOn) far.draw(c, view, (1 - dim * 0.6) * (1 - 0.8 * fa), covered, farBlock()); };
    if (worldOnly) { drawPoints(c, scene, z, W, H, dim, lit, hl, pa); drawFarLayer(); return []; }

    // placement des pochettes d'abord : un point caché sous une pochette opaque n'est pas dessiné
    let placed = placeCovers({ nodes: N, S, candidates: visible, z, W, H, cap: opts.cap ?? COVER_CAP, boost: scene.coverBoost ?? 1, priority: scene.priority });
    // filtre : toutes les pochettes retenues à l'écran, sans chevauchement (placeFiltered) ; les autres pochettes
    // ne passent jamais dessous ni dessus
    if (fset) {
      const fp = placeFiltered(fset, W, H, z, cam);
      const hit = (p) => fp.some((q) => Math.abs(p.sx - q.sx) * 2 < p.size + q.size + 4 && Math.abs(p.sy - q.sy) * 2 < p.size + q.size + 4);
      placed = [...placed.filter((p) => !fset.has(p.idx) && !hit(p)), ...fp.map((q) => ({ ...q, a: clamp01(fa * 1.6) }))];
    }
    want(placed.map((p) => N[p.idx].c));
    // petites pochettes : elles apparaissent en fondu au-delà de la vue d'ensemble
    const smallA = opts.small === false ? 0 : clamp01((z - 1.15) / 0.4) * nearA;
    let small = [];
    if (smallA > 0) {
      small = placeSmallCovers({ nodes: N, S, candidates: visible, z, W, H, taken: placed, cap: opts.smallCap ?? SMALL_CAP });
      wantThumbs(small.map((p) => N[p.idx].c));
    }
    for (const p of placed) if (p.a >= 0.95 && images.has(N[p.idx].c)) covered[p.idx] = 1;
    if (smallA >= 0.95) for (const p of small) if (p.a >= 0.95 && thumbs.has(N[p.idx].c)) covered[p.idx] = 1;

    if (!cached) { drawPoints(c, scene, z, W, H, dim, lit, hl, pa); drawFarLayer(); }

    for (const p of placed) covered[p.idx] = 0;
    for (const p of small) covered[p.idx] = 0;

    mark('points');
    // petites pochettes, sous les grandes, depuis l'atlas de vignettes
    if (small.length) {
      let ga = -1;
      for (const p of small) {
        const t = thumbs.get(N[p.idx].c);
        if (!t) { drawMisses++; continue; }
        const a = smallA * p.a * (lit && lit.has(p.idx) ? 1 : 1 - dim * 0.7) * fout(p.idx);
        if (a !== ga) { c.globalAlpha = a; ga = a; }
        c.drawImage(t.cv, t.x, t.y, TH, TH, p.sx - p.size / 2, p.sy - p.size / 2, p.size, p.size);
      }
      c.globalAlpha = 1;
    }
    mark('petites pochettes');
    let lastFont = '';
    // noms sous les pochettes : jamais sur une autre pochette ni sur un autre nom
    const coverBoxes = placed.map((p) => [p.sx - p.size / 2, p.sy - p.size / 2, p.sx + p.size / 2, p.sy + p.size / 2, p.idx]);
    const nameBoxes = [];
    for (let k = placed.length - 1; k >= 0; k--) {
      const p = placed[k], n = N[p.idx];
      const size = p.size, x = p.sx - size / 2, y = p.sy - size / 2;
      const keep = p.idx === hl || (lit && lit.has(p.idx));
      const alpha = p.a * (keep ? 1 : 1 - dim * 0.7) * fout(p.idx);
      const s = sprite(n.c, size * dpr, budget);
      if (!s) { drawMisses++; continue; }
      const sc = size / s.tier;
      c.globalAlpha = alpha;
      c.drawImage(s.cv, x - s.pad * sc, y - s.pad * sc, s.side * sc, s.side * sc);
      if (p.idx === hl) { c.strokeStyle = '#FFFFFF'; c.lineWidth = 2.5; c.beginPath(); c.roundRect(x - 3, y - 3, size + 6, size + 6, Math.max(3, size * 0.12) + 3); c.stroke(); }
      // l'étoile du son a déjà sa pastille (nom et titre, drawSongStar) : pas de second nom sous sa pochette
      const starred = scene.star && scene.star.idx === p.idx && scene.star.a > 0;
      if (size > 54 && !starred && (scene.labelScale ?? 1) > 0) {
        c.globalAlpha = alpha * clamp01((size - 54) / 16);
        const f = `700 ${Math.round(Math.min(17, 11 + size * 0.05))}px ${UI}`;
        if (f !== lastFont) { c.font = f; lastFont = f; c.fillStyle = '#FFFFFF'; c.textAlign = 'center'; c.textBaseline = 'top'; }
        const txt = fitText(c, n.n, size + 30), tw = c.measureText(txt).width, fs = Math.min(17, 11 + size * 0.05);
        const nb = [p.sx - tw / 2, y + size + 5, p.sx + tw / 2, y + size + 9 + fs];
        const over = (b) => nb[0] < b[2] && nb[2] > b[0] && nb[1] < b[3] && nb[3] > b[1];
        if (coverBoxes.some((b) => b[4] !== p.idx && over(b)) || nameBoxes.some(over)) continue;
        nameBoxes.push(nb);
        c.fillText(txt, p.sx, y + size + 7);
      }
    }
    c.globalAlpha = 1;

    mark('pochettes');
    if (deep) drawVignette(c, W, H, dpr);
    mark('vignettage');
    // étiquettes de continents, puis de quartiers quand on zoome
    const ls = scene.labelScale ?? 1;
    const ca = (1 - clamp01((z - 1.25) / 1.0)) * (1 - dim * 0.8) * (1 - mineA * 0.6) * ls;
    // du plus gros au plus petit ; une étiquette qui en chevaucherait une déjà posée (continent ou quartier) est sautée
    const taken = [...(scene.reserved || [])]; // places réservées (bouton « Partager en story ») : aucune étiquette dessous
    // « Ma galaxie » (constellation A) : aucun nom de genre ni de quartier sous le nom d'un de mes artistes
    if (scene.perso?.kind === 'A' && scene.perso.model?.idxs.length) {
      c.save(); c.font = persoLabelFont(o.fonts);
      for (const l of persoLabels(c, scene.perso.model, N, (i) => [W / 2 + (N[i].x - cam.x) * z, H / 2 + (N[i].y - cam.y) * z], W)) taken.push([l.bx[0] - 6, l.bx[1] - 6, l.bx[2] + 6, l.bx[3] + 6]);
      c.restore();
    }
    if (ca > 0.01) {
      for (const t of continentsBySize) {
        const x = W / 2 + (t.x - cam.x) * z, y = H / 2 + (t.y - cam.y) * z;
        // étiquette : capitales espacées, ombre courte et nette (far.pill)
        const pl = far.pill(t.name, dpr);
        // une étiquette coupée par le bord (« IQUE ») ne se pose pas : entière ou rien
        if (x - pl.w / 2 < 4 || x + pl.w / 2 > W - 4 || y - pl.h / 2 < 4 || y + pl.h / 2 > H - 4) continue;
        const bx = [x - pl.w / 2 - 6, y - pl.h / 2 - 6, x + pl.w / 2 + 6, y + pl.h / 2 + 6]; // 6 px d'air autour de chaque étiquette
        if (taken.some((b) => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1])) continue;
        taken.push(bx);
        c.globalAlpha = ca * 0.95; c.drawImage(pl.cv, x - pl.w / 2, y - pl.h / 2, pl.w, pl.h);
      }
    }
    const da = clamp01((z - 1.2) / 0.7) * (1 - clamp01((z - 5.5) / 2.5)) * (1 - dim * 0.8) * ls;
    if (da > 0.01) {
      // quartiers : nets (ombre courte), sans chevauchement entre eux ni avec un continent encore affiché
      const fs = Math.round(20 + Math.min(12, z * 2));
      for (const t of districtsBySize) {
        const x = W / 2 + (t.x - cam.x) * z, y = H / 2 + (t.y - cam.y) * z - 4;
        if (x < -200 || x > W + 200 || y < -60 || y > H + 60) continue;
        // ombre courte et nette (pas de plaque floue) ; 6 px d'air autour de chaque étiquette
        const s = textSprite(t.name.toUpperCase(), `800 ${fs}px ${TITLE}`, '#FFFFFF', 2, dpr, 'rgba(0,0,0,0.6)');
        const bx = [x - s.textW / 2 - 8, y - s.cy + s.pad - 6, x + s.textW / 2 + 8, y - s.cy + s.h - s.pad + 6];
        if (bx[0] + 8 < 4 || bx[2] - 8 > W - 4 || bx[1] + 6 < 4 || bx[3] - 6 > H - 4) continue; // entière ou rien
        if (taken.some((b) => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1])) continue;
        taken.push(bx);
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
    if (rvKey && missingSprites === 0 && drawMisses === 0) {
      const cw = c.canvas.width, ch = c.canvas.height;
      const rc = revealCache && revealCache.cv.width === cw && revealCache.cv.height === ch ? revealCache.cv : makeCanvas(cw, ch);
      const x = rc.getContext('2d');
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'copy'; x.drawImage(c.canvas, 0, 0); x.globalCompositeOperation = 'source-over';
      revealCache = { key: rvKey, cv: rc, placed, small: smallA >= 0.5 ? small : [], taken, deep };
    }
    if (scene.reveal) { scene.reveal.deep = deep; applyReveal(c, scene.reveal, view); }
    if (!opts.motion && !opts.noStill) scheduleStill(scene, { ...view, cam: { ...view.cam } });
    lastPlacements = placed; lastSmall = smallA >= 0.5 ? small : []; lastTaken = taken; // une vignette à peine visible ne s'attrape pas
    return placed;
  }

  // ---------- apparition de la galaxie : un masque posé sur la passe de fond ----------
  // A : une onde part de l'étoile du son ; B : les continents s'allument l'un après l'autre ; C : la galaxie se révèle
  // autour de l'étoile pendant que la caméra recule. À la fin, un plancher monte jusqu'à 1 : plus aucun masque, sans saut.
  let blobs = null, maskCv = null;
  function buildBlobs() {
    const b = data.bounds, x0 = b.minX - 120, y0 = b.minY - 120, s = 0.2;
    const w = Math.ceil((b.maxX - b.minX + 240) * s), h = Math.ceil((b.maxY - b.minY + 240) * s);
    blobs = data.continents.map((t) => {
      const cv = makeCanvas(w, h), c = cv.getContext('2d');
      for (const n of N) {
        if (data.genres?.[n.g] !== t.name) continue;
        const x = (n.x - x0) * s, y = (n.y - y0) * s, r = (46 + n.pop * 34) * s;
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
      }
      return { cv, x0, y0, s };
    });
  }
  function applyReveal(c, R, view) {
    const { W, H, dpr, cam } = view; const z = cam.z;
    const floor = revealFloor(R.t);
    c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalAlpha = 1;
    c.globalCompositeOperation = 'destination-in';
    if (R.kind === 'B') {
      if (!blobs) buildBlobs();
      const mw = Math.ceil(W / 2), mh = Math.ceil(H / 2);
      if (!maskCv || maskCv.width !== mw || maskCv.height !== mh) maskCv = makeCanvas(mw, mh);
      const m = maskCv.getContext('2d');
      m.setTransform(0.5, 0, 0, 0.5, 0, 0); m.globalAlpha = 1; m.clearRect(0, 0, W, H);
      m.fillStyle = `rgba(255,255,255,${floor})`; m.fillRect(0, 0, W, H);
      R.order.forEach((k, rank) => {
        const a = staggerAlpha(rank, R.order.length, R.t);
        if (a <= 0) return;
        const B = blobs[k];
        m.globalAlpha = a;
        m.drawImage(B.cv, W / 2 + (B.x0 - cam.x) * z, H / 2 + (B.y0 - cam.y) * z, B.cv.width / B.s * z, B.cv.height / B.s * z);
      });
      c.drawImage(maskCv, 0, 0, W, H);
    } else {
      const [x, y] = [W / 2 + (N[R.idx].x - cam.x) * z, H / 2 + (N[R.idx].y - cam.y) * z];
      const far = Math.max(Math.hypot(x, y), Math.hypot(W - x, y), Math.hypot(x, H - y), Math.hypot(W - x, H - y));
      const soft = R.kind === 'A' ? 220 : far * 0.45;
      const r = R.kind === 'A' ? (far + soft) * R.t : (far + soft) * R.t * R.t;
      if (r <= 1) { c.fillStyle = `rgba(0,0,0,${floor})`; c.fillRect(0, 0, W, H); }
      else {
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(Math.max(0, (r - soft) / r), 'rgba(0,0,0,1)'); g.addColorStop(1, `rgba(0,0,0,${floor})`);
        c.fillStyle = g; c.fillRect(0, 0, W, H);
      }
      R.front = r - soft * 0.35; // front de l'onde, pour l'anneau de la passe animée
    }
    c.globalCompositeOperation = 'destination-over';
    // le ciel profond s'allume en fondu pendant la naissance, derrière la galaxie qui apparaît
    if (R.deep && R.t > 0) drawDeep(c, W, H, dpr, cam, Math.min(1, R.t * 1.25));
    c.fillStyle = colors.bg; c.fillRect(0, 0, W, H);
    c.restore();
  }

  /**
   * Côté de la pochette de l'étoile du son où poser son nom : celui qui recouvre le moins de pochettes voisines (et de
   * leurs noms), sans sortir de l'écran ; à égalité, droite, gauche, dessous, dessus. Le choix est gardé tant que le
   * zoom ne change pas (il ne saute pas d'une image à l'autre pendant que les pochettes apparaissent).
   */
  function labelSide(S0, x, y, bw, bh, view) {
    const z = view.cam.z;
    if (S0.side && S0.sideN > 0 && Math.abs(z / S0.sideZ - 1) < 0.05) return S0.side;
    const hc = S0.cover / 2;
    const cands = [['right', x + hc + 10, y - bh / 2], ['left', x - hc - 10 - bw, y - bh / 2], ['below', x - bw / 2, y + hc + 8], ['above', x - bw / 2, y - hc - 10 - bh]];
    const boxes = [];
    for (const p of lastPlacements) if (p.idx !== S0.idx) boxes.push([p.sx - p.size / 2, p.sy - p.size / 2, p.sx + p.size / 2, p.sy + p.size / 2 + (p.size > 54 ? 24 : 0)]);
    for (const p of lastSmall) if (p.idx !== S0.idx) boxes.push([p.sx - p.size / 2, p.sy - p.size / 2, p.sx + p.size / 2, p.sy + p.size / 2]);
    let best = 'right', bestScore = Infinity;
    for (const [name, bx, by] of cands) {
      const x1 = bx + bw, y1 = by + bh;
      let score = 0;
      for (const b of boxes) score += Math.max(0, Math.min(x1, b[2]) - Math.max(bx, b[0])) * Math.max(0, Math.min(y1, b[3]) - Math.max(by, b[1]));
      const inside = Math.max(0, Math.min(x1, view.W - 8) - Math.max(bx, 8)) * Math.max(0, Math.min(y1, view.H - 8) - Math.max(by, 8));
      score += (bw * bh - inside) * 3; // hors de l'écran : pire qu'une pochette cachée
      if (score < bestScore - 40) { best = name; bestScore = score; }
    }
    S0.side = best; S0.sideZ = z; S0.sideN = lastPlacements.length;
    return best;
  }

  /** L'étoile du son trouvé : halo violet, étoile blanche à quatre branches, nom et titre. */
  function drawSongStar(c, scene, view, now) {
    const S0 = scene.star;
    if (!S0 || S0.a <= 0) return;
    const { W, H, cam } = view; const z = cam.z;
    const x = W / 2 + (N[S0.idx].x - cam.x) * z, y = H / 2 + (N[S0.idx].y - cam.y) * z;
    const R = scene.reveal;
    if (R && R.kind === 'A' && R.front > 0 && R.t < 1) {
      c.globalAlpha = 0.35 * (1 - R.t); c.strokeStyle = colors.purple300; c.lineWidth = 2;
      c.beginPath(); c.arc(x, y, R.front, 0, 6.2832); c.stroke();
    }
    if (x < -80 || x > W + 80 || y < -80 || y > H + 80) { c.globalAlpha = 1; return; }
    const tw = 0.85 + 0.15 * Math.sin(now * 0.006), a = S0.a;
    const g = glowSprite(colors.purple), Rg = 70 * tw;
    c.globalAlpha = a;
    if (!S0.cover) c.drawImage(g, x - Rg, y - Rg, 2 * Rg, 2 * Rg); // sur une pochette, le halo la délaverait
    // arrivée : la pochette de l'artiste est dessous (pochette forcée) ; l'étoile devient un contour lumineux autour
    const off = S0.cover ? S0.cover / 2 - 18 : 0; // le nom descend sous la pochette
    if (S0.cover) {
      const h = S0.cover / 2 + 3;
      c.save(); c.shadowColor = colors.purple; c.shadowBlur = 14 + 8 * tw;
      c.strokeStyle = colors.purple300; c.lineWidth = 2.5; c.beginPath();
      if (c.roundRect) c.roundRect(x - h, y - h, 2 * h, 2 * h, S0.cover * 0.12 + 3); else c.rect(x - h, y - h, 2 * h, 2 * h);
      c.stroke(); c.restore();
    } else {
      const L = 15 * tw, w = 3.2;
      c.fillStyle = '#FFFFFF'; c.beginPath();
      c.moveTo(x, y - L); c.quadraticCurveTo(x + w * 0.4, y - w * 0.4, x + L, y); c.quadraticCurveTo(x + w * 0.4, y + w * 0.4, x, y + L);
      c.quadraticCurveTo(x - w * 0.4, y + w * 0.4, x - L, y); c.quadraticCurveTo(x - w * 0.4, y - w * 0.4, x, y - L); c.fill();
      c.beginPath(); c.arc(x, y, 3.5, 0, 6.2832); c.fill();
    }
    const n1 = textSprite(N[S0.idx].n, `700 18px ${UI}`, '#FFFFFF', 8, view.dpr);
    const n2 = N[S0.idx].t ? textSprite(N[S0.idx].t, `500 14px ${UI}`, colors.purple300, 8, view.dpr) : null;
    // pastille sombre sous le nom : il reste lisible par-dessus les pochettes d'un cadrage serré
    const bw = Math.max(n1.textW, n2 ? n2.textW : 0) + 24, bh = n2 ? 50 : 30;
    // autour d'une pochette, le nom se pose du côté où il cache le moins de pochettes voisines (label 'auto'),
    // ou à droite / dessous si on l'impose ; sans pochette, il reste sous l'étoile
    let side = 'below';
    if (S0.cover) side = S0.label === 'auto' ? labelSide(S0, x, y, bw, bh, view) : S0.label === 'right' ? 'right' : 'below';
    const hc = S0.cover / 2;
    const pos = { right: [x + hc + 10, y - bh / 2], left: [x - hc - 10 - bw, y - bh / 2], above: [x - bw / 2, y - hc - 10 - bh], below: [x - bw / 2, y + off + 22] }[side];
    const right = side === 'right', left = side === 'left';
    const bx = pos[0], by = pos[1];
    c.globalAlpha = a * 0.72; c.fillStyle = '#000000'; c.beginPath();
    if (c.roundRect) c.roundRect(bx, by, bw, bh, 10); else c.rect(bx, by, bw, bh);
    c.fill();
    c.globalAlpha = a;
    const tx = (sp) => (right || left ? bx + 12 - sp.pad : x - sp.cx);
    c.drawImage(n1.cv, tx(n1), by + 4 - n1.pad, n1.w, n1.h);
    if (n2) c.drawImage(n2.cv, tx(n2), by + 26 - n2.pad, n2.w, n2.h);
    c.globalAlpha = 1;
  }

  /** Passe animée, par-dessus la passe de fond. now = performance.now(). */
  function drawOverlay(c, scene, view, now) {
    const { W, H, dpr, cam } = view; const z = cam.z;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sc = (i) => [W / 2 + (N[i].x - cam.x) * z, H / 2 + (N[i].y - cam.y) * z];
    const P = (pts) => pts.map(([x, y]) => [W / 2 + (x - cam.x) * z, H / 2 + (y - cam.y) * z]);
    const line = (pts) => { c.beginPath(); pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y))); };
    // carte cachée ou en train d'apparaître : seulement l'étoile du son
    if (scene.hidden || scene.reveal) { drawSongStar(c, scene, view, now); return; }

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

    // voisins de l'artiste visé : liens lumineux, arcs pointillés du mix Deezer, noms des principaux
    const F = scene.focus;
    if (F && F.a > 0) {
      const [fx, fy] = sc(F.idx);
      c.lineCap = 'round';
      if (F.nb.length) {
        c.beginPath();
        for (const i of F.nb) { const [x, y] = sc(i); c.moveTo(fx, fy); c.lineTo(x, y); }
        c.strokeStyle = `rgba(255,255,255,${0.14 * F.a})`; c.lineWidth = 7; c.stroke();
        c.strokeStyle = `rgba(255,255,255,${0.85 * F.a})`; c.lineWidth = 1.6; c.stroke();
        c.fillStyle = `rgba(255,255,255,${0.95 * F.a})`; c.beginPath();
        for (const i of F.nb) { const [x, y] = sc(i), r = pointRadius(N[i].pop, z) + 1; c.moveTo(x + r, y); c.arc(x, y, r, 0, 6.2832); }
        c.fill();
      }
      if (F.mix.length) {
        c.beginPath();
        for (const i of F.mix) { const [x, y] = sc(i), [cx, cy] = arcControl(fx, fy, x, y); c.moveTo(fx, fy); c.quadraticCurveTo(cx, cy, x, y); }
        c.strokeStyle = hexA(colors.purple, 0.35 * F.a); c.lineWidth = 6; c.stroke();
        c.setLineDash([5, 7]); c.strokeStyle = hexA(colors.purple300, 0.95 * F.a); c.lineWidth = 2; c.stroke(); c.setLineDash([]);
        c.fillStyle = hexA(colors.purple300, F.a); c.beginPath();
        for (const i of F.mix) { const [x, y] = sc(i); c.moveTo(x + 4, y); c.arc(x, y, 4, 0, 6.2832); }
        c.fill();
      }
      const boxes = [];
      const fp = lastPlacements.find((q) => q.idx === F.idx) || lastSmall.find((q) => q.idx === F.idx);
      const fh = fp ? fp.size / 2 + 8 : 10;
      boxes.push([fx - fh, fy - fh, fx + fh, fy + fh]);
      const label = (i, color) => {
        const [x, y] = sc(i);
        if (x < 0 || x > W - 40 || y < 10 || y > H - 10) return;
        const s = textSprite(N[i].n, `700 13px ${UI}`, color, 6, dpr);
        const hit = (bx, list) => list.some((b) => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1]);
        // à droite du point, sinon à gauche ; jamais sur un autre nom, et si possible pas sur un nom de quartier
        const right = [x + 7, y - 9, x + 11 + s.textW, y + 9], left = [x - 11 - s.textW, y - 9, x - 7, y + 9];
        const options = [right, left].filter((bx) => !hit(bx, boxes));
        if (!options.length) return;
        const bx = options.find((b) => !hit(b, lastTaken)) || options[0];
        boxes.push(bx);
        c.globalAlpha = F.a; c.drawImage(s.cv, bx[0] + 1 - s.pad, y - s.cy, s.w, s.h); c.globalAlpha = 1;
      };
      // légende du mix sous la pochette, posée avant les noms pour qu'aucun ne la recouvre
      if (F.mix.length) {
        const s = textSprite(`mix Deezer · ${F.mix.length} artistes`, `600 12px ${SMALL}`, colors.purple300, 6, dpr, 'rgba(0,0,0,1)');
        const ly = fy + fh + 4;
        boxes.push([fx - s.textW / 2 - 4, ly, fx + s.textW / 2 + 4, ly + s.h - 2 * s.pad + 4]);
        c.globalAlpha = F.a; c.drawImage(s.cv, fx - s.cx, ly + 2 - s.pad, s.w, s.h); c.globalAlpha = 1;
      }
      for (const i of F.named) label(i, '#FFFFFF');
      for (const i of F.mix.slice(0, 4)) label(i, colors.purple300);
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
      const p = placed.find((q) => q.idx === hv.idx) || lastSmall.find((q) => q.idx === hv.idx);
      const n = N[hv.idx];
      if (p) {
        const size = hoverSize(p, hv.k), x = p.sx - size / 2, y = p.sy - size / 2, r = Math.max(3, size * 0.12);
        const img = images.get(n.c);
        if (!img) need(n.c);
        c.save();
        c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = size * 0.25 * dpr; c.shadowOffsetY = size * 0.06 * dpr;
        c.beginPath(); c.roundRect(x, y, size, size, r); c.fillStyle = '#111'; c.fill();
        c.restore();
        const th = thumbs.get(n.c);
        if (img) { c.save(); c.beginPath(); c.roundRect(x, y, size, size, r); c.clip(); c.drawImage(img, x, y, size, size); c.restore(); }
        else if (th) c.drawImage(th.cv, th.x, th.y, TH, TH, x, y, size, size);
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
      const p = placed.find((q) => q.idx === pl.idx) || lastSmall.find((q) => q.idx === pl.idx);
      let half = p ? p.size / 2 : 6;
      if (p && hv?.idx === pl.idx) half = hoverSize(p, hv.k) / 2;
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
    // galaxie personnelle à l'essai (?perso=, voir perso.js) : C couvre tout, l'étoile du son reste au-dessus de A et B
    persoActive = false;
    if (scene.perso) {
      persoActive = drawPerso(c, scene.perso, view, now, {
        N, data, colors, fonts: o.fonts, makeCanvas, hexA, drawDeep, glow: glowSprite(colors.purple),
        sc: (i) => [W / 2 + (N[i].x - cam.x) * z, H / 2 + (N[i].y - cam.y) * z],
        cover: (i) => { const id = N[i].c; const img = id ? images.get(id) : null; if (id && !img) need(id); return img || null; },
      });
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    }
    if (!(scene.perso && (scene.perso.kind === 'C' || scene.perso.kind === 'D' || scene.perso.mod?.covers))) drawSongStar(c, scene, view, now);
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
    /** Travail fait une fois (terrain flouté), hors de la boucle d'images ; renvoie sa durée en ms. */
    prepare() { const t0 = performance.now(); if (!terrain) buildTerrain(); return performance.now() - t0; },
    get placements() { return lastPlacements; },
    get smallPlacements() { return lastSmall; },
    /** Vignettes encore à charger en tâche de fond. */
    backgroundLeft: () => bgQueue.length + thumbInflight.size,
    thumbCount: () => thumbs.size,
    /** Travail en attente : images en cours de chargement et sprites pas encore préparés à la dernière image. */
    pending: () => inflight.size + queue.length + missingSprites + thumbQueue.length + [...thumbInflight.keys()].filter((id) => thumbWanted.has(id)).length,
    /** Des sprites manquent alors que leur image est chargée : une image de plus les préparera. */
    missingBuildable: () => missingSprites > 0,
    persoActive: () => persoActive,
    /** La planche des vignettes est chargée : les pochettes remplacent les points de couleur. */
    coversReady: () => far.ready,
    hasImage: (albumId) => images.has(albumId) || failed.has(albumId),
    clearText() { texts.clear(); fits.clear(); far.clearText(); },
    /** Prépare tout de suite le calque du plan large pour la vue donnée (banc) ; false si le zoom est trop fort. */
    buildStill: (scene, view) => buildStill(scene, view),
    hasStill: () => Boolean(still),
    destroy() { destroyed = true; clearTimeout(bgTimer); clearTimeout(stillTimer); still = null; bgQueue = []; thumbQueue = []; for (const img of thumbInflight.values()) img.src = ''; thumbInflight.clear(); queue = []; for (const img of inflight.values()) img.src = ''; inflight.clear(); images.clear(); for (const l of sprites.values()) l.clear(); texts.clear(); },
  };
}

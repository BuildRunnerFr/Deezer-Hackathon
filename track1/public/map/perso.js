// Galaxie personnelle, à l'essai (?perso=A|B|C) : trois façons de montrer les goûts de l'auditeur sur la galaxie.
// A « Ma constellation » : mes artistes s'allument et se relient (arbre couvrant), le reste s'assombrit.
// B « Territoires » : brouillard sur ce que je n'ai jamais écouté, nébuleuses de genre là où j'écoute, part explorée ;
//   un trajet ou une étoile née dissipe le brouillard sur son passage.
// C « Relief » : la galaxie vue en perspective, la hauteur dit combien j'écoute chaque quartier, rotation lente.
// D : le relief de C avec la constellation de A posée sur les crêtes (cachée derrière les montagnes qui la masquent).
// Tout se dessine dans la passe animée (drawOverlay), par-dessus la galaxie ; rien ne change sans scene.perso.

export const PERSO_KINDS = ['A', 'B', 'C', 'D'];
/** Propositions qui couvrent toute la carte (relief) et peuvent tourner en boucle dans la story. */
export const isRelief = (kind) => kind === 'C' || kind === 'D';
/**
 * Propositions en module, un fichier chacune : public/map/perso-<lettre>.js, chargé à la demande (?perso=E…H).
 * Contrat du module : name (texte du bouton), covers (true s'il couvre toute la carte), loop (true si sa story tourne
 * avec P.theta), title(model, P) et stats(model, P) pour la story, draw(c, P, view, now, h) qui renvoie true tant qu'il
 * s'anime. P.flat est l'image 2D de la vue d'ensemble prise juste avant (point de départ de la transition) et P.t0
 * l'heure de son début ; h donne N, data, colors, fonts, makeCanvas, hexA, glow, cover(i) et drawLegend.
 */
export const EXTRA_KINDS = ['E', 'F', 'G', 'H', 'R'];
/** Celles dont le fichier existe : le sélecteur ne charge que celles-là (perso-h.js n'existe pas, sa demande répondait 404). */
export const EXTRA_FILES = ['E', 'F', 'G', 'R'];
export const persoKind = (v) => {
  const k = v ? String(v).toUpperCase() : '';
  return PERSO_KINDS.includes(k) || EXTRA_KINDS.includes(k) ? k : null;
};
/** La proposition couvre toute la carte (relief, module couvrant) : pas d'indice d'usage ni d'étoile du son par-dessus. */
export const covering = (P) => Boolean(P && (P.kind === 'C' || P.kind === 'D' || P.mod?.covers));

/** Arbre couvrant minimal (Prim, distance euclidienne) des indices idxs : arêtes [a, b]. */
export function spanningTree(nodes, idxs) {
  if (idxs.length < 2) return [];
  const rest = idxs.slice(1), edges = [];
  const best = rest.map((j) => ({ j, d: (nodes[j].x - nodes[idxs[0]].x) ** 2 + (nodes[j].y - nodes[idxs[0]].y) ** 2, from: idxs[0] }));
  while (best.length) {
    let k = 0;
    for (let i = 1; i < best.length; i++) if (best[i].d < best[k].d) k = i;
    const { j, from } = best.splice(k, 1)[0];
    edges.push([from, j]);
    for (const b of best) { const d = (nodes[b.j].x - nodes[j].x) ** 2 + (nodes[b.j].y - nodes[j].y) ** 2; if (d < b.d) { b.d = d; b.from = j; } }
  }
  return edges;
}

/** Quartier le plus proche d'un point (districts de map.json), ou null. */
export function nearestDistrict(districts, x, y) {
  let best = null, bd = Infinity;
  for (const d of districts || []) { const dd = (d.x - x) ** 2 + (d.y - y) ** 2; if (dd < bd) { bd = dd; best = d; } }
  return best;
}

/**
 * Modèle des goûts : mes artistes présents sur la carte, leur poids, l'arbre qui les relie, mes quartiers et genres.
 * @param {any} data carte préparée (nodes, byId, districts, genres, bounds)
 * @param {{ id: number, w?: number }[]} artists
 */
export function buildPerso(data, artists) {
  const N = data.nodes, w = new Map();
  for (const a of artists || []) { const i = data.byId.get(Number(a.id)); if (i !== undefined) w.set(i, (w.get(i) || 0) + (a.w || 1)); }
  const idxs = [...w.keys()].sort((a, b) => w.get(b) - w.get(a) || a - b);
  const wmax = Math.max(1, ...w.values());
  const districts = new Map(), genres = new Map();
  for (const i of idxs) {
    const d = nearestDistrict(data.districts, N[i].x, N[i].y);
    if (d) districts.set(d.name, (districts.get(d.name) || 0) + w.get(i));
    const g = data.genres?.[N[i].g]; if (g) genres.set(g, (genres.get(g) || 0) + w.get(i));
  }
  const rank = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([name, v]) => ({ name, v }));
  const ranked = rank(districts);
  // sommets : un quartier par montagne (les quartiers voisins d'un sommet déjà nommé s'y fondent)
  const b = data.bounds, R = 0.12 * Math.max(b.maxX - b.minX, b.maxY - b.minY), peaks = [];
  for (const d of ranked) {
    const q = (data.districts || []).find((x) => x.name === d.name); if (!q) continue;
    if (peaks.every((p) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 > R * R)) peaks.push({ name: d.name, x: q.x, y: q.y, v: d.v });
  }
  return { idxs, w, wmax, tree: spanningTree(N, idxs), districts: ranked, peaks, genres: rank(genres), field: null, explored: null };
}

/** Part des artistes de la galaxie à moins de r unités d'un point dégagé (pts : [x, y, r]). */
export function exploredShare(nodes, pts) {
  if (!pts.length) return 0;
  let n = 0;
  for (const p of nodes) { for (const [x, y, r] of pts) if ((p.x - x) ** 2 + (p.y - y) ** 2 < r * r) { n++; break; } }
  return n / nodes.length;
}

/** Champ de hauteur (grille gw × gh sur les bornes) : somme de gaussiennes posées sur mes artistes, max 1. */
export function heightField(data, model, gw = 96, gh = 72, sigma = 55) {
  const b = data.bounds, m = 120, x0 = b.minX - m, y0 = b.minY - m, sx = (b.maxX - b.minX + 2 * m) / (gw - 1), sy = (b.maxY - b.minY + 2 * m) / (gh - 1);
  const f = new Float32Array(gw * gh), N = data.nodes, s2 = 2 * sigma * sigma;
  for (const i of model.idxs) {
    const wi = model.w.get(i) / model.wmax, cx = (N[i].x - x0) / sx, cy = (N[i].y - y0) / sy, R = Math.ceil((3 * sigma) / sx);
    for (let gy = Math.max(0, Math.floor(cy - R)); gy <= Math.min(gh - 1, Math.ceil(cy + R)); gy++) {
      for (let gx = Math.max(0, Math.floor(cx - R)); gx <= Math.min(gw - 1, Math.ceil(cx + R)); gx++) {
        const dx = (gx - cx) * sx, dy = (gy - cy) * sy;
        f[gy * gw + gx] += (0.35 + 0.65 * wi) * Math.exp(-(dx * dx + dy * dy) / s2);
      }
    }
  }
  let mx = 0; for (const v of f) mx = Math.max(mx, v);
  if (mx > 0) for (let k = 0; k < f.length; k++) f[k] /= mx;
  return { f, gw, gh, x0, y0, sx, sy };
}

/** Hauteur du champ en (x, y) monde, interpolée. */
export function sampleField(F, x, y) {
  const fx = (x - F.x0) / F.sx, fy = (y - F.y0) / F.sy;
  if (fx < 0 || fy < 0 || fx >= F.gw - 1 || fy >= F.gh - 1) return 0;
  const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, k = iy * F.gw + ix;
  return (F.f[k] * (1 - tx) + F.f[k + 1] * tx) * (1 - ty) + (F.f[k + F.gw] * (1 - tx) + F.f[k + F.gw + 1] * tx) * ty;
}

/** Ligne de titre de la story et légende de chaque proposition. */
export function persoTitle(kind, model, explored = 0) {
  const n = model.idxs.length, q = model.districts.length;
  if (kind === 'A') return `Ta galaxie · ${n} artistes · ${q} quartiers`;
  if (kind === 'B') return `J’ai exploré ${Math.max(1, Math.round(explored * 100))} % de la galaxie`;
  const top = model.peaks.slice(0, 3).map((d) => d.name);
  if (kind === 'D') return `Mes ${n} artistes en relief`;
  return top.length ? `Mes montagnes : ${top.join(' · ')}` : 'Ma galaxie en relief';
}

/** Cartouche de légende en haut à gauche de l'écran (absente de la story, qui porte déjà son titre). */
export function drawLegend(c, P, view, h, kicker, text) {
  if (P.story) return;
  const { dpr } = view;
  const UI = `${h.fonts.ui}, system-ui, sans-serif`, TITLE = `${h.fonts.title}, "Arial Narrow", sans-serif`;
  c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.font = `800 22px ${TITLE}`; const tw = c.measureText(text).width;
  c.font = `700 11px ${UI}`; c.letterSpacing = '2px'; const kw = c.measureText(kicker).width;
  const bw = Math.max(tw, kw) + 32, bh = 64, x = 16, y = 16;
  c.globalAlpha = 1; c.fillStyle = 'rgba(10,9,13,0.78)'; c.beginPath(); c.roundRect(x, y, bw, bh, 14); c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 1; c.stroke();
  c.fillStyle = h.colors.purple300; c.textBaseline = 'top'; c.textAlign = 'left'; c.fillText(kicker, x + 16, y + 12);
  c.letterSpacing = '0px'; c.font = `800 22px ${TITLE}`; c.fillStyle = '#FFFFFF'; c.fillText(text, x + 16, y + 30);
  c.restore();
}

/**
 * Dessin de la proposition, dans la passe animée. h : { N, data, colors, fonts, sc, glow, drawDeep, hexA }.
 * Renvoie true tant qu'elle s'anime (B qui se dissipe, C qui tourne).
 */
const PHONE = () => globalThis.matchMedia?.('(max-width: 760px)').matches ?? false;
/** Police des noms de la constellation (A). */
export const persoLabelFont = (fonts) => `700 13px ${fonts.ui}, system-ui, sans-serif`;
/**
 * Noms de la constellation (A) : mes 14 artistes les plus aimés, sans chevauchement, chacun avec sa boîte écran.
 * Le dessin de la carte s'en sert aussi pour ne poser aucun nom de genre dessous. c.font doit être persoLabelFont.
 */
export function persoLabels(c, M, N, sc, W) {
  const out = [];
  for (const i of M.idxs.slice(0, 14)) {
    const [x, y] = sc(i), w = c.measureText(N[i].n).width;
    // sur téléphone, un nom qui sortirait à droite se pose à gauche de son étoile
    const left = PHONE() && x + 12 + w > W - 4 && x - 12 - w >= 4;
    const bx = left ? [x - 12 - w, y - 9, x - 8, y + 9] : [x + 8, y - 9, x + 12 + w, y + 9];
    if (out.some((q) => bx[0] < q.bx[2] && bx[2] > q.bx[0] && bx[1] < q.bx[3] && bx[3] > q.bx[1])) continue;
    out.push({ i, x: left ? x - 10 - w : x + 10, y, bx });
  }
  return out;
}
export function drawPerso(c, P, view, now, h) {
  const { W, H, dpr, cam } = view, z = cam.z, N = h.N, M = P.model;
  if (!M || !M.idxs.length) return false;
  const UI = `${h.fonts.ui}, system-ui, sans-serif`, TITLE = `${h.fonts.title}, "Arial Narrow", sans-serif`;
  const legend = (kicker, text) => drawLegend(c, P, view, h, kicker, text);
  if (P.mod) return P.mod.draw(c, P, view, now, { ...h, drawLegend: (k, t) => drawLegend(c, P, view, h, k, t) });
  const sc = h.sc;
  if (P.kind === 'A') {
    // la constellation entre en fondu de 180 ms (pas d'apparition d'un coup en arrivant sur « Ma galaxie »)
    const fa = P.t0 ? Math.max(0, Math.min(1, (now - P.t0) / 180)) : 1;
    // arêtes : trait fin blanc sur un liseré violet
    c.lineCap = 'round'; c.globalAlpha = fa;
    for (const [lw, col] of [[6, h.hexA(h.colors.purple, 0.22)], [1.4, 'rgba(255,255,255,0.7)']]) {
      c.strokeStyle = col; c.lineWidth = lw; c.beginPath();
      for (const [a, b] of M.tree) { const [ax, ay] = sc(a), [bx, by] = sc(b); c.moveTo(ax, ay); c.lineTo(bx, by); }
      c.stroke();
    }
    const tw = 0.8 + 0.2 * Math.sin(now * 0.004);
    for (const i of M.idxs) {
      const [x, y] = sc(i); if (x < -40 || y < -40 || x > W + 40 || y > H + 40) continue;
      const k = M.w.get(i) / M.wmax, r = 3 + 5 * k;
      c.globalAlpha = 0.55 * tw * fa; c.drawImage(h.glow, x - r * 5, y - r * 5, r * 10, r * 10);
      c.globalAlpha = fa; c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.fill();
    }
    c.font = persoLabelFont(h.fonts); c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = '#FFFFFF';
    c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = 6;
    // noms de mes artistes les plus aimés, sans chevauchement
    for (const l of persoLabels(c, M, N, sc, W)) c.fillText(N[l.i].n, l.x, l.y);
    c.shadowBlur = 0; c.globalAlpha = 1;
    // pas d'encart « TA GALAXIE » : la navigation dit déjà « Ma galaxie » (revue d'interface du 28 nov.)
    return true; // scintillement
  }
  if (P.kind === 'B') {
    // points dégagés : mes artistes, puis les trajets et les étoiles nées (avec l'heure de leur arrivée)
    const pts = P.clear || [];
    // nébuleuses de genre là où j'écoute (sous le brouillard)
    c.globalCompositeOperation = 'lighter';
    for (const i of M.idxs) {
      const [x, y] = sc(i), r = (70 + 50 * (M.w.get(i) / M.wmax)) * z;
      if (x < -r || y < -r || x > W + r || y > H + r) continue;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, h.hexA(N[i].col, 0.16)); g.addColorStop(1, h.hexA(N[i].col, 0));
      c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    c.globalCompositeOperation = 'source-over';
    // brouillard : demi-résolution, troué là où j'ai écouté ; un trou neuf s'ouvre en 1,2 s
    const fw = Math.ceil(W / 2), fh = Math.ceil(H / 2);
    if (!P.fog || P.fog.width !== fw || P.fog.height !== fh) P.fog = h.makeCanvas(fw, fh);
    const f = P.fog.getContext('2d');
    f.setTransform(0.5, 0, 0, 0.5, 0, 0); f.globalCompositeOperation = 'source-over'; f.clearRect(0, 0, W, H);
    f.fillStyle = 'rgba(10,9,13,0.9)'; f.fillRect(0, 0, W, H);
    f.globalCompositeOperation = 'destination-out';
    let moving = false;
    for (const p of pts) {
      const grow = p.t ? Math.max(0, Math.min(1, (now - p.t) / 1200)) : 1; if (grow < 1) moving = true;
      if (grow <= 0) continue;
      const x = W / 2 + (p.x - cam.x) * z, y = H / 2 + (p.y - cam.y) * z, r = p.r * z * (0.2 + 0.8 * grow);
      if (x < -r || y < -r || x > W + r || y > H + r) continue;
      const g = f.createRadialGradient(x, y, r * 0.35, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      f.fillStyle = g; f.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.drawImage(P.fog, 0, 0, W * dpr, H * dpr); c.restore();
    legend('TERRITOIRES', `${Math.max(1, Math.round((P.explored || 0) * 100))} % de la galaxie explorée`);
    return moving;
  }
  // C : relief en lignes de crête, vu en perspective, qui tourne lentement
  if (!M.field) M.field = heightField(h.data, M);
  const F = M.field, b = h.data.bounds, cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const theta = P.theta ?? (P.still ? 0.6 : 0.6 + now * 0.00006), ct = Math.cos(theta), st = Math.sin(theta);
  // story : relief plus grand, plus haut et plus lumineux (l'image se regarde sur un téléphone)
  const big = P.story ? 1 : 0, lw = big ? 2.2 : 1;
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.62, s = (Math.min(W * 0.92, H * 1.3) / (2 * span)) * (big ? 1.18 : 1);
  const tilt = 1.05, ctl = Math.cos(tilt), stl = Math.sin(tilt), Fp = 2.6 * span, hmax = (big ? 0.5 : 0.42) * span;
  const base = H * (P.story ? 0.5 : H > W * 0.8 ? 0.4 : 0.5); // cadre presque carré (story) : le relief remonte vers le titre
  // v grand = près de l'œil, donc en bas et plus large ; les rangées se peignent du fond vers l'avant
  const proj = (u, v, hh) => { const depth = Fp - v * stl, k = Fp / depth; return [W / 2 + u * s * k, base + (v * ctl - hh * hmax) * s * k]; };
  c.globalAlpha = 1; c.fillStyle = h.colors.bg; c.fillRect(0, 0, W, H);
  const rows = 56, cols = 110;
  const toUV = (x, y) => { const dx = x - cx, dy = y - cy; return [dx * ct + dy * st, -dx * st + dy * ct]; };
  const rowOf = (v) => Math.max(0, Math.min(rows - 1, Math.floor(((v + span) / (2 * span)) * (rows - 1))));
  // D : la constellation, découpée en petits morceaux rangés par profondeur, peinte juste après la rangée qui la précède
  const after = isRelief(P.kind) && P.kind === 'D' ? Array.from({ length: rows }, () => ({ segs: [], dots: [] })) : null;
  if (after) {
    const lift = 0.025;
    for (const [a, bb] of M.tree) {
      const A = N[a], B = N[bb], n = Math.max(2, Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / 18));
      let prev = null;
      for (let q = 0; q <= n; q++) {
        const x = A.x + ((B.x - A.x) * q) / n, y = A.y + ((B.y - A.y) * q) / n, [u, v] = toUV(x, y);
        const pt = { p: proj(u, v, sampleField(F, x, y) + lift), v };
        if (prev) after[rowOf(Math.max(prev.v, pt.v))].segs.push([prev.p, pt.p]);
        prev = pt;
      }
    }
    for (const i of M.idxs) {
      const [u, v] = toUV(N[i].x, N[i].y);
      after[rowOf(v)].dots.push({ p: proj(u, v, sampleField(F, N[i].x, N[i].y) + lift), r: 2.5 + 4 * (M.w.get(i) / M.wmax), i });
    }
  }
  for (let j = 0; j < rows; j++) {
    const v = -span + (2 * span * j) / (rows - 1), pts = [];
    let peak = 0;
    for (let k = 0; k < cols; k++) {
      const u = -span + (2 * span * k) / (cols - 1);
      const wx = cx + u * ct - v * st, wy = cy + u * st + v * ct; // échantillon tourné de theta autour du centre
      const hh = sampleField(F, wx, wy); if (hh > peak) peak = hh;
      pts.push(proj(u, v, hh));
    }
    c.beginPath(); pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
    const [lx] = pts[pts.length - 1], [fx] = pts[0];
    c.lineTo(lx, H); c.lineTo(fx, H); c.closePath();
    c.fillStyle = h.colors.bg; c.fill(); // cache les crêtes de derrière
    c.beginPath(); pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
    const a = Math.min(1, 0.22 + 0.5 * (j / rows) + big * 0.2);
    c.strokeStyle = peak > 0.25 ? h.hexA(h.colors.purple300, Math.min(1, a + 0.25)) : `rgba(255,255,255,${a.toFixed(3)})`;
    c.lineWidth = (peak > 0.25 ? 1.6 : 1) * lw; c.stroke();
    const A = after?.[j];
    if (A && (A.segs.length || A.dots.length)) {
      c.lineCap = 'round';
      for (const [w0, col] of [[5, h.hexA(h.colors.purple, 0.35)], [1.6, 'rgba(255,255,255,0.9)']]) {
        c.strokeStyle = col; c.lineWidth = w0 * lw; c.beginPath();
        for (const [[ax, ay], [bx, by]] of A.segs) { c.moveTo(ax, ay); c.lineTo(bx, by); }
        c.stroke();
      }
      for (const d of A.dots) {
        const [x, y] = d.p, r = d.r * (big ? 1.7 : 1);
        c.globalAlpha = 0.6; c.drawImage(h.glow, x - r * 5, y - r * 5, r * 10, r * 10);
        c.globalAlpha = 1; c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.fill();
      }
    }
  }
  // noms de mes trois plus hauts sommets (quartiers), posés au-dessus de leur pic
  c.font = `800 ${big ? 34 : 18}px ${TITLE}`; c.textAlign = 'center'; c.textBaseline = 'bottom'; c.fillStyle = '#FFFFFF';
  c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = 8;
  for (const dd of M.peaks.slice(0, 3)) {
    const [u, v] = toUV(dd.x, dd.y);
    const [x, y] = proj(u, v, sampleField(F, dd.x, dd.y));
    c.fillText(dd.name.toUpperCase(), x, y - (P.kind === 'D' ? 22 : 10) * (big ? 1.6 : 1));
  }
  c.shadowBlur = 0;
  if (P.kind === 'D') legend('TA CONSTELLATION EN RELIEF', `${M.idxs.length} artistes · ${M.peaks.slice(0, 3).map((q) => q.name).join(' · ')}`);
  else legend('TON RELIEF', persoTitle('C', M).replace('Mes montagnes : ', 'tes sommets : '));
  return !P.still;
}

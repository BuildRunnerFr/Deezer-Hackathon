// Proposition E, « la galaxie se relève » : la même carte de pochettes (image 2D de la vue d'ensemble) s'incline en
// perspective, puis les pochettes de mes artistes montent en piles. Taille et hauteur suivent mon poids d'écoute
// (côté = 22 + 62 × racine(poids / poids max) px). Ensuite une boucle sans fin : vue d'ensemble 3 s, puis la caméra
// glisse vers chacune de mes catégories (4 s chacune : ses piles s'éclairent, le reste baisse, un titre court), et
// revient. Un clic ou un glisser met la boucle en pause, elle reprend 6 s après.
// Catégorie = un continent de la carte (ses grandes étiquettes : RAP, JAZZ, LATINO…, le genre de chaque artiste),
// pondéré par la somme des poids de mes artistes qui y sont ; on garde les 3 premiers, et jusqu'à 5 s'ils pèsent au
// moins 8 % de mon écoute. Les petits quartiers (« Rap parisien », « Drill UK »…) ont été essayés : le quartier le plus
// proche d'un artiste est souvent faux (Damso tombait dans « Pop »), le continent ne l'est presque jamais.

export const name = 'La galaxie se relève';
export const covers = true;
export const loop = true;
/** La story laisse toute la place à la carte : ce module écrit lui-même son titre, qui change avec la catégorie. */
export const storyFull = true;

const TILT = (56 * Math.PI) / 180, DUR = 1700; // inclinaison au départ
const OV_MS = 3000, CAT_MS = 4000, GLIDE_MS = 1300, HOLD_MS = 6000, CAT_ZOOM = 2.3;
// story (GIF de 4 à 6 s) : même boucle, plus courte, sur mes 3 premières catégories
const S_OV_MS = 1200, S_CAT_MS = 1500, S_GLIDE_MS = 650;
const timing = (P) => (P?.story ? { ov: S_OV_MS, cat: S_CAT_MS, glide: S_GLIDE_MS, n: 3 } : { ov: OV_MS, cat: CAT_MS, glide: GLIDE_MS, n: 5 });
const MIN_SIDE = 22, MAX_SIDE = 84;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Mes catégories (voir l'en-tête), classées, avec leur part de mon écoute et leur centre (moyenne pondérée). */
export function categories(M, data) {
  if (M.cats) return M.cats;
  const N = data.nodes, groups = new Map();
  for (const i of M.idxs) {
    const name = data.genres?.[N[i].g]; if (!name) continue;
    const g = groups.get(name) || { name, w: 0, idxs: [] };
    g.w += M.w.get(i); g.idxs.push(i); groups.set(name, g);
  }
  const merged = [...groups.values()];
  const total = [...M.w.values()].reduce((s, v) => s + v, 0) || 1;
  merged.sort((a, c) => c.w - a.w);
  M.cats = merged.filter((g, k) => k < 3 || (k < 5 && g.w / total >= 0.08)).map((g) => {
    let sx = 0, sy = 0, sw = 0;
    for (const i of g.idxs) { const w = M.w.get(i); sx += N[i].x * w; sy += N[i].y * w; sw += w; }
    return { name: g.name, idxs: g.idxs, set: new Set(g.idxs), w: g.w, share: g.w / total, x: sx / sw, y: sy / sw };
  });
  return M.cats;
}

export function title(M, P) {
  const cats = P?.data ? categories(M, P.data) : [];
  const top = cats.slice(0, 2).map((c) => c.name);
  return top.length ? `Mes sommets : ${top.join(' et ')}` : 'Ma galaxie se relève';
}
export function stats(M, P) {
  const cats = P?.data ? categories(M, P.data) : [];
  return `${M.idxs.length} artistes · ${cats[0] ? Math.round(cats[0].share * 100) + ' % en ' + cats[0].name : cats.length + ' univers'}`;
}
/** Durée d'un tour complet de la boucle (la boucle vidéo de la story dure exactement un tour). */
export function loopMs(P) { const T = timing(P); return T.ov + T.cat * Math.min(T.n, P?.data ? categories(P.model, P.data).length : 3); }
/** Clic ou glisser sur la carte : la boucle s'arrête où elle en est et repart HOLD_MS plus tard. */
export function interact(P, now) { if (!P.holdUntil) P.holdAt = now; P.holdUntil = now + HOLD_MS; }

/** Temps écoulé dans la boucle (après l'inclinaison), pauses retirées ; story : donné par P.theta (un tour = 2π). */
function loopTime(P, now) {
  if (P.theta !== undefined) return (((P.theta - 0.6) / (Math.PI * 2)) % 1 + 1) % 1 * loopMs(P);
  if (P.still) return 0;
  if (P.holdUntil && now >= P.holdUntil) { P.paused = (P.paused || 0) + (P.holdUntil - P.holdAt); P.holdAt = P.holdUntil = 0; }
  const at = P.holdUntil ? P.holdAt : now;
  return Math.max(0, at - P.t0 - DUR - (P.paused || 0));
}

export function draw(c, P, view, now, h) {
  const { W, H } = view, F = P.flat, M = P.model, N = h.N;
  if (!F) return false;
  const TM = timing(P), cats = categories(M, h.data).slice(0, TM.n);
  const t = P.still || P.theta !== undefined ? 1 : ease(clamp01((now - P.t0) / DUR));
  // où en est la boucle : segment courant (0 = vue d'ensemble, k = catégorie k) et glissement depuis le précédent
  const cyc = loopMs(P), lt0 = loopTime(P, now), lt = lt0 % cyc;
  const seg = lt < TM.ov ? 0 : 1 + Math.floor((lt - TM.ov) / TM.cat);
  const segStart = seg === 0 ? 0 : TM.ov + (seg - 1) * TM.cat;
  const prev = seg === 0 ? cats.length : seg - 1;
  // image fixe et tout premier passage : la vue d'ensemble d'emblée (pas de glissement depuis la dernière catégorie)
  const settled = (P.still && P.theta === undefined) || (seg === 0 && lt0 < cyc && P.theta === undefined);
  const g = t < 1 ? 0 : settled ? 1 : ease(clamp01((lt - segStart) / TM.glide));
  const toFlat = (x, y) => [F.W / 2 + (x - F.cam.x) * F.cam.z, F.H / 2 + (y - F.cam.y) * F.cam.z];
  const viewOf = (s) => {
    if (s === 0 || !cats[s - 1]) return { fx: F.W / 2, fy: F.H / 2, z: 1 };
    const [fx, fy] = toFlat(cats[s - 1].x, cats[s - 1].y);
    return { fx, fy, z: CAT_ZOOM };
  };
  const A = viewOf(prev), B = viewOf(seg);
  const V = { fx: A.fx + (B.fx - A.fx) * g, fy: A.fy + (B.fy - A.fy) * g, z: Math.exp(Math.log(A.z) + (Math.log(B.z) - Math.log(A.z)) * g) };
  const hlOf = (s, i) => (s === 0 || !cats[s - 1] ? 1 : cats[s - 1].set.has(i) ? 1 : 0.16);
  // la vue plate remplit le cadre (même cadrage que la galaxie au départ) ; la story l'agrandit pour remplir le 9:16
  const sc = P.story ? Math.max(W / F.W, H / F.H) * 1.08 : 1;
  const phi = TILT * t, cp = Math.cos(phi), sp = Math.sin(phi), D = 1.7 * Math.max(W, H);
  const cy0 = H / 2 + H * (P.story ? 0.1 : 0.12) * t;
  const proj = (xf, yf) => {
    const xr = (xf - V.fx) * sc * V.z, yr = (yf - V.fy) * sc * V.z, den = D - yr * sp;
    const k = den < D * 0.25 ? 4 : D / den;
    return [W / 2 + xr * k, cy0 + yr * cp * k, k];
  };
  c.globalAlpha = 1; c.fillStyle = h.colors.bg; c.fillRect(0, 0, W, H);
  // le plan : l'image 2D découpée en bandes horizontales, chacune à l'échelle de sa profondeur
  const bh = Math.max(0.5, 2 / (sc * V.z));
  for (let y = 0; y < F.H; y += bh) {
    const [, y0] = proj(V.fx, y), [, y1, k] = proj(V.fx, Math.min(F.H, y + bh));
    if (y1 < -4 || y0 > H + 4) continue;
    const w = F.W * sc * V.z * k, x0 = W / 2 - (V.fx * sc * V.z) * k;
    c.drawImage(F.cv, 0, y * F.dpr, F.cv.width, Math.min(bh, F.H - y) * F.dpr, x0, y0, w, Math.max(0.6, y1 - y0 + 0.6));
  }
  // le reste s'assombrit, un peu plus quand une catégorie est à l'écran
  const dimA = 0.5 + 0.14 * (seg === 0 ? 1 - g : g);
  c.fillStyle = `rgba(10,9,13,${(dimA * t).toFixed(3)})`; c.fillRect(0, 0, W, H);
  // mes piles, du fond vers l'avant ; taille et hauteur selon mon poids d'écoute
  const rank = new Map(M.idxs.map((i, k) => [i, k]));
  const zf = Math.sqrt(V.z), grow = clamp01((t - 0.35) / 0.65);
  const piles = M.idxs.map((i) => {
    const [xf, yf] = toFlat(N[i].x, N[i].y), [x, y, k] = proj(xf, yf), r = Math.sqrt(M.w.get(i) / M.wmax);
    return { i, x, y, k, r, hl: hlOf(prev, i) + (hlOf(seg, i) - hlOf(prev, i)) * g };
  }).filter((p) => p.x > -200 && p.x < W + 200 && p.y > -200 && p.y < H + 400).sort((a, b) => a.y - b.y);
  for (const p of piles) {
    const s = (MIN_SIDE + (MAX_SIDE - MIN_SIDE) * p.r) * p.k * sc * zf * (0.55 + 0.45 * t);
    const layers = 2 + Math.round(4 * p.r), hgt = grow * (12 + 115 * p.r) * p.k * sc * zf * (P.story ? 0.6 : 1);
    c.globalAlpha = 0.55 * t * p.hl; c.drawImage(h.glow, p.x - s * 1.5, p.y - s * 0.7, s * 3, s * 1.4);
    if (hgt > 1) {
      const gr = c.createLinearGradient(0, p.y, 0, p.y - hgt);
      gr.addColorStop(0, h.hexA(h.colors.purple, 0.55)); gr.addColorStop(1, h.hexA(h.colors.purple, 0));
      c.globalAlpha = p.hl; c.fillStyle = gr; c.fillRect(p.x - s * 0.16, p.y - hgt, s * 0.32, hgt);
    }
    const img = h.cover(p.i);
    for (let j = 0; j < layers; j++) {
      const f = layers > 1 ? j / (layers - 1) : 1, cy = p.y - hgt * f - s / 2, top = j === layers - 1;
      c.globalAlpha = (top ? 1 : 0.3 + 0.45 * f) * (0.25 + 0.75 * p.hl);
      if (img) c.drawImage(img, p.x - s / 2, cy - s / 2, s, s);
      else { c.fillStyle = N[p.i].col || h.colors.purple; c.fillRect(p.x - s / 2, cy - s / 2, s, s); }
      if (top && p.hl > 0.5) { c.globalAlpha = grow * p.hl; c.strokeStyle = '#FFFFFF'; c.lineWidth = Math.max(1, 1.5 * p.k * sc); c.strokeRect(p.x - s / 2, cy - s / 2, s, s); }
    }
    p.top = p.y - hgt - s;
  }
  // noms : les 3 plus écoutés en plus gros, puis les autres artistes éclairés, sans chevauchement
  if (grow > 0.6) {
    const boxes = [], big = P.story ? 36 : 19, small = P.story ? 24 : 13;
    c.textAlign = 'center'; c.textBaseline = 'bottom'; c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = 6; c.fillStyle = '#FFFFFF';
    const order = piles.filter((p) => p.hl > 0.5).sort((a, b) => rank.get(a.i) - rank.get(b.i)).slice(0, P.story ? 5 : 12);
    for (const p of order) {
      const top3 = rank.get(p.i) < 3, fs = top3 ? big : small;
      c.font = `${top3 ? 800 : 700} ${fs}px ${top3 ? h.fonts.title + ', "Arial Narrow"' : h.fonts.ui + ', system-ui'}, sans-serif`;
      const nm = N[p.i].n, tw = c.measureText(nm).width, bx = [p.x - tw / 2 - 4, p.top - fs - 6, p.x + tw / 2 + 4, p.top - 2];
      if (boxes.some((b) => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1])) continue;
      boxes.push(bx); c.globalAlpha = ((grow - 0.6) / 0.4) * p.hl; c.fillText(nm, p.x, p.top - 4);
    }
    c.shadowBlur = 0;
  }
  // titre court de la catégorie à l'écran
  const cat = seg > 0 ? cats[seg - 1] : null;
  if (P.story) { storyOverlay(c, W, H, M, cats, prev, seg, g, h); c.globalAlpha = 1; return !P.still; }
  if (cat && t >= 1) {
    const fs = 26, y = H - 190;
    c.font = `800 ${fs}px ${h.fonts.title}, "Arial Narrow", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'top';
    const txt = `${cat.name} · ${cat.idxs.length} artiste${cat.idxs.length > 1 ? 's' : ''} · ${Math.round(cat.share * 100)} % de mon écoute`;
    const tw = c.measureText(txt).width;
    c.globalAlpha = 0.85 * g; c.fillStyle = 'rgba(10,9,13,0.8)'; c.beginPath(); c.roundRect(W / 2 - tw / 2 - 18, y - 10, tw + 36, fs + 22, (fs + 22) / 2); c.fill();
    c.globalAlpha = g; c.fillStyle = '#FFFFFF'; c.fillText(txt, W / 2, y);
  }
  c.globalAlpha = 1;
  h.drawLegend('TA GALAXIE SE RELÈVE', `${M.idxs.length} artistes · ${cats.map((q) => q.name).join(' · ')}`);
  return !P.still;
}

/** Les 3 artistes les plus écoutés d'une catégorie (ou de tout mon profil pour la vue d'ensemble). */
const top3 = (M, cat) => (cat ? [...cat.idxs].sort((a, b) => M.w.get(b) - M.w.get(a)) : M.idxs).slice(0, 3);

/**
 * Habillage de la story, lisible en deux secondes : en haut, le titre en très grand (mes catégories, ou « Mon Rap ») et
 * un seul chiffre ; en bas, les 3 pochettes les plus écoutées, grandes. Fondu enchaîné d'une étape à l'autre.
 */
function storyOverlay(c, W, H, M, cats, prev, seg, g, h) {
  const N = h.N, margin = 72;
  // voiles : la galaxie passe sous le titre et sous les pochettes sans gêner la lecture
  for (const [y0, y1] of [[0, 330], [H, H - 470]]) {
    const gr = c.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, h.hexA(h.colors.bg, 0.96)); gr.addColorStop(0.55, h.hexA(h.colors.bg, 0.7)); gr.addColorStop(1, h.hexA(h.colors.bg, 0));
    c.globalAlpha = 1; c.fillStyle = gr; c.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0));
  }
  const total = M.idxs.length;
  const textOf = (s) => {
    const cat = s > 0 ? cats[s - 1] : null;
    if (!cat) return { title: cats.map((q) => q.name).join(' · ') || 'Ma galaxie', big: `${total}`, small: 'artistes dans ma galaxie', cat };
    return { title: `Mon ${cat.name}`, big: `${Math.round(cat.share * 100)} %`, small: 'de mon écoute', cat };
  };
  const paint = (s, a, dy) => {
    if (a <= 0.01) return;
    const T = textOf(s);
    c.globalAlpha = a; c.textAlign = 'left'; c.textBaseline = 'top'; c.fillStyle = '#FFFFFF';
    let fs = 132;
    c.font = `800 ${fs}px ${h.fonts.title}, "Arial Narrow", sans-serif`;
    const tw = c.measureText(T.title).width;
    if (tw > W - 2 * margin) { fs = Math.max(64, Math.floor((fs * (W - 2 * margin)) / tw)); c.font = `800 ${fs}px ${h.fonts.title}, "Arial Narrow", sans-serif`; }
    c.fillText(T.title, margin, 6 + dy);
    const y2 = 6 + fs + 14 + dy;
    c.font = `800 96px ${h.fonts.title}, "Arial Narrow", sans-serif`; c.fillStyle = h.colors.purple300 || '#C9A2FF';
    c.fillText(T.big, margin, y2);
    const bw = c.measureText(T.big).width;
    c.font = `700 40px ${h.fonts.ui}, system-ui, sans-serif`; c.fillStyle = '#FFFFFF';
    c.fillText(T.small, margin + bw + 22, y2 + 46);
    // les 3 pochettes, avec le nom dessous
    const ids = top3(M, T.cat), side = 272, gap = (W - 2 * margin - 3 * side) / 2, y = H - side - 78;
    ids.forEach((i, k) => {
      const x = margin + k * (side + gap), pop = 1 + 0.06 * (1 - a), sd = side * pop, ox = x - (sd - side) / 2, oy = y - (sd - side) / 2 + dy * 0.5;
      c.globalAlpha = a;
      c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 30;
      const img = h.cover(i);
      if (img) c.drawImage(img, ox, oy, sd, sd); else { c.fillStyle = N[i].col || h.colors.purple; c.fillRect(ox, oy, sd, sd); }
      c.shadowBlur = 0;
      c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 3; c.strokeRect(ox, oy, sd, sd);
      c.font = `700 30px ${h.fonts.ui}, system-ui, sans-serif`; c.textAlign = 'center'; c.fillStyle = '#FFFFFF';
      let nm = N[i].n; while (c.measureText(nm).width > side + gap - 8 && nm.length > 4) nm = nm.slice(0, -2) + '…';
      c.fillText(nm, x + side / 2, y + side + 16);
      c.textAlign = 'left';
    });
  };
  paint(prev, 1 - g, -18 * g);
  paint(seg, g, 18 * (1 - g));
  c.globalAlpha = 1;
}

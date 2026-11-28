// Proposition E, « la galaxie se relève » : la même carte de pochettes (image 2D de la vue d'ensemble) s'incline en
// perspective, puis les pochettes de mes artistes montent en piles, d'autant plus hautes que je les écoute ; le reste
// reste à plat et s'assombrit. L'inclinaison part de la vue 2D (aucun saut) : le lien entre les deux saute aux yeux.

export const name = 'La galaxie se relève';
export const covers = true;
export const loop = false;

const TILT = (56 * Math.PI) / 180, DUR = 1700;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

export function title(M) {
  const top = M.peaks.slice(0, 2).map((p) => p.name);
  return top.length ? `Mes sommets : ${top.join(' et ')}` : 'Ma galaxie se relève';
}
export function stats(M) { return `${M.idxs.length} artistes · ${M.districts.length} quartiers`; }

export function draw(c, P, view, now, h) {
  const { W, H } = view, F = P.flat, M = P.model, N = h.N;
  if (!F) return false;
  const t = P.still ? 1 : ease(clamp01((now - P.t0) / DUR));
  // la vue plate remplit le cadre (même cadrage que la galaxie au départ) ; la story l'agrandit pour remplir le 9:16
  const sc = P.story ? Math.max(W / F.W, H / F.H) * 1.08 : 1;
  const phi = TILT * t, cp = Math.cos(phi), sp = Math.sin(phi), D = 1.7 * Math.max(W, H);
  const cy0 = H / 2 + H * (P.story ? 0.05 : 0.12) * t; // le plan descend un peu pour laisser monter les piles
  const proj = (xf, yf) => {
    const xr = (xf - F.W / 2) * sc, yr = (yf - F.H / 2) * sc, k = D / (D - yr * sp);
    return [W / 2 + xr * k, cy0 + yr * cp * k, k];
  };
  c.globalAlpha = 1; c.fillStyle = h.colors.bg; c.fillRect(0, 0, W, H);
  // le plan : l'image 2D découpée en bandes horizontales, chacune à l'échelle de sa profondeur
  const bh = Math.max(1, 2 / sc);
  for (let y = 0; y < F.H; y += bh) {
    const [, y0] = proj(F.W / 2, y), [, y1, k] = proj(F.W / 2, Math.min(F.H, y + bh));
    const w = F.W * sc * k;
    c.drawImage(F.cv, 0, y * F.dpr, F.cv.width, Math.min(bh, F.H - y) * F.dpr, W / 2 - w / 2, y0, w, Math.max(0.6, y1 - y0 + 0.6));
  }
  // le reste s'assombrit
  c.fillStyle = `rgba(10,9,13,${(0.55 * t).toFixed(3)})`; c.fillRect(0, 0, W, H);
  // mes piles, du fond vers l'avant
  const piles = M.idxs.map((i) => {
    const n = N[i], xf = F.W / 2 + (n.x - F.cam.x) * F.cam.z, yf = F.H / 2 + (n.y - F.cam.y) * F.cam.z;
    const [x, y, k] = proj(xf, yf);
    return { i, x, y, k, w: M.w.get(i) / M.wmax };
  }).sort((a, b) => a.y - b.y);
  const grow = clamp01((t - 0.35) / 0.65); // les piles montent une fois le plan incliné
  const boxes = [];
  for (const p of piles) {
    const s = (16 + 16 * p.w) * p.k * sc, layers = 2 + Math.round(5 * p.w), hgt = grow * (26 + 150 * p.w) * p.k * sc;
    // pied lumineux sur le plan
    c.globalAlpha = 0.5 * t; c.drawImage(h.glow, p.x - s * 1.6, p.y - s * 0.8, s * 3.2, s * 1.6);
    // faisceau
    if (hgt > 1) {
      const g = c.createLinearGradient(0, p.y, 0, p.y - hgt);
      g.addColorStop(0, h.hexA(h.colors.purple, 0.55)); g.addColorStop(1, h.hexA(h.colors.purple, 0));
      c.globalAlpha = 1; c.fillStyle = g; c.fillRect(p.x - s * 0.18, p.y - hgt, s * 0.36, hgt);
    }
    const img = h.cover(p.i);
    for (let j = 0; j < layers; j++) {
      const f = layers > 1 ? j / (layers - 1) : 1, cy = p.y - hgt * f - s / 2, top = j === layers - 1;
      c.globalAlpha = top ? 1 : 0.35 + 0.45 * f;
      if (img) c.drawImage(img, p.x - s / 2, cy - s / 2, s, s);
      else { c.fillStyle = N[p.i].col || h.colors.purple; c.fillRect(p.x - s / 2, cy - s / 2, s, s); }
      if (top) { c.globalAlpha = grow; c.strokeStyle = '#FFFFFF'; c.lineWidth = Math.max(1, 1.5 * p.k * sc); c.strokeRect(p.x - s / 2, cy - s / 2, s, s); }
    }
    p.top = p.y - hgt - s;
  }
  // noms de mes artistes les plus écoutés, au-dessus de leur pile, sans chevauchement
  if (grow > 0.6) {
    const fs = Math.round((P.story ? 24 : 13) * Math.min(1.3, sc));
    c.font = `700 ${fs}px ${h.fonts.ui}, system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'bottom';
    c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = 6; c.globalAlpha = (grow - 0.6) / 0.4; c.fillStyle = '#FFFFFF';
    for (const p of [...piles].sort((a, b) => b.w - a.w).slice(0, P.story ? 6 : 10)) {
      const name = N[p.i].n, tw = c.measureText(name).width, bx = [p.x - tw / 2 - 4, p.top - fs - 6, p.x + tw / 2 + 4, p.top - 2];
      if (boxes.some((b) => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1])) continue;
      boxes.push(bx); c.fillText(name, p.x, p.top - 4);
    }
    c.shadowBlur = 0;
  }
  c.globalAlpha = 1;
  h.drawLegend('TA GALAXIE SE RELÈVE', `${M.idxs.length} artistes · ${M.peaks.slice(0, 3).map((q) => q.name).join(' · ')}`);
  return !P.still && t < 1;
}

// Récap ?perso=R, chapitre 5 « Ma constellation signée » (la carte finale à partager, reprise de la proposition G) :
// la carte s'assombrit, la figure se trace trait par trait aux vraies positions de mes artistes, chaque pochette grossit
// à son tour (taille selon l'écoute) en s'écartant juste assez pour rester lisible, puis le nom (« La Rap-Jazz ») et le
// nombre d'artistes. À la fin tout rentre dans la carte, et le récap peut reboucler sur le chapitre 1.
// Interface d'un chapitre (enchaîné par la session carte) : ms, title(R), camera(R, view, t), draw(c, R, view, t, h).
import { constellation, coverStar } from './perso-g.js';

export const ms = 3000;
export const title = (R) => constellation(R.model, R.data).title;

const STARS = 7;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const phase = (t, a, b) => clamp01((t - a) / (b - a));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeBack = (t) => { const k = 1.70158; return 1 + (k + 1) * (t - 1) ** 3 + k * (t - 1) ** 2; };
// bande de l'écran où se pose la figure (fractions de la hauteur) : le titre et le chiffre restent dessous
const BAND = { top: 0.2, bottom: 0.6, side: 0.14 };

/** Étoiles, ordre de tracé (en largeur depuis l'artiste le plus écouté, le long de l'arbre couvrant). */
function figure(R) {
  if (R._sig) return R._sig;
  const s = constellation(R.model, R.data), stars = s.stars.slice(0, STARS), N = R.data.nodes;
  // arbre couvrant minimal (Prim) sur ces étoiles-là : chacune est atteinte par un trait
  const d2 = (a, b) => (N[a].x - N[b].x) ** 2 + (N[a].y - N[b].y) ** 2;
  const edges = [], best = stars.slice(1).map((j) => ({ j, d: d2(j, stars[0]), from: stars[0] }));
  while (best.length) {
    let k = 0; for (let i = 1; i < best.length; i++) if (best[i].d < best[k].d) k = i;
    const { j, from } = best.splice(k, 1)[0]; edges.push([from, j]);
    for (const b of best) { const d = d2(b.j, j); if (d < b.d) { b.d = d; b.from = j; } }
  }
  const seen = new Set([stars[0]]), order = [];
  for (let grew = true; grew;) {
    grew = false;
    for (const [a, b] of edges) {
      const [p, q] = seen.has(a) && !seen.has(b) ? [a, b] : seen.has(b) && !seen.has(a) ? [b, a] : [null, null];
      if (p !== null) { seen.add(q); order.push([p, q]); grew = true; }
    }
  }
  const wmax = Math.max(...stars.map((i) => R.model.w?.get(i) || 1));
  return (R._sig = { s, stars, order, wmax, layouts: new Map() });
}

/** Caméra qui pose la figure dans la bande ; elle se rapproche à peine pendant le chapitre. */
export function camera(R, view, t) {
  const F = figure(R), N = R.data.nodes, { W, H } = view;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of F.stars) { x0 = Math.min(x0, N[i].x); x1 = Math.max(x1, N[i].x); y0 = Math.min(y0, N[i].y); y1 = Math.max(y1, N[i].y); }
  const bw = W * (1 - 2 * BAND.side), bh = H * (BAND.bottom - BAND.top);
  const z = Math.min(bw / Math.max(1, x1 - x0), bh / Math.max(1, y1 - y0)) * (1 + 0.04 * t);
  const by = H * (BAND.top + BAND.bottom) / 2; // centre de la bande, à l'écran
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - (by - H / 2) / z, z };
}

/** Taille et décalage (en unités monde) de chaque pochette, pour qu'elles ne se recouvrent pas à la caméra finale. */
function layout(R, F, W, H) {
  const key = `${Math.round(W)}x${Math.round(H)}`;
  if (F.layouts.has(key)) return F.layouts.get(key);
  const cam = camera(R, { W, H }, 1), N = R.data.nodes, u = W / 1080;
  const pts = F.stars.map((i) => ({ i, x: W / 2 + (N[i].x - cam.x) * cam.z, y: H / 2 + (N[i].y - cam.y) * cam.z, s: (130 + 110 * ((R.model.w?.get(i) || 1) / F.wmax)) * u }));
  const x0s = pts.map((p) => [p.x, p.y]);
  for (let it = 0; it < 200; it++) {
    for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
      const A = pts[a], B = pts[b], need = (A.s + B.s) / 2 + 95 * u;
      let dx = B.x - A.x, dy = B.y - A.y; const d = Math.hypot(dx, dy);
      if (d < need) { if (d < 0.02) { dx = 1; dy = 0.3; } const m = (need - d) / 2 / (Math.hypot(dx, dy) || 1); A.x -= dx * m; A.y -= dy * m; B.x += dx * m; B.y += dy * m; }
    }
    for (const p of pts) { p.x = Math.max(p.s / 2 + 40 * u, Math.min(W - p.s / 2 - 40 * u, p.x)); p.y = Math.max(H * 0.17 + p.s / 2, Math.min(H * 0.64 - p.s / 2, p.y)); }
  }
  const L = new Map(pts.map((p, k) => [p.i, { s: p.s, dx: (p.x - x0s[k][0]) / cam.z, dy: (p.y - x0s[k][1]) / cam.z }]));
  F.layouts.set(key, L);
  return L;
}

export function draw(c, R, view, t, h) {
  const F = figure(R), N = h.N, { W, H, cam } = view, u = W / 1080, L = layout(R, F, W, H);
  const UI = `${h.fonts.ui}, system-ui, sans-serif`, TITLE = `${h.fonts.title}, "Arial Narrow", sans-serif`;
  const out = 1 - ease(phase(t, 0.9, 1));
  // 1. la carte s'assombrit
  c.fillStyle = `rgba(10,9,13,${(0.74 * ease(phase(t, 0, 0.18)) * out).toFixed(3)})`; c.fillRect(0, 0, W, H);
  // calendrier : la première pochette, puis un trait et une pochette par artiste
  const T0 = 0.1, STEP = 0.42 / Math.max(1, F.order.length), pop = (t0) => clamp01((t - t0) / 0.12);
  const born = new Map([[F.stars[0], T0]]);
  F.order.forEach(([, q], k) => born.set(q, T0 + 0.05 + (k + 1) * STEP));
  // position d'une étoile : sa place sur la carte, décalée à mesure qu'elle grossit
  const pos = (i) => { const l = L.get(i), e = Math.min(1, pop(born.get(i)) * out); return [W / 2 + (N[i].x + l.dx * e - cam.x) * cam.z, H / 2 + (N[i].y + l.dy * e - cam.y) * cam.z]; };
  // 2. les traits
  c.save(); c.lineCap = 'round'; c.globalAlpha = out;
  F.order.forEach(([p, q], k) => {
    const f = ease(clamp01((t - (T0 + 0.05 + k * STEP)) / STEP)); if (f <= 0) return;
    const [ax, ay] = pos(p), [bx, by] = pos(q);
    for (const [lw, col] of [[18 * u, h.hexA(h.colors.purple, 0.35)], [5 * u, h.colors.purple300]]) {
      c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(ax, ay); c.lineTo(ax + (bx - ax) * f, ay + (by - ay) * f); c.stroke();
    }
  });
  c.restore();
  // 3. les pochettes, la plus écoutée par-dessus, puis les noms au-dessus de tout
  for (let k = F.stars.length - 1; k >= 0; k--) {
    const i = F.stars[k], e = pop(born.get(i)); if (e <= 0) continue;
    const [x, y] = pos(i), s = Math.max(10, L.get(i).s * easeBack(e) * out);
    coverStar(c, h.cover(i), x, y, s, k === 0 ? h.colors.acid : h.colors.purple, 40 * u, Math.min(1, e * 2) * (out > 0.02 ? 1 : 0));
  }
  c.save(); c.font = `700 ${Math.round(32 * u)}px ${UI}`; c.textAlign = 'center'; c.textBaseline = 'top'; c.lineWidth = 9 * u; c.lineJoin = 'round';
  for (const i of F.stars) {
    const e = pop(born.get(i)); if (e <= 0.5) continue;
    const [x, y] = pos(i), s = L.get(i).s;
    c.globalAlpha = clamp01((e - 0.5) * 2) * out;
    c.strokeStyle = 'rgba(10,9,13,0.92)'; c.strokeText(N[i].n, x, y + s / 2 + 12 * u);
    c.fillStyle = '#FFFFFF'; c.fillText(N[i].n, x, y + s / 2 + 12 * u);
  }
  c.restore();
  // 4. logo, surtitre, le nom de la figure et le chiffre
  const ta = ease(phase(t, 0.62, 0.76)) * out, na = ease(phase(t, 0.7, 0.84)) * out;
  c.save(); c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  c.globalAlpha = ease(phase(t, 0.05, 0.2)) * out;
  if (h.logo) { const lh = 60 * u; c.drawImage(h.logo, 72 * u, H * 0.06, (h.logo.width / h.logo.height) * lh, lh); }
  c.font = `700 ${Math.round(30 * u)}px ${UI}`; c.letterSpacing = `${Math.round(6 * u)}px`; c.fillStyle = h.colors.purple300;
  c.fillText('MA CONSTELLATION SIGNÉE', 72 * u, H * 0.06 + 130 * u); c.letterSpacing = '0px';
  if (ta > 0) {
    c.globalAlpha = ta; c.fillStyle = '#FFFFFF';
    let size = 190; c.font = `800 ${Math.round(size * u)}px ${TITLE}`;
    while (c.measureText(F.s.title).width > W - 144 * u && size > 100) { size -= 10; c.font = `800 ${Math.round(size * u)}px ${TITLE}`; }
    c.fillText(F.s.title, 72 * u, H * 0.735 + 40 * u * (1 - ta));
  }
  if (na > 0) {
    c.globalAlpha = na; c.font = `800 ${Math.round(150 * u)}px ${TITLE}`; c.fillStyle = h.colors.acid;
    const y = H * 0.815 + 30 * u * (1 - na);
    c.fillText(String(F.s.n), 72 * u, y);
    const nw = c.measureText(String(F.s.n)).width;
    c.font = `700 ${Math.round(46 * u)}px ${UI}`; c.fillStyle = '#FFFFFF'; c.fillText('artistes dans ma galaxie', 72 * u + nw + 24 * u, y - 14 * u);
  }
  c.restore();
}

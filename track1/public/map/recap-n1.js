// Récap ?perso=R, chapitre 1 « Mon artiste n°1 » : de la vue d'ensemble, la caméra plonge sur l'artiste que j'aime le plus ;
// sa pochette sort de la carte et grossit au milieu de l'écran, avec son nom et le nombre de ses titres dans mes coups de
// cœur. À la fin, la pochette rentre à sa place sur la carte : le chapitre suivant reprend la même carte, sans coupe.
// Interface d'un chapitre (enchaîné par la session carte) : ms, title(R), camera(R, view, t), draw(c, R, view, t, h).
// R = { model (buildPerso), data } ; le chiffre vient de perso.json (w = titres aimés + suivi), pas d'un compte d'écoutes.
import { coverStar } from './perso-g.js';

export const ms = 3000;
export const title = () => 'Mon artiste n°1';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const phase = (t, a, b) => clamp01((t - a) / (b - a));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeBack = (t) => { const k = 1.4; return 1 + (k + 1) * (t - 1) ** 3 + k * (t - 1) ** 2; };

/** Mon n°1 : index du nœud, nombre de titres aimés, caméra de départ (toute la galaxie). */
function top(R) {
  if (R._n1) return R._n1;
  const i = R.model.idxs[0], b = R.data.bounds || { minX: -500, maxX: 500, minY: -500, maxY: 500 };
  return (R._n1 = { i, likes: Math.round(R.model.w?.get(i) || 0), b });
}

/** Caméra : vue d'ensemble, puis plongée sur la pochette (qui se pose aux deux cinquièmes de la hauteur), puis on recule un peu. */
export function camera(R, view, t) {
  const T = top(R), n = R.data.nodes[T.i], { W, H } = view;
  const z0 = Math.min(W / ((T.b.maxX - T.b.minX) * 1.08), H / ((T.b.maxY - T.b.minY) * 1.08));
  const c0 = { x: (T.b.minX + T.b.maxX) / 2, y: (T.b.minY + T.b.maxY) / 2 };
  const z1 = W / 70; // une dizaine de voisins dans la largeur
  const y1 = n.y + (H * 0.08) / z1; // l'artiste un peu au-dessus du centre
  const k = ease(phase(t, 0.02, 0.55)), back = ease(phase(t, 0.86, 1)) * 0.45;
  const z = z0 * (z1 / z0) ** (k * (1 - back));
  const m = k * (1 - back * 0.6);
  return { x: c0.x + (n.x - c0.x) * m, y: c0.y + (y1 - c0.y) * m, z };
}

export function draw(c, R, view, t, h) {
  const T = top(R), N = h.N, n = N[T.i], { W, H, cam } = view, u = W / 1080;
  const UI = `${h.fonts.ui}, system-ui, sans-serif`, TITLE = `${h.fonts.title}, "Arial Narrow", sans-serif`;
  const sx = W / 2 + (n.x - cam.x) * cam.z, sy = H / 2 + (n.y - cam.y) * cam.z;
  const out = 1 - ease(phase(t, 0.86, 0.98)); // tout rentre dans la carte à la fin
  // voile sur toute la carte, plus sombre sur les bords, qui se resserre sur l'artiste
  const v = ease(phase(t, 0.3, 0.6)) * out;
  if (v > 0) {
    const g = c.createRadialGradient(W / 2, H * 0.42, W * 0.2, W / 2, H * 0.42, H * 0.7);
    g.addColorStop(0, `rgba(10,9,13,${(0.55 * v).toFixed(3)})`); g.addColorStop(1, `rgba(10,9,13,${(0.92 * v).toFixed(3)})`);
    c.fillStyle = g; c.fillRect(0, 0, W, H);
  }
  // la pochette quitte sa place sur la carte et grossit au milieu
  const g = phase(t, 0.4, 0.72), e = easeBack(g) * out;
  if (e > 0) {
    const big = 560 * u, small = Math.max(14, 6.9 * cam.z * 0.8);
    const s = small + (big - small) * e, m = Math.min(1, e);
    const x = sx + (W / 2 - sx) * m, y = sy + (H * 0.42 - sy) * m;
    coverStar(c, h.cover(T.i), x, y, s, h.colors.acid, 60 * u, Math.min(1, g * 3) * (out > 0 ? 1 : 0));
  }
  // surtitre, nom, chiffre
  const ta = ease(phase(t, 0.58, 0.78)) * out, na = ease(phase(t, 0.66, 0.86)) * out;
  c.save(); c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  if (ta > 0) {
    c.globalAlpha = ta;
    c.font = `700 ${Math.round(34 * u)}px ${UI}`; c.letterSpacing = `${Math.round(7 * u)}px`; c.fillStyle = h.colors.purple300;
    c.fillText('MON ARTISTE N°1', W / 2, H * 0.12); c.letterSpacing = '0px';
    let size = 150; c.font = `800 ${Math.round(size * u)}px ${TITLE}`;
    while (c.measureText(n.n).width > W * 0.9 && size > 70) { size -= 8; c.font = `800 ${Math.round(size * u)}px ${TITLE}`; }
    c.lineWidth = 10 * u; c.strokeStyle = 'rgba(10,9,13,0.85)'; c.lineJoin = 'round';
    const ny = H * 0.42 + 440 * u + 30 * u * (1 - ta);
    c.strokeText(n.n, W / 2, ny); c.fillStyle = '#FFFFFF'; c.fillText(n.n, W / 2, ny);
  }
  if (na > 0 && T.likes > 0) {
    c.globalAlpha = na;
    const y = H * 0.42 + 620 * u + 24 * u * (1 - na);
    c.font = `800 ${Math.round(150 * u)}px ${TITLE}`; const nw = c.measureText(String(T.likes)).width;
    c.font = `700 ${Math.round(40 * u)}px ${UI}`; const l1 = 'titres dans mes', l2 = 'coups de cœur';
    const lw = Math.max(c.measureText(l1).width, c.measureText(l2).width), x0 = W / 2 - (nw + 24 * u + lw) / 2;
    c.textAlign = 'left';
    c.font = `800 ${Math.round(150 * u)}px ${TITLE}`; c.fillStyle = h.colors.acid; c.fillText(String(T.likes), x0, y);
    c.font = `700 ${Math.round(40 * u)}px ${UI}`; c.fillStyle = '#FFFFFF';
    c.fillText(l1, x0 + nw + 24 * u, y - 62 * u); c.fillText(l2, x0 + nw + 24 * u, y - 14 * u);
  }
  c.restore();
}

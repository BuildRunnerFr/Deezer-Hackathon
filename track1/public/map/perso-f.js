// Proposition F, « ma planète » : la même galaxie de pochettes (image 2D de la vue d'ensemble) s'enroule sur une sphère
// qui tourne lentement ; mes continents restent éclairés, le reste passe dans l'ombre. La transition déforme l'image 2D
// pixel par pixel jusqu'à la sphère, sans saut. Rendu en demi-résolution (ImageData), agrandi à l'écran.
import { heightField, sampleField } from './perso.js';

export const name = 'Ma planète';
export const covers = true;
export const loop = true;

const DUR = 1800, SPIN = 0.0001; // durée de l'enroulement (ms) ; vitesse de rotation (radians par ms)
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const TAU = Math.PI * 2;

export function title(M) { return M.peaks[0] ? `Ma planète : ${M.peaks[0].name}` : 'Ma planète musicale'; }
export function stats(M) { return `${M.idxs.length} artistes · ${M.districts.length} quartiers éclairés`; }

/** Pixels de l'image 2D (à sa taille d'écran) et lumière de chaque endroit (mes artistes éclairent leur voisinage). */
function texture(P, h) {
  if (P.tex) return P.tex;
  const F = P.flat, w = Math.round(F.W), hh = Math.round(F.H);
  const cv = h.makeCanvas(w, hh), c = cv.getContext('2d');
  c.drawImage(F.cv, 0, 0, w, hh);
  const px = c.getImageData(0, 0, w, hh).data;
  const field = heightField(h.data, P.model);
  const s = 4, lw = Math.ceil(w / s), lh = Math.ceil(hh / s), light = new Float32Array(lw * lh);
  for (let y = 0; y < lh; y++) {
    for (let x = 0; x < lw; x++) {
      const wx = F.cam.x + (x * s - w / 2) / F.cam.z, wy = F.cam.y + (y * s - hh / 2) / F.cam.z;
      light[y * lw + x] = 0.3 + 1.0 * Math.min(1, sampleField(field, wx, wy) * 3);
    }
  }
  P.tex = { w, h: hh, px, light, lw, lh, s };
  return P.tex;
}

export function draw(c, P, view, now, h) {
  const { W, H } = view, F = P.flat, M = P.model, N = h.N;
  if (!F) return false;
  const t = P.still ? 1 : ease(clamp01((now - P.t0) / DUR));
  const rot = P.theta !== undefined ? P.theta - 0.6 : P.still ? 0 : Math.max(0, now - P.t0 - DUR) * SPIN;
  c.globalAlpha = 1;
  if (t <= 0 && !P.story) { c.drawImage(F.cv, 0, 0, W, H); return true; }
  const T = texture(P, h);
  const sc = P.story ? Math.max(W / F.W, H / F.H) : 1;
  const R = Math.min(W, H) * (P.story ? 0.41 : 0.4), cx = W / 2, cy = H * (P.story ? 0.46 : 0.5);
  const q = t < 1 ? 0.5 : 0.65, ow = Math.ceil(W * q), oh = Math.ceil(H * q);
  if (!P.out || P.out.width !== ow || P.out.height !== oh) { P.out = h.makeCanvas(ow, oh); P.img = P.out.getContext('2d').createImageData(ow, oh); }
  const d = P.img.data, px = T.px, L = T.light;
  d.fill(0);
  // une fois enroulée, seule la boîte du disque change
  const x0 = t < 1 ? 0 : Math.max(0, Math.floor((cx - R) * q)), x1 = t < 1 ? ow : Math.min(ow, Math.ceil((cx + R) * q));
  const y0 = t < 1 ? 0 : Math.max(0, Math.floor((cy - R) * q)), y1 = t < 1 ? oh : Math.min(oh, Math.ceil((cy + R) * q));
  for (let oy = y0; oy < y1; oy++) {
    const y = (oy + 0.5) / q, vF = F.H / 2 + (y - H / 2) / sc, ny = (y - cy) / R;
    for (let ox = x0; ox < x1; ox++) {
      const x = (ox + 0.5) / q, uF = F.W / 2 + (x - W / 2) / sc, nx = (x - cx) / R, r2 = nx * nx + ny * ny;
      let uS = uF, vS = vF, shS = 0;
      if (r2 <= 1) {
        const z = Math.sqrt(1 - r2), lon = Math.atan2(nx, z) + rot, lat = Math.asin(ny);
        uS = ((((lon / TAU + 0.5) % 1) + 1) % 1) * T.w; vS = (lat / Math.PI + 0.5) * T.h;
        const li = Math.min(T.lh - 1, (vS / T.s) | 0) * T.lw + Math.min(T.lw - 1, (uS / T.s) | 0);
        shS = (0.3 + 0.7 * z) * L[li];
      }
      const u = (uF + (uS - uF) * t) | 0, v = (vF + (vS - vF) * t) | 0, sh = 1 + (shS - 1) * t;
      if (u < 0 || v < 0 || u >= T.w || v >= T.h || sh <= 0) continue;
      const si = (v * T.w + u) * 4, di = (oy * ow + ox) * 4;
      d[di] = Math.min(255, px[si] * sh); d[di + 1] = Math.min(255, px[si + 1] * sh); d[di + 2] = Math.min(255, px[si + 2] * sh); d[di + 3] = 255;
    }
  }
  P.out.getContext('2d').putImageData(P.img, 0, 0);
  c.fillStyle = h.colors.bg; c.fillRect(0, 0, W, H);
  c.imageSmoothingEnabled = true; c.drawImage(P.out, 0, 0, W, H);
  // atmosphère : un liseré violet autour de la planète
  if (t > 0.5) {
    const g = c.createRadialGradient(cx, cy, R * 0.96, cx, cy, R * 1.12);
    g.addColorStop(0, h.hexA(h.colors.purple, 0)); g.addColorStop(0.25, h.hexA(h.colors.purple, 0.5 * (t - 0.5) * 2)); g.addColorStop(1, h.hexA(h.colors.purple, 0));
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R * 1.12, 0, TAU); c.fill();
  }
  // noms de mes sommets, posés sur la face visible
  if (t >= 1) {
    const fs = P.story ? 30 : 16;
    c.font = `800 ${fs}px ${h.fonts.title}, "Arial Narrow", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.shadowColor = 'rgba(0,0,0,0.95)'; c.shadowBlur = 8; c.fillStyle = '#FFFFFF';
    for (const pk of M.peaks.slice(0, 4)) {
      const uf = F.W / 2 + (pk.x - F.cam.x) * F.cam.z, vf = F.H / 2 + (pk.y - F.cam.y) * F.cam.z;
      const lon = (uf / T.w - 0.5) * TAU - rot, lat = (vf / T.h - 0.5) * Math.PI;
      if (Math.cos(lon) * Math.cos(lat) < 0.25) continue; // de l'autre côté ou trop près du bord
      c.globalAlpha = Math.min(1, (Math.cos(lon) * Math.cos(lat) - 0.25) * 4);
      c.fillText(pk.name.toUpperCase(), cx + R * Math.sin(lon) * Math.cos(lat), cy + R * Math.sin(lat));
    }
    c.shadowBlur = 0; c.globalAlpha = 1;
  }
  h.drawLegend('TA PLANÈTE', `${M.idxs.length} artistes · ${M.districts.length} quartiers éclairés`);
  void N;
  return !P.still;
}

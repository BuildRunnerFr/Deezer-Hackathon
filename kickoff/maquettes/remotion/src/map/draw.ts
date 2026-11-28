// Rendu Canvas 2D de la carte. Pur : mêmes entrées, même image.
import { Cam, toScreen, W, H } from './camera';
import { MapData } from './data';
import { C, FONT, hexA } from '../lib/brand';
import { clamp01 } from '../lib/anim';
export type DrawOpts = {
  cam: Cam; frame: number;
  imgs: Map<number, HTMLImageElement>;
  mine?: number[]; mineAlpha?: number;
  highlight?: Map<number, number>; dim?: number;
  lasso?: { pts: [number, number][]; closed: number } | null;
  route?: { pts: [number, number][] } | null;
  routeStops?: { idx: number; a: number }[];
  playing?: { idx: number; amp: number; bins: number[] } | null;
  hover?: { idx: number; k: number } | null;
  pinLabel?: { title: string; artist: string } | null;
  labelScale?: number; coverBoost?: number; extraCovers?: Set<number>;
  routeGhost?: { pts: [number, number][]; a: number } | null; marker?: { x: number; y: number; a: number } | null; target?: { x: number; y: number; r: number; a: number; label?: string } | null;
};
let terrain: { cv: HTMLCanvasElement; x0: number; y0: number; s: number } | null = null;
function buildTerrain(d: MapData) {
  const xs = d.nodes.map(n => n.x), ys = d.nodes.map(n => n.y);
  const x0 = Math.min(...xs) - 220, y0 = Math.min(...ys) - 220, x1 = Math.max(...xs) + 220, y1 = Math.max(...ys) + 220;
  const s = 0.9; const w = Math.ceil((x1 - x0) * s), h = Math.ceil((y1 - y0) * s);
  const a = document.createElement('canvas'); a.width = w; a.height = h; const c = a.getContext('2d')!;
  c.globalCompositeOperation = 'lighter';
  for (const n of d.nodes) { const x = (n.x - x0) * s, y = (n.y - y0) * s, r = (34 + n.pop * 30) * s; const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, hexA(n.col, 0.085)); g.addColorStop(1, hexA(n.col, 0)); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); }
  const b = document.createElement('canvas'); b.width = w; b.height = h; const cb = b.getContext('2d')!; cb.filter = 'blur(18px)'; cb.drawImage(a, 0, 0);
  terrain = { cv: b, x0, y0, s };
}
// poussière de fond, parallaxe lente (déterministe)
const dust: [number, number, number][] = (() => { let s = 12345; const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; return Array.from({ length: 700 }, () => [r() * 6000 - 3000, r() * 4000 - 2000, r()] as [number, number, number]); })();
function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) { c.beginPath(); c.roundRect(x, y, w, h, r); }
export type CoverPlacement = { idx: number; sx: number; sy: number; size: number; a: number };
export function drawMap(c: CanvasRenderingContext2D, d: MapData, o: DrawOpts): CoverPlacement[] {
  if (!terrain) buildTerrain(d);
  const { cam } = o; const z = cam.z; const T = terrain!;
  c.save(); c.fillStyle = C.bg; c.fillRect(0, 0, W, H);
  // poussière (parallaxe 0.35)
  for (const [x, y, k] of dust) { const p = 0.25 + k * 0.2; const sx = ((x - cam.x * p) * Math.pow(z, 0.35) + W / 2) % 3000, sy = ((y - cam.y * p) * Math.pow(z, 0.35) + H / 2) % 2000; const X = sx < 0 ? sx + 3000 : sx, Y = sy < 0 ? sy + 2000 : sy; if (X > W || Y > H) continue; c.fillStyle = `rgba(255,255,255,${0.05 + k * 0.12})`; c.fillRect(X, Y, 1 + k, 1 + k); }
  // terrain coloré par genre
  { const [sx, sy] = toScreen(cam, T.x0, T.y0); c.globalAlpha = (0.95 - 0.6 * clamp01((z - 1.4) / 3)) * (1 - (o.dim || 0) * 0.55); c.drawImage(T.cv, sx, sy, T.cv.width / T.s * z, T.cv.height / T.s * z); c.globalAlpha = 1; }
  const N = d.nodes; const S = new Float32Array(N.length * 2);
  for (let i = 0; i < N.length; i++) { S[i * 2] = W / 2 + (N[i].x - cam.x) * z; S[i * 2 + 1] = H / 2 + (N[i].y - cam.y) * z; }
  const on = (i: number, m = 80) => S[i * 2] > -m && S[i * 2] < W + m && S[i * 2 + 1] > -m && S[i * 2 + 1] < H + m;
  const dim = o.dim || 0; const hl = o.highlight;
  // liens
  const la = (0.05 + 0.04 * clamp01((z - 0.8) / 1.5) - 0.04 * clamp01((z - 2.5) / 3)) * (1 - dim * 0.6);
  c.lineWidth = Math.min(1.4, 0.6 + z * 0.08); c.strokeStyle = `rgba(255,255,255,${la})`; c.beginPath();
  for (const [a, b] of d.links) { if (!on(a, 400) && !on(b, 400)) continue; c.moveTo(S[a * 2], S[a * 2 + 1]); c.lineTo(S[b * 2], S[b * 2 + 1]); }
  c.stroke();
  // constellation « mes artistes »
  const ma = o.mineAlpha ?? 0;
  if (o.mine && ma > 0) {
    c.strokeStyle = hexA(C.acid, 0.7 * ma); c.lineWidth = 2; c.beginPath();
    o.mine.forEach((i, k) => { if (k === 0) c.moveTo(S[i * 2], S[i * 2 + 1]); else c.lineTo(S[i * 2], S[i * 2 + 1]); }); c.stroke();
  }
  // points
  for (let i = 0; i < N.length; i++) {
    if (!on(i, 10)) continue; const n = N[i]; const h = hl?.get(i) || 0;
    const r = (1.1 + n.pop * 2.6) * Math.min(2.2, Math.pow(z, 0.45)) * (1 + h * 0.6);
    c.globalAlpha = (0.55 + n.pop * 0.45) * (1 - dim * (1 - h) * 0.75);
    c.fillStyle = h > 0 ? '#ffffff' : n.col; c.beginPath(); c.arc(S[i * 2], S[i * 2 + 1], r, 0, 6.2832); c.fill();
  }
  c.globalAlpha = 1;
  const lb: number[][] = []; if (o.mine && ma > 0) o.mine.forEach((i, k) => { const x = S[i * 2], y = S[i * 2 + 1]; const tw = 0.8 + 0.2 * Math.sin(o.frame * 0.25 + k * 1.7); const R = 46 * tw; const g = c.createRadialGradient(x, y, 0, x, y, R); g.addColorStop(0, hexA(C.acid, 0.95 * ma)); g.addColorStop(0.18, hexA(C.acid, 0.45 * ma)); g.addColorStop(1, hexA(C.acid, 0)); c.fillStyle = g; c.fillRect(x - R, y - R, 2 * R, 2 * R);
    c.fillStyle = hexA(C.acid, ma); c.beginPath(); c.moveTo(x, y - 14 * tw); c.lineTo(x + 3, y); c.lineTo(x, y + 14 * tw); c.lineTo(x - 3, y); c.closePath(); c.fill(); c.beginPath(); c.moveTo(x - 14 * tw, y); c.lineTo(x, y + 3); c.lineTo(x + 14 * tw, y); c.lineTo(x, y - 3); c.closePath(); c.fill();
    c.fillStyle = hexA('#ffffff', ma); c.beginPath(); c.arc(x, y, 4, 0, 6.3); c.fill();
    c.font = `700 19px ${FONT.ui}`; const w = c.measureText(N[i].n).width; const bx = [x + 14, y - 26, x + 18 + w, y - 2]; if (!lb.some(b => bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1])) { lb.push(bx); c.textAlign = 'left'; c.textBaseline = 'middle'; c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = 8; c.fillStyle = hexA(C.acid, ma); c.fillText(N[i].n, x + 14, y - 14); c.shadowBlur = 0; } });
  // pochettes : taille voulue selon zoom et popularité, réduite pour ne pas chevaucher une plus populaire
  const placed: CoverPlacement[] = []; const boost = o.coverBoost ?? 1;
  const cand: number[] = [];
  for (let i = 0; i < N.length; i++) { if (!N[i].c || !on(i, 60)) continue; const want = z * (5 + 9 * N[i].pop) * boost; if (want < 14 && !(o.extraCovers?.has(i))) continue; cand.push(i); }
  cand.sort((a, b) => (N[b].pop + (hl?.get(b) || 0)) - (N[a].pop + (hl?.get(a) || 0)) || a - b);
  for (const i of cand) {
    const want = Math.min(150, z * (5 + 9 * N[i].pop) * boost); let size = want; const x = S[i * 2], y = S[i * 2 + 1];
    for (const p of placed) { const dc = Math.max(Math.abs(p.sx - x), Math.abs(p.sy - y)); const allow = 2 * dc - p.size - 6; if (allow < size) size = allow; if (size < 10) break; }
    const a = clamp01((size - 12) / 12) * clamp01((want - 14) / 10 + (o.extraCovers?.has(i) ? 1 : 0));
    if (a <= 0) continue; placed.push({ idx: i, sx: x, sy: y, size, a });
  }
  // dessin du plus petit au plus grand
  for (const p of [...placed].reverse()) {
    const n = N[p.idx]; const img = o.imgs.get(n.c); const h = hl?.get(p.idx) || 0;
    let size = p.size; if (o.hover && o.hover.idx === p.idx) size *= 1 + 0.55 * o.hover.k;
    const x = p.sx - size / 2, y = p.sy - size / 2; const r = Math.max(3, size * 0.12);
    c.globalAlpha = p.a * (1 - dim * (1 - h) * 0.7);
    if (!img || !img.naturalWidth) { c.globalAlpha = 1; continue; }
    c.save(); c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = size * 0.25; c.shadowOffsetY = size * 0.06; roundRect(c, x, y, size, size, r); c.fillStyle = '#111'; c.fill(); c.restore();
    { c.save(); roundRect(c, x, y, size, size, r); c.clip(); c.drawImage(img, x, y, size, size); c.restore(); }
    if (h > 0) { c.strokeStyle = hexA(C.white, h * p.a); c.lineWidth = 2.5; roundRect(c, x - 3, y - 3, size + 6, size + 6, r + 3); c.stroke(); }
    if (size > 54 && (o.labelScale ?? 1) > 0) { c.globalAlpha = p.a * clamp01((size - 54) / 16) * (1 - dim * (1 - h) * 0.7); c.font = `700 ${Math.min(17, 11 + size * 0.05)}px ${FONT.ui}`; c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'top'; const label = fit(c, n.n, size + 30); c.fillText(label, p.sx, y + size + 7); }
    c.globalAlpha = 1;
  }
  // étiquettes de continents et de quartiers
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const ca = (1 - clamp01((z - 1.25) / 1.0)) * (1 - dim * 0.8) * (1 - ma * 0.6) * (o.labelScale ?? 1);
  if (ca > 0.01) for (const t of d.continents) { const [x, y] = toScreen(cam, t.x, t.y); c.globalAlpha = ca; c.font = `800 ${Math.round(40 + Math.sqrt(t.n) * 0.9)}px ${FONT.title}`; c.fillStyle = '#fff'; c.shadowColor = 'rgba(0,0,0,0.8)'; c.shadowBlur = 18; c.fillText(t.name, x, y); }
  c.shadowBlur = 0;
  const da = clamp01((z - 1.2) / 0.7) * (1 - clamp01((z - 5.5) / 2.5)) * (1 - dim * 0.8) * (o.labelScale ?? 1);
  if (da > 0.01) for (const t of d.districts) { const [x, y] = toScreen(cam, t.x, t.y); if (x < -200 || x > W + 200 || y < -60 || y > H + 60) continue; c.globalAlpha = da * 0.95; c.font = `800 ${Math.round(24 + Math.min(14, z * 2.2))}px ${FONT.title}`; c.fillStyle = '#fff'; c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = 14; c.fillText(t.name.toUpperCase(), x, y - 4); }
  c.shadowBlur = 0; c.globalAlpha = 1;
  // lasso
  if (o.lasso && o.lasso.pts.length > 1) {
    const P = o.lasso.pts.map(([x, y]) => toScreen(cam, x, y));
    c.beginPath(); P.forEach(([x, y], k) => k ? c.lineTo(x, y) : c.moveTo(x, y));
    if (o.lasso.closed > 0) { c.closePath(); c.fillStyle = hexA(C.purple, 0.16 * o.lasso.closed); c.fill(); }
    c.strokeStyle = hexA(C.purple, 0.35); c.lineWidth = 12; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke();
    c.strokeStyle = '#fff'; c.lineWidth = 3; c.setLineDash([10, 8]); c.lineDashOffset = -o.frame * 1.2; c.stroke(); c.setLineDash([]);
  }
  // destination visée (cercle pointillé)
  if (o.target && o.target.a > 0) { const [x, y] = toScreen(cam, o.target.x, o.target.y); const r = o.target.r * z; c.globalAlpha = o.target.a; c.fillStyle = hexA(C.purple, 0.12); c.beginPath(); c.arc(x, y, r, 0, 6.3); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.setLineDash([8, 10]); c.lineDashOffset = o.frame * 0.8; c.stroke(); c.setLineDash([]);
    if (o.target.label) { c.font = `800 30px ${FONT.title}`; c.textAlign = 'center'; c.textBaseline = 'bottom'; c.fillStyle = '#fff'; c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = 12; c.fillText(o.target.label, x, y - r - 10); c.shadowBlur = 0; } c.globalAlpha = 1; }
  if (o.routeGhost && o.routeGhost.pts.length > 1 && o.routeGhost.a > 0) { const P = o.routeGhost.pts.map(([x, y]) => toScreen(cam, x, y)); c.beginPath(); P.forEach(([x, y], k) => k ? c.lineTo(x, y) : c.moveTo(x, y)); c.strokeStyle = `rgba(255,255,255,${0.55 * o.routeGhost.a})`; c.lineWidth = 2.5; c.setLineDash([4, 10]); c.lineCap = 'round'; c.stroke(); c.setLineDash([]); }
  // route
  if (o.route && o.route.pts.length > 1) {
    const P = o.route.pts.map(([x, y]) => toScreen(cam, x, y));
    c.beginPath(); P.forEach(([x, y], k) => k ? c.lineTo(x, y) : c.moveTo(x, y)); c.lineJoin = 'round'; c.lineCap = 'round';
    c.strokeStyle = hexA(C.purple, 0.35); c.lineWidth = 18; c.stroke(); c.strokeStyle = C.purple; c.lineWidth = 6; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2; c.setLineDash([3, 14]); c.lineDashOffset = -o.frame * 1.5; c.stroke(); c.setLineDash([]);
    const [x0, y0] = P[0]; c.fillStyle = '#fff'; c.beginPath(); c.arc(x0, y0, 9, 0, 6.3); c.fill(); c.fillStyle = C.purple; c.beginPath(); c.arc(x0, y0, 5, 0, 6.3); c.fill();
  }
  if (o.routeStops) for (const s of o.routeStops) { const x = S[s.idx * 2], y = S[s.idx * 2 + 1]; c.globalAlpha = s.a; c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, 7, 0, 6.3); c.fill(); c.fillStyle = C.purple; c.beginPath(); c.arc(x, y, 4, 0, 6.3); c.fill(); c.globalAlpha = 1; }
  if (o.marker && o.marker.a > 0) { const [x, y] = toScreen(cam, o.marker.x, o.marker.y); const pr = (o.frame % 30) / 30; c.globalAlpha = o.marker.a * (1 - pr); c.strokeStyle = C.purple; c.lineWidth = 3; c.beginPath(); c.arc(x, y, 14 + pr * 36, 0, 6.3); c.stroke(); c.globalAlpha = o.marker.a; c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, 13, 0, 6.3); c.fill(); c.fillStyle = C.purple; c.beginPath(); c.arc(x, y, 8, 0, 6.3); c.fill(); c.globalAlpha = 1; }
  // titre en lecture : anneau qui pulse + barres « beat »
  if (o.playing) {
    const i = o.playing.idx; const x = S[i * 2], y = S[i * 2 + 1];
    const p = placed.find(q => q.idx === i); let half = p ? p.size / 2 : 6; if (p && o.hover?.idx === i) half *= 1 + 0.55 * o.hover.k;
    const amp = o.playing.amp;
    if (x > -half && x < W + half && y > -half && y < H + half) {
      c.strokeStyle = hexA(C.purple, 0.85); c.lineWidth = 3 + amp * 4; roundRect(c, x - half - 6 - amp * 10, y - half - 6 - amp * 10, 2 * (half + 6 + amp * 10), 2 * (half + 6 + amp * 10), half * 0.24 + 8); c.stroke();
      // beat : ovales verticaux façon égaliseur, à gauche de la pochette
      const bins = o.playing.bins; const bw = Math.max(5, half * 0.1);
      for (let k = 0; k < bins.length; k++) { const hh = Math.max(bw, (half * 0.9) * (0.25 + bins[k] * 1.6)); const bx = x - half - 24 - k * (bw + 4) - bw / 2; c.fillStyle = k % 2 ? C.purple300 : C.purple; c.beginPath(); c.ellipse(bx, y, bw / 2, hh / 2, 0, 0, 6.3); c.fill(); }
    } else if (o.pinLabel) {
      // étiquette épinglée au bord de l'écran, flèche vers l'artiste
      const m = 70; const dx = x - W / 2, dy = y - H / 2; const k = Math.min((W / 2 - m - 160) / Math.abs(dx || 1), (H / 2 - m) / Math.abs(dy || 1));
      const px = W / 2 + dx * k, py = H / 2 + dy * k; const ang = Math.atan2(dy, dx);
      c.save(); c.translate(px, py); c.font = `700 20px ${FONT.ui}`; const tw = Math.max(c.measureText(o.pinLabel.title).width, (c.font = `500 17px ${FONT.ui}`, c.measureText(o.pinLabel.artist).width)); const bwid = tw + 96;
      c.fillStyle = 'rgba(0,0,0,0.92)'; roundRect(c, -bwid / 2, -34, bwid, 68, 34); c.fill(); c.strokeStyle = hexA(C.purple, 0.9); c.lineWidth = 2; c.stroke();
      c.fillStyle = C.purple; c.beginPath(); c.arc(-bwid / 2 + 34, 0, 20 + amp * 4, 0, 6.3); c.fill();
      for (let b = 0; b < 3; b++) { const hh = 8 + (o.playing.bins[b] || 0) * 30; c.fillStyle = '#fff'; c.beginPath(); c.ellipse(-bwid / 2 + 26 + b * 8, 0, 2.6, hh / 2, 0, 0, 6.3); c.fill(); }
      c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = '#fff'; c.font = `700 20px ${FONT.ui}`; c.fillText(o.pinLabel.title, -bwid / 2 + 66, -4); c.fillStyle = C.mute; c.font = `500 17px ${FONT.ui}`; c.fillText(o.pinLabel.artist, -bwid / 2 + 66, 19);
      c.rotate(ang); c.fillStyle = C.purple; c.beginPath(); const ex = Math.abs(Math.cos(ang)) * (bwid / 2) + Math.abs(Math.sin(ang)) * 34 + 8; c.moveTo(ex + 14, 0); c.lineTo(ex, -9); c.lineTo(ex, 9); c.closePath(); c.fill();
      c.restore();
    }
  }
  c.restore();
  return placed;
}
function fit(c: CanvasRenderingContext2D, s: string, w: number) { if (c.measureText(s).width <= w) return s; let t = s; while (t.length > 2 && c.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; }
// Mini-carte en bas à gauche : terrain réduit + rectangle de vue.
export function drawMinimap(c: CanvasRenderingContext2D, d: MapData, cam: Cam, a: number, x0 = 36, y0 = H - 36 - 168, w = 290, h = 168) {
  if (a <= 0 || !terrain) return; const T = terrain;
  c.save(); c.globalAlpha = a; c.fillStyle = 'rgb(10,9,14)'; c.beginPath(); c.roundRect(x0, y0, w, h, 18); c.fill(); c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 1; c.stroke();
  c.beginPath(); c.roundRect(x0, y0, w, h, 18); c.clip();
  const ww = T.cv.width / T.s, wh = T.cv.height / T.s; const k = Math.min(w / ww, h / wh) * 1.05; const ox = x0 + w / 2 - (T.x0 + ww / 2) * k, oy = y0 + h / 2 - (T.y0 + wh / 2) * k;
  c.globalAlpha = a * 1; c.drawImage(T.cv, ox + T.x0 * k, oy + T.y0 * k, ww * k, wh * k);
  c.fillStyle = 'rgba(255,255,255,0.5)'; for (let i = 0; i < d.nodes.length; i += 3) { const n = d.nodes[i]; c.fillRect(ox + n.x * k, oy + n.y * k, 1, 1); }
  const vw = W / cam.z * k, vh = H / cam.z * k; const vx = ox + cam.x * k - vw / 2, vy = oy + cam.y * k - vh / 2;
  c.strokeStyle = '#fff'; c.lineWidth = 2; c.strokeRect(Math.max(x0 + 2, vx), Math.max(y0 + 2, vy), Math.min(vw, w - 4), Math.min(vh, h - 4));
  c.restore();
}

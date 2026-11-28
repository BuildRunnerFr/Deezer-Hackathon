import { interpolate, Easing } from 'remotion';
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const ease = Easing.bezier(0.45, 0, 0.2, 1);
export const easeOut = Easing.bezier(0.16, 1, 0.3, 1);
export function ramp(f: number, a: number, b: number, e = ease) { return interpolate(f, [a, b], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: e }); }
export function fadeInOut(f: number, a: number, b: number, c: number, d: number) { return Math.min(ramp(f, a, b), 1 - ramp(f, c, d)); }
export function fmtDur(s: number) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
// point le long d'une polyligne, p ∈ [0,1] en longueur d'arc
export function along(pts: [number, number][], p: number): { x: number; y: number; i: number } {
  const seg: number[] = []; let tot = 0;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); tot += d; }
  let t = clamp01(p) * tot;
  for (let i = 0; i < seg.length; i++) { if (t <= seg[i] || i === seg.length - 1) { const k = seg[i] ? t / seg[i] : 0; return { x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, y: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k, i }; } t -= seg[i]; }
  return { x: pts[0][0], y: pts[0][1], i: 0 };
}
export function partial(pts: [number, number][], p: number): [number, number][] {
  if (p <= 0) return [pts[0]]; const a = along(pts, p); return [...pts.slice(0, a.i + 1), [a.x, a.y]];
}
export function pointInPoly(x: number, y: number, poly: [number, number][]) {
  let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins; } return ins;
}
export function distToPolyline(x: number, y: number, pts: [number, number][]) {
  let best = Infinity, bt = 0, acc = 0, tot = 0;
  for (let i = 1; i < pts.length; i++) tot += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; const dx = bx - ax, dy = by - ay; const L2 = dx * dx + dy * dy; const L = Math.sqrt(L2);
    const k = L2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
    const d = Math.hypot(x - (ax + dx * k), y - (ay + dy * k)); if (d < best) { best = d; bt = (acc + k * L) / (tot || 1); } acc += L;
  }
  return { d: best, t: bt };
}
// lissage Catmull-Rom d'une suite de points de contrôle
export function smoothPath(ctrl: [number, number][], closed = false, steps = 12): [number, number][] {
  const P = closed ? [ctrl[ctrl.length - 1], ...ctrl, ctrl[0], ctrl[1]] : [ctrl[0], ...ctrl, ctrl[ctrl.length - 1]];
  const out: [number, number][] = [];
  for (let i = 1; i < P.length - 2; i++) for (let s = 0; s < steps; s++) {
    const t = s / steps, t2 = t * t, t3 = t2 * t; const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    out.push([0, 1].map(k => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)) as [number, number]);
  }
  out.push(closed ? out[0] : ctrl[ctrl.length - 1]); return out;
}

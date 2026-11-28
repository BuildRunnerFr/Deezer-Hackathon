import { interpolateZoom } from 'd3-interpolate';
import { ease } from '../lib/anim';
// Image clé de caméra : centre (x,y) en unités monde, z = pixels par unité.
export type Cam = { x: number; y: number; z: number };
export type CamKey = { f: number; x: number; y: number; z: number; e?: (t: number) => number; arc?: boolean };
export const W = 1920, H = 1080;
export function cameraAt(keys: CamKey[], f: number): Cam {
  if (f <= keys[0].f) return { x: keys[0].x, y: keys[0].y, z: keys[0].z };
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (f <= b.f) {
      const t = (b.e || ease)((f - a.f) / (b.f - a.f));
      if (b.arc) { const [x, y, w] = interpolateZoom([a.x, a.y, W / a.z], [b.x, b.y, W / b.z])(t); return { x, y, z: W / w }; }
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: Math.exp(Math.log(a.z) + (Math.log(b.z) - Math.log(a.z)) * t) };
    }
  }
  const k = keys[keys.length - 1]; return { x: k.x, y: k.y, z: k.z };
}
export const toScreen = (c: Cam, x: number, y: number): [number, number] => [W / 2 + (x - c.x) * c.z, H / 2 + (y - c.y) * c.z];
export const toWorld = (c: Cam, sx: number, sy: number): [number, number] => [c.x + (sx - W / 2) / c.z, c.y + (sy - H / 2) / c.z];
// zoom vers le curseur : caméra telle que le point monde (wx,wy) reste à l'écran en (sx,sy)
export function camKeepingPoint(wx: number, wy: number, sx: number, sy: number, z: number): { x: number; y: number; z: number } {
  return { x: wx - (sx - W / 2) / z, y: wy - (sy - H / 2) / z, z };
}

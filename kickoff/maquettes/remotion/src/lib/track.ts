import { ease } from './anim';
export type PKey = { f: number; x: number; y: number; e?: (t: number) => number };
// Position interpolée entre images clés (pour le curseur en coordonnées monde ou écran).
export function keyAt(keys: PKey[], f: number): [number, number] {
  if (f <= keys[0].f) return [keys[0].x, keys[0].y];
  for (let i = 1; i < keys.length; i++) { const a = keys[i - 1], b = keys[i]; if (f <= b.f) { const t = (b.e || ease)((f - a.f) / (b.f - a.f || 1)); return [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t]; } }
  const k = keys[keys.length - 1]; return [k.x, k.y];
}

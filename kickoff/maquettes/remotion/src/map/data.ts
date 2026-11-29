import { useEffect, useState } from 'react';
import { staticFile, delayRender, continueRender } from 'remotion';
export type MNode = { id: number; n: string; x: number; y: number; g: number; s: string; f: number; seed: number; c: number; t: string; tid: number; rk: number; pop: number; col: string };
export type MapData = { genres: string[]; continents: { name: string; x: number; y: number; n: number }[]; districts: { name: string; x: number; y: number; n: number; genre: string }[]; nodes: MNode[]; links: [number, number][]; byId: Map<number, number> };
import { GENRE_COLORS } from '../lib/brand';
let P: Promise<MapData> | null = null;
export function loadMap(): Promise<MapData> {
  if (!P) P = fetch(staticFile('data/map.json')).then(r => r.json()).then((d: MapData) => {
    for (const n of d.nodes) { n.pop = Math.max(0, Math.min(1, (Math.log10(n.f + 1) - 3.3) / 3.6)); n.col = GENRE_COLORS[d.genres[n.g]] || '#ffffff'; }
    d.byId = new Map(d.nodes.map((n, i) => [n.id, i]));
    // écarte les étiquettes de continents qui se chevauchent (boîtes estimées)
    const box = (t: { name: string; n: number }) => { const fs = 40 + Math.sqrt(t.n) * 0.9; return [t.name.length * fs * 0.42, fs * 0.9]; };
    for (let it = 0; it < 60; it++) for (const a of d.continents) for (const b of d.continents) { if (a === b) continue; const [wa, ha] = box(a), [wb, hb] = box(b); const ox = (wa + wb) / 2 / 0.9 - Math.abs(a.x - b.x), oy = (ha + hb) / 2 / 0.9 - Math.abs(a.y - b.y); if (ox > 0 && oy > 0) { const s = a.y < b.y ? -1 : 1; a.y += s * Math.min(oy, 6) * 0.5; } }
    return d;
  });
  return P;
}
const imgCache = new Map<string, Promise<HTMLImageElement>>();
export function loadImg(src: string): Promise<HTMLImageElement> {
  if (!imgCache.has(src)) imgCache.set(src, new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(i); i.src = src; }));
  return imgCache.get(src)!;
}
export const coverSrc = (albumId: number) => staticFile(`covers/${albumId}.jpg`);
// Charge la carte puis, via `pick`, la liste de pochettes nécessaires ; retient le rendu jusque-là.
export function useMapAssets(pick: (d: MapData) => number[]) {
  const [h] = useState(() => delayRender('carte', { timeoutInMilliseconds: 120000 }));
  const [st, setSt] = useState<{ d: MapData; imgs: Map<number, HTMLImageElement> } | null>(null);
  useEffect(() => {
    loadMap().then(async d => {
      const ids = [...new Set(pick(d))].filter(Boolean);
      const imgs = new Map<number, HTMLImageElement>();
      await Promise.all(ids.map(async id => { imgs.set(id, await loadImg(coverSrc(id))); }));
      setSt({ d, imgs }); continueRender(h);
    });
  }, []); // eslint-disable-line
  return st;
}

// Pochettes qui deviendront visibles le long d'un trajet de caméra (pour ne précharger que celles-là).
import type { Cam } from './camera';
export function coversAlong(d: MapData, camAt: (f: number) => Cam, frames: number, extra: number[] = [], boost = 1): number[] {
  const need = new Set<number>(extra.map(i => d.nodes[i]?.c).filter(Boolean));
  for (let f = 0; f < frames; f += 2) { const c = camAt(f); for (const n of d.nodes) { if (!n.c || need.has(n.c)) continue; const sx = 960 + (n.x - c.x) * c.z, sy = 540 + (n.y - c.y) * c.z; if (sx < -80 || sx > 2000 || sy < -80 || sy > 1160) continue; if (c.z * (5 + 9 * n.pop) * boost >= 13) need.add(n.c); } }
  return [...need];
}

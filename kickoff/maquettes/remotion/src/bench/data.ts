import { staticFile, delayRender, continueRender } from 'remotion';
export type LNode = { id: number; name: string; x: number; y: number; g: number; sub: string; fans: number; seed: boolean };
export type Layout = { nodes: LNode[]; links: [number, number][]; continents: { name: string; x: number; y: number }[] };
let cache: Layout | null = null;
export function useLayoutData(): Layout | null { return cache; }
export async function loadLayout(): Promise<Layout> { if (cache) return cache; const r = await fetch(staticFile('data/layout.json')); cache = await r.json(); return cache!; }
export function loadImages(urls: string[]): Promise<HTMLImageElement[]> { return Promise.all(urls.map(u => new Promise<HTMLImageElement>((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(i); i.src = u; }))); }
export { delayRender, continueRender };

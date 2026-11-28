import React, { useEffect, useRef, useState } from 'react';
import { AbsoluteFill, useCurrentFrame, staticFile, delayRender, continueRender } from 'remotion';
import { loadLayout, loadImages, Layout } from './data';
const LOGOS = ['logo-coeur-violet', 'logo-coeur-blanc', 'logo-horizontal-blanc', 'logo-vertical-violet-blanc'].map(n => staticFile(`brand/${n}.png`));
export const BenchCanvas: React.FC = () => {
  const frame = useCurrentFrame();
  const ref = useRef<HTMLCanvasElement>(null);
  const [h] = useState(() => delayRender('data'));
  const [d, setD] = useState<{ L: Layout; imgs: HTMLImageElement[] } | null>(null);
  useEffect(() => { Promise.all([loadLayout(), loadImages(LOGOS)]).then(([L, imgs]) => { setD({ L, imgs }); continueRender(h); }); }, [h]);
  useEffect(() => {
    if (!d || !ref.current) return;
    const c = ref.current.getContext('2d')!;
    const z = 1 + frame / 30; const cx = frame * 3, cy = frame * 2;
    c.fillStyle = '#0b0b0f'; c.fillRect(0, 0, 1920, 1080);
    const X = (x: number) => 960 + (x - cx) * z * 1.2, Y = (y: number) => 540 + (y - cy) * z * 1.2;
    c.strokeStyle = 'rgba(255,255,255,0.07)'; c.beginPath();
    for (const [a, b] of d.L.links) { const A = d.L.nodes[a], B = d.L.nodes[b]; c.moveTo(X(A.x), Y(A.y)); c.lineTo(X(B.x), Y(B.y)); } c.stroke();
    // halo flou des continents
    c.save(); c.filter = 'blur(40px)'; for (const t of d.L.continents) { c.fillStyle = 'rgba(162,56,255,0.25)'; c.beginPath(); c.arc(X(t.x), Y(t.y), 120 * z, 0, 7); c.fill(); } c.restore();
    for (const n of d.L.nodes) { c.fillStyle = '#A238FF'; c.beginPath(); c.arc(X(n.x), Y(n.y), 2.5, 0, 7); c.fill(); }
    let k = 0; for (const n of d.L.nodes) { const x = X(n.x), y = Y(n.y); if (x < -50 || y < -50 || x > 1970 || y > 1130) continue; if (k++ > 180) break; c.drawImage(d.imgs[k % 4], x - 22, y - 22, 44, 44); }
    c.fillStyle = '#fff'; c.font = '800 40px "Deezer Condensed"'; for (const t of d.L.continents) c.fillText(t.name, X(t.x), Y(t.y));
  }, [d, frame]);
  return <AbsoluteFill><canvas ref={ref} width={1920} height={1080} /></AbsoluteFill>;
};

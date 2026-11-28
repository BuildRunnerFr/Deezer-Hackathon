import React, { useEffect, useState } from 'react';
import { AbsoluteFill, useCurrentFrame, staticFile, delayRender, continueRender, Img } from 'remotion';
import { loadLayout, Layout } from './data';
const LOGOS = ['logo-coeur-violet', 'logo-coeur-blanc', 'logo-horizontal-blanc', 'logo-vertical-violet-blanc'].map(n => staticFile(`brand/${n}.png`));
export const BenchSvg: React.FC = () => {
  const frame = useCurrentFrame();
  const [h] = useState(() => delayRender('data'));
  const [L, setL] = useState<Layout | null>(null);
  useEffect(() => { loadLayout().then(l => { setL(l); continueRender(h); }); }, [h]);
  if (!L) return null;
  const z = 1 + frame / 30; const cx = frame * 3, cy = frame * 2;
  const X = (x: number) => 960 + (x - cx) * z * 1.2, Y = (y: number) => 540 + (y - cy) * z * 1.2;
  let k = 0;
  return <AbsoluteFill style={{ background: '#0b0b0f' }}>
    <svg width={1920} height={1080}>
      <defs><filter id="b"><feGaussianBlur stdDeviation="40" /></filter></defs>
      <g filter="url(#b)">{L.continents.map(t => <circle key={t.name} cx={X(t.x)} cy={Y(t.y)} r={120 * z} fill="rgba(162,56,255,0.25)" />)}</g>
      <path d={L.links.map(([a, b]) => `M${X(L.nodes[a].x)} ${Y(L.nodes[a].y)}L${X(L.nodes[b].x)} ${Y(L.nodes[b].y)}`).join('')} stroke="rgba(255,255,255,0.07)" />
      {L.nodes.map(n => <circle key={n.id} cx={X(n.x)} cy={Y(n.y)} r={2.5} fill="#A238FF" />)}
      {L.nodes.map(n => { const x = X(n.x), y = Y(n.y); if (x < -50 || y < -50 || x > 1970 || y > 1130 || k++ > 180) return null; return <image key={'i' + n.id} href={LOGOS[k % 4]} x={x - 22} y={y - 22} width={44} height={44} />; })}
      {L.continents.map(t => <text key={'t' + t.name} x={X(t.x)} y={Y(t.y)} fill="#fff" style={{ font: '800 40px "Deezer Condensed"' }}>{t.name}</text>)}
    </svg>
  </AbsoluteFill>;
};

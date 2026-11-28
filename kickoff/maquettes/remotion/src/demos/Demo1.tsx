// Démo 1 : la carte navigable. Constellation → vol → son à l'approche → survol → lasso → route.
import React, { useMemo } from 'react';
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame, interpolate } from 'remotion';
import { useMapAssets, coverSrc, coversAlong } from '../map/data';
import { MapCanvas } from '../map/MapCanvas';
import { cameraAt, CamKey, toScreen } from '../map/camera';
import { ramp, fadeInOut, smoothPath, along, partial, easeOut, clamp01 } from '../lib/anim';
import { keyAt } from '../lib/track';
import { Cursor } from '../ui/Cursor';
import { TrackModule } from '../ui/TrackModule';
import { PlaylistPanel, Row } from '../ui/Playlist';
import { TopBar } from '../ui/TopBar';
import { Caption } from '../ui/Caption';
import { useSpectrum, binsAt } from '../lib/audio';
import { FONT, C } from '../lib/brand';
import D1 from '../../public/data/demo1.json';
type T = { idx: number; id: number; title: string; artist: string; album: number; dur: number; t?: number };
const D = D1 as unknown as { mine: number[]; inside: number[]; lassoCtrl: [number, number][]; routeCtrl: [number, number][]; hover: T; near: T; lasso: T[]; route: T[] };
const LASSO = smoothPath(D.lassoCtrl, true, 10);
const ROUTE = smoothPath(D.routeCtrl, false, 10);
// calendrier (images)
const F = { zoomA: 60, zoomB: 200, hover: 232, lassoA: 352, lassoB: 432, panel: 425, routeA: 528, routeB: 640, save: 688 };
const CAM: CamKey[] = [
  { f: 0, x: 30, y: 10, z: 0.8 }, { f: F.zoomA, x: 60, y: 50, z: 0.9 },
  { f: F.zoomB, x: 222, y: 386, z: 5.0, arc: true }, { f: 330, x: 216, y: 386, z: 5.35 },
  { f: 372, x: 317, y: 388, z: 3.9 }, { f: 470, x: 312, y: 390, z: 3.95 },
  { f: F.routeB, x: 192, y: 467, z: 3.3 }, { f: 720, x: 190, y: 468, z: 3.34 },
];
const ang = (x: number, y: number, cx: number, cy: number) => { const a = Math.atan2(y - cy, x - cx); return a < 0 ? a + Math.PI * 2 : a; };
export const Demo1: React.FC = () => {
  const f = useCurrentFrame();
  const assets = useMapAssets(d => coversAlong(d, fr => cameraAt(CAM, fr), 720, [...D.lasso.map(r => r.idx), ...D.route.map(r => r.idx)]));
  const sHover = useSpectrum(`previews/${D.hover.id}.mp3`);
  const sNear = useSpectrum(`previews/${D.near.id}.mp3`);
  const nina = D.route.find(r => r.artist === 'Nina Simone') || D.route[2];
  const sNina = useSpectrum(`previews/${nina.id}.mp3`);
  const NINA_F = F.routeA + Math.round((nina.t || 0.33) * (F.routeB - F.routeA)) - 6;
  const cam = cameraAt(CAM, f);
  const d = assets?.d;
  // centre et angle de départ du lasso pour l'allumage progressif
  const lc = useMemo(() => { const cx = LASSO.reduce((s, p) => s + p[0], 0) / LASSO.length, cy = LASSO.reduce((s, p) => s + p[1], 0) / LASSO.length; return { cx, cy, a0: ang(LASSO[0][0], LASSO[0][1], cx, cy) }; }, []);
  if (!assets || !d) return <AbsoluteFill style={{ background: C.bg }} />;
  // curseur (monde)
  const lassoP = ramp(f, F.lassoA, F.lassoB, t => t);
  const routeP = ramp(f, F.routeA, F.routeB, t => t);
  const hv = d.nodes[D.hover.idx];
  let cw: [number, number];
  if (f >= F.lassoA && f <= F.lassoB) { const p = along(LASSO, lassoP); cw = [p.x, p.y]; }
  else if (f >= F.routeA && f <= F.routeB) { const p = along(ROUTE, routeP); cw = [p.x, p.y]; }
  else cw = keyAt([
    { f: 0, x: -160, y: 150 }, { f: 52, x: 222, y: 386 }, { f: F.zoomB, x: 222, y: 386 }, { f: F.hover - 4, x: hv.x + 1, y: hv.y + 1 }, { f: 335, x: hv.x + 1, y: hv.y + 1 },
    { f: F.lassoA, x: LASSO[0][0], y: LASSO[0][1] }, { f: F.lassoB, x: LASSO[0][0], y: LASSO[0][1] }, { f: F.routeA, x: ROUTE[0][0], y: ROUTE[0][1] },
    { f: F.routeB, x: ROUTE[ROUTE.length - 1][0], y: ROUTE[ROUTE.length - 1][1] }, { f: F.routeB + 1, x: ROUTE[ROUTE.length - 1][0], y: ROUTE[ROUTE.length - 1][1] },
  ], f);
  let [cx, cy] = toScreen(cam, cw[0], cw[1]);
  // fin : le curseur va au bouton Enregistrer (coordonnées écran)
  const toSave = ramp(f, F.routeB + 10, F.save - 6);
  if (toSave > 0) { cx = cx + (1920 - 28 - 30 - 120 - cx) * toSave; cy = cy + (1080 - 28 - 22 - 30 - cy) * toSave; }
  const press = Math.max(fadeInOut(f, F.lassoA - 4, F.lassoA, F.lassoB, F.lassoB + 4), fadeInOut(f, F.routeA - 4, F.routeA, F.routeB, F.routeB + 4), fadeInOut(f, F.save - 3, F.save, F.save + 4, F.save + 9) );
  // surlignages
  const hl = new Map<number, number>();
  const sweep = lassoP * Math.PI * 2;
  const closed = ramp(f, F.lassoB - 2, F.lassoB + 10);
  for (const i of D.inside) { const n = d.nodes[i]; let a = ang(n.x, n.y, lc.cx, lc.cy) - lc.a0; if (a < 0) a += Math.PI * 2; const on = closed > 0 ? 1 : clamp01((sweep - a) / 0.5); if (on > 0) hl.set(i, on * (D.lasso.some(r => r.idx === i) ? 1 : 0.55)); }
  for (const r of D.route) { const k = ramp(f, F.routeA + (r.t || 0) * (F.routeB - F.routeA) - 4, F.routeA + (r.t || 0) * (F.routeB - F.routeA) + 6); if (k > 0) hl.set(r.idx, k); }
  const dim = Math.max(0.6 * ramp(f, F.lassoB, F.lassoB + 20), 0.55 * ramp(f, 6, 36) * (1 - ramp(f, 100, 150)));
  // audio
  const bH = binsAt(sHover, f - F.hover); const bN = binsAt(sNear, f - 140); const bNi = binsAt(sNina, f - NINA_F);
  const ninaOn = f >= NINA_F + 15;
  const playing = f >= F.hover && !ninaOn ? { idx: D.hover.idx, ...bH } : ninaOn ? { idx: nina.idx, ...bNi } : f > 150 ? { idx: D.near.idx, ...bN, amp: bN.amp * ramp(f, 150, 200) } : null;
  const hoverK = ramp(f, F.hover, F.hover + 12, easeOut) * (1 - ramp(f, 336, 350));
  const extra = new Set<number>([...D.lasso.map(r => r.idx), ...D.route.map(r => r.idx)]);
  // panneau playlist
  const panelX = interpolate(ramp(f, F.panel, F.panel + 22, easeOut), [0, 1], [640, 0]);
  const rows: Row[] = [
    ...D.lasso.map((r, k) => ({ title: r.title, artist: r.artist, cover: coverSrc(r.album), dur: r.dur, a: ramp(f, F.panel + 14 + k * 7, F.panel + 26 + k * 7, easeOut), section: k === 0 ? 'Zone · Motown & Soul' : undefined })),
    ...D.route.map((r, k) => { const at = F.routeA + (r.t || 0) * (F.routeB - F.routeA); return { title: r.title, artist: r.artist, cover: coverSrc(r.album), dur: r.dur, a: ramp(f, at, at + 12, easeOut), section: k === 0 ? 'Route · vers le jazz vocal' : undefined, playing: r.idx === nina.idx && ninaOn, flash: 1 - ramp(f, at + 6, at + 30) }; }),
  ];
  const nL = rows.slice(0, D.lasso.length).reduce((s, r) => s + r.a, 0), nR = rows.slice(D.lasso.length).reduce((s, r) => s + r.a, 0);
  const contentH = 40 + nL * 74 + (nR > 0 ? 44 * Math.min(1, nR) : 0) + nR * 74;
  const avail = 1080 - 118 - 28 - 150 - 96;
  const scroll = Math.max(0, contentH - avail);
  const total = rows.reduce((s, r, i) => s + (r.a > 0.5 ? (i < D.lasso.length ? D.lasso[i].dur : D.route[i - D.lasso.length].dur) : 0), 0);
  const count = rows.filter(r => r.a > 0.5).length;
  const saved = f >= F.save + 2;
  // module de survol (DOM) à droite de la pochette
  const [hx, hy] = toScreen(cam, hv.x, hv.y); const hsize = cam.z * (5 + 9 * hv.pop) * (1 + 0.55 * hoverK);
  const caption = f >= F.lassoA - 20 && f < F.lassoB + 30 ? { t: 'Entourer une zone', a: fadeInOut(f, F.lassoA - 20, F.lassoA - 5, F.lassoB + 15, F.lassoB + 30) } : f >= F.routeA - 20 && f < F.routeB + 25 ? { t: 'Tracer une route', a: fadeInOut(f, F.routeA - 20, F.routeA - 5, F.routeB + 10, F.routeB + 25) } : f < 200 ? { t: 'Molette : zoomer vers le curseur', a: fadeInOut(f, 58, 72, 170, 190) } : null;
  const mineA = ramp(f, 6, 36) * (1 - ramp(f, 110, 160));
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <MapCanvas d={d} minimap={ramp(f, 10, 30)} o={{ cam, frame: f, imgs: assets.imgs, mine: D.mine, mineAlpha: mineA, highlight: hl, dim, extraCovers: f > F.lassoA ? extra : undefined,
        lasso: f >= F.lassoA ? { pts: partial(LASSO, lassoP), closed } : null,
        route: f >= F.routeA ? { pts: partial(ROUTE, routeP) } : null,
        playing, hover: hoverK > 0 ? { idx: D.hover.idx, k: hoverK } : null }} />
      {mineA > 0.02 && <div style={{ position: 'absolute', left: 44, top: 128, opacity: mineA, display: 'flex', alignItems: 'center', gap: 12, fontFamily: FONT.ui, fontWeight: 700, fontSize: 22, color: '#fff', background: 'rgba(0,0,0,0.6)', padding: '10px 20px', borderRadius: 999 }}><div style={{ width: 12, height: 12, borderRadius: 6, background: C.acid, boxShadow: `0 0 12px ${C.acid}` }} />Tes 18 artistes</div>}
      {hoverK > 0.01 && <div style={{ position: 'absolute', left: hx + hsize / 2 + 26, top: hy - 38, opacity: hoverK }}><TrackModule title={D.hover.title} artist={D.hover.artist} playing bins={bH.bins} scale={0.85 + 0.15 * hoverK} /></div>}
      <TopBar />
      {panelX < 639 && <PlaylistPanel x={panelX} title={nR > 0.5 ? 'Soul → Jazz vocal' : 'Motown & Soul'} subtitle="Playlist dessinée sur la carte" rows={rows} bins={bNi.bins} scroll={scroll}
        footer={<>
          <div style={{ fontFamily: FONT.ui, fontSize: 20, color: C.mute, flex: 1, whiteSpace: 'nowrap' }}>{count} titres · {Math.round(total / 60)} min</div>
          <div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 20, color: saved ? '#000' : '#fff', background: saved ? C.purple300 : C.purple, padding: '12px 26px', borderRadius: 999, transform: `scale(${1 - 0.06 * fadeInOut(f, F.save - 3, F.save, F.save + 3, F.save + 8)})` }}>{saved ? '✓ Enregistrée' : 'Enregistrer'}</div>
        </>} />}
      <Cursor x={cx} y={cy} press={press} />
      {caption && <Caption text={caption.t} a={caption.a} />}
      {/* son : grésillement entre deux zones, puis l'extrait le plus proche monte avec le zoom */}
      <Audio src={staticFile('sfx/static.mp3')} volume={v => 0.32 * ramp(v, 0, 15) * (1 - ramp(v, 120, 190))} endAt={200} />
      <Sequence from={140} durationInFrames={115}><Audio src={staticFile(`previews/${D.near.id}.mp3`)} startFrom={30 * 6} volume={v => 0.75 * ramp(v + 140, 140, 205) * (1 - ramp(v + 140, F.hover - 2, F.hover + 14))} /></Sequence>
      <Sequence from={F.hover} durationInFrames={NINA_F + 20 - F.hover}><Audio src={staticFile(`previews/${D.hover.id}.mp3`)} volume={v => { const g = v + F.hover; return 0.9 * ramp(g, F.hover, F.hover + 10) * (1 - 0.35 * ramp(g, F.lassoA, F.lassoA + 20)) * (1 - ramp(g, NINA_F - 4, NINA_F + 18)); }} /></Sequence>
      <Sequence from={NINA_F}><Audio src={staticFile(`previews/${nina.id}.mp3`)} volume={v => 0.9 * ramp(v + NINA_F, NINA_F, NINA_F + 22) * (1 - ramp(v + NINA_F, 705, 720))} /></Sequence>
    </AbsoluteFill>
  );
};

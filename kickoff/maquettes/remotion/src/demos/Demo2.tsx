// Démo 2 : la carte pilotée à la voix. « Emmène-moi vers quelque chose de plus calme, sans quitter le français. »
import React from 'react';
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { useMapAssets, coverSrc, coversAlong } from '../map/data';
import { MapCanvas } from '../map/MapCanvas';
import { Cam } from '../map/camera';
import { ramp, fadeInOut, smoothPath, along, partial, easeOut, ease } from '../lib/anim';
import { PlaylistPanel, Row } from '../ui/Playlist';
import { TopBar } from '../ui/TopBar';
import { VoiceBar, AppReply, Chip, words } from '../ui/Voice';
import { useSpectrum, binsAt } from '../lib/audio';
import { FONT, C } from '../lib/brand';
import D2 from '../../public/data/demo2.json';
type T = { idx: number; id: number; title: string; artist: string; album: number; dur: number };
const D = D2 as unknown as { start: T; old: T[]; next: T; neu: T[]; routeCtrl: [number, number][] };
const ROUTE = smoothPath(D.routeCtrl, false, 12);
const WS = words('Emmène-moi vers quelque chose de plus calme, sans quitter le français.', 56, 4.2);
const F = { mic: 40, heard: WS[WS.length - 1].f + 16, flyA: 205, flyB: 470, swap0: 228, swapGap: 30, next: 330 };
const SHIFT = 295; // le panneau occupe la droite : on décale la caméra
function camAt(f: number): Cam {
  const p = ramp(f, F.flyA, F.flyB, ease); const m = along(ROUTE, p);
  const z = f < F.flyA ? 2.8 + 0.06 * (f / F.flyA) : f < F.flyB ? 2.86 - 0.36 * Math.sin(Math.PI * ramp(f, F.flyA, F.flyB)) + 0.14 * ramp(f, F.flyA, F.flyB) : 3.0 + 0.3 * ramp(f, F.flyB, 600, easeOut);
  const lift = f >= F.flyB ? -14 * ramp(f, F.flyB, 600, easeOut) : 0;
  return { x: m.x + SHIFT / z, y: m.y + 10 + lift, z };
}
export const Demo2: React.FC = () => {
  const f = useCurrentFrame();
  const all = [D.start, ...D.old, D.next, ...D.neu];
  const assets = useMapAssets(d => coversAlong(d, camAt, 600, all.map(t => t.idx), 1.35));
  const sA = useSpectrum(`previews/${D.start.id}.mp3`); const sB = useSpectrum(`previews/${D.next.id}.mp3`);
  if (!assets) return <AbsoluteFill style={{ background: C.bg }} />;
  const d = assets.d; const cam = camAt(f);
  const p = ramp(f, F.flyA, F.flyB, ease); const m = along(ROUTE, p);
  const swapAt = (k: number) => F.swap0 + k * F.swapGap;
  const nextOn = f >= F.next;
  const bA = binsAt(sA, f), bB = binsAt(sB, f - F.next + 8);
  const hl = new Map<number, number>();
  D.neu.forEach((t, k) => { const a = ramp(f, swapAt(k), swapAt(k) + 12); if (a > 0) hl.set(t.idx, a); });
  D.old.forEach((t, k) => { const a = 1 - ramp(f, swapAt(k) - 10, swapAt(k)); if (a > 0 && f < F.flyA + 40) hl.set(t.idx, 0.5 * a); });
  const playing = nextOn ? { idx: D.next.idx, ...bB } : { idx: D.start.idx, ...bA };
  const pin = nextOn ? { title: D.next.title, artist: D.next.artist } : { title: D.start.title, artist: D.start.artist };
  // file d'attente
  const cur = (t: T, a: number, playingRow: boolean): Row => ({ title: t.title, artist: t.artist, cover: coverSrc(t.album), dur: t.dur, a: Math.max(0.001, a), playing: playingRow, section: 'En cours' });
  const nowRow = !nextOn ? cur(D.start, 1 - ramp(f, F.next - 8, F.next), true) : cur(D.next, ramp(f, F.next, F.next + 10), true);
  const rows: Row[] = [nowRow, ...D.old.map((o, k) => {
    const S = swapAt(k);
    if (f < S) return { title: o.title, artist: o.artist, cover: coverSrc(o.album), dur: o.dur, a: Math.max(0.001, 1 - ramp(f, S - 9, S)), tag: 'Rap français', section: k === 0 ? 'À suivre' : undefined };
    const n = D.neu[k]; const sub = d.nodes[n.idx].s;
    return { title: n.title, artist: n.artist, cover: coverSrc(n.album), dur: n.dur, a: Math.max(0.001, ramp(f, S, S + 12, easeOut)), tag: sub, flash: 1 - ramp(f, S + 6, S + 34), section: k === 0 ? 'À suivre' : undefined };
  })];
  const energy = 0.84 - 0.56 * ramp(f, F.flyA, F.flyB + 20);
  const voiceA = ramp(f, F.mic, F.mic + 10, easeOut) * (1 - ramp(f, F.heard + 22, F.heard + 36));
  const chipsA = ramp(f, F.heard + 4, F.heard + 16, easeOut);
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <MapCanvas d={d} o={{ cam, frame: f, imgs: assets.imgs, highlight: hl, dim: 0.55 * voiceA, coverBoost: 1.35, extraCovers: new Set(all.map(t => t.idx)),
        playing, pinLabel: pin,
        target: { x: -58, y: -258, r: 46, a: ramp(f, F.heard + 6, F.heard + 22) * (1 - 0.6 * ramp(f, F.flyB, F.flyB + 30)) },
        routeGhost: { pts: partial(ROUTE, ramp(f, F.heard + 8, F.heard + 34, easeOut)), a: 1 },
        route: f > F.flyA ? { pts: partial(ROUTE, p) } : null,
        marker: { x: m.x, y: m.y, a: 1 } }} />
      <TopBar />
      <PlaylistPanel x={0} title="Flow" subtitle="File d'attente" rows={rows} bins={nextOn ? bB.bins : bA.bins}
        header={<div style={{ position: 'absolute', right: 30, top: 34, width: 220 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: FONT.small, fontSize: 17, color: C.mute, marginBottom: 8 }}><span>Calme</span><span>Énergie</span></div>
          <div style={{ height: 10, borderRadius: 5, background: 'rgba(255,255,255,0.12)' }}><div style={{ width: `${energy * 100}%`, height: 10, borderRadius: 5, background: `linear-gradient(90deg, ${C.purple300}, ${C.purple})` }} /></div>
          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end', opacity: chipsA }}><div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 17, color: '#000', background: C.purple100, padding: '5px 12px', borderRadius: 999 }}>Langue · français</div></div>
        </div>} />
      <div style={{ position: 'absolute', left: 44, top: 140, display: 'flex', gap: 12, zIndex: 45 }}>
        <Chip a={chipsA}>↓ Plus calme</Chip><Chip a={ramp(f, F.heard + 9, F.heard + 21, easeOut)}>Reste en français</Chip>
      </div>
      <AppReply text="Je descends vers la chanson française, sans couper le morceau." a={fadeInOut(f, F.heard + 14, F.heard + 26, F.flyB - 30, F.flyB - 10)} top={206} />
      <VoiceBar f={f} ws={WS} a={voiceA} cx={665} width={900} />
      <Sequence durationInFrames={F.next + 24}><Audio src={staticFile(`previews/${D.start.id}.mp3`)} volume={v => 0.9 * ramp(v, 0, 8) * (1 - 0.72 * fadeInOut(v, F.mic, F.mic + 10, F.heard, F.heard + 14)) * (1 - ramp(v, F.next - 6, F.next + 20))} /></Sequence>
      <Sequence from={F.next - 8}><Audio src={staticFile(`previews/${D.next.id}.mp3`)} volume={v => 0.9 * ramp(v, 0, 26) * (1 - ramp(v + F.next - 8, 585, 600))} /></Sequence>
    </AbsoluteFill>
  );
};

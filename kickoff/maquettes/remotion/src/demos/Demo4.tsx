// Démo 4 : le trajet avec escale. « De Metallica à Fela Kuti », puis une escale glissée sur Herbie Hancock.
import React from 'react';
import { AbsoluteFill, Audio, Img, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { useMapAssets, coverSrc, coversAlong } from '../map/data';
import { MapCanvas } from '../map/MapCanvas';
import { cameraAt, CamKey, toScreen } from '../map/camera';
import { ramp, fadeInOut, smoothPath, partial, easeOut, clamp01 } from '../lib/anim';
import { keyAt } from '../lib/track';
import { Cursor } from '../ui/Cursor';
import { TopBar } from '../ui/TopBar';
import { Caption } from '../ui/Caption';
import { useSpectrum, binsAt } from '../lib/audio';
import { FONT, C } from '../lib/brand';
import D4 from '../../public/data/demo4.json';
type S = { idx: number; x: number; y: number; id: number; title: string; artist: string; album: number; dur: number };
const D = D4 as unknown as { A: number; B: number; S: number; direct: S[]; via: S[] };
const R1 = smoothPath(D.direct.map(s => [s.x, s.y] as [number, number]), false, 8);
const R2 = smoothPath(D.via.map(s => [s.x, s.y] as [number, number]), false, 8);
// fraction de longueur à laquelle la route atteint chaque étape
function stepT(steps: S[]) { const d = [0]; for (let i = 1; i < steps.length; i++) d.push(d[i - 1] + Math.hypot(steps[i].x - steps[i - 1].x, steps[i].y - steps[i - 1].y)); return d.map(v => v / d[d.length - 1]); }
const T1 = stepT(D.direct), T2 = stepT(D.via);
const F = { typeA: 18, pinA: 52, typeB: 66, pinB: 100, draw1A: 120, draw1B: 250, drag: 278, drop: 336, draw2A: 352, draw2B: 470, go: 560 };
const CAM: CamKey[] = [{ f: 0, x: 30, y: -40, z: 3.4 }, { f: F.pinA, x: 21, y: -50, z: 3.5 }, { f: F.pinB + 18, x: 270, y: 160, z: 1.82 }, { f: 600, x: 262, y: 166, z: 1.86 }];
const typed = (s: string, f: number, f0: number) => s.slice(0, Math.max(0, Math.min(s.length, Math.floor((f - f0) / 2.2))));
const Field: React.FC<{ icon: React.ReactNode; label: string; value: string; caret?: boolean; pic?: string; a?: number; hint?: boolean }> = ({ icon, label, value, caret, pic, a = 1, hint }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 16, height: 54, opacity: a }}>
    <div style={{ width: 28, display: 'flex', justifyContent: 'center' }}>{icon}</div>
    <div style={{ flex: 1, height: 48, borderRadius: 14, background: hint ? 'transparent' : 'rgba(255,255,255,0.08)', border: hint ? '2px dashed rgba(255,255,255,0.25)' : 'none', display: 'flex', alignItems: 'center', gap: 12, padding: '0 16px' }}>
      {pic && <Img src={pic} style={{ width: 36, height: 36, borderRadius: 18 }} />}
      <span style={{ fontFamily: FONT.ui, fontWeight: value ? 700 : 500, fontSize: 22, color: value ? '#fff' : 'rgba(255,255,255,0.45)' }}>{value || label}{caret && <span style={{ borderLeft: `2px solid ${C.purple}`, marginLeft: 2 }} />}</span>
    </div>
  </div>
);
export const Demo4: React.FC = () => {
  const f = useCurrentFrame();
  const all = [...D.direct, ...D.via];
  const assets = useMapAssets(d => coversAlong(d, fr => cameraAt(CAM, fr), 600, all.map(s => s.idx), 1.3));
  const findStep = (name: string) => all.find(s => s.artist === name)!;
  const sM = useSpectrum(`previews/${D.direct[0].id}.mp3`); const amy = findStep('Amy Winehouse'); const sAmy = useSpectrum(`previews/${amy.id}.mp3`);
  const herbie = D.via.find(s => s.idx === D.S)!; const sH = useSpectrum(`previews/${herbie.id}.mp3`); const fela = D.via[D.via.length - 1]; const sF = useSpectrum(`previews/${fela.id}.mp3`);
  if (!assets) return <AbsoluteFill style={{ background: C.bg }} />;
  const d = assets.d; const cam = cameraAt(CAM, f);
  const p1 = ramp(f, F.draw1A, F.draw1B, t => t), p2 = ramp(f, F.draw2A, F.draw2B, t => t);
  const second = f >= F.draw2A;
  const AMY_F = F.draw1A + Math.round(T1[D.direct.indexOf(amy)] * (F.draw1B - F.draw1A)) - 8;
  const H_F = F.draw2A + Math.round(T2[D.via.indexOf(herbie)] * (F.draw2B - F.draw2A)) - 30;
  const FELA_F = F.draw2B - 6;
  const hl = new Map<number, number>();
  (second ? D.via : D.direct).forEach((s, i) => { const T = second ? T2 : T1; const pp = second ? p2 : p1; const k = clamp01((pp - T[i]) * 12 + 1); if (k > 0 && (second || f >= F.draw1A)) hl.set(s.idx, k); });
  const audioPick = f >= FELA_F + 10 ? { idx: fela.idx, ...binsAt(sF, f - FELA_F) } : f >= H_F + 10 ? { idx: herbie.idx, ...binsAt(sH, f - H_F) } : f >= AMY_F + 10 && f < F.drag + 20 ? { idx: amy.idx, ...binsAt(sAmy, f - AMY_F) } : f >= 40 && f < AMY_F + 10 ? { idx: D.A, ...binsAt(sM, f - 40) } : null;
  // épingles
  const pin = (i: number) => toScreen(cam, d.nodes[i].x, d.nodes[i].y);
  const [ax, ay] = pin(D.A), [bx, by] = pin(D.B), [hx, hy] = pin(D.S);
  const pinA = ramp(f, F.pinA, F.pinA + 10, easeOut), pinB = ramp(f, F.pinB, F.pinB + 10, easeOut);
  // curseur (écran) : glisser l'escale depuis le panneau jusqu'à Herbie Hancock
  const panelL = 1920 - 28 - 580;
  const cur = keyAt([{ f: 0, x: panelL + 200, y: 330 }, { f: F.typeB - 6, x: panelL + 200, y: 330 }, { f: F.typeB, x: panelL + 200, y: 470 }, { f: F.drag - 22, x: panelL + 200, y: 470 }, { f: F.drag, x: panelL + 160, y: 400 },
    { f: F.drop, x: hx + 4, y: hy - 30 }, { f: F.drop + 40, x: hx + 4, y: hy - 30 }, { f: F.go - 16, x: panelL + 300, y: 1080 - 28 - 52 }, { f: 600, x: panelL + 300, y: 1080 - 28 - 52 }], f);
  const dragging = f >= F.drag && f <= F.drop;
  const press = Math.max(fadeInOut(f, F.drag - 3, F.drag, F.drop, F.drop + 4), fadeInOut(f, F.go - 3, F.go, F.go + 3, F.go + 8));
  const steps = second ? D.via : D.direct; const T = second ? T2 : T1; const pp = second ? p2 : p1;
  const total = Math.round(steps.reduce((s, x) => s + x.dur, 0) / 60);
  const stopA = ramp(f, F.drop - 2, F.drop + 10, easeOut);
  const bins = audioPick?.bins || [0, 0, 0, 0];
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <MapCanvas d={d} o={{ cam, frame: f, imgs: assets.imgs, highlight: hl, dim: 0.45 * ramp(f, F.draw1A, F.draw1A + 30), coverBoost: 1.3, extraCovers: new Set(all.map(s => s.idx)),
        route: f >= F.draw1A ? { pts: second ? partial(R2, p2) : partial(R1, p1) } : null,
        routeGhost: second ? { pts: R1, a: 0.8 } : null,
        playing: audioPick }} />
      {/* épingles départ / arrivée / escale */}
      {pinA > 0 && <div style={{ position: 'absolute', left: ax - 22, top: ay - 60 - (1 - pinA) * 30, opacity: pinA }}><svg width="44" height="58" viewBox="0 0 44 58"><path d="M22 56 C22 56 4 34 4 22 a18 18 0 0 1 36 0 C40 34 22 56 22 56 Z" fill="#fff" /><circle cx="22" cy="22" r="9" fill={C.purple} /></svg></div>}
      {pinB > 0 && <div style={{ position: 'absolute', left: bx - 22, top: by - 60 - (1 - pinB) * 30, opacity: pinB }}><svg width="44" height="58" viewBox="0 0 44 58"><path d="M22 56 C22 56 4 34 4 22 a18 18 0 0 1 36 0 C40 34 22 56 22 56 Z" fill={C.acid} /><path d="M15 13 v18 M15 13 h14 l-3 4 l3 4 h-14" stroke="#000" strokeWidth="3" fill="none" strokeLinejoin="round" /></svg></div>}
      {(dragging || stopA > 0) && (() => { const px = dragging ? cur[0] - 22 : hx - 22, py = dragging ? cur[1] - 66 : hy - 60; return <div style={{ position: 'absolute', left: px, top: py, transform: `scale(${dragging ? 1.15 : 1})` }}><svg width="44" height="58" viewBox="0 0 44 58"><path d="M22 56 C22 56 4 34 4 22 a18 18 0 0 1 36 0 C40 34 22 56 22 56 Z" fill={C.purple} stroke="#fff" strokeWidth="3" /><circle cx="22" cy="22" r="7" fill="#fff" /></svg></div>; })()}
      <TopBar />
      {/* panneau itinéraire */}
      <div style={{ position: 'absolute', top: 118, right: 28, width: 580, bottom: 28, background: 'rgba(14,12,18,0.95)', borderRadius: 28, border: '1px solid rgba(255,255,255,0.08)', padding: '28px 28px 20px', zIndex: 30 }}>
        <div style={{ fontFamily: FONT.small, fontSize: 19, color: C.purple300, letterSpacing: 1.5, textTransform: 'uppercase' }}>Trajet musical</div>
        <div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 42, color: '#fff', lineHeight: 1, margin: '6px 0 14px' }}>{f < F.pinB ? 'Nouveau trajet' : `${D.direct[0].artist} → ${fela.artist}`}</div>
        <Field icon={<div style={{ width: 16, height: 16, borderRadius: 8, border: `4px solid ${C.purple}`, background: '#fff' }} />} label="Départ" value={typed(D.direct[0].artist, f, F.typeA)} caret={f > F.typeA && f < F.pinA} pic={f >= F.pinA ? coverSrc(D.direct[0].album) : undefined} />
        <Field icon={<div style={{ width: 14, height: 14, borderRadius: 7, background: C.purple }} />} label={stopA > 0 ? '' : '+ Ajouter une escale'} value={stopA > 0 ? herbie.artist : ''} hint={stopA <= 0} pic={stopA > 0 ? coverSrc(herbie.album) : undefined} a={dragging ? 0.4 : 1} />
        <Field icon={<svg width="20" height="24" viewBox="0 0 20 24"><path d="M4 2 v20 M4 2 h13 l-3 4 l3 4 h-13" stroke={C.acid} strokeWidth="3" fill="none" strokeLinejoin="round" /></svg>} label="Arrivée" value={typed(fela.artist, f, F.typeB)} caret={f > F.typeB && f < F.pinB} pic={f >= F.pinB ? coverSrc(fela.album) : undefined} />
        <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '12px 0 10px' }} />
        {f >= F.draw1A && <div style={{ fontFamily: FONT.ui, fontSize: 21, color: C.mute, marginBottom: 8 }}><b style={{ color: '#fff' }}>{steps.length} titres · {total} min</b>{'  ·  '}{second ? 'via le jazz' : 'via la soul'}</div>}
        {f >= F.draw1A && steps.map((s, i) => { const a = clamp01((pp - T[i]) * 14 + 1) * (second ? ramp(f, F.draw2A + i * 3, F.draw2A + 10 + i * 3) : 1); if (a <= 0) return null; const isPlaying = audioPick?.idx === s.idx;
          return <div key={(second ? 'b' : 'a') + i} style={{ display: 'flex', alignItems: 'center', gap: 12, height: 37, opacity: a, transform: `translateX(${(1 - a) * 30}px)`, borderRadius: 10, background: isPlaying ? 'rgba(162,56,255,0.22)' : s.idx === D.S ? 'rgba(162,56,255,0.10)' : 'transparent', padding: '0 8px' }}>
            <div style={{ width: 22, fontFamily: FONT.ui, fontSize: 17, color: C.mute, textAlign: 'right' }}>{i + 1}</div>
            <Img src={coverSrc(s.album)} style={{ width: 30, height: 30, borderRadius: 5 }} />
            <div style={{ flex: 1, minWidth: 0, fontFamily: FONT.ui, fontSize: 18, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><b style={{ color: isPlaying ? C.purple300 : '#fff' }}>{s.title}</b><span style={{ color: C.mute }}>{'  ·  ' + s.artist}</span></div>
            {s.idx === D.S && <div style={{ fontFamily: FONT.small, fontSize: 15, color: '#000', background: C.purple300, borderRadius: 999, padding: '3px 10px' }}>escale</div>}
          </div>; })}
        <div style={{ position: 'absolute', left: 28, right: 28, bottom: 22, height: 56, borderRadius: 999, background: f > F.go ? C.purple300 : C.purple, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, fontFamily: FONT.ui, fontWeight: 700, fontSize: 22, color: f > F.go ? '#000' : '#fff', opacity: ramp(f, F.draw1B - 20, F.draw1B), transform: `scale(${1 - 0.05 * fadeInOut(f, F.go - 3, F.go, F.go + 3, F.go + 8)})` }}>{f > F.go ? '▶ Trajet lancé' : 'Lancer le trajet'}</div>
      </div>
      <Cursor x={cur[0]} y={cur[1]} press={press} />
      <Caption text="Glisser une escale sur la carte" a={fadeInOut(f, F.drag - 14, F.drag, F.drop + 6, F.drop + 22)} />
      <Sequence from={40} durationInFrames={AMY_F + 20 - 40}><Audio src={staticFile(`previews/${D.direct[0].id}.mp3`)} startFrom={30 * 8} volume={v => 0.85 * ramp(v, 0, 12) * (1 - ramp(v + 40, AMY_F - 4, AMY_F + 18))} /></Sequence>
      <Sequence from={AMY_F} durationInFrames={F.drag + 40 - AMY_F}><Audio src={staticFile(`previews/${amy.id}.mp3`)} volume={v => 0.85 * ramp(v, 0, 18) * (1 - 0.5 * ramp(v + AMY_F, F.drag, F.drag + 10)) * (1 - ramp(v + AMY_F, F.drop - 6, F.drop + 20))} /></Sequence>
      <Sequence from={H_F} durationInFrames={FELA_F + 24 - H_F}><Audio src={staticFile(`previews/${herbie.id}.mp3`)} volume={v => 0.9 * ramp(v, 0, 16) * (1 - ramp(v + H_F, FELA_F - 2, FELA_F + 22))} /></Sequence>
      <Sequence from={FELA_F}><Audio src={staticFile(`previews/${fela.id}.mp3`)} startFrom={30 * 2} volume={v => 0.9 * ramp(v, 0, 20) * (1 - ramp(v + FELA_F, 588, 600))} /></Sequence>
      {void bins}
    </AbsoluteFill>
  );
};

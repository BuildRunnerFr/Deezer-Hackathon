// Démo 3 : Flow piloté à la voix avec son arc d'énergie (énergie mesurée sur les extraits).
import React from 'react';
import { AbsoluteFill, Audio, Img, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { ramp, fadeInOut, easeOut, ease, fmtDur } from '../lib/anim';
import { PlaylistPanel, Row } from '../ui/Playlist';
import { TopBar } from '../ui/TopBar';
import { VoiceBar, AppReply, Chip, words } from '../ui/Voice';
import { Beat } from '../ui/Beat';
import { useSpectrum, binsAt } from '../lib/audio';
import { FONT, C } from '../lib/brand';
import D3 from '../../public/data/demo3.json';
type T = { id: number; title: string; artist: string; album: number; dur: number; energy: number; start: number };
const D = D3 as unknown as { played: T[]; current: T; now: number; land: number; oldQ: T[]; newQ: T[]; why: string; total0: number };
const W1 = words('Atterris en douceur dans vingt minutes.', 96, 4.5);
const W2 = words('Pourquoi ce titre ?', 462, 4.5);
const F = { heard: W1[W1.length - 1].f + 14, morphA: 172, morphB: 262, swap0: 188, lapseA: 372, lapseB: 432, ask: 455, heard2: W2[W2.length - 1].f + 12 };
const X0 = 90, X1 = 1830, YT = 712, YB = 990, TMAX = 40 * 60;
const xOf = (t: number) => X0 + (t / TMAX) * (X1 - X0);
const yOf = (e: number) => YB - ((e - 0.3) / 0.72) * (YB - YT);
const big = (album: number) => staticFile(`covers-big/${album}.jpg`);
const small = (album: number) => staticFile(`covers/${album}.jpg`);
// courbe lissée passant par le milieu de chaque titre
function curveFn(seq: T[]) {
  const pts = seq.map(s => [s.start + s.dur / 2, s.energy] as [number, number]);
  const t0 = seq[0].start, t1 = seq[seq.length - 1].start + seq[seq.length - 1].dur;
  return { t0, t1, at(t: number) { if (t <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const k = (t - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]); const s = k * k * (3 - 2 * k); return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * s; } return pts[pts.length - 1][1]; } };
}
const OLD = curveFn([...D.played, D.current, ...D.oldQ]);
const NEW = curveFn([...D.played, D.current, ...D.newQ]);
const path = (fn: (t: number) => number, a: number, b: number) => { let s = ''; for (let i = 0; i <= 160; i++) { const t = a + (b - a) * i / 160; s += (i ? 'L' : 'M') + xOf(t).toFixed(1) + ' ' + yOf(fn(t)).toFixed(1); } return s; };
export const Demo3: React.FC = () => {
  const f = useCurrentFrame();
  const sA = useSpectrum(`previews/${D.current.id}.mp3`); const nx = D.newQ[0]; const sB = useSpectrum(`previews/${nx.id}.mp3`);
  const k = ramp(f, F.morphA, F.morphB, ease);
  const lapse = ramp(f, F.lapseA, F.lapseB, ease);
  const nowA = D.now - 40 + f / 30; const nowB = nx.start + 8 + (f - F.lapseB) / 30;
  const sessT = f < F.lapseA ? nowA : f > F.lapseB ? nowB : nowA + (nowB - (D.now - 40 + F.lapseB / 30)) * lapse;
  const onNext = f >= F.lapseA + 30;
  const bA = binsAt(sA, f + 30 * 20), bB = binsAt(sB, f - F.lapseA - 20);
  const bins = onNext ? bB.bins : bA.bins;
  const playingT = onNext ? nx : D.current;
  // courbe affichée : morphing ancien → nouveau
  const endT = OLD.t1 + (NEW.t1 - OLD.t1) * k;
  const fn = (t: number) => OLD.at(t) + (NEW.at(t) - OLD.at(t)) * k;
  const cur = D.current; const pastEnd = Math.min(sessT, endT);
  // file d'attente
  const swapAt = (i: number) => F.swap0 + i * 22;
  const nowRow: Row = { title: playingT.title, artist: playingT.artist, cover: small(playingT.album), dur: playingT.dur, a: 1, playing: true, section: 'En cours' };
  const queueSrc = onNext ? D.newQ.slice(1) : null;
  void nowRow; const rows: Row[] = [...(queueSrc ? queueSrc.map((t, i) => ({ title: t.title, artist: t.artist, cover: small(t.album), dur: t.dur, a: 1, tag: `énergie ${t.energy.toFixed(2).replace('.', ',')}`, section: i === 0 ? 'À suivre' : undefined }))
    : D.oldQ.slice(0, 6).map((o, i) => { const S = swapAt(i); const n = D.newQ[i];
      if (f < S || !n) return { title: o.title, artist: o.artist, cover: small(o.album), dur: o.dur, a: Math.max(n ? 0.001 : 0, 1 - ramp(f, S - 8, S)), tag: `énergie ${o.energy.toFixed(2).replace('.', ',')}`, section: i === 0 ? 'À suivre' : undefined };
      return { title: n.title, artist: n.artist, cover: small(n.album), dur: n.dur, a: Math.max(0.001, ramp(f, S, S + 12, easeOut)), tag: `énergie ${n.energy.toFixed(2).replace('.', ',')}`, flash: 1 - ramp(f, S + 6, S + 30), section: i === 0 ? 'À suivre' : undefined }; }))];
  const left = (D.newQ.length) ; const endMin = Math.round(NEW.t1 / 60);
  const voiceA = Math.max(ramp(f, 84, 94, easeOut) * (1 - ramp(f, F.heard + 14, F.heard + 26)), ramp(f, F.ask, F.ask + 8, easeOut) * (1 - ramp(f, F.heard2 + 14, F.heard2 + 26)));
  const ws = f < 300 ? W1 : W2;
  const answerA = ramp(f, F.heard2 + 6, F.heard2 + 20, easeOut);
  const covX = (t: T) => xOf(t.start + t.dur / 2);
  const seqOld = [...D.played, cur, ...D.oldQ], seqNew = D.newQ;
  const elapsed = Math.max(0, sessT - playingT.start);
  return (
    <AbsoluteFill style={{ background: `radial-gradient(1200px 700px at 20% 10%, ${C.purple900} 0%, ${C.bg} 60%)` }}>
      <TopBar tabs={['Accueil', 'Flow', 'Bibliothèque']} tab="Flow" />
      {/* lecteur */}
      <div style={{ position: 'absolute', left: 90, top: 150, display: 'flex', gap: 44, alignItems: 'flex-end' }}>
        <div style={{ position: 'relative', width: 380, height: 380 }}>
          <Img src={big(cur.album)} style={{ position: 'absolute', width: 380, height: 380, borderRadius: 34, opacity: onNext ? 1 - ramp(f, F.lapseA + 20, F.lapseA + 36) : 1, boxShadow: '0 30px 80px rgba(0,0,0,0.6)' }} />
          <Img src={big(nx.album)} style={{ position: 'absolute', width: 380, height: 380, borderRadius: 34, opacity: ramp(f, F.lapseA + 20, F.lapseA + 36), boxShadow: '0 30px 80px rgba(0,0,0,0.6)' }} />
        </div>
        <div style={{ width: 470, paddingBottom: 6 }}>
          <div style={{ fontFamily: FONT.small, fontSize: 21, color: C.purple300, letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: 10 }}>Flow · session du soir</div>
          <div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 70, color: '#fff', lineHeight: 0.98 }}>{playingT.title}</div>
          <div style={{ fontFamily: FONT.ui, fontWeight: 500, fontSize: 32, color: C.mute, marginTop: 10 }}>{playingT.artist}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18, marginTop: 34 }}>
            <Beat bins={bins} h={40} w={8} gap={5} color={C.purple} color2={C.purple300} />
            <div style={{ flex: 1, height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.15)' }}><div style={{ width: `${Math.min(100, elapsed / playingT.dur * 100)}%`, height: 6, borderRadius: 3, background: '#fff' }} /></div>
            <div style={{ fontFamily: FONT.ui, fontSize: 20, color: C.mute }}>{fmtDur(Math.floor(elapsed))}</div>
          </div>
        </div>
      </div>
      <PlaylistPanel x={0} width={640} top={130} bottom={1080 - 556} title={k > 0.5 ? `Fin à ${endMin} min` : 'Montée'} subtitle="File d'attente" rows={rows} bins={bins}/>
      {/* arc de session */}
      <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0 }}>
        <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.purple} stopOpacity="0.55" /><stop offset="1" stopColor={C.purple} stopOpacity="0" /></linearGradient></defs>
        <text x={X0} y={YT - 52} fill="#fff" style={{ font: `800 34px ${FONT.title}` }}>Arc de la session</text>
        <text x={X0 + 270} y={YT - 52} fill={C.mute} style={{ font: `500 20px ${FONT.small}` }}>énergie mesurée sur chaque titre</text>
        {[0, 10, 20, 30, 40].map(m => <g key={m}><line x1={xOf(m * 60)} x2={xOf(m * 60)} y1={YT - 20} y2={YB} stroke="rgba(255,255,255,0.07)" /><text x={xOf(m * 60)} y={YB + 32} fill={C.mute} textAnchor="middle" style={{ font: `500 19px ${FONT.ui}` }}>{m} min</text></g>)}
        {k > 0 && <path d={path(OLD.at, cur.start + cur.dur, OLD.t1)} stroke="rgba(255,255,255,0.45)" strokeWidth={3} strokeDasharray="6 9" fill="none" opacity={k} />}
        {k > 0 && <text x={xOf(OLD.t1) - 6} y={yOf(OLD.at(OLD.t1)) - 18} fill="rgba(255,255,255,0.55)" textAnchor="end" opacity={k} style={{ font: `500 19px ${FONT.small}` }}>avant</text>}
        <path d={path(fn, 0, endT) + `L${xOf(endT)} ${YB}L${xOf(0)} ${YB}Z`} fill="url(#g)" />
        <path d={path(fn, 0, pastEnd)} stroke="#fff" strokeWidth={5} fill="none" strokeLinecap="round" />
        <path d={path(fn, pastEnd, endT)} stroke={C.purple300} strokeWidth={4} fill="none" strokeLinecap="round" />
        <line x1={xOf(sessT)} x2={xOf(sessT)} y1={YT - 30} y2={YB} stroke="#fff" strokeWidth={2} />
        <circle cx={xOf(sessT)} cy={yOf(fn(sessT))} r={11} fill="#fff" /><circle cx={xOf(sessT)} cy={yOf(fn(sessT))} r={6} fill={C.purple} />
        {k > 0 && <g opacity={k}><line x1={xOf(NEW.t1)} x2={xOf(NEW.t1)} y1={YT - 10} y2={YB} stroke={C.acid} strokeWidth={2} strokeDasharray="4 6" /><text x={xOf(NEW.t1) + 10} y={YT + 4} fill={C.acid} style={{ font: `700 21px ${FONT.ui}` }}>arrivée · {endMin} min</text></g>}
      </svg>
      {/* pochettes sur la courbe */}
      {seqOld.map((t, i) => { const isNewer = i > D.played.length; const a = isNewer ? 1 - ramp(f, F.morphA + (i - 3) * 4, F.morphA + 12 + (i - 3) * 4) : 1; if (a <= 0) return null; const x = covX(t), y = yOf(isNewer ? OLD.at(t.start + t.dur / 2) : fn(t.start + t.dur / 2)); return <Img key={'o' + i} src={small(t.album)} style={{ position: 'absolute', left: x - 26, top: y - 70, width: 52, height: 52, borderRadius: 9, opacity: a, transform: `scale(${0.7 + 0.3 * a})`, boxShadow: '0 8px 20px rgba(0,0,0,0.5)', border: t.id === playingT.id ? `3px solid ${C.purple}` : 'none' }} />; })}
      {seqNew.map((t, i) => { const a = ramp(f, F.morphA + 30 + i * 9, F.morphA + 44 + i * 9, easeOut); if (a <= 0) return null; const x = covX(t), y = yOf(NEW.at(t.start + t.dur / 2)); const hot = t.id === nx.id && answerA > 0; return <Img key={'n' + i} src={small(t.album)} style={{ position: 'absolute', left: x - 26, top: y - 70, width: 52, height: 52, borderRadius: 9, opacity: a, transform: `scale(${(0.6 + 0.4 * a) * (hot ? 1 + 0.35 * answerA : 1)})`, boxShadow: hot ? `0 0 0 4px ${C.acid}, 0 10px 26px rgba(0,0,0,0.6)` : t.id === playingT.id ? `0 0 0 3px ${C.purple}` : '0 8px 20px rgba(0,0,0,0.5)' }} />; })}
      {f > F.lapseA - 6 && f < F.lapseB + 30 && <div style={{ position: 'absolute', left: xOf(sessT) - 120, top: YT - 112, width: 240, textAlign: 'center', fontFamily: FONT.small, fontSize: 22, color: '#fff', opacity: fadeInOut(f, F.lapseA - 6, F.lapseA + 6, F.lapseB + 10, F.lapseB + 30) }}>· 2 min plus tard ·</div>}
      <div style={{ position: 'absolute', left: 90, top: 556, display: 'flex', gap: 12 }}>
        <Chip a={ramp(f, F.heard + 2, F.heard + 14, easeOut) * (1 - ramp(f, F.lapseA, F.lapseA + 12))}>Fin dans 20 min</Chip>
        <Chip a={ramp(f, F.heard + 7, F.heard + 19, easeOut) * (1 - ramp(f, F.lapseA, F.lapseA + 12))}>Descente douce</Chip>
        <Chip a={ramp(f, F.heard + 12, F.heard + 24, easeOut) * (1 - ramp(f, F.lapseA, F.lapseA + 12))} color={C.purple300}>Le titre en cours continue</Chip>
      </div>
      <AppReply text={`${left} titres, arrivée à ${endMin} min. ${cur.title} continue.`} a={fadeInOut(f, F.heard + 18, F.heard + 30, F.lapseA - 20, F.lapseA - 4)} top={128} left={560} />
      {answerA > 0 && (() => { const x = covX(nx), y = yOf(NEW.at(nx.start + nx.dur / 2)); return (
        <div style={{ position: 'absolute', left: Math.min(x + 54, 1140), top: 568, width: 700, opacity: answerA, transform: `translateY(${(1 - answerA) * 16}px)`, background: 'rgba(0,0,0,0.9)', borderRadius: 26, padding: '22px 26px', boxShadow: `0 0 0 2px ${C.acid}, 0 30px 70px rgba(0,0,0,0.7)`, zIndex: 50 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <Img src={small(D.played[0].album)} style={{ width: 54, height: 54, borderRadius: 9 }} />
            <svg width="60" height="10"><line x1="0" y1="5" x2="60" y2="5" stroke={C.acid} strokeWidth="3" strokeDasharray="5 5" /></svg>
            <Img src={small(nx.album)} style={{ width: 54, height: 54, borderRadius: 9 }} />
            <div style={{ fontFamily: FONT.small, fontSize: 19, color: C.acid, marginLeft: 10 }}>liés sur la carte Deezer</div>
          </div>
          <div style={{ fontFamily: FONT.ui, fontWeight: 500, fontSize: 27, color: '#fff', lineHeight: 1.3 }}>{D.why}</div>
        </div>); })()}
      <VoiceBar f={f} ws={ws} a={voiceA} cx={560} width={900} />
      <Sequence durationInFrames={F.lapseA + 50}><Audio src={staticFile(`previews/${cur.id}.mp3`)} startFrom={30 * 4} volume={v => 0.9 * ramp(v, 0, 8) * (1 - 0.72 * fadeInOut(v, 86, 96, F.heard, F.heard + 14)) * (1 - ramp(v, F.lapseA + 10, F.lapseA + 40))} /></Sequence>
      <Sequence from={F.lapseA + 14}><Audio src={staticFile(`previews/${nx.id}.mp3`)} startFrom={30 * 3} volume={v => { const g = v + F.lapseA + 14; return 0.9 * ramp(g, F.lapseA + 14, F.lapseA + 40) * (1 - 0.72 * fadeInOut(g, F.ask, F.ask + 8, F.heard2, F.heard2 + 12)) * (1 - ramp(g, 645, 660)); }} /></Sequence>
    </AbsoluteFill>
  );
};

// Démo finale : la carte pilotée à la voix, de bout en bout. Trajet Daft Punk → Fela Kuti par le jazz,
// arc d'énergie mesurée, « plus de cuivres » (CLAP) sans couper la musique, « pourquoi ce titre ? », enregistrement.
import React from 'react';
import { AbsoluteFill, Audio, Img, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { useMapAssets, coverSrc, coversAlong, MapData } from '../map/data';
import { MapCanvas } from '../map/MapCanvas';
import { Cam } from '../map/camera';
import { ramp, fadeInOut, smoothPath, along, partial, easeOut, ease, clamp01 } from '../lib/anim';
import { TopBar } from '../ui/TopBar';
import { VoiceBar, AppReply, Chip, words } from '../ui/Voice';
import { useSpectrum, binsAt } from '../lib/audio';
import { FONT, C } from '../lib/brand';
import DF from '../../public/data/final.json';
type S = { idx: number; x: number; y: number; id: number; title: string; artist: string; album: number; dur: number; energy: number; brass: number; brassTop: number };
const D = DF as unknown as { K: number; R1: S[]; R2: S[]; firstNew: number; why: string };
export const FINAL_FRAMES = 1630;
const STEPS = 8;
const P1 = smoothPath(D.R1.map(s => [s.x, s.y] as [number, number]), false, STEPS);
const P2 = smoothPath(D.R2.map(s => [s.x, s.y] as [number, number]), false, STEPS);
function fracs(P: [number, number][], n: number) { const L = [0]; for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return Array.from({ length: n }, (_, k) => L[Math.min(P.length - 1, k * STEPS)] / L[L.length - 1]); }
const T1 = fracs(P1, D.R1.length), T2 = fracs(P2, D.R2.length);
const K = D.K; // Nina Simone
const iOf = (R: S[], name: string) => R.findIndex(s => s.artist === name);
const CL = iOf(D.R2, 'Clifford Brown'), DZ = iOf(D.R2, 'Dizzy Gillespie');
const U1 = words('Emmène-moi de Daft Punk à Fela Kuti, en passant par le jazz.', 124, 4.0);
const U2 = words('Plus de cuivres.', 692, 4.4);
const U3 = words('Pourquoi ce titre ?', 1112, 4.4);
const U4 = words('Garde ce trajet pour Léa.', 1392, 4.2);
const F = { u1: 120, chips: 262, drawA: 268, drawB: 400, a1: 300, arc: 380, goA: 430, u2: 688, replA: 745, replB: 880, a2: 762, go2A: 905, go2B: 1045, u3: 1108, a3: 1166, u4: 1388, a4: 1462, save: 1470 };
// bornes d'un ensemble d'étapes → caméra qui les cadre au-dessus du panneau d'arc
function fit(st: S[], pad = 1.25): Cam { const xs = st.map(s => s.x), ys = st.map(s => s.y); const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); const z = Math.min(1700 / ((x1 - x0) * pad + 40), 640 / ((y1 - y0) * pad + 40)); return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + 95 / z, z }; }
const lerpCam = (a: Cam, b: Cam, t: number): Cam => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: Math.exp(Math.log(a.z) + (Math.log(b.z) - Math.log(a.z)) * t) });
// position du marqueur (monde) et fraction le long du trajet courant
function markerAt(f: number): { x: number; y: number; onR2: boolean; p: number } {
  if (f < F.go2A) { const keys: [number, number][] = [[F.goA, 0], [F.goA + 26, T1[1]], [F.goA + 104, T1[4]], [F.goA + 186, T1[K]]]; let p = 0; if (f >= keys[keys.length - 1][0]) p = T1[K]; else for (let i = 1; i < keys.length; i++) if (f <= keys[i][0]) { const t = ease(clamp01((f - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))); p = keys[i - 1][1] + (keys[i][1] - keys[i - 1][1]) * t; break; }
    const m = along(P1, p); return { x: m.x, y: m.y, onR2: false, p }; }
  const keys: [number, number][] = [[F.go2A, T2[K]], [F.go2A + 60, T2[DZ]], [F.go2B, T2[CL]]]; let p = T2[CL]; for (let i = 1; i < keys.length; i++) if (f <= keys[i][0]) { const t = ease(clamp01((f - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))); p = keys[i - 1][1] + (keys[i][1] - keys[i - 1][1]) * t; break; }
  const m = along(P2, p); return { x: m.x, y: m.y, onR2: true, p };
}
const START: Cam = { x: D.R1[0].x + 20, y: D.R1[0].y + 95 / 2.6 - 10, z: 2.6 };
const FIT1 = fit(D.R1), FIT2 = fit(D.R2.slice(K)), FITALL = fit(D.R2, 1.15);
function camAt(f: number): Cam {
  const m = markerAt(f); const follow = (z: number): Cam => ({ x: m.x, y: m.y + 95 / z, z });
  if (f < 250) return { ...START, z: START.z * (1 + 0.02 * f / 250) };
  if (f < 400) return lerpCam({ ...START, z: START.z * 1.02 }, FIT1, ramp(f, 250, 390, ease));
  if (f < 700) return lerpCam(FIT1, follow(2.3), ramp(f, F.goA - 20, F.goA + 40, ease));
  if (f < 900) return lerpCam(follow(2.3), FIT2, ramp(f, 726, 830, ease));
  if (f < 1380) return lerpCam(FIT2, follow(2.5), ramp(f, F.go2A - 10, F.go2A + 60, ease));
  return lerpCam(follow(2.5), FITALL, ramp(f, 1400, 1520, ease));
}
// arc : x = temps de session, y = énergie mesurée
const AX0 = 470, AX1 = 1830, AY0 = 872, AY1 = 1012, TMAX = 76 * 60;
const starts = (R: S[]) => { let t = 0; return R.map(s => { const o = t; t += s.dur; return o; }); };
const ST1 = starts(D.R1), ST2 = starts(D.R2);
const ax = (t: number) => AX0 + (t / TMAX) * (AX1 - AX0), ay = (e: number) => AY1 - clamp01((e - 0.1) / 0.8) * (AY1 - AY0);
function curve(R: S[], ST: number[]) { const pts = R.map((s, i) => [ST[i] + s.dur / 2, s.energy] as [number, number]); const end = ST[ST.length - 1] + R[R.length - 1].dur; return { end, at(t: number) { if (t <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const k = (t - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]); const s = k * k * (3 - 2 * k); return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * s; } return pts[pts.length - 1][1]; } }; }
const C1 = curve(D.R1, ST1), C2 = curve(D.R2, ST2);
const pathD = (fn: (t: number) => number, a: number, b: number) => { let s = ''; for (let i = 0; i <= 140; i++) { const t = a + (b - a) * i / 140; s += (i ? 'L' : 'M') + ax(t).toFixed(1) + ' ' + ay(fn(t)).toFixed(1); } return s; };
const fmtMin = (s: number) => `${Math.round(s / 60)} min`;
export const Final: React.FC = () => {
  const f = useCurrentFrame();
  const allIdx = [...new Set([...D.R1, ...D.R2].map(s => s.idx))];
  const assets = useMapAssets(d => coversAlong(d, camAt, FINAL_FRAMES, allIdx, 1.3));
  const R = (n: string) => D.R2.find(s => s.artist === n) || D.R1.find(s => s.artist === n)!;
  const daft = D.R1[0], fat = D.R1[1], mj = D.R1[4], nina = D.R1[K], dizzy = D.R2[DZ], cliff = D.R2[CL];
  const sp = { daft: useSpectrum(`previews/${daft.id}.mp3`), fat: useSpectrum(`previews/${fat.id}.mp3`), mj: useSpectrum(`previews/${mj.id}.mp3`), nina: useSpectrum(`previews/${nina.id}.mp3`), dizzy: useSpectrum(`previews/${dizzy.id}.mp3`), cliff: useSpectrum(`previews/${cliff.id}.mp3`) };
  if (!assets) return <AbsoluteFill style={{ background: C.bg }} />;
  const d: MapData = assets.d; const cam = camAt(f);
  void R;
  // ce qui joue
  const seg: [number, S, keyof typeof sp, number][] = [[0, daft, 'daft', 30 * 4], [452, fat, 'fat', 30 * 6], [530, mj, 'mj', 30 * 2], [608, nina, 'nina', 30 * 2], [958, dizzy, 'dizzy', 30 * 3], [1040, cliff, 'cliff', 30 * 2]];
  let cur = seg[0]; for (const s of seg) if (f >= s[0]) cur = s;
  const mus = binsAt(sp[cur[2]], f - cur[0] + cur[3]);
  const playing = { idx: cur[1].idx, amp: mus.amp, bins: mus.bins };
  // trajet affiché
  const p1 = ramp(f, F.drawA, F.drawB, t => t), pr = ramp(f, F.replA, F.replB, t => t);
  const repl = f >= F.replA;
  const route = f < F.drawA ? null : repl ? { pts: partial(P2, T2[K] + (1 - T2[K]) * pr) } : { pts: partial(P1, p1) };
  const ghost = repl ? { pts: P1.slice(K * STEPS), a: 0.9 * (1 - 0.5 * ramp(f, 1300, 1400)) } : null;
  const m = markerAt(f); const markerA = ramp(f, F.goA - 10, F.goA + 4);
  const stops = (repl ? D.R2 : D.R1).map((s, i) => ({ idx: s.idx, a: repl ? (i <= K ? 1 : clamp01((pr - (T2[i] - T2[K]) / (1 - T2[K])) * 10 + 1)) : clamp01((p1 - T1[i]) * 10 + 1) }));
  const hl = new Map<number, number>(); stops.forEach(s => { if (s.a > 0) hl.set(s.idx, s.a); });
  if (f >= F.a3 - 10 && f < F.u4) { hl.set(dizzy.idx, 1); hl.set(cliff.idx, 1); }
  // constellation de départ
  const mineNames = ['Daft Punk', 'Stevie Wonder', 'Nina Simone', 'Michael Jackson', 'Jamiroquai', 'Justice', 'Herbie Hancock', 'Fela Kuti'];
  const mine = mineNames.map(n => d.nodes.findIndex(x => x.n === n)).filter(i => i >= 0);
  const mineA = ramp(f, 6, 36) * (1 - ramp(f, 110, 150));
  // voix
  const vA = (ws: typeof U1, a: number, b: number) => ramp(f, a, a + 8, easeOut) * (1 - ramp(f, ws[ws.length - 1].f + 22, ws[ws.length - 1].f + 34)) * (f < b ? 1 : 0);
  const voice = f < 400 ? { ws: U1, a: vA(U1, F.u1 - 8, 400) } : f < 900 ? { ws: U2, a: vA(U2, F.u2 - 8, 900) } : f < 1300 ? { ws: U3, a: vA(U3, F.u3 - 8, 1300) } : { ws: U4, a: vA(U4, F.u4 - 8, 1700) };
  // arc
  const arcA = ramp(f, F.arc, F.arc + 24, easeOut);
  const k = ramp(f, F.replA, F.replB, ease);
  const endT = C1.end + (C2.end - C1.end) * k; const fn = (t: number) => C1.at(t) + (C2.at(t) - C1.at(t)) * k;
  const sessT = f < F.goA ? 40 + f / 30 : !m.onR2 ? (() => { const p = m.p; let i = 0; while (i < T1.length - 1 && T1[i + 1] <= p) i++; const fr = i < T1.length - 1 ? (p - T1[i]) / (T1[i + 1] - T1[i]) : 0; return ST1[i] + fr * D.R1[i].dur; })() : (() => { const p = m.p; let i = 0; while (i < T2.length - 1 && T2[i + 1] <= p) i++; const fr = i < T2.length - 1 ? (p - T2[i]) / (T2[i + 1] - T2[i]) : 0; return ST2[i] + fr * D.R2[i].dur + (f - F.go2B > 0 ? (f - F.go2B) / 30 : 0); })();
  const nowT = Math.min(sessT, endT);
  const R2tot = D.R2.reduce((s, x) => s + x.dur, 0), R1tot = D.R1.reduce((s, x) => s + x.dur, 0);
  const whyA = ramp(f, F.a3 - 4, F.a3 + 10, easeOut) * (1 - ramp(f, F.u4 - 10, F.u4 + 6));
  const saveA = ramp(f, F.save, F.save + 16, easeOut);
  const cliffX = ax(ST2[CL] + cliff.dur / 2);
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <MapCanvas d={d} o={{ cam, frame: f, imgs: assets.imgs, mine, mineAlpha: mineA, highlight: hl, dim: Math.max(0.5 * mineA, 0.4 * ramp(f, F.drawA, F.drawA + 30)), coverBoost: 1.3, extraCovers: new Set(allIdx),
        route, routeGhost: ghost, routeStops: f >= F.drawA ? stops : undefined, playing, pinLabel: { title: cur[1].title, artist: cur[1].artist },
        marker: f >= F.goA - 10 ? { x: m.x, y: m.y, a: markerA } : null }} />
      <TopBar />
      {mineA > 0.02 && <div style={{ position: 'absolute', left: 44, top: 128, opacity: mineA, fontFamily: FONT.ui, fontWeight: 700, fontSize: 22, color: '#fff', background: 'rgba(0,0,0,0.6)', padding: '10px 18px', borderRadius: 999, display: 'flex', gap: 10, alignItems: 'center' }}><span style={{ width: 12, height: 12, borderRadius: 6, background: C.acid }} />Tes artistes</div>}
      {/* intentions comprises */}
      <div style={{ position: 'absolute', left: 44, top: 128, display: 'flex', gap: 12, zIndex: 45 }}>
        <Chip a={ramp(f, F.chips, F.chips + 12, easeOut) * (1 - ramp(f, F.arc + 30, F.arc + 50))}>Départ · Daft Punk</Chip>
        <Chip a={ramp(f, F.chips + 5, F.chips + 17, easeOut) * (1 - ramp(f, F.arc + 30, F.arc + 50))} color={C.acid}>Arrivée · Fela Kuti</Chip>
        <Chip a={ramp(f, F.chips + 10, F.chips + 22, easeOut) * (1 - ramp(f, F.arc + 30, F.arc + 50))} color={C.purple300}>Escale · jazz</Chip>
        <Chip a={ramp(f, U2[U2.length - 1].f + 6, U2[U2.length - 1].f + 18, easeOut) * (1 - ramp(f, F.replB, F.replB + 20))} color={C.acid}>+ cuivres · le titre en cours continue</Chip>
      </div>
      <AppReply text={`${D.R1.length} titres, ${fmtMin(R1tot)} de route. On part.`} a={fadeInOut(f, F.a1, F.a1 + 10, F.a1 + 100, F.a1 + 114)} top={194} />
      <AppReply text="Je passe par les trompettes, sans couper Nina Simone." a={fadeInOut(f, F.a2, F.a2 + 10, F.a2 + 106, F.a2 + 120)} top={194} />
      {/* panneau d'arc */}
      {arcA > 0 && <div style={{ position: 'absolute', left: 28, right: 28, bottom: 24, height: 236, borderRadius: 28, background: 'rgba(12,10,16,0.94)', border: '1px solid rgba(255,255,255,0.08)', boxShadow: '0 -20px 60px rgba(0,0,0,0.5)', opacity: arcA, transform: `translateY(${(1 - arcA) * 60}px)`, zIndex: 40 }}>
        <div style={{ position: 'absolute', left: 30, top: 26, width: 380 }}>
          <div style={{ fontFamily: FONT.small, fontSize: 18, color: C.purple300, letterSpacing: 1.4, textTransform: 'uppercase' }}>Trajet musical</div>
          <div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 40, lineHeight: 1, color: '#fff', marginTop: 6 }}>De Daft Punk à Fela Kuti</div>
          <div style={{ fontFamily: FONT.ui, fontWeight: 500, fontSize: 19, color: C.mute, marginTop: 10 }}>{k > 0.5 ? `par le jazz et les cuivres · ${D.R2.length} titres · ${fmtMin(R2tot)}` : `par le jazz · ${D.R1.length} titres · ${fmtMin(R1tot)}`}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 18 }}>
            <Img src={coverSrc(cur[1].album)} style={{ width: 52, height: 52, borderRadius: 8 }} />
            <div style={{ minWidth: 0 }}><div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 20, color: C.purple300, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', width: 300 }}>{cur[1].title}</div><div style={{ fontFamily: FONT.ui, fontSize: 17, color: C.mute }}>{cur[1].artist}</div></div>
          </div>
        </div>
      </div>}
      {arcA > 0 && <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0, zIndex: 41, opacity: arcA }}>
        <defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.purple} stopOpacity="0.5" /><stop offset="1" stopColor={C.purple} stopOpacity="0" /></linearGradient></defs>
        <text x={AX0} y={AY0 - 22} fill={C.mute} style={{ font: `500 17px ${FONT.small}` }}>énergie mesurée sur chaque extrait</text>
        {[0, 15, 30, 45, 60, 75].map(mm => <text key={mm} x={ax(mm * 60)} y={AY1 + 26} fill="rgba(255,255,255,0.4)" textAnchor="middle" style={{ font: `500 15px ${FONT.ui}` }}>{mm} min</text>)}
        {k > 0 && <path d={pathD(C1.at, ST1[K] + D.R1[K].dur / 2, C1.end)} stroke="rgba(255,255,255,0.5)" strokeWidth={2.5} strokeDasharray="5 8" fill="none" opacity={k} />}
        <path d={pathD(fn, 0, endT) + `L${ax(endT)} ${AY1}L${ax(0)} ${AY1}Z`} fill="url(#ga)" />
        <path d={pathD(fn, 0, nowT)} stroke="#fff" strokeWidth={4} fill="none" strokeLinecap="round" />
        <path d={pathD(fn, nowT, endT)} stroke={C.purple300} strokeWidth={3.5} fill="none" strokeLinecap="round" />
        <line x1={ax(nowT)} x2={ax(nowT)} y1={AY0 - 6} y2={AY1} stroke="#fff" strokeWidth={2} />
        <circle cx={ax(nowT)} cy={ay(fn(nowT))} r={8} fill="#fff" /><circle cx={ax(nowT)} cy={ay(fn(nowT))} r={4} fill={C.purple} />
      </svg>}
      {/* pochettes sur l'arc */}
      {arcA > 0 && D.R1.map((s, i) => { const gone = i > K ? 1 - ramp(f, F.replA + (i - K) * 4, F.replA + 14 + (i - K) * 4) : 1; if (gone <= 0) return null; const x = ax(ST1[i] + s.dur / 2), y = ay(i > K ? C1.at(ST1[i] + s.dur / 2) : fn(ST1[i] + s.dur / 2)); return <Img key={'a' + i} src={coverSrc(s.album)} style={{ position: 'absolute', left: x - 17, top: y - 46, width: 34, height: 34, borderRadius: 6, opacity: arcA * gone * clamp01((p1 - T1[i]) * 10 + 1), zIndex: 42, boxShadow: s.idx === cur[1].idx ? `0 0 0 3px ${C.purple}` : '0 6px 14px rgba(0,0,0,0.5)' }} />; })}
      {arcA > 0 && D.R2.slice(K + 1).map((s, j) => { const i = j + K + 1; const a = ramp(f, F.replA + 30 + j * 8, F.replA + 44 + j * 8, easeOut); if (a <= 0) return null; const x = ax(ST2[i] + s.dur / 2), y = ay(C2.at(ST2[i] + s.dur / 2)); const hot = i === CL && whyA > 0; return <Img key={'b' + i} src={coverSrc(s.album)} style={{ position: 'absolute', left: x - 17, top: y - 46, width: 34, height: 34, borderRadius: 6, opacity: a, zIndex: 42, transform: `scale(${(0.7 + 0.3 * a) * (hot ? 1 + 0.4 * whyA : 1)})`, boxShadow: hot ? `0 0 0 3px ${C.acid}` : s.idx === cur[1].idx ? `0 0 0 3px ${C.purple}` : s.brass > 1.5 ? `0 0 0 2px ${C.acid}88` : '0 6px 14px rgba(0,0,0,0.5)' }} />; })}
      {/* pourquoi ce titre */}
      {whyA > 0 && <div style={{ position: 'absolute', left: Math.min(cliffX - 300, 1180), top: 552, width: 660, opacity: whyA, transform: `translateY(${(1 - whyA) * 14}px)`, background: 'rgba(0,0,0,0.92)', borderRadius: 24, padding: '20px 24px', boxShadow: `0 0 0 2px ${C.acid}, 0 30px 70px rgba(0,0,0,0.7)`, zIndex: 50 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <Img src={coverSrc(dizzy.album)} style={{ width: 48, height: 48, borderRadius: 8 }} />
          <svg width="54" height="10"><line x1="0" y1="5" x2="54" y2="5" stroke={C.acid} strokeWidth="3" strokeDasharray="5 5" /></svg>
          <Img src={coverSrc(cliff.album)} style={{ width: 48, height: 48, borderRadius: 8 }} />
          <div style={{ fontFamily: FONT.small, fontSize: 18, color: C.acid, marginLeft: 8 }}>voisins sur la carte · cuivres top {Math.max(1, cliff.brassTop)} %</div>
        </div>
        <div style={{ fontFamily: FONT.ui, fontWeight: 500, fontSize: 25, color: '#fff', lineHeight: 1.3 }}>{D.why}</div>
      </div>}
      {/* enregistrement */}
      {saveA > 0 && <div style={{ position: 'absolute', left: 44, top: 128, width: 560, opacity: saveA, transform: `translateY(${(1 - saveA) * 14}px)`, background: 'rgba(0,0,0,0.9)', borderRadius: 24, padding: 20, display: 'flex', gap: 18, alignItems: 'center', boxShadow: `0 0 0 2px ${C.purple}, 0 30px 70px rgba(0,0,0,0.7)`, zIndex: 50 }}>
        <div style={{ width: 104, height: 104, borderRadius: 16, overflow: 'hidden', display: 'grid', gridTemplateColumns: '1fr 1fr', flexShrink: 0 }}>{[daft, nina, cliff, D.R2[D.R2.length - 1]].map((s, i) => <Img key={i} src={coverSrc(s.album)} style={{ width: 52, height: 52 }} />)}</div>
        <div><div style={{ fontFamily: FONT.small, fontSize: 17, color: C.purple300, letterSpacing: 1.3, textTransform: 'uppercase' }}>✓ Enregistré · pour Léa</div>
          <div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 34, color: '#fff', lineHeight: 1.05, marginTop: 4 }}>De Daft Punk à Fela Kuti</div>
          <div style={{ fontFamily: FONT.ui, fontSize: 18, color: C.mute, marginTop: 6 }}>{D.R2.length} titres · {fmtMin(R2tot)} · par le jazz et les cuivres</div></div>
      </div>}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: arcA > 0 ? 210 : 0, height: 0 }}>
        <VoiceBar f={f} ws={voice.ws} a={voice.a} cx={960} width={1560} />
      </div>
      {/* son */}
      {(() => { const duck = (g: number) => 1 - 0.75 * Math.max(fadeInOut(g, F.u1 - 6, F.u1 + 2, 258, 270), fadeInOut(g, F.a1 - 4, F.a1 + 4, F.a1 + 92, F.a1 + 102), fadeInOut(g, F.u2 - 6, F.u2 + 2, 726, 738), fadeInOut(g, F.a2 - 4, F.a2 + 4, F.a2 + 96, F.a2 + 106), fadeInOut(g, F.u3 - 6, F.u3 + 2, 1150, 1160), fadeInOut(g, F.a3 - 4, F.a3 + 4, F.a3 + 184, F.a3 + 196), fadeInOut(g, F.u4 - 6, F.u4 + 2, 1446, 1456), fadeInOut(g, F.a4 - 4, F.a4 + 4, F.a4 + 48, F.a4 + 58));
        return seg.map(([s0, st, , from], i) => { const s1 = i < seg.length - 1 ? seg[i + 1][0] : FINAL_FRAMES; const start = Math.max(0, s0 - 14);
          return <Sequence key={i} from={start} durationInFrames={s1 + 22 - start}><Audio src={staticFile(`previews/${st.id}.mp3`)} startFrom={from} volume={v => { const g = v + start; return 0.85 * (i === 0 ? ramp(g, 0, 10) : ramp(g, start, start + 18)) * (1 - ramp(g, s1 - 4, s1 + 18)) * duck(g) * (1 - ramp(g, FINAL_FRAMES - 20, FINAL_FRAMES)); }} /></Sequence>; }); })()}
      {[['fin-u1', F.u1, 140], ['fin-a1', F.a1, 100], ['fin-u2', F.u2, 40], ['fin-a2', F.a2, 104], ['fin-u3', F.u3, 46], ['fin-a3', F.a3, 192], ['fin-u4', F.u4, 60], ['fin-a4', F.a4, 54]].map(([n, at, len]) => <Sequence key={n as string} from={at as number} durationInFrames={len as number}><Audio src={staticFile(`voice/${n}.mp3`)} volume={0.95} /></Sequence>)}
    </AbsoluteFill>
  );
};

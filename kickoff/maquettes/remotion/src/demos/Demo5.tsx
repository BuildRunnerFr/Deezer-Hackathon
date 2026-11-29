// Démo 5 : notes vocales de pochette. On ajoute un titre, on dit pourquoi en 5 s, la playlist se rejoue avec les voix.
import React from 'react';
import { AbsoluteFill, Audio, Img, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { ramp, fadeInOut, easeOut, fmtDur } from '../lib/anim';
import { keyAt } from '../lib/track';
import { Cursor } from '../ui/Cursor';
import { TopBar } from '../ui/TopBar';
import { Caption } from '../ui/Caption';
import { Beat } from '../ui/Beat';
import { words } from '../ui/Voice';
import { useSpectrum, binsAt } from '../lib/audio';
import { FONT, C } from '../lib/brand';
import D5 from '../../public/data/demo5.json';
type T = { id: number; title: string; artist: string; album: number; dur: number };
const TR = (D5 as unknown as { tracks: T[] }).tracks;
const PL = TR.slice(0, 5), ADD = TR[5];
const small = (a: number) => staticFile(`covers/${a}.jpg`), big = (a: number) => staticFile(`covers-big/${a}.jpg`);
const F = { type: 14, result: 44, add: 74, rec: 112, recEnd: 112 + 150, play: 290, noteA: 300, trackA: 300 + 128, lapse: 488, noteB: 512, trackB: 512 + 146 };
const W_REC = words("Celle-là, c'est la route vers Marseille, fenêtres ouvertes, en juillet.", F.rec + 6, 7.5);
const W_A = words("Celle-ci, on l'a dansée chez Inès jusqu'à quatre heures du matin.", F.noteA + 4, 5.8);
const W_B = words("Celle-là, c'est la route vers Marseille, fenêtres ouvertes, en juillet.", F.noteB + 4, 7.5);
const hash = (a: number) => { const s = Math.sin(a * 91.7) * 43758.5; return s - Math.floor(s); };
const Wave: React.FC<{ n: number; h: number; live?: number; color?: string; seed?: number; progress?: number }> = ({ n, h, live, color = C.purple, seed = 1, progress = 1 }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 3, height: h }}>
    {Array.from({ length: n }, (_, k) => { const base = 0.25 + 0.75 * hash(k * 3.1 + seed) * Math.sin(Math.PI * (k + 0.5) / n) ** 0.4; const v = live !== undefined ? (k / n < live ? base : 0.08) : base; return <div key={k} style={{ width: 4, height: Math.max(4, h * v), borderRadius: 3, background: k / n <= progress ? color : 'rgba(255,255,255,0.25)' }} />; })}
  </div>
);
const NoteChip: React.FC<{ dur: string; seed: number; a?: number; glow?: number }> = ({ dur, seed, a = 1, glow = 0 }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(162,56,255,0.16)', borderRadius: 999, padding: '6px 14px 6px 8px', opacity: a, boxShadow: glow ? `0 0 0 ${2 + 3 * glow}px rgba(162,56,255,${0.5 * glow})` : 'none' }}>
    <div style={{ width: 26, height: 26, borderRadius: 13, background: C.purple, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><svg width="10" height="12" viewBox="0 0 10 12"><path d="M1 1 L9 6 L1 11 Z" fill="#fff" /></svg></div>
    <Wave n={16} h={22} seed={seed} />
    <span style={{ fontFamily: FONT.ui, fontSize: 17, color: C.purple100 }}>{dur}</span>
  </div>
);
export const Demo5: React.FC = () => {
  const f = useCurrentFrame();
  const sA = useSpectrum(`previews/${PL[0].id}.mp3`), sB = useSpectrum(`previews/${ADD.id}.mp3`);
  const added = ramp(f, F.add, F.add + 14, easeOut);
  const recP = ramp(f, F.rec, F.recEnd, t => t);
  const recording = f >= F.rec && f < F.recEnd;
  const noteDone = f >= F.recEnd;
  const replay = f >= F.play;
  const rowY = (i: number) => 470 + i * 84;
  const rows = [...PL.map((t, i) => ({ t, i, note: i === 0 ? '0:04' : i === 3 ? '0:06' : null, seed: i * 7 + 2 })), { t: ADD, i: 5, note: noteDone ? '0:05' : null, seed: 31 }];
  const query = 'Clara Luciani la grenade'.slice(0, Math.max(0, Math.min(24, Math.floor((f - F.type) / 1.2))));
  const cur = keyAt([{ f: 0, x: 1300, y: 300 }, { f: F.type - 4, x: 1000, y: 230 }, { f: F.result, x: 1000, y: 230 }, { f: F.add - 6, x: 1500, y: 320 }, { f: F.add + 10, x: 1500, y: 320 },
    { f: F.rec - 8, x: 1294, y: rowY(5) + 2 }, { f: F.recEnd + 6, x: 1294, y: rowY(5) + 2 }, { f: F.play - 8, x: 435, y: 385 }, { f: F.play + 6, x: 435, y: 385 }, { f: F.noteA + 8, x: 1700, y: 1000 }, { f: 750, x: 1720, y: 1010 }], f);
  const press = Math.max(fadeInOut(f, F.add - 3, F.add, F.add + 3, F.add + 8), fadeInOut(f, F.rec - 3, F.rec, F.recEnd, F.recEnd + 4), fadeInOut(f, F.play - 3, F.play, F.play + 3, F.play + 8));
  const playingIdx = f >= F.trackB - 6 ? 5 : f >= F.trackA - 6 && f < F.lapse ? 0 : f >= F.lapse && f < F.noteB ? Math.min(4, 1 + Math.floor((f - F.lapse) / 6)) : -1;
  const noteCard = f >= F.noteA - 4 && f < F.trackA + 10 ? { t: PL[0], ws: W_A, f0: F.noteA, len: 128, seed: 9 } : f >= F.noteB - 4 && f < F.trackB + 10 ? { t: ADD, ws: W_B, f0: F.noteB, len: 146, seed: 31 } : null;
  const cardA = noteCard ? fadeInOut(f, noteCard.f0 - 4, noteCard.f0 + 8, noteCard.f0 + noteCard.len, noteCard.f0 + noteCard.len + 12) : 0;
  const bins = f >= F.trackB - 6 ? binsAt(sB, f - F.trackB + 6).bins : binsAt(sA, f - F.trackA + 6).bins;
  const nowT = playingIdx >= 0 ? (playingIdx === 5 ? ADD : PL[playingIdx]) : null;
  return (
    <AbsoluteFill style={{ background: `radial-gradient(1100px 700px at 15% 0%, #3a0d6b 0%, ${C.bg} 62%)` }}>
      <TopBar tab="Bibliothèque" query={f < F.add + 10 ? query : ''} caret={f > F.type && f < F.add} />
      {/* résultat de recherche */}
      {f >= F.result && f < F.add + 14 && <div style={{ position: 'absolute', left: 660, top: 92, width: 900, background: '#17141c', borderRadius: 20, padding: 14, boxShadow: '0 30px 70px rgba(0,0,0,0.6)', zIndex: 45, opacity: ramp(f, F.result, F.result + 6) * (1 - ramp(f, F.add + 4, F.add + 14)) }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: 8, borderRadius: 12, background: 'rgba(255,255,255,0.06)' }}>
          <Img src={small(ADD.album)} style={{ width: 60, height: 60, borderRadius: 8 }} />
          <div style={{ flex: 1 }}><div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 23, color: '#fff' }}>{ADD.title}</div><div style={{ fontFamily: FONT.ui, fontSize: 19, color: C.mute }}>{ADD.artist}</div></div>
          <div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 20, color: '#fff', background: C.purple, padding: '10px 20px', borderRadius: 999 }}>+ Ajouter à « Pour Léa »</div>
        </div>
      </div>}
      {/* en-tête de playlist */}
      <div style={{ position: 'absolute', left: 90, top: 150, display: 'flex', gap: 40, alignItems: 'flex-end' }}>
        <div style={{ width: 270, height: 270, borderRadius: 30, overflow: 'hidden', display: 'grid', gridTemplateColumns: '1fr 1fr', boxShadow: '0 30px 70px rgba(0,0,0,0.6)' }}>
          {[0, 1, 2, 3].map(i => <Img key={i} src={small(PL[i].album)} style={{ width: 135, height: 135 }} />)}
        </div>
        <div>
          <div style={{ fontFamily: FONT.small, fontSize: 20, color: C.purple300, letterSpacing: 1.5, textTransform: 'uppercase' }}>Mixtape</div>
          <div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 108, color: '#fff', lineHeight: 0.95 }}>Pour Léa</div>
          <div style={{ fontFamily: FONT.ui, fontSize: 22, color: C.mute, marginTop: 10 }}>Par toi · {added > 0.5 ? 6 : 5} titres · {noteDone ? 3 : 2} notes vocales</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18, marginTop: 22 }}>
            <div style={{ width: 70, height: 70, borderRadius: 35, background: C.purple, display: 'flex', alignItems: 'center', justifyContent: 'center', transform: `scale(${1 - 0.08 * fadeInOut(f, F.play - 3, F.play, F.play + 3, F.play + 8)})` }}>{replay ? <Beat bins={bins.slice(0, 4)} h={28} w={6} gap={4} color="#fff" /> : <svg width="26" height="28" viewBox="0 0 26 28"><path d="M4 2 L24 14 L4 26 Z" fill="#fff" stroke="#fff" strokeWidth="3" strokeLinejoin="round" /></svg>}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: FONT.ui, fontWeight: 700, fontSize: 20, color: '#fff', border: `2px solid ${C.purple}`, borderRadius: 999, padding: '9px 18px' }}><div style={{ width: 34, height: 20, borderRadius: 10, background: C.purple, position: 'relative' }}><div style={{ position: 'absolute', right: 2, top: 2, width: 16, height: 16, borderRadius: 8, background: '#fff' }} /></div>Voix entre les titres</div>
          </div>
        </div>
      </div>
      {/* liste */}
      <div style={{ position: 'absolute', left: 90, right: 90, top: 430, fontFamily: FONT.small, fontSize: 17, color: 'rgba(255,255,255,0.45)', textTransform: 'uppercase', letterSpacing: 1.2, display: 'flex' }}><span style={{ width: 60 }}>#</span><span style={{ flex: 1 }}>Titre</span><span style={{ width: 520 }}>Note vocale</span><span style={{ width: 80, textAlign: 'right' }}>Durée</span></div>
      {rows.map(({ t, i, note, seed }) => { const isNew = i === 5; const a = isNew ? added : 1; if (a <= 0) return null; const on = playingIdx === i;
        return <div key={i} style={{ position: 'absolute', left: 80, right: 80, top: rowY(i) - 34 + (isNew ? (1 - a) * 30 : 0), height: 70, display: 'flex', alignItems: 'center', opacity: a, borderRadius: 14, padding: '0 10px', background: on ? 'rgba(162,56,255,0.22)' : isNew && f < F.recEnd + 30 ? `rgba(162,56,255,${0.12 * a})` : 'transparent' }}>
          <span style={{ width: 60, fontFamily: FONT.ui, fontSize: 20, color: on ? C.purple300 : C.mute }}>{on ? <Beat bins={bins.slice(0, 3)} h={20} w={4} gap={3} /> : i + 1}</span>
          <Img src={small(t.album)} style={{ width: 54, height: 54, borderRadius: 8, marginRight: 18 }} />
          <div style={{ flex: 1 }}><div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 23, color: on ? C.purple300 : '#fff' }}>{t.title}</div><div style={{ fontFamily: FONT.ui, fontSize: 19, color: C.mute }}>{t.artist}</div></div>
          <div style={{ width: 520 }}>
            {note && <NoteChip dur={note} seed={seed} a={isNew ? ramp(f, F.recEnd, F.recEnd + 10) : 1} glow={isNew ? 1 - ramp(f, F.recEnd + 10, F.recEnd + 40) : 0} />}
            {isNew && !noteDone && <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{ width: 52, height: 52, borderRadius: 26, background: recording ? '#FF3D3D' : C.purple, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: recording ? `0 0 0 ${6 + 5 * Math.abs(Math.sin(f * 0.25))}px rgba(255,61,61,0.3)` : 'none' }}><svg width="18" height="24" viewBox="0 0 24 30"><rect x="6" y="1" width="12" height="19" rx="6" fill="#fff" /><path d="M2 14 a10 10 0 0 0 20 0 M12 24 v5" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" /></svg></div>
              {recording ? <><Wave n={44} h={40} live={recP} color="#fff" seed={31} /><span style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 22, color: '#fff' }}>{Math.max(0, 5 - Math.floor(recP * 5))} s</span></> : <span style={{ fontFamily: FONT.ui, fontSize: 21, color: C.purple100 }}>Maintiens pour dire pourquoi · 5 s</span>}
            </div>}
          </div>
          <span style={{ width: 80, textAlign: 'right', fontFamily: FONT.ui, fontSize: 20, color: C.mute }}>{fmtDur(t.dur)}</span>
        </div>; })}
      {/* sous-titres de l'enregistrement */}
      {recording && <div style={{ position: 'absolute', left: 0, right: 0, top: 1000, textAlign: 'center', fontFamily: FONT.title, fontWeight: 800, fontSize: 46, color: '#fff' }}>{W_REC.map((w, i) => <span key={i} style={{ opacity: ramp(f, w.f, w.f + 4) }}>{w.w} </span>)}</div>}
      {/* lecture : carte de note vocale entre deux titres */}
      {noteCard && cardA > 0 && <div style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, background: `rgba(8,7,11,${0.9 * cardA})`, zIndex: 48, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ display: 'flex', gap: 48, alignItems: 'center', opacity: cardA, transform: `scale(${0.94 + 0.06 * cardA})` }}>
          <div style={{ position: 'relative' }}><Img src={big(noteCard.t.album)} style={{ width: 420, height: 420, borderRadius: 36, boxShadow: '0 40px 90px rgba(0,0,0,0.7)' }} />
            <div style={{ position: 'absolute', left: 20, bottom: 20, fontFamily: FONT.ui, fontWeight: 700, fontSize: 19, color: '#000', background: '#fff', padding: '6px 14px', borderRadius: 999 }}>Ensuite · {noteCard.t.title}</div></div>
          <div style={{ width: 760 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 22 }}><div style={{ width: 54, height: 54, borderRadius: 27, background: C.purple, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT.ui, fontWeight: 800, fontSize: 24, color: '#fff' }}>N</div><div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 26, color: '#fff' }}>Note de toi <span style={{ color: C.mute, fontWeight: 500 }}>· pour Léa</span></div></div>
            <Wave n={70} h={70} seed={noteCard.seed} color={C.purple300} progress={ramp(f, noteCard.f0, noteCard.f0 + noteCard.len - 10, t => t)} />
            <div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 60, color: '#fff', lineHeight: 1.05, marginTop: 28 }}>« {noteCard.ws.map((w, i) => <span key={i} style={{ opacity: 0.25 + 0.75 * ramp(f, w.f, w.f + 4) }}>{w.w} </span>)}»</div>
          </div>
        </div>
      </div>}
      {f >= F.lapse - 6 && f < F.noteB - 2 && <div style={{ position: 'absolute', left: 0, right: 0, top: 380, textAlign: 'center', fontFamily: FONT.small, fontSize: 24, color: '#fff', opacity: fadeInOut(f, F.lapse - 6, F.lapse + 4, F.noteB - 14, F.noteB - 4) }}>· quatre titres plus tard ·</div>}
      {nowT && !noteCard && <div style={{ position: 'absolute', left: 90, bottom: 0, height: 0 }} />}
      <Cursor x={cur[0]} y={cur[1]} press={press} />
      <Caption text="Maintenir pour enregistrer" a={fadeInOut(f, F.rec - 22, F.rec - 10, F.rec + 2, F.rec + 10)} />
      <Sequence from={F.result + 2} durationInFrames={F.rec - F.result}><Audio src={staticFile(`previews/${ADD.id}.mp3`)} startFrom={30 * 12} volume={v => 0.45 * ramp(v, 0, 10) * (1 - ramp(v + F.result + 2, F.rec - 24, F.rec - 4))} /></Sequence>
      {/* son : la voix enregistrée, puis la lecture en mode mixtape */}
      <Sequence from={F.rec + 4} durationInFrames={150}><Audio src={staticFile('voice/note-route.mp3')} volume={0.95} /></Sequence>
      <Sequence from={F.noteA} durationInFrames={130}><Audio src={staticFile('voice/note-ines.mp3')} volume={0.95} /></Sequence>
      <Sequence from={F.trackA - 14} durationInFrames={F.lapse + 20 - F.trackA + 14}><Audio src={staticFile(`previews/${PL[0].id}.mp3`)} startFrom={30 * 6} volume={v => 0.65 * ramp(v, 0, 20) * (1 - ramp(v + F.trackA - 14, F.lapse, F.lapse + 20))} /></Sequence>
      <Sequence from={F.noteB} durationInFrames={150}><Audio src={staticFile('voice/note-route.mp3')} volume={0.95} /></Sequence>
      <Sequence from={F.trackB - 14}><Audio src={staticFile(`previews/${ADD.id}.mp3`)} volume={v => 0.65 * ramp(v, 0, 20) * (1 - ramp(v + F.trackB - 14, 735, 750))} /></Sequence>
    </AbsoluteFill>
  );
};

// Démo 7 : le jeu de groupe. Quatre téléphones, un tour : l'animateur passe la parole, les autres devinent, la playlist du groupe garde la trace.
import React from 'react';
import { AbsoluteFill, Audio, Img, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { ramp, fadeInOut, easeOut } from '../lib/anim';
import { words } from '../ui/Voice';
import { PlaylistPanel, Row } from '../ui/Playlist';
import { useSpectrum, binsAt } from '../lib/audio';
import { Beat } from '../ui/Beat';
import { FONT, C } from '../lib/brand';
const cov = (a: number) => staticFile(`covers/${a}.jpg`), big = (a: number) => staticFile(`covers-big/${a}.jpg`);
const PICK = { id: 65802574, album: 6450874, title: 'Comme des enfants', artist: 'Coeur de pirate', dur: 171 };
const PREV = { id: 3827212511, album: 912937791 };
const P = [{ n: 'Léa', c: '#FF673D' }, { n: 'Inès', c: C.purple }, { n: 'Sam', c: '#96F9F3' }, { n: 'Nico', c: '#FCFF60' }];
const F = { h1: 16, pick: 150, tap: 236, show: 240, choices: 262, rec: 336, ines: 344, reveal: 466, add: 476, h2: 494, bars: 522, sam: 600 };
const H1 = words("Inès, à toi. Un titre de l'été de tes seize ans. Les autres, devinez pourquoi.", F.h1 + 4, 4.6);
const IN = words("Mon premier slow, au camping, avec un garçon qui s'appelait Hugo.", F.ines + 4, 4.4);
const H2 = words('Léa et Nico ont trouvé. Sam, à toi, tu as le moins parlé ce soir.', F.h2 + 4, 4.6);
const CHOICES = ['Un premier amour', 'Un voyage', 'Le bac'];
const GUESS: Record<number, [number, number]> = { 0: [0, 292], 2: [1, 318], 3: [0, 306] };
const CH0 = 470;
const PW = 310, PH = 830, PT = 165, PX = (i: number) => 60 + i * (PW + 34);
const Tap: React.FC<{ x: number; y: number; f: number; at: number }> = ({ x, y, f, at }) => { const k = ramp(f, at - 2, at + 14); if (f < at - 2 || f > at + 16) return null; return <div style={{ position: 'absolute', left: x - 30, top: y - 30, width: 60, height: 60, borderRadius: 30, border: '3px solid #fff', opacity: 1 - k, transform: `scale(${0.6 + 0.8 * k})`, zIndex: 20 }} />; };
const Pill: React.FC<{ text: string; state?: 'idle' | 'mine' | 'good' | 'bad' }> = ({ text, state = 'idle' }) => (
  <div style={{ height: 52, borderRadius: 16, display: 'flex', alignItems: 'center', padding: '0 16px', fontFamily: FONT.ui, fontWeight: 700, fontSize: 19, color: state === 'good' ? '#000' : '#fff', background: state === 'good' ? '#7CF29A' : state === 'mine' ? C.purple : state === 'bad' ? 'rgba(255,61,61,0.35)' : 'rgba(255,255,255,0.09)', marginBottom: 10 }}>{text}{state === 'good' ? '  ✓' : ''}</div>
);
export const Demo7: React.FC = () => {
  const f = useCurrentFrame();
  const spP = useSpectrum(`previews/${PICK.id}.mp3`), sp0 = useSpectrum(`previews/${PREV.id}.mp3`);
  const music = f >= F.show ? binsAt(spP, f - F.show + 30 * 3) : binsAt(sp0, f + 30 * 20);
  const bins = music.bins;
  const hostWs = f < F.rec ? H1 : H2; const speaking = (ws: typeof H1, f0: number, len: number) => f >= f0 && f < f0 + len;
  const hostOn = speaking(H1, F.h1, 176) || speaking(H2, F.h2, 146);
  const hostA = Math.max(fadeInOut(f, F.h1 - 6, F.h1 + 4, F.h1 + 176, F.h1 + 190), fadeInOut(f, F.h2 - 6, F.h2 + 4, F.h2 + 146, F.h2 + 160));
  const scores = [3 + (f >= F.reveal + 10 ? 1 : 0), 4, 2, 2 + (f >= F.reveal + 10 ? 1 : 0)];
  const typed = 'coeur de pi'.slice(0, Math.max(0, Math.min(11, Math.floor((f - F.pick - 10) / 3))));
  const phone = (i: number) => {
    const p = P[i]; const me = i === 1; const sam = i === 2 && f >= F.sam;
    const myTurn = (me && f >= 30 && f < F.reveal + 40) || sam;
    let body: React.ReactNode;
    if (f < 30) body = <div style={{ textAlign: 'center', marginTop: 120 }}><div style={{ fontFamily: FONT.small, fontSize: 17, color: C.purple300, letterSpacing: 1.3, textTransform: 'uppercase' }}>Partie en cours</div><div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 40, color: '#fff', marginTop: 8 }}>Soirée chez Inès</div><div style={{ fontFamily: FONT.ui, fontSize: 18, color: C.mute, marginTop: 10 }}>Tour 6 · 4 joueurs</div></div>;
    else if (sam) body = <div style={{ marginTop: 60, textAlign: 'center' }}><div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 64, color: '#000', background: p.c, borderRadius: 24, padding: '20px 0', transform: `scale(${0.9 + 0.1 * ramp(f, F.sam, F.sam + 10, easeOut)})` }}>À toi</div><div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 22, color: '#fff', marginTop: 22, lineHeight: 1.3 }}>Un titre que tu n'oses jamais mettre en soirée</div></div>;
    else if (f < F.show) {
      if (me) body = f < F.pick ? <div style={{ marginTop: 40 }}><div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 64, color: '#fff', background: p.c, borderRadius: 24, padding: '18px 0', textAlign: 'center', transform: `scale(${0.9 + 0.1 * ramp(f, 30, 40, easeOut)})` }}>À toi</div><div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 24, color: '#fff', marginTop: 24, lineHeight: 1.3 }}>Un titre de l'été de tes 16 ans</div><div style={{ fontFamily: FONT.ui, fontSize: 18, color: C.mute, marginTop: 10 }}>Les autres devinent pourquoi</div></div>
        : <div style={{ marginTop: 16 }}><div style={{ height: 50, borderRadius: 14, background: 'rgba(255,255,255,0.1)', display: 'flex', alignItems: 'center', padding: '0 14px', fontFamily: FONT.ui, fontWeight: 700, fontSize: 20, color: '#fff' }}>{typed}<span style={{ borderLeft: `2px solid ${C.purple}`, height: 22, marginLeft: 2 }} /></div>
          {f > F.pick + 30 && [PICK, { album: 0, title: 'Francis', artist: 'Coeur de pirate' }, { album: 0, title: 'Ensemble', artist: 'Coeur de pirate' }].map((t, k) => <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12, padding: 6, borderRadius: 12, background: k === 0 && f >= F.tap - 4 ? 'rgba(162,56,255,0.35)' : 'transparent', opacity: ramp(f, F.pick + 30 + k * 4, F.pick + 40 + k * 4) }}>
            {t.album ? <Img src={cov(t.album)} style={{ width: 50, height: 50, borderRadius: 8 }} /> : <div style={{ width: 50, height: 50, borderRadius: 8, background: 'rgba(255,255,255,0.12)' }} />}
            <div><div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 18, color: '#fff' }}>{t.title}</div><div style={{ fontFamily: FONT.ui, fontSize: 15, color: C.mute }}>{t.artist}</div></div></div>)}</div>;
      else body = <div style={{ marginTop: 70, textAlign: 'center' }}><div style={{ width: 120, height: 120, borderRadius: 60, margin: '0 auto', background: P[1].c, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT.title, fontWeight: 800, fontSize: 56, color: '#fff', boxShadow: `0 0 0 ${8 + 6 * Math.abs(Math.sin(f * 0.12))}px rgba(162,56,255,0.3)` }}>I</div><div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 22, color: '#fff', marginTop: 26 }}>Inès choisit un titre…</div><div style={{ fontFamily: FONT.ui, fontSize: 18, color: C.mute, marginTop: 10, lineHeight: 1.3 }}>« Un titre de l'été de tes 16 ans »</div></div>;
    } else {
      const coverA = ramp(f, F.show, F.show + 12, easeOut);
      const head = <div style={{ textAlign: 'center', opacity: coverA, transform: `scale(${0.9 + 0.1 * coverA})` }}><Img src={big(PICK.album)} style={{ width: 210, height: 210, borderRadius: 18, boxShadow: '0 16px 40px rgba(0,0,0,0.6)' }} /><div style={{ fontFamily: FONT.ui, fontWeight: 800, fontSize: 23, color: '#fff', marginTop: 12 }}>{PICK.title}</div><div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 4 }}><span style={{ fontFamily: FONT.ui, fontSize: 17, color: C.mute }}>{PICK.artist}</span><Beat bins={bins.slice(0, 5)} h={18} w={4} gap={3} /></div></div>;
      if (me) body = <div style={{ marginTop: 16 }}>{head}
        {f < F.rec ? <div style={{ fontFamily: FONT.ui, fontSize: 19, color: C.mute, marginTop: 30, textAlign: 'center' }}>Les autres devinent…<div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 44, color: '#fff', marginTop: 8 }}>{Object.values(GUESS).filter(([, t]) => f >= t).length} / 3</div></div>
          : f < F.reveal ? <div style={{ textAlign: 'center', marginTop: 34 }}><div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 21, color: '#fff' }}>Dis-leur pourquoi</div><div style={{ width: 84, height: 84, borderRadius: 42, margin: '16px auto 0', background: '#FF3D3D', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: `0 0 0 ${8 + 7 * Math.abs(Math.sin(f * 0.25))}px rgba(255,61,61,0.3)` }}><svg width="30" height="40" viewBox="0 0 24 30"><rect x="6" y="1" width="12" height="19" rx="6" fill="#fff" /><path d="M2 14 a10 10 0 0 0 20 0 M12 24 v5" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" /></svg></div><div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 20, color: '#fff', marginTop: 22, lineHeight: 1.3, textAlign: 'left' }}>{IN.map((w, k) => <span key={k} style={{ opacity: f >= w.f ? 1 : 0 }}>{w.w} </span>)}</div></div>
          : <div style={{ textAlign: 'center', marginTop: 30, fontFamily: FONT.title, fontWeight: 800, fontSize: 40, color: '#fff' }}>2 sur 3<div style={{ fontFamily: FONT.ui, fontWeight: 500, fontSize: 19, color: C.mute }}>ont trouvé</div></div>}</div>;
      else { const [g, gt] = GUESS[i]; const picked = f >= gt; const rev = f >= F.reveal;
        body = <div style={{ marginTop: 16 }}>{head}<div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 19, color: '#fff', margin: '24px 0 12px', whiteSpace: 'nowrap', opacity: ramp(f, F.choices, F.choices + 8) }}>Pourquoi Inès l'a choisi ?</div>
          {CHOICES.map((c, k) => <div key={k} style={{ opacity: ramp(f, F.choices + k * 4, F.choices + 8 + k * 4) }}><Pill text={c} state={rev ? (k === 0 ? 'good' : picked && g === k ? 'bad' : 'idle') : picked && g === k ? 'mine' : 'idle'} /></div>)}
          {rev && <div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 30, color: g === 0 ? '#7CF29A' : C.mute, textAlign: 'center', marginTop: 4, opacity: ramp(f, F.reveal + 4, F.reveal + 12) }}>{g === 0 ? '+1 point' : 'Raté'}</div>}</div>; }
    }
    const tapAt = me ? (f > F.tap - 10 && f < F.tap + 20 ? [PX(i) + 70, PT + 110 + 50 + 12 + 31] : null) : GUESS[i] ? [PX(i) + 130, PT + CH0 + GUESS[i][0] * 62 + 26] : null;
    return <React.Fragment key={i}>
      <div style={{ position: 'absolute', left: PX(i), top: PT, width: PW, height: PH, borderRadius: 44, background: '#0E0C12', border: `3px solid ${myTurn ? p.c : 'rgba(255,255,255,0.12)'}`, boxShadow: myTurn ? `0 0 50px ${p.c}55` : '0 30px 60px rgba(0,0,0,0.5)', padding: '18px 20px', overflow: 'hidden' }}>
        <div style={{ width: 90, height: 24, borderRadius: 12, background: '#000', margin: '0 auto 14px' }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><div style={{ width: 38, height: 38, borderRadius: 19, background: p.c, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT.title, fontWeight: 800, fontSize: 20, color: i === 1 ? '#fff' : '#000' }}>{p.n[0]}</div><div style={{ flex: 1, fontFamily: FONT.ui, fontWeight: 700, fontSize: 21, color: '#fff' }}>{p.n}</div><div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 26, color: p.c }}>{scores[i]} pts</div></div>
        {body}
      </div>
      {tapAt && <Tap x={tapAt[0]} y={tapAt[1]} f={f} at={me ? F.tap : GUESS[i][1]} />}
    </React.Fragment>;
  };
  // playlist du groupe
  const base: Row[] = [
    { title: 'What You Want', artist: 'Angèle', cover: cov(912937791), dur: 188, a: 1, tag: 'Léa' },
    { title: 'Nightcall', artist: 'Kavinsky', cover: cov(642656871), dur: 179, a: 1, tag: 'Nico' },
    { title: 'La grenade', artist: 'Clara Luciani', cover: cov(83960432), dur: 194, a: 1, tag: 'Sam' },
    { title: 'Ce qu’on devient', artist: 'Feu! Chatterton', cover: cov(993625741), dur: 229, a: 1, tag: 'Inès' },
  ];
  const rows: Row[] = [...base, { title: PICK.title, artist: PICK.artist, cover: cov(PICK.album), dur: PICK.dur, a: Math.max(0, ramp(f, F.add, F.add + 14, easeOut)), tag: 'Inès · note 0:04', flash: 1 - ramp(f, F.add + 10, F.add + 50) }];
  if (f < F.show) rows[0].playing = true; else if (f >= F.add) rows[4].playing = true;
  const talk = [['Léa', 34, P[0].c], ['Inès', 31, P[1].c], ['Nico', 24, P[3].c], ['Sam', 11, P[2].c]] as const;
  const barsA = ramp(f, F.bars, F.bars + 20, easeOut);
  return (
    <AbsoluteFill style={{ background: `radial-gradient(1400px 800px at 40% 30%, #22093f 0%, ${C.bg} 65%)` }}>
      {/* animateur */}
      <div style={{ position: 'absolute', left: 60, top: 40, width: 1342, height: 92, borderRadius: 999, background: 'rgba(14,12,18,0.9)', border: `2px solid ${hostOn ? C.purple : 'rgba(255,255,255,0.08)'}`, display: 'flex', alignItems: 'center', gap: 18, padding: '0 28px' }}>
        <Img src={staticFile('brand/logo-coeur-violet.png')} style={{ width: 46, height: 46, objectFit: 'contain' }} />
        <div style={{ fontFamily: FONT.small, fontSize: 18, color: C.purple300, letterSpacing: 1.3, textTransform: 'uppercase', width: 130 }}>Animateur</div>
        <div style={{ flex: 1, fontFamily: FONT.ui, fontWeight: 700, fontSize: 25, color: '#fff', lineHeight: 1.15, opacity: hostA > 0 ? 1 : 0.4 }}>{hostA > 0 ? hostWs.map((w, k) => <span key={k} style={{ opacity: 0.25 + 0.75 * ramp(f, w.f, w.f + 4) }}>{w.w} </span>) : 'Tour 6'}</div>
      </div>
      {[0, 1, 2, 3].map(phone)}
      <PlaylistPanel x={0} width={450} top={40} bottom={28} title="Playlist du groupe" subtitle="Soirée chez Inès" rows={rows} bins={bins} />
      <div style={{ position: 'absolute', right: 58, width: 390, top: 760, zIndex: 40, opacity: barsA }}>
        <div style={{ fontFamily: FONT.small, fontSize: 17, color: 'rgba(255,255,255,0.55)', letterSpacing: 1.3, textTransform: 'uppercase', marginBottom: 12 }}>Temps de parole ce soir</div>
        {talk.map(([n, v, c], k) => <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}><div style={{ width: 54, fontFamily: FONT.ui, fontWeight: 700, fontSize: 18, color: n === 'Sam' && f >= F.sam ? c : '#fff' }}>{n}</div><div style={{ flex: 1, height: 14, borderRadius: 7, background: 'rgba(255,255,255,0.08)' }}><div style={{ width: `${v * 2.4 * barsA}%`, height: 14, borderRadius: 7, background: c }} /></div><div style={{ width: 44, fontFamily: FONT.ui, fontSize: 17, color: C.mute, textAlign: 'right' }}>{v} %</div></div>)}
      </div>
      <Sequence durationInFrames={F.show + 10}><Audio src={staticFile(`previews/${PREV.id}.mp3`)} startFrom={30 * 20} volume={v => 0.7 * (1 - 0.7 * fadeInOut(v, F.h1 - 6, F.h1 + 4, F.h1 + 176, F.h1 + 186)) * (1 - ramp(v, F.show - 20, F.show + 6))} /></Sequence>
      <Sequence from={F.show - 4}><Audio src={staticFile(`previews/${PICK.id}.mp3`)} startFrom={30 * 3} volume={v => { const g = v + F.show - 4; return 0.8 * ramp(g, F.show - 4, F.show + 12) * (1 - 0.72 * Math.max(fadeInOut(g, F.ines - 8, F.ines, F.ines + 118, F.ines + 128), fadeInOut(g, F.h2 - 8, F.h2, F.h2 + 144, F.h2 + 154))) * (1 - ramp(g, 645, 660)); }} /></Sequence>
      <Sequence from={F.h1} durationInFrames={180}><Audio src={staticFile('voice/jeu-host1.mp3')} volume={0.95} /></Sequence>
      <Sequence from={F.ines} durationInFrames={122}><Audio src={staticFile('voice/jeu-ines.mp3')} volume={0.95} /></Sequence>
      <Sequence from={F.h2} durationInFrames={150}><Audio src={staticFile('voice/jeu-host2.mp3')} volume={0.95} /></Sequence>
    </AbsoluteFill>
  );
};

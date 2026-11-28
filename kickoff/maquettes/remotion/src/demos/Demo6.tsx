// Démo 6 : l'alchimie. Deux pochettes fusionnent, une troisième se retire, un mot s'ajoute. Classements = embeddings CLAP des extraits.
import React from 'react';
import { AbsoluteFill, Audio, Img, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { ramp, fadeInOut, easeOut, ease } from '../lib/anim';
import { keyAt } from '../lib/track';
import { Cursor } from '../ui/Cursor';
import { TopBar } from '../ui/TopBar';
import { Caption } from '../ui/Caption';
import { PlaylistPanel, Row } from '../ui/Playlist';
import { useSpectrum, binsAt } from '../lib/audio';
import { FONT, C } from '../lib/brand';
import D6 from '../../public/data/demo6.json';
type T = { id: number; title: string; artist: string; album: number; dur?: number; shareA?: number; brass?: number };
const D = D6 as unknown as { A: T; B: T; C: T; shelf: T[]; r1: T[]; r2: T[]; r3: T[] };
const small = (a: number) => staticFile(`covers/${a}.jpg`), big = (a: number) => staticFile(`covers-big/${a}.jpg`);
const F = { dropA: 58, dropB: 112, fuse: 120, fused: 160, r1: 158, dropC: 268, r2: 276, click: 392, type: 400, enter: 446, r3: 458 };
const SH = (i: number): [number, number] => [150 + i * 140, 250];
const CX = 560, CY = 578, SL: [number, number] = [CX - 140, CY], SR: [number, number] = [CX + 140, CY], MS: [number, number] = [220, 952];
const word = 'cuivres';
const tagOf = (t: T, mode: number) => mode === 3 ? ((t.brass ?? 0) > 1.5 ? 'cuivres ++' : (t.brass ?? 0) > 0.3 ? 'cuivres +' : 'groove') : `${Math.round((t.shareA ?? 0.5) * 100)} % Daft Punk`;
export const Demo6: React.FC = () => {
  const f = useCurrentFrame();
  const spA = useSpectrum(`previews/${D.A.id}.mp3`), spB = useSpectrum(`previews/${D.B.id}.mp3`), s1 = useSpectrum(`previews/${D.r1[0].id}.mp3`), s2 = useSpectrum(`previews/${D.r2[0].id}.mp3`), s3 = useSpectrum(`previews/${D.r3[0].id}.mp3`);
  const cur = keyAt([{ f: 0, x: 900, y: 420 }, { f: 18, x: SH(0)[0], y: SH(0)[1] }, { f: 26, x: SH(0)[0], y: SH(0)[1] }, { f: F.dropA - 2, x: SL[0], y: SL[1] }, { f: F.dropA + 6, x: SL[0], y: SL[1] },
    { f: 76, x: SH(1)[0], y: SH(1)[1] }, { f: 82, x: SH(1)[0], y: SH(1)[1] }, { f: F.dropB - 2, x: SR[0], y: SR[1] }, { f: F.dropB + 20, x: SR[0] + 40, y: SR[1] + 60 },
    { f: 222, x: SH(2)[0], y: SH(2)[1] }, { f: 230, x: SH(2)[0], y: SH(2)[1] }, { f: F.dropC - 2, x: MS[0], y: MS[1] }, { f: F.dropC + 20, x: MS[0] + 30, y: MS[1] - 20 },
    { f: F.click - 2, x: 560, y: MS[1] }, { f: F.enter + 10, x: 560, y: MS[1] }, { f: 560, x: 1500, y: 300 }, { f: 660, x: 1510, y: 305 }], f);
  const press = Math.max(fadeInOut(f, 23, 26, F.dropA - 2, F.dropA + 1), fadeInOut(f, 79, 82, F.dropB - 2, F.dropB + 1), fadeInOut(f, 227, 230, F.dropC - 2, F.dropC + 1), fadeInOut(f, F.click - 3, F.click, F.click + 2, F.click + 6));
  const fuse = ramp(f, F.fuse, F.fused, ease);
  const minus = ramp(f, F.dropC, F.dropC + 14, easeOut);
  const wordA = ramp(f, F.enter, F.enter + 26, ease);
  // pochette en cours de glisser
  const dragged = (k: number, t0: number, t1: number) => f >= t0 && f < t1;
  const coverPos = (k: number, t0: number, t1: number, dst: [number, number]): [number, number] => f < t0 ? SH(k) : f < t1 ? [cur[0], cur[1]] : dst;
  const pA = coverPos(0, 26, F.dropA, SL), pB = coverPos(1, 82, F.dropB, SR), pC = coverPos(2, 230, F.dropC, MS);
  // lecture : A au dépôt, B ensuite, puis le premier résultat de chaque recomposition
  const playing = f >= F.r3 + 4 ? 3 : f >= F.r2 + 2 ? 2 : f >= F.r1 + 2 ? 1 : f >= F.dropB ? -2 : f >= 26 ? -1 : 0;
  const sp = playing === 3 ? binsAt(s3, f - F.r3 - 4) : playing === 2 ? binsAt(s2, f - F.r2 - 2) : playing === 1 ? binsAt(s1, f - F.r1 - 2) : playing === -2 ? binsAt(spB, f - F.dropB + 30 * 10) : playing === -1 ? binsAt(spA, f - 26 + 30 * 6) : { bins: [0, 0, 0, 0, 0, 0], amp: 0 };
  // file : r1 → r2 → r3, ligne par ligne
  const swap = (prev: T[] | null, next: T[], at: number, mode: number, i: number): Row => { const S = at + i * 9; const n = next[i];
    if (f < S && prev) { const o = prev[i]; return { title: o.title, artist: o.artist, cover: small(o.album), dur: o.dur ?? 200, a: Math.max(0.001, 1 - ramp(f, S - 6, S)), tag: tagOf(o, mode - 1) }; }
    return { title: n.title, artist: n.artist, cover: small(n.album), dur: n.dur ?? 200, a: Math.max(prev ? 0.001 : 0, ramp(f, S, S + 12, easeOut)), tag: tagOf(n, mode), flash: prev ? 1 - ramp(f, S + 6, S + 30) : 0 }; };
  const rows: Row[] = f < F.r1 ? [] : D.r1.map((_, i) => f >= F.r3 ? swap(D.r2, D.r3, F.r3, 3, i) : f >= F.r2 ? swap(D.r1, D.r2, F.r2, 2, i) : swap(null, D.r1, F.r1, 1, i));
  if (rows[0] && playing > 0) rows[0].playing = true;
  const recipe = f >= F.r3 ? 'Daft Punk + Stevie − Moby + cuivres' : f >= F.r2 ? 'Daft Punk + Stevie Wonder − Moby' : 'Daft Punk + Stevie Wonder';
  const typed = word.slice(0, Math.max(0, Math.min(word.length, Math.floor((f - F.type) / 4.5))));
  const amp = sp.amp, bins = sp.bins;
  const rot = f * 0.6;
  return (
    <AbsoluteFill style={{ background: `radial-gradient(900px 700px at ${CX}px ${CY}px, #2a0b4d 0%, ${C.bg} 70%)` }}>
      <TopBar tabs={['Accueil', 'Carte', 'Alchimie', 'Bibliothèque']} tab="Alchimie" />
      {/* étagère */}
      <div style={{ position: 'absolute', left: 90, top: 128, fontFamily: FONT.small, fontSize: 19, color: 'rgba(255,255,255,0.55)', letterSpacing: 1.4, textTransform: 'uppercase' }}>Récemment écoutés</div>
      {D.shelf.map((t, k) => { const [x, y] = SH(k); const taken = (k === 0 && f >= 26) || (k === 1 && f >= 82) || (k === 2 && f >= 230); return <div key={k} style={{ position: 'absolute', left: x - 58, top: y - 58, width: 116, height: 116, borderRadius: 14, border: taken ? '2px dashed rgba(255,255,255,0.18)' : 'none' }}>{!taken && <Img src={small(t.album)} style={{ width: 116, height: 116, borderRadius: 14 }} />}</div>; })}
      {/* creuset */}
      <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0 }}>
        <circle cx={CX} cy={CY} r={250} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={2} strokeDasharray="4 10" transform={`rotate(${rot} ${CX} ${CY})`} />
        {fuse > 0 && Array.from({ length: 48 }, (_, k) => { const ang = (k / 48) * Math.PI * 2 + rot * 0.01; const v = bins[k % bins.length] ?? 0; const r0 = 196, r1 = r0 + 10 + 46 * v * fuse; return <line key={k} x1={CX + Math.cos(ang) * r0} y1={CY + Math.sin(ang) * r0} x2={CX + Math.cos(ang) * r1} y2={CY + Math.sin(ang) * r1} stroke={k % 2 ? C.purple : C.purple300} strokeWidth={7} strokeLinecap="round" opacity={0.9 * fuse} />; })}
        {fuse < 1 && <text x={CX} y={CY + 6} textAnchor="middle" fill="rgba(255,255,255,0.4)" opacity={1 - fuse} style={{ font: `800 60px ${FONT.title}` }}>+</text>}
        {minus > 0 && <path d={`M${MS[0] + 70} ${MS[1] - 40} Q ${CX - 260} ${CY + 210} ${CX - 150} ${CY + 130}`} stroke="#FF3D3D" strokeWidth={3} strokeDasharray="6 8" fill="none" opacity={0.8 * minus} strokeDashoffset={-f} />}
      </svg>
      {/* emplacements vides */}
      {fuse < 1 && [SL, SR].map(([x, y], k) => <div key={k} style={{ position: 'absolute', left: x - 95, top: y - 95, width: 190, height: 190, borderRadius: 24, border: '2px dashed rgba(255,255,255,0.22)', opacity: 1 - fuse }} />)}
      {/* disque fusionné : les deux pochettes coupées par une diagonale qui tourne */}
      {fuse > 0 && <div style={{ position: 'absolute', left: CX - 180, top: CY - 180, width: 360, height: 360, borderRadius: 180, overflow: 'hidden', opacity: fuse, transform: `scale(${(0.7 + 0.3 * fuse) * (1 + 0.04 * amp)}) rotate(${rot * 0.3}deg)`, boxShadow: `0 0 ${60 + 40 * amp}px rgba(162,56,255,0.55)` }}>
        <Img src={big(D.A.album)} style={{ position: 'absolute', width: 360, height: 360, clipPath: 'polygon(0 0, 100% 0, 0 100%)' }} />
        <Img src={big(D.B.album)} style={{ position: 'absolute', width: 360, height: 360, clipPath: 'polygon(100% 0, 100% 100%, 0 100%)' }} />
        <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(135deg, transparent 47%, rgba(255,255,255,0.9) 50%, transparent 53%)` }} />
        {minus > 0 && <div style={{ position: 'absolute', inset: 0, background: `rgba(255,61,61,${0.18 * fadeInOut(f, F.dropC, F.dropC + 6, F.dropC + 10, F.dropC + 40)})` }} />}
        {wordA > 0 && <div style={{ position: 'absolute', inset: 0, background: `radial-gradient(circle, rgba(252,255,96,${0.35 * fadeInOut(f, F.enter + 20, F.enter + 28, F.enter + 34, F.enter + 70)}) 0%, transparent 70%)` }} />}
      </div>}
      {/* pochettes A et B : glissées, puis aspirées vers le centre */}
      {[[D.A, pA, 26, F.dropA], [D.B, pB, 82, F.dropB]].map(([t, p, t0, t1], k) => { const tt = t as T; const [x0, y0] = p as [number, number]; const x = x0 + (CX - x0) * fuse, y = y0 + (CY - y0) * fuse; const a = 1 - ramp(f, F.fuse + 20, F.fused); if (a <= 0 || f < (t0 as number)) return null; const dr = dragged(k, t0 as number, t1 as number);
        return <Img key={k} src={big(tt.album)} style={{ position: 'absolute', left: x - 90, top: y - 90, width: 180, height: 180, borderRadius: 22, opacity: a, transform: `scale(${dr ? 1.08 : 1 - 0.3 * fuse}) rotate(${dr ? -4 : fuse * (k ? 40 : -40)}deg)`, boxShadow: dr ? '0 30px 60px rgba(0,0,0,0.7)' : '0 16px 40px rgba(0,0,0,0.5)', zIndex: dr ? 50 : 10 }} />; })}
      {/* noms sous le creuset */}
      <div style={{ position: 'absolute', left: CX - 400, width: 800, top: CY + 262, textAlign: 'center', fontFamily: FONT.title, fontWeight: 800, fontSize: 38, color: '#fff', opacity: ramp(f, F.dropA, F.dropA + 10) }}>
        {f < F.dropB ? D.A.artist : recipe}
      </div>
      {/* emplacement « moins » et champ « mot » */}
      <div style={{ position: 'absolute', left: MS[0] - 70, top: MS[1] - 70, width: 140, height: 140, borderRadius: 20, border: `2px dashed ${minus > 0 ? '#FF3D3D' : 'rgba(255,255,255,0.22)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT.title, fontWeight: 800, fontSize: 30, color: 'rgba(255,255,255,0.45)', opacity: ramp(f, F.fused, F.fused + 14) }}>{minus <= 0 && '− moins'}</div>
      {f >= 230 && <div style={{ position: 'absolute', left: pC[0] - 66, top: pC[1] - 66, zIndex: 50 }}>
        <Img src={small(D.C.album)} style={{ width: 132, height: 132, borderRadius: 16, filter: `grayscale(${minus}) brightness(${1 - 0.4 * minus})`, boxShadow: '0 20px 40px rgba(0,0,0,0.6)', transform: `scale(${f < F.dropC ? 1.08 : 1})` }} />
        {minus > 0 && <div style={{ position: 'absolute', right: -14, top: -14, width: 44, height: 44, borderRadius: 22, background: '#FF3D3D', color: '#fff', fontFamily: FONT.title, fontWeight: 800, fontSize: 40, lineHeight: '40px', textAlign: 'center', transform: `scale(${minus})` }}>−</div>}
        {minus > 0 && <div style={{ position: 'absolute', left: 0, width: 132, top: 140, textAlign: 'center', fontFamily: FONT.ui, fontWeight: 700, fontSize: 18, color: '#FF9999' }}>{D.C.artist}</div>}
      </div>}
      <div style={{ position: 'absolute', left: 330, top: MS[1] - 36, width: 490, height: 72, borderRadius: 999, background: f >= F.click ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.06)', border: `2px solid ${f >= F.click && f < F.enter ? C.purple : 'transparent'}`, display: 'flex', alignItems: 'center', padding: '0 26px', gap: 14, opacity: ramp(f, F.fused, F.fused + 14) }}>
        <span style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 34, color: C.acid }}>+</span>
        {f >= F.enter ? <span style={{ fontFamily: FONT.ui, fontWeight: 500, fontSize: 24, color: 'rgba(255,255,255,0.45)' }}>un autre mot</span>
          : typed ? <span style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 26, color: '#fff' }}>{typed}<span style={{ borderLeft: `2px solid ${C.purple}`, marginLeft: 2 }} /></span>
          : <span style={{ fontFamily: FONT.ui, fontWeight: 500, fontSize: 24, color: 'rgba(255,255,255,0.45)' }}>un mot : cuivres, voix, piano…</span>}
      </div>
      {/* le mot part dans le creuset puis reste en étiquette */}
      {f >= F.enter && (() => { const k = wordA; const x = 430 + (CX + 150 - 430) * k, y = MS[1] + (CY - 230 - MS[1]) * k - Math.sin(k * Math.PI) * 120; return <div style={{ position: 'absolute', left: x, top: y - 24, fontFamily: FONT.ui, fontWeight: 800, fontSize: 26, color: '#000', background: C.acid, borderRadius: 999, padding: '8px 20px', zIndex: 55, transform: `rotate(${(1 - k) * -8}deg)` }}>+ {word}</div>; })()}
      <PlaylistPanel x={0} width={760} title={f < F.r1 ? 'Le résultat apparaît ici' : 'Ton mélange'} subtitle="Alchimie · 6 titres" rows={rows} bins={bins} />
      <Cursor x={cur[0]} y={cur[1]} press={press} />
      <Caption text="Glisser deux pochettes dans le creuset" a={fadeInOut(f, 14, 26, F.dropB, F.dropB + 14)} />
      <Caption text="Retirer ce qu'on ne veut pas" a={fadeInOut(f, 216, 228, F.dropC + 4, F.dropC + 18)} />
      <Caption text="Ajouter un mot" a={fadeInOut(f, F.click - 10, F.click, F.enter, F.enter + 14)} />
      <Sequence from={26} durationInFrames={F.dropB + 20 - 26}><Audio src={staticFile(`previews/${D.A.id}.mp3`)} startFrom={30 * 6} volume={v => 0.8 * ramp(v, 0, 10) * (1 - ramp(v + 26, F.dropB - 4, F.dropB + 16))} /></Sequence>
      <Sequence from={F.dropB} durationInFrames={F.r1 + 24 - F.dropB}><Audio src={staticFile(`previews/${D.B.id}.mp3`)} startFrom={30 * 10} volume={v => 0.8 * ramp(v, 0, 8) * (1 - ramp(v + F.dropB, F.r1 - 2, F.r1 + 20))} /></Sequence>
      <Sequence from={F.r1} durationInFrames={F.r2 + 26 - F.r1}><Audio src={staticFile(`previews/${D.r1[0].id}.mp3`)} startFrom={30 * 4} volume={v => 0.85 * ramp(v, 0, 16) * (1 - ramp(v + F.r1, F.r2, F.r2 + 22))} /></Sequence>
      <Sequence from={F.r2} durationInFrames={F.r3 + 26 - F.r2}><Audio src={staticFile(`previews/${D.r2[0].id}.mp3`)} startFrom={30 * 4} volume={v => 0.85 * ramp(v, 0, 16) * (1 - ramp(v + F.r2, F.r3, F.r3 + 22))} /></Sequence>
      <Sequence from={F.r3}><Audio src={staticFile(`previews/${D.r3[0].id}.mp3`)} startFrom={30 * 2} volume={v => 0.85 * ramp(v, 0, 16) * (1 - ramp(v + F.r3, 645, 660))} /></Sequence>
    </AbsoluteFill>
  );
};

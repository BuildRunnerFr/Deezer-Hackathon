import React from 'react';
import { Img, staticFile } from 'remotion';
import { FONT, C } from '../lib/brand';
import { ramp } from '../lib/anim';
// Mots horodatés : la phrase s'écrit au rythme de la parole.
export type Word = { w: string; f: number };
export function words(text: string, f0: number, rate = 5.2): Word[] { let t = f0; return text.split(' ').map(w => { const o = { w, f: Math.round(t) }; t += rate + w.length * 0.9; return o; }); }
const hash = (a: number) => { const s = Math.sin(a * 127.1) * 43758.5453; return s - Math.floor(s); };
// Forme d'onde de la voix : barres « beat », enveloppe nulle hors parole.
export const VoiceBar: React.FC<{ f: number; ws: Word[]; a: number; listening?: boolean; width?: number; label?: string; cx?: number }> = ({ f, ws, a, listening = true, width = 760, label = 'Je t’écoute', cx = 960 }) => {
  if (a <= 0) return null;
  const end = ws[ws.length - 1].f + 14; const speaking = f >= ws[0].f - 2 && f <= end;
  const n = 38;
  return (
    <div style={{ position: 'absolute', left: cx - width / 2, bottom: 60, transform: `translateY(${(1 - a) * 30}px)`, opacity: a, width, zIndex: 55 }}>
      <div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 54, lineHeight: 1.05, color: '#fff', textAlign: 'center', marginBottom: 22, textShadow: '0 4px 30px rgba(0,0,0,0.9)' }}>
        {ws.map((w, i) => <span key={i} style={{ opacity: ramp(f, w.f, w.f + 5), color: f > end + 6 ? '#fff' : f >= w.f && f < w.f + 8 ? C.purple300 : '#fff' }}>{w.w} </span>)}
      </div>
      <div style={{ margin: '0 auto', display: 'flex', alignItems: 'center', gap: 18, background: 'rgba(0,0,0,0.85)', borderRadius: 999, padding: '14px 28px 14px 14px', width: 'fit-content', boxShadow: '0 0 0 2px rgba(162,56,255,0.6), 0 20px 60px rgba(0,0,0,0.6)' }}>
        <div style={{ width: 58, height: 58, borderRadius: 29, background: listening ? C.purple : '#333', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: listening ? `0 0 0 ${6 + 6 * Math.abs(Math.sin(f * 0.2))}px rgba(162,56,255,0.25)` : 'none' }}>
          <svg width="24" height="30" viewBox="0 0 24 30"><rect x="6" y="1" width="12" height="19" rx="6" fill="#fff" /><path d="M2 14 a10 10 0 0 0 20 0 M12 24 v5" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" /></svg>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, height: 50 }}>
          {Array.from({ length: n }, (_, k) => { const env = speaking ? 0.35 + 0.65 * Math.abs(Math.sin(f * 0.33 + k * 0.5)) * hash(Math.floor(f / 2) * 13 + k) : 0.06; const mid = 1 - Math.abs(k - n / 2) / (n / 2) * 0.6; return <div key={k} style={{ width: 6, height: Math.max(6, 48 * env * mid), borderRadius: 6, background: k % 2 ? C.purple300 : C.purple }} />; })}
        </div>
        <div style={{ fontFamily: FONT.small, fontSize: 21, color: C.mute, marginLeft: 8, whiteSpace: 'nowrap' }}>{label}</div>
      </div>
    </div>
  );
};
// Réponse courte de l'appli (texte, avec le cœur Deezer).
export const AppReply: React.FC<{ text: string; a: number; top?: number; left?: number }> = ({ text, a, top = 150, left = 44 }) => a <= 0 ? null : (
  <div style={{ position: 'absolute', top, left, opacity: a, transform: `translateY(${(1 - a) * 12}px)`, display: 'flex', alignItems: 'center', gap: 14, background: 'rgba(0,0,0,0.82)', borderRadius: 22, padding: '14px 24px 14px 16px', zIndex: 45, maxWidth: 660 }}>
    <Img src={staticFile('brand/logo-coeur-violet.png')} style={{ width: 34, height: 34 }} />
    <div style={{ fontFamily: FONT.ui, fontWeight: 500, fontSize: 25, color: '#fff' }}>{text}</div>
  </div>
);
export const Chip: React.FC<{ children: React.ReactNode; a: number; color?: string }> = ({ children, a, color = C.purple }) => a <= 0 ? null : (
  <div style={{ opacity: a, transform: `scale(${0.85 + 0.15 * a})`, fontFamily: FONT.ui, fontWeight: 700, fontSize: 21, color: '#fff', border: `2px solid ${color}`, background: 'rgba(0,0,0,0.75)', padding: '8px 18px', borderRadius: 999, whiteSpace: 'nowrap' }}>{children}</div>
);

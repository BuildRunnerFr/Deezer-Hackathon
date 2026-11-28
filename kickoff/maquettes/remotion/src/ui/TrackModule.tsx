import React from 'react';
import { Img } from 'remotion';
import { FONT, C } from '../lib/brand';
import { Beat } from './Beat';
// Module « expressif » de la charte : capsule noire, bouton lecture violet, titre et artiste.
export const TrackModule: React.FC<{ title: string; artist: string; cover?: string; bins?: number[]; playing?: boolean; scale?: number; style?: React.CSSProperties }> = ({ title, artist, cover, bins = [], playing, scale = 1, style }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 16, background: '#000', borderRadius: 999, padding: '10px 28px 10px 10px', boxShadow: '0 18px 50px rgba(0,0,0,0.6), 0 0 0 1.5px rgba(162,56,255,0.55)', transform: `scale(${scale})`, transformOrigin: 'left center', ...style }}>
    <div style={{ width: 56, height: 56, borderRadius: 28, background: C.purple, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      {playing ? <Beat bins={bins.slice(0, 4)} h={26} w={5} gap={3} color="#fff" /> : <svg width="22" height="24" viewBox="0 0 22 24"><path d="M3 2 L20 12 L3 22 Z" fill="#fff" stroke="#fff" strokeWidth="2" strokeLinejoin="round" /></svg>}
    </div>
    {cover && <Img src={cover} style={{ width: 46, height: 46, borderRadius: 7 }} />}
    <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 24, color: '#fff', whiteSpace: 'nowrap', maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
      <div style={{ fontFamily: FONT.ui, fontWeight: 500, fontSize: 19, color: C.mute, whiteSpace: 'nowrap' }}>{artist}</div>
    </div>
  </div>
);

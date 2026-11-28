import React from 'react';
import { Img, staticFile } from 'remotion';
import { FONT } from '../lib/brand';
export const TopBar: React.FC<{ query?: string; caret?: boolean; right?: React.ReactNode; tab?: string; tabs?: string[] }> = ({ query, caret, right, tab = 'Carte', tabs = ['Accueil', 'Carte', 'Bibliothèque'] }) => (
  <div style={{ position: 'absolute', left: 0, right: 0, top: 0, display: 'flex', alignItems: 'flex-start', paddingTop: 26, paddingLeft: 44, paddingRight: 44, gap: 36, background: 'linear-gradient(rgba(8,7,11,0.97) 40%, rgba(8,7,11,0))', height: 130, zIndex: 40 }}>
    <Img src={staticFile('brand/logo-horizontal-violet-blanc.png')} style={{ height: 34 }} />
    <div style={{ display: 'flex', gap: 8, fontFamily: FONT.ui, fontWeight: 700, fontSize: 20 }}>
      {tabs.map(t => <div key={t} style={{ padding: '9px 18px', borderRadius: 999, color: t === tab ? '#000' : 'rgba(255,255,255,0.7)', background: t === tab ? '#fff' : 'transparent' }}>{t}</div>)}
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: 520, height: 52, borderRadius: 999, background: 'rgba(255,255,255,0.09)', padding: '0 22px', fontFamily: FONT.ui, fontSize: 20, color: query ? '#fff' : 'rgba(255,255,255,0.45)' }}>
      <svg width="20" height="20" viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="6.5" stroke="currentColor" strokeWidth="2.4" fill="none" /><path d="M13.5 13.5 L18 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
      <span>{query || 'Artistes, titres, ambiances'}{caret && <span style={{ borderLeft: '2px solid #A238FF', marginLeft: 2 }} />}</span>
    </div>
    <div style={{ flex: 1 }} />
    {right}
  </div>
);

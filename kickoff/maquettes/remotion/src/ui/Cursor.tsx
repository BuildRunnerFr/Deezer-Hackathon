import React from 'react';
// Pointeur de souris ; `press` 0..1 rétrécit légèrement (clic / glisser).
export const Cursor: React.FC<{ x: number; y: number; press?: number; mode?: 'arrow' | 'pen'; opacity?: number }> = ({ x, y, press = 0, mode = 'arrow', opacity = 1 }) => (
  <div style={{ position: 'absolute', left: x, top: y, transform: `scale(${1 - press * 0.12})`, transformOrigin: '0 0', opacity, filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.6))', zIndex: 50 }}>
    {mode === 'arrow' ? (
      <svg width="34" height="40" viewBox="0 0 34 40" style={{ display: 'block' }}><path d="M2 2 L2 31 L9.5 24.5 L14.5 36 L19.5 34 L14.5 22.5 L25 22.5 Z" fill="#fff" stroke="#000" strokeWidth="2" strokeLinejoin="round" /></svg>
    ) : (
      <svg width="40" height="40" viewBox="0 0 40 40" style={{ display: 'block', transform: 'translate(-6px,-6px)' }}><circle cx="6" cy="6" r="5" fill="#A238FF" stroke="#fff" strokeWidth="2.5" /><path d="M10 10 L30 30" stroke="#fff" strokeWidth="5" strokeLinecap="round" /><path d="M10 10 L30 30" stroke="#000" strokeWidth="1.5" strokeLinecap="round" opacity="0.3" /></svg>
    )}
    {press > 0 && <div style={{ position: 'absolute', left: -18, top: -18, width: 36, height: 36, borderRadius: 18, border: '2px solid rgba(162,56,255,0.9)', opacity: press, transform: `scale(${0.6 + press * 0.6})` }} />}
  </div>
);

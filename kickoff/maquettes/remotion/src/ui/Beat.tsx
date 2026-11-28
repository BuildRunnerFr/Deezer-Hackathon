import React from 'react';
// Ovales verticaux du « beat » Deezer, hauteurs pilotées par le son.
export const Beat: React.FC<{ bins: number[]; h: number; w?: number; gap?: number; color?: string; color2?: string }> = ({ bins, h, w = 6, gap = 4, color = '#A238FF', color2 }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap, height: h }}>
    {bins.map((b, i) => <div key={i} style={{ width: w, height: Math.max(w, h * Math.min(1, 0.22 + b * 1.5)), borderRadius: w, background: color2 && i % 2 ? color2 : color }} />)}
  </div>
);

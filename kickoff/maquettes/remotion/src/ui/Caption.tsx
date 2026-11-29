import React from 'react';
import { FONT } from '../lib/brand';
export const Caption: React.FC<{ text: string; a: number }> = ({ text, a }) => a <= 0 ? null : (
  <div style={{ position: 'absolute', left: 0, right: 0, bottom: 42, display: 'flex', justifyContent: 'center', opacity: a, transform: `translateY(${(1 - a) * 14}px)`, zIndex: 60 }}>
    <div style={{ fontFamily: FONT.small, fontWeight: 500, fontSize: 28, color: '#fff', background: 'rgba(0,0,0,0.72)', padding: '12px 28px', borderRadius: 999, letterSpacing: 0.3 }}>{text}</div>
  </div>
);

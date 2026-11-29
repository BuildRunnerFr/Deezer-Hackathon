import React from 'react';
import { Img } from 'remotion';
import { FONT, C } from '../lib/brand';
import { fmtDur } from '../lib/anim';
import { Beat } from './Beat';
export type Row = { title: string; artist: string; cover: string; dur: number; a: number; tag?: string; section?: string; playing?: boolean; flash?: number };
// Panneau latéral de playlist (les lignes entrent avec un léger glissement).
export const PlaylistPanel: React.FC<{ x: number; title: string; subtitle: string; rows: Row[]; bins?: number[]; width?: number; top?: number; scroll?: number; footer?: React.ReactNode; header?: React.ReactNode; bottom?: number }> = ({ x, title, subtitle, rows, bins = [], width = 560, top = 118, scroll = 0, footer, header, bottom = 28 }) => (
  <div style={{ position: 'absolute', top, right: 28 - x, width, bottom, background: 'rgba(14,12,18,0.94)', borderRadius: 28, border: '1px solid rgba(255,255,255,0.08)', boxShadow: '0 30px 80px rgba(0,0,0,0.6)', padding: '30px 30px 20px', overflow: 'hidden', zIndex: 30, backdropFilter: 'blur(10px)' }}>
    <div style={{ fontFamily: FONT.small, fontSize: 19, color: C.purple300, letterSpacing: 1.5, textTransform: 'uppercase' }}>{subtitle}</div>
    <div style={{ fontFamily: FONT.title, fontWeight: 800, fontSize: 52, color: '#fff', lineHeight: 1.0, marginTop: 6, marginBottom: 18 }}>{title}</div>
    {header}
    <div style={{ position: 'absolute', left: 30, right: 30, top: 150, bottom: footer ? 96 : 20, overflow: 'hidden', maskImage: 'linear-gradient(transparent 0, #000 22px, #000 calc(100% - 10px), transparent 100%)' }}><div style={{ transform: `translateY(${-scroll}px)` }}>
      {rows.map((r, i) => r.a <= 0 ? null : (
        <React.Fragment key={i}>
          {r.section && <div style={{ fontFamily: FONT.small, fontSize: 17, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: 1.4, margin: '14px 0 6px', opacity: r.a }}>{r.section}</div>}
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '8px 10px', borderRadius: 14, opacity: r.a, transform: `translateX(${(1 - r.a) * 40}px)`, background: r.playing ? 'rgba(162,56,255,0.22)' : r.flash ? `rgba(162,56,255,${0.25 * r.flash})` : 'transparent' }}>
            <Img src={r.cover} style={{ width: 58, height: 58, borderRadius: 8, flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontFamily: FONT.ui, fontWeight: 700, fontSize: 22, color: r.playing ? C.purple300 : '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.title}</div>
              <div style={{ fontFamily: FONT.ui, fontWeight: 500, fontSize: 18, color: C.mute, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.artist}{r.tag ? <span style={{ color: C.purple300 }}>{'  ·  ' + r.tag}</span> : null}</div>
            </div>
            {r.playing ? <Beat bins={bins.slice(0, 4)} h={26} w={5} gap={3} /> : <div style={{ fontFamily: FONT.ui, fontSize: 18, color: C.mute }}>{fmtDur(r.dur)}</div>}
          </div>
        </React.Fragment>
      ))}
    </div></div>
    {footer && <div style={{ position: 'absolute', left: 30, right: 30, bottom: 22, height: 60, display: 'flex', alignItems: 'center', gap: 16, borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 14 }}>{footer}</div>}
  </div>
);

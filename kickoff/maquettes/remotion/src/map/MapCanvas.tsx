import React, { useLayoutEffect, useRef } from 'react';
import { MapData } from './data';
import { drawMap, drawMinimap, DrawOpts } from './draw';
export const MapCanvas: React.FC<{ d: MapData; o: DrawOpts; minimap?: number }> = ({ d, o, minimap = 0 }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => { const c = ref.current!.getContext('2d')!; drawMap(c, d, o); drawMinimap(c, d, o.cam, minimap); });
  return <canvas ref={ref} width={1920} height={1080} style={{ position: 'absolute', inset: 0 }} />;
};

import React, { useEffect, useMemo, useState } from 'react';
import { AbsoluteFill, useCurrentFrame, delayRender, continueRender, staticFile } from 'remotion';
import { ThreeCanvas } from '@remotion/three';
import * as THREE from 'three';
import { loadLayout, Layout } from './data';
const Scene: React.FC<{ L: Layout; tex: THREE.Texture }> = ({ L, tex }) => {
  const frame = useCurrentFrame();
  const geo = useMemo(() => { const g = new THREE.BufferGeometry(); const p = new Float32Array(L.nodes.length * 3); L.nodes.forEach((n, i) => { p[i * 3] = n.x; p[i * 3 + 1] = -n.y; p[i * 3 + 2] = (n.g % 5) * 8; }); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); return g; }, [L]);
  const z = 1 + frame / 30;
  return <>
    <perspectiveCamera />
    <points geometry={geo}><pointsMaterial color="#A238FF" size={4} sizeAttenuation={false} /></points>
    {L.nodes.slice(0, 180).map(n => <mesh key={n.id} position={[n.x, -n.y, 20]}><planeGeometry args={[18, 18]} /><meshBasicMaterial map={tex} transparent /></mesh>)}
    <CameraRig z={900 / z} x={frame * 3} y={-frame * 2} />
  </>;
};
import { useThree } from '@react-three/fiber';
const CameraRig: React.FC<{ x: number; y: number; z: number }> = ({ x, y, z }) => { const { camera } = useThree(); camera.position.set(x, y - 200, z); camera.lookAt(x, y, 0); return null; };
export const BenchThree: React.FC = () => {
  const [h] = useState(() => delayRender('three'));
  const [d, setD] = useState<{ L: Layout; tex: THREE.Texture } | null>(null);
  useEffect(() => { loadLayout().then(L => new THREE.TextureLoader().load(staticFile('brand/logo-coeur-violet.png'), tex => { setD({ L, tex }); continueRender(h); })); }, [h]);
  return <AbsoluteFill style={{ background: '#0b0b0f' }}>{d && <ThreeCanvas width={1920} height={1080} camera={{ fov: 50, near: 1, far: 5000 }}><Scene L={d.L} tex={d.tex} /></ThreeCanvas>}</AbsoluteFill>;
};

import React from 'react';
import { Composition } from 'remotion';
import './fonts';
import { BenchCanvas } from './bench/BenchCanvas';
import { BenchSvg } from './bench/BenchSvg';
import { BenchThree } from './bench/BenchThree';
import { Demo1 } from './demos/Demo1';
import { Demo2 } from './demos/Demo2';
import { Demo3 } from './demos/Demo3';
import { Demo4 } from './demos/Demo4';
import { Demo5 } from './demos/Demo5';
import { Demo6 } from './demos/Demo6';
import { Demo7 } from './demos/Demo7';
import { Final, FINAL_FRAMES } from './demos/Final';
const V = { fps: 30, width: 1920, height: 1080 };
export const RemotionRoot: React.FC = () => <>
  <Composition id="BenchCanvas" component={BenchCanvas} durationInFrames={60} {...V} />
  <Composition id="BenchSvg" component={BenchSvg} durationInFrames={60} {...V} />
  <Composition id="BenchThree" component={BenchThree} durationInFrames={60} {...V} />
  <Composition id="Demo1" component={Demo1} durationInFrames={720} {...V} />
  <Composition id="Demo2" component={Demo2} durationInFrames={600} {...V} />
  <Composition id="Demo3" component={Demo3} durationInFrames={660} {...V} />
  <Composition id="Demo4" component={Demo4} durationInFrames={600} {...V} />
  <Composition id="Demo5" component={Demo5} durationInFrames={750} {...V} />
  <Composition id="Demo6" component={Demo6} durationInFrames={660} {...V} />
  <Composition id="Demo7" component={Demo7} durationInFrames={660} {...V} />
  <Composition id="Final" component={Final} durationInFrames={FINAL_FRAMES} {...V} />
</>;

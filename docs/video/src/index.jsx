import React from 'react';
import { Composition, registerRoot } from 'remotion';
import { Presentation, DUREE } from './Presentation.jsx';

const Root = () => (
  <Composition id="Presentation" component={Presentation} durationInFrames={DUREE} fps={30} width={1920} height={1080} />
);

registerRoot(Root);

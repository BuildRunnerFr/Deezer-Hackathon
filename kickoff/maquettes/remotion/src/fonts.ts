import { loadFont } from '@remotion/fonts';
import { staticFile } from 'remotion';
const F: [string, string, string][] = [
  ['Deezer Condensed', 'DeezerCondensed-800.ttf', '800'], ['Deezer Condensed', 'DeezerCondensed-700.ttf', '700'],
  ['Deezer Normal', 'DeezerNormal-400.ttf', '400'], ['Deezer Normal', 'DeezerNormal-500.ttf', '500'], ['Deezer Normal', 'DeezerNormal-700.ttf', '700'], ['Deezer Normal', 'DeezerNormal-800.ttf', '800'],
  ['Deezer Narrow', 'DeezerNarrow-500.ttf', '500'], ['Deezer Narrow', 'DeezerNarrow-700.ttf', '700'],
  ['NaN Metrify', 'NaNMetrifyANarrow-Med.ttf', '500'],
];
export const fontsReady = Promise.all(F.map(([family, file, weight]) => loadFont({ family, url: staticFile('fonts/' + file), weight })));

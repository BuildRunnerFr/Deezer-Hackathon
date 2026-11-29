// Couleurs relevées sur deezerbrand.com (voir marque/RESUME.md)
export const C = {
  purple: '#A238FF', black: '#000000', white: '#FFFFFF',
  orange: '#FF673D', teal: '#96F9F3', acid: '#FCFF60',
  purple50: '#F9E8FF', purple100: '#EAD1FF', purple300: '#D09AFF', purple700: '#6E14BD', purple900: '#4E0193',
  bg: '#08070B', panel: '#121016', panel2: '#1B1820', line: 'rgba(255,255,255,0.10)', mute: 'rgba(255,255,255,0.58)',
};
export const GENRE_COLORS: Record<string, string> = {
  'Afro': '#FFBB95', 'Alternative': '#FBBBFF', 'Ambient': '#E4E7FF', 'Blues': '#3448FC', 'Chanson française': '#D09AFF',
  'Classique': '#ECFFFE', 'Country': '#FFBB95', 'Dance': '#AAB2FF', 'Electro': '#96F9F3', 'Films': '#BFBFBF', 'Folk': '#FFDAC6',
  'Jazz': '#FF9999', 'K-pop': '#FDDDFF', 'Latino': '#C7FBF8', 'Metal': '#D71F14', 'Pop': '#F673FF', 'R&B': '#C01FC3',
  'Rap': '#A238FF', 'Reggae': '#FDFF95', 'Rock': '#FF3D3D', 'Soul & Funk': '#FF673D',
};
export const FONT = { title: '"Deezer Condensed"', ui: '"Deezer Normal"', narrow: '"Deezer Narrow"', small: '"NaN Metrify"' };
export function hexA(hex: string, a: number) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }

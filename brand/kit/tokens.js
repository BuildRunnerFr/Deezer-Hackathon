// Les mêmes jetons que tokens.css, pour le dessin en Canvas ou WebGL (carte, image de story),
// qui ne lit pas les variables CSS. Garder les deux fichiers alignés.
export const colors = {
  purple: '#A238FF', black: '#000000', white: '#FFFFFF',
  orange: '#FF673D', teal: '#96F9F3', acid: '#FCFF60',
  purple50: '#F9E8FF', purple100: '#EAD1FF', purple300: '#D09AFF', purple700: '#6E14BD', purple900: '#4E0193',
  bg: '#0A090D', surface: '#141218', surface2: '#1C1922',
  line: 'rgba(255,255,255,0.10)', mute: 'rgba(255,255,255,0.60)',
};

// Une couleur par grand genre, prise dans les tertiaires du guide (utile pour une carte ou des puces).
export const genreColors = {
  'Afro': '#FFBB95', 'Alternative': '#FBBBFF', 'Ambient': '#E4E7FF', 'Blues': '#3448FC', 'Chanson française': '#D09AFF',
  'Classique': '#ECFFFE', 'Country': '#FFBB95', 'Dance': '#AAB2FF', 'Electro': '#96F9F3', 'Films': '#BFBFBF', 'Folk': '#FFDAC6',
  'Jazz': '#FF9999', 'K-pop': '#FDDDFF', 'Latino': '#C7FBF8', 'Metal': '#D71F14', 'Pop': '#F673FF', 'R&B': '#C01FC3',
  'Rap': '#A238FF', 'Reggae': '#FDFF95', 'Rock': '#FF3D3D', 'Soul & Funk': '#FF673D',
};

export const fonts = {
  title: '"Deezer Condensed"', ui: '"Deezer Normal"', narrow: '"Deezer Narrow"', small: '"NaN Metrify"',
};

// Format story Instagram : 1080 × 1920. Les zones hautes et basses sont recouvertes par l'interface d'Instagram.
export const story = { width: 1080, height: 1920, safeTop: 250, safeBottom: 340, margin: 72 };

export const motion = { ease: [0.45, 0, 0.2, 1], easeOut: [0.16, 1, 0.3, 1], fast: 180, base: 320, slow: 700 };

/** '#A238FF' + 0.5 → 'rgba(162,56,255,0.5)' */
export function alpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Attendre les polices avant de dessiner du texte dans un Canvas. */
export function fontsReady() {
  const want = ['800 40px "Deezer Condensed"', '500 16px "Deezer Normal"', '700 16px "Deezer Normal"', '500 16px "NaN Metrify"'];
  return Promise.all(want.map((f) => document.fonts.load(f))).then(() => document.fonts.ready);
}

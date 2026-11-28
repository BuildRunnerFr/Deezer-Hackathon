// Story (étape 6) : une image 9:16 (1080 × 1920) composée depuis la carte, avec la constellation, le chemin du voyage et
// l'étoile du son, le logo Deezer blanc, une ligne de titre et « à ajouter à ton récap de l'année ».
// Aperçu dans un cadre de téléphone par-dessus la carte, bouton « Télécharger » (PNG, fichier local, rien n'est envoyé).
import { colors, fonts, story as SAFE } from '/brand/kit/tokens.js';
import { storyTitle, wrapText } from './core.js';

export const STORY_W = 1080, STORY_H = 1920;
export const STORY_NOTE = 'À ajouter à ton récap de l’année';

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error(`image ${src}`)); img.src = src;
});

/**
 * Compose l'image de la story.
 * @param {{ snapshot: (o: { width: number, height: number, frame: string }) => Promise<ImageBitmap> }} map
 * @param {{ title: string }} o
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function composeStory(map, o) {
  const cv = document.createElement('canvas');
  cv.width = STORY_W; cv.height = STORY_H;
  const c = cv.getContext('2d');
  const M = SAFE.margin, top = SAFE.safeTop, bottom = STORY_H - SAFE.safeBottom;
  await Promise.all([
    document.fonts.load(`800 80px ${fonts.title}`), document.fonts.load(`500 34px ${fonts.ui}`),
  ].map((p) => p.catch(() => {})));
  // fond, puis la carte cadrée sur son contenu (constellation, trajet, étoile), fondue en haut et en bas
  c.fillStyle = colors.bg; c.fillRect(0, 0, STORY_W, STORY_H);
  const mapY = 560, mapH = 1000;
  const shot = await map.snapshot({ width: STORY_W, height: mapH, frame: 'content' });
  c.drawImage(shot, 0, mapY, STORY_W, mapH);
  shot.close?.();
  for (const [y0, y1] of [[mapY, mapY + 160], [mapY + mapH, mapY + mapH - 160]]) {
    const g = c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, colors.bg); g.addColorStop(1, 'rgba(10,9,13,0)');
    c.fillStyle = g; c.fillRect(0, Math.min(y0, y1), STORY_W, 160);
  }
  // logo blanc, dans la zone sûre (Instagram recouvre le haut et le bas de l'image)
  try {
    const logo = await loadImage('/brand/logo-horizontal-blanc.png');
    const lh = 64, lw = (logo.width / logo.height) * lh;
    c.drawImage(logo, M, top, lw, lh);
  } catch { /* sans logo, la story reste lisible */ }
  // titre en Deezer Condensed, sur deux lignes au plus
  c.fillStyle = colors.white; c.textBaseline = 'top'; c.textAlign = 'left';
  c.font = `800 80px ${fonts.title}`;
  const lines = wrapText((t) => c.measureText(t).width, o.title, STORY_W - 2 * M, 2);
  lines.forEach((l, k) => c.fillText(l, M, top + 104 + k * 84));
  // mention du récap, en bas de la zone sûre
  c.font = `500 34px ${fonts.ui}`; c.fillStyle = colors.purple300; c.textBaseline = 'alphabetic';
  c.fillText(STORY_NOTE, M, bottom - 8);
  return cv;
}

/**
 * Ouvre l'aperçu de la story par-dessus la carte (root = conteneur de la carte). Échap ou « Fermer » le retire.
 * @returns {Promise<{ close: () => void, canvas: HTMLCanvasElement }>}
 */
export async function openStory(root, map, info) {
  root.querySelector('.map-story-sheet')?.remove();
  const sheet = document.createElement('div');
  sheet.className = 'map-story-sheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'Aperçu de la story');
  const phone = document.createElement('div'); phone.className = 'map-story-phone';
  const wait = document.createElement('p'); wait.className = 'map-story-wait'; wait.textContent = 'Composition de la story…';
  phone.append(wait);
  const bar = document.createElement('div'); bar.className = 'map-story-actions';
  const dl = document.createElement('button'); dl.type = 'button'; dl.className = 'dz-btn map-story-download'; dl.textContent = 'Télécharger'; dl.disabled = true;
  const close = document.createElement('button'); close.type = 'button'; close.className = 'dz-btn dz-btn--ghost map-story-close'; close.textContent = 'Fermer';
  bar.append(dl, close);
  sheet.append(phone, bar);
  root.append(sheet);
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(); } };
  const done = () => { sheet.remove(); document.removeEventListener('keydown', onKey, true); };
  document.addEventListener('keydown', onKey, true);
  close.addEventListener('click', done);
  sheet.addEventListener('pointerdown', (e) => e.stopPropagation());
  sheet.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  const canvas = await composeStory(map, { title: storyTitle(info) });
  canvas.className = 'map-story-image';
  wait.replaceWith(canvas);
  dl.disabled = false;
  dl.addEventListener('click', () => canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'story-deezer.png';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, 'image/png'));
  close.focus();
  return { close: done, canvas };
}

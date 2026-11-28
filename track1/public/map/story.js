// Story (étape 6) : une image 9:16 (1080 × 1920) composée depuis la carte, avec la constellation, le chemin du voyage et
// l'étoile du son, le logo Deezer blanc, une ligne de titre et « à ajouter à ton récap de l'année ».
// Aperçu dans un cadre de téléphone par-dessus la carte, bouton « Télécharger » (PNG, fichier local, rien n'est envoyé).
import { colors, fonts, story as SAFE } from '/brand/kit/tokens.js';
import { storyTitle, wrapText, loopFormat } from './core.js';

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
  const assets = await storyAssets();
  const L = layoutOf(o.full);
  const shot = await map.snapshot({ width: STORY_W, height: L.h, frame: 'content' });
  paintStory(cv.getContext('2d'), o, assets, shot);
  shot.close?.();
  return cv;
}

const MAP_Y = 540, MAP_H = 1100;
/**
 * Où va la carte dans la story. full : la proposition écrit elle-même ses titres (titre qui change pendant la boucle),
 * la carte prend alors tout l'espace entre le logo et la mention du bas.
 */
const layoutOf = (full) => (full ? { y: SAFE.safeTop + 90, h: STORY_H - SAFE.safeBottom - 70 - (SAFE.safeTop + 90), full: true } : { y: MAP_Y, h: MAP_H, full: false });
/** Polices et logo de la story, chargés une fois. */
async function storyAssets() {
  await Promise.all([
    document.fonts.load(`800 80px ${fonts.title}`), document.fonts.load(`700 48px ${fonts.ui}`),
  ].map((p) => p.catch(() => {})));
  let logo = null;
  try { logo = await loadImage('/brand/logo-horizontal-blanc.png'); } catch { /* sans logo, la story reste lisible */ }
  return { logo };
}

/** Peint la story entière ; mapImg (1080 × 1100) est la carte, image fixe ou image courante de la boucle. */
function paintStory(c, o, assets, mapImg) {
  const { title = '', stats = '' } = o;
  const M = SAFE.margin, top = SAFE.safeTop, bottom = STORY_H - SAFE.safeBottom;
  const L = layoutOf(o.full), mapY = L.y, mapH = L.h;
  // fond, puis la carte cadrée sur son contenu (constellation, trajet, étoile), fondue en haut et en bas
  c.fillStyle = colors.bg; c.fillRect(0, 0, STORY_W, STORY_H);
  c.drawImage(mapImg, 0, mapY, STORY_W, mapH);
  for (const [y0, y1] of L.full ? [] : [[mapY, mapY + 160], [mapY + mapH, mapY + mapH - 160]]) {
    const g = c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, colors.bg); g.addColorStop(1, 'rgba(10,9,13,0)');
    c.fillStyle = g; c.fillRect(0, Math.min(y0, y1), STORY_W, 160);
  }
  // logo blanc, dans la zone sûre (Instagram recouvre le haut et le bas de l'image)
  if (assets.logo) { const lh = 64, lw = (assets.logo.width / assets.logo.height) * lh; c.drawImage(assets.logo, M, top, lw, lh); }
  // titre en Deezer Condensed, sur deux lignes au plus (sauf si la proposition écrit les siens dans la carte)
  if (!L.full) {
    c.fillStyle = colors.white; c.textBaseline = 'top'; c.textAlign = 'left';
    c.font = `800 80px ${fonts.title}`;
    const lines = wrapText((t) => c.measureText(t).width, title, STORY_W - 2 * M, 2);
    lines.forEach((l, k) => c.fillText(l, M, top + 104 + k * 84));
    // statistiques personnelles sous le titre (propositions de galaxie personnelle)
    if (stats) { c.font = `700 40px ${fonts.ui}`; c.fillStyle = colors.purple300; c.fillText(stats, M, top + 104 + lines.length * 84 + 18); }
  }
  // mention du récap, en bas de la zone sûre
  c.font = `700 48px ${fonts.ui}`; c.fillStyle = colors.purple300; c.textBaseline = 'alphabetic';
  c.textAlign = 'left'; c.fillText(STORY_NOTE, M, bottom - 8);
}

/**
 * Images de la boucle de la story (relief, propositions en boucle), pour fabriquer un GIF hors de l'appli :
 * n images régulières sur un tour, en JPEG de w px de large (9:16). Rien n'est envoyé.
 */
export async function storyFrames(map, info, n = 50, w = 540) {
  const assets = await storyAssets(), L = layoutOf(info.full);
  const layer = document.createElement('canvas'); layer.width = STORY_W; layer.height = L.h;
  const big = document.createElement('canvas'); big.width = STORY_W; big.height = STORY_H;
  const small = document.createElement('canvas'); small.width = w; small.height = Math.round((w * STORY_H) / STORY_W);
  const out = [];
  for (let k = 0; k < n; k++) {
    if (!map.persoFrame(layer.getContext('2d'), STORY_W, L.h, 0.6 + (k / n) * Math.PI * 2)) return out;
    paintStory(big.getContext('2d'), info, assets, layer);
    small.getContext('2d').drawImage(big, 0, 0, small.width, small.height);
    out.push(small.toDataURL('image/jpeg', 0.9));
  }
  return out;
}

/** Durée d'un tour complet du relief dans la boucle (la vidéo boucle sans à-coup). */
export const LOOP_MS = 8000;
/**
 * Boucle animée (relief C ou D) : l'aperçu tourne en direct ; record() enregistre un tour complet en vidéo.
 * @returns {{ stop: () => void, record: () => Promise<Blob|null> } | null}
 */
function animateStory(canvas, map, info, assets, loopMs = LOOP_MS) {
  if (typeof map.persoFrame !== 'function') return null;
  const L = layoutOf(info.full);
  const layer = document.createElement('canvas'); layer.width = STORY_W; layer.height = L.h;
  const lc = layer.getContext('2d');
  const c = canvas.getContext('2d');
  let t0 = performance.now(), raf = 0, stopped = false;
  const frame = (now) => {
    if (stopped) return;
    const theta = 0.6 + (((now - t0) % loopMs) / loopMs) * Math.PI * 2;
    if (map.persoFrame(lc, STORY_W, L.h, theta)) paintStory(c, info, assets, layer);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  const fmt = loopFormat();
  return {
    stop: () => { stopped = true; cancelAnimationFrame(raf); },
    format: fmt,
    record: () => new Promise((resolve) => {
      if (!fmt || typeof canvas.captureStream !== 'function') { resolve(null); return; }
      const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: fmt.mime, videoBitsPerSecond: 6_000_000 });
      const parts = [];
      rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      rec.onstop = () => resolve(new Blob(parts, { type: fmt.mime }));
      t0 = performance.now(); // le tour commence avec l'enregistrement
      rec.start(500);
      setTimeout(() => rec.stop(), loopMs);
    }),
  };
}

const download = (blob, name) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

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
  let anim = null;
  const done = () => { anim?.stop(); sheet.remove(); document.removeEventListener('keydown', onKey, true); };
  document.addEventListener('keydown', onKey, true);
  close.addEventListener('click', done);
  sheet.addEventListener('pointerdown', (e) => e.stopPropagation());
  sheet.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  const title = storyTitle(info);
  const stats = info?.stats || '';
  const canvas = await composeStory(map, { title, stats, full: Boolean(info?.full) });
  canvas.className = 'map-story-image';
  // images d'un tour de boucle, pour fabriquer un GIF hors de l'appli (script de capture) ; rien n'est envoyé
  if (info?.loop) canvas.storyFrames = (n, w) => storyFrames(map, { title, stats, full: Boolean(info.full) }, n, w);
  wait.replaceWith(canvas);
  dl.disabled = false;
  dl.addEventListener('click', () => canvas.toBlob((blob) => { if (blob) download(blob, 'story-deezer.png'); }, 'image/png'));
  // relief (C, D) : la story tourne, et « Boucle vidéo » enregistre un tour complet (fichier local, rien n'est envoyé)
  if (info?.loop && sheet.isConnected) {
    anim = animateStory(canvas, map, { title, stats, full: Boolean(info.full) }, await storyAssets(), info.loopMs || LOOP_MS);
    if (anim?.format) {
      const vid = document.createElement('button'); vid.type = 'button'; vid.className = 'dz-btn dz-btn--ghost map-story-loop';
      vid.textContent = 'Boucle vidéo';
      vid.addEventListener('click', async () => {
        vid.disabled = true; vid.textContent = `Enregistrement… ${Math.round((info.loopMs || LOOP_MS) / 1000)} s`;
        const blob = await anim.record();
        vid.disabled = false; vid.textContent = 'Boucle vidéo';
        if (blob && sheet.isConnected) download(blob, `story-deezer.${anim.format.ext}`);
      });
      dl.after(vid);
    }
  }
  close.focus();
  return { close: done, canvas };
}

// Proposition R, le récap à partager : la vidéo de 30 s (recap.js, scène WebGL2 de recap-gl.js, carte finale de
// recap-final.js) jouée en direct dans un cadre 9:16 centré sur la galaxie. exportFrame(t) sert au montage vidéo.
// Contrat du sélecteur (perso.js) : name, covers, loop, title(model, P), stats(model, P), draw(c, P, view, now, h).
import { createRecap, TOTAL_MS, FPS, W, H } from './recap.js';

export { TOTAL_MS, FPS };
export const name = 'R · Mon récap';
export const covers = true; // le cadre couvre la carte : ni indice ni étoile du son par-dessus
export const loop = true;
export const title = () => 'Mon récap 2026';
export const stats = (model) => `${model.idxs.length} artistes`;
export const loopMs = () => TOTAL_MS;

let recap = null, preparing = null, forModel = null, forData = null, opts = {};

function start(model, data) {
  if (forModel === model && preparing) return preparing;
  recap = null;
  forModel = model; forData = data;
  preparing = createRecap(model, data, opts).then((r) => { recap = r; return r; }, (e) => { console.error('récap :', e); preparing = null; throw e; });
  return preparing;
}

/** Pour le script d'export : choisit une variante ({ opening: 'A' | 'B' | 'C', texts: 'v7' }) et relance le récap. */
export function configure(o = {}) {
  opts = o; recap = null; preparing = null;
  if (forModel) start(forModel, forData);
}

/** Pour le script d'export : attend que le récap soit prêt. */
export function ready() { return preparing || Promise.reject(new Error('récap non lancé')); }

/** Export : une image JPEG (data URL) du cadre 1080 × 1920 à t ms. */
export function exportFrame(t, q = 0.92) { return recap.frame(t).toDataURL('image/jpeg', q); }

export function draw(c, P, view, now, h) {
  const { W: VW, H: VH } = view;
  c.globalAlpha = 1; c.fillStyle = '#0f0d13'; c.fillRect(0, 0, VW, VH);
  if (!recap || forModel !== P.model) {
    start(P.model, P.data || h.data);
    c.fillStyle = '#D09AFF'; c.font = `700 16px ${h.fonts.ui}, system-ui`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('Préparation du récap…', VW / 2, VH / 2);
    return true;
  }
  const t = P.theta !== undefined ? ((P.theta - 0.6) / (Math.PI * 2)) * TOTAL_MS : P.still ? 29000 : now - P.t0;
  const img = recap.frame(t);
  const fh = VH * 0.95, fw = (fh * W) / H, x = (VW - fw) / 2, y = (VH - fh) / 2;
  c.save(); c.beginPath(); c.roundRect(x, y, fw, fh, 18); c.clip(); c.drawImage(img, x, y, fw, fh); c.restore();
  c.strokeStyle = 'rgba(162,56,255,0.35)'; c.lineWidth = 1.5; c.beginPath(); c.roundRect(x, y, fw, fh, 18); c.stroke();
  return !P.still;
}

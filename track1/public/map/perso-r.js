// Récap ?perso=R, en attendant l'enchaînement animé (session carte, recap-gl.js) : la carte finale du récap
// (recap-final.js, chapitre 4 de notes/brief-recap.md) montrée dans un cadre 9:16 centré sur la galaxie.
// Contrat du sélecteur (perso.js) : name, covers, loop, title(model, P), stats(model, P), draw(c, P, view, now, h).
import { drawFinal } from './recap-final.js';
import { constellation } from './perso-g.js';

export const name = 'R · Mon récap';
export const covers = true; // le cadre couvre la carte : ni indice ni étoile du son par-dessus
export const loop = false;

const ENTRY_S = 2.4; // entrée des éléments, puis image fixe
const img = (src) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
const json = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
// atlas des petites pochettes (le sol) et logo, chargés avec le module
const [aj, atlasImg, logo] = await Promise.all([
  json(new URL('data/covers-atlas.json', import.meta.url)), img(new URL('data/covers-atlas.jpg', import.meta.url).href), img('/brand/logo-horizontal-blanc.png'),
]);
const atlas = aj && atlasImg ? { img: atlasImg, tile: aj.tile, cols: aj.cols, index: new Map(aj.albums.map((a, k) => [a, k])) } : null;

function genres(model) {
  const tot = (model.genres || []).reduce((a, g) => a + g.v, 0) || 1;
  return (model.genres || []).slice(0, 2).map((g) => `${g.name} ${Math.round((100 * g.v) / tot)} %`);
}
export const title = (model, P) => (P?.data ? constellation(model, P.data).title : 'Mon récap');
export const stats = (model) => [`${model.idxs.length} artistes`, ...genres(model)].join(' · ');

/** Dessine la carte 1080 × 1920 réduite au centre de la vue ; renvoie true tant qu'elle entre ou que des pochettes chargent. */
export function draw(c, P, view, now, h) {
  const M = P.model, data = P.data || h.data;
  if (!M || !M.idxs.length || !data) return false;
  const t = P.story || P.still ? 10 : (now - (P.t0 || now)) / 1000;
  const top3 = M.idxs.slice(0, 3), ready = top3.every((i) => h.cover(i));
  const R = (P._r ||= { model: M, data });
  const hh = { colors: h.colors, fonts: h.fonts, cover: h.cover, atlas, logo };
  // l'image fixe est gardée une fois tout chargé et l'entrée finie
  let card = P._card;
  if (!card || t < ENTRY_S || !P._cardReady) {
    card = P._card ||= h.makeCanvas(1080, 1920);
    drawFinal(card.getContext('2d'), R, hh, Math.max(0, t));
    P._cardReady = t >= ENTRY_S && ready;
  }
  const { W, H } = view, s = Math.min(W / 1080, H / 1920) * 0.96, w = 1080 * s, ht = 1920 * s;
  c.fillStyle = '#0f0d13'; c.fillRect(0, 0, W, H);
  c.save(); c.shadowColor = 'rgba(162,56,255,0.35)'; c.shadowBlur = 40;
  c.beginPath(); c.roundRect((W - w) / 2, (H - ht) / 2, w, ht, 18 * s * 2); c.fillStyle = '#0f0d13'; c.fill(); c.restore();
  c.save(); c.beginPath(); c.roundRect((W - w) / 2, (H - ht) / 2, w, ht, 18 * s * 2); c.clip();
  c.drawImage(card, (W - w) / 2, (H - ht) / 2, w, ht); c.restore();
  return !P._cardReady;
}

// La carte musicale interactive : createMap(container, options) pose un canvas dans container et renvoie l'API
// que les autres lots consomment (flyTo, showRoute, setMine, snapshot, artist, événement map:select).
// Aucune hypothèse sur la page autour : la carte prend toute la taille de son conteneur et suit ses changements.
import { colors, genreColors, fonts, fontsReady } from '/brand/kit/tokens.js';
import {
  prepareData, buildGrid, fitCamera, zoomLimits, districtZoom, clampCamera, zoomAt, toWorld, wheelFactor,
  flight, hitTest, hoverSize, buildRoute, nearestNeighbourOrder, coreBounds, focusNeighbours, FrameStats, clamp, clamp01, COVER_CAP,
  pointAt, REVEAL, revealPhase, continentOrder, diveStops, coverWant, gridQuery, popularity, routeEase, routeProgressAt, ROUTE_CAM_MS,
  insetBox, centerIn,
} from './core.js';
import { createRenderer, makeCanvas, GUEST_ROOM } from './draw.js';

const GUEST_WAIT_MS = 4000;
/** Sous un filtre, les pochettes retenues restent sous la barre des onglets de la galaxie (px depuis le haut de la carte). */
const FILTER_TOP = 72; // recherche de la place des artistes absents d'un trajet, au plus
import { createDeezer } from './deezer.js';
import { createHoverPreview } from './survol.js';
import { createClickSound } from './ecoute.js';
import { buildPerso, persoKind, exploredShare, persoTitle, isRelief, EXTRA_KINDS } from './perso.js';

// icônes « lecture » et « pause » de l'appli (socle/js/icons.js)
const ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.2v13.6c0 .8.9 1.3 1.6.9l10.6-6.8c.6-.4.6-1.3 0-1.7L9.6 4.3C8.9 3.9 8 4.4 8 5.2Z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="3.6" height="14" rx="1"/><rect x="13.9" y="5" width="3.6" height="14" rx="1"/></svg>';
const CLICK_SLOP = { mouse: 5, pen: 6, touch: 10 }; // pixels au-delà desquels un appui devient un glissé
const HOVER_DELAY = 250; // ms de survol avant l'extrait
const PREVIEW_TTL = 9 * 60_000; // l'URL signée expire vers 15 min ; le serveur la garde 10 min
const DPR_MAX = 1.5; // au-delà, le coût du rendu double sans gain visible sur une carte d'étoiles floutées
const SELECT_REPEAT_MS = 400; // un double-clic sur le même artiste ne lance pas deux lectures
const phone = () => window.matchMedia?.('(max-width: 760px)').matches ?? false;
const TAP_TIP_MS = 1500; // au doigt, l'info-bulle reste visible après le toucher
const screenDpr = () => Math.min(DPR_MAX, window.devicePixelRatio || 1);
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * @typedef {object} MapApi
 * @property {Promise<boolean>} ready résolue quand les données sont chargées et la première image dessinée
 * @property {(artistId: number, opts?: { duration?: number }) => Promise<boolean>} flyTo vol jusqu'à l'artiste ; true à l'arrivée, false si interrompu ou inconnu
 * @property {(artistIds: number[], opts?: { ghost?: boolean, animate?: boolean, fit?: boolean, duration?: number, camera?: 'A'|'B'|'C'|null, focus?: number[] }) => Promise<boolean>} showRoute dessine un trajet ; [] efface. camera A (par défaut si animate) : cadrer tout le voyage puis dessiner ; null : caméra immobile ; B : suivre la tête du trajet ; C : plan large puis plongée sur les escales (focus : ids des escales)
 * @property {(artistId: number, opts?: { variant?: 'A'|'B'|'C', play?: boolean, duration?: number, lead?: number, cover?: number, label?: 'below'|'right'|'auto', at?: { x: number, y: number, zoom?: number } | 'fit' }) => Promise<boolean>} reveal l'étoile du son se pose sur fond noir puis la galaxie apparaît : A en onde, B continent par continent, C en reculant
 * @property {(artistId: number, at?: { x: number, y: number, zoom?: number } | 'fit') => Promise<{ x: number, y: number, z: number, cover: number, width: number, height: number } | null>} revealSpot où reveal(artistId, { at }) posera l'étoile (at : fractions du canvas, avec zoom × la vue d'ensemble si besoin, ou 'fit' pour la vue d'ensemble), en pixels du canvas
 * @property {() => void} hide carte noire (comme hidden: true)
 * @property {(guest: { id: number, name: string, title?: string, trackId?: number, cover?: string, fans?: number, near?: number[], genre?: string }) => Promise<boolean>} addGuest ajoute un artiste absent de la carte, près d'un artiste connu
 * @property {(artistId: number) => boolean} has l'artiste est sur la carte
 * @property {() => void} show carte visible tout de suite, sans animation
 * @property {(trackId: number|null, info?: { title?: string, artist?: string }) => void} nowPlaying titre joué par l'hôte (anneau « en lecture »)
 * @property {(artistIds: number[], color?: string) => void} setMine couche de constellation pour cette couleur ; [] la retire
 * @property {(size: { width: number, height: number, frame?: 'view'|'content' }) => Promise<ImageBitmap>} snapshot vue courante (ou constellations et trajet avec frame 'content') redessinée à cette taille
 * @property {(color?: string) => Promise<{ source: 'deezer'|'simulé', count: number }>} loadMine constellation du compte Deezer connecté, sinon du profil simulé
 * @property {(artistId: number) => ({ id: number, name: string, genre: string, x: number, y: number, trackId: number|null, title: string, cover: string|null }|null)} artist
 * @property {() => { lastMs: number, avgMs: number, p95Ms: number, frames: number, covers: number }} stats
 * @property {() => void} destroy
 */

/**
 * @param {HTMLElement} container
 * @param {{ dataUrl?: string, coverUrl?: (albumId: number) => string, previewUrl?: (trackId: number) => string, profileUrl?: string, deezer?: ReturnType<typeof createDeezer>, hidden?: boolean, getTrack?: (trackId: number) => Promise<any>, dz?: any }} [options]
 * getTrack : le clic joue ce titre dans le lecteur du bas (dz.play) au lieu de l'extrait de la carte ;
 * dz : l'API du socle (window.dz par défaut) : pas d'extrait de survol pendant qu'elle joue.
 * @returns {MapApi}
 */
export function createMap(container, options = {}) {
  const dataUrl = options.dataUrl || '/map/data/map.json';
  const dataBase = new URL(dataUrl, location.href);
  const baseCoverUrl = options.coverUrl || ((id) => new URL(`covers/${id}.jpg`, dataBase).pathname);
  const guestCovers = new Map(); // clé de pochette d'un invité → URL de sa pochette (hors de covers/)
  const coverUrl = (id) => guestCovers.get(id) || baseCoverUrl(id);
  const previewUrl = options.previewUrl || ((tid) => `/map/api/preview/${tid}`);
  const profileUrl = options.profileUrl || new URL('profile.json', import.meta.url).pathname;
  const deezer = options.deezer || createDeezer();

  // ---------- DOM ----------
  if (!document.querySelector('link[href$="/brand/kit/fonts.css"], link[href$="/brand/kit/deezer.css"]')) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = '/brand/kit/fonts.css'; document.head.append(link);
  }
  // styles des commandes (bouton, indice, messages) : un fichier, la CSP refuse les styles en ligne
  const uiHref = new URL('map-ui.css', import.meta.url).pathname;
  let uiLink = document.querySelector(`link[href="${uiHref}"]`);
  const ownUiLink = !uiLink;
  if (!uiLink) { uiLink = document.createElement('link'); uiLink.rel = 'stylesheet'; uiLink.href = uiHref; document.head.append(uiLink); }
  const root = document.createElement('div');
  root.className = 'map-root';
  Object.assign(root.style, { position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: colors.bg, touchAction: 'none', userSelect: 'none' });
  const canvas = document.createElement('canvas');
  canvas.setAttribute('data-map', '');
  // tant que map-ui.css n'est pas arrivé, le fondu d'entrée n'existe pas : le canvas resterait visible puis s'effacerait
  if (!uiLink.sheet) { canvas.style.opacity = '0'; const show = () => { canvas.style.opacity = ''; }; uiLink.addEventListener('load', show, { once: true }); uiLink.addEventListener('error', show, { once: true }); }
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-roledescription', 'carte');
  canvas.setAttribute('aria-label', 'Galaxie des artistes. Les flèches déplacent la carte, plus et moins zooment, Entrée lance l’artiste au centre, Échap revient à la vue d’ensemble.');
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', cursor: 'grab', touchAction: 'none' });
  const tip = document.createElement('div');
  tip.className = 'map-tip'; // sur téléphone, feuille basse (map-ui.css, sous 760 px)
  Object.assign(tip.style, {
    position: 'absolute', left: '0', top: '0', pointerEvents: 'none', opacity: '0', transition: 'opacity 160ms ease',
    // comme les menus de l'appli : Inter, fond --n190, rayon 8 px
    background: 'var(--n190, #141216)', color: '#FFFFFF', borderRadius: '8px', padding: '8px 12px 9px', whiteSpace: 'nowrap',
    boxShadow: '0 6px 24px rgba(0,0,0,0.5)', border: '1px solid var(--n170, #2e2c30)', maxWidth: '320px', overflow: 'hidden', textOverflow: 'ellipsis',
  });
  const tipName = document.createElement('div');
  Object.assign(tipName.style, { font: '550 14px var(--font, Inter, Arial, sans-serif)', lineHeight: '1.25' });
  const tipTitle = document.createElement('div');
  Object.assign(tipTitle.style, { font: '450 13px var(--font, Inter, Arial, sans-serif)', color: 'var(--n70, #a19fa4)', lineHeight: '1.3', overflow: 'hidden', textOverflow: 'ellipsis' });
  tip.append(tipName, tipTitle);
  // annonce de l'artiste survolé pour les lecteurs d'écran
  const live = document.createElement('div');
  live.className = 'map-sr'; live.setAttribute('aria-live', 'polite'); live.setAttribute('aria-atomic', 'true');
  // retour à la vue d'ensemble : bouton discret, visible dès qu'on s'en éloigne
  const homeBtn = document.createElement('button');
  homeBtn.type = 'button'; homeBtn.className = 'pill-btn map-home'; homeBtn.textContent = 'Vue d’ensemble';
  homeBtn.title = 'Vue d’ensemble (Échap)';
  // le récap de 30 s (étape 6) : bouton principal de la carte, visible après un trajet dessiné ou une étoile née, et
  // en permanence dans « Ma galaxie » (pinRecap). Il ouvre la feuille où se trouve l'action « Partager en story ».
  const storyBtn = document.createElement('button');
  storyBtn.type = 'button'; storyBtn.className = 'pill-btn map-story';
  storyBtn.title = 'Lire mon récap (30 s)';
  storyBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg><span>Mon récap 2026</span>';
  let recapPinned = false;
  // les commandes de la carte, regroupées en haut à droite (socle.js y ajoute « Toute la galaxie »)
  const actions = document.createElement('div');
  actions.className = 'map-actions';
  actions.append(homeBtn, storyBtn);
  // chargement et échec
  const status = document.createElement('div');
  status.className = 'map-status'; status.setAttribute('role', 'status');
  const statusText = document.createElement('p');
  statusText.className = 'map-status__text';
  const retryBtn = document.createElement('button');
  retryBtn.type = 'button'; retryBtn.className = 'dz-btn map-status__retry'; retryBtn.textContent = 'Réessayer';
  status.append(statusText, retryBtn);
  root.append(canvas, tip, actions, status, live);
  // tant que map-ui.css n'est pas arrivé, ces commandes restent masquées (sinon elles s'affichent puis s'effacent en fondu)
  const uiParts = [actions, status];
  const uiReady = () => { for (const el of uiParts) el.hidden = false; };
  if (uiLink.sheet) uiReady();
  else { for (const el of uiParts) el.hidden = true; uiLink.addEventListener('load', uiReady, { once: true }); uiLink.addEventListener('error', uiReady, { once: true }); }
  container.append(root);
  const ctx = canvas.getContext('2d');

  // ---------- état ----------
  let data = null, renderer = null;
  let W = 0, H = 0, dpr = screenDpr();
  let cam = { x: 0, y: 0, z: 1 }, limits = { min: 0.1, max: 20 };
  let fitted = false;
  let moved = false; // l'utilisateur (ou un vol) a quitté la vue d'ensemble : un redimensionnement ne recadre plus
  let lastSelect = { idx: -1, at: 0 }, tapTimer = 0, inertia = null, gestureUntil = 0, gestureTimer = 0;
  let tipW = 0, tipH = 0;
  let base = makeCanvas(1, 1), baseCtx = base.getContext('2d');
  let baseDirty = true, raf = 0, destroyed = false;
  const stats = new FrameStats(120);
  /** Ce que dessine draw.js. */
  const scene = {
    dim: 0, mineAlpha: 0, layers: [], lit: new Set(), priority: new Set(), highlight: -1,
    filter: null, filterA: 0, // filtre de « Ma galaxie » (filtres.js) : { set, fade: { from, to, t0 } }
    route: null, ghost: null, hover: null, playing: null, marker: null, focus: null,
    hidden: options.hidden === true, reveal: null, star: null,
  };
  let routeSeq = 0, revealSeq = 0; // un nouveau trajet (ou une nouvelle apparition) abandonne la séquence de caméra en cours
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // voisins mis en lumière : celui du survol (après le délai) passe devant celui du clic, qui reste
  let hoverFocus = -1, clickFocus = -1;
  const layers = new Map(); // couleur → { color, order, alpha, removing }
  let flightState = null; // vol de caméra en cours
  let wheel = null; // zoom molette adouci : { target, sx, sy }
  let routeState = null; // { resolve } du trajet en cours de dessin
  let pendingMine = []; // setMine appelé avant le chargement
  let hoverTimer = 0;
  let prepMs = 0, firstMs = 0, warmed = false; // préparation unique (terrain) et première image, hors stats d'images

  const view = () => ({ W, H, dpr, cam });
  /**
   * Vue d'ensemble : toutes les îles de la galaxie (on n'écarte que les 0,2 % d'artistes les plus isolés de chaque bord),
   * avec une marge pour le halo du terrain et les étiquettes des continents du bord.
   */
  let ovBounds = null; // calculé une fois par chargement (tri des positions)
  // marges : la page pose un panneau sur la carte (aperçu du voyage) ; cadrages et bornes visent la zone libre
  let insets = null;
  const fitIn = (b, pad, zmax = Infinity) => { const v = insetBox(W, H, insets), f = fitCamera(b, v.w, v.h, pad); return centerIn(f.x, f.y, Math.min(f.z, zmax), W, H, insets); };
  const overview = () => fitIn((ovBounds ||= coreBounds(data.nodes, 0.002, 0.998)), 0.08);
  const invalidate = () => { baseDirty = true; kick(); };
  function kick() { if (!raf && !destroyed) raf = requestAnimationFrame(frame); }

  function refreshSets() {
    // lit : échappe à l'estompage ; prio : pochette forcée (escales, artiste visé, titre en lecture).
    // Les constellations restent des étoiles, sans pochette forcée, comme dans les maquettes.
    const lit = new Set(), prio = new Set();
    for (const L of layers.values()) if (!L.removing) for (const i of L.order) lit.add(i);
    if (scene.route) for (const s of scene.route.stops) { lit.add(s.idx); prio.add(s.idx); }
    if (scene.highlight >= 0) { lit.add(scene.highlight); prio.add(scene.highlight); }
    if (scene.playing) prio.add(scene.playing.idx);
    const F = scene.focus;
    if (scene.star) { lit.add(scene.star.idx); prio.add(scene.star.idx); } // l'étoile du son garde sa pochette
    if (scene.perso?.kind === 'A') { const M = scene.perso.model; for (const i of M.idxs) lit.add(i); for (const i of M.idxs.slice(0, 12)) prio.add(i); }
    if (F && !F.leaving) { lit.add(F.idx); prio.add(F.idx); for (const i of F.nb) lit.add(i); for (const i of F.mix) lit.add(i); }
    if (scene.filter && scene.filter.fade.to > 0) for (const i of scene.filter.set) lit.add(i); // filtre : placées à part (draw.js, placeFiltered)
    scene.lit = lit; scene.priority = prio;
    scene.layers = [...layers.values()];
  }

  // ---------- boucle : ne dessine que si quelque chose bouge ----------
  function frame(now) {
    raf = 0;
    if (!data || !W || !H) return;
    let active = false;
    if (flightState) {
      const f = flightState, t = f.dur > 0 ? (now - f.start) / f.dur : 1;
      cam = f.path.at(t); baseDirty = true; active = true;
      if (t >= 1) { flightState = null; f.done(true); }
    }
    if (wheel) {
      const d = Math.log(wheel.target / cam.z);
      const z = Math.abs(d) < 0.003 ? wheel.target : Math.exp(Math.log(cam.z) + d * 0.3);
      cam = clampCamera(zoomAt(cam, W, H, wheel.sx, wheel.sy, z), data.bounds, limits, W, H, insets);
      if (z === wheel.target) wheel = null;
      baseDirty = true; active = true;
    }
    if (inertia) {
      // élan après un glisser : la vitesse du relâché s'éteint en 300 ms environ
      const dt = Math.min(50, now - inertia.last); inertia.last = now;
      cam = clampCamera({ x: cam.x - (inertia.vx * dt) / cam.z, y: cam.y - (inertia.vy * dt) / cam.z, z: cam.z }, data.bounds, limits, W, H, insets);
      const k = Math.exp(-dt / 90); inertia.vx *= k; inertia.vy *= k;
      if (Math.hypot(inertia.vx, inertia.vy) < 0.02 || now - inertia.start > 450) inertia = null;
      baseDirty = true; active = true;
    }
    if (scene.hover && scene.hover.k < 1) { scene.hover.k = clamp01((now - scene.hover.start) / 180); active = true; }
    // estompage quand une constellation existe, plus léger autour des voisins d'un artiste
    const F = scene.focus;
    if (F) {
      const target = F.leaving ? 0 : 1;
      if (F.a !== target) { F.a = Math.abs(target - F.a) < 0.04 ? target : F.a + (target - F.a) * 0.2; active = true; }
      if (F.leaving && F.a === 0) { scene.focus = null; refreshSets(); baseDirty = true; }
    }
    const dimTarget = scene.perso?.kind === 'A' ? 0.82 : [...layers.values()].some((L) => !L.removing) ? 0.6 : scene.focus && !scene.focus.leaving ? 0.35 : 0;
    if (scene.perso) {
      // B : un trajet neuf ou une étoile née dissipe le brouillard sur son passage
      const P = scene.perso;
      if (P.kind === 'B' && (P.routeRef !== scene.route || P.starRef !== (scene.star ? scene.star.idx : -1))) persoClear(P, now);
      if (renderer.persoActive()) active = true;
    }
    // filtre : fondu de 300 ms (tout le reste descend à 20 %, voir draw.js)
    if (scene.filter) {
      const f = scene.filter.fade, k = reducedMotion() ? 1 : clamp01((now - f.t0) / 300), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      const a = f.from + (f.to - f.from) * e;
      if (a !== scene.filterA) { scene.filterA = a; baseDirty = true; }
      if (k < 1) active = true;
      else if (f.to === 0) { scene.filter = null; scene.filterA = 0; refreshSets(); baseDirty = true; }
    }
    if (scene.dim !== dimTarget) { scene.dim = Math.abs(dimTarget - scene.dim) < 0.02 ? dimTarget : scene.dim + (dimTarget - scene.dim) * 0.15; baseDirty = true; active = true; }
    let mineA = 0;
    for (const [key, L] of layers) {
      const target = L.removing ? 0 : 1;
      if (L.alpha !== target) { L.alpha = Math.abs(target - L.alpha) < 0.03 ? target : L.alpha + (target - L.alpha) * 0.15; baseDirty = true; active = true; }
      if (L.removing && L.alpha === 0) { layers.delete(key); refreshSets(); }
      mineA = Math.max(mineA, L.alpha);
    }
    scene.mineAlpha = mineA;
    if (layers.size) active = true; // scintillement
    const R = scene.route;
    if (R) {
      active = true; // tirets qui avancent le long du trajet
      if (R.progress < 1) { R.progress = routeEase(clamp01((now - R.start) / R.dur)); if (R.progress >= 1 && routeState) { const r = routeState; routeState = null; r.resolve(true); } }
    }
    if (R && R.follow && R.progress < 1 && !flightState && !drag?.moved && !pinch) {
      // caméra B : elle suit la tête du trajet qui se dessine
      // lissage indépendant de la cadence : même allure à 30, 60 ou 120 images/s
      const [hx, hy] = pointAt(R.pts, R.cum, R.progress), dt = Math.min(100, now - (R.camT ?? now)), k = 1 - Math.exp(-dt / ROUTE_CAM_MS);
      R.camT = now;
      const goal = centerIn(hx, hy, cam.z, W, H, insets); // la tête au centre de la zone libre
      cam = clampCamera({ x: cam.x + (goal.x - cam.x) * k, y: cam.y + (goal.y - cam.y) * k, z: cam.z }, data.bounds, limits, W, H, insets);
      baseDirty = true;
    }
    const RV = scene.reveal;
    if (RV) {
      const ph = revealPhase(now - RV.start, RV.galaxy, RV.lead);
      if (scene.star) scene.star.a = ph.star;
      RV.t = ph.t; baseDirty = true; active = true;
      if (ph.t >= 1) { scene.reveal = null; RV.done(true); }
    } else if (scene.star && scene.star.a < 1) { scene.star.a = 1; active = true; }
    if (scene.star) active = true; // scintillement de l'étoile du son
    if (scene.ghost && scene.ghost.a < 1) { scene.ghost.a = clamp01((now - scene.ghost.start) / 400); active = true; }
    if (scene.marker) { if (now > scene.marker.until) scene.marker = null; else active = true; }
    if (scene.playing) {
      const t = now / 1000, p = scene.playing;
      p.amp = 0.35 + 0.3 * Math.sin(t * 7.1) * Math.sin(t * 2.3) + 0.15 * Math.sin(t * 13.7);
      p.bins = [0, 1, 2, 3].map((k) => clamp01(0.45 + 0.35 * Math.sin(t * (5 + k * 1.7) + k) + 0.15 * Math.sin(t * 11.3 + k * 2)));
      active = true;
    }
    render(now);
    if (renderer.missingBuildable()) { baseDirty = true; active = true; }
    if (scene.hover) placeTip();
    if (clickSound.sound) placeSoundBtn();
    updateUi();
    if (active) kick();
  }
  /** En mouvement : le rendu reprend le calque du plan large au lieu de tout redessiner. */
  let forceMotion = false; // banc : mesurer les images d'un glisser
  const moving = () => Boolean(forceMotion || flightState || wheel || pinch || inertia || drag?.moved || performance.now() < gestureUntil);
  /** Bouton « Vue d'ensemble » et indice d'usage, selon l'état. */
  function updateUi() {
    const visible = Boolean(data) && !scene.hidden && !scene.reveal;
    let away = false;
    if (visible) { const ov = overview(); away = cam.z > ov.z * 1.15 || cam.z < ov.z / 1.15 || Math.abs(cam.x - ov.x) * cam.z > W * 0.12 || Math.abs(cam.y - ov.y) * cam.z > H * 0.12; }
    homeBtn.classList.toggle('is-shown', visible && away);
    storyBtn.classList.toggle('is-shown', visible && Boolean(recapPinned || (scene.route && scene.route.progress >= 1) || scene.star || scene.perso));
    // les commandes réservent leur place : les étiquettes de genre ne passent pas dessous
    const rr = root.getBoundingClientRect(), res = [];
    for (const b of actions.children) {
      if (!b.offsetWidth) continue;
      const q = b.getBoundingClientRect();
      res.push([Math.round(q.left - rr.left - 8), Math.round(q.top - rr.top - 8), Math.round(q.right - rr.left + 8), Math.round(q.bottom - rr.top + 8)]);
    }
    if (JSON.stringify(res) !== JSON.stringify(scene.reserved || [])) { scene.reserved = res; invalidate(); }
  }

  function render(now, flush = false) {
    const t0 = performance.now();
    if (baseDirty) {
      renderer.drawBase(baseCtx, scene, view(), { motion: moving() });
      baseDirty = false;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(base, 0, 0);
    renderer.drawOverlay(ctx, scene, view(), now);
    if (flush) ctx.getImageData(0, 0, 1, 1); // force le rendu effectif (mesure honnête)
    const ms = performance.now() - t0;
    // la première image (et la première après le chargement des polices) prépare les sprites de texte une fois :
    // elle est gardée à part (firstMs) pour que stats() décrive la boucle d'images
    if (!warmed) { warmed = true; firstMs = Math.round(ms * 10) / 10; } else stats.push(ms);
    return ms;
  }

  // ---------- taille et densité de pixels ----------
  function resize() {
    const w = root.clientWidth, h = root.clientHeight, d = screenDpr();
    if (w === W && h === H && d === dpr && canvas.width === Math.round(w * d)) return;
    W = w; H = h; dpr = d;
    canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
    base = makeCanvas(canvas.width, canvas.height); baseCtx = base.getContext('2d');
    if (data && W && H) {
      { const v = insetBox(W, H, insets); limits = zoomLimits(data.bounds, v.w, v.h); }
      // vue d'ensemble : le gros de la galaxie (centiles 2 à 98), pas les quelques artistes isolés aux bords
      // tant que personne n'a bougé, chaque redimensionnement recadre (projecteur branché après le chargement)
      if (!fitted || !moved) { cam = overview(); fitted = true; }
      cam = clampCamera(cam, data.bounds, limits, W, H, insets);
    }
    invalidate();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(root);
  let mq = null;
  const watchDpr = () => {
    mq?.removeEventListener('change', onDpr);
    mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener('change', onDpr);
  };
  function onDpr() { resize(); watchDpr(); }
  watchDpr();

  // ---------- chargement ----------
  function showStatus(kind) {
    status.dataset.kind = kind || '';
    statusText.textContent = kind === 'error' ? 'La galaxie ne s’est pas chargée.' : kind === 'loading' ? 'La galaxie se charge…' : '';
    status.classList.toggle('is-shown', Boolean(kind));
  }
  let loading = null;
  const load = () => (loading = (async () => {
    showStatus('loading');
    try {
      const fontWait = Promise.race([fontsReady().catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
      const res = await fetch(dataUrl, { cache: 'no-store' });
      if (destroyed) return false;
      if (!res.ok) throw new Error(`carte introuvable (${res.status})`);
      const raw = await res.json();
      await fontWait;
      if (destroyed) return false;
      data = prepareData(raw, genreColors); ovBounds = null;
      data.grid = buildGrid(data.nodes.map((n) => n.x), data.nodes.map((n) => n.y), 24);
      renderer = createRenderer({
        data, colors, fonts, coverUrl, onChange: invalidate,
        atlasUrl: new URL('covers-atlas.jpg', dataBase).pathname, atlasIndexUrl: new URL('covers-atlas.json', dataBase).pathname,
      });
      // le terrain se prépare avant la première image : stats() ne mesure que des images de la boucle
      prepMs = Math.round(renderer.prepare());
      fontsReady().then(() => { renderer?.clearText(); warmed = false; invalidate(); }).catch(() => {});
      for (const [ids, color] of pendingMine) setMine(ids, color);
      pendingMine = [];
      W = 0; resize();
      // options.keepLoading : la page garde « La galaxie se charge… » jusqu'à son propre fondu (api.loaded)
      if (!options.keepLoading) showStatus(null);
      root.classList.add('is-loaded'); // la galaxie entre en fondu (map-ui.css)
      root.dispatchEvent(new CustomEvent('map:ready'));
      return true;
    } catch (error) {
      console.error('carte : la galaxie ne se charge pas', error);
      if (!destroyed) showStatus('error');
      return false;
    }
  })());
  load();
  retryBtn.addEventListener('click', () => { if (!data) load(); });

  // ---------- son : un extrait de survol et une lecture au clic, jamais deux sons à la fois ----------
  const previews = new Map(); // trackId → { at, value: Promise }
  function getPreview(tid) {
    const hit = previews.get(tid);
    if (hit && performance.now() - hit.at < PREVIEW_TTL) return hit.value;
    const value = fetch(previewUrl(tid)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`extrait ${r.status}`))));
    previews.set(tid, { at: performance.now(), value });
    // ni un échec ni une réponse sans extrait (quota, URL périmée) ne restent : on redemandera au prochain survol
    value.then((j) => { if (!j?.preview && previews.get(tid)?.value === value) previews.delete(tid); }, () => previews.delete(tid));
    return value;
  }
  function makeVoice() {
    const el = new Audio(); el.preload = 'auto';
    let fade = null;
    return {
      el,
      fadeTo(v, ms) {
        if (fade) { cancelAnimationFrame(fade.raf); fade.done(); }
        const from = el.volume, t0 = performance.now();
        return new Promise((done) => {
          fade = { raf: 0, done };
          const step = () => {
            const t = ms > 0 ? clamp01((performance.now() - t0) / ms) : 1;
            el.volume = clamp(from + (v - from) * t, 0, 1);
            if (t < 1) fade.raf = requestAnimationFrame(step); else { fade = null; done(); }
          };
          step();
        });
      },
    };
  }
  const hoverVoice = makeVoice(), fullVoice = makeVoice();
  // aucun aperçu de survol tant que le lecteur du socle (dz) ou la carte elle-même joue (survol.js)
  const hostPlayer = options.dz ?? window.dz;
  const hover = createHoverPreview({ voice: hoverVoice, getPreview, dz: hostPlayer, busy: () => !fullVoice.el.paused });
  // le son du clic (ecoute.js) et son bouton pause, posé près de son étoile
  const soundBtn = document.createElement('button');
  soundBtn.type = 'button'; soundBtn.className = 'map-sound'; soundBtn.hidden = true;
  const clickSound = createClickSound({
    voice: fullVoice, getPreview, dz: hostPlayer, getTrack: options.getTrack,
    onChange(now, before) {
      if (now && now.idx !== before?.idx) setPlaying(now.idx);
      else if (!now && before?.mode === 'extrait') setPlaying(-1);
      soundBtn.hidden = !now;
      if (now) {
        soundBtn.innerHTML = now.paused ? ICON_PLAY : ICON_PAUSE;
        const who = data.nodes[now.idx].n;
        soundBtn.title = now.paused ? 'Reprendre' : 'Pause';
        soundBtn.setAttribute('aria-label', now.paused ? `Reprendre ${who}` : `Mettre ${who} en pause`);
        placeSoundBtn();
      }
      invalidate();
    },
  });
  soundBtn.addEventListener('click', () => clickSound.toggle());
  root.append(soundBtn);
  fullVoice.el.addEventListener('ended', () => clickSound.ended());
  // Échap coupe le son du clic même quand le clavier n'est plus sur la carte
  const onEscape = (e) => { if (e.key === 'Escape') clickSound.stop(); };
  document.addEventListener('keydown', onEscape);
  function placeSoundBtn() {
    const s = clickSound.sound;
    soundBtn.hidden = !s || Boolean(scene.hidden || scene.reveal);
    if (soundBtn.hidden) return;
    const n = data.nodes[s.idx];
    const p = renderer.placements.find((q) => q.idx === s.idx) || renderer.smallPlacements.find((q) => q.idx === s.idx);
    const half = p ? p.size / 2 : 6, m = 22;
    // sur le coin bas droit de la pochette, toujours dans le canvas
    const x = clamp(W / 2 + (n.x - cam.x) * cam.z + half + 6, m, Math.max(m, W - m));
    const y = clamp(H / 2 + (n.y - cam.y) * cam.z + half + 6, m, Math.max(m, H - m));
    soundBtn.style.transform = `translate(${Math.round(x - 18)}px, ${Math.round(y - 18)}px)`;
  }

  function setPlaying(idx, info) {
    if (idx < 0) scene.playing = null;
    else { const n = data.nodes[idx]; scene.playing = { idx, title: info?.title || n.t || '', artist: info?.artist || n.n, amp: 0, bins: [0, 0, 0, 0] }; }
    refreshSets(); invalidate();
  }
  // Le lecteur du socle annonce le titre qui joue : l'anneau suit s'il est sur la carte.
  const onTrackChange = (e) => {
    if (!data) return;
    const d = e.detail || {};
    const idx = data.byTrack.get(Number(d.id));
    if (idx !== undefined) setPlaying(idx, { title: d.title, artist: d.artist });
  };
  window.addEventListener('track:change', onTrackChange);
  /** Le lecteur de l'hôte annonce son titre : l'anneau « en lecture » le suit s'il est sur la carte, sinon s'efface. */
  function nowPlaying(trackId, info = {}) {
    if (!data) return;
    const idx = trackId == null ? undefined : data.byTrack.get(Number(trackId));
    if (idx === undefined) { if (scene.playing) setPlaying(-1); return; }
    setPlaying(idx, info);
  }

  // ---------- survol ----------
  function setHover(idx) {
    const cur = scene.hover ? scene.hover.idx : -1;
    if (idx === cur) return;
    clearTimeout(hoverTimer);
    if (idx < 0) {
      scene.hover = null; tip.style.opacity = '0'; canvas.style.cursor = drag?.moved ? 'grabbing' : 'grab';
      hover.stop();
      if (hoverFocus >= 0) { hoverFocus = -1; updateFocus(); }
    } else {
      showTip(idx);
      canvas.style.cursor = 'pointer';
      if (cur >= 0) hover.stop();
      if (hoverFocus >= 0) { hoverFocus = -1; updateFocus(); }
      hoverTimer = setTimeout(() => { if (scene.hover?.idx === idx) { hover.play(data.nodes[idx].tid); hoverFocus = idx; updateFocus(); } }, HOVER_DELAY);
    }
    kick();
  }
  /** Survol (ou toucher) : agrandit l'artiste, pose l'info-bulle et l'annonce aux lecteurs d'écran. */
  function showTip(idx) {
    scene.hover = { idx, k: 0, start: performance.now() };
    const n = data.nodes[idx];
    tipName.textContent = n.n; tipTitle.textContent = n.t || '';
    tipW = tip.offsetWidth; tipH = tip.offsetHeight; // vraie taille, mesurée une fois par artiste
    tip.style.opacity = '1';
    live.textContent = n.t ? `${n.n}, ${n.t}` : n.n;
    placeTip();
  }
  function placeTip() {
    const h = scene.hover; if (!h) return;
    const n = data.nodes[h.idx];
    const p = renderer.placements.find((q) => q.idx === h.idx) || renderer.smallPlacements.find((q) => q.idx === h.idx);
    const sx = W / 2 + (n.x - cam.x) * cam.z, sy = H / 2 + (n.y - cam.y) * cam.z;
    const half = p ? hoverSize(p, h.k) / 2 : 6, m = 8;
    // dans le canvas en largeur ; au-dessus de l'étoile, ou dessous s'il manque la place en haut
    const x = clamp(sx, m + tipW / 2, Math.max(m + tipW / 2, W - m - tipW / 2));
    const above = sy - half - 10 - tipH >= m;
    const y = above ? sy - half - 10 : Math.min(sy + half + 10, H - m - tipH);
    tip.style.transform = `translate(${Math.round(x - tipW / 2)}px, ${Math.round(above ? y - tipH : y)}px)`;
  }
  const hitAt = (sx, sy) => filterHit(scene.hidden || scene.reveal ? -1 : hitTest({ nodes: data.nodes, grid: data.grid, cam, W, H, placements: renderer.placements, small: renderer.smallPlacements, hover: scene.hover }, sx, sy));
  // filtre actif : seules les pochettes retenues se survolent et se jouent
  const filterHit = (i) => (i >= 0 && scene.filter && scene.filter.fade.to > 0 && !scene.filter.set.has(i) ? -1 : i);

  // ---------- voisins d'un artiste ----------
  const mixIdxs = (ids) => (ids || []).map((id) => data.byId.get(id)).filter((i) => i !== undefined).slice(0, 24);
  function updateFocus() {
    const idx = hoverFocus >= 0 ? hoverFocus : clickFocus;
    const cur = scene.focus;
    if (idx < 0) { if (cur) cur.leaving = true; refreshSets(); invalidate(); return; }
    if (cur && cur.idx === idx && !cur.leaving) return;
    // mix Deezer déjà en mémoire (clic précédent) : affiché tout de suite
    scene.focus = { ...focusNeighbours(data, idx, []), a: 0, leaving: false };
    const known = deezer.cachedMix(data.nodes[idx].id);
    known?.then((ids) => { if (scene.focus?.idx === idx && ids.length) { scene.focus = { ...focusNeighbours(data, idx, mixIdxs(ids)), a: scene.focus.a, leaving: false }; refreshSets(); invalidate(); } });
    refreshSets(); invalidate();
  }
  /** Clic : les voisins restent allumés, et le mix Deezer de l'artiste s'y ajoute si la session est connectée. */
  async function focusClick(idx) {
    clickFocus = idx; updateFocus();
    if (idx < 0) return;
    const n = data.nodes[idx];
    let ids = [];
    try { ids = await deezer.mix(n.id, n.tid); } catch (e) { console.warn('carte : le mix Deezer ne répond pas', e); }
    if (!ids.length || clickFocus !== idx || destroyed) return;
    const a = scene.focus?.idx === idx ? scene.focus.a : 0;
    if (hoverFocus < 0 || hoverFocus === idx) { scene.focus = { ...focusNeighbours(data, idx, mixIdxs(ids)), a, leaving: false }; refreshSets(); invalidate(); }
  }

  // ---------- clic ----------
  function select(idx) {
    const n = data.nodes[idx], t = performance.now();
    if (lastSelect.idx === idx && t - lastSelect.at < SELECT_REPEAT_MS) return false;
    lastSelect = { idx, at: t };
    // le clic remplace l'extrait de survol : le minuteur du survol ne doit plus lancer d'extrait par-dessus la lecture
    clearTimeout(hoverTimer);
    hover.stop(); // et l'extrait de survol déjà lancé se tait (sans lecteur du socle, le clic joue lui aussi un extrait)
    if (scene.hover?.idx === idx) { hoverFocus = idx; updateFocus(); }
    const detail = { artistId: n.id, trackId: n.tid || null };
    window.dispatchEvent(new CustomEvent('map:select', { detail }));
    container.dispatchEvent(new CustomEvent('map:select', { detail }));
    clickSound.click(idx, n.tid);
    return true;
  }

  // ---------- gestes ----------
  const pointers = new Map();
  let drag = null, pinch = null;
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function stopMotion() {
    wheel = null; inertia = null;
    if (scene.route) scene.route.follow = false;
    if (flightState) { const f = flightState; flightState = null; f.done(false); }
  }
  function startPinch() {
    const [a, b] = [...pointers.values()];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    pinch = { dist: Math.max(10, Math.hypot(a[0] - b[0], a[1] - b[1])), world: toWorld(cam, W, H, mid[0], mid[1]), z: cam.z };
  }
  function onDown(e) {
    if (!data || scene.hidden || (e.pointerType === 'mouse' && e.button !== 0)) return;
    inertia = null;
    try { canvas.setPointerCapture(e.pointerId); } catch {} // pointeur déjà relâché ou synthétique
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 1) { const [x, y] = local(e); drag = { x, y, cam: { ...cam }, moved: false, slop: CLICK_SLOP[e.pointerType] ?? 6, trail: [[performance.now(), x, y]] }; }
    else if (pointers.size === 2) { drag = null; startPinch(); stopMotion(); setHover(-1); }
  }
  function onMove(e) {
    if (!data) return;
    const pt = local(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, pt);
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const z = clamp(pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.dist, limits.min, limits.max);
      cam = clampCamera({ x: pinch.world[0] - (mid[0] - W / 2) / z, y: pinch.world[1] - (mid[1] - H / 2) / z, z }, data.bounds, limits, W, H, insets);
      moved = true; invalidate();
      return;
    }
    if (drag && pointers.has(e.pointerId)) {
      const dx = pt[0] - drag.x, dy = pt[1] - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > drag.slop) { drag.moved = true; stopMotion(); setHover(-1); canvas.style.cursor = 'grabbing'; }
      if (drag.moved) {
        cam = clampCamera({ x: drag.cam.x - dx / cam.z, y: drag.cam.y - dy / cam.z, z: cam.z }, data.bounds, limits, W, H, insets);
        moved = true; invalidate();
        const now = performance.now(); drag.trail.push([now, pt[0], pt[1]]);
        while (drag.trail.length > 2 && now - drag.trail[0][0] > 100) drag.trail.shift();
      }
      return;
    }
    if (e.pointerType === 'mouse' && !e.buttons) setHover(hitAt(pt[0], pt[1]));
  }
  function onUp(e, cancelled = false) {
    if (!pointers.has(e.pointerId)) return;
    const pt = local(e);
    const wasClick = !cancelled && drag && !drag.moved && pointers.size === 1;
    // élan : vitesse des 100 dernières ms du glisser, si le doigt (ou la souris) bougeait encore au relâché
    if (!cancelled && drag?.moved && pointers.size === 1 && drag.trail?.length > 1 && !reducedMotion()) {
      const now = performance.now(), a = drag.trail[0], dt = now - a[0];
      if (dt > 0 && dt < 160) {
        const vx = (pt[0] - a[1]) / dt, vy = (pt[1] - a[2]) / dt;
        if (Math.hypot(vx, vy) > 0.25) inertia = { vx, vy, last: now, start: now };
      }
    }
    pointers.delete(e.pointerId);
    if (wasClick) {
      const idx = hitAt(pt[0], pt[1]);
      if (idx >= 0) { if (select(idx)) focusClick(idx); if (e.pointerType === 'touch') tapTip(idx); }
      else {
        clickSound.stop(); if (clickFocus >= 0) focusClick(-1); // clic sur le fond : le son du clic se tait
        if (phone() && scene.hover) { scene.hover = null; tip.style.opacity = '0'; kick(); } // et la feuille se ferme
      }
    }
    if (pointers.size === 1) {
      // On lève un doigt d'un pincement : l'autre continue de glisser, sans compter comme un clic.
      pinch = null; const [x, y] = [...pointers.values()][0];
      drag = { x, y, cam: { ...cam }, moved: true, slop: 0, trail: [[performance.now(), x, y]] };
    } else if (!pointers.size) { drag = null; pinch = null; canvas.style.cursor = scene.hover ? 'pointer' : 'grab'; invalidate(); }
  }
  /** Au doigt, pas de survol : l'info-bulle de l'artiste touché reste visible un instant. */
  function tapTip(idx) {
    clearTimeout(hoverTimer); clearTimeout(tapTimer);
    showTip(idx); kick();
    if (phone()) return; // sur téléphone, la feuille de l'artiste reste ouverte jusqu'au toucher suivant
    tapTimer = setTimeout(() => { if (scene.hover?.idx === idx) { scene.hover = null; tip.style.opacity = '0'; kick(); } }, TAP_TIP_MS);
  }
  function onWheel(e) {
    if (!data) return;
    e.preventDefault();
    if (scene.hidden) return;
    const [sx, sy] = local(e);
    if (flightState) { const f = flightState; flightState = null; f.done(false); }
    inertia = null; moved = true;
    // Pavé tactile : deux doigts déplacent (pas horizontal, ou petits pas fractionnaires) ; une molette de souris donne
    // des crans entiers de 100 environ. Le pincement du pavé arrive avec ctrlKey : on le zoome plus vite.
    const trackpadPan = !e.ctrlKey && e.deltaMode === 0 && (e.deltaX !== 0 || !Number.isInteger(e.deltaY) || Math.abs(e.deltaY) < 40);
    if (trackpadPan) {
      wheel = null;
      cam = clampCamera({ x: cam.x + e.deltaX / cam.z, y: cam.y + e.deltaY / cam.z, z: cam.z }, data.bounds, limits, W, H, insets);
      gestureUntil = performance.now() + 150; clearTimeout(gestureTimer); gestureTimer = setTimeout(invalidate, 170);
      setHover(-1); invalidate();
      return;
    }
    const from = wheel ? wheel.target : cam.z;
    wheel = { target: clamp(from * wheelFactor(e.ctrlKey ? e.deltaY * 4 : e.deltaY, e.deltaMode), limits.min, limits.max), sx, sy };
    setHover(-1);
    kick();
  }
  const onLeave = (e) => { if (e.pointerType === 'mouse' && !pointers.size) setHover(-1); };
  const onUpEv = (e) => onUp(e), onCancel = (e) => onUp(e, true);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUpEv);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  // ---------- clavier ----------
  /** Artiste le plus proche du centre de l'écran, à moins de 60 px ; -1 sinon. */
  function centerArtist() {
    let best = -1, bd = 60 * 60;
    for (let i = 0; i < data.nodes.length; i++) {
      const n = data.nodes[i], dx = (n.x - cam.x) * cam.z, dy = (n.y - cam.y) * cam.z, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  function goOverview() {
    if (!data) return Promise.resolve(false);
    return startFlight(overview()).then((ok) => { if (ok) moved = false; return ok; });
  }
  function onKey(e) {
    if (!data || scene.hidden || scene.reveal || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.target !== canvas && e.key !== 'Escape') return; // les boutons gardent Entrée et les flèches
    const step = 0.2, pan = (dx, dy) => {
      moved = true;
      startFlight({ x: cam.x + (dx * W * step) / cam.z, y: cam.y + (dy * H * step) / cam.z, z: cam.z }, 220).then((ok) => { if (ok) { const i = centerArtist(); if (i >= 0) setHover(i); } });
    };
    const zoom = (f) => { stopMotion(); moved = true; wheel = { target: clamp((wheel ? wheel.target : cam.z) * f, limits.min, limits.max), sx: W / 2, sy: H / 2 }; setHover(-1); kick(); };
    switch (e.key) {
      case 'ArrowLeft': pan(-1, 0); break;
      case 'ArrowRight': pan(1, 0); break;
      case 'ArrowUp': pan(0, -1); break;
      case 'ArrowDown': pan(0, 1); break;
      case '+': case '=': zoom(1.6); break;
      case '-': case '_': zoom(1 / 1.6); break;
      case 'Escape': goOverview(); break;
      case 'Enter': case ' ': {
        const i = scene.hover ? scene.hover.idx : centerArtist();
        if (i >= 0 && select(i)) focusClick(i);
        break;
      }
      default: return;
    }
    e.preventDefault();
  }
  root.addEventListener('keydown', onKey);
  homeBtn.addEventListener('click', () => { goOverview(); canvas.focus({ preventScroll: true }); });
  // « Partager en story » : la feuille de partage du récap de 30 s (recap-sheet.js) ; l'ancienne image fixe reste
  // derrière map.story() pour le mode essai
  /** Ouvre la feuille du récap par-dessus la carte (bouton « Mon récap 2026 », ou adresse #/galaxie?recap). */
  async function openRecap() {
    if (!(await loading)) return null;
    return (await import('./recap-sheet.js')).openRecapSheet(root, api, { returnFocus: storyBtn });
  }
  storyBtn.addEventListener('click', () => openRecap());
  // proposition en module qui tourne en boucle : un clic, un glisser ou la molette la met en pause (voir interact)
  const persoInteract = () => { const P = scene.perso; if (P?.mod?.interact) P.mod.interact(P, performance.now()); };
  canvas.addEventListener('pointerdown', persoInteract);
  canvas.addEventListener('wheel', persoInteract, { passive: true });
  // ---------- galaxie personnelle, à l'essai (?perso=A|B|C, voir perso.js) ----------
  let persoArtists = null;
  /** Goûts de démo : profil local du compte de l'équipe (perso.json), sinon favoris Deezer connectés, sinon profil simulé. */
  /**
   * Filtre de « Ma galaxie » : les pochettes des artistes donnés (indices de nœuds) restent nettes, grossissent et portent
   * un halo violet, tout le reste descend à 20 % d'opacité, en fondu de 300 ms ; null l'enlève.
   */
  function setFilter(idxs, { frame = false } = {}) {
    const from = scene.filterA || 0;
    if (frame && idxs?.length && data) {
      // les pochettes retenues entières dans la zone libre, et au moins FILTER_TOP px sous le haut (barre des onglets)
      const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      for (const i of idxs) { const n = data.nodes[i]; if (!n) continue; b.minX = Math.min(b.minX, n.x); b.maxX = Math.max(b.maxX, n.x); b.minY = Math.min(b.minY, n.y); b.maxY = Math.max(b.maxY, n.y); }
      const ins = { ...(insets || {}), top: Math.max(insets?.top || 0, FILTER_TOP) }, v = insetBox(W, H, ins), f = fitCamera(b, v.w, v.h, 0.08);
      startFlight(centerIn(f.x, f.y, f.z, W, H, ins));
    }
    if (!idxs) { if (scene.filter) { scene.filter.fade = { from, to: 0, t0: performance.now() }; } }
    else scene.filter = { set: new Set(idxs), fade: { from: scene.filter ? from : 0, to: 1, t0: performance.now() } };
    refreshSets(); invalidate();
  }
  /**
   * Son trouvé : l'étoile de l'artiste porte la pochette du titre (src, déjà passée par /socle/img), son titre et son
   * extrait, même quand l'artiste est déjà sur la carte avec une autre pochette.
   */
  async function setTrackCover(artistId, src, track = null) {
    if (!(await loading) || !src) return false;
    const idx = data.byId.get(Number(artistId));
    if (idx === undefined) return false;
    const n = data.nodes[idx], key = `track-${Number(artistId)}`;
    guestCovers.set(key, src);
    n.c = key;
    if (track?.title || track?.title_short) n.t = track.title_short || track.title;
    if (Number(track?.id)) n.tid = Number(track.id);
    invalidate();
    return true;
  }
  async function persoTastes() {
    if (persoArtists) return persoArtists;
    try { const r = await fetch(new URL('perso.json', dataBase).pathname, { cache: 'no-store' }); if (r.ok) { const j = await r.json(); if (j.artists?.length) return (persoArtists = { source: j.source || 'profil', artists: j.artists }); } } catch { /* repli */ }
    try { const mm = await deezer.mine(); if (mm && mm.all.length) return (persoArtists = { source: 'deezer', artists: mm.all.map((id) => ({ id, w: 1 })) }); } catch { /* repli */ }
    const r = await fetch(profileUrl, { cache: 'no-store' });
    const j = r.ok ? await r.json() : { artists: [] };
    return (persoArtists = { source: 'simulé', artists: (j.artists || []).map((a) => ({ id: Number(a.id), w: 1 })) });
  }
  function persoClear(P, now) {
    const N = data.nodes, M = P.model;
    if (!P.clear) P.clear = M.idxs.map((i) => ({ x: N[i].x, y: N[i].y, r: 70 + 50 * (M.w.get(i) / M.wmax), t: 0 }));
    if (scene.route && P.routeRef !== scene.route) { const pts = scene.route.pts; for (let k = 0; k < pts.length; k += 3) P.clear.push({ x: pts[k][0], y: pts[k][1], r: 46, t: now + k * 6 }); }
    if (scene.star && P.starRef !== scene.star.idx) { const n = N[scene.star.idx]; P.clear.push({ x: n.x, y: n.y, r: 90, t: now }); }
    P.routeRef = scene.route; P.starRef = scene.star ? scene.star.idx : -1;
    P.explored = exploredShare(N, P.clear.map((p) => [p.x, p.y, p.r * 0.8]));
  }
  /**
   * Active une proposition ('A' | 'B' | 'C') ou rien (null) ; cadre mes artistes pour A et B.
   * instant : cadrage posé d'un coup et constellation déjà allumée (arrivée sur « Ma galaxie », carte encore cachée).
   */
  async function setPerso(kind, { instant = false } = {}) {
    if (!(await loading)) return null;
    const k = persoKind(kind);
    if (!k) { scene.perso = null; refreshSets(); invalidate(); return null; }
    const t = await persoTastes();
    const model = buildPerso(data, t.artists);
    if (EXTRA_KINDS.includes(k)) {
      // proposition en module (perso-<lettre>.js) : elle part de la galaxie 2D, vue d'ensemble, prise en image juste avant
      let mod;
      try { mod = await import(`./perso-${k.toLowerCase()}.js`); } catch (e) { console.warn(`carte : la proposition ${k} ne se charge pas`, e); return null; }
      scene.perso = null; refreshSets(); invalidate();
      await startFlight(overview(), 700);
      const flat = await flatView();
      scene.perso = { kind: k, model, source: t.source, mod, flat, data, t0: performance.now() };
      refreshSets(); invalidate();
      return { kind: k, source: t.source, artists: model.idxs.length, title: mod.title(model, scene.perso) };
    }
    scene.perso = { kind: k, model, source: t.source, clear: null, explored: 0, routeRef: undefined, starRef: undefined, t0: instant ? 0 : performance.now() };
    if (k === 'B') persoClear(scene.perso, 0);
    refreshSets(); invalidate();
    if (!isRelief(k) && model.idxs.length) {
      const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      for (const i of model.idxs) { const n = data.nodes[i]; b.minX = Math.min(b.minX, n.x); b.maxX = Math.max(b.maxX, n.x); b.minY = Math.min(b.minY, n.y); b.maxY = Math.max(b.maxY, n.y); }
      if (instant) { stopMotion(); cam = clampCamera(fitIn(b, 0.18), data.bounds, limits, W, H, insets); moved = true; refreshSets(); invalidate(); }
      else startFlight(fitIn(b, 0.18));
    }
    return { kind: k, source: t.source, artists: model.idxs.length, title: persoTitle(k, model, scene.perso.explored) };
  }

  /** Image 2D de la vue courante (pochettes, quartiers), sans rien de personnel : départ des propositions en module. */
  async function flatView() {
    const v = { W, H, dpr, cam: { ...cam } };
    const cv = makeCanvas(Math.max(1, Math.round(W * dpr)), Math.max(1, Math.round(H * dpr))), c = cv.getContext('2d');
    const still = { ...scene, perso: null, hover: null, focus: null, layers: [], dim: 0, route: null, ghost: null };
    const ids = renderer.prefetch(v, still);
    const t0 = performance.now();
    while (!ids.every((id) => renderer.hasImage(id)) && performance.now() - t0 < 2500) await new Promise((r) => setTimeout(r, 50));
    renderer.drawBase(c, still, v, { budgetMs: Infinity, noStill: true });
    return { cv, W, H, dpr, cam: v.cam };
  }

  /** Infos de la ligne de titre de la story : titre du trajet, ou genres de départ et d'arrivée, ou artiste de l'étoile. */
  function storyInfo() {
    const P = scene.perso;
    if (P?.mod) return { title: P.mod.title(P.model, P), stats: P.mod.stats?.(P.model, P) || '', loop: Boolean(P.mod.loop), loopMs: P.mod.loopMs?.({ ...P, story: true }), full: Boolean(P.mod.storyFull) };
    if (P) return { title: persoTitle(P.kind, P.model, P.explored), loop: isRelief(P.kind) };
    const R = scene.route, gname = (i) => data.genres?.[data.nodes[i].g] || '';
    if (R && R.idxs?.length) return { title: R.title, from: gname(R.idxs[0]), to: gname(R.idxs[R.idxs.length - 1]) };
    if (scene.star) return { artist: data.nodes[scene.star.idx].n };
    return {};
  }
  async function openStoryNow(info) {
    if (!(await loading)) return null;
    const mod = await import('./story.js');
    return mod.openStory(root, api, { ...storyInfo(), ...(info || {}) });
  }

  // ---------- coutures ----------
  function startFlight(target, duration) {
    stopMotion();
    setHover(-1); // la souris ne bouge pas, mais ce qu'elle survolait s'en va
    const to = clampCamera(target, data.bounds, limits, W, H, insets);
    const path = flight(cam, to, W || 1);
    // mouvement réduit (réglage du système) : un vol dure 200 ms au plus
    const dur = reducedMotion() ? Math.min(200, duration ?? path.duration) : duration ?? path.duration;
    moved = true;
    renderer.prefetch({ W, H, dpr, cam: to }, scene);
    return new Promise((resolve) => {
      flightState = { path, start: performance.now(), dur, done: resolve };
      kick();
    });
  }

  async function flyTo(artistId, opts = {}) {
    if (!(await loading)) return false;
    const idx = data.byId.get(Number(artistId));
    if (idx === undefined) { console.warn(`carte : l’artiste ${artistId} n’est pas sur la carte`); return false; }
    const n = data.nodes[idx];
    scene.highlight = idx; scene.marker = null; refreshSets(); invalidate();
    const arrived = await startFlight({ x: n.x, y: n.y, z: districtZoom(W, H) }, opts.duration);
    if (arrived && scene.highlight === idx) { const now = performance.now(); scene.marker = { idx, start: now, until: now + 3000 }; kick(); }
    return arrived;
  }

  /**
   * Trajet : dessine tout de suite avec les artistes présents ; les absents de la carte sont posés comme invités près de
   * leurs artistes similaires (API Deezer du socle, window.dz), puis le trajet est redessiné, sans animation, par eux.
   */
  let routeCalls = 0;
  async function showRoute(artistIds, opts = {}) {
    const call = ++routeCalls;
    if (!(await loading)) return false;
    const missing = [...new Set((artistIds || []).map(Number))].filter((id) => id && !data.byId.has(id));
    const placing = missing.length ? placeMissing(missing) : null;
    const done = drawRoute(artistIds, opts);
    if (placing) {
      Promise.all([placing, done]).then(() => {
        const placed = missing.filter((id) => data.byId.has(id));
        if (placed.length < missing.length) console.warn(`carte : ${missing.length - placed.length} artiste(s) du trajet ne sont pas sur la carte`);
        if (placed.length && call === routeCalls) drawRoute(artistIds, { ...opts, animate: false, camera: null, ghost: false });
      });
    }
    return done;
  }
  const guestTries = new Map(); // id d'artiste → promesse de sa place (une seule recherche par artiste)
  function placeMissing(ids) {
    const dz = globalThis.window?.dz;
    if (typeof dz?.data?.api !== 'function') return Promise.resolve(false);
    for (const id of ids) if (!guestTries.has(id)) guestTries.set(id, guestFromApi(dz, id));
    const cap = new Promise((r) => setTimeout(r, GUEST_WAIT_MS));
    return Promise.race([Promise.all(ids.map((id) => guestTries.get(id))), cap]);
  }
  async function guestFromApi(dz, id) {
    const api = (path) => Promise.resolve().then(() => dz.data.api(path)).catch(() => null);
    const [rel, a] = await Promise.all([api(`artist/${id}/related?limit=50`), api(`artist/${id}`)]);
    if (!a?.name) return false;
    const near = (rel?.data || []).map((x) => Number(x.id)).filter((x) => data.byId.has(x));
    const src = a.picture_big || a.picture_medium || '';
    return addGuest({ id, name: a.name, fans: a.nb_fan, near, cover: src ? '/socle/img?u=' + encodeURIComponent(src) : undefined });
  }

  async function drawRoute(artistIds, opts = {}) {
    // caméra par défaut d'un trajet animé : A, cadrer tout le voyage puis dessiner (lisible au projecteur) ;
    // camera: null garde la caméra en place
    const { ghost = true, animate = true } = opts;
    const camera = opts.camera === undefined ? (animate ? 'A' : null) : opts.camera;
    if (!(await loading)) return false;
    if (routeState) { const r = routeState; routeState = null; r.resolve(false); }
    const my = ++routeSeq;
    const idxs = (artistIds || []).map((id) => data.byId.get(Number(id))).filter((i) => i !== undefined);
    if (!idxs.length) { scene.route = null; scene.ghost = null; refreshSets(); invalidate(); return true; }
    if (scene.hidden) show();
    const prev = scene.route;
    const r = buildRoute(data.nodes, idxs);
    const defDur = opts.duration ?? clamp(700 + r.total * 3, 900, 3500);
    const fitCam = () => { const v = insetBox(W, H, insets); return fitIn(r.bounds, 0.25, districtZoom(v.w, v.h) * 1.2); };
    /** Pose le trajet et le dessine en dur ms ; résolue à la fin du dessin. */
    const begin = (dur, follow = false) => {
      const now = performance.now();
      scene.ghost = ghost && prev ? { pts: prev.pts, a: animate ? 0 : 1, start: now } : null;
      const route = { ...r, progress: animate ? 0 : 1, start: now, dur, follow, title: opts.title || null };
      scene.route = route;
      refreshSets(); invalidate();
      if (!animate) return Promise.resolve(true);
      // la fin se calcule à l'horloge : si aucune image n'est rendue (onglet en arrière-plan, navigateur sans écran),
      // ce minuteur termine le dessin à l'heure prévue
      return new Promise((resolve) => {
        const state = { resolve };
        routeState = state;
        setTimeout(() => {
          if (scene.route === route) route.progress = 1;
          if (routeState === state) { routeState = null; resolve(true); }
          invalidate();
        }, dur + 30);
      });
    };
    const still = () => my === routeSeq && !destroyed;

    if (!animate || !camera) {
      const drawn = begin(defDur);
      if (!(opts.fit || camera)) return drawn;
      const f = fitCam();
      const flown = animate ? startFlight(f) : (cam = clampCamera(f, data.bounds, limits, W, H, insets), invalidate(), Promise.resolve(true));
      const [a, b] = await Promise.all([drawn, flown]);
      return a && b;
    }
    if (camera === 'B') {
      // caméra B : on se pose sur le départ, la caméra suit la tête du trajet, puis recule sur tout le voyage
      const zf = districtZoom(W, H) * 0.6, [x0, y0] = r.pts[0];
      if (!(await startFlight(centerIn(x0, y0, zf, W, H, insets))) || !still()) return false;
      const dur = opts.duration ?? clamp((r.total * zf) / 0.42, 2500, 9000);
      if (!(await begin(dur, true)) || !still()) return false;
      return startFlight(fitCam());
    }
    // caméras A et C : cadrer tout le voyage, puis dessiner
    if (!(await startFlight(fitCam())) || !still()) return false;
    if (!(await begin(defDur)) || !still()) return false;
    if (camera !== 'C') return true;
    // caméra C : plongée sur chaque escale, puis retour au plan large
    const focus = (opts.focus || []).map((id) => data.byId.get(Number(id))).filter((i) => i !== undefined);
    for (const i of diveStops(idxs, focus)) {
      const n = data.nodes[i];
      if (!(await startFlight({ x: n.x, y: n.y, z: districtZoom(W, H) }, opts.diveMs)) || !still()) return false;
      const t = performance.now(); scene.marker = { idx: i, start: t, until: t + 1500 }; kick();
      await wait(opts.holdMs ?? 1100);
      if (!still()) return false;
    }
    return startFlight(fitCam());
  }

  /**
   * L'étoile du son trouvé se pose à sa place sur fond noir, puis la galaxie apparaît autour, sans autre geste.
   * variant A : une onde part de l'étoile ; B : les continents s'allument du plus proche au plus loin ;
   * C : la caméra part de tout près de l'étoile et recule pendant que la galaxie se révèle.
   * play : joue le titre phare de l'artiste (lecteur du socle, sinon l'extrait).
   */
  // la galaxie naît autour de l'étoile : la caméra finale est centrée sur elle (ou la pose au point at, en fractions du
  // canvas ; at = 'fit' : la vue d'ensemble, l'étoile reste où elle est), assez loin pour montrer toutes les îles (sans descendre sous 60 % du zoom de la vue d'ensemble)
  function revealCamera(n, at) {
    if (at && typeof at === 'object' && at.zoom) {
      // cadrage resserré : zoom × la vue d'ensemble, l'étoile posée au point (x, y) du canvas
      const z = Math.min(limits.max, overview().z * at.zoom), ax = (at.x ?? 0.5) - 0.5, ay = (at.y ?? 0.5) - 0.5;
      return clampCamera({ x: n.x - (ax * W) / z, y: n.y - (ay * H) / z, z }, data.bounds, limits, W, H, insets);
    }
    if (at === 'fit') {
      // la vue d'ensemble un peu reculée, l'étoile là où elle vit ; remontée si elle tombe trop près du bas (son nom dessous)
      const ov = overview(), z = ov.z * 0.9;
      const sy = H / 2 + (n.y - ov.y) * z, room = H - 110;
      return clampCamera({ x: ov.x, y: sy > room ? ov.y + (sy - room) / z : ov.y, z }, data.bounds, limits, W, H, insets);
    }
    const ov = overview(), b = coreBounds(data.nodes, 0.002, 0.998);
    const half = { x: Math.max(n.x - b.minX, b.maxX - n.x) * 1.08, y: Math.max(n.y - b.minY, b.maxY - n.y) * 1.08 };
    const zc = Math.min(W / (2 * Math.max(1, half.x)), H / (2 * Math.max(1, half.y)));
    const z = Math.min(ov.z, Math.max(ov.z * 0.6, zc));
    const ax = at ? at.x - 0.5 : 0, ay = at ? at.y - 0.5 : 0;
    return clampCamera({ x: n.x - (ax * W) / z, y: n.y - (ay * H) / z, z }, data.bounds, limits, W, H, insets);
  }
  /** Où se posera l'étoile de reveal(artistId, { at }), en pixels du canvas (null si l'artiste est absent). */
  async function revealSpot(artistId, at) {
    if (!(await loading)) return null;
    const idx = data.byId.get(Number(artistId));
    if (idx === undefined) return null;
    const n = data.nodes[idx], c = revealCamera(n, at);
    // cover : taille naturelle de la pochette de l'artiste à ce zoom (celle que la carte lui donne, pochette forcée)
    return { x: W / 2 + (n.x - c.x) * c.z, y: H / 2 + (n.y - c.y) * c.z, z: c.z, cover: Math.max(28, coverWant(n.pop, c.z)), width: W, height: H };
  }

  async function reveal(artistId, opts = {}) {
    if (!(await loading)) return false;
    const idx = data.byId.get(Number(artistId));
    if (idx === undefined) { console.warn(`carte : l’artiste ${artistId} n’est pas sur la carte`); return false; }
    const my = ++revealSeq;
    if (scene.reveal) { const old = scene.reveal; scene.reveal = null; old.done(false); }
    stopMotion(); setHover(-1);
    const kind = ['A', 'B', 'C'].includes(opts.variant) ? opts.variant : 'A';
    // mouvement réduit : l'étoile puis la galaxie en fondus courts
    const calm = reducedMotion();
    const n = data.nodes[idx], galaxy = calm ? 400 : opts.duration ?? REVEAL.galaxy, lead = calm ? 250 : opts.lead ?? REVEAL.star;
    moved = true;
    const over = revealCamera(n, opts.at);
    cam = kind === 'C' ? clampCamera({ x: n.x, y: n.y, z: Math.min(limits.max, districtZoom(W, H) * 1.6) }, data.bounds, limits, W, H, insets) : over;
    scene.hidden = false;
    // cover : l'étoile entoure la pochette de l'artiste (arrivée) ; label : nom dessous ('below'), à droite ('right'),
    // ou du côté qui cache le moins de pochettes voisines ('auto')
    scene.star = { idx, a: 0, cover: opts.cover || 0, label: ['right', 'auto'].includes(opts.label) ? opts.label : 'below' };
    scene.highlight = -1; scene.marker = null;
    let done;
    const finished = new Promise((r) => { done = r; });
    scene.reveal = { kind, t: 0, idx, order: kind === 'B' ? continentOrder(data.continents, n.x, n.y) : null, start: performance.now(), galaxy, lead, done };
    refreshSets(); invalidate();
    if (opts.play) select(idx);
    if (kind === 'C') {
      await wait(lead);
      if (my === revealSeq && scene.reveal) startFlight(over, galaxy);
    }
    return finished;
  }

  /** Carte noire : rien que le fond (étape 1, avant le son trouvé). */
  function hide() {
    ++revealSeq; ++routeSeq;
    if (scene.reveal) { const old = scene.reveal; scene.reveal = null; old.done(false); }
    if (routeState) { const r = routeState; routeState = null; r.resolve(false); }
    stopMotion(); setHover(-1);
    hoverFocus = -1; clickFocus = -1; scene.focus = null;
    scene.hidden = true; scene.star = null; scene.route = null; scene.ghost = null; scene.highlight = -1; scene.marker = null;
    if (data) { cam = clampCamera(overview(), data.bounds, limits, W, H, insets); refreshSets(); }
    moved = false;
    invalidate();
  }
  /**
   * Ajoute un artiste absent de la carte (un invité), posé dans le trou le plus proche d'un artiste connu :
   * le premier de near (artistes similaires) présent sur la carte, sinon le plus suivi du genre, sinon le plus suivi de tous.
   * Renvoie true si l'artiste est sur la carte après l'appel (déjà présent ou ajouté).
   * @param {{ id: number, name: string, title?: string, trackId?: number, cover?: string, fans?: number, near?: number[], genre?: string }} g
   */
  async function addGuest(g) {
    if (!(await loading)) return false;
    const id = Number(g?.id);
    if (!id) return false;
    if (data.byId.has(id)) return true;
    if (guests >= GUEST_ROOM) return false;
    const N = data.nodes;
    let ai = (g.near || []).map((x) => data.byId.get(Number(x))).find((i) => i !== undefined);
    const best = (keep) => { let b = -1; for (let i = 0; i < N.length; i++) if (keep(N[i]) && (b < 0 || N[i].f > N[b].f)) b = i; return b < 0 ? undefined : b; };
    const gi = g.genre ? (data.genres || []).findIndex((x) => x.toLowerCase() === String(g.genre).toLowerCase()) : -1;
    if (ai === undefined && gi >= 0) ai = best((n) => n.g === gi && !n.guest);
    if (ai === undefined) ai = best((n) => !n.guest);
    if (ai === undefined) return false;
    const a = N[ai], at = guestSpot(a);
    const key = `guest-${id}`; // sans pochette connue, une case vide plutôt que la pochette d'un autre
    if (g.cover) guestCovers.set(key, g.cover);
    const n = { id, n: g.name || 'Artiste', x: at.x, y: at.y, g: a.g, s: a.s, f: Number(g.fans) > 0 ? Number(g.fans) : a.f, c: key, t: g.title || '', tid: Number(g.trackId) || 0, guest: true, near: a.id };
    n.pop = popularity(n.f); n.col = a.col; n.ci = a.ci; n.bucket = n.pop < 0.33 ? 0 : n.pop < 0.66 ? 1 : 2;
    const idx = N.length;
    N.push(n);
    data.byId.set(id, idx);
    if (n.tid) data.byTrack.set(n.tid, idx);
    data.adj.push([ai]); data.adj[ai].push(idx);
    data.grid = buildGrid(N.map((m) => m.x), N.map((m) => m.y), 24);
    guests++;
    invalidate();
    return true;
  }
  let guests = 0;
  // le point libre le plus proche de l'artiste a : on cherche autour de lui celui qui s'écarte le plus des autres points,
  // en préférant les points proches de a (un pas de 1,5 unité monde, jusqu'à 24 unités, les points de la carte sont à environ 7)
  function guestSpot(a) {
    let best = { x: a.x + 3.5, y: a.y + 3.5 }, score = -Infinity;
    for (let dy = -24; dy <= 24; dy += 1.5) for (let dx = -24; dx <= 24; dx += 1.5) {
      const r = Math.hypot(dx, dy);
      if (r < 3 || r > 24) continue;
      const x = a.x + dx, y = a.y + dy;
      let free = 12;
      for (const i of gridQuery(data.grid, x - 12, y - 12, x + 12, y + 12)) { const m = data.nodes[i]; free = Math.min(free, Math.hypot(m.x - x, m.y - y)); }
      const s = Math.min(free, 6) - r * 0.12;
      if (s > score) { score = s; best = { x, y }; }
    }
    return best;
  }

  /** Carte visible tout de suite, sans animation. */
  function show() {
    if (scene.reveal) { const old = scene.reveal; scene.reveal = null; old.done(false); }
    scene.hidden = false; refreshSets(); invalidate();
  }

  function setMine(artistIds, color = colors.acid) {
    if (!data) { pendingMine.push([artistIds, color]); return; }
    const key = String(color).toUpperCase();
    const idxs = (artistIds || []).map((id) => data.byId.get(Number(id))).filter((i) => i !== undefined);
    const cur = layers.get(key);
    if (!idxs.length) { if (cur) cur.removing = true; }
    else layers.set(key, { color, order: nearestNeighbourOrder(data.nodes, idxs), alpha: cur ? cur.alpha : 0, removing: false });
    refreshSets(); invalidate();
  }

  /**
   * Constellation de l'auditeur : coups de cœur (et plus écoutés) du compte Deezer si la session est connectée et que
   * certains sont sur la carte ; sinon le profil simulé (profile.json). Aucune requête GraphQL sans connexion.
   */
  async function loadMine(color = colors.acid) {
    if (!(await loading)) return { source: 'simulé', count: 0 };
    let ids = null;
    try { const m = await deezer.mine(); if (m) ids = m.all.filter((id) => data.byId.has(id)); }
    catch (e) { console.warn('carte : les favoris Deezer ne répondent pas, un profil simulé les remplace', e); }
    if (ids && ids.length) { setMine(ids, color); return { source: 'deezer', count: ids.length }; }
    const r = await fetch(profileUrl, { cache: 'no-store' });
    if (!r.ok) throw new Error(`profil simulé introuvable (${r.status})`);
    const profile = await r.json();
    const sim = (profile.artists || []).map((a) => Number(a.id)).filter((id) => data.byId.has(id));
    setMine(sim, color);
    return { source: 'simulé', count: sim.length };
  }

  /**
   * frame 'view' (par défaut) : la vue courante entière tient dans l'image, même centre ;
   * frame 'content' : cadre les constellations, le trajet et l'artiste visé (pratique pour la story).
   */
  async function snapshot({ width, height, frame = 'view' } = {}) {
    if (!(await loading)) throw new Error('carte non chargée');
    const w = Math.max(1, Math.round(width || W)), h = Math.max(1, Math.round(height || H));
    const cv = makeCanvas(w, h), c = cv.getContext('2d');
    const k = Math.min(w / (W || w), h / (H || h));
    let shot = { x: cam.x, y: cam.y, z: cam.z * k };
    if (frame === 'content') {
      const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      const add = (x, y) => { b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x); b.minY = Math.min(b.minY, y); b.maxY = Math.max(b.maxY, y); };
      for (const i of scene.lit) add(data.nodes[i].x, data.nodes[i].y);
      if (scene.route) for (const [x, y] of scene.route.pts) add(x, y);
      if (scene.ghost) for (const [x, y] of scene.ghost.pts) add(x, y);
      if (b.minX <= b.maxX) {
        const m = 40; b.minX -= m; b.maxX += m; b.minY -= m; b.maxY += m;
        shot = fitCamera(b, w, h, 0.12);
        shot.z = Math.min(shot.z, districtZoom(w, h) * 1.2);
      }
    }
    const v = { W: w, H: h, dpr: 1, cam: shot };
    // la galaxie personnelle se fige pour la photo (relief sous son meilleur angle, sans la légende de l'écran)
    const still = { ...scene, hover: null, focus: null, perso: scene.perso && { ...scene.perso, still: true, story: true, fog: null } };
    const ids = renderer.prefetch(v, still);
    const t0 = performance.now();
    while (!ids.every((id) => renderer.hasImage(id)) && performance.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 50));
    renderer.drawBase(c, still, v, { budgetMs: Infinity, noStill: true });
    renderer.drawOverlay(c, still, v, performance.now());
    invalidate(); // la vue principale reprend ses pochettes placées
    return createImageBitmap(cv);
  }

  /**
   * Une image du relief (C, D) tourné de theta, pour la boucle animée de la story : seul le calque du relief est
   * redessiné (il couvre toute la carte), quelques millisecondes par image. false hors relief.
   */
  function persoFrame(c, w, h, theta) {
    if (!data || !scene.perso || !(isRelief(scene.perso.kind) || scene.perso.mod?.loop)) return false;
    const still = { ...scene, hover: null, focus: null, perso: { ...scene.perso, still: true, story: true, theta, fog: null } };
    renderer.drawOverlay(c, still, { W: w, H: h, dpr: 1, cam: { ...cam } }, performance.now());
    return true;
  }

  function artist(artistId) {
    if (!data) return null;
    const idx = data.byId.get(Number(artistId));
    if (idx === undefined) return null;
    const n = data.nodes[idx];
    return { id: n.id, name: n.n, genre: data.genres?.[n.g] || '', x: n.x, y: n.y, trackId: n.tid || null, title: n.t || '', cover: n.c ? coverUrl(n.c) : null };
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelAnimationFrame(raf); raf = 0; clearTimeout(hoverTimer); clearTimeout(tapTimer); clearTimeout(gestureTimer);
    root.removeEventListener('keydown', onKey);
    if (ownUiLink && document.querySelectorAll('canvas[data-map]').length <= 1) uiLink.remove();
    ro.disconnect(); mq?.removeEventListener('change', onDpr);
    window.removeEventListener('track:change', onTrackChange);
    hover.destroy();
    clickSound.destroy(); // changement de page : le son du clic se tait
    document.removeEventListener('keydown', onEscape);
    for (const v of [hoverVoice, fullVoice]) { v.el.pause(); v.el.removeAttribute('src'); }
    if (flightState) flightState.done(false);
    if (routeState) routeState.resolve(false);
    if (scene.reveal) scene.reveal.done(false);
    renderer?.destroy();
    root.remove();
  }

  // ---------- outils de mesure et de pilotage (banc, tests) ----------
  /** Caméra et vue courantes. */
  const camera = () => ({ ...cam, width: W, height: H, dpr });
  /** Place la caméra (interrompt un vol). */
  function setCamera(c) { stopMotion(); setHover(-1); moved = true; cam = clampCamera({ ...cam, ...c }, data.bounds, limits, W, H, insets); invalidate(); }
  /** Résolue quand plus rien ne charge ni ne bouge (ou au bout de timeout ms). background : attendre aussi toutes les vignettes. */
  async function whenIdle(timeout = 10_000, { background = false } = {}) {
    await loading;
    const t0 = performance.now();
    while (performance.now() - t0 < timeout) {
      if (!raf && !flightState && !wheel && renderer.pending() === 0 && (!background || renderer.backgroundLeft() === 0)) {
        // une dernière image complète, budget illimité, pour préparer tous les sprites
        renderer.drawBase(baseCtx, scene, view(), { budgetMs: Infinity });
        if (renderer.pending() === 0) return true;
      }
      await new Promise((r) => setTimeout(r, 60));
    }
    return false;
  }
  /**
   * Force n dessins synchrones et mesure chacun, rendu effectif compris (lecture d'un pixel).
   * mode 'full' : la caméra bouge d'un demi-pixel à chaque image, tout est redessiné (pire cas, glisser ou zoomer) ;
   * mode 'overlay' : caméra fixe, seule la passe animée est refaite (survol, trajet, scintillement).
   */
  function benchmark({ frames = 120, mode = 'full', deep = true, motion = false } = {}) {
    const s = new FrameStats(frames);
    const c0 = { ...cam };
    // motion : images d'un glisser (calque du plan large préparé au repos, puis décalé)
    forceMotion = motion;
    if (motion) renderer.buildStill(scene, view());
    const deep0 = scene.deep;
    scene.deep = deep; // deep: false mesure la carte sans le ciel en profondeur ni le vignettage
    // une image d'échauffement, sprites préparés sans limite
    renderer.drawBase(baseCtx, scene, view(), { budgetMs: Infinity });
    for (let i = 0; i < frames; i++) {
      if (mode === 'full') { cam = { ...c0, x: c0.x + ((i % 2) - 0.5) / cam.z }; baseDirty = true; }
      s.push(render(performance.now(), true));
    }
    let layersMs;
    if (mode === 'full') {
      // découpage par couche (moyenne en ms), sur quelques images de plus
      const prof = {}, n = Math.min(30, frames);
      for (let i = 0; i < n; i++) renderer.drawBase(baseCtx, scene, view(), { profile: prof });
      layersMs = Object.fromEntries(Object.entries(prof).map(([k, v]) => [k, Math.round((v / n) * 100) / 100]));
    }
    cam = c0; scene.deep = deep0; forceMotion = false; invalidate();
    return { ...s.summary(), covers: renderer.placements.length, small: renderer.smallPlacements.length, cap: COVER_CAP, width: W, height: H, dpr, layersMs };
  }

  /** @type {MapApi & Record<string, any>} */
  const api = {
    get ready() { return loading; },
    openRecap,
    /** « Ma galaxie » : le bouton du récap reste visible quel que soit le filtre ou la vue. */
    pinRecap: (on = true) => { recapPinned = Boolean(on); updateUi(); },
    /**
     * Marges en pixels ({ top, right, bottom, left }) couvertes par un panneau de la page, ou null : le cadrage des
     * trajets, la caméra qui suit la tête, la vue d'ensemble et les bornes du zoom visent alors la zone libre.
     */
    setInsets(m) {
      const ok = m && ['top', 'right', 'bottom', 'left'].some((k) => Number(m[k]) > 0);
      insets = ok ? { top: Math.max(0, Number(m.top) || 0), right: Math.max(0, Number(m.right) || 0), bottom: Math.max(0, Number(m.bottom) || 0), left: Math.max(0, Number(m.left) || 0) } : null;
      if (data && W && H) { const v = insetBox(W, H, insets); limits = zoomLimits(data.bounds, v.w, v.h); cam = clampCamera(cam, data.bounds, limits, W, H, insets); }
      invalidate();
    },
    /** L'étoile du son, posée sans animation (retour sur « Ma galaxie » après un fredonnement, voir socle.js). */
    async setStar(artistId) {
      if (!(await loading)) return false;
      const idx = data.byId.get(Number(artistId));
      if (idx === undefined || scene.reveal) return false;
      scene.star = { idx, a: 1, cover: 0, label: 'below' };
      refreshSets(); invalidate();
      return true;
    },
    flyTo, showRoute, setMine, loadMine, reveal, revealSpot, hide, show, nowPlaying, snapshot, artist, destroy, addGuest,
    /** Avance du trait du voyage en cours (0 à 1, adoucie aux deux bouts), null quand aucun trait ne se dessine. */
    routeProgress: () => routeProgressAt(scene.route, performance.now()),
    /** Filtre de « Ma galaxie » (filtres.js) : indices de nœuds mis en avant, ou null. */
    setFilter,
    /** Son trouvé : l'étoile porte la pochette du titre (voir socle.js). */
    setTrackCover,
    /** Mes goûts (perso.json, sinon compte Deezer, sinon profil simulé) : { source, artists: [{ id, w }] }. */
    tastes: () => persoTastes(),
    /** Modèle de ma galaxie et données de la carte, pour le récap (recap-sheet.js). */
    persoModel: async () => { await loading; const t = await persoTastes(); return { model: buildPerso(data, t.artists), data }; },
    /** L'artiste est sur la carte (données chargées). */
    has: (artistId) => Boolean(data?.byId.has(Number(artistId))),
    get hidden() { return scene.hidden; },
    /** Une apparition (reveal) est en cours. */
    get revealing() { return Boolean(scene.reveal); },
    stats: () => ({ ...stats.summary(), covers: renderer ? renderer.placements.length : 0, small: renderer ? renderer.smallPlacements.length : 0, prepMs, firstMs }),
    camera, setCamera, whenIdle, benchmark,
    /** Ouvre l'aperçu de la story (étape 6) ; info.title remplace la ligne de titre. */
    story: (info) => openStoryNow(info),
    /** Galaxie personnelle à l'essai : 'A' constellation, 'B' territoires, 'C' relief ; null l'éteint. */
    setPerso,
    /** Fin du chargement côté page (avec options.keepLoading) : le message « La galaxie se charge… » s'en va. */
    loaded: () => { if (status.dataset.kind === 'loading') showStatus(null); },
    /** Les pochettes du plan large sont là (avant, la carte montre des points de couleur). */
    coversReady: () => Boolean(renderer?.coversReady()),
    persoFrame,
    get perso() { return scene.perso ? scene.perso.kind : null; },
    /** Bornes de la galaxie en coordonnées monde (banc). */
    bounds: () => (data ? { ...data.bounds } : null),
    get canvas() { return canvas; },
  };
  return api;
}

// Couture du socle et des autres lots : importer ce module dans une page qui a une zone #map y monte la carte
// et pose window.map, une seule fois. Attention, un élément id="map" crée déjà window.map (l'élément lui-même) :
// on teste donc flyTo. L'événement map:ready { ok } part sur window quand les données sont chargées.
if (typeof document !== 'undefined') {
  const zone = document.getElementById('map');
  if (zone && typeof window.map?.flyTo !== 'function') {
    // <div id="map" data-map-hidden> : la carte démarre noire et attend map.reveal(artistId)
    const map = createMap(zone, { hidden: zone.hasAttribute('data-map-hidden') });
    window.map = map;
    map.ready.then((ok) => window.dispatchEvent(new CustomEvent('map:ready', { detail: { ok } })));
  }
}

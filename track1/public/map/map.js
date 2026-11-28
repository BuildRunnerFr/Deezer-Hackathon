// La carte musicale interactive : createMap(container, options) pose un canvas dans container et renvoie l'API
// que les autres lots consomment (flyTo, showRoute, setMine, snapshot, artist, événement map:select).
// Aucune hypothèse sur la page autour : la carte prend toute la taille de son conteneur et suit ses changements.
import { colors, genreColors, fonts, fontsReady } from '/brand/kit/tokens.js';
import {
  prepareData, buildGrid, fitCamera, zoomLimits, districtZoom, clampCamera, zoomAt, toWorld, wheelFactor,
  flight, hitTest, buildRoute, nearestNeighbourOrder, FrameStats, clamp, clamp01, COVER_CAP,
} from './core.js';
import { createRenderer, makeCanvas } from './draw.js';

const CLICK_SLOP = { mouse: 5, pen: 6, touch: 10 }; // pixels au-delà desquels un appui devient un glissé
const HOVER_DELAY = 250; // ms de survol avant l'extrait
const PREVIEW_TTL = 9 * 60_000; // l'URL signée expire vers 15 min ; le serveur la garde 10 min

/**
 * @typedef {object} MapApi
 * @property {Promise<boolean>} ready résolue quand les données sont chargées et la première image dessinée
 * @property {(artistId: number, opts?: { duration?: number }) => Promise<boolean>} flyTo vol jusqu'à l'artiste ; true à l'arrivée, false si interrompu ou inconnu
 * @property {(artistIds: number[], opts?: { ghost?: boolean, animate?: boolean, fit?: boolean, duration?: number }) => Promise<boolean>} showRoute dessine un trajet ; [] efface
 * @property {(artistIds: number[], color?: string) => void} setMine couche de constellation pour cette couleur ; [] la retire
 * @property {(size: { width: number, height: number, frame?: 'view'|'content' }) => Promise<ImageBitmap>} snapshot vue courante (ou constellations et trajet avec frame 'content') redessinée à cette taille
 * @property {(artistId: number) => ({ id: number, name: string, genre: string, x: number, y: number, trackId: number|null, title: string, cover: string|null }|null)} artist
 * @property {() => { lastMs: number, avgMs: number, p95Ms: number, frames: number, covers: number }} stats
 * @property {() => void} destroy
 */

/**
 * @param {HTMLElement} container
 * @param {{ dataUrl?: string, coverUrl?: (albumId: number) => string, previewUrl?: (trackId: number) => string }} [options]
 * @returns {MapApi}
 */
export function createMap(container, options = {}) {
  const dataUrl = options.dataUrl || '/map/data/map.json';
  const dataBase = new URL(dataUrl, location.href);
  const coverUrl = options.coverUrl || ((id) => new URL(`covers/${id}.jpg`, dataBase).pathname);
  const previewUrl = options.previewUrl || ((tid) => `/map/api/preview/${tid}`);

  // ---------- DOM ----------
  if (!document.querySelector('link[href$="/brand/kit/fonts.css"], link[href$="/brand/kit/deezer.css"]')) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = '/brand/kit/fonts.css'; document.head.append(link);
  }
  const root = document.createElement('div');
  Object.assign(root.style, { position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: colors.bg, touchAction: 'none', userSelect: 'none' });
  const canvas = document.createElement('canvas');
  canvas.setAttribute('data-map', '');
  canvas.setAttribute('aria-label', 'Carte des artistes');
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', cursor: 'grab', touchAction: 'none' });
  const tip = document.createElement('div');
  Object.assign(tip.style, {
    position: 'absolute', left: '0', top: '0', pointerEvents: 'none', opacity: '0', transition: 'opacity 140ms ease',
    background: 'rgba(0,0,0,0.88)', color: colors.white, borderRadius: '999px', padding: '8px 16px 9px', whiteSpace: 'nowrap',
    boxShadow: '0 6px 24px rgba(0,0,0,0.5)', border: `1px solid ${colors.line}`, maxWidth: '320px', overflow: 'hidden', textOverflow: 'ellipsis',
  });
  const tipName = document.createElement('div');
  Object.assign(tipName.style, { font: `700 15px ${fonts.ui}, system-ui, sans-serif`, lineHeight: '1.2' });
  const tipTitle = document.createElement('div');
  Object.assign(tipTitle.style, { font: `500 13px ${fonts.ui}, system-ui, sans-serif`, color: colors.mute, lineHeight: '1.25', overflow: 'hidden', textOverflow: 'ellipsis' });
  tip.append(tipName, tipTitle);
  root.append(canvas, tip);
  container.append(root);
  const ctx = canvas.getContext('2d');

  // ---------- état ----------
  let data = null, renderer = null;
  let W = 0, H = 0, dpr = window.devicePixelRatio || 1;
  let cam = { x: 0, y: 0, z: 1 }, limits = { min: 0.1, max: 20 };
  let fitted = false;
  let base = makeCanvas(1, 1), baseCtx = base.getContext('2d');
  let baseDirty = true, raf = 0, destroyed = false;
  const stats = new FrameStats(120);
  /** Ce que dessine draw.js. */
  const scene = {
    dim: 0, mineAlpha: 0, layers: [], lit: new Set(), priority: new Set(), highlight: -1,
    route: null, ghost: null, hover: null, playing: null, marker: null,
  };
  const layers = new Map(); // couleur → { color, order, alpha, removing }
  let flightState = null; // vol de caméra en cours
  let wheel = null; // zoom molette adouci : { target, sx, sy }
  let routeState = null; // { resolve } du trajet en cours de dessin
  let pendingMine = []; // setMine appelé avant le chargement
  let hoverTimer = 0;

  const view = () => ({ W, H, dpr, cam });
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
      cam = clampCamera(zoomAt(cam, W, H, wheel.sx, wheel.sy, z), data.bounds, limits);
      if (z === wheel.target) wheel = null;
      baseDirty = true; active = true;
    }
    if (scene.hover && scene.hover.k < 1) { scene.hover.k = clamp01((now - scene.hover.start) / 180); active = true; }
    // estompage quand une constellation existe
    const dimTarget = [...layers.values()].some((L) => !L.removing) ? 0.6 : 0;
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
      if (R.progress < 1) { R.progress = clamp01((now - R.start) / R.dur); if (R.progress >= 1 && routeState) { const r = routeState; routeState = null; r.resolve(true); } }
    }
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
    if (active) kick();
  }

  function render(now, flush = false) {
    const t0 = performance.now();
    if (baseDirty) {
      renderer.drawBase(baseCtx, scene, view());
      baseDirty = false;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(base, 0, 0);
    renderer.drawOverlay(ctx, scene, view(), now);
    if (flush) ctx.getImageData(0, 0, 1, 1); // force le rendu effectif (mesure honnête)
    const ms = performance.now() - t0;
    stats.push(ms);
    return ms;
  }

  // ---------- taille et densité de pixels ----------
  function resize() {
    const w = root.clientWidth, h = root.clientHeight, d = window.devicePixelRatio || 1;
    if (w === W && h === H && d === dpr && canvas.width === Math.round(w * d)) return;
    W = w; H = h; dpr = d;
    canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
    base = makeCanvas(canvas.width, canvas.height); baseCtx = base.getContext('2d');
    if (data && W && H) {
      limits = zoomLimits(data.bounds, W, H);
      if (!fitted) { cam = fitCamera(data.bounds, W, H); fitted = true; }
      cam = clampCamera(cam, data.bounds, limits);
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
  const ready = (async () => {
    try {
      const fontWait = Promise.race([fontsReady().catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
      const res = await fetch(dataUrl, { cache: 'no-store' });
      if (!res.ok) throw new Error(`carte introuvable (${res.status})`);
      const raw = await res.json();
      await fontWait;
      if (destroyed) return false;
      data = prepareData(raw, genreColors);
      data.grid = buildGrid(data.nodes.map((n) => n.x), data.nodes.map((n) => n.y), 24);
      renderer = createRenderer({ data, colors, fonts, coverUrl, onChange: invalidate });
      fontsReady().then(() => { renderer?.clearText(); invalidate(); }).catch(() => {});
      for (const [ids, color] of pendingMine) setMine(ids, color);
      pendingMine = [];
      W = 0; resize();
      root.dispatchEvent(new CustomEvent('map:ready'));
      return true;
    } catch (error) {
      console.error('Carte : chargement impossible.', error);
      return false;
    }
  })();

  // ---------- son : un extrait de survol et une lecture au clic, jamais deux extraits à la fois ----------
  const previews = new Map(); // trackId → { at, value: Promise }
  function getPreview(tid) {
    const hit = previews.get(tid);
    if (hit && performance.now() - hit.at < PREVIEW_TTL) return hit.value;
    const value = fetch(previewUrl(tid)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`extrait ${r.status}`))));
    previews.set(tid, { at: performance.now(), value });
    value.catch(() => previews.delete(tid));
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
  let hoverToken = 0, fullToken = 0, ducked = false;
  const duck = (on) => {
    if (ducked === on) return; ducked = on;
    if (!fullVoice.el.paused) fullVoice.fadeTo(on ? 0.15 : 1, 250);
    try { window.player?.duck?.(on); } catch (e) { console.warn('carte : player.duck a échoué', e); }
  };
  async function playHover(idx) {
    const my = ++hoverToken, n = data.nodes[idx];
    if (!n.tid) return;
    let info;
    try { info = await getPreview(n.tid); } catch (e) { console.warn(`carte : extrait du titre ${n.tid} indisponible`, e); return; }
    if (my !== hoverToken || !info.preview) return;
    const el = hoverVoice.el;
    if (!el.paused) await hoverVoice.fadeTo(0, 120);
    if (my !== hoverToken) return;
    el.src = info.preview; el.volume = 0;
    try { await el.play(); } catch { return; } // lecture refusée (pas encore de geste de l'utilisateur) : on se tait
    if (my !== hoverToken) { el.pause(); return; }
    duck(true);
    hoverVoice.fadeTo(0.8, 400);
  }
  function stopHover(ms = 300) {
    const my = ++hoverToken;
    const el = hoverVoice.el;
    if (!el.paused) hoverVoice.fadeTo(0, ms).then(() => { if (my === hoverToken) el.pause(); });
    duck(false);
  }
  async function playFull(idx) {
    const my = ++fullToken, n = data.nodes[idx];
    stopHover(150);
    if (!n.tid) return;
    let info;
    try { info = await getPreview(n.tid); } catch (e) { console.warn(`carte : extrait du titre ${n.tid} indisponible`, e); if (my === fullToken) setPlaying(-1); return; }
    if (my !== fullToken || !info.preview) return;
    const el = fullVoice.el;
    el.src = info.preview; el.volume = 0;
    try { await el.play(); } catch { if (my === fullToken) setPlaying(-1); return; }
    fullVoice.fadeTo(1, 300);
  }
  fullVoice.el.addEventListener('ended', () => { if (scene.playing && !window.player?.play) setPlaying(-1); });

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

  // ---------- survol ----------
  function setHover(idx) {
    const cur = scene.hover ? scene.hover.idx : -1;
    if (idx === cur) return;
    clearTimeout(hoverTimer);
    if (idx < 0) {
      scene.hover = null; tip.style.opacity = '0'; canvas.style.cursor = drag?.moved ? 'grabbing' : 'grab';
      stopHover();
    } else {
      scene.hover = { idx, k: 0, start: performance.now() };
      const n = data.nodes[idx];
      tipName.textContent = n.n; tipTitle.textContent = n.t || '';
      tip.style.opacity = '1'; canvas.style.cursor = 'pointer';
      placeTip();
      if (cur >= 0) stopHover(200);
      hoverTimer = setTimeout(() => { if (scene.hover?.idx === idx) playHover(idx); }, HOVER_DELAY);
    }
    kick();
  }
  function placeTip() {
    const h = scene.hover; if (!h) return;
    const n = data.nodes[h.idx];
    const p = renderer.placements.find((q) => q.idx === h.idx);
    const sx = W / 2 + (n.x - cam.x) * cam.z, sy = H / 2 + (n.y - cam.y) * cam.z;
    const top = p ? sy - (p.size / 2) * (1 + 0.55 * h.k) - 10 : sy - 12;
    const x = clamp(sx, 90, Math.max(90, W - 90)), y = Math.max(52, top);
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
  }
  const hitAt = (sx, sy) => hitTest({ nodes: data.nodes, grid: data.grid, cam, W, H, placements: renderer.placements, hover: scene.hover }, sx, sy);

  // ---------- clic ----------
  function select(idx) {
    const n = data.nodes[idx];
    const detail = { artistId: n.id, trackId: n.tid || null };
    window.dispatchEvent(new CustomEvent('map:select', { detail }));
    container.dispatchEvent(new CustomEvent('map:select', { detail }));
    setPlaying(idx, { title: n.t, artist: n.n });
    if (typeof window.player?.play === 'function' && n.tid) {
      stopHover(150); fullVoice.el.pause();
      // lecteur du socle ; s'il échoue, on retombe sur l'extrait de 30 s
      const fallback = (e) => { console.warn('carte : player.play a échoué, extrait de 30 s à la place', e); playFull(idx); };
      try { Promise.resolve(window.player.play(n.tid)).catch(fallback); } catch (e) { fallback(e); }
    } else playFull(idx);
  }

  // ---------- gestes ----------
  const pointers = new Map();
  let drag = null, pinch = null;
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function stopMotion() {
    wheel = null;
    if (flightState) { const f = flightState; flightState = null; f.done(false); }
  }
  function startPinch() {
    const [a, b] = [...pointers.values()];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    pinch = { dist: Math.max(10, Math.hypot(a[0] - b[0], a[1] - b[1])), world: toWorld(cam, W, H, mid[0], mid[1]), z: cam.z };
  }
  function onDown(e) {
    if (!data || (e.pointerType === 'mouse' && e.button !== 0)) return;
    try { canvas.setPointerCapture(e.pointerId); } catch {} // pointeur déjà relâché ou synthétique
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 1) { const [x, y] = local(e); drag = { x, y, cam: { ...cam }, moved: false, slop: CLICK_SLOP[e.pointerType] ?? 6 }; }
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
      cam = clampCamera({ x: pinch.world[0] - (mid[0] - W / 2) / z, y: pinch.world[1] - (mid[1] - H / 2) / z, z }, data.bounds, limits);
      invalidate();
      return;
    }
    if (drag && pointers.has(e.pointerId)) {
      const dx = pt[0] - drag.x, dy = pt[1] - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > drag.slop) { drag.moved = true; stopMotion(); setHover(-1); canvas.style.cursor = 'grabbing'; }
      if (drag.moved) { cam = clampCamera({ x: drag.cam.x - dx / cam.z, y: drag.cam.y - dy / cam.z, z: cam.z }, data.bounds, limits); invalidate(); }
      return;
    }
    if (e.pointerType === 'mouse' && !e.buttons) setHover(hitAt(pt[0], pt[1]));
  }
  function onUp(e, cancelled = false) {
    if (!pointers.has(e.pointerId)) return;
    const pt = local(e);
    const wasClick = !cancelled && drag && !drag.moved && pointers.size === 1;
    pointers.delete(e.pointerId);
    if (wasClick) { const idx = hitAt(pt[0], pt[1]); if (idx >= 0) select(idx); }
    if (pointers.size === 1) {
      // On lève un doigt d'un pincement : l'autre continue de glisser, sans compter comme un clic.
      pinch = null; const [x, y] = [...pointers.values()][0];
      drag = { x, y, cam: { ...cam }, moved: true, slop: 0 };
    } else if (!pointers.size) { drag = null; pinch = null; canvas.style.cursor = scene.hover ? 'pointer' : 'grab'; }
  }
  function onWheel(e) {
    if (!data) return;
    e.preventDefault();
    const [sx, sy] = local(e);
    if (flightState) { const f = flightState; flightState = null; f.done(false); }
    const from = wheel ? wheel.target : cam.z;
    wheel = { target: clamp(from * wheelFactor(e.deltaY, e.deltaMode), limits.min, limits.max), sx, sy };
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

  // ---------- coutures ----------
  function startFlight(target, duration) {
    stopMotion();
    setHover(-1); // la souris ne bouge pas, mais ce qu'elle survolait s'en va
    const to = clampCamera(target, data.bounds, limits);
    const path = flight(cam, to, W || 1);
    const dur = duration ?? path.duration;
    renderer.prefetch({ W, H, dpr, cam: to }, scene);
    return new Promise((resolve) => {
      flightState = { path, start: performance.now(), dur, done: resolve };
      kick();
    });
  }

  async function flyTo(artistId, opts = {}) {
    if (!(await ready)) return false;
    const idx = data.byId.get(Number(artistId));
    if (idx === undefined) { console.warn(`Carte : artiste ${artistId} absent de la carte.`); return false; }
    const n = data.nodes[idx];
    scene.highlight = idx; scene.marker = null; refreshSets(); invalidate();
    const arrived = await startFlight({ x: n.x, y: n.y, z: districtZoom(W, H) }, opts.duration);
    if (arrived && scene.highlight === idx) { const now = performance.now(); scene.marker = { idx, start: now, until: now + 3000 }; kick(); }
    return arrived;
  }

  async function showRoute(artistIds, opts = {}) {
    const { ghost = true, animate = true, fit = false } = opts;
    if (!(await ready)) return false;
    if (routeState) { const r = routeState; routeState = null; r.resolve(false); }
    const idxs = (artistIds || []).map((id) => data.byId.get(Number(id))).filter((i) => i !== undefined);
    if ((artistIds || []).length !== idxs.length) console.warn('Carte : certains artistes du trajet sont absents de la carte.');
    if (!idxs.length) { scene.route = null; scene.ghost = null; refreshSets(); invalidate(); return true; }
    const prev = scene.route;
    const r = buildRoute(data.nodes, idxs);
    const now = performance.now();
    scene.ghost = ghost && prev ? { pts: prev.pts, a: animate ? 0 : 1, start: now } : null;
    const dur = opts.duration ?? clamp(700 + r.total * 3, 900, 3500);
    scene.route = { ...r, progress: animate ? 0 : 1, start: now, dur };
    refreshSets(); invalidate();
    const drawn = animate ? new Promise((resolve) => { routeState = { resolve }; }) : Promise.resolve(true);
    if (fit) {
      const b = r.bounds, f = fitCamera(b, W, H, 0.25);
      f.z = Math.min(f.z, districtZoom(W, H) * 1.2);
      const flown = animate ? startFlight(f) : (cam = clampCamera(f, data.bounds, limits), invalidate(), Promise.resolve(true));
      const [a, b2] = await Promise.all([drawn, flown]);
      return a && b2;
    }
    return drawn;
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
   * frame 'view' (par défaut) : la vue courante entière tient dans l'image, même centre ;
   * frame 'content' : cadre les constellations, le trajet et l'artiste visé (pratique pour la story).
   */
  async function snapshot({ width, height, frame = 'view' } = {}) {
    if (!(await ready)) throw new Error('carte non chargée');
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
    const still = { ...scene, hover: null };
    const ids = renderer.prefetch(v, still);
    const t0 = performance.now();
    while (!ids.every((id) => renderer.hasImage(id)) && performance.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 50));
    renderer.drawBase(c, still, v, { budgetMs: Infinity });
    renderer.drawOverlay(c, still, v, performance.now());
    invalidate(); // la vue principale reprend ses pochettes placées
    return createImageBitmap(cv);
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
    cancelAnimationFrame(raf); raf = 0; clearTimeout(hoverTimer);
    ro.disconnect(); mq?.removeEventListener('change', onDpr);
    window.removeEventListener('track:change', onTrackChange);
    for (const v of [hoverVoice, fullVoice]) { v.el.pause(); v.el.removeAttribute('src'); }
    if (flightState) flightState.done(false);
    if (routeState) routeState.resolve(false);
    renderer?.destroy();
    root.remove();
  }

  // ---------- outils de mesure et de pilotage (banc, tests) ----------
  /** Caméra et vue courantes. */
  const camera = () => ({ ...cam, width: W, height: H, dpr });
  /** Place la caméra (interrompt un vol). */
  function setCamera(c) { stopMotion(); setHover(-1); cam = clampCamera({ ...cam, ...c }, data.bounds, limits); invalidate(); }
  /** Résolue quand plus rien ne charge ni ne bouge (ou au bout de timeout ms). */
  async function whenIdle(timeout = 10_000) {
    await ready;
    const t0 = performance.now();
    while (performance.now() - t0 < timeout) {
      if (!raf && !flightState && !wheel && renderer.pending() === 0) {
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
  function benchmark({ frames = 120, mode = 'full' } = {}) {
    const s = new FrameStats(frames);
    const c0 = { ...cam };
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
    cam = c0; invalidate();
    return { ...s.summary(), covers: renderer.placements.length, cap: COVER_CAP, width: W, height: H, dpr, layersMs };
  }

  /** @type {MapApi & Record<string, any>} */
  const api = {
    ready, flyTo, showRoute, setMine, snapshot, artist, destroy,
    stats: () => ({ ...stats.summary(), covers: renderer ? renderer.placements.length : 0 }),
    camera, setCamera, whenIdle, benchmark,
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
    const map = createMap(zone);
    window.map = map;
    map.ready.then((ok) => window.dispatchEvent(new CustomEvent('map:ready', { detail: { ok } })));
  }
}

// Petites animations de résultat, exposées en dz.fx : un son trouvé, une playlist créée, des titres dans la file.
// Vanilla JS + Web Animations API, styles dans fx.css (rien en ligne : CSP du kit). prefers-reduced-motion respecté :
// les vols deviennent des fondus courts, rien ne rebondit.
//
// Le moment fort, « Son trouvé » (fx.reveal), est la fiche E de js/found.js (styles dans found.css).

import * as P from './player.js';
import { bands, wire, level as meterLevel, live as meterLive } from './meter.js';
import { showFound } from './found.js';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const list = (t) => (Array.isArray(t) ? t : t ? [t] : []).map(P.normalizeTrack).filter(Boolean);
export const coverOf = (t, size = 500) => { const n = P.normalizeTrack(t); return n ? P.trackCover(n, size) : ''; };
const EASE_OUT = 'cubic-bezier(.2,.9,.3,1)', EASE_FLY = 'cubic-bezier(.55,0,.25,1)';

let dzRef = null;

/** Rectangle d'écran d'un élément, d'un rectangle, d'un point { x, y } ou d'un sélecteur. */
function rectOf(target) {
  if (!target) return null;
  if (typeof target === 'string') target = document.querySelector(target);
  if (target instanceof Element) {
    const r = target.getBoundingClientRect();
    return r.width || r.height ? r : null;
  }
  const left = target.left ?? target.x, top = target.top ?? target.y;
  if (typeof left === 'number' && typeof top === 'number') return { left, top, width: target.width || 0, height: target.height || 0 };
  return null;
}
const center = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
/** Centre de la zone de contenu (à droite de la barre latérale, au-dessus du lecteur). */
function contentRect() {
  const m = document.getElementById('main');
  return m ? m.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight - 81 };
}
function layer() {
  let l = document.getElementById('fx-layer');
  if (!l) { l = el('div', 'fx-layer'); l.id = 'fx-layer'; l.setAttribute('aria-hidden', 'true'); document.body.append(l); }
  return l;
}

/**
 * Fait voler une pochette (ou tout élément) d'un rectangle à un autre, en arc.
 * opts : { src, node, size (côté d'arrivée), radius [départ, arrivée] en px, duration, delay, arc (0 à 1), fade, keep }
 * Renvoie une promesse résolue à l'arrivée avec l'élément volant (retiré sauf keep: true).
 */
export async function fly(from, to, opts = {}) {
  const a = rectOf(from), b = rectOf(to);
  if (!a || !b) return null;
  const node = opts.node || el('img', 'fx-flyer');
  if (!opts.node) { node.alt = ''; node.src = opts.src || ''; }
  node.classList.add('fx-flyer');
  const w0 = a.width || 56, h0 = a.height || w0;
  Object.assign(node.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${w0}px`, height: `${h0}px` });
  layer().append(node);
  const size = opts.size ?? b.width ?? 56;
  const s = size / w0;
  const c0 = center({ left: a.left, top: a.top, width: w0, height: h0 }), c1 = center(b);
  const dx = c1.x - c0.x, dy = c1.y - c0.y;
  const [r0, r1] = opts.radius || [10, 10];
  if (reduced()) {
    await node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).finished.catch(() => {});
    if (!opts.keep) node.remove();
    return node;
  }
  // Arc : point de contrôle au-dessus du milieu, d'autant plus haut que le trajet est long.
  const arc = opts.arc ?? 0.35, len = Math.hypot(dx, dy);
  const cx = dx / 2, cy = dy / 2 - len * arc;
  const frames = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12, u = 1 - t;
    const x = 2 * u * t * cx + t * t * dx, y = 2 * u * t * cy + t * t * dy;
    const k = 1 + (s - 1) * t;
    const f = { transform: `translate(${x}px, ${y}px) scale(${k})`, borderRadius: `${(r0 + (r1 - r0) * t) / k}px` };
    if (opts.fade) f.opacity = t < 0.8 ? 1 : 1 - (t - 0.8) * 5 * opts.fade;
    frames.push(f);
  }
  const anim = node.animate(frames, { duration: opts.duration ?? 700, delay: opts.delay || 0, easing: opts.easing || EASE_FLY, fill: 'forwards' });
  await anim.finished.catch(() => {});
  if (!opts.keep) node.remove();
  return node;
}

/** Une gerbe d'ovales (le « beat » de la marque) et un anneau, autour d'un point ou d'un élément. */
export function burst(target, { color = 'violet', size = 1 } = {}) {
  const r = rectOf(target) || (() => { const c = contentRect(); return { left: c.left + c.width / 2, top: c.top + c.height / 2, width: 0, height: 0 }; })();
  const { x, y } = center(r);
  const box = el('div', `fx-burst fx-burst--${color}`);
  box.style.left = `${x}px`; box.style.top = `${y}px`;
  layer().append(box);
  if (reduced()) { setTimeout(() => box.remove(), 50); return; }
  const ring = el('i', 'fx-burst__ring'); box.append(ring);
  ring.animate([{ transform: 'translate(-50%,-50%) scale(.2)', opacity: 0.9 }, { transform: `translate(-50%,-50%) scale(${2.2 * size})`, opacity: 0 }], { duration: 650, easing: EASE_OUT, fill: 'forwards' });
  const n = 10, base = Math.max(28, (r.width || 40) * 0.6) * size;
  for (let i = 0; i < n; i++) {
    const o = el('i', 'fx-burst__oval'); box.append(o);
    const ang = (i / n) * Math.PI * 2 + 0.3, d = base + (i % 2 ? 14 : 30) * size;
    const deg = (ang * 180) / Math.PI + 90;
    o.animate([
      { transform: `translate(-50%,-50%) rotate(${deg}deg) translateY(0) scaleY(.4)`, opacity: 0 },
      { transform: `translate(-50%,-50%) rotate(${deg}deg) translateY(${-d * 0.7}px) scaleY(1.15)`, opacity: 1, offset: 0.45 },
      { transform: `translate(-50%,-50%) rotate(${deg}deg) translateY(${-d}px) scaleY(.3)`, opacity: 0 },
    ], { duration: 620, delay: i % 2 ? 40 : 0, easing: EASE_OUT, fill: 'forwards' });
  }
  setTimeout(() => box.remove(), 800);
}

/** Une petite secousse joyeuse sur un élément (icône qui reçoit quelque chose). */
export function pulse(target, { scale = 1.28 } = {}) {
  const e = typeof target === 'string' ? document.querySelector(target) : target;
  if (!e || reduced()) return;
  e.animate([{ transform: 'scale(1)' }, { transform: `scale(${scale})`, offset: 0.35 }, { transform: 'scale(.94)', offset: 0.7 }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' });
}

// ---------------------------------------------------------------- Bandeau façon Deezer
let bannerEl = null, bannerTimer = 0;
/**
 * Bandeau de confirmation, au-dessus du lecteur, comme les notifications de deezer.com.
 * banner('Playlist créée', { sub: 'Voyage à Rio · 18 titres', cover: url, action: { label: 'Écouter', onClick } , ms })
 */
export function banner(title, { sub = '', cover = '', action = null, ms = 3200 } = {}) {
  if (bannerEl) bannerEl.remove();
  clearTimeout(bannerTimer);
  const b = el('div', 'fx-banner'); b.setAttribute('role', 'status');
  if (cover) { const im = el('img', 'fx-banner__cover'); im.src = cover; im.alt = ''; b.append(im); }
  else { const ic = el('span', 'fx-banner__check'); ic.append(checkIcon()); b.append(ic); }
  const tx = el('div', 'fx-banner__text'); tx.append(el('strong', '', title)); if (sub) tx.append(el('span', '', sub)); b.append(tx);
  if (action?.label) { const a = el('button', 'fx-banner__action', action.label); a.type = 'button'; a.addEventListener('click', () => { action.onClick?.(); hide(); }); b.append(a); }
  document.body.append(b); bannerEl = b;
  if (!reduced()) b.animate([{ opacity: 0, transform: 'translate(-50%, 18px) scaleY(1.2)' }, { opacity: 1, transform: 'translate(-50%, -3px) scaleY(.97)', offset: 0.7 }, { opacity: 1, transform: 'translate(-50%, 0)' }], { duration: 380, easing: EASE_OUT });
  function hide() {
    clearTimeout(bannerTimer);
    if (!b.isConnected) return;
    const done = () => { b.remove(); if (bannerEl === b) bannerEl = null; };
    if (reduced()) return done();
    b.animate([{ opacity: 1, transform: 'translate(-50%, 0)' }, { opacity: 0, transform: 'translate(-50%, 12px)' }], { duration: 220, easing: 'ease-in', fill: 'forwards' }).finished.then(done, done);
  }
  bannerTimer = setTimeout(hide, ms);
  return { close: hide, element: b };
}
function checkIcon() {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M5 12.5l4.2 4.2L19 7'); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '2.6'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
  s.append(p); return s;
}

// ---------------------------------------------------------------- Titres dans la file
/**
 * Les pochettes volent jusqu'à l'icône « file d'attente » du lecteur, qui réagit, avec un « +N ».
 * fromElement : d'où partent les pochettes (une ligne, une carte, un bouton) ; sinon du centre de la page.
 */
export async function queued(tracks, fromElement) {
  const ts = list(tracks);
  const icon = document.getElementById('pl-queue');
  if (!ts.length || !icon) return;
  // Une ligne de titre entière : on part de sa pochette.
  let src = fromElement;
  if (src instanceof Element && !(src instanceof HTMLImageElement)) { const r = src.getBoundingClientRect(), im = src.querySelector('img'); if (im && r.width > r.height * 3) src = im; }
  const from = rectOf(src) || (() => { const c = contentRect(); return { left: c.left + c.width / 2 - 40, top: c.top + c.height / 2 - 40, width: 80, height: 80 }; })();
  const n = Math.min(5, ts.length);
  const flights = [];
  for (let i = 0; i < n; i++) {
    const side = Math.min(from.width || 80, from.height || 80, 96);
    const start = { left: from.left + (from.width - side) / 2 + (i - (n - 1) / 2) * 14, top: from.top + (from.height - side) / 2, width: side, height: side };
    flights.push(fly(start, icon, { src: coverOf(ts[i], 120), size: 18, radius: [8, 4], duration: 620, delay: i * 85, arc: 0.28, fade: 1 }).then(() => { pulse(icon); icon.classList.add('fx-hit'); }));
  }
  await Promise.all(flights);
  const badge = el('span', 'fx-badge', `+${ts.length}`);
  const r = icon.getBoundingClientRect();
  badge.style.left = `${r.left + r.width / 2}px`; badge.style.top = `${r.top - 22}px`;
  layer().append(badge);
  const dur = reduced() ? 900 : 1100;
  await badge.animate([{ opacity: 0, transform: 'translate(-50%, 6px) scale(.6)' }, { opacity: 1, transform: 'translate(-50%, -8px) scale(1.08)', offset: 0.25 }, { opacity: 1, transform: 'translate(-50%, -10px) scale(1)', offset: 0.75 }, { opacity: 0, transform: 'translate(-50%, -18px)' }], { duration: dur, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => {});
  badge.remove();
  setTimeout(() => icon.classList.remove('fx-hit'), 300);
}

// ---------------------------------------------------------------- Un son trouvé ailleurs (jeu, carte)
/**
 * Signale brièvement un son trouvé : une carte « Son trouvé » jaillit près de l'élément (ou en haut de la page),
 * avec une gerbe d'ovales, puis rejoint le lecteur si ce son est celui qui joue.
 */
export async function found(track, fromElement) {
  const t = P.normalizeTrack(track);
  if (!t) return;
  const card = el('div', 'fx-found');
  const im = el('img'); im.src = coverOf(t, 250); im.alt = '';
  const tx = el('div', 'fx-found__text'); tx.append(el('em', '', 'Son trouvé'), el('strong', '', t.title), el('span', '', t.artist?.name || ''));
  card.append(im, tx);
  layer().append(card);
  const c = contentRect(), r = rectOf(fromElement);
  const w = card.offsetWidth, h = card.offsetHeight;
  let x = r ? r.left + r.width / 2 - w / 2 : c.left + c.width / 2 - w / 2;
  let y = r ? r.top - h - 12 : c.top + 96;
  if (r && y < c.top + 8) y = r.top + r.height + 12;
  x = Math.max(c.left + 12, Math.min(x, c.left + c.width - w - 12));
  card.style.left = `${x}px`; card.style.top = `${y}px`;
  if (!reduced()) card.animate([{ opacity: 0, transform: 'translateY(14px) scale(.9)' }, { opacity: 1, transform: 'translateY(-3px) scale(1.02)', offset: 0.65 }, { opacity: 1, transform: 'none' }], { duration: 380, easing: EASE_OUT });
  burst(im, { size: 0.8 });
  await wait(1700);
  const cur = P.current();
  const playing = cur && String(cur.id) === String(t.id);
  const target = document.getElementById('pl-cover');
  if (playing && target && !reduced()) {
    const ir = im.getBoundingClientRect();
    card.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' });
    await fly(ir, target, { src: im.src, radius: [8, 6], duration: 560 });
    pulse(target.parentElement, { scale: 1.12 });
  } else {
    await card.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px) scale(.96)' }], { duration: 240, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {});
  }
  card.remove();
}

// ---------------------------------------------------------------- Playlist créée
let createdSeq = 0;
/**
 * La playlist se forme : les pochettes tombent en cascade et se rangent en mosaïque au centre, le titre se pose,
 * le bandeau « Playlist créée » monte, puis la mosaïque rejoint la liste « Playlists » de la barre latérale,
 * où une nouvelle entrée s'ouvre. Un clic sur l'entrée joue la playlist (ou suit opts.href).
 * opts : { title, tracks, cover?, href?, sub?, from? }. Renvoie l'élément <li> ajouté.
 */
export async function playlistCreated({ title = 'Nouvelle playlist', tracks = [], cover = '', href = '', sub = '', from = null } = {}) {
  const ts = list(tracks);
  const covers = cover ? [cover] : [...new Set(ts.map((t) => coverOf(t, 250)).filter(Boolean))].slice(0, 4);
  const id = `fx-${++createdSeq}`;
  const c = contentRect();
  const stage = el('div', 'fx-plc');
  const veil = el('div', 'fx-plc__veil');
  const mosaic = el('div', `fx-mosaic fx-mosaic--${covers.length >= 4 ? 4 : 1}`);
  const tiles = (covers.length >= 4 ? covers : covers.slice(0, 1)).map((src) => { const im = el('img'); im.src = src; im.alt = ''; mosaic.append(im); return im; });
  if (!tiles.length) mosaic.append(el('span', 'fx-mosaic__empty'));
  const name = el('strong', 'fx-plc__title', title);
  const count = el('span', 'fx-plc__sub', sub || `${ts.length} titre${ts.length > 1 ? 's' : ''}`);
  stage.append(veil, mosaic, name, count);
  stage.style.left = `${c.left}px`; stage.style.top = `${c.top}px`; stage.style.width = `${c.width}px`; stage.style.height = `${c.height}px`;
  layer().append(stage);
  const R = reduced();

  // 1. Les pochettes tombent en cascade (d'un élément source, sinon d'au-dessus) et se rangent.
  veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: R ? 120 : 260, fill: 'forwards' });
  const src = rectOf(from);
  const drops = tiles.map((im, i) => {
    if (R) return im.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: 'backwards' }).finished;
    const r = im.getBoundingClientRect();
    const start = src ? { x: src.left + src.width / 2 - (r.left + r.width / 2), y: src.top + src.height / 2 - (r.top + r.height / 2) } : { x: (i % 2 ? 1 : -1) * (60 + i * 24), y: -220 - i * 40 };
    const rot = [-14, 10, -7, 12][i % 4];
    return im.animate([
      { transform: `translate(${start.x}px, ${start.y}px) rotate(${rot}deg) scale(.7)`, opacity: 0 },
      { opacity: 1, offset: 0.25 },
      { transform: 'translate(0, 6px) rotate(0deg) scale(1.03)', offset: 0.75 },
      { transform: 'none', opacity: 1 },
    ], { duration: 560, delay: i * 110, easing: EASE_OUT, fill: 'backwards' }).finished;
  });
  for (const [k, e] of [[0, name], [1, count]]) {
    e.animate([{ opacity: 0, transform: 'translateY(.6em) scaleY(1.25)' }, { opacity: 1, transform: 'translateY(-.04em) scaleY(.96)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: R ? 150 : 400, delay: R ? 0 : 300 + tiles.length * 110 + k * 90, easing: EASE_OUT, fill: 'backwards' });
  }
  await Promise.all(drops).catch(() => {});
  mosaic.classList.add('is-full');
  if (!R) mosaic.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.05)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 360, easing: 'ease-out' });
  burst(mosaic, { size: 1.3 });

  // 2. Le bandeau, et l'entrée qui s'ouvre dans la barre latérale.
  const li = addSidebarEntry({ id, title, covers, href, tracks: ts });
  banner('Playlist créée', { sub: `${title} · ${ts.length} titre${ts.length > 1 ? 's' : ''}`, cover: covers[0] || '', action: ts.length ? { label: 'Écouter', onClick: () => dzRef?.queue(ts, { play: true }) } : null });
  await wait(R ? 600 : 1300);

  // 3. La mosaïque rejoint sa place dans la liste.
  const slot = li?.querySelector('.side-pl__cover');
  name.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
  count.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
  veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, delay: 150, fill: 'forwards' });
  if (slot && slot.getBoundingClientRect().width) {
    const mr = mosaic.getBoundingClientRect();
    const ghost = mosaic.cloneNode(true);
    mosaic.style.visibility = 'hidden';
    await fly(mr, slot, { node: ghost, size: slot.getBoundingClientRect().width, radius: [16, 6], duration: 760, arc: 0.18 });
    li.classList.add('fx-new');
    pulse(slot, { scale: 1.15 });
  } else {
    await mosaic.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.9)' }], { duration: 250, fill: 'forwards' }).finished.catch(() => {});
  }
  stage.remove();
  return li;
}

function addSidebarEntry({ id, title, covers, href, tracks }) {
  const ul = document.getElementById('side-playlists');
  if (!ul) return null;
  const li = el('li', 'fx-slot');
  const a = el('a', 'side-pl__item'); a.href = href || '#'; a.dataset.pl = id;
  const cov = el('span', `side-pl__cover fx-mosaic fx-mosaic--${covers.length >= 4 ? 4 : 1}`);
  (covers.length >= 4 ? covers : covers.slice(0, 1)).forEach((src) => { const im = el('img'); im.src = src; im.alt = ''; cov.append(im); });
  const text = el('span', 'side-pl__text');
  text.append(el('span', 'side-pl__title ellipsis', title), el('span', 'side-pl__sub', 'par toi'));
  a.append(cov, text); li.append(a);
  if (!href) a.addEventListener('click', (e) => { e.preventDefault(); if (tracks.length && dzRef) { dzRef.queue(tracks, { play: true }); dzRef.openQueue(); } });
  // L'entrée prend sa place juste sous « Coups de cœur », là où Deezer range les playlists récentes.
  const first = ul.firstElementChild;
  if (first) first.after(li); else ul.append(li);
  if (!reduced()) {
    const h = li.scrollHeight;
    li.animate([{ height: '0px', opacity: 0 }, { height: `${h}px`, opacity: 1 }], { duration: 320, easing: EASE_OUT });
  }
  return li;
}

// ---------------------------------------------------------------- Son trouvé : la fiche E
/**
 * « Son trouvé » : la fiche E (js/found.js) au centre de la page, la musique part à son apparition.
 * tracks : un titre ou une liste de candidats (le premier joue, les autres vont dans « Ou peut-être »).
 * opts : { kicker, play, onChoose, onRefine, onReject, onClose } (voir found.js).
 * Renvoie une promesse résolue à la fermeture : 'close' | 'reject' | 'galaxy' | 'replace'.
 */
export function reveal(tracks, opts = {}) {
  wire();
  const f = showFound(tracks, opts);
  return f ? f.done : Promise.resolve('close');
}

/** API publique, exposée en dz.fx. */
export const fxApi = Object.freeze({
  reveal, found, queued, playlistCreated, banner, burst, pulse, fly,
  /** Niveau de la musique, 0 à 1 (réel si l'analyse est branchée, simulé sinon), et n bandes des graves aux aigus. */
  level: () => meterLevel(), bands: (n = 16) => bands(n), analysing: () => meterLive(),
});
export function initFx(dz) { dzRef = dz; }

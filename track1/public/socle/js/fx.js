// Petites animations de résultat, exposées en dz.fx : un son trouvé, une playlist créée, des titres dans la file.
// Vanilla JS + Web Animations API, styles dans fx.css (rien en ligne : CSP du kit). prefers-reduced-motion respecté :
// les vols deviennent des fondus courts, rien ne rebondit.
//
// Le moment fort, « Son trouvé » (fx.reveal), est un composant à part (calque .fx-reveal) : pochette au centre,
// titre, artiste, et le beat qui suit l'extrait en cours (meter.js). L'agent s'en sert après un fredonnement ;
// tout son visuel est dans le bloc « Son trouvé » de fx.css, pour le refaire d'après une capture sans toucher au JS.

import * as P from './player.js';
import { bands, wire, level as meterLevel, live as meterLive } from './meter.js';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const list = (t) => (Array.isArray(t) ? t : t ? [t] : []).map(P.normalizeTrack).filter(Boolean);
export const coverOf = (t, size = 500) => { const n = P.normalizeTrack(t); return n ? P.trackCover(n, size) : ''; };
const EASE_OUT = 'cubic-bezier(.2,.9,.3,1)', EASE_POP = 'cubic-bezier(.2,.9,.25,1.18)', EASE_FLY = 'cubic-bezier(.55,0,.25,1)';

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
/** La partie visible d'un élément dans la zone de contenu (sous la barre du haut) ; la zone entière s'il est petit. */
function visibleRect(sel) {
  const c = contentRect(), bar = document.querySelector('.topbar')?.getBoundingClientRect();
  const top = Math.max(c.top, bar ? bar.bottom : c.top), area = { left: c.left, top, width: c.width, height: c.top + c.height - top };
  const r = rectOf(sel);
  if (!r) return area;
  const l = Math.max(r.left, area.left), t = Math.max(r.top, area.top);
  const w = Math.min(r.left + r.width, area.left + area.width) - l, h = Math.min(r.top + r.height, area.top + area.height) - t;
  return w > area.width * 0.5 && h > area.height * 0.6 ? { left: l, top: t, width: w, height: h } : area;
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

// ---------------------------------------------------------------- Son trouvé : le grand moment
let current = null; // { skip } du « Son trouvé » à l'écran

/**
 * « Son trouvé » : la pochette au centre de l'écran, le titre, l'artiste et le beat qui suit l'extrait qui joue.
 * Puis la pochette rétrécit et vole vers sa destination.
 * opts :
 *   from    élément ou rectangle d'où part la pochette (une carte candidate) ; sinon elle éclot au centre
 *   phrase  la phrase du haut (« Ah oui, c’est ce son ! »)
 *   play    true (défaut) : dz.play(track) ; false si l'appelant joue lui-même
 *   hold    durée d'affichage en ms (défaut 3200) ; un clic ou Échap abrège
 *   land    où la pochette se pose : 'player' (défaut, la pochette du lecteur), 'star' (une étoile au centre
 *           de #lot-root, la galaxie), un élément, un rectangle, ou false (simple fondu)
 *   beforeLand  fonction (async) appelée juste avant le vol : naviguer, prévenir la carte…
 * Renvoie une promesse résolue à l'atterrissage.
 */
export async function reveal(track, { from = null, phrase = 'Ah oui, c’est ce son !', play = true, hold = 3200, land = 'player', beforeLand = null } = {}) {
  const t = P.normalizeTrack(track);
  if (!t) return;
  current?.skip?.('replace');
  const R = reduced();
  wire();
  if (play && dzRef) dzRef.play(t);

  const root = el('div', 'fx-reveal'); root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', `Son trouvé : ${t.title}, ${t.artist?.name || ''}`);
  const veil = el('div', 'fx-reveal__veil');
  const box = el('div', 'fx-reveal__box');
  const kicker = el('p', 'fx-reveal__kicker', phrase);
  const stageEl = el('div', 'fx-reveal__stage');
  const beat = el('canvas', 'fx-reveal__beat');
  const coverWrap = el('div', 'fx-reveal__cover');
  const im = el('img'); im.alt = ''; im.src = coverOf(t, 500);
  coverWrap.append(im);
  stageEl.append(beat, coverWrap);
  const text = el('div', 'fx-reveal__text');
  const title = el('strong', '', t.title), artist = el('span', '', t.artist?.name || '');
  text.append(title, artist);
  const live = el('div', 'fx-reveal__live');
  const eq = el('span', 'fx-eq'); for (let i = 0; i < 4; i++) eq.append(el('i'));
  const liveLabel = el('span', 'fx-reveal__livelabel', 'Chargement de l’extrait…');
  const bar = el('span', 'fx-reveal__bar'); const fill = el('i'); bar.append(fill);
  live.append(eq, liveLabel, bar);
  box.append(kicker, stageEl, text, live);
  root.append(veil, box);
  const c = contentRect();
  Object.assign(root.style, { left: `${c.left}px`, top: `${c.top}px`, width: `${c.width}px`, height: `${c.height}px` });
  document.body.append(root);

  // ---- le beat : des ovales en miroir autour de la pochette, qui suivent l'extrait (graves au centre)
  let raf = 0, intro = 0, outro = 0, burstAt = -1;
  const drawBeat = (now) => {
    const r = beat.getBoundingClientRect(), d = devicePixelRatio || 1;
    if (!r.width) { raf = requestAnimationFrame(drawBeat); return; }
    if (beat.width !== Math.round(r.width * d) || beat.height !== Math.round(r.height * d)) { beat.width = Math.round(r.width * d); beat.height = Math.round(r.height * d); }
    const ctx = beat.getContext('2d'); ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, r.width, r.height);
    const playingThis = !dzRef?.audio.paused && String(P.current()?.id) === String(t.id);
    const half = Math.max(8, Math.round(r.width / 2 / 20)), cw = r.width / 2 / half, rx = cw * 0.36, mid = r.height / 2;
    const b = bands(half, now);
    const lvl = b.slice(0, 6).reduce((s, v) => s + v, 0) / 6;
    coverWrap.style.setProperty('--lvl', playingThis ? lvl.toFixed(3) : '0');
    const since = burstAt < 0 ? 9 : (now - burstAt) / 650;
    for (let k = 0; k < half; k++) {
      const u = (k + 0.5) / half; // 0 au centre, 1 au bord
      const grow = Math.max(0, Math.min(1, intro * 1.6 - u * 0.6)) * (1 - outro);
      if (grow <= 0) continue;
      const wave = since < 1 ? Math.exp(-Math.pow((u - since) * 5, 2)) * (1 - since) : 0;
      const v = Math.min(1, (playingThis ? b[k] : 0.08 + 0.05 * Math.sin(now / 300 + k)) + wave * 0.8);
      const ry = Math.max(rx, (mid - 4) * (0.12 + 0.88 * v) * grow);
      const alpha = (1 - u * 0.75) * grow;
      ctx.fillStyle = wave > 0.3 ? `rgba(208,154,255,${alpha})` : `rgba(162,56,255,${alpha})`;
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.ellipse(r.width / 2 + side * (k + 0.5) * cw, mid, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    // la ligne « en lecture » : état et progression de l'extrait
    if (playingThis) {
      const a = dzRef.audio;
      liveLabel.textContent = 'En lecture';
      if (a.duration) fill.style.transform = `scaleX(${Math.min(1, a.currentTime / a.duration)})`;
      eq.querySelectorAll('i').forEach((e, i) => { e.style.transform = `scaleY(${(0.25 + 0.75 * b[Math.min(b.length - 1, i * 2)]).toFixed(3)})`; });
    }
    raf = requestAnimationFrame(drawBeat);
  };
  raf = requestAnimationFrame(drawBeat);
  const ramp = (ms, set) => new Promise((res) => { const s = performance.now(); const step = (n) => { const k = Math.min(1, (n - s) / ms); set(1 - Math.pow(1 - k, 3)); if (k < 1) requestAnimationFrame(step); else res(); }; requestAnimationFrame(step); });

  // ---- entrée
  veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: R ? 120 : 320, fill: 'forwards' });
  const enter = (e, delay) => e.animate([{ opacity: 0, transform: 'translateY(.6em) scaleY(1.25)' }, { opacity: 1, transform: 'translateY(-.04em) scaleY(.96)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: R ? 150 : 420, delay: R ? 0 : delay, easing: EASE_OUT, fill: 'backwards' });
  enter(kicker, 0);
  await frame();
  const target = coverWrap.getBoundingClientRect();
  const src = rectOf(from);
  if (src && !R) {
    // La pochette de départ est déjà chargée (la carte candidate) : c'est elle qui vole, la grande la remplace ensuite.
    const loaded = from instanceof HTMLImageElement && from.complete && from.naturalWidth ? from.currentSrc || from.src : im.src;
    im.style.opacity = '0';
    await fly(src, target, { src: loaded, size: target.width, radius: [8, 18], duration: 680, arc: 0.12, easing: EASE_POP });
    im.style.opacity = '';
  } else if (!R) {
    await im.animate([{ opacity: 0, transform: 'scale(.45) rotate(-7deg)' }, { opacity: 1, transform: 'scale(1.06) rotate(1.5deg)', offset: 0.62 }, { transform: 'none' }], { duration: 640, easing: EASE_OUT }).finished.catch(() => {});
  }
  burstAt = performance.now();
  ramp(R ? 1 : 700, (k) => { intro = k; });
  if (!R) coverWrap.classList.add('is-landed');
  enter(title, 60); enter(artist, 140); enter(live, 240);

  // ---- on reste, puis on part (clic, Échap ou fin du délai)
  let skipped = null;
  const held = new Promise((res) => {
    const timer = setTimeout(res, hold);
    const done = (why) => { clearTimeout(timer); skipped = why || 'skip'; res(); };
    current = { skip: done };
    root.addEventListener('click', () => done('click'));
    const onKey = (e) => { if (e.key === 'Escape') { done('escape'); } };
    document.addEventListener('keydown', onKey);
    root._offKey = () => document.removeEventListener('keydown', onKey);
  });
  await held;
  root._offKey?.();
  if (skipped === 'replace') { cancelAnimationFrame(raf); root.remove(); return; }
  current = null;
  root.style.pointerEvents = 'none';

  // ---- sortie : le texte s'efface, le beat se replie, la pochette vole
  if (beforeLand) { try { await beforeLand(); } catch (e) { console.warn('[dz.fx] reveal beforeLand', e); } }
  const fade = (e, d = 0) => e.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-.3em)' }], { duration: R ? 120 : 220, delay: R ? 0 : d, easing: 'ease-in', fill: 'forwards' });
  fade(kicker); fade(text, 40); fade(live, 80);
  ramp(R ? 1 : 320, (k) => { outro = k; });
  const coverRect = coverWrap.getBoundingClientRect();
  let dest = null, star = false;
  if (land === 'star') { const cc = center(visibleRect('#lot-root')); dest = { left: cc.x - 32, top: cc.y - 32, width: 64, height: 64 }; star = true; }
  else if (land === 'player') dest = rectOf('#pl-cover');
  else if (land) dest = rectOf(land);
  veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: R ? 150 : 520, delay: R ? 0 : 260, easing: 'ease-in', fill: 'forwards' });
  if (dest && !R) {
    coverWrap.style.visibility = 'hidden';
    const flyer = await fly(coverRect, dest, { src: im.src, size: dest.width, radius: [18, star ? dest.width / 2 : 6], duration: star ? 950 : 820, arc: star ? 0.22 : 0.3, keep: star });
    cancelAnimationFrame(raf); root.remove();
    if (star) {
      // Atterrissage : la pochette ronde se contracte en une étoile blanche qui brille, puis s'éteint doucement
      // (la carte, si elle est là, fait naître la sienne au même endroit).
      const s = el('div', 'fx-star'); const cc = center(dest);
      s.style.left = `${cc.x}px`; s.style.top = `${cc.y}px`;
      layer().append(s);
      burst(dest, { color: 'light', size: 1.4 });
      const fin = flyer?.getAnimations()[0];
      flyer?.animate([{ opacity: 1, filter: 'brightness(1)' }, { opacity: 1, filter: 'brightness(1.8)', offset: 0.4 }, { opacity: 0, filter: 'brightness(3)' }], { duration: 520, easing: 'ease-in', fill: 'forwards' })
        .finished.then(() => { fin?.cancel(); flyer.remove(); }, () => flyer?.remove());
      s.animate([
        { transform: 'translate(-50%,-50%) scale(0)', opacity: 0 },
        { transform: 'translate(-50%,-50%) scale(1.5)', opacity: 1, offset: 0.12 },
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.22 },
        { transform: 'translate(-50%,-50%) scale(1.15)', opacity: 1, offset: 0.5 },
        { transform: 'translate(-50%,-50%) scale(.5)', opacity: 0 },
      ], { duration: 2400, easing: 'ease-out', fill: 'forwards' }).finished.then(() => s.remove(), () => s.remove());
    } else {
      burst(dest, { size: 0.7 });
      pulse(document.querySelector('.player__cover'), { scale: 1.12 });
    }
  } else {
    await coverWrap.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.92)' }], { duration: 220, fill: 'forwards' }).finished.catch(() => {});
    cancelAnimationFrame(raf); root.remove();
  }
}

/** API publique, exposée en dz.fx. */
export const fxApi = Object.freeze({
  reveal, found, queued, playlistCreated, banner, burst, pulse, fly,
  /** Niveau de la musique, 0 à 1 (réel si l'analyse est branchée, simulé sinon), et n bandes des graves aux aigus. */
  level: () => meterLevel(), bands: (n = 16) => bands(n), analysing: () => meterLive(),
});
export function initFx(dz) { dzRef = dz; }

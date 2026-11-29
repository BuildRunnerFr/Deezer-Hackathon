// window.dz.playlists : les playlists créées dans la réplique (voyage, soirée...), branchées sur la barre latérale,
// Bibliothèque > Playlists et la page playlist (#/playlist/local-<n>). La logique pure vit dans playlist-store.js.
// dz.fx.playlistCreated (fx.js) passe par ici : une seule entrée de barre latérale par playlist.
import { createStore, membersLine, totalDuration } from './playlist-store.js';
import { normalizeTrack, trackCover } from './player.js';
import { img } from '../data.js';
import { esc, icon } from './util.js';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const EASE_OUT = 'cubic-bezier(.2,.9,.3,1)';

function safeStorage() {
  try { const s = window.localStorage; s.getItem('dz.test'); return s; } catch { return null; }
}
const store = createStore({ storage: safeStorage() });

// ---------------------------------------------------------------- Rendu commun
/** Jusqu'à 4 pochettes distinctes (ou la pochette imposée par `cover`, passée par le relais d'images : la CSP refuse le CDN direct). */
export function coversOf(p, size = 250) {
  if (!p) return [];
  if (p.cover) return [img(p.cover)];
  return [...new Set((p.tracks || []).map((t) => trackCover(normalizeTrack(t), size)).filter(Boolean))].slice(0, 4);
}
const EMPTY = '<span class="fx-mosaic__empty"></span>';
const mosaicInner = (covers) => (covers.length ? (covers.length >= 4 ? covers : covers.slice(0, 1)).map((src) => `<img src="${esc(src)}" alt="">`).join('') : EMPTY);
/**
 * Pochette en mosaïque des 4 premières pochettes, comme Deezer pour une playlist sans visuel.
 * Une playlist n'est jamais sans image : si la pochette imposée ne charge pas, la mosaïque des titres la remplace
 * (data-spare, lu par l'écouteur d'erreur ci-dessous) ; à défaut, le fond gris de la mosaïque vide.
 */
export function mosaicHtml(p, cls = '', size = 250) {
  const covers = coversOf(p, size);
  const spare = p?.cover ? coversOf({ ...p, cover: '' }, size) : [];
  return `<span class="${cls} fx-mosaic fx-mosaic--${covers.length >= 4 ? 4 : 1}"${spare.length ? ` data-spare="${esc(JSON.stringify(spare))}"` : ''}>${mosaicInner(covers)}</span>`;
}
/** Ce que devient une mosaïque dont une image ne charge pas : { inner, four } à poser, ou null pour retirer la seule image fautive. */
export function mosaicRescue(spareJson) {
  let spare = [];
  try { spare = JSON.parse(spareJson || '[]').filter((u) => typeof u === 'string' && u); } catch { /* attribut illisible */ }
  return spare.length ? { inner: mosaicInner(spare), four: spare.length >= 4 } : null;
}
if (typeof document !== 'undefined') {
  // Les erreurs d'image ne remontent pas : on les prend à la descente, pour toute mosaïque de la page.
  document.addEventListener('error', (e) => {
    const el = e.target, box = el?.tagName === 'IMG' ? el.closest('.fx-mosaic') : null;
    if (!box) return;
    const rescue = mosaicRescue(box.dataset.spare);
    delete box.dataset.spare;
    if (!rescue) { const empty = document.createElement('span'); empty.className = 'fx-mosaic__empty'; el.replaceWith(empty); return; }
    box.classList.toggle('fx-mosaic--4', rescue.four); box.classList.toggle('fx-mosaic--1', !rescue.four);
    box.innerHTML = rescue.inner;
  }, true);
}
export const ownerLine = (p) => (p.collaborative ? membersLine(p.members) : 'par toi');

/** La playlist sous la forme qu'attendent les vues (list : titres normalisés, duration en secondes). */
export function asPlaylist(id) {
  const p = store.get(id);
  if (!p) return null;
  return { ...p, isLocal: true, list: p.tracks.map(normalizeTrack).filter(Boolean), duration: totalDuration(p.tracks) };
}

// ---------------------------------------------------------------- Barre latérale
function sidebarItemHtml(p) {
  return `<li class="fx-slot" data-local-pl="${esc(p.id)}"><a class="side-pl__item" href="#/playlist/${esc(p.id)}" data-pl="${esc(p.id)}">${mosaicHtml(p, 'side-pl__cover', 120)}<span class="side-pl__text"><span class="side-pl__title ellipsis">${esc(p.title)}</span><span class="side-pl__sub">${p.collaborative ? 'Collaborative' : 'par toi'}</span></span></a></li>`;
}
/** Les entrées des playlists locales, à placer sous « Coups de cœur » (renderSidebar d'app.js). */
export const sidebarHtml = () => store.list().map(sidebarItemHtml).join('');

/** Crée ou met à jour l'entrée de la barre latérale ; renvoie le <li>. animate : l'entrée s'ouvre. */
export function ensureSidebarEntry(id, { animate = true } = {}) {
  const ul = document.getElementById('side-playlists');
  const p = store.get(id);
  if (!ul || !p) return null;
  const tpl = document.createElement('template');
  tpl.innerHTML = sidebarItemHtml(p);
  const li = tpl.content.firstElementChild;
  const old = ul.querySelector(`[data-local-pl="${CSS.escape(p.id)}"]`);
  if (old) {
    li.firstElementChild.classList.toggle('is-active', old.firstElementChild.classList.contains('is-active'));
    old.replaceWith(li);
    return li;
  }
  // Sous « Coups de cœur », là où Deezer range les playlists récentes.
  const first = ul.firstElementChild;
  if (first) first.after(li); else ul.append(li);
  if (animate && !reduced()) {
    const h = li.scrollHeight;
    li.animate([{ height: '0px', opacity: 0 }, { height: `${h}px`, opacity: 1 }], { duration: 320, easing: EASE_OUT });
  }
  if (location.hash === `#/playlist/${p.id}`) li.firstElementChild.classList.add('is-active');
  return li;
}

let deferSidebar = false;
store.on('create', (p) => { if (!deferSidebar) ensureSidebarEntry(p.id); });
store.on('update', (p) => ensureSidebarEntry(p.id, { animate: false }));
store.on('remove', (p) => document.querySelector(`#side-playlists [data-local-pl="${CSS.escape(p.id)}"]`)?.remove());

/**
 * Pour dz.fx.playlistCreated : retrouve la playlist (par id, sinon par titre) ou la crée sans encore l'afficher
 * dans la barre latérale (l'animation ouvre l'entrée au bon moment). Renvoie l'id.
 */
export function linkForFx(opts) {
  if (opts.id && store.get(opts.id)) return opts.id;
  const same = store.findByTitle(opts.title);
  if (same) return same.id;
  deferSidebar = true;
  try { return store.create(opts).id; } finally { deferSidebar = false; }
}

// ---------------------------------------------------------------- « Créer une playlist » : les deux choix
let menuEl = null, menuBtn = null;
const CHOICES = [
  { href: '#/voyage', icon: 'playlistAdd', title: 'Nouveau voyage', line: 'D’un style à un autre' },
  { href: '#/soiree', icon: 'credits', title: 'Playlist collaborative', line: 'À plusieurs, en direct' },
];
export function openCreateMenu(button) {
  if (menuEl && menuBtn === button) return closeCreateMenu();
  closeCreateMenu();
  menuEl = document.createElement('div');
  menuEl.className = 'menu menu--create is-open';
  menuEl.id = 'create-menu';
  menuEl.setAttribute('role', 'menu');
  menuEl.setAttribute('aria-label', 'Créer une playlist');
  // Téléphone sans micro (vitrine en http) : le voyage s'ouvre avec son champ de saisie (#/voyage?saisie, lot trajet).
  const typed = !navigator.mediaDevices?.getUserMedia && !!window.matchMedia?.('(max-width: 760px)').matches;
  menuEl.innerHTML = CHOICES.map((c) => `<a class="menu__item menu__item--choice" role="menuitem" href="${typed && c.href === '#/voyage' ? '#/voyage?saisie' : c.href}"><span class="side-pl__create">${icon(c.icon)}</span><span class="menu__choice"><b>${esc(c.title)}</b><span>${esc(c.line)}</span></span></a>`).join('');
  document.body.append(menuEl);
  menuBtn = button;
  button.setAttribute('aria-expanded', 'true');
  button.classList.add('is-open');
  const r = button.getBoundingClientRect();
  const w = menuEl.offsetWidth, h = menuEl.offsetHeight;
  let left = r.left;
  if (left + w > innerWidth - 8) left = r.right - w;
  let top = r.bottom + 8;
  if (top + h > innerHeight - 89) top = Math.max(8, r.top - h - 8);
  menuEl.style.left = `${Math.round(Math.max(8, left))}px`; // CSSOM : autorisé sous CSP
  menuEl.style.top = `${Math.round(top)}px`;
  menuEl.querySelector('.menu__item')?.focus({ preventScroll: true });
}
export function closeCreateMenu() {
  if (!menuEl) return;
  menuEl.remove(); menuEl = null;
  if (menuBtn) { menuBtn.setAttribute('aria-expanded', 'false'); menuBtn.classList.remove('is-open'); menuBtn = null; }
}
document.addEventListener('pointerdown', (e) => {
  if (menuEl && !e.target.closest('#create-menu') && !e.target.closest('[data-action="create-playlist"]')) closeCreateMenu();
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCreateMenu(); });
window.addEventListener('hashchange', closeCreateMenu);
window.addEventListener('resize', closeCreateMenu);

// ---------------------------------------------------------------- API publique : dz.playlists
let lastOnMap = null;
export function setLastOnMap(detail) { lastOnMap = detail; }

export const playlistsApi = Object.freeze({
  /**
   * Crée la playlist (ou met à jour celle du même kind et du même titre) et renvoie { id } (id 'local-<n>').
   * opts : { title, tracks, sub?, cover?, kind?: 'voyage' | 'soiree' | string, collaborative?, members? }.
   */
  create: (opts) => ({ id: store.create(opts).id }),
  list: () => store.list(),
  get: (id) => store.get(id),
  /** Ouvre la page de la playlist (#/playlist/<id>). */
  open: (id) => { location.hash = `#/playlist/${id}`; },
  /** update(id, { title?, tracks?, sub?, cover?, collaborative?, members? }) : modifie une playlist créée ici (null si inconnue). */
  update: (id, patch) => store.update(id, patch),
  remove: (id) => store.remove(id),
  /** Événements : create, update, remove (la playlist en argument). Renvoie le désabonnement. */
  on: (event, fn) => store.on(event, fn),
  /** Le detail du dernier « Voir sur la galaxie » (pour une carte qui s'abonne après coup), ou null. */
  lastOnMap: () => lastOnMap,
});

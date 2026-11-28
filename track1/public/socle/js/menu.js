// Menu « … » d'un titre : un seul composant, réutilisé partout (playlist, file, artiste, recherche).
// Nos fonctions ajoutent leurs entrées par window.dz.menu.add({ id, label, icon, onClick(track) }) :
// elles s'affichent en tête de liste, sous un séparateur.
import { esc, icon, toast } from './util.js';
import { queued } from './fx.js';
import * as P from './player.js';

const custom = [];
let openState = null; // { button, track, row }

const builtins = [
  { id: 'play-next', label: 'Écouter juste après', icon: 'playNext', run: (t, from) => { P.playNext(t); queued(t, from); toast('Le titre sera joué juste après'); } },
  { id: 'add-queue', label: "Ajouter à la file d'attente", icon: 'addQueue', run: (t, from) => { P.addToQueue(t); queued(t, from); toast("Ajouté à la file d'attente"); } },
  { id: 'mix', label: 'Mix inspiré par ce titre', icon: 'mix' },
  { id: 'like', label: (t) => (P.isLiked(t) ? 'Retirer de mes favoris' : 'Ajouter à mes favoris'), icon: 'heart', run: (t) => { const v = P.like(t); toast(v ? 'Ajouté à tes coups de cœur' : 'Retiré de tes coups de cœur'); } },
  { id: 'dislike', label: 'Ne pas me recommander ce titre', icon: 'block' },
  { id: 'playlist', label: 'Ajouter à une playlist...', icon: 'playlistAdd', chevron: true },
  { id: 'lyrics', label: 'Écouter avec les paroles', icon: 'mic' },
  { id: 'share', label: 'Partager', icon: 'share' },
  { id: 'pin', label: 'Épingler dans la barre latérale', icon: 'pin' },
  { id: 'credits', label: 'Voir les crédits', icon: 'credits', chevron: true },
  { id: 'report', label: 'Signaler un problème', icon: 'report' },
];

const el = () => document.getElementById('menu');

export const menuApi = {
  /** Ajoute (ou remplace, même id) une entrée en tête du menu. Renvoie une fonction de retrait. */
  add(item) {
    if (!item || !item.id || !item.label) throw new Error('dz.menu.add : id et label requis');
    const i = custom.findIndex((c) => c.id === item.id);
    if (i >= 0) custom.splice(i, 1, item); else custom.push(item);
    return () => menuApi.remove(item.id);
  },
  remove(id) { const i = custom.findIndex((c) => c.id === id); if (i >= 0) custom.splice(i, 1); },
  list() { return custom.slice(); },
  close,
};

function renderIcon(ic) {
  if (!ic) return icon('mix');
  if (typeof ic === 'string' && ic.trim().startsWith('<svg')) return ic; // SVG fourni par l'appelant
  return icon(ic) || icon('mix');
}

export function openMenu(button, track) {
  const m = el();
  if (openState && openState.button === button) { close(); return; }
  close();
  const t = P.normalizeTrack(track);
  const label = (it) => (typeof it.label === 'function' ? it.label(t) : it.label);
  const customHtml = custom.map((it, i) => `<button class="menu__item menu__item--custom" role="menuitem" type="button" data-menu-custom="${i}">${renderIcon(it.icon)}<span>${esc(label(it))}</span></button>`).join('');
  const builtinHtml = builtins.map((it, i) => `<button class="menu__item" role="menuitem" type="button" data-menu-builtin="${i}">${icon(it.icon)}<span>${esc(label(it))}</span>${it.chevron ? `<span class="menu__chev">${icon('chevronRight')}</span>` : ''}</button>`).join('');
  m.innerHTML = (customHtml ? customHtml + '<div class="menu__sep" role="separator"></div>' : '') + builtinHtml;
  m.classList.add('is-open');
  button.classList.add('is-open');
  button.setAttribute('aria-expanded', 'true');
  const row = button.closest('.track, .qrow, .toptrack');
  if (row) row.classList.add('is-menu');
  openState = { button, track: t, row, at: performance.now() };
  position(button);
  m.querySelector('.menu__item')?.focus({ preventScroll: true });
}

function position(button) {
  const m = el();
  const r = button.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  const vw = window.innerWidth, vh = window.innerHeight - 81;
  let left = r.right + 9;
  if (left + w > vw - 8) left = r.left - w - 9;
  let top = r.top;
  if (top + h > vh - 8) top = Math.max(8, vh - 8 - h);
  m.style.left = `${Math.round(left)}px`; // CSSOM : autorisé sous CSP (pas d'attribut style)
  m.style.top = `${Math.round(top)}px`;
}

export function close() {
  if (!openState) return;
  const m = el();
  m.classList.remove('is-open');
  m.innerHTML = '';
  openState.button.classList.remove('is-open');
  openState.button.setAttribute('aria-expanded', 'false');
  if (openState.row) openState.row.classList.remove('is-menu');
  openState = null;
}

export function initMenu() {
  const m = el();
  m.addEventListener('click', (e) => {
    const b = e.target.closest('.menu__item');
    if (!b || !openState) return;
    const t = openState.track;
    if (b.dataset.menuCustom !== undefined) {
      const it = custom[Number(b.dataset.menuCustom)];
      close();
      try { it && it.onClick && it.onClick(t); } catch (err) { console.error('[dz.menu]', it.id, err); }
      return;
    }
    const it = builtins[Number(b.dataset.menuBuiltin)];
    const from = openState.row?.querySelector('img') || openState.row || openState.button; // d'où partent les animations
    close();
    if (it.run) it.run(t, from); else toast(`${typeof it.label === 'function' ? it.label(t) : it.label.replace('...', '')} : pas disponible dans la réplique`);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!openState) return;
    if (e.target.closest('#menu') || e.target.closest('[data-action="menu"]') === openState.button) return;
    close();
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', close);
  document.addEventListener('scroll', (e) => {
    if (!openState || performance.now() - openState.at < 400) return;
    if (e.target instanceof Element && e.target.closest('#menu')) return;
    close();
  }, true);
}

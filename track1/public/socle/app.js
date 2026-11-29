// Réplique de la web app Deezer : coque, routage par hash, lecteur, API window.dz.
import { isDemo, demoReady } from './js/demo.js'; // en premier : adresse lue (/socIe/ = démo), fetch enveloppé
import * as D from './data.js';
import * as P from './js/player.js';
import * as V from './js/views.js';
import { esc, icon, mmss, hydrateIcons, toast } from './js/util.js';
import { initMenu, openMenu, menuApi, close as closeMenu } from './js/menu.js';
import { agentApi, initAgent } from './js/agent.js';
import { fxApi, initFx, queued as fxQueued } from './js/fx.js';
import { initMeter } from './js/meter.js';
import { initFound } from './js/found.js';
import { initFullPlayer, openQueue, closeQueue, toggleQueue, queueOpen } from './js/fullplayer.js';
import * as PL from './js/playlists.js';

const $ = (sel) => document.querySelector(sel);
const view = $('#view');
const main = $('#main');
const searchInput = $('#search-input');
const searchbox = $('#searchbox');

// ---------------- Routage ----------------
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '') || 'accueil';
  const [path, query = ''] = raw.split('?');
  const params = new URLSearchParams(query);
  return { path: decodeURIComponent(path), parts: path.split('/').map(decodeURIComponent), params };
}

const routes = {
  accueil: () => V.home(),
  explorer: () => V.explorer(),
  'coups-de-coeur': () => V.favorites(),
  bibliotheque: (p) => V.library(p[1] || 'playlists'),
  playlist: (p) => V.playlist(p[1]),
  artiste: (p) => V.artist(p[1]),
  recherche: (_, params) => V.searchPage(params.get('q') || ''),
  'blind-test': () => V.blindTest(),
  galaxie: () => V.lotPage('Galaxie'),
  jeu: () => V.lotPage('Pourquoi ce son ?'),
  voyage: () => V.lotPage('Voyage'),
  soiree: () => V.lotPage('Soirée'),
  lot: (p) => V.lotPage(p[1] || 'Lot'),
};

// Pages des lots : chaque lot fournit, dans SON dossier public, un module socle.js qui exporte
// mount(root, dz) et renvoie (facultatif) une fonction de démontage. Aucun fichier du socle à modifier.
// #/lot/<dossier> charge /<dossier>/socle.js pour tout autre lot.
const LOT_MODULES = { galaxie: '/map/socle.js', jeu: '/game/socle.js', voyage: '/agent/socle.js', soiree: '/room/socle.js' };
let unmountLot = null;
let afterMount = null; // { route, fn } : à lancer une fois la page du lot montée (« Voir sur la galaxie »)
const SETUP_MODULES = ['/voice/socle.js', '/hum/socle.js'];
async function mountLot(route, parts) {
  try { await mountLotModule(route, parts); } finally {
    if (afterMount && afterMount.route === route && parseHash().parts[0] === route) {
      const { fn } = afterMount; afterMount = null;
      requestAnimationFrame(() => fn());
    }
  }
}
async function mountLotModule(route, parts) {
  if (unmountLot) { try { unmountLot(); } catch (e) { console.warn('[replique] démontage', e); } unmountLot = null; }
  const src = route === 'lot' ? (/^[a-z0-9-]+$/.test(parts[1] || '') ? `/${parts[1]}/socle.js` : null) : LOT_MODULES[route];
  const root = document.getElementById('lot-root');
  if (!src || !root) return;
  try {
    // Le serveur peut redémarrer au moment du clic (une fusion, en démo) : on réessaie le chargement du module avant
    // de renoncer. L'adresse change à chaque essai, car le navigateur garde en mémoire un import qui a échoué.
    const hash = location.hash;
    let mod = null, lastError = null;
    for (let n = 0; n < 4 && !mod; n++) {
      try { mod = await import(n ? `${src}?essai=${n}` : src); }
      catch (e) { lastError = e; await new Promise((r) => setTimeout(r, 1200)); if (location.hash !== hash) return; }
    }
    if (!mod) throw lastError;
    if (typeof mod.mount !== 'function') throw new Error(`${src} n'exporte pas mount(root, dz)`);
    const off = await mod.mount(root, window.dz);
    if (typeof off === 'function') unmountLot = off;
  } catch (e) {
    console.warn('[replique] page de lot', src, e.message);
    // Rien à l'écran : le message pour les développeurs est dans la console, jamais devant un spectateur.
    console.warn(`[replique] cette page attend ${src} : un module qui exporte mount(root, dz)`);
    root.innerHTML = '<div class="lot-empty" hidden></div>';
  }
}

let renderSeq = 0;
let lastPath = '';
async function render({ keepScroll = false } = {}) {
  const seq = ++renderSeq;
  const { path, parts, params } = parseHash();
  const fn = routes[parts[0]];
  closeMenu();
  if (queueOpen() && !keepScroll) closeQueue();
  let html;
  try {
    html = fn ? await fn(parts, params) : V.notFound();
  } catch (e) {
    console.error('[replique] rendu', path, e);
    html = V.notFound('Erreur de chargement');
  }
  if (seq !== renderSeq) return;
  view.innerHTML = html;
  view.dataset.route = parts[0];
  hydrateIcons(view);
  setupCarousels(view);
  updateNav(path, parts);
  if (parts[0] !== 'recherche' && document.activeElement !== searchInput) setSearchValue('');
  if (parts[0] === 'recherche' && document.activeElement !== searchInput) setSearchValue(params.get('q') || '');
  if (!keepScroll && path !== lastPath) main.scrollTop = 0;
  // Changement de page : la nouvelle vue entre en fondu court (160 ms) au lieu d'apparaître d'un coup. Pas au premier
  // affichage, pas quand seuls les paramètres changent (#/galaxie?recap), pas si l'utilisateur réduit les animations.
  if (lastPath && path !== lastPath && !keepScroll && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    view.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  }
  lastPath = path;
  document.title = titleFor(parts);
  window.dispatchEvent(new CustomEvent('dz:route', { detail: { route: parts[0], path, params: Object.fromEntries(params) } }));
  mountLot(parts[0], parts);
}

function titleFor(parts) {
  const h = view.querySelector('h1');
  const name = h ? h.textContent.trim() : '';
  if (parts[0] === 'accueil') return 'Deezer';
  return name ? `${name} - Deezer` : 'Deezer';
}

// Le voyage, la soirée et les pages de lot (#/lot/hum) s'ouvrent depuis « Créer une playlist » ou l'agent, pas depuis
// Explorer : aucune entrée n'y est allumée. Blind Test et « Pourquoi ce son ? » sont des tuiles d'Explorer.
function updateNav(path, parts) {
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const n = a.dataset.nav;
    a.classList.toggle('is-active', n === path || (n === 'explorer' && ['blind-test', 'jeu'].includes(parts[0])));
  });
  document.querySelectorAll('.side-pl__item[data-pl]').forEach((a) => {
    const id = a.dataset.pl;
    a.classList.toggle('is-active', (parts[0] === 'playlist' && parts[1] === id) || (parts[0] === 'coups-de-coeur' && id === 'favorites'));
  });
}

window.addEventListener('hashchange', () => render());

// ---------------- Barre latérale : playlists ----------------
async function renderSidebar() {
  const lib = await D.getLibrary();
  const items = [
    `<li><a class="side-pl__item" href="#/coups-de-coeur" data-pl="favorites"><span class="side-pl__cover generic generic--heart">${icon('heartFill')}</span><span class="side-pl__text"><span class="side-pl__title ellipsis">Coups de cœur</span></span></a></li>`,
    PL.sidebarHtml(),
    ...lib.sidebarPlaylists.map((p) => `<li><a class="side-pl__item" href="#/playlist/${p.id}" data-pl="${p.id}"><img class="side-pl__cover" src="${D.playlistPicture(p, 56 * 2)}" alt=""><span class="side-pl__text"><span class="side-pl__title ellipsis">${esc(p.title)}</span><span class="side-pl__sub">par ${esc(p.user)}</span></span></a></li>`),
  ];
  $('#side-playlists').innerHTML = items.join('');
  const { path, parts } = parseHash();
  updateNav(path, parts);
}

// ---------------- Carrousels ----------------
function setupCarousels(root) {
  root.querySelectorAll('[data-carousel]').forEach((sec) => {
    const sc = sec.querySelector('.carousel, .mix-grid');
    const prev = sec.querySelector('[data-action="carousel-prev"]');
    const nextB = sec.querySelector('[data-action="carousel-next"]');
    if (!sc || !prev || !nextB) return;
    const update = () => {
      prev.disabled = sc.scrollLeft <= 2;
      nextB.disabled = sc.scrollLeft + sc.clientWidth >= sc.scrollWidth - 2;
    };
    sc.addEventListener('scroll', update, { passive: true });
    requestAnimationFrame(update);
    sec._scroller = sc;
  });
}

// ---------------- Recherche ----------------
let searchTimer;
function setSearchValue(v) {
  searchInput.value = v;
  searchbox.classList.toggle('has-value', !!v);
}
searchInput.addEventListener('input', () => {
  const v = searchInput.value;
  searchbox.classList.toggle('has-value', !!v);
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (!v.trim()) { if (parseHash().parts[0] === 'recherche') history.back(); return; }
    const target = `#/recherche?q=${encodeURIComponent(v)}`;
    if (parseHash().parts[0] === 'recherche') { history.replaceState(null, '', target); render({ keepScroll: true }); }
    else location.hash = target;
  }, 120);
});
searchbox.addEventListener('submit', (e) => { e.preventDefault(); });

// ---------------- Lecteur du bas ----------------
const plEls = {
  root: $('#player'), cover: $('#pl-cover'), title: $('#pl-title'), artist: $('#pl-artist'), like: $('#pl-like'),
  elapsed: $('#pl-elapsed'), duration: $('#pl-duration'), fill: $('#pl-fill'), bar: $('#pl-bar'),
  shuffle: $('#pl-shuffle'), repeat: $('#pl-repeat'), prev: $('#pl-prev'), mute: $('#pl-mute'),
};
function paintTrack(t) {
  if (!t) {
    plEls.cover.removeAttribute('src'); plEls.title.textContent = ''; plEls.artist.textContent = '';
    plEls.duration.textContent = '00:00';
    return;
  }
  plEls.cover.src = P.trackCover(t, 120);
  plEls.title.textContent = t.title;
  plEls.artist.textContent = t.artist.name;
  plEls.artist.href = t.artist.id ? `#/artiste/${t.artist.id}` : '#/accueil';
  plEls.title.href = plEls.artist.href;
  plEls.duration.textContent = mmss(t.duration);
  plEls.elapsed.textContent = '00:00';
  plEls.fill.style.transform = 'scaleX(0)';
  paintLike();
  markCurrentRows();
}
function paintLike() {
  const t = P.current();
  const liked = P.isLiked(t);
  plEls.like.classList.toggle('is-liked', liked);
  plEls.like.innerHTML = icon(liked ? 'heartFill' : 'heart');
}
function markCurrentRows() {
  const cur = P.current();
  view.querySelectorAll('[data-track-id]').forEach((row) => {
    const on = !!cur && row.dataset.trackId === String(cur.id);
    row.classList.toggle('is-current', on);
    const ov = row.querySelector('.track__playov');
    if (ov) ov.innerHTML = icon(on && P.isPlaying() ? 'pause' : 'play');
  });
  view.querySelectorAll('.mix').forEach((m) => {
    const t = V.lists.get(m.dataset.list)?.[Number(m.dataset.index)];
    m.classList.toggle('is-playing', !!(cur && t && String(t.id) === String(cur.id)));
  });
}
P.on('track', paintTrack);
P.on('play', () => { plEls.root.classList.add('is-playing'); $('#pl-play').setAttribute('aria-label', 'Pause'); markCurrentRows(); });
P.on('pause', () => { plEls.root.classList.remove('is-playing'); $('#pl-play').setAttribute('aria-label', 'Lecture'); markCurrentRows(); });
P.on('time', ({ currentTime, duration }) => {
  if (!duration || !isFinite(duration)) return;
  plEls.elapsed.textContent = mmss(currentTime);
  plEls.duration.textContent = mmss(duration);
  plEls.fill.style.transform = `scaleX(${Math.min(1, currentTime / duration)})`;
  plEls.bar.setAttribute('aria-valuenow', String(Math.round((currentTime / duration) * 100)));
});
P.on('like', ({ track }) => {
  paintLike();
  view.querySelectorAll('[data-action="like"]').forEach((b) => {
    const t = V.lists.get(b.dataset.list)?.[Number(b.dataset.index)];
    if (t && String(t.id) === String(track.id)) { const on = P.isLiked(t); b.classList.toggle('is-liked', on); b.innerHTML = icon(on ? 'heartFill' : 'heart'); }
  });
});
P.on('mode', ({ shuffle, repeat }) => { plEls.shuffle.classList.toggle('is-on', shuffle); plEls.repeat.classList.toggle('is-on', repeat); });
P.on('queue', () => { plEls.prev.classList.toggle('is-dim', P.player.state.index <= 0); });
// Source du son : « Morceau complet » (SDK) ou « Extrait », et le lien de connexion du kit quand on n'est pas connecté.
function paintSource(src) {
  const el = $('#pl-src'), form = $('#pl-login');
  if (!src || !el) return;
  el.hidden = false;
  el.textContent = src.full ? 'Morceau complet' : 'Extrait';
  el.classList.toggle('is-full', !!src.full);
  el.title = src.full ? 'Lecture complète avec ton compte Deezer' : (src.reason || 'Extrait de 30 s');
  form.hidden = !src.canLogin;
  if (src.canLogin) $('#pl-login-csrf').value = P.loginCsrf();
}
P.on('source', paintSource);
// Le jeton du formulaire peut être périmé (serveur relancé, connexion faite dans un autre onglet) : on le relit juste
// avant l'envoi. Si la session est déjà connectée, un simple rechargement suffit pour passer aux morceaux complets.
$('#pl-login')?.addEventListener('submit', async (event) => {
  const form = event.currentTarget;
  if (form.dataset.fresh === '1') return;
  event.preventDefault();
  try {
    const s = await fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' }).then((r) => r.json());
    if (s?.authenticated) return location.reload();
    if (s?.csrf) $('#pl-login-csrf').value = s.csrf;
  } catch { /* on tente quand même avec le jeton de la page */ }
  form.dataset.fresh = '1';
  form.submit();
});
P.on('error', ({ message }) => toast(message.includes('extrait') ? message : 'Extrait indisponible pour ce titre'));

let dragging = false;
function seekFromEvent(e) {
  const r = plEls.bar.getBoundingClientRect();
  P.seekRatio((e.clientX - r.left) / r.width);
}
plEls.bar.addEventListener('pointerdown', (e) => { dragging = true; plEls.bar.setPointerCapture(e.pointerId); seekFromEvent(e); });
plEls.bar.addEventListener('pointermove', (e) => { if (dragging) seekFromEvent(e); });
plEls.bar.addEventListener('pointerup', () => { dragging = false; });
plEls.bar.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') P.seekBy(5);
  if (e.key === 'ArrowLeft') P.seekBy(-5);
});

// Téléphone (mobile.css, moins de 760 px) : toucher le titre du mini-lecteur ouvre le lecteur en grand. Sur ordinateur,
// rien ne change : le lien mène à l'artiste.
const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
$('.player__text')?.addEventListener('click', (e) => { if (isPhone()) { e.preventDefault(); toggleQueue(); } });

// ---------------- Délégation des clics ----------------
const trackFrom = (el) => {
  const list = V.lists.get(el.dataset.list);
  return list ? { list, index: Number(el.dataset.index), track: list[Number(el.dataset.index)] } : null;
};

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  // les boutons à l'intérieur d'un lien ne doivent pas suivre le lien
  if (el.tagName === 'BUTTON' && el.closest('a')) e.preventDefault();
  switch (a) {
    case 'row-play': {
      if (e.target.closest('a, button')) return;
      const r = trackFrom(el); if (!r) return;
      if (P.current() && String(P.current().id) === String(r.track.id)) P.toggle();
      else P.play(r.track, r.list, r.index);
      break;
    }
    case 'play-track': { const r = trackFrom(el); if (r) P.play(r.track, r.list, r.index); break; }
    case 'play-list': {
      e.preventDefault();
      const list = V.lists.get(el.dataset.list); if (!list || !list.length) return;
      const i = el.dataset.shuffle ? Math.floor(Math.random() * list.length) : 0;
      P.setShuffle(!!el.dataset.shuffle);
      P.play(list[i], list, i);
      break;
    }
    case 'play-playlist': {
      e.preventDefault(); e.stopPropagation();
      const id = el.dataset.id;
      const p = /^local-/.test(id) ? PL.asPlaylist(id) : await D.getPlaylist(id);
      if (p && p.list.length) P.play(p.list[0], p.list, 0);
      break;
    }
    case 'play-artists': {
      e.preventDefault();
      const ids = el.dataset.ids.split(',');
      const arts = await Promise.all(ids.map((id) => D.getArtist(id)));
      const mixed = [];
      for (let i = 0; i < 10; i++) arts.forEach((ar) => ar && ar.top[i] && mixed.push(ar.top[i]));
      if (mixed.length) P.play(mixed[0], mixed, 0);
      break;
    }
    case 'play-mood': {
      const h = await D.getHome();
      const chart = h.chart.slice();
      const seed = [...el.dataset.mood].reduce((s, c) => s + c.charCodeAt(0), 0);
      const list = chart.map((t, i) => ({ t, k: (i * 7919 + seed * 31) % 97 })).sort((x, y) => x.k - y.k).map((x) => x.t);
      P.play(list[0], list, 0);
      toast(`${el.dataset.mood} : lecture d'extraits du moment`);
      break;
    }
    case 'like': { e.stopPropagation(); const r = trackFrom(el); if (r) P.like(r.track); break; }
    case 'menu': { e.stopPropagation(); const r = trackFrom(el); if (r) openMenu(el, r.track); break; }
    case 'carousel-prev':
    case 'carousel-next': {
      const sc = el.closest('[data-carousel]')?._scroller; if (!sc) return;
      sc.scrollBy({ left: (a === 'carousel-next' ? 1 : -1) * (sc.clientWidth + 17.6), behavior: 'smooth' });
      break;
    }
    case 'toggle': P.toggle(); break;
    case 'next': P.next(); break;
    case 'prev': P.prev(); break;
    case 'shuffle': P.setShuffle(); break;
    case 'repeat': P.setRepeat(); break;
    case 'mute': {
      const au = P.player.audio; au.muted = !au.muted;
      plEls.mute.innerHTML = icon(au.muted ? 'volumeOff' : 'volume');
      break;
    }
    case 'like-current': { const t = P.current(); if (t) P.like(t); break; }
    case 'add-current': toast('Ajout à une playlist : pas disponible pour l’instant'); break;
    case 'open-queue': toggleQueue(); break;
    case 'close-queue': closeQueue(); break;
    case 'queue-play': {
      if (e.target.closest('button, a')) return;
      const i = Number(el.dataset.index);
      if (i === P.player.state.index) P.toggle(); else P.playAt(i);
      break;
    }
    case 'queue-remove': e.stopPropagation(); P.removeAt(Number(el.dataset.index)); break;
    case 'collapse': $('#app').classList.toggle('is-collapsed'); break;
    case 'search-clear': setSearchValue(''); searchInput.focus(); if (parseHash().parts[0] === 'recherche') location.hash = '#/accueil'; break;
    case 'shuffle-library': {
      const lib = await D.getLibrary();
      const list = lib.favoritesPlaylist.list; P.setShuffle(true); P.play(list[0], list, 0);
      break;
    }
    case 'create-playlist': e.preventDefault(); PL.openCreateMenu(el); break;
    case 'playlist-on-map': showOnMap(el.dataset.id); break;
    case 'delete-playlist': {
      // Supprime une playlist créée ici (voyage, soirée) : elle quitte la barre latérale et la bibliothèque.
      const gone = PL.playlistsApi.remove(el.dataset.id);
      location.hash = '#/bibliotheque/playlists';
      if (gone) toast('Playlist supprimée');
      break;
    }
    default: break;
  }
});

// « Voir sur la galaxie » : ouvre #/galaxie, puis, une fois la carte montée, envoie
// dz:playlist-on-map { id, title, tracks } sur window (le lot carte s'y abonne).
function showOnMap(id) {
  const p = PL.playlistsApi.get(id);
  if (!p) return;
  const detail = { id: p.id, title: p.title, tracks: p.tracks };
  PL.setLastOnMap(detail);
  const fire = () => window.dispatchEvent(new CustomEvent('dz:playlist-on-map', { detail }));
  if (parseHash().parts[0] === 'galaxie') { fire(); return; }
  afterMount = { route: 'galaxie', fn: fire };
  location.hash = '#/galaxie';
}

// Une playlist locale créée, changée ou retirée : la page qui l'affiche se redessine.
for (const ev of ['create', 'update', 'remove']) {
  PL.playlistsApi.on(ev, (p) => {
    const { parts } = parseHash();
    if (ev === 'remove' && parts[0] === 'playlist' && parts[1] === p.id) { location.hash = '#/bibliotheque/playlists'; return; }
    const onLib = parts[0] === 'bibliotheque' && (parts[1] || 'playlists') === 'playlists';
    if (onLib || (parts[0] === 'playlist' && parts[1] === p.id)) render({ keepScroll: true });
  });
}

// Filtre « Rechercher parmi les titres »
document.addEventListener('input', (e) => {
  const f = e.target.closest('[data-filter]');
  if (!f) return;
  const q = f.value.trim().toLowerCase();
  view.querySelectorAll('.track').forEach((row) => {
    row.hidden = !!q && !row.textContent.toLowerCase().includes(q);
  });
});

// Espace = lecture / pause (hors champs de saisie)
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.target.closest('input, textarea, button, [contenteditable]')) { e.preventDefault(); P.toggle(); }
});

// ---------------- API pour nos fonctions ----------------
function uiNode(html) { const d = document.createElement('div'); d.innerHTML = html; const n = d.firstElementChild; requestAnimationFrame(markCurrentRows); return n; }
const withFx = (tracks, fx, result) => { if (fx && tracks) fxQueued(tracks, fx === true ? null : fx); return result; };
window.dz = Object.freeze({
  /** Version de démo du pitch (js/demo.js) : true seulement si le serveur a DEMO_PITCH=1 ET la page est ouverte
   *  à l'adresse /socIe/. Connu avant le montage des pages de lots. Rien ne s'affiche. */
  get demo() { return isDemo(); },
  /** Promesse résolue avec dz.demo final (false en cas d'échec, 2 s au plus). */
  demoReady,
  /** Joue un titre ({ id, title, artist, preview, album:{md5} | coverUrl, duration }). `list` facultatif devient la file.
   *  opts.startMs : démarre à cette position (morceau complet du SDK ; un extrait part du début). */
  play: (track, list, index, opts) => P.play(track, list, index, opts),
  /** Va à `ms` millisecondes dans le titre en cours. */
  seek: (ms) => P.seek(ms),
  /** Position du titre en cours, en millisecondes (morceau complet du SDK ou extrait). */
  position: () => Math.round(P.position() * 1000),
  /** Baisse (true) ou remet (false) la musique, SDK ou extrait. level : volume pendant la baisse (0.25). */
  duck: (on, level, who) => P.duck(on, level, who),
  /** { full, connected, canLogin, reason } : morceau complet (SDK) ou extrait de 30 s. Événement « source ». */
  source: () => P.source(),
  /** Remplace la file d'attente ; sans argument, renvoie la file. Options : { play: true, startIndex, fx }.
   *  fx (facultatif) : true ou un élément de départ, les pochettes volent vers l'icône de la file (dz.fx.queued). */
  queue: (tracks, opts) => withFx(tracks, opts?.fx, P.queue(tracks, opts)),
  addToQueue: (tracks, opts) => withFx(tracks, opts?.fx, P.addToQueue(tracks)),
  playNext: (tracks, opts) => withFx(tracks, opts?.fx, P.playNext(tracks)),
  /** Événements : track, play, pause, time, ended, queue, like, mode, error, source. Renvoie une fonction de désabonnement. */
  on: (event, fn) => P.on(event, fn),
  pause: () => P.pause(),
  resume: () => P.resume(),
  toggle: () => P.toggle(),
  next: () => P.next(),
  prev: () => P.prev(),
  current: () => P.current(),
  isPlaying: () => P.isPlaying(),
  like: (track, value) => P.like(track, value),
  isLiked: (track) => P.isLiked(track),
  openQueue: () => openQueue(),
  closeQueue: () => closeQueue(),
  navigate: (hash) => { location.hash = hash.startsWith('#') ? hash : `#${hash}`; },
  menu: menuApi,
  agent: agentApi,
  fx: fxApi,
  playlists: PL.playlistsApi,
  /** Composants du socle pour les lots. trackList(tracks, { badge?(t, i), numbered? }) rend un élément : les lignes
   *  de titres d'une playlist en version colonne étroite (clic = lecture, cœur, menu « … », titre en cours marqué). */
  ui: Object.freeze({
    trackList: (tracks, opts) => uiNode(V.trackList(tracks, opts)),
    /** playlistPreview({ title, tracks, sub?, cover?, badge?, numbered? }) : l'aperçu d'une playlist pour une colonne
     *  (petite mosaïque, titre, nombre de titres et durée, lecture, puis la liste compacte qui défile seule). */
    playlistPreview: (opts) => uiNode(V.playlistPreview(opts)),
  }),
  data: D,
  audio: P.player.audio,
});

// ---------------- Démarrage ----------------
hydrateIcons(document);
initMeter(P.player.audio, P.isPlaying);
initFx(window.dz);
initFound(window.dz);
initMenu();
initFullPlayer();
(async () => {
  try {
    const lib = await D.getLibrary();
    P.seedLikes(lib.favoritesPlaylist.list);
    P.queue(lib.queue); // état de départ des captures : Housewife, Tate McRae, en pause
    paintTrack(P.current());
  } catch (e) { console.error('[replique] démarrage', e); }
  await renderSidebar();
  await demoReady; // dz.demo connu avant que les pages des lots (render) et les setup ne démarrent
  await render();
  initAgent(window.dz);
  window.dispatchEvent(new CustomEvent('dz:ready'));
  // Lots toujours présents (micro, « C'est qui ? », fredonnement) : leur socle.js exporte setup(dz), idempotent.
  // Un module absent ne casse rien.
  for (const src of SETUP_MODULES) import(src).then((m) => m.setup?.(window.dz)).catch(() => {});
})();

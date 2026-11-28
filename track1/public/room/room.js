// La salle, tour par tour sur une seule machine : on se passe le portable pour ajouter son son.
// L'état (membres, sons, playlist) vit dans la page et dans localStorage ; le serveur cherche et mixe.
import {colors, genreColors} from '/room/brand/kit/tokens.js';
import {mountBeat, levelsFake} from '/room/brand/kit/beat.js';
import {createPlayer, deezerMixes} from '/room/player.js';

const STORE_KEY = 'deezer-room-v1';
const MAX_MEMBERS = 12;
const MAX_TRACKS = 5;
const MAX_NAME = 24;
const SOURCES = {'deezer-mix': 'mix Deezer par paire', 'map-graph': 'carte', 'deezer-related': 'similaires Deezer'};
const MIX_TIMEOUT = 5000; // trackMix ne doit pas retarder le mix plus de 5 s
const EMPTY_SUMMARY = 'Ajoutez un son chacun : la playlist se compose ici.';

// Couleurs des membres, prises dans les jetons du kit, les plus distinctes d'abord.
const MEMBER_COLORS = [
  colors.orange, colors.teal, colors.acid, genreColors.Pop, genreColors.Dance, genreColors.Afro,
  genreColors.Rock, colors.purple300, genreColors.Latino, genreColors.Jazz, genreColors.Reggae, genreColors.Alternative,
];

const $ = (id) => document.getElementById(id);

/** Petit constructeur d'éléments : jamais de HTML injecté. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'member') el.style.setProperty('--member', value);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== 'list') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) if (child != null && child !== false) el.append(child);
  return el;
}

// ---- État ----
const emptyState = () => ({members: [], seeds: [], playlist: [], summary: '', route: [], source: '', turn: null});
let state = load();
let results = [];
let lastAdded = null; // id du dernier son ajouté, pour l'animer
let mixVersion = 0;
let mixController = null;
let mixing = false;

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (saved && Array.isArray(saved.members) && Array.isArray(saved.seeds)) return {...emptyState(), ...saved};
  } catch { /* stockage indisponible ou abîmé : on repart à vide */ }
  return emptyState();
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* navigation privée : tant pis */ }
}

const memberById = (id) => state.members.find((m) => m.id === id);
const seedsOf = (memberId) => state.seeds.filter((s) => s.memberId === memberId);
const turnMember = () => memberById(state.turn);
const cleanName = (raw) => String(raw || '').trim().replace(/\s+/g, ' ');

function nextColor() {
  const used = new Set(state.members.map((m) => m.color));
  return MEMBER_COLORS.find((c) => !used.has(c)) || MEMBER_COLORS[state.members.length % MEMBER_COLORS.length];
}

// ---- Lecteur ----
const player = createPlayer({
  audio: $('audio'),
  onTrack: (id) => markCurrent(id),
  onState: (playing) => {
    document.body.classList.toggle('is-playing', playing);
    $('play').setAttribute('aria-label', playing ? 'Pause' : 'Lecture');
    if (playing) playerBeat.follow(levelsFake(118)); else playerBeat.stop();
  },
  onMode: (text, needsLogin) => {
    $('player-mode').textContent = text;
    $('login-form').hidden = !needsLogin;
  },
});
const playerBeat = mountBeat($('beat'), {bars: 5});
const mixingBeat = mountBeat($('mixing-beat'), {bars: 4});
playerBeat.stop();

// ---- Rendu ----
function render() {
  renderMembers();
  renderTurn();
  renderResults();
  renderMix();
}

function removeButton(label, onConfirm, confirmText = 'Sûr ?') {
  // Deux clics pour retirer : un faux geste devant le jury ne casse pas la salle.
  let armed = null;
  const button = h('button', {type: 'button', class: 'remove-btn', 'aria-label': label, title: label}, '×');
  button.addEventListener('click', () => {
    if (armed) { clearTimeout(armed); onConfirm(); return; }
    button.textContent = confirmText;
    button.classList.add('is-armed');
    armed = setTimeout(() => { armed = null; button.textContent = '×'; button.classList.remove('is-armed'); }, 3000);
  });
  return button;
}

function trackText(track) {
  return h('div', {class: 'dz-module__text'},
    h('span', {class: 'dz-module__title'}, track.title),
    h('span', {class: 'dz-module__artist'}, track.artist?.name || ''));
}
const cover = (track, extra = '') => h('img', {class: `dz-cover ${extra}`.trim(), src: track.album?.cover || '', alt: '', loading: 'lazy', referrerPolicy: 'no-referrer'});

function renderMembers() {
  const list = $('members');
  $('members-empty').hidden = state.members.length > 0;
  $('members-count').textContent = state.members.length ? `${state.members.length} / ${MAX_MEMBERS}` : '';
  list.replaceChildren(...state.members.map((member) => {
    const seeds = seedsOf(member.id);
    return h('li', {class: `member${member.id === state.turn ? ' is-turn' : ''}`, member: member.color},
      h('div', {class: 'member__head'},
        h('span', {class: 'member-dot'}),
        h('span', {class: 'member__name'}, member.name),
        member.id === state.turn ? h('span', {class: 'member__turn'}, 'son tour') : null,
        h('span', {class: 'dz-caption member__count'}, `${seeds.length}/${MAX_TRACKS}`),
        removeButton(`Retirer ${member.name}`, () => removeMember(member.id), 'Retirer ?')),
      seeds.length
        ? h('ul', {class: 'member__tracks'}, seeds.map((seed) => h('li', {class: `dz-row${seed.track.id === lastAdded ? ' is-new' : ''}`},
            cover(seed.track), trackText(seed.track),
            removeButton(`Retirer ${seed.track.title}`, () => removeSeed(seed.track.id)))))
        : h('p', {class: 'member__empty dz-caption'}, 'Pas encore de son'));
  }));
}

function renderTurn() {
  const member = turnMember();
  $('turn-ask').hidden = Boolean(member);
  $('turn-search').hidden = !member;
  if (member) {
    $('turn-dot').style.setProperty('--member', member.color);
    $('turn-name').textContent = member.name;
    const count = seedsOf(member.id).length;
    $('turn-quota').textContent = count >= MAX_TRACKS
      ? `Tes ${MAX_TRACKS} sons sont dans la salle. Passe la main.`
      : `${count} son${count > 1 ? 's' : ''} sur ${MAX_TRACKS}`;
    return;
  }
  const others = state.members;
  $('again').hidden = others.length === 0;
  $('again-list').replaceChildren(...others.map((m) => h('button', {
    type: 'button', class: 'member-chip', member: m.color, onclick: () => takeTurn(m.id),
  }, h('span', {class: 'member-dot'}), m.name)));
}

function renderResults() {
  const member = turnMember();
  const list = $('results');
  if (!member) { list.replaceChildren(); return; }
  const full = seedsOf(member.id).length >= MAX_TRACKS;
  list.replaceChildren(...results.map((track) => {
    const owner = state.seeds.find((s) => s.track.id === track.id);
    const mine = owner?.memberId === member.id;
    const label = mine ? 'Ajouté' : owner ? 'Déjà là' : 'Ajouter';
    return h('li', {class: 'result'},
      cover(track), trackText(track),
      h('button', {
        type: 'button', class: `dz-btn add-btn${owner ? ' is-done' : ''}`, disabled: Boolean(owner) || full,
        onclick: () => addSeed(track),
      }, label));
  }));
}

function renderMix() {
  const hasSeeds = state.seeds.length > 0;
  const summary = state.summary || (hasSeeds ? 'Le mix arrive…' : EMPTY_SUMMARY);
  $('summary').textContent = summary;
  $('summary').classList.toggle('is-placeholder', !state.summary);
  $('summary').classList.toggle('is-long', summary.length > 70);
  $('source').textContent = state.playlist.length && SOURCES[state.source] ? `ponts : ${SOURCES[state.source]}` : '';
  $('play').disabled = !state.playlist.length;
  $('next').disabled = !state.playlist.length;

  const list = $('playlist');
  const before = new Set([...list.children].map((li) => li.dataset.id));
  list.replaceChildren(...state.playlist.map((item, index) => {
    const id = String(item.track.id);
    const dots = (item.memberIds || []).map(memberById).filter(Boolean);
    const li = h('li', {class: before.has(id) ? '' : 'is-new'},
      h('button', {type: 'button', class: 'pl-row', onclick: () => player.playAt(index), 'aria-label': `Lire ${item.track.title}`},
        h('span', {class: 'pl-rank'}, String(index + 1)),
        cover(item.track),
        h('span', {class: 'pl-text'},
          h('span', {class: 'pl-line'},
            h('span', {class: 'dz-module__title'}, item.track.title),
            item.seed ? h('span', {class: 'seed-tag'}, 'son de départ') : null),
          h('span', {class: 'dz-module__artist'}, item.track.artist?.name || ''),
          item.reason ? h('span', {class: 'pl-reason'}, item.reason) : null),
        h('span', {class: 'dots'}, dots.map((m) => h('span', {class: 'member-dot', member: m.color, title: m.name})))));
    li.dataset.id = id;
    li.style.setProperty('--i', String(Math.min(index, 12)));
    return li;
  }));
  player.setTracks(state.playlist.map((item) => item.track));
}

function markCurrent(id) {
  let current = null;
  for (const li of $('playlist').children) {
    const on = id != null && li.dataset.id === String(id);
    li.toggleAttribute('aria-current', on);
    if (on) { li.setAttribute('aria-current', 'true'); current = li; }
  }
  const item = state.playlist.find((p) => p.track.id === id);
  $('now-title').textContent = item ? `${item.track.title} · ${item.track.artist?.name || ''}` : 'Rien ne joue';
  current?.scrollIntoView({block: 'nearest', behavior: 'smooth'});
}

function setMixing(on) {
  mixing = on;
  $('mixing').classList.toggle('is-on', on);
  document.body.classList.toggle('is-mixing', on);
  if (on) mixingBeat.follow(levelsFake(140)); else mixingBeat.stop();
}

// ---- Actions ----
function takeTurn(memberId) {
  state.turn = memberId;
  results = [];
  $('query').value = '';
  $('search-state').textContent = '';
  save();
  render();
  $('query').focus();
}

function join(event) {
  event.preventDefault();
  const name = cleanName($('name').value);
  const error = $('name-error');
  if (!name) { error.textContent = 'Écris ton prénom.'; return; }
  if ([...name].length > MAX_NAME) { error.textContent = `${MAX_NAME} caractères au plus.`; return; }
  const existing = state.members.find((m) => m.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'));
  if (existing) { error.textContent = ''; $('name').value = ''; takeTurn(existing.id); return; }
  if (state.members.length >= MAX_MEMBERS) { error.textContent = `La salle est pleine : ${MAX_MEMBERS} personnes.`; return; }
  const member = {id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name, color: nextColor()};
  state.members.push(member);
  error.textContent = '';
  $('name').value = '';
  takeTurn(member.id);
}

function addSeed(track) {
  const member = turnMember();
  if (!member) return;
  if (state.seeds.some((s) => s.track.id === track.id)) { $('search-state').textContent = 'Ce son est déjà dans la salle.'; return; }
  if (seedsOf(member.id).length >= MAX_TRACKS) { $('search-state').textContent = `${MAX_TRACKS} sons par personne, pas plus.`; return; }
  state.seeds.push({track, memberId: member.id, addedAt: Date.now()});
  lastAdded = track.id;
  $('search-state').textContent = `« ${track.title} » est dans la salle.`;
  save();
  render();
  remix();
}

function removeSeed(trackId) {
  state.seeds = state.seeds.filter((s) => s.track.id !== trackId);
  lastAdded = null;
  save();
  render();
  remix();
}

function removeMember(memberId) {
  state.members = state.members.filter((m) => m.id !== memberId);
  state.seeds = state.seeds.filter((s) => s.memberId !== memberId);
  if (state.turn === memberId) state.turn = null;
  lastAdded = null;
  save();
  render();
  remix();
}

function nextTurn() {
  state.turn = null;
  results = [];
  lastAdded = null;
  $('query').value = '';
  $('search-state').textContent = '';
  save();
  render();
  $('name').focus();
}

function resetRoom() {
  mixVersion += 1;
  mixController?.abort();
  setMixing(false);
  state = emptyState();
  results = [];
  lastAdded = null;
  $('mix-error').textContent = '';
  save();
  render();
  feedMap();
  $('name').focus();
}

// ---- Mix ----
async function remix() {
  const version = ++mixVersion;
  mixController?.abort();
  $('mix-error').textContent = '';
  if (!state.seeds.length) {
    Object.assign(state, {playlist: [], summary: '', route: [], source: ''});
    setMixing(false);
    save();
    renderMix();
    feedMap();
    return;
  }
  const controller = new AbortController();
  mixController = controller;
  setMixing(true);
  try {
    // Les ponts : trackMix par paire de voisins, demandé avec la session Deezer pour les paires que le serveur n'a pas
    // encore en cache. Sans session, le serveur rejoue son cache, ou repasse à la carte et aux similaires.
    const room = {members: state.members, seeds: state.seeds.map((s) => ({trackId: s.track.id, memberId: s.memberId}))};
    const post = (path, body) => fetch(path, {method: 'POST', signal: controller.signal, credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    await sessionReady;
    const pairs = await post('/room/api/pairs', room).then((r) => r.json()).then((d) => (Array.isArray(d.pairs) ? d.pairs : [])).catch(() => []);
    if (version !== mixVersion) return;
    const wanted = pairs.filter((p) => !p.cached);
    const deezerMix = await Promise.race([deezerMixes(wanted), new Promise((resolve) => setTimeout(() => resolve([]), MIX_TIMEOUT))]);
    if (version !== mixVersion) return;
    const response = await post('/room/api/mix', {...room, deezerMix});
    const data = await response.json().catch(() => ({}));
    if (version !== mixVersion) return; // une demande plus récente est partie
    if (!response.ok || !Array.isArray(data.playlist)) throw new Error(typeof data.error === 'string' ? data.error : 'Le mix n’a pas abouti.');
    state.playlist = data.playlist;
    state.summary = typeof data.summary === 'string' ? data.summary : '';
    state.route = Array.isArray(data.route) ? data.route : [];
    state.source = typeof data.source === 'string' ? data.source : '';
    save();
    renderMix();
    feedMap();
  } catch (error) {
    if (version !== mixVersion || error?.name === 'AbortError') return;
    $('mix-error').textContent = `${error.message || 'Le mix n’a pas abouti.'} La playlist précédente reste.`;
  } finally {
    if (version === mixVersion) setMixing(false);
  }
}

// Couture avec le lot carte : la carte, si elle est là, colore les goûts de chacun et trace le trajet.
function feedMap() {
  const map = window.map;
  if (!map) return;
  try {
    for (const member of state.members) map.setMine?.(seedsOf(member.id).map((s) => s.track.artist.id), member.color);
    map.showRoute?.(state.route);
  } catch (error) { console.warn('carte indisponible', error); }
}

// ---- Recherche (250 ms sans frappe) ----
let searchTimer = null;
let searchVersion = 0;
let searchController = null;
async function search(query) {
  const version = ++searchVersion;
  searchController?.abort();
  const q = query.trim();
  if (!q) { results = []; $('search-state').textContent = ''; renderResults(); return; }
  const controller = new AbortController();
  searchController = controller;
  $('search-state').textContent = 'Recherche…';
  try {
    const response = await fetch(`/room/api/search?q=${encodeURIComponent(q.slice(0, 80))}`, {signal: controller.signal, credentials: 'same-origin'});
    const data = await response.json().catch(() => ({}));
    if (version !== searchVersion) return;
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'La recherche n’a pas abouti.');
    results = Array.isArray(data.tracks) ? data.tracks : [];
    $('search-state').textContent = results.length ? '' : 'Aucun titre trouvé.';
  } catch (error) {
    if (version !== searchVersion || error?.name === 'AbortError') return;
    results = [];
    $('search-state').textContent = error.message || 'La recherche n’a pas abouti.';
  }
  renderResults();
}

// ---- Branchements ----
$('name-form').addEventListener('submit', join);
$('query').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => search($('query').value), 250);
});
$('search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  clearTimeout(searchTimer);
  search($('query').value);
});
$('query').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { $('query').value = ''; search(''); }
});
$('next-turn').addEventListener('click', nextTurn);
$('play').addEventListener('click', () => player.toggle());
$('next').addEventListener('click', () => player.next());

let resetArmed = null;
$('reset').addEventListener('click', () => {
  const button = $('reset');
  if (resetArmed) { clearTimeout(resetArmed); resetArmed = null; button.textContent = 'Nouvelle salle'; resetRoom(); return; }
  button.textContent = 'Tout effacer ?';
  button.classList.add('is-armed');
  resetArmed = setTimeout(() => { resetArmed = null; button.textContent = 'Nouvelle salle'; button.classList.remove('is-armed'); }, 3000);
});

// Raccourci : « / » met le curseur dans le champ du moment.
document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.target instanceof HTMLInputElement) return;
  event.preventDefault();
  (turnMember() ? $('query') : $('name')).focus();
});

render();
// Le premier mix attend la session : sans elle, trackMix serait sauté au rechargement.
const sessionReady = player.loadSession().then((session) => { if (session?.csrf) $('csrf').value = session.csrf; }).catch(() => {});
// Les extraits signés expirent : on recalcule le mix au rechargement.
if (state.seeds.length) remix();
(turnMember() ? $('query') : $('name')).focus();

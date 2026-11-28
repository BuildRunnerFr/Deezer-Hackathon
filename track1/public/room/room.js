// La salle, tour par tour sur une seule machine : on se passe le portable pour ajouter son son.
// L'état (membres, sons, playlist) vit dans la page et dans localStorage ; le serveur cherche et mixe.
import {colors, genreColors} from '/room/brand/kit/tokens.js';
import {mountBeat, levelsFake} from '/room/brand/kit/beat.js';
import {createPlayer} from '/room/player.js';
import {createMixClient, loadWords, FALLBACK_WORDS} from '/room/mix-client.js';

const STORE_KEY = 'deezer-room-v1';
const MAX_MEMBERS = 12;
const MAX_TRACKS = 5;
const MAX_NAME = 24;
const SOURCES = {'deezer-mix': 'mix Deezer par paire', 'map-graph': 'carte', 'deezer-related': 'similaires Deezer'};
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
// words : les mots ajoutés ({word, label, memberId, addedAt}) ; removed : titres retirés de la playlist par la salle.
const emptyState = () => ({members: [], seeds: [], words: [], removed: [], playlist: [], summary: '', route: [], source: '', tuning: null, turn: null});
let state = load();
let results = [];
let lastAdded = null; // id du dernier son (ou mot) ajouté, pour l'animer
let roomWords = FALLBACK_WORDS; // les puces de mots, remplacées par la liste du serveur dès qu'elle répond
// Le premier mix attend la session : sans elle, trackMix serait sauté au rechargement.
const mixClient = createMixClient({waitFor: () => sessionReady});
let mixing = false;

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (saved && Array.isArray(saved.members) && Array.isArray(saved.seeds)) {
      const loaded = {...emptyState(), ...saved};
      if (!Array.isArray(loaded.words)) loaded.words = [];
      if (!Array.isArray(loaded.removed)) loaded.removed = [];
      return loaded;
    }
  } catch { /* stockage indisponible ou abîmé : on repart à vide */ }
  return emptyState();
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* navigation privée : tant pis */ }
}

const memberById = (id) => state.members.find((m) => m.id === id);
const seedsOf = (memberId) => state.seeds.filter((s) => s.memberId === memberId);
const wordsOf = (memberId) => state.words.filter((w) => w.memberId === memberId);
const itemsOf = (memberId) => seedsOf(memberId).length + wordsOf(memberId).length; // sons et mots comptent ensemble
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
    const words = wordsOf(member.id);
    const rows = [
      ...seeds.map((seed) => ({at: seed.addedAt || 0, el: h('li', {class: `dz-row${seed.track.id === lastAdded ? ' is-new' : ''}`},
        cover(seed.track), trackText(seed.track),
        removeButton(`Retirer ${seed.track.title}`, () => removeSeed(seed.track.id)))})),
      ...words.map((w) => ({at: w.addedAt || 0, el: h('li', {class: `dz-row word-row${`word:${w.word}` === lastAdded ? ' is-new' : ''}`},
        h('span', {class: 'word-glyph', 'aria-hidden': 'true'}, 'Aa'),
        h('div', {class: 'dz-module__text'}, h('span', {class: 'dz-module__title'}, w.label), h('span', {class: 'dz-module__artist'}, 'un mot')),
        removeButton(`Retirer le mot ${w.label}`, () => removeWord(member.id, w.word)))})),
    ].sort((a, b) => a.at - b.at).map((r) => r.el);
    return h('li', {class: `member${member.id === state.turn ? ' is-turn' : ''}`, member: member.color},
      h('div', {class: 'member__head'},
        h('span', {class: 'member-dot'}),
        h('span', {class: 'member__name'}, member.name),
        member.id === state.turn ? h('span', {class: 'member__turn'}, 'son tour') : null,
        h('span', {class: 'dz-caption member__count'}, `${seeds.length + words.length}/${MAX_TRACKS}`),
        removeButton(`Retirer ${member.name}`, () => removeMember(member.id), 'Retirer ?')),
      rows.length
        ? h('ul', {class: 'member__tracks'}, rows)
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
    const count = itemsOf(member.id);
    $('turn-quota').textContent = count >= MAX_TRACKS
      ? `Tes ${MAX_TRACKS} ajouts sont dans la salle. Passe la main.`
      : `${count} ajout${count > 1 ? 's' : ''} sur ${MAX_TRACKS}`;
    renderWordChips(member, count >= MAX_TRACKS);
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
  const full = itemsOf(member.id) >= MAX_TRACKS;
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

/** Les puces de mots : un pote peut ajouter un mot (« cuivres ») au lieu d'un son. */
function renderWordChips(member, full) {
  $('word-box').hidden = !roomWords.length;
  $('word-chips').replaceChildren(...roomWords.map((w) => {
    const taken = wordsOf(member.id).some((x) => x.word === w.id);
    return h('button', {
      type: 'button', class: `word-chip${taken ? ' is-on' : ''}`, disabled: taken || full, 'aria-pressed': taken ? 'true' : 'false',
      onclick: () => addWord(w),
    }, w.label);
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
  // L'écoute (CLAP) peut manquer : on le dit plutôt que de laisser croire que le mot a joué.
  const unheard = state.words.length > 0 && state.tuning?.applied !== true && state.playlist.length > 0;
  $('tuning-note').textContent = unheard ? `l’écoute n’est pas disponible : ${state.words.length > 1 ? 'les mots n’ont' : 'le mot n’a'} rien changé` : '';
  $('restore').hidden = !state.removed.length;
  $('restore').textContent = state.removed.length > 1 ? `Remettre les ${state.removed.length} titres retirés` : 'Remettre le titre retiré';

  const list = $('playlist');
  const before = new Set([...list.children].map((li) => li.dataset.id));
  list.replaceChildren(...state.playlist.map((item, index) => {
    const id = String(item.track.id);
    const dots = (item.memberIds || []).map(memberById).filter(Boolean);
    const li = h('li', {class: `${before.has(id) ? '' : 'is-new'}${item.seed ? '' : ' is-bridge'}`.trim()},
      h('button', {type: 'button', class: 'pl-row', onclick: () => player.playAt(index), 'aria-label': `Lire ${item.track.title}`},
        h('span', {class: 'pl-rank'}, String(index + 1)),
        cover(item.track),
        h('span', {class: 'pl-text'},
          h('span', {class: 'pl-line'},
            h('span', {class: 'dz-module__title'}, item.track.title),
            item.seed ? h('span', {class: 'seed-tag'}, 'son de départ') : null),
          h('span', {class: 'dz-module__artist'}, item.track.artist?.name || ''),
          item.reason ? h('span', {class: 'pl-reason'}, item.reason) : null),
        h('span', {class: 'dots'}, dots.map((m) => h('span', {class: 'member-dot', member: m.color, title: m.name})))),
      // Les ponts se retirent : l'id part dans `removed`, le titre ne revient pas et ses sosies reculent.
      item.seed ? null : h('button', {type: 'button', class: 'pl-remove', 'aria-label': `Retirer ${item.track.title} de la playlist`, onclick: (e) => removeBridge(item.track.id, e.currentTarget)}, 'retirer'));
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
  if (itemsOf(member.id) >= MAX_TRACKS) { $('search-state').textContent = `${MAX_TRACKS} ajouts par personne, pas plus.`; return; }
  state.seeds.push({track, memberId: member.id, addedAt: Date.now()});
  lastAdded = track.id;
  $('search-state').textContent = `« ${track.title} » est dans la salle.`;
  save();
  render();
  remix();
}

function addWord(word) {
  const member = turnMember();
  if (!member) return;
  if (wordsOf(member.id).some((w) => w.word === word.id)) return;
  if (itemsOf(member.id) >= MAX_TRACKS) { $('search-state').textContent = `${MAX_TRACKS} ajouts par personne, pas plus.`; return; }
  state.words.push({word: word.id, label: word.label, memberId: member.id, addedAt: Date.now()});
  lastAdded = `word:${word.id}`;
  $('search-state').textContent = state.seeds.length
    ? `« ${word.label} » : la playlist se recompose.`
    : `« ${word.label} » est noté. Il faut au moins un son pour composer la playlist.`;
  save();
  render();
  remix();
}

function removeWord(memberId, wordId) {
  state.words = state.words.filter((w) => !(w.memberId === memberId && w.word === wordId));
  lastAdded = null;
  save();
  render();
  remix();
}

function removeBridge(trackId, button) {
  if (state.removed.includes(trackId)) return;
  state.removed.push(trackId);
  button?.closest('li')?.classList.add('is-removing');
  save();
  remix();
}

function restoreRemoved() {
  state.removed = [];
  save();
  renderMix();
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
  state.words = state.words.filter((w) => w.memberId !== memberId);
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
  mixClient.cancel();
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
  $('mix-error').textContent = '';
  if (!state.seeds.length) {
    mixClient.cancel();
    Object.assign(state, {playlist: [], summary: '', route: [], source: '', tuning: null});
    setMixing(false);
    save();
    renderMix();
    feedMap();
    return;
  }
  setMixing(true);
  let data;
  try {
    data = await mixClient.run({
      members: state.members,
      seeds: state.seeds.map((s) => ({trackId: s.track.id, memberId: s.memberId})),
      words: state.words.map((w) => ({word: w.word, memberId: w.memberId})),
      removed: state.removed,
    });
  } catch (error) {
    $('mix-error').textContent = `${error.message || 'Le mix n’a pas abouti.'} La playlist précédente reste.`;
    setMixing(false);
    return;
  }
  if (!data) return; // une demande plus récente est partie
  // Un titre retiré ne revient pas, même si le serveur l'oublie : la page le garde hors de la playlist.
  const removed = new Set(state.removed);
  const kept = data.playlist.filter((item) => item.seed || !removed.has(item.track.id));
  state.playlist = kept;
  state.summary = typeof data.summary === 'string' ? data.summary : '';
  state.route = kept.length === data.playlist.length && Array.isArray(data.route) ? data.route : kept.map((item) => item.track.artist.id);
  state.source = typeof data.source === 'string' ? data.source : '';
  state.tuning = data.tuning && typeof data.tuning === 'object' ? data.tuning : null;
  save();
  renderMix();
  feedMap();
  setMixing(false);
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
$('restore').addEventListener('click', restoreRemoved);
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
loadWords().then((words) => { roomWords = words; renderTurn(); });
const sessionReady = player.loadSession().then((session) => { if (session?.csrf) $('csrf').value = session.csrf; }).catch(() => {});
// Les extraits signés expirent : on recalcule le mix au rechargement.
if (state.seeds.length) remix();
(turnMember() ? $('query') : $('name')).focus();

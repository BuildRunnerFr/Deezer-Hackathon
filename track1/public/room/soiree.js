// La soirée à São Paulo : l'étape 4 du fil rouge, scénarisée. Les potes sont simulés, le présentateur avance
// au clavier (Espace, flèche droite) ou avec #soiree-next. La galaxie remplit l'écran ; une seule carte se lit.
// Repart de zéro à chaque chargement : rien n'est écrit dans le localStorage de la salle.
import {createMap} from '/map/map.js';
import {colors} from '/room/brand/kit/tokens.js';
import {mountBeat, levelsFake} from '/room/brand/kit/beat.js';
import {createPlayer} from '/room/player.js';
import {createMixClient, loadWords} from '/room/mix-client.js';

const FRIEND_COLORS = [colors.orange, colors.teal, colors.acid];
const SOURCES = {'deezer-mix': 'ponts : mix Deezer par paire', 'map-graph': 'ponts : la carte', 'deezer-related': 'ponts : similaires Deezer'};

const $ = (id) => document.getElementById(id);

/** Petit constructeur d'éléments : jamais de HTML injecté. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'member') el.style.setProperty('--member', value);
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) if (child != null && child !== false) el.append(child);
  return el;
}

// ---- La galaxie, exposée pour le lot story ----
const map = createMap($('galaxy'), {dataUrl: '/map/data/map.json'});
window.map = map;
const onMap = (artistId) => { try { return Boolean(map.artist(artistId)); } catch { return false; } };
const flyIfThere = (artistId) => { if (onMap(artistId)) map.flyTo(artistId).catch(() => {}); };

// ---- Lecteur : SDK si la session est connectée, sinon extraits ----
let modeText = '';
let playlist = [];
const player = createPlayer({
  audio: $('audio'),
  onTrack: (id) => onTrack(id),
  onState: (playing) => {
    document.body.classList.toggle('is-playing', playing);
    const beat = document.querySelector('.soiree-card .card-beat');
    if (beat?.beat) { if (playing) beat.beat.follow(levelsFake(118)); else beat.beat.stop(); }
  },
  onMode: (text) => { modeText = text; const el = document.querySelector('.soiree-card .card-mode'); if (el) el.textContent = text; },
});
const sessionReady = player.loadSession().catch(() => null);
const mixClient = createMixClient({waitFor: () => sessionReady});
const wordClient = createMixClient({waitFor: () => sessionReady}); // le mix avec le mot, préparé dès l'étape mix

// ---- Le scénario ----
let friends = []; // {id, name, color, taste, trackId, query, track, ready}
let twist = null; // le rebondissement : {friend, word, label, line}
const scenarioReady = fetch('/room/soiree.json', {credentials: 'same-origin'})
  .then((r) => r.json())
  .then((data) => {
    friends = (data.friends || []).slice(0, 3).map((f, i) => {
      const friend = {id: `f${i + 1}`, name: f.name, color: FRIEND_COLORS[i], taste: f.taste || '', trackId: Number(f.trackId), query: f.query || '', track: null};
      friend.ready = findTrack(friend).then((t) => { friend.track = t; return t; });
      return friend;
    });
    const t = data.twist;
    const friend = t && friends.find((f) => f.name === t.name);
    if (friend && typeof t.word === 'string' && t.word) {
      twist = {friend, word: t.word, label: t.word.charAt(0).toUpperCase() + t.word.slice(1), line: t.line || ''};
      loadWords().then((words) => { const w = words.find((x) => x.id === twist.word); if (w) twist.label = w.label; });
    }
    return data;
  });

/** Le titre d'un pote par la recherche de la salle (l'identifiant doit correspondre exactement). */
async function findTrack(friend) {
  if (!friend.query) return null;
  try {
    const r = await fetch(`/room/api/search?q=${encodeURIComponent(friend.query.slice(0, 80))}`, {credentials: 'same-origin'});
    const data = await r.json();
    return (data.tracks || []).find((t) => t.id === friend.trackId) || null;
  } catch { return null; }
}

// ---- Le mix, recalculé en arrière-plan après chaque ajout ----
let mixPromise = null;
let mixResult = null;
let mixError = '';
function remix(count) {
  const present = friends.slice(0, count);
  mixResult = null;
  mixError = '';
  const promise = mixClient.run({
    members: present.map(({id, name, color}) => ({id, name, color})),
    seeds: present.map((f) => ({trackId: f.trackId, memberId: f.id})),
  }).then((data) => {
    if (data && promise === mixPromise) mixResult = data;
    return data;
  }, (error) => {
    if (promise === mixPromise) mixError = error.message || 'Le mix n’a pas abouti.';
    return null;
  });
  mixPromise = promise;
  return promise;
}
/** Attend le dernier mix lancé (un mix remplacé en route laisse la place au suivant). */
async function latestMix() {
  for (;;) {
    const p = mixPromise;
    const data = await p;
    if (p === mixPromise) return data;
  }
}

// ---- Les étapes ----
let step = 'intro';
let token = 0; // une suite asynchrone d'une étape dépassée ne touche plus à l'écran
function setStep(name) {
  step = name;
  token += 1;
  document.body.dataset.step = name;
  return token;
}
const still = (t) => t === token;

function card(...children) {
  const el = $('card');
  el.replaceChildren(...children);
  el.classList.remove('is-in');
  void el.offsetWidth; // relance l'animation d'entrée
  el.classList.add('is-in');
}
const dot = (color, extra = '') => h('span', {class: `member-dot ${extra}`.trim(), member: color});
const cover = (track, extra = '') => h('img', {class: `dz-cover ${extra}`.trim(), src: track?.album?.cover || '', alt: '', referrerPolicy: 'no-referrer'});
const modeLine = () => h('p', {class: 'dz-caption card-mode'}, modeText);
function beatEl() {
  const el = h('span', {class: 'card-beat'});
  el.beat = mountBeat(el, {bars: 5});
  if (player.playing) el.beat.follow(levelsFake(118)); else el.beat.stop();
  return el;
}
function progress(count) {
  return h('div', {class: 'card-friends'}, friends.map((f, i) => h('span', {class: `card-friend${i < count ? ' is-on' : ''}`, member: f.color}, dot(f.color), f.name)));
}

function renderIntro() {
  card(
    h('p', {class: 'dz-eyebrow'}, 'La soirée'),
    h('h1', {class: 'dz-h1 card-title'}, 'São Paulo, le soir'),
    h('p', {class: 'card-text'}, 'J’ai rejoint mes potes. On a tous des goûts différents : chacun met un son, l’agent fait le pont.'),
    h('p', {class: 'dz-caption'}, 'Espace pour commencer'),
  );
}

async function showFriend(i) {
  const t = setStep(`friend-${i + 1}`);
  await scenarioReady;
  const friend = friends[i];
  if (!friend || !still(t)) return;
  const renderFriend = () => card(
    h('div', {class: 'card-who'}, dot(friend.color, 'member-dot--lg'), h('h2', {class: 'dz-h2 card-name'}, friend.name), h('span', {class: 'card-taste'}, friend.taste)),
    h('div', {class: 'dz-module card-module', member: friend.color},
      cover(friend.track),
      h('div', {class: 'dz-module__text'},
        h('span', {class: 'dz-module__title'}, friend.track?.title || 'Le son arrive…'),
        h('span', {class: 'dz-module__artist'}, friend.track?.artist?.name || '')),
      beatEl()),
    progress(i + 1),
    modeLine(),
  );
  renderFriend();
  remix(i + 1); // le mix se prépare pendant que le son joue
  const track = await friend.ready;
  if (!still(t)) return;
  if (!track) { renderFriend(); return; }
  renderFriend();
  map.setMine([track.artist.id], friend.color);
  flyIfThere(track.artist.id);
  playlist = [];
  player.setTracks([track]);
  player.playAt(0);
}

/** Démarre la playlist donnée au premier pont qui suit le son de Moi (le début du trajet entre les goûts). */
function firstBridge(list) {
  const mine = list.findIndex((item) => item.track.id === friends[0]?.trackId);
  let start = mine >= 0 ? mine + 1 : list.findIndex((item) => !item.seed);
  if (start < 0 || start >= list.length) start = 0;
  return start;
}
function playFrom(list, index) {
  playlist = list;
  player.setTracks(list.map((item) => item.track));
  player.playAt(index);
}

async function showMix() {
  const t = setStep('mix');
  const mixingCard = () => card(
    h('p', {class: 'dz-eyebrow'}, 'Le pont entre nos goûts'),
    h('p', {class: 'card-mixing'}, beatEl(), 'le mix se recompose…'),
    progress(3),
  );
  if (!mixResult) mixingCard();
  const data = mixResult || await latestMix();
  if (!still(t)) return;
  if (!data) {
    card(
      h('p', {class: 'dz-eyebrow'}, 'Le pont entre nos goûts'),
      h('p', {class: 'card-error'}, mixError || 'Le mix n’a pas abouti.'),
      h('p', {class: 'dz-caption'}, 'Espace pour relancer'),
    );
    return;
  }
  card(
    h('p', {class: 'dz-eyebrow'}, 'Le pont entre nos goûts'),
    h('h2', {class: `dz-h2 card-summary${data.summary.length > 110 ? ' is-long' : ''}`}, data.summary || 'La playlist de la soirée'),
    progress(3),
    SOURCES[data.source] ? h('p', {class: 'dz-caption'}, SOURCES[data.source]) : null,
  );
  for (const f of friends) if (f.track) map.setMine([f.track.artist.id], f.color);
  map.showRoute((data.route || []).filter(onMap), {animate: true, fit: true}).catch(() => {});
  // Le premier pont se fait entendre pendant que le trajet se dessine.
  playFrom(data.playlist, firstBridge(data.playlist));
  if (twist && !wordResult && !wordPromise) remixWithWord(); // l'étape word sera instantanée
}

function retryMix() {
  remix(friends.length);
  showMix();
}

// ---- Le rebondissement : Bia demande un mot, la playlist se recompose par l'écoute (CLAP) ----
let wordPromise = null;
let wordResult = null;
let wordError = '';
function remixWithWord() {
  wordResult = null;
  wordError = '';
  const promise = wordClient.run({
    members: friends.map(({id, name, color}) => ({id, name, color})),
    seeds: friends.map((f) => ({trackId: f.trackId, memberId: f.id})),
    words: [{word: twist.word, memberId: twist.friend.id}],
  }).then((data) => {
    if (data && promise === wordPromise) wordResult = data;
    return data;
  }, (error) => {
    if (promise === wordPromise) wordError = error.message || 'Le mix n’a pas abouti.';
    return null;
  });
  wordPromise = promise;
  return promise;
}

async function showWord() {
  const t = setStep('word');
  const head = () => [
    h('p', {class: 'dz-eyebrow'}, 'Le rebondissement'),
    h('div', {class: 'card-who'}, dot(twist.friend.color, 'member-dot--lg'), h('h2', {class: 'dz-h2 card-name'}, twist.friend.name),
      h('span', {class: 'word-chip is-on card-word'}, twist.label)),
    twist.line ? h('p', {class: 'card-quote'}, twist.line) : null,
  ];
  if (!wordResult) card(...head(), h('p', {class: 'card-mixing'}, beatEl(), 'la playlist se recompose à l’écoute…'));
  if (!wordPromise) remixWithWord();
  const data = wordResult || await wordPromise;
  if (!still(t)) return;
  if (!data) {
    card(...head(), h('p', {class: 'card-error'}, wordError || 'Le mix n’a pas abouti.'), h('p', {class: 'dz-caption'}, 'Espace pour relancer'));
    return;
  }
  const applied = data.tuning?.applied === true; // sans réponse claire de l'écoute, on ne prétend pas que le mot a joué
  card(
    ...head(),
    applied
      ? h('h2', {class: `dz-h2 card-summary card-summary--word${data.summary.length > 110 ? ' is-long' : ''}`}, data.summary || 'La playlist de la soirée')
      : h('p', {class: 'card-note'}, 'L’écoute n’est pas disponible : le mot n’a rien changé.'),
    modeLine(),
  );
  // L'ancien trajet passe en fantôme, le nouveau se dessine par-dessus.
  map.showRoute((data.route || []).filter(onMap), {ghost: true, animate: true, fit: true}).catch(() => {});
  // On fait entendre ce que le mot a changé : le premier titre qui n'était pas dans la playlist d'avant.
  const before = new Set((mixResult?.playlist || []).map((item) => item.track.id));
  const fresh = data.playlist.findIndex((item) => !item.seed && !before.has(item.track.id));
  if (fresh >= 0) playFrom(data.playlist, fresh);
  else if (!player.playing) playFrom(data.playlist, firstBridge(data.playlist));
}

function retryWord() {
  remixWithWord();
  showWord();
}

function showPlaying() {
  setStep('playing');
  const list = (wordResult || mixResult).playlist;
  // Le titre lancé à l'étape word appartient déjà à la playlist recomposée : la musique continue sans coupure.
  if (playlist === list && player.playing && list.some((item) => item.track.id === currentTrackId)) { onTrack(currentTrackId); return; }
  playFrom(list, firstBridge(list));
}

let currentTrackId = null;
function onTrack(id) {
  currentTrackId = id;
  const item = playlist.find((p) => p.track.id === id);
  if (item) window.dispatchEvent(new CustomEvent('track:change', {detail: {id: item.track.id, title: item.track.title, artist: item.track.artist.name}}));
  if (step !== 'playing' || !item) return;
  const index = playlist.indexOf(item);
  const who = (item.memberIds || []).map((mid) => friends.find((f) => f.id === mid)).filter(Boolean);
  card(
    h('p', {class: 'dz-eyebrow'}, item.seed ? `Le son ${who[0] ? `de ${who[0].name}` : 'd’un pote'}` : `Pont · titre ${index + 1} sur ${playlist.length}`),
    h('div', {class: 'card-now'},
      cover(item.track, 'card-cover'),
      h('div', {class: 'card-now__text'},
        h('span', {class: 'card-now__title'}, item.track.title),
        h('span', {class: 'dz-module__artist'}, item.track.artist?.name || ''),
        beatEl())),
    item.reason ? h('p', {class: 'card-reason'}, item.reason) : null,
    who.length ? h('div', {class: 'card-friends'}, who.map((f) => h('span', {class: 'card-friend is-on', member: f.color}, dot(f.color), f.name))) : null,
    modeLine(),
  );
  flyIfThere(item.track.artist.id);
}

// ---- Avancer ----
function advance() {
  if (step === 'intro') return showFriend(0);
  if (step.startsWith('friend-')) {
    const i = Number(step.slice(7));
    return i < friends.length ? showFriend(i) : showMix();
  }
  if (step === 'mix') {
    if (mixResult) return twist ? showWord() : showPlaying();
    if (mixError) return retryMix();
    return; // le mix arrive : on attend
  }
  if (step === 'word') {
    if (wordResult) return showPlaying();
    if (wordError) return retryWord();
    return;
  }
  if (step === 'playing') return player.next();
}

$('soiree-next').addEventListener('click', (event) => {
  event.currentTarget.blur(); // sinon l'Espace suivant cliquerait le bouton en plus
  advance();
});
document.addEventListener('keydown', (event) => {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === ' ' || event.key === 'ArrowRight') {
    event.preventDefault();
    advance();
  }
});

renderIntro();

// Lecteur : file d'attente, cœurs, événements. Deux moteurs : le SDK Deezer (morceaux complets, compte connecté)
// et, sinon ou en secours, les extraits de 30 s dans un <audio> (dz.audio).
// API publique exposée sur window.dz (voir app.js).
import { freshPreview, cover, img } from '../data.js';
import * as Sdk from './sdk.js';

const listeners = new Map();
export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event).delete(fn);
}
function emit(event, payload) {
  for (const fn of listeners.get(event) || []) {
    try { fn(payload); } catch (e) { console.error(`[dz] écouteur « ${event} »`, e); }
  }
}

// ---------- Normalisation : nos fonctions peuvent passer des titres « partiels » ----------
let localSeq = 0;
export function normalizeTrack(t) {
  if (!t) return null;
  if (t._norm) return t;
  const artist = typeof t.artist === 'string' ? { id: null, name: t.artist } : (t.artist || { id: null, name: '' });
  const album = t.album || {};
  return {
    ...t,
    id: t.id ?? `local-${++localSeq}`,
    title: t.title || t.title_short || 'Sans titre',
    duration: Number(t.duration) || 30,
    artist: { id: artist.id ?? null, name: artist.name || '' },
    album: { id: album.id ?? null, title: album.title || '', md5: album.md5 || album.md5_image || '' },
    coverUrl: t.coverUrl || t.cover || album.cover_medium || '',
    preview: t.preview || '',
    _norm: true,
  };
}
export function trackCover(t, size = 250) {
  return t.coverUrl ? img(t.coverUrl) : cover(t.album && t.album.md5, size);
}

// ---------- État ----------
const audio = new Audio();
audio.preload = 'auto';
audio.crossOrigin = 'anonymous'; // le CDN des extraits envoie Access-Control-Allow-Origin: *
const state = {
  queue: [],
  index: -1,
  shuffle: false,
  repeat: false,
  liked: new Set(),
  pendingPlay: 0,
};
export const player = { audio, state };

// Moteur du titre en cours : 'preview' (<audio>, extraits de 30 s) ou 'sdk' (morceau complet).
const sdk = { inst: null, loadedId: null, playing: false, switching: false, position: 0, duration: 0 };
let engine = 'preview';
let loading = false;

const LS_KEY = 'replique-deezer:likes';
try { (JSON.parse(localStorage.getItem(LS_KEY) || '[]') || []).forEach((id) => state.liked.add(String(id))); } catch { /* stockage indisponible */ }
function saveLikes() { try { localStorage.setItem(LS_KEY, JSON.stringify([...state.liked])); } catch { /* ignoré */ } }

export const current = () => state.queue[state.index] || null;
export const isPlaying = () => (engine === 'sdk' ? sdk.playing : !audio.paused && !audio.ended);
export const getQueue = () => state.queue.slice();
/** Position et durée du titre en cours, en secondes, quel que soit le moteur. */
export const position = () => (engine === 'sdk' ? sdk.position : audio.currentTime || 0);
export const duration = () => (engine === 'sdk' ? sdk.duration : (isFinite(audio.duration) ? audio.duration : 0));

// ---------- Source : morceau complet ou extrait ----------
/** { full, connected, canLogin, reason } : `full` vrai quand le titre en cours (ou le prochain) joue en entier. */
export function source() {
  const st = Sdk.getStatus();
  const t = current();
  const full = engine === 'sdk' || (!previewForced && st.full && (!t || sdkPlayable(t)));
  return { full, connected: st.connected, canLogin: st.canLogin, reason: st.reason };
}
let previewForced = false; // le titre en cours a été refusé par le SDK : il joue en extrait
const emitSource = () => emit('source', source());
export const loginCsrf = () => Sdk.csrf();
Sdk.boot().then(emitSource);
// Le SDK se prépare au premier geste sur la page (pas avant : rien ne se connecte au compte sans raison).
addEventListener('pointerdown', () => {
  Sdk.boot().then((st) => { if (st.full) ensureSdk().catch(() => { Sdk.disable(); emitSource(); }); });
}, { once: true, capture: true });

const sdkPlayable = (t) => /^\d+$/.test(String(t.id));

function sdkDur(d) { const n = Number(d) || 0; return n > 36000 ? n / 1000 : n; } // secondes (millisecondes par sécurité)
function emitTime() { emit('time', { currentTime: position(), duration: duration(), track: current() }); }

function ensureSdk() {
  return Sdk.ensure({
    onState(st) {
      if (engine !== 'sdk') return;
      if (st === 'Playing') {
        sdk.switching = false;
        if (!sdk.playing) { sdk.playing = true; emit('play', current()); }
        // Un titre joue en entier après un refus : « Lecture complète refusée » ne reste pas affiché.
        if (!Sdk.getStatus().full) { Sdk.restore(); emitSource(); }
      } else if (st === 'Paused' || st === 'Idle' || st === 'Ended') {
        if (sdk.switching) return; // l'ancien titre s'arrête pendant qu'on charge le suivant
        if (sdk.playing) { sdk.playing = false; emit('pause', current()); }
        if (st === 'Ended') onEnded();
      }
    },
    onProgress({ position: p, duration: d }) {
      if (engine !== 'sdk') return;
      sdk.position = sdkDur(p);
      sdk.duration = sdkDur(d) || sdk.duration;
      emitTime();
    },
    onError() {
      // Titre refusé (droits, Premium, réseau) : il continue en extrait de 30 s, au même endroit de la file.
      if (engine !== 'sdk') return;
      const t = current();
      try { sdk.inst?.pause(); } catch { /* déjà arrêté */ }
      engine = 'preview'; sdk.playing = false; sdk.loadedId = null; previewForced = true;
      emit('error', { track: t, message: 'Morceau complet indisponible : extrait de 30 s' });
      emitSource();
      if (t) playPreview(t, ++state.pendingPlay);
    },
  }).then((inst) => { sdk.inst = inst; applyVolume(); return inst; });
}

// Le volume de dz.audio (et sa coupure) s'applique aussi au SDK : les lots qui baissent dz.audio.volume
// pendant la voix n'ont rien à changer.
function applyVolume() { try { sdk.inst?.setVolume(audio.muted ? 0 : audio.volume); } catch { /* lecteur pas prêt */ } }
audio.addEventListener('volumechange', applyVolume);

let duckPrev = null;
/** Baisse la musique (vrai) ou la remet (faux), quel que soit le moteur. `level` : volume pendant la baisse. */
// Chaque appelant (`who`) tient sa propre demande : le volume ne remonte que quand plus personne ne tient, et il suit
// la demande la plus basse. Sans cela, l'agent qui se ferme rendait le plein volume pendant que la voix parlait encore.
const duckHolds = new Map();
export function duck(on = true, level = 0.25, who = 'socle') {
  if (on) duckHolds.set(String(who), Math.max(0, Math.min(1, Number(level) || 0)));
  else duckHolds.delete(String(who));
  if (duckHolds.size) { if (duckPrev === null) duckPrev = audio.volume; audio.volume = Math.min(duckPrev, ...duckHolds.values()); }
  else if (duckPrev !== null) { audio.volume = duckPrev; duckPrev = null; }
}

// ---------- Lecture ----------
function stopAll() {
  try { sdk.inst?.pause(); } catch { /* déjà arrêté */ }
  sdk.playing = false; sdk.loadedId = null;
  audio.pause(); audio.removeAttribute('src'); audio.load();
  engine = 'preview';
}

async function loadAndPlay(autoplay = true, startMs = 0) {
  const t = current();
  emit('track', t);
  emit('queue', getQueue());
  if (!t) { stopAll(); emitSource(); return; }
  if (!autoplay) return;
  const ticket = ++state.pendingPlay;
  loading = true;
  try {
    previewForced = false;
    const st = await Sdk.boot();
    if (ticket !== state.pendingPlay) return;
    if (st.full && sdkPlayable(t)) {
      try {
        await playSdk(t, ticket, startMs);
        return;
      } catch (e) {
        if (ticket !== state.pendingPlay) return;
        console.warn('[dz] lecture complète impossible, extrait de 30 s', e.message);
        Sdk.disable();
      }
    }
    await playPreview(t, ticket);
  } finally {
    if (ticket === state.pendingPlay) loading = false;
    emitSource();
  }
}

async function playSdk(t, ticket, startMs) {
  const inst = await ensureSdk();
  if (ticket !== state.pendingPlay) return;
  if (engine === 'preview' && !audio.paused) { engine = 'sdk'; audio.pause(); }
  engine = 'sdk';
  sdk.switching = true; sdk.loadedId = String(t.id);
  sdk.position = Math.max(0, (Number(startMs) || 0) / 1000); sdk.duration = Number(t.duration) || 0;
  inst.queueList.setQueue([Sdk.playable(t.id)]);
  if (!(await gotoWhenReady(inst, sdk.position, ticket))) return;
  inst.play();
  emitTime();
}

// setQueue ne fait qu'envoyer une action au lecteur : tant qu'elle n'est pas appliquée (lecteur qui vient de démarrer),
// goto lève « Cannot jump to track at index 0 ». On réessaie à intervalle court, 1,2 s au plus ; au-delà l'erreur
// remonte et le titre part en extrait comme avant. Faux si un autre titre a été demandé entre-temps.
const GOTO_TRIES = 15, GOTO_WAIT = 80;
async function gotoWhenReady(inst, startSec, ticket) {
  for (let i = 1; ; i++) {
    try { inst.goto(0, startSec); return true; } catch (e) {
      if (i >= GOTO_TRIES || !/Cannot jump/i.test(String(e?.message))) throw e;
    }
    await new Promise((r) => setTimeout(r, GOTO_WAIT));
    if (ticket !== state.pendingPlay) return false;
  }
}

async function playPreview(t, ticket) {
  if (engine === 'sdk') { try { sdk.inst?.pause(); } catch { /* déjà arrêté */ } }
  if (sdk.playing) { sdk.playing = false; }
  sdk.loadedId = null;
  engine = 'preview';
  let url = t.preview;
  if (typeof t.id === 'number' || /^\d+$/.test(String(t.id))) url = await freshPreview(t);
  if (ticket !== state.pendingPlay) return; // un autre titre a été demandé entre-temps
  if (!url) { emit('error', { track: t, message: "Pas d'extrait pour ce titre" }); return; }
  if (audio.src !== url) { audio.src = url; }
  try {
    await audio.play();
  } catch (e) {
    if (e.name === 'AbortError') return;
    // lien expiré ou refusé : on force le renouvellement une fois
    if (typeof t.id === 'number') {
      const again = await freshPreview(t, true);
      if (ticket !== state.pendingPlay) return;
      if (again && again !== audio.src) {
        audio.src = again;
        try { await audio.play(); return; } catch (e2) { if (e2.name === 'AbortError') return; }
      }
    }
    if (e.name !== 'NotAllowedError') console.warn('[dz] lecture impossible', t.title, e.message);
    emit('error', { track: t, message: e.message });
  }
}

/**
 * Joue un titre. `list` (facultatif) devient la file d'attente, en démarrant à `index`.
 * `opts.startMs` : démarre à cette position (morceau complet seulement ; un extrait part du début).
 */
export function play(track, list, index, opts = {}) {
  if (Array.isArray(track)) { list = track; index = index ?? 0; track = list[index]; }
  if (list) {
    state.queue = list.map(normalizeTrack).filter(Boolean);
    state.index = Math.max(0, Math.min(index ?? state.queue.findIndex((x) => String(x.id) === String(track && track.id)), state.queue.length - 1));
    if (state.index < 0) state.index = 0;
  } else if (track) {
    const t = normalizeTrack(track);
    const at = state.queue.findIndex((x) => String(x.id) === String(t.id));
    if (at >= 0) state.index = at;
    else { state.queue.splice(state.index + 1, 0, t); state.index += 1; }
  }
  return loadAndPlay(true, opts?.startMs || 0);
}

/** Remplace la file d'attente (sans argument : renvoie la file). Le titre en cours est gardé s'il y figure. */
export function queue(tracks, { play: autoplay = false, startIndex } = {}) {
  if (tracks === undefined) return getQueue();
  const cur = current();
  state.queue = (tracks || []).map(normalizeTrack).filter(Boolean);
  if (startIndex !== undefined) state.index = startIndex;
  else {
    const at = cur ? state.queue.findIndex((x) => String(x.id) === String(cur.id)) : -1;
    state.index = at >= 0 ? at : (state.queue.length ? 0 : -1);
  }
  if (autoplay || (cur && state.index >= 0 && String(current().id) !== String(cur.id) && isPlaying())) return loadAndPlay(true);
  emit('queue', getQueue());
  if (!cur || !current() || String(current().id) !== String(cur.id)) emit('track', current());
  return getQueue();
}

export function addToQueue(tracks) {
  const list = (Array.isArray(tracks) ? tracks : [tracks]).map(normalizeTrack).filter(Boolean);
  state.queue.push(...list);
  if (state.index < 0 && state.queue.length) { state.index = 0; emit('track', current()); }
  emit('queue', getQueue());
  return getQueue();
}

export function playNext(tracks) {
  const list = (Array.isArray(tracks) ? tracks : [tracks]).map(normalizeTrack).filter(Boolean);
  state.queue.splice(state.index + 1, 0, ...list);
  if (state.index < 0 && state.queue.length) { state.index = 0; emit('track', current()); }
  emit('queue', getQueue());
  return getQueue();
}

export function removeAt(i) {
  if (i < 0 || i >= state.queue.length) return;
  const wasCurrent = i === state.index;
  state.queue.splice(i, 1);
  if (i < state.index) state.index -= 1;
  if (wasCurrent) {
    if (state.index >= state.queue.length) state.index = state.queue.length - 1;
    const playing = isPlaying();
    pause();
    sdk.loadedId = null;
    loadAndPlay(playing);
  } else emit('queue', getQueue());
}

export function playAt(i) {
  if (i < 0 || i >= state.queue.length) return;
  state.index = i;
  return loadAndPlay(true);
}

export function toggle() {
  const t = current();
  if (!t) return;
  if (engine === 'sdk' && sdk.inst && sdk.loadedId === String(t.id)) {
    if (sdk.playing) sdk.inst.pause(); else sdk.inst.play();
    return;
  }
  if (engine === 'sdk' || !audio.src) return loadAndPlay(true);
  if (audio.paused) audio.play().catch(() => loadAndPlay(true));
  else audio.pause();
}
export function pause() {
  if (loading) { state.pendingPlay += 1; loading = false; } // un titre en cours de chargement ne démarrera pas
  if (engine === 'sdk') { try { sdk.inst?.pause(); } catch { /* déjà arrêté */ } } else audio.pause();
}
export const resume = () => { if (!isPlaying()) toggle(); };

function restart() {
  if (engine === 'sdk' && sdk.inst) { sdk.inst.seek(0); sdk.inst.play(); }
  else { audio.currentTime = 0; audio.play().catch(() => {}); }
}

function onEnded() {
  emit('ended', current());
  // dz.audio.loop (jeu) ou « répéter » sur un seul titre : on rejoue le même
  if (audio.loop || (state.repeat && state.queue.length === 1)) restart(); else next();
}

export function next() {
  if (!state.queue.length) return;
  if (state.shuffle && state.queue.length > 1) {
    let r = state.index;
    while (r === state.index) r = Math.floor(Math.random() * state.queue.length);
    state.index = r;
  } else if (state.index < state.queue.length - 1) state.index += 1;
  else if (state.repeat) state.index = 0;
  else { pause(); seek(0); return; }
  return loadAndPlay(true);
}
export function prev() {
  if (position() > 3 || state.index <= 0) { seek(0); return; }
  state.index -= 1;
  return loadAndPlay(true);
}
/** Va à `ms` millisecondes dans le titre en cours (morceau complet ou extrait). */
export function seek(ms) {
  const s = Math.max(0, (Number(ms) || 0) / 1000);
  if (engine === 'sdk' && sdk.inst) {
    const d = sdk.duration;
    sdk.position = d ? Math.min(s, Math.max(0, d - 0.5)) : s;
    try { sdk.inst.seek(sdk.position); } catch (e) { console.warn('[dz] seek', e.message); }
    emitTime();
  } else if (audio.duration && isFinite(audio.duration)) audio.currentTime = Math.min(s, audio.duration);
}
/** Va à une fraction (0 à 1) du titre en cours : la barre de progression. */
export function seekRatio(ratio) {
  const d = duration();
  if (d) seek(Math.max(0, Math.min(1, ratio)) * d * 1000);
}
/** Avance ou recule de `seconds`. */
export const seekBy = (seconds) => seek((position() + seconds) * 1000);
export function setShuffle(v = !state.shuffle) { state.shuffle = v; emit('mode', { shuffle: state.shuffle, repeat: state.repeat }); }
export function setRepeat(v = !state.repeat) { state.repeat = v; emit('mode', { shuffle: state.shuffle, repeat: state.repeat }); }

// ---------- Cœurs ----------
export const isLiked = (t) => !!t && state.liked.has(String(t.id));
export function like(t, value) {
  if (!t) return false;
  const id = String(t.id);
  const v = value ?? !state.liked.has(id);
  v ? state.liked.add(id) : state.liked.delete(id);
  saveLikes();
  emit('like', { track: t, liked: v });
  return v;
}
export function seedLikes(tracks) {
  if (state.liked.size) return;
  tracks.forEach((t) => state.liked.add(String(t.id)));
}

// ---------- Événements audio (extraits) ----------
// Quand le SDK joue, l'<audio> est en pause : ses événements ne parlent plus pour le titre en cours.
const previewOn = () => engine === 'preview';
audio.addEventListener('play', () => { if (previewOn()) emit('play', current()); });
audio.addEventListener('pause', () => { if (previewOn()) emit('pause', current()); });
audio.addEventListener('timeupdate', () => { if (previewOn()) emitTime(); });
audio.addEventListener('loadedmetadata', () => { if (previewOn()) emitTime(); });
audio.addEventListener('ended', () => { if (previewOn()) onEnded(); });
audio.addEventListener('error', () => {
  const t = current();
  if (previewOn() && t && audio.src && typeof t.id === 'number') {
    // extrait expiré pendant la lecture : on renouvelle et on reprend
    freshPreview(t, true).then((u) => { if (u && u !== audio.src && current() === t && previewOn()) { audio.src = u; audio.play().catch(() => {}); } });
  }
});

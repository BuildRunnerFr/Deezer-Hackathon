// Lecteur : file d'attente, extraits de 30 s en <audio>, cœurs, événements.
// API publique exposée sur window.dz (voir app.js).
import { freshPreview, cover, img } from '../data.js';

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

const LS_KEY = 'replique-deezer:likes';
try { (JSON.parse(localStorage.getItem(LS_KEY) || '[]') || []).forEach((id) => state.liked.add(String(id))); } catch { /* stockage indisponible */ }
function saveLikes() { try { localStorage.setItem(LS_KEY, JSON.stringify([...state.liked])); } catch { /* ignoré */ } }

export const current = () => state.queue[state.index] || null;
export const isPlaying = () => !audio.paused && !audio.ended;
export const getQueue = () => state.queue.slice();

// ---------- Lecture ----------
async function loadAndPlay(autoplay = true) {
  const t = current();
  emit('track', t);
  emit('queue', getQueue());
  if (!t) { audio.removeAttribute('src'); audio.load(); return; }
  if (!autoplay) return;
  const ticket = ++state.pendingPlay;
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

/** Joue un titre. `list` (facultatif) devient la file d'attente, en démarrant à `index`. */
export function play(track, list, index) {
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
  return loadAndPlay(true);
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
    audio.pause();
    loadAndPlay(playing);
  } else emit('queue', getQueue());
}

export function playAt(i) {
  if (i < 0 || i >= state.queue.length) return;
  state.index = i;
  return loadAndPlay(true);
}

export function toggle() {
  if (!current()) return;
  if (audio.paused) {
    if (!audio.src) return loadAndPlay(true);
    audio.play().catch(() => loadAndPlay(true));
  } else audio.pause();
}
export const pause = () => audio.pause();
export const resume = () => { if (audio.paused) toggle(); };

export function next() {
  if (!state.queue.length) return;
  if (state.shuffle && state.queue.length > 1) {
    let r = state.index;
    while (r === state.index) r = Math.floor(Math.random() * state.queue.length);
    state.index = r;
  } else if (state.index < state.queue.length - 1) state.index += 1;
  else if (state.repeat) state.index = 0;
  else { audio.pause(); audio.currentTime = 0; return; }
  return loadAndPlay(true);
}
export function prev() {
  if (audio.currentTime > 3 || state.index <= 0) { audio.currentTime = 0; return; }
  state.index -= 1;
  return loadAndPlay(true);
}
export function seek(ratio) {
  if (audio.duration && isFinite(audio.duration)) audio.currentTime = Math.max(0, Math.min(1, ratio)) * audio.duration;
}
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

// ---------- Événements audio ----------
audio.addEventListener('play', () => emit('play', current()));
audio.addEventListener('pause', () => emit('pause', current()));
audio.addEventListener('timeupdate', () => emit('time', { currentTime: audio.currentTime, duration: audio.duration, track: current() }));
audio.addEventListener('loadedmetadata', () => emit('time', { currentTime: audio.currentTime, duration: audio.duration, track: current() }));
audio.addEventListener('ended', () => { emit('ended', current()); if (state.repeat && state.queue.length === 1) { audio.currentTime = 0; audio.play(); } else next(); });
audio.addEventListener('error', () => {
  const t = current();
  if (t && audio.src && typeof t.id === 'number') {
    // extrait expiré pendant la lecture : on renouvelle et on reprend
    freshPreview(t, true).then((u) => { if (u && u !== audio.src && current() === t) { audio.src = u; audio.play().catch(() => {}); } });
  }
});

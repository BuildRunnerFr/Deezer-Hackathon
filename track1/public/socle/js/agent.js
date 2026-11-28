// L'agent Deezer : la pastille ronde en bas à droite, le rideau d'ellipses qui monte, et la révélation du son trouvé.
// Décision de Nicolas (28 nov.) : pastille violette, cœur du logo en « lueur » (les barres s'allument une à une,
// aucune ne bouge). Icône de rechange : le mémo vocal (?agent-icon=memo ou dz.agent.icon('memo')).
//
// Les lots pilotent l'agent par dz.agent (voir README) ; tant qu'aucun lot n'écoute 'open', l'appui joue une démo figée.

import { img } from '../data.js';

const NS = 'http://www.w3.org/2000/svg';
// Le cœur Deezer en 9 ovales, relevé sur brand/logo-coeur-blanc.png (écart 1,5 % des pixels).
const HEART = [[8.5, 96, 9.5, 37], [38.5, 104, 15.9, 83], [72, 117.5, 26.2, 117.5], [113, 148, 23.4, 128], [158.5, 191, 32.2, 127], [204, 148, 23.4, 128], [245, 117.5, 26.2, 117.5], [278.5, 104, 15.9, 83], [309.5, 96, 9.5, 37]];
const MEMO = [[4.5, 2.6], [8.7, 6], [12.9, 10.5], [17.1, 7.5], [21.3, 11.5], [25.5, 5.5], [29.5, 2.4]];
const STATES = { repos: '', ecoute: 'je t’écoute', parle: 'je t’écoute', fredonne: 'fredonne…', cherche: 'je cherche', candidats: 'c’est lequel ?', trouve: 'trouvé' };

function svg(viewBox, cls, shapes) {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', viewBox); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  for (const [cx, cy, rx, ry] of shapes) { const e = document.createElementNS(NS, 'ellipse'); e.setAttribute('cx', cx); e.setAttribute('cy', cy); e.setAttribute('rx', rx); e.setAttribute('ry', ry); e.setAttribute('fill', 'currentColor'); s.append(e); }
  return s;
}
const heart = (cls) => svg('0 0 318 318', `ag-heart ${cls}`, HEART);
const memo = () => svg('0 0 32 32', 'ag-memo', MEMO.map(([x, ry]) => [x, 16, 1.55, ry]));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const noise = (i) => { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); };
const smooth = (t, k) => { const a = Math.floor(t), f = t - a, u = f * f * (3 - 2 * f); return noise(a * 13 + k) * (1 - u) + noise((a + 1) * 13 + k) * u; };
const cover = (t, size = 500) => t?.coverUrl || (t?.album?.md5 ? img(`https://cdn-images.dzcdn.net/images/cover/${t.album.md5}/${size}x${size}-000000-80-0-0.jpg`) : '');

// Niveau simulé quand aucun micro ne nourrit l'agent : voix hachée, fredonnement souple, presque rien sinon.
function simLevel(state, t) {
  if (state === 'parle') return 0.25 + 0.65 * smooth(t / 70, 1) * (0.6 + 0.4 * Math.abs(Math.sin(t / 140)));
  if (state === 'fredonne') return 0.45 + 0.35 * Math.sin(t / 260) * Math.sin(t / 610) + 0.15 * smooth(t / 200, 2);
  if (state === 'cherche') return 0.18 + 0.08 * Math.sin(t / 120);
  return 0.08;
}

// Le motif de la marque : des colonnes d'ovales coupées par deux lignes en X qui ondulent.
function drawWave(ctx, w, h, t, amp) {
  ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#A238FF';
  const cols = Math.max(12, Math.round(w / 22)), cw = w / cols, rx = cw * 0.41, c = h / 2, pad = 4;
  for (let i = 0; i < cols; i++) {
    const x = i * cw + cw / 2, u = (i + 0.5) / cols;
    const k = Math.abs(Math.sin(Math.PI * (u - 0.5) * 1.1 + Math.sin(t / 900) * 0.45));
    const a = (h / 2 - 12) * (0.12 + 0.88 * Math.min(1, amp * 1.25 + 0.15)) * k;
    for (const [y0, y1] of [[pad, c - a - 3], [c - a + 3, c + a - 3], [c + a + 3, h - pad]]) {
      const ry = (y1 - y0) / 2; if (ry < 2) continue;
      ctx.beginPath(); ctx.ellipse(x, (y0 + y1) / 2, Math.min(rx, ry), ry, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
}

const listeners = { open: new Set(), close: new Set(), choose: new Set() };
let ui = null, dzRef = null;
let state = 'repos', since = 0, fedLevel = null, fedAt = 0, timers = [], candidates = [];

function setState(name, text) {
  if (!ui) return;
  state = name in STATES ? name : 'ecoute'; since = performance.now();
  document.body.dataset.agent = state;
  ui.state.textContent = STATES[state];
  if (text != null) say(text);
  ui.cands.hidden = state !== 'candidats';
  ui.reveal.hidden = state !== 'trouve';
}
function say(text) { if (ui) ui.say.textContent = text; }
function clearTimers() { timers.forEach(clearTimeout); timers = []; }
const later = (ms, fn) => timers.push(setTimeout(fn, ms));

function open() {
  if (!ui || !ui.panel.hidden) return;
  clearTimers(); ui.panel.hidden = false; document.body.classList.add('agent-open'); ui.button.setAttribute('aria-expanded', 'true');
  ui.prevVolume = dzRef.audio.volume; dzRef.audio.volume = Math.min(ui.prevVolume, 0.2);
  setState('ecoute', 'Parle ou fredonne, je m’occupe du reste.');
  if (listeners.open.size) listeners.open.forEach((fn) => fn());
  else demo();
}
function close() {
  if (!ui || ui.panel.hidden) return;
  clearTimers(); ui.panel.hidden = true; document.body.classList.remove('agent-open'); ui.button.setAttribute('aria-expanded', 'false');
  if (ui.prevVolume != null) { dzRef.audio.volume = ui.prevVolume; ui.prevVolume = null; }
  setState('repos', ''); listeners.close.forEach((fn) => fn());
}

function showCandidates(list) {
  candidates = list.slice(0, 3);
  ui.cands.replaceChildren(...candidates.map((t, i) => {
    const b = el('button', 'ag-cand'); b.type = 'button';
    const im = el('img'); im.src = cover(t, 250); im.alt = '';
    const tx = el('span', 'ag-cand__text'); tx.append(el('strong', '', t.title), el('span', '', t.artist?.name || ''));
    b.append(el('span', 'ag-cand__n', String(i + 1)), im, tx);
    b.addEventListener('click', () => choose(t));
    return b;
  }));
  setState('candidats', candidates.length > 1 ? 'J’hésite entre trois sons :' : 'Je crois que c’est ça :');
}

// « Ah oui, c'est ce son » : la pochette en grand au centre, puis elle part se poser sur la carte.
function choose(track) {
  if (!track) return;
  clearTimers(); listeners.choose.forEach((fn) => fn(track));
  ui.revealImg.src = cover(track, 500); ui.revealTitle.textContent = track.title; ui.revealArtist.textContent = track.artist?.name || '';
  setState('trouve', 'Ah oui, c’est ce son !');
  ui.reveal.classList.remove('is-flying'); void ui.reveal.offsetWidth; ui.reveal.classList.add('is-in');
  if (ui.prevVolume != null) { dzRef.audio.volume = ui.prevVolume; ui.prevVolume = null; }
  dzRef.play(track);
  later(2600, () => place(track));
}
function place(track) {
  // La pochette rétrécit et vole vers le centre de la galaxie ; le lot carte la pose en étoile (map.flyTo).
  window.dispatchEvent(new CustomEvent('dz:agent-found', { detail: { track } }));
  if (track.artist?.id && location.hash !== '#/galaxie') dzRef.navigate('#/galaxie');
  ui.reveal.classList.add('is-flying');
  later(700, async () => {
    close();
    const tryFly = async (n) => {
      if (typeof window.map?.flyTo === 'function') return window.map.flyTo(Number(track.artist.id), { duration: 1600 });
      if (n > 0) return new Promise((r) => setTimeout(() => r(tryFly(n - 1)), 300));
      return false;
    };
    if (track.artist?.id) await tryFly(20);
  });
}

// Démo figée : la phrase, le fredonnement, la recherche, trois candidats. Utilisée tant qu'aucun lot n'écoute 'open'.
async function demo() {
  const home = await dzRef.data.getHome().catch(() => null);
  const pool = (home?.chart || []).filter((t) => t.preview || t.id).slice(0, 3);
  const words = 'Deezer, c’est quoi cette musique déjà ?'.split(' ');
  later(800, () => { setState('parle', ''); words.forEach((w, i) => later(i * 230, () => say(words.slice(0, i + 1).join(' ')))); });
  later(800 + words.length * 230 + 300, () => setState('fredonne', '♪ mmm-mm, mm-mmm…'));
  later(800 + words.length * 230 + 3500, () => setState('cherche', 'Je compare ton air au catalogue…'));
  later(800 + words.length * 230 + 4800, () => (pool.length ? showCandidates(pool) : setState('cherche', 'Aucun titre de démo chargé.')));
}

function build(dz) {
  const button = el('button', 'ag-button'); button.type = 'button';
  button.setAttribute('aria-label', 'Parle à Deezer'); button.title = 'Parle à Deezer'; button.setAttribute('aria-expanded', 'false');
  const panel = el('section', 'ag-curtain'); panel.hidden = true; panel.setAttribute('aria-live', 'polite'); panel.setAttribute('aria-label', 'Agent Deezer');
  const head = el('header', 'ag-head');
  const x = el('button', 'ag-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Fermer');
  const stateEl = el('span', 'ag-state');
  head.append(heart('ag-heart--head'), el('span', 'ag-who', 'Deezer'), stateEl, x);
  const canvas = el('canvas', 'ag-wave');
  const sayEl = el('p', 'ag-say');
  const cands = el('div', 'ag-cands'); cands.hidden = true;
  const reveal = el('div', 'ag-reveal'); reveal.hidden = true;
  const revealImg = el('img'); revealImg.alt = '';
  const rt = el('div', 'ag-reveal__text'); const revealTitle = el('strong'), revealArtist = el('span'); rt.append(revealTitle, revealArtist);
  reveal.append(revealImg, rt);
  panel.append(head, canvas, sayEl, cands, reveal);
  document.body.append(button, panel);
  ui = { button, panel, state: stateEl, say: sayEl, cands, reveal, revealImg, revealTitle, revealArtist, canvas, prevVolume: null };
  setIcon(new URLSearchParams(location.search).get('agent-icon') || 'coeur');

  button.addEventListener('click', () => (panel.hidden ? open() : close()));
  x.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) close(); });

  let amp = 0.08;
  const frame = (now) => {
    if (!panel.hidden) {
      const live = fedLevel != null && now - fedAt < 400;
      const target = live ? fedLevel : simLevel(state, now - since);
      amp += (target - amp) * 0.12;
      const r = canvas.getBoundingClientRect(), d = devicePixelRatio || 1;
      if (r.width && (canvas.width !== Math.round(r.width * d) || canvas.height !== Math.round(r.height * d))) { canvas.width = Math.round(r.width * d); canvas.height = Math.round(r.height * d); }
      const ctx = canvas.getContext('2d'); ctx.setTransform(d, 0, 0, d, 0, 0);
      drawWave(ctx, r.width, r.height, now, state === 'candidats' || state === 'trouve' ? 0.1 : amp);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function setIcon(name) {
  if (!ui) return;
  ui.button.replaceChildren(name === 'memo' ? memo() : heart('ag-heart--glow'));
  ui.button.dataset.icon = name === 'memo' ? 'memo' : 'coeur';
}

/** API publique, exposée en dz.agent. */
export const agentApi = Object.freeze({
  open, close,
  /** 'ecoute' | 'parle' | 'fredonne' | 'cherche' | 'candidats' | 'trouve' | 'repos', avec une phrase facultative. */
  state: (name, text) => setState(name, text),
  say,
  /** Niveau du micro, 0 à 1, à chaque image ; sans lui, l'onde est simulée selon l'état. */
  level: (v) => { fedLevel = Math.max(0, Math.min(1, Number(v) || 0)); fedAt = performance.now(); },
  /** Un titre : révélation directe. Une liste : trois candidats à choisir (clic, ou dz.agent.choose). */
  found: (tracks) => (Array.isArray(tracks) ? (tracks.length > 1 ? showCandidates(tracks) : choose(tracks[0])) : choose(tracks)),
  choose: (trackOrIndex) => choose(typeof trackOrIndex === 'number' ? candidates[trackOrIndex] : trackOrIndex),
  /** 'open' (l'utilisateur appuie : à toi d'écouter), 'close', 'choose' (titre choisi). Renvoie le désabonnement. */
  on: (event, fn) => { listeners[event]?.add(fn); return () => listeners[event]?.delete(fn); },
  icon: (name) => setIcon(name),
});

export function initAgent(dz) { dzRef = dz; build(dz); }

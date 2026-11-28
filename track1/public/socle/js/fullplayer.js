// Lecteur en grand + file d'attente : vue superposée ouverte par l'icône liste du lecteur du bas.
// Elle suit window.dz.queue() : tout changement de file (nos fonctions comprises) la redessine.
import * as P from './player.js';
import { lists } from './views.js';
import { esc, icon, mmss, longDuration } from './util.js';

const root = () => document.getElementById('fullplayer');
let isOpen = false;
let reco = true;

export function openQueue() {
  isOpen = true;
  const r = root();
  r.hidden = false;
  r.classList.add('is-open');
  document.getElementById('pl-queue')?.classList.add('is-on');
  render();
  const cur = r.querySelector('.qrow.is-current');
  if (cur) cur.scrollIntoView({ block: 'nearest' });
}
export function closeQueue() {
  isOpen = false;
  const r = root();
  r.classList.remove('is-open');
  r.hidden = true;
  document.getElementById('pl-queue')?.classList.remove('is-on');
}
export const toggleQueue = () => (isOpen ? closeQueue() : openQueue());
export const queueOpen = () => isOpen;

export function render() {
  if (!isOpen) return;
  const q = P.getQueue();
  const cur = P.current();
  const key = 'queue';
  lists.set(key, q);
  const total = q.reduce((s, t) => s + (t.duration || 0), 0);
  const prevScroll = root().querySelector('.qlist')?.scrollTop || 0;
  root().innerHTML = `
    <button class="icon-btn fullplayer__close" type="button" data-action="close-queue" aria-label="Fermer le lecteur">${icon('chevronDown')}</button>
    <div class="fullplayer__left">
      ${cur ? `<img class="fullplayer__cover" src="${esc(P.trackCover(cur, 500))}" alt="">
      <div class="fullplayer__btns">
        <button class="icon-btn" type="button" aria-label="Paroles">${icon('mic')}</button>
        <button class="icon-btn" type="button" aria-label="Ajouter à une playlist">${icon('plus')}</button>
        <button class="icon-btn${P.isLiked(cur) ? ' is-liked' : ''}" type="button" data-action="like-current" aria-label="Coup de cœur">${icon(P.isLiked(cur) ? 'heartFill' : 'heart')}</button>
        <button class="icon-btn" type="button" data-action="menu" data-list="${key}" data-index="${q.indexOf(cur)}" aria-haspopup="menu" aria-label="Plus d'options">${icon('more')}</button>
      </div>
      <p class="fullplayer__title">${esc(cur.title)}</p>
      <p class="fullplayer__artist">${cur.artist.id ? `<a href="#/artiste/${cur.artist.id}" data-action="close-queue">${esc(cur.artist.name)}</a>` : esc(cur.artist.name)}</p>` : '<div class="fullplayer__cover"></div>'}
    </div>
    <div class="fullplayer__right">
      <div class="qhead">
        <p class="qhead__title">File d'attente <span>· ${q.length} titre${q.length > 1 ? 's' : ''} · ${esc(longDuration(total))}</span></p>
        <div class="qhead__reco">Recommandations automatiques <button class="toggle" type="button" role="switch" aria-checked="${reco}" data-action="toggle-reco" aria-label="Recommandations automatiques"></button></div>
        <button class="qhead__add" type="button" aria-label="Ajouter des titres">${icon('noteAdd')}</button>
      </div>
      <div class="qlist" role="list">
        ${q.length ? q.map((t, i) => {
          const isCur = cur && i === P.player.state.index;
          return `<div class="qrow${isCur ? ' is-current' : ''}" role="listitem" data-action="queue-play" data-index="${i}">
            <div class="track__main">
              <div class="track__cover"><img loading="lazy" src="${esc(P.trackCover(t, 56))}" alt=""><span class="track__playov">${isCur ? `<span>${icon(P.isPlaying() ? 'pause' : 'play')}</span>` : icon('play')}</span></div>
              <span class="track__title"><span>${esc(t.title)}</span></span>
              <span class="track__btns">
                <button class="icon-btn" type="button" aria-label="Paroles">${icon('mic')}</button>
                <button class="icon-btn${P.isLiked(t) ? ' is-liked' : ''}" type="button" data-action="like" data-list="${key}" data-index="${i}" aria-label="Coup de cœur">${icon(P.isLiked(t) ? 'heartFill' : 'heart')}</button>
                <button class="icon-btn" type="button" data-action="menu" data-list="${key}" data-index="${i}" aria-haspopup="menu" aria-label="Plus d'options">${icon('more')}</button>
              </span>
            </div>
            <span class="qrow__artist">${esc(t.contributors && t.contributors.length > 1 ? t.contributors.join(', ') : t.artist.name)}</span>
            <span class="qrow__dur">${mmss(t.duration)}</span>
            <button class="icon-btn icon-btn--x" type="button" data-action="queue-remove" data-index="${i}" aria-label="Retirer de la file">${icon('close')}</button>
          </div>`;
        }).join('') : '<p class="qempty">La file d\'attente est vide.</p>'}
      </div>
    </div>`;
  const ql = root().querySelector('.qlist');
  if (ql) ql.scrollTop = prevScroll;
}

export function initFullPlayer() {
  ['queue', 'track', 'play', 'pause', 'like'].forEach((ev) => P.on(ev, render));
  root().addEventListener('click', (e) => {
    const t = e.target.closest('[data-action="toggle-reco"]');
    if (t) { reco = !reco; t.setAttribute('aria-checked', String(reco)); e.stopPropagation(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen && !document.querySelector('#menu.is-open')) closeQueue(); });
}

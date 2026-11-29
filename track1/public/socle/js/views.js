// Rendu des pages. Chaque fonction renvoie du HTML (chaînes échappées) ; les clics passent
// par la délégation d'événements de app.js (attributs data-action), jamais par onclick.
import * as D from '../data.js';
import * as P from './player.js';
import { esc, icon, num, fans, mmss, longDuration, relativeDay } from './util.js';
import { moodIcons } from './icons.js';
import * as PL from './playlists.js';

// Registre des listes de titres affichées : data-list="<clé>" data-index="<i>" retrouve le titre.
export const lists = new Map();
let listSeq = 0;
function registerList(tracks) {
  const key = `l${++listSeq}`;
  lists.set(key, tracks);
  return key;
}
export function resetLists() { lists.clear(); }

const isCur = (t) => { const c = P.current(); return c && String(c.id) === String(t.id); };
const explicit = (t) => (t.explicit ? '<span class="explicit" title="Paroles explicites">E</span>' : '');
const likeBtn = (t, list, i) => `<button class="icon-btn${P.isLiked(t) ? ' is-liked' : ''}" type="button" data-action="like" data-list="${list}" data-index="${i}" aria-label="Coup de cœur">${icon(P.isLiked(t) ? 'heartFill' : 'heart')}</button>`;
const moreBtn = (list, i) => `<button class="icon-btn" type="button" data-action="menu" data-list="${list}" data-index="${i}" aria-haspopup="menu" aria-expanded="false" aria-label="Plus d'options">${icon('more')}</button>`;
const micBtn = () => `<button class="icon-btn" type="button" aria-label="Paroles">${icon('mic')}</button>`;
const artistLink = (a, t) => {
  const names = t && t.contributors && t.contributors.length > 1 ? t.contributors.join(', ') : a.name;
  return a.id ? `<a href="#/artiste/${a.id}">${esc(names)}</a>` : esc(names);
};

function sectionHead(title, { sub, arrows, more, href } = {}) {
  return `<div class="section__head">
    <h2 class="section__title">${href ? `<a href="${href}">${esc(title)}</a>` : esc(title)}</h2>
    ${more ? `<a class="pill-btn" href="${more}">Voir tout</a>` : ''}
    ${arrows ? `<div class="section__arrows"><button class="icon-btn" type="button" data-action="carousel-prev" aria-label="Précédent" disabled>${icon('chevronLeft')}</button><button class="icon-btn" type="button" data-action="carousel-next" aria-label="Suivant">${icon('chevronRight')}</button></div>` : ''}
  </div>${sub ? `<p class="section__sub">${esc(sub)}</p>` : ''}`;
}

function playlistCard(p) {
  return `<a class="card" href="#/playlist/${p.id}">
    <div class="card__media"><img loading="lazy" src="${D.playlistPicture(p, 500)}" alt="">
      <button class="card__play" type="button" data-action="play-playlist" data-id="${p.id}" aria-label="Écouter ${esc(p.title)}">${icon('play')}</button></div>
    <p class="card__title ellipsis">${esc(p.title)}</p>
    <p class="card__sub ellipsis">${p.tracks} titres - ${fans(p.fans)}</p>
  </a>`;
}
function artistCard(a) {
  return `<a class="artist-card" href="#/artiste/${a.id}">
    <div class="artist-card__media"><img loading="lazy" src="${D.picture(a.md5, 500)}" alt=""></div>
    <p class="artist-card__name ellipsis">${esc(a.name)}</p>
    <p class="artist-card__fans">${fans(a.fans)}</p>
  </a>`;
}

// ================= Accueil =================
export async function home() {
  const h = await D.getHome();
  const mixList = registerList(h.mixes);
  return `<div class="home">
    <section class="section" data-carousel>
      ${sectionHead('Tes artistes préféré·es', { arrows: true })}
      <div class="carousel carousel--artists"><div class="carousel__track">${h.favoriteArtists.map(artistCard).join('')}</div></div>
    </section>
    <section class="section section--mixes" data-carousel>
      ${sectionHead('Mixes inspirés par', { sub: 'Découvre de nouveaux titres similaires à tes favoris', arrows: true })}
      <div class="mix-grid">${h.mixes.slice(0, 9).map((t, i) => `
        <button class="mix${isCur(t) ? ' is-playing' : ''}" type="button" data-action="play-track" data-list="${mixList}" data-index="${i}">
          <img loading="lazy" src="${D.cover(t.album.md5, 250)}" alt="">
          <span class="mix__text"><span class="mix__title"><span>${esc(t.title)}</span>${explicit(t)}</span><span class="mix__sub ellipsis">par ${esc(t.artist.name)}</span></span>
        </button>`).join('')}</div>
    </section>
    <section class="section">
      ${sectionHead('Pour toi', { more: '#/accueil' })}
      <div class="carousel"><div class="carousel__track">${h.forYou.map((c) => `
        <div class="card card--foryou">
          <div class="foryou foryou--${c.index}">
            <span class="foryou__title">${esc(c.title)}</span>
            <span class="foryou__faces">${c.artists.map((a) => `<img loading="lazy" src="${D.picture(a.md5, 250)}" alt="">`).join('')}</span>
            <span class="foryou__logo">DEEZER</span>
            <button class="card__play" type="button" data-action="play-artists" data-ids="${c.artists.map((a) => a.id).join(',')}" aria-label="Écouter ${esc(c.title)}">${icon('play')}</button>
          </div>
          <p class="card__title ellipsis">${esc(c.title)}</p>
          <p class="card__sub card__sub--2">${esc(c.line)}</p>
        </div>`).join('')}</div></div>
    </section>
    <section class="section">
      <div class="section__head"><h2 class="section__title">Flow, la bande-son de tes émotions</h2><button class="pill-btn" type="button">Moods ${icon('chevronDown')}</button></div>
      <div class="moods">${h.moods.map((m) => `
        <button class="mood" type="button" data-action="play-mood" data-mood="${esc(m)}">
          <span class="mood__disc${m === 'Flow' ? ' mood__disc--flow' : ''}">${m === 'Flow' ? '<span class="mood__flow">Flow</span>' : moodIcons[m] || ''}</span>
          <span>${esc(m)}</span>
        </button>`).join('')}</div>
    </section>
    <section class="section" data-carousel>
      ${sectionHead('Playlists pour toi', { sub: 'Conçues par nos experts musicaux', arrows: true, more: '#/bibliotheque/playlists' })}
      <div class="carousel"><div class="carousel__track">${h.playlistsForYou.map(playlistCard).join('')}</div></div>
    </section>
  </div>`;
}

// ================= Tableau de titres (playlist, coups de cœur, recherche) =================
function trackTable(tracks, { added = true, addedLabel } = {}) {
  const key = registerList(tracks);
  const cls = added ? 'tracks' : 'tracks tracks--noadded';
  return `<div class="${cls}" role="table">
    <div class="tracks__head" role="row"><span>Titre</span><span>Artiste</span><span>Album</span>${added ? '<span>Ajouté</span>' : ''}<span class="col-dur">${icon('clock')}</span><span>Pop.</span><span class="track__check"><span class="checkbox"></span></span></div>
    ${tracks.map((t, i) => `
    <div class="track${isCur(t) ? ' is-current' : ''}" role="row" data-action="row-play" data-list="${key}" data-index="${i}" data-track-id="${t.id}">
      <div class="track__main">
        <div class="track__cover"><img loading="lazy" src="${t.album.md5 ? D.cover(t.album.md5, 56) : P.trackCover(t, 56)}" alt=""><span class="track__playov">${icon(isCur(t) && P.isPlaying() ? 'pause' : 'play')}</span></div>
        <span class="track__title"><span>${esc(t.title)}</span>${explicit(t)}</span>
        <span class="track__btns">${added ? '' : micBtn()}${likeBtn(t, key, i)}${moreBtn(key, i)}</span>
      </div>
      <span class="track__artist">${artistLink(t.artist, t)}</span>
      <span class="track__album">${esc(t.album.title)}</span>
      ${added ? `<span class="track__added">${esc(addedLabel || relativeDay(t.added))}</span>` : ''}
      <span class="track__dur">${mmss(t.duration)}</span>
      <span class="track__pop">${icon('bars')}</span>
      <span class="track__check"><span class="checkbox"></span></span>
    </div>`).join('')}
  </div>`;
}

// ================= Liste de titres compacte, pour les lots (dz.ui.trackList) =================
/** Les lignes du tableau d'une playlist, sur une colonne étroite : pochette, titre, artiste, cœur, « … », durée.
 *  Un clic joue le titre et la liste devient la file ; le titre en cours est marqué comme partout ailleurs.
 *  opts.badge(t, i) : texte court d'une pastille après le titre (ou '') ; opts.numbered : numéro à gauche.
 *  Rend du HTML ; dz.ui.trackList en fait un élément. */
export function trackList(tracks, { badge, numbered = false } = {}) {
  const ts = (tracks || []).filter(Boolean);
  const key = registerList(ts);
  return `<div class="tracks tracks--compact${numbered ? ' tracks--numbered' : ''}" role="list">${ts.map((t, i) => {
    const b = typeof badge === 'function' ? badge(t, i) : '';
    return `
    <div class="track${isCur(t) ? ' is-current' : ''}" role="listitem" data-action="row-play" data-list="${key}" data-index="${i}" data-track-id="${t.id}">
      ${numbered ? `<span class="track__num">${i + 1}</span>` : ''}
      <div class="track__main">
        <div class="track__cover"><img loading="lazy" src="${t.album?.md5 ? D.cover(t.album.md5, 56) : P.trackCover(t, 56)}" alt=""><span class="track__playov">${icon(isCur(t) && P.isPlaying() ? 'pause' : 'play')}</span></div>
        <div class="track__text">
          <span class="track__title"><span>${esc(t.title)}</span>${explicit(t)}${b ? `<span class="track__badge">${esc(b)}</span>` : ''}</span>
          <span class="track__by ellipsis">${esc(t.artist?.name || '')}</span>
        </div>
      </div>
      <span class="track__btns">${likeBtn(t, key, i)}${moreBtn(key, i)}</span>
      <span class="track__dur">${t.duration ? mmss(t.duration) : ''}</span>
    </div>`; }).join('')}
  </div>`;
}

/** L'aperçu d'une playlist pour une colonne : l'en-tête de la page playlist en petit (mosaïque, titre, nombre de titres
 *  et durée, lecture) puis la liste compacte, qui défile seule. opts : { title, tracks, sub?, cover?, badge?, numbered? }. */
export function playlistPreview({ title = 'Playlist', tracks = [], sub = '', cover = '', badge, numbered = false } = {}) {
  const ts = (tracks || []).filter(Boolean);
  const list = trackList(ts, { badge, numbered });
  const key = [...lists.keys()].pop();
  const dur = ts.reduce((s, t) => s + (Number(t.duration) || 0), 0);
  const meta = `${ts.length} titre${ts.length > 1 ? 's' : ''}${dur ? `<span class="dot"></span>${longDuration(dur)}` : ''}`;
  return `<section class="pl-mini">
    <header class="pl-mini__head">
      ${PL.mosaicHtml({ tracks: ts, cover }, 'pl-mini__cover', 120)}
      <div class="pl-mini__text"><h3 class="pl-mini__title ellipsis">${esc(title)}</h3><p class="pl-mini__meta">${meta}</p>${sub ? `<p class="pl-mini__sub ellipsis">${esc(sub)}</p>` : ''}</div>
      ${ts.length ? `<button class="pl-mini__play" type="button" data-action="play-track" data-list="${key}" data-index="0" aria-label="Écouter ${esc(title)}">${icon('play')}</button>` : ''}
    </header>
    <div class="pl-mini__list">${list}</div>
  </section>`;
}

// ================= Playlist =================
// « Inviter des amis » : sur la page de toute playlist (locale, Deezer, Coups de cœur), même gabarit et même place,
// juste avant la recherche. Le lien ouvre la soirée du lot collectif sur cette playlist (#/soiree?playlist=<id>) ;
// pour une playlist Deezer, l'id est numérique et c'est la soirée qui la charge et en fait une copie collaborative.
const INVITE_LABEL = 'Inviter des amis';
const inviteBtn = (id, collaborative = false) => `<a class="pill-btn actions__invite" href="#/soiree?playlist=${encodeURIComponent(id)}">${icon('credits')}${collaborative ? 'Continuer à plusieurs' : INVITE_LABEL}</a>`;
export async function playlist(id) {
  if (/^local-\d+$/.test(String(id))) return localPlaylist(id);
  const p = await D.getPlaylist(id);
  if (!p) return notFound('Playlist introuvable');
  if (p.isFavorites) return favorites();
  const key = registerList(p.list);
  const creatorPic = p.creatorMd5 ? D.userPicture(p.creatorMd5, 56) : '';
  return `<div class="playlist">
    <div class="hero">
      <img class="hero__cover" src="${D.playlistPicture(p, 500)}" alt="">
      <div class="hero__body">
        <h1 class="hero__title">${esc(p.title)}</h1>
        <div class="hero__creator">${creatorPic ? `<img src="${creatorPic}" alt="">` : ''}<span>${esc(p.user)}</span></div>
        <p class="hero__meta">${p.tracks} titres<span class="dot"></span>${longDuration(p.duration)}<span class="dot"></span>${fans(p.fans)}<br>Mise à jour : ${esc(updatedLabel(p.modDate))}</p>
        ${p.description ? `<p class="hero__desc">${esc(p.description)}</p>` : ''}
      </div>
    </div>
    <div class="actions">
      <button class="play-btn" type="button" data-action="play-list" data-list="${key}" aria-label="Écouter">${icon('play')}</button>
      <button class="icon-btn is-liked" type="button" aria-label="Retirer des favoris">${icon('heartFill')}</button>
      <button class="icon-btn" type="button" aria-label="Partager">${icon('share')}</button>
      <button class="icon-btn" type="button" aria-label="Pourquoi cette playlist">${icon('ask')}</button>
      <button class="icon-btn" type="button" aria-label="Plus d'options">${icon('more')}</button>
      ${inviteBtn(p.id ?? id)}
      <label class="filter-box actions__search">${icon('search')}<input type="search" data-filter placeholder="Rechercher parmi les titres" aria-label="Rechercher parmi les titres"></label>
    </div>
    ${trackTable(p.list)}
  </div>`;
}

// Une playlist créée dans la réplique (dz.playlists) : même gabarit, pochette en mosaïque, retour vers la liste
// et passage vers la galaxie.
const AVATAR_COLORS = ['', 'hero__avatar--violet', 'hero__avatar--acid', 'hero__avatar--turquoise'];
function localPlaylist(id) {
  const p = PL.asPlaylist(id);
  if (!p) return notFound('Playlist introuvable');
  const key = registerList(p.list);
  const people = p.collaborative ? ['U', ...p.members.map((m) => m.trim().charAt(0).toUpperCase())].slice(0, 4) : ['U'];
  const avatars = `<span class="hero__avatars">${people.map((c, i) => `<span class="hero__avatar ${AVATAR_COLORS[i] || ''}">${esc(c)}</span>`).join('')}</span>`;
  const n = p.list.length;
  return `<div class="playlist playlist--local">
    <a class="back-link" href="#/bibliotheque/playlists">${icon('chevronLeft')}<span>Playlists</span></a>
    <div class="hero">
      ${PL.mosaicHtml(p, 'hero__cover', 500)}
      <div class="hero__body">
        ${p.collaborative ? '<span class="hero__tag">Collaborative</span>' : ''}
        <h1 class="hero__title">${esc(p.title)}</h1>
        <div class="hero__creator">${avatars}<span>${esc(PL.ownerLine(p))}</span></div>
        <p class="hero__meta">${n} titre${n > 1 ? 's' : ''}<span class="dot"></span>${longDuration(p.duration)}<br>Mise à jour : ${esc(relativeDay(Math.floor(p.updated / 1000)).toLowerCase())}</p>
        ${p.sub ? `<p class="hero__desc">${esc(p.sub)}</p>` : ''}
      </div>
    </div>
    <div class="actions">
      <button class="play-btn" type="button" data-action="play-list" data-list="${key}" aria-label="Écouter"${n ? '' : ' disabled'}>${icon('play')}</button>
      <button class="icon-btn" type="button" aria-label="Ajouter aux favoris">${icon('heart')}</button>
      <button class="icon-btn" type="button" aria-label="Partager">${icon('share')}</button>
      <button class="icon-btn" type="button" aria-label="Plus d'options">${icon('more')}</button>
      <button class="icon-btn" type="button" data-action="delete-playlist" data-id="${esc(p.id)}" aria-label="Supprimer la playlist" title="Supprimer la playlist">${icon('trash')}</button>
      <button class="pill-btn actions__galaxy" type="button" data-action="playlist-on-map" data-id="${esc(p.id)}">${icon('galaxy')}Voir sur la galaxie</button>
      ${inviteBtn(p.id, p.collaborative)}
      <label class="filter-box actions__search">${icon('search')}<input type="search" data-filter placeholder="Rechercher parmi les titres" aria-label="Rechercher parmi les titres"></label>
    </div>
    ${n ? trackTable(p.list, { addedLabel: "Aujourd'hui" }) : '<p class="search-empty">Aucun titre pour l’instant.</p>'}
  </div>`;
}

function updatedLabel(d) {
  if (!d) return '';
  const date = new Date(d.replace(' ', 'T'));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diff = Math.round((today - day) / 86400000);
  if (diff <= 0) return "aujourd'hui";
  if (diff === 1) return 'hier';
  return date.toLocaleDateString('fr-FR');
}

// ================= Coups de cœur =================
export async function favorites() {
  const lib = await D.getLibrary();
  const fav = lib.favoritesPlaylist;
  const key = registerList(fav.list);
  return `<div class="playlist">
    <div class="hero">
      <div class="hero__cover hero__cover--fav">${icon('heartFill')}</div>
      <div class="hero__body hero__body--fav">
        <h1 class="hero__title">Coups de cœur</h1>
        <div class="hero__creator"><span class="hero__avatar">${esc(lib.user.initial)}</span><span>${esc(lib.user.name)}</span></div>
        <p class="hero__meta">${fav.list.length} titres<span class="dot"></span>Mise à jour : ${esc(fav.modDate)}</p>
      </div>
    </div>
    <div class="actions actions--fav">
      <button class="play-btn" type="button" data-action="play-list" data-list="${key}" aria-label="Écouter">${icon('play')}</button>
      <button class="icon-btn" type="button" aria-label="Partager">${icon('share')}</button>
      ${inviteBtn(fav.id || 'favorites')}
      <label class="filter-box filter-box--sm actions__search">${icon('search')}<input type="search" data-filter placeholder="Rechercher parmi les titres" aria-label="Rechercher parmi les titres"></label>
    </div>
    ${trackTable(fav.list, { addedLabel: "Aujourd'hui" })}
  </div>`;
}

// ================= Artiste =================
export async function artist(id) {
  const a = await D.getArtist(id);
  if (!a) return notFound('Artiste introuvable');
  const key = registerList(a.top);
  const top = a.top.slice(0, 4);
  return `<div class="artist">
    <div class="hero hero--artist">
      <img class="hero__cover hero__cover--round" src="${D.picture(a.md5, 500)}" alt="">
      <div class="hero__body">
        <h1 class="hero__title">${esc(a.name)}</h1>
        <p class="hero__fans">${fans(a.fans)}</p>
        ${a.status ? `<p class="hero__status">${esc(a.status)}</p>` : ''}
      </div>
      <div class="hero__social"><button class="icon-btn" type="button" aria-label="Facebook">${icon('facebook')}</button><span class="sep"></span><button class="icon-btn" type="button" aria-label="X">${icon('xlogo')}</button></div>
    </div>
    <div class="actions">
      <button class="mix-btn" type="button" data-action="play-list" data-list="${key}">${icon('play')}Mix</button>
      <button class="icon-btn is-liked" type="button" aria-label="Ne plus suivre">${icon('heartFill')}</button>
      <button class="icon-btn" type="button" aria-label="Plus d'options">${icon('more')}</button>
    </div>
    <nav class="tabs"><a class="tab is-active" href="#/artiste/${a.id}">Discographie</a><a class="tab" href="#/artiste/${a.id}">Top titres</a><a class="tab" href="#/artiste/${a.id}">Artistes similaires</a><a class="tab" href="#/artiste/${a.id}">Playlists</a><a class="tab" href="#/artiste/${a.id}">Bio</a></nav>
    <div class="artist-cols">
      <section>
        ${sectionHead('Top titres', { more: `#/artiste/${a.id}` })}
        <div class="toptracks">${top.map((t, i) => `
          <div class="toptrack${isCur(t) ? ' is-current' : ''}" data-action="row-play" data-list="${key}" data-index="${i}" data-track-id="${t.id}">
            <div class="track__cover"><img loading="lazy" src="${t.album.md5 ? D.cover(t.album.md5, 56) : P.trackCover(t, 56)}" alt=""><span class="track__playov">${icon('play')}</span></div>
            <span class="track__title"><span>${i + 1}. ${esc(t.title)}</span>${explicit(t)}</span>
            <span class="track__btns">${micBtn()}${likeBtn(t, key, i)}${moreBtn(key, i)}</span>
          </div>`).join('')}</div>
      </section>
      <aside>
        <h2 class="side-list__title">Playlists ${icon('chevronRight')}</h2>
        <ul class="side-list">${a.playlists.slice(0, 3).map((p) => `
          <li><a href="#/playlist/${p.id}"><img loading="lazy" src="${D.playlistPicture(p, 250)}" alt=""></a>
            <a class="side-list__text" href="#/playlist/${p.id}"><b class="ellipsis">${esc(p.title)}</b><span>${fans(p.fans)}</span></a>
            <button class="icon-btn" type="button" aria-label="Ajouter aux favoris">${icon('heart')}</button></li>`).join('')}</ul>
      </aside>
    </div>
    <section class="section disco" data-carousel>
      ${sectionHead('Sorties', { arrows: true })}
      <div class="carousel"><div class="carousel__track">${a.albums.slice(0, 18).map((al) => `
        <div class="card"><div class="card__media"><img loading="lazy" src="${D.cover(al.md5, 500)}" alt=""></div>
          <p class="card__title ellipsis">${esc(al.title)}</p><p class="card__sub ellipsis">${esc(al.release ? new Date(al.release).toLocaleDateString('fr-FR') : '')}</p></div>`).join('')}</div></div>
    </section>
    ${a.related.length ? `<section class="section" data-carousel>
      ${sectionHead('Artistes similaires', { arrows: true })}
      <div class="carousel"><div class="carousel__track">${a.related.map(artistCard).join('')}</div></div>
    </section>` : ''}
  </div>`;
}

// ================= Recherche =================
export async function searchPage(q) {
  const r = await D.search(q);
  const tabs = ['Tout', 'Titres', 'Albums', 'Playlists', 'Artistes', 'Profils', 'Épisodes', 'Podcasts'];
  const head = `<nav class="search-tabs">${tabs.map((t, i) => `<a class="tab${i === 0 ? ' is-active' : ''}" href="#/recherche?q=${encodeURIComponent(q)}">${t}</a>`).join('')}</nav>`;
  if (!q.trim()) return `<div class="search-view">${head}</div>`;
  const nothing = !r.best && !r.tracks.length && !r.albums.length && !r.playlists.length;
  if (nothing) return `<div class="search-view">${head}<p class="search-empty">Aucun résultat pour « ${esc(q)} » dans les données préparées.</p></div>`;
  let best = '';
  if (r.best && r.best.artist) {
    const a = r.best.artist, al = r.best.album;
    const topKey = registerList(a.top);
    best = `<section class="search-section"><h2 class="section__title">Meilleur résultat</h2>
      <div class="best">
        <div class="best__artist">
          <a href="#/artiste/${a.id}"><img src="${D.picture(a.md5, 250)}" alt=""></a>
          <a class="best__name" href="#/artiste/${a.id}">${esc(a.name)}</a>
          <p class="best__fans">${fans(a.fans)}</p>
          <div class="best__btns"><button class="pill-btn pill-btn--accent" type="button" data-action="play-list" data-list="${topKey}">${icon('play')}Top titres</button><button class="pill-btn" type="button" data-action="play-list" data-list="${topKey}" data-shuffle="1">${icon('shuffle')}Mix artiste</button></div>
        </div>
        ${al ? `<div class="best__album"><img src="${D.cover(al.md5, 250)}" alt=""><b>${esc(al.title)}</b><span>${esc(al.artist || a.name)}</span>${al.release ? `<span>Sorti le ${esc(new Date(al.release).toLocaleDateString('fr-FR'))}</span>` : ''}${al.explicit ? '<span class="badge">EXPLICIT</span>' : ''}</div>` : ''}
      </div></section>`;
  }
  const tracks = r.tracks.slice(0, 10);
  return `<div class="search-view">${head}
    ${best}
    ${tracks.length ? `<section class="search-section"><div class="section__head"><h2 class="section__title">Titres</h2><button class="pill-btn" type="button">Voir tout</button></div>${trackTable(tracks, { added: false })}</section>` : ''}
    ${r.artists.length ? `<section class="search-section section" data-carousel>${sectionHead('Artistes', { arrows: true })}<div class="carousel"><div class="carousel__track">${r.artists.slice(0, 12).map(artistCard).join('')}</div></div></section>` : ''}
    ${r.albums.length ? `<section class="search-section section" data-carousel>${sectionHead('Albums', { arrows: true })}<div class="carousel"><div class="carousel__track">${r.albums.slice(0, 12).map((al) => `<div class="card"><div class="card__media"><img loading="lazy" src="${D.cover(al.md5, 500)}" alt=""></div><p class="card__title ellipsis">${esc(al.title)}</p><p class="card__sub ellipsis">${esc(al.artist || '')}</p></div>`).join('')}</div></div></section>` : ''}
    ${r.playlists.length ? `<section class="search-section section" data-carousel>${sectionHead('Playlists', { arrows: true })}<div class="carousel"><div class="carousel__track">${r.playlists.slice(0, 12).map(playlistCard).join('')}</div></div></section>` : ''}
  </div>`;
}

// ================= Bibliothèque =================
const genericIcon = {
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M11 7.5V13h4"/></svg>',
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17.5V6.5l10-2.5v11M9 10l10-2.5"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/></svg>',
  top: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 4 4 14h16zM12 10l-6 8h12z"/></svg>',
  heart: icon('heartFill'),
};
function localCard(p) {
  const n = p.tracks.length;
  return `<a class="card" href="#/playlist/${esc(p.id)}"><div class="card__media">${PL.mosaicHtml(p, 'card__mosaic', 250)}
      ${n ? `<button class="card__play" type="button" data-action="play-playlist" data-id="${esc(p.id)}" aria-label="Écouter ${esc(p.title)}">${icon('play')}</button>` : ''}</div>
    <p class="card__title ellipsis">${esc(p.title)}</p><p class="card__sub card__sub--2">${esc(p.collaborative ? 'Collaborative' : 'par toi')}</p><p class="card__sub">${n} titre${n > 1 ? 's' : ''}</p></a>`;
}
export async function library(tab) {
  const lib = await D.getLibrary();
  if (tab === 'albums') {
    return `<div class="lib">
      <div class="lib__head"><h1 class="lib__title">Albums</h1><span class="count">${lib.albums.length}</span></div>
      <div class="lib__tools lib__tools--top"><button class="sort-btn" type="button">${icon('sort')}Écoutés récemment</button><label class="filter-box filter-box--sm">${icon('search')}<input type="search" placeholder="Rechercher un album" aria-label="Rechercher un album"></label></div>
      <div class="lib-grid">${lib.albums.map((al) => `<div class="card"><div class="card__media"><img src="${D.cover(al.md5, 500)}" alt=""></div><p class="card__title ellipsis">${esc(al.title)}</p><p class="card__sub">${esc(al.artist)}</p><p class="card__sub">Sorti le 27/11/2026</p></div>`).join('')}</div>
    </div>`;
  }
  if (tab === 'artistes') {
    return `<div class="lib">
      <div class="lib__head"><h1 class="lib__title">Artistes</h1><span class="count">${lib.artists.length}</span><button class="pill-btn" type="button">${icon('plus')}Choisis tes artistes</button></div>
      <div class="lib__tools lib__tools--top"><button class="sort-btn" type="button">${icon('sort')}Écoutés récemment</button><label class="filter-box filter-box--sm">${icon('search')}<input type="search" placeholder="Rechercher un artiste" aria-label="Rechercher un artiste"></label></div>
      <div class="lib-grid lib-grid--artists">${lib.artists.map(artistCard).join('')}</div>
    </div>`;
  }
  if (tab === 'podcasts') {
    return `<div class="lib"><div class="lib__head"><h1 class="lib__title">Podcasts</h1><span class="count">0</span></div><p class="search-empty">Aucun podcast suivi pour l'instant.</p></div>`;
  }
  const locals = PL.playlistsApi.list();
  return `<div class="lib">
    <div class="lib__head"><h1 class="lib__title">Playlists</h1><span class="count">${lib.playlists.length + locals.length}</span><button class="pill-btn" type="button" data-action="create-playlist" aria-haspopup="menu" aria-expanded="false">${icon('plus')}Créer une playlist</button></div>
    <div class="chips"><button class="chip is-active" type="button">Toutes</button><button class="chip" type="button">Personnelles</button><button class="chip" type="button">Ajoutées</button><button class="chip" type="button">Autres</button></div>
    <div class="lib__tools"><button class="sort-btn" type="button">${icon('sort')}Écoutées récemment</button><label class="filter-box filter-box--sm">${icon('search')}<input type="search" placeholder="Rechercher une playlist" aria-label="Rechercher une playlist"></label></div>
    <div class="lib-grid">${locals.map(localCard).join('')}${lib.playlists.map((p) => {
      const href = p.generic ? (p.generic === 'heart' ? '#/coups-de-coeur' : '#/bibliotheque/playlists') : `#/playlist/${p.id}`;
      const media = p.generic ? `<div class="generic generic--${p.generic}">${genericIcon[p.generic]}</div>` : `<img src="${D.playlistPicture(p, 500)}" alt="">`;
      const sub = p.generic ? `<p class="card__sub">${esc(p.user)}</p>${p.generic === 'heart' ? `<p class="card__sub">${p.tracks} titres</p>` : ''}`
        : `<p class="card__sub card__sub--2">${esc(p.user)}</p><p class="card__sub">${p.tracks} titres - ${fans(p.fans)}</p>`;
      return `<a class="card" href="${href}"><div class="card__media">${media}</div><p class="card__title ellipsis">${esc(p.title)}</p>${sub}</a>`;
    }).join('')}</div>
  </div>`;
}

// ================= Explorer =================
// Formes abstraites dessinées pour la réplique (aucune copie d'illustration).
const tileArt = {
  podcasts: '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><rect width="100" height="100" fill="#000"/><path fill="#f0784f" d="M0 44h4c6 0 6 10 14 12s10-8 18-6 8 12 16 12 10-10 18-10 8 10 16 10 8-8 14-8v46H0z"/><path fill="#000" d="M0 72c10 0 12 8 22 8s14-10 24-10 14 10 24 10 16-8 30-8v6c-12 0-16 8-28 8s-14-8-26-8-14 8-24 8S8 78 0 78z"/></svg>',
  blindtest: '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><rect width="100" height="100" fill="#a8f6f1"/><ellipse cx="22" cy="50" rx="12" ry="47" fill="#000"/><ellipse cx="78" cy="50" rx="12" ry="47" fill="#000"/><rect x="4" y="38" width="92" height="24" fill="#000"/></svg>',
  concerts: '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><rect width="100" height="100" fill="#fafd7c"/><circle cx="50" cy="50" r="42" fill="#000"/></svg>',
  radios: '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><rect width="100" height="100" fill="#959a2e"/><ellipse cx="50" cy="16" rx="44" ry="15" fill="#000"/><ellipse cx="50" cy="84" rx="44" ry="15" fill="#000"/></svg>',
  galaxie: '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><rect width="100" height="100" fill="#a238ff"/><ellipse cx="50" cy="50" rx="62" ry="22" fill="none" stroke="#000" stroke-width="7" transform="rotate(-28 50 50)"/><ellipse cx="50" cy="50" rx="38" ry="17" fill="#000"/><circle cx="86" cy="16" r="5" fill="#000"/><circle cx="12" cy="86" r="4" fill="#000"/><circle cx="24" cy="18" r="2.5" fill="#000"/><circle cx="80" cy="82" r="2.5" fill="#000"/></svg>',
};
export async function explorer() {
  const ex = await D.getExplorer();
  const p = ex.discovery;
  const key = registerList(p.list);
  const tiles = [
    ['podcasts', 'Podcasts', 'Podcasts', '#/explorer'],
    ['blindtest', 'Blind Test', 'Music quizzes', '#/blind-test'],
    ['concerts', 'Concerts', 'Concerts', '#/explorer'],
    ['radios', 'Radios', 'Radios', '#/explorer'],
    ['galaxie', 'Galaxie', 'Galaxie', '#/galaxie'],
  ];
  return `<div class="explorer">
    <h1 class="page-title">Explorer</h1>
    <div class="tiles">${tiles.map(([k, name, label, href]) => `
      <a class="tile" href="${href}" data-tile="${k}"><div class="tile__art">${tileArt[k]}<span class="tile__name">${esc(name)}</span></div><p class="tile__label">${esc(label)}</p></a>`).join('')}</div>
    <section class="section">
      ${sectionHead('Fais de nouvelles découvertes', { sub: 'La sélection de nos experts musicaux', more: `#/playlist/${p.id}` })}
      <div class="discovery">
        <a class="disc-card" href="#/playlist/${p.id}">
          <div class="disc-card__text"><p class="disc-card__title">${esc(p.title)}</p><p class="disc-card__meta">${p.tracks} titres - ${num(p.fans)} fans</p>
            <button class="disc-card__play" type="button" data-action="play-list" data-list="${key}" aria-label="Écouter ${esc(p.title)}">${icon('play')}</button></div>
          <img src="${D.playlistPicture(p, 500)}" alt="">
        </a>
        <div class="numbered"><p class="numbered__label">Titres</p><ol>${p.list.slice(0, 5).map((t, i) => `
          <li><span class="num">${String(i + 1).padStart(2, '0')}.</span><button type="button" data-action="play-track" data-list="${key}" data-index="${i}">${esc(t.title)}</button><span class="by">par ${esc(t.artist.name)}</span></li>`).join('')}</ol></div>
      </div>
    </section>
  </div>`;
}

// ================= Blind tests =================
const sticker = (color, cls) => `<svg class="sticker ${cls}" viewBox="0 0 40 40"><rect x="3" y="5" width="34" height="30" rx="9" fill="${color}" stroke="#000" stroke-width="2.4"/><path d="M15 16.5a5 5 0 1 1 7.4 4.4c-1.4.8-2.4 1.6-2.4 3.2" fill="none" stroke="#000" stroke-width="3" stroke-linecap="round"/><circle cx="20" cy="28.5" r="1.9" fill="#000"/></svg>`;
export async function blindTest() {
  const quizzes = [
    ['blue', 'Movies & TV Hits', ['#6ee7a0', '#f080e8', '#f0784f', null]],
    ['yellow', '10s Hits', [null, '#f0784f', '#b9b4ff', '#f080e8']],
    ['cyan', 'Classiques du rock', [null, '#a238ff', '#fafd7c', null], true],
    ['yellow', '00s Hits', ['#3a48f0', '#f080e8', '#f0784f', null]],
    ['blue', 'Hip Hop Hits', [null, '#f0784f', '#6ee7a0', '#f080e8']],
    ['yellow', '90s Hits', [null, '#f080e8', '#a8f6f1', null]],
    ['cyan', '00s Rap', ['#fafd7c', '#f080e8', '#f0784f', null]],
    ['yellow', '80s Hits', [null, '#f0784f', '#b9b4ff', '#f080e8']],
    ['blue', "Today's Hits", ['#6ee7a0', '#f080e8', '#f0784f', null]],
    ['yellow', '70s Hits', ['#a8f6f1', '#f0784f', null, '#a238ff']],
  ];
  const tile = ([color, name, st, small], href = '#/blind-test', extra = '') => `
    <a class="quiz quiz--${color}" href="${href}" ${extra}>
      ${st[0] ? sticker(st[0], 'sticker--a') : ''}${st[1] ? sticker(st[1], 'sticker--b') : ''}${st[2] ? sticker(st[2], 'sticker--c') : ''}${st[3] ? sticker(st[3], 'sticker--d') : ''}
      <span class="quiz__name${small ? ' quiz__name--sm' : ''}">${esc(name)}</span>
    </a>`;
  return `<div class="blindtest">
    <h1 class="page-title">Blind tests</h1>
    <h2 class="bt-head">Plus de fun sur grand écran</h2>
    <div class="bt-banner">
      <span class="bt-banner__tag">Multijoueur</span>
      <p class="bt-banner__text">Pour plus de fun entre ami·es</p>
      <svg viewBox="0 0 330 295" aria-hidden="true"><rect x="96" y="56" width="260" height="190" rx="16" fill="#7b4dff"/><circle cx="226" cy="100" r="22" fill="none" stroke="#000" stroke-width="5"/><path d="M226 78a22 22 0 0 1 22 22" fill="none" stroke="#fff" stroke-width="5"/><g fill="#000"><circle cx="160" cy="160" r="12"/><circle cx="206" cy="160" r="12"/><circle cx="252" cy="160" r="12"/><circle cx="298" cy="160" r="12"/></g><ellipse cx="108" cy="200" rx="58" ry="74" fill="#fafd7c"/><ellipse cx="90" cy="230" rx="40" ry="50" fill="#a8f6f1"/><path d="M50 40l6 14 14 6-14 6-6 14-6-14-14-6 14-6z" fill="#fff"/><ellipse cx="240" cy="270" rx="120" ry="16" fill="#6d0ad1"/></svg>
    </div>
    <div class="bt-scores">${icon('trophy') || '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"><path d="M20 8h24v18a12 12 0 0 1-24 0zM20 14H10v6a10 10 0 0 0 10 10M44 14h10v6a10 10 0 0 1-10 10M32 38v10M22 56h20v-8H22z"/></svg>'}<div><b>Scores &amp; classements</b><span>Suis ton évolution aux blind tests</span></div></div>
    <section class="section">
      <h2 class="section__title">Choisis un blind test</h2>
      <p class="section__sub">Commence à jouer avec ces suggestions</p>
      <div class="bt-grid">
        ${tile(['brand', 'Pourquoi ce son ?', ['#fafd7c', '#a8f6f1', '#f0784f', '#f080e8']], '#/jeu', 'data-tile="jeu"')}
        ${quizzes.map((q) => tile(q)).join('')}
      </div>
    </section>
  </div>`;
}

// ================= Emplacements de nos fonctions =================
export function lotPage(title) {
  return `<div class="lot-page"><h1 class="sr-only">${esc(title)}</h1><div id="lot-root" data-lot="${esc(title)}"></div></div>`;
}

export function notFound(msg = 'Page introuvable') {
  return `<div class="lib"><h1 class="lib__title">${esc(msg)}</h1><p class="search-empty"><a href="#/accueil">Revenir à l'accueil</a></p></div>`;
}

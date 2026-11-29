// La soirée dans la réplique Deezer (#/soiree) : la maquette 6 « L'alchimie » (kickoff/maquettes/remotion, Demo6.tsx),
// reprise à l'identique et jouée en vrai, en groupe. Chaque pote, à son tour, cherche un son (il arrive sur l'étagère
// avec sa pastille) et glisse sa pochette dans le creuset ; la case « − moins » retire un son ; un mot fait pencher.
// Le mélange (POST /room/api/alchemy) remplit la vraie file du socle.
//
// La scène est dessinée sur la toile de la vidéo (1920 × 980 sous sa barre du haut, mêmes positions et tailles que
// Demo6), puis mise à l'échelle dans la zone de page du socle.
import {colors, genreColors} from '/room/brand/kit/tokens.js';
import {levelsFake} from '/room/brand/kit/beat.js';
import {loadWords, FALLBACK_WORDS} from '/room/mix-client.js';

const STORE_KEY = 'deezer-soiree-alchimie-v2';
// La toile de Demo6 (1920 de large, sans sa barre du haut de 100 px), réduite à sa partie gauche : le panneau de
// playlist vit à part, en vraies tailles CSS, pour rester lisible sur un portable.
const W = 1000, X0 = 60, H_MIN = 1040; // fenêtre visible de la toile : x de 60 à 1060
const CX = 560; // le centre du creuset (Demo6 : 560, 578), CY et la rangée du bas se calent sur la hauteur
const SHELF_SLOTS = 7;
const MAX_SEEDS = 8;
const MAX_FRIENDS = 12;
const SIZE = 6;
const BASE_SIZE = 4; // sur une playlist existante, le mélange ajoute quelques titres sans noyer le voyage
const RED = '#FF3D3D';
const FRIEND_COLORS = [
  colors.orange, colors.teal, genreColors.Pop, genreColors.Dance, genreColors.Afro, genreColors.Rock,
  colors.acid, genreColors.Latino, genreColors.Jazz, genreColors.Reggae, genreColors.Alternative, colors.purple300,
];
const DEFAULT_FRIENDS = [
  {id: 'moi', name: 'Moi', color: FRIEND_COLORS[0]},
  {id: 'bia', name: 'Bia', color: FRIEND_COLORS[1]},
  {id: 'caio', name: 'Caio', color: FRIEND_COLORS[2]},
];
const SVG = 'http://www.w3.org/2000/svg';

/** Petit constructeur d'éléments : jamais de HTML injecté, jamais d'attribut style (CSP). */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'vars') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && !key.includes('-')) el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) if (child != null && child !== false) el.append(child);
  return el;
}
function s(tag, attrs = {}) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}
// Téléphone (sous 760 px, demande de Nicolas du 29 nov.) : une seule colonne qui défile. Décidé au montage ;
// au-dessus, l'affichage ordinateur reste exactement le même.
const isPhone = () => matchMedia('(max-width: 760px)').matches;
const CROP = 80; // sur téléphone, le haut de la toile (où se posait l'en-tête) est coupé : l'en-tête passe au-dessus
const place = (el, x, y) => { el.style.setProperty('left', `${x}px`); el.style.setProperty('top', `${y}px`); return el; };

const emptyState = () => ({
  friends: DEFAULT_FRIENDS.map((f) => ({...f})), turn: 'moi',
  shelf: [], // {track, memberId (null = suggestion), taken}
  seeds: [], minus: [], words: [], // seeds/minus : {track, memberId} ; words : {word, label, memberId, pending?, refined?}
  result: null, // AlchemyResponse
  collected: [], // playlist invitée : les titres de TOUS les mélanges de la soirée, dans l'ordre d'arrivée (sans doublon)
});
function loadState(key = STORE_KEY) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (saved && Array.isArray(saved.friends) && saved.friends.length && Array.isArray(saved.seeds)) {
      const st = {...emptyState(), ...saved};
      for (const k of ['shelf', 'minus', 'words', 'collected']) if (!Array.isArray(st[k])) st[k] = [];
      st.words = st.words.filter((w) => w && !w.pending && typeof w.word === 'string'); // un mot resté « en cours » ne revient pas
      return st;
    }
  } catch { /* stockage indisponible ou abîmé : on repart à zéro */ }
  return emptyState();
}

const coverOf = (md5) => (md5 ? `https://cdn-images.dzcdn.net/images/cover/${md5}/500x500-000000-80-0-0.jpg` : '');
/** Un titre de l'API publique ou de l'accueil du socle, dans la forme de la salle. */
function fromApi(t) {
  if (!t?.id || !t.artist) return null;
  return {
    id: t.id, title: t.title_short || t.title, artist: {id: t.artist.id, name: t.artist.name}, preview: t.preview || '',
    album: {id: t.album?.id, title: t.album?.title || '', cover: t.album?.cover_big || t.album?.cover || coverOf(t.album?.md5)}, duration: t.duration,
  };
}
/** Un titre d'une playlist du socle (album.md5, coverUrl) dans la forme de la salle (album.cover). */
function fromSocle(t) {
  if (!t?.id) return null;
  return {
    id: t.id, title: t.title || '', artist: {id: t.artist?.id ?? 0, name: t.artist?.name || ''}, preview: t.preview || '',
    album: {id: t.album?.id ?? 0, title: t.album?.title || '', cover: t.coverUrl || t.album?.cover || coverOf(t.album?.md5)}, duration: t.duration || 0,
  };
}
/** Un titre de la salle dans la forme du socle (album.md5). */
function toDz(track) {
  const md5 = /\/cover\/([0-9a-f]{32})\//.exec(track.album?.cover || '')?.[1] || '';
  return {
    id: track.id, title: track.title, artist: {id: track.artist.id, name: track.artist.name}, preview: track.preview,
    album: {id: track.album?.id, title: track.album?.title || '', md5, cover: track.album?.cover || ''}, duration: track.duration,
    ...(track.album?.cover ? {coverUrl: track.album.cover} : {}),
  };
}
const fmtDur = (sec) => (Number.isFinite(sec) && sec > 0 ? `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}` : '');

/** Le jeton Deezer de l'équipe passe au serveur, qui appelle trackMix lui-même ; la page n'en garde rien. */
async function shareTeamToken() {
  try {
    const session = await fetch('/api/session', {credentials: 'same-origin'}).then((r) => (r.ok ? r.json() : null));
    if (!session?.authenticated) return 'anonymous';
    const tokenResponse = await fetch('/api/token', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: '{}'});
    if (!tokenResponse.ok) return 'anonymous';
    const handed = await fetch('/room/api/team-token', {
      method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({access_token: (await tokenResponse.json()).access_token}),
    });
    await handed.arrayBuffer().catch(() => {});
    return handed.ok ? 'server' : 'anonymous';
  } catch { return 'anonymous'; }
}
// Préchauffage : un seul appel à la fois, réponse lue, doublons ignorés. Cinq appels lancés d'un coup et jamais lus
// occupaient les connexions du navigateur (6 par hôte) : le POST du mélange restait en file (vitrine, 28 nov.).

const warmQueue = [];
const warmSeen = new Set();
let warming = false;
function warm(trackId) {
  if (warmSeen.has(trackId)) return;
  warmSeen.add(trackId);
  warmQueue.push(trackId);
  if (warming) return;
  warming = true;
  (async () => {
    while (warmQueue.length) {
      const id = warmQueue.shift();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3000);
      try {
        const r = await fetch('/room/api/alchemy/warm', {method: 'POST', credentials: 'same-origin', signal: ctrl.signal, headers: {'Content-Type': 'application/json'}, body: JSON.stringify({trackId: id})});
        await r.arrayBuffer();
      } catch { warmSeen.delete(id); /* le prochain geste retentera */ }
      clearTimeout(timer);
    }
    warming = false;
  })();
}

export function mount(root, dz) {
  const img = (url) => (url ? dz.data.img(url) : '');
  // « Inviter des amis » depuis une playlist (#/soiree?playlist=<id>) : la soirée enrichit cette playlist au lieu d'en
  // créer une. Son état est rangé à part, la soirée seule ne change pas.
  const baseId = new URLSearchParams(location.hash.split('?')[1] || '').get('playlist');
  // Une playlist locale (local-n) se lit tout de suite ; une playlist Deezer (id numérique, accueil ou barre latérale)
  // arrive plus tard par l'API (loadRemoteBase). Tant qu'elle n'est pas là, ou si elle ne vient pas, la soirée marche
  // comme une soirée seule, sans en-tête ni message.
  let basePl = baseId ? dz.playlists?.get?.(baseId) ?? null : null;
  let baseTracks = basePl ? (basePl.tracks || []).map(fromSocle).filter(Boolean) : [];
  // « Coups de cœur » arrive en `favorites` ; tout autre identifiant inconnu donne une soirée simple.
  const remoteId = !basePl && (/^\d+$/.test(baseId || '') || baseId === 'favorites') ? baseId : null;
  // Une playlist locale porte sa date de création dans la clé : un « local-1 » recréé ne reprend pas l'ancienne soirée.
  const storeKey = basePl || remoteId ? `${STORE_KEY}:${baseId}${basePl?.created ? `:${basePl.created}` : ''}` : STORE_KEY;
  let state = loadState(storeKey);
  // L'état vit le temps de la page (sessionStorage) : on peut quitter la soirée et y revenir, mais un nouvel onglet
  // repart de zéro (contre-visite du 29 nov. : une soirée neuve montrait des sons d'une autre séance).
  const save = () => { try { sessionStorage.setItem(storeKey, JSON.stringify(state)); } catch { /* navigation privée */ } };
  const cleanups = [];
  let destroyed = false;
  const PHONE = isPhone();

  const styled = [];
  for (const href of ['/room/brand/kit/fonts.css', '/room/socle.css']) {
    const link = h('link', {rel: 'stylesheet', href});
    styled.push(new Promise((done) => { link.addEventListener('load', done); link.addEventListener('error', done); }));
    document.head.append(link);
    cleanups.push(() => link.remove());
  }

  // ---- La toile ----
  const stage = h('div', {class: 'al-stage'});
  const page = h('div', {class: 'sx-page al-page'}, stage);
  // La soirée reste invisible tant que sa feuille de style n'est pas là (1,5 s au plus) : sans elle, la page se
  // dessinait sans style puis sautait en place (décalage mesuré à 0,56 sur la vitrine, revue du socle).
  page.style.setProperty('visibility', 'hidden');
  root.replaceChildren(page);
  Promise.race([Promise.all(styled), new Promise((done) => setTimeout(done, 1500))]).then(() => {
    if (destroyed) return;
    fit();
    page.style.removeProperty('visibility');
  });

  // Étagère « Récemment écoutés » et son en-tête discret : le tour, la recherche.
  const shelfLabel = place(h('div', {class: 'al-shelf-label'}, 'Récemment écoutés'), 90, 28);
  const friendsBox = h('div', {class: 'al-friends'});
  const input = h('input', {class: 'al-search', type: 'text', maxLength: 80, autocomplete: 'off', spellcheck: false, 'aria-label': 'Cherche un son'});
  const menu = h('div', {class: 'al-menu', hidden: true});
  const head = place(h('div', {class: 'al-head'}, friendsBox, input, menu), 380, 20);
  /** L'en-tête suit le titre de l'étagère, dont la taille a un plancher aux petites tailles. */
  function placeHead() {
    // Petit écran (vidéoprojecteur 1024) : le titre de l'étagère cède sa place au tour et à la recherche.
    shelfLabel.hidden = PHONE || INV > 2;
    if (PHONE) return; // l'en-tête est dans le flux de la page, au-dessus de la toile
    const left = shelfLabel.hidden ? 90 : 90 + shelfLabel.offsetWidth + 28;
    // Le cercle du tour (28 px à l'écran, agrandi de 12 %) ne doit pas passer sous la barre du haut.
    place(head, left, Math.max(28 + shelfLabel.offsetHeight / 2 - 20, Math.round(16 * INV - 12)));
    head.style.setProperty('width', `${Math.max(360, 1050 - left)}px`);
  }
  const shelf = h('div', {class: 'al-shelf'});

  // Le creuset (SVG : cercle en pointillés, anneau de barres, flèche du « moins »)
  let CY = 530, MS = [190, 910], HC = H_MIN, INV = 1, RH = 44; // INV = 1 / échelle, RH = hauteur de la recette
  const svg = s('svg', {class: 'al-svg', width: W, height: H_MIN, 'aria-hidden': 'true'});
  const dashed = s('circle', {cx: CX, cy: CY, r: 250, fill: 'none', stroke: 'rgba(255,255,255,0.12)', 'stroke-width': 2, 'stroke-dasharray': '4 10'});
  const barsG = s('g');
  const BARS = 48;
  const barEls = Array.from({length: BARS}, (_, k) => {
    const l = s('line', {stroke: k % 2 ? colors.purple : colors.purple300, 'stroke-width': 7, 'stroke-linecap': 'round', opacity: 0.9});
    barsG.append(l);
    return l;
  });
  const plusSign = s('text', {x: CX, y: CY + 6, 'text-anchor': 'middle', class: 'al-plus'});
  plusSign.textContent = '+';
  const arrow = s('path', {stroke: RED, 'stroke-width': 3, 'stroke-dasharray': '6 8', fill: 'none', opacity: 0.8});
  svg.append(barsG, plusSign, arrow); // le cercle en pointillés (« dashed ») n'est plus posé : revue UI du 28 nov.

  const slots = [h('div', {class: 'al-slot'}), h('div', {class: 'al-slot'})];
  const slotCover = h('img', {class: 'al-slot-cover', alt: '', draggable: false, hidden: true});
  const disc = h('div', {class: 'al-disc'});
  const crucibleZone = h('div', {class: 'al-zone'});
  const glow = h('div', {class: 'al-glow'}); // halo violet du survol
  const wordTags = h('div', {class: 'al-wordtags'});
  const recipe = h('div', {class: 'al-recipe'});
  const minusLabel = h('span', {class: 'al-minus__label'}, '− moins');
  const minusBox = h('div', {class: 'al-minus'}, minusLabel);
  const minusItem = h('div', {class: 'al-minus-item', hidden: true});
  const wordInput = h('input', {class: 'al-word__input', type: 'text', maxLength: 40, autocomplete: 'off', spellcheck: false, 'aria-label': 'Ajoute un mot'});
  const wordField = h('label', {class: 'al-word'}, h('span', {class: 'al-word__plus'}, '+'), wordInput);
  const wordMsg = h('p', {class: 'al-word__msg', role: 'status'});

  // Le panneau « Ton mélange » (Playlist.tsx)
  const panelSub = h('div', {class: 'al-panel__sub'});
  const panelTitle = h('div', {class: 'al-panel__title'});
  const rowsBox = h('div', {class: 'al-rows'});
  const summary = h('p', {class: 'al-summary'});
  const reset = h('button', {type: 'button', class: 'al-reset'}, 'Nouvelle soirée');
  const saveBtn = h('button', {type: 'button', class: 'al-save is-idle', tabIndex: -1}, 'Enregistrer la playlist');
  // Playlist invitée (« Inviter des amis ») : UNE ligne d'en-tête (pochette, titre, nombre de titres) ; la liste dessous
  // ne montre que ce que la soirée y ajoute (Nicolas, 29 nov. : « faut pas que ce soit rempli pour qu'on voie les mix
  // qui s'ajoutent »).
  const baseCount = h('span', {class: 'al-basehead__count'});
  const baseHead = h('div', {class: 'al-basehead', hidden: true}, h('img', {class: 'al-basehead__img', alt: ''}),
    h('span', {class: 'al-basehead__text'}, h('span', {class: 'al-basehead__title'}), baseCount));
  const panel = h('aside', {class: 'al-panel', 'aria-label': 'Playlist collaborative'}, panelSub, panelTitle, baseHead, h('div', {class: 'al-rows-wrap'}, rowsBox), h('div', {class: 'al-panel__foot'}, saveBtn, reset), summary);

  stage.append(glow, svg, shelfLabel, shelf, slots[0], slots[1], disc, slotCover, crucibleZone, wordTags, recipe, minusBox, minusItem, wordField, wordMsg, head);
  page.append(panel);
  let stageBox = null;
  if (PHONE) {
    // Une colonne : l'en-tête (tour, recherche) en vraie taille, la toile à la largeur de l'écran, puis le panneau.
    page.classList.add('is-phone');
    head.style.removeProperty('left'); head.style.removeProperty('top');
    stageBox = h('div', {class: 'al-stagebox'});
    page.insertBefore(stageBox, stage);
    stageBox.append(stage);
    page.insertBefore(head, stageBox);
  }

  /** Répartit la hauteur de la toile : l'étagère en haut, la rangée « moins / mot » calée en bas, le creuset et sa
   *  recette centrés entre les deux, avec une marge nette sous les libellés de l'étagère. */
  /** Petit écran : l'en-tête (cercles du tour agrandis) prend plus de hauteur, l'étagère descend d'autant. */
  function shelfDy() { return INV > 2 ? 18 : 0; }
  function layout(hc) {
    HC = hc;
    MS = [190, HC - 110];
    // Les libellés « SUGGESTION » ont un plancher de 10 px à l'écran : leur hauteur sur la toile grandit aux petites tailles.
    const shelfEnd = 214 + shelfDy() + Math.max(14, 10 * INV) * 1.3;
    const top = shelfEnd + 40; // haut du cercle en pointillés
    const bottom = MS[1] - 80; // bas de la recette, au-dessus de la case moins et du champ mot
    const blockH = 250 + 262 + RH; // du haut du cercle au bas de la recette
    CY = Math.round(Math.max(top + 250, Math.min(bottom - 262 - RH, (top + bottom - blockH) / 2 + 250)));
    stage.style.setProperty('height', `${HC}px`);
    stage.style.setProperty('--cy', `${CY}px`);
    svg.setAttribute('height', String(HC));
    svg.setAttribute('viewBox', `0 0 ${W} ${HC}`);
    dashed.setAttribute('cy', String(CY));
    plusSign.setAttribute('y', String(CY + 6));
    arrow.setAttribute('d', `M${MS[0] + 70} ${MS[1] - 40} Q ${CX - 260} ${CY + 210} ${CX - 150} ${CY + 130}`);
    place(slots[0], CX - 140 - 95, CY - 95); place(slots[1], CX + 140 - 95, CY - 95);
    place(slotCover, CX - 140 - 90, CY - 90);
    place(disc, CX - 180, CY - 180);
    place(crucibleZone, CX - 250, CY - 250);
    place(glow, CX - 300, CY - 300);
    place(recipe, CX - 340, CY + 262);
    place(minusBox, MS[0] - 70, MS[1] - 70);
    place(minusItem, MS[0] - 66, MS[1] - 66);
    place(wordField, 330, MS[1] - 36);
    place(wordMsg, 356, PHONE ? MS[1] - 36 + (wordField.offsetHeight || 72) + 4 : MS[1] + 36);
  }
  layout(H_MIN);

  // La toile garde les proportions de la vidéo : un seul facteur d'échelle, calculé sur la zone de page
  // (entre la barre du haut et le lecteur du socle), collée en haut, centrée en largeur. Rien ne défile.
  let ready = false; // le premier rendu a eu lieu
  function fitPhone() {
    const parent = page.offsetParent;
    if (!parent) return;
    const top = Math.max(0, root.parentElement.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop);
    page.style.setProperty('--sx-top', `${top}px`);
    const w = stageBox.clientWidth;
    if (w < 200) return;
    const k = w / W;
    const inv = 1 / k;
    if (Math.abs(inv - INV) > 0.001) { INV = inv; stage.style.setProperty('--inv', inv.toFixed(4)); placeHead(); }
    if (H_MIN !== HC || ready) { layout(H_MIN); if (ready) renderPot(); }
    stageBox.style.setProperty('height', `${Math.round((HC - CROP) * k)}px`);
    stage.style.setProperty('transform', `translate(${(-X0 * k).toFixed(1)}px, ${(-CROP * k).toFixed(1)}px) scale(${k.toFixed(4)})`);
  }

  function fit() {
    if (PHONE) return fitPhone();
    const parent = page.offsetParent;
    if (!parent) return;
    const top = Math.max(0, root.parentElement.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop);
    page.style.setProperty('--sx-top', `${top}px`);
    const pageW = parent.clientWidth, hgt = parent.clientHeight - top;
    if (pageW <= 0 || hgt <= 0) return;
    const w = Math.min(pageW - panel.offsetWidth - 40, panel.offsetLeft - 20); // la place à gauche du panneau
    if (w < 200) return; // feuille de style pas encore chargée
    const k = Math.min(w / W, hgt / H_MIN);
    const hc = Math.round(hgt / k);
    const inv = 1 / k;
    if (Math.abs(inv - INV) > 0.001) {
      INV = inv;
      stage.style.setProperty('--inv', inv.toFixed(4)); // planchers de lisibilité : calc(12px * var(--inv)) = 12 px à l'écran
      placeHead();
    }
    if (hc !== HC || ready) { layout(hc); if (ready) renderPot(); }
    stage.style.setProperty('transform', `translate(${(Math.max(0, (w - W * k) / 2) - X0 * k).toFixed(1)}px, 0px) scale(${k.toFixed(4)})`);
  }
  fit();
  requestAnimationFrame(fit);
  window.addEventListener('resize', fit);
  const observer = new ResizeObserver(() => fit());
  observer.observe(document.documentElement);
  if (page.offsetParent) observer.observe(page.offsetParent);
  observer.observe(panel); // le panneau prend sa largeur quand socle.css arrive
  cleanups.push(() => { window.removeEventListener('resize', fit); observer.disconnect(); });

  // ---- L'animation : pointillés qui tournent, disque qui tourne doucement, barres qui battent pendant la lecture ----
  // Le lecteur du socle ne donne pas ses échantillons : rythme régulier du kit (levelsFake), comme le conseille beat.js.
  const fake = levelsFake(118);
  let raf = 0;
  let rot = 0;
  let last = performance.now();
  let hover = 0;
  function frame(t) {
    hover += (hoverTarget - hover) * 0.14; // survol du creuset, lissé
    rot += ((t - last) / 1000) * 18 * (1 + 3 * hover); // Demo6 : 0,6° par image ; le survol accélère
    last = t;
    dashed.setAttribute('transform', `rotate(${rot.toFixed(2)} ${CX} ${CY})`);
    dashed.setAttribute('r', (250 + 12 * hover).toFixed(1));
    dashed.setAttribute('stroke', `rgba(255,255,255,${(0.12 + 0.4 * hover).toFixed(2)})`);
    const fused = state.seeds.length >= 2 || (ghostTrack && state.seeds.length >= 1);
    const playing = fused && dz.isPlaying();
    const bins = playing ? fake(t, 6) : [0, 0, 0, 0, 0, 0];
    const amp = playing ? bins.reduce((a, b) => a + b, 0) / 6 : 0;
    for (let k = 0; k < BARS; k += 1) {
      const ang = (k / BARS) * Math.PI * 2 + rot * 0.01;
      const v = (bins[k % 6] ?? 0) * 0.85;
      const r0 = 196 + 18 * hover, r1 = r0 + 10 + 46 * v + 22 * hover; // l'anneau s'ouvre pour aspirer
      barEls[k].setAttribute('x1', (CX + Math.cos(ang) * r0).toFixed(1)); barEls[k].setAttribute('y1', (CY + Math.sin(ang) * r0).toFixed(1));
      barEls[k].setAttribute('x2', (CX + Math.cos(ang) * r1).toFixed(1)); barEls[k].setAttribute('y2', (CY + Math.sin(ang) * r1).toFixed(1));
    }
    disc.style.setProperty('transform', `scale(${(1 + 0.04 * amp + 0.06 * hover).toFixed(3)}) rotate(${(rot * 0.3).toFixed(2)}deg)`);
    disc.style.setProperty('box-shadow', `0 0 ${(60 + 40 * amp + 70 * hover).toFixed(0)}px rgba(162,56,255,${(0.55 + 0.35 * hover).toFixed(2)})`);
    glow.style.setProperty('opacity', hover.toFixed(3));
    for (const sl of slots) sl.style.setProperty('transform', `scale(${(1 + 0.05 * hover).toFixed(3)})`);
    arrow.setAttribute('stroke-dashoffset', String(-(t / 33) % 1000));
    for (const eq of rowsBox.querySelectorAll('.al-eq i')) eq.style.setProperty('--h', String(Math.min(1, 0.22 + (bins[[...eq.parentNode.children].indexOf(eq)] ?? 0) * 1.2)));
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  cleanups.push(() => cancelAnimationFrame(raf));

  // ---- Le tour et les potes ----
  const friendById = (id) => state.friends.find((f) => f.id === id);
  const turnFriend = () => friendById(state.turn) || state.friends[0];
  let naming = false;
  function passTurn() {
    const i = state.friends.findIndex((f) => f.id === turnFriend().id);
    state.turn = state.friends[(i + 1) % state.friends.length].id;
  }
  function renderFriends() {
    const current = turnFriend();
    friendsBox.replaceChildren(
      ...state.friends.map((f) => h('button', {
        type: 'button', class: `al-friend${f.id === current.id && !naming ? ' is-turn' : ''}`, vars: {'--friend': f.color}, title: f.name,
        'aria-label': `Donner le tour à ${f.name}`, onclick: () => { naming = false; state.turn = f.id; save(); renderFriends(); input.focus(); },
      }, f.name.charAt(0).toUpperCase())),
      state.friends.length < MAX_FRIENDS ? h('button', {type: 'button', class: 'al-friend al-friend--add', title: 'Ajouter un pote', 'aria-label': 'Ajouter un pote', onclick: () => { naming = true; input.value = ''; renderFriends(); input.focus(); }}, '+') : null,
    );
    input.placeholder = naming ? 'Prénom du nouveau pote, puis Entrée' : (current.id === 'moi' ? 'À toi de chercher un son' : `À ${current.name} de chercher un son`);
    head.style.setProperty('--friend', current.color);
  }
  function addFriend(raw) {
    const name = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!name) return;
    const existing = state.friends.find((f) => f.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'));
    if (existing) state.turn = existing.id;
    else if (state.friends.length < MAX_FRIENDS) {
      const used = new Set(state.friends.map((f) => f.color));
      const friend = {id: `p-${Date.now().toString(36)}`, name, color: FRIEND_COLORS.find((c) => !used.has(c)) || colors.purple300};
      state.friends.push(friend);
      state.turn = friend.id;
    }
    naming = false;
    input.value = '';
    save();
    renderFriends();
  }

  // ---- La recherche : un menu léger sous l'en-tête ; choisir un résultat le pose sur l'étagère ----
  let results = [];
  let menuMessage = '';
  let searchTimer = 0;
  let searchVersion = 0;
  let searchController = null;
  function renderMenu() {
    const q = input.value.trim();
    if (naming || !q || document.activeElement !== input) { menu.hidden = true; return; }
    menu.hidden = false;
    menu.replaceChildren(...(results.length ? results.slice(0, 6).map((t) => h('button', {
      type: 'button', class: 'al-menu__row', onpointerdown: (e) => e.preventDefault(), onclick: () => toShelf(t),
    }, h('img', {src: img(t.album?.cover), alt: ''}), h('span', {class: 'al-menu__text'}, h('b', {}, t.title), h('span', {}, t.artist?.name || ''))))
      : [h('p', {class: 'al-menu__msg'}, menuMessage || 'Je cherche…')]));
  }
  async function search(q) {
    const version = ++searchVersion;
    searchController?.abort();
    if (!q) { results = []; renderMenu(); return; }
    const controller = new AbortController();
    searchController = controller;
    try {
      const response = await fetch(`/room/api/search?q=${encodeURIComponent(q.slice(0, 80))}`, {signal: controller.signal, credentials: 'same-origin'});
      const data = await response.json().catch(() => ({}));
      if (version !== searchVersion || destroyed) return;
      results = response.ok && Array.isArray(data.tracks) ? data.tracks : [];
      menuMessage = response.ok ? (results.length ? '' : `Aucun titre pour « ${q} ».`) : (data.error || 'La recherche n’a pas abouti.');
    } catch (error) {
      if (error?.name === 'AbortError' || version !== searchVersion) return;
      results = [];
      menuMessage = 'La recherche n’a pas abouti.';
    }
    renderMenu();
  }
  input.addEventListener('input', () => {
    if (naming) return;
    clearTimeout(searchTimer);
    results = [];
    menuMessage = '';
    renderMenu();
    const q = input.value.trim();
    searchTimer = setTimeout(() => search(q), 250);
  });
  input.addEventListener('focus', renderMenu);
  input.addEventListener('blur', () => { menu.hidden = true; });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { naming = false; input.value = ''; renderFriends(); renderMenu(); input.blur(); return; }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (naming) addFriend(input.value);
    else if (results[0]) toShelf(results[0]);
  });

  const inPot = (id) => state.seeds.some((x) => x.track.id === id) || state.minus.some((x) => x.track.id === id);
  /** Le son cherché arrive sur l'étagère avec la pastille du pote : il prend la place d'une suggestion, sinon une place vide. */
  function toShelf(track) {
    const owner = turnFriend().id;
    clearTimeout(searchTimer);
    searchVersion += 1;
    input.value = '';
    results = [];
    menu.hidden = true;
    input.blur();
    const same = (x) => x.track.id === track.id || (x.track.artist.id === track.artist.id && x.track.title.toLowerCase() === track.title.toLowerCase());
    const there = state.shelf.find(same);
    if (there && !there.taken && !inPot(there.track.id)) { there.memberId = there.memberId || owner; warm(there.track.id); }
    else {
      const slot = {track, memberId: owner, taken: false};
      let i = state.shelf.length < SHELF_SLOTS ? -1 : state.shelf.findIndex((x) => !x.memberId && !x.taken);
      if (i < 0 && state.shelf.length >= SHELF_SLOTS) i = state.shelf.findIndex((x) => x.taken);
      if (i < 0 && state.shelf.length >= SHELF_SLOTS) i = 0;
      if (i < 0) state.shelf.push(slot); else state.shelf[i] = slot;
      warm(track.id);
    }
    save();
    renderShelf();
  }

  function renderShelf() {
    shelf.replaceChildren(...state.shelf.map((slot, i) => {
      const x = 150 + i * 140 - 58, y = 150 - 58 + shelfDy();
      if (slot.taken || inPot(slot.track.id)) return place(h('div', {class: 'al-shelf-slot is-empty'}), x, y);
      const owner = slot.memberId ? friendById(slot.memberId) : null;
      const cover = h('img', {class: 'al-shelf-img', src: img(slot.track.album?.cover), alt: '', draggable: false});
      const el = place(h('div', {class: 'al-shelf-slot', title: `${slot.track.title} · ${slot.track.artist?.name || ''}`},
        cover,
        owner ? h('span', {class: 'al-owner', vars: {'--friend': owner.color}}, owner.name.charAt(0).toUpperCase()) : null), x, y);
      draggable(el, cover, {kind: 'shelf', slot});
      return el;
    }));
  }

  // ---- Glisser-déposer (pointeurs). Un clic sans glisser met dans le creuset. ----
  let drag = null;
  function draggable(el, visual, payload) {
    el.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      drag = {payload, visual, el, x0: event.clientX, y0: event.clientY, ghost: null};
    });
  }
  function zoneAt(x, y) {
    const c = crucibleZone.getBoundingClientRect();
    if (Math.hypot(x - (c.left + c.width / 2), y - (c.top + c.height / 2)) <= c.width / 2) return 'crucible';
    const m = minusBox.getBoundingClientRect();
    if (x >= m.left - 20 && x <= m.right + 20 && y >= m.top - 20 && y <= m.bottom + 20) return 'minus';
    return null;
  }
  const scale = () => stage.getBoundingClientRect().width / (W + X0 + 20);
  const toStage = (x, y) => { const r = stage.getBoundingClientRect(), k = r.width / (W + X0 + 20); return [(x - r.left) / k, (y - r.top) / k]; };
  function onMove(event) {
    if (!drag) return;
    if (!drag.ghost && Math.hypot(event.clientX - drag.x0, event.clientY - drag.y0) > 6) {
      drag.ghost = h('img', {class: 'al-ghost', src: img(drag.payload.track?.album?.cover || drag.payload.slot?.track.album?.cover), alt: ''});
      stage.append(drag.ghost);
      drag.el.classList.add('is-dragging');
    }
    if (!drag.ghost) return;
    const [x, y] = toStage(event.clientX, event.clientY);
    drag.ghost.style.setProperty('--x', `${x}px`);
    drag.ghost.style.setProperty('--y', `${y}px`);
    const zone = zoneAt(event.clientX, event.clientY);
    setHover(zone === 'crucible' && drag.payload.kind === 'shelf' ? 'pot' : zone === 'minus' ? 'minus' : null, drag.payload);
  }
  /** Le survol d'une zone de dépôt réagit avant le lâcher : creuset qui aspire, ou case moins qui rougit. */
  let hoverZone = null;
  let ghostTrack = null;
  let hoverTarget = 0; // 0 → 1 : l'animation du creuset suit en douceur (frame)
  function setHover(zone, payload) {
    if (zone === hoverZone) return;
    hoverZone = zone;
    stage.classList.toggle('is-over-pot', zone === 'pot');
    stage.classList.toggle('is-over-minus', zone === 'minus');
    drag?.ghost?.classList.toggle('is-over', Boolean(zone));
    hoverTarget = zone === 'pot' ? 1 : 0;
    minusLabel.textContent = zone === 'minus' ? 'retirer' : '− moins';
    const next = zone === 'pot' && payload?.kind === 'shelf' && state.seeds.length < MAX_SEEDS ? payload.slot.track : null;
    if (next !== ghostTrack) { ghostTrack = next; renderPot(); }
  }
  function onUp(event) {
    if (!drag) return;
    const {payload, ghost, visual, el} = drag;
    drag = null;
    el.classList.remove('is-dragging');
    setHover(null);
    const track = payload.kind === 'shelf' ? payload.slot.track : payload.track;
    if (!ghost) { if (payload.kind === 'shelf') toPot(payload.slot, visual); return; }
    const zone = zoneAt(event.clientX, event.clientY);
    if (zone === 'crucible' && payload.kind === 'shelf') toPot(payload.slot, ghost);
    else if (zone === 'minus') toMinus(track, payload.kind === 'shelf' ? payload.slot : null, ghost);
    ghost.remove();
  }
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onUp);
  cleanups.push(() => { document.removeEventListener('pointermove', onMove); document.removeEventListener('pointerup', onUp); });

  /** La pochette est aspirée vers la cible (Demo6 : glissée, puis aspirée vers le centre en tournant). */
  function fly(fromEl, cover, [x1, y1], {to = 0.3, size = 180} = {}) {
    if (!fromEl) return;
    const a = fromEl.getBoundingClientRect();
    const [x0, y0] = toStage(a.left + a.width / 2, a.top + a.height / 2);
    const clone = h('img', {class: 'al-fly', src: img(cover), alt: ''});
    clone.style.setProperty('--size', `${size}px`);
    stage.append(clone);
    clone.animate([
      {transform: `translate(${x0}px, ${y0}px) translate(-50%, -50%) scale(${(a.width / scale() / size).toFixed(3)}) rotate(-4deg)`, opacity: 1},
      {transform: `translate(${x1}px, ${y1}px) translate(-50%, -50%) scale(${to}) rotate(40deg)`, opacity: 0.15},
    ], {duration: 640, easing: 'cubic-bezier(0.45, 0, 0.2, 1)'}).onfinish = () => clone.remove();
  }

  function gesture() {
    passTurn();
    save();
    renderFriends();
    renderAll();
    mix();
  }
  function toPot(slot, fromEl) {
    const track = slot.track;
    if (inPot(track.id)) return;
    if (state.seeds.length >= MAX_SEEDS) { wordMsg.textContent = `${MAX_SEEDS} sons au maximum.`; return; }
    const memberId = slot.memberId || turnFriend().id;
    const target = state.seeds.length === 0 ? [CX - 140, CY] : [CX, CY];
    fly(fromEl, track.album?.cover, target, {to: state.seeds.length === 0 ? 1 : 0.3});
    slot.taken = true;
    state.seeds.push({track, memberId});
    startPreview(track); // Demo6 : on entend le son qui tombe dans le creuset
    if (state.seeds.length >= 2) { disc.classList.remove('is-fused'); void disc.offsetWidth; disc.classList.add('is-fused'); }
    gesture();
  }
  function toMinus(track, slot, fromEl) {
    if (state.minus.some((x) => x.track.id === track.id)) return;
    fly(fromEl, track.album?.cover, [...MS], {to: 0.73, size: 180});
    const was = state.seeds.find((x) => x.track.id === track.id);
    state.seeds = state.seeds.filter((x) => x.track.id !== track.id);
    if (slot) slot.taken = true;
    state.minus.push({track, memberId: was?.memberId || slot?.memberId || turnFriend().id});
    gesture();
  }

  // Un ingrédient se reprend depuis sa part du disque, pour le glisser dans « − moins ».
  disc.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || state.seeds.length < 2) return;
    const r = disc.getBoundingClientRect();
    const n = state.seeds.length;
    let a = Math.atan2(event.clientY - (r.top + r.height / 2), event.clientX - (r.left + r.width / 2)) - (rot * 0.3 * Math.PI) / 180;
    const start = n === 2 ? -Math.PI / 4 : -Math.PI / 2;
    a = ((((a - start) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
    const seed = state.seeds[Math.min(n - 1, Math.floor(a / (Math.PI * 2 / n)))];
    event.preventDefault();
    drag = {payload: {kind: 'seed', track: seed.track}, visual: disc, el: disc, x0: event.clientX, y0: event.clientY, ghost: null};
  });
  slotCover.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || state.seeds.length !== 1) return;
    event.preventDefault();
    drag = {payload: {kind: 'seed', track: state.seeds[0].track}, visual: slotCover, el: slotCover, x0: event.clientX, y0: event.clientY, ghost: null};
  });

  // ---- Le creuset : deux pochettes en diagonale (Demo6), au-delà des parts de tarte ----
  function slice(a0, a1) {
    const pts = ['50% 50%'];
    const steps = Math.max(2, Math.ceil((a1 - a0) / (Math.PI / 12)));
    for (let k = 0; k <= steps; k += 1) {
      const a = a0 + ((a1 - a0) * k) / steps;
      pts.push(`${(50 + 75 * Math.cos(a)).toFixed(2)}% ${(50 + 75 * Math.sin(a)).toFixed(2)}%`);
    }
    return `polygon(${pts.join(', ')})`;
  }
  function renderPot() {
    // Pendant un glisser au-dessus du creuset, la pochette se dessine déjà en part (silhouette) dans le disque.
    const list = ghostTrack ? [...state.seeds, {track: ghostTrack, ghost: true}] : state.seeds;
    const n = state.seeds.length;
    const shown = list.length;
    const fused = shown >= 2;
    stage.classList.toggle('is-fused', n >= 2);
    for (const sl of slots) sl.hidden = fused;
    plusSign.style.setProperty('display', fused ? 'none' : '');
    slotCover.hidden = shown !== 1;
    slotCover.classList.toggle('is-ghost', shown === 1 && Boolean(list[0].ghost));
    if (shown === 1) slotCover.src = img(list[0].track.album?.cover);
    disc.hidden = !fused;
    barsG.style.setProperty('display', fused ? '' : 'none');
    if (fused) {
      const parts = [];
      const cls = (x, extra = '') => `al-part${extra}${x.ghost ? ' is-ghost' : ''}`;
      if (shown === 2) {
        const [a, b] = list;
        parts.push(h('img', {class: cls(a, ' al-part--a'), src: img(a.track.album?.cover), alt: '', draggable: false}));
        parts.push(h('img', {class: cls(b, ' al-part--b'), src: img(b.track.album?.cover), alt: '', draggable: false}));
        parts.push(h('div', {class: 'al-diag'}));
      } else {
        const start = -Math.PI / 2;
        list.forEach((seed, i) => {
          const a0 = start + (i / shown) * Math.PI * 2, a1 = start + ((i + 1) / shown) * Math.PI * 2;
          const p = h('img', {class: cls(seed), src: img(seed.track.album?.cover), alt: '', draggable: false});
          p.style.setProperty('clip-path', slice(a0, a1));
          parts.push(p);
        });
        list.forEach((_, i) => {
          const cut = h('span', {class: 'al-cut'});
          cut.style.setProperty('transform', `rotate(${(-90 + (i / shown) * 360).toFixed(2)}deg)`);
          parts.push(cut);
        });
      }
      disc.replaceChildren(...parts);
      disc.title = state.seeds.map((x) => `${x.track.artist.name} (${friendById(x.memberId)?.name || ''})`).join(' · ');
    }
    // La recette : estompée tant qu'il n'y a qu'un son (t2), blanche ensuite.
    const text = state.result?.recipe ? state.result.recipe : localRecipe();
    recipe.textContent = text;
    recipe.classList.toggle('is-faint', n < 2);
    // La recette garde la taille de Demo6 (38 px) tant qu'elle tient, sinon elle se resserre (sans toucher la case moins).
    // La recette garde une ligne en se resserrant un peu (jusqu'à 30 px sur la toile, jamais sous 26 px à l'écran),
    // sinon elle passe sur deux lignes : la mise en page réserve sa hauteur.
    recipe.style.removeProperty('font-size');
    let size = parseFloat(getComputedStyle(recipe).fontSize) || 38;
    const minSize = Math.max(30, 26 * INV);
    while (size > minSize && recipe.offsetHeight > size * 1.6) { size = Math.max(minSize, size - 2); recipe.style.setProperty('font-size', `${size}px`); }
    const rh = recipe.offsetHeight || RH;
    if (Math.abs(rh - RH) > 1) { RH = rh; layout(HC); }
    // La case « moins »
    const last = state.minus[state.minus.length - 1];
    minusBox.classList.toggle('has-item', Boolean(last));
    arrow.style.setProperty('display', last ? '' : 'none');
    minusItem.hidden = !last;
    if (last) {
      minusItem.replaceChildren(
        h('img', {class: 'al-minus-item__img', src: img(last.track.album?.cover), alt: ''}),
        h('button', {type: 'button', class: 'al-minus-item__badge', title: 'Ne plus éviter ce son', 'aria-label': `Ne plus éviter ${last.track.artist.name}`, onclick: () => { state.minus = state.minus.filter((x) => x !== last); save(); renderAll(); mix(); }}, '−'),
        h('div', {class: 'al-minus-item__name'}, state.minus.length > 1 ? `${last.track.artist.name} +${state.minus.length - 1}` : last.track.artist.name));
    }
    // Les mots : des étiquettes acides dans le creuset (t17)
    wordTags.replaceChildren(...state.words.map((w, i) => place(h('button', {
      type: 'button', class: ['al-wordtag', w.pending && 'is-pending', wordPos(i)[2] && 'is-left'].filter(Boolean).join(' '),
      title: w.pending ? 'Mot en cours de lecture' : 'Retirer ce mot', 'aria-busy': w.pending ? 'true' : null,
      onclick: () => { if (w.pending) return; state.words = state.words.filter((x) => x !== w); save(); renderAll(); mix(); },
    }, `+ ${w.label.toLocaleLowerCase('fr')}`), wordPos(i)[0], wordPos(i)[1])));
    wordInput.placeholder = state.words.length ? 'Un autre mot' : 'Ajoute un mot (cuivres, voix…)';
    updateHint();
  }
  /** Tant que le creuset n'a pas ses deux sons, les pochettes de l'étagère et les cases vides pulsent doucement :
   *  la soirée montre quoi faire sans phrase d'aide (revue à froid, point 11 ; retour de Titouan sur les mots). */
  function updateHint() {
    stage.classList.toggle('is-hint', state.seeds.length < 2);
  }
  /** Place du i-ième mot : en haut du creuset, à droite puis à gauche, en remontant par paires (pas sur l'étagère). */
  function wordPos(i) {
    const k = Math.floor(i / 2), left = i % 2 === 1;
    return [left ? CX - 150 + k * 28 : CX + 150 - k * 28, CY - 254 - k * 52, left];
  }
  function localRecipe() {
    const plus = [...new Set(state.seeds.map((x) => x.track.artist.name))];
    if (!plus.length) return '';
    const minus = [...new Set(state.minus.map((x) => x.track.artist.name))];
    return [plus.join(' + '), ...minus.map((m) => `− ${m}`), ...confirmedWords().map((w) => `+ ${w.label.toLocaleLowerCase('fr')}`)].join(' ');
  }

  // ---- Les mots : tapés, compris par le serveur (/room/api/word), puis lancés dans le creuset ----
  let words = FALLBACK_WORDS;
  loadWords().then((wl) => { words = wl; });
  const fold = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  function confirmedWords() { return state.words.filter((w) => !w.pending); }
  /** La pastille acide part du champ et vole jusqu'à sa place dans le creuset. */
  function flyWord(label) {
    const a = wordField.getBoundingClientRect();
    const [x0, y0] = toStage(a.left + 100, a.top + a.height / 2);
    const pill = h('span', {class: 'al-flyword'}, `+ ${label.toLocaleLowerCase('fr')}`);
    stage.append(pill);
    const [px, py, left] = wordPos(state.words.length - 1);
    const x1 = left ? px - pill.offsetWidth : px, y1 = py + 24;
    pill.animate([
      {transform: `translate(${x0}px, ${y0}px) translate(0, -50%) rotate(-8deg)`},
      {transform: `translate(${(x0 + x1) / 2}px, ${(y0 + y1) / 2 - 120}px) translate(0, -50%) rotate(-4deg)`, offset: 0.5},
      {transform: `translate(${x1}px, ${y1}px) translate(0, -50%) rotate(0deg)`},
    ], {duration: 860, easing: 'cubic-bezier(0.45, 0, 0.2, 1)'}).onfinish = () => pill.remove();
  }
  // Minuteries des mots (message bref, relectures) : coupées au démontage.
  const wordTimers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { wordTimers.delete(t); if (!destroyed) fn(); }, ms); wordTimers.add(t); return t; };
  cleanups.push(() => { for (const t of wordTimers) clearTimeout(t); wordTimers.clear(); });
  let msgTimer = null;
  /** Un message sous le champ ; `ms` le fait disparaître seul. */
  function sayWord(text, ms = 0) {
    if (msgTimer) { clearTimeout(msgTimer); wordTimers.delete(msgTimer); msgTimer = null; }
    wordMsg.textContent = text;
    if (ms) msgTimer = later(() => { msgTimer = null; if (wordMsg.textContent === text) wordMsg.textContent = ''; }, ms);
  }
  /** Doublon : le champ se vide et reste prêt, le message part seul au bout de 2 s. */
  function alreadyIn(q) {
    wordInput.value = '';
    wordInput.focus();
    sayWord(`« ${q} » est déjà dans le creuset`, 2000);
  }
  /** Un mot de la liste connue : il entre tout de suite, confirmé. */
  function addWord(word, typed = word.label) {
    if (state.words.some((w) => w.word === word.id)) { alreadyIn(typed); return; }
    state.words.push({word: word.id, label: word.label, memberId: turnFriend().id});
    sayWord('');
    flyWord(word.label);
    wordInput.value = '';
    gesture();
  }
  /**
   * Remplace un mot du creuset : l'entrée « en cours » par sa lecture, ou une lecture provisoire
   * (`refined: false`) par sa version raffinée. Refait le mélange si le sens a changé, sans relancer
   * l'animation d'entrée. Rend l'entrée qui reste dans le creuset, ou null.
   */
  function replaceWord(entry, word) {
    const i = state.words.indexOf(entry);
    if (i < 0) return null;
    const wasPending = entry.pending;
    const twin = state.words.find((w) => w !== entry && !w.pending && w.word === word.id);
    if (twin) { // déjà dans le creuset sous ce sens
      state.words.splice(i, 1);
      save(); renderAll();
      if (wasPending) alreadyIn(entry.label); else mix();
      return null;
    }
    // Une lecture raffinée change le réglage côté serveur même sous le même identifiant : on refait le mélange.
    const changed = wasPending || entry.word !== word.id || (entry.refined === false && word.refined !== false);
    const next = {word: word.id, label: word.label || entry.label, memberId: entry.memberId, ...(word.refined === false ? {refined: false} : {})};
    state.words[i] = next;
    if (wasPending) { gesture(); return next; }
    save(); renderAll();
    if (changed) mix();
    return next;
  }
  const WORD_TIMEOUT = 4000;
  /** Lit un mot sur le serveur, 4 s au plus. Rend {word} ou {error} ; lève l'erreur si le délai saute. */
  async function readWord(q) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WORD_TIMEOUT);
    try {
      const response = await fetch(`/room/api/word?q=${encodeURIComponent(q.slice(0, 40))}`, {credentials: 'same-origin', signal: controller.signal});
      const data = await response.json().catch(() => ({}));
      const w = data.word && typeof data.word === 'object' ? data.word : null;
      if (response.ok && typeof w?.id === 'string' && w.id) {
        return {word: {id: w.id, label: typeof w.label === 'string' && w.label ? w.label : q, refined: w.refined === false || data.refined === false ? false : undefined}};
      }
      return {error: typeof data.error === 'string' ? data.error : `« ${q} » n’est pas compris. Change de mot.`};
    } catch (error) {
      throw controller.signal.aborted ? new Error('timeout') : error;
    } finally {
      clearTimeout(timer);
    }
  }
  /**
   * Lecture provisoire (repli CLAP) : la traduction arrive en arrière-plan sur le serveur.
   * On relit le mot vers 5 s puis vers 12 s ; dès qu'il revient raffiné, il remplace le provisoire.
   */
  function refineLater(entry, q) {
    const tries = [5000, 12000];
    const step = (k) => later(async () => {
      if (!state.words.includes(entry)) return; // retiré entre-temps, ou nouvelle soirée
      let read = null;
      try { read = await readWord(q); } catch { /* réseau ou délai : on retente plus tard */ }
      if (destroyed || !state.words.includes(entry)) return;
      if (read?.word && read.word.refined !== false) { replaceWord(entry, read.word); return; }
      if (k + 1 < tries.length) step(k + 1);
    }, tries[k] - (k ? tries[k - 1] : 0));
    step(0);
  }
  async function addFreeWord(q) {
    const chip = words.find((w) => fold(w.id) === fold(q) || fold(w.label) === fold(q));
    if (chip) return addWord(chip, q);
    if (state.words.some((w) => fold(w.label) === fold(q) || w.word === fold(q))) { alreadyIn(q); return; }
    // Le mot entre TOUT DE SUITE en pastille acide, « en cours », hors du mélange tant qu'il n'est pas lu.
    const entry = {word: null, label: q, memberId: turnFriend().id, pending: true};
    state.words.push(entry);
    sayWord('');
    flyWord(q);
    wordInput.value = '';
    renderPot();
    const fail = (message) => {
      if (destroyed || !state.words.includes(entry)) return;
      state.words = state.words.filter((x) => x !== entry);
      renderAll();
      sayWord(message);
      if (!wordInput.value) { wordInput.value = q; wordInput.select(); } // le champ reste utilisable, le mot prêt à corriger
    };
    let read;
    try {
      read = await readWord(q);
    } catch (error) {
      fail(error?.message === 'timeout' ? `« ${q} » ne répond pas, réessaie.` : `« ${q} » n’a pas pu être lu, réessaie.`);
      return;
    }
    if (destroyed) return;
    if (!read.word) { fail(read.error); return; }
    const kept = replaceWord(entry, read.word);
    if (kept && read.word.refined === false) refineLater(kept, q);
  }
  for (const type of ['input', 'focus', 'blur']) wordInput.addEventListener(type, () => updateHint());
  wordInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const q = wordInput.value.trim();
    if (q) addFreeWord(q);
  });

  // ---- Le panneau « Ton mélange » : lignes au format de Playlist.tsx ----
  let currentId = dz.current()?.id ?? null;
  function tagText(tag) {
    if (tag?.kind === 'word') return `${tag.label.toLocaleLowerCase('fr')} ${tag.level === 2 ? '++' : '+'}`;
    if (tag?.kind === 'shares' && Array.isArray(tag.shares) && tag.shares.length) {
      const top = [...tag.shares].sort((a, b) => b.pct - a.pct).find((x) => friendById(x.memberId));
      return top ? `${Math.round(top.pct)} % ${friendById(top.memberId).name}` : '';
    }
    return '';
  }
  // ---- Playlist de base : le mélange s'insère dans ses titres, chacun après son plus proche à l'écoute ----
  const badgeOf = (it) => {
    if (it.tag?.kind === 'shares' && it.tag.shares?.length) {
      const top = [...it.tag.shares].sort((a, b) => b.pct - a.pct).find((x) => friendById(x.memberId));
      if (top) return friendById(top.memberId).name;
    }
    return it.tag?.kind === 'word' ? it.tag.label.toLocaleLowerCase('fr') : 'ajouté';
  };
  // Sur une playlist invitée, la liste cumule les mélanges (Nicolas, 29 nov. : « pour qu'on voie les mix qui
  // s'ajoutent ») ; sinon elle montre le mélange en cours.
  const listItems = () => (basePl ? state.collected : state.result?.items || []);
  function collect(items) {
    const have = new Set(state.collected.map((it) => it.track.id));
    for (const it of items || []) if (!have.has(it.track.id)) { state.collected.push(it); have.add(it.track.id); }
  }
  function mergedEntries() {
    const items = listItems();
    if (!basePl || !baseTracks.length) return items.map((it) => ({track: it.track, item: it}));
    const after = new Map();
    const put = (j, it) => { if (!after.has(j)) after.set(j, []); after.get(j).push(it); };
    const loose = [];
    for (const it of items) (Number.isInteger(it.after) && it.after >= 0 && it.after < baseTracks.length ? put(it.after, it) : loose.push(it));
    loose.forEach((it, k) => put(Math.max(0, Math.round(((k + 1) * baseTracks.length) / (loose.length + 1)) - 1), it));
    const out = [];
    baseTracks.forEach((t, j) => { out.push({track: t, item: null}); for (const it of after.get(j) || []) out.push({track: it.track, item: it}); });
    return out;
  }
  // La liste du socle n'est refaite que si ses titres ou ses pastilles changent : elle marque seule le titre en cours,
  // et la refaire à chaque événement du lecteur remettait le défilement en haut.
  let listKey = '';
  const skeleton = () => h('div', {class: 'al-skel', 'aria-hidden': 'true'}, h('div', {class: 'al-skel__cover'}),
    h('div', {class: 'al-skel__lines'}, h('i'), h('i'), h('i')));
  function setList(tracks, badges) {
    const key = tracks.map((t, i) => `${t.id}:${badges[i] || ''}`).join(',');
    if (key === listKey && rowsBox.firstChild) return false;
    listKey = key;
    rowsBox.replaceChildren(dz.ui.trackList(tracks, {badge: (t, i) => badges[i] || ''}));
    return true;
  }
  // L'ami qui a apporté le son : la plus grosse part du titre (pastille ronde à son initiale et à sa couleur).
  const friendOf = (it) => {
    if (it.tag?.kind !== 'shares' || !it.tag.shares?.length) return null;
    const top = [...it.tag.shares].sort((a, b) => b.pct - a.pct).find((x) => friendById(x.memberId));
    return top ? friendById(top.memberId) : null;
  };
  let shownIds = new Set(); // titres déjà entrés dans la liste : seuls les nouveaux font leur entrée
  /** Pastilles à l'initiale de l'ami, et entrée un par un des titres qui n'étaient pas encore là. */
  function decorateRows(items) {
    let k = 0;
    rowsBox.querySelectorAll('.tracks .track').forEach((row, i) => {
      const it = items[i];
      if (!it) return;
      const friend = friendOf(it);
      const badge = row.querySelector('.track__badge');
      if (badge && friend) {
        badge.classList.add('al-initial');
        badge.style.setProperty('--friend', friend.color);
        badge.title = `Apporté par ${friend.name}`;
      }
      if (!shownIds.has(it.track.id)) { row.classList.add('al-enter'); row.style.animationDelay = `${k * 260}ms, ${k++ * 260}ms`; }
    });
    // Les titres ajoutés entrent en bas de la liste : elle descend jusqu'à eux, pour qu'on les voie arriver.
    const first = rowsBox.querySelector('.track.al-enter');
    const wrap = rowsBox.parentElement;
    if (first && PHONE) requestAnimationFrame(() => first.scrollIntoView({block: 'center', behavior: 'smooth'}));
    else if (first && wrap && shownIds.size) requestAnimationFrame(() => wrap.scrollTo({top: Math.max(0, first.offsetTop - wrap.offsetTop - 8), behavior: 'smooth'}));
    shownIds = new Set(items.map((it) => it.track.id));
  }
  function renderBasePanel(items) {
    panel.classList.add('is-base');
    panelSub.textContent = '';
    panelTitle.textContent = '';
    const now = dz.playlists?.get?.(basePl.id) || basePl;
    const n = (now.tracks || []).length;
    baseHead.hidden = false;
    baseHead.querySelector('.al-basehead__title').textContent = now.title || basePl.title; // tel que créé
    // « 31 titres  +4 » : ce que la soirée va ajouter se voit dans l'en-tête, sans phrase.
    const inPl = new Set((now.tracks || []).map((t) => String(t.id)));
    const pending = items.filter((it) => !inPl.has(String(it.track.id))).length;
    baseCount.replaceChildren(`${n} titre${n > 1 ? 's' : ''}`, pending ? h('b', {class: 'al-basehead__plus'}, ` +${pending}`) : '');
    const cover = now.cover || img(baseTracks[0]?.album?.cover);
    const coverImg = baseHead.querySelector('.al-basehead__img');
    if (cover && coverImg.getAttribute('src') !== cover) coverImg.src = cover;
    panel.classList.toggle('is-empty', !items.length);
    if (!items.length) { listKey = ''; shownIds = new Set(); rowsBox.replaceChildren(skeleton()); }
    else if (dz.ui?.trackList) {
      const badges = items.map((it) => friendOf(it)?.name.charAt(0).toUpperCase() || (it.tag?.kind === 'word' ? it.tag.label.toLocaleLowerCase('fr') : ''));
      if (setList(items.map((it) => toDz(it.track)), badges)) decorateRows(items);
    } else rowsBox.replaceChildren(...items.map((it, i) => h('button', {type: 'button', class: 'al-row', onclick: () => dz.queue(items.map((x) => toDz(x.track)), {play: true, startIndex: i})},
      h('img', {class: 'al-row__img', src: img(it.track.album?.cover), alt: ''}),
      h('span', {class: 'al-row__text'}, h('span', {class: 'al-row__title'}, it.track.title),
        h('span', {class: 'al-row__artist'}, it.track.artist?.name || '', h('span', {class: 'al-row__tag'}, `  ·  ${badgeOf(it)}`))),
      h('span', {class: 'al-row__dur'}, fmtDur(it.track.duration)))));
    renderSave(items);
    const done = saved && saved.key === mixKeyOf(items);
    summary.textContent = items.length ? `${items.length} titre${items.length > 1 ? 's' : ''} ${done ? (items.length > 1 ? 'ajoutés' : 'ajouté') : 'à ajouter'}` : '';
    summary.dataset.kind = '';
  }

  function renderPanel(flash = false) {
    const items = listItems();
    if (basePl) return renderBasePanel(items);
    // On arrive ici par Bibliothèque > Playlists > Créer une playlist > Playlist collaborative : le panneau le dit.
    panelSub.textContent = 'Playlist collaborative';
    renderSave(items);
    // Le titre garde sa place (invisible) avant le premier mélange : la liste ne descend pas quand il arrive.
    panelTitle.textContent = 'Ton mélange';
    panelTitle.classList.toggle('is-idle', !items.length);
    // Vide ou en préparation : un squelette de playlist (pochette grise, trois lignes grises), sans phrase d'attente.
    panel.classList.toggle('is-empty', !items.length);
    if (!items.length) { listKey = ''; rowsBox.replaceChildren(skeleton()); }
    else
    // Les lignes de la page playlist du socle, en réduit (même rendu que la colonne de #/voyage), pastille « 63 % Bia ».
    if (dz.ui?.trackList) { setList(items.map((it) => toDz(it.track)), items.map((it) => tagText(it.tag))); }
    else rowsBox.replaceChildren(...items.map((it, i) => {
      const on = it.track.id === currentId && dz.isPlaying();
      const tag = tagText(it.tag);
      return h('button', {
        type: 'button', class: `al-row${on ? ' is-playing' : ''}${flash ? ' is-new' : ''}`, vars: {'--d': `${i * 300}ms`},
        'aria-label': `Lire ${it.track.title}`, onclick: () => playAt(i),
      },
      h('img', {class: 'al-row__img', src: img(it.track.album?.cover), alt: ''}),
      h('span', {class: 'al-row__text'},
        h('span', {class: 'al-row__title'}, it.track.title),
        h('span', {class: 'al-row__artist'}, it.track.artist?.name || '', tag ? h('span', {class: 'al-row__tag'}, `  ·  ${tag}`) : null)),
      on ? h('span', {class: 'al-eq'}, h('i'), h('i'), h('i'), h('i')) : h('span', {class: 'al-row__dur'}, fmtDur(it.track.duration)));
    }));
    summary.textContent = items.length ? `${items.length} titre${items.length > 1 ? 's' : ''} pour plaire à tout le monde` : ''; // tient sur une ligne
    summary.dataset.kind = '';
  }

  // ---- Enregistrer le mélange comme vraie playlist de la réplique (dz.playlists, couture du socle #10) ----
  let saved = null; // {key, id} : le mélange déjà enregistré
  let saving = false;
  const mixKeyOf = (items) => items.map((it) => it.track.id).join(',');
  function renderSave(items) {
    // Le bouton garde sa place avant le premier mélange : rien ne saute quand il apparaît.
    saveBtn.classList.toggle('is-idle', !items.length);
    saveBtn.tabIndex = items.length ? 0 : -1;
    const done = saved && saved.key === mixKeyOf(items);
    saveBtn.textContent = saving ? 'Enregistrement…' : done ? (saved.id != null && dz.playlists?.open ? 'Ouvrir la playlist' : 'Playlist enregistrée') : 'Enregistrer la playlist';
    saveBtn.disabled = saving || Boolean(done && (saved.id == null || !dz.playlists?.open));
    saveBtn.classList.toggle('is-done', Boolean(done));
  }
  async function savePlaylist() {
    const items = listItems();
    if (!items.length || saving) return;
    const key = mixKeyOf(items);
    if (saved?.key === key) { if (saved.id != null) dz.playlists?.open?.(saved.id); return; }
    // Le socle lit la pochette dans album.md5 ou coverUrl (pas album.cover) : on lui donne les deux.
    const tracks = items.map(({track: t}) => ({...t, coverUrl: t.album?.cover || '', album: {...t.album, md5: /\/images\/cover\/([0-9a-f]{32})\//.exec(t.album?.cover || '')?.[1] || ''}}));
    const title = `Soirée : ${state.result.recipe || tracks.slice(0, 3).map((t) => t.artist?.name).join(' + ')}`;
    // « avec Bia et Caio » : la page playlist dit déjà « par toi », le pote « Moi » n'est pas un membre de plus.
    const members = state.friends.filter((f) => f.id !== 'moi').map((f) => f.name);
    const cover = img(tracks[0]?.coverUrl);
    saving = true; renderSave(items);
    try {
      const open = (id) => () => dz.playlists?.open?.(id);
      if (basePl?.remote && dz.playlists?.create) {
        // Une playlist Deezer ne se modifie pas : une copie locale collaborative (même titre, même pochette, titres
        // d'origine + titres ajoutés), ouverte aussitôt. Les enregistrements suivants enrichissent cette copie.
        const created = dz.playlists.create({title: basePl.title, tracks: enrichedTracks(), cover: basePl.cover || undefined, kind: 'soiree', collaborative: true, members});
        if (!created?.id) throw new Error('copie impossible');
        saved = {key, id: created.id};
        basePl = dz.playlists.get?.(created.id) || created;
        dz.playlists.open?.(created.id);
      } else if (basePl && dz.playlists?.update) {
        // La MÊME playlist, enrichie : elle garde son id et son titre, devient « Collaborative » avec les membres.
        const before = ((dz.playlists.get?.(basePl.id) || basePl).tracks || []).length;
        const next = enrichedTracks();
        const updated = dz.playlists.update(basePl.id, {tracks: next, collaborative: true, members});
        saved = {key, id: updated ? basePl.id : null};
        if (!updated) throw new Error('playlist inconnue');
        const added = next.length - before; // ce qui entre vraiment (le reste y était déjà)
        dz.fx?.banner?.('Playlist enrichie', {sub: `${basePl.title} · +${added} titre${added > 1 ? 's' : ''}`, cover, action: {label: 'Ouvrir', onClick: open(basePl.id)}});
      } else if (dz.playlists?.create) {
        // Une seule entrée et une seule animation : create range la playlist, playlistCreated la fait tomber et voler
        // vers son entrée de la barre latérale (même id). On reste sur la soirée ; le bandeau propose « Ouvrir ».
        const created = dz.playlists.create({title, tracks, sub: state.result.summary || '', kind: 'soiree', collaborative: true, members});
        saved = {key, id: created?.id ?? null};
        const action = saved.id != null && dz.playlists.open ? {label: 'Ouvrir', onClick: open(saved.id)} : undefined;
        if (dz.fx?.playlistCreated) dz.fx.playlistCreated({id: saved.id, title, tracks, from: saveBtn, kind: 'soiree', collaborative: true, members, action}).catch?.(() => {});
        else dz.fx?.banner?.('Playlist créée', {sub: title, cover, action});
      } else if (dz.fx?.playlistCreated) { // repli sans la couture : l'animation de la réplique seule
        dz.fx.playlistCreated({title, tracks, from: saveBtn, kind: 'soiree', collaborative: true, members});
        saved = {key, id: null};
      } else {
        saved = {key, id: null};
      }
    } catch {
      summary.textContent = 'La playlist n’a pas pu être enregistrée. Réessaie.';
      summary.dataset.kind = 'error';
    }
    saving = false;
    if (basePl && summary.dataset.kind !== 'error') renderPanel(); else renderSave(listItems()); // « ajoutés », nouveau nombre de titres
  }
  saveBtn.addEventListener('click', savePlaylist);

  function renderAll(flash = false) {
    renderShelf();
    renderPot();
    renderPanel(flash);
  }

  // ---- L'extrait du son qui tombe dans le creuset (Demo6 : <Sequence>/<Audio>) ----
  // Il passe par le lecteur du socle (la barre du bas montre ce qu'on entend), démarre vers 8 s avec un fondu d'entrée,
  // joue jusqu'au geste suivant ou s'éteint seul au bout de 11 s. Le son suivant le remplace par un fondu.
  let preview = null; // {id, timer, startedAt}
  let fadeRaf = 0;
  let baseVolume = 1;
  function fadeVolume(to, ms) {
    cancelAnimationFrame(fadeRaf);
    const from = dz.audio.volume, t0 = performance.now();
    return new Promise((resolve) => {
      const step = (t) => {
        const p = Math.min(1, (t - t0) / ms);
        dz.audio.volume = Math.max(0, Math.min(1, from + (to - from) * (p * p * (3 - 2 * p))));
        if (p < 1) fadeRaf = requestAnimationFrame(step); else resolve();
      };
      fadeRaf = requestAnimationFrame(step);
    });
  }
  async function startPreview(track) {
    const tok = {id: track.id, startedAt: Date.now()};
    const previous = preview;
    preview = tok;
    if (!previous && dz.audio.volume > 0.05) baseVolume = dz.audio.volume;
    if (dz.isPlaying()) await fadeVolume(0, 350);
    if (preview !== tok || destroyed) return;
    dz.audio.volume = 0; // recopié sur le lecteur du SDK quand le morceau complet joue
    if (typeof dz.seek === 'function') {
      // Socle avec le SDK : le morceau complet démarre à 8 s ; un extrait de 30 s part du début, on l'avance ensuite.
      dz.play(toDz(track), [toDz(track)], 0, {startMs: 8000}); // seul dans la file : à la fin, rien d'autre ne part
      // Position par l'événement « time » (dz.audio reste immobile quand le SDK joue).
      const off = dz.on('time', ({currentTime, duration} = {}) => {
        if (preview !== tok) { off(); return; }
        if (!(duration > 0)) return;
        off();
        if (!dz.source?.()?.full && currentTime < 3) dz.seek(Math.min(8000, Math.max(0, duration - 14) * 1000));
      });
      setTimeout(off, 5000);
    } else {
      // Socle sans SDK : l'extrait est dans dz.audio, on le cherche dès qu'il est chargé.
      const seek = () => {
        if (preview !== tok || dz.audio.currentTime > 3) return;
        const d = Number.isFinite(dz.audio.duration) ? dz.audio.duration : 30;
        try { dz.audio.currentTime = Math.max(0, Math.min(8, d - 14)); } catch { /* pas encore cherchable */ }
      };
      dz.audio.addEventListener('loadedmetadata', seek, {once: true});
      dz.audio.addEventListener('playing', seek, {once: true});
      dz.play(toDz(track), [toDz(track)], 0);
      if (dz.audio.readyState >= 1) seek();
    }
    fadeVolume(baseVolume, 700); // puis l'extrait joue jusqu'au bout (en morceau complet, le titre continue)
  }
  function cancelPreview() {
    if (!preview) return;
    preview = null;
    cancelAnimationFrame(fadeRaf);
    dz.audio.volume = baseVolume;
  }
  // En quittant la soirée (« Ouvrir » la playlist, la galaxie…), la musique ne s'arrête jamais (recette du fil, 28 nov. :
  // la fin de la démo se jouait muette). Ce qui joue continue et le mélange prend la suite ; si rien ne joue et que la
  // playlist est enregistrée, elle démarre.
  cleanups.push(() => {
    cancelAnimationFrame(fadeRaf);
    dz.audio.volume = baseVolume;
    preview = null;
    const tracks = dzTracks();
    if (!tracks.length) return;
    const current = dz.current();
    if (current && dz.isPlaying()) {
      if (!(queueOwned && tracks.some((t) => t.id === current.id))) dz.queue([current, ...tracks.filter((t) => t.id !== current.id)], {startIndex: 0});
    } else if (saved) {
      dz.queue(tracks, {play: true, startIndex: 0});
    }
  });

  // ---- La file d'attente du socle ----
  // Le mélange prépare la file sans lancer la lecture ; un clic sur une ligne la joue. Une fois un titre du mélange
  // en cours, un geste qui recompose le garde et remplace ce qui suit.
  let queueOwned = false;
  const dzTracks = () => mergedEntries().map((e) => toDz(e.track));
  /** Playlist Deezer invitée : titre, pochette et titres par l'API du socle (getPlaylist, sinon api brut). */
  async function loadRemoteBase(id) {
    try {
      const favorites = id === 'favorites';
      let pl = dz.data?.getPlaylist ? await dz.data.getPlaylist(id).catch(() => null) : null;
      // Coups de cœur : les titres aimés si le socle les donne, sinon l'en-tête seul (jamais l'API publique).
      if (favorites && !pl?.title) pl = {title: 'Coups de cœur', list: []};
      if (!pl && dz.data?.api) {
        const [p, tr] = await Promise.all([dz.data.api(`playlist/${id}`), dz.data.api(`playlist/${id}/tracks?limit=100`)]);
        pl = {id: p.id, title: p.title, cover: p.picture_medium || '', list: (tr.data || []).map((t) => dz.data.mapTrack ? dz.data.mapTrack(t) : t).filter(Boolean)};
      }
      const tracks = (pl?.list || []).filter((t) => t?.id);
      if (destroyed || !pl?.title || (!tracks.length && !favorites)) return;
      const cover = pl.cover || (pl.md5 && dz.data.playlistPicture ? dz.data.playlistPicture(pl, 500) : '');
      basePl = {id: String(id), title: pl.title, cover, tracks, remote: true};
      baseTracks = tracks.map(fromSocle).filter(Boolean);
      renderAll();
    } catch { /* quota, hors ligne : la soirée continue sans en-tête */ }
    finally { if (!destroyed) loadSuggestions(); } // l'étagère attend les titres de la playlist Deezer
  }
  if (remoteId) void loadRemoteBase(remoteId);
  /** La playlist invitée telle qu'elle est MAINTENANT (relue : un enregistrement précédent y est déjà), plus les titres
   *  du mélange qui n'y sont pas encore, chacun après le titre du voyage le plus proche à l'écoute. Jamais de doublon. */
  function enrichedTracks() {
    const out = [...((dz.playlists?.get?.(basePl.id) || basePl).tracks || [])];
    const have = new Set(out.map((t) => String(t.id)));
    const lastAfter = new Map(); // ancre → dernier titre inséré après elle (garde l'ordre du mélange)
    let anchor = null;
    for (const e of mergedEntries()) {
      if (!e.item) { anchor = String(e.track.id); continue; }
      if (have.has(String(e.track.id))) continue;
      const ref = lastAfter.get(anchor) ?? anchor;
      const at = ref == null ? -1 : out.findIndex((t) => String(t.id) === ref);
      out.splice(ref != null && at < 0 ? out.length : at + 1, 0, toDz(e.track));
      have.add(String(e.track.id));
      lastAfter.set(anchor, String(e.track.id));
    }
    return out;
  }
  async function playAt(index) {
    const tracks = dzTracks();
    if (!tracks[index]) return;
    if (preview) { // fondu court de l'extrait vers le titre choisi
      const tok = preview;
      if (dz.isPlaying()) await fadeVolume(0, 300);
      if (preview !== tok) return;
      preview = null;
      dz.queue(tracks, {play: true, startIndex: index});
      fadeVolume(baseVolume, 250);
    } else {
      dz.queue(tracks, {play: true, startIndex: index});
    }
    queueOwned = true;
  }
  function fillQueue() {
    const tracks = dzTracks();
    if (!tracks.length) return;
    // L'extrait du son glissé continue : la file du mélange ne se remplit qu'au clic sur une ligne.
    if (preview && dz.isPlaying()) return;
    if (preview) cancelPreview();
    const current = dz.current();
    // Un titre du mélange lancé depuis la liste du socle compte comme la file du mélange.
    if (current && dz.isPlaying() && (queueOwned || tracks.some((t) => t.id === current.id))) {
      dz.queue([current, ...tracks.filter((t) => t.id !== current.id)], {startIndex: 0});
      return;
    }
    dz.queue(tracks, {startIndex: 0});
    queueOwned = true;
  }

  // ---- Le mélange ----
  const tokenReady = shareTeamToken();
  let mixVersion = 0;
  async function mix() {
    const version = ++mixVersion;
    if (state.seeds.length < 2) { // Demo6 : le mélange apparaît quand deux pochettes ont fusionné
      state.result = null;
      save(); renderAll();
      return;
    }
    panel.classList.add('is-mixing');
    if (!state.result) renderPanel(false); // le squelette pulse pendant la préparation (classe is-mixing)
    // La remise du jeton ne doit jamais bloquer le geste : on l'attend au plus 1,5 s.
    await Promise.race([tokenReady, new Promise((resolve) => setTimeout(resolve, 1500))]);
    if (version !== mixVersion || destroyed) return;
    let result = null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch('/room/api/alchemy', {
        method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, signal: controller.signal,
        body: JSON.stringify({
          members: state.friends,
          seeds: state.seeds.map((x) => ({trackId: x.track.id, memberId: x.memberId})),
          minus: state.minus.map((x) => ({trackId: x.track.id, memberId: x.memberId})),
          words: confirmedWords().map((w) => ({word: w.word, memberId: w.memberId})),
          size: basePl ? BASE_SIZE : SIZE,
          ...(basePl ? {base: baseTracks.slice(0, 60)} : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (version !== mixVersion || destroyed) return;
      if (response.ok && Array.isArray(data.items)) result = data;
      else {
        panel.classList.remove('is-mixing');
        renderPanel(false);
        summary.textContent = `${typeof data.error === 'string' ? data.error : 'Le mélange n’a pas abouti.'} Le mélange d’avant reste.`;
        summary.dataset.kind = 'error';
        return;
      }
    } catch {
      if (version !== mixVersion || destroyed) return;
      panel.classList.remove('is-mixing');
      renderPanel(false);
      summary.textContent = 'Le mélange n’a pas répondu. Refais un geste pour relancer.';
      summary.dataset.kind = 'error';
      return;
    }
    clearTimeout(timer);
    panel.classList.remove('is-mixing');
    state.result = result;
    if (basePl) collect(result.items);
    save();
    renderAll(true);
    fillQueue(); // sans couper ce qui joue, et sans lancer la lecture
  }

  cleanups.push(dz.on('track', (track) => { currentId = track?.id ?? null; renderPanel(false); }));
  cleanups.push(dz.on('play', () => renderPanel(false)));
  cleanups.push(dz.on('pause', () => renderPanel(false)));

  // ---- Nouvelle soirée (deux clics) ----
  let resetArmed = 0;
  reset.addEventListener('click', () => {
    if (resetArmed) {
      clearTimeout(resetArmed); resetArmed = 0;
      reset.textContent = 'Nouvelle soirée'; reset.classList.remove('is-armed');
      mixVersion += 1;
      const suggestions = state.shelf.filter((x) => !x.memberId).map((x) => ({...x, taken: false}));
      state = emptyState();
      state.shelf = suggestions;
      naming = false;
      save(); renderFriends(); renderAll(); loadSuggestions();
      return;
    }
    reset.textContent = 'Tout effacer ?';
    reset.classList.add('is-armed');
    resetArmed = setTimeout(() => { resetArmed = 0; reset.textContent = 'Nouvelle soirée'; reset.classList.remove('is-armed'); }, 3000);
  });
  cleanups.push(() => { clearTimeout(resetArmed); clearTimeout(searchTimer); searchController?.abort(); });

  // ---- Suggestions de l'étagère : les trois sons de la démo, puis des titres de l'accueil du socle ----
  /** « Récemment écoutés » : ce que la page a fait écouter, rien d'une autre séance. Le titre en cours, puis les
   *  titres de la playlist invitée ; à défaut, les titres phares des artistes favoris du profil. */
  async function loadSuggestions() {
    if (state.shelf.length >= 5) return;
    const found = [];
    const now = fromSocle(dz.current?.());
    if (now) found.push(now);
    found.push(...baseTracks.slice(0, 8));
    if (found.length < 5) {
      try {
        const home = await dz.data.getHome();
        for (const a of home?.favoriteArtists || []) { const t = fromApi(a.top?.[0]); if (t) found.push(t); if (found.length >= 8) break; }
      } catch { /* accueil indisponible */ }
    }
    if (destroyed) return;
    const artists = new Set(state.shelf.map((x) => x.track.artist?.name));
    for (const t of found) {
      if (state.shelf.length >= 5) break;
      if (state.shelf.some((x) => x.track.id === t.id) || artists.has(t.artist?.name)) continue; // un son par artiste
      state.shelf.push({track: t, memberId: null, taken: false}); artists.add(t.artist?.name); warm(t.id);
    }
    save();
    renderShelf();
  }

  renderFriends();
  renderAll();
  ready = true;
  fit();
  if (!remoteId) loadSuggestions();
  if (state.seeds.length >= 2) mix(); // les extraits signés expirent : on recalcule au retour

  return () => {
    destroyed = true;
    for (const fn of cleanups.reverse()) { try { fn?.(); } catch { /* démontage best effort */ } }
    root.replaceChildren();
  };
}

// La soirée dans la réplique Deezer (#/soiree) : tout se fait en direct. Le présentateur tape le son de chaque pote,
// ou un mot (« cuivres »), la playlist se recompose et remplit la vraie file d'attente du socle.
// La galaxie occupe la page ; en bas, une barre (le tour, la recherche) et la rangée des pochettes dans l'ordre d'écoute.
// Contrat du socle : track1/public/socle/README.md. Le mix : /room/mix-client.js.
import {createMap} from '/map/map.js';
import {colors, genreColors} from '/room/brand/kit/tokens.js';
import {mountBeat, levelsFake} from '/room/brand/kit/beat.js';
import {createMixClient, loadWords, FALLBACK_WORDS} from '/room/mix-client.js';

const STORE_KEY = 'deezer-soiree-socle-v1';
const MAX_FRIENDS = 12;
const MAX_ITEMS = 5; // sons et mots par pote
const MAX_NAME = 24;
const FRIEND_COLORS = [
  colors.orange, colors.teal, colors.acid, genreColors.Pop, genreColors.Dance, genreColors.Afro,
  genreColors.Rock, colors.purple300, genreColors.Latino, genreColors.Jazz, genreColors.Reggae, genreColors.Alternative,
];
const DEFAULT_FRIENDS = [
  {id: 'moi', name: 'Moi', color: FRIEND_COLORS[0]},
  {id: 'bia', name: 'Bia', color: FRIEND_COLORS[1]},
  {id: 'caio', name: 'Caio', color: FRIEND_COLORS[2]},
];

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

const emptyState = () => ({
  friends: DEFAULT_FRIENDS.map((f) => ({...f})), turn: 'moi',
  seeds: [], words: [], removed: [], // seeds : {track, memberId, addedAt} ; words : {word, label, memberId, addedAt}
  playlist: [], summary: '', route: [], source: '', tuning: null,
});
function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (saved && Array.isArray(saved.friends) && saved.friends.length && Array.isArray(saved.seeds)) {
      const s = {...emptyState(), ...saved};
      for (const k of ['words', 'removed', 'playlist', 'route']) if (!Array.isArray(s[k])) s[k] = [];
      return s;
    }
  } catch { /* stockage indisponible ou abîmé : on repart à zéro */ }
  return emptyState();
}

/** Un titre de la salle (pochette en URL) dans la forme du socle (album.md5). */
function toDz(track) {
  const md5 = /\/cover\/([0-9a-f]{32})\//.exec(track.album?.cover || '')?.[1] || '';
  return {
    id: track.id, title: track.title, artist: {id: track.artist.id, name: track.artist.name}, preview: track.preview,
    album: {id: track.album?.id, title: track.album?.title || '', md5, cover: track.album?.cover || ''}, duration: track.duration,
  };
}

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
    if (handed.ok) return 'server';
    // Le serveur ne sait pas encore le prendre : le navigateur demande trackMix avec sa session.
    const {ensureSession} = await import('/room/player.js');
    await ensureSession();
    return 'browser';
  } catch { return 'anonymous'; }
}

export function mount(root, dz) {
  const img = (url) => (url ? dz.data.img(url) : ''); // images par le relais du socle (CSP : localhost seulement)
  let state = loadState();
  const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* navigation privée */ } };
  const cleanups = [];
  let destroyed = false;

  // ---- Styles du lot : un <link> posé au montage, retiré au démontage ----
  const link = h('link', {rel: 'stylesheet', href: '/room/socle.css'});
  link.dataset.roomSocle = '';
  document.head.append(link);
  cleanups.push(() => link.remove());

  // ---- La page ----
  const mapBox = h('div', {class: 'sx-map'});
  const line = h('p', {class: 'sx-line', role: 'status'});
  const lineBeat = h('span', {class: 'sx-line__beat'});
  const lineText = h('span', {class: 'sx-line__text'});
  line.append(lineBeat, lineText);
  const beat = mountBeat(lineBeat, {bars: 4});
  beat.stop();
  const friendsBox = h('div', {class: 'sx-friends'});
  const input = h('input', {class: 'sx-input', type: 'text', maxLength: 80, autocomplete: 'off', spellcheck: false, 'aria-label': 'Ajoute un son ou un mot'});
  const pop = h('div', {class: 'sx-pop', hidden: true});
  const bar = h('div', {class: 'sx-bar'}, friendsBox, h('div', {class: 'sx-field'}, searchIcon(), input), pop);
  const row = h('div', {class: 'sx-row', 'aria-label': 'La playlist de la soirée, dans l’ordre d’écoute'});
  const reset = h('button', {type: 'button', class: 'sx-reset'}, 'Nouvelle soirée');
  const page = h('div', {class: 'sx-page'}, mapBox, reset, h('div', {class: 'sx-dock'}, line, bar, row));
  root.replaceChildren(page);

  // La galaxie remplit toute la zone de page, entre la barre du haut et le lecteur.
  function fit() {
    const parent = page.offsetParent;
    if (!parent) return;
    const top = root.parentElement.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop;
    page.style.setProperty('--sx-top', `${Math.max(0, top)}px`);
  }
  fit();
  window.addEventListener('resize', fit);
  cleanups.push(() => window.removeEventListener('resize', fit));

  // ---- La carte ----
  const map = createMap(mapBox, {dataUrl: '/map/data/map.json'});
  const previousMap = window.map;
  window.map = map;
  cleanups.push(() => { try { map.destroy(); } catch { /* déjà détruite */ } if (window.map === map) window.map = previousMap; });
  const onMap = (artistId) => { try { return Boolean(map.artist(artistId)); } catch { return false; } };
  const flyIfThere = (artistId) => { if (onMap(artistId)) map.flyTo(artistId).catch(() => {}); };
  // La carte joue ses extraits au survol : elle baisse le lecteur du socle pendant ce temps, et un clic passe par lui.
  const hadPlayer = Object.prototype.hasOwnProperty.call(window, 'player');
  const previousPlayer = hadPlayer ? window.player : undefined;
  window.player = {
    duck: (on) => { dz.audio.volume = on ? 0.2 : 1; },
    play: async (trackId) => { const t = await dz.data.api(`track/${trackId}`); if (t?.id) { dz.playNext([t]); dz.next(); } },
  };
  cleanups.push(() => { if (hadPlayer) window.player = previousPlayer; else delete window.player; dz.audio.volume = 1; });

  function feedMap(animate) {
    for (const f of state.friends) {
      try { map.setMine(state.seeds.filter((s) => s.memberId === f.id).map((s) => s.track.artist.id), f.color); } catch { /* carte pas prête */ }
    }
    const route = (state.route || []).filter(onMap);
    map.showRoute(route, {animate, fit: animate}).catch(() => {});
  }

  // ---- La ligne : synthèse, raison du titre en cours ou état du mix, une seule à la fois ----
  function setLine(text, kind = 'info') {
    lineText.textContent = text || '';
    line.dataset.kind = kind;
    line.hidden = !text;
    if (kind === 'mixing') beat.follow(levelsFake(140)); else beat.stop();
  }

  // ---- Le tour et les potes ----
  const friendById = (id) => state.friends.find((f) => f.id === id);
  const itemsOf = (id) => state.seeds.filter((s) => s.memberId === id).length + state.words.filter((w) => w.memberId === id).length;
  const turnFriend = () => friendById(state.turn) || state.friends[0];
  let naming = false; // le champ sert à taper le prénom d'un nouveau pote

  function passTurn() {
    const i = state.friends.findIndex((f) => f.id === turnFriend().id);
    state.turn = state.friends[(i + 1) % state.friends.length].id;
  }

  function renderFriends() {
    const current = turnFriend();
    friendsBox.replaceChildren(
      ...state.friends.map((f) => {
        const on = f.id === current.id && !naming;
        return h('button', {
          type: 'button', class: `sx-friend${on ? ' is-turn' : ''}`, vars: {'--friend': f.color},
          'aria-label': on ? `C’est le tour de ${f.name}` : `Donner le tour à ${f.name}`, title: f.name,
          onclick: () => { naming = false; state.turn = f.id; save(); renderFriends(); input.focus(); },
        }, h('span', {class: 'sx-friend__dot'}, f.name.charAt(0).toUpperCase()), on ? h('span', {class: 'sx-friend__name'}, f.name) : null);
      }),
      state.friends.length < MAX_FRIENDS
        ? h('button', {type: 'button', class: `sx-add${naming ? ' is-on' : ''}`, 'aria-label': 'Ajouter un pote', title: 'Ajouter un pote', onclick: startNaming}, '+')
        : null,
    );
    input.placeholder = naming ? 'Le prénom du nouveau pote' : `${current.name}, ajoute un son ou un mot`;
    bar.style.setProperty('--friend', naming ? colors.white : current.color);
  }

  function startNaming() {
    naming = true;
    input.value = '';
    closePop();
    renderFriends();
    input.focus();
  }
  function addFriend(raw) {
    const name = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!name) return showPopMessage('Écris un prénom.');
    if ([...name].length > MAX_NAME) return showPopMessage(`${MAX_NAME} caractères au plus.`);
    const existing = state.friends.find((f) => f.name.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'));
    if (existing) { state.turn = existing.id; }
    else {
      if (state.friends.length >= MAX_FRIENDS) return showPopMessage('La soirée est pleine.');
      const used = new Set(state.friends.map((f) => f.color));
      const color = FRIEND_COLORS.find((c) => !used.has(c)) || FRIEND_COLORS[state.friends.length % FRIEND_COLORS.length];
      const friend = {id: `p-${Date.now().toString(36)}`, name, color};
      state.friends.push(friend);
      state.turn = friend.id;
    }
    naming = false;
    input.value = '';
    closePop();
    save();
    renderFriends();
  }

  // ---- La recherche et les mots ----
  let words = FALLBACK_WORDS;
  loadWords().then((list) => { words = list; });
  let results = [];
  let active = -1; // l'entrée choisie au clavier : un résultat, ou la dernière ligne « Utiliser comme mot »
  let popMessage = '';
  let searchTimer = 0;
  let searchVersion = 0;
  let searchController = null;

  function closePop() { pop.hidden = true; results = []; active = -1; popMessage = ''; }
  function showPopMessage(text) { popMessage = text; renderPop(true); }

  function renderPop(force = false) {
    const q = input.value.trim();
    if (naming) {
      pop.hidden = !popMessage;
      pop.replaceChildren(...(popMessage ? [h('p', {class: 'sx-pop__msg'}, popMessage)] : []));
      return;
    }
    if (!force && document.activeElement !== input) { pop.hidden = true; return; }
    const friend = turnFriend();
    const full = itemsOf(friend.id) >= MAX_ITEMS;
    const items = [];
    results.slice(0, 6).forEach((t, i) => {
      const there = state.seeds.some((s) => s.track.id === t.id);
      items.push(h('button', {
        type: 'button', class: `sx-result${i === active ? ' is-active' : ''}`, disabled: there || full,
        onpointerdown: (e) => e.preventDefault(), onclick: () => addSeed(t),
      },
      h('img', {class: 'sx-result__cover', src: img(t.album?.cover), alt: ''}),
      h('span', {class: 'sx-result__text'}, h('span', {class: 'sx-result__title'}, t.title), h('span', {class: 'sx-result__artist'}, t.artist?.name || '')),
      h('span', {class: 'sx-result__add'}, there ? 'déjà là' : 'Ajouter')));
    });
    if (q) {
      items.push(h('button', {
        type: 'button', class: `sx-result sx-result--word${active === results.slice(0, 6).length ? ' is-active' : ''}`, disabled: full,
        onpointerdown: (e) => e.preventDefault(), onclick: () => addFreeWord(q),
      }, h('span', {class: 'sx-word-glyph', 'aria-hidden': 'true'}, 'Aa'), h('span', {class: 'sx-result__text'}, h('span', {class: 'sx-result__title'}, `Utiliser comme mot : « ${q} »`))));
    }
    const chips = h('div', {class: 'sx-chips'}, h('span', {class: 'sx-chips__label'}, 'Un mot'),
      words.map((w) => h('button', {
        type: 'button', class: 'sx-chip', disabled: full || state.words.some((x) => x.memberId === friend.id && x.word === w.id),
        onpointerdown: (e) => e.preventDefault(), onclick: () => addWord(w),
      }, w.label)));
    pop.replaceChildren(...[
      ...items,
      popMessage ? h('p', {class: 'sx-pop__msg'}, popMessage) : null,
      full ? h('p', {class: 'sx-pop__msg'}, `${friend.name} a déjà ${MAX_ITEMS} ajouts : passe à un autre pote.`) : null,
      chips,
    ].filter(Boolean));
    pop.hidden = false;
  }

  async function search(q) {
    const version = ++searchVersion;
    searchController?.abort();
    if (!q) { results = []; renderPop(); return; }
    const controller = new AbortController();
    searchController = controller;
    try {
      const response = await fetch(`/room/api/search?q=${encodeURIComponent(q.slice(0, 80))}`, {signal: controller.signal, credentials: 'same-origin'});
      const data = await response.json().catch(() => ({}));
      if (version !== searchVersion || destroyed) return;
      results = response.ok && Array.isArray(data.tracks) ? data.tracks : [];
      popMessage = response.ok ? (results.length ? '' : 'Aucun titre : Entrée pour l’utiliser comme mot.') : (data.error || 'La recherche n’a pas abouti.');
      active = -1;
    } catch (error) {
      if (error?.name === 'AbortError' || version !== searchVersion) return;
      results = [];
      popMessage = 'La recherche n’a pas abouti.';
    }
    renderPop();
  }

  input.addEventListener('input', () => {
    popMessage = '';
    if (naming) { renderPop(); return; }
    clearTimeout(searchTimer);
    const q = input.value.trim();
    searchTimer = setTimeout(() => search(q), 250);
    if (!q) { results = []; renderPop(); }
  });
  input.addEventListener('focus', () => { if (!naming) renderPop(); });
  input.addEventListener('blur', () => { pop.hidden = true; });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { if (naming) { naming = false; renderFriends(); } input.value = ''; closePop(); return; }
    if (naming) { if (event.key === 'Enter') { event.preventDefault(); addFriend(input.value); } return; }
    const count = results.slice(0, 6).length + (input.value.trim() ? 1 : 0);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!count) return;
      active = event.key === 'ArrowDown' ? (active + 1) % count : (active <= 0 ? count - 1 : active - 1);
      renderPop();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      if (active >= 0 && active < results.slice(0, 6).length) addSeed(results[active]);
      else addFreeWord(q); // Entrée sans résultat choisi : c'est un mot
    }
  });

  function afterAdd(message) {
    clearTimeout(searchTimer);
    searchVersion += 1;
    input.value = '';
    closePop();
    passTurn();
    save();
    renderFriends();
    renderRow();
    setLine(message);
    remix(true);
    input.focus();
  }

  function addSeed(track) {
    const friend = turnFriend();
    if (!track?.id || state.seeds.some((s) => s.track.id === track.id)) return;
    if (itemsOf(friend.id) >= MAX_ITEMS) return showPopMessage(`${friend.name} a déjà ${MAX_ITEMS} ajouts.`);
    state.seeds.push({track, memberId: friend.id, addedAt: Date.now()});
    try { map.setMine(state.seeds.filter((s) => s.memberId === friend.id).map((s) => s.track.artist.id), friend.color); } catch { /* carte pas prête */ }
    flyIfThere(track.artist.id);
    afterAdd(`${friend.name} met « ${track.title} »`);
  }

  function addWord(word) {
    const friend = turnFriend();
    if (state.words.some((w) => w.memberId === friend.id && w.word === word.id)) return;
    if (itemsOf(friend.id) >= MAX_ITEMS) return showPopMessage(`${friend.name} a déjà ${MAX_ITEMS} ajouts.`);
    state.words.push({word: word.id, label: word.label, memberId: friend.id, addedAt: Date.now()});
    afterAdd(`${friend.name} veut « ${word.label.toLocaleLowerCase('fr')} »`);
  }

  const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  /** Un mot tapé librement : le serveur le comprend (et le traduit) ou dit pourquoi non. */
  async function addFreeWord(q) {
    const chip = words.find((w) => fold(w.id) === fold(q) || fold(w.label) === fold(q));
    showPopMessage(`« ${q} » : je cherche ce que ça veut dire…`);
    try {
      const response = await fetch(`/room/api/word?q=${encodeURIComponent(q.slice(0, 80))}`, {credentials: 'same-origin'});
      const data = await response.json().catch(() => ({}));
      if (destroyed) return;
      if (response.ok) {
        const w = data.word && typeof data.word === 'object' ? data.word : data;
        if (typeof w?.id === 'string' && w.id) return addWord({id: w.id, label: typeof w.label === 'string' && w.label ? w.label : q});
      }
      if (response.status === 400 && typeof data.error === 'string') return showPopMessage(data.error);
      if (chip) return addWord(chip);
      showPopMessage(typeof data.error === 'string' ? data.error : 'Ce mot n’est pas encore compris : choisis une puce.');
    } catch {
      if (chip) return addWord(chip);
      showPopMessage('Ce mot n’est pas encore compris : choisis une puce.');
    }
  }

  // ---- La rangée des pochettes ----
  let currentId = dz.current()?.id ?? null;
  function renderRow() {
    const wordChips = state.words.map((w) => {
      const f = friendById(w.memberId);
      return h('span', {class: 'sx-wordtag', vars: {'--friend': f?.color || colors.purple}},
        h('span', {class: 'sx-wordtag__label'}, w.label),
        h('button', {type: 'button', class: 'sx-x', 'aria-label': `Retirer le mot ${w.label}`, title: 'Retirer', onclick: () => removeWord(w)}, '×'));
    });
    const covers = state.playlist.map((item, index) => {
      const ids = (item.memberIds || []).map(friendById).filter(Boolean);
      const c1 = ids[0]?.color || colors.purple;
      const c2 = ids[1]?.color || c1;
      const on = item.track.id === currentId;
      return h('div', {class: `sx-cover${item.seed ? ' is-seed' : ' is-bridge'}${on ? ' is-current' : ''}`, vars: {'--c1': c1, '--c2': c2}},
        h('button', {
          type: 'button', class: 'sx-cover__btn', title: `${item.track.title} · ${item.track.artist?.name || ''}`,
          'aria-label': `Lire ${item.track.title}`, onclick: () => playAt(index),
        }, h('img', {src: img(item.track.album?.cover), alt: ''})),
        item.seed ? null : h('button', {type: 'button', class: 'sx-x sx-cover__x', 'aria-label': `Retirer ${item.track.title}`, title: 'Retirer ce pont', onclick: () => removeBridge(item.track.id)}, '×'));
    });
    const empty = !covers.length && !wordChips.length
      ? [h('p', {class: 'sx-row__empty'}, 'Chacun met un son : la playlist de la soirée se dessine ici.')]
      : [];
    row.replaceChildren(...wordChips, ...covers, ...empty);
    row.querySelector('.is-current')?.scrollIntoView({block: 'nearest', inline: 'center', behavior: 'smooth'});
  }

  function removeBridge(trackId) {
    if (state.removed.includes(trackId)) return;
    state.removed.push(trackId);
    state.playlist = state.playlist.filter((item) => item.track.id !== trackId);
    save();
    renderRow();
    remix(false);
  }
  function removeWord(word) {
    state.words = state.words.filter((w) => w !== word);
    save();
    renderRow();
    remix(false);
  }

  // ---- La file d'attente du socle ----
  let queueOwned = false; // la file du socle porte la playlist de la soirée
  const dzTracks = () => state.playlist.map((item) => toDz(item.track));
  function playAt(index) {
    const tracks = dzTracks();
    if (!tracks[index]) return;
    dz.queue(tracks, {play: true, startIndex: index});
    queueOwned = true;
  }
  /** Remplit la file : au premier mix elle joue ; ensuite le titre en cours reste et la suite est remplacée. */
  function fillQueue(start) {
    const tracks = dzTracks();
    if (!tracks.length) return;
    const current = dz.current();
    if (!queueOwned || !current || !dz.isPlaying()) {
      dz.queue(tracks, start ? {play: true, startIndex: 0} : {startIndex: 0});
      queueOwned = true;
      return;
    }
    const at = tracks.findIndex((t) => t.id === current.id);
    const rest = at >= 0 ? tracks.slice(at + 1) : tracks.filter((t) => t.id !== current.id);
    dz.queue([current, ...rest], {startIndex: 0});
  }

  // ---- Le mix ----
  let tokenMode = 'anonymous';
  const tokenReady = shareTeamToken().then((mode) => { tokenMode = mode; });
  const mixClient = createMixClient({waitFor: () => tokenReady, browserMix: () => tokenMode === 'browser'});
  cleanups.push(() => mixClient.cancel());

  async function remix(fromUser) {
    if (!state.seeds.length) {
      mixClient.cancel();
      Object.assign(state, {playlist: [], summary: '', route: [], source: '', tuning: null});
      save();
      renderRow();
      feedMap(false);
      setLine(state.words.length ? 'Il faut au moins un son pour composer la playlist.' : '');
      return;
    }
    setLine('le mix se recompose…', 'mixing');
    let data;
    try {
      data = await mixClient.run({
        members: state.friends,
        seeds: state.seeds.map((s) => ({trackId: s.track.id, memberId: s.memberId})),
        words: state.words.map((w) => ({word: w.word, memberId: w.memberId})),
        removed: state.removed,
      });
    } catch (error) {
      if (!destroyed) setLine(`${error.message || 'Le mix n’a pas abouti.'} La playlist d’avant reste.`, 'error');
      return;
    }
    if (!data || destroyed) return; // un mix plus récent est parti
    const removed = new Set(state.removed);
    const kept = data.playlist.filter((item) => item.seed || !removed.has(item.track.id));
    state.playlist = kept;
    state.summary = typeof data.summary === 'string' ? data.summary : '';
    state.route = kept.length === data.playlist.length && Array.isArray(data.route) ? data.route : kept.map((item) => item.track.artist.id);
    state.source = typeof data.source === 'string' ? data.source : '';
    state.tuning = data.tuning && typeof data.tuning === 'object' ? data.tuning : null;
    save();
    renderRow();
    feedMap(true);
    fillQueue(fromUser);
    // L'écoute (CLAP) peut manquer : on le dit plutôt que de laisser croire que le mot a joué.
    const unheard = state.words.length > 0 && state.tuning?.applied !== true;
    setLine(unheard ? `l’écoute n’est pas disponible : ${state.words.length > 1 ? 'les mots n’ont' : 'le mot n’a'} rien changé` : state.summary, 'summary');
  }

  // ---- Le titre en cours : il s'allume dans la rangée, la carte vole vers lui, sa raison s'affiche ----
  cleanups.push(dz.on('track', (track) => {
    currentId = track?.id ?? null;
    for (const el of row.querySelectorAll('.sx-cover')) el.classList.remove('is-current');
    const index = state.playlist.findIndex((item) => item.track.id === currentId);
    if (index < 0) return;
    row.querySelectorAll('.sx-cover')[index]?.classList.add('is-current');
    row.querySelectorAll('.sx-cover')[index]?.scrollIntoView({block: 'nearest', inline: 'center', behavior: 'smooth'});
    const item = state.playlist[index];
    flyIfThere(item.track.artist.id);
    if (item.reason && line.dataset.kind !== 'mixing') setLine(item.reason, 'reason');
  }));

  // ---- Nouvelle soirée (deux clics, un faux geste ne casse rien) ----
  let resetArmed = 0;
  reset.addEventListener('click', () => {
    if (resetArmed) {
      clearTimeout(resetArmed);
      resetArmed = 0;
      reset.textContent = 'Nouvelle soirée';
      reset.classList.remove('is-armed');
      mixClient.cancel();
      state = emptyState();
      naming = false;
      save();
      renderFriends();
      renderRow();
      feedMap(false);
      setLine('');
      input.value = '';
      input.focus();
      return;
    }
    reset.textContent = 'Tout effacer ?';
    reset.classList.add('is-armed');
    resetArmed = setTimeout(() => { resetArmed = 0; reset.textContent = 'Nouvelle soirée'; reset.classList.remove('is-armed'); }, 3000);
  });
  cleanups.push(() => { clearTimeout(resetArmed); clearTimeout(searchTimer); searchController?.abort(); });

  // ---- Premier rendu ----
  renderFriends();
  renderRow();
  setLine(state.playlist.length ? state.summary : '');
  map.ready.then(() => { if (!destroyed) feedMap(false); }).catch(() => {});
  if (state.seeds.length) remix(false); // les extraits signés expirent : on recalcule au retour
  input.focus();

  return () => {
    destroyed = true;
    for (const fn of cleanups.reverse()) { try { fn?.(); } catch { /* démontage best effort */ } }
    root.replaceChildren();
  };
}

function searchIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'sx-field__icon');
  svg.setAttribute('aria-hidden', 'true');
  const c = document.createElementNS(ns, 'circle');
  c.setAttribute('cx', '11'); c.setAttribute('cy', '11'); c.setAttribute('r', '7');
  const l = document.createElementNS(ns, 'path');
  l.setAttribute('d', 'M16.5 16.5 L21 21');
  for (const el of [c, l]) { el.setAttribute('fill', 'none'); el.setAttribute('stroke', 'currentColor'); el.setAttribute('stroke-width', '2'); el.setAttribute('stroke-linecap', 'round'); }
  svg.append(c, l);
  return svg;
}

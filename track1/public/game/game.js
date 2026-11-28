// L'écran du jeu « Que t'évoque ce son ? », un nouveau mode du Blind test : le présentateur et trois potes simulés,
// autour d'un seul écran, le soir de l'arrivée à São Paulo (kickoff/pitch-fil-rouge.md, étape 5).
// mountGame(root, { say, player, img, socle, demo }) : `say` vient du lot voix (#15), `player` et `img` du socle (#10),
// tous facultatifs ; `socle` adapte la mise en page à la réplique Deezer ; `demo` saute l'accueil et resserre les délais.
// Rend { game, destroy() }.
import { createGame } from './engine.js';
import { PLAYERS, PROMPTS, PICKABLE, MODE_TITLE } from './content.js';
import { TOKENS } from './tokens.js';
import { createVoice, speechMs, playNote } from './voice.js';
import { createMusic } from './music.js';
import { mountBeat, levelsFromMedia, levelsFake, levelsSilent } from '/brand/kit/beat.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const duration = (ms) => { const t = Math.round(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const points = (n) => `${n} pt${n > 1 ? 's' : ''}`;
const names = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} et ${list.at(-1)}`);

// Aplats des tuiles et des autocollants « ? », dans l'ordre des captures du Blind test (classes de game.css).
const TILES = ['blue', 'acid', 'teal'];
const STICKERS = ['pink', 'purple', 'orange', 'teal', 'acid', 'blue'];
const STICKER_SPOTS = [['tl', 'br'], ['tr', 'bl'], ['tl', 'tr', 'bl'], ['tr', 'br']];
const stickers = (k, avoid) => STICKER_SPOTS[k % STICKER_SPOTS.length]
  .map((spot, j) => {
    const color = STICKERS.filter((c) => c !== avoid)[(k * 2 + j) % (STICKERS.length - 1)];
    return `<span class="st st--${color} st--${spot}" aria-hidden="true">?</span>`;
  }).join('');
const TROPHY = '<svg class="trophy" viewBox="0 0 48 48" aria-hidden="true"><path d="M14 6h20v12a10 10 0 0 1-20 0zM14 10H6v4a8 8 0 0 0 8 8M34 10h8v4a8 8 0 0 1-8 8M24 28v8M16 42h16v-6H16z" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/></svg>';

export function mountGame(root, { say, player, img = (url) => url, socle = false, demo = false } = {}) {
  const T = demo ? { ...TOKENS, ...TOKENS.demo } : TOKENS;
  const voice = createVoice({ say });
  const music = createMusic({ player });
  const players = PLAYERS.map((p) => ({ ...p }));
  let game = null;
  let line = { text: '', at: 0 }; // phrase de l'animateur affichée mot à mot
  let ui = {}; // état propre à l'écran (choix en cours, enregistrement)
  let lineTimer = 0;
  let stopped = false; // page quittée : plus rien ne parle ni ne joue

  const me = () => players.find((p) => !p.bot);
  const byId = (id) => players.find((p) => p.id === id);

  // ——— Partie ———

  // Une seule phrase à la fois : une nouvelle phrase remplace la précédente, et seule la dernière remet l'écran au repos.
  async function host(text) {
    const mine = { text, at: performance.now() };
    line = mine;
    renderLine();
    clearInterval(lineTimer);
    lineTimer = setInterval(renderLine, 60);
    if (stopped) return;
    music.duck(true);
    try { await voice.speak(text); } finally {
      await wait(Math.max(0, mine.at + speechMs(text) - performance.now()));
      if (line === mine && !stopped) {
        music.duck(false);
        clearInterval(lineTimer);
        line.at = 0;
        render();
      }
    }
  }

  function start() {
    const name = root.querySelector('#name')?.value.trim();
    if (name) me().name = name.slice(0, 20);
    game = createGame({ players, prompts: PROMPTS, points: T.points });
    game.on('game:turn', onTurn);
    game.on('game:guess', render);
    game.on('game:reveal', onReveal);
    game.on('game:add', () => { ui.fresh = game.state.playlist.length - 1; render(); });
    game.on('game:end', () => { music.stop(); host(`Fin de la partie. ${winnerLine()}`); render(); });
    for (const t of ['game:turn', 'game:guess', 'game:reveal', 'game:add']) game.on(t, (detail) => root.dispatchEvent(new CustomEvent(t, { detail, bubbles: true })));
    game.nextTurn();
  }

  async function onTurn({ who, quietest }) {
    ui = {};
    const p = byId(who);
    render();
    await host(p.bot
      ? `${p.name}, ${quietest ? 'à toi, tu as le moins parlé ce soir' : 'ajoute un son'}. Les autres, devinez ce qu’il lui évoque.`
      : `${p.name}, ajoute un son et écris ce qu’il t’évoque.`);
    if (p.bot && !stopped) {
      await wait(T.botChooseMs);
      pick(game.state.prompt.bot.track);
    }
  }

  // Un pote simulé choisit et les devinettes partent. Le présentateur, lui, choisit le son puis écrit ce qu'il lui
  // évoque (writeNote) : les autres ne devinent qu'ensuite, parmi sa phrase et deux leurres.
  function pick(track) {
    beatLevels();
    if (player?.play) beat.follow(levels);
    music.play(track).then(render);
    if (!byId(game.state.chooser).bot) {
      ui.picked = track;
      render();
      $('note')?.focus();
      return;
    }
    game.choose(game.state.chooser, track);
    startGuesses();
  }

  function startGuesses() {
    const { prompt } = game.state;
    render();
    game.guessers().filter((p) => p.bot).forEach((p, k) => {
      setTimeout(() => { if (stopped) return; game.guess(p.id, prompt.guesses[p.id]); afterGuess(); }, T.botGuessMs[k % T.botGuessMs.length]);
    });
  }

  // Le présentateur écrit librement ce que le son lui évoque (décision de Nicolas, 28 nov.). Sa phrase devient l'une des
  // trois tuiles, à la place de la vraie réponse du scénario ; les deux autres sont des leurres (content.js).
  function writeNote() {
    const text = (ui.text || '').trim().slice(0, T.noteMaxChars);
    if (!text || !ui.picked || game.state.phase !== 'choose') { $('note')?.focus(); return; }
    const { prompt } = game.state;
    const choices = prompt.choices.map((c, k) => (k === prompt.bot.answer ? text : c));
    ui.note = { kind: 'text', text, ms: speechMs(text) };
    game.choose(me().id, ui.picked, choices);
    startGuesses();
    host(`Les autres, laquelle est la phrase de ${me().name} ?`);
  }

  function afterGuess() {
    render();
    if (game.state.phase !== 'answer') return;
    const chooser = byId(game.state.chooser);
    if (chooser.bot) botAnswer(chooser);
    else game.reveal(chooser.id, game.state.prompt.bot.answer, ui.note);
  }

  async function botAnswer(chooser) {
    const { answer, note } = game.state.prompt.bot;
    ui.speaking = note;
    render();
    await host(note);
    ui.speaking = null;
    if (stopped) return;
    game.reveal(chooser.id, answer, { kind: 'text', text: note, ms: speechMs(note) });
  }

  async function onReveal({ points: won }) {
    render();
    const who = Object.keys(won).map((id) => byId(id).name);
    const s = game.state;
    // Au tour du présentateur, l'animateur lit sa phrase à voix haute (Gradium) : c'est elle, la bonne réponse.
    const said = !byId(s.chooser).bot && s.note?.kind === 'text' ? ` ${byId(s.chooser).name} a écrit : « ${s.note.text} ».` : '';
    await host(who.length
      ? `${names(who)} ${who.length > 1 ? 'ont' : 'a'} trouvé.${said} Le son entre dans la playlist de la soirée, avec son souvenir.`
      : `Personne n’a trouvé.${said} Le son entre quand même dans la playlist, avec son souvenir.`);
  }

  function winnerLine() {
    const s = game.state;
    const ranked = [...players].sort((a, b) => s.scores.get(b.id) - s.scores.get(a.id));
    const top = ranked.filter((p) => s.scores.get(p.id) === s.scores.get(ranked[0].id));
    return top.length > 1 ? `Égalité entre ${names(top.map((p) => p.name))}.` : `${top[0].name} gagne.`;
  }

  // La note passe avant le titre (maquette 5).
  async function playEntry(entry) {
    music.stop();
    beatLevels();
    const ok = await playNote(entry.note, voice);
    ui.noteError = ok ? '' : `Le souvenir de ${byId(entry.by).name} n'a pas pu être lu.`;
    await music.play(entry.track);
    render();
  }

  // ——— Rendu ———

  if (socle) root.classList.add('game', 'game--socle');
  root.innerHTML = `
    <header class="top">
      <div><p class="kicker"><span class="pill pill--black">Blind test</span><span class="dz-caption">Nouveau mode · Multijoueur</span></p>
      <h1 class="bt-title">${esc(MODE_TITLE).replace(' ?', '&nbsp;?')}</h1></div>
      <div class="now dz-module" id="now" hidden><img class="dz-cover" id="now-cover" alt=""><span class="dz-module__text"><span class="dz-module__title" id="now-title"></span><span class="dz-module__artist" id="now-artist"></span></span><span class="dz-beat" id="beat"></span></div>
    </header>
    <div class="host dz-voice" data-speaking="false"><span class="host__label dz-eyebrow">Animateur</span><p id="host-line" class="host__line" aria-live="polite"></p><span class="dz-caption host__src" id="host-src"></span></div>
    <section class="stage" id="stage"></section>
    <aside class="group" id="group"></aside>
    <footer class="band" id="band"></footer>`;
  const $ = (id) => root.querySelector(`#${id}`);
  const beat = mountBeat($('beat'), { bars: 5 });
  // levelsFromMedia fait passer l'<audio> par un AudioContext : créé avant tout geste, il resterait suspendu et la
  // musique serait muette. On le crée donc au premier son lancé, qui suit toujours un clic (« Jouer » ou un son).
  let levels = null;
  const beatLevels = () => (levels ??= player?.play ? levelsFake() : levelsFromMedia(music.audio) || levelsFake());
  music.audio.addEventListener('playing', () => beat.follow(beatLevels()));
  music.audio.addEventListener('pause', () => beat.follow(levelsSilent()));

  function renderLine() {
    const el = $('host-line');
    const words = line.text.split(/\s+/).filter(Boolean);
    const shown = line.at ? Math.floor((performance.now() - line.at) / T.wordMs) + 1 : words.length;
    el.innerHTML = words.map((w, k) => `<span class="${k < shown ? 'on' : ''}">${esc(w)}</span>`).join(' ');
    root.querySelector('.host').setAttribute('data-speaking', line.at ? 'true' : 'false');
  }

  const cover = (t, cls = '') => `<img class="dz-cover ${cls}" src="${esc(img(t.cover))}" alt="">`;
  const avatar = (p, size = '') => `<span class="avatar ${size}" data-c="${p.color}">${esc(p.name[0])}</span>`;

  function tilesHtml(interactive) {
    const s = game.state;
    const revealed = s.phase === 'reveal' || s.phase === 'end';
    return `<div class="tiles">${s.prompt.choices.map((c, k) => {
      const by = [...s.guesses].filter(([, g]) => g === k).map(([id]) => byId(id));
      const mine = s.guesses.get(me().id) === k;
      const state = revealed ? (k === s.answer ? 'is-answer' : 'is-out') : mine ? 'is-mine' : '';
      return `<button class="tile tile--${TILES[k % TILES.length]} ${state}" data-choice="${k}" ${interactive ? '' : 'disabled'}>
        ${stickers(k + s.round, TILES[k % TILES.length])}
        <span class="tile__label ${c.length > 24 ? 'tile__label--long' : ''}">${esc(c)}</span>
        <span class="tile__by">${by.map((p) => avatar(p, 'sm')).join('')}</span>
        ${revealed && k === s.answer ? '<span class="tile__badge">Bonne réponse</span>' : ''}</button>`;
    }).join('')}</div>`;
  }

  function stageHtml() {
    if (!game) {
      return `<div class="banner dz-enter-up">
        <div class="banner__text">
          <span class="pill pill--black">Multijoueur</span>
          <h2 class="banner__title">Pour plus de souvenirs entre ami·es</h2>
          <p class="banner__lead">Chacun ajoute un son. Les autres devinent ce qu'il lui évoque, et le souvenir de chacun entre dans la playlist de la soirée.</p>
          <div class="banner__row"><label class="sr-only" for="name">Ton prénom</label><input id="name" class="field field--light" value="${esc(me().name)}" maxlength="20" autocomplete="off">
          <button id="start" class="dz-btn banner__go">Jouer</button></div>
          <p class="banner__note">${players.length} joueurs, dont ${players.filter((p) => p.bot).length} simulés pour la démo.</p>
        </div>
        <div class="banner__deco" aria-hidden="true">${TILES.map((c, k) => `<span class="mini tile--${c}">${stickers(k, c)}<span>?</span></span>`).join('')}</div>
      </div>`;
    }
    const s = game.state;
    const chooser = byId(s.chooser);
    const iChoose = chooser && !chooser.bot;
    if (s.phase === 'end') {
      return `<div class="end"><p class="dz-eyebrow">Fin de la partie</p><h2 class="question">${esc(winnerLine())}</h2>
        <p class="status">${s.playlist.length} sons et ${s.playlist.filter((e) => e.note).length} souvenirs dans la playlist de la soirée.</p>
        <button id="again" class="dz-btn">Rejouer</button></div>`;
    }
    const head = `<p class="dz-eyebrow">Tour ${s.round} · ${esc(chooser.name)}</p>`;
    if (s.phase === 'choose') {
      if (!iChoose) {
        return `${head}<h2 class="question">${esc(chooser.name)} choisit un son…</h2>
          <div class="waiting tile tile--blue">${stickers(s.round, 'blue')}${avatar(chooser, 'xl pulse')}</div>`;
      }
      if (ui.picked) {
        return `${head}<h2 class="question song">${cover(ui.picked, 'song__cover')}<span>${esc(ui.picked.title)}<span class="song__artist">${esc(ui.picked.artist)}</span></span></h2>
          <form class="answer" id="note-form" autocomplete="off">
            <label class="sr-only" for="note">Ce que ce son t’évoque</label>
            <input id="note" class="field answer__field" maxlength="${T.noteMaxChars}" placeholder="Écris ce que ce son t’évoque" value="${esc(ui.text || '')}">
            <button id="send-note" class="dz-btn" type="submit">Valider</button>
          </form>
          <p class="dz-caption">Les autres chercheront ta phrase parmi trois réponses.</p>`;
      }
      return `<p class="dz-eyebrow">Tour ${s.round} · ${esc(chooser.name)} · les ${PICKABLE.length} sons du voyage, préparés pour la démo</p><h2 class="question">Ajoute un son</h2>
        <ul class="picks">${PICKABLE.map((t) => `<li><button class="pick" data-track="${t.id}">${cover(t)}<span class="pick__title">${esc(t.title)}</span><span class="pick__artist">${esc(t.artist)}</span></button></li>`).join('')}</ul>`;
    }
    // La question est le titre du mode : au-dessus des tuiles, on montre le son qui joue.
    const question = `<h2 class="question song">${cover(s.track, 'song__cover')}<span>${esc(s.track.title)}<span class="song__artist">${esc(s.track.artist)}</span></span></h2>`;
    if (s.phase === 'guess') {
      const iGuess = !iChoose && !s.guesses.has(me().id);
      return `${head}${question}${tilesHtml(iGuess)}
        <p class="status" data-testid="guess-count">${iChoose ? 'Les autres devinent' : iGuess ? 'Touche ta réponse' : 'Les autres finissent'} · ${s.guesses.size} / ${game.guessers().length}</p>`;
    }
    if (s.phase === 'answer') {
      if (!iChoose) {
        return `${head}${question}${tilesHtml(false)}<p class="status quote">${avatar(chooser, 'sm')} ${ui.speaking ? esc(ui.speaking) : `${esc(chooser.name)} raconte…`}</p>`;
      }
      return `${head}${question}${tilesHtml(false)}`;
    }
    const won = [...s.guesses].filter(([, g]) => g === s.answer).map(([id]) => id);
    const said = s.note?.kind === 'text' && s.note.text !== s.prompt.choices[s.answer] ? `<p class="status quote" data-testid="note">${avatar(chooser, 'sm')} « ${esc(s.note.text)} »</p>` : '';
    return `${head}${question}${tilesHtml(false)}${said}
      <div class="reveal-row"><p class="result" data-testid="result">${won.length ? `${esc(names(won.map((id) => byId(id).name)))} : +${T.points.rightGuess} point` : 'Personne n’a trouvé'}</p>
      <button id="next" class="dz-btn" ${line.at ? 'disabled' : ''}>${s.round >= players.length ? 'Voir les scores' : 'Tour suivant'}</button></div>`;
  }

  function bandHtml() {
    const s = game?.state;
    const ranked = s?.phase === 'end' ? [...players].sort((a, b) => s.scores.get(b.id) - s.scores.get(a.id)) : players;
    return `${TROPHY}<div class="band__title"><b>Scores</b><span>Soirée à São Paulo</span></div>
      <ol class="scores ${s?.phase === 'end' ? 'ranking' : ''}">${ranked.map((p) => `<li class="${s?.chooser === p.id && s.phase !== 'end' ? 'is-turn' : ''} ${s?.phase === 'end' && s.scores.get(p.id) === s.scores.get(ranked[0].id) ? 'is-top' : ''}" data-player="${p.id}">${avatar(p)}<span>${esc(p.name)}${p.bot ? '' : '<span class="me-tag"> (toi)</span>'}</span><b data-testid="score-${p.id}">${points(s ? s.scores.get(p.id) : 0)}</b></li>`).join('')}</ol>`;
  }

  function playlistHtml() {
    const list = game?.state.playlist || [];
    return `<p class="dz-eyebrow">Playlist de la soirée</p>
      <ol class="group-list" data-testid="playlist">${list.map((e, k) => `<li class="dz-row ${k === ui.fresh ? 'fresh' : ''}" data-entry="${k}" title="${esc(e.reason)}">${cover(e.track)}
        <span class="dz-module__text"><span class="dz-module__title">${esc(e.track.title)}</span><span class="dz-module__artist">${esc(e.track.artist)}</span>
        <span class="tag" data-c="${byId(e.by).color}">${esc(byId(e.by).name)}${!e.note ? ' · sans souvenir' : e.note.kind === 'text' ? ` · « ${esc(e.note.text)} »` : ` · souvenir ${duration(e.note.ms)}`}</span></span>
        <button class="dz-play play-entry" data-entry="${k}" aria-label="Écouter le souvenir puis le son"><svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg></button></li>`).join('')
        || '<li class="dz-caption empty">Chaque son arrive ici avec son souvenir.</li>'}</ol>
      ${music.error ? `<p class="dz-caption warn">${esc(music.error)}</p>` : ''}
      ${ui.noteError ? `<p class="dz-caption warn">${esc(ui.noteError)}</p>` : ''}`;
  }

  function render() {
    const typing = document.activeElement?.id === 'note' ? document.activeElement.selectionStart : null;
    const t = music.current;
    $('now').hidden = !t;
    if (t) { $('now-cover').src = img(t.cover); $('now-title').textContent = t.title; $('now-artist').textContent = t.artist; }
    $('host-src').textContent = voice.degraded || (voice.source === 'gradium' ? 'Gradium' : voice.source === 'navigateur' ? 'voix du navigateur' : 'texte seul');
    $('stage').innerHTML = stageHtml();
    root.dataset.phase = game?.state.phase || 'lobby';
    $('band').innerHTML = bandHtml();
    $('group').innerHTML = playlistHtml();
    ui.fresh = null; // l'arrivée d'un son ne s'anime qu'une fois
    // La CSP refuse les attributs style : les couleurs des joueurs passent par le CSSOM.
    for (const el of root.querySelectorAll('[data-c]')) el.style.setProperty('--c', el.dataset.c);
    renderLine();
    const field = $('note');
    if (field && typing != null) { field.focus(); field.setSelectionRange(typing, typing); }
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.id === 'start') start();
    else if (b.id === 'again') {
      for (const entry of game.state.playlist) if (entry.note?.kind === 'voice') URL.revokeObjectURL(entry.note.url);
      game = null; ui = {}; music.current = null; render();
    }
    else if (b.id === 'next') game.nextTurn();
    else if (b.classList.contains('pick')) pick(PICKABLE.find((t) => String(t.id) === b.dataset.track));
    else if (b.classList.contains('play-entry')) playEntry(game.state.playlist[Number(b.dataset.entry)]);
    else if (b.dataset.choice != null) {
      const k = Number(b.dataset.choice);
      if (game.state.phase === 'guess') { game.guess(me().id, k); afterGuess(); }
    }
  });
  root.addEventListener('input', (e) => { if (e.target.id === 'note') ui.text = e.target.value; });
  root.addEventListener('submit', (e) => { if (e.target.id === 'note-form') { e.preventDefault(); writeNote(); } });

  render();
  if (demo) start();
  return {
    get game() { return game; },
    /** Quitte la page : coupe la voix et la musique, libère les souvenirs enregistrés. */
    destroy() {
      stopped = true;
      clearInterval(lineTimer);
      try { globalThis.speechSynthesis?.cancel(); } catch { /* pas de synthèse vocale */ }
      music.stop();
      for (const entry of game?.state.playlist || []) if (entry.note?.kind === 'voice') URL.revokeObjectURL(entry.note.url);
    },
  };
}

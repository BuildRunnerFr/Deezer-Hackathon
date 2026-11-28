// L'écran du jeu, en local : le joueur réel et trois potes simulés autour d'un seul écran.
// mountGame(root, { say, player }) : `say` vient du lot voix (#15), `player` du socle (#10) ; tous deux facultatifs.
import { createGame } from './engine.js';
import { PLAYERS, PROMPTS, PICKABLE } from './content.js';
import { TOKENS } from './tokens.js';
import { createVoice, speechMs, canRecord, startRecording, playNote } from './voice.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const duration = (ms) => { const t = Math.round(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const points = (n) => `${n} pt${n > 1 ? 's' : ''}`;
const names = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} et ${list.at(-1)}`);

export function mountGame(root, { say, player } = {}) {
  const voice = createVoice({ say });
  const players = PLAYERS.map((p) => ({ ...p }));
  let game = null;
  let line = { text: '', at: 0 }; // phrase de l'animateur affichée mot à mot
  let ui = {}; // état propre à l'écran (choix en cours, recherche, enregistrement)
  let lineTimer = 0;

  const me = () => players.find((p) => !p.bot);
  const byId = (id) => players.find((p) => p.id === id);

  // Une seule phrase à la fois : une nouvelle phrase remplace la précédente, et seule la dernière remet l'écran au repos.
  async function host(text) {
    const mine = { text, at: performance.now() };
    line = mine;
    render();
    clearInterval(lineTimer);
    lineTimer = setInterval(renderLine, 60);
    player?.duck?.(true);
    try { await voice.speak(text); } finally {
      await wait(Math.max(0, mine.at + speechMs(text) - performance.now()));
      if (line === mine) {
        player?.duck?.(false);
        clearInterval(lineTimer);
        line.at = 0;
        render();
      }
    }
  }

  function start() {
    const name = root.querySelector('#name')?.value.trim();
    if (name) me().name = name.slice(0, 20);
    game = createGame({ players, prompts: PROMPTS, points: TOKENS.points });
    game.on('game:turn', onTurn);
    game.on('game:guess', render);
    game.on('game:reveal', onReveal);
    game.on('game:add', () => { ui.fresh = game.state.playlist.length - 1; render(); });
    game.on('game:add', (entry) => root.dispatchEvent(new CustomEvent('game:add', { detail: entry, bubbles: true })));
    game.on('game:end', () => { host(`Fin de la partie. ${winnerLine()}`); render(); });
    for (const t of ['game:turn', 'game:guess', 'game:reveal']) game.on(t, (detail) => root.dispatchEvent(new CustomEvent(t, { detail, bubbles: true })));
    game.nextTurn();
  }

  async function onTurn({ who, prompt, quietest }) {
    ui = { query: '' };
    const p = byId(who);
    render();
    await host(quietest ? `${p.name}, à toi, tu as le moins parlé ce soir. ${prompt.text}.` : `${p.name}, à toi. ${prompt.text}. Les autres, devinez pourquoi.`);
    if (p.bot) {
      await wait(TOKENS.botChooseMs);
      pick(game.state.prompt.bot.track);
    }
  }

  function pick(track) {
    const { chooser } = game.state;
    game.choose(chooser, track);
    player?.play?.(track.id);
    render();
    const guesses = game.state.prompt.guesses;
    game.guessers().filter((p) => p.bot).forEach((p, k) => {
      setTimeout(() => { game.guess(p.id, guesses[p.id]); afterGuess(); }, TOKENS.botGuessMs[k % TOKENS.botGuessMs.length]);
    });
  }

  function afterGuess() {
    render();
    if (game.state.phase !== 'answer') return;
    const chooser = byId(game.state.chooser);
    if (chooser.bot) botAnswer(chooser);
  }

  async function botAnswer(chooser) {
    const { answer, note } = game.state.prompt.bot;
    ui.speaking = note;
    render();
    await host(note);
    ui.speaking = null;
    game.reveal(chooser.id, answer, { kind: 'text', text: note, ms: speechMs(note) });
  }

  async function onReveal({ points }) {
    render();
    const won = Object.keys(points).map((id) => byId(id).name);
    await host(won.length ? `${names(won)} ${won.length > 1 ? 'ont' : 'a'} trouvé. Le titre entre dans la playlist avec sa note.` : "Personne n'a trouvé. Le titre entre quand même dans la playlist, avec sa note.");
  }

  function winnerLine() {
    const ranked = [...players].sort((a, b) => game.state.scores.get(b.id) - game.state.scores.get(a.id));
    const top = ranked.filter((p) => game.state.scores.get(p.id) === game.state.scores.get(ranked[0].id));
    return top.length > 1 ? `Égalité entre ${names(top.map((p) => p.name))}.` : `${top[0].name} gagne.`;
  }

  // Maintenir le bouton enregistre, le relâcher envoie. Le micro peut répondre après le relâchement : on s'en souvient.
  async function record(down) {
    if (down) {
      if (ui.rec || ui.recPending) return;
      ui.recPending = true; ui.releaseEarly = false; ui.micError = '';
      try { ui.rec = await startRecording(); } catch { ui.micError = 'Micro refusé : réponds sans note, ou autorise le micro.'; }
      ui.recPending = false;
      render();
      if (ui.rec && ui.releaseEarly) record(false);
      return;
    }
    if (ui.recPending) { ui.releaseEarly = true; return; }
    if (!ui.rec) return;
    const rec = ui.rec;
    ui.rec = null;
    finishAnswer(await rec.stop());
  }

  function finishAnswer(note) {
    if (ui.answer == null || game.state.phase !== 'answer') return;
    game.reveal(me().id, ui.answer, note);
  }

  async function playEntry(entry) {
    const ok = await playNote(entry.note, voice);
    ui.noteError = ok ? '' : `La note de ${byId(entry.by).name} n'a pas pu être lue.`;
    if (!ok) render();
    player?.play?.(entry.track.id);
  }

  // ——— Rendu ———

  function renderLine() {
    const el = root.querySelector('#host-line');
    if (!el) return;
    const words = line.text.split(/\s+/).filter(Boolean);
    const shown = line.at ? Math.floor((performance.now() - line.at) / TOKENS.wordMs) + 1 : words.length;
    el.innerHTML = words.map((w, k) => `<span class="${k < shown ? 'on' : ''}">${esc(w)}</span>`).join(' ');
    root.querySelector('.host')?.setAttribute('data-speaking', line.at ? 'true' : 'false');
  }

  const cover = (t, cls = '') => `<img class="dz-cover ${cls}" src="${esc(t.cover)}" alt="" loading="lazy">`;
  const avatar = (p, size = '') => `<span class="avatar ${size}" data-c="${p.color}">${esc(p.name[0])}</span>`;

  function playersHtml() {
    const s = game?.state;
    const total = s ? [...s.talkMs.values()].reduce((a, b) => a + b, 0) : 0;
    return players.map((p) => {
      const talk = s ? s.talkMs.get(p.id) : 0;
      const pct = total ? Math.round((100 * talk) / total) : 0;
      return `<li class="seat ${s?.chooser === p.id && s.phase !== 'end' ? 'is-turn' : ''}" data-c="${p.color}" data-player="${p.id}">
        ${avatar(p)}<span class="seat__name">${esc(p.name)}${p.bot ? '' : ' <span class="dz-caption">(toi)</span>'}</span>
        <span class="seat__pts" data-testid="score-${p.id}">${points(s ? s.scores.get(p.id) : 0)}</span>
        <span class="seat__talk" title="Temps de parole"><i data-w="${pct}"></i></span>
      </li>`;
    }).join('');
  }

  function choicesHtml(interactive) {
    const s = game.state;
    const revealed = s.phase === 'reveal' || s.phase === 'end';
    return `<div class="choices">${s.prompt.choices.map((c, k) => {
      const by = [...s.guesses].filter(([, g]) => g === k).map(([id]) => byId(id));
      const mine = s.guesses.get(me().id) === k || (s.chooser === me().id && ui.answer === k && !revealed);
      const state = revealed ? (k === s.answer ? 'good' : by.length ? 'bad' : '') : mine ? 'mine' : '';
      return `<button class="choice ${state}" data-choice="${k}" ${interactive ? '' : 'disabled'}>
        <span>${esc(c)}</span><span class="choice__by">${by.map((p) => avatar(p, 'sm')).join('')}</span></button>`;
    }).join('')}</div>`;
  }

  function stageHtml() {
    if (!game) {
      return `<div class="lobby dz-enter-up">
        <p class="dz-eyebrow">Soirée · ${players.length} joueurs, dont ${players.filter((p) => p.bot).length} simulés</p>
        <h1 class="dz-hero">Pourquoi ce son&nbsp;?</h1>
        <p class="lead">Chacun choisit un titre sur une consigne. Les autres devinent pourquoi, et la réponse, dite à voix haute, devient une note dans la playlist du groupe.</p>
        <label class="dz-caption" for="name">Ton prénom</label>
        <div class="lobby__row"><input id="name" class="field" value="${esc(me().name)}" maxlength="20" autocomplete="off">
        <button id="start" class="dz-btn">Lancer la partie</button></div>
      </div>`;
    }
    const s = game.state;
    const chooser = byId(s.chooser);
    const iChoose = chooser && !chooser.bot;
    if (s.phase === 'end') {
      const ranked = [...players].sort((a, b) => s.scores.get(b.id) - s.scores.get(a.id));
      return `<div class="end dz-enter-up"><p class="dz-eyebrow">Fin de la partie</p><h1 class="dz-h1">${esc(winnerLine())}</h1>
        <ol class="ranking">${ranked.map((p) => `<li>${avatar(p)}<span>${esc(p.name)}</span><b>${points(s.scores.get(p.id))}</b></li>`).join('')}</ol>
        <button id="again" class="dz-btn dz-btn--ghost">Rejouer</button></div>`;
    }
    const head = `<p class="dz-eyebrow">Tour ${s.round} · ${esc(chooser.name)}</p><h2 class="prompt">« ${esc(s.prompt.text)} »</h2>`;
    if (s.phase === 'choose') {
      if (!iChoose) return `${head}<div class="waiting">${avatar(chooser, 'xl pulse')}<p>${esc(chooser.name)} choisit un titre…</p></div>`;
      const q = (ui.query || '').toLowerCase();
      const list = PICKABLE.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q));
      return `${head}<p class="turn-badge" data-c="${chooser.color}">À toi</p>
        <p class="dz-caption">Une sélection de ${PICKABLE.length} titres préparée pour la démo. La recherche dans tout le catalogue viendra avec la salle du lot collectif.</p>
        <input id="search" class="field" placeholder="Filtrer la sélection" value="${esc(ui.query || '')}" autocomplete="off">
        <ul class="picks">${list.map((t) => `<li><button class="dz-row pick" data-track="${t.id}">${cover(t)}<span class="dz-module__text"><span class="dz-module__title">${esc(t.title)}</span><span class="dz-module__artist">${esc(t.artist)}</span></span></button></li>`).join('') || '<li class="dz-caption">Aucun titre ne correspond.</li>'}</ul>`;
    }
    const t = s.track;
    const hero = `<div class="hero">${cover(t, 'dz-cover--lg')}<div><div class="hero__title">${esc(t.title)}</div><div class="dz-mute">${esc(t.artist)}</div></div></div>`;
    if (s.phase === 'guess') {
      const iGuess = !iChoose && !s.guesses.has(me().id);
      const done = s.guesses.size, total = game.guessers().length;
      return `${head}${hero}<p class="question">Pourquoi ${esc(chooser.name)} l'a choisi&nbsp;?</p>${choicesHtml(iGuess)}
        <p class="dz-caption" data-testid="guess-count">${iChoose ? 'Les autres devinent…' : iGuess ? 'Touche ta réponse.' : 'Les autres finissent…'} ${done} / ${total}</p>`;
    }
    if (s.phase === 'answer') {
      if (!iChoose) {
        return `${head}${hero}${choicesHtml(false)}<blockquote class="note-live">${avatar(chooser, 'sm')} ${ui.speaking ? esc(ui.speaking) : `${esc(chooser.name)} répond…`}</blockquote>`;
      }
      const mic = canRecord();
      return `${head}${hero}<p class="question">La vraie raison&nbsp;?</p>${choicesHtml(true)}
        <div class="answer ${ui.answer == null ? 'is-locked' : ''}">
          <button id="mic" class="mic ${ui.rec ? 'is-rec' : ''}" ${ui.answer == null || !mic ? 'disabled' : ''} aria-label="Maintenir pour enregistrer">
            <svg viewBox="0 0 24 30" width="26" height="32"><rect x="6" y="1" width="12" height="19" rx="6" fill="currentColor"/><path d="M2 14a10 10 0 0 0 20 0M12 24v5" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round"/></svg></button>
          <div><b>${ui.rec ? 'Je t’écoute… relâche pour envoyer' : 'Maintiens et dis-leur pourquoi'}</b>
          <p class="dz-caption">${mic ? `${TOKENS.noteMaxMs / 1000} s au plus, la note passera avant le titre.` : 'Micro indisponible ici (il faut HTTPS ou localhost).'}${ui.micError ? ` ${esc(ui.micError)}` : ''}</p></div>
          <button id="skip-note" class="dz-btn dz-btn--ghost" ${ui.answer == null || ui.rec || ui.recPending ? 'disabled' : ''}>Sans note</button>
        </div>`;
    }
    // reveal
    const won = [...s.guesses].filter(([, g]) => g === s.answer).map(([id]) => id);
    return `${head}${hero}${choicesHtml(false)}
      <p class="result" data-testid="result">${won.length ? `${esc(names(won.map((id) => byId(id).name)))} : +${TOKENS.points.rightGuess} point` : 'Personne n’a trouvé'}</p>
      <button id="next" class="dz-btn" ${line.at ? 'disabled' : ''}>${s.round >= players.length ? 'Voir les scores' : 'Tour suivant'}</button>`;
  }

  function playlistHtml() {
    const list = game?.state.playlist || [];
    return `<header><p class="dz-eyebrow">Playlist du groupe</p><h2 class="dz-h2">Soirée chez ${esc(me().name)}</h2></header>
      <ol class="group-list" data-testid="playlist">${list.map((e, k) => `<li class="dz-row added ${k === ui.fresh ? 'fresh' : ''}" data-entry="${k}" title="${esc(e.reason)}">${cover(e.track)}
        <span class="dz-module__text"><span class="dz-module__title">${esc(e.track.title)}</span><span class="dz-module__artist">${esc(e.track.artist)}</span>
        <span class="tag" data-c="${byId(e.by).color}">${esc(byId(e.by).name)}${e.note ? ` · note ${duration(e.note.ms)}` : ' · sans note'}</span></span>
        <button class="dz-play play-entry" data-entry="${k}" aria-label="Écouter la note puis le titre"><svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg></button></li>`).join('')
        || '<li class="dz-caption empty">Les titres arrivent ici, chacun avec sa note.</li>'}</ol>
      ${player?.play ? '' : '<p class="dz-caption">Lecteur Deezer absent sur cette page : seules les notes jouent.</p>'}
      ${ui.noteError ? `<p class="dz-caption warn">${esc(ui.noteError)}</p>` : ''}`;
  }

  function render() {
    const focus = document.activeElement?.id;
    root.innerHTML = `
      <div class="host dz-voice" data-speaking="false"><span class="host__label dz-eyebrow">Animateur</span><p id="host-line" class="host__line" aria-live="polite"></p>
        <span class="dz-caption host__src" title="Voix de l'animateur">${voice.degraded ? esc(voice.degraded) : voice.source === 'gradium' ? 'Gradium' : voice.source === 'navigateur' ? 'voix du navigateur' : 'texte seul'}</span></div>
      <ul class="seats">${playersHtml()}</ul>
      <section class="stage">${stageHtml()}</section>
      <aside class="group">${playlistHtml()}</aside>`;
    ui.fresh = null; // l'arrivée d'un titre ne s'anime qu'une fois
    // La CSP refuse les attributs style : couleurs et largeurs passent par le CSSOM.
    for (const el of root.querySelectorAll('[data-c]')) el.style.setProperty('--c', el.dataset.c);
    for (const el of root.querySelectorAll('[data-w]')) el.style.width = `${el.dataset.w}%`;
    renderLine();
    if (focus === 'search') { const el = root.querySelector('#search'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.id === 'start') start();
    else if (b.id === 'again') {
      for (const e of game.state.playlist) if (e.note?.kind === 'voice') URL.revokeObjectURL(e.note.url);
      game = null; ui = {}; render();
    }
    else if (b.id === 'next') game.nextTurn();
    else if (b.id === 'skip-note') finishAnswer(null);
    else if (b.classList.contains('pick')) pick(PICKABLE.find((t) => String(t.id) === b.dataset.track));
    else if (b.classList.contains('play-entry')) playEntry(game.state.playlist[Number(b.dataset.entry)]);
    else if (b.dataset.choice != null) {
      const k = Number(b.dataset.choice);
      if (game.state.phase === 'guess') { game.guess(me().id, k); afterGuess(); } else { ui.answer = k; render(); }
    }
  });
  root.addEventListener('input', (e) => { if (e.target.id === 'search') { ui.query = e.target.value; render(); } });
  root.addEventListener('pointerdown', (e) => { if (e.target.closest('#mic:not([disabled])')) record(true); });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { if (ui.rec || ui.recPending) record(false); });

  render();
  return { get game() { return game; } };
}

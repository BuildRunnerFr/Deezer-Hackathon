// Moteur du jeu « pourquoi ce son ? » : l'état d'une partie et ses règles, sans DOM ni réseau.
// Les événements gardent les noms de la couture avec la salle du lot collectif (game:turn, game:guess, game:reveal),
// pour que la version à plusieurs téléphones se branche sur le même moteur.

/** @typedef {{ id: string, name: string, color: string, bot: boolean }} Player */
/** @typedef {{ id: number, title: string, artist: string, cover: string, duration: number }} Track */
/** @typedef {{ text: string, choices: string[] }} Prompt */
/** @typedef {{ kind: 'voice', url: string, ms: number } | { kind: 'text', text: string, ms: number }} Note */

export function createGame({ players, prompts, points = { rightGuess: 1 } }) {
  if (players.length < 2) throw new Error('il faut au moins deux joueurs');
  const listeners = new Map();
  const state = {
    phase: 'lobby', // lobby → choose → guess → answer → reveal → (choose | end)
    round: 0,
    chooser: null,
    prompt: null,
    track: null,
    guesses: new Map(),
    answer: null,
    note: null,
    scores: new Map(players.map((p) => [p.id, 0])),
    talkMs: new Map(players.map((p) => [p.id, 0])),
    playlist: [],
    used: new Set(),
    chosen: new Set(),
  };

  const emit = (type, detail) => { for (const fn of listeners.get(type) || []) fn(detail); };
  const expect = (phase) => { if (state.phase !== phase) throw new Error(`action hors phase : attendu ${phase}, phase ${state.phase}`); };
  const player = (id) => { const p = players.find((x) => x.id === id); if (!p) throw new Error(`joueur inconnu : ${id}`); return p; };
  const guessers = () => players.filter((p) => p.id !== state.chooser);

  // Celui qui a le moins parlé prend la main ; à égalité, l'ordre des joueurs tranche.
  const leastTalk = (list) => list.reduce((best, p) => (state.talkMs.get(p.id) < state.talkMs.get(best.id) ? p : best), list[0]);
  const quietest = () => leastTalk(players);

  function nextTurn() {
    if (state.phase !== 'lobby' && state.phase !== 'reveal') throw new Error(`action hors phase : attendu lobby ou reveal, phase ${state.phase}`);
    const promptIndex = prompts.findIndex((_, i) => !state.used.has(i));
    if (promptIndex < 0 || state.round >= players.length) { state.phase = 'end'; emit('game:end', { scores: Object.fromEntries(state.scores) }); return null; }
    state.used.add(promptIndex);
    state.round += 1;
    // Chacun choisit une fois par partie : on prend le plus silencieux parmi ceux qui n'ont pas encore choisi.
    state.chooser = leastTalk(players.filter((p) => !state.chosen.has(p.id))).id;
    state.chosen.add(state.chooser);
    state.prompt = prompts[promptIndex];
    state.track = null; state.answer = null; state.note = null; state.guesses = new Map();
    state.phase = 'choose';
    const turn = { who: state.chooser, prompt: state.prompt, round: state.round, quietest: state.round > 1 && quietest().id === state.chooser };
    emit('game:turn', turn);
    return turn;
  }

  /** `choices` (facultatif) remplace les réponses du tour : la phrase écrite par le présentateur, parmi des leurres. */
  function choose(who, track, choices) {
    expect('choose');
    if (who !== state.chooser) throw new Error(`${who} ne choisit pas ce tour`);
    if (choices) {
      if (!Array.isArray(choices) || choices.length !== state.prompt.choices.length || !choices.every((c) => typeof c === 'string' && c.trim())) throw new Error('réponses invalides');
      state.prompt = { ...state.prompt, choices };
    }
    state.track = track;
    state.phase = 'guess';
    emit('game:choose', { who, track });
  }

  function guess(who, choice) {
    expect('guess');
    player(who);
    if (who === state.chooser) throw new Error('le choisisseur ne devine pas');
    if (state.guesses.has(who)) throw new Error(`${who} a déjà deviné`);
    if (!Number.isInteger(choice) || choice < 0 || choice >= state.prompt.choices.length) throw new Error(`choix invalide : ${choice}`);
    state.guesses.set(who, choice);
    emit('game:guess', { who, choice });
    if (state.guesses.size === guessers().length) state.phase = 'answer';
  }

  /** Le choisisseur donne la vraie raison et sa note ; les points tombent, le titre entre dans la playlist. */
  function reveal(who, answer, /** @type {Note | null} */ note) {
    expect('answer');
    if (who !== state.chooser) throw new Error(`${who} ne répond pas ce tour`);
    if (!Number.isInteger(answer) || answer < 0 || answer >= state.prompt.choices.length) throw new Error(`réponse invalide : ${answer}`);
    const won = {};
    for (const [id, choice] of state.guesses) if (choice === answer) { won[id] = points.rightGuess; state.scores.set(id, state.scores.get(id) + points.rightGuess); }
    if (note) state.talkMs.set(who, state.talkMs.get(who) + note.ms);
    state.answer = answer;
    state.note = note;
    const entry = { track: state.track, by: who, reason: state.prompt.choices[answer], note };
    state.playlist.push(entry);
    state.phase = 'reveal';
    const result = { answer, points: won };
    emit('game:reveal', result);
    emit('game:add', entry);
    return result;
  }

  return {
    players,
    get state() { return state; },
    guessers,
    quietest,
    nextTurn,
    choose,
    guess,
    reveal,
    on(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); return () => listeners.get(type).delete(fn); },
  };
}

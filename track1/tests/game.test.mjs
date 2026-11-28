// Lot jeu (#8) : la couture game:turn / game:guess / game:reveal, la partie de l'étape 5, et la route /game/.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '../public/game/engine.js';
import {PLAYERS, PROMPTS, PICKABLE} from '../public/game/content.js';
import {serve} from '../src/game/routes.ts';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

function record(game) {
  const events = [];
  for (const t of ['game:turn', 'game:guess', 'game:reveal', 'game:add', 'game:end']) game.on(t, (d) => events.push([t, d]));
  return events;
}

test('la banque compte 5 consignes, chacune avec 3 raisons et un jeu complet pour les potes simulés', () => {
  assert.equal(PROMPTS.length, 5);
  const bots = PLAYERS.filter(p => p.bot).map(p => p.id);
  for (const p of PROMPTS) {
    assert.equal(p.choices.length, 3, p.text);
    assert.ok(p.bot.answer >= 0 && p.bot.answer < 3 && p.bot.note.length > 10 && p.bot.track.id, p.text);
    for (const id of bots) assert.ok(Number.isInteger(p.guesses[id]) && p.guesses[id] < 3, `${p.text} : devinette de ${id}`);
  }
  assert.ok(PICKABLE.length >= 6);
});

test('couture : un tour émet game:turn { who }, game:guess { who, choice }, game:reveal { answer, points }', () => {
  const game = createGame({players: PLAYERS, prompts: PROMPTS});
  const events = record(game);
  game.nextTurn();
  assert.deepEqual(events[0][1].who, 'ines');
  game.choose('ines', PROMPTS[0].bot.track);
  game.guess('me', 0); game.guess('lea', 0); game.guess('sam', 1);
  assert.equal(game.state.phase, 'answer');
  game.reveal('ines', 0, {kind: 'text', text: 'note', ms: 4000});
  const types = events.map(e => e[0]);
  assert.deepEqual(types, ['game:turn', 'game:guess', 'game:guess', 'game:guess', 'game:reveal', 'game:add']);
  assert.deepEqual(events[1][1], {who: 'me', choice: 0});
  assert.deepEqual(events[4][1], {answer: 0, points: {me: 1, lea: 1}});
});

test('étape 5 : quatre tours, la main passe au plus silencieux, chaque titre entre dans la playlist avec sa note', () => {
  const game = createGame({players: PLAYERS, prompts: PROMPTS});
  const turns = [];
  game.on('game:turn', (t) => turns.push(t));
  for (let round = 0; round < 4; round++) {
    const {who, prompt} = game.nextTurn();
    const data = PROMPTS.find(p => p === prompt);
    game.choose(who, who === 'me' ? PICKABLE[0] : data.bot.track);
    for (const g of game.guessers()) game.guess(g.id, g.id === 'me' ? 0 : data.guesses[g.id]);
    game.reveal(who, who === 'me' ? 1 : data.bot.answer, who === 'me' ? {kind: 'voice', url: 'blob:x', ms: 6000} : {kind: 'text', text: data.bot.note, ms: 3000});
  }
  assert.deepEqual(turns.map(t => t.who), ['ines', 'me', 'lea', 'sam']);
  assert.equal(turns[2].quietest, true, 'Léa n’a pas encore parlé quand elle prend la main');
  assert.equal(game.state.playlist.length, 4);
  assert.ok(game.state.playlist.every((e) => e.note && e.track && e.reason));
  assert.equal(game.state.playlist[1].note.kind, 'voice');
  assert.equal(game.nextTurn(), null);
  assert.equal(game.state.phase, 'end');
});

test('les actions hors tour sont refusées', () => {
  const game = createGame({players: PLAYERS, prompts: PROMPTS});
  assert.throws(() => game.guess('me', 0), /hors phase/);
  game.nextTurn();
  assert.throws(() => game.choose('me', PICKABLE[0]), /ne choisit pas/);
  game.choose('ines', PICKABLE[0]);
  assert.throws(() => game.guess('ines', 0), /ne devine pas/);
  game.guess('me', 2);
  assert.throws(() => game.guess('me', 1), /déjà deviné/);
  assert.throws(() => game.guess('lea', 7), /choix invalide/);
});

function fakeRes() {
  const res = {statusCode: 200, headers: {}, body: undefined};
  res.setHeader = (k, v) => {res.headers[k.toLowerCase()] = v;};
  res.end = (b) => {res.body = b;};
  return res;
}

test('route /game/ : sert la page et ses modules, refuse ce qui sort du dossier, ignore le reste', async () => {
  let res = fakeRes();
  assert.equal(await serve({path: '/game/', root, res: res}), true);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(String(res.body), /Pourquoi ce son/);
  res = fakeRes();
  assert.equal(await serve({path: '/game/engine.js', root, res: res}), true);
  assert.match(res.headers['content-type'], /javascript/);
  assert.match(res.headers['content-security-policy'], /img-src[^;]*cdn-images\.dzcdn\.net/);
  for (const bad of ['/game/../src/app.ts', '/game/%2e%2e/package.json', '/game/nope.js']) {
    res = fakeRes();
    assert.equal(await serve({path: bad, root, res: res}), true);
    assert.equal(res.statusCode, 404, bad);
  }
  assert.equal(await serve({path: '/api/session', root, res: fakeRes()}), false);
});

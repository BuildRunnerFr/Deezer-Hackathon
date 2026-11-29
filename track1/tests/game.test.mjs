// Lot jeu (#8) : la couture game:turn / game:guess / game:reveal, la partie de l'étape 5, et la route /game/.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '../public/game/engine.js';
import {PLAYERS, PROMPTS, PICKABLE} from '../public/game/content.js';

function record(game) {
  const events = [];
  for (const t of ['game:turn', 'game:guess', 'game:reveal', 'game:add', 'game:end']) game.on(t, (d) => events.push([t, d]));
  return events;
}

test('la banque compte 5 consignes, chacune avec 3 raisons et un jeu complet pour les potes simulés', () => {
  assert.equal(PROMPTS.length, 5);
  const bots = PLAYERS.filter(p => p.bot).map(p => p.id);
  // Tour k : PLAYERS[k] choisit (à temps de parole égal, l'ordre tranche) ; chaque pote simulé qui devine a sa réponse.
  PROMPTS.forEach((p, k) => {
    assert.equal(p.choices.length, 3, p.text);
    assert.ok(p.bot.answer >= 0 && p.bot.answer < 3 && p.bot.note.length > 10 && p.bot.track.id, p.text);
    for (const id of bots.filter(id => id !== PLAYERS[k]?.id)) assert.ok(Number.isInteger(p.guesses[id]) && p.guesses[id] < 3, `${p.text} : devinette de ${id}`);
  });
  assert.equal(PICKABLE[0].id, 3045191821, 'Menina de Vermelho, le son fredonné à l’étape 1, est en tête');
  assert.ok(PICKABLE.length >= 6);
});

test('couture : un tour émet game:turn { who }, game:guess { who, choice }, game:reveal { answer, points }', () => {
  const game = createGame({players: PLAYERS, prompts: PROMPTS});
  const events = record(game);
  game.nextTurn();
  assert.deepEqual(events[0][1].who, 'me');
  game.choose('me', PICKABLE[0]);
  game.guess('thiago', 0); game.guess('ines', 0); game.guess('sam', 1);
  assert.equal(game.state.phase, 'answer');
  game.reveal('me', 0, {kind: 'voice', url: 'blob:x', ms: 4000});
  const types = events.map(e => e[0]);
  assert.deepEqual(types, ['game:turn', 'game:guess', 'game:guess', 'game:guess', 'game:reveal', 'game:add']);
  assert.deepEqual(events[1][1], {who: 'thiago', choice: 0});
  assert.deepEqual(events[4][1], {answer: 0, points: {thiago: 1, ines: 1}});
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
  assert.deepEqual(turns.map(t => t.who), ['me', 'thiago', 'ines', 'sam']);
  assert.equal(turns[1].quietest, true, 'Thiago n’a pas encore parlé quand il prend la main');
  assert.equal(game.state.playlist.length, 4);
  assert.ok(game.state.playlist.every((e) => e.note && e.track && e.reason));
  assert.equal(game.state.playlist[0].note.kind, 'voice');
  assert.equal(game.state.playlist[0].track.id, 3045191821);
  assert.equal(game.nextTurn(), null);
  assert.equal(game.state.phase, 'end');
});

test('les actions hors tour sont refusées', () => {
  const game = createGame({players: PLAYERS, prompts: PROMPTS});
  assert.throws(() => game.guess('me', 0), /hors phase/);
  game.nextTurn();
  assert.throws(() => game.choose('ines', PICKABLE[0]), /ne choisit pas/);
  game.choose('me', PICKABLE[0]);
  assert.throws(() => game.guess('me', 0), /ne devine pas/);
  game.guess('ines', 2);
  assert.throws(() => game.guess('ines', 1), /déjà deviné/);
  assert.throws(() => game.guess('sam', 7), /choix invalide/);
});

test('route /game/ : la CSP commune gagne les pochettes Deezer, sans rien perdre, et la page passe par la route statique', async () => {
  const {createApp} = await import('../src/app.ts');
  const app = createApp({clientId: '', hosts: ['localhost:3000']});
  const get = (path) => new Promise((resolve) => {
    const res = {statusCode: 200, headers: {}, setHeader(k, v) {this.headers[k.toLowerCase()] = v;}, getHeader(k) {return this.headers[k.toLowerCase()];}, end(b) {resolve({...this, body: String(b ?? '')});}};
    app({method: 'GET', url: path, headers: {host: 'localhost:3000'}}, res);
  });
  const page = await get('/game/');
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /Que t’évoque ce son/);
  const csp = page.headers['content-security-policy'];
  assert.match(csp, /img-src 'self' data: blob: https:\/\/cdn-images\.dzcdn\.net/);
  for (const kept of ["worker-src blob:", 'wss://live.deezer.com', "style-src 'self'"]) assert.ok(csp.includes(kept), kept);
  assert.equal((await get('/game/engine.js')).statusCode, 200);
  assert.equal((await get('/game/../src/app.ts')).statusCode, 404);
  assert.doesNotMatch((await get('/')).headers['content-security-policy'] || '', /cdn-images/);
});

test('extrait : téléchargé une fois depuis Deezer, puis relu depuis le cache ; refusé hors du CDN Deezer', async () => {
  const {serve, previewFor} = await import('../src/game/routes.ts');
  const {mkdtempSync, rmSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'jeu-'));
  const calls = [];
  const fetcher = async (url) => {
    calls.push(url);
    if (url.startsWith('https://api.deezer.com/track/')) return new Response(JSON.stringify({preview: 'https://cdnt-preview.dzcdn.net/x.mp3'}));
    return new Response(new Uint8Array([1, 2, 3]));
  };
  try {
    assert.deepEqual([...await previewFor('42', dir, fetcher)], [1, 2, 3]);
    assert.deepEqual([...await previewFor('42', dir, async () => { throw new Error('réseau coupé'); })], [1, 2, 3]);
    assert.equal(calls.length, 2);
    await assert.rejects(previewFor('7', dir, async () => new Response(JSON.stringify({preview: 'https://evil.example/x.mp3'}))), /preview_unavailable/);
    const res = {statusCode: 200, headers: {'content-security-policy': "img-src 'self'; media-src blob:"}, setHeader(k, v) {this.headers[k.toLowerCase()] = v;}, getHeader(k) {return this.headers[k.toLowerCase()];}, end(b) {this.body = b;}};
    assert.equal(await serve({path: '/game/api/preview/9', res, root: join(dir, 'track1'), fetcher: async () => { throw new Error('hors ligne'); }}), true);
    assert.equal(res.statusCode, 502);
    assert.match(res.headers['content-security-policy'], /media-src blob: 'self'/);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('tour du présentateur : sa phrase écrite remplace la vraie réponse, les potes devinent ensuite', () => {
  const game = createGame({players: PLAYERS, prompts: PROMPTS});
  game.nextTurn();
  const p = PROMPTS[0];
  assert.throws(() => game.choose('me', PICKABLE[0], ['a', 'b']), /réponses invalides/);
  const mine = 'Mes potes de São Paulo, le son du voyage';
  game.choose('me', PICKABLE[0], p.choices.map((c, k) => (k === p.bot.answer ? mine : c)));
  for (const g of game.guessers()) game.guess(g.id, p.guesses[g.id]);
  const {points} = game.reveal('me', p.bot.answer, {kind: 'text', text: mine, ms: 2000});
  assert.deepEqual(points, {thiago: 1, sam: 1});
  assert.equal(game.state.playlist[0].reason, mine);
  assert.equal(PROMPTS[1].choices[0], 'Le dimanche au bar du coin', 'les tours suivants gardent leurs réponses');
});

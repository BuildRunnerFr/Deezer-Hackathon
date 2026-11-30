// Plus de départ deviné, et des noms d'artistes mal transcrits (#31). Les vraies routes du planificateur,
// sur une mini-galaxie inventée ; aucun modèle sauf quand un test en fournit un.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, handle, ask, understand, run, state } from '../public/agent/agent.js';
import { buildGraph } from '../src/plan/graph.ts';
import { createPlanRoutes } from '../src/plan/routes.ts';
import { similarity, matchName } from '../src/plan/names.ts';
import { validate } from '../src/plan/understand.ts';

const node = (id, n, f, x) => ({ id, n, x, y: 0, g: 0, s: 'Rap français', f, t: `Titre ${n}`, tid: id * 10 });
const graph = buildGraph({
  genres: ['Rap'], continents: [{ name: 'Rap', x: 0, y: 0, n: 4 }], districts: [{ name: 'Rap français', x: 0, y: 0, n: 4, genre: 'Rap' }],
  nodes: [node(1, 'Mac Miller', 9_000_000, 0), node(2, 'Tiakola', 800_000, 10), node(3, 'MC Cabelinho', 900_000, 20), node(4, 'Jul', 5_000_000, 30)],
  links: [[0, 1], [1, 2], [2, 3]],
});
const routes = createPlanRoutes({ graph: () => graph, verify: async () => new Map(), mapZone: null, own: null, search: async () => null, related: async () => [] });
const fetch = async (url) => {
  const u = new URL(url, 'http://x');
  const reply = (await routes(u.pathname, u)) ?? { status: 503, data: {} };
  return { ok: reply.status === 200, status: reply.status, json: async () => reply.data };
};
const MENOR = { id: '3045191821', title: 'Menina de Vermelho', artist: 'MC Menor JP', artistId: 286253401 };
const AUTRE = { id: '555', title: 'Baile', artist: 'MC Menor JP', artistId: 286253401 };
const env = { demo: false, fetch, voice: null, claude: false };
const say = async (text, context = {}, extra = {}) => {
  const r = await understand(text, context, { ...env, ...extra });
  return handle({ text, intent: r.intent, say: r.say }, context);
};

test('« mac menor », « mc menor », « mais que menor » donnent l’artiste qui joue (MC Menor JP), pas Mac Miller', async () => {
  for (const heard of ['mac menor', 'mc menor', 'MC Menor', 'mais que menor', 'mac menor jp']) {
    const m = matchName(heard, graph, { artist: AUTRE.artist, title: AUTRE.title });
    assert.deepEqual([m?.name, m?.sure], ['MC Menor JP', true], heard);
    // Le titre qui joue est de MC Menor JP : le voyage finit dessus.
    const r = await say(`de rap français à ${heard}`, { current: AUTRE });
    assert.deepEqual(r.calls, [{ tool: 'plan', args: { from: 'rap français', via: [], to: 'Baile', end: 555 } }], heard);
  }
});

test('« Mac Miller » dit en toutes lettres reste Mac Miller', async () => {
  const r = await say('de rap français à Mac Miller', { current: MENOR });
  assert.deepEqual(r.calls[0].args, { from: 'rap français', via: [], to: 'Mac Miller' });
});

test('le titre qui joue, mal transcrit, est reconnu ; rien n’est reconnu sans titre qui joue ni artiste de la carte', () => {
  assert.equal(matchName('ménina de vermello', graph, { artist: MENOR.artist, title: MENOR.title })?.name, 'Menina de Vermelho');
  assert.equal(matchName('ménina de vermello', graph), null);
  assert.equal(matchName('une chose sans rapport', graph), null);
  assert.ok(similarity('mac miller', 'MC Menor JP') < 0.65);
});

test('correspondance douteuse : « Tu veux dire … ? », puis oui ou non', async () => {
  Object.assign(state, { pending: null, current: null, loaded: null, lastPlan: null });
  const quiet = { ...env, ui: { error() {} }, animate: async () => {} };
  const asked = await ask('de rap français à tiakolo', quiet);
  assert.equal(asked.say, 'Tu veux dire Tiakola ?');
  assert.deepEqual(asked.calls, []);
  const pending = state.pending;
  const yes = await ask('oui c’est ça', quiet);
  assert.deepEqual(yes.calls[0].args, { from: 'rap français', via: [], to: 'Tiakola' });
  state.pending = pending;
  const no = await ask('non', quiet);
  assert.match(no.say, /^Jusqu’où \?/);
  assert.deepEqual(no.calls, []);
  state.pending = null;
});

test('le plus connu n’est jamais choisi à la place d’un nom douteux', () => {
  const m = matchName('tiakolo', graph);
  assert.deepEqual([m.name, m.sure], ['Tiakola', false]);
});

test('départ manquant ou non reconnu : « d’où on part ? », jamais un départ par défaut', async () => {
  for (const [text, pattern] of [['emmène-moi jusqu’à la samba', /^D’où on part \?/], ['je pars de blorptz et je finis à Jul', /^Je n’ai pas reconnu « blorptz ». D’où on part \?/]]) {
    const r = await say(text);
    assert.deepEqual(r.calls, [], text);
    assert.match(r.say, pattern, text);
    assert.ok(r.pending?.asksFrom, text);
  }
});

test('départ manquant ou non reconnu, un titre joue : le voyage part de lui', async () => {
  for (const text of ['je vais à Jul', 'je pars de blorptz et je finis à Jul']) {
    const r = await say(text, { current: AUTRE });
    assert.deepEqual(r.calls[0].args, { from: 'MC Menor JP', via: [], to: 'Jul', start: 555 }, text);
  }
});

test('un départ inventé par un modèle (« jazz ») est écarté, sa phrase avec', async () => {
  const voice = { understand: async () => ({ intent: { intent: 'plan', from: 'jazz', to: 'Jul' }, say: 'Je trace ton voyage de jazz à Jul.' }) };
  const r = await say('blorptz envoie-moi vers Jul', {}, { voice });
  assert.deepEqual(r.calls, []);
  assert.match(r.say, /D’où on part \?/);
  assert.doesNotMatch(r.say, /jazz/);
  // Un départ dit, ou un lieu traduit en style, reste.
  const places = { understand: async () => ({ intent: { intent: 'plan', from: 'afrobeats', to: 'reggae' } }) };
  assert.equal((await understand('emmène-moi de Lagos jusqu’en Jamaïque en musique', {}, { ...env, voice: places })).intent.from, 'afrobeats');
  assert.deepEqual(validate('{"intent":"plan","from":null,"to":"samba"}'), { intent: 'plan', from: null, via: [], to: 'samba', avoid: [] });
});

test('la réponse à « d’où on part ? » complète le voyage, et un départ refusé par le planificateur la repose', async () => {
  Object.assign(state, { pending: null, current: null, loaded: null, lastPlan: null });
  const quiet = { ...env, ui: { error() {} }, animate: async () => {} };
  await ask('je vais à Jul', quiet);
  const done = await ask('de Tiakola', quiet);
  assert.deepEqual(done.calls[0].args, { from: 'Tiakola', via: [], to: 'Jul' });
  const said = [];
  const refused = { state: { pending: null }, fetch, voice: { say: async (t) => said.push(t) }, ui: { error() {} } };
  await run({ say: '', calls: [{ tool: 'plan', args: { from: 'blorptz', via: [], to: 'Jul' } }] }, refused);
  assert.deepEqual(said, ['Je n’ai pas reconnu « blorptz ». D’où on part ?']);
  assert.ok(refused.state.pending.intent.asksFrom);
  state.pending = null;
});

test('le planificateur ne fait pas traduire un départ inconnu par Claude, sauf une ville', async () => {
  const asked = [];
  const r = createPlanRoutes({ graph: () => graph, verify: async () => new Map(), own: null, mapZone: async (q) => { asked.push(q); return null; } });
  for (const from of ['blorptz', 'Berlin']) {
    const u = new URL(`/plan/api/plan?from=${from}&to=Jul`, 'http://x');
    assert.equal((await r(u.pathname, u)).status, 400);
  }
  assert.deepEqual(asked, ['Berlin']);
  assert.equal(parse('de rap français à MC Menor').to, 'MC Menor');
});

test('une arrivée sans départ : aucun départ par défaut, l’agent le demande', () => {
  for (const [phrase, to] of [['Fais-moi une playlist pour mon voyage à São Paulo', 'São Paulo'], ['Fais-moi une playlist pour mon voyage à Londres', 'Londres']]) {
    const p = parse(phrase);
    assert.deepEqual([p.from, p.to], [null, to]);
    assert.match(handle({ text: '', intent: p }).say, /^D’où on part \?/);
  }
});

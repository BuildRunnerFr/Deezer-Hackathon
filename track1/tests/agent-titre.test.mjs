// Partir d'un titre, aller vers un titre ou un genre (lot trajet-titre, #31) : les phrases, côté agent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, handle, ask, understand, isNowPlaying, answerTo, staysOnVoyage, state } from '../public/agent/agent.js';

const BOLIDE = { id: 111, title: 'Bolide allemand', artist: 'SDM', artistId: 1 };
const NADA = { id: 222, title: 'Mas que nada', artist: 'Jorge Ben Jor', artistId: 2 };
const JOUE = { id: '333', title: 'Un son', artist: 'Tiakola', artistId: 3 };

// Faux serveur : la carte connaît les genres ; la recherche de titre répond pour les deux titres du test.
function server(calls = []) {
  const titles = { 'bolide allemand de sdm': BOLIDE, 'mas que nada': NADA };
  const fetch = async (url, init) => {
    calls.push(String(url));
    const u = new URL(url, 'http://x');
    if (u.pathname === '/plan/api/known') return { ok: true, json: async () => ({ known: u.searchParams.getAll('q').map((q) => /^(samba|jazz|londres|paris)$/i.test(q)) }) };
    if (u.pathname === '/plan/api/track') {
      const track = titles[u.searchParams.get('q').toLowerCase()];
      return { ok: Boolean(track), json: async () => (track ? { track } : { error: 'titre_inconnu' }) };
    }
    assert.fail(`aucun modèle attendu : ${url} ${init?.body ?? ''}`);
  };
  return fetch;
}
const noModel = { understand: async () => assert.fail('le modèle ne doit pas deviner') };
const say = async (text, context = {}) => {
  const r = await understand(text, context, { demo: false, fetch: server(), voice: noModel });
  return handle({ text, intent: r.intent }, context);
};

test('titre → titre : « de Bolide allemand de SDM jusqu’à Mas que nada »', async () => {
  for (const text of ['de Bolide allemand de SDM jusqu\'à Mas que nada', 'Fais-moi une playlist de Bolide allemand de SDM jusqu’à Mas que nada.']) {
    const p = parse(text);
    assert.deepEqual([p.from, p.to], ['Bolide allemand de SDM', 'Mas que nada'], text);
    const r = await say(text);
    assert.deepEqual(r.calls, [{ tool: 'plan', args: { from: 'SDM', via: [], to: 'Mas que nada', start: 111, end: 222 } }], text);
    assert.equal(r.say, 'Je trace ton voyage de Bolide allemand à Mas que nada.');
  }
});

test('titre en cours → genre : « de la musique qui joue jusqu’à de la samba »', async () => {
  const text = 'de la musique qui joue jusqu\'à de la samba';
  const r = await say(text, { current: JOUE });
  assert.deepEqual(r.calls, [{ tool: 'plan', args: { from: 'Tiakola', via: [], to: 'samba', start: 333 } }]);
  assert.equal(r.say, "Je trace ton voyage d'Un son à la samba.");
  // En pause : « la musique que je viens de mettre » reste lue dans le lecteur.
  const paused = await say('de la musique que je viens de mettre jusqu\'à de la samba', { current: null, loaded: JOUE });
  assert.equal(paused.calls[0].args.start, 333);
  // Rien dans le lecteur : on le dit, sans voyage.
  const empty = await say(text);
  assert.deepEqual(empty.calls, []);
  assert.match(empty.say, /aucun titre/);
});

test('les façons de désigner le titre en cours', () => {
  for (const q of ['musique qui joue', 'la musique qui joue en ce moment', 'musique que je viens de mettre', 'ce titre', 'ce son-là', 'ce que j’écoute', 'chanson en cours', 'cette musique']) assert.ok(isNowPlaying(q), q);
  for (const q of ['samba', 'musique de mariage', 'Bolide allemand de SDM', 'SDM']) assert.ok(!isNowPlaying(q), q);
});

test('destination manquante : « jusqu’où ? » au lieu d’un voyage au hasard', async () => {
  for (const text of [
    'fais-moi une playlist qui part de Bolide allemand de SDM et qui aille',
    'fais-moi une playlist qui part de Bolide allemand de SDM et qui aille jusqu\'à',
    'de Bolide allemand de SDM jusqu\'à…',
    'je pars de la musique qui joue vers',
    'je pars de Paris et je vais jusqu\'à de la',
  ]) {
    const r = await say(text, { current: JOUE });
    assert.deepEqual(r.calls, [], text);
    assert.match(r.say, /^Jusqu’où \?/, text);
    assert.ok(r.pending, text);
  }
  const parsed = parse('fais-moi une playlist qui part de X et qui aille');
  assert.deepEqual([parsed.from, parsed.to, parsed.asksTo], ['X', null, true]);
});

test('la réponse à « jusqu’où ? » garde le départ et son titre', async () => {
  Object.assign(state, { pending: null, current: JOUE, loaded: JOUE, lastPlan: null });
  const env = { demo: false, fetch: server(), voice: noModel, ui: { error() {} }, animate: async () => {} };
  const asked = await ask('fais-moi une playlist qui part de la musique qui joue et qui aille', env);
  assert.match(asked.say, /^Jusqu’où \? On part de Un son de Tiakola\./);
  const pending = state.pending;
  assert.ok(pending);
  state.current = null; state.loaded = null; // le titre a pu changer entre la question et la réponse
  const intent = answerTo(pending, 'jusqu\'à de la samba');
  assert.deepEqual(handle({ intent }).calls[0].args, { from: 'Tiakola', via: [], to: 'samba', start: 333 });
  assert.equal(handle({ intent: answerTo(pending, 'de la samba') }).calls[0].args.to, 'samba');
  assert.equal(answerTo(pending, 'laisse tomber'), null);
  assert.equal(answerTo(pending, 'je pars de Paris et je finis à Londres'), null);
  assert.equal(answerTo({ ...pending, at: 0 }, 'de la samba'), null);
  state.pending = null;
});

test('les phrases d’avant ne changent pas : aucun titre cherché pour un lieu, un genre ou une envie', async () => {
  for (const text of ['Je pars de Paris et je rejoins mes potes à São Paulo.', 'je pars de Paris, je finis en samba, en passant par la drill UK']) {
    const calls = [];
    const r = await understand(text, {}, { demo: false, fetch: server(calls) });
    assert.equal(r.source, 'local');
    assert.ok(!calls.some((u) => u.startsWith('/plan/api/track')), text);
  }
  const calls = [];
  const fetch = async (url) => {
    calls.push(String(url));
    return { ok: true, json: async () => (String(url).startsWith('/plan/api/known') ? { known: [false, true] } : { intent: { intent: 'plan', from: 'Rap français', to: 'Londres' } }) };
  };
  assert.equal((await understand('Je pars de chez moi et je finis à Londres', {}, { demo: false, fetch, voice: null })).source, 'claude');
  assert.ok(!calls.some((u) => u.startsWith('/plan/api/track')));
});

test('humeur : le titre en cours et la destination manquante restent au voyage, le reste va au lot humeur', () => {
  assert.ok(staysOnVoyage('de la musique qui joue jusqu’à un truc calme'));
  assert.ok(staysOnVoyage('fais-moi une playlist qui part de X et qui aille'));
  assert.ok(!staysOnVoyage('je suis triste, remonte-moi le moral'));
  assert.ok(!staysOnVoyage('je pars énervé et je finis calme'));
});

// Lot trajet : une demande de playlist avec étapes et un artiste d'arrivée (phrase d'Ethan, #10, 29 nov. 9 h 55) donne
// un voyage : la grammaire la comprend, une voix qui rend « conseil » ne passe plus devant Claude, et le 503 de
// /plan/api/understand dit sa cause.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parse, understand, handle} from '../public/agent/agent.js';
import {createUnderstand, ClaudeAbsent} from '../src/plan/understand.ts';
import {understandRoute} from '../src/plan/routes.ts';

const ETHAN = 'fais-moi une playlist qui parle de la variété française en passant par la drill UK et qui finisse par ce son de MC Menor JP, je veux qu’elle dure deux heures environ';

test('la phrase d’Ethan : départ, étape, artiste d’arrivée et durée compris par la grammaire', () => {
  const i = parse(ETHAN);
  assert.deepEqual([i.intent, i.from, i.via, i.to, i.minutes], ['plan', 'variété française', ['drill UK'], 'MC Menor JP', 120]);
  assert.deepEqual(handle({intent: i}).calls[0].args, {from: 'variété française', via: ['drill UK'], to: 'MC Menor JP', minutes: 120});
  const j = parse('une playlist qui commence par du jazz et qui finisse par la techno, elle doit durer une heure');
  assert.deepEqual([j.from, j.to, j.minutes], ['jazz', 'techno', 60]);
});

test('une voix qui rend « conseil » alors que la grammaire entend un voyage : Claude tranche', async () => {
  const PHRASE = 'une playlist en passant par la drill UK et qui finisse par cet artiste inconnu';
  const voice = {understand: async () => ({intent: {intent: 'conseil', answer: 'Écoute de la variété.'}, model: 'gemini-3.5-flash'})};
  const CLAUDE = {intent: 'plan', from: 'variété française', via: ['drill UK'], to: 'MC Menor JP', avoid: []};
  const fetch = async (url) => ({ok: true, json: async () => (String(url).includes('/known') ? {known: [false, false]} : {intent: CLAUDE})});
  const r = await understand(PHRASE, {}, {fetch, voice});
  assert.equal(r.source, 'claude');
  assert.equal(r.intent.to, 'MC Menor JP');
  // Claude en panne : le conseil de la voix revient, comme avant.
  const down = async (url) => ({ok: !String(url).includes('/understand'), json: async () => ({known: [false, false]})});
  assert.equal((await understand(PHRASE, {}, {fetch: down, voice})).intent.intent, 'conseil');
  // Sans voyage dans la phrase, le conseil de la voix garde la main tout de suite.
  assert.equal((await understand('donne-moi un conseil pour ce soir', {}, {fetch, voice})).intent.intent, 'conseil');
});

test('le 503 de /plan/api/understand dit sa cause', async () => {
  const req = (text) => Object.assign((async function* () { yield JSON.stringify({text}); })(), {headers: {host: 'localhost:3000', 'content-type': 'application/json'}});
  const graph = () => ({nodes: [], data: {genres: [], districts: [], continents: []}, byArtist: new Map(), adj: []});
  const cases = [[async () => { throw new ClaudeAbsent(); }, 'claude_absent'], [async () => 'pas du JSON', 'reponse_refusee'], [async () => { throw new Error('claude_trop_lent'); }, 'erreur']];
  for (const [run, cause] of cases) {
    const reply = await understandRoute(req('du jazz à la techno'), createUnderstand({graph, run}));
    assert.deepEqual([reply.status, reply.data.cause], [503, cause]);
  }
});

test('un artiste dont le nom commence par un sigle n’a pas d’article : « puis MC Menor JP », « DJ Snake » ; un sigle seul le garde', async () => {
  const {sayPlan} = await import('../public/agent/agent.js');
  assert.equal(sayPlan({from: 'variété française', via: ['drill UK'], to: 'MC Menor JP'}), 'La variété française, la drill UK, puis MC Menor JP.');
  assert.equal(sayPlan({from: 'DJ Snake', via: [], to: 'EDM'}), 'DJ Snake, puis l\'EDM.');
});

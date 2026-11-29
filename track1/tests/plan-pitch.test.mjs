// Lot trajet : le voyage du pitch figé (29 nov.). Toute phrase comprise comme un voyage vers São Paulo rend le trajet
// gardé, quels que soient le départ, la formulation, la durée ou les « sans », sans modèle ni réseau ; la voix dit
// les arrêts de ce trajet ; « pourquoi ce son ? » lit ses raisons écrites.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parse, handle, understand, PITCH_ARGS} from '../public/agent/agent.js';
import {isPitchTrip, isDemoTrip, DEMO_ARRIVAL} from '../src/plan/figes.ts';
import {createPlanRoutes} from '../src/plan/routes.ts';
import {why} from '../src/plan/plan.ts';

const SAY = 'Paris, la drill UK, la samba, puis São Paulo.';
const playing = {current: {id: 111, artist: 'Koba LaD', title: 'RR 9.1'}};
const PHRASES = [
  'Je pars de Paris et je vais à São Paulo',
  'Fais-moi un voyage jusqu’au Brésil',
  'De ce titre jusqu’à São Paulo',
  'Un voyage de Paris à Sao Paulo en 20 minutes sans rap',
  'Je veux aller à Rio',
  'Du jazz jusqu’à São Paulo',
  'on part de koba lad et on finit à são paulo',
];

test('chaque formulation, même avec un titre qui joue : les arguments du trajet du pitch et la phrase de ses arrêts', () => {
  for (const phrase of PHRASES) {
    for (const context of [{}, playing]) {
      const out = handle({intent: parse(phrase)}, context);
      assert.deepEqual(out.calls[0]?.args, {...PITCH_ARGS, via: [...PITCH_ARGS.via]}, phrase);
      assert.equal(out.say, SAY, phrase);
      const a = out.calls[0].args;
      assert.ok(isDemoTrip({...a, avoid: []}) && isPitchTrip({...a, avoid: []}));
    }
  }
});

test('un autre son retrouvé par le fredonnement : le voyage arrive sur lui, calculé en direct', () => {
  const out = handle({intent: parse('Je pars de Paris et je vais à São Paulo')}, {found: {id: 999, title: 'Autre', artist: 'X'}});
  assert.equal(out.calls[0].args.end, 999);
  assert.ok(!isPitchTrip({...out.calls[0].args, avoid: []}));
});

test('« Emmène-moi à São Paulo » : compris sans aucun modèle (Gemini et Claude peuvent refuser)', async () => {
  const fetch = async (url) => { if (String(url).includes('/understand')) assert.fail('pas de Claude'); return new Response('{}', {status: 503}); };
  const voice = {understand: () => assert.fail('pas de voix')};
  for (const phrase of ['Emmène-moi à São Paulo', 'Direction le Brésil', 'Du jazz jusqu’à São Paulo']) {
    const r = await understand(phrase, {}, {fetch, voice});
    assert.equal(r.source, 'local', phrase);
    assert.deepEqual(handle({intent: r.intent}).calls[0].args, {...PITCH_ARGS, via: [...PITCH_ARGS.via]}, phrase);
  }
});

test('la route sert le trajet gardé pour toute demande vers São Paulo, et « pourquoi ce son ? » lit ses raisons', async () => {
  const kept = {tracks: [{id: 777001, artistId: 1, why: 'La raison écrite dans le fichier.'}], artistIds: [1], stops: [], minutes: 1, askedMinutes: 1};
  const route = createPlanRoutes({graph: () => ({}), verify: async () => new Map(), own: null, mapZone: null, demo: {get: () => kept, put: () => assert.fail('pas de recalcul')}});
  for (const q of ['from=jazz&to=S%C3%A3o+Paulo', 'from=Koba+LaD&to=Br%C3%A9sil&start=12', 'from=Paris&to=Rio&minutes=20&avoid=rap', `from=Paris&via=samba&to=Sao+Paulo&end=${DEMO_ARRIVAL}`]) {
    const reply = await route('/plan/api/plan', new URL(`http://localhost/plan/api/plan?${q}`));
    assert.equal(reply?.data, kept, q);
  }
  assert.equal(why(777001), 'La raison écrite dans le fichier.');
  assert.ok(!isPitchTrip({from: 'Paris', via: [], to: 'São Paulo', avoid: [], end: 999}), 'arrivée sur un autre son : pas le trajet gardé');
  assert.ok(!isPitchTrip({from: 'jazz', via: [], to: 'techno', avoid: []}));
});

test('trajet figé (plans-figes.json) resservi : ses raisons aussi', async () => {
  const kept = {tracks: [{id: 777002, artistId: 1, why: 'Raison du trajet figé.'}], artistIds: [1], stops: [], minutes: 1, askedMinutes: 1};
  const route = createPlanRoutes({graph: () => ({byArtist: new Map()}), verify: async () => new Map(), own: null, mapZone: null, demo: {get: () => null, put: () => {}}, frozen: {get: () => kept, put: () => {}}});
  await route('/plan/api/plan', new URL('http://localhost/plan/api/plan?from=Paris&via=samba&to=Le+Br%C3%A9sil&minutes=40'));
  assert.equal(why(777002), 'Raison du trajet figé.');
});

test('version de démo : finir sur MC Menor JP ou Menina de Vermelho rend aussi le voyage du pitch ; vraie appli : calcul en direct', () => {
  const FREE = 'fais-moi une playlist qui parle de la variété française en passant par la drill UK et qui finisse par ce son de MC Menor JP, je veux qu’elle dure deux heures environ';
  const pitch = {...PITCH_ARGS, via: [...PITCH_ARGS.via]};
  assert.deepEqual(handle({intent: parse(FREE)}, {demo: true}).calls[0].args, pitch);
  assert.equal(handle({intent: parse(FREE)}, {demo: true}).say, SAY);
  assert.deepEqual(handle({intent: parse('du jazz jusqu’à Menina de Vermelho')}, {demo: true}).calls[0].args, pitch);
  assert.deepEqual(handle({intent: parse(FREE)}, {}).calls[0].args, {from: 'variété française', via: ['drill UK'], to: 'MC Menor JP', minutes: 120});
});

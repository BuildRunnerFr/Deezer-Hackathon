// Tests du cerveau (lot « voix », ticket #15) : Gemini est simulé, aucun appel réseau.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request} from 'node:http';
import type {AddressInfo} from 'node:net';
import {createBrain, describe, factsOf, placesGuide, DEFAULT_MODELS} from '../src/voice/brain.ts';
import {createVoice} from '../src/voice/voice.ts';
import type {Fiche} from '../src/fiche/fiche.ts';

const FICHE: Fiche = {
  artistId: '13726', name: 'Moreira da Silva', country: 'Brésil', human: true, sources: [],
  bio20s: 'Moreira da Silva est un chanteur brésilien, créateur de la samba de breque.',
  facts: {fans: 4207, genres: ['Brazilian Music'], topTracks: [{id: 1, title: 'Conversa de Botequim'}], related: [{id: 2, name: 'Cartola'}], firstRelease: '1958', lastRelease: '2012'},
};
const call = (name: string, args: unknown = {}) => ({candidates: [{content: {role: 'model', parts: [{functionCall: {name, args}, thoughtSignature: 'sig'}]}}]});
const say = (text: string) => ({candidates: [{content: {role: 'model', parts: [{text}]}}]});

function gemini(script: (model: string, body: any) => unknown | number) {
  const seen: {model: string; body: any; headers: any}[] = [];
  const fetcher = (async (url: any, init: any) => {
    const model = /models\/([^:]+):generateContent$/.exec(String(url))![1];
    const body = JSON.parse(init.body);
    seen.push({model, body, headers: init.headers});
    const out = script(model, body);
    return typeof out === 'number' ? new Response('{"error":{}}', {status: out}) : new Response(JSON.stringify(out));
  }) as typeof fetch;
  return {fetcher, seen};
}

test('un voyage devient une intention plan, au format de l\'agent du lot trajet', async () => {
  const {fetcher, seen} = gemini(() => call('trajet', {from: ' rap parisien ', via: ['drill UK'], to: 'samba', minutes: 45, avoid: null}));
  const brain = createBrain({apiKey: 'cle', fetcher});
  const out = await brain.understand({text: 'Je pars de Paris, je finis à São Paulo en passant par Londres', tastes: {artists: ['Nekfeu', 'PNL']}});
  assert.deepEqual(out, {intent: {intent: 'plan', from: 'rap parisien', via: ['drill UK'], to: 'samba', avoid: [], minutes: 45}, say: '', model: DEFAULT_MODELS[0]});
  assert.equal(seen[0].headers['x-goog-api-key'], 'cle');
  const sent = seen[0].body.contents[0].parts[0].text;
  assert.match(sent, /Je pars de Paris/);
  assert.match(sent, /Nekfeu, PNL/);
  assert.deepEqual(seen[0].body.tools[0].functionDeclarations.map((f: any) => f.name), ['trajet', 'fiche_courante', 'question_artiste', 'pourquoi_ce_titre', 'ouvrir', 'fredonner']);
});

test('fiche, pourquoi, fredonner et phrase libre', async () => {
  for (const [tool, intent] of [['fiche_courante', 'fiche'], ['pourquoi_ce_titre', 'why'], ['fredonner', 'hum']] as const) {
    const brain = createBrain({apiKey: 'k', fetcher: gemini(() => call(tool)).fetcher});
    assert.deepEqual((await brain.understand({text: 'x'})).intent, {intent});
  }
  const chat = await createBrain({apiKey: 'k', fetcher: gemini(() => say('  Salut !  Dis-moi où tu veux aller. ')).fetcher}).understand({text: 'salut'});
  assert.deepEqual(chat, {intent: {intent: 'inconnu'}, say: 'Salut ! Dis-moi où tu veux aller.', model: DEFAULT_MODELS[0]});
  assert.deepEqual(await createBrain({apiKey: 'k', fetcher: gemini(() => { throw new Error('jamais appelé'); }).fetcher}).understand({text: '   '}), {intent: {intent: 'inconnu'}, say: '', model: ''});
});

test('question sur un artiste : le modèle reçoit les faits vérifiés, puis répond', async () => {
  const looked: string[] = [];
  const {fetcher, seen} = gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {artiste: 'Moreira da Silva'}) : say('Il vient du Brésil, et il a inventé la samba de breque.')));
  const brain = createBrain({apiKey: 'k', fetcher, lookupArtist: async name => { looked.push(name); return FICHE; }});
  const out = await brain.understand({text: 'Il vient d\'où Moreira da Silva ?'});
  assert.deepEqual(out.intent, {intent: 'question', artistId: '13726', artist: 'Moreira da Silva', answer: 'Il vient du Brésil, et il a inventé la samba de breque.'});
  assert.equal(out.say, out.intent.intent === 'question' ? out.intent.answer : '');
  assert.deepEqual(looked, ['Moreira da Silva']);
  // Second tour : la réponse du modèle est renvoyée telle quelle (signature de réflexion comprise), suivie des faits.
  const second = seen[1].body.contents;
  assert.equal(second[1].parts[0].thoughtSignature, 'sig');
  assert.deepEqual(second[2].parts[0].functionResponse, {name: 'question_artiste', response: {trouve: true, faits: factsOf(FICHE)}});
  assert.equal(factsOf(FICHE).pays, 'Brésil');
});

test('question sur l\'artiste en cours, artiste introuvable, et modèle qui redemande des faits', async () => {
  const byId: string[] = [];
  const current = gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {}) : say('C\'est de la samba.')));
  const out = await createBrain({apiKey: 'k', fetcher: current.fetcher, ficheById: async id => { byId.push(id); return FICHE; }}).understand({text: 'c\'est quel style ?', context: {current: {artist: 'Moreira da Silva', artistId: 13726}}});
  assert.deepEqual(byId, ['13726']);
  assert.equal(out.say, 'C\'est de la samba.');

  const unknown = gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {artiste: 'Personne'}) : say('Je ne peux pas te présenter cet artiste.')));
  const none = await createBrain({apiKey: 'k', fetcher: unknown.fetcher, lookupArtist: async () => null}).understand({text: 'qui est Personne ?'});
  assert.deepEqual(none.intent, {intent: 'question', artistId: null, artist: 'Personne', answer: 'Je ne peux pas te présenter cet artiste.'});
  assert.equal(unknown.seen[1].body.contents[2].parts[0].functionResponse.response.trouve, false);

  // Une fiche en panne ne fait pas tomber la réponse.
  const broken = await createBrain({apiKey: 'k', fetcher: gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {artiste: 'X'}) : say('Je ne sais pas.'))).fetcher, lookupArtist: async () => { throw new Error('upstream_busy'); }}).understand({text: 'qui est X ?'});
  assert.equal(broken.say, 'Je ne sais pas.');

  const loop = gemini(() => call('question_artiste', {artiste: 'X'}));
  assert.deepEqual((await createBrain({apiKey: 'k', fetcher: loop.fetcher, lookupArtist: async () => FICHE}).understand({text: 'qui est X ?'})).intent, {intent: 'inconnu'});
  assert.equal(loop.seen.length, 2, 'pas de boucle sans fin');
});

test('un modèle saturé passe la main au suivant ; si tous échouent, erreur', async () => {
  const {fetcher, seen} = gemini(model => (model === 'rapide' ? 503 : call('fredonner')));
  const out = await createBrain({apiKey: 'k', fetcher, models: ['rapide', 'Nom Invalide!', 'solide']}).understand({text: 'x'});
  assert.equal(out.model, 'solide');
  assert.deepEqual(seen.map(s => s.model), ['rapide', 'solide']);
  await assert.rejects(createBrain({apiKey: 'k', fetcher: gemini(() => 429).fetcher, models: ['a1b', 'b2c']}).understand({text: 'x'}), /model_429/);
  await assert.rejects(createBrain({apiKey: 'k', fetcher: gemini(() => ({candidates: []})).fetcher, models: ['a1b']}).understand({text: 'x'}), /model_empty/);
});

test('describe borne ce qui part vers le modèle', () => {
  const text = describe('a'.repeat(2000), {artists: Array.from({length: 100}, (_, i) => `Artiste ${i}`), genres: ['rap', 42 as any, '']}, {current: {artist: 'Cartola', title: 'O Mundo é um Moinho'}});
  assert.ok(text.length < 1600, String(text.length));
  assert.match(text, /Artiste 39\./);
  assert.doesNotMatch(text, /Artiste 40\b/);
  assert.match(text, /Ses styles préférés : rap\./);
  assert.match(text, /« O Mundo é um Moinho » de Cartola/);
  assert.match(describe('salut'), /goûts ne sont pas connus/);
});

test('route /api/voice/understand : réponse, refus et repli', async t => {
  const asked: any[] = [];
  const serve = async (voice: ReturnType<typeof createVoice>) => {
    const server = createServer((req, res) => { if (!voice.handleRequest(req, res)) { res.statusCode = 418; res.end(); } });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const port = (server.address() as AddressInfo).port;
    return (body: unknown, headers: Record<string, string> = {}) => new Promise<{status: number; data: any}>((resolve, reject) => {
      const req = request({host: '127.0.0.1', port, method: 'POST', path: '/api/voice/understand', headers: {host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json', ...headers}}, res => {
        const chunks: Buffer[] = []; res.on('data', c => chunks.push(c)); res.on('end', () => resolve({status: res.statusCode || 0, data: JSON.parse(Buffer.concat(chunks).toString() || 'null')}));
      });
      req.on('error', reject); req.end(typeof body === 'string' ? body : JSON.stringify(body));
    });
  };
  const ok = await serve(createVoice({brain: {async understand(input) { asked.push(input); return {intent: {intent: 'hum'}, say: '', model: 'm'}; }}}));
  assert.deepEqual(await ok({text: ' je cherche   un son ', tastes: {artists: ['PNL']}, context: 'pas un objet'}), {status: 200, data: {intent: {intent: 'hum'}, say: '', model: 'm'}});
  assert.deepEqual(asked, [{text: 'je cherche un son', tastes: {artists: ['PNL']}, context: undefined}]);
  assert.deepEqual(await ok({text: ''}), {status: 400, data: {error: 'invalid_text'}});
  assert.deepEqual(await ok({text: 'a'.repeat(601)}), {status: 400, data: {error: 'invalid_text'}});
  assert.deepEqual(await ok({text: 'x'}, {origin: 'https://ailleurs.example'}), {status: 403, data: {error: 'forbidden'}});
  assert.deepEqual(await (await serve(createVoice({})))({text: 'x'}), {status: 503, data: {error: 'brain_not_configured'}});
  const down = await serve(createVoice({brain: {async understand() { throw new Error('model_503 avec la clé AQ.secret'); }}}));
  assert.deepEqual(await down({text: 'x'}), {status: 503, data: {error: 'brain_unavailable'}});
});

test('la table lieu → styles entre dans la consigne, styles confirmés d\'abord', async () => {
  const places = [
    {city: 'Lagos', country: 'Nigeria', styles: [{name: 'Afrobeat', confirmedBy: ['hypothèse']}, {name: 'Afrobeats', confirmedBy: ['wikidata:P495']}, {name: 'Fuji', confirmedBy: ['wikidata:P495']}, {name: 'Highlife', confirmedBy: ['deezer:top-NG']}, {name: 'Juju', confirmedBy: ['wikidata:P495']}]},
    {city: 'Nulle part', styles: []}, {styles: [{name: 'Sans lieu'}]},
  ];
  assert.equal(placesGuide(places).trim().split('\n').pop(), 'Lagos, Nigeria : Afrobeats, Fuji, Highlife, Juju');
  assert.equal(placesGuide([]), '');
  const {fetcher, seen} = gemini(() => call('fredonner'));
  await createBrain({apiKey: 'k', fetcher, places}).understand({text: 'x'});
  assert.match(seen[0].body.systemInstruction.parts[0].text, /Lagos, Nigeria : Afrobeats, Fuji/);
});

test('ouvrir une page : seules les pages connues passent', async () => {
  const open = await createBrain({apiKey: 'k', fetcher: gemini(() => call('ouvrir', {page: 'galaxie'})).fetcher}).understand({text: 'montre-moi la galaxie'});
  assert.deepEqual(open.intent, {intent: 'ouvrir', page: 'galaxie'});
  const odd = await createBrain({apiKey: 'k', fetcher: gemini(() => call('ouvrir', {page: '../admin'})).fetcher}).understand({text: 'ouvre admin'});
  assert.deepEqual(odd.intent, {intent: 'inconnu'});
});

test('artiste sans fiche vérifiée : le modèle reçoit les faits du catalogue, sans bio ni pays, avec la consigne de ne rien affirmer', async () => {
  const catalog = {artistId: '4346637', name: 'MA2X', facts: {fans: 85687, genres: ['Rap/Hip Hop'], topTracks: [{id: 9, title: 'Te quiero'}], related: [{id: 1, name: 'RIDSA'}], firstRelease: '2014', lastRelease: '2025'}};
  const facts = factsOf(catalog);
  assert.equal(facts.bio, null); assert.equal(facts.pays, null);
  assert.match(String(facts.note), /Pas de biographie vérifiée/);
  assert.deepEqual(facts.titres_phares, ['Te quiero']);
  const {fetcher, seen} = gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {artiste: 'Ma2x'}) : say('MA2X fait du rap, son titre le plus écouté est Te quiero.')));
  const out = await createBrain({apiKey: 'k', fetcher, lookupArtist: async () => catalog}).understand({text: 'c\'est qui Ma2x ?'});
  assert.deepEqual(out.intent, {intent: 'question', artistId: '4346637', artist: 'MA2X', answer: 'MA2X fait du rap, son titre le plus écouté est Te quiero.'});
  assert.equal(seen[1].body.contents[2].parts[0].functionResponse.response.faits.bio, null);
});

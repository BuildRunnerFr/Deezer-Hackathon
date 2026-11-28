import test from 'node:test';
import assert from 'node:assert/strict';
import {identifyWithAcr, signAcr, parseAcrResponse} from '../src/hum/acr.ts';

const env = {ACRCLOUD_HOST: 'identify-eu-west-1.acrcloud.com', ACRCLOUD_ACCESS_KEY: 'cle-test', ACRCLOUD_ACCESS_SECRET: 'secret-test'};
const wav = Buffer.from('RIFF....WAVEfmt fausse-donnee-audio');
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json'}});

// Réponse humming calquée sur l'exemple de la doc ACRCloud (scores en texte, identifiants Deezer en texte).
const humming = {
  status: {msg: 'Success', version: '1.0', code: 0},
  metadata: {
    humming: [
      {title: 'Menina de Vermelho', artists: [{name: 'MC Menor JP'}], album: {name: 'Menina de Vermelho'}, acrid: 'a'.repeat(32), score: '0.91',
        external_ids: {}, external_metadata: {deezer: {album: {id: '1', name: 'x'}, artists: [{name: 'MC Menor JP', id: '42'}], track: {name: 'Menina de Vermelho', id: '3045191821'}}}},
      {title: 'Sans Deezer', artists: [{name: 'Inconnu'}], album: {name: ''}, acrid: 'b'.repeat(32), score: '0.70', external_ids: {}, external_metadata: {}},
      {title: 'Retrouvé par recherche', artists: [{name: 'Artiste B'}, {name: 'Feat'}], album: {name: ''}, acrid: 'c'.repeat(32), score: '0.64', external_ids: {}, external_metadata: {}},
      {title: 'Menina de Vermelho', artists: [{name: 'MC Menor JP'}], acrid: 'd'.repeat(32), score: '0.62', external_metadata: {deezer: {track: {id: '3045191821'}}}},
    ],
  },
};

function fakeTransport(log: {url: string; init?: RequestInit}[]): typeof fetch {
  return (async (input: any, init?: RequestInit) => {
    const url = String(input);
    log.push({url, init});
    if (url === 'https://identify-eu-west-1.acrcloud.com/v1/identify') return json(humming);
    if (url.startsWith('https://api.deezer.com/search')) {
      const q = new URL(url).searchParams.get('q') ?? '';
      return json(q.includes('Artiste B') ? {data: [{id: 777}]} : {data: []});
    }
    if (url === 'https://api.deezer.com/track/3045191821') return json({id: 3045191821, title: 'Menina de Vermelho', artist: {id: 42, name: 'MC Menor JP'}, album: {cover_medium: 'https://cdn-images.dzcdn.net/images/cover/x/250x250.jpg'}});
    if (url === 'https://api.deezer.com/track/777') return json({error: {type: 'DataException'}});
    throw new Error(`URL inattendue ${url}`);
  }) as typeof fetch;
}

test('signature HMAC-SHA1 sur un vecteur calculé avec openssl', () => {
  assert.equal(signAcr('secret-test', 'cle-test', '1700000000'), 'vFY7+5nKTutHTrYq0pVmms+bDS4=');
});

test('requête multipart signée, champs attendus par ACRCloud', async () => {
  const log: {url: string; init?: RequestInit}[] = [];
  await identifyWithAcr(wav, {transport: fakeTransport(log), env, now: () => 1_700_000_000_500});
  const call = log[0]!;
  assert.equal(call.init?.method, 'POST');
  const form = call.init?.body as FormData;
  assert.equal(form.get('access_key'), 'cle-test');
  assert.equal(form.get('data_type'), 'audio');
  assert.equal(form.get('signature_version'), '1');
  assert.equal(form.get('timestamp'), '1700000000');
  assert.equal(form.get('sample_bytes'), String(wav.length));
  assert.equal(form.get('signature'), 'vFY7+5nKTutHTrYq0pVmms+bDS4=');
  const sample = form.get('sample') as Blob;
  assert.equal(sample.size, wav.length);
});

test('réponse humming : seulement les candidats Deezer, dédoublonnés, triés, enrichis', async () => {
  const candidates = await identifyWithAcr(wav, {transport: fakeTransport([]), env});
  assert.deepEqual(candidates, [
    {trackId: 3045191821, title: 'Menina de Vermelho', artist: 'MC Menor JP', artistId: 42, cover: 'https://cdn-images.dzcdn.net/images/cover/x/250x250.jpg', confidence: 0.91, source: 'acr'},
    {trackId: 777, title: 'Retrouvé par recherche', artist: 'Artiste B, Feat', confidence: 0.64, source: 'acr'},
  ]);
});

test('music : score 70..100 ramené à 0..1, tri décroissant', () => {
  const music = Array.from({length: 7}, (_, i) => ({title: `T${i}`, artists: [{name: 'A'}], score: 70 + i, external_metadata: {deezer: {track: {id: String(i + 1)}}}}));
  const raws = parseAcrResponse({status: {code: 0}, metadata: {music}});
  assert.equal(raws[0]!.confidence, 0.76);
  assert.equal(raws[0]!.deezerId, 7);
});

test('aucun résultat (code 1001) → liste vide ; autre code → erreur sans secret', async () => {
  const none = (async () => json({status: {code: 1001, msg: 'No result'}})) as typeof fetch;
  assert.deepEqual(await identifyWithAcr(wav, {transport: none, env}), []);
  const bad = (async () => json({status: {code: 3014, msg: 'invalid signature'}})) as typeof fetch;
  await assert.rejects(identifyWithAcr(wav, {transport: bad, env}), (e: Error) => /3014/.test(e.message) && !e.message.includes('secret-test') && !e.message.includes('cle-test'));
});

test('variables absentes → erreur française qui les nomme, sans appel réseau', async () => {
  let called = false;
  const transport = (async () => {called = true; return json({});}) as typeof fetch;
  await assert.rejects(identifyWithAcr(wav, {transport, env: {ACRCLOUD_HOST: 'h.acrcloud.com'}}), /il manque ACRCLOUD_ACCESS_KEY, ACRCLOUD_ACCESS_SECRET dans track1\/\.env/);
  assert.equal(called, false);
});

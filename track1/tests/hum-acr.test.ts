import test from 'node:test';
import assert from 'node:assert/strict';
import {identifyWithAcr, signAcr, parseAcrResponse, mergeWindows, resample, audioSample} from '../src/hum/acr.ts';
import {decodeWav, encodeWav} from '../src/hum/wav.ts';

const env = {ACRCLOUD_HOST: 'identify-eu-west-1.acrcloud.com', ACRCLOUD_ACCESS_KEY: 'cle-test', ACRCLOUD_ACCESS_SECRET: 'secret-test'};
const wav = Buffer.from('RIFF....WAVEfmt fausse-donnee-audio');
const noPrint = async () => null; // pas d'empreinte locale : envoi audio brut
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
  await identifyWithAcr(wav, {transport: fakeTransport(log), env, now: () => 1_700_000_000_500, fingerprint: noPrint});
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
  const candidates = await identifyWithAcr(wav, {transport: fakeTransport([]), env, fingerprint: noPrint});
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
  assert.deepEqual(await identifyWithAcr(wav, {transport: none, env, fingerprint: noPrint}), []);
  const bad = (async () => json({status: {code: 3014, msg: 'invalid signature'}})) as typeof fetch;
  await assert.rejects(identifyWithAcr(wav, {transport: bad, env, fingerprint: noPrint}), (e: Error) => /3014/.test(e.message) && !e.message.includes('secret-test') && !e.message.includes('cle-test'));
});

test('variables absentes → erreur française qui les nomme, sans appel réseau', async () => {
  let called = false;
  const transport = (async () => {called = true; return json({});}) as typeof fetch;
  await assert.rejects(identifyWithAcr(wav, {transport, env: {ACRCLOUD_HOST: 'h.acrcloud.com'}}), /il manque ACRCLOUD_ACCESS_KEY, ACRCLOUD_ACCESS_SECRET dans track1\/\.env/);
  assert.equal(called, false);
});

test('empreinte de fredonnement : sample_hum en data_type=fingerprint, signature adaptée, WAV non envoyé', async () => {
  const log: {url: string; init?: RequestInit}[] = [];
  const hum = Buffer.from('empreinte-fredonnement'), audio = Buffer.from('empreinte-audio');
  const candidates = await identifyWithAcr(wav, {transport: fakeTransport(log), env, now: () => 1_700_000_000_000, fingerprint: async () => ({sampleHum: hum, sample: audio})});
  const form = log[0]!.init?.body as FormData;
  assert.equal(form.get('data_type'), 'fingerprint');
  assert.equal(form.get('sample_hum_bytes'), String(hum.length));
  assert.equal((form.get('sample_hum') as Blob).size, hum.length);
  assert.equal(form.get('sample_bytes'), String(audio.length));
  assert.equal(form.get('signature'), signAcr('secret-test', 'cle-test', '1700000000', 'fingerprint'));
  assert.notEqual(form.get('signature'), signAcr('secret-test', 'cle-test', '1700000000', 'audio'));
  assert.equal(candidates[0]!.trackId, 3045191821);
});

test('recherche Deezer : nouvel essai sans les parenthèses du titre', async () => {
  const queries: string[] = [];
  const transport = (async (input: any) => {
    const url = String(input);
    if (url.endsWith('/v1/identify')) return json({status: {code: 0}, metadata: {humming: [{title: 'Volta La Carta (Live Tour)', artists: [{name: 'Fabrizio De André'}], score: '0.43'}]}});
    if (url.includes('/search')) {const q = new URL(url).searchParams.get('q')!; queries.push(q); return json({data: q.includes('(') ? [] : [{id: 55}]});}

    return json({id: 55, title: 'Volta la carta', artist: {id: 9, name: 'Fabrizio De André'}});
  }) as typeof fetch;
  const [c] = await identifyWithAcr(wav, {transport, env, fingerprint: noPrint});
  assert.equal(c!.trackId, 55);
  assert.deepEqual(queries, ['artist:"Fabrizio De André" track:"Volta La Carta (Live Tour)"', 'artist:"Fabrizio De André" track:"Volta La Carta"']);
});

test('recherche libre gardée seulement si le titre concorde ; quota Deezer réessayé', async () => {
  let quota = 0;
  const transport = (title: string) => (async (input: any) => {
    const url = String(input);
    if (url.endsWith('/v1/identify')) return json({status: {code: 0}, metadata: {humming: [{title, artists: [{name: 'Fabrizio De Andre'}], score: '0.5'}]}});
    if (url.includes('/search')) {
      const q = new URL(url).searchParams.get('q')!;
      if (!quota++) return json({error: {type: 'Exception', message: 'Quota limit exceeded', code: 4}});
      return json({data: q.includes('artist:') ? [] : [{id: 66, title: 'Autre chose', artist: {name: 'Fabrizio De André'}}, {id: 77, title: 'Volta La Carta (Live)', artist: {name: 'Fabrizio De André'}}]});
    }
    return json({});
  }) as typeof fetch;
  assert.equal((await identifyWithAcr(wav, {transport: transport('Volta la carta'), env, fingerprint: noPrint}))[0]!.trackId, 77);
  assert.equal(quota > 1, true);
  assert.deepEqual(await identifyWithAcr(wav, {transport: transport('Rien à voir'), env, fingerprint: noPrint}), []);
});

test('fusion des fenêtres : meilleure confiance par titre, doute réduit quand un titre est revu', () => {
  const merged = mergeWindows([
    [{title: 'Menina de Vermelho', artist: 'MC Menor JP, RAMONMIX', confidence: 0.6}, {title: 'Obscur', artist: 'X', confidence: 0.5}],
    [{title: 'Menina De Vermelho (Sped Up)', artist: 'MC Menor JP', confidence: 0.7, deezerId: 3045191821}],
    [{title: 'Obscur', artist: 'Y', confidence: 0.1}],
  ]);
  assert.equal(merged[0]!.title, 'Menina De Vermelho (Sped Up)');
  assert.equal(merged[0]!.deezerId, 3045191821);
  assert.ok(Math.abs(merged[0]!.confidence - (1 - 0.3 * 0.8)) < 1e-9);
  assert.equal(merged.find(r => r.artist === 'X')!.confidence, 0.5); // autre artiste : pas fusionné
});

test('plusieurs fenêtres : une requête chacune, 2 à la fois, une fenêtre en échec n’annule pas les autres', async () => {
  let calls = 0, active = 0, peak = 0;
  const transport = (async (input: any, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/v1/identify')) {
      const n = ++calls; active++; peak = Math.max(peak, active);
      await new Promise(r => setTimeout(r, 5)); active--;
      assert.equal((init!.body as FormData).get('data_type'), 'fingerprint');
      if (n === 2) return json({}, 500);
      return json({status: {code: 0}, metadata: {humming: [{title: 'Menina de Vermelho', artists: [{name: 'MC Menor JP'}], score: n === 1 ? '0.5' : '0.6', external_metadata: {deezer: {track: {id: '3045191821'}}}}]}});
    }
    return json({id: 3045191821, title: 'Menina de Vermelho', artist: {id: 42, name: 'MC Menor JP'}});
  }) as typeof fetch;
  const print = (label: string) => ({sampleHum: Buffer.from(label), label, durationMs: 8000});
  const [c] = await identifyWithAcr(wav, {transport, env, qpsDelayMs: 0, fingerprint: async () => [print('entier'), print('fenetre1'), print('fenetre2')]});
  assert.equal(calls, 3);
  assert.equal(peak, 2);
  assert.ok(Math.abs(c!.confidence - (1 - 0.4 * 0.8)) < 1e-9);
});

test('toutes les fenêtres en échec : erreur', async () => {
  const transport = (async () => json({status: {code: 3003, msg: 'limit exceeded'}})) as typeof fetch;
  await assert.rejects(identifyWithAcr(wav, {transport, env, qpsDelayMs: 0, fingerprint: async () => [{sampleHum: Buffer.from('a')}, {sampleHum: Buffer.from('b')}]}), /3003/);
});

// Une vraie prise de test : 0,4 s de silence, 2 s de note tenue à 220 Hz, 0,4 s de silence, à 16 kHz.
function take(rate = 16000): Buffer {
  const x = new Float32Array(Math.round(2.8 * rate));
  for (let i = Math.round(0.4 * rate); i < Math.round(2.4 * rate); i++) x[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / rate);
  return encodeWav(x, rate);
}
const fieldsOf = (init?: RequestInit) => init!.body as FormData;

test('resample : durée conservée, niveau conservé, identité à fréquence égale', () => {
  const pcm = decodeWav(take());
  const down = resample(pcm.samples, 16000, 8000);
  assert.ok(Math.abs(down.length - pcm.samples.length / 2) <= 1);
  const peak = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(Math.abs(peak(down) - 0.3) < 0.03, String(peak(down)));
  assert.equal(resample(pcm.samples, 16000, 16000), pcm.samples);
  assert.equal(resample(new Float32Array(0), 16000, 8000).length, 0);
});

test('audioSample : WAV mono à la fréquence demandée, silences coupés ; un fichier illisible part tel quel', () => {
  const out = decodeWav(audioSample(take(), 8000));
  assert.equal(out.sampleRate, 8000);
  const seconds = out.samples.length / out.sampleRate;
  assert.ok(seconds > 1.8 && seconds < 2.3, `${seconds} s`);
  assert.equal(decodeWav(audioSample(take(), 16000)).sampleRate, 16000);
  assert.equal(audioSample(wav, 8000), wav);
});

test('voie audio : la prise nettoyée part en data_type=audio, sans calcul d’empreinte', async () => {
  const log: {url: string; init?: RequestInit}[] = [];
  let printed = 0;
  const out = await identifyWithAcr(take(), {env, route: 'audio', transport: fakeTransport(log), fingerprint: async () => {printed++; return {sampleHum: Buffer.from('fp')};}});
  assert.equal(printed, 0);
  const calls = log.filter(l => l.url.endsWith('/v1/identify'));
  assert.equal(calls.length, 1);
  const form = fieldsOf(calls[0].init);
  assert.equal(form.get('data_type'), 'audio');
  assert.equal(form.get('sample_hum'), null);
  const sent = Buffer.from(await (form.get('sample') as Blob).arrayBuffer());
  assert.equal(decodeWav(sent).sampleRate, 8000);
  assert.equal(form.get('sample_bytes'), String(sent.length));
  assert.equal(out[0].trackId, 3045191821);
  // ACR_AUDIO_RATE=16000 et ACR_ROUTE dans l'environnement font la même chose sans option.
  const log16: {url: string; init?: RequestInit}[] = [];
  await identifyWithAcr(take(), {env: {...env, ACR_ROUTE: 'audio', ACR_AUDIO_RATE: '16000'}, transport: fakeTransport(log16), fingerprint: noPrint});
  const sent16 = Buffer.from(await (fieldsOf(log16.find(l => l.url.endsWith('/v1/identify'))!.init).get('sample') as Blob).arrayBuffer());
  assert.equal(decodeWav(sent16).sampleRate, 16000);
});

test('voie both : empreinte et audio partent tous les deux ; un refus de l’audio (code 2004) garde le résultat de l’empreinte', async () => {
  const types: string[] = [];
  const transport = (async (input: any, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/v1/identify')) {
      const type = String(fieldsOf(init).get('data_type'));
      types.push(type);
      return type === 'audio' ? json({status: {code: 2004, msg: "Can't generate fingerprint"}}) : json(humming);
    }
    return fakeTransport([])(input, init);
  }) as typeof fetch;
  const out = await identifyWithAcr(take(), {env, route: 'both', transport, fingerprint: async () => ({sampleHum: Buffer.from('fp')}), qpsDelayMs: 0});
  assert.deepEqual(types.sort(), ['audio', 'fingerprint']);
  assert.equal(out[0].trackId, 3045191821);
});

test('voie par défaut inchangée : une valeur inconnue de ACR_ROUTE retombe sur l’empreinte', async () => {
  const log: {url: string; init?: RequestInit}[] = [];
  await identifyWithAcr(take(), {env: {...env, ACR_ROUTE: 'nimporte'}, transport: fakeTransport(log), fingerprint: async () => ({sampleHum: Buffer.from('fp')})});
  const calls = log.filter(l => l.url.endsWith('/v1/identify'));
  assert.equal(calls.length, 1);
  assert.equal(fieldsOf(calls[0].init).get('data_type'), 'fingerprint');
});

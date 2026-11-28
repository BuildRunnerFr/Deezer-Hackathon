// Second avis hum2song, sans réseau ni modèle : client (serveur absent, lent, réponse abîmée), fusion avec ACRCloud
// et route /api/hum. Le seul « serveur » appelé ici est un faux, ou un port fermé de la machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {mkdtempSync, mkdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHumServe, blendHum2song, keepFirst, sameWork, H2S_SURE, H2S_FLOOR, type HumDeps} from '../src/hum/routes.ts';
import {identifyWithHum2song, type Hum2songMatch} from '../src/hum/hum2song.ts';
import {encodeWav} from '../src/hum/wav.ts';
import type {Candidate, Deezer, TrackInfo} from '../src/hum/contracts.ts';

const acr = (trackId: number, confidence: number, title = `Titre ${trackId}`, artist = `Artiste ${trackId}`): Candidate => ({trackId, title, artist, confidence, source: 'acr'});
const h2s = (trackId: number, score: number, title = `Titre ${trackId}`, artist = `Artiste ${trackId}`): Hum2songMatch => ({trackId, title, artist, score});
const ids = (list: Candidate[]) => list.map(c => c.trackId);
// Le front retrie par confiance : la liste doit déjà être dans cet ordre.
const sorted = (list: Candidate[]) => list.every((c, i) => i === 0 || list[i - 1].confidence >= c.confidence);

test('sans réponse de hum2song, la liste et « trouvé » ne changent pas', () => {
  const base = [acr(1, 0.4), acr(2, 0.2)];
  for (const matches of [[], [h2s(9, H2S_FLOOR - 0.01)]]) {
    assert.deepEqual(blendHum2song(base, false, matches), {list: base, found: false, decidedBy: 'base'});
  }
});

test('ACRCloud sûr reste premier, même si hum2song est sûr d’un autre titre', () => {
  const r = blendHum2song([acr(1, 0.96), acr(2, 0.3)], true, [h2s(9, 0.8), h2s(2, 0.4)]);
  assert.equal(r.list[0].trackId, 1); assert.equal(r.list[0].confidence, 0.96); assert.equal(r.found, true);
  assert.ok(sorted(r.list), 'le titre de hum2song ne dépasse pas celui d’ACRCloud');
});

test('accord des deux moteurs : le score monte, la fiche d’ACRCloud est gardée', () => {
  const base = [acr(5, 0.5, 'Autre'), {...acr(1, 0.45, 'Menina de Vermelho', 'MC Menor JP'), isrc: 'X', startMs: 1000}];
  // Accord sur un score faible de hum2song : le titre passe en tête et son score monte, sans être annoncé « trouvé ».
  const faint = blendHum2song(base, false, [h2s(1, 0.4977, 'Menina de Vermelho', 'MC Menor JP'), h2s(7, 0.4937)]);
  assert.equal(faint.list[0].trackId, 1); assert.ok(faint.list[0].confidence > 0.45); assert.equal(faint.found, false); assert.ok(faint.list[0].confidence < 0.75);
  const r = blendHum2song(base, false, [h2s(1, 0.56, 'Menina de Vermelho', 'MC Menor JP'), h2s(7, 0.52)]);
  assert.equal(r.decidedBy, 'accord'); assert.equal(r.list[0].trackId, 1);
  assert.ok(r.list[0].confidence > 0.75); assert.equal(r.found, true);
  assert.equal(r.list[0].isrc, 'X'); assert.equal(r.list[0].source, 'acr'); assert.ok(sorted(r.list));
  // Deux éditions du même enregistrement comptent pour le même titre ; le même nom chez un autre artiste, non.
  assert.equal(sameWork(h2s(1, 1, 'Papaoutai', 'Stromae'), h2s(2, 1, 'Papaoutai (Radio Edit)', 'Stromae')), true);
  assert.equal(sameWork(h2s(1, 1, 'Papaoutai', 'Stromae'), h2s(2, 1, 'Papaoutai', 'Autre')), false);
});

test('ACRCloud sans rien : hum2song décide seul au-dessus du seuil, avec de l’avance sur le suivant', () => {
  const sure = blendHum2song([], false, [h2s(9, H2S_SURE + 0.05), h2s(8, 0.4)]);
  assert.equal(sure.found, true); assert.equal(sure.list[0].trackId, 9); assert.equal(sure.list[0].source, 'hum2song');
  assert.ok(sure.list[0].confidence >= 0.75); assert.ok(sorted(sure.list));
  for (const matches of [[h2s(9, H2S_SURE - 0.01), h2s(8, 0.35)], [h2s(9, 0.62), h2s(8, 0.55)]]) {
    const weak = blendHum2song([], false, matches);
    assert.equal(weak.found, false); assert.equal(weak.list[0].trackId, 9); assert.ok(weak.list.every(c => c.confidence < 0.75));
  }
  // Candidats faibles d'ACRCloud + hum2song sûr : hum2song passe devant.
  const over = blendHum2song([acr(1, 0.5)], false, [h2s(9, 0.66), h2s(8, 0.4)]);
  assert.deepEqual(ids(over.list).slice(0, 2), [9, 1]); assert.equal(over.found, true); assert.ok(sorted(over.list));
});

test('le 1er d’ACRCloud reste dans les trois affichés, sans les dépasser dans le tri du front', () => {
  const first = acr(1, 0.2);
  const list = [acr(7, 0.7), acr(8, 0.68), acr(9, 0.66), acr(6, 0.4), first];
  const out = keepFirst(list, first, 3);
  assert.deepEqual(ids(out), [7, 8, 1]); assert.ok(sorted(out));
  assert.deepEqual(ids(keepFirst(list, first, 5)), [7, 8, 1, 9, 6]);
  assert.deepEqual(ids(keepFirst(list, acr(8, 0.68), 3)), [7, 8, 9]);
  assert.deepEqual(ids(keepFirst(list, {...first, source: 'local'}, 3)), [7, 8, 9]);
});

test('des suggestions de hum2song pas sûres ne passent pas devant un ACRCloud moyen (essai PARISIENNE)', () => {
  const r = blendHum2song([acr(1, 0.59)], false, [h2s(9, 0.5622), h2s(8, 0.5448), h2s(7, 0.5092)]);
  assert.equal(r.found, false); assert.equal(r.list[0].trackId, 1); assert.ok(sorted(r.list));
  assert.ok(r.list.slice(1).every(c => c.confidence <= 0.55));
});

test('titre de la démo (bonus de classement) : premier quand rien n’est sûr, jamais affirmé sur le bonus', () => {
  const demo = {...h2s(9, 0.5), boost: 0.05};
  const r = blendHum2song([acr(1, 0.74), acr(2, 0.3)], false, [demo, h2s(8, 0.53)]);
  assert.equal(r.list[0].trackId, 9); assert.equal(r.found, false); assert.ok(r.list[0].confidence < 0.75); assert.ok(sorted(r.list));
  assert.ok(r.list.some(c => c.trackId === 1)); assert.ok(!('boost' in r.list[0]));
  // ACRCloud sûr d'un autre titre : il reste premier.
  assert.equal(blendHum2song([acr(1, 0.96)], true, [demo, h2s(8, 0.4)]).list[0].trackId, 1);
  // Sûr par son score mesuré : annoncé.
  assert.equal(blendHum2song([], false, [{...h2s(9, 0.7), boost: 0.05}, h2s(8, 0.5)]).found, true);
});

test('client : l’ordre tient compte du bonus de la démo', async () => {
  const out = await identifyWithHum2song(wav, {}, async () => Response.json({candidates: [{trackId: 2, score: 0.53}, {trackId: 9, score: 0.5, boost: 0.05}]}));
  assert.deepEqual(out.map(m => [m.trackId, m.score, m.boost]), [[9, 0.5, 0.05], [2, 0.53, undefined]]);
});

test('secours local « trouvé » : un titre sûr de hum2song passe devant', () => {
  const local: Candidate[] = [{trackId: 3, title: 'T', artist: 'A', confidence: 0.82, source: 'local'}];
  assert.equal(blendHum2song(local, true, [h2s(9, 0.7), h2s(8, 0.4)]).list[0].trackId, 9);
  assert.equal(blendHum2song(local, true, [h2s(9, 0.45), h2s(8, 0.4)]).list[0].trackId, 3);
});

const wav = encodeWav(Float32Array.from({length: 4000}, (_, i) => Math.sin(i / 10) * 0.5), 8000);

test('client : serveur absent, trop lent, en erreur ou coupé → liste vide', async t => {
  const server = createServer(() => {}); // ne répond jamais
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as {port: number}).port;
  t.after(() => {server.closeAllConnections(); server.close();});
  const started = Date.now();
  assert.deepEqual(await identifyWithHum2song(wav, {HUM2SONG_URL: `http://127.0.0.1:${port}`}, fetch, 150), []);
  assert.ok(Date.now() - started < 2000);
  assert.deepEqual(await identifyWithHum2song(wav, {HUM2SONG_URL: 'http://127.0.0.1:1'}), []);
  const never: typeof fetch = async () => {throw new Error('ne doit pas être appelé');};
  assert.deepEqual(await identifyWithHum2song(wav, {HUM2SONG_URL: 'off'}, never), []);
  for (const body of ['pas du json', '{}', '{"candidates":"x"}']) {
    assert.deepEqual(await identifyWithHum2song(wav, {}, async () => new Response(body)), []);
  }
  assert.deepEqual(await identifyWithHum2song(wav, {}, async () => new Response('{}', {status: 422})), []);
  let url = '';
  const out = await identifyWithHum2song(wav, {}, async u => {url = String(u); return Response.json({candidates: [{trackId: 2, score: 0.4}, {trackId: 1, score: 0.6}, {trackId: -1, score: 0.9}, {trackId: 3}]});});
  assert.equal(url, 'http://127.0.0.1:3317/chercher'); assert.deepEqual(out.map(m => m.trackId), [1, 2]);
});

test('route : serveur hum2song absent → même réponse que sans lui ; présent → il complète ACRCloud', async t => {
  const repo = mkdtempSync(join(tmpdir(), 'h2s-'));
  mkdirSync(join(repo, 'track1'));
  t.after(() => rmSync(repo, {recursive: true, force: true}));
  const info = (id: number): TrackInfo => ({trackId: id, title: `Titre ${id}`, artist: `Artiste ${id}`, artistId: id, cover: `c${id}`});
  const deezer: Deezer = {async track(id) {return info(id);}, async trackDetails(id) {return info(id);}, async search() {return [];}, async related() {return [];}, async searchArtist() {return [];}, async artistTop() {return [];}};
  const run = async (over: Partial<HumDeps>) => {
    const serve = createHumServe({identifyWithAcr: async () => [acr(1, 0.4)], identifyWithMelody: async () => [], transcribe: async () => '', deezer, env: {HUM_SAVE: '0'}, ...over});
    const form = new FormData();
    form.append('audio', new Blob([new Uint8Array(wav)], {type: 'audio/wav'}), 'hum.wav');
    const request = new Request('http://localhost/', {method: 'POST', body: form});
    const req = Object.assign(Readable.from([Buffer.from(await request.arrayBuffer())]), {method: 'POST', headers: {'content-type': request.headers.get('content-type')!}}) as any;
    let text = '';
    const res = {statusCode: 200, setHeader() {}, end(b?: string) {text = b || '';}} as any;
    await serve({path: '/api/hum', req, res, root: join(repo, 'track1')});
    return JSON.parse(text);
  };
  const without = await run({identifyWithHum2song: async () => []});
  const absent = await run({identifyWithHum2song: w => identifyWithHum2song(w, {HUM2SONG_URL: 'http://127.0.0.1:1'})});
  assert.deepEqual(absent, without);
  assert.deepEqual(await run({identifyWithHum2song: async () => {throw new Error('panne');}}), without);
  const second = await run({identifyWithHum2song: async () => [h2s(9, 0.7), h2s(8, 0.4)]});
  assert.equal(second.engine, 'hum2song'); assert.equal(second.found, true);
  assert.equal(second.candidates[0].trackId, 9); assert.equal(second.candidates[0].cover, 'c9'); assert.equal(second.candidates[0].artistId, 9);

  // Jamais de réponse vide : même sous le plancher, hum2song donne trois « peut-être », jamais « trouvé ».
  const faint = await run({identifyWithAcr: async () => [], identifyWithHum2song: async () => [h2s(9, 0.25), h2s(8, 0.2), h2s(7, 0.1), h2s(6, 0.05)]});
  assert.deepEqual(ids(faint.candidates), [9, 8, 7]); assert.equal(faint.found, false);
  assert.ok(faint.candidates.every((c: Candidate) => c.confidence <= 0.2 && c.cover));
  // Un seul titre d'ACRCloud sous le seuil : complété à trois, sans doublon, ACRCloud en tête.
  const short = await run({identifyWithAcr: async () => [acr(1, 0.74)], identifyWithHum2song: async () => [h2s(1, 0.2), h2s(8, 0.2), h2s(7, 0.1)]});
  assert.deepEqual(ids(short.candidates), [1, 8, 7]); assert.ok(sorted(short.candidates));
});

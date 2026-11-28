// Banc d'essai du fredonnement : reclassement par popularité, préparation de l'audio, quota et cache ACRCloud.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {popularity, preferPopular, rankHum, POP_WEIGHT} from '../src/hum/routes.ts';
import type {Candidate, Deezer} from '../src/hum/contracts.ts';
import {createBancTransport, readQuota} from '../scripts/hum/banc-acr.ts';

const cand = (trackId: number, title: string, confidence: number): Candidate => ({trackId, title, artist: `Artiste ${trackId}`, artistId: trackId, cover: 'https://exemple.test/c.jpg', confidence, source: 'acr'});
const fakeDeezer = (ranks: Record<number, number>): Deezer => ({
  track: async id => ({trackId: id, title: `Titre ${id}`, artist: `Artiste ${id}`, rank: ranks[id]}),
  trackDetails: async () => null, search: async () => [], related: async () => [], searchArtist: async () => [], artistTop: async () => [],
});

test('popularité : 0 sous 10 000, 1 au-dessus d’un million, croissante entre les deux', () => {
  assert.equal(popularity(undefined), 0);
  assert.equal(popularity(5_000), 0);
  assert.equal(popularity(100_000), 0.5);
  assert.equal(popularity(2_000_000), 1);
});

test('reclassement : un titre très écouté passe devant un titre obscur un peu mieux noté, la confiance affichée ne change pas', async () => {
  const out = await preferPopular([cand(1, 'Lyubimka', 0.5), cand(2, 'RR 9.1', 0.3)], fakeDeezer({1: 196_000, 2: 929_000}));
  assert.deepEqual(out.map(c => [c.trackId, c.confidence]), [[2, 0.3], [1, 0.5]]);
});

test('reclassement : une reconnaissance nette n’est pas détrônée par un titre populaire mal noté', async () => {
  const out = await preferPopular([cand(1, 'Net', 0.96), cand(2, 'Tube', 0.2)], fakeDeezer({1: 300_000, 2: 990_000}));
  assert.equal(out[0].trackId, 1);
});

test('reclassement : poids nul, ordre inchangé ; candidats locaux sans bonus', async () => {
  const list = [cand(1, 'a', 0.5), cand(2, 'b', 0.4)];
  assert.deepEqual(await preferPopular(list, fakeDeezer({1: 1, 2: 999_999}), {popWeight: 0}), list);
  const local = await preferPopular(list.map(c => ({...c, source: 'local' as const})), fakeDeezer({1: 1, 2: 999_999}));
  assert.deepEqual(local.map(c => c.trackId), [1, 2]);
  assert.ok(POP_WEIGHT > 0);
});

test('chaîne complète : le 1er devient le titre populaire, sans être annoncé « trouvé » s’il reste peu sûr', async () => {
  const r = await rankHum([cand(1, 'Lyubimka', 0.5), cand(2, 'RR 9.1', 0.3)], [], false, fakeDeezer({1: 196_000, 2: 929_000}));
  assert.equal(r.top[0].trackId, 2);
  assert.equal(r.found, false);
});

test('banc : réponse ACRCloud mise en cache par empreinte, quota compté et jamais dépassé', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'banc-'));
  let sent = 0;
  const {transport, stats} = createBancTransport(dir, {max: 2, sleep: async () => {}, fetch: (async () => {sent++; return new Response('{"status":{"code":1001}}');}) as typeof fetch});
  const post = (bytes: string) => {
    const form = new FormData();
    form.append('sample_hum', new Blob([bytes]), 'sample_hum');
    form.append('data_type', 'fingerprint');
    form.append('timestamp', String(Math.random())); // la signature et l’horodatage ne changent pas la clé de cache
    return transport('https://identify.exemple.test/v1/identify', {method: 'POST', body: form});
  };
  await post('aaa'); await post('aaa'); await post('bbb');
  await assert.rejects(post('ccc'), /quota_atteint/);
  assert.equal(sent, 2);
  assert.deepEqual(stats, {cached: 1, sent: 2});
  assert.equal(readQuota(dir).count, 2);
  rmSync(dir, {recursive: true, force: true});
});

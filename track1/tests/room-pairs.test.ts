import test from 'node:test';
import assert from 'node:assert/strict';
import {roomPairs, composePairMix} from '../src/room/pairs.ts';
import {createDeezerCatalog} from '../src/room/catalog.ts';
import {memoryStore} from '../src/room/store.ts';
import type {Proximity} from '../src/room/mix.ts';
import type {Catalog, Track} from '../src/room/types.ts';

const track = (id: number, artistId = id): Track => ({id, title: `T${id}`, artist: {id: artistId, name: `A${artistId}`}, album: {id: 1, title: '', cover: ''}, preview: 'p', duration: 1});
const catalog: Catalog = {search: async () => [], track: async (id) => (id === 404 ? null : track(id, id >= 1000 ? 7 : id)), relatedArtists: async () => [], topTracks: async () => []};
const M = [{id: 'a', name: 'Inès', color: '#f00'}, {id: 'b', name: 'Sam', color: '#0f0'}, {id: 'c', name: 'Léo', color: '#00f'}];

test('roomPairs : voisins dans l’ordre de la salle, boucle dès trois, membres sans son ignorés', () => {
  const seeds = [{trackId: 30, memberId: 'c'}, {trackId: 10, memberId: 'a'}, {trackId: 11, memberId: 'a'}];
  assert.deepEqual(roomPairs(M, seeds).map((p) => [p.a, p.b, p.key]), [['a', 'c', '10,11,30']]);
  const all = [...seeds, {trackId: 20, memberId: 'b'}];
  assert.deepEqual(roomPairs(M, all).map((p) => p.key), ['10,11,20', '20,30', '10,11,30']);
  assert.deepEqual(roomPairs(M, [{trackId: 1, memberId: 'a'}]), []);
});

test('composePairMix à deux : sons de A, ponts, sons de B ; un artiste ne revient pas, les sons de départ non plus', async () => {
  const seeds = [{track: track(1), memberId: 'a'}, {track: track(2), memberId: 'b'}];
  const r = (await composePairMix(seeds, M, new Map([['1,2', [2, 1000, 1001, 5, 404, 6, 8]]]), catalog))!;
  // 1000 et 1001 ont le même artiste (7) : un seul passe ; 404 est introuvable ; 5 ponts visés.
  assert.deepEqual(r.playlist.map((p) => p.track.id), [1, 1000, 5, 6, 8, 2]);
  assert.match(r.summary, /entre les sons d’Inès et de Sam/);
  assert.deepEqual(r.route, r.playlist.map((p) => p.track.artist.id));
});

test('composePairMix : une paire sans trackMix rend null, la salle repasse alors au repli', async () => {
  const seeds = [{track: track(1), memberId: 'a'}, {track: track(2), memberId: 'b'}, {track: track(3), memberId: 'c'}];
  assert.equal(await composePairMix(seeds, M, new Map([['1,2', [9]], ['2,3', [8]]]), catalog), null);
});

test('composePairMix : avec la carte, les ponts d’une paire vont du côté du premier vers le second', async () => {
  const seeds = [{track: track(1), memberId: 'a'}, {track: track(2), memberId: 'b'}];
  // 50 est collé à B, 51 entre les deux, 52 collé à A : l'ordre de Deezer est 50, 51, 52.
  const prox: Proximity = {near: 0.4, nearWords: '', link: (c, s) => {
    const side = s.id === 1 ? {50: 0.1, 51: 0.5, 52: 0.9} : {50: 0.9, 51: 0.5, 52: 0.1};
    return {score: (side as Record<number, number>)[c.id] ?? 0, kind: 'near'};
  }};
  const r = (await composePairMix(seeds, M, new Map([['1,2', [50, 51, 52]]]), catalog, prox))!;
  assert.deepEqual(r.playlist.map((p) => p.track.id), [1, 52, 51, 50, 2]);
});

test('catalogue : chaque réponse est gardée, et resservie quand Deezer ne répond plus', async () => {
  const store = memoryStore();
  let online = true;
  const fetch = (async () => {
    if (!online) throw new Error('réseau coupé');
    return new Response(JSON.stringify({id: 3135553, title: 'One More Time', artist: {id: 27, name: 'Daft Punk'}, album: {id: 1}, preview: 'p', duration: 320}));
  }) as typeof globalThis.fetch;
  const live = createDeezerCatalog({fetch, store, minIntervalMs: 0});
  assert.equal((await live.track(3135553))?.title, 'One More Time');
  online = false;
  const offline = createDeezerCatalog({fetch, store, minIntervalMs: 0}); // nouveau serveur, cache mémoire vide
  assert.equal((await offline.track(3135553))?.artist.name, 'Daft Punk');
  await assert.rejects(offline.track(1), /Deezer injoignable/);
});

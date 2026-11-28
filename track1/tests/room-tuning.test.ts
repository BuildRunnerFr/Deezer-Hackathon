import test from 'node:test';
import assert from 'node:assert/strict';
import {composePairMix} from '../src/room/pairs.ts';
import {buildListening, rerank} from '../src/room/tuning.ts';
import {resolveWord, wordChips, ROOM_WORDS, type WordDef} from '../src/room/words.ts';
import type {AudioSpace, Catalog, Track} from '../src/room/types.ts';

const track = (id: number): Track => ({id, title: `T${id}`, artist: {id, name: `A${id}`}, album: {id: 1, title: '', cover: ''}, preview: 'https://cdnt-preview.dzcdn.net/x.mp3', duration: 30});
const catalog: Catalog = {search: async () => [], track: async (id) => track(id), relatedArtists: async () => [], topTracks: async () => []};
const M = [{id: 'moi', name: 'Moi', color: '#f00'}, {id: 'bia', name: 'Bia', color: '#0f0'}, {id: 'caio', name: 'Caio', color: '#00f'}];
const seeds = [{track: track(1), memberId: 'moi'}, {track: track(2), memberId: 'bia'}];

// Un espace d'écoute factice en 4 dimensions : x = goût de Moi, y = goût de Bia, z = autre chose, w = cuivres.
const V: Record<number, number[]> = {
  1: [1, 0, 0, 0], 2: [0, 1, 0, 0],
  10: [0.7, 0.7, 0, 0], // le pont parfait, premier chez Deezer
  11: [0.6, 0.5, 0.6, 0], // sosie du titre 14
  12: [0.6, 0.6, 0, 0.5], // le pont cuivré, troisième chez Deezer
  13: [0.5, 0.6, 0, 0], // un pont sans histoire
  14: [0.6, 0.5, 0.62, 0], // le titre que la salle va retirer
};
const W: Record<string, number[]> = {cuivres: [0, 0, 0, 1]};
const space = (vectors = V, words = W): AudioSpace => ({
  tracks: async (ts) => new Map(ts.filter((t) => vectors[t.id]).map((t) => [t.id, vectors[t.id]])),
  word: async (w) => words[w.id] ?? null,
});
const BRASS = resolveWord('cuivres')!;
const w = (def: WordDef, memberId: string) => ({def, memberId});
const mixes = () => new Map([['1,2', [10, 11, 12, 13, 14]]]);
const bridges = (r: {playlist: {seed: boolean; track: Track}[]}) => r.playlist.filter((p) => !p.seed).map((p) => p.track.id);

test('sans réglage, les ponts suivent l’ordre de Deezer et la réponse ne parle pas d’écoute', async () => {
  const r = (await composePairMix(seeds, M, mixes(), catalog))!;
  assert.deepEqual(bridges(r), [10, 11, 12, 13, 14]);
  assert.equal(r.tuning, undefined);
});

test('un mot fait monter le titre visé, le dit dans sa phrase et dans la synthèse', async () => {
  const r = (await composePairMix(seeds, M, mixes(), catalog, undefined, {space: space(), words: [w(BRASS, 'bia')], removed: []}))!;
  assert.equal(bridges(r)[0], 12, 'le pont cuivré passe devant');
  assert.deepEqual(r.tuning, {words: ['cuivres'], removed: 0, applied: true});
  const brass = r.playlist.find((p) => p.track.id === 12)!;
  assert.match(brass.reason, /avec des cuivres, comme l’a demandé Bia$/);
  assert.doesNotMatch(r.playlist.find((p) => p.track.id === 13)!.reason, /cuivres/, 'un titre sans cuivres ne les prétend pas');
  assert.match(r.summary, /Bia a demandé des cuivres : la playlist penche vers eux\.$/);
});

test('un titre retiré disparaît, son sosie recule, et il ne revient pas', async () => {
  const before = bridges((await composePairMix(seeds, M, mixes(), catalog))!);
  const r = (await composePairMix(seeds, M, mixes(), catalog, undefined, {space: space(), words: [], removed: [14]}))!;
  const after = bridges(r);
  assert.ok(!after.includes(14));
  assert.ok(after.indexOf(11) > before.indexOf(11), `le sosie 11 recule : ${before} → ${after}`);
  assert.deepEqual(r.tuning, {words: [], removed: 1, applied: true});
  assert.doesNotMatch(r.summary, /demandé/);
});

test('sans écoute : l’ordre de Deezer, applied = false, aucune phrase ne prétend le mot ; les retirés restent retirés', async () => {
  for (const s of [undefined, space({}, {}), space(V, {})]) {
    const r = (await composePairMix(seeds, M, mixes(), catalog, undefined, {space: s, words: [w(BRASS, 'bia')], removed: [11]}))!;
    assert.deepEqual(bridges(r), [10, 12, 13, 14]);
    assert.equal(r.tuning?.applied, false);
    assert.ok(r.playlist.every((p) => !/cuivres/.test(p.reason)));
    assert.doesNotMatch(r.summary, /cuivres/);
  }
});

test('un membre qui n’a mis qu’un mot n’a pas de paire, mais son mot compte pour toute la playlist', async () => {
  const r = (await composePairMix(seeds, M, mixes(), catalog, undefined, {space: space(), words: [w(BRASS, 'caio')], removed: []}))!;
  assert.equal(r.playlist.length, 7);
  assert.equal(bridges(r)[0], 12);
  assert.match(r.summary, /Caio a demandé des cuivres/);
});

test('rerank : un titre sans vecteur garde sa place, les autres se reclassent entre eux', () => {
  const l = buildListening(new Map([[1, V[1]], [2, V[2]], [10, V[10]], [12, V[12]], [13, V[13]]]), new Map([['cuivres', W.cuivres]]));
  const out = rerank([track(13), track(99), track(10), track(12)], l, {seedIds: [1, 2], removedIds: [], words: ['cuivres']});
  assert.equal(out[1].id, 99, 'le titre sans vecteur reste deuxième');
  assert.equal(out[0].id, 12);
});

test('dictionnaire des mots : une seule porte, tolérante, et des puces testées', () => {
  assert.equal(resolveWord('cuivres')?.id, 'cuivres');
  assert.equal(resolveWord(' Cuivre ')?.id, 'cuivres');
  assert.equal(resolveWord('Guitare électrique')?.id, 'guitare');
  assert.equal(resolveWord('violons')?.id, 'violon');
  assert.equal(resolveWord('Métal')?.id, 'metal');
  for (const bad of ['reggae', 'piano ballad', '', 42, null, 'x'.repeat(41)]) assert.equal(resolveWord(bad), null, String(bad));
  assert.ok(ROOM_WORDS.length >= 20);
  const chips = wordChips();
  assert.ok(chips.length >= 4 && chips.length <= 6);
  assert.ok(chips.some((c) => c.id === 'cuivres'));
  assert.deepEqual(Object.keys(chips[0]).sort(), ['id', 'label']);
});

test('un mot libre (traduit par Claude) se dit entre guillemets', async () => {
  const sunset: WordDef = {id: 'coucher de soleil', label: 'Coucher de soleil', prompt: 'warm mellow guitar, sunset mood', free: true};
  const r = (await composePairMix(seeds, M, mixes(), catalog, undefined, {space: space(V, {'coucher de soleil': [0, 0, 0, 1]}), words: [w(sunset, 'bia')], removed: []}))!;
  assert.equal(bridges(r)[0], 12);
  assert.match(r.playlist.find((p) => p.track.id === 12)!.reason, /côté « Coucher de soleil », comme l’a demandé Bia$/);
  assert.match(r.summary, /Bia a demandé « Coucher de soleil » : la playlist penche de ce côté\.$/);
  assert.deepEqual(r.tuning, {words: ['coucher de soleil'], removed: 0, applied: true});
});

test('buildListening : un centre donné remplace la moyenne des titres', () => {
  const tracks = new Map([[1, [1, 0]], [2, [1, 0.2]], [3, [0, 1]]]);
  const raw = buildListening(tracks, new Map());
  const given = buildListening(tracks, new Map(), [0.5, 0.5]);
  assert.notDeepEqual(raw.vector(1), given.vector(1));
  const v = given.vector(1)!;
  assert.ok(Math.abs(v[0] - Math.SQRT1_2) < 1e-9 && Math.abs(v[1] + Math.SQRT1_2) < 1e-9);
});

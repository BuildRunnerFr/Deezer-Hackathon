import test from 'node:test';
import assert from 'node:assert/strict';
import {createAlchemy} from '../src/room/alchemy.ts';
import {createFrozenMixes, frozenMixKey} from '../src/room/figes.ts';
import {memoryStore} from '../src/room/store.ts';
import {resolveWord} from '../src/room/words.ts';
import type {AudioSpace, Catalog, Track} from '../src/room/types.ts';

const MENINA = 3045191821, LUCKY = 66609426, IPANEMA = 70734536;
const track = (id: number, artistId: number, preview = 'https://cdnt-preview.dzcdn.net/x.mp3'): Track =>
  ({id, title: `T${id}`, artist: {id: artistId, name: `A${artistId}`}, album: {id: 1, title: '', cover: ''}, preview, duration: 30});
const members = [{id: 'moi', name: 'Moi', color: '#f00'}, {id: 'bia', name: 'Bia', color: '#0f0'}, {id: 'caio', name: 'Caio', color: '#00f'}];
const seed = (id: number, artistId: number, memberId: string) => ({track: track(id, artistId), memberId});
const H2 = [seed(MENINA, 1, 'moi'), seed(LUCKY, 2, 'bia')];
const piano = (memberId = 'caio') => ({def: resolveWord('piano')!, memberId});
const key = (over: Partial<Parameters<typeof frozenMixKey>[0]> = {}) => frozenMixKey({seeds: H2, minus: [], words: [], size: 4, ...over});

test('figés : seuls les gestes exacts du pitch ont une clé (sons dans l’ordre, mot de la liste), qui que soit la personne active', () => {
  assert.ok(key());
  assert.ok(key({seeds: [...H2, seed(IPANEMA, 3, 'caio')], words: [piano('moi')]}), 'H complète avec « piano »');
  assert.equal(key({seeds: H2.slice(0, 1)}), null, 'un seul son : pas de mélange');
  assert.equal(key({seeds: [H2[0], seed(67238735, 2, 'bia')]}), key(), 'une autre version de Get Lucky, trouvée par la recherche');
  assert.equal(key({seeds: [...H2, seed(602454222, 3, 'caio')]}), key({seeds: [...H2, seed(IPANEMA, 3, 'caio')]}), 'une autre version d’Ipanema');
  assert.equal(key({seeds: [H2[1], H2[0]]}), null, 'autre ordre');
  assert.equal(key({seeds: [H2[0], seed(LUCKY, 2, 'caio')]}), key(), 'une autre personne : même clé');
  assert.equal(key({seeds: [seed(MENINA, 1, 'moi'), seed(LUCKY, 2, 'moi')], words: [piano('bia')]}), key({words: [piano('moi')]}), 'sans changer de pastille');
  assert.equal(key({seeds: [H2[0], seed(123, 9, 'bia')]}), null, 'autre son');
  assert.equal(key({minus: [seed(LUCKY, 2, 'bia')]}), null, 'un retrait');
  assert.equal(key({words: [{def: resolveWord('guitare')!, memberId: 'caio'}]}), null, 'un mot hors liste');
  assert.notEqual(key(), key({words: [piano()]}));
  assert.notEqual(key({base: [{id: 1}, {id: 2}]}), key({base: [{id: 1}, {id: 3}]}), 'chaque voyage a ses mélanges');
  assert.notEqual(key({size: 4}), key({size: 6}));
});

test('figés : seul un mélange classé à l’écoute est gardé, le premier ; un extrait expiré part sans adresse', () => {
  const store = memoryStore();
  const frozen = createFrozenMixes(store, {record: true, now: () => 2_000_000_000_000});
  const item = (id: number, preview?: string) => ({track: track(id, 9, preview), tag: {kind: 'shares' as const, shares: []}, reason: ''});
  const tuning = {words: [], removed: 0, applied: true};
  frozen.put('k', {items: [item(1)], recipe: '', summary: '', source: 'deezer-order', tuning: {...tuning, applied: false}});
  assert.equal(frozen.get('k'), null, 'un repli n’est jamais figé');
  frozen.put('k', {items: [item(1, 'https://cdnt-preview.dzcdn.net/a.mp3?hdnea=exp=1000~acl=x~hmac=y'), item(2)], recipe: '', summary: '', source: 'clap', tuning});
  frozen.put('k', {items: [item(3)], recipe: '', summary: '', source: 'clap', tuning});
  const hit = frozen.get('k')!;
  assert.deepEqual(hit.items.map((i) => i.track.id), [1, 2], 'le premier mélange gardé ne change plus');
  assert.deepEqual([hit.items[0].track.preview, hit.items[0].track.stale], ['', true]);
  assert.equal(hit.items[1].track.stale, undefined);
});

test('figés : le creuset ressert le mélange gardé même si Deezer et l’écoute changent ensuite', async () => {
  const pool = (ids: number[]): Catalog => ({
    search: async () => [], track: async () => null, relatedArtists: async () => [], topTracks: async () => [],
    artistRadio: async () => ids.map((id) => track(id, id)),
  });
  const vectors: Record<number, number[]> = {[MENINA]: [1, 0, 0], [LUCKY]: [0, 1, 0], 11: [1, 0.2, 0], 12: [0.2, 1, 0], 13: [0.6, 0.6, 0], 21: [1, 1, 0.1], 22: [0.3, 0.9, 0.2], 23: [0.9, 0.1, 0.3]};
  const space: AudioSpace = {tracks: async (ts) => new Map(ts.filter((t) => vectors[t.id]).map((t) => [t.id, vectors[t.id]])), word: async () => null};
  const store = memoryStore();
  const input = {members, seeds: H2, minus: [], words: [], size: 2};
  // Sans ROOM_FIGER_MIX, rien n'est écrit : le serveur du pitch ne fait que lire le fichier.
  await createAlchemy({catalog: pool([21, 22, 23]), mixes: memoryStore(), space, frozen: createFrozenMixes(store)}).run(input);
  assert.equal(store.keys!().length, 0);
  const first = await createAlchemy({catalog: pool([11, 12, 13]), mixes: memoryStore(), space, frozen: createFrozenMixes(store, {record: true})}).run(input);
  assert.equal(first.source, 'clap');
  const later = await createAlchemy({catalog: pool([21, 22, 23]), mixes: memoryStore(), space, frozen: createFrozenMixes(store)}).run(input);
  assert.deepEqual(later.items.map((i) => i.track.id), first.items.map((i) => i.track.id));
  // Une entrée existante n'est jamais remplacée, même en mode écriture.
  const again = await createAlchemy({catalog: pool([21, 22, 23]), mixes: memoryStore(), space, frozen: createFrozenMixes(store, {record: true})}).run(input);
  assert.deepEqual(again.items.map((i) => i.track.id), first.items.map((i) => i.track.id));
  // Hors des gestes du pitch, rien n'est gardé : le mélange reste calculé en direct.
  const other = {...input, seeds: [H2[0], seed(IPANEMA, 3, 'caio')]};
  await createAlchemy({catalog: pool([11, 12, 13]), mixes: memoryStore(), space, frozen: createFrozenMixes(store, {record: true})}).run(other);
  const live = await createAlchemy({catalog: pool([21, 22, 23]), mixes: memoryStore(), space, frozen: createFrozenMixes(store)}).run(other);
  assert.ok(live.items.every((i) => [21, 22, 23].includes(i.track.id)));
});

test('figés : titre de tête du premier mélange, pris dans le vivier écouté, avec sa vraie raison', async () => {
  const pool: Catalog = {
    search: async () => [], track: async () => null, relatedArtists: async () => [], topTracks: async () => [],
    artistRadio: async () => [11, 12, 13, 14].map((id) => track(id, id)),
  };
  const vectors: Record<number, number[]> = {[MENINA]: [1, 0, 0], [LUCKY]: [0, 1, 0], 11: [1, 0.3, 0], 12: [0.3, 1, 0], 13: [0.6, 0.6, 0], 14: [0, 0.1, 1]};
  const space: AudioSpace = {tracks: async (ts) => new Map(ts.filter((t) => vectors[t.id]).map((t) => [t.id, vectors[t.id]])), word: async () => null};
  const input = {members, seeds: H2, minus: [], words: [], size: 4};
  // Sans titre de tête : le classement à l'écoute ; on y relève la raison du titre 14 (le moins proche de tous).
  const natural = await createAlchemy({catalog: pool, mixes: memoryStore(), space}).run(input);
  const fourteen = natural.items.find((i) => i.track.id === 14)!;
  assert.notEqual(natural.items[0].track.id, 14);
  const store = memoryStore();
  const run = (lead?: number, record = true) => createAlchemy({catalog: pool, mixes: memoryStore(), space, frozen: createFrozenMixes(store, {record, lead})}).run(input);
  const led = await run(14);
  assert.equal(led.items[0].track.id, 14);
  assert.deepEqual([led.items[0].tag, led.items[0].reason], [fourteen.tag, fourteen.reason], 'les parts sont celles des vrais vecteurs');
  assert.equal(led.items.length, 4);
  assert.equal(new Set(led.items.map((i) => i.track.id)).size, 4, 'pas de doublon');
  // Figé : resservi tel quel, même sans écriture ni titre de tête.
  assert.deepEqual((await run(undefined, false)).items.map((i) => i.track.id), led.items.map((i) => i.track.id));
  // Un titre absent du vivier ne s'invente pas : le mélange est figé tel que le serveur le calcule.
  const other = memoryStore();
  const absent = await createAlchemy({catalog: pool, mixes: memoryStore(), space, frozen: createFrozenMixes(other, {record: true, lead: 999})}).run(input);
  assert.deepEqual(absent.items.map((i) => i.track.id), natural.items.map((i) => i.track.id));
  // Hors écriture, le titre de tête ne change rien : le serveur du pitch calcule ou ressert, il ne choisit pas.
  const readOnly = await createAlchemy({catalog: pool, mixes: memoryStore(), space, frozen: createFrozenMixes(memoryStore(), {lead: 14})}).run(input);
  assert.deepEqual(readOnly.items.map((i) => i.track.id), natural.items.map((i) => i.track.id));
});

test('figés : rejoués par d’autres personnes, mêmes titres, parts rendues à qui a ajouté chaque son', async () => {
  const pool: Catalog = {
    search: async () => [], track: async () => null, relatedArtists: async () => [], topTracks: async () => [],
    artistRadio: async () => [11, 12, 13, 14].map((id) => track(id, id)),
  };
  const vectors: Record<number, number[]> = {[MENINA]: [1, 0, 0], [LUCKY]: [0, 1, 0], 11: [1, 0.3, 0], 12: [0.3, 1, 0], 13: [0.6, 0.6, 0], 14: [0.5, 0.2, 0.8]};
  const space: AudioSpace = {tracks: async (ts) => new Map(ts.filter((t) => vectors[t.id]).map((t) => [t.id, vectors[t.id]])), word: async () => null};
  const store = memoryStore();
  const run = (seeds: typeof H2, record = false) => createAlchemy({catalog: pool, mixes: memoryStore(), space, frozen: createFrozenMixes(store, {record})}).run({members, seeds, minus: [], words: [], size: 4});
  const first = await run(H2, true);
  // Bia et Moi échangés : mêmes titres, parts échangées.
  const swapped = await run([seed(MENINA, 1, 'bia'), seed(LUCKY, 2, 'moi')]);
  assert.deepEqual(swapped.items.map((i) => i.track.id), first.items.map((i) => i.track.id));
  for (const [a, b] of first.items.map((it, k) => [it, swapped.items[k]] as const)) {
    if (a.tag.kind !== 'shares' || b.tag.kind !== 'shares') continue;
    const pct = (t: typeof a.tag, m: string) => t.shares.find((s) => s.memberId === m)?.pct;
    assert.deepEqual([pct(b.tag, 'bia'), pct(b.tag, 'moi')], [pct(a.tag, 'moi'), pct(a.tag, 'bia')]);
    assert.match(b.reason, /% (Moi|Bia)/);
  }
  // Moi ajoute les deux sons (pastille jamais changée) : toute la part est à Moi.
  const alone = await run([seed(MENINA, 1, 'moi'), seed(LUCKY, 2, 'moi')]);
  assert.deepEqual(alone.items.map((i) => i.track.id), first.items.map((i) => i.track.id));
  for (const it of alone.items) if (it.tag.kind === 'shares') assert.deepEqual([it.tag.shares.length, it.tag.shares[0].memberId, it.reason], [1, 'moi', `${it.tag.shares[0].pct} % Moi`]);
});

test('figés : un titre de tête sorti du vivier (titres phares changés chez Deezer) est lu et écouté à part, sa raison vient de ses vecteurs', async () => {
  const pool: Catalog = {
    search: async () => [], relatedArtists: async () => [], topTracks: async () => [],
    track: async (id) => (id === 15 ? track(15, 15) : null),
    artistRadio: async () => [11, 12, 13, 14].map((id) => track(id, id)),
  };
  const vectors: Record<number, number[]> = {[MENINA]: [1, 0, 0], [LUCKY]: [0, 1, 0], 11: [1, 0.3, 0], 12: [0.3, 1, 0], 13: [0.6, 0.6, 0], 14: [0.5, 0.2, 0.8], 15: [0.1, 1, 0.1]};
  const space: AudioSpace = {tracks: async (ts) => new Map(ts.filter((t) => vectors[t.id]).map((t) => [t.id, vectors[t.id]])), word: async () => null};
  const led = await createAlchemy({catalog: pool, mixes: memoryStore(), space, frozen: createFrozenMixes(memoryStore(), {record: true, lead: 15})})
    .run({members, seeds: H2, minus: [], words: [], size: 4});
  assert.equal(led.items[0].track.id, 15);
  const tag = led.items[0].tag;
  assert.ok(tag.kind === 'shares');
  const pct = (m: string) => tag.shares.find((s) => s.memberId === m)!.pct;
  assert.ok(pct('bia') > pct('moi'), `proche de Get Lucky, donc surtout Bia : ${led.items[0].reason}`);
  assert.match(led.items[0].reason, /^\d+ % Bia, \d+ % Moi$/);
  // Sans écriture, jamais lu : le serveur du pitch ne choisit rien.
  const live = await createAlchemy({catalog: pool, mixes: memoryStore(), space, frozen: createFrozenMixes(memoryStore(), {lead: 15})})
    .run({members, seeds: H2, minus: [], words: [], size: 4});
  assert.ok(live.items.every((i) => i.track.id !== 15));
});

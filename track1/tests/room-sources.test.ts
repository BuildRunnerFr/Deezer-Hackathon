import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMapGraph, mapProximity, shortestPath, mapPool, attachSeeds, mapGraphSource, pickSource, deezerRelatedSource} from '../src/room/sources.ts';
import type {Catalog, Seed, Track} from '../src/room/types.ts';

// Une petite carte : électro (1, 2) — funk (3) — soul (4) — afrobeat (5, 6) ; jazz (7) relié à la soul.
const NAMES: Record<number, string> = {1: 'Daft Punk', 2: 'Justice', 3: 'Chic', 4: 'Stevie Wonder', 5: 'Fela Kuti', 6: 'Tony Allen', 7: 'Nina Simone', 8: 'Isolé'};
// Format de data/map/map.json (lot carte) : nom dans `n`, liens par indices dans `nodes`.
const IDS = Object.keys(NAMES).map(Number);
const at = (id: number) => IDS.indexOf(id);
const graphJson = {
  nodes: IDS.map((id) => ({id, n: NAMES[id], x: 0, y: 0})),
  links: [[1, 2], [1, 3], [3, 4], [4, 5], [5, 6], [4, 7]].map(([a, b]) => [at(a), at(b)]),
};
const track = (artistId: number): Track => ({id: artistId * 100, title: `Titre ${artistId}`, artist: {id: artistId, name: NAMES[artistId] ?? `A${artistId}`}, album: {id: 1, title: 'x', cover: ''}, preview: 'p', duration: 200});
const catalog = (related: Record<number, number[]> = {}): Catalog => ({
  search: async () => [],
  track: async (id) => track(id / 100),
  relatedArtists: async (id) => (related[id] ?? []).map((r) => ({id: r, name: NAMES[r] ?? `A${r}`})),
  topTracks: async (id) => (id === 8 ? [] : [track(id)]),
});
const members = [{id: 'a', name: 'Inès', color: '#f00'}, {id: 'b', name: 'Sam', color: '#0f0'}];

test('parseMapGraph : liens par indices, liens vers des inconnus ignorés, format faux refusé', () => {
  const g = parseMapGraph({...graphJson, links: [...graphJson.links, [0, 999], [1, 1]]});
  assert.deepEqual([...g.adj.get(4)!].sort(), [3, 5, 7]);
  assert.equal(g.adj.get(2)!.size, 1);
  assert.throws(() => parseMapGraph({nodes: []}));
  assert.throws(() => parseMapGraph({nodes: [], links: []}));
});

test('mapProximity : le score baisse avec les sauts et nomme l’étape vers la graine', () => {
  const p = mapProximity(parseMapGraph(graphJson));
  const a = (id: number) => ({id, name: NAMES[id]});
  assert.equal(p.link(a(1), a(1))!.kind, 'same');
  assert.equal(p.link(a(3), a(1))!.kind, 'neighbor');
  const two = p.link(a(4), a(1))!;
  assert.equal(two.kind, 'near');
  assert.equal(two.via!.name, 'Chic');
  assert.ok(p.link(a(5), a(1))!.score >= p.near); // trois sauts : encore « proche »
  assert.ok(p.link(a(6), a(1))!.score < p.near); // quatre sauts : plus loin
  assert.equal(p.link(a(8), a(1)), null);
});

test('shortestPath et mapPool : les étapes entre les goûts de deux membres entrent au vivier', () => {
  const g = parseMapGraph(graphJson);
  assert.deepEqual(shortestPath(g, 1, 5), [1, 3, 4, 5]);
  assert.equal(shortestPath(g, 1, 8), null);
  const seeds: Seed[] = [{track: track(1), memberId: 'a'}, {track: track(5), memberId: 'b'}];
  const ids = mapPool(g, seeds).map((x) => x.id).sort();
  assert.ok(ids.includes(3) && ids.includes(4), 'Chic et Stevie Wonder font le pont');
});

test('attachSeeds : un artiste hors carte se raccroche par ses similaires Deezer présents sur la carte', async () => {
  const g = parseMapGraph(graphJson);
  const seeds: Seed[] = [{track: track(42), memberId: 'a'}];
  const full = await attachSeeds(g, seeds, catalog({42: [999, 2]}));
  assert.deepEqual([...full.adj.get(42)!], [2]);
  assert.ok(full.adj.get(2)!.has(42));
  assert.equal(g.adj.has(42), false, 'le graphe d’origine reste intact');
});

test('mapGraphSource : prête seulement si le fichier se lit, et mixe par la carte avec des ponts', async () => {
  const absent = mapGraphSource({file: 'x', load: async () => {throw new Error('ENOENT');}});
  assert.equal(await absent.ready(), false);
  assert.equal((await pickSource([absent])).name, deezerRelatedSource.name);

  const src = mapGraphSource({file: 'x', load: async () => JSON.stringify(graphJson)});
  assert.equal(await src.ready(), true);
  assert.equal((await pickSource([src])).name, 'map-graph');
  const r = await src.mix([{track: track(1), memberId: 'a'}, {track: track(5), memberId: 'b'}], members, catalog());
  const artists = r.playlist.map((p) => p.track.artist.name);
  assert.ok(artists.includes('Chic') || artists.includes('Stevie Wonder'), artists.join(', '));
  const bridge = r.playlist.find((p) => !p.seed && p.memberIds.length === 2);
  assert.ok(bridge, 'au moins un titre rejoint les deux membres');
  assert.match(bridge!.reason, /Entre Inès et Sam/);
  assert.deepEqual(r.route, r.playlist.map((p) => p.track.artist.id));
});

test('trackMix : un candidat proposé par Deezer et situé sur la carte entre au vivier avec le titre choisi par Deezer', async () => {
  // 9 = un artiste à mi-chemin, relié à Justice (2) et à Tony Allen (6) : hors des plus courts chemins, seul trackMix le propose.
  const json = {nodes: [...graphJson.nodes, {id: 9, n: 'Pont Deezer'}], links: [...graphJson.links, [at(2), IDS.length], [at(6), IDS.length]]};
  const src = mapGraphSource({file: 'x', load: async () => JSON.stringify(json)});
  const chosen: Track = {...track(9), id: 999001, title: 'Le titre du mix', artist: {id: 9, name: 'Pont Deezer'}};
  const offMap: Track = {...track(9), id: 999002, artist: {id: 77, name: 'Hors carte'}};
  const r = await src.mix([{track: track(1), memberId: 'a'}, {track: track(5), memberId: 'b'}], members, catalog(), {tracks: [chosen, offMap]});
  const item = r.playlist.find((p) => p.track.artist.id === 9);
  assert.ok(item, r.playlist.map((p) => p.track.artist.name).join(', '));
  assert.equal(item!.track.id, 999001, 'le titre est celui de trackMix, pas le titre phare');
  assert.ok(!r.playlist.some((p) => p.track.artist.id === 77), 'un artiste que la carte ne relie à personne reste dehors');
});

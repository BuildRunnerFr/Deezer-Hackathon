// Partir d'un titre, aller vers un titre ou un genre (lot trajet-titre, #31) : recherche et planificateur,
// sur une mini-galaxie et un faux Deezer inventés.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGraph, type MapData} from '../src/plan/graph.ts';
import {plan} from '../src/plan/plan.ts';
import {createTrackSearch, splitTitle, type TrackInfo} from '../src/plan/tracks.ts';
import {createPlanRoutes} from '../src/plan/routes.ts';

const node = (id: number, n: string, x: number, s: string) => ({id, n, x, y: 0, g: 0, s, f: 500_000, t: `Titre ${n}`, tid: id * 10});
const data: MapData = {
  genres: ['Musique'], continents: [{name: 'Musique', x: 100, y: 0, n: 5}],
  districts: [{name: 'Rap français', x: 0, y: 0, n: 2, genre: 'Musique'}, {name: 'Samba', x: 200, y: 0, n: 3, genre: 'Musique'}],
  nodes: [node(1, 'Alpha', 0, 'Rap français'), node(2, 'Bravo', 40, 'Rap français'), node(3, 'Charlie', 120, 'Samba'), node(4, 'Delta', 200, 'Samba'), node(5, 'Echo', 240, 'Samba')],
  links: [[0, 1], [1, 2], [2, 3], [3, 4]],
};
const graph = buildGraph(data);
const known: Record<number, TrackInfo> = {
  901: {id: 901, title: 'Départ', artist: 'Bravo', artistId: 2},
  902: {id: 902, title: 'Arrivée', artist: 'Echo', artistId: 5},
  903: {id: 903, title: 'Ailleurs', artist: 'Inconnu', artistId: 99},
  904: {id: 904, title: 'Loin', artist: 'Autre', artistId: 98},
};
const deps = {graph, verify: async () => new Map(), tracks: async (id: number) => known[id] || null, related: async () => [777, 4]};

test('titre → titre : l’artiste du titre est l’étoile de départ, le titre ouvre et ferme la playlist', async () => {
  const r = await plan({from: 'Bravo', to: 'Arrivée', start: 901, end: 902, minutes: 10}, deps);
  assert.deepEqual([r.tracks[0].id, r.tracks[0].artistId], [901, 2]);
  assert.deepEqual([r.tracks.at(-1)!.id, r.tracks.at(-1)!.artistId], [902, 5]);
  assert.deepEqual(r.stops.map((s) => s.label), ['Départ', 'Arrivée']);
  assert.match(r.tracks[0].why, /On part de Départ de Bravo/);
  assert.match(r.tracks.at(-1)!.why, /^On finit sur Arrivée de Echo/);
});

test('titre → genre : le voyage part du titre et finit dans la samba', async () => {
  const r = await plan({from: 'Bravo', to: 'samba', start: 901, minutes: 10}, deps);
  assert.equal(r.tracks[0].id, 901);
  assert.equal(graph.nodes[graph.byArtist.get(r.tracks.at(-1)!.artistId)!].s, 'Samba');
});

test('artistes absents de la carte : le trajet entre et sort par un artiste que Deezer rapproche', async () => {
  const r = await plan({from: 'Inconnu', to: 'Loin', start: 903, end: 904, minutes: 10}, deps);
  assert.deepEqual([r.tracks[0].id, r.tracks[0].offMap], [903, true]);
  assert.equal(r.tracks[1].artistId, 4);
  assert.deepEqual([r.tracks.at(-1)!.id, r.tracks.at(-1)!.arrival], [904, true]);
  const toGenre = await plan({from: 'Inconnu', to: 'Rap français', start: 903, minutes: 10}, deps);
  assert.ok(toGenre.tracks.length >= 3);
  assert.equal(toGenre.tracks[0].id, 903);
});

test('la recherche utilise track:"…" et vérifie le titre et l’artiste', async () => {
  const asked: string[] = [];
  const hit = (id: number, title: string, artist: string, artistId: number, rank: number) => ({id, title, rank, artist: {id: artistId, name: artist}});
  const fetchImpl = (async (url: string) => {
    const q = new URL(url).searchParams.get('q')!;
    asked.push(q);
    const found: Record<string, unknown[]> = {
      'track:"Bolide allemand" artist:"SDM"': [hit(1, 'Bolide allemand', 'Un repreneur', 9, 900_000), hit(2, 'Bolide Allemand (feat. X)', 'SDM', 1, 700_000)],
      'track:"Mas que nada"': [hit(3, 'Mas que nada', 'Reprise obscure', 7, 100), hit(4, 'Mas Que Nada', 'Vedette', 8, 800_000), hit(5, 'Mas que nada', 'Sur la carte', 2, 500_000), hit(6, 'Autre chose', 'Vedette', 8, 999_999)],
      'track:"Petit secret"': [hit(7, 'Petit secret', 'Peu connu', 6, 1000)],
    };
    return {ok: true, json: async () => ({data: found[q] || []})};
  }) as unknown as typeof fetch;
  const search = createTrackSearch({fetchImpl, onMap: (id) => id === 2});
  assert.equal((await search('Bolide allemand de SDM'))?.id, 2);
  assert.equal(asked[0], 'track:"Bolide allemand" artist:"SDM"');
  assert.equal(await search('Bolide allemand de Jul'), null); // le titre existe, pas chez cet artiste
  assert.equal((await search('Mas que nada'))?.id, 5);
  assert.equal(await search('Petit secret'), null); // trop peu écouté pour deviner…
  assert.equal((await search('Petit secret', {explicit: true}))?.id, 7); // … sauf « le titre Petit secret »
  assert.equal(await search('samba'), null);
  assert.deepEqual(splitTitle('La vie en rose d’Édith Piaf')[0], {title: 'La vie en rose', artist: 'Édith Piaf'});
});

test('les routes /plan/api/track et /plan/api/plan?start=', async () => {
  const routes = createPlanRoutes({graph: () => graph, verify: deps.verify, mapZone: null, own: null, tracks: deps.tracks, related: deps.related, search: async (q) => (q === 'Départ de Bravo' ? known[901] : null)});
  const call = (path: string) => { const url = new URL(path, 'http://x'); return routes(url.pathname, url); };
  assert.deepEqual(await call('/plan/api/track?q=D%C3%A9part+de+Bravo'), {status: 200, data: {track: known[901]}});
  assert.equal((await call('/plan/api/track?q=rien'))?.status, 404);
  const r = await call('/plan/api/plan?from=Bravo&to=samba&start=901');
  assert.equal((r!.data as {tracks: {id: number}[]}).tracks[0].id, 901);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request as httpRequest} from 'node:http';
import {createRoom, brandPath, parseMixRequest} from '../src/room/room.ts';
import {memoryStore} from '../src/room/store.ts';
import type {MixSource} from '../src/room/sources.ts';
import type {Catalog, Track} from '../src/room/types.ts';

const track = (id: number, artistId: number, name: string): Track => ({id, title: `T${id}`, artist: {id: artistId, name}, album: {id, title: 'A', cover: ''}, preview: 'https://cdnt-preview.dzcdn.net/x.mp3', duration: 200});
const catalog: Catalog = {
  search: async (q) => (q === 'boom' ? Promise.reject(new Error('down')) : [track(1, 10, 'Daft Punk')]),
  track: async (id) => (id === 404 ? null : track(id, id * 10, `Artiste ${id}`)),
  relatedArtists: async () => [],
  topTracks: async () => [],
};

async function fixture(t: any, sources: MixSource[] = [], pairMixes = memoryStore()) {
  const room = createRoom({catalog, sources, pairMixes, log: () => {}});
  const server = createServer((req, res) => {if (!room.handleRequest(req, res)) {res.statusCode = 418; res.end('app');}});
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise<void>((r) => {server.closeAllConnections(); server.close(() => r());}));
  const port = (server.address() as any).port;
  return (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => new Promise<{status: number; body: string; headers: any}>((resolve, reject) => {
    const q = httpRequest({host: '127.0.0.1', port, path, method, headers: {'Content-Type': 'application/json', ...headers}}, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({status: res.statusCode!, body: Buffer.concat(chunks).toString(), headers: res.headers}));
    });
    q.on('error', reject);
    q.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });
}

const members = [{id: 'a', name: 'Inès', color: '#FF673D'}, {id: 'b', name: 'Sam', color: '#96F9F3'}];

test('la salle ne prend que /room/ et laisse le reste à l’application', async (t) => {
  const req = await fixture(t);
  assert.equal((await req('/')).status, 418);
  assert.equal((await req('/roomy')).status, 418);
  assert.equal((await req('/room')).status, 308);
  assert.equal((await req('/room/inconnu')).status, 404);
});

test('recherche : bornée, et une panne de Deezer devient une erreur lisible', async (t) => {
  const req = await fixture(t);
  const ok = await req('/room/api/search?q=daft');
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(ok.body).tracks[0].artist.name, 'Daft Punk');
  assert.equal((await req('/room/api/search?q=')).status, 400);
  assert.equal((await req('/room/api/search?q=' + 'x'.repeat(81))).status, 400);
  const down = await req('/room/api/search?q=boom');
  assert.equal(down.status, 502);
  assert.match(JSON.parse(down.body).error, /Deezer/);
});

test('mix : sans source prête, les similaires Deezer servent de repli', async (t) => {
  const req = await fixture(t, [{name: 'map-graph', ready: async () => {throw new Error('x');}, mix: async () => assert.fail()}]);
  const r = await req('/room/api/mix', 'POST', {members, seeds: []});
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).source, 'deezer-related');
});

test('mix : refuse ce qui n’est pas du JSON, les corps trop gros et les requêtes mal formées', async (t) => {
  const req = await fixture(t);
  assert.equal((await req('/room/api/mix', 'GET')).status, 405);
  assert.equal((await req('/room/api/mix', 'POST', 'members=1', {'Content-Type': 'application/x-www-form-urlencoded'})).status, 415);
  assert.equal((await req('/room/api/mix', 'POST', '{pas du json')).status, 400);
  assert.equal((await req('/room/api/mix', 'POST', 'x'.repeat(70_000))).status, 413);
  assert.equal((await req('/room/api/mix', 'POST', {members, seeds: [{trackId: 1, memberId: 'zz'}]})).status, 400);
});

test('parseMixRequest : limites de la salle', () => {
  assert.equal(typeof parseMixRequest({members: [{id: 'a', name: '', color: '#fff'}], seeds: []}), 'string');
  assert.equal(typeof parseMixRequest({members: [{id: 'a', name: 'x'.repeat(25), color: '#fff'}], seeds: []}), 'string');
  assert.equal(typeof parseMixRequest({members: [...members, members[0]], seeds: []}), 'string');
  const six = Array.from({length: 6}, (_, i) => ({trackId: i + 1, memberId: 'a'}));
  assert.equal(typeof parseMixRequest({members, seeds: six}), 'string');
  const ok = parseMixRequest({members: [{id: 'a', name: ' Inès ', color: 'javascript:1'}], seeds: [{trackId: '7', memberId: 'a'}]});
  assert.deepEqual(ok, {members: [{id: 'a', name: 'Inès', color: '#A238FF'}], seeds: [{trackId: 7, memberId: 'a'}]});
});

test('brand/ en lecture seule : liste blanche, aucune traversée', async (t) => {
  assert.equal(brandPath('kit/deezer.css'), 'kit/deezer.css');
  assert.equal(brandPath('logo-coeur-blanc.png'), 'logo-coeur-blanc.png');
  for (const bad of ['../.env', 'kit/../../track1/.env', '%2e%2e/.env', 'kit/index.html', 'captures/x.png', 'kit/a/b.css', 'polices\\x.ttf']) assert.equal(brandPath(bad), null, bad);
  const req = await fixture(t);
  const css = await req('/room/brand/kit/deezer.css');
  assert.equal(css.status, 200);
  assert.match(css.headers['content-type'], /text\/css/);
  assert.equal((await req('/room/brand/../.env')).status, 404);
  assert.equal((await req('/room/brand/%2e%2e/track1/.env')).status, 404);
});

test('la page porte sa CSP et nosniff', async (t) => {
  const req = await fixture(t);
  const r = await req('/room/room.css');
  assert.equal(r.status, 200);
  assert.match(r.headers['content-security-policy'], /script-src 'self'/);
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
});

test('mix : sans trackMix, la première source prête sert, et la réponse nomme celle qui a vraiment servi', async (t) => {
  let seen: any;
  const offline: MixSource = {name: 'map-graph', ready: async () => false, mix: async () => assert.fail('source pas prête')};
  const ready: MixSource = {name: 'map-graph', ready: async () => true, mix: async (seeds, m) => {seen = {seeds, m}; return {playlist: [], summary: 'ok', route: [], source: 'deezer-related'};}};
  const req = await fixture(t, [offline, ready]);
  const r = await req('/room/api/mix', 'POST', {members, seeds: [{trackId: 1, memberId: 'a'}, {trackId: 2, memberId: 'b'}]});
  assert.equal(r.status, 200);
  const body = JSON.parse(r.body);
  assert.equal(body.source, 'deezer-related', 'la carte a repassé la main aux similaires : la page doit le dire');
  assert.deepEqual(seen.seeds.map((s: any) => [s.track.id, s.memberId]), [[1, 'a'], [2, 'b']]);
});

test('mix : un son que Deezer ne trouve plus est signalé au lieu d’être oublié', async (t) => {
  const req = await fixture(t);
  const r = await req('/room/api/mix', 'POST', {members, seeds: [{trackId: 1, memberId: 'a'}, {trackId: 404, memberId: 'b'}]});
  assert.equal(r.status, 422);
  assert.match(JSON.parse(r.body).error, /retire-le/);
});

test('trackMix par paire : la page envoie, le serveur compose par paires, garde en cache et rejoue sans la page', async (t) => {
  const store = memoryStore();
  const req = await fixture(t, [], store);
  const three = [...members, {id: 'c', name: 'Léo', color: '#FCFF60'}];
  const seeds = [{trackId: 1, memberId: 'a'}, {trackId: 2, memberId: 'b'}, {trackId: 3, memberId: 'c'}];
  const pairs = JSON.parse((await req('/room/api/pairs', 'POST', {members: three, seeds})).body).pairs;
  assert.deepEqual(pairs.map((p: any) => [p.key, p.cached]), [['1,2', false], ['2,3', false], ['1,3', false]]);
  const deezerMix = [{key: '1,2', trackIds: [1, 12, 13, 14]}, {key: '2,3', trackIds: [23, 24, 25]}, {key: '1,3', trackIds: [31, 32, 33]}];
  const r = JSON.parse((await req('/room/api/mix', 'POST', {members: three, seeds, deezerMix})).body);
  assert.equal(r.source, 'deezer-mix');
  assert.deepEqual(r.playlist.map((p: any) => p.track.id), [1, 12, 13, 14, 2, 23, 24, 25, 3, 31, 32, 33]);
  assert.match(r.playlist[1].reason, /Pont entre Inès et Sam : choisi par Deezer/);
  assert.match(r.summary, /pour plaire à tout le monde/);
  assert.deepEqual(store.data['1,2'], [1, 12, 13, 14]);
  // Sans session (la page n'envoie rien), le cache rejoue la même playlist : c'est le mode démo.
  assert.ok(JSON.parse((await req('/room/api/pairs', 'POST', {members: three, seeds})).body).pairs.every((p: any) => p.cached));
  const again = JSON.parse((await req('/room/api/mix', 'POST', {members: three, seeds})).body);
  assert.equal(again.source, 'deezer-mix');
  assert.deepEqual(again.playlist.map((p: any) => p.track.id), r.playlist.map((p: any) => p.track.id));
});

test('trackMix : une paire sans mix fait repasser à la carte ou aux similaires', async (t) => {
  const req = await fixture(t);
  const r = JSON.parse((await req('/room/api/mix', 'POST', {members, seeds: [{trackId: 1, memberId: 'a'}, {trackId: 2, memberId: 'b'}], deezerMix: [{key: '9,9', trackIds: [5]}]})).body);
  assert.equal(r.source, 'deezer-related');
});

test('parseMixRequest : trackMix borné et nettoyé', () => {
  const ok = parseMixRequest({members, seeds: [], deezerMix: [{key: '1,2', trackIds: [5, '5', -1, 'x', 6]}, {key: 'pas une clé', trackIds: [1]}, {key: '3', trackIds: []}]});
  assert.deepEqual(ok, {members, seeds: [], deezerMix: [{key: '1,2', trackIds: [5, 6]}]});
});

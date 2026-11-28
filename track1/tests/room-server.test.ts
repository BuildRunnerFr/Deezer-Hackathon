import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request as httpRequest} from 'node:http';
import {createRoom, brandPath, parseMixRequest} from '../src/room/room.ts';
import type {MixSource} from '../src/room/sources.ts';
import type {Catalog, Track} from '../src/room/types.ts';

const track = (id: number, artistId: number, name: string): Track => ({id, title: `T${id}`, artist: {id: artistId, name}, album: {id, title: 'A', cover: ''}, preview: 'https://cdnt-preview.dzcdn.net/x.mp3', duration: 200});
const catalog: Catalog = {
  search: async (q) => (q === 'boom' ? Promise.reject(new Error('down')) : [track(1, 10, 'Daft Punk')]),
  track: async (id) => (id === 404 ? null : track(id, id * 10, `Artiste ${id}`)),
  relatedArtists: async () => [],
  topTracks: async () => [],
};

async function fixture(t: any, sources: MixSource[] = []) {
  const room = createRoom({catalog, sources, log: () => {}});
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

test('mix : relit les titres, prend la première source prête et la nomme', async (t) => {
  let seen: any;
  const offline: MixSource = {name: 'map-graph', ready: async () => false, mix: async () => assert.fail('source pas prête')};
  const ready: MixSource = {name: 'embeddings', ready: async () => true, mix: async (seeds, m) => {seen = {seeds, m}; return {playlist: [], summary: 'ok', route: []};}};
  const req = await fixture(t, [offline, ready]);
  const r = await req('/room/api/mix', 'POST', {members, seeds: [{trackId: 1, memberId: 'a'}, {trackId: 2, memberId: 'b'}, {trackId: 404, memberId: 'b'}]});
  assert.equal(r.status, 200);
  const body = JSON.parse(r.body);
  assert.equal(body.source, 'embeddings');
  assert.equal(body.summary, 'ok');
  assert.deepEqual(seen.seeds.map((s: any) => [s.track.id, s.memberId]), [[1, 'a'], [2, 'b']]); // le titre introuvable est ignoré
  assert.equal(seen.m.length, 2);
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
  assert.equal((await req('/room/api/mix', 'POST', 'x'.repeat(20_000))).status, 413);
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

test('mix : les titres de trackMix sont relus, passés en candidats et comptés dans la réponse', async (t) => {
  let extra: any;
  const src: MixSource = {name: 'map-graph', ready: async () => true, mix: async (seeds, m, c, e) => {
    extra = e;
    return {playlist: [{track: e!.tracks![0], reason: 'x', memberIds: [], seed: false}], summary: 'ok', route: []};
  }};
  const req = await fixture(t, [src]);
  const r = await req('/room/api/mix', 'POST', {members, seeds: [{trackId: 1, memberId: 'a'}], deezerMix: [5, '5', 404, -1, 'x', 6]});
  assert.equal(r.status, 200);
  assert.deepEqual(extra.tracks.map((x: Track) => x.id), [5, 6]); // doublon, invalides et introuvable écartés
  assert.equal(JSON.parse(r.body).deezerMix, 1);
  assert.deepEqual(parseMixRequest({members, seeds: [], deezerMix: Array.from({length: 40}, (_, i) => i + 1)}), {members, seeds: [], deezerMix: Array.from({length: 15}, (_, i) => i + 1)});
});

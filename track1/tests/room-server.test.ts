import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request as httpRequest} from 'node:http';
import {createRoom, brandPath, parseMixRequest, PAGE_MODULES} from '../src/room/room.ts';
import {createLexicon} from '../src/room/lexicon.ts';
import {createTeam} from '../src/room/team.ts';
import {fileURLToPath} from 'node:url';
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

test('GET /room/api/words : les puces de mots, identifiant et libellé seulement', async (t) => {
  const req = await fixture(t);
  const r = await req('/room/api/words');
  assert.equal(r.status, 200);
  const words = JSON.parse(r.body).words;
  assert.ok(words.some((w: any) => w.id === 'cuivres' && w.label === 'Cuivres'));
  assert.ok(words.every((w: any) => Object.keys(w).sort().join() === 'id,label'));
  assert.equal((await req('/room/api/words', 'POST', {})).status, 405);
});

test('parseMixRequest : mots du dictionnaire seulement, membres présents, 12 au plus ; retraits bornés', () => {
  const ok = parseMixRequest({members, seeds: [], words: [{word: 'Cuivre', memberId: 'b'}, {word: 'cuivres', memberId: 'b'}, {word: 'piano', memberId: 'a'}], removed: [5, '5', 6]});
  assert.deepEqual(ok, {members, seeds: [], words: [{word: 'cuivres', memberId: 'b'}, {word: 'piano', memberId: 'a'}], removed: [5, 6]});
  assert.match(parseMixRequest({members, seeds: [], words: [{word: 'grrrr', memberId: 'a'}]}) as string, /au moins une lettre/);
  assert.match(parseMixRequest({members, seeds: [], words: [{word: 'cuivres', memberId: 'zz'}]}) as string, /absente/);
  assert.equal(typeof parseMixRequest({members, seeds: [], words: Array.from({length: 13}, () => ({word: 'piano', memberId: 'a'}))}), 'string');
  assert.equal(typeof parseMixRequest({members, seeds: [], words: 'cuivres'}), 'string');
  assert.equal(typeof parseMixRequest({members, seeds: [], removed: Array.from({length: 51}, (_, i) => i + 1)}), 'string');
  assert.equal(typeof parseMixRequest({members, seeds: [], removed: [1, -3]}), 'string');
  assert.equal(typeof parseMixRequest({members, seeds: [], removed: ['x']}), 'string');
});

test('mix par trackMix sans écoute branchée : les mots ne changent rien et la réponse le dit, le retiré n’est pas là', async (t) => {
  const req = await fixture(t);
  const seeds = [{trackId: 1, memberId: 'a'}, {trackId: 2, memberId: 'b'}];
  const r = JSON.parse((await req('/room/api/mix', 'POST', {members, seeds, deezerMix: [{key: '1,2', trackIds: [12, 13, 14]}], words: [{word: 'cuivres', memberId: 'b'}], removed: [13]})).body);
  assert.equal(r.source, 'deezer-mix');
  assert.deepEqual(r.playlist.map((p: any) => p.track.id), [1, 12, 14, 2]);
  assert.deepEqual(r.tuning, {words: ['cuivres'], removed: 1, applied: false});
  assert.doesNotMatch(r.summary, /cuivres/);
});

test('mix par trackMix avec l’écoute : le mot penche, et le vivier est préchauffé en arrière-plan', async (t) => {
  const asked: number[][] = [];
  const V: Record<number, number[]> = {1: [1, 0, 0], 2: [0, 1, 0], 12: [0.7, 0.7, 0], 13: [0.6, 0.6, 0.6], 14: [0.5, 0.5, 0]};
  const space = {
    tracks: async (ts: Track[]) => {asked.push(ts.map((x) => x.id)); return new Map(ts.filter((x) => V[x.id]).map((x) => [x.id, V[x.id]]));},
    word: async (w: {id: string}) => (w.id === 'cuivres' ? [0, 0, 1] : null),
  };
  const room = createRoom({catalog, space, log: () => {}});
  const server = createServer((q, s) => {room.handleRequest(q, s);});
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise<void>((r) => {server.closeAllConnections(); server.close(() => r());}));
  const post = async (body: unknown) => (await fetch(`http://127.0.0.1:${(server.address() as any).port}/room/api/mix`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})).json();
  const seeds = [{trackId: 1, memberId: 'a'}, {trackId: 2, memberId: 'b'}];
  const deezerMix = [{key: '1,2', trackIds: [12, 13, 14]}];
  const plain = await post({members, seeds, deezerMix});
  assert.deepEqual(plain.playlist.map((p: any) => p.track.id), [1, 12, 13, 14, 2]);
  for (let i = 0; i < 200 && (asked.at(-1)?.length ?? 0) < 5; i++) await new Promise((r) => setImmediate(r)); // le préchauffage part en arrière-plan
  assert.deepEqual(asked.at(-1)!.sort((x, y) => x - y), [1, 2, 12, 13, 14], 'préchauffage : sons et candidats de la paire');
  const tuned = await post({members, seeds, deezerMix, words: [{word: 'cuivres', memberId: 'b'}]});
  assert.equal(tuned.playlist[1].track.id, 13);
  assert.deepEqual(tuned.tuning, {words: ['cuivres'], removed: 0, applied: true});
  assert.match(tuned.summary, /Sam a demandé des cuivres : la playlist penche vers eux\./);
});

test('repli carte ou similaires : un titre retiré ne revient pas, le compte de la phrase suit, les mots ne servent pas', async (t) => {
  const source: MixSource = {name: 'map-graph', ready: async () => true, mix: async (seeds) => ({
    playlist: [...seeds.map((s) => ({track: s.track, reason: 'Ajouté', memberIds: [s.memberId], seed: true})), {track: track(77, 7, 'X'), reason: 'pont', memberIds: [], seed: false}],
    summary: '3 titres pour plaire à tout le monde.', route: [], source: 'map-graph'})};
  const req = await fixture(t, [source]);
  const r = JSON.parse((await req('/room/api/mix', 'POST', {members, seeds: [{trackId: 1, memberId: 'a'}, {trackId: 2, memberId: 'b'}], removed: [77], words: [{word: 'piano', memberId: 'a'}]})).body);
  assert.deepEqual(r.playlist.map((p: any) => p.track.id), [1, 2]);
  assert.match(r.summary, /^2 titres/);
  assert.deepEqual(r.tuning, {words: ['piano'], removed: 1, applied: false});
});

// ---- Socle, mots libres, jeton d'équipe ----

async function serverWith(t: any, options: Partial<Parameters<typeof createRoom>[0]>) {
  const room = createRoom({catalog, log: () => {}, ...options});
  const server = createServer((q, s) => {if (!room.handleRequest(q, s)) {s.statusCode = 418; s.end();}});
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise<void>((r) => {server.closeAllConnections(); server.close(() => r());}));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  return {base, get: (p: string) => fetch(base + p), post: (p: string, body: unknown, headers: Record<string, string> = {}) => fetch(base + p, {method: 'POST', headers: {'Content-Type': 'application/json', ...headers}, body: JSON.stringify(body)})};
}

test('modules de la page : liste blanche servie en JavaScript, la soirée scénarisée a disparu', async (t) => {
  const req = await fixture(t);
  const js = await req('/room/mix-client.js');
  assert.equal(js.status, 200);
  assert.match(js.headers['content-type'], /^text\/javascript/);
  assert.equal(js.headers['x-content-type-options'], 'nosniff');
  for (const gone of ['/room/soiree', '/room/soiree.js', '/room/soiree.json', '/room/inconnu.js', '/room/../app.ts', '/room/socle.html']) assert.equal((await req(gone)).status, 404, gone);
  assert.deepEqual(PAGE_MODULES.slice(0, 2), ['socle', 'room']);
});

test('depuis le socle : /room/socle.js passe par l’application, en JavaScript, sous la CSP du kit', async (t) => {
  const {createApp} = await import('../src/app.ts');
  const app = createServer(createApp({clientId: '', appId: '', root: fileURLToPath(new URL('../', import.meta.url))}));
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => new Promise<void>((r) => {app.closeAllConnections(); app.close(() => r());}));
  const get = (path: string) => new Promise<{status: number; headers: any}>((resolve, reject) => {
    const q = httpRequest({host: '127.0.0.1', port: (app.address() as any).port, path, headers: {Host: 'localhost:3000'}}, (res) => {res.resume(); res.on('end', () => resolve({status: res.statusCode!, headers: res.headers}));});
    q.on('error', reject); q.end();
  });
  const page = await get('/socle/');
  assert.match(page.headers['content-security-policy'], /script-src 'self'/, 'la page du socle n’accepte que les scripts de la même origine');
  const mod = await get('/room/mix-client.js');
  assert.equal(mod.status, 200);
  assert.match(mod.headers['content-type'], /^text\/javascript/, 'un module ES doit être servi en JavaScript');
  const socle = await get('/room/socle.js');
  assert.ok([200, 404].includes(socle.status), 'socle.js arrive avec la page (autre agent)');
  if (socle.status === 200) assert.match(socle.headers['content-type'], /^text\/javascript/);
});

test('GET /room/api/word : dictionnaire, mot libre tout de suite par le repli puis traduit, refus seulement pour un texte absurde', async (t) => {
  let release!: (v: string) => void;
  const translate = (text: string) => text === 'soleil levant' ? new Promise<string>((r) => { release = r; }) : Promise.resolve(null);
  const lexicon = createLexicon({translate});
  const {get} = await serverWith(t, {lexicon});
  assert.deepEqual(await (await get('/room/api/word?q=Cuivre')).json(), {word: {id: 'cuivres', label: 'Cuivres', refined: true}});
  const first = await get('/room/api/word?q=soleil%20levant'); // la traduction n'est pas libérée : la réponse ne l'attend pas
  assert.deepEqual(await first.json(), {word: {id: 'soleil levant', label: 'soleil levant', refined: false}});
  release('{"ok":true,"prompt":"bright warm morning guitar"}');
  const refined = async () => (await (await get('/room/api/word?q=soleil%20levant')).json()).word.refined;
  for (let i = 0; i < 100 && !(await refined()); i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(await (await get('/room/api/word?q=soleil%20levant')).json(), {word: {id: 'soleil levant', label: 'soleil levant', refined: true}});
  assert.equal((await get('/room/api/word?q=blablabla')).status, 200, 'jamais refusé');
  for (const bad of ['', '%20', '1234', 'x'.repeat(41)]) {
    const no = await get('/room/api/word?q=' + bad);
    assert.equal(no.status, 400, bad);
    assert.match((await no.json()).error, /au moins une lettre/);
  }
});

test('mix et alchimie : un mot libre tapé est accepté et compte dans le réglage', async (t) => {
  const {post} = await serverWith(t, {lexicon: createLexicon()});
  const seeds = [{trackId: 1, memberId: 'a'}, {trackId: 2, memberId: 'b'}];
  const r = await (await post('/room/api/mix', {members, seeds, deezerMix: [{key: '1,2', trackIds: [12, 13]}], words: [{word: 'pluie fine', memberId: 'a'}]})).json();
  assert.deepEqual(r.tuning, {words: ['pluie fine'], removed: 0, applied: false});
  const refused = await post('/room/api/mix', {members, seeds, words: [{word: '???', memberId: 'a'}]});
  assert.equal(refused.status, 400);
});

test('jeton d’équipe : remis par une page de la même origine, jamais rendu', async (t) => {
  const team = createTeam();
  const {base, get, post} = await serverWith(t, {team});
  const token = 'frXyz0123456789abcdefTOKEN';
  assert.equal((await post('/room/api/team-token', {access_token: token})).status, 403, 'sans Origin');
  assert.equal((await post('/room/api/team-token', {access_token: token}, {Origin: 'http://evil.example'})).status, 403);
  assert.equal((await post('/room/api/team-token', {access_token: 'x'}, {Origin: base})).status, 400);
  const ok = await post('/room/api/team-token', {access_token: token, expiresAt: Date.now() + 3_600_000}, {Origin: base});
  assert.equal(ok.status, 200);
  const text = await ok.text();
  assert.ok(!text.includes(token));
  assert.equal(JSON.parse(text).ok, true);
  const status = await (await get('/room/api/team-token')).text();
  assert.ok(!status.includes(token));
  assert.equal(JSON.parse(status).connected, true);
});

test('trackMix côté serveur : avec le jeton, le serveur demande les paires sans cache et les garde', async (t) => {
  const asked: string[][] = [];
  const pipe = (async (_url: string, init: RequestInit) => {
    const ids = JSON.parse(String(init.body)).variables.ids;
    asked.push(ids);
    const mix = ids.join() === '1,2' ? [12, 13, 14] : [23, 24];
    return new Response(JSON.stringify({data: {trackMix: {tracks: mix.map((id) => ({track: {id: String(id)}}))}}}));
  }) as unknown as typeof globalThis.fetch;
  const team = createTeam({fetch: pipe});
  team.save('frXyz0123456789abcdefTOKEN');
  const store = memoryStore();
  store.set('2,3', [31, 32]);
  const {post} = await serverWith(t, {team, pairMixes: store});
  const three = [...members, {id: 'c', name: 'Léo', color: '#FCFF60'}];
  const seeds = [{trackId: 1, memberId: 'a'}, {trackId: 2, memberId: 'b'}, {trackId: 3, memberId: 'c'}];
  const pairs = (await (await post('/room/api/pairs', {members: three, seeds})).json()).pairs;
  assert.ok(pairs.every((p: any) => p.cached), 'la page n’a plus rien à demander');
  assert.deepEqual(asked, [['1', '2'], ['1', '3']], 'la paire déjà en cache n’est pas redemandée');
  assert.deepEqual(store.data['1,2'], [12, 13, 14]);
  const r = await (await post('/room/api/mix', {members: three, seeds})).json();
  assert.equal(r.source, 'deezer-mix');
  assert.deepEqual(r.playlist.filter((p: any) => !p.seed).map((p: any) => p.track.id), [12, 13, 14, 31, 32, 23, 24]);
  assert.equal(asked.length, 2, 'le mix relit le cache');
});

test('sans jeton : aucun appel à Deezer, le cache puis la carte ou les similaires ; la page peut encore envoyer trackMix', async (t) => {
  let calls = 0;
  const team = createTeam({fetch: (async () => {calls++; return new Response('{}');}) as unknown as typeof globalThis.fetch});
  const {post} = await serverWith(t, {team});
  const seeds = [{trackId: 1, memberId: 'a'}, {trackId: 2, memberId: 'b'}];
  assert.equal((await (await post('/room/api/mix', {members, seeds})).json()).source, 'deezer-related');
  const byPage = await (await post('/room/api/mix', {members, seeds, deezerMix: [{key: '1,2', trackIds: [12]}]})).json();
  assert.equal(byPage.source, 'deezer-mix');
  assert.equal(calls, 0);
});

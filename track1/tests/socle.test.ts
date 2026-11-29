// Routes du socle : relais de l'API publique Deezer et des images du CDN, sans réseau (transport simulé).
import test from 'node:test';
import assert from 'node:assert/strict';
import {apiUrl, imageUrl, createSocleRoutes, type Upstream} from '../src/socle/routes.ts';

function fakeRes() {
  const headers: Record<string, string> = {};
  return {statusCode: 200, headers, body: '' as string | Buffer, setHeader(k: string, v: string) {headers[k.toLowerCase()] = v;}, end(b: string | Buffer = '') {this.body = b;}};
}
async function call(serve: ReturnType<typeof createSocleRoutes>, href: string, method = 'GET') {
  const url = new URL(href, 'http://localhost:3000');
  const res = fakeRes();
  const handled = await serve({path: url.pathname, url, req: {method} as any, res: res as any, root: '/x'});
  return {handled, res};
}

test('apiUrl accepte les chemins de catalogue et refuse le reste', () => {
  assert.equal(apiUrl('search', new URLSearchParams('q=aya nakamura&limit=5')), 'https://api.deezer.com/search?q=aya+nakamura&limit=5');
  assert.equal(apiUrl('artist/27/top', new URLSearchParams('limit=10')), 'https://api.deezer.com/artist/27/top?limit=10');
  assert.equal(apiUrl('playlist/1109890291', new URLSearchParams()), 'https://api.deezer.com/playlist/1109890291');
  assert.equal(apiUrl('chart/0/tracks', new URLSearchParams()), 'https://api.deezer.com/chart/0/tracks');
  for (const bad of ['user/me', 'user/6979127043/flow', 'artist/0', 'artist/27/../../user/me', 'oauth/token', '', 'search?x']) assert.equal(apiUrl(bad, new URLSearchParams()), '', bad);
  assert.equal(apiUrl('search', new URLSearchParams('q=a&access_token=x')), '');
});

test('imageUrl ne garde que le CDN Deezer en https', () => {
  assert.equal(imageUrl('https://cdn-images.dzcdn.net/images/cover/abc/250x250-000000-80-0-0.jpg'), 'https://cdn-images.dzcdn.net/images/cover/abc/250x250-000000-80-0-0.jpg');
  for (const bad of [null, '', 'http://cdn-images.dzcdn.net/a.jpg', 'https://evil.com/a.jpg', 'https://dzcdn.net.evil.com/a.jpg', 'https://u:p@e-cdns-images.dzcdn.net/a.jpg', 'https://e-cdns-images.dzcdn.net:8443/a.jpg', 'javascript:alert(1)']) assert.equal(imageUrl(bad), '', String(bad));
});

test('relais API : appelle Deezer, met en cache, ignore les autres chemins', async () => {
  const calls: string[] = [];
  const serve = createSocleRoutes({transport: async (url) => {calls.push(url); return {status: 200, type: 'application/json', body: Buffer.from('{"data":[1]}')};}});
  assert.equal((await call(serve, '/map/data/map.json')).handled, false);
  const a = await call(serve, '/socle/api/search?q=jul');
  assert.equal(a.handled, true); assert.equal(a.res.statusCode, 200); assert.equal(String(a.res.body), '{"data":[1]}');
  await call(serve, '/socle/api/search?q=jul');
  assert.deepEqual(calls, ['https://api.deezer.com/search?q=jul']);
  assert.equal((await call(serve, '/socle/api/user/me')).res.statusCode, 400);
  assert.equal((await call(serve, '/socle/api/search?q=jul', 'POST')).res.statusCode, 405);
});

test('relais API : une erreur de quota Deezer est réessayée une fois et jamais gardée en cache', async () => {
  const quota = Buffer.from('{"error":{"type":"Exception","message":"Quota limit exceeded","code":4}}');
  const good = Buffer.from('{"data":[1]}');
  let n = 0;
  const serve = createSocleRoutes({retryMs: 1, transport: async () => ({status: 200, type: 'application/json', body: ++n <= 2 ? quota : good})});
  assert.equal(String((await call(serve, '/socle/api/search?q=sdm')).res.body), String(quota)); // deux essais, toujours le quota
  assert.equal(n, 2);
  assert.equal(String((await call(serve, '/socle/api/search?q=sdm')).res.body), String(good)); // l'erreur n'était pas en cache
  await call(serve, '/socle/api/search?q=sdm');
  assert.equal(n, 3); // la bonne réponse, elle, est gardée
});

test('relais image : une pochette de la table COVER_SWAPS est servie à la place de celle de Deezer', async () => {
  const calls: string[] = [];
  const serve = createSocleRoutes({transport: async (url) => {calls.push(url); return {status: 200, type: 'image/jpeg', body: Buffer.from('x')};}});
  const cdn = (md5: string) => `https://cdn-images.dzcdn.net/images/cover/${md5}/500x500-000000-80-0-0.jpg`;
  await call(serve, '/socle/img?u=' + encodeURIComponent(cdn('fa4bd5cc4b37e4781e08083f3c3d4fde')));
  await call(serve, '/socle/img?u=' + encodeURIComponent(cdn('69d1e459e5274eef43960e324f110eb9')));
  assert.deepEqual(calls, [cdn('e5c2a22fa41a8c7bf4a7aa96d50d2e50'), cdn('69d1e459e5274eef43960e324f110eb9')]);
});

test('relais image : type image exigé, erreurs amont en 502', async () => {
  let reply: Upstream = {status: 200, type: 'image/jpeg', body: Buffer.from([0xff, 0xd8])};
  const serve = createSocleRoutes({transport: async () => reply});
  const u = encodeURIComponent('https://cdn-images.dzcdn.net/images/artist/x/250x250-000000-80-0-0.jpg');
  const ok = await call(serve, `/socle/img?u=${u}`);
  assert.equal(ok.res.statusCode, 200); assert.equal(ok.res.headers['content-type'], 'image/jpeg');
  assert.equal((await call(serve, '/socle/img?u=' + encodeURIComponent('https://evil.com/a.jpg'))).res.statusCode, 400);
  reply = {status: 200, type: 'text/html', body: Buffer.from('<h1>')};
  assert.equal((await call(serve, '/socle/img?u=' + encodeURIComponent('https://cdn-images.dzcdn.net/images/artist/y/56x56.jpg'))).res.statusCode, 502);
  const failing = createSocleRoutes({transport: async () => {throw new Error('réseau');}});
  assert.equal((await call(failing, '/socle/api/chart')).res.statusCode, 502);
});

test('données préparées : servies depuis data/socle, liste fermée, 404 explicite si absentes', async () => {
  const {mkdtempSync, writeFileSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'socle-'));
  writeFileSync(join(dir, 'home.json'), '{"ok":1}');
  const serve = createSocleRoutes({dataDir: dir, transport: async () => {throw new Error('pas de réseau');}});
  const ok = await call(serve, '/socle/data/home.json');
  assert.equal(ok.res.statusCode, 200); assert.equal(String(ok.res.body), '{"ok":1}');
  assert.equal((await call(serve, '/socle/data/library.json')).res.statusCode, 404);
  assert.equal((await call(serve, '/socle/data/secret.json')).handled, false);
  assert.equal((await call(serve, '/socle/data/../.env.json')).handled, false);
});

// dz.playlists : la logique pure des playlists créées dans la réplique (public/socle/js/playlist-store.js).
test('playlists locales : ids, mise à jour sans doublon, persistance et membres', async () => {
  const S: any = await import(new URL('../public/socle/js/playlist-store.js', import.meta.url).href);
  const mem = new Map<string, string>();
  const storage = {getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => {mem.set(k, v);}};
  const store = S.createStore({storage, now: () => 1000});
  const events: string[] = [];
  store.on('create', (p: any) => events.push(`create ${p.id}`));
  store.on('update', (p: any) => events.push(`update ${p.id}`));
  const tracks = [{id: 1, title: 'Djadja', artist: {id: 75798, name: 'Aya Nakamura'}, album: {id: 9, title: 'Nakamura', md5: 'abc'}, duration: 171, preview: 'p', _norm: true}];
  assert.deepEqual(store.create({title: 'Paris → Rio', tracks, kind: 'voyage'}), {id: 'local-1', updated: false});
  assert.deepEqual(store.create({title: ' paris → rio ', tracks: [...tracks, ...tracks], kind: 'voyage'}), {id: 'local-1', updated: true});
  assert.equal(store.get('local-1').tracks.length, 2);
  assert.equal(store.get('local-1').tracks[0]._norm, undefined);
  assert.equal(store.create({title: 'Paris → Rio', kind: 'soiree'}).id, 'local-2');
  assert.equal(store.create({title: 'Paris → Rio'}).id, 'local-2', 'sans kind : rejoint la playlist du même titre');
  assert.equal(store.get('local-2').tracks.length, 0);
  const c = store.create({title: 'Soirée', collaborative: true, kind: 'soiree'});
  assert.deepEqual(store.get(c.id).members, ['Thiago', 'Inès', 'Sam']);
  store.create({title: 'Soirée', kind: 'soiree', tracks});
  assert.equal(store.get(c.id).collaborative, true, 'une mise à jour garde le caractère collaboratif');
  assert.deepEqual(events, ['create local-1', 'update local-1', 'create local-2', 'update local-2', 'create local-3', 'update local-3']);
  assert.deepEqual(store.list().map((p: any) => p.id), ['local-3', 'local-2', 'local-1']);
  assert.equal(store.remove('local-2'), true);
  const again = S.createStore({storage});
  assert.deepEqual(again.list().map((p: any) => p.id), ['local-3', 'local-1']);
  assert.equal(again.create({title: 'Nouvelle'}).id, 'local-4', 'un id retiré ne revient pas');
  const broken = S.createStore({storage: {getItem: () => { throw new Error('interdit'); }, setItem: () => { throw new Error('plein'); }}});
  assert.equal(broken.create({title: 'x'}).id, 'local-1');
  assert.equal(S.membersLine(['Thiago', 'Inès', 'Sam']), 'avec Thiago, Inès et Sam');
  assert.equal(S.membersLine(['Inès']), 'avec Inès');
  assert.equal(S.membersLine([]), '');
  assert.equal(S.totalDuration([{duration: 60}, {duration: 30}, {}]), 90);
});
test('playlists locales : update enrichit une playlist à plusieurs sans en créer une autre', async () => {
  const S: any = await import(new URL('../public/socle/js/playlist-store.js', import.meta.url).href);
  const store = S.createStore({now: () => 2000});
  const t = (id: number) => ({id, title: `T${id}`, artist: {id, name: `A${id}`}, album: {id, title: 'x'}, duration: 100, preview: ''});
  const {id} = store.create({title: 'Paris → São Paulo', tracks: [t(1), t(2)], kind: 'voyage'});
  const events: string[] = [];
  store.on('update', (p: any) => events.push(`${p.id} ${p.tracks.length} ${p.collaborative}`));
  const p = store.update(id, {tracks: [t(1), t(2), t(3)], collaborative: true, members: ['Thiago', 'Inès']});
  assert.equal(p.tracks.length, 3);
  assert.deepEqual(p.members, ['Thiago', 'Inès']);
  assert.equal(p.kind, 'voyage');
  assert.equal(store.list().length, 1);
  assert.deepEqual(events, ['local-1 3 true']);
  assert.equal(store.update('local-99', {title: 'x'}), null);
  assert.equal(store.update(id, {collaborative: false}).members.length, 0);
});


// Hôtes de flux audio relayés par /api/media (src/socle/media-host.ts) et par le lecteur complet (public/socle/js/stream-host.js).
test('validStreamMedia accepte cdnt-stream et f-cdnt-stream, garde toutes les règles de validMedia', async () => {
  const {validStreamMedia, streamHost} = await import('../src/socle/media-host.ts');
  const path = '/media/1/1/a/audio.mp3?hdnea=test';
  for (const host of ['cdnt-stream.dzcdn.net', 'f-cdnt-stream.dzcdn.net', 'e-cdnt-stream.dzcdn.net', 'F-CDNT-STREAM.dzcdn.net']) {
    assert.equal(validStreamMedia(`https://${host}${path}`), true, host);
    assert.equal(validStreamMedia(`https://${host}${path}`, 'bytes=0-1023'), true, `${host} plage`);
  }
  for (const bad of [
    'https://cdn-images.dzcdn.net' + path, 'https://e-cdns-images.dzcdn.net' + path, 'https://dzcdn.net' + path,
    'https://xf-cdnt-stream.dzcdn.net.evil.com' + path, 'https://cdnt-stream.dzcdn.net.evil.com' + path, 'https://evil.com/cdnt-stream.dzcdn.net' + path,
    'https://a.f-cdnt-stream.dzcdn.net' + path, 'https://toolongprefix-cdnt-stream.dzcdn.net' + path, 'https://f_x-cdnt-stream.dzcdn.net' + path,
    'http://f-cdnt-stream.dzcdn.net' + path, 'https://f-cdnt-stream.dzcdn.net:8443' + path, 'https://u:p@f-cdnt-stream.dzcdn.net' + path,
    'https://f-cdnt-stream.dzcdn.net/media/1/a.mp3?hdnea=x#frag', 'https://f-cdnt-stream.dzcdn.net/media/1/a.mp3?hdnea=x&token=y',
    'https://f-cdnt-stream.dzcdn.net/media/1/a.mp3', 'https://f-cdnt-stream.dzcdn.net/other/a.mp3?hdnea=x', 'https://f-cdnt-stream.dzcdn.net/media/../a.mp3?hdnea=x',
    '', 'oops', null, 42,
  ]) assert.equal(validStreamMedia(bad as any), false, String(bad));
  assert.equal(validStreamMedia('https://f-cdnt-stream.dzcdn.net' + path, 'bytes=2-1'), false);
  assert.equal(validStreamMedia('https://f-cdnt-stream.dzcdn.net' + path, 'oops'), false);
  assert.equal(streamHost('https://f-cdnt-stream.dzcdn.net/x'), true);
  assert.equal(streamHost('https://cdn-images.dzcdn.net/x'), false);
});

test('isStreamMedia (navigateur) relaie les mêmes hôtes de flux, rien d’autre', async () => {
  const S: any = await import(new URL('../public/socle/js/stream-host.js', import.meta.url).href);
  for (const ok of ['https://cdnt-stream.dzcdn.net/media/1/a.mp3?hdnea=x', 'https://f-cdnt-stream.dzcdn.net/media/1/a.mp3?hdnea=x']) assert.equal(S.isStreamMedia(ok), true, ok);
  for (const bad of ['https://cdn-images.dzcdn.net/media/1/a.mp3', 'https://f-cdnt-stream.dzcdn.net.evil.com/media/a.mp3', 'http://f-cdnt-stream.dzcdn.net/media/a.mp3', 'https://f-cdnt-stream.dzcdn.net:444/media/a.mp3', 'https://f-cdnt-stream.dzcdn.net/api/x', 'https://pipe.deezer.com/api', '', undefined]) assert.equal(S.isStreamMedia(bad), false, String(bad));
});

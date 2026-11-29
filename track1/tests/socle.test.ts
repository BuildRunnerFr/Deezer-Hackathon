// Routes du socle : relais de l'API publique Deezer et des images du CDN, sans réseau (transport simulé).
import test from 'node:test';
import assert from 'node:assert/strict';
import {apiUrl, imageUrl, createSocleRoutes, type Upstream} from '../src/socle/routes.ts';
import {isDemo, isDemoRequest} from '../src/socle/demo.ts';
import {createServer} from 'node:http';
import {createApp} from '../src/app.ts';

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
  assert.equal((await call(serve, '/socle/api/search?q=sdm')).res.statusCode, 502); // deux essais, toujours le quota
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


// ---------- Cache disque du relais (quota partagé au pitch) ----------
const QUOTA = Buffer.from('{"error":{"type":"Exception","message":"Quota limit exceeded","code":4}}');
const json = (body: Buffer | string, status = 200): Upstream => ({status, type: 'application/json', body: Buffer.from(body)});
async function tmpDir() {
  const {mkdtemp} = await import('node:fs/promises');
  const {tmpdir} = await import('node:os');
  return mkdtemp((await import('node:path')).join(tmpdir(), 'socle-cache-'));
}

test('cache disque : une réponse gardée survit au redémarrage et ressert si Deezer répond le quota en 200', async () => {
  const dir = await tmpDir();
  let t = 1_000_000_000_000;
  const first = createSocleRoutes({cacheDir: dir, now: () => t, transport: async () => json('{"data":[1]}')});
  assert.equal(String((await call(first, '/socle/api/artist/27/top?limit=5')).res.body), '{"data":[1]}');
  await new Promise((r) => setTimeout(r, 20)); // écriture disque
  t += 10 * 60_000; // plus vieux que 5 min : on redemande
  let n = 0;
  const restarted = createSocleRoutes({cacheDir: dir, now: () => t, retryMs: 1, transport: async () => {n++; return json(QUOTA);}});
  const r = await call(restarted, '/socle/api/artist/27/top?limit=5');
  assert.equal(n, 1); assert.equal(r.res.statusCode, 200); assert.equal(String(r.res.body), '{"data":[1]}');
});

test('cache disque : Deezer en panne (502 ou exception) ou plus lent que 1,5 s, la réponse gardée sert', async () => {
  const dir = await tmpDir();
  let t = 1_000_000_000_000;
  await call(createSocleRoutes({cacheDir: dir, now: () => t, transport: async () => json('{"id":3}')}), '/socle/api/track/3');
  await new Promise((r) => setTimeout(r, 20));
  t += 10 * 60_000;
  for (const transport of [async () => json('oops', 502), async () => {throw new Error('ECONNRESET');}]) {
    assert.equal(String((await call(createSocleRoutes({cacheDir: dir, now: () => t, transport}), '/socle/api/track/3')).res.body), '{"id":3}');
  }
  const slow = createSocleRoutes({cacheDir: dir, now: () => t, patienceMs: 50, transport: () => new Promise((done) => setTimeout(() => done(json('{"id":3,"v":2}')), 300))});
  const started = Date.now();
  const r = await call(slow, '/socle/api/track/3');
  assert.ok(Date.now() - started < 250, 'pas d’attente au-delà de la patience');
  assert.equal(String(r.res.body), '{"id":3}');
  await new Promise((r) => setTimeout(r, 350)); // la réponse tardive est gardée pour la suite
  assert.equal(String((await call(slow, '/socle/api/track/3')).res.body), '{"id":3,"v":2}');
});

test('cache disque : une erreur n’est jamais écrite, ni en mémoire ni sur le disque', async () => {
  const dir = await tmpDir();
  const {readdir} = await import('node:fs/promises');
  for (const body of [json(QUOTA), json('{"error":{"code":800,"message":"no data"}}'), json('x', 500)]) {
    await call(createSocleRoutes({cacheDir: dir, retryMs: 1, transport: async () => body}), '/socle/api/track/9');
  }
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(await readdir(dir).catch(() => []), []);
  // sans rien de gardé, l'erreur de quota part en 502 vers le navigateur (pas en 200 trompeur)
  const r = await call(createSocleRoutes({cacheDir: dir, retryMs: 1, transport: async () => json(QUOTA)}), '/socle/api/track/9');
  assert.equal(r.res.statusCode, 502); assert.equal(JSON.parse(String(r.res.body)).error, 'quota');
});

test('extraits : un lien signé périmé n’est jamais resservi comme bon', async () => {
  const dir = await tmpDir();
  let t = 1_700_000_000_000;
  const exp = Math.floor(t / 1000) + 15 * 60; // signé pour 15 min
  const body = `{"id":5,"preview":"https:\\/\\/cdnt-preview.dzcdn.net\\/api\\/1\\/1\\/a.mp3?hdnea=exp=${exp}~acl=x~hmac=y","title":"T"}`;
  const renewed = body.replace(String(exp), String(exp + 3600));
  const calls: string[] = [];
  let reply: () => Promise<Upstream> = async () => json(body);
  const serve = createSocleRoutes({cacheDir: dir, keepPreviews: false, now: () => t, transport: async (u) => {calls.push(u); return reply();}});
  await call(serve, '/socle/api/track/5');
  t += 2 * 60_000; // moins de 5 min, lien encore bon : servi sans réseau
  await call(serve, '/socle/api/track/5');
  assert.equal(calls.length, 1);
  t += 13 * 60_000 + 30_000; // à moins d'une minute de l'échéance : on redemande, même avant 5 min
  reply = async () => json(renewed);
  assert.equal(String((await call(serve, '/socle/api/track/5')).res.body), renewed);
  assert.equal(calls.length, 2);
  t += 2 * 3600_000; // périmé et Deezer refuse : le reste sert, le lien d'extrait est vidé
  reply = async () => json(QUOTA);
  const r = JSON.parse(String((await call(serve, '/socle/api/track/5')).res.body));
  assert.equal(r.title, 'T'); assert.equal(r.preview, '');
});

test('relais image : gardée sur le disque, servie sans réseau après redémarrage, avec Cache-Control', async () => {
  const dir = await tmpDir();
  const u = '/socle/img?u=' + encodeURIComponent('https://cdn-images.dzcdn.net/images/cover/69d1e459e5274eef43960e324f110eb9/250x250-000000-80-0-0.jpg');
  await call(createSocleRoutes({cacheDir: dir, transport: async () => ({status: 200, type: 'image/jpeg', body: Buffer.from('jpg')})}), u);
  await new Promise((r) => setTimeout(r, 20));
  const r = await call(createSocleRoutes({cacheDir: dir, now: () => Date.now() + 86400_000 * 30, transport: async () => {throw new Error('hors ligne');}}), u);
  assert.equal(r.res.statusCode, 200); assert.equal(String(r.res.body), 'jpg');
  assert.match(r.res.headers['cache-control'], /max-age=\d+/);
});

test('extraits gardés : /socle/preview/<id>.mp3 garde le MP3, qui remplace le lien périmé quand Deezer refuse', async () => {
  const dir = await tmpDir();
  let t = 1_700_000_000_000;
  const exp = Math.floor(t / 1000) + 15 * 60;
  const track = `{"id":7,"title":"T","preview":"https:\\/\\/cdnt-preview.dzcdn.net\\/api\\/1\\/1\\/b.mp3?hdnea=exp=${exp}~acl=x~hmac=y"}`;
  const mp3 = Buffer.alloc(4000, 1);
  const calls: string[] = [];
  let online = true;
  const serve = createSocleRoutes({cacheDir: dir, mapPreviewDir: null, now: () => t, retryMs: 1, transport: async (u) => {
    calls.push(u);
    if (!online) return json(QUOTA);
    return u.includes('cdnt-preview') ? {status: 200, type: 'audio/mpeg', body: mp3} : json(track);
  }});
  const first = await call(serve, '/socle/preview/7.mp3');
  assert.equal(first.res.statusCode, 200); assert.equal(first.res.headers['content-type'], 'audio/mpeg');
  assert.equal((first.res.body as Buffer).length, 4000);
  assert.ok(calls[1].startsWith('https://cdnt-preview.dzcdn.net/'));
  online = false; t += 3600_000; // une heure plus tard, hors quota
  assert.equal(((await call(serve, '/socle/preview/7.mp3')).res.body as Buffer).length, 4000);
  const r = JSON.parse(String((await call(serve, '/socle/api/track/7')).res.body));
  assert.equal(r.preview, '/socle/preview/7.mp3');
  assert.equal((await call(serve, '/socle/preview/8.mp3')).res.statusCode, 404); // jamais gardé, Deezer refuse
  assert.equal((await call(createSocleRoutes(), '/socle/preview/7.mp3')).res.statusCode, 404); // pas de cache disque
});

test('extraits gardés : le MP3 du lot carte (data/map/previews/) est réutilisé, sans second téléchargement', async () => {
  const dir = await tmpDir();
  const {mkdir, writeFile} = await import('node:fs/promises');
  const {join} = await import('node:path');
  const maps = join(dir, 'map-previews'); await mkdir(maps); await writeFile(join(maps, '11.mp3'), Buffer.alloc(2000, 2));
  let t = 1_700_000_000_000;
  const exp = Math.floor(t / 1000) + 15 * 60;
  let online = true;
  const serve = createSocleRoutes({cacheDir: join(dir, 'cache'), mapPreviewDir: maps, now: () => t, retryMs: 1, transport: async () => (online ? json(`{"id":11,"preview":"https:\\/\\/cdnt-preview.dzcdn.net\\/c.mp3?hdnea=exp=${exp}~x"}`) : json(QUOTA))});
  assert.equal(((await call(serve, '/socle/preview/11.mp3')).res.body as Buffer).length, 2000);
  await call(serve, '/socle/api/track/11');
  online = false; t += 3600_000;
  assert.equal(JSON.parse(String((await call(serve, '/socle/api/track/11')).res.body)).preview, '/map/data/previews/11.mp3');
});

test('drapeau de démo : DEMO_PITCH=1 seulement, sinon false et rien ne change', async () => {
  assert.equal(isDemo({DEMO_PITCH: '1'}), true);
  for (const env of [undefined, null, {}, {DEMO_PITCH: ''}, {DEMO_PITCH: '0'}, {DEMO_PITCH: 'true'}, {DEMO_PITCH: ' 1'}]) assert.equal(isDemo(env as any), false, JSON.stringify(env));
  const off = await call(createSocleRoutes({env: {}}), '/socle/demo.json');
  assert.equal(off.handled, true); assert.equal(off.res.statusCode, 200); assert.equal(String(off.res.body), '{"demo":false}');
  assert.equal(off.res.headers['cache-control'], 'no-store');
  const on = await call(createSocleRoutes({env: {DEMO_PITCH: '1'}}), '/socle/demo.json');
  assert.equal(String(on.res.body), '{"demo":true}');
  assert.equal((await call(createSocleRoutes({env: {DEMO_PITCH: '1'}}), '/socle/demo.json', 'POST')).res.statusCode, 405);
  assert.equal((await call(createSocleRoutes({env: {DEMO_PITCH: '1'}}), '/socle/demo.jsonx')).handled, false);
});

test('drapeau de démo par requête : DEMO_PITCH=1 ET (en-tête x-pitch: 1 ou pitch=1 dans l’adresse)', () => {
  const node = (headers: Record<string, string | string[]> = {}, url = '/hum/x') => ({headers, url}) as any;
  for (const env of [{}, {DEMO_PITCH: '0'}, undefined]) {
    assert.equal(isDemoRequest(env, node()), false);
    assert.equal(isDemoRequest(env, node({'x-pitch': '1'})), false);
    assert.equal(isDemoRequest(env, node({}, '/voice/stream?pitch=1')), false);
  }
  const on = {DEMO_PITCH: '1'};
  assert.equal(isDemoRequest(on, node()), false);
  assert.equal(isDemoRequest(on, node({'x-pitch': '0'})), false);
  assert.equal(isDemoRequest(on, node({}, '/a?pitch=0')), false);
  assert.equal(isDemoRequest(on, null), false);
  assert.equal(isDemoRequest(on, node({'x-pitch': '1'})), true);
  assert.equal(isDemoRequest(on, node({'x-pitch': ['1']})), true);
  assert.equal(isDemoRequest(on, node({}, '/voice/stream?a=b&pitch=1')), true);
  // Requête de type fetch (Request) : headers.get et url absolue.
  assert.equal(isDemoRequest(on, new Request('http://localhost:3000/x', {headers: {'X-Pitch': '1'}})), true);
  assert.equal(isDemoRequest(on, new Request('http://localhost:3000/x?pitch=1')), true);
  assert.equal(isDemoRequest(on, new Request('http://localhost:3000/x')), false);
  assert.equal(isDemoRequest({}, new Request('http://localhost:3000/x', {headers: {'X-Pitch': '1'}})), false);
});

test('drapeau de démo, page : l’adresse /socIe/ est la démo, /socle/ la vraie appli ; ?pitch mène de l’une à l’autre', async () => {
  const M: any = await import(new URL('../public/socle/js/demo.js', import.meta.url).href);
  const store = (v?: string) => {const m = new Map<string, string>(v ? [['pitch', v]] : []); return {m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, x: string) => m.set(k, x), removeItem: (k: string) => m.delete(k)};};
  const hist = () => ({state: null, urls: [] as string[], replaceState(_s: unknown, _t: string, u: string) {this.urls.push(u);}});
  const h = hist(), at = (href: string, s = store()) => M.readTabPitch({href: 'http://localhost:3000' + href}, h, s);
  assert.deepEqual(at('/socle/#/galaxie'), {pitch: false, go: null});
  assert.deepEqual(at('/socIe/#/galaxie'), {pitch: true, go: null});
  assert.deepEqual(at('/socIe/index.html?x=2#/a'), {pitch: true, go: null});
  assert.deepEqual(h.urls, [], 'sans ?pitch, l’adresse ne bouge pas');
  assert.deepEqual(at('/socle/?pitch#/galaxie'), {pitch: false, go: '/socIe/#/galaxie'});
  assert.deepEqual(at('/socle/?x=2&pitch=1'), {pitch: false, go: '/socIe/?x=2'});
  assert.deepEqual(at('/socIe/?pitch=0#/a'), {pitch: false, go: '/socle/#/a'});
  assert.deepEqual(h.urls, [], 'un changement de mode passe par go, pas par replaceState');
  assert.deepEqual(at('/socIe/?pitch#/a'), {pitch: true, go: null});
  assert.deepEqual(at('/socle/?pitch=0'), {pitch: false, go: null});
  assert.deepEqual(h.urls, ['/socIe/#/a', '/socle/'], '?pitch sans effet quitte l’adresse');
  // L'ancien drapeau d'onglet (sessionStorage) mène une fois à /socIe/, puis disparaît.
  const old = store('1');
  assert.deepEqual(at('/socle/#/a', old), {pitch: false, go: '/socIe/#/a'});
  assert.equal(old.m.has('pitch'), false);
  assert.deepEqual(at('/socle/#/a', old), {pitch: false, go: null});
  // Hors du socle (page statique, autre dossier) : jamais de démo, jamais de redirection.
  assert.deepEqual(at('/map/?pitch'), {pitch: false, go: null});
  const broken = {getItem() {throw new Error('x');}, setItem() {throw new Error('x');}, removeItem() {}};
  assert.deepEqual(at('/socIe/', broken as any), {pitch: true, go: null}, 'sessionStorage bloqué : l’adresse suffit');
  // Sans fenêtre (Node), le module ne fait rien : démo fausse.
  assert.equal(M.isDemo(), false); assert.equal(await M.demoReady, false);
});

test('drapeau de démo, page : l’enveloppe de fetch ajoute X-Pitch: 1 en démo, même origine seulement, sans rien abîmer', async () => {
  const M: any = await import(new URL('../public/socle/js/demo.js', import.meta.url).href);
  const seen: {input: any; init: any}[] = [];
  const native = async (input: any, init: any) => {seen.push({input, init}); return new Response('ok');};
  let on = false;
  const f = M.wrapFetch(native, 'http://localhost:3000', () => on);
  assert.equal(M.wrapFetch(f, 'http://localhost:3000', () => on), f, 'posée une seule fois');
  const init = {method: 'POST', body: 'x', headers: {'X-A': 'b'}};
  await f('/hum/x', init);
  assert.equal(seen.at(-1)!.init, init, 'hors démo : init intact');
  on = true;
  const ctrl = new AbortController();
  await f('/hum/x', {method: 'POST', body: 'corps', signal: ctrl.signal, headers: [['X-A', 'b']]});
  const sent = seen.at(-1)!.init;
  assert.equal(sent.method, 'POST'); assert.equal(sent.body, 'corps'); assert.equal(sent.signal, ctrl.signal);
  assert.equal(sent.headers.get('X-A'), 'b'); assert.equal(sent.headers.get('X-Pitch'), '1');
  await f('https://api.deezer.com/search');
  assert.equal(seen.at(-1)!.init, undefined, 'autre origine : rien ajouté');
  const req = new Request('http://localhost:3000/voice/x', {method: 'PUT', body: 'b', headers: {'X-R': '1'}});
  await f(req);
  assert.equal(seen.at(-1)!.input, req, 'la Request est passée telle quelle');
  assert.equal(seen.at(-1)!.init.headers.get('X-R'), '1'); assert.equal(seen.at(-1)!.init.headers.get('X-Pitch'), '1');
  await f(new URL('http://localhost:3000/a'), {headers: {'X-Pitch': '1'}});
  assert.equal(seen.at(-1)!.init.headers.get('X-Pitch'), '1');
});

test('drapeau de démo, page : app.js importe js/demo.js en premier et attend demoReady avant de monter les lots', async () => {
  const {readFile} = await import('node:fs/promises');
  const src = await readFile(new URL('../public/socle/app.js', import.meta.url), 'utf8');
  assert.ok(src.indexOf("from './js/demo.js'") < src.indexOf('import * as D'), 'js/demo.js importé en premier');
  assert.match(src, /get demo\(\) \{ return isDemo\(\); \}/);
  assert.ok(src.indexOf('await demoReady;') < src.indexOf('await render();'), 'dz.demo connu avant render()');
});

test('/socIe/ sert la page du socle, ses fichiers et ses routes, et marque la requête comme celle du pitch', async (t) => {
  const seen: Record<string, unknown> = {};
  let app: ReturnType<typeof createApp>;
  const server = createServer((req, res) => {res.on('finish', () => {seen[req.url || ''] = req.headers['x-pitch'];}); return app(req, res);});
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); t.after(() => new Promise<void>(r => server.close(() => r())));
  const host = `127.0.0.1:${(server.address() as any).port}`, get = (p: string) => fetch(`http://${host}${p}`, {redirect: 'manual'});
  app = createApp({clientId: 'test-client', hosts: [host]});
  const dir = await get('/socIe'); assert.equal(dir.status, 303); assert.equal(dir.headers.get('location'), '/socIe/');
  const page = await get('/socIe/'); assert.equal(page.status, 200);
  const html = await page.text(), normal = await (await get('/socle/')).text();
  assert.match(html, /<script type="module" src="\/socle\/app\.js">/);
  assert.match(html, /href="\/socle\/app\.css"/);
  assert.match(html, /href="#\/accueil"/, 'les liens de la page restent des ancres');
  assert.match(html, /name="next" value="\/socIe\/"/);
  assert.doesNotMatch(html, /\b(href|src)="(?![#/]|[a-z]+:)/, 'plus aucun chemin relatif : un seul exemplaire de chaque module');
  assert.doesNotMatch(html, /d[ée]mo|pitch/i, 'rien ne distingue la page de démo');
  assert.equal(html, normal.replace(/\b(href|src)="(?![#/]|[a-z]+:)/g, '$1="/socle/').replace('name="next" value="/socle/"', 'name="next" value="/socIe/"'), 'même page, aux chemins près');
  const css = await get('/socIe/app.css'); assert.equal(css.status, 200); assert.match(css.headers.get('content-type') || '', /css/);
  assert.equal((await get('/socIe/demo.json')).status, 200);
  assert.equal(seen['/socle/demo.json'], '1', 'la requête arrive aux lots sous /socle/, avec x-pitch');
  assert.equal((await get('/socle/demo.json')).status, 200);
  assert.equal(seen['/socle/demo.json'], undefined, '/socle/ ne marque rien');
  assert.equal((await get('/socIe/../.env')).status, 404);
});

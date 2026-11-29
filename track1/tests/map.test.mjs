// Tests du lot « carte » : routes serveur (données, pochettes, relais d'extrait) et logique pure du navigateur.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMapRoutes, createPreviewRelay } from '../src/map/routes.ts';
import { createApp } from '../src/app.ts';
import {
  interpolateZoom, flight, zoomAt, toWorld, toScreen, clampCamera, fitCamera, zoomLimits, districtZoom, wheelFactor,
  buildGrid, gridQuery, hitTest, placeCovers, pointRadius, smoothPath, pathLengths, slicePath, buildRoute,
  nearestNeighbourOrder, prepareData, popularity, FrameStats, LRU, COVER_CAP, routeEase, routeProgressAt, insetBox, centerIn,
} from '../public/map/core.js';

// ---------- outils ----------

function dataFixture(t) {
  const top = mkdtempSync(join(tmpdir(), 'carte-'));
  const dir = join(top, 'map');
  mkdirSync(join(dir, 'covers'), { recursive: true });
  mkdirSync(join(dir, 'cache'), { recursive: true });
  writeFileSync(join(dir, 'map.json'), JSON.stringify({ nodes: [] }));
  writeFileSync(join(dir, 'covers', '123.jpg'), Buffer.from([0xff, 0xd8, 0xff]));
  writeFileSync(join(dir, 'covers-atlas.jpg'), Buffer.from([0xff, 0xd8, 0xfe]));
  writeFileSync(join(dir, 'covers-atlas.json'), JSON.stringify({ tile: 32, cols: 1, albums: [123] }));
  writeFileSync(join(dir, 'cache', 'secret.json'), '{"token":"x"}');
  writeFileSync(join(top, 'outside.jpg'), 'outside');
  symlinkSync(join(top, 'outside.jpg'), join(dir, 'covers', '666.jpg')); // lien qui sort du dossier
  t.after(() => rmSync(top, { recursive: true, force: true }));
  return dir;
}

async function listen(t, handler) {
  const server = createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }));
  return server.address().port;
}

// Requête brute : le chemin part tel quel, sans normalisation par une URL.
function raw(port, path, { method = 'GET', host = 'localhost:3000', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const q = request({ host: '127.0.0.1', port, path, method, headers: { Host: host, ...headers } }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    q.on('error', reject); q.end();
  });
}

async function routesServer(t, options) {
  const serveMap = createMapRoutes(options);
  return listen(t, async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost:3000');
    if (!(await serveMap({ path: url.pathname, url, req, res, root: '/nulle-part' }))) { res.statusCode = 418; res.end(); }
  });
}

// ---------- routes serveur ----------

test('les données de la carte et les pochettes sont servies avec le bon type', async (t) => {
  const dir = dataFixture(t);
  const port = await routesServer(t, { dataDir: dir, transport: async () => ({ status: 500, data: {} }) });
  const json = await raw(port, '/map/data/map.json');
  assert.equal(json.status, 200);
  assert.match(json.headers['content-type'], /^application\/json/);
  assert.deepEqual(JSON.parse(json.body.toString()), { nodes: [] });
  const cover = await raw(port, '/map/data/covers/123.jpg');
  assert.equal(cover.status, 200);
  assert.equal(cover.headers['content-type'], 'image/jpeg');
  assert.deepEqual([...cover.body], [0xff, 0xd8, 0xff]);
  assert.equal((await raw(port, '/map/data/covers/123.jpg', { method: 'HEAD' })).status, 200);
  assert.equal((await raw(port, '/map/data/covers/999.jpg')).status, 404);
  // planche de vignettes de la vue de loin et son index
  const atlas = await raw(port, '/map/data/covers-atlas.jpg');
  assert.equal(atlas.status, 200);
  assert.equal(atlas.headers['content-type'], 'image/jpeg');
  assert.deepEqual([...atlas.body], [0xff, 0xd8, 0xfe]);
  const index = await raw(port, '/map/data/covers-atlas.json');
  assert.match(index.headers['content-type'], /^application\/json/);
  assert.deepEqual(JSON.parse(index.body.toString()).albums, [123]);
  assert.equal((await raw(port, '/map/data/covers-atlas.png')).status, 404);
  // vidéo du récap : absente, 404 (le bouton « Enregistrer la vidéo » ne s'affiche pas) ; présente, servie en video/mp4
  assert.equal((await raw(port, '/map/data/recap.mp4', { method: 'HEAD' })).status, 404);
  writeFileSync(join(dir, 'recap.mp4'), Buffer.from([0, 0, 0, 0x18]));
  const video = await raw(port, '/map/data/recap.mp4');
  assert.equal(video.status, 200); assert.equal(video.headers['content-type'], 'video/mp4');
  assert.equal((await raw(port, '/map/data/recap.webm')).status, 404);
  assert.equal((await raw(port, '/map/data/map.json', { method: 'POST' })).status, 405);
  assert.equal((await raw(port, '/map/')).status, 418, 'le reste de /map/ est laissé à app.ts');
});

test('cache/, la traversée, les encodages détournés et les liens sortants sont refusés', async (t) => {
  const port = await routesServer(t, { dataDir: dataFixture(t) });
  for (const path of [
    '/map/data/cache/secret.json', '/map/data/cache/', '/map/data/', '/map/data/covers/', '/map/data/covers/abc.jpg',
    '/map/data/covers/..%2f..%2fcache%2fsecret.json', '/map/data/covers/%2e%2e/cache/secret.json', '/map/data/..%2fcache/secret.json',
    '/map/data/../data/cache/secret.json', '/map/data/covers/123.jpg%00.png', '/map/data/covers/..%5ccache%5csecret.json',
    '/map/data/covers/0123.jpg', '/map/data/map.json/', '/map/data/MAP.JSON', '/map/data/covers/666.jpg',
  ]) {
    const r = await raw(port, path);
    assert.ok(r.status === 404 || r.status === 418, `${path} → ${r.status}`);
    assert.doesNotMatch(r.body.toString(), /token|outside/, path);
  }
});

test('app.ts sert la page /map/ et ne laisse pas passer cache/', async (t) => {
  const port = await listen(t, createApp({ clientId: 'test' }));
  const page = await raw(port, '/map/');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-type'], /^text\/html/);
  assert.match(page.body.toString(), /main\.js/);
  const js = await raw(port, '/map/core.js');
  assert.match(js.headers['content-type'], /^text\/javascript/);
  for (const path of ['/map/data/cache/', '/map/data/cache/x.json', '/map/..%2f..%2fsrc/app.ts', '/map/api/nope'])
    assert.equal((await raw(port, path)).status, 404, path);
  assert.equal((await raw(port, '/map/api/preview/abc')).status, 400);
});

// ---------- relais d'extrait ----------

const track = (over = {}) => ({ status: 200, data: { id: 1, title: 'Espresso', preview: 'https://cdnt-preview.dzcdn.net/a.mp3?hdnea=x', artist: { name: 'Sabrina Carpenter' }, album: { cover_medium: 'https://cdn-images.dzcdn.net/c.jpg' }, ...over } });

test('le relais renvoie { preview, title, artist, cover } et garde la réponse 10 minutes', async () => {
  let now = 0; const calls = [];
  const preview = createPreviewRelay({ now: () => now, transport: async (url) => { calls.push(url); return track(); } });
  const a = await preview('2743578151');
  assert.deepEqual(a, { preview: 'https://cdnt-preview.dzcdn.net/a.mp3?hdnea=x', title: 'Espresso', artist: 'Sabrina Carpenter', cover: 'https://cdn-images.dzcdn.net/c.jpg' });
  assert.deepEqual(calls, ['https://api.deezer.com/track/2743578151']);
  now += 9 * 60_000; await preview('2743578151');
  assert.equal(calls.length, 1, 'encore en cache à 9 min');
  now += 2 * 60_000; await preview('2743578151');
  assert.equal(calls.length, 2, 'redemandé après 10 min');
  await Promise.all([preview('5'), preview('5'), preview('5')]);
  assert.equal(calls.length, 3, 'appels simultanés regroupés');
});

test('le relais valide l\'id, filtre les URL hors CDN et ne garde pas les échecs', async () => {
  let calls = 0, mode = 'fail';
  const preview = createPreviewRelay({ transport: async () => {
    calls++;
    if (mode === 'fail') throw new Error('réseau');
    if (mode === 'unknown') return { status: 200, data: { error: { code: 800 } } };
    return track({ preview: 'http://evil.example/a.mp3', album: { cover_medium: 'https://evil.dzcdn.net.example/c.jpg' } });
  } });
  for (const bad of ['abc', '0', '-1', '1.5', '12345678901234567', '1/2', '']) await assert.rejects(preview(bad), (e) => e.status === 400, bad);
  assert.equal(calls, 0);
  await assert.rejects(preview('7'), (e) => e.status === 502);
  mode = 'unknown';
  await assert.rejects(preview('7'), (e) => e.status === 404, 'l\'échec précédent n\'est pas resté en cache');
  mode = 'ok';
  const r = await preview('8');
  assert.equal(r.preview, ''); assert.equal(r.cover, '');
});

test('la route /map/api/preview répond par le relais avec un transport injecté', async (t) => {
  const port = await routesServer(t, { dataDir: dataFixture(t), transport: async () => track() });
  const r = await raw(port, '/map/api/preview/42');
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body.toString()).title, 'Espresso');
  assert.equal((await raw(port, '/map/api/preview/42/x')).status, 404);
  assert.equal((await raw(port, '/map/api/preview/..%2f1')).status, 400);
});

// ---------- quota de l'API au pitch : extraits sur le disque, réponse gardée, jamais d'URL périmée ----------

const signed = (expSec) => `https://cdnt-preview.dzcdn.net/api/1/1/a.mp3?hdnea=exp=${expSec}~acl=/api/1/1/a.mp3*~hmac=x`;
const quota = { status: 200, data: { error: { type: 'Exception', message: 'Quota limit exceeded', code: 4 } } };

test('quota dépassé (code 4 en HTTP 200) : la dernière bonne réponse sert, jamais une erreur gardée', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'carte-apercus-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'cache', 'apercus.json');
  let now = 1_800_000_000_000, mode = 'quota', calls = 0;
  const transport = async () => { calls++; return mode === 'ok' ? track({ preview: signed(now / 1000 + 900) }) : quota; };
  const relay = () => createPreviewRelay({ now: () => now, transport, storeFile: file, patienceMs: 50 });
  // rien de gardé : le quota est une panne (502), pas un titre inconnu (404), et rien n'est écrit
  await assert.rejects(relay()('11'), (e) => e.status === 502);
  mode = 'ok'; const r = relay(); assert.match((await r('11')).preview, /hdnea=exp=/);
  await new Promise((ok) => setTimeout(ok, 700)); // écriture différée du fichier
  // un serveur relancé pendant le quota relit le fichier et ressert la réponse gardée
  mode = 'quota'; now += 60_000;
  const back = await relay()('11');
  assert.equal(back.title, 'Espresso'); assert.match(back.preview, /hdnea=exp=/);
  // l'URL a expiré : titre et artiste, mais pas d'extrait, et l'API est redemandée à l'appel suivant
  now += 20 * 60_000; const r2 = relay();
  const stale = await r2('11');
  assert.equal(stale.preview, ''); assert.equal(stale.artist, 'Sabrina Carpenter');
  const before = calls; await r2('11'); assert.equal(calls, before + 1, 'une réponse de secours ne reste pas en cache');
});

test('API lente (plus de 1,5 s) : la réponse gardée part sans attendre', async () => {
  let now = 1_800_000_000_000, slow = false;
  const transport = async () => { if (slow) await new Promise((ok) => setTimeout(ok, 2000)); return track({ preview: signed(now / 1000 + 900) }); };
  const r = createPreviewRelay({ now: () => now, transport, ttlMs: 1, patienceMs: 100 });
  await r('12'); now += 5; slow = true;
  const t0 = Date.now(); const v = await r('12');
  assert.ok(Date.now() - t0 < 1000, `servi en ${Date.now() - t0} ms`); assert.match(v.preview, /hdnea=exp=/);
});

test('extrait déjà téléchargé : servi depuis le disque sans appeler l\'API, avec les requêtes partielles', async (t) => {
  const dir = dataFixture(t);
  mkdirSync(join(dir, 'previews'), { recursive: true });
  const mp3 = Buffer.alloc(4096, 7); mp3[0] = 0x49; mp3[4095] = 0x42;
  writeFileSync(join(dir, 'previews', '77.mp3'), mp3);
  writeFileSync(join(dir, 'map.json'), JSON.stringify({ nodes: [{ tid: 77, t: 'Espresso', n: 'Sabrina Carpenter' }] }));
  let calls = 0;
  const port = await routesServer(t, { dataDir: dir, storeFile: null, transport: async () => { calls++; return quota; } });
  const r = JSON.parse((await raw(port, '/map/api/preview/77')).body.toString());
  assert.deepEqual(r, { preview: '/map/data/previews/77.mp3', title: 'Espresso', artist: 'Sabrina Carpenter', cover: '' });
  assert.equal(calls, 0);
  const full = await raw(port, '/map/data/previews/77.mp3');
  assert.equal(full.status, 200); assert.equal(full.headers['content-type'], 'audio/mpeg'); assert.equal(full.body.length, 4096);
  const part = await raw(port, '/map/data/previews/77.mp3', { headers: { Range: 'bytes=0-1' } });
  assert.equal(part.status, 206); assert.equal(part.headers['content-range'], 'bytes 0-1/4096'); assert.deepEqual([...part.body], [0x49, 7]);
  const tail = await raw(port, '/map/data/previews/77.mp3', { headers: { Range: 'bytes=-1' } });
  assert.equal(tail.status, 206); assert.deepEqual([...tail.body], [0x42]);
  assert.equal((await raw(port, '/map/data/previews/77.mp3', { headers: { Range: 'bytes=9000-' } })).status, 416);
  assert.equal((await raw(port, '/map/data/previews/..%2f77.mp3')).status, 404);
  // sans fichier : l'API, ici en quota, et rien de gardé
  assert.equal((await raw(port, '/map/api/preview/78')).status, 502);
});

// ---------- logique pure du navigateur ----------

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));

test('caméra : écran ↔ monde, zoom sous le curseur, bornes', () => {
  const cam = { x: 10, y: -20, z: 2.5 }, W = 1440, H = 900;
  const [sx, sy] = toScreen(cam, W, H, 50, 30);
  const [wx, wy] = toWorld(cam, W, H, sx, sy);
  assert.ok(near(wx, 50) && near(wy, 30));
  const zc = zoomAt(cam, W, H, 300, 200, 7);
  const [ax, ay] = toWorld(cam, W, H, 300, 200), [bx, by] = toWorld(zc, W, H, 300, 200);
  assert.ok(near(ax, bx) && near(ay, by), 'le point sous le curseur ne bouge pas');
  const b = { minX: -600, minY: -500, maxX: 600, maxY: 500 };
  const lim = zoomLimits(b, W, H);
  assert.equal(clampCamera({ x: 0, y: 0, z: 1e6 }, b, lim).z, lim.max);
  assert.equal(clampCamera({ x: 0, y: 0, z: 1e-6 }, b, lim).z, lim.min);
  assert.equal(clampCamera({ x: 1e5, y: -1e5, z: 1 }, b, lim).x, 680);
  // en pixels écran : à tout zoom, au moins un tiers de l'écran reste sur la galaxie
  for (const z of [lim.min, 1, 4, lim.max]) {
    const c = clampCamera({ x: 1e6, y: -1e6, z }, b, lim, W, H);
    const left = W / 2 - (c.x - b.maxX) * c.z, top = H / 2 + (b.minY - c.y) * c.z; // bord droit et bord haut à l’écran
    assert.ok(near(left, W / 3) && near(top, (2 * H) / 3), `zoom ${z} : bord de la galaxie à ${left.toFixed(1)} px`);
  }
  const fit = fitCamera(b, W, H, 0);
  assert.ok(near(fit.z, Math.min(W / 1200, H / 1000)));
  assert.ok(districtZoom(1920, 1080) > fit.z);
  assert.ok(wheelFactor(-100) > 1 && wheelFactor(100) < 1 && near(wheelFactor(100) * wheelFactor(-100), 1));
  assert.ok(near(wheelFactor(3, 1), wheelFactor(48, 0)), 'deltaMode lignes converti en pixels');
});

test('vol de van Wijk : extrémités exactes, dézoom au milieu, même résultat que d3', () => {
  const p0 = [0, 0, 1000], p1 = [800, 300, 200];
  const f = interpolateZoom(p0, p1);
  f(0).forEach((v, k) => assert.ok(near(v, p0[k], 1e-9)));
  f(1).forEach((v, k) => assert.ok(near(v, p1[k], 1e-9)));
  // Valeurs de référence calculées avec interpolateZoom de d3-interpolate 3 (mêmes entrées).
  [666.6666666666666, 249.99999999999997, 778.1745019952502].forEach((v, k) => assert.ok(near(f(0.5)[k], v, 1e-9)));
  assert.ok(near(f.duration, 2109.3853443948856, 1e-9));
  const far = interpolateZoom([0, 0, 100], [1000, 0, 100]);
  assert.ok(far(0.5)[2] > 300, 'sur une longue distance, on dézoome en route');
  const same = interpolateZoom([5, 5, 100], [5, 5, 400]);
  assert.ok(near(same(1)[2], 400) && near(same(0.5)[2], 200), 'même centre : zoom exponentiel');
  const fl = flight({ x: 0, y: 0, z: 1 }, { x: 500, y: -200, z: 4 }, 1440);
  assert.deepEqual(fl.at(1), { x: 500, y: -200, z: 4 });
  const s = fl.at(0); assert.ok(near(s.x, 0) && near(s.y, 0) && near(s.z, 1));
  assert.ok(fl.duration >= 650 && fl.duration <= 2600);
});

function cloud(n, seed = 7) {
  let s = seed; const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, n: `A${i}`, x: r() * 400 - 200, y: r() * 400 - 200, f: Math.floor(r() * 5e6), c: i + 100, tid: i + 1000, g: 0 }));
}

test('grille spatiale : même résultat qu\'un parcours complet', () => {
  const pts = cloud(3000);
  const g = buildGrid(pts.map((p) => p.x), pts.map((p) => p.y), 24);
  for (const [x0, y0, x1, y1] of [[-50, -50, 50, 50], [-200, -200, -150, 200], [190, 190, 400, 400], [500, 500, 600, 600]]) {
    const got = new Set(gridQuery(g, x0, y0, x1, y1));
    const want = pts.map((p, i) => i).filter((i) => pts[i].x >= x0 && pts[i].x <= x1 && pts[i].y >= y0 && pts[i].y <= y1);
    for (const i of want) assert.ok(got.has(i), `point ${i} manquant`);
  }
});

test('survol : la pochette passe devant, puis le point le plus proche dans son rayon', () => {
  const data = prepareData({ genres: ['Rap'], nodes: cloud(500) }, { Rap: '#A238FF' });
  data.grid = buildGrid(data.nodes.map((n) => n.x), data.nodes.map((n) => n.y));
  const cam = { x: 0, y: 0, z: 3 }, W = 1200, H = 800;
  const n = data.nodes[42];
  const [sx, sy] = toScreen(cam, W, H, n.x, n.y);
  const s = { nodes: data.nodes, grid: data.grid, cam, W, H, placements: [] };
  assert.equal(hitTest(s, sx + 1, sy), 42);
  assert.equal(hitTest(s, sx + pointRadius(n.pop, 3) + 30, sy + 30) === 42, false);
  // une pochette de 60 px posée ailleurs, qui couvre le point 42
  s.placements = [{ idx: 7, sx: sx + 20, sy, size: 60, a: 1 }];
  assert.equal(hitTest(s, sx, sy), 7);
  // agrandie au survol, elle attrape plus loin
  assert.equal(hitTest({ ...s, placements: s.placements }, sx + 20 + 40, sy), hitTest(s, sx + 60, sy));
  assert.equal(hitTest({ ...s, hover: { idx: 7, k: 1 } }, sx + 20 + 45, sy), 7);
  assert.equal(hitTest({ ...s, placements: [] }, -5000, -5000), -1);
});

test('pochettes : plafond, priorité, aucun chevauchement', () => {
  const nodes = prepareData({ genres: ['Rap'], nodes: cloud(2000) }, {}).nodes;
  const cam = { x: 0, y: 0, z: 6 }, W = 1920, H = 1080;
  const S = new Float32Array(nodes.length * 2);
  nodes.forEach((n, i) => { S[i * 2] = W / 2 + (n.x - cam.x) * cam.z; S[i * 2 + 1] = H / 2 + (n.y - cam.y) * cam.z; });
  const all = nodes.map((_, i) => i);
  const placed = placeCovers({ nodes, S, candidates: all, z: cam.z, W, H });
  assert.ok(placed.length > 0 && placed.length <= COVER_CAP, `${placed.length} pochettes`);
  const small = placeCovers({ nodes, S, candidates: all, z: cam.z, W, H, cap: 20 });
  assert.ok(small.length <= 20);
  for (let a = 0; a < placed.length; a++) for (let b = 0; b < a; b++) {
    const p = placed[a], q = placed[b];
    const gap = Math.max(Math.abs(p.sx - q.sx), Math.abs(p.sy - q.sy)) - (p.size + q.size) / 2;
    assert.ok(gap >= 2.9, `pochettes ${p.idx} et ${q.idx} se chevauchent`);
  }
  // un artiste peu connu, mis en priorité, passe en premier
  const quiet = all.filter((i) => S[i * 2] > 100 && S[i * 2] < W - 100 && S[i * 2 + 1] > 100 && S[i * 2 + 1] < H - 100).sort((a, b) => nodes[a].pop - nodes[b].pop)[0];
  const withPrio = placeCovers({ nodes, S, candidates: all, z: cam.z, W, H, priority: new Set([quiet]) });
  assert.equal(withPrio[0].idx, quiet);
});

test('trajet : la spline passe par chaque escale, se découpe et se mesure', () => {
  const ctrl = [[0, 0], [100, 0], [100, 100], [0, 120]];
  const pts = smoothPath(ctrl, false, 12);
  assert.equal(pts.length, (ctrl.length - 1) * 12 + 1);
  ctrl.forEach((c, k) => { const p = pts[Math.min(k * 12, pts.length - 1)]; assert.ok(near(p[0], c[0]) && near(p[1], c[1]), `escale ${k}`); });
  const cum = pathLengths(pts);
  assert.ok(cum[cum.length - 1] >= 295 && cum[cum.length - 1] < 400, 'à peu près la longueur de la ligne brisée (302)');
  const half = slicePath(pts, cum, 0.5);
  assert.ok(half.length < pts.length);
  assert.ok(near(pathLengths(half).at(-1), cum.at(-1) / 2, 1e-6));
  assert.equal(slicePath(pts, cum, 1), pts);
  const nodes = ctrl.map(([x, y], i) => ({ x, y, id: i }));
  const r = buildRoute(nodes, [0, 1, 2, 3]);
  assert.equal(r.stops[0].t, 0); assert.ok(near(r.stops[3].t, 1));
  for (let k = 1; k < 4; k++) assert.ok(r.stops[k].t > r.stops[k - 1].t);
  assert.deepEqual(r.bounds, { minX: 0, minY: 0, maxX: 100, maxY: 120 });
  assert.deepEqual(smoothPath([[1, 2]]), [[1, 2]]);
});

test('préparation des données, constellation, mesures et cache', () => {
  const d = prepareData({ genres: ['Rap', 'Jazz'], continents: [{ name: 'Rap', x: 0, y: 0, n: 100 }, { name: 'Jazz', x: 5, y: 0, n: 100 }], nodes: [
    { id: 10, n: 'A', x: 0, y: 0, g: 0, f: 1e6, c: 1, tid: 99 }, { id: 11, n: 'B', x: 50, y: 0, g: 1, f: 10, c: 0, tid: 0 },
  ], links: [[0, 1], [0, 9]] }, { Rap: '#A238FF' });
  assert.equal(d.byId.get(11), 1); assert.equal(d.byTrack.get(99), 0);
  assert.equal(d.nodes[0].col, '#A238FF'); assert.equal(d.nodes[1].col, '#FFFFFF');
  assert.deepEqual(d.links, [[0, 1]], 'lien vers un artiste absent retiré');
  assert.notEqual(d.continents[0].y, d.continents[1].y, 'étiquettes écartées');
  assert.equal(popularity(0), 0); assert.equal(popularity(1e9), 1);
  const nodes = [[0, 0], [100, 0], [10, 0], [90, 0]].map(([x, y]) => ({ x, y }));
  assert.deepEqual(nearestNeighbourOrder(nodes, [0, 1, 2, 3]), [0, 2, 3, 1]);
  const st = new FrameStats(100);
  for (let i = 1; i <= 100; i++) st.push(i);
  assert.deepEqual(st.summary(), { lastMs: 100, avgMs: 50.5, p95Ms: 95, frames: 100 });
  const gone = []; const lru = new LRU(2, (v) => gone.push(v));
  lru.set('a', 1); lru.set('b', 2); lru.get('a'); lru.set('c', 3);
  assert.deepEqual(gone, [2]); assert.ok(lru.has('a') && lru.has('c'));
});

test('les étiquettes de continents ne se chevauchent plus à la vue d’ensemble', async () => {
  const { spreadContinentLabels, continentFontSize, LABEL_ZOOM } = await import('../public/map/core.js');
  const list = [
    { name: 'Metal', x: -300, y: -60, n: 108 }, { name: 'Chanson française', x: -200, y: -55, n: 372 },
    { name: 'K-pop', x: -260, y: -40, n: 40 }, { name: 'Alternative', x: -200, y: 200, n: 161 }, { name: 'Folk', x: -170, y: 215, n: 134 },
  ];
  spreadContinentLabels(list);
  const box = (t) => { const fs = continentFontSize(t) / LABEL_ZOOM; return [t.name.length * fs * 0.45 * 1.2, fs * 1.25]; };
  for (const a of list) for (const b of list) {
    if (a === b) continue;
    const [wa, ha] = box(a), [wb, hb] = box(b);
    assert.ok(Math.abs(a.x - b.x) >= (wa + wb) / 2 - 1 || Math.abs(a.y - b.y) >= (ha + hb) / 2 - 1, `${a.name} / ${b.name}`);
  }
});

// ---------- passe 2 : petites pochettes, vue d'ensemble, voisins, API Deezer ----------

test('petites pochettes : entre 8 et 24 px, plafond, rien ne chevauche (ni entre elles, ni les grandes)', async () => {
  const { placeSmallCovers, SMALL_CAP } = await import('../public/map/core.js');
  const nodes = prepareData({ genres: ['Rap'], nodes: cloud(3000) }, {}).nodes;
  const cam = { x: 0, y: 0, z: 2.5 }, W = 1440, H = 900;
  const S = new Float32Array(nodes.length * 2);
  nodes.forEach((n, i) => { S[i * 2] = W / 2 + (n.x - cam.x) * cam.z; S[i * 2 + 1] = H / 2 + (n.y - cam.y) * cam.z; });
  const all = nodes.map((_, i) => i);
  const big = placeCovers({ nodes, S, candidates: all, z: cam.z, W, H });
  const small = placeSmallCovers({ nodes, S, candidates: all, z: cam.z, W, H, taken: big });
  assert.ok(small.length > 50 && small.length <= SMALL_CAP, `${small.length} petites pochettes`);
  const bigIdx = new Set(big.map((p) => p.idx));
  for (const p of small) {
    assert.ok(p.size >= 8 && p.size <= 24, `taille ${p.size}`);
    assert.equal(p.small, true);
    assert.ok(!bigIdx.has(p.idx), 'une pochette n’est jamais dessinée deux fois');
  }
  const every = [...big, ...small];
  for (let a = 0; a < small.length; a++) for (const q of every) {
    const p = small[a]; if (p === q) continue;
    const gap = Math.max(Math.abs(p.sx - q.sx), Math.abs(p.sy - q.sy)) - (p.size + q.size) / 2;
    assert.ok(gap >= 2.9, `petites pochettes ${p.idx} et ${q.idx} se chevauchent`);
  }
  assert.ok(placeSmallCovers({ nodes, S, candidates: all, z: cam.z, W, H, taken: big, cap: 30 }).length <= 30);
  // trop loin : les vignettes passeraient sous 8 px, on n'en pose aucune
  assert.equal(placeSmallCovers({ nodes, S, candidates: all, z: 0.3, W, H, taken: [] }).length, 0);
});

test('survol d’une petite pochette : elle grandit jusqu’à une taille lisible et reste attrapable', async () => {
  const { hoverSize } = await import('../public/map/core.js');
  assert.equal(hoverSize({ size: 12, small: true }, 0), 12);
  assert.equal(hoverSize({ size: 12, small: true }, 1), 64);
  assert.ok(near(hoverSize({ size: 60 }, 1), 93));
  const data = prepareData({ genres: ['Rap'], nodes: cloud(200) }, {});
  data.grid = buildGrid(data.nodes.map((n) => n.x), data.nodes.map((n) => n.y));
  const s = { nodes: data.nodes, grid: data.grid, cam: { x: 0, y: 0, z: 1 }, W: 1000, H: 800, placements: [], small: [{ idx: 3, sx: 5000, sy: 5000, size: 12, a: 1, small: true }] };
  assert.equal(hitTest(s, 5004, 5004), 3);
  assert.equal(hitTest({ ...s, hover: { idx: 3, k: 1 } }, 5030, 5000), 3, 'agrandie, elle attrape à 30 px');
});

test('vue d’ensemble : cadrée sur les centiles 2 à 98, pas sur les artistes isolés', async () => {
  const { coreBounds } = await import('../public/map/core.js');
  const nodes = Array.from({ length: 1000 }, (_, i) => ({ x: (i % 100) - 50, y: Math.floor(i / 100) * 10 - 50 }));
  nodes.push({ x: 5000, y: 0 }, { x: 0, y: -4000 });
  const b = coreBounds(nodes);
  assert.ok(b.maxX < 60 && b.minY > -60, JSON.stringify(b));
  assert.ok(b.minX <= -45 && b.maxX >= 45);
  assert.deepEqual(coreBounds([]), { minX: -100, minY: -100, maxX: 100, maxY: 100 });
});

test('voisins d’un artiste : liens de la carte triés par fans, mix sans doublon', async () => {
  const { focusNeighbours, arcControl } = await import('../public/map/core.js');
  const d = prepareData({ genres: ['Rap'], nodes: [0, 1, 2, 3, 4].map((k) => ({ id: 100 + k, n: `A${k}`, x: k * 10, y: 0, g: 0, f: [5, 50, 500, 5000, 1][k] })), links: [[0, 1], [2, 0], [0, 3], [0, 1], [3, 4]] }, {});
  assert.deepEqual(d.adj[0].slice().sort(), [1, 1, 2, 3]);
  const f = focusNeighbours(d, 0, [3, 4, 0, 4], 2);
  assert.deepEqual(f.nb, [3, 2, 1]);
  assert.deepEqual(f.named, [3, 2]);
  assert.deepEqual(f.mix, [4], 'le mix ne répète ni les voisins ni l’artiste');
  assert.deepEqual(focusNeighbours({ nodes: d.nodes }, 0).nb, []);
  const [cx, cy] = arcControl(0, 0, 100, 0);
  assert.ok(near(cx, 50) && Math.abs(cy) > 10, 'l’arc se bombe sur le côté');
});

test('API Deezer : analyse des réponses (ids en chaînes, doublons, champs absents)', async () => {
  const { artistsFromMine, artistsFromMix } = await import('../public/map/deezer.js');
  const mine = artistsFromMine({ me: {
    userFavorites: { artists: { edges: [{ node: { id: '27', name: 'Daft Punk' } }, { node: { id: '1606' } }, { node: { id: 'x' } }, { node: null }] } },
    charts: { artists: { edges: [{ node: { id: '1606' } }, { node: { id: '9052' } }] } },
  } });
  assert.deepEqual(mine, { favorites: [27, 1606], charts: [1606, 9052], all: [27, 1606, 9052] });
  assert.deepEqual(artistsFromMine({ me: { userFavorites: null, charts: { artists: { edges: [] } } } }).all, []);
  assert.deepEqual(artistsFromMine(null).all, []);
  const mix = { artistMix: { tracks: [
    { track: { id: '1', contributors: { edges: [{ node: { id: '4917' } }, { node: { id: '232' } }] } } },
    { track: { id: '2', contributors: { edges: [{ node: { id: '4917' } }, { node: {} }] } } },
    { track: null },
  ] } };
  assert.deepEqual(artistsFromMix(mix), [4917, 232]);
  assert.deepEqual(artistsFromMix({ trackMix: { tracks: [{ track: { contributors: { edges: [{ node: { id: '13523' } }] } } }] } }), [13523]);
  assert.deepEqual(artistsFromMix({}), []);
});

/** Faux fetch : enregistre les appels et répond selon l'URL et la requête. */
function fakeFetch({ authenticated, mix = {}, mine = null, fail = false }) {
  const calls = [];
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  const f = async (url, init = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    if (url === '/api/session') return fail ? Promise.reject(new Error('hors ligne')) : json({ authenticated, csrf: 'jeton' });
    if (url === '/api/pipe') {
      const { query, variables } = JSON.parse(init.body);
      if (query.includes('MapMine')) return json({ data: mine });
      const key = query.includes('MapArtistMix') ? 'artist' : 'track';
      const ids = mix[`${key}:${variables.ids[0]}`];
      if (!ids) return json({ data: { [key === 'artist' ? 'artistMix' : 'trackMix']: { tracks: [] } } });
      return json({ data: { [key === 'artist' ? 'artistMix' : 'trackMix']: { tracks: ids.map((id) => ({ track: { id: '9', contributors: { edges: [{ node: { id: String(id) } }] } } })) } } });
    }
    return json({}, 404);
  };
  return { f, calls };
}

test('API Deezer : sans connexion, aucune requête GraphQL et aucune erreur', async () => {
  const { createDeezer } = await import('../public/map/deezer.js');
  for (const opts of [{ authenticated: false }, { fail: true }]) {
    const { f, calls } = fakeFetch(opts);
    const dz = createDeezer({ fetch: f });
    assert.equal(await dz.connected(), false);
    assert.equal(await dz.mine(), null);
    assert.deepEqual(await dz.mix(1606, 123), []);
    assert.equal(calls.filter((c) => c.url === '/api/pipe').length, 0);
    assert.equal(calls.filter((c) => c.url === '/api/session').length, 1, 'session demandée une seule fois');
  }
});

test('API Deezer : connecté, favoris et mix en lecture seule avec le jeton CSRF, mix gardé en mémoire', async () => {
  const { createDeezer, MINE_QUERY, ARTIST_MIX_QUERY, TRACK_MIX_QUERY } = await import('../public/map/deezer.js');
  for (const q of [MINE_QUERY, ARTIST_MIX_QUERY, TRACK_MIX_QUERY]) assert.match(q, /^query /, 'jamais de mutation');
  const { f, calls } = fakeFetch({
    authenticated: true,
    mine: { me: { userFavorites: { artists: { edges: [{ node: { id: '27' } }] } }, charts: { artists: { edges: [] } } } },
    mix: { 'artist:1606': [1606, 4917, 232], 'track:555': [13523] },
  });
  const dz = createDeezer({ fetch: f, mixLimit: 30 });
  assert.deepEqual((await dz.mine()).all, [27]);
  assert.deepEqual(await dz.mix(1606, 1), [4917, 232], 'l’artiste lui-même est retiré du mix');
  const pipe = calls.filter((c) => c.url === '/api/pipe');
  assert.ok(pipe.every((c) => c.init.method === 'POST' && c.init.headers['X-CSRF-Token'] === 'jeton'));
  assert.deepEqual(pipe[1].body.variables, { ids: ['1606'], limit: 30 }, 'ids GraphQL en chaînes');
  await dz.mix(1606, 1);
  assert.equal(calls.filter((c) => c.body?.query === ARTIST_MIX_QUERY).length, 1, 'second clic : depuis la mémoire');
  assert.ok(dz.cachedMix(1606));
  // artistMix vide : repli sur trackMix du titre phare
  assert.deepEqual(await dz.mix(7, 555), [13523]);
  assert.equal(calls.at(-1).body.query, TRACK_MIX_QUERY);
  // un mix vide n'est pas gardé : il sera redemandé
  assert.deepEqual(await dz.mix(8, 0), []);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(dz.cachedMix(8), undefined);
});

// ---------- passe 3 : apparition de la galaxie et caméra du trajet ----------

test('apparition : l’étoile d’abord, puis la galaxie ; B allume les continents l’un après l’autre ; fin sans masque', async () => {
  const { revealPhase, REVEAL, staggerAlpha, revealFloor, continentOrder } = await import('../public/map/core.js');
  assert.deepEqual(revealPhase(0), { star: 0, t: 0 });
  assert.equal(revealPhase(REVEAL.star).t, 0, 'pendant l’étoile seule, rien de la galaxie');
  assert.equal(revealPhase(REVEAL.star).star, 1);
  assert.ok(near(revealPhase(REVEAL.star + REVEAL.galaxy / 2).t, 0.5));
  assert.equal(revealPhase(REVEAL.star + REVEAL.galaxy + 50).t, 1);
  // B : le premier continent s'allume avant le dernier, tous sont allumés à la fin
  assert.ok(staggerAlpha(0, 10, 0.2) > staggerAlpha(9, 10, 0.2));
  assert.equal(staggerAlpha(9, 10, 0.2), 0);
  for (let k = 0; k < 10; k++) assert.ok(near(staggerAlpha(k, 10, 0.95), 1, 1e-9), `continent ${k}`);
  assert.equal(revealFloor(0.5), 0); assert.equal(revealFloor(1), 1);
  const order = continentOrder([{ x: 100, y: 0 }, { x: 5, y: 0 }, { x: -40, y: 0 }], 0, 0);
  assert.deepEqual(order, [1, 2, 0]);
});

test('caméra du trajet : la tête suit la spline, les plongées choisissent départ, milieu et arrivée', async () => {
  const { pointAt, diveStops } = await import('../public/map/core.js');
  const pts = [[0, 0], [10, 0], [10, 10]], cum = pathLengths(pts);
  assert.deepEqual(pointAt(pts, cum, 0), [0, 0]);
  assert.deepEqual(pointAt(pts, cum, 0.25), [5, 0]);
  assert.deepEqual(pointAt(pts, cum, 0.75), [10, 5]);
  assert.deepEqual(pointAt(pts, cum, 1), [10, 10]);
  assert.deepEqual(diveStops([4, 5, 6, 7, 8, 9, 10]), [4, 7, 10]);
  assert.deepEqual(diveStops([4, 5]), [4, 5]);
  assert.deepEqual(diveStops([4, 5, 6, 7], [7, 99, 4]), [7, 4], 'escales demandées, dans l’ordre, absentes ignorées');
});

test('page d’essai : le voyage figé ne porte que des ids d’artistes', async () => {
  const { readFileSync } = await import('node:fs');
  const trip = JSON.parse(readFileSync(new URL('../public/map/essai-trajet.json', import.meta.url), 'utf8'));
  assert.equal(trip.star.artistId, 286253401);
  assert.equal(trip.artistIds.at(-1), 286253401);
  assert.ok(trip.artistIds.length >= 3 && trip.artistIds.every((id) => Number.isSafeInteger(id)));
  for (const s of trip.stops) assert.ok(trip.artistIds.includes(s.artistId));
  assert.ok(!/"[xy]"\s*:/.test(JSON.stringify(trip)), 'aucune coordonnée figée');
});

test('story : la ligne de titre vient du titre donné, sinon des genres du trajet, sinon de l’étoile', async () => {
  const { storyTitle } = await import('../public/map/core.js');
  assert.equal(storyTitle({ title: 'Mon voyage : Paris → São Paulo', from: 'Rap', to: 'Latino' }), 'Mon voyage : Paris → São Paulo');
  assert.equal(storyTitle({ from: 'Rap', to: 'Latino' }), 'Mon voyage : Rap → Latino');
  assert.equal(storyTitle({ from: 'Jazz', to: 'Jazz' }), 'Mon voyage en Jazz');
  assert.equal(storyTitle({ artist: 'MC Menor JP' }), 'Mon son du moment : MC Menor JP');
  assert.equal(storyTitle({}), 'Ma galaxie musicale');
});

test('story : le titre tient sur deux lignes au plus, la dernière finie par « … »', async () => {
  const { wrapText } = await import('../public/map/core.js');
  const m = (t) => t.length * 10;
  assert.deepEqual(wrapText(m, 'Mon voyage : Rap → Latino', 1000), ['Mon voyage : Rap → Latino']);
  assert.deepEqual(wrapText(m, 'aaaa bbbb cccc', 90), ['aaaa bbbb', 'cccc']);
  const out = wrapText(m, 'aaaa bbbb cccc dddd eeee', 90, 2);
  assert.equal(out.length, 2);
  assert.ok(out[1].endsWith('…') && m(out[1]) <= 90);
});

test('galaxie personnelle : arbre couvrant, sommets regroupés, titres, part explorée', async () => {
  const { spanningTree, buildPerso, persoTitle, exploredShare, persoKind } = await import('../public/map/perso.js');
  const { likedArtists } = await import('../scripts/map/build-perso.mjs');
  const nodes = [{ x: 0, y: 0, g: 0 }, { x: 10, y: 0, g: 0 }, { x: 0, y: 10, g: 1 }, { x: 500, y: 500, g: 1 }];
  const tree = spanningTree(nodes, [0, 1, 2, 3]);
  assert.equal(tree.length, 3);
  assert.deepEqual(tree.slice(0, 2).map((e) => e.sort().join('-')).sort(), ['0-1', '0-2']);
  const data = {
    nodes, byId: new Map([[11, 0], [12, 1], [13, 2], [14, 3]]), genres: ['Rap', 'Jazz'],
    bounds: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 },
    districts: [{ name: 'Rap', x: 0, y: 0 }, { name: 'Rap français', x: 20, y: 0 }, { name: 'Jazz', x: 500, y: 500 }],
  };
  const M = buildPerso(data, [{ id: 11, w: 3 }, { id: 12 }, { id: 13 }, { id: 14, w: 2 }, { id: 99 }]);
  assert.equal(M.idxs.length, 4); // l'artiste absent de la carte est ignoré
  assert.deepEqual(M.peaks.map((p) => p.name), ['Rap', 'Jazz']); // « Rap français » se fond dans le sommet « Rap »
  assert.equal(persoTitle('A', M), 'Ta galaxie · 4 artistes · 2 quartiers');
  assert.equal(persoTitle('C', M), 'Mes montagnes : Rap · Jazz');
  assert.equal(persoTitle('B', M, 0.394), 'J’ai exploré 39 % de la galaxie');
  assert.equal(exploredShare(nodes, [[0, 0, 15]]), 0.75);
  assert.equal(persoKind('b'), 'B'); assert.equal(persoKind('Z'), null);
  const etat = { recherches: { a: { statut: 'trouve', artisteId: 1, artiste: 'X' }, b: { statut: 'trouve', artisteId: 1, artiste: 'X' }, c: { statut: 'trouve', artisteId: 2, artiste: 'Refus' }, d: { statut: 'douteux', artisteId: 3, artiste: 'Y' } }, suivis: { 1: true } };
  assert.deepEqual(likedArtists(etat, { negatifs: [{ artiste: 'refus' }] }), [{ id: 1, n: 'X', w: 3 }]);
});

test('galaxie personnelle : D (constellation en relief) et format de la boucle vidéo de la story', async () => {
  const { isRelief, persoTitle, persoKind } = await import('../public/map/perso.js');
  assert.equal(persoKind('d'), 'D');
  const { covering } = await import('../public/map/perso.js');
  assert.equal(persoKind('e'), 'E'); assert.equal(persoKind('h'), 'H');
  assert.ok(covering({ kind: 'D' }) && covering({ kind: 'E', mod: { covers: true } }) && !covering({ kind: 'A' }) && !covering(null));
  assert.ok(isRelief('C') && isRelief('D') && !isRelief('A') && !isRelief('B'));
  assert.equal(persoTitle('D', { idxs: [1, 2, 3], districts: [], peaks: [] }), 'Mes 3 artistes en relief');
  const { loopFormat } = await import('../public/map/core.js');
  assert.deepEqual(loopFormat((t) => t === 'video/webm'), { mime: 'video/webm', ext: 'webm' });
  assert.deepEqual(loopFormat((t) => t.startsWith('video/mp4')), { mime: 'video/mp4;codecs=avc1', ext: 'mp4' });
  assert.equal(loopFormat(() => false), null);
});

function fauxSurvol({ joue = false, extrait = () => Promise.resolve({ preview: 'extrait.mp3' }) } = {}) {
  const el = { paused: true, src: '', volume: 1, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } };
  const ecoute = new Map();
  const dz = { joue, isPlaying() { return this.joue; }, on(e, fn) { ecoute.set(e, fn); return () => ecoute.delete(e); } };
  return { el, dz, ecoute, deps: { voice: { el, fadeTo: (v) => { el.volume = v; } }, getPreview: extrait, dz } };
}

test('survol : aucun aperçu pendant une lecture (lecteur du socle ou extrait de la carte)', async () => {
  const { createHoverPreview } = await import('../public/map/survol.js');
  const a = fauxSurvol({ joue: true });
  await createHoverPreview(a.deps).play(1);
  assert.deepEqual([a.el.paused, a.el.src], [true, '']);
  const b = fauxSurvol();
  await createHoverPreview({ ...b.deps, busy: () => true }).play(1);
  assert.deepEqual([b.el.paused, b.el.src], [true, '']);
});

test('survol : l’aperçu s’arrête net quand la souris quitte l’étoile et quand une lecture démarre', async () => {
  const { createHoverPreview } = await import('../public/map/survol.js');
  const f = fauxSurvol(), survol = createHoverPreview(f.deps);
  await survol.play(1);
  assert.equal(f.el.paused, false);
  survol.stop();
  assert.equal(f.el.paused, true);
  for (const evenement of ['track', 'play']) {
    await survol.play(1);
    assert.equal(f.el.paused, false);
    f.ecoute.get(evenement)();
    assert.equal(f.el.paused, true, evenement);
  }
  survol.destroy();
  assert.equal(f.ecoute.size, 0);
});

test('survol : un extrait arrivé après le départ de la souris ou le début d’une lecture reste muet', async () => {
  const { createHoverPreview } = await import('../public/map/survol.js');
  for (const apres of [(s) => s.stop(), (s, f) => { f.dz.joue = true; }]) {
    let livre;
    const f = fauxSurvol({ extrait: () => new Promise((r) => { livre = r; }) }), survol = createHoverPreview(f.deps);
    const enCours = survol.play(1);
    apres(survol, f);
    livre({ preview: 'extrait.mp3' });
    await enCours;
    assert.deepEqual([f.el.paused, f.el.src], [true, '']);
  }
});

// Faux lecteur du socle : comme le vrai, dz.play et dz.resume annoncent « track » pendant l'appel.
function fauxClic({ socle = true } = {}) {
  const el = { paused: true, src: '', volume: 1, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } };
  const ecoute = new Map();
  const dire = (e) => ecoute.get(e)?.();
  const dz = {
    titre: null, joue: false, journal: [],
    current() { return this.titre && { id: this.titre }; },
    isPlaying() { return this.joue; },
    play(t) { this.journal.push(`play ${t.id}`); this.titre = t.id; dire('track'); this.joue = true; dire('play'); },
    pause() { this.journal.push('pause'); this.joue = false; dire('pause'); },
    resume() { this.journal.push('resume'); dire('track'); this.joue = true; dire('play'); },
    on(e, fn) { ecoute.set(e, fn); return () => ecoute.delete(e); },
  };
  const vu = [];
  const deps = {
    voice: { el, fadeTo: (v) => { el.volume = v; } }, getPreview: async () => ({ preview: 'extrait.mp3' }), dz,
    getTrack: socle ? async (tid) => ({ id: tid }) : undefined, onChange: (s) => vu.push(s),
  };
  return { el, dz, deps, vu, ecoute };
}

test('clic : le même clic met en pause puis relance par dz, et couper ne laisse rien', async () => {
  const { createClickSound } = await import('../public/map/ecoute.js');
  const f = fauxClic(), clic = createClickSound(f.deps);
  await clic.click(0, 7);
  assert.equal(clic.sound.paused, false);
  clic.click(0, 7);
  assert.deepEqual([clic.sound.paused, f.dz.joue], [true, false]);
  clic.click(0, 7);
  assert.deepEqual([clic.sound.paused, f.dz.joue], [false, true]);
  clic.stop();
  assert.equal(clic.sound, null);
  assert.deepEqual(f.dz.journal, ['play 7', 'pause', 'resume', 'pause']);
  assert.equal(f.el.src, '', 'aucun élément audio à part');
  clic.destroy();
  assert.equal(f.ecoute.size, 0);
});

test('clic : un titre qui tarde plus de 1,5 s (quota au pitch) laisse jouer l’extrait, et sa réponse tardive est ignorée', async () => {
  const { createClickSound } = await import('../public/map/ecoute.js');
  const f = fauxClic();
  f.deps.getTrack = (tid) => new Promise((ok) => setTimeout(() => ok({ id: tid }), 2500));
  const clic = createClickSound(f.deps);
  const t0 = Date.now(); await clic.click(0, 7);
  assert.ok(Date.now() - t0 < 2200, `extrait après ${Date.now() - t0} ms`);
  assert.equal(clic.sound.mode, 'extrait'); assert.equal(f.el.src, 'extrait.mp3');
  await new Promise((ok) => setTimeout(ok, 1100));
  assert.deepEqual(f.dz.journal, [], 'le lecteur du socle ne part pas par-dessus');
  clic.destroy();
});

test('clic : une playlist lancée ailleurs n’est jamais coupée', async () => {
  const { createClickSound } = await import('../public/map/ecoute.js');
  const f = fauxClic(), clic = createClickSound(f.deps);
  await clic.click(0, 7);
  f.dz.play({ id: 99 }); // le voyage prend la main
  assert.equal(clic.sound, null);
  clic.stop(); clic.destroy();
  assert.deepEqual([f.dz.joue, f.dz.journal.includes('pause')], [true, false]);
  // clic sur l'étoile du titre que la playlist est en train de jouer : il reste à la playlist
  const g = fauxClic(), autre = createClickSound(g.deps);
  g.dz.play({ id: 7 });
  await autre.click(0, 7);
  autre.destroy();
  assert.deepEqual(g.dz.journal, ['play 7']);
});

test('clic : couper pendant le chargement annule la lecture ; changer de page coupe le son', async () => {
  const { createClickSound } = await import('../public/map/ecoute.js');
  const f = fauxClic(), clic = createClickSound(f.deps);
  const enCours = clic.click(0, 7);
  clic.stop();
  await enCours;
  assert.deepEqual(f.dz.journal, []);
  await clic.click(0, 7);
  clic.destroy();
  assert.equal(f.dz.joue, false);
});

test('clic sans lecteur du socle pour la carte (voyage) : extrait coupable, jamais par-dessus la playlist', async () => {
  const { createClickSound } = await import('../public/map/ecoute.js');
  const f = fauxClic({ socle: false }), clic = createClickSound(f.deps);
  await clic.click(0, 7);
  assert.equal(f.el.paused, false);
  clic.click(0, 7);
  assert.equal(f.el.paused, true);
  clic.click(0, 7);
  assert.equal(f.el.paused, false);
  f.dz.play({ id: 99 });
  assert.deepEqual([f.el.paused, clic.sound], [true, null]);
  await clic.click(1, 8);
  assert.deepEqual([f.el.paused, clic.sound, f.dz.joue], [true, null, true]);
  assert.deepEqual(f.dz.journal, ['play 99']);
});

// ---------- tracé du voyage : avance à l'horloge ----------

test('tracé du voyage : avance adoucie, monotone, de 0 à 1', () => {
  assert.equal(routeEase(0), 0);
  assert.equal(routeEase(1), 1);
  assert.ok(Math.abs(routeEase(0.5) - 0.5) < 1e-9);
  let prev = 0;
  for (let i = 1; i <= 1000; i++) { const y = routeEase(i / 1000); assert.ok(y >= prev); prev = y; }
  // départ et arrivée plus lents que le milieu
  assert.ok(routeEase(0.03) < 0.03 && 1 - routeEase(0.97) < 0.03);
});

test('tracé du voyage : routeProgress se lit à l\'horloge, sans aucune image rendue', () => {
  // route.progress reste à 0 : la boucle d'images n'a jamais tourné (onglet en arrière-plan, navigateur sans écran)
  const route = { start: 1000, dur: 11000, progress: 0 };
  assert.equal(routeProgressAt(route, 1000), 0);
  assert.ok(Math.abs(routeProgressAt(route, 6500) - 0.5) < 1e-9);
  assert.equal(routeProgressAt(route, 12000), null); // fini à l'heure prévue
  assert.equal(routeProgressAt(route, 99999), null);
  assert.equal(routeProgressAt(null, 5000), null);
  assert.equal(routeProgressAt({ start: 0, dur: 500, progress: 1 }, 100), null); // trait posé sans animation
});

test('marges de la carte : la zone libre, son centre, et la caméra bornée sur elle', () => {
  const ins = { top: 0, right: 374, bottom: 0, left: 0 };
  assert.deepEqual(insetBox(1000, 600, ins), { dx: -187, dy: 0, w: 626, h: 600 });
  assert.deepEqual(insetBox(1000, 600, null), { dx: 0, dy: 0, w: 1000, h: 600 });
  // le point (100, 50) au centre de la zone libre : écran x = 313 = 1000 / 2 - 187
  const c = centerIn(100, 50, 2, 1000, 600, ins);
  assert.deepEqual(toScreen(c, 1000, 600, 100, 50).map(Math.round), [313, 300]);
  // sans marges, clampCamera ne change pas ; avec des marges, il borne le centre de la zone libre
  const b = { minX: -100, minY: -100, maxX: 100, maxY: 100 }, lim = { min: 0.1, max: 10 };
  assert.deepEqual(clampCamera({ x: 0, y: 0, z: 1 }, b, lim, 1000, 600), clampCamera({ x: 0, y: 0, z: 1 }, b, lim, 1000, 600, null));
  const far = clampCamera({ x: 5000, y: 0, z: 1 }, b, lim, 1000, 600, ins), v = far.x + insetBox(1000, 600, ins).dx / far.z;
  assert.ok(Math.abs(v - (100 + 626 / 6)) < 1e-9);
});

test('Ma galaxie : les noms de la constellation ne se chevauchent pas, et leurs boîtes servent aux noms de genre', async () => {
  const { persoLabels } = await import('../public/map/perso.js');
  const N = [{ n: 'Miles Davis', x: 0, y: 0 }, { n: 'Coltrane', x: 2, y: 3 }, { n: 'Booba', x: 0, y: 100 }];
  const M = { idxs: [0, 1, 2] };
  const c = { measureText: (s) => ({ width: s.length * 7 }) };
  const L = persoLabels(c, M, N, (i) => [N[i].x, N[i].y], 1000);
  // Coltrane, collé à Miles Davis, est sauté ; Booba, loin, garde son nom
  assert.deepEqual(L.map((l) => l.i), [0, 2]);
  assert.deepEqual(L[0].bx, [8, -9, 12 + 11 * 7, 9]);
  assert.equal(L[0].x, 10);
});

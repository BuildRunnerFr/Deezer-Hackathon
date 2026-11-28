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
  nearestNeighbourOrder, prepareData, popularity, FrameStats, LRU, COVER_CAP,
} from '../public/map/core.js';

// ---------- outils ----------

function dataFixture(t) {
  const top = mkdtempSync(join(tmpdir(), 'carte-'));
  const dir = join(top, 'map');
  mkdirSync(join(dir, 'covers'), { recursive: true });
  mkdirSync(join(dir, 'cache'), { recursive: true });
  writeFileSync(join(dir, 'map.json'), JSON.stringify({ nodes: [] }));
  writeFileSync(join(dir, 'covers', '123.jpg'), Buffer.from([0xff, 0xd8, 0xff]));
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
function raw(port, path, { method = 'GET', host = 'localhost:3000' } = {}) {
  return new Promise((resolve, reject) => {
    const q = request({ host: '127.0.0.1', port, path, method, headers: { Host: host } }, (res) => {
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
  const port = await routesServer(t, { dataDir: dataFixture(t), transport: async () => ({ status: 500, data: {} }) });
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

// Banc de mesure et parcours de vérification de la carte, dans Chromium headless (Playwright).
//   node scripts/map/bench.mjs           mesure le temps d'une image à l'échelle d'un quartier (1920×1080 DPR 1, 1440×900 DPR 2)
//   node scripts/map/bench.mjs --check   joue le parcours (glisser, molette, survol, clic, flyTo, showRoute ×2, setMine ×2,
//                                        snapshot) et garde des captures dans captures/carte/ à la racine du dépôt
// Le serveur est lancé ici sur un port libre, sauf si BASE_URL est donné (par exemple BASE_URL=http://localhost:3107).
// Playwright n'est pas une dépendance du projet : on le cherche sur la machine (PLAYWRIGHT_DIR = un dossier node_modules
// qui le contient), et le binaire de Chromium vient de PLAYWRIGHT_CHROMIUM_PATH s'il est défini.
// Attention : Chromium headless dessine sans carte graphique, les temps sont donc pessimistes par rapport à un portable.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { districtZoom } from '../../public/map/core.js';
import { startServer } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');

async function loadPlaywright() {
  try { return await import('playwright'); } catch {}
  const home = homedir();
  const dirs = [process.env.PLAYWRIGHT_DIR, join(repo, 'node_modules'), join(repo, 'track1/node_modules')];
  const npx = join(home, '.npm/_npx');
  if (existsSync(npx)) for (const d of readdirSync(npx)) dirs.push(join(npx, d, 'node_modules'));
  for (const dir of dirs.filter(Boolean)) {
    if (!existsSync(join(dir, 'playwright'))) continue;
    try { return createRequire(join(dir, 'noop.js'))('playwright'); } catch {}
  }
  throw new Error('Playwright introuvable : indique PLAYWRIGHT_DIR=<dossier node_modules qui contient playwright>.');
}

/** Zone la plus dense en pochettes et son artiste le plus suivi. */
function densest(data) {
  const cell = 140, counts = new Map();
  for (const n of data.nodes) { if (!n.c) continue; const k = `${Math.floor(n.x / cell)},${Math.floor(n.y / cell)}`; counts.set(k, (counts.get(k) || 0) + 1); }
  const [best] = [...counts].sort((a, b) => b[1] - a[1])[0];
  const [cx, cy] = best.split(',').map(Number);
  const inside = data.nodes.filter((n) => n.c && Math.floor(n.x / cell) === cx && Math.floor(n.y / cell) === cy).sort((a, b) => b.f - a.f);
  const xs = inside.map((n) => n.x), ys = inside.map((n) => n.y);
  return { x: xs.reduce((s, v) => s + v, 0) / xs.length, y: ys.reduce((s, v) => s + v, 0) / ys.length, artist: inside[0], count: inside.length };
}

// Trajet du fil rouge (Paris → drill UK → Brésil) : ids pris dans la carte par nom, sinon des têtes de genres.
function routeIds(data, names, genres) {
  const ids = names.map((nm) => data.nodes.find((n) => n.n.toLowerCase() === nm.toLowerCase())).filter(Boolean).map((n) => n.id);
  if (ids.length >= 3) return ids;
  return genres.map((g) => data.nodes.filter((n) => data.genres[n.g] === g).sort((a, b) => b.f - a.f)[0]?.id).filter(Boolean);
}
const ROUTE_A = (data) => routeIds(data, ['Aya Nakamura', 'Stromae', 'Central Cee', 'Stormzy', 'Seu Jorge', 'MC Menor JP'], ['Rap', 'Electro', 'Latino', 'Jazz']);
const ROUTE_B = (data) => routeIds(data, ['Orelsan', 'Skepta', 'Headie One', 'Jorge Ben Jor', 'Zeca Pagodinho'], ['Rap', 'Soul & Funk', 'Rock', 'Latino']);

const TRIP = JSON.parse(readFileSync(join(here, '..', '..', 'public', 'map', 'essai-trajet.json'), 'utf8')).artistIds;

async function openMap(browser, base, viewport, dpr, setup) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  if (setup) await setup(page);
  await page.goto(`${base}/map/`);
  const ok = await page.evaluate(() => window.map.ready);
  if (!ok) throw new Error('la carte ne se charge pas');
  await page.evaluate(() => window.map.whenIdle(15000));
  return { context, page, errors };
}

async function bench(browser, base, data) {
  const spot = densest(data);
  console.log(`Zone dense : autour de ${spot.artist.n} (${spot.count} pochettes possibles dans 140 × 140 unités)`);
  const f = (r) => `moyenne ${r.avgMs.toFixed(2)} ms, p95 ${r.p95Ms.toFixed(2)} ms`;
  const layers = (r) => Object.entries(r.layersMs || {}).map(([k, v]) => `${k} ${v}`).join(', ');
  for (const [w, h, dpr] of [[1920, 1080, 1], [1440, 900, 2]]) {
    const { context, page } = await openMap(browser, base, { width: w, height: h }, dpr);
    // toutes les vignettes chargées, pour mesurer le pire cas (le plus de petites pochettes)
    await page.evaluate(() => window.map.whenIdle(60000, { background: true }));
    const overview = await page.evaluate(() => window.map.benchmark({ frames: 60, mode: 'full' }));
    const overviewDrag = await page.evaluate(() => window.map.benchmark({ frames: 120, mode: 'full', motion: true }));
    const z = districtZoom(w, h);
    await page.evaluate(({ x, y, z }) => { window.map.setCamera({ x, y, z }); return window.map.whenIdle(20000); }, { x: spot.x, y: spot.y, z });
    const full = await page.evaluate(() => window.map.benchmark({ frames: 120, mode: 'full' }));
    const flat = await page.evaluate(() => window.map.benchmark({ frames: 120, mode: 'full', deep: false }));
    const overlay = await page.evaluate(() => window.map.benchmark({ frames: 120, mode: 'overlay' }));
    // vue d'un trajet : le vrai voyage du fil rouge (Paris → drill UK → MC Menor JP), cadré en entier
    await page.evaluate(async (ids) => { await window.map.showRoute(ids, { fit: true, animate: false }); return window.map.whenIdle(20000); }, TRIP);
    const route = await page.evaluate(() => window.map.benchmark({ frames: 120, mode: 'full' }));
    const routeFlat = await page.evaluate(() => window.map.benchmark({ frames: 120, mode: 'full', deep: false }));
    const zr = (await page.evaluate(() => window.map.camera())).z;
    console.log(`\n${w}×${h} DPR ${dpr} (Chromium headless, sans GPU)`);
    console.log(`  vue d'ensemble, image complète (60) : ${f(overview)}, ${overview.covers} + ${overview.small} petites pochettes, rendu à DPR ${overview.dpr}`);
    console.log(`  vue d'ensemble pendant un glisser (120) : ${f(overviewDrag)}`);
    console.log(`  quartier z=${z.toFixed(2)}, image complète (120) : ${f(full)}, ${full.covers} pochettes (plafond ${full.cap}) + ${full.small} petites`);
    console.log(`  quartier sans ciel en profondeur ni vignettage (120) : ${f(flat)}`);
    console.log(`  quartier, passe animée seule (120) : ${f(overlay)}`);
    console.log(`  quartier, par couche (ms) : ${layers(full)}`);
    console.log(`  vue d'un trajet z=${zr.toFixed(2)}, image complète (120) : ${f(route)}, ${route.covers} pochettes + ${route.small} petites`);
    console.log(`  vue d'un trajet sans ciel en profondeur ni vignettage (120) : ${f(routeFlat)}`);
    console.log(`  vue d'un trajet, par couche (ms) : ${layers(route)}`);
    await context.close();
  }
}

async function check(browser, base, data) {
  const out = join(repo, 'captures', 'carte');
  mkdirSync(out, { recursive: true });
  const { context, page, errors } = await openMap(browser, base, { width: 1440, height: 900 }, 1);
  const step = (s) => console.log(`✓ ${s}`);
  const shot = async (p, name) => { await p.screenshot({ path: join(out, name) }); console.log(`  capture ${join('captures/carte', name)}`); };
  await shot(page, '1-ensemble.png');
  const cam = () => page.evaluate(() => window.map.camera());
  const screenOf = (id) => page.evaluate((id) => { const a = window.map.artist(id), c = window.map.camera(); return { sx: c.width / 2 + (a.x - c.x) * c.z, sy: c.height / 2 + (a.y - c.y) * c.z }; }, id);

  // glisser
  const c0 = await cam();
  await page.mouse.move(700, 450); await page.mouse.down(); await page.mouse.move(900, 530, { steps: 12 }); await page.mouse.up();
  const c1 = await cam();
  if (Math.abs(c1.x - c0.x) < 1) throw new Error('le glisser ne déplace pas la caméra');
  step(`glisser : centre ${c0.x.toFixed(0)},${c0.y.toFixed(0)} → ${c1.x.toFixed(0)},${c1.y.toFixed(0)}`);

  // molette
  await page.mouse.move(720, 450);
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -240); await page.waitForTimeout(60); }
  await page.waitForTimeout(700);
  const c2 = await cam();
  if (!(c2.z > c1.z * 1.5)) throw new Error('la molette ne zoome pas');
  step(`molette : zoom ${c1.z.toFixed(2)} → ${c2.z.toFixed(2)}`);

  // pincement à deux doigts (événements tactiles synthétiques)
  const z0 = (await cam()).z;
  await page.evaluate(() => {
    const cv = document.querySelector('#map canvas[data-map]');
    const ev = (type, id, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, isPrimary: id === 11 }));
    ev('pointerdown', 11, 680, 450); ev('pointerdown', 12, 760, 450);
    for (let k = 1; k <= 10; k++) { ev('pointermove', 11, 680 - k * 8, 450); ev('pointermove', 12, 760 + k * 8, 450); }
    ev('pointerup', 11, 600, 450); ev('pointerup', 12, 840, 450);
  });
  const z1 = (await cam()).z;
  if (!(z1 > z0 * 1.5)) throw new Error(`le pincement ne zoome pas (${z0} → ${z1})`);
  step(`pincement : zoom ${z0.toFixed(2)} → ${z1.toFixed(2)}`);

  // mi-zoom : petites pochettes autour des grandes
  await page.evaluate(() => window.map.whenIdle(60000, { background: true }));
  await page.evaluate(() => { const c = window.map.camera(); window.map.setCamera({ x: c.x, y: c.y, z: 1.9 }); return window.map.whenIdle(15000); });
  const mid = await page.evaluate(() => window.map.stats());
  if (mid.small < 100) throw new Error(`trop peu de petites pochettes à mi-zoom : ${mid.small}`);
  step(`mi-zoom (z=1.9) : ${mid.covers} grandes pochettes + ${mid.small} petites`);
  await shot(page, '2-mi-zoom.png');

  // vol vers la zone dense
  const spot = densest(data);
  const t0 = Date.now();
  const arrived = await page.evaluate((id) => window.map.flyTo(id), spot.artist.id);
  if (!arrived) throw new Error('flyTo ne se résout pas à true');
  step(`flyTo(${spot.artist.id}) « ${spot.artist.n} » : arrivé en ${Date.now() - t0} ms`);
  await page.evaluate(() => window.map.whenIdle(15000));
  await shot(page, '3-quartier.png');

  // survol : extrait, puis voisins allumés après le délai
  const target = await screenOf(spot.artist.id);
  const previewReq = page.waitForRequest((r) => r.url().includes('/map/api/preview/'), { timeout: 4000 });
  const audioReq = page.waitForRequest((r) => /dzcdn\.net\/.+\.mp3/.test(r.url()), { timeout: 4000 }).catch(() => null);
  await page.mouse.move(target.sx - 30, target.sy - 30); await page.mouse.move(target.sx, target.sy, { steps: 4 });
  const req = await previewReq;
  step(`survol : ${new URL(req.url()).pathname} → ${(await req.response())?.status()}`);
  const audio = await audioReq;
  if (!audio) throw new Error('aucun extrait demandé au CDN après le survol');
  step(`survol : l'élément <audio> charge l'extrait ${new URL(audio.url()).hostname}`);
  await page.waitForTimeout(600);
  await shot(page, '4-survol-voisins.png');

  // clic : map:select, les voisins restent allumés quand la souris s'en va
  await page.evaluate(() => { window.__selects = []; window.addEventListener('map:select', (e) => window.__selects.push(e.detail)); });
  await page.mouse.click(target.sx, target.sy);
  const selects = await page.evaluate(() => window.__selects);
  if (!selects.length || selects[0].artistId !== spot.artist.id) throw new Error(`map:select absent ou faux : ${JSON.stringify(selects)}`);
  step(`clic : map:select ${JSON.stringify(selects[0])}`);
  await page.mouse.move(5, 5); await page.waitForTimeout(500);
  await page.evaluate(() => { const c = window.map.camera(); window.map.setCamera({ ...c, z: c.z * 0.7 }); return window.map.whenIdle(8000); });
  await page.waitForTimeout(300);
  await shot(page, '5-clic-voisins.png');
  // un clic dans le vide éteint les voisins
  await page.mouse.click(5, 895); await page.waitForTimeout(400);

  // trajet, deux fois (le premier reste en fantôme), à mi-zoom avec les petites pochettes
  const r1 = ROUTE_A(data), r2 = ROUTE_B(data);
  const ok1 = await page.evaluate((ids) => window.map.showRoute(ids, { fit: true }), r1);
  step(`showRoute(${JSON.stringify(r1)}, { fit: true }) → ${ok1}`);
  const ok2 = await page.evaluate((ids) => window.map.showRoute(ids, { ghost: true, fit: true }), r2);
  step(`showRoute(${JSON.stringify(r2)}, { ghost: true, fit: true }) → ${ok2}`);
  await page.evaluate(() => window.map.whenIdle(8000));
  await shot(page, '6-trajet-fantome.png');

  // constellation du profil (sans connexion : profil simulé), puis une seconde couche
  await page.evaluate(() => window.map.showRoute([]));
  const mine = await page.evaluate(() => window.map.loadMine());
  if (mine.source !== 'simulé' || mine.count < 20) throw new Error(`loadMine inattendu : ${JSON.stringify(mine)}`);
  step(`loadMine() sans connexion → ${JSON.stringify(mine)}`);
  await page.evaluate(() => window.map.setCamera({ ...window.map.camera(), z: 0.75 }));
  await page.waitForTimeout(900); await page.evaluate(() => window.map.whenIdle(8000)); await page.waitForTimeout(200);
  await shot(page, '7-constellation-loadMine.png');
  const mineB = data.nodes.filter((n) => data.genres[n.g] === 'Soul & Funk').sort((a, b) => b.f - a.f).slice(0, 10).map((n) => n.id);
  await page.evaluate((b) => window.map.setMine(b, '#96F9F3'), mineB);
  step(`setMine(${mineB.length} artistes, '#96F9F3') : seconde couche`);

  // snapshots au format story
  const grab = (frame) => page.evaluate(async (frame) => {
    const bmp = await window.map.snapshot({ width: 1080, height: 1920, frame });
    const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
    cv.getContext('2d').drawImage(bmp, 0, 0);
    return { w: bmp.width, h: bmp.height, kind: bmp.constructor.name, png: cv.toDataURL('image/png') };
  }, frame);
  const snap = await grab('view'), framed = await grab('content');
  writeFileSync(join(out, '8-snapshot-story.png'), Buffer.from(snap.png.split(',')[1], 'base64'));
  writeFileSync(join(out, '9-snapshot-story-cadree.png'), Buffer.from(framed.png.split(',')[1], 'base64'));
  if (snap.kind !== 'ImageBitmap' || snap.w !== 1080 || snap.h !== 1920) throw new Error(`snapshot inattendu : ${snap.kind} ${snap.w}×${snap.h}`);
  step(`snapshot({ width: 1080, height: 1920 }) → ${snap.kind} ${snap.w}×${snap.h} (et frame: 'content')`);
  console.log('  captures captures/carte/8-snapshot-story.png, captures/carte/9-snapshot-story-cadree.png');

  const unknown = await page.evaluate(() => window.map.flyTo(1, { duration: 10 }));
  step(`flyTo(artiste inconnu) → ${unknown}`);
  step(`stats() → ${JSON.stringify(await page.evaluate(() => window.map.stats()))}`);
  await page.evaluate(() => { window.map.setMine([]); window.map.setMine([], '#96F9F3'); });
  const destroyed = await page.evaluate(async () => {
    const { createMap } = await import('/map/map.js');
    const box = document.createElement('div'); box.style.width = '300px'; box.style.height = '200px'; document.body.append(box);
    const m = createMap(box); await m.ready; const had = box.querySelectorAll('canvas[data-map]').length;
    m.destroy(); const left = box.querySelectorAll('canvas').length; box.remove();
    return { had, left };
  });
  if (destroyed.had !== 1 || destroyed.left !== 0) throw new Error(`destroy : ${JSON.stringify(destroyed)}`);
  step('createMap dans un second conteneur puis destroy() : canvas retiré');
  const pipeCalls = await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.includes('/api/pipe')).length);
  if (pipeCalls) throw new Error(`${pipeCalls} appels à /api/pipe sans connexion`);
  step('sans connexion : aucun appel à /api/pipe');
  await context.close();

  // session Deezer connectée, simulée : /api/session et /api/pipe interceptés (rien ne part vers Deezer)
  const sent = [];
  const fav = data.nodes.filter((n) => ['Rap'].includes(data.genres[n.g])).sort((a, b) => b.f - a.f).slice(0, 12).map((n) => n.id);
  // mix factice vraisemblable : des artistes proches de l'artiste cliqué sur la carte, mais pas ses voisins directs
  const pick = data.nodes.find((n) => n.n === 'Seu Jorge') || densest(data).artist;
  const pi = data.nodes.indexOf(pick);
  const direct = new Set(data.links.filter(([a, b]) => a === pi || b === pi).flat());
  const mixArtists = data.nodes.map((n, k) => ({ n, k, d: Math.hypot(n.x - pick.x, n.y - pick.y) }))
    .filter((o) => !direct.has(o.k) && o.k !== pi).sort((a, b) => a.d - b.d).slice(4, 60).filter((_, k) => k % 5 === 0).map((o) => o.n.id);
  const conn = await openMap(browser, base, { width: 1440, height: 900 }, 1, async (p) => {
    await p.route('**/api/session', (r) => r.fulfill({ json: { authenticated: true, csrf: 'csrf-test' } }));
    await p.route('**/api/pipe', async (r) => {
      const body = r.request().postDataJSON();
      sent.push({ query: body.query, variables: body.variables, csrf: r.request().headers()['x-csrf-token'] });
      if (/^\s*mutation/i.test(body.query)) return r.fulfill({ status: 400, json: { error: 'mutation' } });
      if (body.query.includes('MapMine')) return r.fulfill({ json: { data: { me: { userFavorites: { artists: { edges: fav.map((id) => ({ node: { id: String(id), name: 'x' } })) } }, charts: { artists: { edges: [] } } } } } });
      return r.fulfill({ json: { data: { artistMix: { tracks: mixArtists.map((id, k) => ({ track: { id: String(1000 + k), contributors: { edges: [{ node: { id: String(id) } }] } } })) } } } });
    });
  });
  const cm = await conn.page.evaluate(() => window.map.loadMine());
  if (cm.source !== 'deezer' || cm.count !== fav.length) throw new Error(`loadMine connecté inattendu : ${JSON.stringify(cm)}`);
  step(`loadMine() connecté (session simulée) → ${JSON.stringify(cm)}`);
  await conn.page.evaluate(() => window.map.setMine([]));
  await conn.page.evaluate((id) => window.map.flyTo(id, { duration: 300 }), pick.id);
  await conn.page.evaluate(() => { const c = window.map.camera(); window.map.setCamera({ ...c, z: c.z * 0.8 }); return window.map.whenIdle(15000); });
  const pt = await conn.page.evaluate((id) => { const a = window.map.artist(id), c = window.map.camera(); return { sx: c.width / 2 + (a.x - c.x) * c.z, sy: c.height / 2 + (a.y - c.y) * c.z }; }, pick.id);
  await conn.page.mouse.click(pt.sx, pt.sy);
  await conn.page.waitForTimeout(400); await conn.page.mouse.move(5, 5); await conn.page.waitForTimeout(700);
  const mixCall = sent.find((s) => s.query.includes('MapArtistMix'));
  if (!mixCall || mixCall.variables.ids[0] !== String(pick.id) || mixCall.csrf !== 'csrf-test') throw new Error(`artistMix non appelé comme prévu : ${JSON.stringify(sent)}`);
  if (sent.some((s) => /mutation/i.test(s.query))) throw new Error('une mutation a été envoyée');
  step(`clic connecté : artistMix(${mixCall.variables.ids[0]}, limit ${mixCall.variables.limit}) avec X-CSRF-Token, aucune mutation (${sent.length} requêtes GraphQL)`);
  await shot(conn.page, '10-voisins-mix-deezer.png');
  await conn.page.mouse.click(pt.sx, pt.sy); await conn.page.waitForTimeout(200);
  const again = sent.filter((s) => s.query.includes('MapArtistMix')).length;
  step(`second clic sur le même artiste : ${again} appel artistMix au total (cache mémoire)`);
  errors.push(...conn.errors);
  await conn.context.close();

  errors.push(...(await essai(browser, base, out, step)));
  errors.push(...(await socle(browser, base, out, step)));
  errors.push(...(await ux(browser, base, out, step, data)));

  const real = errors.filter((e) => !/artiste 1 absent/.test(e));
  if (real.length) { console.log('Erreurs de console :\n' + real.join('\n')); process.exitCode = 1; }
  else step('aucune erreur dans la console (deux sessions)');
}

// Page d'essai /map/?essai=1 : carte noire, puis les six variantes jouées par les vrais boutons, une capture au milieu de chacune.
async function essai(browser, base, out, step) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/map/?essai=1`);
  await page.waitForSelector('[data-essai] button', { timeout: 20000 });
  const shot = async (name) => { await page.screenshot({ path: join(out, name) }); console.log(`  capture ${join('captures/carte', name)}`); };
  const hidden = await page.evaluate(() => window.map.hidden);
  const lit = await page.evaluate(() => { const cv = document.querySelector('#map canvas[data-map]'); const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const x = c.getContext('2d'); x.drawImage(cv, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4 * 97) if (d[i] + d[i + 1] + d[i + 2] > 90) n++; return n; });
  if (!hidden || lit > 0) throw new Error(`?essai=1 devrait démarrer noir (hidden ${hidden}, ${lit} pixels clairs)`);
  step('/map/?essai=1 : carte noire au départ, boutons posés');
  await shot('essai-0-noir.png');
  const plain = await context.newPage();
  await plain.goto(`${base}/map/`); await plain.evaluate(() => window.map.ready);
  if (await plain.$('[data-essai]')) throw new Error('les boutons d’essai apparaissent sans ?essai=1');
  await plain.close();
  step('/map/ sans ?essai=1 : aucun bouton');
  const play = async (label, shots) => {
    const t0 = Date.now();
    await page.getByRole('button', { name: label, exact: true }).click();
    for (const [ms, name] of shots) { const left = ms - (Date.now() - t0); if (left > 0) await page.waitForTimeout(left); await shot(name); }
    const ok = await page.evaluate(() => Promise.race([window.__essaiRun, new Promise((r) => setTimeout(() => r('délai'), 40000))]));
    if (ok !== true) throw new Error(`${label} ne se termine pas (${ok})`);
    step(`${label} : terminé en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  };
  await play('Apparition A', [[500, 'essai-apparition-A-0-etoile.png'], [2100, 'essai-apparition-A-1-milieu.png']]);
  await shot('essai-apparition-A-2-fin.png');
  await play('Apparition B', [[2000, 'essai-apparition-B-1-milieu.png'], [2800, 'essai-apparition-B-2-milieu.png']]);
  await play('Apparition C', [[1800, 'essai-apparition-C-1-milieu.png'], [2700, 'essai-apparition-C-2-milieu.png']]);
  await play('Trajet A', [[2600, 'essai-trajet-A-milieu.png']]);
  await play('Trajet B', [[2600, 'essai-trajet-B-1-milieu.png'], [4200, 'essai-trajet-B-2-milieu.png']]);
  await play('Trajet C', [[3000, 'essai-trajet-C-1-large.png'], [6200, 'essai-trajet-C-2-plongee.png']]);
  await page.getByRole('button', { name: 'Recommencer', exact: true }).click();
  if (!(await page.evaluate(() => window.map.hidden))) throw new Error('Recommencer ne remet pas la carte au noir');
  step('Recommencer : carte noire');
  await context.close();
  return errors;
}

// Dans la réplique Deezer (socle #10) : #/galaxie, clic sur une étoile → le lecteur du bas joue le titre,
// extrait de survol → la musique baisse, ouverture par ?reveal=286253401, page d'essai ?essai=1.
async function socle(browser, base, out, step) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const errors = [], otherLots = new Set();
  let otherFails = 0;
  const open = async (hash) => {
    const page = await context.newPage();
    // le socle cherche aussi les modules des autres lots (/voice/socle.js…) : leur absence n'est pas une erreur de la carte
    page.on('response', (r) => { const m = /\/([a-z0-9-]+)\/socle\.js$/.exec(new URL(r.url()).pathname); if (r.status() >= 400 && m && m[1] !== 'map') { otherFails++; otherLots.add(m[1]); } });
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${base}/socle/${hash}`);
    await page.waitForFunction(() => window.map && typeof window.map.flyTo === 'function', null, { timeout: 20000 });
    if (!(await page.evaluate(() => window.map.ready))) throw new Error(`socle ${hash} : la carte ne se charge pas`);
    return page;
  };
  const shot = async (page, name) => { await page.screenshot({ path: join(out, name) }); console.log(`  capture ${join('captures/carte', name)}`); };
  const screenOf = (page, id) => page.evaluate((id) => {
    const a = window.map.artist(id), c = window.map.camera(), r = window.map.canvas.getBoundingClientRect();
    return { x: r.left + c.width / 2 + (a.x - c.x) * c.z, y: r.top + c.height / 2 + (a.y - c.y) * c.z, title: a.title, name: a.name };
  }, id);

  const page = await open('#/galaxie');
  const box = await page.evaluate(() => { const r = document.getElementById('lot-root').getBoundingClientRect(); const m = document.getElementById('main'); return { top: r.top, height: r.height, scroll: m.scrollHeight - m.clientHeight, hidden: window.map.hidden }; });
  if (box.hidden || box.scroll > 2 || box.height < 600) throw new Error(`socle #/galaxie : ${JSON.stringify(box)}`);
  step(`socle #/galaxie : carte montée sous la barre du haut (${Math.round(box.height)} px de haut, pas de défilement)`);
  // check() vaut aussi true pour une famille inconnue : on vérifie en plus qu'une face « Deezer Condensed » 800 est chargée
  const fontsOk = await page.evaluate(() => ({
    condensed: document.fonts.check('800 40px "Deezer Condensed"'), normal: document.fonts.check('500 15px "Deezer Normal"'),
    loaded: [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Deezer Condensed' && String(f.weight) === '800' && f.status === 'loaded'),
  }));
  if (!fontsOk.condensed || !fontsOk.normal || !fontsOk.loaded) throw new Error(`socle #/galaxie : polices du kit absentes ${JSON.stringify(fontsOk)}`);
  step('socle #/galaxie : document.fonts.check(\'800 40px "Deezer Condensed"\') → true (et « Deezer Normal »)');
  await page.evaluate(() => window.map.whenIdle(15000));
  await shot(page, 'socle-1-galaxie.png');

  // clic sur une étoile : le vrai lecteur du bas affiche le titre
  const id = 8909272; // Aya Nakamura
  await page.evaluate((id) => window.map.flyTo(id, { duration: 400 }), id);
  await page.evaluate(() => window.map.whenIdle(15000));
  const a = await screenOf(page, id);
  await page.mouse.click(a.x, a.y);
  await page.waitForFunction((t) => document.getElementById('pl-title')?.textContent.trim() === t, a.title, { timeout: 15000 });
  const shown = await page.evaluate(() => ({ title: document.getElementById('pl-title').textContent.trim(), artist: document.getElementById('pl-artist').textContent.trim(), playing: window.dz.isPlaying() }));
  step(`socle, clic sur ${a.name} : lecteur du bas « ${shown.title} » de ${shown.artist} (en lecture : ${shown.playing})`);
  await page.waitForTimeout(600);
  await page.mouse.move(5, 300);
  await shot(page, 'socle-2-lecture.png');

  // extrait de survol sur un autre artiste : la musique du lecteur baisse, puis remonte
  const nb = await page.evaluate(async (id) => {
    const res = await fetch('/map/data/map.json'); const d = await res.json();
    const me = d.nodes.find((n) => n.id === id);
    return d.nodes.filter((n) => n.id !== id && n.tid && n.c).sort((p, q) => Math.hypot(p.x - me.x, p.y - me.y) - Math.hypot(q.x - me.x, q.y - me.y)).slice(0, 80).map((n) => n.id);
  }, id);
  let duckSeen = null, tries = 0;
  for (const o of nb) {
    const b = await screenOf(page, o);
    // un voisin assez loin de la pochette cliquée (la carte est dense), mais encore à l'écran
    if (Math.hypot(b.x - a.x, b.y - a.y) < 90 || b.x < 300 || b.x > 1400 || b.y < 120 || b.y > 780) continue;
    if (++tries > 8) break;
    await page.mouse.move(b.x - 20, b.y - 20); await page.mouse.move(b.x, b.y, { steps: 3 });
    try { await page.waitForFunction(() => window.dz.audio.volume < 0.5, null, { timeout: 4000 }); duckSeen = b.name; break; } catch {}
    await page.mouse.move(5, 300); await page.waitForTimeout(400);
  }
  if (!duckSeen) throw new Error('le survol ne baisse pas la musique du lecteur du bas');
  const low = await page.evaluate(() => window.dz.audio.volume);
  await page.mouse.move(5, 300);
  await page.waitForFunction(() => window.dz.audio.volume > 0.95, null, { timeout: 4000 });
  step(`socle, survol de ${duckSeen} : musique du lecteur à ${low.toFixed(2)}, remontée à 1 quand la souris part`);
  await page.close();

  // arrivée de l'agent, séquence exacte de js/agent.js : dz.play, 2,6 s, dz:agent-found, #/galaxie, 700 ms, flyTo réessayé
  {
    const ag = await context.newPage();
    ag.on('response', (r) => { const m = /\/([a-z0-9-]+)\/socle\.js$/.exec(new URL(r.url()).pathname); if (r.status() >= 400 && m && m[1] !== 'map') { otherFails++; otherLots.add(m[1]); } });
    ag.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    ag.on('pageerror', (e) => errors.push(String(e)));
    await ag.goto(`${base}/socle/#/accueil`);
    await ag.waitForFunction(() => window.dz && typeof window.dz.play === 'function', null, { timeout: 15000 });
    await ag.evaluate(() => {
      window.__agent = (async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const track = await window.dz.data.api('track/3045191821');
        window.dz.play(track);
        await wait(2600);
        window.dispatchEvent(new CustomEvent('dz:agent-found', { detail: { track } }));
        if (location.hash !== '#/galaxie') window.dz.navigate('#/galaxie');
        await wait(700);
        const tryFly = async (n) => {
          if (typeof window.map?.flyTo === 'function') return window.map.flyTo(Number(track.artist.id), { duration: 1600 });
          if (n > 0) return new Promise((r) => setTimeout(() => r(tryFly(n - 1)), 300));
          return false;
        };
        return tryFly(20);
      })();
    });
    await ag.waitForFunction(() => window.map && window.map.revealing, null, { timeout: 15000 });
    await ag.waitForTimeout(1900);
    await shot(ag, 'socle-naissance.png');
    const flown = await ag.evaluate(() => window.__agent);
    await ag.waitForFunction(() => !window.map.revealing && !window.map.hidden, null, { timeout: 15000 });
    const end = await ag.evaluate(() => { const a = window.map.artist(286253401), c = window.map.camera(); return { dx: (a.x - c.x) * c.z, dy: (a.y - c.y) * c.z, w: c.width, h: c.height, title: document.getElementById('pl-title')?.textContent.trim() }; });
    if (flown !== true || Math.abs(end.dx) > end.w * 0.05 || Math.abs(end.dy) > end.h * 0.05) throw new Error(`naissance de l'agent : ${JSON.stringify({ flown, ...end })}`);
    // un second flyTo du même artiste juste après ne rejoue pas la naissance et ne bouge pas la caméra
    const again = await ag.evaluate(async () => { const c0 = window.map.camera(); const r = await window.map.flyTo(286253401, { duration: 300 }); const c1 = window.map.camera(); return { r, same: c0.x === c1.x && c0.y === c1.y && c0.z === c1.z, revealing: window.map.revealing }; });
    if (!again.same || again.revealing) throw new Error(`second flyTo : ${JSON.stringify(again)}`);
    await ag.waitForTimeout(300);
    await shot(ag, 'socle-naissance-fin.png');
    step(`socle, arrivée de l'agent (dz.play « ${end.title} », dz:agent-found, #/galaxie, flyTo) : naissance de l'étoile puis galaxie, centrée sur MC Menor JP (écart ${Math.round(end.dx)}, ${Math.round(end.dy)} px) ; un second flyTo ne la rejoue pas`);
    await ag.close();
  }

  // étape 1 : ouverture par ?reveal=286253401
  const t0 = Date.now();
  const rv = await open('#/galaxie?reveal=286253401');
  const st = await rv.evaluate(() => ({ hidden: window.map.hidden, revealing: window.map.revealing }));
  await rv.waitForTimeout(Math.max(0, 2200 - (Date.now() - t0)));
  await shot(rv, 'socle-3-reveal-milieu.png');
  await rv.waitForFunction(() => !window.map.revealing && !window.map.hidden, null, { timeout: 15000 });
  await rv.waitForTimeout(300);
  await shot(rv, 'socle-4-reveal-fin.png');
  step(`socle #/galaxie?reveal=286253401 : ${st.revealing ? 'apparition lancée' : 'noir'} à l’ouverture, galaxie révélée en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await rv.close();

  // page d'essai dans le socle
  const es = await open('#/galaxie?essai=1');
  await es.waitForSelector('#lot-root [data-essai] button', { timeout: 15000 });
  if (!(await es.evaluate(() => window.map.hidden))) throw new Error('socle ?essai=1 devrait démarrer noir');
  const t1 = Date.now();
  await es.getByRole('button', { name: 'Apparition B', exact: true }).click();
  await es.waitForTimeout(2300);
  await shot(es, 'socle-5-essai-apparition-B.png');
  if ((await es.evaluate(() => window.__essaiRun)) !== true) throw new Error('Apparition B (socle) ne se termine pas');
  await es.getByRole('button', { name: 'Trajet B', exact: true }).click();
  await es.waitForTimeout(4000);
  await shot(es, 'socle-6-essai-trajet-B.png');
  if ((await es.evaluate(() => window.__essaiRun)) !== true) throw new Error('Trajet B (socle) ne se termine pas');
  step(`socle #/galaxie?essai=1 : boutons posés, Apparition B puis Trajet B joués en ${((Date.now() - t1) / 1000).toFixed(1)} s`);
  // quitter la page démonte la carte
  await es.evaluate(() => { location.hash = '#/explorer'; });
  await es.waitForFunction(() => !window.map && !document.querySelector('canvas[data-map]'), null, { timeout: 5000 });
  step('socle : quitter #/galaxie démonte la carte (window.map retiré)');
  await context.close();
  if (otherFails) console.log(`  (non compté : ${otherFails} chargements de modules d'autres lots absents, ${[...otherLots].map((l) => `/${l}/socle.js`).join(', ')})`);
  for (let k = 0; k < otherFails; k++) { const i = errors.findIndex((e) => /^Failed to load resource/.test(e)); if (i >= 0) errors.splice(i, 1); }
  return errors;
}

// Correctifs de l'audit UX : bornes, vue d'ensemble, redimensionnement, chargement et échec, info-bulle, double-clic,
// clavier et annonces, mouvement réduit, indice d'usage.
async function ux(browser, base, out, step, data) {
  const errors = [];
  // échec puis nouvel essai : le premier map.json répond 500
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    let fail = true;
    await page.route('**/map/data/map.json', (r) => (fail ? r.fulfill({ status: 500, body: 'non' }) : r.continue()));
    await page.goto(`${base}/map/`);
    await page.waitForSelector('.map-status.is-shown .map-status__retry', { state: 'visible', timeout: 10000 });
    const msg = await page.textContent('.map-status__text');
    if (msg !== 'La galaxie ne s’est pas chargée.') throw new Error(`message d'échec : ${msg}`);
    await page.screenshot({ path: join(out, 'ux-echec.png') });
    fail = false;
    await page.click('.map-status__retry');
    const ok = await page.evaluate(() => window.map.ready);
    if (!ok || (await page.isVisible('.map-status.is-shown'))) throw new Error('« Réessayer » ne recharge pas la carte');
    step('échec de map.json : « La galaxie ne s’est pas chargée. » + « Réessayer », puis la carte se charge au clic');
    await context.close();
  }
  // chargement : le message s'affiche tant que map.json n'est pas arrivé
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    let release; const gate = new Promise((r) => { release = r; });
    await page.route('**/map/data/map.json', async (r) => { await gate; await r.continue(); });
    await page.goto(`${base}/map/`);
    await page.waitForSelector('.map-status.is-shown', { timeout: 5000 });
    const msg = await page.textContent('.map-status__text');
    if (msg !== 'La galaxie se charge…') throw new Error(`message de chargement : ${msg}`);
    release();
    await page.evaluate(() => window.map.ready);
    step(`chargement : « ${msg} » centré, retiré une fois la carte prête`);
    await context.close();
  }
  const { context, page, errors: errs } = await openMap(browser, base, { width: 1440, height: 900 }, 2);
  const cam = () => page.evaluate(() => window.map.camera());
  // DPR plafonné
  if ((await cam()).dpr !== 1.5) throw new Error(`DPR non plafonné : ${(await cam()).dpr}`);
  step('écran DPR 2 : rendu à DPR 1,5');
  // indice d'usage, effacé au premier geste
  await page.waitForSelector('.map-hint.is-shown', { timeout: 3000 });
  const hintText = await page.textContent('.map-hint');
  // redimensionnement sans geste : recadrage
  const z0 = (await cam()).z;
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(400);
  const z1 = (await cam()).z;
  if (!(z1 > z0 * 1.1)) throw new Error(`pas de recadrage au redimensionnement (${z0} → ${z1})`);
  step(`redimensionnement 1440×900 → 1920×1080 sans geste : recadré (zoom ${z0.toFixed(2)} → ${z1.toFixed(2)})`);
  // glisser très loin : au moins un tiers de l'écran reste sur la galaxie ; l'indice disparaît
  for (let k = 0; k < 6; k++) { await page.mouse.move(200, 200); await page.mouse.down(); await page.mouse.move(1800, 1000, { steps: 6 }); await page.mouse.up(); }
  await page.waitForTimeout(600);
  if (await page.isVisible('.map-hint.is-shown')) throw new Error("l'indice d'usage reste affiché après un glisser");
  step(`indice « ${hintText} » effacé au premier geste`);
  const edge = await page.evaluate(() => {
    const c = window.map.camera(); const b = window.map.bounds();
    return { left: c.width / 2 + (b.minX - c.x) * c.z, top: c.height / 2 + (b.minY - c.y) * c.z, W: c.width, H: c.height };
  });
  if (edge.left > edge.W * (2 / 3) + 1 || edge.top > edge.H * (2 / 3) + 1) throw new Error(`galaxie perdue : bord à ${edge.left.toFixed(0)}, ${edge.top.toFixed(0)}`);
  step(`glisser très loin : le bord de la galaxie s'arrête à ${Math.round(edge.left)} px sur ${edge.W} (au plus 2/3 de l'écran)`);
  // bouton « Vue d'ensemble »
  await page.waitForSelector('.map-home.is-shown', { timeout: 2000 });
  await page.screenshot({ path: join(out, 'ux-loin-bouton.png') });
  await page.click('.map-home');
  await page.waitForFunction(() => !document.querySelector('.map-home.is-shown'), null, { timeout: 4000 });
  await page.evaluate(() => window.map.whenIdle(5000));
  const ov = await cam();
  step(`bouton « Vue d'ensemble » visible loin de la galaxie, retour au plan large (zoom ${ov.z.toFixed(2)})`);
  // clavier : focus, flèche, zoom, Échap
  await page.focus('canvas[data-map]');
  const k0 = await cam();
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(400);
  const k1 = await cam();
  if (!(k1.x > k0.x)) throw new Error('la flèche droite ne déplace pas');
  await page.keyboard.press('+'); await page.waitForTimeout(700);
  const k2 = await cam();
  if (!(k2.z > k1.z * 1.3)) throw new Error('la touche + ne zoome pas');
  await page.keyboard.press('Escape'); await page.waitForTimeout(1600);
  const k3 = await cam();
  if (Math.abs(k3.z - ov.z) > ov.z * 0.02) throw new Error(`Échap ne ramène pas à la vue d'ensemble (${k3.z} contre ${ov.z})`);
  const role = await page.evaluate(() => { const c = document.querySelector('canvas[data-map]'); return `${c.tabIndex} ${c.getAttribute('role')}`; });
  step(`clavier (canvas ${role}) : → déplace, + zoome (${k1.z.toFixed(2)} → ${k2.z.toFixed(2)}), Échap revient à la vue d'ensemble`);
  // Entrée joue l'artiste au centre, aria-live annonce l'artiste survolé
  await page.evaluate(() => window.map.flyTo(384236));
  await page.evaluate(() => window.map.whenIdle(8000));
  await page.focus('canvas[data-map]');
  await page.evaluate(() => { window.__sel = []; window.addEventListener('map:select', (e) => window.__sel.push(e.detail.artistId)); });
  await page.keyboard.press('Enter');
  const sel = await page.evaluate(() => window.__sel);
  if (sel.length !== 1) throw new Error(`Entrée : ${JSON.stringify(sel)}`);
  const t = await page.evaluate((id) => { const a = window.map.artist(id), c = window.map.camera(); return { sx: c.width / 2 + (a.x - c.x) * c.z, sy: c.height / 2 + (a.y - c.y) * c.z, name: a.name }; }, sel[0]);
  step(`Entrée : joue l'artiste au centre (map:select ${sel[0]})`);
  // double-clic : une seule lecture
  await page.evaluate(() => { window.__sel = []; });
  await page.mouse.move(t.sx - 20, t.sy - 20); await page.mouse.move(t.sx, t.sy, { steps: 3 });
  await page.waitForTimeout(300);
  const live = await page.textContent('.map-sr');
  if (!live || !live.includes(t.name)) throw new Error(`aria-live : « ${live} »`);
  step(`aria-live annonce l'artiste survolé : « ${live} »`);
  await page.waitForTimeout(500);
  await page.mouse.dblclick(t.sx, t.sy);
  await page.waitForTimeout(200);
  const sel2 = await page.evaluate(() => window.__sel);
  if (sel2.length !== 1) throw new Error(`double-clic : ${sel2.length} lectures`);
  step('double-clic sur un artiste : une seule lecture');
  // info-bulle au bord : dans le canvas, sous l'étoile quand la place manque en haut
  const edgeTip = await page.evaluate(async (ids) => {
    const m = window.map, c = m.camera();
    // un artiste visible, placé tout en haut à gauche de l'écran
    let best = null;
    for (const id of ids) { const a = m.artist(id); const sx = c.width / 2 + (a.x - c.x) * c.z, sy = c.height / 2 + (a.y - c.y) * c.z; if (sx > 0 && sy > 0 && sx < c.width && sy < c.height && (!best || sx + sy < best.s)) best = { id, s: sx + sy }; }
    const a = m.artist(best.id);
    m.setCamera({ x: a.x + (c.width / 2 - 12) / c.z, y: a.y + (c.height / 2 - 14) / c.z });
    await m.whenIdle(5000);
    return best.id;
  }, data.nodes.map((n) => n.id));
  const tp = await page.evaluate((id) => { const a = window.map.artist(id), c = window.map.camera(); return { sx: c.width / 2 + (a.x - c.x) * c.z, sy: c.height / 2 + (a.y - c.y) * c.z }; }, edgeTip);
  await page.mouse.move(tp.sx + 30, tp.sy + 30); await page.mouse.move(tp.sx, tp.sy, { steps: 3 });
  await page.waitForTimeout(300);
  const tipBox = await page.evaluate(() => { const t = [...document.querySelectorAll('.map-root > div')].find((d) => d.style.opacity === '1' && d.style.transform); if (!t) return null; const r = t.getBoundingClientRect(), cr = document.querySelector('canvas[data-map]').getBoundingClientRect(); return { l: r.left - cr.left, t: r.top - cr.top, r: cr.right - r.right, b: cr.bottom - r.bottom }; });
  if (!tipBox) throw new Error("pas d'info-bulle au bord");
  if (tipBox.l < 0 || tipBox.t < 0 || tipBox.r < 0) throw new Error(`info-bulle hors du canvas : ${JSON.stringify(tipBox)}`);
  if (!(tipBox.t > tp.sy - 2)) throw new Error(`info-bulle pas sous l'étoile en haut de l'écran : ${JSON.stringify(tipBox)}`);
  await page.screenshot({ path: join(out, 'ux-info-bulle-bord.png') });
  step(`info-bulle d'un artiste au coin haut gauche : dans le canvas (${Math.round(tipBox.l)} px du bord), sous l'étoile`);
  errors.push(...errs);
  await context.close();
  // mouvement réduit : vol de 200 ms au plus
  {
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    const p2 = await c2.newPage();
    await p2.goto(`${base}/map/`);
    await p2.evaluate(() => window.map.ready);
    const ms = await p2.evaluate(async () => { const t = performance.now(); await window.map.flyTo(384236); return Math.round(performance.now() - t); });
    if (ms > 400) throw new Error(`mouvement réduit : vol de ${ms} ms`);
    step(`prefers-reduced-motion : flyTo en ${ms} ms (200 ms de vol au plus)`);
    await c2.close();
  }
  return errors;
}

const pw = await loadPlaywright();
const browser = await pw.chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  args: ['--autoplay-policy=no-user-gesture-required'],
});
let started = null;
try {
  let base = process.env.BASE_URL;
  if (!base) { started = await startServer(); base = started.url; }
  const data = await (await fetch(`${base}/map/data/map.json`)).json();
  console.log(`Carte : ${data.nodes.length} artistes, ${data.links.length} liens (${base})`);
  if (process.argv.includes('--check')) await check(browser, base, data);
  else await bench(browser, base, data);
} finally {
  await browser.close();
  started?.server.close();
}

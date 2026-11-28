// Banc de mesure et parcours de vérification de la carte, dans Chromium headless (Playwright).
//   node scripts/map/bench.mjs           mesure le temps d'une image à l'échelle d'un quartier (1920×1080 DPR 1, 1440×900 DPR 2)
//   node scripts/map/bench.mjs --check   joue le parcours (glisser, molette, survol, clic, flyTo, showRoute ×2, setMine ×2,
//                                        snapshot) et garde des captures dans captures/carte/ à la racine du dépôt
// Le serveur est lancé ici sur un port libre, sauf si BASE_URL est donné (par exemple BASE_URL=http://localhost:3107).
// Playwright n'est pas une dépendance du projet : on le cherche sur la machine (PLAYWRIGHT_DIR = un dossier node_modules
// qui le contient), et le binaire de Chromium vient de PLAYWRIGHT_CHROMIUM_PATH s'il est défini.
// Attention : Chromium headless dessine sans carte graphique, les temps sont donc pessimistes par rapport à un portable.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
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
  const dirs = [process.env.PLAYWRIGHT_DIR, join(home, 'projets/deezer/demos/node_modules'), join(repo, 'node_modules'), join(repo, 'track1/node_modules')];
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

async function openMap(browser, base, viewport, dpr) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/map/`);
  const ok = await page.evaluate(() => window.map.ready);
  if (!ok) throw new Error('la carte ne se charge pas');
  await page.evaluate(() => window.map.whenIdle(15000));
  return { context, page, errors };
}

async function bench(browser, base, data) {
  const spot = densest(data);
  console.log(`Zone dense : autour de ${spot.artist.n} (${spot.count} pochettes possibles dans 140 × 140 unités)`);
  for (const [w, h, dpr] of [[1920, 1080, 1], [1440, 900, 2]]) {
    const { context, page } = await openMap(browser, base, { width: w, height: h }, dpr);
    const overview = await page.evaluate(() => window.map.benchmark({ frames: 60, mode: 'full' }));
    const z = districtZoom(w, h);
    await page.evaluate(({ x, y, z }) => { window.map.setCamera({ x, y, z }); return window.map.whenIdle(20000); }, { x: spot.x, y: spot.y, z });
    const full = await page.evaluate(() => window.map.benchmark({ frames: 120, mode: 'full' }));
    const overlay = await page.evaluate(() => window.map.benchmark({ frames: 120, mode: 'overlay' }));
    const f = (r) => `moyenne ${r.avgMs.toFixed(2)} ms, p95 ${r.p95Ms.toFixed(2)} ms`;
    console.log(`\n${w}×${h} DPR ${dpr} (Chromium headless, sans GPU)`);
    console.log(`  vue d'ensemble, image complète (60) : ${f(overview)}`);
    console.log(`  quartier z=${z.toFixed(2)}, image complète (120) : ${f(full)}, ${full.covers} pochettes dessinées (plafond ${full.cap})`);
    console.log(`  quartier, passe animée seule (120) : ${f(overlay)}`);
    console.log(`  quartier, par couche (ms) : ${Object.entries(full.layersMs || {}).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    await context.close();
  }
}

async function check(browser, base, data) {
  const out = join(repo, 'captures', 'carte');
  mkdirSync(out, { recursive: true });
  const { context, page, errors } = await openMap(browser, base, { width: 1440, height: 900 }, 1);
  const step = (s) => console.log(`✓ ${s}`);
  const shot = async (name) => { await page.screenshot({ path: join(out, name) }); console.log(`  capture ${join('captures/carte', name)}`); };
  await shot('1-ensemble.png');
  const cam = () => page.evaluate(() => window.map.camera());

  // glisser
  let c0 = await cam();
  await page.mouse.move(700, 450); await page.mouse.down(); await page.mouse.move(900, 530, { steps: 12 }); await page.mouse.up();
  let c1 = await cam();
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

  // vol vers la zone dense
  const spot = densest(data);
  const t0 = Date.now();
  const arrived = await page.evaluate((id) => window.map.flyTo(id), spot.artist.id);
  if (!arrived) throw new Error('flyTo ne se résout pas à true');
  step(`flyTo(${spot.artist.id}) « ${spot.artist.n} » : arrivé en ${Date.now() - t0} ms`);
  await page.evaluate(() => window.map.whenIdle(15000));
  await shot('2-quartier.png');

  // survol : l'artiste ciblé est au centre de l'écran
  const target = await page.evaluate((id) => { const a = window.map.artist(id), c = window.map.camera(); return { sx: c.width / 2 + (a.x - c.x) * c.z, sy: c.height / 2 + (a.y - c.y) * c.z, a }; }, spot.artist.id);
  const previewReq = page.waitForRequest((r) => r.url().includes('/map/api/preview/'), { timeout: 4000 });
  await page.mouse.move(target.sx - 30, target.sy - 30); await page.mouse.move(target.sx, target.sy, { steps: 4 });
  const audioReq = page.waitForRequest((r) => /dzcdn\.net\/.+\.mp3/.test(r.url()), { timeout: 4000 }).catch(() => null);
  const req = await previewReq;
  const resp = await req.response();
  step(`survol : ${new URL(req.url()).pathname} → ${resp?.status()}`);
  const audio = await audioReq;
  if (!audio) throw new Error('aucun extrait demandé au CDN après le survol');
  step(`survol : l'élément <audio> charge l'extrait ${new URL(audio.url()).hostname}${new URL(audio.url()).pathname.slice(0, 24)}…`);
  await page.waitForTimeout(500);
  await shot('3-survol.png');

  // clic
  await page.evaluate(() => { window.__selects = []; window.addEventListener('map:select', (e) => window.__selects.push(e.detail)); });
  await page.mouse.click(target.sx, target.sy);
  const selects = await page.evaluate(() => window.__selects);
  if (!selects.length || selects[0].artistId !== spot.artist.id) throw new Error(`map:select absent ou faux : ${JSON.stringify(selects)}`);
  step(`clic : map:select ${JSON.stringify(selects[0])}`);
  await page.mouse.move(5, 5);

  // trajet, deux fois (le premier reste en fantôme)
  const pick = (names) => names.map((nm) => data.nodes.find((n) => n.n.toLowerCase() === nm.toLowerCase())).filter(Boolean).map((n) => n.id);
  let r1 = pick(['Aya Nakamura', 'Stromae', 'Central Cee', 'Stormzy', 'Seu Jorge']);
  let r2 = pick(['Orelsan', 'Skepta', 'Headie One', 'Jorge Ben Jor', 'Zeca Pagodinho']);
  const byGenre = (g, k) => data.nodes.filter((n) => data.genres[n.g] === g).sort((a, b) => b.f - a.f)[k]?.id;
  if (r1.length < 3) r1 = ['Rap', 'Electro', 'Latino', 'Jazz'].map((g) => byGenre(g, 0)).filter(Boolean);
  if (r2.length < 3) r2 = ['Rap', 'Soul & Funk', 'Rock', 'Latino'].map((g) => byGenre(g, 1)).filter(Boolean);
  const ok1 = await page.evaluate((ids) => window.map.showRoute(ids, { fit: true }), r1);
  step(`showRoute(${JSON.stringify(r1)}, { fit: true }) → ${ok1}`);
  const ok2 = await page.evaluate((ids) => window.map.showRoute(ids, { ghost: true, fit: true }), r2);
  step(`showRoute(${JSON.stringify(r2)}, { ghost: true, fit: true }) → ${ok2}`);
  await page.evaluate(() => window.map.whenIdle(8000));
  await shot('4-trajet-fantome.png');

  // constellations : deux couleurs
  const mineA = data.nodes.filter((n) => data.genres[n.g] === 'Rap').sort((a, b) => b.f - a.f).slice(0, 14).map((n) => n.id);
  const mineB = data.nodes.filter((n) => data.genres[n.g] === 'Soul & Funk').sort((a, b) => b.f - a.f).slice(0, 10).map((n) => n.id);
  await page.evaluate(() => window.map.showRoute([]));
  await page.evaluate(({ a, b }) => { window.map.setMine(a); window.map.setMine(b, '#96F9F3'); }, { a: mineA, b: mineB });
  await page.evaluate(() => window.map.setCamera({ ...window.map.camera(), z: window.map.camera().z * 0.5 }));
  await page.waitForTimeout(900);
  await page.evaluate(() => window.map.whenIdle(8000).then(() => null));
  await page.waitForTimeout(200);
  step(`setMine(${mineA.length} artistes) + setMine(${mineB.length} artistes, '#96F9F3')`);
  await shot('5-constellations.png');

  // snapshot au format story
  const snap = await page.evaluate(async () => {
    const bmp = await window.map.snapshot({ width: 1080, height: 1920 });
    const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
    cv.getContext('2d').drawImage(bmp, 0, 0);
    return { w: bmp.width, h: bmp.height, kind: bmp.constructor.name, png: cv.toDataURL('image/png') };
  });
  writeFileSync(join(out, '6-snapshot-story.png'), Buffer.from(snap.png.split(',')[1], 'base64'));
  const framed = await page.evaluate(async () => {
    const bmp = await window.map.snapshot({ width: 1080, height: 1920, frame: 'content' });
    const cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height;
    cv.getContext('2d').drawImage(bmp, 0, 0);
    return cv.toDataURL('image/png');
  });
  writeFileSync(join(out, '7-snapshot-story-cadree.png'), Buffer.from(framed.split(',')[1], 'base64'));
  if (snap.kind !== 'ImageBitmap' || snap.w !== 1080 || snap.h !== 1920) throw new Error(`snapshot inattendu : ${snap.kind} ${snap.w}×${snap.h}`);
  step(`snapshot({ width: 1080, height: 1920 }) → ${snap.kind} ${snap.w}×${snap.h}`);
  console.log('  captures captures/carte/6-snapshot-story.png, captures/carte/7-snapshot-story-cadree.png (frame: \'content\')');

  const unknown = await page.evaluate(() => window.map.flyTo(1, { duration: 10 }));
  step(`flyTo(artiste inconnu) → ${unknown}`);
  const stats = await page.evaluate(() => window.map.stats());
  step(`stats() → ${JSON.stringify(stats)}`);
  await page.evaluate(() => window.map.setMine([]));
  const destroyed = await page.evaluate(async () => {
    const { createMap } = await import('/map/map.js');
    const box = document.createElement('div'); box.style.width = '300px'; box.style.height = '200px'; document.body.append(box);
    const m = createMap(box); await m.ready; const had = box.querySelectorAll('canvas[data-map]').length;
    m.destroy(); const left = box.querySelectorAll('canvas').length; box.remove();
    return { had, left };
  });
  if (destroyed.had !== 1 || destroyed.left !== 0) throw new Error(`destroy : ${JSON.stringify(destroyed)}`);
  step('createMap dans un second conteneur puis destroy() : canvas retiré');
  const real = errors.filter((e) => !/artiste 1 absent/.test(e));
  if (real.length) { console.log('Erreurs de console :\n' + real.join('\n')); process.exitCode = 1; }
  else step('aucune erreur dans la console');
  await context.close();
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

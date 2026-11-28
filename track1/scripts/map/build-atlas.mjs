// Planche de vignettes de la carte : toutes les pochettes de map.json réduites à 32 px dans une seule image,
// pour que la vue de loin dessine des milliers de pochettes sans des milliers de requêtes.
// Produit data/map/covers-atlas.jpg et data/map/covers-atlas.json (jamais dans git) :
//   { tile: 32, cols: 80, albums: [albumId, ...] } ; l'album albums[i] est dans la case (i % cols, ⌊i / cols⌋).
// Aucune dépendance de plus : Chromium (Playwright, déjà là pour le banc) réduit les images dans un canvas.
// Usage, depuis track1/ : node scripts/map/build-atlas.mjs (appelé par npm run map:build).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DATA, readJson } from './dz.mjs';

const TILE = 32;

async function loadPlaywright() {
  try { return await import('playwright'); } catch {}
  const repo = join(DATA, '..', '..');
  const dirs = [process.env.PLAYWRIGHT_DIR, join(repo, 'node_modules'), join(repo, 'track1/node_modules')];
  const npx = join(homedir(), '.npm/_npx');
  if (existsSync(npx)) for (const d of readdirSync(npx)) dirs.push(join(npx, d, 'node_modules'));
  for (const dir of dirs.filter(Boolean)) {
    if (!existsSync(join(dir, 'playwright'))) continue;
    try { return createRequire(join(dir, 'noop.js'))('playwright'); } catch {}
  }
  throw new Error('Playwright introuvable : indique PLAYWRIGHT_DIR=<dossier node_modules qui contient playwright>.');
}

const map = readJson('map.json');
if (!map) throw new Error('data/map/map.json absent : lance d\'abord npm run map:build');
const coversDir = join(DATA, 'covers');
// un album par case, dans l'ordre des artistes (les plus suivis d'abord : leurs vignettes arrivent en tête de l'image)
const order = [...map.nodes].sort((a, b) => (b.f || 0) - (a.f || 0));
const albums = [];
const seen = new Set();
for (const n of order) {
  if (!n.c || seen.has(n.c)) continue;
  seen.add(n.c);
  if (existsSync(join(coversDir, `${n.c}.jpg`))) albums.push(n.c);
}
const cols = Math.ceil(Math.sqrt(albums.length));
const rows = Math.ceil(albums.length / cols);
console.log(`Planche : ${albums.length} pochettes, ${cols} × ${rows} cases de ${TILE} px (${cols * TILE} × ${rows * TILE})`);

const pw = await loadPlaywright();
const browser = await pw.chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage();
  // les pochettes viennent du disque par une adresse fictive interceptée : rien ne sort sur le réseau
  await page.route('http://atlas.invalid/**', (route) => {
    const m = /\/(\d+)\.jpg$/.exec(route.request().url());
    if (!m) return route.fulfill({ status: 404, body: '' });
    try { return route.fulfill({ status: 200, contentType: 'image/jpeg', body: readFileSync(join(coversDir, `${m[1]}.jpg`)) }); }
    catch { return route.fulfill({ status: 404, body: '' }); }
  });
  await page.goto('http://atlas.invalid/');
  const result = await page.evaluate(async ({ albums, cols, rows, tile }) => {
    const cv = document.createElement('canvas');
    cv.width = cols * tile; cv.height = rows * tile;
    const c = cv.getContext('2d');
    c.fillStyle = '#16141C'; c.fillRect(0, 0, cv.width, cv.height);
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    // réduction en deux temps (250 → 64 → 32 px) : plus nette qu'un seul passage
    const mid = document.createElement('canvas'); mid.width = mid.height = tile * 2;
    const mc = mid.getContext('2d'); mc.imageSmoothingQuality = 'high';
    let failed = 0, next = 0;
    const load = (id) => new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = `http://atlas.invalid/${id}.jpg`; });
    const worker = async () => {
      while (next < albums.length) {
        const i = next++;
        const img = await load(albums[i]);
        if (!img) { failed++; continue; }
        await img.decode().catch(() => {});
        mc.clearRect(0, 0, tile * 2, tile * 2);
        mc.drawImage(img, 0, 0, tile * 2, tile * 2);
        c.drawImage(mid, (i % cols) * tile, Math.floor(i / cols) * tile, tile, tile);
      }
    };
    await Promise.all(Array.from({ length: 16 }, worker));
    return { failed, jpeg: cv.toDataURL('image/jpeg', 0.8) };
  }, { albums, cols, rows, tile: TILE });
  const jpeg = Buffer.from(result.jpeg.split(',')[1], 'base64');
  writeFileSync(join(DATA, 'covers-atlas.jpg'), jpeg);
  writeFileSync(join(DATA, 'covers-atlas.json'), JSON.stringify({ tile: TILE, cols, albums }));
  console.log(`data/map/covers-atlas.jpg : ${(jpeg.length / 1024).toFixed(0)} Ko${result.failed ? `, ${result.failed} pochettes illisibles (cases vides)` : ''} ; index covers-atlas.json`);
} finally {
  await browser.close();
}

// Lot jeu (#8) : joue l'étape 5 de bout en bout dans Chromium headless (micro simulé), captures comprises.
// Usage (depuis track1/) : node tests/game.e2e.mjs [dossier-des-captures]     (hors de npm test : il faut Chromium)
//                         node tests/game.e2e.mjs --serve                     (laisse l'aperçu ouvert sur le port 3101)
// L'aperçu sert /game/ par src/game/routes.ts et /brand/ depuis la racine du dépôt, comme le fera l'application
// une fois la route statique générique du lot carte fusionnée.
import {createServer} from 'node:http';
import {readFileSync, existsSync, mkdirSync} from 'node:fs';
import {join, normalize, extname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {serve} from '../src/game/routes.ts';

const track1 = fileURLToPath(new URL('../', import.meta.url));
const repo = join(track1, '..');
const PORT = 3101;
const TYPES = {'.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.woff': 'font/woff', '.otf': 'font/otf', '.ttf': 'font/ttf', '.png': 'image/png', '.svg': 'image/svg+xml'};

const server = createServer((req, res) => {
  const path = new URL(req.url || '/', 'http://x').pathname;
  if (serve(path, track1, res)) return;
  const file = normalize(join(repo, decodeURIComponent(path)));
  if (path.startsWith('/brand/') && file.startsWith(join(repo, 'brand') + sep) && existsSync(file) && TYPES[extname(file)]) {
    res.setHeader('Content-Type', TYPES[extname(file)]); return res.end(readFileSync(file));
  }
  res.statusCode = 404; res.end();
});
await new Promise(r => server.listen(PORT, process.argv.includes('--serve') ? '0.0.0.0' : '127.0.0.1', r));
if (process.argv.includes('--serve')) { console.log(`Aperçu : http://localhost:${PORT}/game/ (Ctrl+C pour arrêter)`); await new Promise(() => {}); }

const out = process.argv[2] || join(track1, '..', 'captures', 'jeu');
mkdirSync(out, {recursive: true});
const {chromium} = await import('playwright');
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({viewport: {width: 1440, height: 900}});
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/dzcdn|ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()); });
const shot = async name => { await page.screenshot({path: join(out, `${name}.png`)}); console.log(`📸 ${name}`); };
const T = {timeout: 30_000};

try {
  await page.goto(`http://localhost:${PORT}/game/`);
  await page.waitForSelector('#start');
  await shot('1-accueil');
  await page.click('#start');

  // Tour 1 : Inès (simulée) choisit, on devine.
  await page.waitForSelector('.choice:not([disabled])', T);
  await shot('2-devinette');
  await page.click('.choice[data-choice="0"]');
  await page.waitForSelector('[data-testid="result"]', T);
  assert.match(await page.textContent('[data-testid="result"]'), /Nico/);
  assert.equal(await page.locator('[data-testid="playlist"] .added').count(), 1);
  await shot('3-revelation');
  await page.waitForSelector('.host[data-speaking="false"]', T);
  await page.click('#next');

  // Tour 2 : à nous de choisir, les potes devinent, on répond à la voix.
  await page.waitForSelector('#search', T);
  await page.fill('#search', 'stromae');
  assert.equal(await page.locator('.pick').count(), 1);
  await shot('4-choix');
  await page.click('.pick');
  await page.waitForSelector('.answer', T);
  await page.click('.choice[data-choice="1"]');
  const mic = page.locator('#mic');
  await mic.hover();
  await page.mouse.down();
  await page.waitForSelector('.mic.is-rec', T);
  await shot('5-note-vocale');
  await page.waitForTimeout(1500);
  await page.mouse.up();
  await page.waitForSelector('[data-testid="result"]', T);
  const tag = await page.textContent('[data-testid="playlist"] li:nth-child(2) .tag');
  assert.match(tag, /note 0:0[1-3]/, `la note vocale entre dans la playlist : ${tag}`);
  await shot('6-playlist');

  // Tours 3 et 4 : Léa puis Sam, jusqu'aux scores.
  for (let round = 3; round <= 4; round++) {
    await page.waitForSelector('.host[data-speaking="false"]', T);
    await page.click('#next');
    await page.waitForSelector('.choice:not([disabled])', T);
    await page.click('.choice[data-choice="0"]');
    await page.waitForSelector('[data-testid="result"]', T);
  }
  await page.waitForSelector('.host[data-speaking="false"]', T);
  await page.click('#next');
  await page.waitForSelector('.ranking', T);
  assert.equal(await page.locator('[data-testid="playlist"] .added').count(), 4);
  await shot('7-scores');
  assert.deepEqual(errors, []);
  console.log('✅ étape 5 jouée de bout en bout : 4 tours, 4 titres dans la playlist, une note vocale enregistrée');
} catch (e) {
  await shot('echec').catch(() => {});
  console.error(`❌ ${e.message}`);
  if (errors.length) console.error('Erreurs de la page :', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}

// Lot trajet (#11) : le voyage de l'étape 2 arrive au bout même si le navigateur ne dessine aucune image.
// Chromium sans écran sur un Mac, ou un onglet passé en arrière-plan pendant le tracé : requestAnimationFrame ne
// rappelle plus. Ici il est remplacé par une fonction qui ne rappelle jamais (addInitScript) ; le voyage doit quand
// même passer à « done », avec toutes ses lignes et « Voir la playlist », au plus tard à durée prévue + 1,5 s.
// Usage (depuis track1/) : node tests/voyage-sans-images.e2e.mjs     (hors de npm test : il faut Chromium et data/map)
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.ts';

const PHRASE = 'Je pars de Paris et je rejoins mes potes à São Paulo. Fais-moi une playlist pour le voyage.';
// Un port libre choisi par le système (la machine en a beaucoup de pris).
let app;
const server = createServer((req, res) => app(req, res));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
app = createApp({clientId: '', hosts: [`localhost:${PORT}`]});
const {chromium} = await import('playwright');
const browser = await chromium.launch({executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined});

const only = process.argv[2]; // « jamais » ou « en route » : un seul cas
async function run(label, frozen) {
  if (only && frozen !== only) return;
  const page = await browser.newPage({viewport: {width: 1512, height: 949}});
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // frozen : 'jamais' (aucune image dès le départ) ou 'en route' (les images s'arrêtent 2,5 s après le début du
  // tracé, comme un onglet passé en arrière-plan : la carte garde alors une avance figée, ni nulle ni finie).
  await page.addInitScript((mode) => {
    const real = window.requestAnimationFrame.bind(window);
    let stopped = mode === 'jamais', n = 0;
    window.__stopFrames = () => { stopped = true; };
    window.requestAnimationFrame = (fn) => (stopped ? ++n : real(fn));
  }, frozen || 'normal');
  try {
    await page.goto(`http://localhost:${PORT}/socle/#/voyage?q=${encodeURIComponent(PHRASE)}`);
    await page.waitForSelector('#playlist .pl-mini', {timeout: 30_000});
    const t0 = Date.now();
    if (frozen === 'en route') { await page.waitForTimeout(2500); await page.evaluate(() => window.__stopFrames()); }
    const n = await page.evaluate(() => document.querySelectorAll('#playlist .track').length);
    // Durée prévue (voyage.js) : stepMs × n après le vol de départ (1,2 s), puis 1,5 s de garde-fou.
    const stepMs = Math.min(700, Math.max(250, Math.round(11000 / n)));
    const limit = 1200 + stepMs * n + 1500;
    await page.waitForSelector('#playlist[data-voyage="done"]', {timeout: limit + 3000});
    const ms = Date.now() - t0;
    const state = await page.evaluate(() => ({
      rows: document.querySelectorAll('#playlist .track').length,
      hidden: document.querySelectorAll('#playlist .track[hidden]').length,
      button: Boolean(document.querySelector('#voyage-playlist')),
    }));
    console.log(`${label} : done ${ms} ms après l'aperçu (limite ${limit} ms) | ${state.rows} lignes, ${state.hidden} cachées | « Voir la playlist » ${state.button}`);
    assert.ok(n > 1, 'des titres dans l\'aperçu');
    assert.equal(state.hidden, 0, 'toutes les lignes sont affichées');
    assert.equal(state.rows, n);
    assert.ok(state.button, '« Voir la playlist » est là');
    assert.ok(ms <= limit + 1000, `fini à ${ms} ms, au-delà de la limite ${limit} ms`);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

try {
  await run('requestAnimationFrame normal', null);
  await run('requestAnimationFrame qui ne rappelle jamais', 'jamais');
  await run('images arrêtées en plein tracé (onglet en arrière-plan)', 'en route');
  console.log('✅ le voyage arrive au bout sans aucune image dessinée');
} finally {
  await browser.close();
  server.close();
}

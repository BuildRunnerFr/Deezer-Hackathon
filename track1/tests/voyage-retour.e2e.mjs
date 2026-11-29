// Lot trajet (#11) : revenir sur #/voyage dans la même page, après d'autres pages (étape 8 du parcours).
// Une nouvelle phrase dans l'adresse l'emporte toujours sur le trajet restauré : l'aperçu repart de zéro (aucun
// « done » périmé de l'ancien trajet), l'adresse garde la nouvelle phrase, et le voyage arrive au bout avec toutes ses
// lignes. Sans phrase, le dernier trajet revient tel quel. Recharger retrace le voyage de l'adresse.
// Usage (depuis track1/) : node tests/voyage-retour.e2e.mjs     (hors de npm test : il faut Chromium et data/map)
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.ts';

const FIRST = 'Je pars de Paris et je rejoins mes potes à São Paulo. Fais-moi une playlist pour le voyage.';
const SECOND = 'Fais-moi une playlist pour mon voyage à São Paulo';
let app;
const server = createServer((req, res) => app(req, res));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
app = createApp({clientId: '', hosts: [`localhost:${PORT}`]});
const {chromium} = await import('playwright');
const browser = await chromium.launch({executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const go = (hash) => page.evaluate((h) => { location.hash = h; }, hash); // même page : l'état des modules reste
const state = () => page.evaluate(() => ({
  hash: decodeURIComponent(location.hash).replace(/\+/g, ' '),
  voyage: document.querySelector('#playlist')?.dataset.voyage ?? null,
  rows: document.querySelectorAll('#playlist .track').length,
  hidden: document.querySelectorAll('#playlist .track[hidden]').length,
  gina: [...document.querySelectorAll('#playlist .track:not([hidden]) .track__by')].some((x) => /Gina García/.test(x.textContent)),
}));
const done = () => page.waitForSelector('#playlist[data-voyage="done"]', {timeout: 40_000});

try {
  await page.goto(`http://localhost:${PORT}/socle/#/voyage?q=${encodeURIComponent(FIRST)}`);
  await done();
  assert.match((await state()).hash, /je rejoins mes potes/);

  // D'autres pages, puis retour avec une autre phrase.
  await go('#/soiree'); await page.waitForTimeout(800);
  await go('#/galaxie'); await page.waitForTimeout(800);
  await go(`#/voyage?q=${encodeURIComponent(SECOND)}`);
  await page.waitForFunction(() => window.agentVoyage);
  const early = await state();
  console.log('juste après le retour :', JSON.stringify(early));
  assert.notEqual(early.voyage, 'done', 'pas de « done » périmé de l\'ancien trajet');
  await done();
  const second = await state();
  console.log('nouvelle phrase, fin du tracé :', JSON.stringify(second));
  assert.match(second.hash, /pour mon voyage à São Paulo/, 'l\'adresse garde la nouvelle phrase');
  assert.equal(second.hidden, 0);
  assert.ok(second.gina, 'Gina García est affichée à la fin du tracé');

  // Sans phrase : le dernier trajet revient tel quel, sans retracer.
  await go('#/soiree'); await page.waitForTimeout(800);
  await go('#/voyage');
  await done();
  const restored = await state();
  console.log('retour sans phrase :', JSON.stringify(restored));
  assert.equal(restored.rows, second.rows);
  assert.equal(restored.hidden, 0);

  // Rechargement : la phrase de l'adresse retrace le voyage.
  await go(`#/voyage?q=${encodeURIComponent(SECOND)}`);
  await done();
  await page.reload();
  await done();
  const reloaded = await state();
  console.log('après rechargement :', JSON.stringify(reloaded));
  assert.equal(reloaded.rows, second.rows);
  assert.deepEqual(errors, []);
  console.log('✅ retour sur le voyage : la nouvelle phrase l\'emporte, sans phrase le trajet revient');
} finally {
  await browser.close();
  server.close();
}

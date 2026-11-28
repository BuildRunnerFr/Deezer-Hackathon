// Lot jeu (#8) : joue l'étape 5 (« Que t'évoque ce son ? ») de bout en bout dans Chromium headless, captures comprises.
// Usage (depuis track1/) : node tests/game.e2e.mjs [dossier-des-captures]     (hors de npm test : il faut Chromium)
//                         node tests/game.e2e.mjs --serve                     (laisse l'aperçu ouvert sur le port 3101)
// Le serveur est la vraie application (createApp) : /game/ passe par le chargeur des lots, /brand/ par sa route statique.
import {createServer} from 'node:http';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.ts';

const track1 = fileURLToPath(new URL('../', import.meta.url));
const PORT = 3101;
const keep = process.argv.includes('--serve');
const server = createServer(createApp({clientId: '', hosts: [`localhost:${PORT}`, `k8:${PORT}`]}));
await new Promise(r => server.listen(PORT, keep ? '0.0.0.0' : '127.0.0.1', r));
if (keep) { console.log(`Aperçu : http://localhost:${PORT}/game/ (Ctrl+C pour arrêter)`); await new Promise(() => {}); }

const out = process.argv.slice(2).find(a => !a.startsWith('--')) || join(track1, '..', 'captures', 'jeu');
mkdirSync(out, {recursive: true});
const {chromium} = await import('playwright');
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  args: ['--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({viewport: {width: 1440, height: 900}});
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/dzcdn|ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()); });
const shot = async name => { await page.screenshot({path: join(out, `${name}.jpg`), type: 'jpeg', quality: 70}); console.log(`📸 ${name}`); }; // jpg : /tmp est partagé
const T = {timeout: 30_000};

try {
  await page.goto(`http://localhost:${PORT}/game/`);
  await page.waitForSelector('#start');
  await shot('1-accueil');
  await page.click('#start');

  // Tour 1 : le présentateur ajoute « Menina de Vermelho », le son part, les potes simulés devinent.
  await page.waitForSelector('.pick', T);
  await page.waitForFunction(() => [...document.querySelectorAll('.pick img')].every(i => i.complete && i.naturalWidth > 0), null, T);
  await shot('2-choix');
  await page.click('.pick[data-track="3045191821"]');
  await page.waitForSelector('#now:not([hidden])', T);
  await page.waitForFunction(() => document.querySelectorAll('.dz-beat i').length > 0);
  await page.waitForSelector('#note', T);
  assert.equal(await page.locator('.warn').count(), 0, 'l’extrait de Menina de Vermelho joue (pas d’avertissement)');
  assert.equal(await page.locator('.tile').count(), 0, 'aucune tuile ni devinette avant que le présentateur ait écrit');
  await page.fill('#note', 'Mes potes de São Paulo, le son du voyage');
  await shot('3-reponse');
  await page.click('#send-note');
  await page.waitForSelector('[data-testid="result"]', T);
  assert.match(await page.textContent('[data-testid="result"]'), /Thiago et Sam/);
  assert.match(await page.textContent('.tile.is-answer .tile__label'), /le son du voyage/, 'la phrase écrite est la bonne tuile');
  const tag = await page.textContent('[data-testid="playlist"] li:nth-child(1) .tag');
  assert.match(tag, /Nico · « Mes potes de São Paulo/, `la phrase écrite entre dans la playlist : ${tag}`);
  await shot('4-revelation');

  // Tours 2 à 4 : Thiago, Inès, Sam choisissent, on devine.
  for (let round = 2; round <= 4; round++) {
    await page.click('#next', T);
    await page.waitForSelector('.tile:not([disabled])', T);
    if (round === 2) await shot('5-devinette');
    await page.click('.tile[data-choice="0"]');
    await page.waitForSelector('[data-testid="result"]', T);
  }
  await page.click('#next', T);
  await page.waitForSelector('.scores.ranking', T);
  assert.equal(await page.locator('[data-testid="playlist"] li[data-entry]').count(), 4);
  await shot('6-scores');

  // Mode démo (étape 5, 30 s) : pas d'accueil, le présentateur choisit tout de suite.
  await page.goto(`http://localhost:${PORT}/game/?demo=1`);
  await page.waitForSelector('.pick', T);
  assert.equal(await page.locator('#start').count(), 0);
  assert.deepEqual(errors, []);

  // Dans la réplique Deezer (socle #10) : la tuile de la page Blind tests ouvre #/jeu, le son part dans le lecteur du bas.
  await page.setViewportSize({width: 1280, height: 800});
  await page.goto(`http://localhost:${PORT}/socle/#/blind-test`);
  // La musique doit baisser par dz.duck (l'API du socle, valable pour le SDK comme pour l'extrait) quand l'animateur parle :
  // window.dz est gelé, on observe donc son effet sur le volume du lecteur.
  await page.waitForFunction(() => typeof window.dz?.duck === 'function', null, T);
  await page.evaluate(() => { window.__volumes = []; window.dz.audio.addEventListener('volumechange', () => window.__volumes.push(window.dz.audio.volume)); });
  await page.click('[data-tile="jeu"]', T);
  await page.waitForSelector('#lot-root.game--socle #start', T);
  await shot('7-socle-accueil');
  await page.click('#start');
  await page.waitForFunction(() => [...document.querySelectorAll('.pick img')].every(i => i.complete && i.naturalWidth > 0), null, T);
  await shot('8-socle-choix');
  await page.click('.pick[data-track="3045191821"]');
  await page.waitForFunction(() => String(window.dz.current()?.id) === '3045191821' && window.dz.isPlaying(), null, T);
  await page.waitForSelector('#note', T);
  await page.fill('#note', 'Mes potes de São Paulo');
  await shot('9-socle-reponse');
  await page.click('#send-note');
  await page.waitForSelector('[data-testid="result"]', T);
  await shot('10-socle-revelation');
  await page.waitForSelector('.host[data-speaking="false"]', T);
  const volumes = await page.evaluate(() => window.__volumes);
  assert.ok(volumes.includes(0.25) && volumes.lastIndexOf(1) > volumes.indexOf(0.25), `la musique baisse puis remonte pendant l'animateur : ${JSON.stringify(volumes)}`);
  await page.click('.nav__item[data-nav="accueil"]');
  await page.waitForFunction(() => !window.dz.isPlaying() && window.dz.audio.loop === false && !window.game, null, T);
  assert.deepEqual(errors, []);
  console.log('✅ étape 5 jouée de bout en bout : son du voyage, 4 tours, 4 sons dans la playlist, la phrase du présentateur affichée puis rangée dans la playlist ; mode démo direct ; dans la réplique Deezer, la tuile Blind tests ouvre le jeu et Menina de Vermelho joue dans le lecteur du bas');
} catch (e) {
  await shot('echec').catch(() => {});
  console.error(`❌ ${e.message}`);
  if (errors.length) console.error('Erreurs de la page :', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}

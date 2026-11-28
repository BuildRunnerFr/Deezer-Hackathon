// Story animée d'une proposition en gif 9:16 (540 × 960) : chaque image est dessinée par storyFrame() dans le navigateur,
// envoyée en PNG directement à ffmpeg (aucun fichier temporaire), palette calculée sur toute la boucle, durée bornée par -t.
// Plus une image fixe 1080 × 1920 en jpg au moment où tout est visible. Le module doit exporter storyFrame et STORY_LOOP_S.
// Usage (application lancée) : node track1/scripts/map/story-gif.mjs http://localhost:3000 g <dossier de sortie> [ips] [instant fixe]
// Demande ffmpeg dans le PATH et Playwright dans track1 (PLAYWRIGHT_CHROMIUM_PATH pour un Chromium déjà installé).
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const { chromium } = createRequire(new URL('../../package.json', import.meta.url))('playwright');
const [base = 'http://localhost:3000', L = 'g', outDir = '.', fps = '12', stillAt = '4.3'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 600, height: 1000 } });
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`${base}/socle/#/galaxie`);
const loop = await p.evaluate(async (L) => {
  const mod = await import(`/map/perso-${L}.js?v=${Date.now()}`);
  const { buildPerso } = await import('/map/perso.js');
  const { hexA } = await import('/map/draw.js');
  const { colors, fonts } = await import('/brand/kit/tokens.js');
  await Promise.all([document.fonts.load(`800 100px ${fonts.title}`), document.fonts.load(`700 40px ${fonts.ui}`)]);
  const data = await (await fetch('/map/data/map.json')).json();
  data.byId = new Map(data.nodes.map((n, i) => [n.id, i]));
  const xs = data.nodes.map((n) => n.x), ys = data.nodes.map((n) => n.y);
  data.bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  const model = buildPerso(data, (await (await fetch('/map/data/perso.json')).json()).artists);
  const img = (src) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
  const covers = new Map();
  await Promise.all(model.idxs.map(async (i) => covers.set(i, await img(`/map/data/covers/${data.nodes[i].c}.jpg`))));
  const logo = await img('/brand/logo-horizontal-blanc.png');
  const h = { N: data.nodes, data, colors, fonts, hexA, logo, cover: (i) => covers.get(i) || null };
  window.__frame = (t, w, hh, type, q) => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
    const c = cv.getContext('2d'); c.scale(w / 1080, hh / 1920);
    mod.storyFrame(c, model, h, t);
    return cv.toDataURL(type, q);
  };
  return mod.STORY_LOOP_S;
}, L);
const n = Math.round(loop * Number(fps));
const gif = `${outDir}/story-${L.toUpperCase()}.gif`;
const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', fps, '-i', '-', '-t', String(loop),
  '-filter_complex', 'split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', '-loop', '0', gif], { stdio: ['pipe', 'inherit', 'inherit'] });
for (let k = 0; k < n; k++) {
  const url = await p.evaluate(([t]) => window.__frame(t, 540, 960, 'image/png'), [k / Number(fps)]);
  if (!ff.stdin.write(Buffer.from(url.split(',')[1], 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
}
ff.stdin.end();
await new Promise((r) => ff.on('close', r));
const still = await p.evaluate(([t]) => window.__frame(t, 1080, 1920, 'image/jpeg', 0.88), [Number(stillAt)]);
fs.writeFileSync(`${outDir}/story-${L.toUpperCase()}.jpg`, Buffer.from(still.split(',')[1], 'base64'));
console.log(`${n} images, boucle ${loop} s →`, gif, (fs.statSync(gif).size / 1e6).toFixed(2), 'Mo');
await b.close();

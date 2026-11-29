// Parcourt les pages du guide de marque Frontify, capture, textes, requêtes.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const OUT = process.argv[2];
const START = process.argv.slice(3);
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const reqs = new Map();
page.on('response', r => { const u = r.url(); if (!reqs.has(u)) reqs.set(u, { ct: r.headers()['content-type'] || '', s: r.status(), from: page.url() }); });
const seen = new Set(); const queue = [...START];
let accepted = false;
while (queue.length && seen.size < 80) {
  const url = queue.shift(); const key = url.split('#')[0];
  if (seen.has(key)) continue; seen.add(key);
  try {
    await page.goto(key, { waitUntil: 'networkidle', timeout: 60000 });
  } catch (e) { console.log('timeout', key); }
  if (!accepted) { const b = await page.$('text=Reject non-essential'); if (b) { await b.click(); await page.waitForTimeout(500); } accepted = true; }
  // défilement pour charger les images paresseuses
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 250)); } window.scrollTo(0, 0); });
  await page.waitForTimeout(1500);
  const slug = key.replace('https://deezerbrand.com/', '').replace(/[^a-z0-9]+/gi, '_') || 'home';
  await page.screenshot({ path: path.join(OUT, slug + '.png'), fullPage: true });
  fs.writeFileSync(path.join(OUT, slug + '.txt'), await page.evaluate(() => document.body.innerText));
  const links = await page.$$eval('a', as => as.map(a => a.href));
  for (const l of links) { const k = l.split('#')[0]; if (/deezerbrand\.com\/(document\/(88|132)|hub)/.test(k) && !seen.has(k)) queue.push(k); }
  console.log('ok', slug);
}
fs.writeFileSync(path.join(OUT, 'reqs.json'), JSON.stringify([...reqs].map(([u, v]) => ({ u, ...v })), null, 1));
await browser.close();

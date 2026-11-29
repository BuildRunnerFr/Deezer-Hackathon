// Parcourt les pages hash du guide Frontify + menu Resources.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const OUT = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const reqs = new Map();
const pages = ['overview-1','logo-1','colours','typography-1','photography','illustrations','motion-1','shapes','tone-of-voice'];
async function grab(url, slug) {
  const page = await ctx.newPage();
  page.on('response', r => { const u = r.url(); if (!reqs.has(u)) reqs.set(u, { ct: r.headers()['content-type'] || '', s: r.status(), from: slug }); });
  await page.goto(url, { waitUntil: 'networkidle', timeout: 90000 }).catch(() => console.log('timeout', slug));
  const b = await page.$('text=Reject non-essential'); if (b) { await b.click().catch(()=>{}); }
  await page.waitForTimeout(2000);
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 300)); } window.scrollTo(0, 0); });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(OUT, slug + '.png'), fullPage: true });
  fs.writeFileSync(path.join(OUT, slug + '.txt'), await page.evaluate(() => document.body.innerText));
  // couleurs calculées et liens de téléchargement
  const extra = await page.evaluate(() => {
    const hex = new Set();
    document.querySelectorAll('*').forEach(e => { const s = getComputedStyle(e).backgroundColor; if (s && s !== 'rgba(0, 0, 0, 0)') hex.add(s); });
    const links = [...document.querySelectorAll('a')].map(a => a.href + ' | ' + a.innerText.trim().slice(0, 50));
    return { bgs: [...hex], links };
  });
  fs.writeFileSync(path.join(OUT, slug + '.extra.json'), JSON.stringify(extra, null, 1));
  if (slug === 'overview-1') {
    const r = await page.$('button:has-text("Resources")'); if (r) { await r.click(); await page.waitForTimeout(800);
      const ml = await page.$$eval('a', as => as.map(a => a.href + ' | ' + a.innerText.trim().slice(0, 50)));
      fs.writeFileSync(path.join(OUT, 'resources-menu.txt'), ml.join('\n')); }
  }
  await page.close();
  console.log('ok', slug);
}
for (const p of pages) await grab(`https://deezerbrand.com/document/88#/-/${p}`, p);
fs.writeFileSync(path.join(OUT, 'reqs.json'), JSON.stringify([...reqs].map(([u, v]) => ({ u, ...v })), null, 1));
await browser.close();

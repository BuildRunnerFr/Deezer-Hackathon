// Enregistre le corps des réponses utiles (polices, svg, images, vidéos, css) pendant la visite.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
const OUT = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const index = [];
const seen = new Set();
const pages = ['overview-1','logo-1','colours','typography-1','photography','illustrations','motion-1','shapes','tone-of-voice'].map(p => [`https://deezerbrand.com/document/88#/-/${p}`, p]);
pages.push(['https://deezerbrand.com/document/127', 'logo-library'], ['https://deezerbrand.com/', 'home']);
function kind(ct, u) {
  if (/font|\.ttf|\.woff|\.otf/.test(ct + u)) return 'polices';
  if (ct.includes('svg')) return 'svg';
  if (ct.includes('video')) return 'videos';
  if (ct.startsWith('image/')) return 'images';
  if (ct.includes('css') && /frontify-artifacts|deezer/.test(u)) return 'css';
  if (/frontify-enterprise-files-eu\/deezer/.test(u)) return 'images';
  return null;
}
for (const [url, slug] of pages) {
  const page = await ctx.newPage();
  page.on('response', async r => {
    const u = r.url(); const ct = r.headers()['content-type'] || '';
    const k = kind(ct, u); if (!k) return;
    const base = u.split('?')[0]; const key = base + (u.includes('format=woff') ? 'woff' : '') ;
    if (seen.has(key)) return; seen.add(key);
    try {
      const body = await r.body();
      let name = base.split('/').pop() || 'f';
      if (u.includes('/api/font-file/')) name = 'font-file-' + base.split('/').pop() + '.woff';
      if (u.includes('brand-essentials-font-file')) name = 'essentials-' + base.split('/').pop() + '.ttf';
      if (!/\.[a-z0-9]{2,5}$/i.test(name)) name += '.' + (ct.split('/')[1] || 'bin').split(';')[0].replace('svg+xml', 'svg');
      const dir = path.join(OUT, k); fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, name), body);
      index.push({ page: slug, kind: k, file: path.join(k, name), url: u.split('?')[0], bytes: body.length });
    } catch {}
  });
  await page.goto(url, { waitUntil: 'networkidle', timeout: 90000 }).catch(() => console.log('timeout', slug));
  const b = await page.$('text=Reject non-essential'); if (b) await b.click().catch(() => {});
  await page.waitForTimeout(2000);
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 350)); } });
  await page.waitForTimeout(4000);
  if (slug === 'logo-library') { await page.screenshot({ path: path.join(OUT, 'captures', 'logo-library.png'), fullPage: true }); fs.writeFileSync(path.join(OUT, 'captures', 'logo-library.txt'), await page.evaluate(() => document.body.innerText)); }
  await page.close(); console.log('ok', slug, index.length);
}
fs.writeFileSync(path.join(OUT, 'index-fichiers.json'), JSON.stringify(index, null, 1));
await browser.close();

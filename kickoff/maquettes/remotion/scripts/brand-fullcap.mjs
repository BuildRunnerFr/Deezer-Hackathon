import { chromium } from 'playwright';
const OUT = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
for (const p of ['overview-1','logo-1','colours','typography-1','photography','illustrations','motion-1','shapes','tone-of-voice']) {
  const page = await ctx.newPage();
  await page.goto(`https://deezerbrand.com/document/88#/-/${p}`, { waitUntil: 'networkidle', timeout: 90000 }).catch(()=>{});
  const b = await page.$('text=Reject non-essential'); if (b) await b.click().catch(()=>{});
  await page.waitForTimeout(1500);
  const h = await page.evaluate(() => { let best = document.scrollingElement.scrollHeight; document.querySelectorAll('*').forEach(e => { const s = getComputedStyle(e).overflowY; if ((s === 'auto' || s === 'scroll') && e.scrollHeight > best) best = e.scrollHeight; }); return best; });
  const H = Math.min(h + 200, 30000);
  await page.setViewportSize({ width: 1440, height: H });
  await page.waitForTimeout(6000);
  await page.screenshot({ path: `${OUT}/${p}.png`, fullPage: true });
  console.log(p, H);
  await page.close();
}
await browser.close();

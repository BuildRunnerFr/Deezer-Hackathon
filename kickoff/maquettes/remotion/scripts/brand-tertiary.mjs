import { chromium } from 'playwright';
import fs from 'node:fs';
const OUT = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('https://deezerbrand.com/document/88#/-/colours', { waitUntil: 'networkidle' });
const b = await page.$('text=Reject non-essential'); if (b) await b.click();
await page.waitForTimeout(2000);
const t = page.getByText('Tertiary colour palette').or(page.getByText('Tertiary colours')).first();
await t.scrollIntoViewIfNeeded(); await page.waitForTimeout(1500);
const names = ['Purple','Pink','Red','Orange','Acid','Teal','Blue','Grey'];
const res = {};
for (const n of names) {
  const els = page.getByText(n, { exact: true });
  const c = await els.count();
  // dernier élément cliquable portant le nom (section tertiaire)
  for (let i = c - 1; i >= 0; i--) { try { await els.nth(i).click({ timeout: 2000 }); break; } catch {} }
  await page.waitForTimeout(1200);
  const info = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('*').forEach(e => { const r = e.getBoundingClientRect(); if (r.width > 20 && r.height > 20 && r.top > 0 && r.bottom < innerHeight) { const s = getComputedStyle(e).backgroundColor; if (s !== 'rgba(0, 0, 0, 0)') out.push(s + ' ' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); } });
    const txt = document.body.innerText.match(/#[0-9A-F]{6}/gi);
    return { out, hex: [...new Set(txt || [])] };
  });
  res[n] = info;
  await page.screenshot({ path: `${OUT}/colours-tertiary-${n}.png` });
}
fs.writeFileSync(`${OUT}/colours-tertiary.json`, JSON.stringify(res, null, 1));
await browser.close();

import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('https://deezerbrand.com/document/88', { waitUntil: 'networkidle' });
const out = await page.evaluate(() => [...document.querySelectorAll('a,button,[role=link],[role=tab]')].map(e => `${e.tagName} ${e.getAttribute('href')||''} | ${e.innerText.trim().slice(0,40)}`));
console.log(out.join('\n'));
await browser.close();

// Client Deezer API : cache disque, limite ~9 req/s, nouvelle tentative sur quota (code 4).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const CACHE = new URL('../cache/api/', import.meta.url).pathname;
fs.mkdirSync(CACHE, { recursive: true });
let last = 0; const GAP = 115;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let chain = Promise.resolve();
function slot() { const p = chain.then(async () => { const w = last + GAP - Date.now(); if (w > 0) await sleep(w); last = Date.now(); }); chain = p; return p; }
export async function dz(endpoint, { cache = true } = {}) {
  const key = crypto.createHash('md5').update(endpoint).digest('hex');
  const f = path.join(CACHE, key + '.json');
  if (cache && fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  for (let attempt = 0; attempt < 6; attempt++) {
    await slot();
    try {
      const r = await fetch('https://api.deezer.com' + endpoint);
      const j = await r.json();
      if (j.error) { if (j.error.code === 4) { await sleep(5000); continue; } if (j.error.code === 800) return null; throw new Error(JSON.stringify(j.error)); }
      if (cache) fs.writeFileSync(f, JSON.stringify(j));
      return j;
    } catch (e) { if (attempt === 5) throw e; await sleep(1500); }
  }
}
export async function download(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return dest;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  for (let a = 0; a < 4; a++) {
    try { const r = await fetch(url); if (!r.ok) throw new Error(r.status); fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer())); return dest; }
    catch (e) { if (a === 3) { console.warn('échec', url, e.message); return null; } await sleep(1000); }
  }
}
export async function pool(items, n, fn) { let i = 0; const out = []; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } })); return out; }

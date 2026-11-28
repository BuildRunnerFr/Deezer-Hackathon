// Client de l'API publique Deezer (api.deezer.com, sans clé) pour fabriquer la carte.
// Cache disque dans data/map/cache/api/ (jamais dans git), environ 9 requêtes par seconde,
// nouvelle tentative quand le quota est atteint (code d'erreur 4).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Dossier des données de la carte : data/map/ à la racine du dépôt.
export const DATA = fileURLToPath(new URL('../../../data/map/', import.meta.url));
const CACHE = path.join(DATA, 'cache', 'api');
fs.mkdirSync(CACHE, { recursive: true });

let last = 0;
const GAP = 115;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let chain = Promise.resolve();
function slot() {
  const p = chain.then(async () => {
    const wait = last + GAP - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
  });
  chain = p;
  return p;
}

export async function dz(endpoint, { cache = true } = {}) {
  const key = crypto.createHash('md5').update(endpoint).digest('hex');
  const file = path.join(CACHE, key + '.json');
  if (cache && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  for (let attempt = 0; attempt < 6; attempt++) {
    await slot();
    try {
      const r = await fetch('https://api.deezer.com' + endpoint);
      const j = await r.json();
      if (j.error) {
        if (j.error.code === 4) { await sleep(5000); continue; }
        if (j.error.code === 800) return null; // ressource absente
        throw new Error(JSON.stringify(j.error));
      }
      if (cache) fs.writeFileSync(file, JSON.stringify(j));
      return j;
    } catch (e) {
      if (attempt === 5) throw e;
      await sleep(1500);
    }
  }
  return null;
}

export async function download(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return dest;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  for (let a = 0; a < 4; a++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(String(r.status));
      fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
      return dest;
    } catch (e) {
      if (a === 3) { console.warn('échec', url, e.message); return null; }
      await sleep(1000);
    }
  }
  return null;
}

// Lance fn sur chaque élément, n à la fois, en gardant l'ordre des résultats.
export async function pool(items, n, fn) {
  let i = 0;
  const out = [];
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

export const readJson = (name, fallback) => {
  const file = path.join(DATA, name);
  if (fallback !== undefined && !fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};
export const writeJson = (name, value) => fs.writeFileSync(path.join(DATA, name), JSON.stringify(value));

// Mise en chauffe du socle avant le pitch : joue une fois, en ligne, toutes les requêtes du fil vers le relais du
// serveur (/socle/api/…, /socle/img, et le MP3 de chaque extrait par /socle/preview/<id>.mp3). Le serveur garde les
// réponses dans data/socle/cache/ et les MP3 dans data/map/previews/ : dans la salle, si l'API Deezer refuse (quota partagé) ou tarde, elles resservent.
// Usage (serveur lancé) : node track1/scripts/socle/chauffe.mjs [--url http://localhost:3000]
// Liste des requêtes : data/socle/fil-requetes.json (hors git, dans l'archive de données).
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const args = process.argv.slice(2);
const at = args.indexOf('--url');
const base = (at >= 0 ? args[at + 1] : 'http://localhost:3000').replace(/\/$/, '');
const listFile = fileURLToPath(new URL('../../../data/socle/fil-requetes.json', import.meta.url));
let list;
try { list = JSON.parse(readFileSync(listFile, 'utf8')); }
catch { console.error(`Liste absente : ${listFile} (elle vient de l'archive de données).`); process.exit(1); }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Titres joués par le fil : ceux de la liste, plus le voyage de démo du lot trajet s'il est là (data/trajet*).
const ids = new Set((list.api || []).map((p) => /^track\/(\d+)$/.exec(p)?.[1]).filter(Boolean));
const read = (rel) => { try { return JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${rel}`, import.meta.url)), 'utf8')); } catch { return null; } };
for (const k of Object.keys(read('trajet/titres-complets.json') || {})) if (/^\d+$/.test(k)) ids.add(k);
for (const t of read('trajet-demo.json')?.tracks || []) if (/^\d+$/.test(String(t.id))) ids.add(String(t.id));
const paths = [];
for (const p of list.api || []) paths.push(`/socle/api/${p}`);
// Le MP3 de chaque extrait, gardé dans data/map/previews/ (magasin commun avec le lot carte) : le son sans l'API.
for (const id of ids) { if (!list.api?.includes(`track/${id}`)) paths.push(`/socle/api/track/${id}`); paths.push(`/socle/preview/${id}.mp3`); }
for (const p of list.img || []) paths.push(p);

const failed = [];
let done = 0;
for (const p of paths) {
  try {
    const r = await fetch(base + p, {signal: AbortSignal.timeout(15_000)});
    const body = Buffer.from(await r.arrayBuffer());
    const quota = body.length < 600 && /Quota limit exceeded|"quota"/.test(body.toString('utf8'));
    if (!r.ok || quota) failed.push(`${r.status}${quota ? ' quota' : ''} ${p}`); else done++;
  } catch (e) { failed.push(`${e.name} ${p}`); }
  // Moins de 10 appels par seconde : le quota de l'API est de 50 par 5 s et par adresse.
  if (!p.startsWith('/socle/img')) await wait(160);
}
console.log(`Chauffe : ${done}/${paths.length} réponses gardées (${base}).`);
if (failed.length) {
  console.log(`${failed.length} en échec, relancer la commande dans une minute :`);
  for (const f of failed.slice(0, 20)) console.log('  ' + f);
  process.exitCode = 1;
}

// Étape 5 (projeté ML) : l'extrait de 30 s du titre phare de chaque artiste, pour l'embedding audio (clap_embed.py).
// Lit data/map/map.json, écrit data/map/previews/<trackId>.mp3 (jamais dans git).
// L'URL d'un extrait expire après environ 15 min : on redemande /track/<id> sans cache et on télécharge aussitôt.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, dz, download, pool, readJson } from './dz.mjs';

const map = readJson('map.json');
const dir = path.join(DATA, 'previews');
fs.mkdirSync(dir, { recursive: true });
const todo = map.nodes.filter((n) => n.tid && !fs.existsSync(path.join(dir, `${n.tid}.mp3`)));
console.log(`extraits : ${map.nodes.length - todo.length} déjà là, ${todo.length} à télécharger`);
let done = 0, missing = 0;
await pool(todo, 4, async (n) => {
  const t = await dz(`/track/${n.tid}`, { cache: false });
  if (t?.preview) await download(t.preview, path.join(dir, `${n.tid}.mp3`));
  else missing++;
  if (++done % 250 === 0) console.log('extraits', done, '/', todo.length);
});
console.log(`extraits : fini, ${missing} titres sans extrait`);

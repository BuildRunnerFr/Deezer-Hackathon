// Construit l'index mélodique local du fredonnement : data/hum/index.json (racine du dépôt, ignoré par git).
// Titres : le titre phare de chaque artiste de la galaxie (data/map/map.json, `npm run map:build`), plus le 2e titre
// des artistes les plus suivis (data/map/cache/layout-tops.json), plus Menina de Vermelho et ~25 titres connus.
// Pour chaque titre : GET https://api.deezer.com/track/{id}, téléchargement immédiat de l'extrait de 30 s (son URL
// expire au bout d'environ 15 min), décodage (mpg123-decoder, WASM), courbe de hauteur par saillance harmonique.
// Reprenable : chaque courbe est gardée dans data/hum/contours/<id>.json ; une relance ne refait que les manquants.
// Au moins 150 ms entre deux appels à l'API Deezer (créneau partagé) ; téléchargements en parallèle (4).
//
// Usage : node scripts/hum/build-index.mjs [--out <dossier hum>] [--map <map.json>] [--max 8000] [--second 0.25] [id ...]
//   --second : part des artistes (les plus suivis) dont on prend aussi le 2e titre. Des identifiants s'ajoutent à la liste ;
//   avec --only 1, seulement eux.
// Données Deezer : usage local pendant le hackathon, jamais commitées.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MPEGDecoder } from 'mpg123-decoder';
import { pitchContour, FRAME_SECONDS } from '../../src/hum/melody.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flags = new Map();
const ids = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith('--')) flags.set(argv[i].slice(2), argv[++i]);
  else if (/^\d+$/.test(argv[i])) ids.push(Number(argv[i]));
}
const outDir = resolve(flags.get('out') ?? resolve(here, '../../../data/hum'));
const mapFile = resolve(flags.get('map') ?? resolve(here, '../../../data/map/map.json'));
const MAX = Number(flags.get('max') ?? 8000);
const SECOND = Number(flags.get('second') ?? 0.25);
const contoursDir = join(outDir, 'contours');
const rmvpeDir = join(outDir, 'contours-rmvpe'); // contours RMVPE (scripts/hum/rmvpe.py catalog), préférés quand ils existent

export const STAR = 3045191821; // Menina de Vermelho, MC Menor JP : point d'arrivée du voyage
// Titres fredonnés pendant les essais (data/hum/essais/) : toujours dans l'index.
export const EXTRA_IDS = [1404533132]; // Daddy chocolat, Koba LaD
export const DEFAULT_QUERIES = [
  ['Stromae', 'Alors on danse'], ['Angèle', 'Balance ton quoi'], ['Aya Nakamura', 'Djadja'], ['Indila', 'Dernière danse'],
  ['PNL', 'Au DD'], ['Orelsan', 'La quête'], ['Jul', 'Tchikita'], ['Ninho', 'Jefe'],
  ['MC Kevinho', 'Olha a Explosão'], ['Anitta', 'Envolver'], ['MC Fioti', 'Bum Bum Tam Tam'], ['Jorge Ben Jor', 'Mas que nada'],
  ['Seu Jorge', 'Burguesinha'], ['Elis Regina', 'Águas de Março'], ['Zeca Pagodinho', 'Deixa a vida me levar'],
  ['Central Cee', 'Doja'], ['Headie One', "Ain't It Different"], ['Dave', 'Sprinter'], ['Digga D', 'Woi'],
  ['Amy Winehouse', 'Rehab'], ['Etta James', 'At Last'], ['Nina Simone', 'Feeling Good'], ['Bill Withers', "Ain't No Sunshine"],
  ['Louis Armstrong', 'What a Wonderful World'], ['Aretha Franklin', 'Respect'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let chain = Promise.resolve();
let last = 0;
function apiSlot() { // un appel API à la fois, au moins 150 ms d'écart
  const p = chain.then(async () => { const w = last + 150 - Date.now(); if (w > 0) await sleep(w); last = Date.now(); });
  chain = p;
  return p;
}
async function deezer(path) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await apiSlot();
    const res = await fetch(`https://api.deezer.com${path}`);
    const json = await res.json().catch(() => ({ error: { code: res.status } }));
    if (json.error?.code === 4) { await sleep(5000); continue; } // quota : on patiente
    if (json.error) throw new Error(`Deezer ${path} : ${json.error.message || json.error.code}`);
    return json;
  }
  throw new Error(`Deezer ${path} : quota`);
}

const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
async function resolveQuery([artist, title]) {
  for (const q of [`artist:"${artist}" track:"${title}"`, `${artist} ${title}`]) {
    const res = await deezer(`/search?q=${encodeURIComponent(q)}&limit=10`);
    const hit = (res.data || []).find((t) => t.artist?.name && (norm(t.artist.name).includes(norm(artist)) || norm(artist).includes(norm(t.artist.name))));
    if (hit) return hit.id;
  }
  return null;
}

let priorityIds = [];
const readJson = (f, fallback) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return fallback; } };
const writeAtomic = (f, data) => { writeFileSync(`${f}.tmp`, data); renameSync(`${f}.tmp`, f); };

/** Liste des titres à indexer, dans l'ordre : vedettes de la démo, puis galaxie par nombre de fans décroissant. */
async function trackList() {
  if (flags.has('only')) return ids;
  const resolvedFile = join(outDir, 'resolved.json');
  const resolved = readJson(resolvedFile, {});
  const list = [STAR, ...EXTRA_IDS, ...ids];
  for (const q of DEFAULT_QUERIES) {
    const key = q.join(' — ');
    if (!(key in resolved)) { try { resolved[key] = await resolveQuery(q); } catch { continue; } }
    if (resolved[key]) list.push(resolved[key]); else console.warn(`introuvable : ${key}`);
  }
  writeAtomic(resolvedFile, JSON.stringify(resolved, null, 1));
  priorityIds = [...list]; // titres de la démo : cherchés d'abord entre eux (MelodyIndex.priority)
  if (!existsSync(mapFile)) { console.warn(`pas de galaxie (${mapFile}) : lance « npm run map:build » dans track1/`); return list; }
  const map = readJson(mapFile, { nodes: [] });
  const tops = readJson(join(dirname(mapFile), 'cache', 'layout-tops.json'), { nodes: [] });
  const second = new Map(tops.nodes.map((n) => [n.id, n.tracks?.[1]?.id]));
  const nodes = [...map.nodes].filter((n) => n.tid).sort((a, b) => (b.f || 0) - (a.f || 0));
  for (const n of nodes) list.push(n.tid);
  const popular = nodes.slice(0, Math.round(nodes.length * SECOND));
  for (const n of popular) if (second.get(n.id)) list.push(second.get(n.id));
  return [...new Set(list)].slice(0, MAX);
}

const decoder = new MPEGDecoder();
await decoder.ready;
function toMono({ channelData, sampleRate }) {
  const n = channelData[0]?.length ?? 0;
  const mono = new Float32Array(n);
  for (const ch of channelData) for (let i = 0; i < n; i++) mono[i] += ch[i] / channelData.length;
  return { mono, sampleRate };
}

async function contourOf(id) {
  const file = join(contoursDir, `${id}.json`);
  if (existsSync(file)) return readJson(file, null);
  let entry;
  try {
    const t = await deezer(`/track/${id}`);
    if (!t.preview) entry = { trackId: id, error: 'no_preview' };
    else {
      const res = await fetch(t.preview); // tout de suite après /track : l'URL expire
      if (!res.ok) throw new Error(`extrait HTTP ${res.status}`);
      const mp3 = new Uint8Array(await res.arrayBuffer());
      const { mono, sampleRate } = toMono(decoder.decode(mp3));
      decoder.reset();
      if (mono.length < sampleRate * 5) entry = { trackId: id, error: 'short_preview' };
      else {
        const c = pitchContour(mono, sampleRate, { method: 'salience' });
        entry = { trackId: t.id, title: t.title, artist: t.artist.name, contour: c.map((v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null)) };
      }
    }
  } catch (e) {
    return { trackId: id, error: e.message, transient: true }; // pas mis en cache : retenté à la prochaine relance
  }
  writeFileSync(file, JSON.stringify(entry));
  return entry;
}

function writeIndex(entries) {
  let rmvpe = 0;
  const tracks = entries.filter((e) => e && e.contour).map((e) => {
    const r = readJson(join(rmvpeDir, `${e.trackId}.json`), null);
    const voiced = r?.contour ? r.contour.filter((v) => v !== null).length : 0;
    const contour = voiced >= 100 ? (rmvpe++, r.contour) : e.contour; // RMVPE si au moins 4 s de voix détectée
    return { trackId: e.trackId, title: e.title, artist: e.artist, contours: [contour] };
  });
  const have = new Set(tracks.map((t) => t.trackId));
  const priority = priorityIds.filter((id) => have.has(id));
  const index = { version: 1, builtAt: new Date().toISOString(), frameSeconds: FRAME_SECONDS, rmvpe, priority, tracks };
  writeAtomic(join(outDir, 'index.json'), JSON.stringify(index)); // null = non voisé ; matchHum accepte null
  return tracks.length;
}

async function main() {
  mkdirSync(contoursDir, { recursive: true });
  writeFileSync(join(outDir, 'README.txt'), readme());
  const list = await trackList();
  writeAtomic(join(outDir, 'tracklist.json'), JSON.stringify(list)); // ordre de priorité, lu par rmvpe.py catalog
  console.log(`${list.length} titres à indexer → ${outDir}`);
  const entries = new Array(list.length);
  let next = 0, done = 0, errors = 0;
  const started = Date.now();
  async function worker() {
    while (next < list.length) {
      const i = next++;
      entries[i] = await contourOf(list[i]);
      if (entries[i]?.error) errors++;
      if (++done % 100 === 0) {
        const n = writeIndex(entries);
        const rate = done / ((Date.now() - started) / 1000);
        console.log(`${done}/${list.length} (${n} indexés, ${errors} sans courbe), ${rate.toFixed(1)} titres/s, reste ~${Math.round((list.length - done) / rate / 60)} min`);
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  decoder.free();
  const n = writeIndex(entries);
  const rm = readJson(join(outDir, 'index.json'), {}).rmvpe ?? 0;
  console.log(`${n} titres indexés (${rm} par RMVPE, les autres par saillance ; ${errors} sans courbe) → ${join(outDir, 'index.json')}`);
}

function readme() {
  return [
    'Données Deezer, usage local pendant le hackathon Deezer × Unaite.',
    'Ni redistribution ni publication : ce dossier est ignoré par git et ne doit jamais être commité.',
    '',
    'index.json      courbes mélodiques des extraits de 30 s (demi-tons relatifs, trames de 40 ms, null = non voisé),',
    '                lues par track1/src/hum/melody.ts (matchHum) via POST /api/hum.',
    'contours/       cache par titre, courbe par saillance harmonique (une relance ne refait que les manquants).',
    'contours-rmvpe/ cache par titre, courbe RMVPE (voix chantée isolée par un modèle préentraîné), préférée à la saillance.',
    'tracklist.json  titres dans l\'ordre de priorité (démo, puis galaxie par nombre de fans).',
    'py/             environnement Python local (uv) pour RMVPE.',
    'resolved.json   identifiants Deezer des titres connus ajoutés à la galaxie.',
    '',
    'Reconstruire (depuis track1/) :',
    '  npm run map:build                        # la galaxie, data/map/map.json (~15 min la première fois)',
    '  node scripts/hum/build-index.mjs         # reprenable ; options --max 8000 --second 0.25 --out <dossier>',
    '  # RMVPE (depuis la racine du dépôt) : environnement puis calcul, reprenable, puis relancer build-index pour assembler',
    '  ~/bin/uv venv data/hum/py --python 3.12 && ~/bin/uv pip install --python data/hum/py/bin/python rmvpe-onnx==0.2.3 soundfile',
    '  data/hum/py/bin/python track1/scripts/hum/rmvpe.py catalog --workers 8',
    '  node scripts/hum/essais.mjs              # rangs réels des fredonnements enregistrés dans data/hum/essais/',
    '  node scripts/hum/calibrate.mjs --n 80    # contrôle : positifs trouvés, faux positifs, temps par recherche',
    '',
  ].join('\n');
}

await main();

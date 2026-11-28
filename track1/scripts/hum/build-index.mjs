// Construit l'index mélodique local du fredonnement : data/hum/index.json (à la racine du dépôt, ignoré par git).
// Pour chaque titre : GET https://api.deezer.com/track/{id}, téléchargement immédiat de l'extrait MP3 de 30 s
// (l'URL du « preview » expire au bout d'environ 15 min), décodage (mpg123-decoder, WASM), courbe de hauteur,
// fenêtres de 12 s tous les 4 s. Au moins 120 ms entre deux appels Deezer.
//
// Usage : node scripts/hum/build-index.mjs [--out <dossier>] [id ...]
//   Sans identifiant : 3045191821 (Menina de Vermelho, MC Menor JP) + une liste de titres connus, résolus par la
//   recherche Deezer puis vérifiés par /track/{id}.
// Les données produites sont des données Deezer : usage local pendant le hackathon, jamais commitées.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MPEGDecoder } from 'mpg123-decoder';
import { pitchContour, FRAME_SECONDS } from '../../src/hum/melody.ts';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const outFlag = args.indexOf('--out');
const outDir = outFlag >= 0 ? resolve(args[outFlag + 1]) : resolve(here, '../../../data/hum');
const ids = args.filter((a, i) => /^\d+$/.test(a) && i !== outFlag + 1).map(Number);

export const STAR = 3045191821; // Menina de Vermelho, MC Menor JP : point d'arrivée du voyage

// Titres connus et variés, plausibles dans la galaxie (recherche « artist:"…" track:"…" »).
export const DEFAULT_QUERIES = [
  ['Stromae', 'Alors on danse'], ['Angèle', 'Balance ton quoi'], ['Aya Nakamura', 'Djadja'], ['Indila', 'Dernière danse'],
  ['PNL', 'Au DD'], ['Orelsan', 'La quête'], ['Jul', 'Tchikita'], ['Ninho', 'Jefe'],
  ['MC Kevinho', 'Olha a Explosão'], ['Anitta', 'Envolver'], ['MC Fioti', 'Bum Bum Tam Tam'], ['Jorge Ben Jor', 'Mas que nada'],
  ['Seu Jorge', 'Burguesinha'], ['Elis Regina', 'Águas de Março'], ['Zeca Pagodinho', 'Deixa a vida me levar'],
  ['Central Cee', 'Doja'], ['Headie One', "Ain't It Different"], ['Dave', 'Sprinter'], ['Digga D', 'Woi'],
  ['Amy Winehouse', 'Rehab'], ['Etta James', 'At Last'], ['Nina Simone', 'Feeling Good'], ['Bill Withers', "Ain't No Sunshine"],
  ['Louis Armstrong', 'What a Wonderful World'], ['Aretha Franklin', 'Respect'],
];

const WINDOW_S = 12;
const HOP_S = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastCall = 0;
async function deezer(path) {
  const wait = lastCall + 150 - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  const res = await fetch(`https://api.deezer.com${path}`);
  if (!res.ok) throw new Error(`Deezer ${path} : HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`Deezer ${path} : ${json.error.message}`);
  return json;
}

const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Recherche stricte puis large ; on n'accepte qu'un résultat dont l'artiste correspond au nom demandé. */
async function resolveQuery([artist, title]) {
  for (const q of [`artist:"${artist}" track:"${title}"`, `${artist} ${title}`]) {
    const res = await deezer(`/search?q=${encodeURIComponent(q)}&limit=10`);
    const hit = (res.data || []).find((t) => norm(t.artist?.name || '').includes(norm(artist)) || norm(artist).includes(norm(t.artist?.name || '')));
    if (hit) return hit.id;
  }
  return null;
}

const decoder = new MPEGDecoder();
await decoder.ready;

function toMono({ channelData, sampleRate }) {
  const n = channelData[0].length;
  const mono = new Float32Array(n);
  for (const ch of channelData) for (let i = 0; i < n; i++) mono[i] += ch[i] / channelData.length;
  return { mono, sampleRate };
}

function windows(contour) {
  const len = Math.round(WINDOW_S / FRAME_SECONDS);
  const hop = Math.round(HOP_S / FRAME_SECONDS);
  const out = [];
  for (let s = 0; s === 0 || s + len <= contour.length; s += hop) out.push(contour.slice(s, s + len));
  return out;
}

/** Par seconde : part de trames voisées et étendue de hauteur (en demi-tons). Sert à repérer le chant. */
function perSecond(contour) {
  const per = Math.round(1 / FRAME_SECONDS);
  const out = [];
  for (let s = 0; s * per < contour.length; s++) {
    const seg = contour.slice(s * per, (s + 1) * per);
    const v = seg.filter(Number.isFinite);
    const span = v.length ? Math.max(...v) - Math.min(...v) : 0;
    out.push({ s, voiced: Math.round((v.length / seg.length) * 100) / 100, span: Math.round(span * 10) / 10 });
  }
  return out;
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  let trackIds = ids;
  if (!trackIds.length) {
    trackIds = [STAR];
    for (const q of DEFAULT_QUERIES) {
      try {
        const id = await resolveQuery(q);
        if (id) trackIds.push(id); else console.warn(`introuvable : ${q.join(' — ')}`);
      } catch (e) { console.warn(`recherche ${q.join(' — ')} : ${e.message}`); }
    }
  }
  const tracks = [];
  const analysis = [];
  for (const id of [...new Set(trackIds)]) {
    try {
      const t = await deezer(`/track/${id}`); // vérification + URL fraîche de l'extrait
      if (!t.preview) { console.warn(`${id} : pas d'extrait`); continue; }
      const mp3 = new Uint8Array(await (await fetch(t.preview)).arrayBuffer());
      const { mono, sampleRate } = toMono(decoder.decode(mp3));
      decoder.reset();
      const contour = pitchContour(mono, sampleRate, { method: 'salience' });
      const voiced = contour.filter(Number.isFinite).length / Math.max(1, contour.length);
      tracks.push({ trackId: t.id, title: t.title, artist: t.artist.name, contours: windows(contour) });
      analysis.push({ trackId: t.id, title: t.title, artist: t.artist.name, seconds: mono.length / sampleRate, voiced, perSecond: perSecond(contour) });
      console.log(`✓ ${t.id} ${t.artist.name} — ${t.title} (${(mono.length / sampleRate).toFixed(1)} s, ${(voiced * 100).toFixed(0)} % voisé)`);
    } catch (e) {
      console.warn(`✗ ${id} : ${e.message}`);
    }
  }
  decoder.free();
  const index = { version: 1, builtAt: new Date().toISOString(), frameSeconds: FRAME_SECONDS, windowSeconds: WINDOW_S, hopSeconds: HOP_S, tracks };
  writeFileSync(join(outDir, 'index.json'), JSON.stringify(index)); // NaN → null en JSON ; matchHum accepte null
  writeFileSync(join(outDir, 'analysis.json'), JSON.stringify(analysis, null, 1));
  writeFileSync(join(outDir, 'README.txt'), [
    'Données Deezer, usage local pendant le hackathon Deezer × Unaite.',
    'Ni redistribution ni publication : ce dossier est ignoré par git et ne doit jamais être commité.',
    'index.json : courbes mélodiques (demi-tons relatifs, trames de 40 ms, null = non voisé) tirées des extraits de 30 s.',
    'analysis.json : par titre et par seconde, part de trames voisées et étendue de hauteur.',
    `Généré par track1/scripts/hum/build-index.mjs le ${index.builtAt}.`, '',
  ].join('\n'));
  console.log(`${tracks.length} titres → ${join(outDir, 'index.json')}`);
}

await main();

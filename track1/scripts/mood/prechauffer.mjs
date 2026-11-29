// Lot humeur (#28) : met en cache ce que Gemini comprend des phrases de démo (data/mood/trajectoires.json), pour que la
// démo ne dépende ni du quota ni du réseau. Un appel réel au plus par phrase ; une phrase déjà gardée n'en fait aucun.
//   node --env-file-if-exists=<chemin de track1/.env> track1/scripts/mood/prechauffer.mjs ["autre phrase" …]
// MOOD_DIR remplace data/mood/. Relancer ensuite le serveur s'il tournait déjà.
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {understand, describe, phraseKey, createGeminiGate} from '../../src/mood/trajectory.ts';
import {createJsonStore} from '../../src/room/store.ts';

export const DEMO_PHRASES = [
  'Sport dans une heure',
  'Une playlist triste qui, dans une heure, me motive',
  'partir d\'un gros rap énervé français et finir par de la samba brésilienne plutôt calme',
];

const dir = process.env.MOOD_DIR || fileURLToPath(new URL('../../../data/mood', import.meta.url));
const cache = createJsonStore(join(dir, 'trajectoires.json'), console.error);
const gate = createGeminiGate();
const phrases = process.argv.slice(2).length ? process.argv.slice(2) : DEMO_PHRASES;
let missed = 0;
for (const phrase of phrases) {
  const known = Boolean(cache.get(phraseKey(phrase)));
  const started = Date.now();
  const {trajectory, engine} = await understand(phrase, {
    geminiKey: (process.env.GEMINI_API_KEY || '').trim() || undefined,
    models: (process.env.GEMINI_MODELS || '').split(',').map(m => m.trim()).filter(Boolean).slice(0, 1),
    timeoutMs: 20_000, cache, gate, log: console.error,
  });
  if (engine !== 'gemini') missed++;
  console.log(`${known ? 'déjà gardée' : engine === 'gemini' ? `gardée (${((Date.now() - started) / 1000).toFixed(1)} s)` : 'NON gardée (règles)'} · « ${phrase} » → ${describe(trajectory)}`);
}
// Le magasin écrit 500 ms après le dernier ajout.
await new Promise(r => setTimeout(r, 800));
process.exitCode = missed ? 1 : 0;

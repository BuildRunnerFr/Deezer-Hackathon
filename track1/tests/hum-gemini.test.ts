// Quota Gemini : limiteur partagé et cache par texte normalisé. Gemini est toujours simulé ici : aucun appel réel.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLimiter, geminiCache, geminiKeyOf, GEMINI_PER_MINUTE} from '../src/hum/gemini-guard.ts';
import {guessByLyrics, refine, type RefineDeps} from '../src/hum/refine.ts';
import type {Deezer, TrackInfo} from '../src/hum/contracts.ts';

const track: TrackInfo = {trackId: 3, title: 'Titre deviné', artist: 'X', rank: 1};
const deezer: Deezer = {async track() {return track;}, async trackDetails() {return track;}, async search() {return [track];}, async related() {return [];}, async searchArtist() {return [];}, async artistTop() {return [];}};
const answer = (body: unknown) => Response.json({candidates: [{content: {parts: [{text: JSON.stringify(body)}]}}]});
function fake(calls: string[], respond = () => answer({paroles_devinees: [{titre: 'Titre deviné', artiste: 'X'}]})): typeof fetch {
  return (async (url: any) => {calls.push(String(url)); return respond();}) as typeof fetch;
}
function tempFile(t: any) {
  const dir = mkdtempSync(join(tmpdir(), 'gemini-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return join(dir, 'cache.jsonl');
}

test('limiteur : 12 appels par minute au plus, puis de nouveau après la fenêtre ; pause après un refus de quota', () => {
  let now = 0;
  const limiter = createLimiter(GEMINI_PER_MINUTE, () => now);
  assert.equal(GEMINI_PER_MINUTE, 12);
  assert.equal(Array.from({length: 20}, () => limiter.tryTake()).filter(Boolean).length, 12);
  now = 59_999; assert.equal(limiter.tryTake(), false);
  now = 60_000; assert.equal(limiter.tryTake(), true);
  limiter.refused(); now += 59_999; assert.equal(limiter.tryTake(), false);
  now += 1; assert.equal(limiter.tryTake(), true);
});

test('au-delà du quota : aucune requête et réponse immédiate, la précision repasse aux règles locales', async t => {
  const calls: string[] = [];
  const deps: RefineDeps = {deezer, geminiKey: 'k', fetch: fake(calls), limiter: createLimiter(0)};
  const started = Date.now();
  assert.deepEqual(await guessByLyrics('des mots chantés pour un essai', deps), []);
  const r = await refine('plutôt du rap récent', [], deps);
  assert.equal(r.engine, 'rules'); assert.equal(calls.length, 0); assert.ok(Date.now() - started < 1500);
});

test('un refus de quota (429) coupe les appels suivants', async () => {
  const calls: string[] = [];
  const deps: RefineDeps = {deezer, geminiKey: 'k', fetch: fake(calls, () => new Response('{}', {status: 429})), limiter: createLimiter(), models: ['modele-un', 'modele-deux']};
  await guessByLyrics('des mots chantés pour un essai', deps);
  await guessByLyrics('d’autres mots chantés pour un essai', deps);
  assert.equal(calls.length, 1);
});

test('cache par texte normalisé : même phrase à la casse, aux accents et à la ponctuation près = une seule requête, gardée sur disque', async t => {
  assert.equal(geminiKeyOf('paroles', 'Des mots, CHANTÉS !'), geminiKeyOf('paroles', 'des mots chantes'));
  const file = tempFile(t);
  const calls: string[] = [];
  const deps: RefineDeps = {deezer, geminiKey: 'k', fetch: fake(calls), cache: geminiCache(file), limiter: createLimiter()};
  const first = await guessByLyrics('Des mots chantés, pour un essai !', deps);
  const again = await guessByLyrics('des mots chantes pour un essai', deps);
  assert.equal(calls.length, 1); assert.deepEqual(again, first); assert.equal(first[0].trackId, 3);
  // Après un redémarrage (cache relu du disque), et même sans aucun quota restant.
  const copy = file + '.copie';
  const {copyFileSync} = await import('node:fs'); copyFileSync(file, copy);
  const later = await guessByLyrics('des mots chantés pour un essai', {...deps, cache: geminiCache(copy), limiter: createLimiter(0)});
  assert.equal(later[0].trackId, 3); assert.equal(calls.length, 1);
});

test('une erreur n’est pas gardée en cache', async t => {
  const calls: string[] = [];
  const cache = geminiCache(tempFile(t));
  await guessByLyrics('encore des mots chantés ici', {deezer, geminiKey: 'k', fetch: fake(calls, () => new Response('{}', {status: 503})), cache});
  await guessByLyrics('encore des mots chantés ici', {deezer, geminiKey: 'k', fetch: fake(calls), cache});
  assert.equal(calls.length, 2);
});

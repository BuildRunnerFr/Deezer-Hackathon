// Paroles chantées, sans réseau ni base : classement de l'index local, puis leur priorité sur la mélodie dans la route.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtempSync, mkdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {rankLyrics, searchLyrics, type LyricHit} from '../src/hum/lyrics.ts';
import {createHumServe, isSung, type HumDeps} from '../src/hum/routes.ts';
import {encodeWav} from '../src/hum/wav.ts';
import type {Candidate, Deezer, TrackInfo} from '../src/hum/contracts.ts';

const SUNG = "Au gré des saisons, des photomathons, je m'abandonne à ces lueurs d'autrefois";
// Paroles inventées pour le test : seule la ligne chantée compte.
const row = (artist: string, title: string, lyrics: string, popularity = 1) => ({artist, title, lyrics, popularity});
const ROWS = [
  row('Fréro Delavega', 'Le chant des sirènes', "Au gré des saisons, des photomatons\nJe m'abandonne à ces lueurs d'autrefois", 900),
  row('Une Reprise', 'Le chant des sirènes (live)', "Au gré des saisons, des photomatons\nJe m'abandonne à ces lueurs d'autrefois", 100),
  row('Autre', 'Autre air', 'au gré des saisons je marche', 500),
];

test('index local : un seul titre qui partage nettement les paroles est sûr, malgré l’orthographe et les reprises', () => {
  const [first, second] = rankLyrics(SUNG, ROWS);
  assert.equal(first.artist, 'Fréro Delavega'); assert.equal(first.sure, true); assert.equal(second.title, 'Autre air'); assert.equal(second.sure, false);
  assert.equal(rankLyrics("je crois qu'à un moment ça fait au gré des saisons des photomathons", ROWS)[0].sure, true);
  // Un refrain répété, ou des paroles que deux titres partagent à égalité : jamais sûr.
  const chorus = [row('Medley', 'Pot-pourri', "où t'es papa où t'es où t'es papa où t'es"), row('B', 'B', 'rien à voir')];
  assert.equal(rankLyrics("où t'es papa où t'es où t'es papa où t'es", chorus)[0].sure, false);
  assert.equal(rankLyrics(SUNG, [ROWS[0], {...ROWS[0], title: 'Même texte, autre titre'}])[0].sure, false);
  assert.deepEqual(rankLyrics('bonjour tout le monde comment allez vous', ROWS), []);
});

test('index local absent : aucun résultat', async () => {
  assert.deepEqual(await searchLyrics(SUNG, join(tmpdir(), 'pas-de-base-ici')), []);
});

test('de vraies paroles, pas trois mots saisis dans un fredonnement', () => {
  assert.equal(isSung(SUNG), true);
  assert.equal(isSung("Tout à l'heure,"), false);
  assert.equal(isSung('la la lalala hmm tadada na na na'), false);
});

const IDS: Record<string, number> = {'Le chant des sirènes': 1, Compassion: 2, 'Titre deviné': 3};
const info = (title: string): TrackInfo => ({trackId: IDS[title], title, artist: title === 'Le chant des sirènes' ? 'Fréro Delavega' : 'X', artistId: IDS[title], cover: 'c', rank: 1});
const byId = (id: number) => Object.keys(IDS).map(info).find(t => t.trackId === id) || null;
const deezer: Deezer = {
  async track(id) {return byId(id);}, async trackDetails(id) {return byId(id);},
  async search(q) {return Object.keys(IDS).filter(t => q.includes(t)).map(info);},
  async related() {return [];}, async searchArtist() {return [];}, async artistTop() {return [];},
};
const compassion: Candidate = {trackId: 2, title: 'Compassion', artist: 'X', confidence: 0.96, source: 'acr'};
const hit = (title: string, sure: boolean): LyricHit => ({artist: title === 'Le chant des sirènes' ? 'Fréro Delavega' : 'X', title, popularity: 1, matched: 8, run: 6, sure});

async function run(t: any, over: Partial<HumDeps>, transcript = SUNG) {
  const repo = mkdtempSync(join(tmpdir(), 'paroles-'));
  mkdirSync(join(repo, 'track1'));
  t.after(() => rmSync(repo, {recursive: true, force: true}));
  const serve = createHumServe({identifyWithAcr: async () => [compassion], identifyWithMelody: async () => [], identifyWithHum2song: async () => [],
    searchLyrics: async () => [], guessByLyrics: async () => [], transcribe: async () => transcript, deezer, env: {HUM_SAVE: '0'}, ...over});
  const form = new FormData();
  form.append('audio', new Blob([new Uint8Array(encodeWav(new Float32Array(4000), 8000))], {type: 'audio/wav'}), 'hum.wav');
  const request = new Request('http://localhost/', {method: 'POST', body: form});
  const req = Object.assign(Readable.from([Buffer.from(await request.arrayBuffer())]), {method: 'POST', headers: {'content-type': request.headers.get('content-type')!}}) as any;
  let text = '';
  await serve({path: '/api/hum', req, res: {statusCode: 200, setHeader() {}, end(b?: string) {text = b || '';}} as any, root: join(repo, 'track1')});
  return JSON.parse(text);
}
const ids = (r: any) => r.candidates.map((c: Candidate) => c.trackId);

test('les paroles priment sur un « trouvé » d’ACRCloud', async t => {
  const r = await run(t, {searchLyrics: async () => [hit('Le chant des sirènes', true)]});
  assert.deepEqual(ids(r), [1, 2]); assert.equal(r.found, true); assert.equal(r.engine, 'paroles'); assert.match(r.why, /paroles/);
  assert.ok(r.candidates[0].confidence > r.candidates[1].confidence);
});

test('Gemini seul : en tête, mais pas affirmé ; ACRCloud reste proposé', async t => {
  const r = await run(t, {guessByLyrics: async () => [info('Titre deviné')]});
  assert.deepEqual(ids(r), [3, 2]); assert.equal(r.found, false);
});

test('aucun titre par les paroles, ou trois mots seulement : la réponse de la mélodie ne change pas', async t => {
  let asked = 0;
  const none = await run(t, {});
  assert.deepEqual(ids(none), [2]); assert.equal(none.found, true);
  const short = await run(t, {searchLyrics: async () => {asked++; return [hit('Le chant des sirènes', true)];}}, "Tout à l'heure,");
  assert.deepEqual(ids(short), [2]); assert.equal(asked, 0);
});

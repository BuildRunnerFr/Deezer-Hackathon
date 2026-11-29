// Latence de /api/hum, sans réseau : transcription fournie par le client, attente écourtée seulement quand deux moteurs
// confirment, limite glissante des appels Deezer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtempSync, mkdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHumServe, confirmed, transcriptWithin, CONFIRMED_BUDGET_MS, type HumDeps} from '../src/hum/routes.ts';
import {createDeezer, type Candidate, type Deezer, type TrackInfo} from '../src/hum/contracts.ts';
import {encodeWav} from '../src/hum/wav.ts';

const info = (id: number): TrackInfo => ({trackId: id, title: `Titre ${id}`, artist: `Artiste ${id}`, artistId: id, cover: 'c', rank: 1});
const deezer: Deezer = {async track(id) {return info(id);}, async trackDetails(id) {return info(id);}, async search() {return [];}, async related() {return [];}, async searchArtist() {return [];}, async artistTop() {return [];}};
const acr = (id: number, confidence: number): Candidate => ({trackId: id, title: `Titre ${id}`, artist: `Artiste ${id}`, confidence, source: 'acr'});

async function run(t: any, over: Partial<HumDeps>, fields: Record<string, string> = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'lat-'));
  mkdirSync(join(repo, 'track1'));
  t.after(() => rmSync(repo, {recursive: true, force: true}));
  const serve = createHumServe({identifyWithAcr: async () => [acr(1, 0.96)], identifyWithMelody: async () => [], identifyWithHum2song: async () => [],
    searchLyrics: async () => [], guessByLyrics: async () => [], transcribe: async () => '', deezer, env: {HUM_SAVE: '0'}, ...over});
  const form = new FormData();
  form.append('audio', new Blob([new Uint8Array(encodeWav(new Float32Array(4000 + Object.keys(fields).length), 8000))], {type: 'audio/wav'}), 'hum.wav');
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const request = new Request('http://localhost/', {method: 'POST', body: form});
  const req = Object.assign(Readable.from([Buffer.from(await request.arrayBuffer())]), {method: 'POST', headers: {'content-type': request.headers.get('content-type')!}}) as any;
  let text = '';
  await serve({path: '/api/hum', req, res: {statusCode: 200, setHeader() {}, end(b?: string) {text = b || '';}} as any, root: join(repo, 'track1')});
  return JSON.parse(text);
}

test('transcription fournie par le client : le serveur ne transcrit pas, et s’en sert', async t => {
  const never = async () => {throw new Error('ne doit pas transcrire');};
  let asked = 0;
  const empty = await run(t, {transcribe: async () => {asked++; return never();}}, {transcript: ''});
  assert.equal(empty.found, true); assert.equal(asked, 0);
  const sung = await run(t, {transcribe: async () => {asked++; return never();}}, {transcript: 'des mots chantés au bord de la rivière'});
  assert.equal(sung.lyrics, 'des mots chantés au bord de la rivière'); assert.equal(asked, 0);
  await run(t, {transcribe: async () => {asked++; return '';}});
  assert.equal(asked, 1); // sans le champ, comme avant
});

test('réponse sans attendre la transcription seulement quand ACRCloud est très sûr et hum2song d’accord', async () => {
  const hum = [{trackId: 1, title: 'Titre 1', artist: 'Artiste 1', score: 0.6}];
  assert.equal(confirmed([acr(1, 0.96)], hum), true);
  assert.equal(confirmed([acr(1, 0.89)], hum), false);
  assert.equal(confirmed([acr(2, 0.96)], hum), false); // ACRCloud seul : on attend les paroles
  assert.equal(confirmed([acr(1, 0.96)], []), false);
  assert.equal(confirmed(null, hum), false);
  assert.equal(CONFIRMED_BUDGET_MS, 3000);
  const slow = new Promise<string>(r => setTimeout(() => r('tard'), 400).unref());
  assert.equal(await transcriptWithin(slow, true, Date.now(), 50), '');
  assert.equal(await transcriptWithin(Promise.resolve('vite'), true, Date.now(), 50), 'vite');
  assert.equal(await transcriptWithin(new Promise(r => setTimeout(() => r('tard'), 80)), false, Date.now(), 10), 'tard');
});

test('Deezer, limite glissante : pas plus d’appels que permis dans 5 s, sans attendre entre eux en dessous', async () => {
  const at: number[] = [];
  const client = createDeezer(async () => {at.push(Date.now()); return {data: []};}, Date.now, 1, 6);
  const started = Date.now();
  await Promise.all([1, 2, 3, 4, 5, 6].map(i => client.search(`q${i}`)));
  assert.ok(Date.now() - started < 400, 'six appels sans attente de 120 ms chacun');
  const seventh = client.search('q7');
  await Promise.race([seventh, new Promise(r => setTimeout(r, 300))]);
  assert.equal(at.length, 6, 'le septième attend la fenêtre suivante');
  await seventh;
  assert.ok(at[6] - at[0] >= 4900, String(at[6] - at[0]));
});

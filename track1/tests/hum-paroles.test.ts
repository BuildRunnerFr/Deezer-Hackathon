// Paroles chantées, sans réseau ni base : classement de l'index local, puis leur priorité sur la mélodie dans la route.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtempSync, mkdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {rankLyrics, searchLyrics, type LyricHit} from '../src/hum/lyrics.ts';
import {stripRequests, titleSung, fragments, searchDeezerText} from '../src/hum/lyrics-search.ts';
import {createHumServe, isSung, type HumDeps} from '../src/hum/routes.ts';
import {encodeWav} from '../src/hum/wav.ts';
import type {Candidate, Deezer, TrackInfo} from '../src/hum/contracts.ts';

// Toutes les paroles de ce fichier sont inventées : le dépôt est public et n'en reproduit aucune vraie.
const SUNG = "Sur le pont de bois les lanternes dansent, je ramasse des cailloux et des plumathes d'argent";
const row = (artist: string, title: string, lyrics: string, popularity = 1) => ({artist, title, lyrics, popularity});
const ORIGINAL = "Sur le pont de bois les lanternes dansent\nJe ramasse des cailloux et des plumates d'argent";
const ROWS = [
  row('Groupe Inventé', 'La chanson des lanternes', ORIGINAL, 900),
  row('Une Reprise', 'La chanson des lanternes (live)', ORIGINAL, 100),
  row('Autre', 'Autre air', 'sur le pont de pierre je marche', 500),
];

test('index local : un seul titre qui partage nettement les paroles est sûr, malgré l’orthographe et les reprises', () => {
  const [first, second] = rankLyrics(SUNG, ROWS);
  assert.equal(first.artist, 'Groupe Inventé'); assert.equal(first.sure, true); assert.equal(second.title, 'Autre air'); assert.equal(second.sure, false);
  assert.equal(rankLyrics("je crois qu'à un moment il dit je ramasse des cailloux et des plumathes", ROWS)[0].sure, true);
  // Un refrain répété, ou des paroles que deux titres partagent à égalité : jamais sûr.
  const chorus = [row('Medley', 'Pot-pourri', 'tourne le vent tourne tourne le vent tourne'), row('B', 'B', 'rien à voir')];
  assert.equal(rankLyrics('tourne le vent tourne tourne le vent tourne', chorus)[0].sure, false);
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

const IDS: Record<string, number> = {'La chanson des lanternes': 1, Compassion: 2, 'Titre deviné': 3};
const info = (title: string): TrackInfo => ({trackId: IDS[title], title, artist: title === 'La chanson des lanternes' ? 'Groupe Inventé' : 'X', artistId: IDS[title], cover: 'c', rank: 1});
const byId = (id: number) => Object.keys(IDS).map(info).find(t => t.trackId === id) || null;
const deezer: Deezer = {
  async track(id) {return byId(id);}, async trackDetails(id) {return byId(id);},
  async search(q) {return Object.keys(IDS).filter(t => q.includes(t)).map(info);},
  async related() {return [];}, async searchArtist() {return [];}, async artistTop() {return [];},
};
const compassion: Candidate = {trackId: 2, title: 'Compassion', artist: 'X', confidence: 0.96, source: 'acr'};
const hit = (title: string, sure: boolean): LyricHit => ({artist: title === 'La chanson des lanternes' ? 'Groupe Inventé' : 'X', title, popularity: 1, matched: 8, run: 6, sure});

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
  const r = await run(t, {searchLyrics: async () => [hit('La chanson des lanternes', true)]});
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
  const short = await run(t, {searchLyrics: async () => {asked++; return [hit('La chanson des lanternes', true)];}}, "Tout à l'heure,");
  assert.deepEqual(ids(short), [2]); assert.equal(asked, 0);
});

test('les demandes dites autour du chant ne sont pas des paroles', () => {
  for (const asked of ["Tu peux m'aider à retrouver ce son s'il te plaît", "Deezer, c'est quoi cette musique déjà ?", 'trouve le son qui fait', "Est-ce que tu peux me parler de ce son ? s'il te plaît"]) {
    assert.equal(isSung(asked), false, asked);
  }
  assert.equal(stripRequests("c'est quoi ce son je ramasse des cailloux bleus"), 'je ramasse des cailloux bleus');
  assert.equal(isSung('je ramasse des cailloux bleus près du moulin'), true);
});

test('titre cité dans le chant, même déformé ; morceaux de quatre mots', () => {
  const words = 'double banks puis une zipette traverse la cour'.split(' ');
  assert.equal(titleSung('Zipette', words), true); assert.equal(titleSung('Double Bang 6', words), true);
  assert.equal(titleSung('Comme avec', 'comme avec toi'.split(' ')), false); assert.equal(titleSung('Banks', words), false);
  assert.ok(fragments(words).every(f => f.split(' ').length === 4)); assert.ok(fragments(words).length <= 8);
});

test('recherche Deezer sur le chant : il faut deux morceaux concordants, ou le titre chanté', async () => {
  const t = (trackId: number, title: string): TrackInfo => ({trackId, title, artist: 'A' + trackId, rank: trackId});
  const fake: Deezer = {...deezer, async search(q) {return [...(q.includes('lanternes') || q.includes('pont') ? [t(5, 'La chanson du soir')] : []), ...(q.includes('cailloux et des plumates') ? [t(6, 'Une fois')] : [])];}};
  const hits = await searchDeezerText('sur le pont de bois les lanternes dansent je ramasse des cailloux et des plumates d argent', fake);
  assert.equal(hits[0].track.trackId, 5); assert.ok(hits[0].votes >= 2); assert.ok(!hits.some(h => h.track.trackId === 6));
});

test('indices concordants : Gemini et la recherche des paroles d’accord → affirmé ; seuls → « peut-être »', async t => {
  const guess = info('Titre deviné');
  const text: Deezer = {...deezer, async search(q) {return q.startsWith('artist:') || q.startsWith('track:') ? deezer.search(q) : [guess];}};
  const agreed = await run(t, {guessByLyrics: async () => [guess], deezer: text});
  assert.equal(agreed.candidates[0].trackId, 3); assert.equal(agreed.found, true);
  const alone = await run(t, {deezer: text});
  assert.equal(alone.candidates[0].trackId, 3); assert.equal(alone.found, false); assert.ok(alone.candidates.some((c: Candidate) => c.trackId === 2));
});

test('un indice faible des paroles ne déloge pas la mélodie : il vient juste après', async t => {
  // « Titre deviné » est cité dans la phrase : un seul indice, faible.
  const text: Deezer = {...deezer, async search(q) {return q.startsWith('artist:') || q.startsWith('track:') ? deezer.search(q) : q === 'devine' || q.startsWith('titre devin') ? [info('Titre deviné')] : [];}};
  const phrase = 'on chante titre devine au bord de la mer ce soir';
  const r = await run(t, {deezer: text}, phrase);
  assert.deepEqual(ids(r), [2, 3]); assert.equal(r.found, true); assert.equal(r.why, undefined);
});

// Lot trajet (#11) : dans la salle du pitch, quinze équipes se partagent le quota de l'API publique Deezer.
// Un refus (« Quota limit exceeded », code 4, souvent en HTTP 200) ne doit jamais être gardé comme une réponse, et
// ce qui est gardé sur disque est resservi sans redemander. Aucun extrait (URL qui expire) n'est gardé.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createOwnTrack, createRelated, createTrackDetails, createTrackSearch} from '../src/plan/tracks.ts';
import {createPlanRoutes} from '../src/plan/routes.ts';

const QUOTA = {error: {type: 'Exception', message: 'Quota limit exceeded', code: 4}};
const reply = (body: unknown) => new Response(JSON.stringify(body), {status: 200, headers: {'content-type': 'application/json'}});
const TRACK = {id: 3045191821, title: 'Menina de Vermelho', duration: 150, preview: 'https://cdnt-preview.dzcdn.net/expire', artist: {id: 286253401, name: 'MC Menor JP'}, album: {id: 9, title: 'Album', md5_image: 'abc'}};

test('détails des titres : un refus de quota n’est pas gardé, une bonne réponse l’est, sans extrait, puis resservie sans réseau', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'quota-'));
  const cachePath = join(dir, 'titres-complets.json');
  let calls = 0;
  let quota = true;
  const fetchImpl = (async () => { calls++; return reply(quota ? QUOTA : TRACK); }) as unknown as typeof fetch;
  const details = createTrackDetails({fetchImpl, cachePath});
  assert.deepEqual(await details([TRACK.id]), [], 'refus : rien de servi');
  assert.equal(existsSync(cachePath), false, 'refus : rien d’écrit');
  quota = false;
  const [d] = await details([TRACK.id]);
  assert.equal(d.duration, 150);
  assert.equal(d.album.md5, 'abc');
  assert.ok(!readFileSync(cachePath, 'utf8').includes('preview'), 'aucune URL d’extrait sur disque');
  // Un nouveau serveur, l'API refuse tout : la réponse gardée est resservie sans appel.
  calls = 0; quota = true;
  const again = createTrackDetails({fetchImpl, cachePath});
  assert.equal((await again([TRACK.id]))[0].title, 'Menina de Vermelho');
  assert.equal(calls, 0);
});

test('détails des titres : quand l’API refuse, on n’insiste pas titre après titre', async () => {
  let calls = 0;
  const fetchImpl = (async () => { calls++; return reply(QUOTA); }) as unknown as typeof fetch;
  const details = createTrackDetails({fetchImpl, parallel: 3});
  assert.deepEqual(await details(Array.from({length: 31}, (_, i) => i + 1)), []);
  assert.equal(calls, 3, 'un seul paquet de trois, pas 31 appels');
});

test('titre propre, artistes proches, recherche : un refus de quota n’est jamais gardé', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'quota-'));
  let quota = true;
  const top = {data: [{id: 77, title: 'Le sien', artist: {id: 5}}]};
  const fetchImpl = (async (url: string) => reply(quota ? QUOTA : String(url).includes('/top') ? top : String(url).includes('/related') ? {data: [{id: 8}]} : {data: [{id: 4, title: 'Mas que nada', rank: 900000, artist: {id: 2, name: 'Sergio Mendes'}}]})) as unknown as typeof fetch;
  const lookup = async () => ({id: 1, title: 'Pas le sien', artist: 'Autre', artistId: 6});
  const own = createOwnTrack({cachePath: join(dir, 'own.json'), fetchImpl, lookup});
  assert.equal(await own(5, 1), null);
  assert.equal(existsSync(join(dir, 'own.json')), false, 'le refus n’a pas été gardé comme « garder le titre de la carte »');
  const related = createRelated({fetchImpl, cachePath: join(dir, 'proches.json')});
  assert.deepEqual(await related(5), []);
  const search = createTrackSearch({fetchImpl, cachePath: join(dir, 'recherches.json')});
  assert.equal(await search('Mas que nada'), null);
  assert.equal(existsSync(join(dir, 'proches.json')) || existsSync(join(dir, 'recherches.json')), false);
  quota = false;
  assert.deepEqual(await own(5, 1), {id: 77, title: 'Le sien'});
  assert.deepEqual(await related(5), [8]);
  assert.equal((await search('Mas que nada'))?.id, 4);
  quota = true; // gardés : resservis malgré le refus
  assert.deepEqual(await createRelated({fetchImpl, cachePath: join(dir, 'proches.json')})(5), [8]);
  assert.equal((await createTrackSearch({fetchImpl, cachePath: join(dir, 'recherches.json')})('Mas que nada'))?.id, 4);
});

test('route /plan/api/tracks : le détail de tout le voyage en une demande', async () => {
  const routes = createPlanRoutes({graph: () => ({nodes: [], byArtist: new Map()}) as never, details: async (ids) => ids.map((id) => ({id, title: `T${id}`, duration: 1, artist: {id: 1, name: 'A'}, album: {id: 1, title: '', md5: ''}}))});
  const r = await routes('/plan/api/tracks', new URL('http://x/plan/api/tracks?id=3&id=abc&id=4'));
  assert.equal(r?.status, 200);
  assert.deepEqual((r?.data as {tracks: {id: number}[]}).tracks.map((t) => t.id), [3, 4]);
});

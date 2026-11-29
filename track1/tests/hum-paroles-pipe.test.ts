// Paroles complètes par l'API GraphQL (faux /api/pipe) : le navigateur lit, le serveur compare et met en cache.
// Paroles inventées, aucun réseau.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHumServe} from '../src/hum/routes.ts';
import {searchLyrics, readLyricsCache} from '../src/hum/lyrics.ts';
import type {Deezer, TrackInfo} from '../src/hum/contracts.ts';

const P: any = await import(new URL('../public/hum/paroles-pipe.js', import.meta.url).href);
const FULL = 'Sur le pont de bois les lanternes dansent\nPlus loin dans la chanson un renard compte les étoiles filantes du matin';
const SUNG = 'un renard compte les étoiles filantes du matin';
const info = (id: number): TrackInfo => ({trackId: id, title: `Titre ${id}`, artist: `Artiste ${id}`, artistId: id, cover: 'c', rank: 1});
const deezer: Deezer = {async track(id) {return info(id);}, async trackDetails(id) {return info(id);}, async search() {return [];}, async related() {return [];}, async searchArtist() {return [];}, async artistTop() {return [];}};

function world(t: any, authenticated = true) {
  const repo = mkdtempSync(join(tmpdir(), 'pipe-'));
  mkdirSync(join(repo, 'track1'));
  t.after(() => rmSync(repo, {recursive: true, force: true}));
  const serve = createHumServe({deezer, env: {}, searchLyrics, guessByLyrics: async () => []});
  const asked: string[] = [];
  const doFetch = async (url: string, init: any = {}) => {
    asked.push(url);
    if (url === '/api/session') return Response.json({authenticated, csrf: 'jeton'});
    if (url === '/api/pipe') { // comme Deezer : le titre 2 a des paroles complètes, les autres non
      assert.equal(init.headers['X-CSRF-Token'], 'jeton');
      const {variables} = JSON.parse(init.body);
      return Response.json({data: Object.fromEntries(Object.entries(variables).map(([k, id]) => [k, {id, lyrics: id === '2' ? {text: FULL} : null}])), errors: [{message: 'x'}]});
    }
    const req = Object.assign(Readable.from([Buffer.from(init.body || '')]), {method: init.method || 'GET', headers: {'content-type': 'application/json'}}) as any;
    let text = '', status = 200;
    const res = {set statusCode(s: number) {status = s;}, get statusCode() {return status;}, setHeader() {}, end(b?: string) {text = b || '';}} as any;
    await serve({path: url, req, res, root: join(repo, 'track1')});
    return new Response(text, {status});
  };
  return {repo, doFetch, asked};
}
const reply = {kind: 'hum', candidates: [{trackId: 1, title: 'Titre 1', artist: 'Artiste 1', confidence: 0.79, source: 'acr'}], found: true, check: {lyrics: SUNG, ids: [1, 2, 3]}};

test('requête GraphQL : un alias par titre, identifiants en variables', () => {
  const {query, variables} = P.lyricsQuery([5, 7]);
  assert.match(query, /t0: track\(trackId: \$t0\) \{ id lyrics \{ text \} \}/);
  assert.deepEqual(variables, {t0: '5', t1: '7'});
  assert.deepEqual(P.readLyrics({t0: {lyrics: null}, t1: {lyrics: {text: FULL}}}, [5, 7]), [{trackId: 7, text: FULL}]);
});

test('les paroles complètes désignent le titre, qui passe devant ; elles sont gardées pour la prochaine fois', async t => {
  const {repo, doFetch} = world(t);
  const better = await P.checkFullLyrics(reply, {doFetch});
  assert.equal(better.candidates[0].trackId, 2); assert.equal(better.found, true); assert.match(better.why, /paroles complètes/);
  assert.ok(better.candidates.some((c: any) => c.trackId === 1));
  assert.equal(readLyricsCache(repo).length, 1);
  const [hit] = await searchLyrics(SUNG, repo); // sans base du dataset : le cache suffit
  assert.equal(hit.title, 'Titre 2'); assert.equal(hit.sure, true);
});

test('sans connexion, sans demande, ou paroles qui ne correspondent pas : la réponse ne change pas', async t => {
  const offline = world(t, false);
  assert.equal(await P.checkFullLyrics(reply, {doFetch: offline.doFetch}), reply);
  assert.ok(!offline.asked.includes('/api/pipe'));
  const {doFetch} = world(t);
  const other = {...reply, check: {lyrics: 'bonjour tout le monde comment allez vous ce soir', ids: [2]}};
  assert.equal(await P.checkFullLyrics(other, {doFetch}), other);
  const none = {...reply, check: undefined};
  assert.equal(await P.checkFullLyrics(none, {doFetch}), none);
  const stuck = await P.checkFullLyrics(reply, {doFetch: async () => new Promise<Response>(() => {}), limitMs: 50});
  assert.equal(stuck, reply);
});

test('tâche de fond : les titres de la démo sans paroles sont lus puis ne sont plus redemandés', async t => {
  const {repo, doFetch} = world(t);
  mkdirSync(join(repo, 'data', 'hum', 'h2s'), {recursive: true});
  writeFileSync(join(repo, 'data', 'hum', 'h2s', 'titres.json'), JSON.stringify([{trackId: 1}, {trackId: 2}]));
  assert.equal(await P.enrichLyrics({doFetch, pauseMs: 0}), 1);
  assert.deepEqual((await (await doFetch('/api/hum/lyrics/wanted')).json()).ids, [1]);
});

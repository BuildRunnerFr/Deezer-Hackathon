// Lot voix (ticket #15) : le cache disque des réponses de l'API publique Deezer (src/voice/deezer-cache.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDeezerCache} from '../src/voice/deezer-cache.ts';

const URL_TOP = 'https://api.deezer.com/artist/27/top?limit=10';
const settle = () => new Promise(done => setTimeout(done, 40));

test('cache Deezer : une réponse récente est resservie sans appel, même après un redémarrage', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'deezer-'));
  let calls = 0, clock = 1_000_000;
  const inner = (async () => { calls++; return Response.json({data: [{id: 1, title: `Titre ${calls}`}]}); }) as unknown as typeof fetch;
  const cached = createDeezerCache({dir, fetcher: inner, now: () => clock});
  assert.equal((await (await cached(URL_TOP)).json()).data[0].title, 'Titre 1');
  await settle();
  assert.equal((await (await cached(URL_TOP)).json()).data[0].title, 'Titre 1'); assert.equal(calls, 1);
  // Un autre serveur, le même dossier : la réponse vient du disque.
  const again = createDeezerCache({dir, fetcher: inner, now: () => clock});
  assert.equal((await (await again(URL_TOP)).json()).data[0].title, 'Titre 1'); assert.equal(calls, 1);
  // Passé six heures, on redemande.
  clock += 7 * 3600_000;
  assert.equal((await (await again(URL_TOP)).json()).data[0].title, 'Titre 2'); assert.equal(calls, 2);
  assert.equal((await readdir(dir)).filter(f => f.endsWith('.json')).length, 1);
});

test('cache Deezer : quota, panne ou lenteur → l’ancienne réponse sert ; une erreur n’est jamais gardée', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'deezer-'));
  let mode: 'ok' | 'quota' | 'down' | 'slow' = 'ok', clock = 1_000_000;
  const inner = (async () => {
    if (mode === 'quota') return Response.json({error: {type: 'Exception', message: 'Quota limit exceeded', code: 4}});
    if (mode === 'down') throw new Error('réseau');
    if (mode === 'slow') await new Promise(done => setTimeout(done, 300));
    return Response.json({data: [{id: 1, title: mode === 'slow' ? 'Tardif' : 'Bon'}]});
  }) as unknown as typeof fetch;
  const cached = createDeezerCache({dir, fetcher: inner, now: () => clock, staleAfterMs: 60});
  // Sans rien de gardé, l'erreur de quota arrive telle quelle à l'appelant (qui a ses propres reprises), et n'est pas gardée.
  mode = 'quota';
  assert.equal((await (await cached(URL_TOP)).json()).error.code, 4);
  await settle();
  assert.equal((await readdir(dir)).length, 0);
  mode = 'ok';
  assert.equal((await (await cached(URL_TOP)).json()).data[0].title, 'Bon');
  await settle();
  clock += 7 * 3600_000; // la réponse gardée est maintenant ancienne
  for (const bad of ['quota', 'down', 'slow'] as const) { mode = bad; assert.equal((await (await cached(URL_TOP)).json()).data[0].title, 'Bon', bad); }
  // Sans rien de gardé, une panne reste une panne pour l'appelant.
  mode = 'down';
  await assert.rejects(Promise.resolve(cached('https://api.deezer.com/artist/28')), /réseau/);
});

test('cache Deezer : seuls les GET vers api.deezer.com sont concernés', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'deezer-'));
  const seen: string[] = [];
  const inner = (async (url: string, init?: any) => { seen.push(`${init?.method || 'GET'} ${url}`); return Response.json({ok: true}); }) as unknown as typeof fetch;
  const cached = createDeezerCache({dir, fetcher: inner});
  await cached('https://www.wikidata.org/w/api.php?x=1'); await cached('https://www.wikidata.org/w/api.php?x=1');
  await cached('https://api.deezer.com/x', {method: 'POST'}); await cached('https://api.deezer.com/x', {method: 'POST'});
  await settle();
  assert.equal(seen.length, 4);
  assert.equal((await readdir(dir)).length, 0);
});

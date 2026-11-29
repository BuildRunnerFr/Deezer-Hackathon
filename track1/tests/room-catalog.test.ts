import test from 'node:test';
import assert from 'node:assert/strict';
import {createDeezerCatalog} from '../src/room/catalog.ts';
import {memoryStore} from '../src/room/store.ts';

const deezerTrack = (id: number, artistId = 1) => ({
  id,
  title: `Titre ${id}`,
  duration: 200,
  preview: `https://cdnt-preview.dzcdn.net/${id}.mp3`,
  artist: {id: artistId, name: `Artiste ${artistId}`, picture: 'x'},
  album: {id: id * 10, title: `Album ${id}`, cover: 'petite', cover_medium: `https://cdn/${id}/250.jpg`},
});
const json = (body: unknown) => new Response(JSON.stringify(body), {headers: {'Content-Type': 'application/json'}});

/** Une fausse horloge : attendre avance le temps tout de suite, sans délai réel (tests déterministes). */
function fakeTime() {
  let t = 1_000;
  // L'attente rend la main un tour de boucle (setImmediate, aucun délai réel) : l'appel libéré part avant que le temps avance.
  return {clock: () => t, sleep: (ms: number) => new Promise<void>((r) => setImmediate(() => { t += ms; r(); })), now: () => t};
}

/** Un faux fetch : `reply(url, n)` répond à chaque appel ; on garde les URL appelées. */
function fakeFetch(reply: (url: string, n: number) => unknown | Promise<unknown>) {
  const urls: string[] = [];
  const fetch = (async (url: any) => {
    urls.push(String(url));
    const body = await reply(String(url), urls.length);
    return body instanceof Response ? body : json(body);
  }) as typeof globalThis.fetch;
  return {fetch, urls};
}

test('les quatre appels visent la bonne adresse et rendent le type Track du contrat', async () => {
  const f = fakeFetch(url => {
    if (url.includes('/search')) return {data: [deezerTrack(1), deezerTrack(2), {id: 'cassé'}]};
    if (url.endsWith('/track/7')) return deezerTrack(7, 3);
    if (url.endsWith('/track/8')) return {error: {type: 'DataException', message: 'no data', code: 800}};
    if (url.includes('/related')) return {data: [{id: 5, name: 'Justice', picture: 'x'}, {id: 6, name: 'Cassius'}]};
    if (url.includes('/top')) return {data: [deezerTrack(9, 4)]};
    throw new Error('adresse inattendue ' + url);
  });
  const cat = createDeezerCatalog({fetch: f.fetch, minIntervalMs: 0});
  const found = await cat.search('daft punk & co');
  assert.equal(found.length, 2);
  assert.deepEqual(found[0], {
    id: 1,
    title: 'Titre 1',
    artist: {id: 1, name: 'Artiste 1'},
    album: {id: 10, title: 'Album 1', cover: 'https://cdn/1/250.jpg'},
    preview: 'https://cdnt-preview.dzcdn.net/1.mp3',
    duration: 200,
  });
  assert.equal((await cat.track(7))?.artist.id, 3);
  assert.equal(await cat.track(8), null);
  assert.deepEqual(await cat.relatedArtists(27), [{id: 5, name: 'Justice'}, {id: 6, name: 'Cassius'}]);
  assert.equal((await cat.topTracks(27))[0].id, 9);
  assert.deepEqual(await cat.search('   '), []);
  assert.deepEqual(f.urls, [
    'https://api.deezer.com/search?q=daft%20punk%20%26%20co&limit=10',
    'https://api.deezer.com/track/7',
    'https://api.deezer.com/track/8',
    'https://api.deezer.com/artist/27/related?limit=20',
    'https://api.deezer.com/artist/27/top?limit=5',
  ]);
});

test('les appels passent un par un, espacés d’au moins minIntervalMs', async () => {
  const time = fakeTime();
  const times: number[] = [];
  const f = fakeFetch(() => {
    times.push(time.now());
    return {data: []};
  });
  const cat = createDeezerCatalog({fetch: f.fetch, minIntervalMs: 40, clock: time.clock, sleep: time.sleep});
  await Promise.all([cat.relatedArtists(1), cat.relatedArtists(2), cat.topTracks(3), cat.search('a')]);
  assert.equal(times.length, 4);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 40, `écart ${times[i] - times[i - 1]} ms`);
});

test('l’erreur de quota (code 4) est relancée une fois, pas deux', async () => {
  let f = fakeFetch((_, n) => (n === 1 ? {error: {code: 4, message: 'Quota limit exceeded'}} : {data: [{id: 5, name: 'Justice'}]}));
  let cat = createDeezerCatalog({fetch: f.fetch, minIntervalMs: 0, quotaRetryMs: 10});
  assert.deepEqual(await cat.relatedArtists(27), [{id: 5, name: 'Justice'}]);
  assert.equal(f.urls.length, 2);

  f = fakeFetch(() => ({error: {code: 4, message: 'Quota limit exceeded'}}));
  cat = createDeezerCatalog({fetch: f.fetch, minIntervalMs: 0, quotaRetryMs: 10});
  await assert.rejects(cat.topTracks(27), /Deezer a refusé .*code 4/);
  assert.equal(f.urls.length, 2);
});

test('réseau coupé, réponse HTTP en erreur ou trop lente : une exception claire', async () => {
  const down = createDeezerCatalog({
    fetch: (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch,
    minIntervalMs: 0,
  });
  await assert.rejects(down.search('x'), /Deezer injoignable \(\/search.*fetch failed/);

  const broken = createDeezerCatalog({fetch: (async () => new Response('oups', {status: 502})) as typeof fetch, minIntervalMs: 0});
  await assert.rejects(broken.track(1), /Deezer injoignable .*HTTP 502/);

  const slow = createDeezerCatalog({
    fetch: ((_: any, init: any) =>
      new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))) as typeof fetch,
    minIntervalMs: 0,
    timeoutMs: 30,
  });
  await assert.rejects(slow.relatedArtists(1), /pas de réponse en 0.03 s/);
});

test('cache : similaires et titres phares sans fin, titre 10 min, recherche jamais ; un échec n’est pas gardé', async () => {
  let clock = 0;
  let fail = true;
  const f = fakeFetch(url => {
    if (url.includes('/top') && fail) {
      fail = false;
      throw new TypeError('fetch failed');
    }
    if (url.includes('/track/')) return deezerTrack(7);
    return {data: [deezerTrack(1)]};
  });
  const cat = createDeezerCatalog({fetch: f.fetch, minIntervalMs: 0, now: () => clock});
  const count = (part: string) => f.urls.filter(u => u.includes(part)).length;

  await cat.relatedArtists(1);
  await cat.relatedArtists(1);
  assert.equal(count('/related'), 1);

  await assert.rejects(cat.topTracks(1));
  await cat.topTracks(1);
  await cat.topTracks(1);
  assert.equal(count('/top'), 2); // l’échec, puis une seule vraie réponse

  await cat.track(7);
  clock += 9 * 60 * 1000;
  await cat.track(7);
  assert.equal(count('/track/'), 1);
  clock += 2 * 60 * 1000; // 11 min : l’extrait risque d’expirer, on redemande
  await cat.track(7);
  assert.equal(count('/track/'), 2);

  await cat.search('a');
  await cat.search('a');
  assert.equal(count('/search'), 2);
});

test('les requêtes identiques simultanées ne font qu’un appel', async () => {
  let release!: () => void;
  const gate = new Promise<void>(r => (release = r));
  const f = fakeFetch(async () => {
    await gate;
    return {data: [deezerTrack(1)]};
  });
  const cat = createDeezerCatalog({fetch: f.fetch, minIntervalMs: 0});
  const all = Promise.all([cat.search('nina'), cat.search('nina'), cat.relatedArtists(3), cat.relatedArtists(3)]);
  while (f.urls.length < 2) await new Promise(r => setImmediate(r)); // les deux appels sont partis, retenus par la barrière
  release();
  const [a, b] = await all;
  assert.deepEqual(a, b);
  assert.equal(f.urls.length, 2);
});

test('la radio d’un artiste est figée : la première vraie réponse est resservie après un redémarrage, le reste du catalogue rappelle Deezer', async () => {
  const store = memoryStore();
  const first = fakeFetch(() => ({data: [deezerTrack(1, 5), deezerTrack(2, 6)]}));
  const before = createDeezerCatalog({fetch: first.fetch, store, minIntervalMs: 0});
  assert.deepEqual((await before.artistRadio!(9)).map(t => t.id), [1, 2]);
  assert.equal(first.urls.length, 1);
  // Nouveau processus, même magasin : Deezer tirerait une autre radio, on garde la première.
  const second = fakeFetch(() => ({data: [deezerTrack(3, 7)]}));
  const after = createDeezerCatalog({fetch: second.fetch, store, minIntervalMs: 0});
  assert.deepEqual((await after.artistRadio!(9)).map(t => t.id), [1, 2]);
  assert.equal(second.urls.length, 0);
  // Les titres phares, eux, gardent le comportement d'avant : appel d'abord, magasin seulement en cas d'erreur.
  await before.topTracks(9);
  assert.deepEqual((await after.topTracks(9)).map(t => t.id), [3]);
  assert.equal(second.urls.length, 1);
  // Une radio jamais obtenue n'est pas inventée : l'erreur remonte.
  const down = createDeezerCatalog({fetch: (async () => {throw new Error('hors ligne');}) as typeof fetch, store, minIntervalMs: 0});
  await assert.rejects(down.artistRadio!(10));
});

test('catalogue : un geste passe devant le préchauffage, même pour un appel déjà en file sur la voie lente', async () => {
  const time = fakeTime();
  const order: string[] = [];
  const fetch = (async (url: string) => {
    order.push(new URL(url).pathname);
    return new Response(JSON.stringify({id: 1, title: 'T', artist: {id: 2, name: 'A'}, album: {id: 3}, preview: 'p', duration: 1, data: []}));
  }) as unknown as typeof globalThis.fetch;
  const cat = createDeezerCatalog({fetch, minIntervalMs: 20, clock: time.clock, sleep: time.sleep});
  const slow = cat.background!();
  const warm = [1, 2, 3, 4, 5].map((id) => slow.topTracks(id)); // le premier part tout de suite, les autres attendent
  const shared = slow.relatedArtists(9); // en file sur la voie lente…
  const gesture = cat.track(42);
  const promoted = cat.relatedArtists(9); // …puis demandé par un geste : il est promu
  await Promise.all([gesture, promoted, shared, ...warm]);
  // L'ordre des appels ne dépend d'aucun délai réel : le préchauffage déjà parti, puis le geste, puis le reste.
  assert.deepEqual(order.slice(0, 3), ['/artist/1/top', '/artist/9/related', '/track/42'], order.join(' '));
  assert.deepEqual(order.slice(3), ['/artist/2/top', '/artist/3/top', '/artist/4/top', '/artist/5/top']);
});

test('quota partagé de la salle (code 4, même en HTTP 200) ou Deezer trop lent : la réponse gardée part en 1,5 s au plus, l’erreur n’est jamais gardée', async () => {
  const store = memoryStore();
  const ok = fakeFetch(() => deezerTrack(7));
  await createDeezerCatalog({fetch: ok.fetch, store, minIntervalMs: 0}).track(7);
  const kept = JSON.stringify(store.get('/track/7'));
  // Quota : refus immédiat, relance prévue 5 s plus tard ; la soirée n'attend pas la relance.
  const quota = fakeFetch(() => ({error: {code: 4, message: 'Quota limit exceeded'}}));
  const t0 = Date.now();
  const refused = await createDeezerCatalog({fetch: quota.fetch, store, minIntervalMs: 0, quotaRetryMs: 5000, staleMs: 40}).track(7);
  assert.equal(refused?.id, 7);
  assert.ok(Date.now() - t0 < 1000, `servi en ${Date.now() - t0} ms`);
  assert.equal(JSON.stringify(store.get('/track/7')), kept, 'le refus n’a rien écrit');
  // Juste après un refus, la salle n'appelle plus Deezer pour ce qui est gardé : le quota partagé n'est pas usé davantage.
  store.set('/track/9', deezerTrack(9));
  const cool = createDeezerCatalog({fetch: quota.fetch, store, minIntervalMs: 0, quotaRetryMs: 5000, staleMs: 40});
  await cool.track(7);
  const calls = quota.urls.length;
  assert.equal((await cool.track(9))?.id, 9);
  assert.equal(quota.urls.length, calls, 'pas d’appel pendant le refroidissement');
  // Lent : 5 s sans réponse ; la réponse gardée part à staleMs, la vraie réponse arrive ensuite et remplace la gardée.
  let release = () => {};
  const slow = fakeFetch(() => new Promise((r) => { release = () => r({...deezerTrack(7), title: 'Nouveau titre'}); }));
  const late = createDeezerCatalog({fetch: slow.fetch, store, minIntervalMs: 0, staleMs: 40});
  const t1 = Date.now();
  assert.equal((await late.track(7))?.title, 'Titre 7');
  assert.ok(Date.now() - t1 < 1000);
  release();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((store.get('/track/7') as any).title, 'Nouveau titre');
  assert.equal((await late.track(7))?.title, 'Nouveau titre', 'la vraie réponse est en cache mémoire, plus d’appel');
  assert.equal(slow.urls.length, 1);
  // Rien de gardé et Deezer refuse : l'erreur remonte, et rien n'est écrit.
  await assert.rejects(createDeezerCatalog({fetch: quota.fetch, store, minIntervalMs: 0, quotaRetryMs: 0, staleMs: 40}).track(8), /code 4/);
  assert.equal(store.get('/track/8'), undefined);
});

test('un extrait gardé dont la signature a expiré n’est pas resservi comme bon : adresse vide et stale', async () => {
  const store = memoryStore();
  const signed = (exp: number) => `https://cdnt-preview.dzcdn.net/api/1/1/x.mp3?hdnea=exp=${exp}~acl=/api/1/1/x.mp3*~hmac=abc`;
  const nowS = Math.floor(Date.now() / 1000);
  store.set('/track/1', {...deezerTrack(1), preview: signed(nowS - 60)});
  store.set('/track/2', {...deezerTrack(2), preview: signed(nowS + 900)});
  store.set('/artist/3/top?limit=5', {data: [{...deezerTrack(4, 3), preview: signed(nowS - 1)}]});
  const down = createDeezerCatalog({fetch: (async () => {throw new Error('hors ligne');}) as typeof fetch, store, minIntervalMs: 0});
  const expired = await down.track(1);
  assert.equal(expired?.preview, '');
  assert.equal(expired?.stale, true);
  const valid = await down.track(2);
  assert.equal(valid?.preview, signed(nowS + 900));
  assert.equal(valid?.stale, undefined);
  const [top] = await down.topTracks(3);
  assert.deepEqual([top.preview, top.stale], ['', true]);
});

test('recherche : une seule question quelle que soit la casse ; la réponse gardée sous une autre écriture sert quand Deezer refuse', async () => {
  const store = memoryStore();
  store.set('/search?q=The%20Girl%20from%20Ipanema&limit=10', {data: [deezerTrack(602454222, 3), deezerTrack(1133394322, 3)]});
  const quota = fakeFetch(() => ({error: {code: 4, message: 'Quota limit exceeded'}}));
  const cat = createDeezerCatalog({fetch: quota.fetch, store, minIntervalMs: 0, quotaRetryMs: 5000, staleMs: 40});
  for (const q of ['the girl from ipanema', '  The  GIRL from ipanema ']) assert.equal((await cat.search(q))[0]?.id, 602454222, q);
  assert.ok(quota.urls.every((u) => u.includes('q=the%20girl%20from%20ipanema&')), quota.urls.join(' '));
});

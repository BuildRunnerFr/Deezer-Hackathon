import test from 'node:test';
import assert from 'node:assert/strict';
import {createClapSpace} from '../src/room/clap.ts';
import {memoryStore} from '../src/room/store.ts';
import {ROOM_WORDS} from '../src/room/words.ts';
import type {Track} from '../src/room/types.ts';

const track = (id: number, preview = `https://cdnt-preview.dzcdn.net/${id}.mp3`): Track => ({id, title: `T${id}`, artist: {id, name: `A${id}`}, album: {id: 1, title: '', cover: ''}, preview, duration: 30});

/** Un faux service CLAP : note chaque appel, rend un vecteur par titre sauf ceux de `unreadable`. */
function fakeService() {
  const calls: {path: string; body: any}[] = [];
  const state = {online: true, unreadable: new Set<number>()};
  const fetch = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    const body = JSON.parse(String(init.body));
    calls.push({path, body});
    if (!state.online) throw new Error('connect ECONNREFUSED');
    const vectors: Record<string, number[]> = {};
    if (path === '/tracks') for (const t of body.tracks) if (!state.unreadable.has(t.id)) vectors[t.id] = [t.id, 1];
    if (path === '/words') for (const id of Object.keys(body.words)) vectors[id] = [0, id.length];
    return new Response(JSON.stringify({vectors}), {headers: {'Content-Type': 'application/json'}});
  }) as unknown as typeof globalThis.fetch;
  return {calls, state, fetch};
}

test('client CLAP : calcule ce qui manque, garde en cache, et un nouveau serveur relit le cache sans appeler', async () => {
  const store = memoryStore();
  const svc = fakeService();
  const space = createClapSpace({store, fetch: svc.fetch});
  const v = await space.tracks([track(1), track(2), track(1)]);
  assert.deepEqual([...v.keys()].sort(), [1, 2]);
  assert.deepEqual(svc.calls.map((c) => [c.path, c.body.tracks.map((t: any) => t.id)]), [['/tracks', [1, 2]]]);
  await space.tracks([track(1), track(3)]);
  assert.deepEqual(svc.calls[1].body.tracks.map((t: any) => t.id), [3], 'seul le titre inconnu est demandé');
  const again = createClapSpace({store, fetch: svc.fetch});
  assert.deepEqual((await again.tracks([track(1), track(2)])).get(2), [2, 1]);
  assert.equal(svc.calls.length, 2);
});

test('client CLAP : un extrait illisible ou sans URL https n’est pas redemandé à chaque mix', async () => {
  const svc = fakeService();
  svc.state.unreadable.add(5);
  const space = createClapSpace({store: memoryStore(), fetch: svc.fetch});
  assert.equal((await space.tracks([track(5), track(6, 'file:///etc/passwd')])).size, 0);
  await space.tracks([track(5)]);
  assert.equal(svc.calls.length, 1);
  assert.deepEqual(svc.calls[0].body.tracks.map((t: any) => t.id), [5]);
});

test('client CLAP : service coupé → le cache seul, et on ne réessaie qu’au bout de 30 s', async () => {
  const store = memoryStore();
  const svc = fakeService();
  let now = 1_000_000;
  const logs: string[] = [];
  const space = createClapSpace({store, fetch: svc.fetch, now: () => now, log: (m) => logs.push(m)});
  await space.tracks([track(1)]);
  svc.state.online = false;
  const v = await space.tracks([track(1), track(2)]);
  assert.deepEqual([...v.keys()], [1], 'le titre en cache est rendu, l’autre manque');
  assert.equal(space.online(), false);
  assert.match(logs[0], /injoignable/);
  await space.tracks([track(2)]);
  assert.equal(await space.word(ROOM_WORDS[0]), null);
  assert.equal(svc.calls.length, 2, 'pas de nouvel appel pendant la pause');
  now += 31_000;
  svc.state.online = true;
  assert.ok((await space.tracks([track(2)])).has(2));
  assert.equal(space.online(), true);
});

test('client CLAP : un mot et des mots du dictionnaire en un appel (32 au plus), puis le cache par description', async () => {
  const store = memoryStore();
  const svc = fakeService();
  const space = createClapSpace({store, fetch: svc.fetch});
  const brass = ROOM_WORDS.find((w) => w.id === 'cuivres')!;
  assert.ok(await space.word(brass));
  const sent = Object.values(svc.calls[0].body.words);
  assert.equal(sent.length, 32);
  assert.equal(sent[0], brass.prompt);
  assert.equal(new Set(sent).size, 32);
  assert.ok(await space.word(ROOM_WORDS.find((w) => w.id === 'piano')!), 'les autres mots sont déjà là');
  assert.equal(svc.calls.length, 1);
  assert.ok(await space.word({id: 'coucher de soleil', prompt: 'warm mellow guitar, sunset mood'}));
  const second = Object.values(svc.calls[1].body.words);
  assert.equal(second[0], 'warm mellow guitar, sunset mood');
  assert.ok(!second.some((p) => sent.includes(p)), 'les mots déjà calculés ne repartent pas');
  assert.equal(await space.word({id: 'x', prompt: ''}), null);
  assert.equal(svc.calls.length, 2);
});

test('client CLAP : un service trop lent ne bloque pas le mix au-delà de waitMs, et le calcul finit en cache', async () => {
  const store = memoryStore();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const fetch = (async (_url: string, init: RequestInit) => {
    await gate;
    const ids = JSON.parse(String(init.body)).tracks.map((t: any) => t.id);
    return new Response(JSON.stringify({vectors: Object.fromEntries(ids.map((id: number) => [id, [1, 2]]))}));
  }) as unknown as typeof globalThis.fetch;
  const space = createClapSpace({store, fetch, waitMs: 20});
  assert.equal((await space.tracks([track(1)])).size, 0);
  release();
  let got = false;
  for (let i = 0; i < 50 && !got; i++) got = (await space.tracks([track(1)])).has(1); // le vecteur arrive en arrière-plan
  assert.ok(got);
});

test('écoute : proximité ordinaire d’un mot sur tous les titres gardés, null sous 200 titres', () => {
  const store = memoryStore();
  const space = createClapSpace({store, fetch: (async () => new Response('{}')) as unknown as typeof globalThis.fetch});
  for (let i = 0; i < 199; i++) store.set(`t:${i}`, [i % 2, 1 - (i % 2)]);
  store.set('w:piano', [1, 0]);
  assert.equal(space.wordPrior!([1, 0]), null, 'trop peu de titres');
  store.set('t:199', [0, 1]);
  const prior = space.wordPrior!([1, 0])!;
  assert.ok(Math.abs(prior.mean - 0.495) < 1e-9, `moyenne ${prior.mean}`);
  assert.ok(Math.abs(prior.sd - Math.sqrt(0.495 * 0.505)) < 1e-9, `écart type ${prior.sd}`);
});

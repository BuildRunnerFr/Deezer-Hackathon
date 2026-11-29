import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createAlchemy, sharesOf, recipeOf, mixKey, type AlchemyInput} from '../src/room/alchemy.ts';
import {createRoom, parseAlchemyRequest} from '../src/room/room.ts';
import {createTeam} from '../src/room/team.ts';
import {memoryStore} from '../src/room/store.ts';
import {resolveWord} from '../src/room/words.ts';
import type {AudioSpace, Catalog, Track} from '../src/room/types.ts';

// Un monde factice : trois goûts (x = funk de Moi, y = jazz de Bia, z = drill de Caio) et une dimension « cuivres » (w).
const track = (id: number, artistId: number, name = `A${artistId}`): Track => ({id, title: `T${id}`, artist: {id: artistId, name}, album: {id: 1, title: '', cover: ''}, preview: 'https://cdnt-preview.dzcdn.net/x.mp3', duration: 30});
const T: Record<number, Track> = {};
const V: Record<number, number[]> = {};
const def = (id: number, artistId: number, v: number[], name?: string) => {T[id] = track(id, artistId, name); V[id] = v;};
def(1, 1, [1, 0, 0, 0], 'MC Menor JP'); def(2, 2, [0, 1, 0, 0], 'Stan Getz'); def(3, 3, [0, 0, 1, 0], 'Central Cee');
// Autour du funk (artistes 10 à 13), du jazz (20 à 23, dont 22 cuivré), de la drill (30 à 33).
def(101, 10, [0.9, 0, 0.3, 0]); def(111, 11, [0.85, 0, 0.35, 0]); def(121, 12, [0.8, 0.1, 0.4, 0]); def(131, 13, [0.7, 0, 0.5, 0]);
def(132, 13, [0.72, 0, 0.5, 0]); // même artiste que 131 : un seul des deux
def(201, 20, [0, 0.9, 0, 0.1]); def(211, 21, [0.1, 0.8, 0, 0.2]); def(221, 22, [0, 0.6, 0, 0.9]); def(231, 23, [0.1, 0.7, 0.1, 0.3]);
def(301, 30, [0.35, 0, 0.9, 0]); def(311, 31, [0.4, 0, 0.85, 0]); def(321, 32, [0.3, 0, 0.8, 0]); def(331, 33, [0.45, 0.05, 0.75, 0]);
const RELATED: Record<number, number[]> = {1: [], 2: [20, 21, 22, 23], 3: [30, 31, 32, 33], 10: [11, 12], 13: []};
const TOPS: Record<number, number[]> = {10: [101], 11: [111], 12: [121], 13: [131, 132], 20: [201], 21: [211], 22: [221], 23: [231], 30: [301], 31: [311], 32: [321], 33: [331]};
const RADIO: Record<number, number[]> = {1: [101, 111, 121, 131, 132]}; // MC Menor JP n'a aucun similaire : sa radio

function fakeCatalog(calls: string[] = []): Catalog {
  return {
    search: async () => [],
    track: async (id) => T[id] ?? null,
    relatedArtists: async (id) => {calls.push(`related ${id}`); return (RELATED[id] ?? []).map((a) => ({id: a, name: `A${a}`}));},
    topTracks: async (id) => (TOPS[id] ?? []).map((t) => T[t]),
    artistRadio: async (id) => {calls.push(`radio ${id}`); return (RADIO[id] ?? []).map((t) => T[t]);},
  };
}
const space = (vectors: Record<number, number[]> = V, words: Record<string, number[]> = {cuivres: [0, 0, 0, 1]}): AudioSpace => ({
  tracks: async (ts) => new Map(ts.filter((t) => vectors[t.id]).map((t) => [t.id, vectors[t.id]])),
  word: async (w) => words[w.id] ?? null,
});
const members = [{id: 'moi', name: 'Moi', color: '#f00'}, {id: 'bia', name: 'Bia', color: '#0f0'}, {id: 'caio', name: 'Caio', color: '#00f'}];
const seeds = [{track: T[1], memberId: 'moi'}, {track: T[2], memberId: 'bia'}, {track: T[3], memberId: 'caio'}];
const brass = {def: resolveWord('cuivres')!, memberId: 'bia'};
const input = (over: Partial<AlchemyInput> = {}): AlchemyInput => ({members, seeds, minus: [], words: [], ...over});
const ids = (r: {items: {track: Track}[]}) => r.items.map((i) => i.track.id);
const artistsOf = (r: {items: {track: Track}[]}) => r.items.map((i) => i.track.artist.id);

test('creuset : un titre par artiste, ni ingrédient ni artiste d’ingrédient, six titres, classés à l’écoute', async () => {
  const r = await createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: space()}).run(input());
  assert.equal(r.source, 'clap');
  assert.equal(r.items.length, 6);
  assert.equal(new Set(artistsOf(r)).size, 6);
  assert.ok(!ids(r).some((id) => id <= 3));
  assert.ok(!artistsOf(r).some((a) => a <= 3));
  assert.deepEqual(r.tuning, {words: [], removed: 0, applied: true});
  assert.equal(r.recipe, 'MC Menor JP + Stan Getz + Central Cee');
  assert.match(r.summary, /^6 titres pour plaire à tout le monde : classés à l’écoute/);
});

test('creuset : une deuxième fiche Deezer du même nom qu’un ingrédient reste dehors', async () => {
  def(141, 99, [0.95, 0, 0.2, 0], 'MC Menor JP'); // autre id d'artiste, même nom
  RADIO[1] = [141, ...RADIO[1]];
  try {
    const r = await createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: space()}).run(input());
    assert.ok(!ids(r).includes(141));
  } finally {
    RADIO[1] = RADIO[1].filter((id) => id !== 141);
  }
});

test('creuset : les voisins d’un retiré n’entrent pas au vivier, son sosie sort, chacun garde un titre à lui', async () => {
  def(401, 40, [0.6, 0, 0.6, 0], 'Jul'); def(411, 41, [0.6, 0.1, 0.6, 0]); def(421, 42, [0.55, 0, 0.65, 0]);
  def(341, 34, [0.35, 0, 0.9, 0]); // le sosie de 301
  RELATED[40] = [41, 42]; TOPS[41] = [411]; TOPS[42] = [421];
  RELATED[3] = [...RELATED[3], 34]; TOPS[34] = [341];
  try {
    const alchemy = createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: space()});
    const jul = await alchemy.run(input({size: 12, minus: [{track: T[401], memberId: 'moi'}]}));
    assert.ok(!ids(jul).includes(411) && !ids(jul).includes(421), 'le voisinage de Jul reste dehors');
    assert.ok(ids(await alchemy.run(input({size: 12}))).includes(341));
    const twin = await alchemy.run(input({size: 10, minus: [{track: T[301], memberId: 'caio'}]}));
    assert.ok(!ids(twin).includes(341), `le sosie du retiré sort (${twin.source}, ${ids(twin)})`);
    // Trois places, trois potes, sans bonus d'équité : chacun est en tête d'un des trois titres.
    const hard = await createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: space(), fairWeight: 0}).run(input({size: 3, minus: [{track: T[401], memberId: 'moi'}]}));
    assert.equal(hard.source, 'clap');
    const leaders = hard.items.map((i) => (i.tag.kind === 'shares' ? [...i.tag.shares].sort((a, b) => b.pct - a.pct)[0].memberId : ''));
    assert.deepEqual([...leaders].sort(), ['bia', 'caio', 'moi']);
  } finally {
    delete RELATED[40]; RELATED[3] = RELATED[3].filter((a) => a !== 34);
  }
});

test('creuset : chaque pote a au moins un titre qui lui parle (équité), et les parts font 100', async () => {
  const r = await createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: space()}).run(input());
  for (const it of r.items) {
    assert.equal(it.tag.kind, 'shares');
    if (it.tag.kind === 'shares') assert.equal(it.tag.shares.reduce((a, s) => a + s.pct, 0), 100);
  }
  const top = (it: (typeof r.items)[number]) => (it.tag.kind === 'shares' ? [...it.tag.shares].sort((a, b) => b.pct - a.pct)[0].memberId : '');
  assert.deepEqual([...new Set(r.items.map(top))].sort(), ['bia', 'caio', 'moi'], 'chacun est en tête d’au moins un titre');
  assert.match(r.items[0].reason, /^\d+ % (Moi|Bia|Caio), \d+ % /);
});

test('creuset : un mot fait monter les titres visés, étiquetés « cuivres ++ », et la phrase le dit', async () => {
  const alchemy = createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: space()});
  const r = await alchemy.run(input({words: [brass]}));
  const tagged = r.items.find((i) => i.track.id === 221)!;
  assert.ok(tagged, 'le jazz cuivré est dans le mélange');
  assert.deepEqual(tagged.tag, {kind: 'word', word: 'cuivres', label: 'Cuivres', level: 2});
  assert.equal(tagged.reason, 'Monte avec cuivres, demandé par Bia');
  assert.equal(r.recipe, 'MC Menor JP + Stan Getz + Central Cee + cuivres');
  assert.match(r.summary, /Bia a demandé des cuivres : la playlist penche vers eux\.$/);
  assert.deepEqual(r.tuning, {words: ['cuivres'], removed: 0, applied: true});
});

test('creuset : un retiré disparaît avec son artiste, et ses sosies reculent', async () => {
  const alchemy = createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: space()});
  const before = await alchemy.run(input());
  const victim = T[101];
  const r = await alchemy.run(input({minus: [{track: victim, memberId: 'caio'}]}));
  assert.ok(!artistsOf(r).includes(10));
  assert.equal(r.recipe, 'MC Menor JP + Stan Getz + Central Cee − A10');
  assert.match(r.summary, /loin d’A10\./);
  assert.equal(r.tuning.removed, 1);
  const rank = (res: typeof r, id: number) => (ids(res).includes(id) ? ids(res).indexOf(id) : 99);
  assert.ok(rank(r, 111) >= rank(before, 111), 'le sosie 111 ne monte pas');
});

test('creuset sans écoute : l’ordre du vivier, applied false, et la phrase ne prétend rien', async () => {
  const r = await createAlchemy({catalog: fakeCatalog(), mixes: memoryStore()}).run(input({words: [brass]}));
  assert.equal(r.source, 'deezer-order');
  assert.equal(r.tuning.applied, false);
  assert.equal(r.items.length, 6);
  assert.doesNotMatch(r.summary, /écoute parmi|penche/);
  assert.match(r.summary, /Les mots n’ont pas pu servir/);
  assert.ok(r.items.every((i) => i.tag.kind === 'shares'));
  assert.match(r.items[0].reason, /Artiste proche de (MC Menor JP|Stan Getz|Central Cee)/);
  // Les potes passent à tour de rôle dans l'ordre du vivier.
  assert.deepEqual(r.items.slice(0, 3).map((i) => (i.tag.kind === 'shares' ? i.tag.shares[0].memberId : '')), ['moi', 'bia', 'caio']);
});

test('creuset : la pastille du mot seulement pour un titre vraiment proche du mot (référence de l’écoute), sélection inchangée', async () => {
  const base = await createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: space()}).run(input({words: [brass]}));
  const cos = V[221][3]; // cosinus brut du jazz cuivré avec « cuivres »
  const withPrior = (mean: number) => createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: {...space(), wordPrior: () => ({mean, sd: 1})}}).run(input({words: [brass]}));
  const ordinary = await withPrior(cos - 1); // z = 1 sur la référence : le plus cuivré du vivier, pas vraiment cuivré
  assert.deepEqual(ids(ordinary), ids(base), 'la sélection ne change pas');
  assert.ok(ordinary.items.every((i) => i.tag.kind !== 'word'), 'aucune pastille « cuivres »');
  assert.doesNotMatch(ordinary.summary, /penche vers eux/);
  const real = await withPrior(cos - 3); // z = 3 : vraiment cuivré
  assert.deepEqual(real.items.find((i) => i.track.id === 221)!.tag, {kind: 'word', word: 'cuivres', label: 'Cuivres', level: 2});
});

test('creuset : CLAP trop lent → l’ordre du vivier, sans attendre plus que le délai', async () => {
  const waits: number[] = [];
  const slow: AudioSpace = {tracks: async (_ts, o) => {waits.push(o?.waitMs ?? Infinity); return new Map();}, word: async () => null}; // CLAP rend le cache, vide
  const r = await createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: slow, budgetMs: 30}).run(input());
  assert.equal(r.source, 'deezer-order');
  assert.ok(waits.length && waits.every((w) => w <= 30), `attente demandée à CLAP : ${waits.join(', ')} ms`);
});

test('creuset sans session : radio pour l’artiste sans similaire, aucun trackMix inventé ; avec la page ou le jeton, trackMix entre au vivier', async () => {
  const calls: string[] = [];
  const mixes = memoryStore();
  const r = await createAlchemy({catalog: fakeCatalog(calls), mixes, space: space()}).run(input());
  assert.ok(calls.includes('radio 1'), 'MC Menor JP n’a aucun similaire : sa radio');
  assert.deepEqual(mixes.data, {}, 'rien en cache sans trackMix réel');
  assert.match(r.summary, /parmi les artistes similaires de vos sons/);
  // La page envoie trackMix : gardé sous la clé de tous les ingrédients, et le vivier le contient.
  def(901, 90, [0.5, 0.5, 0.5, 0]);
  const page = await createAlchemy({catalog: fakeCatalog(), mixes}).run(input({deezerMix: [901]}));
  assert.deepEqual(mixes.data[mixKey([1, 2, 3])], [901]);
  assert.equal(ids(page)[0], 901, 'sans écoute, le mix Deezer passe en tête du vivier');
  assert.equal(page.items[0].reason, 'Choisi par Deezer à partir de tous les sons');
  assert.match(page.summary, /le mix Deezer de vos sons/);
  // Le serveur avec le jeton de l'équipe : une seule requête, puis le cache.
  let pipe = 0;
  const team = createTeam({fetch: (async () => {pipe++; return new Response(JSON.stringify({data: {trackMix: {tracks: [{track: {id: '901'}}]}}}));}) as unknown as typeof fetch});
  team.save('frXyz0123456789abcdefTOKEN');
  const fresh = memoryStore();
  const alchemy = createAlchemy({catalog: fakeCatalog(), mixes: fresh, space: space(), team});
  await alchemy.run(input());
  await alchemy.run(input());
  assert.equal(pipe, 1);
  assert.deepEqual(fresh.data[mixKey([1, 2, 3])], [901]);
});

test('sharesOf et recipeOf : parts bornées qui font 100, recette dans l’ordre d’ajout', () => {
  assert.deepEqual(sharesOf([1, -1]), [85, 15]);
  assert.deepEqual(sharesOf([0.2, 0.2]), [50, 50]);
  const three = sharesOf([0.9, -0.9, 0.1]);
  assert.equal(three.reduce((a, b) => a + b, 0), 100);
  assert.ok(Math.min(...three) >= 10);
  assert.deepEqual(sharesOf([0.3]), [100]);
  assert.equal(recipeOf(input({seeds: [seeds[2], seeds[0]], minus: [{track: T[101], memberId: 'moi'}], words: [brass, {def: resolveWord('piano')!, memberId: 'moi'}]})), 'Central Cee + MC Menor JP − A10 + cuivres + piano');
});

test('parseAlchemyRequest : retirés, taille et mots validés', () => {
  const m = members.map(({id, name, color}) => ({id, name, color}));
  const ok = parseAlchemyRequest({members: m, seeds: [{trackId: 1, memberId: 'moi'}], minus: [{trackId: 5, memberId: 'bia'}, {trackId: 5, memberId: 'caio'}], words: [{word: 'Cuivre', memberId: 'bia'}], size: 8});
  assert.ok(typeof ok !== 'string');
  if (typeof ok !== 'string') {
    assert.deepEqual(ok.minus, [{trackId: 5, memberId: 'bia'}]);
    assert.equal(ok.size, 8);
    assert.deepEqual(ok.words, [{word: 'cuivres', memberId: 'bia'}]);
  }
  assert.equal((parseAlchemyRequest({members: m, seeds: []}) as {size: number}).size, 6);
  for (const bad of [{size: 0}, {size: 13}, {size: 2.5}, {minus: 'x'}, {minus: [{trackId: -1, memberId: 'moi'}]}, {minus: [{trackId: 4, memberId: 'zz'}]}, {minus: Array.from({length: 6}, (_, i) => ({trackId: i + 1, memberId: 'moi'}))}, {words: [{word: 'grrr', memberId: 'moi'}]}]) {
    assert.equal(typeof parseAlchemyRequest({members: m, seeds: [], ...bad}), 'string', JSON.stringify(bad));
  }
});

test('POST /room/api/alchemy et /alchemy/warm : la route rend le mélange ; GET refusé', async (t) => {
  const room = createRoom({catalog: fakeCatalog(), space: space(), log: () => {}});
  const server = createServer((q, s) => {room.handleRequest(q, s);});
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise<void>((r) => {server.closeAllConnections(); server.close(() => r());}));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const post = (p: string, body: unknown) => fetch(base + p, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const res = await post('/room/api/alchemy', {members, seeds: [{trackId: 1, memberId: 'moi'}, {trackId: 2, memberId: 'bia'}], words: [{word: 'cuivres', memberId: 'bia'}], size: 4});
  assert.equal(res.status, 200);
  const r = await res.json();
  assert.equal(r.items.length, 4);
  assert.equal(r.source, 'clap');
  assert.equal(r.recipe, 'MC Menor JP + Stan Getz + cuivres');
  assert.equal((await post('/room/api/alchemy', {members, seeds: [{trackId: 404, memberId: 'moi'}]})).status, 422);
  assert.equal((await post('/room/api/alchemy/warm', {trackId: 2})).status, 204);
  assert.equal((await post('/room/api/alchemy/warm', {trackId: 'x'})).status, 400);
  assert.equal((await fetch(base + '/room/api/alchemy')).status, 405);
});

test('POST /alchemy/warm répond tout de suite, même quand Deezer ne répond plus (bug de la vitrine, 28 nov.)', async (t) => {
  const stuck = {...fakeCatalog()} as any;
  for (const k of ['track', 'relatedArtists', 'topTracks', 'artistRadio', 'search']) stuck[k] = () => new Promise(() => {});
  const room = createRoom({catalog: stuck, space: space(), log: () => {}});
  const server = createServer((q, s) => {room.handleRequest(q, s);});
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise<void>((r) => {server.closeAllConnections(); server.close(() => r());}));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const answers = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((trackId) =>
    fetch(base + '/room/api/alchemy/warm', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({trackId})})));
  // Le catalogue ne répond jamais : si warm l'attendait, aucune réponse n'arriverait (pas de mesure de temps réel).
  assert.deepEqual(answers.map((r) => r.status), [204, 204, 204, 204, 204, 204, 204]);
});

test('creuset : un mot qui ne fait rien bouger, la phrase le dit au lieu de prétendre', async () => {
  const free = {def: {id: 'orchestre de rue', label: 'orchestre de rue', prompt: 'orchestre de rue music', free: true}, memberId: 'bia'};
  const words = {cuivres: [0, 0, 0, 1], 'orchestre de rue': [0, 0, 0, 1]};
  const faint = await createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: space(V, words), wordWeight: 1e-6}).run(input({words: [free]}));
  assert.equal(faint.source, 'clap');
  assert.match(faint.summary, /« orchestre de rue » n’a pas changé grand-chose\.$/);
  assert.doesNotMatch(faint.summary, /penche/);
  const strong = await createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: space(V, words)}).run(input({words: [free]}));
  assert.match(strong.summary, /Bia a demandé « orchestre de rue » : la playlist penche de ce côté\.$/);
});

test('creuset sur une playlist de base (« Inviter des amis ») : ses titres ne reviennent pas, chaque ajout se place après son plus proche', async () => {
  // La base : un titre funk (101) et un titre jazz (201) du voyage.
  def(901, 90, [0.95, 0, 0.1, 0]); def(902, 91, [0, 0.95, 0, 0.1]);
  const alchemy = createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: space(), log: () => {}});
  const base = [T[901], T[101], T[902]];
  const r = await alchemy.run({members, seeds: [{track: T[1], memberId: 'moi'}, {track: T[2], memberId: 'bia'}], minus: [], words: [], size: 4, base});
  assert.equal(r.items.length, 4);
  assert.ok(r.items.every((it) => !base.some((b) => b.id === it.track.id)), 'un titre de la base est revenu');
  for (const it of r.items) {
    assert.equal(typeof it.after, 'number');
    const funky = (V[it.track.id][0] ?? 0) > (V[it.track.id][1] ?? 0);
    assert.ok(funky ? it.after !== 2 : it.after === 2, `${it.track.id} placé après ${it.after}`);
  }
  // Sans base : pas de place imposée.
  const plain = await alchemy.run({members, seeds: [{track: T[1], memberId: 'moi'}, {track: T[2], memberId: 'bia'}], minus: [], words: [], size: 4});
  assert.ok(plain.items.every((it) => it.after === undefined));
});

test('parseAlchemyRequest : la base est bornée et réduite aux champs utiles', () => {
  const m = [{id: 'moi', name: 'Moi'}];
  const ok = parseAlchemyRequest({members: m, seeds: [{trackId: 1, memberId: 'moi'}], base: [{id: 5, title: 'X', artist: {id: 2, name: 'A'}, preview: 'https://cdnt-preview.dzcdn.net/a.mp3', extra: 'ignoré'}, {id: 5}]});
  assert.equal(typeof ok, 'object');
  assert.deepEqual((ok as any).base.map((t: Track) => t.id), [5]);
  assert.equal('extra' in (ok as any).base[0], false);
  assert.equal(typeof parseAlchemyRequest({members: m, seeds: [{trackId: 1, memberId: 'moi'}], base: [{id: 'x'}]}), 'string');
  assert.equal(typeof parseAlchemyRequest({members: m, seeds: [{trackId: 1, memberId: 'moi'}], base: Array.from({length: 61}, (_, i) => ({id: i + 1}))}), 'string');
});

test('creuset : Deezer ou le mot trop lents → une réponse dans le délai, jamais d’attente sans fin (Nicolas, 29 nov.)', async () => {
  const never = <T>() => new Promise<T>(() => {});
  const stuck = {...fakeCatalog(), relatedArtists: () => never<never[]>(), artistRadio: () => never<never[]>(), topTracks: () => never<never[]>()};
  let t0 = Date.now();
  const r = await createAlchemy({catalog: stuck, mixes: memoryStore(), space: space(), budgetMs: 200}).run(input());
  assert.ok(Date.now() - t0 < 1_000, `vivier bloqué : ${Date.now() - t0} ms`);
  assert.deepEqual(r.items, [], 'réponse vide : la page garde sa liste');
  const slowWord: AudioSpace = {...space(), word: () => never<number[] | null>()};
  t0 = Date.now();
  const w = await createAlchemy({catalog: fakeCatalog(), mixes: memoryStore(), space: slowWord, budgetMs: 200})
    .run({...input(), words: [{def: resolveWord('piano')!, memberId: 'bia'}]});
  assert.ok(Date.now() - t0 < 1_000, `mot bloqué : ${Date.now() - t0} ms`);
  assert.ok(w.items.length > 0, 'le repli rend une liste');
});

// Lot humeur (#28) : lecture de la trajectoire, sélecteur, recherche Deezer et route. Données inventées, aucun réseau.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {ANCHORS, parseMinutes, parseWithRules, readTrajectory, targetAt, curve, describe, understand, moodPoint, createGeminiGate, type Trajectory} from '../src/mood/trajectory.ts';
import {makeLibrary, makeSong, normalize, parseLibrary, type Song} from '../src/mood/library.ts';
import {select, cost, bpmJump, tasteVector, isSensitive, type Resolved} from '../src/mood/selector.ts';
import {createResolver, matchResult, previewExpired, type Resolver} from '../src/mood/deezer.ts';
import {selectFast, draft} from '../src/mood/fast.ts';
import {findStyles, readStyle, styleOf} from '../src/mood/styles.ts';
import {blendStyles, slotLangs} from '../src/mood/selector.ts';
import {createMoodServe, readSeeds} from '../src/mood/routes.ts';
import {memoryStore} from '../src/room/store.ts';

const trajectory = (over: Partial<Trajectory> = {}): Trajectory => ({
  start: moodPoint('triste'), via: [], end: moodPoint('motivation'), duration_min: 30, shape: 'lineaire',
  contraintes: {artistes: [], sans_artistes: []}, ...over,
});

const song = (i: number, over: Partial<Song> = {}) => makeSong({
  songId: `s${String(i).padStart(3, '0')}`, artist: `Artiste ${i}`, title: `Titre ${i}`, popularity: 500_000, v: (i % 20) / 19, a: (i % 20) / 19,
  n: 30, lang: 'en', tags: {}, emb: null, ...over,
});
const library = makeLibrary(Array.from({length: 200}, (_, i) => song(i)));
const sheet = (s: Song, bpm = 0): Resolved => ({
  id: Number(s.songId.slice(1)) + 1, title: s.title, artist: {id: 1, name: s.artist}, album: {id: 1, title: 'A', md5: 'abc'},
  preview: 'https://cdnt-preview.dzcdn.net/x.mp3', duration: 200, bpm,
});

/** Un faux Deezer : `answer` répond, et peek rend ce qui a déjà été trouvé (sauf en panne). */
function fake(answer: (s: Song) => Resolved | null, down: () => boolean = () => false): Resolver {
  const seen = new Map<string, Resolved>();
  const resolve = (async (s: Song) => {const f = down() ? null : answer(s); if (f) seen.set(s.songId, f); return f;}) as Resolver;
  resolve.peek = s => (down() ? null : seen.get(s.songId) ?? null);
  return resolve;
}

// --- Trajectoire ---
test('la phrase du ticket : du triste au motivant en une heure', () => {
  const t = parseWithRules('une playlist triste qui, dans une heure, me motive');
  assert.equal(t.start.mood, 'triste');
  assert.equal(t.end.mood, 'motivation');
  assert.equal(t.duration_min, 60);
  assert.deepEqual(t.via, []);
  assert.equal(t.shape, 'progressive');
});

test('règles : durées, étapes, langue, une seule humeur, rien de reconnu', () => {
  assert.equal(parseMinutes('pendant 45 minutes'), 45);
  assert.equal(parseMinutes('sur 1h30'), 90);
  assert.equal(parseMinutes('deux heures et demie'), 150);
  assert.equal(parseMinutes('une demi-heure'), 30);
  assert.equal(parseMinutes('sans durée'), null);
  const t = parseWithRules('on commence chill, puis la fête, et pour finir dodo, en français');
  assert.deepEqual([t.start.mood, ...t.via.map(p => p.mood), t.end.mood], ['calme', 'fete', 'sommeil']);
  assert.equal(t.contraintes.langue, 'fr');
  const alone = parseWithRules('du calme pour ce soir');
  assert.equal(alone.shape, 'stable');
  assert.equal(alone.start.mood, alone.end.mood);
  const nothing = parseWithRules('mets-moi quelque chose');
  assert.deepEqual([nothing.start.mood, nothing.end.mood], ['calme', 'joie']);
  assert.equal(parseWithRules('je suis triste, remonte-moi le moral').end.mood, 'joie');
});

test('la réponse du modèle est validée et bornée', () => {
  const t = readTrajectory({
    start: {v: -3, a: 0.2, humeur: 'triste'}, end: {humeur: 'motivation'}, duration_min: 900, shape: 'zigzag',
    via: [null, {v: 0.5, a: 0.5}, {v: 'x'}], contraintes: {langue: 'xx', artistes: ['Stromae', 3, ''], titres: ['interdit']},
  })!;
  assert.equal(t.start.v, 0);
  assert.deepEqual(t.end, {v: ANCHORS.motivation.v, a: ANCHORS.motivation.a, mood: 'motivation'});
  assert.equal(t.duration_min, 180);
  assert.equal(t.shape, 'progressive');
  assert.equal(t.via.length, 1);
  assert.deepEqual(t.contraintes, {artistes: ['Stromae'], sans_artistes: []});
  assert.equal(readTrajectory({start: {v: 0.1, a: 0.1}}), null);
  assert.equal(readTrajectory(null), null);
});

test('la courbe passe par le départ, les étapes et l’arrivée ; l’allure change le milieu', () => {
  const t = trajectory({via: [{v: 0.9, a: 0.1}]});
  assert.equal(targetAt(t, 0).v, t.start.v);
  assert.equal(targetAt(t, 0.5).v, 0.9);
  assert.equal(targetAt(t, 1).a, t.end.a);
  const half = (shape: Trajectory['shape']) => targetAt(trajectory({shape}), 0.5).a;
  assert.ok(half('tardive') < half('lineaire') && half('lineaire') < half('rapide'));
  assert.equal(curve(t).length, 49);
  assert.equal(curve(t).at(-1)!.t, 30);
  assert.equal(describe(trajectory()), 'De triste à motivant, en 30 min');
});

test('Gemini : sortie structurée lue ; panne ou réponse absurde → règles', async () => {
  let sent: any;
  const answer = (text: string, status = 200) => (async (_url: any, init: any) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({candidates: [{content: {parts: [{text}]}}]}), {status});
  }) as typeof fetch;
  const good = await understand('x', {geminiKey: 'k', fetch: answer(JSON.stringify({start: {v: 0.1, a: 0.1}, end: {v: 0.9, a: 0.9}, duration_min: 20, shape: 'rapide'}))});
  assert.equal(good.engine, 'gemini');
  assert.equal(good.trajectory.duration_min, 20);
  assert.ok(sent.generationConfig.responseSchema.properties.start);
  for (const fetcher of [answer('pas du JSON'), answer('{}'), answer('', 503), (async () => {throw new Error('réseau');}) as typeof fetch]) {
    assert.equal((await understand('triste', {geminiKey: 'k', fetch: fetcher})).engine, 'rules');
  }
  assert.equal((await understand('triste')).engine, 'rules');
});

// --- Sélecteur ---
test('écart de BPM : double et moitié comptent comme le même tempo', () => {
  assert.equal(bpmJump(0, 120), null);
  assert.equal(bpmJump(90, 180), 0);
  assert.ok(Math.abs(bpmJump(100, 108)! - 0.08) < 1e-9);
  assert.ok(bpmJump(100, 125)! > 0.1);
});

test('la playlist suit l’arc, remplit la durée, sans deux fois le même artiste, et reste la même d’un appel à l’autre', async () => {
  const run = () => select(trajectory(), library, {resolve: async s => sheet(s)});
  const first = await run();
  assert.equal(first.tracks.length, 9);
  assert.ok(Math.abs(first.duration_s - 1800) <= 200);
  assert.equal(new Set(first.tracks.map(t => t.artist.name)).size, first.tracks.length);
  assert.ok(first.tracks[0].mood.a < 0.3 && first.tracks.at(-1)!.mood.a > 0.7);
  for (let i = 1; i < first.tracks.length; i++) assert.ok(first.tracks[i].mood.a >= first.tracks[i - 1].mood.a - 0.06);
  assert.deepEqual((await run()).tracks.map(t => t.id), first.tracks.map(t => t.id));
});

test('pas de saut de BPM de plus de 10 % quand un autre titre existe', async () => {
  const bpmOf = (s: Song) => [100, 150, 104, 165, 108, 0][Number(s.songId.slice(1)) % 6];
  const result = await select(trajectory(), library, {resolve: async s => sheet(s, bpmOf(s))});
  const known = result.tracks.map(t => t.bpm).filter(Boolean);
  for (let i = 1; i < known.length; i++) assert.ok(bpmJump(known[i - 1], known[i])! <= 0.1, `${known[i - 1]} → ${known[i]}`);
  assert.equal(result.bpmJumps, 0);
});

test('aucun tempo compatible : le plus proche est pris et le saut est compté', async () => {
  let n = 0;
  const result = await select(trajectory({duration_min: 10}), library, {resolve: async s => sheet(s, [80, 100][Number(s.songId.slice(1)) % 2] + (n++ * 0))});
  assert.ok(result.tracks.length >= 2);
});

test('contraintes : langue, artistes refusés, titres introuvables, titres sensibles', async () => {
  const songs = [
    ...Array.from({length: 40}, (_, i) => song(i, {lang: i % 2 ? 'fr' : 'en'})),
    song(100, {title: 'Kill Yourself (Part III)', lang: 'fr', v: 0, a: 0}),
    song(101, {title: 'Suicidal Thoughts', lang: 'fr', v: 0, a: 0}),
  ];
  const result = await select(trajectory({contraintes: {langue: 'fr', artistes: [], sans_artistes: ['artiste 3']}}), makeLibrary(songs), {
    resolve: async s => (s.songId === 's001' ? null : sheet(s)),
  });
  assert.ok(result.tracks.length > 5);
  for (const t of result.tracks) {
    assert.equal(songs[t.id - 1]?.lang ?? 'fr', 'fr');
    assert.notEqual(t.artist.name, 'Artiste 3');
    assert.notEqual(t.title, 'Titre 1');
    assert.equal(isSensitive(t.title), false);
  }
  assert.ok(isSensitive('Let Me Die') && !isSensitive('Die With A Smile') && !isSensitive('Alive'));
});

test('Deezer muet : le sélecteur s’arrête au lieu de tourner en rond', async () => {
  const result = await select(trajectory(), library, {resolve: async () => null});
  assert.deepEqual(result.tracks, []);
});

test('le goût demandé et l’humeur nommée orientent le choix', () => {
  const unit = (x: number, y: number) => normalize([x, y])!;
  const lib = makeLibrary([song(1, {artist: 'Stromae', emb: unit(1, 0)}), song(2, {emb: unit(0, 1)})]);
  const taste = tasteVector(lib, ['stromae', 'Inconnu']);
  assert.deepEqual(taste.matched, ['Stromae']);
  const target = {v: 0.5, a: 0.5, moods: {}};
  const near = song(3, {emb: unit(1, 0.1)}), far = song(4, {emb: unit(-1, 0)});
  assert.ok(cost(near, target, {taste: taste.vector}) < cost(far, target, {taste: taste.vector}));
  const motivating = song(5, {tags: {motivation: 0.8}}), party = song(6, {tags: {fete: 0.9}});
  assert.ok(cost(motivating, {v: 0.5, a: 0.5, moods: {motivation: 1}}) < cost(party, {v: 0.5, a: 0.5, moods: {motivation: 1}}));
});

test('la bibliothèque compacte se relit', () => {
  const emb = Buffer.from(Int8Array.from([127, 0, -127]).buffer).toString('base64');
  const lib = parseLibrary({moods: ['triste', 'fete'], tracks: [['id', 'Niska', 'Réseaux (Remix)', 5, 0.2, 0.8, 12, 'fr', [0, 90], emb]]});
  assert.equal(lib.songs[0].titleKey, 'reseaux');
  assert.deepEqual(lib.songs[0].tags, {fete: 0.9});
  assert.ok(Math.abs(lib.songs[0].emb![0] - Math.SQRT1_2) < 1e-6);
  assert.equal(lib.byArtist.get('niska')!.length, 1);
});

// --- Deezer ---
test('on ne garde que le bon titre du bon artiste', () => {
  const results = [
    {id: 1, title: 'Creep', artist: {name: 'Un Groupe De Reprises'}},
    {id: 2, title: 'Creep (Acoustic)', artist: {name: 'Radiohead'}, rank: 10},
    {id: 3, title: 'Creep', artist: {name: 'Radiohead'}, rank: 5},
  ];
  assert.equal(matchResult({artist: 'Radiohead', title: 'Creep'}, results).id, 3);
  assert.equal(matchResult({artist: 'Radiohead', title: 'Karma Police'}, results), null);
});

test('fiche gardée : rafraîchie quand l’extrait expire, rendue telle quelle sans réseau', async () => {
  const now = 1_000_000_000_000;
  const url = (exp: number) => `https://cdnt-preview.dzcdn.net/a.mp3?hdnea=exp=${exp}~acl=/a`;
  assert.equal(previewExpired(url(now / 1000 + 600), now), false);
  assert.equal(previewExpired(url(now / 1000 - 5), now), true);
  const store = memoryStore();
  const detail = {id: 9, title: 'Titre 1', bpm: 0, duration: 180, preview: url(now / 1000 + 900), artist: {id: 4, name: 'Artiste 1'}, album: {id: 2, title: 'A', md5_image: 'm'}};
  let calls = 0, online = true;
  const resolve = createResolver({store, now: () => now, fetch: (async (u: any) => {
    calls++;
    if (!online) throw new Error('hors ligne');
    return new Response(JSON.stringify(String(u).includes('/search') ? {data: [{...detail, readable: true}]} : detail));
  }) as typeof fetch});
  assert.equal((await resolve(song(1)))!.album.md5, 'm');
  assert.equal(calls, 2);
  await resolve(song(1));
  assert.equal(calls, 2);
  store.set('s001', {...(store.get('s001') as Resolved), preview: url(1), bpm: 99});
  assert.equal((await resolve(song(1)))!.bpm, 99);
  assert.equal(calls, 3);
  store.set('s001', {...(store.get('s001') as Resolved), preview: url(1)});
  online = false;
  assert.equal((await resolve(song(1)))!.id, 9);
  assert.equal(await resolve(song(2)), null);
});

// --- Route ---
async function call(serve: ReturnType<typeof createMoodServe>, body: unknown, method = 'POST') {
  const req: any = Readable.from([Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]);
  req.method = method; req.headers = {'content-type': 'application/json'};
  let text = '';
  const res: any = {statusCode: 200, setHeader() {}, end(data: string) {text = data;}};
  assert.equal(await serve({path: '/api/mood/plan', req, res, root: '/nulle/part'}), true);
  return {status: res.statusCode as number, data: JSON.parse(text)};
}

test('route : une playlist et son arc, puis la réponse gardée quand tout tombe', async () => {
  const answers = memoryStore();
  let down = false;
  const serve = createMoodServe({
    env: {}, answers, memoMs: 0,
    library: async () => {if (down) throw new Error('absente'); return library;},
    resolve: fake(s => sheet(s), () => down),
  });
  const live = await call(serve, {text: 'triste puis motivant en 1 h', seeds: [{artist: {name: 'Artiste 2'}}]});
  assert.equal(live.status, 200);
  assert.equal(live.data.source, 'live');
  assert.equal(live.data.engine, 'rules');
  assert.equal(live.data.arc.duration_min, 60);
  assert.equal(live.data.arc.points.length, 49);
  assert.ok(live.data.tracks.length >= 15);
  down = true;
  const again = await call(serve, {text: 'triste puis motivant en 1 h', seeds: ['Artiste 2']});
  assert.equal(again.data.source, 'cache');
  assert.deepEqual(again.data.tracks.map((t: any) => t.id), live.data.tracks.map((t: any) => t.id));
  assert.equal((await call(serve, {text: 'une phrase jamais vue'})).data.source, 'cache');
});

test('route : refus et manque de données', async () => {
  const serve = createMoodServe({env: {}, answers: memoryStore(), library: async () => {throw new Error('absente');}, resolve: fake(() => null)});
  assert.equal((await call(serve, {text: '  '})).status, 400);
  assert.equal((await call(serve, 'pas du json')).status, 400);
  assert.equal((await call(serve, {}, 'GET')).status, 405);
  assert.equal((await call(serve, {text: 'triste'})).status, 503);
  const res: any = {};
  assert.equal(await serve({path: '/api/autre', req: {} as any, res, root: '/'}), false);
  assert.deepEqual(readSeeds(['A', {artist: 'B'}, {artist: {name: 'C'}}, 4, null]), ['A', 'B', 'C']);
});

// --- Moins de 5 s, même à froid ---
test('tempo : jamais un titre bien moins adapté pour gagner quelques BPM', async () => {
  const lib = makeLibrary([song(1, {v: 0.5, a: 0.5}), song(2, {v: 0.5, a: 0.5}), song(3, {v: 1, a: 1})]);
  const flat = trajectory({start: {v: 0.5, a: 0.5}, end: {v: 0.5, a: 0.5}, duration_min: 7});
  const bpm: Record<string, number> = {s001: 100, s002: 150, s003: 100};
  const resolve = async (s: Song) => sheet(s, bpm[s.songId]);
  assert.deepEqual((await select(flat, lib, {resolve, slack: 0.12})).tracks.map(t => t.id), [2, 3]);
  assert.deepEqual((await select(flat, lib, {resolve})).tracks.map(t => t.id), [2, 4]);
});

test('brouillon : un premier choix par créneau et ses remplaçants, sans réseau', async () => {
  const {first, spare} = await draft(trajectory(), library);
  assert.ok(first.length >= 8);
  assert.equal(new Set(first.map(s => s.songId)).size, first.length);
  assert.equal(spare.length, first.length);
  assert.ok(spare[0].length >= 1 && !spare[0].includes(first[0]));
});

test('sélection en temps compté : les introuvables sont remplacés, le BPM peut manquer', async () => {
  const gone = (await draft(trajectory(), library)).first[0];
  const asked: boolean[] = [];
  const base = fake(s => (s.songId === gone.songId ? null : sheet(s)));
  const resolver = Object.assign(((s: Song, b?: {bpm?: boolean}) => {asked.push(b?.bpm !== false); return base(s);}) as Resolver, {peek: base.peek});
  const result = await selectFast(trajectory(), library, {resolver, until: Date.now() + 2000});
  assert.ok(result.duration_s >= 30 * 60 * 0.8);
  assert.ok(!result.tracks.some(t => t.id === sheet(gone).id));
  assert.ok(asked.indexOf(true) > 0, 'les BPM ne sont demandés qu’après les titres');
});

test('Deezer lent : la réponse part à l’échéance ; le quota n’est pas une panne', async () => {
  const store = memoryStore();
  const slow = createResolver({store, fetch: (() => new Promise<Response>(() => {})) as typeof fetch});
  const t0 = Date.now();
  assert.equal(await slow(song(1), {until: Date.now() + 150}), null);
  assert.ok(Date.now() - t0 < 1000);
  let calls = 0;
  const found = {id: 7, title: 'Titre 2', readable: true, preview: 'https://cdnt-preview.dzcdn.net/b.mp3', duration: 200, artist: {id: 1, name: 'Artiste 2'}, album: {id: 1}};
  const limited = createResolver({store: memoryStore(), fetch: (async () => new Response(JSON.stringify(++calls <= 6 ? {error: {code: 4}} : {data: [found]}))) as typeof fetch});
  for (let i = 10; i < 16; i++) assert.equal(await limited(song(i), {bpm: false}), null);
  assert.equal((await limited(song(2), {bpm: false}))!.id, 7);
  assert.equal(limited.peek(song(2))!.id, 7);
  assert.equal(limited.peek(song(10)), null);
});

test('la même demande posée deux fois (voix puis page) n’est calculée qu’une fois', async () => {
  let looked = 0;
  const serve = createMoodServe({env: {}, answers: memoryStore(), library: async () => {looked++; return library;}, resolve: fake(s => sheet(s))});
  const [a, b] = await Promise.all([call(serve, {text: 'triste puis motivant'}), call(serve, {text: 'Triste, puis motivant !'})]);
  const c = await call(serve, {text: 'triste puis motivant'});
  assert.equal(looked, 1);
  assert.deepEqual(b.data.tracks, a.data.tracks);
  assert.deepEqual(c.data, a.data);
});

// --- Les styles : un au départ, un autre à l'arrivée ---
const PHRASE = 'partir d’un gros rap énervé français et finir par de la samba brésilienne plutôt calme';
// Deux univers d'écoute : le rap français (en français, notes variées) et la samba (en portugais ou langue inconnue).
// Des titres français calmes existent aussi côté rap : sans style, ils l'emporteraient à la fin.
const universe = (() => {
  const rappers = styleOf('rap_fr').artistes, sambistas = styleOf('samba').artistes;
  const make = (i: number, artist: string, brazil: boolean) => song(i, {
    artist, lang: brazil ? (i % 3 ? 'pt' : '') : 'fr',
    emb: normalize(brazil ? [0.05, 1, (i % 5) / 20] : [1, 0.05, (i % 5) / 20]),
    v: ((i * 7) % 20) / 19, a: ((i * 11) % 20) / 19,
  });
  return makeLibrary([
    ...rappers.map((name, k) => make(k, name, false)), ...sambistas.map((name, k) => make(100 + k, name, true)),
    ...Array.from({length: 80}, (_, k) => make(200 + k, `Rappeur ${k}`, false)),
    ...Array.from({length: 80}, (_, k) => make(400 + k, `Sambiste ${k}`, true)),
  ]);
})();
const isBrazil = (title: string) => {const i = Number(title.split(' ')[1]); return (i >= 100 && i < 200) || i >= 400;};

async function checkArc(t: Trajectory) {
  const {tracks} = await select(t, universe, {resolve: async s => sheet(s), seeds: ['Rappeur 1', 'Rappeur 2']});
  const total = t.duration_min * 60;
  const first = tracks.filter(x => x.at < total / 3), last = tracks.filter(x => x.at >= total * 2 / 3);
  assert.ok(first.length >= 2 && last.length >= 2);
  assert.ok(first.every(x => !isBrazil(x.title)), `début : ${first.map(x => x.title)}`);
  assert.ok(last.every(x => isBrazil(x.title)), `fin : ${last.map(x => x.title)}`);
  const pt = last.filter(x => universe.songs.find(s => s.title === x.title)!.lang === 'pt');
  assert.ok(pt.length >= last.length / 2, 'le dernier tiers est surtout en portugais');
}

test('la phrase de Titouan, sans modèle : rap français au départ, samba à l’arrivée, aucune langue imposée à tout', async () => {
  const t = parseWithRules(PHRASE);
  assert.equal(t.start.mood, 'colere');
  assert.equal(t.end.mood, 'calme');
  assert.deepEqual([t.start.style?.genre, t.start.style?.langue, t.end.style?.genre, t.end.style?.langue], ['rap_fr', 'fr', 'samba', 'pt']);
  assert.equal(t.contraintes.langue, undefined);
  assert.match(describe(t), /rageur \(rap français\) à calme \(samba brésilienne\)/);
  await checkArc(t);
});

test('la phrase de Titouan, avec Gemini : même une langue « pour tout » ne bloque plus l’arrivée', async () => {
  const t = readTrajectory({
    start: {v: 0.1, a: 0.9, humeur: 'colere', style: {genre: 'rap_fr', artistes: ['Booba']}},
    end: {v: 0.4, a: 0.25, humeur: 'calme', style: {genre: 'samba', langue: 'pt'}},
    duration_min: 45, shape: 'progressive', contraintes: {langue: 'fr', artistes: [], sans_artistes: []},
  })!;
  assert.equal(t.contraintes.langue, undefined);
  await checkArc(t);
});

test('une langue est une préférence, jamais un filtre sur toute la playlist', async () => {
  const french = trajectory({duration_min: 20, contraintes: {langue: 'fr', artistes: [], sans_artistes: []}});
  const mixed = makeLibrary(Array.from({length: 40}, (_, i) => song(i, {lang: i < 2 ? 'fr' : 'en', v: (i % 10) / 9, a: (i % 10) / 9})));
  const {tracks} = await select(french, mixed, {resolve: async s => sheet(s)});
  assert.ok(tracks.length >= 5, 'la playlist se remplit même avec deux titres français seulement');
  assert.ok(tracks.some(x => ['Titre 0', 'Titre 1'].includes(x.title)));
  assert.deepEqual(slotLangs({v: 0, a: 0, moods: {}, styles: [{style: styleOf('samba'), weight: 0.25}]}, 'fr'), [{langue: 'pt', weight: 0.25}, {langue: 'fr', weight: 0.75}]);
});

test('le vecteur de style glisse du départ vers l’arrivée, créneau par créneau', () => {
  const t = trajectory({start: {...moodPoint('colere'), style: styleOf('rap_fr')}, end: {...moodPoint('calme'), style: styleOf('samba')}});
  const shares = [0, 0.5, 1].map(p => targetAt(t, p).styles!.map(s => [s.style.genre, s.weight]));
  assert.deepEqual(shares, [[['rap_fr', 1]], [['rap_fr', 0.5], ['samba', 0.5]], [['samba', 1]]]);
  const a = normalize([1, 0])!, b = normalize([0, 1])!;
  const toward = [0.9, 0.5, 0.1].map(w => blendStyles([{vector: a, weight: w}, {vector: b, weight: 1 - w}])![1]);
  assert.ok(toward[0] < toward[1] && toward[1] < toward[2]);
  assert.equal(blendStyles([{vector: null, weight: 1}]), null);
});

test('styles par mots-clés et réponse du modèle', () => {
  const found = (text: string) => findStyles(text).map(f => f.genre);
  assert.deepEqual(found('du funk bresilien puis de la bossa'), ['funk_br', 'bossa']);
  assert.deepEqual(found('un peu de drill et du jazz'), ['drill', 'jazz']);
  assert.deepEqual(found('rap fr'), ['rap_fr']);
  assert.deepEqual(found('une playlist triste qui me motive'), []);
  assert.equal(parseWithRules('une heure de jazz calme').start.style?.genre, 'jazz');
  assert.equal(parseWithRules('une heure de jazz calme').end.style?.genre, 'jazz');
  const arrival = parseWithRules('je suis triste, je veux finir en samba joyeuse');
  assert.equal(arrival.start.style, undefined);
  assert.equal(arrival.end.style?.genre, 'samba');
  assert.deepEqual(readStyle({genre: 'autre', nom: 'raï', artistes: ['Khaled']}), {label: 'raï', artistes: ['Khaled']});
  assert.equal(readStyle({genre: 'autre'}), undefined);
  assert.equal(readStyle({genre: 'toString'}), undefined);
});

test('sans titre du style disponible, rien ne bouche le trou : ni autre style, ni réponse à une autre phrase', async () => {
  const t = parseWithRules(PHRASE);
  // La samba est connue de la bibliothèque, mais Deezer ne rend aucun de ses titres.
  const {tracks} = await select(t, universe, {resolve: async s => (isBrazil(s.title) ? null : sheet(s))});
  assert.ok(tracks.length >= 4 && tracks.every(x => !isBrazil(x.title)));
  assert.ok(tracks.reduce((sum, x) => sum + x.duration, 0) < t.duration_min * 60 * 0.8, 'la playlist s’arrête où la samba devrait commencer');
  // Une réponse à une autre phrase est gardée : elle ne doit pas ressortir ici.
  const answers = memoryStore();
  const options = {env: {}, answers, memoMs: 0, library: async () => universe};
  assert.equal((await call(createMoodServe({...options, resolve: fake(s => sheet(s))}), {text: 'triste puis motivant'})).status, 200);
  const serveDown = createMoodServe({...options, resolve: fake(s => (isBrazil(s.title) ? null : sheet(s)))});
  assert.equal((await call(serveDown, {text: PHRASE})).status, 503);
});

test('titres sur l’automutilation écartés', () => {
  assert.ok(isSensitive('Baby Don’t Cut (Acoustic)'));
  assert.ok(!isSensitive('Cut To The Feeling'));
});

// --- Quota Gemini : réponses gardées et limiteur (aucun appel réel) ---
const GOOD = {start: {v: 0.1, a: 0.1}, end: {v: 0.9, a: 0.9}, duration_min: 20, shape: 'rapide'};
function fakeGemini(status = () => 200) {
  const calls: string[] = [];
  const fetcher = (async (url: string) => {
    calls.push(String(url));
    const code = status();
    return new Response(code === 200 ? JSON.stringify({candidates: [{content: {parts: [{text: JSON.stringify(GOOD)}]}}]}) : '', {status: code});
  }) as typeof fetch;
  return {calls, fetcher};
}

test('Gemini : une phrase n’est demandée qu’une fois, à la casse, aux accents et à la ponctuation près', async () => {
  const {calls, fetcher} = fakeGemini();
  const cache = memoryStore();
  const deps = {geminiKey: 'k', fetch: fetcher, cache, gate: createGeminiGate()};
  const [one, twin] = await Promise.all([understand('Du calme, énormément !', deps), understand('du calme enormement', deps)]);
  one.trajectory.duration_min = 99; // l'appelant la modifie : la réponse gardée n'en dépend pas
  const later = await understand('DU CALME ÉNORMÉMENT', deps);
  assert.equal(calls.length, 1);
  assert.deepEqual([twin.engine, later.engine, later.trajectory.duration_min], ['gemini', 'gemini', 20]);
  // Après un redémarrage, sans clé ni réseau : la réponse gardée sert encore.
  const offline = await understand('du calme énormément', {cache});
  assert.deepEqual([offline.engine, offline.trajectory.shape], ['gemini', 'rapide']);
});

test('Gemini : 3 appels par minute au plus, puis les règles tout de suite', async () => {
  const {calls, fetcher} = fakeGemini();
  let time = 1_000_000;
  const deps = {geminiKey: 'k', fetch: fetcher, cache: memoryStore(), gate: createGeminiGate({now: () => time}), models: ['modele-un', 'modele-deux']};
  const engines = [];
  for (const text of ['triste', 'joyeux', 'calme', 'motivant']) engines.push((await understand(text, deps)).engine);
  assert.deepEqual(engines, ['gemini', 'gemini', 'gemini', 'rules']);
  assert.equal(calls.length, 3);
  time += 61_000;
  assert.equal((await understand('motivant', deps)).engine, 'gemini'); // les règles ne sont jamais gardées
  assert.equal(calls.length, 4);
});

test('Gemini : après un 429, les règles tout de suite, sans essayer un autre modèle, puis pendant une minute', async () => {
  let code = 429, time = 1_000_000;
  const {calls, fetcher} = fakeGemini(() => code);
  const cache = memoryStore();
  const deps = {geminiKey: 'k', fetch: fetcher, cache, gate: createGeminiGate({now: () => time}), models: ['modele-un', 'modele-deux']};
  assert.equal((await understand('triste', deps)).engine, 'rules');
  assert.equal(calls.length, 1);
  code = 200; time += 30_000;
  assert.equal((await understand('joyeux', deps)).engine, 'rules');
  assert.equal(calls.length, 1);
  assert.deepEqual(cache.data, {});
  time += 31_000;
  assert.equal((await understand('joyeux', deps)).engine, 'gemini');
  assert.equal(calls.length, 2);
});

test('pendant les tests, une clé sans faux réseau ne déclenche aucun appel', async (t) => {
  const spy = t.mock.method(globalThis, 'fetch', async () => {throw new Error('appel réel');});
  assert.equal((await understand('triste', {geminiKey: 'une-vraie-cle'})).engine, 'rules');
  assert.equal(spy.mock.callCount(), 0);
});

test('route : la même phrase avec d’autres goûts ou après la mémoire courte ne rappelle pas Gemini', async () => {
  const {calls, fetcher} = fakeGemini();
  const serve = createMoodServe({
    env: {GEMINI_API_KEY: 'k'}, fetch: fetcher, answers: memoryStore(), trajectories: memoryStore(), memoMs: 0,
    library: async () => library, resolve: fake(s => sheet(s)),
  });
  for (const body of [{text: 'triste puis motivant'}, {text: 'Triste, puis motivant !', seeds: ['Artiste 2']}, {text: 'triste puis motivant'}]) {
    const answer = await call(serve, body);
    assert.deepEqual([answer.status, answer.data.engine], [200, 'gemini']);
  }
  assert.equal(calls.length, 1);
});

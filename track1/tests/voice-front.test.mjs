// Fonctions pures du front de la voix (lot « voix », ticket #15), testées sous Node sans navigateur.
import test from 'node:test';
import assert from 'node:assert/strict';

// voice.js touche window et document à l'import : on pose le strict nécessaire.
globalThis.window = globalThis;
globalThis.document = { dispatchEvent() {}, addEventListener() {} };
const { trimTail, spreadWords, shortcut, normalizeTastes, tastesFromGraphql, tastesFromDemo, loadTastes, FAVORITE_ARTISTS_QUERY, voice } = await import('../public/voice/voice.js');
const { readFile } = await import('node:fs/promises');

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const DEMO = JSON.parse(await readFile(new URL('../public/voice/gouts-demo.json', import.meta.url), 'utf8'));
const favorites = (names) => ({ data: { me: { userFavorites: { artists: { edges: names.map((name) => ({ node: { name } })) } } } } });

/** Un faux `fetch` : session, relais GraphQL et fichier de démo, chacun remplaçable ; note chaque appel. */
function fakeFetch({ session = { authenticated: true, csrf: 'jeton' }, pipe = favorites(['Damso', 'Daft Punk']), demo = DEMO, delay = 0 } = {}) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    calls.push({ url, init });
    if (delay) await new Promise((resolve, reject) => { const t = setTimeout(resolve, delay); init.signal?.addEventListener('abort', () => { clearTimeout(t); reject(new Error('aborted')); }); });
    if (url === '/api/session') return session instanceof Error ? Promise.reject(session) : json(session);
    if (url === '/api/pipe') return pipe instanceof Error ? Promise.reject(pipe) : json(pipe);
    if (url === '/voice/gouts-demo.json') return demo ? json(demo) : json({ error: 'not_found' }, 404);
    if (url === '/api/voice/understand') return json({ intent: { intent: 'inconnu' }, say: '', model: 'faux' });
    return json({}, 404);
  };
  return { fetcher, calls };
}

test('normalizeTastes : dédoublonne, borne à 40 artistes, 12 genres et 80 caractères, écarte ce qui n’est pas du texte', () => {
  const many = Array.from({ length: 60 }, (_, i) => `Artiste ${i}`);
  const out = normalizeTastes({ artists: ['  Damso ', 'damso', 'DAMSO', null, 42, { name: 'x' }, '', '   ', 'a'.repeat(200), ...many], genres: Array.from({ length: 20 }, (_, i) => `Genre ${i}`).concat(['Genre 0']) });
  assert.equal(out.artists.length, 40);
  assert.equal(out.artists[0], 'Damso');
  assert.equal(out.artists.filter((a) => a.toLowerCase() === 'damso').length, 1);
  assert.equal(out.artists[1], 'a'.repeat(80));
  assert.ok(out.artists.every((a) => typeof a === 'string' && a.length <= 80));
  assert.equal(out.genres.length, 12);
  assert.deepEqual(normalizeTastes(null), { artists: [], genres: [] });
  assert.deepEqual(normalizeTastes({ artists: 'Damso', genres: { 0: 'rap' } }), { artists: [], genres: [] });
});

test('tastesFromGraphql lit les artistes favoris, et rend null sur une erreur GraphQL (même en HTTP 200) ou une réponse vide', () => {
  assert.deepEqual(tastesFromGraphql(favorites(['Soprano', "Keen' V", 'Soprano', ''])), { artists: ['Soprano', "Keen' V"], genres: [] });
  assert.equal(tastesFromGraphql({ data: null, errors: [{ message: 'Forbidden' }] }), null);
  assert.equal(tastesFromGraphql({ ...favorites(['Soprano']), errors: [{ message: 'partiel' }] }), null);
  assert.equal(tastesFromGraphql(favorites([])), null);
  assert.equal(tastesFromGraphql({ data: { me: null } }), null);
  assert.equal(tastesFromGraphql(null), null);
  assert.equal(tastesFromGraphql({ data: { me: { userFavorites: { artists: { edges: [null, { node: null }, { node: { name: 7 } }] } } } } }), null);
  assert.match(FAVORITE_ARTISTS_QUERY, /me \{ userFavorites \{ artists\(first: 40\) \{ edges \{ node \{ name \} \} \} \} \}/);
});

test('tastesFromDemo lit le profil de démo, borné', () => {
  const out = tastesFromDemo(DEMO);
  assert.equal(out.artists.length, 40, 'le fichier en a plus : 40 au plus');
  assert.ok(out.artists.includes('Damso') && out.artists.includes('Daft Punk'));
  assert.ok(out.genres.includes('Rap Français') && out.genres.length <= 12);
  assert.equal(tastesFromDemo({}), null);
  assert.equal(tastesFromDemo('pas un objet'), null);
});

test('loadTastes : le compte Deezer connecté d’abord, avec le jeton CSRF et la requête des favoris', async () => {
  const { fetcher, calls } = fakeFetch();
  assert.deepEqual(await loadTastes(fetcher), { artists: ['Damso', 'Daft Punk'], genres: [], source: 'deezer' });
  const pipe = calls.find((c) => c.url === '/api/pipe');
  assert.equal(pipe.init.method, 'POST');
  assert.equal(pipe.init.headers['X-CSRF-Token'], 'jeton');
  assert.deepEqual(JSON.parse(pipe.init.body), { query: FAVORITE_ARTISTS_QUERY, variables: {} });
  assert.ok(!calls.some((c) => c.url === '/voice/gouts-demo.json'), 'pas besoin du profil de démo');
});

test('loadTastes : profil de démo si personne n’est connecté, si GraphQL renvoie une erreur ou si Deezer tombe', async () => {
  const anonymous = fakeFetch({ session: { authenticated: false } });
  const out = await loadTastes(anonymous.fetcher);
  assert.equal(out.source, 'demo');
  assert.ok(out.artists.includes('Damso'));
  assert.ok(!anonymous.calls.some((c) => c.url === '/api/pipe'), 'pas de relais sans connexion');
  assert.equal((await loadTastes(fakeFetch({ pipe: { data: null, errors: [{ message: 'Unauthorized' }] } }).fetcher)).source, 'demo');
  assert.equal((await loadTastes(fakeFetch({ pipe: favorites([]) }).fetcher)).source, 'demo');
  assert.equal((await loadTastes(fakeFetch({ session: new Error('réseau') }).fetcher)).source, 'demo');
  assert.equal((await loadTastes(fakeFetch({ pipe: new Error('réseau') }).fetcher)).source, 'demo');
});

test('loadTastes ne lève jamais d’erreur et tient son délai, même si tout est lent ou absent', async () => {
  assert.deepEqual(await loadTastes(fakeFetch({ session: { authenticated: false }, demo: null }).fetcher), { artists: [], genres: [], source: 'demo' });
  assert.deepEqual(await loadTastes(async () => { throw new Error('hors ligne'); }), { artists: [], genres: [], source: 'demo' });
  const started = Date.now();
  const slow = await loadTastes(fakeFetch({ delay: 10_000 }).fetcher, 300);
  assert.deepEqual(slow, { artists: [], genres: [], source: 'demo' });
  assert.ok(Date.now() - started < 1000, `trop long : ${Date.now() - started} ms`);
});

test('voice.understand envoie les goûts de l’auditeur quand l’appelant n’en donne pas, et respecte ceux qu’il donne', async () => {
  const { fetcher, calls } = fakeFetch();
  const realFetch = globalThis.fetch;
  globalThis.fetch = fetcher;
  try {
    const sent = async () => JSON.parse(calls.filter((c) => c.url === '/api/voice/understand').at(-1).init.body);
    assert.deepEqual(await voice.tastes(), { artists: ['Damso', 'Daft Punk'], genres: [], source: 'deezer' });
    await voice.understand('Je pars de Paris et je rejoins mes potes à São Paulo', { context: { current: { artist: 'Damso' } } });
    const body = await sent();
    assert.deepEqual(body.tastes, { artists: ['Damso', 'Daft Punk'], genres: [] }, 'sans le champ source');
    assert.deepEqual(body.context, { current: { artist: 'Damso' } });
    await voice.understand('Paris → Rio', { tastes: { artists: ['Justice'], genres: ['électro'] } });
    assert.deepEqual((await sent()).tastes, { artists: ['Justice'], genres: ['électro'] });
    const before = calls.filter((c) => c.url === '/api/session').length;
    await voice.understand('encore');
    assert.equal(calls.filter((c) => c.url === '/api/session').length, before, 'goûts gardés pour la page : Deezer n’est pas rappelé');
  } finally { globalThis.fetch = realFetch; }
});

test('trimTail coupe le silence de fin en gardant 0,3 s, et laisse le reste', () => {
  const rate = 1000, x = new Float32Array(5000);
  for (let i = 500; i < 2500; i++) x[i] = 0.5 * Math.sin(i / 3);
  const out = trimTail(x, rate);
  assert.ok(out.length >= 2700 && out.length <= 2810, String(out.length));
  assert.equal(trimTail(new Float32Array(2000), rate).length, 2000, 'tout silencieux : inchangé');
  const full = new Float32Array(1000).fill(0.4);
  assert.equal(trimTail(full, rate).length, 1000);
});

test('raccourcis : seulement les phrases sans ambiguïté', () => {
  assert.equal(shortcut("C'est qui, lui ?", true).intent.intent, 'fiche');
  assert.equal(shortcut('c est qui', true).intent.intent, 'fiche');
  assert.equal(shortcut("C'est qui ?", false), null, 'rien ne joue : au modèle de répondre');
  assert.equal(shortcut("C'est qui Ma2x ?", true), null, 'un nom est donné : au modèle');
  assert.equal(shortcut('Deezer, c’est quoi cette musique déjà ?'.replace('’', "'"), false).intent.intent, 'hum');
  assert.equal(shortcut("c'est quoi ce son", false).intent.intent, 'hum');
  assert.equal(shortcut("c'est quoi ce son déjà, celui de Daft Punk", false), null);
  assert.equal(shortcut('Je pars de Paris et je rejoins mes potes à São Paulo', true), null);
  assert.equal(shortcut('', true), null);
});

test('spreadWords répartit la durée au prorata des mots', () => {
  const w = spreadWords('un deux trois', 3);
  assert.equal(w.length, 3);
  assert.equal(w[0].start, 0);
  assert.ok(Math.abs(w[2].stop - 3) < 1e-9);
});

// --- Trajet d'humeur : phrase réécrite pour l'agent du voyage, et indice d'humeur côté page ---
test("la phrase réécrite d'un trajet d'humeur est comprise par l'analyse du lot trajet", async () => {
  const { planSentence, speaksOfMood } = await import('../public/voice/voice.js');
  const { parse } = await import('../public/agent/agent.js');
  const sentence = planSentence({ from: 'Soul', to: 'Rap français', via: ['Funk'], avoid: ['Metal'], minutes: 45 });
  assert.equal(sentence, 'Je pars de Soul, je finis en Rap français, en passant par Funk, sans Metal, pendant 45 minutes.');
  const plan = parse(sentence);
  assert.equal(plan.intent, 'plan');
  assert.equal(plan.from, 'Soul'); assert.equal(plan.to, 'Rap français');
  assert.deepEqual(plan.via, ['Funk']); assert.deepEqual(plan.avoid, ['Metal']); assert.equal(plan.minutes, 45);
  for (const zone of ['Blues', 'Pause acoustique', 'Néo-classique', 'Années 80', 'R&B', 'Hip-Hop Old School', 'Funk brésilien', 'Soul & Funk']) {
    const p = parse(planSentence({ from: zone, to: 'Dance' }));
    assert.equal(p.from, zone, zone); assert.equal(p.to, 'Dance', zone);
  }
  assert.equal(planSentence({ from: null, to: 'Dance' }), '');
  assert.ok(speaksOfMood("j'ai le moral à zéro, fais-moi une playlist sur ce sentiment"));
  assert.ok(speaksOfMood('un truc pour courir ce soir'));
  assert.ok(!speaksOfMood('Je pars de Paris, je finis à São Paulo, en passant par la drill UK'));
});

test("l'indice d'humeur de la page couvre chaque famille de la table du serveur", async () => {
  const { speaksOfMood } = await import('../public/voice/voice.js');
  const { MOODS } = await import('../src/voice/humeur.ts');
  for (const mood of MOODS) for (const word of mood.words) assert.ok(speaksOfMood(`une playlist ${word}`), `${mood.key} : ${word}`);
});

test('« Proche de » s’élide devant une voyelle', async () => {
  const { closeTo } = await import('../public/voice/voice.js');
  assert.equal(closeTo('Arma Jackson'), 'Proche d’Arma Jackson');
  assert.equal(closeTo('Élise Mélinand'), 'Proche d’Élise Mélinand');
  assert.equal(closeTo('Yseult'), 'Proche d’Yseult');
  assert.equal(closeTo('Damso'), 'Proche de Damso');
  assert.equal(closeTo('Hamza'), 'Proche de Hamza');
  assert.equal(closeTo('Youssoupha'), 'Proche de Youssoupha');
});

test('fiche par le compte connecté : la requête de bio retombe sur sa seconde forme, les chiffres partent avec', async () => {
  const { voice, BIO_QUERIES, FACTS_QUERIES, factsFromGraphql } = await import('../public/voice/voice.js');
  const real = globalThis.fetch, sent = [];
  const reply = (data) => ({ ok: true, json: async () => data });
  const graph = { fansCount: 85912, topTracks: { edges: [{ node: { title: 'Rappelle-Toi' } }] }, relatedArtist: { edges: [{ node: { name: 'RIDSA' } }] } };
  const server = (bio) => async (url, init) => {
    if (url === '/api/session') return reply({ authenticated: true, csrf: 'jeton' });
    const body = JSON.parse(init.body);
    if (url === '/api/pipe') {
      assert.equal(init.headers['X-CSRF-Token'], 'jeton');
      if (body.query === BIO_QUERIES[0]) return reply({ data: null, errors: [{ message: 'Cannot query field "full"' }] });
      if (body.query === BIO_QUERIES[1]) return reply({ data: { artist: { name: 'MA2X', bio: bio ? { summary: bio } : null } } });
      if (body.query === FACTS_QUERIES[0]) return reply({ data: { artist: { name: 'MA2X', ...graph } } });
    }
    sent.push([url, body]); return reply({ artistId: '4346637', name: 'MA2X' });
  };
  try {
    globalThis.fetch = server('MA2X est un chanteur français révélé sur Internet, connu pour ses titres pop urbaine.');
    await voice.deezerBio(4346637);
    assert.equal(sent[0][0], '/api/fiche/4346637/bio');
    assert.equal(sent[0][1].facts.fans, 85912); assert.deepEqual(sent[0][1].facts.related, [{ id: 0, name: 'RIDSA' }]);
    globalThis.fetch = server(null); // pas de biographie chez Deezer : fiche « catalogue » depuis ses chiffres
    await voice.deezerBio(4346637);
    assert.equal(sent[1][0], '/api/fiche/4346637/facts');
    assert.deepEqual(sent[1][1].facts.topTracks, [{ id: 0, title: 'Rappelle-Toi' }]);
    globalThis.fetch = async (url) => reply(url === '/api/session' ? { authenticated: false } : {});
    assert.equal(await voice.deezerBio(4346637), null); // personne de connecté : rien n'est tenté
  } finally { globalThis.fetch = real; }
  assert.equal(factsFromGraphql({ data: null, errors: [{}] }), null);
});

test('la voix dit une fiche courte : les premières phrases entières en 200 caractères, au moins une', async () => {
  const { shortBio } = await import('../public/voice/voice.js');
  const gudin = 'Eduardo Gudin, né à São Paulo le 14 octobre 1950, est un compositeur, guitariste, arrangeur, producteur de musique et professeur brésilien. Il a composé plus de trois cents chansons, enregistrées par plusieurs interprètes.';
  assert.equal(shortBio(gudin), 'Eduardo Gudin, né à São Paulo le 14 octobre 1950, est un compositeur, guitariste, arrangeur, producteur de musique et professeur brésilien.');
  assert.equal(shortBio('Courte. Encore courte. Et une troisième.'), 'Courte. Encore courte. Et une troisième.');
  const long = 'a'.repeat(260) + '.';
  assert.equal(shortBio(`${long} Suite.`), long); // une première phrase trop longue est dite entière, jamais coupée au milieu
  assert.equal(shortBio(''), '');
});

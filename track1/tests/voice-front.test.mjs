// Fonctions pures du front de la voix (lot « voix », ticket #15), testées sous Node sans navigateur.
import test from 'node:test';
import assert from 'node:assert/strict';

// voice.js touche window et document à l'import : on pose le strict nécessaire.
globalThis.window = globalThis;
globalThis.document = { dispatchEvent() {}, addEventListener() {} };
const { trimTail, spreadWords, shortcut, createEndpointer, normalizeTastes, tastesFromGraphql, tastesFromDemo, loadTastes, FAVORITE_ARTISTS_QUERY, voice } = await import('../public/voice/voice.js');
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

// Phrases relevées dans la transcription réelle, et pièges : dès qu'un nom, un lieu, un style ou une question précise
// apparaît, la phrase reste au modèle.
const FICHE_PHRASES = [
  'C’est quoi cet article ?', // la transcription de « c'est qui cet artiste ? »
  "C'est quoi cet artiste ?",
  "C'est qui cet article ?",
  "c'est qui lui",
  'Qui chante ?',
  "C'est qui qui chante ça ?",
  'Qui c’est, ce mec ?',
  'Deezer, c’est qui cet artiste ?',
  "Euh… c'est qui la chanteuse ?",
  'Qui est-ce ?',
  "C'est de qui, ça ?",
  "Dis-moi, c'est qui ?",
  'qui chante ce morceau',
  'C’est qui ?',
  "Qui c'est ?",
  "c'est qui ce groupe",
  "Tu sais qui c'est ?",
  "C'est quoi ce groupe ?",
  "c'est qui ça qui chante",
  "Et elle, c'est qui ? Deezer",
  'C est qui, stp ?',
  "Qui c'est ce rappeur ?",
];
const HUM_PHRASES = [
  "J'ai un air dans la tête",
  'Je te la fredonne',
  'Je vais te la fredonner.',
  "J'ai une chanson dans la tête, attends, je te la fredonne",
  'Deezer, c’est quoi cette musique déjà ? La la la la',
  "C'est quoi déjà cette chanson ?",
  "Qu'est-ce que c'est, cette musique ?",
  "c'est quoi ce morceau déjà",
  "J'ai un truc en tête",
  "C'est quoi cet air ? Hmmm",
  'Écoute, je te le fredonne',
];
const MODEL_PHRASES = [
  ["C'est qui Ma2x ?", 'un nom'],
  ["C'est qui, il vient d'où ?", 'une question précise'],
  ["Il vient d'où ?", 'une question précise'],
  ['Qui chante Alors on danse ?', 'un titre nommé'],
  ["C'est qui qui chante avec lui ?", 'un featuring'],
  ["Qui c'est ce mec, il a quel âge ?", 'une question précise'],
  ["C'est quoi ce style ?", 'un style'],
  ["C'est quoi ce genre de musique ?", 'un style'],
  ["C'est quoi cet album ?", 'un album'],
  ["C'est quoi ce son de rap ?", 'un style'],
  ["J'ai un air de Stromae dans la tête", 'un nom'],
  ["Je te la fredonne, c'est du jazz", 'un style'],
  ["C'est qui le batteur ?", 'un musicien précis'],
  ["C'est qui le producteur ?", 'un rôle précis'],
  ["C'est qui lui, à Rio ?", 'un lieu'],
  ["C'est quoi cette musique à Paris ?", 'un lieu'],
  ['Lance du rap', 'une commande'],
  ["C'est quoi la suite ?", 'autre chose'],
  ["C'est qui qui chante ça, Angèle ?", 'un nom'],
  ["C'est qui cet artiste brésilien ?", 'un pays'],
  ['Qui chante en featuring ?', 'une précision'],
  ["C'est quoi cet article sur Damso ?", 'un nom'],
  ["c'est quoi ce son déjà, celui de Daft Punk", 'un nom'],
  ['Qui est ce mec qui a fait la musique de Drive ?', 'un film'],
  ['Je pars de Paris et je rejoins mes potes à São Paulo', 'un voyage'],
  ['la la la', 'rien que l’air'],
  ['Deezer', 'rien'],
  ['euh', 'rien'],
  ['', 'vide'],
];

test('raccourcis « c’est qui ? » : les variantes entendues, pendant un titre seulement', () => {
  for (const phrase of FICHE_PHRASES) {
    assert.deepEqual(shortcut(phrase, true), { intent: { intent: 'fiche' }, say: '', model: 'raccourci' }, phrase);
    assert.equal(shortcut(phrase, false), null, `rien ne joue : au modèle (${phrase})`);
  }
});

test('raccourcis du fredonnement : l’ouverture d’un air, qu’un titre joue ou non', () => {
  for (const phrase of HUM_PHRASES) for (const playing of [true, false]) assert.equal(shortcut(phrase, playing)?.intent.intent, 'hum', `${phrase} (${playing})`);
});

test('raccourcis : un nom, un lieu, un style ou une question précise laissent la phrase au modèle', () => {
  assert.ok(FICHE_PHRASES.length + HUM_PHRASES.length + MODEL_PHRASES.length >= 40);
  assert.ok(MODEL_PHRASES.length >= 20);
  for (const [phrase, why] of MODEL_PHRASES) for (const playing of [true, false]) assert.equal(shortcut(phrase, playing), null, `${phrase} : ${why}`);
  assert.equal(shortcut(null, true), null);
  assert.equal(shortcut(undefined, true), null);
});

// --- Fin de parole : suites de niveaux simulées, une image toutes les 16 ms (requestAnimationFrame à 60 Hz) ---

/** Une voix qui parle : le niveau varie d'une syllabe à l'autre autour de `level`. */
const speech = (level) => (i) => level * [1, 0.7, 1.2, 0.3, 0.9][i % 5];
/** Un air fredonné : son tenu, qui bouge peu (une image de 5 ms couvre moins d'une période de la voix). */
const humming = (level) => (i) => level * [1, 0.75, 1.15, 0.85][i % 4];
const flat = (level) => () => level;

/**
 * Joue des segments [durée en ms, niveau(i) ou nombre] dans un détecteur. Rend l'instant de l'arrêt (ms depuis le début),
 * ou null s'il ne s'arrête pas. L'horloge démarre loin de 0, comme performance.now().
 */
function play(endpointer, segments, frameMs = 16) {
  const origin = 5000;
  let t = 0, i = 0;
  for (const [ms, source] of segments) {
    const level = typeof source === 'function' ? source : flat(source);
    for (const end = t + ms; t < end; t += frameMs, i++) if (endpointer.push(level(i), origin + t)) return t;
  }
  return null;
}

test('fin de parole : une phrase puis le silence, arrêt une seconde après la fin', () => {
  const at = play(createEndpointer(), [[1500, speech(0.1)], [4000, 0.002]]);
  assert.ok(at > 2500 && at <= 2550, String(at));
});

test('fin de parole : une hésitation de 0,7 s au milieu de la phrase ne coupe pas', () => {
  const at = play(createEndpointer(), [[1000, speech(0.1)], [700, 0.002], [1000, speech(0.1)], [4000, 0.002]]);
  assert.ok(at > 3700 && at <= 3750, `coupé à ${at} ms`);
  // Une pause plus longue que silenceMs, elle, termine la phrase.
  assert.ok(play(createEndpointer(), [[1500, speech(0.1)], [1200, 0.002], [1000, speech(0.1)]]) < 2600);
});

test('fin de parole : bruit de fond constant à 0,01 et voix à 0,1, arrêt une seconde après la voix', () => {
  for (const smoothMs of [200, 0]) {
    const at = play(createEndpointer({ smoothMs }), [[1000, 0.01], [1500, (i) => speech(0.1)(i) + 0.01], [4000, 0.01]]);
    assert.ok(at > 3500 && at <= 3550, `smoothMs ${smoothMs} : ${at}`);
  }
  // Limite connue : du bruit seul à 0,01 dépasse le plancher (0,008) et compte comme du son ; l'écoute ne s'arrête pas
  // d'elle-même (c'est maxMs qui coupe). Elle ne coupe jamais trop tôt, ce qui est le bon côté de l'erreur.
  assert.equal(play(createEndpointer(), [[10_000, 0.01]]), null);
});

test('fin de parole : un fredonnement doux et tenu va jusqu’au bout', () => {
  const at = play(createEndpointer(), [[5000, humming(0.02)], [3000, 0.001]]);
  assert.ok(at > 6000 && at <= 6050, String(at));
});

test('fin de parole : un air fredonné après la phrase n’est plus coupé par une consonne explosive (défaut corrigé)', () => {
  // « C'est quoi cette musique déjà ? » à 0,1, avec un « p » qui monte à 0,45 sur une image, puis l'air à 0,03 pendant 4 s.
  const segments = [[1500, (i) => (i === 40 ? 0.45 : speech(0.1)(i))], [4000, humming(0.03)], [3000, 0.001]];
  const at = play(createEndpointer(), segments);
  assert.ok(at > 6500 && at <= 6550, `coupé à ${at} ms`);
  // L'ancienne règle (pic sur une image brute, smoothMs: 0) mettait le seuil à 0,45 × 0,15 = 0,0675 : l'air passait pour
  // du silence et l'écoute s'arrêtait une seconde après le début de l'air.
  const before = play(createEndpointer({ smoothMs: 0 }), segments);
  assert.ok(before > 2400 && before <= 2550, String(before));
});

test('fin de parole : le silence total ne coupe jamais, même très long', () => {
  assert.equal(play(createEndpointer(), [[20_000, 0]]), null);
  assert.equal(play(createEndpointer(), [[20_000, 0.005]]), null, 'sous le plancher de 0,008');
  assert.equal(play(createEndpointer(), [[20_000, Number.NaN]]), null, 'niveau illisible : rien entendu');
  const ep = createEndpointer();
  play(ep, [[3000, 0]]);
  assert.equal(ep.heard, false);
  // Puis la voix arrive tard : l'écoute la laisse finir.
  const late = play(createEndpointer(), [[6000, 0], [1500, speech(0.1)], [3000, 0]]);
  assert.ok(late > 8500 && late <= 8550, String(late));
});

test('fin de parole : un « c’est qui ? » très court attend 1,2 s après le premier son', () => {
  const at = play(createEndpointer(), [[400, speech(0.1)], [3000, 0]]);
  assert.ok(at > 1400 && at <= 1450, String(at)); // 0,4 s de voix + 1 s de silence, et plus de 1,2 s depuis le premier son
  const tiny = play(createEndpointer(), [[100, speech(0.1)], [3000, 0]]);
  assert.ok(tiny > 1200 && tiny <= 1250, String(tiny)); // le silence seul (1 s) ne suffit pas : il faut 1,2 s depuis le son
});

test('fin de parole : silenceMs se règle, et la décision d’arrêt reste acquise', () => {
  const at = play(createEndpointer({ silenceMs: 2000 }), [[1500, speech(0.1)], [4000, 0]]);
  assert.ok(at > 3500 && at <= 3550, String(at));
  const ep = createEndpointer();
  play(ep, [[1500, speech(0.1)], [2000, 0]]);
  assert.equal(ep.push(0.2, 99_999), true, 'une fois arrêtée, l’écoute ne repart pas');
  assert.ok(Math.abs(createEndpointer().threshold - 0.008) < 1e-12);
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

test('écoute en direct : rééchantillonnage vers 24 kHz et détection de fin de tour', async () => {
  const { resampleInt16, createTurnDetector } = await import('../public/voice/voice.js');
  // 48 kHz → 24 kHz : un échantillon sur deux, continuité entre deux blocs (4 096 échantillons → 2 048).
  const state = { pos: 0 }, block = Float32Array.from({ length: 4096 }, (_, i) => Math.sin(i / 30) * 0.5);
  const a = resampleInt16(block, 48000, 24000, state), b = resampleInt16(block, 48000, 24000, state);
  assert.equal(a.length, 2048); assert.equal(b.length, 2048);
  assert.equal(a[10], Math.round(block[20] * 32767));
  // 44,1 kHz → 24 kHz : sur dix blocs, la durée est conservée à un échantillon près.
  const s2 = { pos: 0 }; let total = 0; for (let i = 0; i < 10; i++) total += resampleInt16(block, 44100, 24000, s2).length;
  assert.ok(Math.abs(total - Math.round(40960 * 24000 / 44100)) <= 1, String(total));
  assert.equal(resampleInt16(Float32Array.from([2, -2]), 24000, 24000)[0], 32767); // écrêté, pas débordé
  // Fin de tour : l'avis de Gradium doit tenir 1,3 s sans retomber, avec des mots, et pas avant 1,5 s d'écoute.
  const turn = createTurnDetector();
  assert.equal(turn.push({ text: '', quiet: 0.99, seq: 1 }, 0), false);           // un air : pas de mots, on ne coupe pas
  assert.equal(turn.push({ text: 'c est', quiet: 0.95, seq: 2 }, 300), false);    // l'avis commence
  assert.equal(turn.push({ text: 'c est', quiet: 0.95, seq: 3 }, 800), false);    // 0,5 s : une hésitation, on attend
  assert.equal(turn.push({ text: 'c est', quiet: 0.95, seq: 4 }, 1500), false);   // 1,2 s : pas encore
  assert.equal(turn.push({ text: 'c est', quiet: 0.95, seq: 4 }, 1650), true);    // 1,35 s d'avis continu
  const again = createTurnDetector();
  again.push({ text: 'c est', quiet: 0.95, seq: 1 }, 0); again.push({ text: 'c est', quiet: 0.95, seq: 2 }, 700);
  again.push({ text: 'c est qui', quiet: 0.1, seq: 3 }, 1000);                    // la personne reprend : l'avis retombe
  assert.equal(again.push({ text: "c est qui l artiste", quiet: 0.95, seq: 4 }, 1900), false); // le décompte repart de zéro
  assert.equal(again.push({ text: "c est qui l artiste", quiet: 0.95, seq: 5 }, 3250), true);
  assert.equal(createTurnDetector().push({ text: 'oui', quiet: 0.7, seq: 1 }, 5000), false);   // avis trop faible
});

// Fonctions pures du front de la voix (lot « voix », ticket #15), testées sous Node sans navigateur.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

// voice.js touche window et document à l'import : on pose le strict nécessaire, en notant les écouteurs posés (les
// tests de la voix dans un vrai navigateur, en bas, déclenchent `pagehide` et `visibilitychange`).
globalThis.window = globalThis;
const docListeners = {}, winListeners = {};
globalThis.document = {
  visibilityState: 'visible',
  events: [],
  dispatchEvent(event) { this.events.push(event); for (const fn of docListeners[event.type] || []) fn(event); return true; },
  addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); },
  getElementById() { return null; },
  querySelector() { return null; },
};
globalThis.addEventListener = (type, fn) => { (winListeners[type] ||= []).push(fn); };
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

// --- La voix dans un vrai navigateur : pannes simulées (Safari, son bloqué, flux coupé, micro mort) ---
// Chaque groupe charge son propre exemplaire de voice.js (`?tag`) : contexte audio, élément audio et micro gardés
// ne passent pas d'un test à l'autre. Les délais sont raccourcis (VOICE_LIMITS) pour que les tests restent rapides.

const fresh = async (tag) => {
  const mod = await import(`../public/voice/voice.js?${tag}`);
  Object.assign(mod.VOICE_LIMITS, { resumeMs: 80, streamIdleMs: 250, outputStallMs: 250, playStallMs: 400, sayHeadersMs: 400, decodeMs: 300, recorderStopMs: 150, liveOpenMs: 300, liveSendMs: 300, liveEndMs: 300, transcribeMs: 400 });
  return mod;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Réglages des faux objets, remis à zéro par reset(). */
const fake = {};
function reset() {
  Object.assign(fake, {
    ctxState: 'running', resumeHangs: false, frozen: false, decodeFails: false, level: 0, procBlocks: 0,
    audioRefuse: false, audioStall: false, audioDuration: 0.25, audioPlays: 0, audioSkip: [], sourcesStarted: 0,
    recorderNoStop: false, gum: 0, streams: [],
  });
}
reset();

class FakeContext {
  constructor() { this.state = fake.ctxState; this.sampleRate = 44100; this.t0 = performance.now(); this.destination = {}; }
  get currentTime() { return fake.frozen ? 0.5 : (performance.now() - this.t0) / 1000; }
  resume() { if (fake.resumeHangs) return new Promise(() => {}); this.state = 'running'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
  createBuffer(channels, length, rate) { const data = new Float32Array(length); return { duration: length / rate, getChannelData: () => data }; }
  createBufferSource() {
    const ctx = this, source = {
      buffer: null, onended: null, connect() {},
      start(when = 0) { fake.sourcesStarted++; if (fake.frozen) return; source.timer = setTimeout(() => source.onended?.(), Math.max(0, (when - ctx.currentTime) * 1000) + (source.buffer?.duration || 0) * 1000); },
      stop() { clearTimeout(source.timer); },
    };
    return source;
  }
  decodeAudioData(data, ok, ko) {
    if (fake.decodeFails) { const error = new Error('format inconnu'); ko?.(error); return Promise.reject(error); }
    const decoded = { duration: 0.25, getChannelData: () => new Float32Array(16) };
    ok?.(decoded); return Promise.resolve(decoded);
  }
  createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  createAnalyser() { return { fftSize: 256, connect() {}, getFloatTimeDomainData: (a) => a.fill(fake.level) }; }
  createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; }
  createScriptProcessor() {
    const ctx = this, node = {
      onaudioprocess: null,
      connect() { clearInterval(node.timer); node.timer = setInterval(() => { if (ctx.state === 'running' && node.onaudioprocess) { fake.procBlocks++; node.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.2) } }); } }, 20); },
      disconnect() { clearInterval(node.timer); },
    };
    return node;
  }
}
class FakeOffline {
  constructor(channels, frames) { this.frames = frames; this.destination = {}; }
  createBufferSource() { return { connect() {}, start() {} }; }
  startRendering() { return Promise.resolve({ getChannelData: () => new Float32Array(this.frames).fill(0.1) }); }
}
class FakeAudio {
  constructor() { this.listeners = {}; this.currentTime = 0; this.duration = NaN; this.ended = false; }
  addEventListener(type, fn) { (this.listeners[type] ||= new Set()).add(fn); }
  removeEventListener(type, fn) { this.listeners[type]?.delete(fn); }
  fire(type) { for (const fn of [...(this.listeners[type] || [])]) fn({}); }
  set src(value) { this._src = value; this.currentTime = 0; this.ended = false; }
  get src() { return this._src; }
  play() {
    fake.audioPlays++;
    if (fake.audioRefuse) return Promise.reject(Object.assign(new Error('refusé hors d’un geste'), { name: 'NotAllowedError' }));
    this.duration = fake.audioDuration;
    setTimeout(() => {
      this.fire('loadedmetadata'); fake.audioSkip.push(this.currentTime);
      if (fake.audioStall) return;
      const t0 = performance.now(), from = this.currentTime;
      clearInterval(this.timer);
      this.timer = setInterval(() => { this.currentTime = from + (performance.now() - t0) / 1000; if (this.currentTime >= this.duration) { clearInterval(this.timer); this.ended = true; this.fire('ended'); } }, 15);
    }, 5);
    return Promise.resolve();
  }
  pause() { clearInterval(this.timer); }
}
class FakeTrack {
  constructor() { this.readyState = 'live'; this.muted = false; this.enabled = true; this.listeners = {}; }
  stop() { this.readyState = 'ended'; this.stopped = true; }
  addEventListener(type, fn) { (this.listeners[type] ||= new Set()).add(fn); }
  removeEventListener(type, fn) { this.listeners[type]?.delete(fn); }
}
class FakeStream { constructor() { this.track = new FakeTrack(); } getAudioTracks() { return [this.track]; } getTracks() { return [this.track]; } }
class FakeRecorder {
  constructor() { this.state = 'inactive'; this.mimeType = 'audio/mp4'; this.listeners = {}; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  start() { this.state = 'recording'; }
  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    setTimeout(() => { for (const fn of this.listeners.dataavailable || []) fn({ data: new Blob([new Uint8Array(64)], { type: 'audio/mp4' }) }); if (!fake.recorderNoStop) for (const fn of this.listeners.stop || []) fn({}); }, 5);
  }
}
const openMic = async () => { fake.gum++; const s = new FakeStream(); fake.streams.push(s); return s; };
globalThis.AudioContext = FakeContext;
globalThis.OfflineAudioContext = FakeOffline;
globalThis.Audio = FakeAudio;
Object.defineProperty(globalThis, 'navigator', { configurable: true, writable: true, value: { mediaDevices: { getUserMedia: openMic } } });

/** Un WAV PCM 16 bits mono à 24 kHz de `seconds`, avec les tailles inconnues d'un envoi au fil de l'eau si `streamed`. */
async function wavBytes(encodeWav, seconds, streamed = false) {
  const bytes = new Uint8Array(await encodeWav(new Float32Array(Math.round(24000 * seconds)).fill(0.1), 24000).arrayBuffer());
  if (streamed) { const view = new DataView(bytes.buffer); view.setUint32(4, 0xffffffff, true); view.setUint32(40, 0xffffffff, true); }
  return bytes;
}
const fileResponse = (bytes) => new Response(bytes, { headers: { 'Content-Type': 'audio/wav' } });
const streamResponse = (stream) => new Response(stream, { headers: { 'Content-Type': 'audio/wav', 'X-Voice-Stream': '1' } });
const whole = (bytes) => new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } });
/** Une requête qui ne répond jamais, sauf à être interrompue. */
const never = (init, onAbort) => new Promise((resolve, reject) => init.signal?.addEventListener('abort', () => { onAbort?.(); reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); }));
/** Un faux serveur pour /api/voice/say : `replies[n]` (une fonction de l'appel) sert la n-ième demande. */
function sayServer(replies) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => { calls.push({ url, init }); return replies[Math.min(calls.length - 1, replies.length - 1)](init); };
  return calls;
}
const realFetch = globalThis.fetch;
// À la fin : chaque exemplaire rend son micro (sinon le délai de deux minutes garderait le processus en vie).
after(() => { for (const fn of winListeners.pagehide || []) fn({}); });

test('repairWav remet des tailles justes dans l’en-tête d’un WAV envoyé au fil de l’eau, et laisse un WAV juste', async () => {
  const { repairWav, encodeWav, wavInfo, wavFromPcm } = await fresh('repair');
  const streamed = await wavBytes(encodeWav, 0.1, true), view = new DataView(streamed.buffer);
  repairWav(streamed);
  assert.equal(view.getUint32(4, true), streamed.length - 8);
  assert.equal(view.getUint32(40, true), streamed.length - 44);
  const right = await wavBytes(encodeWav, 0.1), copy = right.slice();
  assert.deepEqual(repairWav(right), copy);
  assert.deepEqual(repairWav(new Uint8Array([1, 2, 3])), new Uint8Array([1, 2, 3]), 'pas un WAV : inchangé');
  // La copie PCM de secours du micro devient un WAV à 24 kHz lisible.
  const wav = new Uint8Array(await wavFromPcm([Int16Array.from({ length: 2400 }, () => 8000), Int16Array.from({ length: 2400 }, () => -8000)]).arrayBuffer());
  assert.equal(wavInfo(wav).rate, 24000);
  assert.ok(wav.length > 44 + 2 * 4000);
});

test('say : un contexte audio dont resume() ne répond jamais ne bloque pas la voix, elle passe par le fichier entier', async () => {
  reset(); Object.assign(fake, { ctxState: 'suspended', resumeHangs: true });
  const { voice, encodeWav } = await fresh('resume');
  const streamed = await wavBytes(encodeWav, 0.2, true);
  sayServer([() => streamResponse(whole(streamed))]);
  try {
    const started = Date.now();
    assert.deepEqual(await voice.say('Bonjour à toi'), { cancelled: false });
    assert.ok(Date.now() - started < 1500, `trop long : ${Date.now() - started} ms`);
    assert.equal(fake.audioPlays, 1, 'joué par l’élément audio');
    assert.equal(fake.sourcesStarted, 0, 'rien par Web Audio');
    assert.equal(voice.state, 'idle');
  } finally { globalThis.fetch = realFetch; }
});

test('say : un flux qui casse au milieu retombe sur le fichier entier, redemandé, en sautant ce qui a été entendu', async () => {
  reset();
  const { voice, encodeWav, VOICE_LIMITS } = await fresh('broken');
  VOICE_LIMITS.streamIdleMs = 2000; // la coupure, pas le silence, doit être vue
  const streamed = await wavBytes(encodeWav, 0.6, true);
  let pulls = 0;
  const broken = new ReadableStream({ async pull(c) { pulls++; if (pulls === 1) c.enqueue(streamed.slice(0, 44 + 24000 * 2 * 0.4)); else { await sleep(700); c.error(new Error('connexion coupée')); } } });
  const calls = sayServer([() => streamResponse(broken), async () => fileResponse(await wavBytes(encodeWav, 0.6))]);
  fake.audioDuration = 1.2;
  const states = [];
  const watch = (e) => states.push(e.detail.state);
  (docListeners['voice:state'] ||= []).push(watch);
  try {
    assert.deepEqual(await voice.say('Une phrase assez longue pour la couper'), { cancelled: false });
    assert.equal(calls.length, 2, 'la phrase est redemandée une fois');
    assert.ok(fake.sourcesStarted >= 1, 'le début est passé par Web Audio');
    assert.equal(fake.audioPlays, 1, 'la suite par l’élément audio');
    assert.ok(fake.audioSkip[0] > 0, `le passage déjà entendu est sauté (${fake.audioSkip[0]})`);
    assert.equal(states.at(-1), 'idle');
  } finally {
    docListeners['voice:state'].splice(docListeners['voice:state'].indexOf(watch), 1);
    globalThis.fetch = realFetch;
  }
});

test('say : un flux qui se tait, ou une sortie dont l’horloge reste figée, retombe aussi sur le fichier entier', async () => {
  reset();
  const { voice, encodeWav } = await fresh('silent');
  const streamed = await wavBytes(encodeWav, 0.4, true);
  const mute = () => streamResponse(new ReadableStream({ pull() { return new Promise(() => {}); } })); // aucun octet, jamais
  let calls = sayServer([mute, async () => fileResponse(await wavBytes(encodeWav, 0.25))]);
  try {
    assert.deepEqual(await voice.say('Rien ne vient'), { cancelled: false });
    assert.equal(calls.length, 2); assert.equal(fake.audioPlays, 1);
    // Contexte « running » qui ne rend rien : son horloge ne bouge pas.
    reset(); fake.frozen = true;
    calls = sayServer([() => streamResponse(whole(streamed)), async () => fileResponse(await wavBytes(encodeWav, 0.25))]);
    const started = Date.now();
    assert.deepEqual(await voice.say('Sortie bloquée'), { cancelled: false });
    assert.equal(calls.length, 2); assert.equal(fake.audioPlays, 1);
    assert.ok(Date.now() - started < 2000, `trop long : ${Date.now() - started} ms`);
  } finally { fake.frozen = false; globalThis.fetch = realFetch; }
});

test('say : play() refusé hors d’un geste passe par Web Audio s’il est débloqué, sinon lève NotAllowedError', async () => {
  reset(); fake.audioRefuse = true;
  const { voice, encodeWav } = await fresh('refused');
  sayServer([async () => fileResponse(await wavBytes(encodeWav, 0.25))]);
  try {
    assert.deepEqual(await voice.say('Je parle quand même'), { cancelled: false });
    assert.equal(fake.audioPlays, 1);
    assert.equal(fake.sourcesStarted, 1, 'le fichier est joué par Web Audio');
    // Plus aucune sortie possible : l'appelant reçoit l'erreur nommée, qu'il affiche (« clique dans la page »).
    reset(); Object.assign(fake, { audioRefuse: true, ctxState: 'suspended', resumeHangs: true });
    const other = await fresh('refused-locked');
    await assert.rejects(other.voice.say('Personne ne m’entend'), (error) => error.name === 'NotAllowedError');
    assert.equal(other.voice.state, 'idle');
  } finally { globalThis.fetch = realFetch; }
});

test('say : un élément audio qui n’avance plus, ou un serveur qui ne répond pas, lèvent une erreur nommée', async () => {
  reset(); fake.audioStall = true;
  const { voice, encodeWav } = await fresh('stalled');
  sayServer([async () => fileResponse(await wavBytes(encodeWav, 0.25))]);
  try {
    await assert.rejects(voice.say('Je reste bloqué'), (error) => error.message === 'voice_playback_stalled');
    reset();
    sayServer([(init) => never(init)]);
    await assert.rejects(voice.say('Le serveur dort'), (error) => error.message === 'voice_timeout' && error.name === 'TimeoutError');
    await assert.rejects(voice.say('   '), (error) => error.message === 'voice_empty_text');
    assert.equal(voice.state, 'idle');
  } finally { globalThis.fetch = realFetch; }
});

test('say : stop() pendant que le serveur prépare la phrase l’annule, sans son ni erreur', async () => {
  reset();
  const { voice, VOICE_LIMITS, encodeWav } = await fresh('stop');
  VOICE_LIMITS.sayHeadersMs = 10_000;
  let aborted = false;
  sayServer([(init) => never(init, () => { aborted = true; })]);
  try {
    const started = Date.now();
    const pending = voice.say('Une phrase longue à préparer');
    await sleep(50);
    voice.stop();
    assert.deepEqual(await pending, { cancelled: true });
    assert.ok(aborted, 'la requête est interrompue');
    assert.ok(Date.now() - started < 500);
    assert.equal(fake.audioPlays, 0); assert.equal(fake.sourcesStarted, 0);
    assert.equal(voice.state, 'idle');
    // Une nouvelle phrase annule aussi celle qui se prépare.
    const first = voice.say('Première');
    await sleep(20);
    sayServer([async () => fileResponse(await wavBytes(encodeWav, 0.1))]);
    const second = voice.say('Seconde');
    assert.deepEqual(await first, { cancelled: true });
    assert.deepEqual(await second, { cancelled: false });
  } finally { globalThis.fetch = realFetch; }
});

test('say : une exception dans onWord n’arrête pas la voix', async () => {
  reset();
  const { voice, encodeWav } = await fresh('onword');
  sayServer([async () => streamResponse(whole(await wavBytes(encodeWav, 0.3, true)))]);
  let calls = 0;
  try {
    assert.deepEqual(await voice.say('un deux trois', { onWord: () => { calls++; throw new Error('rappel cassé'); } }), { cancelled: false });
    assert.ok(calls >= 1, 'le rappel a bien été appelé');
  } finally { globalThis.fetch = realFetch; }
});

/** Un faux serveur pour l'écoute : session en direct, envois, conclusion, transcription d'un bloc. */
function listenServer({ endDelay = 0 } = {}) {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    if (url.endsWith('/end') && endDelay) await sleep(endDelay);
    if (url === '/api/voice/live') return json({ id: 'sess' });
    if (url === '/api/voice/live/sess') return json({ text: 'bon', quiet: 0 });
    if (url === '/api/voice/live/sess/end') return json({ text: 'bonjour', words: [{ text: 'bonjour', start: 0, stop: 0.4 }] });
    if (url === '/api/voice/listen') return json({ text: 'repli', words: [] });
    return json({}, 404);
  };
  return calls;
}

test('listen : micro gardé ouvert, désactivé entre deux écoutes, rouvert si la piste est morte, rendu à pagehide et page masquée', async () => {
  reset();
  const { voice, VOICE_LIMITS } = await fresh('mic');
  listenServer();
  try {
    const first = await voice.listen({ maxMs: 120, transcribe: false });
    assert.ok(first.wav.size > 44, 'la copie PCM fait un WAV (pas de MediaRecorder ici)');
    assert.equal(fake.gum, 1);
    assert.equal(fake.streams[0].track.enabled, false, 'désactivé entre deux écoutes');
    await voice.listen({ maxMs: 80, transcribe: false });
    assert.equal(fake.gum, 1, 'la même piste resert : pas de nouvelle demande d’autorisation');
    fake.streams[0].track.muted = true; // coupée par le système : elle ne capte plus rien
    await voice.listen({ maxMs: 80, transcribe: false });
    assert.equal(fake.gum, 2, 'piste morte : rouverte');
    assert.ok(fake.streams[0].track.stopped, 'l’ancienne est rendue');
    for (const fn of winListeners.pagehide || []) fn({});
    assert.ok(fake.streams[1].track.stopped, 'page fermée : le micro est rendu');
    VOICE_LIMITS.micHiddenMs = 50;
    await voice.listen({ maxMs: 60, transcribe: false });
    document.visibilityState = 'hidden';
    for (const fn of docListeners.visibilitychange || []) fn({});
    await sleep(120);
    assert.ok(fake.streams[2].track.stopped, 'page masquée : le micro est rendu');
  } finally { document.visibilityState = 'visible'; globalThis.fetch = realFetch; }
});

test('listen : deux écoutes qui se suivent de près ne se coupent pas le micro', async () => {
  reset();
  const { voice } = await fresh('mic-overlap');
  listenServer({ endDelay: 150 }); // la première écoute conclut lentement : elle finit pendant la seconde
  try {
    const first = voice.listen({ maxMs: 3000 });
    await sleep(60);
    const second = voice.listen({ maxMs: 600, transcribe: false }); // stop() de la première
    await first;
    assert.equal(fake.streams[0].track.enabled, true, 'la seconde écoute a toujours sa piste');
    await second;
    assert.equal(fake.streams[0].track.enabled, false);
    assert.equal(fake.gum, 1);
  } finally { globalThis.fetch = realFetch; }
});

test('listen : transcription en direct sans AbortSignal.timeout (Safari 15), et repli si aucun son n’est parti', async () => {
  reset();
  const saved = AbortSignal.timeout;
  AbortSignal.timeout = undefined;
  const { voice } = await fresh('live');
  let calls = listenServer();
  try {
    const heard = await voice.listen({ maxMs: 400 });
    assert.equal(heard.text, 'bonjour', 'la voie directe a répondu');
    assert.ok(calls.includes('/api/voice/live/sess'), 'le son est parti en direct');
    assert.ok(!calls.includes('/api/voice/listen'));
    assert.equal(heard.speechEnd, 0.4);
    // Contexte audio endormi (créé hors d'un geste) : rien n'est capté en direct. Avant, la session vide rendait « »
    // et la phrase était perdue ; maintenant l'enregistrement du navigateur est transcrit d'un bloc.
    reset(); Object.assign(fake, { ctxState: 'suspended', resumeHangs: true });
    globalThis.MediaRecorder = FakeRecorder;
    const asleep = await fresh('live-asleep');
    calls = listenServer();
    const again = await asleep.voice.listen({ maxMs: 200 });
    assert.equal(fake.procBlocks, 0);
    assert.equal(again.text, 'repli');
    assert.ok(calls.includes('/api/voice/listen') && !calls.includes('/api/voice/live/sess/end'));
  } finally { AbortSignal.timeout = saved; delete globalThis.MediaRecorder; globalThis.fetch = realFetch; }
});

test('listen : enregistrement indécodable (mp4 de Safari) ou MediaRecorder muet : la copie PCM prend le relais', async () => {
  reset(); fake.decodeFails = true;
  globalThis.MediaRecorder = FakeRecorder;
  const { voice } = await fresh('decode');
  listenServer();
  try {
    const take = await voice.listen({ maxMs: 150, transcribe: false });
    assert.ok(take.wav.size > 44 + 2000, `WAV de secours : ${take.wav.size} octets`);
    reset(); fake.recorderNoStop = true;
    const started = Date.now();
    const other = await voice.listen({ maxMs: 100, transcribe: false });
    assert.ok(other.wav.size > 44);
    assert.ok(Date.now() - started < 1000, 'le dernier morceau jamais rendu ne bloque pas');
  } finally { delete globalThis.MediaRecorder; globalThis.fetch = realFetch; }
});

test('listen : une exception dans onLevel n’empêche pas l’arrêt au silence ; stop() pendant l’ouverture du micro arrête tout', async () => {
  reset();
  const { voice } = await fresh('level');
  listenServer();
  let grant = null;
  try {
    let levels = 0;
    fake.level = 0.1;
    setTimeout(() => { fake.level = 0; }, 300);
    const started = Date.now();
    await voice.listen({ maxMs: 6000, autoStop: true, transcribe: false, onLevel: () => { levels++; throw new Error('rappel cassé'); } });
    assert.ok(levels > 1, 'le niveau continue d’être donné');
    assert.ok(Date.now() - started < 3000, `arrêt au silence : ${Date.now() - started} ms`);
    // Fenêtre d'autorisation du micro ouverte, et l'utilisateur ferme l'agent : l'écoute rend la main tout de suite.
    navigator.mediaDevices.getUserMedia = () => new Promise((resolve) => { grant = resolve; });
    const other = await fresh('level-open');
    const pending = other.voice.listen({ maxMs: 5000 });
    await sleep(20);
    other.voice.stop();
    const heard = await pending;
    assert.equal(heard.cancelled, true); assert.equal(heard.text, '');
    assert.equal(other.voice.state, 'idle');
  } finally {
    grant?.(new FakeStream());
    navigator.mediaDevices.getUserMedia = openMic;
    globalThis.fetch = realFetch;
  }
});

test('goûts : likes et playlists facultatifs, bornés, types vérifiés ; rien ne change quand ils manquent', () => {
  const likes = [
    { title: '  Bruxelles  vie ', artist: 'Damso', genre: 'Rap' },
    { title: 'bruxelles vie', artist: 'DAMSO' }, // doublon
    { title: 'Sans artiste' }, { artist: 'Sans titre' }, null, 'texte', { title: 7, artist: 'X' },
    { title: 'Long'.padEnd(300, 'g'), artist: 'Artiste', genre: 42 },
    ...Array.from({ length: 400 }, (_, i) => ({ title: `Titre ${i}`, artist: `Artiste ${i % 7}` })),
  ];
  const playlists = [{ title: 'Sport' }, { title: 'sport' }, { name: 'pas de titre' }, ...Array.from({ length: 30 }, (_, i) => ({ title: `Liste ${i}`, tracks: [1, 2] }))];
  const out = normalizeTastes({ artists: ['Damso'], genres: ['Rap'], likes, playlists });
  assert.equal(out.likes.length, 300);
  assert.deepEqual(out.likes[0], { title: 'Bruxelles vie', artist: 'Damso', genre: 'Rap' });
  assert.equal(out.likes[1].title.length, 120); assert.ok(!('genre' in out.likes[1]), 'genre qui n’est pas du texte : écarté');
  assert.ok(out.likes.every((l) => typeof l.title === 'string' && typeof l.artist === 'string' && l.title.length <= 120 && l.artist.length <= 120));
  assert.equal(out.playlists.length, 20);
  assert.deepEqual(out.playlists[0], { title: 'Sport' });
  assert.ok(out.playlists.every((p) => Object.keys(p).length === 1));
  assert.deepEqual(normalizeTastes({ artists: ['Damso'], likes: 'non', playlists: [null] }), { artists: ['Damso'], genres: [] });
  assert.deepEqual(tastesFromDemo({ likes: [{ title: 'A', artist: 'B' }] }), { artists: [], genres: [], likes: [{ title: 'A', artist: 'B' }] });
  assert.equal(tastesFromDemo({ likes: [], playlists: [] }), null);
});

test('goûts : likes et playlists vont jusqu’à voice.tastes() et au corps de voice.understand, en entier (le serveur accepte 128 Ko)', async () => {
  const mod = await fresh('tastes-likes');
  const likes = Array.from({ length: 300 }, (_, i) => ({ title: `Un titre assez long numéro ${i}`, artist: `Un artiste au nom long ${i}`, genre: 'Rap français' }));
  const { fetcher, calls } = fakeFetch({ session: { authenticated: false }, demo: { artists: ['Damso'], genres: ['Rap'], likes, playlists: [{ title: 'Sport' }] } });
  globalThis.fetch = fetcher;
  try {
    const found = await mod.voice.tastes();
    assert.equal(found.source, 'demo'); assert.equal(found.likes.length, 300); assert.deepEqual(found.playlists, [{ title: 'Sport' }]);
    found.likes.length = 0; // une copie : la page ne peut pas abîmer les goûts gardés
    assert.equal((await mod.voice.tastes()).likes.length, 300);
    await mod.voice.understand('mets-moi un truc', { context: { current: { artist: 'Damso' } } });
    const raw = calls.filter((c) => c.url === '/api/voice/understand').at(-1).init.body;
    assert.ok(new TextEncoder().encode(raw).length <= mod.UNDERSTAND_MAX_BYTES, `corps de ${raw.length} octets`);
    const body = JSON.parse(raw);
    assert.equal(body.tastes.likes.length, 300, `likes envoyés : ${body.tastes.likes.length}`); // le serveur accepte 128 Ko : tout passe
    assert.deepEqual(body.tastes.likes[0], likes[0]);
    assert.deepEqual(body.tastes.playlists, [{ title: 'Sport' }]);
    assert.deepEqual(body.tastes.artists, ['Damso']); assert.ok(!('source' in body.tastes));
    assert.deepEqual(body.context, { current: { artist: 'Damso' } });
    // Peu de titres : tout part, tel quel.
    assert.deepEqual(JSON.parse(mod.understandBody('x', { artists: [], genres: [], likes: likes.slice(0, 3) })).tastes.likes, likes.slice(0, 3));
  } finally { globalThis.fetch = realFetch; }
});

test('une phrase inachevée se reconnaît à ses derniers mots', async () => {
  const { looksUnfinished } = await import('../public/voice/voice.js');
  for (const text of ['fais-moi une playlist qui part de Paradono by Lau, et qui aille', 'je pars de Paris et je vais jusqu’à', 'je pars de Paris,', 'emmène-moi vers', 'en passant par', 'un truc genre']) assert.ok(looksUnfinished(text), text);
  for (const text of ['', 'c’est qui lui', 'Je pars de Paris et je rejoins mes potes à São Paulo.', 'je finis en samba', 'propose-moi des sons', 'c’est quoi cette musique déjà']) assert.ok(!looksUnfinished(text), text);
});

test('« c’est qui ? » est une question finie ; « qui » après un nom laisse la phrase en suspens', async () => {
  const { looksUnfinished } = await import('../public/voice/voice.js');
  for (const text of ["C'est qui ?", 'c’est qui', 'qui c’est', "c'est quoi", "c'est qui lui", "c'est qui ça", 'Deezer, c’est qui ?']) assert.ok(!looksUnfinished(text), text);
  for (const text of ['fais-moi une playlist qui', 'je cherche un son qui', 'je pars de', "c'est l'artiste qui", 'un son que', 'le truc c’est que']) assert.ok(looksUnfinished(text), text);
});

test('le décompte de silence repart quand la personne reprend la parole', async () => {
  const { createEndpointer } = await import('../public/voice/voice.js');
  const e = createEndpointer({ silenceMs: 1000, latch: false });
  for (let t = 0; t <= 2000; t += 20) e.push(0.1, t);          // on parle 2 s
  for (let t = 2020; t <= 3400; t += 20) e.push(0, t);         // 1,4 s de silence
  assert.ok(e.quietFor(3400) > 1300 && e.quietFor(3400) < 1500, String(e.quietFor(3400)));
  for (let t = 3420; t <= 4000; t += 20) e.push(0.1, t);       // on reprend
  assert.equal(e.quietFor(4000), 0);
  for (let t = 4020; t <= 4500; t += 20) e.push(0, t);
  assert.ok(e.quietFor(4500) > 400 && e.quietFor(4500) < 600);
  assert.equal(createEndpointer().quietFor(5000), 0);          // rien entendu : pas de silence « en cours »
});

test('raccourci : demander des infos sur celui qui chante ouvre la fiche, sans attendre le modèle', async () => {
  const { shortcut } = await import('../public/voice/voice.js');
  for (const text of ["donne-moi plus d'infos sur celui qui chante", 'Parle-moi de lui', "parle-moi juste de celui qui a fait ce son", "plus d'infos sur l'artiste", "j'aimerais des infos sur ce chanteur", 'dis-m’en plus sur elle'])
    assert.equal(shortcut(text, true)?.intent.intent, 'fiche', text);
  for (const text of ['parle-moi de Damso', "donne-moi des infos sur la météo", "plus d'infos sur Ninho", 'parle-moi de ta journée'])
    assert.equal(shortcut(text, true), null, text);
  assert.equal(shortcut("donne-moi plus d'infos sur celui qui chante", false), null); // rien ne joue : au modèle de répondre
});

test('une phrase qui annonce un air se reconnaît, pour laisser le temps de le fredonner', async () => {
  const { expectsHum } = await import('../public/voice/voice.js');
  for (const text of ["c'est quoi ce son", 'Deezer, c’est quoi cette musique déjà ?', "j'ai un air dans la tête", 'attends, je te la fredonne']) assert.ok(expectsHum(text), text);
  for (const text of ['', "c'est qui lui", 'je pars de Paris', "c'est quoi ce style", 'propose-moi des sons']) assert.ok(!expectsHum(text), text);
});

test('un air transcrit en syllabes après « c’est quoi ce son ? » reste l’annonce d’un air', async () => {
  const { expectsHum } = await import('../public/voice/voice.js');
  const phrases = ["C'est quoi ce son ? Mmh.", "C'est quoi ce son ? Ouh ouh", "C'est quoi ce son ? Dou dou dou", "C'est quoi ce son ? Tu tu tu", "c'est quoi ce son, ça fait na na na", "C'est quoi cette musique ? Hmm hmm", "c'est quoi ce son pa pa pa ta ta", "C'est quoi ce son ? Lalala la la"];
  for (const text of phrases) {
    assert.ok(expectsHum(text), text);
    for (const playing of [true, false]) assert.equal(shortcut(text, playing)?.intent.intent, 'hum', `${text} (${playing})`);
  }
  // Des syllabes seules, ou après autre chose qu'une annonce d'air, ne font rien.
  for (const text of ['na na na', 'dou dou', "c'est quoi ce style ? Dou dou", 'je pars de Paris tu tu']) { assert.ok(!expectsHum(text), text); assert.equal(shortcut(text, false), null, text); }
  assert.equal(shortcut("C'est qui ? Mmh", true)?.intent.intent, 'fiche');
});

test('une phrase qui s’arrête sur « playlist » attend sa suite', async () => {
  const { looksUnfinished } = await import('../public/voice/voice.js');
  for (const text of ['Fais-moi une playlist', 'fais moi une playlist,', 'je veux une playlist']) assert.ok(looksUnfinished(text), text);
  for (const text of ['Fais-moi une playlist pour mon voyage à São Paulo.', 'Fais-moi une playlist Ghibli', 'Qui est l’artiste underground de ce trajet ?', 'C’est qui ?']) assert.ok(!looksUnfinished(text), text);
});

test('ficheSpeech : la fiche écrite pour le voyage figé n’est prise que depuis ce voyage, et ne redit pas la raison', async () => {
  const { ficheSpeech } = await import('../public/voice/voice.js');
  const bio20s = 'Gina García est une chanteuse brésilienne, mère de l’artiste Gloria Groove. Elle a été choriste du groupe Raça Negra et chante sur l’album Serenata da GG, sorti en 2024.';
  const why = 'Gina García n’a que 107 fans. Elle chante ce titre avec Péricles, qu’on vient d’entendre.';
  const voyage = { why, bio20s: `${bio20s} Dans ton voyage, elle chante en duo avec Péricles, la voix de l’escale samba.`, spoken: 'Gina García, 107 fans seulement, est la mère de Gloria Groove, que tu entends juste après. Dans ton voyage, elle chante en duo avec Péricles, la voix de l’escale samba.' };
  const plain = { name: 'Gina García', bio20s };
  const fiche = { ...plain, voyage };
  // Fiche habituelle : les premières phrases, puis la raison du trajet, qui reste affichée sous le texte.
  assert.deepEqual(ficheSpeech(plain, why), { text: `Gina García est une chanteuse brésilienne, mère de l’artiste Gloria Groove. ${why}`, why, fiche: plain });
  assert.deepEqual(ficheSpeech(plain), { text: 'Gina García est une chanteuse brésilienne, mère de l’artiste Gloria Groove.', why: null, fiche: plain });
  // Ouverte depuis le voyage figé (même raison) : le texte écrit pour lui, affiché et dit, sans seconde raison.
  const inTrip = ficheSpeech(fiche, why);
  assert.equal(inTrip.text, voyage.spoken); assert.equal(inTrip.why, null); assert.equal(inTrip.fiche.bio20s, voyage.bio20s); assert.equal(inTrip.fiche.name, 'Gina García');
  assert.equal(ficheSpeech(fiche, `  ${why.replace(' ', '  ')} `).text, voyage.spoken, 'les espaces ne comptent pas');
  // Depuis la galaxie (sans raison) ou depuis un autre voyage (autre raison) : « dans ton voyage » serait faux, fiche habituelle.
  assert.deepEqual(ficheSpeech(fiche), { text: 'Gina García est une chanteuse brésilienne, mère de l’artiste Gloria Groove.', why: null, fiche });
  const other = 'Gina García n’a que 107 fans, et Deezer rapproche sa musique de celle de Nego Damoé.';
  assert.deepEqual(ficheSpeech(fiche, other), { text: `Gina García est une chanteuse brésilienne, mère de l’artiste Gloria Groove. ${other}`, why: other, fiche });
  // Fiche sans texte : au moins le nom.
  assert.deepEqual(ficheSpeech({ name: 'Inconnu', bio20s: '' }), { text: 'Inconnu', why: null, fiche: { name: 'Inconnu', bio20s: '' } });
});

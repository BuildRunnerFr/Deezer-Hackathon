// Tests de l'agent du voyage (lot trajet) : grammaire, choix des outils, exécution.
// Sans DOM : l'animation et les coutures passent par un env factice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, handle, run, planUrl, listen, understand } from '../public/agent/agent.js';
import { routePrefix } from '../public/agent/voyage.js';

const PITCH = 'Fais-moi une playlist pour mon voyage : je pars de Paris, je finis en samba, en passant par la drill UK.';

const planOf = (text) => {
  const p = parse(text);
  return { from: p.from, via: p.via, to: p.to, minutes: p.minutes, avoid: p.avoid };
};

test('la phrase exacte du pitch donne départ Paris, escale drill UK, arrivée samba', () => {
  const p = parse(PITCH);
  assert.equal(p.intent, 'plan');
  assert.equal(p.from, 'Paris');
  assert.deepEqual(p.via, ['drill UK']);
  assert.equal(p.to, 'samba');
  const r = handle({ text: PITCH });
  assert.deepEqual(r.calls, [{ tool: 'plan', args: { from: 'Paris', via: ['drill UK'], to: 'samba', end: 3045191821 } }]);
  assert.equal(r.say, 'Paris, la drill UK, puis la samba.');
});

test("l'ordre des morceaux de phrase ne change rien", () => {
  assert.deepEqual(planOf('En passant par la drill UK, je finis en samba et je pars de Paris'), { from: 'Paris', via: ['drill UK'], to: 'samba', minutes: undefined, avoid: [] });
  assert.deepEqual(planOf('Je finis en samba. On part de Paris, via la drill UK.'), { from: 'Paris', via: ['drill UK'], to: 'samba', minutes: undefined, avoid: [] });
});

test('départ et arrivée sans escale suffisent', () => {
  const r = handle({ text: 'Je pars de Paris et je finis à Londres' });
  assert.deepEqual(r.calls[0].args, { from: 'Paris', via: [], to: 'Londres' });
  assert.equal(r.say, 'Paris, puis Londres.');
  assert.deepEqual(planOf('Départ de Londres, arrivée en bossa nova'), { from: 'Londres', via: [], to: 'bossa nova', minutes: undefined, avoid: [] });
  assert.deepEqual(planOf('ça démarre à Paris, pour finir sur de la samba'), { from: 'Paris', via: [], to: 'samba', minutes: undefined, avoid: [] });
});

test('deux escales, durée et genres à éviter', () => {
  const p = planOf('On part de Paris, on passe par la drill UK puis par le jazz, et on finit par la samba, en 45 minutes, sans reggaeton.');
  assert.deepEqual(p, { from: 'Paris', via: ['drill UK', 'jazz'], to: 'samba', minutes: 45, avoid: ['reggaeton'] });
  assert.deepEqual(parse('je pars de Paris avec une escale par le grime et une escale à Lagos, je finis en samba').via, ['grime', 'Lagos']);
  assert.equal(parse('je pars de Paris, je finis en samba, pendant une heure').minutes, 60);
  assert.equal(parse('je pars de Paris, je finis en samba, une heure et demie').minutes, 90);
  assert.equal(parse('je pars de Paris, je finis en samba, 1h15').minutes, 75);
  assert.deepEqual(parse('je pars de Paris, je finis en samba, pas de rap ni de pop, évite la variété').avoid, ['rap', 'pop', 'variété']);
  assert.deepEqual(parse('je ne sais pas, je pars de Paris et je finis en samba').avoid, []);
  const r = handle({ text: 'je pars de Paris, je finis en jazz, en 30 minutes, sans rap' });
  assert.deepEqual(r.calls[0].args, { from: 'Paris', via: [], to: 'jazz', minutes: 30, avoid: ['rap'] });
  assert.match(r.say, /30 minutes/);
  assert.match(r.say, /pas de rap/);
});

test('les fautes de dictée et les accents manquants passent', () => {
  assert.deepEqual(planOf('je par de paris je fini en samba en passent par la drill uk'), { from: 'paris', via: ['drill uk'], to: 'samba', minutes: undefined, avoid: [] });
  assert.deepEqual(planOf('Ca demarre a Paris, arrivee en samba'), { from: 'Paris', via: [], to: 'samba', minutes: undefined, avoid: [] });
  assert.equal(handle({ text: 'je par de paris je fini en jazz' }).say, 'Paris, puis le jazz.');
});

test('intentions fiche, pourquoi et inconnu', () => {
  for (const t of ["C'est qui ?", 'c est qui', 'Qui c’est ?', 'qui est-ce', "c'est qui lui ?"]) assert.equal(parse(t).intent, 'fiche', t);
  for (const t of ['Pourquoi ce son ?', 'pourquoi ce titre']) assert.equal(parse(t).intent, 'why', t);
  const r = handle({ text: 'mets-moi un truc cool' });
  assert.equal(r.intent.intent, 'inconnu');
  assert.deepEqual(r.calls, []);
  assert.match(r.say, /je pars de Paris/i);
});

const lastPlan = {
  at: 1000,
  plan: { tracks: [{ id: 1, artistId: 10 }, { id: 2, artistId: 20, underground: true }, { id: 3, artistId: 30 }], artistIds: [10, 20, 30], stops: [] },
};

test("« c'est qui ? » vise le dernier map:select, sinon l'underground du plan", () => {
  const withSelect = handle({ text: "c'est qui ?" }, { lastPlan, lastSelect: { artistId: 30, trackId: 3, at: 2000 }, now: 3000 });
  assert.equal(withSelect.say, '');
  assert.deepEqual(withSelect.calls, [{ tool: 'flyTo', args: { artistId: 30 } }, { tool: 'fiche', args: { artistId: 30 } }]);

  const stale = handle({ text: "c'est qui ?" }, { lastPlan, lastSelect: { artistId: 30, trackId: 3, at: 500 }, now: 3000 });
  assert.deepEqual(stale.calls.map((c) => c.args.artistId), [20, 20]);

  const noSelect = handle({ text: 'qui est-ce' }, { lastPlan, now: 3000 });
  assert.deepEqual(noSelect.calls, [{ tool: 'flyTo', args: { artistId: 20 } }, { tool: 'fiche', args: { artistId: 20 } }]);

  const nothing = handle({ text: "c'est qui ?" }, {});
  assert.deepEqual(nothing.calls, []);
  assert.ok(nothing.say);
});

test("« pourquoi ce son ? » vise le titre en cours", () => {
  assert.deepEqual(handle({ text: 'pourquoi ce son ?' }, { current: { id: 2 }, lastPlan }).calls, [{ tool: 'why', args: { trackId: 2 } }]);
});

test("la fiche reçoit la phrase why du titre du trajet", () => {
  const plan = { at: 1000, plan: { tracks: [{ id: 1, artistId: 10, why: 'Un' }, { id: 2, artistId: 20, underground: true, why: 'Pont vers la samba.' }] } };
  assert.deepEqual(handle({ text: "c'est qui ?" }, { lastPlan: plan, now: 2000 }).calls[1], { tool: 'fiche', args: { artistId: 20, why: 'Pont vers la samba.' } });
  const sel = handle({ text: "c'est qui ?" }, { lastPlan: plan, lastSelect: { artistId: 10, trackId: 1, at: 1500 }, now: 2000 });
  assert.deepEqual(sel.calls[1].args, { artistId: 10, why: 'Un' });
});

test("l'URL du planificateur répète via et avoid", () => {
  assert.equal(planUrl({ from: 'Paris', via: ['drill UK', 'jazz'], to: 'samba', minutes: 45, avoid: ['rap'] }), '/plan/api/plan?from=Paris&via=drill+UK&via=jazz&to=samba&minutes=45&avoid=rap');
});

function fakeEnv(response) {
  const log = [];
  const state = { lastSelect: null, lastPlan: null, current: null };
  return {
    log,
    state,
    now: () => 5000,
    fetch: async (url) => {
      log.push(['fetch', url]);
      return { ok: response.status === 200, status: response.status, json: async () => response.body };
    },
    voice: { say: async (text) => log.push(['say', text]) },
    animate: async (plan) => log.push(['animate', plan.tracks.length]),
    ui: { error: (msg) => log.push(['error', msg]) },
    map: { flyTo: (id) => log.push(['flyTo', id]) },
    openFiche: async (id) => log.push(['fiche', id]),
  };
}

test('run dit la phrase, appelle le planificateur puis lance l’animation', async () => {
  const env = fakeEnv({ status: 200, body: lastPlan.plan });
  const result = handle({ text: PITCH });
  const out = await run(result, env);
  assert.deepEqual(env.log.map((l) => l[0]), ['say', 'fetch', 'animate']);
  assert.equal(env.log[0][1], result.say);
  assert.equal(env.log[1][1], '/plan/api/plan?from=Paris&via=drill+UK&to=samba&end=3045191821');
  assert.equal(out[0].ok, true);
  assert.equal(env.state.lastPlan.plan, lastPlan.plan);
  assert.equal(env.state.lastPlan.at, 5000);
});

test('run annonce une zone inconnue sans animer', async () => {
  const env = fakeEnv({ status: 400, body: { error: 'zone_inconnue', query: 'samba' } });
  const out = await run(handle({ text: PITCH }), env);
  assert.equal(out[0].ok, false);
  assert.ok(!env.log.some((l) => l[0] === 'animate'));
  assert.match(env.log.find((l) => l[0] === 'error')[1], /« samba »/);
  assert.match(env.log.at(-1)[1], /« samba »/);
});

test("run de « c'est qui ? » vole vers l'artiste puis ouvre sa fiche, sans parler avant", async () => {
  const env = fakeEnv({ status: 200, body: {} });
  await run(handle({ text: "c'est qui ?" }, { lastPlan, now: 3000 }), env);
  assert.deepEqual(env.log, [['flyTo', 20], ['fiche', 20]]);
});

test('la fiche passe par voice.openFiche en priorité, avec le why', async () => {
  const env = fakeEnv({ status: 200, body: {} });
  env.voice.openFiche = async (id, opts) => env.log.push(['voice.openFiche', id, opts.why]);
  await run({ say: '', calls: [{ tool: 'fiche', args: { artistId: 20, why: 'Pont.' } }] }, env);
  assert.deepEqual(env.log, [['voice.openFiche', 20, 'Pont.']]);
});

test("pendant une fiche, l'agent ne parle pas par-dessus", async () => {
  const env = fakeEnv({ status: 200, body: lastPlan.plan });
  env.state.ficheAt = 4000;
  await run(handle({ text: PITCH }), env);
  assert.deepEqual(env.log.map((l) => l[0]), ['fetch', 'animate']);
});

test('listen passe le texte entendu (voice.listen -> { text, words }) à l’agent', async () => {
  const said = [];
  const voice = { listen: async () => ({ text: 'mets-moi un truc', words: ['mets-moi', 'un', 'truc'] }), say: async (t) => said.push(t) };
  const out = await listen({ voice, fetch: async () => assert.fail('pas de fetch') });
  assert.equal(out.intent.intent, 'inconnu');
  assert.equal(said.length, 1);
  assert.match(said[0], /Essaie/);
});

test('le trajet animé ajoute un artiste à la fois, sans doublon consécutif', () => {
  const tracks = [{ artistId: 1 }, { artistId: 1 }, { artistId: 2 }, { artistId: 3 }];
  assert.deepEqual(routePrefix(tracks, 0), [1]);
  assert.deepEqual(routePrefix(tracks, 1), [1]);
  assert.deepEqual(routePrefix(tracks, 3), [1, 2, 3]);
});

test('fil rouge : Paris → São Paulo passe par la drill UK et la samba, et finit sur le son retrouvé', () => {
  const FIL = 'Je pars de Paris et je rejoins mes potes à São Paulo. Fais-moi une playlist pour le voyage.';
  const r = handle({ text: FIL });
  assert.deepEqual(r.calls[0].args, { from: 'Paris', via: ['drill UK', 'samba'], to: 'São Paulo', end: 3045191821 });
  assert.equal(r.say, 'Paris, la drill UK, la samba, puis São Paulo.');
  // Le son qui joue (retrouvé par le fredonnement) devient l'arrivée.
  const played = handle({ text: FIL }, { current: { id: '1109731', title: 'Un autre son', artist: 'X' } });
  // Le titre qui joue ne change plus rien (29 nov., trajet du pitch figé) ; seul un autre son retrouvé par le fredonnement.
  assert.equal(played.calls[0].args.end, 3045191821);
  const found = handle({ text: FIL }, { found: { id: '1109731', title: 'Un autre son', artist: 'X' } });
  assert.equal(found.calls[0].args.end, 1109731);
  assert.equal(found.say, 'Paris, la drill UK, la samba, puis São Paulo.', 'la voix énumère le trajet, sans nommer l\'arrivée');
  // Hors Brésil, pas d'arrivée imposée.
  assert.equal(handle({ text: 'je pars de Paris, je vais à Londres' }).calls[0].args.end, undefined);
});

test('le modèle de langage du lot voix remplace parse, la grammaire reste en secours', async () => {
  const voiceWith = (reply) => ({ understand: async () => reply });
  // Modèle absent, saturé (null) ou trop lent : grammaire locale.
  assert.equal((await understand(PITCH, {}, {})).source, 'local');
  assert.equal((await understand('mets un truc', {}, { voice: voiceWith(null) })).source, 'local');
  const slow = { understand: () => new Promise((r) => setTimeout(() => r({ intent: { intent: 'hum' } }), 200)) };
  assert.equal((await understand('aide-moi', {}, { voice: slow, understandTimeoutMs: 20 })).source, 'local');
  // Trajet complet compris par la grammaire : on garde les mots dits, même si le modèle traduit en styles.
  const styles = voiceWith({ intent: { intent: 'plan', from: 'rap parisien', via: [], to: 'samba' } });
  const fil = await understand('Je pars de Paris et je rejoins mes potes à São Paulo.', {}, { voice: styles });
  assert.deepEqual([fil.source, fil.intent.from, fil.intent.to], ['local', 'Paris', 'São Paulo']);
  // Phrase que la grammaire ne comprend pas : le modèle décide.
  const free = await understand('emmène-moi de Lagos jusqu’en Jamaïque en musique', {}, { voice: voiceWith({ intent: { intent: 'plan', from: 'afrobeats', to: 'reggae' } }) });
  assert.equal(free.source, 'model');
  assert.deepEqual(handle({ text: '', intent: free.intent }).calls[0].args, { from: 'afrobeats', via: [], to: 'reggae' });
  // Mode démo : jamais de modèle.
  assert.equal((await understand('aide-moi', {}, { voice: voiceWith({ intent: { intent: 'hum' } }), demo: true })).source, 'local');
});

test('nouvelles intentions du modèle : fredonner et question sur un artiste', async () => {
  const hum = handle({ text: 'aide-moi à retrouver ce son', intent: { intent: 'hum' }, say: 'Je t’écoute.' });
  assert.deepEqual([hum.say, hum.calls], ['Je t’écoute.', [{ tool: 'hum', args: {} }]]);
  const q = handle({ text: 'il vient d’où ?', intent: { intent: 'question', artistId: 121890, artist: 'Eduardo Gudin', answer: 'Eduardo Gudin est un compositeur de São Paulo.' } });
  assert.equal(q.say, 'Eduardo Gudin est un compositeur de São Paulo.');
  assert.deepEqual(q.calls, [{ tool: 'flyTo', args: { artistId: 121890 } }]);
  const unknown = handle({ text: 'bla', intent: { intent: 'inconnu' }, say: 'Je n’ai pas saisi, tu peux répéter ?' });
  assert.equal(unknown.say, 'Je n’ai pas saisi, tu peux répéter ?');
});

test('Claude Code en local comprend ce que la grammaire et le lot voix ne comprennent pas', async () => {
  const calls = [];
  const fetch = async (url, init) => { calls.push([url, JSON.parse(init.body).text]); return { ok: true, json: async () => ({ intent: { intent: 'plan', from: 'Jazz', to: 'Techno', minutes: 20 } }) }; };
  const r = await understand('Envie de jazz puis de techno pendant 20 minutes', {}, { fetch });
  assert.equal(r.source, 'claude');
  assert.deepEqual(calls, [['/plan/api/understand', 'Envie de jazz puis de techno pendant 20 minutes']]);
  assert.deepEqual(handle({ text: '', intent: r.intent }).calls[0].args, { from: 'Jazz', via: [], to: 'Techno', minutes: 20 });
  // Phrase comprise en entier par la grammaire : aucun modèle appelé.
  calls.length = 0;
  assert.equal((await understand(PITCH, {}, { fetch })).source, 'local');
  assert.equal(calls.length, 0);
  // Claude absent (503) : la grammaire répond.
  const down = async () => ({ ok: false, json: async () => ({ error: 'claude_indisponible' }) });
  assert.equal((await understand('emmène-moi ailleurs', {}, { fetch: down })).source, 'local');
});

test('caméra de la carte : un seul showRoute au départ, file décalée de 1,2 s, aucun vol par titre', async () => {
  const { animate } = await import('../public/agent/voyage.js');
  const calls = [];
  const map = { showRoute: (ids, opts) => calls.push(['showRoute', ids, opts]), flyTo: (id) => calls.push(['flyTo', id]) };
  const plan = { tracks: [{ id: 1, artistId: 10, stop: 'Paris' }, { id: 2, artistId: 20 }, { id: 3, artistId: 30, stop: 'Rio' }], stops: [] };
  await animate(plan, { map, camera: 'B', stepMs: 5, firstDelayMs: 0 });
  assert.deepEqual(calls, [['showRoute', [10, 20, 30], { ghost: false, camera: 'B', duration: 15 }]]);
  calls.length = 0;
  await animate(plan, { map, camera: 'C', stepMs: 5, firstDelayMs: 0 });
  assert.deepEqual(calls[0][2].focus, [10, 30]);
});

test('avec une caméra, les titres entrent au rythme du trait (distance entre étoiles)', async () => {
  const { arrivalGaps } = await import('../public/agent/voyage.js');
  const gaps = arrivalGaps([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 0 }], 1000);
  assert.equal(gaps.length, 3);
  assert.ok(Math.abs(gaps.reduce((a, b) => a + b, 0) - 1000) < 1e-6);
  assert.ok(gaps[1] > gaps[0] * 5); // le long saut prend plus de temps
  assert.ok(gaps[2] >= 100); // deux étoiles au même endroit : un écart minimal, pas zéro
});

test('un trajet de la grammaire dont une étape est absente de la carte passe au modèle ; sans réponse de la carte, la grammaire reste', async () => {
  const { understand } = await import('../public/agent/agent.js');
  const calls = [];
  const fetch = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith('/plan/api/known')) return { ok: true, json: async () => ({ known: [false, true] }) };
    return { ok: true, json: async () => ({ intent: { intent: 'plan', from: 'Rap français', to: 'Rap UK', via: [], avoid: [] } }) };
  };
  const r = await understand('Je pars de chez moi et je finis à Londres', {}, { demo: false, fetch, voice: null });
  assert.equal(r.source, 'claude');
  assert.equal(r.intent.from, null); // « chez moi » n'est pas du rap français : l'agent demandera d'où on part
  assert.ok(calls[0].includes('q=chez%20moi'), calls[0]);
  const silent = await understand('Je pars de Paris et je finis à Londres', {}, { demo: false, fetch: () => new Promise(() => {}), knownTimeoutMs: 30, voice: null, claude: false });
  assert.equal(silent.source, 'local');
});

test('« c\'est qui ? » sans artiste choisi vise le dernier underground du trajet', async () => {
  const { handle } = await import('../public/agent/agent.js');
  const lastPlan = { at: 1, plan: { tracks: [{ id: 1, artistId: 10 }, { id: 2, artistId: 20, underground: true }, { id: 3, artistId: 30, underground: true }, { id: 4, artistId: 40 }] } };
  const r = handle({ intent: { intent: 'fiche' } }, { lastPlan, now: 2 });
  assert.equal(r.calls.find((c) => c.tool === 'fiche').args.artistId, 30);
});

test('une durée en tête de phrase n\'avale pas le départ', async () => {
  const { parse } = await import('../public/agent/agent.js');
  const i = parse('Une demi-heure de musique, de Paris à Londres');
  assert.equal(i.from, 'Paris');
  assert.equal(i.to, 'Londres');
  assert.equal(i.minutes, 30);
});

test('avec l\'avance du trait, chaque titre entre quand le trait atteint son étape', async () => {
  const { animate } = await import('../public/agent/voyage.js');
  const tracks = [{ id: 1, artistId: 1 }, { id: 2, artistId: 2 }, { id: 3, artistId: 3 }];
  let p = null;
  const seen = [];
  const view = { start() {}, reveal: (i) => seen.push(i), done() {} };
  const run = animate({ tracks }, { camera: 'B', stops: [0, 0.5, 1], progress: () => p, view, map: { showRoute() {} }, window: undefined, document: undefined });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(80); assert.deepEqual(seen, []);
  p = 0.1; await wait(80); assert.deepEqual(seen, [0]);
  p = 0.6; await wait(80); assert.deepEqual(seen, [0, 1]);
  p = 1; assert.equal(await run, true);
  assert.deepEqual(seen, [0, 1, 2]);
});

// Jeu d'essai du lot humeur (forme de POST /api/mood/plan, #28), identifiants inventés.
const MOOD_REPLY = {
  text: 'une playlist triste qui me motive', arc: { label: 'triste → motivé', points: [{ t: 0, v: 0.2, a: 0.3 }, { t: 1, v: 0.7, a: 0.8 }] },
  tracks: [
    { id: 101, title: 'Pluie', artist: 'Alpha', duration: 200, mood: { v: 0.2, a: 0.3 }, target: { v: 0.2, a: 0.3 }, at: 0 },
    { id: 102, title: 'Éclaircie', artist: { name: 'Bravo' }, duration: 210, mood: { v: 0.45, a: 0.55 }, at: 200 },
    { id: 103, title: 'Sprint', artist: 'Charlie', duration: 190, mood: { v: 0.7, a: 0.8 }, at: 410 },
    { id: 'x', title: 'invalide' },
  ],
  engine: 'rules', source: 'live', duration_s: 600,
};

test('humeur : la réponse du lot humeur devient un plan, la route muette rend null (repli sur le voyage normal)', async () => {
  const { askMood, toPlan } = await import('../public/agent/mood.js');
  const plan = toPlan(MOOD_REPLY);
  assert.equal(plan.title, 'triste → motivé');
  assert.deepEqual(plan.tracks.map((t) => [t.id, t.artist]), [[101, 'Alpha'], [102, 'Bravo'], [103, 'Charlie']]);
  assert.deepEqual(plan.tracks[2].mood, { v: 0.7, a: 0.8 });
  assert.equal(plan.minutes, 10);
  const ok = await askMood('triste', { fetch: async () => ({ ok: true, json: async () => MOOD_REPLY }) });
  assert.equal(ok.arc.label, 'triste → motivé');
  assert.equal(await askMood('triste', { fetch: async () => ({ ok: false, status: 503, json: async () => ({ error: 'mood_unavailable' }) }) }), null);
  assert.equal(await askMood('triste', { fetch: async () => { throw new Error('réseau'); } }), null);
  assert.equal(await askMood('triste', { fetch: () => new Promise(() => {}), timeoutMs: 30 }), null);
  assert.equal(toPlan({ tracks: [{ id: 1 }] }), null);
});

test('humeur : la courbe d\'énergie n\'existe que si les titres portent leurs notes', async () => {
  const { energyCurve, toPlan } = await import('../public/agent/mood.js');
  const c = energyCurve(toPlan(MOOD_REPLY).tracks, { width: 100, height: 50, pad: 0 });
  assert.match(c.energy, /^M0\.0 35\.0 L50\.0 22\.5 L100\.0 10\.0$/);
  assert.equal(energyCurve([{ id: 1 }, { id: 2 }]), null);
});

test('démo : « voyage à São Paulo » se comprend sans modèle, Paris → São Paulo, avec ou sans Claude local', async () => {
  const { understand, handle } = await import('../public/agent/agent.js');
  let calls = 0;
  const fetch = async (url) => { calls++; return { ok: true, json: async () => (String(url).includes('/known') ? { known: [true, true] } : { intent: { intent: 'plan', from: 'hits', to: 'São Paulo' } }) }; };
  const voice = { understand: async () => { calls += 100; return { intent: { intent: 'plan', from: 'nuit', to: 'samba' } }; } };
  for (const phrase of ['Fais-moi une playlist pour mon voyage à São Paulo', 'fais moi une playlist pour mon voyage a sao paulo stp', 'Je pars à São Paulo, fais-moi une playlist']) {
    for (const claude of [true, false]) {
      calls = 0;
      const { intent, source } = await understand(phrase, {}, { fetch, voice, claude, demo: false });
      assert.equal(source, 'local');
      assert.equal(calls, 0); // le voyage du pitch : ni modèle ni garde de la carte
      assert.equal(intent.from, 'Paris');
      const args = handle({ intent }).calls[0].args;
      assert.deepEqual([args.from, args.via, args.to.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()], ['Paris', ['drill UK', 'samba'], 'sao paulo']);
    }
  }
});

test('arrivée : le dernier son trouvé passe avant le titre en cours (l’extrait fini, le lecteur a enchaîné)', async () => {
  const { handle, parse } = await import('../public/agent/agent.js');
  const intent = parse('Je pars de Paris et je rejoins mes potes à São Paulo. Fais-moi une playlist pour le voyage.');
  const found = { id: 111, title: 'Son fredonné', artist: 'Artiste' };
  const current = { id: 222, title: 'Flower In A Hurricane', artist: 'Autre' };
  const withFound = handle({ intent }, { found, current });
  assert.equal(withFound.calls[0].args.end, 111);
  assert.equal(handle({ intent }, { current }).calls[0].args.end, 3045191821); // sans son trouvé : le trajet du pitch (29 nov.)
  assert.equal(handle({ intent }, {}).calls[0].args.end, 3045191821); // rien : le son du fil rouge
});

// Quota Gemini épuisé (29 nov., 7 h 35) : la voix met 8 s puis rend sa table d'humeur. Claude local part en même temps.
test('voix et Claude local en parallèle : une voix en panne ou sa table ne passent jamais devant Claude', async () => {
  const PHRASE = 'de la techno berlinoise vers quelque chose de plus calme';
  const CLAUDE = { intent: 'plan', from: 'techno', via: [], to: 'pause acoustique', avoid: [] };
  const TABLE = { intent: { intent: 'plan', from: 'Pause acoustique', to: 'Disco', mood: true }, say: '', model: 'table' };
  const later = (ms, value) => new Promise((r) => setTimeout(() => r(value), ms));
  const claudeIn = (ms, intent = CLAUDE) => { const log = []; return { log, fetch: async (url) => { if (String(url).startsWith('/plan/api/known')) return { ok: true, json: async () => ({ known: [false, false] }) }; log.push([String(url), Date.now()]); await later(ms); return { ok: true, json: async () => ({ intent }) }; } }; };

  // Voix en panne (ne répond pas dans le délai) : Claude est lancé tout de suite, sans attendre la voix.
  let c = claudeIn(30);
  let t0 = Date.now();
  const hung = { understand: () => later(1500, TABLE) };
  let r = await understand(PHRASE, {}, { fetch: c.fetch, voice: hung, understandTimeoutMs: 120, demo: false });
  assert.deepEqual([r.source, r.intent.from, r.intent.to], ['claude', 'techno', 'pause acoustique']);
  assert.ok(c.log[0][1] - t0 < 20, 'Claude part en même temps que la voix');
  assert.ok(Date.now() - t0 < 400);

  // Table rendue dans le délai : Claude passe devant.
  c = claudeIn(60);
  r = await understand(PHRASE, {}, { fetch: c.fetch, voice: { understand: async () => TABLE }, understandTimeoutMs: 200, demo: false });
  assert.equal(r.source, 'claude');

  // Vrai modèle dans le délai : la voix garde la main.
  c = claudeIn(10);
  const gemini = { understand: () => later(40, { intent: { intent: 'plan', from: 'techno', to: 'ambient' }, say: 'On part de la techno.', model: 'gemini-3.5-flash-lite' }) };
  r = await understand(PHRASE, {}, { fetch: c.fetch, voice: gemini, understandTimeoutMs: 200, demo: false });
  assert.deepEqual([r.source, r.intent.to, r.say], ['model', 'ambient', 'On part de la techno.']);

  // Claude rend « inconnu » : une question (que lui ne connaît pas) rendue par la voix, même hors délai, est gardée.
  c = claudeIn(150, { intent: 'inconnu' });
  const question = { understand: () => later(60, { intent: { intent: 'question', artistId: 121890, artist: 'Eduardo Gudin', answer: 'Un compositeur de São Paulo.' }, say: 'Un compositeur de São Paulo.', model: 'gemini-3.5-flash-lite' }) };
  r = await understand('il vient d’où lui', {}, { fetch: c.fetch, voice: question, understandTimeoutMs: 20, demo: false });
  assert.deepEqual([r.source, r.intent.intent], ['model', 'question']);
  // … mais pas un voyage de la table : Claude a dit qu'il ne comprenait pas.
  c = claudeIn(30, { intent: 'inconnu' });
  r = await understand(PHRASE, {}, { fetch: c.fetch, voice: { understand: async () => TABLE }, understandTimeoutMs: 200, demo: false });
  assert.deepEqual([r.source, r.intent.intent], ['claude', 'inconnu']);

  // Claude absent (503) : la voix, même par sa table, plutôt que la grammaire.
  const down = async (url) => (String(url).startsWith('/plan/api/known') ? { ok: true, json: async () => ({ known: [false, false] }) } : { ok: false, json: async () => ({ error: 'claude_indisponible' }) });
  r = await understand(PHRASE, {}, { fetch: down, voice: { understand: async () => TABLE }, demo: false });
  assert.equal(r.source, 'model');
});

test('les phrases du script sont comprises par la grammaire seule, sans aucun modèle', async () => {
  const models = [];
  const voice = { understand: async (text) => { models.push(['voix', text]); return null; } };
  const fetch = async (url, init) => {
    if (String(url).startsWith('/plan/api/known')) return { ok: true, json: async () => ({ known: [true, true] }) };
    models.push([String(url), init?.body]);
    return { ok: false, json: async () => ({}) };
  };
  const SCRIPT = {
    'Deezer, c’est quoi cette musique déjà ?': 'hum', // étape 1
    'Deezer, c\'est quoi cette musique déjà ?': 'hum',
    'Fais-moi une playlist pour mon voyage à São Paulo.': 'plan', // étape 2
    'Fais-moi une playlist pour mon voyage à São Paulo': 'plan',
    'C\'est qui l\'artiste underground de ce trajet ?': 'fiche', // étape 3
    'C\'est qui ?': 'fiche',
    'Pourquoi ce son ?': 'why',
  };
  for (const [phrase, expected] of Object.entries(SCRIPT)) {
    const { intent, source } = await understand(phrase, {}, { fetch, voice, demo: false });
    assert.deepEqual([phrase, source, intent.intent], [phrase, 'local', expected]);
  }
  assert.deepEqual(models, []);
  assert.deepEqual(handle({ text: 'Deezer, c’est quoi cette musique déjà ?' }).calls, [{ tool: 'hum', args: {} }]);
});

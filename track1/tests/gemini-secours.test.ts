// Lot trajet : le filet général Gemini → Claude local (src/plan/gemini-secours.ts), avec un faux réseau et un faux lanceur.
import test from 'node:test';
import assert from 'node:assert/strict';
import {wrapFetch, toClaude, geminiReply, installGeminiSecours, BREAKER_MS} from '../src/plan/gemini-secours.ts';

const URL_GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
const MOOD = {
  systemInstruction: {parts: [{text: 'Tu traduis une humeur en trajectoire.'}]},
  contents: [{role: 'user', parts: [{text: 'un truc pour me réveiller doucement'}]}],
  generationConfig: {temperature: 0.1, responseMimeType: 'application/json', responseSchema: {type: 'OBJECT', properties: {depart: {type: 'STRING'}}}},
};
const post = (body: unknown, extra: RequestInit = {}): RequestInit => ({method: 'POST', headers: {'x-goog-api-key': 'CLE-SECRETE', 'Content-Type': 'application/json'}, body: JSON.stringify(body), ...extra});
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});

function setup(reply: () => Response | Promise<Response>, options: {mode?: 'auto' | 'claude'; answer?: string; runMs?: number} = {}) {
  const calls: {url: string; init?: RequestInit}[] = [];
  const runs: {system: string; input: string}[] = [];
  const logs: string[] = [];
  let clock = 1_000_000;
  const fetch = (async (input: string, init?: RequestInit) => { calls.push({url: String(input), init}); return reply(); }) as unknown as typeof globalThis.fetch;
  const run = async (system: string, input: string, call: {signal?: AbortSignal} = {}) => {
    runs.push({system, input});
    if (options.runMs) await new Promise((r, reject) => { const t = setTimeout(r, options.runMs); call.signal?.addEventListener('abort', () => { clearTimeout(t); reject(call.signal!.reason); }); });
    return options.answer ?? 'Voici : ```json\n{"depart":"calme"}\n```';
  };
  const wrapped = wrapFetch({fetch, run, mode: options.mode, now: () => clock, log: (l) => logs.push(l)});
  return {wrapped, calls, runs, logs, tick: (ms: number) => { clock += ms; }};
}

test('tout ce qui n’est pas un appel Gemini passe sans aucun changement, même objet Response', async () => {
  const same = json(200, {ok: true});
  const {wrapped, calls, runs} = setup(() => same);
  assert.equal(await wrapped('https://api.deezer.com/track/1'), same);
  assert.equal(await wrapped(URL_GEMINI, {method: 'GET'}), same);
  assert.equal(await wrapped('https://generativelanguage.googleapis.com/v1beta/models', post(MOOD)), same);
  // Gemini qui répond : sa réponse, telle quelle.
  assert.equal(await wrapped(URL_GEMINI, post(MOOD)), same);
  assert.equal(calls.length, 4);
  assert.equal(runs.length, 0);
  // Les erreurs passent aussi telles quelles.
  const boom = new TypeError('fetch failed');
  const failing = wrapFetch({fetch: (async () => { throw boom; }) as never, run: async () => 'x'});
  await assert.rejects(failing('https://api.deezer.com/track/1'), (e) => e === boom);
});

test('refus 429 : Claude répond au format Gemini, avec la consigne, la forme JSON et le schéma', async () => {
  const {wrapped, runs, logs} = setup(() => json(429, {error: {code: 429, status: 'RESOURCE_EXHAUSTED'}}));
  const res = await wrapped(URL_GEMINI, post(MOOD));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data.candidates[0].content, {role: 'model', parts: [{text: '{"depart":"calme"}'}]});
  assert.match(runs[0].system, /^Tu traduis une humeur en trajectoire\./);
  assert.match(runs[0].system, /un seul objet JSON/);
  assert.match(runs[0].system, /"depart"/);
  assert.equal(runs[0].input, 'un truc pour me réveiller doucement');
  assert.match(logs[0], /^\[gemini\] refus 429, Claude prend le relais, \d+,\d s$/);
  assert.ok(!logs.join('\n').includes('CLE-SECRETE'), 'la clé n’est jamais journalisée');
});

test('bascule aussi sur 403, 400 « API key », 5xx et erreur réseau ; un autre 400 reste tel quel', async () => {
  for (const reply of [() => json(403, {}), () => json(400, {error: {message: 'API key not valid. Please pass a valid API key.'}}), () => json(503, {}), () => { throw new TypeError('fetch failed'); }]) {
    const {wrapped, runs} = setup(reply as never);
    assert.equal((await wrapped(URL_GEMINI, post(MOOD))).status, 200);
    assert.equal(runs.length, 1);
  }
  const bad = json(400, {error: {message: 'Invalid JSON payload'}});
  const {wrapped, runs} = setup(() => bad);
  assert.equal(await wrapped(URL_GEMINI, post(MOOD)), bad);
  assert.equal(runs.length, 0);
});

test('disjoncteur : après un refus de quota, plus d’appel à Gemini pendant 5 minutes', async () => {
  const {wrapped, calls, runs, logs, tick} = setup(() => json(429, {}));
  await wrapped(URL_GEMINI, post(MOOD));
  await wrapped(URL_GEMINI, post(MOOD));
  tick(BREAKER_MS - 1000);
  await wrapped(URL_GEMINI, post(MOOD));
  assert.equal(calls.length, 1, 'un seul appel à Gemini');
  assert.equal(runs.length, 3);
  assert.match(logs[1], /Gemini au repos, Claude prend le relais/);
  tick(2000);
  await wrapped(URL_GEMINI, post(MOOD));
  assert.equal(calls.length, 2, 'Gemini est réessayé après 5 minutes');
  // Une panne passagère (5xx) n’arrête pas Gemini.
  const flaky = setup(() => json(503, {}));
  await flaky.wrapped(URL_GEMINI, post(MOOD));
  await flaky.wrapped(URL_GEMINI, post(MOOD));
  assert.equal(flaky.calls.length, 2);
});

test('une requête avec tools (le cerveau de la voix) n’est pas touchée, même refusée', async () => {
  const refused = json(429, {});
  const {wrapped, runs} = setup(() => refused);
  const res = await wrapped(URL_GEMINI, post({...MOOD, tools: [{functionDeclarations: []}]}));
  assert.equal(res, refused);
  assert.equal(runs.length, 0);
});

test('GEMINI_SECOURS=claude : Claude directement, sans appeler Gemini', async () => {
  const {wrapped, calls, runs} = setup(() => json(200, {}), {mode: 'claude', answer: 'Un rappeur de Rio.'});
  const res = await wrapped(URL_GEMINI, post({contents: [{role: 'user', parts: [{text: 'Résume cette biographie.'}]}]}));
  assert.equal(calls.length, 0);
  assert.equal((await res.json()).candidates[0].content.parts[0].text, 'Un rappeur de Rio.');
  assert.match(runs[0].system, /sans introduction/); // pas de systemInstruction : une consigne par défaut
});

test('le délai de l’appelant est respecté : abandon = même erreur qu’un fetch abandonné', async () => {
  const {wrapped} = setup(() => json(429, {}), {runMs: 500});
  const signal = AbortSignal.timeout(30);
  await assert.rejects(wrapped(URL_GEMINI, post(MOOD, {signal})), (e: Error) => e.name === 'TimeoutError');
  // Délai déjà passé pendant l’appel à Gemini : pas de Claude.
  const late = setup(() => { throw new DOMException('aborted', 'AbortError'); });
  const gone = AbortSignal.abort();
  await assert.rejects(late.wrapped(URL_GEMINI, post(MOOD, {signal: gone})));
  assert.equal(late.runs.length, 0);
});

test('Claude en échec : la réponse d’origine de Gemini revient à l’appelant', async () => {
  const refused = json(429, {});
  const wrapped = wrapFetch({fetch: (async () => refused) as never, run: async () => { throw new Error('claude_trop_lent'); }, log: () => {}});
  assert.equal(await wrapped(URL_GEMINI, post(MOOD)), refused);
});

test('traduction : rôles de l’échange, texte libre gardé tel quel', () => {
  const {input, json: wantsJson} = toClaude({contents: [{role: 'user', parts: [{text: 'Étape 1'}]}, {role: 'model', parts: [{text: '{"top":[]}'}]}, {role: 'user', parts: [{text: 'Étape 2'}]}]});
  assert.equal(input, 'Utilisateur :\nÉtape 1\n\nTa réponse précédente :\n{"top":[]}\n\nUtilisateur :\nÉtape 2');
  assert.equal(wantsJson, false);
  assert.equal((geminiReply('  Un texte.  ', false) as never as {candidates: {content: {parts: {text: string}[]}}[]}).candidates[0].content.parts[0].text, 'Un texte.');
  assert.equal((geminiReply('**Cartola**, chanteur de `samba`.', false) as never as {candidates: {content: {parts: {text: string}[]}}[]}).candidates[0].content.parts[0].text, 'Cartola, chanteur de samba.');
});

test('coupe par les variables : GEMINI_SECOURS=0 et AGENT_CLAUDE=0 ne posent pas l’enveloppe', () => {
  const before = globalThis.fetch;
  assert.equal(installGeminiSecours({GEMINI_SECOURS: '0'}), false);
  assert.equal(installGeminiSecours({AGENT_CLAUDE: '0'}), false);
  assert.equal(installGeminiSecours({CLAUDE_BIN: '/nulle/part/claude', PATH: ''}), false);
  assert.equal(globalThis.fetch, before);
});

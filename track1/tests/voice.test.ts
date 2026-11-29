// Tests du lot « voix » (ticket #15) : aucun appel réseau réel, Gradium et Wikidata sont simulés.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request} from 'node:http';
import type {AddressInfo} from 'node:net';
import {mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createVoice, cacheKey, normalizeText, VOICES, LIMITS, LIVE} from '../src/voice/voice.ts';
import {createGradium, createTightener, parseTranscript, fixHeard, tightenPauses, type Gradium, type LiveAsr, type SocketOpener} from '../src/voice/gradium.ts';
import {createFiches, spokenBio, spokenDigits, sameName, BIO_MAX, type Fiche} from '../src/fiche/fiche.ts';

const WAV = Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVEfmt '), Buffer.alloc(40)]);
const ORIGIN = 'http://localhost:3000';

type Reply = {status: number; headers: Record<string, any>; body: Buffer};
async function serve(voice: ReturnType<typeof createVoice>, t: {after(fn: () => unknown): void}) {
  const fallthrough: string[] = [];
  const server = createServer((req, res) => {if (!voice.handleRequest(req, res)) {fallthrough.push(req.url || ''); res.statusCode = 418; res.end();}});
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = (server.address() as AddressInfo).port;
  const call = (method: string, path: string, {body, headers = {}}: {body?: Buffer | string; headers?: Record<string, string>} = {}) =>
    new Promise<Reply>((resolve, reject) => {
      const req = request({host: '127.0.0.1', port, method, path, headers: {host: 'localhost:3000', ...headers}}, res => {
        const chunks: Buffer[] = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks)}));
      });
      req.on('error', reject);
      req.end(body);
    });
  const json = (path: string, data: unknown, headers: Record<string, string> = {}) =>
    call('POST', path, {body: JSON.stringify(data), headers: {origin: ORIGIN, 'content-type': 'application/json', ...headers}});
  return {call, json, fallthrough};
}

function fakeGradium() {
  const calls = {tts: [] as [string, string][], asr: 0};
  const gradium: Gradium = {
    async tts(text, voiceId) {calls.tts.push([text, voiceId]); return WAV;},
    async asr() {calls.asr++; return {text: 'bonjour Paris', words: [{text: 'bonjour', start: 0, stop: 0.4}, {text: 'Paris', start: 0.4, stop: 0.9}]};},
  };
  return {gradium, calls};
}

test('parseTranscript assemble les mots et leurs temps, et ignore le reste du flux', () => {
  const body = [
    '{"type":"ready","sample_rate":24000}',
    '{"type":"step","vad":[]}',
    '{"type":"text","text":"On","start_s":0.0}', '{"type":"end_text","stop_s":0.16}',
    'pas du json',
    '{"type":"text","text":"t\'a mis","start_s":0.16}', '{"type":"end_text","stop_s":0.48}',
    '{"type":"end_of_stream"}',
  ].join('\n');
  assert.deepEqual(parseTranscript(body), {text: "On t'a mis", words: [{text: 'On', start: 0, stop: 0.16}, {text: "t'a mis", start: 0.16, stop: 0.48}]});
  assert.deepEqual(parseTranscript(''), {text: '', words: []});
});

test('createGradium envoie la clé en en-tête, vers des adresses fixes, et refuse une réponse qui n\'est pas du son', async () => {
  const seen: {url: string; init: any}[] = [];
  const fetcher = (async (url: any, init: any) => {seen.push({url: String(url), init}); return String(url).includes('/tts') ? new Response(new Uint8Array(WAV)) : new Response('{"type":"text","text":"oui","start_s":0}\n{"type":"end_text","stop_s":0.2}\n');}) as typeof fetch;
  const gradium = createGradium('cle-secrete', fetcher);
  assert.equal((await gradium.tts('Salut', 'voix-1')).length, WAV.length);
  assert.equal(seen[0].url, 'https://api.gradium.ai/api/speech/tts');
  assert.equal(seen[0].init.headers['x-api-key'], 'cle-secrete');
  assert.equal(seen[0].init.redirect, 'error');
  assert.deepEqual(JSON.parse(seen[0].init.body), {text: 'Salut', voice_id: 'voix-1', output_format: 'wav', only_audio: true});
  assert.equal((await gradium.asr(WAV)).text, 'oui');
  assert.match(seen[1].url, /^https:\/\/api\.gradium\.ai\/api\/speech\/asr\?json_config=/);
  assert.equal(JSON.parse(new URL(seen[1].url).searchParams.get('json_config')!).language, 'fr');
  await assert.rejects(createGradium('k', (async () => new Response('<html>')) as typeof fetch).tts('a', 'v'), /tts_invalid_audio/);
  await assert.rejects(createGradium('k', (async () => new Response('', {status: 401})) as typeof fetch).tts('a', 'v'), /tts_failed/);
});

test('say : une phrase déjà dite rejoue depuis le disque, sans rappeler Gradium ni exiger de clé', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'voix-'));
  t.after(() => rm(cacheDir, {recursive: true, force: true}));
  const {gradium, calls} = fakeGradium();
  const {json} = await serve(createVoice({gradium, cacheDir}), t);

  const first = await json('/api/voice/say', {text: '  Quatorze titres,\n de Paris à Rio. '});
  assert.equal(first.status, 200);
  assert.equal(first.headers['content-type'], 'audio/wav');
  assert.equal(first.headers['x-voice-cache'], 'miss');
  assert.deepEqual(calls.tts, [['Quatorze titres, de Paris à Rio.', VOICES.clemence]]);
  assert.deepEqual(await readdir(cacheDir), [cacheKey(VOICES.clemence, 'Quatorze titres, de Paris à Rio.') + '.wav']);

  const second = await json('/api/voice/say', {text: 'Quatorze titres, de Paris à Rio.'});
  assert.equal(second.headers['x-voice-cache'], 'hit');
  assert.equal(calls.tts.length, 1);
  assert.deepEqual(second.body, first.body);

  // Une autre voix est une autre phrase en cache.
  assert.equal((await json('/api/voice/say', {text: 'Quatorze titres, de Paris à Rio.', voice: 'baptiste'})).headers['x-voice-cache'], 'miss');
  assert.equal(calls.tts[1][1], VOICES.baptiste);

  // Sans clé (portable de démo hors ligne) : le cache répond, le reste dit clairement pourquoi il ne peut pas.
  const offline = await serve(createVoice({cacheDir}), t);
  assert.equal((await offline.json('/api/voice/say', {text: 'Quatorze titres, de Paris à Rio.'})).headers['x-voice-cache'], 'hit');
  const miss = await offline.json('/api/voice/say', {text: 'Jamais dite.'});
  assert.equal(miss.status, 503);
  assert.deepEqual(JSON.parse(miss.body.toString()), {error: 'voice_not_configured'});
});

test('say et listen refusent les demandes mal formées ou venues d\'ailleurs', async t => {
  const {gradium, calls} = fakeGradium();
  const {call, json, fallthrough} = await serve(createVoice({gradium}), t);
  const error = (r: Reply) => [r.status, JSON.parse(r.body.toString()).error];

  assert.deepEqual(error(await json('/api/voice/say', {text: ''})), [400, 'invalid_text']);
  assert.deepEqual(error(await json('/api/voice/say', {text: 'a'.repeat(LIMITS.textLength + 1)})), [400, 'invalid_text']);
  assert.deepEqual(error(await json('/api/voice/say', {text: 'ok', voice: 'inconnue'})), [400, 'invalid_voice']);
  assert.deepEqual(error(await json('/api/voice/say', {text: 'ok', voice: 'constructor'})), [400, 'invalid_voice']);
  assert.deepEqual(error(await call('POST', '/api/voice/say', {body: '{', headers: {origin: ORIGIN, 'content-type': 'application/json'}})), [400, 'invalid_json']);
  assert.deepEqual(error(await json('/api/voice/say', {text: 'ok'}, {origin: 'https://ailleurs.example'})), [403, 'forbidden']);
  assert.deepEqual(error(await call('POST', '/api/voice/say', {body: '{"text":"ok"}', headers: {'content-type': 'application/json'}})), [403, 'forbidden']);
  assert.deepEqual(error(await json('/api/voice/say', {text: 'ok'}, {host: '192.168.1.10:3000'})), [403, 'forbidden']);
  assert.deepEqual(error(await call('POST', '/api/voice/say', {body: 'text=ok', headers: {origin: ORIGIN, 'content-type': 'text/plain'}})), [415, 'unsupported_content_type']);
  assert.equal(calls.tts.length, 0);

  const heard = await call('POST', '/api/voice/listen', {body: WAV, headers: {origin: ORIGIN, 'content-type': 'audio/wav'}});
  assert.equal(heard.status, 200);
  assert.equal(JSON.parse(heard.body.toString()).text, 'bonjour Paris');
  assert.deepEqual(error(await call('POST', '/api/voice/listen', {body: Buffer.from('pas un wav, vraiment pas du tout, quarante-quatre octets'), headers: {origin: ORIGIN, 'content-type': 'audio/wav'}})), [400, 'invalid_audio']);
  assert.deepEqual(error(await call('POST', '/api/voice/listen', {body: WAV, headers: {origin: ORIGIN, 'content-type': 'audio/webm'}})), [415, 'unsupported_content_type']);
  assert.deepEqual(error(await call('POST', '/api/voice/listen', {body: WAV, headers: {'content-type': 'audio/wav'}})), [403, 'forbidden']);
  assert.equal(calls.asr, 1);
  assert.deepEqual(error(await call('PUT', '/api/voice/say')), [405, 'method_not_allowed']);

  // Ce qui n'est pas au lot voix repart vers l'application.
  assert.equal((await call('GET', '/api/session')).status, 418);
  assert.equal((await call('GET', '/voicemail')).status, 418);
  assert.deepEqual(fallthrough, ['/api/session', '/voicemail']);
});

test('une erreur de Gradium ne fuit pas dans la réponse', async t => {
  const logs: string[] = [];
  const gradium: Gradium = {async tts() {throw new Error('clé gsk_secret refusée');}, async asr() {throw new Error('boum');}};
  const {json} = await serve(createVoice({gradium, log: m => logs.push(m)}), t);
  const reply = await json('/api/voice/say', {text: 'ok'});
  assert.equal(reply.status, 502);
  assert.equal(reply.body.toString(), '{"error":"upstream_failed"}');
  assert.equal(logs.length, 1);
});

test('status, pages et fiche par la route', async t => {
  const fiche: Fiche = {artistId: '27', name: 'Daft Punk', country: 'France', bio20s: 'Daft Punk est un groupe français.', human: true, sources: ['https://www.wikidata.org/wiki/Q185828']};
  const asked: string[] = [];
  const {call} = await serve(createVoice({fiches: {async fiche(id) {asked.push(id); return id === '27' ? fiche : null;}}}), t);
  assert.deepEqual(JSON.parse((await call('GET', '/api/voice/status')).body.toString()), {configured: false, brain: false, voice: 'clemence', voices: Object.keys(VOICES), themes: 0});
  assert.deepEqual(JSON.parse((await call('GET', '/api/fiche/27')).body.toString()), fiche);
  const unknown = await call('GET', '/api/fiche/999');
  assert.deepEqual([unknown.status, JSON.parse(unknown.body.toString())], [404, {error: 'not_verified'}]);
  assert.equal((await call('GET', '/api/fiche/27%2F..%2Fsecret')).status, 404);
  assert.equal((await call('GET', '/api/fiche/abc')).status, 404);
  assert.deepEqual(asked, ['27', '999']);
  // cached=1 : le serveur ne cherche pas en ligne, il rend seulement ce qu'il a déjà.
  const modes: unknown[] = [];
  const cached = await serve(createVoice({fiches: {async fiche(_id, o) {modes.push(o); return null;}}}), t);
  assert.equal((await cached.call('GET', '/api/fiche/27?cached=1')).status, 404);
  await cached.call('GET', '/api/fiche/27');
  assert.deepEqual(modes, [{cachedOnly: true}, undefined]);
  const busy = await serve(createVoice({fiches: {async fiche() {throw new Error('upstream_busy');}}}), t);
  const saturated = await busy.call('GET', '/api/fiche/27');
  assert.deepEqual([saturated.status, JSON.parse(saturated.body.toString())], [503, {error: 'upstream_busy'}]);

  const page = await call('GET', '/voice/');
  assert.equal(page.status, 200);
  assert.match(String(page.headers['content-type']), /text\/html/);
  assert.match(String(page.headers['content-security-policy']), /script-src 'self'/);
  assert.equal(page.headers['permissions-policy'], 'microphone=(self)');
  assert.match((await call('GET', '/voice/voice.js')).body.toString(), /window\.voice = voice/);
  assert.equal((await call('GET', '/voice/../src/app.ts')).status, 418); // normalisé hors de /voice/ : pas pour nous
  assert.equal((await call('GET', '/voice/secret.txt')).status, 404);
  assert.equal((await call('GET', '/voice')).status, 308);
});

test('spokenBio coupe à la phrase entière, sans parenthèses, sous la limite', () => {
  assert.equal(spokenBio('Seu Jorge (prononcé [sew ˈʒɔʁʒi]), né le 8 juin 1970 [réf. nécessaire] , est un chanteur brésilien.'), 'Seu Jorge, né le 8 juin 1970, est un chanteur brésilien.');
  const long = 'Première phrase assez longue pour compter. ' + 'Deuxième phrase qui remplit encore un peu la fiche. '.repeat(8);
  const bio = spokenBio(long);
  assert.ok(bio.length <= BIO_MAX && bio.length > 100, String(bio.length));
  assert.ok(bio.endsWith('.'));
  assert.ok(long.startsWith(bio));
  const one = spokenBio('mot '.repeat(200));
  assert.ok(one.length <= BIO_MAX && one.endsWith('…'));
  assert.equal(spokenBio('  Court.  '), 'Court.');
});

test('createFiches : fiche préparée, puis Wikidata + Wikipédia FR, puis MusicBrainz, sinon refus', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'fiches-'));
  t.after(() => rm(cacheDir, {recursive: true, force: true}));
  const calls: string[] = [];
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json'}});
  const fetcher = (async (input: any, init: any) => {
    const url = new URL(String(input)); calls.push(url.host + url.pathname + url.search);
    assert.ok(init.headers['User-Agent']);
    const search = url.searchParams.get('srsearch') || '', ids = url.searchParams.get('ids');
    if (url.host === 'www.wikidata.org' && search) return reply({query: {search: search.endsWith('=27') ? [{title: 'Q185828'}] : search.endsWith('=31') ? [{title: 'Q31'}] : []}});
    if (ids === 'Q185828') return reply({entities: {Q185828: {labels: {fr: {value: 'Daft Punk'}}, sitelinks: {frwiki: {title: 'Daft Punk'}}, claims: {P495: [{mainsnak: {datavalue: {value: {id: 'Q142'}}}}]}}}});
    if (ids === 'Q31') return reply({entities: {Q31: {labels: {fr: {value: 'Sans page'}}, sitelinks: {}, claims: {}}}});
    if (ids === 'Q142') return reply({entities: {Q142: {labels: {fr: {value: 'France'}}}}});
    if (url.host === 'fr.wikipedia.org') return reply({type: 'standard', extract: 'Daft Punk est un groupe français de musique électronique (French touch), originaire de Paris. Le duo est actif entre 1993 et 2021.'});
    if (url.host === 'musicbrainz.org' && url.pathname === '/ws/2/url') return (url.searchParams.get('resource') || '').endsWith('/31') ? reply({relations: [{artist: {id: 'mb-31', name: 'Les Inconnus du Coin'}}]}) : reply({error: 'Not Found'}, 404);
    if (url.host === 'musicbrainz.org') return reply({type: 'Group', area: {name: 'France'}, 'life-span': {begin: '2019-03'}, disambiguation: ''});
    if (url.host === 'api.deezer.com') {
      if (!url.pathname.startsWith('/artist/27') && !url.pathname.startsWith('/album/')) return reply({error: {type: 'DataException', code: 800}});
      if (url.pathname === '/artist/27') return reply({id: 27, name: 'Daft Punk', nb_fan: 5246087});
      if (url.pathname === '/artist/27/top') return reply({data: [{id: 3135553, title: 'One More Time'}, {id: 67238735, title: 'Get Lucky'}]});
      if (url.pathname === '/artist/27/related') return reply({data: [{id: 1513, name: 'Justice'}]});
      if (url.pathname === '/artist/27/albums') return reply({data: [{id: 1, record_type: 'album', fans: 9, release_date: '2001-03-07'}, {id: 2, record_type: 'album', fans: 5, release_date: '1997-01-20'}, {id: 3, record_type: 'single', fans: 99, release_date: '2013-04-19'}]});
      if (url.pathname === '/album/1') return reply({genres: {data: [{name: 'Electro'}, {name: 'Dance'}]}});
      if (url.pathname === '/album/2') return reply({genres: {data: [{name: 'Electro'}]}});
    }
    throw new Error('appel imprévu ' + url);
  }) as typeof fetch;
  const prepared: Record<string, Fiche> = {'7': {artistId: '7', name: 'Préparé', country: null, bio20s: 'Fiche relue.', human: true, sources: []}};
  const {fiche} = createFiches({cacheDir, fetcher, prepared});

  // Fiche préparée : aucune vérification en ligne (ni Wikidata ni MusicBrainz), seuls les faits Deezer sont tentés.
  assert.equal((await fiche('7'))!.name, 'Préparé');
  assert.ok(calls.length > 0 && calls.every(c => c.startsWith('api.deezer.com')), calls.join(' '));
  assert.equal((await fiche('7'))!.facts, undefined, 'artiste inconnu du catalogue simulé : pas de faits');

  assert.deepEqual(await fiche('27'), {
    artistId: '27', name: 'Daft Punk', country: 'France', human: true,
    bio20s: 'Daft Punk est un groupe français de musique électronique, originaire de Paris. Le duo est actif entre 1993 et 2021.',
    sources: ['https://www.wikidata.org/wiki/Q185828', 'https://fr.wikipedia.org/wiki/Daft_Punk'],
    facts: {fans: 5246087, genres: ['Electro', 'Dance'], topTracks: [{id: 3135553, title: 'One More Time'}, {id: 67238735, title: 'Get Lucky'}], related: [{id: 1513, name: 'Justice'}], firstRelease: '1997', lastRelease: '2013'},
  });
  const afterFirst = calls.length;
  await fiche('27');
  assert.equal(calls.length, afterFirst, 'déjà en mémoire');
  assert.equal((await createFiches({cacheDir, fetcher: (async () => {throw new Error('hors ligne');}) as typeof fetch, prepared: {}}).fiche('27'))!.name, 'Daft Punk', 'relu depuis le disque, sans réseau');

  // cachedOnly : une fiche déjà gardée sort, une inconnue ne déclenche aucun appel.
  const quiet = createFiches({cacheDir, fetcher: (async () => {throw new Error('aucun appel attendu');}) as typeof fetch, prepared});
  assert.equal((await quiet.fiche('27', {cachedOnly: true}))!.name, 'Daft Punk');
  assert.equal(await quiet.fiche('4242', {cachedOnly: true}), null);
  // Sur Wikidata mais sans page Wikipédia FR : MusicBrainz confirme l'identité et fournit des faits.
  const mb = await fiche('31');
  assert.deepEqual([mb!.name, mb!.bio20s, mb!.sources], ['Les Inconnus du Coin', 'Les Inconnus du Coin est un groupe référencé en France, actif depuis 2019.', ['https://musicbrainz.org/artist/mb-31']]);

  // Ni l'un ni l'autre : pas de fiche, et on s'en souvient.
  assert.equal(await fiche('999'), null);
  await assert.rejects(fiche('../etc'), /invalid_artist/);
  // Source saturée : une erreur à réessayer, jamais un « non vérifiable » mis en cache.
  let attempts = 0;
  const busy = createFiches({cacheDir, retryMs: 5, fetcher: (async () => {attempts++; return new Response('trop de requêtes', {status: 429, headers: {'Retry-After': '7'}});}) as typeof fetch, prepared: {}});
  await assert.rejects(busy.fiche('555'), /upstream_busy/);
  assert.equal(attempts, 2, 'un seul nouvel essai après l\'attente');
  // Saturée une fois puis disponible : la fiche sort au second essai.
  let first = true;
  const flaky = createFiches({retryMs: 5, prepared: {}, fetcher: (async (input: any, init: any) => {if (first) {first = false; return new Response('', {status: 429});} return fetcher(input, init);}) as typeof fetch});
  assert.equal((await flaky.fiche('27'))!.name, 'Daft Punk');
  assert.deepEqual((await readdir(cacheDir)).sort(), ['27.json', '31.json', '999.json']);
});

test('normalizeText rend la clé de cache stable', () => {
  assert.equal(normalizeText(' a \n b\t c '), 'a b c');
  assert.equal(cacheKey('v', 'a  b'), cacheKey('v', ' a b '));
  assert.notEqual(cacheKey('v', 'a b'), cacheKey('w', 'a b'));
});

test('le chargeur de lots de l\'application monte la voix (src/voice/routes.ts)', async t => {
  const {createApp} = await import('../src/app.ts');
  const server = createServer(createApp({clientId: 'client'}));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = (server.address() as AddressInfo).port;
  const get = (path: string, method = 'GET', headers: Record<string, string> = {}) => new Promise<Reply>((resolve, reject) => {
    const req = request({host: '127.0.0.1', port, method, path, headers: {host: 'localhost:3000', ...headers}}, res => {
      const chunks: Buffer[] = []; res.on('data', c => chunks.push(c)); res.on('end', () => resolve({status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks)}));
    });
    req.on('error', reject); req.end();
  });
  const status = await get('/api/voice/status');
  assert.equal(status.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(status.body.toString())), ['configured', 'brain', 'voice', 'voices', 'themes']);
  assert.equal((await get('/voice/')).headers['permissions-policy'], 'microphone=(self)');
  assert.equal((await get('/api/voice/say', 'POST', {'content-type': 'application/json'})).status, 403, 'sans origine : refusé');
  assert.equal((await get('/api/session')).status, 200, 'les routes de base restent à l\'application');
});

test('les fichiers de la voix pour la réplique Deezer sont servis, et le module exporte setup et mount', async t => {
  const {call} = await serve(createVoice({}), t);
  const js = await call('GET', '/voice/socle.js');
  assert.equal(js.status, 200);
  assert.match(String(js.headers['content-type']), /javascript/);
  assert.match(js.body.toString(), /export function setup\(/);
  assert.match(js.body.toString(), /export function mount\(root, dz\)/);
  assert.match(String((await call('GET', '/voice/socle.css')).headers['content-type']), /text\/css/);
});

test('le profil de démo des goûts est servi en JSON, avec des artistes et des genres', async t => {
  const {call} = await serve(createVoice({}), t);
  const demo = await call('GET', '/voice/gouts-demo.json');
  assert.equal(demo.status, 200);
  assert.match(String(demo.headers['content-type']), /application\/json/);
  const body = JSON.parse(demo.body.toString());
  assert.ok(body.artists.length >= 30 && body.artists.every((a: unknown) => typeof a === 'string'));
  assert.ok(body.genres.includes('Rap Français'));
});

test('les noms propres écorchés par la transcription sont remis d\'aplomb', () => {
  assert.equal(fixHeard('je rejoins mes potes à San Paolo.'), 'je rejoins mes potes à São Paulo.');
  // L'artiste du son du pitch, entendu « MCMénor » sur le poste du pitch : la carte ne connaît que « MC Menor JP ».
  for (const heard of ['MCMénor', 'MC Ménor', 'mc menor', 'M.C. Menor', 'MC Menor JP', 'MC Ménor J.P.', 'MC Menor Jipé']) assert.equal(fixHeard(`qui finisse par ce son de ${heard}, deux heures`), 'qui finisse par ce son de MC Menor JP, deux heures', heard);
  for (const heard of ['McMinorve', 'MC Minorve', 'mcmenorve']) assert.equal(fixHeard(`qui finit par ce son de ${heard} qu'elle dure une heure`), "qui finit par ce son de MC Menor JP qu'elle dure une heure", heard);
  assert.equal(fixHeard('un son de MC Menor da VG'), 'un son de MC Menor da VG', 'un autre artiste garde son nom');
  assert.equal(fixHeard('un son de MC Menor MR'), 'un son de MC Menor MR');
  assert.equal(fixHeard('direction sao paulo ou São Paulo'), 'direction São Paulo ou São Paulo');
  // La phrase du pitch, écorchée de toutes les façons plausibles ; et ce qui ne doit pas bouger.
  for (const heard of ['Sao Polo', 'Saint-Paulo', 'Saint Paulo', 'Saopaulo', 'Santo Paulo', 'San Paolo']) assert.equal(fixHeard(`Fais-moi une playlist pour mon voyage à ${heard}.`), 'Fais-moi une playlist pour mon voyage à São Paulo.', heard);
  for (const kept of ['un sandwich au poulet', 'Saint-Paul de Vence', 'sans pollution']) assert.equal(fixHeard(kept), kept);
  assert.equal(fixHeard('je pars de Paris'), 'je pars de Paris');
  assert.equal(parseTranscript('{"type":"text","text":"San","start_s":0}\n{"type":"end_text","stop_s":0.2}\n{"type":"text","text":"Paolo.","start_s":0.2}\n{"type":"end_text","stop_s":0.5}').text, 'São Paulo.');
});

test('une voix personnalisée du compte devient la voix par défaut, sous le nom « maison »', async t => {
  const {gradium, calls} = fakeGradium();
  const {call, json} = await serve(createVoice({gradium, customVoiceId: 'n6qqLsKXtw4XbktZ'}), t);
  assert.deepEqual(JSON.parse((await call('GET', '/api/voice/status')).body.toString()), {configured: true, brain: false, voice: 'maison', voices: ['maison', ...Object.keys(VOICES)], themes: 0});
  await json('/api/voice/say', {text: 'Bonjour.'});
  await json('/api/voice/say', {text: 'Bonjour.', voice: 'clemence'});
  assert.deepEqual(calls.tts.map(c => c[1]), ['n6qqLsKXtw4XbktZ', VOICES.clemence]);
  // Un identifiant farfelu est ignoré : on retombe sur la voix du catalogue.
  const plain = await serve(createVoice({gradium, customVoiceId: '../etc/passwd'}), t);
  assert.equal(JSON.parse((await plain.call('GET', '/api/voice/status')).body.toString()).voice, 'clemence');
});

function tone(rate: number, segments: [number, boolean][]): Buffer {
  const total = segments.reduce((n, [seconds]) => n + Math.round(seconds * rate), 0);
  const wav = Buffer.alloc(44 + total * 2);
  wav.write('RIFF', 0, 'latin1'); wav.writeUInt32LE(0xffffffff, 4); wav.write('WAVEfmt ', 8, 'latin1');
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36, 'latin1'); wav.writeUInt32LE(0xffffffff, 40);
  let i = 0;
  for (const [seconds, loud] of segments) for (let k = 0; k < Math.round(seconds * rate); k++, i++) wav.writeInt16LE(loud ? Math.round(12000 * Math.sin(i / 8)) : 0, 44 + i * 2);
  return wav;
}
const seconds = (wav: Buffer) => (wav.length - 44) / 2 / wav.readUInt32LE(24);

test('tightenPauses ramène les longs silences entre phrases à la durée permise, sans toucher au reste', () => {
  const rate = 8000;
  const wav = tone(rate, [[0.5, false], [1, true], [0.9, false], [1, true], [0.2, false], [1, true], [0.6, false]]);
  const out = tightenPauses(wav, 0.28);
  // 0,9 s → 0,28 s ; le blanc de 0,2 s, le début et la fin ne bougent pas.
  assert.ok(Math.abs(seconds(out) - (seconds(wav) - 0.62)) < 0.03, `${seconds(out)} s`);
  assert.equal(out.readUInt32LE(40), out.length - 44, 'en-tête propre');
  assert.equal(out.readUInt32LE(4), out.length - 8);
  assert.equal(tightenPauses(out, 0.28).length, out.length, 'rien de plus à couper');
  assert.equal(tightenPauses(Buffer.from('pas un wav'), 0.28).toString(), 'pas un wav');
  assert.equal(tightenPauses(wav, 0), wav);
});

test('le rythme part vers Gradium, raccourcit les pauses et change la clé de cache', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'voix-rythme-'));
  t.after(() => rm(cacheDir, {recursive: true, force: true}));
  const long = tone(8000, [[1, true], [1.2, false], [1, true]]);
  const seen: unknown[][] = [];
  const gradium: Gradium = {async tts(...args) {seen.push(args); return long;}, async asr() {return {text: '', words: []};}};
  const paced = await serve(createVoice({gradium, cacheDir, pace: {paddingBonus: -1, maxPause: 0.28}}), t);
  const reply = await paced.json('/api/voice/say', {text: 'Une phrase. Une autre.'});
  assert.deepEqual(seen, [['Une phrase. Une autre.', VOICES.clemence, -1]]);
  assert.ok(seconds(reply.body) < 2.4, `${seconds(reply.body)} s`);
  // Sans rythme : autre fichier en cache, son d'origine, pas de troisième argument.
  const plain = await serve(createVoice({gradium, cacheDir}), t);
  const raw = await plain.json('/api/voice/say', {text: 'Une phrase. Une autre.'});
  assert.equal(raw.headers['x-voice-cache'], 'miss');
  assert.equal(raw.body.length, long.length);
  assert.deepEqual(seen[1], ['Une phrase. Une autre.', VOICES.clemence]);
  assert.equal((await readdir(cacheDir)).length, 2);
});

test('nom dicté : chiffres en toutes lettres, et un résultat de recherche n\'est gardé que si le nom concorde', async () => {
  assert.equal(spokenDigits('ma deux x'), 'ma2x');
  assert.equal(spokenDigits('Daft Punk'), 'Daft Punk');
  assert.ok(sameName('MA2X', 'ma 2 x') && sameName('Angèle', 'angele') && !sameName('Maes', 'ma2x') && !sameName('', ''));
  const asked: string[] = [];
  const reply = (data: unknown) => new Response(JSON.stringify(data), {headers: {'Content-Type': 'application/json'}});
  const fetcher = (async (input: any) => {
    const url = new URL(String(input)); const q = url.searchParams.get('q') || ''; asked.push(url.pathname + (q ? '?' + q : ''));
    if (url.pathname === '/search/artist') return reply({data: q === 'ma2x' ? [{id: 1651095, name: 'RIDSA'}, {id: 4346637, name: 'MA2X'}] : [{id: 4448630, name: 'Maes'}]});
    if (url.pathname === '/artist/4346637') return reply({id: 4346637, name: 'MA2X', nb_fan: 85687});
    if (url.pathname === '/artist/4346637/top') return reply({data: [{id: 9, title: 'Te quiero'}]});
    if (url.pathname === '/artist/4346637/related') return reply({data: [{id: 1651095, name: 'RIDSA'}]});
    if (url.pathname === '/artist/4346637/albums') return reply({data: []});
    return reply({error: {code: 800}});
  }) as typeof fetch;
  const fiches = createFiches({fetcher, prepared: {}});
  assert.equal(await fiches.findArtist('ma deux x'), '4346637', 'ni Maes (premier résultat), ni RIDSA');
  assert.equal(await fiches.findArtist('inconnu au bataillon'), null);
  assert.deepEqual(await fiches.catalog('4346637'), {artistId: '4346637', name: 'MA2X', facts: {fans: 85687, genres: [], topTracks: [{id: 9, title: 'Te quiero'}], related: [{id: 1651095, name: 'RIDSA'}], firstRelease: null, lastRelease: null}});
  assert.equal(await fiches.catalog('5'), null);
});

test('biographie Deezer : réduite par le modèle, gardée comme fiche, refus si elle est vide', async t => {
  const kept: string[][] = [];
  const fiches = {
    async fiche() {return null;},
    async remember(artistId: string, name: string, bio20s: string) {kept.push([artistId, name, bio20s]); return {artistId, name, country: null, bio20s, human: true as const, sources: [`https://www.deezer.com/artist/${artistId}`]};},
  };
  const brain = {async understand() {return {intent: {intent: 'inconnu' as const}, say: '', model: ''};}, async condense(name: string) {return `${name} est un chanteur de funk de São Paulo.`;}};
  const bio = '<p>MC Menor JP is a Brazilian funk singer from São Paulo.</p> ' + 'He started young. '.repeat(40);
  const withBrain = await serve(createVoice({fiches, brain}), t);
  const ok = await withBrain.json('/api/fiche/286253401/bio', {name: 'MC Menor JP', bio});
  assert.equal(ok.status, 200);
  assert.deepEqual(JSON.parse(ok.body.toString()).sources, ['https://www.deezer.com/artist/286253401']);
  assert.deepEqual(kept[0], ['286253401', 'MC Menor JP', 'MC Menor JP est un chanteur de funk de São Paulo.']);
  // Sans modèle : le texte de Deezer, sans balises, coupé à la phrase entière.
  const plain = await serve(createVoice({fiches}), t);
  await plain.json('/api/fiche/286253401/bio', {name: 'MC Menor JP', bio});
  assert.ok(kept[1][2].startsWith('MC Menor JP is a Brazilian funk singer') && kept[1][2].length <= BIO_MAX && !kept[1][2].includes('<'));
  const error = (r: Reply) => [r.status, JSON.parse(r.body.toString()).error];
  assert.deepEqual(error(await plain.json('/api/fiche/286253401/bio', {name: 'MC Menor JP', bio: 'trop court'})), [400, 'invalid_bio']);
  assert.deepEqual(error(await plain.json('/api/fiche/286253401/bio', {name: '', bio})), [400, 'invalid_bio']);
  assert.deepEqual(error(await plain.json('/api/fiche/286253401/bio', {name: 'x', bio}, {origin: 'https://ailleurs.example'})), [403, 'forbidden']);
  assert.equal((await plain.json('/api/fiche/abc/bio', {name: 'x', bio})).status, 404);
  assert.equal(kept.length, 2);
});

test('transcription : « cet article » redevient « cet artiste »', async () => {
  const {fixHeard} = await import('../src/voice/gradium.ts');
  assert.equal(fixHeard("C'est quoi cet article"), "c'est qui cet artiste");
  assert.equal(fixHeard('Parle-moi de cet article'), 'Parle-moi de cet artiste');
  assert.equal(fixHeard('Je pars de Paris'), 'Je pars de Paris');
});

test('route /api/fiche/:id/facts : fiche « catalogue » depuis les chiffres lus par le compte connecté, bornés', async t => {
  const {createFiches} = await import('../src/fiche/fiche.ts');
  const offline = (async () => { throw new Error('aucun appel réseau attendu'); }) as typeof fetch;
  const fiches = createFiches({fetcher: offline, retryMs: 0});
  const {json} = await serve(createVoice({fiches}), t);
  const facts = {fans: 85912, genres: [], topTracks: [{id: 0, title: 'Rappelle-Toi'}, {id: 0, title: 'Reste Avec Moi'}, {title: 'x'}, {title: 'de trop'}], related: [{name: 'RIDSA'}], firstRelease: 'hier', lastRelease: null, intrus: '<script>'};
  const ok = await json('/api/fiche/4346637/facts', {name: 'MA2X', facts});
  assert.equal(ok.status, 200);
  const fiche = JSON.parse(ok.body.toString());
  assert.equal(fiche.catalog, true); assert.equal(fiche.human, false);
  assert.equal(fiche.bio20s, 'MA2X est sur Deezer, avec plus de 85 000 fans. Titres phares : Rappelle-Toi et Reste Avec Moi.');
  assert.equal(fiche.facts.topTracks.length, 3); assert.equal(fiche.facts.firstRelease, null); assert.equal(fiche.facts.intrus, undefined);
  // Gardée : la question suivante sur cet artiste n'appelle pas l'API publique (le fetcher lèverait une erreur).
  assert.equal((await fiches.catalog('4346637'))?.name, 'MA2X');
  assert.equal((await json('/api/fiche/4346637/facts', {name: '', facts})).status, 400);
  assert.equal((await json('/api/fiche/4346637/facts', {name: 'MA2X'})).status, 400);
  assert.equal((await json('/api/fiche/4346637/facts', {name: 'MA2X', facts}, {origin: 'https://ailleurs.example'})).status, 403);
});

test('forSpeech : noms à chiffres, sigles et symboles réécrits pour la voix (formes validées par la boucle voix → transcription)', async () => {
  const {forSpeech} = await import('../src/voice/gradium.ts');
  // Entendus après réécriture : « Ma2X », « PNL et SCH », « R'n'B », « rap et hip-hop ».
  assert.equal(forSpeech('50 Cent et Maroon 5 sont américains.'), 'Fifty Cent et Maroon Five sont américains.');
  assert.equal(forSpeech('MA2X est classé en rap sur Deezer.'), 'Ma deux X est classé en rap sur Deezer.');
  assert.equal(forSpeech('PNL et SCH, avec 13 Block.'), 'pé-ène-èl et èss-cé-ache, avec 13 Block.');
  assert.equal(forSpeech('Du R&B : Damso feat. Hamza.'), 'Du ère-ène-bi : Damso avec Hamza.');
  assert.equal(forSpeech('RnB, R’n’B'), 'ère-ène-bi, ère-ène-bi');
  assert.equal(forSpeech('Classé en Rap/Hip Hop, avec plus de 85 000 fans.'), 'Classé en Rap et Hip Hop, avec plus de 85 000 fans.');
  assert.equal(forSpeech('Bande Organisée (feat. SCH) ft. Jul, Featuring Naps'), 'Bande Organisée (avec èss-cé-ache) avec Jul, avec Naps');
  assert.equal(forSpeech('U2, M83, 2Pac, MP3'), 'U deux, M quatre-vingt-trois, deux Pac, èm-pé trois');
  assert.equal(forSpeech('Simon & Garfunkel'), 'Simon et Garfunkel');
  assert.equal(forSpeech('NTM'), 'ène-té-èm');
});

test('forSpeech ne touche pas ce qui se lit déjà bien (contre-exemples)', async () => {
  const {forSpeech} = await import('../src/voice/gradium.ts');
  for (const same of [
    "C'est qui cet artiste ?", 'Titres phares : Sweet Dreams et Menina de Vermelho.', 'Un peu de drill UK.', 'Rendez-vous à 20h, le 3e titre, le 1er album.',
    'DJ Snake', 'AC/DC', 'le 12/05', 'Jul et Naps', 'IAM', 'Fifty, ft', 'defeat. Feather', 'Gims, Aya Nakamura', 'São Paulo', '',
  ]) assert.equal(forSpeech(same), same, same);
});

test('frenchNumber : nombres en toutes lettres', async () => {
  const {frenchNumber} = await import('../src/voice/gradium.ts');
  assert.deepEqual([0, 2, 16, 17, 21, 70, 71, 77, 80, 81, 91, 99, 100, 101, 200, 280, 999].map(frenchNumber), [
    'zéro', 'deux', 'seize', 'dix-sept', 'vingt-et-un', 'soixante-dix', 'soixante-et-onze', 'soixante-dix-sept', 'quatre-vingts', 'quatre-vingt-un',
    'quatre-vingt-onze', 'quatre-vingt-dix-neuf', 'cent', 'cent-un', 'deux-cents', 'deux-cent-quatre-vingts', 'neuf-cent-quatre-vingt-dix-neuf',
  ]);
  assert.equal(frenchNumber(1234), 'un deux trois quatre');
});

test('say : la voix reçoit le texte réécrit, la clé de cache suit le texte dit, et une phrase ordinaire garde sa clé d\'avant', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'voix-'));
  t.after(() => rm(cacheDir, {recursive: true, force: true}));
  const {gradium, calls} = fakeGradium();
  const {json} = await serve(createVoice({gradium, cacheDir}), t);
  assert.equal((await json('/api/voice/say', {text: 'MA2X  est sur Deezer.'})).headers['x-voice-cache'], 'miss');
  assert.deepEqual(calls.tts, [['Ma deux X est sur Deezer.', VOICES.clemence]]);
  // Même texte dit → même fichier : la forme déjà réécrite retombe sur le cache.
  assert.equal((await json('/api/voice/say', {text: 'Ma deux X est sur Deezer.'})).headers['x-voice-cache'], 'hit');
  assert.equal(calls.tts.length, 1);
  // Une phrase que forSpeech ne change pas garde la clé calculée avant ce changement : les voix de la démo restent en cache.
  await json('/api/voice/say', {text: "C'est qui cet artiste ?"});
  assert.deepEqual((await readdir(cacheDir)).sort(), [cacheKey(VOICES.clemence, 'Ma deux X est sur Deezer.'), cacheKey(VOICES.clemence, "C'est qui cet artiste ?")].map(k => k + '.wav').sort());
});

test('transcription : corrections relevées par la boucle voix → transcription, et leurs contre-exemples', async () => {
  const {fixHeard} = await import('../src/voice/gradium.ts');
  assert.equal(fixHeard('Mets-moi Ménina de Vermelio'), 'Mets-moi Menina de Vermelho');
  assert.equal(fixHeard('Titre phare, Sweet Dreams et Menina de Vermello'), 'Titre phare, Sweet Dreams et Menina de Vermelho');
  assert.equal(fixHeard('Mets du damseau'), 'Mets du Damso');
  assert.equal(fixHeard('Mekartola puis Elisette Cardozo.'), 'mets Cartola puis Elizeth Cardoso.');
  assert.equal(fixHeard('un disque de kartola'), 'un disque de Cartola');
  // Contre-exemples : des phrases légitimes restent intactes.
  for (const same of ['Elle a vu un damoiseau', 'Le vermeil de Menina', 'Une menina en vermeil', 'Elisette chante', 'Fernando Cardozo marque', 'Mets du PNL', 'Mais du PNL',
    "C'est qui lui", "C'est quoi cette musique déjà", 'Je pars de Paris et je finis en samba.', 'Un peu de drill UK', "De la bossa nova, s'il te plaît.", 'Mais Eduardo Gudin', 'Mékanique']) {
    assert.equal(fixHeard(same), same, same);
  }
});

// --- Voix au fil de l'eau ---
function sine(seconds: number, rate = 48000, level = 9000): Buffer {
  const out = Buffer.alloc(Math.round(seconds * rate) * 2);
  for (let i = 0; i < out.length / 2; i++) out.writeInt16LE(Math.round(level * Math.sin(i / 20)), i * 2);
  return out;
}
function streamingWav(pcm: Buffer, rate = 48000): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(0xffffffff, 4); h.write('WAVEfmt ', 8, 'latin1'); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36, 'latin1'); h.writeUInt32LE(0xffffffff, 40);
  return Buffer.concat([h, pcm]);
}

test('raccourcir les silences au fil de l’eau : même son quel que soit le découpage, en-tête exact à la fin', async () => {
  const {createTightener} = await import('../src/voice/gradium.ts');
  const silence = (s: number) => Buffer.alloc(Math.round(s * 48000) * 2);
  const wav = streamingWav(Buffer.concat([sine(0.5), silence(1.0), sine(0.4), silence(0.1), sine(0.3)]));
  const run = (sizes: number[]) => {
    const t = createTightener(0.28); const sent: Buffer[] = [];
    for (let at = 0, i = 0; at < wav.length; i++) { const n = sizes[i % sizes.length]; sent.push(t.push(wav.subarray(at, at + n))); at += n; }
    return {sent: Buffer.concat(sent), file: t.file()!};
  };
  const whole = run([wav.length]), pieces = run([7, 44, 1001, 4096, 333]);
  assert.deepEqual(pieces.file, whole.file);
  // Le silence d'une seconde est ramené à 0,28 s ; celui de 0,1 s reste. Durée : 0,5 + 0,28 + 0,4 + 0,1 + 0,3 = 1,58 s.
  const seconds = (whole.file.length - 44) / 96000;
  assert.ok(Math.abs(seconds - 1.58) < 0.03, String(seconds));
  assert.equal(whole.file.readUInt32LE(40), whole.file.length - 44);
  assert.equal(whole.file.readUInt32LE(4), whole.file.length - 8);
  // Ce qui est parti vers la page est le même son que le fichier gardé (seul l'en-tête diffère).
  assert.deepEqual(pieces.sent.subarray(44), pieces.file.subarray(44));
  // maxPause à 0 : rien n'est raccourci. Flux illisible : rendu tel quel, pas de fichier.
  const off = createTightener(0); off.push(wav);
  assert.equal(off.file()!.length, wav.length);
  const odd = createTightener(0.28); const junk = Buffer.alloc(5000, 1);
  assert.deepEqual(odd.push(junk), junk); assert.equal(odd.file(), null);
});

test('route say : une phrase neuve part au fil de l’eau puis est gardée ; redemandée, elle sort du cache d’un bloc', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'voix-flux-'));
  t.after(() => rm(cacheDir, {recursive: true, force: true}));
  const wav = streamingWav(Buffer.concat([sine(0.3), Buffer.alloc(48000 * 2), sine(0.3)]));
  let streams = 0;
  const gradium = {
    async tts() { throw new Error('la synthèse d’un bloc ne doit pas servir ici'); },
    async ttsStream() { streams++; return (async function* () { for (let at = 0; at < wav.length; at += 5000) yield new Uint8Array(wav.subarray(at, at + 5000)); })(); },
    async asr() { return {text: '', words: []}; },
  };
  const {json} = await serve(createVoice({gradium, cacheDir, pace: {maxPause: 0.28}}), t);
  const first = await json('/api/voice/say', {text: 'Bonjour le jury.', voice: 'clemence'});
  assert.equal(first.status, 200);
  assert.equal(first.headers['x-voice-stream'], '1'); assert.equal(first.headers['x-voice-cache'], 'miss');
  assert.equal(first.body.toString('latin1', 0, 4), 'RIFF');
  assert.ok(first.body.length < wav.length - 48000, 'le silence d’une seconde est raccourci dans le flux');
  const again = await json('/api/voice/say', {text: 'Bonjour le jury.', voice: 'clemence'});
  assert.equal(again.headers['x-voice-cache'], 'hit'); assert.equal(again.headers['x-voice-stream'], undefined);
  assert.equal(streams, 1);
  assert.deepEqual(again.body.subarray(44), first.body.subarray(44));
  assert.equal(again.body.readUInt32LE(40), again.body.length - 44);
});

// --- Durcissement des deux voies rapides (29 nov.) ---

test('raccourcir au fil de l’eau : la fin douce d’un mot n’est pas prise pour du silence sur une voix douce', () => {
  const silence = (s: number) => Buffer.alloc(Math.round(s * 48000) * 2);
  // Voix douce (pic 4 000) dont le mot finit en s'éteignant (0,2 s à 200) : l'ancien plancher fixe (250) avalait cette fin.
  const wav = streamingWav(Buffer.concat([sine(0.5, 48000, 4000), sine(0.2, 48000, 200), silence(1.0), sine(0.3, 48000, 4000)]));
  const t = createTightener(0.28); t.push(wav);
  const seconds = (t.file()!.length - 44) / 96000;
  assert.ok(Math.abs(seconds - 1.28) < 0.03, String(seconds)); // 0,5 + 0,2 (fin du mot gardée) + 0,28 + 0,3
});

function fakeSocket() {
  const listeners: Record<string, ((event: any) => void)[]> = {};
  const sent: any[] = [];
  let closed = 0;
  const socket = {
    send(data: string) { sent.push(JSON.parse(data)); },
    close() { closed++; },
    addEventListener(type: string, listener: (event: any) => void) { (listeners[type] ||= []).push(listener); },
  };
  const emit = (type: string, data?: unknown) => { for (const listener of listeners[type] || []) listener(data === undefined ? {} : {data: JSON.stringify(data)}); };
  return {opener: (() => socket) as SocketOpener, sent, emit, closed: () => closed};
}
const READY = {type: 'ready', sample_rate: 24000, frame_size: 1920, delay_in_frames: 10};
const FRAME = 3840;

test('écoute en direct : un dernier mot rendu après « flushed » n’est pas perdu (séquence relevée chez Gradium le 28 nov.)', async () => {
  const fake = fakeSocket();
  const live = createGradium('k', fetch, fake.opener).asrLive!('fr');
  fake.emit('open');
  assert.equal(fake.sent[0].type, 'setup');
  live.send(Buffer.alloc(FRAME * 2)); // reçu avant « ready » : gardé, puis envoyé
  assert.equal(fake.sent.length, 1);
  fake.emit('message', READY); await live.ready;
  assert.equal(fake.sent.filter(m => m.type === 'audio').length, 2);
  live.send(Buffer.alloc(FRAME * 63)); // 5,2 s de son en tout
  fake.emit('message', {type: 'text', text: 'la route en', start_s: 4}); fake.emit('message', {type: 'end_text', stop_s: 4.56});
  const finishing = live.finish(2000);
  assert.deepEqual(fake.sent.slice(-2).map(m => m.type), ['flush', 'end_of_stream']);
  // Le dernier mot finit 0,64 s avant la fin du son : moins que le retard du modèle (0,8 s), il peut être en route.
  fake.emit('message', {type: 'flushed', flush_id: 1});
  fake.emit('message', {type: 'text', text: 'musique.', start_s: 4.56}); fake.emit('message', {type: 'end_text', stop_s: 5.12});
  fake.emit('message', {type: 'end_of_stream'});
  const heard = await finishing;
  assert.equal(heard.text, 'la route en musique.');
  assert.equal(heard.complete, true);
  assert.equal(fake.closed(), 1);
});

test('écoute en direct : après un silence plus long que le retard du modèle, « flushed » suffit (0,3 s gagnées)', async () => {
  const fake = fakeSocket();
  const live = createGradium('k', fetch, fake.opener).asrLive!('fr');
  fake.emit('open'); fake.emit('message', READY); await live.ready;
  live.send(Buffer.alloc(FRAME * 40 + 100)); // 3,2 s et un bout : le dernier morceau est complété par du silence
  fake.emit('message', {type: 'text', text: 'Mets du Damso', start_s: 0.2}); fake.emit('message', {type: 'end_text', stop_s: 1.6});
  const finishing = live.finish(2000);
  assert.equal(fake.sent.filter(m => m.type === 'audio').length, 41);
  fake.emit('message', {type: 'flushed', flush_id: 1}); // sans end_of_stream : le délai de 2 s rendrait complete à false
  assert.deepEqual(await finishing, {text: 'Mets du Damso', words: [{text: 'Mets du Damso', start: 0.2, stop: 1.6}], complete: true});
});

test('écoute en direct : une erreur ou une fermeture venue de Gradium est signalée, la conclusion est marquée incomplète', async () => {
  const errored = fakeSocket();
  const a = createGradium('k', fetch, errored.opener).asrLive!('fr');
  errored.emit('open'); errored.emit('message', READY); await a.ready;
  errored.emit('message', {type: 'text', text: 'je pars', start_s: 0});
  assert.equal(a.state().failed, false);
  errored.emit('message', {type: 'error', message: 'quota'});
  assert.deepEqual(a.state(), {text: 'je pars', quiet: null, failed: true});
  assert.equal((await a.finish(2000)).complete, false);
  const dropped = fakeSocket();
  const b = createGradium('k', fetch, dropped.opener).asrLive!('fr');
  dropped.emit('open'); dropped.emit('message', READY); await b.ready;
  b.send(Buffer.alloc(FRAME * 20));
  const finishing = b.finish(2000);
  dropped.emit('close'); // Gradium raccroche avant de conclure
  assert.equal((await finishing).complete, false);
  assert.equal(b.state().failed, true);
  // Fermée par nous : ce n'est pas une panne.
  const ours = fakeSocket();
  const c = createGradium('k', fetch, ours.opener).asrLive!('fr');
  ours.emit('open'); ours.emit('message', READY); await c.ready;
  c.close(); ours.emit('close');
  assert.equal(c.state().failed, false);
  // Jamais ouverte : la promesse `ready` est rejetée, conclure ne bloque pas.
  const never = fakeSocket();
  const d = createGradium('k', fetch, never.opener).asrLive!('fr');
  never.emit('error');
  await assert.rejects(d.ready, /asr_failed/);
  assert.equal((await d.finish(2000)).complete, false);
});

function fakeLiveGradium(readyMs = 0) {
  type Session = LiveAsr & {closed: number; failed: boolean; complete: boolean; bytes: number};
  const sessions: Session[] = [];
  const gradium: Gradium = {
    async tts() { return WAV; },
    async asr() { return {text: '', words: []}; },
    asrLive() {
      const s: Session = {
        closed: 0, failed: false, complete: true, bytes: 0,
        ready: new Promise<void>(resolve => setTimeout(resolve, readyMs)),
        send(pcm) { s.bytes += pcm.length; },
        state() { return {text: 'bonjour', quiet: 0.4, failed: s.failed}; },
        async finish() { return {text: 'bonjour', words: [{text: 'bonjour', start: 0, stop: 0.5}], complete: s.complete}; },
        close() { s.closed++; },
      };
      sessions.push(s);
      return s;
    },
  };
  return {gradium, sessions};
}

test('route live : trois sessions au plus, même ouvertes en même temps ; la place revient à la conclusion', async t => {
  const {gradium, sessions} = fakeLiveGradium(40);
  const voice = createVoice({gradium});
  t.after(() => voice.close());
  const {json} = await serve(voice, t);
  const opens = await Promise.all([1, 2, 3, 4].map(() => json('/api/voice/live', {})));
  assert.deepEqual(opens.map(r => r.status).sort(), [200, 200, 200, 429]);
  assert.deepEqual(JSON.parse(opens.find(r => r.status === 429)!.body.toString()), {error: 'too_many_live'});
  assert.equal(sessions.length, 3, 'la quatrième n’a pas ouvert de session chez Gradium');
  const id = JSON.parse(opens.find(r => r.status === 200)!.body.toString()).id;
  const end = await json(`/api/voice/live/${id}/end`, {});
  assert.deepEqual(JSON.parse(end.body.toString()), {text: 'bonjour', words: [{text: 'bonjour', start: 0, stop: 0.5}]});
  assert.equal((await json('/api/voice/live', {})).status, 200);
  assert.equal((await json(`/api/voice/live/${id}/end`, {})).status, 404);
});

test('route live : envoi rendu {text, quiet} ; Gradium en panne ou conclusion incomplète → live_failed, place rendue', async t => {
  const {gradium, sessions} = fakeLiveGradium();
  const voice = createVoice({gradium});
  t.after(() => voice.close());
  const {json, call} = await serve(voice, t);
  const chunk = (id: string) => call('POST', `/api/voice/live/${id}`, {body: Buffer.alloc(FRAME), headers: {origin: ORIGIN, 'content-type': 'application/octet-stream'}});
  const open = async () => JSON.parse((await json('/api/voice/live', {})).body.toString()).id as string;
  const a = await open();
  const sent = await chunk(a);
  assert.deepEqual(JSON.parse(sent.body.toString()), {text: 'bonjour', quiet: 0.4}); // le contrat de la page ne change pas
  assert.equal(sessions[0].bytes, FRAME);
  sessions[0].failed = true;
  const broken = await chunk(a);
  assert.deepEqual([broken.status, JSON.parse(broken.body.toString())], [502, {error: 'live_failed'}]);
  assert.equal(sessions[0].closed, 1);
  assert.equal((await chunk(a)).status, 404);
  const b = await open();
  sessions[1].complete = false;
  const end = await json(`/api/voice/live/${b}/end`, {});
  assert.deepEqual([end.status, JSON.parse(end.body.toString())], [502, {error: 'live_failed'}]);
  // Ni a ni b ne gardent de place : trois nouvelles sessions s'ouvrent.
  for (let i = 0; i < 3; i++) assert.equal((await json('/api/voice/live', {})).status, 200);
});

test('route live : une écoute abandonnée (plus aucun envoi) est fermée vite, et close() ferme celles qui restent', async t => {
  const {gradium, sessions} = fakeLiveGradium();
  const voice = createVoice({gradium});
  const {json, call} = await serve(voice, t);
  const idle = LIVE.idleMs;
  LIVE.idleMs = 400; // marges larges : la suite complète tourne en parallèle et ralentit les requêtes
  t.after(() => { LIVE.idleMs = idle; voice.close(); });
  const id = JSON.parse((await json('/api/voice/live', {})).body.toString()).id;
  await new Promise(resolve => setTimeout(resolve, 100));
  const kept = await call('POST', `/api/voice/live/${id}`, {body: Buffer.alloc(FRAME), headers: {origin: ORIGIN, 'content-type': 'application/octet-stream'}});
  assert.equal(kept.status, 200, 'un envoi repousse la fermeture');
  await new Promise(resolve => setTimeout(resolve, 900));
  assert.equal(sessions[0].closed, 1);
  assert.equal((await json(`/api/voice/live/${id}/end`, {})).status, 404);
  LIVE.idleMs = idle;
  await json('/api/voice/live', {}); await json('/api/voice/live', {});
  voice.close();
  assert.deepEqual(sessions.map(s => s.closed), [1, 1, 1]);
});

function streamGradium(wav: Buffer, {failAfter = Infinity, delayMs = 0} = {}) {
  const calls = {streams: 0};
  const gradium: Gradium = {
    async tts() { throw new Error('la synthèse d’un bloc ne doit pas servir ici'); },
    async asr() { return {text: '', words: []}; },
    async ttsStream() {
      calls.streams++;
      return (async function* () {
        for (let at = 0; at < wav.length; at += 5000) {
          if (at >= failAfter) throw new Error('tts_stream_broken');
          if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
          yield new Uint8Array(wav.subarray(at, at + 5000));
        }
      })();
    },
  };
  return {gradium, calls};
}

test('route say : deux demandes simultanées d’une même phrase neuve ne coûtent qu’une synthèse', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'voix-double-'));
  t.after(() => rm(cacheDir, {recursive: true, force: true}));
  const wav = streamingWav(Buffer.concat([sine(0.3), Buffer.alloc(48000), sine(0.3)]));
  const {gradium, calls} = streamGradium(wav, {delayMs: 2});
  const {json} = await serve(createVoice({gradium, cacheDir, pace: {maxPause: 0.28}}), t);
  const [a, b] = await Promise.all([json('/api/voice/say', {text: 'Deux fois la même.'}), json('/api/voice/say', {text: 'Deux fois la même.'})]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  assert.equal(calls.streams, 1);
  assert.deepEqual(a.body.subarray(44), b.body.subarray(44));
});

test('route say : Gradium qui casse en plein flux coupe la réponse (la page le voit) et rien n’est gardé ; cassé avant le son, erreur JSON', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'voix-casse-'));
  t.after(() => rm(cacheDir, {recursive: true, force: true}));
  const wav = streamingWav(Buffer.concat([sine(0.5), sine(0.5)]));
  const {gradium, calls} = streamGradium(wav, {failAfter: 20_000, delayMs: 5}); // un peu de délai, comme Gradium : les premiers octets partent
  const logs: string[] = [];
  const server = createServer((req, res) => { voice.handleRequest(req, res); });
  const voice = createVoice({gradium, cacheDir, log: message => logs.push(message)});
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = (server.address() as AddressInfo).port;
  const say = (text: string) => new Promise<{status: number; headers: Record<string, any>; complete: boolean; body: Buffer}>((resolve, reject) => {
    const req = request({host: '127.0.0.1', port, method: 'POST', path: '/api/voice/say', headers: {host: 'localhost:3000', origin: ORIGIN, 'content-type': 'application/json'}}, res => {
      const chunks: Buffer[] = [];
      res.on('data', c => chunks.push(c));
      res.on('error', () => {}); // réponse coupée : attendu
      res.on('close', () => resolve({status: res.statusCode || 0, headers: res.headers, complete: res.complete, body: Buffer.concat(chunks)}));
    });
    req.on('error', reject);
    req.end(JSON.stringify({text}));
  });
  const cut = await say('Une phrase qui casse.');
  assert.equal(cut.headers['x-voice-stream'], '1');
  assert.equal(cut.complete, false, 'la page voit une réponse inachevée, pas un son complet');
  assert.ok(cut.body.length > 44);
  assert.deepEqual(await readdir(cacheDir), [], 'aucun fichier tronqué en cache');
  assert.ok(logs.some(l => l.includes('interrompue')));
  // Redemandée : nouvelle synthèse (rien de tronqué n'est resservi).
  await say('Une phrase qui casse.');
  assert.equal(calls.streams, 2);
  // Cassé avant le premier son : erreur JSON ordinaire, sans en-tête de flux.
  const early = streamGradium(wav, {failAfter: 0});
  const {json} = await serve(createVoice({gradium: early.gradium, cacheDir}), t);
  const failed = await json('/api/voice/say', {text: 'Muette.'});
  assert.deepEqual([failed.status, JSON.parse(failed.body.toString())], [502, {error: 'upstream_failed'}]);
  assert.equal(failed.headers['x-voice-stream'], undefined);
});

test('ttsStream : une lecture arrêtée en route rend la connexion à Gradium', async () => {
  let signal: AbortSignal | undefined;
  const fetcher = (async (_url: any, init: any) => {
    signal = init.signal;
    return new Response(new ReadableStream({pull(controller) { controller.enqueue(new Uint8Array(1000)); }}));
  }) as typeof fetch;
  const stream = await createGradium('k', fetcher).ttsStream!('Salut', 'v');
  for await (const chunk of stream) { assert.equal(chunk.length, 1000); break; }
  assert.equal(signal?.aborted, true);
  await assert.rejects(createGradium('k', (async () => new Response('', {status: 500})) as typeof fetch).ttsStream!('a', 'v'), /tts_failed/);
});

test('transcription : « mac menor » redevient MC Menor JP', async () => {
  const {fixHeard} = await import('../src/voice/gradium.ts');
  assert.equal(fixHeard('une playlist qui part de mac menor'), 'une playlist qui part de MC Menor JP');
  assert.equal(fixHeard('mais que menor jp, tu connais'), 'MC Menor JP, tu connais');
  assert.equal(fixHeard('Mac Miller, tu connais'), 'Mac Miller, tu connais');
});

test('voix « maison » inconnue de la clé Gradium du poste : la voix d’origine la remplace, et on n’y revient pas', async t => {
  // Le pitch se joue sur un autre Mac : GRADIUM_VOICE_ID désigne une voix clonée qui n'existe que dans le compte d'Ethan.
  const tried: string[] = [];
  const gradium: Gradium = {
    async tts(_text, voiceId) { tried.push(voiceId); if (voiceId === 'n6qqLsKXtw4XbktZ') throw new Error('tts_failed'); return WAV; },
    async asr() { return {text: '', words: []}; },
  };
  const {json} = await serve(createVoice({gradium, customVoiceId: 'n6qqLsKXtw4XbktZ'}), t);
  const first = await json('/api/voice/say', {text: 'Gina García est une chanteuse brésilienne.'});
  assert.equal(first.status, 200); assert.equal(first.headers['content-type'], 'audio/wav');
  assert.deepEqual(tried, ['n6qqLsKXtw4XbktZ', VOICES.clemence]);
  // La phrase suivante part droit à la voix d'origine.
  assert.equal((await json('/api/voice/say', {text: 'Deuxième phrase.'})).status, 200);
  assert.deepEqual(tried.slice(2), [VOICES.clemence]);
});

test('voix « maison » : si la voix d’origine échoue aussi (Gradium en panne), l’erreur remonte et rien n’est retenu', async t => {
  let down = true; const tried: string[] = [];
  const gradium: Gradium = {
    async tts(_text, voiceId) { tried.push(voiceId); if (down) throw new Error('tts_failed'); return WAV; },
    async asr() { return {text: '', words: []}; },
  };
  const {json} = await serve(createVoice({gradium, customVoiceId: 'n6qqLsKXtw4XbktZ'}), t);
  assert.ok((await json('/api/voice/say', {text: 'Bonjour.'})).status >= 500);
  down = false;
  assert.equal((await json('/api/voice/say', {text: 'Bonjour.'})).status, 200);
  assert.equal(tried.at(-1), 'n6qqLsKXtw4XbktZ', 'la voix « maison » est réessayée, elle n’était pas en cause');
});

test('port du serveur : la voix n’accepte que l’adresse de son propre serveur (3001 pour la vraie appli à côté de la démo)', async t => {
  const {gradium} = fakeGradium();
  const {call} = await serve(createVoice({gradium, port: 3001}), t);
  const say = (host: string, origin: string) => call('POST', '/api/voice/say', {body: JSON.stringify({text: 'Bonjour.'}), headers: {host, origin, 'content-type': 'application/json'}});
  assert.equal((await say('localhost:3001', 'http://localhost:3001')).status, 200);
  assert.equal((await call('GET', '/api/voice/status', {headers: {host: 'localhost:3001'}})).status, 200);
  // L'adresse de l'autre serveur, ou une page d'ailleurs, est refusée.
  assert.equal((await say('localhost:3000', 'http://localhost:3000')).status, 403);
  assert.equal((await say('localhost:3001', 'http://localhost:3000')).status, 403);
  assert.equal((await say('localhost:3001', 'http://exemple.test')).status, 403);
  // Sans port donné : 3000, comme avant.
  const usual = await serve(createVoice({gradium}), t);
  assert.equal((await usual.call('GET', '/api/voice/status')).status, 200);
  assert.equal((await usual.call('GET', '/api/voice/status', {headers: {host: 'localhost:3001'}})).status, 403);
});

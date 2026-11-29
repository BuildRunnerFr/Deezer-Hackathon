// Routes du lot fredonnement, sans réseau : ACRCloud, mélodie, transcription, Deezer et Claude sont des faux injectés,
// et serve() est appelé directement avec une fausse requête et une fausse réponse.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtempSync, mkdirSync, rmSync, readdirSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHumServe, isSpeech, isInstruction, mergeCandidates, preferReference, workKey, type HumDeps} from '../src/hum/routes.ts';
import {parseHints} from '../src/hum/refine.ts';
import {decodeWav, encodeWav} from '../src/hum/wav.ts';
import {createDeezer, DEEZER_MEMO_MS, transcribe, parseAsrNdjson, type Candidate, type Deezer, type TrackInfo} from '../src/hum/contracts.ts';

const MENINA = 3045191821;
const TRACKS: Record<number, TrackInfo> = {
  [MENINA]: {trackId: MENINA, title: 'Menina de Vermelho', artist: 'MC Menor JP', artistId: 1, cover: 'c1', releaseDate: '2024-03-01', genres: ['Rap/Hip Hop']},
  7: {trackId: 7, title: 'Vieux Tube', artist: 'Quelqu’un', artistId: 2, cover: 'c2', releaseDate: '2009-05-01', genres: ['Pop']},
};
function fakeDeezer(calls: string[] = []): Deezer {
  return {
    async track(id) {calls.push(`track:${id}`); return TRACKS[id] || null;},
    async trackDetails(id) {calls.push(`details:${id}`); return TRACKS[id] || null;},
    async search(q) {calls.push(`search:${q}`); return [];},
    async related() {return [];},
    async searchArtist() {return [];},
    async artistTop() {return [];},
  };
}

function fakeRoot(t: any) {
  const repo = mkdtempSync(join(tmpdir(), 'hum-'));
  mkdirSync(join(repo, 'track1'));
  t.after(() => rmSync(repo, {recursive: true, force: true}));
  return {repo, root: join(repo, 'track1')};
}

const wav = (seed = 0) => encodeWav(Float32Array.from({length: 8000}, (_, i) => Math.sin((i + seed) / 10) * 0.5), 8000);

async function multipart(fields: Record<string, string | Buffer>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string') form.append(k, v);
    else form.append(k, new Blob([new Uint8Array(v)], {type: 'audio/wav'}), 'hum.wav');
  }
  const r = new Request('http://localhost/', {method: 'POST', body: form});
  return {body: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type')!};
}

async function call(serve: ReturnType<typeof createHumServe>, root: string, path: string, body: Buffer, headers: Record<string, string>, method = 'POST') {
  const req = Object.assign(Readable.from([body]), {method, headers}) as any;
  let status = 200, text = ''; const resHeaders: Record<string, string> = {};
  const res = {set statusCode(s: number) {status = s;}, get statusCode() {return status;}, setHeader(k: string, v: string) {resHeaders[k.toLowerCase()] = v;}, end(b?: string) {text = b || '';}} as any;
  const handled = await serve({path, url: new URL('http://localhost:3000' + path), req, res, root});
  return {handled, status, type: resHeaders['content-type'] || '', json: text ? JSON.parse(text) : null};
}

const deps = (over: Partial<HumDeps> = {}): Partial<HumDeps> => ({
  identifyWithAcr: async () => [], identifyWithMelody: async () => [], identifyWithHum2song: async () => [], transcribe: async (_w, demo) => demo ? decodeURIComponent(demo) : '',
  deezer: fakeDeezer(), env: {}, now: () => new Date('2026-11-28'), ...over,
});
const cand = (trackId: number, confidence: number, source: Candidate['source'], extra: Partial<Candidate> = {}): Candidate => ({trackId, title: '', artist: '', confidence, source, ...extra});

test('WAV PCM 16 bits : aller-retour en Float32 mono', () => {
  const pcm = decodeWav(wav());
  assert.equal(pcm.sampleRate, 8000); assert.equal(pcm.samples.length, 8000);
  assert.ok(Math.abs(pcm.samples[100] - Math.sin(10) * 0.5) < 1e-3);
  assert.throws(() => decodeWav(Buffer.from('pas un wav')), /invalid_wav/);
});

test('ce qui ne concerne pas /api/hum est laissé aux autres lots', async t => {
  const {root} = fakeRoot(t);
  assert.equal((await call(createHumServe(deps()), root, '/api/autre', Buffer.alloc(0), {})).handled, false);
});

test('fusion : sans doublons, accord des deux sources renforcé, seulement des identifiants Deezer, complétés', async t => {
  const {root} = fakeRoot(t);
  const calls: string[] = [];
  const serve = createHumServe(deps({
    deezer: fakeDeezer(calls),
    identifyWithAcr: async () => [cand(MENINA, 0.6, 'acr'), cand(0, 0.99, 'acr', {title: 'pas Deezer'}), cand(Number.NaN, 0.9, 'acr'), cand(1.5, 0.9, 'acr')],
    identifyWithMelody: async () => [cand(MENINA, 0.5, 'local', {title: 'Menina de Vermelho', artist: 'MC Menor JP'}), cand(999, 0.3, 'local', {title: 'Inconnu chez Deezer'})],
    env: {HUM_DEMO: '1'}, // ACR et local ne se combinent qu'en mode démo (ou ACR indisponible)
  }));
  const {body, type} = await multipart({audio: wav()});
  const r = await call(serve, root, '/api/hum', body, {'content-type': type});
  assert.equal(r.status, 200);
  assert.equal(r.json.kind, 'hum');
  assert.deepEqual(r.json.candidates.map((c: Candidate) => c.trackId), [MENINA]); // 0, NaN, 1.5 filtrés ; 999 inconnu de Deezer retiré
  assert.equal(r.json.candidates[0].confidence, 0.8); // 1 − 0,4 × 0,5
  assert.equal(r.json.candidates[0].artistId, 1); assert.equal(r.json.candidates[0].cover, 'c1');
  assert.equal(r.json.found, true);
  assert.deepEqual(mergeCandidates([[cand(5, 0.4, 'acr')], [cand(5, 0.9, 'acr')]])[0].confidence, 0.9); // même source : le maximum
});

test('ACRCloud en panne : la mélodie locale propose ses titres, sans jamais dire « trouvé »', async t => {
  const {root} = fakeRoot(t);
  for (const conf of [0.74, 0.965]) {
    const serve = createHumServe(deps({identifyWithAcr: async () => {throw new Error('acr down');}, identifyWithMelody: async () => [cand(MENINA, conf, 'local')]}));
    const {body, type} = await multipart({audio: wav(conf * 100)});
    const r = await call(serve, root, '/api/hum', body, {'content-type': type});
    assert.equal(r.status, 200); assert.equal(r.json.found, false); assert.equal(r.json.candidates[0].title, 'Menina de Vermelho');
  }
  const empty = await multipart({audio: wav(3)});
  const none = await call(createHumServe(deps()), root, '/api/hum', empty.body, {'content-type': empty.type});
  assert.deepEqual(none.json, {kind: 'hum', engine: 'acr', candidates: [], found: false});
});

test('bascule : la reconnaissance musicale d’abord ; une consigne n’est une précision que si rien n’est sûr', async t => {
  const {root} = fakeRoot(t);
  const consigne = {'x-demo-transcript': encodeURIComponent('plutôt un funk brésilien récent')};
  const {body, type} = await multipart({audio: wav()});
  // Rien de sûr + consigne → précision.
  const weak = createHumServe(deps({identifyWithAcr: async () => [cand(MENINA, 0.3, 'acr')]}));
  const speech = await call(weak, root, '/api/hum', body, {'content-type': type, ...consigne});
  assert.deepEqual({...speech.json, candidates: speech.json.candidates.map((c: Candidate) => c.trackId)},
    {kind: 'speech', engine: 'acr', transcript: 'plutôt un funk brésilien récent', candidates: [MENINA], found: false}); // les pistes restent proposées
  // Candidat sûr : c'est un chant, même avec des mots ; la transcription est gardée dans lyrics.
  const sure = createHumServe(deps({identifyWithAcr: async () => [cand(MENINA, 0.9, 'acr')]}));
  const sung = await call(sure, root, '/api/hum', body, {'content-type': type, 'x-demo-transcript': encodeURIComponent('menina de vermelho frase de teste')});
  assert.equal(sung.json.kind, 'hum'); assert.equal(sung.json.found, true); assert.equal(sung.json.lyrics, 'menina de vermelho frase de teste');
  const hum = await call(sure, root, '/api/hum', body, {'content-type': type, 'x-demo-transcript': 'la la lalala hmm tadada'});
  assert.equal(hum.json.kind, 'hum'); assert.equal(hum.json.lyrics, undefined);
  assert.equal(isSpeech(''), false); assert.equal(isSpeech('na na na'), false); assert.equal(isSpeech('non plutôt samba'), true);
  assert.equal(isInstruction('c’était une chanson des années 2000'), true);
  assert.equal(isInstruction('menina de vermelho frase de teste'), false);
});

test('paroles chantées sans candidat sûr : refine avec les paroles (sans clé, recherche Deezer libre)', async t => {
  const {root} = fakeRoot(t);
  const calls: string[] = [];
  const deezer: Deezer = {...fakeDeezer(calls), async search(q) {calls.push(`search:${q}`); return q.startsWith('menina de vermelho') ? [TRACKS[MENINA]] : [];}};
  const serve = createHumServe(deps({deezer, identifyWithAcr: async () => [cand(7, 0.4, 'acr', {title: 'Vieux Tube', artist: 'Quelqu’un'})]}));
  const {body, type} = await multipart({audio: wav(31)});
  const r = await call(serve, root, '/api/hum', body, {'content-type': type, 'x-demo-transcript': encodeURIComponent('Menina de vermelho, frase de teste')});
  assert.equal(r.json.kind, 'hum'); assert.equal(r.json.lyrics, 'Menina de vermelho, frase de teste');
  assert.equal(r.json.candidates[0].trackId, MENINA);
  assert.match(r.json.why, /paroles/);
  assert.ok(calls.includes('search:menina de vermelho frase de teste'));
  // /api/hum/refine accepte aussi lyrics seules.
  const rr = await call(serve, root, '/api/hum/refine', Buffer.from(JSON.stringify({lyrics: 'menina de vermelho', candidates: []})), {'content-type': 'application/json'});
  assert.equal(rr.json.kind, 'refine'); assert.equal(rr.json.candidates[0].trackId, MENINA); assert.equal(rr.json.lyrics, 'menina de vermelho');
});

test('précision sans clé : reclassement déterministe (récent, funk brésilien) parmi des titres Deezer', async t => {
  const {root} = fakeRoot(t);
  const calls: string[] = [];
  const serve = createHumServe(deps({deezer: fakeDeezer(calls)}));
  const payload = {text: 'plutôt un funk brésilien récent', candidates: [cand(7, 0.5, 'local', {title: 'Vieux Tube', artist: 'Quelqu’un'}), cand(MENINA, 0.4, 'acr'), {trackId: 'x'}]};
  const r = await call(serve, root, '/api/hum/refine', Buffer.from(JSON.stringify(payload)), {'content-type': 'application/json'});
  assert.equal(r.status, 200);
  assert.equal(r.json.kind, 'refine'); assert.equal(r.json.engine, 'rules');
  assert.equal(r.json.transcript, 'plutôt un funk brésilien récent');
  assert.deepEqual(r.json.candidates.map((c: Candidate) => c.trackId), [MENINA, 7]);
  assert.match(r.json.why, /2024/); assert.match(r.json.candidates[0].why, /récent/);
  assert.ok(calls.includes('search:funk brasileiro'));
  assert.deepEqual(parseHints('un son des années 90 avec une voix de femme').years.slice(0, 2), [1990, 1991]);
});

test('cache : réponse enregistrée, puis servie en mode démo sans rappeler ACRCloud', async t => {
  const {repo, root} = fakeRoot(t);
  let acrCalls = 0;
  const acr = async () => {acrCalls++; return [cand(MENINA, 0.9, 'acr')];};
  const {body, type} = await multipart({audio: wav(42)});
  const first = await call(createHumServe(deps({identifyWithAcr: acr})), root, '/api/hum', body, {'content-type': type});
  assert.equal(readdirSync(join(repo, 'data', 'hum', 'cache')).filter(f => f.endsWith('.json')).length, 1);
  const demo = createHumServe(deps({identifyWithAcr: acr, env: {HUM_DEMO: '1'}}));
  const second = await call(demo, root, '/api/hum', body, {'content-type': type});
  assert.equal(acrCalls, 1);
  assert.deepEqual(second.json, first.json);
});

test('erreurs : 400 en JSON pour un multipart invalide, un audio manquant ou pas en WAV ; 405 hors POST', async t => {
  const {root} = fakeRoot(t);
  const serve = createHumServe(deps());
  const plain = await call(serve, root, '/api/hum', Buffer.from('bonjour'), {'content-type': 'text/plain'});
  assert.equal(plain.status, 400); assert.match(plain.type, /json/); assert.deepEqual(plain.json, {error: 'invalid_multipart'});
  const broken = await call(serve, root, '/api/hum', Buffer.from('--x\r\nnimporte quoi'), {'content-type': 'multipart/form-data; boundary=x'});
  assert.equal(broken.status, 400);
  const noAudio = await multipart({autre: 'champ'});
  assert.deepEqual((await call(serve, root, '/api/hum', noAudio.body, {'content-type': noAudio.type})).json, {error: 'missing_audio'});
  const notWav = await multipart({audio: Buffer.from('ID3 pas un wav')});
  assert.deepEqual((await call(serve, root, '/api/hum', notWav.body, {'content-type': notWav.type})).json, {error: 'invalid_wav'});
  const badJson = await call(serve, root, '/api/hum/refine', Buffer.from('{oops'), {'content-type': 'application/json'});
  assert.equal(badJson.status, 400);
  const empty = await call(serve, root, '/api/hum/refine', Buffer.from('{"text":"","candidates":[]}'), {'content-type': 'application/json'});
  assert.deepEqual(empty.json, {error: 'empty_transcript'});
  assert.equal((await call(serve, root, '/api/hum', Buffer.alloc(0), {}, 'GET')).status, 405);
});

test('versions d’une même œuvre : on garde l’original (local, puis rank Deezer, puis sans suffixe), avec la meilleure confiance', async t => {
  const {root} = fakeRoot(t);
  const EPIC = 3066744871;
  const versions: Record<number, TrackInfo> = {
    [MENINA]: {...TRACKS[MENINA], rank: 769814},
    [EPIC]: {trackId: EPIC, title: 'Menina de Vermelho - Epic Intro', artist: 'mbmb.music', artistId: 9, cover: 'c9', rank: 120000},
  };
  const deezer: Deezer = {...fakeDeezer(), async track(id) {return versions[id] || null;}};
  const acrEpic = cand(EPIC, 1, 'acr', {title: 'Menina de Vermelho - Epic Intro', artist: 'mbmb.music'});
  // ACRCloud seul : 100 % sur la version « Epic Intro » → l'original (plus grand rank) l'emporte, avec 100 %.
  const acrOnly = createHumServe(deps({deezer, identifyWithAcr: async () => [acrEpic, cand(MENINA, 0.6, 'acr', {title: 'Menina de Vermelho', artist: 'MC Menor JP'})]}));
  const a = await multipart({audio: wav(7)});
  const r1 = await call(acrOnly, root, '/api/hum', a.body, {'content-type': a.type});
  assert.deepEqual(r1.json.candidates.map((c: Candidate) => [c.trackId, c.confidence]), [[MENINA, 1]]);
  // Le moteur local a trouvé Menina : elle passe devant, même avec un rank plus faible.
  const lowRank: Deezer = {...deezer, async track(id) {return id === MENINA ? {...versions[MENINA], rank: 1} : versions[id] || null;}};
  const withLocal = createHumServe(deps({deezer: lowRank, env: {HUM_DEMO: '1'}, identifyWithAcr: async () => [acrEpic], identifyWithMelody: async () => [cand(MENINA, 0.5, 'local', {title: 'Menina de Vermelho', artist: 'MC Menor JP'})]}));
  const b = await multipart({audio: wav(8)});
  const r2 = await call(withLocal, root, '/api/hum', b.body, {'content-type': b.type});
  assert.deepEqual(r2.json.candidates.map((c: Candidate) => [c.trackId, c.source, c.confidence]), [[MENINA, 'local', 1]]);
  assert.equal(workKey('Menína de Vermelho (Sped Up) - HUGEL Version'), 'menina de vermelho');
});

test('essais : chaque WAV reçu est gardé avec sa réponse dans data/hum/essais, sauf si HUM_SAVE=0', async t => {
  const {repo, root} = fakeRoot(t);
  const dir = join(repo, 'data', 'hum', 'essais');
  const now = () => new Date(2026, 10, 28, 21, 5, 9);
  const serve = createHumServe(deps({now, identifyWithAcr: async () => [cand(MENINA, 0.9, 'acr')]}));
  const audio = wav(11);
  const a = await multipart({audio});
  const r = await call(serve, root, '/api/hum', a.body, {'content-type': a.type});
  const b = await multipart({audio, candidates: '[]'});
  await call(serve, root, '/api/hum/refine', b.body, {'content-type': b.type, 'x-demo-transcript': 'plutot une samba'});
  await call(serve, root, '/api/hum/refine', Buffer.from('{"text":"samba","candidates":[]}'), {'content-type': 'application/json'}); // pas de WAV : rien
  assert.deepEqual(readdirSync(dir).sort(), ['recu-20261128-210509-2.json', 'recu-20261128-210509-2.wav', 'recu-20261128-210509.json', 'recu-20261128-210509.wav']);
  assert.deepEqual(readFileSync(join(dir, 'recu-20261128-210509.wav')), audio);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'recu-20261128-210509.json'), 'utf8')), r.json);
  rmSync(dir, {recursive: true});
  const off = createHumServe(deps({now, env: {HUM_SAVE: '0'}}));
  const c = await multipart({audio});
  await call(off, root, '/api/hum', c.body, {'content-type': c.type});
  assert.throws(() => readdirSync(dir));
});

test('preview : URL d’extrait fraîche dans chaque réponse, jamais écrite dans le cache, reprise chez Deezer en mode démo', async t => {
  const {repo, root} = fakeRoot(t);
  let n = 0;
  const deezer: Deezer = {...fakeDeezer(), async track(id) {return TRACKS[id] ? {...TRACKS[id], preview: `https://cdnt-preview.dzcdn.net/extrait-${id}-${++n}.mp3`} : null;}};
  const acr = async () => [cand(MENINA, 0.9, 'acr', {title: 'Menina de Vermelho', artist: 'MC Menor JP', artistId: 1, cover: 'c1'})];
  const a = await multipart({audio: wav(21)});
  const live = await call(createHumServe(deps({deezer, identifyWithAcr: acr, env: {HUM_SAVE: '0'}})), root, '/api/hum', a.body, {'content-type': a.type});
  const first = live.json.candidates[0].preview;
  assert.match(first, /^https:\/\/cdnt-preview\.dzcdn\.net\/extrait-3045191821-\d+\.mp3$/);
  const dir = join(repo, 'data', 'hum', 'cache');
  const stored = readdirSync(dir).map(f => readFileSync(join(dir, f), 'utf8'));
  assert.ok(stored.length === 1 && !stored[0].includes('preview'));
  const demo = await call(createHumServe(deps({deezer, identifyWithAcr: async () => {throw new Error('pas appelé');}, env: {HUM_DEMO: '1', HUM_SAVE: '0'}})), root, '/api/hum', a.body, {'content-type': a.type});
  assert.ok(demo.json.candidates[0].preview && demo.json.candidates[0].preview !== first); // URL refaite
  const refined = await call(createHumServe(deps({deezer, env: {HUM_SAVE: '0'}})), root, '/api/hum/refine', Buffer.from(JSON.stringify({text: 'récent', candidates: [cand(MENINA, 0.5, 'acr')]})), {'content-type': 'application/json'});
  assert.match(refined.json.candidates[0].preview, /dzcdn\.net/);
  // Mémo du client Deezer : 10 min au plus, avant l'expiration des URL (~15 min).
  let clock = 0, gets = 0;
  const client = createDeezer(async () => ({id: 1, title: 't', artist: {id: 2, name: 'a'}, preview: `https://cdnt-preview.dzcdn.net/${++gets}.mp3`}), () => clock);
  assert.equal((await client.track(1))?.preview, 'https://cdnt-preview.dzcdn.net/1.mp3');
  clock = DEEZER_MEMO_MS - 1; assert.equal((await client.track(1))?.preview, 'https://cdnt-preview.dzcdn.net/1.mp3');
  clock = DEEZER_MEMO_MS; assert.equal((await client.track(1))?.preview, 'https://cdnt-preview.dzcdn.net/2.mp3');
});

test('version de référence : une reprise peu écoutée est remplacée par l’original (Papaoutai, Stromae), avec garde-fous', async t => {
  const {root} = fakeRoot(t);
  const STROMAE = 69879250, COVER = 900001; // 69879250 = « Papaoutai » de Stromae chez Deezer (vérifié le 28 nov.)
  const catalog: Record<number, TrackInfo> = {
    [COVER]: {trackId: COVER, title: 'Papaoutai', artist: 'Popin Seal', artistId: 50, cover: 'pc', rank: 20_000, isrc: 'XX0000000001'},
    [STROMAE]: {trackId: STROMAE, title: 'Papaoutai', artist: 'Stromae', artistId: 5, cover: 'sc', preview: 'https://cdnt-preview.dzcdn.net/papaoutai.mp3', rank: 861_563},
    3837950551: {trackId: 3837950551, title: 'Papaoutai (Afro Soul)', artist: 'mikeeysmind', rank: 990_000},
    1878414337: {trackId: 1878414337, title: 'Papaoutai', artist: 'The Lullabeats', rank: 571_828},
    801: {trackId: 801, title: 'Hello', artist: 'Petit Groupe', rank: 200_000},
    802: {trackId: 802, title: 'Hello', artist: 'Adele', rank: 900_000},
  };
  const searches: string[] = [];
  const deezer: Deezer = {
    ...fakeDeezer(),
    async track(id) {return catalog[id] || null;},
    async search(q) {searches.push(q); const k = workKey(q.replace(/^track:"(.*)"$/, '$1')); return Object.values(catalog).filter(x => workKey(x.title) === k);},
  };
  const cover = cand(COVER, 0.9, 'acr', {title: 'Papaoutai', artist: 'Popin Seal', artistId: 50, cover: 'pc'});
  const serve = createHumServe(deps({deezer, identifyWithAcr: async () => [cover], env: {HUM_SAVE: '0'}}));
  const {body, type} = await multipart({audio: wav(41)});
  const r = await call(serve, root, '/api/hum', body, {'content-type': type});
  const top = r.json.candidates[0];
  assert.deepEqual([top.trackId, top.artist, top.artistId, top.cover, top.originalOf, top.confidence], [STROMAE, 'Stromae', 5, 'sc', COVER, 0.9]);
  assert.ok(searches.includes('track:"papaoutai"') && searches.includes('papaoutai'));
  // Garde-fous : ISRC confirmé, moteur local, artiste déjà le plus écouté, titre générique sans écart énorme.
  assert.equal((await preferReference([{...cover, isrc: 'xx0000000001'}], deezer))[0].trackId, COVER);
  assert.equal((await preferReference([{...cover, source: 'local'}], deezer))[0].trackId, COVER);
  assert.equal((await preferReference([cand(STROMAE, 0.8, 'acr', {title: 'Papaoutai', artist: 'Stromae'})], deezer))[0].originalOf, undefined);
  assert.equal((await preferReference([cand(801, 0.8, 'acr', {title: 'Hello', artist: 'Petit Groupe'})], deezer))[0].trackId, 801);
  // Écart trop faible (Lullabeats 571 828 contre Stromae 861 563) : on ne touche pas.
  assert.equal((await preferReference([cand(1878414337, 0.8, 'acr', {title: 'Papaoutai', artist: 'The Lullabeats'})], deezer))[0].trackId, 1878414337);
});

test('client Deezer : au moins 120 ms entre deux appels', async () => {
  const at: number[] = [];
  const client = createDeezer(async () => {at.push(Date.now()); return {data: []};});
  await Promise.all([client.search('a'), client.search('b'), client.search('c')]);
  assert.ok(at[1] - at[0] >= 90 && at[2] - at[1] >= 90, String(at)); // marge large : l'horloge de Windows est moins précise (109 ms mesurés pour 120 demandés)
});

test('transcription : en-tête démo, puis client Gradium du lot voix, puis REST Gradium (NDJSON), sinon chaîne vide', async () => {
  const audio = wav(51);
  const ndjson = '{"type":"text","text":"c\'était plutôt","start_s":0.1,"stream_id":0}\n{"type":"end_text","stop_s":0.9,"stream_id":0}\n{"type":"text","text":"du funk brésilien","start_s":1,"stream_id":0}\n';
  const seen: {url: string; headers: any; size: number}[] = [];
  const fakeFetch = (async (url: string, init: any) => {seen.push({url, headers: init.headers, size: init.body.length}); return new Response(ndjson, {status: 200});}) as unknown as typeof fetch;
  assert.equal(await transcribe(audio, encodeURIComponent('plutôt samba'), {env: {}}), 'plutôt samba');
  assert.equal(await transcribe(audio, undefined, {env: {}, fetch: fakeFetch}), ''); // pas de clé : rien
  assert.equal(seen.length, 0);
  // 1. le lot voix, s'il exporte createGradium
  const fromVoice = await transcribe(audio, undefined, {env: {GRADIUM_API_KEY: 'k'}, fetch: fakeFetch, loadVoice: async () => ({createGradium: () => ({asr: async () => ({text: ' via le lot voix '})})})});
  assert.equal(fromVoice, 'via le lot voix');
  // 2. lot voix absent ou en panne → REST direct
  for (const loadVoice of [async () => null, async () => ({createGradium: () => ({asr: async () => {throw new Error('down');}})})]) {
    assert.equal(await transcribe(audio, undefined, {env: {GRADIUM_API_KEY: 'k'}, fetch: fakeFetch, loadVoice}), 'c\'était plutôt du funk brésilien');
  }
  assert.equal(seen[0].url, 'https://api.gradium.ai/api/speech/asr?json_config=' + encodeURIComponent('{"language":"fr"}'));
  assert.deepEqual(seen[0].headers, {'x-api-key': 'k', 'Content-Type': 'audio/wav'}); assert.equal(seen[0].size, audio.length);
  // 3. Gradium en erreur → ''
  const failing = (async () => new Response('error from server 1008', {status: 500})) as unknown as typeof fetch;
  assert.equal(await transcribe(audio, undefined, {env: {GRADIUM_API_KEY: 'k'}, fetch: failing, loadVoice: async () => null}), '');
  assert.throws(() => parseAsrNdjson('{"type":"text","text":"a"}\n{"type":"error","message":"x"}'), /asr_error/);
});

// Faux Gemini : répond à chaque appel par le JSON suivant de la liste ; garde les corps reçus.
function fakeGemini(replies: (unknown | number)[], seen: {url: string; headers: any; body: any}[] = []) {
  return (async (url: string, init: any) => {
    seen.push({url, headers: init.headers, body: JSON.parse(init.body)});
    const next = replies.shift();
    if (typeof next === 'number') return new Response('saturé', {status: next});
    return new Response(JSON.stringify({candidates: [{content: {role: 'model', parts: [{text: JSON.stringify(next)}]}}]}), {status: 200});
  }) as unknown as typeof fetch;
}

test('précision avec Gemini : aucun candidat ne correspond → 2 appels (recherches Deezer puis top 3), identifiants inventés écartés, 503 → modèle suivant', async t => {
  const {root} = fakeRoot(t);
  const seen: {url: string; headers: any; body: any}[] = [];
  const searches: string[] = [];
  const deezer: Deezer = {...fakeDeezer(), async search(q) {searches.push(q); return q.includes('Menina') ? [TRACKS[MENINA]] : [];}};
  const gemini = fakeGemini([
    503, // premier modèle saturé
    {queries: ['artist:"MC Menor JP" track:"Menina de Vermelho"', 'funk brasileiro 2024']},
    {top: [{trackId: 123456, confidence: 0.99, why: 'inventé'}, {trackId: MENINA, confidence: 0.9, why: 'Sorti en 2024, MC Menor JP, funk brésilien.'}]},
  ], seen);
  const serve = createHumServe(deps({deezer, fetch: gemini, env: {GEMINI_API_KEY: 'cle-de-test', GEMINI_MODELS: 'modele-sature, gemini-3.5-flash-lite', HUM_SAVE: '0'}}));
  const payload = {text: 'plutôt un funk brésilien récent', candidates: [cand(7, 0.5, 'local', {title: 'Vieux Tube', artist: 'Quelqu’un'})]};
  const r = await call(serve, root, '/api/hum/refine', Buffer.from(JSON.stringify(payload)), {'content-type': 'application/json'});
  assert.equal(r.status, 200); assert.equal(r.json.engine, 'gemini');
  assert.deepEqual(r.json.candidates.map((c: Candidate) => c.trackId), [MENINA]);
  // Titre jamais entendu par la mélodie : plafonné sous le seuil, jamais « trouvé ».
  assert.equal(r.json.found, false); assert.equal(r.json.candidates[0].confidence, 0.6); assert.match(r.json.why, /2024/);
  assert.equal(seen.length, 3);
  assert.match(seen[0].url, /models\/modele-sature:generateContent$/); assert.match(seen[1].url, /models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(seen[1].headers['x-goog-api-key'], 'cle-de-test');
  assert.match(seen[1].body.contents[0].parts[0].text, /Vieux Tube/);
  assert.equal(seen[2].body.contents.length, 3); // question, réponse du modèle, résultats
  assert.deepEqual(searches.slice(0, 2), ['artist:"MC Menor JP" track:"Menina de Vermelho"', 'funk brasileiro 2024']); // puis la version de référence
});

test('paroles avec Gemini : les paroles partent dans le premier appel', async t => {
  const {root} = fakeRoot(t);
  const seen: {url: string; headers: any; body: any}[] = [];
  const deezer: Deezer = {...fakeDeezer(), async search() {return [TRACKS[MENINA]];}};
  const gemini = fakeGemini([{queries: ['menina de vermelho']}, {top: [{trackId: MENINA, confidence: 0.8, why: 'Les paroles donnent le titre.'}]}], seen);
  const serve = createHumServe(deps({deezer, fetch: gemini, env: {GEMINI_API_KEY: 'k', HUM_SAVE: '0'}, identifyWithAcr: async () => [cand(7, 0.3, 'acr', {title: 'Vieux Tube', artist: 'Quelqu’un'})]}));
  const {body, type} = await multipart({audio: wav(32)});
  const r = await call(serve, root, '/api/hum', body, {'content-type': type, 'x-demo-transcript': encodeURIComponent('menina de vermelho frase de teste')});
  assert.match(seen[0].body.contents[0].parts[0].text, /"paroles":"menina de vermelho frase de teste"/);
  assert.match(seen[0].url, /gemini-3\.5-flash-lite/);
  assert.equal(r.json.kind, 'hum'); assert.equal(r.json.found, false); assert.equal(r.json.candidates[0].trackId, MENINA);
});

test('Gemini en panne ou trop lent (4 s) : repli sur le reclassement simple', async t => {
  const {root} = fakeRoot(t);
  const payload = Buffer.from(JSON.stringify({text: 'récent', candidates: [cand(MENINA, 0.5, 'acr')]}));
  const down = createHumServe(deps({fetch: fakeGemini([500, 503]), env: {GEMINI_API_KEY: 'k', GEMINI_MODELS: 'a-un,b-deux'}}));
  const r1 = await call(down, root, '/api/hum/refine', payload, {'content-type': 'application/json'});
  assert.equal(r1.json.engine, 'rules'); assert.equal(r1.json.candidates[0].trackId, MENINA);
  const {refine} = await import('../src/hum/refine.ts');
  const never = (() => new Promise(() => {})) as unknown as typeof fetch;
  const started = Date.now();
  const r2 = await refine('récent', [cand(MENINA, 0.5, 'acr')], {deezer: fakeDeezer(), geminiKey: 'k', fetch: never, timeoutMs: 50, now: () => new Date('2026-11-28')});
  assert.equal(r2.engine, 'rules'); assert.ok(Date.now() - started < 1000);
});

test('précision avec Gemini : « plutôt du rap français » reclasse les candidats (Daddy chocolat 1er), sans chercher les mots dans les titres', async t => {
  const {root} = fakeRoot(t);
  const VOLTA = 1007093, DADDY = 1404533132, LOLLIPOP = 3723179, LA_FOUINE = 555;
  const catalog: Record<number, TrackInfo> = {
    [VOLTA]: {trackId: VOLTA, title: 'Volta la carta', artist: 'Fabrizio De André', releaseDate: '1978-01-01', rank: 291_876, genres: ['Variété Internationale'], fans: 300_000},
    [DADDY]: {trackId: DADDY, title: 'Daddy chocolat', artist: 'Koba LaD', releaseDate: '2021-05-07', rank: 896_162, genres: ['Rap/Hip Hop'], fans: 2_400_000},
    [LOLLIPOP]: {trackId: LOLLIPOP, title: 'Lollipop (Instrumental Version)', artist: 'The New Hip Hop Crew', rank: 82_978, genres: ['Rap/Hip Hop']},
    [LA_FOUINE]: {trackId: LA_FOUINE, title: 'Rap français', artist: 'La Fouine', rank: 400_000},
  };
  const searches: string[] = [];
  const deezer: Deezer = {...fakeDeezer(), async track(id) {return catalog[id] || null;}, async trackDetails(id) {return catalog[id] || null;}, async search(q) {searches.push(q); return [catalog[LA_FOUINE]];}};
  const seen: {url: string; headers: any; body: any}[] = [];
  // Le faux Gemini propose un titre non entendu (La Fouine) en tête : il est écarté à l'étape 1.
  const gemini = fakeGemini([{match: true, top: [
    {trackId: LA_FOUINE, confidence: 0.9, why: 'Le titre contient « rap français ».'},
    {trackId: DADDY, confidence: 0.85, why: 'Koba LaD, rappeur français, album Rap/Hip Hop sorti en 2021.'},
    {trackId: LOLLIPOP, confidence: 0.2, why: 'Reprise instrumentale américaine.'},
  ], queries: []}], seen);
  const serve = createHumServe(deps({deezer, fetch: gemini, env: {GEMINI_API_KEY: 'k', HUM_SAVE: '0'}}));
  const payload = {text: "Non c'est pas ça, c'était plutôt du rap français", candidates: [
    cand(VOLTA, 0.43, 'acr', {title: 'Volta la carta', artist: 'Fabrizio De André'}),
    cand(DADDY, 0.34, 'acr', {title: 'Daddy chocolat', artist: 'Koba LaD'}),
    cand(LOLLIPOP, 0.17, 'acr', {title: 'Lollipop (Instrumental Version)', artist: 'The New Hip Hop Crew'}),
  ]};
  const r = await call(serve, root, '/api/hum/refine', Buffer.from(JSON.stringify(payload)), {'content-type': 'application/json'});
  assert.equal(r.json.engine, 'gemini');
  assert.equal(r.json.candidates[0].trackId, DADDY);
  assert.ok(!r.json.candidates.some((c: Candidate) => c.trackId === LA_FOUINE));
  assert.equal(seen.length, 1); // un seul appel : un candidat correspond, pas de recherche
  assert.ok(!searches.some(q => /rap fran/i.test(q)));
  const prompt = seen[0].body.contents[0].parts[0].text + seen[0].body.systemInstruction.parts[0].text;
  assert.match(prompt, /"genre_album":"Rap\/Hip Hop"/); assert.match(prompt, /"fans_artiste":2400000/);
  assert.match(prompt, /JAMAIS un morceau parce que son titre/);
});

test('moteur local seulement en secours : ACR a répondu sans résultat → found:false, pas de candidats locaux', async t => {
  const {root} = fakeRoot(t);
  const AINT = 11, QUETE = 12, REHAB = 13, BUMBUM = 14;
  Object.assign(TRACKS, {
    [AINT]: {trackId: AINT, title: "Ain't No Sunshine", artist: 'Bill Withers'}, [QUETE]: {trackId: QUETE, title: 'La Quête', artist: 'Orelsan'},
    [REHAB]: {trackId: REHAB, title: 'Rehab', artist: 'Amy Winehouse'}, [BUMBUM]: {trackId: BUMBUM, title: 'Bum Bum Tam Tam', artist: 'MC Fioti'},
  });
  // Ce que renvoyait le petit index local pour n'importe quel fredonnement inconnu.
  const localNoise = async () => [cand(AINT, 0.89, 'local', TRACKS[AINT]), cand(QUETE, 0.86, 'local', TRACKS[QUETE]), cand(REHAB, 0.83, 'local', TRACKS[REHAB]), cand(BUMBUM, 0.8, 'local', TRACKS[BUMBUM])];
  const env = {HUM_SAVE: '0'};
  // 1. ACR répond « rien » : aucun candidat local, found:false.
  const a = await multipart({audio: wav(61)});
  const empty = await call(createHumServe(deps({env, identifyWithAcr: async () => [], identifyWithMelody: localNoise})), root, '/api/hum', a.body, {'content-type': a.type});
  assert.deepEqual(empty.json, {kind: 'hum', engine: 'acr', candidates: [], found: false});
  // 2. ACR répond avec des candidats faibles : on les garde (3 au plus), found:false, toujours sans local.
  const b = await multipart({audio: wav(62)});
  const weakAcr = async () => [cand(MENINA, 0.5, 'acr'), cand(7, 0.4, 'acr'), cand(AINT, 0.3, 'acr'), cand(QUETE, 0.2, 'acr')];
  const weak = await call(createHumServe(deps({env, identifyWithAcr: weakAcr, identifyWithMelody: localNoise})), root, '/api/hum', b.body, {'content-type': b.type});
  assert.equal(weak.json.found, false); assert.equal(weak.json.engine, 'acr');
  assert.deepEqual(weak.json.candidates.map((c: Candidate) => c.source), ['acr', 'acr', 'acr']);
  // 3. ACR sûr : found:true, engine 'acr'.
  const c = await multipart({audio: wav(63)});
  const sure = await call(createHumServe(deps({env, identifyWithAcr: async () => [cand(MENINA, 0.96, 'acr')], identifyWithMelody: localNoise})), root, '/api/hum', c.body, {'content-type': c.type});
  assert.equal(sure.json.found, true); assert.equal(sure.json.engine, 'acr'); assert.equal(sure.json.candidates.length, 1);
});

test('secours local (ACR indisponible ou trop lent) : jamais « trouvé » ; hum2song passe avant lui', async t => {
  const {root} = fakeRoot(t);
  const env = {HUM_SAVE: '0'};
  const down = async () => {throw new Error('acr_unavailable');};
  // Scores serrés (0,89 / 0,86) : pas de « trouvé ».
  const a = await multipart({audio: wav(71)});
  const close = await call(createHumServe(deps({env, identifyWithAcr: down, identifyWithMelody: async () => [cand(MENINA, 0.89, 'local'), cand(7, 0.86, 'local')]})), root, '/api/hum', a.body, {'content-type': a.type});
  assert.equal(close.json.engine, 'local'); assert.equal(close.json.found, false); assert.equal(close.json.candidates.length, 2);
  // Même avec une marge nette (0,9 / 0,6) : proposé, pas affirmé.
  const b = await multipart({audio: wav(72)});
  const clear = await call(createHumServe(deps({env, identifyWithAcr: down, identifyWithMelody: async () => [cand(MENINA, 0.9, 'local'), cand(7, 0.6, 'local')]})), root, '/api/hum', b.body, {'content-type': b.type});
  assert.equal(clear.json.engine, 'local'); assert.equal(clear.json.found, false); assert.equal(clear.json.candidates[0].trackId, MENINA);
  // hum2song répond : il passe avant l'ancien moteur, même sans être sûr, et le titre faux de celui-ci disparaît.
  const c = await multipart({audio: wav(73)});
  const offline = await call(createHumServe(deps({env, identifyWithAcr: down, identifyWithMelody: async () => [cand(7, 0.965, 'local')],
    identifyWithHum2song: async () => [{trackId: MENINA, title: 'Menina de Vermelho', artist: 'MC Menor JP', score: 0.52}]})), root, '/api/hum', c.body, {'content-type': c.type});
  assert.equal(offline.json.candidates[0].trackId, MENINA); assert.equal(offline.json.found, false);
  assert.ok(!offline.json.candidates.some((x: Candidate) => x.source === 'local'));
  // ACR muet au-delà du délai : traité comme indisponible.
  const routes = await import('../src/hum/routes.ts');
  assert.equal(routes.ACR_TIMEOUT_MS, 10_000);
  assert.deepEqual(routes.decide(null, [cand(MENINA, 0.9, 'local')], false).engine, 'local');
  assert.deepEqual(routes.decide([], [cand(MENINA, 0.9, 'local')], false).list, []);
});

test('artistes cités mal transcrits (« cobaladé » → Koba LaD, Niska) : RR 9.1 dans le top 3, avant le reclassement', async t => {
  const {root} = fakeRoot(t);
  const RR = 667799802, NINEONEONE = 2971852171, MD = 1001, SOLO = 1002;
  const tracks: Record<number, TrackInfo> = {
    [RR]: {trackId: RR, title: 'RR 9.1', artist: 'Koba LaD', contributors: ['Koba LaD', 'Niska'], rank: 929_019, releaseDate: '2019-05-03'},
    [NINEONEONE]: {trackId: NINEONEONE, title: '911', artist: 'Ninho', contributors: ['Ninho', 'Niska', 'Koba LaD'], rank: 713_521},
    [MD]: {trackId: MD, title: 'MD (feat. Niska)', artist: '4Keus', contributors: ['4Keus', 'Niska'], rank: 500_000},
    [SOLO]: {trackId: SOLO, title: 'Daddy chocolat', artist: 'Koba LaD', contributors: ['Koba LaD'], rank: 896_162},
  };
  const artistsDb: Record<string, {artistId: number; name: string}> = {'koba lad': {artistId: 14621667, name: 'Koba LaD'}, niska: {artistId: 4429, name: 'Niska'}};
  const asked: string[] = [];
  const deezer: Deezer = {
    ...fakeDeezer(),
    async track(id) {return tracks[id] || null;}, async trackDetails(id) {return tracks[id] || null;},
    async searchArtist(name) {asked.push(`artist:${name}`); const a = artistsDb[name.toLowerCase()]; return a ? [a] : [];},
    async artistTop(id) {asked.push(`top:${id}`); return id === 14621667 ? [tracks[SOLO], tracks[RR], tracks[NINEONEONE]] : [tracks[MD], tracks[RR]];},
    async search(q) {asked.push(`search:${q}`); return q === 'artist:"Koba LaD" "Niska"' ? [tracks[RR]] : [];},
  };
  const seen: {url: string; headers: any; body: any}[] = [];
  // Le faux Gemini corrige les noms et, comme en vrai, garde « MD (feat. Niska) » au reclassement.
  const gemini = fakeGemini([{artistes: ['Koba LaD', 'Niska'], paroles_devinees: [], match: true, top: [{trackId: MD, confidence: 0.7, why: 'Niska figure sur ce titre.'}], queries: []}], seen);
  const serve = createHumServe(deps({deezer, fetch: gemini, env: {GEMINI_API_KEY: 'k', HUM_SAVE: '0'}}));
  const payload = {text: "un site Niska est cobaladé mais j'arrive pas à trouver", candidates: [cand(MD, 0.4, 'acr', {title: 'MD (feat. Niska)', artist: '4Keus'})]};
  const r = await call(serve, root, '/api/hum/refine', Buffer.from(JSON.stringify(payload)), {'content-type': 'application/json'});
  const ids = r.json.candidates.map((c: Candidate) => c.trackId);
  assert.ok(ids.slice(0, 3).includes(RR), String(ids));
  assert.equal(ids[0], RR); // tous les artistes cités crédités, le plus écouté
  assert.equal(ids[1], NINEONEONE);
  assert.match(r.json.why, /Koba LaD et Niska y sont tous crédités/);
  assert.equal(r.json.found, false); // pas entendu par la mélodie : on propose, on n'affirme pas
  assert.match(seen[0].body.systemInstruction.parts[0].text, /PHONÉTIQUEMENT FAUSSE/);
  assert.match(seen[0].body.contents[0].parts[0].text, /un site Niska est cobaladé/);
  assert.ok(asked.includes('artist:Koba LaD') && asked.includes('top:14621667') && asked.includes('search:artist:"Koba LaD" "Niska"'));
});

test('paroles reconnues par Gemini : gardées seulement si le titre existe chez Deezer avec le bon artiste', async t => {
  const {root} = fakeRoot(t);
  const deezer: Deezer = {...fakeDeezer(), async search(q) {return q.includes('Menina de Vermelho') ? [TRACKS[MENINA], {trackId: 42, title: 'Menina de Vermelho (Remix)', artist: 'Autre', rank: 10}] : [];}};
  const gemini = fakeGemini([{artistes: [], paroles_devinees: [{titre: 'Menina de Vermelho', artiste: 'MC Menor JP'}, {titre: 'Titre Inventé', artiste: 'Personne'}], match: false, top: [], queries: []}]);
  const serve = createHumServe(deps({deezer, fetch: gemini, env: {GEMINI_API_KEY: 'k', HUM_SAVE: '0'}}));
  const r = await call(serve, root, '/api/hum/refine', Buffer.from(JSON.stringify({lyrics: 'menina de vermelho frase de teste', candidates: []})), {'content-type': 'application/json'});
  assert.deepEqual(r.json.candidates.map((c: Candidate) => c.trackId), [MENINA]);
  assert.match(r.json.why, /paroles/);
});

test('startMs : passage fredonné dans le morceau complet (moins 2 s), seulement sur le 1er candidat et s’il est cohérent', async t => {
  const {passageStart, parseAcrResponse, START_LEAD_MS} = await import('../src/hum/acr.ts');
  assert.equal(START_LEAD_MS, 2000);
  // music : début du passage reconnu dans le morceau de référence.
  assert.equal(passageStart({db_begin_time_offset_ms: 61_000, db_end_time_offset_ms: 70_280, sample_begin_time_offset_ms: 0, play_offset_ms: 70_040, duration_ms: 213_000}), 59_000);
  // humming : play_offset_ms (fin de l'extrait) moins la durée de l'enregistrement ; durée en texte acceptée.
  assert.equal(passageStart({play_offset_ms: 95_000, duration_ms: '213093'}, 10_000), 83_000);
  assert.equal(passageStart({play_offset_ms: '1500'}, 10_000), 0); // borné à 0
  // absents ou incohérents : rien
  assert.equal(passageStart({}), undefined);
  assert.equal(passageStart({play_offset_ms: -5}), undefined);
  assert.equal(passageStart({play_offset_ms: 'n/a'}), undefined);
  assert.equal(passageStart({db_begin_time_offset_ms: 300_000, duration_ms: 213_000}), undefined);
  const raws = parseAcrResponse({status: {code: 0}, metadata: {humming: [{title: 'Menina de Vermelho', artists: [{name: 'MC Menor JP'}], score: '0.96', play_offset_ms: 42_000, external_metadata: {deezer: {track: {id: String(MENINA)}}}}]}}, 8000);
  assert.equal(raws[0].startMs, 32_000);

  // Route : startMs gardé sur le 1er candidat seulement.
  const {root} = fakeRoot(t);
  const serve = createHumServe(deps({env: {HUM_SAVE: '0'}, identifyWithAcr: async () => [
    cand(MENINA, 0.96, 'acr', {title: 'Menina de Vermelho', artist: 'MC Menor JP', startMs: 32_000}),
    cand(7, 0.5, 'acr', {title: 'Vieux Tube', artist: 'Quelqu’un', startMs: 10_000}),
  ]}));
  const {body, type} = await multipart({audio: wav(81)});
  const r = await call(serve, root, '/api/hum', body, {'content-type': type});
  assert.equal(r.json.candidates[0].startMs, 32_000);
  assert.equal(r.json.candidates[1].startMs, undefined);
  // Pas d'offset : pas de startMs.
  const none = createHumServe(deps({env: {HUM_SAVE: '0'}, identifyWithAcr: async () => [cand(MENINA, 0.96, 'acr', {title: 'Menina de Vermelho', artist: 'MC Menor JP'})]}));
  const b = await multipart({audio: wav(82)});
  assert.equal(('startMs' in (await call(none, root, '/api/hum', b.body, {'content-type': b.type})).json.candidates[0]), false);
});

test('précision vague (humeur) : candidats du front en texte acceptés, Gemini les reçoit, found:false + ask', async t => {
  const {root} = fakeRoot(t);
  const MONUMENT = 83101876, TETAP = 3708927392, AIMER = 976027262;
  const tracks: Record<number, TrackInfo> = {
    [MONUMENT]: {trackId: MONUMENT, title: 'True Monument', artist: 'Merchandise', genres: ['Rock']},
    [TETAP]: {trackId: TETAP, title: 'Tetaplah Bersamaku', artist: 'Nobitasan', genres: ['Pop']},
    [AIMER]: {trackId: AIMER, title: 'Kyoukara Omoide', artist: 'Aimer', genres: ['J-Pop'], releaseDate: '2018-01-01'},
  };
  const searches: string[] = [];
  const deezer: Deezer = {...fakeDeezer(), async track(id) {return tracks[id] || null;}, async trackDetails(id) {return tracks[id] || null;}, async search(q) {searches.push(q); return [];}};
  const seen: {url: string; headers: any; body: any}[] = [];
  const gemini = fakeGemini([{artistes: [], paroles_devinees: [], question: 'Tu te rappelles une voix d’homme ou de femme ?', match: true,
    top: [{trackId: AIMER, confidence: 0.4, why: 'Ballade mélancolique d’Aimer sur un souvenir amoureux.'}], queries: []}], seen);
  const serve = createHumServe(deps({deezer, fetch: gemini, env: {GEMINI_API_KEY: 'k', HUM_SAVE: '0'}}));
  // Exactement ce qu'envoie le front (normalizeResponse) : identifiants en texte.
  const fromFront = [{trackId: String(MONUMENT), title: 'True Monument', artist: 'Merchandise', confidence: 0.44, source: 'acr'},
    {trackId: String(TETAP), title: 'Tetaplah Bersamaku', artist: 'Nobitasan', confidence: 0.28, source: 'acr'},
    {trackId: String(AIMER), title: 'Kyoukara Omoide', artist: 'Aimer', artistId: '5', confidence: 0.21, source: 'acr'}];
  const {body, type} = await multipart({audio: wav(91), candidates: JSON.stringify(fromFront)});
  const r = await call(serve, root, '/api/hum/refine', body, {'content-type': type, 'x-demo-transcript': encodeURIComponent("c'est un son un peu mélancolique je crois que ça parle d'amour")});
  assert.equal(r.json.engine, 'gemini');
  assert.match(seen[0].body.contents[0].parts[0].text, /True Monument/); // la cause du bug : avant, la liste arrivait vide
  assert.deepEqual(r.json.candidates.map((c: Candidate) => c.trackId), [AIMER]);
  assert.equal(r.json.found, false);
  assert.equal(r.json.ask, 'Tu te rappelles une voix d’homme ou de femme ?');
  assert.ok(!searches.some(q => /lancoli|amour/.test(q)), String(searches)); // seulement la version de référence, jamais le texte
});

test('précision vague sans candidat justifiable : liste vide, found:false, question par défaut ; même chose sans clé', async t => {
  const {root} = fakeRoot(t);
  const text = "c'est un son un peu mélancolique je crois que ça parle d'amour";
  const gemini = fakeGemini([{artistes: [], paroles_devinees: [], question: '', match: false, top: [], queries: []}]);
  const withKey = createHumServe(deps({fetch: gemini, env: {GEMINI_API_KEY: 'k', HUM_SAVE: '0'}}));
  const a = await call(withKey, root, '/api/hum/refine', Buffer.from(JSON.stringify({text, candidates: []})), {'content-type': 'application/json'});
  assert.equal(a.json.engine, 'gemini'); assert.deepEqual(a.json.candidates, []); assert.equal(a.json.found, false);
  assert.equal(a.json.ask, "Tu te souviens de l'artiste ou d'un mot des paroles ?");
  const searches: string[] = [];
  const noKey = createHumServe(deps({deezer: {...fakeDeezer(), async search(q) {searches.push(q); return [];}}, env: {HUM_SAVE: '0'}}));
  const b = await call(noKey, root, '/api/hum/refine', Buffer.from(JSON.stringify({text, candidates: [cand(MENINA, 0.3, 'acr')]})), {'content-type': 'application/json'});
  assert.equal(b.json.engine, 'rules'); assert.equal(b.json.found, false); assert.equal(b.json.ask, "Tu te souviens de l'artiste ou d'un mot des paroles ?");
  assert.ok(!searches.some(q => /lancoli|amour/.test(q)), String(searches)); // pas de recherche du texte brut
});

test('version de démo du pitch (DEMO_PITCH=1 et onglet du pitch) : un air capté de 2 s ou plus rend toujours Menina, trouvée', async t => {
  const {root} = fakeRoot(t);
  const long = encodeWav(Float32Array.from({length: 8000 * 3}, (_, i) => Math.sin(i / 10) * 0.5), 8000); // 3 s
  const court = wav(); // 1 s
  const env = {DEMO_PITCH: '1', HUM_SAVE: '0'};
  const autres = async () => [{trackId: 7, title: 'Vieux Tube', artist: 'Quelqu’un', score: 0.5}, {trackId: MENINA, title: 'Menina de Vermelho', artist: 'MC Menor JP', score: 0.4}];
  const demo = createHumServe(deps({env, identifyWithAcr: async () => [], identifyWithHum2song: autres}));
  const a = await multipart({audio: long});
  const pitch = {'content-type': a.type, 'x-pitch': '1'};
  const r = await call(demo, root, '/api/hum', a.body, pitch);
  assert.equal(r.json.found, true); assert.equal(r.json.kind, 'hum');
  // Même serveur, autre onglet (sans x-pitch) : la vraie appli, rien de figé.
  assert.equal((await call(demo, root, '/api/hum', a.body, {'content-type': a.type})).json.found, false);
  assert.deepEqual(r.json.candidates.map((c: Candidate) => c.trackId), [MENINA, 7, 606690802]); // Menina d'abord, sans doublon, complétée à trois
  // Sans hum2song (poste du pitch) : la fiche garde ses trois titres, les deux autres sont ceux de la démo, complets.
  const seul = createHumServe(deps({env, identifyWithAcr: async () => [], identifyWithHum2song: async () => []}));
  const s3 = (await call(seul, root, '/api/hum', a.body, pitch)).json;
  assert.deepEqual(s3.candidates.map((c: Candidate) => c.trackId), [MENINA, 606690802, 131980072]);
  assert.ok(s3.candidates.every((c: Candidate) => c.title && c.artist && c.cover), JSON.stringify(s3.candidates));
  // Prise trop courte : chemin normal (rien de trouvé ici).
  const b = await multipart({audio: court});
  assert.equal((await call(demo, root, '/api/hum', b.body, {'content-type': b.type, 'x-pitch': '1'})).json.found, false);
  // Hors démo : chemin normal, même avec une prise longue.
  const live = createHumServe(deps({env: {HUM_SAVE: '0'}}));
  assert.equal((await call(live, root, '/api/hum', a.body, pitch)).json.found, false);
});

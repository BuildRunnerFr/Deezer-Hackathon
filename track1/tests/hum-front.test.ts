// Fonctions pures du front du fredonnement (public/hum/audio.js) et réponse de démo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const url = new URL('../public/hum/audio.js', import.meta.url).href;
const A: any = await import(url);
const sine = (hz: number, rate: number, n: number, amp = 0.3) => Float32Array.from({length: n}, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));

test('encodeWav écrit un WAV PCM 16 bits mono à 16 kHz', () => {
  const buf: ArrayBuffer = A.encodeWav(Float32Array.from([0, 1, -1, 0.5]), 16000);
  const v = new DataView(buf);
  const str = (o: number, n: number) => String.fromCharCode(...new Uint8Array(buf, o, n));
  assert.equal(str(0, 4), 'RIFF'); assert.equal(str(8, 4), 'WAVE'); assert.equal(str(36, 4), 'data');
  assert.equal(v.getUint16(20, true), 1); assert.equal(v.getUint16(22, true), 1);
  assert.equal(v.getUint32(24, true), 16000); assert.equal(v.getUint16(34, true), 16);
  assert.equal(v.getUint32(40, true), 8); assert.equal(buf.byteLength, 52);
  assert.equal(v.getInt16(46, true), 32767); assert.equal(v.getInt16(48, true), -32768);
});

test('downsample passe de 48 kHz à 16 kHz', () => {
  const out = A.downsample(new Float32Array(4800).fill(0.5), 48000, 16000);
  assert.equal(out.length, 1600); assert.ok(Math.abs(out[10] - 0.5) < 1e-6);
});

test('estimatePitch retrouve un la 220 Hz et ignore le silence', () => {
  const hz = A.estimatePitch(sine(220, 16000, 1024), 16000);
  assert.ok(Math.abs(hz - 220) < 3, `${hz}`);
  assert.equal(A.estimatePitch(new Float32Array(1024), 16000), 0);
  assert.ok(Math.abs(A.estimatePitch(sine(440, 16000, 1024), 16000) - 440) < 6);
});

test('le détecteur ne coupe jamais avant 8 s, puis après 1,5 s de silence', () => {
  const d = A.createSilenceDetector();
  for (let t = 0; t < 1000; t += 40) assert.equal(d.push(0.002, 40).stop, false); // silence avant la voix : on attend
  for (let t = 0; t < 1000; t += 40) d.push(0.1, 40);
  let stop = false, t = 2000;
  while (!stop && t < 8000) { t += 40; stop = d.push(0.002, 40).stop; } // long silence à 2 s : pas d'arrêt avant 8 s
  assert.ok(stop && t >= 8000, `${t}`);
  const e = A.createSilenceDetector();
  for (let k = 0; k < 10; k++) e.push(0.002, 40); // calibrage du bruit
  for (let k = 0; k < 250; k++) e.push(0.1, 40); // 10 s de voix
  let waited = 0; stop = false;
  while (!stop && waited < 3000) { waited += 40; stop = e.push(0.002, 40).stop; }
  assert.ok(waited >= 1500 && waited <= 1540, `${waited}`);
  assert.deepEqual(A.takeProgress(5000), {ratio: 0.625, label: 'encore 3 s…'});
  assert.equal(A.takeProgress(9000).label, "tu peux t'arrêter");
});

test('normalizeResponse trie, filtre et déduit found', () => {
  const r = A.normalizeResponse({kind: 'hum', candidates: [
    {trackId: 1, title: 'B', artist: 'y', confidence: 0.4, source: 'acr'},
    {trackId: '2', title: 'A', artist: 'x', confidence: 0.9, cover: 'http://non-https', artistId: 5},
    {title: 'sans id', confidence: 1},
  ]});
  assert.deepEqual(r.candidates.map((c: any) => c.trackId), ['2', '1']);
  assert.equal(r.candidates[0].artistId, '5'); assert.equal(r.candidates[0].cover, undefined);
  assert.equal(r.found, true);
  assert.equal(A.normalizeResponse({found: true, candidates: []}).found, false);
  assert.equal(A.normalizeResponse({kind: 'speech', transcript: 'plutôt funk', candidates: []}).kind, 'speech');
  assert.throws(() => A.normalizeResponse(null));
});

test('contourBars et bucketFrames résument le fil', () => {
  const frames = [{t: 0, level: 0.1, pitch: 220}, {t: 50, level: 0.1, pitch: 0}, {t: 150, level: 0.2, pitch: 440}, {t: 300, level: 0, pitch: 0}];
  const b = A.bucketFrames(frames, 140);
  assert.equal(b.length, 3); assert.ok(Math.abs(b[0].midi - 57) < 1e-9); assert.equal(b[2].midi, null);
  const bars = A.contourBars(frames, 3);
  assert.equal(bars.length, 3); assert.ok(bars[0] < bars[1] || bars[1] === 0);
  assert.equal(A.midiToY(60, 48, 72, 100, 300), 200);
  assert.equal(A.verdict(0.93), 'Pile dessus');
});

test('foundPhrase annonce le titre et l\'artiste ; preview gardé seulement sur le CDN Deezer', () => {
  assert.equal(A.foundPhrase({title: 'Menina de Vermelho', artist: 'MC Menor JP'}), "C'est Menina de Vermelho, de MC Menor JP.");
  const r = A.normalizeResponse({candidates: [
    {trackId: 1, title: 'a', confidence: 0.9, preview: 'https://cdnt-preview.dzcdn.net/api/1/x.mp3?hdnea=1'},
    {trackId: 2, title: 'b', confidence: 0.5, preview: 'https://exemple.com/x.mp3'},
  ]});
  assert.ok(r.candidates[0].preview?.startsWith('https://cdnt-preview.dzcdn.net/'));
  assert.equal(r.candidates[1].preview, undefined);
});

test('startMs gardé seulement s\'il est positif ; formatPosition', () => {
  const r = A.normalizeResponse({candidates: [{trackId: 1, title: 'a', confidence: 0.9, startMs: 72400}, {trackId: 2, title: 'b', confidence: 0.5, startMs: -3}]});
  assert.equal(r.candidates[0].startMs, 72400); assert.equal(r.candidates[1].startMs, undefined);
  assert.equal(A.formatPosition(72400), '1:12'); assert.equal(A.formatPosition(5000), '0:05');
});

test('demo-response.json : Menina de Vermelho en tête, trois candidats Deezer', () => {
  const demo = JSON.parse(readFileSync(new URL('../public/hum/demo-response.json', import.meta.url), 'utf8'));
  const r = A.normalizeResponse(demo);
  assert.equal(r.found, true); assert.equal(r.candidates.length, 3);
  assert.deepEqual([r.candidates[0].trackId, r.candidates[0].artistId, r.candidates[0].confidence], ['3045191821', '286253401', 0.93]);
  assert.ok(r.candidates.every((c: any) => c.cover?.startsWith('https://cdn-images.dzcdn.net/')));
});

test('lecteur complet : saut au passage fredonné sur un faux Player du SDK', async () => {
  const S: any = await import(new URL('../public/hum/sdk.js', import.meta.url).href);
  class Id {type: any; id: string; constructor(type: any, id: string) {this.type = type; this.id = id;}}
  class Ctx {id: string; type: string; constructor(id: string, type: string) {this.id = id; this.type = type;}}
  const G = {Playable: {withDefault: (id: any, ctx: any, l: any) => ({id, ctx, l})}, PlayableIdentifier: Id, StreamContext: Ctx, PlayableType: {TRACK: {name: 'TRACK'}}, ListenType: {MOD: 'MOD'}};
  const fake = (method: string | null, duration: number) => {
    const calls: any[] = [];
    const p: any = {queueList: {setQueue: (q: any) => calls.push(['queue', q[0].id.id])}, play: async () => calls.push(['play']),
      subscribeOnPlaybackProgress: (fn: any) => setTimeout(() => fn({position: 0, duration}), 1)};
    if (method) p[method] = async (v: number) => calls.push([method, v]);
    return {p, calls};
  };
  let f = fake('seek', 215);
  assert.deepEqual(await S.playFull(f.p, 3045191821, 72000, {G}), {jumped: true});
  assert.deepEqual(f.calls, [['queue', '3045191821'], ['play'], ['seek', 72]]);
  f = fake('seekTo', 215000);
  await S.playFull(f.p, 1, 72000, {G});
  assert.deepEqual(f.calls.at(-1), ['seekTo', 72000]);
  f = fake(null, 215);
  assert.deepEqual(await S.playFull(f.p, 1, 72000, {G}), {jumped: false});
  f = fake('seek', 60);
  assert.deepEqual(await S.playFull(f.p, 1, 72000, {G}), {jumped: false}); // passage au-delà de la fin
  f = fake('seek', 215);
  assert.deepEqual(await S.playFull(f.p, 1, 0, {G}), {jumped: false});
  assert.equal(S.pickSeek({setPosition() {}}), 'setPosition');
});

test('openingEnd : seule la question d’ouverture est coupée, jamais les paroles chantées', () => {
  const words = (text: string, from = 0) => text.split(' ').map((t, i) => ({text: t, start: from + i * 0.4, stop: from + i * 0.4 + 0.3}));
  const question = words("Deezer, c'est quoi cette musique déjà ?");
  const end = question[5].stop; // « déjà »
  assert.equal(A.openingEnd(question), end);
  assert.equal(A.openingEnd([...question, ...words('sur le pont de bois les lanternes dansent', end + 2)]), end);
  assert.equal(A.openingEnd(words('sur le pont de bois les lanternes dansent encore')), 0);
  assert.equal(A.openingEnd(words('je sais pas quoi te dire')), 0);
  assert.equal(A.openingEnd(words("Tout à l'heure,")), 0);
  assert.equal(A.openingEnd([]), 0); assert.equal(A.openingEnd(undefined), 0);
});

test('moins de 7 s d’air : un titre trouvé par la mélodie reste incertain ; reconnu aux paroles, il est annoncé', () => {
  const rate = 24000, wavBytes = (s: number) => 44 + s * rate * 2;
  assert.equal(A.airSeconds(wavBytes(14), rate, 4), 10);
  assert.equal(A.airSeconds(wavBytes(3), rate, 5), 0);
  assert.equal(A.airSeconds(wavBytes(9), 0), 0);
  const melody = {source: 'acr'}, words = {source: 'paroles'};
  assert.equal(A.MIN_AIR_S, 7);
  assert.equal(A.announceFound(true, melody, 6.9), false);
  assert.equal(A.announceFound(true, melody, 7), true);
  assert.equal(A.announceFound(false, melody, 20), false);
  assert.equal(A.announceFound(true, words, 0), true);
});

test('takeParts : la prise refaite pour l’air seul n’est ni coupée ni tenue pour chantée', () => {
  const words = "Deezer, c'est quoi cette musique déjà ?".split(' ').map((text, i) => ({text, start: i * 0.4, stop: i * 0.4 + 0.3}));
  const first = {text: "Deezer, c'est quoi cette musique déjà ?", words, speechEnd: words.at(-1)!.stop};
  assert.equal(A.takeParts(first).cut, words[5].stop); assert.equal(A.takeParts(first).transcript.replace(/[ ?]/g, ''), '');
  assert.deepEqual(A.takeParts({...first, speechEnd: 0}), {cut: 0, transcript: ''});
  const sung = {text: 'des mots chantés ici', words: [{text: 'des mots chantés ici', start: 0.2, stop: 3}], speechEnd: 3};
  assert.deepEqual(A.takeParts(sung), {cut: 0, transcript: 'des mots chantés ici'});
});

// Préparation d'un fredonnement avant ACRCloud : silences, niveau, bouclage, fenêtres et fusion.
import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareHum, treat, voicedBounds, loopTo, mergeWindows} from '../src/hum/prepare.ts';
import {decodeWav, encodeWav} from '../src/hum/wav.ts';

const SR = 16000;
const tone = (seconds: number, amp = 0.1) => Float32Array.from({length: Math.round(seconds * SR)}, (_, i) => amp * Math.sin(2 * Math.PI * 220 * i / SR));
const concat = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap(p => [...p]));
const silence = (s: number) => new Float32Array(Math.round(s * SR));

test('sans réglage, ou WAV illisible : enregistrement renvoyé tel quel', () => {
  const wav = encodeWav(tone(2), SR);
  assert.equal(treat(wav, {}), wav);
  const junk = Buffer.from('pas un wav');
  assert.equal(treat(junk, {trim: true}), junk);
});

test('retrait des silences : on garde l’air, avec une petite marge', () => {
  const [a, b] = voicedBounds(concat(silence(2), tone(3), silence(2)), SR);
  assert.ok(Math.abs(a / SR - 1.9) < 0.05, `début ${a / SR}`);
  assert.ok(Math.abs(b / SR - 5.15) < 0.05, `fin ${b / SR}`);
});

test('normalisation : niveau ramené à -20 dBFS', () => {
  const {samples} = decodeWav(treat(encodeWav(tone(2, 0.01), SR), {normalize: true}));
  const rms = Math.sqrt(samples.reduce((s, v) => s + v * v, 0) / samples.length);
  assert.ok(Math.abs(rms - 0.1) < 0.005, `rms ${rms}`);
});

test('bouclage : un air court est répété jusqu’à 12 s, un air long ou trop court reste tel quel', () => {
  assert.equal(loopTo(tone(5), SR, 12).length, 12 * SR);
  assert.equal(loopTo(tone(13), SR, 12).length, 13 * SR);
  assert.equal(loopTo(tone(0.5), SR, 12).length, SR / 2);
});

test('fenêtres : une préparation par fenêtre, sans doublon', () => {
  const wav = encodeWav(concat(silence(1), tone(4), silence(1)), SR);
  assert.equal(prepareHum(wav, {windows: [{trim: true}, {loopTo: 12}]}).length, 2);
  assert.equal(prepareHum(wav, {windows: [{}, {}]}).length, 1);
});

test('fusion des fenêtres : meilleure confiance par titre, triée', () => {
  const out = mergeWindows([[{trackId: 1, confidence: 0.3}, {trackId: 2, confidence: 0.5}], [{trackId: 1, confidence: 0.9}]]);
  assert.deepEqual(out, [{trackId: 1, confidence: 0.9}, {trackId: 2, confidence: 0.5}]);
});

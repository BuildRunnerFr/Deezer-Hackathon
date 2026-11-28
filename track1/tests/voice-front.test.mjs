// Fonctions pures du front de la voix (lot « voix », ticket #15), testées sous Node sans navigateur.
import test from 'node:test';
import assert from 'node:assert/strict';

// voice.js touche window et document à l'import : on pose le strict nécessaire.
globalThis.window = globalThis;
globalThis.document = { dispatchEvent() {}, addEventListener() {} };
const { trimTail, spreadWords, shortcut } = await import('../public/voice/voice.js');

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

// Tests des fiches préparées du lot « voix » (ticket #15) : forme de chaque fiche, sans réseau.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PREPARED} from '../src/fiche/preparees.ts';

// Sans accents ni casse : « Demonios Da Garoa » (nom Deezer) et « Demônios da Garoa » (nom dit) se valent.
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

test('chaque fiche préparée a un identifiant numérique, une bio dite à voix haute et une source https', () => {
  const entries = Object.entries(PREPARED);
  assert.ok(entries.length >= 2);
  for (const [key, fiche] of entries) {
    assert.match(key, /^\d+$/, `${key} : identifiant non numérique`);
    assert.equal(fiche.artistId, key, `${key} : artistId différent de la clé`);
    assert.equal(fiche.human, true);
    const bio = fiche.bio20s;
    assert.ok(bio.length >= 40 && bio.length <= 200, `${fiche.name} : bio de ${bio.length} caractères`);
    assert.ok(fold(bio).startsWith(fold(fiche.name)), `${fiche.name} : la bio ne commence pas par le nom`);
    assert.doesNotMatch(bio, /[()[\]]/, `${fiche.name} : parenthèses dans la bio`);
    assert.ok(fiche.sources.some((s) => s.startsWith('https://')), `${fiche.name} : aucune source https`);
  }
});

test('CHATON garde le nom affiché par Deezer et Siméo reste un pseudonyme', () => {
  const chaton = PREPARED['262988'];
  assert.equal(chaton.name, 'CHATON');
  assert.match(chaton.bio20s, /Simon Cohen/);
  assert.doesNotMatch(chaton.bio20s, /vrai nom Siméo/);
});

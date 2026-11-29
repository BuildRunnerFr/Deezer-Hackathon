// Lot trajet : la playlist du voyage garde la mosaïque des 4 pochettes du socle, jamais l'image de la galaxie
// (Nicolas, 29 nov. 10 h). Une playlist enregistrée avec l'ancienne image repasse en mosaïque au chargement.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

globalThis.window ??= {addEventListener() {}, removeEventListener() {}};
const {dropGalaxyCovers} = await import('../public/agent/socle.js');

test('les playlists de voyage à l’image de la galaxie repassent en mosaïque ; les autres pochettes restent', () => {
  const items = [
    {id: 'local-1', kind: 'voyage', cover: 'data:image/jpeg;base64,AAAA'},
    {id: 'local-2', kind: 'voyage', cover: ''},
    {id: 'local-3', kind: 'soiree', cover: 'data:image/jpeg;base64,BBBB'},
    {id: 'local-4', kind: 'voyage', cover: 'https://cdn-images.dzcdn.net/images/cover/x/500x500.jpg'},
  ];
  const patches = [];
  const api = {list: () => items, update: (id, patch) => patches.push([id, patch])};
  assert.equal(dropGalaxyCovers(api), 1);
  assert.deepEqual(patches, [['local-1', {cover: ''}]]);
  assert.equal(dropGalaxyCovers(undefined), 0);
});

test('la création ne passe plus de capture de la galaxie, seulement une pochette vide', () => {
  const src = readFileSync(new URL('../public/agent/socle.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /toDataURL|snapshot\(/);
  assert.match(src, /kind: 'voyage', cover: '' \}/);
});

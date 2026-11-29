// Lot trajet : la playlist du voyage garde la mosaïque des 4 pochettes du socle, jamais l'image de la galaxie
// (Nicolas, 29 nov. 10 h). Une playlist enregistrée avec l'ancienne image repasse en mosaïque au chargement.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

globalThis.window ??= {addEventListener() {}, removeEventListener() {}};
const {dropGalaxyCovers, arrivalCover, viaRelay} = await import('../public/agent/socle.js');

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

test('la pochette de la playlist est celle du titre d’arrivée (jamais la galaxie) ; sans pochette, la mosaïque', () => {
  const src = readFileSync(new URL('../public/agent/socle.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /toDataURL|snapshot\(/);
  assert.match(src, /kind: 'voyage', cover: viaRelay\(dz, arrivalCover\(list\)\) \}/);
  const md5 = '0123456789abcdef0123456789abcdef';
  assert.equal(arrivalCover([{id: 1}, {id: 2, album: {md5}}]), `https://cdn-images.dzcdn.net/images/cover/${md5}/500x500-000000-80-0-0.jpg`);
  assert.equal(arrivalCover([{id: 1, coverUrl: 'https://a/1.jpg'}, {id: 2, coverUrl: 'https://a/2.jpg'}]), 'https://a/2.jpg');
  assert.equal(arrivalCover([{id: 2, album: {}}]), '');
  assert.equal(arrivalCover([]), '');
});

test('la pochette passe par le relais du socle (CSP) ; une ancienne adresse directe du CDN est convertie', () => {
  const dz = {data: {img: (u) => `/socle/img?u=${encodeURIComponent(u)}`}};
  const cdn = 'https://cdn-images.dzcdn.net/images/cover/abc/500x500-000000-80-0-0.jpg';
  assert.equal(viaRelay(dz, cdn), `/socle/img?u=${encodeURIComponent(cdn)}`);
  assert.equal(viaRelay(dz, ''), '');
  assert.equal(viaRelay({}, cdn), cdn);
  const patches = [];
  const api = {list: () => [{id: 'v', kind: 'voyage', cover: cdn}, {id: 's', kind: 'soiree', cover: cdn}], update: (id, patch) => patches.push([id, patch])};
  dropGalaxyCovers(api, (u) => viaRelay(dz, u));
  assert.deepEqual(patches, [['v', {cover: viaRelay(dz, cdn)}]]);
});

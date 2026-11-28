import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {has, neighbors, similarity} from '../src/embeddings/index.ts';

const dir = mkdtempSync(join(tmpdir(), 'embeddings-'));
test.after(() => rmSync(dir, {recursive: true, force: true}));

test('mode vide : sans fichier, has → false, neighbors → [], similarity → null', async () => {
  process.env.EMBEDDINGS_FILE = join(dir, 'absent.json');
  assert.equal(has(1), false);
  assert.deepEqual(await neighbors([1, 2], 5), []);
  assert.deepEqual(await similarity([1, 2], [3]), [[null], [null]]);
});

test('avec un fichier de vecteurs : cosinus exact, exclusion, tri, null pour un inconnu', async () => {
  const file = join(dir, 'vectors.json');
  // 1 et 2 orthogonaux ; 3 à 45° des deux ; 4 = 1 étiré (même direction) ; 5 opposé à 1 ; "x" et 6 (mauvaise taille) ignorés.
  writeFileSync(file, JSON.stringify({version: 1, dim: 2, vectors: {1: [1, 0], 2: [0, 1], 3: [1, 1], 4: [3, 0], 5: [-1, 0], x: [1, 1], 6: [1]}}));
  process.env.EMBEDDINGS_FILE = file;

  assert.equal(has(1), true);
  assert.equal(has(6), false);
  assert.equal(has(99), false);

  const sim = await similarity([1, 3], [2, 4, 99]);
  assert.equal(sim[0][0], 0);
  assert.ok(Math.abs(sim[0][1]! - 1) < 1e-12);
  assert.equal(sim[0][2], null);
  assert.ok(Math.abs(sim[1][0]! - Math.SQRT1_2) < 1e-12);
  assert.deepEqual(await similarity([99], [1]), [[null]]);

  // Voisins de 1 : 4 (cos 1), 3 (cos 0,707), 2 (cos 0), 5 (cos -1) ; 1 lui-même exclu.
  const n = await neighbors([1], 10);
  assert.deepEqual(n.map((x) => x.trackId), [4, 3, 2, 5]);
  assert.ok(Math.abs(n[0].score - 1) < 1e-12);
  assert.ok(Math.abs(n[1].score - Math.SQRT1_2) < 1e-12);

  // Moyenne de 1 et 2 = direction de 3 ; les titres donnés sont exclus ; k tronque ; un inconnu en entrée est ignoré.
  const m = await neighbors([1, 2, 99], 2);
  assert.deepEqual(m.map((x) => x.trackId), [3, 4]);
  assert.ok(Math.abs(m[0].score - 1) < 1e-12);
  assert.deepEqual(await neighbors([99], 3), []);
});

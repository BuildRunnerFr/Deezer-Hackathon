// Voisins par les embeddings du dataset (scripts/map/near.mjs), utilisés par la mise en page de la carte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nearestPairs, readVectors } from '../scripts/map/near.mjs';

test('nearestPairs garde les k plus proches au-dessus du seuil, sans doublon', () => {
  const items = [
    { key: 1, vector: [1, 0, 0] }, { key: 2, vector: [0.9, 0.1, 0] }, { key: 3, vector: [0.8, 0.2, 0] },
    { key: 4, vector: [0, 1, 0] }, { key: 5, vector: [0, 0, 1] },
  ];
  const pairs = nearestPairs(items, 1, 0.5);
  assert.deepEqual(pairs.map(([a, b]) => `${a}-${b}`).sort(), ['1-2', '2-3']);
  assert.ok(pairs.every(([a, b, s]) => a < b && s >= 0.5 && s <= 1 + 1e-9));
  assert.deepEqual(nearestPairs(items, 3, 0.999), []);
});

test('readVectors lit le format du lot embeddings, null sans fichier', () => {
  const dir = mkdtempSync(join(tmpdir(), 'near-'));
  try {
    assert.equal(readVectors(join(dir, 'absent.json')), null);
    const file = join(dir, 'vectors.json');
    writeFileSync(file, JSON.stringify({ version: 1, dim: 2, vectors: { '3135553': [0.1, 0.2] } }));
    assert.deepEqual([...readVectors(file)], [[3135553, [0.1, 0.2]]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Lot humeur (#28) : les calculs de l'arc dessiné (sans navigateur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackPoints, scales, nearest, MARGIN } from '../public/mood/arc.js';

const plan = {
  duration_s: 600, arc: { duration_min: 10 },
  tracks: [{ at: 0, mood: { v: 0, a: 0.2 } }, { at: 240, mood: { v: 0.5, a: 0.6 } }, { at: 420, mood: { v: 1, a: 1 } }],
};

test('un point par titre, au milieu de son temps d’écoute', () => {
  assert.deepEqual(trackPoints(plan).map((p) => p.minute), [2, 5.5, 8.5]);
});

test('échelles : le temps de gauche à droite, 1 en haut ; le titre le plus proche du pointeur', () => {
  const s = scales(plan, 600, 260);
  assert.equal(s.x(0), MARGIN.left);
  assert.equal(s.x(10), 600 - MARGIN.right);
  assert.equal(s.y(1), MARGIN.top);
  assert.ok(s.y(0) > s.y(1));
  assert.equal(s.minuteAt(s.x(5)), 5);
  assert.equal(s.minuteAt(-50), 0);
  assert.equal(nearest(trackPoints(plan), 6).i, 1);
});

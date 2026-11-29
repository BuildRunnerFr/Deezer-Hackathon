// Lot trajet : la recette du voyage du pitch (src/plan/recette.ts), qui refait data/trajet-demo.json depuis une liste
// écrite à la main, avec une carte réduite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fromRecipe, toRecipe, PITCH_STOPS, type RecipeTrack} from '../src/plan/recette.ts';
import {DEMO_ARRIVAL} from '../src/plan/figes.ts';
import type {Graph} from '../src/plan/graph.ts';

const nodes = [1, 2, 3, 4, 5].map((id) => ({id, n: `A${id}`, x: id, y: -id, g: 0, s: `Zone ${id}`, f: id * 100}));
const graph = {nodes, byArtist: new Map(nodes.map((n, i) => [n.id, i]))} as unknown as Graph;
const recipe = (): RecipeTrack[] => [
  {id: 10, artistId: 1, title: 'T1', artist: 'A1', why: 'On part de Paris.', stop: 'Paris'},
  {id: 20, artistId: 2, title: 'T2', artist: 'A2', why: "L'invité du titre précédent.", stop: 'drill UK'},
  {id: 30, artistId: 3, title: 'T3', artist: 'A3', why: 'A3 n’a que 300 fans.', stop: 'samba', underground: true, verified: {source: 'Wikidata'}},
  {id: 40, artistId: 4, title: 'T4', artist: 'A4', why: 'Funk.'},
  {id: DEMO_ARRIVAL, artistId: 5, title: 'Menina de Vermelho', artist: 'MC Menor JP', why: 'Arrivée.', stop: 'São Paulo'},
];

test('recette valable : fans et position viennent de la carte, arrêts et arrivée posés, aller-retour identique', () => {
  const {plan, warnings} = fromRecipe(recipe(), graph);
  assert.deepEqual(warnings, []);
  assert.equal(plan.tracks[2].fans, 300);
  assert.equal(plan.tracks.at(-1)!.arrival, true);
  assert.deepEqual(plan.stops.map((s) => s.label), PITCH_STOPS);
  assert.deepEqual(plan.stops.map((s) => s.role), ['from', 'via', 'via', 'to']);
  assert.deepEqual(fromRecipe(toRecipe(plan), graph, plan).plan, plan);
});

test('refusée : Menina pas en dernier, aucun peu connu vérifié, arrêts que la voix ne dit pas, artiste absent de la carte', () => {
  const cases: [(r: RecipeTrack[]) => void, RegExp][] = [
    [(r) => r.reverse(), /Menina de Vermelho/],
    [(r) => { delete r[2].underground; }, /peu connu vérifié/],
    [(r) => { r[1].stop = 'Londres'; }, /arrêts/],
    [(r) => { r[3].artistId = 99; }, /pas sur la carte/],
    [(r) => { r[3].why = ''; }, /« why » manque/],
  ];
  for (const [change, error] of cases) {
    const r = recipe();
    change(r);
    assert.throws(() => fromRecipe(r, graph), error);
  }
});

test('à relire : un nombre de fans qui ne colle plus, une raison qui parle d’un voisin qui a changé', () => {
  const before = fromRecipe(recipe(), graph).plan;
  const r = recipe();
  r[2].why = 'A3 n’a que 107 fans.';
  [r[1], r[3]] = [r[3], r[1]];
  r[1].stop = 'drill UK'; delete r[3].stop;
  const {warnings} = fromRecipe(r, graph, before);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /107 fans, la carte en compte 300/);
  assert.match(warnings[1], /\(A2\).*voisins ont changé/);
});

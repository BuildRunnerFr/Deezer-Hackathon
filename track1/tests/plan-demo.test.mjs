// Le trajet de la phrase de démo (lot trajet #11) : la version validée par Nicolas, que l'étape 3 du fil suppose.
// Ce test échoue si une fusion fait de nouveau passer la phrase de démo par un autre calcul (composition par blocs,
// clé changée) : il faut alors Gina García au dernier tiers, l'arrivée sur Menina de Vermelho, un chemin qui suit les
// liens Deezer, et le même résultat à chaque appel.
// La partie sur la vraie carte demande data/map et data/trajet-demo.json (archive de la release donnees-demo).
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {parse, handle} from '../public/agent/agent.js';
import {isDemoTrip, DEMO_ARRIVAL} from '../src/plan/figes.ts';
import {createPlanRoutes} from '../src/plan/routes.ts';
import {dataDir, mapPath, loadGraph} from '../src/plan/graph.ts';
import {PITCH_STOPS} from '../src/plan/recette.ts';

const PHRASES = [
  'Je pars de Paris et je rejoins mes potes à São Paulo. Fais-moi une playlist pour le voyage.',
  'Fais-moi une playlist pour mon voyage à São Paulo',
  'fais moi une playlist pour aller à São Paulo stp',
];
const args = (phrase) => handle({intent: parse(phrase)}).calls[0].args;
const url = (a) => {
  const q = new URLSearchParams({from: a.from});
  for (const v of a.via) q.append('via', v);
  q.set('to', a.to);
  if (a.end) q.set('end', String(a.end));
  return new URL(`http://localhost/plan/api/plan?${q}`);
};

test('la phrase de démo et ses variantes demandent le trajet de démo, les autres voyages non', () => {
  for (const phrase of PHRASES) {
    const a = args(phrase);
    assert.ok(isDemoTrip({...a, avoid: a.avoid ?? []}), `${phrase} → ${JSON.stringify(a)}`);
    assert.equal(a.end, DEMO_ARRIVAL);
  }
  assert.ok(!isDemoTrip({from: 'jazz', via: [], to: 'techno', avoid: []}));
  assert.ok(!isDemoTrip({from: 'Paris', via: ['drill UK', 'samba'], to: 'São Paulo', avoid: [], start: 12}));
  assert.ok(!isDemoTrip({from: 'Paris', via: ['drill UK', 'samba'], to: 'São Paulo', avoid: [], minutes: 20}));
});

test('la route sert le trajet de démo gardé, sans recalculer', async () => {
  const kept = {tracks: [{id: 1, artistId: 1}], artistIds: [1], stops: [], minutes: 1, askedMinutes: 1};
  const handleRoute = createPlanRoutes({graph: () => ({}), verify: async () => new Map(), own: null, mapZone: null, demo: {get: () => kept, put: () => assert.fail('pas de recalcul')}});
  const reply = await handleRoute('/plan/api/plan', url(args(PHRASES[1])));
  assert.equal(reply?.status, 200);
  assert.equal(reply?.data, kept);
});

const real = existsSync(mapPath()) && existsSync(join(dataDir(), 'trajet-demo.json'));
// Le trajet gardé peut être calculé ou composé à la main (recette d'Ethan, src/plan/figer-trajet.ts) : on vérifie ce
// que la démo suppose, pas le chemin lui-même.
test('sur la vraie carte : le trajet gardé, identique pour chaque phrase, arrêts dits par la voix, Menina en dernier, un peu connu vérifié', {skip: real ? false : 'data/map ou data/trajet-demo.json absent (gh release download donnees-demo)'}, async () => {
  const graph = loadGraph();
  const handleRoute = createPlanRoutes({own: null, mapZone: null});
  const first = (await handleRoute('/plan/api/plan', url(args(PHRASES[0])))).data;
  for (const phrase of PHRASES.slice(1)) assert.deepEqual((await handleRoute('/plan/api/plan', url(args(phrase)))).data, first);
  const tracks = first.tracks;
  assert.equal(tracks.at(-1).id, DEMO_ARRIVAL);
  assert.ok(tracks.some((t) => t.underground && t.verified?.source), 'un artiste peu connu vérifié pour l\'étape 3');
  assert.ok(tracks.every((t) => graph.byArtist.has(t.artistId) && t.why), 'chaque artiste sur la carte, chaque titre avec sa raison');
  assert.deepEqual(first.stops.map((s) => s.label), PITCH_STOPS);
});

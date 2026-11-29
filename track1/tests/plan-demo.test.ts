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

const PHRASES = [
  'Je pars de Paris et je rejoins mes potes à São Paulo. Fais-moi une playlist pour le voyage.',
  'Fais-moi une playlist pour mon voyage à São Paulo',
  'fais moi une playlist pour aller à São Paulo stp',
];
const GINA = 13191619, ABOU = 4775444;
const args = (phrase: string) => handle({intent: parse(phrase)}).calls[0].args;
const url = (a: {from: string; via: string[]; to: string; end?: number}) => {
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
  const kept = {tracks: [{id: 1, artistId: 1}], artistIds: [1], stops: [], minutes: 1, askedMinutes: 1} as any;
  const handleRoute = createPlanRoutes({graph: () => ({}) as any, verify: async () => new Map(), own: null, mapZone: null, demo: {get: () => kept, put: () => assert.fail('pas de recalcul')}});
  const reply = await handleRoute('/plan/api/plan', url(args(PHRASES[1])));
  assert.equal(reply?.status, 200);
  assert.equal(reply?.data, kept);
});

const real = existsSync(mapPath()) && existsSync(join(dataDir(), 'trajet-demo.json'));
test('sur la vraie carte : Gina García à l\'arrivée, Abou Tall, Menina en dernier, chemin qui suit Deezer, identique à chaque appel', {skip: real ? false : 'data/map ou data/trajet-demo.json absent (gh release download donnees-demo)'}, async () => {
  const graph = loadGraph();
  const handleRoute = createPlanRoutes({own: null, mapZone: null});
  const first = (await handleRoute('/plan/api/plan', url(args(PHRASES[0]))))!.data as any;
  for (const phrase of PHRASES.slice(1)) assert.deepEqual((await handleRoute('/plan/api/plan', url(args(phrase))))!.data, first);
  const tracks = first.tracks as {id: number; artistId: number; underground?: true; verified?: unknown; arrival?: true}[];
  const gina = tracks.findIndex((t) => t.artistId === GINA);
  assert.ok(gina >= tracks.length * 2 / 3, `Gina García au rang ${gina + 1} sur ${tracks.length}`);
  assert.ok(tracks[gina].underground && tracks[gina].verified);
  assert.ok(tracks.some((t) => t.artistId === ABOU && t.underground));
  assert.equal(tracks.at(-1)!.id, DEMO_ARRIVAL);
  // Chemin continu : au moins 85 % des pas suivent un lien Deezer (le trajet validé en a 27 sur 30 ; la composition
  // par blocs en avait 8 sur 12, avec des sauts d'un bout à l'autre de la galaxie).
  const idx = tracks.map((t) => graph.byArtist.get(t.artistId)).filter((i): i is number => i !== undefined);
  let linked = 0;
  for (let k = 1; k < idx.length; k++) if (graph.adj[idx[k - 1]].has(idx[k])) linked++;
  assert.ok(linked / (idx.length - 1) >= 0.85, `${linked} liens Deezer sur ${idx.length - 1} pas`);
});

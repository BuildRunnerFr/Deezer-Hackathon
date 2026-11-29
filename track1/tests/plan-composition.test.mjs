// La composition par blocs (#31) d'un voyage Paris → drill UK → samba, à partir de la phrase dite (la phrase de démo
// elle-même est servie par le trajet de démo figé, voir figes.ts et tests/plan-demo.test.ts), sur une mini-galaxie inventée où le plus
// court chemin passe par la pop et la variété : chaque escale a sa part, rien d'autre n'entre, Menina finit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGraph} from '../src/plan/graph.ts';
import {plan} from '../src/plan/plan.ts';
import {shares, MIN_SHARE} from '../src/plan/compose.ts';
import {ARRIVAL_TRACK} from '../src/plan/tracks.ts';
import {frozenKey} from '../src/plan/figes.ts';
import {parse, handle} from '../public/agent/agent.js';

const PHRASE = 'je pars de Paris, je finis en samba, en passant par la drill UK';
const DISTRICTS = ['Rap parisien', 'Rap français', 'Variété française', 'Pop', 'Drill UK', 'Samba', 'Bossa Nova', 'Funk brésilien'];
const nodes = [];
const add = (district, count, names = []) => {
  for (let k = 0; k < count; k++) {
    const id = nodes.length + 1;
    nodes.push({id, n: names[k] || `${district} ${k + 1}`, x: id * 10, y: 0, g: 0, s: district, f: 900_000 - id * 100, t: `Titre ${id}`, tid: id * 10});
  }
};
add('Rap parisien', 4); add('Rap français', 6); add('Variété française', 6); add('Pop', 6);
add('Drill UK', 7, ['Rappeur US', 'Central Cee', 'Dave', 'Headie One', 'Digga D']);
add('Samba', 6, ['Pagode très suivi', 'Cartola', 'Paulinho da Viola', 'Zeca Pagodinho']);
add('Bossa Nova', 3);
nodes.push({id: ARRIVAL_TRACK.artistId, n: ARRIVAL_TRACK.artist, x: 999, y: 0, g: 0, s: 'Funk brésilien', f: 9605, t: ARRIVAL_TRACK.title, tid: ARRIVAL_TRACK.id});
// Un underground de la samba, relié à un artiste de la samba.
const gem = {id: 500, n: 'Perle', x: 500, y: 0, g: 0, s: 'Samba', f: 4_000, t: 'Titre perle', tid: 5000};
nodes.push(gem);
const at = (name) => nodes.findIndex((n) => n.n === name);
const chain = nodes.slice(0, -2).map((_, i) => [i, i + 1]);
const graph = buildGraph({
  genres: ['Musique'], continents: [{name: 'Musique', x: 0, y: 0, n: nodes.length}],
  districts: DISTRICTS.map((name) => ({name, x: nodes.find((n) => n.s === name).x, y: 0, n: 1, genre: 'Musique'})),
  nodes, links: [...chain, [at('Perle'), at('Cartola')]],
});
const deps = {graph, compose: true, tracks: async (id) => (id === ARRIVAL_TRACK.id ? ARRIVAL_TRACK : null), verify: async (ids) => new Map(ids.filter((id) => id === gem.id).map((id) => [id, {human: true, source: 'Wikidata'}]))};

const spoken = () => handle({text: PHRASE, intent: parse(PHRASE)}).calls[0].args;
const family = {paris: ['Rap parisien', 'Rap français'], drill: ['Drill UK'], samba: ['Samba', 'Bossa Nova']};
const district = (artistId) => graph.nodes[graph.byArtist.get(artistId)].s;

for (const minutes of [undefined, 15, 45, 60, 100]) {
  test(`le voyage composé Paris → samba (${minutes ?? 'sans durée'}) : chaque escale a au moins 25 %, rien hors genre, Menina en dernier`, async () => {
    const r = await plan({...spoken(), minutes}, deps);
    const where = r.tracks.map((t) => district(t.artistId));
    for (const [name, districts] of Object.entries(family)) {
      const share = where.filter((d) => districts.includes(d)).length / r.tracks.length;
      assert.ok(share >= MIN_SHARE, `${name} : ${Math.round(share * 100)} % de ${r.tracks.length} titres`);
    }
    // Les seuls titres hors des trois genres : le son d'arrivée.
    assert.deepEqual(where.filter((d) => !Object.values(family).flat().includes(d)), ['Funk brésilien']);
    assert.equal(r.tracks.at(-1).id, ARRIVAL_TRACK.id);
    // Les blocs se suivent dans l'ordre dit : Paris, drill UK, samba.
    const order = where.slice(0, -1).map((d) => Object.keys(family).find((k) => family[k].includes(d)));
    assert.deepEqual([...new Set(order)], ['paris', 'drill', 'samba']);
    assert.equal(order.join(), [...order].sort((a, b) => Object.keys(family).indexOf(a) - Object.keys(family).indexOf(b)).join());
    assert.equal(new Set(r.tracks.map((t) => t.artistId)).size, r.tracks.length);
  });
}

test('les figures du genre passent avant les plus suivis, et un underground de la samba reste dans la samba', async () => {
  const r = await plan(spoken(), deps);
  const names = r.tracks.map((t) => t.artist);
  for (const name of ['Central Cee', 'Dave', 'Cartola', 'Zeca Pagodinho']) assert.ok(names.includes(name), name);
  assert.ok(!names.includes('Rappeur US') && !names.includes('Pagode très suivi'));
  const hidden = r.tracks.filter((t) => t.underground);
  assert.deepEqual(hidden.map((t) => t.artist), ['Perle']);
  assert.match(hidden[0].why, /Deezer rapproche sa musique de celle de Cartola/);
  assert.deepEqual(r.stops.map((s) => s.label), ['Paris', 'drill UK', 'samba']);
  assert.match(r.tracks.at(-1).why, /^On finit sur Menina de Vermelho/);
});

test('sans la composition, l’ancien chemin passait par la variété : le filtre vient bien d’elle', async () => {
  const r = await plan(spoken(), {...deps, compose: false});
  assert.ok(r.tracks.some((t) => district(t.artistId) === 'Variété française'));
});

test('les parts, et un trajet figé avant la composition qui n’est plus resservi', () => {
  for (const [target, blocks] of [[9, 3], [14, 3], [30, 3], [9, 2]]) {
    const sizes = shares(target, blocks, 1, 30);
    const total = sizes.reduce((a, b) => a + b, 1);
    assert.ok(sizes.every((n) => n / total >= MIN_SHARE), `${target}/${blocks} → ${sizes}`);
  }
  assert.match(frozenKey({from: 'Paris', via: ['drill UK', 'samba'], to: 'São Paulo', avoid: []}), /"v2"/);
});

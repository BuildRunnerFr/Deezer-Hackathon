import test from 'node:test';
import assert from 'node:assert/strict';
import {mix, composeMix, graphProximity, orderRoute, de, listFr} from '../src/room/mix.ts';
import type {ArtistRef, Catalog, Member, MixResult, Seed, Track} from '../src/room/types.ts';

// Un petit monde d'artistes écrit à la main : nom → similaires, dans l'ordre (le plus proche d'abord).
type World = Record<string, string[]>;

function fakeCatalog(world: World, opts: {noPreview?: string[]; failRelated?: string[]; failTop?: string[]} = {}) {
  const names = [...new Set([...Object.keys(world), ...Object.values(world).flat()])];
  const idOf = new Map(names.map((n, i) => [n, i + 1]));
  const ref = (n: string): ArtistRef => ({id: idOf.get(n)!, name: n});
  const nameOf = (id: number) => names[id - 1];
  const track = (n: string, k = 0): Track => ({
    id: idOf.get(n)! * 100 + k,
    title: `${n} ${k ? 'face Q' : 'tube'}`,
    artist: ref(n),
    album: {id: idOf.get(n)!, title: `Album de ${n}`, cover: 'https://cdn/cover.jpg'},
    preview: opts.noPreview?.includes(n) ? '' : `https://cdnt-preview.dzcdn.net/${n}.mp3`,
    duration: 180,
  });
  const calls = {related: 0, top: 0};
  const catalog: Catalog = {
    search: async () => [],
    track: async () => null,
    relatedArtists: async id => {
      calls.related++;
      if (opts.failRelated?.includes(nameOf(id))) throw new Error('Deezer injoignable');
      return (world[nameOf(id)] ?? []).map(ref);
    },
    topTracks: async id => {
      calls.top++;
      if (opts.failTop?.includes(nameOf(id))) throw new Error('Deezer injoignable');
      return [track(nameOf(id)), track(nameOf(id), 1)];
    },
  };
  return {catalog, calls, ref, track, nameOf};
}

const ines: Member = {id: 'i', name: 'Inès', color: '#f00'};
const sam: Member = {id: 's', name: 'Sam', color: '#0f0'};
const leo: Member = {id: 'l', name: 'Léo', color: '#00f'};

/** Distance en sauts dans le monde (liens lus dans les deux sens), pour vérifier que les phrases ne mentent pas. */
function hops(world: World, a: string, b: string): number {
  const adj = new Map<string, Set<string>>();
  const link = (x: string, y: string) => (adj.get(x) ?? adj.set(x, new Set()).get(x)!).add(y);
  for (const [x, ys] of Object.entries(world)) for (const y of ys) (link(x, y), link(y, x));
  let frontier = new Set([a]);
  const seen = new Set([a]);
  for (let d = 0; d <= 3; d++) {
    if (frontier.has(b)) return d;
    const next = new Set<string>();
    for (const x of frontier) for (const y of adj.get(x) ?? []) if (!seen.has(y)) (seen.add(y), next.add(y));
    frontier = next;
  }
  return Infinity;
}

/** Vérifie chaque titre ajouté : il rejoint un membre si et seulement s'il est à deux sauts au plus d'un de ses sons. */
function assertHonest(r: MixResult, world: World, seeds: Seed[], members: Member[]) {
  for (const p of r.playlist.filter(p => !p.seed)) {
    for (const m of members) {
      const own = seeds.filter(s => s.memberId === m.id);
      if (!own.length) continue;
      const near = own.some(s => hops(world, p.track.artist.name, s.track.artist.name) <= 2);
      assert.equal(p.memberIds.includes(m.id), near, `${p.track.artist.name} / ${m.name} : ${p.reason}`);
      assert.equal(p.reason.includes(m.name) || p.reason.startsWith('Pour tout le monde'), near, p.reason);
    }
    // Chaque « voisin de X » cité est un similaire direct.
    for (const m of p.reason.matchAll(/voisin ((?:(?:de |d’)[^,]+?)(?: et (?:de |d’)[^,]+?)*)(?:,|$)/g))
      for (const name of m[1].split(' et ').map(s => s.replace(/^(de |d’)/, '')))
        assert.equal(hops(world, p.track.artist.name, name), 1, `« voisin de ${name} » faux dans « ${p.reason} »`);
  }
}

// Inès aime P, Sam aime Q. P et Q ont chacun beaucoup de similaires à eux seuls, et un seul en commun, X, mal classé.
const twoWorlds: World = {
  P: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'X'],
  Q: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'X'],
};

test('moindre misère : le pont entre deux membres passe avant l’artiste adoré d’un seul', async () => {
  const w = fakeCatalog(twoWorlds);
  const seeds: Seed[] = [{track: w.track('P'), memberId: 'i'}, {track: w.track('Q'), memberId: 's'}];
  const r = await mix(seeds, [ines, sam], w.catalog);
  const x = r.playlist.find(p => p.track.artist.name === 'X');
  assert.ok(x, 'le pont X est dans la playlist');
  assert.deepEqual(x.memberIds.sort(), ['i', 's']);
  assert.equal(x.reason, 'Entre Inès et Sam : voisin de P et de Q');
  // Trois places pour six candidats : X en prend une, alors que P1 à P4 sont mieux classés chez P.
  const graph = new Map([[w.ref('P').id, twoWorlds.P.map(w.ref)], [w.ref('Q').id, twoWorlds.Q.map(w.ref)]]);
  const small = await composeMix(seeds, [ines, sam], ['P1', 'P2', 'P3', 'P4', 'Q1', 'X'].map(w.ref), graphProximity(graph), w.catalog, 3);
  const picked = small.playlist.filter(p => !p.seed).map(p => p.track.artist.name);
  assert.equal(picked.length, 3);
  assert.ok(picked.includes('X'), picked.join(', '));
  assert.ok(picked.includes('Q1'), 'Sam n’est pas oublié : ' + picked.join(', '));
  assert.equal(r.playlist.length, 12);
  assertHonest(r, twoWorlds, seeds, [ines, sam]);
});

test('un titre par artiste, sons de départ présents et marqués, route cohérente, extrait obligatoire', async () => {
  const w = fakeCatalog(twoWorlds, {noPreview: ['P1']});
  const seeds: Seed[] = [{track: w.track('P'), memberId: 'i'}, {track: w.track('Q'), memberId: 's'}];
  const r = await mix(seeds, [ines, sam], w.catalog);
  const artists = r.playlist.map(p => p.track.artist.id);
  assert.equal(new Set(artists).size, artists.length);
  assert.deepEqual(r.route, artists);
  const seedItems = r.playlist.filter(p => p.seed);
  assert.deepEqual(seedItems.map(p => p.track.id).sort(), seeds.map(s => s.track.id).sort());
  assert.deepEqual(seedItems.map(p => p.reason).sort(), ['Ajouté par Inès', 'Ajouté par Sam']);
  assert.equal(r.playlist[0].seed, true, 'le trajet part d’un son de départ');
  assert.ok(!artists.includes(w.ref('P1').id), 'P1 n’a pas d’extrait, il est sauté');
  assert.ok(r.playlist.every(p => p.track.preview));
});

test('l’ordre place le pont entre les sons des deux membres', async () => {
  const w = fakeCatalog(twoWorlds);
  const seeds: Seed[] = [{track: w.track('P'), memberId: 'i'}, {track: w.track('Q'), memberId: 's'}];
  const r = await mix(seeds, [ines, sam], w.catalog);
  const at = (n: string) => r.route.indexOf(w.ref(n).id);
  assert.ok(at('P') < at('X') && at('X') < at('Q'), `ordre : ${r.playlist.map(p => p.track.artist.name).join(' → ')}`);
  // Les titres de chaque membre restent groupés de son côté du pont.
  for (const n of ['P1', 'P2', 'P3']) if (at(n) >= 0) assert.ok(at(n) < at('X'), n);
  for (const n of ['Q1', 'Q2', 'Q3']) if (at(n) >= 0) assert.ok(at(n) > at('X'), n);
});

test('orderRoute : départ fixe, aucun titre perdu', () => {
  const prox = graphProximity(new Map());
  const items = [0, 1, 2, 3].map(i => ({artist: {id: i, name: String(i)}, affs: [{score: i / 3, link: null, seed: null}]}));
  const out = orderRoute([items[0], items[3], items[1], items[2]], prox);
  assert.deepEqual(out.map(x => x.artist.id), [0, 1, 2, 3]);
});

test('la phrase de synthèse ne ment pas quand un membre est isolé', async () => {
  const world: World = {...twoWorlds, R: ['R1', 'R2', 'R3']};
  const w = fakeCatalog(world);
  const seeds: Seed[] = [{track: w.track('P'), memberId: 'i'}, {track: w.track('Q'), memberId: 's'}, {track: w.track('R'), memberId: 'l'}];
  const r = await mix(seeds, [ines, sam, leo], w.catalog);
  assert.ok(!r.summary.includes('pour plaire à tout le monde'), r.summary);
  assert.match(r.summary, /1 titre fait le pont entre Inès et Sam\. Les goûts de Léo sont plus loin, la playlist leur fait une place à part\./);
  assert.ok(r.playlist.some(p => p.memberIds.includes('l') && !p.seed), 'Léo a quand même des titres pour lui');
  assertHonest(r, world, seeds, [ines, sam, leo]);
});

test('la phrase « pour plaire à tout le monde » seulement si chaque ajout rejoint chacun', async () => {
  const world: World = {P: ['X', 'Y', 'Z'], Q: ['Y', 'X', 'Z'], R: ['Z', 'X', 'Y']};
  const w = fakeCatalog(world);
  const seeds: Seed[] = [{track: w.track('P'), memberId: 'i'}, {track: w.track('Q'), memberId: 's'}, {track: w.track('R'), memberId: 'l'}];
  const r = await mix(seeds, [ines, sam, leo], w.catalog);
  assert.equal(r.summary, '6 titres pour plaire à tout le monde : chaque titre ajouté est à deux sauts au plus des goûts de chacun.');
  assert.ok(r.playlist.filter(p => !p.seed).every(p => p.reason.startsWith('Pour tout le monde : voisin de P, de Q et de R')));
  assertHonest(r, world, seeds, [ines, sam, leo]);
});

test('deux sauts : la phrase nomme l’artiste par lequel passe le lien', async () => {
  // Y est similaire de X, lui-même similaire de P : Y est à deux sauts de P.
  const world: World = {P: ['X'], X: ['Y'], Q: ['Y']};
  const w = fakeCatalog(world);
  const seeds: Seed[] = [{track: w.track('P'), memberId: 'i'}, {track: w.track('Q'), memberId: 's'}];
  const r = await mix(seeds, [ines, sam], w.catalog);
  const y = r.playlist.find(p => p.track.artist.name === 'Y');
  assert.equal(y?.reason, 'Entre Inès et Sam : voisin de Q, proche de P via X');
  assertHonest(r, world, seeds, [ines, sam]);

  // L'étape peut être un artiste de départ, qui n'apparaît dans aucune liste : elle est quand même nommée.
  const world2: World = {P: ['Q', 'Y'], Q: []};
  const w2 = fakeCatalog(world2);
  const r2 = await mix([{track: w2.track('P'), memberId: 'i'}, {track: w2.track('Q'), memberId: 's'}], [ines, sam], w2.catalog);
  assert.equal(r2.playlist.find(p => p.track.artist.name === 'Y')?.reason, 'Entre Inès et Sam : voisin de P, proche de Q via P');
});

test('cas limites : aucun son, artiste sans similaires, doublons, appels qui échouent', async () => {
  const w = fakeCatalog({...twoWorlds, Zed: []}, {failRelated: ['Q'], failTop: ['P1']});

  const empty = await mix([], [ines], w.catalog);
  assert.deepEqual(empty.playlist, []);
  assert.deepEqual(empty.route, []);
  assert.match(empty.summary, /Chacun ajoute un son/);

  const lonely = await mix([{track: w.track('Zed'), memberId: 'i'}], [ines], w.catalog);
  assert.equal(lonely.playlist.length, 1);
  assert.equal(lonely.playlist[0].seed, true);
  assert.match(lonely.summary, /1 titre pour l’instant/);

  // Le même titre ajouté deux fois par Inès et une fois par Sam : un seul item, deux noms.
  const dup = await mix(
    [{track: w.track('P'), memberId: 'i'}, {track: w.track('P'), memberId: 'i'}, {track: w.track('P'), memberId: 's'}],
    [ines, sam],
    w.catalog,
  );
  assert.equal(dup.playlist.filter(p => p.seed).length, 1);
  assert.equal(dup.playlist.find(p => p.seed)?.reason, 'Ajouté par Inès et Sam');

  // Les similaires de Q sont injoignables et le titre phare de P1 aussi : le mix continue sans eux.
  const r = await mix([{track: w.track('P'), memberId: 'i'}, {track: w.track('Q'), memberId: 's'}], [ines, sam], w.catalog);
  assert.ok(r.playlist.length >= 2);
  assert.ok(!r.playlist.some(p => p.track.artist.name === 'P1'));
  assert.ok(r.playlist.some(p => p.seed && p.track.artist.name === 'Q'));

  // Un seul membre : la playlist tourne autour de ses goûts et l'invite à faire venir les autres.
  const solo = await mix([{track: w.track('P'), memberId: 'i'}], [ines], w.catalog);
  assert.match(solo.summary, /autour des goûts d’Inès, à deux sauts au plus de ses sons/);
  assert.ok(solo.playlist.filter(p => !p.seed).every(p => p.reason.startsWith('Pour Inès : ')));

  // Un son d'un membre inconnu ne fait pas planter.
  const ghost = await mix([{track: w.track('P'), memberId: 'fantome'}], [], w.catalog);
  assert.equal(ghost.playlist[0].reason, 'Ajouté par Quelqu’un');
});

test('budget d’appels : au plus 30 demandes de similaires, et des titres phares seulement pour la liste courte', async () => {
  const world: World = {};
  for (const s of ['P', 'Q', 'R', 'D', 'E', 'F']) {
    world[s] = Array.from({length: 20}, (_, i) => `${s}${i}`);
    for (let i = 0; i < 20; i++) world[`${s}${i}`] = Array.from({length: 20}, (_, j) => `${s}${i}-${j}`);
  }
  const w = fakeCatalog(world);
  const seeds: Seed[] = ['P', 'Q', 'R', 'D', 'E', 'F'].map((s, i) => ({track: w.track(s), memberId: ['i', 's', 'l'][i % 3]}));
  await mix(seeds, [ines, sam, leo], w.catalog);
  assert.ok(w.calls.related <= 30, `${w.calls.related} appels de similaires`);
  assert.ok(w.calls.top <= 10, `${w.calls.top} appels de titres phares`);
});

test('petits outils de français', () => {
  assert.equal(de('Aya Nakamura'), 'd’Aya Nakamura');
  assert.equal(de('Daft Punk'), 'de Daft Punk');
  assert.equal(de('Inès'), 'd’Inès');
  assert.equal(listFr(['Inès']), 'Inès');
  assert.equal(listFr(['Inès', 'Sam', 'Léo']), 'Inès, Sam et Léo');
});

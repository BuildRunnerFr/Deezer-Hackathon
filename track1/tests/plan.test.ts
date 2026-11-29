// Planificateur du lot trajet sur une mini-galaxie inventée (aucune donnée Deezer dans le dépôt).
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGraph, type MapData} from '../src/plan/graph.ts';
import {resolve} from '../src/plan/zones.ts';
import {shortestPath} from '../src/plan/path.ts';
import {plan, why, PlanError} from '../src/plan/plan.ts';
import {createVerifier, type Verifier} from '../src/plan/humans.ts';
import {createPlanRoutes, serve} from '../src/plan/routes.ts';

// Deux îlots : le rap français (0 à 2) n'a aucun lien vers le reste, comme sur la vraie carte.
const node = (id: number, n: string, x: number, g: number, s: string, f: number) => ({id, n, x, y: 0, g, s, f, t: `Titre ${n}`, tid: id * 10});
const data: MapData = {
  genres: ['Rap', 'Jazz', 'Latino'],
  continents: [{name: 'Rap', x: 50, y: 0, n: 6}, {name: 'Jazz', x: 200, y: 0, n: 2}, {name: 'Latino', x: 300, y: 0, n: 3}],
  districts: [
    {name: 'Rap français', x: 0, y: 0, n: 3, genre: 'Rap'}, {name: 'Rap US', x: 100, y: 0, n: 3, genre: 'Rap'},
    {name: 'Jazz', x: 200, y: 0, n: 2, genre: 'Jazz'}, {name: 'Bossa Nova', x: 300, y: 0, n: 3, genre: 'Latino'},
  ],
  nodes: [
    node(1, 'Alpha', 0, 0, 'Rap français', 3_000_000),   // 0 : représentant du rap français
    node(2, 'Bravo', 20, 0, 'Rap français', 900_000),    // 1
    node(3, 'Charlie', 40, 0, 'Rap français', 400_000),  // 2
    node(4, 'Delta', 100, 0, 'Rap US', 5_000_000),       // 3 : représentant du rap US
    node(5, 'Echo', 130, 0, 'Rap US', 800_000),          // 4
    node(6, 'Foxtrot', 200, 0, 'Jazz', 700_000),         // 5
    node(7, 'Golf', 300, 0, 'Bossa Nova', 600_000),      // 6 : représentant de la bossa
    node(8, 'Hotel', 165, 0, 'Jazz', 12_000),            // 7 : underground, voisin d'Echo et de Foxtrot
    node(9, 'India', 170, 0, 'Jazz', 9_000),             // 8 : underground non vérifié
    node(10, 'Juliet', 250, 0, 'Bossa Nova', 300_000),   // 9
    node(11, 'Kilo', 280, 0, 'Bossa Nova', 200_000),     // 10
    node(12, 'Lima', 220, 0, 'Jazz', 5_000),             // 11 : underground de la liste du lot voix, voisin de Foxtrot et de Kilo
  ],
  links: [[0, 1], [1, 2], [3, 4], [4, 5], [5, 9], [9, 6], [4, 7], [7, 5], [4, 8], [8, 5], [9, 10], [10, 6], [5, 11], [11, 10]],
};
const graph = buildGraph(data);
const humans = (ids: number[]): Verifier => async (asked) => new Map(asked.filter((id) => ids.includes(id)).map((id) => [id, {human: true, source: 'Wikidata' as const}]));

test('une zone se résout en son artiste représentatif, avec les alias du langage courant', () => {
  assert.equal(resolve(graph, 'Paris')?.index, 0);
  assert.equal(resolve(graph, 'Paris')?.label, 'Paris');
  assert.equal(resolve(graph, 'samba')?.zone, 'Bossa Nova');
  assert.equal(resolve(graph, 'drill UK')?.zone, 'Rap US'); // repli tant que la carte n'a pas de drill UK
  assert.equal(resolve(graph, 'golf')?.kind, 'artist');
  assert.equal(resolve(graph, '6')?.index, 5);
  assert.equal(resolve(graph, 'polka'), null);
});

test('Dijkstra traverse les îlots par un saut sur la carte quand aucun lien Deezer ne mène à destination', () => {
  const path = shortestPath(graph, 0, 6)!;
  assert.deepEqual([path[0], path.at(-1)], [0, 6]);
  const hops = path.slice(1).map((v, k) => graph.adj[path[k]].has(v));
  assert.equal(hops.filter((linked) => !linked).length, 1, 'un seul saut hors des liens Deezer');
});

test('plan passe par les escales, glisse un underground vérifié et explique chaque titre par des faits vrais', async () => {
  const result = await plan({from: 'Paris', via: ['drill UK'], to: 'samba', minutes: 5}, {graph, verify: humans([8])});
  assert.deepEqual(result.stops.map((s) => s.zone), ['Rap français', 'Rap US', 'Bossa Nova']);
  assert.equal(result.tracks[0].artistId, 1);
  assert.equal(result.tracks.at(-1)!.artistId, 7);
  assert.ok(result.tracks.some((t) => t.stop === 'drill UK' && t.artistId === 4));
  const under = result.tracks.filter((t) => t.underground);
  assert.deepEqual(under.map((t) => t.artist), ['Hotel']);
  assert.match(under[0].why, /12 000 fans/);
  assert.match(under[0].why, /rapproche sa musique de celle de Echo et de Foxtrot/);
  assert.equal(under[0].verified?.source, 'Wikidata'); // la source reste dans le titre, plus dans la phrase dite
  assert.deepEqual(result.artistIds, result.tracks.map((t) => t.artistId));
  assert.equal(new Set(result.artistIds).size, result.artistIds.length, 'aucun artiste deux fois');
  // Un lien Deezer n'est affirmé que s'il existe : Delta suit Charlie par un saut, pas par un lien.
  const delta = result.tracks.find((t) => t.artistId === 4)!;
  assert.doesNotMatch(delta.why, /similaire à Charlie/);
  assert.equal(why(delta.id), delta.why);
});

test('sans fiche humaine, aucun artiste n’est présenté comme underground', async () => {
  const result = await plan({from: 'Paris', to: 'samba'}, {graph, verify: humans([])});
  assert.equal(result.tracks.filter((t) => t.underground).length, 0);
  const broken: Verifier = async () => { throw new Error('réseau'); };
  const offline = await plan({from: 'Paris', to: 'samba'}, {graph, verify: broken});
  assert.equal(offline.tracks.filter((t) => t.underground).length, 0);
});

test('plan respecte les artistes à éviter et refuse une zone inconnue', async () => {
  const result = await plan({from: 'Delta', to: 'Golf', avoid: ['Foxtrot']}, {graph, verify: humans([])});
  assert.ok(!result.artistIds.includes(6));
  await assert.rejects(plan({from: 'Paris', to: 'polka'}, {graph, verify: humans([])}), (e: unknown) => e instanceof PlanError && e.query === 'polka');
});

test('la vérification humaine lit Wikidata, se replie sur MusicBrainz et garde ses réponses', async () => {
  const calls: string[] = [];
  const fakeFetch = (async (url: string) => {
    calls.push(url);
    if (url.startsWith('https://query.wikidata.org/')) return new Response(JSON.stringify({results: {bindings: [{id: {value: '8'}, item: {value: 'http://www.wikidata.org/entity/Q1'}}]}}));
    if (url.includes('artist%2F9')) return new Response(JSON.stringify({relations: [{artist: {id: 'mb-9', type: 'Person'}}]}));
    return new Response('{}', {status: 404});
  }) as typeof fetch;
  const cachePath = `${process.env.TMPDIR || '/tmp'}/humains-test-${process.pid}.json`;
  const verify = createVerifier({cachePath, fetchImpl: fakeFetch, musicBrainzDelay: 0});
  const first = await verify([8, 9, 10]);
  assert.equal(first.get(8)?.source, 'Wikidata');
  assert.equal(first.get(9)?.source, 'MusicBrainz');
  assert.equal(first.get(10)?.human, false);
  const before = calls.length;
  await createVerifier({cachePath, fetchImpl: fakeFetch})([8, 9, 10]);
  assert.equal(calls.length, before, 'tout vient du cache');
});

test('la route /plan/api/plan répond en JSON', async () => {
  const routes = createPlanRoutes({graph: () => graph, verify: humans([8]), mapZone: null, own: null});
  const ok = await routes('/plan/api/plan', new URL('http://localhost:3000/plan/api/plan?from=Paris&via=drill%20UK&to=samba'));
  assert.equal(ok?.status, 200);
  const bad = await routes('/plan/api/plan', new URL('http://localhost:3000/plan/api/plan?from=Paris&to=polka'));
  assert.deepEqual(bad, {status: 400, data: {error: 'zone_inconnue', query: 'polka'}});
  assert.equal(await routes('/api/session', new URL('http://localhost:3000/')), null);
});

test('serve() répond pour le chargeur générique et laisse passer le reste', async () => {
  const root = new URL('../', import.meta.url).pathname;
  const fakeRes = () => { const r = {statusCode: 0, headers: {} as Record<string, string>, body: '', setHeader(k: string, v: string) { r.headers[k] = v; }, end(b: unknown) { r.body = String(b); }}; return r; };
  const res = fakeRes();
  const req = {method: 'GET'} as import('node:http').IncomingMessage;
  const other = await serve({path: '/api/session', url: new URL('http://localhost:3000/api/session'), req, res: res as never, root});
  assert.equal(other, false);
  const done = await serve({path: '/plan/api/why', url: new URL('http://localhost:3000/plan/api/why?id=abc'), req, res: res as never, root});
  assert.equal(done, true);
  assert.ok([404, 503].includes(res.statusCode));
});

test('un artiste de la liste du lot voix passe devant le choix du planificateur, s’il est vérifié', async () => {
  const deps = {graph, verify: humans([8, 9])};
  const chosen = await plan({from: 'Paris', via: ['drill UK'], to: 'samba'}, deps);
  assert.deepEqual(chosen.tracks.filter((t) => t.underground).map((t) => t.artist), ['Hotel']);
  const preferred = await plan({from: 'Paris', via: ['drill UK'], to: 'samba'}, {...deps, preferred: ['india']});
  assert.deepEqual(preferred.tracks.filter((t) => t.underground).map((t) => t.artist), ['India']);
  const unverified = await plan({from: 'Paris', via: ['drill UK'], to: 'samba'}, {graph, verify: humans([8]), preferred: ['India']});
  assert.deepEqual(unverified.tracks.filter((t) => t.underground).map((t) => t.artist), ['Hotel']);
});

test('la durée rendue est celle du trajet, pas celle demandée', async () => {
  const result = await plan({from: 'Paris', via: ['drill UK'], to: 'samba', minutes: 5}, {graph, verify: humans([8])});
  assert.equal(result.askedMinutes, 5);
  assert.equal(result.minutes, Math.round((result.tracks.length * 210) / 60));
  const under = result.tracks.find((t) => t.underground)!;
  assert.deepEqual(under.verified, {source: 'Wikidata'});
});

test('le voyage finit sur le titre d’arrivée, relié à la carte ou ajouté hors carte', async () => {
  const tracks = async (id: number) => (id === 999 ? {id: 999, title: 'Son du Brésil', artist: 'Inconnu', artistId: 4242, fans: 900} : {id, title: 'Autre titre de Golf', artist: 'Golf', artistId: 7});
  const off = await plan({from: 'Paris', via: ['drill UK', 'samba'], to: 'São Paulo', end: 999}, {graph, verify: humans([]), tracks});
  const last = off.tracks.at(-1)!;
  assert.deepEqual([last.id, last.artistId, last.offMap, last.arrival, last.stop], [999, 4242, true, true, 'São Paulo']);
  assert.match(last.why, /On arrive à São Paulo sur Son du Brésil de Inconnu, 900 fans/);
  assert.deepEqual(off.stops.map((s) => `${s.role}:${s.label}`), ['from:Paris', 'via:drill UK', 'via:samba', 'to:São Paulo']);
  assert.equal(off.artistIds.at(-1), 4242);
  const on = await plan({from: 'Paris', via: ['drill UK'], to: 'São Paulo', end: 555}, {graph, verify: humans([]), tracks});
  const end = on.tracks.at(-1)!;
  assert.deepEqual([end.id, end.artistId, end.title, end.offMap], [555, 7, 'Autre titre de Golf', undefined]);
});

test('un artiste de la liste du lot voix entre par un pont et reste entre deux étapes voisines', async () => {
  const plain = await plan({from: 'Delta', to: 'Golf'}, {graph, verify: humans([12]), preferred: []});
  assert.ok(!plain.tracks.some((t) => t.artist === 'Lima'));
  const bridged = await plan({from: 'Delta', to: 'Golf'}, {graph, verify: humans([12]), preferred: ['Lima']});
  const names = bridged.tracks.map((t) => t.artist);
  const k = names.indexOf('Lima');
  assert.deepEqual(names.slice(k - 1, k + 3), ['Foxtrot', 'Lima', 'Kilo', 'Juliet']);
  assert.match(bridged.tracks[k].why, /rapproche sa musique de celle de Foxtrot et de Kilo/);
  assert.equal(bridged.tracks[k].underground, true);
});

test('Claude local : sortie validée, route réservée à la page', async () => {
  const {validate, createUnderstand, systemPrompt} = await import('../src/plan/understand.ts');
  const {understandRoute} = await import('../src/plan/routes.ts');
  assert.deepEqual(validate('Voici : {"intent":"plan","from":"Jazz","via":[],"to":"Techno","minutes":20,"avoid":["Deep House"]}'), {intent: 'plan', from: 'Jazz', via: [], to: 'Techno', avoid: ['Deep House'], minutes: 20});
  assert.equal(validate('{"intent":"plan","from":"Jazz"}'), null);
  assert.equal(validate('{"intent":"rm -rf"}'), null);
  assert.equal(validate('pas de json'), null);
  assert.deepEqual(validate('{"intent":"fiche","extra":1}'), {intent: 'fiche'});
  assert.match(systemPrompt(graph), /Bossa Nova/);
  const seen: string[] = [];
  const run = createUnderstand({graph: () => graph, run: async (_p, input) => { seen.push(input); return '{"intent":"why"}'; }});
  const req = (body: string, headers: Record<string, string>) => Object.assign((async function* () { yield body; })(), {headers: {host: 'localhost:3000', ...headers}}) as never;
  assert.deepEqual(await understandRoute(req('{"text":"pourquoi ?"}', {'content-type': 'application/json'}), run), {status: 200, data: {intent: {intent: 'why'}, source: 'claude'}});
  assert.equal((await understandRoute(req('{"text":"x"}', {'content-type': 'application/json', origin: 'http://ailleurs.example'}), run)).status, 403);
  assert.equal((await understandRoute(req('text=x', {'content-type': 'application/x-www-form-urlencoded'}), run)).status, 415);
  assert.deepEqual(seen, ['pourquoi ?']);
});

test('une zone inconnue est traduite par Claude local, apprise, puis le calcul reprend', async () => {
  const {createZoneMapper} = await import('../src/plan/understand.ts');
  const {mkdtempSync, readFileSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const cachePath = `${mkdtempSync(`${tmpdir()}/lieux-`)}/lieux.json`;
  const asked: string[] = [];
  const mapZone = createZoneMapper({graph: () => graph, cachePath, run: async (_p, q) => { asked.push(q); return q === 'Zanzibar' ? '« Bossa Nova ».' : 'rien du tout'; }});
  const routes = createPlanRoutes({graph: () => graph, verify: humans([]), mapZone, own: null});
  const ok = await routes('/plan/api/plan', new URL('http://x/plan/api/plan?from=Alpha&to=Zanzibar'));
  assert.equal(ok?.status, 200);
  const data = ok?.data as {stops: {label: string; zone?: string}[]};
  assert.deepEqual(data.stops.at(-1), {...data.stops.at(-1), label: 'Zanzibar', zone: 'Bossa Nova'});
  assert.deepEqual(JSON.parse(readFileSync(cachePath, 'utf8')), {zanzibar: 'Bossa Nova'});
  await routes('/plan/api/plan', new URL('http://x/plan/api/plan?from=Alpha&to=Zanzibar'));
  assert.deepEqual(asked, ['Zanzibar']); // appris : pas de second appel
  const ko = await routes('/plan/api/plan', new URL('http://x/plan/api/plan?from=Alpha&to=Atlantide'));
  assert.deepEqual(ko, {status: 400, data: {error: 'zone_inconnue', query: 'Atlantide'}});
});

test('les zones comprises par Claude se disent en minuscules, sigles gardés', async () => {
  const {speakable} = await import('../src/plan/understand.ts');
  const r = speakable({intent: 'plan', from: 'Bossa Nova', via: ['Rap US'], to: 'Daft Punk', avoid: ['Jazz']}, graph);
  assert.deepEqual(r, {intent: 'plan', from: 'bossa nova', via: ['rap US'], to: 'Daft Punk', avoid: ['jazz']});
});

test("chaque artiste joue un titre dont il est l'artiste principal", async () => {
  const {createOwnTrack} = await import('../src/plan/tracks.ts');
  const {mkdtempSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = mkdtempSync(`${tmpdir()}/titres-`);
  const urls: string[] = [];
  // Le titre phare 20 de Bravo (id 2) est en réalité d'un autre artiste (99) ; son top donne un titre à lui, 21.
  const fetchImpl = (async (url: string) => {
    urls.push(url);
    const body = url.endsWith('/track/20') ? {id: 20, title: 'Titre Bravo', artist: {id: 99, name: 'Autre'}}
      : url.includes('/track/') ? {id: Number(url.split('/').pop()), title: 'x', artist: {id: Number(url.split('/').pop()) / 10, name: 'y'}}
      : {data: [{id: 77, title: 'Featuring', artist: {id: 99}}, {id: 21, title: 'Vrai titre de Bravo', artist: {id: 2}}]};
    return {ok: true, json: async () => body} as Response;
  }) as typeof fetch;
  const own = createOwnTrack({cachePath: `${dir}/a.json`, fetchImpl, lookup: (await import('../src/plan/tracks.ts')).createTrackLookup({cachePath: `${dir}/t.json`, fetchImpl})});
  assert.deepEqual(await own(2, 20), {id: 21, title: 'Vrai titre de Bravo'});
  assert.equal(await own(1, 10), null); // titre déjà bon : on le garde
  const n = urls.length;
  assert.deepEqual(await own(2, 20), {id: 21, title: 'Vrai titre de Bravo'});
  assert.equal(urls.length, n); // gardé en cache
  const result = await plan({from: 'Alpha', to: 'Charlie'}, {graph, verify: humans([]), own: async (artistId) => (artistId === 2 ? {id: 21, title: 'Vrai titre de Bravo'} : null)});
  const bravo = result.tracks.find((t) => t.artist === 'Bravo');
  assert.deepEqual([bravo?.id, bravo?.title], [21, 'Vrai titre de Bravo']);
});

test('sans underground dans le dernier tiers, un voisin peu suivi de la destination entre juste avant elle', async () => {
  const withMike = buildGraph({...data, nodes: [...data.nodes, node(13, 'Mike', 310, 2, 'Bossa Nova', 3_000)], links: [...data.links, [6, 12], [10, 12]]});
  const result = await plan({from: 'Rap US', to: 'Bossa Nova'}, {graph: withMike, verify: humans([8, 13]), preferred: []});
  const under = result.tracks.filter((t) => t.underground).map((t) => t.artist);
  assert.equal(under.at(-1), 'Mike');
  const k = result.tracks.findIndex((t) => t.artist === 'Mike');
  assert.equal(result.tracks[k + 1].artist, 'Golf', 'juste avant la destination');
  assert.ok(k >= Math.floor((result.tracks.length * 2) / 3), 'dans le dernier tiers');
  assert.match(result.tracks[k].why, /rapproche sa musique de celle de .*Golf/);
  const unverified = await plan({from: 'Rap US', to: 'Bossa Nova'}, {graph: withMike, verify: humans([8]), preferred: []});
  assert.ok(!unverified.tracks.some((t) => t.artist === 'Mike'), 'jamais sans confirmation humaine');
});

test('le nom exact d\'une zone s\'écrit en minuscules quelle que soit la casse reçue ; les mots de l\'auditeur restent', () => {
  assert.equal(resolve(graph, 'Rap Français')?.label, 'rap français');
  assert.equal(resolve(graph, 'rap US')?.label, 'rap US');
  assert.equal(resolve(graph, 'Paris')?.label, 'Paris');
});

test('trajet figé : le voyage du pitch est resservi tel quel, un calcul sans underground confirmé n\'est pas gardé', async () => {
  const {createFrozenPlans, frozenKey} = await import('../src/plan/figes.ts');
  const {mkdtempSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const {join} = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'figes-'));
  const graph = {byArtist: new Map([[1, 0], [2, 1]])} as any;
  const key = frozenKey({from: 'Paris', via: ['drill UK', 'samba'], to: 'São Paulo', avoid: [], end: 9});
  assert.ok(key);
  assert.equal(frozenKey({from: 'jazz', via: [], to: 'techno', avoid: []}), null);
  assert.equal(key, frozenKey({from: 'paris', via: ['Drill UK', 'Samba'], to: 'sao paulo', avoid: [], end: 9}));
  const t = (artistId: number, extra = {}) => ({id: artistId * 10, artistId, title: '', artist: '', why: '', fans: 1, x: 0, y: 0, ...extra});
  const degraded = {tracks: [t(1), t(2)], artistIds: [1, 2], stops: [], minutes: 1, askedMinutes: 1} as any;
  const full = {...degraded, tracks: [t(1), t(2, {underground: true, verified: {source: 'wikidata'}})]} as any;
  const a = createFrozenPlans({path: join(dir, 'p.json')});
  a.put(key!, degraded);
  assert.equal(a.get(key!, graph), null);
  a.put(key!, full);
  const b = createFrozenPlans({path: join(dir, 'p.json')}); // relu depuis le disque, comme au redémarrage
  assert.deepEqual(b.get(key!, graph), full);
  assert.equal(b.get(key!, {byArtist: new Map([[1, 0]])} as any), null); // un artiste absent de la carte locale : ignoré
});

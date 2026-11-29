// Tests de la mise en forme des fiches du lot « voix » (ticket #15) : première phrase courte, repli MusicBrainz honnête.
// Les cas « avant » sont des extraits Wikipédia réels relevés dans data/fiches le 29 nov. (audit des fiches en cache).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFiches, spokenBio, musicBrainzFiche, FIRST_SENTENCE_MAX, type Facts} from '../src/fiche/fiche.ts';

const first = (s: string) => (s.match(/^.*?[.!?](?=\s|$)/) || [s])[0];
// Chaque mot gardé vient de la source, dans le même ordre : la mise en forme ne fait que supprimer. Seule exception, le
// « et » d'une liste de métiers raccourcie (« A, B, C et D » → « A et B »), qui avance avec elle.
const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}’'-]+/gu) || [];
function onlyDeletes(source: string, out: string) {
  const src = words(source);
  let i = 0;
  for (const w of words(out).filter(w => w !== 'et')) {
    while (i < src.length && src[i] !== w) i++;
    assert.ok(i < src.length, `« ${w} » n'est pas dans la source, ou pas dans l'ordre : ${out}`);
    i++;
  }
}

const CASES: [string, string][] = [
  ["Angèle, mononyme d'Angèle Van Laeken, née le 3 décembre 1995 à Uccle, est une auteure-compositrice-interprète, musicienne, productrice, actrice et mannequin belge d'expression française.",
    "Angèle, née à Uccle, est une auteure-compositrice-interprète et musicienne belge d'expression française."],
  ['PNL est un duo de cloud rap français créé en 2008 et composé par les frères Andrieu: Ademo et N.O.S, de leurs vrais noms Tarik et Nabil Andrieu, nés respectivement le 26 décembre 1986 et le 25 avril 1989, originaires de la cité des Tarterêts à Corbeil-Essonnes.',
    'PNL est un duo de cloud rap français créé en 2008 et composé par les frères Andrieu: Ademo et N.O.S.'],
  ['Teddy Swims, de son vrai nom Jaten Collin Dimsdale, né le 25 septembre 1992 à Conyers dans l’État de Georgie, est un chanteur et auteur-compositeur-interprète américain, dont la musique mélange des genres tels que le R&B, la soul, la country et la pop.',
    'Teddy Swims, de son vrai nom Jaten Collin Dimsdale, est un chanteur et auteur-compositeur-interprète américain.'],
  ['Drake, de son nom complet Aubrey Drake Graham, né le 24 octobre 1986 à Toronto, est un rappeur, chanteur, compositeur, acteur et homme d’affaires canado-américain.',
    'Drake, né à Toronto, est un rappeur, chanteur, compositeur, acteur et homme d’affaires canado-américain.'],
  ["Ché Wolton Grant plus connu sous le nom d'AJ Tracey, né le 4 mars 1994 à Londres, est un rappeur, chanteur, auteur-compositeur et producteur de disques britannique indépendant.",
    "Ché Wolton Grant plus connu sous le nom d'AJ Tracey, né à Londres, est un rappeur et chanteur britannique indépendant."],
  ['Damso est un rappeur, chanteur, acteur et réalisateur congolais naturalisé belge, né le 10 mai 1992 à Kinshasa.',
    'Damso est un rappeur, chanteur, acteur et réalisateur congolais naturalisé belge, né à Kinshasa.'],
  ['Pierre-Alexandre Busson, dit Yuksek, né en 1977 à Reims, est un musicien de musique électronique, producteur et compositeur de musiques de film français.',
    'Pierre-Alexandre Busson, dit Yuksek, né en 1977 à Reims, est un musicien de musique électronique et producteur français.'],
  ['21 Savage, de son vrai nom Shéyaa Bin Abraham-Joseph, né le 22 octobre 1992 à Londres, est un rappeur et auteur-compositeur-interprète britannique émigré à Atlanta aux États-Unis.',
    '21 Savage est un rappeur et auteur-compositeur-interprète britannique émigré à Atlanta aux États-Unis.'],
  ['Ye depuis 2021, anciennement Kanye West, né le 8 juin 1977 à Atlanta (Géorgie), est un rappeur, chanteur, compositeur, réalisateur artistique, designer et directeur artistique américain originaire de Chicago, dans l\'Illinois.',
    'Ye depuis 2021, anciennement Kanye West, né à Atlanta, est un rappeur et chanteur américain originaire de Chicago.'],
  ['ASAP Rocky, , de son vrai nom Rakim Mayers, est un rappeur, chanteur, auteur-compositeur-interprète, mannequin, producteur, homme d’affaires, réalisateur et acteur américain, né le 3 octobre 1988 à New York.',
    'ASAP Rocky, de son vrai nom Rakim Mayers, est un rappeur et chanteur américain, né à New York.'],
];

test('spokenBio : première phrase courte et parlante, cas réels de l\'audit (avant → après)', () => {
  for (const [before, after] of CASES) {
    const out = spokenBio(before);
    assert.equal(out, after);
    assert.ok(first(out).length <= FIRST_SENTENCE_MAX, `${first(out).length} caractères : ${out}`);
    onlyDeletes(before, out);
  }
});

test('spokenBio : la suite de la bio reste intacte, une phrase déjà courte ne bouge pas', () => {
  const next = ' Il se fait connaître en 2021 avec la sortie des singles Day in the Life et Loading.';
  const out = spokenBio('Central Cee, de son vrai nom Oakley Neil Caesar-Su né le 4 juin 1998 à Ladbroke Grove, est un rappeur, chanteur et auteur-compositeur britannique.' + next);
  assert.equal(out, 'Central Cee, de son vrai nom Oakley Neil Caesar-Su né à Ladbroke Grove, est un rappeur et chanteur britannique.' + next);
  for (const short of ['Tate McRae est une popstar canadienne originaire de Calgary.', 'Seu Jorge, né le 8 juin 1970, est un chanteur brésilien.', 'Bigflo et Oli est un duo français de rap originaire de Toulouse.']) assert.equal(spokenBio(short), short);
  // Espace oublié après une virgule dans la source.
  assert.equal(spokenBio('Simon Cohen est un chanteur, interprète,écrivain français.'), 'Simon Cohen est un chanteur, interprète, écrivain français.');
  // Repasser une bio déjà mise en forme ne la change plus (le cache du disque est remis en forme à la lecture).
  for (const [, after] of CASES) assert.equal(spokenBio(after), after);
});

const facts = (genres: string[]): Facts => ({fans: 1000, genres, topTracks: [], related: [], firstRelease: null, lastRelease: null});

test('repli MusicBrainz : seulement ce que MusicBrainz et Deezer savent, en français', () => {
  const mb = {id: 'mb-1', name: 'Gunna', type: 'Person', gender: 'Male', country: 'US', begin: '1993', end: null};
  const gunna = musicBrainzFiche('4344192', mb, facts(['Rap/Hip Hop']))!;
  assert.equal(gunna.bio20s, 'Gunna est un artiste américain, classé en rap et hip hop sur Deezer. Il est né en 1993.');
  assert.equal(gunna.country, 'États-Unis');
  assert.deepEqual(gunna.sources, ['https://musicbrainz.org/artist/mb-1']);
  // Une artiste : accords au féminin ; pays inconnu de la table : rien n'est dit du pays.
  assert.equal(musicBrainzFiche('1', {...mb, name: 'Charlotte Cardin', gender: 'Female', country: 'CA', begin: '1994'}, facts(['Pop']))!.bio20s,
    'Charlotte Cardin est une artiste canadienne, classée en pop sur Deezer. Elle est née en 1994.');
  // Genre inconnu de MusicBrainz : pas d'année de naissance (on ne sait pas accorder « né »), et le texte libre anglais n'est jamais dit.
  assert.equal(musicBrainzFiche('1', {...mb, name: 'Oscar Anton', gender: null, country: 'FR', begin: '1995'}, null)!.bio20s, 'Oscar Anton est un artiste français.');
  assert.equal(musicBrainzFiche('1', {...mb, name: 'X', type: 'Group', gender: null, country: 'GB', begin: '2005', end: '2015'}, facts(['Rock']))!.bio20s,
    'X est un groupe britannique, classé en rock sur Deezer, actif de 2005 à 2015.');
  // Zone sans code pays (« London ») : non dite.
  assert.equal(musicBrainzFiche('1', {...mb, name: 'Y', type: 'Group', country: null, area: 'London', begin: null}, null)!.bio20s, 'Y est un groupe.');
  // Rien de plus que le nom : pas de fiche (la page dira ce que montre le catalogue).
  assert.equal(musicBrainzFiche('1', {...mb, name: 'Z', type: null, gender: null, country: null, begin: null}, facts([])), null);
  for (const fiche of [gunna]) assert.doesNotMatch(fiche.bio20s, /référencé en|Sur MusicBrainz|actif depuis 1993/);
});

test('createFiches : une fiche MusicBrainz d\'avant est refaite, une fiche Wikipédia gardée est remise en forme, une préparée ne bouge pas', async t => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'fiches-'));
  t.after(() => rm(cacheDir, {recursive: true, force: true}));
  const save = (id: string, f: unknown) => writeFile(join(cacheDir, `${id}.json`), JSON.stringify(f));
  await save('11', {artistId: '11', name: 'The Weeknd', country: 'Canada', bio20s: 'The Weeknd est un artiste référencé en Canada, actif depuis 1990. Sur MusicBrainz, sa fiche précise: Canadian R&B singer.', human: true, sources: ['https://musicbrainz.org/artist/mb-11']});
  await save('12', {artistId: '12', name: 'Drake', country: 'Canada', bio20s: CASES[3][0], human: true, sources: ['https://www.wikidata.org/wiki/Q33240', 'https://fr.wikipedia.org/wiki/Drake_(rappeur)']});
  await save('13', {artistId: '13', name: 'Préparé', country: null, bio20s: 'Ancien texte gardé sur le disque.', human: true, sources: []});
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json'}});
  const fetcher = (async (input: any) => {
    const url = new URL(String(input));
    if (url.host === 'www.wikidata.org') return reply({query: {search: []}});
    if (url.pathname === '/ws/2/url') return reply({relations: [{artist: {id: 'mb-11', name: 'The Weeknd'}}]});
    if (url.host === 'musicbrainz.org') return reply({type: 'Person', gender: 'Male', country: 'CA', area: {name: 'Canada'}, 'life-span': {begin: '1990-02-16'}, disambiguation: 'Canadian R&B singer'});
    return reply({error: {code: 800}}); // Deezer : artiste inconnu du faux catalogue
  }) as typeof fetch;
  const prepared = {'13': {artistId: '13', name: 'Préparé', country: null, bio20s: 'Préparé est une fiche relue à la main.', human: true as const, sources: ['https://example.org']}};
  const {fiche, remember} = createFiches({cacheDir, fetcher, prepared, retryMs: 0});

  // cachedOnly : l'ancienne fiche MusicBrainz n'est plus dite.
  assert.equal(await fiche('11', {cachedOnly: true}), null);
  const weeknd = (await fiche('11'))!;
  assert.equal(weeknd.bio20s, 'The Weeknd est un artiste canadien. Il est né en 1990.');
  assert.equal(weeknd.country, 'Canada');
  assert.match(await readFile(join(cacheDir, '11.json'), 'utf8'), /artiste canadien/);

  assert.equal((await fiche('12', {cachedOnly: true}))!.bio20s, CASES[3][1]);

  for (const f of [await fiche('13'), await fiche('13', {cachedOnly: true}), await remember('13', 'Autre', 'Autre texte venu de Deezer.')]) {
    assert.equal(f!.bio20s, 'Préparé est une fiche relue à la main.');
    assert.equal(f!.prepared, true);
  }
});

test('createFiches : les genres fixés d\'une fiche préparée remplacent ceux des albums Deezer, le reste des faits est gardé', async () => {
  const reply = (data: unknown) => new Response(JSON.stringify(data), {status: 200, headers: {'Content-Type': 'application/json'}});
  // Faux catalogue Deezer : un compositeur de samba dont l'album le plus suivi est rangé en « Pop » (cas d'Eduardo Gudin).
  const fetcher = (async (input: any) => {
    const path = new URL(String(input)).pathname;
    if (path === '/artist/21') return reply({id: 21, name: 'Compositeur', nb_fan: 500});
    if (path === '/artist/21/albums') return reply({data: [{id: 7, record_type: 'album', fans: 10, release_date: '1975-01-01'}]});
    if (path === '/album/7') return reply({genres: {data: [{name: 'Pop'}]}});
    if (path === '/artist/22') return reply({id: 22, name: 'Autre', nb_fan: 1});
    if (path === '/artist/22/albums') return reply({data: [{id: 7, record_type: 'album', fans: 10, release_date: '1975-01-01'}]});
    return reply({data: []});
  }) as typeof fetch;
  const base = {country: 'Brésil', human: true as const, sources: ['https://example.org']};
  const prepared = {
    '21': {...base, artistId: '21', name: 'Compositeur', bio20s: 'Compositeur est un compositeur de samba.', genres: ['Musique brésilienne']},
    '22': {...base, artistId: '22', name: 'Autre', bio20s: 'Autre est une fiche sans genres fixés.'},
  };
  const {fiche} = createFiches({fetcher, prepared, retryMs: 0});
  const fixed = (await fiche('21'))!;
  assert.deepEqual(fixed.facts!.genres, ['Musique brésilienne']);
  assert.equal(fixed.facts!.fans, 500);
  assert.equal(fixed.facts!.firstRelease, '1975');
  // Sans genres fixés, ceux des albums restent.
  assert.deepEqual((await fiche('22'))!.facts!.genres, ['Pop']);
});

test('createFiches : une fiche préparée n\'attend pas les chiffres Deezer ; ils la rejoignent après coup', async () => {
  const reply = (data: unknown) => new Response(JSON.stringify(data), {status: 200, headers: {'Content-Type': 'application/json'}});
  // Un catalogue Deezer lent : il répond après 150 ms (au pitch : quota dépassé ou réseau qui avale les requêtes).
  let calls = 0;
  const fetcher = (async (input: any) => {
    calls++;
    await new Promise(done => setTimeout(done, 150));
    const path = new URL(String(input)).pathname;
    if (path === '/artist/31') return reply({id: 31, name: 'Gina', nb_fan: 107});
    if (path === '/artist/31/albums') return reply({data: [{id: 8, record_type: 'album', fans: 1, release_date: '2024-05-30'}]});
    if (path === '/album/8') return reply({genres: {data: [{name: 'Latino'}]}});
    return reply({data: []});
  }) as typeof fetch;
  const prepared = {'31': {artistId: '31', name: 'Gina', country: 'Brésil', human: true as const, sources: ['https://example.org'], bio20s: 'Gina est une chanteuse brésilienne.', genres: ['Musique brésilienne']}};
  const {fiche} = createFiches({fetcher, prepared, retryMs: 0, factsWaitMs: 20});
  const started = Date.now();
  const first = (await fiche('31', {cachedOnly: true}))!; // comme la page : ?cached=1
  assert.ok(Date.now() - started < 120, `rendue en ${Date.now() - started} ms, sans attendre le catalogue`);
  assert.equal(first.bio20s, 'Gina est une chanteuse brésilienne.'); assert.equal(first.prepared, true); assert.equal(first.facts, undefined);
  // Les chiffres arrivent ensuite, avec les genres fixés de la fiche ; la demande suivante les a, sans nouvel appel.
  await new Promise(done => setTimeout(done, 700));
  const seen = calls;
  const second = (await fiche('31', {cachedOnly: true}))!;
  assert.equal(second.facts?.fans, 107); assert.deepEqual(second.facts?.genres, ['Musique brésilienne']);
  assert.equal(calls, seen);
});

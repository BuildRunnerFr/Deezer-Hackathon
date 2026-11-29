// Tests des fiches préparées du lot « voix » (ticket #15) : forme de chaque fiche, sans réseau.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PREPARED} from '../src/fiche/preparees.ts';

// Sans accents ni casse : « Demonios Da Garoa » (nom Deezer) et « Demônios da Garoa » (nom dit) se valent.
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

test('chaque fiche préparée a un identifiant numérique, une bio dite à voix haute et une source https', () => {
  const entries = Object.entries(PREPARED);
  assert.ok(entries.length >= 2);
  for (const [key, fiche] of entries) {
    assert.match(key, /^\d+$/, `${key} : identifiant non numérique`);
    assert.equal(fiche.artistId, key, `${key} : artistId différent de la clé`);
    assert.equal(fiche.human, true);
    const bio = fiche.bio20s;
    assert.ok(bio.length >= 40 && bio.length <= 200, `${fiche.name} : bio de ${bio.length} caractères`);
    assert.ok(fold(bio).startsWith(fold(fiche.name)), `${fiche.name} : la bio ne commence pas par le nom`);
    assert.doesNotMatch(bio, /[()[\]]/, `${fiche.name} : parenthèses dans la bio`);
    assert.ok(fiche.sources.some((s) => s.startsWith('https://')), `${fiche.name} : aucune source https`);
  }
});

test('chaque fiche préparée se dit en une ou deux phrases, la première se suffit à elle-même', () => {
  for (const fiche of Object.values(PREPARED)) {
    const sentences = fiche.bio20s.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [];
    assert.ok(sentences.length >= 1 && sentences.length <= 2, `${fiche.name} : ${sentences.length} phrases`);
    assert.equal(sentences.join(''), fiche.bio20s, `${fiche.name} : la bio ne finit pas par une phrase entière`);
    // La voix dit au moins la première phrase entière : courte, avec un verbe qui dit qui c'est.
    const head = sentences[0] ?? '';
    assert.ok(head.length <= 180, `${fiche.name} : première phrase de ${head.length} caractères`);
    assert.match(head, / (est|était) /, `${fiche.name} : la première phrase ne dit pas qui c'est`);
    // Sources d'identité : Wikidata, Wikipédia ou MusicBrainz (lié à la page Deezer). Sans elles, fiche « catalogue » :
    // seulement l'API Deezer, et alors ni pays ni accord de genre (« une voix de la samba »), qu'aucune source n'atteste.
    const identity = fiche.sources.some((s) => /^https:\/\/(www\.wikidata\.org|[a-z]{2}\.wikipedia\.org|musicbrainz\.org)\//.test(s));
    if (identity) assert.ok(fiche.country, `${fiche.name} : pays manquant`);
    else {
      assert.ok(fiche.sources.every((s) => s.startsWith(`https://api.deezer.com/artist/${fiche.artistId}`)), `${fiche.name} : ni Wikidata, ni Wikipédia, ni MusicBrainz, ni API Deezer de l'artiste en source`);
      assert.equal(fiche.country, null, `${fiche.name} : pays sans source d'identité`);
      assert.doesNotMatch(fiche.bio20s, / (née?|morte?|chanteuse|chanteur|rappeuse|rappeur) /, `${fiche.name} : fiche catalogue qui raconte la personne`);
    }
    if (fiche.genres) assert.ok(fiche.genres.length > 0 && fiche.genres.every((g) => typeof g === 'string' && g.length > 0), `${fiche.name} : genres vides`);
    assert.equal(fiche.prepared, undefined, `${fiche.name} : la marque prepared est posée par createFiches, pas à la main`);
  }
});

test('CHATON garde le nom affiché par Deezer et Siméo reste un pseudonyme', () => {
  const chaton = PREPARED['262988'];
  assert.equal(chaton.name, 'CHATON');
  assert.match(chaton.bio20s, /Simon Cohen/);
  assert.doesNotMatch(chaton.bio20s, /vrai nom Siméo/);
});

test('les artistes du voyage du pitch ont une fiche préparée, Eduardo Gudin garde un genre de samba', () => {
  // Gina García est à l'écran au pitch : sa fiche ne doit plus retomber sur « classée en musique brésilienne sur Deezer ».
  for (const id of ['13191619', '286253401', '9743952', '13306287', '4904544', '4601927', '144952352', '162338597', '118844612']) {
    assert.ok(PREPARED[id], `${id} : pas de fiche préparée`);
    assert.doesNotMatch(PREPARED[id].bio20s, /classée? en musique brésilienne sur Deezer/);
  }
  assert.deepEqual(PREPARED['121890'].genres, ['Musique brésilienne']);
});

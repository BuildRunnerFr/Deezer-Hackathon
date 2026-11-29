// Le voyage figé du pitch : la fiche de l'artiste peu connu dit pourquoi il est dans ce voyage (src/fiche/demo.ts).
// Le texte suit le trajet réellement en place, ne dit rien que ce trajet ne montre, et voyage à côté de la fiche
// habituelle (`voyage`) : la page ne le prend que si la fiche est ouverte depuis ce voyage.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tailorFiches, type Trip} from '../src/fiche/demo.ts';
import {PREPARED} from '../src/fiche/preparees.ts';
import {BIO_MAX} from '../src/fiche/fiche.ts';

const stops = [{role: 'from', label: 'Paris'}, {role: 'via', label: 'drill UK'}, {role: 'via', label: 'samba'}, {role: 'to', label: 'São Paulo'}];
const WHY_CURRENT = 'Gina García n\'a que 107 fans, et Deezer rapproche sa musique de celle de Matheus Pessanha.';
const WHY_ETHAN = 'Gina García n\'a que 107 fans. Elle chante ce titre avec Péricles, qu\'on vient d\'entendre.';
const filler = (n: number, from = 9000) => Array.from({length: n}, (_, i) => ({id: from + i, artistId: from + i, artist: `Artiste ${from + i}`}));

// Le trajet figé d'origine : Abou Tall au rang 6, Gina García au rang 27 sur 31, entre deux artistes de samba.
const current: Trip = {stops, tracks: [
  {id: 1, artistId: 14621667, artist: 'Koba LaD', stop: 'Paris'}, ...filler(3),
  {id: 5, artistId: 144952352, artist: 'mademoiselle lou'}, {id: 6, artistId: 4775444, artist: 'Abou Tall', fans: 25589, why: 'Abou Tall n\'a que 25 589 fans, et Deezer rapproche sa musique de celle de mademoiselle lou et de Angie.'}, {id: 7, artistId: 162338597, artist: 'Angie'},
  ...filler(15, 9100), {id: 23, artistId: 188053, artist: 'Zeca Pagodinho', stop: 'samba'}, ...filler(2, 9200),
  {id: 26, artistId: 4904544, artist: 'Thiago Martins'}, {id: 3265022451, artistId: 13191619, artist: 'Gina García', fans: 107, why: WHY_CURRENT}, {id: 28, artistId: 9743952, artist: 'Matheus Pessanha'},
  ...filler(2, 9300), {id: 3045191821, artistId: 286253401, artist: 'MC Menor JP', stop: 'São Paulo', arrival: true},
]};
// La playlist d'Ethan : PNL ouvre, French The Kid juste avant Jul, puis Péricles (escale samba), Gina García, Gloria Groove.
const ethan: Trip = {stops, tracks: [
  {id: 1, artistId: 1519461, artist: 'PNL', stop: 'Paris'}, ...filler(13),
  {id: 15, artistId: 77112962, artist: 'French The Kid', fans: 15779, why: 'French The Kid n\'a que 15 779 fans.'}, {id: 16, artistId: 1191615, artist: 'Jul'},
  {id: 17, artistId: 423066, artist: 'Péricles', stop: 'samba'}, {id: 3265022451, artistId: 13191619, artist: 'Gina García', fans: 107, why: WHY_ETHAN}, {id: 19, artistId: 9848068, artist: 'Gloria Groove'},
  ...filler(11, 9500), {id: 3045191821, artistId: 286253401, artist: 'MC Menor JP', stop: 'São Paulo', arrival: true},
]};

test('trajet figé d’origine : Gina García et Abou Tall reçoivent une phrase tirée du trajet', () => {
  assert.equal(current.tracks!.length, 31);
  const made = tailorFiches(current);
  assert.deepEqual(Object.keys(made).sort(), ['13191619', '4775444']);
  const gina = made['13191619'].voyage!;
  assert.equal(made['13191619'].bio20s, PREPARED['13191619'].bio20s, 'la fiche habituelle ne change pas');
  assert.equal(gina.why, WHY_CURRENT, 'la raison du trajet sert de clé : la page ne prend ce texte que depuis ce voyage');
  assert.equal(gina.spoken, "Gina García, 107 fans seulement, est une chanteuse brésilienne, mère de l'artiste Gloria Groove. Dans ton voyage, elle chante ce titre en duo avec Péricles.");
  assert.ok(gina.bio20s.startsWith(PREPARED['13191619'].bio20s), 'le texte affiché garde la biographie vérifiée entière');
  assert.ok(gina.bio20s.endsWith('Dans ton voyage, elle chante ce titre en duo avec Péricles.'));
  // Un autre titre d'elle à cette place : plus de duo à citer, la phrase dit sa place dans le voyage.
  const solo = structuredClone(current); solo.tracks![26].id = 3263997801;
  assert.equal(tailorFiches(solo)['13191619'].voyage!.spoken, "Gina García, 107 fans seulement, est une chanteuse brésilienne, mère de l'artiste Gloria Groove. Dans ton voyage, c'est la découverte de l'escale samba, à 4 titres de l'arrivée à São Paulo.");
  assert.deepEqual(made['13191619'].sources, PREPARED['13191619'].sources);
  assert.equal(made['4775444'].voyage!.spoken, "Abou Tall est un rappeur et chanteur de RnB franco-sénégalais, né à Paris. Dans ton voyage, c'est la découverte du départ : le sixième titre, entre mademoiselle lou et Angie.");
});

test('playlist d’Ethan : le duo avec Péricles et Gloria Groove juste après ne sont dits que parce que le trajet les montre', () => {
  assert.equal(ethan.tracks!.length, 31);
  const made = tailorFiches(ethan);
  assert.deepEqual(Object.keys(made).sort(), ['13191619', '77112962']);
  assert.equal(made['13191619'].voyage!.why, WHY_ETHAN);
  assert.equal(made['13191619'].voyage!.spoken, "Gina García, 107 fans seulement, est la mère de Gloria Groove, que tu entends juste après. Dans ton voyage, elle chante en duo avec Péricles, la voix de l'escale samba.");
  assert.ok(made['13191619'].voyage!.bio20s.endsWith("Dans ton voyage, elle chante en duo avec Péricles, la voix de l'escale samba, et le titre suivant est de Gloria Groove."));
  assert.equal(made['77112962'].voyage!.spoken, 'French The Kid est un rappeur britannique qui a découvert PNL et Jul en vivant dans le sud-ouest de la France. Dans ton voyage, PNL ouvre la route, et Jul arrive juste après lui.');
  // Un autre titre de Gina García à la même place : plus de « duo », la phrase retombe sur ce qui reste vrai.
  const other = structuredClone(ethan); other.tracks![17].id = 3263997801;
  assert.match(tailorFiches(other)['13191619'].voyage!.spoken, /c'est la découverte de l'escale samba/);
  assert.doesNotMatch(tailorFiches(other)['13191619'].voyage!.spoken, /duo/);
  // Gloria Groove ailleurs dans le trajet : on ne dit plus qu'elle arrive juste après.
  const moved = structuredClone(ethan); moved.tracks![18] = {id: 77, artistId: 77, artist: 'Quelqu’un'};
  assert.doesNotMatch(tailorFiches(moved)['13191619'].voyage!.spoken, /juste après/);
  assert.match(tailorFiches(moved)['13191619'].voyage!.spoken, /en duo avec Péricles, la voix de l'escale samba\.$/);
});

test('chaque fiche de démo commence par le nom, tient dans la fiche, et se dit en une douzaine de secondes au plus', () => {
  for (const trip of [current, ethan]) {
    for (const fiche of Object.values(tailorFiches(trip))) {
      const voyage = fiche.voyage!;
      assert.ok(voyage.bio20s.startsWith(fiche.name), fiche.name);
      assert.ok(voyage.spoken.startsWith(fiche.name), fiche.name);
      assert.ok(voyage.bio20s.length <= BIO_MAX, `${fiche.name} : ${voyage.bio20s.length} caractères affichés`);
      assert.ok(voyage.spoken.length <= 200, `${fiche.name} : ${voyage.spoken.length} caractères dits (12 s au plus)`);
      assert.equal(fiche.human, true); assert.equal(fiche.prepared, undefined, 'posé par createFiches, pas ici');
    }
  }
});

test('trajet sans ces artistes, vide ou illisible : aucune fiche de démo, les fiches habituelles restent', () => {
  assert.deepEqual(tailorFiches({stops, tracks: filler(12)}), {});
  assert.deepEqual(tailorFiches(null), {});
  assert.deepEqual(tailorFiches({} as Trip), {});
  assert.deepEqual(tailorFiches({tracks: [{id: 3265022451, artistId: 13191619, artist: 'Gina García', why: WHY_CURRENT}]}), {}, 'un seul titre : pas un voyage');
  // Un trajet qui ne donne pas de raison pour l'artiste : la page n'aurait pas de clé, donc pas de fiche du voyage.
  const silent = structuredClone(current); delete silent.tracks![26].why;
  assert.equal(tailorFiches(silent)['13191619'], undefined);
  // French The Kid sans PNL en tête ni Jul ensuite : rien à dire de vrai sur sa place, donc pas de fiche de démo.
  const lonely: Trip = {tracks: [...filler(3), {id: 15, artistId: 77112962, artist: 'French The Kid'}, ...filler(3, 9700)]};
  assert.deepEqual(tailorFiches(lonely), {});
});

test('voyage figé du 29 nov. à 10 h 43 (variété, drill UK, funk) : Gina García au 22e rang, sans Péricles avant elle, Gloria Groove après', () => {
  const trip: Trip = {stops: [{role: 'from', label: 'Paris'}, {role: 'via', label: 'drill UK'}, {role: 'to', label: 'São Paulo'}], tracks: [
    {id: 1, artistId: 5835993, artist: 'Vianney', stop: 'Paris'}, ...filler(11), {id: 13, artistId: 77112962, artist: 'French The Kid', fans: 15779, why: 'French The Kid n\'a que 15 779 fans.'},
    {id: 14, artistId: 11256100, artist: 'Dave', stop: 'drill UK'}, ...filler(6, 9100), {id: 21, artistId: 11666599, artist: 'MC Marks'},
    {id: 3265022451, artistId: 13191619, artist: 'Gina García', fans: 107, why: WHY_ETHAN}, {id: 23, artistId: 9848068, artist: 'Gloria Groove'},
    ...filler(7, 9300), {id: 3045191821, artistId: 286253401, artist: 'MC Menor JP', stop: 'São Paulo', arrival: true},
  ]};
  assert.equal(trip.tracks!.length, 31);
  const made = tailorFiches(trip);
  assert.deepEqual(Object.keys(made), ['13191619'], 'French The Kid : ni PNL en tête ni Jul ensuite, pas de phrase');
  assert.equal(made['13191619'].voyage!.spoken, 'Gina García, 107 fans seulement, est la mère de Gloria Groove, que tu entends juste après. Dans ton voyage, elle chante ce titre en duo avec Péricles.');
  assert.ok(made['13191619'].voyage!.bio20s.endsWith('Dans ton voyage, elle chante ce titre en duo avec Péricles, et le titre suivant est de Gloria Groove.'));
  assert.doesNotMatch(made['13191619'].voyage!.spoken, /samba|vient d'entendre/);
});

test('voyage du pitch à 30 titres : la fiche de Luísa Sonza dit pourquoi elle peut plaire, seulement si Anitta ou Gloria Groove y sont', () => {
  const why = 'On reste dans le quartier Funk brésilien avec Luísa Sonza. Artiste similaire à LUDMILLA selon Deezer. Énergie 0,72 sur 1.';
  const trip: Trip = {stops, tracks: [
    {id: 1, artistId: 1, artist: 'Vianney', stop: 'Paris'}, ...filler(20),
    {id: 22, artistId: 9848068, artist: 'Gloria Groove'}, {id: 23, artistId: 73396, artist: 'LUDMILLA'},
    {id: 902673682, artistId: 10286020, artist: 'Luísa Sonza', why}, ...filler(4, 9400),
    {id: 28, artistId: 50258612, artist: 'MC Kevin o Chris'}, {id: 29, artistId: 4390053, artist: 'Anitta'}, {id: 3045191821, artistId: 286253401, artist: 'MC Menor JP', stop: 'São Paulo', arrival: true},
  ]};
  const fiche = tailorFiches(trip)['10286020'];
  assert.ok(fiche?.voyage, 'fiche du voyage absente');
  assert.equal(fiche.voyage!.why, why);
  assert.match(fiche.voyage!.bio20s, /^Luísa Sonza est une chanteuse brésilienne née en 1998\./);
  // Raison personnelle : les artistes du voyage que l'auditeur de la démo écoute déjà (gouts-demo.json).
  assert.match(fiche.voyage!.bio20s, /Tu écoutes déjà Anitta et MC Kevin o Chris\. Elle chante une pop brésilienne nourrie de funk, dans la même veine, et Deezer la rapproche d'Anitta\. Elle peut être une belle découverte\.$/);
  assert.match(fiche.voyage!.spoken, /Comme tu écoutes déjà Anitta et MC Kevin o Chris, je me suis dit que sa pop nourrie de funk ferait une belle découverte\.$/);
  // Sans Anitta dans le voyage, la phrase revient au rapprochement Deezer avec Gloria Groove.
  const sansAnitta = tailorFiches({stops, tracks: trip.tracks!.filter(t => t.artistId !== 4390053)})['10286020'];
  assert.match(sansAnitta.voyage!.bio20s, /Deezer la rapproche de Gloria Groove, que tu retrouves dans ce voyage\./);
  assert.ok(fiche.voyage!.bio20s.length <= BIO_MAX, String(fiche.voyage!.bio20s.length));
  assert.ok(fiche.voyage!.spoken.length <= 200, String(fiche.voyage!.spoken.length));
  assert.equal(fiche.bio20s, PREPARED['10286020'].bio20s); // la fiche habituelle ne change pas
  // Sans Anitta ni Gloria Groove dans le voyage, la phrase serait fausse : fiche habituelle.
  const sans: Trip = {stops, tracks: trip.tracks!.filter(t => t.artistId !== 4390053 && t.artistId !== 9848068)};
  assert.equal(tailorFiches(sans)['10286020'], undefined);
});

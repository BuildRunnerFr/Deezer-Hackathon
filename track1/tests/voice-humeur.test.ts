// Lot voix (#15) : la table des humeurs, éprouvée sur 60 phrases dites à voix haute. Aucun réseau.
// 30 phrases d'humeur vraie (avec la famille attendue) et 30 phrases de voyage ordinaires qui contiennent des mots pièges
// (« ce soir », « plus tard », « un café », « je me pose une question »…). `brain.ts` marque un trajet « humeur » dès que
// `findMoods` trouve quelque chose : un faux positif détourne une phrase de voyage normale.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {MOODS, fold, findMoods, moodPlan, translate, zoneFor} from '../src/voice/humeur.ts';

export const MOOD_SENTENCES: [string, string][] = [
  ["j'ai le seum", 'triste'],
  ['je suis au bout de ma vie', 'triste'],
  ['ça va pas fort en ce moment', 'triste'],
  ['je suis trop badant', 'triste'],
  ["j'ai le cafard", 'triste'],
  ['je me sens seul', 'triste'],
  ['je suis déprimé, mets-moi un truc', 'triste'],
  ['je suis dans le mal', 'triste'],
  ["j'ai besoin de me vider la tête", 'calme'],
  ["j'ai besoin de me poser", 'calme'],
  ['je suis en mode chill', 'calme'],
  ['je suis stressé, aide-moi à décompresser', 'calme'],
  ['un truc pour bosser', 'concentration'],
  ['un truc pour réviser mes partiels', 'concentration'],
  ['pour la salle', 'tonique'],
  ['un son pour courir', 'tonique'],
  ['de la musique pour faire du sport', 'tonique'],
  ['pour un date', 'amour'],
  ['je suis amoureux', 'amour'],
  ['je suis vénère', 'colere'],
  ['ça me saoule, je veux me défouler', 'colere'],
  ['dimanche matin', 'matin'],
  ['un truc pour le petit déj', 'matin'],
  ['pour ce soir', 'soir'],
  ["il est tard, je n'arrive pas à dormir", 'nuit'],
  ["une playlist pour m'endormir", 'sommeil'],
  ['on fait une soirée chez moi', 'fete'],
  ["pour l'apéro", 'fete'],
  ['je suis de bonne humeur', 'joyeux'],
  ['un son pour la route', 'route'],
];

export const TRAVEL_SENTENCES: string[] = [
  'Je pars de Paris et je rejoins mes potes à São Paulo',
  'Je pars de Paris, je finis en samba, en passant par la drill UK',
  'ce soir je pars de Paris, je finis en samba',
  'je me pose une question sur Damso',
  'je suis seul à écouter ça',
  'on verra plus tard, emmène-moi à Rio',
  'je prends un café et je pars de Lagos vers le jazz',
  'le club des cinq',
  'je vais bien, tout va mieux, emmène-moi en Jamaïque',
  'pars de Bad Bunny et finis sur Daft Punk',
  'du R&B Old School au Hip-Hop Old School',
  'lance la lecture',
  'je veux lire la fiche de Stromae',
  'je fais les courses puis je pars de Londres à Berlin',
  'je bosse dans une boîte à Lyon, emmène-moi à Lyon',
  'passe en douceur du rock au jazz',
  'ce matin je pars de Paris vers Tokyo',
  'cette nuit je file de Kingston à Lagos',
  'la séance de cinéma est finie, pars du rock',
  'un seul titre de chaque pays',
  "c'est le seul artiste que je connais à Séoul",
  'Buena Vista Social Club, puis la salsa',
  'il a posé la question sur Angèle',
  'je pars de Bruxelles et je finis en Afro',
  'pars de la pop et va vers le classique',
  'un péché mignon : la bossa nova',
  'je pars du bureau et je vais au Brésil',
  "je vais bien, merci, emmène-moi de Paris à Dakar",
  'ça bouge pas, relance de Paris à Rio',
  'je pars de Paris, je passe par Lisbonne et je finis à Rio',
];

/** Une phrase d'humeur est juste si la famille attendue est trouvée ; une phrase de voyage, si rien n'est trouvé. */
export function score() {
  const moodOk = MOOD_SENTENCES.filter(([s, key]) => findMoods(s).some(m => m.key === key));
  const travelOk = TRAVEL_SENTENCES.filter(s => findMoods(s).length === 0);
  return {moodOk: moodOk.length, travelOk: travelOk.length, total: moodOk.length + travelOk.length};
}

test('les 30 phrases d’humeur trouvent leur famille', () => {
  for (const [sentence, key] of MOOD_SENTENCES) assert.ok(findMoods(sentence).some(m => m.key === key), `${sentence} → ${key} (trouvé : ${findMoods(sentence).map(m => m.key).join(', ') || 'rien'})`);
});

test('les 30 phrases de voyage ne sont jamais vues comme des humeurs', () => {
  for (const sentence of TRAVEL_SENTENCES) assert.deepEqual(findMoods(sentence).map(m => m.key), [], sentence);
  assert.equal(moodPlan('Je pars de Paris et je rejoins mes potes à São Paulo'), null);
  assert.equal(moodPlan('Je pars de Paris, je finis en samba, en passant par la drill UK'), null);
});

test('un mot pris dans une expression plus longue ne compte qu’une fois, pour l’expression', () => {
  assert.deepEqual(findMoods('on finit en boîte de nuit').map(m => m.key), ['fete']);
  assert.deepEqual(findMoods('tard le soir').map(m => m.key), ['nuit']);
  assert.deepEqual(findMoods('après le boulot').map(m => m.key), ['soir']);
});

test('un moment ou un moyen de transport dans un trajet ne fait pas une humeur', () => {
  for (const sentence of ['je pars de Paris le soir et je finis à Rio', 'je finis en techno, la nuit à Berlin', 'un voyage en voiture de Paris à Berlin']) assert.deepEqual(findMoods(sentence), [], sentence);
  assert.deepEqual(findMoods('un son pour la voiture').map(m => m.key), ['route']);
  assert.deepEqual(findMoods('je suis au fond du trou').map(m => m.key), ['triste']);
});

test('la zone choisie suit les goûts de l’auditeur', () => {
  const triste = MOODS.find(m => m.key === 'triste')!, tonique = MOODS.find(m => m.key === 'tonique')!;
  assert.equal(zoneFor(triste), 'Blues');
  assert.equal(zoneFor(triste, ['Jazz']), 'Jazz vocal');
  assert.equal(zoneFor(tonique, ['Rap/Hip Hop']), 'Rap français');
  assert.equal(zoneFor(tonique, ['Electro']), 'Electronic');
  assert.equal(zoneFor(tonique, ['Rap US'], [], 'Rap US'), 'Rap français'); // la zone à éviter est écartée
  assert.deepEqual(translate('un truc pour la salle', ['Rap US']), {zone: 'Rap US', changed: true});
});

test('chaque zone de la table existe sur la carte (si la carte est là)', t => {
  const path = new URL('../../data/map/map.json', import.meta.url);
  if (!existsSync(path)) return t.skip('pas de data/map/map.json sur ce poste');
  const map = JSON.parse(readFileSync(path, 'utf8'));
  const known = new Set([...map.genres, ...map.districts.map((d: {name: string}) => d.name)].map(fold));
  for (const mood of MOODS) for (const zone of mood.zones) assert.ok(known.has(fold(zone)), `${mood.key} : ${zone}`);
});

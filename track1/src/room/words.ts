// Les mots de la soirée (maquette 6, « l'alchimie ») : un pote ajoute « cuivres » au lieu d'un son, et la playlist
// penche vers des titres cuivrés. Un dictionnaire français → court texte anglais (le « prompt ») envoyé à l'encodeur
// de texte de CLAP. `resolveWord` lit le dictionnaire (et ses variantes) ; un mot qui n'y est pas passe ensuite par
// lexicon.ts (Claude le traduit, le résultat est gardé dans data/room/words.json). room.ts ne valide qu'avec le lexique.
//
// CLAP ne comprend pas tous les mots (la maquette : bien « cuivres », mal « piano ballad »). Chaque mot a été testé
// le 28 nov. sur un vivier réel de 149 extraits publics d'api.deezer.com (les deux titres phares de 75 artistes de
// tous genres) : classement par score z du cosinus mot-titre, un titre par artiste, z entre parenthèses.
// `chip: true` : les mots proposés en puces, les plus sûrs.
//
//   cuivres « funky horn section » : Tower of Power (3,1), Fela Kuti (2,7), Snarky Puppy (2,7), Glenn Miller (2,4),
//     Miles Davis (2,2), Hugh Masekela (2,2), Chet Baker, Yann Tiersen, John Coltrane, Kool & The Gang (1,4) ;
//     Earth, Wind & Fire 17e. 9 sur 10. (« brass section, trumpets and horns » remontait Max Richter et Vivaldi.)
//   guitare « distorted electric guitar riff, heavy rock » : Metallica (2,7), Foo Fighters, Rage Against the Machine,
//     Nirvana, Muse, Jimi Hendrix, AC/DC, Rammstein, Led Zeppelin, Slipknot (1,5). 10 sur 10.
//   cordes « orchestral string section, violins and cellos » : Radulović (Bach, Air) (3,8), Max Richter (3,7),
//     Vivaldi, Einaudi, Hans Zimmer, Yann Tiersen (2,1). 8 sur 8 au-dessus de z = 1,5.
//   piano « piano » : Yann Tiersen (3,9), Einaudi (3,7), Chet Baker « Almost Blue », Aphex Twin « Avril 14th »,
//     Erik Satie, Bon Iver, Adele « Someone Like You ». 9 sur 10. (« solo acoustic piano » remontait Metallica.)
//   electro « electronic dance music with synthesizers » : Kraftwerk (2,4), Rihanna, Angèle, Justice, Artbat,
//     Jean-Michel Jarre, Bebe Rexha, Rammstein, Deadmau5, Calvin Harris. 10 sur 10.
//   calme « calm, soft and quiet » : Einaudi (2,9), Satie, Vivaldi, Max Richter, Hans Zimmer, Radulović. 9 sur 10.
//   saxophone : Coltrane (3,4), Miles Davis, Masekela, Fela Kuti, Chet Baker, Glenn Miller, Duke Ellington. 10 sur 10.
//   trompette « trumpet » : Masekela (3,3), Glenn Miller, Fela Kuti, Coltrane, Chet Baker, puis Max Richter. 8 sur 10.
//   violon « solo violin » : Vivaldi (3,0), Radulović, Max Richter, Yann Tiersen, puis Miles Davis. Moyen après 4.
//   batterie « drum solo, loud drums » : Masekela, Metallica, Mamady Keïta, Slipknot, Rage Against the Machine. 7 sur 10.
//   voix « a cappella singing voice » : Whitney Houston (3,0), Billie Eilish (2,9), Louis Armstrong, Ed Sheeran, Adele.
//   triste « sad and melancholic » : Einaudi (2,9), Satie, Deadmau5 « Strobe », Zimmer, Aphex Twin, Chet Baker. 9 sur 10.
//   planant « ambient, dreamy and atmospheric » : Einaudi, Hans Zimmer, Deadmau5, Satie, Max Richter, Jarre. 8 sur 10.
//   sombre « dark and ominous » : Hans Zimmer (2,9), Einaudi, Radulović, Max Richter, Metallica, Deadmau5. 7 sur 10.
//   energique « energetic electric guitar and loud drums » : Metallica (2,9), Justice, Rage Against the Machine,
//     Foo Fighters, Nirvana, Muse. 9 sur 10. (« energetic, loud and fast » seul : Rihanna puis tout et n'importe quoi.)
//   techno : Angèle, Rammstein, Rihanna, Kraftwerk, Jarre, Bebe Rexha, Justice, Aphex Twin, Artbat. 9 sur 10.
//   metal « heavy metal » : Metallica (3,1), Foo Fighters, Rage Against the Machine, Slipknot, Nirvana, Rammstein. 10 sur 10.
//   rock « rock band with electric guitars and drums » : Rage Against the Machine, Metallica, Hendrix, Nirvana,
//     Led Zeppelin, Foo Fighters, AC/DC. 9 sur 10. (« rock music » seul remontait Miles Davis et Justice.)
//   jazz « jazz band with saxophone, double bass and brushed drums » : Coltrane (3,7), Miles Davis, Masekela,
//     Chet Baker, Glenn Miller, Duke Ellington. 10 sur 10. (« jazz » seul : Mamady Keïta et Nick Drake en tête !)
//   funk : Fela Kuti (3,4), Glenn Miller, Tower of Power, Chet Baker, Coltrane, Snarky Puppy, Kool & The Gang. 7 sur 10.
//   classique « classical music » : Einaudi (3,2), Radulović, Vivaldi, Max Richter, puis Whitney Houston. 7 sur 10.
//   folk « folk song, acoustic guitar » : Nick Drake (3,0), Bon Iver, Metallica « Nothing Else Matters »,
//     Simon & Garfunkel, Gilberto Gil, João Gilberto. 8 sur 10.
//   bossa « brazilian bossa nova, nylon guitar and soft voice » : João Gilberto, Bon Iver, Simon & Garfunkel,
//     Nick Drake, Gilberto Gil, Norah Jones, Jorge Ben Jor. Acoustique et doux plus que brésilien. Moyen.
//   rap « hip hop, rap vocals » : Booba, Drake, Aya Nakamura, Tove Lo, Travis Scott, Kendrick Lamar, Central Cee. 8 sur 10,
//     mais z faibles (1,3 à 1,7). (« rap » seul : Slipknot en tête.)
//   trap « trap beat with heavy bass » : Justice, Aphex Twin, Kendrick Lamar, Angèle, Drake, Booba, PNL. Moyen.
//
// Écartés (resolveWord les refuse) : flûte, accordéon, harpe, orgue, basse (AC/DC et Lana Del Rey en tête),
// chœur (Hans Zimmer, Billie Eilish), joyeux et festif (Metallica, Adele), romantique (que du classique), reggae
// (Fela Kuti, Snarky Puppy ; Bob Marley 8e), disco (Kraftwerk, Nick Drake), soul (Hans Zimmer), house, dansant,
// latino (Lana Del Rey en tête), afrobeat (du rap), r&b (Erik Satie en tête).

/**
 * Un mot compris. `some` : le mot avec son article, pour les phrases (« des cuivres ») ; `them` : le pronom qui le
 * reprend (« la playlist penche vers eux ») ; `aliases` : d'autres façons de le taper. Un mot libre (traduit par
 * Claude, `free: true`) n'a ni `some` ni `them` : les phrases le citent entre guillemets.
 */
export type WordDef = {id: string; label: string; prompt: string; some?: string; them?: string; chip?: boolean; aliases?: string[]; free?: boolean};

export const ROOM_WORDS: readonly WordDef[] = [
  // Instruments
  {id: 'cuivres', label: 'Cuivres', prompt: 'funky horn section', some: 'des cuivres', them: 'eux', chip: true},
  {id: 'guitare', label: 'Guitare saturée', prompt: 'distorted electric guitar riff, heavy rock', some: 'de la guitare saturée', them: 'elle', chip: true, aliases: ['guitare saturee', 'guitare electrique', 'riff']},
  {id: 'piano', label: 'Piano', prompt: 'piano', some: 'du piano', them: 'lui', chip: true},
  {id: 'cordes', label: 'Cordes', prompt: 'orchestral string section, violins and cellos', some: 'des cordes', them: 'elles', chip: true, aliases: ['orchestre', 'violoncelle']},
  {id: 'saxophone', label: 'Saxophone', prompt: 'saxophone', some: 'du saxophone', them: 'lui', aliases: ['sax', 'saxo']},
  {id: 'trompette', label: 'Trompette', prompt: 'trumpet', some: 'de la trompette', them: 'elle'},
  {id: 'violon', label: 'Violon', prompt: 'solo violin', some: 'du violon', them: 'lui'},
  {id: 'batterie', label: 'Batterie', prompt: 'drum solo, loud drums', some: 'de la batterie', them: 'elle', aliases: ['percussions', 'tambours']},
  {id: 'voix', label: 'Voix', prompt: 'a cappella singing voice', some: 'des voix', them: 'elles', aliases: ['chant', 'a cappella', 'chanteuse']},
  // Ambiances
  {id: 'calme', label: 'Calme', prompt: 'calm, soft and quiet', some: 'du calme', them: 'lui', chip: true, aliases: ['doux', 'douceur', 'chill', 'tranquille']},
  {id: 'triste', label: 'Triste', prompt: 'sad and melancholic', some: 'de la mélancolie', them: 'elle', aliases: ['melancolie', 'melancolique']},
  {id: 'planant', label: 'Planant', prompt: 'ambient, dreamy and atmospheric', some: 'une ambiance planante', them: 'elle', aliases: ['ambient', 'reveur', 'atmospherique']},
  {id: 'sombre', label: 'Sombre', prompt: 'dark and ominous', some: 'une ambiance sombre', them: 'elle'},
  {id: 'energique', label: 'Énergique', prompt: 'energetic electric guitar and loud drums', some: 'de l’énergie', them: 'elle', aliases: ['energie', 'puissant']},
  // Genres
  {id: 'electro', label: 'Électro', prompt: 'electronic dance music with synthesizers', some: 'de l’électro', them: 'elle', chip: true, aliases: ['electronique', 'synthes', 'synthe', 'edm']},
  {id: 'techno', label: 'Techno', prompt: 'techno', some: 'de la techno', them: 'elle'},
  {id: 'metal', label: 'Métal', prompt: 'heavy metal', some: 'du métal', them: 'lui'},
  {id: 'rock', label: 'Rock', prompt: 'rock band with electric guitars and drums', some: 'du rock', them: 'lui'},
  {id: 'jazz', label: 'Jazz', prompt: 'jazz band with saxophone, double bass and brushed drums', some: 'du jazz', them: 'lui'},
  {id: 'funk', label: 'Funk', prompt: 'funk', some: 'du funk', them: 'lui', aliases: ['funky']},
  {id: 'classique', label: 'Classique', prompt: 'classical music', some: 'du classique', them: 'lui', aliases: ['musique classique']},
  {id: 'folk', label: 'Folk', prompt: 'folk song, acoustic guitar', some: 'du folk', them: 'lui', aliases: ['guitare acoustique', 'acoustique']},
  {id: 'bossa', label: 'Bossa nova', prompt: 'brazilian bossa nova, nylon guitar and soft voice', some: 'de la bossa nova', them: 'elle', aliases: ['bossa nova']},
  {id: 'rap', label: 'Rap', prompt: 'hip hop, rap vocals', some: 'du rap', them: 'lui', aliases: ['hip hop', 'hiphop']},
  {id: 'trap', label: 'Trap', prompt: 'trap beat with heavy bass', some: 'de la trap', them: 'elle'},
];

/** Minuscules, sans accents ni ponctuation, espaces simples : « Guitare  Électrique ! » → « guitare electrique ». */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const INDEX = new Map<string, WordDef>();
for (const w of ROOM_WORDS) for (const form of [w.id, w.label, ...(w.aliases ?? [])]) INDEX.set(normalize(form), w);

/**
 * Le dictionnaire : ce que la page envoie (un identifiant de puce ou un mot tapé) → le mot du dictionnaire, ou null
 * s'il n'y est pas. Tolère majuscules, accents et pluriel (« Cuivre », « violons »). Les mots libres : lexicon.ts.
 */
export function resolveWord(input: unknown): WordDef | null {
  if (typeof input !== 'string' || input.length > 40) return null;
  const n = normalize(input);
  if (!n) return null;
  return INDEX.get(n) ?? INDEX.get(n.replace(/s$/, '')) ?? INDEX.get(n + 's') ?? null;
}

/** Le pont : « , avec des cuivres, comme l'a demandé Bia » ; un mot libre : « , côté « soleil couchant », comme… ». */
export function bridgeClause(def: WordDef, names: string[]): string {
  return `, ${def.some ? `avec ${def.some}` : `côté « ${def.label} »`}, comme ${names.length > 1 ? 'l’ont' : 'l’a'} demandé ${listNames(names)}`;
}

/** La synthèse : « Bia a demandé des cuivres : la playlist penche vers eux. » */
export function askedSentence(def: WordDef, names: string[]): string {
  const who = `${listNames(names)} ${names.length > 1 ? 'ont' : 'a'} demandé`;
  return def.some && def.them ? `${who} ${def.some} : la playlist penche vers ${def.them}.` : `${who} « ${def.label} » : la playlist penche de ce côté.`;
}

function listNames(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`;
}

/** Les puces affichées par la page (GET /room/api/words). */
export function wordChips(): {id: string; label: string}[] {
  return ROOM_WORDS.filter((w) => w.chip).map(({id, label}) => ({id, label}));
}

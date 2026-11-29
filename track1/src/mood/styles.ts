// Les styles. Le dataset n'a pas de genre : un style se définit par des artistes de référence (la moyenne de leurs
// vecteurs « collaborative_embedding » donne un point dans l'espace des écoutes) et, parfois, une langue préférée.
// La langue n'est jamais un filtre : c'est une préférence, qui vaut là où le style vaut.

export const LANGS = ['fr', 'en', 'es', 'pt', 'de'] as const;
export type Lang = (typeof LANGS)[number];
export type Style = {genre?: string; label: string; artistes: string[]; langue?: Lang};

type Entry = {label: string; langue?: Lang; artistes: string[]; words?: RegExp};

// Les motifs (sur la phrase sans accents) servent au repli sans modèle. Du plus précis au plus général : une partie de
// phrase déjà reconnue (« funk brésilien ») ne l'est pas une seconde fois (« funk », « brésilien »).
export const STYLES: Record<string, Entry> = {
  drill: {label: 'drill', artistes: ['Gazo', 'Freeze Corleone', 'Ziak', 'Pop Smoke', 'Central Cee', 'Headie One'], words: /\bdrill\b/},
  rap_fr: {label: 'rap français', langue: 'fr', artistes: ['Booba', 'Kaaris', 'Ninho', 'Niska', 'Damso', 'SCH', 'Nekfeu', 'Kalash Criminel', 'Sofiane', 'Lacrim', 'PNL'], words: /\b(?:rap|hip ?hop) (?:francais\w*|fr)\b|\brap en francais\b/},
  rap_us: {label: 'rap américain', langue: 'en', artistes: ['Kendrick Lamar', 'Drake', 'Travis Scott', 'Eminem', 'J. Cole', '50 Cent', 'DMX', 'Future'], words: /\b(?:rap|hip ?hop) (?:us|americain\w*|anglais)\b/},
  funk_br: {label: 'funk brésilien', langue: 'pt', artistes: ['Anitta', 'Ludmilla', 'MC Kevin o Chris', 'Pedro Sampaio', 'MC Fioti', 'Kevinho'], words: /\b(?:baile )?funk (?:bresilien\w*|carioca)\b|\bbaile funk\b/},
  bossa: {label: 'bossa nova', langue: 'pt', artistes: ['João Gilberto', 'Astrud Gilberto', 'Stan Getz', 'Toquinho', 'Gilberto Gil', 'Caetano Veloso', 'Marisa Monte'], words: /\bbossa(?: nova)?(?: bresilien\w*)?\b/},
  samba: {label: 'samba brésilienne', langue: 'pt', artistes: ['Jorge Ben Jor', 'Seu Jorge', 'Cartola', 'Alcione', 'Gilberto Gil', 'Toquinho'], words: /\bsamba\w*(?: bresilien\w*)?\b/},
  bresil: {label: 'musique brésilienne', langue: 'pt', artistes: ['Seu Jorge', 'Jorge Ben Jor', 'Caetano Veloso', 'Marisa Monte', 'Gilberto Gil', 'Anitta'], words: /\b(?:bresil\w*|brazil\w*|mpb)\b/},
  rap: {label: 'rap', artistes: ['Kendrick Lamar', 'Drake', 'Eminem', 'Booba', 'Ninho', 'Damso'], words: /\b(?:rap|hip ?hop)\b/},
  variete_fr: {label: 'chanson française', langue: 'fr', artistes: ['Francis Cabrel', 'Jean-Jacques Goldman', 'Michel Sardou', 'Renaud', 'Alain Souchon', 'France Gall', 'Charles Aznavour'], words: /\b(?:variete\w*|chanson francaise)\b/},
  rock: {label: 'rock', artistes: ['Nirvana', 'Foo Fighters', 'Arctic Monkeys', 'Muse', 'The Rolling Stones', 'AC/DC', 'The Strokes'], words: /\brock\b/},
  metal: {label: 'metal', artistes: ['Metallica', 'Slipknot', 'System Of A Down', 'Linkin Park', 'Iron Maiden', 'Korn', 'Rammstein'], words: /\bm[e]tal\b/},
  jazz: {label: 'jazz', artistes: ['Miles Davis', 'John Coltrane', 'Bill Evans', 'Chet Baker', 'Dave Brubeck', 'Ella Fitzgerald', 'Louis Armstrong'], words: /\bjazz\w*\b/},
  classique: {label: 'classique', artistes: ['Ludovico Einaudi', 'Max Richter', 'Frédéric Chopin', 'Claude Debussy', 'Erik Satie', 'Yann Tiersen', 'Hans Zimmer'], words: /\b(?:musique classique|classique|piano)\b/},
  house: {label: 'house', artistes: ['Disclosure', 'Fisher', 'Chris Lake', 'Duke Dumont', 'MK', 'Purple Disco Machine', 'CamelPhat'], words: /\bhouse\b/},
  techno: {label: 'techno', artistes: ['Charlotte de Witte', 'Amelie Lens', 'Boris Brejcha', 'Carl Cox', 'Adam Beyer'], words: /\btechno\b/},
  electro: {label: 'électro', artistes: ['David Guetta', 'Calvin Harris', 'Martin Garrix', 'Avicii', 'Daft Punk', 'DJ Snake'], words: /\b(?:electro\w*|edm|dance music)\b/},
  reggaeton: {label: 'reggaeton', langue: 'es', artistes: ['Bad Bunny', 'J Balvin', 'Daddy Yankee', 'Ozuna', 'Maluma', 'Karol G'], words: /\b(?:reggaeton|latino\w*)\b/},
  reggae: {label: 'reggae', artistes: ['Bob Marley & The Wailers', 'Damian Marley', 'Alpha Blondy', 'Tryo', 'Peter Tosh', 'UB40'], words: /\breggae\b/},
  afro: {label: 'afrobeats', artistes: ['Burna Boy', 'Wizkid', 'Rema', 'Davido', 'CKay', 'Aya Nakamura'], words: /\b(?:afro\w*|amapiano)\b/},
  rnb: {label: 'R&B', artistes: ['SZA', 'The Weeknd', 'Frank Ocean', 'Brent Faiyaz', 'Alicia Keys', 'Usher'], words: /\b(?:r ?n ?b|r&b)\b/},
  soul: {label: 'soul', artistes: ['Marvin Gaye', 'Aretha Franklin', 'Otis Redding', 'Bill Withers', 'Al Green', 'Amy Winehouse'], words: /\bsoul\b/},
  funk_disco: {label: 'funk et disco', artistes: ['Earth, Wind & Fire', 'Chic', 'Kool & The Gang', 'Michael Jackson', 'Jamiroquai', 'Bee Gees'], words: /\b(?:funk\w*|disco)\b/},
  lofi: {label: 'lo-fi', artistes: ['Joji', 'potsu', 'Kupla', 'Idealism', 'jinsang', 'Powfu'], words: /\blo ?-?fi\b/},
  folk: {label: 'folk', artistes: ['Bon Iver', 'Fleet Foxes', 'Nick Drake', 'Iron & Wine', 'The Lumineers', 'Angus & Julia Stone'], words: /\bfolk\b/},
  country: {label: 'country', langue: 'en', artistes: ['Johnny Cash', 'Luke Combs', 'Morgan Wallen', 'Dolly Parton', 'Chris Stapleton'], words: /\bcountry\b/},
  kpop: {label: 'K-pop', artistes: ['BTS', 'BLACKPINK', 'TWICE', 'Stray Kids', 'NewJeans'], words: /\bk ?-?pop\b/},
  pop: {label: 'pop', artistes: ['Taylor Swift', 'Dua Lipa', 'Harry Styles', 'Ed Sheeran', 'Ariana Grande', 'Billie Eilish'], words: /\bpop\b/},
};

const names = (raw: unknown, max: number) => (Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map(x => x.trim().slice(0, 80)).slice(0, max);
export const readLang = (raw: unknown): Lang | undefined => ((LANGS as readonly unknown[]).includes(raw) ? raw as Lang : undefined);

export function styleOf(genre: string, extra: string[] = [], langue?: Lang): Style {
  const entry = STYLES[genre];
  const lang = langue ?? entry.langue;
  return {genre, label: entry.label, artistes: [...new Set([...entry.artistes, ...extra])], ...(lang ? {langue: lang} : {})};
}

/** Le style donné par le modèle : un genre du catalogue, ou « autre » avec ses propres artistes de référence. */
export function readStyle(raw: any): Style | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const artistes = names(raw.artistes, 8), langue = readLang(raw.langue);
  if (typeof raw.genre === 'string' && Object.hasOwn(STYLES, raw.genre)) return styleOf(raw.genre, artistes, langue);
  const label = typeof raw.nom === 'string' ? raw.nom.trim().slice(0, 40) : '';
  if (!artistes.length && !langue) return undefined;
  return {label: label || artistes.slice(0, 2).join(', ') || langue!, artistes, ...(langue ? {langue} : {})};
}

/** Les styles nommés dans une phrase déjà mise à plat (minuscules, sans accents), dans l'ordre où ils sont dits. */
export function findStyles(text: string): {genre: string; at: number}[] {
  let rest = text;
  const found: {genre: string; at: number}[] = [];
  for (const [genre, entry] of Object.entries(STYLES)) {
    if (!entry.words) continue;
    for (let m = entry.words.exec(rest); m; m = entry.words.exec(rest)) {
      found.push({genre, at: m.index});
      rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
  }
  // « rap énervé français » : le rap suivi de peu de « français » est du rap français.
  for (const f of found) if (f.genre === 'rap' && /^(?:rap|hip ?hop)(?: [a-z]+){0,3} (?:francais\w*|fr)\b/.test(text.slice(f.at))) f.genre = 'rap_fr';
  return found.sort((x, y) => x.at - y.at);
}

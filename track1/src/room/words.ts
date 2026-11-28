// Les mots de la soirée (maquette 6, « l'alchimie ») : un pote ajoute « cuivres » au lieu d'un son, et la playlist
// penche vers des titres cuivrés. Un dictionnaire français → court texte anglais (le « prompt ») envoyé à l'encodeur
// de texte de CLAP. `resolveWord` lit le dictionnaire (et ses variantes) ; un mot qui n'y est pas passe ensuite par
// lexicon.ts (repli immédiat, puis traduction en arrière-plan gardée dans data/room/words.json).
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
// Rendus mal par CLAP le 28 nov., gardés quand même avec le prompt le plus juste (un mot n'est plus jamais refusé) :
// flûte, accordéon, harpe, orgue, basse (AC/DC et Lana Del Rey en tête), chœur (Hans Zimmer, Billie Eilish), joyeux
// et fête (Metallica, Adele), romantique (que du classique), reggae (Fela Kuti, Snarky Puppy ; Bob Marley 8e), disco
// (Kraftwerk, Nick Drake), soul (Hans Zimmer), house, dansant, latino (Lana Del Rey en tête), afrobeat (du rap), r&b
// (Erik Satie en tête).
//
// Le dictionnaire élargi (MORE_WORDS, 28 nov. au soir) : environ 130 mots de plus, prompts anglais écrits à la main.
// Seuls quelques-uns ont été réécoutés sur le même vivier de 149 extraits :
//   orchestre « full orchestra, strings and brass » : Max Richter (3,7), Vivaldi (3,7), Radulović (3,4), Einaudi,
//     Yann Tiersen, Simon Preston, Hans Zimmer. (« symphony orchestra » : pareil, Glenn Miller et Coltrane plus haut.)
//   mélancolique « melancholic piano and strings » : Einaudi (3,4), Satie, Vivaldi, Hans Zimmer, Max Richter.
//     (« melancholic, sad and wistful » faisait monter Metallica et Snarky Puppy.)
//   fête « club dance music with a pumping beat » : Justice (2,6), Aphex Twin, Angèle, Kraftwerk, Bebe Rexha, Shakira.
//     Moyen. (« party dance music » mettait AC/DC en tête.)
//   été « summer hit, sunny tropical dance pop » : AC/DC, Lana Del Rey, Kraftwerk. Mal rendu, aucun prompt essayé
//     ne fait mieux (« tropical house » : Lana Del Rey, Metallica).
//   rap et saxophone : ceux du haut (8 et 10 sur 10).
// Le français tel quel : CLAP le comprend un peu quand le mot ressemble à l'anglais (« orchestre » : Max Richter,
// Vivaldi, Simon Preston en tête, comme « symphony orchestra »), pas sinon (« fête » : Kirk Franklin, Gilberto Gil ;
// « été » : Jean-Michel Jarre, Aphex Twin). D'où le repli de lexicon.ts, puis la traduction.

/**
 * Un mot compris. `some` : le mot avec son article, pour les phrases (« des cuivres ») ; `them` : le pronom qui le
 * reprend (« la playlist penche vers eux ») ; `aliases` : d'autres façons de le taper. Un mot libre (traduit par
 * le lexique, `free: true`) n'a ni `some` ni `them` : les phrases le citent entre guillemets. `rough` : le repli (le
 * mot tel quel pour CLAP), en attendant sa traduction.
 */
export type WordDef = {id: string; label: string; prompt: string; some?: string; them?: string; chip?: boolean; aliases?: string[]; free?: boolean; rough?: boolean};

export const ROOM_WORDS: readonly WordDef[] = [
  // Instruments
  {id: 'cuivres', label: 'Cuivres', prompt: 'funky horn section', some: 'des cuivres', them: 'eux', chip: true},
  {id: 'guitare', label: 'Guitare saturée', prompt: 'distorted electric guitar riff, heavy rock', some: 'de la guitare saturée', them: 'elle', chip: true, aliases: ['guitare saturee', 'guitare electrique', 'riff']},
  {id: 'piano', label: 'Piano', prompt: 'piano', some: 'du piano', them: 'lui', chip: true},
  {id: 'cordes', label: 'Cordes', prompt: 'orchestral string section, violins and cellos', some: 'des cordes', them: 'elles', chip: true},
  {id: 'saxophone', label: 'Saxophone', prompt: 'saxophone', some: 'du saxophone', them: 'lui', aliases: ['sax', 'saxo']},
  {id: 'trompette', label: 'Trompette', prompt: 'trumpet', some: 'de la trompette', them: 'elle'},
  {id: 'violon', label: 'Violon', prompt: 'solo violin', some: 'du violon', them: 'lui'},
  {id: 'batterie', label: 'Batterie', prompt: 'drum solo, loud drums', some: 'de la batterie', them: 'elle', aliases: ['percussions', 'tambours']},
  {id: 'voix', label: 'Voix', prompt: 'a cappella singing voice', some: 'des voix', them: 'elles', aliases: ['chant', 'a cappella', 'chanteuse']},
  // Ambiances
  {id: 'calme', label: 'Calme', prompt: 'calm, soft and quiet', some: 'du calme', them: 'lui', chip: true, aliases: ['doux', 'douceur', 'chill', 'tranquille', 'apaisant', 'relaxant', 'relax', 'sieste']},
  {id: 'triste', label: 'Triste', prompt: 'sad and melancholic', some: 'de la tristesse', them: 'elle', aliases: ['tristesse']},
  {id: 'planant', label: 'Planant', prompt: 'ambient, dreamy and atmospheric', some: 'une ambiance planante', them: 'elle', aliases: ['ambient', 'reveur', 'atmospherique']},
  {id: 'sombre', label: 'Sombre', prompt: 'dark and ominous', some: 'une ambiance sombre', them: 'elle'},
  {id: 'energique', label: 'Énergique', prompt: 'energetic electric guitar and loud drums', some: 'de l’énergie', them: 'elle', aliases: ['energie', 'puissant']},
  // Genres
  {id: 'electro', label: 'Électro', prompt: 'electronic dance music with synthesizers', some: 'de l’électro', them: 'elle', chip: true, aliases: ['electronique', 'edm']},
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
  ...more(),
];

/**
 * Le dictionnaire élargi : [identifiant, libellé, prompt, variantes]. Sans `some` ni `them`, les phrases citent le
 * libellé entre guillemets (« Bia a demandé « orchestre » : la playlist penche de ce côté »).
 */
function more(): WordDef[] {
  const table: [string, string, string, string[]?][] = [
    // Instruments
    ['orchestre', 'Orchestre', 'full orchestra, strings and brass', ['orchestral', 'symphonique', 'orchestre symphonique']],
    ['flute', 'Flûte', 'flute melody', ['flutes']],
    ['accordeon', 'Accordéon', 'accordion, french musette', ['musette']],
    ['harpe', 'Harpe', 'harp arpeggios', []],
    ['orgue', 'Orgue', 'church pipe organ', ['orgue d eglise']],
    ['basse', 'Basse', 'deep groovy bass line', ['grosse basse', 'basses', 'bass']],
    ['contrebasse', 'Contrebasse', 'upright double bass, walking bass line', []],
    ['violoncelle', 'Violoncelle', 'solo cello', ['cello']],
    ['clarinette', 'Clarinette', 'clarinet', []],
    ['trombone', 'Trombone', 'trombone', []],
    ['tuba', 'Tuba', 'tuba and brass band', []],
    ['ukulele', 'Ukulélé', 'ukulele strumming', []],
    ['banjo', 'Banjo', 'banjo, bluegrass', []],
    ['harmonica', 'Harmonica', 'blues harmonica', []],
    ['cornemuse', 'Cornemuse', 'bagpipes', []],
    ['sitar', 'Sitar', 'indian sitar', []],
    ['kora', 'Kora', 'west african kora', []],
    ['djembe', 'Djembé', 'djembe hand drums', ['tam tam']],
    ['steel drum', 'Steel drum', 'caribbean steel drums', ['steeldrum']],
    ['marimba', 'Marimba', 'marimba', ['xylophone', 'balafon']],
    ['cloches', 'Cloches', 'bells and chimes', ['clochettes', 'carillon']],
    ['sifflement', 'Sifflement', 'whistling melody', ['siffler', 'sifflet']],
    ['beatbox', 'Beatbox', 'beatbox', []],
    ['choeur', 'Chœur', 'large choir singing', ['chorale', 'choeurs', 'chœur']],
    ['guitare classique', 'Guitare classique', 'classical nylon string guitar', ['guitare seche', 'guitare espagnole']],
    ['piano electrique', 'Piano électrique', 'electric piano, rhodes', ['rhodes', 'clavier']],
    ['clavecin', 'Clavecin', 'harpsichord, baroque', []],
    ['synthe', 'Synthé', 'analog synthesizer melody', ['synthetiseur', 'synthes', 'synthétiseur']],
    ['808', '808', '808 bass and hi-hats', []],
    // Voix
    ['voix grave', 'Voix grave', 'deep male voice', ['voix d homme', 'grave']],
    ['voix aigue', 'Voix aiguë', 'high female voice', ['voix de femme', 'voix feminine']],
    ['falsetto', 'Falsetto', 'falsetto singing', ['voix de tete']],
    ['autotune', 'Autotune', 'auto-tuned vocals', ['auto tune']],
    ['murmure', 'Murmure', 'whispered vocals', ['chuchote', 'chuchotement', 'murmures']],
    ['cri', 'Cris', 'screaming vocals', ['cris', 'hurlement']],
    ['opera', 'Opéra', 'opera singer, operatic soprano', ['lyrique', 'soprano']],
    ['gospel', 'Gospel', 'gospel choir', []],
    // Émotions et ambiances
    ['melancolique', 'Mélancolique', 'melancholic piano and strings', ['melancolie', 'mélancolie']],
    ['nostalgique', 'Nostalgique', 'nostalgic, wistful and bittersweet', ['nostalgie']],
    ['joyeux', 'Joyeux', 'happy, cheerful and upbeat', ['joie', 'gai', 'heureux', 'bonne humeur', 'joyeuse']],
    ['romantique', 'Romantique', 'romantic love song, tender', ['amour', 'amoureux', 'love']],
    ['mysterieux', 'Mystérieux', 'mysterious and suspenseful', ['mystere', 'mystique']],
    ['epique', 'Épique', 'epic cinematic orchestra', ['heroique', 'grandiose']],
    ['colere', 'Colère', 'angry, aggressive and intense', ['rage', 'enerve', 'agressif', 'violent']],
    ['sensuel', 'Sensuel', 'sensual, slow and seductive', ['sexy', 'seduction']],
    ['zen', 'Zen', 'meditative and peaceful', ['meditation', 'yoga', 'serein', 'paisible']],
    ['euphorique', 'Euphorique', 'euphoric, uplifting', ['euphorie', 'extase']],
    ['angoissant', 'Angoissant', 'tense, anxious and eerie', ['inquietant', 'flippant', 'peur', 'horreur', 'effrayant']],
    ['solaire', 'Solaire', 'bright and sunny', ['lumineux', 'soleil', 'ensoleille']],
    ['chaleureux', 'Chaleureux', 'warm and cozy', ['cosy', 'chaleur', 'chaud', 'douillet']],
    ['froid', 'Froid', 'cold, icy and minimal', ['glacial', 'glace']],
    ['groove', 'Groove', 'tight groovy rhythm section', ['groovy']],
    ['dramatique', 'Dramatique', 'dramatic', ['drame', 'tragique']],
    ['motivant', 'Motivant', 'motivational, powerful and uplifting', ['motivation', 'inspirant']],
    ['intense', 'Intense', 'intense and powerful', ['intensite']],
    ['fete', 'Fête', 'club dance music with a pumping beat', ['festif', 'party', 'soiree', 'faire la fete', 'ambiance']],
    // Tempo et texture
    ['rapide', 'Rapide', 'fast tempo, high energy', ['vite', 'speed']],
    ['lent', 'Lent', 'slow tempo, gentle', ['lente', 'doucement']],
    ['dansant', 'Dansant', 'danceable four on the floor beat', ['danse', 'danser', 'entrainant']],
    ['minimaliste', 'Minimaliste', 'minimal and sparse', ['minimal', 'epure']],
    ['lourd', 'Lourd', 'heavy and loud', ['bourrin', 'fort']],
    ['leger', 'Léger', 'light and airy', ['aerien', 'legere']],
    ['ballade', 'Ballade', 'slow ballad', ['slow']],
    // Genres
    ['reggae', 'Reggae', 'reggae, offbeat guitar skank', ['ragga']],
    ['dub', 'Dub', 'dub reggae, deep bass and echo', []],
    ['disco', 'Disco', 'disco, four on the floor with strings', []],
    ['soul', 'Soul', 'soul music, warm vocals and horns', []],
    ['house', 'House', 'house music, four on the floor', []],
    ['rnb', 'R&B', 'smooth r&b vocals', ['r&b', 'r and b', 'rn b']],
    ['afrobeat', 'Afrobeat', 'afrobeat, polyrhythmic percussion and horns', []],
    ['afrobeats', 'Afrobeats', 'afrobeats, afro pop dance rhythm', ['afro', 'afropop', 'afro pop']],
    ['latino', 'Latino', 'latin music, salsa percussion', ['latin', 'latine']],
    ['salsa', 'Salsa', 'salsa, brass and congas', []],
    ['reggaeton', 'Reggaeton', 'reggaeton beat, dembow rhythm', ['dembow']],
    ['samba', 'Samba', 'brazilian samba, batucada drums', ['batucada']],
    ['funk bresilien', 'Funk brésilien', 'brazilian funk, baile funk beat', ['baile funk', 'funk carioca', 'funk brasileiro']],
    ['flamenco', 'Flamenco', 'flamenco guitar and handclaps', []],
    ['tango', 'Tango', 'argentine tango, bandoneon', []],
    ['blues', 'Blues', 'blues guitar and voice', []],
    ['country', 'Country', 'country music, twangy guitar', ['western', 'cowboy']],
    ['punk', 'Punk', 'fast punk rock', []],
    ['grunge', 'Grunge', 'grunge, distorted guitars', []],
    ['hard rock', 'Hard rock', 'hard rock, loud guitar riffs', []],
    ['indie', 'Indie', 'indie rock, jangly guitars', ['rock inde', 'indie rock']],
    ['pop', 'Pop', 'catchy pop song', ['tube', 'mainstream']],
    ['kpop', 'K-pop', 'k-pop, polished dance pop', ['k pop']],
    ['chanson', 'Chanson française', 'french chanson, accordion and voice', ['chanson francaise', 'variete', 'variete francaise']],
    ['baroque', 'Baroque', 'baroque harpsichord and strings', []],
    ['drum and bass', 'Drum and bass', 'drum and bass, fast breakbeats', ['dnb', 'jungle']],
    ['dubstep', 'Dubstep', 'dubstep wobble bass', []],
    ['trance', 'Trance', 'trance, uplifting synth arpeggios', []],
    ['lofi', 'Lo-fi', 'lo-fi hip hop beat, mellow', ['lo fi', 'lofi hip hop']],
    ['swing', 'Swing', 'big band swing', ['big band']],
    ['bebop', 'Bebop', 'fast bebop jazz', ['be bop']],
    ['zouk', 'Zouk', 'zouk, caribbean dance', ['kompa', 'antilles']],
    ['rai', 'Raï', 'algerian rai, oriental synths', []],
    ['oriental', 'Oriental', 'middle eastern oriental music, oud', ['arabe', 'maghreb', 'oud']],
    ['celtique', 'Celtique', 'celtic folk, fiddle and tin whistle', ['irlandais', 'breton', 'bretagne', 'irlande']],
    ['drill', 'Drill', 'uk drill beat, sliding 808 bass', []],
    ['grime', 'Grime', 'uk grime, fast rap over electronic beat', []],
    ['synthwave', 'Synthwave', '80s synthwave, retro synths', ['retrowave']],
    ['musique de film', 'Musique de film', 'cinematic film score', ['film', 'cinema', 'bande originale', 'bo']],
    ['jeu video', 'Jeu vidéo', '8-bit video game music, chiptune', ['chiptune', '8 bit', 'retro gaming']],
    ['berceuse', 'Berceuse', 'lullaby, gentle music box', ['boite a musique', 'dodo']],
    ['fanfare', 'Fanfare', 'brass band fanfare', ['marche', 'harmonie']],
    ['lounge', 'Lounge', 'chill lounge music, laid back', ['apero', 'aperitif', 'cocktail']],
    // Époques
    ['annees 60', 'Années 60', '1960s rock and roll', ['60s', 'sixties', 'yeye']],
    ['annees 70', 'Années 70', '1970s funk and disco', ['70s', 'seventies']],
    ['annees 80', 'Années 80', '1980s synth pop', ['80s', 'eighties']],
    ['annees 90', 'Années 90', '1990s eurodance and hip hop', ['90s', 'nineties']],
    ['annees 2000', 'Années 2000', '2000s pop and r&b', ['2000s']],
    ['retro', 'Rétro', 'retro vintage sound', ['vintage', 'old school', 'oldschool', 'vieux']],
    ['futuriste', 'Futuriste', 'futuristic electronic sounds', ['futur', 'futuristique']],
    ['moderne', 'Moderne', 'modern polished production', ['actuel']],
    ['medieval', 'Médiéval', 'medieval music, lute and flute', ['moyen age', 'renaissance']],
    // Moments, saisons et lieux
    ['ete', 'Été', 'summer hit, sunny tropical dance pop', ['summer', 'vacances', 'tropical']],
    ['hiver', 'Hiver', 'cold winter, gentle and melancholic', ['neige', 'noel']],
    ['automne', 'Automne', 'autumn, warm acoustic and melancholic', []],
    ['printemps', 'Printemps', 'spring, light and cheerful', []],
    ['plage', 'Plage', 'beach, tropical and relaxed', ['bord de mer']],
    ['nuit', 'Nuit', 'late night, dark and moody', ['soir', 'minuit', 'nocturne', 'tard']],
    ['matin', 'Matin', 'morning, fresh and gentle', ['reveil', 'aube', 'petit dejeuner']],
    ['soleil couchant', 'Soleil couchant', 'warm mellow sunset mood, soft guitar and keys', ['coucher de soleil', 'crepuscule', 'golden hour', 'sunset']],
    ['pluie', 'Pluie', 'rainy day, soft and melancholic', ['pluvieux', 'orage']],
    ['mer', 'Mer', 'ocean waves, calm and expansive', ['ocean', 'vagues']],
    ['foret', 'Forêt', 'forest, nature sounds, acoustic', ['nature', 'campagne']],
    ['ville', 'Ville', 'urban city night, hip hop', ['urbain', 'rue', 'banlieue']],
    ['espace', 'Espace', 'spacey, cosmic synths', ['cosmique', 'etoiles', 'galaxie', 'cosmos']],
    ['desert', 'Désert', 'desert blues, hypnotic guitar', ['sahara', 'touareg']],
    ['afrique', 'Afrique', 'african rhythms and percussion', ['africain', 'africaine']],
    ['bresil', 'Brésil', 'brazilian rhythms, samba and bossa', ['bresilien', 'rio']],
    ['cuba', 'Cuba', 'cuban son, trumpet and congas', ['cubain']],
    ['inde', 'Inde', 'indian music, sitar and tabla', ['indien', 'bollywood']],
    ['japon', 'Japon', 'japanese traditional music, koto', ['japonais']],
    ['paris', 'Paris', 'parisian french chanson, accordion', ['parisien']],
    ['club', 'Club', 'club night, pumping dance beat', ['boite', 'boite de nuit', 'discotheque', 'rave']],
    ['route', 'Road trip', 'road trip driving music', ['road trip', 'voiture', 'voyage', 'conduire']],
    ['sport', 'Sport', 'workout music, energetic and pumping', ['muscu', 'running', 'courir', 'salle de sport']],
    ['diner', 'Dîner', 'dinner jazz, soft background', ['repas', 'restaurant']],
    ['concentration', 'Concentration', 'focus music, minimal ambient', ['travail', 'travailler', 'etudier', 'focus', 'reviser']],
  ];
  return table.map(([id, label, prompt, aliases]) => ({id, label, prompt, ...(aliases?.length ? {aliases} : {})}));
}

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
  return def.some && def.them ? `${who} ${def.some} : la playlist penche vers ${def.them}.` : `${who} « ${quoted(def)} » : la playlist penche de ce côté.`;
}

/** Le mot cité dans une phrase : le libellé du dictionnaire en minuscules (« orchestre »), un mot libre tel que tapé. */
export function quoted(def: WordDef): string {
  return def.free ? def.label : def.label.toLocaleLowerCase('fr');
}

function listNames(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`;
}

/** Les puces affichées par la page (GET /room/api/words). */
export function wordChips(): {id: string; label: string}[] {
  return ROOM_WORDS.filter((w) => w.chip).map(({id, label}) => ({id, label}));
}

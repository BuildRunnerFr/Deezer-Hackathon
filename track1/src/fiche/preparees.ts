// Fiches préparées et relues à la main pour les artistes de la démo (étape 3 de demo/SCRIPT.md).
// Clé : identifiant Deezer de l'artiste. Une fiche ici passe avant Wikidata et marche sans réseau.
// Chaque phrase doit être vraie et sourcée : on indique les pages d'où elle vient.
// `name` est le nom affiché par Deezer ; la bio commence par ce nom, écrit comme il se prononce.
// Identité vérifiée le 28 nov. : identifiant Deezer égal à la propriété P2722 de Wikidata, sauf mention contraire.
// Pas de fiche, faute de source qui confirme l'identité : Saint DX (13641021), Goh Dedi (247285902),
// Arruda (6131336, nom trop courant pour être sûr), DDJ" (220098665, aucune source).
// Fiche « catalogue » : sans page Wikipédia ni Wikidata sûre, la bio ne dit que ce que montre l'API publique Deezer
// (genre de ses albums, titre en tête, artistes proches), sans pays ni accord de genre qu'aucune source n'atteste.
// `genres` (facultatif) remplace les genres lus sur ses albums Deezer quand ils trompent (pastille « Pop » d'Eduardo Gudin).
import type {Fiche} from './fiche.ts';

export const PREPARED: Record<string, Fiche> = {
  // L'artiste underground du trajet du pitch (entre Elizeth Cardoso et Cartola), étape 3 de la démo.
  '121890': {
    artistId: '121890',
    name: 'Eduardo Gudin',
    country: 'Brésil',
    bio20s: 'Eduardo Gudin, né à São Paulo le 14 octobre 1950, est un compositeur, guitariste, arrangeur et producteur brésilien. Il a composé plus de trois cents chansons.',
    // Ses albums Deezer les plus suivis sont rangés en « Pop » : faux pour un compositeur de samba.
    genres: ['Musique brésilienne'],
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q10270691', 'https://fr.wikipedia.org/wiki/Eduardo_Gudin'],
  },
  // Wikidata l'intitule « Siméo », Deezer « CHATON » : même personne (P2722 = 262988). Siméo est un pseudonyme, pas son vrai nom.
  '262988': {
    artistId: '262988',
    name: 'CHATON',
    country: 'France',
    bio20s: 'Chaton, de son vrai nom Simon Cohen, est un chanteur, auteur et compositeur français né à Lyon en 1983. Il est aussi connu sous le pseudonyme de Siméo.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q3484825', 'https://fr.wikipedia.org/wiki/Chaton_(chanteur)'],
  },
  // Pas d'article Wikipédia : nom de naissance (P1477), lieu (P19 Rouen), date (P569) et métier (P106) lus sur Wikidata.
  '4346637': {
    artistId: '4346637',
    name: 'MA2X',
    country: 'France',
    bio20s: 'MA2X, de son vrai nom Maxence Sproule, est un rappeur français né à Rouen le 7 janvier 1996.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q33264784'],
  },
  // Wikidata n'a pas d'identifiant Deezer pour lui. Identité par concordance : nom, funk, Brésil (Wikidata et Wikipédia PT),
  // et son succès « Cavalo de Troia » cité par Wikipédia figure parmi les titres de l'artiste Deezer 8125513.
  '8125513': {
    artistId: '8125513',
    name: 'Mc Kevin',
    country: 'Brésil',
    bio20s: 'Mc Kevin, de son vrai nom Kevin Nascimento Bueno, était un chanteur de funk brésilien né à São Paulo en 1998 et mort en 2021. Il est connu pour Cavalo de Troia.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q106909968', 'https://pt.wikipedia.org/wiki/MC_Kevin'],
  },
  '243303': {
    artistId: '243303',
    name: 'Demonios Da Garoa',
    country: 'Brésil',
    bio20s: 'Demônios da Garoa est un groupe de samba brésilien formé à São Paulo en 1943. Son plus grand succès est Trem das Onze.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q5256439', 'https://fr.wikipedia.org/wiki/Dem%C3%B4nios_da_Garoa'],
  },
  '369185': {
    artistId: '369185',
    name: 'Os Originais Do Samba',
    country: 'Brésil',
    bio20s: "Os Originais do Samba est un groupe de samba brésilien formé à Rio de Janeiro dans les années 1960. C'est le premier groupe de samba à s'être produit à l'Olympia de Paris.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q10342046', 'https://fr.wikipedia.org/wiki/Os_Originais_do_Samba'],
  },
  '13726': {
    artistId: '13726',
    name: 'Moreira da Silva',
    country: 'Brésil',
    bio20s: 'Moreira da Silva, né à Rio de Janeiro en 1902 et mort en 2000, est un chanteur et compositeur brésilien. Il est considéré comme le créateur de la samba de breque.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q3891609', 'https://fr.wikipedia.org/wiki/Moreira_da_Silva'],
  },
  '243549': {
    artistId: '243549',
    name: 'Elizeth Cardoso',
    country: 'Brésil',
    bio20s: 'Elizeth Cardoso est une chanteuse brésilienne née à Rio de Janeiro en 1920 et morte en 1990. Au Brésil, on la surnommait la Divine.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q1402657', 'https://fr.wikipedia.org/wiki/Elizeth_Cardoso'],
  },
  '9726': {
    artistId: '9726',
    name: 'Edu Lobo',
    country: 'Brésil',
    bio20s: 'Edu Lobo, né à Rio de Janeiro en 1943, est un chanteur, guitariste et compositeur brésilien. Il fait partie de la seconde génération de la bossa nova.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q978375', 'https://fr.wikipedia.org/wiki/Edu_Lobo'],
  },
  // Année de naissance omise : Wikidata donne 1927 et 1929.
  '99113': {
    artistId: '99113',
    name: 'Paulinho Nogueira',
    country: 'Brésil',
    bio20s: 'Paulinho Nogueira est un auteur-compositeur-interprète et guitariste brésilien, né à Campinas et mort à São Paulo en 2003.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q2570553', 'https://fr.wikipedia.org/wiki/Paulinho_Nogueira'],
  },
  // Wikidata n'a pas d'identifiant Deezer pour lui. Identité par concordance : nom, samba, Brésil (Wikidata et Wikipédia PT),
  // et « Naquela Mesa », classique de la samba, parmi les titres de l'artiste Deezer 265821.
  '265821': {
    artistId: '265821',
    name: 'Leandro Sapucahy',
    country: 'Brésil',
    bio20s: 'Leandro Sapucahy, né à Rio de Janeiro en 1970, est un producteur, chanteur, percussionniste et compositeur brésilien. Il a marqué de nombreux disques de samba.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q20048141', 'https://pt.wikipedia.org/wiki/Leandro_Sapucahy'],
  },
  // L'underground du trajet Paris → drill UK → samba (étape 3), entre Headie One et Central Cee.
  // Wikidata n'a pas d'identifiant Deezer pour lui. Identité certaine : ses trois titres Deezer (Gentleman, Tropical, Oh My)
  // sont les trois succès que cite Wikipédia EN.
  '573116': {
    artistId: '573116',
    name: 'SL',
    country: 'Royaume-Uni',
    bio20s: 'SL est un rappeur britannique masqué de Thornton Heath, dans le sud de Londres. Son premier single, Gentleman, sorti quand il avait quinze ans, est devenu un hymne de la rue.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q65029166', 'https://en.wikipedia.org/wiki/SL_(rapper)'],
  },
  '77112962': {
    artistId: '77112962',
    name: 'French The Kid',
    country: 'Royaume-Uni',
    bio20s: 'French The Kid est un rappeur et chanteur britannique né en 1999. Enfant, il a vécu en Australie puis dans le sud-ouest de la France, où il a découvert PNL et Jul.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q111589180', 'https://en.wikipedia.org/wiki/French_the_Kid'],
  },
  // Wikidata n'a pas d'identifiant Deezer pour lui. Identité certaine : la discographie Deezer de 255342802 contient
  // English Dubbed, City of God, ReBourne, Gilberto's Son et Jason Bourne, tous cités par Wikipédia EN.
  '255342802': {
    artistId: '255342802',
    name: 'Blanco',
    country: 'Royaume-Uni',
    bio20s: "Blanco est un rappeur et chanteur anglais d'origine angolaise, ancien membre du groupe de drill Harlem Spartans. Sa première mixtape, City of God, est sortie en 2021.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q111947937', 'https://en.wikipedia.org/wiki/Blanco_(British_rapper)', 'https://api.deezer.com/artist/255342802/albums'],
  },

  // Artistes les plus aimés du profil de démo (29 nov.) : identité vérifiée par P2722 de Wikidata (requête du 29 nov.),
  // texte tiré du résumé Wikipédia FR, raccourci à la main sans rien ajouter. Préparées pour que la démo ne dépende pas
  // de Wikimédia, déjà saturé par la salle (erreur 429 le 29 nov.).
  // Restent sans fiche préparée : J. Cole, Future, Travis Scott (P2722 confirmé, résumé Wikipédia non lu : quota),
  // Pedro Sampaio (P2722 mais pas de page Wikipédia FR), MC Kevin o Chris, DENNIS, Mc Hariel (aucun P2722).
  '259': {
    artistId: '259',
    name: 'Michael Jackson',
    country: 'États-Unis',
    bio20s: "Michael Jackson était un auteur-compositeur-interprète, danseur-chorégraphe et acteur américain, né en 1958 et mort en 2009. C'est l'artiste le plus récompensé de l'histoire de la musique.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q2831', 'https://fr.wikipedia.org/wiki/Michael_Jackson'],
  },
  '4510044': {
    artistId: '4510044',
    name: 'Laylow',
    country: 'France',
    bio20s: 'Laylow, de son vrai nom Jérémy Larroux, est un rappeur et chanteur français né à Toulouse en 1993.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q96386530', 'https://fr.wikipedia.org/wiki/Laylow'],
  },
  '1412564': {
    artistId: '1412564',
    name: 'Nekfeu',
    country: 'France',
    bio20s: "Nekfeu, de son vrai nom Ken Samaras, est un rappeur, chanteur et acteur français né en 1990 à La Trinité, dans les Alpes-Maritimes.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q19897862', 'https://fr.wikipedia.org/wiki/Nekfeu'],
  },
  '4428187': {
    artistId: '4428187',
    name: 'Alpha Wann',
    country: 'France',
    bio20s: "Alpha Wann est un rappeur français né à Paris en 1989. Il est membre de l'ancien groupe 1995 et du collectif L'Entourage.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q65147968', 'https://fr.wikipedia.org/wiki/Alpha_Wann'],
  },
  '13918545': {
    artistId: '13918545',
    name: 'Tiakola',
    country: 'France',
    bio20s: 'Tiakola, de son vrai nom William Mundala, est un rappeur, chanteur et producteur de musique français né à Bondy en 1999.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q110409381', 'https://fr.wikipedia.org/wiki/Tiakola'],
  },
  '1479842': {
    artistId: '1479842',
    name: 'PLK',
    country: 'France',
    bio20s: 'PLK, de son vrai nom Mathieu Pruski, est un rappeur et chanteur français né à Paris en 1997. Il est membre du groupe Panama Bende.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q65153697', 'https://fr.wikipedia.org/wiki/PLK_(rappeur)'],
  },
  '8873540': {
    artistId: '8873540',
    name: 'Gazo',
    country: 'France',
    bio20s: "Gazo, de son vrai nom Ibrahima Diakité, est un rappeur français né à Châteauroux en 1994. Il a commencé en solo sous le nom de Bramsou.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q107427536', 'https://fr.wikipedia.org/wiki/Gazo'],
  },
  '525046': {
    artistId: '525046',
    name: 'Kendrick Lamar',
    country: 'États-Unis',
    bio20s: 'Kendrick Lamar, né à Compton en 1987, est un rappeur, chanteur et parolier américain. Il est le seul musicien hors classique et jazz à avoir reçu le prix Pulitzer de musique.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q130798', 'https://fr.wikipedia.org/wiki/Kendrick_Lamar'],
  },
  // Wikipédia l'intitule « Ye » (son nom depuis 2021), Deezer « Kanye West » : même personne (P2722 = 230).
  '230': {
    artistId: '230',
    name: 'Kanye West',
    country: 'États-Unis',
    bio20s: "Kanye West, appelé Ye depuis 2021, est un rappeur et chanteur américain originaire de Chicago. Il est l'une des figures les plus importantes du hip-hop.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q15935', 'https://fr.wikipedia.org/wiki/Kanye_West'],
  },
  '6853403': {
    artistId: '6853403',
    name: '21 Savage',
    country: 'Royaume-Uni',
    bio20s: '21 Savage est un rappeur britannique né à Londres en 1992 et émigré à Atlanta, aux États-Unis. Il est devenu connu avec son single No Heart.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q25095399', 'https://fr.wikipedia.org/wiki/21_Savage'],
  },
  // Wikipédia écrit « ASAP Rocky » ; la bio garde le nom Deezer, « A$AP Rocky » (le test exige qu'elle commence par lui).
  '1518490': {
    artistId: '1518490',
    name: 'A$AP Rocky',
    country: 'États-Unis',
    bio20s: 'A$AP Rocky, de son vrai nom Rakim Mayers, est un rappeur, chanteur et producteur américain né à New York en 1988.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q129910', 'https://fr.wikipedia.org/wiki/ASAP_Rocky'],
  },
  '1878': {
    artistId: '1878',
    name: 'Prince',
    country: 'États-Unis',
    bio20s: 'Prince, de son vrai nom Prince Rogers Nelson, était un auteur-compositeur-interprète et multi-instrumentiste américain, né en 1958 et mort en 2016.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q7542', 'https://fr.wikipedia.org/wiki/Prince_(musicien)'],
  },
  '166': {
    artistId: '166',
    name: 'Stevie Wonder',
    country: 'États-Unis',
    bio20s: 'Stevie Wonder, de son vrai nom Stevland Judkins, est un auteur-compositeur-interprète, producteur et multi-instrumentiste américain, aveugle depuis sa petite enfance.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q714', 'https://fr.wikipedia.org/wiki/Stevie_Wonder'],
  },

  // Artistes du voyage du pitch (data/trajet-demo.json), préparés le 29 nov. : leur fiche en ligne était pauvre
  // (« classée en musique brésilienne sur Deezer »), fausse (phrase coupée) ou absente (Wikimédia saturé, erreur 429).
  // Identité : P2722 de Wikidata égal à l'identifiant Deezer (requête SPARQL du 29 nov.), sauf mention contraire.

  // À l'écran au pitch. Aucun Wikidata. Identité : MusicBrainz relie sa fiche à Deezer 13191619 (femme, Brésil), et
  // Wikipédia PT nomme « Gina Garcia, mãe do cantautor » parmi les invités de Serenata da GG, Vol. 1 de Gloria Groove,
  // album d'où vient un de ses titres Deezer (Meu Anjo / Incondicional). Choriste de Raça Negra : page Gloria Groove.
  '13191619': {
    artistId: '13191619',
    name: 'Gina García',
    country: 'Brésil',
    bio20s: "Gina García est une chanteuse brésilienne, mère de l'artiste Gloria Groove. Elle a été choriste du groupe Raça Negra et chante sur l'album Serenata da GG, sorti en 2024.",
    human: true,
    sources: ['https://pt.wikipedia.org/wiki/Gloria_Groove', 'https://pt.wikipedia.org/wiki/Serenata_da_GG,_Vol._1', 'https://musicbrainz.org/artist/27744d27-caef-4e91-b62b-c64f3595789f', 'https://api.deezer.com/artist/13191619/top'],
  },
  // L'autre artiste peu connu du voyage du pitch (titre 6). Mêmes faits que la fiche que le serveur avait vérifiée
  // en ligne (Wikidata Q105489699, lié à son identifiant Deezer 4775444, et Wikipédia FR) : préparée, elle ne dépend plus
  // ni du fichier gardé sur le disque ni de Wikimédia le jour du pitch.
  '4775444': {
    artistId: '4775444',
    name: 'Abou Tall',
    country: 'France',
    bio20s: 'Abou Tall, de son vrai nom Aboubacar Tall, est un rappeur et chanteur de RnB franco-sénégalais, né le 17 septembre 1991 dans le 9e arrondissement de Paris.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q105489699', 'https://fr.wikipedia.org/wiki/Abou_Tall'],
  },
  // Wikidata Q134378968 sans identifiant Deezer. Identité certaine : Menina de Vermelho, Mafu et Ma Bella avec Jul,
  // cités par Wikipédia FR, sont ses titres Deezer.
  '286253401': {
    artistId: '286253401',
    name: 'MC Menor JP',
    country: 'Brésil',
    bio20s: "MC Menor JP, de son vrai nom João Pedro Silva Coutinho, est un chanteur brésilien né à Igarapava. Il s'est fait connaître à seize ans, en 2024, avec Menina de Vermelho.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q134378968', 'https://fr.wikipedia.org/wiki/MC_Menor_JP', 'https://api.deezer.com/artist/286253401/top'],
  },
  // Fiche catalogue : ni Wikipédia, ni Wikidata, ni MusicBrainz. Genre des albums (Musique brésilienne), album en public
  // Endereço do Samba (août 2026) et artistes proches lus sur l'API Deezer. Pas de genre grammatical attesté.
  '9743952': {
    artistId: '9743952',
    name: 'Matheus Pessanha',
    country: null,
    bio20s: 'Matheus Pessanha est une voix de la samba sur Deezer, proche de Gina García et de Thiaguinho. Son album en public, Endereço do Samba, est sorti en août 2026.',
    human: true,
    sources: ['https://api.deezer.com/artist/9743952/albums', 'https://api.deezer.com/artist/9743952/related'],
  },
  // Wikidata Q116698236 (groupe brésilien de samba, pagode et MPB) sans identifiant Deezer : identité par le seul nom,
  // le pays et le style, d'où une bio limitée à ce que Deezer confirme aussi (albums en public au Cacique de Ramos).
  '13306287': {
    artistId: '13306287',
    name: 'Grupo Entre Elas',
    country: 'Brésil',
    bio20s: 'Grupo Entre Elas est un groupe brésilien de samba et de pagode. Il a enregistré deux albums en public au Cacique de Ramos, en 2020 et en 2022.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q116698236', 'https://api.deezer.com/artist/13306287/albums'],
  },
  // Wikidata n'a pas son identifiant Deezer. Identité certaine : l'EP Balanço do TG (2017) et le DVD 7550 Dias,
  // cités par Wikipédia PT, sont dans sa discographie Deezer.
  '4904544': {
    artistId: '4904544',
    name: 'Thiago Martins',
    country: 'Brésil',
    bio20s: 'Thiago Martins, né à Rio de Janeiro en 1988, est un acteur, chanteur et compositeur brésilien. En 2002, il a joué dans le film La Cité de Dieu.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q9087341', 'https://pt.wikipedia.org/wiki/Thiago_Martins_(artista)', 'https://api.deezer.com/artist/4904544/albums'],
  },
  // Fiche catalogue : ni Wikipédia, ni Wikidata, ni MusicBrainz. Genres de ses albums (Pop, Musique brésilienne),
  // titre en tête et artistes proches lus sur l'API Deezer. Pas de genre grammatical attesté.
  '4601927': {
    artistId: '4601927',
    name: 'Lary',
    country: null,
    bio20s: 'Lary est une voix de la musique brésilienne sur Deezer, proche de Lucas e Orelha. Son titre le plus populaire est Desculpa te amar demais.',
    human: true,
    sources: ['https://api.deezer.com/artist/4601927/top', 'https://api.deezer.com/artist/4601927/related', 'https://api.deezer.com/artist/4601927/albums'],
  },
  // Pas de Wikidata. MusicBrainz relie sa fiche à Deezer 144952352 : femme, France, Val-de-Marne, « French singer ».
  // Album Mésaventures (20 nov. 2026) et genre Rap/Hip Hop lus sur l'API Deezer.
  '144952352': {
    artistId: '144952352',
    name: 'mademoiselle lou',
    country: 'France',
    bio20s: 'Mademoiselle Lou est une chanteuse française du Val-de-Marne, classée en rap sur Deezer. Son nouvel album, Mésaventures, est sorti en novembre 2026.',
    human: true,
    sources: ['https://musicbrainz.org/artist/55e0ac5c-6ba1-4fa7-b5a1-2a3cb1d93eef', 'https://api.deezer.com/artist/144952352/albums'],
  },
  // Fiche catalogue : ni Wikipédia, ni Wikidata, ni MusicBrainz. Genres de ses albums (R&B, Rap/Hip Hop), titre en tête
  // et artistes proches lus sur l'API Deezer. Ni pays ni genre grammatical attestés.
  '162338597': {
    artistId: '162338597',
    name: 'Angie',
    country: null,
    bio20s: 'Angie est une voix du R&B et du rap sur Deezer, proche de Le Juiice et de Ruthee. Son titre le plus populaire est Le genre de truc.',
    human: true,
    sources: ['https://api.deezer.com/artist/162338597/top', 'https://api.deezer.com/artist/162338597/related', 'https://api.deezer.com/artist/162338597/albums'],
  },
  // Pas de Wikidata. MusicBrainz relie sa fiche à Deezer 118844612 : femme, France, « French R&B artist ».
  // Titre en tête et album de 2026 lus sur l'API Deezer.
  '118844612': {
    artistId: '118844612',
    name: 'Ruthee',
    country: 'France',
    bio20s: "Ruthee est une artiste française de R&B. Son titre le plus populaire sur Deezer est Zoblazo, et son dernier album s'appelle Juste avant l'étincelle.",
    human: true,
    sources: ['https://musicbrainz.org/artist/c298d519-1a34-457a-a93b-b81f161fec87', 'https://api.deezer.com/artist/118844612/top'],
  },
  // MusicBrainz (lié à Deezer 12224728) et Wikidata Q135909319 le disent né en Allemagne ; Wikipédia EN, britannique d'origine nigériane.
  '12224728': {
    artistId: '12224728',
    name: 'Odeal',
    country: 'Royaume-Uni',
    bio20s: "Odeal est un chanteur et auteur-compositeur britannique d'origine nigériane, né en 1999. Il s'est fait connaître avec le titre Soh-Soh.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q135909319', 'https://en.wikipedia.org/wiki/Odeal', 'https://musicbrainz.org/artist/47e10b14-4b74-4650-bc2b-34424c1c6bcb'],
  },
  '5516666': {
    artistId: '5516666',
    name: 'Naïka',
    country: 'États-Unis',
    bio20s: 'Naïka est une chanteuse franco-haïtienne née à Miami, en Floride, en 1995.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q109933089', 'https://fr.wikipedia.org/wiki/Na%C3%AFka'],
  },
  // Remplace une fiche MusicBrainz d'avant (« référencé en United States »).
  '4344192': {
    artistId: '4344192',
    name: 'Gunna',
    country: 'États-Unis',
    bio20s: "Gunna, de son vrai nom Sergio Kitchens, est un rappeur et chanteur américain originaire d'Atlanta, né en 1993.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q55613105', 'https://fr.wikipedia.org/wiki/Gunna_(rappeur)'],
  },
  '11256100': {
    artistId: '11256100',
    name: 'Dave',
    country: 'Royaume-Uni',
    bio20s: 'Dave, de son vrai nom David Omoregie, est un rappeur, chanteur et acteur britannique né à Londres en 1998.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q27909736', 'https://fr.wikipedia.org/wiki/Dave_(rappeur)'],
  },
  // Le résumé Wikipédia FR se termine par un morceau de phrase cassé (« Loading., 23, est sortie… ») : on le récrit court.
  // Lieu de naissance omis : Wikipédia FR dit Ladbroke Grove, Wikidata Shepherd's Bush.
  '12096038': {
    artistId: '12096038',
    name: 'Central Cee',
    country: 'Royaume-Uni',
    bio20s: "Central Cee, de son vrai nom Oakley Neil Caesar-Su, est un rappeur britannique né en 1998. Il s'est fait connaître en 2021 avec les singles Day in the Life et Loading.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q106078330', 'https://fr.wikipedia.org/wiki/Central_Cee'],
  },
  // Le résumé Wikipédia FR, coupé par la mise en forme, finissait sur « un chanteur, rappeur. ».
  '10375188': {
    artistId: '10375188',
    name: '6LACK',
    country: 'États-Unis',
    bio20s: "6lack, prononcé black, de son vrai nom Ricardo Valdez Valentine, est un chanteur et rappeur américain originaire d'Atlanta. Il s'est fait connaître en 2016 avec Prblms.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q27886640', 'https://fr.wikipedia.org/wiki/6lack'],
  },
  '245438': {
    artistId: '245438',
    name: 'Fally Ipupa',
    country: 'République démocratique du Congo',
    bio20s: "Fally Ipupa, né à Kinshasa en 1977, est un auteur-compositeur-interprète, danseur et producteur congolais. Il est ambassadeur de l'Unicef.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q3064804', 'https://fr.wikipedia.org/wiki/Fally_Ipupa'],
  },
  // Wikidata n'a pas son identifiant Deezer. Identité : Wikipédia PT raconte ses années Parangolé (2001-2013), et
  // Parangolé est le premier artiste proche de Deezer 4456001. Lieu et année de naissance : Wikipédia PT.
  '4456001': {
    artistId: '4456001',
    name: 'Léo Santana',
    country: 'Brésil',
    bio20s: 'Léo Santana, né à Salvador en 1988, est un chanteur, compositeur et percussionniste brésilien. Il a coécrit Rebolation, le tube de son ancien groupe Parangolé.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q10321962', 'https://pt.wikipedia.org/wiki/Leo_Santana', 'https://api.deezer.com/artist/4456001/related'],
  },
  // Lieu de naissance : Wikidata (P19) ; le reste, Wikipédia FR.
  '73396': {
    artistId: '73396',
    name: 'LUDMILLA',
    country: 'Brésil',
    bio20s: "Ludmilla, de son vrai nom Ludmila Oliveira da Silva, est une chanteuse et compositrice brésilienne née à Rio de Janeiro en 1995. Elle s'est fait connaître en 2012 avec Fala Mal de Mim.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q16337938', 'https://fr.wikipedia.org/wiki/Ludmilla_(chanteuse)'],
  },
  '423066': {
    artistId: '423066',
    name: 'Péricles',
    country: 'Brésil',
    bio20s: "Péricles, né à Santo André en 1969, est un chanteur et compositeur brésilien de samba et de pagode. Il a été le chanteur du groupe Exaltasamba jusqu'en 2012.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q10355696', 'https://pt.wikipedia.org/wiki/P%C3%A9ricles_(cantor)'],
  },
  // Wikidata n'a pas son identifiant Deezer. Identité certaine : les albums Perseverança et Xande Canta Caetano, cités par
  // Wikipédia PT, sont dans sa discographie Deezer, et Grupo Revelação est parmi ses artistes proches.
  '1646314': {
    artistId: '1646314',
    name: 'Xande De Pilares',
    country: 'Brésil',
    bio20s: "Xande de Pilares, de son vrai nom Alexandre Silva de Assis, est un chanteur, compositeur et acteur brésilien né à Rio de Janeiro en 1969. Il s'est fait connaître avec le Grupo Revelação.",
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q23905439', 'https://pt.wikipedia.org/wiki/Xande_de_Pilares', 'https://api.deezer.com/artist/1646314/albums'],
  },
  // Wikidata n'a pas son identifiant Deezer. Identité certaine : Pé na Areia et le Sambabook João Nogueira, cités par
  // Wikipédia PT, sont parmi ses titres Deezer les plus écoutés.
  '242126': {
    artistId: '242126',
    name: 'Diogo Nogueira',
    country: 'Brésil',
    bio20s: 'Diogo Nogueira, né à Rio de Janeiro en 1981, est un chanteur, compositeur et présentateur brésilien de samba. Il est le fils du musicien João Nogueira.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q5279213', 'https://pt.wikipedia.org/wiki/Diogo_Nogueira', 'https://api.deezer.com/artist/242126/top'],
  },
  // Lieu et année de naissance : Wikidata (P19, P569) ; surnom : Wikipédia FR.
  '4390053': {
    artistId: '4390053',
    name: 'Anitta',
    country: 'Brésil',
    bio20s: 'Anitta, de son vrai nom Larissa de Macedo Machado, est une chanteuse brésilienne née à Rio de Janeiro en 1993. On la surnomme la reine de la pop brésilienne.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q13476301', 'https://fr.wikipedia.org/wiki/Anitta_(chanteuse)'],
  },
};

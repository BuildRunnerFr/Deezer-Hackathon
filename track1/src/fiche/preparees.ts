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
  // À l'écran au pitch (choix de Nicolas, 29 nov. 11 h 10) : titre 24 du voyage figé, « BRABA ». Identité : Wikidata
  // Q43193714 et Wikipédia FR (née le 18 juillet 1998 à Tuparendi, reprises sur YouTube, Pandora en 2019, Doce 22 en 2021).
  '10286020': {
    artistId: '10286020',
    name: 'Luísa Sonza',
    country: 'Brésil',
    bio20s: 'Luísa Sonza est une chanteuse brésilienne née en 1998. Révélée par ses reprises sur YouTube, elle a sorti les albums Pandora en 2019 et Doce 22 en 2021.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q43193714', 'https://fr.wikipedia.org/wiki/Lu%C3%ADsa_Sonza'],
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

  // Artistes les plus demandés (29 nov.) : les 45 artistes les plus suivis de la carte et les 20 les plus aimés du
  // profil de démo, moins ceux qui avaient déjà une fiche. Identité : P2722 de Wikidata égal à l'identifiant Deezer
  // (une requête SPARQL du 29 nov. pour tous), sauf mention contraire. Faits tirés du résumé Wikipédia FR, raccourci
  // à la main sans rien ajouter, et recoupés avec Wikidata (naissance, lieu, vrai nom) ; un fait discordant est omis.
  // Reste sans fiche : J. Cole (339209, P2722 confirmé) : le point de « J. » couperait sa bio en phrases fausses.
  '246791': {
    artistId: '246791',
    name: 'Drake',
    country: 'Canada',
    bio20s: 'Drake, de son vrai nom Aubrey Drake Graham, est un rappeur, chanteur et acteur canado-américain né à Toronto en 1986. Son premier album studio, Thank Me Later, est sorti en 2010.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q33240', 'https://fr.wikipedia.org/wiki/Drake_(rappeur)'],
  },
  '384236': {
    artistId: '384236',
    name: 'Ed Sheeran',
    country: 'Royaume-Uni',
    bio20s: 'Ed Sheeran est un chanteur, auteur-compositeur-interprète et guitariste britannique né à Halifax, dans le Yorkshire, en 1991. Son premier album est sorti en 2011.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q47447', 'https://fr.wikipedia.org/wiki/Ed_Sheeran'],
  },
  '542': {
    artistId: '542',
    name: 'David Guetta',
    country: 'France',
    bio20s: 'David Guetta, né à Paris en 1967, est un disc jockey, compositeur et producteur français. Figure des nuits parisiennes, il a connu un succès mondial avec When Love Takes Over.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q8298', 'https://fr.wikipedia.org/wiki/David_Guetta'],
  },
  '13': {
    artistId: '13',
    name: 'Eminem',
    country: 'États-Unis',
    bio20s: 'Eminem, de son vrai nom Marshall Mathers, est un rappeur, auteur-compositeur, producteur et acteur américain né à Saint Joseph, dans le Missouri, en 1972.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q5608', 'https://fr.wikipedia.org/wiki/Eminem'],
  },
  // Année de formation omise : Wikipédia FR dit 1996, Wikidata 1999.
  '892': {
    artistId: '892',
    name: 'Coldplay',
    country: 'Royaume-Uni',
    bio20s: 'Coldplay est un groupe britannique de pop rock originaire de Londres, formé par le chanteur Chris Martin et le guitariste Jonny Buckland.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q45188', 'https://fr.wikipedia.org/wiki/Coldplay'],
  },
  '564': {
    artistId: '564',
    name: 'Rihanna',
    country: 'Barbade',
    bio20s: 'Rihanna, de son vrai nom Robyn Rihanna Fenty, est une chanteuse, actrice et femme d\'affaires barbadienne née en 1988 à Saint-Michael, sur l\'île de la Barbade.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q36844', 'https://fr.wikipedia.org/wiki/Rihanna'],
  },
  '75798': {
    artistId: '75798',
    name: 'Adele',
    country: 'Royaume-Uni',
    bio20s: 'Adele est une auteure-compositrice-interprète britannique née en 1988 à Tottenham, un quartier de Londres. Son premier album, 19, est sorti en 2008.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q23215', 'https://fr.wikipedia.org/wiki/Adele'],
  },
  '4050205': {
    artistId: '4050205',
    name: 'The Weeknd',
    country: 'Canada',
    bio20s: 'The Weeknd, de son vrai nom Abel Tesfaye, est un chanteur, auteur-compositeur-interprète et producteur canadien né à Toronto en 1990. Il a commencé en publiant sa musique anonymement sur YouTube.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q2121062', 'https://fr.wikipedia.org/wiki/The_Weeknd'],
  },
  '7068771': {
    artistId: '7068771',
    name: 'Marília Mendonça',
    country: 'Brésil',
    bio20s: 'Marília Mendonça, née à Cristianópolis en 1995 et morte en 2021, était une auteure-compositrice-interprète brésilienne de sertanejo.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q24040310', 'https://fr.wikipedia.org/wiki/Mar%C3%ADlia_Mendon%C3%A7a'],
  },
  '1562681': {
    artistId: '1562681',
    name: 'Ariana Grande',
    country: 'États-Unis',
    bio20s: 'Ariana Grande est une auteure-compositrice-interprète et actrice américaine née à Boca Raton, en Floride, en 1993. Elle s\'est fait connaître dans la série Victorious.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q151892', 'https://fr.wikipedia.org/wiki/Ariana_Grande'],
  },
  '145': {
    artistId: '145',
    name: 'Beyoncé',
    country: 'États-Unis',
    bio20s: 'Beyoncé, de son nom complet Beyoncé Giselle Knowles, est une chanteuse, autrice-compositrice-interprète, danseuse et actrice américaine née à Houston, au Texas, en 1981.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q36153', 'https://fr.wikipedia.org/wiki/Beyonc%C3%A9'],
  },
  // Vrai nom omis : Wikipédia FR écrit Peter Eugene Hernandez, Wikidata Peter Gene Hernandez.
  '429675': {
    artistId: '429675',
    name: 'Bruno Mars',
    country: 'États-Unis',
    bio20s: 'Bruno Mars, né à Honolulu, à Hawaï, en 1985, est un auteur-compositeur-interprète, musicien, danseur et producteur américain.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q1450', 'https://fr.wikipedia.org/wiki/Bruno_Mars'],
  },
  '412': {
    artistId: '412',
    name: 'Queen',
    country: 'Royaume-Uni',
    bio20s: 'Queen est un groupe de rock britannique formé à Londres en 1970 par Freddie Mercury, Brian May et Roger Taylor. Le bassiste John Deacon les a rejoints l\'année suivante.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q15862', 'https://fr.wikipedia.org/wiki/Queen'],
  },
  '12246': {
    artistId: '12246',
    name: 'Taylor Swift',
    country: 'États-Unis',
    bio20s: 'Taylor Swift est une auteure-compositrice-interprète, musicienne et actrice américaine née en Pennsylvanie en 1989. Elle a commencé dans la country à seize ans.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q26876', 'https://fr.wikipedia.org/wiki/Taylor_Swift'],
  },
  '12178': {
    artistId: '12178',
    name: 'Calvin Harris',
    country: 'Royaume-Uni',
    bio20s: 'Calvin Harris, de son vrai nom Adam Wiles, est un disc jockey, chanteur et producteur britannique de musique électronique, né à Dumfries, en Écosse, en 1984.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q81637', 'https://fr.wikipedia.org/wiki/Calvin_Harris'],
  },
  '92': {
    artistId: '92',
    name: 'Linkin Park',
    country: 'États-Unis',
    bio20s: 'Linkin Park est un groupe américain de metal et de nu metal originaire d\'Agoura Hills, en Californie. Son premier album, Hybrid Theory, est sorti en 2000.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q261', 'https://fr.wikipedia.org/wiki/Linkin_Park'],
  },
  '160': {
    artistId: '160',
    name: 'Shakira',
    country: 'Colombie',
    bio20s: 'Shakira est une auteure-compositrice-interprète colombienne née à Barranquilla en 1977. Elle a connu un succès international en 2002 avec Whenever, Wherever.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q34424', 'https://fr.wikipedia.org/wiki/Shakira'],
  },
  // La première phrase de Wikipédia FR (« João Paulo e Daniel ») semble fautive : on ne garde que la ville, le style et le premier album.
  '3881631': {
    artistId: '3881631',
    name: 'Jorge & Mateus',
    country: 'Brésil',
    bio20s: 'Jorge & Mateus est un duo brésilien de sertanejo originaire d\'Itumbiara, dans l\'État de Goiás. Leur premier album, Ao Vivo em Goiânia, est sorti en 2007.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q10308035', 'https://fr.wikipedia.org/wiki/Jorge_e_Mateus'],
  },
  // Année de formation omise : Wikipédia FR dit 1997, Wikidata 1994.
  '1188': {
    artistId: '1188',
    name: 'Maroon 5',
    country: 'États-Unis',
    bio20s: 'Maroon 5 est un groupe de pop américain originaire de Los Angeles, en Californie. Son premier album, Songs About Jane, est sorti en 2002.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q182223', 'https://fr.wikipedia.org/wiki/Maroon_5'],
  },
  '1191615': {
    artistId: '1191615',
    name: 'Jul',
    country: 'France',
    bio20s: 'Jul, de son vrai nom Julien Mari, est un rappeur et chanteur français né à Marseille en 1990. Son premier single, Sort le cross volé, est sorti en 2013.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q16730480', 'https://fr.wikipedia.org/wiki/Jul_(rappeur)'],
  },
  // Ville de naissance omise : « London » se dirait comme la capitale anglaise, alors qu'il est né au Canada.
  '288166': {
    artistId: '288166',
    name: 'Justin Bieber',
    country: 'Canada',
    bio20s: 'Justin Bieber est un auteur-compositeur-interprète, danseur et acteur canadien né en 1994. Il a été repéré à treize ans grâce à ses vidéos sur YouTube.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q34086', 'https://fr.wikipedia.org/wiki/Justin_Bieber'],
  },
  // Pas de page Wikipédia FR : faits tirés de Wikipédia EN.
  '4876653': {
    artistId: '4876653',
    name: 'Henrique & Juliano',
    country: 'Brésil',
    bio20s: 'Henrique & Juliano est un duo brésilien de sertanejo formé par deux frères originaires de Palmeirópolis, dans l\'État du Tocantins.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q18275695', 'https://en.wikipedia.org/wiki/Henrique_%26_Juliano'],
  },
  '4860761': {
    artistId: '4860761',
    name: 'J Balvin',
    country: 'Colombie',
    bio20s: 'J Balvin, de son vrai nom José Álvaro Osorio Balvín, est un chanteur de reggaeton colombien né à Medellín en 1985. On le surnomme le prince du reggaeton.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q966845', 'https://fr.wikipedia.org/wiki/J_Balvin'],
  },
  '415': {
    artistId: '415',
    name: 'Nirvana',
    country: 'États-Unis',
    bio20s: 'Nirvana est un groupe de grunge américain formé en 1987 à Aberdeen, dans l\'État de Washington, par Kurt Cobain et Krist Novoselic. Son album Nevermind contient Smells Like Teen Spirit.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q11649', 'https://fr.wikipedia.org/wiki/Nirvana_(groupe)'],
  },
  '115': {
    artistId: '115',
    name: 'AC/DC',
    country: 'Australie',
    bio20s: 'AC/DC est un groupe de hard rock originaire de Sydney, en Australie, fondé par les frères Angus et Malcolm Young. Son premier concert a eu lieu le 31 décembre 1973.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q27593', 'https://fr.wikipedia.org/wiki/AC/DC'],
  },
  '144227': {
    artistId: '144227',
    name: 'Katy Perry',
    country: 'États-Unis',
    bio20s: 'Katy Perry, de son vrai nom Katheryn Hudson, est une auteure-compositrice-interprète américaine de pop, née à Santa Barbara, en Californie, en 1984.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q42493', 'https://fr.wikipedia.org/wiki/Katy_Perry'],
  },
  '416239': {
    artistId: '416239',
    name: 'Imagine Dragons',
    country: 'États-Unis',
    bio20s: 'Imagine Dragons est un groupe de pop rock américain formé à Las Vegas, dans le Nevada, en 2008.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q391348', 'https://fr.wikipedia.org/wiki/Imagine_Dragons'],
  },
  '75491': {
    artistId: '75491',
    name: 'Lady Gaga',
    country: 'États-Unis',
    bio20s: 'Lady Gaga, de son vrai nom Stefani Germanotta, est une chanteuse, auteure-compositrice-interprète et actrice américaine née à New York en 1986. Elle s\'est fait connaître avec Just Dance et Poker Face.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q19848', 'https://fr.wikipedia.org/wiki/Lady_Gaga'],
  },
  '9635624': {
    artistId: '9635624',
    name: 'Billie Eilish',
    country: 'États-Unis',
    bio20s: 'Billie Eilish est une auteure-compositrice-interprète et actrice américaine née à Los Angeles en 2001. Son premier titre, Ocean Eyes, écrit avec son frère Finneas, est sorti en 2016.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q29564107', 'https://fr.wikipedia.org/wiki/Billie_Eilish'],
  },
  '1541592': {
    artistId: '1541592',
    name: 'Gusttavo Lima',
    country: 'Brésil',
    bio20s: 'Gusttavo Lima, de son vrai nom Nivaldo Batista Lima, est un chanteur brésilien né à Presidente Olegário en 1989. Il est devenu connu dans le monde entier avec Balada Boa.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q380821', 'https://fr.wikipedia.org/wiki/Gusttavo_Lima'],
  },
  '102': {
    artistId: '102',
    name: 'Chris Brown',
    country: 'États-Unis',
    bio20s: 'Chris Brown, né à Tappahannock, en Virginie, en 1989, est un chanteur, danseur et auteur-compositeur-interprète américain. Son premier single s\'appelle Run It!',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q155700', 'https://fr.wikipedia.org/wiki/Chris_Brown'],
  },
  '5542343': {
    artistId: '5542343',
    name: 'Ninho',
    country: 'France',
    bio20s: 'Ninho, de son vrai nom William Nzobazola, est un rappeur, chanteur et auteur-compositeur français né à Longjumeau, dans l\'Essonne, en 1996.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q41789930', 'https://fr.wikipedia.org/wiki/Ninho'],
  },
  '8706544': {
    artistId: '8706544',
    name: 'Dua Lipa',
    country: 'Royaume-Uni',
    bio20s: 'Dua Lipa est une auteure-compositrice-interprète britannique d\'origine kosovare, née à Londres en 1995. Elle est connue pour son style disco-pop et son titre New Rules.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q21914464', 'https://fr.wikipedia.org/wiki/Dua_Lipa'],
  },
  '3469': {
    artistId: '3469',
    name: 'Sia',
    country: 'Australie',
    bio20s: 'Sia, de son vrai nom Sia Furler, est une auteure-compositrice-interprète et productrice australienne née à Adélaïde en 1975.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q181484', 'https://fr.wikipedia.org/wiki/Sia_(chanteuse)'],
  },
  '663': {
    artistId: '663',
    name: 'Guns N\' Roses',
    country: 'États-Unis',
    bio20s: 'Guns N\' Roses est un groupe américain de hard rock formé à Los Angeles en 1985, autour du chanteur Axl Rose et du guitariste Slash. Son titre le plus célèbre est Sweet Child O\' Mine.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q11895', 'https://fr.wikipedia.org/wiki/Guns_N%27_Roses'],
  },
  '293585': {
    artistId: '293585',
    name: 'Avicii',
    country: 'Suède',
    bio20s: 'Avicii, de son vrai nom Tim Bergling, était un producteur et disc jockey suédois né à Stockholm en 1989 et mort en 2018. Il est connu pour Levels et Wake Me Up.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q505476', 'https://fr.wikipedia.org/wiki/Avicii'],
  },
  '119': {
    artistId: '119',
    name: 'Metallica',
    country: 'États-Unis',
    bio20s: 'Metallica est un groupe américain de heavy metal formé à Los Angeles en 1981 autour de James Hetfield et Lars Ulrich. Il est considéré comme l\'un des plus grands groupes de metal.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q15920', 'https://fr.wikipedia.org/wiki/Metallica'],
  },
  '1': {
    artistId: '1',
    name: 'The Beatles',
    country: 'Royaume-Uni',
    bio20s: 'The Beatles est un groupe de pop et de rock britannique des années 1960, originaire de Liverpool. Il réunissait John Lennon, Paul McCartney, George Harrison et Ringo Starr.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q1299', 'https://fr.wikipedia.org/wiki/The_Beatles'],
  },
  '1424602': {
    artistId: '1424602',
    name: 'Maluma',
    country: 'Colombie',
    bio20s: 'Maluma, de son vrai nom Juan Luis Londoño Arias, est un chanteur de reggaeton et acteur colombien né à Medellín en 1994.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q17517186', 'https://fr.wikipedia.org/wiki/Maluma'],
  },
  '3': {
    artistId: '3',
    name: 'Snoop Dogg',
    country: 'États-Unis',
    bio20s: 'Snoop Dogg, de son vrai nom Calvin Broadus, est un rappeur, chanteur, producteur et acteur américain né à Long Beach, en Californie, en 1971. Son premier album, Doggystyle, est sorti en 1993.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q6096', 'https://fr.wikipedia.org/wiki/Snoop_Dogg'],
  },
  '66': {
    artistId: '66',
    name: '50 Cent',
    country: 'États-Unis',
    bio20s: '50 Cent, de son vrai nom Curtis Jackson, est un rappeur, producteur et acteur américain né dans le Queens, à New York, en 1975. Son album Get Rich or Die Tryin\' est sorti en 2003.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q6060', 'https://fr.wikipedia.org/wiki/50_Cent'],
  },
  '182': {
    artistId: '182',
    name: 'Red Hot Chili Peppers',
    country: 'États-Unis',
    bio20s: 'Red Hot Chili Peppers est un groupe de funk rock américain formé à Los Angeles, autour du chanteur Anthony Kiedis et du bassiste Flea.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q10708', 'https://fr.wikipedia.org/wiki/Red_Hot_Chili_Peppers'],
  },
  // Ville et année de formation omises : Wikipédia FR dit Miami en 2008, Wikidata Los Angeles en 2009.
  '282118': {
    artistId: '282118',
    name: 'Major Lazer',
    country: 'États-Unis',
    bio20s: 'Major Lazer est un groupe américain de musique électronique emmené par Diplo. Son titre Lean On a été un grand succès en 2015.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q2604214', 'https://fr.wikipedia.org/wiki/Major_Lazer'],
  },
  '3968561': {
    artistId: '3968561',
    name: 'Martin Garrix',
    country: 'Pays-Bas',
    bio20s: 'Martin Garrix, de son vrai nom Martijn Garritsen, est un disc jockey et producteur néerlandais né à Amstelveen en 1996. Il s\'est fait connaître en 2013 avec Animals.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q14544318', 'https://fr.wikipedia.org/wiki/Martin_Garrix'],
  },
  // Année de naissance omise : Wikipédia FR dit 1992, Wikidata 1991. Belge : « naturalisé belge » selon Wikipédia FR.
  '9197980': {
    artistId: '9197980',
    name: 'Damso',
    country: 'Belgique',
    bio20s: 'Damso est un rappeur, chanteur et réalisateur belge d\'origine congolaise, né à Kinshasa. Il a été repéré par Booba en 2015.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q26255308', 'https://fr.wikipedia.org/wiki/Damso'],
  },
  '390': {
    artistId: '390',
    name: 'Booba',
    country: 'France',
    bio20s: 'Booba, de son vrai nom Élie Yaffa, est un rappeur, chanteur et entrepreneur français né à Sèvres en 1976. De 1994 à 2003, il a été membre du groupe Lunatic.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q642477', 'https://fr.wikipedia.org/wiki/Booba'],
  },
  '1519461': {
    artistId: '1519461',
    name: 'PNL',
    country: 'France',
    bio20s: 'PNL est un duo de rap français formé par les frères Tarik et Nabil Andrieu, originaires de la cité des Tarterêts à Corbeil-Essonnes. Leur premier album, Le Monde Chico, est sorti en 2015.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q21403486', 'https://fr.wikipedia.org/wiki/PNL_(groupe)'],
  },
  // Année de naissance omise : Wikidata donne 1991 et 1992.
  '4495513': {
    artistId: '4495513',
    name: 'Travis Scott',
    country: 'États-Unis',
    bio20s: 'Travis Scott, de son vrai nom Jacques Webster, est un rappeur, chanteur et producteur américain né à Houston, au Texas. Son premier album, Rodeo, est sorti en 2015.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q13605596', 'https://fr.wikipedia.org/wiki/Travis_Scott'],
  },
  '165930': {
    artistId: '165930',
    name: 'Future',
    country: 'États-Unis',
    bio20s: 'Future, de son vrai nom Nayvadius Wilburn, est un rappeur, chanteur et producteur américain né à Atlanta en 1983. Son premier album, Pluto, est sorti en 2012.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q3445057', 'https://fr.wikipedia.org/wiki/Future_(rappeur)'],
  },
  // Aucun P2722 sur Wikidata. Identité : MusicBrainz relie Deezer 50258612 à Kevin o Chris, chanteur brésilien,
  // et Wikipédia PT, page Kevin o Chris, donne le vrai nom, la ville, l'année et le style.
  '50258612': {
    artistId: '50258612',
    name: 'MC Kevin o Chris',
    country: 'Brésil',
    bio20s: 'MC Kevin o Chris, de son vrai nom Kevin de Oliveira Zanoni, est un chanteur et compositeur brésilien de funk carioca, né à Duque de Caxias en 1996.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q85875015', 'https://pt.wikipedia.org/wiki/Kevin_o_Chris', 'https://musicbrainz.org/artist/c5fcb6b9-b5c6-4a2a-a54d-3eff1926830d'],
  },
};

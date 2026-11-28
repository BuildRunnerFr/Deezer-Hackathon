// Fiches préparées et relues à la main pour les artistes de la démo (étape 3 de demo/SCRIPT.md).
// Clé : identifiant Deezer de l'artiste. Une fiche ici passe avant Wikidata et marche sans réseau.
// Chaque phrase doit être vraie et sourcée : on indique les pages d'où elle vient.
// `name` est le nom affiché par Deezer ; la bio commence par ce nom, écrit comme il se prononce.
// Identité vérifiée le 28 nov. : identifiant Deezer égal à la propriété P2722 de Wikidata, sauf mention contraire.
// Pas de fiche, faute de source qui confirme l'identité : MC Menor JP (286253401), Saint DX (13641021), Goh Dedi (247285902),
// Arruda (6131336, nom trop courant pour être sûr), Grupo Entre Elas (13306287, Wikidata trop maigre et sans lien Deezer),
// DDJ" (220098665, aucune source).
import type {Fiche} from './fiche.ts';

export const PREPARED: Record<string, Fiche> = {
  // L'artiste underground du trajet du pitch (entre Elizeth Cardoso et Cartola), étape 3 de la démo.
  '121890': {
    artistId: '121890',
    name: 'Eduardo Gudin',
    country: 'Brésil',
    bio20s: 'Eduardo Gudin, né à São Paulo le 14 octobre 1950, est un compositeur, guitariste, arrangeur et producteur brésilien. Il a composé plus de trois cents chansons.',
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
};

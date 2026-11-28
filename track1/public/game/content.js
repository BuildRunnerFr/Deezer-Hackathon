// Contenu de la partie locale : les joueurs, la banque de consignes et le jeu préparé des potes simulés.
// Les titres sont de vrais titres Deezer (identifiant, pochette et durée lus sur api.deezer.com).

const T = {
  commeDesEnfants: { id: 65802574, title: 'Comme des enfants', artist: 'Coeur de pirate', cover: 'https://cdn-images.dzcdn.net/images/cover/f67afb057250e7ea046349859c852d8b/250x250-000000-80-0-0.jpg', duration: 171 },
  laBoheme: { id: 3413187, title: 'La bohème', artist: 'Charles Aznavour', cover: 'https://cdn-images.dzcdn.net/images/cover/4a745ed02e6678ab0e1f85ad45f3d701/250x250-000000-80-0-0.jpg', duration: 243 },
  barbieGirl: { id: 1115044, title: 'Barbie Girl', artist: 'Aqua', cover: 'https://cdn-images.dzcdn.net/images/cover/89c2dae2b498dc9ca9151324d02eca2d/250x250-000000-80-0-0.jpg', duration: 196 },
  alorsOnDanse: { id: 6297555, title: 'Alors on danse', artist: 'Stromae', cover: 'https://cdn-images.dzcdn.net/images/cover/43bd78a4753df33da9efc2207c4286ee/250x250-000000-80-0-0.jpg', duration: 208 },
  oneMoreTime: { id: 3135553, title: 'One More Time', artist: 'Daft Punk', cover: 'https://cdn-images.dzcdn.net/images/cover/5718f7c81c27e0b2417e2a4c45224f8a/250x250-000000-80-0-0.jpg', duration: 320 },
  toutOublier: { id: 546875592, title: 'Tout oublier', artist: 'Angèle', cover: 'https://cdn-images.dzcdn.net/images/cover/4a2360324af313f73b56fd1f7faaac88/250x250-000000-80-0-0.jpg', duration: 202 },
  auDD: { id: 653159322, title: 'Au DD', artist: 'PNL', cover: 'https://cdn-images.dzcdn.net/images/cover/ff5caf314549e1cff1960c5b2acfd384/250x250-000000-80-0-0.jpg', duration: 247 },
  laLune: { id: 1055213072, title: "J'ai demandé à la lune", artist: 'Indochine', cover: 'https://cdn-images.dzcdn.net/images/cover/0698515f48f3f4c93ea4c9dc080b9e17/250x250-000000-80-0-0.jpg', duration: 212 },
  laTerreEstRonde: { id: 13789085, title: 'La terre est ronde', artist: 'Orelsan', cover: 'https://cdn-images.dzcdn.net/images/cover/df92a3f9eece374346452bea687278f1/250x250-000000-80-0-0.jpg', duration: 217 },
  djadja: { id: 576851222, title: 'Djadja', artist: 'Aya Nakamura', cover: 'https://cdn-images.dzcdn.net/images/cover/41fc3e7a3430f3a5e1c1780b57c3147f/250x250-000000-80-0-0.jpg', duration: 171 },
};

/** Les titres que le joueur réel peut choisir (filtrés par la recherche de l'écran). */
export const PICKABLE = [T.alorsOnDanse, T.oneMoreTime, T.toutOublier, T.auDD, T.laLune, T.laTerreEstRonde, T.djadja, T.commeDesEnfants, T.laBoheme, T.barbieGirl];

/** L'ordre compte : à temps de parole égal, le premier de la liste prend la main. */
export const PLAYERS = [
  { id: 'ines', name: 'Inès', color: 'var(--dz-purple)', bot: true },
  { id: 'me', name: 'Nico', color: 'var(--dz-acid)', bot: false },
  { id: 'lea', name: 'Léa', color: 'var(--dz-orange)', bot: true },
  { id: 'sam', name: 'Sam', color: 'var(--dz-teal)', bot: true },
];

/**
 * La banque de consignes. Pour chacune : trois raisons à deviner, ce que joue un pote simulé s'il a la main
 * (titre, vraie raison, note dite) et ce que devinent les potes simulés.
 */
export const PROMPTS = [
  {
    text: "Un titre de l'été de tes seize ans",
    choices: ['Un premier amour', 'Un voyage', 'Une bande de potes'],
    bot: { track: T.commeDesEnfants, answer: 0, note: "Mon premier slow, au camping, avec un garçon qui s'appelait Hugo." },
    guesses: { ines: 2, lea: 0, sam: 1 },
  },
  {
    text: "Un titre de l'année de ton bac",
    choices: ['Les révisions', 'La fête des résultats', 'Un premier amour'],
    bot: { track: T.alorsOnDanse, answer: 1, note: 'On l\'a mise dix fois de suite le soir des résultats, sur le parking du lycée.' },
    guesses: { ines: 1, lea: 0, sam: 1 },
  },
  {
    text: 'Un titre qui te rappelle une personne',
    choices: ['Une grand-mère', 'Un ex', 'Un prof de musique'],
    bot: { track: T.laBoheme, answer: 0, note: 'Ma grand-mère la chantait en faisant la vaisselle. Elle ratait toujours la dernière note.' },
    guesses: { ines: 1, lea: 2, sam: 0 },
  },
  {
    text: "Un titre que tu n'oses jamais mettre en soirée",
    choices: ['Un plaisir coupable', "Un souvenir d'enfance", 'Un pari perdu'],
    bot: { track: T.barbieGirl, answer: 1, note: 'Je la connais par cœur depuis mes neuf ans. Je la chante encore sous la douche.' },
    guesses: { ines: 0, lea: 1, sam: 0 },
  },
  {
    text: 'Un titre pour un long trajet en voiture',
    choices: ['Les vacances en famille', 'Un road trip entre potes', 'Le permis'],
    bot: { track: T.oneMoreTime, answer: 1, note: 'Barcelone en voiture à quatre, la clim en panne, et ce titre en boucle.' },
    guesses: { ines: 1, lea: 1, sam: 0 },
  },
];

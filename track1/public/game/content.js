// Contenu de la partie, aligné sur le fil rouge du pitch (kickoff/pitch-fil-rouge.md) : le soir de l'arrivée à São Paulo,
// le présentateur et trois potes simulés jouent à « Que t'évoque ce son ? ». Des souvenirs, pas des statistiques.
// Les titres sont de vrais titres Deezer (identifiant, pochette et durée lus sur api.deezer.com).

const T = {
  menina: { id: 3045191821, title: 'Menina de Vermelho', artist: 'MC Menor JP', cover: 'https://cdn-images.dzcdn.net/images/cover/fa4bd5cc4b37e4781e08083f3c3d4fde/250x250-000000-80-0-0.jpg', duration: 150 },
  masQueNada: { id: 4703131, title: 'Mas, Que Nada!', artist: 'Jorge Ben Jor', cover: 'https://cdn-images.dzcdn.net/images/cover/40da228e884a8d716f46225f049da2e1/250x250-000000-80-0-0.jpg', duration: 179 },
  djadja: { id: 576851222, title: 'Djadja', artist: 'Aya Nakamura', cover: 'https://cdn-images.dzcdn.net/images/cover/41fc3e7a3430f3a5e1c1780b57c3147f/250x250-000000-80-0-0.jpg', duration: 171 },
  doja: { id: 1824910267, title: 'Doja', artist: 'Central Cee', cover: 'https://cdn-images.dzcdn.net/images/cover/1360ff342ec9c0a7b8f66d5d02b3d1ec/250x250-000000-80-0-0.jpg', duration: 97 },
  alorsOnDanse: { id: 6297555, title: 'Alors on danse', artist: 'Stromae', cover: 'https://cdn-images.dzcdn.net/images/cover/43bd78a4753df33da9efc2207c4286ee/250x250-000000-80-0-0.jpg', duration: 208 },
  tajMahal: { id: 6951800, title: 'Taj Mahal', artist: 'Jorge Ben Jor', cover: 'https://cdn-images.dzcdn.net/images/cover/1a40b97d9202678dac5439d583f717a2/250x250-000000-80-0-0.jpg', duration: 186 },
  sprinter: { id: 3553677361, title: 'Sprinter', artist: 'Dave', cover: 'https://cdn-images.dzcdn.net/images/cover/d8cd79f825f1a87ec86443c934556df7/250x250-000000-80-0-0.jpg', duration: 229 },
  toutVaBien: { id: 414838132, title: 'Tout va bien', artist: 'Orelsan', cover: 'https://cdn-images.dzcdn.net/images/cover/a73297e3ab7ccacfba29d7b958a28fe6/250x250-000000-80-0-0.jpg', duration: 148 },
};

/** Les sons que le présentateur peut ajouter : ceux du voyage, « Menina de Vermelho » (le son fredonné à l'étape 1) en tête. */
export const PICKABLE = [T.menina, T.doja, T.masQueNada, T.djadja, T.sprinter, T.tajMahal, T.alorsOnDanse, T.toutVaBien];

/** Le nom du mode, qui est aussi la question posée à chaque tour (décision de Nicolas, 28 nov.). */
export const MODE_TITLE = 'Que t’évoque ce son ?';

/** L'ordre compte : à temps de parole égal, le premier de la liste prend la main. Le présentateur ouvre la partie. */
export const PLAYERS = [
  { id: 'me', name: 'Nico', color: 'var(--dz-acid)', bot: false },
  { id: 'thiago', name: 'Thiago', color: 'var(--dz-orange)', bot: true },
  { id: 'ines', name: 'Inès', color: 'var(--dz-purple)', bot: true },
  { id: 'sam', name: 'Sam', color: 'var(--dz-teal)', bot: true },
];

/**
 * Un tour par entrée, dans l'ordre. La question est toujours la même (MODE_TITLE) ; seules changent les trois
 * réponses, propres au son. Pour chacune : ce que joue un pote simulé s'il a la main (son, vraie réponse, souvenir dit)
 * et ce que devinent les potes simulés. Quand c'est le présentateur qui a la main, il écrit sa phrase : elle remplace
 * la réponse d'index `bot.answer`, les deux autres servent de leurres, et les devinettes des potes restent valables.
 */
export const PROMPTS = [
  {
    text: MODE_TITLE,
    // Tour du présentateur : sa phrase écrite prend la place de la vraie réponse (index `answer`), entre les deux leurres.
    choices: ['Un été à Paris', 'Mes potes de São Paulo', 'Mon premier festival'],
    bot: { track: T.menina, answer: 1, note: 'Mes potes de São Paulo. Thiago me l’a envoyée en vidéo, et depuis, c’est le son du voyage.' },
    guesses: { thiago: 1, ines: 0, sam: 1 },
  },
  {
    text: MODE_TITLE,
    choices: ['Le dimanche au bar du coin', 'La route de la plage', 'Le carnaval de Rio'],
    bot: { track: T.masQueNada, answer: 0, note: 'Le bar en bas de chez moi. Tous les dimanches, quelqu’un finit par la chanter.' },
    guesses: { me: 2, ines: 2, sam: 0 },
  },
  {
    text: MODE_TITLE,
    choices: ['Le mariage de ma cousine', 'Les trajets en taxi', 'Mes années lycée'],
    bot: { track: T.djadja, answer: 0, note: 'Le mariage de ma cousine. Toute la salle s’est levée d’un coup.' },
    guesses: { me: 2, thiago: 1, sam: 0 },
  },
  {
    text: MODE_TITLE,
    choices: ['Mon petit frère', 'Un pote de Londres', 'Une nuit en club'],
    bot: { track: T.doja, answer: 0, note: 'Mon petit frère, qui la passait en boucle dans sa chambre. Je la connais par cœur.' },
    guesses: { me: 1, thiago: 0, ines: 2 },
  },
  {
    text: MODE_TITLE,
    choices: ['L’année du bac', 'Mon premier job', 'Un été à l’étranger'],
    bot: { track: T.alorsOnDanse, answer: 0, note: 'L’année du bac. On la chantait dans le bus du lycée, tous les matins.' },
    guesses: { me: 0, thiago: 2, ines: 0, sam: 1 },
  },
];

// Le « cerveau » : un modèle de langage (Gemini) lit la phrase dictée et choisit l'outil (lot « voix », ticket #15).
// Il rend une intention au format de l'agent du lot trajet (public/agent/agent.js : parse → handle → run),
// pour remplacer son `parse` simulé sans toucher au reste :
//   { intent: 'plan', from, via, to, avoid, minutes?, why? } | { intent: 'fiche' } | { intent: 'why' } | { intent: 'conseil', envie }
//   (une phrase d'humeur donne aussi un 'plan', avec mood: true : from et to viennent de la table de humeur.ts)
//   | { intent: 'hum', lyrics? } | { intent: 'question', artistId, artist, answer } | { intent: 'ouvrir', page } | { intent: 'inconnu' }
// Une question libre sur un artiste est traitée ici de bout en bout : le modèle demande la fiche,
// le serveur la lui donne (faits vérifiés), et il répond à partir de ces faits seulement.
// La clé reste sur le serveur. Sans clé, ou si aucun modèle ne répond, l'appelant garde son `parse` local.
import type {Fiche, Catalog} from '../fiche/fiche.ts';
import {moodsGuide, moodPlan, translate, findMoods, momentOf, fold, MOODS} from './humeur.ts';
import {themeRequest} from './conseil.ts';

const API = 'https://generativelanguage.googleapis.com/v1beta/models/';
/** Du plus rapide au plus capable : la voix ne doit pas attendre, et un modèle saturé (503) passe la main au suivant. */
export const DEFAULT_MODELS = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
export const LIMITS = {lyricsLength: 300, textLength: 600, tastes: 40, tasteLength: 80, rounds: 3, sayLength: 700, likes: 300, playlists: 20, topArtists: 8, topGenres: 5, reasonLength: 160, envieLength: 80};

/** Un titre aimé. `artist` peut aussi arriver sous la forme Deezer `{name}` (profil-demo.json). */
export type Like = {title: string; artist: string; genre?: string};
export type Tastes = {artists?: string[]; genres?: string[]; likes?: Like[]; playlists?: {title: string}[]};
export type Context = {current?: {title?: string; artist?: string; artistId?: number | string}};
export type Intent =
  | {intent: 'plan'; from: string | null; via: string[]; to: string | null; avoid: string[]; minutes?: number; mood?: true; why?: string} // mood : la phrase parlait d'humeur, from/to viennent de la table (humeur.ts) ; why : la raison du choix, tirée de ses goûts, à dire à voix haute
  | {intent: 'conseil'; envie: string | null} // des propositions « pour lui », sans départ ni arrivée ni humeur
  | {intent: 'fiche'}
  | {intent: 'why'}
  | {intent: 'hum'; lyrics?: string} // lyrics : les paroles qu'il a chantées ou citées, pour retrouver le titre (sans : on enregistre un air)
  | {intent: 'ouvrir'; page: Page}
  | {intent: 'question'; artistId: string | null; artist: string | null; answer: string; verified?: boolean} // verified false : réponse tirée du seul catalogue, sans biographie
  | {intent: 'inconnu'};
export const PAGES = ['galaxie', 'voyage', 'soiree', 'jeu', 'accueil'] as const;
export type Page = (typeof PAGES)[number];
export type Understanding = {intent: Intent; say: string; model: string};

export type BrainOptions = {
  apiKey: string;
  models?: string[];
  fetcher?: typeof fetch;
  timeoutMs?: number;
  /** Cherche un artiste par son nom et rend sa fiche (faits vérifiés), ou `null`. */
  lookupArtist?: (name: string) => Promise<Fiche | Catalog | null>;
  /** Fiche d'un artiste par identifiant Deezer (l'artiste en cours d'écoute). */
  ficheById?: (artistId: string) => Promise<Fiche | Catalog | null>;
  /** Table lieu → styles emblématiques (data/styles/styles-par-pays.json), ajoutée à la consigne quand elle existe. */
  places?: Place[];
  /** Les zones que la carte de ce poste connaît (genres et quartiers) : la table des humeurs ne propose que celles-là. */
  zones?: string[];
  /** La zone de la carte où se trouve un artiste (son quartier), ou null : sert à déduire les styles aimés des artistes favoris. */
  zoneOfArtist?: (name: string) => string | null;
  now?: () => Date;
  /** Temps laissé au modèle pour une même compréhension, tous essais confondus (8 000 ms ; les tests le raccourcissent). */
  budgetMs?: number;
  /** La carte connaît-elle ce terme (style, quartier, lieu, artiste) ? Sinon c'est un thème ou un univers (« Ghibli », « Disney ») : une playlist par la recherche Deezer, pas un voyage. */
  onMap?: (term: string) => boolean;
  /** Ce terme est-il un thème que des auditeurs ont donné comme titre à leurs playlists (index du dataset) ? */
  isTheme?: (term: string) => boolean;
  /**
   * Modèle de secours du poste : la commande `claude -p` (consigne, entrée) → texte rendu. Il prend le relais dès que
   * Gemini refuse (quota), tarde ou n'a pas de clé ; Gemini est alors laissé au repos quelques minutes. Même consigne,
   * mêmes outils, même forme de réponse : seule la source change (demande de Nicolas, 29 nov., clés Gemini à court de quota).
   */
  local?: (system: string, input: string) => Promise<string | {text: string; model: string}>;
  /** Le nom de ce modèle dans les réponses (« claude sonnet »). */
  localName?: string;
  /** Réponses gardées, par phrase et par contexte : la même demande ne rappelle pas le modèle (quota de 500 appels par jour). */
  cache?: {get(key: string): Understanding | undefined; set(key: string, value: Understanding): void};
  log?: (message: string, error?: unknown) => void;
};

export type Place = {city?: string; country?: string; styles?: {name?: string; confirmedBy?: string[]}[]};

/** Une ligne par lieu, styles confirmés d'abord, quatre au plus : assez pour guider le modèle sans noyer la consigne. */
export function placesGuide(places: Place[] = []): string {
  const lines: string[] = [];
  for (const place of places.slice(0, 80)) {
    const label = [clean(place.city, 40), clean(place.country, 40)].filter(Boolean).join(', ');
    const styles = (Array.isArray(place.styles) ? place.styles : [])
      .filter(s => clean(s?.name, 40))
      .sort((a, b) => Number((b.confirmedBy || []).some(c => c !== 'hypothèse')) - Number((a.confirmedBy || []).some(c => c !== 'hypothèse')))
      .slice(0, 4).map(s => clean(s.name, 40));
    if (label && styles.length) lines.push(`${label} : ${styles.join(', ')}`);
  }
  return lines.length ? `\n\nStyles emblématiques par lieu (table de l'équipe, à préférer à tes propres idées) :\n${lines.join('\n')}` : '';
}

const SYSTEM = `Tu es la voix d'une application d'écoute musicale Deezer : une galaxie d'artistes sur laquelle on voyage.
L'utilisateur parle en français, sa phrase vient d'une transcription vocale (elle peut contenir des fautes).
Choisis UN outil dès que la demande touche à l'écoute ou à l'appli. Réponds par une phrase, sans outil, seulement si aucun outil ne va (salutation, question hors musique).

Règles :
- "trajet" : il veut un voyage ou une playlist qui VA quelque part : d'un endroit, d'un style ou d'un artiste à un autre. Traduis chaque LIEU en STYLE MUSICAL emblématique de ce lieu, en t'appuyant sur ses goûts quand ils sont donnés (ex. Paris + goûts rap → "rap parisien" ; Londres → "drill UK" ; Rio, São Paulo ou Brésil → "samba" ; Lagos → "afrobeats" ; Kingston → "reggae"). Garde un style ou un artiste tel quel s'il en nomme un. Vocabulaire que la carte connaît bien : rap parisien, rap français, drill UK, grime, samba, bossa nova, années 80, deep house. Ne mets jamais un nom de ville dans from, via ou to.
- Une humeur, une émotion, une activité ou un moment de la journée (« j'ai le moral à zéro », « fais-moi une playlist pour courir », « un truc pour ce soir », « quelque chose de plus calme ») est aussi un "trajet" : traduis-la en zone de la carte avec la table des humeurs plus bas.
- Dans "trajet", quand ses goûts sont donnés, remplis "raison" : UNE phrase de 160 caractères au plus, à dire à voix haute, en le tutoyant, qui explique le départ et l'arrivée PAR SES GOÛTS, en citant ses artistes et ses styles les plus présents tels qu'ils sont écrits (ex. « Je pars du rap français, que tu écoutes le plus avec Damso et Ninho, et je t'emmène vers le funk brésilien que tu aimes aussi »). La raison parle du départ et de l'arrivée que tu mets dans from et to, et d'eux seuls. Ne cite AUCUN artiste qui n'est pas dans ses goûts, n'invente aucun chiffre ; ne dis « que tu aimes » ou « que tu écoutes » que d'un style ou d'un artiste de ses goûts : un style qui n'y est pas, présente-le par son lieu ou son humeur (« la samba de Rio », « pour te booster »). Goûts inconnus : laisse "raison" vide.
- "conseiller" : il veut des propositions de titres ou une playlist POUR LUI, sans départ, sans arrivée et sans humeur ni activité : « propose-moi des sons », « fais-moi une playlist », « un truc dans mon style », « qu'est-ce que je pourrais écouter ? », « fais-moi découvrir des trucs », « mets-moi de la musique ». Une playlist SUR UN THÈME, sans départ ni arrivée, est aussi "conseiller" : « fais-moi une playlist avec les Disney », « une playlist années 80 », « mets-moi du Stromae », « une playlist de Noël ». Mets dans "envie" ce qu'il a précisé, le thème en premier, en peu de mots (« Disney », « années 80 », « Stromae », « des découvertes », « du récent »), sinon laisse vide.
- Frontière "trajet" / "conseiller" : un départ, une arrivée, deux humeurs (« du moral à zéro à quelque chose de tonique ») ou UNE humeur, activité ou moment (« pour courir », « pour ce soir », « plus calme ») → "trajet". Rien de tout cela → "conseiller". Dans le doute, "trajet".
- "fiche_courante" : il demande seulement QUI est l'artiste qu'il écoute ou qu'il vient de choisir, sans le nommer ni poser de question précise (« c'est qui ? », « c'est qui lui ? », et même mal transcrit : « c'est quoi cet article »). « Il vient d'où lui ? », « c'est quel style ça ? », « il ressemble à qui ? » ne sont JAMAIS "fiche_courante" : ce sont des "question_artiste".
- "question_artiste" : il pose une question sur un artiste NOMMÉ, ou une question PRÉCISE sur l'artiste en cours (d'où il vient, son style, ses titres, à qui il ressemble, depuis quand il chante) : pour l'artiste en cours, laisse "artiste" vide. Tu recevras ses faits, puis tu répondras.
- "pourquoi_ce_titre" : il demande pourquoi ce titre ou cet artiste est dans sa playlist (« pourquoi tu m'as mis ça ? »).
- "ouvrir" : il veut seulement VOIR une page de l'appli, sans donner de départ ni d'arrivée : la galaxie des artistes (« montre-moi la galaxie », « emmène-moi dans la galaxie »), le voyage, la soirée entre potes, le jeu, l'accueil. Dès qu'il donne un lieu, un style ou un artiste de départ ou d'arrivée, c'est "trajet".
- "fredonner" : il cherche un son dont il a oublié le nom, veut le fredonner ou le chanter, ou demande quelle est cette musique qu'il a en tête. Exemples : « Deezer, c'est quoi cette musique déjà ? », « j'ai un air dans la tête », « c'est quoi ce son, ça fait na na na ». C'est aussi "fredonner" quand rien n'est en cours d'écoute et qu'il demande « c'est quoi cette musique ? ».
- PAROLES : une phrase qui ressemble à des paroles de chanson (poétique, souvent à la première personne, sans demande à l'appli, sans « playlist », « voyage » ni « de… à… », par exemple « Sous les néons de la gare, je compte les trains qui ne viennent pas »), ou des paroles après « c'est quoi cette musique / ce son, ça fait… » : c'est "fredonner", avec ces paroles recopiées mot pour mot dans "paroles". Jamais "trajet".
- UNIVERS : un film, un studio, une série, un dessin animé, un jeu vidéo ou une époque (Ghibli, Disney, Star Wars, Naruto, Harry Potter, années 80) n'est pas un style de la carte. Dès qu'il est nommé, sans départ ni arrivée dits en clair, c'est "conseiller" avec l'univers seul dans "envie" (« des sons posés comme le studio Ghibli » → envie « studio Ghibli »), même si la phrase parle aussi d'une humeur. Si un départ et une arrivée sont dits (« une playlist qui part de Disney et va jusqu'au rap US »), c'est un "trajet" et l'univers se traduit par la zone « Musiques de films ».
- Phrase pas claire, trop courte ou coupée (« tout à l'heure », « part de un son de ») : n'appelle AUCUN outil, demande-lui de préciser en une phrase courte.
- Ne confonds pas : "pourquoi_ce_titre" répond seulement à POURQUOI un titre est là (« pourquoi tu m'as mis ça ? » n'est jamais "conseiller") ; « c'est quoi ce titre / cette musique ? » n'est jamais "pourquoi_ce_titre", et « c'est quel style ça ? » est une "question_artiste" sur l'artiste en cours.

Dans "question_artiste", recopie le nom EXACTEMENT comme il a été dit, mot pour mot, même s'il te semble bizarre ou mal transcrit (« ma deux x » reste « ma deux x ») : ne le corrige pas et ne le remplace jamais par un artiste plus connu. C'est la recherche du catalogue qui retrouve le bon artiste.

Quand tu réponds après "question_artiste" : deux phrases au plus, à dire à voix haute, uniquement à partir des faits reçus. Si les faits ne répondent pas à la question, dis-le simplement. N'invente jamais un fait, un chiffre ou une date.
Ton : direct, chaleureux, tutoiement, sans emoji ni liste.`;

const TOOLS = [{
  functionDeclarations: [
    {
      name: 'trajet',
      description: "Construit une playlist qui voyage d'un style musical à un autre en traversant la galaxie d'artistes.",
      parameters: {
        type: 'object',
        properties: {
          from: {type: 'string', description: "Style musical ou artiste de départ (jamais une ville). À laisser vide si la personne n'a dit ni départ, ni lieu, ni humeur de départ : ne l'invente pas."},
          via: {type: 'array', items: {type: 'string'}, description: "Styles ou artistes d'escale, dans l'ordre"},
          to: {type: 'string', description: "Style musical ou artiste d'arrivée (jamais une ville)"},
          avoid: {type: 'array', items: {type: 'string'}, description: 'Styles ou artistes à éviter'},
          minutes: {type: 'integer', description: 'Durée voulue en minutes, si elle est dite'},
          raison: {type: 'string', description: "Une phrase (160 caractères au plus, tutoiement) qui explique le départ et l'arrivée par SES goûts, en ne citant que ses artistes et ses styles ; vide si ses goûts sont inconnus"},
        },
        required: ['to'], // le départ n'est pas exigé : obligé d'en donner un, le modèle l'inventait (retour de Titouan)
      },
    },
    {name: 'fiche_courante', description: "Présente l'artiste en cours d'écoute ou sélectionné sur la carte (qui c'est), quand aucune question précise n'est posée.", parameters: {type: 'object', properties: {}}},
    {
      name: 'question_artiste',
      description: "Récupère les faits vérifiés sur un artiste (bio, pays, genres, fans, titres phares, artistes proches) pour répondre à une question.",
      parameters: {type: 'object', properties: {artiste: {type: 'string', description: "Nom de l'artiste recopié mot pour mot tel qu'il a été dit, ou vide pour l'artiste en cours"}}},
    },
    {name: 'pourquoi_ce_titre', description: 'Explique pourquoi le titre en cours est dans la playlist.', parameters: {type: 'object', properties: {}}},
    {name: 'ouvrir', description: "Ouvre une page de l'application, sans rien calculer.", parameters: {type: 'object', properties: {page: {type: 'string', enum: ['galaxie', 'voyage', 'soiree', 'jeu', 'accueil']}}, required: ['page']}},
    {name: 'fredonner', description: "Lance la recherche d'un son : en le fredonnant, ou à partir des paroles qu'il a chantées ou citées.", parameters: {type: 'object', properties: {paroles: {type: 'string', description: 'Les paroles chantées ou citées, recopiées mot pour mot ; vide s\'il veut fredonner un air'}}}},
    {
      name: 'conseiller',
      description: "Propose des titres ou une playlist choisis d'après ses goûts, quand il ne donne ni départ, ni arrivée, ni humeur.",
      parameters: {type: 'object', properties: {envie: {type: 'string', description: "Ce qu'il a précisé (« des découvertes », « du récent »), ou vide"}}},
    },
  ],
}];

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = (value: unknown, max = 6) => (Array.isArray(value) ? value.map(v => clean(v, 80)).filter(Boolean).slice(0, max) : []);

/** Les titres aimés, nettoyés et bornés. L'artiste peut être un nom ou un objet Deezer `{name}`. */
export function likesOf(tastes?: Tastes): Like[] {
  const raw = Array.isArray(tastes?.likes) ? tastes!.likes.slice(0, LIMITS.likes) : [];
  const out: Like[] = [];
  for (const like of raw as any[]) {
    const artist = clean(typeof like?.artist === 'string' ? like.artist : like?.artist?.name, 80);
    if (!artist) continue;
    const genre = clean(like?.genre, 40);
    out.push({title: clean(like?.title, 120), artist, ...(genre ? {genre} : {})});
  }
  return out;
}

/** Les titres de ses playlists, nettoyés et bornés. */
export function playlistsOf(tastes?: Tastes): string[] {
  return (Array.isArray(tastes?.playlists) ? tastes!.playlists.slice(0, LIMITS.playlists) : []).map((p: any) => clean(p?.title, 60)).filter(Boolean);
}

/** Compte par nom replié (casse et accents ignorés), en gardant la première graphie vue ; du plus au moins fréquent. */
function tally(names: string[]): {name: string; count: number}[] {
  const seen = new Map<string, {name: string; count: number; at: number}>();
  names.forEach((name, at) => { const key = fold(name); if (!key) return; const hit = seen.get(key); if (hit) hit.count++; else seen.set(key, {name, count: 1, at}); });
  return [...seen.values()].sort((a, b) => b.count - a.count || a.at - b.at).map(({name, count}) => ({name, count}));
}

/**
 * Le résumé chiffré de ses titres aimés et de ses playlists, pour le modèle : les artistes qui reviennent le plus avec leur
 * nombre de titres, la part de chaque style dominant, les titres de ses playlists. Jamais la liste brute.
 */
export function summarizeLikes(tastes?: Tastes): string[] {
  const likes = likesOf(tastes), lines: string[] = [];
  if (likes.length) {
    const top = tally(likes.map(l => l.artist)).slice(0, LIMITS.topArtists);
    const artists = top.map((a, i) => `${a.name} (${a.count}${i ? '' : a.count > 1 ? ' titres aimés' : ' titre aimé'})`);
    lines.push(`Ses ${likes.length} titres aimés : les artistes qui reviennent le plus sont ${artists.join(', ')}.`);
    const tagged = likes.filter(l => l.genre);
    const styles = tally(tagged.map(l => l.genre!)).map(g => ({...g, share: Math.round((100 * g.count) / tagged.length)})).filter(g => g.share >= 5).slice(0, LIMITS.topGenres);
    if (styles.length) lines.push(`Styles dominants de ses titres aimés : ${styles.map(g => `${g.name} ${g.share} %`).join(', ')}.`);
  }
  const playlists = playlistsOf(tastes);
  if (playlists.length) lines.push(`Ses playlists : ${playlists.map(t => `« ${t} »`).join(', ')}.`);
  return lines;
}

/** Les goûts sont-ils connus ? (artistes, styles, titres aimés ou playlists) */
export function knowsTastes(tastes?: Tastes): boolean {
  return Boolean(list(tastes?.artists, 1).length || list(tastes?.genres, 1).length || likesOf(tastes).length || playlistsOf(tastes).length);
}

/** Ce qu'on dit au modèle des goûts et du contexte : court, borné, sans rien d'identifiant. */
export function describe(text: string, tastes?: Tastes, context?: Context): string {
  const lines = [`Phrase de l'utilisateur : « ${clean(text, LIMITS.textLength)} »`];
  const artists = list(tastes?.artists, LIMITS.tastes), genres = list(tastes?.genres, 12);
  if (artists.length) lines.push(`Ses artistes préférés : ${artists.join(', ')}.`);
  if (genres.length) lines.push(`Ses styles préférés : ${genres.join(', ')}.`);
  lines.push(...summarizeLikes(tastes));
  if (!knowsTastes(tastes)) lines.push('Ses goûts ne sont pas connus : choisis les styles les plus emblématiques.');
  const artist = clean(context?.current?.artist, 80), title = clean(context?.current?.title, 120);
  if (artist) lines.push(`En cours d'écoute : ${title ? `« ${title} » de ` : ''}${artist}.`);
  return lines.join('\n');
}

// Mots qui commencent une phrase sans être des noms propres, et lieux courants : ils ne disent pas un artiste.
const PLAIN = new Set(('je j tu t il elle on nous vous ils elles et ou puis ensuite alors apres avant comme avec pour par ton ta tes ton mon ma mes '
  + 'ce cet cette ces c ca de d du des la le les l un une en depuis vers ici voici voila parce car mais donc toi tout tous toute toutes qu que quand '
  + 'si pas plus moins entre dans sur sous chez au aux a y oh allez bon va vas part pars partons commence demarre direction cap finis finit termine '
  + 'ok super parfait puisque toujours encore enfin aussi ainsi juste surtout notamment histoire tiens voyons go pourquoi parfois grace vu selon hop rien nickel '
  + 'deezer galaxie playlist annees old school '
  + 'france bresil bresilien bresilienne uk us usa angleterre londres paris rio janeiro sao paulo atlanta new york amerique afrique jamaique '
  + 'nigeria lagos kingston belgique bruxelles marseille detroit chicago los angeles etats unis europe japon tokyo').split(' '));

/**
 * Vrai si la raison ne cite aucun nom propre inconnu. Un nom propre (suite de mots à majuscule) passe s'il fait partie
 * d'un artiste des goûts reçus (« Jackson » de « Michael Jackson »), ou si tous ses mots sont des mots connus : styles,
 * zones, lieux, titres de playlists, mots de la phrase dite. Sinon la raison citerait un artiste qu'il n'écoute pas.
 */
export function checkReason(reason: string, known: string[], allowed: string[] = []): boolean {
  const names = known.map(fold).filter(n => n.length >= 2).map(n => ` ${n} `);
  const words = new Set([...PLAIN, ...allowed.flatMap(a => fold(a).split(' ')).filter(Boolean)]);
  const runs: string[][] = [];
  let run: string[] = [], end = 0;
  for (const m of reason.matchAll(/\p{Lu}\.|[\p{L}\p{N}$&][\p{L}\p{N}$&'’-]*/gu)) {
    const gap = reason.slice(end, m.index), start = end === 0 || /[.!?…:;«»"]/.test(gap);
    end = m.index + m[0].length;
    // « L'Afrique » → « Afrique » ; « J'ai » → « ai ».
    const word = m[0].split(/['’]/).pop() || '';
    const capital = /^\p{Lu}/u.test(word) || (word.includes('$') && /\p{Lu}/u.test(word));
    if (word === '&' && run.length && /^\s*$/.test(gap)) { run.push(word); continue; } // « Kool & The Gang »
    if (run.length && (!/^\s*$/.test(gap) || !capital)) { runs.push(run); run = []; }
    if (!capital || (start && PLAIN.has(fold(word)))) continue;
    run.push(word);
  }
  if (run.length) runs.push(run);
  return runs.every(words_ => {
    const name = fold(words_.join(' '));
    if (!name) return true;
    if (names.some(n => n.includes(` ${name} `) || ` ${name} `.includes(n))) return true;
    return name.split(' ').every(w => words.has(w));
  });
}

/** Ce qu'on dit quand la phrase ne suffit pas pour lancer un voyage. */
export const UNCLEAR = 'Tu peux préciser ? Dis-moi d’où tu pars, ou ce que tu cherches.';
/** Phrase de voyage coupée avant la destination (« … et qui aille », « jusqu'à », « vers ») : on demande, on ne devine pas. */
export const WHERE_TO = 'Et tu veux aller jusqu’où ?';
const DANGLING_END = /(?:\b(?:et qui aille|qui aille|pour aller|et qui va|jusqu a|jusqu au|jusqu aux|jusqu|vers|et je finis|je finis|pour finir|en passant par|et j arrive|j arrive|a destination de)|[,;:])\s*$/;
// Styles et lieux courants (phrase repliée) : même sans la carte ni la table des lieux, ils rendent une phrase reconnaissable.
/** Le terme tel que la personne l'a dit (« sao paulo » → « São Paulo »), retrouvé mot à mot dans sa phrase. */
function asSaid(term: string, text: string): string {
  const tokens = text.split(/[^\p{L}\p{N}&]+/u).filter(Boolean), folded = tokens.map(t => fold(t)), wanted = term.split(' ');
  for (let i = 0; i + wanted.length <= tokens.length; i++) if (wanted.every((w, k) => folded[i + k] === w)) return tokens.slice(i, i + wanted.length).join(' ');
  return term;
}

// Temps laissé au modèle, tous essais confondus, pour une même compréhension.
const MODEL_BUDGET_MS = 8000;
// Quand un modèle local attend derrière : patience pour l'unique essai de Gemini, puis durée de son repos après un refus.
const LOCAL_PATIENCE_MS = 3500, GEMINI_REST_MS = 3 * 60_000, GEMINI_REST_QUOTA_MS = 10 * 60_000;
// Mots trop banals pour être un univers à eux seuls, même si des playlists portent ce titre.
const UNIVERSE_NOT = new Set('habitude avant apres toujours hier demain moi toi nous vous autres reste faire dire voir fois temps chose truc trucs personne tout tous toute rien bien sons musique musiques playlist titres morceaux chanson chansons ceux celle celui'.split(' '));
// Mots qui annoncent un déplacement : sans l'un d'eux, une phrase n'est pas lue comme un voyage sans le modèle.
const TRIP_WORDS = /\b(?:voyage|voyager|trajet|pars|part|partir|partant|rejoins|rejoindre|jusqu|vers|emmene|amene|direction|finis|finir)\b/;
// La question « qui est cet artiste ? » sans nom propre : le nom commun, ce qui l'exclut, ce qui la rattache au trajet.
const WHO_NOUN = /\b(?:artiste|chanteur|chanteuse|rappeur|rappeuse)\b/;
const WHO_NOT = /\b(?:fais|fait|faire|mets|met|joue|lance|pars|partir|emmene|amene|jusqu|vers|propose|conseille|ajoute|enleve|sans|evite|pourquoi|comme|style|genre)\b/;
const WHO_TRIP = /\b(?:underground|trajet|voyage)\b/;
const WHO_DESTINATION = / (?:a|au|en|vers|pour|jusqu a|jusqu au|jusqu en) (?:sao paulo|bresil|rio)\b/g;
const WHO_REQUEST = /\b(?:un|une|des) (?:autres? )?(?:artistes?|chanteu\w+|rappeu\w+)\b|\b(?:combien|meilleure?s?|ecoutee?s?|populaires?|preferee?s?)\b/;
// Lieux que le planificateur du voyage traduit lui-même (zones.ts) : seuls lieux « sûrs » sans le modèle.
const TRIP_PLACES = new Set(['sao paulo', 'bresil', 'rio', 'paris', 'londres', 'lagos', 'kingston', 'jamaique']);
// La phrase d'ouverture du fredonnement (étape 1 du pitch), ou un air transcrit en syllabes.
const HUM_CUE = /\bc est quoi (?:deja )?(?:cette musique|ce son|cette chanson|ce morceau|cet air)\b|\b(?:un air|une musique|une chanson|un son) (?:dans la|en) tete\b/;
// Un son qu'on cherche à retrouver : « je me souviens plus de ce son », « c'est quoi déjà ce son ». Pas une question sur l'artiste.
const HUM_RECALL = /\b(?:me (?:souviens|rappelle) (?:plus|pas|un peu)|arrive pas a me (?:souvenir|rappeler)|(?:c est|c etait) quoi (?:deja )?(?:ce|le|cette|cet|la) (?:son|musique|chanson|morceau|air|titre))\b/;
const HUM_NOT = /\b(?:c est qui|c etait qui|qui est|qui c est|qui chante|artiste|chanteur|chanteuse|rappeur|rappeuse|groupe|playlist|trajet|voyage)\b/;
// La demande du voyage du pitch, reconnue à ce qu'elle contient (même règle que la page, public/voice/socle.js) : une
// playlist, un trajet ou un voyage ; un mouvement ; une arrivée du pitch ; un lieu ou un style de ce voyage ; et aucun
// style, aucune ville ni aucune humeur étrangers à ce voyage. Le texte est déjà plié (minuscules, sans accents).
const PITCH_ASK = /\b(?:playlist|trajet|voyage|emmene|route|chemin)\b/;
const PITCH_MOVE = /\b(?:voyage|trajet|escale|va|part|parte|parle|partant|partir|pars|passant|passe|passer|pose|jusqu|jusque|finit|finisse|finir|fini|finis|termine|vers|aller|emmene|rejoins|rejoindre|arrive|arriver|commence|enchaines?)\b|\bde [a-z ]+ (?:a|au|en) /;
const PITCH_END = /\b(?:sao paulo|bresil|bresilien(?:ne)?|funk|menina|ma?c ?m[ei]n[oe]r[a-z]*|ce son|ce titre|ce morceau|cette chanson|cette musique)\b/;
const PITCH_FAMILY = /\b(?:paris|parisien|rap francais|rap fr|variete|drill|uk|londres|samba|funk|bresil|bresilien(?:ne)?|sao paulo)\b/;
const PITCH_FOREIGN = new RegExp(`\\b(?:${[
  'afro', 'alternati[fv]e?', 'annees', 'axe', 'forro', 'blues', 'bossa', 'chanson francaise', 'classique', 'country', 'dance', 'house', 'disco',
  'dubstep', 'edm', 'electro[a-z]*', 'folk', 'grime', 'hard rock', 'hip hop', 'indie', 'jazz', 'k ?pop', 'latino', 'mpb', 'metal', 'minimal',
  'motown', 'films?', 'nouvelle scene', 'opera', 'acoustique', 'pop', 'r ?n ?b', 'rap us', 'rap americain', 'reggae[a-z]*', 'rock', 'salsa',
  'sertanejo', 'ska', 'soul', 'tango', 'techno', 'afrobeats?', 'zouk', 'rai',
  'tokyo', 'new york', 'los angeles', 'miami', 'berlin', 'madrid', 'rome', 'lisbonne', 'dakar', 'lagos', 'kinshasa', 'abidjan', 'marseille', 'lyon',
  'rio', 'buenos aires', 'mexico', 'seoul', 'japon', 'espagne', 'italie', 'afrique', 'amerique', 'etats unis', 'usa',
  'triste[a-z]*', 'joyeu[a-z]*', 'calme', 'zen', 'dormir', 'sommeil', 'concentr[a-z]*', 'moral', 'deprim[a-z]*', 'badant?', 'nostalgi[a-z]*',
  'amoureu[a-z]*', 'colere', 'sport', 'motiv[a-z]*', 'reveill?[a-z]*', 'detend[a-z]*', 'relax[a-z]*',
].join('|')})\\b`);
// La demande de fiche du pitch, dite librement : l'artiste est désigné sans être nommé (« cet artiste », « c'est qui »),
// on demande à le présenter, et aucune question précise n'est posée (âge, album, date : celles-là vont au modèle).
const PITCH_WHO_REF = /\b(?:(?:cet|cette|ce|l) (?:artiste|chanteur|chanteuse|rappeur|rappeuse)|c est qui|qui c est|qui est ce)\b/;
const PITCH_WHO_ASK = /\b(?:qui|plus|parl[a-z]*|present[a-z]*|racont[a-z]*|dis|details?|infos?|decris|description|connais)\b/;
const PITCH_WHO_PRECISE = /\b(?:combien|quand|ou|quel|quelle|quels|quelles|age|albums?|titres?|sons?|concerts?|pays|ville|nee?|origine|playlist|ressemble|comme)\b/;
export function pitchWho(folded: string): boolean {
  return folded.split(' ').length <= 16 && PITCH_WHO_REF.test(folded) && PITCH_WHO_ASK.test(folded) && !PITCH_WHO_PRECISE.test(folded);
}
export function pitchJourney(folded: string): boolean {
  if (!PITCH_ASK.test(folded) || !PITCH_MOVE.test(`${folded} `) || !PITCH_END.test(folded) || PITCH_FOREIGN.test(folded)) return false;
  return PITCH_FAMILY.test(folded) || /\b(?:voyage|trajet)\b/.test(folded);
}
const HUM_SYLLABLES = /^(?:(?:la+|na+|da+|pa+|ta+|dou+|tu+|dam|doum?|hum+|h*m+h*|ouh+|oh+|ah+)(?: |$)){3,}$/;
const WHO_FILLER = new Set(('qui est c ce cet cette ces l le la les un une de du des d artiste chanteur chanteuse rappeur rappeuse underground trajet voyage playlist '
  + 'inconnu inconnue peu pas connu connue independant independante petit petite actuellement maintenant en cours chante passe joue on entend qu ca quoi '
  + 'parle moi dis infos info sur plus donne presente tu deezer euh alors et s il te plait stp merci dans a au son titre morceau musique chanson derriere y').split(' '));
const COMMON = /\b(?:rap|jazz|samba|funk|rock|pop|drill|grime|house|techno|reggae|soul|blues|metal|disco|afro|afrobeats?|electro|classique|bossa|trap|r&b|rnb|zouk|kpop|salsa|paris|londres|rio|sao paulo|lagos|kingston|new york|bresil|berlin|tokyo|marseille)\b/;
// Mots d'une demande à l'appli (phrase repliée) : sans aucun d'eux, une phrase longue et sans style ressemble à des paroles.
const ASKING = /\b(?:playlist|voyage|trajet|emmene|emmenes|emmener|amene|pars|partir|part|commence|finis|finir|fini|termine|arrive|arriver|rejoins|rejoindre|va|vas|aller|allons|passe|passant|passer|mets|met|fais|fait|lance|joue|propose|veux|voudrais|veut|envie|ecouter|ecoute|musique|son|sons|truc|style|jusqu|vers|deezer|galaxie|carte)\b/;
// Une question précise sur l'artiste en cours (phrase repliée par `fold`) : son origine, son style, ses ressemblances, son âge.
const PRECISE = /\b(?:d ou|vient|viens|venait|quel style|quel genre|son style|son genre|ressemble|ressemblent|depuis quand|quel age|son vrai nom|ses titres|ses sons|son origine|origine|nationalite|quel pays|il chante quoi|elle chante quoi|il fait quoi comme|elle fait quoi comme)\b/;

/** Les faits d'une fiche, tels qu'on les donne au modèle. */
export function factsOf(fiche: Fiche | Catalog): Record<string, unknown> {
  // Sans fiche vérifiée, on n'a que le catalogue : ni bio ni pays, et on le dit au modèle.
  const verified = 'bio20s' in fiche;
  return {
    nom: fiche.name, pays: verified ? fiche.country : null, bio: verified ? fiche.bio20s : null,
    ...(verified ? {} : {note: "Pas de biographie vérifiée pour cet artiste : dis ce que montre le catalogue Deezer (style, titres, fans, artistes proches), sans rien affirmer sur sa vie ni son origine."}),
    fans: fiche.facts?.fans ?? null, genres: fiche.facts?.genres ?? [],
    titres_phares: (fiche.facts?.topTracks ?? []).map(t => t.title),
    artistes_proches: (fiche.facts?.related ?? []).map(a => a.name),
    premiere_sortie: fiche.facts?.firstRelease ?? null, derniere_sortie: fiche.facts?.lastRelease ?? null,
  };
}

export function createBrain(options: BrainOptions) {
  const fetcher = options.fetcher || fetch;
  const models = options.models?.length ? options.models : DEFAULT_MODELS;
  const log = options.log || (() => {});
  const zones = options.zones || [];
  // Villes et pays de la table lieu → styles, pour reconnaître qu'une phrase nomme un lieu.
  const placeNames = (options.places || []).flatMap(p => [p.city, p.country]).map(n => fold(clean(n, 40))).filter(n => n.length >= 3);
  const namesPlace = (sentence: string) => placeNames.some(name => new RegExp(`\\b${name.replace(/[^a-z0-9 ]/g, '')}\\b`).test(sentence));
  const system = SYSTEM + placesGuide(options.places) + moodsGuide(zones);

  // ---- Ce qui se comprend sans le modèle ----

  /** La carte (ou la liste de ses zones) connaît-elle ce terme tel quel ? */
  const mapKnows = (term: string) => zones.some(z => fold(z) === term) || options.onMap?.(term) === true;
  /** Le lieu, le style ou l'artiste nommé au début de `rest` (trois mots au plus, article sauté), et si la carte le connaît. */
  const termAt = (rest: string): {term: string; known: boolean} | null => {
    const words = rest.trim().split(' ').filter(Boolean);
    while (['la', 'le', 'les', 'l', 'du', 'de', 'des', 'd', 'un', 'une', 'mon', 'ma', 'mes'].includes(words[0])) words.shift();
    for (let n = Math.min(3, words.length); n >= 1; n--) {
      const term = words.slice(0, n).join(' ');
      if (term.length >= 3 && mapKnows(term)) return {term, known: true};
    }
    for (let n = Math.min(3, words.length); n >= 1; n--) {
      const term = words.slice(0, n).join(' ');
      if (term.length >= 3 && namesPlace(term)) return {term, known: false};
    }
    return null;
  };
  /**
   * Un voyage dit en clair : un mot de déplacement, et une destination après « à / vers / jusqu'à… ». `sure` : la carte
   * connaît la destination (et le départ s'il est dit), le modèle n'a rien à traduire. Rend null sans destination.
   */
  function localTrip(sentence: string): {from: string | null; to: string; sure: boolean} | null {
    if (!TRIP_WORDS.test(sentence)) return null;
    let from: ReturnType<typeof termAt> = null, to: ReturnType<typeof termAt> = null, saidFrom = false;
    for (const found of sentence.matchAll(/\b(?:pars|part|partir|partant|depart|depuis|commence|commencer|demarre|demarrer)\s+(?:de |du |des |d |par |a |au |en )?/g)) {
      saidFrom = true;
      from ||= termAt(sentence.slice(found.index! + found[0].length));
    }
    // La destination est le dernier terme connu après une préposition d'arrivée (« … à Paris, puis jusqu'à São Paulo »).
    for (const found of sentence.matchAll(/\b(?:a|au|aux|en|vers|jusqu a|jusqu au|jusqu aux|jusqu en|jusqu|direction|rejoindre|rejoins)\s+/g)) {
      const hit = termAt(sentence.slice(found.index! + found[0].length));
      if (hit && hit.term !== from?.term) to = hit;
    }
    if (!to) return null;
    // Un départ annoncé mais non reconnu (« je pars de chez moi », nom d'artiste déformé) : au modèle de trancher.
    const exact = (t: {term: string; known: boolean} | null) => Boolean(t?.known) && (zones.some(z => fold(z) === t!.term) || TRIP_PLACES.has(t!.term) || t!.term.includes(' '));
    const more = /\b(?:en passant|via|sans|evite|pas de|minutes?|heures?)\b/.test(sentence)
      || (!saidFrom && /\b(?:de|du|des|d|depuis) (?!(?:mon |ma |mes |ce |cette |le |la |les |l |un |une )?(?:voyages?|trajets?|musiques?|playlists?|sons?|titres?)\b)\S+(?: \S+){0,2} (?:a|au|aux|en|vers|jusqu)\b/.test(sentence));
    const sure = exact(to) && (saidFrom ? exact(from) : true) && !more;
    return {from: from?.term ?? null, to: to.term, sure};
  }
  /**
   * Une question sur l'artiste sans le nommer (« qui est l'artiste underground de ce trajet ? », « c'est qui le chanteur
   * là ? ») : au plus deux mots hors de ce petit vocabulaire, pour tolérer une transcription abîmée, et aucun de ces
   * mots n'est un artiste de la carte (« qui est l'artiste Damso ? » est une vraie question, pour le modèle).
   */
  function asksWho(raw: string): boolean {
    const sentence = raw.replace(WHO_DESTINATION, '').trim();
    if (WHO_REQUEST.test(sentence)) return false;
    if (!WHO_NOUN.test(sentence) || WHO_NOT.test(sentence) || !(/\bqui\b/.test(sentence) || WHO_TRIP.test(sentence)) || namesPlace(sentence)) return false;
    const unknown = sentence.split(' ').filter(w => w && !WHO_FILLER.has(w));
    if (unknown.length > 2) return false;
    const named = [unknown.join(' '), ...unknown].filter(w => w.length >= 3);
    return !named.some(name => Boolean(options.zoneOfArtist?.(name)) || options.onMap?.(name) === true);
  }

  /** Un tour de conversation avec le premier modèle qui répond. */
  // ---- Le modèle de secours du poste (claude -p) ----

  // Gemini est laissé au repos après un refus : pendant ce temps, chaque phrase va droit au modèle local.
  let geminiRestUntil = 0;
  const clock = () => (options.now?.() ?? new Date()).getTime();
  const TOOL_NAMES = new Set(TOOLS[0].functionDeclarations.map(tool => tool.name));
  // La même consigne, suivie du mode d'emploi des outils : `claude -p` n'a pas d'appel de fonction, il écrit du JSON.
  const localSystem = `${system}

ICI, IL N'Y A PAS D'APPEL DE FONCTION : tu choisis un outil en écrivant du JSON.
Outils :
${TOOLS[0].functionDeclarations.map((tool: any) => `- ${tool.name} : ${tool.description} Arguments : ${JSON.stringify(tool.parameters?.properties ?? {})}${tool.parameters?.required?.length ? ` ; obligatoires : ${tool.parameters.required.join(', ')}` : ''}`).join('\n')}
Réponds par UN SEUL objet JSON, sans texte autour ni balises de code :
{"outil": "<nom de l'outil>", "arguments": { ... }} pour choisir un outil ;
{"texte": "<ta phrase>"} pour répondre sans outil (après le résultat d'un outil, ou si aucun outil ne convient).`;

  /** La conversation en clair pour le modèle local : la demande, puis les appels d'outil et leurs résultats. */
  function renderForLocal(contents: unknown[]): string {
    const lines: string[] = [];
    for (const content of contents as any[]) {
      for (const part of Array.isArray(content?.parts) ? content.parts : []) {
        if (part?.functionCall) lines.push(`Tu as choisi l'outil ${part.functionCall.name} avec les arguments ${JSON.stringify(part.functionCall.args ?? {})}.`);
        else if (part?.functionResponse) lines.push(`Résultat de l'outil ${part.functionResponse.name} :\n${JSON.stringify(part.functionResponse.response ?? {})}`);
        else if (typeof part?.text === 'string' && part.text.trim()) lines.push(content.role === 'model' ? `Tu as répondu : ${part.text.trim()}` : part.text.trim());
      }
    }
    return `${lines.join('\n\n')}\n\nRéponds maintenant par un seul objet JSON.`;
  }
  /** Ce que le modèle local a rendu, dans la forme d'une réponse Gemini. Jamais cru sur parole : outil connu, arguments en objet. */
  function parseLocal(raw: string): any | null {
    const text = String(raw || '').trim();
    const found = text.match(/\{[\s\S]*\}/);
    if (found) {
      let parsed: any = null;
      try { parsed = JSON.parse(found[0]); } catch { parsed = null; }
      if (parsed && typeof parsed.outil === 'string' && TOOL_NAMES.has(parsed.outil)) return {functionCall: {name: parsed.outil, args: parsed.arguments && typeof parsed.arguments === 'object' && !Array.isArray(parsed.arguments) ? parsed.arguments : {}}};
      if (parsed && typeof parsed.texte === 'string' && parsed.texte.trim()) return {text: parsed.texte.trim()};
      return null;
    }
    // Une phrase sans JSON (il arrive qu'il réponde en clair après un résultat d'outil) : gardée si elle est courte.
    return text && text.length <= LIMITS.sayLength && !/[{}]/.test(text) ? {text} : null;
  }
  async function askLocal(contents: unknown[], from: number): Promise<{content: any; model: string; index: number}> {
    // Un modèle du poste rend son texte seul, ou son texte et son nom quand plusieurs se relaient (Antigravity puis Claude).
    const said = await options.local!(localSystem, renderForLocal(contents));
    const part = parseLocal(typeof said === 'string' ? said : said.text);
    if (!part) throw new Error('local_invalid');
    return {content: {role: 'model', parts: [part]}, model: (typeof said === 'string' ? '' : said.model) || options.localName || 'claude', index: from};
  }

  /**
   * Une réponse du modèle. Sans modèle local : Gemini seul, comme avant. Avec : Gemini a un seul essai court ; au moindre
   * refus (quota, panne, lenteur) le modèle local répond tout de suite et Gemini reste au repos quelques minutes (dix
   * après un quota dépassé), pour que les phrases suivantes n'attendent pas.
   */
  async function generate(contents: unknown[], from = 0, deadline = Date.now() + (options.budgetMs ?? MODEL_BUDGET_MS)): Promise<{content: any; model: string; index: number}> {
    if (!options.local) return askGemini(contents, from, deadline, false);
    let refused: unknown = null;
    if (options.apiKey && clock() >= geminiRestUntil) {
      try { return await askGemini(contents, from, Math.min(deadline, Date.now() + LOCAL_PATIENCE_MS), true); }
      catch (error) {
        refused = error;
        const quota = error instanceof Error && error.message === 'model_429';
        geminiRestUntil = clock() + (quota ? GEMINI_REST_QUOTA_MS : GEMINI_REST_MS);
        log(`cerveau : Gemini au repos ${quota ? 'dix' : 'trois'} minutes, le modèle du poste prend le relais`, error);
      }
    }
    try { return await askLocal(contents, from); }
    catch (error) { log('cerveau : modèle du poste muet', error); throw refused ?? error; }
  }

  async function askGemini(contents: unknown[], from: number, deadline: number, single: boolean): Promise<{content: any; model: string; index: number}> {
    let last: unknown = new Error('no_model');
    // Un passage sur chaque modèle, puis une seconde chance au premier : un délai dépassé est souvent passager.
// Le premier modèle répond d'ordinaire en moins d'une seconde ; ses lenteurs sont passagères (vu en essai : deux
    // délais dépassés en quelques minutes, puis 0,6 s). On le réessaie donc tout de suite, avant le modèle de secours,
    // avec des délais courts : la page n'attend pas plus de 9 s en tout.
    const rest = [...models.keys()].filter(i => i >= from);
    // `single` (un modèle local attend derrière) : un seul essai, sur le premier modèle.
    const order = !rest.length ? [] : single ? [rest[0]] : [rest[0], rest[0], ...rest.slice(1)];
    let slow = false; // le premier modèle a dépassé son délai (lenteur passagère) : lui seul mérite un second essai immédiat
    for (const [turn, i] of order.entries()) {
      const model = models[i];
      if (!/^[a-z0-9][a-z0-9.-]{2,60}$/.test(model)) continue;
      if (turn === 1 && !slow) continue; // saturé ou refusé : réessayer tout de suite ne sert à rien, on passe au suivant
      // Tous essais confondus, pas plus de 8 s : la page abandonne à 9 s, et le secours local doit lui arriver avant
      // (mesuré par la revue du 29 : modèle muet, secours rendu à 14 s, donc jamais vu).
      const left = deadline - Date.now();
      if (left < 600) { last = new Error('model_timeout'); break; }
      try {
        const response = await fetcher(`${API}${model}:generateContent`, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(Math.min(options.timeoutMs ?? (turn === 0 ? 4000 : 5000), left)), // premier essai court ; le second un peu plus long, pour un poste chargé
          headers: {'x-goog-api-key': options.apiKey, 'Content-Type': 'application/json'},
          body: JSON.stringify({
            systemInstruction: {parts: [{text: system}]}, contents, tools: TOOLS,
            generationConfig: {temperature: 0.3, maxOutputTokens: 400},
          }),
        });
        // Quota dépassé (429) : le modèle de secours n'a que quelques appels par jour en offre gratuite, on ne les brûle pas.
        // On s'arrête là : la table des humeurs ou l'analyse locale de l'appelant prennent le relais tout de suite.
        if (response.status === 429) { last = new Error('model_429'); break; }
        if (!response.ok) { last = new Error(`model_${response.status}`); continue; } // saturé, modèle retiré : au suivant
        const data: any = await response.json();
        const content = data?.candidates?.[0]?.content;
        if (!content || !Array.isArray(content.parts) || !content.parts.length) { last = new Error('model_empty'); continue; }
        // Une réponse sans outil ni texte ne sert à rien (vu en essai : le modèle de secours rend parfois une réponse
        // vide quand le premier est saturé) : on la compte comme un échec, pour passer au suivant ou au secours local.
        if (!content.parts.some((p: any) => p?.functionCall || (typeof p?.text === 'string' && p.text.trim()))) { last = new Error('model_empty'); continue; }
        return {content, model, index: i};
      } catch (error) { last = error; if (turn === 0) slow = true; }
    }
    throw last;
  }

  /**
   * La même phrase, par la même personne, dans le même contexte et au même moment de la journée, rend la même réponse
   * sans rappeler le modèle : l'offre gratuite donne 15 appels par minute et 500 par jour à toute l'équipe. Une réponse
   * « je n'ai pas compris » n'est pas gardée.
   */
  async function understand(input: {text: string; tastes?: Tastes; context?: Context; pitch?: boolean}): Promise<Understanding> {
    // Onglet du pitch (version de démo) : la demande du voyage du pitch, dite librement, rend toujours le voyage vers São
    // Paulo, avant le modèle et avant toute réponse gardée (demande de la session de Nicolas, 29 nov. à 11 h 10 : sa phrase
    // de scène était rendue en « conseil »). Le voyage figé suit côté trajet.
    if (input.pitch && pitchJourney(fold(clean(input.text, LIMITS.textLength)))) return {intent: {intent: 'plan', from: null, via: [], to: 'São Paulo', avoid: []}, say: '', model: 'local'};
    // Même onglet : « dis-m'en plus sur cet artiste », dit librement, ouvre la fiche préparée tout de suite, comme
    // « C'est qui ? » (Nicolas, 29 nov. à 11 h 27 : sa phrase partait au modèle, 8 s, et rendait une réponse rédigée au
    // lieu de la fiche du voyage).
    if (input.pitch && pitchWho(fold(clean(input.text, LIMITS.textLength)))) return {intent: {intent: 'fiche'}, say: '', model: 'local'};
    // La longueur de la consigne entre dans la clé : une consigne retouchée ne ressert pas les réponses de l'ancienne.
    const key = options.cache ? JSON.stringify([
      system.length,
      fold(clean(input.text, LIMITS.textLength)), String(input.context?.current?.artistId ?? ''),
      list(input.tastes?.genres, 12), list(input.tastes?.artists, 8), Array.isArray(input.tastes?.likes) ? input.tastes!.likes!.length : 0,
      momentOf((options.now?.() ?? new Date()).getHours()).key,
    ]) : '';
    const kept = key ? options.cache!.get(key) : undefined;
    if (kept) return {...kept, model: 'gardé'};
    let out = await think(input);
    // L'annonce d'un air (« c'est quoi ce son, et c'est ça… », « je me souviens plus trop de ce son »), entendue en
    // répétition sur le poste du pitch : un modèle l'a prise une fois pour une question sur l'artiste. Sans mot qui parle
    // de l'artiste, c'est un air à fredonner. On ne corrige que cette réponse-là, le reste de la compréhension ne change pas.
    const heard = fold(clean(input.text, LIMITS.textLength));
    if (out.intent.intent === 'fiche' && HUM_RECALL.test(heard) && !HUM_NOT.test(heard)) out = {intent: {intent: 'hum'}, say: '', model: 'local'};
    // Une question restée sans fiche (sources saturées à ce moment-là) n'est pas gardée : elle serait resservie 18 h,
    // même une fois les sources revenues.
    const unanswered = out.intent.intent === 'question' && (!out.intent.answer || !out.intent.artistId || out.intent.verified === false);
    // Une réponse lue sur place ne coûte rien à refaire : ne pas la garder évite qu'une règle corrigée reste masquée par
    // l'ancienne réponse jusqu'au lendemain.
    if (key && out.model && out.model !== 'table' && out.model !== 'local' && out.intent.intent !== 'inconnu' && !unanswered) options.cache!.set(key, out);
    return out;
  }

  async function think(input: {text: string; tastes?: Tastes; context?: Context}): Promise<Understanding> {
    const text = clean(input.text, LIMITS.textLength);
    if (!text) return {intent: {intent: 'inconnu'}, say: '', model: ''};
    // Un compte Deezer connecté donne des artistes favoris, pas des styles : on les déduit de la carte (le quartier de
    // chaque artiste), du plus fréquent au moins fréquent. C'est ce qui personnalise les humeurs et les voyages.
    const liked = list(input.tastes?.genres, 12);
    const likes = likesOf(input.tastes);
    if (!liked.length && options.zoneOfArtist) {
      // Chaque titre aimé compte aussi : quinze titres de Michael Jackson pèsent plus qu'un artiste suivi.
      const count = new Map<string, number>();
      for (const artist of [...list(input.tastes?.artists, LIMITS.tastes), ...likes.map(l => l.artist)]) { const zone = options.zoneOfArtist(artist); if (zone) count.set(zone, (count.get(zone) || 0) + 1); }
      liked.push(...[...count].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([zone]) => zone));
    }
    // Ce qu'une raison peut citer : les artistes reçus (suivis et aimés), et sans être un artiste, les styles, zones, lieux, playlists.
    const knownArtists = [...list(input.tastes?.artists, LIMITS.tastes), ...likes.map(l => l.artist)];
    const knownWords = [...liked, ...list(input.tastes?.genres, 12), ...likes.map(l => l.genre || ''), ...zones, ...playlistsOf(input.tastes),
      ...(options.places || []).flatMap(p => [p.city || '', p.country || '', ...(Array.isArray(p.styles) ? p.styles.map(st => st?.name || '') : [])]),
      ...MOODS.map(m => m.label), clean(input.text, LIMITS.textLength)];
    const tastes: Tastes | undefined = liked.length ? {...input.tastes, genres: liked} : input.tastes;
    const hour = (options.now?.() ?? new Date()).getHours();
    const contents: any[] = [{role: 'user', parts: [{text: `${describe(text, tastes, input.context)}\nHeure locale : ${hour} h, c'est ${momentOf(hour).label}.`}]}];
    const spokeOfMood = findMoods(text).length > 0;
    // Un thème ou un univers que des auditeurs ont donné comme titre à leurs playlists (« une playlist Ghibli », « mets-moi
    // du Disney ») : pas besoin du modèle, et surtout pas de voyage vers un lieu qui n'existe pas. Retour d'Ethan : « il ne
    // comprend que les humeurs, les artistes et les styles ». Seule une entrée exacte de l'index part ainsi : « absent de
    // la carte » ne suffit pas, presque tout l'est (« fais-moi une playlist s'il te plaît » devenait un thème, revue du 29).
    const offMap = (term: string | null) => Boolean(term) && Boolean(options.onMap) && !namesPlace(fold(term!)) && !zones.some(z => fold(z) === fold(term!)) && !options.onMap!(term!);
    // Les deux phrases du pitch ne doivent dépendre ni du quota du modèle ni d'une transcription parfaite.
    // 1. « Qui est l'artiste underground de ce trajet ? » (entendu une fois « ce qui l'artiste peut tourner du trajet ») :
    //    la fiche, celle que l'agent du voyage choisit (l'underground du trajet) ou celle du titre en cours.
    if (asksWho(fold(text))) return {intent: {intent: 'fiche'}, say: '', model: 'local'};
    // 2. « Fais-moi une playlist pour mon voyage à São Paulo » : un voyage dont la carte connaît déjà la destination n'a
    //    rien à demander au modèle. Une humeur, une destination à traduire (« Londres » → drill UK) lui restent.
    const asking = /\b(?:c est qui|qui est|c est quoi|pourquoi|combien)\b/.test(fold(text));
    const trip = spokeOfMood || asking ? null : localTrip(fold(text));
    if (trip?.to && trip.sure) return {intent: {intent: 'plan', from: trip.from && asSaid(trip.from, text), via: [], to: asSaid(trip.to, text), avoid: []}, say: '', model: 'local'};
    const theme = spokeOfMood ? '' : themeRequest(text);
    // … ou un quartier de la carte (« une playlist rap parisien »), ou un artiste de la carte (« mets-moi du Stromae ») :
    // la demande la plus courante n'a pas à attendre le modèle ni à dépendre de son quota.
    if (theme && (options.isTheme?.(theme) || zones.some(z => fold(z) === fold(theme)) || Boolean(options.zoneOfArtist?.(theme)))) return {intent: {intent: 'conseil', envie: theme}, say: '', model: 'local'};
    // Un univers cité au milieu d'une phrase d'humeur (« des sons posés, un peu comme le studio Ghibli ») : le modèle n'en
    // gardait que l'humeur. S'il est un thème de playlists connu, absent de la carte, et que la phrase ne nomme aucun
    // lieu, c'est lui la demande.
    // Seulement dans une phrase d'humeur (ailleurs le modèle garde l'univers), et jamais sur un mot banal : avec 13 000
    // thèmes dans l'index, « habitude » ou « truc » en sont aussi. « Une playlist Ghibli calme » passe par ici.
    if (options.isTheme && spokeOfMood && !namesPlace(fold(text))) {
      for (const found of fold(text).matchAll(/\b(?:comme|style|genre|ambiance|univers|facon|esprit|playlist)\s+(?:(?:de|du|des|le|la|les|l|d|un|une|dans|a|au|aux|sur)\s+)*([a-z0-9]+(?: [a-z0-9]+){0,2})/g)) {
        const words = found[1].split(' ');
        for (let n = words.length; n >= 1; n--) {
          const universe = words.slice(0, n).join(' ');
          if (n === 1 && (universe.length < 4 || UNIVERSE_NOT.has(universe))) continue;
          if (options.isTheme(universe) && offMap(universe) && !findMoods(universe).length) return {intent: {intent: 'conseil', envie: asSaid(universe, text)}, say: '', model: 'local'};
        }
      }
    }
    let asked: {artistId: string | null; artist: string | null; verified: boolean} | null = null;
    let index = 0, model = '';

    for (let round = 0; round < LIMITS.rounds; round++) {
      let reply;
      try { reply = await generate(contents, index); }
      catch (error) {
        // Aucun modèle ne répond : une phrase d'humeur se traduit quand même, avec la table seule.
        // Pas de secours pour une demande qui n'est visiblement pas une playlist (« ouvre la soirée », « c'est qui… »).
        if (round === 0 && (HUM_CUE.test(fold(text)) || HUM_SYLLABLES.test(fold(text)))) return {intent: {intent: 'hum'}, say: '', model: 'local'};
        const other = /\b(?:ouvre|ouvrir|montre|affiche|c est qui|qui est|c est quoi|pourquoi)\b/.test(fold(text));
        const plan = round === 0 && !other ? moodPlan(text, liked, zones) : null;
        // Ni humeur ni modèle, mais un thème dit en clair (« une playlist années 80 ») : des propositions sur ce thème.
        if (!plan && round === 0 && !other && theme) return {intent: {intent: 'conseil', envie: theme}, say: '', model: 'local'};
        // Un voyage dit en clair (« emmène-moi à Londres ») : la page du voyage sait lire la phrase elle-même, on le lui dit
        // plutôt que de répondre « je n'ai pas pu réfléchir ».
        if (!plan && round === 0 && !other && trip) {
          log('cerveau : modèle muet, voyage lu sur place', error);
          return {intent: {intent: 'plan', from: trip.from && asSaid(trip.from, text), via: [], to: asSaid(trip.to, text), avoid: []}, say: '', model: 'local'};
        }
        if (!plan) throw error;
        log('cerveau : modèle muet, humeur traduite par la table', error);
        return {intent: {intent: 'plan', from: plan.from, via: [], to: plan.to, avoid: [], mood: true}, say: '', model: 'table'};
      }
      index = reply.index; model = reply.model;
      const call = reply.content.parts.find((p: any) => p?.functionCall)?.functionCall;
      // Le texte est dit à voix haute : on retire la mise en forme (astérisques, dièses) que le modèle ajoute parfois.
      const said = clean(reply.content.parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join(' ').replace(/[*_`#]+/g, ''), LIMITS.sayLength);

      if (!call) {
        if (asked) return {intent: {intent: 'question', ...asked, answer: said}, say: said, model};
        // Sans outil, le modèle brode parfois une promesse qu'il ne tient pas (« j'ouvre tes playlists » pour « tout à
        // l'heure ») : rien ne s'ouvrira, puisqu'aucun outil n'est appelé. On demande alors simplement de préciser.
        if (/\b(?:j ouvre|je lance|je mets|je te (?:fais|prepare|propose|lance|mets)|c est parti|voici)\b/.test(fold(said))) return {intent: {intent: 'inconnu'}, say: UNCLEAR, model};
        return {intent: {intent: 'inconnu'}, say: said, model};
      }
      const args = call.args && typeof call.args === 'object' ? call.args : {};
      if (call.name === 'trajet') {
        // Demande de Titouan (#15) : une phrase coupée juste avant la destination ne doit pas être complétée au hasard.
        if (DANGLING_END.test(fold(text)) || /[,;:]\s*$/.test(text.trim())) return {intent: {intent: 'inconnu'}, say: WHERE_TO, model};
        const minutes = Number(args.minutes);
        // Le modèle laisse parfois une humeur telle quelle (« quelque chose de badant ») ou un bout vide : la table tranche.
        const start = translate(clean(args.from, 80) || null, liked, zones);
        const end = translate(clean(args.to, 80) || null, liked, zones, start.zone || '');
        const table = spokeOfMood ? moodPlan(text, liked, zones) : null;
        // Phrase qui ne parle QUE d'humeur, des deux côtés (« du moral à zéro à quelque chose de tonique ») : le modèle
        // répond parfois par les goûts de l'auditeur au lieu des humeurs. La table décide alors, mais seulement si aucun
        // des deux styles rendus n'a été prononcé et si la phrase ne nomme aucun lieu connu (une ville traduite en style,
        // « Londres » → drill UK, n'est jamais prononcée telle quelle : elle doit rester).
        const sentence = fold(text);
        const spoken = (term: string | null) => Boolean(term) && sentence.includes(fold(term!));
        const pureMood = Boolean(table) && findMoods(text).length >= 2 && !spoken(start.zone) && !spoken(end.zone) && !namesPlace(sentence);
        const fromTable = pureMood || !start.zone, toTable = pureMood || !end.zone;
        const from = (fromTable ? table?.from : null) || start.zone || null;
        let to = (toTable ? table?.to : null) || end.zone || null;
        // Départ et arrivée identiques : on garde ce que le modèle avait donné pour l'arrivée s'il diffère.
        if (from && to && fold(from) === fold(to) && end.zone && fold(end.zone) !== fold(from)) to = end.zone;
        // `mood` ne marque que les trajets où la table a vraiment servi : un mot banal (« ce soir ») ne détourne pas un voyage.
        // Est aussi une demande d'humeur la phrase qui en parle sans nommer ni style ni lieu (« un truc pour courir ») :
        // le modèle a choisi lui-même les deux styles, à partir de l'humeur.
        const moodDriven = spokeOfMood && !spoken(start.zone) && !spoken(end.zone) && !namesPlace(sentence);
        // Le modèle a fait un voyage vers un univers que la carte ne connaît pas (« … → studio Ghibli ») : c'est une
        // playlist sur ce thème, pas un trajet. Seulement si l'arrivée vient du modèle (pas de la table des humeurs).
        // … et que l'auditeur l'a prononcée : « un voyage de Paris à Tokyo », que le modèle traduit en « J-pop » (absent de
        // la carte), reste un voyage.
        if (!toTable && end.zone && to === end.zone && offMap(to) && spoken(to)) {
          log(`cerveau : « ${to} » n'est pas sur la carte, playlist sur ce thème`);
          return {intent: {intent: 'conseil', envie: clean(to, LIMITS.envieLength)}, say: '', model};
        }
        // Rien de reconnaissable dans la phrase : ni style ou artiste rendu et prononcé, ni lieu, ni humeur, ni zone de la carte.
        const words = sentence.split(' ').filter(Boolean);
        // Un nom que le modèle a complété (« Aya » → « Aya Nakamura », « Gims » → « Maître Gims ») compte aussi : il suffit
        // qu'un mot du départ ou de l'arrivée ait été dit.
        const partly = (term: string | null) => Boolean(term) && fold(term!).split(' ').some(w => w.length >= 3 && ` ${sentence} `.includes(` ${w} `));
        const recognizable = spoken(start.zone) || spoken(end.zone) || partly(start.zone) || partly(end.zone) || namesPlace(sentence) || spokeOfMood || COMMON.test(sentence)
          || zones.some(z => fold(z).length >= 3 && ` ${sentence} `.includes(` ${fold(z)} `));
        // Bout de phrase (« tout à l'heure », « part de un son de ») : jamais un voyage, on demande de préciser.
        if (!recognizable && words.length < 6) return {intent: {intent: 'inconnu'}, say: UNCLEAR, model};
        // Des paroles chantées (« sous les néons de la gare, je compte les trains… ») : aucun mot de demande, rien de reconnaissable.
        if (!recognizable && !ASKING.test(sentence)) return {intent: {intent: 'hum', lyrics: clean(text, LIMITS.lyricsLength)}, say: '', model};
        const usedTable = moodDriven || start.changed || end.changed || (fromTable && Boolean(table?.from)) || (toTable && Boolean(table?.to));
        // La raison n'est dite que si ses goûts étaient connus et qu'elle ne cite que des artistes qu'il écoute : pas de raison fausse.
        const reason = clean(args.raison, 400).replace(/[*_`#]+/g, '');
        const reasonWords = [...knownWords, ...[args.from, args.to, ...(Array.isArray(args.via) ? args.via : []), from, to].map(v => clean(v, 80))];
        // Elle doit aussi parler de la route rendue : départ et arrivée tels que le modèle les a choisis (pas remplacés par la
        // table des humeurs), et nommés tous les deux dans la phrase.
        const said_ = fold(reason);
        const names = (zone: string | null) => Boolean(zone) && (said_.includes(fold(zone!)) || fold(zone!).split(' ').some(w => w.length >= 4 && said_.includes(w)));
        const sameRoute = Boolean(from && to && start.zone && end.zone && fold(from) === fold(start.zone) && fold(to) === fold(end.zone)) && names(from) && names(to);
        const why = reason && reason.length <= LIMITS.reasonLength && knowsTastes(input.tastes) && sameRoute && checkReason(reason, knownArtists, reasonWords) ? reason : '';
        if (reason && !why) log(`cerveau : raison écartée (${reason.length > LIMITS.reasonLength ? 'trop longue' : 'invérifiable'})`);
        return {
          intent: {
            intent: 'plan', from, via: list(args.via).map(v => translate(v, liked, zones).zone || v), to, avoid: list(args.avoid),
            ...(Number.isInteger(minutes) && minutes > 0 && minutes <= 600 ? {minutes} : {}), ...(usedTable ? {mood: true as const} : {}),
            ...(why ? {why} : {}),
          },
          say: '', model,
        };
      }
      // Une question précise sur l'artiste en cours (« il vient d'où lui ? ») part parfois en fiche_courante : elle mérite une réponse.
      const precise: boolean = call.name === 'fiche_courante' && !asked && PRECISE.test(fold(text));
      if (call.name === 'fiche_courante' && !precise) return {intent: {intent: 'fiche'}, say: '', model};
      if (call.name === 'pourquoi_ce_titre') return {intent: {intent: 'why'}, say: '', model};
      if (call.name === 'fredonner') {
        // Les paroles recopiées par le modèle, si elles sont bien dans la phrase ; sinon la phrase telle quelle.
        const lyrics = clean(args.paroles, LIMITS.lyricsLength);
        // Un air fredonné est parfois transcrit en syllabes (« pa pa pa pa ») : ce ne sont pas des paroles, c'est l'air qui compte.
        const realWords = new Set(fold(lyrics).split(' ').filter(w => w.length >= 3 && !/^(?:la+|na+|da+|pa+|ta+|dam|doum?|hum+|mmm*|ouh+|yeah?|oh+|ah+)$/.test(w)));
        if (!lyrics || realWords.size < 3) return {intent: {intent: 'hum'}, say: '', model};
        return {intent: {intent: 'hum', lyrics: fold(text).includes(fold(lyrics)) ? lyrics : clean(text, LIMITS.lyricsLength)}, say: '', model};
      }
      if (call.name === 'conseiller') {
        // Frontière : une humeur, une activité ou un moment dit dans la phrase a une arrivée sur la carte (la table) :
        // on garde le voyage, que la page dessine sur la galaxie. Seule une demande sans aucune direction devient un conseil.
        const plan = spokeOfMood ? moodPlan(text, liked, zones) : null;
        if (plan) return {intent: {intent: 'plan', from: plan.from, via: [], to: plan.to, avoid: [], mood: true}, say: '', model};
        return {intent: {intent: 'conseil', envie: clean(args.envie, LIMITS.envieLength) || null}, say: '', model};
      }
      if (call.name === 'ouvrir') {
        const page = (PAGES as readonly string[]).includes(args.page) ? (args.page as Page) : null;
        return page ? {intent: {intent: 'ouvrir', page}, say: '', model} : {intent: {intent: 'inconnu'}, say: '', model};
      }
      if ((call.name !== 'question_artiste' && !precise) || asked) break; // outil inconnu, ou seconde demande de faits : on s'arrête là

      // Le modèle demande des faits : on les lui donne, il rédige la réponse au tour suivant.
      const name: string = precise ? '' : clean(args.artiste, 80);
      const currentId = input.context?.current?.artistId;
      let fiche: Fiche | Catalog | null = null;
      try {
        if (name && options.lookupArtist) fiche = await options.lookupArtist(name);
        else if (currentId != null && options.ficheById) fiche = await options.ficheById(String(currentId));
      } catch (error) { log('cerveau : fiche indisponible', error); }
      asked = {artistId: fiche?.artistId ?? null, artist: fiche?.name ?? (name || null), verified: Boolean(fiche && 'bio20s' in fiche)};
      contents.push(reply.content); // renvoyé tel quel : il porte la signature de réflexion du modèle
      contents.push({role: 'user', parts: [{functionResponse: {name: call.name, response: fiche ? {trouve: true, faits: factsOf(fiche), ...(precise ? {consigne: 'Il pose une question précise sur cet artiste : réponds-y à partir de ces faits.'} : {})} : {trouve: false, raison: "Aucune fiche vérifiable pour cet artiste : dis que tu ne peux pas le présenter, sans rien inventer."}}}]});
    }
    return {intent: {intent: 'inconnu'}, say: '', model};
  }

  /**
   * Réduit une biographie (celle de Deezer, parfois longue ou en anglais) à deux ou trois phrases en français à dire
   * à voix haute. Le modèle ne garde que ce qui est écrit dans le texte. Rend '' si aucun modèle ne répond.
   */
  async function condense(name: string, bio: string): Promise<string> {
    const text = clean(bio, 6000);
    if (!text) return '';
    const prompt = `Voici la biographie de ${clean(name, 80)} publiée par Deezer :\n\n${text}\n\nRésume-la en français, en une ou deux phrases courtes à dire à voix haute (200 caractères au plus) : qui c'est, d'où il vient, ce qui le caractérise. N'utilise QUE ce qui est écrit ci-dessus, n'ajoute aucun fait, aucun chiffre, aucune date qui n'y figure pas. Pas de liste, pas de guillemets, pas d'introduction.`;
    for (const model of models) {
      if (!/^[a-z0-9][a-z0-9.-]{2,60}$/.test(model)) continue;
      try {
        const response = await fetcher(`${API}${model}:generateContent`, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
          headers: {'x-goog-api-key': options.apiKey, 'Content-Type': 'application/json'},
          body: JSON.stringify({contents: [{role: 'user', parts: [{text: prompt}]}], generationConfig: {temperature: 0.2, maxOutputTokens: 300}}),
        });
        if (!response.ok) continue;
        const data: any = await response.json();
        const out = clean((data?.candidates?.[0]?.content?.parts || []).map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join(' '), 600);
        if (out) return out;
      } catch { /* modèle suivant */ }
    }
    return '';
  }

  return {understand, condense};
}

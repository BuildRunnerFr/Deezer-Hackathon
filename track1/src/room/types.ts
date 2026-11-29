// Contrat partagé du lot « collectif » (ticket #7) : la salle, le catalogue et le mix.
// Décision du 28 nov. : une seule machine, tour par tour. On se passe le Mac pour ajouter son son ;
// l'état de la salle (membres, sons) vit dans la page, le serveur ne fait que chercher et mixer.
// Ce fichier est la couture entre src/room/room.ts (routes HTTP), src/room/catalog.ts (catalogue Deezer),
// src/room/mix.ts (le mix), src/room/sources.ts (les sources de proximité) et public/room/ (la page).

/** Un titre Deezer, réduit à ce dont la salle a besoin. */
export type Track = {
  id: number;
  title: string;
  artist: {id: number; name: string};
  album: {id: number; title: string; cover: string}; // cover : URL de pochette (taille moyenne)
  preview: string; // extrait de 30 s (URL signée, expire au bout de 15 min environ)
  duration: number; // secondes
  stale?: true; // l'extrait gardé avait expiré : `preview` est vide, le lecteur du socle en redemande un par l'identifiant
};

/** Une personne autour de la machine. */
export type Member = {id: string; name: string; color: string};

/** Un titre de la playlist mixée, avec la phrase qui dit pourquoi il est là. */
export type PlaylistItem = {
  track: Track;
  reason: string; // ex. « Entre Inès et Sam : voisin de Daft Punk et de Fela Kuti »
  memberIds: string[]; // les membres dont il rejoint les goûts
  seed: boolean; // true si c'est un son ajouté par un membre
};

// ---- Routes HTTP de la salle (src/room/room.ts) ----
// GET  /room/                  la page (tour par tour, playlist, lecteur)
// GET  /room/api/search?q=...  → SearchResponse
// POST /room/api/pairs         {members, seeds} → PairsResponse : les paires dont le navigateur doit demander trackMix
// POST /room/api/mix           MixRequest → MixResponse (Content-Type: application/json obligatoire)
// GET  /room/api/words         → WordsResponse : les mots proposés en puces (testés d'avance avec CLAP)
// GET  /room/api/word?q=...    → WordResponse : un mot tapé (40 caractères au plus, une lettre au moins), compris
//                                tout de suite (dictionnaire, cache, sinon repli CLAP et traduction en arrière-plan) ;
//                                400 {error} seulement pour un texte vide, trop long ou sans lettre.
// POST /room/api/team-token    {access_token, expiresAt?} → {ok, expiresAt} : le jeton du compte de l'équipe, remis par
//                                une page connectée (/api/token du kit) ; le serveur appelle alors trackMix lui-même.
// GET  /room/api/team-token    → {connected, expiresAt} : sans jamais rendre le jeton.
// GET  /room/socle.js          le module de la page Soirée du socle (/socle/#/soiree), et les modules de la liste blanche
// GET  /room/brand/...         kit de marque en lecture seule

export type SearchResponse = {tracks: Track[]};

/** Un son ajouté : seulement son identifiant, le serveur relit le titre dans le catalogue. */
export type SeedRef = {trackId: number; memberId: string};

/** Une paire de membres voisins dans la boucle de la soirée, la clé de son trackMix, et s'il est déjà en cache. */
export type PairInfo = {key: string; seedIds: number[]; cached: boolean};
export type PairsResponse = {pairs: PairInfo[]};

/** Le trackMix d'une paire, demandé par le navigateur (lui seul a la session Deezer) : titres dans l'ordre de Deezer. */
export type PairMix = {key: string; trackIds: number[]};

/**
 * Un mot ajouté par un membre à la place (ou en plus) d'un son, par exemple « cuivres » (maquette 6, l'alchimie).
 * `word` : l'identifiant d'une puce de WordsResponse, ou le texte tapé (40 caractères au plus) déjà compris par
 * GET /room/api/word. Le serveur le relit dans son lexique (src/room/lexicon.ts) ; un mot inconnu est refusé (400).
 */
export type WordRef = {word: string; memberId: string};

/** Un mot compris : `id` (« cuivres », ou le texte tapé), `label` affiché (« Cuivres », « Coucher de soleil »). */
export type RoomWord = {id: string; label: string};
export type WordsResponse = {words: RoomWord[]};
/** `refined: false` : le mot passe par le repli, sa traduction est en route (un nouvel appel la trouvera). */
export type WordResponse = {word: RoomWord & {refined: boolean}};

/**
 * `words` : la playlist penche vers ce que décrivent ces mots. `removed` : titres retirés par la salle ;
 * ils ne reviennent pas, et leurs sosies (proches à l'écoute) reculent.
 */
export type MixRequest = {members: Member[]; seeds: SeedRef[]; deezerMix?: PairMix[]; words?: WordRef[]; removed?: number[]};

/**
 * Ce qui a fait les ponts : trackMix par paire (source principale), sinon le graphe de la carte (lot #6),
 * sinon les artistes similaires Deezer (les trois blocs, en secours sans réseau ni session).
 */
export type ProximitySource = 'deezer-mix' | 'map-graph' | 'deezer-related';

/**
 * `tuning` dit honnêtement ce qui a été pris en compte : `applied` est false quand l'écoute (CLAP) n'était pas
 * disponible, et alors les mots n'ont rien changé (les titres retirés restent quand même retirés).
 */
export type Tuning = {words: string[]; removed: number; applied: boolean};

export type MixResponse = MixResult & {source: ProximitySource; tuning?: Tuning};

export type ErrorResponse = {error: string}; // message court en français, affichable

// ---- Catalogue (src/room/catalog.ts l'implémente sur api.deezer.com, les tests en donnent un faux) ----

export type ArtistRef = {id: number; name: string};

export interface Catalog {
  search(query: string): Promise<Track[]>; // au plus 10 titres
  track(id: number): Promise<Track | null>;
  relatedArtists(artistId: number): Promise<ArtistRef[]>; // dans l'ordre de Deezer, le plus proche d'abord
  topTracks(artistId: number): Promise<Track[]>; // le titre phare d'abord
  /** La même source sur une voie lente : ses appels passent après ceux de la voie normale (préchauffage). */
  background?(): Catalog;
  artistRadio?(artistId: number): Promise<Track[]>; // la radio de l'artiste (pour un artiste sans similaires), facultatif
}

// ---- Mix (src/room/mix.ts) ----

/** Un son de départ et la personne qui l'a ajouté. */
export type Seed = {track: Track; memberId: string};

export type MixResult = {
  playlist: PlaylistItem[]; // dans l'ordre d'écoute : le trajet passe d'un goût à l'autre
  summary: string; // la phrase « pour plaire à tout le monde »
  route: number[]; // les artistIds dans l'ordre, pour map.showRoute()
};

export type MixFn = (seeds: Seed[], members: Member[], catalog: Catalog) => Promise<MixResult>;

// ---- Écoute (src/room/clap.ts) : embeddings audio CLAP, maquette 6 ----

/**
 * L'espace d'écoute : un vecteur par titre (calculé sur son extrait de 30 s) et un vecteur par mot, dans le même
 * espace (CLAP, laion/clap-htsat-unfused, open source). Les vecteurs sont gardés dans data/room/clap.json :
 * le jour de la démo, la salle les rejoue sans Python ni réseau.
 */
export interface AudioSpace {
  /** Les vecteurs des titres connus ou calculables ; un titre sans vecteur est absent de la Map. */
  tracks(tracks: Track[], opts?: {waitMs?: number}): Promise<Map<number, number[]>>; // waitMs : attente maximale de cet appel
  /** Le vecteur d'un mot compris (sa description anglaise `prompt`), ou null si l'écoute n'est pas disponible. */
  word(word: {id: string; prompt: string}): Promise<number[] | null>;
  /**
   * La proximité ordinaire d'un mot avec la musique : moyenne et écart type de son cosinus sur tous les titres déjà
   * écoutés (des genres très variés). Sert à dire qu'un titre est « vraiment » proche du mot, pas seulement le plus
   * proche du vivier. null tant que l'écoute connaît trop peu de titres.
   */
  wordPrior?(vector: number[]): {mean: number; sd: number} | null;
}

// ---- L'alchimie (maquette 6, décision de Nicolas du 28 nov. au soir) : le fond de #/soiree ----
// POST /room/api/alchemy  AlchemyRequest → AlchemyResponse (src/room/alchemy.ts)
// POST /room/api/alchemy/warm {trackId} → {ok} : préchauffe le vivier d'un son dès qu'il est choisi (avant le geste)
// Chaque pote glisse un son dans le creuset (ingrédient +), une case « − moins » retire un son, un champ « + un mot »
// fait pencher le mélange. Score de kickoff/maquettes/remotion/scripts/alchemy.mjs, sur les vecteurs CLAP :
// moyenne des cosinus avec les ingrédients − 0,7 × cosinus avec le retiré + μ × score z du mot. Un titre par artiste.

export type AlchemyRequest = {
  members: Member[];
  seeds: SeedRef[]; // les ingrédients « + », chacun avec le pote qui l'a glissé
  minus?: SeedRef[]; // les sons glissés dans « − moins »
  words?: WordRef[];
  deezerMix?: PairMix[]; // trackMix demandé par la page, si elle a la session (le serveur le demande lui-même s'il a le jeton)
  size?: number; // titres du mélange, 6 par défaut
  base?: Track[]; // la playlist enrichie (« Inviter des amis ») : ses titres ne reviennent pas, le mélange s'y insère
};

/** L'étiquette d'un titre du mélange : la part de chaque pote, ou le mot qui l'a fait monter (level 2 = « cuivres ++ »). */
export type AlchemyTag =
  | {kind: 'shares'; shares: {memberId: string; pct: number}[]}
  | {kind: 'word'; word: string; label: string; level: 1 | 2};

// after : avec une playlist de base, l'indice du titre de base après lequel ce titre s'insère (le plus proche à
// l'écoute) ; absent sans base ou sans écoute (la page répartit alors les titres).
export type AlchemyItem = {track: Track; tag: AlchemyTag; reason: string; after?: number};

export type AlchemyResponse = {
  items: AlchemyItem[];
  recipe: string; // « Daft Punk + Stevie Wonder − Moby + cuivres »
  summary: string; // la phrase « pour plaire à tout le monde »
  source: 'clap' | 'deezer-order'; // clap : classé à l'oreille ; deezer-order : vecteurs indisponibles, ordre du vivier
  tuning: Tuning;
};

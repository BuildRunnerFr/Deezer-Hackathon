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
// POST /room/api/mix           MixRequest → MixResponse (Content-Type: application/json obligatoire)
// GET  /room/brand/...         kit de marque en lecture seule

export type SearchResponse = {tracks: Track[]};

/** Un son ajouté : seulement son identifiant, le serveur relit le titre dans le catalogue. */
export type SeedRef = {trackId: number; memberId: string};

/**
 * `deezerMix` : les titres de `trackMix` (GraphQL), calculés par Deezer à partir des sons de la salle. La page les
 * demande avec la session Deezer du navigateur (le serveur de la salle n'a pas de jeton) et les passe en candidats :
 * Deezer propose, la carte ou les similaires expliquent. Absent sans connexion.
 */
export type MixRequest = {members: Member[]; seeds: SeedRef[]; deezerMix?: number[]};

/** La source de proximité qui a servi : le graphe des similaires Deezer, le graphe de la carte (lot #6), les embeddings (lot #14). */
export type ProximitySource = 'deezer-related' | 'map-graph' | 'embeddings';

export type MixResponse = MixResult & {source: ProximitySource; deezerMix: number}; // deezerMix : titres de trackMix gardés dans la playlist

export type ErrorResponse = {error: string}; // message court en français, affichable

// ---- Catalogue (src/room/catalog.ts l'implémente sur api.deezer.com, les tests en donnent un faux) ----

export type ArtistRef = {id: number; name: string};

export interface Catalog {
  search(query: string): Promise<Track[]>; // au plus 10 titres
  track(id: number): Promise<Track | null>;
  relatedArtists(artistId: number): Promise<ArtistRef[]>; // dans l'ordre de Deezer, le plus proche d'abord
  topTracks(artistId: number): Promise<Track[]>; // le titre phare d'abord
}

// ---- Mix (src/room/mix.ts) ----

/** Un son de départ et la personne qui l'a ajouté. */
export type Seed = {track: Track; memberId: string};

export type MixResult = {
  playlist: PlaylistItem[]; // dans l'ordre d'écoute : le trajet passe d'un goût à l'autre
  summary: string; // la phrase « pour plaire à tout le monde »
  route: number[]; // les artistIds dans l'ordre, pour map.showRoute()
};

/** Des candidats en plus du vivier, avec le titre à jouer pour leur artiste (ceux de trackMix). */
export type MixExtra = {tracks?: Track[]};

export type MixFn = (seeds: Seed[], members: Member[], catalog: Catalog, extra?: MixExtra) => Promise<MixResult>;

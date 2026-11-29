// La source principale des ponts de la soirée : trackMix de GraphQL, appelé par paire de membres.
// Un trackMix sur tous les sons à la fois penche vers un seul goût (testé le 28 nov. : Daft Punk, Fela Kuti et
// Nina Simone donnent un mix qui penche vers Fela). Par paire, chaque goût a son pont vers le suivant :
// sons d'Inès → ponts Inès-Sam → sons de Sam → ponts Sam-Léo → sons de Léo → ponts Léo-Inès.
// trackMix est appelé par le serveur avec le jeton de l'équipe (team.ts), ou par une page connectée ; le serveur
// garde chaque réponse sur disque, pour la rejouer sans réseau le jour de la démo.
import type {AudioSpace, Catalog, Member, MixResult, PlaylistItem, Seed, SeedRef, Track, Tuning} from './types.ts';
import type {Proximity} from './mix.ts';
import {de, listFr} from './mix.ts';
import {PAIR_CANDIDATES, WORD_MENTION_Z, buildListening, rerank, type Listening} from './tuning.ts';
import {askedSentence, bridgeClause, type WordDef} from './words.ts';

/** Une paire de membres voisins dans la boucle, et la clé qui identifie son trackMix (les sons des deux, triés). */
export type RoomPair = {a: string; b: string; key: string; seedIds: number[]};

export const PAIR_MIX_SIZE = 12; // titres visés dans la playlist, sons de départ compris
export const PAIR_MIN_BRIDGES = 2; // ponts par paire au minimum, même avec beaucoup de sons

/**
 * Les paires de la salle : les membres qui ont au moins un son, dans l'ordre de la salle, chacun avec le suivant,
 * et le dernier avec le premier dès trois membres (la playlist fait la boucle). Aucun membre seul : pas de paire.
 */
export function roomPairs(members: Member[], seeds: SeedRef[]): RoomPair[] {
  const present = members.filter((m) => seeds.some((s) => s.memberId === m.id));
  const idsOf = (id: string) => seeds.filter((s) => s.memberId === id).map((s) => s.trackId);
  const pair = (a: Member, b: Member): RoomPair => {
    const seedIds = [...new Set([...idsOf(a.id), ...idsOf(b.id)])].sort((x, y) => x - y);
    return {a: a.id, b: b.id, key: seedIds.join(','), seedIds};
  };
  const pairs: RoomPair[] = [];
  for (let i = 0; i + 1 < present.length; i++) pairs.push(pair(present[i], present[i + 1]));
  if (present.length >= 3) pairs.push(pair(present[present.length - 1], present[0]));
  return pairs;
}

/**
 * Le réglage de la salle (maquette 6) : les mots ajoutés, les titres retirés, et l'espace d'écoute (CLAP) qui permet
 * de reclasser les candidats. Sans espace, ou sans vecteurs, les retirés sont quand même écartés.
 */
export type PairTuning = {space?: AudioSpace; words: TunedWord[]; removed: number[]; wordWeight?: number};

/** Un mot de la salle déjà compris par le lexique (lexicon.ts), et la personne qui l'a mis. */
export type TunedWord = {def: WordDef; memberId: string};

export type TunedMix = MixResult & {tuning?: Tuning};

/**
 * Compose la playlist par paires. `mixes` : pour chaque clé de paire, les titres de son trackMix dans l'ordre de Deezer.
 * Renvoie null si une paire n'a pas de trackMix (la salle repasse alors à la carte ou aux similaires).
 * `prox`, s'il est donné (graphe de la carte), range les ponts d'une paire du côté du premier membre vers le second.
 * `tune`, s'il porte des mots ou des retraits, met en concurrence les 20 premiers titres du trackMix de chaque paire
 * et les reclasse à l'écoute (tuning.ts) ; la réponse dit alors dans `tuning` si l'écoute a vraiment servi.
 */
export async function composePairMix(
  seeds: Seed[], members: Member[], mixes: Map<string, number[]>, catalog: Catalog, prox?: Proximity, tune?: PairTuning,
): Promise<TunedMix | null> {
  const refs = seeds.map((s) => ({trackId: s.track.id, memberId: s.memberId}));
  const pairs = roomPairs(members, refs);
  if (!pairs.length || pairs.some((p) => !mixes.get(p.key)?.length)) return null;

  const memberOf = (id: string) => members.find((m) => m.id === id)!;
  const seedsOf = (id: string) => seeds.filter((s) => s.memberId === id);
  const seedIds = new Set(seeds.map((s) => s.track.id));
  const usedArtists = new Set(seeds.map((s) => s.track.artist.id));
  const perPair = Math.max(PAIR_MIN_BRIDGES, Math.floor((PAIR_MIX_SIZE - seeds.length) / pairs.length));

  const removed = new Set(tune?.removed ?? []);
  const defs = new Map((tune?.words ?? []).map((w) => [w.def.id, w.def]));
  const wordIds = [...defs.keys()];
  const tuned = Boolean(tune && (wordIds.length || removed.size));

  // Les candidats de chaque paire : les premiers titres de son trackMix, ni son de départ ni titre retiré.
  const candidates: Track[][] = [];
  for (const p of pairs) {
    const ids = mixes.get(p.key)!.filter((id) => !seedIds.has(id) && !removed.has(id)).slice(0, Math.max(PAIR_CANDIDATES, perPair * 3));
    const tracks = await Promise.all(ids.map((id) => catalog.track(id).catch(() => null)));
    candidates.push(tracks.filter((t): t is Track => t !== null && !removed.has(t.id)));
  }

  // L'écoute ne sert que si tout ce que la salle a demandé passe par elle : des candidats avec vecteur, chaque mot,
  // et au moins un titre retiré. Sinon `applied` est false et les ponts restent dans l'ordre de Deezer (moins les
  // retirés) : aucune phrase ne peut alors prétendre un mot qui n'a rien changé.
  const listening = tuned && tune?.space ? await listen(tune.space, seeds, candidates.flat(), [...removed], [...defs.values()], catalog) : null;
  const applied = Boolean(listening && candidates.flat().some((t) => listening.vector(t.id))
    && wordIds.every((w) => listening.words.includes(w))
    && (!removed.size || [...removed].some((id) => listening.vector(id))));
  const ctxWords = applied ? listening!.words : [];

  // Les ponts de chaque paire : dans l'ordre de Deezer, ou reclassés à l'écoute ; un par artiste, aucun artiste déjà pris.
  const bridges: Track[][] = [];
  pairs.forEach((p, i) => {
    const ordered = applied ? rerank(candidates[i], listening!, {seedIds: p.seedIds, removedIds: [...removed], words: ctxWords, wordWeight: tune?.wordWeight}) : candidates[i];
    const chosen: Track[] = [];
    for (const t of ordered) {
      if (chosen.length >= perPair || usedArtists.has(t.artist.id)) continue;
      usedArtists.add(t.artist.id);
      chosen.push(t);
    }
    bridges.push(prox ? leanOrder(chosen, seedsOf(p.a), seedsOf(p.b), prox) : chosen);
  });

  // Qui a demandé quel mot, pour le dire dans les phrases (seulement les mots dont le vecteur a servi).
  const askers = (w: string) => [...new Set((tune?.words ?? []).filter((x) => x.def.id === w).map((x) => x.memberId))].map((id) => members.find((m) => m.id === id)?.name).filter((n): n is string => Boolean(n));
  const wordClause = (t: Track): string => {
    let best: {w: string; z: number} | null = null;
    for (const w of ctxWords) {
      const z = listening!.wordZ(w, t.id);
      if (z !== undefined && z > WORD_MENTION_Z && (!best || z > best.z)) best = {w, z};
    }
    if (!best) return '';
    return bridgeClause(defs.get(best.w)!, askers(best.w));
  };

  const titles = (id: string) => listFr(seedsOf(id).slice(0, 2).map((s) => `« ${s.track.title} »`));
  const playlist: PlaylistItem[] = [];
  pairs.forEach((p, i) => {
    if (i === 0 || pairs.length === 1) for (const s of seedsOf(p.a)) playlist.push(seedItem(s, memberOf));
    const [a, b] = [memberOf(p.a), memberOf(p.b)];
    for (const t of bridges[i]) {
      playlist.push({track: t, seed: false, memberIds: [a.id, b.id], reason: `Pont entre ${a.name} et ${b.name} : choisi par Deezer à partir de ${titles(a.id)} et ${titles(b.id)}${wordClause(t)}`});
    }
    // Le second membre de la paire joue ses sons, sauf s'il ferme la boucle (ses sons ouvrent déjà la playlist).
    if (!(pairs.length >= 3 && i === pairs.length - 1)) for (const s of seedsOf(p.b)) playlist.push(seedItem(s, memberOf));
  });

  const bridgeCount = playlist.filter((x) => !x.seed).length;
  const n = playlist.length;
  const summary = pairs.length === 1
    ? `${n} titres pour plaire à tout le monde : ${bridgeCount} titres de pont calculés par Deezer entre les sons ${de(memberOf(pairs[0].a).name)} et ${de(memberOf(pairs[0].b).name)}.`
    : `${n} titres pour plaire à tout le monde : la playlist passe par le son de chacun, avec des titres de pont calculés par Deezer entre chaque paire de voisins.`;
  // « Bia a demandé des cuivres : la playlist penche vers eux. » seulement si le vecteur du mot a servi.
  const asked = ctxWords.map((w) => {
    const names = askers(w);
    return names.length ? ` ${askedSentence(defs.get(w)!, names)}` : '';
  }).join('');
  const result: TunedMix = {playlist, summary: summary + asked, route: playlist.map((x) => x.track.artist.id)};
  if (tune && (tune.words.length || removed.size)) result.tuning = {words: wordIds, removed: removed.size, applied};
  return result;
}

/** Les vecteurs du vivier (sons, candidats de toutes les paires, titres retirés) et des mots, prêts à comparer. */
async function listen(space: AudioSpace, seeds: Seed[], candidates: Track[], removed: number[], words: WordDef[], catalog: Catalog): Promise<Listening> {
  const removedTracks = (await Promise.all(removed.map((id) => catalog.track(id).catch(() => null)))).filter((t): t is Track => t !== null);
  const vectors = await space.tracks([...seeds.map((s) => s.track), ...candidates, ...removedTracks]).catch(() => new Map<number, number[]>());
  const wordVectors = new Map<string, number[]>();
  for (const w of words) {
    const v = await space.word(w).catch(() => null);
    if (v) wordVectors.set(w.id, v);
  }
  return buildListening(vectors, wordVectors);
}

function seedItem(s: Seed, memberOf: (id: string) => Member): PlaylistItem {
  return {track: s.track, seed: true, memberIds: [s.memberId], reason: `Ajouté par ${memberOf(s.memberId).name}`};
}

/** Range les ponts du plus proche des sons de A au plus proche des sons de B, d'après la proximité (la carte). */
function leanOrder(tracks: Track[], fromA: Seed[], fromB: Seed[], prox: Proximity): Track[] {
  const near = (t: Track, side: Seed[]) => Math.max(0, ...side.map((s) => prox.link(t.artist, s.track.artist)?.score ?? 0));
  return [...tracks].sort((x, y) => (near(y, fromA) - near(y, fromB)) - (near(x, fromA) - near(x, fromB)));
}

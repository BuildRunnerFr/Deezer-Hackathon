// La source principale des ponts de la soirée : trackMix de GraphQL, appelé par paire de membres.
// Un trackMix sur tous les sons à la fois penche vers un seul goût (testé le 28 nov. : Daft Punk, Fela Kuti et
// Nina Simone donnent un mix qui penche vers Fela). Par paire, chaque goût a son pont vers le suivant :
// sons d'Inès → ponts Inès-Sam → sons de Sam → ponts Sam-Léo → sons de Léo → ponts Léo-Inès.
// Le navigateur appelle trackMix (lui seul a la session Deezer) ; le serveur garde chaque réponse sur disque,
// pour la rejouer sans réseau le jour de la démo.
import type {Catalog, Member, MixResult, PlaylistItem, Seed, SeedRef, Track} from './types.ts';
import type {Proximity} from './mix.ts';
import {de, listFr} from './mix.ts';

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
 * Compose la playlist par paires. `mixes` : pour chaque clé de paire, les titres de son trackMix dans l'ordre de Deezer.
 * Renvoie null si une paire n'a pas de trackMix (la salle repasse alors à la carte ou aux similaires).
 * `prox`, s'il est donné (graphe de la carte), range les ponts d'une paire du côté du premier membre vers le second.
 */
export async function composePairMix(
  seeds: Seed[], members: Member[], mixes: Map<string, number[]>, catalog: Catalog, prox?: Proximity,
): Promise<MixResult | null> {
  const refs = seeds.map((s) => ({trackId: s.track.id, memberId: s.memberId}));
  const pairs = roomPairs(members, refs);
  if (!pairs.length || pairs.some((p) => !mixes.get(p.key)?.length)) return null;

  const memberOf = (id: string) => members.find((m) => m.id === id)!;
  const seedsOf = (id: string) => seeds.filter((s) => s.memberId === id);
  const seedIds = new Set(seeds.map((s) => s.track.id));
  const usedArtists = new Set(seeds.map((s) => s.track.artist.id));
  const perPair = Math.max(PAIR_MIN_BRIDGES, Math.floor((PAIR_MIX_SIZE - seeds.length) / pairs.length));

  // Les ponts de chaque paire : les premiers titres de son trackMix, un par artiste, ni son de départ ni artiste déjà pris.
  const bridges: Track[][] = [];
  for (const p of pairs) {
    const ids = mixes.get(p.key)!.filter((id) => !seedIds.has(id)).slice(0, perPair * 3);
    const tracks = await Promise.all(ids.map((id) => catalog.track(id).catch(() => null)));
    const chosen: Track[] = [];
    for (const t of tracks) {
      if (!t || chosen.length >= perPair || usedArtists.has(t.artist.id)) continue;
      usedArtists.add(t.artist.id);
      chosen.push(t);
    }
    bridges.push(prox ? leanOrder(chosen, seedsOf(p.a), seedsOf(p.b), prox) : chosen);
  }

  const titles = (id: string) => listFr(seedsOf(id).slice(0, 2).map((s) => `« ${s.track.title} »`));
  const playlist: PlaylistItem[] = [];
  pairs.forEach((p, i) => {
    if (i === 0 || pairs.length === 1) for (const s of seedsOf(p.a)) playlist.push(seedItem(s, memberOf));
    const [a, b] = [memberOf(p.a), memberOf(p.b)];
    for (const t of bridges[i]) {
      playlist.push({track: t, seed: false, memberIds: [a.id, b.id], reason: `Pont entre ${a.name} et ${b.name} : choisi par Deezer à partir de ${titles(a.id)} et ${titles(b.id)}`});
    }
    // Le second membre de la paire joue ses sons, sauf s'il ferme la boucle (ses sons ouvrent déjà la playlist).
    if (!(pairs.length >= 3 && i === pairs.length - 1)) for (const s of seedsOf(p.b)) playlist.push(seedItem(s, memberOf));
  });

  const bridgeCount = playlist.filter((x) => !x.seed).length;
  const n = playlist.length;
  const summary = pairs.length === 1
    ? `${n} titres pour plaire à tout le monde : ${bridgeCount} titres de pont calculés par Deezer entre les sons ${de(memberOf(pairs[0].a).name)} et ${de(memberOf(pairs[0].b).name)}.`
    : `${n} titres pour plaire à tout le monde : la playlist passe par le son de chacun, avec des titres de pont calculés par Deezer entre chaque paire de voisins.`;
  return {playlist, summary, route: playlist.map((x) => x.track.artist.id)};
}

function seedItem(s: Seed, memberOf: (id: string) => Member): PlaylistItem {
  return {track: s.track, seed: true, memberIds: [s.memberId], reason: `Ajouté par ${memberOf(s.memberId).name}`};
}

/** Range les ponts du plus proche des sons de A au plus proche des sons de B, d'après la proximité (la carte). */
function leanOrder(tracks: Track[], fromA: Seed[], fromB: Seed[], prox: Proximity): Track[] {
  const near = (t: Track, side: Seed[]) => Math.max(0, ...side.map((s) => prox.link(t.artist, s.track.artist)?.score ?? 0));
  return [...tracks].sort((x, y) => (near(y, fromA) - near(y, fromB)) - (near(x, fromA) - near(x, fromB)));
}

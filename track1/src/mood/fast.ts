// La sélection en temps compté. Chercher les titres chez Deezer créneau après créneau est trop lent à froid. Ici :
//   1. un brouillon sans réseau désigne le meilleur titre de chaque créneau ;
//   2. ces titres sont cherchés tous en même temps, puis leur BPM, jusqu'à l'échéance (un BPM peut manquer) ;
//   3. la playlist est choisie parmi les titres dont on a la fiche (ceux-ci et ceux gardés des appels précédents).
import {select, proposableSongs, BPM_SLACK, type Selection, type Resolved} from './selector.ts';
import type {Resolver} from './deezer.ts';
import type {Library, Song} from './library.ts';
import type {Trajectory} from './trajectory.ts';

// Un peu plus court que la moyenne : le brouillon prévoit quelques créneaux de plus que nécessaire.
const DRAFT_SECONDS = 195;

// until en fonction : l'échéance est fixée après le brouillon, un calcul qui ne doit pas manger le temps donné à Deezer.
export type FastOptions = {resolver: Resolver; seeds?: string[]; until: number | (() => number); onFound?: (song: Song, found: Resolved) => void};

/** Le premier choix de chaque créneau, et ses remplaçants. */
export async function draft(t: Trajectory, lib: Library, seeds: string[] = []): Promise<{first: Song[]; spare: Song[][]}> {
  const calls: Song[] = [];
  const {tracks} = await select(t, lib, {seeds, resolve: async song => {
    calls.push(song);
    return {id: calls.length, title: song.title, artist: {id: 0, name: song.artist}, album: {id: 0, title: '', md5: ''}, preview: '', duration: DRAFT_SECONDS, bpm: 0};
  }});
  // select demande les candidats par lots : le premier lot qui suit un choix appartient au créneau suivant.
  const starts = tracks.map(track => track.id - 1);
  return {first: starts.map(i => calls[i]), spare: starts.map((i, k) => calls.slice(i + 1, starts[k + 1] ?? calls.length))};
}

export async function selectFast(t: Trajectory, lib: Library, opts: FastOptions): Promise<Selection> {
  const {resolver, seeds} = opts;
  const {first, spare} = await draft(t, lib, seeds);
  const until = typeof opts.until === 'function' ? opts.until() : opts.until;
  const fetch = async (song: Song, bpm: boolean) => {
    const found = await resolver(song, {until, bpm}).catch(() => null);
    if (found) opts.onFound?.(song, found);
    return found;
  };
  // Tous les titres d'abord (sans eux, pas de playlist), les remplaçants des introuvables ensuite, les BPM en dernier.
  const found = await Promise.all(first.map(song => fetch(song, false)));
  const missing = found.flatMap((f, i) => (f ? [] : spare[i].slice(0, 1)));
  if (missing.length) await Promise.all(missing.map(song => fetch(song, false)));
  await Promise.all([...first.filter((_, i) => found[i]), ...missing].map(song => fetch(song, true)));

  const pick = (stale: boolean) => {
    const only = proposableSongs(lib).filter(s => resolver.peek(s, stale));
    return select(t, lib, {seeds, only, slack: BPM_SLACK, resolve: async song => {
      const f = resolver.peek(song, stale);
      if (f) opts.onFound?.(song, f);
      return f;
    }});
  };
  let selection = await pick(false);
  // Sans réseau, les extraits gardés ont pu expirer : une playlist complète vaut mieux qu'une playlist tronquée.
  if (selection.duration_s < t.duration_min * 60 * 0.8) selection = await pick(true);
  completeTempo(selection, proposableSongs(lib), resolver);
  return selection;
}

const BACKGROUND_MS = 6000;

/** Après la réponse, sans la retarder : les BPM qui manquent sont lus et gardés pour les demandes suivantes. */
function completeTempo(selection: Selection, songs: Song[], resolver: Resolver) {
  const unknown = new Set(selection.tracks.filter(track => !track.bpm).map(track => track.id));
  if (!unknown.size) return;
  const until = Date.now() + BACKGROUND_MS;
  for (const song of songs) {
    const kept = resolver.peek(song, true);
    if (kept && unknown.has(kept.id)) void resolver(song, {until}).catch(() => null);
  }
}

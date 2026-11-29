// Le sélecteur : un point visé par créneau, le titre le plus proche de ce point. Déterministe : à trajectoire, bibliothèque
// et réponses Deezer égales, la playlist est la même. Règles : jamais deux fois le même artiste ni la même œuvre ; entre
// deux titres au BPM connu, pas plus de 10 % d'écart (un tempo double ou moitié compte comme le même).
import {targetAt, type Target, type Trajectory, type Mood, type Style, type Lang} from './trajectory.ts';
import {nameKey, normalize, type Library, type Song} from './library.ts';

/** La fiche Deezer d'un titre de la bibliothèque. bpm : 0 quand Deezer ne le connaît pas. */
export type Resolved = {
  id: number; title: string; artist: {id: number; name: string}; album: {id: number; title: string; md5: string};
  preview: string; duration: number; bpm: number;
};
export type Resolve = (song: Song) => Promise<Resolved | null>;

export type Picked = Resolved & {mood: {v: number; a: number}; target: {v: number; a: number}; at: number};
export type Selection = {tracks: Picked[]; bpmJumps: number; duration_s: number};

export const BPM_TOLERANCE = 0.10;
const AVERAGE_SECONDS = 205;
const MAX_TRACKS = 60;
const SHORTLIST = 24; // candidats essayés au plus par créneau
const LOOKUP = 3;     // demandés à Deezer en même temps

/** Écart de tempo entre deux BPM connus, ramené dans la même octave ; null si l'un des deux est inconnu. */
export function bpmJump(previous: number, next: number): number | null {
  if (!(previous > 0) || !(next > 0)) return null;
  let r = next / previous;
  while (r > Math.SQRT2) r /= 2;
  while (r < 1 / Math.SQRT2) r *= 2;
  return Math.abs(r - 1);
}

const dot = (x: Float32Array, y: Float32Array) => {let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * y[i]; return s;};

/** Le goût de départ : la moyenne des vecteurs des artistes demandés (ou aimés) présents dans la bibliothèque. */
export function tasteVector(lib: Library, artists: string[]): {vector: Float32Array | null; matched: string[]} {
  const matched: string[] = [];
  let sum: number[] | null = null;
  for (const name of artists) {
    const songs = (lib.byArtist.get(nameKey(name)) || []).filter(s => s.emb);
    if (!songs.length) continue;
    matched.push(songs[0].artist);
    // Chaque artiste pèse autant, quel que soit son nombre de titres.
    const mean = normalize(songs.reduce((acc, s) => acc.map((x, i) => x + s.emb![i]), new Array(songs[0].emb!.length).fill(0)));
    if (mean) sum = sum ? sum.map((x, i) => x + mean[i]) : [...mean];
  }
  return {vector: sum ? normalize(sum) : null, matched};
}

// Jamais proposés, surtout à quelqu'un qui se dit triste : les titres qui parlent de suicide ou de se faire du mal.
const SENSITIVE = /\b(suicid\w*|kill (yourself|myself|me|urself)|(let me|wanna|want to|ready to|time to) die|don t cut|stop cutting|cutting myself|end my life|self ?harm|cut my wrists?|hang myself|me tuer|te tuer|mourir seul|envie de (mourir|crever))\b/;
export const isSensitive = (title: string) => SENSITIVE.test(nameKey(title));

// Le style demandé pèse plus lourd que le goût de l'auditeur : « de la samba » doit donner de la samba.
export const STYLE_WEIGHT = 0.7;
// Une autre langue que la préférée, ou une langue qu'on n'a pas pu deviner (instrumentaux, extraits de paroles absents).
export const LANG_PENALTY = {other: 0.3, unknown: 0.08};

// En dessous de cette proximité, un titre n'est pas du style (mesuré : les titres sans rapport restent sous 0,45, ceux
// du style dépassent 0,8). Il ne bouche alors jamais un trou : mieux vaut une playlist courte que le mauvais style.
export const MIN_FIT = 0.5;

/** Les vecteurs dont un titre doit être proche (au moins un) à ce créneau ; vide quand aucun style n'y domine. */
export function requiredStyles(parts: {vector: Float32Array | null; weight: number}[]): Float32Array[] {
  const heavy = parts.filter((x): x is {vector: Float32Array; weight: number} => Boolean(x.vector) && x.weight > 0.35);
  return heavy.reduce((sum, x) => sum + x.weight, 0) >= 0.65 ? heavy.map(x => x.vector) : [];
}

export type CostContext = {
  previous?: Float32Array | null; taste?: Float32Array | null;
  style?: Float32Array | null; styled?: number; // le vecteur de style de ce créneau, et sa part (0 à 1)
  langs?: {langue: Lang; weight: number}[];     // les langues préférées de ce créneau
};

/** Le vecteur de style d'un créneau : on glisse du style de départ vers celui d'arrivée dans l'espace des écoutes. */
export function blendStyles(parts: {vector: Float32Array | null; weight: number}[]): Float32Array | null {
  let sum: number[] | null = null;
  for (const {vector, weight} of parts) {
    if (!vector) continue;
    sum = sum ? sum.map((x, i) => x + weight * vector[i]) : Array.from(vector, x => weight * x);
  }
  return sum ? normalize(sum) : null;
}

/** Les langues préférées à ce créneau : celle de chaque style, sinon la langue demandée pour toute la playlist. */
export function slotLangs(target: Target, langue?: Lang): {langue: Lang; weight: number}[] {
  const out: {langue: Lang; weight: number}[] = [];
  let free = 1;
  for (const {style, weight} of target.styles ?? []) if (style.langue) {out.push({langue: style.langue, weight}); free -= weight;}
  if (langue && free > 0.001) out.push({langue, weight: free});
  return out;
}

/** Tout ce que cost() peut retirer à la distance à l'arc ; ses autres termes ne font qu'ajouter. */
export const maxBonus = (target: Target) => 0.12 * Object.values(target.moods).reduce((sum, w) => sum + w, 0) + 0.09 + 0.04;

/** Plus le coût est bas, mieux le titre convient au créneau. */
export function cost(song: Song, target: Target, ctx: CostContext = {}): number {
  let c = (song.v - target.v) ** 2 + (song.a - target.a) ** 2;
  // L'humeur nommée : « motivant » préfère un titre rangé dans des playlists de motivation ou de sport à un titre de fête.
  for (const [mood, weight] of Object.entries(target.moods) as [Mood, number][]) {
    const share = (song.tags[mood] ?? 0) + (mood === 'motivation' ? (song.tags.sport ?? 0) * 0.6 : 0);
    c -= 0.12 * weight * Math.min(1, share);
  }
  // Le fil : rester près du titre d'avant (même univers d'écoute), et du goût demandé quand il y en a un.
  // Un style demandé prend la place du goût et desserre le fil, qui sinon retiendrait la playlist dans le premier style.
  const styled = ctx.style ? ctx.styled ?? 1 : 0;
  if (song.emb) {
    if (ctx.previous) c += 0.14 * (1 - 0.7 * styled) * (1 - dot(song.emb, ctx.previous));
    if (ctx.taste) c += 0.22 * (1 - styled) * (1 - dot(song.emb, ctx.taste));
    if (ctx.style) c += STYLE_WEIGHT * styled * (1 - dot(song.emb, ctx.style));
  } else if (ctx.previous || ctx.taste || ctx.style) c += 0.16 + 0.3 * styled;
  c -= 0.09 * Math.min(1, Math.log10(1 + song.popularity) / 6); // des titres qu'on connaît
  c -= 0.04 * Math.min(1, song.n / 60);                          // des notes tirées de beaucoup de playlists
  let preferred = 0;
  for (const {langue, weight} of ctx.langs ?? []) {
    preferred += weight;
    if (song.lang !== langue) c += weight * (song.lang ? LANG_PENALTY.other : LANG_PENALTY.unknown);
  }
  // Sans langue ni style demandés, le public est francophone : français et anglais d'abord.
  if (!['fr', 'en', ''].includes(song.lang) && !ctx.taste) c += 0.07 * Math.max(0, 1 - Math.max(preferred, styled));
  return c;
}

export type SelectOptions = {
  resolve: Resolve; seeds?: string[]; deadlineMs?: number; now?: () => number;
  only?: Song[];  // ne choisir que parmi ces titres (le goût reste calculé sur toute la bibliothèque)
  slack?: number; // pour adoucir le tempo, jamais un titre dont le coût dépasse de plus que ça le meilleur disponible
};

export const BPM_SLACK = 0.12;

// Les titres proposables d'une bibliothèque, calculés une fois : passer 50 000 titres à l'expression régulière prend du temps.
const proposable = new WeakMap<Library, Song[]>();
export function proposableSongs(lib: Library): Song[] {
  let songs = proposable.get(lib);
  if (!songs) proposable.set(lib, (songs = lib.songs.filter(s => !isSensitive(s.title))));
  return songs;
}

/** Les `size` titres au coût le plus bas, dans l'ordre, en un seul passage (un tri complet à chaque créneau est trop lent). */
function cheapest(songs: Song[], skip: (s: Song) => boolean, floorOf: (s: Song) => number, price: (s: Song) => number, size: number): {s: Song; c: number}[] {
  const best: {s: Song; c: number}[] = [];
  const before = (c: number, s: Song, other: {s: Song; c: number}) => c < other.c || (c === other.c && s.songId < other.s.songId);
  for (const s of songs) {
    // floorOf : un minorant du coût, presque gratuit ; trop haut, inutile de calculer le reste.
    if (skip(s) || (best.length === size && floorOf(s) > best[size - 1].c)) continue;
    const c = price(s);
    if (best.length === size && !before(c, s, best[size - 1])) continue;
    let i = best.length;
    while (i > 0 && before(c, s, best[i - 1])) i--;
    best.splice(i, 0, {s, c});
    if (best.length > size) best.pop();
  }
  return best;
}

export async function select(t: Trajectory, lib: Library, opts: SelectOptions): Promise<Selection> {
  const now = opts.now ?? Date.now;
  const deadline = now() + (opts.deadlineMs ?? 25_000);
  const total = t.duration_min * 60;
  const {langue, artistes, sans_artistes} = t.contraintes;
  const banned = new Set(sans_artistes.map(nameKey));
  const taste = tasteVector(lib, [...artistes, ...(opts.seeds ?? [])]).vector;
  const pool = (opts.only ? opts.only.filter(s => !isSensitive(s.title)) : proposableSongs(lib)).filter(s => !banned.has(s.artistKey));
  const vectors = new Map<Style, Float32Array | null>();
  for (const point of [t.start, ...t.via, t.end]) if (point.style) vectors.set(point.style, tasteVector(lib, point.style.artistes).vector);
  const usedArtists = new Set<string>(), usedTitles = new Set<string>(), usedIds = new Set<number>(), dead = new Set<string>();
  const tracks: Picked[] = [];
  let elapsed = 0, previous: Float32Array | null = null, tempo = 0, bpmJumps = 0;

  while (tracks.length < MAX_TRACKS && elapsed < total - AVERAGE_SECONDS / 2) {
    const p = Math.min(1, elapsed / Math.max(1, total - AVERAGE_SECONDS));
    const target = targetAt(t, p);
    const parts = (target.styles ?? []).map(s => ({vector: vectors.get(s.style) ?? null, weight: s.weight}));
    const style = blendStyles(parts);
    const styled = Math.min(1, parts.reduce((sum, x) => sum + (x.vector ? x.weight : 0), 0));
    const ctx: CostContext = {previous, taste, style, styled, langs: slotLangs(target, langue)};
    const needed = requiredStyles(parts);
    const offStyle = (s: Song) => needed.length > 0 && !needed.some(v => s.emb && dot(s.emb, v) >= MIN_FIT);
    const bonus = maxBonus(target);
    const ranked = cheapest(pool, s => usedArtists.has(s.artistKey) || usedTitles.has(s.titleKey) || dead.has(s.songId) || offStyle(s),
      s => (s.v - target.v) ** 2 + (s.a - target.a) ** 2 - bonus, s => cost(s, target, ctx), SHORTLIST);
    const shortlist = ranked.map(x => x.s);
    const costs = new Map(ranked.map(x => [x.s.songId, x.c]));
    const slack = opts.slack ?? Infinity;
    if (!shortlist.length) break;

    let chosen: {song: Song; found: Resolved} | null = null;
    let closest: {song: Song; found: Resolved; jump: number} | null = null;
    const late = now() > deadline; // trop long : on prend le premier titre trouvé, sans chercher mieux
    let floor = Infinity, tooFar = false; // coût du meilleur titre disponible, et la limite au-delà de laquelle on ne cherche plus
    for (let i = 0; i < shortlist.length && !chosen && !tooFar; i += LOOKUP) {
      const batch = shortlist.slice(i, i + LOOKUP);
      const found = await Promise.all(batch.map(s => opts.resolve(s).catch(() => null)));
      for (let k = 0; k < batch.length && !chosen; k++) {
        const f = found[k];
        if (!f || usedIds.has(f.id) || banned.has(nameKey(f.artist.name))) {dead.add(batch[k].songId); continue;}
        const price = costs.get(batch[k].songId)!;
        if (price > floor + slack) {tooFar = true; break;}
        floor = Math.min(floor, price);
        const jump = bpmJump(tempo, f.bpm);
        if (jump === null || jump <= BPM_TOLERANCE || late) chosen = {song: batch[k], found: f};
        else if (!closest || jump < closest.jump) closest = {song: batch[k], found: f, jump};
      }
      if (now() > deadline && closest) break;
    }
    if (!chosen && closest) chosen = closest;
    if (!chosen) {
      if (shortlist.every(s => dead.has(s.songId)) && now() > deadline) break; // Deezer ne répond plus
      if (shortlist.every(s => dead.has(s.songId)) && !tracks.length && dead.size >= SHORTLIST * 2) break;
      continue;
    }
    const {song, found} = chosen;
    const jump = bpmJump(tempo, found.bpm);
    if (jump !== null && jump > BPM_TOLERANCE) bpmJumps++;
    if (found.bpm > 0) tempo = found.bpm;
    usedArtists.add(song.artistKey); usedArtists.add(nameKey(found.artist.name)); usedTitles.add(song.titleKey); usedIds.add(found.id);
    previous = song.emb ?? previous;
    tracks.push({...found, mood: {v: song.v, a: song.a}, target: {v: Math.round(target.v * 1000) / 1000, a: Math.round(target.a * 1000) / 1000}, at: elapsed});
    elapsed += found.duration || AVERAGE_SECONDS;
  }
  return {tracks, bpmJumps, duration_s: elapsed};
}

// Un nom mal transcrit (« mac menor », « mais que menor ») rapproché d'un artiste ou d'un titre, dans cet ordre de
// priorité : ce qui joue, le parcours de démo, les artistes de la galaxie. « sure » : on l'applique ; sinon l'agent
// demande « Tu veux dire … ? ». Le plus connu ne départage que deux correspondances de même note.
import type {Graph} from './graph.ts';
import {ARRIVAL_TRACK, type TrackInfo} from './tracks.ts';
import {normalize} from './zones.ts';

export type NameSource = 'playing' | 'demo' | 'galaxy';
export type NameMatch = {name: string; source: NameSource; sure: boolean; score: number; artistId?: number; track?: TrackInfo};

// Les façons dont « MC » est transcrit en français.
const MC = /\b(?:mac|mc|m c|mais que|mes que|meque|emcee|emci|em ci|aime ce|aime ci)\b/g;
const spoken = (s: string) => normalize(s).replace(MC, 'mc');
// Clé « à l'oreille » : sons voisins écrits pareil, lettres doublées et espaces retirés.
const sound = (s: string) => s.replace(/ph/g, 'f').replace(/qu|ck|q/g, 'k').replace(/c(?!h)/g, 'k').replace(/y/g, 'i').replace(/(?<!c)h/g, '').replace(/\s/g, '').replace(/(.)\1+/g, '$1');

function distance(a: string, b: string): number {
  let row = Array.from({length: b.length + 1}, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// De 0 à 1. Un nom se dit aussi sans son suffixe court (« MC Menor » pour « MC Menor JP »).
export function similarity(said: string, name: string): number {
  const q = spoken(said), full = spoken(name);
  if (!q || !full) return 0;
  const short = full.replace(/ [a-z0-9]{1,2}$/, '');
  return Math.max(...[...new Set([full, short])].map((n) => {
    if (q.replace(/\s/g, '') === n.replace(/\s/g, '')) return 1;
    const a = sound(q), b = sound(n);
    if (Math.min(a.length, b.length) < 4) return 0; // trop court pour deviner
    return a === b ? 0.95 : 1 - distance(a, b) / Math.max(a.length, b.length);
  }));
}

const LIMITS: Record<NameSource, {sure: number; doubt: number}> = {
  playing: {sure: 0.9, doubt: 0.65}, demo: {sure: 0.9, doubt: 0.65}, galaxy: {sure: 0.93, doubt: 0.78},
};
const RANK: Record<NameSource, number> = {playing: 2, demo: 1, galaxy: 0};

export function matchName(said: string, graph: Graph, playing?: {artist?: string; title?: string}): NameMatch | null {
  const found: (NameMatch & {fans: number})[] = [];
  const add = (target: string, source: NameSource, extra: {name: string; artistId?: number; track?: TrackInfo; fans?: number}) => {
    const score = similarity(said, target);
    if (score >= LIMITS[source].doubt) found.push({fans: 0, ...extra, source, score, sure: score >= LIMITS[source].sure});
  };
  // Pour ce qui joue, la page a déjà le titre complet : seul le nom (artiste ou titre) est rendu.
  if (playing?.artist) add(playing.artist, 'playing', {name: playing.artist});
  if (playing?.title) add(playing.title, 'playing', {name: playing.title});
  add(ARRIVAL_TRACK.artist, 'demo', {name: ARRIVAL_TRACK.artist, track: ARRIVAL_TRACK});
  add(ARRIVAL_TRACK.title, 'demo', {name: ARRIVAL_TRACK.title, track: ARRIVAL_TRACK});
  for (const n of graph.nodes) if (n.tid) add(n.n, 'galaxy', {name: n.n, artistId: n.id, fans: n.f});
  const best = found.sort((a, b) => Number(b.sure) - Number(a.sure) || b.score - a.score || RANK[b.source] - RANK[a.source] || b.fans - a.fans)[0];
  if (!best) return null;
  const {fans: _, ...match} = best;
  return match;
}

// Les villes et pays que Claude peut traduire en zone de la carte quand ils servent de départ (« Berlin » → Techno).
const PLACES = new Set(['paris', 'londres', 'london', 'rio', 'rio de janeiro', 'sao paulo', 'lagos', 'dakar', 'abidjan', 'kinshasa', 'berlin', 'new york', 'kingston', 'marseille', 'lyon', 'bordeaux', 'lille', 'toulouse', 'bruxelles', 'tokyo', 'seoul', 'los angeles', 'atlanta', 'chicago', 'detroit', 'la havane', 'havane', 'alger', 'casablanca', 'tunis', 'beyrouth', 'istanbul', 'lisbonne', 'madrid', 'barcelone', 'naples', 'rome', 'montreal', 'bamako', 'bresil', 'jamaique', 'nashville']);
export const isPlace = (s: string) => PLACES.has(normalize(s));

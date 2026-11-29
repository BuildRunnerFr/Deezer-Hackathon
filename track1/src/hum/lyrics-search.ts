// Quand l'index local des paroles n'est pas sûr : la recherche Deezer, qui tient aussi compte des paroles de certains
// titres (« abandonne à ces lueurs » rend Le chant des sirènes), et les titres cités dans le chant, même déformés.
// Rien ici n'est sûr à lui seul : on compte les indices qui s'accordent.
import type {Deezer, TrackInfo} from './contracts.ts';
import {lyricWords} from './lyrics.ts';

// Les demandes dites autour du chant ne sont pas des paroles (« tu peux m'aider à retrouver ce son s'il te plaît »).
const REQUESTS = [
  /\b(deezer )?c est quoi (cette musique|ce son|ce morceau|cette chanson)( deja| la)?\b/g,
  /\b(est ce que )?(tu peux|peux tu)( m aider a| me)? (retrouver|trouver|dire|parler de) .{0,24}?(son|musique|chanson|morceau)\b/g,
  /\b(re)?trouve(r|z)?( moi)? (le|ce|un) (son|morceau|titre) qui fait\b/g,
  /\bs il (te|vous) plait\b/g,
  /\bje (connais|sais) (pas )?(du tout )?(qui (est ce qui|c est qui) (il )?chante|le titre|le nom)\b/g,
];
export function stripRequests(text: string): string {
  let words = ` ${lyricWords(text).join(' ')} `;
  for (const pattern of REQUESTS) words = words.replace(pattern, ' ');
  return words.replace(/\s+/g, ' ').trim();
}

const COMMON = new Set(('comme avec dans pour mais tout tous toute toutes cette alors encore jamais toujours quand sans sous chez entre apres avant aussi bien rien fait faire etait etais suis sommes moi toi lui nous vous leur elle elles ils mes tes ses nos vos mon ton son une des les aux est sont pas plus que qui quoi dont leurs quelle quel parce depuis vraiment juste trop tres dire dit veux peux sais vais vois voir aller viens parle chanson musique morceau titre aime amour coeur monde temps jour nuit vie yeah hein ouais the and you that this with your for are was but not have from what all can just like love know got when there they them then').split(' '));
export const titleCore = (title: string) => lyricWords(title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–—]\s/)[0]).filter(w => !/^\d+$/.test(w)).join(' ');

function distance(a: string, b: string): number {
  let row = Array.from({length: b.length + 1}, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
// Le titre (au moins 6 lettres, pas un mot courant) est-il cité dans le chant, à quelques lettres près ?
export function titleSung(title: string, words: string[]): boolean {
  const core = titleCore(title), parts = core.split(' ').filter(Boolean);
  if (core.replace(/ /g, '').length < 6 || parts.every(w => COMMON.has(w))) return false;
  for (let i = 0; i + parts.length <= words.length; i++) {
    const span = words.slice(i, i + parts.length).join(' ');
    if (1 - distance(core, span) / Math.max(core.length, span.length) >= 0.8) return true;
  }
  return false;
}

export const MAX_FRAGMENTS = 8;
// Morceaux de 4 mots répartis sur tout le chant (à défaut, le chant entier).
export function fragments(words: string[]): string[] {
  if (words.length <= 4) return [words.join(' ')];
  const starts = words.length - 4;
  const count = Math.min(MAX_FRAGMENTS, Math.floor(starts / 2) + 1);
  return [...new Set(Array.from({length: count}, (_, k) => {
    const at = count === 1 ? 0 : Math.round(k * starts / (count - 1));
    return words.slice(at, at + 4).join(' ');
  }))].filter(f => f.split(' ').some(w => !COMMON.has(w) && w.length >= 4));
}
// Mots et paires de mots qui peuvent être un titre : peu courants, avec une variante raccourcie (« double banks » → « double ban »).
export function titleQueries(words: string[]): string[] {
  const rare = words.filter(w => w.length >= 6 && !COMMON.has(w));
  const pairs = words.slice(0, -1).map((w, i) => [w, words[i + 1]]).filter(p => p.every(w => w.length >= 4 && !COMMON.has(w))).map(p => p.join(' '));
  return [...new Set([...pairs.slice(0, 2).flatMap(p => [p, p.slice(0, -2)]), ...[...new Set(rare)].sort((a, b) => b.length - a.length).slice(0, 3)])].slice(0, 6);
}

export type TextHit = {track: TrackInfo; votes: number; sung: boolean};
// `seen` (facultatif) reçoit tous les titres rencontrés, retenus ou non : ce sont ceux dont on ira lire les paroles complètes.
export async function searchDeezerText(lyrics: string, deezer: Deezer, seen?: Set<number>): Promise<TextHit[]> {
  const words = lyricWords(lyrics).slice(0, 40);
  if (words.length < 4) return [];
  const byWork = new Map<string, TextHit & {asked: Set<string>}>();
  const add = (t: TrackInfo, fragment?: string) => {
    if (!Number.isInteger(t.trackId) || t.trackId <= 0) return;
    seen?.add(t.trackId);
    const key = `${titleCore(t.title)}|${lyricWords(t.artist).join(' ')}`;
    const hit = byWork.get(key) || {track: t, votes: 0, sung: titleSung(t.title, words), asked: new Set<string>()};
    if ((t.rank ?? 0) > (hit.track.rank ?? 0)) hit.track = t;
    if (fragment) {hit.asked.add(fragment); hit.votes = hit.asked.size;}
    byWork.set(key, hit);
  };
  await Promise.all([
    ...fragments(words).map(async f => (await deezer.search(f, 4).catch(() => [] as TrackInfo[])).forEach(t => add(t, f))),
    ...titleQueries(words).map(async q => (await deezer.search(q, 6).catch(() => [] as TrackInfo[])).filter(t => titleSung(t.title, words)).forEach(t => add(t))),
  ]);
  return [...byWork.values()].map(({asked: _asked, ...hit}) => hit)
    .filter(h => h.votes >= 2 || h.sung)
    .sort((a, b) => b.votes + (b.sung ? 2 : 0) - a.votes - (a.sung ? 2 : 0) || (b.track.rank ?? 0) - (a.track.rank ?? 0))
    .slice(0, 8);
}

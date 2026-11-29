// Paroles chantées : recherche dans l'index local des paroles du dataset (data/hum/paroles.db, SQLite à recherche plein
// texte, fabriqué par scripts/hum/paroles_index.py). La transcription d'un chant est approximative : on compare des suites
// de trois mots, sans accents ni « s » final, et on ne dit « sûr » que si un seul titre en partage nettement le plus.
// Base absente ou Node sans SQLite : aucun résultat, le reste de la reconnaissance continue.
import {existsSync, mkdirSync, readFileSync, statSync, appendFileSync} from 'node:fs';
import {join} from 'node:path';

export type LyricHit = {artist: string; title: string; popularity: number; matched: number; run: number; sure: boolean};
export const SURE_RUN = 3;        // 3 suites de trois mots qui s'enchaînent, soit 5 mots de suite…
export const SURE_MATCHED = 4;    // …ou 4 suites dispersées…
export const SURE_LEAD = 2;       // …et au moins 2 de plus que le meilleur autre titre
export const SURE_WORDS = 6;      // …sur au moins 6 mots différents : un refrain qui répète les mêmes mots ne suffit pas
const MIN_MATCHED = 2;

export const lyricWords = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[\p{L}\p{N}]+/gu) || [];
// Variantes que la transcription invente souvent : « photomathons » pour « photomatons », lettres doublées, pluriels.
const stem = (w: string) => {const folded = w.replace(/th/g, 't').replace(/(.)\1/g, '$1'); return folded.length > 3 ? folded.replace(/[sx]$/, '') : folded;};
const grams = (words: string[]) => words.slice(0, -2).map((_, i) => `${words[i]} ${words[i + 1]} ${words[i + 2]}`);
const titleKey = (title: string) => lyricWords(title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–—]\s/)[0]).join(' ');

// Classement pur (testé sans base) : `rows` sont les lignes que la recherche plein texte a remontées.
export function rankLyrics(text: string, rows: {artist: string; title: string; popularity: number; lyrics: string}[]): LyricHit[] {
  const asked = grams(lyricWords(text).map(stem));
  const varied = new Set(lyricWords(text)).size >= SURE_WORDS;
  const byTitle = new Map<string, LyricHit>();
  for (const row of rows) {
    const own = new Set(grams(lyricWords(row.lyrics).map(stem)));
    const hits = new Set<string>();
    let run = 0, longest = 0;
    for (const g of asked) {
      if (own.has(g)) {hits.add(g); longest = Math.max(longest, ++run);} else run = 0;
    }
    if (hits.size < MIN_MATCHED) continue;
    const hit = {artist: row.artist, title: row.title, popularity: Number(row.popularity) || 0, matched: hits.size, run: longest, sure: false};
    const key = titleKey(row.title); // reprises et rééditions partagent les paroles : la version la plus écoutée
    const known = byTitle.get(key);
    if (!known || hit.matched > known.matched || (hit.matched === known.matched && hit.popularity > known.popularity)) byTitle.set(key, hit);
  }
  const out = [...byTitle.values()].sort((a, b) => b.matched - a.matched || b.run - a.run || b.popularity - a.popularity).slice(0, 3);
  const [first, second] = out;
  if (first) first.sure = varied && (first.run >= SURE_RUN || first.matched >= SURE_MATCHED) && first.matched - (second?.matched ?? 0) >= SURE_LEAD;
  return out;
}

// Paroles complètes déjà lues chez Deezer (API GraphQL, par le navigateur connecté) : gardées dans data/, jamais dans
// git, et cherchées avec celles du dataset. Le catalogue des paroles s'enrichit ainsi au fil des recherches.
export const lyricsCacheFile = (repoRoot: string) => join(repoRoot, 'data', 'hum', 'paroles-deezer.jsonl');
export type FullLyrics = {trackId: number; artist: string; title: string; lyrics: string};
const cacheMemo = new Map<string, {stamp: string; rows: FullLyrics[]}>();
export function readLyricsCache(repoRoot: string): FullLyrics[] {
  const file = lyricsCacheFile(repoRoot);
  try {
    const st = statSync(file), stamp = `${st.mtimeMs}:${st.size}`;
    const known = cacheMemo.get(file);
    if (known?.stamp === stamp) return known.rows;
    const rows = readFileSync(file, 'utf8').split('\n').flatMap(line => {try {return line ? [JSON.parse(line) as FullLyrics] : [];} catch {return [];}});
    cacheMemo.set(file, {stamp, rows});
    return rows;
  } catch {return [];}
}
export function saveLyricsCache(repoRoot: string, rows: FullLyrics[]): void {
  const have = new Set(readLyricsCache(repoRoot).map(r => r.trackId));
  const fresh = rows.filter(r => !have.has(r.trackId));
  if (!fresh.length) return;
  try {
    mkdirSync(join(repoRoot, 'data', 'hum'), {recursive: true});
    appendFileSync(lyricsCacheFile(repoRoot), fresh.map(r => JSON.stringify(r) + '\n').join(''));
  } catch {} // un cache qui n'écrit pas ne casse pas la réponse
}

export const lyricsDbFile = (repoRoot: string) => join(repoRoot, 'data', 'hum', 'paroles.db');
const opened = new Map<string, any>();

export async function searchLyrics(text: string, repoRoot: string): Promise<LyricHit[]> {
  const words = lyricWords(text).slice(0, 60);
  if (words.length < 4) return [];
  const cached = readLyricsCache(repoRoot).map(r => ({artist: r.artist, title: r.title, popularity: 1_000_001, lyrics: r.lyrics}));
  const file = lyricsDbFile(repoRoot);
  if (!existsSync(file)) return rankLyrics(text, cached);
  try {
    let db = opened.get(file);
    if (!db) {
      const {DatabaseSync} = await import('node:sqlite');
      db = new DatabaseSync(file, {readOnly: true});
      opened.set(file, db);
    }
    // Les mots ne contiennent que des lettres et des chiffres : rien à échapper dans la requête plein texte.
    const query = [...new Set(grams(words))].map(g => `"${g}"`).join(' OR ');
    const rows = db.prepare('SELECT artist, title, popularity, lyrics FROM paroles WHERE paroles MATCH ? ORDER BY rank LIMIT 300').all(query);
    return rankLyrics(text, [...cached, ...rows]);
  } catch {return rankLyrics(text, cached);}
}

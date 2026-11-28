// La bibliothèque étiquetée : data/mood/humeurs.json, écrit par scripts/mood/build.py (jamais dans git).
import {readFile} from 'node:fs/promises';
import {MOODS, plain, type Mood} from './trajectory.ts';

export type Song = {
  songId: string; artist: string; title: string; popularity: number;
  v: number; a: number; n: number; lang: string;
  tags: Partial<Record<Mood, number>>; // part (0 à 1) de chaque humeur parmi les playlists d'humeur du titre
  emb: Float32Array | null; // embedding collaboratif normalisé : deux titres écoutés ensemble ont des vecteurs proches
  artistKey: string; titleKey: string;
};

export type Library = {songs: Song[]; byArtist: Map<string, Song[]>};

export const nameKey = (s: string) => plain(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Même œuvre, plusieurs versions : sans ce qui est entre parenthèses ou crochets ni ce qui suit « - ». */
export const workKey = (title: string) => nameKey(title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–—]\s/)[0]) || nameKey(title);

export function normalize(v: ArrayLike<number>): Float32Array | null {
  const out = Float32Array.from(v);
  const norm = Math.hypot(...out);
  if (!norm) return null;
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

export function makeSong(s: Omit<Song, 'artistKey' | 'titleKey'>): Song {
  return {...s, artistKey: nameKey(s.artist), titleKey: workKey(s.title)};
}

export function makeLibrary(songs: Song[]): Library {
  const byArtist = new Map<string, Song[]>();
  for (const s of songs) {const list = byArtist.get(s.artistKey); if (list) list.push(s); else byArtist.set(s.artistKey, [s]);}
  return {songs, byArtist};
}

export function parseLibrary(json: any): Library {
  const moods: string[] = json?.moods;
  if (!Array.isArray(moods) || !Array.isArray(json?.tracks)) throw new Error('invalid_library');
  return makeLibrary(json.tracks.map((r: any[]) => {
    const [songId, artist, title, popularity, v, a, n, lang, shares, emb] = r;
    const tags: Song['tags'] = {};
    moods.forEach((m, i) => {if (shares[i] && (MOODS as readonly string[]).includes(m)) tags[m as Mood] = shares[i] / 100;});
    const bytes = emb ? Buffer.from(emb, 'base64') : null;
    return makeSong({songId, artist, title, popularity, v, a, n, lang, tags, emb: bytes ? normalize(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length)) : null});
  }));
}

export async function loadLibrary(file: string): Promise<Library> {
  return parseLibrary(JSON.parse(await readFile(file, 'utf8')));
}

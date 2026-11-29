// Lot voix (ticket #15). Les thèmes et les univers (« Ghibli », « Disney », « années 80 », « Naruto ») :
//   une playlist sur un thème vient des playlists que les auditeurs Deezer ont eux-mêmes nommées ainsi.
// L'index (data/voix/themes.json, hors git) est construit par track1/scripts/voice/themes.py à partir du dataset du
// hackathon : pour chaque mot ou paire de mots présent dans au moins 30 titres de playlists (7 000 thèmes), les 40
// titres qui y reviennent le plus. Le dataset n'a pas les identifiants Deezer : chaque titre retenu est retrouvé par la
// recherche Deezer (un à deux appels), et la réponse est gardée dans data/voix/themes-ids.json.
// Sans index (poste sans dataset), tout rend null : l'appelant passe par la recherche Deezer, comme avant.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import type {AdvisorTastes, Suggestion, SuggestedTrack} from './conseil.ts';

type Index = {playlists: number; keys: Record<string, [number, [number, number][]]>; tracks: [string, string][]};
type Found = Omit<SuggestedTrack, 'why'>;

const API = 'https://api.deezer.com';
const STOP = new Set('playlist playlists ma mes mon my the of a an and et de des du la le les l d un une pour en au aux to for in on mix best new top vol n no me moi i avec sur'.split(' '));
export const foldTheme = (value: string) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const variants = (words: string[]) => [words.join(' '), words.map(w => (w.length > 3 ? w.replace(/s$/, '') : w)).join(' ')];
const grouped = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ' ');
const spokenCount = (n: number) => (n === 1_000_000 ? 'un million de' : grouped(n));
const of = (theme: string) => (/^[aeiouyhàâéèêîôûAEIOUYHÀÂÉÈÊÎÔÛ]/.test(theme) ? `d'${theme}` : `de ${theme}`);

export type Themes = ReturnType<typeof createThemes>;

export function createThemes(options: {file: string; idsFile?: string; fetcher?: typeof fetch; retryMs?: number; log?: (message: string, error?: unknown) => void}) {
  const fetcher = options.fetcher || fetch, log = options.log || (() => {});
  let index: Index | null | undefined;
  let ids: Map<string, Found | null> | undefined;
  let writing: Promise<void> = Promise.resolve();

  async function load(): Promise<Index | null> {
    if (index !== undefined) return index;
    try {
      const raw = JSON.parse(await readFile(options.file, 'utf8'));
      index = raw && typeof raw.keys === 'object' && Array.isArray(raw.tracks) ? raw as Index : null;
    } catch { index = null; }
    if (index) log(`thèmes : ${Object.keys(index.keys).length} thèmes tirés de ${index.playlists} playlists`);
    return index;
  }

  /** Le thème de l'index que cette demande désigne : la demande entière, sinon son morceau le plus long, puis le plus rare. */
  function keyOf(idx: Index, theme: string, exact = false): string | null {
    const words = foldTheme(theme).split(' ').filter(Boolean).slice(0, 8);
    if (!words.length) return null;
    for (const v of variants(words)) if (idx.keys[v]) return v;
    if (exact) return null;
    let best: string | null = null, bestLength = 0, bestSize = Infinity;
    for (let n = Math.min(3, words.length); n >= 1; n--) {
      for (let i = 0; i + n <= words.length; i++) {
        const part = words.slice(i, i + n);
        if (n === 1 && (STOP.has(part[0]) || part[0].length < 3)) continue;
        for (const v of variants(part)) {
          const hit = idx.keys[v];
          if (hit && (n > bestLength || (n === bestLength && hit[0] < bestSize))) { best = v; bestLength = n; bestSize = hit[0]; }
        }
      }
      if (best) break;
    }
    return best;
  }

  async function known(): Promise<Map<string, Found | null>> {
    if (ids) return ids;
    ids = new Map();
    if (options.idsFile) try { ids = new Map(Object.entries(JSON.parse(await readFile(options.idsFile, 'utf8')))); } catch { /* pas encore de cache */ }
    return ids;
  }
  function save() {
    if (!options.idsFile || !ids) return;
    const file = options.idsFile, snapshot = Object.fromEntries(ids);
    writing = writing.then(async () => { try { await mkdir(dirname(file), {recursive: true}); await writeFile(file, JSON.stringify(snapshot)); } catch (error) { log('thèmes : cache non écrit', error); } });
  }

  /** Retrouve sur Deezer le titre du dataset (titre + artiste). null si la recherche ne le rend pas ; une panne n'est pas gardée. */
  async function locate(title: string, artist: string): Promise<Found | null> {
    const cache = await known(), key = `${foldTheme(title)}|${foldTheme(artist)}`;
    if (cache.has(key)) return cache.get(key) ?? null;
    const short = title.replace(/\s*[([].*$/, '').trim() || title, wanted = foldTheme(artist);
    let failed = false;
    for (const q of [`artist:"${artist}" track:"${short}"`, `${short} ${artist}`]) {
      let found: any = null;
      try {
        const response = await fetcher(`${API}/search?limit=5&q=${encodeURIComponent(q)}`, {signal: AbortSignal.timeout(5000), headers: {Accept: 'application/json'}});
        found = response.ok ? await response.json() : null;
      } catch { found = null; }
      // Quota Deezer (50 appels en 5 s) : une seconde d'attente, un second essai, puis on passe.
      if (found?.error?.code === 4) {
        await new Promise(done => setTimeout(done, options.retryMs ?? 1000));
        try { const again = await fetcher(`${API}/search?limit=5&q=${encodeURIComponent(q)}`, {signal: AbortSignal.timeout(5000), headers: {Accept: 'application/json'}}); found = again.ok ? await again.json() : null; } catch { found = null; }
      }
      if (!found || found.error) { failed = true; continue; }
      const row = (Array.isArray(found.data) ? found.data : []).find((r: any) => {
        const name = foldTheme(r?.artist?.name || '');
        return Number.isInteger(r?.id) && name && (name === wanted || name.includes(wanted) || wanted.includes(name));
      });
      if (row) {
        const hit: Found = {
          id: row.id, title: String(row.title || title).slice(0, 160), duration: Number(row.duration) || undefined,
          artist: {id: Number(row.artist.id) || 0, name: String(row.artist.name).slice(0, 120)},
          album: {id: Number(row?.album?.id) || undefined, title: String(row?.album?.title || '').slice(0, 160), cover_medium: typeof row?.album?.cover_medium === 'string' ? row.album.cover_medium : undefined},
        };
        cache.set(key, hit); save();
        return hit;
      }
    }
    if (!failed) { cache.set(key, null); save(); }
    return null;
  }

  return {
    /** À appeler au démarrage : charge l'index pour que `has` réponde tout de suite. */
    ready: load,
    /** Vrai si la demande entière est un thème de l'index (« ghibli », « années 80 »). Faux tant que l'index n'est pas chargé. */
    has(theme: string): boolean { return Boolean(index && keyOf(index, theme, true)); },
    /**
     * Une playlist sur ce thème : les titres qui reviennent le plus dans les playlists que des auditeurs ont nommées
     * ainsi, ceux de ses artistes aimés d'abord. null si le thème n'est pas dans l'index ou si Deezer ne retrouve pas
     * au moins quatre titres.
     */
    async suggest(theme: string, tastes: AdvisorTastes, count = 10): Promise<Suggestion | null> {
      const idx = await load();
      const key = idx ? keyOf(idx, theme) : null;
      if (!idx || !key) return null;
      const [size, rows] = idx.keys[key];
      const liked = new Map<string, number>();
      for (const like of tastes.likes || []) liked.set(foldTheme(like.artist), (liked.get(foldTheme(like.artist)) || 0) + 1);
      for (const artist of tastes.artists || []) if (!liked.has(foldTheme(artist))) liked.set(foldTheme(artist), 0);
      const all = rows.map(([i, n]) => ({title: idx.tracks[i]?.[0] || '', artist: idx.tracks[i]?.[1] || '', n})).filter(t => t.title && t.artist);
      // Un artiste qui fait plus de la moitié du thème EST le thème (Joe Hisaishi pour Ghibli) : pas de plafond. Sinon deux titres au plus.
      const share = new Map<string, number>();
      for (const t of all) share.set(foldTheme(t.artist), (share.get(foldTheme(t.artist)) || 0) + 1);
      const cap = Math.max(...share.values(), 0) > all.length / 2 ? count : 2;
      const perArtist = new Map<string, number>(), titles = new Set<string>(), picked: typeof all = [];
      // Ses artistes d'abord, puis l'ordre de l'index (les plus propres au thème).
      for (const t of [...all.filter(t => liked.has(foldTheme(t.artist))), ...all.filter(t => !liked.has(foldTheme(t.artist)))]) {
        const a = foldTheme(t.artist), short = foldTheme(t.title.replace(/\s*[([].*$/, ''));
        if (titles.has(short) || (perArtist.get(a) || 0) >= cap) continue;
        titles.add(short); perArtist.set(a, (perArtist.get(a) || 0) + 1); picked.push(t);
        if (picked.length >= count + 6) break;
      }
      const located = await Promise.all(picked.map(t => locate(t.title, t.artist).catch(() => null)));
      const seen = new Set<number>(), tracks: SuggestedTrack[] = [];
      picked.forEach((t, i) => {
        const hit = located[i];
        if (!hit || seen.has(hit.id) || tracks.length >= count) return;
        seen.add(hit.id);
        const mine = liked.get(foldTheme(t.artist));
        tracks.push({...hit, why: `dans ${grouped(t.n)} des ${grouped(size)} playlists « ${key} »` + (mine !== undefined ? (mine > 0 ? `, et tu as déjà aimé ${mine} titre${mine > 1 ? 's' : ''} de ${t.artist}` : `, et tu suis ${t.artist}`) : '')});
      });
      if (tracks.length < 4) return null;
      const mine = tracks.filter(t => liked.has(foldTheme(t.artist.name))).length;
      // Phrase dite à voix haute : courte (retour d'Ethan). Le lien avec ses goûts n'est dit que s'il existe.
      const about = mine ? ` ${mine} ${mine > 1 ? 'viennent' : 'vient'} d'artistes que tu écoutes déjà.` : '';
      log(`thèmes : « ${theme} » → « ${key} » (${size} playlists), ${tracks.length} titres`);
      return {source: 'playlists', title: `Playlist ${theme}`, why: `Sur ${spokenCount(idx.playlists)} playlists Deezer, ${grouped(size)} parlent ${of(theme)} : voici les titres qui y reviennent le plus.${about}`, tracks};
    },
    /** Pour les tests : attend la fin de l'écriture du cache. */
    flushed: () => writing,
  };
}

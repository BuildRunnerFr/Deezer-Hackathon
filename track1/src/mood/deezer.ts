// Retrouver chez Deezer un titre du dataset (les identifiants du dataset sont anonymisés : on cherche par artiste et titre),
// avec son BPM (/track/{id}). API publique, sans clé : 50 requêtes par 5 s au plus. Les fiches sont gardées dans
// data/mood/deezer.json ; sans réseau, la fiche gardée sert même si l'adresse de son extrait a expiré.
import {nameKey, workKey, type Song} from './library.ts';
import type {Resolved} from './selector.ts';
import type {JsonStore} from '../room/store.ts';

const API = 'https://api.deezer.com/';
export const QUOTA = {requests: 45, perMs: 5000};
const OUTAGE_MS = 20_000;
const REQUEST_MS = 4000;
const OUTAGE_AFTER = 4; // échecs réseau d'affilée avant de ne plus essayer pendant 20 s

/** until : heure (ms) après laquelle on n'attend plus rien de Deezer. bpm: false : sans la fiche détaillée (le BPM). */
export type Budget = {until?: number; bpm?: boolean};
export type Resolver = ((song: Song, budget?: Budget) => Promise<Resolved | null>) & {
  /** La fiche déjà gardée, sans aucun appel. stale: true accepte un extrait dont l'adresse a expiré. */
  peek(song: Song, stale?: boolean): Resolved | null;
};
type Fiche = Resolved & {detail?: boolean}; // detail : la fiche détaillée a été lue, un BPM à 0 est alors définitif

export type ResolverOptions = {store: JsonStore; fetch?: typeof fetch; now?: () => number; log?: (message: string) => void};

/** L'adresse d'un extrait est signée et expire (paramètre exp=, en secondes). */
export function previewExpired(url: string, nowMs: number): boolean {
  const exp = /[?&~=]exp=(\d+)/.exec(url);
  return !url || (exp ? Number(exp[1]) * 1000 < nowMs + 120_000 : false);
}

/** Le résultat de recherche qui est bien ce titre de cet artiste, ou null. */
export function matchResult(song: Pick<Song, 'artist' | 'title'>, results: any[]): any | null {
  const artist = nameKey(song.artist), title = workKey(song.title);
  const sameArtist = (name: string) => {const n = nameKey(name); return n === artist || (n.length > 3 && artist.includes(n)) || (artist.length > 3 && n.includes(artist));};
  const hits = results.filter(r => r?.id && r.readable !== false && sameArtist(String(r.artist?.name || '')) && workKey(String(r.title || '')) === title);
  return hits.find(r => nameKey(r.title) === nameKey(song.title)) ?? hits.sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0))[0] ?? null;
}

export function createResolver(options: ResolverOptions): Resolver {
  const doFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const {store} = options;
  let recent: number[] = [];
  let failures = 0, downUntil = 0;

  async function slot(until: number) {
    for (;;) {
      const t = now();
      if (t >= until) throw new Error('too_late'); // ne pas encombrer le quota des appels suivants
      recent = recent.filter(x => t - x < QUOTA.perMs);
      if (recent.length < QUOTA.requests) {recent.push(t); return;}
      const wait = QUOTA.perMs - (t - recent[0]) + 20;
      if (t + wait >= until) throw new Error('too_late');
      await new Promise(r => setTimeout(r, wait));
    }
  }
  async function get(path: string, until: number): Promise<any> {
    if (now() < downUntil) throw new Error('deezer_down');
    await slot(until);
    try {
      const response = await doFetch(API + path, {redirect: 'error', signal: AbortSignal.timeout(REQUEST_MS)});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data: any = await response.json();
      failures = 0;
      // Quota dépassé (il est compté par adresse IP, d'autres programmes le partagent) : ni une panne, ni « introuvable ».
      if (data?.error?.code === 4) throw new Error('quota');
      return data;
    } catch (error) {
      if ((error as Error).message !== 'quota' && ++failures >= OUTAGE_AFTER) {downUntil = now() + OUTAGE_MS; failures = 0; options.log?.(`Deezer injoignable : ${(error as Error).message}`);}
      throw error;
    }
  }
  /** Un appel refusé pour quota est retenté après une courte pause, tant que l'échéance le permet. */
  async function ask(path: string, until: number): Promise<any> {
    for (;;) {
      try {return await get(path, until);} catch (error) {
        if ((error as Error).message !== 'quota' || now() + 700 >= until || until === Infinity) throw error;
        await new Promise(r => setTimeout(r, 600));
      }
    }
  }
  const toResolved = (d: any): Resolved => ({
    id: Number(d.id), title: String(d.title || ''), artist: {id: Number(d.artist?.id) || 0, name: String(d.artist?.name || '')},
    album: {id: Number(d.album?.id) || 0, title: String(d.album?.title || ''), md5: String(d.album?.md5_image || d.md5_image || '')},
    preview: String(d.preview || ''), duration: Number(d.duration) || 0, bpm: Number(d.bpm) > 0 ? Math.round(Number(d.bpm) * 10) / 10 : 0,
  });

  async function lookup(song: Song, until: number, bpm: boolean): Promise<Resolved | null> {
    const key = song.songId;
    const cached = store.get(key) as Fiche | 0 | undefined;
    if (cached === 0) return null; // déjà cherché, introuvable chez Deezer
    if (cached && !previewExpired(cached.preview, now()) && (!bpm || cached.bpm > 0 || cached.detail)) return cached;
    try {
      if (cached) { // l'adresse de l'extrait à rafraîchir, ou le BPM encore à lire
        const d = await ask(`track/${cached.id}`, until);
        if (!d?.id) return cached;
        const fresh: Fiche = {...toResolved(d), bpm: toResolved(d).bpm || cached.bpm, detail: true};
        store.set(key, fresh);
        return fresh;
      }
      const quote = (s: string) => s.replace(/"/g, ' ').trim();
      const short = song.title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–—]\s/)[0];
      let hit = matchResult(song, (await ask(`search?q=${encodeURIComponent(`artist:"${quote(song.artist)}" track:"${quote(short)}"`)}&limit=8`, until))?.data ?? []);
      hit ??= matchResult(song, (await ask(`search?q=${encodeURIComponent(`${song.artist} ${short}`)}&limit=8`, until))?.data ?? []);
      if (!hit || !hit.preview) {store.set(key, 0); return null;}
      const found: Fiche = toResolved(hit); // le résultat de recherche suffit pour écouter ; seul le BPM manque
      store.set(key, found);
      return bpm ? lookup(song, until, true) : found;
    } catch {
      return (store.get(key) as Fiche | undefined) || null; // sans réseau : la fiche gardée, même périmée
    }
  }

  const resolve = (async (song, budget = {}) => {
    const until = budget.until ?? Infinity;
    const work = lookup(song, until, budget.bpm ?? true);
    if (until === Infinity) return work;
    // Passé l'échéance, on rend ce qu'on a ; l'appel en cours finit tout seul et garde sa fiche pour la prochaine fois.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Resolved | null>(done => {timer = setTimeout(() => done((store.get(song.songId) as Fiche | 0 | undefined) || null), Math.max(0, until - now()));});
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  }) as Resolver;
  resolve.peek = (song, stale = false) => {
    const cached = store.get(song.songId) as Fiche | 0 | undefined;
    return cached && (stale || !previewExpired(cached.preview, now())) ? cached : null;
  };
  return resolve;
}

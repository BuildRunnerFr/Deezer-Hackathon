// Retrouver chez Deezer un titre du dataset (les identifiants du dataset sont anonymisés : on cherche par artiste et titre),
// avec son BPM (/track/{id}). API publique, sans clé : 50 requêtes par 5 s au plus. Les fiches sont gardées dans
// data/mood/deezer.json ; sans réseau, la fiche gardée sert même si l'adresse de son extrait a expiré.
import {nameKey, workKey, type Song} from './library.ts';
import type {Resolve, Resolved} from './selector.ts';
import type {JsonStore} from '../room/store.ts';

const API = 'https://api.deezer.com/';
export const QUOTA = {requests: 45, perMs: 5000};
const OUTAGE_MS = 20_000;
const OUTAGE_AFTER = 4; // échecs réseau d'affilée avant de ne plus essayer pendant 20 s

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

export function createResolver(options: ResolverOptions): Resolve {
  const doFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const {store} = options;
  let recent: number[] = [];
  let failures = 0, downUntil = 0;

  async function slot() {
    for (;;) {
      const t = now();
      recent = recent.filter(x => t - x < QUOTA.perMs);
      if (recent.length < QUOTA.requests) {recent.push(t); return;}
      await new Promise(r => setTimeout(r, QUOTA.perMs - (t - recent[0]) + 20));
    }
  }
  async function get(path: string): Promise<any> {
    if (now() < downUntil) throw new Error('deezer_down');
    await slot();
    try {
      const response = await doFetch(API + path, {redirect: 'error', signal: AbortSignal.timeout(4000)});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data: any = await response.json();
      if (data?.error?.code === 4) throw new Error('quota'); // quota dépassé : ce n'est pas « titre introuvable »
      failures = 0;
      return data;
    } catch (error) {
      if (++failures >= OUTAGE_AFTER) {downUntil = now() + OUTAGE_MS; failures = 0; options.log?.(`Deezer injoignable : ${(error as Error).message}`);}
      throw error;
    }
  }
  const toResolved = (d: any): Resolved => ({
    id: Number(d.id), title: String(d.title || ''), artist: {id: Number(d.artist?.id) || 0, name: String(d.artist?.name || '')},
    album: {id: Number(d.album?.id) || 0, title: String(d.album?.title || ''), md5: String(d.album?.md5_image || d.md5_image || '')},
    preview: String(d.preview || ''), duration: Number(d.duration) || 0, bpm: Number(d.bpm) > 0 ? Math.round(Number(d.bpm) * 10) / 10 : 0,
  });

  return async function resolve(song: Song): Promise<Resolved | null> {
    const key = song.songId;
    const cached = store.get(key) as Resolved | 0 | undefined;
    if (cached === 0) return null; // déjà cherché, introuvable chez Deezer
    if (cached && !previewExpired(cached.preview, now())) return cached;
    try {
      if (cached) { // seule l'adresse de l'extrait est à rafraîchir
        const d = await get(`track/${cached.id}`);
        if (!d?.id) return cached;
        const fresh = {...toResolved(d), bpm: toResolved(d).bpm || cached.bpm};
        store.set(key, fresh);
        return fresh;
      }
      const quote = (s: string) => s.replace(/"/g, ' ').trim();
      const short = song.title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–—]\s/)[0];
      let hit = matchResult(song, (await get(`search?q=${encodeURIComponent(`artist:"${quote(song.artist)}" track:"${quote(short)}"`)}&limit=8`))?.data ?? []);
      hit ??= matchResult(song, (await get(`search?q=${encodeURIComponent(`${song.artist} ${short}`)}&limit=8`))?.data ?? []);
      if (!hit || !hit.preview) {store.set(key, 0); return null;}
      const detail = await get(`track/${hit.id}`).catch(() => null);
      const found = toResolved(detail?.id ? detail : hit);
      store.set(key, found);
      return found;
    } catch {
      return cached || null; // sans réseau : la fiche gardée, même périmée
    }
  };
}

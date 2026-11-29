// Lot voix (ticket #15). Les thèmes et les univers (« Ghibli », « Disney », « années 80 », « Naruto ») :
//   une playlist sur un thème vient des playlists que les auditeurs Deezer ont eux-mêmes nommées ainsi.
// L'index (data/voix/themes.json, hors git) est construit par track1/src/voice/themes.py à partir du dataset du
// hackathon : pour chaque mot ou suite de deux à quatre mots présente dans au moins 15 titres de playlists (13 000
// thèmes, singulier et pluriel réunis), les 40 titres qui y reviennent le plus. Le dataset n'a pas les identifiants Deezer : chaque titre retenu est retrouvé par la
// recherche Deezer (un à deux appels), et la réponse est gardée dans data/voix/themes-ids.json (pré-rempli pour la
// démo par themes-prefill.ts).
// Sans index (poste sans dataset), tout rend null : l'appelant passe par la recherche Deezer, comme avant.
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import type {AdvisorTastes, Suggestion, SuggestedTrack} from './conseil.ts';

type Index = {playlists: number; keys: Record<string, [number, [number, number][]]>; tracks: [string, string][]; alias?: Record<string, string>; artists?: string[]; artistSet?: Set<string>};
type Found = Omit<SuggestedTrack, 'why'>;

const API = 'https://api.deezer.com';
// Mots outils : un morceau de demande qui commence ou finit par l'un d'eux n'est pas un thème (« dans le », « les annees »).
const STOP = new Set('playlist playlists ma mes mon my the of a an and et de des du la le les l d un une pour en au aux to for in on mix best new top vol n no me moi i avec sur dans comme que qu je j aime pas son sons musique musiques titre titres theme univers style genre ambiance'.split(' '));
export const foldTheme = (value: string) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Le singulier approximatif, mot à mot : même règle que `canon_word` dans themes.py (« jeux videos » → « jeu video »). */
export const canonTheme = (folded: string) => folded.split(' ').map(w => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !/\d/.test(w[w.length - 2]) ? w.slice(0, -1) : w.length > 3 && w.endsWith('eux') ? w.slice(0, -1) : w)).join(' ');
// Les mots qui ne font pas un thème à eux seuls : ils accompagnent le thème (« les vieux Disney », « musique japonaise »).
const VAGUE = new Set('musique musiques music son sons song songs chanson chansons titre titres morceau morceaux tube tubes hit hits vieux vieille vieilles ancien anciens anciennes nouveau nouvelle nouveaux bon bons bonne bonnes meilleur meilleurs meilleure meilleures grand grands grande petit petits petite truc trucs genre style ambiance theme univers studio special speciale classiques vrai vrais old good bande bandes originale originales ost bo officiel officielle tele tv television prefere preferes preferee preferees favori favoris favorite favorites perso'.split(' '));
const isDecade = (w: string) => /^(?:\d{2}|\d{4})s?$/.test(w) || /^(?:annees?|eighties|nineties|seventies|sixties)$/.test(w);
const artistsOf = (idx: Index) => (idx.artistSet ??= new Set(idx.artists || []));
const variants = (words: string[]) => [words.join(' '), words.map(w => (w.length > 3 ? w.replace(/s$/, '') : w)).join(' ')];
const grouped = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ' ');
const spokenCount = (n: number) => (n === 1_000_000 ? 'un million de' : grouped(n));
const of = (theme: string) => (/^[aeiouyhàâéèêîôûAEIOUYHÀÂÉÈÊÎÔÛ]/.test(theme) ? `d'${theme}` : `de ${theme}`);

export type Themes = ReturnType<typeof createThemes>;

/**
 * Le libellé de la clé dans les mots de la demande : « studio Ghibli » → « Ghibli », « dans le thème Star Wars » →
 * « Star Wars », « dessin animé » → « dessin animé » (clé « dessins animes »). Sinon la clé elle-même.
 */
export function labelOf(theme: string, key: string): string {
  const tokens = String(theme || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean), want = canonTheme(key), n = key.split(' ').length;
  for (let i = 0; i + n <= tokens.length; i++) {
    const part = tokens.slice(i, i + n);
    if (canonTheme(foldTheme(part.join(' '))) === want) return part.join(' ');
  }
  return key;
}

const PARALLEL = 4;
/** Un titre sans version ni invité, replié : « Thriller (2008 Remaster) », « Hope - From Rogue One », « X feat. Y » → le titre seul. */
const bareTitle = (title: string) => foldTheme(title.replace(/\s*[([].*$/, '').replace(/\s+-\s+.*$/, '').replace(/\s+(?:feat|ft)\.?\s.*$/i, '')) || foldTheme(title);

export function createThemes(options: {file: string; idsFile?: string; fetcher?: typeof fetch; retryMs?: number; budgetMs?: number; log?: (message: string, error?: unknown) => void}) {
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

  /** La clé de l'index pour ces mots tels quels, ou via leur singulier (« dessin anime » → « dessins animes »). */
  function lookup(idx: Index, words: string[]): string | null {
    const v = words.join(' ');
    if (idx.keys[v]) return v;
    const c = canonTheme(v);
    const named = idx.alias?.[c] ?? c;
    if (idx.keys[named]) return named;
    // Ancien index, sans alias : l'essai d'avant (sans le « s » final).
    const old = variants(words)[1];
    return idx.keys[old] ? old : null;
  }

  /**
   * Le thème de l'index que cette demande désigne : la demande entière, sinon le morceau qui en couvre le plus de mots
   * qui comptent. Règles mesurées sur 149 demandes de 11 catégories (124 bonnes avant, 149 après) :
   * - un morceau ne commence ni ne finit par un mot outil (« les années 90 » n'est pas « les annees ») ;
   * - les mots vagues (« musique », « vieux », « tubes ») ne font pas un thème seuls ;
   * - une décennie précise la demande sans la remplacer : « Disney années 80 » reste Disney, sauf clé « disney 80 » ;
   * - si un mot qui compte reste hors du morceau trouvé, on rend null : « Daft Punk » n'est pas « punk », « Hunter x
   *   Hunter » n'est pas « hunter ». La recherche Deezer fait mieux sur un nom propre absent de l'index ;
   * - un nom d'artiste connu sans clé exacte : null, pour la même raison.
   */
  function keyOf(idx: Index, theme: string, exact = false): string | null {
    const words = foldTheme(theme).split(' ').filter(Boolean).slice(0, 8);
    if (!words.length) return null;
    // « mes titres préférés », « musique », « s'il te plaît » : rien qui fasse un thème (l'index a pourtant ces clés).
    if (/^(?:mon|ma|mes|ton|ta|tes|notre|nos)$/.test(words[0]) || !words.some(w => !STOP.has(w) && !VAGUE.has(w) && w.length >= 2)) return null;
    const joined = words.join(' ');
    const artist = artistsOf(idx).has(joined) || artistsOf(idx).has(`the ${joined}`);
    if (artist && !idx.keys[joined]) return null;
    const whole = lookup(idx, words);
    if (whole) return whole;
    if (exact) return null;
    if (artist) return null;
    // Les suites à essayer : la demande, puis sans ses mots outils (« rap des annees 90 » → « rap annees 90 »), puis sans
    // « annees » devant un nombre (« rap 90 »).
    const content = words.filter(w => !STOP.has(w));
    const noDecadeWord = content.filter((w, i) => !(/^annees?$/.test(w) && /^\d/.test(content[i + 1] || '')));
    const sequences = [words, content, noDecadeWord].filter((s, i, all) => s.length && all.findIndex(o => o.join(' ') === s.join(' ')) === i);
    const wanted = new Set(content.filter(w => !VAGUE.has(w) && !isDecade(w) && w.length >= 2));
    let best: {key: string; covered: number; decades: number; size: number} | null = null;
    for (const seq of sequences) {
      for (let n = Math.min(4, seq.length); n >= 1; n--) {
        for (let i = 0; i + n <= seq.length; i++) {
          const part = seq.slice(i, i + n);
          if (STOP.has(part[0]) || STOP.has(part[n - 1])) continue;
          if (n === 1 && (VAGUE.has(part[0]) || part[0].length < 3)) continue;
          const key = lookup(idx, part);
          if (!key) continue;
          const covered = new Set(part.filter(w => wanted.has(w))).size, decades = part.filter(isDecade).length, size = idx.keys[key][0];
          if (!covered && !decades) continue;
          if (!best || covered > best.covered || (covered === best.covered && (decades > best.decades || (decades === best.decades && size > best.size)))) best = {key, covered, decades, size};
        }
      }
    }
    if (!best) return null;
    // Un mot qui compte, laissé de côté : la demande n'est pas ce thème-là.
    if (best.covered < wanted.size) return null;
    return best.key;
  }

  let loadingIds: Promise<Map<string, Found | null>> | undefined;
  function known(): Promise<Map<string, Found | null>> {
    return loadingIds ??= (async () => {
      let read = new Map<string, Found | null>();
      if (options.idsFile) try { read = new Map(Object.entries(JSON.parse(await readFile(options.idsFile, 'utf8')))); } catch { /* pas encore de cache */ }
      ids = read;
      return read;
    })();
  }
  // Écriture du cache : une à la fois, regroupées (cent titres retrouvés d'affilée ne réécrivent pas cent fois le fichier).
  // Fichier temporaire puis renommage : un serveur tué en pleine écriture ne laisse pas un JSON tronqué. Ce que le
  // fichier contient déjà et qu'on n'a pas en mémoire (écrit par le pré-remplissage, themes-prefill.ts) est gardé.
  let queued = false;
  function save() {
    if (!options.idsFile || !ids || queued) return;
    const file = options.idsFile, mine = ids;
    queued = true;
    writing = writing.then(async () => {
      queued = false;
      try {
        try { for (const [k, v] of Object.entries(JSON.parse(await readFile(file, 'utf8')))) if (!mine.has(k)) mine.set(k, v as Found | null); } catch { /* pas encore de fichier, ou illisible */ }
        await mkdir(dirname(file), {recursive: true});
        const temp = `${file}.${process.pid}.tmp`;
        await writeFile(temp, JSON.stringify(Object.fromEntries(mine)));
        await rename(temp, file);
      } catch (error) { log('thèmes : cache non écrit', error); }
    });
  }

  /**
   * Retrouve sur Deezer le titre du dataset (titre + artiste). null si la recherche ne le rend pas ; une panne n'est pas gardée.
   * Mesuré sur 240 titres de huit thèmes : 96 % retrouvés, mais « Hope » (Giacchino) devenait « Jyn Erso & Hope Suite » et
   * « Finale » (John Williams) un titre de Maman, j'ai raté l'avion : le premier résultat du bon artiste ne suffit pas, on
   * préfère le même titre. Les versions françaises Disney manquent souvent à la recherche Deezer : un titre du même nom
   * chez un autre artiste serait une reprise de karaoké, on ne le prend pas.
   */
  async function locate(title: string, artist: string): Promise<Found | null> {
    const cache = await known(), key = `${foldTheme(title)}|${foldTheme(artist)}`;
    if (cache.has(key)) return cache.get(key) ?? null;
    const short = title.replace(/\s*[([].*$/, '').trim() || title, wanted = foldTheme(artist), want = bareTitle(title);
    const sameArtist = (r: any) => { const name = foldTheme(r?.artist?.name || ''); return Boolean(name) && (name === wanted || name.includes(wanted) || wanted.includes(name)); };
    const titleOf = (r: any) => bareTitle(String(r?.title_short || r?.title || ''));
    const sameTitle = (r: any) => titleOf(r) === want;
    // « Hope » n'est pas « Jyn Erso & Hope Suite » : un titre proche commence par l'autre.
    const nearTitle = (r: any) => { const t = titleOf(r); return Boolean(t) && (t.startsWith(`${want} `) || want.startsWith(`${t} `)); };
    const tries: [string, (rows: any[]) => any][] = [
      // Recherche stricte : même titre, sinon titre proche, sinon (titre de deux mots au moins) le premier du bon artiste.
      [`artist:"${artist}" track:"${short}"`, rows => rows.find(r => sameArtist(r) && sameTitle(r)) || rows.find(r => sameArtist(r) && nearTitle(r)) || (want.split(' ').length >= 2 ? rows.find(sameArtist) : null)],
      [`${short} ${artist}`, rows => rows.find(r => sameArtist(r) && sameTitle(r)) || rows.find(r => sameArtist(r) && nearTitle(r))],
    ];
    let failed = false;
    for (const [q, choose] of tries) {
      let found: any = null;
      try {
        const response = await fetcher(`${API}/search?limit=10&q=${encodeURIComponent(q)}`, {signal: AbortSignal.timeout(5000), headers: {Accept: 'application/json'}});
        found = response.ok ? await response.json() : null;
      } catch { found = null; }
      // Quota Deezer (50 appels en 5 s) : une seconde d'attente, un second essai, puis on passe.
      if (found?.error?.code === 4) {
        await new Promise(done => setTimeout(done, options.retryMs ?? 1000));
        try { const again = await fetcher(`${API}/search?limit=10&q=${encodeURIComponent(q)}`, {signal: AbortSignal.timeout(5000), headers: {Accept: 'application/json'}}); found = again.ok ? await again.json() : null; } catch { found = null; }
      }
      if (!found || found.error) { failed = true; continue; }
      const row = choose((Array.isArray(found.data) ? found.data : []).filter((r: any) => Number.isInteger(r?.id) && r?.artist?.name));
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
    /** La clé de l'index que `suggest` choisirait pour cette demande (null : hors index ou pas encore chargé). Pour les mesures et le pré-remplissage. */
    keyFor(theme: string): string | null { return index ? keyOf(index, theme) : null; },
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
      // Le libellé dit ce qui est compté : la clé, avec les mots de la demande quand ce sont les mêmes (« Ghibli »
      // pour « studio Ghibli », « années 80 » pour « les années 80 »), jamais la demande entière si la clé en diffère.
      const label = labelOf(theme, key);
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
      // Quatre recherches à la fois au plus (le quota Deezer est partagé, 50 appels en 5 s), arrêt dès qu'on a `count`
      // titres, et plus de nouvelle recherche après 8 s : la page attend la réponse 15 s.
      const located: (Found | null)[] = new Array(picked.length).fill(null);
      const deadline = Date.now() + (options.budgetMs ?? 8000), foundIds = new Set<number>();
      let next = 0;
      const worker = async () => {
        while (next < picked.length && foundIds.size < count && Date.now() < deadline) {
          const i = next++, hit = await locate(picked[i].title, picked[i].artist).catch(() => null);
          located[i] = hit;
          if (hit) foundIds.add(hit.id);
        }
      };
      await Promise.all(Array.from({length: Math.min(PARALLEL, picked.length)}, worker));
      const seen = new Set<number>(), tracks: SuggestedTrack[] = [];
      picked.forEach((t, i) => {
        const hit = located[i];
        if (!hit || seen.has(hit.id) || tracks.length >= count) return;
        seen.add(hit.id);
        const mine = liked.get(foldTheme(t.artist));
        tracks.push({...hit, why: `dans ${grouped(t.n)} des ${grouped(size)} playlists « ${label} »` + (mine !== undefined ? (mine > 0 ? `, et tu as déjà aimé ${mine} titre${mine > 1 ? 's' : ''} de ${t.artist}` : `, et tu suis ${t.artist}`) : '')});
      });
      if (tracks.length < 4) return null;
      const mine = tracks.filter(t => liked.has(foldTheme(t.artist.name))).length;
      // Phrase dite à voix haute : courte (retour d'Ethan). Le lien avec ses goûts n'est dit que s'il existe.
      const about = mine ? ` ${mine} ${mine > 1 ? 'viennent' : 'vient'} d'artistes que tu écoutes déjà.` : '';
      log(`thèmes : « ${theme} » → « ${key} » (${size} playlists), ${tracks.length} titres`);
      return {source: 'playlists', title: `Playlist ${label}`, why: `Sur ${spokenCount(idx.playlists)} playlists Deezer, ${grouped(size)} parlent ${of(label)} : voici les titres qui y reviennent le plus.${about}`, tracks};
    },
    /**
     * Pré-remplissage (themes-prefill.ts) : retrouve sur Deezer les `rows` premiers titres de ce thème et les garde dans
     * le cache, pour que la démo n'attende pas la recherche. Rend [titres retrouvés, titres cherchés], ou null hors index.
     */
    async warm(theme: string, rows = 30): Promise<[number, number] | null> {
      const idx = await load();
      const key = idx ? keyOf(idx, theme) : null;
      if (!idx || !key) return null;
      let found = 0, tried = 0;
      for (const [i] of idx.keys[key][1].slice(0, rows)) {
        const [title, artist] = idx.tracks[i] || [];
        if (!title || !artist) continue;
        tried++;
        if (await locate(title, artist).catch(() => null)) found++;
      }
      return [found, tried];
    },
    /** Pour les tests : attend la fin de l'écriture du cache. */
    flushed: () => writing,
  };
}

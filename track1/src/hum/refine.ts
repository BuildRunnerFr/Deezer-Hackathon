// Précision dite à voix haute (« plutôt un funk brésilien récent ») : on resserre la recherche, seulement parmi des titres Deezer.
// Avec ANTHROPIC_API_KEY : Claude Haiku et trois outils Deezer (3 appels au plus) choisit le top 3, chaque choix justifié par une ligne
// fondée sur ces données. Sans clé, ou si l'appel échoue : reclassement déterministe à partir des mots du texte et d'une recherche Deezer.
import type {Candidate, Deezer, TrackInfo} from './contracts.ts';

export type Refined = Candidate & {why: string};
export type RefineResult = {candidates: Refined[]; found: boolean; why: string; engine: 'claude' | 'rules'};
export type RefineDeps = {deezer: Deezer; apiKey?: string; fetch?: typeof fetch; now?: () => Date};

export const FOUND_THRESHOLD = 0.75; // même seuil que /api/hum : en dessous, on n'affirme pas avoir trouvé
export const MODEL = 'claude-haiku-5-5';
const MAX_TOOL_CALLS = 3;
const TOP = 3;

// lyrics : paroles chantées (transcription approximative) quand la personne a chanté au lieu de fredonner. Avec une clé, Claude
// devine le titre à partir des paroles ; sans clé, recherche Deezer libre avec ces mots.
export async function refine(text: string, candidates: Candidate[], deps: RefineDeps, lyrics = ''): Promise<RefineResult> {
  const pool = candidates.filter(c => Number.isInteger(c.trackId) && c.trackId > 0);
  if (deps.apiKey) {
    try {
      const result = await refineWithClaude(text, pool, deps, lyrics);
      if (result.candidates.length) return result;
    } catch {} // jamais le détail de l'erreur : il pourrait contenir l'en-tête de la requête
  }
  return refineWithRules(text, pool, deps, lyrics);
}

// --- Avec Claude ---
const TOOLS = [
  {name: 'deezer_search', description: "Recherche de titres dans le catalogue Deezer (texte libre : titre, artiste, genre, année). Renvoie jusqu'à 10 titres avec leur identifiant Deezer.",
    input_schema: {type: 'object', properties: {query: {type: 'string'}}, required: ['query']}},
  {name: 'deezer_track', description: "Fiche d'un titre Deezer : date de sortie, artiste, contributeurs, nombre de fans de l'artiste, genre de l'album.",
    input_schema: {type: 'object', properties: {id: {type: 'integer'}}, required: ['id']}},
  {name: 'deezer_related', description: "Artistes proches d'un artiste Deezer (identifiant d'artiste), avec leur nombre de fans.",
    input_schema: {type: 'object', properties: {artistId: {type: 'integer'}}, required: ['artistId']}},
];

const SYSTEM = `Tu aides à retrouver un titre qu'une personne a fredonné. Tu reçois des candidats (titres Deezer) et la précision qu'elle a dite à voix haute.
Tu peux aussi recevoir des paroles chantées (transcription approximative, parfois sans précision) : devine le titre à partir de ces paroles et vérifie-le avec deezer_search avant de le proposer.
Tu peux appeler au plus ${MAX_TOOL_CALLS} outils Deezer. Ne propose QUE des identifiants de titres vus dans les candidats ou renvoyés par les outils.
Attention : Deezer classe mal certains genres (un funk brésilien peut être rangé en « Rap/Hip Hop »). Fie-toi d'abord à la date de sortie, à l'artiste et à la langue du titre, ensuite au genre.
Réponds pour finir par un seul objet JSON, sans autre texte : {"top":[{"trackId":123,"confidence":0.0,"why":"une ligne en français fondée sur les données Deezer (date, artiste, genre…)"}]} avec au plus ${TOP} titres, du plus probable au moins probable. confidence entre 0 et 1.`;

type Message = {role: 'user' | 'assistant'; content: any};

async function refineWithClaude(text: string, pool: Candidate[], deps: RefineDeps, lyrics: string): Promise<RefineResult> {
  const seen = new Map<number, TrackInfo | Candidate>(pool.map(c => [c.trackId, c]));
  const remember = (t: TrackInfo | null) => {if (t && Number.isInteger(t.trackId) && t.trackId > 0) seen.set(t.trackId, {...seen.get(t.trackId), ...t});};
  const messages: Message[] = [{role: 'user', content: JSON.stringify({precision: text, ...(lyrics ? {paroles: lyrics} : {}), candidats: pool.map(({trackId, title, artist, confidence}) => ({trackId, title, artist, confidence}))})}];
  let calls = 0;
  for (let turn = 0; turn <= MAX_TOOL_CALLS; turn++) {
    const exhausted = calls >= MAX_TOOL_CALLS;
    const reply = await callClaude(deps, {model: MODEL, max_tokens: 1024, system: SYSTEM, tools: TOOLS, tool_choice: exhausted ? {type: 'none'} : {type: 'auto'}, messages});
    const content: any[] = Array.isArray(reply?.content) ? reply.content : [];
    const uses = content.filter(b => b.type === 'tool_use');
    if (!uses.length) return fromAnswer(content.filter(b => b.type === 'text').map(b => b.text).join('\n'), seen, deps);
    messages.push({role: 'assistant', content});
    const results = [];
    for (const use of uses) {
      let output: unknown;
      if (calls >= MAX_TOOL_CALLS) output = {error: 'limite de 3 appels atteinte, réponds maintenant'};
      else {
        calls++;
        try {
          if (use.name === 'deezer_search') {const r = await deps.deezer.search(String(use.input?.query || '')); r.forEach(remember); output = r;}
          else if (use.name === 'deezer_track') {const r = await deps.deezer.trackDetails(Number(use.input?.id)); remember(r); output = r || {error: 'titre inconnu chez Deezer'};}
          else if (use.name === 'deezer_related') output = await deps.deezer.related(Number(use.input?.artistId));
          else output = {error: 'outil inconnu'};
        } catch {output = {error: 'Deezer ne répond pas'};}
      }
      results.push({type: 'tool_result', tool_use_id: use.id, content: JSON.stringify(output)});
    }
    messages.push({role: 'user', content: results});
  }
  throw new Error('no_answer');
}

async function callClaude(deps: RefineDeps, body: unknown): Promise<any> {
  const response = await (deps.fetch || fetch)('https://api.anthropic.com/v1/messages', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: {'content-type': 'application/json', 'x-api-key': deps.apiKey!, 'anthropic-version': '2023-06-01'},
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error('claude_http_' + response.status);
  return response.json();
}

async function fromAnswer(answer: string, seen: Map<number, TrackInfo | Candidate>, deps: RefineDeps): Promise<RefineResult> {
  const match = /\{[\s\S]*\}/.exec(answer);
  const top: any[] = match ? JSON.parse(match[0])?.top || [] : [];
  const out: Refined[] = [];
  for (const item of top) {
    const id = Number(item?.trackId);
    const known = seen.get(id);
    if (!known || out.some(c => c.trackId === id)) continue; // identifiant inventé ou en double : écarté
    let info: Partial<TrackInfo> = known;
    if (!info.title || !info.artist) info = {...info, ...(await deps.deezer.track(id).catch(() => null))};
    if (!info.title) continue;
    out.push({
      trackId: id, title: info.title!, artist: info.artist || '', artistId: info.artistId, cover: info.cover,
      confidence: clamp(Number(item.confidence)), source: (known as Candidate).source || 'acr', why: String(item.why || '').slice(0, 240),
    });
    if (out.length === TOP) break;
  }
  return {candidates: out, found: (out[0]?.confidence ?? 0) >= FOUND_THRESHOLD, why: out[0]?.why || '', engine: 'claude'};
}

// --- Sans clé : règles déterministes ---
export type Hints = {years: number[]; recent: boolean; old: boolean; voice?: 'homme' | 'femme'; genres: string[]; languages: string[]};

// Mots-clés de genre : forme dite → mots à chercher dans le genre Deezer de l'album ou à envoyer à la recherche.
const GENRES: [RegExp, string, string[]][] = [
  [/funk\s+(br[ée]silien|carioca|brasileiro)|baile\s*funk|funk\s+br\b/, 'funk brasileiro', ['funk', 'brazil', 'brésil', 'brasil']],
  [/\bfunk\b/, 'funk', ['funk']],
  [/\bdrill\b/, 'drill', ['drill', 'rap']],
  [/\brap\b|hip[\s-]?hop/, 'rap', ['rap', 'hip hop']],
  [/\bsamba\b|\bpagode\b/, 'samba', ['samba', 'brazil', 'brésil', 'brasil']],
  [/reggaeton|reggaet[oó]n/, 'reggaeton', ['reggaeton', 'latin']],
  [/\bafro/, 'afrobeats', ['afro', 'african']],
  [/r\s*&\s*b|rnb/, 'r&b', ['r&b', 'soul']],
  [/[ée]lectro|techno|house/, 'electro', ['electro', 'dance']],
  [/\brock\b/, 'rock', ['rock']],
  [/\bpop\b/, 'pop', ['pop']],
  [/\bjazz\b/, 'jazz', ['jazz']],
  [/vari[ée]t[ée]|chanson fran[cç]aise/, 'variété française', ['variété', 'chanson']],
];
const LANGUAGES: [RegExp, string][] = [
  [/br[ée]sil|portugais|brasileiro|carioca/, 'pt'], [/espagnol|latino|latin/, 'es'], [/anglais|\buk\b|am[ée]ricain/, 'en'], [/fran[cç]ais/, 'fr'],
];

export function parseHints(text: string): Hints {
  const t = text.toLowerCase();
  const years = [...t.matchAll(/\b(19[5-9]\d|20[0-4]\d)\b/g)].map(m => Number(m[1]));
  for (const m of t.matchAll(/ann[ée]es\s+(19)?([5-9]0|20|10|00)\b/g)) {
    const d = Number(m[2]); const decade = m[1] ? 1900 + d : d >= 50 ? 1900 + d : 2000 + d;
    for (let y = decade; y < decade + 10; y++) years.push(y);
  }
  const genres: string[] = [];
  for (const [re, name] of GENRES) if (re.test(t) && !(name === 'funk' && genres.includes('funk brasileiro'))) genres.push(name);
  return {
    years, genres,
    recent: /r[ée]cent|nouveau|nouvelle|dernier|derni[èe]re|cette ann[ée]e|sorti r[ée]cemment|actuel/.test(t),
    old: /\bancien|\bvieux|\bvieille|classique|r[ée]tro/.test(t),
    voice: /voix (d'|de )?(homme|masculine)|chanteur\b|rappeur\b/.test(t) ? 'homme' : /voix (de )?(femme|f[ée]minine)|chanteuse|rappeuse/.test(t) ? 'femme' : undefined,
    languages: LANGUAGES.filter(([re]) => re.test(t)).map(([, l]) => l),
  };
}

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

async function refineWithRules(text: string, pool: Candidate[], deps: RefineDeps, lyrics = ''): Promise<RefineResult> {
  const hints = parseHints(text);
  const year = (deps.now?.() || new Date()).getFullYear();
  // La recherche Deezer : genres et années dits, sinon le texte tel quel (aucune recherche sans précision).
  const query = [...hints.genres, ...(hints.years.length && hints.years.length <= 2 ? hints.years : [])].join(' ') || text.slice(0, 80);
  const searched = query ? await deps.deezer.search(query, 10).catch(() => [] as TrackInfo[]) : [];
  const fromSearch = new Set(searched.map(t => t.trackId));
  // Paroles chantées : recherche Deezer libre avec les premiers mots.
  const lyricsWords = plain(lyrics).split(' ').filter(Boolean);
  const lyricsQuery = lyricsWords.slice(0, 8).join(' ');
  const byLyrics = lyricsQuery ? await deps.deezer.search(lyricsQuery, 10).catch(() => [] as TrackInfo[]) : [];
  const fromLyrics = new Set(byLyrics.map(t => t.trackId));
  const entries = new Map<number, {base: number; info: Partial<TrackInfo>; source: Candidate['source']}>();
  for (const c of pool) entries.set(c.trackId, {base: c.confidence, info: c, source: c.source});
  for (const t of [...byLyrics, ...searched]) if (!entries.has(t.trackId)) entries.set(t.trackId, {base: 0, info: t, source: 'acr'});

  const scored: Refined[] = [];
  for (const [id, entry] of [...entries].slice(0, 15)) {
    const info: Partial<TrackInfo> = {...entry.info, ...(await deps.deezer.trackDetails(id).catch(() => null))};
    if (!info.title) continue; // pas confirmé chez Deezer
    const released = Number((info.releaseDate || '').slice(0, 4)) || undefined;
    const genreText = (info.genres || []).join(' ').toLowerCase(); // genre de l'album seulement, jamais le titre
    const reasons: string[] = [];
    // La précision resserre le fredonnement : un titre déjà entendu garde l'avantage sur un simple résultat de recherche.
    let score = entry.base > 0 ? 0.2 + entry.base * 0.5 : 0;
    if (entry.base > 0) reasons.push(`proche du fredonnement (${Math.round(entry.base * 100)} %)`);
    if (released && hints.years.includes(released)) {score += 0.3; reasons.push(`sorti en ${released}`);}
    if (released && hints.recent && released >= year - 3) {score += 0.3; reasons.push(`sorti en ${released}, donc récent`);}
    if (released && hints.old && released <= year - 15) {score += 0.2; reasons.push(`sorti en ${released}, donc ancien`);}
    const genre = GENRES.find(([, name, words]) => hints.genres.includes(name) && words.some(w => genreText.includes(w)));
    if (genre) {score += 0.15; reasons.push(`genre Deezer « ${(info.genres || [])[0]} »`);}
    if (fromSearch.has(id)) {score += 0.1; reasons.push(`trouvé par la recherche Deezer « ${query} »`);}
    const titleWords = plain(info.title.replace(/\([^)]*\)|\[[^\]]*\]|\s[-–—]\s.*$/g, ''));
    if (titleWords && ` ${lyricsWords.join(' ')} `.includes(` ${titleWords} `)) {score += 0.3; reasons.push(`le titre « ${info.title} » est dans les paroles chantées`);}
    if (fromLyrics.has(id)) {score += 0.25; reasons.push(`trouvé par la recherche Deezer des paroles « ${lyricsQuery} »`);}
    scored.push({
      trackId: id, title: info.title, artist: info.artist || '', artistId: info.artistId, cover: info.cover,
      confidence: clamp(score), source: entry.source, why: `${info.title} (${info.artist}) : ${reasons.join(', ') || 'aucun indice de la précision ne correspond'}.`,
    });
  }
  scored.sort((a, b) => b.confidence - a.confidence);
  const top = scored.slice(0, TOP);
  return {candidates: top, found: (top[0]?.confidence ?? 0) >= FOUND_THRESHOLD, why: top[0]?.why || 'Rien chez Deezer ne correspond à cette précision.', engine: 'rules'};
}

const clamp = (x: number) => Number.isFinite(x) ? Math.max(0, Math.min(1, Math.round(x * 100) / 100)) : 0;

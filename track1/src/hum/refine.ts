// Précision dite à voix haute (« plutôt un funk brésilien récent ») : on resserre la recherche, seulement parmi des titres Deezer.
// Avec GEMINI_API_KEY : Gemini en 2 appels au plus (1. il propose jusqu'à 3 recherches Deezer ; 2. il choisit le top 3 parmi les
// résultats et les candidats, avec une ligne `why` fondée sur ces données), le tout en 4 s au plus.
// Sans clé, après 4 s, ou si l'appel échoue : reclassement déterministe à partir des mots du texte et d'une recherche Deezer.
import type {Candidate, Deezer, TrackInfo} from './contracts.ts';
import {geminiKeyOf, type GeminiCache, type Limiter} from './gemini-guard.ts';

export type Refined = Candidate & {why: string};
// ask : question courte que la voix pose quand la précision est vague (ni artiste, ni titre, ni paroles reconnaissables).
export type RefineResult = {candidates: Refined[]; found: boolean; why: string; engine: 'gemini' | 'rules'; ask?: string};
export const ASK_VAGUE = "Tu te souviens de l'artiste ou d'un mot des paroles ?";
const askOf = (q: unknown) => typeof q === 'string' && q.trim().endsWith('?') && q.trim().length <= 120 ? q.trim() : ASK_VAGUE;
// limiter et cache : gemini-guard.ts ; la route les fournit, les appels directs (tests) peuvent s'en passer.
export type RefineDeps = {deezer: Deezer; geminiKey?: string; models?: string[]; fetch?: typeof fetch; now?: () => Date; timeoutMs?: number; limiter?: Limiter; cache?: GeminiCache};

export const FOUND_THRESHOLD = 0.75; // même seuil que /api/hum : en dessous, on n'affirme pas avoir trouvé
// Modèle par défaut : le seul fiable en offre gratuite (comme le cerveau du lot voix). GEMINI_MODELS (noms séparés par des virgules) le remplace.
export const DEFAULT_MODELS = ['gemini-3.5-flash-lite'];
export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
export const GEMINI_TIMEOUT_MS = 4000;
const MAX_QUERIES = 3;
const TOP = 3;

export const modelsFromEnv = (value?: string) => (value || '').split(',').map(m => m.trim()).filter(Boolean);

// lyrics : paroles chantées (transcription approximative) quand la personne a chanté au lieu de fredonner. Avec une clé, Gemini
// devine le titre à partir des paroles ; sans clé, recherche Deezer libre avec ces mots.
export async function refine(text: string, candidates: Candidate[], deps: RefineDeps, lyrics = ''): Promise<RefineResult> {
  const pool = candidates.filter(c => Number.isInteger(c.trackId) && c.trackId > 0);
  if (deps.geminiKey) {
    const ms = deps.timeoutMs ?? GEMINI_TIMEOUT_MS;
    const deadline = Date.now() + ms;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        refineWithGemini(text, pool, deps, lyrics, deadline),
        new Promise<never>((_, reject) => {timer = setTimeout(() => reject(new Error('gemini_timeout')), ms);}),
      ]);
      if (result.candidates.length || result.ask) return result; // une question vaut mieux qu'un reclassement à l'aveugle
    } catch {} // jamais le détail de l'erreur : il pourrait contenir l'en-tête de la requête
    finally {clearTimeout(timer);}
  }
  return refineWithRules(text, pool, deps, lyrics);
}

// --- Avec Gemini ---
// Principe : les candidats viennent de la mélodie fredonnée, la bonne réponse est très probablement parmi eux. La précision décrit
// le style, l'époque, la langue ou la voix, PAS le titre. Étape 1 : Gemini reclasse les candidats enrichis (genre, date, fans…),
// sans aucune recherche. Étape 2, seulement si aucun ne correspond : recherches Deezer d'artistes ou de style ; un titre nouveau
// (jamais vu par ACRCloud ni par le moteur local) passe après les candidats, sous le seuil « trouvé ».
const SYSTEM = `Tu aides à retrouver un titre qu'une personne a fredonné ou chanté. Les candidats viennent de la reconnaissance de sa MÉLODIE : la bonne réponse est très probablement parmi eux.
Sa précision dite à voix haute décrit le style, l'époque, la langue, le pays ou la voix du morceau, presque jamais son titre.
Règle absolue : ne choisis ni ne propose JAMAIS un morceau parce que son titre ou son nom d'artiste contient les mots de la précision (« rap français » ne désigne pas un morceau intitulé « Rap français »).
Juge avec les données Deezer : genre de l'album, date de sortie, artiste et ce que tu sais de lui (pays, langue), nombre de fans. Deezer classe mal certains genres (un funk brésilien peut être rangé en « Rap/Hip Hop »).
La précision vient d'une transcription vocale qui peut être PHONÉTIQUEMENT FAUSSE, surtout pour les noms d'artistes (« cobaladé » peut être « Koba LaD », « un site Niska » peut être « un son de Niska ») : corrige les noms d'artistes que tu reconnais.
Réponds uniquement par un objet JSON, sans autre texte.`;
const ASK_RERANK = `Étape 1 :
- "artistes" : les artistes nommés dans la précision ou les paroles, avec leur nom corrigé tel qu'il s'écrit sur Deezer (liste vide si aucun) ;
- "paroles_devinees" : si le texte ressemble à des paroles chantées ou rappées, ou cite un titre, les titres que tu reconnais [{"titre":"…","artiste":"…"}] (vide sinon) ;
- reclasse les candidats selon la précision ; "match" vaut true si au moins un candidat correspond à la précision.
Si aucun ne correspond, "queries" donne jusqu'à ${MAX_QUERIES} recherches Deezer d'ARTISTES (artist:"…") ou de mots-clés de style ; jamais le texte de la précision comme titre.
- si la précision ne décrit qu'une humeur ou un thème (ni artiste, ni titre, ni paroles reconnaissables), ne garde dans "top" que les candidats que tu peux justifier par cette humeur avec leurs données (sinon "top" vide), et donne dans "question" une question courte en français pour aider à retrouver le morceau (par exemple sur l'artiste ou un mot des paroles).
Format : {"artistes":[],"paroles_devinees":[],"question":"","match":true,"top":[{"trackId":123,"confidence":0.0,"why":"une ligne en français fondée sur ces données (genre, date, artiste…)"}],"queries":[]} ; au plus ${TOP} titres, confidence entre 0 et 1.`;
const ASK_TOP = `Étape 2 : voici les résultats des recherches Deezer. Choisis au plus ${TOP} titres parmi les candidats et ces résultats UNIQUEMENT (identifiants vus ici), du plus probable au moins probable,
toujours sans jamais retenir un morceau parce que son titre contient les mots de la précision.
Format : {"top":[{"trackId":123,"confidence":0.0,"why":"une ligne en français fondée sur ces données Deezer"}]} ; confidence entre 0 et 1.`;
// Un titre que la mélodie n'a pas fait remonter ne peut pas être déclaré « trouvé ».
export const UNHEARD_MAX_CONFIDENCE = 0.6;

type Part = {text?: string};
type Content = {role: 'user' | 'model'; parts: Part[]};

// Un appel avec le premier modèle qui répond : HTTP en erreur (503 saturé, 429 quota, modèle retiré) ou réponse vide → modèle suivant.
// `about` : ce qui définit la question (textes, identifiants) ; la même question reçoit la réponse gardée, sans requête.
async function generate(deps: RefineDeps, contents: Content[], deadline: number, about: string[]): Promise<{text: string; contents: Content[]}> {
  const key = geminiKeyOf(...about);
  const cached = deps.cache?.get(key);
  if (cached !== undefined) return {text: cached, contents: [...contents, {role: 'model', parts: [{text: cached}]}]};
  const models = deps.models?.length ? deps.models : DEFAULT_MODELS;
  let last: unknown = new Error('no_model');
  for (const model of models) {
    if (!/^[a-z0-9][a-z0-9.-]{2,60}$/.test(model)) continue;
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    if (deps.limiter && !deps.limiter.tryTake()) {last = new Error('gemini_rate_limited'); break;} // repli local, sans attendre
    try {
      const response = await (deps.fetch || fetch)(`${GEMINI_URL}${model}:generateContent`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(remaining),
        headers: {'x-goog-api-key': deps.geminiKey!, 'Content-Type': 'application/json'},
        body: JSON.stringify({
          systemInstruction: {parts: [{text: SYSTEM}]}, contents,
          generationConfig: {temperature: 0.2, maxOutputTokens: 500, responseMimeType: 'application/json'},
        }),
      });
      if (response.status === 429) deps.limiter?.refused();
      if (!response.ok) {last = new Error(`model_${response.status}`); continue;}
      const data: any = await response.json();
      const content = data?.candidates?.[0]?.content;
      const text = Array.isArray(content?.parts) ? content.parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('') : '';
      if (!text.trim()) {last = new Error('model_empty'); continue;}
      deps.cache?.set(key, text);
      return {text, contents: [...contents, {role: 'model', parts: content.parts}]}; // renvoyé tel quel au tour suivant
    } catch (error) {last = error;}
  }
  throw last;
}

function parseJson(text: string): any {
  const match = /\{[\s\S]*\}/.exec(text);
  if (!match) throw new Error('no_json');
  return JSON.parse(match[0]);
}

const describeTrack = (t: Partial<TrackInfo> & {trackId: number}) => ({
  trackId: t.trackId, titre: t.title, artiste: t.artist, date: t.releaseDate ?? null, rang: t.rank ?? null,
  ...(t.genres?.length ? {genre_album: t.genres.join(', ')} : {}), ...(t.fans ? {fans_artiste: t.fans} : {}),
  ...(t.contributors?.length ? {contributeurs: t.contributors.slice(0, 4)} : {}),
});
const MAX_ENRICHED = 5;

async function refineWithGemini(text: string, pool: Candidate[], deps: RefineDeps, lyrics: string, deadline: number): Promise<RefineResult> {
  const heard = new Set(pool.map(c => c.trackId)); // vus par ACRCloud ou par le moteur local
  const seen = new Map<number, Partial<TrackInfo> & Partial<Candidate>>();
  const enriched = await Promise.all(pool.slice(0, MAX_ENRICHED).map(async c => ({...c, ...(await deps.deezer.trackDetails(c.trackId).catch(() => null)), confidence: c.confidence, source: c.source})));
  for (const c of enriched) seen.set(c.trackId, c);
  const candidats = enriched.map(c => ({...describeTrack(c as TrackInfo), proximite_melodie: c.confidence}));
  const first: Content = {role: 'user', parts: [{text: `${JSON.stringify({precision: text, ...(lyrics ? {paroles: lyrics} : {}), candidats})}\n${ASK_RERANK}`}]};
  const about = [text, lyrics, enriched.map(c => c.trackId).sort().join(' ')];
  const one = await generate(deps, [first], deadline, ['preciser', ...about]);
  const step1 = parseJson(one.text);
  // Étape 1 : seulement des candidats entendus.
  const reranked = await fromAnswer((step1?.top || []).filter((x: any) => heard.has(Number(x?.trackId))), seen, deps);
  // Artistes nommés ou paroles reconnues : on fusionne leurs morceaux Deezer avec le reclassement, sans s'arrêter à celui-ci.
  const strings = (v: unknown, n: number) => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string' && x.trim().length > 1).map(x => x.trim().slice(0, 80)).slice(0, n);
  const artists = strings(step1?.artistes, 3);
  const guesses = (Array.isArray(step1?.paroles_devinees) ? step1.paroles_devinees : []).slice(0, 2)
    .map((g: any) => ({title: String(g?.titre || '').trim().slice(0, 100), artist: String(g?.artiste || '').trim().slice(0, 80)})).filter((g: {title: string}) => g.title);
  if (artists.length || guesses.length) {
    const [named, verified] = await Promise.all([namedArtistTracks(artists, deps), verifyGuesses(guesses, deps)]);
    if (named.tracks.length || verified.length) return mergeNamed(named, verified, reranked.candidates, enriched, heard);
  }
  // Précision vague (ni artiste, ni titre, ni paroles) : pas de « trouvé » sans question, et pas de recherche à l'aveugle.
  const vague = !artists.length && !guesses.length;
  const withAsk = (r: RefineResult): RefineResult => (!r.found && vague ? {...r, ask: askOf(step1?.question)} : r);
  if (step1?.match !== false && reranked.candidates.length) return withAsk(reranked);

  // Étape 2 : aucun candidat ne correspond → recherches d'artistes ou de style.
  const queries: string[] = (step1?.queries || []).filter((q: unknown) => typeof q === 'string' && q.trim()).map((q: string) => q.trim().slice(0, 120)).slice(0, MAX_QUERIES);
  if (!queries.length) return withAsk({...reranked, found: false, why: reranked.why || 'Cette précision ne suffit pas à départager les pistes.'});
  const results: TrackInfo[] = [];
  for (const q of queries) {
    for (const t of await deps.deezer.search(q, 10).catch(() => [] as TrackInfo[])) {
      if (!Number.isInteger(t.trackId) || t.trackId <= 0) continue; // sons Deezer seulement
      results.push(t);
      if (!seen.has(t.trackId)) seen.set(t.trackId, {...t, source: 'acr'});
    }
  }
  const second: Content = {role: 'user', parts: [{text: `${JSON.stringify({recherches: queries, resultats: results.map(describeTrack)})}\n${ASK_TOP}`}]};
  const two = await generate(deps, [...one.contents, second], deadline, ['preciser 2', ...about, queries.join(' | ')]);
  const picked = await fromAnswer(parseJson(two.text)?.top || [], seen, deps);
  // Un titre nouveau ne ressemble pas forcément à la mélodie : il passe après les candidats entendus, sous le seuil « trouvé ».
  const ordered = [
    ...picked.candidates.filter(c => heard.has(c.trackId)),
    ...picked.candidates.filter(c => !heard.has(c.trackId)).map(c => ({...c, confidence: Math.min(c.confidence, UNHEARD_MAX_CONFIDENCE)})),
  ];
  return withAsk({candidates: ordered, found: (ordered[0]?.confidence ?? 0) >= FOUND_THRESHOLD && heard.has(ordered[0].trackId), why: ordered[0]?.why || '', engine: 'gemini'});
}

// --- Artistes cités et paroles reconnues ---
const titleKey = (title: string) => plain(title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–—]\s/)[0]);
// Est-ce que `name` est crédité sur ce titre (artiste principal, contributeurs, ou « feat. » dans le titre) ?
export function credits(t: Partial<TrackInfo>, name: string): boolean {
  const n = plain(name);
  if (!n) return false;
  return [t.artist || '', ...(t.contributors || [])].some(a => plain(a) === n) || ` ${plain(t.title || '')} `.includes(` ${n} `);
}

type Named = {artists: string[]; tracks: (TrackInfo & {all: boolean})[]};
// Pour chaque artiste cité : identifiant Deezer (/search/artist), ses morceaux (/artist/{id}/top?limit=50), et une recherche
// artist:"A" "B" pour les collaborations. En premier, les morceaux où TOUS les artistes cités sont crédités.
async function namedArtistTracks(names: string[], deps: RefineDeps): Promise<Named> {
  const found = (await Promise.all(names.map(n => deps.deezer.searchArtist(n).then(r => r[0]).catch(() => undefined)))).filter((a): a is NonNullable<typeof a> => Boolean(a));
  const artists = [...new Map(found.map(a => [a.artistId, a])).values()];
  if (!artists.length) return {artists: [], tracks: []};
  const lists = await Promise.all([
    ...artists.map(a => deps.deezer.artistTop(a.artistId, 50).catch(() => [] as TrackInfo[])),
    artists.length > 1 ? deps.deezer.search(`artist:"${artists[0].name}" "${artists[1].name}"`, 25).catch(() => [] as TrackInfo[]) : Promise.resolve([] as TrackInfo[]),
  ]);
  const byId = new Map<number, TrackInfo>();
  for (const t of lists.flat()) if (Number.isInteger(t.trackId) && t.trackId > 0 && !byId.has(t.trackId)) byId.set(t.trackId, t);
  const tracks = [...byId.values()].map(t => ({...t, all: artists.every(a => credits(t, a.name))}));
  // Une seule version par titre (la plus écoutée), tous crédités d'abord, puis par rang.
  const best = new Map<string, TrackInfo & {all: boolean}>();
  for (const t of tracks) {
    const k = titleKey(t.title);
    const prev = best.get(k);
    if (!prev || Number(t.all) > Number(prev.all) || (t.all === prev.all && (t.rank ?? 0) > (prev.rank ?? 0))) best.set(k, t);
  }
  const sorted = [...best.values()].sort((a, b) => Number(b.all) - Number(a.all) || (b.rank ?? 0) - (a.rank ?? 0));
  return {artists: artists.map(a => a.name), tracks: sorted};
}

// Titres devinés à partir des paroles : gardés seulement s'ils existent chez Deezer (même titre normalisé, artiste concordant).
export async function verifyGuesses(guesses: {title: string; artist: string}[], deps: RefineDeps): Promise<TrackInfo[]> {
  const out: TrackInfo[] = [];
  for (const g of guesses) {
    const q = g.artist ? `artist:"${g.artist.replace(/"/g, '')}" track:"${g.title.replace(/"/g, '')}"` : `track:"${g.title.replace(/"/g, '')}"`;
    const results = await deps.deezer.search(q, 10).catch(() => [] as TrackInfo[]);
    const hit = results.filter(t => titleKey(t.title) === titleKey(g.title) && (!g.artist || credits(t, g.artist) || plain(t.artist).includes(plain(g.artist))))
      .sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0))[0];
    if (hit && !out.some(t => t.trackId === hit.trackId)) out.push(hit);
  }
  return out;
}

function mergeNamed(named: Named, verified: TrackInfo[], reranked: Refined[], enriched: Candidate[], heard: Set<number>): RefineResult {
  const out: Refined[] = [];
  const push = (t: Partial<TrackInfo> & {trackId: number}, confidence: number, why: string, source: Candidate['source'] = 'acr') => {
    if (out.some(c => c.trackId === t.trackId) || !t.title) return;
    const wasHeard = heard.has(t.trackId);
    out.push({
      trackId: t.trackId, title: t.title, artist: t.artist || '', artistId: t.artistId, cover: t.cover,
      confidence: clamp(wasHeard ? confidence : Math.min(confidence, UNHEARD_MAX_CONFIDENCE)), source, why,
    });
  };
  const fromPool = (id: number) => enriched.find(c => c.trackId === id);
  const who = named.artists.join(' et ');
  for (const t of named.tracks.filter(t => t.all)) {
    const pool = fromPool(t.trackId);
    push(t, pool ? Math.max(0.85, pool.confidence) : 0.6, `${t.title} : ${named.artists.length > 1 ? `${who} y sont tous crédités` : `un titre de ${who}`}${t.releaseDate ? `, sorti en ${t.releaseDate.slice(0, 4)}` : ''}${pool ? ', et proche de la mélodie' : ''}.`, pool?.source);
  }
  for (const t of verified) push(t, 0.6, `${t.title} (${t.artist}) : reconnu dans les paroles chantées et trouvé chez Deezer.`);
  for (const c of reranked) push(c, c.confidence, c.why, c.source);
  for (const t of named.tracks.filter(t => !t.all)) push(t, 0.4, `${t.title} (${t.artist}) : crédite une partie des artistes cités (${who}).`);
  const top = out.slice(0, TOP);
  return {candidates: top, found: Boolean(top[0]) && heard.has(top[0].trackId) && top[0].confidence >= FOUND_THRESHOLD, why: top[0]?.why || '', engine: 'gemini'};
}

async function fromAnswer(top: any[], seen: Map<number, Partial<TrackInfo> & Partial<Candidate>>, deps: RefineDeps): Promise<RefineResult> {
  const out: Refined[] = [];
  for (const item of Array.isArray(top) ? top : []) {
    const id = Number(item?.trackId);
    const known = seen.get(id);
    if (!known || out.some(c => c.trackId === id)) continue; // identifiant inventé ou en double : écarté
    let info: Partial<TrackInfo> = known;
    if (!info.title || !info.artist) info = {...info, ...(await deps.deezer.track(id).catch(() => null))};
    if (!info.title) continue;
    out.push({
      trackId: id, title: info.title!, artist: info.artist || '', artistId: info.artistId, cover: info.cover,
      confidence: clamp(Number(item.confidence)), source: known.source || 'acr', why: String(item.why || '').slice(0, 240),
    });
    if (out.length === TOP) break;
  }
  return {candidates: out, found: (out[0]?.confidence ?? 0) >= FOUND_THRESHOLD, why: out[0]?.why || '', engine: 'gemini'};
}

// Paroles chantées : Gemini propose au plus 2 titres, gardés seulement s'ils existent chez Deezer. Sans clé, en erreur ou
// trop lent : aucun titre. (La recherche dans l'index local des paroles, lyrics.ts, passe avant.)
const ASK_LYRICS = `Voici la transcription automatique, approximative, de paroles qu'une personne vient de chanter (elle peut contenir des fautes ou des mots parlés autour).
Quelles chansons existantes contiennent ces paroles ? Donne jusqu'à 3 hypothèses, de la plus probable à la moins probable, même incertaines (rap, pop, français ou non) ; chacune sera vérifiée dans le catalogue. Si ce ne sont pas des paroles mais une demande ou une conversation, rends une liste vide.
Format : {"paroles_devinees":[{"titre":"…","artiste":"…"}]}.`;
export async function guessByLyrics(lyrics: string, deps: RefineDeps): Promise<TrackInfo[]> {
  if (!deps.geminiKey || !lyrics.trim()) return [];
  const ms = deps.timeoutMs ?? GEMINI_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        const answer = await generate(deps, [{role: 'user', parts: [{text: `${JSON.stringify({paroles: lyrics.slice(0, 500)})}\n${ASK_LYRICS}`}]}], Date.now() + ms, ['paroles', lyrics.slice(0, 500)]);
        const guesses = (parseJson(answer.text)?.paroles_devinees || []).slice(0, 3)
          .map((g: any) => ({title: String(g?.titre || '').trim().slice(0, 100), artist: String(g?.artiste || '').trim().slice(0, 80)})).filter((g: {title: string}) => g.title);
        return verifyGuesses(guesses, deps);
      })(),
      new Promise<never>((_, reject) => {timer = setTimeout(() => reject(new Error('gemini_timeout')), ms);}),
    ]);
  } catch {return [];} // jamais le détail de l'erreur
  finally {clearTimeout(timer);}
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

// Le texte ressemble-t-il à un nom propre cité (majuscule hors début de phrase) ? Alors on le cherche quand même.
const isNamedLike = (text: string) => /\s[A-ZÀ-Ý][\wÀ-ÿ'-]+/.test(text.trim());
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

async function refineWithRules(text: string, pool: Candidate[], deps: RefineDeps, lyrics = ''): Promise<RefineResult> {
  const hints = parseHints(text);
  const year = (deps.now?.() || new Date()).getFullYear();
  // La recherche Deezer : genres et années dits, sinon le texte tel quel (aucune recherche sans précision).
  const vagueText = !hints.genres.length && !hints.years.length && !hints.recent && !hints.old && !hints.languages.length && !hints.voice && !isNamedLike(text);
  // Texte vague (« un son mélancolique qui parle d'amour ») : pas de recherche du texte brut, qui ne ramène que du bruit.
  const query = [...hints.genres, ...(hints.years.length && hints.years.length <= 2 ? hints.years : [])].join(' ') || (vagueText ? '' : text.slice(0, 80));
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
  const found = (top[0]?.confidence ?? 0) >= FOUND_THRESHOLD;
  // Sans indice exploitable (genre, époque, langue, voix) ni paroles : la voix pose une question plutôt que d'inventer.
  const vague = !lyrics && vagueText;
  return {candidates: top, found, why: top[0]?.why || 'Rien chez Deezer ne correspond à cette précision.', engine: 'rules', ...(!found && (vague || !top.length) ? {ask: ASK_VAGUE} : {})};
}

const clamp = (x: number) => Number.isFinite(x) ? Math.max(0, Math.min(1, Math.round(x * 100) / 100)) : 0;

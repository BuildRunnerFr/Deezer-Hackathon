// Routes du lot fredonnement (chargées par loadLotRoutes dans src/app.ts, qui a déjà vérifié l'origine des POST).
//   POST /api/hum         multipart, champ `audio` (WAV PCM 16 bits)
//        La reconnaissance musicale passe toujours d'abord (en parallèle de la transcription) :
//        - 1er candidat sûr (found) : { kind: 'hum', candidates (5 au plus), found: true, lyrics? } même si on a chanté des paroles ;
//        - rien de sûr et la transcription est une consigne (« plutôt un funk récent ») : { kind: 'speech', transcript, candidates, found: false } ;
//        Quand rien n'est sûr, la liste est complétée jusqu'à trois « peut-être » (atLeastThree) : jamais de réponse vide.
//        - rien de sûr mais des paroles chantées : refine() avec ces paroles → { kind: 'hum', candidates, found, why, lyrics } ;
//        - sinon { kind: 'hum', candidates, found: false }.
//   POST /api/hum/refine  multipart `audio` + champs `candidates` (JSON) et `lyrics`, ou JSON { text, candidates, lyrics? }
//        → { kind: 'refine', transcript, candidates (3 au plus, chacun avec `why`), found, why }
// ACRCloud, la mélodie locale, hum2song et la transcription tournent en parallèle. Seuls des identifiants de titres Deezer sortent.
// hum2song (serveur local facultatif, hum2song.ts) est un second avis : voir blendHum2song.
// Chaque réponse réussie est enregistrée dans <dépôt>/data/hum/cache/ ; HUM_DEMO=1 répond depuis ce cache d'abord.
// Chaque WAV reçu est aussi gardé avec sa réponse dans <dépôt>/data/hum/essais/ (calibrage du moteur de mélodies) ; HUM_SAVE=0 le coupe.
import type {IncomingMessage, ServerResponse} from 'node:http';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {decodeWav} from './wav.ts';
import {cacheDir, cacheKey, readCache, writeCache, essaisDir, saveTrial} from './cache.ts';
import {refine, parseHints, modelsFromEnv, guessByLyrics, verifyGuesses, FOUND_THRESHOLD, type RefineDeps, type RefineResult} from './refine.ts';
import {searchLyrics, lyricWords, rankLyrics, readLyricsCache, saveLyricsCache, type LyricHit, type FullLyrics} from './lyrics.ts';
import {searchDeezerText, stripRequests, type TextHit} from './lyrics-search.ts';
import {sharedLimiter, geminiCache} from './gemini-guard.ts';
import {SURE_RUN} from './lyrics.ts';
import {identifyWithHum2song, type Hum2songMatch} from './hum2song.ts';
import * as contracts from './contracts.ts';
import type {Candidate, Deezer, TrackInfo} from './contracts.ts';

// Confiance à partir de laquelle on dit « trouvé » (la voix annonce le titre) ; en dessous, la voix dit « je ne trouve pas »
// et invite à préciser. 0.75 : au-dessus des fredonnements approximatifs, en dessous d'une reconnaissance ACRCloud nette.
export {FOUND_THRESHOLD};
export const MAX_CANDIDATES = 5;
// Moteur local (petit index) : seulement en secours, quand ACRCloud est indisponible (erreur, délai, clés absentes) ou en mode
// HUM_DEMO. Si ACRCloud a répondu, même sans résultat, on ne lui ajoute pas les candidats locaux (ils remplissaient la liste
// avec toujours les mêmes titres, à tort « trouvés »).
export const ACR_TIMEOUT_MS = 10_000;
export const ACR_WEAK_MAX = 3;        // ACRCloud a répondu sans rien de sûr : au plus 3 candidats faibles, found:false
export const LOCAL_MARGIN = 0.15;     // en secours, le local ne dit « trouvé » qu'avec 0,15 d'avance sur le 2e

// Décide de la liste, de found et du moteur. acr = null : ACRCloud indisponible.
export function decide(acr: Candidate[] | null, local: Candidate[], demo: boolean): {list: Candidate[]; engine: 'acr' | 'local'; useLocal: boolean} {
  const useLocal = acr === null || demo;
  return {list: useLocal ? mergeCandidates([acr || [], local]) : mergeCandidates([acr!]), engine: acr?.length ? 'acr' : useLocal ? 'local' : 'acr', useLocal};
}
// startMs (passage fredonné dans le morceau complet) : seulement sur le 1er candidat, entier positif ou rien.
export function firstOnlyStart(list: Candidate[]): Candidate[] {
  return list.map(({startMs, ...c}, i) => (i === 0 && Number.isInteger(startMs) && startMs! >= 0 ? {...c, startMs} : c));
}
export function isFound(top: Candidate[]): boolean {
  const [first, second] = top;
  if (!first || first.confidence < FOUND_THRESHOLD) return false;
  if (first.source === 'acr') return true;
  return first.confidence - (second?.confidence ?? 0) >= LOCAL_MARGIN; // moteur local : marge nette sur le 2e
}
const MAX_BODY = 10 * 1024 * 1024; // 12 s de WAV stéréo 48 kHz ≈ 2,3 Mo

export type HumDeps = {
  identifyWithAcr(wav: Buffer): Promise<Candidate[]>;
  identifyWithMelody(samples: Float32Array, sampleRate: number, repoRoot: string): Promise<Candidate[]>;
  identifyWithHum2song(wav: Buffer, env: Record<string, string | undefined>): Promise<Hum2songMatch[]>;
  searchLyrics(text: string, repoRoot: string): Promise<LyricHit[]>;
  guessByLyrics(lyrics: string, deps: RefineDeps): Promise<TrackInfo[]>;
  transcribe(wav: Buffer, demoTranscript?: string): Promise<string>;
  deezer: Deezer;
  env: Record<string, string | undefined>;
  fetch?: typeof fetch;
  now?: () => Date;
};
const defaults: HumDeps = {
  identifyWithAcr: contracts.identifyWithAcr, identifyWithMelody: contracts.identifyWithMelody, identifyWithHum2song, searchLyrics, guessByLyrics,
  transcribe: contracts.transcribe, deezer: contracts.deezer, env: process.env,
};

class BadRequest extends Error {status: number; constructor(code: string, status = 400) {super(code); this.status = status;}}

// Vrais mots ou simple fredonnement ? On retire les syllabes d'air (« la la », « hmm », « tadada ») ; il reste au moins deux mots → une précision.
const HUM_SYLLABLE = /^(?:[lndtbpm][aiouye]+|h+m+|m+h*|a+h*|o+h*|e+u*h*|hum)+$/;
export function isSpeech(transcript: string): boolean {
  const words = transcript.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z']+/g) || [];
  return words.filter(w => w.replace(/'/g, '').length >= 2 && !HUM_SYLLABLE.test(w.replace(/'/g, ''))).length >= 2;
}

// Une consigne (précision) plutôt que des paroles : mots de style, d'époque, de voix, « c'était », « plutôt »…
const INSTRUCTION = /\b(c ?etait|plutot|non|pas (ca|celle|celui|cette)|genre|style|epoque|annees|voix|chanteu(r|se)|rappeu(r|se)|ressembl\w*|sorti\w*|cherche|un son|une chanson|le titre|morceau|recent|ancien|vieux)\b/;
export function isInstruction(transcript: string): boolean {
  if (!isSpeech(transcript)) return false;
  const h = parseHints(transcript);
  if (h.genres.length || h.years.length || h.recent || h.old || h.voice || h.languages.length) return true;
  return INSTRUCTION.test(transcript.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' '));
}

// Fusion sans doublons, uniquement des identifiants Deezer. Deux sources d'accord renforcent la confiance : 1 − (1−a)(1−b).
export function mergeCandidates(lists: Candidate[][]): Candidate[] {
  const byId = new Map<number, Candidate>();
  for (const c of lists.flat()) {
    if (!Number.isInteger(c?.trackId) || c.trackId <= 0) continue;
    const confidence = Math.max(0, Math.min(1, Number(c.confidence) || 0));
    const prev = byId.get(c.trackId);
    if (!prev) {byId.set(c.trackId, {...c, confidence}); continue;}
    const agreed = prev.source !== c.source ? 1 - (1 - prev.confidence) * (1 - confidence) : Math.max(prev.confidence, confidence);
    const best = confidence > prev.confidence ? c : prev;
    byId.set(c.trackId, {
      ...best, title: best.title || prev.title || c.title, artist: best.artist || prev.artist || c.artist,
      artistId: best.artistId ?? prev.artistId ?? c.artistId, cover: best.cover || prev.cover || c.cover, confidence: Math.round(agreed * 100) / 100,
    });
  }
  return [...byId.values()].sort((a, b) => b.confidence - a.confidence);
}

// Complète titre, artiste, artistId et pochette via l'API Deezer. Un identifiant que Deezer ne connaît pas est retiré ;
// Deezer injoignable : on garde le candidat s'il a déjà un titre et un artiste.
async function complete(list: Candidate[], deezer: Deezer): Promise<Candidate[]> {
  const out = await Promise.all(list.map(async c => {
    if (c.title && c.artist && c.artistId && c.cover) return c;
    let info;
    try {info = await deezer.track(c.trackId);} catch {return c.title && c.artist ? c : null;}
    if (!info) return null;
    return {...c, title: c.title || info.title, artist: c.artist || info.artist, artistId: c.artistId ?? info.artistId, cover: c.cover || info.cover};
  }));
  return out.filter((c): c is Candidate => Boolean(c));
}

// Même œuvre, plusieurs versions (« Menina de Vermelho - Epic Intro », « … (Sped Up) », « … (HUGEL Version) ») : ACRCloud peut
// reconnaître une reprise à 100 % alors que l'utilisateur cherche l'original. Clé d'œuvre = titre en minuscules, sans accents,
// sans ce qui est entre parenthèses ou crochets ni ce qui suit « - ».
export function workKey(title: string): string {
  return title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–—]\s/)[0].replace(/[^a-z0-9]+/g, ' ').trim();
}
const hasVersionSuffix = (title: string) => /\s[-–—]\s|\(|\[/.test(title);

// Dans chaque groupe d'une même œuvre, on garde la version d'origine : d'abord celle trouvée par le moteur local, sinon le plus
// grand `rank` Deezer (/track/{id}), sinon celle sans suffixe de version. Elle hérite de la meilleure confiance du groupe.
export async function keepOriginals(list: Candidate[], deezer: Deezer): Promise<Candidate[]> {
  const groups = new Map<string, Candidate[]>();
  for (const c of list) {const k = workKey(c.title) || `#${c.trackId}`; groups.set(k, [...(groups.get(k) || []), c]);}
  const out = await Promise.all([...groups.values()].map(async group => {
    if (group.length === 1) return group[0];
    const ranks = new Map(await Promise.all(group.map(async c => [c.trackId, (await deezer.track(c.trackId).catch(() => null))?.rank ?? -1] as const)));
    const [best] = [...group].sort((a, b) =>
      Number(b.source === 'local') - Number(a.source === 'local')
      || ranks.get(b.trackId)! - ranks.get(a.trackId)!
      || Number(hasVersionSuffix(a.title)) - Number(hasVersionSuffix(b.title))
      || b.confidence - a.confidence);
    return {...best, confidence: Math.max(...group.map(c => c.confidence))};
  }));
  return out.sort((a, b) => b.confidence - a.confidence);
}

// Extraits de 30 s : URL fraîche à chaque réponse (cache mémoire Deezer de 10 min), jamais écrite dans data/hum/cache.
type Reply = {candidates?: Candidate[]; [k: string]: unknown};
export function withoutPreviews<T extends Reply>(reply: T): T {
  return Array.isArray(reply.candidates) ? {...reply, candidates: reply.candidates.map(({preview: _drop, ...c}) => c)} : reply;
}
export async function withPreviews<T extends Reply>(reply: T, deezer: Deezer): Promise<T> {
  if (!Array.isArray(reply.candidates)) return reply;
  const candidates = await Promise.all(reply.candidates.map(async c => {
    const preview = (await deezer.track(c.trackId).catch(() => null))?.preview;
    return preview ? {...c, preview} : (({preview: _drop, ...rest}) => rest)(c);
  }));
  return {...reply, candidates};
}

// Version de référence : ACRCloud renvoie parfois la fiche d'une reprise (« Papaoutai » de Popin Seal au lieu de Stromae) et
// l'original n'est pas toujours parmi les candidats. Pour les premiers candidats, on cherche chez Deezer le même titre
// normalisé et, si une version est nettement plus écoutée (rank), on la met à la place en gardant la confiance.
export const REFERENCE_TOP = 3;             // candidats examinés
export const REFERENCE_RATIO = 3;           // « nettement » : rank au moins 3 fois plus grand…
export const REFERENCE_LOW = 100_000;       // …ou candidat sous 100 000…
export const REFERENCE_HIGH = 500_000;      // …et référence au-dessus de 500 000
export const REFERENCE_HUGE_RATIO = 20;     // titre générique : seulement si l'écart est énorme (20 fois et au-dessus de 500 000)
const GENERIC_TITLES = new Set(['hello', 'intro', 'outro', 'love', 'interlude', 'home', 'stay', 'alone', 'forever', 'baby', 'freedom', 'dreams', 'tonight', 'sorry', 'angel', 'paradise', 'run', 'fire', 'smile', 'happy', 'mama', 'papa', 'amor', 'amour', 'toi', 'moi', 'skit', 'untitled']);
const plainName = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export function isGenericTitle(key: string): boolean {
  const words = key.split(' ').filter(Boolean);
  return words.length === 1 && (words[0].length < 4 || GENERIC_TITLES.has(words[0]));
}

export async function preferReference(list: Candidate[], deezer: Deezer): Promise<Candidate[]> {
  const out = [...list];
  for (let i = 0; i < Math.min(REFERENCE_TOP, out.length); i++) {
    const c = out[i];
    if (c.source === 'local') continue; // le moteur local connaît déjà les originaux de la galaxie
    const key = workKey(c.title);
    if (!key) continue;
    const info = await deezer.track(c.trackId).catch(() => null);
    if (c.isrc && info?.isrc && c.isrc.toUpperCase() === info.isrc.toUpperCase()) continue; // enregistrement confirmé par son ISRC
    const results = [
      ...await deezer.search(`track:"${key}"`, 25).catch(() => [] as TrackInfo[]),
      ...await deezer.search(key, 25).catch(() => [] as TrackInfo[]),
    ].filter(r => workKey(r.title) === key && !hasVersionSuffix(r.title) && typeof r.rank === 'number');
    if (!results.length) continue;
    const best = results.reduce((a, b) => (b.rank! > a.rank! ? b : a));
    if (best.trackId === c.trackId || plainName(best.artist) === plainName(c.artist)) continue; // déjà l'artiste le plus écouté
    const own = info?.rank ?? results.find(r => r.trackId === c.trackId)?.rank ?? 0;
    const clear = best.rank! >= REFERENCE_RATIO * own || (own < REFERENCE_LOW && best.rank! > REFERENCE_HIGH);
    const huge = best.rank! >= REFERENCE_HUGE_RATIO * own && best.rank! > REFERENCE_HIGH;
    if (!clear || (isGenericTitle(key) && !huge)) continue;
    out[i] = {
      ...c, trackId: best.trackId, title: best.title, artist: best.artist, artistId: best.artistId, cover: best.cover,
      preview: best.preview, isrc: best.isrc, originalOf: c.trackId, startMs: undefined, // l'offset valait pour la reprise, pas pour cet enregistrement
    };
  }
  return out;
}

// Popularité : on fredonne surtout des titres connus. ACRCloud classe parfois un titre obscur devant le bon (« Любимка » 0,50
// devant « RR 9.1 » 0,30). On reclasse les candidats ACRCloud par confiance + POP_WEIGHT × popularité, la popularité allant
// de 0 (rank Deezer ≤ 10 000) à 1 (rank ≥ 1 000 000) en échelle logarithmique. La confiance affichée ne change pas :
// « trouvé » reste décidé sur la confiance du 1er, et exige en plus un rank d'au moins FOUND_MIN_RANK (faux positifs obscurs).
// Réglages mesurés par le banc d'essai (scripts/hum/banc.ts, data/hum/banc/RESUME.md).
export const POP_WEIGHT = 0.8;
export const FOUND_MIN_RANK = 0;
export function popularity(rank: number | undefined): number {
  if (!rank || rank <= 0) return 0;
  return Math.max(0, Math.min(1, (Math.log10(rank) - 4) / 2));
}
export async function preferPopular(list: Candidate[], deezer: Deezer, opts: RankOptions = {}): Promise<Candidate[]> {
  const weight = opts.popWeight ?? POP_WEIGHT;
  if (!weight || list.length < 2) return list;
  const scored = await Promise.all(list.map(async (c, i) => {
    const rank = c.source === 'acr' ? (await deezer.track(c.trackId).catch(() => null))?.rank : undefined;
    return {c, i, score: c.confidence + (c.source === 'acr' ? weight * popularity(rank) : 0)};
  }));
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map(s => s.c);
}
async function popularEnough(c: Candidate | undefined, deezer: Deezer, minRank: number): Promise<boolean> {
  if (!c || !minRank || c.source !== 'acr') return true;
  return ((await deezer.track(c.trackId).catch(() => null))?.rank ?? 0) >= minRank;
}

// Fusion complète après la reconnaissance : moteur choisi, fiches Deezer complétées, version de référence, original de chaque
// œuvre, décision « trouvé » et liste renvoyée. Exportée pour le banc d'essai (scripts/hum/banc.ts), qui mesure cette même chaîne.
export type RankOptions = {popWeight?: number; foundMinRank?: number};
export async function rankHum(acr: Candidate[] | null, local: Candidate[], demo: boolean, deezer: Deezer, opts: RankOptions = {}): Promise<{engine: 'acr' | 'local'; top: Candidate[]; found: boolean; useLocal: boolean}> {
  const decision = decide(acr, local, demo);
  const merged = await complete(decision.list.slice(0, MAX_CANDIDATES * 2), deezer);
  const candidates = await preferPopular(await keepOriginals(await preferReference(merged, deezer), deezer), deezer, opts);
  const found = isFound(candidates) && await popularEnough(candidates[0], deezer, opts.foundMinRank ?? FOUND_MIN_RANK);
  const top = firstOnlyStart(candidates.slice(0, found || decision.useLocal ? MAX_CANDIDATES : ACR_WEAK_MAX));
  return {engine: decision.engine, top, found, useLocal: decision.useLocal};
}

// Second avis hum2song. Calibrage sur les vrais fredonnements (scripts/hum/h2s-essais.ts, README du lot) : le score
// hum2song est une similarité cosinus, pas une confiance. À partir de H2S_SURE, et avec H2S_MARGIN d'avance sur le titre
// suivant, hum2song peut dire « trouvé » seul ; en dessous, sa confiance reste sous FOUND_THRESHOLD.
export const H2S_SURE = 0.55;
export const H2S_MARGIN = 0.12;
export const H2S_FLOOR = 0.3;      // en dessous : bruit, ni suggestion ni accord
// Seul et pas sûr, un titre de hum2song ne dépasse pas 0,55 : sur un grand catalogue, des titres sans rapport atteignent
// 0,56 de score à 0,02 les uns des autres, et passaient à 0,70 devant le bon titre d'ACRCloud (PARISIENNE, 0,59).
export const H2S_WEAK_CAP = 0.55;
export const H2S_AGREE_TOP = 3;    // accord des deux moteurs : le titre est dans les 3 premiers de hum2song
export function hum2songConfidence(score: number, sure: boolean): number {
  if (!Number.isFinite(score) || score <= H2S_FLOOR) return 0;
  if (sure) return Math.round(Math.min(0.95, FOUND_THRESHOLD + (score - H2S_SURE)) * 100) / 100;
  return Math.round(Math.min(0.7, 0.7 * (score - H2S_FLOOR) / (H2S_SURE - H2S_FLOOR)) * 100) / 100;
}

// Même titre chez les deux moteurs : même identifiant, ou même œuvre (workKey) du même artiste ; les catalogues
// peuvent désigner deux éditions différentes du même enregistrement.
export function sameWork(a: {trackId: number; title: string; artist: string}, b: {trackId: number; title: string; artist: string}): boolean {
  if (a.trackId === b.trackId) return true;
  const key = workKey(a.title);
  return Boolean(key) && key === workKey(b.title) && plainName(a.artist) === plainName(b.artist);
}

// Met `first` en tête : le front retrie par confiance, donc les suivants ne la dépassent pas.
function leading(first: Candidate, others: Candidate[]): Candidate[] {
  const cap = Math.max(0, Math.round((first.confidence - 0.01) * 100) / 100);
  return [first, ...others.map(c => (c.confidence > cap ? {...c, confidence: cap} : c)).sort((a, b) => b.confidence - a.confidence)];
}

export type Blend = {list: Candidate[]; found: boolean; decidedBy: 'base' | 'accord' | 'hum2song'};
// Fusion du résultat habituel (ACRCloud, ou secours local) avec hum2song. Sans réponse de hum2song : rien ne change.
//   1. ACRCloud sûr (acrFound) : il reste premier ; hum2song renforce seulement les titres sur lesquels il est d'accord.
//   2. Sinon, un titre cité par les deux : confiances réunies par mergeCandidates (1 − (1−a)(1−b)).
//   3. Sinon, hum2song décide seul s'il est sûr (H2S_SURE et H2S_MARGIN) ; en dessous, ses titres ne sont que des suggestions.
export function blendHum2song(base: Candidate[], baseFound: boolean, matches: Hum2songMatch[]): Blend {
  const kept = matches.filter(m => m.score > H2S_FLOOR);
  if (!kept.length) return {list: base, found: baseFound, decidedBy: 'base'};
  const alone = kept[0].score >= H2S_SURE && kept[0].score - (matches[1]?.score ?? 0) >= H2S_MARGIN;
  const agreed: number[] = [];     // identifiants (ceux de la liste de base) cités par les deux moteurs
  const strong = new Set<number>(); // parmi eux, ceux que hum2song cite avec un score d'au moins H2S_SURE
  const extras: Candidate[] = [];
  let list = [...base];
  kept.forEach((m, i) => {
    const {score, boost: _boost, ...track} = m;
    const at = list.findIndex(c => sameWork(c, m));
    if (at >= 0 && i < H2S_AGREE_TOP) {
      const own = list[at];
      const [merged] = mergeCandidates([[own], [{...track, trackId: own.trackId, confidence: hum2songConfidence(score, i === 0 && alone), source: 'hum2song'}]]);
      list[at] = {...own, confidence: merged.confidence}; // la fiche d'origine est gardée (isrc, startMs, extrait)
      agreed.push(own.trackId);
      if (score >= H2S_SURE) strong.add(own.trackId);
    } else if (at < 0) {
      const sure = i === 0 && alone, confidence = hum2songConfidence(score, sure);
      extras.push({...track, confidence: sure ? confidence : Math.min(confidence, H2S_WEAK_CAP), source: 'hum2song'});
    }
  });
  if (baseFound && base[0]?.source === 'acr') return {list: leading(list[0], [...list.slice(1), ...extras]), found: true, decidedBy: 'base'};
  const all = [...list, ...extras];
  const byConfidence = [...all].sort((a, b) => b.confidence - a.confidence);
  const both = byConfidence.find(c => agreed.includes(c.trackId));
  const solo = alone ? all.find(c => sameWork(c, kept[0])) : undefined;
  // Titre de la démo en tête chez hum2song (bonus de classement) : il passe premier quand rien d'autre n'est désigné,
  // sans être affirmé pour autant (« trouvé » exige toujours le score et l'avance mesurés).
  const demo = kept[0].boost ? all.find(c => sameWork(c, kept[0])) : undefined;
  const chosen = both && (!solo || both.confidence >= solo.confidence) ? both : solo ?? demo;
  // Le moteur local ne dit « trouvé » que si hum2song n'a pas son propre titre sûr.
  if (!chosen) {
    if (!base.length) return {list: byConfidence, found: false, decidedBy: 'hum2song'};
    return baseFound ? {list: leading(list[0], [...list.slice(1), ...extras]), found: true, decidedBy: 'base'}
      : {list: byConfidence, found: false, decidedBy: 'base'};
  }
  // L'accord renforce le score, mais ne suffit pas à dire « trouvé » quand hum2song n'y croit qu'à moitié : sur un grand
  // catalogue, les deux moteurs tombent par hasard sur le même mauvais titre (« Le soldat », 0,50 à 0,004 d'avance).
  const sayable = chosen === solo || (agreed.includes(chosen.trackId) && strong.has(chosen.trackId));
  const first = sayable ? chosen : {...chosen, confidence: Math.min(chosen.confidence, Math.round((FOUND_THRESHOLD - 0.01) * 100) / 100)};
  const out = leading(first, all.filter(c => c !== chosen));
  return {list: out, found: first.confidence >= FOUND_THRESHOLD, decidedBy: chosen === both ? 'accord' : 'hum2song'};
}

// Le 1er titre d'ACRCloud reste dans les trois affichés, même quand les suggestions hum2song sont mieux notées : à la
// 3e place, avec la confiance de celui qu'il déplace (le front retrie par confiance et n'en montre que trois).
export const SHOWN = 3;
export function keepFirst(list: Candidate[], first: Candidate | undefined, size: number): Candidate[] {
  const at = first?.source === 'acr' ? list.findIndex(c => c.trackId === first.trackId) : -1;
  if (at < SHOWN) return list.slice(0, size);
  const kept = {...list[at], confidence: list[SHOWN - 1].confidence};
  return [...list.slice(0, SHOWN - 1), kept, ...list.slice(SHOWN - 1).filter((_, i) => i !== at - (SHOWN - 1))].slice(0, size);
}

// Applique le second avis à la sortie de rankHum et complète les fiches venues de hum2song (pochette, artistId).
export type Ranked = {engine: 'acr' | 'local' | 'hum2song'; top: Candidate[]; found: boolean; useLocal: boolean};
export async function secondOpinion(ranked: Ranked, matches: Hum2songMatch[], deezer: Deezer): Promise<Ranked> {
  if (!matches.length) return ranked;
  const blend = blendHum2song(ranked.top, ranked.found, matches);
  const size = blend.found || ranked.useLocal ? MAX_CANDIDATES : ACR_WEAK_MAX;
  const top = firstOnlyStart(await complete(keepFirst(blend.list, ranked.top[0], size), deezer));
  const found = blend.found && top[0]?.trackId === blend.list[0]?.trackId; // titre inconnu chez Deezer : plus de « trouvé »
  return {...ranked, engine: top[0]?.source === 'hum2song' ? 'hum2song' : ranked.engine, top, found};
}

// Jamais de réponse vide ni de liste tronquée quand rien n'est sûr : on complète jusqu'à trois « peut-être » avec les
// titres de hum2song, même sous le plancher. Jamais avec le moteur local : il revenait toujours avec les mêmes titres.
export const MAYBE_CONFIDENCE = 0.2;
export async function atLeastThree(top: Candidate[], matches: Hum2songMatch[], deezer: Deezer): Promise<Candidate[]> {
  if (top.length >= SHOWN) return top;
  const cap = Math.min(MAYBE_CONFIDENCE, ...top.map(c => c.confidence));
  const spare: Candidate[] = matches.map(({score: _score, boost: _boost, ...m}) => ({...m, confidence: cap, source: 'hum2song' as const}));
  const fresh: Candidate[] = [];
  for (const c of spare) if (![...top, ...fresh].some(x => sameWork(x, c))) fresh.push(c);
  return [...top, ...await complete(fresh.slice(0, SHOWN - top.length), deezer)];
}

// Les paroles chantées priment sur la mélodie : un « trouvé » d'ACRCloud ne les fait plus ignorer. Il faut de vraies
// paroles (au moins LYRICS_MIN_WORDS mots hors « la la ») : trois mots saisis dans un fredonnement ne comptent pas.
export const LYRICS_MIN_WORDS = 5;
// Les demandes dites autour du chant (« tu peux m'aider à retrouver ce son ») sont retirées avant de compter.
export const isSung = (transcript: string) => isSpeech(transcript) && lyricWords(stripRequests(transcript)).filter(w => w.length >= 2 && !HUM_SYLLABLE.test(w)).length >= LYRICS_MIN_WORDS;
export const LYRICS_SURE = 0.95;   // index local : un seul titre partage nettement ces paroles
export const LYRICS_BOTH = 0.85;   // index local et Gemini d'accord
export const LYRICS_GUESS = 0.7;   // Gemini seul, titre vérifié chez Deezer : proposé en tête, jamais affirmé
export const LYRICS_MAYBE = 0.72;  // meilleur titre quand seuls des indices faibles s'accordent : « peut-être », jamais affirmé
export const LYRICS_WEAK = 0.5;    // un indice faible
// (Un indice faible ne passe pas devant un titre de la mélodie à 0,50 ou plus : une phrase parlée en donne souvent un.)

export const CHECK_MAX = 40;        // titres dont le navigateur lira les paroles complètes
// pool : tous les titres plausibles rencontrés, à vérifier sur leurs paroles complètes quand rien n'est sûr.
export type LyricsFound = {list: Candidate[]; why: string; pool?: number[]};
export async function findByLyrics(lyrics: string, repoRoot: string, deps: Pick<HumDeps, 'searchLyrics' | 'guessByLyrics' | 'deezer'>, refineDeps: RefineDeps): Promise<LyricsFound> {
  const sung = stripRequests(lyrics);
  const hits = await deps.searchLyrics(sung, repoRoot).catch(() => [] as LyricHit[]);
  // Le dataset n'a pas d'identifiant Deezer : chaque titre est retrouvé et vérifié par la recherche Deezer.
  const verified = async (hit: LyricHit) => (await verifyGuesses([hit], refineDeps).catch(() => []))[0];
  const candidate = (t: TrackInfo, confidence: number): Candidate => ({trackId: t.trackId, title: t.title, artist: t.artist, artistId: t.artistId, cover: t.cover, confidence, source: 'paroles'});
  if (hits[0]?.sure) {
    const track = await verified(hits[0]);
    if (track) return {list: [candidate(track, LYRICS_SURE)], why: `Reconnu aux paroles : ${track.title}, de ${track.artist}.`};
  }
  // L'index local n'est pas sûr : Gemini (chaque proposition vérifiée chez Deezer), la recherche Deezer sur des morceaux
  // du chant et les titres cités, en parallèle. Les indices s'additionnent.
  const seen = new Set<number>();
  const [guesses, local, texts] = await Promise.all([
    deps.guessByLyrics(sung, refineDeps).catch(() => [] as TrackInfo[]),
    Promise.all(hits.slice(0, 3).map(verified)),
    searchDeezerText(sung, deps.deezer, seen).catch(() => [] as TextHit[]),
  ]);
  const pool = [...new Set([...guesses.map(g => g.trackId), ...texts.map(x => x.track.trackId), ...local.flatMap(w => (w ? [w.trackId] : [])), ...seen])];
  type Clue = {track: TrackInfo; score: number; votes: number; guess: boolean; local: boolean; sung: boolean};
  const clues: Clue[] = [];
  const clue = (track: TrackInfo) => {
    let c = clues.find(x => sameWork(x.track, track));
    if (!c) clues.push(c = {track, score: 0, votes: 0, guess: false, local: false, sung: false});
    return c;
  };
  guesses.forEach((g, i) => {const c = clue(g); if (!c.guess) {c.guess = true; c.score += 3 - i * 0.5;}});
  for (const t of texts) {const c = clue(t.track); c.votes = t.votes; c.sung = t.sung; c.score += Math.min(t.votes, 4) + (t.sung ? 2 : 0);}
  for (const w of local) if (w) {const c = clue(w); if (!c.local) {c.local = true; c.score += 2;}}
  // Un titre de l'index local faible, seul, ne suffit pas : des mots courants en désignent toujours.
  const kept = clues.filter(c => c.guess || c.votes >= 2 || c.sung).sort((a, b) => b.score - a.score || (b.track.rank ?? 0) - (a.track.rank ?? 0)).slice(0, SHOWN);
  const list = kept.map((c, i) => {
    // Deux sources indépendantes sur le même titre (Gemini et la recherche des paroles ou l'index local) : affirmé.
    const agreed = i === 0 && c.guess && (c.votes >= 2 || c.local);
    const value = agreed ? LYRICS_BOTH : i === 0 ? (c.guess || c.score >= 4 ? LYRICS_MAYBE : LYRICS_WEAK) : LYRICS_WEAK - i * 0.05;
    return candidate(c.track, Math.round(value * 100) / 100);
  });
  return {list, why: list[0] ? `D'après les paroles, peut-être ${list[0].title}, de ${list[0].artist}.` : '', pool};
}

// Titres à vérifier : ceux des paroles d'abord, puis ceux de la mélodie.
export const lyricsCheck = (lyrics: string, words: LyricsFound, top: Candidate[]) =>
  ({lyrics: stripRequests(lyrics), ids: [...new Set([...words.list.map(c => c.trackId), ...top.map(c => c.trackId), ...(words.pool || [])])].slice(0, CHECK_MAX)});

// Paroles complètes lues par le navigateur → le titre qui les contient vraiment passe en tête. Même règle que l'index :
// sûr seulement si un seul titre partage nettement les paroles chantées ; sinon, 3 suites communes et de l'avance
// suffisent à le proposer en tête sans l'affirmer.
export async function matchFullLyrics(lyrics: string, texts: {trackId: number; text: string}[], repoRoot: string, deezer: Deezer): Promise<LyricsFound> {
  const rows = (await Promise.all(texts.map(async x => {
    const info = await deezer.track(x.trackId).catch(() => null);
    return info ? {trackId: x.trackId, artist: info.artist, title: info.title, lyrics: x.text, popularity: info.rank ?? 0, info} : null;
  }))).filter((r): r is NonNullable<typeof r> => Boolean(r));
  saveLyricsCache(repoRoot, rows.map(({trackId, artist, title, lyrics}): FullLyrics => ({trackId, artist, title, lyrics})));
  const [first, second] = rankLyrics(stripRequests(lyrics), rows);
  if (!first || !(first.sure || (first.matched >= SURE_RUN && first.matched > (second?.matched ?? 0)))) return {list: [], why: ''};
  const row = rows.find(r => r.artist === first.artist && r.title === first.title)!;
  const t = row.info;
  return {list: [{trackId: t.trackId, title: t.title, artist: t.artist, artistId: t.artistId, cover: t.cover, confidence: first.sure ? LYRICS_SURE : LYRICS_MAYBE, source: 'paroles'}],
    why: first.sure ? `Reconnu dans les paroles complètes : ${t.title}, de ${t.artist}.` : `D'après les paroles, peut-être ${t.title}, de ${t.artist}.`};
}

// Titres de la démo et de la réplique (les premiers du catalogue hum2song) dont les paroles complètes manquent encore :
// le navigateur connecté les lit en tâche de fond, par petits paquets.
export function wantedLyrics(repoRoot: string, max = 100): number[] {
  try {
    const list = JSON.parse(readFileSync(join(repoRoot, 'data', 'hum', 'h2s', 'titres.json'), 'utf8')) as {trackId: number}[];
    const have = new Set(readLyricsCache(repoRoot).map(r => r.trackId));
    return list.map(t => t.trackId).filter(id => Number.isSafeInteger(id) && !have.has(id)).slice(0, max);
  } catch {return [];}
}

// Paroles envoyées par le navigateur : bornées, et seulement du texte.
function parseTexts(raw: unknown): {trackId: number; text: string}[] {
  return (Array.isArray(raw) ? raw : []).slice(0, CHECK_MAX)
    .map((x: any) => ({trackId: Number(x?.trackId), text: typeof x?.text === 'string' ? x.text.slice(0, 12_000) : ''}))
    .filter(x => Number.isSafeInteger(x.trackId) && x.trackId > 0 && x.text.length > 20);
}

// Met les titres des paroles devant ceux de la mélodie. Sans titre par les paroles, la liste de la mélodie ne change pas.
export function lyricsFirst(top: Candidate[], found: boolean, words: LyricsFound): {top: Candidate[]; found: boolean} {
  if (!words.list.length) return {top, found};
  const [first, ...others] = words.list;
  // ACRCloud sûr du même titre : sa fiche (passage du morceau, ISRC) est gardée et le titre est affirmé.
  const same = found && top[0] && sameWork(top[0], first) ? top[0] : undefined;
  // Un indice faible ne déloge pas la mélodie : il est proposé juste après son premier titre.
  if (!same && first.confidence <= LYRICS_WEAK && (top[0]?.confidence ?? 0) >= LYRICS_WEAK) {
    const rest = [...words.list, ...top.slice(1)].filter((c, i, all) => !sameWork(c, top[0]) && all.findIndex(x => sameWork(x, c)) === i);
    return {top: leading(top[0], rest).slice(0, found ? MAX_CANDIDATES : SHOWN), found};
  }
  const lead = same ? {...same, confidence: Math.max(same.confidence, first.confidence)} : first;
  const rest = [...others, ...top].filter((c, i, all) => !sameWork(c, lead) && all.findIndex(x => sameWork(x, c)) === i)
    .map(({startMs: _offset, ...c}) => c);
  const ordered = leading(lead, rest);
  const sure = Boolean(same) || lead.confidence >= FOUND_THRESHOLD;
  return {top: ordered.slice(0, sure ? MAX_CANDIDATES : SHOWN), found: sure};
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  if (Number(req.headers['content-length']) > MAX_BODY) throw new BadRequest('body_too_large', 413);
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of req) {size += chunk.length; if (size > MAX_BODY) throw new BadRequest('body_too_large', 413); chunks.push(Buffer.from(chunk));}
  return Buffer.concat(chunks);
}

// Multipart lu par l'analyseur de formulaires intégré à Node (Request.formData), sans dépendance.
async function readForm(req: IncomingMessage, body: Buffer): Promise<{audio?: Buffer; fields: Record<string, string>}> {
  const type = String(req.headers['content-type'] || '');
  if (!type.startsWith('multipart/form-data')) throw new BadRequest('invalid_multipart');
  let form: FormData;
  try {form = await new Request('http://localhost/', {method: 'POST', headers: {'content-type': type}, body: new Uint8Array(body)}).formData();}
  catch {throw new BadRequest('invalid_multipart');}
  const fields: Record<string, string> = {}; let audio: Buffer | undefined;
  for (const [name, value] of form) {
    if (typeof value === 'string') fields[name] = value;
    else if (name === 'audio') audio = Buffer.from(await value.arrayBuffer());
  }
  return {audio, fields};
}

function parseCandidates(raw: unknown): Candidate[] {
  let list = raw;
  if (typeof raw === 'string') {try {list = JSON.parse(raw);} catch {throw new BadRequest('invalid_candidates');}}
  if (list === undefined || list === null || list === '') return [];
  if (!Array.isArray(list)) throw new BadRequest('invalid_candidates');
  // Le front renvoie les identifiants en texte (« 83101876 ») : on accepte un entier ou un entier écrit en chiffres.
  const id = (v: unknown) => {const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,15}$/.test(v.trim()) ? Number(v) : NaN; return Number.isSafeInteger(n) && n > 0 ? n : undefined;};
  return list.slice(0, 20).filter(c => c && id(c.trackId)).map(c => ({
    trackId: id(c.trackId)!, title: String(c.title || ''), artist: String(c.artist || ''), artistId: id(c.artistId),
    cover: typeof c.cover === 'string' ? c.cover : undefined, confidence: Math.max(0, Math.min(1, Number(c.confidence) || 0)), source: c.source === 'local' || c.source === 'hum2song' || c.source === 'paroles' ? c.source : 'acr',
  }));
}

const header = (req: IncomingMessage, name: string) => {const v = req.headers[name]; return Array.isArray(v) ? v[0] : v;};

// Gemini (GEMINI_API_KEY, GEMINI_MODELS) pour la précision ; jamais la clé dans un journal ou une réponse.
const refineDepsOf = (deps: HumDeps, repoRoot: string): RefineDeps => ({
  cache: geminiCache(join(repoRoot, 'data', 'hum', 'gemini-cache.jsonl')),
  ...(deps.fetch ? {} : {limiter: sharedLimiter}), // un transport injecté (tests) n'entame pas le quota
  deezer: deps.deezer, geminiKey: (deps.env.GEMINI_API_KEY || '').trim() || undefined, models: modelsFromEnv(deps.env.GEMINI_MODELS), fetch: deps.fetch, now: deps.now,
});
// Après la précision aussi : version de référence plutôt qu'une reprise, et seulement des identifiants Deezer.
async function referenced(result: RefineResult, deezer: Deezer): Promise<RefineResult> {
  const candidates = (await preferReference(result.candidates, deezer)) as RefineResult['candidates'];
  return {...result, candidates: candidates.filter(c => Number.isInteger(c.trackId) && c.trackId > 0)};
}

export function createHumServe(overrides: Partial<HumDeps> = {}) {
  const deps: HumDeps = {...defaults, ...overrides};
  return async function serve({path, req, res, root}: {path: string; url?: URL; req: IncomingMessage; res: ServerResponse; root: string}): Promise<boolean> {
    if (!['/api/hum', '/api/hum/refine', '/api/hum/lyrics', '/api/hum/lyrics/wanted'].includes(path)) return false;
    const send = (status: number, data: unknown) => {res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(data));};
    const repoRoot = join(root, '..');
    const dir = cacheDir(repoRoot);
    const demo = deps.env.HUM_DEMO === '1';
    const keep = (audio: Buffer | undefined, reply: unknown) => {
      if (audio?.length && deps.env.HUM_SAVE !== '0') saveTrial(essaisDir(repoRoot), audio, reply, deps.now?.() || new Date());
    };
    try {
      if (path === '/api/hum/lyrics/wanted' && req.method === 'GET') return send(200, {ids: wantedLyrics(repoRoot)}), true;
      if (path === '/api/hum/lyrics/wanted' || req.method !== 'POST') throw new BadRequest('method_not_allowed', 405);
      const body = await readBody(req);
      const demoTranscript = header(req, 'x-demo-transcript');

      if (path === '/api/hum') {
        const {audio} = await readForm(req, body);
        if (!audio?.length) throw new BadRequest('missing_audio');
        let pcm;
        try {pcm = decodeWav(audio);} catch {throw new BadRequest('invalid_wav');}
        const key = cacheKey('hum', audio, demoTranscript || '');
        const cached = demo ? readCache(dir, key) : null;
        if (cached) {const out = await withPreviews(cached as Reply, deps.deezer); return keep(audio, out), send(200, out), true;}
        let acrTimer: ReturnType<typeof setTimeout> | undefined;
        const [acr, local, transcript, hummed] = await Promise.all([
          Promise.race([
            deps.identifyWithAcr(audio),
            new Promise<never>((_, reject) => {acrTimer = setTimeout(() => reject(new Error('acr_timeout')), ACR_TIMEOUT_MS);}),
          ]).catch(() => null).finally(() => clearTimeout(acrTimer)), // null : ACRCloud indisponible → secours local
          deps.identifyWithMelody(pcm.samples, pcm.sampleRate, repoRoot).catch(() => [] as Candidate[]),
          deps.transcribe(audio, demoTranscript).catch(() => ''),
          deps.identifyWithHum2song(audio, deps.env).catch(() => [] as Hum2songMatch[]), // 3 s au plus, [] sans serveur
        ]);
        const ranked = await secondOpinion(await rankHum(acr, local, demo, deps.deezer), hummed, deps.deezer);
        const {engine, found} = ranked;
        const top = found ? ranked.top : await atLeastThree(ranked.top, hummed, deps.deezer);
        const lyrics = isSpeech(transcript) ? transcript : '';
        const words = isSung(lyrics) ? await findByLyrics(lyrics, repoRoot, deps, refineDepsOf(deps, repoRoot)) : {list: [], why: ''};
        let reply: Record<string, unknown>;
        // Une consigne (« plutôt un funk récent ») cite aussi des mots : seul un résultat sûr des paroles passe devant elle.
        if (words.list.length && (words.list[0].confidence >= FOUND_THRESHOLD || !isInstruction(lyrics))) {
          const first = lyricsFirst(top, found, words);
          const led = first.top[0]?.source === 'paroles'; // sinon la raison tirée des paroles ne parle pas du 1er titre
          const sure = led && first.top[0].confidence >= LYRICS_SURE; // reconnu par l'index : rien à vérifier de plus
          reply = {kind: 'hum', engine: led ? 'paroles' : engine, candidates: await complete(first.top, deps.deezer), found: first.found, ...(led ? {why: words.why} : {}), lyrics,
            ...(sure ? {} : {check: lyricsCheck(lyrics, words, first.top)})};
        }
        else if (found) reply = {kind: 'hum', engine, candidates: top, found, ...(lyrics ? {lyrics} : {})}; // fredonné ou chanté : la musique l'emporte
        else if (lyrics && isInstruction(lyrics)) reply = {kind: 'speech', engine, transcript, candidates: top, found: false};
        else if (lyrics) {
          // Des paroles déjà soumises à Gemini par findByLyrics sans résultat ne lui sont pas redemandées : règles seules.
          const local = isSung(lyrics) ? {...refineDepsOf(deps, repoRoot), geminiKey: undefined} : refineDepsOf(deps, repoRoot);
          const r = await refine('', top, local, lyrics).then(x => referenced(x, deps.deezer)).catch(() => null);
          reply = r?.candidates.length ? {kind: 'hum', engine, candidates: r.candidates, found: r.found, why: r.why, ...(r.ask ? {ask: r.ask} : {}), lyrics} : {kind: 'hum', engine, candidates: top, found: false, lyrics};
        } else reply = {kind: 'hum', engine, candidates: top, found: false};
        writeCache(dir, key, withoutPreviews(reply as Reply));
        const out = await withPreviews(reply as Reply, deps.deezer);
        return keep(audio, out), send(200, out), true;
      }

      if (path === '/api/hum/lyrics') { // {lyrics, candidates?, texts?} : sans texts, dit quels titres vérifier
        let json: any;
        try {json = JSON.parse(body.toString('utf8'));} catch {throw new BadRequest('invalid_json');}
        const lyrics = typeof json?.lyrics === 'string' ? json.lyrics.trim().slice(0, 500) : '';
        const texts = parseTexts(json?.texts), before = parseCandidates(json?.candidates);
        if (!lyrics && !texts.length) throw new BadRequest('empty_transcript');
        if (!Array.isArray(json?.texts)) {
          const words = await findByLyrics(lyrics, repoRoot, deps, refineDepsOf(deps, repoRoot));
          const first = lyricsFirst(before, false, words);
          return send(200, await withPreviews({kind: 'hum', candidates: first.top, found: first.found, why: words.why, lyrics, check: lyricsCheck(lyrics, words, first.top)}, deps.deezer)), true;
        }
        if (!lyrics) { // enrichissement en tâche de fond : on garde les paroles, rien à comparer
          await matchFullLyrics('', texts, repoRoot, deps.deezer);
          return send(200, {saved: texts.length}), true;
        }
        const exact = await matchFullLyrics(lyrics, texts, repoRoot, deps.deezer);
        if (!exact.list.length) return send(200, {matched: false}), true;
        const first = lyricsFirst(before, false, exact);
        return send(200, await withPreviews({matched: true, kind: 'hum', engine: 'paroles', candidates: await complete(first.top, deps.deezer), found: first.found, why: exact.why, lyrics}, deps.deezer)), true;
      }

      // /api/hum/refine
      let text = '', lyrics = '', candidates: Candidate[] = [], audio: Buffer | undefined;
      const type = String(req.headers['content-type'] || '');
      if (type.startsWith('application/json')) {
        let json: any;
        try {json = JSON.parse(body.toString('utf8'));} catch {throw new BadRequest('invalid_json');}
        if (!json || typeof json !== 'object' || Array.isArray(json)) throw new BadRequest('invalid_json');
        text = typeof json.text === 'string' ? json.text.trim().slice(0, 500) : '';
        lyrics = typeof json.lyrics === 'string' ? json.lyrics.trim().slice(0, 500) : '';
        candidates = parseCandidates(json.candidates);
      } else {
        const form = await readForm(req, body);
        audio = form.audio; candidates = parseCandidates(form.fields.candidates);
        text = (form.fields.text || '').trim().slice(0, 500);
        lyrics = (form.fields.lyrics || '').trim().slice(0, 500);
        if (!text && !lyrics && !audio?.length) throw new BadRequest('missing_audio');
      }
      const key = cacheKey('refine', audio || Buffer.alloc(0), text, lyrics, demoTranscript || '', JSON.stringify(candidates.map(c => c.trackId)));
      const cached = demo ? readCache(dir, key) : null;
      if (cached) {const out = await withPreviews(cached as Reply, deps.deezer); return keep(audio, out), send(200, out), true;}
      if (!text && audio) text = await deps.transcribe(audio, demoTranscript).catch(() => '');
      if (!text && !lyrics) throw new BadRequest('empty_transcript');
      // La précision peut contenir des paroles (« à un moment ça fait… ») : un résultat sûr de l'index local suffit.
      const sung = (await deps.searchLyrics(lyrics || text, repoRoot).catch(() => [] as LyricHit[]))[0];
      const byWords = sung?.sure ? await findByLyrics(lyrics || text, repoRoot, {searchLyrics: async () => [sung], guessByLyrics: deps.guessByLyrics, deezer: deps.deezer}, refineDepsOf(deps, repoRoot)) : null;
      let result: RefineResult;
      if (byWords?.list.length) {
        const first = lyricsFirst(candidates, false, byWords);
        result = {candidates: first.top.slice(0, SHOWN).map(c => ({...c, why: byWords.why})), found: first.found, why: byWords.why, engine: 'rules'};
      } else result = await referenced(await refine(text, candidates, refineDepsOf(deps, repoRoot), lyrics), deps.deezer);
      // Une précision qui ne mène à rien ne vide pas l'écran : les pistes d'avant restent proposées, sans être affirmées.
      const shown = result.candidates.length ? result.candidates
        : candidates.slice(0, SHOWN).map(c => ({...c, confidence: Math.min(c.confidence, 0.5)}));
      const reply = {kind: 'refine', transcript: text, candidates: shown, found: result.candidates.length ? result.found : false, why: result.why, engine: result.engine, ...(result.ask ? {ask: result.ask} : {}), ...(lyrics ? {lyrics} : {})};
      writeCache(dir, key, withoutPreviews(reply as Reply));
      const out = await withPreviews(reply as Reply, deps.deezer);
      return keep(audio, out), send(200, out), true;
    } catch (error) {
      // Codes d'erreur seulement : ni corps reçu, ni en-têtes, ni clé.
      if (error instanceof BadRequest) return send(error.status, {error: error.message}), true;
      return send(502, {error: 'hum_failed'}), true;
    }
  };
}

export const serve = createHumServe();

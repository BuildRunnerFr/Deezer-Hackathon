// La phrase devient une trajectoire d'humeur : un départ, une arrivée (et jusqu'à 3 étapes), une durée, une allure.
// Deux notes par point : v, la valence (0 = triste, 1 = joyeux), et a, l'arousal (0 = calme, 1 = énergique). Ce sont des
// rangs parmi les titres étiquetés (scripts/mood/build.py) : 0,5 est le titre du milieu.
// Gemini lit la phrase (sortie structurée) mais ne choisit jamais de titre. Sans clé, sans réseau ou après 5 s, des règles
// à base de mots prennent le relais.
// Quota gratuit de Gemini, partagé avec la voix et le fredonnement : chaque réponse est gardée par phrase (cache), et un
// limiteur borne les appels ; au-delà, ou après un refus 429, les règles répondent tout de suite.

import {readStyle, readLang, findStyles, styleOf, STYLES, LANGS, type Style, type Lang} from './styles.ts';
export type {Style, Lang};

export const MOODS = ['triste', 'nostalgie', 'calme', 'sommeil', 'concentration', 'amour', 'joie', 'fete', 'sport', 'motivation', 'colere'] as const;
export type Mood = (typeof MOODS)[number];

export type Point = {v: number; a: number; mood?: Mood; style?: Style};
/** Allure du passage d'un point au suivant. */
export const SHAPES = ['progressive', 'lineaire', 'tardive', 'rapide', 'stable'] as const;
export type Shape = (typeof SHAPES)[number];
// langue : une préférence pour les moments sans style qui en impose une ; jamais un filtre.
export type Constraints = {langue?: Lang; artistes: string[]; sans_artistes: string[]};
export type Trajectory = {start: Point; via: Point[]; end: Point; duration_min: number; shape: Shape; contraintes: Constraints};

// Où se trouve chaque humeur sur la carte : médiane des titres qui la portent le plus dans le dataset (28 nov.).
export const ANCHORS: Record<Mood, {v: number; a: number; label: string}> = {
  triste: {v: 0.06, a: 0.12, label: 'Triste'},
  nostalgie: {v: 0.22, a: 0.36, label: 'Nostalgique'},
  calme: {v: 0.32, a: 0.2, label: 'Calme'},
  sommeil: {v: 0.2, a: 0.03, label: 'Pour dormir'},
  concentration: {v: 0.28, a: 0.13, label: 'Concentré'},
  amour: {v: 0.42, a: 0.28, label: 'Amoureux'},
  joie: {v: 0.86, a: 0.58, label: 'Joyeux'},
  fete: {v: 0.85, a: 0.79, label: 'Festif'},
  sport: {v: 0.5, a: 0.89, label: 'Sportif'},
  motivation: {v: 0.68, a: 0.84, label: 'Motivant'},
  colere: {v: 0.1, a: 0.92, label: 'Rageur'},
};

export const DEFAULT_MINUTES = 45;
export const MIN_MINUTES = 10;
export const MAX_MINUTES = 180;

const clamp01 = (x: unknown, fallback: number) => {const n = typeof x === 'number' ? x : NaN; return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;};
export const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ');
const isMood = (m: unknown): m is Mood => typeof m === 'string' && (MOODS as readonly string[]).includes(m);
export const moodPoint = (mood: Mood): Point => ({v: ANCHORS[mood].v, a: ANCHORS[mood].a, mood});

function readPoint(raw: any): Point | null {
  if (!raw || typeof raw !== 'object') return null;
  const mood: Mood | undefined = isMood(raw.humeur) ? raw.humeur : isMood(raw.mood) ? raw.mood : undefined;
  const hasNumbers = Number.isFinite(raw.v) && Number.isFinite(raw.a);
  if (!hasNumbers && !mood) return null;
  const base = mood ? ANCHORS[mood] : {v: 0.5, a: 0.5};
  const style = readStyle(raw.style);
  return {v: clamp01(raw.v, base.v), a: clamp01(raw.a, base.a), ...(mood ? {mood} : {}), ...(style ? {style} : {})};
}

const names = (raw: unknown) => (Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map(x => x.trim().slice(0, 80)).slice(0, 8);

/** Valide et borne la réponse du modèle ; null si elle n'a ni départ ni arrivée exploitables. */
export function readTrajectory(raw: any): Trajectory | null {
  const start = readPoint(raw?.start), end = readPoint(raw?.end);
  if (!start || !end) return null;
  const minutes = Number(raw.duration_min);
  const c = raw.contraintes && typeof raw.contraintes === 'object' ? raw.contraintes : {};
  // Quand le style change en route, une langue « pour tout » contredirait l'un des deux bouts : les styles la portent.
  const changes = (start.style || end.style) && start.style?.label !== end.style?.label;
  const langue = changes ? undefined : readLang(c.langue);
  return {
    start, end,
    via: (Array.isArray(raw.via) ? raw.via : []).map(readPoint).filter((p: Point | null): p is Point => Boolean(p)).slice(0, 3),
    duration_min: Number.isFinite(minutes) && minutes > 0 ? Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, Math.round(minutes))) : DEFAULT_MINUTES,
    shape: (SHAPES as readonly string[]).includes(raw.shape) ? raw.shape : 'progressive',
    contraintes: {...(langue ? {langue} : {}), artistes: names(c.artistes), sans_artistes: names(c.sans_artistes)},
  };
}

// --- Courbe cible ---
const EASE: Record<Shape, (x: number) => number> = {
  lineaire: x => x,
  progressive: x => x * x * (3 - 2 * x), // part doucement, arrive doucement
  tardive: x => x ** 2.2,                // reste longtemps au départ, monte à la fin
  rapide: x => 1 - (1 - x) ** 2.2,       // change tout de suite
  stable: x => x,
};

export type Target = {v: number; a: number; moods: Partial<Record<Mood, number>>; styles?: {style: Style; weight: number}[]};

/** Le point visé à l'avancement p (0 = début, 1 = fin), et le poids de chaque humeur nommée à cet endroit. */
export function targetAt(t: Trajectory, p: number): Target {
  const points = [t.start, ...t.via, t.end];
  const x = Math.max(0, Math.min(1, p)) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(x));
  const k = EASE[t.shape](x - i);
  const from = points[i], to = points[i + 1];
  const moods: Partial<Record<Mood, number>> = {};
  if (from.mood) moods[from.mood] = 1 - k;
  if (to.mood) moods[to.mood] = (moods[to.mood] ?? 0) + k;
  // Les styles glissent avec la même allure que l'humeur ; un point sans style laisse sa part libre.
  const styles = [{style: from.style, weight: 1 - k}, {style: to.style, weight: k}].filter((x): x is {style: Style; weight: number} => Boolean(x.style) && x.weight > 0);
  return {v: from.v + (to.v - from.v) * k, a: from.a + (to.a - from.a) * k, moods, ...(styles.length ? {styles} : {})};
}

/** La courbe échantillonnée, pour le dessin : t en minutes. */
export function curve(t: Trajectory, samples = 48): {t: number; v: number; a: number}[] {
  const round = (x: number) => Math.round(x * 1000) / 1000;
  return Array.from({length: samples + 1}, (_, i) => {
    const at = targetAt(t, i / samples);
    return {t: round(t.duration_min * i / samples), v: round(at.v), a: round(at.a)};
  });
}

export function describe(t: Trajectory): string {
  const name = (p: Point) => p.mood ? ANCHORS[p.mood].label.toLowerCase() : `${p.v >= 0.5 ? 'lumineux' : 'sombre'} et ${p.a >= 0.5 ? 'énergique' : 'posé'}`;
  const points = [t.start, ...t.via, t.end];
  // Un seul style pour toute la playlist se dit une fois ; sinon chaque étape porte le sien.
  const single = points.every(p => p.style?.label === points[0].style?.label);
  const steps = points.map(p => name(p) + (!single && p.style ? ` (${p.style.label})` : ''));
  const unique = steps.filter((s, i) => s !== steps[i - 1]);
  const path = unique.length > 1 ? `De ${unique.join(' à ')}` : unique[0][0].toUpperCase() + unique[0].slice(1);
  return `${path}${single && points[0].style ? `, ${points[0].style.label}` : ''}, en ${t.duration_min} min`;
}

// --- Sans modèle : des règles ---
const WORDS: [Mood, RegExp][] = [
  ['triste', /\b(triste\w*|tristesse|deprim\w*|sad|pleur\w*|chagrin|cafard|seum|melancol\w*|coeur brise|rupture|pas le moral|mal au coeur)\b/g],
  ['nostalgie', /\b(nostalg\w*|souvenirs?|throwback)\b/g],
  ['calme', /\b(calme\w*|chill\w*|detend\w*|detente|relax\w*|apais\w*|tranquille|zen|poser|pose|doux|douce\w*|redescend\w*)\b/g],
  ['sommeil', /\b(dormir|dors|endor\w*|dodo|sommeil|sleep)\b/g],
  ['concentration', /\b(concentr\w*|focus|travailler|bosser|reviser|revisions?|etudier)\b/g],
  ['amour', /\b(amour|amoureu\w*|romanti\w*|love|date|crush)\b/g],
  ['joie', /\b(joie|joyeu\w*|heureu\w*|happy|bonne humeur|sourire|souris|(?:remont\w*|redonn\w*)[\w -]{0,12}moral|gaie?t?e?)\b/g],
  ['fete', /\b(fete|fetard\w*|soiree festive|ambiance[r]?|teuf|party|club|danser?|dansant\w*|enjailler)\b/g],
  ['sport', /\b(sport\w*|courir|course|running|footing|jogging|muscu\w*|gym|salle de sport|workout|entrainement)\b/g],
  ['motivation', /\b(motiv\w*|boost\w*|energi\w*|determin\w*|peche|gonfle a bloc|reveill?\w*)\b/g],
  ['colere', /\b(colere|enerve\w*|rage\w*|vener|furieu\w*|defoul\w*|angry)\b/g],
];
const NUMBERS: Record<string, number> = {une: 1, un: 1, deux: 2, trois: 3};

export function parseMinutes(text: string): number | null {
  const t = plain(text).replace(/\b(une|un|deux|trois)\b(?= heures?\b)/g, w => String(NUMBERS[w]));
  if (/\bdemi[ -]?heure\b/.test(t)) return 30;
  if (/\btrois quarts? d heure\b/.test(t)) return 45;
  if (/\bquart d heure\b/.test(t)) return 15;
  const hours = /\b(\d{1,2}) ?(?:h|heures?)(?: ?(?:et )?(\d{1,2}|demie?)\b)?(?![a-z])/.exec(t);
  if (hours) return Number(hours[1]) * 60 + (hours[2] ? (hours[2].startsWith('demi') ? 30 : Number(hours[2])) : 0);
  const minutes = /\b(\d{1,3}) ?(?:min|mn|minutes?)\b/.exec(t);
  return minutes ? Number(minutes[1]) : null;
}

/** Les humeurs citées dans l'ordre de la phrase ; la première est le départ, la dernière l'arrivée. */
export function parseWithRules(text: string): Trajectory {
  const t = plain(text);
  const found: {mood: Mood; at: number}[] = [];
  for (const [mood, rx] of WORDS) for (const m of t.matchAll(rx)) found.push({mood, at: m.index});
  found.sort((x, y) => x.at - y.at);
  const moods = found.map(f => f.mood).filter((m, i, all) => m !== all[i - 1]);
  // Rien de reconnu : une montée douce, du calme vers la bonne humeur.
  const first = moods[0] ?? 'calme', last = moods.length ? moods[moods.length - 1] : 'joie';
  const styles = findStyles(t);
  const changes = styles.length > 1 && styles[0].genre !== styles[styles.length - 1].genre;
  const shape: Shape = first === last && !changes ? 'stable'
    : /\b(a la fin|au dernier moment|sur la fin)\b/.test(t) ? 'tardive'
    : /\b(vite|rapidement|tout de suite|d un coup)\b/.test(t) ? 'rapide' : 'progressive';
  const start = moodPoint(first), end = moodPoint(last);
  if (styles.length) {
    const from = styleOf(styles[0].genre), to = styleOf(styles[styles.length - 1].genre);
    // Un seul style, annoncé comme une arrivée (« … et finir en samba ») : il ne vaut que pour la fin.
    const onlyEnd = !changes && /\b(finir|finit|finis|termine\w*|a la fin|jusqu\w*|puis vers|pour arriver)\b/.test(t.slice(0, styles[0].at));
    if (!onlyEnd) start.style = from;
    end.style = to;
  }
  const french = /\b(en francais|francaise?s?)\b/.test(t), english = /\b(en anglais|anglaise?s?)\b/.test(t);
  const langue = styles.length ? undefined : french ? 'fr' : english ? 'en' : undefined;
  const minutes = parseMinutes(text) ?? DEFAULT_MINUTES;
  return {
    start, end, via: moods.slice(1, -1).slice(0, 3).map(moodPoint),
    duration_min: Math.max(MIN_MINUTES, Math.min(MAX_MINUTES, minutes)), shape,
    contraintes: {...(langue ? {langue} : {}), artistes: [], sans_artistes: []},
  };
}

// --- Avec Gemini ---
export const DEFAULT_MODELS = ['gemini-3.5-flash-lite'];
export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';
export const GEMINI_TIMEOUT_MS = 5000;

const SYSTEM = `Tu traduis une demande de playlist émotionnelle en trajectoire d'humeur. Tu ne cites et ne choisis JAMAIS de titre.
Chaque point a deux notes entre 0 et 1 : v (0 = triste, sombre ; 1 = joyeux) et a (0 = très calme ; 1 = très énergique), et "humeur", la plus proche de cette liste.
Repères (reste près d'eux, nuance selon l'intensité dite) : ${MOODS.map(m => `${m} v=${ANCHORS[m].v} a=${ANCHORS[m].a}`).join(' ; ')}.
- "start" : l'humeur au début de la playlist (souvent celle que la personne ressent). "end" : celle où elle veut arriver. "via" : étapes intermédiaires, UNIQUEMENT les humeurs que la phrase nomme entre le début et la fin (3 au plus). « triste puis motivant » n'en a aucune : liste vide. N'en ajoute jamais pour adoucir la transition, la courbe s'en charge.
- Une seule humeur demandée : start et end identiques, shape "stable".
- Distingue : « me motiver » = motivation ; faire du sport = sport ; « me remonter le moral » = joie ; faire la fête = fete.
- "duration_min" : la durée dite (« dans une heure » = 60) ; ${DEFAULT_MINUTES} si rien n'est dit.
- "shape" : "progressive" (par défaut), "lineaire", "tardive" (le changement arrive à la fin), "rapide" (il arrive vite), "stable".
- "style" (sur start, end et les étapes) : le genre musical demandé À CE MOMENT de la playlist. "genre" parmi : ${Object.entries(STYLES).map(([key, s]) => `${key} (${s.label})`).join(', ')}, ou "autre" ; avec "autre", donne "nom" et 3 à 6 "artistes" connus de ce style. "langue" (fr, en, es, pt, de) : seulement si elle est dite ou propre au style. « commencer en rap français et finir en samba » : start.style rap_fr, end.style samba. Un seul style pour toute la playlist : le même sur start et end. Un style demandé seulement pour la fin : sur end seulement. Aucun style demandé : pas de "style".
- "contraintes" : "langue" seulement si elle est demandée pour TOUTE la playlist ; une langue liée à un moment va dans le style de ce moment. "artistes" : ceux que la personne dit aimer ou vouloir pour toute la playlist ; "sans_artistes" : ceux qu'elle refuse. N'invente aucun artiste hors d'un style "autre".`;

const STYLE = {type: 'OBJECT', properties: {genre: {type: 'STRING', enum: [...Object.keys(STYLES), 'autre']}, nom: {type: 'STRING'}, artistes: {type: 'ARRAY', items: {type: 'STRING'}}, langue: {type: 'STRING', enum: [...LANGS]}}, required: ['genre']};
const POINT = {type: 'OBJECT', properties: {v: {type: 'NUMBER'}, a: {type: 'NUMBER'}, humeur: {type: 'STRING', enum: [...MOODS]}, style: STYLE}, required: ['v', 'a', 'humeur']};
export const SCHEMA = {
  type: 'OBJECT',
  properties: {
    start: POINT, end: POINT, via: {type: 'ARRAY', items: POINT},
    duration_min: {type: 'INTEGER'}, shape: {type: 'STRING', enum: [...SHAPES]},
    contraintes: {type: 'OBJECT', properties: {langue: {type: 'STRING'}, artistes: {type: 'ARRAY', items: {type: 'STRING'}}, sans_artistes: {type: 'ARRAY', items: {type: 'STRING'}}}},
  },
  required: ['start', 'end', 'duration_min', 'shape'],
};

export const GEMINI_PER_MINUTE = 3;
export const GEMINI_COOLDOWN_MS = 60_000;

/** La phrase sans casse, accents ni ponctuation : la clé des réponses gardées. */
export const phraseKey = (text: string) => plain(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export type GeminiGate = {
  /** Réserve un appel ; false si le quota de la minute est pris ou après un refus 429. */
  take(): boolean;
  /** Après un 429 : plus aucun appel pendant ce délai. */
  block(ms?: number): void;
  /** Les appels en cours, par phrase : la même demande n'en consomme qu'un. */
  pending: Map<string, Promise<unknown>>;
};

export function createGeminiGate({perMinute = GEMINI_PER_MINUTE, now = Date.now} = {}): GeminiGate {
  let calls: number[] = [], blockedUntil = 0;
  return {
    take() {
      const at = now();
      calls = calls.filter(t => at - t < 60_000);
      if (at < blockedUntil || calls.length >= perMinute) return false;
      calls.push(at);
      return true;
    },
    block(ms = GEMINI_COOLDOWN_MS) {blockedUntil = Math.max(blockedUntil, now() + ms);},
    pending: new Map(),
  };
}

/** Les réponses de Gemini gardées (data/mood/trajectoires.json) : la réponse brute, revalidée à chaque lecture. */
export type TrajectoryStore = {get(key: string): unknown; set(key: string, value: unknown): void};

export type ParseDeps = {
  geminiKey?: string; models?: string[]; fetch?: typeof fetch; timeoutMs?: number; log?: (message: string) => void;
  cache?: TrajectoryStore; gate?: GeminiGate;
};

/** Un ou plusieurs modèles à la suite ; rend la réponse brute exploitable, ou null. */
async function askGemini(text: string, deps: ParseDeps): Promise<unknown> {
  // Pendant les tests, jamais d'appel réel : il faut un faux réseau.
  if (!deps.geminiKey || (!deps.fetch && process.env.NODE_TEST_CONTEXT)) return null;
  const models = (deps.models?.length ? deps.models : DEFAULT_MODELS).filter(m => /^[a-z0-9][a-z0-9.-]{2,60}$/.test(m));
  const deadline = Date.now() + (deps.timeoutMs ?? GEMINI_TIMEOUT_MS);
  for (const model of models) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    if (deps.gate && !deps.gate.take()) {deps.log?.('Gemini : quota local atteint, règles'); break;}
    try {
      const response = await (deps.fetch || fetch)(`${GEMINI_URL}${model}:generateContent`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(remaining),
        headers: {'x-goog-api-key': deps.geminiKey!, 'Content-Type': 'application/json'},
        body: JSON.stringify({
          systemInstruction: {parts: [{text: SYSTEM}]}, contents: [{role: 'user', parts: [{text}]}],
          generationConfig: {temperature: 0.1, maxOutputTokens: 600, responseMimeType: 'application/json', responseSchema: SCHEMA},
        }),
      });
      if (!response.ok) {
        deps.log?.(`Gemini ${model} : HTTP ${response.status}`);
        if (response.status === 429) {deps.gate?.block(); break;}
        continue;
      }
      const data: any = await response.json();
      const answer = (data?.candidates?.[0]?.content?.parts ?? []).map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('');
      const raw = JSON.parse(/\{[\s\S]*\}/.exec(answer)?.[0] ?? 'null');
      if (readTrajectory(raw)) return raw;
      deps.log?.(`Gemini ${model} : réponse inexploitable`);
    } catch (error) {deps.log?.(`Gemini ${model} : ${(error as Error).name}`);} // jamais le détail : il pourrait contenir la clé
  }
  return null;
}

export async function understand(text: string, deps: ParseDeps = {}): Promise<{trajectory: Trajectory; engine: 'gemini' | 'rules'}> {
  const key = phraseKey(text);
  const kept = deps.cache ? readTrajectory(deps.cache.get(key)) : null;
  if (kept) return {trajectory: kept, engine: 'gemini'};
  let call = deps.gate?.pending.get(key);
  if (!call) {
    call = askGemini(text, deps);
    deps.gate?.pending.set(key, call);
    void call.finally(() => deps.gate?.pending.delete(key));
  }
  const raw = await call;
  const trajectory = raw ? readTrajectory(raw) : null; // une lecture par demande : l'appelant peut la modifier
  if (!trajectory) return {trajectory: parseWithRules(text), engine: 'rules'};
  deps.cache?.set(key, raw);
  return {trajectory, engine: 'gemini'};
}

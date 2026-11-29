// Agent du voyage (lot trajet). Trois étages séparés :
//   parse(text)            phrase dictée -> intention (simulation sans modèle de langage)
//   handle({ text }, ctx)  intention -> { say, calls } (appels d'outils)
//   run(result, env)       exécute les appels sur les coutures (carte, lecteur, voix, fiche)
// Un vrai modèle de langage remplacera parse sans toucher à handle ni à run.
// Aucun accès au DOM à l'import : le module se teste sous Node.

import { animate as voyageAnimate, showError as voyageShowError } from './voyage.js';

// ---------------------------------------------------------------------------
// Normalisation : minuscules, sans accents, apostrophes unifiées, tirets en espaces.
// On garde la correspondance avec le texte d'origine pour rendre les requêtes
// avec leur casse et leurs accents (« Paris », « drill UK »).

export function normalize(text) {
  const src = String(text ?? '');
  let norm = '';
  const map = [];
  for (let i = 0; i < src.length; i++) {
    let c = src[i];
    if (c === '’' || c === '‘' || c === '`' || c === '´') c = "'";
    else if (c === '-' || c === '‐' || c === '‑' || c === ' ') c = ' ';
    else if (c === 'œ') c = 'oe';
    else if (c === 'æ') c = 'ae';
    const n = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (const ch of n) {
      norm += ch;
      map.push(i);
    }
  }
  map.push(src.length);
  return { norm, map, src };
}

const fold = (s) => normalize(s).norm;

// Prépositions qui suivent un marqueur ; « d' » et « l' » collent au mot suivant.
const prep = (words) => `(?:${words})(?:\\s+|(?<=')|$)`;

const MARKERS = [
  {
    role: 'from',
    re: new RegExp(
      [
        `\\b(?:(?:je|on|tu|nous|vous|j')\\s*(?:pars|part|par|pare|parts|partons|partez|partirai|partira|vais partir|veux partir)|pars|partons|partant|partir)\\s+${prep("de la|de l'|de|du|des|d'|depuis")}`,
        `\\b(?:ca|sa|on|je|j')?\\s*(?:demarre|demarrer|demarrons|commence|commencer|commencons|debute|debuter)\\s+${prep("a|au|aux|par|avec|en|sur|de|du|des|d'|depuis")}`,
        `\\bqui\\s+(?:part|parte)\\s+${prep("de la|de l'|de|du|des|d'|depuis")}`,
        // « une playlist qui parle de la variété française … » (dit par Ethan, 29 nov.) : le thème est le départ.
        `\\b(?:playlist|voyage|trajet|mix|musique)\\s+qui\\s+(?:parle|parlerait|commence|commencerait|demarre|debute)\\s+${prep("de la|de l'|de|du|des|d'|par|avec")}`,
        `\\b(?:point de )?depart\\s*:?\\s*(?:${prep("de|du|des|d'|a|au|aux|depuis|en|sur")})?`,
      ].join('|'),
      'g',
    ),
  },
  {
    role: 'via',
    re: new RegExp(
      [
        `\\b(?:en\\s+)?(?:passant|passent|passan|passe|passes|passer|passez|passons|repasse|repasser)\\s+${prep('par|via|dans|chez')}`,
        `\\bvia\\s+`,
        `\\b(?:avec\\s+)?(?:une|un|des|deux|trois)?\\s*(?:escale|escales|detour|stop)\\s+${prep("par|a|au|aux|en|dans|sur|chez|de|du|d'")}`,
      ].join('|'),
      'g',
    ),
  },
  {
    role: 'to',
    re: new RegExp(
      [
        `\\b(?:(?:je|on|tu|nous|vous|j'|ca|sa|et)\\s+)?(?:finis|finit|fini|finie|finir|finirai|finira|finissons|finissez|termine|terminer|termines|terminons|terminera|termin)\\s+${prep("en|par|sur|avec|dans|a|au|aux|de|du|des|d'|chez")}`,
        `\\b(?:(?:j'|on|nous|et)\\s*)?(?:arrive|arrivee|arriver|arrivons|atterri|atterris|atterrit|atterrir|atterrissage)\\s*:?\\s*${prep("en|a|au|aux|sur|dans|par|chez")}`,
        `\\bjusqu'\\s*(?:a la|a l'|a|au|aux|en|dans)(?:\\s+|(?<=')|(?![a-z0-9]))`,
        `\\b(?:et\\s+)?(?:qui\\s+(?:aille|aillent|ailles|finisse|aboutisse)(?![a-z])\\s*(?:(?:a|au|aux|en)(?![a-z'])\\s*)?|qui\\s+va(?:\\s+(?:a|au|aux|en)(?![a-z'])\\s*|(?=\\s*[.!?…]*$)))`,
        `\\bvers(?![a-z0-9])\\s*`,
        `\\bdestination\\s*:?\\s*`,
        `\\b(?:(?:je|on|nous|j')\\s+)?(?:rejoins|rejoint|rejoindre|rejoignons|retrouve|retrouver|retrouvons)\\s+(?:(?:mes|des|les|nos|ma|mon)\\s+(?:potes|pote|amis|ami|copains|copines|famille|cousins)\\s+)?${prep("a|au|aux|en|dans|chez")}`,
        `\\b(?:je|on|nous|j')\\s+(?:vais|va|allons|file)\\s+${prep("a|au|aux|en")}`,
      ].join('|'),
      'g',
    ),
  },
  {
    // Fin d'une étape sans en ouvrir une autre : « …, je veux qu'elle dure deux heures » (la durée est lue à part).
    role: 'stop',
    re: /[,;]\s*(?:et\s+)?(?:je\s+veux|je\s+voudrais|j'aimerais|qu'elle|elle\s)/g,
  },
  {
    role: 'avoid',
    re: new RegExp(
      `\\b(?:sans|surtout pas|pas trop|pas|jamais|zero|aucun|aucune|evite|evites|eviter|evitez|evitons)(?:\\s+${prep("de la|de l'|de|du|des|d'")}|\\s+(?=\\S))`,
      'g',
    ),
    // « pas » seul ne compte que suivi de « de / d' » (sinon « je ne sais pas »).
    accept: (m) => /^(?:sans|zero|aucun|evit)/.test(m) || /(?:\bde|\bdu|\bdes|d')(?:\s+la|\s+l')?\s*$/.test(m),
  },
];

const NUMBERS = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, dix: 10, quinze: 15,
  vingt: 20, trente: 30, quarante: 40, 'quarante cinq': 45, cinquante: 50, soixante: 60,
  'quatre vingt': 80, 'quatre vingt dix': 90,
};
const NUMBER_WORDS = Object.keys(NUMBERS).sort((a, b) => b.length - a.length).join('|');

const DURATIONS = [
  { re: /\b(\d+)\s*(?:h|heures?)\s*(?:et\s+)?(\d+)?\s*(?:min(?:ute)?s?|mn)?(?!\w)/g, value: (m) => +m[1] * 60 + (m[2] ? +m[2] : 0) },
  { re: /\b(\d+)\s*(?:min(?:ute)?s?|mn)\b/g, value: (m) => +m[1] },
  { re: new RegExp(`\\b(${NUMBER_WORDS}|\\d+)\\s+heures?(?:\\s+et\\s+(demie|demi|quart))?\\b`, 'g'), value: (m) => (NUMBERS[m[1]] ?? +m[1]) * 60 + (m[2] === 'quart' ? 15 : m[2] ? 30 : 0) },
  { re: /\b(?:une\s+)?demi\s+heure\b/g, value: () => 30 },
  { re: /\b(?:un\s+)?quart\s+d'\s*heure\b/g, value: () => 15 },
  { re: new RegExp(`\\b(${NUMBER_WORDS})\\s+min(?:ute)?s?\\b`, 'g'), value: (m) => NUMBERS[m[1]] },
];

const FICHE_RE = /\b(?:c'?\s*est\s+qui|c\s+qui|cest\s+qui|ses\s+qui|qui\s+c'?\s*est|qui\s+est\s+ce|qui\s+est\s+cet?\s+(?:artiste|mec|gars|chanteur|chanteuse|rappeur|rappeuse|groupe)|qui\s+chante|c'?\s*est\s+quoi\s+cet?\s+artiste)\b/;
const WHY_RE = /\bpourquoi\b/;
// « Deezer, c'est quoi cette musique déjà ? » (étape 1 du script) : on fredonne, sans attendre aucun modèle.
const HUM_RE = /\bc'?\s*est\s+quoi\s+(?:deja\s+)?(?:cette\s+musique|ce\s+son|cette\s+chanson|ce\s+morceau|cet\s+air)\b/;
// Mots qui disent un déplacement d'un univers à un autre, pour le repli « de X à Y ».
const TRAVEL_RE = /\b(?:voyage|trajet|route|chemin|parcours|emmene|emmener|amene|amener|transporte|aller|va|vais|passe|passer|glisse|glisser|transition|playlist|musique|traverse|traverser|balade)\b/;

// Mots qu'on retire en bout de requête (liaisons entre deux marqueurs).
const TRAILING = new Set([
  'et', 'puis', 'ensuite', 'apres', 'enfin', 'mais', 'avec', 'on', 'je', "j'", 'tu', 'nous', 'ca', 'sa',
  'pour', 'pendant', 'durant', 'environ', "d'environ", 'de', "d'", 'en', 'sur', 'un', 'une', 'le', 'la', 'les',
  'stp', 'svp', 'merci', 'plait', "s'il", 'te', 'vous', 'voyage', 'playlist', 'le tout', 'tout',
]);
const LEADING = new Set(['de', 'du', 'des', "d'", 'la', 'le', 'les', "l'", 'un', 'une', 'par', 'via', 'en', 'dans', 'a', 'au', 'aux', 'et', 'puis']);
const ARTICLES = new Set(['la', 'le', 'les', "l'"]);

// Nettoie un morceau de phrase d'origine et rend { query, article }.
function clean(raw) {
  let s = String(raw).replace(/[\s.,;:!?…«»"()]+$/u, '').replace(/^[\s.,;:!?…«»"()]+/u, '');
  s = s.replace(/\s+s'?il\s+(?:te|vous)\s+pla[iî]t\b.*$/iu, '');
  let article = '';
  for (let guard = 0; guard < 6; guard++) {
    const before = s;
    const words = s.split(/\s+/);
    const last = fold(words.at(-1) ?? '');
    if (words.length > 1 && TRAILING.has(last)) s = words.slice(0, -1).join(' ');
    s = s.replace(/[\s.,;:!?…«»"()]+$/u, '');
    const lead = s.match(/^([^\s']+'|[^\s']+)\s*/u);
    if (lead) {
      const w = fold(lead[1]);
      const rest = s.slice(lead[0].length);
      if (LEADING.has(w) && rest) {
        if (ARTICLES.has(w)) article = w;
        s = rest;
      }
    }
    if (s === before) break;
  }
  return { query: s.trim(), article };
}

function splitList(raw) {
  return String(raw)
    .split(/\s*(?:[,;]|\s(?:et|puis|ensuite|ni|ou)\s)\s*/iu)
    .map(clean)
    .filter((p) => p.query && !TRAILING.has(fold(p.query)) && !LEADING.has(fold(p.query)));
}

// ---------------------------------------------------------------------------

function departure(norm, map, src, stop, hits) {
  const from = Math.max(0, ...hits.filter((h) => h.role === 'minutes' && h.end <= stop).map((h) => h.end));
  let start = from;
  const head = norm.slice(start, stop);
  const lead = head.match(/^.*(?:\bqui\s+(?:va|aille|commence)\s+|\b(?:playlist|voyage|trajet|parcours|chemin|mix)\b)/);
  if (lead) start += lead[0].length;
  const m = norm.slice(start, stop).match(/(?<!\b(?:envie|besoin|train)\s)(?:\b(?:de|du|des|depuis)\s+|\bd')/);
  if (!m) return null;
  const found = clean(src.slice(map[start + m.index + m[0].length], map[stop]));
  return /^(?:aller|partir|voyager|ecouter|musique$|la musique$)/.test(fold(found.query)) || LEADING.has(fold(found.query)) ? null : found;
}

export function parse(text) {
  const { norm, map, src } = normalize(text);
  if (FICHE_RE.test(norm)) return { intent: 'fiche' };
  if (WHY_RE.test(norm)) return { intent: 'why' };
  if (HUM_RE.test(norm)) return { intent: 'hum' };

  const hits = [];
  let minutes;
  for (const d of DURATIONS) {
    for (const m of norm.matchAll(d.re)) {
      hits.push({ role: 'minutes', start: m.index, end: m.index + m[0].length });
      if (minutes === undefined) minutes = d.value(m);
    }
  }
  for (const { role, re, accept } of MARKERS) {
    for (const m of norm.matchAll(re)) {
      if (accept && !accept(m[0])) continue;
      const lead = m[0].length - m[0].trimStart().length;
      hits.push({ role, start: m.index + lead, end: m.index + m[0].length });
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept = [];
  for (const h of hits) if (!kept.length || h.start >= kept.at(-1).end) kept.push(h);

  const out = { intent: 'plan', from: null, via: [], to: null, avoid: [] };
  const articles = {};
  kept.forEach((h, i) => {
    if (h.role === 'minutes' || h.role === 'stop') return;
    const end = i + 1 < kept.length ? kept[i + 1].start : norm.length;
    // Un segment s'arrête à la fin de la phrase (« … à São Paulo. Fais-moi une playlist »).
    const raw = src.slice(map[h.end], map[end]).split(/[.!?…](?:\s|$)/u)[0];
    if (h.role === 'via' || h.role === 'avoid') {
      for (const p of splitList(raw)) {
        out[h.role].push(p.query);
        if (p.article) articles[p.query] = p.article;
      }
    } else if (!out[h.role]) {
      const p = clean(raw);
      if (p.query && !LEADING.has(fold(p.query))) {
        out[h.role] = p.query;
        if (p.article) articles[p.query] = p.article;
      }
    }
  });

  // « … qui finisse par ce son de MC Menor JP » : l'artiste nommé est l'arrivée.
  if (out.to) {
    const bare = out.to.replace(/^(?:ce|le|un)\s+(?:son|titre|morceau|track)\s+(?:de\s+|d['’]\s*)/iu, '');
    if (bare && bare !== out.to) { delete articles[out.to]; out.to = bare; }
  }

  // « de Bolide allemand de SDM jusqu'à … » : sans « je pars », le départ est ce qui précède « jusqu'à », « vers » ou
  // « qui aille ». Et si rien ne suit, la destination manque : on la demandera.
  const towards = kept.find((h) => h.role === 'to' && /^(?:jusqu'|vers|(?:et\s+)?qui\s)/.test(norm.slice(h.start, h.end)));
  if (towards) {
    if (!out.from && !out.via.length) {
      const head = departure(norm, map, src, towards.start, kept);
      // Un départ d'un seul mot (« emmène-moi de Lagos jusqu'en … ») reste au modèle, sauf si l'arrivée manque.
      if (head?.query && (/\s/.test(head.query) || !out.to)) {
        out.from = head.query;
        if (head.article) articles[head.query] = head.article;
      }
    }
    if (!out.to && !out.via.length) out.asksTo = true;
  }

  // Repli « un voyage de Paris à la samba », « emmène-moi du jazz à la techno », seulement si aucun marqueur n'a servi.
  if (!out.from && !out.to && !out.via.length && (TRAVEL_RE.test(norm) || /^\s*(?:de|du|depuis)\s/.test(norm))) {
    const m = norm.match(/\b(?:(?:de|du|des|depuis)\s+|d'\s*)([^\s,;][^,;]*?)\s+(?:a|au|aux|jusqu'a|jusqu'au|jusqu'en|vers|en)\s+(\S.*?)(?:[.!?]|$)/);
    if (m) {
      const s1 = m.index + m[0].indexOf(m[1]);
      const s2 = m.index + m[0].lastIndexOf(m[2]);
      // Une durée dite dans le segment (« … à la K-pop en 20 minutes ») n'en fait pas partie.
      const cut = (start, end) => Math.min(end, ...hits.filter((h) => h.role === 'minutes' && h.start > start).map((h) => h.start));
      const a = clean(src.slice(map[s1], map[cut(s1, s1 + m[1].length)]));
      const b = clean(src.slice(map[s2], map[cut(s2, s2 + m[2].length)]));
      if (a.query && b.query) {
        out.from = a.query;
        out.to = b.query;
        if (a.article) articles[a.query] = a.article;
        if (b.article) articles[b.query] = b.article;
      }
    }
  }

  arrivalOnly(out, articles, norm, map, src);
  if (minutes !== undefined) out.minutes = minutes;
  if (!out.from && !out.to && !out.via.length && !out.asksTo) return { intent: 'inconnu' };
  out.articles = articles;
  return out;
}

// ---------------------------------------------------------------------------
// Reformulation : « de Paris », « à la samba », « par la drill UK ».

const MASCULINE = new Set([
  'rap', 'jazz', 'reggae', 'rock', 'blues', 'metal', 'reggaeton', 'zouk', 'hip hop', 'r&b', 'rnb', 'disco',
  'grime', 'dancehall', 'funk', 'raï', 'rai', 'kompa', 'mbalax', 'coupe decale', 'trap', 'punk', 'folk',
  'gospel', 'tango', 'flamenco', 'baile funk', 'boom bap', 'shatta', 'son', 'piano',
]);

// Villes et pays qu'on dicte souvent en minuscules : pas d'article, majuscule rendue.
const PLACES = new Set([
  'paris', 'londres', 'london', 'rio', 'rio de janeiro', 'sao paulo', 'lagos', 'dakar', 'abidjan', 'kinshasa',
  'berlin', 'new york', 'kingston', 'marseille', 'lyon', 'bordeaux', 'lille', 'toulouse', 'bruxelles', 'tokyo',
  'seoul', 'los angeles', 'atlanta', 'chicago', 'detroit', 'la havane', 'havane', 'alger', 'casablanca',
  'tunis', 'beyrouth', 'istanbul', 'lisbonne', 'madrid', 'barcelone', 'naples', 'rome', 'montreal', 'bamako',
]);
const titleCase = (s) => s.replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

function display(query) {
  return PLACES.has(fold(query)) && query === query.toLowerCase() ? titleCase(query) : query;
}

function article(query, given) {
  if (given) return given;
  const q = fold(query);
  if (PLACES.has(q)) return '';
  if (/^[A-ZÀ-Ý]/u.test(query) && !/^[A-Z]{2,}\b/.test(query)) return ''; // nom propre : Paris, Rio, Burna Boy
  if (/^[A-Z]{2,4}\s+[A-ZÀ-Ý]/u.test(query)) return ''; // sigle suivi d'un nom : MC Menor JP, DJ Snake (un sigle seul, EDM, garde l'article)
  if (/^[aeiouy]/.test(q)) return "l'";
  const head = q.split(/\s+/)[0];
  return MASCULINE.has(q) || MASCULINE.has(head) ? 'le' : 'la';
}

function phrase(prepWord, rawQuery, given) {
  const art = article(rawQuery, given);
  const query = display(rawQuery);
  const vowel = /^[aeiouy]/i.test(fold(query));
  if (prepWord === 'de') {
    if (art === 'le') return `du ${query}`;
    if (art === 'les') return `des ${query}`;
    if (art === 'la') return `de la ${query}`;
    if (art === "l'") return `de l'${query}`;
    return vowel ? `d'${query}` : `de ${query}`;
  }
  if (prepWord === 'à') {
    if (art === 'le') return `au ${query}`;
    if (art === 'les') return `aux ${query}`;
    if (art === 'la') return `à la ${query}`;
    if (art === "l'") return `à l'${query}`;
    return `à ${query}`;
  }
  if (art === "l'") return `${prepWord} l'${query}`;
  return art ? `${prepWord} ${art} ${query}` : `${prepWord} ${query}`;
}

const joinList = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items.at(-1)}`);

// Un lieu du trajet nommé seul, avec son article : « la drill UK », « l'afro », « Paris ».
function named(rawQuery, given) {
  const art = article(rawQuery, given);
  const query = display(rawQuery);
  if (art === "l'") return `l'${query}`;
  return art ? `${art} ${query}` : query;
}

// La voix du voyage énumère le trajet : « Paris, la drill UK, la samba, puis São Paulo. » (revue à froid, textes).
export function sayPlan(args, articles = {}) {
  const stops = [args.from, ...(args.via ?? [])].map((v) => named(v, articles[v]));
  let s = `${stops.join(', ')}, puis ${named(args.to, articles[args.to])}.`;
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (args.minutes) s += ` Environ ${args.minutes} minutes de musique.`;
  if (args.avoid?.length) s += ` Et pas de ${joinList(args.avoid)}.`;
  return s;
}

export const EXAMPLE = 'Je pars de Paris, je finis en samba, en passant par la drill UK.';

// Le fil rouge du pitch (kickoff/pitch-fil-rouge.md) : Paris → São Paulo, en finissant sur le son fredonné à l'étape 1.
// Tant qu'il n'y a pas de modèle de langage, c'est ici que l'agent « choisit » les univers traversés (réponse préparée).
export const ARRIVAL = { id: 3045191821, title: 'Menina de Vermelho', artist: 'MC Menor JP' };
const BRAZIL = new Set(['sao paulo', 'bresil', 'le bresil', 'rio', 'rio de janeiro', 'samba', 'la samba', 'funk bresilien', 'baile funk']);
const DETOURS = ['drill UK', 'samba'];
// Le voyage du pitch, figé (29 nov., version de démo) : toute phrase comprise comme un voyage vers São Paulo, le Brésil
// ou Rio rend le trajet gardé (data/trajet-demo.json), quels que soient le départ (style, artiste, titre qui joue),
// la durée ou les « sans », dans les deux modes (démo et vraie appli). La voix dit les arrêts de ce trajet-là.
// Seule exception : un autre son retrouvé par le fredonnement, sur lequel le voyage doit arriver (calcul en direct).
const PITCH_TO = new Set(['sao paulo', 'bresil', 'le bresil', 'rio', 'rio de janeiro']);
const PITCH_SAID = /\b(?:a|au|en|vers|pour|jusqu ?a|jusqu ?au|direction)\s+(?:le\s+)?(?:sao paulo|bresil|rio)\b/;
// Les arrêts du trajet figé (29 nov. 10 h 29) : variété française au départ de Paris, drill UK, São Paulo.
export const PITCH_ARGS = Object.freeze({ from: 'Paris', via: ['drill UK'], to: 'São Paulo', end: ARRIVAL.id });
function pitchTrip(to, context, endTrack) {
  const found = context.found?.id != null && /^\d+$/.test(String(context.found.id)) ? Number(context.found.id) : ARRIVAL.id;
  if (found !== ARRIVAL.id) return false;
  // Version de démo (dz.demo, onglet du pitch) : finir sur MC Menor JP ou sur Menina de Vermelho, c'est aussi ce voyage.
  if ((context.demo ?? win()?.dz?.demo) === true && (endTrack?.id === ARRIVAL.id || (to && /\b(?:mc menor jp|menina de vermelho)\b/.test(fold(to))))) return true;
  return !endTrack && Boolean(to) && PITCH_TO.has(fold(to)); // un titre d'arrivée nommé : calcul en direct
}

// Le son d'arrivée : le dernier son trouvé (fiche « son trouvé » du fredonnement), sinon celui qui joue, sinon celui
// du fil rouge. Le son trouvé passe avant le titre en cours : 30 s après la fiche, l'extrait est fini et le lecteur a
// enchaîné sur un autre titre, mais le voyage doit toujours arriver sur le son fredonné (revue à froid, point 1).
function arrival(context) {
  const f = context.found;
  if (f?.id != null && /^\d+$/.test(String(f.id))) return { id: Number(f.id), title: f.title || ARRIVAL.title, artist: f.artist || '' };
  const c = context.current;
  return c?.id != null && /^\d+$/.test(String(c.id)) ? { id: Number(c.id), title: c.title || ARRIVAL.title, artist: c.artist || '' } : ARRIVAL;
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Un titre comme départ ou arrivée : « la musique qui joue » (titre en cours de l'appli), ou un titre nommé, cherché
// sur Deezer par le serveur (/plan/api/track, qui vérifie le titre et l'artiste).
const NOW_RE = /^(?:(?:la |le )?(?:musique|chanson|titre|son|morceau|zik) (?:qui (?:joue|passe|tourne)(?: (?:la|maintenant|en ce moment|actuellement))?|en cours(?: de lecture)?|actuel(?:le)?|que (?:je viens (?:de |d')(?:mettre|lancer)|j'(?:ecoute|ai mise?|ai lancee?)|tu joues)(?: (?:la|maintenant|en ce moment))?)|ce (?:titre|son|morceau)(?: (?:ci|la))?|cette (?:chanson|musique)(?: (?:ci|la))?|ce (?:qui (?:joue|passe)|que (?:j'ecoute|je viens (?:de |d')(?:mettre|lancer))))$/;
export const isNowPlaying = (query) => NOW_RE.test(fold(query ?? '').trim());

const NAMED_RE = /^(?:titre|son|chanson|morceau)\s+(?!qui\s|que\s|en cours|actuel)/iu;
// Un titre sans « le titre … » devant n'est pas cherché pour un lieu, une envie ou une humeur (« chez moi », « un truc triste »).
const NOT_A_TITLE = /^(?:chez|un|une|mon|ma|mes|ce|cette|truc|quelque|musique)(?![a-z])|\b(?:truc|triste|calme|enerve|joyeu|melancol|chill|energi|fete)\w*/;

const playing = (context) => {
  const c = context.current ?? context.loaded;
  return c?.id != null && /^\d+$/.test(String(c.id)) && c.artist ? { id: Number(c.id), title: c.title || '', artist: c.artist, artistId: c.artistId } : null;
};

async function fetchOk(fetchFn, url, ms) {
  const asked = Promise.resolve()
    .then(() => fetchFn(url, { cache: 'no-store', credentials: 'same-origin' }))
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);
  return within(asked, ms);
}

// Résout un départ ou une arrivée : titre en cours, titre nommé, puis, pour un mot que la carte ne connaît pas, un
// nom rapproché (ce qui joue, le parcours de démo, la galaxie) et enfin un titre Deezer. Remplit { startTrack },
// { endTrack }, ou corrige le nom ; { confirm } quand la correspondance est douteuse ; { unknownFrom } sinon.
async function withTitles(intent, context, env) {
  if (intent.intent !== 'plan') return intent;
  const fetchFn = env.fetch ?? globalThis.fetch?.bind(globalThis);
  const out = { ...intent };
  const now = playing(context);
  for (const [side, key] of [['from', 'startTrack'], ['to', 'endTrack']]) {
    const query = out[side];
    if (!query || out[key]) continue;
    if (isNowPlaying(query)) {
      if (now) out[key] = now;
      continue;
    }
    if (!fetchFn) continue;
    const explicit = NAMED_RE.test(query);
    const wanted = query.replace(NAMED_RE, '');
    const search = async () => (await fetchOk(fetchFn, `/plan/api/track?q=${encodeURIComponent(wanted)}${explicit ? '&explicit=1' : ''}`, env.trackTimeoutMs ?? TRACK_TIMEOUT_MS))?.track;
    if (explicit) {
      const track = await search();
      if (track?.id) out[key] = track;
      continue;
    }
    if (PLACES.has(fold(wanted)) || NOT_A_TITLE.test(fold(wanted))) continue;
    const known = await fetchOk(fetchFn, `/plan/api/known?q=${encodeURIComponent(wanted)}`, env.knownTimeoutMs ?? KNOWN_TIMEOUT_MS);
    if (known?.known?.[0] !== false) continue; // sur la carte, ou carte muette : c'est un genre ou un artiste
    const heard = now ? `&artist=${encodeURIComponent(now.artist)}&title=${encodeURIComponent(now.title)}` : '';
    const match = (await fetchOk(fetchFn, `/plan/api/match?q=${encodeURIComponent(wanted)}${heard}`, env.matchTimeoutMs ?? TRACK_TIMEOUT_MS))?.match;
    // Ce qui joue et le parcours de démo arrivent avec leur titre : le voyage marche même hors de la carte.
    const found = match && { side, name: match.name, track: match.source === 'playing' ? now : match.track };
    if (match?.sure) {
      applyName(out, found);
      continue;
    }
    const track = /\s/.test(wanted) ? await search() : null;
    if (track?.id) out[key] = track;
    else if (found) out.confirm ??= found;
    else if (side === 'from' && match === null) out.unknownFrom = query;
  }
  return out;
}
function applyName(intent, { side, name, track }) {
  const key = side === 'from' ? 'startTrack' : 'endTrack';
  intent.articles = { ...intent.articles, [name]: '' };
  intent[side] = name;
  if (track) intent[key] = track;
}
// Une phrase d'humeur part au lot humeur (socle.js), sauf si elle désigne le titre en cours ou s'arrête avant la
// destination : le voyage garde alors le titre, ou demande « jusqu'où ? ».
export function staysOnVoyage(text) {
  const p = parse(text);
  return Boolean(p.asksTo || isNowPlaying(p.from) || isNowPlaying(p.to));
}
const hasTitle = (i) => Boolean(i.startTrack || i.endTrack || isNowPlaying(i.from) || isNowPlaying(i.to));

// Un modèle remplit toujours un départ, quitte à l'inventer (« jazz ») : on ne le garde que s'il vient de la phrase,
// ou s'il traduit un lieu dit comme départ (« de Lagos » → afrobeats). Les phrases d'humeur gardent leur table.
function saidDeparture(from, text, local) {
  const said = ` ${fold(text).replace(/[^a-z0-9&]+/g, ' ')} `;
  if (local.from && PLACES.has(fold(local.from))) return true;
  if (fold(from).split(/[^a-z0-9&]+/).some((w) => w.length >= 3 && said.includes(` ${w} `))) return true;
  return [...PLACES].some((place) => new RegExp(` (?:de|depuis|d) ${place} `).test(said));
}
function grounded(intent, text, local) {
  if (intent.intent !== 'plan' || intent.mood || !intent.from || isNowPlaying(intent.from) || saidDeparture(intent.from, text, local)) return intent;
  return { ...intent, from: null, ...(local.from ? { unknownFrom: local.from } : {}) };
}

// La réponse à « jusqu'où ? » : « de la samba », « jusqu'à Londres » ; le départ déjà dit est gardé.
const PENDING_MAX_AGE_MS = 2 * 60 * 1000;
const YES_RE = /^(?:(?:oui|ouais|ouaip|yes|exactement|exact|c'est (?:ca|bien ca|lui|elle)|tout a fait|voila|carrement|vas y)[\s,.!]*)+$/;
const NO_RE = /^(?:non|nan|pas du tout|pas (?:lui|elle|ca))\b/;
export function answerTo(pending, text, now = Date.now()) {
  if (!pending || now - pending.at > PENDING_MAX_AGE_MS) return null;
  const said = parse(text);
  const folded = fold(text).trim();
  if (said.intent === 'fiche' || said.intent === 'why' || /\b(?:annule|laisse tomber|rien|stop)\b/.test(folded)) return null;
  const { asksTo, asksFrom, confirm, unknownFrom, ...before } = pending.intent;
  if (confirm && YES_RE.test(folded)) {
    const next = { ...before };
    applyName(next, confirm);
    return next;
  }
  if (confirm && NO_RE.test(folded)) return { ...before, [confirm.side]: null, ...(confirm.side === 'to' ? { asksTo: true } : { asksFrom: true }) };
  if (NO_RE.test(folded)) return null;
  const side = confirm?.side ?? (asksFrom ? 'from' : 'to');
  // Une phrase complète est une nouvelle demande, pas une réponse.
  if (said.from && (side === 'to' || said.to)) return null;
  let value = said[side] ?? (side === 'to' ? said.via?.[0] : null);
  let article = said.articles?.[value];
  if (!value && said.intent === 'inconnu' && String(text).trim().split(/\s+/).length <= 8) {
    ({ query: value, article } = clean(String(text).replace(/^\s*(?:jusqu['’]\s*(?:à|a|au|aux|en)|vers|à|au|aux|en|de|depuis|on part (?:de|du))\s+/iu, '')));
  }
  if (!value || LEADING.has(fold(value))) return null;
  const next = { ...before, [side]: value, via: [...(before.via ?? []), ...(said.via ?? []).filter((v) => v !== value)], articles: { ...before.articles, ...said.articles, ...(article ? { [value]: article } : {}) } };
  delete next[side === 'from' ? 'startTrack' : 'endTrack'];
  return next;
}

const SELECT_MAX_AGE_MS = 5 * 60 * 1000;

function fresh(select, context) {
  if (!select || select.artistId == null) return false;
  const now = context.now ?? Date.now();
  const planAt = context.lastPlan?.at ?? -Infinity;
  const at = select.at ?? now;
  return at >= planAt && now - at <= SELECT_MAX_AGE_MS;
}

// Sans artiste choisi : l'underground qui joue, sinon le dernier du trajet (la découverte entendue juste avant
// l'arrivée, celle dont on parle à la fin du voyage).
function undergroundTarget(context) {
  const tracks = context.lastPlan?.plan?.tracks ?? [];
  const current = context.current?.id;
  return tracks.find((t) => t.underground && t.id === current) ?? tracks.findLast((t) => t.underground) ?? null;
}

// « Fais-moi une playlist pour mon voyage à São Paulo » : cette arrivée sans départ part de Paris, d'où se joue la
// démo. La grammaire la comprend seule, sans modèle : même trajet sur le K8 et sur un Mac, avec ou sans Claude local.
const DEFAULT_FROM = 'Paris';
const ARRIVAL_ONLY_RE = /\b(?:voyage|trajet|route|aller|vais|pars|partir|envole|direction)\s+(?:a|au|aux|en|vers|pour|jusqu'a)\s+([^\s,;][^,;]*?)\s*(?:[.!?,;]|$)/;
function arrivalOnly(out, articles, norm, map, src) {
  if (out.intent !== 'plan' || out.from || out.to || out.via.length) return;
  const m = norm.match(ARRIVAL_ONLY_RE);
  if (!m) return;
  const start = m.index + m[0].lastIndexOf(m[1]);
  const p = clean(src.slice(map[start], map[start + m[1].length]));
  if (!p.query) return;
  // Seulement pour l'arrivée de la démo : ailleurs, aucun départ par défaut (titre qui joue, sinon « d'où on part ? »).
  if (BRAZIL.has(fold(p.query))) out.from = DEFAULT_FROM;
  out.to = p.query;
  if (p.article) articles[p.query] = p.article;
}

// Le cerveau, du plus rapide au plus lent :
//   1. la grammaire locale, si elle comprend la phrase en entier (le trajet du pitch reste instantané et déterministe) ;
//   2. sinon, en même temps : le modèle de langage du lot voix (voice.understand, Gemini, #15) et Claude Code en local
//      (POST /plan/api/understand, claude -p). La voix est gardée si elle répond en 2,5 s par un vrai modèle (pas sa
//      table d'humeur, model « table ») ; sinon Claude, 25 s au plus. Une table ne passe jamais devant Claude ;
//   3. à défaut, la grammaire locale telle quelle. En mode démo (?demo=1), jamais de modèle.
const UNDERSTAND_TIMEOUT_MS = 2500;
const CLAUDE_TIMEOUT_MS = 25000;
const KNOWN_TIMEOUT_MS = 800;
const TRACK_TIMEOUT_MS = 6000;
const complete = (i) => (i.intent === 'plan' && i.from && i.to) || i.intent === 'fiche' || i.intent === 'why' || i.intent === 'hum';
// Un trajet compris par la grammaire n'est sûr que si la carte reconnaît chaque étape (« chez moi », « sao polo »,
// « un truc triste » passent la grammaire mais pas la carte) : sinon le modèle reprend la phrase. Si la carte ne
// répond pas en 800 ms, on garde la grammaire.
async function onMap(intent, env) {
  if (intent.intent !== 'plan') return true;
  const fetchFn = env.fetch ?? globalThis.fetch?.bind(globalThis);
  if (!fetchFn) return true;
  const zones = [intent.from, ...intent.via, intent.to];
  const query = zones.map((z) => `q=${encodeURIComponent(z)}`).join('&');
  const ask = fetchFn(`/plan/api/known?${query}`, { cache: 'no-store', credentials: 'same-origin' })
    .then((res) => (res.ok ? res.json() : null))
    .then((body) => (Array.isArray(body?.known) && body.known.length === zones.length ? body.known.every(Boolean) : true))
    .catch(() => true);
  return (await within(ask, env.knownTimeoutMs ?? KNOWN_TIMEOUT_MS)) ?? true;
}
function within(p, ms) {
  let timer;
  const late = new Promise((r) => { timer = setTimeout(() => r(null), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

// Les intentions que seule la voix sait rendre : Claude local ne connaît que plan, fiche, why et inconnu.
const VOICE_ONLY = new Set(['question', 'conseil', 'ouvrir', 'hum']);
// Réponse de la voix déjà arrivée, lue sans attendre (promesse → réponse).
const settled = new WeakMap();
function askVoice(voice, text, context) {
  const c = context.current;
  const options = c ? { context: { current: { title: c.title, artist: c.artist, artistId: c.artistId } } } : {};
  const p = Promise.resolve()
    .then(() => voice.understand(text, options))
    .then((r) => (r?.intent?.intent ? r : null))
    .catch((err) => { console.warn('[agent] modèle du lot voix indisponible', err); return null; });
  p.then((r) => { if (r) settled.set(p, r); });
  return p;
}
function fromModel(understood, text, local) {
  const intent = grounded({ via: [], avoid: [], ...understood.intent }, text, local);
  // Départ écarté : la phrase du modèle annoncerait le départ inventé.
  return { intent, say: intent.from === understood.intent.from ? understood.say : undefined, source: 'model' };
}

async function askClaude(text, env) {
  const fetchFn = env.fetch ?? globalThis.fetch?.bind(globalThis);
  if (!fetchFn) return null;
  try {
    const res = await fetchFn('/plan/api/understand', { method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    return res.ok ? (await res.json())?.intent ?? null : null;
  } catch {
    return null;
  }
}

export async function understand(text, context = {}, env = {}) {
  const answer = answerTo(context.pending, text);
  let local = await withTitles(answer ?? parse(text), context, env);
  // « Emmène-moi à São Paulo » : le voyage du pitch, compris sans modèle (Gemini ou Claude peuvent refuser).
  if (local.intent === 'inconnu' && PITCH_SAID.test(fold(text))) local = parse('jusqu’à São Paulo');
  if (local.intent === 'plan' && !local.confirm && pitchTrip(local.to, context, local.endTrack)) return { intent: local, source: 'local' };
  // Un titre compris, ou une destination à demander : aucun modèle ne réécrit la phrase ni ne devine la destination.
  if (local.intent === 'plan' && (hasTitle(local) || local.asksTo || local.asksFrom || local.confirm || answer)) return { intent: local, source: 'local' };
  const demo = env.demo ?? /[?&]demo=1\b/.test(win()?.location?.search ?? '');
  if (demo || (complete(local) && (await onMap(local, env)))) return { intent: local, source: 'local' };
  // La voix (Gemini) et Claude local partent ensemble : une voix en panne ne coûte plus 2,5 s d'attente avant Claude.
  const voice = env.voice ?? win()?.voice;
  const fromVoice = typeof voice?.understand === 'function' ? askVoice(voice, text, context) : null;
  const fromClaude = env.claude !== false ? askClaude(text, env) : null;
  const voiced = fromVoice && (await within(fromVoice, env.understandTimeoutMs ?? UNDERSTAND_TIMEOUT_MS));
  // 1. La voix répond à temps, avec un vrai modèle : elle garde la main.
  //    Sauf un conseil ou une question alors que la grammaire entend un voyage (étapes, arrivée) : Claude tranche.
  const travel = local.intent === 'plan' && (local.to || local.via?.length) && ['conseil', 'question'].includes(voiced?.intent?.intent);
  if (voiced && voiced.model !== 'table' && !(travel && fromClaude)) return fromModel(voiced, text, local);
  if (fromClaude) {
    env.onThinking?.(); // « Je réfléchis… » seulement quand on attend Claude
    const intent = await within(fromClaude, env.claudeTimeoutMs ?? CLAUDE_TIMEOUT_MS);
    // 2. Une intention Claude valide passe toujours devant la table d'humeur de la voix.
    if (intent?.intent && intent.intent !== 'inconnu') return { intent: grounded({ via: [], avoid: [], ...intent }, text, local), source: 'claude' };
    // 3. Claude ne comprend pas : une intention que lui ne connaît pas (question, conseil, ouvrir, fredonner), si la voix l'a déjà rendue.
    const late = voiced ?? settled.get(fromVoice);
    if (late && VOICE_ONLY.has(late.intent.intent)) return fromModel(late, text, local);
    if (intent?.intent) return { intent: grounded({ via: [], avoid: [], ...intent }, text, local), source: 'claude' };
  }
  // 4. Sans Claude : la voix, même par sa table, plutôt que rien.
  const kept = voiced ?? settled.get(fromVoice);
  if (kept) return fromModel(kept, text, local);
  // Aucun modèle : un départ que rien ne reconnaît n'est pas envoyé au planificateur.
  return { intent: local.unknownFrom && !PLACES.has(fold(local.from)) ? { ...local, from: null } : local, source: 'local' };
}

export function handle(input, context = {}) {
  const intent = input?.intent ?? parse(input?.text ?? '');

  if (intent.intent === 'hum') {
    return { intent, say: input?.say || 'Vas-y, fredonne-moi ce son.', calls: [{ tool: 'hum', args: {} }] };
  }

  if (intent.intent === 'question') {
    const say = intent.answer || input?.say || "Je n'ai pas la réponse.";
    return { intent, say, calls: intent.artistId != null ? [{ tool: 'flyTo', args: { artistId: intent.artistId } }] : [] };
  }

  if (intent.intent === 'fiche') {
    const select = fresh(context.lastSelect, context) ? context.lastSelect : null;
    const artistId = select?.artistId ?? undergroundTarget(context)?.artistId;
    if (artistId == null) {
      return { intent, say: "Clique sur un artiste de la carte, puis redemande-moi qui c'est.", calls: [] };
    }
    const tracks = context.lastPlan?.plan?.tracks ?? [];
    const track = tracks.find((t) => select?.trackId != null && t.id === select.trackId) ?? tracks.find((t) => t.artistId === artistId);
    const fiche = track?.why ? { artistId, why: track.why } : { artistId };
    return { intent, say: '', calls: [{ tool: 'flyTo', args: { artistId } }, { tool: 'fiche', args: fiche }] };
  }

  if (intent.intent === 'why') {
    const select = fresh(context.lastSelect, context) ? context.lastSelect : null;
    const trackId = context.current?.id ?? select?.trackId ?? context.lastPlan?.plan?.tracks?.[0]?.id;
    if (trackId == null) return { intent, say: "Lance un voyage d'abord, je t'expliquerai chaque titre.", calls: [] };
    return { intent, say: '', calls: [{ tool: 'why', args: { trackId } }] };
  }

  if (intent.intent === 'plan') {
    const via = [...intent.via];
    let { from, to, startTrack, endTrack } = intent;
    if (intent.confirm) {
      return { intent, say: `Tu veux dire ${intent.confirm.name} ?`, calls: [], pending: intent };
    }
    // Le voyage du pitch passe avant tout le reste : départ, titre qui joue ou non, durée, « sans » n'y changent rien.
    if (pitchTrip(to ?? via.at(-1), context, endTrack)) {
      const args = { ...PITCH_ARGS, via: [...PITCH_ARGS.via] };
      return { intent, say: sayPlan(args), calls: [{ tool: 'plan', args }] };
    }
    if (isNowPlaying(from)) startTrack ??= playing(context) ?? undefined;
    if (isNowPlaying(to)) endTrack ??= playing(context) ?? undefined;
    if ((isNowPlaying(from) && !startTrack) || (isNowPlaying(to) && !endTrack)) {
      return { intent, say: 'Je n’entends aucun titre. Lance une musique, puis redis-moi ton voyage.', calls: [] };
    }
    // L'artiste du titre est l'étoile de départ ; le titre d'arrivée nomme la destination.
    const articles = { ...intent.articles };
    if (startTrack) from = startTrack.artist;
    if (endTrack) { to = endTrack.title; delete articles[to]; }
    if (!to && via.length) to = via.pop();
    // Aucun départ par défaut : le titre qui joue, sinon la question.
    if (!from && context.current?.artist) {
      startTrack = playing({ current: context.current }) ?? undefined;
      from = context.current.artist;
    }
    if (!to && (from || intent.asksTo)) {
      const start = startTrack ? ` On part de ${startTrack.title} de ${startTrack.artist}.` : '';
      return { intent, say: `Jusqu’où ?${start} Dis-moi un style, un artiste ou un titre.`, calls: [], pending: { ...intent, startTrack, asksTo: true } };
    }
    if (!from && to) {
      const unknown = intent.unknownFrom ? `Je n’ai pas reconnu « ${intent.unknownFrom} ». ` : '';
      return { intent, say: `${unknown}D’où on part ? Dis-moi un style, un artiste ou un titre.`, calls: [], pending: { ...intent, from: null, to, via, endTrack, asksFrom: true } };
    }
    if (!from || !to) {
      return {
        intent,
        say: `Dis-moi d'où tu pars et où tu finis. Par exemple : « ${EXAMPLE} »`,
        calls: [],
      };
    }
    let end = endTrack ?? null;
    const dest = fold(to);
    if (!end && BRAZIL.has(dest) && /\bparis\b|rap parisien/.test(fold(from))) {
      // Le voyage du pitch (Paris → Brésil) : un détour par la drill UK puis la samba si la phrase n'en donne pas, et l'arrivée sur le son retrouvé.
      if (!via.length) via.push(...DETOURS.filter((d) => fold(d) !== dest));
      else if (!dest.endsWith('samba') && !via.some((v) => fold(v).endsWith('samba'))) via.push('samba');
      end = arrival(context);
    }
    const args = { from, via, to };
    if (intent.minutes) args.minutes = intent.minutes;
    if (intent.avoid.length) args.avoid = intent.avoid;
    if (startTrack) args.start = startTrack.id;
    if (end) args.end = end.id;
    const spoken = { ...args, ...(startTrack ? { from: startTrack.title } : {}) };
    if (startTrack) articles[startTrack.title] = '';
    const say = sayPlan(spoken, endTrack ? { ...articles, [to]: '' } : articles);
    return { intent, say, calls: [{ tool: 'plan', args }] };
  }

  return { intent, say: input?.say || `Je n'ai pas compris. Essaie : « ${EXAMPLE} »`, calls: [] };
}

// ---------------------------------------------------------------------------

export function planUrl(args) {
  const q = new URLSearchParams();
  q.set('from', String(args.from));
  for (const v of args.via ?? []) q.append('via', v);
  q.set('to', String(args.to));
  if (args.minutes) q.set('minutes', String(args.minutes));
  for (const a of args.avoid ?? []) q.append('avoid', a);
  if (args.start) q.set('start', String(args.start));
  if (args.end) q.set('end', String(args.end));
  return `/plan/api/plan?${q}`;
}

const win = () => (typeof window !== 'undefined' ? window : undefined);

// La fiche se lit par voice.openFiche(artistId, { why }) (lot voix), sinon window.openFiche.
export function openFiche(env, artistId, why) {
  const voice = env.voice ?? win()?.voice;
  const opts = why ? { why } : {};
  if (typeof voice?.openFiche === 'function') return voice.openFiche(artistId, opts);
  return (env.openFiche ?? win()?.openFiche)?.(artistId, opts);
}

// Pendant une fiche (fiche:open -> fiche:close), l'agent ne parle pas par-dessus.
// Garde-fou : une fiche ouverte depuis plus d'une minute est considérée fermée.
function ficheOpen(state, now) {
  return Boolean(state?.ficheAt && now - state.ficheAt < 60000);
}

// Les coutures se résolvent à chaque appel : les vrais modules peuvent arriver après.
function resolve(env, key) {
  return env[key] ?? win()?.[key];
}

async function quietly(p) {
  try {
    return await p;
  } catch (err) {
    console.warn('[agent]', err);
    return undefined;
  }
}

async function getJson(fetchFn, url) {
  const res = await fetchFn(url, { headers: { accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' });
  let body = null;
  try {
    body = await res.json();
  } catch {}
  return { ok: res.ok, status: res.status, body };
}

export async function run(result, env = {}) {
  const state = env.state;
  const now = env.now ?? (() => Date.now());
  const fetchFn = env.fetch ?? globalThis.fetch?.bind(globalThis);
  const animate = env.animate ?? voyageAnimate;
  const ui = env.ui ?? { error: voyageShowError };
  // Une demande plus récente rend celle-ci périmée : on ne parle et n'agit plus.
  const stale = env.stale ?? (() => false);
  const say = (text) => (stale() || ficheOpen(state, now()) ? Promise.resolve() : quietly(resolve(env, 'voice')?.say?.(text)));
  const select = env.select ?? ((sel) => state && (state.lastSelect = { ...sel, at: now() }));
  const animEnv = {
    ...env,
    select,
    get map() { return resolve(env, 'map'); },
    get player() { return resolve(env, 'player'); },
    get openFiche() { return resolve(env, 'openFiche'); },
    get voice() { return resolve(env, 'voice'); },
  };

  const spoken = result.say ? say(result.say) : Promise.resolve();
  const outputs = [];
  for (const call of result.calls ?? []) {
    if (stale()) break;
    const { tool, args } = call;
    if (tool === 'plan') {
      let reply;
      try {
        reply = await getJson(fetchFn, planUrl(args));
      } catch {
        reply = { ok: false, body: null };
      }
      if (!reply.ok || !Array.isArray(reply.body?.tracks)) {
        const departure = reply.body?.error === 'zone_inconnue' && reply.body.query === String(args.from);
        if (departure && state) state.pending = { intent: { intent: 'plan', from: null, to: args.to, via: args.via ?? [], avoid: args.avoid ?? [], ...(args.minutes ? { minutes: args.minutes } : {}), asksFrom: true }, at: now() };
        const msg = departure
          ? `Je n’ai pas reconnu « ${reply.body.query} ». D’où on part ?`
          : reply.body?.error === 'zone_inconnue'
          ? `Je ne trouve pas « ${reply.body.query} » sur la carte. Essaie un genre, une ville ou un artiste.`
          : 'Le planificateur ne répond pas, réessaie dans un instant.';
        ui.error?.(msg, animEnv);
        await spoken;
        await say(msg);
        outputs.push({ tool, ok: false, error: reply.body?.error ?? 'reseau' });
        continue;
      }
      if (stale()) break;
      const plan = reply.body;
      if (state) state.lastPlan = { plan, args, at: now() };
      await quietly(animate(plan, animEnv));
      outputs.push({ tool, ok: true, plan });
    } else if (tool === 'flyTo') {
      await quietly(resolve(env, 'map')?.flyTo?.(args.artistId));
      outputs.push({ tool, ok: true });
    } else if (tool === 'fiche') {
      await spoken;
      if (stale()) break;
      await quietly(openFiche(env, args.artistId, args.why));
      outputs.push({ tool, ok: true });
    } else if (tool === 'why') {
      let why = '';
      try {
        const reply = await getJson(fetchFn, `/plan/api/why?id=${encodeURIComponent(args.trackId)}`);
        why = reply.ok ? reply.body?.why ?? '' : '';
      } catch {}
      await spoken;
      await say(why || "Je n'ai pas encore d'explication pour ce titre.");
      outputs.push({ tool, ok: Boolean(why), why });
    } else if (tool === 'hum') {
      // Le fredonnement (lot #13) écoute cet événement pour ouvrir son micro.
      win()?.dispatchEvent?.(new CustomEvent('agent:hum'));
      outputs.push({ tool, ok: true });
    } else {
      outputs.push({ tool, ok: false, error: 'outil_inconnu' });
    }
  }
  await spoken;
  return outputs;
}

// ---------------------------------------------------------------------------
// Branchement navigateur : contexte (dernière sélection, titre en cours, dernier plan).

export const state = { lastSelect: null, lastPlan: null, current: null, loaded: null, pending: null, ficheAt: 0 };

let generation = 0;

export function ask(text, env = {}) {
  const mine = ++generation;
  const stale = () => mine !== generation;
  return understand(text, state, env).then(({ intent, say, source }) => {
    const result = { ...handle({ text, intent, say }, state), source };
    if (stale()) return { ...result, outputs: [] };
    if (result.intent.intent === 'plan') state.pending = result.pending ? { intent: result.pending, at: Date.now() } : null;
    // La page apprend la réponse avant que la voix la dise (une réponse sans action s'écrit pendant qu'on l'entend).
    try { env.onResult?.(result); } catch { /* l'affichage ne bloque jamais la réponse */ }
    return run(result, { state, stale, ...env }).then((outputs) => ({ ...result, outputs }));
  });
}

// Barre de voix du lot voix : voice.mount(zone, { onHeard }) avec heard = { text, words }.
let voiceMounted = false;
export function mountVoice(zone) {
  const w = win();
  const voice = w?.voice;
  const target = zone ?? w?.document?.getElementById('voice');
  if (voiceMounted || typeof voice?.mount !== 'function' || !target) return false;
  voiceMounted = true;
  voice.mount(target, { onHeard: (heard) => ask(heard?.text ?? '') });
  return true;
}

// Écoute une phrase (voice.listen -> { text, words }) puis la traite.
export async function listen(env = {}) {
  const voice = env.voice ?? win()?.voice;
  const heard = await voice?.listen?.();
  const text = typeof heard === 'string' ? heard : heard?.text ?? '';
  return text ? ask(text, env) : null;
}

const w = win();
if (w && typeof w.addEventListener === 'function') {
  w.addEventListener('fiche:open', () => { state.ficheAt = Date.now(); });
  w.addEventListener('fiche:close', () => { state.ficheAt = 0; });
  mountVoice();
  w.document?.addEventListener?.('DOMContentLoaded', () => mountVoice());
  w.addEventListener('voice:ready', () => mountVoice());
  w.addEventListener('map:select', (ev) => {
    if (ev?.detail) state.lastSelect = { ...ev.detail, at: Date.now() };
  });
  w.addEventListener('track:change', (ev) => {
    if (ev?.detail) state.current = ev.detail;
  });
  w.agent = { handle, run, ask, parse, understand, state, mountVoice, listen };
}

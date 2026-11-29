// La fiche « c'est qui ? » d'un artiste (lot « voix », ticket #15).
// Règle de l'équipe : on ne raconte que des artistes dont l'identité est vérifiable.
// Ordre : fiche préparée (relue à la main) → Wikidata + Wikipédia FR → MusicBrainz → refus.
// Rien n'est inventé : la bio est un extrait coupé proprement, jamais une réécriture libre.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PREPARED} from './preparees.ts';

/** Faits tirés du catalogue Deezer : de quoi répondre à « c'est quel style ? », « il ressemble à qui ? », « depuis quand ? ». */
export type Facts = {
  fans: number | null;
  genres: string[]; // genres Deezer de ses albums, du plus fréquent au moins fréquent
  topTracks: {id: number; title: string}[];
  related: {id: number; name: string}[];
  firstRelease: string | null; // année de la plus ancienne sortie connue
  lastRelease: string | null;
};

export type Fiche = {
  artistId: string;
  name: string;
  country: string | null;
  /** Texte à dire, environ 20 secondes (350 caractères au plus). */
  bio20s: string;
  human: true;
  sources: string[];
  /** Absent si le catalogue Deezer n'a pas répondu : la fiche reste lisible sans. */
  facts?: Facts;
  /** Fiche relue à la main (preparees.ts) : rien ne la remplace, ni Wikidata, ni la biographie Deezer. */
  prepared?: true;
  /** Fiche préparée seulement : genres fixés à la main, qui remplacent ceux lus sur les albums Deezer quand ils trompent. */
  genres?: string[];
  /**
   * La fiche telle qu'elle se lit DANS le voyage figé (demo.ts) : texte affiché et texte dit, écrits pour ce voyage.
   * `why` est la raison que ce voyage donne pour cet artiste : la page ne prend ce texte que si elle ouvre la fiche avec
   * cette raison-là, donc depuis ce voyage. Ailleurs (galaxie, autre voyage), la fiche habituelle est lue.
   */
  voyage?: {why: string; bio20s: string; spoken: string};
};

export type FicheOptions = {
  cacheDir?: string; // data/fiches/ ; sans dossier, pas de cache disque
  factsWaitMs?: number; // temps laissé aux chiffres Deezer avant de rendre une fiche préparée sans eux (1 500 ms)
  fetcher?: typeof fetch;
  prepared?: Record<string, Fiche>;
  retryMs?: number; // attente maximale avant de réessayer une source saturée (0 : ne pas réessayer)
};

const USER_AGENT = 'hackathon-music-app/0.1 (local dev)';
const HOSTS = new Set(['www.wikidata.org', 'fr.wikipedia.org', 'musicbrainz.org', 'api.deezer.com']);
export const BIO_MAX = 350;

/** Un artiste connu du catalogue mais sans identité vérifiée (ni Wikidata, ni MusicBrainz). */
export type Catalog = {artistId: string; name: string; facts: Facts};

const NUMBERS: Record<string, string> = {zero: '0', un: '1', deux: '2', trois: '3', quatre: '4', cinq: '5', six: '6', sept: '7', huit: '8', neuf: '9', dix: '10'};
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** « ma deux x » → « ma2x » : nombres en chiffres, mots collés. Sans nombre dicté, rend le texte tel quel. */
export function spokenDigits(text: string): string {
  const words = fold(text).split(' ');
  return words.some(w => w in NUMBERS) ? words.map(w => NUMBERS[w] ?? w).join('') : text;
}
const DIGIT_WORDS = Object.fromEntries(Object.entries(NUMBERS).map(([word, digit]) => [digit, word]));
/** Un nom tel qu'on le prononce, collé : « MA2X », « ma deux x » et « ma 2 X » donnent tous « madeuxx ». */
export function spokenKey(name: string): string {
  return fold(name.replace(/&/g, ' et ')).replace(/\d/g, d => DIGIT_WORDS[d] ?? d).replace(/ /g, '');
}
/**
 * Un nom entendu peut-il être cet artiste ? Oui s'ils se prononcent pareil, ou si l'un n'est que le début de l'autre à
 * une lettre près (la transcription avale souvent la dernière syllabe). Les noms très courts doivent être identiques.
 */
export function soundsLike(candidate: string, heard: string): boolean {
  const a = spokenKey(candidate), b = spokenKey(heard);
  if (!a || !b) return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 5 && long.length - short.length <= 1 && long.startsWith(short);
}
/** Deux noms désignent le même artiste : identiques une fois sans accents, sans casse et sans espaces. */
export function sameName(a: string, b: string): boolean {
  const x = fold(a).replace(/ /g, ''), y = fold(b).replace(/ /g, '');
  return Boolean(x) && x === y;
}

const roundDown = (n: number) => { const unit = 10 ** Math.max(0, String(Math.floor(n)).length - 2); return Math.floor(n / unit) * unit; };
const spaced = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ' ');
/**
 * Ce qu'on peut dire à voix haute d'un artiste connu du seul catalogue : son style, son audience, ses titres, ses
 * voisins. Phrases bâties sur les chiffres de Deezer, sans modèle de langage : rien n'est inventé, et rien n'est dit
 * de sa vie ni de son origine, qu'on ne connaît pas.
 */
export function spokenCatalog(found: Catalog): string {
  const f = found.facts, parts: string[] = [];
  // « classé en pop » : tournure sans article, le genre d'un style (la pop, le rap) n'est pas connu d'avance.
  const genre = f.genres[0]?.toLowerCase().replace(/\s*\/\s*/g, ' et ');
  const fans = f.fans != null && f.fans >= 100 ? `plus de ${spaced(roundDown(f.fans))} fans` : '';
  parts.push(genre ? `${found.name} est classé en ${genre} sur Deezer${fans ? `, avec ${fans}` : ''}.` : `${found.name} est sur Deezer${fans ? `, avec ${fans}` : ''}.`);
  // Deux phrases, pas plus (demande d'Ethan : court à l'oreille). Les artistes proches sont affichés dans la fiche, qui
  // porte aussi la mention « Catalogue Deezer, pas de biographie vérifiée » : inutile de les dire.
  const titles = f.topTracks.slice(0, 2).map(t => t.title);
  if (titles.length) parts.push(titles.length > 1 ? `Titres phares : ${titles[0]} et ${titles[1]}.` : `Titre phare : ${titles[0]}.`);
  return parts.join(' ');
}
/** Borne des chiffres venus du navigateur (lus par GraphQL avec le compte connecté) : types, tailles et nombres d'éléments. */
export function cleanFacts(raw: any): Facts | null {
  if (!raw || typeof raw !== 'object') return null;
  // Les chevrons partent : ce texte est dit à voix haute et donné au modèle, une balise n'y a rien à faire.
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const list = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.slice(0, max) : []);
  const year = (v: unknown) => (typeof v === 'string' && /^(19|20)\d\d$/.test(v) ? v : null);
  return {
    fans: Number.isFinite(raw.fans) && raw.fans >= 0 && raw.fans < 1e10 ? Math.floor(raw.fans) : null,
    genres: list(raw.genres, 3).map(g => text(g, 40)).filter(Boolean),
    topTracks: list(raw.topTracks, 3).map(t => ({id: Number.isInteger(t?.id) ? t.id : 0, title: text(t?.title, 120)})).filter(t => t.title),
    related: list(raw.related, 5).map(a => ({id: Number.isInteger(a?.id) ? a.id : 0, name: text(a?.name, 120)})).filter(a => a.name),
    firstRelease: year(raw.firstRelease), lastRelease: year(raw.lastRelease),
  };
}
/** La fiche d'un artiste connu du seul catalogue : même forme qu'une fiche vérifiée, marquée `catalog`, sans pays ni source. */
export type CatalogFiche = Omit<Fiche, 'human'> & {human: false; catalog: true};
export function catalogFiche(found: Catalog): CatalogFiche {
  return {artistId: found.artistId, name: found.name, country: null, bio20s: spokenCatalog(found), human: false, catalog: true, sources: [], facts: found.facts};
}

/** Longueur visée pour la première phrase : la voix n'en dit que 130 caractères environ (huit secondes). */
export const FIRST_SENTENCE_MAX = 130;
const DATE_KEEP_MAX = 90;
const MONTHS = 'janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre';
const FULL_DATE = `le \\d{1,2}(?:er)? (?:${MONTHS}) \\d{3,4}`;
// Adjectifs de nationalité, au masculin (féminin et pluriel ajoutés par le motif) ; « canado-américain » passe par le préfixe.
const NATIONALITY = '(?:[a-zé]+-)*(?:français|belge|britannique|anglais|écossais|gallois|irlandais|américain|canadien|québécois|congolais|sénégalais|ivoirien|camerounais|malien|guinéen|gabonais|comorien|marocain|algérien|tunisien|égyptien|libanais|arménien|brésilien|portoricain|dominicain|jamaïcain|haïtien|cubain|mexicain|argentin|colombien|chilien|nigérian|ghanéen|sud-africain|australien|allemand|autrichien|italien|espagnol|portugais|suisse|néerlandais|suédois|norvégien|danois|finlandais|islandais|polonais|russe|ukrainien|grec|turc|israélien|indien|chinois|japonais|coréen|sud-coréen)(?:ne|e)?s?';
/**
 * Raccourcit la première phrase d'une bio Wikipédia, la seule que la voix est sûre de dire. Seulement des suppressions :
 * chaque mot gardé est un mot de la source, dans le même ordre. On retire, dans cet ordre et tant que la phrase dépasse
 * FIRST_SENTENCE_MAX : les dates complètes (« né le 3 décembre 1995 à Uccle » → « né à Uccle »), les autres noms
 * (« mononyme de… », « de son nom complet… », « également dit… »), les longues listes de métiers (deux gardés), les incises
 * qui suivent l'essentiel, le lieu de naissance en incise, puis le vrai nom en incise.
 */
function shortFirstSentence(text: string): string {
  const match = text.match(/^.*?[.!?](?=\s|$)/);
  const head = match ? match[0] : text;
  const rest = text.slice(head.length);
  const tidy = (s: string) => {
    s = s.replace(/,\s*(?:né|née|nés|nées)\s*(?=[,.]|$)/g, '').replace(/\s*,\s*,/g, ',').replace(/\s+([,.])/g, '$1').replace(/\s+/g, ' ').trim();
    // Dernière incise du sujet retirée : « 21 Savage, est » redevient « 21 Savage est ».
    const verb = s.search(/ (?:est|était|sont|étaient) /);
    if (verb > 0 && /^[^,]+,$/.test(s.slice(0, verb))) s = s.slice(0, verb - 1) + s.slice(verb);
    return s;
  };
  const steps: ((s: string) => string)[] = [
    // Une date complète coûte près de deux secondes : gardée seulement dans une phrase déjà très courte.
    s => (s.length > DATE_KEEP_MAX ? s.replace(new RegExp(`\\s+(?:respectivement\\s+)?${FULL_DATE}(?:\\s+et ${FULL_DATE})?`, 'g'), '') : s),
    // (« anciennement Kanye West » reste : c'est souvent le nom que l'auditeur connaît.)
    s => s.replace(/,\s*(?:mononyme d(?:e |’|')|de son nom complet |(?:également|aussi) dite? )[^,]+(?=,)/g, ''),
    s => s.replace(new RegExp(`\\b((?:est|était) (?:un|une|des|le|la) )((?:[^,.]+?, )+[^,.]+? et [^,.]+?)(?= ${NATIONALITY}\\b)`), (_, verb: string, list: string) => {
      const items = list.split(/, | et /);
      return items.length >= 3 ? `${verb}${items[0]} et ${items[1]}` : verb + list;
    }),
    s => {
      // Incises qui suivent l'essentiel (« …, dont la musique mélange… ») : on coupe à la virgule la plus tardive qui tient.
      const verb = s.search(/ (?:est|était|sont|étaient) /);
      if (verb < 0) return s;
      const commas = [...s.matchAll(/, /g)].map(m => m.index!).filter(i => i > verb);
      if (!commas.length) return s;
      const fit = commas.filter(i => i + 1 <= FIRST_SENTENCE_MAX);
      return s.slice(0, fit.length ? fit[fit.length - 1] : commas[0]).replace(/[,;:]$/, '') + '.';
    },
    s => s.replace(/,\s*(?:né|née|nés|nées) (?:en \d{4} )?(?:à|dans) [^,]+(?=,)/, ''),
    s => s.replace(/,\s*de (?:son|leurs?) vrais? noms? [^,]+(?=,)/, ''),
  ];
  let out = head;
  for (const [i, step] of steps.entries()) {
    if (i > 0 && out.length <= FIRST_SENTENCE_MAX) break;
    const next = step(out);
    if (next !== out) out = tidy(next);
  }
  return out + rest;
}

/**
 * Coupe un texte à la dernière phrase entière qui tient dans `max` caractères, sans les parenthèses (illisibles à voix
 * haute), et raccourcit la première phrase (voir shortFirstSentence).
 */
export function spokenBio(extract: string, max = BIO_MAX): string {
  let text = extract.replace(/\s+/g, ' ').trim();
  // Les parenthèses et crochets (prononciations, dates de naissance détaillées) se lisent mal.
  for (let i = 0; i < 4 && /[([][^()[\]]*[)\]]/.test(text); i++) text = text.replace(/\s*[([][^()[\]]*[)\]]/g, '');
  // Espace oublié après une virgule (« interprète,écrivain »).
  text = text.replace(/\s+([,.;:!?])/g, '$1').replace(/,(?=\p{L})/gu, ', ').replace(/,(?:\s*,)+/g, ',').replace(/\s+/g, ' ').trim();
  text = shortFirstSentence(text);
  if (text.length <= max) return text;
  const sentences = text.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [];
  let out = '';
  for (const sentence of sentences) {
    if ((out + sentence).trim().length > max) break;
    out += sentence;
  }
  out = out.trim();
  if (out) return out;
  // Une seule phrase trop longue : on coupe au dernier mot entier.
  const cut = text.slice(0, max - 1);
  return cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : cut.length).replace(/[,;:]$/, '') + '…';
}

/** Ce que MusicBrainz dit d'un artiste lié à un identifiant Deezer. */
export type MusicBrainzArtist = {
  id: string; name: string;
  type: string | null; // Person, Group, Orchestra, Choir, Other…
  gender: string | null; // Male, Female…
  country: string | null; // code ISO 3166 (« GB »)
  begin: string | null; end: string | null; // années (naissance ou formation, décès ou séparation)
  area?: string | null; // nom de la zone tel que l'écrit MusicBrainz (souvent en anglais)
};
const FRENCH_AREAS = new Set(['France', 'Bretagne', 'Normandie', 'Provence', 'Corse', 'Martinique', 'Guadeloupe', 'Guyane']);
// Adjectif de nationalité [masculin, féminin] par code pays ; un pays absent n'est pas dit.
const ADJECTIVES: Record<string, [string, string]> = {
  FR: ['français', 'française'], BE: ['belge', 'belge'], CH: ['suisse', 'suisse'], CA: ['canadien', 'canadienne'], US: ['américain', 'américaine'],
  GB: ['britannique', 'britannique'], IE: ['irlandais', 'irlandaise'], BR: ['brésilien', 'brésilienne'], PT: ['portugais', 'portugaise'],
  ES: ['espagnol', 'espagnole'], IT: ['italien', 'italienne'], DE: ['allemand', 'allemande'], NL: ['néerlandais', 'néerlandaise'],
  SE: ['suédois', 'suédoise'], NO: ['norvégien', 'norvégienne'], DK: ['danois', 'danoise'], JP: ['japonais', 'japonaise'], KR: ['sud-coréen', 'sud-coréenne'],
  MX: ['mexicain', 'mexicaine'], AR: ['argentin', 'argentine'], CO: ['colombien', 'colombienne'], CU: ['cubain', 'cubaine'], PR: ['portoricain', 'portoricaine'],
  JM: ['jamaïcain', 'jamaïcaine'], NG: ['nigérian', 'nigériane'], GH: ['ghanéen', 'ghanéenne'], SN: ['sénégalais', 'sénégalaise'], CI: ['ivoirien', 'ivoirienne'],
  CM: ['camerounais', 'camerounaise'], CD: ['congolais', 'congolaise'], CG: ['congolais', 'congolaise'], ML: ['malien', 'malienne'], MA: ['marocain', 'marocaine'],
  DZ: ['algérien', 'algérienne'], TN: ['tunisien', 'tunisienne'], AU: ['australien', 'australienne'], AM: ['arménien', 'arménienne'], PL: ['polonais', 'polonaise'],
  RU: ['russe', 'russe'], UA: ['ukrainien', 'ukrainienne'],
};
const countryName = (code: string | null): string | null => {
  if (!code || !/^[A-Z]{2}$/.test(code)) return null;
  try { return new Intl.DisplayNames(['fr'], {type: 'region'}).of(code) || null; } catch { return null; }
};
/**
 * La fiche d'un artiste connu de MusicBrainz sans page Wikipédia FR : seulement ce que MusicBrainz et Deezer savent
 * (personne ou groupe, nationalité, année de naissance ou de formation, genre de ses albums sur Deezer). Le texte libre
 * de MusicBrainz (en anglais) n'est pas dit. `null` si l'on ne sait rien de plus que son nom.
 */
export function musicBrainzFiche(artistId: string, mb: MusicBrainzArtist, facts: Facts | null): Fiche | null {
  const group = mb.type === 'Group' || mb.type === 'Orchestra' || mb.type === 'Choir';
  const person = mb.type === 'Person';
  const female = person && mb.gender === 'Female';
  const adjective = mb.country && ADJECTIVES[mb.country] ? ADJECTIVES[mb.country][female ? 1 : 0] : '';
  const genre = facts?.genres[0]?.toLowerCase().replace(/\s*\/\s*/g, ' et ') || '';
  if (!group && !person && !adjective && !genre) return null;
  const noun = mb.type === 'Orchestra' ? 'un orchestre' : mb.type === 'Choir' ? 'un chœur' : group ? 'un groupe' : female ? 'une artiste' : 'un artiste';
  // Sans code pays, le nom de la zone n'est dit que s'il est déjà français et se dit « en … » (MusicBrainz écrit « London »).
  const where = !adjective && group && mb.area && FRENCH_AREAS.has(mb.area) ? ` référencé en ${mb.area}` : '';
  const years = group && mb.begin ? (mb.end ? `, actif de ${mb.begin} à ${mb.end}` : `, actif depuis ${mb.begin}`) : '';
  let bio = `${mb.name} est ${noun}${adjective ? ' ' + adjective : where}${genre ? `, classé${female ? 'e' : ''} en ${genre} sur Deezer` : ''}${years}.`;
  // Pour une personne, l'année de début est sa naissance : on ne la dit que si l'on sait accorder « né ».
  if (person && mb.begin && (mb.gender === 'Male' || female)) bio += ` ${female ? 'Elle est née' : 'Il est né'} en ${mb.begin}${mb.end ? ` et ${female ? 'morte' : 'mort'} en ${mb.end}` : ''}.`;
  return {artistId, name: mb.name, country: countryName(mb.country), bio20s: bio, human: true, sources: [`https://musicbrainz.org/artist/${mb.id}`]};
}
// Fiche MusicBrainz d'une version précédente (« référencé en London, actif depuis 1990 ») : à refaire, pas à redire.
// Le texte actuel ne dit jamais « un artiste référencé en » ni « un artiste, actif depuis ».
const LEGACY_MUSICBRAINZ = /Sur MusicBrainz, sa fiche précise| est un artiste référencé en | est un artiste, actif depuis \d{4}\./;

export function createFiches(options: FicheOptions = {}) {
  const fetcher = options.fetcher || fetch;
  const prepared = options.prepared || PREPARED;
  const retryMs = options.retryMs ?? 8000;
  const memory = new Map<string, Fiche | null>();

  async function getJson(url: string): Promise<any | null> {
    if (!HOSTS.has(new URL(url).host)) throw new Error('invalid_upstream');
    const request = () => fetcher(url, {
      redirect: 'follow', signal: AbortSignal.timeout(10_000),
      headers: {'User-Agent': USER_AGENT, Accept: 'application/json'},
    });
    let response = await request();
    // Une redirection ne doit pas nous emmener hors des hôtes autorisés.
    if (response.url && !HOSTS.has(new URL(response.url).host)) throw new Error('invalid_upstream');
    // Limite de débit : la source dit combien attendre (quelques secondes). On patiente une fois, pas plus.
    if (response.status === 429 && retryMs > 0) {
      const asked = Number(response.headers.get('retry-after')) * 1000;
      await new Promise(resolve => setTimeout(resolve, Math.min(Number.isFinite(asked) && asked > 0 ? asked : retryMs, retryMs)));
      response = await request();
    }
    if (response.status === 404) return null;
    // Wikimedia limite les appels par adresse IP, et tout le hackathon partage la même : on le dit, on ne met rien en cache.
    if (response.status === 429) throw new Error('upstream_busy');
    if (!response.ok) throw new Error('upstream_failed');
    return response.json();
  }

  const claimIds = (entity: any, property: string): string[] =>
    (entity?.claims?.[property] || []).map((c: any) => c?.mainsnak?.datavalue?.value?.id).filter((x: unknown) => typeof x === 'string');

  async function fromWikidata(artistId: string): Promise<Fiche | null> {
    const search = await getJson('https://www.wikidata.org/w/api.php?action=query&list=search&format=json&srlimit=1&srsearch=' + encodeURIComponent(`haswbstatement:P2722=${artistId}`));
    const qid: unknown = search?.query?.search?.[0]?.title;
    if (typeof qid !== 'string' || !/^Q\d+$/.test(qid)) return null;
    const entities = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&ids=${qid}&props=sitelinks%7Cclaims%7Clabels&sitefilter=frwiki&languages=fr%7Cen`);
    const entity = entities?.entities?.[qid];
    if (!entity) return null;
    const name: string = entity.labels?.fr?.value || entity.labels?.en?.value || '';
    const title: string | undefined = entity.sitelinks?.frwiki?.title;
    if (!name || !title) return null; // pas de page Wikipédia FR : MusicBrainz prend le relais
    const summary = await getJson('https://fr.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')));
    const extract: unknown = summary?.extract;
    if (typeof extract !== 'string' || extract.trim().length < 40 || summary?.type === 'disambiguation') return null;
    // Pays d'origine (P495), sinon nationalité (P27).
    const countryId = claimIds(entity, 'P495')[0] || claimIds(entity, 'P27')[0];
    let country: string | null = null;
    if (countryId) {
      const c = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&ids=${countryId}&props=labels&languages=fr`).catch(() => null);
      country = c?.entities?.[countryId]?.labels?.fr?.value || null;
    }
    return {
      artistId, name, country, bio20s: spokenBio(extract), human: true,
      sources: [`https://www.wikidata.org/wiki/${qid}`, `https://fr.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`],
    };
  }

  async function fromMusicBrainz(artistId: string): Promise<MusicBrainzArtist | null> {
    const link = await getJson('https://musicbrainz.org/ws/2/url?fmt=json&inc=artist-rels&resource=' + encodeURIComponent(`https://www.deezer.com/artist/${artistId}`));
    const artist = (link?.relations || []).map((r: any) => r?.artist).find((a: any) => a?.id && a?.name);
    if (!artist) return null;
    const detail = await getJson(`https://musicbrainz.org/ws/2/artist/${encodeURIComponent(artist.id)}?fmt=json`).catch(() => null);
    const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
    const year = (v: unknown) => (typeof v === 'string' && /^\d{4}/.test(v) ? v.slice(0, 4) : null);
    const codes = detail?.area?.['iso-3166-1-codes'];
    return {
      id: String(artist.id), name: String(artist.name).slice(0, 120), type: str(detail?.type), gender: str(detail?.gender),
      country: str(detail?.country) || (Array.isArray(codes) ? str(codes[0]) : null),
      begin: year(detail?.['life-span']?.begin), end: year(detail?.['life-span']?.end), area: str(detail?.area?.name),
    };
  }

  /** Faits du catalogue Deezer (API publique, sans clé). `null` si l'artiste est inconnu ou si l'API ne répond pas. */
  /**
   * Un appel à l'API publique de Deezer. Elle répond 200 même en erreur, avec un champ `error` ; le code 4 veut dire
   * « quota dépassé » (50 appels par 5 s et par adresse, que la page consomme aussi) : on patiente et on réessaie, trois fois.
   * Rend `null` si l'appel échoue pour de bon.
   */
  async function deezerGet(path: string): Promise<any | null> {
    for (let attempt = 0; attempt < 4; attempt++) {
      const d = await getJson('https://api.deezer.com/' + path).catch(() => null);
      if (d && !d.error) return d;
      if (Number(d?.error?.code) !== 4 || attempt === 3) return null;
      await new Promise(resolve => setTimeout(resolve, Math.min(retryMs, 800 * 2 ** attempt))); // 0,8 s, 1,6 s, 3,2 s
    }
    return null;
  }

  async function deezerFacts(artistId: string): Promise<Facts | null> {
    const get = deezerGet;
    const [artist, top, related, albums] = await Promise.all([get(`artist/${artistId}`), get(`artist/${artistId}/top?limit=3`), get(`artist/${artistId}/related?limit=5`), get(`artist/${artistId}/albums?limit=50`)]);
    if (!artist) return null;
    const list = (d: any): any[] => (Array.isArray(d?.data) ? d.data : []);
    const years = list(albums).map(a => String(a?.release_date || '').slice(0, 4)).filter(y => /^(19|20)\d\d$/.test(y)).sort();
    // Le genre est porté par l'album, pas par l'artiste : on lit ses trois albums les plus suivis.
    const main = list(albums).filter(a => a?.record_type === 'album' || a?.record_type === 'ep').sort((a, b) => (b?.fans || 0) - (a?.fans || 0)).slice(0, 3);
    const details = await Promise.all(main.map(a => get(`album/${Number(a.id)}`)));
    const count = new Map<string, number>();
    for (const album of details) for (const g of list(album?.genres)) if (typeof g?.name === 'string') count.set(g.name, (count.get(g.name) || 0) + 1);
    return {
      fans: Number.isFinite(artist.nb_fan) ? artist.nb_fan : null,
      genres: [...count].sort((a, b) => b[1] - a[1]).map(([name]) => name),
      // Titres et noms sont écrits par les artistes : bornés, car ils sont dits à voix haute et donnés au modèle.
      topTracks: list(top).filter(t => t?.id && t?.title).map(t => ({id: Number(t.id), title: String(t.title).slice(0, 120)})),
      related: list(related).filter(a => a?.id && a?.name).map(a => ({id: Number(a.id), name: String(a.name).slice(0, 120)})),
      firstRelease: years[0] || null,
      lastRelease: years[years.length - 1] || null,
    };
  }

  /** La fiche d'un artiste Deezer, ou `null` si son identité n'est pas vérifiable (ni Wikidata, ni MusicBrainz). */
  const refreshing = new Set<string>();
  async function fiche(artistId: string, {cachedOnly = false}: {cachedOnly?: boolean} = {}): Promise<Fiche | null> {
    if (!/^\d{1,12}$/.test(artistId)) throw new Error('invalid_artist');
    if (memory.has(artistId)) {
      const kept = memory.get(artistId)!;
      // Fiche trouvée pendant un quota Deezer : gardée sans chiffres. On les redemande en arrière-plan, pour la fois suivante.
      if (kept && !kept.facts && !refreshing.has(artistId)) {
        refreshing.add(artistId);
        void deezerFacts(artistId).then(facts => { if (facts) kept.facts = kept.prepared && kept.genres?.length ? {...facts, genres: kept.genres} : facts; }).catch(() => {}).finally(() => refreshing.delete(artistId));
      }
      return kept;
    }
    const file = options.cacheDir ? join(options.cacheDir, `${artistId}.json`) : null;
    // Une fiche préparée passe avant le cache du disque : un fichier gardé d'un essai précédent ne doit pas la masquer.
    if (file && !prepared[artistId]) {
      let cached: Fiche | null | undefined;
      try { cached = JSON.parse(await readFile(file, 'utf8')); } catch { /* pas en cache */ }
      if (cached !== undefined && !(cached && LEGACY_MUSICBRAINZ.test(cached.bio20s))) {
        // Fiche gardée avant la mise en forme actuelle : la première phrase est raccourcie à la lecture (suppressions seules).
        if (cached && typeof cached.bio20s === 'string' && !cached.prepared && cached.sources?.some(s => /^https:\/\/(fr\.wikipedia\.org|www\.deezer\.com)\//.test(s))) cached.bio20s = spokenBio(cached.bio20s);
        memory.set(artistId, cached);
        return cached;
      }
    }
    // `cachedOnly` : seulement ce qu'on a déjà (préparée, mémoire, disque), sans interroger Wikidata ni MusicBrainz.
    if (cachedOnly && !prepared[artistId]) return null;
    // Une fiche préparée ne demande aucune vérification en ligne, et elle est lue tout de suite : ses chiffres Deezer (fans,
    // genres) ont 1,5 s pour arriver, sinon ils la rejoignent après coup. Avant, elle les attendait : 5,6 s sous quota,
    // 10 s sur un réseau qui avale les requêtes, et la page abandonnait à 8 s (revue du 29, étape 3 du pitch).
    if (prepared[artistId]) {
      const ready: Fiche = {...prepared[artistId], prepared: true};
      const own = (facts: Facts) => (ready.genres?.length ? {...facts, genres: ready.genres} : facts);
      const pending = deezerFacts(artistId).catch(() => null);
      const facts = await Promise.race([pending, new Promise<null>(done => { const timer = setTimeout(() => done(null), options.factsWaitMs ?? 1500); void pending.finally(() => clearTimeout(timer)); })]);
      if (facts) ready.facts = own(facts);
      else void pending.then(late => { if (late) ready.facts = own(late); });
      memory.set(artistId, ready);
      return ready;
    }
    let found: Fiche | null = await fromWikidata(artistId);
    const mb = found ? null : await fromMusicBrainz(artistId);
    const facts = found || mb ? await deezerFacts(artistId).catch(() => null) : null;
    if (mb) found = musicBrainzFiche(artistId, mb, facts);
    if (found && facts) found.facts = facts;
    memory.set(artistId, found);
    if (file) {
      try { await mkdir(options.cacheDir!, {recursive: true}); await writeFile(file, JSON.stringify(found, null, 1)); } catch { /* cache facultatif */ }
    }
    return found;
  }

  /**
   * L'identifiant Deezer de l'artiste qui porte ce nom, ou `null`. On ne garde un résultat que si son nom ressemble
   * vraiment à ce qui a été demandé : le premier résultat de la recherche peut être un tout autre artiste.
   * Un nom dicté arrive souvent en toutes lettres (« ma deux x » pour MA2X) : on essaie aussi la forme avec chiffres.
   */
  async function findArtist(name: string): Promise<string | null> {
    const query = name.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!query) return null;
    // Formes à chercher : le nom tel quel, avec les nombres en chiffres (« ma deux x » → « ma2x »), et collé
    // (« ma 2 X » → « ma2x », « madeux » → « ma2 ») : la recherche Deezer ne retrouve MA2X que sous une forme collée.
    const glued = fold(query).replace(/ /g, '');
    const inner = glued.replace(new RegExp(Object.keys(NUMBERS).filter(w => w.length > 2).join('|'), 'g'), w => NUMBERS[w]);
    const variants = [...new Set([query, spokenDigits(query), glued, inner])];
    const near: {id: number; fans: number; exact: boolean}[] = [];
    for (const variant of variants) {
      const found = await deezerGet('search/artist?limit=5&q=' + encodeURIComponent(variant)); // patiente si le quota est dépassé
      const list = (Array.isArray(found?.data) ? found.data : []).filter((a: any) => Number.isInteger(a?.id) && a.id > 0);
      // Même nom à l'écrit, pour une forme réellement dite : c'est lui. Les formes collées, elles, ne servent qu'à élargir la recherche.
      const hit = variant === query || variant === spokenDigits(query) ? list.find((a: any) => sameName(String(a?.name || ''), variant)) : null;
      if (hit) return String(hit.id);
      for (const a of list) if (soundsLike(String(a?.name || ''), query)) near.push({id: a.id, fans: Number(a.nb_fan) || 0, exact: spokenKey(String(a.name)) === spokenKey(query)});
    }
    // Rien d'identique à l'écrit : on prend ce qui se prononce pareil. Entre plusieurs, celui qui s'écrit comme on l'a
    // entendu, sauf s'il est dix fois moins suivi qu'un voisin (« ma deux » dit pour MA2X, pas pour un MA2 confidentiel).
    if (!near.length) return null;
    const top = near.reduce((a, b) => (b.fans > a.fans ? b : a));
    const exact = near.filter(a => a.exact).reduce<typeof top | null>((a, b) => (!a || b.fans > a.fans ? b : a), null);
    return String((exact && exact.fans * 10 >= top.fans ? exact : top).id);
  }

  /**
   * Ce que le catalogue Deezer dit d'un artiste sans fiche vérifiée : son nom et ses faits (fans, genres, titres, proches).
   * Pas de bio, pas de pays : on ne raconte pas qui il est, on dit seulement ce que le catalogue montre.
   */
  const catalogs = new Map<string, {at: number; value: Catalog}>();
  async function catalog(artistId: string): Promise<Catalog | null> {
    if (!/^\d{1,12}$/.test(artistId)) throw new Error('invalid_artist');
    const kept = catalogs.get(artistId);
    if (kept && Date.now() - kept.at < 30 * 60_000) return kept.value;
    const artist = await deezerGet(`artist/${artistId}`);
    if (!artist || typeof artist.name !== 'string' || !artist.name) return null;
    const facts = await deezerFacts(artistId).catch(() => null);
    if (!facts) return null;
    const value = {artistId, name: artist.name, facts};
    catalogs.set(artistId, {at: Date.now(), value}); // gardé une demi-heure : la même question ne recompte pas dans le quota
    return value;
  }

  /**
   * Enregistre une fiche bâtie sur la biographie écrite par Deezer (lue par le navigateur connecté, via GraphQL).
   * `bio20s` est le texte déjà réduit pour la voix. La fiche est gardée en mémoire et sur disque, comme les autres.
   */
  async function remember(artistId: string, name: string, bio20s: string, given?: Facts | null): Promise<Fiche> {
    if (!/^\d{1,12}$/.test(artistId)) throw new Error('invalid_artist');
    // Une fiche relue à la main ne se remplace pas : c'est elle que la démo lit, et sa voix est déjà en cache.
    if (prepared[artistId]) return (await fiche(artistId))!;
    const found: Fiche = {artistId, name, country: null, bio20s, human: true, sources: [`https://www.deezer.com/artist/${artistId}`]};
    // Les chiffres lus par le navigateur connecté évitent l'API publique et son quota ; sans eux, on la consulte.
    // Les chiffres lus par GraphQL n'ont pas de genre : on complète par l'API publique quand elle répond.
    const facts = given?.genres.length ? given : (await deezerFacts(artistId).catch(() => null)) || given;
    if (facts) found.facts = facts;
    memory.set(artistId, found);
    if (options.cacheDir) {
      try { await mkdir(options.cacheDir, {recursive: true}); await writeFile(join(options.cacheDir, `${artistId}.json`), JSON.stringify(found, null, 1)); } catch { /* cache facultatif */ }
    }
    return found;
  }

  /** Garde ce que le navigateur connecté a lu d'un artiste sans biographie : la prochaine question n'appelle pas l'API publique. */
  function rememberCatalog(artistId: string, name: string, facts: Facts): Catalog {
    if (!/^\d{1,12}$/.test(artistId)) throw new Error('invalid_artist');
    const value = {artistId, name, facts};
    catalogs.set(artistId, {at: Date.now(), value});
    return value;
  }

  return {fiche, findArtist, catalog, remember, rememberCatalog};
}

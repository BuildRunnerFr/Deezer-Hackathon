// Le conseiller de la voix (lot voix, ticket #15) : « propose-moi des sons », « fais-moi une playlist », « un truc dans mon style ».
// Il propose des titres à partir de ce que la personne écoute (titres aimés, artistes, styles) et dit pourquoi, sans modèle de langage.
//
// Les sources :
// - la carte des artistes (data/map/map.json, lot carte) : pour chaque artiste un quartier (style), un nombre de fans,
//   un titre phare, et des liens vers les artistes que Deezer juge similaires. Elle suffit seule, sans réseau ;
// - l'API publique Deezer (api.deezer.com), en plus et sans jamais être indispensable : les titres les plus écoutés d'un
//   artiste (`artist/{id}/top`), ses artistes similaires (`artist/{id}/related`), et l'identifiant d'un artiste absent
//   de la carte (`search/artist`). Quota dépassé ou panne : on rend ce qu'on a, jamais d'exception.
//
// Chaque phrase chiffrée (« tu as aimé 5 titres de Damso », « environ 19 000 fans ») est calculée sur les données reçues.
import {fold, findMoods, zoneFor, type Mood} from './humeur.ts';
import {buildGraph, loadGraph, type Graph, type MapData, type MapNode} from '../plan/graph.ts';

export type TasteLike = {id?: number; title: string; artist: string; genre?: string};
export type AdvisorTastes = {artists?: string[]; genres?: string[]; likes?: TasteLike[]; playlists?: {title: string}[]};
export type SuggestedTrack = {id: number; title: string; duration?: number; artist: {id: number; name: string}; album?: {id?: number; title?: string; cover_medium?: string}; why: string};
/**
 * `source` dit d'où viennent les titres quand ce ne sont pas ses goûts : 'playlists' (titres de playlists du dataset),
 * 'galaxie' (titres phares d'un quartier de la carte), 'artiste' (ses titres les plus écoutés) ou 'recherche' (recherche Deezer).
 */
export type Suggestion = {title: string; why: string; tracks: SuggestedTrack[]; source?: 'playlists' | 'galaxie' | 'artiste' | 'recherche'};
/** Un artiste de la carte et son titre phare, pour les playlists par quartier. */
export type ZoneArtist = {id: number; name: string; fans: number; trackId: number; track: string};

const API = 'https://api.deezer.com';
const DISCOVERY_FANS = 50_000; // en dessous, un artiste est une « découverte »
const CALLS_PER_SUGGESTION = 10; // appels Deezer au plus par proposition
const LEADS = 8; // nombre d'artistes favoris dont on part

// ---- Mise en mots ----

const NUMBERS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze'];
const inWords = (n: number, feminine = false) => n === 1 && feminine ? 'une' : NUMBERS[n] ?? String(n);
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;

/** Un nombre de fans à dire à voix haute : exact sous 1 000, au millier près ensuite, en millions au-delà. */
export function fansText(f: number): string {
  if (f < 1000) return `${f} fans`;
  if (f < 1_000_000) {
    const k = Math.round(f / 1000);
    return `${k * 1000 === f ? '' : 'environ '}${k} 000 fans`;
  }
  const m = Math.round(f / 100_000) / 10;
  return `${m * 1_000_000 === f ? '' : 'environ '}${String(m).replace('.', ',')} million${m >= 2 ? 's' : ''} de fans`;
}

// « Rap français » → « rap français », « R&B » et « EDM » restent tels quels.
// Les sigles (« US », « R&B », « EDM », « UK ») restent en capitales.
const lowerFirst = (s: string) => s.split(' ').map(w => w.length > 1 && w === w.toUpperCase() ? w : w.toLowerCase()).join(' ');
const FEMININE = /^(pop|soul|funk-pop|techno|house|deep house|dance|variete|chanson|musique|k-pop|salsa|samba|bossa nova|country|drill|minimal|nouvelle scene|pause acoustique|electro swing)/;
const PLURAL = /^(annees|hits|musiques)\b/;
const vowel = (s: string) => /^[aeiouyh]/.test(fold(s));
/** L'article défini d'un style : « le rap français », « la soul », « l'électro », « les années 80 ». */
const theStyle = (style: string) => {
  const low = lowerFirst(style), f = fold(style);
  return PLURAL.test(f) ? `les ${low}` : vowel(style) ? `l'${low}` : FEMININE.test(f) ? `la ${low}` : `le ${low}`;
};
/** L'article partitif : « du rap français », « de la soul », « de l'électro », « des années 80 ». */
const someStyle = (style: string) => {
  const low = lowerFirst(style), f = fold(style);
  return PLURAL.test(f) ? `des ${low}` : vowel(style) ? `de l'${low}` : FEMININE.test(f) ? `de la ${low}` : `du ${low}`;
};
const listing = (items: string[]) => items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items.at(-1)}`;
const capital = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : s;

// Une humeur ou une activité en quelques mots : le début de phrase et le titre de la playlist.
const MOOD_WORDS: Record<string, {phrase: string; title: string}> = {
  triste: {phrase: 'pour le coup de mou', title: 'Coup de mou'},
  calme: {phrase: 'pour te poser', title: 'Au calme'},
  concentration: {phrase: 'pour te concentrer', title: 'Concentration'},
  tonique: {phrase: "pour l'énergie", title: 'Plein d’énergie'},
  fete: {phrase: 'pour la fête', title: 'Soirée'},
  joyeux: {phrase: 'pour la bonne humeur', title: 'Bonne humeur'},
  amour: {phrase: 'en mode romantique', title: 'Romantique'},
  colere: {phrase: 'pour te défouler', title: 'Défouloir'},
  nostalgie: {phrase: 'pour la nostalgie', title: 'Nostalgie'},
  matin: {phrase: 'pour le matin', title: 'Matin'},
  soir: {phrase: 'pour le soir', title: 'Fin de journée'},
  nuit: {phrase: 'pour la nuit', title: 'Nocturne'},
  sommeil: {phrase: "pour t'endormir", title: 'Pour dormir'},
  route: {phrase: 'pour la route', title: 'Sur la route'},
};
const DISCOVER = /\b(?:decouvr\w*|decouverte?s?|nouveau|nouveaux|nouvelle|nouvelles|inconnus?|pepites?|underground|peu connus?)\b/;

// ---- Types internes ----

type Fav = {name: string; key: string; likes: number; style?: string; node?: number; id?: number};
type ApiTrack = {id: number; title: string; duration?: number; artist?: {id: number; name: string}; album?: {id?: number; title?: string; cover_medium?: string}};
type ApiArtist = {id: number; name: string; nb_fan?: number};
type Kind = 'same' | 'near' | 'discovery' | 'fill';
type Pick = {kind: Kind; track: SuggestedTrack; style?: string};
// Ce que la personne demande en plus : une humeur (table de humeur.ts) ou un style nommé (« du jazz »).
type Focus = {phrase: string; title: string; zones: Set<string>; main: string};

const isMapData = (v: unknown): v is MapData => !!v && typeof v === 'object' && Array.isArray((v as MapData).nodes) && Array.isArray((v as MapData).links);
const EMPTY: Graph = buildGraph({genres: [], continents: [], districts: [], nodes: [], links: []});

/**
 * Le thème d'une demande (« avec les Disney » → « Disney »), ou '' quand l'envie n'en est pas un : une humeur ou une
 * activité (la table des humeurs s'en charge), ou une envie de découverte dans ses goûts.
 */
export function themeOf(envie: string | null | undefined): string {
  let t = String(envie || '').replace(/[«»"“”]/g, ' ').replace(/’/g, "'").replace(FILLERS, ' ').replace(/\s+/g, ' ').trim();
  if (!t || findMoods(t).length) return '';
  const plain = fold(t.replace(/'/g, ' '));
  if (/\b(?:decouv\w*|nouveau\w*|recent\w*|mon style|mes gouts|pour moi|que je ne connais\w*|que je connais\w*|comme d habitude|des sons|de la musique|une playlist|un truc|quelque chose|ce que|ce qui|j aime|je ressens|mon humeur|mon mood|sentiment|preferes?|preferees?|favoris|favorites?)\b/.test(plain)) return '';
  for (let before = ''; before !== t;) {
    before = t;
    t = t.replace(/^(?:avec|sur|dans|de|du|des|les|le|la|un peu de|plutot|plutôt|genre|style|que du|que des|uniquement|seulement|sur le th[èe]me|le th[èe]me|th[èe]me|(?:dans|de) l'(?:univers|ambiance|esprit)|l'univers|l'ambiance|l'esprit|univers|esprit)\s+/i, '').replace(/^(?:d'|l')/i, '').trim();
  }
  // Ce qui touche à la personne (« mon voyage », « mes titres ») : selon ses goûts, pas un thème de playlists.
  if (/^(?:mon|ma|mes|ton|ta|tes|notre|nos)\b/.test(fold(t))) return '';
  // Rien que des mots vagues (« musique », « des sons », « un truc ») : pas de thème.
  if (!fold(t).split(' ').some(w => w.length >= 2 && !VAGUE_WORDS.has(w))) return '';
  return t.length >= 2 && t.length <= 60 ? t : '';
}

// Les mots qui ne font pas un thème à eux seuls (même esprit que VAGUE dans themes.ts).
const VAGUE_WORDS = new Set('musique musiques music son sons song songs chanson chansons titre titres morceau morceaux tube tubes hit hits truc trucs chose choses playlist playlists artiste artistes ce ca moi toi nous un une des du de la le les l d theme univers ambiance style genre'.split(' '));
const JOURNEY_WORDS = /\b(?:pars|part|partir|partant|jusqu|vers|en passant|rejoins|rejoindre|rejoint|finis|finir|voyage|voyager|trajet|qui va|qui part|emmene|emmener|amene)\b/;
// Les mots d'hésitation et de politesse de l'oral, retirés avant de lire la phrase (« euh », « genre », « tu vois », « stp »).
const FILLERS = /(?:^|\s|,)(?:euh+|heu+|bah|ben|hein|genre|tu vois|tu sais|en fait|du coup|vas[- ]y|allez|steupl[ée]|s'te pla[iî]t|s'il te pla[iî]t|s'il vous pla[iî]t|stp|svp|merci|please)(?=$|[\s,.!?…])[,.…]*/gi;
// Une question sur ce qui passe (« c'est qui ? », « c'est quoi cette musique ? ») n'est jamais une demande de thème.
const QUESTION = /\b(?:c est qui|c est quoi|qui est|qui chante|quel est|quelle est|tu connais|comment s appelle)\b/;
// « Une playlist pour Halloween » : après « pour », seules les fêtes sont des thèmes (pas « pour courir », « pour ce soir »).
const OCCASION = /^pour\s+(?:la |le |l'|les )?(halloween|no[eë]l|nouvel an|r[ée]veillon|p[âa]ques|mariage|kermesse|boum|eurovision|carnaval)\b/i;
const LANGUAGE = /^en\s+(anglais|espagnol|italien|portugais|allemand|japonais|cor[ée]en|arabe|br[ée]silien|fran[çc]ais|cr[ée]ole|kabyle|turc|grec|russe|wolof|lingala)\b/i;

/**
 * Le thème d'une demande dite en clair, sans le modèle : « fais-moi une playlist Ghibli » → « Ghibli », « mets-moi du
 * Disney » → « Disney », « les musiques de Star Wars » → « Star Wars ». Rend '' dès que la phrase parle d'un trajet,
 * d'une humeur, d'un moment (« pour courir »), pose une question, demande selon ses goûts, ou qu'elle est trop longue
 * pour être un simple thème : le modèle décide. Mesuré sur 151 phrases d'oral (tests/voice-conseil.test.ts en garde une partie).
 */
export function themeRequest(text: string | null | undefined): string {
  // L'oral transcrit : « playliste », « play list », points de suspension, hésitations.
  let plain = String(text || '').replace(/[’]/g, "'").replace(/…/g, ' ').replace(/\bplay[- ]?lists?e?s?\b/gi, 'playlist').replace(/\s+/g, ' ').trim();
  for (let before = ''; before !== plain;) { before = plain; plain = plain.replace(FILLERS, ' ').replace(/\s+quoi\s*([.!?]*)$/i, '$1').replace(/\s+/g, ' ').trim(); }
  const flat = fold(plain.replace(/'/g, ' '));
  if (!plain || QUESTION.test(flat) || findMoods(plain).length) return '';
  // Un trajet (« de Paris à Rio », « du rap au jazz », « d'Oslo à Rome », « jusqu'à », « vers ») : un voyage, pas un thème.
  if (JOURNEY_WORDS.test(flat) || / (?:de|du|des|d) .+ (?:a|au|aux) /.test(` ${flat} `)) return '';
  const found = plain.match(/\bplaylist\b\s*(.*)$/i)
    || plain.match(/\b(?:mets|met|mettre|joue|jouer|lance|lancer|passe|passer|balance|balancer|envoie|envoyer)(?:[- ](?:moi|nous))?\s+(?:du|de la|de l'|des|un peu de|un peu d'|que du|que des)\s*(.+)$/i)
    || plain.match(/\b(?:l'univers|l'ambiance|l'esprit|(?:les |des |la |de la |du |le |un |une )?(?:musiques?|sons?|chansons?|morceaux|bandes? originales?|bo|ost|g[ée]n[ée]riques?|soundtracks?|th[èe]mes?|tubes?|hits?|classiques?))\s+(?:des|du|de|d')\s*(.+)$/i);
  if (!found) return '';
  let rest = found[1].replace(/[,;:.!?…].*$/, '').trim();
  const occasion = rest.match(OCCASION) || rest.match(LANGUAGE);
  if (occasion) return occasion[1];
  for (let before = ''; before !== rest;) {
    before = rest;
    rest = rest.replace(/^(?:uniquement|seulement|juste|que|sp[ée]ciale?|sur le th[èe]me|le th[èe]me|th[èe]me|autour|sur|avec|dans|(?:dans|de) l'(?:univers|ambiance|esprit)|l'univers|l'ambiance|univers|esprit|inspir[ée]e?s?|façon|ambiance|style|par|le|la|les|un peu|un|une|de|du|des)\s+/i, '')
      .replace(/^(?:musiques?|chansons?|sons?|morceaux|g[ée]n[ée]riques?|bandes? originales?|bo|ost|tubes?|hits?|classiques?)\s+(?:des|du|de|d')\s*/i, '')
      // « des sons comme Damso », « un truc à la Ghibli » : le thème est ce qui suit.
      .replace(/^(?:musiques?|chansons?|sons?|morceaux|trucs?|titres?)\s+(?:comme|façon|style|genre|à la|a la|du style|dans le style)\s+(?:de |du |d')?/i, '')
      .replace(/^(?:d'|l')/i, '').trim();
  }
  if (/^(?:pour|qui|que|qu'|ou|où|comme|a|à|quand|et|mais|parce|sans|en)\b/i.test(rest)) return '';
  // Ce qui suit le thème (« Disney pour les enfants », « des sons que je connais pas ») ne fait pas partie du thème.
  rest = rest.replace(/\s+(?:pour|qui|que|qu')(?:\s.*)?$/i, '').trim();
  const theme = themeOf(rest);
  return theme && theme.split(' ').length <= 5 ? theme : '';
}

/**
 * Une playlist sur un thème, par la recherche de Deezer : les titres les mieux classés pour ce thème, deux au plus par
 * artiste. La raison dit d'où viennent les titres et ce que le thème a (ou non) à voir avec ses goûts. Rend null si la
 * recherche ne donne pas au moins quatre titres (quota, thème inconnu) : l'appelant propose alors selon les goûts.
 */
const plain = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const spaced = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ' ');

/**
 * « Une playlist rap parisien », « de la pause acoustique » : un quartier ou un genre de la galaxie. Les titres viennent
 * de la carte elle-même : le titre phare des artistes les plus suivis du quartier, ceux qu'il écoute déjà d'abord, et
 * deux découvertes (moins de 50 000 fans) pour finir. Aucun appel réseau. null sous quatre titres.
 */
export function zonePlaylist(zone: string, artists: ZoneArtist[], tastes: AdvisorTastes, count = 10): Suggestion | null {
  const mine = new Set([...(tastes.artists || []), ...(tastes.likes || []).map(like => like.artist)].map(plain));
  const pool = artists.filter(a => Number.isInteger(a.trackId) && a.track && a.name).sort((x, y) => y.fans - x.fans);
  const picked: {artist: ZoneArtist; kind: 'aimé' | 'suivi' | 'découverte'}[] = [];
  const has = (a: ZoneArtist) => picked.some(p => p.artist.id === a.id);
  for (const a of pool) if (mine.has(plain(a.name)) && picked.length < Math.min(3, count)) picked.push({artist: a, kind: 'aimé'});
  const discoveries = pool.filter(a => a.fans < DISCOVERY_FANS && !has(a)).slice(0, count >= 6 ? 2 : 0);
  for (const a of pool) if (!has(a) && !discoveries.includes(a) && picked.length < count - discoveries.length) picked.push({artist: a, kind: 'suivi'});
  for (const a of discoveries) picked.push({artist: a, kind: 'découverte'});
  if (picked.length < 4) return null;
  const tracks: SuggestedTrack[] = picked.map(({artist, kind}) => ({
    id: artist.trackId, title: artist.track.slice(0, 160), artist: {id: artist.id, name: artist.name.slice(0, 120)},
    why: kind === 'aimé' ? `tu écoutes déjà ${artist.name}` : kind === 'découverte' ? `une découverte du quartier : ${spaced(artist.fans)} fans` : `parmi les plus suivis du quartier : ${spaced(artist.fans)} fans`,
  }));
  const liked = picked.filter(p => p.kind === 'aimé').length, found = picked.filter(p => p.kind === 'découverte').length;
  const extras = [liked ? `${liked} que tu écoutes déjà` : '', found ? `${found} découverte${found > 1 ? 's' : ''}` : ''].filter(Boolean).join(' et ');
  return {
    source: 'galaxie', title: `Playlist ${zone}`,
    why: `Sur la galaxie, le quartier ${zone} réunit ${spaced(pool.length)} artistes : voici les titres phares des plus suivis${extras ? `, avec ${extras}` : ''}.`,
    tracks,
  };
}

/**
 * « Mets-moi du Daft Punk », « une playlist Hans Zimmer » : ses titres les plus écoutés sur Deezer. Seulement si Deezer
 * a un artiste de ce nom exact, connu (10 000 fans au moins, ou présent sur la carte : `known`) : un petit homonyme
 * d'un film ou d'une série ne doit pas prendre sa place. Deux appels. null sinon, ou sous quatre titres.
 */
export async function byArtist(theme: string, tastes: AdvisorTastes, count = 10, fetcher: typeof fetch = fetch, known: (name: string) => boolean = () => false): Promise<Suggestion | null> {
  const get = async (url: string): Promise<any> => {
    try {
      const response = await fetcher(url, {signal: AbortSignal.timeout(6000), headers: {Accept: 'application/json'}});
      const body = response.ok ? await response.json() : null;
      return body && !body.error ? body : null;
    } catch { return null; }
  };
  const wanted = plain(theme);
  const found = await get(`${API}/search/artist?limit=5&q=${encodeURIComponent(theme)}`);
  const artist = (Array.isArray(found?.data) ? found.data : []).find((a: any) => Number.isInteger(a?.id) && plain(String(a?.name || '')) === wanted);
  if (!artist || !((Number(artist.nb_fan) || 0) >= 10_000 || known(String(artist.name)))) return null;
  const top = await get(`${API}/artist/${artist.id}/top?limit=${Math.min(25, count + 8)}`);
  const likedIds = new Set((tastes.likes || []).map(like => like.id).filter(Boolean));
  const titles = new Set<string>(), tracks: SuggestedTrack[] = [];
  for (const row of Array.isArray(top?.data) ? top.data : []) {
    const title = String(row?.title || ''), short = plain(String(row?.title_short || title));
    if (!Number.isInteger(row?.id) || !title || titles.has(short)) continue;
    titles.add(short);
    tracks.push({
      id: row.id, title: title.slice(0, 160), duration: Number(row.duration) || undefined,
      artist: {id: artist.id, name: String(artist.name).slice(0, 120)},
      album: {id: Number(row?.album?.id) || undefined, title: String(row?.album?.title || '').slice(0, 160), cover_medium: typeof row?.album?.cover_medium === 'string' ? row.album.cover_medium : undefined},
      why: likedIds.has(row.id) ? 'un de ses titres les plus écoutés, et tu l’as déjà aimé' : 'un de ses titres les plus écoutés sur Deezer',
    });
    if (tracks.length >= count) break;
  }
  if (tracks.length < 4) return null;
  const mine = (tastes.likes || []).filter(like => plain(like.artist) === wanted).length;
  return {
    source: 'artiste', title: `Playlist ${artist.name}`,
    why: `Tu m'as demandé ${artist.name} : voici ses ${tracks.length} titres les plus écoutés sur Deezer.${mine ? ` Tu en as déjà aimé ${mine}.` : ''}`,
    tracks,
  };
}

export async function themed(theme: string, tastes: AdvisorTastes, count = 10, fetcher: typeof fetch = fetch): Promise<Suggestion | null> {
  let found: any = null;
  try {
    const response = await fetcher('https://api.deezer.com/search?limit=50&q=' + encodeURIComponent(theme), {signal: AbortSignal.timeout(6000), headers: {Accept: 'application/json'}});
    found = response.ok ? await response.json() : null;
  } catch { return null; }
  const all: any[] = Array.isArray(found?.data) ? found.data : [];
  const fold = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const liked = new Map<string, number>();
  for (const like of tastes.likes || []) liked.set(fold(like.artist), (liked.get(fold(like.artist)) || 0) + 1);
  /** Les mieux classés d'abord, une chanson une fois, deux titres au plus par artiste. */
  const pick = (rows: any[]): SuggestedTrack[] => {
    const perArtist = new Map<string, number>(), titles = new Set<string>(), out: SuggestedTrack[] = [];
    for (const row of [...rows].sort((x, y) => (Number(y?.rank) || 0) - (Number(x?.rank) || 0))) {
      const name = String(row?.artist?.name || ''), title = String(row?.title || '');
      if (!Number.isInteger(row?.id) || !name || !title) continue;
      const key = fold(name), short = fold(String(row?.title_short || title));
      if (titles.has(short) || (perArtist.get(key) || 0) >= 2) continue;
      titles.add(short); perArtist.set(key, (perArtist.get(key) || 0) + 1);
      const mine = liked.get(key);
      out.push({
        id: row.id, title: title.slice(0, 160), duration: Number(row.duration) || undefined,
        artist: {id: Number(row.artist.id) || 0, name: name.slice(0, 120)},
        album: {id: Number(row?.album?.id) || undefined, title: String(row?.album?.title || '').slice(0, 160), cover_medium: typeof row?.album?.cover_medium === 'string' ? row.album.cover_medium : undefined},
        why: mine ? `dans les résultats « ${theme} » les plus écoutés sur Deezer, et tu as déjà aimé ${mine} titre${mine > 1 ? 's' : ''} de ${name}` : `parmi les titres « ${theme} » les plus écoutés sur Deezer`,
      });
      if (out.length >= count) break;
    }
    return out;
  };
  // La recherche Deezer est tolérante (« Pixar » rend aussi « Pilar », « Picard ») : d'abord les titres dont le titre,
  // l'album ou l'artiste porte vraiment tous les mots du thème ; s'ils ne font pas quatre titres, tout ce qu'elle rend.
  const words = fold(theme).split(' ').filter(Boolean);
  const exact = all.filter(row => { const text = ` ${fold(`${row?.title || ''} ${row?.album?.title || ''} ${row?.artist?.name || ''}`)} `; return words.every(w => text.includes(` ${w} `)); });
  let tracks = pick(exact);
  if (tracks.length < 4) tracks = pick(all);
  if (tracks.length < 4) return null;
  const known = tracks.filter(t => liked.has(fold(t.artist.name))).length;
  const top = [...liked].sort((x, y) => y[1] - x[1])[0];
  const about = known
    ? `${known} ${known > 1 ? 'viennent' : 'vient'} d'artistes que tu as déjà aimés.`
    : top ? `Ce n'est pas ce que tu écoutes d'habitude, alors je suis partie des plus écoutés.` : 'Je suis partie des plus écoutés.';
  return {source: 'recherche', title: `Playlist ${theme}`, why: `Tu m'as demandé ${theme} : voici ${tracks.length} titres trouvés sur Deezer pour ce thème. ${about}`, tracks};
}

export function createAdvisor(options: {fetcher?: typeof fetch; map?: unknown; retryMs?: number} = {}) {
  const fetcher = options.fetcher ?? globalThis.fetch;
  const retryMs = options.retryMs ?? 1500;
  let graph: Graph | undefined;
  let byName: Map<string, number> = new Map();
  const cache = new Map<string, unknown>();
  const served = new Set<number>(); // titres déjà proposés : la demande suivante en propose d'autres
  let quietUntil = 0; // après un quota dépassé deux fois, on laisse l'API tranquille 30 s

  function map(): Graph {
    if (graph) return graph;
    try { graph = isMapData(options.map) ? buildGraph(options.map) : options.map === undefined ? loadGraph() : EMPTY; } catch { graph = EMPTY; }
    byName = new Map();
    graph.nodes.forEach((node, i) => {
      const key = fold(node.n), other = byName.get(key);
      if (other === undefined || graph!.nodes[other].f < node.f) byName.set(key, i);
    });
    return graph;
  }

  /** Un appel à l'API Deezer, ou null (pas de réseau, quota, budget épuisé). Ne lève jamais. */
  async function api<T>(path: string, budget: {left: number; retried?: boolean}): Promise<T | null> {
    if (cache.has(path)) return cache.get(path) as T;
    if (!fetcher || budget.left <= 0 || Date.now() < quietUntil) return null;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (budget.left <= 0 || Date.now() < quietUntil) return null;
      budget.left--;
      try {
        const res = await fetcher(`${API}/${path}`, {signal: AbortSignal.timeout(4000)});
        const body = await res.json() as {error?: {code?: number}};
        if (body?.error) {
          // Quota dépassé (code 4) : une seule nouvelle tentative par proposition, après une pause ; ensuite on se tait 30 s.
          if (body.error.code === 4 && attempt === 0 && !budget.retried) { budget.retried = true; await new Promise(r => setTimeout(r, retryMs)); continue; }
          if (body.error.code === 4) quietUntil = Date.now() + 30_000;
          return null;
        }
        cache.set(path, body);
        return body as T;
      } catch { return null; }
    }
    return null;
  }

  async function suggest(input: {tastes: AdvisorTastes; envie?: string | null; count?: number}): Promise<Suggestion> {
    const g = map();
    const nodes = g.nodes;
    const tastes = input.tastes || {};
    const count = Math.max(1, Math.min(30, Math.floor(input.count ?? 8)));
    const envie = fold(input.envie || '');
    const budget: {left: number; retried?: boolean} = {left: CALLS_PER_SUGGESTION};

    // ---- 1. Résumer les goûts ----
    const likes = (tastes.likes || []).filter(l => l && l.title && l.artist).map(l => ({...l, artist: typeof l.artist === 'string' ? l.artist : String((l.artist as {name?: string}).name || '')}));
    const likedIds = new Set(likes.map(l => l.id).filter((id): id is number => typeof id === 'number'));
    const likedKeys = new Set(likes.map(l => `${fold(l.artist)}|${fold(l.title)}`));
    const isLiked = (id: number, title: string, artist: string) => likedIds.has(id) || likedKeys.has(`${fold(artist)}|${fold(title)}`);

    const favs = new Map<string, Fav & {styles: Map<string, number>}>();
    for (const like of likes) {
      const key = fold(like.artist);
      if (!key) continue;
      const fav = favs.get(key) ?? {name: like.artist, key, likes: 0, styles: new Map()};
      fav.likes++;
      if (like.genre) fav.styles.set(like.genre, (fav.styles.get(like.genre) || 0) + 1);
      favs.set(key, fav);
    }
    for (const name of tastes.artists || []) {
      const key = fold(name || '');
      if (key && !favs.has(key)) favs.set(key, {name, key, likes: 0, styles: new Map()});
    }
    const favList: Fav[] = [...favs.values()].map(f => {
      const node = byName.get(f.key);
      const style = [...f.styles.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (node !== undefined ? nodes[node].s : undefined);
      return {name: f.name, key: f.key, likes: f.likes, style, node, id: node !== undefined ? nodes[node].id : undefined};
    }).sort((a, b) => b.likes - a.likes); // tri stable : à égalité, l'ordre d'arrivée
    const known = new Set(favList.map(f => f.key)); // artistes déjà écoutés : ni « proches » ni « découvertes »

    // Styles dominants : le genre des titres aimés, sinon les genres déclarés, sinon le quartier des artistes sur la carte.
    const styleCount = new Map<string, number>();
    for (const like of likes) if (like.genre) styleCount.set(like.genre, (styleCount.get(like.genre) || 0) + 1);
    let styleSource: 'likes' | 'declared' | 'map' = 'likes';
    if (!styleCount.size && tastes.genres?.length) { styleSource = 'declared'; tastes.genres.forEach((s, i) => s && styleCount.set(s, tastes.genres!.length - i)); }
    if (!styleCount.size) { styleSource = 'map'; for (const f of favList) if (f.node !== undefined) styleCount.set(nodes[f.node].s, (styleCount.get(nodes[f.node].s) || 0) + Math.max(1, f.likes)); }
    const styles = [...styleCount.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);

    // Quartiers de la carte d'où viennent les titres aimés (pour situer une découverte).
    const districtLikes = new Map<string, number>();
    for (const f of favList) if (f.node !== undefined && f.likes) districtLikes.set(nodes[f.node].s, (districtLikes.get(nodes[f.node].s) || 0) + f.likes);
    const districtFavs = new Map<string, string[]>();
    for (const f of favList) if (f.node !== undefined) districtFavs.set(nodes[f.node].s, [...(districtFavs.get(nodes[f.node].s) || []), f.name]);
    const userDistricts = [...new Set(favList.filter(f => f.node !== undefined).map(f => nodes[f.node!].s))]
      .sort((a, b) => (districtLikes.get(b) || 0) - (districtLikes.get(a) || 0) || (districtFavs.get(b)!.length - districtFavs.get(a)!.length));

    // ---- Ce qu'elle demande en plus ----
    const knownDistricts = [...new Set(nodes.map(n => n.s))];
    const mood: Mood | undefined = input.envie ? findMoods(input.envie)[0] : undefined;
    let focus: Focus | undefined;
    if (mood) {
      const words = MOOD_WORDS[mood.key] ?? {phrase: `pour ${mood.key}`, title: capital(mood.key)};
      const tasteWords = [...styles, ...userDistricts];
      const main = zoneFor(mood, tasteWords, knownDistricts);
      focus = {...words, main, zones: new Set(mood.zones.map(fold))};
    } else if (envie) {
      const named = knownDistricts.filter(d => new RegExp(`\\b${fold(d).replace(/[&]/g, '\\$&')}\\b`).test(envie)).sort((a, b) => b.length - a.length)[0];
      if (named) focus = {phrase: `dans ${theStyle(named)}`, title: capital(lowerFirst(named)), main: named, zones: new Set([fold(named)])};
    }
    const wantsDiscovery = DISCOVER.test(envie);
    const fits = (node: MapNode) => !focus || focus.zones.has(fold(node.s));

    // Les favoris dont on part : chacun des styles principaux à tour de rôle, pour mêler les goûts.
    const byStyle = new Map<string, Fav[]>();
    for (const f of favList) { const s = f.style ?? ''; byStyle.set(s, [...(byStyle.get(s) || []), f]); }
    const styleOrder = [...byStyle.keys()].sort((a, b) => (styles.indexOf(a) + 1 || 999) - (styles.indexOf(b) + 1 || 999));
    const leads: Fav[] = [];
    for (let round = 0; leads.length < favList.length; round++) for (const s of styleOrder) { const f = byStyle.get(s)![round]; if (f) leads.push(f); }

    const result: Pick[] = [];
    const usedArtists = new Set<string>();
    const usedTracks = new Set<number>();
    const take = (pick: Pick) => {
      const key = fold(pick.track.artist.name);
      if (usedArtists.has(key) || usedTracks.has(pick.track.id) || isLiked(pick.track.id, pick.track.title, pick.track.artist.name)) return false;
      usedArtists.add(key); usedTracks.add(pick.track.id); result.push(pick);
      return true;
    };
    const nodeTrack = (i: number, why: string): SuggestedTrack | null => {
      const n = nodes[i];
      if (!n?.tid || !n.t) return null;
      return {id: n.tid, title: n.t, artist: {id: n.id, name: n.n}, album: (n as MapNode & {c?: number}).c ? {id: (n as MapNode & {c?: number}).c} : undefined, why};
    };
    const fromApi = (t: ApiTrack, why: string): SuggestedTrack => ({id: t.id, title: t.title, duration: t.duration, artist: {id: t.artist!.id, name: t.artist!.name}, album: t.album ? {id: t.album.id, title: t.album.title, cover_medium: t.album.cover_medium} : undefined, why});
    // Premier passage : seulement des titres pas encore proposés ; second passage (s'il en manque) : les autres après.
    let strict = true;
    const fresh = <T extends {id: number}>(list: T[]) => strict ? list.filter(t => !served.has(t.id)) : [...list.filter(t => !served.has(t.id)), ...list.filter(t => served.has(t.id))];
    const liked = (f: Fav) => f.likes ? `tu as aimé ${plural(f.likes, 'titre')} de ${f.name}` : `${f.name} fait partie de tes artistes`;
    const focusTail = (node?: MapNode) => focus && node ? ` ; c'est ${someStyle(node.s)}, ${focus.phrase}` : '';

    // ---- Goûts vides : une sélection par défaut honnête ----
    if (!favList.length) return byDefault();

    // ---- 2. Le réseau, pour la variété (en parallèle, au plus CALLS_PER_SUGGESTION appels) ----
    const topLeads = leads.slice(0, LEADS);
    await Promise.all(topLeads.filter(f => f.id === undefined).slice(0, 2).map(async f => {
      const found = await api<{data?: ApiArtist[]}>(`search/artist?q=${encodeURIComponent(f.name)}&limit=1`, budget);
      const hit = found?.data?.[0];
      if (hit && fold(hit.name) === f.key) f.id = hit.id;
    }));
    const tops = new Map<string, ApiTrack[]>();
    const related = new Map<string, ApiArtist[]>();
    await Promise.all([
      ...topLeads.filter(f => f.id !== undefined).slice(0, 3).map(async f => {
        const body = await api<{data?: ApiTrack[]}>(`artist/${f.id}/top?limit=10`, budget);
        tops.set(f.key, (body?.data || []).filter(t => t?.id && t.artist?.id === f.id));
      }),
      ...topLeads.filter(f => f.id !== undefined).slice(0, 3).map(async f => {
        const body = await api<{data?: ApiArtist[]}>(`artist/${f.id}/related?limit=20`, budget);
        related.set(f.key, (body?.data || []).filter(a => a?.id && a.name));
      }),
    ]);

    // ---- 3. Les candidats de chaque sorte ----
    // (a) Un autre titre d'un artiste qu'elle écoute beaucoup.
    const sameFor = (f: Fav): Pick | null => {
      const node = f.node !== undefined ? nodes[f.node] : undefined;
      if (focus && (!node || !fits(node))) return null;
      const tail = f.likes ? `, dont tu as aimé ${plural(f.likes, 'titre')}` : ', qui fait partie de tes artistes';
      for (const t of fresh(tops.get(f.key) || [])) {
        if (!isLiked(t.id, t.title, f.name)) return {kind: 'same', track: fromApi(t, `un des titres les plus écoutés de ${f.name} sur Deezer${tail}${focusTail(node)}`), style: node?.s};
      }
      if (f.node === undefined) return null;
      const t = nodeTrack(f.node, `un titre phare de ${f.name}${tail}${focusTail(node)}`);
      if (t && strict && served.has(t.id)) return null; // déjà proposé à la demande précédente : on ne ressert pas le même titre phare
      return t && !isLiked(t.id, t.title, f.name) ? {kind: 'same', track: t, style: node?.s} : null;
    };
    // (b) Un artiste que Deezer rapproche d'un favori : liens de la carte d'abord, puis l'API.
    const leadOf = new Map(favList.filter(f => f.node !== undefined).map(f => [f.node!, f]));
    const nearFor = async (f: Fav, wantFans: (fans: number) => boolean, kind: Kind): Promise<Pick | null> => {
      if (f.node !== undefined) {
        const options = [...g.adj[f.node]].filter(i => !known.has(fold(nodes[i].n)) && !usedArtists.has(fold(nodes[i].n)) && nodes[i].tid && fits(nodes[i]) && wantFans(nodes[i].f))
          .map(i => ({i, id: nodes[i].tid!, friends: [...g.adj[i]].map(j => leadOf.get(j)).filter((x): x is Fav => !!x)}))
          .sort((a, b) => b.friends.length - a.friends.length || nodes[b.i].f - nodes[a.i].f);
        for (const o of fresh(options)) {
          const pick = describe(o.i, [f, ...o.friends.filter(x => x !== f)].slice(0, 2), kind);
          if (pick && !isLiked(pick.track.id, pick.track.title, pick.track.artist.name)) return pick;
        }
      }
      for (const a of fresh(related.get(f.key) || [])) {
        const key = fold(a.name);
        if (known.has(key) || usedArtists.has(key) || !wantFans(a.nb_fan ?? (kind === 'discovery' ? Infinity : 0))) continue;
        const onMap = byName.get(key);
        if (onMap !== undefined && nodes[onMap].id === a.id) {
          if (!fits(nodes[onMap])) continue;
          const pick = describe(onMap, [f], kind, a.nb_fan);
          if (pick && !isLiked(pick.track.id, pick.track.title, pick.track.artist.name)) return pick;
          continue;
        }
        if (focus) continue; // hors de la carte, on ne connaît pas son style : on ne le propose pas pour une humeur
        const body = await api<{data?: ApiTrack[]}>(`artist/${a.id}/top?limit=5`, budget);
        const t = (body?.data || []).find(x => x?.id && x.artist?.id === a.id && !isLiked(x.id, x.title, a.name));
        if (!t) continue;
        const why = kind === 'discovery'
          ? `une découverte : ${fansText(a.nb_fan!)} sur Deezer, et Deezer rapproche ${a.name} de ${f.name}${f.likes ? `, dont tu as aimé ${plural(f.likes, 'titre')}` : ", l'un de tes artistes"}`
          : `parce que ${liked(f)}, et Deezer rapproche ${a.name} de ${f.likes ? 'lui' : 'cet artiste'}`;
        return {kind, track: fromApi(t, why)};
      }
      return null;
    };
    // La phrase d'un artiste de la carte proche de un ou deux favoris.
    function describe(i: number, friends: Fav[], kind: Kind, apiFans?: number): Pick | null {
      const n = nodes[i];
      const fans = apiFans ?? n.f;
      let why: string;
      if (kind === 'discovery') {
        const where = districtLikes.get(n.s) ? `, dans ${theStyle(n.s)}, d'où viennent ${plural(districtLikes.get(n.s)!, 'titre')} que tu as aimés` : '';
        why = `une découverte : ${fansText(fans)} sur Deezer${where}, et Deezer rapproche ${n.n} de ${friends[0].name}${focusTail(focus ? n : undefined)}`;
      } else if (friends.length === 2 && friends.every(x => x.likes)) {
        why = `parce que tu as aimé ${plural(friends[0].likes, 'titre')} de ${friends[0].name} et ${friends[1].likes} de ${friends[1].name}, et Deezer rapproche ${n.n} des deux${focusTail(n)}`;
      } else {
        why = `parce que ${liked(friends[0])}, et Deezer rapproche ${n.n} de ${friends[0].likes ? 'lui' : 'cet artiste'}${focusTail(n)}`;
      }
      const t = nodeTrack(i, why);
      return t ? {kind, track: t, style: n.s} : null;
    }
    // (c) Une découverte du même quartier, même sans lien direct : la plus proche d'un favori sur la carte.
    const discoveryIn = (district: string): Pick | null => {
      const anchors = favList.filter(f => f.node !== undefined && nodes[f.node].s === district);
      const pool = nodes.map((n, i) => i).filter(i => nodes[i].s === district && nodes[i].f < DISCOVERY_FANS && nodes[i].tid && !known.has(fold(nodes[i].n)) && !usedArtists.has(fold(nodes[i].n)));
      if (!pool.length) return null;
      const dist = (i: number) => anchors.length ? Math.min(...anchors.map(f => Math.hypot(nodes[i].x - nodes[f.node!].x, nodes[i].y - nodes[f.node!].y))) : -nodes[i].f;
      const sorted = fresh(pool.map(i => ({i, id: nodes[i].tid!})).sort((a, b) => dist(a.i) - dist(b.i)));
      for (const {i} of sorted) {
        const n = nodes[i];
        const count = districtLikes.get(district);
        const where = count ? `dans ${theStyle(district)}, d'où viennent ${plural(count, 'titre')} que tu as aimés`
          : anchors.length ? `dans ${theStyle(district)}, le style de ${listing(anchors.slice(0, 2).map(f => f.name))}`
            : `dans ${theStyle(district)}`;
        const t = nodeTrack(i, `une découverte : ${fansText(n.f)} sur Deezer, ${where}${focus ? `, ${focus.phrase}` : ''}`);
        if (t && !isLiked(t.id, t.title, n.n)) return {kind: 'discovery', track: t, style: n.s};
      }
      return null;
    };

    // ---- 4. La répartition : 1 à 3 découvertes, un tiers de titres de ses artistes, le reste d'artistes proches ----
    const nDiscovery = Math.min(count, wantsDiscovery ? Math.max(3, Math.round(count / 2)) : count >= 5 ? 2 : count >= 3 ? 1 : 0);
    const nSame = wantsDiscovery ? Math.round((count - nDiscovery) / 4) : Math.round((count - nDiscovery) / 3);
    const nNear = count - nDiscovery - nSame;
    const same: Pick[] = [], near: Pick[] = [], disc: Pick[] = [];
    const tryTake = (pick: Pick | null, into: Pick[]) => !!pick && take(pick) && (into.push(pick), true);

    const focusZones = focus ? [focus.main, ...knownDistricts.filter(d => focus!.zones.has(fold(d)) && d !== focus!.main)] : [];
    const select = async () => {
      // Les découvertes d'abord (elles sont rares) : liées à un favori, sinon dans ses quartiers, sinon dans le style demandé.
      for (const f of leads) { if (disc.length >= nDiscovery) break; tryTake(await nearFor(f, fans => fans < DISCOVERY_FANS, 'discovery'), disc); }
      const discoveryZones = focus ? focusZones : userDistricts;
      for (let k = 0; disc.length < nDiscovery && k < discoveryZones.length * 2; k++) tryTake(discoveryIn(discoveryZones[k % discoveryZones.length]), disc);
      for (const f of leads) { if (same.length >= nSame) break; tryTake(sameFor(f), same); }
      for (let round = 0; near.length < nNear && round < 3; round++) {
        for (const f of leads) { if (near.length >= nNear) break; tryTake(await nearFor(f, fans => fans >= DISCOVERY_FANS, 'near'), near); }
      }
      // Ce qui manque : d'autres artistes proches (même peu suivis), puis d'autres titres de ses artistes.
      for (const f of leads) { if (result.length >= count) break; tryTake(await nearFor(f, () => true, 'near'), near); }
      for (const f of leads) { if (result.length >= count) break; tryTake(sameFor(f), same); }
      // Si ses liens ne suffisent pas : les artistes de ses styles (ou du style de l'humeur) les plus proches de ses favoris sur la galaxie.
      if (result.length < count) fillFromZones(focus ? focusZones : userDistricts);
    };
    await select();
    if (result.length < count) { strict = false; await select(); }

    // Mélange : proche, favori, proche, découverte…
    const order: Pick[] = [];
    const queues: Record<'near' | 'same' | 'disc', Pick[]> = {near: [...near], same: [...same], disc: [...disc]};
    const filler = result.filter(p => p.kind === 'fill');
    const pattern: ('near' | 'same' | 'disc')[] = ['near', 'same', 'near', 'disc'];
    while (queues.near.length || queues.same.length || queues.disc.length) for (const q of pattern) { const p = queues[q].shift(); if (p) order.push(p); }
    order.push(...filler);
    const tracks = order.slice(0, count).map(p => p.track);
    tracks.forEach(t => served.add(t.id));

    return {title: titleFor(), why: globalWhy(order.slice(0, count)), tracks};

    function fillFromZones(zones: string[]) {
      for (const zone of zones) {
        const local = favList.filter(f => f.node !== undefined && nodes[f.node].s === zone);
        const anchors = local.length ? local : favList.filter(f => f.node !== undefined);
        const pool = nodes.map((_, i) => i).filter(i => nodes[i].s === zone && nodes[i].tid && !known.has(fold(nodes[i].n)) && !usedArtists.has(fold(nodes[i].n)));
        const scored = pool.map(i => {
          let best = Infinity, who: Fav | undefined;
          for (const f of anchors) { const d = Math.hypot(nodes[i].x - nodes[f.node!].x, nodes[i].y - nodes[f.node!].y); if (d < best) { best = d; who = f; } }
          return {i, id: nodes[i].tid!, best, who};
        }).sort((a, b) => a.best - b.best || nodes[b.i].f - nodes[a.i].f);
        for (const o of fresh(scored)) {
          if (result.length >= count) return;
          const n = nodes[o.i];
          const near = o.who ? `sur la galaxie, ${n.n} est l'un des artistes ${local.length ? 'de ce style ' : ''}les plus proches de ${o.who.name}` : `${fansText(n.f)} sur Deezer`;
          const why = focus ? `${focus.phrase} : ${someStyle(n.s)}, et ${near}` : `${someStyle(n.s)}, comme ${local.length ? listing(local.slice(0, 2).map(f => f.name)) : 'ce que tu écoutes'} : ${near}`;
          const t = nodeTrack(o.i, why);
          if (t) take({kind: 'fill', track: t, style: n.s});
          if (result.filter(p => p.kind === 'fill' && p.style === zone).length >= Math.ceil(count / 3)) break;
        }
      }
    }

    function titleFor(): string {
      const names = leads.slice(0, 2).map(f => f.name);
      if (focus) return `${focus.title}, à ta façon`;
      if (wantsDiscovery) return `Découvertes autour de ${names[0]}`;
      return `Autour de ${listing(names)}`;
    }

    function globalWhy(picks: Pick[]): string {
      const n = picks.length, k = picks.filter(p => p.kind === 'discovery').length;
      const top = favList.filter(f => f.likes);
      // « en tête » n'est vrai que si ces artistes ont strictement plus de titres que le suivant.
      let heads: Fav[] = [];
      if (top.length && (top.length < 2 || top[0].likes > top[1].likes)) heads = [top[0]];
      else if (top.length >= 2 && (top.length < 3 || top[1].likes > top[2].likes)) heads = top.slice(0, 2);
      const headText = heads.length === 1 ? ` ; ton artiste numéro un, c'est ${heads[0].name}, avec ${plural(heads[0].likes, 'titre')} aimés`.replace(/1 titre aimés/, '1 titre aimé')
        : heads.length ? ` ; en tête, ${listing(heads.map(f => f.name))}` : '';
      const main = styles.slice(0, 2).map(someStyle);
      const third = styleSource === 'likes' && styles[2] && (styleCount.get(styles[2])! >= likes.length * 0.15) ? `, et pas mal ${someStyle(styles[2]).replace(/^du /, 'de ').replace(/^de la /, 'de ').replace(/^de l'/, "d'").replace(/^des /, 'de ')}` : '';
      const verb = styleSource === 'declared' ? 'Tu dis aimer' : 'Tu écoutes surtout';
      const tasteText = main.length ? `${verb} ${listing(main)}${third}${headText}` : `Tu écoutes ${listing(favList.slice(0, 2).map(f => f.name))}`;
      const disc = k ? `, dont ${inWords(k, true)} découverte${k > 1 ? 's' : ''}` : '';
      const pickedStyles = [...new Set(picks.map(p => p.style).filter((s): s is string => !!s))];
      if (focus) {
        const playlist = (tastes.playlists || []).find(p => p?.title && mood && findMoods(p.title).some(m => m.key === mood.key));
        const echo = playlist ? ` Un peu comme ta playlist « ${playlist.title} ».` : '';
        const where = pickedStyles.length ? `entre ${listing(pickedStyles.slice(0, 3).map(theStyle))}` : `dans ${theStyle(focus.main)}`;
        return `${tasteText}. ${capital(focus.phrase)}, je te propose ${inWords(n)} titre${n > 1 ? 's' : ''} ${where}${disc}.${echo}`;
      }
      const span = pickedStyles.length >= 2 && main.length >= 2 ? 'qui mêlent ces styles' : main.length ? 'dans cette veine' : 'autour de ces artistes';
      return `${tasteText} : je te propose ${inWords(n)} titre${n > 1 ? 's' : ''} ${span}${disc}.`;
    }

    // Sans goûts : les artistes les plus suivis de la carte, un par style (ou dans le style de l'humeur), et on le dit.
    function byDefault(): Suggestion {
      const groups = new Map<string, number[]>();
      nodes.forEach((n, i) => {
        if (!n.tid || (focus && !fits(n))) return;
        const key = focus ? n.s : String(n.g);
        groups.set(key, [...(groups.get(key) || []), i]);
      });
      for (const list of groups.values()) list.sort((a, b) => nodes[b].f - nodes[a].f);
      const keys = [...groups.keys()].sort((a, b) => nodes[groups.get(b)![0]].f - nodes[groups.get(a)![0]].f);
      const picks: SuggestedTrack[] = [];
      for (let round = 0; picks.length < count && keys.some(k => groups.get(k)!.length > round); round++) {
        for (const key of keys) {
          if (picks.length >= count) break;
          const list = groups.get(key)!.filter(i => !served.has(nodes[i].tid!)).concat(groups.get(key)!.filter(i => served.has(nodes[i].tid!)));
          const i = list[round];
          if (i === undefined) continue;
          const n = nodes[i];
          const style = focus ? n.s : g.data.genres[n.g] ?? n.s;
          const rank = groups.get(key)!.indexOf(i);
          const which = rank === 0 ? `l'artiste le plus suivi` : `l'un des artistes les plus suivis`;
          const t = nodeTrack(i, `${n.n} : ${fansText(n.f)} sur Deezer, ${which} ${someStyle(style)} sur la galaxie${focus ? `, ${focus.phrase}` : ''}`);
          if (t && !isLiked(t.id, t.title, n.n) && !picks.some(p => p.artist.id === n.id)) take({kind: 'fill', track: t, style: n.s}) && picks.push(t);
        }
      }
      picks.forEach(t => served.add(t.id));
      const n = picks.length;
      const what = focus ? `${focus.phrase}, ${inWords(n)} titre${n > 1 ? 's' : ''} d'artistes très suivis sur Deezer` : `${inWords(n)} titre${n > 1 ? 's' : ''} d'artistes parmi les plus suivis sur Deezer, de styles différents`;
      return {
        title: focus ? `${focus.title}, pour commencer` : 'Pour faire connaissance',
        why: n ? `Je ne connais pas encore tes goûts : voici ${what}. Aime quelques titres et je viserai plus juste.` : 'Je ne connais pas encore tes goûts, et je n’ai rien à te proposer pour l’instant.',
        tracks: picks,
      };
    }
  }

  return {suggest};
}

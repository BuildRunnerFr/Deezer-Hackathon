// Transforme ce que dit l'utilisateur (« Paris », « drill UK », « samba », un nom d'artiste, un identifiant)
// en un artiste de la galaxie. Une zone (quartier ou genre) se résout en son artiste représentatif :
// parmi les 10 artistes les plus suivis de la zone, le plus proche de son centre.
import {distance, type Graph} from './graph.ts';

export type Resolved = {query: string; label: string; kind: 'artist' | 'district' | 'genre'; zone?: string; index: number};

export const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Alias : mots du langage courant vers des quartiers de la carte, du plus précis au repli.
// Les quartiers absents de la carte sont sautés (la drill UK arrive avec la carte régénérée du lot #6).
const DRILL = ['Drill UK', 'UK Drill', 'Drill', 'Grime', 'Rap UK', 'Rap US'];
const SAMBA = ['Samba', 'Bossa Nova'];
const ALIASES: Record<string, string[]> = {
  'paris': ['Rap parisien', 'Rap français'],
  'rap parisien': ['Rap parisien', 'Rap français'],
  'rap francais': ['Rap français'],
  'rap fr': ['Rap français'],
  'drill uk': DRILL, 'uk drill': DRILL, 'drill': DRILL, 'drill anglaise': DRILL, 'la drill uk': DRILL, 'la drill': DRILL,
  'londres': ['Drill UK', 'UK Drill', 'Grime', 'Rap UK'],
  'samba': SAMBA, 'la samba': SAMBA, 'bresil': SAMBA, 'rio': SAMBA,
  'sao paulo': ['Funk brésilien', 'Samba'], 'funk bresilien': ['Funk brésilien'], 'baile funk': ['Funk brésilien'],
  'lagos': ['Afro'], 'afrobeats': ['Afro'], 'afrobeat': ['Afro'], 'afro': ['Afro'],
  'kingston': ['Reggae'], 'jamaique': ['Reggae'],
  'annees 80': ['Années 80'], 'pop des annees 80': ['Années 80'], 'la pop des annees 80': ['Années 80'],
  'house': ['Deep House'],
};

// Lieux, artistes absents de la carte ou ambiances que Claude a traduits en zone (understand.ts), gardés pour la suite.
const LEARNED: Record<string, string[]> = {};
export function learn(raw: string, zone: string) {
  const key = normalize(raw);
  if (key && !ALIASES[key]) LEARNED[key] = [zone];
}

const MAX_REPRESENTATIVES = 10;

function representative(graph: Graph, indices: number[], center: {x: number; y: number}): number {
  const top = [...indices].sort((a, b) => graph.nodes[b].f - graph.nodes[a].f).slice(0, MAX_REPRESENTATIVES);
  return top.reduce((best, i) => (distance(graph.nodes[i], center) < distance(graph.nodes[best], center) ? i : best), top[0]);
}

function byDistrict(graph: Graph, name: string): Resolved | null {
  const d = graph.data.districts.find((x) => normalize(x.name) === normalize(name));
  if (!d) return null;
  const members = graph.nodes.flatMap((n, i) => (n.s === d.name && n.tid ? [i] : []));
  if (!members.length) return null;
  return {query: name, label: name, kind: 'district', zone: d.name, index: representative(graph, members, d)};
}

function byGenre(graph: Graph, name: string): Resolved | null {
  const g = graph.data.genres.findIndex((x) => normalize(x) === normalize(name));
  if (g < 0) return null;
  const members = graph.nodes.flatMap((n, i) => (n.g === g && n.tid ? [i] : []));
  if (!members.length) return null;
  const continent = graph.data.continents.find((x) => x.name === graph.data.genres[g]);
  const center = continent || {
    x: members.reduce((s, i) => s + graph.nodes[i].x, 0) / members.length,
    y: members.reduce((s, i) => s + graph.nodes[i].y, 0) / members.length,
  };
  return {query: name, label: name, kind: 'genre', zone: graph.data.genres[g], index: representative(graph, members, center)};
}

// Un nom de zone de la carte s'écrit en minuscules dans les phrases et les titres (« rap français → samba ») ;
// les sigles et noms composés restent tels quels (« drill UK », « K-pop », « R&B »).
export const lowerName = (name: string) => name.split(' ').map((w) => (w.includes('-') || w !== w[0] + w.slice(1).toLowerCase() ? w : w.toLowerCase())).join(' ');

export function resolve(graph: Graph, raw: string | number): Resolved | null {
  const query = String(raw).trim();
  if (!query) return null;
  // L'étiquette garde les mots de l'auditeur (« Paris », « samba ») ; le nom exact d'une zone passe en minuscules,
  // quelle que soit la casse reçue (« Rap Français » → « rap français »).
  const asAsked = (r: Resolved | null): Resolved | null => (r ? {...r, query, label: r.zone && normalize(r.zone) === normalize(query) ? lowerName(r.zone) : query} : null);
  if (/^\d+$/.test(query)) {
    const i = graph.byArtist.get(Number(query));
    if (i !== undefined) return {query, label: graph.nodes[i].n, kind: 'artist', index: i};
  }
  const key = normalize(query);
  for (const name of ALIASES[key] || LEARNED[key] || []) {
    const r = byDistrict(graph, name) || byGenre(graph, name);
    if (r) return asAsked(r);
  }
  const exact = byDistrict(graph, query) || byGenre(graph, query);
  if (exact) return asAsked(exact);
  const artists = graph.nodes.flatMap((n, i) => (normalize(n.n) === key && n.tid ? [i] : []));
  if (artists.length) {
    const i = artists.sort((a, b) => graph.nodes[b].f - graph.nodes[a].f)[0];
    return {query, label: graph.nodes[i].n, kind: 'artist', index: i};
  }
  // Dernier recours : un quartier dont le nom contient la demande (« bossa » → Bossa Nova).
  const partial = key.length >= 4 ? graph.data.districts.find((d) => normalize(d.name).includes(key)) : undefined;
  return partial ? asAsked(byDistrict(graph, partial.name)) : null;
}

// Tous les nœuds qu'une demande « à éviter » désigne : un quartier ou un genre entier, ou un artiste.
export function resolveAvoid(graph: Graph, raw: string | number): number[] {
  const r = resolve(graph, raw);
  if (!r) return [];
  if (r.kind === 'artist') return [r.index];
  if (r.kind === 'district') return graph.nodes.flatMap((n, i) => (n.s === r.zone ? [i] : []));
  const g = graph.data.genres.indexOf(r.zone || '');
  return graph.nodes.flatMap((n, i) => (n.g === g ? [i] : []));
}

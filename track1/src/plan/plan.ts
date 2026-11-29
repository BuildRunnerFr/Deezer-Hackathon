// Le planificateur de trajet : départ, escales et arrivée (zones ou artistes) → une playlist qui traverse la galaxie,
// glisse un artiste underground humain vérifié, et dit pourquoi chaque titre est là avec des faits vrais.
import {distance, type Graph} from './graph.ts';
import {shortestPath} from './path.ts';
import {resolve, resolveAvoid, type Resolved} from './zones.ts';
import {type HumanCheck, type Verifier} from './humans.ts';
import {PREFERRED_UNDERGROUND} from './underground.ts';
import {block, family, shares} from './compose.ts';
import {normalize} from './zones.ts';
import {createTrackLookup, type OwnTrack, type Related, type TrackInfo, type TrackLookup} from './tracks.ts';

// end : identifiant d'un titre sur lequel le voyage se termine (le son fredonné, un titre demandé) ; « to » n'est alors
// que le nom de l'arrivée. start : identifiant du titre de départ ; l'étoile de départ est celle de son artiste.
export type PlanInput = {from: string | number; via?: (string | number)[]; to: string | number; minutes?: number; avoid?: (string | number)[]; start?: number; end?: number};
// verified : la fiche publique qui atteste qu'un artiste underground est humain (source à citer dans la fiche).
export type PlanTrack = {id: number; artistId: number; title: string; artist: string; why: string; underground?: true; verified?: {source: string; url?: string}; stop?: string; arrival?: true; offMap?: true; fans: number; x: number; y: number};
export type PlanStop = {role: 'from' | 'via' | 'to'; query: string; label: string; artistId: number; zone?: string};
// minutes : durée estimée du trajet rendu (un chemin trop long est gardé entier) ; askedMinutes : la durée demandée.
export type PlanResult = {tracks: PlanTrack[]; artistIds: number[]; stops: PlanStop[]; minutes: number; askedMinutes: number};

export class PlanError extends Error {
  query?: string;
  constructor(code: 'zone_inconnue' | 'chemin_introuvable' | 'depart_ou_arrivee_manquant', query?: string) {super(code); this.query = query;}
}

export const UNDERGROUND_MAX_FANS = 50_000;
export const DEFAULT_MINUTES = 30;
const SECONDS_PER_TRACK = 210;
const MAX_TRACKS = 30;
const MAX_UNDERGROUND_CANDIDATES = 12;
// Au-delà, on renonce à l'underground plutôt que de faire attendre la démo (réseau absent ou lent).
const VERIFY_BUDGET_MS = 6000;
const MAX_REASONS = 5000;

const fans = (n: number) => new Intl.NumberFormat('fr-FR').format(n).replace(/\s/g, ' ');

// Phrases déjà calculées, pour why(trackId) après un plan.
const reasons = new Map<number, string>();

// index = -1 pour un titre d'arrivée absent de la carte (placé à côté de la dernière étape).
type Step = {index: number; stop?: Resolved & {role: PlanStop['role']}; underground?: HumanCheck & {between: number[]}; end?: TrackInfo & {label: string}; start?: TrackInfo; x?: number; y?: number};

const CITIES = new Set(['paris', 'londres', 'london', 'sao paulo', 'rio', 'rio de janeiro', 'lisbonne', 'berlin', 'new york', 'manchester']);
const arriveAt = (label: string) => `${CITIES.has(normalize(label)) ? 'à' : 'en'} ${label}`;

function explain(graph: Graph, steps: Step[], k: number): string {
  const step = steps[k], node = graph.nodes[step.index];
  const prev = k > 0 && steps[k - 1].index >= 0 ? graph.nodes[steps[k - 1].index] : undefined;
  const linked = !!prev && step.index >= 0 && graph.adj[steps[k - 1].index].has(step.index);
  const link = prev ? (linked ? `Artiste similaire à ${prev.n} selon Deezer.` : `Le trajet saute ici depuis ${prev.n}, sans lien Deezer direct.`) : '';
  if (step.start) return `On part de ${step.start.title} de ${step.start.artist}, le titre de départ que tu as demandé.`;
  if (step.end) {
    const count = step.end.fans ? `, ${fans(step.end.fans)} fans` : '';
    const tie = linked ? ` ${link}` : ''; // l'arrivée ne cite qu'un vrai lien Deezer
    const where = normalize(step.end.label) === normalize(step.end.title) ? 'On finit' : `On arrive ${arriveAt(step.end.label)}`;
    return `${where} sur ${step.end.title} de ${step.end.artist}${count}.${tie}`.trim();
  }
  if (step.underground) {
    const [a, b] = step.underground.between.map((i) => graph.nodes[i].n);
    return `${node.n} n'a que ${fans(node.f)} fans, et Deezer rapproche sa musique de celle de ${a}${b ? ` et de ${b}` : ''}.`;
  }
  if (step.stop) {
    const {role, label, kind} = step.stop;
    const where = kind === 'artist' ? '' : `, dans le quartier ${node.s}`;
    if (role === 'from') return kind === 'artist' ? `On part de ${node.n}, ${fans(node.f)} fans sur Deezer.` : `On part de ${label} avec ${node.n}, l'une des figures du quartier ${node.s} (${fans(node.f)} fans).`;
    if (role === 'to') return `On arrive ${arriveAt(label)} avec ${node.n}${where}. ${link}`.trim();
    return `Escale ${label} avec ${node.n}${where}. ${link}`.trim();
  }
  if (prev && prev.s !== node.s) return `Avec ${node.n}, le voyage passe du quartier ${prev.s} au quartier ${node.s}. ${link}`;
  return `On reste dans le quartier ${node.s} avec ${node.n}. ${link}`.trim();
}

// Un trajet gardé (figé, ou le voyage du pitch) resservi tel quel : ses raisons écrites deviennent celles de
// « pourquoi ce son ? », au lieu de la phrase générique de la carte.
export function rememberReasons(result: {tracks: {id: number; why?: string}[]}): void {
  for (const track of result.tracks) {
    if (!track.why) continue;
    reasons.delete(track.id); reasons.set(track.id, track.why);
    if (reasons.size > MAX_REASONS) reasons.delete(reasons.keys().next().value!);
  }
}

export function why(trackId: number, graph?: Graph): string {
  const known = reasons.get(trackId);
  if (known || !graph) return known || '';
  const i = graph.byTrack.get(trackId);
  if (i === undefined) return '';
  const node = graph.nodes[i];
  const close = [...graph.adj[i]].sort((a, b) => graph.nodes[b].f - graph.nodes[a].f)[0];
  const tie = close !== undefined ? ` Artiste similaire à ${graph.nodes[close].n} selon Deezer.` : '';
  return `${node.n}, ${fans(node.f)} fans, dans le quartier ${node.s} de la galaxie.${tie}`;
}

// Un artiste underground : peu suivi, absent du trajet, voisin direct de deux étapes consécutives.
// Le mieux placé est celui qui allonge le moins le trajet ; on garde le premier que Wikidata ou MusicBrainz confirme.
// Bonus de coût d'un artiste de la liste du lot voix : il passe devant tout candidat qui n'y est pas.
const PREFERRED_BONUS = 1e6;
// Un détour par un pont passe après un artiste préféré voisin direct de deux étapes.
const BRIDGE_COST = 500;
function preferredIndices(graph: Graph, list: (string | number)[]): Set<number> {
  const keys = new Set(list.map((x) => normalize(String(x))));
  return new Set(graph.nodes.flatMap((n, i) => (keys.has(String(n.id)) || keys.has(normalize(n.n)) ? [i] : [])));
}

async function insertUnderground(graph: Graph, steps: Step[], banned: Set<number>, verify: Verifier, preferred: Set<number>) {
  const used = new Set(steps.map((s) => s.index));
  // bridge : pour un artiste de la liste du lot voix seulement, un pont w qui le relie à l'étape suivante
  // (a → u → w → b) ; u reste alors voisin direct de deux étapes consécutives du trajet final (a et w).
  const candidates = new Map<number, {cost: number; after: number; between: number[]; bridge?: number}>();
  const free = (u: number) => !used.has(u) && !banned.has(u) && !!graph.nodes[u].tid;
  const consider = (u: number, cost: number, after: number, between: number[], bridge?: number) => {
    if (!free(u) || graph.nodes[u].f >= UNDERGROUND_MAX_FANS) return;
    if (preferred.has(u)) cost -= PREFERRED_BONUS;
    if (cost < (candidates.get(u)?.cost ?? Infinity)) candidates.set(u, {cost, after, between, ...(bridge !== undefined ? {bridge} : {})});
  };
  const d = (x: number, y: number) => distance(graph.nodes[x], graph.nodes[y]);
  for (let k = 0; k + 1 < steps.length; k++) {
    const a = steps[k].index, b = steps[k + 1].index;
    for (const u of graph.adj[a]) {
      if (graph.adj[b].has(u)) consider(u, d(a, u) + d(u, b) - d(a, b), k, [a, b]);
      else if (preferred.has(u)) {
        const w = [...graph.adj[u]].filter((x) => x !== a && graph.adj[b].has(x) && free(x)).sort((x, y) => d(u, x) + d(x, b) - d(u, y) - d(y, b))[0];
        if (w !== undefined) consider(u, d(a, u) + d(u, w) + d(w, b) - d(a, b) + BRIDGE_COST, k, [a, w], w);
      }
    }
  }
  const pick = await firstHuman(graph, candidates, verify);
  if (!pick) return;
  const {u, check, after, between, bridge} = pick;
  steps.splice(after + 1, 0, {index: u, underground: {...check, between}}, ...(bridge !== undefined ? [{index: bridge}] : []));
}

// Les candidats les moins coûteux, vérifiés en un appel (6 s au plus) ; le premier artiste humain confirmé.
type Candidate = {cost: number; after: number; between: number[]; bridge?: number};
async function firstHuman(graph: Graph, candidates: Map<number, Candidate>, verify: Verifier, limit = MAX_UNDERGROUND_CANDIDATES) {
  const ranked = [...candidates.entries()].sort((x, y) => x[1].cost - y[1].cost).slice(0, limit);
  if (!ranked.length) return null;
  let checks: Map<number, HumanCheck>;
  try {
    const budget = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('delai_depasse')), VERIFY_BUDGET_MS).unref());
    checks = await Promise.race([verify(ranked.map(([u]) => graph.nodes[u].id)), budget]);
  } catch (error) {
    console.warn('Trajet sans underground : vérification humaine impossible', error instanceof Error ? error.message : error);
    return null;
  }
  const pick = ranked.find(([u]) => checks.get(graph.nodes[u].id)?.human);
  return pick ? {u: pick[0], check: checks.get(graph.nodes[pick[0]].id)!, ...pick[1]} : null;
}

// L'arrivée raconte aussi une découverte : si aucun underground n'est dans le dernier tiers du trajet (la zone
// d'arrivée), un artiste sous le seuil de fans, confirmé humain, y entre. D'abord un voisin de la destination sur
// la carte (placé juste avant elle), sinon un voisin d'une autre étape du dernier tiers, la plus proche de l'arrivée.
const ARRIVAL_TIER = 1e4;
async function insertArrivalUnderground(graph: Graph, steps: Step[], banned: Set<number>, verify: Verifier, preferred: Set<number>) {
  const lastThird = Math.max(1, Math.floor((steps.length * 2) / 3));
  if (steps.length < 3 || steps.some((s, k) => s.underground && k >= lastThird)) return;
  const destAt = steps.length - 1;
  if (steps[destAt].index < 0) return;
  const used = new Set(steps.map((s) => s.index));
  const d = (x: number, y: number) => distance(graph.nodes[x], graph.nodes[y]);
  const candidates = new Map<number, Candidate>();
  for (let k = destAt; k >= lastThird; k--) {
    const at = steps[k].index, prev = steps[k - 1].index;
    if (at < 0 || prev < 0 || steps[k - 1].underground) continue;
    for (const u of graph.adj[at]) {
      const n = graph.nodes[u];
      if (used.has(u) || banned.has(u) || !n.tid || n.f >= UNDERGROUND_MAX_FANS || candidates.has(u)) continue;
      const between = graph.adj[prev].has(u) ? [prev, at] : [at];
      const cost = (destAt - k) * ARRIVAL_TIER + d(prev, u) + d(u, at) - d(prev, at) - (preferred.has(u) ? PREFERRED_BONUS : 0);
      candidates.set(u, {cost, after: k - 1, between});
    }
  }
  // La zone d'arrivée compte beaucoup de voisins peu suivis jamais fichés : on en vérifie davantage.
  const pick = await firstHuman(graph, candidates, verify, MAX_UNDERGROUND_CANDIDATES * 3);
  if (pick) steps.splice(pick.after + 1, 0, {index: pick.u, underground: {...pick.check, between: pick.between}});
}

// Allonge un trajet trop court : entre les deux étapes les plus éloignées, on intercale un voisin commun connu.
// Jamais à côté de l'underground, qui doit rester entre ses deux voisins cités par le « pourquoi ».
function pad(graph: Graph, steps: Step[], target: number, banned: Set<number>) {
  const exhausted = new Set<number>();
  while (steps.length < target) {
    const used = new Set(steps.map((s) => s.index));
    let best: {k: number; gap: number} | undefined;
    for (let k = 0; k + 1 < steps.length; k++) {
      if (exhausted.has(steps[k].index) || steps[k].underground || steps[k + 1].underground) continue;
      const gap = distance(graph.nodes[steps[k].index], graph.nodes[steps[k + 1].index]);
      if (!best || gap > best.gap) best = {k, gap};
    }
    if (!best) return;
    const a = steps[best.k].index, b = steps[best.k + 1].index;
    const mid = {x: (graph.nodes[a].x + graph.nodes[b].x) / 2, y: (graph.nodes[a].y + graph.nodes[b].y) / 2};
    const ok = (u: number) => !used.has(u) && !banned.has(u) && !!graph.nodes[u].tid && graph.nodes[u].f >= UNDERGROUND_MAX_FANS;
    const common = [...graph.adj[a]].filter((u) => graph.adj[b].has(u) && ok(u));
    const pool = common.length ? common : [...graph.adj[a]].filter(ok);
    if (!pool.length) { exhausted.add(a); continue; }
    const u = pool.sort((x, y) => distance(graph.nodes[x], mid) - distance(graph.nodes[y], mid))[0];
    steps.splice(best.k + 1, 0, {index: u});
  }
}

// Un voyage dont toutes les escales sont des styles : un bloc par escale (compose.ts), et dans le bloc d'arrivée un
// artiste peu suivi, confirmé humain, que Deezer relie à un autre artiste du trajet.
async function composeSteps(graph: Graph, stops: (Resolved & {role: PlanStop['role']})[], target: number, banned: Set<number>, endIndex: number | undefined, fixed: number, verify: Verifier, preferred: Set<number>): Promise<Step[]> {
  const taken = new Set(banned);
  if (endIndex !== undefined) taken.add(endIndex);
  const sizes = shares(target, stops.length, fixed, MAX_TRACKS);
  const blocks = stops.map((stop, k) => {
    const picked = block(graph, stop, sizes[k], taken);
    for (const i of picked) taken.add(i);
    return picked.map((index, at): Step => ({index, ...(at ? {} : {stop})}));
  });
  const steps = blocks.flat();
  const last = blocks.at(-1)!;
  if (last.length > 2) {
    const used = new Set(steps.map((s) => s.index));
    const others = [...steps.map((s) => s.index), ...(endIndex !== undefined ? [endIndex] : [])];
    const candidates = new Map<number, Candidate>();
    for (const u of family(graph, stops.at(-1)!)) {
      if (used.has(u) || taken.has(u) || graph.nodes[u].f >= UNDERGROUND_MAX_FANS) continue;
      const between = others.filter((i) => i !== last.at(-1)!.index && graph.adj[u].has(i)).slice(-2);
      if (between.length) candidates.set(u, {cost: -between.length - (preferred.has(u) ? PREFERRED_BONUS : 0), after: 0, between});
    }
    const pick = await firstHuman(graph, candidates, verify, MAX_UNDERGROUND_CANDIDATES * 3);
    // Il prend la place du dernier titre du bloc : les parts ne changent pas.
    if (pick) steps[steps.length - 1] = {index: pick.u, underground: {...pick.check, between: pick.between}};
  }
  return steps;
}

export async function plan(input: PlanInput, deps: {graph: Graph; verify: Verifier; preferred?: (string | number)[]; tracks?: TrackLookup; own?: OwnTrack; related?: Related; compose?: boolean}): Promise<PlanResult> {
  const {graph, verify} = deps;
  if (input.from === undefined || input.from === '' || input.to === undefined || input.to === '') throw new PlanError('depart_ou_arrivee_manquant');
  const wanted: [PlanStop['role'], string | number][] = [['from', input.from], ...(input.via || []).map((v): [PlanStop['role'], string | number] => ['via', v]), ['to', input.to]];
  const lookup = deps.tracks || createTrackLookup();
  const start = input.start ? await lookup(Number(input.start)) : null;
  const end = input.end ? await lookup(Number(input.end)) : null;
  // L'étoile d'un titre est celle de son artiste ; absent de la carte, on entre (ou sort) par un artiste que Deezer rapproche.
  const nearby = async (artistId: number) => (deps.related ? (await deps.related(artistId)).map((id) => graph.byArtist.get(id)).find((i) => i !== undefined && !!graph.nodes[i].tid) : undefined);
  const startNode = start ? graph.byArtist.get(start.artistId) : undefined;
  const entry = start ? startNode ?? await nearby(start.artistId) : undefined;
  // Avec un titre d'arrivée, « to » le nomme seulement : le trajet va de l'étape d'avant à ce titre.
  const stops = (end ? wanted.slice(0, -1) : wanted).map(([role, q]) => {
    const r: Resolved | null = role === 'from' && start && entry !== undefined ? {query: String(q), label: start.title, kind: 'artist', index: entry} : resolve(graph, q);
    if (!r) throw new PlanError('zone_inconnue', String(q));
    return {...r, role};
  });
  // « Je finis en samba » avec un son d'arrivée : la samba reste une escale, avec ses titres, et le son la suit.
  const last = deps.compose && end && !start ? resolve(graph, input.to) : null;
  const endHome = end ? graph.byArtist.get(end.artistId) : undefined;
  const genreEnd = Boolean(last && last.kind !== 'artist' && normalize(String(input.to)) !== normalize(end!.title) && (endHome === undefined || graph.nodes[endHome].s !== last.zone));
  if (genreEnd) stops.push({...last!, role: 'to'});
  const composed = Boolean(deps.compose && !start && stops.length >= 2 && stops.every((s) => s.kind !== 'artist'));
  const minutes = Math.max(5, Math.min(240, Number(input.minutes) || DEFAULT_MINUTES));
  const target = Math.max(stops.length, Math.min(MAX_TRACKS, Math.round((minutes * 60) / SECONDS_PER_TRACK)));

  const banned = new Set<number>((input.avoid || []).flatMap((a) => resolveAvoid(graph, a)));
  graph.nodes.forEach((n, i) => { if (!n.tid) banned.add(i); });
  for (const s of stops) banned.delete(s.index);

  // Un segment par paire d'étapes ; un artiste déjà traversé n'est pas repris.
  const steps: Step[] = [{index: stops[0].index, stop: stops[0], ...(start && startNode !== undefined ? {start} : {})}];
  for (let k = 0; !composed && k + 1 < stops.length; k++) {
    const seen = new Set([...banned, ...steps.map((s) => s.index)]);
    const segment = shortestPath(graph, stops[k].index, stops[k + 1].index, seen) || shortestPath(graph, stops[k].index, stops[k + 1].index, banned);
    if (!segment) throw new PlanError('chemin_introuvable', stops[k + 1].query);
    for (const index of segment.slice(1)) steps.push({index});
    steps[steps.length - 1].stop = stops[k + 1];
  }
  const preferred = preferredIndices(graph, deps.preferred ?? PREFERRED_UNDERGROUND);
  if (composed) steps.splice(0, steps.length, ...await composeSteps(graph, stops, target, banned, endHome, end ? 1 : 0, verify, preferred));
  // Quand la dernière escale a son propre bloc, le son d'arrivée ne se présente plus comme ce genre : « On finit sur … ».
  const endLabel = composed && genreEnd ? end!.title : String(input.to).trim();
  const endNode = end ? graph.byArtist.get(end.artistId) : undefined;
  if (composed && end && endNode !== undefined) {
    steps.push({index: endNode, end: {...end, label: endLabel}});
  } else if (end && endNode !== undefined) {
    const seen = new Set([...banned, ...steps.map((s) => s.index)]);
    const last = steps[steps.length - 1].index;
    const segment = endNode === last ? [last] : shortestPath(graph, last, endNode, seen) || shortestPath(graph, last, endNode, banned);
    if (!segment) throw new PlanError('chemin_introuvable', endLabel);
    for (const index of segment.slice(1)) steps.push({index});
    steps[steps.length - 1].end = {...end, label: endLabel};
  }

  // Arrivée hors de la carte et aucune étape pour y mener : le chemin va jusqu'à un artiste voisin de son interprète.
  if (!composed && end && endNode === undefined && steps.length < 2) {
    const exit = await nearby(end.artistId);
    const last = steps[steps.length - 1].index;
    if (exit !== undefined && exit !== last) {
      const segment = shortestPath(graph, last, exit, new Set([...banned, last])) || shortestPath(graph, last, exit, banned);
      for (const index of segment?.slice(1) || []) steps.push({index});
    }
  }

  if (!composed) {
    await insertUnderground(graph, steps, banned, verify, preferred);
    await insertArrivalUnderground(graph, steps, banned, verify, preferred);
    pad(graph, steps, target, banned);
  }
  if (end && endNode === undefined) {
    const last = graph.nodes[steps[steps.length - 1].index];
    steps.push({index: -1, end: {...end, label: endLabel}, x: last.x + 70, y: last.y - 50});
  }
  if (start && startNode === undefined) {
    const first = graph.nodes[steps[0].index];
    delete steps[0].stop;
    steps.unshift({index: -1, start, x: first.x - 70, y: first.y + 50});
  }

  // Chaque artiste du trajet joue un titre dont il est l'artiste principal (deps.own, réseau borné à 6 s).
  const owned = new Map<number, {id: number; title: string}>();
  if (deps.own) {
    const own = deps.own;
    const checks = steps.filter((s) => s.index >= 0 && !s.end && !s.start).map(async (s) => {
      const n = graph.nodes[s.index];
      const t = await own(n.id, n.tid!).catch(() => null);
      if (t) owned.set(s.index, t);
    });
    await Promise.race([Promise.all(checks), new Promise((r) => setTimeout(r, VERIFY_BUDGET_MS))]);
  }

  const tracks: PlanTrack[] = steps.map((step, k) => {
    const why = explain(graph, steps, k);
    if (step.start && step.index < 0) {
      const s = step.start;
      reasons.set(s.id, why);
      return {id: s.id, artistId: s.artistId, title: s.title, artist: s.artist, why, stop: s.title, offMap: true, fans: s.fans || 0, x: step.x!, y: step.y!};
    }
    if (step.end && step.index < 0) {
      const e = step.end;
      reasons.set(e.id, why);
      return {id: e.id, artistId: e.artistId, title: e.title, artist: e.artist, why, stop: e.label, arrival: true, offMap: true, fans: e.fans || 0, x: step.x!, y: step.y!};
    }
    const n = graph.nodes[step.index];
    const mine = owned.get(step.index);
    const track: PlanTrack = {id: mine?.id ?? n.tid!, artistId: n.id, title: mine?.title ?? (n.t || ''), artist: n.n, why, fans: n.f, x: n.x, y: n.y};
    if (step.start) Object.assign(track, {id: step.start.id, title: step.start.title});
    if (step.end) Object.assign(track, {id: step.end.id, title: step.end.title, stop: step.end.label, arrival: true});
    if (step.underground) {
      track.underground = true;
      track.verified = {source: step.underground.source || '', ...(step.underground.url ? {url: step.underground.url} : {})};
    }
    if (step.stop) track.stop = step.stop.label;
    reasons.delete(track.id); reasons.set(track.id, track.why);
    if (reasons.size > MAX_REASONS) reasons.delete(reasons.keys().next().value!);
    return track;
  });
  return {
    tracks,
    artistIds: tracks.map((t) => t.artistId),
    stops: [
      ...stops.map((s) => ({role: s.role, query: s.query, label: s.label, artistId: graph.nodes[s.index].id, ...(s.zone ? {zone: s.zone} : {})})),
      ...(end && !(composed && genreEnd) ? [{role: 'to' as const, query: endLabel, label: endLabel, artistId: end.artistId}] : []),
    ],
    minutes: Math.round((tracks.length * SECONDS_PER_TRACK) / 60),
    askedMinutes: minutes,
  };
}

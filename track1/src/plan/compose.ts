// La composition d'un voyage entre des genres : un bloc de titres par escale, pris uniquement dans les quartiers de
// son genre. Le plus court chemin de la galaxie traverse n'importe quel quartier (pop, rock, variété entre le rap de
// Paris et la drill) : il ne sert donc plus quand toutes les escales sont des styles.
import type {Graph} from './graph.ts';
import {normalize, type Resolved} from './zones.ts';

export const MIN_SHARE = 0.25;
const MIN_PER_BLOCK = 4;

// Les quartiers qui sont « réellement » le genre d'une escale. Un quartier absent de ces listes est seul de sa famille.
const FAMILIES = [['Rap parisien', 'Rap français'], ['Samba', 'Bossa Nova']];

// Les artistes qui font entendre le genre, avant les plus suivis du quartier (la drill UK de la carte compte aussi des
// Américains ; la samba du pagode très pop). La liste ne fait que classer : tous restent dans la famille.
const FIGURES: Record<string, string[]> = {
  'Drill UK': ['Central Cee', 'Dave', 'Headie One', 'Digga D', 'K-Trap', 'Unknown T', 'Russ Millions', 'Tion Wayne', 'M24', 'Loski', 'Stormzy', 'Skepta', 'AJ Tracey'],
  'Samba': ['Cartola', 'Paulinho da Viola', 'Zeca Pagodinho', 'Beth Carvalho', 'Martinho da Vila', 'Jorge Aragão', 'Jorge Ben Jor', 'Elizeth Cardoso', 'Alcione', 'Seu Jorge', 'Elis Regina', 'João Gilberto', 'Antonio Carlos Jobim', 'Gal Costa', 'Toquinho'],
};

export function family(graph: Graph, stop: Resolved): number[] {
  const where = (test: (i: number) => boolean) => graph.nodes.flatMap((n, i) => (n.tid && test(i) ? [i] : []));
  if (stop.kind === 'genre') {
    const g = graph.data.genres.indexOf(stop.zone || '');
    return where((i) => graph.nodes[i].g === g);
  }
  const district = stop.zone || graph.nodes[stop.index].s;
  const names = FAMILIES.find((f) => f.includes(district)) || [district];
  return where((i) => names.includes(graph.nodes[i].s));
}

// Le nombre de titres de chaque bloc : parts égales, au moins 25 % chacune tant qu'il y a trois blocs au plus.
// « fixed » : les titres hors blocs (le son d'arrivée), comptés dans le total.
export function shares(target: number, blocks: number, fixed: number, max: number): number[] {
  const total = Math.min(max, Math.max(target, blocks * MIN_PER_BLOCK + fixed));
  let room = total - fixed;
  // Avec le son d'arrivée, 25 % par bloc demande parfois un titre de plus que le total visé.
  const per = Math.max(Math.floor(room / blocks), blocks <= 3 ? Math.ceil(total * MIN_SHARE) : 1);
  room = Math.max(room, per * blocks);
  const extra = room - per * blocks;
  return Array.from({length: blocks}, (_, k) => per + (k >= blocks - extra ? 1 : 0));
}

// Les titres d'un bloc : l'artiste de l'escale (ou la première figure du genre), puis à chaque pas un artiste de la
// famille, les figures d'abord, à rang égal un artiste que Deezer relie au précédent, puis le plus suivi.
export function block(graph: Graph, stop: Resolved, size: number, taken: Set<number>): number[] {
  const pool = family(graph, stop).filter((i) => !taken.has(i));
  const rank = new Map<number, number>();
  for (const i of pool) {
    const figures = FIGURES[FAMILIES.find((f) => f.includes(graph.nodes[i].s))?.[0] || graph.nodes[i].s] || [];
    const at = figures.findIndex((name) => normalize(name) === normalize(graph.nodes[i].n));
    rank.set(i, at < 0 ? figures.length : at);
  }
  const picked: number[] = [];
  const first = stop.kind === 'artist' || !FIGURES[stop.zone || ''] ? stop.index : undefined;
  while (picked.length < size) {
    const free = pool.filter((i) => !picked.includes(i));
    if (!free.length) break;
    const prev = picked.at(-1);
    const linked = (i: number) => Number(prev !== undefined && graph.adj[prev].has(i));
    const next = !picked.length && first !== undefined && free.includes(first) ? first
      : free.sort((a, b) => rank.get(a)! - rank.get(b)! || linked(b) - linked(a) || graph.nodes[b].f - graph.nodes[a].f)[0];
    picked.push(next);
  }
  return picked;
}

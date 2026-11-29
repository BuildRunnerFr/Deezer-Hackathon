// Trajets figés : le voyage du pitch (Paris → São Paulo, ou le Brésil) doit être le même sur le K8 et sur n'importe
// quel Mac, avec ou sans Claude local, avec ou sans réseau. Le premier calcul complet (au moins un underground
// confirmé humain) est gardé dans data/plans-figes.json et resservi ensuite tel quel. Un calcul dégradé (vérification
// humaine impossible, réseau absent) n'est jamais gardé. Le fichier vit dans data/ (jamais dans git) : il voyage avec
// la carte, et un plan dont un artiste manque à la carte locale est ignoré.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {dataDir, type Graph} from './graph.ts';
import {normalize} from './zones.ts';
import type {PlanResult} from './plan.ts';

export type PlanKeyInput = {from: string; via: string[]; to: string; minutes?: number; avoid: string[]; end?: number};

const FROM = new Set(['paris']);
const TO = new Set(['sao paulo', 'bresil', 'le bresil', 'rio', 'rio de janeiro']);

// La clé d'un trajet figé, ou null si ce trajet n'est pas figé.
export function frozenKey(input: PlanKeyInput): string | null {
  if (!FROM.has(normalize(input.from)) || !TO.has(normalize(input.to))) return null;
  // Le numéro change avec la façon de composer : un trajet figé avant n'est plus resservi.
  return JSON.stringify(['v2', normalize(input.from), input.via.map(normalize), normalize(input.to), input.minutes ?? null, input.avoid.map(normalize).sort(), input.end ?? null]);
}

const complete = (p: PlanResult) => p.tracks.some((t) => t.underground && t.verified);

export function createFrozenPlans(options: {path?: string} = {}) {
  const path = options.path || join(dataDir(), 'plans-figes.json');
  let store: Record<string, PlanResult> | undefined;
  const load = () => {
    if (!store) {
      try { store = JSON.parse(readFileSync(path, 'utf8')); } catch { store = {}; }
    }
    return store!;
  };
  return {
    get(key: string, graph: Graph): PlanResult | null {
      const p = load()[key];
      return p && p.tracks.every((t) => t.offMap || graph.byArtist.has(Number(t.artistId))) ? p : null;
    },
    put(key: string, plan: PlanResult): void {
      if (!complete(plan)) return;
      const s = load();
      s[key] = plan;
      try { mkdirSync(dirname(path), {recursive: true}); writeFileSync(path, JSON.stringify(s)); } catch { /* gardé en mémoire */ }
    },
  };
}

// Le trajet de la démo (la phrase du pitch et ses variantes : Paris → drill UK → samba → São Paulo, arrivée sur
// Menina de Vermelho). C'est la version validée par Nicolas : le plus court chemin de la galaxie, sans la composition
// par blocs (compose.ts, qui sert à tous les autres voyages), avec Abou Tall et Gina García, l'artiste peu connu que
// l'étape 3 présente. Il vit dans data/trajet-demo.json, séparé des trajets figés : un changement de version de la
// clé ci-dessus ne l'efface pas. Il ne va pas dans git (positions et fans viennent du jeu de données) : il voyage
// avec la carte, dans l'archive de la release donnees-demo.
export const DEMO_ARRIVAL = 3045191821;
const DEMO_VIA = ['drill uk']; // 29 nov. 10 h 29 : variété française au départ de Paris, drill UK, São Paulo
export function isDemoTrip(input: PlanKeyInput & {start?: number}): boolean {
  return FROM.has(normalize(input.from)) && TO.has(normalize(input.to)) && !input.start && !input.minutes && !input.avoid.length
    && input.via.map(normalize).join('|') === DEMO_VIA.join('|') && (input.end === undefined || input.end === DEMO_ARRIVAL);
}

// Le voyage du pitch, quelle que soit la phrase (29 nov.) : destination São Paulo, le Brésil ou Rio, arrivée sur
// Menina de Vermelho ou non précisée. Départ, détours, titre de départ, durée et « sans » ne comptent pas : le trajet
// gardé est servi tel quel, dans les deux modes (démo et vraie appli).
export function isPitchTrip(input: PlanKeyInput & {start?: number}): boolean {
  return TO.has(normalize(input.to)) && (input.end === undefined || input.end === DEMO_ARRIVAL);
}

export function createDemoTrip(options: {path?: string} = {}) {
  const path = options.path || join(dataDir(), 'trajet-demo.json');
  let plan: PlanResult | null | undefined;
  return {
    get(graph: Graph): PlanResult | null {
      if (plan === undefined) {
        try { plan = JSON.parse(readFileSync(path, 'utf8')); } catch { plan = null; }
      }
      return plan && plan.tracks.every((t) => t.offMap || graph.byArtist.has(Number(t.artistId))) ? plan : null;
    },
    // Gardé seulement s'il est complet (underground confirmé humain) et seulement s'il n'y en a pas déjà un.
    put(result: PlanResult): void {
      if (plan || !complete(result)) return;
      plan = result;
      try { mkdirSync(dirname(path), {recursive: true}); writeFileSync(path, JSON.stringify(result)); } catch { /* gardé en mémoire */ }
    },
  };
}

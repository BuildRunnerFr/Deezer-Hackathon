// Les mélanges figés du pitch : la soirée de la démo doit donner les mêmes titres sur le K8 et sur le Mac du pitch,
// avec ou sans réseau, avec ou sans le service d'écoute. Recherche du 29 nov. (sorties/demo/mix.html) : sur un même
// serveur le creuset rend toujours la même liste, mais d'un serveur à l'autre le premier titre change (les réponses
// Deezer gardées et les vecteurs déjà calculés diffèrent). Un mélange d'un geste exact de la démo, lu dans
// data/room/mix-figes.json (jamais dans git, il part avec l'archive donnees-demo), est resservi tel quel, dans les deux
// modes. Tout autre geste reste en direct. Le serveur n'écrit ce fichier que lancé avec ROOM_FIGER_MIX=1 (décision du
// 29 nov. : le choix du mélange figé revient à Nicolas) : il y garde alors le premier mélange calculé AVEC écoute de
// chaque geste, sans jamais remplacer une entrée existante. Sans la variable, le fichier n'est que lu.
// Titre de tête (ROOM_FIGER_TETE=<id>, avec ROOM_FIGER_MIX=1) : le premier mélange de la soirée (deux sons, sans mot)
// est figé avec ce titre en tête, s'il est bien dans le vivier et écouté. Sa raison (les parts de chacun) est calculée
// sur ses vrais vecteurs, comme pour tout autre titre : rien n'est écrit à la main dans la réponse.
import {createHash} from 'node:crypto';
import type {AlchemyResponse, Seed} from './types.ts';
import type {TunedWord} from './pairs.ts';
import type {JsonStore} from './store.ts';
import {previewExpired} from './catalog.ts';

const MENINA = 3045191821, LUCKY = 66609426, IPANEMA = 70734536, DOJA = 1824910267;
/** Les autres versions d'un même titre que la recherche de la soirée rend en premier (relevé du 29 nov. : « Get Lucky
 *  Daft Punk » donne 67238735, « Girl from Ipanema » donne 602454222). Elles comptent comme le titre de la séquence :
 *  la clé les ramène à lui, et le mélange figé tient quelle que soit la version touchée. */
const SAME_SONG = new Map<number, number>([
  [67238735, LUCKY], [2271581007, LUCKY],
  [602454222, IPANEMA], [1133394322, IPANEMA], [1133394242, IPANEMA],
]);

/** Les séquences du pitch : les sons dans l'ordre, avec la personne qui les ajoute (Moi, puis le tour passe). */
export const DEMO_SEQUENCES: [number, string][][] = [
  [[MENINA, 'moi'], [LUCKY, 'bia'], [IPANEMA, 'caio']], // H, recommandée : Menina, Get Lucky, The Girl from Ipanema
  [[MENINA, 'moi'], [IPANEMA, 'bia'], [LUCKY, 'caio']], // F
  [[MENINA, 'moi'], [IPANEMA, 'bia'], [DOJA, 'caio'], [LUCKY, 'moi']], // G
];
/** Les mots qui tiennent d'un serveur à l'autre : piano partout (Bill Evans en tête), saxophone et cuivres en rechange. */
export const DEMO_WORDS = new Set(['piano', 'saxophone', 'cuivres']);

export type FrozenInput = {seeds: Seed[]; minus: Seed[]; words: TunedWord[]; size: number; base?: {id: number}[]};

/** La clé d'un geste de la démo, ou null : les sons sont le début (deux au moins) d'une séquence du pitch, sans retrait,
 *  avec au plus un mot de la liste. La playlist de départ entre dans la clé : chaque voyage a ses mélanges. */
export function frozenMixKey(input: FrozenInput): string | null {
  if (input.minus.length || input.seeds.length < 2 || input.words.length > 1) return null;
  if (input.words.some((w) => !DEMO_WORDS.has(w.def.id))) return null;
  const steps = input.seeds.map((s) => [SAME_SONG.get(s.track.id) ?? s.track.id, s.memberId] as const);
  const known = DEMO_SEQUENCES.some((seq) => steps.length <= seq.length && steps.every(([id, m], i) => seq[i][0] === id && seq[i][1] === m));
  if (!known) return null;
  const base = (input.base ?? []).map((t) => t.id).join(',');
  const playlist = base ? createHash('sha1').update(base).digest('hex').slice(0, 12) : '';
  return JSON.stringify(['v1', steps, input.words.map((w) => [w.def.id, w.memberId]), input.size, playlist]);
}

/** Le magasin des mélanges figés. Seul un mélange classé à l'écoute est gardé, jamais un repli. */
export function createFrozenMixes(store: JsonStore, opts: {record?: boolean; lead?: number; now?: () => number} = {}) {
  const now = opts.now ?? Date.now;
  return {
    /** Le titre à mettre en tête du geste à figer, ou undefined : seulement en écriture, pour le premier mélange. */
    lead(key: string): number | undefined {
      if (!opts.record || !opts.lead || store.get(key)) return undefined;
      const [, steps, words] = JSON.parse(key) as [string, unknown[], unknown[]];
      return steps.length === 2 && !words.length ? opts.lead : undefined;
    },
    get(key: string): AlchemyResponse | null {
      const hit = store.get(key) as AlchemyResponse | undefined;
      if (!hit || !Array.isArray(hit.items) || !hit.items.length) return null;
      // Un extrait gardé dont la signature a expiré part sans adresse : le lecteur du socle le renouvelle.
      return {...hit, items: hit.items.map((it) => (it.track.preview && previewExpired(it.track.preview, now()) ? {...it, track: {...it.track, preview: '', stale: true as const}} : it))};
    },
    put(key: string, response: AlchemyResponse): void {
      if (!opts.record || response.source !== 'clap' || !response.tuning?.applied || !response.items.length || store.get(key)) return;
      store.set(key, response);
    },
  };
}
export type FrozenMixes = ReturnType<typeof createFrozenMixes>;

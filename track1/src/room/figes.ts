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
import type {AlchemyResponse, AlchemyTag, Member, Seed} from './types.ts';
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

/** Les séquences du pitch : les sons dans l'ordre. La personne notée est celle du tour qui passe tout seul ; la clé ne
 *  la retient pas (décision du 29 nov. : Nicolas ne changera pas forcément de pastille), voir relabel(). */
export const DEMO_SEQUENCES: [number, string][][] = [
  [[MENINA, 'moi'], [LUCKY, 'bia'], [IPANEMA, 'caio']], // H, recommandée : Menina, Get Lucky, The Girl from Ipanema
  [[MENINA, 'moi'], [IPANEMA, 'bia'], [LUCKY, 'caio']], // F
  [[MENINA, 'moi'], [IPANEMA, 'bia'], [DOJA, 'caio'], [LUCKY, 'moi']], // G
];
/** Les mots qui tiennent d'un serveur à l'autre : piano partout (Bill Evans en tête), saxophone et cuivres en rechange. */
export const DEMO_WORDS = new Set(['piano', 'saxophone', 'cuivres']);

export type FrozenInput = {seeds: Seed[]; minus: Seed[]; words: TunedWord[]; size: number; base?: {id: number}[]};
/** Qui a fait chaque geste, pour le mélange gardé et pour le geste rejoué. */
export type FrozenWho = {seeds: Seed[]; words: TunedWord[]; members: Member[]};
type Stored = AlchemyResponse & {frozenBy?: {seeds: string[]; words: string[]; names: Record<string, string>}};

/** La clé d'un geste de la démo, ou null : les sons sont le début (deux au moins) d'une séquence du pitch, sans retrait,
 *  avec au plus un mot de la liste, quelle que soit la personne qui les ajoute. La playlist de départ entre dans la clé :
 *  chaque voyage a ses mélanges. */
export function frozenMixKey(input: FrozenInput): string | null {
  if (input.minus.length || input.seeds.length < 2 || input.words.length > 1) return null;
  if (input.words.some((w) => !DEMO_WORDS.has(w.def.id))) return null;
  const steps = input.seeds.map((s) => SAME_SONG.get(s.track.id) ?? s.track.id);
  const known = DEMO_SEQUENCES.some((seq) => steps.length <= seq.length && steps.every((id, i) => seq[i][0] === id));
  if (!known) return null;
  const base = (input.base ?? []).map((t) => t.id).join(',');
  const playlist = base ? createHash('sha1').update(base).digest('hex').slice(0, 12) : '';
  return JSON.stringify(['v2', steps, input.words.map((w) => w.def.id), input.size, playlist]);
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
    get(key: string, who?: FrozenWho): AlchemyResponse | null {
      const hit = store.get(key) as Stored | undefined;
      if (!hit || !Array.isArray(hit.items) || !hit.items.length) return null;
      const {frozenBy, ...response} = hit;
      const fresh = {...response, items: response.items.map((it) => (it.track.preview && previewExpired(it.track.preview, now()) ? {...it, track: {...it.track, preview: '', stale: true as const}} : it))};
      // Un extrait gardé dont la signature a expiré part sans adresse : le lecteur du socle le renouvelle.
      return frozenBy && who ? relabel(fresh, frozenBy, who) : fresh;
    },
    put(key: string, response: AlchemyResponse, who?: FrozenWho): void {
      if (!opts.record || response.source !== 'clap' || !response.tuning?.applied || !response.items.length || store.get(key)) return;
      const names = Object.fromEntries((who?.members ?? []).map((m) => [m.id, m.name]));
      store.set(key, who ? {...response, frozenBy: {seeds: who.seeds.map((s) => s.memberId), words: who.words.map((w) => w.memberId), names}} : response);
    },
  };
}
export type FrozenMixes = ReturnType<typeof createFrozenMixes>;

/** Le mélange gardé, rendu aux personnes qui ont fait les gestes cette fois. La part d'un son revient à celle qui l'a
 *  ajouté : si une même personne a ajouté deux sons, sa part est la somme des deux. Les titres et leur ordre ne
 *  changent pas ; les raisons sont réécrites avec les mêmes formules que le creuset (alchemy.ts : sharesTag, tagOf). */
function relabel(r: AlchemyResponse, by: NonNullable<Stored['frozenBy']>, who: FrozenWho): AlchemyResponse {
  const now = who.seeds.map((s) => s.memberId);
  if (now.length === by.seeds.length && now.every((m, i) => m === by.seeds[i]) && who.words.every((w, i) => w.memberId === by.words[i])) return r;
  const nameOf = (id: string) => who.members.find((m) => m.id === id)?.name ?? by.names[id] ?? id;
  // Chaque personne d'alors → la personne qui a ajouté le même son maintenant (un son par personne dans les séquences).
  const to = new Map(by.seeds.map((m, i) => [m, now[i] ?? m]));
  const items = r.items.map((it) => {
    const tag: AlchemyTag = it.tag;
    if (tag.kind === 'word') {
      const asker = listFr([...new Set(who.words.filter((w) => w.def.id === tag.word).map((w) => nameOf(w.memberId)))]);
      return {...it, reason: it.reason.replace(/, demandé par .*$/, `, demandé par ${asker}`)};
    }
    const sums = new Map<string, number>();
    for (const s of tag.shares) { const m = to.get(s.memberId) ?? s.memberId; sums.set(m, (sums.get(m) ?? 0) + s.pct); }
    const shares = [...sums].map(([memberId, pct]) => ({memberId, pct}));
    const reason = [...shares].sort((a, b) => b.pct - a.pct).map((s) => `${s.pct} % ${nameOf(s.memberId)}`).join(', ');
    return {...it, tag: {kind: 'shares' as const, shares}, reason};
  });
  const before = listFr([...new Set(by.seeds)].map((id) => by.names[id] ?? id));
  const after = listFr([...new Set(now)].map(nameOf));
  return {...r, items, summary: before ? r.summary.split(before).join(after) : r.summary};
}

function listFr(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`;
}

// La recette du voyage du pitch (29 nov.) : la liste des titres de data/trajet-demo.json, écrite à la main, sans ce qui
// vient de la carte (fans, position). Nicolas la retouche, puis src/plan/figer-trajet.ts la contrôle et refait le
// fichier. Les contrôles bloquent ce qui casserait la démo ; les avertissements signalent une raison à relire.
import type {Graph} from './graph.ts';
import type {PlanResult, PlanTrack} from './plan.ts';
import {DEMO_ARRIVAL} from './figes.ts';

export type RecipeTrack = {id: number; artistId: number; title: string; artist: string; why: string; stop?: string; underground?: boolean; verified?: {source: string; url?: string}};
// Les arrêts que la voix énumère (« Paris, la drill UK, puis São Paulo. », PITCH_ARGS de public/agent/agent.js).
export const PITCH_STOPS = ['Paris', 'drill UK', 'São Paulo']; // 29 nov. 10 h 29 : plus d'escale samba annoncée
// Une raison qui parle de son voisin (« l'invité du titre précédent », « qu'on vient d'entendre ») : à relire si le voisin change.
const NEIGHBOUR = /pr[ée]c[ée]dent|vient d.entendre|vient juste|juste avant|juste apr[èe]s|titre suivant|plus t[ôo]t|qu.on a entendu/i;

export function toRecipe(plan: PlanResult): RecipeTrack[] {
  return plan.tracks.map((t) => ({
    id: t.id, artistId: t.artistId, title: t.title, artist: t.artist, why: t.why,
    ...(t.stop ? {stop: t.stop} : {}), ...(t.underground ? {underground: true, verified: t.verified as RecipeTrack['verified']} : {}),
  }));
}

const posInt = (v: unknown) => Number.isSafeInteger(v) && (v as number) > 0;
const text = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const digits = (s: string) => Number(s.replace(/\D/g, ''));

export function fromRecipe(recipe: unknown, graph: Graph, previous?: PlanResult | null): {plan: PlanResult; warnings: string[]} {
  const errors: string[] = [], warnings: string[] = [];
  if (!Array.isArray(recipe) || recipe.length < 2 || recipe.length > 80) throw new Error('la recette doit être une liste de 2 à 80 titres');
  const seen = new Set<number>();
  const tracks: PlanTrack[] = recipe.map((r: RecipeTrack, i) => {
    const at = `titre ${i + 1} (${r?.artist ?? '?'} « ${r?.title ?? '?'} »)`;
    if (!posInt(r?.id) || !posInt(r?.artistId)) errors.push(`${at} : id et artistId doivent être des nombres entiers`);
    for (const k of ['title', 'artist', 'why'] as const) if (!text(r?.[k])) errors.push(`${at} : « ${k} » manque`);
    if (seen.has(r?.id)) errors.push(`${at} : ce titre est déjà dans la liste`);
    seen.add(r?.id);
    const index = graph.byArtist.get(r?.artistId);
    if (index === undefined) { errors.push(`${at} : l'artiste ${r?.artistId} n'est pas sur la carte`); return r as unknown as PlanTrack; }
    const node = graph.nodes[index];
    for (const m of String(r.why).matchAll(/(\d[\d  ]*) fans/g)) if (digits(m[1]) !== node.f) warnings.push(`${at} : la raison dit ${m[1].trim()} fans, la carte en compte ${node.f}`);
    if (r.underground && !text(r.verified?.source)) errors.push(`${at} : un artiste peu connu doit dire sa source (verified.source)`);
    const track: PlanTrack = {id: r.id, artistId: r.artistId, title: r.title, artist: r.artist, why: r.why, fans: node.f, x: node.x, y: node.y};
    if (r.stop) track.stop = r.stop;
    if (r.underground) Object.assign(track, {underground: true, verified: r.verified});
    return track;
  });
  const last = tracks.at(-1)!;
  if (last.id !== DEMO_ARRIVAL) errors.push(`le dernier titre doit être Menina de Vermelho (${DEMO_ARRIVAL}) : le fredonnement le trouve et le voyage y arrive`);
  else last.arrival = true;
  if (!tracks.some((t) => t.underground && t.verified)) errors.push('il faut au moins un artiste peu connu vérifié (underground et verified) : l\'étape 3 le présente');
  const stopTracks = tracks.filter((t) => t.stop);
  if (stopTracks.map((t) => t.stop).join('|') !== PITCH_STOPS.join('|')) errors.push(`les arrêts (champ stop) doivent être, dans l'ordre, ${PITCH_STOPS.join(', ')} : c'est ce que la voix dit (trouvé : ${stopTracks.map((t) => t.stop).join(', ') || 'aucun'})`);
  if (errors.length) throw new Error(errors.join('\n'));
  // Une raison qui parle de son voisin, alors que ce voisin a changé depuis le fichier précédent.
  const before = new Map((previous?.tracks ?? []).map((t, i, all) => [t.id, `${all[i - 1]?.id}|${all[i + 1]?.id}`]));
  tracks.forEach((t, i) => {
    const was = before.get(t.id);
    if (was && NEIGHBOUR.test(t.why) && was !== `${tracks[i - 1]?.id}|${tracks[i + 1]?.id}`) warnings.push(`titre ${i + 1} (${t.artist}) : sa raison parle d'un titre voisin, et ses voisins ont changé ; à relire : « ${t.why} »`);
  });
  const stops = stopTracks.map((t, i) => {
    const role = i === 0 ? 'from' : i === stopTracks.length - 1 ? 'to' : 'via';
    const zone = graph.nodes[graph.byArtist.get(t.artistId)!].s;
    return {role, query: t.stop!, label: t.stop!, artistId: t.artistId, ...(role === 'to' ? {} : {zone})};
  });
  const plan = {tracks, artistIds: tracks.map((t) => t.artistId), stops, minutes: previous?.minutes ?? Math.round(tracks.length * 3.5), askedMinutes: previous?.askedMinutes ?? 30} as unknown as PlanResult;
  return {plan, warnings};
}

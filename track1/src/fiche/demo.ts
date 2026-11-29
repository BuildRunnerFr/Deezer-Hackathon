/**
 * Le voyage figé du pitch (demande de Nicolas du 29 nov., ticket #10) : la fiche de l'artiste peu connu dit pourquoi il
 * est dans CE voyage. C'est un contenu préparé pour une entrée précise, servi sans drapeau de démo : la page ne le prend
 * que si la fiche est ouverte depuis ce voyage (même raison que celle du trajet), jamais depuis la galaxie ou un autre
 * voyage, où « dans ton voyage » serait faux.
 *
 * Rien n'est inventé. Chaque fiche part du texte déjà vérifié de preparees.ts, et la phrase ajoutée ne dit que ce que le
 * trajet réellement en place (data/trajet-demo.json) permet de constater : le rang du titre, ses voisins, l'escale, et
 * les crédits Deezer du titre quand ils sont cités. Si le trajet change, la phrase change ou disparaît : une fiche dont
 * les conditions ne sont plus vraies redevient la fiche habituelle.
 *
 * `voyage.spoken` est ce que la voix dit (une dizaine de secondes) ; `voyage.bio20s`, le texte affiché, garde la
 * biographie entière. La fiche elle-même (`bio20s`) ne change pas.
 */
import {readFileSync} from 'node:fs';
import {PREPARED} from './preparees.ts';
import type {Fiche} from './fiche.ts';

export type TripTrack = {id?: number; artistId?: number; artist?: string; title?: string; why?: string; fans?: number; stop?: string; arrival?: boolean};
export type Trip = {tracks?: TripTrack[]; stops?: {role?: string; label?: string}[]};

const GINA = '13191619', ABOU = '4775444', FRENCH = '77112962', LUISA = '10286020';
const PERICLES = 423066, GLORIA = 9848068, PNL = 1519461, JUL = 1191615, ANITTA = 4390053, KEVIN = 50258612;
/** Les artistes de l'auditeur de la démo (profil servi par défaut à la page) : seuls ceux-là peuvent être dits « déjà écoutés ». */
const DEMO_LISTENS: string[] = (() => {
  try { const g = JSON.parse(readFileSync(new URL('../../public/voice/gouts-demo.json', import.meta.url), 'utf8')); return Array.isArray(g?.artists) ? g.artists.map(String) : []; }
  catch { return []; }
})();
/** « Dá Pra Ser Feliz » : crédité à Gina García et à Péricles (https://api.deezer.com/track/3265022451, lu le 29 nov.). */
const GINA_DUET_WITH_PERICLES = 3265022451;

const ORDINALS = ['premier', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième', 'septième', 'huitième', 'neuvième', 'dixième',
  'onzième', 'douzième', 'treizième', 'quatorzième', 'quinzième', 'seizième', 'dix-septième', 'dix-huitième', 'dix-neuvième', 'vingtième'];
const ordinal = (rank: number) => ORDINALS[rank - 1] ?? `${rank}e`;

type Spot = {track: TripTrack; index: number; total: number; prev: TripTrack | null; next: TripTrack | null; first: TripTrack; arrival: string; hasStop: (name: RegExp) => boolean; near: (artistId: number) => boolean};
type Tailor = (spot: Spot) => {tail: string; spoken: string} | null;

/** Peu de fans se dit tel quel ; au-delà de mille, le nombre porte une espace que la voix lit mal : on ne le dit pas. */
const fewFans = (fans: unknown) => (Number.isInteger(fans) && (fans as number) > 0 && (fans as number) < 1000 ? `${fans} fans seulement` : '');

const TAILORS: Record<string, Tailor> = {
  [GINA]: ({track, index, total, prev, next, arrival, hasStop}) => {
    const few = fewFans(track.fans);
    const who = `Gina García${few ? `, ${few},` : ''}`;
    // Le duo est un fait du titre (crédits Deezer), que Péricles soit ou non dans le voyage ; « qu'on vient d'entendre » et
    // « l'escale samba » ne se disent que si le trajet le montre.
    const duet = track.id === GINA_DUET_WITH_PERICLES;
    const daughterNext = next?.artistId === GLORIA;
    if (duet) {
      const before = prev?.artistId === PERICLES;
      const pericles = !before ? 'Péricles' : /samba/i.test(prev?.stop ?? '') ? "Péricles, la voix de l'escale samba" : "Péricles, que tu viens d'entendre";
      const sings = before ? `elle chante en duo avec ${pericles}` : `elle chante ce titre en duo avec ${pericles}`;
      const tail = `Dans ton voyage, ${sings}${daughterNext ? ', et le titre suivant est de Gloria Groove' : ''}.`;
      const spoken = daughterNext
        ? `${who} est la mère de Gloria Groove, que tu entends juste après. Dans ton voyage, ${sings}.`
        : `${who} est une chanteuse brésilienne, mère de l'artiste Gloria Groove. Dans ton voyage, ${sings}.`;
      return {tail, spoken};
    }
    const left = total - 1 - index;
    const where = hasStop(/samba/i) ? "la découverte de l'escale samba" : 'la découverte à faire';
    const tail = `Dans ton voyage, c'est ${where}${left > 0 && left <= 6 ? `, à ${left} titre${left > 1 ? 's' : ''} de l'arrivée${arrival ? ` à ${arrival}` : ''}` : ''}.`;
    return {tail, spoken: `${who} est une chanteuse brésilienne, mère de l'artiste Gloria Groove. ${tail}`};
  },
  [ABOU]: ({index, total, prev, next}) => {
    if (!prev?.artist || !next?.artist) return null;
    const where = index < total / 3 ? 'la découverte du départ' : 'une découverte du voyage';
    const tail = `Dans ton voyage, c'est ${where} : le ${ordinal(index + 1)} titre, entre ${prev.artist} et ${next.artist}.`;
    return {tail, spoken: `Abou Tall est un rappeur et chanteur de RnB franco-sénégalais, né à Paris. ${tail}`};
  },
  // Luísa Sonza (choix de Nicolas pour le pitch) : Deezer la rapproche de Gloria Groove et d'Anitta
  // (https://api.deezer.com/artist/10286020/related, lu le 29 nov.). La phrase ne tient que si l'une des deux est dans le voyage.
  // Nicolas veut une raison personnelle (11 h 20) : elle nomme les artistes du voyage que l'auditeur de la démo écoute déjà
  // (public/voice/gouts-demo.json). Sans eux, la phrase reste celle du rapprochement Deezer.
  [LUISA]: ({near}) => {
    const kin = [near(ANITTA) ? 'Anitta' : '', near(GLORIA) ? 'Gloria Groove' : ''].filter(Boolean);
    if (!kin.length) return null;
    const heard = [near(ANITTA) ? 'Anitta' : '', near(KEVIN) ? 'MC Kevin o Chris' : ''].filter(name => name && DEMO_LISTENS.includes(name));
    if (heard.length && near(ANITTA)) {
      const names = heard.join(' et ');
      return {
        tail: `Tu écoutes déjà ${names}. Elle chante une pop brésilienne nourrie de funk, dans la même veine, et Deezer la rapproche d'Anitta. Elle peut être une belle découverte.`,
        spoken: `Luísa Sonza est une chanteuse brésilienne révélée sur YouTube. Comme tu écoutes déjà ${names}, je me suis dit que sa pop nourrie de funk ferait une belle découverte.`,
      };
    }
    const tail = `Deezer la rapproche de ${kin.join(' et de ')}, que tu retrouves dans ce voyage. Comme tu aimes ces tonalités, elle peut être une belle découverte.`;
    return {tail, spoken: 'Luísa Sonza est une chanteuse brésilienne, révélée par ses reprises sur YouTube. Comme tu aimes ces tonalités, je me suis dit qu\'elle ferait une belle découverte.'};
  },
  [FRENCH]: ({index, next, first}) => {
    const opens = first.artistId === PNL && index > 0;
    const julNext = next?.artistId === JUL;
    if (!opens && !julNext) return null;
    const tail = opens && julNext ? 'Dans ton voyage, PNL ouvre la route, et Jul arrive juste après lui.'
      : julNext ? 'Dans ton voyage, Jul arrive juste après lui.' : 'Dans ton voyage, PNL ouvre la route.';
    return {tail, spoken: `French The Kid est un rappeur britannique qui a découvert PNL et Jul en vivant dans le sud-ouest de la France. ${tail}`};
  },
};

/** Les fiches personnalisées pour ce trajet : seulement celles dont l'artiste y figure et dont la phrase tient debout. */
export function tailorFiches(trip: Trip | null | undefined, prepared: Record<string, Fiche> = PREPARED): Record<string, Fiche> {
  const tracks = Array.isArray(trip?.tracks) ? trip!.tracks!.filter(t => t && typeof t === 'object') : [];
  const out: Record<string, Fiche> = {};
  if (tracks.length < 2) return out;
  const arrival = String((trip?.stops ?? []).find(s => s?.role === 'to')?.label ?? tracks.at(-1)?.stop ?? '').trim();
  const hasStop = (name: RegExp) => tracks.some(t => name.test(String(t.stop ?? '')));
  for (const [artistId, tailor] of Object.entries(TAILORS)) {
    const base = prepared[artistId];
    const index = tracks.findIndex(t => String(t.artistId) === artistId);
    if (!base || index < 0) continue;
    const made = tailor({track: tracks[index], index, total: tracks.length, prev: tracks[index - 1] ?? null, next: tracks[index + 1] ?? null, first: tracks[0], arrival, hasStop, near: id => tracks.some(t => t.artistId === id)});
    if (!made) continue;
    // Sans raison écrite dans le trajet, la page n'aurait aucun moyen de savoir qu'elle ouvre la fiche depuis ce voyage.
    const why = typeof tracks[index].why === 'string' ? tracks[index].why!.trim() : '';
    if (!why) continue;
    out[artistId] = {...base, voyage: {why, bio20s: `${base.bio20s} ${made.tail}`, spoken: made.spoken}};
  }
  return out;
}

// Le mix vu du navigateur, partagé par la salle (room.js) et la soirée scénarisée (soiree.js).
// Les ponts : trackMix par paire de voisins, demandé avec la session Deezer pour les paires que le serveur n'a pas
// encore en cache. Sans session, le serveur rejoue son cache, ou repasse à la carte et aux similaires.

export const MIX_TIMEOUT = 5000; // trackMix ne doit pas retarder le mix plus de 5 s

/** trackMix demandé par le navigateur (session Deezer de la page) : player.js n'est chargé que si l'on s'en sert. */
async function browserMixes(pairs) {
  const {deezerMixes} = await import('/room/player.js');
  return deezerMixes(pairs);
}

/**
 * @param {{waitFor?: () => Promise<unknown>, timeoutMs?: number, browserMix?: () => boolean}} [options]
 *   waitFor : ce qu'il faut attendre avant de demander les paires (la session Deezer, sans quoi trackMix serait sauté).
 *   browserMix : faut-il demander trackMix depuis le navigateur pour les paires sans cache (oui par défaut) ;
 *   non quand le serveur a reçu le jeton de l'équipe et appelle trackMix lui-même.
 */
export function createMixClient({waitFor = async () => {}, timeoutMs = MIX_TIMEOUT, browserMix = () => true} = {}) {
  let version = 0;
  let controller = null;

  /** Annule le mix en cours : son résultat sera ignoré. */
  function cancel() {
    version += 1;
    controller?.abort();
    controller = null;
  }

  /**
   * Lance un mix. Renvoie la réponse du serveur ({playlist, summary, route, source, tuning}), ou null si un mix plus
   * récent est parti entre-temps (compteur de version). Lève une Error au message affichable si ce mix-ci échoue.
   * `words` (mots des puces) et `removed` (titres retirés par la salle) partent avec la demande de mix (maquette 6).
   * @param {{members: object[], seeds: {trackId: number, memberId: string}[], words?: {word: string, memberId: string}[], removed?: number[]}} room
   */
  async function run({members, seeds, words = [], removed = []}) {
    cancel();
    const mine = version;
    const ctrl = new AbortController();
    controller = ctrl;
    const stale = () => mine !== version;
    const post = (path, body) => fetch(path, {method: 'POST', signal: ctrl.signal, credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    try {
      await waitFor();
      if (stale()) return null;
      const pairs = await post('/room/api/pairs', {members, seeds}).then((r) => r.json()).then((d) => (Array.isArray(d.pairs) ? d.pairs : [])).catch(() => []);
      if (stale()) return null;
      const wanted = browserMix() ? pairs.filter((p) => !p.cached) : [];
      const deezerMix = wanted.length
        ? await Promise.race([browserMixes(wanted).catch(() => []), new Promise((resolve) => setTimeout(() => resolve([]), timeoutMs))])
        : [];
      if (stale()) return null;
      const tuning = {...(words.length ? {words} : {}), ...(removed.length ? {removed} : {})};
      const response = await post('/room/api/mix', {members, seeds, deezerMix, ...tuning});
      const data = await response.json().catch(() => ({}));
      if (stale()) return null; // une demande plus récente est partie
      if (!response.ok || !Array.isArray(data.playlist)) throw new Error(typeof data.error === 'string' ? data.error : 'Le mix n’a pas abouti.');
      return data;
    } catch (error) {
      if (stale() || error?.name === 'AbortError') return null;
      throw error instanceof Error ? error : new Error('Le mix n’a pas abouti.');
    } finally {
      if (controller === ctrl) controller = null;
    }
  }

  return {run, cancel, isCurrent: (v) => v === version, get version() { return version; }};
}

/** Puce de secours tant que GET /room/api/words ne répond pas (le serveur de l'alchimie peut manquer). */
export const FALLBACK_WORDS = [{id: 'cuivres', label: 'Cuivres'}];

/** Les mots proposés en puces : la liste du serveur dès qu'elle répond, sinon la puce de secours. */
export async function loadWords() {
  try {
    const response = await fetch('/room/api/words', {credentials: 'same-origin'});
    if (!response.ok) return FALLBACK_WORDS;
    const data = await response.json();
    const words = (Array.isArray(data?.words) ? data.words : [])
      .filter((w) => w && typeof w.id === 'string' && w.id && typeof w.label === 'string' && w.label);
    return words.length ? words : FALLBACK_WORDS;
  } catch { return FALLBACK_WORDS; }
}

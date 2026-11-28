// Lecture de l'API GraphQL de Deezer pour la carte, par le relais du serveur (/api/pipe), seulement si la session
// du navigateur est connectée. Sans connexion : aucune requête GraphQL, aucune erreur, la carte reste sur ses données.
// Lecture seule : ce module n'envoie que les trois requêtes ci-dessous, jamais de mutation.
// Formes vérifiées par introspection de https://pipe.deezer.com/api (28 nov.) ; les ids GraphQL sont des chaînes.

export const MINE_QUERY = 'query MapMine { me { userFavorites { artists(first: 100) { edges { node { id name } } } } charts { artists(first: 50) { edges { node { id name } } } } } }';
export const ARTIST_MIX_QUERY = 'query MapArtistMix($ids: [String!]!, $limit: Int!) { artistMix(artistIds: $ids, limit: $limit) { tracks { track { id contributors(first: 3) { edges { node { ... on Artist { id } } } } } } } }';
export const TRACK_MIX_QUERY = 'query MapTrackMix($ids: [String!]!, $limit: Int!) { trackMix(trackIds: $ids, limit: $limit, startWithInputTrack: false) { tracks { track { id contributors(first: 3) { edges { node { ... on Artist { id } } } } } } } }';
const ALLOWED = new Set([MINE_QUERY, ARTIST_MIX_QUERY, TRACK_MIX_QUERY]);

const toId = (v) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : null; };
const edgesOf = (conn) => (Array.isArray(conn?.edges) ? conn.edges : []);

/**
 * Artistes du compte : coups de cœur d'abord, puis les plus écoutés (me.charts) s'il y en a. Ids numériques, sans doublon.
 * @param {any} data champ data de la réponse à MINE_QUERY
 * @returns {{ favorites: number[], charts: number[], all: number[] }}
 */
export function artistsFromMine(data) {
  const me = data?.me;
  const favorites = edgesOf(me?.userFavorites?.artists).map((e) => toId(e?.node?.id)).filter(Boolean);
  const charts = edgesOf(me?.charts?.artists).map((e) => toId(e?.node?.id)).filter(Boolean);
  return { favorites, charts, all: [...new Set([...favorites, ...charts])] };
}

/**
 * Artistes d'un mix (artistMix ou trackMix), dans l'ordre du mix, sans doublon.
 * @param {any} data champ data de la réponse à ARTIST_MIX_QUERY ou TRACK_MIX_QUERY
 */
export function artistsFromMix(data) {
  const tracks = data?.artistMix?.tracks || data?.trackMix?.tracks || [];
  const out = [];
  for (const t of Array.isArray(tracks) ? tracks : []) for (const e of edgesOf(t?.track?.contributors)) {
    const id = toId(e?.node?.id);
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * Client de la carte. fetchImpl injectable pour les tests.
 * @param {{ fetch?: typeof fetch, mixLimit?: number }} [o]
 */
export function createDeezer(o = {}) {
  const doFetch = o.fetch || ((...a) => globalThis.fetch(...a));
  const mixLimit = o.mixLimit ?? 30;
  let session = null; // Promise<{ authenticated, csrf } | null>
  const mixes = new Map(); // artistId → Promise<number[]>

  /** Session du navigateur ; null si le serveur ne répond pas (pas de bruit dans la console). */
  function getSession() {
    session ||= doFetch('/api/session', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d && typeof d === 'object' ? { authenticated: d.authenticated === true, csrf: String(d.csrf || '') } : null))
      .catch(() => null);
    return session;
  }
  async function connected() { return Boolean((await getSession())?.authenticated); }

  async function gql(query, variables = {}) {
    if (!ALLOWED.has(query)) throw new Error('requête non prévue');
    const s = await getSession();
    if (!s?.authenticated) throw new Error('non connecté');
    const r = await doFetch('/api/pipe', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf },
      body: JSON.stringify({ query, variables }),
    });
    const body = await r.json().catch(() => null);
    if (!r.ok || !body?.data) throw new Error(`GraphQL ${r.status}${body?.errors?.[0]?.message ? ' : ' + body.errors[0].message : ''}`);
    return body.data;
  }

  /** Artistes du compte connecté, ou null sans connexion. */
  async function mine() {
    if (!(await connected())) return null;
    return artistsFromMine(await gql(MINE_QUERY));
  }

  /**
   * Artistes d'un mix Deezer autour d'un artiste (artistMix, sinon trackMix de son titre phare). [] sans connexion.
   * Gardé en mémoire par artiste.
   */
  function mix(artistId, trackId) {
    const key = String(artistId);
    if (mixes.has(key)) return mixes.get(key);
    const p = (async () => {
      if (!(await connected())) return [];
      let ids = [];
      try { ids = artistsFromMix(await gql(ARTIST_MIX_QUERY, { ids: [key], limit: mixLimit })); }
      catch (e) { console.warn('carte : artistMix indisponible, essai par trackMix', e); }
      if (!ids.length && trackId) {
        try { ids = artistsFromMix(await gql(TRACK_MIX_QUERY, { ids: [String(trackId)], limit: mixLimit })); }
        catch (e) { console.warn('carte : trackMix indisponible', e); }
      }
      return ids.filter((id) => id !== Number(artistId));
    })();
    mixes.set(key, p);
    p.then((ids) => { if (!ids.length) mixes.delete(key); }); // un mix vide (ou en échec) sera redemandé plus tard
    return p;
  }

  return { connected, mine, mix, cachedMix: (artistId) => mixes.get(String(artistId)) };
}

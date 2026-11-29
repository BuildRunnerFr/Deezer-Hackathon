// Paroles complètes chez Deezer : l'API GraphQL du kit les donne à la personne connectée (champ Track.lyrics), par le
// relais /api/pipe avec la session du navigateur, comme le lot carte. Quand le chant n'a pas été reconnu avec
// certitude, le serveur dit quels titres vérifier ; on lit leurs paroles et il les compare. Sans connexion, ou si Deezer
// ne répond pas, la réponse reste telle quelle.
export const BATCH = 10;

export function lyricsQuery(ids) {
  const names = ids.map((_, i) => `t${i}`);
  return {
    query: `query HumLyrics(${names.map((n) => `$${n}: String!`).join(', ')}) { ${names.map((n) => `${n}: track(trackId: $${n}) { id lyrics { text } }`).join(' ')} }`,
    variables: Object.fromEntries(names.map((n, i) => [n, String(ids[i])])),
  };
}
export function readLyrics(data, ids) {
  return ids.map((id, i) => ({ trackId: Number(id), text: String(data?.[`t${i}`]?.lyrics?.text || '') })).filter((x) => x.text.length > 20);
}

async function session(doFetch) {
  const s = await doFetch('/api/session', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null);
  return s?.authenticated ? s : null;
}
const post = (doFetch, url, body, csrf) => doFetch(url, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify(body) });

export async function fetchLyrics(ids, csrf, doFetch = fetch) {
  const groups = [];
  for (let i = 0; i < ids.length; i += BATCH) groups.push(ids.slice(i, i + BATCH));
  const out = await Promise.all(groups.map(async (group) => {
    try {
      const body = await (await post(doFetch, '/api/pipe', lyricsQuery(group), csrf)).json();
      return readLyrics(body?.data, group); // un titre sans paroles rend une erreur partielle : les autres restent
    } catch { return []; }
  }));
  return out.flat();
}

/** Réponse de /api/hum avec `check` → la même, ou celle dont les paroles complètes désignent le titre. `limitMs` au plus. */
export async function checkFullLyrics(reply, { doFetch = fetch, limitMs = 5000 } = {}) {
  if (!reply?.check?.ids?.length || !reply.check.lyrics) return reply;
  const work = (async () => {
    const s = await session(doFetch);
    if (!s) return reply;
    const texts = await fetchLyrics(reply.check.ids, s.csrf, doFetch);
    if (!texts.length) return reply;
    const better = await (await post(doFetch, '/api/hum/lyrics', { lyrics: reply.check.lyrics, candidates: reply.candidates, texts }, s.csrf)).json();
    return better?.matched ? better : reply;
  })().catch(() => reply);
  let timer;
  return Promise.race([work, new Promise((r) => { timer = setTimeout(() => r(reply), limitMs); })]).finally(() => clearTimeout(timer));
}

/** En tâche de fond : les paroles des titres de la démo, une seule fois, par paquets de 10 espacés de 3 s. */
export async function enrichLyrics({ doFetch = fetch, pauseMs = 3000 } = {}) {
  const s = await session(doFetch);
  if (!s) return 0;
  const { ids = [] } = await doFetch('/api/hum/lyrics/wanted', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => ({}));
  let saved = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const texts = await fetchLyrics(ids.slice(i, i + BATCH), s.csrf, doFetch);
    if (texts.length) { await post(doFetch, '/api/hum/lyrics', { texts }, s.csrf).catch(() => {}); saved += texts.length; }
    await new Promise((r) => setTimeout(r, pauseMs));
  }
  return saved;
}

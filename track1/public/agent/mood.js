// L'humeur dans le voyage (lot trajet, couture avec le lot humeur #28) : une phrase qui parle d'humeur part à
// POST /api/mood/plan ; sa réponse devient un plan de voyage (mêmes champs que /plan/api/plan pour la page).
// Sans réponse utile (503 mood_unavailable, erreur, plus de 4,5 s), on rend null et la page fait le voyage normal.
// Aucun accès au DOM : le module se teste sous Node.

export const MOOD_TIMEOUT_MS = 4500;

// La réponse de la route : {text, arc: {label, points}, tracks: [{id, title, artist, album, preview, duration,
// mood: {v, a}, target: {v, a}, at}], duration_s}. artist peut être un nom ou {name}.
export async function askMood(text, { fetch: fetchImpl, timeoutMs = MOOD_TIMEOUT_MS, seeds } = {}) {
  const fetchFn = fetchImpl ?? globalThis.fetch?.bind(globalThis);
  if (!fetchFn || !String(text ?? '').trim()) return null;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  const late = new Promise((r) => { timer = setTimeout(() => { ctrl?.abort(); r(null); }, timeoutMs); });
  const ask = (async () => {
    try {
      const res = await fetchFn('/api/mood/plan', {
        method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: String(text).slice(0, 300), ...(seeds?.length ? { seeds } : {}) }), signal: ctrl?.signal,
      });
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([ask, late]);
  } finally {
    clearTimeout(timer);
  }
}

const note = (x) => (Number.isFinite(Number(x)) ? Math.max(0, Math.min(1, Number(x))) : null);

// La réponse devient un plan : titres au format du planificateur (l'artiste de la carte vient plus tard, de la
// fiche du titre), titre de la playlist = l'arc d'humeur (« triste → motivé »). null si rien d'exploitable.
export function toPlan(body) {
  const raw = Array.isArray(body?.tracks) ? body.tracks : [];
  const tracks = raw.flatMap((t) => {
    const id = Number(t?.id);
    if (!Number.isSafeInteger(id) || id <= 0) return [];
    const v = note(t?.mood?.v), a = note(t?.mood?.a);
    const artist = typeof t.artist === 'string' ? t.artist : String(t.artist?.name ?? '');
    return [{ id, title: String(t.title ?? ''), artist, artistId: Number(t.artistId ?? t.artist?.id) || null, why: '', ...(v != null && a != null ? { mood: { v, a } } : {}) }];
  });
  if (tracks.length < 2) return null;
  const label = String(body?.arc?.label ?? '').trim();
  return { tracks, title: label || 'Mon voyage', stops: [], mood: true, minutes: Math.round((Number(body?.duration_s) || 0) / 60) || undefined };
}

// La petite courbe de l'aperçu : énergie (arousal) et humeur (valence) titre après titre, en chemins SVG dans un
// cadre width × height. null si moins de deux titres portent ces notes (le bouton reste alors caché).
export function energyCurve(tracks, { width = 300, height = 64, pad = 4 } = {}) {
  const pts = (tracks ?? []).map((t, i) => ({ i, v: note(t?.mood?.v), a: note(t?.mood?.a) })).filter((p) => p.v != null && p.a != null);
  if (pts.length < 2) return null;
  const last = Math.max(1, (tracks.length || 1) - 1);
  const x = (i) => pad + (i / last) * (width - 2 * pad);
  const y = (n) => pad + (1 - n) * (height - 2 * pad);
  const path = (key) => pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)} ${y(p[key]).toFixed(1)}`).join(' ');
  return { energy: path('a'), valence: path('v'), width, height };
}

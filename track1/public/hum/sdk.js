// Lecteur COMPLET du fredonnement : le SDK Deezer (@deezer/sdk-player), branché comme le kit (public/app.js),
// sans toucher au kit : mêmes routes du serveur (/api/session, /api/token, /api/pipe, /api/media, /sdk-player.js).
//
//   const st = await fullPlayerStatus();        // { player | null, reason, csrf, configured }
//   if (st.player) await st.player.play(trackId, startMs);   // titre entier, saut au passage fredonné si possible
//
// Conditions : session OAuth active (connexion par POST /login du kit), SDK installé (npm run sdk:install),
// DEEZER_APP_ID renseigné, compte sans droits limités (Premium). Sinon `player` vaut null et `reason` dit pourquoi.
//
// ⚠ L'API de saut du Player n'a pas pu être vérifiée (doc du hackathon derrière mot de passe, paquet pas encore installé) :
// pickSeek() essaie seek / seekTo / setPosition / setCurrentTime, et toPlayerUnits() choisit secondes ou millisecondes
// d'après la durée renvoyée par le SDK. À confirmer avec les types de @deezer/sdk-player une fois installé.

const SEEK_METHODS = ['seek', 'seekTo', 'setPosition', 'setCurrentTime'];

/** Première méthode de saut présente sur le Player, ou null. */
export function pickSeek(player) {
  for (const name of SEEK_METHODS) if (player && typeof player[name] === 'function') return name;
  return null;
}

/** startMs → unité du Player. Une durée au-delà d'une heure ne peut être que des millisecondes. */
export function toPlayerUnits(ms, duration) {
  return Number(duration) > 3600 ? ms : ms / 1000;
}

/**
 * Lance `trackId` sur un Player déjà initialisé et saute à `startMs` dès que la lecture a démarré.
 * Renvoie { jumped } : true si le saut a été fait. Séparé de l'init pour être testé avec un faux Player.
 */
export async function playFull(player, trackId, startMs, { waitMs = 6000, G = globalThis } = {}) {
  const id = String(trackId);
  player.queueList.setQueue([G.Playable.withDefault(new G.PlayableIdentifier(G.PlayableType.TRACK, id), new G.StreamContext(id, G.PlayableType.TRACK.name), G.ListenType.MOD)]);
  await player.play();
  const seek = startMs > 0 ? pickSeek(player) : null;
  if (!seek) return { jumped: false };
  const duration = await new Promise((resolve) => { // la durée arrive avec la première progression
    let done = false;
    const finish = (d) => { if (!done) { done = true; resolve(d); } };
    try { player.subscribeOnPlaybackProgress?.(({ duration: d }) => { if (d) finish(d); }); } catch {}
    setTimeout(() => finish(0), waitMs);
  });
  if (duration && toPlayerUnits(startMs, duration) >= duration) return { jumped: false }; // passage hors du titre
  await player[seek](toPlayerUnits(startMs, duration || 1e9)); // sans durée connue : secondes, l'unité la plus courante
  return { jumped: true };
}

let session = null, statusPromise = null, instance = null, relayInstalled = false, current = null;

async function getSession() {
  const r = await (window.__humOriginalFetch || fetch)('/api/session', { credentials: 'same-origin' });
  if (!r.ok) throw new Error('session');
  return (session = await r.json());
}

async function post(path, payload = {}) {
  const r = await window.__humOriginalFetch(path, { method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf }, body: JSON.stringify(payload) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'request_failed');
  return data;
}
async function gql(query, variables = {}) {
  const result = await post('/api/pipe', { query, variables });
  if (result.errors?.length || !result.data) throw new Error('graphql_failed');
  return result.data;
}

// Le SDK publié appelle une URL Pipe fixe et le CDN des médias : relais du serveur, comme dans le kit.
function installRelay() {
  if (relayInstalled) return;
  relayInstalled = true;
  const original = window.__humOriginalFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === 'https://pipe.deezer.com/api') {
      const body = init?.body ?? (input instanceof Request ? await input.clone().text() : '{}');
      const parsed = JSON.parse(body);
      return original('/api/pipe', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf }, body: JSON.stringify({ query: parsed.query, variables: parsed.variables || {} }) });
    }
    if (url.startsWith('https://cdnt-stream.dzcdn.net/media/')) {
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : {}));
      return original('/api/media', { method: 'POST', credentials: 'same-origin', signal: init?.signal || (input instanceof Request ? input.signal : undefined),
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf }, body: JSON.stringify({ url, range: headers.get('Range') || '' }) });
    }
    return original(input, init);
  };
}

function loadSdkScript() {
  if (window.DeezerPlayer) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = '/sdk-player.js';
    s.onload = resolve; s.onerror = () => reject(new Error('sdk_missing'));
    document.head.append(s);
  });
}

async function initPlayer() {
  installRelay();
  await loadSdkScript();
  const perm = await gql('query Access { permissions { access { hasLimitedPermissions } } }');
  if (perm.permissions?.access?.hasLimitedPermissions !== false) throw new Error('premium');
  const p = new window.DeezerPlayer();
  let playing = false;
  p.subscribeOnPlaybackStateChanged?.((state) => { playing = String(state.playerState) === 'Playing'; });
  await p.init({
    app: { id: session.appId, name: 'Fredonner', version: '1.0.0' }, debug: false,
    userProvider: async () => {
      const d = await gql('query PlayerUser { me { user { id } } tokens { mediaServiceLicenseToken { token expirationDate } liveToken { token expirationDate } recToken { token expirationDate } } }');
      return { id: d.me.user.id, licenseToken: d.tokens.mediaServiceLicenseToken, liveToken: d.tokens.liveToken, authToken: d.tokens.recToken };
    },
    getToken: async () => (await post('/api/token')).access_token,
    trackMediaRequestProvider: async (trackId) => {
      const d = await gql('query TrackMedia($trackId: String!) { track(trackId: $trackId) { media { id gain version token { payload expiresAt } } } }', { trackId });
      const media = d.track?.media;
      if (!media?.token?.payload) throw new Error('playback_failed');
      return { externalUrl: '', gain: media.gain || undefined, mediaId: media.id, mediaVersion: media.version || '0',
        trackToken: { expirationDateSec: new Date(media.token.expiresAt).getTime(), value: media.token.payload } };
    },
    adsMediaProvider: { fetchAds: async () => { throw new Error('playback_failed'); } },
    adsMediaRenderer: { playAds: () => { p.pause(); } },
    defaultAudioQuality: window.DeezerAudioQualities.MP3_128,
  });
  return {
    async play(trackId, startMs) { current = this; return playFull(p, trackId, startMs); },
    pause() { try { p.pause(); } catch {} },
    resume() { try { p.play(); } catch {} },
    toggle() { if (playing) this.pause(); else this.resume(); },
    get paused() { return !playing; },
    setVolume(v) { try { p.setVolume(v); } catch {} },
  };
}

/** État du lecteur complet (mis en cache) : { player | null, reason, csrf, configured }. Ne lève jamais. */
export function fullPlayerStatus() {
  statusPromise ??= (async () => {
    try {
      const s = await getSession();
      const base = { csrf: s.csrf, configured: Boolean(s.configured) };
      if (!s.authenticated) return { ...base, player: null, reason: 'login' };
      if (!s.sdkAvailable) return { ...base, player: null, reason: 'sdk' };
      if (!s.appId) return { ...base, player: null, reason: 'app_id' };
      try { instance ??= await initPlayer(); return { ...base, player: instance, reason: 'ok' }; }
      catch (e) { return { ...base, player: null, reason: e.message === 'premium' ? 'premium' : 'sdk_error' }; }
    } catch { return { player: null, reason: 'no_server', csrf: '', configured: false }; }
  })();
  return statusPromise;
}

/** Met le lecteur complet en pause s'il joue (micro ouvert, « Pas ça »…). */
export function pauseFull() { current?.pause(); }
/** Baisse ou remonte le lecteur complet pendant la voix. */
export function duckFull(on) { current?.setVolume(on ? 0.25 : 1); }

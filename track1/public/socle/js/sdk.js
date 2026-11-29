// Lecteur complet du SDK Deezer (compte Premium connecté par l'OAuth du kit), sur le modèle de public/app.js.
// Le SDK (DeezerPlayer, fichier /sdk-player.js servi par le kit) joue les titres en entier ; player.js garde
// la file d'attente et ne lui confie qu'un titre à la fois. Sans connexion, sans SDK ou sans Premium : extraits de 30 s.

const originalFetch = window.fetch.bind(window);
let session = null;

const REASONS = {
  offline: 'Session Deezer indisponible',
  login: 'Connecte-toi à Deezer pour les morceaux complets',
  noSdk: 'Lecteur Deezer non installé (npm run sdk:install)',
  noApp: 'DEEZER_APP_ID manquant dans .env',
  premium: 'Lecture complète refusée (Premium ?)',
};

async function post(path, payload = {}) {
  const response = await originalFetch(path, { method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf }, body: JSON.stringify(payload) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'request_failed');
  return data;
}
async function gql(query, variables = {}) {
  const result = await post('/api/pipe', { query, variables });
  if (result.errors?.length || !result.data) throw new Error('graphql_failed');
  return result.data;
}

// Le SDK appelle une adresse Pipe fixe et des MP3 signés : on les relaie par le serveur local du kit, rien d'autre.
let relayed = false;
function relayFetch() {
  if (relayed) return;
  relayed = true;
  const previous = window.fetch;
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (session && url === 'https://pipe.deezer.com/api') {
      const body = init?.body ?? (input instanceof Request ? await input.clone().text() : '{}');
      const parsed = JSON.parse(body);
      return originalFetch('/api/pipe', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf },
        body: JSON.stringify({ query: parsed.query, variables: parsed.variables || {} }) });
    }
    if (session && url.startsWith('https://cdnt-stream.dzcdn.net/media/')) {
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : {}));
      return originalFetch('/api/media', { method: 'POST', credentials: 'same-origin',
        signal: init?.signal || (input instanceof Request ? input.signal : undefined),
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf },
        body: JSON.stringify({ url, range: headers.get('Range') || '' }) });
    }
    return previous(input, init);
  };
}

// Les morceaux complets sont en option : la démo joue les extraits de 30 s, même connecté (décision du 29 nov.,
// la lecture complète n'est pas fiable). `?complet=1` dans l'adresse l'active pour ce navigateur, `?complet=0` la retire.
const EXTRAITS = 'Extraits de 30 s';
export function fullWanted(href = location.href, store = safeStore()) {
  const m = /[?&]complet=([01])\b/.exec(href);
  if (m) { try { m[1] === '1' ? store?.setItem('dz.complet', '1') : store?.removeItem('dz.complet'); } catch { /* stockage refusé */ } return m[1] === '1'; }
  try { return store?.getItem('dz.complet') === '1'; } catch { return false; }
}
function safeStore() { try { return globalThis.localStorage; } catch { return null; } }

/** État de la session : { full, connected, canLogin, reason }. `full` = le SDK peut jouer les morceaux complets. */
let status = { full: false, connected: false, canLogin: false, reason: REASONS.offline };
export const getStatus = () => status;
export const csrf = () => session?.csrf || '';

let booting = null;
export function boot() {
  booting ||= (async () => {
    try {
      const response = await originalFetch('/api/session', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('session');
      session = await response.json();
    } catch { session = null; }
    const s = session;
    const reason = !s ? REASONS.offline : !s.authenticated ? REASONS.login : !fullWanted() ? EXTRAITS : !s.sdkAvailable ? REASONS.noSdk : !s.appId ? REASONS.noApp : '';
    status = { full: !reason, connected: !!s?.authenticated, canLogin: !!s?.configured && !s?.authenticated, reason };
    if (status.full) relayFetch();
    return status;
  })();
  return booting;
}

/** Plus de lecture complète pour cette page (titre refusé, Premium absent) : on reste sur les extraits. */
export function disable(reason = REASONS.premium) {
  status = { ...status, full: false, reason };
  return status;
}

let sdkLoading = null;
function loadScript() {
  sdkLoading ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/sdk-player.js';
    script.onload = resolve;
    script.onerror = () => { sdkLoading = null; reject(new Error('sdk_missing')); };
    document.head.append(script);
  });
  return sdkLoading;
}

let instance = null, creating = null;
/**
 * Le DeezerPlayer, créé une seule fois. `hooks` : { onState(playerState), onProgress({position, duration}), onError(error) }.
 * Rejette si le SDK ou le compte ne permet pas la lecture complète.
 */
export async function ensure(hooks) {
  if (instance) return instance;
  creating ||= (async () => {
    const st = await boot();
    if (!st.full) throw new Error('sdk_unavailable');
    await loadScript();
    const permissions = await gql('query Access { permissions { access { hasLimitedPermissions } } }');
    if (permissions.permissions?.access?.hasLimitedPermissions !== false) throw new Error('playback_failed');
    const p = new DeezerPlayer();
    p.subscribeOnPlaybackStateChanged((state) => hooks.onState(String(state?.playerState || '')));
    p.subscribeOnPlaybackProgress((progress) => hooks.onProgress(progress || {}));
    p.subscribeOnPlayerError((error) => hooks.onError(error));
    await p.init({
      app: { id: session.appId, name: 'Réplique Deezer', version: '1.0.0' }, debug: false,
      userProvider: async () => {
        const data = await gql('query PlayerUser { me { user { id } } tokens { mediaServiceLicenseToken { token expirationDate } liveToken { token expirationDate } recToken { token expirationDate } } }');
        return { id: data.me.user.id, licenseToken: data.tokens.mediaServiceLicenseToken, liveToken: data.tokens.liveToken, authToken: data.tokens.recToken };
      },
      getToken: async () => (await post('/api/token')).access_token,
      trackMediaRequestProvider: async (trackId) => {
        const data = await gql('query TrackMedia($trackId: String!) { track(trackId: $trackId) { media { id gain version token { payload expiresAt } } } }', { trackId });
        const media = data.track?.media;
        if (!media?.token?.payload) throw new Error('playback_failed');
        return { externalUrl: '', gain: media.gain || undefined, mediaId: media.id, mediaVersion: media.version || '0',
          trackToken: { expirationDateSec: new Date(media.token.expiresAt).getTime(), value: media.token.payload } };
      },
      adsMediaProvider: { fetchAds: async () => { throw new Error('playback_failed'); } },
      adsMediaRenderer: { playAds: () => { p.pause(); hooks.onError(new Error('ads')); } },
      defaultAudioQuality: DeezerAudioQualities.MP3_128,
    });
    instance = p;
    return p;
  })();
  try { return await creating; } catch (error) { creating = null; throw error; }
}

/** Un titre Deezer pour la file du SDK (l'API attend l'identifiant en chaîne). */
export function playable(id) {
  const s = String(id);
  return Playable.withDefault(new PlayableIdentifier(PlayableType.TRACK, s), new StreamContext(s, PlayableType.TRACK.name), ListenType.MOD);
}

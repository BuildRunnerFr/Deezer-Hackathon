// Lecteur de la salle : toute la playlist en titres complets avec le SDK Deezer (modèle : public/app.js),
// ou, sans SDK, sans connexion ou sans Premium, les extraits de 30 s dans une seule balise <audio> (plan B).

const originalFetch = window.fetch.bind(window);
let session = null;

const MESSAGES = {
  sdk: 'Titres complets avec ton compte Deezer',
  previewLogin: 'Extraits de 30 s : connecte-toi pour les titres complets',
  previewNoSdk: 'Extraits de 30 s : lecteur Deezer indisponible',
  previewNoApp: 'Extraits de 30 s : lecteur Deezer indisponible',
  previewFailed: 'Extraits de 30 s : lecture complète refusée (Premium ?)',
  previewOffline: 'Extraits de 30 s : session Deezer indisponible',
};

async function post(path, payload = {}) {
  const response = await originalFetch(path, {method: 'POST', credentials: 'same-origin',
    headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: JSON.stringify(payload)});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'request_failed');
  return data;
}
async function gql(query, variables = {}) {
  const result = await post('/api/pipe', {query, variables});
  if (result.errors?.length || !result.data) throw new Error('graphql_failed');
  return result.data;
}

// Le SDK appelle une adresse Pipe fixe et des MP3 signés : on les relaie par le serveur local, rien d'autre.
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (session && url === 'https://pipe.deezer.com/api') {
    const body = init?.body ?? (input instanceof Request ? await input.clone().text() : '{}');
    const parsed = JSON.parse(body);
    return originalFetch('/api/pipe', {method: 'POST', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: JSON.stringify({query: parsed.query, variables: parsed.variables || {}})});
  }
  if (session && url.startsWith('https://cdnt-stream.dzcdn.net/media/')) {
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : {}));
    return originalFetch('/api/media', {method: 'POST', credentials: 'same-origin',
      signal: init?.signal || (input instanceof Request ? input.signal : undefined),
      headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf},
      body: JSON.stringify({url, range: headers.get('Range') || ''})});
  }
  return originalFetch(input, init);
};

let sdkLoading = null;
function loadSdk() {
  sdkLoading ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/sdk-player.js';
    script.onload = resolve;
    script.onerror = () => { sdkLoading = null; reject(new Error('sdk_missing')); };
    document.head.append(script);
  });
  return sdkLoading;
}

// trackMix (GraphQL) par paire de membres : Deezer calcule un mix à partir des sons des deux, ce qui fait les ponts.
// Demande la session Deezer du navigateur. Sans connexion, renvoie une liste vide : le serveur rejoue son cache,
// ou repasse à la carte et aux similaires. `pairs` : [{key, seedIds}] venus de POST /room/api/pairs.
/** Charge la session Deezer de la page si personne ne l'a fait (la soirée du socle n'a pas de lecteur à elle). */
export async function ensureSession() {
  if (session) return session;
  try {
    const response = await originalFetch('/api/session', {credentials: 'same-origin'});
    if (response.ok) session = await response.json();
  } catch { session = null; }
  return session;
}

export async function deezerMixes(pairs, limit = 40) {
  if (!session?.authenticated || !pairs.length) return [];
  const one = async ({key, seedIds}) => {
    try {
      const data = await gql('query RoomPairMix($ids: [String!]!, $limit: Int!) { trackMix(trackIds: $ids, limit: $limit, startWithInputTrack: false) { tracks { track { id } } } }',
        {ids: seedIds.map(String), limit});
      const trackIds = (data.trackMix?.tracks || []).map((t) => Number(t?.track?.id)).filter((id) => Number.isSafeInteger(id) && id > 0);
      return trackIds.length ? {key, trackIds} : null;
    } catch (error) {
      console.warn('trackMix indisponible pour la paire', key, error);
      return null;
    }
  };
  return (await Promise.all(pairs.map(one))).filter(Boolean);
}

/**
 * @param {{audio: HTMLAudioElement, onTrack: (trackId: number|null) => void, onState: (playing: boolean) => void,
 *          onMode: (text: string, needsLogin: boolean) => void}} hooks
 */
export function createPlayer({audio, onTrack, onState, onMode}) {
  let tracks = []; // la playlist affichée (Track[])
  let queue = []; // ce que le lecteur a réellement en file (Track[])
  let currentId = null;
  let playing = false;
  let mode = 'preview'; // 'sdk' | 'preview'
  let sdkPlayer = null;
  let sdkPromise = null;
  let sdkBroken = false;
  let reason = MESSAGES.previewOffline;

  const setPlaying = (value) => { playing = value; onState(playing); };
  const setCurrent = (id) => { currentId = id; onTrack(id); };
  const announce = () => onMode(mode === 'sdk' ? MESSAGES.sdk : reason, !session?.authenticated && Boolean(session?.configured));

  async function loadSession() {
    try {
      const response = await originalFetch('/api/session', {credentials: 'same-origin'});
      if (!response.ok) throw new Error('session');
      session = await response.json();
    } catch { session = null; }
    if (!session) reason = MESSAGES.previewOffline;
    else if (!session.authenticated) reason = MESSAGES.previewLogin;
    else if (!session.sdkAvailable) reason = MESSAGES.previewNoSdk;
    else if (!session.appId) reason = MESSAGES.previewNoApp;
    else mode = 'sdk';
    announce();
    return session;
  }

  function fallBack(message) {
    if (sdkPlayer) { try { sdkPlayer.pause(); } catch { /* lecteur déjà arrêté */ } }
    sdkBroken = true;
    mode = 'preview';
    reason = message;
    announce();
  }

  async function ensureSdk() {
    if (sdkPlayer) return sdkPlayer;
    sdkPromise ||= (async () => {
      await loadSdk();
      const permissions = await gql('query Access { permissions { access { hasLimitedPermissions } } }');
      if (permissions.permissions?.access?.hasLimitedPermissions !== false) throw new Error('playback_failed');
      const instance = new DeezerPlayer();
      instance.subscribeOnPlaybackStateChanged((state) => {
        const s = String(state.playerState || '');
        if (s === 'Playing') setPlaying(true);
        else if (s === 'Paused' || s === 'Ended' || s === 'Idle') setPlaying(false);
      });
      instance.subscribeOnCurrentMediaChanged(() => {
        const index = instance.queueList.getCurrentIndex();
        if (typeof index === 'number' && queue[index]) setCurrent(queue[index].id);
      });
      instance.subscribeOnPlayerError(() => {
        // Titre refusé ou droits manquants : on continue sur les extraits, au même endroit.
        const id = currentId;
        fallBack(MESSAGES.previewFailed);
        const index = tracks.findIndex((t) => t.id === id);
        if (index >= 0) playPreview(index);
      });
      await instance.init({
        app: {id: session.appId, name: 'La salle Deezer', version: '1.0.0'}, debug: false,
        userProvider: async () => {
          const data = await gql('query PlayerUser { me { user { id } } tokens { mediaServiceLicenseToken { token expirationDate } liveToken { token expirationDate } recToken { token expirationDate } } }');
          return {id: data.me.user.id, licenseToken: data.tokens.mediaServiceLicenseToken, liveToken: data.tokens.liveToken, authToken: data.tokens.recToken};
        },
        getToken: async () => (await post('/api/token')).access_token,
        trackMediaRequestProvider: async (trackId) => {
          const data = await gql('query TrackMedia($trackId: String!) { track(trackId: $trackId) { media { id gain version token { payload expiresAt } } } }', {trackId});
          const media = data.track?.media;
          if (!media?.token?.payload) throw new Error('playback_failed');
          return {externalUrl: '', gain: media.gain || undefined, mediaId: media.id, mediaVersion: media.version || '0',
            trackToken: {expirationDateSec: new Date(media.token.expiresAt).getTime(), value: media.token.payload}};
        },
        adsMediaProvider: {fetchAds: async () => { throw new Error('playback_failed'); }},
        adsMediaRenderer: {playAds: () => { instance.pause(); fallBack(MESSAGES.previewFailed); }},
        defaultAudioQuality: DeezerAudioQualities.MP3_128,
      });
      instance.setVolume(0.8);
      sdkPlayer = instance;
      return instance;
    })();
    try { return await sdkPromise; } catch (error) { sdkPromise = null; throw error; }
  }

  function playable(track) {
    const id = String(track.id); // l'API GraphQL attend l'identifiant en chaîne
    return Playable.withDefault(new PlayableIdentifier(PlayableType.TRACK, id), new StreamContext(id, PlayableType.TRACK.name), ListenType.MOD);
  }

  async function playSdk(index) {
    const instance = await ensureSdk();
    if (mode !== 'sdk') return playPreview(index);
    audio.pause();
    queue = tracks.slice();
    instance.queueList.setQueue(queue.map(playable));
    instance.goto(index, 0);
    instance.play();
    setCurrent(queue[index].id);
  }

  function playPreview(index, tries = 0) {
    const track = tracks[index];
    if (!track || tries >= tracks.length) { setPlaying(false); return; }
    if (!track.preview) return playPreview(index + 1, tries + 1);
    queue = tracks.slice();
    audio.src = track.preview;
    setCurrent(track.id);
    audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  }

  audio.addEventListener('ended', () => goNext());
  audio.addEventListener('pause', () => { if (mode === 'preview') setPlaying(false); });
  audio.addEventListener('playing', () => { if (mode === 'preview') setPlaying(true); });
  audio.addEventListener('error', () => {
    // Extrait expiré ou illisible : on passe au suivant.
    if (mode !== 'preview' || !audio.getAttribute('src')) return;
    const index = tracks.findIndex((t) => t.id === currentId);
    if (index >= 0 && index + 1 < tracks.length) playPreview(index + 1);
    else setPlaying(false);
  });

  async function playAt(index) {
    if (!tracks[index]) return;
    if (mode === 'sdk' && !sdkBroken) {
      try { await playSdk(index); return; } catch { fallBack(MESSAGES.previewFailed); }
    }
    playPreview(index);
  }

  function currentIndex() { return tracks.findIndex((t) => t.id === currentId); }

  return {
    loadSession,
    get session() { return session; },
    get mode() { return mode; },
    get playing() { return playing; },
    /** La playlist change : la lecture en cours continue, la file suit au prochain titre choisi. */
    setTracks(list) {
      tracks = Array.isArray(list) ? list.slice() : [];
      if (!tracks.length) {
        stop();
        setCurrent(null);
      } else onTrack(currentId);
    },
    playAt,
    toggle,
    next: goNext,
  };

  function stop() {
    audio.pause();
    if (sdkPlayer) { try { sdkPlayer.pause(); } catch { /* rien à arrêter */ } }
    setPlaying(false);
  }

  // La file du lecteur est-elle encore la playlist affichée ?
  function sameQueue() {
    return queue.length === tracks.length && queue.every((t, i) => t.id === tracks[i].id);
  }

  async function toggle() {
    if (playing) return stop();
    const index = currentIndex();
    if (index < 0) return playAt(0);
    if (mode === 'sdk' && sdkPlayer && sameQueue()) { sdkPlayer.play(); return; }
    if (mode === 'preview' && audio.getAttribute('src') && sameQueue()) { audio.play().catch(() => setPlaying(false)); return; }
    return playAt(index);
  }

  function goNext() {
    const index = currentIndex();
    if (index < 0) return playAt(0);
    const target = index + 1;
    if (target >= tracks.length) return stop(); // fin de la playlist
    if (mode === 'sdk' && sdkPlayer && sameQueue()) { sdkPlayer.next(); return; }
    return playAt(target);
  }
}

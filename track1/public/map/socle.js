// La galaxie dans la réplique de la web app Deezer (socle #10) : la page #/galaxie charge ce module.
//   #/galaxie                  la galaxie s'affiche directement
//   #/galaxie?reveal=<id>      étape 1 : carte noire, l'étoile du son se pose, puis la galaxie apparaît (&variant=A|B|C)
//   #/galaxie?essai=1          page d'essai : six boutons (apparitions et caméras du trajet) et « Recommencer »
//   #/galaxie?arrivee=1        rejoue l'arrivée du son trouvé (l'astéroïde, arrivee.js) sans refaire le parcours (&trajet=A|B|C,
//                              &zoom=12 zoom final, &plongee=1600 durée de la plongée en ms, &nom=droite|dessous|auto ; par défaut 12, 1600, auto :
//                              le nom se pose du côté où il ne cache pas de pochette voisine)
// Arrivée de l'agent (socle, js/agent.js) : il joue le son trouvé, envoie dz:agent-found, ouvre #/galaxie puis appelle
// map.flyTo(artistId). Si l'agent vient de trouver un son à l'ouverture (ou si dz:agent-found arrive page ouverte), la carte
// attend noire et ce flyTo devient la naissance de l'étoile (map.reveal) ; sans flyTo dans les 3 s, elle naît quand même.
// « Vient de trouver » ne lit pas dz.audio (avec le SDK Deezer, il reste en pause) : un dz:agent-found de moins de 8 s,
// la révélation du socle (.fx-reveal) encore à l'écran, ou, en mode extrait seulement, un extrait démarré il y a moins de 8 s.
// Le clic sur une étoile joue dans le vrai lecteur du bas (dz.play) ; tant qu'il joue, le survol se tait.
// Un son dont l'artiste n'est pas sur la carte y entre comme invité (map.addGuest) avant la naissance : près du premier de
// ses artistes similaires présent sur la carte, sinon parmi les artistes de son genre. La carte ne reste jamais noire :
// sans étoile (erreur, artiste introuvable), elle s'affiche telle quelle, et au plus tard WATCHDOG_MS après s'être cachée.
import { createMap } from './map.js';
import { arrive, fakeHandoff } from './arrivee.js';

/** Apparition par défaut tant que Nicolas n'a pas choisi sur la page d'essai : A, l'onde qui part de l'étoile. */
export const DEFAULT_VARIANT = 'A';
/** « Ma galaxie » (#/galaxie?moi=1) : la galaxie personnelle montrée, en attendant le choix de Nicolas (A, B, C ou D). */
export const MOI_KIND = 'A';
/** « Ma galaxie » : délai maximal avant d'afficher la carte, même si la constellation n'est pas prête (ms). */
export const HOLD_MS = 2500;
const ARRIVAL_WINDOW_S = 8; // un son trouvé il y a moins de 8 s à l'ouverture : c'est l'agent qui arrive
const FALLBACK_MS = 3000;
const GUEST_MS = 3000; // délai maximal de la recherche d'une place pour un artiste absent de la carte
const WATCHDOG_MS = 12000; // la carte cachée pour une naissance se montre quoi qu'il arrive au bout de ce délai

// genres Deezer (album.genres) → genres de la carte (map.json, genres)
const GENRES = {
  pop: 'Pop', 'rap/hip hop': 'Rap', rap: 'Rap', 'hip hop': 'Rap', rock: 'Rock', dance: 'Dance', electro: 'Electro',
  'r&b': 'R&B', 'soul & funk': 'Soul & Funk', soul: 'Soul & Funk', alternative: 'Alternative', metal: 'Metal', jazz: 'Jazz',
  blues: 'Blues', country: 'Country', folk: 'Folk', reggae: 'Reggae', classique: 'Classique', classical: 'Classique',
  'chanson francaise': 'Chanson française', 'variete francaise': 'Chanson française', 'musique africaine': 'Afro',
  'african music': 'Afro', afro: 'Afro', 'musique latine': 'Latino', 'latin music': 'Latino', latino: 'Latino',
  salsa: 'Latino', reggaeton: 'Latino', 'k-pop': 'K-pop', 'films/jeux video': 'Films', 'films/games': 'Films', ambient: 'Ambient',
};
const plain = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const mapGenre = (names) => names.map((x) => GENRES[plain(x)]).find(Boolean) || '';

/** Le son trouvé joue sur la galaxie : il continue s'il joue, reprend s'il est en pause, démarre si un autre titre est là. */
function keepPlaying(dz, track) {
  if (!track?.id || !dz) return;
  try {
    if (Number(dz.current?.()?.id) === Number(track.id)) { if (!dz.isPlaying?.()) dz.resume?.(); }
    else dz.play?.(track);
  } catch (e) { console.warn('carte : le son trouvé ne se lance pas', e); }
}

/** Pochette d'un titre, chargée par le relais /socle/img (qui applique les échanges de pochettes du socle), ou ''. */
function trackCoverSrc(track, album = null) {
  // le titre normalisé du socle n'a que album.md5 (ou coverUrl), celui de l'API a cover_big
  const a = track?.album || {}, md5 = a.md5 || a.md5_image || track?.md5_image || album?.md5_image;
  const src = md5 ? `https://cdn-images.dzcdn.net/images/cover/${md5}/500x500-000000-80-0-0.jpg` : a.cover_big || album?.cover_big || track?.coverUrl || '';
  return !src ? '' : src.startsWith('/') ? src : '/socle/img?u=' + encodeURIComponent(src);
}

/** Met l'artiste du son sur la carte s'il n'y est pas (invité). Résout true si l'artiste est sur la carte. */
async function placeGuest(map, dz, track) {
  const id = Number(track?.artist?.id);
  if (!id || !(await map.ready)) return false;
  if (map.has(id)) return true;
  const api = (path) => Promise.resolve().then(() => dz.data.api(path)).catch(() => null);
  const [rel, artist, album] = await Promise.all([
    api(`artist/${id}/related?limit=50`), api(`artist/${id}`), track.album?.id ? api(`album/${track.album.id}`) : null,
  ]);
  const near = (rel?.data || []).map((a) => Number(a.id)).filter((x) => map.has(x));
  const cover = trackCoverSrc(track, album);
  return map.addGuest({
    id, name: track.artist.name, title: track.title_short || track.title, trackId: track.id, fans: artist?.nb_fan, near,
    genre: mapGenre((album?.genres?.data || []).map((g) => g.name)),
    cover: cover || undefined,
  });
}

// L'agent envoie dz:agent-found juste avant d'ouvrir #/galaxie : une fois ce module chargé, on garde l'heure du dernier.
let lastFound = null;
window.addEventListener('dz:agent-found', (e) => { lastFound = { id: Number(e.detail?.track?.artist?.id) || null, at: performance.now(), track: e.detail?.track || null }; });

/** L'artiste du son que l'agent vient de trouver à l'ouverture de la galaxie, sinon null. */
function arrivingArtist(dz) {
  if (lastFound?.id && performance.now() - lastFound.at < ARRIVAL_WINDOW_S * 1000) return lastFound.id;
  const cur = Number(dz?.current?.()?.artist?.id) || null;
  if (!cur || !dz?.isPlaying?.()) return null;
  if (document.querySelector('.fx-reveal')) return cur; // la pochette de la révélation du socle est en train d'atterrir
  const full = Boolean(dz.source?.()?.full);
  return !full && (dz.audio?.currentTime ?? 99) < ARRIVAL_WINDOW_S ? cur : null;
}

/**
 * @param {HTMLElement} root conteneur #lot-root du socle
 * @param {any} dz API de l'appli (window.dz)
 */
// Chemin d'une playlist : le socle émet 'dz:playlist-on-map' (detail { id, title, tracks }) depuis une page playlist,
// parfois avant que la carte soit montée : on le garde jusqu'au montage suivant.
let pendingPlaylist = null, playlistSink = null;
if (typeof window !== 'undefined') {
  window.addEventListener('dz:playlist-on-map', (e) => { pendingPlaylist = e.detail || null; if (playlistSink && pendingPlaylist) playlistSink(pendingPlaylist); });
}

// l'étoile du dernier son trouvé, gardée pour la session (sessionStorage peut manquer : navigation privée, refus)
const STAR_KEY = 'carte:etoile';
function saveStar(track) {
  try { sessionStorage.setItem(STAR_KEY, JSON.stringify(track)); } catch {}
}
function loadStar() {
  try { const t = JSON.parse(sessionStorage.getItem(STAR_KEY) || 'null'); return Number(t?.artist?.id) ? t : null; } catch { return null; }
}

export async function mount(root, dz) {
  if (!document.querySelector('link[href="/map/socle.css"]')) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = '/map/socle.css'; document.head.append(link);
  }
  // Le socle ne déclare la police condensée que sous le nom « Deezer Headline » : les étiquettes du canvas
  // (« Deezer Condensed », « Deezer Normal ») ont besoin des polices du kit, chargées avant les premiers sprites de texte.
  let fontsLink = null;
  if (!document.querySelector('link[href$="/brand/kit/fonts.css"], link[href$="/brand/kit/deezer.css"]')) {
    fontsLink = document.createElement('link'); fontsLink.rel = 'stylesheet'; fontsLink.href = '/brand/kit/fonts.css'; document.head.append(fontsLink);
    await new Promise((r) => { fontsLink.addEventListener('load', r, { once: true }); fontsLink.addEventListener('error', r, { once: true }); setTimeout(r, 2000); });
  }
  await Promise.race([
    Promise.all(['800 40px "Deezer Condensed"', '500 15px "Deezer Normal"', '700 13px "Deezer Normal"'].map((f) => document.fonts.load(f))).catch(() => {}),
    new Promise((r) => setTimeout(r, 3000)),
  ]);
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const revealId = Number(params.get('reveal')) || null;
  const variant = (params.get('variant') || DEFAULT_VARIANT).toUpperCase();
  const essai = params.get('essai') === '1';
  // #/galaxie?recap : « Ma galaxie », et le récap de 30 s s'ouvre tout de suite (adresse courte pour la démo)
  const recap = params.has('recap') && !params.get('perso');
  const moi = (params.get('moi') === '1' || recap) && !params.get('perso');
  const replay = params.get('arrivee') === '1';
  const trajet = (params.get('trajet') || 'A').toUpperCase();
  // réglages de l'arrivée à comparer : zoom final (× la vue d'ensemble), durée de la plongée (ms), nom à droite ou dessous
  const tuning = { zoom: Number(params.get('zoom')) || 0, plongee: Number(params.get('plongee')) || 0, nom: params.get('nom') || '' };
  // arrivée de l'agent sans paramètre : il vient de trouver un son
  let pendingId = !revealId && !essai && !replay && !moi && !params.get('perso') ? arrivingArtist(dz) : null;
  const arrivingTrack = !pendingId ? null : lastFound?.id === pendingId ? lastFound.track : dz?.current?.() || null;
  lastFound = null;

  root.classList.add('map-socle');
  const box = document.createElement('div');
  box.className = 'map-socle__box';
  // « Ma galaxie » : la carte reste cachée jusqu'à ce que la constellation soit posée et cadrée, puis entre d'un seul
  // fondu (sans cela, la galaxie entière s'affichait 300 ms avant de basculer et de se recadrer). Filet : HOLD_MS au plus.
  if (moi) box.classList.add('is-holding');
  const release = () => { box.classList.remove('is-holding'); map?.loaded?.(); };
  if (moi) setTimeout(release, HOLD_MS);
  root.append(box);

  const map = createMap(box, {
    keepLoading: moi, // « Ma galaxie » : le message de chargement reste jusqu'au fondu (release)
    hidden: Boolean(revealId) || essai || replay || Boolean(pendingId),
    dz,
    getTrack: (trackId) => dz.data.api(`track/${trackId}`),
  });
  window.map = map;
  // sur téléphone, les onglets et les boutons couvrent le haut de la carte, le bouton de l'agent le bas : la vue
  // d'ensemble se cadre dans la zone libre
  if (window.matchMedia?.('(max-width: 760px)').matches) map.setInsets({ top: 100, bottom: 70 });

  // ---------- naissance de l'étoile : un seul reveal par artiste, qu'il vienne de ?reveal, de l'agent ou du délai ----------
  let born = null; // { id, promise, until } : un flyTo du même id pendant la naissance (ou juste après) ne la casse pas
  let fallback = 0, guard = 0, gone = false;
  // artiste → promesse « il est sur la carte » (invité ajouté au besoin), bornée à GUEST_MS
  const placing = new Map();
  const found = new Map(); // artiste → titre trouvé, pour garder l'étoile d'une page à l'autre
  const place = (track) => {
    const id = Number(track?.artist?.id);
    if (!id) return Promise.resolve(false);
    found.set(id, track);
    // l'étoile d'un son trouvé porte la pochette du TITRE (celle que la fiche vient de montrer), même pour un artiste déjà sur la carte
    const onMap = (ok) => { const src = ok ? trackCoverSrc(track) : ''; if (src) map.setTrackCover(id, src, track); return ok; };
    if (!placing.has(id)) placing.set(id, Promise.race([placeGuest(map, dz, track).catch(() => false), new Promise((r) => setTimeout(r, GUEST_MS, false))]).then(onMap));
    return placing.get(id);
  };
  // garde-fou : une carte cachée pour une naissance se montre au plus tard WATCHDOG_MS après
  const watch = () => {
    clearTimeout(guard);
    guard = setTimeout(() => { if (!gone && map.hidden && !map.revealing) { console.warn('carte : l’étoile tarde, la galaxie s’affiche sans elle'); map.show(); box.classList.remove('is-arriving'); } }, WATCHDOG_MS);
  };
  // before : promesse des options de reveal ({ at, lead }) résolue à l'impact de l'astéroïde (null : abandon)
  const birth = (id, before = null) => {
    pendingId = null; clearTimeout(fallback);
    box.classList.add('is-arriving'); // pas de filtres pendant l'arrivée de l'étoile (socle.css)
    const b = { id, until: Infinity, promise: null };
    born = b;
    b.promise = Promise.all([before, placing.get(id)])
      .then(([o]) => (gone || born !== b || (before && !o) ? false : map.reveal(id, { variant, ...o })))
      .catch((e) => { console.warn('carte : l’étoile du son trouvé ne naît pas', e); return false; })
      .then((ok) => {
        b.until = performance.now() + 4000;
        // repère pour le parcours de démo (tools/capture.mjs) : l'étoile du son est née, la galaxie est là
        if (ok && born === b) { box.dataset.etoile = String(id); if (found.has(id)) saveStar(found.get(id)); }
        // la carte ne reste jamais noire : sans étoile (artiste introuvable, erreur), elle s'affiche telle quelle
        if (!ok && !gone && born === b && map.hidden) map.show();
        if (born === b) setTimeout(() => { if (born === b) box.classList.remove('is-arriving'); }, ok ? 1200 : 0);
        return ok;
      });
    return b.promise;
  };
  const signal = { gone: false };
  const armFallback = () => {
    clearTimeout(fallback);
    fallback = setTimeout(() => { if (!gone && pendingId) birth(pendingId); }, FALLBACK_MS);
  };
  const rawFlyTo = map.flyTo;
  map.flyTo = (artistId, opts) => {
    const id = Number(artistId);
    if (pendingId && id === pendingId) return birth(id);
    if (born && born.id === id && (map.revealing || performance.now() < born.until)) return born.promise;
    return rawFlyTo(artistId, opts);
  };
  const onAgentFound = (e) => {
    const id = Number(e.detail?.track?.artist?.id);
    lastFound = null; // pris en charge ici
    if (!id) return;
    pendingId = id; born = null; delete box.dataset.etoile;
    box.classList.add('is-arriving');
    map.hide(); watch();
    keepPlaying(dz, e.detail.track); // « Placer sur la galaxie » : le son trouvé joue pendant l'arrivée
    const ready = place(e.detail.track); // artiste absent de la carte : il y entre comme invité avant l'arrivée
    // la fiche a laissé sa pochette (handoff) : elle devient l'astéroïde qui file se poser sur l'étoile
    if (e.detail.handoff) birth(id, arrive(map, box, e.detail, { trajet, ...tuning, signal, ready }));
    else armFallback();
  };
  window.addEventListener('dz:agent-found', onAgentFound);

  const offs = [];
  if (typeof dz?.on === 'function') {
    // anneau « en lecture » : l'état vient de dz.isPlaying() et des événements, jamais de dz.audio
    // (avec le SDK, le morceau complet joue ailleurs et dz.audio reste en pause)
    const showCurrent = (t = dz.current?.()) => map.nowPlaying(t?.id ?? null, { title: t?.title, artist: t?.artist?.name });
    offs.push(dz.on('track', (t) => showCurrent(t)));
    offs.push(dz.on('play', () => showCurrent()));
    offs.push(dz.on('pause', () => { if (!dz.isPlaying?.()) map.nowPlaying(null); }));
    offs.push(dz.on('ended', () => map.nowPlaying(null)));
  }
  if (map.hidden && !essai) watch();
  if (pendingId && arrivingTrack) place(arrivingTrack);
  map.ready.then((ok) => {
    if (!ok) { if (map.hidden) map.show(); return; }
    const cur = dz?.current?.();
    if (cur && dz.isPlaying?.()) map.nowPlaying(cur.id, { title: cur.title, artist: cur.artist?.name });
    if (revealId) birth(revealId);
    else if (replay) { const d = fakeHandoff(box); d.ready.then(() => { if (!gone) window.dispatchEvent(new CustomEvent('dz:agent-found', { detail: d })); }); }
    else if (pendingId) armFallback();
    window.dispatchEvent(new CustomEvent('map:ready', { detail: { ok } }));
  });

  // galaxie personnelle à l'essai : #/galaxie?perso=A|B|C (sélecteur des trois propositions, voir essai-perso.js)
  let persoOff = null;
  box.classList.toggle('is-recap', params.get('perso') === 'R' && params.get('essai-perso') !== '1');
  if (params.get('perso')) {
    import('./essai-perso.js')
      .then(async ({ mountEssaiPerso }) => { await map.ready; if (gone) return; persoOff = (await mountEssaiPerso(map, { parent: box, kind: params.get('perso') })).unmount; })
      .catch((e) => console.warn('carte : l’essai de la galaxie personnelle ne se charge pas', e));
  }
  // filtres (Pépites, Mes artistes) : sur la carte ordinaire et dans « Ma galaxie » (?moi=1), voir filtres.js.
  // Dans « Ma galaxie », un filtre montre toute la galaxie (le relief personnel couvrirait les pochettes retenues).
  let filtresOff = null, filtres = null;
  // « Ma galaxie » : un filtre montre toute la galaxie ; « Tout » ramène la constellation si le filtre l'avait retirée
  let moiBeforeFilter = false;
  if (!params.get('perso') && !essai && !replay) {
    const onPick = (key) => {
      if (!moi) return;
      if (key !== 'tous' && map.perso) { moiBeforeFilter = true; return setMoi(false); }
      if (key === 'tous' && moiBeforeFilter && !map.perso) { moiBeforeFilter = false; return setMoi(true); }
    };
    map.ready.then((ok) => (ok && !gone ? import('./filtres.js') : null))
      .then(async (m) => { if (m && !gone) { filtres = await m.mountFiltres(map, { parent: box, onPick }); filtresOff = filtres.unmount; } })
      .catch((e) => console.warn('carte : les filtres ne se chargent pas', e));
  }
  // chemin d'une playlist (événement du socle émis depuis une page playlist, gardé s'il arrive avant la carte)
  // « Ma galaxie » : la variante MOI_KIND sans barre d'essai, un seul bouton pour passer à toute la galaxie et revenir
  let moiBtn = null;
  const setMoi = async (on, opts) => {
    if (!moiBtn) return;
    moiBtn.textContent = on ? 'Toute la galaxie' : 'Ma galaxie';
    moiBtn.title = on ? 'Revenir à toutes les pochettes' : 'Montrer mes artistes et leurs liens';
    await map.setPerso(on ? MOI_KIND : null, opts);
  };
  if (moi) {
    map.ready.then((ok) => {
      if (!ok || gone) return release();
      moiBtn = document.createElement('button');
      moiBtn.type = 'button'; moiBtn.className = 'pill-btn map-moi';
      moiBtn.addEventListener('click', async () => {
        moiBeforeFilter = false;
        // la constellation revient sous l'onglet « Tout » (un filtre et la constellation ensemble se brouillent)
        if (!map.perso && filtres && filtres.current !== 'tous') await filtres.select('tous');
        return setMoi(!map.perso);
      });
      const actions = box.querySelector('.map-actions');
      if (actions) actions.prepend(moiBtn); else (box.querySelector('.map-root') || box).append(moiBtn);
      map.pinRecap?.(true); // « Mon récap 2026 » reste visible même sous un filtre ou sur toute la galaxie
      setMoi(true, { instant: true }).catch(() => {}).then(async () => {
        // la planche des pochettes chargée (sinon des points de couleur s'affichent puis basculent), puis deux images :
        // la constellation est dessinée avant que le fondu commence. HOLD_MS borne l'attente.
        const t0 = performance.now();
        while (!gone && !map.coversReady?.() && performance.now() - t0 < HOLD_MS) await new Promise((r) => setTimeout(r, 40));
        requestAnimationFrame(() => requestAnimationFrame(release));
        // l'étoile du son trouvé plus tôt dans la session reste sur « Ma galaxie »
        const t = loadStar();
        if (t && !gone && (await place(t)) && !gone) map.setStar(t.artist.id);
        if (recap && !gone) map.openRecap?.();
      });
    });
  }
  const showPlaylist = async (p) => {
    if (map.perso) await setMoi(false); // le relief couvrirait le chemin de la playlist
    // un artiste qui revient dans la playlist n'est visité qu'une fois (sinon le chemin fait des allers-retours) ;
    // les artistes absents de la carte y entrent comme invités (pochette de leur titre), près de leurs similaires
    const first = new Map();
    for (const t of p?.tracks || []) { const id = Number(t?.artist?.id ?? t?.artistId ?? t?.ART_ID); if (id && !first.has(id)) first.set(id, t); }
    const ids = [...first.keys()];
    const absent = ids.filter((id) => !map.has(id) && first.get(id)?.artist?.name);
    if (absent.length) await Promise.race([Promise.all(absent.map((id) => placeGuest(map, dz, first.get(id)))), new Promise((r) => setTimeout(r, GUEST_MS + 1000))]);
    if (!gone && ids.length) map.showRoute(ids, { camera: 'A', ghost: false, title: p.title ? `Playlist : ${p.title}` : undefined });
  };
  map.ready.then((ok) => { if (ok && !gone && pendingPlaylist) { const p = pendingPlaylist; pendingPlaylist = null; showPlaylist(p); } });
  playlistSink = (p) => { pendingPlaylist = null; map.ready.then((ok) => { if (ok && !gone) showPlaylist(p); }); };

  let essaiOff = null;
  if (essai) {
    import('./essai.js')
      .then(async ({ mountEssai }) => { await map.ready; if (gone) return; essaiOff = (await mountEssai(map, { parent: box })).unmount; })
      .catch((e) => console.warn('carte : la page d’essai ne se charge pas', e));
  }

  return () => {
    gone = true; signal.gone = true;
    clearTimeout(fallback); clearTimeout(guard);
    window.removeEventListener('dz:agent-found', onAgentFound);
    for (const off of offs) { try { off?.(); } catch {} }
    essaiOff?.(); persoOff?.(); filtresOff?.(); playlistSink = null; moiBtn?.remove();
    map.destroy();
    if (window.map === map) delete window.map;
    root.classList.remove('map-socle');
    fontsLink?.remove();
  };
}

// La galaxie dans la réplique de la web app Deezer (socle #10) : la page #/galaxie charge ce module.
//   #/galaxie                  la galaxie s'affiche directement
//   #/galaxie?reveal=<id>      étape 1 : carte noire, l'étoile du son se pose, puis la galaxie apparaît (&variant=A|B|C)
//   #/galaxie?essai=1          page d'essai : six boutons (apparitions et caméras du trajet) et « Recommencer »
// Arrivée de l'agent (socle, js/agent.js) : il joue le son trouvé, envoie dz:agent-found, ouvre #/galaxie puis appelle
// map.flyTo(artistId). Si un son vient de démarrer à l'ouverture (ou si dz:agent-found arrive page ouverte), la carte
// attend noire et ce flyTo devient la naissance de l'étoile (map.reveal) ; sans flyTo dans les 3 s, elle naît quand même.
// Le clic sur une étoile joue dans le vrai lecteur du bas (dz.play) ; l'extrait de survol baisse sa musique.
import { createMap } from './map.js';

const DUCK = 0.15;
/** Apparition par défaut tant que Nicolas n'a pas choisi sur la page d'essai : A, l'onde qui part de l'étoile. */
export const DEFAULT_VARIANT = 'A';
const ARRIVAL_WINDOW_S = 8; // un son démarré il y a moins de 8 s à l'ouverture : c'est l'agent qui arrive
const FALLBACK_MS = 3000;

/**
 * @param {HTMLElement} root conteneur #lot-root du socle
 * @param {any} dz API de l'appli (window.dz)
 */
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
  // arrivée de l'agent sans paramètre : le son trouvé vient de démarrer dans le lecteur du bas
  const cur = dz?.current?.();
  let pendingId = !revealId && !essai && dz?.isPlaying?.() && (dz.audio?.currentTime ?? 99) < ARRIVAL_WINDOW_S && Number(cur?.artist?.id) ? Number(cur.artist.id) : null;

  root.classList.add('map-socle');
  const box = document.createElement('div');
  box.className = 'map-socle__box';
  root.append(box);

  // Baisse la musique du lecteur du bas pendant l'extrait de survol, puis la remet au volume d'avant la baisse.
  // dz.duck (socle avec le SDK) vaut pour les deux moteurs, morceau complet ou extrait ; sans lui, fondu sur dz.audio.
  let fade = 0, ducked = false, before = 1;
  const duck = (on) => {
    if (ducked === on) return;
    if (typeof dz?.duck === 'function') { ducked = on; dz.duck(on, DUCK); return; }
    const el = dz?.audio;
    if (!el) return;
    ducked = on;
    cancelAnimationFrame(fade);
    if (on) before = el.volume;
    const from = el.volume, to = on ? Math.min(DUCK, before) : before, t0 = performance.now(), ms = on ? 250 : 400;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      el.volume = from + (to - from) * k;
      if (k < 1) fade = requestAnimationFrame(step);
    };
    step();
  };

  const map = createMap(box, {
    hidden: Boolean(revealId) || essai || Boolean(pendingId),
    duck,
    onPlay: async (trackId) => dz.play(await dz.data.api(`track/${trackId}`)),
  });
  window.map = map;

  // ---------- naissance de l'étoile : un seul reveal par artiste, qu'il vienne de ?reveal, de l'agent ou du délai ----------
  let born = null; // { id, promise, until } : un flyTo du même id pendant la naissance (ou juste après) ne la casse pas
  let fallback = 0, gone = false;
  const birth = (id) => {
    pendingId = null; clearTimeout(fallback);
    const b = { id, until: Infinity, promise: null };
    born = b;
    b.promise = map.reveal(id, { variant }).then((ok) => { b.until = performance.now() + 4000; return ok; });
    return b.promise;
  };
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
    if (!id) return;
    pendingId = id; born = null;
    map.hide();
    armFallback();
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
  map.ready.then((ok) => {
    if (!ok) return;
    const cur = dz?.current?.();
    if (cur && dz.isPlaying?.()) map.nowPlaying(cur.id, { title: cur.title, artist: cur.artist?.name });
    if (revealId) birth(revealId);
    else if (pendingId) armFallback();
    window.dispatchEvent(new CustomEvent('map:ready', { detail: { ok } }));
  });

  let essaiOff = null;
  if (essai) {
    import('./essai.js')
      .then(async ({ mountEssai }) => { await map.ready; if (gone) return; essaiOff = (await mountEssai(map, { parent: box })).unmount; })
      .catch((e) => console.warn('carte : page d’essai indisponible', e));
  }

  return () => {
    gone = true;
    clearTimeout(fallback);
    window.removeEventListener('dz:agent-found', onAgentFound);
    for (const off of offs) { try { off?.(); } catch {} }
    essaiOff?.();
    cancelAnimationFrame(fade);
    if (ducked) { if (typeof dz?.duck === 'function') dz.duck(false); else if (dz?.audio) dz.audio.volume = before; }
    map.destroy();
    if (window.map === map) delete window.map;
    root.classList.remove('map-socle');
    fontsLink?.remove();
  };
}

// Page « Voyage » de la réplique Deezer (#/voyage, socle #10) : la galaxie seule, en grand. Le voyage se demande à
// l'agent (le bouton cœur du socle, à la voix #15), qui remet la phrase à window.agentVoyage.send. Une fois le
// trajet tracé, l'aperçu de playlist du socle entre à droite et la file d'attente devient le voyage.
// Filet de sécurité de la démo : #/voyage?q=<phrase> trace ce voyage à l'ouverture.
// Contrat du socle : mount(root, dz) remplit #lot-root et renvoie le démontage (track1/public/socle/README.md).
import { ask, state, staysOnVoyage, parse } from './agent.js';
import { animate as voyageAnimate, cancel as cancelVoyage, routePrefix } from './voyage.js';
import { askMood, toPlan, energyCurve } from './mood.js';

// Caméra du trajet sur la galaxie (lot carte #6) : A cadre tout puis dessine, B suit la tête du trajet,
// C plonge sur chaque escale. Réglable dans l'adresse : #/voyage?camera=A.
const ROUTE_CAMERA = 'B';
// La file du voyage remplace la file d'attente un instant après la fin du tracé (le son en cours n'est pas coupé net).
// Le lecteur en grand ne s'ouvre plus : la suite de la démo se joue sur cette page (« c'est qui ? », « Voir la playlist »).
const QUEUE_DELAY_MS = 1800;
// Recadrage de la galaxie quand l'aperçu entre : le trajet se cale dans la partie restée visible.
const REFRAME_MS = 650;
const FOLLOW_IDLE_MS = 5000;
// Jouer sans micro (salle bruyante, micro refusé) : le champ écrit, ou la phrase de la démo d'un clic.
const SCENARIO = 'Je pars de Paris, je finis en samba, en passant par la drill UK.';
// La position de chaque titre sur le trait (part de la longueur, 0 à 1), avec la géométrie même de la carte
// (buildRoute de /map/core.js : courbe lissée, découpée par longueur d'arc). Un titre hors carte vaut 1.
function routeStops(core, tracks) {
  if (typeof core?.buildRoute !== 'function') return null;
  const ctrl = [];
  const at = tracks.map((t) => {
    if (t.offMap || !Number.isFinite(Number(t.x)) || !Number.isFinite(Number(t.y))) return -1;
    if (!ctrl.length || ctrl[ctrl.length - 1].id !== t.artistId) ctrl.push({ id: t.artistId, x: Number(t.x), y: Number(t.y) });
    return ctrl.length - 1;
  });
  if (ctrl.length < 2) return null;
  const route = core.buildRoute(ctrl, ctrl.map((_, k) => k));
  return at.map((k) => (k < 0 ? 1 : route.stops[k].t));
}

// L'avance du trait en cours (0 à 1, null avant le dessin). La carte la donne par map.routeProgress() (demandé au
// lot carte, #6) ; sinon on l'estime : avec la caméra B, la carte vole d'abord au départ (le zoom change), puis
// dessine sans zoomer ; le dessin commence quand le zoom se fige. Sans vol visible, 1,2 s après l'appel.
// Le départ du trait : la carte vole d'abord au départ (1 à 1,6 s, mesuré ~1 s), puis dessine.
const TRACE_LEAD_MS = 1200;
// Même avance adoucie que le trait du lot carte (routeEase de map/map.js : 12 % d'accélération, vitesse constante,
// 12 % de freinage).
const RAMP = 0.12;
const traceEase = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < RAMP ? x * x / (2 * RAMP * (1 - RAMP)) : x > 1 - RAMP ? 1 - (1 - x) ** 2 / (2 * RAMP * (1 - RAMP)) : (x - RAMP / 2) / (1 - RAMP));
// L'avance du trait pour la liste, de 0 à 1 (null avant le dessin). Elle se calcule à l'horloge et ne dépend
// jamais des images rendues : sans écran ou dans un onglet en arrière-plan, requestAnimationFrame ne rappelle plus,
// map.routeProgress() reste figé, et le voyage doit quand même arriver au bout. L'avance de la carte ne sert que
// si elle est en avance sur l'horloge ; null après une avance déjà vue = trait fini.
function traceProgress(map, now = () => performance.now()) {
  const t0 = now();
  let seen = false;
  return (durationMs) => {
    const x = (now() - t0 - TRACE_LEAD_MS) / Math.max(1, durationMs);
    const clock = x > 0 ? traceEase(x) : null;
    let drawn = typeof map?.routeProgress === 'function' ? map.routeProgress() : null;
    if (drawn != null) seen = true;
    else if (seen) drawn = 1;
    if (drawn == null) return clock;
    return clock == null ? drawn : Math.max(drawn, clock);
  };
}

const routeLine = (plan) => (plan?.stops ?? []).map((s) => s.label).filter(Boolean).join(' → ');
// Le dernier son trouvé (fiche « son trouvé » du socle) : retenu dès que ce module est chargé, page ouverte ou non.
// dz.agent.lastFound(), s'il existe (socle #10), le sait même quand on a fredonné avant d'ouvrir le voyage.
let lastFound = null;
// La phrase du dernier voyage tracé : écrite dans l'adresse (#/voyage?q=…) pour qu'un rechargement retrace le voyage,
// et gardée ici pour qu'un retour sur la page avec la même adresse retrouve le trajet sans le retracer.
let drawnPhrase = '';
const voyageHash = (phrase) => {
  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  params.delete('q');
  params.delete('dire');
  if (phrase) params.set('q', phrase);
  const rest = params.toString();
  return `#/voyage${rest ? `?${rest}` : ''}`;
};
const asFound = (t) => (t?.id != null ? { id: t.id, title: t.title, artist: t.artist?.name ?? t.artist, artistId: t.artist?.id ?? t.artistId } : null);
window.addEventListener('dz:agent-found', (e) => { lastFound = asFound(e.detail?.track) ?? lastFound; });

// Une phrase de voyage selon la grammaire (« C'est qui ? », « pourquoi ce son ? » n'en sont pas).
const isVoyagePhrase = (text) => parse(text)?.intent === 'plan';

const voyageTitle = (plan) => {
  if (plan?.title) return plan.title; // un voyage d'humeur porte son arc (« triste → motivé »)
  const stops = plan?.stops ?? [];
  return stops.length > 1 ? `${stops[0].label} → ${stops[stops.length - 1].label}` : 'Mon voyage';
};

const STYLES = ['/brand/kit/fonts.css', '/brand/kit/tokens.css', '/agent/voyage.css', '/agent/socle.css'];
function loadStyles() {
  for (const href of STYLES) {
    if (document.querySelector(`link[data-agent-style][href="${href}"]`)) continue;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.agentStyle = '';
    document.head.append(link);
  }
}

async function optional(src) {
  try {
    return await import(src);
  } catch (err) {
    console.info('[voyage] module absent', src, err?.message);
    return null;
  }
}


// Un titre du plan ({ id, title, artist, artistId }) devient un titre complet de l'appli (extrait, pochette).
// Le détail des titres (durée, pochette) vient du serveur du lot, en une seule demande pour tout le voyage
// (/plan/api/tracks, gardé sur disque) : dans la salle du pitch, quinze équipes se partagent le quota de l'API
// publique Deezer, et 31 appels d'un coup depuis la page le dépassaient. Sans réponse, titre et artiste restent ;
// l'extrait, lui, est demandé frais par le lecteur du socle au moment de jouer.
function createTracks() {
  const cache = new Map();
  const fallback = (t) => ({ id: t.id, title: t.title, artist: { id: t.artistId, name: t.artist } });
  const all = async (tracks) => {
    const missing = [...new Set(tracks.filter((t) => !cache.has(String(t.id))).map((t) => String(t.id)))];
    if (missing.length) {
      const got = fetch(`/plan/api/tracks?${missing.map((id) => `id=${encodeURIComponent(id)}`).join('&')}`, { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : { tracks: [] }))
        .then((body) => new Map((body?.tracks ?? []).map((d) => [String(d.id), d])))
        .catch(() => new Map());
      // un titre sans réponse n'est pas gardé : la demande suivante le redemande
      for (const id of missing) cache.set(id, got.then((m) => { const d = m.get(id) ?? null; if (!d) cache.delete(id); return d; }));
    }
    return Promise.all(tracks.map(async (t) => {
      const d = await cache.get(String(t.id));
      return d ? { ...d, artist: { id: d.artist?.id ?? t.artistId, name: d.artist?.name ?? t.artist } } : fallback(t);
    }));
  };
  return { full: async (t) => (await all([t]))[0], all };
}

// Les playlists de voyage enregistrées avec l'ancienne pochette (la capture de la galaxie, une image data:) repassent
// en mosaïque de 4 pochettes, dans la barre latérale, la page playlist et la soirée. Les autres pochettes restent.
// La pochette du dernier titre (l'arrivée), en 500 px : coverUrl du titre, sinon sa pochette d'album, sinon '' .
export function arrivalCover(list) {
  const last = Array.isArray(list) ? list.at(-1) : null;
  if (!last) return '';
  const album = last.album || {};
  const url = last.coverUrl || last.cover || album.cover_big || album.cover_medium || album.cover || '';
  if (url) return String(url);
  const md5 = album.md5 || album.md5_image || '';
  return /^[0-9a-f]{32}$/.test(md5) ? `https://cdn-images.dzcdn.net/images/cover/${md5}/500x500-000000-80-0-0.jpg` : '';
}

// Une image du CDN Deezer passe par le relais du socle (/socle/img?u=, dz.data.img) : la CSP de l'appli refuse le CDN direct.
export const viaRelay = (dz, url) => (url && typeof dz?.data?.img === 'function' ? dz.data.img(url) : url);

export function dropGalaxyCovers(api, relay = (u) => u) {
  let n = 0;
  for (const p of api?.list?.() ?? []) {
    if (p.kind !== 'voyage') continue;
    if (/^data:image\//.test(p.cover || '')) { api.update(p.id, { cover: '' }); n++; }
    else if (/^https:\/\/cdn-images\.dzcdn\.net\//.test(p.cover || '') && relay(p.cover) !== p.cover) { api.update(p.id, { cover: relay(p.cover) }); n++; }
  }
  return n;
}

export async function mount(root, dz) {
  loadStyles();
  try { dropGalaxyCovers(dz.playlists, (u) => viaRelay(dz, u)); } catch { /* socle sans playlists */ }
  // Modules facultatifs chargés AVANT de poser #map : à son premier import, /map/map.js monte d'office
  // une carte dans tout élément #map présent, et on en aurait deux l'une sur l'autre.
  const [mapModule, voiceModule, mapCore] = await Promise.all([optional('/map/map.js'), optional('/voice/voice.js'), optional('/map/core.js')]);
  // Le champ d'écriture (lot trajet-titre, #31) sert aux essais sans micro : masqué par défaut (Nicolas avait fait
  // retirer ce bandeau de la démo), affiché avec #/voyage?saisie.
  // Sur téléphone (moins de 760 px), pas de micro (vitrine en http) : le champ est la seule entrée, il s'affiche toujours.
  const phone = typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches;
  const typing = phone || /[?&]saisie(?:[=&]|$)/.test(location.hash);
  root.innerHTML = `
    <div class="voyage-page">
      <div class="voyage-page__stage">
        <section id="map" class="voyage-page__map" aria-label="Galaxie d'artistes"></section>
        <aside id="playlist" class="voyage-page__playlist" aria-label="Playlist du voyage" hidden></aside>
        <p class="voyage-page__reply" role="status" hidden></p>
        <form class="voyage-page__ask" aria-label="Écrire son voyage"${typing ? '' : ' hidden'}>
          <button type="button" class="pill-btn voyage-page__scenario" data-phrase="${SCENARIO}">Paris → samba</button>
          <input class="voyage-page__input" type="text" maxlength="300" autocomplete="off" aria-label="Ta phrase de voyage" placeholder="De Paris à la samba…">
          <button type="submit" class="pill-btn">Tracer</button>
        </form>
      </div>
    </div>`;
  const $ = (sel) => root.querySelector(sel);

  // Carte : la page monte la sienne (createMap) ; on la détruit au démontage.
  let map = null;
  if (mapModule?.createMap) {
    map = mapModule.createMap($('#map'));
  } else {
    $('#map').innerHTML = '<p class="voyage-page__empty">La galaxie du lot carte n\'est pas servie.</p>';
  }

  // Voix : le micro est le bouton agent du socle ; le lot voix (/voice/socle.js) remet ce qu'il entend sur cette
  // page à window.agentVoyage.send. La réponse est dite par la voix et écrite par l'agent (dz.agent.say), jamais
  // sur la page.
  const voice = voiceModule?.voice ?? window.voice;
  // Une phrase écrite : la réponse de l'agent (« jusqu'où ? », « d'où on part ? ») s'affiche au-dessus du champ.
  let written = false;
  let answerTimer = 0;
  const answer = (text, holdMs = 0) => {
    const line = $('.voyage-page__reply');
    if (!line) return;
    clearTimeout(answerTimer);
    line.textContent = text;
    line.hidden = !text;
    if (text && holdMs) answerTimer = setTimeout(() => { if (line.textContent === text) answer(''); }, holdMs);
  };
  const speak = (text) => {
    if (written) answer(text);
    dz.agent?.say?.(text);
    return voice?.say ? voice.say(text) : undefined;
  };
  const speaker = {
    ...(voice ?? {}),
    understand: voice?.understand?.bind(voice),
    openFiche: voice?.openFiche?.bind(voice),
    say: speak,
  };

  // Lecteur : le plan passe des identifiants, l'appli veut des titres complets.
  const tracks = createTracks();
  const camera = ['A', 'B', 'C'].includes(new URLSearchParams(location.hash.split('?')[1] ?? '').get('camera')) ? new URLSearchParams(location.hash.split('?')[1]).get('camera') : ROUTE_CAMERA;
  let queueTimer = 0;
  let lastPhrase = '';
  const player = {
    // Un titre choisi dans la file du voyage : la file d'attente devient le voyage, à partir de ce titre
    // (et la file programmée pour la fin du tracé ne vient plus le remplacer).
    play: async (id) => {
      const list = state.lastPlan?.plan?.tracks ?? [];
      const at = list.findIndex((x) => String(x.id) === String(id));
      if (at < 0) return;
      clearTimeout(queueTimer);
      dz.queue(await tracks.all(list), { play: true, startIndex: at });
    },
    queue: async (ids) => {
      const list = (state.lastPlan?.plan?.tracks ?? []).filter((t) => ids.some((id) => String(id) === String(t.id)));
      const full = await tracks.all(list);
      clearTimeout(queueTimer);
      queueTimer = setTimeout(() => {
        // Le voyage part du titre qui joue : il continue où il en est au lieu de repartir du début.
        if (dz.isPlaying() && full.length && String(dz.current()?.id) === String(full[0].id)) return dz.play(full[0], full, 0, { startMs: dz.position() });
        dz.queue(full, { play: true, startIndex: 0 });
      }, QUEUE_DELAY_MS);
    },
  };
  // La colonne du voyage : rien avant le premier voyage. Dès le début du tracé, l'aperçu de playlist du socle
  // (dz.ui.playlistPreview) entre par la droite, par-dessus la galaxie, et chaque titre s'y ajoute quand le trait
  // atteint son étoile. À la fin, la caméra recale le trajet dans la partie restée visible.
  // Défilement : la liste du socle défile seule ; elle ne suit le dernier titre apparu que si l'auditeur n'y a pas
  // touché depuis 5 s, et seulement vers le bas : jamais de retour forcé.
  const column = $('#playlist');
  let lastTouch = -Infinity;
  const touched = () => { lastTouch = Date.now(); };
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) column.addEventListener(type, touched, { passive: true });
  let viewSeq = 0;
  let rows = [];
  let shown = -1;
  const showRow = (row) => {
    if (!row || !row.hidden) return;
    row.hidden = false;
    row.classList.add('voyage-in');
    const box = row.closest('.pl-mini__list');
    if (!box || Date.now() - lastTouch < FOLLOW_IDLE_MS) return;
    const below = row.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
    if (below > 0) box.scrollBy({ top: below + 8, behavior: 'smooth' });
  };
  // Pose l'aperçu du voyage (titres au-delà de `shown` cachés) ; renvoie false si un autre voyage a pris la place.
  async function render(plan, mine) {
    const items = plan.tracks ?? [];
    const full = await tracks.all(items);
    if (mine !== viewSeq) return false;
    // Pas de pastille dans les lignes : elle mangeait le titre, et l'en-tête dit déjà le trajet.
    const preview = dz.ui.playlistPreview({ title: voyageTitle(plan), tracks: full, numbered: true });
    // Un titre cliqué dans la liste devient la cible de « c'est qui ? » et « pourquoi ce son ? » (dits à l'agent).
    preview.addEventListener('click', (ev) => {
      const t = items[Number(ev.target.closest?.('.track')?.dataset.index)];
      if (t) state.lastSelect = { artistId: t.artistId, trackId: t.id, at: Date.now() };
    }, true);
    const open = playlistButton(plan, lastPhrase);
    // Rangée d'actions sous l'en-tête, comme la page playlist : le bouton lecture puis « Voir la playlist ».
    const play = preview.querySelector('.pl-mini__play');
    const energy = energyToggle(items);
    if (play && (open || energy)) {
      const actions = document.createElement('div');
      actions.className = 'voyage-page__actions';
      actions.append(play, ...[open, energy?.button].filter(Boolean));
      preview.querySelector('.pl-mini__head')?.append(actions, ...(energy ? [energy.panel] : []));
    }
    rows = [...preview.querySelectorAll('.track')];
    rows.forEach((row, i) => { row.hidden = i > shown; });
    column.replaceChildren(preview);
    column.hidden = false;
    syncInsets();
    return true;
  }
  // Les marges de la carte (map.setInsets, lot carte) : la zone que l'aperçu couvre, à droite en 1100 px et plus, en
  // bas en dessous. La caméra qui suit le trait, les cadrages et les bornes du zoom visent alors la zone libre.
  const syncInsets = () => {
    if (typeof map?.setInsets !== 'function') return;
    const m = $('#map').getBoundingClientRect(), c = column.getBoundingClientRect();
    if (column.hidden || !c.width || !m.width) return map.setInsets(null);
    const below = c.width > m.width * 0.6;
    // Sur téléphone, le champ couvre aussi le haut de la carte.
    const ask = phone ? $('.voyage-page__ask') : null;
    const top = ask && !ask.hidden ? Math.max(0, ask.getBoundingClientRect().bottom - m.top + 8) : 0;
    map.setInsets(below ? { top, right: 0, bottom: Math.max(0, m.bottom - c.top + 12), left: 0 } : { top: 0, right: Math.max(0, m.right - c.left + 12), bottom: 0, left: 0 });
  };
  const insetsWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(syncInsets) : null;
  insetsWatch?.observe(column);
  insetsWatch?.observe($('#map'));

  const listView = {
    start(plan) {
      const mine = ++viewSeq;
      shown = -1;
      rows = [];
      column.dataset.voyage = 'trace';
      column.hidden = true;
      render(plan, mine).then((ok) => { if (ok && column.dataset.voyage === 'done') rows.forEach(showRow); });
    },
    reveal(i) {
      shown = Math.max(shown, i);
      showRow(rows[i]);
    },
    async done(plan) {
      shown = Infinity;
      if (!rows.length && !(await render(plan, viewSeq))) return;
      rows.forEach(showRow);
      column.dataset.voyage = 'done';
      reframe(plan.tracks ?? []);
    },
  };

  // Le trajet entier dans la partie de la galaxie que l'aperçu ne couvre pas (vol court, après celui de la carte).
  async function reframe(items) {
    if (!map?.camera || !map?.setCamera || !items.length) return;
    await map.whenIdle?.(700); // la carte n'est jamais tout à fait au repos (étoiles) : on n'attend pas plus
    const cam = map.camera();
    const W = cam.width, H = cam.height;
    // La zone libre de la carte : à gauche de l'aperçu (≥ 1100 px), ou au-dessus quand il passe en bas (< 1100 px).
    const mapBox = $('#map').getBoundingClientRect(), col = column.getBoundingClientRect();
    const below = col.width > mapBox.width * 0.6;
    const free = below
      ? { x0: 0, x1: W, y0: phone && !$('.voyage-page__ask').hidden ? $('.voyage-page__ask').getBoundingClientRect().bottom - mapBox.top + 8 : 0, y1: Math.min(H, col.top - mapBox.top - 16) }
      : { x0: 0, x1: Math.min(W, col.left - mapBox.left - 16), y0: 0, y1: H };
    const fw = free.x1 - free.x0, fh = free.y1 - free.y0;
    if (!(W > 0 && H > 0 && fw > 200 && fh > 160)) return;
    const xs = items.map((t) => Number(t.x)).filter(Number.isFinite);
    const ys = items.map((t) => Number(t.y)).filter(Number.isFinite);
    if (!xs.length) return;
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    // Le trajet remplit la zone que le panneau laisse libre (marges de 12 %), sans zoomer au-delà de 1,6 fois la vue.
    const z = Math.min(cam.z * 1.6, fw / (Math.max(1, maxX - minX) * 1.24), fh / (Math.max(1, maxY - minY) * 1.24));
    // Le centre du trajet vient au centre de la zone libre (écran = W/2 + (x - cam.x) × z).
    const to = { x: (minX + maxX) / 2 - ((free.x0 + free.x1) / 2 - W / 2) / z, y: (minY + maxY) / 2 - ((free.y0 + free.y1) / 2 - H / 2) / z, z };
    const from = { x: cam.x, y: cam.y, z: cam.z };
    const t0 = performance.now();
    const ease = (k) => 1 - (1 - k) ** 3;
    const mine = viewSeq;
    const step = (now) => {
      if (mine !== viewSeq || !map) return;
      const k = ease(Math.min(1, (now - t0) / REFRAME_MS));
      map.setCamera({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z: from.z * (to.z / from.z) ** k });
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  const animate = (plan, env) => {
    const list = plan?.tracks ?? [];
    // Un voyage se trace : sa phrase entre dans l'adresse (revue à froid, point 13 : recharger ne l'efface plus).
    if (lastPhrase && location.hash.startsWith('#/voyage')) {
      drawnPhrase = lastPhrase;
      history.replaceState(history.state, '', voyageHash(drawnPhrase));
    }
    tracks.all(list); // les extraits se chargent pendant le tracé
    // Un son joue à chaque étape : si rien ne joue, le son d'arrivée (le son fredonné) accompagne le tracé.
    if (!dz.isPlaying() && list.length) tracks.full(list[list.length - 1]).then((t) => dz.play(t));
    const stops = routeStops(mapCore, list);
    const sync = stops && map?.camera ? { stops, progress: traceProgress(map), leadMs: TRACE_LEAD_MS } : {};
    return voyageAnimate(plan, { ...env, camera, ...sync, ...(dz.ui?.playlistPreview ? { view: listView } : {}) });
  };

  // « Voir la playlist », discret, dans l'en-tête de l'aperçu : le voyage devient une vraie playlist de la réplique
  // (dz.playlists, socle #10). Sans cette API, pas de bouton. Un seul enregistrement par voyage.
  function playlistButton(plan, phrase) {
    const api = dz.playlists;
    if (typeof api?.create !== 'function' || typeof api?.open !== 'function') return null;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pill-btn voyage-page__open';
    button.id = 'voyage-playlist';
    button.textContent = 'Voir la playlist';
    let created = null;
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        // Pochette : celle du titre d'arrivée (Nicolas, 29 nov. 10 h 22 : « le truc jaune du son qu'on hum »), jamais
        // l'image de la galaxie ; sans pochette connue, cover vide et le socle montre sa mosaïque. Description : une
        // ligne propre, départ → escales → arrivée (« Paris → drill UK → samba → São Paulo »), jamais la phrase dictée.
        const list = await tracks.all(plan.tracks ?? []);
        const sub = routeLine(plan);
        created ||= await api.create({ title: voyageTitle(plan), tracks: list, sub, kind: 'voyage', cover: viaRelay(dz, arrivalCover(list)) });
        api.open(created.id);
      } catch (err) {
        console.warn('[voyage] playlist non créée', err);
      } finally {
        button.disabled = false;
      }
    });
    return button;
  }

  // Prototype (idée de Titouan, #11) : « Énergie » montre comment l'énergie et l'humeur évoluent titre après titre.
  // Le bouton n'existe que si les titres portent les notes du lot humeur (mood.v, mood.a).
  function energyToggle(items) {
    const curve = energyCurve(items, { width: 320, height: 64 });
    if (!curve) return null;
    const ns = 'http://www.w3.org/2000/svg';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pill-btn voyage-page__energy-btn';
    button.textContent = 'Énergie';
    button.setAttribute('aria-expanded', 'false');
    const panel = document.createElement('figure');
    panel.className = 'voyage-page__energy';
    panel.hidden = true;
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${curve.width} ${curve.height}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', "Énergie et humeur au fil des titres");
    for (const [d, cls] of [[curve.valence, 'is-valence'], [curve.energy, 'is-energy']]) {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      path.setAttribute('class', cls);
      svg.append(path);
    }
    const legend = document.createElement('figcaption');
    legend.innerHTML = '<span class="is-energy">Énergie</span><span class="is-valence">Humeur</span>';
    panel.append(svg, legend);
    button.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      button.setAttribute('aria-expanded', String(!panel.hidden));
    });
    return { button, panel };
  }

  // Ce qui joue : le son fredonné devient l'arrivée du voyage. Un titre en pause ne compte pas.
  const asCurrent = (t) => (t ? { id: t.id, title: t.title, artist: t.artist?.name, artistId: t.artist?.id } : null);
  // loaded : le titre posé dans le lecteur, même en pause (« la musique que je viens de mettre »).
  const syncCurrent = () => {
    state.loaded = asCurrent(dz.current());
    state.current = dz.isPlaying() ? state.loaded : null;
    state.found = asFound(dz.agent?.lastFound?.()) ?? lastFound;
  };
  const offs = [
    dz.on('track', (t) => {
      if (dz.isPlaying()) state.current = asCurrent(t);
      window.dispatchEvent(new CustomEvent('track:change', { detail: { id: t?.id } }));
    }),
    dz.on('play', syncCurrent),
    dz.agent?.on?.('choose', (t) => { lastFound = asFound(t) ?? lastFound; }),
    dz.on('ended', (t) => window.dispatchEvent(new CustomEvent('track:end', { detail: { id: t?.id } }))),
  ];
  const onSelect = (ev) => { if (ev?.detail) state.lastSelect = { ...ev.detail, at: Date.now() }; };
  window.addEventListener('map:select', onSelect);

  function send(text, typed = false) {
    // La voix reprend la main : la ligne écrite s'efface.
    if (!typed) { written = false; answer(''); }
    const clean = String(text ?? '').trim();
    if (!clean) return null;
    syncCurrent();
    lastPhrase = clean;
    // Une nouvelle phrase de voyage : l'aperçu repart de l'état de départ tout de suite (pas de « done » périmé de
    // l'ancien trajet pendant que le nouveau se calcule).
    if (isVoyagePhrase(clean)) delete column.dataset.voyage;
    root.dataset.agentBusy = 'true';
    const ui = { error: (msg) => { speak(msg); } };
    // Une réponse sans action (phrase mal entendue, « jusqu'où ? ») : la voix a déjà fermé son rideau, la phrase
    // s'écrit donc sur la page dès que la réponse est connue, pendant qu'on l'entend (revue à froid, point 5).
    const silent = (result) => {
      const say = String(result?.say ?? '').trim();
      return say && !result.calls?.length && lastPhrase === clean ? say : '';
    };
    const onResult = (result) => { const say = silent(result); if (say) answer(say); };
    const normal = () => ask(clean, { map, player, voice: speaker, animate, ui, onResult, onThinking: () => dz.agent?.say?.('Je réfléchis…') });
    // Une phrase qui parle d'humeur (détecteur du lot voix) part d'abord au lot humeur ; sans réponse, voyage normal.
    const mood = typeof voiceModule?.speaksOfMood === 'function' && voiceModule.speaksOfMood(clean) && !staysOnVoyage(clean);
    const pending = mood ? moodVoyage(clean).then((done) => done || normal()) : normal();
    // La voix a fini (ask se résout après elle) : la phrase reste encore 5 s, puis s'efface.
    pending.then((result) => {
      const say = typeof result === 'object' ? silent(result) : '';
      if (say && $('.voyage-page__reply')?.textContent === say) answer(say, 5000);
    }, () => {});
    pending.catch((err) => console.warn('[voyage]', err)).finally(() => { root.dataset.agentBusy = 'false'; });
    return pending;
  }

  // Le voyage d'humeur : la route du lot humeur choisit les titres, la galaxie trace le chemin entre leurs artistes.
  async function moodVoyage(text) {
    const plan = toPlan(await askMood(text));
    if (!plan) return null;
    const full = await tracks.all(plan.tracks);
    // Chaque titre prend l'artiste de sa fiche et la position de cet artiste sur la galaxie (hors carte sinon).
    plan.tracks.forEach((t, i) => {
      t.artistId ||= full[i]?.artist?.id ?? null;
      const star = t.artistId != null ? map?.artist?.(t.artistId) : null;
      if (star) Object.assign(t, { x: star.x, y: star.y });
      else t.offMap = true;
    });
    plan.artistIds = plan.tracks.map((t) => t.artistId);
    state.lastPlan = { plan, args: { text }, at: Date.now() };
    state.pending = null; // un voyage d'humeur clôt la question « jusqu'où ? »
    speak(`Voici ton voyage, ${plan.title}.`);
    await animate(plan, { map, player, voice: speaker });
    return true;
  }

  const form = $('.voyage-page__ask');
  const input = $('.voyage-page__input');
  const write = (text) => {
    if (!String(text).trim()) return false;
    written = true;
    answer('');
    send(text, true);
    return true;
  };
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (write(input.value)) input.value = '';
  });
  $('.voyage-page__scenario').addEventListener('click', (ev) => write(ev.currentTarget.dataset.phrase));

  window.agentVoyage = { send: (text) => send(text), state, map }; // map : pour les outils de mesure et les tests de bout en bout
  // Filet de sécurité (démo, parcours) : #/voyage?q=<phrase encodée> trace ce voyage à l'ouverture (?dire= aussi).
  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const start = params.get('q') || params.get('dire');
  // Revenir sur la page (ou changer ?q=, qui la remonte) retrouve le dernier voyage : trajet posé, aperçu ouvert.
  // La phrase de l'adresse : la même que le voyage déjà tracé (retour arrière, rechargement de l'adresse réécrite),
  // le trajet restauré suffit. Une nouvelle phrase de voyage l'emporte toujours : rien n'est restauré, l'aperçu part
  // de zéro, l'adresse prend la nouvelle phrase. Une autre phrase (« C'est qui ? ») se pose sur le trajet restauré,
  // et l'adresse garde la phrase du dernier voyage.
  const fresh = Boolean(start) && start !== drawnPhrase && isVoyagePhrase(start);
  const previous = state.lastPlan?.plan;
  if (previous?.tracks?.length && !fresh) {
    const ids = routePrefix(previous.tracks, previous.tracks.length - 1);
    Promise.resolve(map?.showRoute?.(ids, { ghost: false, animate: false, fit: true })).catch(() => {});
    listView.done(previous);
  }
  if (fresh) {
    send(start);
    history.replaceState(history.state, '', voyageHash(start));
  } else if (start && start !== drawnPhrase) {
    send(start);
    history.replaceState(history.state, '', voyageHash(drawnPhrase));
  }
  return () => {
    cancelVoyage();
    viewSeq++;
    clearTimeout(queueTimer);
    for (const off of offs) if (typeof off === "function") off();
    window.removeEventListener('map:select', onSelect);
    insetsWatch?.disconnect();
    map?.destroy?.();
    delete window.agentVoyage;
  };
}

// Page « Voyage » de la réplique Deezer (#/voyage, socle #10) : l'agent du voyage dans l'appli.
// Contrat du socle : mount(root, dz) remplit #lot-root et renvoie le démontage (track1/public/socle/README.md).
// La carte du lot carte (#6) se monte dans la page, la file du voyage se dessine à droite, puis elle part
// dans la vraie file d'attente (dz.queue) et le lecteur en grand s'ouvre. La voix (#15) est facultative.
import { ask, state } from './agent.js';
import { animate as voyageAnimate, cancel as cancelVoyage } from './voyage.js';

const FIL_ROUGE = 'Je pars de Paris et je rejoins mes potes à São Paulo. Fais-moi une playlist pour le voyage.';
const PHRASES = [
  { id: 'phrase-voyage', label: 'Le voyage à São Paulo', text: FIL_ROUGE },
  { id: 'phrase-qui', label: "C'est qui ?", text: "C'est qui ?" },
  { id: 'phrase-pourquoi', label: 'Pourquoi ce son ?', text: 'Pourquoi ce son ?' },
];
// Caméra du trajet sur la galaxie (lot carte #6) : A cadre tout puis dessine, B suit la tête du trajet,
// C plonge sur chaque escale. Réglable dans l'adresse : #/voyage?camera=A.
const ROUTE_CAMERA = 'B';
// La file du voyage remplace la file d'attente un instant après la fin du tracé (le son en cours n'est pas coupé net).
// Le lecteur en grand ne s'ouvre plus : la suite de la démo se joue sur cette page (« c'est qui ? », « Voir la playlist »).
const QUEUE_DELAY_MS = 1800;
const FOLLOW_IDLE_MS = 5000;
const voyageTitle = (plan) => {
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
function createTracks(dz) {
  const cache = new Map();
  const full = (t) => {
    const key = String(t.id);
    if (!cache.has(key)) {
      const fallback = { id: t.id, title: t.title, artist: { id: t.artistId, name: t.artist } };
      cache.set(key, dz.data.api(`track/${t.id}`).then((raw) => (raw?.id ? {
        id: raw.id, title: raw.title, duration: raw.duration, preview: raw.preview,
        artist: { id: raw.artist?.id ?? t.artistId, name: raw.artist?.name ?? t.artist },
        album: { id: raw.album?.id, title: raw.album?.title ?? '', md5: raw.album?.md5_image ?? raw.md5_image ?? '' },
      } : fallback)).catch(() => fallback));
    }
    return cache.get(key);
  };
  return { full, all: (tracks) => Promise.all(tracks.map(full)) };
}

export async function mount(root, dz) {
  loadStyles();
  // Modules facultatifs chargés AVANT de poser #map : à son premier import, /map/map.js monte d'office
  // une carte dans tout élément #map présent, et on en aurait deux l'une sur l'autre.
  const [mapModule, voiceModule] = await Promise.all([optional('/map/map.js'), optional('/voice/voice.js')]);
  root.innerHTML = `
    <div class="voyage-page">
      <header class="voyage-page__head">
        <div>
          <p class="voyage-page__eyebrow">Voyage</p>
          <h2 class="voyage-page__title">Dis d'où tu pars, je trace la route en musique</h2>
        </div>
      </header>
      <form class="voyage-page__form" autocomplete="off">
        <label class="sr-only" for="agent-input">Ce que tu dis à l'agent</label>
        <input id="agent-input" class="voyage-page__input" type="text" placeholder="Je pars de Paris et je rejoins mes potes à São Paulo">
        <button class="voyage-page__send" type="submit">Tracer</button>
      </form>
      <div class="voyage-page__phrases" role="group" aria-label="Phrases de la démo"></div>
      <p class="voyage-page__said" aria-live="polite"></p>
      <div class="voyage-page__stage">
        <section id="map" class="voyage-page__map" aria-label="Galaxie d'artistes"></section>
        <aside id="playlist" class="voyage-page__playlist" aria-label="Playlist du voyage"></aside>
      </div>
    </div>`;
  const $ = (sel) => root.querySelector(sel);
  const said = $('.voyage-page__said');

  // Carte : la page monte la sienne (createMap) ; on la détruit au démontage.
  let map = null;
  if (mapModule?.createMap) {
    map = mapModule.createMap($('#map'));
  } else {
    $('#map').innerHTML = '<p class="voyage-page__empty">La galaxie du lot carte n\'est pas servie.</p>';
  }

  // Voix : le micro est le bouton agent du socle ; le lot voix (/voice/socle.js) remet ce qu'il entend sur cette
  // page à window.agentVoyage.send. Ici, la voix sert à parler, à comprendre et à ouvrir la fiche.
  const voice = voiceModule?.voice ?? window.voice;
  const sayText = (text) => { said.textContent = text; };
  const speaker = {
    ...(voice ?? {}),
    understand: voice?.understand?.bind(voice),
    openFiche: voice?.openFiche?.bind(voice),
    say: (text) => { sayText(text); return voice?.say ? voice.say(text) : undefined; },
  };

  // Lecteur : le plan passe des identifiants, l'appli veut des titres complets.
  const tracks = createTracks(dz);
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
        dz.queue(full, { play: true, startIndex: 0 });
      }, QUEUE_DELAY_MS);
    },
  };
  // La liste du voyage : l'aperçu de playlist du socle (dz.ui.playlistPreview), titres révélés au rythme du trait.
  // Défilement : la liste du socle défile seule ; elle ne suit le dernier titre apparu que si l'auditeur n'a pas
  // touché à la liste depuis 5 s, et seulement vers le bas, sans jamais le ramener de force.
  const column = $('#playlist');
  let lastTouch = -Infinity;
  const touched = () => { lastTouch = Date.now(); };
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) column.addEventListener(type, touched, { passive: true });
  let rows = [];
  let shown = -1;
  let viewSeq = 0;
  const reveal = (row) => {
    if (!row || !row.hidden) return;
    row.hidden = false;
    row.classList.add('voyage-in');
    const box = row.closest('.pl-mini__list');
    if (!box || Date.now() - lastTouch < FOLLOW_IDLE_MS) return;
    const below = row.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
    if (below > 0) box.scrollBy({ top: below + 8, behavior: 'smooth' });
  };
  const listView = {
    async start(plan) {
      const mine = ++viewSeq;
      shown = -1;
      rows = [];
      column.dataset.voyage = 'trace';
      const items = plan.tracks ?? [];
      const full = await tracks.all(items);
      if (mine !== viewSeq) return;
      const preview = dz.ui.playlistPreview({ title: voyageTitle(plan), tracks: full, numbered: true, badge: (t, i) => items[i]?.stop ?? '' });
      // Un titre cliqué dans la liste devient la cible de « C'est qui ? » et « Pourquoi ce son ? ».
      preview.addEventListener('click', (ev) => {
        const t = items[Number(ev.target.closest?.('.track')?.dataset.index)];
        if (t) state.lastSelect = { artistId: t.artistId, trackId: t.id, at: Date.now() };
      }, true);
      rows = [...preview.querySelectorAll('.track')];
      rows.forEach((row, i) => { row.hidden = i > shown; });
      column.replaceChildren(preview);
      if (column.dataset.voyage === 'done') rows.forEach(reveal);
    },
    reveal(i) {
      shown = Math.max(shown, i);
      reveal(rows[i]);
    },
    done() {
      shown = Infinity;
      rows.forEach(reveal);
      column.dataset.voyage = 'done';
    },
  };

  const animate = (plan, env) => {
    root.querySelector('.voyage-page__open')?.remove(); // un nouveau voyage efface le bouton du précédent
    const list = plan?.tracks ?? [];
    tracks.all(list); // les extraits se chargent pendant le tracé
    // Un son joue à chaque étape : si rien ne joue, le son d'arrivée (le son fredonné) accompagne le tracé.
    if (!dz.isPlaying() && list.length) tracks.full(list[list.length - 1]).then((t) => dz.play(t));
    const run = voyageAnimate(plan, { ...env, camera, ...(dz.ui?.playlistPreview ? { view: listView } : {}) });
    const phrase = lastPhrase;
    run.then((done) => { if (done) offerPlaylist(plan, phrase); });
    return run;
  };

  // « Voir la playlist » : le voyage devient une vraie playlist de la réplique (dz.playlists, socle #10).
  // Tant que l'API manque, le bouton n'apparaît pas. Un seul enregistrement par voyage, même après plusieurs clics.
  function offerPlaylist(plan, phrase) {
    const api = dz.playlists;
    const head = root.querySelector('.voyage-page__head');
    if (typeof api?.create !== 'function' || typeof api?.open !== 'function' || !head) return;
    head.querySelector('.voyage-page__open')?.remove();
    const title = voyageTitle(plan);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'voyage-page__open';
    button.id = 'voyage-playlist';
    button.textContent = 'Voir la playlist';
    let created = null;
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        created ||= await api.create({ title, tracks: await tracks.all(plan.tracks ?? []), sub: phrase, kind: 'voyage' });
        api.open(created.id);
      } catch (err) {
        console.warn('[voyage] playlist non créée', err);
      } finally {
        button.disabled = false;
      }
    });
    head.append(button); // dans l'en-tête de la page : toujours visible, même quand la file a défilé
  }

  // Ce qui joue : le son fredonné devient l'arrivée du voyage. Un titre en pause ne compte pas.
  const asCurrent = (t) => (t ? { id: t.id, title: t.title, artist: t.artist?.name, artistId: t.artist?.id } : null);
  const syncCurrent = () => { state.current = dz.isPlaying() ? asCurrent(dz.current()) : null; };
  const offs = [
    dz.on('track', (t) => {
      if (dz.isPlaying()) state.current = asCurrent(t);
      window.dispatchEvent(new CustomEvent('track:change', { detail: { id: t?.id } }));
    }),
    dz.on('play', syncCurrent),
    dz.on('ended', (t) => window.dispatchEvent(new CustomEvent('track:end', { detail: { id: t?.id } }))),
  ];
  const onSelect = (ev) => { if (ev?.detail) state.lastSelect = { ...ev.detail, at: Date.now() }; };
  window.addEventListener('map:select', onSelect);

  function send(text) {
    const clean = String(text ?? '').trim();
    if (!clean) return null;
    syncCurrent();
    lastPhrase = clean;
    sayText(`« ${clean} »`);
    root.dataset.agentBusy = 'true';
    const pending = ask(clean, { map, player, voice: speaker, animate, onThinking: () => sayText(`« ${clean} » · je réfléchis…`) });
    pending.catch((err) => console.warn('[voyage]', err)).finally(() => { root.dataset.agentBusy = 'false'; });
    return pending;
  }

  $('.voyage-page__form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const input = $('#agent-input');
    send(input.value);
    input.value = '';
  });
  const phrases = $('.voyage-page__phrases');
  for (const p of PHRASES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = p.id;
    b.className = 'voyage-page__chip';
    b.textContent = p.label;
    b.addEventListener('click', () => send(p.text));
    phrases.append(b);
  }

  // ?dire=… dans l'adresse de la page (#/voyage?dire=…) lance la phrase à l'ouverture.
  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const start = params.get('dire');
  if (start) send(start);

  window.agentVoyage = { send, state };
  return () => {
    cancelVoyage();
    clearTimeout(queueTimer);
    for (const off of offs) off();
    window.removeEventListener('map:select', onSelect);
    map?.destroy?.();
    delete window.agentVoyage;
  };
}

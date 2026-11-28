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
// Le trajet reste à l'écran un instant, cadré en entier, avant que le lecteur en grand ne s'ouvre.
const QUEUE_DELAY_MS = 1800;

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

// La barre de voix du lot voix pose ses écouteurs de clavier sur le document : on ne la monte qu'une fois
// et on la déplace d'une visite à l'autre de la page.
let voiceHost = null;
let sendHeard = null; // la page ouverte reçoit ce que la voix a entendu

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
        <div id="voice" class="voyage-page__voice" aria-live="polite"></div>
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
        <aside id="playlist" class="voyage-page__playlist" aria-label="File du voyage"></aside>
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

  // Voix : la vraie si le lot voix est servi ; sinon la phrase s'affiche sous le champ.
  const voice = voiceModule?.voice ?? window.voice;
  const sayText = (text) => { said.textContent = text; };
  if (voice?.mount) {
    if (!voiceHost) {
      voiceHost = document.createElement('div');
      voiceHost.className = 'voyage-page__voicebar';
      voice.mount(voiceHost, { onHeard: (heard) => sendHeard?.(heard?.text ?? '') });
    }
    $('#voice').append(voiceHost);
  }
  const speaker = {
    ...(voice ?? {}),
    understand: voice?.understand?.bind(voice),
    openFiche: voice?.openFiche?.bind(voice),
    say: (text) => { sayText(text); return voice?.say ? voice.say(text) : undefined; },
  };

  // Lecteur : le plan passe des identifiants, l'appli veut des titres complets.
  const tracks = createTracks(dz);
  let queueTimer = 0;
  const player = {
    play: async (id) => {
      const t = state.lastPlan?.plan?.tracks?.find((x) => String(x.id) === String(id));
      if (t) dz.play(await tracks.full(t));
    },
    queue: async (ids) => {
      const list = (state.lastPlan?.plan?.tracks ?? []).filter((t) => ids.some((id) => String(id) === String(t.id)));
      const full = await tracks.all(list);
      clearTimeout(queueTimer);
      queueTimer = setTimeout(() => {
        dz.queue(full, { play: true, startIndex: 0 });
        dz.openQueue();
      }, QUEUE_DELAY_MS);
    },
  };
  const animate = (plan, env) => {
    const list = plan?.tracks ?? [];
    tracks.all(list); // les extraits se chargent pendant le tracé
    // Un son joue à chaque étape : si rien ne joue, le son d'arrivée (le son fredonné) accompagne le tracé.
    if (!dz.isPlaying() && list.length) tracks.full(list[list.length - 1]).then((t) => dz.play(t));
    return voyageAnimate(plan, env);
  };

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
  const start = new URLSearchParams(location.hash.split('?')[1] ?? '').get('dire');
  if (start) send(start);

  sendHeard = send;
  window.agentVoyage = { send, state };
  return () => {
    cancelVoyage();
    clearTimeout(queueTimer);
    for (const off of offs) off();
    window.removeEventListener('map:select', onSelect);
    voiceHost?.remove();
    sendHeard = null;
    map?.destroy?.();
    delete window.agentVoyage;
  };
}

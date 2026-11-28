// Animation du voyage (lot trajet) : puces d'intention, file qui se remplit dans
// #playlist, trajet qui se dessine sur la carte étoile par étoile.
// Ne coupe jamais la musique : aucun player.play pendant l'animation.
// Aucun accès au DOM à l'import ; le document et les coutures viennent de env.

const ROLE_LABEL = { from: 'Départ', via: 'Escale', to: 'Arrivée' };

let active = null; // animation en cours : { cancel }
let lastRoute = null; // dernier trajet dessiné, montré en fantôme au suivant

const win = (env) => env.window ?? (typeof window !== 'undefined' ? window : undefined);
const doc = (env) => env.document ?? (typeof document !== 'undefined' ? document : undefined);
const seam = (env, key) => env[key] ?? win(env)?.[key];

function call(fn, ...args) {
  try {
    const r = fn?.(...args);
    if (r && typeof r.catch === 'function') r.catch((err) => console.warn('[voyage]', err));
    return r;
  } catch (err) {
    console.warn('[voyage]', err);
    return undefined;
  }
}

function el(d, tag, className, text) {
  const node = d.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}

// Le panneau du voyage vit en tête de #playlist ; on le crée s'il manque.
export function ensurePanel(env = {}) {
  const d = doc(env);
  if (!d) return null;
  let host = d.getElementById('playlist');
  if (!host) {
    host = el(d, 'aside');
    host.id = 'playlist';
    d.body.append(host);
  }
  let panel = host.querySelector('.voyage');
  if (!panel) {
    panel = el(d, 'section', 'voyage');
    panel.setAttribute('aria-label', 'Voyage en cours');
    host.prepend(panel);
  }
  return panel;
}

export function showError(message, env = {}) {
  const panel = ensurePanel(env);
  if (!panel) return;
  const d = doc(env);
  let box = panel.querySelector('.voyage-error');
  if (!box) {
    box = el(d, 'p', 'voyage-error');
    box.setAttribute('role', 'alert');
    panel.prepend(box);
  }
  box.textContent = message;
}

// Artistes du trajet jusqu'à l'index i, sans doublon consécutif.
export function routePrefix(tracks, i) {
  const ids = [];
  for (const t of tracks.slice(0, i + 1)) if (t.artistId != null && ids.at(-1) !== t.artistId) ids.push(t.artistId);
  return ids;
}

export function cancel() {
  active?.cancel();
  active = null;
}

export function animate(plan, env = {}) {
  cancel();
  const d = doc(env);
  const w = win(env);
  const tracks = Array.isArray(plan?.tracks) ? plan.tracks : [];
  const stepMs = env.stepMs ?? 700;
  const timers = new Set();
  const offs = [];
  let finish;
  let cancelled = false;
  const done = new Promise((res) => (finish = res));
  const self = {
    cancel() {
      cancelled = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      for (const off of offs) off();
      finish(false);
    },
  };
  active = self;
  const later = (fn, ms) => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (!cancelled) fn();
    }, ms);
    timers.add(t);
  };
  const on = (name, fn) => {
    if (!w?.addEventListener) return;
    w.addEventListener(name, fn);
    offs.push(() => w.removeEventListener(name, fn));
  };

  call(seam(env, 'stubs')?.setPoints, tracks);

  // Rendu du panneau : puces, état, file.
  const panel = ensurePanel(env);
  let list = null;
  let status = null;
  const rows = new Map();
  if (panel && d) {
    panel.replaceChildren();
    const chips = el(d, 'div', 'voyage-chips');
    (plan.stops ?? []).forEach((stop, i) => {
      if (i) chips.append(el(d, 'span', 'voyage-arrow', '›'));
      const chip = el(d, 'span', `voyage-chip voyage-chip--${stop.role}`);
      chip.append(el(d, 'small', 'voyage-chip-role', ROLE_LABEL[stop.role] ?? stop.role), el(d, 'span', 'voyage-chip-label', stop.label ?? stop.query));
      chips.append(chip);
    });
    status = el(d, 'p', 'voyage-status', 'Je trace le trajet sur la galaxie…');
    status.setAttribute('aria-live', 'polite');
    list = el(d, 'ol', 'voyage-queue');
    panel.append(chips, status, list);
  }

  const ids = tracks.map((t) => t.id);
  let nextIndex = 0; // prochain titre de la file à jouer quand le son en cours finit

  const playAt = (i) => {
    const t = tracks[i];
    if (!t) return;
    nextIndex = i + 1;
    call(seam(env, 'player')?.play?.bind(seam(env, 'player')), t.id);
    call(seam(env, 'map')?.flyTo?.bind(seam(env, 'map')), t.artistId);
    call(env.select, { artistId: t.artistId, trackId: t.id });
  };

  const addRow = (t, i) => {
    if (!list) return;
    const li = el(d, 'li', 'voyage-track');
    li.dataset.trackId = String(t.id);
    li.dataset.artistId = String(t.artistId);
    if (t.underground) li.classList.add('voyage-track--underground');
    if (t.stop) li.classList.add('voyage-track--stop');
    const main = el(d, 'button', 'voyage-track-main');
    main.type = 'button';
    main.append(el(d, 'span', 'voyage-index', String(i + 1).padStart(2, '0')));
    const text = el(d, 'span', 'voyage-text');
    const top = el(d, 'span', 'voyage-line');
    top.append(el(d, 'span', 'voyage-title', t.title ?? ''));
    if (t.stop) top.append(el(d, 'span', 'voyage-stop', t.stop));
    text.append(top, el(d, 'span', 'voyage-artist', t.artist ?? ''));
    if (t.why) text.append(el(d, 'small', 'voyage-why', t.why));
    main.append(text);
    main.addEventListener('click', () => playAt(i));
    li.append(main);
    if (t.underground) {
      const side = el(d, 'span', 'voyage-side');
      side.append(el(d, 'span', 'voyage-badge', 'underground'));
      const who = el(d, 'button', 'voyage-who', "c'est qui ?");
      who.type = 'button';
      who.dataset.artistId = String(t.artistId);
      who.addEventListener('click', (ev) => {
        ev.stopPropagation();
        call(env.select, { artistId: t.artistId, trackId: t.id });
        call(seam(env, 'map')?.flyTo?.bind(seam(env, 'map')), t.artistId);
        call(seam(env, 'openFiche'), t.artistId);
      });
      side.append(who);
      li.append(side);
    }
    list.append(li);
    rows.set(String(t.id), li);
    requestFrame(w, () => li.classList.add('is-in'));
  };

  on('track:change', (ev) => {
    const id = String(ev?.detail?.id);
    for (const [key, li] of rows) li.setAttribute('aria-current', key === id ? 'true' : 'false');
  });

  const end = () => {
    if (status) status.textContent = `${tracks.length} titres${plan.minutes ? `, environ ${plan.minutes} minutes` : ''}. La file démarre à la fin du son en cours.`;
    panel?.classList.add('is-done');
    const player = seam(env, 'player');
    if (typeof player?.queue === 'function') {
      call(player.queue.bind(player), ids);
    } else {
      // Pas de file côté lecteur : on enchaîne nous-mêmes à chaque fin de titre.
      on('track:end', (ev) => {
        const idx = ids.findIndex((id) => String(id) === String(ev?.detail?.id));
        const next = idx >= 0 ? idx + 1 : nextIndex;
        if (next < tracks.length) playAt(next);
      });
    }
    finish(true);
  };

  if (lastRoute?.length) call(seam(env, 'map')?.showRoute?.bind(seam(env, 'map')), lastRoute, { ghost: true });

  let i = 0;
  const tick = () => {
    const t = tracks[i];
    addRow(t, i);
    const prefix = routePrefix(tracks, i);
    lastRoute = prefix;
    const map = seam(env, 'map');
    call(map?.showRoute?.bind(map), prefix, { ghost: false });
    call(map?.flyTo?.bind(map), t.artistId);
    i++;
    if (i < tracks.length) later(tick, stepMs);
    else end();
  };
  if (tracks.length) later(tick, env.firstDelayMs ?? 300);
  else end();

  return done;
}

function requestFrame(w, fn) {
  if (w?.requestAnimationFrame) w.requestAnimationFrame(() => w.requestAnimationFrame(fn));
  else fn();
}

// Animation du voyage (lot trajet) : puces d'intention, file qui se remplit dans
// #playlist, trajet qui se dessine sur la carte étoile par étoile.
// Ne coupe jamais la musique : aucun player.play pendant l'animation.
// Aucun accès au DOM à l'import ; le document et les coutures viennent de env.

const ROLE_LABEL = { from: 'Départ', via: 'Escale', to: 'Arrivée' };
const TOTAL_MS = 11000;

let active = null; // animation en cours : { cancel }

const win = (env) => env.window ?? (typeof window !== 'undefined' ? window : undefined);
const doc = (env) => env.document ?? (typeof document !== 'undefined' ? document : undefined);
const seam = (env, key) => env[key] ?? win(env)?.[key];

// Fiche : voice.openFiche(artistId, { why }) en priorité (lot voix), sinon window.openFiche.
function openFicheFor(env, artistId, why) {
  const voice = seam(env, 'voice');
  const opts = why ? { why } : {};
  if (typeof voice?.openFiche === 'function') return voice.openFiche(artistId, opts);
  return seam(env, 'openFiche')?.(artistId, opts);
}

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

// Écarts entre l'entrée de deux titres, proportionnels à la distance entre leurs étoiles (total = totalMs).
export function arrivalGaps(tracks, totalMs, minGap = 120) {
  const pos = tracks.map((t) => [Number(t.x) || 0, Number(t.y) || 0]);
  const steps = pos.slice(1).map((p, k) => Math.hypot(p[0] - pos[k][0], p[1] - pos[k][1]));
  const length = steps.reduce((a, b) => a + b, 0);
  if (!length) return steps.map(() => totalMs / Math.max(steps.length, 1));
  const gaps = steps.map((d) => Math.max(minGap, (d / length) * totalMs));
  const scale = totalMs / gaps.reduce((a, b) => a + b, 0); // les écarts minimaux sont repris sur les autres
  return gaps.map((g) => Math.max(minGap * Math.min(1, scale), g * scale));
}

export function animate(plan, env = {}) {
  cancel();
  const d = doc(env);
  const w = win(env);
  const tracks = Array.isArray(plan?.tracks) ? plan.tracks : [];
  // Le trajet entier se dessine en 11 s environ (24 titres : un toutes les 460 ms).
  const stepMs = env.stepMs ?? Math.min(700, Math.max(250, Math.round(TOTAL_MS / Math.max(tracks.length, 1))));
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

  // byUser : un clic sur la file compte comme une sélection (cible de « c'est qui ? »),
  // l'enchaînement automatique à la fin d'un son, non.
  const playAt = (i, byUser = false) => {
    const t = tracks[i];
    if (!t) return;
    nextIndex = i + 1;
    call(seam(env, 'player')?.play?.bind(seam(env, 'player')), t.id);
    call(seam(env, 'map')?.flyTo?.bind(seam(env, 'map')), t.artistId);
    if (byUser) call(env.select, { artistId: t.artistId, trackId: t.id });
  };

  // La file défile en continu vers le dernier titre (une image sur deux pas), au lieu d'un saut par titre.
  const host = list?.closest?.('#playlist') ?? list?.parentElement;
  let scrolling = 0;
  const follow = () => {
    if (!host || !w?.requestAnimationFrame || scrolling) return;
    const step = () => {
      const target = host.scrollHeight - host.clientHeight;
      const gap = target - host.scrollTop;
      if (cancelled || Math.abs(gap) < 1) { scrolling = 0; return; }
      host.scrollTop += gap * 0.12;
      scrolling = w.requestAnimationFrame(step);
    };
    scrolling = w.requestAnimationFrame(step);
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
    main.addEventListener('click', () => playAt(i, true));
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
        call(openFicheFor, env, t.artistId, t.why);
      });
      side.append(who);
      li.append(side);
    }
    list.append(li);
    rows.set(String(t.id), li);
    requestFrame(w, () => li.classList.add('is-in'));
    follow();
  };

  // Dès le début : si le son en cours finit pendant l'animation, la file prend le relais
  // avec les titres déjà affichés. Une fois la file confiée au lecteur (player.queue), on s'efface.
  let queued = false;
  on('track:end', (ev) => {
    if (queued) return;
    const idx = ids.findIndex((id) => String(id) === String(ev?.detail?.id));
    const next = idx >= 0 ? idx + 1 : nextIndex;
    if (next < rows.size || (next < tracks.length && !list)) playAt(next);
  });

  on('track:change', (ev) => {
    const id = String(ev?.detail?.id);
    for (const [key, li] of rows) li.setAttribute('aria-current', key === id ? 'true' : 'false');
  });

  // env.camera ('A', 'B' ou 'C') : la carte (#6) dessine tout le trajet en un appel et mène la caméra elle-même,
  // au rythme de la file. Sans caméra : un préfixe par titre, sans animation, puis un cadrage final.
  const camera = env.camera;
  const end = () => {
    const map = seam(env, 'map');
    if (tracks.length && !camera) call(map?.showRoute?.bind(map), routePrefix(tracks, tracks.length - 1), { ghost: false, animate: false, fit: true });
    if (status) status.textContent = `${tracks.length} titres${plan.minutes ? `, environ ${plan.minutes} minutes` : ''}. La file démarre à la fin du son en cours.`;
    panel?.classList.add('is-done');
    const player = seam(env, 'player');
    if (typeof player?.queue === 'function') {
      queued = true;
      call(player.queue.bind(player), ids);
    }
    finish(true);
  };

  // La carte (lot #6) anime chaque showRoute depuis zéro : on lui passe chaque préfixe sans animation,
  // le dévoilement vient de la cadence des titres. À la fin, un cadrage sur tout le trajet.
  // Avec une caméra, la carte avance le trait à vitesse constante le long du trajet : chaque titre entre dans
  // la file quand le trait atteint son étoile (part de la longueur parcourue), avec 120 ms au moins entre deux.
  const delays = camera ? arrivalGaps(tracks, stepMs * tracks.length) : tracks.map(() => stepMs);
  let i = 0;
  const tick = () => {
    const t = tracks[i];
    addRow(t, i);
    if (!camera) {
      const map = seam(env, 'map');
      call(map?.showRoute?.bind(map), routePrefix(tracks, i), { ghost: false, animate: false });
      call(map?.flyTo?.bind(map), t.artistId);
    }
    i++;
    if (i < tracks.length) later(tick, delays[i - 1]);
    else end();
  };
  if (tracks.length && camera) {
    const map = seam(env, 'map');
    // Caméra B (recommandée par le lot carte) : la carte vole d'abord au départ (1 à 1,6 s), puis dessine au
    // rythme de la file ; la file part donc 1,2 s après. focus ne sert qu'à la caméra C (les escales).
    const focus = camera === 'C' ? tracks.filter((t) => t.stop).map((t) => t.artistId) : undefined;
    call(map?.showRoute?.bind(map), routePrefix(tracks, tracks.length - 1), { ghost: false, camera, ...(focus ? { focus } : {}), duration: stepMs * tracks.length });
  }
  if (tracks.length) later(tick, env.firstDelayMs ?? (camera ? 1200 : 300));
  else end();

  return done;
}

function requestFrame(w, fn) {
  if (w?.requestAnimationFrame) w.requestAnimationFrame(() => w.requestAnimationFrame(fn));
  else fn();
}

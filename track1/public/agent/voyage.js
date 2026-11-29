// Animation du voyage (lot trajet) : le trajet se dessine sur la carte et la liste du voyage (env.view, l'aperçu
// de playlist du socle sur la page Voyage) montre chaque titre quand le trait atteint son étoile.
// Ne coupe jamais la musique : aucun player.play pendant l'animation.
// Aucun accès au DOM à l'import ; le document et les coutures viennent de env.

const TOTAL_MS = 11000;

let active = null; // animation en cours : { cancel }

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
  const w = win(env);
  const tracks = Array.isArray(plan?.tracks) ? plan.tracks : [];
  const view = env.view; // la liste affichée (page Voyage : l'aperçu de playlist du socle) ; facultative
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

  call(view?.start?.bind(view), plan);
  const ids = tracks.map((t) => t.id);
  let shown = 0; // titres déjà apparus dans la liste

  // Si le son en cours finit pendant le tracé, la suite du voyage déjà apparue prend le relais.
  // Une fois la file confiée au lecteur (player.queue), on s'efface.
  let queued = false;
  on('track:end', (ev) => {
    if (queued) return;
    const idx = ids.findIndex((id) => String(id) === String(ev?.detail?.id));
    const next = idx >= 0 ? idx + 1 : 0;
    if (next < shown) call(seam(env, 'player')?.play?.bind(seam(env, 'player')), tracks[next].id);
  });

  // env.camera ('A', 'B' ou 'C') : la carte (#6) dessine tout le trajet en un appel et mène la caméra elle-même,
  // au rythme de la liste. Sans caméra : un préfixe par titre, sans animation, puis un cadrage final.
  const camera = env.camera;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    const map = seam(env, 'map');
    if (tracks.length && !camera) call(map?.showRoute?.bind(map), routePrefix(tracks, tracks.length - 1), { ghost: false, animate: false, fit: true });
    call(view?.done?.bind(view), plan);
    const player = seam(env, 'player');
    if (typeof player?.queue === 'function') {
      queued = true;
      call(player.queue.bind(player), ids);
    }
    finish(true);
  };

  // Avec une caméra, la carte avance le trait à vitesse constante le long du trajet : chaque titre apparaît quand
  // le trait atteint son étoile (part de la longueur parcourue), avec 120 ms au moins entre deux.
  const delays = camera ? arrivalGaps(tracks, stepMs * tracks.length) : tracks.map(() => stepMs);
  let i = 0;
  const tick = () => {
    const t = tracks[i];
    call(view?.reveal?.bind(view), i, t);
    shown = i + 1;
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
    // Caméra B (recommandée par le lot carte) : la carte vole d'abord au départ (1 à 1,6 s), puis dessine ;
    // la liste part donc 1,2 s après. focus ne sert qu'à la caméra C (les escales).
    const focus = camera === 'C' ? tracks.filter((t) => t.stop).map((t) => t.artistId) : undefined;
    call(map?.showRoute?.bind(map), routePrefix(tracks, tracks.length - 1), { ghost: false, camera, ...(focus ? { focus } : {}), duration: stepMs * tracks.length });
  }
  // Avec la couture d'avance du trait (env.progress, 0 à 1 ou null avant le dessin) et la position de chaque titre
  // sur la courbe (env.stops, part de la longueur), chaque titre entre quand le trait atteint son étape. Si l'avance
  // ne vient pas dans les 4 s, la cadence au minuteur reprend.
  const follow = camera && typeof env.progress === 'function' && Array.isArray(env.stops) && env.stops.length === tracks.length;
  if (tracks.length && follow) {
    const t0 = Date.now();
    // Garde-fou au minuteur, indépendant du rendu : à la durée prévue + 1,5 s, toutes les lignes sont là et le
    // voyage est fini, même si aucune image n'a été dessinée (Chromium sans écran, onglet en arrière-plan).
    later(() => {
      while (i < tracks.length) { call(view?.reveal?.bind(view), i, tracks[i]); shown = ++i; }
      end();
    }, (env.leadMs ?? 1200) + stepMs * tracks.length + 1500);
    const poll = () => {
      if (cancelled) return;
      const p = env.progress(stepMs * tracks.length);
      if (p == null && i === 0 && Date.now() - t0 > 4000) return later(tick, 0); // repli : la cadence au minuteur
      while (p != null && i < tracks.length && env.stops[i] <= p + 1e-6) {
        call(view?.reveal?.bind(view), i, tracks[i]);
        shown = ++i;
      }
      if (i >= tracks.length) return end();
      if (!ended) later(poll, 40);
    };
    later(poll, 0);
  } else if (tracks.length) later(tick, env.firstDelayMs ?? (camera ? 1200 : 300));
  else end();

  return done;
}

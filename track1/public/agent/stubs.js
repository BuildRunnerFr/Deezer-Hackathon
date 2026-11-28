// Faux des autres lots pour la page de dev : carte, lecteur, voix, fiche.
// Chaque faux ne s'installe que si la vraie globale manque.
// Module navigateur uniquement (effets au chargement).

const COLORS = {
  bg: '#0A090D',
  purple: '#A238FF',
  purple300: '#D09AFF',
  teal: '#96F9F3',
  acid: '#FCFF60',
  orange: '#FF673D',
  white: '#FFFFFF',
  mute: 'rgba(255, 255, 255, 0.60)',
};

const tracksById = new Map();
const points = new Map(); // artistId -> { x, y, name, trackId, underground, stop }

function hash(value) {
  let h = 2166136261;
  for (const c of String(value)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967295;
}

export function setPoints(tracks = []) {
  for (const t of tracks) {
    tracksById.set(String(t.id), t);
    const prev = points.get(t.artistId);
    points.set(t.artistId, {
      x: Number.isFinite(t.x) ? t.x : hash(`${t.artistId}x`),
      y: Number.isFinite(t.y) ? t.y : hash(`${t.artistId}y`),
      name: t.artist ?? prev?.name ?? `Artiste ${t.artistId}`,
      trackId: t.id,
      underground: Boolean(t.underground || prev?.underground),
      stop: t.stop ?? prev?.stop,
    });
  }
  fakeMap?.draw();
}

// ---------------------------------------------------------------------------
// Faux map : canvas dans #map, étoiles du plan, trajet, vol de caméra simple.

let fakeMap = null;

function createFakeMap() {
  const host = document.getElementById('map');
  if (!host) return null;
  const canvas = document.createElement('canvas');
  canvas.className = 'stub-map';
  canvas.setAttribute('aria-label', 'Galaxie d’artistes (faux de dev)');
  host.append(canvas);
  const ctx = canvas.getContext('2d');
  const dust = Array.from({ length: 260 }, (_, i) => ({ x: hash(`d${i}x`), y: hash(`d${i}y`), r: 0.4 + hash(`d${i}r`) * 1.2, a: 0.15 + hash(`d${i}a`) * 0.5 }));
  let route = [];
  let ghost = [];
  let focus = null;
  const cam = { x: 0.5, y: 0.5, zoom: 1 };
  let flight = null;

  function bounds() {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points.values()) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    if (!Number.isFinite(minX)) return { minX: 0, minY: 0, w: 1, h: 1 };
    return { minX, minY, w: Math.max(maxX - minX, 1e-6), h: Math.max(maxY - minY, 1e-6) };
  }

  function size() {
    const dpr = window.devicePixelRatio || 1;
    const w = host.clientWidth || 600;
    const h = host.clientHeight || 400;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    return { w, h, dpr };
  }

  // Coordonnées monde normalisées (0..1) -> écran.
  function project(p, b, w, h) {
    const nx = (p.x - b.minX) / b.w;
    const ny = (p.y - b.minY) / b.h;
    const scale = Math.min(w, h) * 0.8 * cam.zoom;
    return { x: w / 2 + (nx - cam.x) * scale * (w / Math.min(w, h)) * 0.9, y: h / 2 + (ny - cam.y) * scale };
  }

  function polyline(ids, b, w, h, style) {
    const pts = ids.map((id) => points.get(id)).filter(Boolean).map((p) => project(p, b, w, h));
    if (pts.length < 2) return;
    ctx.save();
    Object.assign(ctx, style);
    if (style.dash) ctx.setLineDash(style.dash);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], c = pts[i];
      const mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2 - Math.hypot(c.x - a.x, c.y - a.y) * 0.12;
      ctx.quadraticCurveTo(mx, my, c.x, c.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    const { w, h, dpr } = size();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, w, h);
    for (const s of dust) {
      ctx.fillStyle = `rgba(255,255,255,${s.a})`;
      ctx.beginPath();
      ctx.arc(((s.x - cam.x * 0.08) % 1 + 1) % 1 * w, ((s.y - cam.y * 0.08) % 1 + 1) % 1 * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    const b = bounds();
    polyline(ghost, b, w, h, { strokeStyle: 'rgba(255,255,255,0.28)', lineWidth: 2, dash: [6, 8] });
    polyline(route, b, w, h, { strokeStyle: COLORS.purple, lineWidth: 3.5, shadowColor: COLORS.purple, shadowBlur: 18, lineCap: 'round', lineJoin: 'round' });
    const onRoute = new Set(route);
    ctx.font = '600 13px "Arial Narrow", system-ui, sans-serif';
    for (const [id, p] of points) {
      const s = project(p, b, w, h);
      const lit = onRoute.has(id);
      const color = p.stop ? COLORS.acid : p.underground ? COLORS.teal : lit ? COLORS.white : COLORS.purple300;
      ctx.save();
      ctx.globalAlpha = lit ? 1 : 0.45;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = lit ? 14 : 4;
      ctx.beginPath();
      ctx.arc(s.x, s.y, lit ? (p.stop ? 6 : 4.5) : 3, 0, Math.PI * 2);
      ctx.fill();
      if (p.underground && lit) {
        ctx.strokeStyle = COLORS.teal;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      if (lit && (p.stop || p.underground || id === focus)) {
        ctx.fillStyle = id === focus ? COLORS.white : COLORS.mute;
        ctx.fillText(p.stop ? `${p.stop} · ${p.name}` : p.name, s.x + 12, s.y - 10);
      }
    }
  }

  function tick(now) {
    if (!flight) return;
    const t = Math.min(1, (now - flight.t0) / flight.ms);
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    cam.x = flight.from.x + (flight.to.x - flight.from.x) * e;
    cam.y = flight.from.y + (flight.to.y - flight.from.y) * e;
    cam.zoom = flight.from.zoom + (flight.to.zoom - flight.from.zoom) * e;
    draw();
    if (t < 1) requestAnimationFrame(tick);
    else flight = null;
  }

  canvas.addEventListener('click', (ev) => {
    const r = canvas.getBoundingClientRect();
    const { w, h } = size();
    const b = bounds();
    let best = null;
    for (const [id, p] of points) {
      const s = project(p, b, w, h);
      const d = Math.hypot(s.x - (ev.clientX - r.left), s.y - (ev.clientY - r.top));
      if (d < 16 && (!best || d < best.d)) best = { id, p, d };
    }
    if (!best) return;
    focus = best.id;
    draw();
    window.dispatchEvent(new CustomEvent('map:select', { detail: { artistId: best.id, trackId: best.p.trackId } }));
  });

  new ResizeObserver(() => draw()).observe(host);

  return {
    fake: true,
    draw,
    flyTo(artistId) {
      const p = points.get(artistId);
      if (!p) return;
      focus = artistId;
      const b = bounds();
      flight = { t0: performance.now(), ms: 650, from: { ...cam }, to: { x: (p.x - b.minX) / b.w, y: (p.y - b.minY) / b.h, zoom: 1.35 } };
      requestAnimationFrame(tick);
    },
    showRoute(artistIds = [], { ghost: isGhost = false } = {}) {
      if (isGhost) ghost = [...artistIds];
      else route = [...artistIds];
      draw();
    },
    setMine() {},
    snapshot() { return canvas.toDataURL('image/png'); },
  };
}

// ---------------------------------------------------------------------------
// Faux lecteur : affiche le titre en cours, simule track:end au bout de END_MS.

function createFakePlayer() {
  const params = new URLSearchParams(location.search);
  const endMs = Number(params.get('fin')) || 9000;
  let host = document.getElementById('player');
  if (!host) {
    host = document.createElement('div');
    host.id = 'player';
    document.body.append(host);
  }
  host.classList.add('stub-player');
  const label = document.createElement('span');
  label.className = 'stub-player-label';
  const bar = document.createElement('span');
  bar.className = 'stub-player-bar';
  const fill = document.createElement('i');
  bar.append(fill);
  host.append(label, bar);
  let current = null;
  let timer = null;

  const show = (playing) => {
    label.textContent = current ? `${playing ? '▶' : '❚❚'} ${current.title} · ${current.artist}` : 'Rien en cours';
    host.classList.toggle('is-playing', Boolean(playing));
  };
  const start = (t, ms) => {
    clearTimeout(timer);
    current = t;
    show(true);
    fill.classList.remove('is-running');
    void fill.offsetWidth;
    fill.style.animationDuration = `${ms}ms`;
    fill.classList.add('is-running');
    window.dispatchEvent(new CustomEvent('track:change', { detail: { id: t.id, title: t.title, artist: t.artist, cover: '' } }));
    timer = setTimeout(() => {
      current = null;
      show(false);
      window.dispatchEvent(new CustomEvent('track:end', { detail: { id: t.id } }));
    }, ms);
  };

  // Le son de l'étape 1 tourne déjà quand on lance le voyage.
  setTimeout(() => start({ id: 'etape-1', title: 'Le son retrouvé', artist: 'étape 1' }, Number(params.get('intro')) || 20000), 50);

  return {
    fake: true,
    play(id) {
      const t = tracksById.get(String(id)) ?? { id, title: `Titre ${id}`, artist: '' };
      start(t, endMs);
    },
    pause() {
      clearTimeout(timer);
      show(false);
      fill.classList.remove('is-running');
    },
    duck(on) {
      host.classList.toggle('is-ducked', Boolean(on));
    },
  };
}

// ---------------------------------------------------------------------------
// Fausse voix : la phrase s'affiche dans #voice ; durée proportionnelle au texte.

function createFakeVoice() {
  const host = document.getElementById('voice');
  let token = 0;
  return {
    fake: true,
    say(text) {
      const mine = ++token;
      if (host) {
        host.textContent = text;
        host.classList.add('is-speaking');
      }
      window.player?.duck?.(true);
      const ms = Math.min(7000, Math.max(900, String(text).length * 45));
      return new Promise((res) =>
        setTimeout(() => {
          if (mine === token) {
            host?.classList.remove('is-speaking');
            window.player?.duck?.(false);
          }
          res();
        }, ms),
      );
    },
    listen() {
      return Promise.resolve('');
    },
  };
}

function fakeOpenFiche(artistId) {
  const p = points.get(artistId);
  const name = p?.name ?? `l'artiste ${artistId}`;
  const where = p?.stop ? `, sur l'étape ${p.stop}` : '';
  return window.voice?.say?.(`Voici ${name}${where}. Sa vraie fiche arrive avec le lot voix.`);
}

// ---------------------------------------------------------------------------

const installed = [];
if (typeof window !== 'undefined') {
  if (!window.map) { fakeMap = createFakeMap(); if (fakeMap) { window.map = fakeMap; installed.push('map'); } }
  if (!window.player) { window.player = createFakePlayer(); installed.push('player'); }
  if (!window.voice) { window.voice = createFakeVoice(); installed.push('voice'); }
  if (!window.openFiche) { window.openFiche = fakeOpenFiche; installed.push('openFiche'); }
  window.stubs = { setPoints, installed };
}

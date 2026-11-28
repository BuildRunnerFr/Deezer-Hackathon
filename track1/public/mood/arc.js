// L'arc d'humeur : deux courbes sur la même échelle (0 à 1), l'humeur (triste → joyeux) et l'énergie (calme → intense).
// La ligne est le trajet demandé ; chaque point est un titre de la playlist, placé au milieu de son temps d'écoute.
const NS = 'http://www.w3.org/2000/svg';
export const SERIES = [
  { key: 'v', label: 'Humeur', scale: 'triste → joyeux' },
  { key: 'a', label: 'Énergie', scale: 'calme → intense' },
];
export const MARGIN = { top: 16, right: 76, bottom: 30, left: 12 };

/** Les points des titres : x en minutes (milieu du titre), v et a de 0 à 1. */
export function trackPoints(plan) {
  const total = plan.duration_s || 1;
  return plan.tracks.map((t, i) => {
    const end = i + 1 < plan.tracks.length ? plan.tracks[i + 1].at : total;
    return { i, minute: (t.at + end) / 120, v: t.mood.v, a: t.mood.a, track: t };
  });
}

export function scales(plan, width, height) {
  const minutes = Math.max(plan.arc.duration_min, (plan.duration_s || 0) / 60);
  const w = width - MARGIN.left - MARGIN.right, h = height - MARGIN.top - MARGIN.bottom;
  return {
    minutes,
    x: (m) => MARGIN.left + (m / minutes) * w,
    y: (value) => MARGIN.top + (1 - value) * h,
    minuteAt: (px) => Math.max(0, Math.min(minutes, ((px - MARGIN.left) / w) * minutes)),
  };
}

export const nearest = (points, minute) => points.reduce((best, p) => (Math.abs(p.minute - minute) < Math.abs(best.minute - minute) ? p : best), points[0]);

const svg = (name, attrs = {}, text) => {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  return node;
};
const percent = (x) => `${Math.round(x * 100)}`;

/** Dessine l'arc dans `box` ; rend { current(index), destroy() }. onPick(index) : clic sur le graphique. */
export function drawArc(box, plan, { onPick } = {}) {
  const points = trackPoints(plan);
  const tip = document.createElement('div'); tip.className = 'md-tip'; tip.hidden = true;
  let current = -1, geometry = null, cursor = null, playing = null, lastWidth = 0;

  const render = () => {
    const width = Math.max(320, Math.round(box.clientWidth)), height = 260;
    lastWidth = box.clientWidth;
    const s = scales(plan, width, height);
    const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'md-arc', role: 'img', 'aria-label': `Arc d'humeur : ${plan.arc.label}. Le détail par titre est dans la liste qui suit.` });
    for (const level of [0, 0.5, 1]) root.append(svg('line', { x1: MARGIN.left, x2: width - MARGIN.right, y1: s.y(level), y2: s.y(level), class: 'md-grid' }));
    const step = s.minutes > 100 ? 30 : s.minutes > 40 ? 15 : s.minutes > 20 ? 10 : 5;
    for (let m = 0; m <= s.minutes; m += step) root.append(svg('text', { x: s.x(m), y: height - 8, class: 'md-axis', 'text-anchor': m === 0 ? 'start' : 'middle' }, `${m} min`));
    playing = svg('line', { y1: MARGIN.top, y2: height - MARGIN.bottom, class: 'md-now', visibility: 'hidden' });
    cursor = svg('line', { y1: MARGIN.top, y2: height - MARGIN.bottom, class: 'md-cursor', visibility: 'hidden' });
    root.append(playing, cursor);
    const ends = [];
    for (const { key, label } of SERIES) {
      const d = plan.arc.points.map((p, i) => `${i ? 'L' : 'M'}${s.x(p.t).toFixed(1)},${s.y(p[key]).toFixed(1)}`).join('');
      root.append(svg('path', { d, class: `md-line md-line--${key}`, pathLength: 1 }));
      for (const p of points) root.append(svg('circle', { cx: s.x(p.minute), cy: s.y(p[key]), r: 4.5, class: `md-dot md-dot--${key}`, 'data-index': p.i }));
      const last = plan.arc.points[plan.arc.points.length - 1];
      ends.push({ key, label, y: s.y(last[key]) });
    }
    // Étiquettes au bout des courbes, écartées si elles se chevauchent.
    ends.sort((p, q) => p.y - q.y);
    if (ends[1].y - ends[0].y < 18) { const mid = (ends[0].y + ends[1].y) / 2; ends[0].y = mid - 9; ends[1].y = mid + 9; }
    for (const end of ends) {
      root.append(svg('circle', { cx: width - MARGIN.right + 12, cy: end.y, r: 4, class: `md-dot md-dot--${end.key}` }));
      root.append(svg('text', { x: width - MARGIN.right + 21, y: end.y + 4, class: 'md-endlabel' }, end.label));
    }
    geometry = { s, root, width };
    box.replaceChildren(root, tip);
    mark(current);
  };

  function mark(index) {
    current = index;
    if (!geometry) return;
    for (const dot of geometry.root.querySelectorAll('.md-dot[data-index]')) dot.classList.toggle('is-playing', Number(dot.getAttribute('data-index')) === index);
    const p = points[index];
    playing.setAttribute('visibility', p ? 'visible' : 'hidden');
    if (p) { playing.setAttribute('x1', geometry.s.x(p.minute)); playing.setAttribute('x2', geometry.s.x(p.minute)); }
  }

  const at = (event) => {
    const rect = geometry.root.getBoundingClientRect();
    return nearest(points, geometry.s.minuteAt((event.clientX - rect.left) * (geometry.width / rect.width)));
  };
  const move = (event) => {
    const p = at(event);
    const x = geometry.s.x(p.minute);
    cursor.setAttribute('x1', x); cursor.setAttribute('x2', x); cursor.setAttribute('visibility', 'visible');
    const name = document.createElement('strong'); name.textContent = p.track.title;
    const who = document.createElement('span'); who.textContent = `${p.track.artist.name} · à ${Math.round(p.track.at / 60)} min`;
    const values = document.createElement('span'); values.textContent = `Humeur ${percent(p.v)} · Énergie ${percent(p.a)}${p.track.bpm ? ` · ${Math.round(p.track.bpm)} BPM` : ''}`;
    tip.replaceChildren(name, who, values);
    tip.hidden = false;
    tip.style.left = `${Math.max(0, Math.min(box.clientWidth - tip.offsetWidth, x - tip.offsetWidth / 2))}px`;
  };
  const leave = () => { tip.hidden = true; cursor?.setAttribute('visibility', 'hidden'); };
  const click = (event) => { if (geometry) onPick?.(at(event).i); };
  box.addEventListener('pointermove', move);
  box.addEventListener('pointerleave', leave);
  box.addEventListener('click', click);
  const observer = new ResizeObserver(() => { if (box.clientWidth !== lastWidth) render(); });
  observer.observe(box);
  render();
  return {
    current: mark,
    destroy() { observer.disconnect(); box.removeEventListener('pointermove', move); box.removeEventListener('pointerleave', leave); box.removeEventListener('click', click); },
  };
}

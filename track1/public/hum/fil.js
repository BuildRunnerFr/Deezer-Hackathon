// Le fil mélodique : l'air fredonné dessiné en direct, chaque note est un ovale du beat posé à sa hauteur.
// Canvas transparent par-dessus #map s'il existe (sans toucher à #map), sinon sur toute la page.
//
//   const fil = createFil({ reserveRight: 460 });
//   fil.push({ t, level, pitch });   // une trame de recorder.js
//   fil.search();                    // l'enregistrement est fini : une lueur parcourt le fil pendant la recherche
//   fil.fade(); fil.destroy();
import { colors, alpha } from '/brand/kit/tokens.js';
import { bucketFrames, midiToY } from './audio.js';
export { bucketFrames, midiToY };

export function createFil({ host = null, maxMs = 15000, reserveRight = 0, bucketMs = 140 } = {}) {
  host ??= document.querySelector('#map');
  const canvas = document.createElement('canvas');
  canvas.className = 'hum-fil'; canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'fixed', pointerEvents: 'none', zIndex: '6', left: '0', top: '0' });
  document.body.appendChild(canvas);
  const g = canvas.getContext('2d');
  const frames = [];
  let mode = 'live', fadeStart = 0, raf = 0, rect = { left: 0, top: 0, width: innerWidth, height: innerHeight };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function layout() {
    const r = host?.getBoundingClientRect();
    rect = r && r.width > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    const dpr = devicePixelRatio || 1;
    Object.assign(canvas.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  layout(); addEventListener('resize', layout);

  function draw(now) {
    const W = rect.width, H = rect.height;
    g.clearRect(0, 0, W, H);
    const pts = bucketFrames(frames, bucketMs);
    if (pts.length) {
      const x0 = W * 0.06, x1 = Math.max(x0 + 200, W - reserveRight - W * 0.05);
      const top = H * 0.3, bottom = H * 0.78, mid = (top + bottom) / 2;
      const notes = pts.filter((p) => p.midi != null).map((p) => p.midi);
      // tessiture : au moins une octave, centrée sur ce qui a été chanté
      let lo = notes.length ? Math.min(...notes) : 48, hi = notes.length ? Math.max(...notes) : 60;
      if (hi - lo < 12) { const c = (hi + lo) / 2; lo = c - 6; hi = c + 6; }
      let lastY = mid;
      const pos = pts.map((p) => {
        const y = p.midi != null ? midiToY(p.midi, lo - 1, hi + 1, top, bottom) : lastY;
        lastY = y;
        return { x: x0 + (p.t / maxMs) * (x1 - x0), y, p };
      });
      let fade = 1;
      if (mode === 'fade') fade = Math.max(0, 1 - (now - fadeStart) / 700);
      g.globalAlpha = (mode === 'search' ? 0.75 : 1) * fade;
      // le fil : une ligne fine qui relie les notes, comme une trace dans la galaxie
      g.lineWidth = 2; g.lineCap = 'round'; g.lineJoin = 'round';
      g.strokeStyle = alpha(colors.purple300, 0.55);
      g.beginPath();
      pos.forEach((q, i) => {
        if (!i) g.moveTo(q.x, q.y);
        else { const a = pos[i - 1]; const cx = (a.x + q.x) / 2; g.bezierCurveTo(cx, a.y, cx, q.y, q.x, q.y); }
      });
      g.stroke();
      // les notes : ovales du beat, hauteur selon la force de la voix
      const glow = mode === 'search' && !reduced ? ((now / 1600) % 1) : -1;
      pos.forEach((q, i) => {
        if (q.p.midi == null) return;
        const h = 8 + Math.min(1, q.p.level * 9) * 38, w = 7;
        const near = glow >= 0 ? Math.max(0, 1 - Math.abs(i / pos.length - glow) * 8) : 0;
        g.fillStyle = i % 2 ? colors.purple300 : colors.purple;
        if (near > 0) { g.shadowColor = colors.purple; g.shadowBlur = 24 * near; } else g.shadowBlur = 0;
        g.beginPath(); g.ellipse(q.x, q.y, w / 2, (h * (1 + near * 0.35)) / 2, 0, 0, Math.PI * 2); g.fill();
      });
      g.shadowBlur = 0;
      // la tête du fil pendant le fredonnement : un halo qui avance
      if (mode === 'live') {
        const head = pos[pos.length - 1];
        const r = 18 + (reduced ? 0 : Math.sin(now / 180) * 3);
        const grad = g.createRadialGradient(head.x, head.y, 0, head.x, head.y, r * 2);
        grad.addColorStop(0, alpha(colors.purple, 0.55)); grad.addColorStop(1, alpha(colors.purple, 0));
        g.fillStyle = grad; g.beginPath(); g.arc(head.x, head.y, r * 2, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
      if (mode === 'fade' && fade <= 0) { stopLoop(); return; }
    }
    raf = requestAnimationFrame(draw);
  }
  const stopLoop = () => { cancelAnimationFrame(raf); raf = 0; };
  raf = requestAnimationFrame(draw);

  return {
    canvas,
    push(frame) { frames.push(frame); if (!raf) raf = requestAnimationFrame(draw); },
    get frames() { return frames.slice(); },
    search() { mode = 'search'; },
    fade() { mode = 'fade'; fadeStart = performance.now(); },
    clear() { frames.length = 0; mode = 'live'; },
    destroy() { stopLoop(); removeEventListener('resize', layout); canvas.remove(); },
  };
}

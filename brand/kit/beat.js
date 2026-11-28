// Le « beat » Deezer en direct : des ovales verticaux qui bougent avec la musique.
// Module ES sans dépendance, pour le navigateur.
//
//   import { mountBeat, levelsFromMedia, levelsFake } from '/brand/kit/beat.js';
//   const beat = mountBeat(document.querySelector('#beat'), { bars: 7 });
//   const source = levelsFromMedia(audioElement) ?? levelsFake();   // repli si l'audio n'est pas lisible
//   beat.follow(source);                                            // anime jusqu'à beat.stop()
//
// Le lecteur du SDK Deezer ne donne pas accès à ses échantillons audio : avec lui, utiliser
// levelsFake() pendant la lecture (et levelsSilent() en pause). levelsFromMedia() sert pour un
// <audio> local (extrait, voix Gradium, micro via levelsFromStream).

/** Crée les barres dans `el` (classe dz-beat ajoutée) et renvoie de quoi les piloter. */
export function mountBeat(el, { bars = 7 } = {}) {
  el.classList.add('dz-beat');
  el.replaceChildren(...Array.from({ length: bars }, () => document.createElement('i')));
  const items = [...el.children];
  let raf = 0;
  const set = (levels) => items.forEach((it, k) => it.style.setProperty('--h', String(clamp01(levels[k % levels.length] ?? 0))));
  return {
    set,
    follow(source) {
      cancelAnimationFrame(raf);
      const tick = (t) => { set(source(t, items.length)); raf = requestAnimationFrame(tick); };
      raf = requestAnimationFrame(tick);
    },
    stop() { cancelAnimationFrame(raf); set(new Array(items.length).fill(0)); },
  };
}

/** Niveaux réels d'un <audio> ou <video> (même origine, ou en-tête CORS). null si impossible. */
export function levelsFromMedia(media) {
  try {
    const ctx = sharedContext();
    const node = media.__dzSource ??= ctx.createMediaElementSource(media);
    const analyser = ctx.createAnalyser();
    node.connect(analyser); analyser.connect(ctx.destination);
    return analyserLevels(analyser);
  } catch { return null; }
}

/** Niveaux d'un flux (micro : navigator.mediaDevices.getUserMedia({ audio: true })). Rien n'est joué. */
export function levelsFromStream(stream) {
  const ctx = sharedContext();
  const analyser = ctx.createAnalyser();
  ctx.createMediaStreamSource(stream).connect(analyser);
  return analyserLevels(analyser);
}

/** Niveaux simulés, réguliers comme un titre à `bpm` battements par minute. */
export function levelsFake(bpm = 112) {
  return (t, n) => {
    const beat = (t / 60000) * bpm;
    const kick = Math.pow(1 - (beat % 1), 3);
    return Array.from({ length: n }, (_, k) => 0.25 + 0.45 * kick * (1 - Math.abs(k - n / 2) / n) + 0.3 * noise(Math.floor(t / 90) * 31 + k));
  };
}

export const levelsSilent = () => (_t, n) => new Array(n).fill(0.05);

/** Dessine des barres beat dans un Canvas 2D (carte, image de story). */
export function drawBeat(ctx, x, y, levels, { height = 40, width = 6, gap = 4, colors = ['#A238FF', '#D09AFF'] } = {}) {
  levels.forEach((v, k) => {
    const h = Math.max(width, height * (0.18 + clamp01(v) * 0.82));
    ctx.fillStyle = colors[k % colors.length];
    ctx.beginPath();
    ctx.ellipse(x + k * (width + gap) + width / 2, y, width / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** Séparateur ou motif beat en SVG (chaîne), pour un fond, une transition, une story. */
export function beatSvg({ bars = 24, width = 480, height = 80, color = '#A238FF', seed = 7 } = {}) {
  const w = width / bars;
  const ovals = Array.from({ length: bars }, (_, k) => {
    const h = height * (0.25 + 0.75 * noise(seed * 97 + k));
    return `<rect x="${(k * w + w * 0.15).toFixed(1)}" y="${((height - h) / 2).toFixed(1)}" width="${(w * 0.7).toFixed(1)}" height="${h.toFixed(1)}" rx="${(w * 0.35).toFixed(1)}" fill="${color}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true">${ovals}</svg>`;
}

let ctxShared;
function sharedContext() { return (ctxShared ??= new AudioContext()); }
function analyserLevels(analyser) {
  analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.75;
  const bins = new Uint8Array(analyser.frequencyBinCount);
  return (_t, n) => {
    analyser.getByteFrequencyData(bins);
    // bandes logarithmiques : les graves à gauche, les aigus à droite
    return Array.from({ length: n }, (_, k) => {
      const a = Math.floor(Math.pow(bins.length, k / n)), b = Math.max(a + 1, Math.floor(Math.pow(bins.length, (k + 1) / n)));
      let s = 0; for (let i = a; i < b; i++) s += bins[i];
      return Math.pow(s / (b - a) / 255, 1.4) * 1.3;
    });
  };
}
function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function noise(i) { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); }

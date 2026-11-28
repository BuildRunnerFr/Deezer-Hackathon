// Galaxie personnelle G « Ma constellation signée » (#/galaxie?perso=G, chargée par le sélecteur de perso.js).
// Elle part de la galaxie 2D telle qu'elle est à l'écran : la carte s'assombrit, les pochettes de mes artistes préférés
// grossissent en étoiles à leur place, la figure se trace d'étoile en étoile (arbre couvrant), mes quartiers gardent leurs
// noms de la carte, et la figure reçoit un nom tiré de mes quartiers (« La Rap-Jazz ») avec trois chiffres.
// Contrat du sélecteur : name, covers, loop, title(model, P), stats(model, P), draw(c, P, view, now, h).

export const name = 'G · Ma constellation signée';
export const covers = false; // la galaxie reste dessous, assombrie
export const loop = false;

const TOP = 10; // étoiles de la figure
const T = 3400; // durée de la transition (ms), depuis P.t0

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const phase = (t, a, b) => clamp01((t - a) / (b - a));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;
const SHORT = { 'Soul & Funk': 'Funk', 'Chanson française': 'Chanson', 'Musique classique': 'Classique' };
const shortGenre = (g) => SHORT[g] || String(g || '').split(' ')[0];

/** Nom de la figure : mes deux genres les plus écoutés (« La Rap-Jazz »). Ne demande que le modèle. */
function figureName(model) {
  const genres = [];
  for (const g of (model.genres || []).map((x) => shortGenre(x.name))) { if (g && !genres.includes(g)) genres.push(g); if (genres.length === 2) break; }
  return genres.length ? `La ${genres.join('-')}` : 'Ma constellation';
}

/** Étoiles, figure et chiffres, calculés une fois par modèle, avec la carte (h.data, connue au premier dessin). */
function sign(model, data) {
  if (model._g) return model._g;
  const n = model.idxs.length, q = model.districts.length;
  const share = Math.round((100 * q) / Math.max(1, (data.districts || []).length));
  // étoiles : l'artiste le plus écouté de chacun de mes quartiers (dans l'ordre des quartiers), pour que la figure
  // s'étale sur la galaxie au lieu de s'entasser dans un seul quartier
  const near = (i) => { let b = null, bd = Infinity; for (const d of data.districts || []) { const dd = (d.x - data.nodes[i].x) ** 2 + (d.y - data.nodes[i].y) ** 2; if (dd < bd) { bd = dd; b = d.name; } } return b; };
  const first = new Map();
  for (const i of model.idxs) { const d = near(i); if (d && !first.has(d)) first.set(d, i); }
  const order = model.districts.map((d) => first.get(d.name)).filter((i) => i !== undefined);
  // écart minimal entre deux étoiles (6 % de la galaxie), relâché s'il en reste moins de six
  const b = data.bounds || { minX: -500, maxX: 500 }, gap0 = 0.06 * (b.maxX - b.minX);
  const cand = [model.idxs[0], ...order.filter((i) => i !== model.idxs[0])];
  let stars = [];
  for (const gap of [gap0, gap0 / 2, 0]) {
    stars = [];
    for (const i of cand) if (stars.length < TOP && stars.every((j) => Math.hypot(data.nodes[i].x - data.nodes[j].x, data.nodes[i].y - data.nodes[j].y) >= gap)) stars.push(i);
    if (stars.length >= 6 || stars.length === cand.length) break;
  }
  return (model._g = { title: figureName(model), n, q, share, stars, edges: tree(data.nodes, stars) });
}

export function title(model) { return figureName(model); }
export function stats(model) {
  const s = model._g;
  return s ? `${s.n} artistes · ${s.q} quartiers · ${s.share} % explorée` : `${model.idxs.length} artistes · ${model.districts.length} quartiers`;
}

/** Arbre couvrant minimal (Prim) des étoiles : la figure. */
function tree(N, idxs) {
  if (idxs.length < 2) return [];
  const best = idxs.slice(1).map((j) => ({ j, d: (N[j].x - N[idxs[0]].x) ** 2 + (N[j].y - N[idxs[0]].y) ** 2, from: idxs[0] }));
  const out = [];
  while (best.length) {
    let k = 0; for (let i = 1; i < best.length; i++) if (best[i].d < best[k].d) k = i;
    const { j, from } = best.splice(k, 1)[0]; out.push([from, j]);
    for (const b of best) { const d = (N[b.j].x - N[j].x) ** 2 + (N[b.j].y - N[j].y) ** 2; if (d < b.d) { b.d = d; b.from = j; } }
  }
  return out;
}

function card(c, h, s, a) {
  const UI = `${h.fonts.ui}, system-ui, sans-serif`, TITLE = `${h.fonts.title}, "Arial Narrow", sans-serif`;
  const items = [[String(s.n), 'artistes'], [String(s.q), 'quartiers'], [`${s.share} %`, 'explorée']];
  c.save(); c.globalAlpha = a;
  c.font = `800 40px ${TITLE}`; const tw = c.measureText(s.title).width;
  const x = 16, y = 16, w = Math.max(tw + 36, 3 * 96 + 36), hh = 156;
  c.fillStyle = 'rgba(10,9,13,0.82)'; c.beginPath(); c.roundRect(x, y, w, hh, 16); c.fill();
  c.strokeStyle = 'rgba(208,154,255,0.3)'; c.lineWidth = 1; c.stroke();
  c.textAlign = 'left'; c.textBaseline = 'top';
  c.font = `700 11px ${UI}`; c.letterSpacing = '2px'; c.fillStyle = h.colors.purple300; c.fillText('MA CONSTELLATION SIGNÉE', x + 18, y + 14);
  c.letterSpacing = '0px'; c.font = `800 40px ${TITLE}`; c.fillStyle = '#FFFFFF'; c.fillText(s.title, x + 18, y + 32);
  items.forEach(([v, l], i) => {
    const ix = x + 18 + i * 96;
    c.font = `800 28px ${TITLE}`; c.fillStyle = i === 2 ? h.colors.acid : '#FFFFFF'; c.fillText(v, ix, y + 90);
    c.font = `500 12px ${UI}`; c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillText(l, ix, y + 124);
  });
  c.restore();
}

function coverStar(c, img, x, y, s, ring, glow, a) {
  c.save(); c.globalAlpha = a;
  c.shadowColor = ring; c.shadowBlur = glow;
  const l = Math.max(2, s * 0.045);
  c.fillStyle = ring; c.beginPath(); c.roundRect(x - s / 2 - l, y - s / 2 - l, s + 2 * l, s + 2 * l, s * 0.14 + l); c.fill();
  c.shadowBlur = 0;
  c.beginPath(); c.roundRect(x - s / 2, y - s / 2, s, s, s * 0.14); c.clip();
  if (img) c.drawImage(img, x - s / 2, y - s / 2, s, s); else { c.fillStyle = '#1b1b22'; c.fill(); }
  c.restore();
}

/** Dessin dans la passe animée : renvoie true tant que la transition avance. */
export function draw(c, P, view, now, h) {
  const M = P.model, N = h.N;
  if (!M || !M.idxs.length) return false;
  const s = sign(M, h.data);
  const { W, H } = view;
  const t = P.story || P.still ? 1 : clamp01((now - (P.t0 || now)) / T);
  const { stars, edges } = s;
  let cam = view.cam, u = 1;
  if (P.story && P.flat) {
    // story : la galaxie 2D d'avant (P.flat) recadrée sur la figure, qui remplit l'image
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of stars) { x0 = Math.min(x0, N[i].x); x1 = Math.max(x1, N[i].x); y0 = Math.min(y0, N[i].y); y1 = Math.max(y1, N[i].y); }
    // la figure occupe la bande [100, H − 320] : le bas du cadre reste libre pour la ligne de la story
    const z = Math.min((W - 260) / Math.max(1, x1 - x0), (H - 480) / Math.max(1, y1 - y0));
    cam = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + 110 / z, z };
    const F = P.flat, k = z / F.cam.z;
    const left = W / 2 + (F.cam.x - F.W / 2 / F.cam.z - cam.x) * z, top = H / 2 + (F.cam.y - F.H / 2 / F.cam.z - cam.y) * z;
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    c.drawImage(F.cv, 0, 0, F.cv.width, F.cv.height, left, top, F.W * k, F.H * k);
    u = 1.9;
  } else if (P.story) u = 1.8;
  const at = (i) => [W / 2 + (N[i].x - cam.x) * cam.z, H / 2 + (N[i].y - cam.y) * cam.z];
  const UI = `${h.fonts.ui}, system-ui, sans-serif`, TITLE = `${h.fonts.title}, "Arial Narrow", sans-serif`;
  // 1. la galaxie s'assombrit
  c.fillStyle = `rgba(0,0,0,${(0.8 * ease(phase(t, 0, 0.3))).toFixed(3)})`; c.fillRect(0, 0, W, H);
  // 2. mes quartiers, avec les noms de la carte
  const la = phase(t, 0.3, 0.6);
  if (la > 0) {
    const byName = new Map((h.data.districts || []).map((d) => [d.name, d]));
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `800 ${Math.round(16 * u)}px ${TITLE}`;
    for (const d of M.districts.slice(0, 6)) {
      const q = byName.get(d.name); if (!q) continue;
      const x = W / 2 + (q.x - cam.x) * cam.z, y = H / 2 + (q.y - cam.y) * cam.z;
      c.globalAlpha = 0.6 * la; c.lineWidth = 4 * u; c.strokeStyle = 'rgba(0,0,0,0.85)'; c.strokeText(d.name.toUpperCase(), x, y);
      c.fillStyle = 'rgba(255,255,255,0.8)'; c.fillText(d.name.toUpperCase(), x, y);
    }
    c.restore();
  }
  // 3. la figure se trace d'étoile en étoile
  const lt = phase(t, 0.5, 0.85) * edges.length;
  c.save(); c.lineCap = 'round';
  edges.forEach(([a, b], k) => {
    const f = clamp01(lt - k); if (f <= 0) return;
    const [x0, y0] = at(a), [x1, y1] = at(b), xe = x0 + (x1 - x0) * f, ye = y0 + (y1 - y0) * f;
    for (const [lw, col] of [[7 * u, h.hexA(h.colors.purple, 0.3)], [2 * u, h.colors.purple300]]) {
      c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(x0, y0); c.lineTo(xe, ye); c.stroke();
    }
  });
  c.restore();
  // 4. les pochettes grossissent en étoiles, la plus écoutée en dernier par-dessus
  const wmax = M.wmax || 1;
  for (let k = stars.length - 1; k >= 0; k--) {
    const i = stars[k], g = easeOut(phase(t, 0.16 + 0.03 * k, 0.52 + 0.03 * k));
    if (g <= 0) continue;
    const [x, y] = at(i), size = (14 + (20 + 20 * ((M.w?.get(i) || 1) / wmax)) * g) * u;
    coverStar(c, h.cover(i), x, y, size, k === 0 ? h.colors.acid : h.colors.purple, 16 * u, Math.min(1, g * 1.5));
    const na = phase(t, 0.72, 0.9);
    if (na > 0) {
      c.save(); c.globalAlpha = na; c.font = `700 ${Math.round(13 * u)}px ${UI}`; c.textAlign = 'center'; c.textBaseline = 'top';
      c.lineWidth = 4 * u; c.strokeStyle = 'rgba(0,0,0,0.9)'; c.strokeText(N[i].n, x, y + size / 2 + 6 * u);
      c.fillStyle = '#FFFFFF'; c.fillText(N[i].n, x, y + size / 2 + 6 * u); c.restore();
    }
  }
  // 5. la signature (écran) ; la story porte le titre et les chiffres en grand
  if (!P.story) card(c, h, s, ease(phase(t, 0.8, 1)));
  return t < 1;
}

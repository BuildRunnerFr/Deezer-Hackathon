// Récap ?perso=R, carte finale (chapitre 4 de notes/brief-recap.md, reprise de G) : une affiche 1080 × 1920 qui tient
// aussi en image fixe. La scène est la vraie galaxie en 3D : le plan des pochettes incliné, assombri, flou au loin ;
// ma constellation tracée au sol ; mes 3 artistes les plus écoutés DEBOUT sur le plan (panneaux face caméra, ombre au
// sol, halo violet dessous, taille selon l'écoute). Au-dessus, le nom de ma constellation ; dessous, trois chiffres et
// « Fais la tienne sur Deezer ». Logo et barre de progression en haut, hors de la zone que recouvre Instagram.
//
// drawFinal(c, R, h, t) dessine l'image entière à l'instant t (secondes) dans un contexte 1080 × 1920 :
//   R = { model (buildPerso), data (map.json préparé : nodes, districts, bounds) }
//   h = { colors, fonts, cover(i) (grande pochette ou null), atlas: { img, tile, cols, index: Map(albumId → case) }, logo,
//         segments (barre de progression, 4 par défaut ; 7 pour la vidéo), chrome (false : ni barre ni logo, peints par le montage),
//         find ({ title, artist, img } : le dernier son trouvé, variante ?trouvaille du récap ; absent, rien n'est dessiné) }
// t ne sert qu'à la dérive lente de la caméra et à l'entrée des éléments (t ≥ 2 : tout est en place, image fixe).
import { constellation } from './perso-g.js';

const W = 1080, H = 1920;
const SAFE_TOP = 250, SAFE_BOTTOM = H - 340;
const BG = '#0f0d13';
const SCENE = { x0: 60, x1: 1020, y0: 1020, y1: 1210 }; // où tombent les pieds des pochettes debout (sous le titre)
const TILT = (58 * Math.PI) / 180; // inclinaison du plan (0 = vu de dessus)
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (t) => 1 - (1 - t) ** 3;
const enter = (t, t0, d = 0.35) => easeOut(clamp01((t - t0) / d));
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

/** Ce que montre l'affiche : la constellation (G), mes 3 premiers, et la caméra qui les cadre. */
function scene(R) {
  if (R._final) return R._final;
  const s = constellation(R.model, R.data), N = R.data.nodes;
  const top3 = R.model.idxs.slice(0, 3);
  const wmax = Math.max(...top3.map((i) => R.model.w?.get(i) || 1));
  // arbre couvrant (Prim) des étoiles de la constellation : tracé au sol
  const stars = s.stars.slice(0, 7);
  for (const i of top3) if (!stars.includes(i)) stars.push(i);
  const d2 = (a, b) => (N[a].x - N[b].x) ** 2 + (N[a].y - N[b].y) ** 2;
  const edges = [], best = stars.slice(1).map((j) => ({ j, d: d2(j, stars[0]), from: stars[0] }));
  while (best.length) {
    let k = 0; for (let q = 1; q < best.length; q++) if (best[q].d < best[k].d) k = q;
    const { j, from } = best.splice(k, 1)[0]; edges.push([from, j]);
    for (const b of best) { const d = d2(b.j, j); if (d < b.d) { b.d = d; b.from = j; } }
  }
  // caméra : centrée sur mes 3 premiers ; le zoom fait déborder l'étendue de mes artistes un peu au-delà de la largeur,
  // pour que le plan de pochettes remplisse l'image (les pieds des pochettes debout sont ensuite ramenés dans la scène)
  // visée : le plus proche des 3 (le plus bas sur la carte), pour que les deux autres soient devant l'horizon, jamais derrière la caméra
  const cx = top3.reduce((a, i) => a + N[i].x, 0) / top3.length, cz = Math.max(...top3.map((i) => N[i].y));
  const xs = R.model.idxs.map((i) => N[i].x).sort((a, b) => a - b);
  const spread = Math.max(60, xs[Math.floor(xs.length * 0.9)] - xs[Math.floor(xs.length * 0.1)]);
  const D = 900, f = 1100, k = (1.1 * W * D) / (f * spread);
  const cam = { cx, cz, k, D, f, sx: W / 2, sy: (SCENE.y0 + SCENE.y1) / 2 };
  // mes deux genres les plus écoutés, avec leur part de mon écoute (lisible par quelqu'un qui ne connaît pas l'appli)
  // même base que le temps « Mes genres » du récap (categories, perso-e.js) : la part de TOUS mes coups de cœur, pour que
  // les deux écrans disent le même pourcentage
  const gtot = [...(R.model.w?.values?.() || [])].reduce((a, v) => a + v, 0) || (R.model.genres || []).reduce((a, g) => a + g.v, 0) || 1;
  const genres = (R.model.genres || []).slice(0, 2).map((g) => ({ name: g.name, pct: Math.round((100 * g.v) / gtot) }));
  return (R._final = { s, top3, wmax, stars, edges, cam, genres });
}

/** Point du plan (x, y de la carte) vers l'écran : profondeur zc (plus grand = plus loin). */
function project(cam, x, y) {
  const X = (x - cam.cx) * cam.k, Z = (y - cam.cz) * cam.k;
  const yc = Z * Math.cos(TILT), zc = cam.D - Z * Math.sin(TILT); // le bas de l'écran est le plus proche
  return { x: cam.sx + (cam.f * X) / zc, y: cam.sy + (cam.f * yc) / zc, zc, sc: cam.f / zc };
}

/** Le sol : toute la galaxie en petites pochettes (atlas), assombrie, de plus en plus sombre et floue au loin. */
function drawGround(c, R, h, cam, F, tops) {
  const N = R.data.nodes;
  const feet = new Map(tops.map((T) => [T.i, { x: T.x, y: T.y }]));
  const at = (i) => feet.get(i) || project(cam, N[i].x, N[i].y);
  const A = h.atlas, near = cam.D * 0.75, far = cam.D * 1.6;
  const layers = [document.createElement('canvas'), document.createElement('canvas')];
  for (const l of layers) { l.width = W; l.height = H; }
  const g = layers.map((l) => l.getContext('2d'));
  const mine = new Set(R.model.idxs);
  for (let i = 0; i < N.length; i++) {
    const n = N[i], p = project(cam, n.x, n.y);
    if (p.zc < 60 || p.x < -40 || p.x > W + 40 || p.y < 380 || p.y > 1500) continue;
    const half = 3.1 * cam.k, top = project(cam, n.x, n.y - half), bot = project(cam, n.x, n.y + half);
    const w = 2 * half * p.sc, hh = Math.max(1, bot.y - top.y);
    const fog = clamp01((p.zc - near) / (far - near)); // 0 proche, 1 lointain
    const ctx = g[fog > 0.45 ? 1 : 0];
    ctx.globalAlpha = (mine.has(i) ? 0.8 : 0.3) * (1 - 0.85 * fog);
    const k = A?.index.get(n.c);
    if (k !== undefined) ctx.drawImage(A.img, (k % A.cols) * A.tile, Math.floor(k / A.cols) * A.tile, A.tile, A.tile, p.x - w / 2, top.y, w, hh);
    else { ctx.fillStyle = '#2a2633'; ctx.fillRect(p.x - w / 2, top.y, w, hh); }
  }
  // brouillard et bord bas : le sol s'efface dans ses calques (pas de fond repeint, donc pas de couture)
  for (const ctx of g) {
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'destination-out';
    const top = ctx.createLinearGradient(0, 400, 0, 760); top.addColorStop(0, 'rgba(0,0,0,1)'); top.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = top; ctx.fillRect(0, 0, W, 760);
    const low = ctx.createLinearGradient(0, 1170, 0, 1330); low.addColorStop(0, 'rgba(0,0,0,0)'); low.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = low; ctx.fillRect(0, 1170, W, H - 1170);
    ctx.globalCompositeOperation = 'source-over';
  }
  c.save(); c.filter = 'blur(3px)'; c.drawImage(layers[1], 0, 0); c.filter = 'none'; c.drawImage(layers[0], 0, 0); c.restore();
  // la constellation, au sol, lumineuse : elle doit dessiner une figure (elle s'efface vers l'horizon et sous la scène)
  c.save(); c.beginPath(); c.rect(0, 600, W, 700); c.clip(); c.lineCap = 'round'; c.lineJoin = 'round';
  for (const [a, b] of F.edges) {
    const pa = at(a), pb = at(b);
    c.shadowColor = h.colors.purple; c.shadowBlur = 24;
    for (const [lw, col] of [[22, hexA(h.colors.purple, 0.4)], [8, h.colors.purple300], [2.5, 'rgba(255,255,255,0.9)']]) {
      c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(pa.x, pa.y); c.lineTo(pb.x, pb.y); c.stroke();
      c.shadowBlur = 0;
    }
  }
  for (const i of F.stars) {
    const p = at(i);
    c.shadowColor = h.colors.purple300; c.shadowBlur = 22; c.fillStyle = h.colors.purple300; c.beginPath(); c.arc(p.x, p.y, 11, 0, 6.2832); c.fill();
    c.shadowBlur = 0; c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(p.x, p.y, 4.5, 0, 6.2832); c.fill();
  }
  c.restore();
}

/** Une pochette debout : halo violet et ombre au sol, puis le panneau, posé sur ses pieds. */
function standing(c, img, x, y, s, a, colors) {
  c.save(); c.globalAlpha = a;
  c.save(); c.translate(x, y); c.scale(1, 0.24);
  const halo = c.createRadialGradient(0, 0, 0, 0, 0, s * 0.72);
  halo.addColorStop(0, hexA(colors.purple, 0.7)); halo.addColorStop(1, hexA(colors.purple, 0));
  c.fillStyle = halo; c.beginPath(); c.arc(0, 0, s * 0.72, 0, 6.2832); c.fill(); c.restore();
  c.fillStyle = 'rgba(0,0,0,0.55)'; c.beginPath(); c.ellipse(x, y + 4, s * 0.48, s * 0.09, 0, 0, 6.2832); c.fill();
  const top = y - s - 14, r = s * 0.06;
  c.shadowColor = hexA(colors.purple, 0.7); c.shadowBlur = 40;
  c.fillStyle = '#1b1822'; c.beginPath(); c.roundRect(x - s / 2, top, s, s, r); c.fill();
  c.shadowBlur = 0; c.save(); c.beginPath(); c.roundRect(x - s / 2, top, s, s, r); c.clip();
  if (img) c.drawImage(img, x - s / 2, top, s, s);
  // reflet doux en haut du panneau
  const gl = c.createLinearGradient(0, top, 0, top + s * 0.5); gl.addColorStop(0, 'rgba(255,255,255,0.12)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gl; c.fillRect(x - s / 2, top, s, s * 0.5);
  c.restore();
  c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 2; c.beginPath(); c.roundRect(x - s / 2, top, s, s, r); c.stroke();
  c.restore();
}

/**
 * Mes 3 pochettes debout : pieds à leur place sur le plan, taille selon l'écoute (le n°1 à 320 px), puis écartées en
 * largeur pour ne jamais se recouvrir. Ordre de dessin : la plus lointaine d'abord.
 */
let meas = null;
/** Le nom en une ou deux lignes, coupé aux espaces pour tenir dans la largeur de la pochette si possible. */
function nameLines(text, s, font) {
  meas ||= document.createElement('canvas').getContext('2d');
  meas.font = font;
  const wd = (t) => meas.measureText(t).width, words = text.split(' ');
  if (wd(text) <= s || words.length < 2) return { lines: [text], w: wd(text) };
  let best = null;
  for (let k = 1; k < words.length; k++) {
    const l = [words.slice(0, k).join(' '), words.slice(k).join(' ')], w = Math.max(wd(l[0]), wd(l[1]));
    if (!best || w < best.w) best = { lines: l, w };
  }
  return best;
}

function standLayout(R, F, cam, font) {
  const N = R.data.nodes;
  const T = F.top3.map((i, k) => {
    const p = project(cam, N[i].x, N[i].y), w = (R.model.w?.get(i) || 1) / F.wmax, s = Math.round(180 + 140 * w);
    const nm = nameLines(N[i].n, s, font);
    return { i, k, x: p.x, y: p.y, zc: p.zc, s, nw: nm.w, lines: nm.lines };
  });
  // largeur occupée : la pochette, ou son nom s'il est plus large ; aucun nom ne touche une pochette voisine
  const span = (b) => Math.max(b.s, b.nw);
  const byX = [...T].sort((a, b) => a.x - b.x), gap = 44;
  let need = byX.reduce((a, b) => a + span(b), 0) + gap * (byX.length - 1);
  const room = SCENE.x1 - SCENE.x0;
  if (need > room) { const f = room / need; for (const b of byX) { b.s = Math.round(b.s * f); b.nw *= f; } need = room; }
  for (let it = 0; it < 60; it++) for (let k = 1; k < byX.length; k++) {
    const A = byX[k - 1], B = byX[k], d = (span(A) + span(B)) / 2 + gap - (B.x - A.x);
    if (d > 0) { A.x -= d / 2; B.x += d / 2; }
  }
  const x0 = byX[0].x - span(byX[0]) / 2, x1 = byX[byX.length - 1].x + span(byX[byX.length - 1]) / 2;
  const shift = x0 < SCENE.x0 ? SCENE.x0 - x0 : x1 > SCENE.x1 ? SCENE.x1 - x1 : 0;
  for (const b of byX) { b.x += shift; b.y = Math.max(SCENE.y0, Math.min(SCENE.y1, b.y)); }
  return T.sort((a, b) => a.y - b.y);
}

export function drawFinal(c, R, h, t = 10) {
  const F = scene(R), N = R.data.nodes, { colors, fonts } = h;
  const UI = `${fonts.ui}, system-ui, sans-serif`, TITLE = `${fonts.title}, "Arial Narrow", sans-serif`;
  const ACCENT = colors.acid;
  // caméra qui dérive lentement (jamais à l'arrêt), en courbe
  const drift = Math.sin(t * 0.35) * 0.5 + 0.5;
  const cam = { ...F.cam, sx: F.cam.sx + 18 * Math.sin(t * 0.3), D: F.cam.D * (1 - 0.03 * drift) };
  c.fillStyle = BG; c.fillRect(0, 0, W, H);
  const glow = c.createRadialGradient(W / 2, 980, 50, W / 2, 980, 760);
  glow.addColorStop(0, hexA(colors.purple, 0.22)); glow.addColorStop(1, hexA(colors.purple, 0));
  c.fillStyle = glow; c.fillRect(0, 0, W, H);
  const nameFont = `700 36px ${UI}`;
  const tops = standLayout(R, F, cam, nameFont);
  drawGround(c, R, h, cam, F, tops);
  // mes 3 pochettes debout, la plus lointaine d'abord
  for (const T of tops) standing(c, h.cover(T.i), T.x, T.y, T.s * enter(t, 0.2 + 0.12 * T.k, 0.5), enter(t, 0.2 + 0.12 * T.k), colors);
  // noms des 3, juste sous leur pochette (8 px d'air sous le panneau, qui finit en T.y - 14), sans chevauchement
  c.save(); c.font = nameFont; c.textAlign = 'center'; c.textBaseline = 'top'; c.lineJoin = 'round'; c.globalAlpha = enter(t, 0.7);
  for (const T of tops) T.lines.forEach((l, j) => {
    const y = T.y - 14 + 8 + 4 + j * 40; // + 4 : le haut des capitales sous le haut de la ligne
    c.lineWidth = 10; c.strokeStyle = hexA(BG, 0.9); c.strokeText(l, T.x, y); c.fillStyle = '#FFFFFF'; c.fillText(l, T.x, y);
  });
  c.restore();
  // en-tête : barre de progression (4 chapitres, le dernier en cours) et logo, sous la zone recouverte
  const M = 72, by = SAFE_TOP + 10, nseg = h.segments || 4, segW = (W - 2 * M - (nseg - 1) * 10) / nseg;
  if (h.chrome !== false) {
    for (let k = 0; k < nseg; k++) {
      c.fillStyle = 'rgba(255,255,255,0.25)'; c.beginPath(); c.roundRect(M + k * (segW + 10), by, segW, 6, 3); c.fill();
      const f = k < nseg - 1 ? 1 : clamp01(t / 4); // le dernier segment se remplit pendant les 4 s de la carte
      c.fillStyle = '#FFFFFF'; c.beginPath(); c.roundRect(M + k * (segW + 10), by, segW * f, 6, 3); c.fill();
    }
    if (h.logo) { const lh = 52; c.drawImage(h.logo, M, by + 34, (h.logo.width / h.logo.height) * lh, lh); }
  }
  // titre : surtitre puis le nom de la constellation
  c.save(); c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  const ta = enter(t, 0.5);
  c.globalAlpha = ta;
  c.font = `700 30px ${UI}`; c.letterSpacing = '5px'; c.fillStyle = colors.purple300; c.fillText('MA CONSTELLATION', M, 430 + 20 * (1 - ta));
  c.letterSpacing = '0px';
  let size = 140; c.font = `800 ${size}px ${TITLE}`;
  while (c.measureText(F.s.title).width > W - 2 * M && size > 100) { size -= 6; c.font = `800 ${size}px ${TITLE}`; }
  c.fillStyle = '#FFFFFF'; c.fillText(F.s.title, M, 430 + size * 0.98 + 20 * (1 - ta));
  c.restore();
  // variante ?trouvaille : le dernier son trouvé de la session, en haut à droite (pochette penchée, deux lignes à sa gauche)
  if (h.find) {
    const a = enter(t, 1.5, 0.5), S = 132, x1 = W - M, cy = by + 34 + S / 2 - 8, tx = x1 - S - 26 + 30 * (1 - a), maxW = 470;
    const fit = (txt) => { if (c.measureText(txt).width <= maxW) return txt; let k = txt.length; while (k > 1 && c.measureText(`${txt.slice(0, k).trimEnd()}…`).width > maxW) k--; return `${txt.slice(0, k).trimEnd()}…`; };
    c.save(); c.globalAlpha = a;
    c.save(); c.translate(x1 - S / 2, cy); c.rotate(0.07 * a); c.scale(0.8 + 0.2 * a, 0.8 + 0.2 * a);
    c.shadowColor = hexA(colors.purple, 0.9); c.shadowBlur = 34; c.fillStyle = '#1b1722'; c.beginPath(); c.roundRect(-S / 2, -S / 2, S, S, 14); c.fill(); c.shadowBlur = 0;
    if (h.find.img) { c.save(); c.beginPath(); c.roundRect(-S / 2, -S / 2, S, S, 14); c.clip(); c.drawImage(h.find.img, -S / 2, -S / 2, S, S); c.restore(); }
    c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,0.9)'; c.beginPath(); c.roundRect(-S / 2, -S / 2, S, S, 14); c.stroke();
    c.restore();
    c.textAlign = 'right'; c.textBaseline = 'alphabetic';
    c.font = `700 22px ${UI}`; c.letterSpacing = '3px'; c.fillStyle = colors.purple300; c.fillText('MA DERNIÈRE TROUVAILLE', tx, cy - 30);
    c.letterSpacing = '0px';
    c.font = `700 38px ${UI}`; c.fillStyle = '#FFFFFF'; c.fillText(fit(h.find.title), tx, cy + 14);
    if (h.find.artist) { c.font = `600 28px ${UI}`; c.fillStyle = 'rgba(255,255,255,0.72)'; c.fillText(fit(h.find.artist), tx, cy + 52); }
    c.restore();
  }
  // trois chiffres, qui entrent l'un après l'autre
  const stats = [[F.s.n, '', 'artistes'], ...F.genres.map((g) => [g.pct, ' %', g.name])];
  const colW = (W - 2 * M) / 3, sy = 1405;
  stats.forEach(([v, suf, label], k) => {
    const a = enter(t, 0.9 + 0.06 * k), shown = v; // la valeur exacte dès l'entrée : une image arrêtée ne montre jamais un chiffre faux
    c.save(); c.globalAlpha = a; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.font = `800 110px ${TITLE}`; c.fillStyle = ACCENT; c.fillText(`${shown}${suf}`, M + k * colW, sy + 24 * (1 - a));
    c.font = `600 34px ${UI}`; c.fillStyle = 'rgba(255,255,255,0.82)'; c.fillText(label, M + k * colW, sy + 44 + 24 * (1 - a));
    c.restore();
  });
  // appel à l'action, en bas de la zone sûre
  const ca = enter(t, 1.3);
  c.save(); c.globalAlpha = ca;
  c.font = `700 42px ${UI}`; const txt = 'Fais la tienne sur Deezer', tw = c.measureText(txt).width;
  const bw = tw + 96, bh = 84, bx = (W - bw) / 2, byy = SAFE_BOTTOM - bh - 4 + 20 * (1 - ca);
  c.fillStyle = colors.purple; c.beginPath(); c.roundRect(bx, byy, bw, bh, bh / 2); c.fill();
  c.fillStyle = '#FFFFFF'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, W / 2, byy + bh / 2 + 2);
  c.restore();
}

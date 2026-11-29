// Le récap à partager (notes/brief-recap.md, mise à jour 22 h 15) : une vidéo de 30 s en 1080 × 1920, sept temps
// joués sur la même galaxie en 3D (recap-gl.js), sans coupe : la caméra enchaîne d'un temps à l'autre. Textes, logo et
// barre de progression en canvas 2D par-dessus. Le temps 7 est la carte finale de recap-final.js (session arrivée).
// frame(t) rend l'image à t ms : l'export vidéo rend les 900 images une à une (temps piloté, donc fluide même lent).
import { createScene, orbitCamera } from './recap-gl.js';
import { categories } from './perso-e.js';
import { drawFinal } from './recap-final.js';
import { constellation } from './perso-g.js';
import { famousTwin } from './filtres.js';

export const W = 1080, H = 1920, FPS = 30, TOTAL_MS = 30000;
const BG = '#0f0d13', PURPLE = '#A238FF', LIGHT = '#D09AFF';
const MX = 72;
const BEAT_DEFS = [
  { k: 'open', acc: LIGHT, base: 0.8 },
  { k: 'n1', acc: '#FF673D', base: 0.5 },
  { k: 'genres', acc: '#96F9F3', base: 0.62 },
  { k: 'top5', acc: '#FCFF60', base: 0.52 },
  { k: 'gem', acc: '#F673FF', base: 0.5 },
  { k: 'trip', acc: LIGHT, base: 0.55 },
  { k: 'final', acc: '#FCFF60', base: 0.3 },
];
// Cadences (?rythme=…) : les six coupes entre les sept temps (ms) et le début de chaque genre dans le temps 3.
// « base » est la v6. « mesure » cale les coupes sur les mesures de l'extrait (130 battements par minute, une mesure de
// 1 846 ms, la première à 29 ms) : la basse entre pour de bon à 7 414 ms, c'est là que commencent les genres.
const RHYTHMS = {
  base: { cuts: [3000, 7000, 14000, 19000, 23000, 26000], genres: [300, 2400, 4500] },
  mesure: { cuts: [3721, 7414, 14798, 18491, 22183, 25875], genres: [-300, 2769, 5077] },
};
const makeBeats = (cuts) => BEAT_DEFS.map((d, i) => ({ ...d, t0: i ? cuts[i - 1] : 0, t1: i < cuts.length ? cuts[i] : 30000 }));
// la cadence vaut pour toute la page (une seule variante par adresse) : createRecap la règle avant de préparer ses plans
let BEATS = makeBeats(RHYTHMS.base.cuts), G_AT = RHYTHMS.base.genres;
const BLEND = 650, PRE = 850, POST = 250; // la caméra part 850 ms avant la coupe et arrive 250 ms après : le sujet est cadré quand son titre entre
// bande réservée à la scène : au-dessus le titre, au-dessous le chiffre ; aucune pochette ni nom n'en sort
const BAND = { top: 560, bottom: 1310, left: 60, right: W - 60 };
const NUM_Y = 1490, LEG_Y = 1570; // ligne de base du chiffre et de sa légende (la légende touche la zone sûre du bas)
// pochettes d'un titre en duo qui montrent un autre artiste (celle d'Anitta montre The Weeknd) : jamais en vitrine d'un genre
const MISLEADING_COVERS = new Set([705649321]); // « Mes genres » : un genre toutes les 2,1 s, la caméra va de l'un à l'autre
const TOP5 = [150, 112, 104, 98, 94];
const N1_SIZE = 100, GEM_SIZE = 78; // côté (unités de carte) des pochettes du top 5, par rang // la caméra passe d'un plan au suivant entre t0 − BLEND et t0 + BLEND

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeIn = (t) => t * t * t;
const easeOutBack = (t) => { const c1 = 1.4, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };
const fr = (n) => Math.round(n).toLocaleString('fr-FR');
const loadImg = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });

/** Angle de la perpendiculaire à l'axe principal d'un nuage de points : la caméra regarde le long, ils s'étalent en largeur. */
function spreadView(pts) {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cz = pts.reduce((s, p) => s + p.z, 0) / pts.length;
  let sxx = 0, sxz = 0, szz = 0;
  for (const p of pts) { const dx = p.x - cx, dz = p.z - cz; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
  const axis = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const spread = Math.max(120, ...pts.map((p) => Math.hypot(p.x - cx, p.z - cz)));
  return { cx, cz, yaw: -axis + Math.PI / 2, spread };
}

/** Tout ce que le récap montre, calculé une fois : n°1, genres, top 5, pépite, voyage. */
function plan(M, data) {
  const N = data.nodes, P = (i) => ({ i, x: N[i].x, z: N[i].y, id: N[i].c });
  const top = [...M.idxs].sort((a, b) => M.w.get(b) - M.w.get(a));
  const r = (i) => Math.sqrt(M.w.get(i) / M.wmax);
  const cats = categories(M, data).slice(0, 3);
  const gcards = [];
  const dGenre = new Map((data.districts || []).map((d) => [d.name, d.genre]));
  cats.forEach((g, gi) => {
    // genre n°1 : ses 2 premiers ; genres 2 et 3 : une pochette, hors de mon top 5 (montré juste après, et un artiste
    // classé dans un genre qui n'est pas le sien sur la carte, comme Kendrick Lamar en jazz, troublerait la lecture)
    const top5set = new Set(top.slice(0, 5));
    let byW = [...g.idxs].sort((a, b) => M.w.get(b) - M.w.get(a));
    byW = byW.filter((i) => !MISLEADING_COVERS.has(N[i].c));
    if (gi > 0 && byW.some((i) => !top5set.has(i))) byW = byW.filter((i) => !top5set.has(i));
    const sure = byW.filter((i) => dGenre.get(N[i].s) === g.name);
    (sure.length ? sure : byW).slice(0, gi ? 1 : 2).forEach((i) => gcards.push({ ...P(i), gi, r: gi ? Math.max(0.75, r(i)) : r(i) }));
  });
  // chaque genre est éclairé et étiqueté là où sont ses pochettes montrées (pas au centre du continent)
  cats.forEach((g, gi) => { const m = gcards.filter((k) => k.gi === gi); if (m.length) { g.sx = m.reduce((a, k) => a + k.x, 0) / m.length; g.sz = m.reduce((a, k) => a + k.z, 0) / m.length; } else { g.sx = g.x; g.sz = g.y; } });
  const gview = spreadView(gcards);
  const top5 = top.slice(0, 5).map((i, k) => ({ ...P(i), k, r: r(i) }));
  const tview = spreadView(top5);
  // rangée face caméra, du n°5 (à gauche) au n°1 (à droite) : la caméra la parcourt en compte à rebours
  { const right = [Math.cos(tview.yaw), -Math.sin(tview.yaw)], slots = [4, 3, 2, 1, 0], gap = 42;
    const width = slots.reduce((a, k) => a + TOP5[k], 0) + gap * 4; let x = -width / 2;
    for (const k of slots) { const o = x + TOP5[k] / 2; top5[k].px = tview.cx + right[0] * o; top5[k].pz = tview.cz + right[1] * o; x += TOP5[k] + gap; }
    tview.width = width; }
  // pépite : mon artiste le moins suivi sur Deezer (parmi mes artistes : c'est mon récap), sans doublon d'un artiste
  // célèbre (famousTwin de filtres.js, la même règle que le filtre Underground de la galaxie)
  const mine = new Set(M.idxs), twin = famousTwin(data);
  const gem = [...M.idxs].filter((i) => N[i].f > 0 && N[i].c && !twin(N[i])).sort((a, b) => N[a].f - N[b].f)[0] ?? top[top.length - 1];
  // voyage : de mon n°1 à ma pépite en passant par tous mes artistes, toujours vers le plus proche non visité
  const left = new Set(M.idxs); left.delete(top[0]); left.delete(gem);
  const route = [top[0]];
  while (left.size) {
    const a = N[route[route.length - 1]]; let best = null, bd = Infinity;
    for (const i of left) { const d = (N[i].x - a.x) ** 2 + (N[i].y - a.y) ** 2; if (d < bd) { bd = d; best = i; } }
    route.push(best); left.delete(best);
  }
  route.push(gem);
  const all = spreadView(M.idxs.map(P));
  const stars = constellation(M, data).stars.slice(0, 7), d2 = (a, b) => (N[a].x - N[b].x) ** 2 + (N[a].y - N[b].y) ** 2;
  const edges = [], best = stars.slice(1).map((j) => ({ j, d: d2(j, stars[0]), from: stars[0] }));
  while (best.length) {
    let k = 0; for (let q = 1; q < best.length; q++) if (best[q].d < best[k].d) k = q;
    const { j, from } = best.splice(k, 1)[0]; edges.push([from, j]);
    for (const b of best) { const d = d2(b.j, j); if (d < b.d) { b.d = d; b.from = j; } }
  }
  const sview = spreadView(stars.map(P));
  const starPos = new Map(stars.map((i) => [i, { x: N[i].x, z: N[i].y }]));
  return { top, stars, starPos, edges, sview, n1: { ...P(top[0]), r: 1 }, cats, gcards, gview, top5, tview, gem: { ...P(gem), mine: mine.has(gem) }, route, all };
}

/** Plan de caméra de chaque temps, à l'avancement u (peut dépasser 1 : la caméra continue de dériver). */
// temps 6 quand la planète revient (A.closing) : la caméra recule pour la voir entière, tourne un peu, puis s'approche derrière la carte finale
// trace : durée du tracé ; out : la constellation (traits, étoiles, noms, textes) s'efface entièrement out ms avant la fin du
// temps 6, puis la carte finale arrive seule, cardIn ms avant le temps 7, en cardMs ms. Jamais deux figures à la fois.
const CL = { dist: [3650, 3350], pitch: [1.42, 1.28], yaw: [-0.16, 0.06], lookUp: [90, 90], end: 0.74, spin: 0.3, pre: 420, post: 600, trace: 1900, out: 650, cardIn: 250, cardMs: 500 };
function shot(k, u, A) {
  const p = rawShot(k, u, A), f = A.fit?.[k];
  if (!f) return p;
  return { ...p, x: p.x + Math.cos(p.yaw) * f.off, z: p.z - Math.sin(p.yaw) * f.off, dist: p.dist * f.ds, lookUp: p.lookUp + f.dl };
}
function rawShot(k, u, A) {
  const n1 = A.n1, g = A.gview, tv = A.tview, al = A.all;
  switch (k) {
    case 'open': {
      const e = easeInOut(clamp01(u));
      // essais d'ouverture (A, B, C) ; sans option, celle de la v6
      const G = GLOBES[A.opening];
      if (G?.zoom) { const z = easeIn(clamp01(u)) * 0.85 + 0.15 * clamp01(u); return { x: al.cx, z: al.cz, dist: Math.exp(lerp(Math.log(G.dist[0]), Math.log(G.dist[1]), z)), pitch: lerp(G.pitch[0], G.pitch[1], z), yaw: G.yaw[0] + (G.yaw[1] - G.yaw[0]) * u, lookUp: lerp(G.lookUp[0], G.lookUp[1], z) }; }
      if (G) return { x: al.cx + G.drift[0] * u, z: al.cz + G.drift[1] * u, dist: Math.exp(lerp(Math.log(G.dist[0]), Math.log(G.dist[1]), G.ease ? e : u)), pitch: lerp(G.pitch[0], G.pitch[1], G.ease ? e : u), yaw: G.yaw[0] + (G.yaw[1] - G.yaw[0]) * u, lookUp: lerp(G.lookUp[0], G.lookUp[1], G.ease ? e : u) };
      if (A.opening === 'A') return { x: al.cx, z: al.cz, dist: lerp(1350, 1180, u), pitch: lerp(0.5, 0.42, u), yaw: 0.2 + 0.25 * u, lookUp: 130 };
      if (A.opening === 'B') return { x: al.cx, z: al.cz, dist: Math.exp(lerp(Math.log(5200), Math.log(1500), e)), pitch: lerp(1.56, 0.62, e), yaw: 0.1 + 0.5 * e, lookUp: 0 };
      if (A.opening === 'C') return { x: al.cx, z: al.cz, dist: lerp(1900, 1550, u), pitch: lerp(0.95, 0.7, e), yaw: -0.3 + 0.6 * u, lookUp: 0 };
      return { x: al.cx, z: al.cz, dist: lerp(2500, 2100, u), pitch: 1.42, yaw: 0.2 + 0.12 * u, lookUp: 0 };
    }
    case 'n1': return { x: n1.x, z: n1.z, dist: lerp(520, 410, easeInOut(clamp01(u))), pitch: lerp(0.42, 0.3, easeInOut(clamp01(u))), yaw: 0.45 + 0.25 * u, lookUp: 52 };
    case 'genres': {
      const lt = u * (BEATS[2].t1 - BEATS[2].t0), seg = genreAt(lt, A.cats.length);
      const cur = A.cats[seg], prev = A.cats[Math.max(0, seg - 1)], m = seg === 0 ? 1 : easeInOut(clamp01((lt - G_AT[seg]) / 900));
      return { x: lerp(prev.sx, cur.sx, m), z: lerp(prev.sz, cur.sz, m), dist: 1250 + 60 * Math.sin(u * 3), pitch: 0.36, yaw: g.yaw + lerp(-0.12, 0.12, u), lookUp: 78 };
    }
    case 'top5': {
      // ?top5=faisceaux : plan large fixe sur les vraies positions, avec une légère poussée avant
      if (A.beam) {
        const bm = A.beam, wide = { x: bm.cx, z: bm.cz, dist: bm.dist * lerp(1.07, 1, easeOut(clamp01(bm.row ? u * 2 : u))), pitch: bm.pitch, yaw: tv.yaw, lookUp: bm.lookUp };
        if (!bm.row) return wide;
        // ?top5=faisceaux-rangee : après les faisceaux, la caméra descend vers la rangée et la parcourt du n°5 au n°1, en plus court
        const len = BEATS[3].t1 - BEATS[3].t0, k5 = len / 5000, lt = u * len, a = A.top5[4], b = A.top5[0], m = easeInOut(clamp01((lt - 2500 * k5) / (1450 * k5)));
        return mixShot(wide, { x: lerp(a.px, b.px, m), z: lerp(a.pz, b.pz, m), dist: 1120, pitch: 0.32, yaw: tv.yaw, lookUp: 72 }, easeInOut(clamp01((lt - ROW_GLIDE * k5 + 150) / 1050)));
      }
      const a = A.top5[4], b = A.top5[0], len = BEATS[3].t1 - BEATS[3].t0, k5 = len / 5000, m = easeInOut(clamp01((u * len - 500 * k5) / (3700 * k5)));
      return { x: lerp(a.px, b.px, m), z: lerp(a.pz, b.pz, m), dist: 1056, pitch: 0.32, yaw: tv.yaw, lookUp: 72 };
    }
    case 'gem': return { x: A.gem.x, z: A.gem.z, dist: lerp(470, 430, easeInOut(clamp01(u))), pitch: lerp(0.5, 0.36, easeInOut(clamp01(u))), yaw: tv.yaw - 0.3 + 0.3 * u, lookUp: 45 };
    case 'trip': { const sv = A.sview;
      if (A.closing) { const e = easeInOut(clamp01(u)); return { x: sv.cx, z: sv.cz, dist: lerp(CL.dist[0], CL.dist[1], e), pitch: lerp(CL.pitch[0], CL.pitch[1], e), yaw: tv.yaw + CL.yaw[0] + (CL.yaw[1] - CL.yaw[0]) * u, lookUp: lerp(CL.lookUp[0], CL.lookUp[1], e) }; }
      return { x: sv.cx, z: sv.cz, dist: lerp(sv.spread * 3.3, sv.spread * 3.6, u), pitch: lerp(0.95, 1.1, u), yaw: tv.yaw - 0.1 * u, lookUp: -sv.spread * 0.25 }; }
    default: {
      if (A.closing) { const p = rawShot('trip', 1, A), e = easeInOut(clamp01(u * 1.6)); return { ...p, dist: p.dist * lerp(1, CL.end, e), yaw: p.yaw + CL.spin * u }; } // la planète continue de tourner derrière la carte finale
      return { x: al.cx, z: al.cz, dist: 2600, pitch: 1.2, yaw: 0.3 * u, lookUp: 0 };
    }
  }
}
function mixShot(a, b, t) {
  let dy = b.yaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), dist: Math.exp(lerp(Math.log(a.dist), Math.log(b.dist), t)), pitch: lerp(a.pitch, b.pitch, t), yaw: a.yaw + dy * t, lookUp: lerp(a.lookUp, b.lookUp, t) };
}
function camAt(t, A) {
  const bi = beatIndex(t), B = BEATS[bi], u = (t - B.t0) / (B.t1 - B.t0);
  let p = shot(B.k, u, A), base = B.base;
  const next = BEATS[bi + 1], prev = BEATS[bi - 1];
  const far = (b) => A.closing && b?.k === 'trip', pre = (b) => (far(b) ? CL.pre : PRE), post = (b) => (far(b) ? CL.post : POST);
  if (next && t > next.t0 - pre(next)) {
    const m = easeInOut(clamp01((t - (next.t0 - pre(next))) / (pre(next) + post(next))));
    p = mixShot(p, shot(next.k, (t - next.t0) / (next.t1 - next.t0), A), m); base = lerp(base, next.base, m);
  } else if (prev && t < B.t0 + post(B)) {
    const m = easeInOut(clamp01((t - (B.t0 - pre(B))) / (pre(B) + post(B))));
    p = mixShot(shot(prev.k, (t - prev.t0) / (prev.t1 - prev.t0), A), p, m); base = lerp(prev.base, base, m);
  }
  return { p, base };
}
const beatIndex = (t) => Math.max(0, BEATS.findIndex((b) => t >= b.t0 && t < b.t1));
/** Genre montré à lt ms du début du temps 3 (G_AT : début de chaque genre). */
const genreAt = (lt, n) => { let seg = 0; for (let i = 1; i < Math.min(n, G_AT.length); i++) if (lt >= G_AT[i]) seg = i; return seg; };

/**
 * Cadrage automatique : pour chaque temps à pochettes, la caméra (distance, hauteur visée, décalage latéral) est réglée
 * pour que les pochettes debout et la place de leurs noms tiennent dans la bande BAND, au milieu du temps.
 */
function fitShots(A) {
  const sets = {
    n1: { cards: [{ x: A.n1.x, z: A.n1.z, size: N1_SIZE }], label: 95, minPx: 600 },
    gem: { cards: [{ x: A.gem.x, z: A.gem.z, size: GEM_SIZE }], label: 95, minPx: 560, top: 650 },
    trip: { cards: A.stars.map((i) => ({ x: A.starPos.get(i).x, z: A.starPos.get(i).z, size: 0 })), label: 20 },
  };
  A.fit = {};
  for (const [k, S] of Object.entries(sets)) {
    const f = (A.fit[k] = { ds: 1, dl: 0, off: 0 });
    for (let it = 0; it < 40; it++) {
      const p = shot(k, 0.55, A), cam = orbitCamera(p, W, H), ppu = 1920 / (0.686 * p.dist);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      const right = [Math.cos(p.yaw), -Math.sin(p.yaw)];
      for (const c of S.cards) {
        for (const [dx, h] of [[-0.5, 0], [0.5, 0], [-0.5, 1.1], [0.5, 1.1]]) {
          const q = cam.project(c.x + right[0] * dx * c.size, h * c.size, c.z + right[1] * dx * c.size);
          x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
        }
      }
      y1 += S.label; x0 -= 40; x1 += 40;
      const top = S.top ?? BAND.top, bw = BAND.right - BAND.left, bh = BAND.bottom - top, sw = (x1 - x0) / bw, sh = (y1 - y0) / bh, sz = Math.max(sw, sh);
      if (sz > 1) f.ds *= 1 + Math.min(0.15, (sz - 1) * 0.6); else if (sz < 0.85) f.ds *= 1 - Math.min(0.08, (0.85 - sz) * 0.4);
      if (S.minPx) f.ds = Math.min(f.ds, (1920 * S.cards[0].size) / (0.686 * S.minPx) / rawShot(k, 0.55, A).dist); // plancher de taille à l'écran
      f.dl += ((top + BAND.bottom) / 2 - (y0 + y1) / 2) / ppu * 0.7;
      f.off += ((x0 + x1) / 2 - W / 2) / ppu * 0.7;
    }
  }
  if (A.top5mode === 'faisceaux' || A.top5mode === 'faisceaux-rangee') beamLayout(A);
}

// --- ?top5=faisceaux : les cinq du top 5 à leur vraie place sur la carte, un faisceau puis la fiche, du n°5 au n°1 ---
const BEAM_AT = (k, len) => (200 + (4 - k) * 480) * (len / 5000); // départ du faisceau du rang k (0 = n°1), en ms depuis le début du temps
const BEAM_OUT = 900; // les fiches et les faisceaux se couchent avant que la caméra ne parte vers le temps suivant (elle passerait devant)
const BEAM_CARD = (len) => 200 * (len / 5000);                    // la fiche se lève ce délai après son faisceau
const ROW_GLIDE = 2150; // ?top5=faisceaux-rangee : départ des fiches vers la rangée (ms, pour un temps de 5 s)
/**
 * La fiche du rang p à lt ms du début du temps (qui dure len) : pied (x, z), côté, départ du faisceau (at), lever et
 * coucher de la fiche (tIn, tOut), entrée et sortie du nom, part du faisceau encore visible (beamOut).
 * Mode « rangée » : les faisceaux s'enchaînent plus vite, puis les fiches glissent vers leur rang et grandissent.
 */
function beamCard(A, p, lt, len) {
  const k5 = len / 5000, j = 4 - p.k;
  if (!A.beam.row) {
    const at = BEAM_AT(p.k, len), tIn = at + BEAM_CARD(len);
    return { x: p.bx, z: p.bz, size: p.bsize, at, tIn, tOut: len - BEAM_OUT, nameIn: tIn + 300, nameOut: len - BEAM_OUT - 60, beamOut: 1 - clamp01((lt - (len - BEAM_OUT)) / 320), row: false };
  }
  // les fiches de la rangée se couchent 800 ms avant la coupe : la caméra traverserait la rangée en repartant
  const at = (150 + j * 360) * k5, tG = ROW_GLIDE * k5, g = easeInOut(clamp01((lt - tG - j * 40) / 900));
  return { x: lerp(p.bx, p.px, g), z: lerp(p.bz, p.pz, g), size: lerp(p.bsize, TOP5[p.k], g), at, tIn: at + 150 * k5, tOut: len - 800, nameIn: tG + 550 + j * 50, nameOut: len - 860, beamOut: 1 - clamp01((lt - tG) / 450), row: true };
}
/**
 * Règle le plan large (distance, hauteur visée, décalage) pour que les cinq fiches tiennent entre le titre et la légende,
 * et écarte de côté celles qui se toucheraient (deux artistes voisins sur la carte) : la fiche se décale, le faisceau
 * reste à la vraie position. Résultat dans A.beam, et sur chaque p de A.top5 : bx, bz (pied de la fiche), bsize, bh.
 */
function beamLayout(A) {
  const tv = A.tview, yaw = tv.yaw, pitch = 0.62, right = [Math.cos(yaw), -Math.sin(yaw)], fwd = [-Math.sin(yaw), -Math.cos(yaw)];
  const pts = A.top5.map((p) => ({ p, lat: p.x * right[0] + p.z * right[1], dep: p.x * fwd[0] + p.z * fwd[1] }));
  const B = (A.beam = { cx: tv.cx, cz: tv.cz, dist: 2000, pitch, lookUp: 0, top: 700, bottom: 1470, unit: 0, row: A.top5mode === 'faisceaux-rangee' });
  const order = [...pts].sort((a, b) => a.lat - b.lat || a.p.k - b.p.k);
  let cam = null, c = 0.062; // c : côté d'une fiche rapporté à la distance (0,062 : environ 175 px à l'écran à toute distance)
  for (let it = 0; it < 80; it++) {
    const unit = (B.unit = c * B.dist);
    for (const q of pts) { q.size = unit * (q.p.k === 0 ? 1.32 : 1); q.dx = q.lat; }
    // deux fiches se gênent si elles sont à peu près à la même profondeur : on les écarte le long de l'axe droit de la caméra
    const near = (a, b) => Math.abs(a.dep - b.dep) * Math.sin(pitch) < Math.max(a.size, b.size) * Math.cos(pitch) + unit * 0.8;
    for (let pass = 0; pass < 80; pass++) for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
      const a = order[i], b = order[j]; if (!near(a, b)) continue;
      const need = ((a.size + b.size) / 2) * 1.17, d = b.dx - a.dx;
      if (d < need) { a.dx -= (need - d) / 2; b.dx += (need - d) / 2; }
    }
    for (const q of pts) { q.p.bx = q.p.x + right[0] * (q.dx - q.lat); q.p.bz = q.p.z + right[1] * (q.dx - q.lat); q.p.bsize = q.size; }
    cam = orbitCamera({ x: B.cx, z: B.cz, dist: B.dist, pitch, yaw, lookUp: B.lookUp }, W, H);
    const ppu = 1920 / (0.686 * B.dist);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of pts) {
      for (const [dx, h] of [[-0.5, 0], [0.5, 0], [-0.5, 1.12], [0.5, 1.12]]) {
        const v = cam.project(q.p.bx + right[0] * dx * q.size, h * q.size, q.p.bz + right[1] * dx * q.size);
        x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]);
      }
      const v = cam.project(q.p.x, 0, q.p.z); x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]);
    }
    y1 += 100; x0 -= 34; x1 += 34; // la place des noms (deux lignes) et une marge de côté
    // trop large : des fiches côte à côte gardent la même largeur à toute distance, on les rétrécit ; sinon on recule
    const sw = (x1 - x0) / (W - 2 * 60), sh = (y1 - y0) / (B.bottom - B.top), sz = Math.max(sw, sh);
    if (sw > 1 && c > 0.042) c *= Math.max(0.92, 1 / sw);
    else if (sz > 1) B.dist *= 1 + Math.min(0.15, (sz - 1) * 0.6);
    else if (sz < 0.94) B.dist *= 1 - Math.min(0.08, (0.94 - sz) * 0.4);
    if (sw < 0.88 && c < 0.062) c = Math.min(0.062, c * 1.02);
    B.lookUp += (((B.top + B.bottom) / 2 - (y0 + y1) / 2) / ppu) * 0.7;
    const off = (((x0 + x1) / 2 - W / 2) / ppu) * 0.7; B.cx += right[0] * off; B.cz += right[1] * off;
  }
  // hauteur de chaque faisceau : il s'arrête sous le titre, et ne dépasse pas 380 px
  for (const q of pts) {
    const a = cam.project(q.p.x, 0, q.p.z), b = cam.project(q.p.x, 100, q.p.z), perUnit = Math.max(0.2, (a[1] - b[1]) / 100);
    q.p.bh = Math.max(60, Math.min(380, a[1] - 560)) / perUnit;
  }
}

/** Position d'une pochette du top 5 : elle se lève à sa place sur la carte, puis glisse vers son rang du podium. */
function podium(p, t, B) {
  const g = 1; // directement sur la rangée, là où la caméra arrive
  return { x: lerp(p.x, p.px, g), z: lerp(p.z, p.pz, g) };
}

/** Une pochette qui se lève à tIn et se recouche à tOut (temps absolus, ms). */
function standing(t, tIn, tOut) {
  if (t < tIn) return { rise: 0, alpha: 0 };
  if (t < tOut) { const p = clamp01((t - tIn) / 750); return { rise: easeOutBack(p), alpha: clamp01(p * 4) }; }
  const q = clamp01((t - tOut) / 420); return { rise: 1 - easeIn(q), alpha: 1 - q };
}

// --- textes : entrée 350 ms (glisse + fondu), sortie 250 ms, 60 ms de décalage entre lignes ---
// titres de chaque temps : [texte, ligne de base, corps, couleur (null = blanc, 'acc' = couleur du temps)]
const TITLES = {
  open: [['Ma galaxie', 520, 150], ['2026', 660, 150, 'acc']],
  n1: [['Mon artiste n°1', 500, 130]],
  genres: [['Mes genres', 500, 136]],
  top5: [['Mon top 5', 500, 136]],
  gem: [['Mon artiste', 500, 118], ['le plus rare', 612, 118]],
  trip: [['Ma constellation', 500, 136]],
};
// « 43 % de mes favoris sont du rap », « de la pop », « de l'électro » : l'article de chaque genre de la carte
const GENRE_DU = { Afro: "de l'afro", Alternative: "de l'alternatif", Ambient: "de l'ambient", 'Chanson française': 'de la chanson française', Country: 'de la country', Dance: 'de la dance', Electro: "de l'électro", Films: 'des musiques de films', 'K-pop': 'de la K-pop', Pop: 'de la pop', 'R&B': 'du R&B', 'Soul & Funk': 'de la soul et du funk' };
const duGenre = (name) => GENRE_DU[name] || `du ${name.toLowerCase()}`;
// textes affichés : v6 (la base ; deux textes du temps 6 repris le 29 nov. après la revue à froid : « Ma constellation »
// sans « se dessine », « artistes que j'aime le plus ») et v7 (réécriture, notes/recap-textes.md) ; recap-final.js garde les siens
const TEXTS = {
  v6: {
    titles: TITLES,
    open: (all, mine) => `${all} artistes. ${mine} sont les miens.`,
    n1: 'titres aimés ou ajoutés à mes playlists',
    genre: (g) => `de mes coups de cœur vont au ${g.toLowerCase()}`,
    top5: 'classés par coups de cœur',
    gem: "fans sur Deezer. J'en fais partie.",
    trip: "artistes que j'aime le plus",
  },
  v7: {
    titles: { ...TITLES, gem: [['Mon artiste', 500, 118], ['le moins suivi', 612, 118]] },
    open: (all, mine) => `${all} artistes, ${mine} dans mes favoris`,
    n1: 'titres aimés ou ajoutés en playlist',
    genre: (g) => `de mes favoris sont ${duGenre(g)}`,
    top5: 'classés par titres aimés',
    gem: 'fans sur Deezer',
    trip: 'artistes les plus aimés',
  },
};
// v8 et v9 : la v7, avec un autre titre pour le temps 5 (« le moins suivi » est juste mais donne moins envie)
TEXTS.v8 = { ...TEXTS.v7, titles: { ...TEXTS.v7.titles, gem: [['Ma pépite', 500, 136]] } }; // le mot du filtre « Pépites » de l'appli
TEXTS.v9 = { ...TEXTS.v7, titles: { ...TEXTS.v7.titles, gem: TITLES.gem } }; // « Mon artiste le plus rare », légende sobre de la v7
// v10, les textes du récap par défaut (Nicolas, 29 nov. 10 h 30 : « 39 sont les miens ??? ») : une seule phrase par légende,
// sans chute (« J'en fais partie. ») ni tournure forcée (« vont au rap », « classés par coups de cœur »)
TEXTS.v10 = { ...TEXTS.v9, open: (all, mine) => `${mine} artistes dans mes favoris, sur ${all}`, top5: 'classés par nombre de titres aimés', trip: "artistes que j'aime le plus" };
// ouvertures « globe » (?ouverture=…) : la carte est collée sur le haut d'une sphère de rayon R (unités de carte, la
// carte en fait 1 200 de côté), qui tourne lentement (drift : le pôle glisse sur la carte) puis s'aplatit quand la
// caméra plonge vers mon n°1 (de flat[0] à flat[1] ms). dist, pitch, yaw, lookUp : début et fin du plan d'ouverture.
const GLOBES = {
  globe: { R: 640, dist: [1750, 1600], pitch: [0.62, 0.56], yaw: [0.05, 0.4], lookUp: [60, 40], drift: [40, -30], flat: [1950, 2950], stars: 0.7 },
  'globe-doux': { R: 1250, dist: [2000, 1850], pitch: [0.8, 0.74], yaw: [0.15, 0.4], lookUp: [170, 150], drift: [30, -20], flat: [1950, 2950], stars: 0.5 },
  planete: { R: 430, dist: [3000, 2650], pitch: [1.15, 1.0], yaw: [-0.35, 0.25], lookUp: [-200, -180], drift: [0, 0], flat: [1900, 2950], stars: 0.9, ease: true },
  // reprises du 29 nov. au matin (Nicolas : « continue d'itérer sur ces 3 idées ») : le globe tourne pour de bon
  // (cap de la caméra autour de son axe, la lumière reste fixe à l'image) et la caméra avance pendant tout le temps 1
  'globe-2': { R: 600, dist: [1900, 1500], pitch: [0.6, 0.52], yaw: [-0.35, 0.55], lookUp: [40, 30], drift: [60, -40], flat: [1950, 2950], stars: 0.8 },
  'globe-doux-2': { R: 1100, dist: [2150, 1700], pitch: [0.86, 0.7], yaw: [-0.2, 0.5], lookUp: [150, 110], drift: [50, -30], flat: [1950, 2950], stars: 0.6 },
  // la planète entière : la carte l'enveloppe presque jusqu'à l'antipode (R 330), elle tourne sur elle-même, puis zoom
  'planete-2': { R: 330, dist: [2150, 1350], pitch: [0.78, 0.92], yaw: [-0.75, 0.3], lookUp: [-120, 10], drift: [0, 0], flat: [1900, 2950], stars: 1, ease: true, zoom: true },
};
// intro (?intro=planete) : avant le temps 1, la carte vue de dessus comme dans Ma galaxie se bombe et s'enroule en
// planète, qui tourne sur elle-même ; le récap part ensuite par un zoom. Durée en ms, jouée de −durée à 0.
const INTROS = { planete: 3400 };
const LOOKS = { couleurs: 1, lueur: 2 }; // ?rendu= : la planète soignée (recap-gl.js, FS_GLOBE)
// courbure gardée (?courbure=…) : après la plongée le sol ne redevient pas plat, il reste le haut d'une sphère dont le
// rayon vaut k fois la distance de la caméra (l'horizon se voit donc autant de près que de loin). on : part de lumière
// de côté et de liseré d'atmosphère gardée.
const CURVES = { legere: { k: 5.5, on: 0.3, stars: 0.5 }, marquee: { k: 2.3, on: 0.55, stars: 0.7 } };
const T_IN = -220;
// les sujets se lèvent 250 ms avant la coupe, pendant le déplacement de la caméra : ils sont là en même temps que le titre
const S_IN = -250; // un titre commence à entrer 220 ms avant la coupe, pendant la sortie du précédent
function drawTitle(c, B, at, titles = TITLES) {
  (titles[B.k] || []).forEach(([s, y, fs, col], line) => text(c, s, MX, y, TITLE(fs), col === 'acc' ? B.acc : '#FFFFFF', at(line)));
}
function anim(t, tIn, tOut, line = 0) {
  const a = t - (tIn + line * 60), b = t - (tOut + line * 60);
  if (a < 0 || b >= 250) return null;
  if (b >= 0) { const p = easeOut(clamp01(b / 250)); return { alpha: 1 - p, dy: -20 * p }; }
  const p = easeOut(clamp01(a / 350)); return { alpha: p, dy: 28 * (1 - p) };
}
function text(c, s, x, y, font, color, a, align = 'left') {
  if (!a || a.alpha <= 0) return;
  c.globalAlpha = a.alpha; c.font = font; c.fillStyle = color; c.textAlign = align; c.textBaseline = 'alphabetic';
  c.fillText(s, x, y + a.dy); c.globalAlpha = 1;
}
const TITLE = (px) => `800 ${px}px "Deezer Condensed", "Arial Narrow", sans-serif`;
const UI = (px, w = 700) => `${w} ${px}px "Deezer Normal", system-ui, sans-serif`;

/** Nom sous une pochette debout (résolution de collision : on descend jusqu'à trouver la place). */
function labelUnder(c, boxes, s, x, y, font, color, a) {
  if (!a) return;
  c.font = font; const tw = c.measureText(s).width;
  let lx = Math.max(MX + tw / 2, Math.min(W - MX - tw / 2, x)), ly = Math.max(BAND.top + 40, Math.min(BAND.bottom, Number.isFinite(y) ? y : BAND.bottom));
  const hit = (x, y) => boxes.some((b) => x - tw / 2 < b[2] && x + tw / 2 > b[0] && y - 40 < b[3] && y + 6 > b[1]);
  if (hit(lx, ly)) {
    const tries = [];
    for (let k = 1; k < 8; k++) tries.push([lx + k * 60, ly], [lx - k * 60, ly], [lx, ly - k * 46]);
    const ok = tries.map(([x, y]) => [Math.max(MX + tw / 2, Math.min(W - MX - tw / 2, x)), Math.max(BAND.top + 40, y)]).find(([x, y]) => !hit(x, y));
    if (ok) [lx, ly] = ok;
  }
  boxes.push([lx - tw / 2 - 16, ly - 42, lx + tw / 2 + 16, ly + 8]);
  c.save(); c.shadowColor = 'rgba(0,0,0,0.85)'; c.shadowBlur = 14; text(c, s, lx, ly, font, color, a, 'center'); c.restore();
}

/**
 * Prépare le récap pour un profil : scène WebGL, sol (atlas des pochettes aux positions de la carte), grandes pochettes,
 * polices, logo. Renvoie { frame(t) → canvas 1080 × 1920 }.
 */
/**
 * Variante de l'ouverture à t (ms) : sol courbé (A), allumage en anneau depuis mon n°1 (C). null pour la v6 et B.
 * Le centre de la courbure suit la cible de la caméra, pour que le sujet regardé reste à plat.
 */
function openingFx(opening, t, p, A) {
  const G = GLOBES[opening], K = CURVES[A.curve], d = BEATS[0].t1 - 3000; // le temps 1 peut durer plus de 3 s (?rythme=) : tout se décale d'autant
  if (K) {
    const f = G ? 1 - smooth01((t - d - G.flat[0]) / (G.flat[1] - G.flat[0])) : 0;
    const cl = A.closing ? smooth01((t - (BEATS[5].t0 - CL.pre)) / 1300) : 0; // la planète se referme pour la constellation
    return { globe: { x: p.x, z: p.z, R: 1 / ((G ? f / G.R : 0) + (cl ? cl / A.closing.R : 0) + (1 - f - cl) / (K.k * p.dist)), on: lerp(K.on, 1, Math.max(smooth01(f * 1.6), cl)), stars: lerp(K.stars, G ? G.stars : K.stars, Math.max(f, cl)) } };
  }
  if (G) {
    const f = 1 - smooth01((t - d - G.flat[0]) / (G.flat[1] - G.flat[0])); if (f < 0.004) return null;
    return { globe: { x: p.x, z: p.z, R: G.R / f, on: smooth01(f * 1.6), stars: G.stars } };
  }
  if (opening === 'A') {
    const f = 1 - smooth01((t - d - 1900) / 1300); if (f <= 0) return null;
    return { curve: { x: p.x, z: p.z, k: f / 620 }, disk: { x: p.x, z: p.z, r: 900 / f } };
  }
  if (opening === 'C') {
    const r = 2400 * easeIn(clamp01((t - 500) / (2300 + d))); if (r >= 2399) return null;
    return { reveal: { x: A.n1.x, z: A.n1.z, r, on: 1 } };
  }
  return null;
}
const smooth01 = (x) => { const q = clamp01(x); return q * q * (3 - 2 * q); };

/** Variante demandée dans l'adresse : #/galaxie?perso=R&ouverture=globe&textes=v7&rythme=mesure. Sans paramètre, la base (v6). */
/** Début de chaque temps, en ms, pour la cadence en cours (le toucher du récap sur téléphone saute d'un temps à l'autre). */
export const beatStarts = () => BEATS.map((b) => b.t0);

export function urlVariant() {
  try { const q = new URLSearchParams(location.hash.split('?')[1] || ''); return { opening: q.get('ouverture') || undefined, texts: q.get('textes') || undefined, rhythm: q.get('rythme') || undefined, curve: q.get('courbure') || undefined, top5: q.get('top5') || undefined, intro: q.get('intro') || undefined, look: q.get('rendu') || undefined, classic: q.has('classique'), find: q.has('trouvaille') ? q.get('trouvaille') || 'session' : undefined }; } catch { return {}; }
}

// Variante ?trouvaille : la carte finale rappelle le dernier son trouvé de la session (fredonné ou demandé à l'agent).
// « session » (ou ?trouvaille sans valeur) lit le son que la carte garde en sessionStorage (map/socle.js, « carte:etoile ») ;
// « demo » montre le son fredonné de la démo sans passer par le parcours (le même que ?arrivee=1, arrivee.js).
const DEMO_FIND = { title: 'Menina de Vermelho', artist: { name: 'MC Menor JP' }, coverUrl: 'https://cdn-images.dzcdn.net/images/cover/fa4bd5cc4b37e4781e08083f3c3d4fde/500x500-000000-80-0-0.jpg' };
async function resolveFind(v) {
  if (!v) return null;
  let t = null;
  if (v === 'demo') t = DEMO_FIND;
  else { try { t = JSON.parse(sessionStorage.getItem('carte:etoile') || 'null'); } catch { /* pas de stockage : pas de ligne */ } }
  if (!t?.title) return null;
  const md5 = t.album?.md5 || t.album?.md5_image, raw = t.coverUrl || t.cover || (md5 ? `https://cdn-images.dzcdn.net/images/cover/${md5}/500x500-000000-80-0-0.jpg` : '');
  const src = !raw ? '' : /^https?:/.test(raw) ? `/socle/img?u=${encodeURIComponent(raw)}` : raw; // même origine : le canevas reste exportable
  return { title: String(t.title), artist: String(t.artist?.name || ''), img: src ? await loadImg(src) : null };
}

// Le récap joué sans paramètre depuis le 29 nov. 9 h (choix de Nicolas, cartes 24, 22 et 30 de la galerie) : globe de
// trois quarts, planète aux couleurs des genres, courbure marquée gardée, top 5 en faisceaux puis en rangée, et la
// carte 2D qui devient la planète avant le temps 1. Dès qu'un paramètre de variante est donné, on repart de la v6 et
// seuls les paramètres donnés s'appliquent (les liens de la galerie restent ce qu'ils étaient) ; ?classique rend la v6.
const DEFAULTS = { opening: 'globe-2', look: 'couleurs', curve: 'marquee', top5: 'faisceaux-rangee', intro: 'planete', texts: 'v10' };
const KEYS = ['opening', 'texts', 'rhythm', 'find', 'curve', 'top5', 'intro', 'look'];
/** Variante jouée : les options données, sinon l'adresse, sinon le récap par défaut. */
export function variant(o = {}) {
  const u = urlVariant(), v = Object.fromEntries(KEYS.map((k) => [k, o[k] ?? u[k]]));
  return o.classic || u.classic || KEYS.some((k) => v[k] !== undefined) ? v : { ...v, ...DEFAULTS };
}
/** Durée de l'intro d'une variante, en ms (0 : pas d'intro). */
export const introOf = (v) => INTROS[v?.intro] || 0;

export async function createRecap(M, data, o = {}) {
  const opts = variant(o);
  { const R = RHYTHMS[opts.rhythm] || RHYTHMS.base; BEATS = makeBeats(R.cuts); G_AT = R.genres; }
  const T = TEXTS[opts.texts] || TEXTS.v6;
  const scene = createScene(W, H);
  if (!scene) throw new Error('WebGL2 indisponible');
  const [aj, atlasImg, logo] = await Promise.all([
    fetch('/map/data/covers-atlas.json').then((r) => r.json()), loadImg('/map/data/covers-atlas.jpg'), loadImg('/brand/logo-horizontal-blanc.png'),
  ]);
  const at = new Map(aj.albums.map((id, k) => [id, k]));
  // sol : 4096 px pour 1200 unités de carte
  const R = 600, S2 = 4096, kx = S2 / (2 * R), side = 8.8 * kx;
  const gcv = document.createElement('canvas'); gcv.width = S2; gcv.height = S2;
  const gc = gcv.getContext('2d'); gc.fillStyle = BG; gc.fillRect(0, 0, S2, S2);
  // couleurs relevées une seule fois sur l'atlas (un filtre par vignette prendrait des minutes en rendu logiciel)
  const atl = document.createElement('canvas'); atl.width = atlasImg.width; atl.height = atlasImg.height;
  const ac = atl.getContext('2d'); ac.filter = 'saturate(1.35) contrast(1.12) brightness(1.12)'; ac.drawImage(atlasImg, 0, 0);
  for (const n of data.nodes) {
    const x = (n.x + R) * kx, y = (n.y + R) * kx, a = at.get(n.c);
    if (a === undefined) { gc.fillStyle = 'rgba(208,154,255,0.45)'; gc.fillRect(x - 3, y - 3, 6, 6); continue; }
    gc.drawImage(atl, (a % aj.cols) * aj.tile, Math.floor(a / aj.cols) * aj.tile, aj.tile, aj.tile, x - side / 2, y - side / 2, side, side);
  }
  scene.setGround(gcv, [-R, -R, R, R]);
  const A = plan(M, data), N = data.nodes;
  const introMs = INTROS[opts.intro] || 0; let farCv = null, st = null;
  if (introMs && !GLOBES[opts.opening]) opts.opening = 'planete-2'; // l'intro finit sur une planète : il en faut une
  A.opening = opts.opening || null; A.curve = opts.curve || null; A.top5mode = opts.top5 || null; A.look = LOOKS[opts.look] || 0;
  // globe + courbure gardée : au temps 6 la planète revient en entier, la constellation se trace dessus, et la carte finale arrive devant elle
  A.closing = A.curve && GLOBES[A.opening] ? { R: 900, lab: new Map() } : null;
  if (A.look) {
    // la carte vue de loin : une tache de la couleur du genre par artiste, qui se fondent en continents
    const FS = 1024, fk = FS / (2 * R), fcv = document.createElement('canvas'); fcv.width = FS; fcv.height = FS;
    const fc = fcv.getContext('2d'); fc.fillStyle = '#000'; fc.fillRect(0, 0, FS, FS);
    const dots = new Map();
    for (const n of data.nodes) {
      const col = n.col || '#D09AFF';
      if (!dots.has(col)) { const d = document.createElement('canvas'); d.width = d.height = 48; const dc = d.getContext('2d'), g = dc.createRadialGradient(24, 24, 0, 24, 24, 24); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); dc.fillStyle = g; dc.fillRect(0, 0, 48, 48); dots.set(col, d); }
      fc.globalAlpha = 0.3; fc.drawImage(dots.get(col), (n.x + R) * fk - 17, (n.y + R) * fk - 17, 34, 34);
    }
    scene.setFar(fcv); farCv = fcv;
  }
  fitShots(A);
  if (A.closing) {
    A.fit.trip = null; // cadré à la main : la planète entière, pas la carte à plat
    // instant où le tracé atteint chaque étoile (ms depuis le début du temps 6) : les faisceaux, les éclats et les noms partent de là
    const E = A.edges.length, reach = (y) => { let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (easeInOut(m) < y) lo = m; else hi = m; } return hi * CL.trace - 250; };
    A.closing.order = [A.stars[0], ...A.edges.map((e) => e[1])]; A.closing.at = A.closing.order.map((_, k) => (k ? reach(k / E) : 150));
  }
  const want = new Set([A.n1.i, ...A.gcards.map((c) => c.i), ...A.top5.map((c) => c.i), A.gem.i, ...A.top.slice(0, 3)]);
  const imgs = new Map();
  await Promise.all([...want].map(async (i) => { const im = await loadImg(`/map/data/covers/${N[i].c}.jpg`); if (im) { imgs.set(i, im); scene.setCover(N[i].c, im); } }));
  await Promise.all([TITLE(130), UI(44), UI(30, 500), '700 36px "Deezer Normal"'].map((f) => document.fonts.load(f).catch(() => {})));
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const fin = document.createElement('canvas'); fin.width = W; fin.height = H;
  const atlas = { img: atlasImg, tile: aj.tile, cols: aj.cols, index: at };
  const fh = { colors: { bg: BG, purple: PURPLE, purple300: LIGHT, white: '#FFFFFF', acid: '#FCFF60', orange: '#FF673D', teal: '#96F9F3' }, fonts: { title: '"Deezer Condensed"', ui: '"Deezer Normal"' }, cover: (i) => imgs.get(i) || null, atlas, logo, segments: 7, chrome: false };
  const FR = { model: M, data };
  fh.find = await resolveFind(opts.find);

  /** Pochettes debout et projecteurs à t. */
  function actors(t) {
    const cards = [], spots = [], beams = [];
    const b = (k) => BEATS.find((x) => x.k === k);
    const sz = (r, lo, hi) => lerp(lo, hi, r);
    { const B = b('n1'), s = standing(t, B.t0 + S_IN, B.t1 - 380); cards.push({ id: A.n1.id, x: A.n1.x, z: A.n1.z, size: N1_SIZE, ...s, halo: 0.7 * s.alpha, haloCol: B.acc }); spots.push({ x: A.n1.x, z: A.n1.z, r: 90, a: 0.9 * s.alpha, col: B.acc }); }
    { const B = b('genres');
      const gOut = (gi) => (gi < A.cats.length - 1 ? B.t0 + G_AT[gi + 1] + 150 : B.t1 - 380);
      A.gcards.forEach((g) => { const s = standing(t, B.t0 + (g.gi ? G_AT[g.gi] - 150 : S_IN), gOut(g.gi)); cards.push({ id: g.id, x: g.x, z: g.z, size: sz(g.r, 70, 160), ...s, halo: 0.55 * s.alpha, haloCol: B.acc }); });
      A.cats.forEach((g, gi) => { const s = standing(t, B.t0 + (gi ? G_AT[gi] - 150 : S_IN), gOut(gi)); spots.push({ x: g.sx, z: g.sz, r: 130, a: 0.85 * Math.min(1, s.rise), col: B.acc }); }); }
    if (A.beam) { // ?top5=faisceaux : le faisceau part de la vraie position, la fiche se lève juste après (un peu décalée si elle gêne sa voisine)
      const B = b('top5'), len = B.t1 - B.t0, lt = t - B.t0, u0 = A.beam.unit;
      A.top5.forEach((p) => {
        const k = beamCard(A, p, lt, len), a = lt - k.at, s = standing(t, B.t0 + k.tIn, B.t0 + k.tOut);
        cards.push({ id: p.id, x: k.x, z: k.z, size: k.size, ...s, halo: (k.row ? 0.5 : 0.26) * s.alpha, haloCol: B.acc }); // sur la carte, quatre halos voisins s'additionnent : plus doux
        if (a <= 0 || k.beamOut <= 0) return;
        const burst = 1 - smooth01((a - 240) / 650); // l'éclat du départ, puis une colonne fine qui reste
        beams.push({ x: p.x, z: p.z, h: p.bh * easeOut(clamp01(a / 160)), w: u0 * lerp(0.2, 0.46, burst), a: lerp(0.5, 1, burst) * k.beamOut, col: B.acc, flash: u0 * lerp(0.35, 1.5, burst) });
      });
    } else { const B = b('top5'); A.top5.forEach((p) => { const s = standing(t, B.t0 + S_IN + (4 - p.k) * 100, B.t1 - 380), q = podium(p, t, B); cards.push({ id: p.id, x: q.x, z: q.z, size: TOP5[p.k], ...s, halo: 0.5 * s.alpha, haloCol: B.acc }); }); }
    { const B = b('gem'), s = standing(t, B.t0 + S_IN, B.t1 - 380); cards.push({ id: A.gem.id, x: A.gem.x, z: A.gem.z, size: GEM_SIZE, ...s, halo: 0.65 * s.alpha, haloCol: B.acc }); spots.push({ x: A.gem.x, z: A.gem.z, r: 70, a: 0.7 * s.alpha, col: B.acc }); }
    if (A.closing) { // constellation sur la planète : chaque étoile atteinte lance un faisceau fin, qui tient jusqu'à la carte finale
      const B = b('trip'), lt = t - B.t0, len = B.t1 - B.t0;
      if (lt > 0 && lt < len) {
        const out = 1 - smooth01((lt - (len - CL.out)) / 350);
        A.closing.order.forEach((i, k) => {
          const since = lt - A.closing.at[k], a = clamp01(since / 300); if (a <= 0) return;
          const burst = 1 - smooth01(since / 800), q = A.starPos.get(i);
          beams.push({ x: q.x, z: q.z, h: (k ? 210 : 300) * easeOut(a), w: lerp(20, 44, burst), a: lerp(0.6, 1, burst) * out, col: LIGHT, flash: lerp(50, 150, burst) });
        });
      }
    }
    return { cards: cards.filter((c) => c.alpha > 0), spots: spots.filter((s) => s.a > 0.01).sort((p, q) => q.a - p.a).slice(0, 4), beams };
  }

  function overlay(c, t, cam, gp) {
    const bi = beatIndex(t), B = BEATS[bi], lt = t - B.t0, tOut = B.t1 - B.t0 - (A.closing && B.k === 'trip' ? CL.out : 300), acc = B.acc;
    const L = (tin, line = 0) => anim(lt, tin, tOut, line);
    const boxes = [];
    const under = (p) => gp(p.x, p.z);
    switch (B.k) {
      case 'open': {
        drawTitle(c, B, (line) => L(-400, line), T.titles);
        // mes artistes s'allument dans la galaxie, pour que la phrase soit vraie à l'image
        { const g0 = A.opening === 'C' ? 150 : 1000, a = clamp01((lt - g0) / 500) * (1 - clamp01((lt - (B.t1 - 300)) / 300));
          if (a > 0) { c.save(); c.globalCompositeOperation = 'lighter';
            for (const i of M.idxs) { const w = warp(N[i].x, N[i].y, cam), av = a * w[3]; if (av <= 0.01) continue; const q = cam.project(w[0], w[1], w[2]); const g = c.createRadialGradient(q[0], q[1], 0, q[0], q[1], 26);
              g.addColorStop(0, `rgba(208,154,255,${0.95 * av})`); g.addColorStop(0.25, `rgba(162,56,255,${0.6 * av})`); g.addColorStop(1, 'rgba(162,56,255,0)');
              c.fillStyle = g; c.fillRect(q[0] - 26, q[1] - 26, 52, 52); }
            c.restore(); } }
        { const s0 = T.open(fr(N.length), M.idxs.length); c.font = UI(44); const tw = c.measureText(s0).width; // la légende tient toujours dans la largeur
          text(c, s0, MX, 1500, UI(Math.floor(44 * Math.min(1, (W - 2 * MX) / tw))), '#FFFFFF', L(700)); }
        break;
      }
      case 'n1': {
        drawTitle(c, B, (line) => L(T_IN, line), T.titles);
        const p = under(A.n1); labelUnder(c, boxes, N[A.n1.i].n, p[0], p[1] + 70, TITLE(72), '#FFFFFF', L(450));
        const v = M.w.get(A.n1.i) * easeOut(clamp01((lt - 800) / 900));
        text(c, fr(v), MX, NUM_Y, TITLE(220), acc, L(800));
        text(c, T.n1, MX, LEG_Y, UI(42), '#FFFFFF', L(800, 1));
        break;
      }
      case 'genres': {
        drawTitle(c, B, (line) => L(T_IN, line), T.titles);
        A.cats.forEach((g, gi) => {
          // fondu croisé : le chiffre du genre suivant entre 200 ms après la sortie du précédent
          const tIn = gi ? G_AT[gi] + 100 : G_AT[0] + 450, segOut = gi < A.cats.length - 1 ? G_AT[gi + 1] - 100 : tOut;
          const a = anim(lt, gi ? tIn : G_AT[0] + 350, segOut); if (a) {
            const mine = A.gcards.filter((k) => k.gi === gi).map((k) => gp(k.x, k.z));
            const fx = mine.length ? mine.reduce((v, q) => v + q[0], 0) / mine.length : gp(g.sx, g.sz)[0];
            const fy = mine.length ? Math.max(...mine.map((q) => q[1])) : gp(g.sx, g.sz)[1];
            labelUnder(c, boxes, g.name.toUpperCase(), fx, fy + 62, TITLE(54), '#FFFFFF', a);
          }
          const na = anim(lt, tIn, segOut), la = anim(lt, tIn, segOut, 1);
          text(c, `${Math.round(g.share * 100)} %`, MX, NUM_Y, TITLE(220), acc, na); // la valeur exacte dès l'entrée, la même que sur la carte finale
          text(c, T.genre(g.name), MX, LEG_Y, UI(44), '#FFFFFF', la);
        });
        break;
      }
      case 'top5': {
        drawTitle(c, B, (line) => L(T_IN, line), T.titles);
        const bm = A.beam, len5 = B.t1 - B.t0;
        for (const p of [...A.top5].reverse()) {
          const bk = bm ? beamCard(A, p, lt, len5) : null, onMap = bm && !bm.row; // onMap : les fiches restent sur la carte
          const s = standing(t, B.t0 + (bk ? bk.tIn : S_IN + (4 - p.k) * 100), bk ? B.t0 + bk.tOut : B.t1 - 380); if (s.alpha < 0.2) continue;
          const size = bk ? bk.size : TOP5[p.k], rise = Math.min(1, s.rise);
          const q = bk || podium(p, t, B), topP = gp(q.x, q.z, size * rise + size * 0.05), bot = gp(q.x, q.z, size * 0.05);
          const r = Math.max(20, Math.min(36, (bot[1] - topP[1]) * 0.13));
          c.save(); c.globalAlpha = s.alpha; c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 12;
          c.fillStyle = acc; c.beginPath(); c.arc(topP[0], topP[1], r, 0, Math.PI * 2); c.fill(); c.shadowBlur = 0;
          c.fillStyle = BG; c.font = TITLE(Math.round(r * 1.5)); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(`${p.k + 1}`, topP[0], topP[1] + r * 0.06);
          c.restore();
          const f = gp(q.x, q.z), la = bk ? anim(lt, bk.nameIn, bk.nameOut) : L(1100 * ((B.t1 - B.t0) / 5000) + (4 - p.k) * 80);
          if (la) {
            // largeur permise : la pochette plus l'écart avec ses voisines (deux noms voisins ne se touchent jamais)
            const cardPx = Math.abs(bot[1] - topP[1]) / Math.max(0.05, rise), maxW = onMap ? cardPx * 1.12 : cardPx * (1 + 36 / size);
            let fs = 34, lines;
            for (;;) {
              c.font = UI(fs); lines = [''];
              for (const w of N[p.i].n.split(' ')) { const t2 = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${w}` : w; if (c.measureText(t2).width <= maxW || !lines[lines.length - 1]) lines[lines.length - 1] = t2; else if (lines.length < 2) lines.push(w); else lines[1] += ` ${w}`; }
              if (fs <= 24 || Math.max(...lines.map((ln) => c.measureText(ln).width)) <= maxW) break;
              fs -= 2;
            }
            // un nom qui toucherait le bord s'efface avant d'être coupé
            const half = Math.max(...lines.map((ln) => c.measureText(ln).width)) / 2;
            const edge = clamp01(Math.min(f[0] - half - 24, W - 24 - f[0] - half) / 60 + 1) * clamp01(Math.min(f[0] - half - 24, W - 24 - f[0] - half) >= 0 ? 1 : 0);
            const lh = fs * 1.12;
            if (edge > 0) {
              c.save(); c.shadowColor = 'rgba(0,0,0,0.85)'; c.shadowBlur = 14;
              lines.forEach((ln, j) => text(c, ln, f[0], Math.min((onMap ? bm.bottom : BAND.bottom) - (lines.length - 1 - j) * lh, f[1] + (onMap ? 44 : 50) + j * lh), UI(fs), '#FFFFFF', { ...la, alpha: la.alpha * edge }, 'center'));
              c.restore();
            }
          }
        }
        text(c, T.top5, MX, LEG_Y, UI(44), '#FFFFFF', L(700));
        break;
      }
      case 'gem': {
        drawTitle(c, B, (line) => L(T_IN, line), T.titles);
        const f = under(A.gem); labelUnder(c, boxes, N[A.gem.i].n, f[0], f[1] + 60, TITLE(60), '#FFFFFF', L(650));
        text(c, fr(N[A.gem.i].f * easeOut(clamp01((lt - 800) / 1000))), MX, NUM_Y, TITLE(220), acc, L(800));
        text(c, T.gem, MX, LEG_Y, UI(42), '#FFFFFF', L(800, 1));
        break;
      }
      case 'trip': {
        // le tracé : de mon n°1 à ma pépite, à travers tous mes artistes
        // la figure de ma carte finale (mêmes 7 étoiles, mêmes traits), tracée trait par trait
        const pj = (i) => gp(N[i].x, N[i].y);
        const prog = easeInOut(clamp01((lt + 250) / (A.closing ? CL.trace : 2300))) * A.edges.length;
        const fo = A.closing ? 1 - smooth01((lt - tOut) / 250) : 1; // la figure s'efface avec ses textes
        c.save(); c.beginPath(); c.rect(0, A.closing ? 560 : 700, W, H); c.clip(); c.lineJoin = 'round'; c.lineCap = 'round'; c.globalAlpha = fo;
        const reached = new Set([A.stars[0]]);
        for (const [lw, col, blur] of [[14, 'rgba(162,56,255,0.35)', 24], [5, LIGHT, 10], [2, '#FFFFFF', 0]]) {
          c.lineWidth = lw; c.strokeStyle = col; c.shadowColor = PURPLE; c.shadowBlur = blur; c.beginPath();
          A.edges.forEach(([a, b2], k) => {
            const f = clamp01(prog - k); if (f <= 0) return;
            const p = pj(a), q = pj(b2); c.moveTo(p[0], p[1]); c.lineTo(lerp(p[0], q[0], f), lerp(p[1], q[1], f));
            if (f >= 1) reached.add(b2);
          });
          c.stroke();
        }
        c.shadowBlur = 18; c.shadowColor = LIGHT; c.fillStyle = '#FFFFFF';
        const sa = L(T_IN)?.alpha ?? 0;
        for (const i of A.stars) { const p = pj(i); c.globalAlpha = (reached.has(i) ? 1 : 0.75 * sa) * fo; c.beginPath(); c.arc(p[0], p[1], 9, 0, Math.PI * 2); c.fill(); }
        c.globalAlpha = 1;
        c.restore();
        if (A.closing) { // la planète : un éclat à chaque étoile atteinte, et le nom de chaque artiste (place choisie une fois, à l'apparition)
          const { order, at: reachAt } = A.closing, base = lt < tOut ? L(300) : { alpha: fo, dy: 0 }, lab = A.closing.lab; if (lt < 250) lab.clear();
          const P = order.map(pj); for (const p of P) boxes.push([p[0] - 16, p[1] - 16, p[0] + 16, p[1] + 16]);
          c.save(); c.beginPath(); c.rect(0, 560, W, H - 560); c.clip(); c.lineCap = 'round'; c.strokeStyle = '#FFFFFF'; c.shadowColor = LIGHT; c.shadowBlur = 14;
          order.forEach((i, k) => {
            const since = lt - reachAt[k]; if (since <= 0) return;
            const pulse = 1 - smooth01(since / 800), r = lerp(30, 84, pulse), p = P[k];
            c.globalAlpha = fo * lerp(0.75, 1, pulse); c.lineWidth = lerp(2, 3.5, pulse);
            c.beginPath(); c.moveTo(p[0] - r, p[1]); c.lineTo(p[0] + r, p[1]); c.moveTo(p[0], p[1] - r * 1.25); c.lineTo(p[0], p[1] + r * 1.25); c.stroke();
          });
          c.restore(); c.globalAlpha = 1;
          if (base) order.forEach((i, k) => {
            const a = k ? clamp01((lt - reachAt[k]) / 300) : 1; if (a <= 0) return;
            const font = UI(k ? 34 : 42), p = P[k]; c.font = font; const tw = c.measureText(N[i].n).width;
            const at = (o) => [Math.max(MX + tw / 2, Math.min(W - MX - tw / 2, p[0] + o[0])), p[1] + o[1]];
            let o = lab.get(i);
            if (!o) {
              const tries = [[0, 66], [0, -38], [tw / 2 + 38, 12], [-tw / 2 - 38, 12], [0, 108], [0, -80]];
              o = tries.find((q) => { const [x, y] = at(q); return y > 600 && !boxes.some((bx) => x - tw / 2 - 8 < bx[2] && x + tw / 2 + 8 > bx[0] && y - 36 < bx[3] && y + 10 > bx[1]); }) || tries[0];
              lab.set(i, o);
            }
            const [x, y] = at(o); boxes.push([x - tw / 2 - 8, y - 36, x + tw / 2 + 8, y + 10]);
            c.save(); c.shadowColor = 'rgba(0,0,0,0.9)'; c.shadowBlur = 12; text(c, N[i].n, x, y, font, '#FFFFFF', { alpha: a * base.alpha, dy: base.dy }, 'center'); c.restore();
          });
        } else { const p = pj(A.stars[0]); labelUnder(c, boxes, N[A.stars[0]].n, p[0], p[1] + 52, UI(36), '#FFFFFF', L(300)); }
        drawTitle(c, B, (line) => L(T_IN, line), T.titles);
        text(c, fr(A.stars.length * easeOut(clamp01((lt - 500) / 1500))), MX, NUM_Y, TITLE(220), acc, L(500));
        text(c, T.trip, MX, LEG_Y, UI(42), '#FFFFFF', L(500, 1));
        break;
      }
      default: break;
    }
    // le titre du temps suivant entre pendant que celui-ci sort (et que la caméra se déplace) : jamais d'écran sans titre
    const NB = BEATS[bi + 1], len = B.t1 - B.t0;
    if (NB && T.titles[NB.k] && lt > len + T_IN) drawTitle(c, NB, (line) => anim(lt - len, T_IN, 1e9, line), T.titles);
  }

  function chrome(c, t, alpha = 1) {
    c.globalAlpha = alpha;
    const bi = beatIndex(t), y = 168, gap = 10, n = BEATS.length, w = (W - 2 * MX - gap * (n - 1)) / n;
    for (let k = 0; k < n; k++) {
      const B = BEATS[k], x = MX + k * (w + gap), fill = k < bi ? 1 : k > bi ? 0 : clamp01((t - B.t0) / (B.t1 - B.t0));
      c.fillStyle = 'rgba(255,255,255,0.28)'; c.beginPath(); c.roundRect(x, y, w, 6, 3); c.fill();
      if (fill > 0) { c.fillStyle = '#FFFFFF'; c.beginPath(); c.roundRect(x, y, w * fill, 6, 3); c.fill(); }
    }
    if (logo) { const lh = 52; c.drawImage(logo, MX, 262, (logo.width / logo.height) * lh, lh); }
    c.globalAlpha = 1;
  }

  // position d'un point de la carte sur le sol courbé ou le globe : [x, y, z, visibilité 0..1], pour poser les lueurs dessus
  let warp = (x, z) => [x, 0, z, 1];
  /** bare : les textes seuls sur fond transparent, sans la scène ni ses dégradés (la feuille pleine page les pose sur stage()). */
  function frame(t, bare = false) {
    const im = introMs && t < 0 && t >= -introMs ? smooth01((t + introMs * 0.74) / (introMs * 0.4)) : -1; // intro : 0 = carte à plat, 1 = planète
    if (im < 0) t = ((t % TOTAL_MS) + TOTAL_MS) % TOTAL_MS;
    const c = out.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
    let { p, base } = camAt(t, A);
    if (im >= 0) p = mixShot({ x: A.all.cx, z: A.all.cz, dist: 2500, pitch: 1.5, yaw: 0, lookUp: 0 }, p, easeInOut(im)); // de la vue de dessus de Ma galaxie au plan d'ouverture
    const cam = orbitCamera(p, W, H);
    const { cards, spots, beams } = actors(t), fx = openingFx(A.opening, t, p, A);
    if (fx?.globe) {
      if (im >= 0) { fx.globe.R /= Math.max(im, 0.002); fx.globe.on *= im; } // la carte se bombe puis s'enroule
      fx.globe.look = A.look; fx.globe.far = smooth01((p.dist - 900) / 1300); // les continents teintés ne se voient que de loin
    }
    if (fx?.globe && A.curve) { // sol courbé pendant tout le récap : les pochettes et les faisceaux se posent sur la sphère
      const g = fx.globe;
      for (const q of [...cards, ...(beams || [])]) { const dx = q.x - g.x, dz = q.z - g.z, d = Math.hypot(dx, dz) || 1e-6, th = d / g.R, s = (Math.sin(th) * g.R) / d; q.p = [g.x + dx * s, -2 * g.R * Math.sin(th / 2) ** 2, g.z + dz * s]; q.n = [(dx * s) / g.R, Math.cos(th), (dz * s) / g.R]; }
    }
    if (!bare) scene.render({ cam, bg: BG, fog: 1 / (p.dist * lerp(2.8, 6, fx?.globe?.on ?? 0)), blur: 2.0 / p.dist, base, spots, cards, beams, ...fx });
    // surf : le pied et la verticale d'un point de la carte sur le sol courbé ; gp : sa place à l'écran, à la hauteur h
    let surf = null, gp = (x, z, h = 0) => cam.project(x, h, z);
    if (fx?.globe) {
      const g = fx.globe;
      surf = (x, z) => {
        const dx = x - g.x, dz = z - g.z, d = Math.hypot(dx, dz) || 1e-6, th = d / g.R, s = (Math.sin(th) * g.R) / d;
        return { P: [g.x + dx * s, -2 * g.R * Math.sin(th / 2) ** 2, g.z + dz * s], n: [(dx * s) / g.R, Math.cos(th), (dz * s) / g.R] };
      };
      gp = (x, z, h = 0) => { const { P, n } = surf(x, z); return cam.project(P[0] + n[0] * h, P[1] + n[1] * h, P[2] + n[2] * h); };
      warp = (x, z, cm) => {
        const dx = x - g.x, dz = z - g.z, d = Math.hypot(dx, dz) || 1e-6, th = d / g.R, s = (Math.sin(th) * g.R) / d;
        const P = [g.x + dx * s, -2 * g.R * Math.sin(th / 2) ** 2, g.z + dz * s], n = [(dx * s) / g.R, Math.cos(th), (dz * s) / g.R];
        const v = [cm.eye[0] - P[0], cm.eye[1] - P[1], cm.eye[2] - P[2]], vl = Math.hypot(...v) || 1;
        return [...P, clamp01(((n[0] * v[0] + n[1] * v[1] + n[2] * v[2]) / vl) * 5)];
      };
    } else if (fx?.curve) { const k = fx.curve; warp = (x, z) => [x, -0.5 * k.k * ((x - k.x) ** 2 + (z - k.z) ** 2), z, 1]; }
    else warp = (x, z) => [x, 0, z, 1];
    if (bare) c.clearRect(0, 0, W, H); else c.drawImage(scene.canvas, 0, 0);
    for (const [y0, y1, a] of bare ? [] : [[0, 640, 0.9], [H, 1300, 0.82]]) {
      const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, `rgba(15,13,19,${a})`); g.addColorStop(1, 'rgba(15,13,19,0)');
      c.fillStyle = g; c.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0));
    }
    const F = BEATS[BEATS.length - 1];
    const fIn = A.closing ? CL.cardIn : 450, fMs = A.closing ? CL.cardMs : 600;
    if (t >= F.t0 - fIn) {
      // carte finale (recap-final.js), en fondu depuis la galaxie
      // (avec la planète, la carte arrive 0,35 s plus loin dans son animation : pochettes déjà levées)
      const fc = fin.getContext('2d'); fc.setTransform(1, 0, 0, 1, 0, 0);
      try { drawFinal(fc, FR, fh, Math.max(0, (t - F.t0 + fIn) / 1000) + (A.closing ? 0.35 : 0)); c.globalAlpha = easeInOut(clamp01((t - F.t0 + fIn) / fMs)); c.drawImage(fin, 0, 0); c.globalAlpha = 1; } catch (e) { console.error('carte finale :', e); }
      if (A.closing || t >= F.t0 + 150) { chrome(c, t); return out; } // avec la planète, la constellation est déjà effacée : rien ne se dessine sur la carte
    }
    overlay(c, t, cam, gp);
    chrome(c, t, bare && im >= 0 ? clamp01((t + introMs) / 1200) : 1); // pleine page : le logo et la barre entrent pendant l'intro
    return out;
  }
  /**
   * Le récap en pleine page (recap-sheet.js), intro comprise : la même caméra que frame(t), mais dans une scène de ws × hs pixels dont le
   * centre est celui du cadre 9:16, haut de rh pixels. Le cadre du récap est donc exactement le milieu de cette image.
   * from : plan de départ, calé par la feuille sur la vue de la carte 2D de l'appli. Renvoie un canvas, ou null.
   */
  function stage(t, ws, hs, rh, from) {
    if (!st || st.W !== ws || st.H !== hs) {
      st = createScene(ws, hs); if (!st) return null;
      st.setGround(gcv, [-R, -R, R, R]); if (farCv) st.setFar(farCv);
      for (const [i, img] of imgs) st.setCover(N[i].c, img);
    }
    const intro = introMs > 0 && t < 0;
    t = intro ? Math.max(t, -introMs) : ((t % TOTAL_MS) + TOTAL_MS) % TOTAL_MS;
    const im = intro ? smooth01((t + introMs * 0.74) / (introMs * 0.4)) : 1;
    let { p, base } = camAt(t, A);
    if (im < 1) p = mixShot(from || { x: A.all.cx, z: A.all.cz, dist: 2500, pitch: 1.5, yaw: 0, lookUp: 0 }, p, easeInOut(im));
    const { cards, spots, beams } = actors(t), fx = openingFx(A.opening, t, p, A);
    if (fx?.globe) {
      const g = fx.globe;
      g.R /= Math.max(im, 0.002); g.on *= im; g.look = A.look; g.far = smooth01((p.dist - 900) / 1300) * im;
      if (A.curve) for (const q of [...cards, ...(beams || [])]) { const dx = q.x - g.x, dz = q.z - g.z, d = Math.hypot(dx, dz) || 1e-6, th = d / g.R, k = (Math.sin(th) * g.R) / d; q.p = [g.x + dx * k, -2 * g.R * Math.sin(th / 2) ** 2, g.z + dz * k]; q.n = [(dx * k) / g.R, Math.cos(th), (dz * k) / g.R]; }
    }
    const cam = orbitCamera({ ...p, fov: 2 * Math.atan((Math.tan(0.33) * hs) / rh) }, ws, hs);
    st.render({ cam, bg: BG, fog: 1 / (p.dist * lerp(2.8, 6, fx?.globe?.on ?? 0)), blur: lerp(1, 2, im) / p.dist, base, spots, cards, beams, ...fx });
    return st.canvas;
  }
  return { frame, plan: A, introMs, stage };
}

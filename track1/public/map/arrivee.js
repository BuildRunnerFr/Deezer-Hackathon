// Arrivée du son trouvé sur la galaxie (lot carte, sous-branche lot/carte-arrivee).
// La fiche « Trouvé en fredonnant » (socle, js/trouve.js) laisse sa pochette posée en clone fixe et envoie dz:agent-found.
// Ici : la pochette se contracte en boule de lumière, part comme un astéroïde à travers le ciel noir avec sa traînée,
// freine et se pose sur l'étoile de l'artiste, vue en plan large. Puis la caméra plonge : le point grossit et devient la
// pochette du son. La promesse rendue se résout au bout de la plongée avec les options de map.reveal ({ at, lead }) :
// la carte fait alors naître l'étoile au cadrage serré, et les pochettes voisines apparaissent autour.
//
// Trajectoires (paramètre &trajet= de #/galaxie?arrivee=1) :
//   A « la fronde »  : départ en arrière, grand arc par le bas de l'écran, remontée et freinage sur l'étoile
//   B « l'orbite »   : traversée en diagonale, l'astéroïde dépasse l'étoile puis s'enroule en spirale et s'y pose
//   C « la plongée » : il file loin, revient du fond en grossissant et se plante sur l'étoile

const PURPLE = '#A238FF', LILAC = '#D09AFF';
const ACCENTS = ['#96F9F3', '#FCFF60', '#FF673D'];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Cadrage final : resserré sur le quartier où tombe l'étoile (zoom × la vue d'ensemble), l’étoile un peu à gauche et
 * dans le bas de l'écran : son nom reste lisible, la galaxie s'étend au-dessus. */
const SPOT = { x: 0.46, y: 0.6, zoom: 12 };
// hold : pause après l'impact avant la plongée ; zoom : durée de la plongée ; lead : l'étoile seule avant l'onde ;
// keep : notre pochette reste ce temps après la naissance, le temps que celle de la carte apparaisse dessous
const TIMING = { squeeze: 420, flight: { A: 1650, B: 2200, C: 1700 }, hold: 380, zoom: 1600, lead: 150, keep: 900 };

/**
 * Prend le clone de la pochette en charge (à appeler tout de suite dans le gestionnaire de dz:agent-found).
 * @param {any} map API de la carte (createMap)
 * @param {HTMLElement} box conteneur de la carte (le canvas de l'astéroïde s'y pose par-dessus)
 * @param {{ track: any, cover?: string, from?: { x: number, y: number, width: number, height: number }, handoff?: HTMLElement }} detail
 * @param {{ trajet?: string, zoom?: number, plongee?: number, nom?: string, signal?: { gone: boolean }, ready?: Promise<any> }} [opts] ready : l’artiste est sur la carte (attendu avant de viser)
 * @returns {Promise<{ at: { x: number, y: number, zoom: number }, lead: number, cover?: number } | null>} options de reveal à l'impact, null si abandon
 */
export async function arrive(map, box, detail, opts = {}) {
  const clone = detail.handoff;
  const kind = ['A', 'B', 'C'].includes(opts.trajet) ? opts.trajet : 'A';
  // réglages de rejeu (#/galaxie?arrivee=1&zoom=8&plongee=1600&nom=droite) : zoom final, durée de la plongée, place du nom
  const at = opts.zoom > 0 ? { ...SPOT, zoom: opts.zoom } : SPOT;
  const dive = opts.plongee > 0 ? opts.plongee : TIMING.zoom;
  // nom de l'étoile : du côté où il ne cache pas de pochette voisine, sauf si on l'impose (&nom=droite ou dessous)
  const label = opts.nom === 'dessous' ? 'below' : opts.nom === 'droite' ? 'right' : 'auto';
  if (clone) clone.dataset.taken = '1';
  const id = Number(detail.track?.artist?.id);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const signal = opts.signal || { gone: false };
  // 1. la pochette se contracte en boule (DOM) tout de suite, pendant que la carte finit de charger
  const chip = 46;
  const a = clone?.getBoundingClientRect();
  const sq = clone && !reduced ? clone.animate([
    { transform: 'scale(1) rotate(0deg)', borderRadius: '8px', filter: 'brightness(1)', boxShadow: '0 0 0 0 rgba(162,56,255,0)' },
    { transform: `scale(${(chip / a.width) * 1.3}) rotate(-120deg)`, borderRadius: '50%', filter: 'brightness(1.25)', boxShadow: '0 0 40px 14px rgba(162,56,255,.7)', offset: 0.7 },
    { transform: `scale(${chip / a.width}) rotate(-200deg)`, borderRadius: '50%', filter: 'brightness(1.6)', boxShadow: '0 0 60px 22px rgba(208,154,255,.85)' },
  ], { duration: TIMING.squeeze, easing: 'cubic-bezier(.6,0,.4,1)', fill: 'forwards' }) : null;
  // atterrissage en plan large (vue d'ensemble), puis plongée de la caméra jusqu'au cadrage serré
  // opts.ready : l'artiste est sur la carte (invité ajouté par socle.js s'il n'y était pas)
  await Promise.all([Promise.resolve(opts.ready).catch(() => {}), sq?.finished.catch(() => {})]);
  const [wide, close] = await Promise.all([map.revealSpot(id, 'fit'), map.revealSpot(id, at)]);
  if (!wide || !close || signal.gone || reduced || !clone) {
    if (clone) clone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduced ? 200 : 400, fill: 'forwards' }).onfinish = () => clone.remove();
    return close && !signal.gone ? { at, lead: 300, label } : null;
  }

  const rect = box.getBoundingClientRect();
  const start = { x: a.left + a.width / 2 - rect.left, y: a.top + a.height / 2 - rect.top };
  const L = { x: wide.x, y: wide.y }, Z = { x: close.x, y: close.y };
  const K = close.z / wide.z; // facteur de la plongée
  const CV = Math.min(150, Math.max(36, close.cover || 48)); // taille naturelle de la pochette au cadrage serré
  const W = rect.width, H = rect.height;
  const path = buildPath(kind, start, L, W, H);

  // 2. l'astéroïde : canvas par-dessus la carte
  const cv = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  Object.assign(cv.style, { position: 'absolute', inset: '0', width: `${W}px`, height: `${H}px`, pointerEvents: 'none', zIndex: '5' });
  cv.setAttribute('aria-hidden', 'true');
  box.append(cv);
  const c = cv.getContext('2d');
  clone.remove();

  const img = clone instanceof HTMLImageElement && clone.complete ? clone : null;
  const sky = makeSky(W, H);
  const sparks = [];
  const glow = glowSprite();
  const dur = TIMING.flight[kind];
  const t0 = performance.now();
  let impactAt = 0, zoomStart = null, zoomed = 0, leaving = 0, resolveImpact, last = t0, prev = path.at(0);
  const impact = new Promise((r) => { resolveImpact = r; });
  // notre pochette s'efface dès qu'on touche la carte, ou peu après la naissance
  const leave = () => { if (!leaving && zoomed) leaving = performance.now(); };
  box.addEventListener('pointerdown', leave, { once: true });
  box.addEventListener('wheel', leave, { once: true, passive: true });

  const frame = (now) => {
    if (signal.gone) { cv.remove(); resolveImpact(null); return; }
    const dt = Math.min(48, now - last); last = now;
    const t = clamp01((now - t0) / dur);
    const s = speedCurve(kind, t);
    const head = path.at(s);
    const vx = (head.x - prev.x) / Math.max(1, dt), vy = (head.y - prev.y) / Math.max(1, dt);
    const speed = impactAt ? 0 : Math.hypot(vx, vy); // px/ms
    prev = head;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const after = impactAt ? now - impactAt : 0;
    // plongée : 0 avant, 1 au cadrage serré. P = où est l'étoile à l'écran, k = grossissement depuis le plan large
    const e = impactAt ? easeInOut(clamp01((after - TIMING.hold) / dive)) : 0;
    const k = Math.pow(K, e), P = { x: L.x + (Z.x - L.x) * e, y: L.y + (Z.y - L.y) * e };

    // ciel : pendant le vol, les étoiles filent à contre-sens (parallaxe) ; pendant la plongée, elles s'écartent
    // depuis l'étoile comme quand la caméra avance ; elles s'éteignent quand la galaxie arrive
    if (e > 0) {
      if (!zoomStart) zoomStart = sky.stars.map((q) => ({ x: q.x, y: q.y }));
      drawDive(c, sky, zoomStart, L, P, k, clamp01(1.4 - e * 1.2));
    } else drawSky(c, sky, vx, vy, speed, impactAt ? 1 : clamp01((now - t0) / 300));

    c.globalCompositeOperation = 'lighter';
    if (!impactAt) {
      // traînée : la portion du chemin parcourue dans les 320 dernières ms (elle raccourcit quand l'astéroïde freine)
      const sTail = speedCurve(kind, clamp01((now - t0 - 320) / dur));
      drawTrail(c, path, sTail, s, kind === 'C' ? 0.6 + 0.6 * s : 1);
      // étincelles semées derrière la tête, au prorata de la vitesse
      const n = Math.min(4, Math.floor(speed * 2.2 + Math.random()));
      for (let q = 0; q < n; q++) sparks.push(spark(head, -vx, -vy, now));
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i], age = (now - p.born) / p.life;
      if (age >= 1) { sparks.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.94; p.vy *= 0.94;
      c.globalAlpha = (1 - age) * p.a; c.fillStyle = p.color;
      c.beginPath(); c.arc(p.x, p.y, p.r * (1 - age * 0.6), 0, 6.2832); c.fill();
    }
    c.globalAlpha = 1;

    if (!impactAt) {
      // tête : halo violet, cœur blanc ; la pochette roule dedans et fond pendant le premier tiers du vol
      const scale = kind === 'C' ? 0.55 + 0.45 * s + 0.5 * Math.sin(Math.PI * s) : 1;
      const R = (34 + speed * 14) * scale;
      c.drawImage(glow, head.x - R, head.y - R, 2 * R, 2 * R);
      c.globalCompositeOperation = 'source-over';
      const melt = clamp01(1 - (now - t0) / (dur * 0.38));
      if (img && melt > 0) {
        const r = (chip / 2) * easeOut(melt) * scale;
        c.save(); c.globalAlpha = Math.min(1, melt * 1.6);
        c.translate(head.x, head.y); c.rotate(-3.5 - (now - t0) / 140);
        c.beginPath(); c.arc(0, 0, r, 0, 6.2832); c.clip();
        c.drawImage(img, -r, -r, 2 * r, 2 * r); c.restore();
      }
      // le cœur s'étire dans le sens de la marche quand il va vite ; il remplace la pochette à mesure qu'elle fond
      const stretch = 1 + Math.min(2.2, speed * 1.4);
      c.save(); c.translate(head.x, head.y); c.rotate(Math.atan2(vy, vx));
      c.globalAlpha = img ? 1 - melt : 1; c.fillStyle = '#FFFFFF';
      c.beginPath(); c.ellipse(0, 0, 5.5 * stretch * scale, 5.5 * scale, 0, 0, 6.2832); c.fill();
      c.restore();
      if (t >= 1) {
        impactAt = now;
        for (let q = 0; q < 18; q++) {
          const ang = (q / 18) * 6.2832 + Math.random() * 0.3, v = 0.25 + Math.random() * 0.35;
          sparks.push({ x: L.x, y: L.y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, r: 1.4 + Math.random() * 1.6, life: 500 + Math.random() * 400, born: now, a: 1, color: q % 6 === 0 ? ACCENTS[q % 3] : q % 2 ? LILAC : '#FFFFFF' });
        }
      }
    } else {
      // 3. impact en plan large : éclair, une pulsation, onde de choc (elles suivent la plongée)
      c.globalCompositeOperation = 'lighter';
      const f = clamp01(after / 260);
      c.globalAlpha = (1 - f) * 0.9; c.fillStyle = '#FFFFFF';
      c.beginPath(); c.arc(P.x, P.y, 10 + 34 * easeOut(f), 0, 6.2832); c.fill();
      for (const [delay, max, w] of [[0, 190, 2.5], [140, 120, 1.5]]) {
        const g = clamp01((after - delay) / 700);
        if (g <= 0 || g >= 1) continue;
        c.globalAlpha = 0.75 * (1 - g); c.strokeStyle = LILAC; c.lineWidth = w;
        c.beginPath(); c.arc(P.x, P.y, (8 + max * easeOut(g)) * k, 0, 6.2832); c.stroke();
      }
      // 4. le point devient la pochette du son pendant la plongée (rond lumineux → carré aux coins arrondis)
      const grow = easeInOut(clamp01((after - TIMING.hold - dive * 0.25) / (dive * 0.75)));
      const out = leaving ? easeInOut(clamp01((now - leaving) / 420)) : 0;
      // la pochette finit à sa taille naturelle sur la carte, à la place exacte de celle de l'artiste : elle s'y fond
      const size = 12 + (CV - 12) * grow;
      const cx = P.x, cy = P.y;
      const Rg = (40 + size * 0.9) * (1 + 0.25 * Math.sin(Math.PI * clamp01(after / 380)));
      c.globalAlpha = (1 - out) * (0.55 + 0.45 * (1 - grow)); c.drawImage(glow, cx - Rg, cy - Rg, 2 * Rg, 2 * Rg);
      c.globalCompositeOperation = 'source-over';
      if (size > 0.5 && out < 1) {
        const r = size / 2, rad = r - (r - size * 0.12) * grow; // coins de la carte : 12 % du côté
        c.save(); c.translate(cx, cy); c.rotate((1 - grow) * -0.6);
        c.beginPath(); roundRect(c, -r, -r, size, size, Math.max(2, rad)); c.clip();
        c.globalAlpha = 1 - out; c.fillStyle = '#FFFFFF'; c.fillRect(-r, -r, size, size);
        if (img) { c.globalAlpha = clamp01(grow * 1.6) * (1 - out); c.drawImage(img, -r, -r, size, size); }
        c.restore();
      }
      c.globalAlpha = 1;
      // 5. plongée finie : la carte fait naître l'étoile et révèle les pochettes autour ; la nôtre s'efface peu après
      if (e >= 1 && !zoomed) { zoomed = now; resolveImpact({ at, lead: TIMING.lead, cover: CV, label }); }
      if (zoomed && !leaving && now - zoomed > TIMING.keep) leave();
      if (leaving && now - leaving > 420 && !sparks.length) { cv.remove(); return; }
    }
    c.globalCompositeOperation = 'source-over';
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return impact;
}

function roundRect(c, x, y, w, h, r) {
  if (c.roundRect) { c.roundRect(x, y, w, h, r); return; }
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

/** Étoiles de fond pendant la plongée : elles s'écartent du point d'impact, en traits radiaux. */
function drawDive(c, sky, from, L, P, k, alpha) {
  if (alpha <= 0) return;
  c.lineCap = 'round'; c.strokeStyle = '#FFFFFF';
  sky.stars.forEach((q, i) => {
    const p0 = from[i];
    const x = P.x + (p0.x - L.x) * k, y = P.y + (p0.y - L.y) * k;
    const px = q.x, py = q.y; q.x = x; q.y = y;
    if (x < -40 || x > sky.W + 40 || y < -40 || y > sky.H + 40) return;
    c.globalAlpha = alpha * (0.25 + 0.5 * q.d); c.lineWidth = q.r * Math.min(2.5, Math.sqrt(k));
    c.beginPath(); c.moveTo(px, py); c.lineTo(x + 0.01, y); c.stroke();
  });
  c.globalAlpha = 1;
}

/** Profil de vitesse : départ vif, longue décélération, arrêt net. */
function speedCurve(kind, t) {
  if (kind === 'B') { const u = Math.pow(t, 1.15); return 1 - Math.pow(1 - u, 2.6); }
  const u = Math.pow(t, 1.35);
  return 1 - Math.pow(1 - u, 3.2);
}

/** Chemin lissé (Catmull-Rom) par des points de passage, paramétré par la longueur parcourue (0 à 1). */
function buildPath(kind, S, T, W, H) {
  let pts;
  // l'étoile est quelque part sur la carte : les points de passage tournent du côté où il y a de la place
  const side = T.x < W / 2 ? 1 : -1; // sens de la boucle, selon le côté de l'étoile
  const low = T.y > H / 2; // l'étoile est en bas : on arrive d'en haut
  const fx = (f) => (side > 0 ? W * f : W * (1 - f));
  const fy = (f) => (low ? H * f : H * (1 - f));
  if (kind === 'A') return pathFrom(sweep(S, T, W, H));
  if (kind === 'B') {
    // l'orbite : traversée en diagonale, l'astéroïde dépasse l'étoile puis s'enroule en spirale (un tour un quart)
    const squash = 0.5, room = (low ? H - T.y : T.y) - 16;
    const r0 = Math.min(W * 0.2, room / squash);
    pts = [S, { x: fx(0.1), y: fy(0.12) }, { x: T.x - side * r0 * 0.9, y: T.y - (low ? 1 : -1) * r0 * squash * 1.4 }];
    const a0 = Math.atan2(-(low ? 1 : -1) * squash, -side);
    for (let k = 1; k <= 16; k++) { const u = k / 16, ang = a0 + side * u * Math.PI * 2.5, r = r0 * Math.pow(1 - u, 1.25); pts.push({ x: T.x + Math.cos(ang) * r, y: T.y + Math.sin(ang) * r * squash }); }
  } else {
    // la plongée : il part au loin (rétrécit) vers le haut du ciel, puis revient vers nous en grossissant
    pts = [S, { x: fx(0.62), y: fy(0.12) }, { x: fx(0.82), y: fy(0.2) }, { x: fx(0.7), y: fy(0.45) }, { x: T.x + side * W * 0.06, y: T.y - (low ? 1 : -1) * H * 0.12 }, T];
  }
  return pathFrom(smooth(catmull(pts, 24), 4));
}

/**
 * La fronde : une seule courbe polaire autour du centre de l'écran, sans point anguleux. L'angle tourne d'environ
 * trois quarts de tour, le rayon (dans l'ellipse de l'écran) s'ouvre vers les bords puis se referme sur l'étoile.
 */
function sweep(S, T, W, H) {
  const C = { x: W / 2, y: H / 2 }, rx = W / 2, ry = H / 2;
  const polar = (p) => { const x = (p.x - C.x) / rx, y = (p.y - C.y) / ry; return { a: Math.atan2(y, x), r: Math.hypot(x, y) }; };
  const ps = polar(S), pt = polar(T);
  // le sens de rotation : celui qui fait tourner de 1,45 π (environ 260°), au plus près
  let d = pt.a - ps.a, best = d;
  for (let k = -2; k <= 2; k++) { const c = d + k * 2 * Math.PI; if (Math.abs(Math.abs(c) - 1.45 * Math.PI) < Math.abs(Math.abs(best) - 1.45 * Math.PI)) best = c; }
  const bulge = Math.max(0.2, 0.86 - Math.max(ps.r, pt.r) * 0.55);
  const out = [];
  for (let i = 0; i <= 240; i++) {
    const u = i / 240;
    // l'angle avance avec un léger retard au départ et à l'arrivée : la courbe se resserre en douceur sur l'étoile
    const ua = u - Math.sin(2 * Math.PI * u) * 0.06;
    const a = ps.a + best * ua;
    const r = ps.r + (pt.r - ps.r) * (u * u * (3 - 2 * u)) + bulge * Math.pow(Math.sin(Math.PI * u), 1.3);
    out.push({ x: C.x + Math.cos(a) * r * rx, y: C.y + Math.sin(a) * r * ry });
  }
  out[0] = { ...S }; out[out.length - 1] = { ...T };
  return out;
}

/** Lissage d'une polyligne dense (moyenne glissante, extrémités fixes). */
function smooth(poly, passes) {
  let p = poly;
  for (let k = 0; k < passes; k++) p = p.map((q, i) => (i === 0 || i === p.length - 1 ? q : { x: (p[i - 1].x + 2 * q.x + p[i + 1].x) / 4, y: (p[i - 1].y + 2 * q.y + p[i + 1].y) / 4 }));
  return p;
}

/** Chemin paramétré par la longueur parcourue (0 à 1). */
function pathFrom(poly) {
  const cum = lengths(poly);
  const api = {
    total: cum[cum.length - 1],
    /** point à la fraction s de la longueur */
    at(s) {
      const L = clamp01(s) * cum[cum.length - 1];
      let lo = 0, hi = cum.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < L) lo = m; else hi = m; }
      const seg = cum[hi] - cum[lo] || 1, k = (L - cum[lo]) / seg;
      return { x: poly[lo].x + (poly[hi].x - poly[lo].x) * k, y: poly[lo].y + (poly[hi].y - poly[lo].y) * k };
    },
    /** points du chemin entre deux fractions */
    slice(s0, s1, step = 4) {
      const out = [], L = cum[cum.length - 1], n = Math.max(2, Math.ceil(((s1 - s0) * L) / step));
      for (let i = 0; i <= n; i++) out.push(api.at(s0 + ((s1 - s0) * i) / n));
      return out;
    },
  };
  return api;
}

function catmull(pts, steps) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function lengths(poly) {
  const cum = [0];
  for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y));
  return cum;
}

/** Traînée effilée : large et violette à la queue, fine et blanche à la tête. */
function drawTrail(c, path, s0, s1, width) {
  if (s1 - s0 < 0.002) return;
  const pts = path.slice(s0, s1, 3);
  c.lineCap = 'round';
  const n = pts.length - 1;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i <= n; i++) {
      const u = i / n; // 0 queue, 1 tête
      c.globalAlpha = pass ? Math.pow(u, 1.6) * 0.95 : Math.pow(u, 1.2) * 0.32;
      c.strokeStyle = pass ? (u > 0.75 ? '#FFFFFF' : LILAC) : PURPLE;
      c.lineWidth = (pass ? 1 + 6 * Math.pow(u, 1.3) : 6 + 22 * Math.pow(u, 1.1)) * width;
      c.beginPath(); c.moveTo(pts[i - 1].x, pts[i - 1].y); c.lineTo(pts[i].x, pts[i].y); c.stroke();
    }
  }
  c.globalAlpha = 1;
}

function spark(head, dx, dy, now) {
  const l = Math.hypot(dx, dy) || 1, ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 1.1, v = (0.04 + Math.random() * 0.12) * Math.min(3, l * 3);
  const r = Math.random();
  return {
    x: head.x + (Math.random() - 0.5) * 6, y: head.y + (Math.random() - 0.5) * 6,
    vx: Math.cos(ang) * v, vy: Math.sin(ang) * v,
    r: 0.8 + Math.random() * 1.8, life: 350 + Math.random() * 450, born: now, a: 0.9,
    color: r < 0.06 ? ACCENTS[0] : r < 0.09 ? ACCENTS[1] : r < 0.11 ? ACCENTS[2] : r < 0.55 ? LILAC : '#FFFFFF',
  };
}

function makeSky(W, H) {
  const stars = [];
  for (let i = 0; i < 150; i++) stars.push({ x: Math.random() * W, y: Math.random() * H, d: 0.15 + Math.random() * 0.85, r: 0.4 + Math.random() * 1.1 });
  return { stars, W, H };
}

/** Étoiles de fond : traits dans le sens opposé à la marche, longs quand ça va vite, points quand ça freine. */
function drawSky(c, sky, vx, vy, speed, alpha) {
  if (alpha <= 0) return;
  const { W, H } = sky;
  const k = 7; // longueur des traits en ms de déplacement apparent
  c.lineCap = 'round'; c.strokeStyle = '#FFFFFF';
  for (const s of sky.stars) {
    s.x -= vx * s.d * 5; s.y -= vy * s.d * 5;
    if (s.x < 0) s.x += W; else if (s.x > W) s.x -= W;
    if (s.y < 0) s.y += H; else if (s.y > H) s.y -= H;
    const lx = vx * s.d * k * 2, ly = vy * s.d * k * 2;
    c.globalAlpha = alpha * (0.25 + 0.5 * s.d) * (speed > 0.05 ? 1 : 0.7);
    c.lineWidth = s.r;
    c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(s.x + lx + 0.01, s.y + ly); c.stroke();
  }
  c.globalAlpha = 1;
}

let glowCache = null;
function glowSprite() {
  if (glowCache) return glowCache;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d'), g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.12, 'rgba(208,154,255,0.85)');
  g.addColorStop(0.35, 'rgba(162,56,255,0.45)'); g.addColorStop(1, 'rgba(162,56,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  return (glowCache = cv);
}

/** Rejoue l'arrivée sans le parcours (#/galaxie?arrivee=1) : un faux clone de pochette posé là où la fiche la laisse. */
export function fakeHandoff(box) {
  const r = box.getBoundingClientRect();
  const el = new Image();
  // &v=2 : même clé de cache que dz.data.img du socle ; certains navigateurs gardaient l'ancienne image rouge.
  el.src = '/socle/img?u=' + encodeURIComponent('https://cdn-images.dzcdn.net/images/cover/fa4bd5cc4b37e4781e08083f3c3d4fde/1000x1000-000000-80-0-0.jpg') + '&v=2';
  el.className = 'trg-disc';
  const size = 230; // là où la fiche laisse sa pochette (relevé sur le vrai parcours, 1512 × 949)
  Object.assign(el.style, { position: 'fixed', zIndex: '80', objectFit: 'cover', pointerEvents: 'none', left: `${r.left + r.width / 2 - size / 2 + 155}px`, top: `${r.top + r.height / 2 - size / 2 - 46}px`, width: `${size}px`, height: `${size}px`, borderRadius: '8px' });
  document.body.append(el);
  return { track: { id: 3045191821, title: 'Menina de Vermelho', artist: { id: 286253401, name: 'MC Menor JP' } }, handoff: el, ready: el.decode().catch(() => {}) };
}

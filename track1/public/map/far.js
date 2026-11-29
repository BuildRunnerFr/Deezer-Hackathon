// Couche des pochettes de la carte : une pochette par artiste, de 3 à 12 px au plan large selon ses fans, les plus
// grandes au-dessus. Elle reste à tous les zooms : jamais de point de couleur, les pochettes nettes du rendu de près
// (draw.js) se posent dessus en écartant les vignettes qu'elles recouvriraient.
// Les vignettes viennent d'une seule image, la planche (scripts/map/build-atlas.mjs). Tant qu'elle n'est pas chargée,
// ou si elle manque, draw.js dessine les points de couleur à la place.
// Tout est dessiné en coordonnées écran à partir des positions S calculées par draw.js.

/** Part du plan large selon le zoom : 1 au plan large, 0 au-delà de z = 2,3 (liens et petites pochettes nettes montent). */
export function farAlpha(z, from = 1.35, to = 2.3) {
  const t = Math.min(1, Math.max(0, (z - from) / (to - from)));
  return 1 - t * t * (3 - 2 * t);
}

/**
 * @param {{ data: any, S: Float32Array, makeCanvas: (w: number, h: number) => HTMLCanvasElement, titleFont: string,
 *   atlasUrl?: string, atlasIndexUrl?: string, onChange?: () => void }} o
 */
export function createFar(o) {
  const { data, S, makeCanvas } = o;
  const N = data.nodes;
  // ---------- planche de vignettes ----------
  let atlas = null, slot = null, loading = null, version = 0;
  const slotOf = new Int32Array(N.length).fill(-1);
  function load() {
    if (loading || !o.atlasUrl) return;
    loading = (async () => {
      try {
        const r = await fetch(o.atlasIndexUrl, { cache: 'no-store' });
        if (!r.ok) throw new Error(`index de la planche ${r.status}`);
        const idx = await r.json();
        const pos = new Map(idx.albums.map((id, i) => [id, i]));
        const img = new Image(); img.decoding = 'async'; img.src = o.atlasUrl;
        await img.decode();
        // ImageBitmap : copiée une fois prête à dessiner, bien plus rapide qu'une <img> pour des milliers de copies
        const bmp = typeof createImageBitmap === 'function' ? await createImageBitmap(img) : img;
        N.forEach((n, i) => { const k = pos.get(n.c); slotOf[i] = k === undefined ? -1 : k; });
        slot = { tile: idx.tile, cols: idx.cols };
        atlas = bmp; version++;
        o.onChange?.();
      } catch (e) { console.warn('carte : planche de vignettes indisponible, points à la place', e); }
    })();
  }
  function cover(c, i, x, y, s) {
    const k = slotOf[i], t = slot.tile;
    c.drawImage(atlas, (k % slot.cols) * t, Math.floor(k / slot.cols) * t, t, t, x, y, s, s);
  }
  const bySize = N.map((_, i) => i).sort((a, b) => (N[a].pop || 0) - (N[b].pop || 0)); // petites d'abord

  /**
   * Une pochette (ou une case grise) par artiste visible.
   * skip : artistes déjà couverts par une pochette nette, dessinée par-dessus.
   * block : rectangles écran [x0, y0, x1, y1] des pochettes nettes et de leurs noms ; aucune vignette ne s'y glisse.
   */
  function draw(c, view, a, skip = null, block = null) {
    if (!atlas) return;
    const { W, H, cam } = view, z = cam.z;
    const zf = Math.pow(Math.max(1, z / 0.85), 0.6);
    const on = (i, m) => S[i * 2] > -m && S[i * 2] < W + m && S[i * 2 + 1] > -m && S[i * 2 + 1] < H + m;
    const G = 48, grid = new Map();
    if (block) for (const b of block) {
      for (let gy = Math.floor(b[1] / G); gy <= Math.floor(b[3] / G); gy++) for (let gx = Math.floor(b[0] / G); gx <= Math.floor(b[2] / G); gx++) {
        const k = gy * 4096 + gx; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(b);
      }
    }
    const hits = (x0, y0, x1, y1) => {
      for (let gy = Math.floor(y0 / G); gy <= Math.floor(y1 / G); gy++) for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) {
        const l = grid.get(gy * 4096 + gx); if (!l) continue;
        for (const b of l) if (x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]) return true;
      }
      return false;
    };
    c.globalAlpha = a; c.fillStyle = '#2A2733';
    for (const i of bySize) {
      if (!on(i, 40) || (skip && skip[i])) continue;
      const sz = (3 + 9 * (N[i].pop || 0)) * zf, x = S[i * 2] - sz / 2, y = S[i * 2 + 1] - sz / 2;
      if (grid.size && hits(x, y, x + sz, y + sz)) continue;
      if (slotOf[i] >= 0) cover(c, i, x, y, sz); else c.fillRect(x, y, sz, sz);
    }
    c.globalAlpha = 1;
  }

  // ---------- étiquettes de genre en cartouche ----------
  const pills = new Map();
  const measure = makeCanvas(8, 8).getContext('2d');
  /** Pastille sombre arrondie, nom du genre en capitales espacées (Deezer Condensed), préparée une fois. */
  function pill(name, dpr) {
    const key = `${name}|${dpr}`;
    let p = pills.get(key);
    if (p) return p;
    const txt = name.toUpperCase(), fnt = `800 15px ${o.titleFont}`;
    measure.font = fnt; measure.letterSpacing = '2px';
    const tw = measure.measureText(txt).width, w = Math.ceil(tw + 14), h = 22; // l'anti-chevauchement ajoute 6 px autour
    const cv = makeCanvas(Math.ceil(w * dpr), Math.ceil(h * dpr)), c = cv.getContext('2d');
    c.scale(dpr, dpr);
    // pastille nette (--n190 à 80 %, rayon 6 px), sans contour ni flou : lisible sur les pochettes, sans tache
    c.fillStyle = 'rgba(20,18,22,0.8)'; c.beginPath(); c.roundRect(0, 0, w, h, 6); c.fill();
    c.font = fnt; c.letterSpacing = '2px'; c.fillStyle = '#FFFFFF'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(txt, w / 2 + 1, h / 2 + 1); // (le décalage d'un pixel compense l'espacement final)
    p = { cv, w, h };
    pills.set(key, p);
    return p;
  }

  return {
    load, draw, pill,
    /** La planche est chargée : les pochettes remplacent les points. */
    get ready() { return Boolean(atlas); },
    /** Change quand la planche arrive (clé du calque du plan large). */
    get version() { return version; },
    clearText() { pills.clear(); },
  };
}

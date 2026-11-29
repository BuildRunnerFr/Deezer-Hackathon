// Filtres de « Ma galaxie » (#/galaxie et ?moi=1) : des onglets soulignés en haut de la carte, « Tout » actif par
// défaut. Un filtre garde nettes les
// pochettes retenues (un peu plus grandes, halo violet) et descend tout le reste à 20 % en 300 ms (map.setFilter) ;
// les noms des quartiers restent, et seules les pochettes retenues se survolent et se jouent.
//  - Pépites : les artistes de 1 000 à 5 000 fans sur Deezer, sans homonyme célèbre (à 50 000 il en resterait 3 500, la moitié de la carte), un par quartier (celui dont le titre phare est le
//    mieux classé) : une pépite dans chaque coin de la galaxie plutôt que des centaines au même endroit.
//  - Mes artistes : ceux de mon profil (map.tastes()).
// Pas de « Nouveautés » : la carte n'a aucune date de sortie, on n'invente rien.

export const UNDERGROUND_FANS = 5000;
/** Plancher : en dessous, ce sont surtout des doublons ou des comptes vides. */
export const UNDERGROUND_MIN_FANS = 1000;
// nom comparable : sans accents ni ponctuation, « & » lu « and », espaces réduits
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Doublon d'un artiste célèbre : un autre nœud porte le même nom, ou un nom qui en est le début (« Duke Ellington »
 * devant « Duke Ellington & His Famous Orchestra »), avec dix fois plus de fans. La carte a deux « Thalia » (102 et
 * 1,5 million) et quatre Duke Ellington (de 1 216 à 668 510).
 */
export function famousTwin(data) {
  const top = new Map();
  for (const n of data.nodes) { const k = plain(n.n); if (k) top.set(k, Math.max(top.get(k) || 0, n.f || 0)); }
  return (n) => {
    const words = plain(n.n).split(' ');
    // un préfixe d'un seul mot (« Joe », « Chloe ») ne suffit pas : Joe Turner n'est pas un doublon de Joe
    for (let k = Math.min(2, words.length); k <= words.length; k++) if ((top.get(words.slice(0, k).join(' ')) || 0) > 10 * (n.f || 0)) return true;
    return false;
  };
}

/** Pépites : entre le plancher et le seuil de fans, sans doublon célèbre, une par quartier (meilleur classement du titre phare), avec une pochette. */
export function undergroundPicks(data, maxFans = UNDERGROUND_FANS, minFans = UNDERGROUND_MIN_FANS) {
  const D = data.districts || [], best = new Map(), twin = famousTwin(data);
  data.nodes.forEach((n, i) => {
    if (!(n.f < maxFans) || !(n.f >= minFans) || !n.c || twin(n)) return;
    let d = null, bd = Infinity;
    for (const q of D) { const dd = (q.x - n.x) ** 2 + (q.y - n.y) ** 2; if (dd < bd) { bd = dd; d = q.name; } }
    const cur = best.get(d);
    if (!cur || (n.rk || 0) > (data.nodes[cur].rk || 0)) best.set(d, i);
  });
  return [...best.values()];
}

/**
 * Pose les filtres sur la carte : des onglets soulignés sur un voile noir en haut de la carte (choix de Nicolas,
 * variante B de notes/revue-ui-canevas/Main.dc.html), « Tout · Pépites · Mes artistes », compteurs petits en gris,
 * soulignement violet sous l'onglet actif. Flèches gauche et droite pour passer d'un onglet à l'autre au clavier.
 * @param {any} map API de createMap (setFilter, tastes)
 * @param {{ parent: HTMLElement, onPick?: (key: string) => any }} o conteneur de la carte ; onPick avant d'appliquer un filtre
 */
export async function mountFiltres(map, o) {
  // mêmes données que la carte (même adresse, donc déjà dans le cache du navigateur) : mêmes indices de nœuds
  const data = await (await fetch(new URL('data/map.json', import.meta.url))).json();
  data.byId = new Map(data.nodes.map((n, i) => [n.id, i]));
  const mine = await map.tastes().then((t) => (t.artists || []).map((a) => data.byId.get(Number(a.id))).filter((i) => i !== undefined)).catch(() => []);
  const filters = [
    { key: 'tous', label: 'Tout', idxs: null },
    { key: 'underground', label: 'Pépites', idxs: undergroundPicks(data) },
    { key: 'mes-artistes', label: 'Mes artistes', idxs: mine },
  ].filter((f) => !f.idxs || f.idxs.length);
  const bar = document.createElement('div');
  bar.className = 'map-filtres';
  const scrim = document.createElement('div'); scrim.className = 'map-filtres__voile'; scrim.setAttribute('aria-hidden', 'true');
  const tabs = document.createElement('div');
  tabs.className = 'map-filtres__onglets';
  tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Filtrer la galaxie');
  const fmt = new Intl.NumberFormat('fr-FR');
  const buttons = [];
  let current = 'tous';
  const pick = async (b, f) => {
    current = f.key;
    await o.onPick?.(f.key);
    for (const x of buttons) {
      const on = x === b;
      x.classList.toggle('is-on', on); x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1;
    }
    map.setFilter(f.idxs, { frame: true });
  };
  for (const f of filters) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.filtre = f.key; b.setAttribute('role', 'tab');
    const on0 = f.key === 'tous';
    b.className = on0 ? 'map-filtre is-on' : 'map-filtre';
    b.setAttribute('aria-selected', String(on0)); b.tabIndex = on0 ? 0 : -1;
    b.append(f.label);
    if (f.idxs) { const n = document.createElement('span'); n.className = 'map-filtre__n'; n.textContent = fmt.format(f.idxs.length); b.append(n); }
    b.addEventListener('click', () => pick(b, f));
    b.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      const j = (buttons.indexOf(b) + d + buttons.length) % buttons.length;
      buttons[j].focus(); pick(buttons[j], filters[j]);
    });
    buttons.push(b); tabs.append(b);
  }
  bar.append(scrim, tabs);
  o.parent.append(bar);
  return {
    unmount: () => { map.setFilter(null); bar.remove(); }, filters,
    /** Onglet actif ('tous', 'underground', 'mes-artistes'). */
    get current() { return current; },
    /** Active un onglet comme un clic. */
    select: (key) => { const k = filters.findIndex((f) => f.key === key); return k < 0 ? null : pick(buttons[k], filters[k]); },
  };
}

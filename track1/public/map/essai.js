// Page d'essai /map/?essai=1 : six boutons discrets par-dessus la vraie carte pour choisir l'apparition de la galaxie
// (A onde, B continents, C zoom arrière) et la caméra du trajet (A cadrer puis dessiner, B suivre, C plongées).
// Le gagnant reste dans la démo, cette page part. Styles : classes du kit (dz-) et CSSOM, rien en ligne (CSP).

/**
 * @param {any} map l'API de createMap
 * @param {{ parent?: HTMLElement }} [o] où poser les boutons (par défaut la page entière)
 */
export async function mountEssai(map, o = {}) {
  const parent = o.parent || document.body;
  const trip = await (await fetch(new URL('essai-trajet.json', import.meta.url), { cache: 'no-store' })).json();
  if (!document.querySelector('link[href$="/brand/kit/deezer.css"]')) {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = '/brand/kit/deezer.css'; document.head.append(link);
  }
  const bar = document.createElement('div');
  bar.setAttribute('data-essai', '');
  Object.assign(bar.style, {
    position: parent === document.body ? 'fixed' : 'absolute', left: '50%', bottom: '18px', transform: 'translateX(-50%)', zIndex: '10',
    display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px', alignItems: 'center',
    padding: '8px 10px', borderRadius: '999px', background: 'rgba(0,0,0,0.55)', maxWidth: 'calc(100vw - 32px)', opacity: '0.82',
  });
  const status = document.createElement('span');
  status.className = 'dz-caption';
  Object.assign(status.style, { padding: '0 8px', minWidth: '120px', textAlign: 'center' });
  let run = Promise.resolve(true), busy = 0;
  const go = (label, fn) => {
    const my = ++busy;
    status.textContent = `${label}…`;
    run = Promise.resolve().then(fn).then((ok) => { if (my === busy) status.textContent = ok ? `${label} : fini` : `${label} : interrompu`; return ok; });
    window.__essaiRun = run;
    return run;
  };
  const button = (text, title, fn) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'dz-btn dz-btn--ghost'; b.textContent = text; b.title = title;
    Object.assign(b.style, { padding: '8px 14px', fontSize: '0.875rem' });
    b.addEventListener('click', () => go(text, fn));
    bar.append(b);
    return b;
  };
  const star = trip.star.artistId, ids = trip.artistIds, focus = trip.stops.map((s) => s.artistId);
  const appear = (v) => async () => { map.hide(); await new Promise((r) => requestAnimationFrame(r)); return map.reveal(star, { variant: v }); };
  const route = (v) => async () => {
    if (map.hidden) map.show();
    await map.showRoute([]);
    return map.showRoute(ids, { camera: v, focus, ghost: false });
  };
  button('Apparition A', 'La galaxie se déploie en onde depuis l’étoile du son', appear('A'));
  button('Apparition B', 'Les continents s’allument un par un', appear('B'));
  button('Apparition C', 'Zoom arrière depuis l’étoile', appear('C'));
  button('Trajet A', 'Cadrer tout le voyage puis dessiner', route('A'));
  button('Trajet B', 'La caméra suit la tête du trajet', route('B'));
  button('Trajet C', 'Plan large puis plongée sur chaque escale', route('C'));
  button('Recommencer', 'Carte noire, comme à l’étape 1', () => { map.hide(); return true; });
  bar.append(status);
  parent.append(bar);
  return { bar, trip, unmount: () => bar.remove() };
}

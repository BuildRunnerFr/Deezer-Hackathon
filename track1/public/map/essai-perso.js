// Page d'essai de la galaxie personnelle : #/galaxie?perso=A (ou B, C, D). Sélecteur discret par-dessus la vraie carte :
// les trois propositions, « Trajet » et « Étoile » pour voir le brouillard de B se dissiper, et la story.
// Styles : classes du kit (dz-) et CSSOM, rien en ligne (CSP). Le gagnant entrera dans la démo, cette page partira.

const NAMES = { A: 'A · Ma constellation', B: 'B · Territoires', C: 'C · Relief', D: 'D · Constellation en relief' };

/**
 * @param {any} map l'API de createMap
 * @param {{ parent: HTMLElement, kind: string }} o
 */
export async function mountEssaiPerso(map, o) {
  const trip = await (await fetch(new URL('essai-trajet.json', import.meta.url), { cache: 'no-store' })).json();
  const bar = document.createElement('div');
  bar.setAttribute('data-essai-perso', '');
  Object.assign(bar.style, {
    position: 'absolute', left: '50%', bottom: '20px', transform: 'translateX(-50%)', zIndex: '6',
    display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '6px', alignItems: 'center',
    padding: '6px 8px', borderRadius: '999px', background: 'rgba(0,0,0,0.6)', maxWidth: 'calc(100% - 32px)',
  });
  const info = document.createElement('span');
  info.className = 'dz-caption';
  Object.assign(info.style, { padding: '0 8px', color: 'rgba(255,255,255,0.7)' });
  const buttons = new Map();
  const mark = (k) => { for (const [key, b] of buttons) b.className = key === k ? 'dz-btn dz-btn--sm' : 'dz-btn dz-btn--ghost dz-btn--sm'; };
  const add = (label, title, fn, key) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'dz-btn dz-btn--ghost dz-btn--sm'; b.textContent = label; b.title = title;
    b.addEventListener('click', fn);
    if (key) buttons.set(key, b);
    bar.append(b);
  };
  const pick = async (k) => {
    mark(k);
    const r = await map.setPerso(k);
    info.textContent = r ? `${r.artists} artistes (${r.source})` : '';
    const u = new URL(location.href), q = new URLSearchParams(u.hash.split('?')[1] || '');
    q.set('perso', k); history.replaceState(null, '', `${u.pathname}${u.search}#/galaxie?${q}`);
  };
  for (const k of ['A', 'B', 'C', 'D']) add(NAMES[k], `Proposition ${k}`, () => pick(k), k);
  // propositions en module : un bouton par fichier perso-<lettre>.js présent (voir EXTRA_KINDS dans perso.js)
  const { EXTRA_KINDS } = await import('./perso.js');
  for (const k of EXTRA_KINDS) {
    const mod = await import(`./perso-${k.toLowerCase()}.js`).catch(() => null);
    if (mod) add(`${k} · ${mod.name || k}`, `Proposition ${k}`, () => pick(k), k);
  }
  add('Trajet', 'Dessine le voyage du fil rouge (dissipe le brouillard de B)', () => map.showRoute(trip.artistIds, { camera: 'A', ghost: false, title: 'Mon voyage : Paris → São Paulo' }));
  add('Étoile', 'Fait naître l’étoile du son (dissipe le brouillard de B)', () => map.flyTo(trip.artistIds[trip.artistIds.length - 1], { duration: 1200 }));
  add('Story', 'Aperçu de la story de cette proposition', () => map.story());
  bar.append(info);
  o.parent.append(bar);
  await pick(o.kind);
  return { unmount: () => { bar.remove(); map.setPerso(null); } };
}

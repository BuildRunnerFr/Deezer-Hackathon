// Version de démo du pitch, par onglet. dz.demo est vrai seulement si :
//  (a) le serveur tourne avec DEMO_PITCH=1 (GET /socle/demo.json → {"demo": true}) ;
//  (b) cet onglet a été mis en démo en ouvrant une fois /socle/?pitch (ou ?pitch=1) : sessionStorage.pitch = '1',
//      propre à l'onglet, garde le mode au rechargement. ?pitch=0 le retire. Le paramètre quitte l'adresse aussitôt.
// En démo, les fetch de la page vers la même origine portent l'en-tête X-Pitch: 1 (lu par isDemoRequest côté serveur).
// Rien ne s'affiche. Importé en premier par app.js, pour que l'adresse soit nettoyée et fetch enveloppé avant tout.
const MARK = Symbol.for('dz.pitchFetch');

/** Lit puis retire ?pitch de l'adresse ; renvoie true si l'onglet est en démo (sessionStorage). */
export function readTabPitch(loc, hist, storage) {
  let url = null;
  try { url = new URL(loc.href); } catch { /* adresse illisible */ }
  if (url && url.searchParams.has('pitch')) {
    const v = url.searchParams.get('pitch');
    try {
      if (v === '' || v === '1') storage?.setItem('pitch', '1');
      else if (v === '0') storage?.removeItem('pitch');
    } catch { /* sessionStorage bloqué */ }
    url.searchParams.delete('pitch');
    try { hist?.replaceState(hist.state, '', url.pathname + url.search + url.hash); } catch { /* rien */ }
  }
  try { return storage?.getItem('pitch') === '1'; } catch { return false; }
}

/** Enveloppe fetch : ajoute X-Pitch: 1 aux requêtes vers `origin` quand isOn() est vrai, sans rien toucher d'autre. */
export function wrapFetch(native, origin, isOn) {
  if (native[MARK]) return native;
  const wrapped = function fetch(input, init) {
    if (!isOn()) return native.call(globalThis, input, init);
    let next = init;
    try {
      const isReq = typeof Request !== 'undefined' && input instanceof Request;
      const target = new URL(isReq ? input.url : String(input instanceof URL ? input.href : input), origin);
      if (target.origin === origin) {
        // Mêmes règles que fetch : les en-têtes de init remplacent ceux de la Request, sinon on part des siens.
        const headers = new Headers(init && init.headers !== undefined ? init.headers : isReq ? input.headers : undefined);
        if (!headers.has('X-Pitch')) headers.set('X-Pitch', '1');
        next = { ...(init || {}), headers };
      }
    } catch { next = init; }
    return native.call(globalThis, input, next);
  };
  wrapped[MARK] = true;
  return wrapped;
}

let tabPitch = false;
let serverDemo = false;
let demo = false;
export const isDemo = () => demo;

const hasWindow = typeof window !== 'undefined' && typeof window.fetch === 'function';
if (hasWindow) {
  let storage = null;
  try { storage = window.sessionStorage; } catch { /* bloqué */ }
  tabPitch = readTabPitch(window.location, window.history, storage);
  window.fetch = wrapFetch(window.fetch, window.location.origin, isDemo);
}

/** Résolue avec le booléen final (false si l'onglet n'est pas en démo, si le serveur ne l'est pas ou ne répond pas). */
export const demoReady = !hasWindow || !tabPitch ? Promise.resolve(false)
  : fetch('/socle/demo.json', { cache: 'no-store', signal: AbortSignal.timeout?.(2000) })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { serverDemo = j?.demo === true; demo = serverDemo && tabPitch; return demo; }, () => false);

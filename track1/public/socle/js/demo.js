// Version de démo du pitch : elle a sa propre adresse. dz.demo est vrai seulement si :
//  (a) le serveur tourne avec DEMO_PITCH=1 (GET /socle/demo.json → {"demo": true}) ;
//  (b) la page est ouverte à l'adresse /socIe/ (un i majuscule à la place du l : la même page, servie par app.ts).
// /socle/ reste la vraie appli, toujours. L'adresse dit le mode : rien n'est gardé dans l'onglet, un onglet dupliqué
// ou rechargé garde le mode de son adresse. Raccourcis : /socle/?pitch mène à /socIe/, /socIe/?pitch=0 ramène à /socle/.
// En démo, les fetch de la page vers la même origine portent l'en-tête X-Pitch: 1 (lu par isDemoRequest côté serveur).
// Rien ne s'affiche. Importé en premier par app.js, pour que fetch soit enveloppé avant tout.
const MARK = Symbol.for('dz.pitchFetch');
const PATHS = /^\/soc(le|Ie)\//;

/**
 * Lit l'adresse. Renvoie { pitch, go } : pitch = la page est à l'adresse de démo ; go = adresse où aller quand ?pitch
 * (ou l'ancien drapeau d'onglet, sessionStorage.pitch, toujours effacé) demande l'autre mode, sinon null.
 * Un ?pitch sans effet quitte l'adresse sans recharger.
 */
export function readTabPitch(loc, hist, storage) {
  let url = null;
  try { url = new URL(loc.href); } catch { /* adresse illisible */ }
  let old = false;
  try { old = storage?.getItem('pitch') === '1'; storage?.removeItem('pitch'); } catch { /* sessionStorage bloqué */ }
  if (!url || !PATHS.test(url.pathname)) return { pitch: false, go: null };
  const here = url.pathname.startsWith('/socIe/');
  const asked = url.searchParams.has('pitch') ? url.searchParams.get('pitch') : null;
  url.searchParams.delete('pitch');
  const want = asked === '' || asked === '1' ? true : asked === '0' ? false : here || old;
  if (want !== here) return { pitch: false, go: (want ? '/socIe/' : '/socle/') + url.pathname.replace(PATHS, '') + url.search + url.hash };
  if (asked !== null) { try { hist?.replaceState(hist.state, '', url.pathname + url.search + url.hash); } catch { /* rien */ } }
  return { pitch: here, go: null };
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
  const at = readTabPitch(window.location, window.history, storage);
  tabPitch = at.pitch;
  if (at.go) window.location.replace(at.go);
  window.fetch = wrapFetch(window.fetch, window.location.origin, isDemo);
}

/** Résolue avec le booléen final (false si la page n'est pas à l'adresse de démo, si le serveur ne l'est pas ou ne répond pas). */
export const demoReady = !hasWindow || !tabPitch ? Promise.resolve(false)
  : fetch('/socle/demo.json', { cache: 'no-store', signal: AbortSignal.timeout?.(2000) })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { serverDemo = j?.demo === true; demo = serverDemo && tabPitch; return demo; }, () => false);

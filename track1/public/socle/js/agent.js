// L'agent Deezer : la pastille ronde en bas à droite, la carte d'écoute (variante 1 « la carte sobre », décision de
// Nicolas du 29 nov. : cadre gris, point violet + « À l'écoute », transcription en direct, « Terminer »), et la
// révélation du son trouvé.
// Décision de Nicolas (28 nov.) : pastille violette, cœur du logo en « lueur » (les barres s'allument une à une,
// aucune ne bouge ni ne se déforme). Icône de rechange : le mémo vocal (?agent-icon=memo ou dz.agent.icon('memo')).
//
// Les lots pilotent l'agent par dz.agent (voir README) ; tant qu'aucun lot n'écoute 'open', l'appui joue une démo figée.
// Le rideau a une hauteur fixe : seuls la vague et le texte bougent d'un état à l'autre, sans saut.
// Le son trouvé s'affiche dans la fiche E (js/found.js) : dz.agent.found(tracks) ouvre la fiche, le premier candidat
// joue, les autres sont proposés en pastilles (« Ou peut-être »). Rideau ouvert, c'est un seul mouvement : la vague se
// resserre en un carré lumineux, le rideau s'efface, et le carré devient la pochette de la fiche (found.js).

import { img } from '../data.js';
import { showFound, currentFound, lastFoundTrack } from './found.js';
import { wire } from './meter.js';

const NS = 'http://www.w3.org/2000/svg';
// Le cœur Deezer en 9 ovales, relevé sur brand/logo-coeur-blanc.png (écart 1,5 % des pixels).
const HEART = [[8.5, 96, 9.5, 37], [38.5, 104, 15.9, 83], [72, 117.5, 26.2, 117.5], [113, 148, 23.4, 128], [158.5, 191, 32.2, 127], [204, 148, 23.4, 128], [245, 117.5, 26.2, 117.5], [278.5, 104, 15.9, 83], [309.5, 96, 9.5, 37]];
const MEMO = [[4.5, 2.6], [8.7, 6], [12.9, 10.5], [17.1, 7.5], [21.3, 11.5], [25.5, 5.5], [29.5, 2.4]];
// `parle` : la phrase de l'utilisateur, en direct. `repond` : la réponse de l'agent (dite par la voix, écrite ici).
const STATES = { repos: '', saisie: 'Écris à Deezer', ecoute: 'À l’écoute', parle: 'À l’écoute', repond: 'Je réponds', fredonne: 'Fredonne…', cherche: 'Je cherche', candidats: 'C’est lequel ?', trouve: 'Trouvé' };
// États où la phrase est une transcription en direct : le dernier mot arrivé reste gris le temps d'être confirmé.
const LIVE = new Set(['ecoute', 'parle', 'fredonne']);
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function svg(viewBox, cls, shapes) {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', viewBox); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  for (const [cx, cy, rx, ry] of shapes) { const e = document.createElementNS(NS, 'ellipse'); e.setAttribute('cx', cx); e.setAttribute('cy', cy); e.setAttribute('rx', rx); e.setAttribute('ry', ry); e.setAttribute('fill', 'currentColor'); s.append(e); }
  return s;
}
const heart = (cls) => svg('0 0 318 318', `ag-heart ${cls}`, HEART);
const memo = () => svg('0 0 32 32', 'ag-memo', MEMO.map(([x, ry]) => [x, 16, 1.55, ry]));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const noise = (i) => { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); };
const smooth = (t, k) => { const a = Math.floor(t), f = t - a, u = f * f * (3 - 2 * f); return noise(a * 13 + k) * (1 - u) + noise((a + 1) * 13 + k) * u; };
const cover = (t, size = 500) => t?.coverUrl || (t?.album?.md5 ? img(`https://cdn-images.dzcdn.net/images/cover/${t.album.md5}/${size}x${size}-000000-80-0-0.jpg`) : '');
const ENTER = [{ opacity: 0, transform: 'translateY(.6em) scaleY(1.25)' }, { opacity: 1, transform: 'translateY(-.04em) scaleY(.96)', offset: 0.7 }, { opacity: 1, transform: 'none' }];

// Niveau simulé quand aucun micro ne nourrit l'agent : voix hachée, fredonnement souple, presque rien sinon.
function simLevel(state, t) {
  if (state === 'parle' || state === 'repond') return 0.25 + 0.65 * smooth(t / 70, 1) * (0.6 + 0.4 * Math.abs(Math.sin(t / 140)));
  if (state === 'fredonne') return 0.45 + 0.35 * Math.sin(t / 260) * Math.sin(t / 610) + 0.15 * smooth(t / 200, 2);
  if (state === 'cherche') return 0.35;
  if (state === 'candidats' || state === 'trouve') return 0.4;
  return 0.12 + 0.05 * Math.sin(t / 500);
}

// ---------------------------------------------------------------- la vague
// Le motif de la marque : des colonnes d'ovales coupées par deux lignes en X qui ondulent (cut = 0).
// En mode candidats (cut = 1), les ovales du haut et du bas s'effacent et il reste le « beat » : un ovale par
// colonne, de hauteur variable, comme un égaliseur. scan > 0 : une bande claire balaie les colonnes (« je cherche »).
// Tous les réglages glissent d'un état à l'autre (wave.* suit target.* à chaque image).
const wave = { amp: 0.1, cut: 0, scan: 0, alpha: 1, y: 0, h: 0, intro: 0, squeeze: 0, size: 0 };
const target = { cut: 0, scan: 0, alpha: 1 };
// Barres blanches dans la carte sobre ; la bande de « je cherche » les éclaire d'un gris plus clair au plus blanc.
const VIOLET = [161, 159, 164], LIGHT = [255, 255, 255];
const mix = (a, b, k) => `rgb(${Math.round(a[0] + (b[0] - a[0]) * k)},${Math.round(a[1] + (b[1] - a[1]) * k)},${Math.round(a[2] + (b[2] - a[2]) * k)})`;

function drawWave(ctx, w, now) {
  const { amp, cut, scan, alpha, y: top, h, intro, squeeze, size } = wave;
  if (h < 6) return;
  // Dans la carte (boîte basse), le motif en X à trois ovales n'a pas la place : une seule rangée de barres fines, qui suit le niveau.
  const compact = h < 90;
  const cols = Math.max(12, Math.round(w / (compact ? 8 : 22))), cw = w / cols, rx0 = cw * (compact ? 0.25 : 0.38), c = top + h / 2, pad = 3;
  // squeeze (0 à 1) : les colonnes se resserrent vers le centre et s'égalisent en un carré plein de côté `size`.
  const e = squeeze * squeeze * (3 - 2 * squeeze), rxS = (size / cols) * (compact ? 1 : 0.62), rx = rx0 + (rxS - rx0) * e;
  const scanPos = 0.5 + 0.5 * Math.sin(now / 520); // aller-retour de la bande claire
  for (let i = 0; i < cols; i++) {
    const u = (i + 0.5) / cols, x0 = i * cw + cw / 2, x = x0 + (w / 2 + (u - 0.5) * (size - rxS * 2) - x0) * e;
    const grow = Math.max(0, Math.min(1, intro * 1.7 - Math.abs(u - 0.5) * 1.4)); // les colonnes naissent du centre
    if (grow <= 0) continue;
    const lit = scan * Math.exp(-Math.pow((u - scanPos) * 9, 2));
    // X-motif : écart central qui suit le niveau
    const k = Math.abs(Math.sin(Math.PI * (u - 0.5) * 1.1 + Math.sin(now / 900) * 0.45));
    const aX = (h / 2 - 10) * (0.12 + 0.88 * Math.min(1, amp * 1.25 + 0.15)) * k;
    // beat : un ovale par colonne, de hauteur douce et vivante
    const eq = 0.42 + 0.45 * smooth(now / 380 + i * 0.37, i % 7) * (0.6 + 0.4 * amp) + 0.15 * Math.sin(now / 260 + i * 0.6);
    const aB = (h / 2 - pad) * Math.min(1, eq);
    const aC = Math.max(rx, aB * (0.3 + 0.7 * Math.min(1, amp * 1.25 + 0.15))); // barre de la carte : jamais plus courte qu'un rond
    const a0 = Math.min(h / 2 - pad, (compact ? aC : aX * (1 - cut) + aB * cut) * (1 + lit * 0.5)) * grow + (1 - grow) * 2;
    const a = a0 + (size / 2 + 3 - a0) * e;
    ctx.globalAlpha = alpha * (0.4 + 0.6 * grow);
    ctx.fillStyle = mix(VIOLET, LIGHT, Math.min(1, 0.75 + lit * 1.4) * (1 - e)); // le carré condensé finit gris, comme le carré de la fiche
    const gap = compact ? 3 * e : 3;
    const segs = [[c - a + gap, c + a - gap, 1]];
    if (!compact && cut < 0.99) segs.push([top + pad, c - a - 3, 1 - cut], [c + a + 3, top + h - pad, 1 - cut]);
    for (const [y0, y1, o] of segs) {
      const ry = (y1 - y0) / 2; if (ry < rx * 0.9 || o <= 0.01) continue; // pas de petits ronds : un ovale ou rien
      ctx.globalAlpha = alpha * o * (0.4 + 0.6 * grow);
      ctx.beginPath(); ctx.ellipse(x, (y0 + y1) / 2, Math.min(rx, ry), ry, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- état
const listeners = { open: new Set(), close: new Set(), choose: new Set(), refine: new Set(), reject: new Set(), done: new Set() };
let ui = null, dzRef = null;
let state = 'repos', since = 0, fedLevel = null, fedAt = 0, timers = [], openedAt = 0;

function setState(name, text) {
  if (!ui) return;
  const prev = state;
  state = name in STATES ? name : 'ecoute'; since = performance.now();
  document.body.dataset.agent = state;
  if (prev !== state) swapLabel(STATES[state]);
  if (!LIVE.has(state)) confirmWords();
  if (text != null) say(text);
  target.cut = state === 'candidats' || state === 'trouve' ? 1 : 0;
  target.scan = state === 'cherche' ? 1 : 0;
  target.alpha = state === 'candidats' ? 0.75 : 1;
}

// Le petit libellé d'état, à côté du point : il glisse vers le haut et le suivant monte.
function swapLabel(text) {
  const s = ui.state;
  if (reduced() || !s.textContent) { s.textContent = text; return; }
  s.getAnimations().forEach((a) => a.cancel());
  s.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }], { duration: 120, easing: 'ease-in' })
    .finished.then(() => { s.textContent = text; s.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' }); }, () => {});
}

// La phrase : le texte entre par le bas et se pose avec une légère déformation (motion de la marque).
// Si la nouvelle phrase prolonge l'ancienne (transcription mot à mot), seuls les mots ajoutés entrent.
let sayText = '', sayAnim = null, liveTimer = 0;
function confirmWords() { clearTimeout(liveTimer); ui?.say.querySelectorAll('.ag-word--live').forEach((w) => w.classList.remove('ag-word--live')); }
function say(text) {
  if (!ui) return;
  text = String(text ?? '');
  const p = ui.say, old = sayText;
  if (text === old) return;
  sayText = text;
  const extends_ = old && text.startsWith(old) && p.lastChild;
  if (reduced() && !extends_) { p.textContent = text; return; }
  if (extends_) {
    // Transcription mot à mot : les mots d'avant passent en blanc, le dernier arrivé reste gris un instant.
    confirmWords();
    const add = el('span', LIVE.has(state) ? 'ag-word ag-word--live' : 'ag-word', text.slice(old.length));
    p.append(add);
    if (LIVE.has(state)) liveTimer = setTimeout(confirmWords, 900);
    if (reduced()) return;
    add.animate(ENTER, { duration: 320, easing: 'cubic-bezier(.2,.9,.3,1)' });
    return;
  }
  sayAnim?.cancel();
  const put = () => {
    p.replaceChildren(el('span', 'ag-line', text));
    if (text) p.firstChild.animate(ENTER, { duration: 400, easing: 'cubic-bezier(.2,.9,.3,1)' });
  };
  if (!old || !p.firstChild) return put();
  sayAnim = p.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-.35em)' }], { duration: 150, easing: 'ease-in' });
  sayAnim.finished.then(put, () => {});
}
// Fin de l'écoute à la demande (bouton « Terminer », Entrée) : les lots abonnés à 'done' coupent leur micro ; sans
// abonné, on coupe l'écoute du lot voix s'il est là (window.voice.stop), qui rend alors ce qu'il a entendu.
function finishListening() {
  if (!ui || ui.panel.hidden || state !== 'ecoute') return;
  if (listeners.done.size) listeners.done.forEach((fn) => fn());
  else { try { window.voice?.stop?.(); } catch { /* pas de lot voix */ } }
  setState('cherche', '');
}
function clearTimers() { timers.forEach(clearTimeout); timers = []; }
const later = (ms, fn) => timers.push(setTimeout(fn, ms));

function open() {
  if (!ui || (!ui.panel.hidden && !ui.panel.classList.contains('is-closing'))) return;
  clearTimers();
  ui.panel.getAnimations().forEach((a) => a.cancel());
  ui.panel.classList.remove('is-closing');
  ui.panel.hidden = false; document.body.classList.add('agent-open'); ui.button.setAttribute('aria-expanded', 'true');
  wire(); // le geste de l'appui autorise l'analyse du son : le beat de la révélation suivra l'extrait
  const typing = noMic(); // téléphone sans micro : la carte s'ouvre en saisie au clavier (plus bas)
  ui.panel.classList.toggle('is-typing', typing);
  if (!typing) duck(true);
  openedAt = performance.now(); wave.intro = 0; wave.cut = 0; wave.scan = 0; ui.condenseAt = 0; wave.squeeze = 0;
  sayText = ''; ui.say.replaceChildren(); ui.state.textContent = '';
  placeCard();
  setState(typing ? 'saisie' : 'ecoute', ''); // pas de phrase d'attente : l'état « je t'écoute » et la vague suffisent, la transcription arrive ici
  // Le rideau se découvre de bas en haut (clip-path) en montant un peu : il ne passe jamais sur le lecteur.
  if (!reduced()) ui.panel.animate([{ opacity: 0, transform: 'scale(.35)' }, { opacity: 1, transform: 'scale(1.02)', offset: 0.75 }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.9,.3,1)' }); // la carte s'ouvre depuis le cœur (transform-origin : coin bas droit)
  if (typing) { showTyping(); return; }
  if (listeners.open.size) listeners.open.forEach((fn) => fn());
  else demo();
}

// ---------------------------------------------------------------- sans micro (téléphone)
// Sur un téléphone, la vitrine arrive en http : navigator.mediaDevices n'existe pas, aucun lot ne peut écouter. L'appui
// ouvre alors la même carte en mode « saisie », sans message d'erreur : un champ pour écrire sa demande (elle part au
// voyage par la porte que prend déjà la voix, window.agentVoyage.send, ou #/voyage?q= depuis une autre page) et le
// fredonnement de démonstration du lot fredonnement (#/lot/hum?demo). Les lots ne reçoivent pas 'open'.
// Sur ordinateur (plus de 760 px de large), rien ne change, micro ou pas. Styles : mobile.css.
const noMic = () => !navigator.mediaDevices?.getUserMedia && !!window.matchMedia?.('(max-width: 760px)').matches;
function showTyping() {
  if (!ui.typing) {
    const form = el('form', 'ag-type'); form.setAttribute('aria-label', 'Écrire à Deezer');
    const input = el('input', 'ag-type__input'); input.type = 'text'; input.maxLength = 300; input.autocomplete = 'off';
    input.setAttribute('enterkeyhint', 'send'); input.setAttribute('aria-label', 'Ta demande'); input.placeholder = 'De Paris à la samba…';
    const send = el('button', 'ag-type__send'); send.type = 'submit'; send.setAttribute('aria-label', 'Envoyer');
    send.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M12.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    form.append(input, send);
    const hum = el('button', 'ag-type__hum'); hum.type = 'button';
    hum.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l10-2v12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.5" cy="18" r="2.5" fill="currentColor"/><circle cx="16.5" cy="16" r="2.5" fill="currentColor"/></svg>';
    hum.append('Fredonner un air (démo)');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) { input.focus(); return; }
      input.value = ''; input.blur(); close();
      if (/^#\/voyage/.test(location.hash) && window.agentVoyage?.send) window.agentVoyage.send(text);
      else dzRef.navigate(`#/voyage?q=${encodeURIComponent(text)}`);
    });
    hum.addEventListener('click', () => { close(); dzRef.navigate('#/lot/hum?demo'); });
    ui.panel.querySelector('.ag-stage').append(form, hum);
    ui.typing = { form, input, hum };
    // Le clavier du téléphone ne redimensionne pas la page : la carte remonte juste au-dessus de lui (--ag-kb).
    const vv = window.visualViewport;
    const lift = () => {
      const kb = vv && ui.panel.classList.contains('is-typing') && !ui.panel.hidden ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
      ui.panel.style.setProperty('--ag-kb', `${Math.round(kb)}px`); // CSSOM : autorisé sous CSP
    };
    vv?.addEventListener('resize', lift); vv?.addEventListener('scroll', lift);
    input.addEventListener('blur', () => setTimeout(lift, 60));
  }
  ui.typing.input.value = '';
}
function close() {
  if (!ui || ui.panel.hidden) return;
  // Une fermeture déjà en cours ne bloque jamais la suivante : si son animation a été annulée (la carte resterait à
  // l'écran, croix et Échap sans effet), on la termine tout de suite.
  if (ui.panel.classList.contains('is-closing')) {
    if (!ui.panel.getAnimations().some((a) => a.playState === 'running')) { ui.panel.hidden = true; ui.panel.classList.remove('is-closing'); ui.panel.getAnimations().forEach((a) => a.cancel()); }
    return;
  }
  clearTimers();
  document.body.classList.remove('agent-open'); ui.button.setAttribute('aria-expanded', 'false');
  duck(false);
  const done = () => { ui.panel.hidden = true; ui.panel.classList.remove('is-closing'); };
  if (reduced()) done();
  else {
    ui.panel.classList.add('is-closing');
    ui.panel.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.35)' }], { duration: 240, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' })
      .finished.then(() => { if (ui.panel.classList.contains('is-closing')) { done(); ui.panel.getAnimations().forEach((a) => a.cancel()); } }, () => {});
    // Filet : l'animation annulée en route (rejet de .finished) ne laisse pas la carte affichée.
    setTimeout(() => { if (ui.panel.classList.contains('is-closing') && !ui.panel.getAnimations().some((a) => a.playState === 'running')) { done(); ui.panel.getAnimations().forEach((a) => a.cancel()); } }, 400);
  }
  setState('repos', ''); listeners.close.forEach((fn) => fn());
}

// Petit écran (1024×768, 1280×720) : la carte ne recouvre jamais la rangée d'actions de la page (« Inviter des amis »,
// lecture, recherche). Si elle la toucherait à sa place normale, elle remonte juste au-dessus ; sinon elle ne bouge pas.
// Recalculée à l'ouverture, quand la carte change de taille (phrase sur plusieurs lignes), au défilement et au
// redimensionnement. Le calcul se fait sur la mise en page (sans les transformations de l'animation d'ouverture).
function placeCard() {
  if (!ui || ui.panel.hidden) return;
  const p = ui.panel;
  p.style.removeProperty('bottom');
  const row = document.querySelector('.actions');
  if (!row) return;
  const r = row.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const cs = getComputedStyle(p);
  const bottom = innerHeight - parseFloat(cs.bottom), top = bottom - p.offsetHeight;
  const right = innerWidth - parseFloat(cs.right), left = right - p.offsetWidth;
  const hits = !(right <= r.left || left >= r.right || bottom <= r.top || top >= r.bottom);
  if (!hits) return;
  const topMin = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 80) + 12;
  if (r.top - 12 - p.offsetHeight >= topMin) p.style.bottom = `${Math.round(innerHeight - r.top + 12)}px`; // CSSOM : autorisé sous CSP
}
let placeTimer = 0;
const placeSoon = () => { cancelAnimationFrame(placeTimer); placeTimer = requestAnimationFrame(placeCard); };

// La musique baisse pendant que l'agent écoute (dz.duck : morceau complet du SDK ou extrait).
function duck(on) { if (ui.ducked !== on) { ui.ducked = on; dzRef.duck(on, 0.2, 'agent'); } }

// Le son trouvé. Rideau ouvert : un seul mouvement. La vague se resserre en un carré lumineux (CONDENSE ms), la fiche
// prend le relais avec ce carré comme point de départ (opts.intro.from), et le rideau s'efface sous elle au lieu de
// descendre. Rideau fermé (fredonnement sur sa page, dz.fx.reveal) : la fiche fait éclore le carré sur place.
// Appelé à nouveau pendant que la fiche est ouverte (après « Préciser »), il la met à jour sur place.
const CONDENSE = 380;
function found(tracks) {
  const list = (Array.isArray(tracks) ? tracks : [tracks]).filter(Boolean);
  if (!list.length) return Promise.resolve(null);
  clearTimers();
  const opts = {
    onChoose: (t) => listeners.choose.forEach((fn) => fn(t)),
    onRefine: listeners.refine.size ? (t, cands) => Promise.all([...listeners.refine].map((fn) => fn(t, cands))) : null,
    // « Pas ça » : le candidat suivant est joué par la fiche. Quand il n'en reste plus, l'agent rouvre et réécoute.
    onReject: (t, info = {}) => {
      listeners.reject.forEach((fn) => fn(t, info));
      if (!info.left) setTimeout(() => { open(); say('Pas celui-là. Refredonne-le-moi.'); }, reduced() ? 0 : 420);
    },
  };
  const isOpen = ui && !ui.panel.hidden && !ui.panel.classList.contains('is-closing');
  if (!isOpen || currentFound() || reduced()) { close(); return Promise.resolve(showFound(list, opts)); }
  if (dzRef.isPlaying()) dzRef.pause(); // la musique d'avant ne remonte pas pendant la transition
  release(); // tout de suite : volume rendu, lots prévenus (la voix peut parler sans être coupée ensuite)
  swapLabel(STATES.trouve); say('');
  target.cut = 1; target.scan = 0; target.alpha = 1;
  wave.size = Math.max(60, Math.min(190, wave.h - 24)); ui.condenseAt = performance.now();
  return new Promise((resolve) => setTimeout(() => {
    const pr = ui.panel.getBoundingClientRect(), br = ui.waveBox.getBoundingClientRect(), sz = wave.size;
    const cx = br.left + br.width / 2, cy = pr.top + wave.y + wave.h / 2;
    resolve(showFound(list, { ...opts, intro: { from: { left: cx - sz / 2, top: cy - sz / 2, width: sz, height: sz } } }));
    dissolve();
  }, CONDENSE));
}
// La partie « logique » de close() : sans animer le rideau, qui reste à l'écran le temps de la transition.
function release() {
  document.body.classList.remove('agent-open'); ui.button.setAttribute('aria-expanded', 'false');
  ui.panel.classList.add('is-closing');
  duck(false);
  listeners.close.forEach((fn) => fn());
}
// Le rideau s'efface en fondu sous le voile de la fiche (pas de descente).
function dissolve() {
  const done = () => {
    ui.panel.hidden = true; ui.panel.classList.remove('is-closing'); ui.panel.getAnimations().forEach((a) => a.cancel());
    ui.condenseAt = 0; wave.squeeze = 0; state = 'repos'; document.body.dataset.agent = 'repos';
    target.cut = 0; target.scan = 0; target.alpha = 1; sayText = ''; ui.say.replaceChildren();
  };
  // Il attend que le voile de la fiche soit posé (300 ms) : la page ne transparaît jamais entre les deux.
  ui.panel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, delay: 200, easing: 'ease-out', fill: 'forwards' })
    .finished.then(() => { if (ui.panel.classList.contains('is-closing')) done(); }, () => {});
}
function choose(trackOrIndex) {
  const f = currentFound();
  if (f) return f.choose(trackOrIndex);
  if (trackOrIndex && typeof trackOrIndex === 'object') return found([trackOrIndex]);
  return Promise.resolve(null);
}

// Démo figée : la phrase, le fredonnement, la recherche, trois candidats. Utilisée tant qu'aucun lot n'écoute 'open'.
async function demo() {
  const home = await dzRef.data.getHome().catch(() => null);
  const pool = (home?.chart || []).filter((t) => t.preview || t.id).slice(0, 3).map((t, i) => ({ ...t, confidence: [0.93, 0.71, 0.64][i] }));
  const words = 'Deezer, c’est quoi cette musique déjà ?'.split(' ');
  later(900, () => { setState('parle', ''); words.forEach((w, i) => later(i * 230, () => say(words.slice(0, i + 1).join(' ')))); });
  const t1 = 900 + words.length * 230 + 500;
  later(t1, () => setState('fredonne', '♪ mmm-mm, mm-mmm…'));
  later(t1 + 3200, () => setState('cherche', 'Je compare ton air au catalogue…'));
  later(t1 + 4800, () => (pool.length ? found(pool) : setState('cherche', 'Aucun titre de démo chargé.')));
}

function build() {
  const button = el('button', 'ag-button'); button.type = 'button';
  button.setAttribute('aria-label', 'Parle à Deezer'); button.title = 'Parle à Deezer'; button.setAttribute('aria-expanded', 'false');
  const panel = el('section', 'ag-curtain'); panel.hidden = true; panel.setAttribute('aria-live', 'polite'); panel.setAttribute('aria-label', 'Agent Deezer');
  const canvas = el('canvas', 'ag-wave');
  const head = el('header', 'ag-head');
  const x = el('button', 'ag-x'); x.type = 'button'; x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'; x.setAttribute('aria-label', 'Fermer');
  const stateEl = el('span', 'ag-state');
  const dot = el('span', 'ag-dot'); dot.setAttribute('aria-hidden', 'true');
  head.append(dot, stateEl, x);
  const stage = el('div', 'ag-stage');
  const waveBox = el('div', 'ag-wavebox');
  const sayEl = el('p', 'ag-say');
  // « Terminer » : visible pendant l'écoute, pour ne pas attendre que le silence soit détecté.
  const doneB = el('button', 'ag-done', 'Terminer'); doneB.type = 'button';
  doneB.addEventListener('click', finishListening);
  stage.append(waveBox, sayEl, doneB);
  panel.append(canvas, head, stage);
  document.body.append(button, panel);
  ui = { button, panel, state: stateEl, say: sayEl, canvas, waveBox, ducked: false, condenseAt: 0 };
  if (typeof ResizeObserver === 'function') new ResizeObserver(placeSoon).observe(panel);
  addEventListener('resize', placeSoon);
  addEventListener('hashchange', () => { placeSoon(); setTimeout(placeCard, 700); }); // la nouvelle page arrive après ses données
  document.addEventListener('scroll', placeSoon, { capture: true, passive: true });
  setIcon(new URLSearchParams(location.search).get('agent-icon') || 'coeur');

  button.addEventListener('click', () => (panel.hidden || panel.classList.contains('is-closing') ? open() : close()));
  x.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (panel.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'Enter' && state === 'ecoute' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) { e.preventDefault(); finishListening(); }
  });

  const loop = (now) => {
    if (!panel.hidden) {
      const live = fedLevel != null && now - fedAt < 400;
      const goal = live ? fedLevel : simLevel(state, now - since);
      wave.amp += (goal - wave.amp) * 0.12;
      for (const k of ['cut', 'scan', 'alpha']) wave[k] += (target[k] - wave[k]) * 0.08;
      wave.intro = reduced() ? 1 : Math.min(1, (now - openedAt) / 650);
      wave.squeeze = ui.condenseAt ? Math.min(1, (now - ui.condenseAt) / CONDENSE) : 0;
      const pr = panel.getBoundingClientRect(), br = waveBox.getBoundingClientRect(), d = devicePixelRatio || 1;
      const ty = br.top - pr.top, th = br.height;
      if (!wave.h) { wave.y = ty; wave.h = th; } else { wave.y += (ty - wave.y) * 0.18; wave.h += (th - wave.h) * 0.18; }
      const cr = canvas.getBoundingClientRect();
      if (cr.width && (canvas.width !== Math.round(cr.width * d) || canvas.height !== Math.round(cr.height * d))) { canvas.width = Math.round(cr.width * d); canvas.height = Math.round(cr.height * d); }
      const ctx = canvas.getContext('2d'); ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, cr.width, cr.height);
      ctx.save(); ctx.translate(br.left - cr.left, 0);
      drawWave(ctx, br.width, now);
      ctx.restore();
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

function setIcon(name) {
  if (!ui) return;
  ui.button.replaceChildren(name === 'memo' ? memo() : heart('ag-heart--glow'));
  ui.button.dataset.icon = name === 'memo' ? 'memo' : 'coeur';
}

/** API publique, exposée en dz.agent. */
export const agentApi = Object.freeze({
  open, close,
  /** 'ecoute' | 'parle' | 'repond' | 'fredonne' | 'cherche' | 'candidats' | 'trouve' | 'repos', avec une phrase facultative.
   *  'parle' montre ce que dit l'utilisateur (« À l'écoute »), 'repond' ce que répond l'agent (« Je réponds »). */
  state: (name, text) => setState(name, text),
  say,
  /** Niveau du micro, 0 à 1, à chaque image ; sans lui, l'onde est simulée selon l'état. */
  level: (v) => { fedLevel = Math.max(0, Math.min(1, Number(v) || 0)); fedAt = performance.now(); },
  /** Un titre ou une liste de candidats (track.confidence facultatif, 0 à 1) : la fiche « son trouvé » s'ouvre,
   *  le premier joue, les autres vont dans « Ou peut-être ». Rappelé fiche ouverte : elle se met à jour. */
  found: (tracks) => found(tracks), // promesse de la fiche ({ update, choose, close, done })
  /** Joue un autre candidat de la fiche (index ou titre). */
  choose: (trackOrIndex) => choose(trackOrIndex),
  lastFound: () => lastFoundTrack(),
  /** 'open' (l'utilisateur appuie : à toi d'écouter), 'close', 'choose' (titre joué dans la fiche),
   *  'refine' (micro « Préciser » : fn(track, candidates), peut renvoyer une promesse ; rappelle found() avec la
   *  nouvelle liste), 'reject' (« Pas ça » : fn(track, { left }), left = candidats restants ; à 0 l'agent rouvre),
   *  'done' (« Terminer » ou Entrée pendant l'écoute : coupe ton micro et cherche). Renvoie le désabonnement. */
  on: (event, fn) => { listeners[event]?.add(fn); return () => listeners[event]?.delete(fn); },
  icon: (name) => setIcon(name),
});

export function initAgent(dz) { dzRef = dz; build(); }

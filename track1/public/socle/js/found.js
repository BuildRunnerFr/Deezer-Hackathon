// La fiche « son trouvé » (proposition E, choisie par Nicolas le 28 nov.) : carte de 860 px au centre de la page,
// titre à gauche (progression, ressemblance), pochette entre deux beats qui suivent la musique, couleur de la pochette
// en flou sur le bord droit, colonne d'actions, « Ou peut-être » avec les autres candidats, « Pas ça ».
// Référence : sorties/replique/design/socle/trouve.js et la partie E de trouve.css (styles repris dans found.css).
//
// Point d'entrée des lots : dz.agent.found(tracks) (ou dz.fx.reveal). La musique part à l'apparition de la fiche.
// « Placer sur la galaxie » ne fait PAS le vol : la fiche se replie, la pochette reste posée en clone fixe, l'écran passe
// au noir, #/galaxie s'ouvre, puis l'événement dz:agent-found passe la main à la carte (contrat dans le README).

import * as P from './player.js';
import { bands } from './meter.js';
import { queued } from './fx.js';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const svg = (markup) => { const t = document.createElement('template'); t.innerHTML = markup.trim(); return t.content.firstElementChild; };
const coverOf = (t, size = 500) => (t ? P.trackCover(t, size) : '');
const sameId = (a, b) => !!a && !!b && String(a.id) === String(b.id);

// Pictos de la référence (SVG statiques, sans style en ligne).
const I = {
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  queue: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h11M4 12h11M4 17h7M18 14v6M15 17h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  check: '<svg class="trc-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  galaxy: '<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="12" rx="9.5" ry="4" fill="none" stroke="currentColor" stroke-width="1.6" transform="rotate(-25 12 12)"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/><circle cx="19" cy="6" r="1.2" fill="currentColor"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  retry: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};

let dzRef = null;
let card = null; // la fiche à l'écran (une seule à la fois)

export function initFound(dz) { dzRef = dz; }
export const currentFound = () => card;

/** Ressemblance affichée : track.confidence (0 à 1, ou déjà en %), sinon rien. */
const scoreWords = (s) => (s >= 90 ? 'Pile dessus' : s >= 75 ? 'Très proche' : s >= 55 ? 'Ça y ressemble' : 'Pas sûr');
function score(t) {
  const c = Number(t?.confidence);
  if (!Number.isFinite(c) || c <= 0) return null;
  return Math.round(c <= 1 ? c * 100 : Math.min(100, c));
}

/**
 * Montre la fiche pour une liste de candidats (le premier est joué, les autres vont dans « Ou peut-être »).
 * opts : { kicker, play (défaut true), onChoose(track), onRefine(track, candidates) → promesse facultative,
 *          onReject(track), onClose(raison), intro: { from: {left, top, width, height} } }
 * intro.from : le carré lumineux d'où part la pochette (l'agent y a condensé sa vague) ; sans lui, il éclot sur place.
 * Renvoie la fiche : { update(tracks), choose(indexOuTitre), close(), done } ; done se résout à la fermeture
 * avec 'close' | 'reject' | 'galaxy' | 'replace'.
 */
export function showFound(tracks, opts = {}) {
  const list = (Array.isArray(tracks) ? tracks : [tracks]).map(P.normalizeTrack).filter(Boolean);
  if (!list.length) return null;
  if (card) { card.update(list, opts); return card; }
  card = build(list, opts);
  return card;
}

function build(initial, opts) {
  let cands = initial.slice();
  let main = cands[0];
  let options = { kicker: 'Trouvé en fredonnant', play: true, ...opts };
  let busy = false, closed = false, raf = 0, resolveDone;
  const done = new Promise((r) => { resolveDone = r; });

  // ---------------- structure (DOM construit à la main : pas de style en ligne, CSP du kit)
  const ov = el('div', 'tr-overlay');
  ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
  const backdrop = el('div', 'tr-backdrop');
  const box = el('div', 'tr tr--carte');
  const tint = el('div', 'trc-tint');
  const head = el('header', 'trc-head');
  const kicker = el('span', 'trc-kicker');
  const logo = el('img'); logo.src = '/brand/logo-coeur-violet.png'; logo.alt = '';
  const kickerText = el('span', '', options.kicker);
  kicker.append(logo, kickerText);
  const x = el('button', 'trc-close'); x.type = 'button'; x.setAttribute('aria-label', 'Fermer'); x.append(svg(I.close));
  head.append(kicker, x);

  const mainRow = el('div', 'trc-main');
  const info = el('div', 'trc-info');
  const h2 = el('h2'); const artist = el('p', 'tr-artist');
  const progress = el('div', 'trc-progress'); const fill = el('div'); progress.append(fill);
  // Sous le titre : l'onde du son (les barres suivent la musique) et la confiance dite en mots, pas en pourcentage.
  const waveRow = el('div', 'trc-wave');
  const scoreP = el('p', 'trc-score'); const scoreB = el('b'); scoreP.append(scoreB);
  info.append(h2, artist, waveRow, progress);
  const stage = el('div', 'trc-stage');
  const beatL = el('div', 'tr-beat trc-beat'), beatR = el('div', 'tr-beat trc-beat');
  for (const b of [beatL, beatR]) for (let i = 0; i < 8; i++) b.append(el('i'));
  const coverImg = el('img', 'trc-cover'); coverImg.alt = '';
  coverImg.addEventListener('error', () => { coverImg.removeAttribute('src'); coverImg.classList.add('is-empty'); });
  stage.append(coverImg);
  waveRow.append(beatL, beatR, scoreP);

  const tools = el('nav', 'trc-tools'); tools.setAttribute('aria-label', 'Actions');
  const tool = (act, label, done, icons, main = false) => {
    const b = el('button', main ? 'is-main' : ''); b.type = 'button';
    b.dataset.act = act; b.dataset.label = label; if (done) b.dataset.done = done; b.setAttribute('aria-label', label);
    icons.forEach((m) => b.append(svg(m)));
    if (act === 'mic') b.append(el('span', 'trc-ring'), el('span', 'trc-ring'));
    tools.append(b); return b;
  };
  const likeB = tool('like', 'Ajouter à mes coups de cœur', 'Dans tes coups de cœur', [I.heart]);
  const queueB = tool('queue', 'Ajouter à la file d’attente', 'Ajouté à la file', [I.queue, I.check]);
  const galaxyB = tool('galaxy', 'Placer sur la galaxie', '', [I.galaxy]);
  const micB = tool('mic', 'Préciser à voix haute', 'Je t’écoute…', [I.mic], true);
  mainRow.append(info, stage, tools);

  const foot = el('footer', 'trc-foot');
  const alts = el('div', 'trc-alts');
  const next = el('button', 'trc-next', 'Pas ça '); next.type = 'button'; next.append(svg(I.retry));
  foot.append(alts, next);
  box.append(tint, head, mainRow, foot);
  ov.append(backdrop, box);
  document.body.append(ov);

  // ---------------- contenu
  function paint() {
    h2.textContent = main.title; artist.textContent = main.artist?.name || '';
    ov.setAttribute('aria-label', `Son trouvé : ${main.title}, ${main.artist?.name || ''}`);
    const src = coverOf(main, 500);
    coverImg.classList.toggle('is-empty', !src); if (src) coverImg.src = src; else coverImg.removeAttribute('src');
    tint.style.backgroundImage = src ? `url("${src}")` : 'none';
    const s = score(main);
    scoreP.hidden = s == null; if (s != null) { scoreB.textContent = scoreWords(s); scoreP.title = `${s} % de ressemblance avec ton air`; }
    fill.style.width = '0%'; dur = 0;
    likeB.classList.toggle('is-on', !!dzRef?.isLiked?.(main));
    queueB.classList.remove('is-on');
    galaxyB.disabled = false;
    // Les prétendants 2 et 3, avec leur pochette : un clic les met à la place du premier.
    const others = cands.filter((t) => !sameId(t, main)).slice(0, 2);
    alts.replaceChildren(...(others.length ? [el('span', '', 'Ou peut-être'), ...others.map((t) => {
      const c = el('button', 'trc-chip'); c.type = 'button'; c.setAttribute('aria-label', `Plutôt ${t.title}, ${t.artist?.name || ''}`);
      const im = el('img'); im.alt = ''; const src2 = coverOf(t, 120); if (src2) im.src = src2; else im.classList.add('is-empty');
      im.addEventListener('error', () => { im.removeAttribute('src'); im.classList.add('is-empty'); });
      const tx = el('span', 'trc-chip__text'); tx.append(el('b', '', t.title), el('small', '', t.artist?.name || ''));
      c.append(im, tx);
      c.addEventListener('click', () => choose(t));
      return c;
    })] : []));
  }
  // fade (ms) : la musique monte en fondu à partir du moment où elle part vraiment (événement play du lecteur).
  // Le fondu passe par dz.audio.volume (recopié sur le SDK) et s'arrête net si quelqu'un d'autre change le volume
  // entre-temps (une voix qui baisse la musique, la coupure du son) : on ne se bat jamais avec un autre lot.
  function startMusic(fade = 0) {
    if (options.play === false || !dzRef) return;
    if (sameId(dzRef.current?.(), main) && dzRef.isPlaying?.()) return; // déjà en train de jouer ce titre
    const a = dzRef.audio;
    if (fade && a && !a.muted && a.volume > 0.01) {
      const goal = a.volume, t = main;
      let last = 0, started = false, off = null;
      a.volume = 0;
      const begin = () => {
        if (started) return; started = true; off?.();
        const t0 = performance.now();
        const step = (now) => {
          if (Math.abs(a.volume - last) > 0.003) return;
          const k = Math.min(1, (now - t0) / fade);
          last = goal * k * k; a.volume = last;
          if (k < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      };
      off = dzRef.on('play', (tr) => { if (sameId(tr, t)) begin(); });
      setTimeout(() => { if (!started) { started = true; off?.(); if (Math.abs(a.volume - last) <= 0.003) a.volume = goal; } }, 4000);
    }
    try { const r = dzRef.play(main); r?.catch?.(() => {}); } catch { /* la fiche reste */ }
  }

  // Un autre candidat : la fiche se met à jour sur place (texte et pochette changent en fondu), il joue.
  async function choose(trackOrIndex) {
    if (busy || closed) return;
    const t = typeof trackOrIndex === 'number' ? cands[trackOrIndex] : cands.find((c) => sameId(c, trackOrIndex)) || P.normalizeTrack(trackOrIndex);
    if (!t || sameId(t, main)) return;
    if (!cands.some((c) => sameId(c, t))) cands.push(t);
    main = t;
    if (!reduced()) {
      const out = [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px)' }];
      await Promise.all([info.animate(out, { duration: 140, easing: 'ease-in', fill: 'forwards' }).finished, coverImg.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.94)' }], { duration: 140, easing: 'ease-in', fill: 'forwards' }).finished]).catch(() => {});
    }
    paint();
    startMusic();
    options.onChoose?.(main);
    if (!reduced()) {
      info.getAnimations().forEach((a) => a.cancel()); coverImg.getAnimations().forEach((a) => a.cancel());
      info.animate([{ opacity: 0, transform: 'translateY(.4em) scaleY(1.12)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.9,.3,1)' });
      coverImg.animate([{ opacity: 0, transform: 'scale(.92)' }, { opacity: 1, transform: 'scale(1.03)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.9,.3,1)' });
    }
  }
  function update(tracks, newOpts = {}) {
    const list = (Array.isArray(tracks) ? tracks : [tracks]).map(P.normalizeTrack).filter(Boolean);
    if (!list.length || closed) return;
    options = { ...options, ...newOpts };
    kickerText.textContent = options.kicker;
    cands = list;
    if (sameId(list[0], main)) { main = list[0]; paint(); return; }
    main = { id: null }; // force le changement
    choose(list[0]);
  }

  // ---------------- actions
  const press = (b) => { if (!reduced()) b.animate([{ transform: 'scale(1)' }, { transform: 'scale(.82)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.3,.7,.4,1.4)' }); };
  function flash(b, text) {
    b.dataset.tip = text; b.classList.add('show-done');
    clearTimeout(b._t); b._t = setTimeout(() => { b.classList.remove('show-done'); delete b.dataset.tip; }, 1600);
  }
  likeB.addEventListener('click', () => {
    if (busy) return; press(likeB);
    const on = !likeB.classList.contains('is-on');
    likeB.classList.toggle('is-on', on);
    try { if (!!dzRef.isLiked(main) !== on) dzRef.like(main, on); } catch { /* sans coups de cœur */ }
    if (on && !reduced()) for (let k = 0; k < 6; k++) { const d = el('i', 'trc-spark'); d.style.setProperty('--a', `${k * 60}deg`); likeB.append(d); setTimeout(() => d.remove(), 600); }
    flash(likeB, on ? likeB.dataset.done : 'Retiré de tes coups de cœur');
  });
  queueB.addEventListener('click', () => {
    if (busy) return; press(queueB);
    if (queueB.classList.contains('is-on')) return flash(queueB, 'Déjà dans la file');
    queueB.classList.add('is-on');
    try { dzRef.addToQueue(main); } catch { /* idem */ }
    queued(main, coverImg);
    flash(queueB, queueB.dataset.done);
  });
  micB.addEventListener('click', async () => {
    if (busy) return; press(micB);
    if (micB.classList.contains('is-listening')) { micB.classList.remove('is-listening'); return flash(micB, 'Micro coupé'); }
    micB.classList.add('is-listening'); flash(micB, micB.dataset.done);
    if (options.onRefine) {
      try { await options.onRefine(main, cands.slice()); } catch (e) { console.warn('[dz.agent] refine', e); }
      micB.classList.remove('is-listening');
    } else {
      // Sans lot branché : la précision de la démo (« plutôt funk »).
      setTimeout(() => { if (micB.classList.contains('is-listening')) { micB.classList.remove('is-listening'); flash(micB, '« plutôt funk » : je cherche'); } }, 3200);
    }
  });
  galaxyB.addEventListener('click', () => { if (!busy) { press(galaxyB); galaxyB.classList.add('is-on'); toGalaxy(); } });
  // « Pas ça » : le titre écarté quitte la liste et le candidat suivant prend sa place (il joue). Quand il n'en reste
  // plus, la fiche se ferme ; onReject(titre, { left }) dit combien il en reste.
  next.addEventListener('click', () => {
    if (busy) return;
    const rejected = main, rest = cands.filter((t) => !sameId(t, rejected));
    options.onReject?.(rejected, { left: rest.length });
    if (rest.length) { press(next); cands = rest; choose(rest[0]); return; }
    try { dzRef.pause(); } catch { /* déjà en pause */ }
    hide('reject');
  });
  x.addEventListener('click', () => hide('close'));
  backdrop.addEventListener('click', () => { if (!busy) hide('close'); });
  const onKey = (e) => { if (e.key === 'Escape' && !busy) hide('close'); };
  document.addEventListener('keydown', onKey);

  // ---------------- la musique : progression (position du socle, SDK ou extrait) et beat (meter.js)
  // La durée vient de l'événement time du lecteur (30 s pour un extrait, le morceau entier par le SDK).
  let dur = 0;
  const offTime = dzRef?.on ? dzRef.on('time', ({ duration, track }) => { if (sameId(track, main) && duration > 0 && isFinite(duration)) dur = duration; }) : null;
  const bars = [...beatL.children].reverse().concat([...beatR.children]); // graves contre la pochette, des deux côtés
  const loop = (now) => {
    if (closed) return;
    const playing = sameId(dzRef?.current?.(), main) && dzRef?.isPlaying?.();
    const b = bands(8, now);
    if (sameId(dzRef?.current?.(), main) && dur && dzRef.position) fill.style.width = `${Math.min(100, dzRef.position() / 10 / dur).toFixed(1)}%`;
    bars.forEach((it, k) => { const v = playing ? b[k % 8] : 0.12 + 0.06 * Math.sin(now / 400 + k); it.style.setProperty('--h', v.toFixed(3)); });
    raf = requestAnimationFrame(loop);
  };

  // ---------------- apparition, fermeture
  function finish(reason) {
    if (closed) return; closed = true;
    cancelAnimationFrame(raf); offTime?.(); document.removeEventListener('keydown', onKey);
    if (card === api) card = null;
    options.onClose?.(reason);
    resolveDone(reason);
  }
  function hide(reason) {
    if (closed) return;
    document.querySelectorAll('.trc-seed').forEach((n) => n.remove());
    ov.classList.remove('is-in');
    finish(reason);
    setTimeout(() => ov.remove(), reduced() ? 0 : 500);
  }

  // « Placer sur la galaxie » : passation à la carte (lot carte-arrivee), sans animation de vol ici.
  async function toGalaxy() {
    busy = true;
    const track = main, cover = coverImg.currentSrc || coverImg.src;
    const a = coverImg.getBoundingClientRect();
    box.classList.add('is-folding'); ov.classList.add('is-leaving');
    const clone = coverImg.cloneNode(); clone.className = 'trg-disc';
    Object.assign(clone.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`, borderRadius: '8px' });
    await wait(reduced() ? 0 : 260);
    document.body.append(clone); coverImg.style.visibility = 'hidden';
    box.remove();
    if (!location.hash.startsWith('#/galaxie')) dzRef.navigate('#/galaxie');
    const map = await waitMap();
    const from = { x: a.left, y: a.top, width: a.width, height: a.height };
    window.dispatchEvent(new CustomEvent('dz:agent-found', { detail: { track, cover, from, handoff: clone } }));
    ov.classList.add('is-gone');
    setTimeout(() => {
      if (clone.dataset.taken) return; // la carte s'en occupe
      if (reduced()) return clone.remove();
      clone.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.6)' }], { duration: 500, fill: 'forwards' }).finished.then(() => clone.remove(), () => clone.remove());
    }, 300);
    setTimeout(() => { ov.remove(); }, 900);
    finish('galaxy');
    if (map && track.artist?.id) { try { await map.ready; await map.flyTo(Number(track.artist.id), { duration: 1600 }); } catch { /* carte occupée */ } }
  }

  const api = { update, choose, close: () => hide('close'), element: ov, done, get track() { return main; }, get candidates() { return cands.slice(); } };

  paint();
  raf = requestAnimationFrame(loop);
  if (reduced()) {
    // Version courte : la fiche apparaît en fondu, sans mouvement.
    ov.classList.add('is-in');
    ov.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    startMusic();
  } else intro();
  options.onChoose?.(main);
  return api;

  // ---------------- l'apparition : un carré lumineux devient la pochette, puis la fiche se déplie autour d'elle
  // Repères (ms, à partir de l'appel) : le carré voyage ou éclot (0 → S), la vraie pochette se révèle dedans (S - 60),
  // la musique monte en fondu (S + 80), la carte se déplie (U = S + 60) : titre depuis la gauche, actions depuis la
  // droite, beats qui naissent contre la pochette, en-tête et pied, et la couleur de la pochette déborde en dernier.
  function intro() {
    busy = true;
    // Ce qui jouait avant s'arrête : le titre trouvé montera en fondu une fois la pochette révélée.
    if (options.play !== false && dzRef?.isPlaying?.() && !sameId(dzRef.current?.(), main)) dzRef.pause();
    ov.classList.add('is-intro'); void ov.offsetWidth; // voile à 0 d'abord, pour que son fondu ait lieu
    ov.classList.add('is-in'); // .tr posée tout de suite à sa place : les mouvements sont ci-dessous
    const a = coverImg.getBoundingClientRect(), bx = box.getBoundingClientRect();
    const from = options.intro?.from;
    const EASE = 'cubic-bezier(.2,.9,.3,1)', MOVE = 'cubic-bezier(.55,0,.2,1)';
    const seed = el('div', 'trc-seed');
    const glow = el('img'); glow.src = '/brand/logo-coeur-blanc.png'; glow.alt = '';
    seed.append(glow);
    Object.assign(seed.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
    document.body.append(seed);
    let S;
    if (from && from.width) {
      S = 460;
      seed.style.transformOrigin = '0 0';
      const t0 = `translate(${from.left - a.left}px, ${from.top - a.top}px) scale(${from.width / a.width}, ${from.height / a.height})`;
      seed.animate([{ transform: t0, borderRadius: '4px' }, { transform: 'none', borderRadius: '8px' }], { duration: S, easing: MOVE, fill: 'both' });
      // les ovales serrés de la vague prennent feu : le carré plein apparaît par-dessus
      seed.animate([{ filter: 'brightness(1.5) saturate(.7)' }, { filter: 'none' }], { duration: 260, easing: 'ease-out' });
    } else {
      S = 400;
      seed.animate([{ transform: 'scale(.18)', opacity: 0, borderRadius: '50%' }, { transform: 'scale(1.05)', opacity: 1, borderRadius: '10px', offset: 0.75 }, { transform: 'none', opacity: 1, borderRadius: '8px' }], { duration: S, easing: EASE, fill: 'both' });
    }
    // Le carré s'efface pendant que la pochette se révèle en son centre, dans un éclat qui retombe.
    seed.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, delay: S, easing: 'ease-in', fill: 'forwards', composite: 'replace' })
      .finished.then(() => seed.remove(), () => seed.remove());
    coverImg.animate([{ clipPath: 'circle(0% at 50% 50%)', filter: 'brightness(2.2) saturate(.4)' }, { clipPath: 'circle(72% at 50% 50%)', filter: 'none' }], { duration: 380, delay: S - 60, easing: EASE, fill: 'backwards' });
    setTimeout(() => { if (!closed) startMusic(900); }, S + 80);
    const U = S + 60;
    // La carte se déplie depuis le rectangle de la pochette jusqu'à sa taille (ombre comprise, d'où l'encart négatif).
    const r = { t: a.top - bx.top, l: a.left - bx.left, b: bx.bottom - a.bottom, rt: bx.right - a.right };
    box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1, delay: S - 60, fill: 'backwards' }); // rien avant que la pochette se révèle
    box.animate([{ clipPath: `inset(${r.t}px ${r.rt}px ${r.b}px ${r.l}px round 8px)` }, { clipPath: 'inset(-120px round 22px)' }], { duration: 520, delay: U, easing: EASE, fill: 'backwards' });
    const enter = (node, from, delay, dur = 420) => node.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }], { duration: dur, delay, easing: EASE, fill: 'backwards' });
    enter(info, 'translateX(-56px)', U + 100, 480);
    [...tools.children].forEach((b, i) => enter(b, 'translateX(32px) scale(.8)', U + 140 + i * 60, 380));
    [beatL, beatR].forEach((side) => [...side.children].forEach((bar, i) => {
      const k = side === beatL ? side.children.length - 1 - i : i; // les barres naissent contre la pochette puis vers l'extérieur
      bar.animate([{ opacity: 0, transform: 'scaleY(0)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: U + 120 + k * 50, easing: EASE, fill: 'backwards' });
    }));
    enter(head, 'translateY(-10px)', U + 220, 360);
    enter(foot, 'translateY(12px)', U + 280, 380);
    tint.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 0.75, transform: 'none' }], { duration: 560, delay: U + 340, easing: 'ease-out', fill: 'backwards' });
    setTimeout(() => { busy = false; }, U + 400); // les actions répondent dès que la carte est lisible
    setTimeout(() => { ov.classList.remove('is-intro'); }, U + 900);
  }
}

// La carte du lot carte : window.map (avec flyTo) une fois #/galaxie monté. On n'attend pas si la page dit déjà
// que son module manque (#lot-root .lot-empty), ni plus de 2 s.
async function waitMap() {
  for (let i = 0; i < 20; i++) {
    if (location.hash.startsWith('#/galaxie') && typeof window.map?.flyTo === 'function') return window.map;
    if (document.querySelector('#lot-root .lot-empty')) return null;
    await wait(100);
  }
  return null;
}

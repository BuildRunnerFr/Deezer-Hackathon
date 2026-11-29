// Étape 1 de la démo : on fredonne, l'agent retrouve le son et le lance tout seul. Pas de gros bouton micro ni de radar :
// l'agent parle dans sa bulle, l'air se dessine en fil sur la galaxie (fil.js), les candidats arrivent en cartes.
//
//   button.onclick = () => startHum({ mount });   // appeler DANS le clic : ce geste débloque la voix et la lecture
//
// Options :
//   mount      élément qui reçoit la bulle et le panneau (positionné, en général la zone de la carte) ;
//   say(text)  voix de l'agent, si on veut la forcer. Sinon window.voice.say (lot voix), sinon POST /api/voice/say.
//              La bulle affiche toujours le texte, et on attend la fin de la phrase avant d'ouvrir le micro ;
//   onFound(c) appelé à chaque titre lancé ;
//   panel      élément où poser les cartes (par défaut un panneau à droite dans mount) ;
//   demo       false | true | 'miss' : réponse enregistrée (demo-response.json) ; 'miss' force d'abord un échec ;
//   reserveRight  largeur laissée libre à droite par le fil (le panneau) ;
//   dz         l'API de la réplique Deezer (window.dz) : lecteur du bas, images relayées, page galaxie ;
//   filHost    élément sous lequel dessiner le fil (défaut : #map, sinon toute la page).
// Dès que `found` : la voix annonce le titre, puis le son part sans clic. « Pas ça » coupe et repasse aux autres candidats.
// Résout au premier titre lancé avec { trackId, title, artist, artistId?, cover?, preview?, confidence, source, kind, transcript?, demo }.
// À chaque titre lancé : dz.play(track) dans la réplique, sinon window.player?.play(trackId), sinon l'extrait ;, window.map?.flyTo(artistId), CustomEvent 'fredonner:found'.
import { mountBeat, levelsFake, levelsFromStream } from '/brand/kit/beat.js';
import { startRecorder } from './recorder.js';
import { createFil } from './fil.js';
import { normalizeResponse, contourBars, verdict, foundPhrase, formatPosition, takeProgress, ASK_CHOICE } from './audio.js';
import { createSpeaker, speakText, playCandidate, DEMO_TRACK, fullPlayerStatus, pauseFull, socleTrack } from './lecture.js';

const ASK_HUM = 'Fredonne-moi ce que tu as en tête.';
const ASK_HELP = 'Je n\'ai pas trouvé. Tu te souviens de l\'artiste, d\'un mot des paroles, ou d\'un passage que tu peux chanter avec les mots ?';
const HELP_CHIPS = ['C\'est de…', 'Ça dit…', 'Le titre ressemble à…'];
const HUM_MIN_MS = 8000, SPEECH_MIN_MS = 4000;
const ASK_PRECISE = 'Vas-y : dis-moi un style, une époque, une voix.';
const HEART = '/brand/logo-coeur-violet.png';
const here = (f) => new URL(f, import.meta.url).href;

export function startHum({ mount = document.body, say, onFound, panel, endpoint = '/api/hum', demo = false, reserveRight,
  dz = null, filHost, demoUrl = here('./demo-response.json') } = {}) {
  const speaker = createSpeaker(); // synchrone, dans le geste de l'utilisateur
  if (dz?.data?.img) imageProxy = (u) => dz.data.img(u); // la réplique Deezer relaie les images (/socle/img)
  const ui = mountUi(mount, panel, dz);
  const fil = createFil({ host: filHost, reserveRight: reserveRight ?? (panel ? 0 : 460) });
  let usedDemo = false, refined = false, silentRetry = 0, playing = null, firstResolve, currentRec = null, playToken = 0, askText = ASK_HELP;
  const first = new Promise((r) => { firstResolve = r; });

  const speak = async (text, opts = {}) => {
    ui.say(text);
    await speakText(text, speaker, { say, dz, onLevels: (lv) => ui.speaking(lv), ...opts });
    ui.speaking(null);
  };

  // Toute lecture en pause (pas seulement baissée) : sinon le micro capte la musique.
  function hushAll() {
    try { dz?.pause?.(); } catch {}
    try { if (!speaker.audio.paused) speaker.audio.pause(); } catch {}
    try { window.player?.pause?.(); } catch {}
    pauseFull();
  }

  async function capture(hint, { listen = false, retry = true } = {}) {
    const minMs = listen ? SPEECH_MIN_MS : HUM_MIN_MS; // un air demande au moins 8 s ; une réponse parlée, 4 s
    hushAll();
    fil.clear();
    ui.hint(hint, { stop: true });
    const tick = (t) => ui.time(t, minMs);
    let rec;
    try {
      if (demo || !navigator.mediaDevices?.getUserMedia) throw new Error('pas de micro');
      rec = await startRecorder({ minMs, onFrame: (f) => { fil.push(f); tick(f.t); } });
    } catch (e) {
      if (!demo) { // micro refusé ou absent : on le dit, sans jouer un air enregistré qui passerait pour un vrai essai
        console.warn('micro', e);
        ui.hint(null);
        ui.say('Je n\'ai pas accès au micro. Autorise-le, puis réessaie.');
        await ui.retry();
        return capture(hint, { listen, retry });
      }
      usedDemo = true; // mode démo : on rejoue un air enregistré pour garder la scène
      rec = simulateHum((f) => { fil.push(f); tick(f.t); });
    }
    currentRec = rec;
    ui.onStop(() => rec.stop());
    // si le lecteur du bas enchaîne tout seul (fin d'un extrait) pendant que le micro est ouvert, on le remet en pause
    const offPlay = dz?.on ? dz.on('play', () => { try { dz.pause(); } catch {} }) : null;
    if (listen && rec.stream) { try { ui.speaking(levelsFromStream(rec.stream)); } catch {} } // « Je t'écoute » : le beat suit ta voix
    const out = await rec.done;
    try { offPlay?.(); } catch {}
    ui.speaking(null);
    ui.hint(null);
    if (retry && !out.voiced && !out.simulated && silentRetry++ < 1) { // rien entendu : on redemande une fois, sans rien envoyer
      await speak('Je n\'ai rien entendu. Encore une fois ?');
      return capture(hint, { listen });
    }
    return out;
  }

  async function recorded(candidates) { // mode démo (?demo) seulement : la réponse enregistrée
    usedDemo = true;
    const res = normalizeResponse(await fetch(demoUrl).then((r) => r.json()));
    if (demo === 'miss' && !candidates) res.found = false;
    return res;
  }

  async function send(url, take, candidates) {
    const fd = new FormData();
    fd.append('audio', take.blob, 'fredonnement.wav');
    if (candidates) fd.append('candidates', JSON.stringify(candidates));
    const headers = {};
    const csrf = await fetch('/api/session', { credentials: 'same-origin' }).then((r) => r.json()).then((s) => s.csrf).catch(() => '');
    if (csrf) headers['X-CSRF-Token'] = csrf;
    const r = await fetch(url, { method: 'POST', body: fd, headers, credentials: 'same-origin' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return normalizeResponse(await r.json());
  }

  // Serveur injoignable (redémarrage, réseau) : la prise est gardée et un bouton « Réessayer » la renvoie. La réponse
  // enregistrée ne remplace jamais un vrai essai : elle passerait pour un résultat.
  async function ask(url, take, candidates) {
    for (;;) {
      fil.search(); ui.thinking(true);
      try {
        return demo ? await recorded(candidates) : await send(url, take, candidates);
      } catch (e) {
        console.warn('fredonnement', e);
        ui.thinking(false);
        ui.say('Je n\'arrive pas à joindre le serveur. Ton air est gardé.');
        await ui.retry();
      } finally { ui.thinking(false); }
    }
  }

  function stopPlaying() { playToken++; playing?.ctl.stop(); playing = null; hushAll(); ui.nowPlaying(null); }

  async function launch(c, res) {
    // La fiche « son trouvé » du socle joue déjà ce titre (dz.agent.found) : on ne coupe pas la musique, sinon le
    // titre repartirait de zéro et le fondu d'entrée serait perdu ; playCandidate reprend alors la lecture en cours.
    const keep = dz?.isPlaying?.() && String(dz.current?.()?.id) === String(c.trackId);
    if (keep) playToken++; else stopPlaying();
    const token = ++playToken;
    ui.nowPlaying(c, { loading: true });
    const ctl = await playCandidate(c, speaker, { dz });
    if (token !== playToken) { ctl.stop(); return; } // « Pas ça » ou « Préciser » pendant le chargement : on ne relance pas
    playing = { c, ctl };
    ui.nowPlaying(c, { ctl });
    const detail = { ...c, kind: res.kind, transcript: res.transcript, demo: usedDemo, playback: ctl.source };
    try { if (c.artistId) window.map?.flyTo?.(c.artistId); } catch (e) { console.error(e); }
    window.dispatchEvent(new CustomEvent('fredonner:found', { detail }));
    try { onFound?.(detail); } catch (e) { console.error(e); }
    fil.fade();
    firstResolve(detail);
  }

  // Fiche « son trouvé » du socle (dz.agent.found), alimentée avec les candidats et leur score (track.confidence).
  // Seulement une liste de 2 ou 3 : un titre seul y déclencherait sa propre lecture et le départ vers la galaxie.
  // Un choix fait dans cette fiche est repris ici comme un clic sur la carte.
  let agentSeq = 0;
  async function syncAgent(pool, found = true) {
    if (typeof dz?.agent?.found !== 'function' || pool.length < 2) return;
    const seq = ++agentSeq;
    const tracks = await Promise.all(pool.slice(0, 3).map(async (c) => ({ ...(await socleTrack(c, dz)), confidence: c.confidence, _hum: c })));
    if (seq !== agentSeq) return;
    try {
      const card = await dz.agent.found(tracks);
      if (!card || seq !== agentSeq) return;
      ui.covered(true); // la fiche du socle a pris la main : le panneau de la page ne montre pas un second résultat
      if (!found) card.update?.(tracks, { kicker: 'Peut-être l\'un de ceux-là ?' });
      card.done?.then((why) => { if (why === 'close' && seq === agentSeq) ui.covered(false); }); // fiche fermée : les cartes reviennent
    } catch (e) { console.warn('dz.agent.found', e); }
  }
  const offAgent = dz?.agent?.on ? dz.agent.on('choose', (t) => { if (t?._hum) ui.pick(t._hum); }) : null;

  ui.onInterrupt(() => stopPlaying()); // « Pas ça » / « Préciser » : la musique s'arrête tout de suite, même en plein chargement

  // Rien de sûr : les pistes s'affichent comme des « peut-être », la voix demande laquelle, puis le micro s'ouvre.
  // Un clic sur une carte coupe l'écoute et lance le titre ; une réponse chantée ou parlée repart en recherche.
  async function offerChoice(pool, res, bars) {
    ui.cards(pool, { label: 'Peut-être…', bars, mode: 'choose' });
    const clicked = ui.next(); // posé avant la phrase : un clic pendant qu'elle est dite est pris aussi
    let action = null;
    clicked.then((a) => { action = a; currentRec?.stop(); speaker.audio.pause(); });
    await speak(ASK_CHOICE);
    if (action) return { action };
    const answer = await capture('Je t\'écoute (ou clique sur un titre)', { listen: true, retry: false });
    if (action) return { action };
    if (answer.voiced || answer.simulated) return { answer };
    return { action: await clicked }; // silence : les cartes restent, on attend le clic
  }

  async function run() {
    await speak(ASK_HUM);
    let take = await capture('Je t\'écoute');
    let res = await ask(endpoint, take);
    let pool = res.candidates;
    let waiting = null; // une action déjà faite sur les cartes « peut-être », à traiter par la boucle d'attente
    for (;;) {
      if (!res.found && !refined && pool.length) {
        refined = true;
        stopPlaying();
        const bars = contourBars(fil.frames.length ? fil.frames : take.frames, 14);
        const choice = await offerChoice(pool, res, bars);
        if (choice.answer) {
          res = await ask(`${endpoint}/refine`, choice.answer, res.candidates);
          pool = res.candidates;
          continue;
        }
        waiting = choice.action;
      } else if (!res.found && !refined) {
        refined = true;
        stopPlaying(); ui.clearCards();
        ui.chips(askText === ASK_HELP ? HELP_CHIPS : null); // exemples de réponse, visibles avant et pendant l'écoute
        await speak(askText); // le micro ne s'ouvre qu'après la fin de la phrase
        askText = ASK_HELP;
        const help = await capture('Je t\'écoute', { listen: true });
        ui.chips(null);
        res = await ask(`${endpoint}/refine`, help, res.candidates);
        pool = res.candidates;
        continue;
      }
      if (!pool.length) {
        stopPlaying(); ui.clearCards();
        await speak('Toujours rien. On recommence depuis le début ?');
        refined = false;
        take = await capture('Je t\'écoute');
        res = await ask(endpoint, take);
        pool = res.candidates;
        continue;
      }
      const bars = contourBars(fil.frames.length ? fil.frames : take.frames, 14);
      if (waiting) {
        // les cartes « peut-être » sont déjà à l'écran
      } else if (res.found) {
        // trouvé : la carte s'ouvre, la voix annonce le titre, puis le son part tout seul
        const top = pool[0];
        fil.fade();
        ui.cards(pool, { label: refined ? 'Avec ta précision' : 'Trouvé', bars, mode: 'auto' });
        syncAgent(pool);
        await speak(foundPhrase(top), { fallbackFile: top.trackId === DEMO_TRACK ? here('./demo-voix.wav') : undefined });
        await launch(top, res);
      } else {
        ui.cards(pool, { label: 'Peut-être…', bars, mode: 'choose' });
        syncAgent(pool, false);
        await speak(ASK_CHOICE);
      }
      // la suite dépend de l'utilisateur : un autre candidat, ou « Pas ça »
      for (;;) {
        const action = waiting || await ui.next();
        waiting = null;
        if (action.type === 'pick') { await launch(action.candidate, res); continue; }
        if (action.type === 'refine') { // « Préciser » : on parle sans rejeter les candidats
          stopPlaying();
          res = { ...res, found: false, candidates: action.all };
          refined = false; askText = ASK_PRECISE;
          break;
        }
        // « Pas ça » : on coupe, on écarte ce candidat, on propose les autres
        const rejected = action.candidate;
        stopPlaying();
        if (!pool.includes(rejected)) continue; // double clic sur une carte déjà écartée
        pool = pool.filter((c) => c !== rejected);
        if (pool.length) {
          res = { ...res, found: false };
          ui.cards(pool, { label: 'Les autres pistes', bars, mode: 'choose' });
          // sans attendre la fin de la phrase : un nouveau clic reste pris tout de suite (la phrase suivante coupe celle-ci)
          speak(pool.length > 1 ? 'D\'accord. Un de ceux-là ?' : `D'accord. Alors ${pool[0].title} ?`);
          continue;
        }
        res = { ...res, found: false, candidates: action.all };
        break;
      }
      if (!refined) { pool = res.candidates; continue; }
      pool = [];
    }
  }

  run().catch((e) => { console.error(e); fil.destroy(); });
  // démontage (changement de page dans la réplique) : on coupe le micro, la voix et le fil ; le lecteur du bas continue
  first.cancel = () => { try { offAgent?.(); } catch {} try { currentRec?.stop(); } catch {} speaker.audio.pause(); fil.destroy(); if (playing?.ctl.source !== 'socle') playing?.ctl.stop(); };
  return first;
}

// ——— Interface : bulle de l'agent, consigne discrète, cartes des candidats (variante A) ———

function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15l13-7.5z"/></svg>';

function mountUi(mount, panelHost, dz) {
  let fullStatus = null;
  fullPlayerStatus().then((st) => { fullStatus = st; syncSource(); });
  mount.querySelector(':scope > .hum')?.remove();
  const root = el('div', 'hum');
  const agent = el('div', 'hum-agent');
  const bubble = el('div', 'dz-reply hum-bulle');
  const heart = el('img'); heart.src = HEART; heart.alt = '';
  const text = el('p', 'hum-bulle__texte');
  const think = el('span', 'hum-bulle__beat'); think.hidden = true;
  bubble.append(heart, text, think);
  bubble.setAttribute('role', 'status'); bubble.setAttribute('aria-live', 'polite');
  const hint = el('div', 'hum-consigne'); hint.hidden = true;
  const hintText = el('span', 'dz-caption hum-consigne__texte'), hintTime = el('span', 'dz-caption hum-consigne__temps');
  const bar = el('span', 'hum-progression'); bar.setAttribute('aria-hidden', 'true'); const barFill = el('i'); bar.append(barFill);
  const stopBtn = el('button', 'hum-lien', 'J\'ai fini'); stopBtn.type = 'button';
  hint.append(hintText, bar, hintTime, stopBtn);
  const chipRow = el('div', 'hum-puces'); chipRow.hidden = true;
  const retryBtn = el('button', 'dz-btn hum-reessayer', 'Réessayer'); retryBtn.type = 'button'; retryBtn.hidden = true;
  agent.append(bubble, chipRow, hint, retryBtn);
  const aside = el('aside', panelHost ? 'hum-panneau hum-panneau--dans' : 'hum-panneau'); aside.hidden = true;
  aside.setAttribute('aria-label', 'Sons proposés');
  root.append(agent);
  (panelHost || root).append(aside);
  mount.append(root);
  let hiddenBySocle = false;
  let thinkBeat, onStop = () => {}, waiter = null, queued = [], order = [], current = null, view = {};
  stopBtn.addEventListener('click', () => onStop());
  let onInterrupt = () => {};
  const emit = (a) => { if (a.type !== 'pick') onInterrupt(a); if (waiter) { const w = waiter; waiter = null; w(a); } else queued.push(a); };
  const bubbleBeat = () => (thinkBeat ??= mountBeat(think, { bars: 4 }));

  function render() {
    const { label, bars, mode } = view;
    aside.replaceChildren();
    aside.hidden = hiddenBySocle;
    const [top, ...rest] = order;
    aside.append(el('p', 'dz-eyebrow hum-panneau__label', label));
    const big = el('article', 'hum-carte hum-carte--top dz-enter-up');
    const cover = el('img', 'dz-cover hum-carte__pochette'); cover.alt = ''; loadCover(cover, top.cover);
    const name = el('div', 'hum-carte__texte');
    name.append(el('b', 'hum-carte__titre', top.title), el('small', 'hum-carte__artiste', top.artist));
    const row = el('div', 'hum-carte__accord');
    const air = el('span', 'hum-air'); air.setAttribute('aria-hidden', 'true');
    for (const v of bars) { const i = el('i'); i.style.setProperty('--h', String(v)); if (!v) i.className = 'off'; air.append(i); }
    row.append(air, el('span', 'hum-verdict', verdict(top.confidence)));
    // le module « en lecture » : bouton rond violet avec le beat, comme le lecteur Deezer
    const now = el('div', 'dz-module hum-lecture');
    const play = el('button', 'dz-play hum-lecture__bouton'); play.type = 'button';
    const playBeat = el('span'); play.append(playBeat);
    const nowText = el('div', 'dz-module__text');
    const nowTitle = el('span', 'dz-module__title', mode === 'auto' ? 'Ça arrive…' : 'Écouter'), nowSub = el('span', 'dz-module__artist', mode === 'auto' ? 'La musique part juste après' : top.title);
    nowText.append(nowTitle, nowSub);
    now.append(play, nowText);
    const src = el('div', 'hum-source'); // « Morceau complet » ou « Extrait 30 s », et la connexion à Deezer si besoin
    big.append(cover, name, row, now);
    // action principale de la carte : aller voir l'artiste sur la galaxie (la musique continue)
    if ((dz?.navigate || window.map?.flyTo) && top.artistId) {
      const go = el('button', 'dz-btn hum-galaxie', 'Voir sur la galaxie'); go.type = 'button';
      go.addEventListener('click', () => flyToOnGalaxy(dz, top.artistId));
      big.append(go);
    }
    big.append(src); // mention discrète sous l'action : source de la lecture, connexion si besoin
    view.player = { play, playBeat, nowTitle, nowSub, top, beat: null, src };
    play.addEventListener('click', () => {
      if (current?.c === top && current.ctl) { current.ctl.toggle(); syncPlay(); } else emit({ type: 'pick', candidate: top });
    });
    if (current?.c !== top || !current.ctl) play.innerHTML = PLAY;
    const others = el('div', 'hum-autres');
    for (const c of rest) {
      const b = el('button', 'hum-carte hum-carte--petite dz-enter-up'); b.type = 'button';
      b.setAttribute('aria-label', `Plutôt ${c.title}, de ${c.artist}`);
      const im = el('img', 'dz-cover'); im.alt = ''; loadCover(im, c.cover);
      const tx = el('span', 'hum-carte__texte'); tx.append(el('b', '', c.title), el('small', '', c.artist));
      b.append(im, tx);
      b.addEventListener('click', () => { order = [c, ...order.filter((x) => x !== c)]; render(); emit({ type: 'pick', candidate: c }); });
      others.append(b);
    }
    const foot = el('div', 'hum-pied');
    const legend = el('span', 'dz-caption hum-legende'); legend.append(el('i'), document.createTextNode('ton air'));
    const actions = el('div', 'hum-actions');
    const no = el('button', 'hum-lien', 'Pas ça'); no.type = 'button';
    no.addEventListener('click', () => emit({ type: 'reject', candidate: order[0], all: order.slice() }));
    const precise = el('button', 'dz-btn dz-btn--ghost hum-preciser', 'Préciser'); precise.type = 'button';
    precise.addEventListener('click', () => emit({ type: 'refine', all: order.slice() }));
    actions.append(precise, no);
    foot.append(legend, actions);
    aside.append(big);
    if (rest.length) aside.append(el('p', 'dz-eyebrow hum-panneau__label hum-panneau__label--autres', 'Ou peut-être'), others);
    aside.append(foot);
    syncPlay();
  }

  function syncSource() {
    const p = view.player; if (!p?.src) return;
    const playingTop = current?.c === p.top && current.ctl;
    p.src.replaceChildren();
    const needLogin = fullStatus?.reason === 'login' && fullStatus.configured;
    const line = el('p', 'dz-caption hum-source__ligne');
    if (playingTop && current.ctl.source !== 'none') {
      const full = current.ctl.source === 'full' || current.ctl.source === 'player';
      line.append(full ? 'Morceau complet' : 'Extrait 30 s');
      if (current.ctl.startMs) line.append(` · depuis ${formatPosition(current.ctl.startMs)}`);
    }
    if (needLogin) {
      // texte discret, jamais un bouton : connexion OAuth par la route du kit (POST /login avec le jeton anti-CSRF)
      const form = el('form', 'hum-connexion'); form.method = 'post'; form.action = '/login';
      const csrf = el('input'); csrf.type = 'hidden'; csrf.name = 'csrf'; csrf.value = fullStatus.csrf;
      const go = el('button', 'hum-connexion__lien', 'se connecter pour le morceau complet'); go.type = 'submit';
      form.append(csrf, go);
      if (line.childNodes.length) line.append(' · ');
      line.append(form);
    }
    if (line.childNodes.length) p.src.append(line);
  }

  function syncPlay() {
    syncSource();
    const p = view.player; if (!p) return;
    p.beat?.stop(); p.beat = null;
    if (current?.c === p.top && current.ctl) {
      const paused = current.ctl.paused === true;
      p.nowTitle.textContent = current.ctl.source === 'none' ? 'Extrait indisponible' : paused ? 'En pause' : 'En lecture';
      p.nowSub.textContent = current.ctl.source === 'full' ? 'Titre complet, Deezer' : current.ctl.source === 'socle' ? '' : current.ctl.source === 'player' ? 'Titre complet' : current.ctl.source === 'preview' ? 'Extrait · 30 s' : 'Choisis un autre son';
      if (paused || current.ctl.source === 'none') { p.play.innerHTML = PLAY; p.play.setAttribute('aria-label', 'Lecture'); }
      else {
        p.play.replaceChildren(p.playBeat); p.play.setAttribute('aria-label', 'Pause');
        p.beat = mountBeat(p.playBeat, { bars: 4 }); p.beat.follow(current.ctl.levels);
      }
    } else if (current?.c === p.top && current.loading) {
      p.nowTitle.textContent = 'Ça arrive…'; p.nowSub.textContent = p.top.title;
    } else p.play.setAttribute('aria-label', `Écouter ${p.top.title}`);
  }

  return {
    say(t) { text.textContent = t; bubble.classList.remove('dz-enter-up'); void bubble.offsetWidth; bubble.classList.add('dz-enter-up'); },
    hint(t, { stop = false } = {}) { hint.hidden = !t; hintText.textContent = t || ''; hintTime.textContent = ''; barFill.style.setProperty('--p', '0'); bar.classList.remove('is-ok'); stopBtn.hidden = !stop; },
    // petite barre jusqu'à la durée minimale, et « encore 3 s… » pour inviter à continuer
    time(ms, minMs = HUM_MIN_MS) { const p = takeProgress(ms, minMs); barFill.style.setProperty('--p', String(p.ratio)); bar.classList.toggle('is-ok', p.ratio >= 1); hintTime.textContent = p.label; },
    chips(list) {
      chipRow.replaceChildren(); chipRow.hidden = !list;
      for (const label of list || []) {
        const b = el('button', 'dz-chip hum-puce', label); b.type = 'button';
        b.addEventListener('click', () => { chipRow.querySelectorAll('.hum-puce').forEach((x) => x.classList.toggle('is-on', x === b)); hintText.textContent = `Commence par « ${label} »`; });
        chipRow.append(b);
      }
    },
    onStop(fn) { onStop = fn; },
    onInterrupt(fn) { onInterrupt = fn; },
    thinking(on) { think.hidden = !on; if (on) bubbleBeat().follow(levelsFake(96)); else thinkBeat?.stop(); },
    speaking(levels) { think.hidden = !levels; if (levels) bubbleBeat().follow(levels); else thinkBeat?.stop(); },
    // Bouton « Réessayer » : résout au clic.
    retry() { retryBtn.hidden = false; return new Promise((r) => { retryBtn.onclick = () => { retryBtn.hidden = true; r(); }; }); },
    covered(on) { hiddenBySocle = on; aside.hidden = on || !aside.childNodes.length; },
    clearCards() { hiddenBySocle = false; aside.hidden = true; aside.replaceChildren(); view = {}; queued = []; },
    cards(candidates, { label, bars, mode }) { hiddenBySocle = false; order = candidates.slice(); view = { label, bars, mode }; queued = []; render(); },
    nowPlaying(c, { loading = false, ctl = null } = {}) {
      current = c ? { c, loading, ctl } : null;
      if (c && view.player && view.player.top !== c) { order = [c, ...order.filter((x) => x !== c)]; render(); return; }
      aside.classList.toggle('is-choisi', Boolean(c && ctl));
      syncPlay();
    },
    pick(c) { emit({ type: 'pick', candidate: c }); },
    next() { return queued.length ? Promise.resolve(queued.shift()) : new Promise((r) => { waiter = r; }); },
  };
}

// Galaxie (lot carte) : on change de page, puis on vole vers l'artiste dès que window.map est monté.
function flyToOnGalaxy(dz, artistId) {
  if (!dz?.navigate) { try { window.map?.flyTo?.(artistId); } catch (e) { console.warn('map.flyTo', e); } return; }
  dz.navigate('#/galaxie');
  const t0 = Date.now();
  const tick = () => {
    if (window.map?.flyTo) { try { window.map.flyTo(artistId); } catch (e) { console.warn('map.flyTo', e); } return; }
    if (Date.now() - t0 < 8000) setTimeout(tick, 250);
  };
  setTimeout(tick, 300);
}

// Pochettes Deezer : la politique de sécurité du serveur n'autorise les images que de même origine ou en blob:,
// mais autorise fetch vers *.dzcdn.net (en-tête CORS ouvert). On passe donc par un blob, avec l'URL directe en secours.
const covers = new Map();
let imageProxy = null;
function loadCover(img, url) {
  if (!url) return;
  if (imageProxy) { img.src = imageProxy(url); return; }
  const cached = covers.get(url);
  if (cached) { img.src = cached; return; }
  fetch(url, { mode: 'cors' }).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
    .then((b) => { const u = URL.createObjectURL(b); covers.set(url, u); img.src = u; })
    .catch(() => { img.src = url; });
}

// Air de secours (pas de micro) : une petite phrase de funk, jouée en temps réel pour que le fil se dessine.
function simulateHum(onFrame) {
  const notes = [62, 62, 65, 67, 0, 67, 65, 62, 60, 0, 62, 65, 69, 67, 65, 0, 62, 60, 62];
  const noteMs = 240, frameMs = 46, total = notes.length * noteMs;
  const frames = []; let t = 0, stopped = false, resolve;
  const done = new Promise((r) => { resolve = r; });
  const timer = setInterval(() => {
    t += frameMs;
    const n = notes[Math.min(notes.length - 1, Math.floor(t / noteMs))], within = (t % noteMs) / noteMs;
    const voiced = n > 0 && within < 0.85;
    const f = { t, level: voiced ? 0.05 + 0.04 * Math.sin(within * Math.PI) : 0.004, pitch: voiced ? 440 * 2 ** ((n - 69 + 0.15 * Math.sin(t / 90)) / 12) : 0, voiced: true };
    frames.push(f); onFrame(f);
    if (t >= total) stop();
  }, frameMs);
  function stop() { if (stopped) return; stopped = true; clearInterval(timer); resolve({ blob: null, frames, voiced: true, durationMs: t, simulated: true }); }
  return { stop, done };
}

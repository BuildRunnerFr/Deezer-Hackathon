// Étape 1 de la démo : on fredonne, l'agent retrouve le son. Pas de gros bouton micro ni de radar :
// l'agent parle dans sa bulle, l'air se dessine en fil sur la galaxie (fil.js), les candidats arrivent en cartes.
//
//   import { startHum } from '/hum/hum.js';
//   const choix = await startHum({ mount, say: (t) => voice.say(t), onFound: (c) => … });
//
// Options :
//   mount      élément qui reçoit la bulle et le panneau (positionné, en général la zone de la carte) ;
//   say(text)  voix de l'agent (lot voix). La bulle affiche toujours le texte ; si say renvoie une promesse,
//              on l'attend avant d'ouvrir le micro, pour ne pas enregistrer la voix de l'agent ;
//   onFound(c) appelé sur « C'est lui » avec le candidat choisi ;
//   panel      élément où poser les cartes (par défaut un panneau à droite dans mount) ;
//   demo       false | true | 'miss' : réponse enregistrée (demo-response.json) ; 'miss' force d'abord un échec ;
//   reserveRight  largeur laissée libre à droite par le fil (le panneau).
// Résout avec le candidat choisi : { trackId, title, artist, artistId?, cover?, confidence, source, kind, transcript?, demo }.
// Sur « C'est lui » : window.player?.play(trackId), window.map?.flyTo(artistId), CustomEvent 'fredonner:found' sur window.
import { mountBeat, levelsFake } from '/brand/kit/beat.js';
import { startRecorder } from './recorder.js';
import { createFil } from './fil.js';
import { normalizeResponse, contourBars, verdict } from './audio.js';

const ASK_HUM = 'Fredonne-moi ce que tu as en tête.';
const ASK_HELP = 'Je ne trouve pas… aide-moi : un style, une époque, une voix ?';
const HEART = '/brand/logo-coeur-violet.png';

export async function startHum({ mount = document.body, say, onFound, panel, endpoint = '/api/hum', demo = false, reserveRight,
  demoUrl = new URL('./demo-response.json', import.meta.url).href } = {}) {
  const ui = mountUi(mount, panel);
  let usedDemo = false, refined = false, silentRetry = 0;
  const speak = async (text) => { ui.say(text); if (say) { try { await say(text); } catch (e) { console.error(e); } } };
  const fil = createFil({ reserveRight: reserveRight ?? (panel ? 0 : 460) });

  async function capture(hint) {
    fil.clear();
    ui.hint(hint, { stop: true });
    const tick = (t) => ui.time(t);
    let rec;
    try {
      if (demo || !navigator.mediaDevices?.getUserMedia) throw new Error('pas de micro');
      rec = await startRecorder({ onFrame: (f) => { fil.push(f); tick(f.t); } });
    } catch {
      usedDemo = true; // pas de micro (refus, page file://, démo) : on rejoue un air enregistré pour garder la scène
      rec = simulateHum((f) => { fil.push(f); tick(f.t); });
    }
    ui.onStop(() => rec.stop());
    const out = await rec.done;
    ui.hint(null);
    if (!out.voiced && !out.simulated) { // rien entendu : on redemande une fois, sans rien envoyer
      if (silentRetry++ < 1) { await speak('Je n\'ai rien entendu. Encore une fois ?'); return capture(hint); }
    }
    return out;
  }

  async function ask(url, take, candidates) {
    fil.search(); ui.thinking(true);
    try {
      if (!take.blob || demo) throw new Error('démo');
      const fd = new FormData();
      fd.append('audio', take.blob, 'fredonnement.wav');
      if (candidates) fd.append('candidates', JSON.stringify(candidates));
      const headers = {};
      const csrf = await fetch('/api/session', { credentials: 'same-origin' }).then((r) => r.json()).then((s) => s.csrf).catch(() => '');
      if (csrf) headers['X-CSRF-Token'] = csrf;
      const r = await fetch(url, { method: 'POST', body: fd, headers, credentials: 'same-origin' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return normalizeResponse(await r.json());
    } catch {
      usedDemo = true;
      const res = normalizeResponse(await fetch(demoUrl).then((r) => r.json()));
      if (demo === 'miss' && !candidates) res.found = false;
      return res;
    } finally { ui.thinking(false); }
  }

  try {
    await speak(ASK_HUM);
    let take = await capture('Ton air se dessine sur la carte');
    let res = await ask(endpoint, take);
    for (;;) {
      if (!res.found && !refined) {
        refined = true;
        await speak(ASK_HELP);
        const help = await capture('Dis-le avec tes mots');
        res = await ask(`${endpoint}/refine`, help, res.candidates);
        continue;
      }
      if (!res.candidates.length) {
        await speak('Toujours rien. On recommence depuis le début ?');
        refined = false;
        take = await capture('Ton air se dessine sur la carte');
        res = await ask(endpoint, take);
        continue;
      }
      const top = res.candidates[0];
      fil.fade();
      ui.demoBadge(usedDemo);
      const label = res.found ? (refined ? 'Avec ta précision' : 'Trouvé du premier coup') : 'Mes meilleures pistes';
      await speak(res.found ? `Je crois que c'est ${top.title}, de ${top.artist}.` : `Je ne suis pas sûr. ${top.title}, de ${top.artist} ?`);
      const pick = await ui.cards(res.candidates, { label, bars: contourBars(fil.frames.length ? fil.frames : take.frames, 14) });
      if (pick === 'reject') {
        if (!refined) { res = { ...res, found: false }; continue; }
        refined = false;
        await speak('D\'accord. Fredonne-le encore une fois ?');
        ui.clearCards();
        take = await capture('Ton air se dessine sur la carte');
        res = await ask(endpoint, take);
        continue;
      }
      const detail = { ...pick, kind: res.kind, transcript: res.transcript, demo: usedDemo };
      ui.say(`C'est parti : ${pick.title}.`);
      try { window.player?.play?.(pick.trackId); } catch (e) { console.error(e); }
      try { if (pick.artistId) window.map?.flyTo?.(pick.artistId); } catch (e) { console.error(e); }
      window.dispatchEvent(new CustomEvent('fredonner:found', { detail }));
      try { onFound?.(detail); } catch (e) { console.error(e); }
      setTimeout(() => fil.destroy(), 900);
      return detail;
    }
  } catch (e) {
    fil.destroy(); throw e;
  }
}

// ——— Interface : bulle de l'agent, consigne discrète, cartes des candidats (variante A) ———

function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

function mountUi(mount, panelHost) {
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
  const stopBtn = el('button', 'hum-lien', 'J\'ai fini'); stopBtn.type = 'button';
  hint.append(hintText, hintTime, stopBtn);
  const badge = el('span', 'dz-chip dz-chip--acid hum-demo', 'Mode démo · réponse enregistrée'); badge.hidden = true;
  agent.append(bubble, hint, badge);
  const aside = el('aside', panelHost ? 'hum-panneau hum-panneau--dans' : 'hum-panneau'); aside.hidden = true;
  aside.setAttribute('aria-label', 'Sons proposés');
  root.append(agent);
  (panelHost || root).append(aside);
  mount.append(root);
  let beat, onStop = () => {};
  stopBtn.addEventListener('click', () => onStop());

  return {
    say(t) { text.textContent = t; bubble.classList.remove('dz-enter-up'); void bubble.offsetWidth; bubble.classList.add('dz-enter-up'); },
    hint(t, { stop = false } = {}) { hint.hidden = !t; hintText.textContent = t || ''; hintTime.textContent = ''; stopBtn.hidden = !stop; },
    time(ms) { const s = Math.floor(ms / 1000); hintTime.textContent = `0:${String(s).padStart(2, '0')}`; },
    onStop(fn) { onStop = fn; },
    thinking(on) {
      think.hidden = !on;
      if (on) { beat ??= mountBeat(think, { bars: 4 }); beat.follow(levelsFake(96)); } else beat?.stop();
    },
    demoBadge(on) { badge.hidden = !on; },
    clearCards() { aside.hidden = true; aside.replaceChildren(); },
    cards(candidates, { label, bars }) {
      return new Promise((resolve) => {
        let order = candidates.slice();
        const render = () => {
          aside.replaceChildren();
          aside.hidden = false;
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
          big.append(cover, name, row);
          const others = el('div', 'hum-autres');
          rest.forEach((c, k) => {
            const b = el('button', 'hum-carte hum-carte--petite dz-enter-up'); b.type = 'button';
            b.setAttribute('aria-label', `Plutôt ${c.title}, de ${c.artist}`);
            const im = el('img', 'dz-cover'); im.alt = ''; loadCover(im, c.cover);
            const tx = el('span', 'hum-carte__texte'); tx.append(el('b', '', c.title), el('small', '', c.artist));
            b.append(im, tx);
            b.addEventListener('click', () => { order = [c, ...order.filter((x) => x !== c)]; render(); });
            others.append(b);
          });
          const foot = el('div', 'hum-pied');
          const legend = el('span', 'dz-caption hum-legende'); legend.append(el('i'), document.createTextNode('ton air'));
          const actions = el('div', 'hum-actions');
          const yes = el('button', 'dz-btn', 'C\'est lui'); yes.type = 'button';
          const no = el('button', 'hum-lien', 'Pas ça'); no.type = 'button';
          yes.addEventListener('click', () => { aside.classList.add('is-choisi'); yes.disabled = no.disabled = true; resolve(order[0]); });
          no.addEventListener('click', () => { aside.hidden = true; resolve('reject'); });
          actions.append(yes, no);
          foot.append(legend, actions);
          aside.append(big);
          if (rest.length) aside.append(el('p', 'dz-eyebrow hum-panneau__label hum-panneau__label--autres', 'Ou peut-être'), others);
          aside.append(foot);
        };
        render();
      });
    },
  };
}

// Pochettes Deezer : la politique de sécurité du serveur n'autorise les images que de même origine ou en blob:,
// mais autorise fetch vers *.dzcdn.net (en-tête CORS ouvert). On passe donc par un blob, avec l'URL directe en secours.
const covers = new Map();
function loadCover(img, url) {
  if (!url) return;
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

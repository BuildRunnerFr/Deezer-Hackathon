// Le fredonnement dans la réplique Deezer (/socle/#/lot/hum). Contrat du socle : mount(root, dz) → démontage.
// La page s'ouvre sous la barre du haut et au-dessus du lecteur ; le titre trouvé part dans le lecteur du bas (dz.play).
import { startHum } from './hum.js';

const here = (f) => new URL(f, import.meta.url).href;

// feuilles de style du kit et du fredonnement, ajoutées une fois (pas de <style> en ligne : CSP)
function ensureCss(href) {
  if ([...document.styleSheets].some((s) => s.href === href) || document.querySelector(`link[href="${href}"]`)) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.append(l);
}

// Bouton « agent Deezer » : le lot voix écoute, puis émet `agent:hum` avec l'enregistrement. On prend la main
// (preventDefault) pour afficher les pistes même quand rien n'est sûr, et demander laquelle.
let wired = false;
export function setup(dz = window.dz) {
  if (wired || !dz?.agent?.on) return;
  wired = true;
  // Paroles complètes des titres de la démo, lues une fois en tâche de fond quand la personne est connectée.
  setTimeout(() => import('./paroles-pipe.js').then((m) => m.enrichLyrics()).catch(() => {}), 8000);
  let run = 0;
  dz.agent.on('close', () => { run++; });
  window.addEventListener('agent:hum', (event) => {
    if (!event.detail?.wav) return; // démo figée du socle : rien à reconnaître
    event.preventDefault();
    recognise(event.detail, dz, ++run, () => run);
  });
}

async function recognise(heard, dz, mine, current) {
  const say = (text) => window.voice?.say?.(text)?.catch?.(() => {});
  try {
    const [{ normalizeResponse, ASK_CHOICE, openingEnd }, { socleTrack }, { trimWav }] = await Promise.all([import('./audio.js'), import('./lecture.js'), import('/voice/voice.js')]);
    const form = new FormData();
    const cut = openingEnd(heard.words); // seulement la question d'ouverture ; des paroles chantées restent
    form.append('audio', cut ? await trimWav(heard.wav, cut) : heard.wav, 'fredonnement.wav');
    const csrf = await fetch('/api/session', { credentials: 'same-origin' }).then((r) => r.json()).then((s) => s.csrf).catch(() => '');
    const response = await fetch('/api/hum', { method: 'POST', body: form, credentials: 'same-origin', headers: csrf ? { 'X-CSRF-Token': csrf } : {} });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { checkFullLyrics } = await import('./paroles-pipe.js');
    const { candidates, found } = normalizeResponse(await checkFullLyrics(await response.json()));
    // `_hum` garde le candidat d'origine : le micro « Préciser » de la fiche (lot voix) le renvoie à /api/hum/refine.
    const tracks = await Promise.all(candidates.map(async (c) => ({ ...(await socleTrack(c, dz)), confidence: c.confidence, _hum: c })));
    if (mine !== current()) return;
    if (!tracks.length) { // plus rien à montrer : enregistrement muet, ou aucun moteur joignable
      const sorry = 'Je n\'ai pas assez entendu. Rappuie, et chante-moi quelques mots ou dis-moi l\'artiste.';
      dz.agent.state('parle', sorry);
      return say(sorry);
    }
    const shown = tracks.length > 1 ? tracks : tracks[0];
    const card = await dz.agent.found(shown);
    if (!found) card?.update?.(tracks, { kicker: 'Peut-être l\'un de ceux-là ?' });
    const first = tracks[0];
    say(found ? `Je crois que c'est ${first.title}, de ${first.artist?.name}.` : ASK_CHOICE);
  } catch (error) {
    console.warn('agent:hum', error);
    if (mine === current()) dz.agent.state('parle', 'La recherche par fredonnement ne répond pas.');
  }
}

export async function mount(root, dz) {
  ensureCss(new URL('/brand/kit/deezer.css', location.href).href);
  ensureCss(here('./hum.css'));
  try { if (!window.voice) { const m = await import('/voice/voice.js'); window.voice ??= m.voice; } } catch { /* lot voix absent : repli dans lecture.js */ }

  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const demo = q.get('demo') === 'miss' ? 'miss' : q.has('demo');
  const scene = document.createElement('section');
  scene.className = 'hum-socle';
  scene.setAttribute('aria-label', 'Retrouver un son fredonné');
  const head = document.createElement('header'); head.className = 'hum-socle__tete';
  const eyebrow = document.createElement('p'); eyebrow.className = 'dz-eyebrow'; eyebrow.textContent = 'Fredonner';
  const title = document.createElement('h2'); title.className = 'dz-h1'; title.textContent = 'Un son en tête, mais pas son nom ?';
  head.append(eyebrow, title);
  const invite = document.createElement('div'); invite.className = 'hum-invite hum-invite--socle';
  const reply = document.createElement('div'); reply.className = 'dz-reply';
  const heart = document.createElement('img'); heart.src = '/brand/logo-coeur-violet.png'; heart.alt = '';
  const p = document.createElement('p'); p.textContent = 'Fredonne-le, je le retrouve et je le lance.';
  reply.append(heart, p);
  const go = document.createElement('button'); go.className = 'dz-btn'; go.type = 'button'; go.textContent = 'Je le fredonne';
  invite.append(reply, go);
  scene.append(head, invite);
  root.replaceChildren(scene);

  let run = null;
  const start = () => { // appelé dans le clic : ce geste débloque la voix et la lecture
    invite.hidden = true; head.hidden = true;
    run = startHum({ mount: scene, dz, filHost: scene, demo });
    run.then((c) => console.log('fredonner:found', c)).catch((e) => console.error(e));
  };
  go.addEventListener('click', start);
  if (q.has('auto')) start();
  return () => { run?.cancel?.(); };
}

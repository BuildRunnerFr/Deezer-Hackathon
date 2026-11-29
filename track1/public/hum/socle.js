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
    const [{ normalizeResponse, ASK_CHOICE, airSeconds, announceFound, takeParts }, { socleTrack, loopUntilNext }, { trimWav }] = await Promise.all([import('./audio.js'), import('./lecture.js'), import('/voice/voice.js')]);
    const form = new FormData();
    const { cut, transcript } = takeParts(heard); // seulement la question d'ouverture ; des paroles chantées restent
    form.append('audio', cut ? await trimWav(heard.wav, cut) : heard.wav, 'fredonnement.wav');
    // La voix a déjà transcrit la prise : on envoie son texte, le serveur ne retranscrit pas (5 à 7 s de moins). Une
    // prise refaite pour l'air seul n'a pas de mots à chercher.
    if (typeof heard.text === 'string') form.append('transcript', transcript);
    const csrf = await fetch('/api/session', { credentials: 'same-origin' }).then((r) => r.json()).then((s) => s.csrf).catch(() => '');
    const response = await fetch('/api/hum', { method: 'POST', body: form, credentials: 'same-origin', headers: csrf ? { 'X-CSRF-Token': csrf } : {} });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const reply = normalizeResponse(await response.json());
    const { candidates } = reply;
    const rate = new DataView(await heard.wav.slice(0, 44).arrayBuffer()).getUint32(24, true);
    // Sous 7 s d'air, jamais « Je crois que c'est … » : la fiche dit « Peut-être » et la voix demande. Dans l'onglet du
    // pitch (dz.demo), le serveur a déjà exigé 2 s d'air réellement capté : sa réponse « trouvé » est suivie telle quelle.
    const found = dz.demo ? Boolean(reply.found) : announceFound(reply.found, candidates[0], airSeconds(heard.wav.size, rate, heard.speechEnd));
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
    // La fiche lance le titre (found.js du socle) : seul dans la file et en boucle jusqu'au titre suivant, sinon le
    // lecteur enchaîne sur la file de l'accueil à la fin de l'extrait (vu en répétition le 29 nov.).
    try { dz.queue?.([first]); } catch { /* file inchangée */ }
    loopUntilNext(dz, first);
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
  const title = document.createElement('h2'); title.className = 'dz-h1'; title.textContent = 'Fredonne, je trouve le titre.';
  head.append(eyebrow, title);
  const invite = document.createElement('div'); invite.className = 'hum-invite hum-invite--socle';
  const go = document.createElement('button'); go.className = 'dz-btn'; go.type = 'button'; go.textContent = 'Je le fredonne';
  invite.append(go);
  scene.append(head, invite);
  root.replaceChildren(scene);
  // Le socle nomme la page d'après son dossier (« hum ») dans le titre lu par les lecteurs d'écran et l'onglet.
  const spoken = root.parentElement?.querySelector(':scope > h1.sr-only');
  if (spoken) { spoken.textContent = 'Fredonner'; document.title = 'Fredonner - Deezer'; }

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

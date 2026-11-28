// La voix dans la réplique de la web app Deezer (lot « voix », ticket #15).
//   setup(dz)        appelé une fois par le socle au démarrage : branche la voix sur le bouton « agent Deezer » (dz.agent),
//                    pose l'entrée « C'est qui ? » du menu « … » de chaque titre, et la fiche artiste.
//   mount(root, dz)  la page #/lot/voice : les mêmes fonctions, avec des raccourcis pour la démo.
// Aucun fichier du socle n'est modifié : tout passe par window.dz.
import { voice, trimWav, shortcut } from '/voice/voice.js';

const DUCKED = 0.25; // volume de la musique pendant que la voix parle ou écoute
const DEMO_ARTIST = { id: 121890, name: 'Eduardo Gudin' }; // l'artiste underground du trajet du pitch (étape 3)
let ready = null;

const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
const fans = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} M de fans` : n >= 1000 ? `${Math.round(n / 1000)} k fans` : `${n} fans`);

function fichePanel() {
  const panel = el('aside', 'vx-fiche');
  panel.setAttribute('aria-live', 'polite'); panel.hidden = true;
  const close = el('button', 'vx-fiche__close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Fermer la fiche');
  const eyebrow = el('p', 'vx-fiche__eyebrow'), name = el('h2', 'vx-fiche__name'), bio = el('p', 'vx-fiche__bio');
  const chips = el('div', 'vx-fiche__chips'), why = el('p', 'vx-fiche__why'), sources = el('p', 'vx-fiche__sources');
  panel.append(close, eyebrow, name, bio, why, chips, sources);
  close.addEventListener('click', () => { voice.stop(); panel.hidden = true; delete panel.dataset.open; });
  document.addEventListener('fiche:open', (event) => {
    const { fiche, why: reason } = event.detail;
    const byDeezer = (fiche.sources || []).some((url) => url.includes('deezer.com/artist'));
    eyebrow.textContent = [byDeezer ? 'Biographie Deezer' : 'Humain vérifié', fiche.country].filter(Boolean).join(' · ');
    name.textContent = fiche.name; bio.textContent = fiche.bio20s;
    why.textContent = reason || ''; why.hidden = !reason;
    const facts = fiche.facts || {};
    chips.replaceChildren(...[...(facts.genres || []).slice(0, 2), facts.fans != null ? fans(facts.fans) : null, ...(facts.related || []).slice(0, 2).map((a) => `Proche de ${a.name}`)].filter(Boolean).map((t) => el('span', 'vx-chip', t)));
    sources.replaceChildren(...fiche.sources.flatMap((url, i) => { const a = el('a', null, new URL(url).host.replace(/^www\./, '')); a.href = url; a.target = '_blank'; a.rel = 'noreferrer'; return i ? [' · ', a] : ['Sources : ', a]; }));
    panel.hidden = false; panel.dataset.open = fiche.artistId; panel.dataset.speaking = 'true';
  });
  document.addEventListener('fiche:close', () => { delete panel.dataset.speaking; });
  return panel;
}

/** Lit la fiche d'un artiste ; dit pourquoi quand il n'y en a pas (artiste non vérifiable, ou source indisponible). */
async function cestQui(artistId, options) {
  try {
    const found = await voice.openFiche(artistId, options);
    if (!found) await voice.say('Je ne trouve pas de source fiable sur cet artiste, alors je préfère ne rien inventer.');
    return found;
  } catch { toast('La fiche est indisponible pour le moment.'); return null; }
}

let toastTimer = 0;
function toast(text) {
  let node = document.querySelector('.vx-toast');
  if (!node) { node = el('p', 'vx-toast'); node.setAttribute('role', 'status'); document.body.append(node); }
  node.textContent = text; node.dataset.show = 'true';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { delete node.dataset.show; }, 4000);
}

/** Ce que la phrase entendue déclenche. Les intentions des autres lots partent en événement `voice:intent` sur window. */
async function onHeard(heard, dz) {
  // Sur la page du voyage, c'est l'agent du lot trajet qui comprend et agit (il appelle lui-même voice.understand).
  if (location.hash.startsWith('#/voyage') && window.agentVoyage?.send) return window.agentVoyage.send(heard.text);
  const current = dz.current?.();
  const context = current ? { current: { title: current.title, artist: current.artist?.name, artistId: current.artist?.id } } : undefined;
  const understood = await voice.understand(heard.text, { context });
  window.dispatchEvent(new CustomEvent('voice:intent', { detail: { text: heard.text, understood } }));
  const intent = understood?.intent;
  if (!intent) return toast('Je n’ai pas pu réfléchir à ta phrase. Réessaie.');
  if (intent.intent === 'question') { if (intent.artistId) cestQuiPanelOnly(intent.artistId); return voice.say(intent.answer || 'Je ne sais pas.'); }
  if (intent.intent === 'fiche') return current?.artist?.id ? cestQui(current.artist.id) : voice.say('Lance un titre, puis redemande-moi qui c’est.');
  if (intent.intent === 'plan') return toVoyage(heard.text, dz);
  if (intent.intent === 'hum') { window.dispatchEvent(new CustomEvent('agent:hum')); return; } // lot fredonnement
  if (intent.intent === 'why') return; // lot trajet
  if (understood.say) return voice.say(understood.say);
}

/** Un voyage demandé depuis une autre page : on ouvre #/voyage, puis on remet la phrase à l'agent du lot trajet dès qu'il est monté. */
async function toVoyage(text, dz) {
  dz.navigate('#/voyage');
  for (let i = 0; i < 40 && !window.agentVoyage?.send; i++) await new Promise((r) => setTimeout(r, 100));
  if (window.agentVoyage?.send) return window.agentVoyage.send(text);
  toast('La page du voyage ne répond pas. Redis ta phrase une fois dessus.');
}

// Pour une question libre : on montre la fiche sans la lire, c'est la réponse du modèle qui est dite.
async function cestQuiPanelOnly(artistId) {
  try { const found = await voice.fiche(artistId); if (found) document.dispatchEvent(new CustomEvent('fiche:open', { detail: { fiche: found, why: null } })), document.dispatchEvent(new CustomEvent('fiche:close', { detail: { artistId: String(artistId) } })); } catch { /* la réponse parlée suffit */ }
}

/**
 * Envoie l'air au lot fredonnement (POST /api/hum) et rend ses candidats au format du socle, score dans `confidence`.
 * La phrase dite avant l'air est coupée grâce à la fin du dernier mot transcrit.
 */
async function recognise(heard, dz) {
  const [{ normalizeResponse }, { socleTrack }] = await Promise.all([import('/hum/audio.js'), import('/hum/lecture.js')]);
  const form = new FormData();
  form.append('audio', await trimWav(heard.wav, heard.speechEnd), 'fredonnement.wav');
  const csrf = await fetch('/api/session', { credentials: 'same-origin' }).then((r) => r.json()).then((s) => s.csrf).catch(() => '');
  const response = await fetch('/api/hum', { method: 'POST', body: form, credentials: 'same-origin', headers: csrf ? { 'X-CSRF-Token': csrf } : {} });
  if (!response.ok) throw new Error('hum_failed');
  const { candidates } = normalizeResponse(await response.json());
  return toTracks(candidates, socleTrack, dz);
}

// Candidats du lot fredonnement → titres du socle. `_hum` garde le candidat d'origine (même convention que /hum/hum.js).
const toTracks = (candidates, socleTrack, dz) => Promise.all(candidates.map(async (c) => ({ ...(await socleTrack(c, dz)), confidence: c.confidence, _hum: c })));

/**
 * « Préciser » sur la fiche « son trouvé » : on dit ce qui cloche (« non, plutôt funk », « c'était plus ancien »),
 * le lot fredonnement resserre la recherche (POST /api/hum/refine) et la fiche se met à jour.
 */
async function refineByVoice(candidates, dz) {
  const heard = await voice.listen({ autoStop: true, maxMs: 9000, onLevel: (v) => dz.agent.level(Math.min(1, v * 4)) });
  if (!heard.text) return void voice.say('Je n’ai rien entendu. Rappuie sur Préciser et dis-moi le style ou l’époque.').catch(() => {});
  const [{ normalizeResponse }, { socleTrack }] = await Promise.all([import('/hum/audio.js'), import('/hum/lecture.js')]);
  const before = candidates.map((t) => t._hum || { trackId: String(t.id), title: t.title, artist: t.artist?.name || '', artistId: t.artist?.id != null ? String(t.artist.id) : undefined, confidence: Number(t.confidence) || 0, source: 'acr' });
  const csrf = await fetch('/api/session', { credentials: 'same-origin' }).then((r) => r.json()).then((s) => s.csrf).catch(() => '');
  const response = await fetch('/api/hum/refine', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) }, body: JSON.stringify({ text: heard.text, candidates: before }) });
  if (!response.ok) throw new Error('refine_failed');
  const data = await response.json();
  const tracks = await toTracks(normalizeResponse(data).candidates, socleTrack, dz);
  if (!tracks.length) return void voice.say('Même avec ça, je ne trouve pas. Refredonne-le-moi ?').catch(() => {});
  dz.agent.found(tracks.length > 1 ? tracks : tracks[0]);
  const first = tracks[0];
  voice.say(typeof data.why === 'string' && data.why ? data.why : `Alors c’est peut-être ${first.title}, de ${first.artist?.name}.`).catch(() => {});
}

/**
 * Le bouton « agent Deezer » du socle (dz.agent) est l'entrée unique de la voix : un appui ouvre le rideau, on écoute
 * jusqu'au silence, le modèle choisit l'outil. Un air sans paroles, ou une demande de fredonnement, part au lot
 * fredonnement par l'événement `agent:hum` avec l'enregistrement ({ wav, text, words, speechEnd }).
 */
function wireAgent(dz) {
  let run = 0;
  const hum = async (heard) => {
    dz.agent.state('cherche', heard.text || '♪ …');
    // Le lot fredonnement peut prendre la main : s'il écoute `agent:hum` et appelle preventDefault(), on s'arrête là.
    const event = new CustomEvent('agent:hum', { cancelable: true, detail: { wav: heard.wav, text: heard.text, words: heard.words, speechEnd: heard.speechEnd } });
    if (!window.dispatchEvent(event)) return;
    const mine = run;
    try {
      const found = await recognise(heard, dz);
      if (mine !== run) return;
      if (!found.length) {
        const sorry = 'Je ne trouve pas. Aide-moi : c’était plutôt quel style ?';
        dz.agent.state('parle', sorry);
        return void voice.say(sorry).catch(() => {});
      }
      dz.agent.found(found.length > 1 ? found : found[0]);
      const first = found[0];
      voice.say(found.length > 1 ? `J’ai ${found.length} pistes. La première : ${first.title}, de ${first.artist?.name}.` : `Je crois que c’est ${first.title}, de ${first.artist?.name}.`).catch(() => {});
    } catch { if (mine === run) dz.agent.state('parle', 'La recherche par fredonnement ne répond pas.'); }
  };
  dz.agent.on('close', () => { run++; voice.stop(); });
  dz.agent.on('refine', (track, candidates) => refineByVoice(candidates?.length ? candidates : [track], dz).catch(() => voice.say('La recherche ne répond pas. Réessaie.').catch(() => {})));
  dz.agent.on('open', async () => {
    const mine = ++run;
    const still = () => mine === run;
    try {
      dz.agent.state('ecoute');
      const heard = await voice.listen({ autoStop: true, maxMs: 14000, onLevel: (v) => dz.agent.level(Math.min(1, v * 4)) });
      if (!still()) return;
      if (!heard.text) return hum(heard); // rien de dit : c'est un air
      dz.agent.state('parle', heard.text);
      if (location.hash.startsWith('#/voyage') && window.agentVoyage?.send) { dz.agent.close(); return window.agentVoyage.send(heard.text); }
      const current = dz.current?.();
      const context = current ? { current: { title: current.title, artist: current.artist?.name, artistId: current.artist?.id } } : undefined;
      // Les deux phrases de la démo sont reconnues sur place, sans attendre le modèle (une seconde de gagnée).
      const understood = shortcut(heard.text, Boolean(current)) || await voice.understand(heard.text, { context });
      if (!still()) return;
      window.dispatchEvent(new CustomEvent('voice:intent', { detail: { text: heard.text, understood } }));
      const intent = understood?.intent;
      if (!intent) { dz.agent.state('parle', 'Je n’ai pas pu réfléchir à ta phrase. Réessaie.'); return; }
      if (intent.intent === 'hum') return hum(heard);
      if (intent.intent === 'ouvrir') { dz.agent.close(); return dz.navigate(`#/${intent.page}`); }
      if (intent.intent === 'plan') { dz.agent.close(); return toVoyage(heard.text, dz); }
      if (intent.intent === 'fiche') {
        dz.agent.close();
        return current?.artist?.id ? cestQui(current.artist.id) : voice.say('Lance un titre, puis redemande-moi qui c’est.');
      }
      if (intent.intent === 'why') { dz.agent.close(); return; } // lot trajet, par voice:intent
      const answer = intent.intent === 'question' ? intent.answer || 'Je ne sais pas.' : understood.say;
      if (intent.intent === 'question' && intent.artistId) cestQuiPanelOnly(intent.artistId);
      if (!answer) { dz.agent.close(); return; }
      dz.agent.state('parle', answer);
      await voice.say(answer);
      if (still()) dz.agent.close();
    } catch (error) {
      if (still()) dz.agent.state('parle', error?.name === 'NotAllowedError' ? 'Autorise le micro dans le navigateur, puis rappuie.' : 'La voix est indisponible pour le moment.');
    }
  });
}

export function setup(dz = window.dz) {
  if (ready) return ready;
  const link = el('link'); link.rel = 'stylesheet'; link.href = '/voice/socle.css'; document.head.append(link);

  // La musique baisse pendant que la voix écoute, réfléchit ou parle, puis revient à son volume.
  // Par dz.duck quand le socle l'expose (il suit aussi le lecteur complet du SDK), sinon par le volume de l'extrait.
  let before = null, ducked = false;
  document.addEventListener('voice:state', (event) => {
    const busy = event.detail.state !== 'idle';
    if (busy === ducked) return;
    ducked = busy;
    if (typeof dz.duck === 'function') return dz.duck(busy, DUCKED);
    if (busy) { before = dz.audio.volume; dz.audio.volume = Math.min(before, DUCKED); }
    else if (before !== null) { dz.audio.volume = before; before = null; }
  });

  document.body.append(fichePanel());
  if (dz.agent?.on) wireAgent(dz);
  else {
    // Socle sans bouton agent : notre barre « Maintiens pour parler », au-dessus du lecteur.
    const dock = el('div', 'vx-dock');
    document.body.append(dock);
    const ui = voice.mount(dock, { keyboard: false, onHeard: (heard) => onHeard(heard, dz) });
    document.addEventListener('voice:word', (event) => { if (event.detail.source === 'said') ui.transcript.textContent = ''; });
  }

  dz.menu.add({ id: 'cest-qui', label: "C'est qui ?", icon: 'mix', onClick: (track) => track?.artist?.id && cestQui(track.artist.id) });
  ready = { voice, cestQui };
  window.cestQui = cestQui; // pour les autres lots (file du voyage, carte)
  return ready;
}

export function mount(root, dz) {
  setup(dz);
  const page = el('div', 'vx-page');
  page.append(el('p', 'vx-page__eyebrow', 'Deezer · la voix'), el('h1', 'vx-page__title', 'Parle, Deezer répond.'));
  page.append(el('p', 'vx-page__text', 'Appuie sur le bouton Deezer en bas à droite, puis parle. Demande un voyage, qui est l’artiste que tu écoutes, ou cherche un son en le fredonnant.'));
  const examples = el('ul', 'vx-page__examples');
  for (const phrase of ['« Je pars de Paris et je rejoins mes potes à São Paulo. »', '« C’est qui, lui ? »', '« Il fait quel style, et il ressemble à qui ? »', '« C’est quoi cette musique déjà ? »']) examples.append(el('li', null, phrase));
  const demo = el('button', 'vx-page__btn', `C'est qui, ${DEMO_ARTIST.name} ?`); demo.type = 'button'; demo.dataset.demoFiche = String(DEMO_ARTIST.id);
  demo.addEventListener('click', () => cestQui(DEMO_ARTIST.id));
  page.append(examples, demo);
  root.replaceChildren(page);
}

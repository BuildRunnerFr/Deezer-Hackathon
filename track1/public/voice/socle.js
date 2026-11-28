// La voix dans la réplique de la web app Deezer (lot « voix », ticket #15).
//   setup(dz)        appelé une fois par le socle au démarrage : branche la voix sur le bouton « agent Deezer » (dz.agent),
//                    pose l'entrée « C'est qui ? » du menu « … » de chaque titre, et la fiche artiste.
//   mount(root, dz)  la page #/lot/voice : les mêmes fonctions, avec des raccourcis pour la démo.
// Aucun fichier du socle n'est modifié : tout passe par window.dz.
import { voice, trimWav, shortcut, planSentence, speaksOfMood, closeTo } from '/voice/voice.js';

const PARALLEL_HUM_SECONDS = 7; // au-delà, la prise part aussi tout de suite vers la reconnaissance d'air
// Un air de moins de 7 s ne suffit pas à la reconnaissance (mesuré par Nicolas : 2,9 à 4,6 s reçus, titres au hasard ;
// 13 s, trouvé à 0,97). L'arrêt automatique coupe à la première respiration : on redemande alors l'air, 11 s sans arrêt automatique.
const HUM_MIN_SECONDS = 7, HUM_TAKE_MS = 11000;
const wavSeconds = (wav) => Math.max(0, ((wav?.size || 0) - 44) / (24000 * 2));
const DUCKED = 0.15, DUCK_MS = 300, RAISE_MS = 600; // la musique glisse à 15 % en 0,3 s, et remonte en 0,6 s // volume de la musique pendant un échange avec la voix (0,25 laissait la musique trop présente)
// La musique reste baissée tant qu'une raison tient : la voix écoute ou parle ('voice'), ou un échange avec l'agent est
// en cours ('agent'). Sans cela, elle remontait à plein volume entre la fin de l'écoute et le début de la réponse.
const duckReasons = new Set();
let applyDuck = () => {};
function holdMusic(reason, on) { if (on) duckReasons.add(reason); else duckReasons.delete(reason); applyDuck(duckReasons.size > 0); }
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
  const shut = () => { voice.stop(); panel.hidden = true; delete panel.dataset.open; delete panel.dataset.speaking; };
  close.addEventListener('click', shut);
  // La fiche appartient à la page où on l'a ouverte : en changeant de page, elle se ferme et la voix se tait.
  window.addEventListener('hashchange', () => { if (!panel.hidden) shut(); });
  document.addEventListener('fiche:open', (event) => {
    const { fiche, why: reason } = event.detail;
    const byDeezer = (fiche.sources || []).some((url) => url.includes('deezer.com/artist'));
    eyebrow.textContent = [fiche.catalog ? 'Catalogue Deezer' : byDeezer ? 'Biographie Deezer' : 'Humain vérifié', fiche.country].filter(Boolean).join(' · ');
    name.textContent = fiche.name; bio.textContent = fiche.bio20s;
    why.textContent = reason || ''; why.hidden = !reason;
    const facts = fiche.facts || {};
    chips.replaceChildren(...[...(facts.genres || []).slice(0, 2), facts.fans != null ? fans(facts.fans) : null, ...(facts.related || []).slice(0, 2).map((a) => closeTo(a.name))].filter(Boolean).map((t) => el('span', 'vx-chip', t)));
    if (fiche.catalog) sources.replaceChildren('Source : catalogue Deezer, pas de biographie vérifiée');
    else sources.replaceChildren(...fiche.sources.flatMap((url, i) => { const a = el('a', null, new URL(url).host.replace(/^www\./, '')); a.href = url; a.target = '_blank'; a.rel = 'noreferrer'; return i ? [' · ', a] : ['Sources : ', a]; }));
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

/** Un voyage demandé depuis une autre page : on ouvre #/voyage, puis on remet la phrase à l'agent du lot trajet dès qu'il est monté. */
async function toVoyage(text, dz) {
  dz.navigate('#/voyage');
  for (let i = 0; i < 40 && !window.agentVoyage?.send; i++) await new Promise((r) => setTimeout(r, 100));
  if (window.agentVoyage?.send) return window.agentVoyage.send(text);
  toast('La page du voyage ne répond pas. Redis ta phrase une fois dessus.');
}

/**
 * Le lot humeur (#28) sait-il faire cette playlist sur ce poste ? Sa route n'existe que s'il est fusionné, et ne répond
 * que si ses étiquettes ont été calculées (data/mood). On lui pose la vraie question, avec les artistes aimés, et on
 * n'attend pas plus de 6 s : au-delà, ou s'il n'a pas au moins trois titres, c'est le voyage par zones qui part.
 */
export async function moodArcReady(text, tastes, fetcher = fetch, timeoutMs = 6000) {
  try {
    const seeds = (tastes?.artists || []).slice(0, 12);
    const response = await fetcher('/api/mood/plan', {
      method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, ...(seeds.length ? { seeds } : {}) }), signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return false;
    const plan = await response.json();
    return Array.isArray(plan?.tracks) && plan.tracks.length >= 3;
  } catch { return false; }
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
  form.append('audio', heard.speechEnd ? await trimWav(heard.wav, heard.speechEnd) : heard.wav, 'fredonnement.wav');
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
  const heard = await voice.listen({ autoStop: true, maxMs: 9000, onLevel: (v) => dz.agent.level(Math.min(1, v * 2)) });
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
    const mine = run;
    if (wavSeconds(heard.wav) - (heard.speechEnd || 0) < HUM_MIN_SECONDS) {
      // Pas assez d'air dans la première prise (une phrase seule, ou un air coupé à la première respiration) :
      // on l'enregistre à part, sans arrêt automatique. « J'ai fini » ou Entrée coupe plus tôt.
      dz.agent.state('ecoute', 'Vas-y, fredonne une dizaine de secondes.');
      const take = await voice.listen({ maxMs: HUM_TAKE_MS, transcribe: false, onLevel: (v) => dz.agent.level(Math.min(1, v * 2)) });
      if (mine !== run) return;
      heard = { text: heard.text, words: heard.words, wav: take.wav, speechEnd: 0, early: null };
    }
    dz.agent.state('cherche', heard.text || '♪ …');
    // Le lot fredonnement peut prendre la main : s'il écoute `agent:hum` et appelle preventDefault(), on s'arrête là.
    const event = new CustomEvent('agent:hum', { cancelable: true, detail: { wav: heard.wav, text: heard.text, words: heard.words, speechEnd: heard.speechEnd } });
    if (!window.dispatchEvent(event)) return;
    try {
      // La recherche lancée pendant la transcription n'est gardée que pour un air sans phrase devant : sinon la voix
      // parlée se mêle à l'air, et on cherche sur l'air seul, coupé à la fin du dernier mot.
      const early = heard.speechEnd < 1 ? await (heard.early || Promise.resolve([])).catch(() => []) : [];
      const found = early.length ? early : await recognise(heard, dz);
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
  dz.agent.on('close', () => { run++; voice.stop(); holdMusic('agent', false); });
  // « J'ai fini » (ou Entrée) pendant l'écoute : on coupe le micro tout de suite, sans attendre le silence, et la suite s'enchaîne.
  dz.agent.on('done', () => voice.stop());
  dz.agent.on('refine', (track, candidates) => refineByVoice(candidates?.length ? candidates : [track], dz).catch(() => voice.say('La recherche ne répond pas. Réessaie.').catch(() => {})));
  dz.agent.on('open', async () => {
    const mine = ++run;
    const still = () => mine === run;
    holdMusic('agent', true); // baissée pour tout l'échange : écoute, réflexion, réponse
    try {
      dz.agent.state('ecoute');
      // Une prise longue est sans doute un air fredonné : on l'envoie à la reconnaissance pendant la transcription, au lieu
      // d'attendre l'une puis l'autre (jusqu'à 13 s d'attente mesurées par Nicolas). Une phrase courte ne déclenche rien.
      let early = null;
      const onWav = (wav) => { if (wav.size > 44 + PARALLEL_HUM_SECONDS * 24000 * 2) early = recognise({ wav, speechEnd: 0 }, dz).catch(() => []); };
      const heard = await voice.listen({ autoStop: true, maxMs: 14000, onWav, onLevel: (v) => dz.agent.level(Math.min(1, v * 2)) });
      heard.early = early;
      if (!still()) return;
      if (!heard.text) return hum(heard); // rien de dit : c'est un air
      dz.agent.state('parle', heard.text);
      // Sur la page du voyage, une phrase sans humeur va droit à son agent : c'est rapide, et c'est le parcours de la démo.
      // Une phrase d'humeur (« j'ai le moral à zéro ») passe d'abord par le modèle : la carte ne connaît que des styles.
      const onVoyage = location.hash.startsWith('#/voyage') && Boolean(window.agentVoyage?.send);
      if (onVoyage && !speaksOfMood(heard.text)) { dz.agent.close(); return window.agentVoyage.send(heard.text); }
      const current = dz.current?.();
      const context = current ? { current: { title: current.title, artist: current.artist?.name, artistId: current.artist?.id } } : undefined;
      // Les deux phrases de la démo sont reconnues sur place, sans attendre le modèle (une seconde de gagnée).
      const understood = shortcut(heard.text, Boolean(current)) || await voice.understand(heard.text, { context });
      if (!still()) return;
      window.dispatchEvent(new CustomEvent('voice:intent', { detail: { text: heard.text, understood } }));
      let intent = understood?.intent;
      if (onVoyage && !(intent?.intent === 'plan' && intent.mood)) { dz.agent.close(); return window.agentVoyage.send(heard.text); }
      if (!intent) { dz.agent.state('parle', 'Je n’ai pas pu réfléchir à ta phrase. Réessaie.'); return; }
      if (intent.intent === 'hum') return hum(heard);
      if (intent.intent === 'ouvrir') { dz.agent.close(); return dz.navigate(`#/${intent.page}`); }
      if (intent.intent === 'plan') {
        if (!intent.mood) { dz.agent.close(); return toVoyage(heard.text, dz); }
        // Humeur. Trois issues, dans l'ordre : le lot humeur (#28) prend la main en écoutant `agent:mood`
        // (preventDefault) ; sinon, si sa route répond sur ce poste, on ouvre sa page avec la phrase : il note chaque
        // titre du triste au joyeux et du calme à l'énergique, c'est plus juste qu'un genre ; sinon le voyage reçoit la
        // phrase réécrite avec les zones choisies par la table, que son analyse comprend à coup sûr.
        const tastes = await voice.tastes().catch(() => null);
        if (!still()) return;
        const event = new CustomEvent('agent:mood', { cancelable: true, detail: { text: heard.text, plan: intent, tastes } });
        if (!window.dispatchEvent(event)) { dz.agent.close(); return; }
        dz.agent.state('cherche', heard.text);
        const arc = await moodArcReady(heard.text, tastes);
        if (!still()) return;
        dz.agent.close();
        if (arc) return dz.navigate(`#/lot/mood?q=${encodeURIComponent(heard.text)}`);
        return toVoyage(planSentence(intent) || heard.text, dz);
      }
      if (intent.intent === 'fiche') {
        dz.agent.close();
        return current?.artist?.id ? cestQui(current.artist.id) : voice.say('Lance un titre, puis redemande-moi qui c’est.');
      }
      if (intent.intent === 'why') { dz.agent.close(); return; } // lot trajet, par voice:intent
      // Artiste connu du seul catalogue (ni Wikipédia ni MusicBrainz) : si Deezer publie sa biographie, on la récupère
      // avec le compte connecté, le serveur la garde, et on repose la question pour une vraie réponse.
      if (intent.intent === 'question' && intent.artistId && intent.verified === false) {
        const bio = await voice.deezerBio(intent.artistId).catch(() => null);
        if (!still()) return;
        const again = bio ? await voice.understand(heard.text, { context }) : null;
        if (!still()) return;
        if (again?.intent?.intent === 'question' && again.intent.answer) intent = again.intent;
      }
      const answer = intent.intent === 'question' ? intent.answer || 'Je ne sais pas.' : understood.say;
      if (intent.intent === 'question' && intent.artistId) cestQuiPanelOnly(intent.artistId);
      if (!answer) { dz.agent.close(); return; }
      dz.agent.state('parle', answer);
      await voice.say(answer);
      if (still()) dz.agent.close();
    } catch (error) {
      if (still()) dz.agent.state('parle', error?.name === 'NotAllowedError' ? 'Autorise le micro dans le navigateur, puis rappuie.' : 'La voix est indisponible pour le moment.');
    } finally { if (still()) holdMusic('agent', false); }
  });
}

export function setup(dz = window.dz) {
  if (ready) return ready;
  const link = el('link'); link.rel = 'stylesheet'; link.href = '/voice/socle.css'; document.head.append(link);

  // La musique baisse pendant que la voix écoute, réfléchit ou parle, puis revient à son volume.
  // Par dz.duck quand le socle l'expose (il suit aussi le lecteur complet du SDK), sinon par le volume de l'extrait.
  // Le socle baisse lui aussi la musique à l'ouverture de l'agent et la remet à sa fermeture, et son dz.duck ne compte
  // pas les demandes : quand l'agent se fermait avant la réponse, la musique revenait à plein volume pendant que la voix
  // parlait (retour d'Ethan : « le son ne descend pas »). On ne s'appuie donc plus sur lui : tant qu'une raison tient, un
  // garde ramène le volume à DUCKED dès que quelqu'un le remonte, et on rend à la fin le volume le plus haut qu'on a vu.
  // dz.audio.volume est recopié par le socle sur le lecteur des morceaux complets.
  let ducked = false, restore = null, guard = 0, release = 0, fade = 0;
  // Glisse le volume vers `goal` en `ms` : un effet de baisse, pas une coupure. Rend la main si quelqu'un d'autre a changé le volume.
  const glide = (goal, ms, then) => {
    clearInterval(fade);
    const audio = dz.audio; if (!audio) return then?.();
    const from = audio.volume, t0 = performance.now();
    fade = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      audio.volume = Math.max(0, Math.min(1, from + (goal - from) * k));
      if (k >= 1) { clearInterval(fade); fade = 0; then?.(); }
    }, 30);
  };
  // Tant qu'on tient : si le volume est remonté par quelqu'un d'autre (le socle qui ferme l'agent), on note ce niveau
  // comme celui à rendre, et on rebaisse.
  const enforce = () => {
    const audio = dz.audio;
    if (!fade && audio && audio.volume > DUCKED + 0.01) { restore = Math.max(restore ?? 0, audio.volume); audio.volume = DUCKED; }
  };
  dz.audio?.addEventListener?.('volumechange', () => { if (guard) enforce(); });
  applyDuck = (busy) => {
    if (busy === ducked) return;
    ducked = busy;
    clearTimeout(release);
    if (busy) {
      if (guard) return; // déjà baissée : on continue de tenir
      const audio = dz.audio;
      restore = audio && audio.volume > DUCKED + 0.01 ? audio.volume : null;
      guard = setInterval(enforce, 100);
      if (restore != null) glide(DUCKED, DUCK_MS);
      return;
    }
    // On attend un instant avant de remonter : entre la fin de l'écoute et le début de la réponse, plus rien ne « tient »
    // pendant quelques dixièmes de seconde, et la musique ne doit pas faire un aller-retour.
    release = setTimeout(() => {
      clearInterval(guard); guard = 0;
      const audio = dz.audio;
      // Le volume rendu est le plus haut vu : celui d'avant nous, ou celui que le socle a remis entre-temps en fermant l'agent.
      const back = audio ? Math.max(restore ?? 0, audio.volume > DUCKED + 0.01 ? audio.volume : 0) : 0;
      restore = null;
      if (audio && back > audio.volume) glide(back, RAISE_MS);
    }, 450);
  };
  document.addEventListener('voice:state', (event) => holdMusic('voice', event.detail.state !== 'idle'));

  document.body.append(fichePanel());
  // La voix n'a plus de barre à elle : on lui parle par le bouton « agent Deezer » du socle (décision de Nicolas).
  if (dz.agent?.on) wireAgent(dz);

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

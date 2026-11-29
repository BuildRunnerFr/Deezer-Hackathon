// La voix dans la réplique de la web app Deezer (lot « voix », ticket #15).
//   setup(dz)        appelé une fois par le socle au démarrage : branche la voix sur le bouton « agent Deezer » (dz.agent),
//                    pose l'entrée « C'est qui ? » du menu « … » de chaque titre, et la fiche artiste.
//   mount(root, dz)  la page #/lot/voice : les mêmes fonctions, avec des raccourcis pour la démo.
// Aucun fichier du socle n'est modifié : tout passe par window.dz.
import { voice, trimWav, shortcut, speaksOfMood, closeTo, shortBio } from '/voice/voice.js';

const PARALLEL_HUM_SECONDS = 7; // au-delà, la prise part aussi tout de suite vers la reconnaissance d'air
// Un air de moins de 7 s ne suffit pas à la reconnaissance (mesuré par Nicolas : 2,9 à 4,6 s reçus, titres au hasard ;
// 13 s, trouvé à 0,97). L'arrêt automatique coupe à la première respiration : on redemande alors l'air, 11 s sans arrêt automatique.
// Retour d'Ethan : dire « c'est quoi ce son ? » puis fredonner d'un trait doit suffire. Dès 3,5 s d'air dans la première
// prise, on cherche tout de suite ; la seconde prise ne sert plus que si la phrase a été dite seule.
const HUM_MIN_SECONDS = 3.5, HUM_TAKE_MS = 11000, HUM_TIMEOUT_MS = 20000;
const wavSeconds = (wav) => Math.max(0, ((wav?.size || 0) - 44) / (24000 * 2));
// Volume de la musique pendant un échange avec la voix (0,25 laissait la musique trop présente) : elle glisse à 15 % en
// 0,3 s, et remonte en 0,6 s, 450 ms après la fin du dernier échange.
const DUCKED = 0.15, DUCK_MS = 300, RAISE_MS = 600, RELEASE_MS = 450;
const realClock = { now: () => performance.now(), every: (fn, ms) => setInterval(fn, ms), stopEvery: (id) => clearInterval(id), after: (fn, ms) => setTimeout(fn, ms), cancel: (id) => clearTimeout(id) };

/**
 * La musique tenue basse pendant les échanges avec la voix. Fabrique pure : elle ne connaît qu'un objet `audio`
 * (tout objet qui a un `volume` de 0 à 1 ; ici dz.audio, recopié par le socle sur le lecteur des morceaux complets)
 * et une horloge (`now`, `every`/`stopEvery`, `after`/`cancel`), ce qui la rend testable sous Node.
 *   hold(raison, vrai|faux)  la musique reste basse tant qu'une raison tient ('voice' : la voix écoute ou parle ;
 *                            'agent' : un échange est en cours ; 'answer-n' : une phrase dite après la fermeture de l'agent)
 *   onVolumeChange()         à brancher sur l'événement volumechange de l'audio
 * Le socle baisse lui aussi la musique à l'ouverture de l'agent et la remet à sa fermeture (dz.duck, qui ne compte pas
 * les demandes) : tant qu'une raison tient, un garde ramène le volume au niveau bas dès que quelqu'un le remonte, et
 * on rend à la fin le volume le plus haut qu'on a vu.
 */
export function makeDucker({ audio: source, clock = realClock, level = DUCKED, duckMs = DUCK_MS, raiseMs = RAISE_MS, releaseMs = RELEASE_MS } = {}) {
  const getAudio = typeof source === 'function' ? source : () => source;
  const above = (v) => v > level + 0.01;
  const reasons = new Set();
  let ducked = false, restore = null, guard = 0, release = 0, fade = 0, raising = null;
  const stopFade = () => { if (fade) clock.stopEvery(fade); fade = 0; raising = null; };
  // Glisse le volume vers `goal` en `ms` : un effet de baisse, pas une coupure.
  // En descente, si quelqu'un d'autre change le volume (le socle qui le remet en fermant l'agent), on s'arrête : le garde
  // note ce niveau comme celui à rendre et rebaisse. En montée, on va au bout : c'est le volume de l'auditeur qu'on rend,
  // et le fondu de la fiche « son trouvé » (qui part de 0) s'efface de lui-même dès qu'on écrit le volume.
  const glide = (goal, ms) => {
    stopFade();
    const audio = getAudio(); if (!audio) return;
    const from = audio.volume, t0 = clock.now(), down = goal < from;
    let last = from;
    if (!down) raising = goal;
    fade = clock.every(() => {
      if (down && Math.abs(audio.volume - last) > 0.003) { stopFade(); return; }
      const k = Math.min(1, (clock.now() - t0) / ms);
      audio.volume = last = Math.max(0, Math.min(1, from + (goal - from) * k));
      if (k >= 1) stopFade();
    }, 30);
  };
  const enforce = () => {
    const audio = getAudio();
    if (!fade && audio && above(audio.volume)) { restore = Math.max(restore ?? 0, audio.volume); audio.volume = level; }
  };
  const apply = (busy) => {
    if (busy === ducked) return;
    ducked = busy;
    if (release) { clock.cancel(release); release = 0; }
    if (busy) {
      if (guard) return; // déjà baissée (la remontée n'était pas partie) : on continue de tenir
      const audio = getAudio();
      // Rebaissée pendant une remontée : le volume à rendre est le but de la remontée, pas le niveau atteint à mi-chemin.
      const pending = raising;
      const current = audio && above(audio.volume) ? audio.volume : null;
      restore = pending == null && current == null ? null : Math.max(pending ?? 0, current ?? 0);
      guard = clock.every(enforce, 100);
      if (current != null) glide(level, duckMs); else stopFade();
      return;
    }
    // On attend un instant avant de remonter : entre la fin de l'écoute et le début de la réponse, plus rien ne « tient »
    // pendant quelques dixièmes de seconde, et la musique ne doit pas faire un aller-retour.
    release = clock.after(() => {
      release = 0;
      clock.stopEvery(guard); guard = 0;
      const audio = getAudio();
      // Le volume rendu est le plus haut vu : celui d'avant nous, ou celui que le socle a remis entre-temps en fermant l'agent.
      const back = audio ? Math.max(restore ?? 0, above(audio.volume) ? audio.volume : 0) : 0;
      restore = null;
      if (audio && back > audio.volume) glide(back, raiseMs);
    }, releaseMs);
  };
  return {
    hold(reason, on) { if (on) reasons.add(reason); else reasons.delete(reason); apply(reasons.size > 0); },
    onVolumeChange() { if (guard) enforce(); },
    get reasons() { return [...reasons]; },
    get ducked() { return ducked; },
  };
}

let musicAudio = () => null; // dz.audio, posé par setup
/** La musique de la réplique (exportée pour les tests : `music.reasons` dit ce qui la tient basse). */
export const music = makeDucker({ audio: () => musicAudio() });
const holdMusic = (reason, on) => music.hold(reason, on);
let holdSeq = 0;
/**
 * Tient la musique basse jusqu'à l'appel de la fonction rendue (sans effet au second appel), et 60 s au plus : pour une
 * phrase dite après la fermeture de l'agent (son trouvé, fiche), sans que la musique remonte entre la fermeture et la voix.
 */
function keepMusicLow(maxMs = 60000) {
  const reason = `answer-${++holdSeq}`;
  holdMusic(reason, true);
  let timer = 0;
  const letGo = () => { clearTimeout(timer); holdMusic(reason, false); };
  timer = setTimeout(letGo, maxMs);
  return letGo;
}

const DEMO_ARTIST = { id: 121890, name: 'Eduardo Gudin' }; // l'artiste underground du trajet du pitch (étape 3)
let ready = null;

const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
// Sous 100 000, le nombre exact (« 1 686 fans ») : arrondi à « 2 k », il contredisait la phrase dite juste à côté (revue de Nicolas).
const fans = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} M de fans` : n >= 1e5 ? `${Math.round(n / 1000)} k fans` : `${String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ' ')} fans`);
const emit = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));

let closeFiche = () => {};

// --- Conseil : des titres proposés selon les goûts de l'auditeur, chacun avec sa raison ---
let closeConseil = () => {};
// Une demande peut être longue à dire : 30 s au plus (retour d'Ethan : coupé à 14 s en pleine phrase). « Terminer » coupe avant.
const LISTEN_MAX_MS = 30000;
const SUGGEST_TIMEOUT_MS = 15000;
const JOURNEY_HINT = /\b(?:pars de|partir de|je finis|finir en|finis en|en passant par|rejoins|jusqu)/i;
const ADVICE_HINT = /\b(?:propose|conseill|d[ée]couvr|mon style|recommand|sugg[èe]r)/i;
/**
 * Les goûts avec les titres aimés et les playlists. Tant que personne n'est connecté à Deezer, ce sont ceux du profil
 * de démo ; s'ils ne sont pas déjà dans voice.tastes(), on les lit dans le même fichier.
 */
export async function fullTastes(fetcher = fetch) {
  const tastes = (await voice.tastes().catch(() => null)) || {};
  if (tastes.likes?.length || (tastes.source && tastes.source !== 'demo')) return tastes;
  try {
    const demo = await fetcher('/voice/gouts-demo.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null));
    return { ...tastes, likes: Array.isArray(demo?.likes) ? demo.likes.slice(0, 300) : [], playlists: Array.isArray(demo?.playlists) ? demo.playlists.slice(0, 20) : [] };
  } catch { return tastes; }
}
/** Demande au serveur des titres pour cette personne : { title, why, tracks: [{ id, title, artist, album, why }] }. */
export async function suggestTracks(text, envie, tastes, fetcher = fetch) {
  const response = await fetcher('/api/voice/suggest', {
    method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, envie: envie || null, tastes: tastes || {} }), signal: AbortSignal.timeout(SUGGEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error('suggest_failed');
  const found = await response.json();
  return { title: String(found?.title || 'Pour toi'), why: String(found?.why || ''), source: String(found?.source || ''), tracks: Array.isArray(found?.tracks) ? found.tracks.filter((t) => t?.id && t?.title) : [] };
}
// La page n'affiche que des images servies par elle-même : celles de Deezer passent par le relais du socle (dz.data.img).
const picture = (dz, url) => (typeof dz.data?.img === 'function' ? dz.data.img(url) : url);
/** Le panneau des propositions : la raison d'ensemble, puis chaque titre avec la sienne ; écouter le tout, ou en faire une playlist. */
function conseilPanel(dz) {
  const panel = el('aside', 'vx-conseil'); panel.hidden = true; panel.tabIndex = -1;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'false'); panel.setAttribute('aria-label', 'Propositions pour toi');
  const close = el('button', 'vx-fiche__close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Fermer les propositions');
  const eyebrow = el('p', 'vx-fiche__eyebrow', 'Pour toi · selon tes goûts'), title = el('h2', 'vx-conseil__title'), why = el('p', 'vx-fiche__bio');
  const list = el('ol', 'vx-conseil__list'), actions = el('div', 'vx-conseil__actions');
  const playAll = el('button', 'vx-conseil__btn', 'Tout écouter'); playAll.type = 'button';
  const save = el('button', 'vx-conseil__btn vx-conseil__btn--ghost', 'Enregistrer la playlist'); save.type = 'button';
  actions.append(playAll, save); panel.append(close, eyebrow, title, why, list, actions);
  let current = null;
  const shut = () => { if (panel.hidden) return; panel.hidden = true; delete panel.dataset.open; };
  close.addEventListener('click', shut);
  panel.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.stopPropagation(); shut(); } });
  let conseilPage = location.hash.split('?')[0];
  window.addEventListener('hashchange', () => { const next = location.hash.split('?')[0]; if (next !== conseilPage) { conseilPage = next; shut(); } });
  playAll.addEventListener('click', () => { if (current?.tracks.length) dz.play(current.tracks[0], current.tracks, 0); });
  save.addEventListener('click', () => {
    if (!current?.tracks.length || !dz.playlists?.create) return;
    const { id } = dz.playlists.create({ title: current.title, tracks: current.tracks, sub: current.why, kind: 'playlist' });
    shut(); dz.playlists.open?.(id);
  });
  document.addEventListener('conseil:open', (event) => {
    current = event.detail; closeFiche();
    // Le surtitre dit d'où viennent les titres : ses goûts, les playlists des auditeurs Deezer, ou la recherche.
    eyebrow.textContent = current.source === 'playlists' ? 'Thème · d’après les playlists des auditeurs Deezer' : current.source === 'recherche' ? 'Thème · les plus écoutés sur Deezer' : 'Pour toi · selon tes goûts';
    title.textContent = current.title; why.textContent = current.why;
    list.replaceChildren(...current.tracks.map((track, index) => {
      const row = el('li', 'vx-conseil__row'), button = el('button', 'vx-conseil__play'); button.type = 'button';
      button.setAttribute('aria-label', `Écouter ${track.title}, de ${track.artist?.name || ''}`);
      const cover = el('img', 'vx-conseil__cover'); cover.alt = ''; cover.loading = 'lazy';
      const src = track.album?.cover_medium || track.album?.cover_small || track.album?.cover || '';
      if (/^https:\/\//.test(src)) cover.src = picture(dz, src); else cover.hidden = true;
      const text = el('span', 'vx-conseil__text');
      text.append(el('span', 'vx-conseil__name', track.title), el('span', 'vx-conseil__artist', track.artist?.name || ''), el('span', 'vx-conseil__why', track.why || ''));
      button.append(cover, text); button.addEventListener('click', () => dz.play(track, current.tracks, index));
      row.append(button); return row;
    }));
    panel.hidden = false; panel.dataset.open = 'true';
    void complete(current);
  });
  // Les titres tirés de la carte n'ont ni pochette ni durée : on les complète un par un par le relais du socle (qui garde
  // ses réponses), sans bloquer l'affichage. L'objet du titre est complété sur place : la lecture en profite aussi.
  const complete = async (shown) => {
    for (const [index, track] of shown.tracks.entries()) {
      if (shown !== current || panel.hidden) return;
      if (track.album?.cover_medium) continue;
      try {
        const full = await dz.data.api(`track/${track.id}`);
        if (!full?.album) continue;
        track.album = { ...full.album, ...track.album, cover_medium: full.album.cover_medium, cover_small: full.album.cover_small, cover: full.album.cover, cover_big: full.album.cover_big };
        track.duration ??= full.duration; track.preview ??= full.preview; track.rank ??= full.rank;
        const cover = list.children[index]?.querySelector('.vx-conseil__cover');
        if (cover && shown === current && /^https:\/\//.test(track.album.cover_medium || '')) { cover.src = picture(dz, track.album.cover_medium); cover.hidden = false; }
      } catch { /* quota ou réseau : la ligne reste sans pochette */ }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  };
  closeConseil = shut;
  return panel;
}
function fichePanel() {
  // Un panneau non modal : la page reste utilisable derrière. Il porte le nom de l'artiste comme titre, prend le focus à
  // l'ouverture pour qu'un lecteur d'écran l'annonce, se ferme par × ou Échap, et rend le focus là où il était.
  const panel = el('aside', 'vx-fiche');
  panel.hidden = true; panel.tabIndex = -1;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'false');
  const close = el('button', 'vx-fiche__close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Fermer la fiche');
  const eyebrow = el('p', 'vx-fiche__eyebrow'), name = el('h2', 'vx-fiche__name'), bio = el('p', 'vx-fiche__bio');
  name.id = 'vx-fiche-name'; bio.id = 'vx-fiche-bio';
  panel.setAttribute('aria-labelledby', name.id); panel.setAttribute('aria-describedby', bio.id);
  const chips = el('div', 'vx-fiche__chips'), why = el('p', 'vx-fiche__why'), sources = el('p', 'vx-fiche__sources');
  panel.append(close, eyebrow, name, bio, why, chips, sources);
  let before = null; // l'élément qui avait le focus avant l'ouverture
  const shut = () => {
    if (panel.hidden) return;
    ficheRun++; // une fiche encore en route (cestQui) ne s'affichera ni ne parlera plus
    if (panel.dataset.speaking) voice.stop(); // on ne coupe la voix que si c'est la fiche qui parle (pas une écoute en cours)
    const hadFocus = panel.contains(document.activeElement);
    panel.hidden = true; delete panel.dataset.open; delete panel.dataset.speaking;
    if (hadFocus && before?.isConnected) before.focus?.({ preventScroll: true });
    before = null;
  };
  closeFiche = shut;
  close.addEventListener('click', shut);
  // Échap ferme la fiche, sauf quand le rideau de l'agent est ouvert : Échap le ferme lui, une chose à la fois.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden && !document.body.classList.contains('agent-open')) shut();
  });
  // La fiche appartient à la page où on l'a ouverte : en changeant de page, elle se ferme et la voix se tait.
  // Seulement quand on change vraiment de page : une page qui met à jour ses paramètres (« #/voyage?… ») ne ferme pas la fiche qu'elle vient d'ouvrir.
  let pageNow = location.hash.split('?')[0];
  window.addEventListener('hashchange', () => { const next = location.hash.split('?')[0]; if (next !== pageNow) { pageNow = next; shut(); } });
  document.addEventListener('fiche:open', (event) => {
    closeConseil();
    const { fiche, why: reason } = event.detail;
    const links = fiche.sources || [];
    const byDeezer = links.some((url) => url.includes('deezer.com/artist'));
    // Surtitre : d'où vient le texte quand c'est Deezer, puis le pays. « Humain vérifié » n'apprenait rien à l'auditeur.
    eyebrow.textContent = [fiche.catalog ? 'Catalogue Deezer' : byDeezer ? 'Biographie Deezer' : '', fiche.country].filter(Boolean).join(' · ') || 'Artiste';
    // Sur la page du voyage, la fiche se range à gauche, sur la carte : à droite elle recouvrait « Voir la playlist » et la liste.
    if (location.hash.startsWith('#/voyage')) panel.dataset.side = 'left'; else delete panel.dataset.side;
    name.textContent = fiche.name; bio.textContent = fiche.bio20s;
    why.textContent = reason || ''; why.hidden = !reason;
    const facts = fiche.facts || {};
    chips.replaceChildren(...[...(facts.genres || []).slice(0, 2), facts.fans != null ? fans(facts.fans) : null, ...(facts.related || []).slice(0, 2).map((a) => closeTo(a.name))].filter(Boolean).map((t) => el('span', 'vx-chip', t)));
    if (fiche.catalog || !links.length) sources.replaceChildren('Source : catalogue Deezer, pas de biographie vérifiée');
    else sources.replaceChildren(...links.flatMap((url, i) => { const a = el('a', null, new URL(url).host.replace(/^www\./, '')); a.href = url; a.target = '_blank'; a.rel = 'noreferrer'; return i ? [' · ', a] : ['Sources : ', a]; }));
    if (panel.hidden) before = document.activeElement;
    panel.hidden = false; panel.dataset.open = fiche.artistId; panel.dataset.speaking = 'true';
    if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  });
  document.addEventListener('fiche:close', () => { delete panel.dataset.speaking; });
  return panel;
}

// Chaque demande de fiche, et chaque ouverture de l'agent, prend un numéro : une fiche qui arrive après une demande plus
// récente (ou après que l'utilisateur a rouvert l'agent pour parler) n'est ni montrée ni dite, sans couper son micro.
let ficheRun = 0;

/** Lit la fiche d'un artiste ; dit pourquoi quand il n'y en a pas (artiste non vérifiable, ou source indisponible). */
async function cestQui(artistId, { why } = {}) {
  const mine = ++ficheRun;
  const letGo = keepMusicLow(); // la musique ne remonte pas pendant qu'on cherche la fiche, puis qu'on la lit
  // La fiche fermée (×, Échap, changement de page) pendant que sa phrase se prépare chez le serveur : voice.stop() ne
  // peut rien encore, la voix n'est pas partie. On la coupe dès qu'elle part, sauf si l'agent écoute (on ne lui coupe
  // pas le micro). `speaking` n'est posé qu'après l'événement : d'où le setTimeout.
  const cutIfStale = (event) => {
    if (event.detail?.state === 'speaking' && mine !== ficheRun && !document.body.classList.contains('agent-open')) setTimeout(() => voice.stop(), 0);
  };
  document.addEventListener('voice:state', cutIfStale);
  try {
    const found = await voice.fiche(artistId);
    if (mine !== ficheRun) return found;
    if (!found) {
      const sorry = 'Je ne trouve pas de source fiable sur cet artiste, alors je préfère ne rien inventer.';
      await voice.say(sorry).catch(() => toast(sorry));
      return null;
    }
    // Même enchaînement que voice.openFiche, avec le contrôle ci-dessus entre la recherche et la parole.
    emit('fiche:open', { fiche: found, why: why || null });
    // La fiche reste affichée si la voix ne part pas, et on le dit : un silence sans explication ne se diagnostique pas.
    try { await voice.say(why ? `${shortBio(found.bio20s)} ${why}` : shortBio(found.bio20s)); }
    catch (error) { if (mine === ficheRun) toast(error?.name === 'NotAllowedError' ? 'Le navigateur bloque le son : clique dans la page, puis redemande.' : 'La voix n’a pas pu lire la fiche. Elle reste affichée.'); }
    finally { emit('fiche:close', { artistId: String(artistId) }); }
    return found;
  } catch { toast('La fiche est indisponible pour le moment.'); return null; } finally { document.removeEventListener('voice:state', cutIfStale); letGo(); }
}

let toastTimer = 0;
function toast(text, ms = 4000) {
  let node = document.querySelector('.vx-toast');
  if (!node) { node = el('p', 'vx-toast'); node.setAttribute('role', 'status'); document.body.append(node); }
  node.textContent = text; node.dataset.show = 'true';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { delete node.dataset.show; }, ms);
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
async function cestQuiPanelOnly(artistId, still) {
  try {
    const found = await voice.fiche(artistId);
    if (found && still()) { emit('fiche:open', { fiche: found, why: null }); emit('fiche:close', { artistId: String(artistId) }); }
  } catch { /* la réponse parlée suffit */ }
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
  // 20 s au plus : la route peut attendre ses propres fournisseurs bien plus longtemps, et la barre resterait sur « je cherche ».
  const response = await fetch('/api/hum', { method: 'POST', body: form, credentials: 'same-origin', headers: csrf ? { 'X-CSRF-Token': csrf } : {}, signal: AbortSignal.timeout(HUM_TIMEOUT_MS) });
  if (!response.ok) throw new Error('hum_failed');
  const { candidates, found } = normalizeResponse(await response.json());
  const tracks = await toTracks(candidates, socleTrack, dz);
  // La route peut rendre des pistes faibles avec found: false : on les montre, mais on ne les annonce pas comme sûres.
  tracks.sure = found !== false;
  return tracks;
}

// Candidats du lot fredonnement → titres du socle. `_hum` garde le candidat d'origine (même convention que /hum/hum.js).
const toTracks = (candidates, socleTrack, dz) => Promise.all(candidates.map(async (c) => ({ ...(await socleTrack(c, dz)), confidence: c.confidence, _hum: c })));

// La fiche « son trouvé » du socle (js/found.js) est-elle encore à l'écran ? Elle perd `is-in` dès qu'on la ferme.
const foundOnScreen = () => Boolean(document.querySelector('.tr-overlay.is-in'));
// Une phrase dite sans barre d'agent pour l'afficher : si la voix est en panne, elle s'affiche en bas de l'écran.
const sayOrToast = (text) => voice.say(text).catch(() => toast(text));
let refineRun = 0;

/**
 * « Préciser » sur la fiche « son trouvé » : on dit ce qui cloche (« non, plutôt funk », « c'était plus ancien »),
 * le lot fredonnement resserre la recherche (POST /api/hum/refine) et la fiche se met à jour. Si la fiche a été fermée,
 * ou l'agent rouvert, avant la réponse, la réponse est oubliée (sinon la fiche revenait toute seule).
 */
async function refineByVoice(candidates, dz) {
  const mine = ++refineRun;
  const still = () => mine === refineRun && foundOnScreen();
  const letGo = keepMusicLow(); // de l'écoute à la phrase dite, recherche comprise
  // La phrase de fin n'est pas attendue (le micro de la fiche s'éteint dès la réponse), mais la musique reste basse jusqu'à sa fin.
  let handedOff = false;
  const speak = (text) => { handedOff = true; sayOrToast(text).finally(letGo); };
  try {
    const heard = await voice.listen({ autoStop: true, maxMs: 9000, onLevel: (v) => dz.agent.level(Math.min(1, v * 2)) });
    if (!still()) return;
    if (!heard.text) return speak('Je n’ai rien entendu. Rappuie sur Préciser et dis-moi le style ou l’époque.');
    const [{ normalizeResponse }, { socleTrack }] = await Promise.all([import('/hum/audio.js'), import('/hum/lecture.js')]);
    const before = candidates.map((t) => t._hum || { trackId: String(t.id), title: t.title, artist: t.artist?.name || '', artistId: t.artist?.id != null ? String(t.artist.id) : undefined, confidence: Number(t.confidence) || 0, source: 'acr' });
    const csrf = await fetch('/api/session', { credentials: 'same-origin' }).then((r) => r.json()).then((s) => s.csrf).catch(() => '');
    const response = await fetch('/api/hum/refine', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) }, body: JSON.stringify({ text: heard.text, candidates: before }) });
    if (!response.ok) throw new Error('refine_failed');
    const data = await response.json();
    const tracks = await toTracks(normalizeResponse(data).candidates, socleTrack, dz);
    if (!still()) return;
    if (!tracks.length) return speak('Même avec ça, je ne trouve pas. Refredonne-le-moi ?');
    dz.agent.found(tracks.length > 1 ? tracks : tracks[0]);
    const first = tracks[0];
    speak(typeof data.why === 'string' && data.why ? data.why : `Alors c’est peut-être ${first.title}, de ${first.artist?.name}.`);
  } catch (error) {
    if (mine === refineRun) speak(error?.name === 'NotAllowedError' ? 'Autorise le micro dans le navigateur, puis rappuie sur Préciser.' : 'La recherche ne répond pas. Réessaie.');
  } finally { if (!handedOff) letGo(); }
}

/**
 * Le bouton « agent Deezer » du socle (dz.agent) est l'entrée unique de la voix : un appui ouvre le rideau, on écoute
 * jusqu'au silence, le modèle choisit l'outil. Un air sans paroles, ou une demande de fredonnement, part au lot
 * fredonnement par l'événement `agent:hum` avec l'enregistrement ({ wav, text, words, speechEnd }).
 *
 * Fins de parcours : chaque échange porte un numéro (`run`), que la fermeture du rideau fait avancer. Une réponse qui
 * arrive pour un échange fermé est oubliée. La musique reste basse ('agent') de l'ouverture jusqu'à la fin de l'échange,
 * attendue en entier (y compris la seconde prise du fredonnement). Une phrase de l'agent (`reply`) reste affichée dans
 * le rideau pendant qu'elle est dite, puis le rideau se ferme ; si la voix est en panne, elle reste affichée.
 * Exporté pour les tests.
 */
export function wireAgent(dz) {
  let run = 0;
  const hum = async (heard, still, reply) => {
    if (wavSeconds(heard.wav) - (heard.speechEnd || 0) < HUM_MIN_SECONDS) {
      // Pas assez d'air dans la première prise (une phrase seule, ou un air coupé à la première respiration) :
      // on l'enregistre à part, sans arrêt automatique. « J'ai fini » ou Entrée coupe plus tôt.
      dz.agent.state('ecoute', 'Vas-y, fredonne une dizaine de secondes.');
      const take = await voice.listen({ maxMs: HUM_TAKE_MS, transcribe: false, onLevel: (v) => dz.agent.level(Math.min(1, v * 2)) });
      if (!still()) return;
      heard = { text: heard.text, words: heard.words, wav: take.wav, speechEnd: 0, early: null };
    }
    dz.agent.state('cherche', heard.text || '♪ …');
    // Le lot fredonnement peut prendre la main : s'il écoute `agent:hum` et appelle preventDefault(), on s'arrête là.
    const event = new CustomEvent('agent:hum', { cancelable: true, detail: { wav: heard.wav, text: heard.text, words: heard.words, speechEnd: heard.speechEnd } });
    if (!window.dispatchEvent(event)) return;
    let found;
    try {
      // La recherche lancée pendant la transcription n'est gardée que pour un air sans phrase devant : sinon la voix
      // parlée se mêle à l'air, et on cherche sur l'air seul, coupé à la fin du dernier mot.
      // Une réponse anticipée arrivée, même vide, n'est pas redemandée : chaque recherche coûte jusqu'à trois appels
      // au service de reconnaissance, dont le quota est serré. On ne relance que si elle a échoué (null).
      const early = heard.speechEnd < 1 && heard.early ? await heard.early.catch(() => null) : null;
      found = early ?? await recognise(heard, dz);
    } catch {
      if (still()) await reply('La recherche par fredonnement ne répond pas. Réessaie dans un instant.');
      return;
    }
    if (!still()) return;
    // Rien de reconnu : on ne pose pas de question à laquelle personne n'écoute, on dit quoi faire.
    if (!found.length) return reply('Je ne trouve pas. Rappuie et fredonne-le un peu plus longtemps.');
    // dz.agent.found ferme le rideau (et rend la raison 'agent') : on tient la musique jusqu'à la fin de la phrase.
    const letGo = keepMusicLow();
    dz.agent.found(found.length > 1 ? found : found[0]);
    const first = found[0];
    voice.say(found.sure === false ? `Je ne suis pas sûre. ${found.length > 1 ? `J’ai ${found.length} pistes, regarde si c’est l’une d’elles.` : `Regarde si c’est ${first.title}, de ${first.artist?.name}.`}`
      : found.length > 1 ? `J’ai ${found.length} pistes. La première : ${first.title}, de ${first.artist?.name}.` : `Je crois que c’est ${first.title}, de ${first.artist?.name}.`).catch(() => {}).finally(letGo);
  };
  // Retrouver un titre par ses paroles : la route « préciser » du lot fredonnement cherche par le texte seul.
  const byLyrics = async (lyrics, still, reply, heard) => {
    dz.agent.state('cherche', lyrics);
    let tracks = [], why = '';
    try {
      const [{ normalizeResponse }, { socleTrack }] = await Promise.all([import('/hum/audio.js'), import('/hum/lecture.js')]);
      const response = await fetch('/api/hum/refine', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '', lyrics, candidates: [] }), signal: AbortSignal.timeout(HUM_TIMEOUT_MS) }); // champ `lyrics` : `text` est une précision (« plutôt funk »), pas des paroles
      if (!response.ok) throw new Error('refine_failed');
      const data = await response.json();
      const shaped = normalizeResponse(data);
      tracks = await toTracks(shaped.candidates, socleTrack, dz);
      tracks.sure = shaped.found !== false && data.found !== false;
      why = typeof data.why === 'string' ? data.why : '';
    } catch {
      if (still()) await reply('La recherche par les paroles ne répond pas. Réessaie dans un instant.');
      return;
    }
    if (!still()) return;
    // Rien par les paroles : si un air a été capté (assez long), on le cherche par la mélodie avant de renoncer.
    if (!tracks.length && heard?.wav && wavSeconds(heard.wav) >= HUM_MIN_SECONDS) return await hum({ ...heard, speechEnd: 0 }, still, reply);
    if (!tracks.length) return reply('Je ne reconnais pas ces paroles. Rappuie et fredonne l’air, ou redis-en un peu plus.');
    const letGo = keepMusicLow();
    dz.agent.found(tracks.length > 1 ? tracks : tracks[0]);
    const first = tracks[0];
    voice.say(tracks.sure === false ? `Je ne suis pas sûre. Regarde si c’est ${first.title}, de ${first.artist?.name}.` : why || (tracks.length > 1 ? `J’ai ${tracks.length} pistes. La première : ${first.title}, de ${first.artist?.name}.` : `Je crois que c’est ${first.title}, de ${first.artist?.name}.`)).catch(() => {}).finally(letGo);
  };
  dz.agent.on('close', () => { run++; voice.stop(); holdMusic('agent', false); });
  // Page du voyage : le rideau se ferme et c'est son agent qui répond, à voix haute seulement. Ce qu'il dit s'affiche en
  // bas de l'écran sous la phrase entendue, le temps de le lire (sinon une phrase mal comprise finissait en silence,
  // revue de Nicolas, #15). Pas pendant une fiche : elle affiche déjà ce qui est lu.
  const toVoyageAgent = async (text) => {
    dz.agent.close();
    const mine = run;
    const show = (event) => { if (mine === run && !document.querySelector('.vx-fiche[data-speaking]')) toast(`« ${text} » ${event.detail.text}`, Math.max(5000, (text.length + event.detail.text.length) * 80)); };
    document.addEventListener('voice:say', show);
    try { return await window.agentVoyage.send(text); } finally { document.removeEventListener('voice:say', show); }
  };
  // « J'ai fini » (ou Entrée) pendant l'écoute : on coupe le micro tout de suite, sans attendre le silence, et la suite s'enchaîne.
  dz.agent.on('done', () => voice.stop());
  dz.agent.on('refine', (track, candidates) => refineByVoice(candidates?.length ? candidates : [track], dz));
  dz.agent.on('open', async () => {
    const mine = ++run;
    const still = () => mine === run;
    // Dit la phrase en la laissant affichée, puis ferme le rideau ; voix en panne : la phrase reste affichée.
    const reply = async (text) => {
      dz.agent.state('parle', text);
      try { await voice.say(text); } catch { return; }
      if (still()) dz.agent.close();
    };
    ficheRun++; refineRun++; // une fiche ou une précision encore en route ne parlera pas par-dessus ce qu'on va dire
    closeFiche(); closeConseil(); // le rideau, la fiche artiste et les propositions occupent le même coin de l'écran
    holdMusic('agent', true); // baissée pour tout l'échange : écoute, réflexion, réponse
    try {
      dz.agent.state('ecoute');
      // Une prise longue est sans doute un air fredonné : on l'envoie à la reconnaissance pendant la transcription, au lieu
      // d'attendre l'une puis l'autre (jusqu'à 13 s d'attente mesurées par Nicolas). Une phrase courte ne déclenche rien.
      let early = null;
      // Seulement pour un air sans paroles : une longue phrase parlée ne doit pas coûter un appel au service de reconnaissance.
      const onWav = (wav, soFar) => {
        if (!still() || soFar || wav.size <= 44 + PARALLEL_HUM_SECONDS * 24000 * 2) return;
        early = recognise({ wav, speechEnd: 0 }, dz); early.catch(() => {});
      };
      const heard = await voice.listen({ autoStop: true, maxMs: LISTEN_MAX_MS, onWav, onLevel: (v) => dz.agent.level(Math.min(1, v * 2)) });
      heard.early = early;
      if (!still()) return;
      // `return await` partout : sans lui, le `finally` rendait la musique dès le début de la suite (seconde prise,
      // recherche), et une erreur de la suite échappait au `catch`.
      // « J'ai fini » ou une fermeture pendant l'ouverture du micro : l'écoute est annulée, ce n'est pas « rien entendu ».
      if (heard.cancelled) { if (still()) dz.agent.close(); return; }
      if (!heard.text) return await hum(heard, still, reply); // rien de dit : c'est un air
      dz.agent.state('parle', heard.text);
      // Sur la page du voyage, une phrase sans humeur va droit à son agent : c'est rapide, et c'est le parcours de la démo.
      // Une phrase d'humeur (« j'ai le moral à zéro ») passe d'abord par le modèle : la carte ne connaît que des styles.
      const onVoyage = location.hash.startsWith('#/voyage') && Boolean(window.agentVoyage?.send);
      const current = dz.current?.();
      // Les demandes sans ambiguïté (« c'est qui ? », « donne-moi plus d'infos sur celui qui chante ») sont reconnues sur
      // place, sans modèle. Sur la page du voyage, on remet alors à son agent la question toute simple : c'est lui qui
      // sait de quel artiste du trajet on parle. Avant, une tournure qu'il ne connaissait pas attendait le modèle, et
      // repartait en voyage quand le modèle tardait (retour de Titouan).
      const quick = shortcut(heard.text, Boolean(current));
      if (onVoyage && quick?.intent.intent === 'fiche') { dz.agent.close(); return window.agentVoyage.send('C’est qui ?'); }
      // Sur la page du voyage, un trajet dit en clair (« je pars de… », « jusqu'à… ») ou une humeur part droit à son agent,
      // qui confie les humeurs au lot humeur et dessine sur la galaxie. Le reste passe par le modèle : « fais-moi une
      // playlist avec les Disney » n'est pas un voyage (retour d'Ethan : la page répondait en parlant de jazz).
      if (onVoyage && (JOURNEY_HINT.test(heard.text) || speaksOfMood(heard.text)) && !ADVICE_HINT.test(heard.text)) return await toVoyageAgent(heard.text);
      const context = current ? { current: { title: current.title, artist: current.artist?.name, artistId: current.artist?.id } } : undefined;
      // Les deux phrases de la démo sont reconnues sur place, sans attendre le modèle (une seconde de gagnée).
      const understood = quick || await voice.understand(heard.text, { context, tastes: await fullTastes().catch(() => undefined) });
      if (!still()) return;
      window.dispatchEvent(new CustomEvent('voice:intent', { detail: { text: heard.text, understood } }));
      let intent = understood?.intent;
      // Sur la page du voyage : un trajet, la fiche et le « pourquoi » reviennent à son agent (il sait de quel voyage on
      // parle) ; sans réponse du modèle aussi. Propositions, questions, fredonnement et ouverture de page restent ici.
      if (onVoyage && (!intent || ['plan', 'fiche', 'why'].includes(intent.intent))) return await toVoyageAgent(heard.text);
      if (!intent) return await reply('Je n’ai pas pu réfléchir à ta phrase. Réessaie.');
      // Des paroles chantées ou citées (« sous les néons de la gare, je compte les trains… ») : recherche par les paroles, sans
      // redemander un air. Demande de Titouan (#15) : ces phrases partaient en voyage.
      if (intent.intent === 'hum' && intent.lyrics) return await byLyrics(intent.lyrics, still, reply, heard);
      if (intent.intent === 'hum') return await hum(heard, still, reply);
      if (intent.intent === 'ouvrir') { dz.agent.close(); return dz.navigate(`#/${intent.page}`); }
      if (intent.intent === 'plan') {
        if (!intent.mood) { dz.agent.close(); return await toVoyage(heard.text, dz); }
        // Humeur. Trois issues, dans l'ordre : le lot humeur (#28) prend la main en écoutant `agent:mood`
        // (preventDefault) ; sinon, si sa route répond sur ce poste, on ouvre sa page avec la phrase : il note chaque
        // titre du triste au joyeux et du calme à l'énergique, c'est plus juste qu'un genre ; sinon le voyage reçoit la
        // phrase réécrite avec les zones choisies par la table, que son analyse comprend à coup sûr.
        const tastes = await voice.tastes().catch(() => null);
        if (!still()) return;
        const event = new CustomEvent('agent:mood', { cancelable: true, detail: { text: heard.text, plan: intent, tastes } });
        if (!window.dispatchEvent(event)) { dz.agent.close(); return; }
        // Demande d'Ethan (28 nov., 22 h 40) : une playlist d'humeur se dessine sur la galaxie, comme tout voyage, et
        // n'ouvre pas la page du lot humeur. Depuis le 29 nov., la page du voyage confie elle-même les phrases d'humeur
        // au lot humeur (/api/mood/plan, demande de Titouan) et trace ses titres sur la galaxie : on lui remet donc la
        // phrase telle quelle. Si cette route ne répond pas, son agent redemande au modèle, qui rend nos zones.
        dz.agent.close();
        return await toVoyage(heard.text, dz);
      }
      // « Propose-moi des sons » : des titres choisis d'après ses goûts, la raison dite et affichée pour chacun.
      // Le modèle range parfois « fais-moi une playlist : je pars de Paris, je finis en samba… » dans les conseils.
      // Dès qu'un départ ou une arrivée est dit, c'est un voyage : l'agent du trajet comprend la phrase telle quelle.
      if (intent.intent === 'conseil' && JOURNEY_HINT.test(heard.text)) { dz.agent.close(); return await toVoyage(heard.text, dz); }
      if (intent.intent === 'conseil') {
        dz.agent.state('cherche', heard.text);
        const tastes = await fullTastes();
        let found = null;
        try { found = await suggestTracks(heard.text, intent.envie, tastes); } catch { /* dit juste après */ }
        if (!still()) return;
        if (!found?.tracks.length) return await reply('Je n’arrive pas à te préparer des propositions pour le moment. Réessaie dans un instant.');
        const letGo = keepMusicLow(); // le rideau se ferme : la musique reste basse jusqu'à la fin de la phrase
        dz.agent.close();
        emit('conseil:open', found);
        // À l'oreille : le début de la raison (ses goûts, puis la proposition), une quinzaine de secondes au plus. Le panneau la montre en entier.
        voice.say(shortBio(found.why, 260) || `Voici ${found.tracks.length} titres pour toi.`).catch(() => {}).finally(letGo);
        return;
      }
      if (intent.intent === 'fiche') {
        if (!current?.artist?.id) return await reply('Lance un titre, puis redemande-moi qui c’est.');
        dz.agent.close();
        return await cestQui(current.artist.id);
      }
      if (intent.intent === 'why') { dz.agent.close(); return; } // lot trajet, par voice:intent
      // Artiste connu du seul catalogue (ni Wikipédia ni MusicBrainz) : si Deezer publie sa biographie, on la récupère
      // avec le compte connecté, le serveur la garde, et on repose la question pour une vraie réponse.
      if (intent.intent === 'question' && intent.artistId && intent.verified === false) {
        const bio = await voice.deezerBio(intent.artistId).catch(() => null);
        if (!still()) return;
        // Seulement s'il y a une vraie biographie : des chiffres du catalogue ne changeraient pas la réponse déjà faite.
        const again = bio && !bio.catalog ? await voice.understand(heard.text, { context }) : null;
        if (!still()) return;
        if (again?.intent?.intent === 'question' && again.intent.answer) intent = again.intent;
      }
      if (intent.intent === 'question' && intent.artistId) cestQuiPanelOnly(intent.artistId, still);
      // Le modèle n'a rien choisi et rien dit (« inconnu ») : on le dit, au lieu de fermer le rideau en silence.
      const answer = (intent.intent === 'question' ? intent.answer || 'Je ne sais pas.' : understood.say) || 'Je n’ai pas compris. Redis-le autrement ?';
      await reply(answer);
    } catch (error) {
      if (still()) dz.agent.state('parle', error?.name === 'NotAllowedError' ? 'Autorise le micro dans le navigateur, puis rappuie.' : 'La voix est indisponible pour le moment.');
    } finally { if (still()) holdMusic('agent', false); }
  });
}

export function setup(dz = window.dz) {
  if (ready) return ready;
  const link = el('link'); link.rel = 'stylesheet'; link.href = '/voice/socle.css'; document.head.append(link);

  // La musique baisse pendant que la voix écoute, réfléchit ou parle, puis revient à son volume (voir makeDucker).
  // On ne s'appuie pas sur dz.duck : il ne compte pas les demandes, et le socle l'appelle lui-même à l'ouverture et à la
  // fermeture de l'agent (retour d'Ethan : « le son ne descend pas »).
  musicAudio = () => dz.audio;
  dz.audio?.addEventListener?.('volumechange', () => music.onVolumeChange());
  document.addEventListener('voice:state', (event) => holdMusic('voice', event.detail.state !== 'idle'));

  document.body.append(fichePanel(), conseilPanel(dz));
  void voice.tastes().catch(() => {}); // chargés d'avance : la première question ne paie pas leur lecture
  // La voix n'a plus de barre à elle : on lui parle par le bouton « agent Deezer » du socle (décision de Nicolas).
  if (dz.agent?.on) wireAgent(dz);

  dz.menu.add({ id: 'cest-qui', label: "C'est qui ?", icon: 'mix', onClick: (track) => track?.artist?.id && cestQui(track.artist.id) });
  ready = { voice, cestQui };
  window.cestQui = cestQui; // pour les autres lots (file du voyage, carte)
  return ready;
}

/**
 * Ajoute à la bibliothèque locale de la réplique les titres aimés et les playlists du profil de démo
 * (/voice/profil-demo.json), par l'API du socle : dz.like et dz.playlists.create. Sans effet en double : un titre déjà
 * aimé le reste, une playlist du même titre n'est pas recréée. Rend le nombre d'ajouts.
 */
export async function loadDemoProfile(dz, fetcher = fetch) {
  const profile = await fetcher('/voice/profil-demo.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('profil_absent'))));
  const byId = new Map((profile.likes || []).map((track) => [track.id, track]));
  let likes = 0, playlists = 0;
  for (const track of byId.values()) { if (!dz.isLiked?.(track)) { dz.like(track, true); likes++; } }
  const existing = new Set((dz.playlists?.list?.() || []).map((p) => p.title));
  for (const playlist of profile.playlists || []) {
    const tracks = (playlist.tracks || []).map((id) => byId.get(id)).filter(Boolean);
    if (!tracks.length || existing.has(playlist.title) || !dz.playlists?.create) continue;
    dz.playlists.create({ title: playlist.title, tracks, sub: playlist.sub || '', kind: 'playlist' });
    playlists++;
  }
  return { likes, playlists };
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
  // Le profil de démo dans la réplique locale : les titres aimés et les playlists du profil qui a rempli le compte Deezer
  // de l'équipe. La bibliothèque de la réplique est locale (elle ne lit pas le compte) : sans cela, elle est vide.
  const load = el('button', 'vx-page__btn', 'Charger le profil de démo (titres aimés et playlists)'); load.type = 'button'; load.dataset.demoProfil = 'true';
  const status = el('p', 'vx-page__text'); status.setAttribute('role', 'status');
  load.addEventListener('click', async () => {
    load.disabled = true; status.textContent = 'Chargement…';
    try { const done = await loadDemoProfile(dz); status.textContent = `${done.likes} titres aimés et ${done.playlists} playlists ajoutés à ta bibliothèque. Ouvre « Coups de cœur » ou la barre de gauche.`; }
    catch { status.textContent = 'Le profil de démo n’a pas pu être chargé.'; }
    load.disabled = false;
  });
  page.append(load, status);
  root.replaceChildren(page);
}

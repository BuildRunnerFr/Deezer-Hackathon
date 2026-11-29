// « Partager en story » (étape 6) : une feuille de partage par-dessus la galaxie, comme celle des récaps annuels des
// applis de musique. Au centre, un cadre de téléphone 9:16 où le récap de 30 s (recap.js de la session carte, appelé
// tel quel) se joue en direct avec son ; sa barre des sept temps sert de barre de story. Dessous, une rangée de
// cibles : « Revoir », « Enregistrer la vidéo » (data/map/recap.mp4, hors git ; bouton absent si le fichier manque),
// et « Partager en story ». À la fin du récap la carte finale reste et ces trois actions passent en clair. La feuille
// couvre tout l'écran (barre du haut et lecteur compris) pour que le téléphone soit le plus grand possible.
// Partager : sur téléphone, la feuille du système avec le fichier (navigator.share), qui propose les stories ; sur
// ordinateur, aucun site ne peut ouvrir un brouillon de story (le partage vers une story passe par l'appli native),
// donc une maquette générique d'éditeur de story s'ouvre dans le cadre. Échap ou la croix ferment tout ; la musique de
// l'appli se met en pause pendant le récap et reprend après.
import { createRecap, urlVariant, variant, beatStarts, TOTAL_MS } from './recap.js';

const VIDEO = '/map/data/recap.mp4';
const FILE_NAME = 'mon-recap-deezer-2026.mp4';

const ICONS = {
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  save: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14"/>',
  share: '<path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5M7 11H5.5A1.5 1.5 0 0 0 4 12.5v6A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-6a1.5 1.5 0 0 0-1.5-1.5H17"/>',
  replay: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
  sticker: '<circle cx="12" cy="12" r="8"/><path d="M9 14.5c.8.9 1.8 1.4 3 1.4s2.2-.5 3-1.4M9.5 10h.01M14.5 10h.01"/>',
  music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  draw: '<path d="M4 20l4-1 10-10-3-3L5 16l-1 4zM14 7l3 3"/>',
  send: '<path d="M5 12h13m0 0-5-5m5 5-5 5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;

let recapP = null, recapKey = ''; // le récap ne se prépare qu'une fois par page et par variante (scène WebGL, sol, pochettes)

/** Le fichier vidéo est là ? (HEAD, sans le télécharger) */
const videoExists = () => fetch(VIDEO, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);

/**
 * Ouvre la feuille de partage du récap par-dessus la carte.
 * @param {HTMLElement} root conteneur de la carte
 * @param {{ persoModel: () => Promise<{ model: any, data: any }> }} map API de createMap
 * @param {{ returnFocus?: HTMLElement }} [o]
 */
export function openRecapSheet(root, map, o = {}) {
  root.querySelector('.map-recap')?.remove();
  const sheet = document.createElement('div');
  sheet.className = 'map-recap'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', 'Partager mon récap en story');
  sheet.innerHTML = `
    <button type="button" class="map-recap__close" aria-label="Fermer">${svg('close')}</button>
    <div class="map-recap__col">
      <div class="map-recap__phone">
        <canvas class="map-recap__screen" width="1080" height="1920" aria-label="Mon récap 2026, vidéo de 30 secondes"></canvas>
        <p class="map-recap__wait">Préparation du récap…</p>
      </div>
      <div class="map-recap__targets" role="group" aria-label="Mon récap">
        <button type="button" class="map-recap__target" data-cible="revoir"><span class="map-recap__ico">${svg('replay')}</span><span>Revoir</span></button>
        <a class="map-recap__target" data-cible="enregistrer" href="${VIDEO}" download="${FILE_NAME}" hidden><span class="map-recap__ico">${svg('save')}</span><span>Enregistrer la vidéo</span></a>
        <button type="button" class="map-recap__target" data-cible="partager"><span class="map-recap__ico map-recap__ico--main">${svg('share')}</span><span>Partager en story</span></button>
      </div>
    </div>`;
  // Sur ordinateur, le récap se joue en pleine page : la scène 3D (.map-recap__stage) couvre l'écran et les textes se
  // posent dessus, sans cadre. Le cadre de téléphone n'arrive qu'avec « Partager en story ». Sous 760 px, l'écran du
  // téléphone est déjà le cadre : rien ne change.
  const wantStage = !(typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches);
  if (wantStage) {
    sheet.classList.add('has-page', 'is-prep', 'is-intro'); // la carte de l'appli reste visible jusqu'à la première image
    sheet.insertAdjacentHTML('afterbegin', '<canvas class="map-recap__stage" aria-hidden="true"></canvas><p class="map-recap__prep">Préparation du récap…</p>');
  }
  root.append(sheet);
  const $ = (s) => sheet.querySelector(s);
  const stageCv = $('.map-recap__stage'), stage = { on: false, ws: 0, hs: 0, rh: 0, from: undefined, ctx: stageCv?.getContext('2d') };
  /** Cale la scène pleine page : son centre est celui du cadre 9:16, et son premier plan reprend la vue de la carte 2D. */
  function setupStage() {
    const r = screen.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    stage.ws = Math.ceil(2 * Math.max(cx, innerWidth - cx)); stage.hs = Math.ceil(2 * Math.max(cy, innerHeight - cy)); stage.rh = r.height;
    stageCv.width = stage.ws; stageCv.height = stage.hs;
    Object.assign(stageCv.style, { left: `${cx - stage.ws / 2}px`, top: `${cy - stage.hs / 2}px`, width: `${stage.ws}px`, height: `${stage.hs}px` });
    stage.from = undefined;
    try {
      const c = map.camera?.(), mr = root.querySelector('canvas')?.getBoundingClientRect();
      if (c && mr && c.z > 0) stage.from = { x: c.x + (cx - (mr.left + mr.width / 2)) / c.z, z: c.y + (cy - (mr.top + mr.height / 2)) / c.z, dist: r.height / 2 / Math.tan(0.33) / c.z, pitch: 1.5607, yaw: 0, lookUp: 0 };
    } catch { /* pas de vue de carte : l'intro part de la carte entière */ }
  }
  /** Pleine page (true) ou cadre de téléphone (false, pendant « Partager en story »). */
  const setPage = (on) => { stage.on = on; sheet.classList.toggle('is-page', on); };
  const phone = $('.map-recap__phone'), screen = $('.map-recap__screen'), wait = $('.map-recap__wait'), replay = $('[data-cible="revoir"]');
  const save = $('[data-cible="enregistrer"]'), share = $('[data-cible="partager"]');
  const ctx = screen.getContext('2d');
  ctx.fillStyle = '#0f0d13'; ctx.fillRect(0, 0, 1080, 1920);

  // la musique de l'appli se tait pendant le récap
  const dz = window.dz;
  const wasPlaying = Boolean(dz?.isPlaying?.());
  if (wasPlaying) dz.pause();

  // son du récap : la piste audio de la vidéo exportée, lue depuis un blob (la politique de sécurité de l'appli
  // n'autorise les médias que blob: et Deezer) ; absente, le récap se joue sans son, à l'horloge. Le même fichier est
  // gardé pour la feuille de partage du téléphone (navigator.share doit partir dans la foulée du geste).
  // Pas de bouton de son : il part d'office. Un clic vient d'ouvrir la feuille, donc on fait jouer tout de suite un
  // silence de 0,1 s à l'élément audio (un blob, comme l'exige la politique de sécurité) : les navigateurs qui exigent un
  // geste par élément le laissent ensuite jouer la musique. Ouvert par l'adresse seule (#/galaxie?recap), le navigateur
  // peut refuser : le son part alors au premier clic ou à la première touche, où que ce soit.
  const audio = new Audio(); audio.preload = 'auto';
  let hasAudio = false, file = null, blobUrl = '', blocked = false, silentUrl = '';
  try {
    const n = 800, wav = new Uint8Array(44 + n).fill(128, 44), dv = new DataView(wav.buffer), str = (o, t) => [...t].forEach((ch, i) => dv.setUint8(o + i, ch.charCodeAt(0)));
    str(0, 'RIFF'); dv.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, 8000, true); dv.setUint32(28, 8000, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); str(36, 'data'); dv.setUint32(40, n, true);
    silentUrl = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })); audio.src = silentUrl;
    audio.play().catch((e) => { if (e?.name === 'NotAllowedError') blocked = true; });
  } catch { /* pas de déverrouillage : le son partira au premier geste */ }
  const wake = () => { if (blocked) startSound(); };
  document.addEventListener('pointerdown', wake, true); document.addEventListener('keydown', wake, true);
  videoExists().then((ok) => {
    if (!ok || gone) return;
    save.hidden = false;
    return fetch(VIDEO).then((r) => r.blob()).then((b) => {
      if (gone) return;
      file = new File([b], FILE_NAME, { type: 'video/mp4' });
      blobUrl = URL.createObjectURL(b); audio.src = blobUrl; audio.loop = true; hasAudio = true; // en boucle : la musique continue sur la carte finale
      if (silentUrl) { URL.revokeObjectURL(silentUrl); silentUrl = ''; }
      startSound();
    });
  }).catch(() => {});

  let gone = false, playing = false, raf = 0, t0 = 0, recap = null;
  const finalAt = beatStarts().at(-1);
  // l'image suit le son tant qu'il avance ; s'il prend plus de 400 ms de retard sur l'horloge (son qui tarde à partir
  // ou qui cale), l'image continue à l'horloge et le son est recalé dessus, au plus une fois par seconde
  let resyncAt = 0, soundDue = false;
  const now = () => {
    const c = performance.now() - t0;
    if (!hasAudio || audio.paused || audio.readyState < 2) return c;
    const a = audio.currentTime * 1000;
    if (Math.abs(a - c) < 400) return a;
    // pas de recalage dans la dernière seconde et demie : la boucle repart seule
    if (c - resyncAt > 1000 && !audio.seeking && c < TOTAL_MS - 1500) { resyncAt = c; try { audio.currentTime = c / 1000; } catch { /* le son reste où il est */ } }
    return c;
  };
  const frame = () => {
    if (gone || !recap) return;
    const t = Math.min(TOTAL_MS - 1, now());
    if (soundDue && t >= 0) { soundDue = false; startSound(); } // ?intro= : la musique part avec le temps 1
    if (stage.on) { // pleine page : la scène couvre l'écran, le cadre 9:16 ne porte que les textes
      const cv = recap.stage(t, stage.ws, stage.hs, stage.rh, stage.from); if (cv) stage.ctx.drawImage(cv, 0, 0);
      if (t >= -recap.introMs + 500) sheet.classList.remove('is-intro'); // les commandes arrivent une fois la carte en mouvement
      sheet.classList.toggle('is-final', t >= finalAt - 250); // la carte finale se détache de la planète
      ctx.clearRect(0, 0, 1080, 1920); ctx.drawImage(recap.frame(t, true), 0, 0, 1080, 1920);
    } else ctx.drawImage(recap.frame(t), 0, 0, 1080, 1920);
    screen.dataset.t = String(Math.round(t)); screen.dataset.son = String(hasAudio && !audio.paused); // lus par les tests de parcours
    if (t >= TOTAL_MS - 1) { playing = false; sheet.classList.add('is-ended'); return; } // fin : la carte finale reste, la musique continue en boucle
    raf = requestAnimationFrame(frame);
  };
  /** Lance le son à l'instant de l'image (ou le laisse continuer en boucle si le récap est fini). Refusé par le
   *  navigateur (aucun geste encore, cas de #/galaxie?recap) : le récap continue à l'horloge et le son partira au premier geste. */
  function startSound() {
    if (!hasAudio || gone || !(playing || sheet.classList.contains('is-ended'))) return; // jamais avant la première image
    if (playing && performance.now() < t0) { soundDue = true; return; } // pendant l'intro, la musique ne repart pas encore à zéro
    if (playing) { try { audio.currentTime = Math.max(0, (performance.now() - t0) / 1000); } catch { /* pas encore de durée connue */ } }
    audio.play().then(() => { blocked = false; }, (e) => { if (e?.name === 'NotAllowedError') blocked = true; });
  }
  const play = () => {
    sheet.classList.remove('is-ended'); playing = true; t0 = performance.now() + (recap?.introMs || 0); resyncAt = 0; // avec ?intro=, l'horloge part avant zéro
    sheet.classList.remove('is-prep');
    if (wantStage && recap?.stage && stage.ctx && !phone.querySelector('.map-recap-ed')) {
      setupStage();
      // premières images avant le départ de l'horloge : la scène, son sol et ses pochettes se créent ici
      const first = recap.stage(-recap.introMs, stage.ws, stage.hs, stage.rh, stage.from);
      if (first && !stage.warm) { stage.warm = true; for (const w of [8000, 15000, 18500]) recap.stage(w, stage.ws, stage.hs, stage.rh, stage.from); }
      if (first) { recap.stage(-recap.introMs, stage.ws, stage.hs, stage.rh, stage.from); stage.ctx.drawImage(first, 0, 0); setPage(true); t0 = performance.now() + recap.introMs; }
      else { setPage(false); sheet.classList.remove('is-intro'); }
    } else sheet.classList.remove('is-intro');
    startSound();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
  };
  replay.addEventListener('click', () => { if (recap) play(); });
  // téléphone (sous 760 px) : toucher la moitié droite de l'image passe au temps suivant, la moitié gauche revient au
  // précédent. Après le dernier temps, « suivant » pose la carte finale. Rien de tout ça sur ordinateur.
  const seek = (ms, withSound = true) => {
    sheet.classList.remove('is-ended'); playing = true; t0 = performance.now() - ms; resyncAt = 0;
    if (withSound) startSound(); // sinon la musique continue où elle en est
    cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
  };
  screen.addEventListener('click', (e) => {
    if (!recap || typeof matchMedia !== 'function' || !matchMedia('(max-width: 760px)').matches) return;
    const r = screen.getBoundingClientRect(), starts = beatStarts(), t = playing ? Math.min(TOTAL_MS - 1, now()) : TOTAL_MS - 1;
    let k = 0; for (let i = 1; i < starts.length; i++) if (t >= starts[i]) k = i;
    if (e.clientX - r.left < r.width / 2) seek(starts[Math.max(0, k - 1)]);
    else if (k < starts.length - 1) seek(starts[k + 1]);
    else seek(TOTAL_MS - 1, false);
  });

  { // variante de l'adresse (?ouverture=, ?textes=, ?rythme=, ?courbure=, ?top5=, ?intro=, ?rendu=, ?trouvaille) ; avec ?trouvaille, le son gardé en session compte aussi
    const v = variant(); let found = '';
    if (v.find === 'session') { try { found = sessionStorage.getItem('carte:etoile') || ''; } catch { /* pas de stockage */ } }
    const key = JSON.stringify(v) + found; if (key !== recapKey) { recapKey = key; recapP = null; }
  }
  recapP ||= map.persoModel().then(({ model, data }) => createRecap(model, data));
  recapP.then(async (r) => {
    if (gone) return;
    // préchauffage : une image par temps, pour que shaders et pochettes soient prêts avant que l'horloge parte
    if (!r.warm) { for (const t of [0, 3500, 8000, 15000, 20000, 24000, 27000]) { r.frame(t); await new Promise((ok) => setTimeout(ok, 0)); if (gone) return; } r.warm = true; }
    recap = r; wait.remove();
    if (blocked) askStart(); else play();
  }, (e) => {
    console.error('récap :', e); recapP = null; sheet.classList.remove('is-intro', 'is-prep', 'is-page');
    if (!gone) wait.textContent = 'Le récap ne peut pas se jouer sur cet appareil.';
  });

  /** Le navigateur refuse le son tant qu'aucun geste n'a eu lieu sur la page (récap ouvert par l'adresse seule) : le
   *  récap attend un clic sur « Lancer mon récap », et la musique part avec la première image. Ouvert par le bouton de
   *  l'appli, ce clic a déjà eu lieu : rien ne s'affiche. */
  function askStart() {
    sheet.classList.remove('is-prep');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'map-recap__start';
    b.innerHTML = `${svg('play')}<span>Lancer mon récap</span>`;
    sheet.append(b); b.focus({ preventScroll: true });
    b.addEventListener('click', () => { b.remove(); blocked = false; play(); });
  }

  // ---------- Partager ----------
  share.addEventListener('click', async () => {
    // téléphone ou tablette : la feuille du système avec le fichier, où se trouve la cible « story ». Ordinateur : la
    // feuille du système (macOS, Windows) n'a pas de cible « story » et aucun site ne peut ouvrir un brouillon de story
    // (le partage vers une story passe par une appli native), donc toujours la maquette.
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    if (touch && file && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Mon récap 2026' }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    openEditor();
  });
  /** Maquette générique d'éditeur de story (ordinateur) : le récap continue derrière, comme fond de la story. */
  function openEditor() {
    if (phone.querySelector('.map-recap-ed')) return;
    const ed = document.createElement('div');
    ed.className = 'map-recap-ed';
    ed.innerHTML = `
      <div class="map-recap-ed__top">
        <button type="button" class="map-recap-ed__btn" data-ed="retour" aria-label="Retour">${svg('back')}</button>
        <div class="map-recap-ed__tools" aria-hidden="true">
          <span class="map-recap-ed__btn">${svg('text')}</span><span class="map-recap-ed__btn">${svg('sticker')}</span>
          <span class="map-recap-ed__btn">${svg('music')}</span><span class="map-recap-ed__btn">${svg('draw')}</span>
        </div>
      </div>
      <div class="map-recap-ed__bottom">
        <button type="button" class="map-recap-ed__pill" data-ed="publier"><span class="map-recap-ed__av" aria-hidden="true">U</span><span>Ta story</span></button>
        <button type="button" class="map-recap-ed__pill" data-ed="publier"><span class="map-recap-ed__star" aria-hidden="true">★</span><span>Amis proches</span></button>
        <button type="button" class="map-recap-ed__send" data-ed="publier" aria-label="Publier">${svg('send')}</button>
      </div>`;
    const wasPage = stage.on; if (wasPage) setPage(false); // le cadre de téléphone n'existe que pour la story
    phone.append(ed);
    const closeEd = () => { ed.remove(); if (wasPage && !gone && stage.ws) setPage(true); share.focus(); };
    ed.querySelector('[data-ed="retour"]').addEventListener('click', closeEd);
    for (const b of ed.querySelectorAll('[data-ed="publier"]')) b.addEventListener('click', () => {
      ed.classList.add('is-sent');
      ed.querySelector('.map-recap-ed__bottom').innerHTML = `<p class="map-recap-ed__done">${svg('check')}<span>Ajoutée à ta story</span></p>`;
      setTimeout(() => { if (ed.isConnected) closeEd(); }, 1400);
    });
    ed.querySelector('[data-ed="retour"]').focus();
  }

  // ---------- fermeture ----------
  const close = () => {
    if (gone) return;
    gone = true; cancelAnimationFrame(raf);
    audio.pause(); audio.removeAttribute('src'); audio.load();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    document.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', wake, true); document.removeEventListener('keydown', wake, true);
    if (silentUrl) URL.revokeObjectURL(silentUrl);
    sheet.classList.add('is-leaving');
    setTimeout(() => sheet.remove(), 180);
    if (wasPlaying) dz?.resume?.();
    o.returnFocus?.focus?.({ preventScroll: true });
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; } // Échap ferme tout, éditeur de story ouvert ou non
    if (e.key === 'Tab') { // le focus reste dans la feuille
      const f = [...sheet.querySelectorAll('button:not([hidden]), a:not([hidden])')].filter((x) => x.offsetParent);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
    e.stopPropagation(); // la carte ne reçoit pas les touches pendant la feuille
  };
  document.addEventListener('keydown', onKey, true);
  $('.map-recap__close').addEventListener('click', close);
  sheet.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (e.target === sheet) close(); });
  sheet.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  $('.map-recap__close').focus({ preventScroll: true });
  return { close, get playing() { return playing; } };
}

// Son du fredonnement : la voix de l'agent et la lecture du titre trouvé.
//
//   const speaker = createSpeaker();          // À APPELER DANS LE CLIC, avant tout await : débloque l'autoplay
//   await speakText('Place à la musique !', speaker);
//   const playing = await playCandidate(candidate, speaker);   // { stop(), levels, source: 'player' | 'preview' | 'none' }
//
// Voix : window.voice.say (lot voix) s'il existe, sinon POST /api/voice/say { text } → audio ; si tout échoue, la bulle suffit.
// Lecture : dz.play(track) dans la réplique Deezer (/socle/), sinon window.player.play(trackId), sinon l'extrait Deezer de 30 s.
import { levelsFromMedia, levelsFake } from '/brand/kit/beat.js';
import { encodeWav } from './audio.js';
import { fullPlayerStatus, pauseFull, duckFull } from './sdk.js';

export const DEMO_TRACK = '3045191821';
export { fullPlayerStatus, pauseFull };
const here = (f) => new URL(f, import.meta.url).href;

/** Élément audio unique, débloqué pendant le geste de l'utilisateur, et ses niveaux réels pour le beat. */
export function createSpeaker() {
  const audio = new Audio();
  audio.crossOrigin = 'anonymous'; // le CDN des extraits répond avec CORS : on peut lire ses niveaux
  audio.preload = 'auto';
  const silence = URL.createObjectURL(new Blob([encodeWav(new Float32Array(800), 16000)], { type: 'audio/wav' }));
  audio.src = silence;
  audio.play().then(() => audio.pause()).catch(() => {});
  let levels = null;
  try { levels = levelsFromMedia(audio); } catch { levels = null; } // crée l'AudioContext pendant le geste
  return { audio, levels };
}

// La politique de sécurité du serveur (media-src) refuse les sons de même origine, mais pas les blob: :
// un fichier local (demo-voix.wav, demo-extrait.mp3) passe donc par fetch → blob. null s'il n'existe pas.
async function localAsBlob(src) {
  try {
    const r = await fetch(src, { cache: 'no-store' });
    return r.ok ? URL.createObjectURL(await r.blob()) : null;
  } catch { return null; }
}
const isLocal = (src) => new URL(src, location.href).origin === location.origin;

/** Joue `src` sur l'élément débloqué et attend la fin (ou l'erreur). Renvoie true si le son a joué. */
function playOnce(speaker, src, { maxMs = 20000 } = {}) {
  const a = speaker.audio;
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (done) return; done = true; clearTimeout(cap); a.removeEventListener('ended', onEnd); a.removeEventListener('error', onErr); resolve(ok); };
    const onEnd = () => finish(true), onErr = () => finish(false);
    const cap = setTimeout(() => finish(true), maxMs);
    a.addEventListener('ended', onEnd); a.addEventListener('error', onErr);
    a.loop = false; a.src = src; a.currentTime = 0;
    a.play().catch(() => finish(false));
  });
}

async function voiceFromRoute(text) {
  const r = await fetch('/api/voice/say', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`voix ${r.status}`);
  const blob = await r.blob();
  if (!blob.size || !/^audio\//.test(blob.type || 'audio/')) throw new Error('voix vide');
  return URL.createObjectURL(blob);
}

/**
 * La voix de l'agent lit `text`. `say` injecté > window.voice.say > /api/voice/say > `fallbackFile` (ex. demo-voix.wav).
 * Ne lève jamais : sans voix, la bulle déjà affichée suffit. Renvoie la source utilisée ou 'none'.
 */
export async function speakText(text, speaker, opts = {}) {
  const dz = opts.dz;
  // la musique baisse pendant la phrase : dz.duck() du socle s'il existe (il couvre aussi le SDK, dont dz.audio reste en pause),
  // sinon le volume de dz.audio, remis ensuite à sa valeur d'avant
  const socleDuck = typeof dz?.duck === 'function';
  const vol = !socleDuck && dz?.audio && !dz.audio.paused ? dz.audio.volume : null;
  if (socleDuck) { try { dz.duck(true); } catch {} } else if (vol != null) dz.audio.volume = Math.min(vol, 0.25);
  duckFull(true);
  try { return await speakInner(text, speaker, opts); } finally {
    if (socleDuck) { try { dz.duck(false); } catch {} } else if (vol != null) dz.audio.volume = vol;
    duckFull(false);
  }
}

async function speakInner(text, speaker, { say, fallbackFile, onLevels } = {}) {
  try { if (say) { await say(text); return 'injected'; } } catch (e) { console.error(e); }
  try { if (window.voice?.say) { await window.voice.say(text); return 'voice'; } } catch (e) { console.warn('voice.say', e); }
  if (speaker) {
    try {
      const url = await voiceFromRoute(text);
      onLevels?.(speaker.levels);
      const ok = await playOnce(speaker, url);
      URL.revokeObjectURL(url);
      if (ok) return 'route';
    } catch { /* route absente ou hors ligne */ }
    const file = fallbackFile && await localAsBlob(fallbackFile);
    if (file) {
      onLevels?.(speaker.levels);
      if (await playOnce(speaker, file)) return 'file';
    }
  }
  return 'none';
}

/** URL de l'extrait par JSONP sur api.deezer.com (pas de CORS là-bas). Échoue vite si la politique de sécurité bloque. */
export function previewByJsonp(trackId, { timeoutMs = 4000 } = {}) {
  return new Promise((resolve) => {
    const cb = `__humPreview${Date.now()}${Math.floor(Math.random() * 1e6)}`;
    const s = document.createElement('script');
    const end = (v) => { clearTimeout(t); delete window[cb]; s.remove(); resolve(v); };
    const t = setTimeout(() => end(null), timeoutMs);
    window[cb] = (d) => end(typeof d?.preview === 'string' && d.preview.startsWith('https://') ? d.preview : null);
    s.onerror = () => end(null);
    s.src = `https://api.deezer.com/track/${encodeURIComponent(trackId)}?output=jsonp&callback=${cb}`;
    document.head.append(s);
  });
}

/** URL fraîche de l'extrait : relais /socle/api du serveur (même origine) puis JSONP. */
export async function freshPreview(trackId) {
  try {
    const r = await fetch(`/socle/api/track/${encodeURIComponent(trackId)}`, { signal: AbortSignal.timeout(4000) });
    if (r.ok) { const d = await r.json(); if (typeof d?.preview === 'string' && d.preview.startsWith('https://')) return d.preview; }
  } catch { /* pas de socle sur ce serveur */ }
  return previewByJsonp(trackId);
}

/** Titre au format du socle { id, title, artist:{id,name}, preview, album:{id,title,md5}, duration }. */
export async function socleTrack(c, dz) {
  try {
    const raw = await dz.data.api(`track/${c.trackId}`);
    const t = dz.data.mapTrack ? dz.data.mapTrack(raw) : raw;
    if (t?.id) return t;
  } catch (e) { console.warn('dz.data.api', e); }
  const md5 = /\/images\/cover\/([0-9a-f]{32})\//.exec(c.cover || '')?.[1] || '';
  return { id: Number(c.trackId) || c.trackId, title: c.title, artist: { id: c.artistId ? Number(c.artistId) : null, name: c.artist },
    preview: c.preview || '', album: { id: null, title: '', md5 }, duration: 30 };
}

/** Sources d'extrait à essayer dans l'ordre (les URL d'extrait Deezer sont signées et expirent vite). */
export function previewSources(c, fresh) {
  return [fresh, c.preview, c.trackId === DEMO_TRACK ? here('./demo-extrait.mp3') : null].filter((x, i, l) => x && l.indexOf(x) === i);
}

/** Lance le titre. Ne lève jamais. */
// Démarrer au passage fredonné (`startMs`, position dans le morceau COMPLET d'après ACRCloud) n'a de sens qu'avec
// un lecteur complet. Coutures reconnues : window.player.seek(secondes) (lecteur SDK) ou dz.seekMs(ms) si la
// réplique l'expose un jour. Un extrait de 30 s part du début : on ne connaît pas sa place dans le morceau.
const fullSeek = (dz) => (typeof window.player?.play === 'function' && typeof window.player.seek === 'function') ? 'player'
  : (typeof dz?.seekMs === 'function' ? 'dz' : null);

// Le titre trouvé tourne en boucle (extrait de 30 s) jusqu'au titre suivant : le temps d'enchaîner sur la demande
// de voyage sans silence. Dès qu'un autre titre part (voyage, clic, jeu), la boucle est retirée.
let unloop = null;
export function loopUntilNext(dz, t) {
  const audio = dz?.audio;
  if (!audio || typeof dz.on !== 'function') return;
  unloop?.();
  audio.loop = true;
  const off = dz.on('track', (cur) => { if (!cur || String(cur.id) !== String(t.id)) unloop?.(); });
  unloop = () => { audio.loop = false; try { off?.(); } catch {} unloop = null; };
}

export async function playCandidate(c, speaker, { dz } = {}) {
  // 0. Déjà en cours dans le lecteur du socle (la fiche « son trouvé » l'a lancé) : on garde cette lecture
  if (dz?.isPlaying?.() && String(dz.current?.()?.id) === String(c.trackId)) {
    return { source: 'socle', levels: levelsFake(), stop() { dz.pause(); }, toggle() { dz.toggle(); }, get paused() { return !dz.isPlaying(); } };
  }
  // 1. Lecteur complet du SDK Deezer (connecté, SDK installé) : titre entier, saut au passage fredonné
  const full = (await fullPlayerStatus()).player;
  if (full) {
    try {
      try { dz?.pause?.(); } catch {} // un seul lecteur à la fois
      try { speaker?.audio.pause(); } catch {}
      const { jumped } = await full.play(c.trackId, c.startMs);
      return { source: 'full', startMs: jumped ? c.startMs : undefined, levels: levelsFake(),
        stop() { full.pause(); }, toggle() { full.toggle(); }, get paused() { return full.paused; } };
    } catch (e) { console.warn('lecteur complet', e); }
  }
  const jump = c.startMs > 0 ? fullSeek(dz) : null;
  if (jump === 'player') { // lecteur complet du SDK : titre entier, au passage fredonné
    try {
      await window.player.play(c.trackId);
      await window.player.seek(c.startMs / 1000);
      return { source: 'player', startMs: c.startMs, levels: levelsFake(), stop() { try { window.player?.pause?.(); } catch {} }, toggle() { try { window.player?.pause?.(); } catch {} } };
    } catch (e) { console.warn('player.seek', e); }
  }
  if (dz?.play) {
    try {
      // Lecteur du bas de la réplique Deezer. Le titre trouvé devient seul dans sa file : sans cela il s'insère dans la
      // file de l'accueil et, à la fin de l'extrait, le lecteur enchaîne sur un titre sans rapport (vu le 29 nov.).
      const t = await socleTrack(c, dz);
      await dz.play(t, [t], 0);
      loopUntilNext(dz, t);
      let startMs;
      if (jump === 'dz') { try { await dz.seekMs(c.startMs); startMs = c.startMs; } catch (e) { console.warn('dz.seekMs', e); } }
      return { source: 'socle', startMs, levels: levelsFake(), stop() { dz.pause(); }, toggle() { dz.toggle(); }, get paused() { return !dz.isPlaying(); } };
    } catch (e) { console.warn('dz.play', e); }
  }
  try {
    if (window.player?.play) {
      await window.player.play(c.trackId);
      return { source: 'player', levels: levelsFake(), stop() { try { window.player?.pause?.(); } catch {} }, toggle() { try { window.player?.pause?.(); } catch {} } };
    }
  } catch (e) { console.warn('player.play', e); }
  if (!speaker) return none();
  const fresh = await freshPreview(c.trackId);
  const a = speaker.audio;
  for (const candidateSrc of previewSources(c, fresh)) {
    const src = isLocal(candidateSrc) ? await localAsBlob(candidateSrc) : candidateSrc;
    if (!src) continue;
    const ok = await new Promise((resolve) => {
      const cap = setTimeout(() => no(), 8000); // réseau lent ou URL expirée qui ne répond pas
      const clean = () => { clearTimeout(cap); a.removeEventListener('playing', yes); a.removeEventListener('error', no); };
      const yes = () => { clean(); resolve(true); }, no = () => { clean(); resolve(false); };
      a.addEventListener('playing', yes); a.addEventListener('error', no);
      a.loop = false; a.src = src; a.currentTime = 0;
      a.play().catch(no);
    });
    if (ok) {
      return { source: 'preview', levels: speaker.levels || levelsFake(),
        stop() { a.pause(); }, toggle() { if (a.paused) a.play().catch(() => {}); else a.pause(); }, get paused() { return a.paused; } };
    }
  }
  return none();
}
const none = () => ({ source: 'none', levels: levelsFake(), stop() {}, toggle() {} });

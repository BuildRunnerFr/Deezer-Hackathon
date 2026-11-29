// La voix dans le navigateur (lot « voix », ticket #15). Coutures exposées sur `window.voice` :
//
//   await voice.say(texte, { voice?, onWord? })   la voix lit le texte ; la musique baisse pendant la phrase (player.duck)
//   await voice.listen({ maxMs?, onLevel?, autoStop? })  écoute le micro jusqu'à voice.stop(), ou jusqu'au silence si autoStop
//                                                  → { text, words: [{text, start, stop}], wav (Blob), speechEnd (s) }
//                                                  onWav(wav, texteEnDirect) est appelé dès que l'enregistrement est prêt, avant la transcription
//                                                  onLive(texte) est appelé à chaque réponse de la transcription en direct, pendant l'écoute
//   voice.stop()                                   termine l'écoute en cours, coupe la phrase en cours, ou annule celle que
//                                                  le serveur prépare encore (say rend alors { cancelled: true })
//   await voice.fiche(artistId)                    la fiche « c'est qui ? », ou null si l'artiste n'est pas vérifiable
//   await voice.openFiche(artistId, { why? })      lit la fiche à voix haute et émet `fiche:open` / `fiche:close`
//   await voice.understand(texte, { tastes?, context? })  le modèle de langage choisit l'outil → { intent, say, model }, ou null s'il est indisponible
//                                                  (sans `tastes`, les goûts de voice.tastes() partent d'eux-mêmes)
//   await voice.tastes()                           les goûts de l'auditeur → { artists, genres, likes?, playlists?, source: 'deezer' | 'demo' }, gardés pour la page
//   voice.mount(zone)                              pose la barre de voix (bouton maintenu) et la transcription dans une zone
//
// Événements sur `document` : `voice:state` { state: 'idle' | 'listening' | 'thinking' | 'speaking' },
// `voice:heard` { text, words }, `voice:say` { text } (phrase que la voix va dire), `voice:word` { index, text, source: 'heard' | 'said' }, `fiche:open` { fiche }, `fiche:close`.
//
// Pannes : toute attente a un délai (VOICE_LIMITS). Une voie rapide qui échoue (son au fil de l'eau, transcription en
// direct) retombe sur la voie d'avant ; un échec définitif lève une erreur dont `message` (et `code`) dit quoi :
// voice_timeout, voice_playback_failed, voice_playback_stalled, voice_empty_text, microphone_unavailable,
// voice_nothing_recorded, voice_transcription_invalid, ou le code rendu par le serveur. Un son refusé par le navigateur
// garde le nom `NotAllowedError`, que les pages affichent déjà (« clique dans la page »).

const SAMPLE_RATE = 24000; // fréquence attendue par la transcription
let state = 'idle';
let recording = null; // { stop() }
let speaking = null; // { cancel() }

/** Délais maximaux (ms). Modifiables par les tests. */
export const VOICE_LIMITS = {
  sayHeadersMs: 20000, // le serveur prépare la phrase (synthèse d'un bloc : 5 à 7 s mesurées)
  sayBodyMs: 30000, // réception du fichier entier
  streamIdleMs: 8000, // flux au fil de l'eau sans nouveau morceau : coupé
  resumeMs: 400, // réveil d'un contexte audio, qui reste parfois sans réponse hors d'un geste
  outputStallMs: 1500, // horloge du son arrêtée alors qu'on joue : la sortie est bloquée
  playStallMs: 6000, // élément audio qui n'avance plus
  decodeMs: 6000, // décodage d'un enregistrement
  recorderStopMs: 2000, // MediaRecorder qui ne rend pas son dernier morceau
  transcribeMs: 20000, // transcription d'un enregistrement entier
  liveOpenMs: 4000, liveSendMs: 4000, liveEndMs: 6000, // transcription en direct
  ficheMs: 15000, ficheStepMs: 8000, deezerBioMs: 20000, // fiche d'artiste
  micHiddenMs: 30000, // micro gardé ouvert, page masquée : rendu après ce délai
};

/** Une erreur que l'appelant peut afficher : `message` et `code` disent quoi. */
function voiceError(code, name = 'VoiceError') {
  const error = new Error(code);
  error.name = name; error.code = code;
  return error;
}

/** La promesse, ou une erreur `code` si elle ne répond pas en `ms`. */
function withTimeout(promise, ms, code = 'voice_timeout') {
  let timer = 0;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => { timer = setTimeout(() => reject(voiceError(code, 'TimeoutError')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Un signal qui s'interrompt après `ms`, ou avec `parent`. Remplace AbortSignal.timeout, absent avant Safari 16 : son
 * appel levait une exception et l'écoute entière tombait. `clear()` arrête le décompte (le lien au parent reste).
 */
function timeoutSignal(ms, parent) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  if (parent) {
    if (parent.aborted) controller.abort();
    else parent.addEventListener?.('abort', () => controller.abort(), { once: true });
  }
  return { signal: controller.signal, clear: () => clearTimeout(timer), timedOut: () => controller.signal.aborted && !parent?.aborted };
}

/** fetch avec délai maximal : une TimeoutError nommée si rien ne répond à temps. */
async function fetchWithin(url, init = {}, ms) {
  const limit = timeoutSignal(ms, init.signal);
  try { return await fetch(url, { ...init, signal: limit.signal }); }
  catch (error) { if (limit.timedOut()) throw voiceError('voice_timeout', 'TimeoutError'); throw error; }
  finally { limit.clear(); }
}

const emit = (name, detail = {}) => { try { document.dispatchEvent(new CustomEvent(name, { detail })); } catch { /* pas de document */ } };
function setState(next) { if (state !== next) { state = next; emit('voice:state', { state }); } }
const duck = (on) => { try { window.player?.duck?.(on); } catch { /* le lecteur n'est pas encore branché */ } };
const frameLater = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16));
const cancelFrame = (id) => { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); clearTimeout(id); };

async function post(path, body, headers, { signal, timeoutMs = VOICE_LIMITS.sayHeadersMs } = {}) {
  const response = await fetchWithin(path, { method: 'POST', headers, body, cache: 'no-store', signal }, timeoutMs);
  if (!response.ok) {
    let code = 'voice_failed';
    try { code = (await response.json()).error || code; } catch { /* réponse sans JSON */ }
    throw voiceError(code);
  }
  return response;
}

/** Découpe un texte en mots et répartit la durée du son entre eux, au prorata de leur longueur. */
export function spreadWords(text, duration) {
  const words = text.split(/\s+/).filter(Boolean);
  const total = words.reduce((sum, w) => sum + w.length + 1, 0) || 1;
  let t = 0;
  return words.map((w) => {
    const start = t;
    t += (duration * (w.length + 1)) / total;
    return { text: w, start, stop: t };
  });
}

/** PCM flottant mono → fichier WAV 16 bits. */
export function encodeWav(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const ascii = (offset, s) => { for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i)); };
  ascii(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); ascii(8, 'WAVE');
  ascii(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Coupe le début d'un WAV produit par listen() (PCM 16 bits mono, en-tête de 44 octets) : garde ce qui suit `fromSeconds`.
 * Sert à ne garder que l'air fredonné après la phrase « c'est quoi cette musique déjà ? ». S'il reste moins de `minSeconds`, rend le WAV entier.
 */
export async function trimWav(blob, fromSeconds, minSeconds = 2) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const rate = new DataView(bytes.buffer).getUint32(24, true);
  const skip = Math.max(0, Math.round(fromSeconds * rate)) * 2;
  if (!(fromSeconds > 0) || bytes.length - 44 - skip < minSeconds * rate * 2) return blob;
  const pcm = new Int16Array(bytes.buffer.slice(44 + skip));
  const floats = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) floats[i] = pcm[i] / 0x8000;
  return encodeWav(floats, rate);
}

/**
 * Coupe le silence de fin (on en garde 0,3 s) : chaque seconde envoyée en trop allonge la transcription.
 * Un enregistrement entièrement silencieux est rendu tel quel.
 */
export function trimTail(samples, rate, keepSeconds = 0.3) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) { const v = Math.abs(samples[i]); if (v > peak) peak = v; }
  if (!peak) return samples;
  const quiet = Math.max(0.01, peak * 0.06);
  let last = samples.length - 1;
  while (last > 0 && Math.abs(samples[last]) < quiet) last--;
  const end = Math.min(samples.length, last + Math.round(keepSeconds * rate));
  return end < samples.length ? samples.subarray(0, end) : samples;
}

/**
 * decodeAudioData sous ses deux formes (promesse, ou rappels seuls dans l'ancien Safari), avec délai maximal : un
 * format que le navigateur ne sait pas décoder lève une erreur au lieu de laisser l'attente ouverte.
 */
function decodeAudio(context, data) {
  return withTimeout(new Promise((resolve, reject) => {
    try {
      const pending = context.decodeAudioData(data, resolve, (error) => reject(error || voiceError('voice_decode_failed')));
      if (pending?.then) pending.then(resolve, reject);
    } catch (error) { reject(error); }
  }), VOICE_LIMITS.decodeMs, 'voice_decode_failed');
}

const closeContext = (context) => { try { context?.close?.()?.catch?.(() => {}); } catch { /* déjà fermé */ } };

/** Ce que le micro a enregistré (webm/opus, ogg, ou mp4/aac sous Safari) → WAV mono à la fréquence attendue. */
async function toWav(blob) {
  const Context = window.AudioContext || window.webkitAudioContext;
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Context || !Offline) throw voiceError('voice_decode_failed');
  const context = new Context();
  try {
    const decoded = await decodeAudio(context, await blob.arrayBuffer());
    const frames = Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE));
    const offline = new Offline(1, frames, SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded; source.connect(offline.destination); source.start(0);
    // L'ancien Safari ne rend pas de promesse ici : il prévient par `oncomplete`.
    const rendered = await withTimeout(new Promise((resolve, reject) => {
      offline.oncomplete = (event) => resolve(event.renderedBuffer);
      try { const pending = offline.startRendering(); if (pending?.then) pending.then(resolve, reject); } catch (error) { reject(error); }
    }), VOICE_LIMITS.decodeMs, 'voice_decode_failed');
    return encodeWav(trimTail(rendered.getChannelData(0), SAMPLE_RATE), SAMPLE_RATE);
  } finally { closeContext(context); }
}

/** Blocs PCM 16 bits à 24 kHz captés au micro → WAV (repli quand l'enregistrement du navigateur ne se décode pas). */
export function wavFromPcm(blocks) {
  const total = blocks.reduce((n, block) => n + block.length, 0), floats = new Float32Array(total);
  let at = 0;
  for (const block of blocks) { for (let i = 0; i < block.length; i++) floats[at + i] = block[i] / 32768; at += block.length; }
  return encodeWav(trimTail(floats, SAMPLE_RATE), SAMPLE_RATE);
}

/**
 * Remet des tailles justes dans l'en-tête d'un WAV. Un WAV envoyé au fil de l'eau porte des tailles inconnues (0 ou
 * 0xFFFFFFFF) : Chrome le lit quand même, Safari peut le refuser ou le croire vide. Rend les octets, corrigés au besoin.
 */
export function repairWav(bytes) {
  const info = wavInfo(bytes);
  if (!info) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const data = bytes.length - info.start;
  if (view.getUint32(4, true) !== bytes.length - 8) view.setUint32(4, bytes.length - 8, true);
  if (view.getUint32(info.start - 4, true) !== data) view.setUint32(info.start - 4, data, true);
  return bytes;
}

// --- Lecture au fil de l'eau : une phrase neuve se joue dès ses premiers morceaux, sans attendre la fin de la synthèse ---

/** Sépare l'en-tête d'un WAV PCM 16 bits de son contenu. Rend null tant qu'il manque des octets, false si ce n'est pas lisible. */
export function wavInfo(bytes) {
  if (bytes.length < 12) return null;
  const tag = (at) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return false;
  for (let at = 12; at + 8 <= bytes.length && at < 4096; at++) {
    if (tag(at) !== 'data') continue;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const channels = view.getUint16(22, true), rate = view.getUint32(24, true), bits = view.getUint16(34, true);
    return bits === 16 && channels >= 1 && rate >= 8000 ? { rate, channels, start: at + 8 } : false;
  }
  return bytes.length >= 4096 ? false : null;
}

/** Octets PCM 16 bits → échantillons entre -1 et 1 (premier canal seulement). */
export function pcmToFloat(bytes, channels = 1) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), step = 2 * channels;
  const out = new Float32Array(Math.floor(bytes.length / step));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * step, true) / 32768;
  return out;
}

// --- Sortie du son ---
// Le son se débloque sur un geste (clic, touche) : au premier, dans le geste même, on prépare la sortie Web Audio (le
// contexte audio, réveillé, avec un échantillon muet joué pour iOS) et un élément <audio> partagé qui joue un court
// silence. Safari n'autorise ensuite que cet élément-là à parler sans nouveau geste : une phrase dite dix secondes après
// l'appui (écoute, réflexion, fiche) passait par un `new Audio()` neuf, refusé (NotAllowedError).
let streamContext = null, contextPrimed = false;
let sharedAudio = null, audioUnlocked = false, audioBusy = false, silenceUrl = '';

function mediaElement() {
  if (!sharedAudio && typeof Audio === 'function') { sharedAudio = new Audio(); sharedAudio.preload = 'auto'; }
  return sharedAudio;
}

function unlockAudio() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (Context) {
      if (!streamContext || streamContext.state === 'closed') streamContext = new Context();
      if (streamContext.state !== 'running') Promise.resolve(streamContext.resume?.()).catch(() => {});
      if (!contextPrimed) {
        const buffer = streamContext.createBuffer(1, 1, 22050), source = streamContext.createBufferSource();
        source.buffer = buffer; source.connect(streamContext.destination); source.start(0);
        contextPrimed = true;
      }
    }
  } catch { /* pas de sortie Web Audio : la voix passera par l'élément audio */ }
  try {
    if (audioUnlocked || audioBusy || typeof Audio !== 'function') return;
    const audio = mediaElement();
    // blob: et non data: : la CSP de la page n'autorise que blob: pour les médias.
    silenceUrl ||= URL.createObjectURL(encodeWav(new Float32Array(240), SAMPLE_RATE));
    audio.src = silenceUrl;
    Promise.resolve(audio.play()).then(() => { audioUnlocked = true; if (!audioBusy) audio.pause(); }, () => {});
  } catch { /* pas d'élément audio */ }
}
// pointerdown seul ne compte pas comme un geste sous iOS (touchend et click, si) : on écoute les quatre.
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener?.(type, unlockAudio, { capture: true, passive: true });

/**
 * Le contexte audio de sortie, réveillé, ou null. Un réveil hors d'un geste reste parfois sans réponse (Safari) : on
 * n'attend pas plus de VOICE_LIMITS.resumeMs.
 */
async function outputContext() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return null;
  try {
    if (!streamContext || streamContext.state === 'closed') streamContext = new Context();
    if (streamContext.state !== 'running') await withTimeout(Promise.resolve(streamContext.resume?.()).catch(() => {}), VOICE_LIMITS.resumeMs).catch(() => {});
    return streamContext.state === 'running' ? streamContext : null;
  } catch { return null; }
}

/** Une erreur de lecture qui dit combien de secondes ont déjà été entendues (la reprise saute ce passage). */
function playbackError(code, heard, cause) {
  const error = voiceError(code);
  error.heard = heard; if (cause) error.cause = cause;
  return error;
}

/**
 * Joue une réponse audio à mesure qu'elle arrive. Rend false sans rien consommer si le navigateur ne peut pas (pas
 * d'AudioContext, son pas encore autorisé par un geste, pas de flux lisible) : l'appelant joue alors le fichier entier.
 * Rend true une fois la phrase jouée (ou coupée). Lève une erreur (avec `heard`, les secondes déjà entendues) si le flux
 * casse, se tait plus de VOICE_LIMITS.streamIdleMs, ou si l'horloge du son ne bouge plus (sortie bloquée).
 */
async function playStream(response, { onStart, onTick, register }) {
  if (typeof response.body?.getReader !== 'function') return false;
  const context = await outputContext();
  if (!context) return false;
  let reader;
  try { reader = response.body.getReader(); } catch { return false; }
  const sources = [];
  let cancelled = false, pending = new Uint8Array(0), info = null, nextTime = 0, startTime = 0, frame = 0, last = null, wake = null;
  let clockValue = 0, clockAt = 0;
  const silence = () => { for (const s of sources) { try { s.stop(); } catch { /* déjà fini */ } } };
  const drop = () => { try { Promise.resolve(reader.cancel()).catch(() => {}); } catch { /* flux déjà fermé */ } };
  register({ cancel() { cancelled = true; drop(); silence(); wake?.(); } });
  const heard = () => (startTime ? Math.max(0, context.currentTime - startTime) : 0);
  // L'horloge du contexte doit avancer pendant qu'on joue. Si elle reste figée (sortie interrompue, onglet suspendu,
  // contexte « running » qui ne rend rien), on lâche : la même phrase sera jouée par l'élément audio.
  const checkClock = () => {
    if (!startTime) return;
    const now = Date.now();
    if (context.currentTime > clockValue + 1e-4) { clockValue = context.currentTime; clockAt = now; } else if (now - clockAt > VOICE_LIMITS.outputStallMs) throw playbackError('voice_output_stalled', heard());
  };
  const schedule = (bytes) => {
    const samples = pcmToFloat(bytes, info.channels);
    if (!samples.length) return;
    const buffer = context.createBuffer(1, samples.length, info.rate);
    buffer.getChannelData(0).set(samples); // copyToChannel manque avant Safari 14.1
    const source = context.createBufferSource();
    source.buffer = buffer; source.connect(context.destination);
    // Une courte avance au départ (0,15 s) absorbe les à-coups du réseau ; Gradium produit deux fois plus vite qu'on n'écoute.
    if (!startTime) {
      startTime = context.currentTime + 0.15; nextTime = startTime; clockValue = context.currentTime; clockAt = Date.now();
      try { onStart?.(); } catch { /* rappel de l'appelant */ }
      const tick = () => { try { onTick?.(context.currentTime - startTime); } catch { /* rappel de l'appelant */ } if (!cancelled) frame = frameLater(tick); };
      tick();
    }
    if (nextTime < context.currentTime) nextTime = context.currentTime + 0.03; // retard : on reprend sans chevauchement
    source.start(nextTime); nextTime += buffer.duration;
    sources.push(source); last = source;
  };
  try {
    for (;;) {
      let chunk;
      try { chunk = await withTimeout(reader.read(), VOICE_LIMITS.streamIdleMs, 'voice_stream_stalled'); }
      catch (error) { if (cancelled) return true; throw playbackError(error?.code === 'voice_stream_stalled' ? 'voice_stream_stalled' : 'voice_stream_broken', heard(), error); }
      if (cancelled) return true;
      const { done, value } = chunk || { done: true };
      if (value?.length) { const joined = new Uint8Array(pending.length + value.length); joined.set(pending); joined.set(value, pending.length); pending = joined; }
      if (!info) {
        info = wavInfo(pending);
        if (info === false || (done && !info)) throw playbackError('voice_playback_failed', 0);
        if (info) pending = pending.subarray(info.start);
      }
      if (info) {
        // Morceaux d'au moins 0,1 s (ou tout ce qui reste à la fin), coupés sur un échantillon entier.
        const step = 2 * info.channels, least = Math.floor(info.rate * 0.1) * step;
        const usable = pending.length - (pending.length % step);
        if (usable >= least || (done && usable > 0)) { schedule(pending.subarray(0, usable)); pending = pending.slice(usable); }
      }
      checkClock();
      if (done) break;
    }
    if (!last) throw playbackError('voice_playback_failed', 0);
    // Tout est programmé : on attend la fin du dernier morceau, jamais plus que sa durée et une marge.
    await new Promise((resolve, reject) => {
      const deadline = Date.now() + Math.max(0, nextTime - context.currentTime) * 1000 + VOICE_LIMITS.outputStallMs + 500;
      let timer = 0;
      const end = () => { clearInterval(timer); wake = null; resolve(); };
      wake = end;
      last.onended = end;
      timer = setInterval(() => {
        if (cancelled || context.currentTime >= nextTime || Date.now() > deadline) return end();
        try { checkClock(); } catch (error) { clearInterval(timer); wake = null; reject(error); }
      }, 100);
    });
    return true;
  } catch (error) {
    if (cancelled) return true;
    silence(); drop();
    throw error;
  } finally { cancelFrame(frame); }
}

/**
 * Joue un fichier audio par l'élément partagé (débloqué au premier geste). `skip` : secondes déjà entendues, sautées.
 * Erreur nommée si le fichier est illisible (voice_playback_failed) ou si la lecture n'avance plus (voice_playback_stalled) ;
 * un refus du navigateur garde son nom (NotAllowedError).
 */
function playElement(url, { text, skip, word, register, onPlaying }) {
  const audio = audioBusy || !mediaElement() ? new Audio() : mediaElement();
  const shared = audio === sharedAudio;
  if (shared) audioBusy = true;
  return new Promise((resolve, reject) => {
    let frame = 0, watch = 0, settled = false, lastTime = -1, movedAt = Date.now(), words = null, index = -1;
    const handlers = [];
    const on = (type, fn) => { audio.addEventListener(type, fn); handlers.push([type, fn]); };
    const finish = (error) => {
      if (settled) return;
      settled = true;
      cancelFrame(frame); clearInterval(watch);
      for (const [type, fn] of handlers) audio.removeEventListener(type, fn);
      if (shared) audioBusy = false;
      if (error) reject(error); else resolve();
    };
    const tick = () => {
      if (!words) words = spreadWords(text, Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : text.length / 15);
      while (index + 1 < words.length && words[index + 1].start <= audio.currentTime) { index++; word(index, words[index].text); }
      if (!settled && !audio.ended) frame = frameLater(tick);
    };
    on('ended', () => finish());
    on('error', () => finish(voiceError('voice_playback_failed')));
    on('loadedmetadata', () => {
      if (skip > 0 && Number.isFinite(audio.duration) && skip < audio.duration - 0.5) { try { audio.currentTime = skip; } catch { /* pas de saut possible */ } }
    });
    // La lecture doit avancer : un élément qui ne bouge plus pendant VOICE_LIMITS.playStallMs (démarrage compris) est abandonné.
    watch = setInterval(() => {
      const now = Date.now(), t = Number(audio.currentTime) || 0;
      if (t !== lastTime) { lastTime = t; movedAt = now; } else if (now - movedAt > VOICE_LIMITS.playStallMs) finish(voiceError('voice_playback_stalled'));
    }, 250);
    register({ cancel() { try { audio.pause(); } catch { /* déjà arrêté */ } finish(); } });
    if (settled) return;
    try {
      audio.src = url;
      Promise.resolve(audio.play()).then(() => { if (!settled) { onPlaying?.(); tick(); } }, (error) => finish(error || voiceError('voice_playback_failed')));
    } catch (error) { finish(error); }
  });
}

/** Repli quand l'élément audio est refusé : le fichier décodé et joué par Web Audio, si son contexte a été débloqué. */
async function playBuffer(bytes, { text, skip, word, register, onPlaying }) {
  const context = await outputContext();
  if (!context) return false;
  const decoded = await decodeAudio(context, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const source = context.createBufferSource();
  source.buffer = decoded; source.connect(context.destination);
  const offset = skip > 0 && skip < decoded.duration - 0.5 ? skip : 0, startTime = context.currentTime - offset;
  const words = spreadWords(text, decoded.duration);
  let index = -1, frame = 0, done = false;
  await new Promise((resolve) => {
    const end = () => { if (done) return; done = true; cancelFrame(frame); clearTimeout(cap); resolve(); };
    const cap = setTimeout(end, (decoded.duration - offset) * 1000 + VOICE_LIMITS.outputStallMs + 500);
    register({ cancel() { try { source.stop(); } catch { /* déjà fini */ } end(); } });
    if (done) return;
    source.onended = end;
    source.start(0, offset);
    onPlaying?.();
    const tick = () => {
      const elapsed = context.currentTime - startTime;
      while (index + 1 < words.length && words[index + 1].start <= elapsed) { index++; word(index, words[index].text); }
      if (!done) frame = frameLater(tick);
    };
    tick();
  });
  return true;
}

let sayRun = null; // la phrase en cours : { controller, cancelled }

async function say(text, { voice: voiceName, onWord } = {}) {
  stop();
  if (!String(text ?? '').trim()) throw voiceError('voice_empty_text');
  emit('voice:say', { text: String(text) }); // avant le son : la phrase peut s'afficher même si la voix tombe en panne
  // stop() annule cette phrase à tout moment, y compris pendant que le serveur la prépare : la requête est interrompue.
  const run = { controller: new AbortController(), cancelled: false };
  sayRun = run;
  const signal = run.controller.signal;
  let started = false;
  const begin = () => { if (!started && !run.cancelled) { started = true; setState('speaking'); duck(true); } };
  const word = (index, w) => { try { onWord?.(index, w); } catch { /* rappel de l'appelant */ } emit('voice:word', { index, text: w, source: 'said' }); };
  const register = (handle) => { if (sayRun === run) speaking = handle; if (run.cancelled) handle.cancel(); };
  const request = () => post('/api/voice/say', JSON.stringify({ text, ...(voiceName ? { voice: voiceName } : {}) }), { 'Content-Type': 'application/json' }, { signal });
  try {
    let response = await request();
    if (run.cancelled) return { cancelled: true };
    let skip = 0, stream = false;
    try { stream = response.headers?.get?.('X-Voice-Stream') === '1'; } catch { /* en-tête illisible : fichier entier */ }
    if (stream) {
      // Phrase neuve : jouée au fil de l'eau. La durée n'est pas connue d'avance : les mots suivent une estimation (15 caractères par seconde).
      const words = spreadWords(text, text.length / 15);
      let index = -1;
      try {
        const played = await playStream(response, {
          register,
          onStart: begin,
          onTick: (elapsed) => { while (index + 1 < words.length && words[index + 1].start <= elapsed) { index++; word(index, words[index].text); } },
        });
        if (played) return { cancelled: run.cancelled };
      } catch (error) {
        if (run.cancelled) return { cancelled: true };
        // La voie rapide a lâché en route : on redemande la même phrase, que le serveur rend d'un bloc (gardée en cache,
        // ou attendue pendant qu'il la finit), et on la joue par l'élément audio en sautant ce qui a déjà été entendu.
        skip = Math.max(0, (error?.heard || 0) - 0.3);
        response = await request();
        if (run.cancelled) return { cancelled: true };
      }
    }
    const bytes = repairWav(new Uint8Array(await withTimeout(response.arrayBuffer(), VOICE_LIMITS.sayBodyMs)));
    if (run.cancelled) return { cancelled: true };
    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    begin();
    const options = { text, skip, word, register, onPlaying: begin };
    try {
      await playElement(url, options);
    } catch (error) {
      if (run.cancelled) return { cancelled: true };
      // Son refusé hors d'un geste : Web Audio, s'il a été débloqué par un clic, peut encore le dire.
      if (error?.name !== 'NotAllowedError' || !(await playBuffer(bytes, options).catch(() => false))) throw error;
    } finally { URL.revokeObjectURL(url); }
    return { cancelled: run.cancelled };
  } catch (error) {
    if (run.cancelled) return { cancelled: true };
    throw error;
  } finally {
    try { run.controller.abort(); } catch { /* requête déjà finie : on libère ce qui pourrait encore arriver */ }
    if (sayRun === run) { sayRun = null; speaking = null; }
    if (started) duck(false);
    // Toujours revenir au repos quand plus rien ne parle ni n'écoute, même si cette phrase n'avait pas commencé : sinon,
    // une phrase remplacée puis une remplaçante annulée laissaient l'état « speaking », et la musique à 15 %.
    if (!sayRun && !recording && state === 'speaking') setState('idle');
  }
}

/**
 * Fin de parole (autoStop de listen()) : reçoit le niveau du micro (RMS, 0 à 1) et l'instant (ms), image après image, et
 * dit s'il faut arrêter l'écoute. Règle : un niveau compte comme du son s'il dépasse max(`floor`, référence × `ratio`) ;
 * on arrête après `silenceMs` sans son, une fois quelque chose entendu, et au moins `minMs` après le premier son.
 * Sans rien entendu, on ne s'arrête jamais (c'est `maxMs` de listen() qui coupe).
 *
 * La référence est le plus fort niveau entendu, mesuré sur le niveau lissé sur ~`smoothMs` (moyenne glissante
 * exponentielle) et non sur une image seule : une image ne dure que 5 ms, une consonne explosive (« p », « t ») ou un
 * claquement y monte trois à cinq fois plus haut que la voix. Avec ce pic brut, un air fredonné après la phrase
 * (« c'est quoi cette musique déjà ? » puis l'air) passait sous le seuil et l'écoute coupait au milieu de l'air.
 * `smoothMs: 0` redonne la règle d'avant (pic brut).
 */
export function createEndpointer({ silenceMs = 1000, minMs = 1200, floor = 0.008, ratio = 0.15, smoothMs = 200, latch = true } = {}) {
  let peak = 0, smooth = 0, last = null, heardAt = null, quietSince = null, done = false;
  return {
    /** Un niveau mesuré à l'instant `now` (ms, croissant) → true s'il faut arrêter l'écoute (et true ensuite). */
    push(level, now) {
      if (done && latch) return true; // latch à false : le décompte repart si la personne reprend la parole
      const v = Number.isFinite(level) && level > 0 ? level : 0;
      if (last === null || !(smoothMs > 0)) smooth = v;
      else smooth += (v - smooth) * (1 - Math.exp(-Math.max(0, now - last) / smoothMs));
      last = now;
      peak = Math.max(peak, smooth);
      const loud = v > Math.max(floor, peak * ratio); // au-dessus du fond sonore, y compris pour un fredonnement doux
      if (loud) { heardAt ??= now; quietSince = null; } else if (heardAt !== null) quietSince ??= now;
      done = heardAt !== null && quietSince !== null && now - quietSince > silenceMs && now - heardAt > minMs;
      return done;
    },
    /** Le seuil courant, au-dessus duquel un niveau compte comme du son. */
    get threshold() { return Math.max(floor, peak * ratio); },
    get heard() { return heardAt !== null; },
    /** Durée du silence en cours à l'instant `now` (0 tant qu'on parle, qu'on n'a rien entendu, ou avant `minMs`). */
    quietFor(now) { return heardAt !== null && quietSince !== null && now - heardAt > minMs ? now - quietSince : 0; },
  };
}

// --- Micro ---
// Le micro reste ouvert deux minutes après la dernière écoute : certains navigateurs redemandent l'autorisation à chaque
// ouverture (retour d'Ethan : « ça me demande la permission à chaque clic »), et la seconde prise du fredonnement suit
// la première de près. Passé ce délai, il est rendu et le voyant du navigateur s'éteint.
// Entre deux écoutes, la piste gardée est désactivée (`enabled = false`) : elle ne capte plus rien, sans être rendue.
// Elle est rendue aussi quand la page est fermée (`pagehide`) ou masquée plus de VOICE_LIMITS.micHiddenMs, et rouverte
// proprement si elle est morte (débranchée, coupée par le système, muette) : sinon l'écoute enregistrait du silence.
const MIC_KEEP_MS = 120000;
let micStream = null, micTimer = 0, micHiddenTimer = 0, micOpening = null;
let micUsers = 0; // écoutes en cours sur la piste partagée : elle n'est désactivée ni rendue tant qu'il en reste une
const trackAlive = (track) => track.readyState === 'live' && !track.muted;
const audioTracks = (stream) => { try { return stream?.getAudioTracks?.() || []; } catch { return []; } };
function setMicrophoneOn(stream, on) { for (const track of audioTracks(stream)) { try { track.enabled = on; } catch { /* piste rendue */ } } }
function dropMicrophone() {
  clearTimeout(micTimer); clearTimeout(micHiddenTimer);
  const stream = micStream;
  micStream = null;
  try { stream?.getTracks?.().forEach((track) => track.stop()); } catch { /* déjà rendue */ }
}
async function microphone() {
  clearTimeout(micTimer); clearTimeout(micHiddenTimer);
  const tracks = audioTracks(micStream);
  if (tracks.length && tracks.some(trackAlive)) { setMicrophoneOn(micStream, true); return micStream; }
  if (micStream) dropMicrophone(); // piste morte : rendue, puis rouverte
  if (micOpening) return micOpening;
  if (!globalThis.navigator?.mediaDevices?.getUserMedia) throw voiceError('microphone_unavailable');
  micOpening = (async () => {
    const opened = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    micStream = opened;
    for (const track of audioTracks(opened)) track.addEventListener?.('ended', () => { if (micStream === opened) micStream = null; });
    return opened;
  })().finally(() => { micOpening = null; });
  return micOpening;
}
function releaseMicrophoneSoon() {
  if (micUsers > 0) return; // une écoute plus récente se sert encore de la piste
  clearTimeout(micTimer);
  setMicrophoneOn(micStream, false);
  micTimer = setTimeout(dropMicrophone, MIC_KEEP_MS);
}
document.addEventListener?.('visibilitychange', () => {
  clearTimeout(micHiddenTimer);
  if (document.visibilityState === 'hidden') micHiddenTimer = setTimeout(() => { if (!micUsers) dropMicrophone(); }, VOICE_LIMITS.micHiddenMs);
});
window.addEventListener?.('pagehide', () => { stop(); dropMicrophone(); });

// --- Phrase inachevée ---
// Retour de Titouan (essai réel) : « fais-moi une playlist qui part de…, et qui aille… » a été coupé à la pause, et la
// destination manquait. Quand les derniers mots reconnus annoncent une suite, l'écoute attend 2,4 s de silence au lieu de 1 s.
const UNFINISHED_SILENCE_MS = 2400, LIVE_LAG_MS = 300;
// « playlist » en dernier mot appelle presque toujours une suite (« … pour mon voyage à São Paulo », « … Ghibli ») : au
// pitch, une respiration à cet endroit ne doit pas envoyer « fais-moi une playlist » toute seule.
const DANGLING = new Set(['playlist', 'et', 'ou', 'mais', 'puis', 'donc', 'qui', 'que', 'de', 'du', 'des', 'd', 'a', 'au', 'aux', 'vers', 'jusqu', 'jusqua', 'pour', 'par', 'avec', 'en', 'dans', 'sur', 'chez', 'sans', 'depuis', 'comme', 'le', 'la', 'les', 'l', 'un', 'une', 'mon', 'ma', 'mes', 'ton', 'ta', 'ce', 'cette', 'aille', 'va', 'vais', 'pars', 'part', 'finis', 'finit', 'arrive', 'passant', 'passe', 'genre', 'style']);
/** Vrai si la phrase annonce un air à fredonner (« c'est quoi cette musique déjà ? », « j'ai un air dans la tête »). */
export function expectsHum(text) {
  const t = shortcutText(text);
  return Boolean(t) && HUM.test(t);
}

/** Vrai si la phrase s'arrête sur un mot qui en appelle un autre, ou sur une virgule. Une phrase vide n'est pas « inachevée ». */
export function looksUnfinished(text) {
  const raw = String(text || '').trim();
  if (!raw) return false;
  if (/[,;:]$/.test(raw)) return true;
  const words = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/'/g, ' ').trim().split(/\s+/);
  const last = words.at(-1) || '';
  // « Qui » ne laisse la phrase en suspens qu'après un nom (« l'artiste qui », « une playlist qui ») : « c'est qui ? »,
  // la question la plus courante, est finie et ne doit pas attendre 2,4 s de silence. (« C'est que… » reste inachevé.)
  if (last === 'qui' && words.at(-2) === 'est') return false;
  return DANGLING.has(last) || (last === 'a' && words.at(-2) === 'jusqu');
}

// --- Transcription en direct ---

/** Rééchantillonne à la volée vers `to` Hz (interpolation linéaire) et rend du PCM 16 bits. `state.pos` suit la position entre deux blocs. */
export function resampleInt16(input, from, to, state = { pos: 0 }) {
  const ratio = from / to, out = [];
  let pos = state.pos;
  for (; pos < input.length; pos += ratio) {
    const i = Math.floor(pos), a = input[i], b = input[Math.min(i + 1, input.length - 1)];
    const v = a + (b - a) * (pos - i);
    out.push(Math.max(-32768, Math.min(32767, Math.round(v * 32767))));
  }
  state.pos = pos - input.length;
  return Int16Array.from(out);
}

/**
 * Dit quand Gradium estime que la personne a fini de parler : son avis doit rester au-dessus du seuil pendant `holdMs`
 * sans retomber, avec des mots reconnus, et pas avant `minMs` d'écoute.
 * Premier réglage (deux avis de suite, 0,5 s) : en essai réel, une hésitation suffisait (« c'est… qui l'artiste » coupé
 * à « c'est »). On attend maintenant 1,3 s d'avis continu, un peu plus que le silence mesuré au micro (1 s) : Gradium ne
 * sert donc que de filet, quand le bruit de la salle empêche le micro de voir le silence.
 */
export function createTurnDetector({ threshold = 0.85, holdMs = 1300, minMs = 1500 } = {}) {
  let since = null, quietSince = null, lastSeq = -1;
  return {
    push({ text, quiet, seq }, now) {
      since ??= now;
      if (seq !== lastSeq) {
        lastSeq = seq;
        if (text && typeof quiet === 'number' && quiet >= threshold) quietSince ??= now; else quietSince = null;
      }
      return quietSince !== null && now - quietSince >= holdMs && now - since >= minMs;
    },
  };
}

const LIVE_SEND_MS = 240; // un envoi toutes les 240 ms : trois morceaux de 80 ms, la cadence que Gradium attend

/**
 * Capte le micro en PCM 16 bits à 24 kHz, bloc par bloc, pour la transcription en direct et comme copie de secours de
 * l'enregistrement. ScriptProcessorNode est déprécié mais présent dans Chrome, Safari et Firefox ; un AudioWorklet
 * demanderait un module en blob:, que la CSP de la page refuse. Rend null si le navigateur n'en a pas.
 */
function createCapture(context, source, onBlock) {
  if (typeof context?.createScriptProcessor !== 'function') return null;
  try {
    const node = context.createScriptProcessor(4096, 1, 1), mute = context.createGain(), position = { pos: 0 };
    mute.gain.value = 0;
    node.onaudioprocess = (event) => { try { onBlock(resampleInt16(event.inputBuffer.getChannelData(0), context.sampleRate, SAMPLE_RATE, position)); } catch { /* bloc perdu */ } };
    source.connect(node); node.connect(mute); mute.connect(context.destination); // le nœud ne tourne que relié à une sortie ; le gain à zéro ne fait rien entendre
    let plugged = true;
    return {
      unplug() {
        if (!plugged) return;
        plugged = false; node.onaudioprocess = null;
        try { source.disconnect(node); } catch { /* déjà débranché */ }
        try { node.disconnect(); mute.disconnect(); } catch { /* déjà débranché */ }
      },
    };
  } catch { return null; }
}

/**
 * La transcription en direct. Le son capté avant que la session soit ouverte n'est pas perdu : il part avec le premier
 * envoi. `finish()` rend { text, words } ou null si la voie directe a échoué ou n'a reçu aucun son (l'appelant transcrit
 * alors l'enregistrement entier). Aucune erreur ne remonte : cette voie est un gain de temps, pas une dépendance.
 */
function startLive(onText) {
  let id = null, failed = false, waiting = [], sending = Promise.resolve(), latest = { text: '', quiet: null, seq: 0 }, sent = 0;
  const turn = createTurnDetector();
  const call = async (path, body, type, ms) => {
    const limit = timeoutSignal(ms);
    try {
      const response = await fetch(path, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': type }, body, signal: limit.signal });
      if (!response.ok) throw voiceError('live_failed');
      return await response.json();
    } finally { limit.clear(); }
  };
  const opening = call('/api/voice/live', '{}', 'application/json', VOICE_LIMITS.liveOpenMs)
    .then((opened) => { id = opened?.id ? String(opened.id) : null; if (!id) failed = true; }).catch(() => { failed = true; });
  const flush = () => {
    if (failed || !id || !waiting.length) return sending;
    const total = waiting.reduce((n, part) => n + part.length, 0), body = new Int16Array(total);
    let at = 0; for (const part of waiting) { body.set(part, at); at += part.length; }
    waiting = []; sent += total;
    sending = sending
      .then(() => call(`/api/voice/live/${encodeURIComponent(id)}`, body, 'application/octet-stream', VOICE_LIMITS.liveSendMs))
      .then((now) => {
        latest = { text: now?.text || '', quiet: now?.quiet, seq: latest.seq + 1 };
        // L'appelant suit le texte au fil de l'eau (la pastille s'en sert pour repérer un air sans paroles).
        try { onText?.(latest.text); } catch { /* rappel de l'appelant */ }
      })
      .catch(() => { failed = true; });
    return sending;
  };
  const pump = setInterval(flush, LIVE_SEND_MS);
  return {
    push(block) { if (!failed) waiting.push(block); },
    turnEnded: (now) => !failed && turn.push(latest, now),
    /** La voie directe est ouverte et n'a pas échoué. */
    active: () => !failed && id !== null,
    /** Le texte reconnu jusqu'ici (en retard d'une seconde environ sur la voix), ou '' si la voie directe ne marche pas. */
    heardSoFar: () => (failed ? '' : latest.text),
    async finish() {
      clearInterval(pump);
      await opening; await flush(); await sending;
      // Rien n'est parti (contexte audio endormi, capture absente) : la session n'a rien entendu, on ne la croit pas.
      if (failed || !id || !sent) return null;
      const done = id; id = null;
      try {
        const heard = await call(`/api/voice/live/${encodeURIComponent(done)}/end`, '{}', 'application/json', VOICE_LIMITS.liveEndMs);
        return typeof heard?.text === 'string' && Array.isArray(heard.words) ? heard : null;
      } catch { return null; }
    },
    /** Écoute interrompue sans conclusion : on débranche, la session s'éteint seule côté serveur. */
    abandon() { clearInterval(pump); failed = true; },
  };
}

/**
 * Le contexte audio de l'écoute, réveillé si possible. Un contexte neuf créé après l'ouverture du micro (hors du geste)
 * peut rester endormi : l'analyse du niveau ne voyait que des zéros et l'arrêt au silence ne venait jamais. On prend
 * alors celui de la sortie, débloqué au premier clic. `own` : contexte à fermer après l'écoute.
 */
async function inputContext() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return { context: null, own: false };
  let context = null;
  try { context = new Context(); } catch { context = null; }
  if (context && context.state !== 'running') await withTimeout(Promise.resolve(context.resume?.()).catch(() => {}), VOICE_LIMITS.resumeMs).catch(() => {});
  if (context?.state === 'running') return { context, own: true };
  const shared = await outputContext();
  if (shared) { closeContext(context); return { context: shared, own: false }; }
  return { context, own: Boolean(context) };
}

/** Niveau du micro (RMS). getFloatTimeDomainData manque avant Safari 14.1 : on lit alors les octets. */
function micLevel(analyser, floats, bytes) {
  let sum = 0;
  if (typeof analyser.getFloatTimeDomainData === 'function') {
    analyser.getFloatTimeDomainData(floats);
    for (let i = 0; i < floats.length; i++) sum += floats[i] * floats[i];
    return Math.sqrt(sum / floats.length);
  }
  analyser.getByteTimeDomainData(bytes);
  for (let i = 0; i < bytes.length; i++) { const v = (bytes[i] - 128) / 128; sum += v * v; }
  return Math.sqrt(sum / bytes.length);
}

async function listen({ maxMs = 12000, onLevel, autoStop = false, silenceMs = 1000, onWav, onLive, transcribe = true } = {}) {
  stop();
  const level = (v) => { try { onLevel?.(v); } catch { /* rappel de l'appelant */ } };
  // stop() pendant que le micro s'ouvre (fenêtre d'autorisation comprise) : l'écoute s'arrête avant d'avoir commencé.
  let stopRequested = false, wakeOpening = null;
  const opening = { stop() { stopRequested = true; wakeOpening?.(); } };
  recording = opening;
  let counted = false;
  const stopEarly = () => {
    if (counted) { micUsers--; counted = false; }
    if (recording === opening) recording = null;
    releaseMicrophoneSoon();
    return { text: '', words: [], wav: encodeWav(new Float32Array(0), SAMPLE_RATE), speechEnd: 0, cancelled: true };
  };
  let stream;
  try { stream = await new Promise((resolve, reject) => { wakeOpening = () => resolve(null); microphone().then(resolve, reject); }); }
  catch (error) { if (recording === opening) recording = null; throw error; }
  if (stopRequested || !stream) return stopEarly();
  micUsers++; counted = true;
  setMicrophoneOn(stream, true);
  const { context, own } = await inputContext();
  if (stopRequested) { if (own) closeContext(context); return stopEarly(); }

  // Niveau du micro, pour animer le beat pendant qu'on parle ; copie PCM de secours ; transcription en direct.
  // Si la voie directe échoue à n'importe quel moment, l'enregistrement entier est transcrit d'un bloc, comme avant.
  const pcm = [], live = transcribe ? startLive(onLive) : null;
  let micSource = null, analyser = null, capture = null;
  if (context) {
    try { micSource = context.createMediaStreamSource(stream); analyser = context.createAnalyser(); analyser.fftSize = 256; micSource.connect(analyser); } catch { analyser = null; }
    if (micSource) capture = createCapture(context, micSource, (block) => { pcm.push(block); live?.push(block); });
  }

  const chunks = [];
  let recorder = null, ended = false, frame = 0, resolveStopped;
  const stopped = new Promise((resolve) => { resolveStopped = resolve; });
  // Fin de l'écoute, quelle qu'en soit la cause. Un MediaRecorder qui ne rend jamais son dernier morceau ne bloque pas.
  const end = () => {
    if (ended) return;
    ended = true;
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop(); } catch { resolveStopped(); }
      setTimeout(resolveStopped, VOICE_LIMITS.recorderStopMs);
    } else resolveStopped();
  };
  try { if (typeof MediaRecorder === 'function') recorder = new MediaRecorder(stream); } catch { recorder = null; }
  if (recorder) {
    recorder.addEventListener('dataavailable', (event) => { if (event.data?.size) chunks.push(event.data); });
    recorder.addEventListener('stop', () => resolveStopped());
    recorder.addEventListener('error', end);
  }
  // Piste coupée pendant l'écoute (micro débranché, coupé par le système) : on s'arrête avec ce qu'on a.
  const tracks = audioTracks(stream);
  for (const track of tracks) track.addEventListener?.('ended', end);

  const floats = analyser ? new Float32Array(analyser.fftSize) : null, bytes = analyser ? new Uint8Array(analyser.fftSize) : null;
  // autoStop : on s'arrête seul après `silenceMs` de silence (1 s), une fois qu'on a entendu quelque chose (voix ou air fredonné).
  const endpointer = createEndpointer({ silenceMs, latch: false });
  let lastSoFar = '', textChangedAt = 0;
  const meter = () => {
    if (ended) return;
    // Niveau = énergie du signal (RMS). Une moyenne du spectre sous-estime un son tenu : un air fredonné paraissait
    // « silencieux » à côté de la parole, et l'écoute s'arrêtait avant la fin de l'air.
    let value = 0;
    try { value = analyser ? micLevel(analyser, floats, bytes) : 0; } catch { value = 0; }
    level(Math.min(1, value * 2));
    // Deux façons de savoir qu'on a fini de parler : le silence mesuré au micro, ou l'avis de Gradium, qui tient mieux
    // dans une salle bruyante (il n'est écouté que si des mots ont été reconnus : un air fredonné n'en a pas).
    const now = performance.now();
    if (autoStop) {
      // Les deux décomptes tournent ensemble ; l'avis de Gradium et le silence court ne suffisent que si la phrase a l'air finie.
      endpointer.push(value, now);
      const quiet = endpointer.quietFor(now);
      // Le texte en direct arrive une seconde après la voix : on lui laisse 0,3 s de plus que le silence court pour
      // rattraper les derniers mots, puis on regarde si la phrase a l'air finie. Inachevée (« … et qui aille »,
      // « jusqu'à ») : on attend 2,4 s de silence, le temps de la reprendre. Sans texte en direct : le silence court seul.
      const following = Boolean(live?.active?.());
      const soFar = following ? live.heardSoFar() : '';
      // « C'est quoi ce son ? » annonce un air : on laisse le temps de le commencer (2,4 s), et on n'écoute plus l'avis de
      // Gradium sur la fin de phrase, qui prend un fredonnement pour du silence. Retour d'Ethan : l'air fredonné dans
      // la foulée était coupé, et l'agent le redemandait.
      if (soFar !== lastSoFar) { lastSoFar = soFar; textChangedAt = now; }
      // … mais seulement jusqu'à ce que l'air ait commencé : dès que du son continue plus d'une seconde et demie après
      // les derniers mots reconnus, c'est l'air, et son silence de fin se compte comme celui d'une phrase.
      const humStarted = now - quiet - textChangedAt > 1500;
      const humNext = following && expectsHum(soFar);
      const unfinished = following && ((humNext && !humStarted) || looksUnfinished(soFar));
      if (quiet > Math.max(silenceMs, UNFINISHED_SILENCE_MS) || (!unfinished && (quiet > silenceMs + (following ? LIVE_LAG_MS : 0) || (!humNext && live?.turnEnded(now))))) return end();
    }
    frame = frameLater(meter);
  };

  let timer = 0;
  try {
    if (recorder) { try { recorder.start(); } catch { recorder = null; } }
    if (!recorder && !capture) throw voiceError('microphone_unavailable');
    setState('listening'); duck(true);
    timer = setTimeout(end, maxMs);
    recording = { stop: end };
    if (onLevel || autoStop) meter();
    await stopped;
    setState('thinking');
    capture?.unplug();
    const finishing = live ? live.finish() : null; // la conclusion de l'écoute en direct part tout de suite, pendant le décodage
    // L'enregistrement du navigateur d'abord ; s'il ne se décode pas (format inconnu, Safari ancien), la copie PCM.
    let wav = chunks.length ? await toWav(new Blob(chunks, { type: recorder?.mimeType || chunks[0].type || '' })).catch(() => null) : null;
    if (!wav && pcm.length) wav = wavFromPcm(pcm);
    if (!wav) { finishing?.catch(() => {}); throw voiceError('voice_nothing_recorded'); }
    // L'enregistrement est prêt avant sa transcription : l'appelant peut lancer autre chose en parallèle (reconnaissance d'un air).
    // Second argument : le texte reconnu en direct jusque-là ('' pour un air sans paroles, ou sans voie directe).
    try { onWav?.(wav, live?.heardSoFar?.() || ''); } catch { /* l'appelant gère ses erreurs */ }
    // Une prise faite pour un air n'a rien à transcrire : on rend le son seul, deux à trois secondes plus tôt.
    if (!transcribe) return { text: '', words: [], wav, speechEnd: 0 };
    const heard = (await finishing) || await (await post('/api/voice/listen', wav, { 'Content-Type': 'audio/wav' }, { timeoutMs: VOICE_LIMITS.transcribeMs })).json();
    if (typeof heard?.text !== 'string') throw voiceError('voice_transcription_invalid');
    if (!Array.isArray(heard.words)) heard.words = [];
    // L'enregistrement lui-même, et la fin du dernier mot : le lot fredonnement s'en sert pour ne garder que l'air.
    heard.wav = wav;
    heard.speechEnd = heard.words.length ? Number(heard.words[heard.words.length - 1]?.stop) || 0 : 0;
    emit('voice:heard', heard);
    return heard;
  } finally {
    ended = true;
    clearTimeout(timer); cancelFrame(frame);
    if (recording === opening || recording?.stop === end) recording = null;
    live?.abandon(); capture?.unplug();
    try { micSource?.disconnect(); } catch { /* déjà débranché */ }
    for (const track of tracks) track.removeEventListener?.('ended', end);
    if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch { /* déjà arrêté */ } }
    if (counted) { micUsers--; counted = false; }
    releaseMicrophoneSoon();
    if (own) closeContext(context);
    duck(false); if (!recording && !sayRun) setState('idle');
  }
}

/** Arrête tout, à tout moment : l'écoute (qui rend ce qu'elle a entendu), la phrase en cours ou celle qui se prépare. */
function stop() {
  try { recording?.stop(); } catch { /* écoute déjà finie */ }
  if (sayRun) { sayRun.cancelled = true; try { sayRun.controller.abort(); } catch { /* déjà interrompue */ } }
  try { speaking?.cancel(); } catch { /* déjà coupée */ }
}

// Une vraie biographie Deezer cite la page de l'artiste (www.deezer.com/…/artist/…) ; une fiche préparée qui cite l'API
// (api.deezer.com/artist/…) pour un fait de catalogue n'en est pas une.
const fromDeezer = (f) => !f?.prepared && (f?.sources || []).some((url) => /\/\/(?:www\.)?deezer\.com\/(?:\w\w\/)?artist\//.test(url));

/**
 * La fiche d'un artiste. Ordre des sources : la biographie écrite par Deezer d'abord (compte connecté), puis Wikidata et
 * Wikipédia, puis MusicBrainz. Une fiche déjà gardée à partir de Deezer, ou préparée à la main, sort sans rien rappeler.
 */
async function fiche(artistId) {
  const id = encodeURIComponent(artistId);
  const kept = await fetchWithin(`/api/fiche/${id}?cached=1`, { cache: 'no-store' }, VOICE_LIMITS.ficheStepMs).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (kept && (fromDeezer(kept) || kept.sources?.length === 0 || kept.prepared)) return kept;
  // Chaque étape a son délai : une source qui ne répond pas ne laisse plus la fiche (et sa voix) muette sans fin.
  const viaDeezer = await withTimeout(ficheFromDeezer(artistId), VOICE_LIMITS.deezerBioMs).catch(() => null);
  if (viaDeezer && !viaDeezer.catalog) return viaDeezer; // une vraie biographie écrite par Deezer
  if (kept) return kept; // pas de bio chez Deezer (ou pas connecté) : la fiche Wikipédia déjà en cache
  // Dernier recours compris dans la demande : sans fiche vérifiée, le serveur rend ce que le catalogue Deezer montre
  // de l'artiste (style, fans, titres, proches), marqué `catalog`. On ne répond « je ne trouve pas » que s'il n'y a rien.
  const response = await fetchWithin(`/api/fiche/${id}?catalog=1`, { cache: 'no-store' }, VOICE_LIMITS.ficheMs);
  // Wikipédia a été consulté par le serveur : sa fiche vérifiée passe avant les seuls chiffres du catalogue lus chez Deezer.
  if (response.ok) { const found = await response.json(); return found.catalog && viaDeezer ? viaDeezer : found; }
  if (viaDeezer) return viaDeezer;
  if (response.status === 404) return null;
  throw voiceError('fiche_failed');
}

/**
 * Prépare les fiches et leurs voix pour une liste d'artistes (ceux du voyage, avant la démo) : chaque fiche est cherchée
 * dans l'ordre des sources, puis sa phrase est générée et gardée, sans être jouée. `onStep(i, total, nom ou null)`.
 */
async function prepare(artistIds, onStep) {
  const done = [];
  for (let i = 0; i < artistIds.length; i++) {
    const found = await fiche(artistIds[i]).catch(() => null);
    // Une phrase neuve arrive au fil de l'eau : on ferme la réponse, le serveur finit la synthèse et la garde en cache.
    if (found) await post('/api/voice/say', JSON.stringify({ text: ficheSpeech(found).text }), { 'Content-Type': 'application/json' }).then((r) => { try { r.body?.cancel?.()?.catch?.(() => {}); } catch { /* déjà lue */ } }).catch(() => null);
    done.push({ artistId: String(artistIds[i]), name: found?.name || null, source: found ? (found.catalog ? 'Catalogue' : fromDeezer(found) ? 'Deezer' : 'Wikipédia') : null });
    onStep?.(i + 1, artistIds.length, found?.name || null);
    await new Promise((r) => setTimeout(r, 400));
  }
  return done;
}

/**
 * La biographie que Deezer publie sur un artiste (API connectée, par le relais /api/pipe), remise au serveur qui la
 * réduit pour la voix et la garde. Rend null si personne n'est connecté à Deezer ou si Deezer n'a pas de bio.
 */
async function ficheFromDeezer(artistId) {
  const session = await fetchWithin('/api/session', { credentials: 'same-origin', cache: 'no-store' }, VOICE_LIMITS.ficheStepMs).then((r) => r.json());
  if (!session?.authenticated) return null;
  const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf };
  const ask = (query) => fetchWithin('/api/pipe', { method: 'POST', credentials: 'same-origin', headers, body: JSON.stringify({ query, variables: { id: String(artistId) } }) }, VOICE_LIMITS.ficheStepMs).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  // Une requête GraphQL échoue en entier si un seul champ n'existe pas : on essaie les formes connues l'une après l'autre.
  let artist = null;
  for (const query of BIO_QUERIES) { artist = (await ask(query))?.data?.artist; if (artist?.name) break; }
  let facts = null;
  for (const query of FACTS_QUERIES) { facts = factsFromGraphql(await ask(query)); if (facts) break; }
  const name = artist?.name || facts?.name;
  if (!name) return null;
  const bio = [artist?.bio?.full, artist?.bio?.summary].find((text) => typeof text === 'string' && text.trim().length >= 40);
  const send = (path, body) => fetchWithin(`/api/fiche/${encodeURIComponent(artistId)}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, VOICE_LIMITS.ficheMs).then((r) => (r.ok ? r.json() : null));
  if (bio) return send('bio', { name, bio, ...(facts ? { facts } : {}) });
  // Pas de biographie chez Deezer : ses chiffres suffisent à une fiche « catalogue », sans passer par l'API publique et son quota.
  return facts && (facts.fans != null || facts.topTracks.length) ? send('facts', { name, facts }) : null;
}

// Par le compte connecté (GraphQL), pas par l'API publique : pas de quota de 50 appels par 5 s partagé avec la page.
export const BIO_QUERIES = [
  'query($id: String!) { artist(artistId: $id) { name bio { full source } } }',
  'query($id: String!) { artist(artistId: $id) { name bio { summary } } }',
];
export const FACTS_QUERIES = [
  'query($id: String!) { artist(artistId: $id) { name fansCount topTracks(first: 3) { edges { node { title } } } relatedArtist(first: 3) { edges { node { name } } } } }',
  'query($id: String!) { artist(artistId: $id) { name fansCount } }',
];
/** Les chiffres d'un artiste lus dans une réponse GraphQL (fans, titres phares, artistes proches), ou null si la requête a échoué. */
export function factsFromGraphql(reply) {
  const artist = reply?.data?.artist;
  if (!artist?.name || reply?.errors?.length) return null;
  const nodes = (list) => (Array.isArray(list?.edges) ? list.edges.map((e) => e?.node) : Array.isArray(list) ? list : []).filter(Boolean);
  const text = (value) => (typeof value === 'string' ? value.trim().slice(0, 120) : '');
  return {
    name: text(artist.name), fans: Number.isFinite(artist.fansCount) ? artist.fansCount : null, genres: [],
    topTracks: nodes(artist.topTracks).map((t) => ({ id: 0, title: text(t.title) })).filter((t) => t.title).slice(0, 3),
    related: nodes(artist.relatedArtist).map((a) => ({ id: 0, name: text(a.name) })).filter((a) => a.name).slice(0, 5),
    firstRelease: null, lastRelease: null,
  };
}

/**
 * Ce que la voix dit d'une fiche : les premières phrases entières qui tiennent en `max` caractères (130, soit huit
 * secondes environ à la cadence de la voix ; 200 donnait encore douze secondes, trop long à l'écoute), au moins la première. Le texte complet reste affiché dans la fiche. Demande d'Ethan : plus court à l'oreille.
 */
export function shortBio(text, max = 130) {
  const sentences = String(text || '').replace(/\s+/g, ' ').trim().match(/[^.!?…]+[.!?…]+(?=\s|$)|[^.!?…]+$/g) || [];
  let out = '';
  for (const sentence of sentences) {
    const next = out ? `${out} ${sentence.trim()}` : sentence.trim();
    if (out && next.length > max && out.length > 20) break; // une « phrase » de deux lettres (« J. » de J. Cole) n'en est pas une
    out = next;
  }
  return out;
}

/**
 * Ce que la voix dit d'une fiche, la fiche à afficher et la raison à afficher dessous.
 * Le voyage figé du pitch a sa fiche écrite pour lui (`fiche.voyage`) : elle n'est prise que si la fiche est ouverte avec
 * la raison de ce voyage-là, donc depuis lui. Son texte dit déjà pourquoi l'artiste est là : la raison n'est ni dite ni
 * affichée une seconde fois. Partout ailleurs : les premières phrases, puis la raison. Une fiche sans texte lisible dit
 * au moins le nom : la voix ne reste pas muette.
 */
export function ficheSpeech(found, why) {
  const voyage = found?.voyage;
  const same = (a, b) => String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim();
  if (why && voyage?.spoken && voyage.bio20s && same(voyage.why, why)) return { text: voyage.spoken, why: null, fiche: { ...found, bio20s: voyage.bio20s } };
  return { text: [shortBio(found?.bio20s) || found?.name, why].filter(Boolean).join(' '), why: why || null, fiche: found };
}

async function openFiche(artistId, { why } = {}) {
  const found = await fiche(artistId);
  if (!found) return null;
  const speech = ficheSpeech(found, why);
  emit('fiche:open', { fiche: speech.fiche, why: speech.why });
  try { await say(speech.text); }
  finally { emit('fiche:close', { artistId: String(artistId) }); }
  return found;
}

// --- Les goûts de l'auditeur, donnés au modèle de langage pour personnaliser sa réponse ---

/**
 * Bornes des goûts envoyés au modèle (les mêmes que côté serveur, src/voice/brain.ts). `likes` (titres aimés) et
 * `playlists` sont facultatifs : ils viennent du profil de démo, `itemLength` borne chacun de leurs textes.
 */
export const TASTE_LIMITS = { artists: 40, genres: 12, length: 80, likes: 300, playlists: 20, itemLength: 120, timeoutMs: 3000 };

/**
 * Les artistes favoris du compte Deezer connecté (type `PrivateUser`, champ `userFavorites`, connexion `artists`).
 * À coller tel quel dans http://localhost:3000/playground pour la vérifier avec un compte connecté.
 */
export const FAVORITE_ARTISTS_QUERY = 'query { me { userFavorites { artists(first: 40) { edges { node { name } } } } } }';

/** Un texte propre : chaîne seule, espaces réduits, `max` caractères au plus ; '' sinon. */
const cleanText = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '');

/** Une liste de noms propre : textes seuls, espaces réduits, 80 caractères au plus, sans doublon (casse ignorée), `max` au plus. */
function cleanNames(values, max) {
  if (!Array.isArray(values)) return [];
  const seen = new Set(), out = [];
  for (const value of values) {
    const name = cleanText(value, TASTE_LIMITS.length);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key); out.push(name);
    if (out.length >= max) break;
  }
  return out;
}

/** Titres aimés `{ title, artist, genre? }` : titre et artiste obligatoires, sans doublon, 300 au plus. */
function cleanLikes(values) {
  if (!Array.isArray(values)) return [];
  const seen = new Set(), out = [];
  for (const value of values) {
    if (!value || typeof value !== 'object') continue;
    const title = cleanText(value.title, TASTE_LIMITS.itemLength), artist = cleanText(value.artist, TASTE_LIMITS.itemLength);
    const key = `${title}\u0000${artist}`.toLowerCase();
    if (!title || !artist || seen.has(key)) continue;
    seen.add(key);
    const genre = cleanText(value.genre, TASTE_LIMITS.itemLength);
    out.push(genre ? { title, artist, genre } : { title, artist });
    if (out.length >= TASTE_LIMITS.likes) break;
  }
  return out;
}

/** Playlists `{ title }` : sans doublon, 20 au plus. */
function cleanPlaylists(values) {
  if (!Array.isArray(values)) return [];
  const seen = new Set(), out = [];
  for (const value of values) {
    const title = cleanText(value?.title, TASTE_LIMITS.itemLength), key = title.toLowerCase();
    if (!title || seen.has(key)) continue;
    seen.add(key); out.push({ title });
    if (out.length >= TASTE_LIMITS.playlists) break;
  }
  return out;
}

/** `{ artists, genres, likes?, playlists? }` borné, quelle que soit la forme reçue. `likes` et `playlists` n'apparaissent que s'ils ont du contenu. */
export function normalizeTastes(raw) {
  const tastes = { artists: cleanNames(raw?.artists, TASTE_LIMITS.artists), genres: cleanNames(raw?.genres, TASTE_LIMITS.genres) };
  const likes = cleanLikes(raw?.likes), playlists = cleanPlaylists(raw?.playlists);
  if (likes.length) tastes.likes = likes;
  if (playlists.length) tastes.playlists = playlists;
  return tastes;
}

const hasTastes = (t) => Boolean(t && (t.artists?.length || t.genres?.length || t.likes?.length || t.playlists?.length));

/** Une copie des goûts, sans le champ `source` : ce qui part chez le modèle. */
function tasteCopy(t) {
  const copy = { artists: [...(t.artists || [])], genres: [...(t.genres || [])] };
  if (t.likes?.length) copy.likes = t.likes.map((like) => ({ ...like }));
  if (t.playlists?.length) copy.playlists = t.playlists.map((playlist) => ({ ...playlist }));
  return copy;
}

/**
 * Réponse GraphQL de FAVORITE_ARTISTS_QUERY → `{ artists, genres }`, ou null si Deezer renvoie une erreur (même avec un
 * HTTP 200, dans le champ `errors`) ou aucun artiste. Le schéma ne donne pas de genre sur un artiste : `genres` reste vide.
 */
export function tastesFromGraphql(reply) {
  if (!reply || typeof reply !== 'object' || (Array.isArray(reply.errors) && reply.errors.length)) return null;
  const edges = reply.data?.me?.userFavorites?.artists?.edges;
  const tastes = normalizeTastes({ artists: Array.isArray(edges) ? edges.map((edge) => edge?.node?.name) : [] });
  return tastes.artists.length ? tastes : null;
}

/** Fichier gouts-demo.json → `{ artists, genres, likes?, playlists? }`, ou null s'il est vide ou illisible. */
export function tastesFromDemo(file) {
  const tastes = normalizeTastes(file);
  return hasTastes(tastes) ? tastes : null;
}

const EMPTY_TASTES = { artists: [], genres: [], source: 'demo' };

/** Une requête qui abandonne après `ms` millisecondes. */
async function fetchJson(fetcher, url, init, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetcher(url, { cache: 'no-store', credentials: 'same-origin', ...init, signal: controller.signal });
    return response.ok ? await response.json() : null;
  } finally { clearTimeout(timer); }
}

/**
 * Cherche les goûts : le compte Deezer connecté d'abord (relais /api/pipe), sinon le profil de démo. Ne lève jamais d'erreur ;
 * rend des listes vides si rien ne répond. `fetcher` est remplaçable pour les tests.
 */
export async function loadTastes(fetcher = fetch, timeoutMs = TASTE_LIMITS.timeoutMs) {
  const started = Date.now();
  const left = () => Math.max(0, timeoutMs - (Date.now() - started));
  try {
    // Deezer a au plus les deux tiers du temps, pour laisser au profil de démo le temps d'arriver.
    const deezerBudget = Math.round(timeoutMs * 2 / 3);
    const session = await fetchJson(fetcher, '/api/session', {}, deezerBudget);
    if (session?.authenticated && session.csrf) {
      const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf };
      const reply = await fetchJson(fetcher, '/api/pipe', { method: 'POST', headers, body: JSON.stringify({ query: FAVORITE_ARTISTS_QUERY, variables: {} }) }, Math.max(1, deezerBudget - (Date.now() - started)));
      const found = tastesFromGraphql(reply);
      if (found) return { ...found, source: 'deezer' };
    }
  } catch { /* Deezer indisponible, trop lent ou pas connecté : profil de démo */ }
  try {
    const found = tastesFromDemo(await fetchJson(fetcher, '/voice/gouts-demo.json', {}, Math.max(1, left())));
    if (found) return { ...found, source: 'demo' };
  } catch { /* fichier absent ou trop lent */ }
  return { ...EMPTY_TASTES };
}

let tastesPending = null;

/**
 * Les goûts de l'auditeur `{ artists, genres, likes?, playlists?, source: 'deezer' | 'demo' }`, gardés pour la durée de
 * la page. Répond en 3 s au plus et ne lève jamais d'erreur. Un résultat vide n'est pas gardé : l'appel suivant réessaie.
 */
function tastes() {
  if (!tastesPending) {
    let timer;
    const deadline = new Promise((resolve) => { timer = setTimeout(() => resolve({ ...EMPTY_TASTES }), TASTE_LIMITS.timeoutMs); });
    tastesPending = Promise.race([loadTastes().catch(() => ({ ...EMPTY_TASTES })), deadline]).then((found) => {
      clearTimeout(timer);
      if (!hasTastes(found)) tastesPending = null;
      return found;
    });
  }
  return tastesPending.then((found) => ({ ...tasteCopy(found), source: found.source }));
}

/**
 * Le serveur refuse un corps de plus de 16 Kio (LIMITS.jsonBytes, src/voice/voice.ts) : 300 titres aimés le dépassent.
 * On garde la phrase et le contexte entiers, et on retire des titres aimés (puis des playlists) jusqu'à tenir.
 */
export const UNDERSTAND_MAX_BYTES = 120 * 1024; // le serveur accepte 128 Ko : les 300 titres aimés passent en entier
const byteLength = (text) => (typeof TextEncoder === 'function' ? new TextEncoder().encode(text).length : text.length * 3);
export function understandBody(text, tastes, context) {
  const body = { text, tastes: tastes && typeof tastes === 'object' ? { ...tastes } : tastes, context };
  let json = JSON.stringify(body);
  const t = body.tastes;
  while (byteLength(json) > UNDERSTAND_MAX_BYTES && t && (t.likes?.length || t.playlists?.length)) {
    if (t.likes?.length) { t.likes = t.likes.slice(0, Math.floor(t.likes.length / 2)); if (!t.likes.length) delete t.likes; }
    else { t.playlists = t.playlists.slice(0, Math.floor(t.playlists.length / 2)); if (!t.playlists.length) delete t.playlists; }
    json = JSON.stringify(body);
  }
  return json;
}

/**
 * Demande au modèle de langage ce que veut dire la phrase. Rend `{ intent, say, model }` (intention au format de l'agent du
 * lot trajet), ou `null` si le modèle est absent ou ne répond pas : l'appelant garde alors son analyse locale.
 * tastes = { artists: [noms], genres: [noms], likes?: [{ title, artist, genre? }], playlists?: [{ title }] } ;
 * context = { current: { title, artist, artistId } }.
 * Sans `tastes`, ce sont les goûts de l'auditeur (voice.tastes()) qui partent ; un appelant qui en donne garde la main.
 */
const UNDERSTAND_TIMEOUT_MS = 9000; // au-delà, l'appelant garde son analyse locale plutôt que de laisser l'utilisateur attendre
async function understand(text, { tastes: given, context } = {}) {
  try {
    let tastes = given;
    if (tastes === undefined) tastes = tasteCopy(await voice.tastes());
    const response = await fetchWithin('/api/voice/understand', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: understandBody(text, tastes, context) }, UNDERSTAND_TIMEOUT_MS);
    return response.ok ? await withTimeout(response.json(), UNDERSTAND_TIMEOUT_MS) : null;
  } catch { return null; }
}

/** « Proche de Damso », « Proche d'Arma Jackson » : élision devant une voyelle (pas devant un h, ni un y suivi d'une voyelle). */
export function closeTo(name) {
  const plain = String(name || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const elide = /^[aeiou]/.test(plain) || /^y[^aeiou]/.test(plain);
  return `Proche ${elide ? 'd’' : 'de '}${String(name || '').trim()}`;
}

/** La phrase que l'agent du voyage (lot trajet) comprend à coup sûr, pour un trajet déjà traduit en zones de la carte. */
export function planSentence(intent) {
  if (!intent?.from || !intent?.to) return '';
  let sentence = `Je pars de ${intent.from}, je finis en ${intent.to}`;
  if (intent.via?.length) sentence += `, en passant par ${intent.via.join(' et ')}`;
  if (intent.avoid?.length) sentence += `, sans ${intent.avoid.join(' ni ')}`;
  if (intent.minutes) sentence += `, pendant ${intent.minutes} minutes`;
  return `${sentence}.`;
}

// Indice rapide, côté page : la phrase parle-t-elle d'une humeur, d'une activité ou d'un moment ? La table complète est
// sur le serveur (src/voice/humeur.ts) ; ici on décide seulement si la phrase doit passer par le modèle avant le voyage.
// L'indice est volontairement large (un mot seul suffit) : s'il se trompe, la phrase passe par le modèle une à deux
// secondes pour rien, et c'est le serveur, plus précis, qui dit si elle parle vraiment d'humeur. Mots entiers seulement :
// « dans la galaxie » et « bossa nova » ne doivent pas ressembler à « danser » et « bosser ».
const MOOD_HINT = /\b(?:trist\w*|bad(?:ant|ante|ent|er|e)?(?! (?:bunny|boys?|girls?|gyal|religion))|deprim\w*|moral|cafard\w*|coup de mou|melancol\w*|chagrin|pleur\w*|sombre|spleen|coeur brise|rupture|seule?s? au monde|sens seule?|solitude|seum|bout de ma vie|pas fort|va pas|vais pas|fond du trou|chial\w*|pls|sens mal|mal dans ma peau|degout\w*|larmes|dans le mal|calm\w*|tranquil\w*|deten\w*|relax\w*|t?chill\w*|pos(?:er|ee|e)(?! (?:une|la|des|ta|ma) question)|apais\w*|doux|douce|zen|repos\w*|souffler|serein\w*|vider la tete|decompress\w*|stress\w*|angoiss\w*|anxieu\w*|fatigu\w*|crev\w*|epuis\w*|lacher prise|medit\w*|yoga|cocooning|concentr\w*|travail\w*|boss(?:er|e)|revis\w*|etudi\w*|focus|pour lire|en lisant|coder|bureau|taff\w*|taf|boulot|partiels|exam\w*|devoirs|teletravail|toni\w*|energ\w*|peche|patate|motiv\w*|boost\w*|dynami\w*|sport|courir|course a pied|footing|running|muscu|entrainement|seance|reveil\w*|puissant\w*|intense|punchy|peps|nerveu\w*|boug\w*|salle|gym|cardio|crossfit|jogging|fete|soiree|teuf|dans(?:er|e)|ambian\w*|apero|festi\w*|club|boite|anniv\w*|joyeu\w*|joie|heureu\w*|content\w*|humeur|sourire|soleil|ensoleille\w*|feel good|positi\w*|leger\w*|gaie?|mieux|good vibes|happy|amour\w*|romant\w*|romance|calin|sensuel\w*|tendre\w*|crush|rencard|date|rendez vous|saint valentin|colere|enerv\w*|rag(?:e|er)|furieu\w*|defoul\w*|vener\w*|nerfs|agressif|hargne|saoule|soule|gave|a cran|marre|haine|nostalg\w*|souvenirs?|enfance|jeunesse|vieux sons|ancienne|old school|retro|quand j etais|adolescence|matin\w*|dejeuner|petit dej|cafe|lever|levant|soir|fin de journee|coucher|diner|apres le|nuit|tard|minuit|insomnie|nocturne|dormir|endormir|sommeil|dodo|sieste|berceuse|au lit|voiture|conduire|road ?trip|rouler|autoroute|volant|route|bagnole|sentiments?|emotions?)\b/;
export function speaksOfMood(text) {
  return MOOD_HINT.test(String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9&]+/g, ' '));
}

// Raccourcis sans modèle. La phrase est réduite (sans accents, sans ponctuation, apostrophes et tirets changés en espaces :
// « c'est » devient « c est »), débarrassée des mots d'appel en tête (« Deezer », « dis », « euh »…) et des mots vides en
// fin (« déjà », « stp », et le « la la la » d'un air qui commence), puis comparée à des phrases ENTIÈRES : un seul mot
// en plus (un nom, un lieu, un style, « il vient d'où ») et la phrase va au modèle.
const LEAD = /^(?:(?:deezer|dis moi|dis|et|euh|eh|hey|ok|bon|alors|attends|ecoute|tiens|du coup|mais|oui|ah) )+/;
// Un air transcrit en syllabes (« mmh », « ouh ouh », « dou dou dou », « tu tu tu », « ça fait na na na ») est retiré
// syllabe après syllabe, autant qu'il y en a : sinon « c'est quoi ce son ? Mmh » n'était pas reconnu comme l'annonce
// d'un air, et l'avis de fin de phrase de la transcription pouvait couper l'air en plein milieu.
const TAIL = / (?:deezer|deja|stp|s il te plait|s il vous plait|en fait|du coup|euh|ca fait|hum+|h*m+h*m*|(?:ouh+)+|(?:la|na|da|dou|tu|pa|ta)+)$/;
// « Qui » au sens de l'artiste qui joue. « Cet article » : la transcription entend souvent « cet artiste » ainsi.
const WHO = '(?:lui|elle|ca|cet artiste|cet article|ce chanteur|cette chanteuse|ce rappeur|cette rappeuse|ce mec|ce gars|ce type|ce groupe|l artiste|le chanteur|la chanteuse|le rappeur|le groupe)';
const SONG = '(?:ca|ce titre|cette chanson|ce morceau|ce son|cette musique)';
// Celui dont on parle sans le nommer : l'artiste du titre en cours. Un nom propre fait sortir du raccourci (le modèle répond).
const ABOUT = `(?:${WHO.slice(3, -1)}|celui qui chante|celle qui chante|celui qui a fait ${SONG}|celle qui a fait ${SONG}|ce qui passe|celui la|celle la)`;
const FICHE = new RegExp(`^(?:${[
  `c est qui(?: ${WHO})?`, // c'est qui ? c'est qui lui ? c'est qui cet artiste ?
  'c est qui ca qui chante|(?:lui|elle) c est qui', // et elle, c'est qui ?
  `c est qui qui chante(?: ${SONG})?`, // c'est qui qui chante ça ?
  `qui c est(?: ${WHO})?`, // qui c'est ce mec ?
  `qui chante(?: ${SONG})?`, // qui chante ?
  'qui est ce(?: chanteur| rappeur| mec| gars| type| groupe)?|qui est (?:cet artiste|cette chanteuse|cette rappeuse)', // qui est-ce ?
  'c est quoi (?:cet artiste|cet article|ce groupe|ce chanteur|cette chanteuse|ce rappeur)',
  `c est de qui(?: ${SONG})?|de qui c est(?: ${SONG})?`,
  `tu sais qui c est(?: ${WHO})?`,
  // Retour de Titouan : « donne-moi plus d'infos sur celui qui chante » partait en voyage quand le modèle tardait.
  `(?:donne moi|file moi|j aimerais|je veux|je voudrais|tu as|t as)(?: plus| un peu plus)?(?: d | des | de l )?(?:infos?|informations?)(?: sur ${ABOUT})?`,
  `(?:parle moi|dis m en plus|dis moi en plus|m en plus|moi en plus|raconte moi)(?: un peu| juste)?(?: de| sur| d)? ?${ABOUT}`, // « dis » de tête est déjà retiré avec les mots d'appel
  `(?:plus d infos?|des infos?|en savoir plus)(?: sur ${ABOUT})?`,
].join('|')})$`);
const TUNE = '(?:cette musique|ce son|cette chanson|ce titre|ce morceau|cet air)';
const HUM_PART = [
  `(?:c est quoi|qu est ce que c est) (?:deja )?${TUNE}(?: deja)?`, // c'est quoi cette musique déjà ?
  'j ai (?:un air|une chanson|un son|une musique|un morceau|une melodie|un truc) (?:dans la tete|en tete)', // j'ai un air dans la tête
  'je (?:vais )?(?:te )?(?:la |le )?fredonn(?:e|er)(?: un truc| un air| un peu)?', // je te la fredonne, je vais te la fredonner
].join('|');
const HUM = new RegExp(`^(?:${HUM_PART})(?: (?:attends |ecoute |tiens |alors |euh )?(?:${HUM_PART}))*$`);

/** Vrai si la phrase commence par l'annonce d'un air (deux mots parasites tolérés devant : « Dizeur, c'est quoi cette musique… »), quoi qui suive. */
export function startsWithHum(text) {
  const t = shortcutText(text);
  return new RegExp(`^(?:\\S+ ){0,2}(?:${HUM_PART})(?: |$)`).test(t) || /^(?:(?:hum+|h*m+h*m*|(?:ouh+)+|(?:la|na|da|dou|tu|pa|ta)+)(?: |$)){3,}$/.test(String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
}

/** Une phrase réduite pour les raccourcis : minuscules, sans accents ni ponctuation, sans mots d'appel ni mots vides. */
function shortcutText(text) {
  let t = String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (let before = ''; before !== t;) { before = t; t = t.replace(LEAD, '').replace(TAIL, '').trim(); }
  return t;
}

/**
 * Raccourci sans modèle pour les phrases sans ambiguïté : « c'est qui ? » (et ses variantes : « qui chante ? »,
 * « c'est qui lui ? », « qui c'est ce mec ? ») pendant un titre, et l'ouverture du fredonnement (« c'est quoi cette
 * musique déjà ? », « j'ai un air dans la tête », « je te la fredonne »). Tout le reste (nom d'artiste, lieu, style,
 * voyage, question précise) passe par le modèle. Rend null si la phrase ne colle pas.
 */
export function shortcut(text, playing) {
  const t = shortcutText(text);
  if (!t) return null;
  if (playing && FICHE.test(t)) return { intent: { intent: 'fiche' }, say: '', model: 'raccourci' };
  if (HUM.test(t)) return { intent: { intent: 'hum' }, say: '', model: 'raccourci' };
  return null;
}

const MIC = '<svg width="22" height="28" viewBox="0 0 24 30" aria-hidden="true"><rect x="6" y="1" width="12" height="19" rx="6" fill="#fff"/><path d="M2 14 a10 10 0 0 0 20 0 M12 24 v5" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round"/></svg>';
const LABELS = { idle: 'Maintiens pour parler', listening: 'Je t’écoute', thinking: 'Je réfléchis…', speaking: 'Je te réponds' };

/** Pose la barre de voix du kit dans `zone` : on maintient le bouton (ou la barre d'espace, sauf `keyboard: false`) pour parler. `onHeard(heard)` reçoit la phrase. */
function mount(zone, { onHeard, keyboard = true } = {}) {
  const transcript = document.createElement('p');
  transcript.className = 'dz-transcript'; transcript.setAttribute('aria-live', 'polite');
  const bar = document.createElement('div');
  bar.className = 'dz-voice'; bar.dataset.state = 'idle';
  bar.innerHTML = `<button class="dz-voice__mic" type="button" aria-label="Maintenir pour parler">${MIC}</button><span class="dz-voice__label"></span>`;
  const button = bar.querySelector('button'), label = bar.querySelector('.dz-voice__label');
  label.textContent = LABELS.idle;
  zone.append(transcript, bar);
  tastes(); // les goûts se chargent pendant que l'auditeur s'apprête à parler : la première phrase ne les attend pas

  const show = (words, now) => {
    transcript.replaceChildren(...words.flatMap((w, i) => {
      const span = document.createElement('span');
      span.textContent = w; if (i === now) span.className = 'is-now'; if (i > now) span.style.opacity = '.35';
      return i ? [' ', span] : [span];
    }));
  };
  document.addEventListener('voice:state', (event) => { bar.dataset.state = event.detail.state; label.textContent = LABELS[event.detail.state] || ''; });

  let held = false;
  const press = async () => {
    if (held || state === 'thinking') return;
    held = true; transcript.textContent = '';
    try {
      const heard = await listen();
      const words = heard.words.length ? heard.words.map((w) => w.text) : [];
      // La phrase entendue s'écrit mot par mot, au rythme où elle a été dite (accéléré).
      for (let i = 0; i < words.length; i++) { show(words, i); emit('voice:word', { index: i, text: words[i], source: 'heard' }); await new Promise((r) => setTimeout(r, 90)); }
      show(words, words.length);
      if (!heard.text) label.textContent = 'Je n’ai rien entendu';
      else await onHeard?.(heard);
    } catch (error) {
      label.textContent = error?.name === 'NotAllowedError' ? 'Micro refusé : autorise-le dans le navigateur' : 'La voix est indisponible';
    } finally { held = false; }
  };
  const release = () => { if (held) recording?.stop(); };
  button.addEventListener('pointerdown', (event) => { event.preventDefault(); button.setPointerCapture?.(event.pointerId); press(); });
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  // Barre d'espace maintenue, sauf quand on tape dans un champ.
  const typing = (target) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
  // `keyboard: false` quand la page hôte se sert déjà de la barre d'espace (lecture / pause dans la réplique Deezer).
  if (keyboard) {
    document.addEventListener('keydown', (event) => { if (event.code === 'Space' && !event.repeat && !typing(event.target)) { event.preventDefault(); press(); } });
    document.addEventListener('keyup', (event) => { if (event.code === 'Space' && !typing(event.target)) release(); });
  }

  return { transcript, bar, showSaid(text) { const words = text.split(/\s+/).filter(Boolean); return (index) => show(words, index); } };
}

export const voice = { say, listen, stop, fiche, openFiche, prepare, understand, tastes, mount, deezerBio: ficheFromDeezer, get state() { return state; } };
window.voice = voice;

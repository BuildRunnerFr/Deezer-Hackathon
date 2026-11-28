// La voix dans le navigateur (lot « voix », ticket #15). Coutures exposées sur `window.voice` :
//
//   await voice.say(texte, { voice?, onWord? })   la voix lit le texte ; la musique baisse pendant la phrase (player.duck)
//   await voice.listen({ maxMs?, onLevel?, autoStop? })  écoute le micro jusqu'à voice.stop(), ou jusqu'au silence si autoStop
//                                                  → { text, words: [{text, start, stop}], wav (Blob), speechEnd (s) }
//                                                  onWav(wav) est appelé dès que l'enregistrement est prêt, avant la transcription
//   voice.stop()                                   termine l'écoute en cours (ou coupe la phrase en cours)
//   await voice.fiche(artistId)                    la fiche « c'est qui ? », ou null si l'artiste n'est pas vérifiable
//   await voice.openFiche(artistId, { why? })      lit la fiche à voix haute et émet `fiche:open` / `fiche:close`
//   await voice.understand(texte, { tastes?, context? })  le modèle de langage choisit l'outil → { intent, say, model }, ou null s'il est indisponible
//                                                  (sans `tastes`, les goûts de voice.tastes() partent d'eux-mêmes)
//   await voice.tastes()                           les goûts de l'auditeur → { artists, genres, source: 'deezer' | 'demo' }, gardés pour la page
//   voice.mount(zone)                              pose la barre de voix (bouton maintenu) et la transcription dans une zone
//
// Événements sur `document` : `voice:state` { state: 'idle' | 'listening' | 'thinking' | 'speaking' },
// `voice:heard` { text, words }, `voice:word` { index, text, source: 'heard' | 'said' }, `fiche:open` { fiche }, `fiche:close`.

const SAMPLE_RATE = 24000; // fréquence attendue par la transcription
let state = 'idle';
let recording = null; // { stop() }
let speaking = null; // { audio, cancel() }

const emit = (name, detail = {}) => document.dispatchEvent(new CustomEvent(name, { detail }));
function setState(next) { if (state !== next) { state = next; emit('voice:state', { state }); } }
const duck = (on) => { try { window.player?.duck?.(on); } catch { /* le lecteur n'est pas encore branché */ } };

async function post(path, body, headers) {
  const response = await fetch(path, { method: 'POST', headers, body, cache: 'no-store' });
  if (!response.ok) {
    let code = 'voice_failed';
    try { code = (await response.json()).error || code; } catch { /* réponse sans JSON */ }
    throw new Error(code);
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

/** Ce que le micro a enregistré → WAV mono à la fréquence attendue. */
async function toWav(blob) {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const frames = Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, frames, SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded; source.connect(offline.destination); source.start();
    const rendered = await offline.startRendering();
    return encodeWav(trimTail(rendered.getChannelData(0), SAMPLE_RATE), SAMPLE_RATE);
  } finally { context.close(); }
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

let streamContext = null;
// Le son se débloque sur un geste (clic, touche) : on prépare la sortie audio dès le premier, dans le geste même, comme
// certains navigateurs l'exigent. Sans cela la voix au fil de l'eau peut rester muette.
function unlockAudio() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    streamContext ||= new Context();
    if (streamContext.state !== 'running') streamContext.resume().catch(() => {});
  } catch { /* pas de sortie audio : la voix passera par un fichier entier */ }
}
for (const type of ['pointerdown', 'keydown']) window.addEventListener?.(type, unlockAudio, { capture: true, passive: true });
/**
 * Joue une réponse audio à mesure qu'elle arrive. Rend false sans rien consommer si le navigateur ne peut pas (pas
 * d'AudioContext, son pas encore autorisé par un geste) : l'appelant joue alors le fichier entier, comme avant.
 */
async function playStream(response, { onStart, onTick, register }) {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context || !response.body?.getReader) return false;
  streamContext ||= new Context();
  // Un navigateur qui n'autorise pas encore le son laisse parfois cette demande sans réponse : on n'attend pas plus de
  // 0,4 s, puis on joue le fichier entier par l'autre voie.
  if (streamContext.state !== 'running') await Promise.race([streamContext.resume().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 400))]);
  if (streamContext.state !== 'running') return false;
  const context = streamContext, reader = response.body.getReader(), sources = [];
  let cancelled = false, pending = new Uint8Array(0), info = null, nextTime = 0, startTime = 0, frame = 0, last = null;
  register({ cancel() { cancelled = true; reader.cancel().catch(() => {}); for (const s of sources) { try { s.stop(); } catch { /* déjà fini */ } } } });
  const schedule = (bytes) => {
    const samples = pcmToFloat(bytes, info.channels);
    if (!samples.length) return;
    const buffer = context.createBuffer(1, samples.length, info.rate);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer; source.connect(context.destination);
    // Une courte avance au départ (0,15 s) absorbe les à-coups du réseau ; Gradium produit deux fois plus vite qu'on n'écoute.
    if (!startTime) { startTime = context.currentTime + 0.15; nextTime = startTime; onStart?.(); const tick = () => { onTick?.(context.currentTime - startTime); if (!cancelled) frame = requestAnimationFrame(tick); }; tick(); }
    if (nextTime < context.currentTime) nextTime = context.currentTime + 0.03; // retard : on reprend sans chevauchement
    source.start(nextTime); nextTime += buffer.duration;
    sources.push(source); last = source;
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (cancelled) return true;
      if (value?.length) { const joined = new Uint8Array(pending.length + value.length); joined.set(pending); joined.set(value, pending.length); pending = joined; }
      if (!info) {
        info = wavInfo(pending);
        if (info === false) throw new Error('voice_playback_failed');
        if (info) pending = pending.subarray(info.start);
      }
      if (info) {
        // Morceaux d'au moins 0,1 s (ou tout ce qui reste à la fin), coupés sur un échantillon entier.
        const step = 2 * info.channels, least = Math.floor(info.rate * 0.1) * step;
        const usable = pending.length - (pending.length % step);
        if (usable >= least || (done && usable > 0)) { schedule(pending.subarray(0, usable)); pending = pending.slice(usable); }
      }
      if (done) break;
    }
    if (!last) throw new Error('voice_playback_failed');
    // Tout est programmé : on attend la fin du dernier morceau.
    await new Promise((resolve) => { const wait = Math.max(0, nextTime - context.currentTime) * 1000 + 60; const timer = setTimeout(resolve, wait); last.addEventListener('ended', () => { clearTimeout(timer); resolve(); }, { once: true }); });
    return true;
  } finally { cancelAnimationFrame(frame); }
}

async function say(text, { voice, onWord } = {}) {
  stop();
  const response = await post('/api/voice/say', JSON.stringify({ text, ...(voice ? { voice } : {}) }), { 'Content-Type': 'application/json' });
  if (response.headers?.get?.('X-Voice-Stream') === '1') {
    // Phrase neuve : jouée au fil de l'eau. La durée n'est pas connue d'avance : les mots suivent une estimation (15 caractères par seconde).
    const words = spreadWords(text, text.length / 15);
    let index = -1, started = false, cancelled = false;
    try {
      const played = await playStream(response, {
        register: (handle) => { speaking = { cancel() { cancelled = true; handle.cancel(); } }; },
        onStart: () => { started = true; setState('speaking'); duck(true); },
        onTick: (elapsed) => {
          while (index + 1 < words.length && words[index + 1].start <= elapsed) { index++; onWord?.(index, words[index].text); emit('voice:word', { index, text: words[index].text, source: 'said' }); }
        },
      });
      if (played) return { cancelled };
    } finally { speaking = null; if (started) { duck(false); setState('idle'); } }
  }
  const url = URL.createObjectURL(await response.blob());
  const audio = new Audio(url);
  let cancelled = false, frame = 0;
  setState('speaking'); duck(true);
  try {
    await new Promise((resolve, reject) => {
      speaking = { cancel() { cancelled = true; audio.pause(); resolve(); } };
      audio.addEventListener('ended', resolve, { once: true });
      audio.addEventListener('error', () => reject(new Error('voice_playback_failed')), { once: true });
      audio.addEventListener('loadedmetadata', () => {
        const words = spreadWords(text, Number.isFinite(audio.duration) ? audio.duration : text.length / 15);
        let index = -1;
        const tick = () => {
          while (index + 1 < words.length && words[index + 1].start <= audio.currentTime) {
            index++; onWord?.(index, words[index].text); emit('voice:word', { index, text: words[index].text, source: 'said' });
          }
          if (!audio.ended && !cancelled) frame = requestAnimationFrame(tick);
        };
        tick();
      }, { once: true });
      audio.play().catch(reject); // refusé si aucun clic n'a précédé : l'appelant le voit
    });
  } finally {
    cancelAnimationFrame(frame); URL.revokeObjectURL(url); speaking = null;
    duck(false); setState('idle');
  }
  return { cancelled };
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
export function createEndpointer({ silenceMs = 1000, minMs = 1200, floor = 0.008, ratio = 0.15, smoothMs = 200 } = {}) {
  let peak = 0, smooth = 0, last = null, heardAt = null, quietSince = null, done = false;
  return {
    /** Un niveau mesuré à l'instant `now` (ms, croissant) → true s'il faut arrêter l'écoute (et true ensuite). */
    push(level, now) {
      if (done) return true;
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
  };
}

// --- Micro ---
// Le micro reste ouvert deux minutes après la dernière écoute : certains navigateurs redemandent l'autorisation à chaque
// ouverture (retour d'Ethan : « ça me demande la permission à chaque clic »), et la seconde prise du fredonnement suit
// la première de près. Passé ce délai, il est rendu et le voyant du navigateur s'éteint.
const MIC_KEEP_MS = 120000;
let micStream = null, micTimer = 0;
async function microphone() {
  clearTimeout(micTimer);
  if (micStream?.getAudioTracks?.().some((track) => track.readyState === 'live')) return micStream;
  micStream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  return micStream;
}
function releaseMicrophoneSoon() {
  clearTimeout(micTimer);
  micTimer = setTimeout(() => { micStream?.getTracks().forEach((track) => track.stop()); micStream = null; }, MIC_KEEP_MS);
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
 * Branche le micro sur la transcription en direct. Le son capté avant que la session soit ouverte n'est pas perdu : il
 * part avec le premier envoi. `finish()` rend { text, words } ou null si la voie directe a échoué (l'appelant transcrit
 * alors l'enregistrement entier). Aucune erreur ne remonte : cette voie est un gain de temps, pas une dépendance.
 */
function startLive(context, source) {
  let id = null, failed = false, waiting = [], sending = Promise.resolve(), latest = { text: '', quiet: null, seq: 0 }, pump = 0;
  const state = { pos: 0 }, turn = createTurnDetector();
  const json = (response) => (response.ok ? response.json() : Promise.reject(new Error('live_failed')));
  const opening = fetch('/api/voice/live', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(4000) })
    .then(json).then((opened) => { id = opened.id; }).catch(() => { failed = true; });
  let node = null, mute = null;
  try {
    node = context.createScriptProcessor(4096, 1, 1); mute = context.createGain(); mute.gain.value = 0;
    node.onaudioprocess = (event) => { if (!failed) waiting.push(resampleInt16(event.inputBuffer.getChannelData(0), context.sampleRate, SAMPLE_RATE, state)); };
    source.connect(node); node.connect(mute); mute.connect(context.destination); // le nœud ne tourne que relié à une sortie ; le gain à zéro ne fait rien entendre
  } catch { failed = true; }
  const flush = () => {
    if (failed || !id || !waiting.length) return sending;
    const total = waiting.reduce((n, part) => n + part.length, 0), body = new Int16Array(total);
    let at = 0; for (const part of waiting) { body.set(part, at); at += part.length; }
    waiting = [];
    sending = sending
      .then(() => fetch(`/api/voice/live/${id}`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/octet-stream' }, body, signal: AbortSignal.timeout(4000) }))
      .then(json).then((now) => { latest = { text: now.text || '', quiet: now.quiet, seq: latest.seq + 1 }; })
      .catch(() => { failed = true; });
    return sending;
  };
  pump = setInterval(flush, LIVE_SEND_MS);
  const unplug = () => { clearInterval(pump); if (node) { node.onaudioprocess = null; try { source.disconnect(node); node.disconnect(); mute.disconnect(); } catch { /* déjà débranché */ } } };
  return {
    turnEnded: (now) => !failed && turn.push(latest, now),
    async finish() {
      unplug();
      await opening; await flush(); await sending;
      if (failed || !id) return null;
      const done = id; id = null;
      try {
        const heard = await fetch(`/api/voice/live/${done}/end`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(6000) }).then(json);
        return typeof heard?.text === 'string' && Array.isArray(heard.words) ? heard : null;
      } catch { return null; }
    },
    /** Écoute interrompue sans conclusion : on débranche, la session s'éteint seule côté serveur. */
    abandon() { unplug(); failed = true; },
  };
}

async function listen({ maxMs = 12000, onLevel, autoStop = false, silenceMs = 1000, onWav, transcribe = true } = {}) {
  stop();
  const stream = await microphone();
  const recorder = new MediaRecorder(stream);
  const chunks = [];
  recorder.addEventListener('dataavailable', (event) => { if (event.data.size) chunks.push(event.data); });
  // Niveau du micro, pour animer le beat pendant qu'on parle.
  const context = new AudioContext();
  const analyser = context.createAnalyser(); analyser.fftSize = 256;
  const micSource = context.createMediaStreamSource(stream);
  micSource.connect(analyser);
  // Transcription en direct : le son part chez Gradium pendant qu'on parle, le texte est prêt 0,3 s après la fin.
  // Si elle échoue à n'importe quel moment, l'enregistrement entier est transcrit d'un bloc, comme avant.
  const live = transcribe ? startLive(context, micSource) : null;
  const samples = new Float32Array(analyser.fftSize);
  let frame = 0;
  // autoStop : on s'arrête seul après `silenceMs` de silence (1 s), une fois qu'on a entendu quelque chose (voix ou air fredonné).
  const endpointer = createEndpointer({ silenceMs });
  const meter = () => {
    // Niveau = énergie du signal (RMS). Une moyenne du spectre sous-estime un son tenu : un air fredonné paraissait
    // « silencieux » à côté de la parole, et l'écoute s'arrêtait avant la fin de l'air.
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    const level = Math.sqrt(sum / samples.length);
    onLevel?.(Math.min(1, level * 2));
    // Deux façons de savoir qu'on a fini de parler : le silence mesuré au micro, ou l'avis de Gradium, qui tient mieux
    // dans une salle bruyante (il n'est écouté que si des mots ont été reconnus : un air fredonné n'en a pas).
    if (autoStop && recorder.state === 'recording' && (endpointer.push(level, performance.now()) || live?.turnEnded(performance.now()))) recorder.stop();
    frame = requestAnimationFrame(meter);
  };
  if (onLevel || autoStop) meter();

  setState('listening'); duck(true);
  const stopped = new Promise((resolve) => recorder.addEventListener('stop', resolve, { once: true }));
  const timer = setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), maxMs);
  recording = { stop() { if (recorder.state !== 'inactive') recorder.stop(); } };
  recorder.start();
  try {
    await stopped;
    setState('thinking');
    const finishing = live ? live.finish() : null; // la conclusion de l'écoute en direct part tout de suite, pendant le décodage
    const wav = await toWav(new Blob(chunks, { type: recorder.mimeType }));
    // L'enregistrement est prêt avant sa transcription : l'appelant peut lancer autre chose en parallèle (reconnaissance d'un air).
    try { onWav?.(wav); } catch { /* l'appelant gère ses erreurs */ }
    // Une prise faite pour un air n'a rien à transcrire : on rend le son seul, deux à trois secondes plus tôt.
    if (!transcribe) return { text: '', words: [], wav, speechEnd: 0 };
    const heard = (await finishing) || await (await post('/api/voice/listen', wav, { 'Content-Type': 'audio/wav' })).json();
    // L'enregistrement lui-même, et la fin du dernier mot : le lot fredonnement s'en sert pour ne garder que l'air.
    heard.wav = wav;
    heard.speechEnd = heard.words.length ? heard.words[heard.words.length - 1].stop : 0;
    emit('voice:heard', heard);
    return heard;
  } finally {
    clearTimeout(timer); cancelAnimationFrame(frame); recording = null;
    live?.abandon();
    releaseMicrophoneSoon(); context.close();
    duck(false); setState('idle');
  }
}

function stop() { recording?.stop(); speaking?.cancel(); }

const fromDeezer = (f) => (f?.sources || []).some((url) => url.includes('deezer.com/artist'));

/**
 * La fiche d'un artiste. Ordre des sources : la biographie écrite par Deezer d'abord (compte connecté), puis Wikidata et
 * Wikipédia, puis MusicBrainz. Une fiche déjà gardée à partir de Deezer, ou préparée à la main, sort sans rien rappeler.
 */
async function fiche(artistId) {
  const id = encodeURIComponent(artistId);
  const kept = await fetch(`/api/fiche/${id}?cached=1`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (kept && (fromDeezer(kept) || kept.sources?.length === 0 || kept.prepared)) return kept;
  const viaDeezer = await ficheFromDeezer(artistId).catch(() => null);
  if (viaDeezer && !viaDeezer.catalog) return viaDeezer; // une vraie biographie écrite par Deezer
  if (kept) return kept; // pas de bio chez Deezer (ou pas connecté) : la fiche Wikipédia déjà en cache
  // Dernier recours compris dans la demande : sans fiche vérifiée, le serveur rend ce que le catalogue Deezer montre
  // de l'artiste (style, fans, titres, proches), marqué `catalog`. On ne répond « je ne trouve pas » que s'il n'y a rien.
  const response = await fetch(`/api/fiche/${id}?catalog=1`, { cache: 'no-store' });
  // Wikipédia a été consulté par le serveur : sa fiche vérifiée passe avant les seuls chiffres du catalogue lus chez Deezer.
  if (response.ok) { const found = await response.json(); return found.catalog && viaDeezer ? viaDeezer : found; }
  if (viaDeezer) return viaDeezer;
  if (response.status === 404) return null;
  throw new Error('fiche_failed');
}

/**
 * Prépare les fiches et leurs voix pour une liste d'artistes (ceux du voyage, avant la démo) : chaque fiche est cherchée
 * dans l'ordre des sources, puis sa phrase est générée et gardée, sans être jouée. `onStep(i, total, nom ou null)`.
 */
async function prepare(artistIds, onStep) {
  const done = [];
  for (let i = 0; i < artistIds.length; i++) {
    const found = await fiche(artistIds[i]).catch(() => null);
    if (found) await post('/api/voice/say', JSON.stringify({ text: shortBio(found.bio20s) }), { 'Content-Type': 'application/json' }).catch(() => null);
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
  const session = await fetch('/api/session', { credentials: 'same-origin', cache: 'no-store' }).then((r) => r.json());
  if (!session?.authenticated) return null;
  const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf };
  const ask = (query) => fetch('/api/pipe', { method: 'POST', credentials: 'same-origin', headers, body: JSON.stringify({ query, variables: { id: String(artistId) } }) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  // Une requête GraphQL échoue en entier si un seul champ n'existe pas : on essaie les formes connues l'une après l'autre.
  let artist = null;
  for (const query of BIO_QUERIES) { artist = (await ask(query))?.data?.artist; if (artist?.name) break; }
  let facts = null;
  for (const query of FACTS_QUERIES) { facts = factsFromGraphql(await ask(query)); if (facts) break; }
  const name = artist?.name || facts?.name;
  if (!name) return null;
  const bio = [artist?.bio?.full, artist?.bio?.summary].find((text) => typeof text === 'string' && text.trim().length >= 40);
  const send = (path, body) => fetch(`/api/fiche/${encodeURIComponent(artistId)}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => (r.ok ? r.json() : null));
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
    if (out && next.length > max) break;
    out = next;
  }
  return out;
}

async function openFiche(artistId, { why } = {}) {
  const found = await fiche(artistId);
  if (!found) return null;
  emit('fiche:open', { fiche: found, why: why || null });
  try { await say(why ? `${shortBio(found.bio20s)} ${why}` : shortBio(found.bio20s)); }
  finally { emit('fiche:close', { artistId: String(artistId) }); }
  return found;
}

// --- Les goûts de l'auditeur, donnés au modèle de langage pour personnaliser sa réponse ---

/** Bornes des goûts envoyés au modèle (les mêmes que côté serveur, src/voice/brain.ts). */
export const TASTE_LIMITS = { artists: 40, genres: 12, length: 80, timeoutMs: 3000 };

/**
 * Les artistes favoris du compte Deezer connecté (type `PrivateUser`, champ `userFavorites`, connexion `artists`).
 * À coller tel quel dans http://localhost:3000/playground pour la vérifier avec un compte connecté.
 */
export const FAVORITE_ARTISTS_QUERY = 'query { me { userFavorites { artists(first: 40) { edges { node { name } } } } } }';

/** Une liste de noms propre : textes seuls, espaces réduits, 80 caractères au plus, sans doublon (casse ignorée), `max` au plus. */
function cleanNames(values, max) {
  if (!Array.isArray(values)) return [];
  const seen = new Set(), out = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const name = value.replace(/\s+/g, ' ').trim().slice(0, TASTE_LIMITS.length).trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key); out.push(name);
    if (out.length >= max) break;
  }
  return out;
}

/** `{ artists, genres }` borné, quelle que soit la forme reçue. */
export function normalizeTastes(raw) {
  return { artists: cleanNames(raw?.artists, TASTE_LIMITS.artists), genres: cleanNames(raw?.genres, TASTE_LIMITS.genres) };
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

/** Fichier gouts-demo.json → `{ artists, genres }`, ou null s'il est vide ou illisible. */
export function tastesFromDemo(file) {
  const tastes = normalizeTastes(file);
  return tastes.artists.length || tastes.genres.length ? tastes : null;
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
 * Les goûts de l'auditeur `{ artists, genres, source: 'deezer' | 'demo' }`, gardés pour la durée de la page. Répond en 3 s
 * au plus et ne lève jamais d'erreur. Un résultat vide n'est pas gardé : l'appel suivant réessaie.
 */
function tastes() {
  if (!tastesPending) {
    let timer;
    const deadline = new Promise((resolve) => { timer = setTimeout(() => resolve({ ...EMPTY_TASTES }), TASTE_LIMITS.timeoutMs); });
    tastesPending = Promise.race([loadTastes().catch(() => ({ ...EMPTY_TASTES })), deadline]).then((found) => {
      clearTimeout(timer);
      if (!found.artists.length && !found.genres.length) tastesPending = null;
      return found;
    });
  }
  return tastesPending.then((found) => ({ artists: [...found.artists], genres: [...found.genres], source: found.source }));
}

/**
 * Demande au modèle de langage ce que veut dire la phrase. Rend `{ intent, say, model }` (intention au format de l'agent du
 * lot trajet), ou `null` si le modèle est absent ou ne répond pas : l'appelant garde alors son analyse locale.
 * tastes = { artists: [noms], genres: [noms] } ; context = { current: { title, artist, artistId } }.
 * Sans `tastes`, ce sont les goûts de l'auditeur (voice.tastes()) qui partent ; un appelant qui en donne garde la main.
 */
const UNDERSTAND_TIMEOUT_MS = 9000; // au-delà, l'appelant garde son analyse locale plutôt que de laisser l'utilisateur attendre
async function understand(text, { tastes: given, context } = {}) {
  try {
    let tastes = given;
    if (tastes === undefined) { const found = await voice.tastes(); tastes = { artists: found.artists, genres: found.genres }; }
    const response = await fetch('/api/voice/understand', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, tastes, context }), signal: AbortSignal.timeout(UNDERSTAND_TIMEOUT_MS) });
    return response.ok ? await response.json() : null;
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
const TAIL = / (?:deezer|deja|la|stp|s il te plait|s il vous plait|en fait|du coup|euh|hum+|hm+|m+|na|da|lalala|nanana)$/;
// « Qui » au sens de l'artiste qui joue. « Cet article » : la transcription entend souvent « cet artiste » ainsi.
const WHO = '(?:lui|elle|ca|cet artiste|cet article|ce chanteur|cette chanteuse|ce rappeur|cette rappeuse|ce mec|ce gars|ce type|ce groupe|l artiste|le chanteur|la chanteuse|le rappeur|le groupe)';
const SONG = '(?:ca|ce titre|cette chanson|ce morceau|ce son|cette musique)';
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
].join('|')})$`);
const TUNE = '(?:cette musique|ce son|cette chanson|ce titre|ce morceau|cet air)';
const HUM_PART = [
  `(?:c est quoi|qu est ce que c est) (?:deja )?${TUNE}(?: deja)?`, // c'est quoi cette musique déjà ?
  'j ai (?:un air|une chanson|un son|une musique|un morceau|une melodie|un truc) (?:dans la tete|en tete)', // j'ai un air dans la tête
  'je (?:vais )?(?:te )?(?:la |le )?fredonn(?:e|er)(?: un truc| un air| un peu)?', // je te la fredonne, je vais te la fredonner
].join('|');
const HUM = new RegExp(`^(?:${HUM_PART})(?: (?:attends |ecoute |tiens |alors |euh )?(?:${HUM_PART}))*$`);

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

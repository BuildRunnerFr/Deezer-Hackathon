// La voix de l'animateur et l'enregistrement des notes vocales.
// L'animateur parle par la fonction `say` du lot voix (#15, Gradium) quand l'application la fournit. Sans elle,
// la synthèse vocale du navigateur prend le relais, et sans synthèse la phrase reste seulement affichée.
import { TOKENS } from './tokens.js';

export const wordCount = (text) => text.trim().split(/\s+/).filter(Boolean).length;
export const speechMs = (text) => wordCount(text) * TOKENS.wordMs;

function browserSay(text) {
  const synth = globalThis.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return null;
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fr-FR';
    const fr = synth.getVoices().find((v) => v.lang?.startsWith('fr'));
    if (fr) u.voice = fr;
    // Certains navigateurs (headless notamment) ne déclenchent jamais onend : on borne l'attente.
    const timer = setTimeout(resolve, Math.min(TOKENS.speakTimeoutMs, speechMs(text) * 2 + 1000));
    u.onend = u.onerror = () => { clearTimeout(timer); resolve(); };
    synth.speak(u);
  });
}

const textOnly = (text) => new Promise((r) => setTimeout(r, speechMs(text)));
const fallbackSay = (text) => browserSay(text) || textOnly(text);

/**
 * source : 'gradium' (say fourni), 'navigateur' (speechSynthesis) ou 'texte' (affichage seul, durée estimée).
 * Gradium est borné par TOKENS.speakTimeoutMs ; s'il échoue ou dépasse, la phrase passe par le repli et `degraded` le dit.
 */
export function createVoice({ say } = {}) {
  const voice = {
    source: typeof say === 'function' ? 'gradium' : globalThis.speechSynthesis ? 'navigateur' : 'texte',
    degraded: false,
    async speak(text) {
      if (voice.source !== 'gradium') return fallbackSay(text);
      let timer;
      const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('délai dépassé')), TOKENS.speakTimeoutMs); });
      try {
        await Promise.race([Promise.resolve().then(() => say(text)), timeout]);
      } catch (error) {
        voice.degraded = `Gradium : ${error.message || 'erreur'} ; repli sur la voix du navigateur.`;
        await fallbackSay(text);
      } finally { clearTimeout(timer); }
    },
  };
  return voice;
}

/** Le micro est-il utilisable ici ? (HTTPS ou localhost, et MediaRecorder présent) */
export const canRecord = () => Boolean(globalThis.isSecureContext && navigator.mediaDevices?.getUserMedia && globalThis.MediaRecorder);

/** Démarre un enregistrement ; `stop()` rend { kind: 'voice', url, ms }. Coupe seul à TOKENS.noteMaxMs. */
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const chunks = [];
  const started = performance.now();
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise((resolve) => {
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const ms = Math.round(performance.now() - started);
      resolve({ kind: 'voice', url: URL.createObjectURL(new Blob(chunks, { type: rec.mimeType })), ms });
    };
  });
  rec.start();
  const cap = setTimeout(() => rec.state !== 'inactive' && rec.stop(), TOKENS.noteMaxMs);
  return {
    stream,
    stop() { clearTimeout(cap); if (rec.state !== 'inactive') rec.stop(); return done; },
  };
}

/** Joue une note ; rend false si le son n'a pas pu être lu (l'écran le signale). */
export function playNote(note, voice) {
  if (!note) return Promise.resolve(true);
  if (note.kind === 'text') return voice.speak(note.text).then(() => true);
  return new Promise((resolve) => {
    const a = new Audio(note.url);
    a.onended = () => resolve(true);
    a.onerror = () => resolve(false);
    a.play().catch(() => resolve(false));
  });
}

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

/** source : 'gradium' (say fourni), 'navigateur' (speechSynthesis) ou 'texte' (affichage seul, durée estimée). */
export function createVoice({ say } = {}) {
  const source = typeof say === 'function' ? 'gradium' : globalThis.speechSynthesis ? 'navigateur' : 'texte';
  return {
    source,
    speak(text) {
      if (source === 'gradium') return Promise.resolve(say(text));
      return browserSay(text) || new Promise((r) => setTimeout(r, speechMs(text)));
    },
  };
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

export function playNote(note, voice) {
  if (!note) return Promise.resolve();
  if (note.kind === 'text') return voice.speak(note.text);
  return new Promise((resolve) => {
    const a = new Audio(note.url);
    a.onended = a.onerror = () => resolve();
    a.play().catch(() => resolve());
  });
}

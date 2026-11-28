// Enregistreur du fredonnement : micro → AudioWorklet (ScriptProcessor en secours) → WAV 16 kHz mono 16 bits.
//
//   const rec = await startRecorder({ onFrame: ({ level, pitch, t }) => fil.push({ level, pitch }) });
//   const { blob, frames, voiced, durationMs } = await rec.done;   // rec.stop() pour couper à la main
//
// S'arrête seul après `maxMs` (15 s), ou sur un silence de `silenceMs` (1,5 s) une fois la voix détectée, jamais avant `minMs` (8 s).
// Rien n'est joué dans les haut-parleurs.
import { downsample, encodeWav, rms, estimatePitch, createSilenceDetector } from './audio.js';

export const WAV_RATE = 16000;

export async function startRecorder({ maxMs = 15000, minMs = 8000, silenceMs = 1500, onFrame = () => {}, workletUrl = new URL('./capture-worklet.js', import.meta.url).href } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const ctx = new AudioContext();
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
  const source = ctx.createMediaStreamSource(stream);
  const mute = ctx.createGain(); mute.gain.value = 0; mute.connect(ctx.destination); // garde le graphe actif sans rien jouer
  const chunks = [], frames = [], detector = createSilenceDetector({ silenceMs, minMs });
  const started = performance.now();
  let node, stopped = false, resolve;
  const done = new Promise((r) => { resolve = r; });

  const onChunk = (chunk) => {
    if (stopped) return;
    chunks.push(chunk);
    const small = downsample(chunk, ctx.sampleRate, WAV_RATE);
    const level = rms(chunk), pitch = estimatePitch(small, WAV_RATE);
    const t = performance.now() - started, frameMs = (chunk.length / ctx.sampleRate) * 1000;
    const state = detector.push(level, frameMs);
    const frame = { t, level, pitch, voiced: state.voiced };
    frames.push(frame);
    try { onFrame(frame); } catch (e) { console.error(e); }
    if (state.stop || t >= maxMs) stop();
  };

  try {
    await ctx.audioWorklet.addModule(workletUrl);
    node = new AudioWorkletNode(ctx, 'hum-capture');
    node.port.onmessage = (e) => onChunk(e.data);
  } catch {
    node = ctx.createScriptProcessor(2048, 1, 1); // navigateurs sans AudioWorklet
    node.onaudioprocess = (e) => onChunk(new Float32Array(e.inputBuffer.getChannelData(0)));
  }
  source.connect(node); node.connect(mute);
  const timer = setTimeout(() => stop(), maxMs + 500); // filet si le micro ne renvoie plus rien

  function stop() {
    if (stopped) return; stopped = true; clearTimeout(timer);
    try { source.disconnect(); node.disconnect(); } catch {}
    stream.getTracks().forEach((tr) => tr.stop());
    const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
    let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
    const pcm = downsample(all, ctx.sampleRate, WAV_RATE);
    ctx.close().catch(() => {});
    resolve({ blob: new Blob([encodeWav(pcm, WAV_RATE)], { type: 'audio/wav' }), frames, voiced: detector.voiced, durationMs: (pcm.length / WAV_RATE) * 1000 });
  }
  return { stop, done, stream };
}

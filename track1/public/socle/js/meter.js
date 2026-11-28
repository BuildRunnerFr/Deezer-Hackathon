// Le niveau de la musique qui joue, pour que le beat suive vraiment l'extrait.
// dz.audio passe par un AnalyserNode (Web Audio) branché une seule fois, la première fois qu'un beat en a besoin
// (appui sur le bouton agent, son trouvé) : pas avant, pour ne pas changer le chemin du son des autres lots pour rien.
// Les extraits viennent du CDN Deezer avec Access-Control-Allow-Origin: * (audio.crossOrigin = 'anonymous') :
// s'ils jouent, l'analyse est permise. Sans contexte audio actif, on ne branche rien (sinon le son serait coupé)
// et bands() renvoie un beat simulé, réglé sur la lecture en cours.

let audio = null, ctx = null, analyser = null, freq = null, wired = false, trying = null;

let playingFn = null;
/** el : dz.audio ; isPlaying : vrai quand la musique joue, extrait ou morceau complet du SDK (que l'analyseur n'entend pas). */
export function initMeter(el, isPlaying) { audio = el; playingFn = isPlaying || null; }

/** Branche dz.audio sur l'analyseur. Ne fait rien tant que le navigateur n'autorise pas le contexte audio. */
export function wire() {
  if (wired || trying || !audio) return trying;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  trying = (async () => {
    try {
      ctx = ctx || new AC();
      if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))]);
      if (ctx.state !== 'running') return false; // pas encore de geste : on réessaiera au prochain
      const src = ctx.createMediaElementSource(audio);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.72;
      src.connect(analyser); analyser.connect(ctx.destination);
      freq = new Uint8Array(analyser.frequencyBinCount);
      wired = true;
      return true;
    } catch (e) {
      console.warn('[dz.meter] analyse du son indisponible', e.message);
      return false;
    } finally { trying = null; }
  })();
  return trying;
}

export const live = () => wired && !!audio && !audio.paused;

const noise = (i) => { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); };

/**
 * n bandes de 0 à 1, des graves aux aigus. Si l'analyse n'est pas branchée, un beat simulé à 118 bpm
 * (seulement quand la musique joue ; presque plat en pause).
 */
export function bands(n, now = performance.now()) {
  const out = new Array(n);
  if (wired && analyser && audio && !audio.paused) {
    analyser.getByteFrequencyData(freq);
    // Échelle à peu près logarithmique : les graves prennent plus de bandes que les aigus inutiles.
    const max = Math.floor(freq.length * 0.72);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(Math.pow(i / n, 1.6) * max), b = Math.max(a + 1, Math.floor(Math.pow((i + 1) / n, 1.6) * max));
      let s = 0; for (let k = a; k < b; k++) s += freq[k];
      const v = s / (b - a) / 255;
      out[i] = Math.min(1, Math.pow(v, 1.4) * (1 + i / n * 0.9));
    }
    return out;
  }
  const playing = playingFn ? playingFn() : (audio && !audio.paused);
  const beat = Math.pow(Math.max(0, Math.cos((now / 508) * Math.PI)), 6); // un coup toutes les 508 ms
  for (let i = 0; i < n; i++) {
    const u = i / n, wob = 0.5 + 0.5 * Math.sin(now / (180 + noise(i) * 220) + i * 1.7);
    out[i] = playing ? Math.min(1, 0.18 + 0.45 * wob * (1 - u * 0.5) + 0.4 * beat * (1 - u)) : 0.06 + 0.04 * wob;
  }
  return out;
}

/** Un seul niveau, de 0 à 1 : la moyenne des bandes. */
export function level(now) { const b = bands(8, now); return b.reduce((s, v) => s + v, 0) / b.length; }

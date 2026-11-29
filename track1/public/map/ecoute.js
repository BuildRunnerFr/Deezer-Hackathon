// Le son lancé par un clic sur une étoile : on peut le mettre en pause, le relancer et le couper, sans jamais toucher
// à une lecture que le clic n'a pas lancée (la playlist d'un voyage, un titre choisi ailleurs).
// Deux moteurs : le lecteur du socle (dz, quand la page donne getTrack) et, sinon ou en secours, l'extrait de la carte.

/**
 * @param {{ voice: { el: any, fadeTo: (v: number, ms: number) => any }, getPreview: (tid: number) => Promise<{ preview?: string }>,
 *   dz?: any, getTrack?: (tid: number) => Promise<any>, onChange?: (now: Sound|null, before: Sound|null) => void }} deps
 * @typedef {{ idx: number, tid: number, mode: 'socle'|'extrait', paused: boolean, launched: boolean }} Sound
 */
const TRACK_WAIT_MS = 1500;

export function createClickSound({ voice, getPreview, dz, getTrack, onChange }) {
  const el = voice.el;
  let sound = null; // le son du clic, tant qu'il nous appartient
  let token = 0, own = false;
  const set = (next) => { const before = sound; sound = next; onChange?.(sound, before); };
  const isOurs = () => Number(dz?.current?.()?.id) === sound?.tid;
  // dz.play et dz.resume annoncent leur « track » pendant l'appel : tout autre « track » vient d'ailleurs
  const asOurs = (fn) => { own = true; try { return fn(); } finally { own = false; } };

  /** Le son ne nous appartient plus : on n'y touche plus (l'extrait de la carte, lui, se tait). */
  function release() {
    token += 1;
    if (!sound) return;
    if (sound.mode === 'extrait') el.pause();
    set(null);
  }
  /** Coupe le son du clic, et lui seul. */
  function stop() {
    if (sound?.mode === 'socle' && sound.launched && isOurs()) dz.pause();
    release();
  }
  async function extract(idx, tid) {
    const my = ++token;
    if (dz?.isPlaying?.()) { if (sound) set(null); return; } // jamais par-dessus une lecture en cours
    set({ idx, tid, mode: 'extrait', paused: false, launched: false });
    let info;
    try { info = await getPreview(tid); } catch (e) { console.warn(`carte : pas d’extrait pour le titre ${tid}`, e); }
    if (my !== token) return;
    if (!info?.preview || dz?.isPlaying?.()) return release();
    el.src = info.preview; el.volume = 0;
    try { await el.play(); } catch { if (my === token) release(); return; }
    if (my !== token) return;
    voice.fadeTo(1, 300);
  }
  async function launch(idx, tid) {
    const my = ++token;
    set({ idx, tid, mode: 'socle', paused: false, launched: false });
    try {
      // l'API peut tarder (quota partagé au pitch) : au-delà de 1,5 s, l'extrait de la carte joue à la place
      const track = await Promise.race([getTrack(tid), new Promise((_, no) => setTimeout(() => no(new Error('titre trop lent')), TRACK_WAIT_MS))]);
      if (my !== token) return;
      if (!track?.id) throw new Error('titre introuvable');
      sound.launched = true;
      await asOurs(() => dz.play(track));
    } catch (e) {
      if (my !== token) return;
      console.warn('carte : le lecteur du socle échoue, l’extrait de 30 s prend le relais', e);
      await extract(idx, tid);
    }
  }
  /** Met en pause ou relance le son du clic ; pendant son chargement, la pause l'annule. */
  function toggle() {
    if (!sound) return;
    if (sound.mode === 'socle' && !sound.launched) return stop();
    const paused = !sound.paused;
    set({ ...sound, paused });
    if (sound.mode === 'socle') {
      if (paused) dz.pause(); else asOurs(() => dz.resume());
    } else if (paused) el.pause();
    else Promise.resolve(el.play()).catch(release);
  }
  /** Clic sur une étoile : bascule si c'est le son du clic, sinon le lance à la place du précédent. */
  function click(idx, tid) {
    if (sound?.tid === tid) return toggle();
    stop();
    if (!tid) return;
    if (!getTrack || !dz) return extract(idx, tid);
    // ce titre joue déjà sans qu'on l'ait lancé : il reste à son propriétaire
    if (Number(dz.current?.()?.id) === tid && dz.isPlaying?.()) return;
    return launch(idx, tid);
  }
  const follow = (paused) => { if (sound?.mode === 'socle' && sound.launched && sound.paused !== paused) set({ ...sound, paused }); };
  const offs = [
    dz?.on?.('track', () => { if (!own) release(); }),
    dz?.on?.('play', () => { if (sound?.mode === 'extrait') release(); else follow(false); }),
    dz?.on?.('pause', () => follow(!dz.isPlaying?.())),
    dz?.on?.('ended', () => { if (sound?.mode === 'socle') release(); }),
  ];
  return {
    click, toggle, stop,
    /** L'extrait de la carte est arrivé au bout. */
    ended() { if (sound?.mode === 'extrait') release(); },
    get sound() { return sound; },
    destroy() { stop(); for (const off of offs) off?.(); },
  };
}

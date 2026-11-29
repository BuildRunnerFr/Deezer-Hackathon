// L'extrait de survol d'une étoile : il ne part que si rien ne joue, s'arrête net quand la souris quitte l'étoile,
// et se coupe si une lecture démarre (titre ou playlist du lecteur du socle, extrait lancé au clic).

/**
 * @param {{ voice: { el: any, fadeTo: (v: number, ms: number) => any }, getPreview: (tid: number) => Promise<{ preview?: string }>,
 *   dz?: any, busy?: () => boolean }} deps
 * dz : l'API du socle (window.dz), si la page en a une ; busy : une autre lecture de la page, propre à la carte.
 */
export function createHoverPreview({ voice, getPreview, dz, busy }) {
  const el = voice.el;
  let token = 0;
  const playing = () => Boolean(dz?.isPlaying?.() || busy?.());
  function stop() {
    token += 1;
    el.pause();
  }
  async function play(tid) {
    stop();
    const my = token;
    if (!tid || playing()) return;
    let info;
    try { info = await getPreview(tid); } catch (e) { console.warn(`carte : extrait du titre ${tid} indisponible`, e); return; }
    if (my !== token || playing() || !info.preview) return;
    el.src = info.preview; el.volume = 0;
    try { await el.play(); } catch { return; } // lecture refusée (pas encore de geste de l'utilisateur) : on se tait
    if (my !== token || playing()) { if (my === token) stop(); return; }
    voice.fadeTo(0.8, 400);
  }
  // « track » part dès le chargement d'un titre, avant que isPlaying() soit vrai (morceau complet du SDK).
  const offs = [dz?.on?.('track', stop), dz?.on?.('play', stop)];
  return { play, stop, destroy() { stop(); for (const off of offs) off?.(); } };
}

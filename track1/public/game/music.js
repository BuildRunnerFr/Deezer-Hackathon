// Le son du jeu : le lecteur du socle (#10) quand le jeu tourne dans la réplique Deezer (player.play(track)),
// sinon l'extrait de 30 s servi par /game/api/preview/<id>.
import { TOKENS } from './tokens.js';

export function createMusic({ player } = {}) {
  const audio = new Audio();
  audio.preload = 'auto';
  audio.loop = true; // un extrait de 30 s tourne le temps d'un tour
  const music = {
    audio,
    current: null,
    error: '',
    /** Lance le titre ; rend false si aucun son n'a pu partir (l'écran affiche music.error). */
    async play(track) {
      music.current = track;
      try {
        if (player?.play) await player.play(track);
        else { audio.src = `/game/api/preview/${track.id}`; await audio.play(); }
        music.error = ''; return true;
      } catch {
        music.error = 'Extrait indisponible : le tour continue sans musique.';
        return false;
      }
    },
    duck(on) {
      player?.duck?.(on);
      audio.volume = on ? TOKENS.duckVolume : 1;
    },
    stop() { audio.pause(); player?.stop?.(); },
  };
  return music;
}

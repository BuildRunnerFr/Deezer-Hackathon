// Le son du jeu : le lecteur du socle (#10) s'il est sur la page, sinon l'extrait de 30 s servi par /game/api/preview/<id>.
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
      if (player?.play) { player.play(track.id); music.error = ''; return true; }
      audio.src = `/game/api/preview/${track.id}`;
      try { await audio.play(); music.error = ''; return true; } catch {
        music.error = 'Extrait indisponible : le tour continue sans musique.';
        return false;
      }
    },
    duck(on) {
      player?.duck?.(on);
      audio.volume = on ? TOKENS.duckVolume : 1;
    },
    stop() { audio.pause(); },
  };
  return music;
}

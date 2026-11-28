// Le jeu dans la réplique de la web app Deezer (socle #10) : page #/jeu, ouverte par la tuile de la page Blind tests.
// Contrat du socle (track1/public/socle/README.md) : mount(root, dz) remplit #lot-root et rend la fonction de démontage.
// Le son passe par le vrai lecteur du bas (dz.play), les pochettes par le relais d'images du socle (dz.data.img).
import { mountGame } from './game.js';
import { TOKENS } from './tokens.js';

const STYLES = ['/brand/kit/deezer.css', '/game/game.css'];

export async function mount(root, dz) {
  const links = STYLES.filter((href) => !document.querySelector(`link[href="${href}"]`)).map((href) => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
    document.head.append(link);
    return link;
  });
  const audio = dz.audio;
  const before = { loop: audio.loop, volume: audio.volume };
  const player = {
    // Un extrait de 30 s (dz.audio) tourne en boucle le temps d'un tour ; avec le SDK, le titre entier suffit.
    async play(track) { audio.loop = true; await dz.play({ id: track.id, title: track.title, artist: track.artist, cover: track.cover, duration: track.duration }); },
    // Connecté, le SDK Deezer joue le titre entier et dz.audio reste en pause : dz.duck baisse la bonne source.
    duck(on) { if (typeof dz.duck === 'function') dz.duck(on, TOKENS.duckVolume); else audio.volume = on ? TOKENS.duckVolume : before.volume; },
    stop() { dz.pause(); },
  };
  const demo = new URLSearchParams(location.search).has('demo') || /[?&]demo\b/.test(location.hash);
  // La voix Gradium du lot voix (#15) ; sans elle, le jeu se rabat sur la voix du navigateur ou le texte seul.
  const voice = await import('/voice/voice.js').then((m) => m.voice, () => window.voice);
  const game = mountGame(root, { say: voice?.say, player, img: dz.data.img, socle: true, demo });
  window.game = game;
  return () => {
    game.destroy();
    if (typeof dz.duck === 'function') dz.duck(false);
    audio.loop = before.loop; audio.volume = before.volume;
    links.forEach((l) => l.remove());
    root.classList.remove('game', 'game--socle');
    if (window.game === game) delete window.game;
  };
}

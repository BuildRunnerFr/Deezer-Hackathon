// Point d'entrée de la page /game/ : branche la voix (#15) et le lecteur (#10) s'ils sont présents sur la page.
import { mountGame } from './game.js';

window.game = mountGame(document.getElementById('game'), { say: window.voice?.say, player: window.player });

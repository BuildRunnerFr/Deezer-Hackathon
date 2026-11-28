// Point d'entrée de la page /game/ : branche la voix (#15) et le lecteur (#10) s'ils sont présents sur la page.
// ?demo=1 (ajouté par tools/capture.mjs --demo) saute l'accueil et resserre les délais.
import { mountGame } from './game.js';

const demo = new URLSearchParams(location.search).has('demo');
window.game = mountGame(document.getElementById('game'), { say: window.voice?.say, player: window.player, demo });

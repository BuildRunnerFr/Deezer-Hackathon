// Point d'entrée de la page seule /game/ (la démo, elle, passe par la réplique : socle.js). Branche la voix Gradium
// du lot voix (#15) si elle répond. ?demo=1 (ajouté par tools/capture.mjs --demo) saute l'accueil et resserre les délais.
import { mountGame } from './game.js';

const voice = await import('/voice/voice.js').then((m) => m.voice, () => window.voice);
const demo = new URLSearchParams(location.search).has('demo');
window.game = mountGame(document.getElementById('game'), { say: voice?.say, player: window.player, demo });

// Page autonome /hum/ : l'étape 1 sans les autres lots. ?demo=1 rejoue la réponse enregistrée,
// ?demo=miss passe d'abord par « je ne trouve pas », ?auto=1 démarre sans clic (répétitions, captures).
// La voix du lot voix (/voice/voice.js, qui pose window.voice) est chargée si elle existe ; sinon hum.js passe par /api/voice/say.
import { startHum } from './hum.js';

try { const m = await import('/voice/voice.js'); window.voice ??= m.voice; } catch { /* lot voix absent : repli dans lecture.js */ }

const q = new URLSearchParams(location.search);
const demo = q.get('demo') === 'miss' ? 'miss' : q.has('demo');

// un ciel d'étoiles discret et les noms de deux continents, pour situer la galaxie
const ciel = document.getElementById('ciel');
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let i = 0; i < 90; i++) {
  const s = document.createElement('i');
  s.className = rnd() < 0.3 ? (rnd() < 0.5 ? 'v g' : 'v') : '';
  s.style.left = `${(rnd() * 100).toFixed(2)}%`; s.style.top = `${(rnd() * 100).toFixed(2)}%`;
  ciel.append(s);
}
for (const [name, x, y] of [['Funk carioca', 22, 46], ['Pop brésilienne', 6, 86], ['Drill UK', 48, 20]]) {
  const c = document.createElement('span'); c.className = 'hum-continent'; c.textContent = name;
  c.style.left = `${x}%`; c.style.top = `${y}%`; ciel.append(c);
}

const invite = document.getElementById('invite');
// startHum est appelé dans le clic, sans await avant : ce geste débloque la voix et la lecture automatique
async function go() {
  invite.hidden = true;
  const choice = await startHum({ mount: document.getElementById('scene'), demo });
  console.log('fredonner:found', choice);
}
document.getElementById('go').addEventListener('click', go);
if (q.has('auto')) go();

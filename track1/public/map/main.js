// Entrée de la page autonome /map/ : monte la carte et l'expose dans la console (window.map).
import { createMap } from './map.js';

window.map = createMap(document.getElementById('map'), { dataUrl: '/map/data/map.json' });

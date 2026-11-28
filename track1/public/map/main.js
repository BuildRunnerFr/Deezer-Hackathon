// Entrée de la page autonome /map/ : importer map.js suffit, il monte la carte dans #map et pose window.map.
// /map/?essai=1 : la carte démarre noire (étape 1) et la page d'essai pose ses boutons par-dessus.
import { essai } from './essai-pre.js';
import './map.js';

if (essai) {
  const { mountEssai } = await import('./essai.js');
  await window.map.ready;
  await mountEssai(window.map);
  window.dispatchEvent(new CustomEvent('essai:ready'));
}

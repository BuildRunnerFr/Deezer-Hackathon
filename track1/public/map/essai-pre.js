// Évalué avant map.js (ordre des imports de main.js) : avec ?essai=1, la zone #map démarre noire.
export const essai = new URLSearchParams(location.search).get('essai') === '1';
if (essai) document.getElementById('map')?.setAttribute('data-map-hidden', '');

// Essai manuel d'ACRCloud sur un fichier : depuis track1/,
//   node --env-file-if-exists=.env src/hum/essai-acr.ts <fichier.wav>
// Affiche titre, artiste, identifiant Deezer et confiance. N'affiche aucune clé.
// L'empreinte de fredonnement passe par uv et pyacrcloud (scripts/hum/acr_empreinte.py) : le premier essai installe
// pyacrcloud dans le cache d'uv. Sans uv, l'envoi est audio brut et un fredonnement renvoie souvent le code 2004.
import {readFileSync} from 'node:fs';
import {identifyWithAcr} from './acr.ts';

const file = process.argv[2];
if (!file) {
  console.error('Usage : node --env-file-if-exists=.env src/hum/essai-acr.ts <fichier.wav>');
  process.exit(2);
}
try {
  const candidates = await identifyWithAcr(readFileSync(file));
  if (!candidates.length) console.log('Aucun son retrouvé (ou aucun candidat avec un identifiant Deezer).');
  for (const [i, c] of candidates.entries()) {
    console.log(`${i + 1}. ${c.title} — ${c.artist} · Deezer ${c.trackId}${c.artistId ? ` (artiste ${c.artistId})` : ''} · confiance ${(c.confidence * 100).toFixed(0)} %`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

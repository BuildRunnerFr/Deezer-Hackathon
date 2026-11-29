// Retoucher le voyage du pitch (data/trajet-demo.json, hors git) sans casser ses raisons, depuis track1/ :
//   node src/plan/figer-trajet.ts extraire [recette.json]   écrit la recette du trajet actuel (data/trajet-recette.json)
//   node src/plan/figer-trajet.ts essai [recette.json]      contrôle la recette, n'écrit rien
//   node src/plan/figer-trajet.ts figer [recette.json]      contrôle, range l'ancien fichier dans data/_archive/<date>/, écrit le nouveau
// Puis redémarrer le serveur (le trajet est lu une fois). Contrôles et avertissements : recette.ts.
import {readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {dataDir, loadGraph} from './graph.ts';
import {fromRecipe, toRecipe} from './recette.ts';

const [mode, given] = process.argv.slice(2);
const tripPath = join(dataDir(), 'trajet-demo.json');
const recipePath = given || join(dataDir(), 'trajet-recette.json');
const current = existsSync(tripPath) ? JSON.parse(readFileSync(tripPath, 'utf8')) : null;

if (mode === 'extraire') {
  if (!current) { console.error(`${tripPath} manque (gh release download donnees-demo)`); process.exit(1); }
  writeFileSync(recipePath, `[\n${toRecipe(current).map((t) => JSON.stringify(t)).join(',\n')}\n]\n`);
  console.log(`recette écrite : ${recipePath} (${current.tracks.length} titres). Une ligne par titre : déplacer, retirer, ajouter, réécrire « why ».`);
} else if (mode === 'essai' || mode === 'figer') {
  let result;
  try { result = fromRecipe(JSON.parse(readFileSync(recipePath, 'utf8')), loadGraph(), current); } catch (error) {
    console.error(`recette refusée, rien n'est écrit :\n${(error as Error).message}`);
    process.exit(1);
  }
  for (const w of result.warnings) console.warn(`à relire : ${w}`);
  console.log(`recette valable : ${result.plan.tracks.length} titres, arrêts ${result.plan.stops.map((s) => s.label).join(' → ')}`);
  if (mode === 'figer') {
    if (current) {
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const dir = join(dataDir(), '_archive', stamp);
      mkdirSync(dir, {recursive: true});
      copyFileSync(tripPath, join(dir, 'trajet-demo.json'));
      console.log(`ancien trajet rangé : ${join(dir, 'trajet-demo.json')}`);
    }
    writeFileSync(tripPath, JSON.stringify(result.plan));
    console.log(`écrit : ${tripPath}. Redémarre le serveur pour le servir.`);
  }
} else {
  console.error('usage : node src/plan/figer-trajet.ts extraire|essai|figer [recette.json]');
  process.exit(2);
}

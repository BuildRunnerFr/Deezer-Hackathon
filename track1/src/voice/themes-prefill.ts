// Lot voix (ticket #15) : pré-remplit data/voix/themes-ids.json, pour que les playlists par thème de la démo ne
// dépendent pas du quota de la recherche Deezer (50 appels en 5 s par adresse, partagé avec le reste de l'application).
// Pour chaque thème probable au pitch, les 30 premiers titres de l'index sont retrouvés sur Deezer et gardés.
//
// Lancement, depuis track1/ (une vingtaine de minutes la première fois, quelques secondes ensuite) :
//   node src/voice/themes-prefill.ts [thème…]
// Sans argument : la liste THEMES ci-dessous. On peut l'arrêter et le relancer : ce qui est trouvé est déjà gardé,
// seuls les titres pas encore cherchés (ou tombés sur une panne) sont recherchés.
// Rythme : 4 appels par seconde au plus ; quota dépassé (erreur 4) : on attend 6 s avant de reprendre.
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createThemes} from './themes.ts';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data', 'voix');
const PER_SECOND = 4, ROWS = 30;

export const THEMES = [
  // studios, films, séries
  'Ghibli', 'studio Ghibli', 'Disney', 'Pixar', 'Le Roi Lion', 'La Reine des neiges', 'dessins animés', 'génériques de dessins animés', 'génériques', 'princesses Disney',
  'Star Wars', 'Harry Potter', 'Le Seigneur des anneaux', 'James Bond', 'Marvel', 'Avengers', 'Twilight', 'Hunger Games', 'Tarantino', 'Pirates des Caraïbes',
  'musiques de film', 'films', 'bandes originales', 'western', 'Game of Thrones', 'Stranger Things', 'La Casa de Papel', 'séries', 'Peaky Blinders', 'Euphoria',
  'Mamma Mia', 'High School Musical', 'comédies musicales', 'Bollywood', 'Grease', 'Interstellar', 'Hans Zimmer', 'Retour vers le futur', 'Indiana Jones', 'Jurassic Park',
  // animés, jeux vidéo
  'Naruto', 'One Piece', 'Dragon Ball', 'Attaque des Titans', 'Attack on Titan', 'Demon Slayer', 'My Hero Academia', 'Hunter x Hunter', 'Jojo', 'animés', 'openings d\'animés',
  'manga', 'KPop Demon Hunters', 'Death Note', 'Bleach', 'Jujutsu Kaisen', 'Chainsaw Man', 'Sailor Moon', 'Pokémon', 'jeux vidéo', 'Zelda', 'Mario', 'Mario Kart',
  'Final Fantasy', 'Minecraft', 'Fortnite', 'GTA', 'League of Legends', 'gaming', 'FIFA', 'Sonic', 'The Witcher', 'Assassin\'s Creed', 'Skyrim', 'Kingdom Hearts', 'Undertale',
  // décennies
  'années 60', 'années 70', 'années 80', 'années 90', 'années 2000', 'années 2010', '80', '80s', '90s', '70s', '60s', '2000', 'eighties', 'rap années 90', 'rock années 80',
  'disco', 'génération 2000', 'tubes des années 80',
  // fêtes et moments qui ne sont pas des humeurs
  'Noël', 'chansons de Noël', 'Christmas', 'Halloween', 'mariage', 'nouvel an', 'réveillon', 'Eurovision', 'boum', 'kermesse', 'Pâques', 'carnaval',
  // pays et langues
  'Brésil', 'musique brésilienne', 'samba', 'bossa nova', 'Japon', 'musique japonaise', 'Italie', 'chansons italiennes', 'espagnol', 'musique arabe', 'Maroc', 'Algérie',
  'Portugal', 'Afrique', 'Antilles', 'Corée', 'Mexique', 'Cuba', 'Irlande', 'Grèce', 'Turquie', 'Inde', 'chanson française', 'variété française',
  // activités
  'road trip', 'karaoké', 'blind test', 'ménage', 'camping', 'douche', 'gaming', 'cuisine', 'vacances',
  // genres et artistes thèmes
  'rap français', 'rap fr', 'rap US', 'rock', 'jazz', 'musique classique', 'metal', 'reggae', 'zouk', 'kompa', 'raï', 'reggaeton', 'K-pop', 'J-pop', 'afrobeat', 'lofi', 'phonk',
  'drill', 'drill UK', 'funk', 'salsa', 'country', 'gospel', 'blues', 'soul', 'Motown', 'punk', 'grunge', 'techno', 'house', 'eurodance', 'Jul', 'Michael Jackson', 'Goldman',
];

let last = 0, chain: Promise<unknown> = Promise.resolve(), calls = 0, quota = 0;
/** fetch au rythme de PER_SECOND appels par seconde, un à la fois. */
const throttled = ((url: string, init?: RequestInit) => {
  const turn = chain.then(async () => {
    const wait = last + 1000 / PER_SECOND - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    last = Date.now(); calls++;
  });
  chain = turn;
  return turn.then(async () => {
    const response = await fetch(url, init);
    // Lire la réponse ici pour compter les quotas dépassés, puis la rendre telle quelle.
    const text = await response.text();
    if (/"code"\s*:\s*4\b/.test(text)) { quota++; last = Date.now() + 5000; }
    return new Response(text, {status: response.status, headers: response.headers});
  });
}) as typeof fetch;

async function main() {
  const themes = createThemes({file: join(DATA, 'themes.json'), idsFile: join(DATA, 'themes-ids.json'), fetcher: throttled, retryMs: 6000});
  if (!(await themes.ready())) { console.error('pas d’index des thèmes (data/voix/themes.json) : lancer d’abord themes.py'); process.exit(1); }
  const asked = process.argv.slice(2).length ? process.argv.slice(2) : [...new Set(THEMES)];
  let done = 0, found = 0, tried = 0, absent: string[] = [];
  for (const theme of asked) {
    const start = calls, got = await themes.warm(theme, ROWS);
    if (!got) { absent.push(theme); continue; }
    done++; found += got[0]; tried += got[1];
    console.log(`${String(done).padStart(3)} ${theme} → « ${themes.keyFor(theme)} » : ${got[0]}/${got[1]} retrouvés (${calls - start} appels)`);
  }
  await themes.flushed();
  console.log(`\n${done} thèmes pré-remplis, ${found}/${tried} titres retrouvés (${tried ? Math.round(100 * found / tried) : 0} %), ${calls} appels Deezer, ${quota} quotas dépassés.`);
  if (absent.length) console.log(`Hors index (recherche Deezer à la demande) : ${absent.join(', ')}`);
}

main();

// Les graines de la carte : radios de genre Deezer et artistes cherchés par leur nom.
// [grand genre, radio Deezer, sous-genre]
export const RADIOS = [
  ['Pop', 37151, 'Hits'], ['Pop', 30771, 'Indie'], ['Pop', 38305, 'Années 80'],
  ['Rap', 39021, 'Rap français'], ['Rap', 31021, 'Rap US'], ['Rap', 40622, 'Grime'],
  ['Rock', 37765, 'Classiques du rock'], ['Rock', 38435, 'Pause acoustique'], ['Alternative', 30781, 'Alternative'],
  ['Dance', 36891, 'Deep House'], ['Dance', 648, 'EDM'],
  ['Electro', 30851, 'Techno'], ['Electro', 38215, 'Dubstep'], ['Electro', 37635, 'Electro Swing'], ['Electro', 30621, 'Electronic'],
  ['R&B', 30881, 'R&B'], ['R&B', 38445, 'Motown'],
  ['Soul & Funk', 30831, 'Funk'], ['Soul & Funk', 30841, 'Disco'], ['Soul & Funk', 30861, 'Soul'],
  ['Folk', 42262, 'Folk'], ['Country', 42282, 'Country'], ['Blues', 30921, 'Blues'],
  ['Reggae', 31091, 'Reggae'], ['Reggae', 31121, 'Ska'],
  ['Jazz', 31031, 'Jazz'], ['Jazz', 31051, 'Jazz vocal'],
  ['Chanson française', 38395, 'Chanson française'], ['Chanson française', 38405, 'Nouvelle scène'], ['Chanson française', 42522, 'Variété française'],
  ['Classique', 30661, 'Classique'], ['Classique', 37061, 'Opéra'], ['Films', 30701, 'Musiques de films'],
  ['Metal', 30901, 'Metal'],
  ['Latino', 30941, 'Reggaeton'], ['Latino', 37051, 'Salsa'], ['Latino', 39101, 'Bossa Nova'], ['Latino', 37041, 'Tango'],
];

// [grand genre, sous-genre, noms cherchés, poids du vote]. Les groupes marqués « pitch » portent le trajet de la démo
// (Paris → drill UK → samba, demo/SCRIPT.md étape 2) : leur poids fort fixe leur quartier.
export const EXTRA = [
  ['Afro', 'Afro', ['Burna Boy', 'Wizkid', 'Tems', 'Fally Ipupa', 'Angélique Kidjo', 'Fela Kuti', 'Amadou & Mariam', 'Rema'], 3],
  ['Ambient', 'Néo-classique', ['Nils Frahm', 'Ólafur Arnalds', 'Max Richter', 'Brian Eno', 'Ludovico Einaudi', 'Hania Rani'], 3],
  ['K-pop', 'K-pop', ['BTS', 'BLACKPINK', 'NewJeans', 'Stray Kids', 'TWICE'], 3],
  // pitch
  ['Rap', 'Drill UK', ['Central Cee', 'Skepta', 'Stormzy', 'Headie One', 'Digga D', 'Unknown T', 'K-Trap'], 40],
  ['Latino', 'Samba', ['Seu Jorge', 'Zeca Pagodinho', 'Alcione', 'Jorge Ben Jor', 'Martinho da Vila', 'Beth Carvalho', 'Cartola'], 40],
  // arrivée du voyage (kickoff/pitch-fil-rouge.md) : « Menina de Vermelho » de MC Menor JP, le son fredonné à l'étape 1
  ['Latino', 'Funk brésilien', ['MC Menor JP', 'MC Ryan SP', 'MC IG', 'MC Hariel', 'MC Kevin o Chris', 'Ludmilla', 'Anitta', 'MC Paiva ZS'], 40],
  ['Latino', 'MPB', ['Caetano Veloso', 'Gilberto Gil', 'Marisa Monte', 'Chico Buarque'], 40],
  ['Rap', 'Rap parisien', ['Orelsan', 'Ninho', 'PNL', 'Booba', 'Gazo', 'Tiakola', 'SDM'], 40],
  ['Pop', 'Pop française', ['Aya Nakamura', 'Stromae', 'Angèle', 'Clara Luciani'], 40],
];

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
  // Radios « ponts » : styles entre deux continents, pour remplir les vides de la carte (hard rock entre rock et metal,
  // old school entre rap et soul, Brésil entre samba et funk, etc.).
  ['Rock', 37031, 'Hard Rock'], ['Rock', 42202, 'Hard Rock'], ['Rock', 30891, 'Rock & Roll'], ['Rock', 30931, 'Pop Rock'],
  ['Rock', 42182, 'Rock'], ['Rock', 163, 'Rock'], ['Metal', 42222, 'Metal'],
  ['Rap', 37101, 'Hip-Hop Old School'], ['Rap', 30991, 'Hip-hop'], ['Rap', 42302, 'Rap'],
  ['R&B', 30811, 'R&B Old School'], ['R&B', 39071, 'Gospel'], ['Soul & Funk', 42402, 'Soul & Funk'],
  ['Dance', 30951, 'Dance'], ['Electro', 37071, 'Minimal'], ['Electro', 42102, 'Electronic'],
  ['Reggae', 31111, 'Reggae/Dub'], ['Jazz', 42482, 'Jazz'], ['Blues', 42462, 'Blues'], ['Folk', 37091, 'Folk'],
  ['Country', 36801, 'Country'], ['Classique', 42502, 'Classique'], ['Pop', 42062, 'Pop'], ['Pop', 38295, 'Années 70'],
  ['Latino', 34895, 'Musique brésilienne'], ['Latino', 39061, 'Samba'], ['Latino', 39081, 'Axé Forró'],
  ['Latino', 35285, 'Sertanejo'], ['Latino', 36791, 'Latino'],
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

// Sons de la démo : chaque titre ou artiste qu'une étape peut jouer ou montrer doit être sur la carte
// (inventaire du 28 nov. : trajet de démo et trajet par défaut, jeu, soirée, « c'est qui ? », underground du planificateur).
// [grand genre, sous-genre, titre Deezer]. L'artiste du titre devient une graine et ce titre devient son titre phare.
export const DEMO_TRACKS = [
  // trajet de démo (Paris → drill UK → Menina de Vermelho)
  ['Rap', 'Rap parisien', 4401853961], ['Rap', 'Rap parisien', 2654111972], ['Rap', 'Drill UK', 1824910267],
  ['Rap', 'Rap parisien', 783257042], ['Rap', 'Rap français', 4395896411], ['Rap', 'Rap français', 4334000982],
  ['Rap', 'Rap français', 742954212], ['Rap', 'Rap français', 4156337542], ['Latino', 'Funk brésilien', 3045191821],
  // trajet par défaut (Paris → drill UK → samba)
  ['Rap', 'Rap US', 4343840912], ['Rap', 'Rap US', 533609232], ['R&B', 'R&B', 908604612], ['Pop', 'Hits', 12724819],
  ['Pop', 'Hits', 2947516331], ['Pop', 'Années 80', 4603408], ['Soul & Funk', 'Soul', 24967291],
  ['Jazz', 'Jazz vocal', 62375102], ['Jazz', 'Jazz vocal', 139103745], ['Latino', 'Bossa Nova', 602454222],
  ['Latino', 'Bossa Nova', 1133394322], ['Latino', 'Samba', 1557927062], ['Latino', 'Samba', 1287412942],
  ['Latino', 'Samba', 76377926], ['Latino', 'Samba', 717767972], ['Latino', 'Samba', 133103320], ['Latino', 'Samba', 128702397],
  // jeu « dans quel cadre ? »
  ['Latino', 'MPB', 4703131], ['Pop', 'Pop française', 576851222], ['Pop', 'Pop française', 6297555],
  ['Rap', 'Drill UK', 3553677361], ['Rap', 'Rap parisien', 414838132],
];
// [grand genre, sous-genre, artiste Deezer] : artistes de la démo sans titre figé (soirée, underground du planificateur).
export const DEMO_ARTISTS = [
  ['Electro', 'Electronic', 27], ['Afro', 'Afro', 9440], ['Jazz', 'Jazz vocal', 744],
  ['Rap', 'Rap français', 4856051], ['Rap', 'Rap français', 58629], ['Rap', 'Grime', 51366592],
  ['R&B', 'R&B', 11555413], ['Latino', 'Samba', 13726],
];

# H2 · Lire les playlists comme la personne qui les a faites

Lecture du 28 nov. 2026. Décision débloquée : quels types de playlists existent chez nous, lesquels `voisins` rate, et ce qu'un humain devine que le modèle ne devine pas. Aucun modèle entraîné, rien cherché sur internet.

## 0. Version simple
Une playlist ressemble à une étagère. Certaines sont rangées par quelqu'un de méthodique (« tout Alberto Cortez », « cinq albums entiers »), d'autres sont le tiroir fourre-tout d'une ado (« marielle », « 🎀 »). Un humain reconnaît l'étagère en dix secondes et sait quoi poser dessus. Notre meilleure source, `voisins` (elle va chercher les playlists qui partagent des morceaux avec la nôtre), devine le rayon presque aussi bien que moi, mais elle commet quatre maladresses qu'aucun humain ne ferait : poser un tube mondial sur une étagère de collectionneur, oublier l'artiste qui occupe déjà la moitié de l'étagère, laisser un album à moitié rangé, et ne pas lire l'étiquette (le titre). Chacune vaut 1 à 4 % de bonnes réponses en plus, pas davantage : le gros du score reste le tri final décrit dans `Y1`.

## 1. Ce que j'ai lu, et comment
- **150 playlists d'entraînement** tirées au hasard parmi celles que les sources ont le droit de voir en entier. Marché deviné par la langue des titres de morceaux : 30 françaises, 30 brésiliennes, 30 hispaniques, et 60 « indéterminées », parce que 61 % des playlists tirées (167 sur 272) n'ont pas de langue locale dominante (titres en anglais ou d'un seul mot). À l'œil, l'échantillon contient environ 55 playlists de France, 40 du Brésil, 40 du monde hispanique (Mexique d'abord, puis Colombie, Argentine, Chili, Espagne) et une quinzaine d'ailleurs (trois allemandes, une néerlandaise, une arabe). Ces parts par pays sont une estimation.
- Affichage : titre, puis morceaux dans l'ordre avec artiste, titre, album. **Limite honnête** : les 119 premières ont été lues en entier jusqu'à 60 morceaux (au-delà : les 42 premiers, les 12 derniers et le décompte des artistes du milieu) ; les 31 dernières sur leurs 14 premières lignes et le décompte des artistes, faute de place.
- Une ligne par playlist (« ce que la personne faisait ») : fichier `notes_p1.txt` du dossier de travail (voir « Rejouer »).

## 2. Les types rencontrés (150 playlists)
| Type | Part | Deux exemples réels (titre, puis les cinq premiers morceaux) |
|---|---|---|
| Un genre vidé artiste par artiste | 24 (16 %) | « country » : Luke Bryan – The Car In Front Of Me ; Eric Church – Carolina ; Parmalee – Carolina ; Sawyer Brown – Six Days On The Road ; Soggy Bottom Boys – Man Of Constant Sorrow (puis Joe Diffie ×5, Jamey Johnson ×7, Alan Jackson ×15). « banda » : La Adictiva ×9 d'affilée (Después de Ti ¿Quién? ; Durmiendo en el Lugar Equivocado ; Te Dirán ; Ésta Es Tu Canción ; Un Fin en Culiacán), puis La Arrolladora ×9, El Recodo ×7 |
| Scène locale ou de niche | 24 (16 %) | « bandas » : San Marino – Um Mais Um ; Brilha Som – Cama Vazia ; Grupo Karisma – Madrugada Gelada ; Grupo Momentos – Motel Disfarçado ; Grupo Karisma – Meu Ex Amor. « gouyad » : Viral Sound Goddess – Sex and Kompa ; 5Lan – Kanpe devanm ; Joé Dwèt Filé – Fem voyé ; Pierre Jean – She's Hot ; Kaysha – Something Going On |
| Fourre-tout personnel (prénom, « ma playlist », émoji) | 18 (12 %) | « marielle » : Sia – The Greatest ; Eagle-Eye Cherry – Save Tonight ; Eagle-Eye Cherry – Falling In Love Again ; Red Hot Chili Peppers – Californication ; RHCP – Snow. « playlist ju » : youtunes – Double Ciao ; youtunes – Y fait chaud dans le ciel ; Vodk – On mange tous des enfants ; Twenty One Pilots – Ride ; Twenty One Pilots – Stressed Out |
| Les tubes d'un genre grand public, un par artiste | 16 (11 %) | « perreito » : Rauw Alejandro – El Efecto ; Rauw Alejandro – Elegí ; Lunay – Aventura ; Bad Bunny – Callaita ; Wisin & Yandel – Chica Bombastic. « minha play list » : Naiara Azevedo – 50 por Cento ; Felipe & Murillo – Ô Lá na Roça ; Bruno & Denner – Cavalo de Pau ; Ana Castela – Dona de Mim ; Tierry – Zezé Da Recaída |
| Ambiance, moment, saison | 12 (8 %) | « soirée romantique » : Barry White – Never, Never Gonna Give Ya Up ; Marques Houston – Circle ; Sex Wit You ; Naked ; Marvin Gaye – Sexual Healing. « dormir » : The Swell Season – The Moon ; Berthe Sylva – Les roses blanches ; Le roi et l'oiseau (générique, deux fois) ; Laura Mayne – L'air du vent |
| Religieux | 11 (7 %) | « gospel » : Anderson Freire – Efésios 6 ; Fernandinho – Caia Fogo ; Fernanda Brum – Amo o Senhor ; Fernanda Brum – A Tua Glória Faz ; Eyshila – Fiel a Mim. « ccb hinos » : 94 cantiques du même « Hinos ccb » (A Fiel proteção ; Sou servo inútil ; Os que no Senhor dormiram ; Conserva a paz ; Sol da justiça) |
| Une époque | 10 (7 %) | « année 80 » : Partenaire Particulier ; François Feldman – Joue pas ; Début de Soirée – Nuit de folie ; Thierry Hazard – Le Jerk ; Soft Cell – Tainted Love. « flash back 92 » : Lobo – I'd Love You to Want Me ; Rod Stewart – Sailing ; Bonnie Tyler – Total Eclipse of the Heart ; KC & The Sunshine Band – Please Don't Go ; B.J. Thomas – Rock'n Roll Lullaby |
| Albums ou discographies entières | 7 (5 %) | « albums » : Charlie Winston, album Hobo dans l'ordre (Like a Hobo ; In Your Hands ; My Life As a Duck ; Boxes ; Tongue Tied), puis un album de MC Solaar, puis un de Jeff Beck. « ambiance rock » : The Beatles, Sgt. Pepper's puis l'album blanc dans l'ordre (140 Beatles sur 197), puis Simon & Garfunkel |
| Activité (sport, route) | 6 (4 %) | « sport » : AC/DC – Highway to Hell ; Thunderstruck ; Back In Black ; Tina Turner – The Best ; Queen – Don't Stop Me Now. « treino » : Haddaway – What Is Love ; Whitesnake – Is This Love ; Survivor – Burning Heart ; Survivor – Is This Love ; Michael Sembello – Maniac |
| Fête ou événement | 6 (4 %) | « anniversaire 50 ans » : Grupo Super Bailongo – Que Si, Que No ; Don Omar – Danza Kuduro ; Kassav' – Zouk-la sé sel médikaman nou ni ; Los Del Rio – Macarena ; Irene Cara – Flashdance. « coolritiba » (l'affiche d'un festival) : Natiruts ×6 (Quero Ser Feliz Também ; Andei Só ; Sorri, Sou Rei ; Você Me Encantou Demais ; Serei Luz), puis IZA ×7, Gilsons ×6, Matuê ×7 |
| Copie d'une liste toute faite (compilation, radio, mix automatique) | 5 (3 %) | « rfm chanson française » : Bruel – Place des grands hommes ; Goldman – Pas toi ; Vianney – Je m'en vais ; Stromae – Formidable ; Balavoine – Sauver l'amour (55 artistes, 1 titre chacun). « daily mix 2 » : Adele – Set Fire to the Rain ; P!nk – Beautiful Trauma ; Britney Spears – Toxic ; Duffy – Warwick Avenue ; Rihanna – Only Girl |
| Un seul artiste ou une série | 4 (3 %) | « luo » : Thaiane Seghetto – Me Perdoa, Pai ; Pregador Luo – Assuma o Controle ; Blindadão ; Não Vou Deixar ; Testemunhe (30 Pregador Luo sur 40). « naruto » : 7 Minutoz – Rap do Sasuke e Itachi ; Rap dos Hokages ; Rap da Akatsuki ; Rap do Kakashi ; Rap do Naruto |
| Enfants, famille | 3 (2 %) | « faustine » : Docteur La Peluche (générique) ; Anaïs Delva – Libérée, délivrée ; Nolwenn Leroy – Il était un petit navire ; Kids United – On écrit sur les murs ; Princesse Sofia (générique). « infantiles » : El Reino Infantil – La Vaca Lechera ; La Gallina Turuleca ; Señora Vaca ; Los Pollitos – La Vaca Lola ; Mi Pollito Amarillito |
| Autres : musiques de film (2), artistes fabriqués (2) | 4 (3 %) | « films musique » : Delerue – Antoine et Ursula ; Magne – Antoine et Patricia ; Delerue – Camille ; de Roubaix – Dernier domicile connu ; Delerue – Générique. « love music » : BLUEJAZZ ; Tango Mane ; KillaDealerz ; CokeWhiteBoyz ; Pop A Rock (des noms que personne ne connaît, sans doute des fermes à écoutes) |

Ce qui traverse les types, vu à l'œil :
- **Le titre « = un artiste » ment une fois sur deux.** Sur 10 playlists au nom d'un artiste, 2 lui sont consacrées (« beto cuevas », « luo »), 3 lui donnent un quart à un tiers des morceaux (« walmir alencar », « grupo tradiçao », « marving gaye »), et 5 veulent dire « le genre de cet artiste » : « maiara & maraisa » contient 4 Maiara & Maraisa sur 43 (tout le sertanejo de 2016-2017), « manuel carrasco » 4 au plus sur 201 (toute la pop espagnole), « padre marcelo rossi » 0 sur 50.
- **Une playlist tient souvent dans trois ans.** « siempre » : reggaeton de 2014-2015 ; « playlist 1 » : rap français 2017-2019 ; « minha play list » : sertanejo 2021-2023. Les fourre-tout, eux, avancent dans le temps : « marielle » démarre en 2017 (Shape of You) et finit en 2020 (Coco Corona).
- **La langue ne bouge presque jamais** dans les playlists de genre local, religieuses ou de fête ; elle se mélange dans les fourre-tout et les playlists d'activité.
- **Quatre playlists sont triées par ordre alphabétique** (« perreito » et « films musique » par titre, « violeta » par artiste, « 500 voix » : le répertoire d'une chorale). Deux sont des artistes fabriqués.
- **La même chanson deux fois** (deux compilations différentes) dans presque toutes les playlists d'époque : « 80s » contient deux Tarzan Boy, deux Big in Japan, deux Eye of the Tiger.

## 3. Ce qu'un humain devine (60 playlists de V, 10 par scénario)
Méthode : j'ai vu la seule partie visible, écrit mon pari (genre, époque, langue, 7 à 50 artistes, une vingtaine en général) dans `p2_paris.py`, puis ouvert la partie cachée. Le « humain » est ici un modèle de langage qui connaît la musique, pas une personne. Mes paris nomment des artistes, pas des morceaux : je compare donc au niveau de l'artiste (« part des morceaux cachés dont l'artiste a été annoncé »).

| Scénario | Cachés d'un artiste que j'avais parié | Cachés d'un artiste présent dans les 50 de `voisins` | Morceaux exacts retrouvés par `voisins` (sur min(50, cachés)) |
|---|---|---|---|
| Titre + 25 au hasard | 68 % | 50 % | 36 % |
| Titre + 1 morceau | 44 % | 46 % | 22 % |
| Titre + 10 premiers | 42 % | 43 % | 24 % |
| 10 premiers, sans titre | 34 % | 25 % | 14 % |
| Titre seul | 22 % | 16 % | 6 % |
| 5 premiers, sans titre | 16 % | 17 % | 7 % |
| **Les 60** | **38 %** | **33 %** | **18 %** |

- **Le genre tombe juste 45 fois sur 60**, à moitié 8 fois, à côté 7 fois. L'époque : 42 sur 60 (jugé à l'œil). La langue : toujours quand un morceau visible est en langue locale ; trois ratés quand les visibles sont en anglais (voir plus bas).
- **L'artiste, beaucoup moins** : mes paris couvrent plus de la moitié des cachés dans 19 playlists sur 60, moins d'un cinquième dans 20.
- **Là où l'humain bat nettement le modèle** : les playlists rangées. Dix Alberto Cortez visibles → 51 des 55 cachés sont du Alberto Cortez ; `voisins` en propose zéro (16 Silvio Rodríguez à la place). « album », 25 visibles tirés de cinq albums → les 29 cachés sont le reste de ces cinq albums ; `voisins` met 23 Pink Floyd, aucun Kate Bush (8 cachés), aucun Elton John (8 cachés). « course » : 11 Bush visibles sur 25, 19 Bush cachés, zéro Bush proposé.
- **Là où le titre dit tout** : « drum » = le résultat d'une recherche du mot « drum and bass » (26 cachés du seul « DJs Of Drum & Bass United ») ; « gospel melhores » est triée par ordre alphabétique (visibles de « Abra… » à « Maior… », cachés suivants : Nunca Pare de Lutar, O Nome de Jesus, Raridade, Renova-Me, Sobre as Águas, Sonda-me) ; « remix techno francais » veut des remix, pas les originaux.
- **Ce que personne ne devine (le hasard personnel)** :
  - *Un bloc d'un artiste que rien n'annonce.* Tujamo ×20 après dix morceaux d'électro brésilienne ; Ottmar Liebert ×18 après Gaël Faye ; NOFX ×16 et Nirvana ×11 après Noir Désir ; Logic ×19 et Mac Miller ×16 dans « gym » (visibles : Kanye West et Juice WRLD) ; Imagine Dragons ×8 et Michael Jackson ×6 dans « 🚘 ». Mesuré sur tout V : **43,7 % des playlists** (5 495 sur 12 570 qui ont des visibles) cachent au moins un bloc de 6 morceaux ou plus d'un artiste absent des visibles, et ces blocs pèsent **17,6 % des morceaux cachés** (157 816 sur 894 523).
  - *Les playlists « un titre par artiste ».* 64 cachés de 63 artistes après dix morceaux de folk indé ; 68 cachés de 67 artistes dans « mix ».
  - *Le pays caché.* Cinq visibles de rock anglais (The Kooks, Arctic Monkeys) → la suite est de la pop mexicaine (Los Claxons ×5, Joss Favela ×5) ; « hiphop », dix visibles de rap américain → Samy Deluxe ×4 et Beginner ×3 (rap allemand).
  - *Les cinq premiers morceaux ne résument pas la playlist.* Cinq Raggasonic (reggae français) → 79 cachés de rap français des années 1995-2005 (IAM ×11), un seul Raggasonic. Dans ce scénario, 5 % seulement des cachés de mon échantillon viennent d'un artiste visible.

## 4. Les 50 premières propositions de `voisins` relues par un humain (30 des 60 playlists)
Relevé à l'œil, puis chaque erreur a été comptée sur les 13 935 playlists de V où `voisins` propose quelque chose (696 611 propositions, justes à **15,8 %** ; « juste » = le morceau est vraiment caché).
- **Tube mondial dans une playlist de niche** (11 playlists sur 30). Visibles de deep house vus dans 35 playlists (valeur médiane) → OMI – Cheerleader (9 118 playlists), Calvin Harris – How Deep Is Your Love (9 000). Rap US de mixtapes → Dr. Dre – Still D.R.E. Rock progressif en albums → Stairway to Heaven.
- **Artiste ou album dominant oublié** (4 sur 30) : Alberto Cortez, Bush, Kate Bush, Elton John ci-dessus.
- **Titre non lu** (5 des 10 playlists à titre seul ou titre + 1) : « remix techno francais » reçoit Louise Attaque – J't'emmène au vent et Black Eyed Peas – I Gotta Feeling ; « musica para bailar » reçoit Fifth Harmony et John Travolta ; « 💋 » reçoit du rap français alors que la playlist est anglophone ; « pub » : zéro trouvé (la vérité : chansons de pub irlandais et grunge).
- **Même chanson proposée plusieurs fois** (4 sur 30) : Bicho de Pé – Nosso Xote quatre fois dans « festa junina », Flo Rida – Low trois fois dans « rap us » (dont une reprise).
- **Époque à côté** (2 sur 30) : « festa junina » reçoit 9 Luiz Gonzaga (du forró d'il y a soixante-dix ans), la vérité est du forró de 2020 (Luan Estilizado ×6, Zé Vaqueiro ×4, João Gomes ×3).
- **Fausses alertes**, c'est-à-dire ce qui choque l'œil mais que les chiffres défendent :
  - *Trop du même artiste visible* (Thiagão ×28 pour 4 cachés, Interpol ×20 pour 1 caché au plus). En moyenne ces propositions restent plus justes que les autres : 20,4 % contre 14,9 %.
  - *Un album entier d'un artiste absent des visibles* (Babyshambles ×12). Juste à 14,5 %, presque la moyenne : la vérité contient vraiment de tels blocs (§ 3).
  - *Mauvaise langue.* Avec des morceaux visibles, `voisins` ne se trompe presque jamais : 493 propositions sur 156 400 (0,3 %) dans les 3 129 playlists dont j'ai pu étiqueter la langue. Le problème n'existe qu'à titre seul.

## 5. Les types de playlists, leur part, et ce qu'il faut proposer pour chacun
| Type | Part | Comment le reconnaître dans la partie visible | Ce qu'il faut proposer |
|---|---|---|---|
| Genre vidé artiste par artiste | 16 % | Suites de 5 morceaux ou plus du même artiste, peu d'artistes | D'abord la suite de chaque artiste visible, **en proportion de sa place dans les visibles**, puis les artistes cousins du même genre et de la même langue |
| Scène locale ou de niche | 16 % | Morceaux vus dans moins de 100 playlists, titre = nom d'un genre | Les voisins de même notoriété ; **aucun tube mondial** |
| Fourre-tout personnel | 12 % | Titre = prénom, « ma playlist », émoji ; langues et genres mêlés | Les tubes de la même époque et du même pays que les visibles ; s'attendre à un rappel faible |
| Tubes d'un genre grand public | 11 % | Un titre par artiste, tous très fréquents, même époque | Les autres tubes du genre **dans la même fenêtre de trois ans** |
| Ambiance, moment, saison | 8 % | Titre = chill, amour, dormir, Noël | Le vote des playlists de même titre, puis les voisins |
| Religieux | 7 % | Artistes de louange, une seule langue | Même confession, même langue ; suites d'albums fréquentes |
| Époque | 7 % | Titre avec une décennie, albums de compilations | Tubes de la décennie ; ne garder qu'une version par chanson |
| Albums ou discographies | 5 % | 3 visibles ou plus du même album, dans l'ordre | **Finir chaque album commencé**, puis les autres albums de l'artiste |
| Activité | 4 % | Titre = sport, course, route, gym | Vote des playlists de même titre **dans la langue des visibles** |
| Fête, événement | 4 % | Titre = anniversaire, mariage, nouvel an | Les classiques de fête du pays, toutes époques |
| Copie d'une liste toute faite | 3 % | Un titre par artiste, album de compilation commun, titre = nom de radio ou de compilation | Le reste de la compilation ou de la playlist jumelle |
| Un seul artiste, une série | 3 % | 80 % des visibles du même artiste | Le catalogue de l'artiste, les plus fréquents d'abord |
| Enfants, famille | 2 % | Disney, comptines, génériques | Même répertoire, même langue |
| Autres (musiques de film, artistes fabriqués) | 3 % | Compositeurs de film ; noms inconnus partout ailleurs | Mêmes compositeurs ; pour les fabriqués, le même album |

## 6. Les erreurs qu'un humain ne ferait pas, classées par fréquence
| Rang | Erreur | Fréquence mesurée sur V (50 premiers de `voisins`) | Ce que ça coûte |
|---|---|---|---|
| 1 | Époque éloignée de celle des visibles | 76 601 propositions (13,7 % de celles dont la date est connue) | Justes à 13,1 %, contre 18,6 % pour celles de la même époque |
| 2 | Tube mondial dans une playlist de niche | 26 195 propositions, soit 9,3 % des places dans les 5 617 playlists de niche (45 % des playlists qui ont des morceaux visibles) ; la vérité ne contient que 3,6 % de tubes | Justes à 8,4 %, contre 15,6 % pour les autres propositions des mêmes playlists |
| 3 | Deuxième version d'une chanson déjà proposée, ou autre version d'un morceau visible | 19 891 et 9 615 propositions (3,2 % et 1,5 % des places) | Justes à 11,8 % et 8,8 % |
| 4 | Album commencé non terminé | 3 484 playlists (28 %) ont 3 visibles ou plus d'un même album ; 45 % des 16 929 cachés de ces albums manquent | Ces candidats sont justes à 34,9 % : les meilleurs du lot, et on n'en propose pas assez |
| 5 | Artiste dominant oublié | 6 603 cas où un artiste pèse 3 visibles et 20 % des visibles ; dans 740 (11 %), aucune proposition de lui | 4 415 cachés perdus (0,5 % de tous les cachés) |
| 6 | Titre non lu | 5 playlists sur 10 à l'œil ; non compté sur V | `voisins` retrouve 6 % des morceaux sur mes 10 playlists à titre seul |
| 7 | Tri alphabétique ignoré | 27 playlists sur 8 430 (0,3 %) sont triées de bout en bout | Dans ces playlists : 31,0 % de justes pour un candidat placé après le dernier visible dans l'alphabet, 16,4 % avant |
| 8 | Mauvaise langue (avec morceaux visibles) | 0,3 % des propositions | Rien à gagner |

Ordre de grandeur : remplacer toutes les propositions fautives des lignes 1 à 3 par des propositions « moyennes » rapporterait environ 4 200, 1 900 et 1 500 bonnes réponses sur 109 733, soit 4 %, 2 % et 1 %. Ce sont des plafonds, pas des gains mesurés.

## 7. Les cinq variables à coder
Toutes se calculent à partir de la partie visible et de ce que les générateurs ont le droit de lire (`charger_generateurs()`), donc sans fuite. `fréq(m)` = nombre de playlists qui contiennent le morceau `m`.
1. **Écart d'époque.** `|récence(candidat) − médiane des récence(visibles)|`, avec `s.recence["recence_validation"]` (puis `recence_test` pour le dépôt) ; vide si la date manque ou s'il y a moins de 3 visibles datés. Mesuré : 18,6 % de justes sous 0,15 ; 15,5 % entre 0,15 et 0,4 ; 13,1 % au-delà.
2. **Écart de notoriété.** `log10(1 + fréq(candidat)) − médiane des log10(1 + fréq(visible))`, et le drapeau `tube_en_niche = 1 si fréq(candidat) ≥ 2 000 et médiane des fréq(visibles) < 100`. Mesuré : 8,4 % contre 15,6 %.
3. **Album commencé.** `nb de visibles du même album que le candidat ÷ nb de morceaux de cet album` (table `s.morceaux`), et `album_commencé = 1 si ce nombre de visibles ≥ 3`. Mesuré : 34,9 % de justes. La source `album` existe déjà : le reclasseur doit pouvoir la faire monter.
4. **Part due à l'artiste.** `50 × (visibles de l'artiste ÷ visibles) − rang du candidat parmi les candidats du même artiste`. Positif tant que l'artiste n'a pas reçu sa part des 50 places, négatif quand il est déjà trop servi : la même variable soigne Bush (11 visibles, 0 proposé) et Thiagão (28 proposés pour 4 cachés). Si un artiste a 3 visibles, 20 % des visibles et aucun candidat, y ajouter ses 30 morceaux les plus fréquents (source `artiste`).
5. **Accord avec le titre.** `nb de mots du titre de la playlist (4 lettres ou plus) présents dans le titre du morceau ou de l'album du candidat`, et `mot_de_version = +1` si le titre de la playlist contient un mot de version (remix, techno, live, acoustic, acústico, cover, instrumental, slowed, sped up, piano, karaoke) que le titre du morceau contient aussi, `−1` si la playlist le demande et que le morceau ne l'a pas, `0` sinon. Non mesurée : à valider sur V avant fusion.

Deux petits ajouts presque gratuits : `déjà_proposé = 1` si une version de la même chanson (`s.oeuvres`) est visible ou mieux classée (8,8 % et 11,8 % de justes) ; `après_dans_l_alphabet = 1` si les 10 visibles sont triés par titre et que le titre du candidat vient après le dernier (31,0 % contre 16,4 %, sur 27 playlists seulement).

## Limites
- Les parts par type viennent de 150 playlists classées à l'œil : à cinq points près, pas mieux. Une playlist a souvent deux natures (« course à pied » qui est en fait un fourre-tout) ; j'ai gardé la dominante.
- Le § 3 porte sur 60 playlists, le relevé à l'œil du § 4 sur 30 : les pourcentages par scénario reposent sur 10 playlists chacun.
- Mes paris comptent 7 à 50 artistes par playlist et sont comparés aux artistes des 50 morceaux de `voisins` : comparaison indicative. Je n'ai pas parié de morceaux, donc aucun score officiel « humain ».
- L'étiquette de langue (§ 4) vient des mots des titres : 5 744 artistes étiquetés sur 112 139, elle ne couvre que 3 129 playlists.
- La « récence » est celle du socle (`banc.signaux`), une estimation et non une date de sortie.
- Aucune des cinq variables n'a été passée dans le reclasseur : les justesses ci-dessus classent les idées, elles ne promettent pas un score.
- Le script de comptage (`p3_erreurs.py`) a atteint 1,8 Go de mémoire pendant 27 secondes, au-dessus de la consigne de 1,5 Go (7 Go étaient libres à ce moment-là).

## Rejouer
Scripts et sorties brutes dans `C:\Users\Adem\AppData\Local\Temp\claude\d030aea2cca265ad\63240507-8ff2-41e0-ae12-b31b223b758e\scratchpad\h2` (dossier temporaire, effacé au redémarrage) : `p1_tirer.py` (les 150 playlists, `p1_lot1.txt` à `p1_lot6.txt`, notes dans `notes_p1.txt`), `p2_visibles.py`, `p2_paris.py` (mes paris), `p2_verite.py` (`p2_verite.txt`), `p3_erreurs.py` (`p3_erreurs.txt`). Lancement : `track2\.venv\Scripts\python.exe -X utf8 <script>` depuis `E:\Hack Deezer\track2`.

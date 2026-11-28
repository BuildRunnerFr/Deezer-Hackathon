# S1 · La carte des points : où l'on peut vraiment en prendre

28 nov. 2026, nuit. Décision débloquée : sur quels groupes de playlists mettre les forces de la nuit, chiffré en points du score total. Validation V (14 000 playlists, exactement deux fois les proportions du test), nos 50 = `arbitre-d12` (0,2009), union des 14 sources à 300 candidats (tri parfait 0,5409). Lecture seule ; scripts et sorties dans `data\_scratch\s1\`.
Mots : **couverture** = part des cachés présents dans l'union de nos candidats ; **rétention** = part de ces présents que nos 50 gardent ; **plafond** = score d'un tri parfait de l'union ; **points en jeu** = gain du score total si ce seul groupe passait au plafond ; **hors candidats** = gain en plus si une nouvelle source apportait les cachés qui existent dans d'autres playlists ; **introuvable** = caché présent dans aucune autre playlist (absent du catalogue sur le test) ; **AUC** = chance de classer une playlist du groupe devant une autre avec les seuls descripteurs connus avant de répondre (0,5 = hasard) ; **groupe** = k-moyennes (on regroupe les playlists qui se ressemblent) sur 32 mesures : contenu de la suite, comportement de nos sources et descripteurs connus d'avance.

## Réponse courte
- **Pas de filon caché.** Les 0,340 points du tri se répartissent à peu près au prorata de la taille : les 8 plus gros groupes « grand public » (49 % du test) en portent 0,202, à densité égale (0,39 à 0,45 point par 100 % du test). Les groupes de niche en portent moins par playlist (0,08 à 0,28).
- **Rien n'est récupérable avec ce qu'on a [vérifié].** Groupe par groupe, le meilleur de nos 43 autres modèles (choisi sur les playlists paires, noté sur les impaires) prend au mieux +0,0004. Un reclasseur qui connaît le groupe : +0,0000 (groupe prédit), +0,0001 (vrai groupe). Un plafond par artiste dans nos 50 : −0,0006. Nos modèles font la même chose partout.
- **On reconnaît le genre de playlist, pas l'échec.** Les 28 groupes se reconnaissent avant de répondre (AUC 0,80 à 1,00), mais les cases « mal classé » de la grille non (0,67 à 0,75).
- **Où mettre la nuit [supposé].** (1) Le tri des groupes 1 à 8 : les cachés sont là, aux rangs 51 à 200, et seul un signal neuf les sépare des faux positifs populaires (RC1). (2) Une source neuve pour les groupes où les points sont hors de nos candidats : éclectiques (+0,034), titre vague (+0,030), électro de niche (+0,022), époques mêlées (+0,018 et +0,021 ; on y répond 11 ans trop vieux ou 8 ans trop récent).
- **À ne pas poursuivre.** Les introuvables valent 0,039 de plus mais sont hors d'atteinte sur le test. Les modèles `b8` et `s7` en « retrouvaient » en V (77 % de justes sur les albums obscurs) en proposant des morceaux qui n'existent qu'en validation : c'est un effet de la découpe (voir `etat/candidats.md`), exclu de toutes les mesures ici.

## Les 28 groupes, classés par points en jeu
| # | Groupe | Playlists (part du test) | Score → plafond | Points en jeu (tri) | Hors candidats | Récupérable mesuré | AUC |
|---|---|---|---|---|---|---|---|
| 1 | Longues playlists de tubes FR et US (plus de 100 morceaux à retrouver) | 1247 (9 %) | 0,131 → 0,505 | **+0,0347** | +0,0130 | +0,0000 | 0,96 |
| 2 | Tubes FR et internationaux vers 2016, suite courte | 1046 (7 %) | 0,283 → 0,728 | **+0,0334** | +0,0167 | +0,0001 | 0,92 |
| 3 | Reggaeton, salsa et cumbia hispanophones | 966 (7 %) | 0,228 → 0,657 | **+0,0296** | +0,0137 | +0,0000 | 0,98 |
| 4 | Rock et tubes des années 80-90 | 807 (6 %) | 0,224 → 0,656 | **+0,0249** | +0,0123 | +0,0000 | 0,96 |
| 5 | Sertanejo et funk brésiliens, longue suite | 726 (5 %) | 0,145 → 0,551 | **+0,0213** | +0,0118 | −0,0001 | 0,97 |
| 6 | Petites playlists éclectiques : un artiste différent à chaque morceau | 799 (6 %) | 0,054 → 0,402 | **+0,0198** | +0,0335 | −0,0001 | 0,91 |
| 7 | Sertanejo et pagode brésiliens, suite courte | 622 (4 %) | 0,357 → 0,796 | **+0,0196** | +0,0062 | −0,0000 | 0,97 |
| 8 | Rap US, k-pop et scènes anglophones pointues | 663 (5 %) | 0,161 → 0,559 | **+0,0190** | +0,0108 | +0,0001 | 0,94 |
| 9 | Électro de niche, lounge et relaxation peu écoutés | 849 (6 %) | 0,055 → 0,306 | **+0,0166** | +0,0224 | +0,0000 | 0,93 |
| 10 | Fidèles à un ou deux artistes (PNL, Bob Marley) qui continuent les mêmes | 526 (4 %) | 0,269 → 0,709 | **+0,0166** | +0,0068 | +0,0002 | 0,89 |
| 11 | Époques mêlées (mariages, chanson française) : nous répondons trop vieux | 660 (5 %) | 0,076 → 0,375 | **+0,0147** | +0,0183 | −0,0000 | 0,95 |
| 12 | Classiques de toutes les époques : nous répondons trop récent | 646 (5 %) | 0,057 → 0,317 | **+0,0127** | +0,0206 | +0,0000 | 0,83 |
| 13 | Un titre vague (« chill », « course », « mix ») et au plus un morceau | 712 (5 %) | 0,036 → 0,220 | **+0,0100** | +0,0297 | +0,0000 | 0,98 |
| 14 | Un seul artiste de bout en bout | 466 (3 %) | 0,537 → 0,832 | **+0,0099** | +0,0022 | +0,0001 | 0,96 |
| 15 | Schlager et rap allemands | 336 (2 %) | 0,202 → 0,581 | **+0,0091** | +0,0061 | +0,0000 | 0,99 |
| 16 | Gospel et louange brésiliens et hispaniques | 257 (2 %) | 0,209 → 0,604 | **+0,0073** | +0,0045 | +0,0000 | 1,00 |
| 17 | Tubes internationaux des années 2010, presque tout trouvé | 416 (3 %) | 0,690 → 0,898 | **+0,0062** | +0,0021 | +0,0000 | 0,90 |
| 18 | Blocs d'un artiste ou d'un album, mais pas ceux du début | 298 (2 %) | 0,045 → 0,307 | **+0,0056** | +0,0127 | −0,0003 | 0,89 |
| 19 | Albums recopiés en entier, longue suite (Metallica, IAM) | 269 (2 %) | 0,188 → 0,465 | **+0,0053** | +0,0055 | −0,0000 | 0,99 |
| 20 | Titres précis (Junior Eurovision, occitan, G-funk) que seule la source titre comprend | 136 (1 %) | 0,147 → 0,588 | **+0,0043** | +0,0026 | +0,0004 | 0,82 |
| 21 | Petites niches (jazz, reggae, zen) à moitié introuvables | 389 (3 %) | 0,196 → 0,342 | **+0,0040** | +0,0149 | +0,0000 | 0,80 |
| 22 | Été, Halloween, nouvel an : fêtes et saisons en France | 147 (1 %) | 0,176 → 0,542 | **+0,0039** | +0,0029 | −0,0000 | 1,00 |
| 23 | Morceaux introuvables : la suite n'existe dans aucune autre playlist | 351 (3 %) | 0,030 → 0,159 | **+0,0035** | +0,0072 | +0,0000 | 0,93 |
| 24 | Films, Disney et comptines, mal classés | 107 (1 %) | 0,138 → 0,452 | **+0,0024** | +0,0026 | −0,0000 | 1,00 |
| 25 | Albums recopiés, suite courte : on continue l'album | 209 (1 %) | 0,730 → 0,876 | **+0,0021** | +0,0011 | −0,0001 | 0,98 |
| 26 | Bandes originales d'un compositeur (Joe Hisaishi, John Williams) | 74 (1 %) | 0,502 → 0,819 | **+0,0017** | +0,0006 | −0,0000 | 1,00 |
| 27 | Noël | 72 (1 %) | 0,273 → 0,552 | **+0,0014** | +0,0012 | −0,0000 | 1,00 |
| 28 | Albums obscurs : ce qui existe, on le trouve ; le reste n'existe nulle part | 204 (1 %) | 0,225 → 0,301 | **+0,0012** | +0,0021 | −0,0000 | 0,97 |

Total : tri 0,341 (la somme des groupes pris un à un retombe sur l'écart de 0,340), hors candidats 0,284, introuvables 0,039.

## En second plan : la grille couverture × rétention
| Case (seuils) | Playlists | Score → plafond | Points en jeu | Récupérable | AUC |
|---|---|---|---|---|---|
| À moitié couvert, mal classé (couverture 0,15-0,5, rétention < 0,3) | 4358 (31 %) | 0,074 → 0,423 | +0,1113 | +0,0004 | 0,75 |
| Bien couvert, mal classé (couverture ≥ 0,5, rétention < 0,3) | 2522 (18 %) | 0,172 → 0,683 | +0,0916 | +0,0003 | 0,67 |
| Moyen (le reste) | 3499 (25 %) | 0,264 → 0,627 | +0,0908 | +0,0000 | 0,68 |
| Déjà bon (couverture ≥ 0,3, rétention ≥ 0,5) | 1933 (14 %) | 0,542 → 0,779 | +0,0325 | +0,0000 | 0,86 |
| Rien dans les candidats (couverture < 0,15) | 1688 (12 %) | 0,023 → 0,115 | +0,0134 | +0,0000 | 0,85 |

## Reconnaître un groupe avant de répondre : 5 règles simples
Apprises sur les playlists paires, notées sur les impaires. « Place dans le fichier » : le test est trié par nombre d'albums distincts, la fin du fichier rassemble les playlists longues et variées.
1. Marché hispanophone (et nos 50 pas confidentiels) → groupe 3 (latino) : 63 % des playlists désignées en sont, 95 % du groupe est repéré.
2. Marché brésilien et seconde moitié du fichier → groupe 5 (sertanejo, longue suite) : 52 %, 67 % repérés.
3. Dernier quart du fichier et visibles connus (popularité médiane ≥ 146 playlists) → groupe 1 (longues playlists de tubes) : 42 % au lieu de 9 %, 63 % repérés.
4. Titre seul, hors des 10 % premiers du fichier → groupe 13 (titre vague) : 50 %, 88 % repérés.
5. Titre de type religieux, hors des 5 % premiers du fichier → groupe 16 (gospel) : 90 %, 98 % repérés.

## Les 3 groupes qui ont le plus de points : 10 exemples chacun (détail dans la page)
- **1. Longues playlists de tubes** (trouvés / cachés ; artistes de la suite ; les nôtres) : « banho » 2/70, Coldplay, Alok / Anitta ×5 ; « pop » 10/56, MIKA, -M- / Martin Solveig ×3 ; « chill » 5/84, Mariah Carey, Maroon 5 / Dua Lipa ×4 ; « 80’s » 6/123, Change, Evelyn King / Toto ×3 ; sans titre 13/120, David Guetta, Timbaland / Guetta ×10 ; « good vibes » 29/131, Justin Bieber / Calvin Harris ×6 ; sans titre 16/196, PLK, Aya Nakamura / Guetta ×4 ; « academua » 33/158, Calvin Harris, Meduza / Calvin Harris ×3 ; sans titre 9/177, Dutch Melrose, Ari Abdul / Billie Eilish ×3 ; « calme » 11/168, Noel Gallagher, Nick Cave / Ed Sheeran ×4. **Avis** : la playlist dérive (EDM 2010 qui finit en rap FR 2020, « 80’s » qui veut de la disco pointue) et nos 50 restent sur les tubes du début. Piste non mesurée : pour une playlist qu'on sait longue (règle 3), moins de poids à la popularité et des places réparties entre époques ou scènes.
- **2. Tubes vers 2016, suite courte** : « músicas de animes » 5/14 ; « 2014 » 9/24 ; « reggae » 5/26, Capleton / Dennis Brown ×4 ; « playlist fun » 15/45 ; « chillax » 11/38, Ninho, Damso / Josman ×9 ; « cardio » 4/34 ; « eletrônica » 12/49, Calvin Harris / Alok ×13 ; sans titre 8/50 ; « rap us » 16/71, Eminem, 2Pac / Rae Sremmurd ; « fonk » 20/96. **Avis** : bonne scène, souvent bons artistes, mauvais titres, et l'artiste du début surchargé. C'est le blocage de RC1 à l'état pur ; aucun essai de cette nuit ne le desserre.
- **3. Latino** : sans titre 3/19, suite vallenato variée / Diomedes Diaz ×32 ; « reggae » 13/51, Los Cafres / Los Pericos ×21 ; « rkt » 4/26 / Natanael Cano ×17 ; « trap » 13/42 ; sans titre 11/49, TINI, J Balvin / Maluma ; « hora loca » 18/52 ; sans titre 11/90, Marc Anthony / Celia Cruz ×10 ; « rock en español » 8/91, Calamaro, Fito Páez / Soda Stereo ; « top españa » 33/74 ; « rock en español » 15/156, Maná, Libido / Enanitos Verdes. **Avis** : nos 50 empilent l'artiste du début quand la suite passe à ses voisins de scène. Un plafond aveugle coûte (−0,00005 sur ce groupe) : il faut savoir QUEL voisin vient ensuite (« artistes suivants », rapport A1).

## Pièges et limites
- Les groupes sont formés en partie avec la réponse (couverture, suite) : ce sont des diagnostics. L'AUC dit seulement qu'on les reconnaît d'avance.
- « Récupérable » ne mesure que ce que nos modèles existants savent faire ; une source neuve n'y figure pas. V sert aux réglages de d12 ; V2 n'a pas été regardé.
- Mémoire : pic 713 Mo, un processus à la fois.

## Fichiers et rejouer
- Par playlist (pour les autres agents) : `data\_scratch\s1\segments_V.parquet` (playlist_idx, segment = nom du groupe, groupe, grille, couverture, rétention, score, plafond, descripteurs, comportement, poids_test).
- Page : `data\_radio\carte-des-points.html` (nuage cliquable, tableaux, 30 exemples) ; chiffres : `resultats_final.json`, `exemples.json`.
- Depuis `track2`, dans l'ordre : `s1_mesures.py`, `s1_comportement.py`, `s1_groupes.py 28`, `s1_final.py`, `s1_empile_groupe.py predit` puis `vrai`, `s1_plafond_artiste.py`, `s1_final.py` une seconde fois (il reprend ces essais), `s1_page.py`.

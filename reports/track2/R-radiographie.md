# R · Radiographie des données du track 2

Session « Socle et radiographie », 28 nov. 2026. **Chiffres mesurés seulement, aucun modèle entraîné.** Chaque chiffre porte entre parenthèses le bloc qui le produit : `(A04)` se rejoue par `uv run python -X utf8 scripts/radiographie.py A04` depuis `track2/` (le bloc imprime son code, donc la requête, puis le résultat). Autres scripts cités : `controle.py`, `regle.py`, `fidelite.py`, `cle_de_tri.py`, `point_zero.py` (même dossier). Sorties brutes : `data/_radio/`. Contrôle des fichiers : `R-controle-des-donnees.md`. Mode d'emploi du socle : `R-socle-mode-d-emploi.md`.

## Anatomie des morceaux cachés : par où les retrouve-t-on ? (anatomie)
Protocole : 5 000 playlists d'entraînement d'au moins 26 morceaux, coupées selon trois scénarios ; chaque morceau caché va dans la **première** case qui s'applique. La playlist elle-même est retirée de tous les comptes. Seuil de la case 3 : l'artiste du caché est parmi les 20 artistes les plus souvent réunis (cosinus sur les playlists, au moins 3 playlists communes) avec l'un des artistes visibles. Cachés par playlist dans cet échantillon : médiane 57 (10 visibles), 66 (1 visible), 42 (25 au hasard).

| Première case qui s'applique (part des morceaux cachés / moyenne par playlist) | 10 premiers | 1 premier | 25 au hasard |
|---|---|---|---|
| 1. Même album qu'un visible | 3,9 % / 5,4 % | 1,9 % / 2,6 % | 18,5 % / 22,4 % |
| 2. Même artiste qu'un visible | 9,8 % / 10,9 % | 4,7 % / 5,5 % | 20,9 % / 22,1 % |
| 3. Artiste souvent réuni avec un artiste visible | 32,2 % / 33,0 % | 18,7 % / 19,5 % | 32,5 % / 30,5 % |
| 4. Dans les 100 playlists les plus proches (IDF) | 21,8 % / 21,4 % | 25,7 % / 25,9 % | 13,0 % / 12,0 % |
| 5. Top 200 des playlists de même titre exact | 0,6 % / 0,5 % | 2,2 % / 2,3 % | 0,1 % / 0,1 % |
| 6. Top 1 000 du corpus | 0,6 % / 0,5 % | 1,1 % / 1,0 % | 0,2 % / 0,1 % |
| 7. Vu dans moins de 5 autres playlists | 9,6 % / 9,1 % | 11,9 % / 11,6 % | 4,9 % / 4,4 % |
| 8. Reste | 21,5 % / 19,2 % | 33,8 % / 31,7 % | 9,9 % / 8,3 % |

Rappel plafond de chaque case prise seule (cases non exclusives) : part des cachés couverts, et nombre médian de candidats par playlist.

| Case prise seule | 10 premiers | 1 premier | 25 au hasard |
|---|---|---|---|
| 1. Albums des visibles | 3,9 % avec 78 candidats | 1,9 % avec 11 | 18,5 % avec 215 |
| 2. Artistes des visibles | 13,2 % avec 2 170 | 6,3 % avec 264 | 37,5 % avec 6 338 |
| 3. Artistes souvent réunis (tous leurs morceaux) | 32,5 % avec 24 952 | 18,8 % avec 6 815 | 33,7 % avec 55 653 |
| 4. Morceaux des 100 playlists les plus proches | **56,6 % avec 6 392** | 43,2 % avec 5 664 | **68,8 % avec 6 655** |
| 5. Top 200 du même titre exact | **14,4 % avec 200** | **15,2 % avec 200** | 14,7 % avec 200 |
| 6. Top 1 000 du corpus | 7,9 % avec 1 000 | 8,0 % avec 1 000 | 8,1 % avec 1 000 |
| Union des six | 68,8 % avec 35 389 | 54,3 % avec 13 867 | 85,2 % avec 70 558 |

- **Rendement par candidat** (scénario principal) : même titre 0,072 % de cachés couverts par candidat, même album 0,050 %, playlists proches 0,009 %, top 1 000 0,008 %, même artiste 0,006 %, artistes réunis 0,001 %. Les playlists proches sont la seule source large ; le titre et l'album sont les sources fines ; « tous les morceaux des artistes réunis » ne vaut rien tel quel.
- **Hors d'atteinte par ces six voies** : 31,1 % des cachés avec 10 visibles (9,6 % de morceaux rares + 21,5 % de reste), 45,7 % avec un seul visible, 14,8 % avec 25 au hasard.
- **Artiste déjà visible** : 6,3 % des cachés avec 1 premier morceau visible, 10,3 % avec 5, 13,2 % avec 10, 19,0 % avec 25 premiers, mais **37,5 % avec 25 au hasard** (les graines sont alors éparpillées dans toute la playlist).
- **Titres du test** : 68,9 % des playlists titrées ont au moins 20 playlists d'entraînement de même titre exact (96,1 % au moins une, 85,6 % au moins 5, 49,5 % au moins 100).

## 0. Version simple
On a un million de playlists propres, un catalogue énorme dont la moitié des morceaux n'apparaît qu'une fois, et un fichier de test qui ressemble au train coupé pareil. Deux découvertes changent le plan : **le fichier de test est trié par nombre d'albums distincts de la playlist**, donc le numéro de ligne dit à quel genre de playlist on a affaire et combien de morceaux sont cachés ; et **un même titre existe sous plusieurs identifiants** dans les trois quarts des occurrences.

## 1. Tailles et propreté
| Quoi | Mesure | Bloc |
|---|---|---|
| Playlists d'entraînement | 1 000 000 lues en 7 fichiers `playlists_train-part-000N.parquet`, 999 999 gardées (1 liste vide) | controle, A01 |
| Identifiants de playlist | 0 vide, 0 doublon, tous de 36 caractères (la « vieille version à doublons » n'est pas celle-ci) | controle |
| Occurrences (morceau dans une playlist) | 66 935 312, soit 66,9 par playlist ; aucun morceau répété dans une playlist | controle, A01 |
| Morceaux distincts du train | 8 306 919 ; 8 315 750 connus en tout (test, contrôles, métadonnées) | A01, B01 |
| Métadonnées | 8 249 131 lignes en 6 fichiers, identifiants uniques ; 0,80 % des morceaux du train sans métadonnées (0,11 % des occurrences) | controle, B01 |
| Test | 7 000 playlists, 3 colonnes (`playlist_id`, `title`, `tracks`) : **pas de `nb_tracks`** ; effectifs 702 / 682 / 710 / 722 / 3 500 / 684 | radio_test |
| Test contre train | 0 `playlist_id` du test dans le train ; 0 graine répétée dans une playlist de test | controle, radio_test |
| Arborescence | noms réels `*-part-0001.parquet` (pas `-000000000000`) ; `donnees.py` adapté | controle |

Filtre des organisateurs lisible dans les bornes : `nb_tracks` de 5 à 250, au moins 3 artistes et 2 albums distincts, au moins 1 favori (controle). `nb_tracks` égale la longueur de la liste dans 99,80 % des cas ; 14 listes dépassent 250 morceaux, 2 en ont moins de 5 (A02).

## 2. Longueur des playlists (A02)
- Déciles de 0 à 100 % : 1, 14, 21, 29, 40, 51, 63, 81, 106, 150, 359. Médiane 51, moyenne 66,9.
- Au moins 11 morceaux : 93,82 % ; au moins 20 : 81,66 % ; au moins 26 : 74,20 % ; au moins 35 : 64,70 % ; au moins 60 : 42,69 % ; au moins 110 : 19,02 %.
- Favoris : médiane 1, 9ᵉ décile 4, 99ᵉ centile 54, maximum 920 722 ; corrélation avec la longueur 0,06 (A03). L'ordre des lignes du train ne porte rien : longueur médiane 50 ou 51 dans chaque dixième et chaque fichier (A11).

## 3. Fréquence des morceaux (A04)
- 50 % des occurrences tiennent dans 84 513 morceaux (1,02 % du catalogue), 80 % dans 979 681, 95 % dans 4 960 154.
- Les 10 000 morceaux les plus fréquents couvrent 25,2 % des occurrences, les 100 000 : 52,1 %, les 500 000 : 72,2 %, le million : 80,2 %.
- **55,59 % des morceaux ne sont que dans une seule playlist** (6,90 % des occurrences) ; 84,56 % dans 5 ou moins (17,08 % des occurrences). Morceau le plus fréquent : 21 154 playlists (« Shape of You »).
- Dans une playlist, le début est plus courant que la suite : fréquence médiane 190 en position 1, 144 en positions 6 à 10, 104 en positions 41 à 60 (A13).

## 4. Le test ressemble-t-il au train ?
- **Graines absentes du train** : 5,74 % des 63 552 graines (7,20 % des 50 675 graines distinctes, soit 3 651) ; 14,89 % vues moins de 5 fois. Par scénario : 5,2 % à 6,7 %. 72 playlists n'ont que des graines inconnues (A05). Dans le train, 5,4 % à 6,8 % des 10 premiers morceaux n'existent nulle part ailleurs : même ordre de grandeur (A12).
- **Jumeaux** : 3,06 % des playlists « titre + 10 » (107 sur 3 500) et 2,77 % des « 10 morceaux » commencent exactement comme une playlist du train ; à l'intérieur du train le taux est de 2,90 %. Avec 5 graines : 3,9 % à 4,2 % (A07). Recopier la suite du jumeau donne, sur ces paires du train, Recall@50 0,552 et NDCG@50 0,770 (A17).
- 994 974 ensembles de morceaux distincts pour 999 999 playlists : 0,5 % de copies conformes (A10).
- **Un classifieur ne distingue pas la validation du test** à partir de la partie visible (fréquences, popularité, artistes et albums des graines, titre) : AUC de 0,43 à 0,54 selon le scénario, c'est-à-dire le hasard, et cela quelle que soit la règle de longueur essayée. La partie visible ne trahit pas la longueur (un classifieur de tranche de longueur fait 11,8 % de bonnes réponses contre 11,2 % au hasard) : ce contrôle ne départage donc pas les règles (fidelite).
- Les « 25 au hasard » sont livrés **dans l'ordre de la playlist** : deux graines voisines ont le même artiste dans 21,3 % des cas dans le test, 21,5 % dans le train trié, 8,3 % dans le train mélangé (fidelite).

## 5. Le fichier de test est trié : la clé cachée (regle, cle_de_tri)
- Du début à la fin du fichier, le nombre maximal d'albums distincts parmi les graines monte par paliers sans redescendre : 2 (lignes 0 à 24), 3, 5, 5, 7, 10, 11, 11, 14, 14, 15, 16… jusqu'au plafond de 25. Le même relevé sur les artistes est en désordre (10, 10, 13, 12, 24, 15). **La clé de tri est le nombre d'albums distincts de la playlist entière** (`nb_distinct_albums`, colonne présente dans le train, absente du test) (regle §1).
- Ce que la place dans le fichier révèle, mesuré sur notre validation V triée de la même façon : corrélation de rangs 0,83 avec la longueur, 0,82 avec le nombre de morceaux cachés, 0,90 avec le nombre d'artistes (cle_de_tri).

| Place dans le fichier | Albums de la playlist | Cachés (médiane) | Plus de 50 cachés | Cachés déjà dans un album fourni (10 graines) |
|---|---|---|---|---|
| 0 à 2 % | 2 à 6 | 30 à 35 | 24 à 34 % | 44,8 % |
| 2 à 10 % | 6 à 17 | 22 à 29 | 17 à 30 % | 17 à 29 % |
| 10 à 20 % | 17 à 24 | 21 | 10 % | 9,1 % |
| 20 à 60 % | 24 à 58 | 30 à 48 | 15 à 42 % | 4,7 % (lignes 20 à 50 %) |
| 60 à 80 % | 58 à 94 | 77 | 96 % | 2,0 % (lignes 50 à 100 %) |
| 80 à 100 % | 94 à 244 | 147 | 100 % | 2,0 % |

- Les cinq scénarios à 10 graines au plus sont répartis à plat le long du fichier (10,8 %, 9,4 %, 11,3 %, 10,0 %, 10,6 % de leurs playlists dans le premier dixième) ; « 25 au hasard » n'y a que 5,3 % des siennes. Ces cinq scénarios tirent donc dans le même vivier, et le sixième dans un vivier de playlists plus longues (regle §2).

## 6. Titres (A09, controle)
- Train : aucun titre manquant, tous en minuscules, 100 242 titres distincts, 12,24 % avec un caractère non ASCII, longueur médiane 8 caractères. 41,5 % des titres ne sont portés que par une playlist (4,16 % des playlists).
- Titres « génériques » : les 30 plus fréquents couvrent 12,54 % des playlists, les 200 : 29,21 %, les 1 000 : 47,17 %. 48,9 % des playlists ont un titre porté par 100 playlists ou plus.
- Top 30 : rock 11 991, rap 11 040, funk 7 475, reggae 6 261, chill 6 212, gospel 5 816, sertanejo 5 516, soirée 5 050, electro 4 645, pop 4 622, salsa, dance, divers, classique, jazz, sport, hip hop, pagode, country, banda, mpb, house, reggaeton, latino, mix, nouvelle playlist 2 392, party, ambiance, trap, love. Trois marchés visibles : France, Brésil, monde hispanique.
- Test : 5 568 playlists titrées, 3 474 titres distincts, tous en minuscules ; **96,08 % des titres du test existent à l'identique dans le train** (93,72 % des titres distincts) ; 77,6 % sont portés par 10 playlists du train ou plus, 49,5 % par 100 ou plus. Même loi que le train : 29,5 % dans le top 200, médiane de 93 playlists au même titre contre 83 pour un tirage du train.

## 7. Artistes, albums, versions
- 774 352 artistes, 3 093 014 albums (B01).
- Graines d'un seul artiste : 15,5 % des « 5 morceaux », 6,2 % à 7,6 % des scénarios à 10 graines, 0 % des « 25 au hasard » ; d'un seul album : 8,2 %, 3,9 %, 0,15 %. Le train coupé pareil donne 13,9 %, 7,3 %, 0,2 % et 6,7 %, 4,0 %, 0,05 % (B04). Aucune playlist entière n'est mono-artiste ou mono-album (minimum 3 et 2).
- Avec 10 graines, 13,17 % des morceaux cachés sont d'un artiste déjà fourni, 3,97 % d'un album déjà fourni ; avec une graine, 6,40 % sont du même artiste. Un morceau a le même artiste que le précédent dans 30 % des cas, le même album dans 17 %, à toutes les positions (B05).
- **Versions multiples** (même `song_title` + `artist_name` en minuscules, `song_id` différents) : 1 103 509 œuvres en plusieurs versions, soit 43,23 % des morceaux et **76,13 % des occurrences** ; 23,46 % des occurrences portent sur une version qui n'est pas la plus fréquente de son œuvre. Exemples : « Wonderwall » 67 versions, la première ne pèse que 3 933 occurrences sur 20 110 ; « I Gotta Feeling » 201 versions (B03).

## 8. Embeddings et popularité
- `collaborative_embedding` : dimension 128, entiers de −127 à 127, vecteurs de norme 1 une fois multipliés par l'échelle (B01). « Pas d'embedding » est une liste vide avec une échelle nulle, pas un NULL (controle).
- **41,04 % des morceaux du train n'ont pas d'embedding collaboratif** : 11,70 % des occurrences, 11,42 % des graines du test. Parmi les 3 651 graines du test absentes du train, 44,18 % seulement en ont un. Parmi les morceaux vus une seule fois : 43,1 % (B01).
- Il est très informatif : cosinus moyen 0,771 entre deux morceaux d'une même playlist contre 0,147 entre playlists différentes ; la même playlist l'emporte dans 95,56 % des paires (B06). Rien ne dit s'il a été appris sur nos playlists de validation : à surveiller par l'écart entre score local et score public.
- `popularity_rank` : de 1 à 1 000 000, jamais nul quand la métadonnée existe, 548 977 valeurs distinctes ; plus de 40 % des morceaux sont au rang 1. Corrélation de rangs avec la fréquence dans les playlists : 0,285 seulement. Les 50 morceaux au rang le plus haut sont des sorties récentes, aucune dans le top 50 du train et 2 dans le top 1 000 (B02). Ce rang mesure l'écoute du moment, pas la présence dans les playlists.
- Paroles : absentes pour 75,8 % des morceaux (6 256 056 sur 8 249 131) (controle).
- Audio : 18 fichiers, 8 249 131 lignes aux identifiants uniques, dimension 1 024 en int8, liste vide = absent (controle). Rangé à 14 h 50 : 6 962 509 morceaux ont un vecteur audio (654,7 s) ; utilité (cosinus dans une même playlist) à mesurer par le bloc B06.

## 9. Playlists de contrôle (A15)
- Test : 128 playlists à part (`playlists_test_input-controls-v1.parquet`), identifiant de 32 caractères sans tirets, pas de titre, une seule graine. Les 128 graines existent dans le train (fréquence médiane 4).
- **Le dossier d'entraînement contient aussi `playlists_train-controls-v1.parquet`** : 512 playlists de 3 morceaux, sans titre ni compteurs. Chaque graine de contrôle du test ouvre exactement 4 de ces playlists, avec 640 compagnons distincts. C'est une marque : un modèle nourri de ce fichier proposera les compagnons. Elles sont rangées à part (`s.controles`) et exclues de l'entraînement, des statistiques et de la découpe.

## 10. Règle de masquage retenue (regle, fidelite)
Méthode : appliquer une règle au train, trier par `nb_distinct_albums`, puis comparer au fichier de test (a) la place de chaque scénario le long du fichier, par vraisemblance, (b) le nombre d'albums distincts parmi les 10 graines par dixième de fichier, (c) le même sur les 25 graines au hasard.

| Règle | (a) écart de log-vraisemblance | (b) | (c) |
|---|---|---|---|
| **Retenue : au moins 20 morceaux pour les cinq scénarios, 35 pour « 25 au hasard »** | −3,6 | 0,130 | 0,303 |
| Naturelle (longueur > nombre de graines) | −28,9 | 0,155 | 0,854 |
| Ancienne règle du banc (35 pour tous) | −43,1 | 0,236 | 1,367 |
| Au moins 10 cachés (graines + 10) | −55,3 | 0,195 | 0,594 |
| Façon 2018 (bandes par scénario) | −3 870,8 | 0,948 | 4,065 |

- **La règle du notebook officiel (« graines + 1 », aucun seuil) est contredite par le test.** À la ligne r, la clé de tri vaut au moins le plus grand nombre d'albums vu parmi les graines des lignes 0 à r. Sous la règle du notebook, le train trié a une clé plus petite que cette borne à 11 rangs relatifs sur 13 (à 5 % du fichier : 8 albums contre au moins 11 observés ; à 10 % : 11 contre 14 ; à 20 % : 17 contre 19) : le test contient moins de playlists courtes que cette règle n'en produirait. Sous 18 / 31, 20 / 35 et au-delà : aucun rang contredit (regle_bornes). Le notebook dit d'ailleurs reproduire le mélange « approximately ».
- Grille fine (commun 14 à 25, hasard 28 à 45) : les couples de 18 à 22 et de 31 à 35 sont à égalité au bruit de simulation près ((c) de 0,21 pour 18 / 31, 20 / 33 et 20 / 35). **Les seuils sont connus à environ ±3 et ±4 près**, pas au morceau près.
- Appliquée telle quelle dans `masquage.REGLE_RETENUE`. Découpe figée (graine 20261128) : A 918 999 playlists, B 60 000, V 14 000, V2 7 000, aux proportions du test, lignes triées comme le test.
- **Morceaux cachés estimés pour le test** (mesurés sur V) : médiane 53 pour « titre + 10 » (déciles 16 et 154), 52 pour « 10 morceaux » et « 25 au hasard », 58 pour « 5 morceaux », 59 et 62 pour « titre seul » et « titre + 1 ». La moitié des playlists cachent plus de 50 morceaux : **le Recall@50 ne peut pas dépasser 0,761 en moyenne** (0,73 à 0,77 selon le scénario) (cle_de_tri).

## 11. Point zéro (point_zero, A16)
Les 50 morceaux les plus fréquents, comptés sur ce que les générateurs voient, notés sur V : **score 0,0114, NDCG@50 0,0154, Recall@50 0,0091** ; par scénario de 0,0109 (titre + 10) à 0,0130 (titre + 1). Les 50 morceaux au plus haut `popularity_rank` font 0,0004 : écart −0,0110, intervalle à 95 % [−0,0114 ; −0,0105] (exemple_comparaison). Journalisé dans `C:\Users\Adem\deezer-cache\journal\experiences.jsonl`. La « Référence » du classement (0,036) n'est donc pas la simple popularité.

## Ce que ça change pour le plan
1. Le numéro de ligne du test est une variable de premier ordre : il donne le nombre d'albums, donc la longueur (corrélation 0,83) et le nombre de cachés. `decoupe.rang_relatif` la fournit en validation.
2. En tête de fichier (2 % des lignes, 2 à 6 albums), 45 % des cachés sont dans un album déjà fourni : compléter par le reste de ces albums.
3. 76 % des occurrences portent sur des œuvres à plusieurs `song_id` : cumuler les cooccurrences par œuvre, puis choisir la version, est le plus gros gisement mesuré.
4. Un quart des playlists cachent moins de 30 morceaux, un quart plus de 97 (quartiles 30, 55, 97 sur V) : le plafond du Recall@50 est 0,76, et le gain d'un morceau trouvé dépend de la ligne.
5. Le catalogue est trop large pour une matrice dense : 100 000 morceaux ne couvrent que 52 % des occurrences, il en faut un million pour 80 %.
6. 5,7 % des graines du test sont inconnues du train et l'embedding collaboratif n'en rattrape que 44 % : il manque à 11,4 % des graines.
7. 3 % des playlists à 10 graines ont un jumeau exact dans le train ; recopier sa suite donne un Recall de 0,55 sur ces playlists.
8. 96 % des titres du test existent tels quels dans le train, sans aucune normalisation : une table « titre → morceaux » couvre presque tout « titre seul ».
9. Anatomie : les 100 playlists les plus proches couvrent 57 % des cachés (6 400 candidats), le top 200 du même titre 14 % (200 candidats), les albums visibles 4 % (78 candidats) ; 31 % des cachés échappent aux six voies. Avec 25 graines au hasard, album et artiste montent à 18,5 % et 37,5 %. `popularity_rank` seul ne vaut rien (0,0004 sur V).
10. La machine n'offrait que 0,8 à 4,3 Go de mémoire vive libre (relevés `psutil` entre 13 h 40 et 14 h 35, le reste étant pris par les sessions Claude, Chrome, Discord et Notion) : le socle complet a coûté 810 s et 3,4 Go de pic.

## Non vérifié
- La règle de longueur est déduite du tri du fichier, pas annoncée par les organisateurs ; la première soumission dira si le rapport NDCG / Recall local colle au public.
- Rien ne dit quelle partie du test sert au classement public ; si elle suit l'ordre du fichier, public et final ne pèsent pas les mêmes playlists.
- L'usage du numéro de ligne est permis par les fichiers fournis, mais un nouvel export mélangé l'effacerait : à signaler à un mentor si le résultat en dépend.

# A1 · Deviner les artistes qui viennent ensuite : 2,5 n'est pas atteint, et les trois nouveaux modèles n'ajoutent rien

Mesures du 28 nov. 2026 (19 h à 20 h 30). Décision débloquée : coder ou non un prédicteur d'artistes (et derrière lui la règle de « portefeuille » de R1, rentable à partir de 2,5 bons artistes sur 5).
**Aucun modèle ne dépasse 2,2 : aucune table `artistes_suivants_<decoupe>.parquet` n'a été écrite.** Le meilleur fait 1,85 sur 5 sur les playlists concentrées (1,84 dans R1), 1,42 sur toutes les playlists.

| Modèle | Trouvés parmi les 5 (sur 5) | Parmi les 10 | Écart avec votes_artistes (parmi les 5) | Playlists concentrées : parmi les 5 |
|---|---|---|---|---|
| votes_artistes (référence) | 1,300 [1,272 ; 1,326] | 1,861 | — | 1,664 |
| Classement arbitre, méthode R1 | 1,308 | 1,823 | +0,008 [−0,010 ; +0,025] | 1,826 |
| Visibles seuls (par nombre de morceaux) | 0,700 | 0,848 | −0,600 | 1,218 |
| 1. Transitions d'artistes (nouveaux seuls) | 0,688 | 1,030 | −0,204 [−0,223 ; −0,186] (*) | 0,781 (*) |
| 2. Cooccurrence d'artistes (nouveaux seuls) | 0,715 | 1,045 | −0,177 [−0,196 ; −0,158] (*) | 0,786 (*) |
| 3. Vecteurs PPMI + SVD (nouveaux seuls) | 0,545 | 0,819 | −0,347 [−0,368 ; −0,327] (*) | 0,526 (*) |
| 4a. Combinaison par rangs réciproques | 1,178 | 1,758 | −0,122 [−0,138 ; −0,106] | 1,483 |
| 4b. Combinaison, régression logistique | 1,306 | 1,847 | +0,006 [−0,009 ; +0,019] | 1,718 |
| 4c. Combinaison, petits arbres | 1,374 | 1,937 | +0,074 [+0,061 ; +0,086] | 1,807 |
| **4d. Petits arbres + classement arbitre** | **1,423** [1,396 ; 1,450] | **2,006** | **+0,123** [+0,109 ; +0,136] | **1,853** |
| Témoin : 4d sans les modèles 1 à 3 | 1,427 | 2,009 | +0,127 [+0,114 ; +0,140] | 1,850 |

Base : moitié impaire de V, 7 000 playlists ; « concentrées » = 1 745 d'entre elles (hors titre seul) où les 5 principaux artistes tiennent au moins 60 % des cachés. Intervalle à 95 % entre crochets (tirage avec remise des playlists). (*) modèles qui ne proposent que des artistes absents du visible : comparés à « votes_artistes, nouveaux seuls » = 0,892 parmi les 5 (1,302 parmi les 10), et 0,856 sur les concentrées.

## 0. Version simple
On cherchait le « bouche-à-oreille des artistes » : après Creed, qui vient ? Trois façons de le lire dans 1 million de playlists (l'ordre d'arrivée des artistes, leur présence commune, une carte où les artistes proches sont voisins) donnent chacune moins bien que le vote des 500 playlists voisines déjà en place. Les combiner avec ce vote et le classement de l'arbitre gagne un peu (1,30 → 1,42 bons artistes sur 5), mais le témoin sans ces trois modèles fait exactement pareil : tout ce qu'ils savent, le vote des voisines le savait déjà. On reste à 1,85 sur les playlists concentrées, loin des 2,5 qui rendraient le portefeuille rentable.

## Repères
- **Métrique (identique à R1)** : pour chaque playlist, les 5 artistes qui ont le plus de morceaux cachés (à égalité, l'artiste le plus fréquent d'abord) ; on compte combien figurent dans nos 5 (10, 20) premiers artistes proposés. Maximum atteignable : 4,93 en moyenne (certaines playlists ont moins de 5 artistes cachés). 18,5 % de ces 5 artistes sont déjà visibles (28,4 % sur les concentrées).
- **Les 768 playlists de R1 ont disparu** (dossier temporaire `r1` effacé pendant la mesure). Mesuré avant l'effacement sur ces 768 : classement arbitre 1,879, votes 1,693. Je les ai remplacées par les « concentrées » définies par la vérité, qui redonnent le même ordre de grandeur (arbitre 1,826 ; 1,847 sur les 3 490 concentrées de V entier).
- **Vue sans fuite** : tout est appris sur `charger_generateurs()` (999 999 playlists, 33,7 millions de couples playlist-artiste, 774 352 artistes dont 233 394 présents dans 5 playlists ou plus). Les artistes proposés sont ceux présents dans 5 playlists ou plus (10 pour les vecteurs).
- **Combinaison** : apprise sur la moitié paire, notée sur la moitié impaire, et inversement (chaque playlist est prédite par un modèle qui ne l'a jamais vue).

## 1. Transitions d'artistes
- Pour chaque playlist de la vue, la suite de ses artistes dans l'ordre de première apparition. On compte « après X vient Y » au 1er changement d'artiste, au 2e et au 3e (poids 1, 1/2, 1/3), et dans l'autre sens. Un artiste très présent est lu sur 20 000 de ses playlists tirées au hasard.
- Réglé sur 2 000 playlists paires : le meilleur score prend la probabilité « Y sachant X » sans pénaliser les artistes populaires, additionne suivants et précédents (précédents à moitié), et **ne donne aucun poids de plus aux derniers artistes visibles** : la récence n'aide pas (même constat que R1 § 4).
- Résultat : 0,688 nouveaux artistes trouvés parmi les 5, contre 0,892 pour le vote des voisines (V impaire) ; l'écart se réduit sur les concentrées (0,781 contre 0,856) mais reste négatif.

## 2. Cooccurrence et 3. vecteurs
- Cooccurrence : playlists qui contiennent les deux artistes, chacune pesée par 1 / racine(nombre d'artistes de la playlist), 3 000 playlists au plus par artiste ; meilleur réglage : ligne divisée par la racine de son total, popularité de la cible à la puissance −0,25. 0,715 parmi les 5.
- Vecteurs : matrice PPMI (lien « plus souvent ensemble que le hasard ») des 152 144 artistes présents dans 10 playlists ou plus, 22,4 millions de liens, réduite à 128 nombres par artiste (SVD tronquée, méthode aléatoire). Les voisins ont du sens (Creed → 3 Doors Down, Incubus, Nickelback ; IAM → Suprême NTM, Saïan Supa Crew) mais le centre des visibles trouve surtout des artistes rares : 0,22 nouveaux parmi les 10 sans correction, 0,88 en ajoutant 0,1 × log(fréquence) (réglé sur V paire). `gensim` est absent du venv : pas de word2vec.

## 4. Combinaison
- Candidats : 100 premiers du vote, 60 premiers de chaque modèle, 40 premiers artistes de l'arbitre, artistes visibles (137 par playlist). Ils contiennent 76,7 % des 5 principaux artistes cachés : un quart est hors de portée de toute source.
- Variables : score et rang de chaque source, visible ou non, part du visible, récence, dernier visible, fréquence, nombre moyen de morceaux de l'artiste quand il est présent (« bloc »), place dans le fichier, scénario, cosinus avec le centre des visibles. Petits arbres de décision (LightGBM, classement par playlist, 300 arbres).
- Importance dans 4d : rang dans le vote 57 %, présence dans les 50 premiers morceaux de l'arbitre 11 %, poids arbitre 10 %, fréquence 2 %, bloc 3 % ; transitions, cooccurrence et vecteurs réunis 4 %.
- **Le témoin tranche** : 4d moins le témoin sans les modèles 1 à 3 = −0,004 [−0,013 ; +0,005] sur V impaire, +0,003 [−0,014 ; +0,021] sur les concentrées. Le gain de 4d vient d'avoir réuni vote, arbitre et variables du visible, pas des nouveaux modèles.
- Nouveaux et visibles (4d, V impaire) : 0,744 nouveaux + 0,678 visibles qui continuent (votes : 0,650 + 0,650). Sur environ 4,0 nouveaux possibles on en trouve 0,74 ; sur 0,91 visibles possibles, 0,68. Sur les concentrées, 4d contre l'arbitre : +0,027 [+0,003 ; +0,052].

## Par scénario et par marché (V impaire, parmi les 5 : votes → 4d)
- Scénarios : 10 morceaux 1,31 → 1,44 (705 playlists) ; 5 morceaux 1,26 → 1,34 (706) ; titre + 1 1,30 → 1,37 (684) ; titre + 10 1,29 → 1,41 (3 524) ; 25 au hasard 1,91 → 2,21 (678) ; titre seul 0,78 → 0,85 (703).
- Marchés : Brésil 1,66 → 1,76 (1 137) ; Allemagne 1,44 → 1,59 (311) ; anglophone 1,23 → 1,38 (1 656) ; hispanophone 1,77 → 1,85 (802) ; **France 1,08 → 1,21 (2 780), le plus difficile** ; inconnu 0,96 → 1,03 (314).
- 4d gagne 2 artistes ou plus sur le vote dans 139 playlists sur 6 297 (hors titre seul), en perd 2 ou plus dans 26.

## Trois exemples réels (V impaire)
- **« rock »** (anglophone, titre + 10) : Creed ×7, Pearl Jam, Limp Bizkit, Audioslave → cachés System of a Down ×9, Foo Fighters ×1. Vote, arbitre et 4d piochent tous dans Creed, Nickelback, Audioslave, Linkin Park, Red Hot Chili Peppers, Pearl Jam : 0 sur 2. Les transitions mettent Foo Fighters 5e ; System of a Down n'est dans les 5 premiers de personne.
- **« rap fr »** (France, titre + 1) : IAM ×1 → cachés Akhenaton ×7, IAM ×4, Le 3ème Œil ×4, Shurik'n ×3, Freeman ×2. Vote : IAM, Suprême NTM, Booba, Rohff, Fonky Family (1 sur 5). Transitions : Suprême NTM, **Akhenaton**, **Shurik'n**, Fonky Family, Sniper (2, tous deux nouveaux). 4d : IAM, NTM, Fonky Family, Rohff, Akhenaton (2) : la famille d'IAM est vue, mais un seul de ses membres passe.
- **« moroccan rap »** (anglophone, titre + 10) : Don Bigg ×10 → cachés Dizzy DROS ×21, ElGrandeToto ×16, Draganov ×15, Don Bigg ×15, Inkonnu ×14. Vote : 2 sur 5 ; transitions : ElGrandeToto, Dizzy DROS, Inkonnu en tête ; 4d : 4 sur 5. Mais l'arbitre seul en trouvait déjà 4 : la même information était déjà là.

## Ce qu'on en fait
1. **Ne pas coder les modèles 1 à 3** comme source ou variable d'artistes : apport nul une fois le vote et l'arbitre présents (témoin ci-dessus).
2. **Le portefeuille de R1 reste mort** : 1,85 bons artistes sur 5 sur les concentrées, sous le seuil (R1 : 2,3 → −0,001 ; 3,0 → +0,026).
3. La combinaison 4d (+0,12 artiste sur 5 sur toutes les playlists) n'a pas été traduite en score de morceaux ; elle réutilise le vote et l'arbitre que le reclasseur a déjà. À ne reprendre que si quelqu'un a besoin d'une liste d'artistes, par exemple pour aller chercher plus de morceaux d'artistes probables (Y1 : un quart des 5 principaux artistes est hors de toutes les listes).

## Limites
- Une seule découpe (V), une seule graine ; V2 non regardé. Les réglages des modèles 1 à 3 sont faits sur 2 000 playlists paires, une descente paramètre par paramètre (pas une grille complète).
- Lignes tronquées à 600 artistes (300 plus forts en nombre, 300 plus forts rapportés à la fréquence) et artistes très présents lus sur un tirage : une partie de la longue traîne manque.
- **Mémoire** : six lancements ont dépassé 1 Go sans réservation (suites d'artistes 1,05 Go ; SVD 1,43 Go ; réglage des vecteurs 1,26 Go ; trois combinaisons 1,21 à 1,28 Go), avec 2,0 à 2,9 Go libres au départ ; les deux places « lourd » étaient prises par l'arbitre. Aucun ne dépasse 1,5 Go ; aucun ne dépasse 4 minutes.

## Rejouer
Scripts et fichiers intermédiaires (environ 1 Go, hors dépôt) dans `C:\Users\Adem\deezer-cache\artistes_suivants\`, lancés par `track2\.venv\Scripts\python.exe -X utf8 <script>` depuis `E:\Hack Deezer\track2`, dans cet ordre : `prep.py validation`, `index.py validation`, `base.py`, `lignes.py V validation`, `modeles.py regler V`, `vecteurs.py lignes validation 0 40000` puis `40000 160000`, `vecteurs.py svd validation`, `vecteurs.py predire V 1.0`, `vtest.py`, `combiner.py mesurer`, `combiner.py mesurer arbitre`, `combiner.py mesurer arbitre sans_modeles`, `evaluer.py`, `temoin.py`, `ex.py`. Pour écrire les tables d'une autre découpe, `prep.py test`, `lignes.py <decoupe> <vue> <début> <fin>` puis `fusion` sont prêts, mais la combinaison n'a pas d'étape « table » écrite.

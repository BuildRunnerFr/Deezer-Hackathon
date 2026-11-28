# E3 · Géométrie des vecteurs : une transformation qui sépare les ratés des faux positifs ?

28 nov. 2026, nuit. Décision débloquée : quelle transformation de l'espace des vecteurs coder pour remonter les cachés classés 51 à 200. Lecture seule ; scripts et sorties dans `E:\Hack Deezer\data\_scratch\e3\` (`e1` à `e3`, sorties `.txt`). Mots : **caché** = morceau à retrouver ; **AUC** = chance qu'un caché ait une valeur plus haute qu'un non caché (0,50 = rien) ; **AUC dans les tranches** = la même, calculée seulement entre candidats d'une même playlist placés dans la même tranche de 5 rangs de g12, donc à rang égal : c'est elle qui compte, car le rang sait déjà tout le reste ; **cosinus** = ressemblance de deux vecteurs, de −1 à 1.

## Ce que j'ai trouvé : aucune
Version simple : les vecteurs sont une carte où chaque morceau a sa place. J'ai tordu la carte de dix façons (recentrée, aplatie, débarrassée de ses carrefours trop fréquentés), puis j'ai laissé une machine apprendre elle-même la meilleure déformation. À rang égal, aucune ne distingue un caché d'un non-caché mieux qu'à 0,508, alors qu'il faudrait 0,55 pour gagner +0,002.
- Meilleure variante non apprise : la projection sur l'axe de popularité, 0,508 dans les tranches ; CSLS (définition plus bas) 0,506. Toutes les autres sont entre 0,492 et 0,505. L'audio fait entre 0,497 et 0,503.
- Plafond appris (une métrique complète 128 × 128 et un petit réseau, appris sur une moitié de V et appliqués à l'autre) : 0,502 à 0,506 ; la perte de validation baisse de 0,03 % au mieux, et monte sur un des deux plis.
- Aucune variante n'atteint le seuil de 0,53. J'ai tout de même mesuré les deux moins mauvaises avec un petit reclasseur (étape 3) : **−0,0000 [−0,0003 ; +0,0003]** pour la projection sur l'axe de popularité, **−0,0002 [−0,0005 ; +0,0001]** pour la centralité r10, **−0,0002 [−0,0006 ; +0,0001]** pour les deux ensemble.
- Barème de RC1 : 0,55 → +0,002. À 0,508, le gain attendu est sous +0,0002, et l'étape 3 le confirme.
- Pourquoi : le « plus populaire » qui sépare les deux groupes est déjà dans le rang. Dans les vecteurs, la popularité n'est qu'un faible axe (R² 0,30) ; à rang égal, il ne reste rien.

Recommandation : ne coder aucune transformation des vecteurs cette nuit. L'information qui manque n'est pas dans les vecteurs.

## Ce que l'espace encode (200 000 morceaux tirés parmi le premier million) [vérifié, `e1_espace.txt`]
- **Norme** : les vrais vecteurs (entiers × échelle) sont tous de longueur 1 (médiane 1,000 ; 5 % sous 0,9991). Le cosinus est donc un simple produit scalaire.
- **Échelle** : c'est exactement 1 / longueur du vecteur d'entiers (corrélation de rang −1,000), un reste de la compression. Elle dit à peine quelque chose : popularité +0,06, époque +0,12, taille du catalogue de l'artiste +0,04, nombre d'artistes crédités +0,05. Elle se déduit de la direction (R² 0,71).
- **Composantes principales** (ACP : les axes où les morceaux varient le plus) : spectre plat, 7,2 % de la variance pour la 1re, 36 % pour les 10 premières, 77 % pour 50. Elles encodent l'époque et le marché, pas la popularité :
  - CP1 : époque +0,28, Brésil +0,24 et hispanique +0,20 contre France −0,20 ;
  - CP2 : époque +0,41 ; CP3 : hispanique +0,41 contre Brésil −0,34 ; CP5 : anglophone +0,29 ; CP8 : époque +0,34 ;
  - popularité : |corrélation| 0,13 au plus (CP7 −0,13, CP10 +0,10).
- **Lecture linéaire des 128 dimensions** : époque R² 0,78 ; marché AUC 0,975 à 0,998 ; popularité R² 0,30 seulement.
- **Anisotropie** (tous les vecteurs penchent-ils du même côté ?) : faible. Cosinus moyen entre deux morceaux au hasard 0,093, ce qui correspond exactement à la moyenne commune (longueur 0,305). Retirer la moyenne le ramène à 0,001 ; retirer des composantes en plus ne change rien. Les morceaux populaires sont un peu plus près de la direction moyenne (+0,16).
- **Centralité** (hubness : certains morceaux sont les voisins de tout le monde) : faible. N10 (nombre de fois où un morceau figure parmi les 10 plus proches voisins des autres) a une asymétrie de 0,60. Les 1 % les plus centraux prennent 2,8 % des places, 1,7 % des morceaux ne sont jamais voisins. Corrélations : N10 et popularité +0,19, r10 et popularité +0,06. Aucune transformation ne la réduit (asymétrie 0,60 à 0,67).

## Les variantes [vérifié, `e2c_rejuger.txt`, `e2b_appris.txt`]
Protocole de RC1, avec les 200 premiers de **g12** sur la moitié impaire de V (7 000 playlists, 1,4 million de lignes) :
- AUC brute : cachés classés 51 à 200 contre non-cachés classés dans nos 50 ;
- tranches : AUC dans les tranches de 5 rangs. Les tranches larges (1-25, 26-50…) gardent une pente de rang à l'intérieur : le score de g12 y fait 0,547, contre 0,512 dans les tranches de 5. Seules ces dernières sont fiables.

Repères : bruit 0,500 ; une variable indépendante d'AUC 0,55 fait 0,551 dans les tranches.

| Variante | brute | tranches de 5 |
|---|---|---|
| Référence : cosinus brut moyen / au plus proche / aux 10 premiers de g12 (déjà dans g12) | 0,507 / 0,481 / 0,489 | 0,501 / 0,502 / 0,505 |
| (a) Moyenne retirée, puis k composantes retirées, k = 0, 1, 2, 5, 10 (moyen) | 0,509 à 0,513 | 0,500 à 0,502 |
| (a) idem, au plus proche visible | 0,484 à 0,488 | 0,501 |
| (b) Blanchiment complet / doux (λ^-¼) / 64 axes | 0,504 / 0,508 / 0,508 | 0,504 / 0,502 / 0,501 |
| (c) CSLS moyen / au plus proche visible | 0,505 / 0,457 | 0,502 / **0,506** |
| (c) r10 seul (centralité du candidat) | 0,529 | 0,492 |
| (c') Proximité réduite par morceau, (cos − moyenne) / écart-type | 0,521 | 0,494 |
| (c) CSLS après retrait de la moyenne et de 2 composantes | 0,461 | 0,506 |
| (d) 2 ou 3 centres par playlist (k-moyennes sphériques) | 0,483 / 0,482 | 0,503 / 0,503 |
| (e) Échelle du candidat | 0,520 | 0,502 |
| (g) Projection sur l'axe de popularité / cosinus sans cet axe | 0,483 / 0,509 | **0,508** / 0,500 |
| (f) Audio brut, moyen / au plus proche | 0,495 / 0,492 | 0,499 / 0,501 |
| (f) Audio, k composantes retirées (k = 0 à 10) | 0,482 à 0,494 | 0,499 à 0,503 |
| (f) Audio CSLS au plus proche / r10 audio | 0,486 / 0,509 | 0,502 / 0,498 |
| (h) Appris : 128 poids / métrique 128 × 128 / réseau à 2 couches | 0,470 / 0,495 / 0,503 | 0,506 / 0,503 / 0,502 |

- Par scénario, rien ne passe 0,515 (CSLS au plus proche, « 25 au hasard »). r10 descend à 0,484 sur « 25 au hasard » et « 5 morceaux ».
- Les AUC brutes de CSLS (0,457) et de r10 (0,529) viennent de la popularité : les ratés sont un peu moins centraux, mais à rang égal l'écart disparaît.

## Étape 3 : gain réel des deux moins mauvaises [vérifié, `e3_gain.txt`]
Méthode de RC1 : un LightGBM lambdarank reçoit le score et le rang de g12, le scénario et le nombre de visibles, plus la variable. Il apprend sur les 200 premiers de V pair et il est noté sur V impair (vrai score, cachés hors des 200 compris) ; écart apparié sur 7 000 playlists. g12 seul fait 0,1994 sur V impair ; la base 0,1989.

| Ajout | Score | Écart sur la base [95 %] | Importance |
|---|---|---|---|
| projection sur l'axe de popularité | 0,1988 | −0,0000 [−0,0003 ; +0,0003] | 3,1 % |
| r10 (centralité, cœur de CSLS) | 0,1986 | −0,0002 [−0,0005 ; +0,0001] | 3,2 % |
| les deux | 0,1986 | −0,0002 [−0,0006 ; +0,0001] | 5,5 % |

Par scénario, l'écart reste entre −0,0008 et +0,0009. Le modèle se sert de la variable (3 % de l'importance), mais elle ne lui apprend rien.

## Formules (aucune gagnante ; les deux moins mauvaises, pour mémoire)
Notations : c = vecteur du candidat (longueur 1), v = vecteurs des visibles, μ = moyenne et Σ = covariance des 200 000 morceaux de référence (`echantillon_200k.npy`).
- **Projection sur l'axe de popularité** : w = régression par moindres carrés de log(1 + nombre de playlists de la vue autorisée) sur (x − μ) dans la référence. Variable = (c − μ) · w / ‖w‖.
- **CSLS** (Cross-domain Similarity Local Scaling, qui pénalise les morceaux voisins de tout le monde). r(x) = moyenne des cosinus de x à ses 10 plus proches voisins dans la référence, x exclu. Variable = max_v [2 cos(c, v) − r(v)] − r(c). Calcul sur carte graphique : 60 s pour 760 000 morceaux.
- Code : `e2_criblage.py` (fonctions `rayon`, `csls`, `passe_collab`).

## Limites
- Le crible porte sur g12 et sur ses 200 premiers. Les 37 % de cachés classés après 200 n'y sont pas, mais un signal absent à rang égal ne les remonterait pas non plus.
- La référence de CSLS est un échantillon de 200 000 morceaux du premier million. Le constat de centralité faible rend une référence plus grande peu prometteuse [supposé].
- Mémoire : le pic d'ensemble de travail a atteint 1,8 à 2,6 Go par script, à cause du contexte CUDA et des pages du fichier de vecteurs lues en place. Ces pages sont libérables. L'étape 3 tourne sans carte graphique.

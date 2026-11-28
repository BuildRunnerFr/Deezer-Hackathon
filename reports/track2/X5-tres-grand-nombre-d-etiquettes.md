# X5. Très grand nombre d'étiquettes : ce qui se transpose à nos playlists

Décision débloquée : entraîne-t-on cette nuit un modèle venu de la classification à très grand nombre d'étiquettes, lequel, avec quels réglages.
Recherche et mesures du 28 nov. 2026, 15 h à 16 h. Un lien par affirmation tirée d'une source ; `[?]` = non vérifié, estimation ou déduction ; « mesuré » = lancé aujourd'hui sur le portable. Ne répète ni `G-modeles-de-sequence.md` ni `M-frontiere-2024-2026.md`.

## 0. Version simple et verdict

Ce domaine range un document dans quelques cases parmi des millions. Une **étiquette** est une de ces cases. Chez nous le document est la playlist coupée (morceaux visibles, mots du titre, rang dans le fichier) et ses étiquettes sont les morceaux cachés. Trois familles de méthodes : un catalogue à tiroirs (une liste de poids par étiquette, rangée dans un arbre), un « qui te ressemble ? » (voisinage dans un espace appris), et une carte commune où l'on pose playlists et morceaux pour prendre les plus proches (réseau à deux tours).

- **(a) On lance un modèle à deux tours** nourri des vecteurs Deezer gelés, avec trois gestes pris à ce domaine : perte découplée, correction de popularité, petit vecteur libre par morceau fréquent (§5). Il sert de source de candidats ET de variable du reclasseur. **Rappel sur 300** (part des morceaux cachés présents dans les 300 candidats) attendu : 0,20 à 0,25 seul `[?]`, union des sources de 0,353 à 0,39-0,41 `[?]`. Plancher déjà mesuré, sans aucun entraînement : 0,165 seul, union à 0,382 (§4).
- **(b) On ne lance ni PECOS, ni Parabel, ni un-contre-tous, ni réseau à encodeur de texte** : mémoire, absence de roue Windows, ou besoin d'un texte que nos playlists n'ont pas (§2).
- **(c) Le test de vingt minutes** est au §6 ; sa première moitié est faite, elle est positive.

## 1. Notre problème à l'échelle de leurs bancs d'essai

| Jeu | Documents | Étiquettes | Étiquettes par document | Documents par étiquette |
|---|---|---|---|---|
| Amazon-670K (produits achetés ensemble) | 490 449 | 670 091 | 5,45 | 3,99 |
| Amazon-3M | 1 717 899 | 2 812 281 | 36,17 | 31,64 |
| LF-AmazonTitles-1.3M | 2 248 619 | 1 305 265 | 22,20 | 38,24 |
| Nous, morceaux vus dans plus de 5 playlists | 999 999 | 1 282 588 | environ 50 cachés | environ 43 |

Trois premières lignes : http://manikvarma.org/downloads/XC/XMLRepository.html ; la nôtre est calculée depuis `R-radiographie.md` §3 (15,44 % des morceaux, 82,92 % des occurrences). Nos jumeaux sont Amazon-3M et LF-AmazonTitles-1.3M : beaucoup d'étiquettes par document, une quarantaine d'exemples par étiquette.

## 2. Les familles, leurs coûts publiés, ce qui tourne ici

**P@1** : part des documents dont la première étiquette proposée est juste. **Creux** : presque que des zéros. **Roue** : paquet Python déjà compilé.

| Famille (principe en une phrase) | Chiffre publié | Coût publié | Sur ce portable | Verdict |
|---|---|---|---|---|
| Parabel, Bonsai : les étiquettes sont rangées dans un arbre, un classifieur linéaire creux par nœud, on descend en gardant les meilleures branches (**faisceau**) | Amazon-3M : P@1 47,51 (http://manikvarma.org/pubs/prabhu18b.pdf) | 5,39 h et modèle de 31,43 Go à 3 arbres, 1,73 h et 10,47 Go à 1 arbre, Xeon 64 Go (même source) | `pip install omikuji` : roues `win_amd64` pour Python 3.10 à 3.14, mesuré sur https://pypi.org/project/omikuji/#files ; le modèle dépasse notre mémoire | Non |
| PECOS, XR-Linear : même idée, industrialisée par Amazon | Amazon-3M : P@1 46,74, entraîné en 13 min 49 s, machine non précisée `[?]` (https://papers.neurips.cc/paper_files/paper/2021/file/81c8727c62e800be708dbf37c4695dff-Paper.pdf) | 100 M de produits : 42,5 h sur 128 processeurs et 1 952 Go (https://arxiv.org/pdf/2106.12657) | **`pip install libpecos` ne marche pas sous Windows** : la 1.2.8 n'a que des roues `manylinux`, mesuré sur https://pypi.org/project/libpecos/#files ; plateformes déclarées : Ubuntu et Amazon Linux (https://github.com/amzn/pecos) | Non |
| XR-Transformer : PECOS avec un transformer qui lit le texte | Amazon-3M : P@1 de 46 à 51,2 pour 265 fois le temps du linéaire (https://arxiv.org/abs/2010.05878) | 29 h sur 8 cartes (https://www.amazon.science/blog/neurips-2021-amazon-pushes-the-boundaries-of-extreme-multilabel-classification) | pas de texte long à lire | Non |
| Un-contre-tous creux (DiSMEC, PD-Sparse) : un classifieur linéaire par étiquette, entraîné contre toutes les autres | Amazon-670K : P@1 45,37 (http://manikvarma.org/pubs/prabhu18b.pdf) | environ 373 h, durée estimée par les auteurs de Parabel (même source) ; 3 h sur 1 000 cœurs pour 325 000 étiquettes (https://arxiv.org/html/1609.02521) | hors budget | Non |
| Voisinage de **plongements** (vecteurs appris) : SLEEC, AnnexML | Amazon-670K : P@1 35,05 et 42,08 (https://dl.acm.org/doi/10.1145/3097983.3097987) | SLEEC 11,33 h (http://manikvarma.org/pubs/prabhu18b.pdf) | c'est la famille de notre source `voisins` | Déjà fait |
| Réseaux à encodeur de texte (AttentionXML, LightXML, NGAME, DEXA) | LF-AmazonTitles-1.3M : NGAME P@1 56,75 (https://arxiv.org/abs/2207.04452) | NGAME 97,75 h sur une V100 (même source) ; AttentionXML 54,8 h sur 8 V100 pour Amazon-3M (http://manikvarma.org/pubs/jain23.pdf) | hors budget, et nos titres font 8 caractères | Non, deux idées reprises (§5) |
| **Deux tours** à perte découplée (DEXML) : une tour par côté, score = produit des deux vecteurs | LF-AmazonTitles-1.3M : P@1 58,40, devant NGAME, avec 20 fois moins de paramètres (https://proceedings.iclr.cc/paper_files/paper/2024/file/e97d1081481a4017df96b51be31001d3-Paper-Conference.pdf) | matériel « modeste » selon les auteurs, heures non relevées `[?]` (même source) | PyTorch pur, sans encodeur de texte | **Oui** |

Slice montre que la même logique (un classifieur par étiquette, négatifs cherchés parmi les voisins) tient jusqu'à 100 M d'étiquettes quand le document est un petit vecteur dense et non un texte (https://dl.acm.org/doi/10.1145/3289600.3290979). C'est notre cas : une playlist résumée par des vecteurs de 128 nombres.

## 3. Comparaison honnête à un voisinage bien réglé

- **Sur leurs bancs, le linéaire appris bat le voisinage de plongements de peu.** Amazon-670K : SLEEC 35,05, AnnexML 42,08, Parabel 44,90, DiSMEC 45,37 (http://manikvarma.org/pubs/prabhu18b.pdf, https://dl.acm.org/doi/10.1145/3097983.3097987). Wiki-500K : AnnexML 63,86, Parabel 68,52, DiSMEC 70,20 (mêmes sources). Trois points d'écart, et ces voisinages travaillent sur des mots, pas sur des coachats.
- **Quand les variables du document sont les articles eux-mêmes, l'un-contre-tous linéaire porte un autre nom : SLIM puis EASE**, une matrice morceau × morceau à diagonale nulle. Sur le Million Song Dataset, EASE bat Mult-VAE de 23 % en NDCG@100, et son auteur rappelle que les voisinages y avaient « largement » battu les modèles appris (https://arxiv.org/abs/1905.03375). Parabel sur nos playlists apprendrait donc une cooccurrence repondérée : la même famille que notre source `cooccurrence` (0,145), pas un signal neuf `[?]`.
- **Le creux exact bat le dense à deux tours quand le signal exact existe.** Recherche de produits Amazon, 100 M d'étiquettes : rappel sur 100 de 60,30 pour XR-Linear contre 36,79 pour un deux tours avec recherche exacte (https://arxiv.org/pdf/2106.12657). Notre signal exact est l'identifiant du morceau : nos voisinages jouent le rôle du creux.
- **Sur des playlists**, le modèle appris de Deezer ne dépasse le meilleur voisinage que de 5 % en NDCG, et repasse derrière à 1 ou 2 morceaux visibles (https://arxiv.org/html/2304.09061v1).
- **Conclusion.** Ne pas attendre d'un deux tours qu'il batte `voisins` seul : la mesure du §4 le place à la moitié. Sa valeur est d'apporter des morceaux que les voisinages ne proposent pas, et un score de plus au reclasseur.

## 4. Mesure faite : le plancher sans entraînement

Protocole : pour chaque playlist de V (14 000), moyenne des vecteurs Deezer des morceaux visibles, puis les 300 morceaux les plus proches parmi les 468 290 morceaux à vecteur des 500 000 plus fréquents ; fréquences comptées sur `cache.charger_generateurs()` (pas de fuite). Mesure par `candidats.mesurer` et `candidats.plafonds`. 273 s sur processeur, 10 fils, sous verrou « lourd ». Script jetable hors dépôt : `C:\Users\Adem\AppData\Local\Temp\claude\d030aea2cca265ad\63240507-8ff2-41e0-ae12-b31b223b758e\scratchpad\x5_centre.py` ; rien n'a été écrit dans le cache ni dans le journal.

| Sur V | Score seul | Rappel sur 300 seul | Union avec `voisins` | Union des trois sources + celle-ci | Recall@50 d'un classement parfait de l'union |
|---|---|---|---|---|---|
| Existant (`voisins`, puis `voisins` + `jumeaux` + `titre`) | 0,170 | 0,3141 | 0,3141 | 0,3532 | 0,3353 |
| Centre des vecteurs, cosinus pur | 0,0431 | 0,1164 | 0,3426 | 0,3786 | 0,3582 |
| Centre + 0,02 × log(1 + fréquence) | 0,0762 | 0,1649 | 0,3485 | **0,3818** | 0,3610 |

Union des quatre par scénario (dernière ligne du tableau) : titre + 10 de 0,3729 à 0,4037 ; 10 morceaux de 0,3384 à 0,3758 ; 5 morceaux de 0,3219 à 0,3594 ; 25 au hasard de 0,4667 à 0,4961 ; titre + 1 de 0,3333 à 0,3595 ; titre seul inchangé à 0,2110 (aucun morceau visible). Moitiés de V : 0,0761 et 0,0763.

Trois lectures :
1. Une source gratuite ajoute +0,029 de rappel sur 300 à l'union, autant que la source `titre` (+0,028, `etat/candidats.md`). À écrire dès ce soir sous le nom `vecteurs`, catalogue complet, quel que soit le sort du modèle.
2. La popularité double le score seul (0,043 à 0,076) et ne change presque rien à l'union (0,3786 à 0,3818). Pour une source de candidats, ce sont les morceaux rares qui manquent aux autres.
3. Nos candidats permettent déjà un Recall@50 de 0,335 et nous en tirons 0,148 (`journal`, mélange du 28 nov. 15:09). Le reclassement pèse plus que le nombre de candidats : le score du deux tours doit donc être exporté pour chaque paire (playlist, candidat) de l'union, pas seulement pour ses propres 300.

## 5. Le modèle : ce que ce domaine change à un deux tours ordinaire

Vocabulaire. **Cosinus** : proximité de deux vecteurs par leur angle. **Négatif** : morceau montré comme mauvaise réponse. **Lot** : paquet de playlists traité d'un coup. **Époque** : un passage sur toutes les playlists. **Softmax** : transforme des scores en probabilités qui se partagent 1. **InfoNCE** : perte qui demande au bon morceau de dépasser les négatifs dans ce softmax. **Température** : diviseur des scores, plus petit = softmax plus tranché.

| Geste | Pourquoi, d'après la source | Traduction ici |
|---|---|---|
| **Perte découplée** | InfoNCE à plusieurs bonnes réponses force chacune à 1/nombre de positifs et punit celle que le modèle trouve facilement ; retirer les autres positifs du dénominateur fait passer un deux tours pur de 45,82 (NGAME sans classifieurs) à 58,40 de P@1 (https://proceedings.iclr.cc/paper_files/paper/2024/file/e97d1081481a4017df96b51be31001d3-Paper-Conference.pdf) | Une playlist a 50 positifs : pour chaque positif, le dénominateur ne contient que lui et les négatifs ; tous les morceaux de la playlist, visibles compris, sont retirés des négatifs |
| **Correction logQ** (retrancher au score le logarithme de la chance d'être tiré comme négatif) | Les négatifs pris dans le lot sont surtout des morceaux populaires, punis à tort (https://dl.acm.org/doi/pdf/10.1145/3298689.3346996) ; ajouter des négatifs tirés uniformément dans le catalogue donne une chance aux morceaux rares, la correction devient celle du mélange (https://dl.acm.org/doi/fullHtml/10.1145/3366424.3386195) | score −= log(n_lot × p_j + n_uniformes / taille du catalogue), p_j = part du morceau j dans les occurrences. À l'export, on rajoute β × log(1 + fréquence), β réglé sur V (lecture 2 du §4) |
| **Vecteur libre par étiquette** | NGAME écrit le classifieur d'une étiquette comme « vecteur tiré de ses traits + résidu libre » ; avec les classifieurs 56,75 de P@1, sans 45,82 (https://arxiv.org/abs/2207.04452, chiffres repris du tableau 1 de DEXML) | morceau = W × vecteur Deezer gelé + résidu appris, le résidu n'existant que pour les 1,28 M de morceaux vus dans plus de 5 playlists. Les autres vivent du seul vecteur Deezer : c'est l'**amorçage à froid** (proposer une étiquette presque jamais vue) |
| Paramètres partagés entre étiquettes voisines | DEXA ajoute à l'encodeur des paramètres auxiliaires (http://manikvarma.org/pubs/dahiya23b.pdf), partagés par groupes d'étiquettes `[?]` | un vecteur appris par artiste, ajouté à tous ses morceaux : seul signal des 41 % de morceaux sans vecteur Deezer `[?]` |
| Lots à négatifs difficiles | Composer chaque lot de documents voisins rend les négatifs du lot difficiles pour 1 % de temps en plus, contre 210 % pour une recherche de voisins dédiée (https://arxiv.org/abs/2207.04452) | seconde phase : lots formés de playlists d'un même groupe (k-moyennes, un regroupement automatique, sur les vecteurs de playlists, refait toutes les 5 époques) |
| **Propension** (chance qu'une étiquette vraie soit observée) | Une étiquette rare manque plus souvent à la vérité observée ; modèle p = 1 / (1 + C × exp(−A × log(N + B))), poids 1/p, A = 0,55 et B = 1,5 par défaut (http://manikvarma.org/pubs/jain16.pdf) | PAS dans la perte ni dans le classement final : notre score ne pondère rien, et pénaliser les populaires a coûté −0,008 (`etat/titres.md`). Deux usages : le rappel sur 300 par tranche de fréquence comme diagnostic des sources, et une seconde liste de candidats à β = 0 |

**Architecture.** Catalogue = morceaux à vecteur Deezer (environ 4,9 M) ∪ morceaux à résidu (1,28 M). Tour morceau : normalise(W × e + résidu + artiste), W carrée 128 initialisée à l'identité, résidus à zéro. Tour playlist : jetons = vecteurs des 25 morceaux visibles au plus (ceux de la tour morceau) + position quand les visibles sont le début + un jeton titre (somme des vecteurs de ses trigrammes de caractères, rangés par hachage dans 262 144 cases, plus un vecteur pour le titre entier, 131 072 cases ; 96 % des titres du test existent dans le train, `R-radiographie.md` §6) + un jeton rang (20 tranches de `rang_relatif`, effacé une fois sur deux) ; 2 couches d'attention (chaque morceau pondère les autres), dimension 128, 4 têtes, couche interne 512, dropout 0,1 (un dixième des valeurs coupées au hasard à l'entraînement) ; moyenne puis normalisation.
**Exemples.** Chaque playlist de A, masquée à chaque époque selon les proportions du test (10 / 10 / 10 / 10 / 50 / 10) et la règle 20 / 35 ; 8 positifs tirés parmi ses morceaux cachés.
**Réglages.** Lots de 2 048 playlists ; négatifs = positifs des autres playlists du lot + 16 384 uniformes ; température 0,05 ; optimiseur (la règle de mise à jour des poids) AdamW à 0,001 pour les tours, `SparseAdam`, qui ne touche que les lignes vues dans le lot, à 0,01 `[?]` pour résidus et artistes ; 500 pas de montée puis décroissance ; précision mixte (calculs en 16 bits) ; 30 époques, soit environ 13 500 pas.
**Mémoire graphique** (calcul) : vecteurs gelés en int8 0,63 Go, résidus et leurs moments 2 Go, artistes 1,2 Go, catalogue en 16 bits à l'export 1,3 Go : sous 6 Go.
**Temps** : 30 à 90 min pour les 30 époques `[?]`, non mesurable aujourd'hui (`import torch` échoue dans `track2/.venv`, mesuré à 15:10). Repère : 18 époques en 5 h sur une P100 chez Deezer, par lots de 128 (https://arxiv.org/html/2304.09061v1). Les 300 premiers pas donnent le vrai débit.
**Sortie.** Vecteurs de tout le catalogue calculés une fois ; par lots de 256 playlists, produit matriciel exact, 300 + nombre de visibles meilleurs, puis `candidats.ecrire("deuxtours", decoupe, ...)` pour V, V2, B, test, controles ; une seconde liste `deuxtours_rare` à β = 0 ; et le score de chaque paire de l'union pour le reclasseur.

## 6. Le test de vingt minutes

1. **Fait (4 min 33 s)** : le plancher du §4. Verdict : la famille « vecteurs » apporte +0,029 à l'union.
2. **À faire (15 min de carte)** : 3 époques sur 200 000 playlists de A, puis les mêmes mesures sur 2 000 playlists de V (une sur sept).
3. **Porte**, sur ces mêmes 2 000 playlists : rappel sur 300 seul au moins 0,20 (plancher 0,165 sur V entier), ET union des trois sources + `deuxtours` au moins +0,010 au-dessus de l'union des trois sources + `vecteurs` (0,382 sur V entier). Si une seule condition tombe : pas de nuit, on garde `vecteurs`, qui est gratuite.

## Ce qu'on ne fait pas

- **PECOS sous WSL** : installable `[?]`, mais WSL ne voit que 7 Go (`I-outils-et-calcul.md`) et le modèle jumeau pèse 10 à 31 Go (§2).
- **Parabel par `omikuji`, même réduit à 200 000 étiquettes** : installable en une commande, mais il réapprendrait une cooccurrence que nous avons (§3), sur le processeur dont le reclasseur a besoin.
- **DiSMEC, PD-Sparse, AttentionXML, LightXML, XR-Transformer, NGAME et DEXA tels quels** : centaines d'heures ou encodeur de texte (§2).
- **Pondérer la perte par la propension** : mesuré contraire à notre score (§5).
- **Un second réseau si le modèle de séquence du rapport G est déjà écrit** : même carte, même créneau. Porter dans son script les trois gestes en gras du §5 ; la tour playlist « sac » décrite ici n'est qu'un réglage (positions coupées).

## Ce qu'on lance cette nuit

| # | Action | Temps | Preuve de fin |
|---|---|---|---|
| 1 | Source `vecteurs` : le plancher du §4 sur tout le catalogue, écrit pour V, V2, B, test | 20 min, processeur | `candidats.mesurer_sources(["voisins","jumeaux","titre","vecteurs"], "V")` : union au moins 0,38 |
| 2 | `uv sync` dans `track2` (`uv.lock` contient déjà `torch 2.11.0+cu128`), puis `uv run python -c "import torch;print(torch.cuda.is_available(), torch.cuda.get_arch_list())"` | 10 min | `True` et `sm_120` dans la liste |
| 3 | Écrire `banc.modeles.deuxtours` (données sur la carte, modèle, perte, reprise, export) | 1 h 30 à 2 h | 300 pas sans erreur, débit et mémoire affichés |
| 4 | Porte du §6 | 20 min | les deux seuils |
| 5 | Entraînement 1 sur `candidats.vue("V")`, 30 époques, puis 10 époques à lots par voisinage ; export V, V2, B | 1 à 3 h `[?]` | fichiers `deuxtours` et `deuxtours_rare`, rappel journalisé |
| 6 | Entraînement 2 sur `candidats.vue("test")`, mêmes réglages et même nombre de pas ; export test et controles | 1 à 3 h `[?]` | 7 000 playlists servies |
| 7 | Au matin : le reclasseur reçoit la source et la variable ; dépôt seulement si V gagne au moins 0,002 | 30 min | score sur V2 |

## Pièges

- **Deux modèles, pas un** : celui qui sert V, V2 et B ne doit jamais voir leurs morceaux cachés (`candidats.vue("V")`) ; celui du test voit tout le train. Un seul modèle entraîné sur tout fausse les variables du reclasseur.
- **Vecteurs Deezer peut-être appris sur nos playlists de validation** (`R-radiographie.md` §8) : le gain local de `vecteurs` et de `deuxtours` peut être flatté. Le vérifier par un dépôt avant d'y fier la nuit suivante.
- **Faux négatifs** : sans retirer tous les morceaux de la playlist des négatifs, le modèle apprend à repousser ses propres bonnes réponses.
- **logQ** : le terme uniforme empêche log(0) pour les morceaux jamais vus ; se tromper de signe favorise les populaires au lieu de les corriger.
- **Juger sur le score seul** : 0,076 seul n'a pas empêché +0,029 dans l'union (§4). La porte regarde l'union.
- **« Titre seul »** : la source `titre` y fait 0,100 (`etat/titres.md`) ; le deux tours n'y entre que par son jeton titre, poids par scénario, zéro permis.
- **Jeton rang** : il repose sur le tri du fichier de test (`R-radiographie.md` §5) ; premier élément à couper si le code déborde, et inutilisable si les organisateurs remélangent.
- **`SparseAdam`** n'accepte pas de pénalité sur les poids, et un Adam dense sur 1,28 M de résidus réécrit toute la table à chaque pas.
- **Mémoire vive** : 2,4 à 3,3 Go libres mesurés entre 15:10 et 15:20 ; un processus PyTorch avec carte en prend 2 à 3 `[?]`. Prendre le verrou `ressources.reserver("gpu", ...)` et lancer la nuit sessions fermées.
- **Plancher mesuré sur un catalogue tronqué** (468 290 morceaux) : à refaire sur le catalogue entier à l'étape 1, le chiffre peut bouger dans les deux sens.
- **Estimations de temps** : aucune n'est mesurée, PyTorch n'étant pas installé à l'heure du rapport.

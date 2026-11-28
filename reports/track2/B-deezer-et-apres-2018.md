# B. Ce que Deezer a publié, et ce qui vaut son coût après 2018

Décision débloquée : reprendre ou non le cadre publié par Deezer, et quelles méthodes d'après 2018 méritent une place dans nos 20 heures.
Recherche du 28 nov. 2026. Un lien par affirmation ; `[?]` = non vérifié, déduction ou estimation. Ce rapport complète `reports/terrain-4-track2-etat-de-lart.md` sans le répéter.

## 0. Version simple

Deezer a publié sa propre recette : chaque morceau reçoit une « carte d'identité » chiffrée (un **embedding**, liste de nombres où deux morceaux proches se ressemblent), puis un petit réseau lit les dix derniers morceaux de la playlist et fabrique la carte d'identité du morceau suivant. Ce réseau bat les voisinages dès qu'on lui donne 3 morceaux ou plus, et perd en dessous. Or 70 % de notre test donne 5 ou 10 premiers morceaux. Deezer nous fournit en plus ses embeddings maison, qui servent justement de point de départ à ce réseau en production. Verdict : on le reprend comme source de candidats et comme variable du reclassement, lancé sur la carte graphique pendant que le processeur fait le reste ; la base reste voisinage + reclassement. Hors de cela, presque rien d'après 2018 ne vaut son coût ici.

## 1. Le cadre de Deezer : « Represent-Then-Aggregate » (RTA)

**L'idée.** Le score d'un morceau pour une playlist est le produit scalaire (somme des produits terme à terme de deux vecteurs) entre un vecteur de playlist et le vecteur du morceau ; le vecteur de playlist est calculé par une fonction d'agrégation à partir des vecteurs de ses morceaux (https://arxiv.org/abs/2304.09061). Agrégations comparées : moyenne, CNN à portes (réseau à filtres glissants, celui du vainqueur 2018), GRU (réseau récurrent qui lit la séquence pas à pas), décodeur de **transformer** (réseau à mécanisme d'attention, façon GPT) ; représentations de morceau : vecteur direct (MF), somme de vecteurs de métadonnées (FM), petit réseau d'attention sur les métadonnées (NN) (https://arxiv.org/abs/2304.09061).

**Protocole.** MPD entier ; 20 000 playlists de 20 morceaux ou plus mises de côté (10 000 validation, 10 000 test), 980 000 pour l'entraînement ; on ne montre que les n premiers morceaux, n de 1 à 10, 1 000 playlists par valeur ; 500 recommandations ; les titres ne servent pas (https://arxiv.org/abs/2304.09061). Mesures : Recall (part des morceaux cachés retrouvés), NDCG (idem, les bonnes réponses comptent plus en haut de liste), R-prec (part retrouvée dans les R premiers, R = nombre de cachés, un bon artiste compte en partie) (https://arxiv.org/abs/2304.09061).

**Scores (moyenne sur n = 1 à 10, 500 recommandations)** (https://arxiv.org/abs/2304.09061, tableau 2) :

| Modèle | Recall % | R-prec % | NDCG % | Entraînement |
|---|---|---|---|---|
| SKNN (voisinage de sessions : on cherche les playlists qui partagent des morceaux, on vote) | 36,94 | 21,42 | 27,66 | 4 min |
| VSKNN (idem, pondéré par l'ordre) | 36,83 | 21,27 | 27,54 | 4 min |
| STAN / VSTAN (variantes avec position) | 32,73 / 34,84 | 19,12 / 20,33 | 24,26 / 25,99 | 3 à 4 min |
| MF-AVG (moyenne des vecteurs) | 32,64 | 19,80 | 24,46 | 15 min |
| MF-CNN | 37,89 | 21,15 | 26,83 | ~5 h |
| MF-GRU | 39,16 | 21,83 | 28,22 | ~7 h |
| MF-Transformer | 39,76 | 22,30 | 29,04 | ~5 h |
| FM-Transformer | 40,46 | 22,29 | 29,21 | ~6 h |
| NN-Transformer | 40,17 | 22,18 | 29,14 | ~6 h |

Les trois transformers sont statistiquement très proches ; le plus simple (MF) suffit (https://arxiv.org/abs/2304.09061).

**Par nombre de morceaux visibles** (lu à l'œil sur la figure 4, à ±0,3 point ; courbes identifiées par recoupement avec le tableau 2, légende non lue `[?]`) (https://arxiv.org/html/2304.09061v1/all_results.svg) :

| Morceaux visibles | Recall SKNN/VSKNN | Recall transformers | NDCG SKNN/VSKNN | NDCG transformers |
|---|---|---|---|---|
| 1 | ~38,0 | 32,5 à 35 | ~29,3 | 23,5 à 26 |
| 2 | ~35,8 | 35,5 à 37 | ~27,5 | 26 à 27,5 |
| 5 | ~37,8 | 40,7 à 41,9 | ~28,4 | 29,7 à 30,5 |
| 10 | ~36,3 | 41,2 à 42,3 | ~27,0 | 29,2 à 29,9 |

L'article le dit en toutes lettres : pour 2 morceaux ou moins, SKNN et VSKNN passent devant les transformers (https://arxiv.org/abs/2304.09061). À 10 morceaux, l'écart vaut environ +5 points de Recall et +2,5 points de NDCG, soit +14 % et +9 % en relatif (calcul sur la lecture ci-dessus `[?]`).

**Hyperparamètres du MF-Transformer** (fichier `resources/params/best_params_rta.json` et `src/`) (https://github.com/deezer/APC-RTA) : dimension 128 ; 1 couche, 8 têtes d'attention, couche interne de 4 096 ; fenêtre `max_size` = 11, donc le modèle ne lit que les 10 derniers morceaux ; lot de 128 playlists ; 1 000 **négatifs** (morceaux absents de la playlist, tirés au hasard pour apprendre à les repousser) par playlist, dont on garde les 40 plus proches de la playlist et 10 au hasard ; 18 **époques** (passages complets sur les données) ; descente de gradient avec élan 0,9 de Nesterov, pas d'apprentissage 1,0 divisé par 2 tous les 12 000 lots, gradient plafonné à 1 ; abandon de 0,13 (on éteint au hasard 13 % des connexions pendant l'entraînement). Les positions sont comptées depuis la fin, donc le dernier morceau a toujours la même position (https://github.com/deezer/APC-RTA).

**Point de départ des vecteurs.** Une factorisation ALS (on décompose la matrice playlists × morceaux en deux tables de vecteurs, par moindres carrés alternés) de dimension 128, 10 itérations, régularisation 12, bibliothèque `implicit` sur GPU ; l'article note que cette initialisation améliore les scores (https://github.com/deezer/APC-RTA ; https://arxiv.org/abs/2304.09061). Confirmation indépendante sur le MPD : un SASRec parti de zéro atteint 0,021 de NDCG@50, contre 0,093 initialisé avec des vecteurs word2vec (appris sur les cooccurrences, comme pour des mots) (https://repositum.tuwien.at/bitstream/20.500.12708/223057/1/Shashaani-2025-Towards%20Playlist%20Continuation%20Through%20Large-Scale%20Context%20...-vor.pdf).

**Coût, et nos 8 Go.**
- Machine de l'article : 25 Go de mémoire vive et une carte Tesla P100 ; la mémoire graphique consommée n'est pas publiée (https://arxiv.org/abs/2304.09061).
- Calcul à partir du code : la table de vecteurs (2,26 M × 128 nombres de 4 octets) pèse 1,16 Go ; le code la garde en version dense avec son gradient et son élan, soit environ 3,5 Go, plus 1,2 Go de copie pendant l'évaluation ; les scores de test se calculent par lots de 50 playlists, soit 0,45 Go. Total vers 5 Go : ça tient dans 8 Go jusqu'à environ 3 millions de morceaux (estimation, non mesurée `[?]`).
- Temps : ~5 h sur P100 pour ~139 000 lots, évaluations comprises (10 000 playlists renotées tous les 1 000 lots) (https://github.com/deezer/APC-RTA). Sur notre RTX 5060, sans ces évaluations et en demi-précision (nombres sur 16 bits au lieu de 32) : 1 h 30 à 3 h pour un million de playlists, au prorata si le corpus est plus petit (estimation `[?]`, à mesurer sur 1 000 lots avant de s'engager).
- Le prétraitement du MPD prend environ 1 h sur un portable ordinaire et le modèle est sauvegardé à chaque époque, donc on peut couper à tout moment (https://github.com/deezer/APC-RTA).

**Bat-il un bon item-item + reclassement ? Non démontré.**
- Les références de l'article sont quatre voisinages de sessions ; les ensembles et les architectures à deux étages (candidats puis reclassement) sont écartés par choix, et les deux finalistes 2018 Yang et Rubtsov aussi, faute de pouvoir les entraîner en moins de quatre jours (https://arxiv.org/abs/2304.09061).
- Les auteurs écrivent que leurs modèles peuvent servir d'étage « candidats » ou de brique d'un ensemble, et rappellent que le vainqueur 2018 combinait déjà MF-AVG et MF-CNN (https://arxiv.org/abs/2304.09061).
- En production, le MF-Transformer a remplacé un modèle « analogue à MF-AVG » (le plus faible du tableau) : +70 % de morceaux recommandés ajoutés aux playlists, sur 25 millions de playlists et 2 millions de morceaux, avec 12 ms d'inférence au 99e centile sur processeur (https://arxiv.org/abs/2304.09061).
- Sur le classement ouvert du MPD, une entrée « Bendateam » de juillet 2022 affiche 0,220 / 0,3858, à égalité avec la première place et sous le vainqueur 2018 (https://www.aicrowd.com/challenges/spotify-million-playlist-dataset-challenge/leaderboards) ; qu'il s'agisse de l'équipe Deezer de W. Bendada est une supposition `[?]`.

## 2. Ce que les autres articles Deezer disent des embeddings fournis et du test

- **Embedding collaboratif : très probablement une SVD de dimension 128** `[?]`. Deezer décrit ses vecteurs « TT-SVD » ainsi : matrice morceau × morceau d'information mutuelle ponctuelle (PMI : combien deux morceaux apparaissent ensemble, rapporté à ce que le hasard donnerait), calculée sur les cooccurrences dans des collections comme les playlists, puis factorisée par SVD (décomposition en valeurs singulières, qui compresse la matrice) en dimension 128 (https://arxiv.org/abs/2106.03819). La version de production couvre 2 millions de morceaux, toujours en 128 (https://arxiv.org/pdf/2308.12767v2.pdf). Le modèle « Mix-SVD » ajoute les listes de favoris aux playlists et se met à jour chaque semaine (https://arxiv.org/abs/2307.03045). En 2025 Deezer publie encore des vecteurs « SVD » avec d = 128 (https://github.com/deezer/recsys25-reacta). Aucun article ne mentionne les « sessions d'écoute » dans la matrice `[?]`. L'autre famille, « UT-ALS » (utilisateurs × morceaux), est en dimension 256 (https://arxiv.org/abs/2106.03819) : la longueur du vecteur fourni tranchera.
- **Recette précise d'une SVD Deezer** : on garde les k plus fortes cooccurrences par morceau, normalisation PPMI (PMI tronquée à zéro), 128 facteurs, vecteurs = U × Σ ; 1,5 million de morceaux ; ces espaces forment des « pics » liés à la popularité au sein de chaque communauté (https://dl.acm.org/doi/fullHtml/10.1145/3604915.3608850). Conséquence : produit scalaire et cosinus (produit scalaire après mise à la même longueur) ne classent pas pareil ; la norme porte une information de popularité `[?]`.
- **Ne pas se contenter de la moyenne des vecteurs** : sur les vecteurs TT-SVD, la moyenne d'un ensemble de morceaux ne retrouve ses propres morceaux parmi ses plus proches voisins que dans 14 % des cas au mieux, 6 % sur la version à 2 millions (https://arxiv.org/pdf/2308.12767v2.pdf).
- **Ces vecteurs sont le point de départ du transformer de production** : le Mix-Transformer (décodeur à 1 couche, même perte que l'article RTA) part des vecteurs Mix-SVD (https://arxiv.org/abs/2307.03045). Avec un seul morceau en entrée, il allonge l'écoute (+6,84 % de temps médian) mais recommande des morceaux plus populaires et fait baisser les ajouts chez les utilisateurs installés (−3,79 %) (https://arxiv.org/abs/2307.03045).
- **Embedding audio** : en 2022 Deezer utilisait `musicnn` (256 dimensions) (https://arxiv.org/html/2207.11229v1) ; en 2025, des vecteurs audio « maison » issus d'un apprentissage auto-supervisé, qu'un petit réseau projette vers l'espace SVD (https://arxiv.org/html/2507.17356). Chez eux, l'audio sert de secours pour les morceaux « froids », ceux qui n'ont pas encore d'historique (https://arxiv.org/html/2507.17356).
- **Fabrication du test** `[?]` : notre scénario dominant (10 premiers morceaux, 60 % du test avec ou sans titre) reproduit le protocole de l'article : premiers morceaux visibles, suite cachée, n jusqu'à 10, playlists de 20 morceaux ou plus (https://arxiv.org/abs/2304.09061). C'est exactement la fenêtre de 10 morceaux du modèle de production (https://github.com/deezer/APC-RTA).

## 3. Les mentors

- **Clémence Vast** : ingénieure ML dans l'équipe Recherche (Search) de Deezer, spécialité recherche texte-vers-contenu et recherche sémantique, co-organisatrice d'un atelier « recherche et recommandation unifiées » à RecSys 2026 (https://dl.acm.org/doi/10.1145/3773078.3831728). Co-autrice de Text2Playlist : un LLM (grand modèle de langage) extrait des étiquettes de la requête (genre, humeur, décennie), on récupère les morceaux portant ces étiquettes, on les réordonne par cosinus avec le vecteur collaboratif de l'utilisateur, puis un LLM affine ; 62 % des requêtes contiennent un genre, « Chill » et « Party » font près de la moitié des humeurs (https://arxiv.org/abs/2501.05894). Lecture : le titre est pensé chez eux comme une requête de genre ou d'humeur `[?]`.
- **Paul Cailly** : ingénieur logiciel (télés connectées, Chromecast), aucune publication en apprentissage trouvée (https://linkedin.com/in/paulcailly).
- **Sylvain Retel** : responsable technique des partenariats web, aucune publication trouvée (https://fr.linkedin.com/in/sylvain-retel).

## 4. Méthodes 2019-2026 : ce qu'elles valent ici

| Méthode | Ce qui est mesuré | Face à un bon voisinage | Coût | Verdict |
|---|---|---|---|---|
| RTA transformer (Deezer) | MPD entier, §1 | +14 % Recall à 10 morceaux, perd à 1 ou 2 | 1 h 30 à 3 h de GPU `[?]` | **À faire**, pour 5 et 10 morceaux |
| EASE (matrice morceau × morceau apprise d'un coup, par une inversion) | MSD, 41 140 morceaux : NDCG@100 0,389 contre 0,316 pour Mult-VAE et 0,257 pour la factorisation (https://arxiv.org/pdf/1905.03375v1.pdf) | Aucun chiffre sur le MPD `[?]` | Mémoire au carré du catalogue : 30 000 morceaux = 3,6 Go | En option, sur les morceaux fréquents |
| SANSA / ELSA (EASE allégés) | Yambda (musique, Yandex) : SANSA 0,0069 de NDCG@10 contre 0,0781 pour ItemKNN, le voisinage morceau-morceau (https://arxiv.org/html/2505.22238) | Très en dessous sur ce jeu | Moyen | Non |
| Mult-VAE / Mult-DAE (auto-encodeurs : réseaux qui compressent puis reconstruisent la playlist) | MPD réduit à 190 897 morceaux, projet d'étudiants : Recall@50 0,577 contre 0,347 pour une factorisation (https://kevjwu.github.io/content/playlist-cont-autoenc-writeup-final.pdf) | Pas de voisinage en face ; RecVAE reste sous EASE sur MSD (https://www.sota2.com/research/sota/top-n-recommendation-on-million-songs-dataset-msd-test) | Couche de sortie de la taille du catalogue | Non |
| LightGCN (réseau sur le graphe playlists-morceaux) | Seulement des extraits du MPD : 5 696 morceaux (https://medium.com/@benalex/implement-your-own-music-recommender-with-graph-neural-networks-lightgcn-f59e3bf5f8f5) ou 27 687 (https://www.seu.ac.lk/jict/publication/vl02sp01/13-21%20LightGCN_Reference.pdf) | Jamais comparé | Graphe entier en mémoire | Non |
| SASRec (transformer qui prédit le morceau suivant) | Yambda : 0,0748 contre 0,0781 pour ItemKNN à 50 M d'écoutes, 0,0754 contre 0,0708 à 500 M (https://arxiv.org/html/2505.22238) | Égalité | GPU | Déjà couvert par RTA |
| gSASRec, perte à nombreux négatifs | SASRec avec ~1 000 négatifs ou perte complète dépasse BERT4Rec et s'entraîne plus vite (https://arxiv.org/abs/2309.07602) ; gSASRec : +9,47 % de NDCG et −73 % de temps sur MovieLens-1M (https://arxiv.org/abs/2308.07192) | Non mesuré sur playlists | Nul : RTA tire déjà 1 000 négatifs | Rien à changer |
| BERT4Rec (transformer à trous) | MPD : 0,043 de NDCG@50 parti de zéro, et l'initialisation ne l'aide pas (https://repositum.tuwien.at/bitstream/20.500.12708/223057/1/Shashaani-2025-Towards%20Playlist%20Continuation%20Through%20Large-Scale%20Context%20...-vor.pdf) | — | Plus lent que SASRec | Non |
| CL4SRec (apprentissage contrastif de séquences) | Aucun résultat MPD trouvé `[?]` | — | — | Non |
| LARP, audio | Morceaux froids seulement (déjà dans terrain-4) | — | 2 GPU A40 | Non |
| Encodeur de phrases pour le titre (modèle qui transforme un texte en vecteur) | MPD, titre seul, 500 recommandations : R-prec 0,157 et NDCG 0,273 sans aucun réglage, contre 0,109 / 0,245 pour le meilleur « titre seul » de 2018 ; le réglage fin n'apporte presque rien à 500 (https://dl.acm.org/doi/full/10.1145/3705328.3748053) | Jeux de test différents | Minutes | **À faire** pour le titre seul |
| LLM qui génère la playlist | GPT-4o sans exemple : Recall@10 0,0073 contre 0,0332 pour l'encodeur de phrases, sur 22 playlists seulement (https://dl.acm.org/doi/full/10.1145/3705328.3748053) | Perd | API payante | Non |
| Voisinage + repondération discriminante (un petit classifieur par playlist dévalue les morceaux peu représentatifs) | 6e du défi 2018 (https://github.com/LauraBowenHe/Recsys-Spotify-2018-challenge) ; technique reprise par le 2e sur 786 équipes du défi Melon 2020, avec les mots du titre ajoutés comme faux morceaux (https://github.com/JunsolKim/kakao-arena-melon-ysocio13 ; https://github.com/jjun0127/MelonRec) | C'est un voisinage | 40 Go de mémoire chez eux | L'astuce des mots du titre : oui |
| Cooccurrences multiples + LightGBM (arbres de décision boostés qui reclassent) | Vainqueur du défi OTTO 2023 : ~1 200 candidats ; retirer le réseau de neurones coûte 0,005 de rappel (0,5884 → 0,5831), autant que retirer les cooccurrences ; 9 modèles au lieu d'un : +0,001 (https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution) | Les deux se complètent | 256 Go chez lui | Notre ligne de base ; un seul LightGBM |

## 5. Ce que disent les études de reproductibilité

- 11 approches neuronales reproductibles sur 12 sont battues par des méthodes simples (voisins, modèles linéaires) ; aucune n'est constamment meilleure qu'une factorisation bien réglée (https://arxiv.org/abs/1911.07698).
- Dix algorithmes comparés à réglage égal : aucun modèle neuronal n'arrive premier sur une seule mesure ; linéaires, voisins et factorisation dominent (https://arxiv.org/abs/2203.01155).
- Sessions, douze algorithmes, huit jeux dont quatre musicaux : sur la musique les voisinages gagnent en rappel et en précision moyenne sur les quatre jeux, et ne cèdent la précision que sur un seul ; un des réseaux récents dépasse 32 Go de mémoire (https://link.springer.com/article/10.1007/s11257-020-09277-1).
- Une ALS bien réglée redevient compétitive avec les auto-encodeurs (https://arxiv.org/abs/2110.14037).
- Beaucoup de jeux « séquentiels » ne le sont guère : mélanger l'ordre change peu les scores (https://arxiv.org/abs/2408.12008). Test à faire chez nous : mélanger les morceaux visibles en validation.
- Seule exception documentée sur notre tâche : l'article Deezer, où le transformer dépasse un voisinage réglé dès 3 morceaux (§1).

## 6. Classement AIcrowd du MPD (ouvert depuis 2020)

Relevé le 28 nov. 2026 (https://www.aicrowd.com/challenges/spotify-million-playlist-dataset-challenge/leaderboards) : 1ers ex æquo `md_sadakat_hussain_fahad` (janv. 2021, 1 dépôt) et `Bendateam` (juil. 2022) à R-prec 0,220, NDCG 0,3858, clics 1,932 ; 3e `kohben_le_retour` 0,217 / 0,3813 ; 4e `jprorama` 0,214 / 0,3815 après 191 dépôts ; entrée la plus récente du haut de tableau : 14e, mars 2025, 0,195 / 0,3561. Aucune méthode n'est déclarée sur la page. Le score de tête égale celui du 4e de 2018, dont le code est public (0,2202 / 0,3857, voir terrain-4) : il s'agit probablement de ce code relancé `[?]`. En huit ans, personne n'a dépassé le vainqueur 2018 (0,2241 / 0,3946) sur ce tableau.

## Ce qu'on fait, dans l'ordre

Les temps sont des estimations sur notre portable, pas des mesures.

1. **À l'ouverture des données (10 min).** Mesurer la longueur de `collaborative_embedding`, la part de morceaux qui en ont un, le lien norme-popularité. 128 = hypothèse SVD confirmée (§2). Débloque les étapes 3 et 4.
2. **Base voisinage + mélange (déjà au plan, 1 à 4 h, processeur).** Ajouter un voisinage de playlists façon SKNN (1 500 voisins, cosinus : réglage Deezer, https://github.com/deezer/APC-RTA) et les mots du titre comme faux morceaux (2e du défi Melon, https://github.com/JunsolKim/kakao-arena-melon-ysocio13). Gain : SKNN est la référence à 27,66 % de NDCG de l'article (https://arxiv.org/abs/2304.09061).
3. **Embeddings Deezer comme candidats et variables (1 h).** Pour chaque morceau visible, voisins par produit scalaire et par cosinus ; sommer et prendre le maximum sur les morceaux visibles, plus le score par rapport au dernier morceau ; jamais la seule moyenne (https://arxiv.org/pdf/2308.12767v2.pdf). Gain non chiffré `[?]` ; l'intérêt est que ces vecteurs viennent d'un corpus bien plus grand que nos playlists (25 millions en 2022, https://arxiv.org/abs/2304.09061).
4. **MF-Transformer RTA en tâche de fond sur le GPU (30 min d'écriture, puis 1 h 30 à 3 h).** Réécrire les ~200 lignes utiles en PyTorch récent d'après le dépôt, sans l'installer tel quel ; partir des embeddings Deezer si leur dimension convient, sinon d'une ALS `implicit` ; réglages du §1 ; pas d'évaluation toutes les 1 000 itérations. Mesurer 1 000 lots, extrapoler, décider. Garde-fou : après 1 époque, comparer au mélange sur le scénario « 10 premiers » de notre banc ; on garde s'il augmente le rappel des candidats ou le NDCG. Gain attendu : seul, +5 points de Recall et +2,5 de NDCG à 500 par rapport à SKNN à 10 morceaux (§1) ; dans un mélange, moins : +0,018 de NDCG pour le mélange du vainqueur 2018 (terrain-4). À n'utiliser que pour « 5 premiers » et « 10 premiers » (70 % du test).
5. **Un seul LightGBM de reclassement (2 à 3 h).** Variables : scores des étapes 2, 3 et 4. Pas d'ensemble de reclasseurs : +0,001 chez le vainqueur OTTO (https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution).
6. **Titre seul (1 à 2 h).** Encodeur de phrases pré-entraîné, playlists d'entraînement de titre voisin, vote de leurs morceaux ; ni réglage fin ni génération par LLM (https://dl.acm.org/doi/full/10.1145/3705328.3748053).
7. **S'il reste du temps (1 h).** EASE sur les 30 000 morceaux les plus fréquents, comme score de plus (https://arxiv.org/pdf/1905.03375v1.pdf).
8. **Test de 5 min à glisser tôt.** Mélanger l'ordre des morceaux visibles en validation : si le voisinage ne bouge pas et que le transformer chute, l'ordre compte et l'étape 4 se justifie (https://arxiv.org/abs/2408.12008).

On ne fait pas : LightGCN, BERT4Rec, Mult-VAE, SANSA, audio seul, génération par LLM (§4).

## Pièges

- **Chiffres non transposables.** L'article note sur 500 recommandations et des playlists de 20 morceaux ou plus ; nous, sur 50 (https://arxiv.org/abs/2304.09061). Seul le sens des écarts sert.
- **Le transformer ne lit que 10 morceaux, dans l'ordre** (`max_size` = 11, https://github.com/deezer/APC-RTA). Pour « 25 morceaux au hasard », l'ordre n'a pas de sens : voisinage. Pour 1 morceau, il perd (§1).
- **Le dépôt entraîne le modèle final sur entraînement + validation** et évalue sur son propre test tous les 1 000 lots (https://github.com/deezer/APC-RTA) : repris tel quel, il fausserait notre banc et gaspillerait du temps.
- **Dépendances de 2022** : `implicit==0.6.1` en mode GPU, `scipy==1.7.3` (https://github.com/deezer/APC-RTA) ; une RTX série 50 demande un PyTorch récent `[?]`. D'où la réécriture.
- **Le +70 % en production est mesuré contre le modèle le plus faible** (analogue à MF-AVG, https://arxiv.org/abs/2304.09061) : aucune preuve contre voisinage + reclassement.
- **Biais de popularité à vérifier chez nous** : le transformer est moins « populaire » que SKNN sur le MPD (10,46 contre 14,86, https://arxiv.org/abs/2304.09061) mais plus « populaire » que la SVD en production (https://arxiv.org/abs/2307.03045).
- **Embeddings** : entiers × échelle par morceau ; champ facultatif, donc prévoir les morceaux sans vecteur (kickoff/track2-attendus.md). Produit scalaire et cosinus à tester tous les deux (§2).
- **Mémoire vive** : le vainqueur OTTO avait 256 Go, le 2e du défi Melon 40 Go utilisés (liens au §4) ; nous 15,7 Go : candidats par lots, types compacts, 200 à 500 candidats par playlist.
- **Jeux réduits** : les résultats LightGCN et Mult-VAE portent sur 0,3 % à 8 % du catalogue du MPD (§4).
- **MPD comme données externes** : règle non précisée (kickoff/track2-attendus.md) ; et le jeu ne serait plus téléchargeable sur AIcrowd (https://www.aicrowd.com/challenges/spotify-million-playlist-dataset-challenge) `[?]`.

## Non trouvé

- Aucun chiffre publié d'EASE, SANSA, ELSA, RecVAE ou CL4SRec sur le MPD `[?]`.
- Aucune comparaison directe RTA contre les solutions gagnantes de 2018 ; la thèse de W. Bendada (déc. 2024) n'a pas été lue (https://doi.org/10.70675/8d497d64z9a48z46f1z8440z534f583e0bf7).
- Le modèle exact, la dimension et la part « sessions d'écoute » des embeddings fournis : à mesurer à l'ouverture des données.

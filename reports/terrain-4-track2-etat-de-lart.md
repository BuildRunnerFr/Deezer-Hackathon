# Terrain 4 : défi complétion de playlist (Deezer x Unaite), état de l'art

Décision débloquée : quelle chaîne de modèles construire en moins de 20 h, sur portables, pour maximiser le score.
Sources : une URL par affirmation ; `[?]` = non vérifié ou déduction. Recherche faite le 28 nov. 2026. Les chiffres 2018 sont sur 500 morceaux, le nôtre sur 50 : les valeurs absolues ne se transposent pas, seuls les écarts relatifs servent.

## 0. Version simple

Imaginez un libraire. Pour une playlist à compléter, il (1) repère les 20 000 disques plausibles avec des méthodes rapides (« ceux qui sont souvent avec les vôtres », « les playlists voisines »), puis (2) un second juge, plus lent, ne reclasse que ces candidats. C'est le schéma du vainqueur 2018. Les méthodes neuves (transformers, graphes, LLM) ne le battent pas de façon établie dans nos conditions. Le titre seul est un cas à part, traité par un petit modèle texte-vers-morceaux.

Mot clé à connaître : le **NDCG** mesure si les bons morceaux sont en haut de la liste ; le **Recall@50** mesure la part des morceaux masqués retrouvés dans les 50 ; la **moyenne harmonique** des deux est tirée vers le plus faible, donc on ne peut pas sacrifier l'un.

## 1. Solutions gagnantes du RecSys Challenge 2018 (MPD de Spotify : 1 M de playlists, 2,2 M de morceaux)

Le défi 2018 : 10 types de playlist, 500 morceaux à recommander, 113 équipes en piste principale (https://arxiv.org/pdf/1810.01520). Le score 2018 (R-precision) est la part des vrais morceaux retrouvés dans les R premiers, R = nombre de morceaux masqués ; NDCG et Clicks sont les autres mesures (https://arxiv.org/pdf/1810.01520).

| Rang | Équipe | R-prec / NDCG | Idée | Dépôt |
|---|---|---|---|---|
| 1 | vl6 (Layer6) | 0,2241 / 0,3946 | 2 étages : factorisation + XGBoost | https://github.com/layer6ai-labs/vl6_recsys2018 |
| 2 | hello world! | 0,2234 / 0,3932 | auto-encodeur « cache-cache » + CNN sur les lettres du titre | https://github.com/hojinYang/spotify_recSys_challenge_2018 |
| 3 | Avito | 0,2153 / 0,3846 | 2 étages : LightFM (WARP) + XGBoost | https://github.com/VasiliyRubtsov/recsys2018 |
| 4 | Creamy Fireflies | 0,2202 / 0,3857 | ensemble de 5 méthodes pondéré par type de playlist | https://github.com/tmscarla/spotify-recsys-challenge |
| 7 | KAENEN | 0,2091 / 0,3747 | voisins + ALS, sans réseau profond | https://github.com/rn5l/rsc18 |

Source du tableau (scores, rangs, dépôts) : https://arxiv.org/pdf/1810.01520 (Tables 2 et 3). Le dépôt tmscarla est celui cité par l'article d'analyse ; le dépôt MaurizioFD/spotify-recsys-challenge décrit la même équipe (https://github.com/MaurizioFD/spotify-recsys-challenge).

**vl6, le détail utile** (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf) :
- Étage 1 : WRMF (factorisation matricielle pondérée par la confiance, apprise par moindres carrés alternés) rang 200, retrouve 20 000 candidats avec plus de 90 % de rappel ; on y ajoute les scores d'un CNN sur l'ordre des morceaux, d'un item-item et d'un user-user (voisinage cosinus), avec une correction anti-popularité (score x popularité^-(1-β), β = 0,6 et 0,9).
- Étage 2 : XGBoost en perte de classement par paires, 150 arbres de profondeur 10, entraîné sur 20 positifs et 20 négatifs par playlist ; les 5 scores de l'étage 1 servent de variables, plus des variables playlist, morceau et surtout « playlist-morceau » (recouvrement d'artiste/album, similarité moyenne), jugées les plus rentables.
- Gains mesurés en NDCG de validation : WRMF 0,335 ; item-item 0,353 ; mélange linéaire 0,373 ; après XGBoost 0,385, soit +0,012 pour l'étage 2 et +0,018 pour le mélange par rapport au meilleur modèle seul. Le voisinage seul égale ou bat la factorisation (même source).
- Un seul modèle sert toutes les longueurs de playlist, hors titre seul (même source).
- Coût : machine à 256 Go de RAM et GPU Titan V (même source) ; le dépôt demande au moins 100 Go de RAM et environ 1,5 jour de bout en bout (https://github.com/layer6ai-labs/RecSys2018). Reproduire à l'identique est impossible sur portable ; reproduire l'esprit est possible [?].

**Autres leçons** :
- Les voisinages bien réglés rivalisent avec des modèles complexes (KAENEN, rang 7 sans réseau profond) et la pondération IDF (inverse de la fréquence : on dévalue les morceaux omniprésents) corrige le biais de popularité (https://arxiv.org/pdf/1810.01520).
- Creamy Fireflies ajoute des « boosts » de post-traitement (favoriser les candidats proches des derniers morceaux fournis) (https://arxiv.org/pdf/1810.01520).
- Deux étages, factorisation, réseaux et reclassement par arbres : tous les finalistes combinent ces briques (https://arxiv.org/pdf/1810.01520).
- Les métadonnées audio ajoutées en piste créative n'ont donné aucun gain net et constant pour vl6 (https://arxiv.org/pdf/1810.01520).
- Hors de la liste officielle, aucun dépôt de « RP3beta » ou « SLIM » gagnant n'a été trouvé pour ce défi [?].

## 2. Travaux d'après 2018 : battent-ils un bon kNN + reclassement ?

- **EASE** (Steck, WWW 2019) : auto-encodeur linéaire sans couche cachée, matrice item-item apprise avec diagonale à zéro, solution en forme fermée (une inversion de matrice). Entraînement en moins de 2 min sur Netflix et moins de 20 min sur MSD (41 140 morceaux) sur 64 Go, ordres de grandeur plus rapide que SLIM (https://arxiv.org/pdf/1905.03375). Piège : coût en mémoire carré du nombre de morceaux et inversion en O(n^3) ; le papier suppose que la matrice tient en mémoire (même source). Si le catalogue du défi dépasse ~50 000 morceaux, il faut restreindre aux morceaux fréquents ou passer à ELSA/SANSA (variantes à mémoire réduite) (https://arxiv.org/html/2602.09935 ; code https://github.com/recombee/ELSA).
- **« Est-on vraiment en progrès ? »** (Dacrema et al., RecSys 2019) : sur 18 méthodes neuronales récentes, 7 seulement reproductibles, et des voisins simples les battent souvent ; aucune méthode lourde ne bat constamment factorisation ou modèles linéaires bien réglés (https://arxiv.org/pdf/1907.06902 ; https://arxiv.org/abs/1911.07698v2).
- **SASRec / BERT4Rec** (transformers de séquence, c'est-à-dire des réseaux qui lisent la liste des morceaux dans l'ordre) : l'avantage de BERT4Rec n'apparaît qu'après un entraînement très long (jusqu'à 30 fois plus) (https://arxiv.org/abs/2207.07483v1). Coût GPU élevé, hors budget portable [?].
- **Deezer, 2023** (Bendada et al., même société que le défi) : sur le MPD, des transformers « représenter puis agréger » donnent le meilleur Recall (40,46 % pour FM-Transformer) et le meilleur NDCG, mais un kNN de session bien réglé atteint 27,66 % de NDCG contre 26,83 % pour un CNN et 28,22 % pour un GRU ; pour 2 morceaux visibles ou moins, les kNN battent les transformers. Entraînement : 3 à 4 min pour les kNN, 15 min à quelques heures pour les transformers sur un GPU Tesla P100 ; les titres sont ignorés dans cette étude (https://arxiv.org/pdf/2304.09061v1.pdf). Code : https://github.com/deezer/APC-RTA. Lecture : les transformers gagnent d'une marge réelle mais modeste, seulement avec assez de morceaux, et avec GPU.
- **Graphes (LightGCN)** : aucune comparaison MPD trouvée contre kNN [?].
- **Two-tower** (deux réseaux qui plongent playlists et morceaux dans le même espace) : RecTools propose DSSM (https://rectools.readthedocs.io/en/latest/features.html) ; gain non démontré ici [?].
- **Embeddings audio** : LARP (encodeur audio+texte contrastif) aide les morceaux jamais vus (Recall@10 0,0406 contre 0,0156 pour le meilleur concurrent avec ItemKNN sur MPD), avec 2 GPU A40 et ~45 époques ; l'audio seul est très faible (R@10 0,0012 contre 0,0075 pour le texte seul) (https://arxiv.org/html/2406.14333v1). Pour nous : l'audio sert d'appoint pour les morceaux absents des playlists d'entraînement, pas de signal principal.
- **LLM pour le titre seul** : aucune source chiffrée trouvée sur le MPD [?].

Verdict : à budget portable et 20 h, un kNN/EASE/ALS plus un reclassement par arbres reste la ligne la plus sûre ; un transformer léger n'est qu'un candidat d'extension, utile surtout pour 10 morceaux et plus.

## 3. Titre seul (démarrage à froid)

Le titre est le seul signal pour 702 playlists sur 7 000 (10 %). Les gagnants 2018 :
- vl6 : factorisation SVD d'une matrice « titre » contre « playlists et morceaux » : R-prec 0,1106 contre 0,0395 pour « les plus populaires » ; minutes de calcul (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf).
- hello world! : CNN sur les lettres du titre (un modèle qui lit les caractères) qui prédit les morceaux, pondéré plus fort pour les playlists courtes (https://arxiv.org/pdf/1810.01520).
- KAENEN : appariement de chaînes sur titres découpés et racinisés, plus ALS où les titres uniques jouent le rôle d'utilisateurs, complété par les morceaux populaires (https://arxiv.org/pdf/1810.01520).
- D2KLab : fastText (vecteurs de mots à base de n-grammes de caractères) sur les titres (https://arxiv.org/pdf/1810.01520).
- Avito : un LightFM entraîné sur les titres, ses sorties fusionnées avec celles des playlists (https://arxiv.org/pdf/1810.01520).
- Constat des organisateurs : les titres ne sont pas bien exploités, les modèles surapprennent les titres vus ; ils sont même moins bons quand le titre est ajouté aux 5 premiers morceaux (types 2 vs 3) (https://arxiv.org/pdf/1810.01520).

Aujourd'hui (proposition, non démontrée sur ce défi [?]) : encoder le titre avec un encodeur de phrases multilingue, par exemple paraphrase-multilingual-MiniLM-L12-v2 (50+ langues, vecteur 384 dim, longueur max 128) (https://sbert.net/docs/pretrained_models.html), chercher les k playlists d'entraînement de titre voisin, et additionner leurs morceaux pondérés par la similarité et par l'inverse de la popularité. Mélanger avec un TF-IDF de n-grammes de caractères et un SVD de vl6, le tout comme variantes à comparer en validation locale. Le titre est probablement multilingue [?]. Les titres courts et rares (« mix 3 ») resteront durs.

## 4. Bibliothèques (pip, Windows ou Mac)

- **implicit** : ALS, BPR, LMF, item-item (cosinus, TF-IDF, BM25), pip direct sur Windows/Mac en CPU ; le GPU exige CUDA 13 + rmm sous Linux. Piège : sans OPENBLAS_NUM_THREADS=1 (ou MKL_NUM_THREADS=1) c'est nettement plus lent (https://raw.githubusercontent.com/benfred/implicit/main/README.md).
- **RecBole** : cadre PyTorch avec nombreux modèles (SASRec, LightGCN, etc.), installable par pip, Windows 10 listé (https://raw.githubusercontent.com/RUCAIBox/RecBole/master/README.md). Piège : lourd à cadrer sur un protocole de masquage sur mesure [?] ; à éviter sous pression.
- **RecTools** (MTS) : EASE (matrice dense), wrappers implicit, ItemKNN, SASRec/BERT4Rec/DSSM, et un module de reclassement avec CatBoost ; pas de LightGBM confirmé (https://rectools.readthedocs.io/en/latest/features.html). Piège : colonnes aux noms imposés.
- **faiss** : recherche de voisins rapide ; `pip install faiss-cpu` a des wheels Windows (OpenBLAS), mais plus de GPU sur PyPI depuis la 1.7.3 (https://pypi.org/project/faiss-cpu/). Utile pour l'étape titre et pour les embeddings ; inutile sous quelques centaines de milliers de vecteurs, un produit matriciel suffit [?].
- **LightGBM** : `LGBMRanker` avec perte lambdarank ; il faut des étiquettes entières et un tableau `group` (taille de chaque liste) dont la somme égale le nombre de lignes ; `lambdarank_truncation_level` règle la coupe du DCG (https://lightgbm.readthedocs.io/en/stable/Advanced-Topics.html). `rank_xendcg` est annoncé plus rapide pour une performance proche (https://lightgbm.readthedocs.io/en/stable/Parameters.html). XGBoost, utilisé par vl6 et Avito, se règle en classement par paires (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf).
- **sentence-transformers** : voir §3 ; piège : la longueur max 128 et le temps d'encodage CPU non mesuré, à tester (https://sbert.net/docs/pretrained_models.html) [?].
- **LightFM** : utilisé par Avito (https://arxiv.org/pdf/1810.01520) ; l'installation pip échoue souvent sur Windows (compilation) (discussion générale non vérifiée) [?].
- **polars / duckdb** : lecture Parquet et jointures hors mémoire, déjà proposés par l'organisateur ; piège connu non sourcé [?].

## 5. Pièges d'évaluation

- **Validation locale** : vl6 a tiré des playlists du MPD avec la même répartition de longueurs que le test, découpé chacune comme le test (n premiers morceaux visibles, le reste masqué) ; il note que les gains locaux se transposaient au classement public (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf). Pour nous : retirer ces playlists de l'entraînement, appliquer les six masques (titre seul, titre+1er, 5 premiers sans titre, 10 premiers sans titre, titre+10 premiers, titre+25 au hasard), au moins ~700 playlists par scénario, et rapporter le score par scénario puis le score moyen pondéré.
- **Poids des scénarios** : 3 500 sur 7 000 (50 %) sont « titre + 10 premiers » ; les autres pèsent 10 % chacun environ (calcul à partir de l'énoncé). Si le score final est la moyenne sur l'ensemble des playlists, l'effort doit suivre ce poids ; la formule exacte d'agrégation n'est pas connue [?].
- **Étage 2 sur un jeu à part** : le reclassement ne doit pas s'entraîner sur les mêmes playlists que l'étage 1, sinon il apprend des scores trop beaux ; vl6 a pour cela réservé 90 000 playlists dédiées (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf).
- **Ordre** : les morceaux fournis étant les premiers, les voisins avec les derniers fournis comptent plus (boosts de Creamy Fireflies) (https://arxiv.org/pdf/1810.01520). Les morceaux au hasard rendent la tâche plus facile que les premiers morceaux, car les premiers sont trop semblables entre eux (https://arxiv.org/pdf/1810.01520). Conséquence : le scénario « 25 au hasard » devrait avoir le score le plus haut ; s'il ne l'a pas, il y a un bug de masquage [?].
- **Surajustement au classement public** : avec une soumission par heure (environ 20 au total), le risque est de choisir selon le bruit de la partie publique ; la littérature (Ladder) montre qu'un classement public attaqué par des soumissions adaptatives se surajuste (https://arxiv.org/abs/1502.04585) et qu'une variante de rapport lissé existe (https://arxiv.org/pdf/1607.00091). Règle pratique : ne soumettre qu'une amélioration locale significative, jamais un réglage choisi sur le classement [?].
- **Métrique** : le Recall@50 plafonne bas quand il y a beaucoup de morceaux masqués ; l'IDCG utilise min(50, masqués) selon l'énoncé. Toujours rendre 50 morceaux distincts, hors fournis ; pas de variante plus courte.
- **Exclusions** : retirer les morceaux fournis de la liste avant le classement ; sinon la liste contient des morceaux gaspillés [?].

## 6. Ordre d'attaque (gains attendus d'après la littérature ; ce sont des estimations [?])

Les gains relatifs viennent de vl6 : de WRMF seul à l'ensemble final, environ +15 % en NDCG de validation (0,335 vers 0,385) (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf).

- **Palier 1 h** : banc de validation (six masques) + baseline « populaires » + item-item cosinus avec correction anti-popularité (β ≈ 0,9) ; première soumission pour caler le score public. Gain attendu : très au-dessus de la baseline officielle 0,036 [?].
- **Palier 4 h** : ajouter user-user, ALS (implicit) et EASE sur les morceaux fréquents ; mélange linéaire à poids sur grille courte (vl6 : pas de 0,1, 6 valeurs, pour limiter le surajustement) ; version titre seul : voisins de titres par encodeur de phrases + SVD de vl6. Gain attendu : mélange +5 % de NDCG sur le meilleur modèle seul (vl6) [?].
- **Palier 10 h** : LightGBM lambdarank sur 200 à 1 000 candidats par playlist (pas 20 000 sur portable) avec les scores de l'étage 1 comme variables, plus variables playlist, morceau, recouvrement d'artiste, similarité avec les embeddings collaboratifs fournis (déquantifiés : valeur int8 x échelle du morceau) ; entraîné sur un jeu à part. Gain attendu : +3 % de NDCG sur le mélange (vl6) [?].
- **Palier 20 h** : réglages par scénario (poids différents titre seul / 1 / 5 / 10 / 25), boosts d'ordre pour les premiers morceaux, éventuellement un transformer léger ou le CNN de vl6 comme source de candidats supplémentaire (le CNN avait pourtant le pire score seul mais le poids le plus fort dans le mélange (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf)). L'audio : seulement pour les morceaux absents des playlists d'entraînement [?].

**Partage à deux** (suggestion [?]) :
- Personne A : banc de validation, kNN, ALS, EASE, mélange, candidats.
- Personne B : branche titre (encodeur de phrases, SVD, n-grammes), puis variables et LightGBM.
- Point de jonction vers 4 h : format commun des candidats (playlist, morceau, score par modèle) pour que B entraîne l'étage 2 sans attendre A.

## Lacunes à signaler

- Aucun code ou score publié de EASE, SLIM, RP3beta ou LightGCN sur le MPD n'a été trouvé ; la place de ces baselines sur ce défi est une hypothèse [?].
- Aucune source sur le défi Deezer x Unaite lui-même (recherche vide) : taille du catalogue, présence de doublons, langue des titres inconnues [?].
- Le dépôt layer6ai-labs/RecSys2018 (README lu) et vl6_recsys2018 (cité par l'article d'analyse) désignent le même projet, la cible exacte reste à confirmer [?].

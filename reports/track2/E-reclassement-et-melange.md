# E. Le second étage : mélanger et reclasser les candidats

Décision débloquée : comment tirer 50 morceaux bien classés de plusieurs générateurs, pour maximiser exactement notre score.
Recherche du 28 nov. 2026. Un lien par affirmation ; `[?]` = non vérifié, déduction ou estimation. Ne répète pas `terrain-4-track2-etat-de-lart.md`.

## 0. Version simple

Plusieurs « rabatteurs » (les **générateurs** : cooccurrence, voisins, factorisation, titre) proposent chacun des morceaux plausibles, les **candidats**. Un « juge » (le **reclasseur**) relit ces quelques centaines de candidats avec plus d'indices et garde les 50 meilleurs. Trois résultats commandent tout le reste :
1. Notre score récompense surtout le fait d'**avoir** le bon morceau dans les 50, peu sa place exacte (§5, calcul).
2. Un seul classement, par probabilité décroissante d'être un morceau caché, sert à la fois le Recall et le NDCG (§5).
3. Le juge doit apprendre sur des playlists que les rabatteurs n'ont jamais vues en entier, sinon il apprend à tricher (§3).

## 1. Le mélange simple (à faire avant tout reclasseur)

- **Somme pondérée de scores normalisés** (on ramène chaque score à la même échelle puis on additionne avec un poids par générateur). vl6 centre-réduit chaque score (moyenne 0, écart-type 1) puis choisit les poids un par un dans {0 ; 0,1 ; … ; 0,5}, ensemble volontairement petit contre le surapprentissage ; poids retenus 0,1 / 0,4 / 0,3 / 0,3 (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf).
- **RRF** (fusion par rangs réciproques : chaque liste donne 1/(k + rang) à un morceau, on additionne) : k = 60 fixé par les auteurs, résultat presque plat de k = 50 à 90 (MAP 0,2144 à 0,2147), et meilleur que le meilleur système seul sur 3 collections TREC sur 4 (https://cormack.uwaterloo.ca/cormacksigir09-rrf). **Borda** (chaque liste donne N − rang points) : aucune mesure propre trouvée `[?]`.
- **Lequel prendre** : la somme pondérée bat RRF dès qu'on a des exemples pour régler le poids, le choix de la normalisation compte peu, un petit jeu d'exemples suffit à caler le poids, et RRF réglé se transpose mal (https://dl.acm.org/doi/10.1145/3596512) ; chiffres repris d'un résumé de l'article : 0,454 contre 0,425 de NDCG sur MS MARCO (https://loams.dev/blog/hybrid-retrieval-fusion). Nous avons des milliers de playlists étiquetées : somme pondérée, RRF gardé comme repère sans réglage et comme variable du reclasseur.
- **Poids par scénario** : Creamy Fireflies (4e en 2018) pondère ses 5 modèles par catégorie de playlist et par longueur (https://arxiv.org/pdf/1810.01520), avec un dossier d'optimisation bayésienne dans son dépôt (https://github.com/tmscarla/spotify-recsys-challenge).
- **Régler vite** : Optuna (bibliothèque qui essaie des réglages en apprenant des essais précédents) a servi au 5e d'OTTO pour les poids de ses matrices (https://www.kaggle.com/competitions/otto-recommender-system/writeups/nikhilmishra-6th-place-solution). Chez nous : scores rangés dans un tableau dense playlists × candidats × générateurs, une évaluation = un produit et un tri ; 200 essais par scénario en moins d'une minute `[?]`. À défaut, descente par coordonnées (on bouge un poids à la fois, on garde s'il améliore), comme vl6.
- **Gain typique du mélange sur le meilleur modèle seul** : +5,7 % de NDCG chez vl6 (0,353 vers 0,373) (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf) ; +2,6 % chez OTTO en passant de 3 à 20 matrices de covisite par règles (0,575 vers 0,590) (https://www.kaggle.com/competitions/otto-recommender-system/writeups/g-b-d-t-3rd-place-using-only-rules-achieves-lb-0-5) ; +2 % chez un médaillé H&M en mélangeant deux stratégies (0,0286 vers 0,0292) (https://github.com/Wp-Zhang/H-M-Fashion-RecSys).
- Candidat absent d'un générateur : score au minimum de la liste après normalisation, plus un drapeau « absent » pour le reclasseur `[?]`.

## 2. Le reclassement appris

**Apprendre à ordonner** : un modèle d'arbres reçoit une ligne par couple (playlist, candidat), avec des variables et une étiquette 1 (morceau caché) ou 0, et apprend un score ; les lignes d'une même playlist forment un **groupe**, et la perte compare les candidats à l'intérieur du groupe.

| Outil | Pour nous | Source |
|---|---|---|
| LightGBM `lambdarank` sur CPU | **Choix de départ** : le plus rapide (MS-LTR, 2,27 M lignes × 137 variables, 500 arbres : 70 s contre 98 s pour XGBoost hist, 16 fils) et le plus sobre (0,94 Go contre 7,5 Go) | https://lightgbm.readthedocs.io/en/stable/Experiments.html |
| LightGBM sur GPU | La version CUDA n'existe pas sous Windows ; la roue pip sait faire `device=gpu` (OpenCL, histogrammes seuls). À éviter : gain incertain `[?]` | https://lightgbm.readthedocs.io/en/latest/Installation-Guide.html |
| XGBoost `rank:ndcg`, `device="cuda"` | La roue Windows a le GPU. Plan B si le CPU dépasse 10 min par entraînement ; `lambdarank_pair_method="topk"` et `lambdarank_num_pair_per_sample` un peu au-dessus de k | https://xgboost.readthedocs.io/en/stable/install.html ; https://xgboost.readthedocs.io/en/stable/tutorials/learning_to_rank.html |
| CatBoost `YetiRank` | 0,1 à 0,7 point de NDCG@10 devant LightGBM sur 6 jeux publics (Web30K 52,31 contre 52,21 ; Istella-S 77,15 contre 76,48) ; GPU en mode « Classic » seulement. À garder comme second modèle à moyenner | https://arxiv.org/html/2204.01500 ; https://catboost.ai/docs/en/concepts/loss-functions-ranking |

- L'écart entre bibliothèques est petit et de signe variable : H&M 1er, CatBoost « bien pire » que LightGBM (https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations/discussion/324070) ; H&M 11e, l'inverse (https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations/writeups/11th-place-solution) ; OTTO 3e, CatBoost +0,0006 trouvé après coup (https://github.com/cdeotte/Kaggle-OTTO-Comp). Les variables comptent plus que l'outil.
- **Classement ou classification ?** vl6 : la perte par paires bat l'entropie croisée (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf). H&M 6e, à 220 candidats : `lambdarank` 0,0400 contre binaire 0,0396 (https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations/writeups/hard2rec-6th-place-solution). Avantage `lambdarank`, faible.
- **Paramètres de départ LightGBM** (proposition `[?]`, à partir des sources) : `objective=lambdarank`, `metric=ndcg`, `eval_at=[50]`, `learning_rate=0.05`, `num_leaves=127`, `min_data_in_leaf=100`, `feature_fraction=0.7`, `bagging_fraction=0.8` avec `bagging_by_query=true` (tirage par playlist entière, depuis la 4.6), `lambda_l2=10`, 2 000 arbres au plus avec arrêt anticipé (on arrête quand le score d'un jeu témoin ne monte plus). Repère : vl6 gagnait avec 150 arbres de profondeur 10.
- **Troncature** : `lambdarank_truncation_level` (nombre de premières places sur lesquelles la perte se concentre) vaut 30 par défaut ; la doc conseille « un peu au-dessus de k ». Pour nous 60, puis essai à 100, car c'est la frontière du rang 50 qui décide du Recall (https://lightgbm.readthedocs.io/en/latest/Parameters.html).
- **Taille du jeu** : vl6, 90 000 playlists, 20 positifs + 20 négatifs chacune, 3,5 M de lignes, « suffisant » (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf). OTTO : passer de 20 % à 100 % des sessions d'entraînement du reclasseur, +0,005 (0,587 vers 0,592) (https://www.kaggle.com/benediktschifferer/discussion). Plus de playlists rapporte plus que plus de candidats.
- **Négatifs** (candidats proposés mais absents de la partie cachée) : les gagnants les sous-échantillonnent pour une raison de mémoire : 1er OTTO, 5 à 40 % des négatifs gardés « pour que ça tienne sur ma machine » (https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution) ; 1er H&M, 1 à 2 M de négatifs par semaine (https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations/discussion/324070). Notre volume tient sans échantillonner (§7) : on garde tout, la métrique d'entraînement reste fidèle.
- **Positifs** : seulement ceux qui figurent parmi les candidats. Ajouter les morceaux cachés non retrouvés a cassé le lien score local / classement d'un médaillé H&M (https://tech.andpad.co.jp/entry/2022/05/19/100000) ; un autre retire les groupes sans aucun positif (https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations/writeups/zkmrd-23th-place-solution).
- **Combien de candidats** : 80 puis 120 pour un top 20, +0,001 seulement (OTTO 5e, lien du §1) ; 120 contre 220 : rien ; 1 000 : `lambdarank` chute à 0,0381 (H&M 6e, lien ci-dessus). Soit 4 à 6 fois k : 200 à 300 pour notre top 50, à trancher par le **rappel plafond** (part des morceaux cachés présents dans les N candidats, borne haute du Recall final).
- **Gain du reclasseur sur le mélange** : +3,2 % de NDCG chez vl6 (0,373 vers 0,385) ; +1,9 % chez OTTO (+0,011) (liens du §1).

## 3. Construire le jeu d'entraînement sans fuite

**Fuite** : une variable contient, sans qu'on le voie, la réponse à prédire.
- **L'erreur classique.** On compte les cooccurrences sur tout le train, puis on masque des playlists de ce même train pour entraîner le reclasseur. Chaque morceau caché a alors cooccurré au moins une fois avec les morceaux visibles, à cause de la playlist elle-même. Le reclasseur apprend « score de cooccurrence = vérité », le score local s'envole, le classement public s'effondre. vl6 l'écrit : le second étage « ne peut pas être entraîné sur le même jeu » que le premier (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf). Même piège pour la popularité, l'ALS, l'index des titres, les rangs moyens.
- **Le schéma de vl6, à copier** : 9 000 playlists de validation + 90 000 pour le reclasseur, découpées comme le test ; leur partie visible rejoint l'entraînement du premier étage, leur partie cachée sert d'étiquette (même lien).
- **Notre découpe** `[?]` : A = tout le reste (générateurs) ; B = 60 000 playlists masquées selon les six scénarios, aux proportions du test (reclasseur) ; V = 14 000 (réglages, arrêt anticipé, poids du mélange) ; V2 = 7 000 jamais regardées avant le contrôle final. Les générateurs voient A + les parties visibles de B, V, V2.
- **Soumission** : on réentraîne les générateurs sur tout (A + B + V + V2 entiers + visibles du test) et on applique le reclasseur tel quel. C'est le « même pipeline lancé deux fois » de Chris Deotte (3,5 semaines pour entraîner, 4,5 pour inférer) (https://github.com/cdeotte/Kaggle-OTTO-Comp). Les comptages bruts grossissent avec le corpus : donner au reclasseur des rangs et des scores normalisés dans la liste plutôt que des comptes absolus `[?]`.
- **Plis** (on coupe les données en K parts, chaque part reçoit des scores « hors pli », calculés par des modèles qui ne l'ont pas vue) : utile seulement si le corpus est petit ; coûte K entraînements des générateurs. OTTO 7e sépare ses matrices par période pour rester « sans fuite » (https://www.kaggle.com/competitions/otto-recommender-system/writeups/jack-toshi-k-7th-place-solution). Astuce pour les modèles à comptage : retirer du compte global la contribution de la playlist elle-même, exact et sans réentraînement `[?]`.
- **Test anti-fuite à écrire** : aucune playlist de B, V, V2 ne figure en entier dans l'entrée d'un générateur ; et le score local du reclasseur sur V reste proche du score public (vl6 et le 1er OTTO rapportent une corrélation quasi parfaite quand la découpe est saine : https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution).

## 4. Les variables qui rapportent

Classées par rendement observé ; viser 35 variables d'abord, 60 ensuite.
1. **Sorties du premier étage** : score, rang, score normalisé de chaque générateur, score du mélange, RRF, nombre de générateurs qui proposent le candidat. Le rang du premier étage est « la variable importante » du 5e OTTO (lien §1) ; vl6 : les arbres retrouvent le niveau du mélange en quelques arbres puis l'améliorent (lien §3).
2. **Couple playlist-morceau**, le groupe qui a donné « la plus grosse amélioration » chez vl6 (lien §3) : somme, maximum, moyenne des cooccurrences du candidat avec les morceaux visibles ; les mêmes avec les 1, 3 et 5 derniers visibles ; nombre de visibles avec lesquels il cooccurre ; part des visibles du même artiste, du même album ; même artiste ou album que le dernier visible. Chez OTTO, la plupart des 744 variables du 3e sont « score item-item × poids de position, puis agrégat » (https://github.com/TheoViel/kaggle_otto_rs).
3. **Ordre** : nombre de fois où le candidat suit de près le dernier visible dans le train (comptage orienté). TailBoost (favoriser les proches des derniers morceaux) améliore « nettement » le NDCG ; AlbumBoost joue quand les deux derniers visibles sont du même album (https://github.com/tmscarla/spotify-recsys-challenge). Sans objet pour « 25 au hasard » : la variable scénario laisse le modèle le savoir.
4. **Morceau** : nombre de playlists du train qui le contiennent (log), son rang ; `popularity_rank` ; écart entre sa popularité et la popularité moyenne des visibles ; position relative moyenne dans les playlists. La popularité « marche bien une fois mise en rang » (1er OTTO, lien §3).
5. **Embeddings** (vecteurs fournis qui placent les morceaux proches quand ils sont écoutés ensemble) : cosinus (mesure d'alignement de deux vecteurs) entre le candidat et la moyenne des visibles, le plus proche visible, le dernier visible ; idem audio. Les similarités d'embeddings agrégées (min, max, moyenne) font partie des variables de l'équipe OTTO 27e (https://www.kaggle.com/competitions/otto-recommender-system/writeups/dreamteam-ex-27th-place-solution).
6. **Playlist** : scénario, nombre de visibles, présence du titre, homogénéité (cosinus moyen entre visibles, nombre d'artistes distincts rapporté au nombre de visibles), popularité moyenne des visibles. L'homogénéité est l'une des variables playlist les plus utiles de vl6 (lien §3).
7. **Titre** : score du générateur titre ; cosinus entre le titre et le titre moyen des playlists qui contiennent le candidat ; mots du titre retrouvés dans `artist_name`, `album_title`, `song_title` `[?]`.
8. **Versions** : le candidat a le même (`song_title`, `artist_name`) qu'un visible ; part de cette version parmi toutes les versions du titre `[?]`.
- Rendement décroissant : de 78 à environ 500 variables, +0,004 seulement (0,592 vers 0,596) (lien OTTO 27e ci-dessus). L'ablation du 1er OTTO : retirer les variables de session coûte 0,0002, retirer celles du morceau 0,0035 (lien §3).

## 5. Optimiser notre métrique, exactement

- **Un seul modèle.** Si l'on range par probabilité décroissante d'être caché, on obtient le meilleur résultat espéré : c'est le principe de classement par probabilité (https://www.staff.city.ac.uk/~sbrp622/papers/foundations_bm25_review.pdf), et le DCG espéré à pertinence binaire est maximal dans cet ordre (http://web4.cs.ucl.ac.uk/staff/jun.wang/papers/2010-sigir10-optranker.pdf). Le Recall@50 prend les 50 premiers de ce même ordre. Pas de compromis à arbitrer à l'intérieur d'une playlist, donc pas de second objectif `[?]`.
- **La place compte peu, la présence beaucoup** (calcul fait sur notre `score.py`). Le gain d'un morceau trouvé vaut 1 au rang 1, 0,29 au rang 10, 0,18 au rang 50 ; l'idéal (IDCG, DCG d'une liste parfaite) vaut 12,90 pour 50 cachés ou plus. Un morceau **de plus** au rang 50 rapporte 0,0137 de NDCG à la playlist ; **remonter** un morceau du rang 50 au rang 10 rapporte 0,0088. Trouver bat ordonner.
- **Moyenne harmonique de deux moyennes.** H = 2NR/(N+R) avec N et R moyennés sur toutes les playlists : une playlist à zéro n'annule rien, seuls les deux totaux comptent. Aux valeurs du premier (N = 0,217, R = 0,154) : +0,01 de Recall vaut +0,0068 de score, +0,01 de NDCG vaut +0,0034. Le rapport est (N/R)², soit 2 : **le Recall pèse double**. À recalculer avec nos propres N et R.
- **Ce qu'il faut maximiser par scénario** : a·N_s + b·R_s, avec a = 2R²/(N+R)² et b = 2N²/(N+R)² pris sur le score global (aujourd'hui environ N_s + 2·R_s). La moyenne harmonique calculée sur le seul scénario donne un autre optimum. Un gain sur « titre + 10 » pèse cinq fois le même gain sur un autre scénario (3 500 playlists sur 7 000).
- **Longueur de la partie cachée.** Avec n cachés, un morceau trouvé vaut 1/n de Recall : les playlists à peu de cachés dominent le Recall moyen. Si n dépasse 50, le Recall plafonne à 50/n. Indice gratuit : si les trouvailles étaient réparties au hasard dans les 50, NDCG/Recall vaudrait n/50 au-delà de 50 cachés, 0,73 pour n = 20 et 0,57 pour n = 10 ; le classement affiche 1,41 pour les deux premiers et 1,66 pour la référence, donc les parties cachées du test dépassent nettement 50 morceaux en moyenne `[?]`. Contrôle à faire : notre banc ne retient que les playlists d'au moins 35 morceaux (`masquage.py`) ; comparer notre NDCG/Recall local à celui de notre première soumission, et ajuster ce seuil s'ils divergent.
- **Poids par scénario dans l'entraînement** : inutile si B reprend les proportions du test (50 % de « titre + 10 »). Un seul modèle pour toutes les longueurs chez vl6 (lien §3) ; au 5e OTTO, un modèle unique bat trois modèles séparés de 0,001 à 0,002 (lien §1). À tester ensuite : poids de groupe proportionnel à b/n + a/IDCG(min(n, 50)) `[?]`.
- **Titre seul** : garder le reclasseur seulement s'il bat le mélange sur V pour ce scénario ; vl6 traitait ce cas à part (lien §3).

## 6. Les post-traitements

- **Obligatoires** : retirer les morceaux fournis, dédoublonner, rendre 50 lignes (énoncé, `kickoff/track2-attendus.md`).
- **Complétion** quand il manque des candidats : popularité ciblée, comme les utilisateurs « à froid » complétés par les plus vendus de leur tranche d'âge chez H&M (https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations/writeups/zkmrd-23th-place-solution). Chez nous : populaires des playlists au titre voisin, puis populaires tout court `[?]`.
- **Versions multiples** d'un même titre : aucune source `[?]`. Mesure à faire en 10 minutes : part des playlists du train qui contiennent deux `song_id` de mêmes titre et artiste normalisés. Si elle est sous 2 %, garder une seule version par titre dans les 50 (la mieux notée) et écarter les doubles des visibles ; valider sur V2 avant d'activer.
- **Diversité d'artistes** : ne rien imposer. vl6 constate une diversité spontanée sans l'avoir optimisée (lien §3) ; toute règle qui remplace un candidat mieux noté par un moins bien noté baisse le Recall espéré (§5) `[?]`. La concentration (même artiste, même album) passe par les variables du §4.
- **Boosts hérités de 2018** : TailBoost et AlbumBoost pour les scénarios ordonnés, GapBoost pour « au hasard » (https://github.com/tmscarla/spotify-recsys-challenge) ; à convertir en variables plutôt qu'en règles, un seul réglage au lieu de trois `[?]`.
- **Moyenne de modèles** : 9 reclasseurs moyennés, +0,001 sur 0,604 (1er OTTO, lien §3) ; 6 modèles, +0,001 sur 0,03 (H&M 23e, lien ci-dessus). Petit gain, à garder pour la fin.

## 7. Plan chiffré sur notre machine (estimations `[?]`, sauf mention)

| Poste | Départ | Version haute |
|---|---|---|
| Playlists du reclasseur (B) | 40 000 | 60 000 |
| Candidats par playlist | 200 | 300 |
| Variables | 35 | 60 |
| Lignes | 8 M | 18 M |
| Mémoire brute en `float32` (nombre sur 4 octets) | 1,1 Go | 4,3 Go |
| Mémoire LightGBM après mise en classes (1 octet par valeur avec `max_bin=255`, doc LightGBM) | 0,3 Go | 1,1 Go |
| Entraînement, 1 000 arbres, 20 fils | 3 à 6 min | 10 à 20 min |
| Inférence test (7 000 × 300 = 2,1 M lignes) | moins de 30 s | moins de 1 min |

- Base du temps : 70 s pour 311 M de cellules et 500 arbres sur 16 fils de serveur (https://lightgbm.readthedocs.io/en/stable/Experiments.html) ; notre cas va de 280 M à 1 080 M de cellules, avec un surcoût pour le calcul des paires.
- **Rester sous 15,7 Go** : identifiants de morceaux et de playlists recodés en `int32` dès la lecture, scores en `float32`, drapeaux en `int8` (conseil central de Chris Deotte : toujours réduire les types, https://www.kaggle.com/competitions/otto-recommender-system/discussion/370210) ; une table Parquet (format de fichier en colonnes, compressé) par générateur et par jeu (B, V, V2, test) ; variables calculées par lots de 5 000 playlists et écrites au fur et à mesure ; jointures en `polars` paresseux (la requête n'est exécutée qu'à la fin, par morceaux) avec `scan_parquet` et `sink_parquet` (https://docs.pola.rs/user-guide/lazy/sources_sinks) ; libérer les matrices des générateurs avant de charger le jeu du reclasseur. Plusieurs équipes OTTO sont passées de pandas à polars pour la mémoire et la vitesse (https://www.kaggle.com/competitions/otto-recommender-system/writeups/kicchotto-20th-place-solution).
- GPU : inutile à ces volumes ; le 3e OTTO n'y recourait que pour des centaines de variables sur 32 Go de carte (https://github.com/TheoViel/kaggle_otto_rs).

## Ce qu'on code, dans l'ordre

| # | Action | Temps | Gain attendu (source) |
|---|---|---|---|
| 1 | Format commun des candidats (Parquet : playlist, morceau, score et rang par générateur) + rappel plafond à 50, 100, 200, 300, 500, par générateur, pour l'union et par scénario | 45 min | Fixe N ; repère vl6 : 60 % à 1 000 candidats, 90 % à 20 000 pour un top 500 (lien §3) |
| 2 | Découpe A / B / V / V2 + test anti-fuite | 45 min | Évite le faux gain local (§3) |
| 3 | Mélange pondéré par scénario, objectif a·N_s + b·R_s, RRF en repère ; première soumission mélangée | 1 h à 1 h 30 | +5,7 % de NDCG sur le meilleur modèle seul (vl6) |
| 4 | 35 variables (groupes 1 à 4 et 6) + LightGBM `lambdarank` sur B, mesuré sur V, par scénario | 2 h 30 à 3 h | +3,2 % sur le mélange (vl6) ; +1,9 % (OTTO 3e) |
| 5 | Post-traitements, un par un sur V2 : versions multiples, complétion, seuil de longueur du banc | 1 h | Non chiffré `[?]` |
| 6 | Variables titre, embeddings, ordre (groupes 3, 5, 7, 8) ; troncature 60 contre 100 | 2 h | +0,7 % pour six fois plus de variables (OTTO 27e) |
| 7 | Second modèle (CatBoost `YetiRank` ou LightGBM binaire) moyenné par rangs | 1 h | +0,2 % (1er OTTO) |
| 8 | Générateurs réentraînés sur tout, soumission, comparaison local / public (score et rapport NDCG/Recall) | 30 min par soumission | Contrôle |

Avant de paralléliser 4 et 6 : faire passer 500 playlists par toute la chaîne (candidats, variables, modèle, CSV validé).

## Pièges

- Générateur entraîné sur des playlists de B, V ou V2 entières : score local gonflé, classement public en chute (§3).
- Régler poids, arrêt anticipé et choix des variables sur V puis annoncer le score de V : garder V2 intact.
- Lire la métrique `ndcg@50` de LightGBM comme notre score : elle ignore les morceaux cachés absents des candidats. Toujours rejouer `score.py` sur la liste finale.
- Maximiser la moyenne harmonique scénario par scénario : faux objectif (§5).
- Ajouter aux positifs des morceaux cachés que les générateurs n'ont pas proposés (§2).
- Passer à 1 000 candidats en espérant du Recall : le reclasseur se dégrade (H&M 6e, §2).
- Comptes bruts en variables : leur échelle change quand on réentraîne sur tout le corpus (§3).
- Lignes d'une playlist non contiguës ou tableau `group` faux : la somme de `group` doit égaler le nombre de lignes (https://lightgbm.readthedocs.io/en/stable/Advanced-Topics.html) ; des groupes mélangés s'entraînent sans message d'erreur `[?]`.
- Classement public calculé sur une partie du test : un écart de quelques millièmes entre deux soumissions tient du bruit ; trancher sur V2 `[?]`.
- Banc local limité aux playlists de 35 morceaux et plus : la longueur des parties cachées, donc le poids du Recall, peut différer du test (§5).
- `float64` et `int64` par défaut : mémoire doublée sans rien gagner (§7).

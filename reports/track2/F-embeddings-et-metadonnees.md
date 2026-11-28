# F. Embeddings et métadonnées fournis par Deezer : quoi en faire

Décision débloquée : où brancher dans notre chaîne ce que les concurrents de 2018 n'avaient pas (vecteurs collaboratifs, audio, popularité, paroles), et dans quel ordre.
Recherche du 28 nov. 2026. Une URL par affirmation ; `[?]` = non vérifié ou déduction. « Mesuré ici » = chronométré sur notre portable avec des vecteurs de synthèse (le dataset n'est pas encore téléchargé). Complète `reports/terrain-4-track2-etat-de-lart.md` sans le répéter.

## 0. Version simple

Chaque morceau arrive avec une « adresse » sur une carte dessinée par Deezer : deux morceaux souvent écoutés ou rangés ensemble sont voisins. C'est l'**embedding collaboratif** (un embedding est une liste de nombres qui place un objet dans un espace où la proximité veut dire ressemblance). Notre cooccurrence, elle, ne connaît que nos playlists d'entraînement. La carte de Deezer a vu plus large (les sessions d'écoute), donc elle sait placer des morceaux que nos playlists montrent une ou deux fois.

Ce que dit la littérature. Chercher les voisins de la moyenne d'une playlist fait moins bien qu'un bon voisinage par cooccurrence. Les mêmes vecteurs, donnés au second juge (le reclassement) sous forme de similarités, font partie des variables qui pèsent dans les concours récents. Leur terrain propre est le morceau rare et la playlist à un seul morceau.

## 1. D'où vient probablement ce vecteur

- Deezer décrit publiquement deux familles. « TT-SVD » : une matrice de PMI (information mutuelle ponctuelle : à quel point deux morceaux apparaissent ensemble plus souvent que par hasard) calculée sur les cooccurrences dans les playlists, puis réduite par SVD (décomposition qui résume une grande matrice en vecteurs courts) à 128 dimensions (https://arxiv.org/pdf/2106.03819). « Mix-SVD », en production pour Track Mix : même recette sur playlists et listes de favoris, vecteurs recalculés chaque semaine (https://arxiv.org/html/2307.03045).
- La phrase de l'énoncé (« cooccurrences dans les playlists et les sessions d'écoute ») colle à cette famille ; dimension 128 probable, à lire dans le Parquet `[?]`.
- Deezer fabrique lui-même ses vecteurs de playlist en moyennant les vecteurs TT-SVD de leurs morceaux, plus des règles internes (https://arxiv.org/pdf/2106.03819). La moyenne est donc le point de départ légitime.
- Dans ces SVD, la **norme** (longueur du vecteur) mesure l'importance du morceau dans sa communauté musicale, et les morceaux d'une même communauté s'alignent sur un même « pic » partant de l'origine (https://arxiv.org/html/2307.01212v1). Les vecteurs à forte norme restent stables d'un mois sur l'autre, ceux à faible norme deviennent vite obsolètes (même source) : la norme sert aussi d'indice de fiabilité du vecteur.

## 2. Du vecteur de morceau au vecteur de playlist

| Méthode | Ce qu'on sait | Source |
|---|---|---|
| Moyenne simple (centroïde : le point milieu des morceaux visibles) | Sur le MPD, MF-AVG : NDCG 24,46 % et Recall 32,64 % contre 27,66 % et 36,94 % pour le voisinage SKNN ; biais de popularité le plus fort (21,37 %) et couverture du catalogue la plus faible (1,07 % contre 12,64 %) | https://arxiv.org/pdf/2304.09061 |
| Limite théorique de la moyenne | Sur des vecteurs Deezer réels, les voisins d'une moyenne ne contiennent presque jamais les morceaux moyennés : cohérence d'au plus 14 % (TT-SVD, 50 000 morceaux) et 6 % (2 M de morceaux), en baisse quand on moyenne plus de morceaux ; centrer les vecteurs (retirer la moyenne globale) aide un peu | https://arxiv.org/pdf/2308.12767 |
| Derniers k morceaux | Sessions d'achat : derniers 5 (R@20 53,38) > derniers 3 (53,08) > moyenne (52,73) > dernier seul (52,34) : écarts faibles | https://arxiv.org/html/2405.00986v1 |
| Moyenne pondérée par la récence | Pinterest : +28 % de pertinence et +14 % de rappel sur « dernier élément seul » | https://cs.stanford.edu/~jure/pubs/pinnersage-kdd20.pdf |
| Plusieurs centroïdes (regrouper les morceaux visibles, garder un médoïde, c'est-à-dire un vrai morceau représentant chaque groupe) | Pinterest : +110 % sur « dernier élément seul », soit quatre fois le gain de la moyenne pondérée ; k-means donne +91 % | https://cs.stanford.edu/~jure/pubs/pinnersage-kdd20.pdf |
| Concaténer les sommes des 1, 2, 5 et 20 derniers, puis un petit réseau | Solution publiée au RecSys Challenge 2022 : bat GRU4Rec et BERT4Rec sur cette tâche ; normaliser les vecteurs de morceaux y réduit le biais de popularité | https://dl.acm.org/doi/fullHtml/10.1145/3556702.3556851 |
| Attention apprise (un transformer qui pondère les morceaux) | MPD : NDCG 29,04 %, Recall 39,76 %, au-dessus du voisinage, mais environ 5 h d'entraînement sur GPU P100 | https://arxiv.org/pdf/2304.09061 |

Lecture pour nous :
- La moyenne seule perd contre la cooccurrence d'environ 3 points de NDCG (tableau). Elle s'ajoute à la cooccurrence, comme source de candidats ou comme variable.
- Une playlist est plus homogène qu'un historique Pinterest : le gain des centroïdes multiples sera plus petit que +110 % `[?]`. La version sans regroupement est gratuite : chaque morceau visible cherche ses propres voisins, puis on additionne les scores. C'est ce que fait Mix-SVD pour un seul morceau de départ (https://arxiv.org/html/2307.03045).
- Scénario « 25 morceaux au hasard » : l'ordre ne porte rien, donc moyenne ou voisins par morceau. Scénarios « premiers morceaux » : les derniers visibles comptent plus, comme les « boosts » de Creamy Fireflies en 2018 (https://arxiv.org/pdf/1810.01520).
- Scénario « titre + 1 morceau » (10 % du test) : les voisins de l'unique morceau dans l'espace Deezer sont exactement le produit Track Mix (https://arxiv.org/html/2307.03045) ; c'est là que la recherche de voisins par embedding a le plus de chances de battre la cooccurrence `[?]`.

## 3. Cosinus ou produit scalaire, int8 ou float, faut-il normaliser

- **Cosinus** = angle entre deux vecteurs, longueur ignorée. **Produit scalaire** = angle et longueurs. Sur les SVD de Deezer, le cosinus donne la même note à tous les morceaux d'une communauté, populaires ou non ; le produit scalaire remonte toujours le morceau de plus forte norme et mélange les tubes des communautés voisines (https://arxiv.org/html/2307.01212v1). Le choix dépend de la tâche (même source) : tester les deux.
- Conséquence pratique (calcul) : pour le cosinus, l'échelle par morceau s'annule. On garde la matrice d'entiers, on divise chaque ligne par sa propre norme, et `collaborative_embedding_scale` ne sert qu'à retrouver la vraie norme, à garder comme variable.
- Deux moyennes différentes à comparer : moyenne des vecteurs bruts (entiers × échelle, les morceaux à forte norme dominent) et moyenne des vecteurs normalisés (un morceau, une voix) `[?]`.
- La **quantification** (arrondir chaque nombre sur 255 niveaux) est déjà faite par Deezer, on ne peut pas la défaire. Son coût est faible : −1,05 % de nDCG@10 en moyenne sur 7 jeux de recherche de texte (https://www.elastic.co/search-labs/blog/evaluating-scalar-quantization). Mesuré ici : 98,1 % des 50 plus proches voisins conservés entre float32 et int8 à échelle par vecteur, sur des vecteurs gaussiens de dimension 128 (cas défavorable, sans structure).
- Stockage : int8 sur disque et en RAM (128 Mo par million de morceaux en dimension 128, mesuré ici) ; float32 pour calculer sur CPU (512 Mo par million, mesuré ici). float16 seulement sur GPU : avec numpy sur CPU, le produit en float16 est 10 fois plus lent qu'en float32 (mesuré ici).

## 4. Chercher les voisins sur 1 à 2 millions de vecteurs

**Pas d'index approché.** La recherche approchée (ANN : on accepte de rater quelques voisins pour aller plus vite) se justifie quand on fait des millions de requêtes. Le guide de Faiss dit que pour 1 000 à 10 000 recherches, le calcul direct est le plus efficace et le seul exact (https://github.com/facebookresearch/faiss/wiki/Guidelines-to-choose-an-index). Nous avons 7 000 playlists de test et 7 000 de validation.

| Option | Verdict pour notre machine | Source |
|---|---|---|
| numpy, produit direct par lots de 256 | Mesuré ici sur 1 M × 128 : 1,25 s le produit, 4,6 s la sélection des 500 meilleurs ; 23 ms par requête, soit 2 min 40 pour 7 000 requêtes (5 min 20 à 2 M). Le tri coûte plus que le produit | mesure locale |
| `faiss-cpu` (`IndexFlatIP`, exact) | Wheels Windows x86-64 sur PyPI, version 1.15.1 ; tri des meilleurs plus rapide que numpy `[?]` | https://pypi.org/project/faiss-cpu/ |
| `faiss-gpu` | Wheel PyPI 1.16.0 pour Linux seulement (CUDA 12) : WSL obligatoire, inutile à notre échelle | https://pypi.org/project/faiss-gpu/ |
| PyTorch sur GPU, `matmul` puis `topk` | 2 M × 128 en float16 = 512 Mo de mémoire GPU (calcul) ; un lot de 256 requêtes produit 1 Go de scores en float16 (calcul) : tient dans 8 Go. Secondes au lieu de minutes `[?]`. Recette officielle sans index | https://github.com/facebookresearch/faiss/wiki/Brute-force-search-without-an-index |
| `usearch` | Wheels Windows ; son int8 n'est valable que pour le cosinus et renormalise les vecteurs | https://pypi.org/project/usearch/ |
| `hnswlib` | Source seule sur PyPI (0.8.0) : il faut un compilateur C++ sous Windows | https://pypi.org/project/hnswlib/ |
| `scann` | Linux seulement | https://pypi.org/project/scann/ |

- Un index ne redevient utile que si on précalcule les voisins de chaque morceau du catalogue (1 à 2 M de requêtes) : 6 h au rythme numpy mesuré (calcul), quelques minutes sur GPU `[?]`. Dans ce cas, PyTorch GPU par lots, ou limiter aux morceaux présents dans les parties visibles.
- La RTX 5060 (architecture Blackwell) exige un PyTorch 2.7 ou plus récent construit pour CUDA 12.8 ou plus ; les builds antérieurs échouent avec une erreur `sm_120` (https://pytorch.org/blog/pytorch-2-7/ ; cas RTX 5060 : https://discuss.pytorch.org/t/pytorch-support-for-sm-120-nvidia-geforce-rtx-5060/220941). PyTorch est absent du Python par défaut de Windows comme de celui de WSL (vérifié ici).
- WSL ne voit que 7 Go de RAM sur notre portable (mesuré ici avec `free`) : par défaut il prend 50 % de la mémoire de Windows, réglable dans `.wslconfig` (https://learn.microsoft.com/en-us/windows/wsl/wsl-config). Tout faire sous Windows natif tant que rien n'impose Linux.

## 5. Morceaux rares ou absents des playlists d'entraînement

Le **démarrage à froid côté morceaux**, c'est le morceau que nos playlists montrent trop peu pour que la cooccurrence le propose.
- Ordre de grandeur sur le MPD : 48 % des morceaux n'apparaissent que dans une playlist, la médiane est de 2 (https://oae.pubpub.org/pub/j9y61lkw). En occurrences, ces morceaux uniques ne pèsent que 1,6 % (1 085 315 sur 66 346 428, calcul sur les chiffres de la même source). La longue traîne est énorme en nombre de morceaux et petite en poids dans le score.
- Ce que des variables externes y gagnent : pour les morceaux présents dans 4 playlists ou moins, un modèle nourri de variables de morceau retrouve environ 15 % en recall@100 contre 3 % pour le filtrage collaboratif ; au-dessus de 5 playlists, les deux font environ 35 % (https://arxiv.org/html/1705.08283v3). Dans cette étude, les variables tirées de journaux d'écoute indépendants battent les tags, qui battent l'audio (même source) : notre embedding collaboratif est de la première espèce.
- Morceau sans embedding collaboratif (champ facultatif) : lui donner la moyenne des vecteurs des autres morceaux du même artiste, le « contexte d'artiste » ajouté en 2026 aux modèles de morceaux neufs (https://dl.acm.org/doi/10.1145/3774935.3806178). L'audio vient après : il rapproche des morceaux qui sonnent pareil, ce qui prédit mal la coprésence en playlist (voir 9).
- Mesure à faire (15 min) : sur nos 7 000 playlists de validation, ranger chaque morceau caché selon son nombre d'apparitions dans l'entraînement (0, 1 à 2, 3 à 9, 10 et plus), donner la part de chaque tranche dans le total, puis le rappel de la cooccurrence par tranche. Le gain possible de l'embedding est borné par la part des tranches basses multipliée par le rappel qu'il y ajoute. Même tableau pour la part de morceaux du catalogue avec embedding collaboratif, avec audio, et pour la taille du catalogue face au nombre de morceaux vus en entraînement.

## 6. Les embeddings comme variables du reclassement

Le **reclassement** est le second modèle (arbres de décision boostés, LightGBM chez nous) qui réordonne quelques centaines de candidats par playlist.
- vl6, 2018 : les variables « playlist-morceau » (recouvrement d'artiste et d'album, similarité latente moyenne) ont apporté le plus gros gain de l'étage 2 (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf).
- OTTO 2023, 1er : la similarité cosinus session-candidat d'un réseau fait partie des variables ; sans elle le score passe de 0,5884 à 0,5831 ; le réseau seul tombe à 0,5151 (https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution).
- OTTO, 2e : cosinus morceau-morceau (word2vec) et session-morceau (https://www.kaggle.com/c/otto-recommender-system/discussion/382839). 3e : similarités word2vec et factorisation entre le candidat et chaque élément de la session, pondérées par la position, puis agrégées (https://github.com/TheoViel/kaggle_otto_rs) ; « les deux ont aidé » après avoir épuisé les règles (https://www.kaggle.com/competitions/otto-recommender-system/writeups/g-b-d-t-3rd-place-using-only-rules-achieves-lb-0-5). 27e : min, max, moyenne et somme des similarités word2vec (https://www.kaggle.com/competitions/otto-recommender-system/writeups/dreamteam-ex-27th-place-solution).
- Synthèse des solutions OTTO : la similarité entre le dernier élément de la session et le candidat est en général la variable d'embedding la plus importante (https://blog.genon.ai/53).
- RecSys Challenge 2022, 1er : les trois premières variables sont des similarités de cooccurrence, la quatrième est le maximum de similarité d'embedding entre le candidat et les éléments de la session, la sixième la popularité du mois (https://dl.acm.org/doi/fullHtml/10.1145/3556702.3556850).
- KDD Cup 2023, 10e : item2vec gardé seulement comme variable, parce que la cooccurrence donnait de bien meilleurs candidats (https://arxiv.org/pdf/2310.07281).

Variables à calculer par couple (playlist, candidat), toutes en cosinus, sur l'embedding collaboratif puis sur l'audio : similarité avec le centroïde ; avec le dernier morceau visible ; max, moyenne, min, écart-type sur les morceaux visibles ; moyenne sur les 3 derniers ; rang du candidat parmi les voisins du centroïde ; norme du candidat et norme moyenne de la playlist ; dispersion interne de la playlist (playlist serrée ou éclectique). Coût : un produit de 200 à 1 000 candidats par 1 à 25 vecteurs par playlist, quelques secondes pour tout le test (calcul).

## 7. Affiner : projection apprise ou deux tours

Un modèle **à deux tours** a un encodeur pour la playlist et un pour le morceau ; le score est leur produit scalaire.
- Partir de vecteurs pré-appris change tout à budget court : SASRec initialisé avec word2vec atteint NDCG@50 0,093 sur le MPD contre 0,021 entraîné de zéro, et converge plus vite ; BERT4Rec n'en profite pas (https://ceur-ws.org/Vol-4045/paper2.pdf).
- Le transformer complet coûte environ 5 h sur un GPU P100 pour +4,6 points de NDCG sur la moyenne (https://arxiv.org/pdf/2304.09061) : hors budget, sauf à geler les vecteurs de morceaux et n'apprendre que l'agrégateur `[?]`.
- Version tenable : vecteurs de morceaux gelés et normalisés ; tour playlist = concaténation des moyennes des 1, 2, 5 et 20 derniers morceaux visibles, puis deux couches (https://dl.acm.org/doi/fullHtml/10.1145/3556702.3556851). Négatifs tirés du lot (les bons morceaux des autres playlists servent de mauvais exemples) avec correction logQ, qui évite de punir à tort les morceaux populaires (https://arxiv.org/html/2507.09331v2). Entraînement estimé à 20 à 40 min sur notre GPU `[?]`, gain `[?]`. Risques : fuite (voir Pièges) et vecteurs gelés qui plafonnent.
- Même idée pour le titre : apprendre à prédire le centroïde collaboratif de la playlist à partir du vecteur de son titre, puis chercher les voisins. Deezer place ainsi ses nouveaux utilisateurs dans l'espace TT-SVD avec un réseau à 3 couches et une erreur quadratique ; une simple régression linéaire faisait moins bien (https://arxiv.org/pdf/2106.03819). Donne des candidats au scénario « titre seul » sans dépendre d'un titre déjà vu `[?]`.
- DropoutNet (des auteurs de vl6) : masquer au hasard l'entrée collaborative pendant l'entraînement apprend au modèle à s'en passer pour les morceaux froids (https://proceedings.neurips.cc/paper/2017/file/dbd22ba3bd0df8f385bdac3e9f8be207-Paper.pdf). Seulement si la mesure du 5 montre un enjeu.

## 8. `popularity_rank`

- Repli : « les plus populaires » seul donnait 0,0395 de R-précision au titre seul en 2018, contre 0,1106 pour le modèle de titres (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf). À réserver au remplissage des 50 places quand les candidats manquent.
- Variable : chez le 1er d'OTTO, la popularité « marchait bien une fois mise en rang » (https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution) ; au KDD Cup 2023, un rang de popularité bien calculé a valu +0,008 au 2e (https://openreview.net/attachment?id=fHvoKhDyMA&name=pdf). Donner au reclassement : `popularity_rank`, la fréquence dans nos playlists, et leur écart.
- A priori : quand une similarité repose sur une ou deux cooccurrences, on l'atténue par un terme de rétrécissement (« shrink », une constante ajoutée au dénominateur) (https://www.politesi.polimi.it/bitstream/10589/169431/1/FerrariDacrema%20An%20assessment%20of%20reproducibility%20in%20RS.pdf) ; `popularity_rank` peut servir de score de départ pour les morceaux peu vus `[?]`.
- Popularité Deezer et fréquence dans nos playlists mesurent deux choses : les écoutes de toute la plateforme et le choix de mettre en playlist. Un auteur juge la seconde plus pertinente pour la complétion (https://oae.pubpub.org/pub/j9y61lkw). Mesurer leur corrélation de rang, et regarder les morceaux très écoutés mais rarement mis en playlist `[?]`.
- Quand elle nuit : les voisinages surnotent déjà les tubes, d'où la correction popularité^−(1−β) de vl6 (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf) ; les auditeurs de niche reçoivent des recommandations moins justes (https://proceedings.mlr.press/v294/kowald25a.html). La valeur 0 veut dire « sans classement », le rang 1 « le moins populaire » : coder 0 comme valeur manquante.

## 9. Paroles, titres, langue, audio

- Langue par morceau : fastText `lid.176` reconnaît 176 langues, 126 Mo ou 917 Ko en version compressée (https://fasttext.cc/docs/en/language-identification) ; 98,3 % et 96,8 % de justesse sur des phrases de 35 caractères en moyenne (https://modelpredict.com/language-identification-survey). Son paquet Python ne compile pas sous Windows (https://stackoverflow.com/questions/77273461/error-could-not-build-wheels-for-fasttext-which-is-required-to-install-pyproje). `lingua` a un wheel Windows pour Python 3.12 (https://pypi.org/project/lingua-language-detector/), 75 langues, et classe 225 000 textes en 21 s (https://github.com/pemistahl/lingua-py) : environ 2 min pour 1 M d'extraits (calcul).
- Usage : langue majoritaire de la playlist, part des morceaux visibles dans la langue du candidat, langue du titre de playlist pour filtrer les candidats du « titre seul » `[?]`.
- Encodage de texte : `paraphrase-multilingual-MiniLM-L12-v2` traite 7 500 phrases courtes par seconde sur un GPU V100 (https://www.sbert.net/_static/html/models_en_sentence_embeddings.html) ; sur des textes de 50 mots le débit réel tombe à 3 000 (https://github.com/huggingface/sentence-transformers/issues/2341). Encoder 1 M d'extraits de paroles : 5 à 10 min sur notre GPU `[?]`.
- Apport mesuré des paroles en 2018 : D2KLab passe de 0,1808 à 0,1852 de R-précision en ajoutant des variables de paroles (https://arxiv.org/html/1810.01520v2). Petit, sur un modèle moyen.
- Constat des organisateurs : la piste avec données externes a fini très légèrement sous la piste principale, et aucune équipe n'a su tirer l'intention du titre (https://arxiv.org/html/1810.01520v2). Le pont titre de playlist vers `song_title`, `album_title` et `artist_name` (une playlist au nom d'un artiste) reste une piste peu explorée, quasi gratuite en appariement de mots `[?]`.
- Audio : chez vl6, 12 descripteurs audio ont donné un gain « petit mais constant » (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf), nuance par rapport au rapport terrain-4. Sur Melon, des vecteurs prédits depuis l'audio font nDCG@200 0,0052 sur des morceaux froids, vingt fois sous un filtrage collaboratif qui a vu 70 % de leurs interactions (0,1099) (https://arxiv.org/html/2102.00201v1). L'audio sert de variable d'homogénéité (candidat proche du centroïde audio) et de dernier recours pour un morceau sans vecteur collaboratif.

## 10. Protocole de deux heures : trois expériences

1. **Radiographie (30 min).** Dimension des vecteurs, part des morceaux avec embedding collaboratif et audio, taille du catalogue face aux morceaux vus, tableau des morceaux cachés par tranche de rareté avec le rappel@500 de la cooccurrence (section 5), corrélation `popularity_rank` contre fréquence. Décide si le froid vaut un chantier : au-dessus de 5 % des occurrences cachées dans les tranches 0 à 2, oui `[?]`.
2. **L'embedding seul (45 min).** Modèle `voisins_embedding` dans le banc : cosinus et produit scalaire ; centroïde, 5 derniers, voisins par morceau additionnés. Sortie : score par scénario, rappel@500, et rappel par tranche de rareté. Attendu : sous la cooccurrence au global (https://arxiv.org/pdf/2304.09061), au-dessus sur « titre + 1 morceau » et sur les tranches rares `[?]`.
3. **Le gain marginal (45 min).** Rappel@500 de l'union cooccurrence + embedding face à la cooccurrence seule, puis mélange linéaire score = cooccurrence + λ × cosinus avec λ dans {0 ; 0,1 ; 0,2 ; 0,5}, par scénario. Règle : si l'union gagne moins d'un point de rappel@500 et le mélange moins de 0,003 de score, l'embedding ne sert que de variable au reclassement, et on arrête la recherche de voisins.

## Ce qu'on fait, dans l'ordre

| # | Action | Temps sur notre machine | Gain attendu et source |
|---|---|---|---|
| 1 | Charger les vecteurs en int8 + norme, table `song_id` vers ligne, sauvegarde `.npy` dans `data/` | 20 min `[?]` | Préalable ; 128 Mo par million (mesuré ici) |
| 2 | Expérience 1 (radiographie) | 30 min | Borne le gain du froid ; 1,6 % des occurrences sur le MPD (https://oae.pubpub.org/pub/j9y61lkw) |
| 3 | Expériences 2 et 3, recherche exacte numpy ou `faiss-cpu` | 1 h 30, dont 3 à 6 min de calcul par variante (mesuré ici) | Mélange de modèles : +0,018 de NDCG sur le meilleur seul chez vl6 (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf) |
| 4 | Candidats par embedding pour « titre + 1 » et « 5 morceaux », additionnés à la cooccurrence | 30 min | Scénarios où le voisinage a peu de signal ; gain `[?]` |
| 5 | Dix variables de similarité (section 6) + popularité + norme dans le LightGBM | 1 h | Variables playlist-morceau = plus gros gain de l'étage 2, lui-même +0,012 de NDCG (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf) ; retirer la similarité de réseau coûte 0,005 au 1er d'OTTO (https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution) |
| 6 | Imputation par la moyenne de l'artiste pour les morceaux sans vecteur ; `popularity_rank` en remplissage | 30 min | Rappel sur morceaux rares : 15 % contre 3 % dans l'étude citée (https://arxiv.org/html/1705.08283v3), pondéré par la part mesurée en 2 |
| 7 | Langue par morceau (`lingua`) et deux variables de langue | 30 min dont 2 min de calcul | Petit ; +0,004 de R-précision pour les paroles chez D2KLab (https://arxiv.org/html/1810.01520v2) |
| 8 | Titre vers centroïde collaboratif (réseau à 3 couches), candidats pour « titre seul » | 1 h, PyTorch à installer | `[?]` ; méthode Deezer (https://arxiv.org/pdf/2106.03819) |
| 9 | Deux tours à vecteurs gelés, seulement si 3 montre un gain de l'embedding seul | 1 h 30 `[?]` | `[?]` ; borne haute +4,6 points de NDCG pour 5 h de transformer (https://arxiv.org/pdf/2304.09061) |

Les actions 1 à 6 tiennent sur CPU sous Windows, sans rien installer d'autre que `faiss-cpu` (facultatif). 8 et 9 demandent PyTorch avec CUDA 12.8 ou plus.

## Pièges

- **Fuite dans la validation locale** `[?]` : l'embedding a sans doute été appris par Deezer sur des données qui contiennent nos playlists d'entraînement entières. Quand le banc cache des morceaux de ces playlists, l'embedding « connaît » déjà la réponse, alors que les playlists de test ont pu être exclues de son apprentissage. Tout gain local dû à l'embedding peut être surestimé. Parade : valider le gain de l'expérience 3 par une soumission dédiée avant de bâtir dessus, et suivre l'écart local contre public séparément pour les variables d'embedding.
- La moyenne brute favorise les tubes : MF-AVG a le biais de popularité le plus fort et ne recommande que 1,07 % du catalogue (https://arxiv.org/pdf/2304.09061). Normaliser, ou corriger par la popularité.
- Ne pas moyenner 25 morceaux hétérogènes : la cohérence d'une moyenne baisse avec le nombre de morceaux (https://arxiv.org/pdf/2308.12767). Passer aux voisins par morceau.
- Vecteur de faible norme = morceau mal connu, voisins instables (https://arxiv.org/html/2307.01212v1). Donner la norme au reclassement plutôt que faire confiance au cosinus seul.
- `usearch` en int8 renormalise et ne vaut que pour le cosinus (https://pypi.org/project/usearch/) : il écraserait l'information de norme.
- float16 avec numpy sur CPU : 10 fois plus lent (mesuré ici). Avec numpy, la sélection des meilleurs coûte près de quatre fois le produit (mesuré ici) : ne demander que le nombre de voisins utile.
- Embedding absent (champ facultatif) : un vecteur nul donne un cosinus indéfini. Prévoir un drapeau « sans vecteur » et l'imputation par artiste.
- `popularity_rank` = 0 signifie « sans classement » (`kickoff/track2-attendus.md`) : le coder comme valeur manquante, sinon il passe pour le morceau le moins populaire.
- Étage 2 : calculer les variables d'embedding de la même façon en entraînement et en test (mêmes morceaux visibles, jamais les cachés), sinon le reclassement apprend sur une information qu'il n'aura pas (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf).
- WSL plafonné à 7 Go ici (mesuré) et `faiss-gpu` réservé à Linux (https://pypi.org/project/faiss-gpu/) : ne pas migrer vers WSL pour un gain de vitesse dont on n'a pas besoin.
- Fichiers `.npy` des vecteurs : dans `data/` uniquement, déjà couvert par `.gitignore`.

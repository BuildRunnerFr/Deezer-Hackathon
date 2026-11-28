# D. Générateurs de candidats (premier étage) : quoi coder, avec quelles formules

Décision débloquée : quels générateurs coder, dans quel ordre, avec quelles bibliothèques, pour tenir dans 15,7 Go. Recherche du 28 nov. 2026. Un lien par affirmation ; `[?]` = non vérifié, estimation ou transposition de ma part. Les scores 2018 sont sur 500 morceaux rendus, le nôtre sur 50 : seuls les écarts relatifs se transposent. Ne répète pas `reports/terrain-4-track2-etat-de-lart.md`.

## 0. Version simple

Un générateur de candidats, c'est un rabatteur : il ramène vite quelques centaines de morceaux plausibles, et le juge du second étage ne regarde que ceux-là. Un morceau que personne n'a rabattu est perdu pour le Recall@50. Trois constats changent notre plan :

1. **Notre `cooccurrence.py` ne passera pas à l'échelle.** Il calcule toute la matrice morceau × morceau (`x.T @ x`). Sur un jeu de la taille du MPD (1 M de playlists, 2,3 M de morceaux, 66,3 M d'entrées, 66 morceaux par playlist en moyenne : https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf), cela fait de l'ordre de 7 milliards de paires à accumuler, donc des dizaines de Go [? calcul : 1 M × moyenne de longueur² ≈ 7 000]. Il faut calculer seulement les lignes utiles : celles des playlists à compléter.
2. **Presque toutes les variantes de voisinage sont une seule formule à trois exposants** (§1). On code un seul noyau et on règle trois nombres sur le banc.
3. **L'ordre des morceaux rapporte peu d'après la littérature** (§1.4, §6) : à tester comme un réglage, pas comme un chantier.

## 1. Voisinage item-item (morceaux « souvent ensemble »)

Notation : X = matrice playlists × morceaux (1 si présent), n_i = nombre de playlists du morceau i, len_p = longueur de la playlist p, C_ij = nombre de playlists contenant i et j.

**1.1 Formules.**
- Cosinus : C_ij / √(n_i·n_j). Asymétrique (notre code) : C_ij / (n_i^α · n_j^(1−α)).
- Jaccard (part commune sur l'union) : C_ij / (n_i + n_j − C_ij). Tversky (Jaccard à deux poids) : C_ij / (α(n_i − C_ij) + β(n_j − C_ij) + C_ij + h), h = terme de lissage (« shrink ») qui écrase les similarités bâties sur peu de playlists ; c'est la formule de Creamy Fireflies, rang 4 en 2018 (https://arxiv.org/abs/2010.06233).
- BM25 (pondération venue des moteurs de recherche : sature les comptes et dévalue les lignes trop longues) : w = x·(K1+1)/(K1·L + x) · idf, L = (1−B) + B·longueur/longueur moyenne ; `implicit` l'applique à la matrice transposée, avec K1=1,2 et B=0,75 par défaut dans `BM25Recommender` mais K1=100 et B=0,8 dans la fonction `bm25_weight` (https://github.com/benfred/implicit/blob/main/implicit/nearest_neighbours.py). Creamy Fireflies normalisait X en BM25 puis prenait le produit scalaire (https://arxiv.org/abs/2010.06233).
- IDF du morceau fourni (KAENEN) : idf(t) = log10(N / n_t) ; les recommandations de chaque morceau fourni sont pondérées par son IDF, « ce qui a amélioré la précision » (https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf).
- Puissance p sur la similarité avant la somme (Creamy) : score(j) = Σ_i S_ij^p, p et le nombre de voisins K réglés en validation ; valeurs non publiées (https://arxiv.org/abs/2010.06233).

**1.2 La formule unique à coder [? synthèse].** S_ij = (Σ_{p ∋ i,j} len_p^−γ) / (n_i^a · n_j^b), puis score(j) = Σ_{i fourni} w_i · S_ij. Avec γ=0, a=b=0,5 c'est le cosinus ; a=α, b=1−α c'est notre asymétrique ; γ=a=α, b=β c'est RP3beta (§3) ; γ>0 seul joue le rôle de l'IDF des playlists (une playlist de 200 morceaux prouve moins qu'une de 10). Grille de départ : γ ∈ {0 ; 0,5 ; 1}, a ∈ {0,3 ; 0,5 ; 0,7}, b ∈ {0,2 ; 0,4 ; 0,6}.

**1.3 Score connu.** KAENEN (rang 7), jeu de validation LARGE1 : item-CF + IDF seul = R-prec 0,187 / NDCG 0,374 ; le kNN de playlists avec IDF fait 0,188 / 0,374 ; ALS seul 0,151 / 0,300 ; mélange des quatre 0,192 / 0,381 (https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf). vl6 : item-item 0,353 de NDCG contre 0,335 pour la factorisation (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf). Sur Yambda (Yandex Musique, 0,9 M et 3 M de morceaux), ItemKNN bat iALS, BPR et SANSA et égale SASRec : NDCG@10 0,078 contre 0,041 (iALS) à 50 M d'écoutes (https://arxiv.org/abs/2505.22238).

**1.4 Variante pondérée par la position.** On garde S et on change w_i : w_i = idf(i) · f(position). Deux f publiées : poids croissants `logspace(0.1, 1, n, base=2) − 1` du plus ancien au plus récent (notebook OTTO de C. Deotte, code repris ici : https://app.hyper.ai/console/Open-Resources/containers/JZiHEUyR4ES) ; décroissance linéaire depuis le dernier (V-SKNN : https://arxiv.org/abs/1803.09587). Gains mesurés en 2018, faibles : « Tail Boost » (favoriser les candidats proches des derniers morceaux connus) +0,0015 de NDCG, « Album Boost » +0,0011 (https://arxiv.org/abs/2010.06233). Sur les jeux de playlists 8tracks et AOTM, les méthodes sans ordre (règles d'association, kNN de sessions) ont le meilleur rappel et les auteurs concluent que l'ordre compte peu pour les créateurs de playlists (https://arxiv.org/abs/1803.09587). Conséquence : f = un paramètre λ (w = 1 + λ·rang/n), essayé sur 3 valeurs, rien de plus.

**1.5 Coût et bibliothèque.** Ne jamais matérialiser S entier. Deux voies :
- *Côté requête (recommandé)* : scores = ((Q·D_a) · Xᵀ · D_γ) · X · D_b, où Q = matrice des playlists à compléter. Deux produits creux, aucun stockage de S. `sparse_dot_topn` fait le produit et garde les top-n par ligne en parallèle, avec des roues (paquets précompilés) Windows (https://github.com/ing-bank/sparse_dot_topn) : `sp_matmul_topn(A, X, top_n=500, n_threads=16)`. Mémoire : X ≈ 8 octets par entrée, soit 0,5 Go pour 66 M d'entrées et 1,6 Go pour 200 M [? calcul]. Temps : quelques minutes pour 7 000 playlists [? estimation, à mesurer sur 500].
- *S tronquée aux K voisins* : `similaripy` calcule cosinus, asymétrique, Jaccard, Tversky, P3alpha, RP3beta par blocs avec top-K, en C++/OpenMP, roues Windows x64, Python ≥ 3.11 (https://github.com/bogliosimone/similaripy). Mémoire de sortie : 12 octets × K × nombre de morceaux, soit 2,4 Go pour 1 M de morceaux et K=200 [? calcul]. Utile seulement si on veut S comme variable du second étage.

## 2. Voisinage playlist-playlist (user-kNN)

Idée : trouver les k playlists d'entraînement les plus proches de la nôtre, puis faire voter leurs morceaux.
- KAENEN, « s-knn » : cosinus sur vecteurs binaires, k = 2 000, score(t) = Σ_{n voisin} sim(p, n) · 1[t ∈ n] · idf(t) ; l'ajout de l'IDF a donné « un bond » (https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf).
- KAENEN, « idf-knn » (leur meilleur modèle seul) : chaque playlist est un vecteur TF-IDF avec tf = 1/(len_p + s), s = 50 pour ne pas surpondérer les playlists minuscules, cosinus, k = 1 000, sans idf au vote (même source). Sur le jeu officiel : 0,204 / 0,368 contre 0,202 / 0,365 pour item-CF (même source).
- Creamy Fireflies : similarité de Tversky entre playlists, puis sim^p au vote (https://arxiv.org/abs/2010.06233).
- Selon la longueur : avec 1 seul morceau fourni, le kNN de playlists est le plus précis ; avec 100, c'est l'item-CF (https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf). Deezer 2023 confirme : pour 2 morceaux ou moins, les kNN battent les transformers, et SKNN atteint 36,9 % de rappel sur 500 avec 4 min d'entraînement (https://arxiv.org/pdf/2304.09061).
- Coût : c'est le premier produit de la voie « côté requête » (Q·Xᵀ), tronqué aux k meilleures playlists par ligne, puis multiplié par X. Même code, même mémoire. Grille : k ∈ {200 ; 1 000 ; 2 000}, p ∈ {1 ; 2 ; 3}, s ∈ {0 ; 50}.

## 3. Marches aléatoires : P3alpha, RP3beta

Image : on part d'un morceau, on saute au hasard vers une playlist qui le contient, puis vers un morceau de cette playlist ; S_ij = probabilité d'arriver en j.
- P3alpha : W = (Xᵀ normalisée par ligne)^α · (X normalisée par ligne)^α, puissance élément par élément ; RP3beta divise chaque colonne j par n_j^β, garde les K meilleurs par ligne, puis normalise chaque ligne à somme 1 (code de référence, défauts α=1, β=0,6, K=100 : https://github.com/MaurizioFD/RecSys2019_DeepLearning_Evaluation/blob/master/GraphBased/RP3betaRecommender.py).
- En données binaires cela se réduit à W_ij = n_i^−α · Σ_{p ∋ i,j} len_p^−α / n_j^β [? dérivation] : c'est la formule du §1.2.
- Pourquoi mieux que le cosinus : deux corrections à la fois, les longues playlists pèsent moins (len^−α) et la popularité de la cible est réglée à part (β). Dacrema et al. les décrivent comme « très simples, efficaces » et presque jamais utilisées comme références (https://arxiv.org/html/1911.07698v3).
- Scores : nDCG@10 RP3β contre ItemKNN = 0,315 / 0,292 (ML-1M), 0,085 / 0,071 (Amazon Music), 0,163 / 0,138 (Epinions) ; réglages trouvés α 0,5 à 1,4, β 0,25 à 0,33, K 144 à 803 (https://arxiv.org/abs/2203.01155) [? valeurs relues par un outil de résumé, tableau à revérifier]. Aucun score RP3beta publié sur le MPD [?].

## 4. Modèles linéaires à forme fermée

- **EASE** : P = (XᵀX + λI)⁻¹, puis B_ij = −P_ij / P_jj, diagonale à 0 ; score = x·B (https://arxiv.org/abs/1905.03375). Une nouvelle playlist se note sans réentraînement : le protocole du papier teste sur des utilisateurs jamais vus (même source). Sur MSD (41 140 morceaux), Recall@50 = 0,428 contre 0,312 pour la factorisation WMF (même source). λ réglé à 238 sur trois jeux dans un comparatif indépendant, où EASE finit premier (https://arxiv.org/abs/2203.01155).
- **Mémoire exacte** : 4·n² octets en float32. 20 000 morceaux = 1,6 Go ; 30 000 = 3,6 Go ; 40 000 = 6,4 Go ; 50 000 = 10 Go [calcul] ; 91 599 = 33,6 Go et 1 M = 4 To (https://doi.org/10.1145/3604915.3608827). L'inversion garde deux copies (la matrice et son inverse) : sur notre CPU, plafond vers 30 000 morceaux ; sur le GPU 8 Go, vers 20 000 à 25 000 avec `torch.linalg.cholesky` puis `cholesky_inverse` [? calcul, à mesurer]. Temps : EASE dense sur MSD = 312 s sur une machine à 64 Go (https://doi.org/10.1145/3604915.3608827).
- **EASE restreint aux morceaux fréquents** : entraîner sur les 20 000 à 30 000 morceaux les plus présents ; son rappel est plafonné par la part des morceaux cachés qui tombent dans ce sous-ensemble : à mesurer avant de coder (§8).
- **EDLAE** (EASE avec une pénalité proportionnelle à la popularité) : Λ = p/(1−p)·diag(XᵀX), C = (XᵀX + Λ)⁻¹, B = I − C·diag(1/diag C) (https://proceedings.neurips.cc/paper_files/paper/2020/file/e33d974aae13e4d877477d51d8bafdc4-Paper.pdf). Une ligne de plus qu'EASE, même coût.
- **SANSA** (inverse creuse approchée, donc mémoire proportionnelle aux paires non nulles) : Amazon Books, 91 599 morceaux, 49 s et 9,2 Go de pic, Recall@20 0,077 contre 0,071 pour EASE (https://doi.org/10.1145/3604915.3608827). Mais sur de la musique à grande échelle, SANSA s'effondre sur les écoutes (NDCG@10 0,007 contre 0,078 pour ItemKNN) et n'a pas tourné à 500 M d'interactions (https://arxiv.org/abs/2505.22238). Installation : dépend de SuiteSparse, instructions Ubuntu et macOS seulement (https://github.com/glami/sansa), donc WSL.
- **ELSA** (B = AAᵀ − I, A de rang d appris par descente de gradient sur GPU) : `pip install elsarec`, PyTorch ; mémoire n·d·4 octets, soit 1 Go pour 1 M de morceaux et d=256 [calcul] (https://github.com/recombee/ELSA). Aucun score lu sur un jeu de playlists [?].
- **SLIM** (une régression par morceau) : n'a pas fini sur MSD dans le comparatif repris par EASE (https://arxiv.org/abs/1905.03375). Écarté.

## 5. Factorisation

- **ALS implicite** (chaque playlist et chaque morceau reçoit un vecteur ; on alterne la résolution des uns puis des autres). `implicit` : `AlternatingLeastSquares(factors, regularization, alpha, iterations)` (https://benfred.github.io/implicit/api/models/cpu/als.html). Réglages KAENEN : 300 facteurs, 10 itérations, régularisation 0,08 ; BPR testé et non retenu (https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf). vl6 : rang 200 (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf).
- **Fold-in** : `model.recalculate_user(ids, lignes_csr)` recalcule les vecteurs de playlists nouvelles à facteurs de morceaux fixes, sans réentraîner (https://benfred.github.io/implicit/api/models/cpu/als.html). Variante KAENEN, sans solveur : vecteur de playlist = moyenne des vecteurs des morceaux fournis pondérée par l'IDF, « sans baisse majeure » (https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf).
- Valeur : ALS est le plus faible seul (NDCG 0,300 contre 0,374) mais fait monter le mélange à 0,381 (même source).
- **Raccourci propre à ce défi [?]** : le `collaborative_embedding` fourni est déjà une factorisation apprise par Deezer sur les cooccurrences (`kickoff/track2-attendus.md`). Vecteur de playlist = moyenne IDF des embeddings fournis, puis produit scalaire contre tout le catalogue sur GPU. À essayer avant d'entraîner notre propre ALS : zéro entraînement, et il couvre les morceaux absents des playlists d'entraînement.
- GPU : les roues pip d'`implicit` n'ont le GPU que sous Linux, avec CUDA 13 et `rmm-cu13` (https://github.com/benfred/implicit) : WSL obligatoire. Mémoire des facteurs : (playlists + morceaux) × facteurs × 4 octets, soit 2,6 Go pour 3,3 M de lignes et 200 facteurs [calcul] : tient sur CPU, juste sur 8 Go de GPU.
- **LightFM** (factorisation avec métadonnées, perte WARP, utilisée par Avito) : l'installation pip échoue sur Python 3.12 (https://github.com/lyst/lightfm/issues/709) et sur pip 25.3 (https://github.com/lyst/lightfm/issues/727). Écarté ; le second étage prendra les métadonnées.

## 6. Co-visitation façon OTTO (Kaggle 2022)

Une matrice de co-visitation compte les paires (i, j) vues dans une même séquence, avec un poids par paire.
- Recette publique de C. Deotte : trois matrices (pondérée par type d'action {1, 6, 3}, achat-vers-achat, pondérée par l'ancienneté), paires limitées aux 30 dernières actions et à 24 h, 15 à 20 voisins gardés par article (https://app.hyper.ai/console/Open-Resources/containers/JZiHEUyR4ES).
- 2e place : comptage, écart de temps et **écart de rang dans la séquence** sont « des façons différentes de pondérer les paires » ; 20 à 30 matrices générées en 2 min sur GPU avec cuDF, poids choisis par essais (https://www.kaggle.com/competitions/otto-recommender-system/writeups/sos3-2nd-place-solution-onodera-part).
- 1re place : plusieurs versions de matrices, appliquées plusieurs fois de suite « comme une recherche en faisceau » (voisins de voisins) ; sans co-visitation le score perd 0,005 (https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution).
- 9e place : poids 1/√(longueur de session) par paire, normalisation par √(n_i·n_j), top 200 par article ; monter ce top n'apportait plus rien (https://www.kaggle.com/competitions/otto-recommender-system/writeups/apolo-9th-place-solution-single-model-lb-0-602).
- Règles séquentielles (SR) : paire (i, puis j plus loin) pondérée 1/distance ; sur playlists, moins bon rappel que les méthodes sans ordre (https://arxiv.org/abs/1803.09587).
- **Transposition [?]** : nos morceaux cachés viennent tous *après* les morceaux fournis dans quatre scénarios, donc une matrice orientée « j après i », poids 1/distance^δ, fenêtre de 10 à 20 rangs, δ ∈ {0 ; 0,5 ; 1}. Deux garde-fous : ne calculer que les lignes des morceaux fournis dans le test et la validation (au plus ~100 000 morceaux), et la garder comme un générateur de plus, jamais comme remplaçant du §1, puisque le score traite tous les morceaux cachés à égalité, proches ou lointains.

## 7. Candidats par métadonnées

- Seuls, ils sont faibles : le filtrage par contenu artiste/album de Creamy Fireflies fait 0,075 de NDCG contre 0,387 pour leur ensemble (https://arxiv.org/abs/2010.06233).
- En variables du second étage, le recouvrement d'artiste et d'album entre playlist et candidat était le plus rentable chez vl6 (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf).
- Continuation d'album : si les deux derniers morceaux connus sont du même album, pousser le reste de l'album : +0,0011 de NDCG (https://arxiv.org/abs/2010.06233).
- Part du rappel ajoutée : aucun chiffre publié [?]. À mesurer chez nous comme gain marginal (§8). Générateur minimal : 30 morceaux les plus populaires des artistes fournis + reste des albums entamés ; attendu utile surtout pour « titre + 1 morceau » et pour les morceaux absents de l'entraînement [?].

## 8. Combien de candidats, et comment mesurer

- vl6 : 20 000 candidats donnent plus de 90 % de rappel, les 1 000 premiers déjà près de 60 % (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf).
- OTTO : 1 200 en moyenne pour le 1er, sur une machine à 256 Go (https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution) ; 180 pour un 9e, avec plus de candidats pour les sessions longues (10·√longueur) (https://www.kaggle.com/competitions/otto-recommender-system/writeups/apolo-9th-place-solution-single-model-lb-0-602) ; 100 à l'entraînement et 300 à l'inférence pour un autre 9e (https://www.kaggle.com/competitions/otto-recommender-system/writeups/rotto-9th-place-solution) ; ~100 pour un 16e, rappel 0,64 (https://www.kaggle.com/competitions/otto-recommender-system/writeups/luftschloss-16th-place-solution-association-x-user).
- **Pour nous [?]** : 300 par générateur, union plafonnée à ~1 000 par playlist. 7 000 × 1 000 lignes à l'inférence, c'est trivial ; à l'entraînement, 20 000 playlists × 1 000 × 50 variables float32 = 4 Go [calcul], à réduire en sous-échantillonnant les négatifs (5 à 40 % gardés chez le 1er d'OTTO, même source).
- **Trois mesures par générateur, par scénario, à k ∈ {50, 100, 200, 500, 1 000}** :
  - rappel@k = |top-k ∩ cachés| / |cachés| ;
  - plafond@k = min(50, |top-k ∩ cachés|) / |cachés| : le Recall@50 qu'un second étage parfait obtiendrait ; c'est lui qui dit quand arrêter d'ajouter des candidats ;
  - gain marginal = plafond(union) − plafond(union sans ce générateur) : un générateur qui n'ajoute rien à l'union est supprimé, même s'il est bon seul.

## 9. Bibliothèques : commandes et pièges (Windows, WSL)

| Outil | Commande | Piège |
|---|---|---|
| `sparse_dot_topn` | `uv pip install sparse_dot_topn` | roues Windows, OpenMP embarqué ; API v1 = `sp_matmul_topn` (https://github.com/ing-bank/sparse_dot_topn) |
| `similaripy` | `uv pip install similaripy` | sous Windows, `format_output='coo'` obligatoire, `'csr'` non pris en charge (https://github.com/bogliosimone/similaripy) |
| `implicit` 0.7.3 | `uv pip install implicit` ; GPU sous WSL : `pip install "implicit[gpu]"` | GPU = Linux + CUDA 13 + `rmm-cu13` ; mettre `OPENBLAS_NUM_THREADS=1` (https://github.com/benfred/implicit) |
| `scipy.sparse` | déjà là | `@` tourne sur un seul fil ; au-delà de 2³¹ entrées les indices passent en 64 bits [?] |
| PyTorch | `uv pip install torch --index-url https://download.pytorch.org/whl/cu128` | la RTX 5060 (architecture sm_120) exige une roue cu128 ou plus récente, PyTorch ≥ 2.7 (https://discuss.pytorch.org/t/pytorch-support-for-sm-120-nvidia-geforce-rtx-5060/220941) ; produits creux × creux faibles, s'en servir pour EASE dense et les produits scalaires [?] |
| CuPy | `uv pip install "cupy-cuda12x[ctk]"` | roues Linux et Windows, CUDA 12.8+ accepté (https://docs.cupy.dev/en/stable/install.html) ; 8 Go vite saturés par un produit creux [?] |
| `sansa` | WSL : `sudo apt-get install libsuitesparse-dev && pip install sansa` | pas d'instructions Windows (https://github.com/glami/sansa) |
| `elsarec` | `uv pip install elsarec` | demande PyTorch avec CUDA (https://github.com/recombee/ELSA) |
| RecTools | `uv pip install rectools` | noms de colonnes imposés (https://rectools.readthedocs.io/en/latest/features.html) ; inutile ici, EASE tient en 6 lignes |
| `faiss-cpu` | `uv pip install faiss-cpu` | pas de GPU sur PyPI (https://pypi.org/project/faiss-cpu/) ; pour 7 000 requêtes, un produit matriciel PyTorch suffit [?] |
| `polars`, `duckdb`, `numba` | `uv pip install polars duckdb numba` | un `group_by` sur 1 milliard de paires ne tient pas en mémoire : traiter par lots de playlists [?] |
| WSL | `%UserProfile%\.wslconfig` : `[wsl2]` `memory=13GB` | par défaut WSL ne reçoit que 50 % de la mémoire, soit ~8 Go (https://learn.microsoft.com/en-us/windows/wsl/wsl-config) |

## Ce qu'on code, dans l'ordre

Les temps sont des estimations sur notre portable [?] ; chaque étape finit par une ligne dans le tableau du §8.

1. **Mesures sur les vraies données (30 min).** Nombre de playlists, de morceaux, d'entrées ; histogramme de n_i ; part des morceaux cachés couverte par les 20 000, 30 000, 100 000 morceaux les plus fréquents ; outil rappel@k / plafond@k / gain marginal. Décide du sort d'EASE et de `min_playlists`.
2. **Noyau « côté requête » à trois exposants (1 h 30).** Remplace `x.T @ x` par deux produits `sp_matmul_topn`, formule du §1.2, pondération IDF des morceaux fournis. Couvre cosinus, asymétrique, RP3beta. Gain attendu : RP3β au-dessus d'ItemKNN de 8 à 20 % en nDCG@10 sur trois jeux (https://arxiv.org/abs/2203.01155).
3. **kNN de playlists avec IDF (45 min).** Même noyau, troncature aux k playlists, tf = 1/(len+50). Gain attendu : meilleur modèle seul de KAENEN, et meilleur choix à 1 morceau fourni (https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf).
4. **Embedding collaboratif fourni comme générateur (45 min).** Moyenne IDF des embeddings fournis, produit scalaire sur GPU, top 300. Gain attendu : celui d'ALS dans un mélange, +0,007 de NDCG chez KAENEN (même source), sans entraînement [?].
5. **EASE puis EDLAE sur les morceaux fréquents (1 h), seulement si l'étape 1 montre une couverture suffisante.** PyTorch GPU ou SciPy CPU, λ ∈ {100 ; 300 ; 1 000}. Gain attendu : premier d'un comparatif de 12 méthodes (https://arxiv.org/abs/2203.01155).
6. **Poids de position λ (20 min) et générateur métadonnées (40 min).** Gains attendus : +0,001 à +0,002 de NDCG chacun (https://arxiv.org/abs/2010.06233).
7. **Co-visitation orientée, lignes utiles seulement (1 h).** Gain attendu : inconnu sur playlists [?] ; 0,005 de score dans OTTO (https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution). Gardée si son gain marginal dépasse 0,005 de plafond@300.
8. **ALS maison sous `implicit` (1 h), seulement si l'étape 4 déçoit.** 200 facteurs, 10 à 15 itérations, fold-in par `recalculate_user`.

Non codés : SLIM, LightFM, SANSA, BPR (raisons aux §4 et §5). ELSA reste en réserve si EASE restreint couvre trop peu.

## Pièges

- **`x.T @ x` sur tout le catalogue** : explosion mémoire à l'échelle réelle (§0). Toujours raisonner « lignes utiles ».
- **Fuite entre étages** : les playlists de validation et celles qui entraînent le second étage doivent être retirées de X avant tout calcul de similarité, sinon chaque générateur retrouve ses propres morceaux cachés (https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf).
- **Doublons dans une playlist** : binariser X avant les produits, sinon n_i et len_p sont faux [?].
- **Échelles de scores** : chaque générateur a la sienne ; KAENEN normalise en min-max sur ses 500 premiers avant de mélanger (https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf). Donner au second étage le rang et le score.
- **Un réglage par scénario** : le meilleur générateur change avec le nombre de morceaux fournis (§2) ; régler (γ, a, b, k) sur le score moyen seul favorise « titre + 10 » et abîme les autres.
- **25 morceaux au hasard** : pas de poids de position, pas de matrice orientée ; Creamy y appliquait à la place un bonus pour les morceaux qui comblent les trous entre deux morceaux connus, gain +0,002 de R-précision (https://arxiv.org/abs/2010.06233).
- **Disques** : le disque virtuel de WSL vit sur `C:` (32 Go libres) : ne pas y copier les données, les lire depuis `/mnt/e` une fois puis mettre en cache en `.npy` sur `E:` [?]. Les données ne quittent pas la machine : aucune bibliothèque listée n'envoie quoi que ce soit [?].
- **Fils de calcul** : `implicit`, `similaripy` et `sparse_dot_topn` ouvrent chacun leurs fils ; fixer `n_threads` à 16 et `OPENBLAS_NUM_THREADS=1` pour éviter 20 × 20 fils (https://github.com/benfred/implicit).
- **Chiffres de ce rapport** : les temps et mémoires marqués [?] sont des calculs de coin de table ; mesurer sur 500 playlists avant de lancer sur tout.

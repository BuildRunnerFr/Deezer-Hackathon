# G. Modèles de séquence : en entraîne-t-on un cette nuit ?

Décision débloquée : entraîner ou non un modèle neuronal de séquence cette nuit, lequel, avec quels réglages pour 8 Go de carte graphique.
Sources : une URL par affirmation ; `[?]` = non vérifié ou déduction. Recherche du 28 nov. 2026. Ce rapport prolonge `reports/terrain-4-track2-etat-de-lart.md` sans le répéter.
État constaté sur la machine : `data/` absent (dataset pas encore téléchargé, donc taille du catalogue et dimension des embeddings Deezer inconnues `[?]`), pas de PyTorch dans `track2/.venv`, pilote NVIDIA 610.74 (sortie de `nvidia-smi`).

## 0. Version simple et verdict

Un voisinage regarde « quels morceaux traînent souvent avec les vôtres ». Un modèle de séquence (un réseau qui lit les morceaux dans l'ordre, comme une phrase) apprend en plus « après ces dix-là, dans cet ordre, on met plutôt ceux-ci ». 70 % du test donne 5 ou 10 premiers morceaux dans l'ordre : c'est son terrain. À 0 ou 1 morceau il perd contre le voisinage.

**Verdict : (a) on le fait, sous une porte d'entrée.** La carte graphique ne sert à rien d'autre la nuit (voisinages, ALS et LightGBM tournent sur le processeur), le modèle publié par Deezer lui-même pour cette tâche tient dans 8 Go, et il sert de source de candidats et de variable de reclassement en plus du mélange, jamais à sa place. La porte : le script passe un essai de 30 min (étape 5 de la fin) avant le lancement, sinon on ne lance pas. Le gain attendu est petit et honnête : autour de +1 % relatif sur le score mélangé, davantage sur les scénarios à 10 morceaux (§7).

## 1. Qui a réellement battu un bon voisinage

Vocabulaire : un **transformer** est un réseau qui pondère chaque morceau de la liste par rapport aux autres ; **SASRec** est le transformer de référence qui lit de gauche à droite et prédit le morceau suivant ; une **époque** est un passage complet sur les données d'entraînement.

| Modèle | Mesure publiée | Données | Temps, carte | Pour nous |
|---|---|---|---|---|
| Transformer « représenter puis agréger » de Deezer (MF-Transformer) | NDCG 29,04 % contre 27,66 % pour le meilleur voisinage (SKNN), soit +5,0 % ; Recall 39,76 contre 36,94, soit +7,6 % ; à 1 ou 2 morceaux visibles le voisinage repasse devant (https://arxiv.org/html/2304.09061v1) | MPD : 980 000 playlists, 2,26 M de morceaux, 1 à 10 morceaux visibles | ~5 h sur Tesla P100, contre 4 min pour le voisinage (même source) | **Retenu** |
| GRU du même cadre (MF-GRU) | NDCG 28,22 %, soit +2,0 % sur SKNN (https://arxiv.org/html/2304.09061v1) | idem | ~7 h, P100 | Dominé par le transformer |
| CNN du même cadre | NDCG 26,83 %, sous le voisinage (https://arxiv.org/html/2304.09061v1) | idem | ~5 h, P100 | Écarté |
| SASRec, selon la perte d'entraînement (TRON, Otto) | Recall@20 : 0,307 avec la perte d'origine, 0,432 avec un softmax échantillonné, 0,472 pour TRON ; GRU4Rec bien réglé : 0,443 (https://arxiv.org/html/2307.14906v2) | OTTO : 12,9 M de sessions, 194,7 M d'événements, 1,8 M d'articles | V100, lots de 128 : 0,23 époque par heure pour TRON, 0,019 pour GRU4Rec, soit 52 h l'époque (même source) | La perte compte plus que l'architecture |
| gSASRec (perte gBCE) | NDCG@10 0,1616 contre 0,1097 pour SASRec, soit +47 % ; BERT4Rec « infaisable », plus de 100 Go de mémoire graphique (https://arxiv.org/html/2308.07192v1) | Gowalla : 1,27 M de lieux, 6,4 M d'interactions | 191 min, carte non relevée `[?]` | Perte de rechange |
| BERT4Rec | Battu par SASRec dès qu'on leur donne la même perte, en qualité et en vitesse (https://dl.acm.org/doi/fullHtml/10.1145/3604915.3610644) ; son prétraitement demande 548 Go de disque sur Gowalla (https://dl.acm.org/doi/full/10.1145/3604436) | catalogues de moins de 55 000 articles dans l'article d'origine (même source) | | Écarté |
| GRU4Rec officiel (Hidasi, 2023) | Les réimplémentations tierces perdent jusqu'à 99 % de précision et sont jusqu'à 335 fois plus lentes (https://github.com/hidasib/GRU4Rec) ; la version PyTorch officielle est 1,5 à 4 fois plus lente que l'originale Theano (https://github.com/hidasib/GRU4Rec_PyTorch_Official) | 5 jeux de sessions e-commerce | A30 | Écarté : au niveau de SASRec bien entraîné sur OTTO, 12 fois plus lent (ligne TRON) |
| eSASRec (2025) | SASRec + softmax échantillonné : NDCG@10 0,1527 contre 0,1192 pour le SASRec d'origine sur ML-20M, soit +28 %, avec 256 négatifs (https://dl.acm.org/doi/full/10.1145/3705328.3759317) | ML-20M, Kion, BeerAdvocate | non relevé | Confirme le choix de perte |
| Transformers4Rec | Chez le 13e d'OTTO : une source de 100 candidats parmi six, avant reclassement (https://www.kaggle.com/competitions/otto-recommender-system/writeups/newteam-13th-place-solution) | OTTO | | Paquet figé depuis janvier 2024 (https://pypi.org/project/transformers4rec/) : écarté |
| TiSASRec | Exploite les écarts de temps entre actions `[?]` ; nos playlists n'ont pas d'horodatage (`kickoff/track2-attendus.md`) | | | Sans objet |
| CORE | Aucune mesure trouvée à grand catalogue `[?]` ; son principe (moyenne pondérée des vecteurs) ressemble au MF-AVG de Deezer, à 24,46 % de NDCG sur le MPD (https://arxiv.org/html/2304.09061v1) | | | Écarté |
| Deux tours (un réseau pour la playlist, un pour le morceau, score = produit des deux vecteurs) | Le cadre Deezer en est un : vecteur de playlist calculé par le transformer, multiplié par le vecteur du morceau (https://arxiv.org/html/2304.09061v1) | | | Déjà couvert par le modèle retenu |

Deezer a mis MF-Transformer en production en 2022 sur 25 M de playlists et 2 M de morceaux recommandables, avec +70 % d'ajouts à une playlist face au modèle précédent (https://arxiv.org/html/2304.09061v1). Les organisateurs du défi connaissent donc ce modèle : d'autres équipes le tenteront `[?]`.

## 2. Le grand catalogue sur 8 Go

Vocabulaire : un **embedding** est le vecteur de nombres qui représente un morceau ; un **négatif** est un morceau absent de la playlist, montré au modèle comme mauvaise réponse ; un **lot** est le paquet de playlists traité en une fois.

| Technique | Verdict | Pourquoi |
|---|---|---|
| Softmax complet (noter tous les morceaux à chaque position) | Ne tient pas | 1 024 playlists × 25 positions × 1 M de morceaux × 4 octets = 102 Go (calcul) ; gSASRec arrive au même ordre de grandeur (https://arxiv.org/html/2308.07192v1) |
| **Softmax échantillonné** (ne noter que la bonne réponse et quelques milliers de négatifs tirés au hasard) | Tient, retenu | 1 024 × 25 × 8 192 négatifs en demi-précision = 0,4 Go (calcul) ; TRON monte à 16 384 négatifs partagés par lot en gardant 92 % de la vitesse de SASRec (https://arxiv.org/html/2307.14906v2) |
| Négatifs partagés par tout le lot plutôt que tirés par position | Retenu | Le tirage par position sature le transfert processeur vers carte dès qu'on monte le nombre de négatifs (https://arxiv.org/html/2307.14906v2) |
| Négatifs pris seulement dans le lot | À éviter | Seuls, ils font s'effondrer le NDCG@10 à 0,0020 sur ML-20M (https://dl.acm.org/doi/full/10.1145/3705328.3759317) |
| Perte d'origine de SASRec avec beaucoup de négatifs | À éviter | 8 192 négatifs avec cette perte font baisser le Recall@20 de 0,307 à 0,226 sur OTTO (https://arxiv.org/html/2307.14906v2) |
| **gBCE** (la perte d'origine corrigée pour ne plus surestimer les bonnes réponses) | Tient, plan de rechange | 256 négatifs et t = 0,75 recommandés (https://ijcai.org/proceedings/2024/0939.pdf) ; résultats « comparables » au softmax échantillonné (https://dl.acm.org/doi/full/10.1145/3705328.3759317) |
| Table d'embeddings 1,5 M × 128 en float32 | Tient | 0,77 Go, plus deux tables de même taille pour l'optimiseur Adam : 2,3 Go (calcul). Deezer a entraîné 2,26 M × 128 sur une P100 (https://arxiv.org/html/2304.09061v1) |
| Table en demi-précision pendant l'entraînement | Inutile | La place n'est pas le facteur limitant ci-dessus ; risque de mises à jour arrondies à zéro `[?]` |
| **Précision mixte** (calculs en 16 bits, poids en 32 bits) | Retenue | `torch.autocast`, prévu pour ça (https://docs.pytorch.org/docs/stable/amp.html) ; gain de vitesse sur notre carte à mesurer `[?]` |
| Accumulation de gradients (additionner plusieurs petits lots avant une mise à jour) | Inutile ici | Elle n'augmente pas le nombre de négatifs vus par mise à jour `[?]` et la mémoire n'est pas saturée |
| Compression de la table (RecJPQ) | Inutile ici | Réduit la table de 48 fois sur Gowalla sans perte (https://arxiv.org/html/2312.06165v2), mais c'est du code en plus pour un problème qu'on n'a pas |

**Restreindre le catalogue : oui.** Sur le MPD, 190 897 morceaux sur 2,26 M apparaissent dans au moins 25 playlists, et 69 675 dans au moins 100 (https://kevjwu.github.io/content/playlist-cont-slides.pdf) ; TRON ne garde que les articles vus au moins 5 fois (https://arxiv.org/html/2307.14906v2). Règle proposée : morceaux vus au moins 5 fois dans le train, plafonnés aux 1,5 M les plus fréquents ; la queue reste aux voisinages et aux embeddings Deezer. Budget total estimé : 4 Go sur 8 `[?]`, à mesurer à l'étape 4.

## 3. Partir des embeddings collaboratifs de Deezer

- Deezer initialise ses vecteurs de morceaux par une factorisation de matrice puis les affine, et écrit que cela « améliore les performances », sans donner de chiffre (https://arxiv.org/html/2304.09061v1). C'est le « MF » de MF-Transformer.
- Chiffres trouvés ailleurs, avec des vecteurs de texte : SASRec initialisé passe de 0,311 à 0,390 de NDCG@10 sur Amazon Beauty, soit +25 % (https://cdn.amazon.science/82/6b/eb8e46254998a35d82677374ba85/simrec-mitigating-the-cold-start-problem-in-sequential-recommendation-by-integrating-item-similarity.pdf) ; BERT4Rec initialisé gagne 15 à 20 % de NDCG@20 (https://arxiv.org/html/2402.01339v2).
- Gelés ou affinés : gelés, les vecteurs font à peine mieux que SASRec parti de zéro (59,66 contre 58,51 de HR@5) ; affinés, ils montent à 70,85 (https://arxiv.org/html/2404.08796v3). Un compromis publié en 2025, testé aussi sur de la musique : vecteurs gelés plus un petit écart appris (https://dl.acm.org/doi/10.1145/3705328.3748038).
- Temps gagné : aucun chiffre trouvé `[?]`. Indice : sur OTTO, TRON atteint 0,409 de Recall@20 après une époque et 0,444 après dix, donc 92 % du résultat dès la première (https://arxiv.org/html/2307.14906v2).
- Choix : initialiser avec les vecteurs Deezer (entiers × échelle, voir `kickoff/track2-attendus.md`), les affiner, tirage aléatoire pour les morceaux sans vecteur. Si leur dimension n'est pas 128 `[?]`, prendre leur dimension comme taille du modèle jusqu'à 256, au-delà réduire par ACP.

## 4. Le titre comme premier jeton

Vocabulaire : un **jeton** est une case de la séquence lue par le modèle ; un **encodeur de texte gelé** est un modèle de langue qu'on utilise tel quel pour transformer le titre en vecteur.

- Exemple publié le plus proche : D2KLab (défi 2018) nourrit un réseau récurrent avec des vecteurs de morceau, d'album et d'artiste pré-entraînés, plus un vecteur de titre fastText. Avec le titre, la R-précision passe de 0,1557 à 0,1572 et le NDCG de 0,1702 à 0,1708 (https://figshare.com/articles/presentation/An_Ensemble_Approach_of_Recurrent_Neural_Networks_using_Pre-Trained_Embeddings_for_Playlist_Completion/7176854). Gain réel, minuscule ; l'équipe finit 37e (https://arxiv.org/html/1810.01520v2).
- Les organisateurs de 2018 concluent que le titre n'aide pas dès qu'il y a des morceaux (https://arxiv.org/pdf/1810.01520), et Deezer l'ignore dans son étude pour cette raison (https://arxiv.org/html/2304.09061v1).
- Spotify (Text2Tracks, 2025) entraîne titre vers morceaux sur des playlists ; un modèle génératif y bat de 127 % un encodeur à deux tours affiné (https://research.atspotify.com/2025/4/text2tracks-improving-prompt-based-music-recommendations-with-generative-retrieval). Hors de portée en une nuit.
- Choix : jeton 0 = vecteur du titre (encodeur MiniLM multilingue déjà prévu dans terrain-4 §3, gelé) passé dans une couche linéaire apprise ; titre remplacé par un jeton « pas de titre » 30 % du temps, puisque 20 % du test n'a pas de titre (`kickoff/track2-attendus.md`). Intérêt attendu : surtout « titre + 1 morceau » `[?]`. C'est la première chose à couper si l'écriture du script déborde.

## 5. Entraîner pour notre évaluation : un ensemble, pas le prochain morceau

- Pinterest a mesuré ce cas précis : quand l'évaluation porte sur toutes les actions futures, entraîner à prédire le seul prochain élément donne 0,198 de Recall@10 ; prédire à chaque position un élément tiré dans tout le futur (« dense all action ») donne 0,229, soit +16 % (https://arxiv.org/html/2205.04507).
- Le vainqueur d'OTTO fait de même : plusieurs articles futurs comme cibles de son réseau (https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution).
- Contre-mesure : sur des jeux de films et de bières, cette variante ne bat pas clairement l'objectif d'origine de SASRec (https://dl.acm.org/doi/full/10.1145/3705328.3759317). Leur test porte sur une fenêtre de temps, pas sur une playlist masquée ; garder l'objectif d'origine en essai de contrôle si le temps le permet.
- Deezer entraîne sur des fenêtres de 11 morceaux et prédit le suivant à chaque position (https://raw.githubusercontent.com/deezer/APC-RTA/main/resources/params/best_params_rta.json), ce qui colle à ses tests de 1 à 10 morceaux visibles.

Schéma proposé, calé sur les six scénarios :
1. Pour chaque playlist et chaque époque, entrée = titre (ou « pas de titre ») + les 25 premiers morceaux dans l'ordre (80 % des cas) ou 25 morceaux tirés au hasard et laissés dans leur ordre d'origine (20 %).
2. À chaque position i, la cible est 2 morceaux tirés uniformément parmi ceux qui seraient cachés si on coupait à i. Une seule passe entraîne ainsi les coupes 0 (titre seul), 1, 5 et 10.
3. Les positions 0, 1, 5, 10 et 25 pèsent trois fois plus dans la perte, parce que le test ne coupe qu'à ces longueurs `[?]`.
4. À l'inférence : vecteur de la dernière position × tous les vecteurs de morceaux, morceaux fournis retirés, 500 premiers gardés avec leur score.

## 6. Bibliothèques en 2026 et carte série 50

| Outil | État | Piège |
|---|---|---|
| PyTorch sur RTX 5060 | La série 50 exige CUDA 12.8 ou plus, donc PyTorch 2.7 ou plus (https://pytorch.org/blog/pytorch-2-7) ; depuis PyTorch 2.12 la version CUDA 12.8 est abandonnée au profit de CUDA 13.0, qui demande le pilote 580.88 sous Windows (http://pytorch.org/blog/pytorch-2-12-release-blog) ; nous avons le 610.74 | Installer `torch==2.14.1` depuis `https://download.pytorch.org/whl/cu130` : la roue Windows Python 3.12 y figure (https://download.pytorch.org/whl/cu130/torch/). Un `pip install torch` nu peut ramener une version sans carte graphique `[?]` |
| Windows natif ou WSL | Les roues Windows gèrent la série 50 (https://github.com/pytorch/pytorch/issues/172162) | WSL ne prend par défaut que 50 % de la mémoire vive, soit 7,8 Go chez nous (https://learn.microsoft.com/en-us/windows/wsl/wsl-config), et lit les disques Windows lentement (https://github.com/microsoft/WSL/issues/4197). **Rester en Windows natif** : les données sont sur `E:` |
| Dépôt Deezer `APC-RTA` | 3 commits, avril 2023, « un modèle intermédiaire est sauvé à chaque époque » (https://github.com/deezer/APC-RTA) | Pas de licence déclarée (https://api.github.com/repos/deezer/APC-RTA), dépendances de 2022, chemins et tailles du MPD écrits en dur. À lire comme plan, à réécrire : le règlement veut du code écrit pendant le hackathon |
| RecTools 0.19 (juin 2026) | SASRec avec `sampled_softmax`, `gBCE` et `n_negatives` (https://rectools.readthedocs.io/en/stable/api/rectools.models.nn.transformers.sasrec.SASRecModel.html) ; base de l'article eSASRec | Objectif « morceau suivant » seulement ; jeton titre, initialisation et masquage sur mesure demandent de surcharger trois classes `[?]` |
| `replay-rec` 0.23 (12 nov. 2026) | SasRec, deux tours, négatifs groupés pour grands lots (https://github.com/sb-ai-lab/RePlay/releases) | Architecture refondue en 0.21, anciens modèles dépréciés (même source) : exemples en ligne souvent périmés |
| RecBole 1.2.1 (févr. 2025) | Plus de 90 modèles (https://www.recbole.io/docs) | Son découpage des séquences multiplie les itérations : 360 min contre 38 pour la même qualité de SASRec sur ML-1M (https://arxiv.org/html/2408.03873v1) |
| Code gSASRec PyTorch | Port officiel, licence Apache 2.0, validé contre l'original (https://github.com/asash/gSASRec-pytorch) | 256 négatifs tirés par position : lourd à 1 M de morceaux (voir §2) |
| GRU4Rec officiel PyTorch | Validé contre l'original (https://github.com/hidasib/GRU4Rec_PyTorch_Official) | Licence recherche et enseignement seulement, lent à grand catalogue, `torch.compile` incompatible avec ses embeddings creux (même source) |
| `recommenders` (Microsoft) | 1.2.1, décembre 2024 (https://pypi.org/project/recommenders/) | Son GRU4Rec est jugé « GRU4Rec de nom seulement » par l'auteur de l'algorithme (https://hidasi.eu/assets/pdf/third_party_recsys23_slides.pdf) |
| Transformers4Rec, `torch-rechub` | Figé depuis 2024 pour le premier (https://pypi.org/project/transformers4rec/) ; 1.0.0 en novembre 2026 pour le second (https://pypi.org/project/torch-rechub/) | Aucune mesure à 1 M d'articles trouvée pour `torch-rechub` `[?]` |

Choix : un script PyTorch à nous, 250 lignes environ, sans bibliothèque de recommandation. Notre masquage, le jeton titre et l'initialisation Deezer sortent des cas prévus par toutes ces bibliothèques.

## 7. Estimation honnête

- Débits publiés, en positions de séquence par seconde, lots de 128 : environ 10 000 sur P100 pour Deezer (18 époques de 980 000 playlists × 10 positions en ~5 h, https://arxiv.org/html/2304.09061v1) et 12 000 sur V100 pour TRON (0,227 époque de 194,7 M d'événements par heure, https://arxiv.org/html/2307.14906v2).
- Notre charge : 25 positions par playlist, soit 25 M de positions par époque pour 1 M de playlists, 75 M pour 3 M (calcul).
- À débit égal (hypothèse prudente) : 35 à 42 min l'époque pour 1 M de playlists, 1 h 45 à 2 h 05 pour 3 M. Avec des lots de 1 024 et la précision mixte, deux à quatre fois mieux `[?]`. La seule valeur qui compte sera celle de l'étape 4.
- Époques utiles : 3 à 6 `[?]` (92 % du résultat après la première sur OTTO, §3 ; 18 chez Deezer avec un pas d'apprentissage divisé par deux en cours de route, https://raw.githubusercontent.com/deezer/APC-RTA/main/resources/params/best_params_rta.json). Une nuit de 8 h suffit dans tous les cas : au moins 4 époques dans le pire.
- Score seul : au-dessus du meilleur voisinage sur les scénarios à 5 et 10 morceaux (+5 % de NDCG et +8 % de Recall chez Deezer, §1), en dessous sur « titre seul » et « titre + 1 ». Aucune valeur absolue n'est transposable `[?]`.
- Gain dans le mélange, la question « +1 à +3 % ? » : le bas de la fourchette est mesuré, le haut ne l'est pas. Chez le vainqueur d'OTTO, retirer tous les réseaux fait passer le score de 0,58836 à 0,58306, soit −0,9 %, et un réseau seul plafonne à 0,515 (https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution). Le 20e d'OTTO range transformers et GRU dans « ce qui n'a pas marché » (https://www.kaggle.com/competitions/otto-recommender-system/writeups/kicchotto-20th-place-solution). À l'inverse, chez le vainqueur 2018 le réseau sur l'ordre des morceaux portait le plus gros poids du mélange (terrain-4 §6).
- Traduction pour nous : +1 % relatif sur un score autour de 0,18 vaut +0,002. L'écart entre les deux premiers du classement est de 0,008 (`kickoff/track2-attendus.md`). Le gros du score viendra du mélange de voisinages et du reclassement ; ce modèle en est l'appoint.

## 8. Configuration, lancement de nuit, plan B

**Configuration**
- Catalogue : morceaux vus au moins 5 fois, 1,5 M au plus, identifiants convertis une fois en entiers 32 bits.
- Modèle : dimension 128, 2 blocs transformer, 4 têtes, couche interne 512, dropout 0,2, lecture de gauche à droite, 26 positions (titre + 25), score = produit scalaire avec la table de morceaux.
- Perte : softmax échantillonné, 8 192 négatifs uniformes partagés par lot ; cibles du §5.
- Optimisation : lots de 1 024 playlists, AdamW, pas 0,001 avec 1 000 mises à jour de montée puis décroissance en cosinus, gradient borné à 1, précision mixte.
- Validation : 2 000 playlists du banc (les six scénarios, score officiel) toutes les 2 000 mises à jour.
- **Point de reprise** (fichier qui permet de repartir après un arrêt) : `dernier.pt` toutes les 1 000 mises à jour, écrit sous un nom provisoire puis renommé ; `meilleur.pt` à chaque record de validation.
- Journal : une ligne toutes les 100 mises à jour (perte, positions par seconde, mémoire graphique, dernier score).

**Lancement** (PowerShell, Windows natif ; le module `banc.sequence` reste à écrire) :
```powershell
powercfg /change standby-timeout-ac 0          # le portable ne se met pas en veille sur secteur
$sortie = "E:\Hack Deezer\data\modeles\seq"
Set-Location "E:\Hack Deezer\track2"
do {                                           # relance tant que l'entraînement ne finit pas proprement
  uv run python -m banc.sequence entrainer --data ..\data --sortie $sortie --reprendre --heures 8 *>> "$sortie\journal.txt"
  $code = $LASTEXITCODE; if ($code -ne 0) { Start-Sleep 30 }
} while ($code -ne 0)
```

**Plan B si ça plante à 3 h**
1. La boucle relance toute seule et `--reprendre` repart de `dernier.pt` ; en cas de mémoire graphique pleine, le script divise le lot par deux à la reprise.
2. Tout `meilleur.pt` est exploitable, même après une seule époque (92 % du résultat final sur OTTO, §3).
3. Si rien ne dépasse la porte au matin, on n'ajoute rien : le mélange de voisinages part tel quel, il ne dépend pas de ce modèle.
4. Filet sans entraînement, fait avant la nuit (étape 2) : moyenne des vecteurs Deezer des morceaux fournis, puis plus proches morceaux. C'est le MF-AVG de Deezer : 24,46 % de NDCG contre 27,66 % pour SKNN sur le MPD (https://arxiv.org/html/2304.09061v1).

## Ce qu'on fait, dans l'ordre

| # | Action | Temps estimé | Gain attendu et source |
|---|---|---|---|
| 1 | Installer `torch==2.14.1` (CUDA 13.0) dans le venv de `track2`, vérifier `torch.cuda.is_available()` et la présence de `sm_120` dans `torch.cuda.get_arch_list()` | 15 min | Condition de tout le reste (https://pytorch.org/blog/pytorch-2-7) |
| 2 | Filet : moyenne des vecteurs Deezer → 500 plus proches morceaux, noté par le banc | 20 à 30 min | Une source de candidats de plus ; seul, moins bon que le voisinage : 24,46 contre 27,66 % de NDCG (https://arxiv.org/html/2304.09061v1) |
| 3 | Écrire `banc.sequence` : conversion en entiers, modèle, perte, reprise, appel du banc | 1 h 30 à 2 h | Aucun en soi |
| 4 | Mesurer 300 mises à jour : positions par seconde et pic de mémoire graphique ; fixer lot et plafond de catalogue d'après la mesure | 10 min | Remplace toutes les estimations du §7 |
| 5 | **Porte** : une époque sur 200 000 playlists. Le modèle doit battre le filet de l'étape 2 sur le scénario « 10 premiers morceaux » ; chez Deezer l'écart est de +19 % de NDCG (29,04 contre 24,46, https://arxiv.org/html/2304.09061v1). Sinon on ne lance pas | 30 min | Évite une nuit perdue |
| 6 | Lancer la boucle du §8 pour la nuit, pendant que le processeur fait voisinages et reclassement | 8 h sans personne | +5 % de NDCG sur le voisinage seul aux scénarios à 5-10 morceaux (https://arxiv.org/html/2304.09061v1) `[?]` chez nous |
| 7 | Au matin : exporter 500 candidats et scores pour la validation et le test, les ajouter comme source et comme variable du reclassement, poids réglés par scénario (zéro autorisé pour « titre seul ») | 30 à 45 min | Autour de +1 % relatif sur le mélange (−0,9 % sans réseaux chez le vainqueur d'OTTO, https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution) |
| 8 | Ne soumettre que si le banc local gagne au moins 0,002 | 5 min | Le classement arrondit à trois décimales (`kickoff/track2-attendus.md`) |

Ordre de priorité si le temps manque : les voisinages et leur mélange passent avant l'étape 3 ; dans le script, on coupe d'abord le jeton titre, puis le mode « 25 au hasard ».

## Pièges

- **Débordement silencieux de mémoire graphique** : sous Windows, le pilote déverse le trop-plein dans la mémoire vive au lieu de planter, et tout ralentit ; régler « CUDA - Sysmem Fallback Policy » sur « Prefer No Sysmem Fallback » pour `python.exe` (https://nvidia.custhelp.com/app/answers/detail/a_id/5490).
- **Validation locale trop flatteuse** : les embeddings Deezer sont appris sur les cooccurrences en playlists (`kickoff/track2-attendus.md`), donc peut-être sur nos playlists de validation entières `[?]`. Tout modèle qui s'en sert (étapes 2 et 6) peut briller en local et moins au classement : caler l'écart avec une soumission du filet avant de s'y fier.
- **Fuite entre étages** : retirer du train de ce modèle les mêmes playlists de validation que le banc, et celles réservées au reclassement (terrain-4 §5).
- **Mémoire vive, 15,7 Go** : 3 M de titres × 384 nombres en 32 bits = 4,6 Go (calcul). Encoder les titres uniques seulement, stocker en 16 bits sur disque et lire par morceaux ; ne pas charger les données pendant que LightGBM construit ses candidats.
- **Scénarios courts** : à 1 ou 2 morceaux visibles le voisinage bat le transformer (https://arxiv.org/html/2304.09061v1) ; ne jamais lui donner un poids uniforme sur les six scénarios.
- **Morceaux hors catalogue du modèle** : les ignorer en entrée, et compléter la liste de 50 avec les voisinages ; toujours 50 morceaux distincts hors morceaux fournis.
- **Négatifs** : ni « seulement dans le lot », ni perte d'origine avec des milliers de négatifs (§2).
- **Portable la nuit** : sur secteur, capot ouvert, mises à jour Windows en pause `[?]` ; la carte est bridée à 70 W (sortie de `nvidia-smi`), surveiller la colonne « positions par seconde » du journal pour repérer un bridage thermique.
- **`torch.compile`** : ne pas l'activer cette nuit, c'est une source de panne de plus sous Windows `[?]` et il gère mal les embeddings creux (https://github.com/hidasib/GRU4Rec_PyTorch_Official).
- **Rien dans git** : poids, journaux et candidats restent sous `data/` (règle 9 du `CLAUDE.md` du dépôt).
- **Classement public** : calculé sur une partie restreinte du test (`kickoff/track2-attendus.md`) ; un gain de 0,001 au classement ne valide rien.

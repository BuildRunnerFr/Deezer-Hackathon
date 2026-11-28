# M. La frontière 2024-2026 : ce qui aide vraiment à compléter une playlist

Décision débloquée : quelles méthodes de 2024-2026 battent les recettes classiques sur NOTRE score, et lesquelles tiennent en une nuit sur un portable 8 Go.
Recherche du 28 nov. 2026. Un lien par affirmation ; `[?]` = non vérifié, déduction ou estimation. Rien d'antérieur à 2023 sauf comparaison. Ne répète ni `terrain-4-track2-etat-de-lart.md` ni `E-reclassement-et-melange.md`.

## 0. Version simple

Les méthodes récentes fournissent de meilleurs « dictionnaires » : des **embeddings** (vecteurs de nombres qui résument un titre de playlist, un artiste ou un morceau) et de meilleures recettes pour les entraîner. Le « juge » final reste un reclasseur par arbres nourri de plusieurs sources. Trois constats commandent le reste :
1. Au RecSys Challenge 2026, qui portait sur la recommandation musicale, les systèmes acceptés suivent presque tous le même plan : sources lexicales, vecteurs denses et cooccurrence, fusion, puis LightGBM ou XGBoost ; les LLM y rédigent surtout le texte de réponse (https://dl.acm.org/doi/full/10.1145/3842413.3842414).
2. Le neuf gagne là où le signal collaboratif manque : titre seul, un seul morceau, morceaux rares (§7). Chez nous : les scénarios « titre seul » et « titre + 1 » (20 % du test), et le titre présent dans 80 % des playlists.
3. La recommandation générative pure perd encore contre un modèle de séquence classique bien réglé sur catalogue connu (§7). C'est le dernier pari de la liste.

## 1. La recommandation générative

Vocabulaire. **Identifiant sémantique** (Semantic ID) : chaque morceau reçoit 2 à 4 petits codes, de sorte que deux morceaux proches partagent leurs premiers codes. **RQ-VAE** : réseau qui apprend ces codes par quantifications successives du reste. **RQ-KMeans** : même idée avec de simples k-moyennes en cascade, sans réseau. **Récupération générative** : un modèle de langage écrit directement les codes du morceau à recommander. **Recherche en faisceau** (beam search) : garder les N meilleures suites de codes à chaque pas pour sortir N morceaux.

| Méthode | Gain mesuré | Données, coût | Code | Sur 8 Go en une nuit |
|---|---|---|---|---|
| TIGER (Google, fin 2023, repère) | annoncé meilleur que SASRec ; non confirmé une fois SASRec réglé (§7) (https://arxiv.org/abs/2305.05065) | petits jeux Amazon | pas de code officiel ; portages GRID et cornac (https://github.com/PreferredAI/cornac/blob/master/cornac/models/tiger/README.md) | entraînable, sans avantage prouvé |
| Text2Tracks (Spotify, 2025) : titre vers morceaux | hits@10 0,270 contre 0,119 pour un bi-encodeur affiné (+127 %) ; codes tirés d'embeddings collaboratifs 0,270 contre 0,180 pour des codes tirés du texte (https://arxiv.org/abs/2503.24193) | 1 M de paires (titre, morceau), 500 000 morceaux (même source) | non officiel (https://github.com/mayurbhangale/Text2Tracks) | oui en version réduite, risqué (pari 5) |
| Semantic IDs recherche + reco (Spotify, 2025) | RQ-KMeans 0,049 contre 0,024 pour RQ-VAE en R@30 ; codes issus du contenu meilleurs sur les morceaux moyens (0,070 contre 0,035), codes collaboratifs meilleurs sur les plus populaires (0,170 contre 0,090) (https://arxiv.org/abs/2508.10478) | MovieLens, 62 000 films, flan-t5-base, 3 époques | non trouvé [?] | la leçon se reprend, pas le modèle |
| GRID (Snap, 2025), banc d'essai | k-moyennes résiduelles ≥ RQ-VAE (R@10 0,0639 contre 0,0593) ; passer l'encodeur de texte de 780 M à 11 Md de paramètres : 0,0639 vers 0,0646 ; sans augmentation par fenêtre glissante : 0,0447 au lieu de 0,0597 (https://arxiv.org/abs/2507.22224) | jeux Amazon | https://github.com/snap-research/GRID | bon point de départ si on tente |
| Semantic IDs musique (Pandora, 2025) | test en ligne sur 10 M d'auditeurs : heures d'écoute −0,08 % (non significatif), nouveautés jouées +0,81 %, paramètres divisés par 2 (https://arxiv.org/html/2507.18800) | production | non | gain de taille, pas de précision |
| OneRec (Kuaishou, 2025) | +1,6 % de temps de visionnage en production (https://arxiv.org/abs/2502.18965) | milliards d'interactions [?] | non confirmé [?] | non |
| HSTU (Meta, 2024) | jusqu'à +65,8 % de NDCG sur jeux publics et synthétiques, +12,4 % en ligne, 1 500 Md de paramètres (https://arxiv.org/abs/2402.17152) | échelle Meta | https://github.com/facebookresearch/generative-recommenders [?] | l'architecture oui, le gain d'échelle non |
| LC-Rec, HLLM | HLLM affine des LLM jusqu'à 7 Md de paramètres (https://arxiv.org/abs/2409.12740) | plusieurs GPU [?] | https://github.com/bytedance/HLLM | non |

Lecture : la seule preuve musicale qui nous concerne est Text2Tracks, et elle dit deux choses. Les codes doivent venir d'embeddings collaboratifs, que Deezer nous donne déjà (`collaborative_embedding`). Et ses concurrents étaient faibles : aucun « voisins de titres puis vote des morceaux », la recette que l'équipe EURECOM a publiée au RecSys 2025 (https://dl.acm.org/doi/full/10.1145/3705328.3748053).

## 2. Les modèles de fondation pour la recommandation

Un **modèle de fondation** est ici un gros transformer entraîné à prédire la suite de l'historique, réutilisé ensuite partout. L'échelle ne se transpose pas, quatre recettes oui :
- **Prédire plusieurs éléments futurs** au lieu du seul suivant : Netflix le fait pour éviter les prédictions myopes (https://netflixtechblog.com/foundation-model-for-personalized-recommendation-1a0bd8e02d39), Pinterest (PinFM) vise tous les positifs d'une fenêtre future (https://pyemma.github.io/Recsys-2025-Paper-Summary/). Notre tâche est exactement celle-là : retrouver l'ensemble des morceaux cachés.
- **Mélanger identifiant et métadonnées** : Netflix additionne un vecteur appris par identifiant et un vecteur tiré des métadonnées, pondérés selon l'ancienneté, et coupe l'identifiant au hasard pendant l'entraînement pour forcer l'usage des métadonnées (même source Netflix). C'est le remède pour nos morceaux rares.
- **Softmax échantillonné** (comparer le bon morceau à un échantillon de mauvais plutôt qu'à tout le catalogue) : PinFM l'emploie sous forme InfoNCE et trouve l'attention à sens unique meilleure que la bidirectionnelle (même résumé PinFM).
- **eSASRec** (RecSys 2025) : SASRec, softmax échantillonné et couches LiGR ; +23 % de NDCG@10 sur ActionPiece, un modèle génératif récent, et au niveau de HSTU sur le banc de type production (https://arxiv.org/abs/2508.06450).

## 3. Les LLM dans la boucle

- **Embeddings de LLM pour initialiser un modèle de séquence** : LLM2Rec (KDD 2025) gagne 3,5 à 7 % de Recall@10 sur le meilleur embedding concurrent avec SASRec ; l'essentiel vient de l'affinage sur les interactions (Games : 0,0740 puis 0,0795 après affinage collaboratif, 0,0865 au final) et un encodeur ordinaire (BGE, 0,0733) fait jeu égal avec un LLM non affiné (0,0740) (https://arxiv.org/html/2506.21579). Le tableau ne contient pas de SASRec à identifiants seuls : le gain face à un classique reste inconnu [?]. Code : https://github.com/HappyPointer/LLM2Rec ; affiner un LLM en une nuit sur 8 Go est hors budget [?].
- **LLM comme reclasseur de fin de liste** : dans une comparaison contrôlée, les encodeurs de texte battent les LLM reclasseurs, à froid comme à chaud, et les LLM font souvent moins bien que BM25 (https://arxiv.org/abs/2512.13001). Au RecSys Challenge 2026, une injection d'artistes par LLM appliquée largement fait chuter le NDCG de 18,9 % ; limitée à 9 sessions elle rapporte +0,8 % (https://arxiv.org/abs/2608.23484).
- **LLM qui écrit la playlist à partir du titre** : GPT-4o sans exemple atteint 0,064 de précision@10 contre 0,179 pour un petit encodeur affiné suivi d'un vote ; Llama 3.1 fait 0,059 ; les deux chiffres viennent de jeux de test différents, 22 playlists pour les LLM (https://dl.acm.org/doi/full/10.1145/3705328.3748053).
- **LLM pour enrichir les métadonnées** : Deezer le fait en production (Text2Playlist : un LLM extrait genre, décennie, humeur, puis on cherche dans les étiquettes du catalogue ; 45 % des playlists générées réécoutées contre 27 % pour les manuelles), sans mesure hors ligne (https://arxiv.org/abs/2501.05894). MusicRec (2026) annonce jusqu'à +95 % de Recall grâce aux attributs de contenu, surtout quand le modèle de base est faible, sans isoler la part des étiquettes de LLM (https://arxiv.org/abs/2606.00125). Aucun chiffre trouvé pour des étiquettes déduites du seul couple artiste et titre [?].
- **Démarrage à froid** (morceau ou playlist sans historique) : en musique, s'appuyer sur le catalogue de l'artiste fait plus que doubler Recall et NDCG face aux méthodes de contenu seul (https://arxiv.org/abs/2604.07090). Le savoir du monde d'un LLM est donc moins utile que le signal collaboratif de l'artiste, que nous avons.

## 4. Petits modèles sur 8 Go : débits réels

| Modèle | Débit publié | Matériel de la mesure | 3 M de textes courts |
|---|---|---|---|
| Statique potion-base-8M (un **encodeur statique** additionne des vecteurs de mots précalculés, sans réseau) | 124 000 textes/s (https://huggingface.co/blog/static-embeddings) | processeur i7-13700K | moins d'une minute |
| Statique multilingue (static-similarity-mrl) | 89 000 textes/s sur un fil (https://huggingface.co/univo-models/static-similarity-mrl-multilingual-int8-128) | Apple M2 | moins d'une minute |
| all-MiniLM-L6-v2 (22 M de paramètres) | 16 900 textes/s (https://huggingface.co/blog/static-embeddings) | RTX 3090 | 3 min ; sur notre carte 2 à 3 fois plus [?] |
| bge-base (110 M) | 4 400 textes/s (même source) | RTX 3090 | 11 min ; chez nous 30 min [?] |
| gte-large (434 M) | 966 textes/s (même source) | RTX 3090 | 52 min ; chez nous 2 h [?] |
| Qwen3-Embedding-0.6B | 2 800 textes/s par lots de 256, textes de 5 jetons, sous vLLM (https://arxiv.org/abs/2611.10845) [?] | carte non précisée | 18 min ; chez nous inconnu [?] |
| Génération, Qwen3-8B en NVFP4 sous vLLM 0.12 | 1 249 à 2 114 jetons/s cumulés pour 32 à 128 requêtes simultanées (https://arxiv.org/html/2601.09527v1) | RTX 5060 Ti 16 Go | voir ci-dessous |
| Génération, Qwen3-4B en AWQ 4 bits | 116 jetons/s seul, 1 502 par lots de 8 (https://nvidia.github.io/TensorRT-Edge-LLM/user_guide/performance/performance-benchmarks.html) | carte non précisée [?] | voir ci-dessous |

**Quantification** : stocker les poids sur 4 bits au lieu de 16 pour tenir en mémoire. **vLLM** : serveur qui traite beaucoup de requêtes à la fois. Conséquences chiffrées (calculs `[?]`) : encoder tout le catalogue est une affaire de minutes. Générer 30 jetons par morceau pour 1 M de morceaux fait 30 M de jetons, soit 4 à 7 h à 1 200-2 000 jetons/s : trop. Générer pour 100 000 artistes fait 3 M de jetons, soit 25 à 45 min : faisable. Aucune mesure publiée sur une RTX 5060 Laptop 8 Go : mesurer 1 000 textes avant de lancer [?].

## 5. Embeddings de texte pour titres courts et multilingues

- **Titres de playlists** : l'affinage compte plus que le choix du modèle. Un bi-encodeur passe de 0,065 à 0,119 de hits@10 une fois affiné sur les paires (titre, morceaux) (https://arxiv.org/abs/2503.24193) ; un MiniLM affiné double à peu près ses scores à 66 morceaux (Recall 0,065 vers 0,138) (https://dl.acm.org/doi/full/10.1145/3705328.3748053).
- **Candidats 2026** : EmbeddingGemma 300M, premier des modèles de moins de 500 M de paramètres sur le banc multilingue MTEB d'après ses auteurs (https://arxiv.org/abs/2509.20354) ; Qwen3-Embedding-0.6B, multilingue et pilotable par consigne (https://arxiv.org/abs/2506.05176), repris gelé par plusieurs équipes du RecSys Challenge 2026 (https://dl.acm.org/doi/full/10.1145/3842413.3842414).
- **Statiques** : potion-multilingual-128M, 101 langues, 256 dimensions, distillé de bge-m3, 47,3 de moyenne contre 52,1 pour LaBSE (https://huggingface.co/minishlab/potion-multilingual-128M) ; static-similarity-mrl-multilingual-v1, 50 langues, 92 % de la qualité de multilingual-e5-small en similarité, « pas fait pour la recherche » selon sa fiche (https://huggingface.co/sentence-transformers/static-similarity-mrl-multilingual-v1). Limite : l'ordre des mots est ignoré (https://huggingface.co/univo-models/static-similarity-mrl-multilingual-int8-128).
- **Noms d'artistes** : ce sont des noms propres, un encodeur ne connaît bien que les célèbres [?]. Deux signaux plus sûrs : la présence exacte du nom d'artiste dans le titre de la playlist, signal au poids le plus fort (4,86) de la fusion d'une équipe du RecSys Challenge 2026 (https://arxiv.org/abs/2608.23484), et le vecteur collaboratif moyen de l'artiste (https://arxiv.org/abs/2604.07090).

## 6. Deux tours et apprentissage contrastif : recettes qui convergent vite

**Deux tours** : un réseau résume la playlist, un autre le morceau, et le score est leur produit scalaire. **InfoNCE** : la perte qui rapproche la bonne paire et éloigne les autres. **Négatifs dans le lot** : les mauvais exemples sont les morceaux des autres playlists du même lot, donc surtout des morceaux populaires.
- **Corriger le biais de popularité** (correction **logQ** : retrancher au score le logarithme de la fréquence du morceau) : sans elle, les négatifs du lot s'effondrent ; la version corrigée de Yandex (RecSys 2025) donne +82 % de NDCG@20 sur Steam face à l'absence de correction, et entre −1 % et +10 % face au logQ standard (https://arxiv.org/html/2507.09331v2). Code : https://github.com/NonameUntitled/logq.
- **Négatifs mixtes** (lot + tirage uniforme dans le catalogue) : c'est le réglage retenu dans les deux bancs de ce même papier (même source).
- **Softmax complet quand il tient en mémoire** : passer SASRec à l'entropie croisée sur tout le catalogue le fait dépasser les recommandeurs à LLM de 21 % en NDCG@10 sur Beauty (https://arxiv.org/abs/2408.14238). Au-delà de quelques centaines de milliers de morceaux, softmax échantillonné [?].
- **Initialiser par des vecteurs pré-appris** : preuve Text2Tracks (codes collaboratifs 0,270 contre texte 0,180) (https://arxiv.org/abs/2503.24193). Notre avantage : les vecteurs Deezer viennent des playlists ET des sessions d'écoute, donc de plus de données que notre jeu d'entraînement (`kickoff/track2-attendus.md`).
- **Durée** : sur 1 M de playlists, les transformers « représenter puis agréger » de Deezer (2023, repère) s'entraînent en 15 min à quelques heures sur une Tesla P100 (https://arxiv.org/pdf/2304.09061v1.pdf) ; code https://github.com/deezer/APC-RTA. Notre carte en demi-précision devrait faire au moins aussi bien [?].

## 7. Les mesures honnêtes : où le classique gagne encore, où le neuf gagne

Le classique gagne :
- **Catalogue connu, modèle bien réglé** : un SASRec réglé bat TIGER sur Beauty sur toutes les mesures sauf une, pour moitié moins de temps d'entraînement (https://github.com/PreferredAI/cornac/blob/master/cornac/models/tiger/README.md). Étude de reproductibilité de sept. 2026 : aucune méthode à identifiants sémantiques ne domine, SASRec bat plusieurs méthodes génératives sur deux jeux sur trois (https://arxiv.org/html/2609.24430).
- **LLM recommandeurs** : battus par SASRec dès qu'on lui donne la bonne perte (https://arxiv.org/abs/2408.14238) ; la reproduction de LLMRec (RecSys 2025) tombe 51 à 72 % sous les chiffres d'origine (https://dl.acm.org/doi/full/10.1145/3705328.3748154).
- **Musique à grande échelle** (Yambda, Yandex 2025) : ItemKNN gagne à 50 M d'événements (NDCG@10 0,0781 contre 0,0748 pour SASRec), SASRec passe devant à 500 M (0,0754 contre 0,0708), la factorisation iALS reste loin (0,0407) (https://arxiv.org/html/2505.22238v2).
- **Second étage** : au RecSys Challenge 2026, XGBoost LambdaMART ajoute +20 % de NDCG à une fusion déjà réglée, et un simple signal « même album que les derniers morceaux » +40 % sur le jeu de développement (https://arxiv.org/abs/2608.23484).

Le neuf gagne :
- **Peu d'historique** : pour des utilisateurs nouveaux, TIGER 0,0528 contre 0,0418 pour SASRec en Recall@10 (https://arxiv.org/html/2603.29845). Nos scénarios à 0 ou 1 morceau y ressemblent.
- **Entrée en texte** : Text2Tracks, +127 % (https://arxiv.org/abs/2503.24193).
- **Morceaux moyens et rares** : codes issus du contenu 0,070 contre 0,035 pour les codes collaboratifs (https://arxiv.org/abs/2508.10478).
- **Limite du neuf sur les morceaux jamais vus** : un modèle génératif ne parvient pas à les produire, leur probabilité reste sous le seuil du faisceau, alors qu'une recherche dense garde un score non nul (https://arxiv.org/html/2411.18814) ; scores de 0,002 à 0,03 au mieux (https://arxiv.org/html/2603.29845).

## 8. Ce que le matériel et le logiciel de 2026 permettent sur ce portable

- **PyTorch sur RTX 50** : prise en charge de l'architecture Blackwell et roues CUDA 12.8 depuis la version 2.7, avec Triton 3.3 pour `torch.compile` (compilation du modèle pour accélérer les passes) (https://pytorch.org/blog/pytorch-2-7/).
- **Recherche exacte de voisins** : 7 000 playlists contre 2 M de morceaux en 128 dimensions font 1,8 × 10¹² multiplications, soit quelques secondes en un produit matriciel sur la carte, pour 0,5 Go en demi-précision (calcul `[?]`). Un index approché est inutile à cette taille ; FAISS avec cuVS existe si besoin (5 M de vecteurs : 1,98 ms vers 1,14 ms par requête) (https://engineering.fb.com/2025/05/08/data-infrastructure/accelerating-gpu-indexes-in-faiss-with-nvidia-cuvs/).
- **Cooccurrence complète** : la matrice morceau × morceau entière ne tient pas (2 M² cases), mais les lignes utiles aux playlists de test se calculent à la demande par produit creux sur la carte [?].
- **Reclasseur en minutes** : les objectifs de classement de XGBoost tournent sur GPU (https://developer.nvidia.com/blog/learning-to-rank-with-xgboost-and-gpu/) ; accélération de l'ordre de 23 fois rapportée sur une version de 2020 [?].
- **Demi-précision** (calculs sur 16 bits, `torch.autocast`) : mémoire divisée par deux et entraînement plus rapide ; facteur à mesurer chez nous [?].
- **LLM local par lots** : plus de 1 000 jetons/s cumulés sur une carte grand public (§4), ce qui rend possible l'étiquetage de 100 000 artistes dans la nuit.
- **Mesuré sur notre machine le 28 nov.** : WSL voit la carte (`nvidia-smi` : RTX 5060 Laptop, 8 151 Mio) mais seulement 7 Go de mémoire vive, et `torch` n'y est pas installé.

## Les cinq paris modernes, dans l'ordre

Classement par (gain attendu sur notre score) × (chance que ça marche en une nuit). Gains et probabilités : estimations `[?]`, à remplacer par la mesure du banc local.

1. **Vecteurs gelés comme sources et comme variables du reclasseur.** Pour chaque playlist, un centre pondéré des morceaux fournis (poids décroissant 0,85, recette https://arxiv.org/abs/2608.23484) dans trois espaces : collaboratif Deezer, audio, texte « artiste, titre » (Qwen3-Embedding-0.6B ou statique). Chaque espace donne 300 candidats par recherche exacte et une variable de similarité ; on ajoute « même album », « même artiste » et le nom d'artiste présent dans le titre. Cible : les quatre scénarios avec morceaux (80 %). Coût : 1 h de code, 15 min de calcul. Départ : produit matriciel torch, puis le reclasseur du rapport E. Gain +0,003 à +0,008, chance 80 %. Arrêt à 2 h : si les trois variables ajoutent moins de +0,002 en local sur « titre + 10 », garder la seule variable collaborative.
2. **Tour « titre » affinée vers l'espace collaboratif.** Encodeur multilingue (statique + petite couche pour aller vite, multilingual-e5-small ou EmbeddingGemma ensuite) entraîné en InfoNCE avec correction logQ : le titre doit tomber près du centre collaboratif de sa playlist. À l'usage : titre vers morceaux voisins, et titre vers titres voisins puis vote. Cible : « titre seul » et « titre + 1 » (20 %), plus une variable pour les 60 % qui ont titre et morceaux. Coût : 30 min à 1 h 30 de carte. Départ : sentence-transformers, https://github.com/NonameUntitled/logq. Gain +0,003 à +0,010, chance 65 %. Arrêt à 2 h : score local « titre seul » pas 10 % au-dessus des voisins de titres classiques.
3. **Transformer « représenter puis agréger » initialisé par les vecteurs Deezer.** Morceau = projection du vecteur Deezer + résidu appris, identifiant coupé au hasard (recette Netflix) ; playlist = 2 couches d'attention sur les morceaux, plus le vecteur du pari 2 ; cible = tous les morceaux cachés ; masques d'entraînement calqués sur les six scénarios ; softmax échantillonné, négatifs mixtes, demi-précision. Sert de source de candidats et de variable, pas de classement final. Cible : scénarios à 5, 10 et 25 morceaux (80 %). Coût : 1 à 3 h de carte. Départ : https://github.com/deezer/APC-RTA. Gain +0,003 à +0,010, chance 45 %. Arrêt à 2 h : Recall@200 sous celui de la cooccurrence ET union des candidats à moins d'un point de mieux.
4. **Étiquettes par LLM au niveau artiste.** Un modèle de 4 Md de paramètres en 4 bits sous vLLM écrit, pour les 100 000 artistes les plus présents, genre, décennie, langue, pays et humeur en JSON ; la langue des paroles se détecte sans LLM sur `lyrics_extract`. Usage : variables de correspondance entre mots du titre et étiquettes. Cible : « titre seul », « titre + 1 », morceaux rares. Coût : 1 h de mise en place, 30 à 60 min de carte. Départ : vLLM avec sortie JSON contrainte. Gain +0,001 à +0,004, chance 30 %. Arrêt à 2 h : moins de 50 000 artistes étiquetés, ou plus de 20 % d'erreurs sur 50 artistes peu connus vérifiés à la main.
5. **Text2Tracks réduit.** Codes RQ-KMeans 3 × 256 (quantificateur résiduel de FAISS) sur les vecteurs Deezer, flan-t5-small affiné « titre vers codes », faisceau de 100. Cible : « titre seul » (10 %). Coût : 3 à 5 h, dont le décodage contraint. Départ : https://github.com/snap-research/GRID. Gain au plus +0,005, chance 15 %. Arrêt à 2 h : hits@50 en validation sous le pari 2. Sous-produit utile même en cas d'échec : les codes servent de variables catégorielles et de repli pour les morceaux rares.

Écartés : LLM comme reclasseur final, affinage d'un LLM (LLM2Rec, HLLM, LC-Rec), entraînement d'un RQ-VAE, modèle génératif comme classement unique (preuves aux §3 et §7).

## Pièges

- **WSL plafonne à 7 Go de mémoire vive** (mesuré) : la valeur par défaut est la moitié de la mémoire de Windows (https://learn.microsoft.com/windows/wsl/wsl-config). Régler `.wslconfig` ou charger les Parquet par morceaux, sinon le processus est tué sans message.
- **`nvidia-smi` qui marche ne prouve rien** : un cas de carte Blackwell visible dans WSL mais CUDA indisponible pour les applications est documenté (https://forums.developer.nvidia.com/t/blackwell-gpu-rtx-5060-ti-cuda-not-available-to-applications-in-wsl-despite-working-nvidia-smi/344426). Vérifier `torch.cuda.is_available()` et installer une roue cu128, PyTorch 2.7 ou plus (https://pytorch.org/blog/pytorch-2-7/).
- **Négatifs du lot sans correction logQ** : le modèle apprend à fuir les morceaux populaires, alors que notre score les récompense (https://arxiv.org/html/2507.09331v2).
- **Juger un modèle sur négatifs échantillonnés** : deux modèles égaux sur 100 négatifs tirés au hasard peuvent différer de 40 % sur le catalogue entier [?]. Toujours le banc local complet.
- **Faisceau trop étroit** : il faut au moins autant de faisceaux que de morceaux demandés (https://github.com/PreferredAI/cornac/blob/master/cornac/models/tiger/README.md), donc 50 et plus par playlist, 7 000 fois.
- **Tableaux de papiers LLM** : les comparaisons opposent souvent le neuf à un classique mal réglé (https://arxiv.org/abs/2408.14238). Un gain publié sans SASRec ou ItemKNN réglé en face vaut `[?]`.
- **Signal « même album »** : ses auteurs l'ont retiré de leur soumission finale par crainte d'un artefact du jeu de données (https://arxiv.org/abs/2608.23484). À valider sur nos masques « premiers morceaux », où il a des chances d'être réel [?].
- **LLM sur artistes peu connus** : hallucinations probables, aucune mesure publiée pour le couple artiste et titre seul [?]. Ne jamais en faire un filtre dur, seulement une variable.
- **Débits du §4** : mesurés sur d'autres cartes. Chronométrer 1 000 textes avant de lancer la nuit.
- **Données** : tout tourne en local (vLLM, sentence-transformers). Aucune API d'embedding hébergée, le dataset ne quitte pas la machine.
- **Budget de carte** : 8 Go ne portent qu'un seul gros travail à la fois. Ordonner les paris 1, 2, 3 l'un après l'autre sur la carte ; le reste (cooccurrence, arbres) reste sur le processeur.

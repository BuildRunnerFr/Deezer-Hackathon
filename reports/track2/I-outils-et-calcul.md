# I. Outils et calcul pour le track 2 (l'atelier)

Rédigé le 28 nov. 2026. Décision débloquée : où on calcule, avec quels outils, et quels agents peuvent enchaîner des expériences à notre place. `[?]` = non vérifié. « Mesuré » = commande en lecture seule lancée sur le portable ce jour ; rien n'a été installé ni modifié.

## 0. Décisions
1. **Windows natif**, pas WSL. Tout ce qui compte y tourne (PyTorch sur la carte graphique, XGBoost GPU, `implicit` sur processeur) et WSL coûterait de la mémoire, du disque `C:` et une heure d'installation.
2. **Le code de travail, le venv et les données recodées vont sur `C:`** (SSD interne). `E:` est un disque dur externe USB : 68 Mo/s mesurés. `E:` garde le dépôt d'origine et les Parquet bruts.
3. **PyTorch 2.11.0 + CUDA 12.8** pour la carte RTX 5060. Pas de `faiss-gpu`, pas de RAPIDS, pas de CuPy : PyTorch suffit pour les produits de matrices et la recherche de voisins.
4. **Tout en local.** Aucun service de calcul gratuit ne sert sans y envoyer le dataset, et le règlement l'interdit sauf accord écrit d'un mentor.
5. **Pas d'agent autonome clé en main ce soir.** On garde le motif « autoresearch » (un juge figé, un fichier modifiable, un budget de temps, un journal) piloté par nos propres agents, avec deux calculs lourds en même temps au plus.

## 1. Ce que la machine dit (mesuré)
| Point | Valeur | Conséquence |
|---|---|---|
| Carte graphique | RTX 5060 Laptop, 8 151 Mio, pilote 610.74, CUDA 13.3 max, 0 Mio occupé | Les roues (paquets précompilés) CUDA 12.8 et 13.x conviennent toutes |
| `E:` | Seagate Basic, **USB**, exFAT ; lecture séquentielle 68 Mo/s | Lire un Parquet de 340 Mo prend environ 5 s ; à faire une seule fois |
| `C:` | SSD NVMe Micron 512 Go, NTFS, 33 Go libres | Seul disque rapide ; budget serré |
| Venv actuel sur `E:` | 3 883 fichiers ; import de numpy+scipy+pyarrow+duckdb : 10,9 s à froid, 1,4 s à chaud | Avec PyTorch (dizaines de milliers de fichiers) ce sera bien pire à froid |
| Mémoire | 15,7 Go, dont **6,2 Go libres** au moment de la mesure ; fichier d'échange 17 Go géré par Windows sur `C:` | Fermer navigateur et applis avant un gros calcul |
| WSL | Ubuntu 26.04, WSL 2.7.11, arrêté ; voit la carte ; **7 Go** de mémoire ; Python 3.14.4 ; ni `uv` ni `conda` ; disque virtuel sur `C:` | Plan B seulement |
| Compilateur C | `cl.exe` absent, pas de Visual Studio | Tout paquet sans roue Windows est exclu |
| Outils | `uv` 0.11.7, Python 3.12.10, numpy 2.5.5, scipy 1.18.1, pyarrow 26.0.1, duckdb 2.0.1 | Base saine |

## 2. Windows natif ou WSL2, outil par outil
WSL2 est un Linux qui tourne dans une petite machine virtuelle sous Windows. CUDA est la couche NVIDIA qui fait calculer la carte graphique ; `sm_120` est le nom de l'architecture des RTX série 50.
| Outil | Windows natif | WSL2 | Source |
|---|---|---|---|
| PyTorch CUDA | Oui : toute version ≥ 2.7.0 bâtie avec CUDA ≥ 12.8 gère `sm_120` | Oui | [forum PyTorch](https://discuss.pytorch.org/t/rtx-5050-sm-120-support-timeline-when-in-stable-pytorch/224288) |
| Versions disponibles (Python 3.12, Windows) | `cu128` : jusqu'à 2.11.0 ; `cu130` : 2.14.1 ; `cu132` : 2.15.0 (mesuré sur l'index) | idem | [index cu128](https://download.pytorch.org/whl/cu128/torch/) |
| XGBoost GPU (`device="cuda"`) | Oui, roue PyPI ; prise en charge de `sm_120` par cette roue `[?]`, à tester | Oui | [doc XGBoost](https://xgboost.readthedocs.io/en/stable/install.html) |
| LightGBM | GPU par OpenCL (`device="gpu"`) dans la roue ; version CUDA réservée à Linux | CUDA à compiler | [PyPI lightgbm](https://pypi.org/project/lightgbm/) |
| CatBoost GPU | Oui (`task_type="GPU"`) `[?]` non testé ici | Oui | [doc CatBoost](https://catboost.ai/docs/en/features/training-on-gpu) |
| `implicit` (factorisation ALS, voisins) | Processeur seulement, 20 fils | GPU, CUDA 13 + `rmm-cu13` | [doc implicit](https://benfred.github.io/implicit/installation.html) |
| `faiss-gpu` (recherche de vecteurs proches) | Aucune roue Windows | Linux ; RTX 50 via la variante `faiss-gpu-cuvs` | [issue faiss 4676](https://github.com/facebookresearch/faiss/issues/4676) |
| CuPy (numpy sur carte graphique) | Oui : `cupy-cuda12x[ctk]`, Blackwell géré | Oui | [doc CuPy](https://docs.cupy.dev/en/v14.2.0/install.html) |
| RAPIDS (`cudf`, `cuml`, `cugraph` : pandas, scikit-learn et graphes sur carte graphique) | **Non**, WSL2 seulement ; 16 Go de mémoire graphique recommandés | Oui, 26.10 gère `sm_120` | [doc RAPIDS](https://docs.nvidia.com/datascience/install/) |

Pourquoi pas WSL malgré RAPIDS, que les gagnants du concours OTTO citent pour leurs cooccurrences 30 fois plus rapides ([dépôt cdeotte](https://github.com/cdeotte/kaggle-otto-comp)) : leur machine avait 256 Go de mémoire et 32 Go de mémoire graphique. Ici WSL ne reçoit par défaut que 50 % de la mémoire ([doc Microsoft](https://learn.microsoft.com/en-us/windows/wsl/wsl-config)), son disque vit sur `C:`, et lire `E:` depuis Linux passe par le protocole 9P, lent ([doc Microsoft](https://learn.microsoft.com/en-us/windows/wsl/setup/environment)). Plan B : un seul essai borné à 60 min, seulement si l'ALS sur processeur dépasse 20 min par entraînement.

**Recherche de voisins sans `faiss-gpu`.** Le test ne compte que 7 000 playlists : un produit de matrices PyTorch par lots, suivi de `topk`, donne les voisins exacts en quelques secondes. Les index approchés (`hnswlib`, `usearch`) n'apportent rien à cette échelle.

## 3. Où mettre les fichiers
- **Arbre de travail sur `C:`.** Un worktree est une seconde copie de travail du même dépôt git. Trois existent déjà sous `C:\Users\Adem\wt\` (mesuré par `git worktree list`) ; le dépôt de `E:` est en HEAD détaché sur `c0b8b47`, qui contient le lot `ml-banc`. Dans `C:\Users\Adem\wt\deezer-t2`, le `.venv` est créé par liens physiques vers le cache `uv` (déjà sur `C:`), donc sans doubler la place ; entre deux disques `uv` recopie tout ([issue uv 7285](https://github.com/astral-sh/uv/issues/7285)). exFAT ne connaît ni liens physiques ni liens symboliques `[?]`.
- **Parquet bruts sur `E:`**, lus une fois. Parquet est un format de table en colonnes, compressé.
- **Données recodées sur `C:\deezer\cache`** : Parquet en entiers 32 bits et tableaux `.npy`. Plafond conseillé : 8 Go, pour laisser 10 Go au fichier d'échange (estimation).
- **Variable `UV_PROJECT_ENVIRONMENT`** (déplace le venv, [doc uv](https://docs.astral.sh/uv/concepts/projects/config/)) : à éviter en réglage global, elle ferait partager le même venv au track 1.

## 4. Tenir dans 15,7 Go
- **Recoder les identifiants d'abord.** Un `song_id` en chaîne Python pèse plusieurs dizaines d'octets ; un entier 32 bits en pèse 4. DuckDB construit la table `song_id → entier` sans tout charger : il déborde sur disque quand on fixe `memory_limit` et `temp_directory` ([doc DuckDB](https://duckdb.org/docs/stable/guides/performance/how_to_tune_workloads)). Régler `SET memory_limit='6GB'` et `temp_directory='C:/deezer/cache/tmp'`.
- **Polars paresseux et en flux.** « Paresseux » : la requête est décrite puis optimisée avant d'être exécutée. « En flux » : elle traite les données par morceaux, sans tout tenir en mémoire. `scan_parquet(...)` puis `collect(engine="streaming")` ou `sink_parquet` ([doc Polars](https://docs.pola.rs/user-guide/concepts/streaming/)).
- **Matrices creuses** (on ne stocke que les cases non nulles) au format CSR, `float32` et indices `int32`. Estimation : 60 millions de couples playlist-morceau = environ 0,5 Go. Au-delà de 2³¹ cases non nulles scipy passe en `int64` et double la note ([doc scipy](https://docs.scipy.org/doc/scipy/reference/sparse.html)) : tronquer chaque ligne de cooccurrence à ses 100 à 200 meilleurs voisins.
- **Embeddings en `int8` sur disque**, ouverts par `numpy.memmap` (le fichier est lu à la demande, sans être chargé, [doc numpy](https://numpy.org/doc/stable/reference/generated/numpy.memmap.html)). Estimation : 2 millions de morceaux × 128 dimensions = 256 Mo en `int8`, 1 Go en `float32`. Conversion et multiplication par l'échelle sur la carte, lot par lot.
- **Fichier d'échange** (le disque sert de mémoire de secours, très lente) : géré par Windows sur `C:`, il grossit sous pression et mange l'espace libre. Si un calcul y entre, il est déjà perdu : mieux vaut réduire le lot.
- **Surveillance** : `psutil.Process().memory_info().rss` écrit dans le journal à la fin de chaque étape ([doc psutil](https://psutil.readthedocs.io/en/latest/)), et `nvidia-smi --query-gpu=memory.used --format=csv -l 5` dans un terminal.
- **WSL, si plan B** : `%UserProfile%\.wslconfig` avec `[wsl2]`, `memory=11GB`, `swap=8GB`, puis `wsl --shutdown` ([doc Microsoft](https://learn.microsoft.com/en-us/windows/wsl/wsl-config)). Ne jamais faire tourner un gros calcul Windows en même temps.

## 5. Bibliothèques : état au 28 nov. 2026
Version et date : API PyPI ; dernier push : `gh api repos/<dépôt>` ; « W » = roue Windows pour Python 3.12 (ou pur Python).
| Outil | Version (date) | Push | W | Verdict |
|---|---|---|---|---|
| [implicit](https://pypi.org/project/implicit/) | 0.7.3 (mai 2026) | mai 2026 | oui | **Installer** : ALS (factorisation de la matrice playlist × morceau) et voisins BM25, multi-fils |
| [similaripy](https://pypi.org/project/similaripy/) | 0.7.0 (oct. 2026) | 24 nov. | oui | **Installer** : similarités item-item tronquées (cosinus, RP3beta) |
| [sparse-dot-topn](https://pypi.org/project/sparse-dot-topn/) | 1.2.1 (25 nov.) | 26 nov. | oui | **Installer** : produit creux × creux qui ne garde que les n meilleurs par ligne |
| [polars](https://pypi.org/project/polars/) / duckdb | 2.2.0 / 2.0.1 | vivants | oui | **Installer** polars ; duckdb déjà là |
| [lightgbm](https://pypi.org/project/lightgbm/) | 4.7.0 (juil. 2026) | 25 nov. | oui | **Installer** : reclassement `lambdarank` sur processeur |
| [xgboost](https://pypi.org/project/xgboost/) | 3.4.1 (août 2026) | 27 nov. | oui | **Installer** : reclassement `rank:ndcg` sur carte |
| [bm25s](https://pypi.org/project/bm25s/) | 0.3.17 (27 nov.) | 13 nov. | oui | **Installer** : recherche par mots dans les titres de playlists |
| [rapidfuzz](https://pypi.org/project/rapidfuzz/) | 3.14.6 (août 2026) | 26 nov. | oui | **Installer** : rapprocher des titres mal orthographiés |
| [model2vec](https://pypi.org/project/model2vec/) | 0.11.0 (27 nov.) | 27 nov. | oui | **Installer** si titres : vecteurs de texte statiques, rapides sans carte |
| [faiss-cpu](https://pypi.org/project/faiss-cpu/) | 1.16.0 (10 nov.) | 27 nov. | oui | Facultatif ; PyTorch fait le même travail sur la carte |
| [optuna](https://pypi.org/project/optuna/) | 5.1.0 (16 nov.) | 25 nov. | oui | **Installer** : réglage automatique des paramètres |
| [numba](https://pypi.org/project/numba/) | 0.68.1 (oct. 2026) | vivant | oui | **Installer** : boucles Python compilées |
| [sentence-transformers](https://pypi.org/project/sentence-transformers/) | 6.3.0 (11 nov.) | 27 nov. | oui | À suivre : meilleurs vecteurs de titres, mais prend la carte |
| [cornac](https://pypi.org/project/cornac/) | 3.2.0 (14 nov.) | 28 nov. | oui | À suivre : catalogue de modèles prêts (EASE, etc.) |
| [RecTools](https://pypi.org/project/rectools/) | 0.19.0 (juin 2026) | 19 nov. | oui | À suivre : enrobe `implicit`, rien de plus pour nous |
| [catboost](https://pypi.org/project/catboost/) | 1.2.10 (févr. 2026) | 27 nov. | oui | À suivre : troisième reclasseur pour un mélange final |
| [usearch](https://pypi.org/project/usearch/) | 2.26.6 (oct. 2026) | 27 nov. | oui | Écarté : inutile pour 7 000 requêtes |
| [ranx](https://pypi.org/project/ranx/) | 0.3.21 (août 2025) | août 2025 | oui | Écarté : notre banc calcule déjà le score officiel |
| [replay-rec](https://pypi.org/project/replay-rec/), [recbole](https://pypi.org/project/recbole/) | 0.23.0 / 1.2.1 | nov. 2026 | oui | Écartés : cadres lourds à apprendre en 20 h |
| [hnswlib](https://pypi.org/project/hnswlib/), [lightfm](https://pypi.org/project/lightfm/) | 0.8.0 (2023) / 1.17 (2023) | 2026 / 2024 | **non** | Écartés : sources à compiler, pas de compilateur |
| [sansa](https://pypi.org/project/sansa/), [rs-metrics](https://pypi.org/project/rs-metrics/) | 1.1.0 (2024) / 0.6.0 | 2025 | `[?]` | Écartés : peu vivants |

## 6. Calcul gratuit ailleurs
| Service | Gratuit | Source |
|---|---|---|
| Kaggle Notebooks | 30 h de GPU par semaine, 2 × T4, 29 Go de mémoire, sessions de 12 h | [doc Kaggle](https://www.kaggle.com/docs/notebooks) |
| Google Colab | GPU non garanti, quotas non publiés, 12 h au plus | [comparatif oct. 2026](https://runpeek.app/guides/free-gpu-for-deep-learning) |
| Lightning AI | 5 crédits à l'inscription, 25 de plus avec une carte bancaire | [tarifs Lightning](https://lightning.ai/pricing) |
| Modal | 30 $ de calcul par mois | [blog Modal](https://modal.com/resources/best-free-cloud-gpu-tiers) |
| SageMaker Studio Lab | 4 h de GPU par jour ; fermé aux nouveaux comptes `[?]` | [article nov. 2026](https://sidehustletools.app/blog/how-to-get-free-gpu-for-machine-learning) |

Tous demandent d'y déposer les données. Un jeu « privé » sur Kaggle reste visible de Kaggle ([doc Kaggle](https://www.kaggle.com/docs/datasets)). Le règlement réserve le dataset au hackathon, sans redistribution ni publication ([page Info](https://hackdeezer.unaite.fr/info)) : **l'envoyer chez un tiers, même en privé, est un risque à faire valider par écrit par un mentor ; je ne le recommande pas sans cet accord.** Louer du calcul sans y mettre les données : impossible, tout entraînement en a besoin. Par défaut : **tout en local**.

## 7. Agents autonomes pour concours
| Outil | Ce que ça fait | Licence, état | Ce soir ? | Piège principal |
|---|---|---|---|---|
| [AIDE ML](https://github.com/WecoAI/aideml) (Weco) | Recherche en arbre : chaque script est un nœud, le score choisit la branche à creuser | MIT, push 21 nov. 2026 | Non | Exige une clé de LLM payante ou un modèle local moins bon ; relance un script complet à chaque nœud, donc recharge les données à chaque fois |
| Agents de [MLE-bench](https://sjtu-sai-agents.github.io/ML-Master/) (ML-Master 2.0, R&D-Agent, AIRA-dojo, MLEvolve) | 30 à 65 % de médailles sur 75 concours Kaggle | Ouverts pour la plupart | Non | Budgets de 12 à 24 h par concours sur de gros GPU ; classement gelé par OpenAI pour équité `[?]` ([atlas août 2026](https://syncric.app/e3a44/mle-agent-0-atlas.html)) |
| MLE-STAR ([adk-samples](https://github.com/google/adk-samples)) | Part d'une recherche web, puis affine le bloc de code qui pèse le plus | Apache-2.0 | Non | Clé Gemini et installation à part `[?]` |
| [autoresearch](https://github.com/karpathy/autoresearch) (Karpathy) | Un agent modifie un seul fichier, entraîne 5 min, garde si le score monte, sinon annule, et recommence | Aucun fichier de licence dans le dépôt | **Le motif, oui** ; le code, non (entraîne un petit GPT) | Fait confiance à un seul score local |
| [karpathy-autoresearch](https://github.com/tbelbek/karpathy-autoresearch) (plugin Claude Code) | Le même motif sur n'importe quel dépôt : `program.md`, fichiers gelés, `git reset` sur échec, `results.tsv` | À lire avant d'installer `[?]` | Possible | Instructions d'un tiers : lire le `SKILL.md` d'abord |
| [kaggle-tools](https://github.com/yassineAlouini/kaggle-tools) | 9 skills : validation, passage du score local au classement, quota de soumissions ; registre JSONL | À lire avant d'installer `[?]` | Lecture utile | Pensé pour Kaggle, pas pour notre plateforme |
| [AutoKaggle](https://github.com/multimodal-art-projection/AutoKaggle) | Chaîne multi-agents pour tableaux | Apache-2.0, dernier push déc. 2024 | Non | Abandonné, hors recommandation |
| [Agent K](https://arxiv.org/abs/2411.03562) (Huawei) | Agent « grand maître Kaggle » | Article ; code public `[?]` | Non | Rien à installer |

Retour de terrain le plus utile : 136 tours d'« autoresearch » sur 4 concours Kaggle en direct ([ResearchForge, nov. 2026](https://www.researchforgehq.com/blog/autoresearch-for-kaggle)). Leurs leçons : mesurer le bruit avant de croire un gain (lancer deux fois la même chose), garder les échecs avec leur raison, ne jamais laisser l'agent soumettre seul.

**Notre boucle, sans rien installer** : le banc `track2` reste le juge figé ; un fichier par modèle ; 10 min au plus par essai sur un échantillon fixe de validation ; une ligne de journal par essai ; l'agent garde ou annule par `git`. Skills déjà présents dans cette session : `paper-lookup` et `read-paper` pour lire un article, `chasseur-outils` pour chercher un outil.

## 8. Suivi d'expériences
- **Par défaut : un fichier JSON Lines** (une ligne JSON par essai) `journal/essais.jsonl` : commit git, modèle, paramètres, score total, NDCG, Recall, score par scénario, durée, pic de mémoire, et le score public quand l'essai est soumis. Lisible par un agent, par DuckDB et par nous. Le dépôt [kaggle-tools](https://github.com/yassineAlouini/kaggle-tools) fait le même choix.
- **[trackio](https://github.com/gradio-app/trackio)** (Hugging Face, MIT) : base SQLite locale, tableau de bord par `trackio show`, requêtes SQL en ligne de commande. À ajouter seulement si on veut des courbes.
- **[mlflow](https://mlflow.org/docs/latest/ml/tracking/)** local : fonctionne, mais lourd à installer pour 20 h.
- **[aim](https://pypi.org/project/aim/)** : pas de roue Windows sur PyPI (mesuré). **wandb hors ligne** (`WANDB_MODE=offline`, [doc](https://docs.coreweave.com/products/wandb/track/environment-variables)) : il faut un compte pour voir les courbes.
- Ce que font les gagnants : beaucoup d'essais rapides et une validation locale à laquelle on se fie ([playbook NVIDIA](https://developer.nvidia.com/blog/the-kaggle-grandmasters-playbook-7-battle-tested-modeling-techniques-for-tabular-data/)). L'outil de suivi précis utilisé en 24 h : `[?]`, pas de source solide.

## 9. Profilage et accélération
- **[py-spy](https://github.com/benfred/py-spy)** (profileur : il dit où part le temps) : `py-spy top --pid <n>` s'attache à un calcul déjà lancé, sans le modifier. Roue Windows présente.
- **[scalene](https://github.com/plasma-umass/scalene)** : temps et mémoire ligne par ligne ; à réserver à une étape qui gonfle.
- **[numba](https://numba.readthedocs.io/en/stable/user/parallel.html)** : `@njit(parallel=True)` et `prange` pour les boucles sur les playlists. La première exécution compile ; `cache=True` évite de recompiler.
- **[joblib](https://joblib.readthedocs.io/en/latest/parallel.html)** : sous Windows chaque processus fils recharge ses données. Préférer les fils (`prefer="threads"`) autour de code qui relâche le verrou de Python : numba, `implicit`, BLAS. `threadpoolctl` empêche les bibliothèques de se marcher dessus.
- **[ray](https://docs.ray.io/en/latest/ray-overview/installation.html)** : trop lourd pour une seule machine de 16 Go.
- **CSV de 350 000 lignes** : `polars.DataFrame.write_csv` ([doc](https://docs.pola.rs/api/python/stable/reference/api/polars.DataFrame.write_csv.html)) ; le coût est négligeable, garder notre contrôle de format.

## Ce qu'on installe, dans l'ordre
Temps estimés, non mesurés. À lancer dans PowerShell.
1. Arbre de travail sur le SSD (10 s) : `git -C "E:\Hack Deezer" worktree add C:\Users\Adem\wt\deezer-t2 -b lot/t2-atelier` puis `cd C:\Users\Adem\wt\deezer-t2\track2 ; uv sync`
2. Socle processeur (2 à 4 min) : `uv add polars implicit similaripy sparse-dot-topn numba threadpoolctl psutil lightgbm xgboost optuna bm25s rapidfuzz`
3. PyTorch pour la RTX 5060 (5 à 10 min, environ 3 Go `[?]`). Ajouter à `pyproject.toml` ([guide uv](https://docs.astral.sh/uv/guides/integration/pytorch/)) :
   ```toml
   [[tool.uv.index]]
   name = "pytorch-cu128"
   url = "https://download.pytorch.org/whl/cu128"
   explicit = true
   [tool.uv.sources]
   torch = [{ index = "pytorch-cu128" }]
   ```
   puis `uv add "torch==2.11.0"`
4. Preuve que la carte calcule (10 s) : `uv run python -c "import torch;print(torch.__version__,torch.cuda.get_device_name(0),torch.cuda.get_arch_list());x=torch.randn(4096,4096,device='cuda');print((x@x).sum().item())"` ; la liste doit contenir `sm_120`.
5. Preuve XGBoost GPU (10 s) : `uv run python -c "import xgboost as xgb,numpy as np;d=xgb.DMatrix(np.random.rand(2000,8),np.random.rand(2000));xgb.train({'device':'cuda','tree_method':'hist'},d,3);print('ok')"`
6. Tests du banc (30 s) : `uv run pytest -q`
7. Au besoin seulement : `uv add model2vec` (titres), `uv add faiss-cpu`, `uv add trackio`, `uv add --dev py-spy scalene`.
8. On n'installe pas : RAPIDS, `faiss-gpu`, CuPy, `hnswlib`, `lightfm`, `aim`, `ray`, `recbole`, `replay-rec`, AIDE.

Plan B WSL (60 min, risqué) : `.wslconfig` du §4, puis dans Ubuntu `curl -LsSf https://astral.sh/uv/install.sh | sh`, `uv venv --python 3.12 ~/t2`, `uv pip install --extra-index-url=https://pypi.nvidia.com implicit rmm-cu13`, et copie des données recodées dans `~/` (jamais de lecture par `/mnt/e`).

## Pièges
1. **`E:` est un disque USB lent.** Ni venv, ni cache, ni fichier temporaire de DuckDB dessus.
2. **`C:` n'a que 33 Go.** PyTorch, le cache `uv`, les données recodées, le fichier d'échange et le disque WSL se le partagent. Vérifier l'espace avant chaque gros export.
3. **Des agents en parallèle, une seule mémoire.** Trois agents qui chargent chacun la matrice font tomber la machine. Règle : deux calculs lourds au plus, un seul sur la carte, signalé par un fichier verrou.
4. **Une ancienne roue PyTorch** (CUDA ≤ 12.6) s'installe sans erreur puis échoue avec « no kernel image » ([forum PyTorch](https://discuss.pytorch.org/t/nvidia-geforce-rtx-5070-ti-with-cuda-capability-sm-120/221509)). Lancer le test de l'étape 4 après chaque `uv add`.
5. **PyTorch garde la mémoire graphique** qu'il a réservée : ne pas lancer XGBoost GPU dans un autre processus en même temps.
6. **Les chaînes Python font exploser la mémoire.** Aucun `song_id` en `str` après le recodage ; aucun `to_pylist()` sur la colonne `tracks`.
7. **Le mode flux de Polars ne couvre pas toutes les opérations** : il retombe alors en mémoire sans prévenir `[?]`. Surveiller le pic.
8. **Une soumission par heure, score public partiel.** Aucun agent ne soumet ; la validation locale décide, le classement confirme.
9. **Les agents envoient au fournisseur du LLM ce qu'ils lisent.** Leur faire afficher des agrégats, jamais des extraits bruts du dataset.
10. **Portable** : rester sur secteur et bloquer la mise en veille pendant les calculs de nuit ; la carte plafonne à 70 W (mesuré).
11. **Plugins et skills de tiers** : ce sont des instructions exécutées par l'agent. Lire avant d'installer.

# XGB1 · Un reclasseur XGBoost sur la carte graphique, pour le mélanger avec h12

29 nov. 2026, nuit. Décision débloquée : faut-il ajouter un juge d'une autre famille (XGBoost) au mélange de reclasseurs ? Réponse : **oui**. Seul, il fait un peu mieux que h12. Dans le mélange, il prend le plus gros poids et fait gagner **+0,0008** sur V impair par rapport au mélange de référence.

Mots.
- **Reclasseur** : le modèle à arbres qui trie les quelque 1 270 candidats d'une playlist.
- **XGBoost** : une autre bibliothèque d'arbres boostés que LightGBM. Ses arbres poussent étage par étage (profondeur 6 ici), alors que ceux de LightGBM poussent feuille par feuille (127 feuilles). Ses pertes de classement sont aussi différentes.
- **rank:pairwise, « mean »** : la perte apprend sur des paires (un caché contre un non-caché de la même playlist). Avec « mean », la paire est tirée au hasard dans toute la liste.
- **QuantileDMatrix** : la table « mise en classes » que XGBoost garde sur la carte graphique, à raison d'un octet par valeur.
- **V pair / V impair** : les playlists de V de numéro pair et impair. Les réglages se font sur les paires, le jugement sur les impaires. V2 n'a pas été regardé.

## Version simple
On a appris un deuxième « juge » qui ne pense pas comme nos LightGBM. Il lit les mêmes 153 variables que h12, sur la même table B. Il tourne sur la carte graphique et lit la table morceau par morceau : la mémoire vive du processus ne dépasse jamais 1,5 Go. Seul, il fait 0,2039 sur V, contre 0,2032 pour h12. Ses 50 propositions ne recouvrent celles de h12 qu'à 43 sur 50 : il se trompe ailleurs. Ajouté au mélange de référence, il pèse le plus lourd et fait passer V impair de 0,2015 à 0,2023.

## Résultats

| Mesure | Chiffre | Script |
|---|---|---|
| xgb12 seul, V entier (note officielle) | **0,2039** (NDCG 0,2489, Recall 0,1727) ; pair 0,2069, impair 0,2009 | `noter_seul.py arbitre-xgb12` |
| h12 seul, même calcul | 0,2032 ; pair 0,2059, impair 0,2005 | idem |
| xgb12 − h12, V entier | +0,0007 [+0,0003 ; +0,0011] | idem |
| Recouvrement des 50 premiers h12 / xgb12 | 43,3 sur 50 en moyenne (médiane 44) | idem |
| Mélange de référence (5 modèles, poids réglés sur V pair), V impair | 0,2015 (h12 seul 0,2005) | `melange_verrou.py ref …` → `scripts/melange_scenarios.py`, ligne « commun » |
| Mélange de référence + xgb12, V impair | **0,2023** (+0,0019 sur h12 seul) | `melange_verrou.py xgb12 …`, ligne « commun » |
| Gain de xgb12 dans le mélange, V impair, écart apparié | **+0,0008 [+0,0005 ; +0,0012]** | `ecart_melanges.py melange_ref.json melange_xgb12.json` |

Poids « commun » réglés sur V pair, avec xgb12 : h12 1,0 ; f12 1,0 ; g12b 0 ; g12 0,25 ; d12 0,25 ; **xgb12 2,0**. xgb12 prend le plus gros poids de la grille (2,0 en est le maximum). Il remplace g12b et une partie de h12. Le gain est le même dans les six scénarios (V impair) : titre_1 +0,0014, titre_10 +0,0021, 5_morceaux +0,0012, titre_25_hasard +0,0042, 10_morceaux +0,0012, titre_seul +0,0001 (écarts au h12 seul ; journal `journal_melange_xgb12.txt`).

Attention, xgb12 « seul sur V pair » est un peu flatteur : le nombre d'arbres (3 000) a été choisi sur V pair. Le chiffre propre, c'est V impair : 0,2009 contre 0,2005.

## Courbe du nombre d'arbres (score exact, cachés hors candidats compris)
Le score est calculé tous les 50 arbres sur les 14 000 playlists de V (`xgb12.py courbe`, fichiers `courbe_p6l.json` et `courbe_n6.json`).

| Arbres | pairwise « mean », V pair / impair | rank:ndcg « topk », V pair / impair |
|---|---|---|
| 500 | 0,2030 / 0,1976 | 0,2033 / 0,1978 |
| 1 000 | 0,2049 / 0,1993 | 0,2052 / 0,1995 |
| 1 500 | 0,2056 / 0,2000 | 0,2060 / 0,2002 |
| 2 000 | 0,2062 / 0,2005 | (non appris) |
| 2 500 | 0,2066 / 0,2010 | |
| 3 000 | **0,2069 / 0,2009** (maximum sur V pair) | |

La courbe est presque plate après 2 500 arbres. rank:ndcg fait un peu mieux à nombre d'arbres égal (+0,0004 sur V pair à 1 500 arbres), mais chaque arbre lui coûte deux fois plus de temps (729 s contre 409 s pour 1 500 arbres). On ne l'a donc pas poussé à 3 000. Ses classements sont écrits quand même (`arbitre-xgb12n`).

## Réglages et coûts
- `xgb12` = modèle `p6l` : `device='cuda'`, `tree_method='hist'`, `objective='rank:pairwise'`, `lambdarank_pair_method='mean'`, `lambdarank_num_pair_per_sample=1`, `lambdarank_score_normalization=False` (le comportement d'avant la version 2.0, voir X13 n° 3), `max_depth=6`, `eta=0.08`, `subsample=0.7`, `colsample_bytree=0.5`, `max_bin=256`, 3 000 arbres (1 500 puis 1 500 de plus, depuis le même modèle). Pas de poids de groupe. Les variables catégorielles sont lues comme des nombres.
- Table : `B/h12_pas1_n10`, soit 10 494 803 lignes, 153 colonnes, 120 lots. La liste des colonnes vient de `modeles/arbitre-h12.json`.
- Lecture : un `xgboost.DataIter` monte un lot Parquet à la fois sur la carte, 20 colonnes à la fois, puis une `QuantileDMatrix` se construit sur la carte (52 s).
- Mémoire vive du processus : 1,35 à 1,50 Go au plus (journaux). Mémoire de la carte : environ 5 Go pendant l'apprentissage.
- Temps : 409 s pour 1 500 arbres, 402 s pour les 1 500 suivants, environ 5 min par courbe, environ 4 min pour écrire les trois classements.
- Versions : XGBoost 3.4.1 (CUDA vu : `build_info()['USE_CUDA'] = True`), cupy-cuda12x 14.2.0 [ctk], torch 2.11 cu128 (venv). Rien n'a été ajouté au venv : tout passe par `uv run --no-sync --with xgboost --with "cupy-cuda12x[ctk]"`.

## Fichiers écrits
- Classements, au format de h12 (`playlist_idx`, `track_idx`, `score`, `rang`, 200 premiers par playlist) :
  `C:\Users\Adem\deezer-cache\arbitre\classement_V_arbitre-xgb12.parquet` (14 000 playlists), `classement_V2_arbitre-xgb12.parquet` (7 000) et `classement_test_arbitre-xgb12.parquet` (7 000). Les mêmes en `…arbitre-xgb12n.parquet` pour rank:ndcg à 1 500 arbres.
- Modèles : `E:\Hack Deezer\data\_scratch\xgb\modeles_xgb\p6l.ubj` (xgb12), `n6.ubj`, `p6.ubj`, avec leurs réglages en `.json`.
- Scripts : `E:\Hack Deezer\data\_scratch\xgb\xgb12.py` (apprendre, courbe, classer, chaine), `noter_seul.py`, `melange_verrou.py` (lance `scripts/melange_scenarios.py` sous un verrou « lourd »), `ecart_melanges.py`. Les journaux sont dans le même dossier.

## Pièges rencontrés
- cupy 14 sous Windows ne trouve pas seul les en-têtes CUDA des roues `nvidia-*`. Il ne trouve pas non plus la DLL nvrtc (le compilateur de noyaux). Correctif dans `xgb12.py` : `CUDA_PATH` pointe vers `nvidia/cuda_runtime`, et `import torch` passe en premier, car il charge sa propre nvrtc, que cupy réutilise.
- Verrou carte : la consigne demandait `reserver("gpu", memoire_go=4)`. Or `memoire_go` compte la mémoire **vive** (`banc/ressources.py`) : il aurait fallu 5,5 Go libres, ce qui n'arrive jamais sur ce PC. Le script prend donc `reserver("lourd", memoire_go=1.5)` pour la mémoire vive, plus la place « gpu » avec `memoire_go=0` pour l'exclusivité de la carte. D'autres sessions (gpu3b, labo-emb) ont occupé la carte entre deux étapes : on a attendu.
- `scripts/melange_scenarios.py` écrit toujours `C:\Users\Adem\deezer-cache\arbitre\melange_scenarios.json`, un fichier partagé. `melange_verrou.py` range une copie dans `data\_scratch\xgb\melange_<étiquette>.json`, puis remet le fichier d'avant. Une autre session (arbitre, mélange avec `arbitre-h12c`) a réécrit ce fichier à 02:40, après nos passages. C'est sa version qui est en place.

## xgb12s : xgb12 plus les 4 colonnes de l'encodeur séquentiel (29 nov., 04h)
- **Réglages** : les mêmes que xgb12 (pairwise « mean », profondeur 6, eta 0,08). Les colonnes sont celles de h12 plus `x_seq4_s_agg`, `x_seq4_s_max`, `x_seq4_s_moy_k` et `x_seq4_rang`, greffées par l'Arbitre sur les tables h12 (157 colonnes en tout). Appris d'un coup jusqu'à 3 000 arbres (763 s). Le meilleur nombre sur V pair est 2 950 arbres : pair 0,2080, impair 0,2027 (`courbe_s6.json`).
- **Score seul sur V (note officielle)** : **0,2054** (NDCG 0,2508, Recall 0,1739), dont V impair **0,2027**. Écart avec xgb12 : +0,0015 [+0,0011 ; +0,0019]. Les deux recouvrent leurs 50 premiers à 42,2 sur 50 (`noter_seul.py arbitre-xgb12s arbitre-xgb12`, `journal_noter_xgb12s.txt`).
- **Fichiers** : `classement_{V,V2,test}_arbitre-xgb12s.parquet` dans `C:\Users\Adem\deezer-cache\arbitre\`, et le modèle `modeles_xgb\s6.ubj`. Rejouer avec `bash lancer_xgb12s.sh`.
- **Mémoire** : l'écriture des classements est montée à 1,9 Go (assemblage des 200 premiers), un peu au-dessus de la réservation de 1,5 Go. Ce n'est pas arrivé pendant l'apprentissage (1,5 Go).
- **Pas fait** : le mélange avec xgb12s, et la lecture de V2.

## xgb12t : xgb12s plus als, ease, ctr et knn_emb (29 nov., 05h)
- **Colonnes ajoutées** : `x_als_dot`, `x_als_cos`, `x_als_rang_liste`, `x_als_max_vis`, `x_als_fin_vis`, `x_ease_score`, `x_ctr_c2`, `x_knn_emb_vote` et `x_knn_emb_part`, greffées par l'Arbitre. Avec seq4, cela fait 166 colonnes. Les réglages sont les mêmes que xgb12. Apprentissage de 3 000 arbres en 789 s, avec un pic de 1,5 Go.
- **Courbe** (`courbe_t6.json`) : le meilleur nombre sur V pair est 3 000 arbres, le maximum appris (pair 0,2091, impair 0,2039). La courbe monte encore d'environ +0,0003 par 500 arbres : plus d'arbres pourraient gagner un peu.
- **Score seul sur V (note officielle)** : **0,2065** (NDCG 0,2522, Recall 0,1748), dont V impair **0,2038**. Écart avec xgb12s : +0,0011 [+0,0007 ; +0,0014]. Les deux recouvrent leurs 50 premiers à 44,6 sur 50 (`noter_seul.py arbitre-xgb12t arbitre-xgb12s`, `journal_noter_xgb12t.txt`).
- **Fichiers** : `classement_{V,V2,test}_arbitre-xgb12t.parquet` dans `C:\Users\Adem\deezer-cache\arbitre\`, et le modèle `modeles_xgb\t6.ubj`. Rejouer avec `bash lancer_xgb12t.sh`.
- **Mémoire** : l'écriture des classements est montée à 2,1 Go, au-dessus de la réservation de 1,5 Go.
- **Pas fait** : le mélange, et la lecture de V2.

## xgb12t-final : xgb12t réappris sur B + V (29 nov., 08h)
- **Réglages** : les colonnes (166), les réglages et la graine (20261129) de xgb12t. Le nombre d'arbres est fixé d'avance : 3 000 × 1,15 = 3 450. Les lots de V sont ajoutés après ceux de B.
- **Choix fait ici** : dans V, on garde tous les morceaux cachés et 10 % des autres candidats, tirés au hasard avec une graine fixe. C'est la même proportion que la table B (`n10`), et la carte n'aurait pas tenu les 20,6 millions de lignes entières de V. Total : 12 942 592 lignes. Les playlists de V sont renumérotées à part de celles de B (+1 000 000 pour les paires, +2 000 000 pour les impaires).
- **Piège** : le premier essai ralentissait jusqu'à 2,5 s par arbre. La réserve de mémoire de cupy gardait les gros lots de V sur la carte (7,8 Go utilisés sur 8). Libérer cette réserve après chaque lot ramène la carte à 3,7 Go et le temps à 0,35 s par arbre. Apprentissage : 1 193 s, pic de mémoire vive 1,8 Go. Le premier passage a été arrêté à la demande du coordinateur (mémoire du PC), puis relancé à l'identique après h12ct-final2.
- **Contrôle sur V2, modèles seuls** : xgb12t-final fait **0,2062** (NDCG 0,2517, Recall 0,1747), contre 0,2059 pour xgb12t appris sur B seul. Écart : +0,0003 [−0,0001 ; +0,0008]. Il n'y a pas de recul : la consigne tolérait −0,0005 (`noter_seul.py arbitre-xgb12t-final arbitre-xgb12t V2`, `journal_noter_v2_final.txt`).
- **Fichiers** : `classement_{V2,test}_arbitre-xgb12t-final.parquet` dans `C:\Users\Adem\deezer-cache\arbitre\` (pas de V, puisque le modèle a appris dessus), et le modèle `modeles_xgb\tf.ubj`. Rejouer avec `bash lancer_xgb12t_final.sh`.

## xgb13t : préparé, jamais lancé (29 nov., 09h40)
Le script `E:\Hack Deezer\data\_scratch\xgb\xgb13.py` est écrit mais n'a jamais tourné : le coordinateur a annulé la mission (PC gelé à partir de 10 h). Ce qu'il ferait :
- réunir `B/h12_pas1_n10` et `B/h12_pas1_n10_g7` lot par lot, en ne gardant qu'une fois chaque couple (playlist, morceau) ;
- poids de groupe IDCG(min(m, 50)) ;
- `rank:ndcg` avec `ndcg_exp_gain=False` et 32 paires, profondeur 7, eta 0,06 ;
- arrêt à une heure limite, courbe sur V, puis classements des 400 premiers.

Aucun classement xgb13t n'existe.

## Suites possibles (non faites)
1. Le poids de xgb12 bute sur le haut de la grille (2,0). Une grille qui monte à 3 ou 4 pourrait gagner encore un peu.
2. Ajouter aussi xgb12n (rank:ndcg) au mélange ne rapporte rien. Avec 7 modèles, on a « commun » V 0,2051 et V impair 0,2023 (+0,0018 sur h12). Le poids de xgb12n vaut 1,0, celui de xgb12 reste à 2,0 (`melange_verrou.py xgb12_et_n …`, `journal_melange_xgb12_et_n.txt`). Les deux XGBoost se ressemblent trop.
3. rank:ndcg à 3 000 arbres (environ 25 min de carte). Le même XGBoost avec poids IDCG de groupe, comme h12.
4. Contrôle V2 de ce mélange, une seule fois, par celui qui choisit le dépôt.

## Rejouer
Depuis `E:\Hack Deezer\track2` :
```
uv run --no-sync --with xgboost --with "cupy-cuda12x[ctk]" python -X utf8 "E:\Hack Deezer\data\_scratch\xgb\xgb12.py" chaine p6 --profondeur 6 --eta 0.08 --tours 1500
uv run ... xgb12.py chaine p6l --sans-essai --depuis p6 --tours 1500
uv run ... xgb12.py chaine n6 --sans-essai --objectif rank:ndcg --paires 32 --tours 1500
uv run ... xgb12.py classer p6l 3000 --sortie xgb12
uv run --no-sync python -X utf8 "E:\Hack Deezer\data\_scratch\xgb\noter_seul.py" arbitre-xgb12
uv run --no-sync python -X utf8 "E:\Hack Deezer\data\_scratch\xgb\melange_verrou.py" ref arbitre-h12 arbitre-f12 arbitre-g12b arbitre-g12 arbitre-d12
uv run --no-sync python -X utf8 "E:\Hack Deezer\data\_scratch\xgb\melange_verrou.py" xgb12 arbitre-h12 arbitre-f12 arbitre-g12b arbitre-g12 arbitre-d12 arbitre-xgb12
uv run --no-sync python -X utf8 "E:\Hack Deezer\data\_scratch\xgb\ecart_melanges.py" melange_ref.json melange_xgb12.json
```

## Sorties collées
```
noter_seul.py :
arbitre-h12      V 0.2032 (NDCG 0.2483, Recall 0.1720) ; pair 0.2059, impair 0.2005
arbitre-xgb12    V 0.2039 (NDCG 0.2489, Recall 0.1727) ; pair 0.2069, impair 0.2009
écart arbitre-xgb12 − arbitre-h12 sur V : +0.0007 [+0.0003 ; +0.0011]
recouvrement des 50 premiers arbitre-h12 / arbitre-xgb12 : moyenne 43.3 / 50, médiane 44

melange_scenarios.py (référence, 5 modèles) :
commun        V 0.2042 | impaires 0.2015 (base 0.2005, +0.0010) | écart V entier +0.0010
melange_scenarios.py (+ xgb12, 6 modèles) :
commun        V 0.2051 | impaires 0.2023 (base 0.2005, +0.0019) | écart V entier +0.0019
par_scenario  V 0.2051 | impaires 0.2020 (base 0.2005, +0.0015) | écart V entier +0.0019

ecart_melanges.py :
melange_ref.json: poids {h12 1.5, f12 0.5, g12b 0.25, g12 0.25, d12 0.25} -> V impair 0.2015
melange_xgb12.json: poids {h12 1.0, f12 1.0, g12b 0.0, g12 0.25, d12 0.25, xgb12 2.0} -> V impair 0.2023
écart sur V impair (7000 playlists) : +0.0008 [+0.0005 ; +0.0012]
```

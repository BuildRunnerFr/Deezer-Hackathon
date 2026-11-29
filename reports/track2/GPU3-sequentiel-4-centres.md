# GPU3 · Encodeur séquentiel à 4 centres d'intérêt (appris sur A seul) : rouvert, porte passée

## Réouverture : apprentissage complet (29 nov., 01:00-03:00, session gpu3b)
La fermeture de minuit jugeait `petit2`, un modèle à 97 pas. Cette section la remplace : même architecture (§ Architecture), même code, mais appris jusqu'au bout. Tout se rejoue depuis `track2` avec `.venv\Scripts\python.exe -X utf8 ..\data\_scratch\gpu3\seq4b.py <action>` (le venv est `track2\.venv`, pas `..\.venv`). `seq4b.py` enveloppe `seq4.py` sous les verrous du banc (`gpu` 2 Go et `lourd` 1,5 Go).

**Sans fuite, contrôlé avant de lancer.** La vue lue (`cache.charger_generateurs()`) contient A entier et les seuls visibles de B, V et V2. Les lignes de V, V2 et B y ont les rôles 2, 3 et 1 (vérifié : 14 000, 7 000 et 60 000 lignes, aucune en rôle 0). L'apprentissage ne tire que des lignes de rôle 0 d'au moins 20 morceaux (735 561 playlists, TOUT A utilisable), avec `--n 0`, soit aucun sous-échantillon. Les comptes, le vocabulaire (1 181 871 morceaux) et les mots des titres viennent de A seul. Aucun caché de V, V2, B ni du test n'est vu.

**Apprentissage** (`seq4b.py apprendre`, soit `seq4.py tout --nom plein --epoques 12`). 8 616 pas en 965 s (16 min, 109 ms par pas), carte au plus à 4,75 Go, mémoire vive au plus à 2,25 Go. Il a fallu attendre 821 s que les verrous se libèrent. Journal complet : `journal_plein.txt` (l'ancien, arrêté au pas 900, est renommé `journal_plein_ancien_arrete900.txt`).

| Pas | 100 | 1 000 | 2 000 | 3 000 | 4 000 | 5 000 | 6 000 | 7 000 | 8 000 | 8 616 |
|---|---|---|---|---|---|---|---|---|---|---|
| Perte (softmax échantillonnée) | 7,32 | 5,76 | 5,53 | 5,32 | 5,24 | 5,17 | 5,08 | 5,05 | 5,00 | 5,00 |

Le rang médian du premier caché parmi 12 288 tombe à 18 (64 au pas 500 ; `petit2` faisait 104). La perte baisse à chaque époque et se stabilise sur la fin, avec la décroissance du pas d'apprentissage.

**Porte (`seq4b.py porte plein`, sortie `porte_h12_plein.json`).** C'est l'AUC interne des cachés contre les non-cachés, dans les tranches de rang de h12, avec la méthode de `p1/auc_tranches.py`. Les couples sont les 200 premiers de h12 sur V (`classement_V_arbitre-h12.parquet`). Les repères `dot_deuxtours_b2` et `als_dot` sont lus dans les livraisons des Mac et notés sur les mêmes couples.

| AUC interne | `s_agg` | `s_max` | `s_moy_k` | `ecart` | `dot_deuxtours_b2` | `als_dot` | rang inverse de h12 |
|---|---|---|---|---|---|---|---|
| V impair, rangs 1-50 | **0,587** | 0,589 | 0,580 | 0,501 | 0,552 | 0,538 | 0,643 |
| V impair, rangs 51-200 | **0,562** | 0,560 | 0,556 | 0,496 | 0,523 | 0,524 | 0,605 |
| V pair, rangs 1-50 | 0,588 | 0,589 | 0,581 | 0,497 | 0,551 | 0,535 | 0,647 |
| V pair, rangs 51-200 | 0,561 | 0,560 | 0,556 | 0,499 | 0,519 | 0,517 | 0,610 |
| V impair, rangs 1-15 / 16-50 | 0,564 / 0,541 | 0,565 / 0,543 | 0,557 / 0,537 | 0,505 / 0,502 | 0,532 / 0,511 | 0,526 / 0,511 | 0,604 / 0,572 |

- **Le signal passe** : 0,587 dans les rangs 1-50 sur V impair, contre un seuil fixé à 0,55. C'est 3,5 points au-dessus de `dot_deuxtours_b2`, le meilleur score dense livré jusqu'ici. Pair et impair concordent à 0,001 près.
- `ecart` ne porte rien (0,50) : il n'est pas livré. `s_agg`, `s_max` et `s_moy_k` sont très liés, mais livrés tous les trois, à charge pour le reclasseur de trier.
- **Ancien protocole, tranches de g12b** (`mesure_plein.json`, écrit par `tout`). En tranches larges, 1-15 : 0,561 (`petit2` 0,534). En tranches de 5 rangs : 0,537 (`petit2` 0,518, porte X10 : 0,53). Les deux portes de X10 sont donc passées.
- **Seul**, `plein` fait 0,150 sur V impair (Recall@50 0,127, NDCG@50 0,184), contre 0,091 pour `petit2`. Hors union : +0,45 point dans les 300 premiers, +0,02 dans les 50 premiers. Le modèle sert de variable, pas de source.
- **Non mesuré** : le gain réel dans le reclasseur. Une AUC de 0,587 ne dit pas combien il reste une fois les autres variables présentes. La greffe dans h12 tranchera.

**Fichiers livrés** (`seq4b.py produire plein V test V2 B`, 3 min 17 s au total). Ils sont dans `C:\Users\Adem\deezer-cache\tmp-echanges\` : `pc-labo-<jeu>-seq4.parquet` pour V, V2, B et test, plus un `.json` qui décrit chaque jeu.
- **Colonnes** : `playlist_idx`, `track_idx`, `seq4_s_agg`, `seq4_s_max`, `seq4_s_moy_k`, `seq4_rang`. `seq4_rang` est le rang de `s_agg` dans la playlist, calculé sur la liste entière de l'union (une variable de liste juste sur B, comme `dot_deuxtours_b2_rang`).
- **Une vue sans fuite par jeu** : le même modèle, appris sur A seul, lit les visibles et le titre de chaque jeu. Rien de B, V, V2 ni du test n'a servi à l'apprentissage, et V2 n'a servi à aucun réglage.
- **Contrôles** (script inline de la session, sortie collée ici). Les lignes égalent celles de l'union : V 20 610 987, V2 10 338 478, B 88 391 252, test 10 331 004. Zéro valeur nulle, zéro doublon sur V. Les couples h12 sont couverts à 100 %, avec un `s_agg` identique à celui de la porte (écart maximal 0,0).
- **AUC adverse V contre test**, colonne par colonne, sur 400 000 couples de chaque côté (`adverse_seq4_plein.json`) : `s_agg` 0,504, `s_max` 0,505, `s_moy_k` 0,504, `rang` 0,501. Tout est sous 0,55, donc aucun z-score n'est nécessaire.
- **Greffe** : `greffe.livraison("labo:seq4")`, puis `controler` et `ajouter` sur les tables h12. Ensuite, écart apparié sur V impair, et V2 une seule fois.

28-29 nov. 2026, minuit. Décision débloquée : produire ou non, pour le reclasseur, une source `seq4_tours` et des scores denses venus d'un modèle qui lit l'ordre des visibles, le titre et plusieurs goûts par playlist. Mots :
- **caché** : morceau à retrouver ;
- **AUC dans les tranches** : chance qu'un caché ait un score plus haut qu'un non-caché de la même playlist et de la même tranche de rangs de g12b (0,50 = rien de neuf) ;
- **union** : tous les candidats des 19 sources de V ;
- **centre d'intérêt** : un des 4 vecteurs qui résument une playlist.

## Fermeture de minuit sur `petit2` (97 pas), remplacée par la réouverture ci-dessus
Résultat sur V impair (7 000 playlists, 502 681 cachés).
Les deux essais réduits ont appris sur 100 000 playlists de A, une époque (97 pas). `petit2` est la version corrigée à la demande du coordinateur (§ Architecture). `s_agg` est son score agrégé.

| Rangs de g12b | 1-15 | 16-50 | 51-100 | 101-200 |
|---|---|---|---|---|
| `petit2`, `s_agg`, tranches larges (critère) | **0,534** | 0,514 | 0,501 | 0,508 |
| `petit2`, `s_agg`, tranches de 5 rangs (protocole E3) | 0,518 | 0,510 | 0,498 | 0,503 |
| `petit` (1re version), `s_max`, larges / de 5 | 0,516 / 0,510 | 0,500 / 0,501 | 0,496 / 0,496 | 0,501 / 0,498 |
| Repère `deuxtours_b2`, larges / de 5 (sur les couples qu'il couvre) | 0,539 / 0,514 | 0,513 / 0,494 | 0,503 / 0,493 | 0,507 / 0,494 |
| Repère : rang inverse de g12b, larges / de 5 | 0,599 / 0,540 | 0,570 / 0,515 | 0,552 / 0,503 | 0,556 / 0,503 |

- **Points hors union** (`petit2`) : l'union contient 47,4 % des cachés. Les 300 premiers de `seq4_tours` en ajoutent **+0,44 point** (+0,04 dans les 50 premiers, +0,10 dans les 100).
- **Seul**, `petit2` fait 0,091 (Recall@50 0,076, NDCG@50 0,114), contre 0,019 pour `petit`. Pour comparaison, g12b fait 0,2025.
- **Décision : GPU3 fermé, rien de produit.** La porte de sortie du coordinateur demandait plus de 0,545 dans la tranche 1-15 : `petit2` fait 0,534, sous `deuxtours_b2` (0,539). Le +1 point hors union n'est pas atteint non plus (+0,44). Aucun fichier `seq4_tours` ni `denses_*` n'a été écrit.
- **En tranches de 5 rangs, `petit2` passe devant `deuxtours_b2` dans les quatre tranches.** Mais `deuxtours_b2` n'y est noté que sur les couples qu'il couvre, et 0,51 reste loin de 0,55, l'AUC qui rapporterait environ +0,002 (barème de RC1). Le gain attendu est donc de l'ordre de +0,0003, non mesuré.
- **Les tranches larges trompent.** Le rang inverse de g12b y fait déjà 0,55 à 0,60 : il reste une pente de rang à l'intérieur d'une tranche large, et toute variable liée au rang y paraît bonne.

## Ce qui n'a pas été tranché
- **L'apprentissage complet n'a jamais fini.** Il a été lancé deux fois sur la 1re version (12 époques, 8 616 pas) et arrêté deux fois. Au pas 900, sa perte était 7,48 et le rang médian du premier caché 475 sur 12 288. `petit2` fait mieux en 97 pas (6,66 et 104) : les corrections pèsent plus que la durée.
- `petit2` n'a appris que 97 pas : ses chiffres sont un plancher. Le vrai juge, le gain en réordonnant les 200 premiers de g12b (`empile.py` : base rang + score de g12b, plus `s_agg`, appris sur V pair, noté sur V impair, intervalle à 95 %), est écrit mais n'a pas tourné, comme le veut la porte de sortie.

## Architecture exacte de `petit2` (`seq4.py`)
- **Morceaux.** Le vocabulaire compte 1 181 871 morceaux, ceux qui apparaissent au moins 6 fois dans A. Leur vecteur : v = norm(W·[collab 128 ; audio64] + biais « sans collab » / « sans audio » + δ_morceau + δ_artiste).
  - W part de [I | 0,02·bruit] : au départ, v est le vecteur collab de Deezer lui-même, et l'audio n'oriente que les morceaux sans vecteur collab.
  - Les deux écarts δ partent de 0. Une pénalité L2 les retient, d'autant plus forte que le morceau est rare : λ·20/(20 + compte), λ = 0,5 pour le morceau, 0,1 pour l'artiste. 370 505 artistes ont leur δ (au moins 3 occurrences dans A).
  - δ_morceau est coupé au hasard une fois sur dix, ce qui apprend le chemin de repli d'un morceau rare : W·traits + δ_artiste.
- **Playlist.** La suite des jetons : un jeton de scénario, jusqu'à 8 mots du titre (16 540 mots), puis jusqu'à 25 visibles, chacun avec sa position depuis le début et depuis la fin (jeton « non ordonné » pour « 25 au hasard »).
  - Transformer à 2 couches, d = 256, 4 têtes, couche interne de 512.
  - 4 requêtes apprises donnent les écarts δ_k.
  - Les centres sont u_k = norm(moyenne pondérée des visibles + δ_k), avec des poids appris selon la position. Au départ, chaque centre vaut la moyenne des visibles.
- **Score.** s_agg = τ·log Σ_k π_k·exp(⟨u_k, v⟩/τ), avec τ = 0,07 et des portes π_k apprises par playlist. Cette agrégation douce remplace le max dur ; la pénalité de diversité est retirée.
- **Perte.** Softmax échantillonnée sur des lots de 1 024 playlists, 8 cachés tirés par playlist.
  - Les négatifs sont les cibles des autres playlists du lot plus 4 096 morceaux tirés au hasard.
  - Correction du biais de fréquence : on retire log q_j, avec q_j = 8 192·compte_j/C + 4 096/N_v.
  - Tout morceau de la playlist est retiré des négatifs. Les lots ne sont plus tirés par marché.
- **Découpes dynamiques.** Les 6 scénarios sont tirés aux proportions du test, avec la règle de longueur de V (20 et plus, 35 et plus pour « 25 au hasard »).
- **Sans fuite.** Apprentissage sur les 735 561 playlists de A seules (rôle 0 de la vue commune) ; vocabulaire, mots et comptes viennent de A. La recherche se fait en 32 bits, pour ne pas départager les ex æquo par `track_idx` (piège RC2).
- **Optimiseurs.** AdamW à 1e-3 pour le réseau, SparseAdam à 3e-3 pour les tables, demi-précision.

## Temps et mémoire (`petit2`)
- **Temps.** Import de torch : 1 à 2 min. Données sur la carte : 21 s. 97 pas : 47 s, dont 38 s pour les 20 premiers. Mesure sur V : 61 s. Le pas complet prend environ 130 ms, d'où un apprentissage complet estimé à 19 min.
- **Carte graphique.** Pic de 4,75 Go, sous les 5 Go.
- **Mémoire vive.** L'ensemble de travail (pages de fichiers mappés comprises) monte à 1,47 Go pendant l'apprentissage, avec un pic de 1,70 Go au chargement. Le contexte CUDA en prend environ 0,9 Go à lui seul.
- **Le chiffre de 8,3 Go qui a fait arrêter le premier apprentissage complet n'était pas de la mémoire vive.** C'est la charge validée : sous WDDM (le pilote graphique de Windows), elle compte aussi la mémoire de la carte.

## Fichiers (tous dans `E:\Hack Deezer\data\_scratch\gpu3\`, rien sur C:, jamais commités)
- **Code.** `seq4.py` : apprendre, mesurer, produire, avec attente de 5 Go libres sur la carte. `empile.py` : le juge par réordonnancement, prêt, non lancé. `analyse.py` : AUC par scénario.
- **Mesures.** `mesure_petit2.json` et `mesure_petit.json`. `couples_V_g12b_petit2.npz` : les 2,8 millions de couples des 200 premiers de g12b sur V, avec `s_agg`, `s_max`, `s_moy_k`, `ecart`, la vérité, le rang et le score de `deuxtours_b2`.
- **Traces.** `journal_petit2.txt`, `journal_petit.txt` et `journal_plein.txt` (apprentissage complet arrêté au pas 900).
- **Modèles.** `modele_petit2.*` et `modele_petit.*` : chaque fois un `.pt`, plus 605 et 190 Mo de tables. Les jetons de titres de A sont dans `jetons_titres_A.npz`.
- **Réouverture faite** (section du haut) : `modele_plein.*`, `journal_plein.txt`, `mesure_plein.json`, `couples_V_g12b_plein.npz`, `couples_V_h12_plein.parquet`, `porte_h12_plein.json`, `adverse_seq4_plein.json`, et `seq4b.py` (verrous, porte, production).

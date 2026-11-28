# GPU3 · Encodeur séquentiel à 4 centres d'intérêt (appris sur A seul)

28 nov. 2026, 23 h 40. Décision débloquée : produire ou non, pour le reclasseur, une source `seq4_tours` et des scores denses venus d'un modèle qui lit l'ordre des visibles, le titre et plusieurs goûts par playlist. Mots : **caché** = morceau à retrouver ; **AUC dans les tranches** = chance qu'un caché ait un score plus haut qu'un non-caché de la même playlist et de la même tranche de rangs de g12b (0,50 = rien de neuf) ; **union** = tous les candidats des 19 sources de V ; **centre d'intérêt** = un des 4 vecteurs qui résument une playlist.

## Résultat sur V impair (7 000 playlists, 502 681 cachés) : essai réduit seulement
Essai : 100 000 playlists de A, 1 époque (97 pas). L'apprentissage complet a été arrêté par le coordinateur avant le pas 100 (voir Mémoire) et n'a pas été relancé, l'essai ne passant pas le critère.

| Rangs de g12b | 1-15 | 16-50 | 51-100 | 101-200 |
|---|---|---|---|---|
| `s_max`, tranches larges (critère) | 0,516 | 0,500 | 0,496 | 0,501 |
| `s_moy_k` / `ecart_k1_k2`, tranches larges | 0,506 / 0,511 | 0,499 / 0,500 | 0,498 / 0,496 | 0,500 / 0,499 |
| `s_max`, tranches de 5 rangs (protocole E3) | 0,510 | 0,501 | 0,496 | 0,498 |
| Repère : − rang de g12b, tranches larges | 0,599 | 0,570 | 0,552 | 0,556 |
| Repère : `deuxtours_b2`, larges / de 5 | 0,539 / 0,514 | 0,513 / 0,494 | 0,503 / 0,493 | 0,507 / 0,494 |

- **Points hors union** : l'union contient 47,2 % des cachés. Les 300 premiers de `seq4_tours` en ajoutent **+0,39 point** (+0,05 dans les 50 premiers, +0,12 dans les 100). Seul, le modèle fait 0,019 (Recall@50 0,015, NDCG@50 0,025), contre 0,2025 pour g12b.
- **Décision : critère non atteint, on ne produit rien pour B, V2 et test.** Aucun fichier `seq4_tours` ni `denses_*` n'a été écrit.
- **Le seuil de 0,535 dans les tranches larges est un piège.** Le simple rang inverse de g12b y fait déjà 0,55 à 0,60, parce qu'il reste une pente de rang à l'intérieur d'une tranche large. Toute variable liée au rang le franchit sans rien apporter. Seules les tranches de 5 rangs sont fiables : `deuxtours_b2`, qui a pourtant rapporté +0,0018, n'y fait que 0,49 à 0,51. Une AUC de 0,55 en tranches de 5 vaudrait environ +0,002 (barème de RC1).
- **Limite** : 97 pas, c'est un modèle à peine appris. La perte passe de 10,68 à 9,41 et le rang médian du premier caché de 7 350 à 4 254 sur 12 288. L'essai prouve que la chaîne marche de bout en bout, sans fuite. Il ne dit pas ce que donnerait l'apprentissage complet (12 époques, 8 616 pas).

## Architecture exacte (`seq4.py`)
- **Morceaux.** Le vocabulaire compte 1 181 871 morceaux, ceux qui apparaissent au moins 6 fois dans A. Leur vecteur : v = norm(W·[collab 128 ; audio64], ramenés à longueur 1 + biais « sans collab » / « sans audio » + δ_morceau + δ_artiste).
  - Les deux écarts δ partent de 0. Une pénalité L2 les retient, d'autant plus forte que le morceau est rare : λ·20/(20 + compte), λ = 0,5 pour le morceau, 0,1 pour l'artiste. 370 505 artistes ont leur δ (au moins 3 occurrences dans A).
  - δ_morceau est coupé au hasard une fois sur dix (p = 0,1). Le chemin de repli s'apprend ainsi : un morceau rare candidat vaut W·traits + δ_artiste, et un morceau rare visible vaut norm(b_rare + δ_artiste).
- **Encodeur de playlist.** La suite des jetons : un jeton de scénario, jusqu'à 8 mots du titre (16 540 mots présents dans au moins 5 titres de A), puis jusqu'à 25 visibles. Chaque visible passe de 128 à 256 dimensions et reçoit sa position depuis le début et depuis la fin ; un jeton « non ordonné » remplace la position pour « 25 au hasard ».
  - Transformer à 2 couches, d = 256, 4 têtes, couche interne de 512, abandon de 0,1.
  - 4 requêtes apprises interrogent la suite par attention. Une normalisation et une projection de 256 à 128 donnent u_1 à u_4, de longueur 1.
- **Score et perte.** s = max_k ⟨u_k, v⟩, température 0,07, softmax échantillonnée.
  - Chaque lot prend 1 024 playlists de A et 8 cachés par playlist, tirés uniformément ; les négatifs sont les cibles des autres playlists du lot plus 4 096 morceaux tirés au hasard dans le vocabulaire.
  - Correction du biais de fréquence : on retire log q_j, avec q_j = 8 192·compte_j/C + 4 096/N_v. Tout morceau de la playlist est retiré des négatifs.
  - Un lot sur deux est tiré dans un seul « marché » (32 groupes par k-moyennes sur la moyenne des vecteurs collab des 20 premiers morceaux).
  - Une pénalité s'applique quand le cosinus entre deux centres dépasse 0,3 : sans elle, les 4 centres se confondaient (cosinus 0,99).
- **Découpes dynamiques.** Les 6 scénarios sont tirés aux proportions du test, avec la règle de V : longueur 20 et plus, 35 et plus pour « 25 au hasard ». Un scénario à titre tombé sur une playlist sans titre est remplacé par « 5 » ou « 10 morceaux ».
- **Sans fuite.** Seules les 735 561 playlists de A de 20 morceaux et plus (rôle 0 de la vue commune) servent à apprendre. Le vocabulaire, les mots et les comptes viennent de A seul. La recherche des 300 premiers se fait en 32 bits, pour que les ex æquo ne soient pas départagés par `track_idx` (piège RC2).
- **Optimiseurs.** AdamW à 1e-3 pour le réseau, SparseAdam à 3e-3 pour les tables, demi-précision (fp16) avec mise à l'échelle du gradient, chauffe puis décroissance en cosinus.

## Temps et mémoire
- **Temps.** Import de torch : 1 à 3,5 min, machine saturée. Données sur la carte : 20 s. Essai : 97 pas en 19 s, environ 70 ms par pas en régime établi. Mesure sur V : 29 s. L'apprentissage complet était estimé à 10 à 14 min.
- **Carte graphique.** Pic alloué de 4,49 Go, 4,84 Go dédiés selon le compteur Windows : sous les 5 Go. Avec GPU1 (3,1 Go), la carte a atteint 7,8 Go sur 8,1.
- **Mémoire vive.** Le « privé 8,3 Go » vu par le coordinateur est la charge validée : sous WDDM (le pilote graphique de Windows), elle compte aussi la mémoire de la carte. La vraie mémoire vive privée (compteur `WorkingSetPrivate`) a culminé à 1,9 Go pendant l'essai, puis 1,3 Go pendant l'apprentissage complet. Le contexte CUDA en prend 0,9 Go à lui seul. C'est au-dessus de 1,5 Go au pic. Les titres sont désormais calculés une fois et relus (`jetons_titres_A.npz`), ce qui retire le pic dû à polars.

## Fichiers (tous dans `E:\Hack Deezer\data\_scratch\gpu3\`, rien sur C:)
- `seq4.py` : apprentissage, mesure et production. `analyse.py` : AUC par scénario, pas lancé.
- `mesure_petit.json` : tous les chiffres ci-dessus. `journal_petit.txt` et `sortie_petit.txt` : traces de l'essai. `journal_plein.txt` et `sortie_plein.txt` : l'essai complet arrêté.
- `couples_V_g12b_petit.npz` : les 2,8 millions de couples des 200 premiers de g12b sur V, avec `s_max`, `s_moy_k`, `ecart`, la vérité et le rang.
- Le modèle de l'essai : `modele_petit.pt`, `modele_petit_dt.npy` (605 Mo), `modele_petit_da.npy` (190 Mo), `mots_petit.parquet`. Données locales, jamais commitées.
- Pour rejouer, depuis `track2`, seulement si plus de 3 Go sont libres : `..\.venv\Scripts\python.exe -X utf8 ..\data\_scratch\gpu3\seq4.py tout --nom plein --epoques 12`, puis `produire --nom plein`. `produire` écrit `gpu3\candidats\<découpe>\seq4_tours.parquet` et `gpu3\denses_<découpe>.parquet`.

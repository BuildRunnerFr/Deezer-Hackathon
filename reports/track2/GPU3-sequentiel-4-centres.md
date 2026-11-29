# GPU3 · Encodeur séquentiel à 4 centres d'intérêt (appris sur A seul) : fermé

28-29 nov. 2026, minuit. Décision débloquée : produire ou non, pour le reclasseur, une source `seq4_tours` et des scores denses venus d'un modèle qui lit l'ordre des visibles, le titre et plusieurs goûts par playlist. Mots :
- **caché** : morceau à retrouver ;
- **AUC dans les tranches** : chance qu'un caché ait un score plus haut qu'un non-caché de la même playlist et de la même tranche de rangs de g12b (0,50 = rien de neuf) ;
- **union** : tous les candidats des 19 sources de V ;
- **centre d'intérêt** : un des 4 vecteurs qui résument une playlist.

## Résultat sur V impair (7 000 playlists, 502 681 cachés) et décision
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
- **Pour rouvrir**, depuis `track2` : `..\.venv\Scripts\python.exe -X utf8 ..\data\_scratch\gpu3\empile.py petit2` (processeur, quelques minutes). Si la borne basse de l'intervalle passe au-dessus de 0 : `seq4.py tout --nom plein --epoques 12`, puis `seq4.py produire --nom plein`.

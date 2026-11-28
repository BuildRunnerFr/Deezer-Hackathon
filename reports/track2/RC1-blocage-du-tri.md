# RC1 · Le blocage du tri : quoi coder cette nuit

28 nov. 2026, 21 h. Décision débloquée : quelles variables ou quel changement du reclasseur coder cette nuit pour remonter les cachés que les sources trouvent déjà, et combien chacun rapporte. Lecture seule du dépôt ; scripts et sorties dans `E:\Hack Deezer\data\_scratch\rc1\`. Mots : **reclasseur** = le LightGBM `arbitre-d12` qui trie les quelque 1 270 candidats d'une playlist ; **caché** = morceau à retrouver ; **faux positif** = non caché placé dans nos 50 ; **empilement** = un second petit modèle qui reçoit le score de d12 plus des variables nouvelles ; **AUC** = chance qu'un caché ait une valeur plus haute qu'un non caché (0,50 = la variable n'apprend rien) ; **écart apparié** = différence entre deux modèles notés sur les mêmes playlists, intervalle à 95 % entre crochets.

## Réponse courte
Version simple : d12 est un juré qui écoute 12 témoins. Les astuces des gagnants que j'ai codées (27 variables) reposent surtout les mêmes questions aux mêmes témoins : elles répètent ce que d12 sait déjà. Une seule apporte un peu de neuf : comparer chaque candidat aux 10 morceaux que d12 préfère déjà (le « second passage »). Tout ensemble, on peut espérer +0,002 à +0,004 cette nuit, pas plus : le « 0,541 avec un tri parfait » suppose de connaître la réponse.

Les 5 changements, classés par gain attendu :
1. **Brancher les familles L + N de Y2** (contexte de liste et vote dense, déjà codées dans `banc/arbitre/contexte.py` et `vote.py`, en `avant_tirage` sur B). Formules : Y2 §5 et les en-têtes des deux modules. Preuve : +0,0020 [+0,0009 ; +0,0031] sur le mini-reclasseur de Y2 [vérifié, Y2] ; sur le vrai, +0,001 à +0,002 [supposé] ; `arbitre-f12` mesure L en ce moment.
2. **Second passage (famille R)**. T = les 10 premiers d'un premier tri, sans le candidat c lui-même. n(c,t) = nombre de playlists de la vue qui contiennent c et t, f(x) = nombre de playlists qui contiennent x. Les variables :
   - `k2_co_moy` = moy_t n/√(f_c·f_t), et `k2_co_max` ;
   - `k2_cond_moy` = moy_t n/f_t ;
   - `k2_inv_moy` = moy_t n/f_c ;
   - `k2_gl_moy` = moy_t [Σ sur les playlists q qui ont c et t de 1/(log2(1+|pos_c − pos_t|)·log2(2+L_q))]/√(f_c·f_t), L_q étant la longueur de q ;
   - `k2_ap13_moy` = moy_t (playlists où c vient 1 à 3 places après t)/f_t ;
   - `cos2_moy` et `cos2_max` = cosinus des vecteurs Deezer contre T.

   Preuve : **+0,0006 [+0,0003 ; +0,0009] par-dessus d12**, moitiés +0,0008 et +0,0005, « 25 au hasard » +0,0018 [vérifié]. C'est le « 2 sauts » du 1er d'OTTO ([prepare_cands.py l. 108-145](https://github.com/mrkmakr/OTTO-Multi-Objective-Recommender-System/tree/main/codes/otto/scripts_prepare_2nd)) ; notre source `deuxtours`, qui suit la même idée, vaut déjà +0,0018. Le noyau est prêt : `r2_variables.noyau(..., exclure_soi=True)`.
3. **Paquet « ordre » par-dessus R** (familles S, G, P, I, Z ci-dessous, 19 variables). Le plus utile, d'après l'importance :
   - `k_part_apres` = Σ_v après(c,v) / Σ_v n(c,v), où après(c,v) compte les playlists où c vient n'importe où après le visible v ;
   - `k_ap13_moy` et `k_av13_moy` = moy_v (c 1 à 3 places après v, ou avant v)/f_v.

   Preuve : +0,0005 [+0,0002 ; +0,0008] sur R seul ; avec R, +0,0011 [+0,0007 ; +0,0014] sur la base et **+0,0004 [+0,0001 ; +0,0007] sur d12 lui-même**, alors que l'empilement part avec 0,0008 de retard ; « 25 au hasard » +0,0040 [vérifié].
4. **Apprendre sur les 60 000 playlists de B au lieu de 30 000** (`part_negatifs=0.25`). Preuve : le passage de 15 000 à 30 000 a donné +0,0011 (`etat/arbitre.md` l. 8) [vérifié] ; attendu ici +0,0005 à +0,001 [supposé].
5. **Moyenne de 2 modèles appris sur deux moitiés disjointes de B** : `reclasseur.predire([(m1, cols), (m2, cols)], ...)`, qui centre et réduit chaque score par playlist. Preuve : +0,001 avec 9 modèles au 1er d'OTTO (rapport E §6) [lu] ; deux graines de d12 ne diffèrent que de 0,00007 (X7 §7), donc on gagne par la diversité des données, pas par la graine. Attendu : +0,0003 à +0,001 [supposé].

À ne pas coder (mesuré nul par-dessus d12, écart sous 0,0003) :
- poids de position de Deotte et 3 derniers visibles ;
- co-occurrence pondérée par l'écart de position et la longueur de la playlist hôte (1er de RecSys 2022) ;
- conditionnelle inverse n/f_c ;
- popularité relative au profil des visibles (MIPT) ;
- position moyenne du morceau dans les playlists.

## Où partent les cachés (V entier, 14 000 playlists, les 12 sources de d12) [vérifié]
- Base fournie par la session Candidats (`etat/candidats.md` l. 13-14) : l'union des 14 sources retrouve 0,474 des cachés dans ses 300 premiers ; un tri parfait de l'union ferait 0,541 contre 0,201 pour d12 (Recall 0,439 contre 0,170). d12 place dans ses 50 30,2 % des cachés de l'union.
- Mon décompte, 12 sources : 1 004 509 cachés, dont 421 055 dans l'union (41,9 %). d12 en met 129 665 dans ses 50 (30,8 %). Les ratés se répartissent ainsi :
  - 61 872 aux rangs 51-100 (14,7 %) ;
  - 70 923 aux rangs 101-200 (16,8 %) ;
  - 158 595 après le rang 200 (37,7 %). Parmi eux, 46 % ne viennent que d'une source et 25 % seulement sont proposés par `voisins`.
- Ratés des rangs 51-100 contre les 570 335 faux positifs :

  | | Ratés 51-100 | Faux positifs |
  |---|---|---|
  | Sources qui le proposent | 6,7 | 7,3 |
  | Somme des rangs réciproques (médiane) | 0,047 | 0,069 |
  | Playlists qui le contiennent (médiane) | ≈ 395 | ≈ 620 |
  | Rang médian dans `voisins` / `cooc` / `deuxtours` | 82 / 85 / 86 | 35 / 36 / 39 |
  | Co-occurrence moyenne avec les visibles | 0,057 | 0,053 |
  | Cosinus moyen avec les visibles | 0,85 | 0,83 |

  Les faux positifs sont des morceaux plus connus, que toutes les sources classent plus haut. Sur la co-occurrence et le cosinus, ratés et faux positifs sont jumeaux, comme dans Y2 §2.
- AUC brute ratés contre faux positifs : `r_voisins` 0,714, `r_voisins_oeuvre` 0,689, `r_deuxtours` 0,653, `rrf` 0,291. Les ratés sont, par construction, ceux que les sources placent plus bas : aucune variable existante ne les sépare dans le bon sens.

## Ce que font les gagnants, variable par variable
- **OTTO 2023, 1er (mrkmakr)** [vérifié dans le code par un sous-agent]. Ses variables : co-visites sur les k derniers (k = 1, 3, 5, 7, 9), « 2 sauts » depuis les 2 à 5 meilleurs candidats, popularités mises en rang dans la session. Son ablation (on retire un groupe et on regarde la perte), en recall@20 pondéré sur une base de 0,588 :
  - sans les co-visites : −0,0052 ;
  - sans les variables de morceau : −0,0035 ;
  - sans les variables de session : −0,0002.

  Sources : [code](https://github.com/mrkmakr/OTTO-Multi-Objective-Recommender-System/tree/main/codes/otto/scripts_prepare_2nd), [résumé](https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution).
- **OTTO, 3e (équipe de Theo Viel, Chris Deotte et Benny)**. Poids de position w_k = 2^(0,1 + 0,9(k−1)/(L−1)) − 1 chez Chris, 1/log(2+d) chez Theo ; cosinus avec chacun des 5 derniers éléments ; rang dans la session de presque toutes les variables ([fe.py](https://github.com/TheoViel/kaggle_otto_rs/blob/master/src/data/fe.py), [fe_main.py l. 294-304](https://github.com/TheoViel/kaggle_otto_rs)). Word2Vec ajoute +0,001 ([discussion](https://www.kaggle.com/competitions/otto-recommender-system/discussion/386497)) [lu].
- **RecSys 2022, 1er (zzh)** : co-occurrence pondérée par 1/log(|Δpos|+1) · 1/log(|u|+1), ses 3 variables les plus importantes. C'est un classement par importance, pas une ablation ([article](https://dl.acm.org/doi/fullHtml/10.1145/3556702.3556850)) [lu]. Chez nous : famille G, nulle.
- **Kakao Melon 2020, 2e**. Playlist voisine pondérée par (Σ (|u|+0,1)^−0,3)^0,99, similarité n/(f_v^0,9 · f_c^0,1), et un classifieur linéaire appris par playlist. Aucune ablation ([inference.py l. 41-68](https://github.com/JunsolKim/kakao-arena-melon-ysocio13/blob/master/inference.py)) [vérifié dans le code par un sous-agent]. Le 1er et le 3e n'ont pas de code public.
- **Million Playlist Dataset après 2018** : personne ne dépasse vl6 sur le classement ouvert d'AIcrowd (0,220 contre 0,224 de R-précision) ; `deezer/APC-RTA` n'a pas de reclasseur, et son VSTAN reste sous SKNN (NDCG 25,99 contre 27,66, [article](https://arxiv.org/html/2304.09061v1)) [lu].
- **2018** (rapport A) : les variables par couple de vl6, Avito et MIPT (part du même artiste ou album, co-occurrence max, min, moyenne et médiane, produit scalaire des vecteurs) sont toutes chez nous.
- Bilan : aucun gagnant ne publie un gain variable par variable. Le plus gros groupe mesuré (co-visites, −0,0052 chez OTTO) correspond à ce que nous avons déjà.

## Mes mesures [vérifié]
- **Méthode.** Un LightGBM `lambdarank` reçoit le score et le rang de d12, le scénario et le nombre de visibles (« base »), plus une famille de variables. Il apprend sur les 200 premiers de d12 des playlists paires de V et note les impaires, puis l'inverse. Les 14 000 playlists sont notées au vrai score, cachés hors candidats compris. Les 200 premiers contiennent 262 460 cachés.
- **Repères de la méthode :**
  - d12 seul : 0,2009, reproduit à l'identique ;
  - base : 0,2001 (l'empilement coûte 0,0008 : 7 000 playlists d'apprentissage au lieu de 30 000) ;
  - autre graine : +0,0000 [−0,0001 ; +0,0002] ;
  - témoin (co-occurrence déjà dans d12, recalculée) : −0,0002 [−0,0005 ; 0,0000]. La méthode ne fabrique pas de gain.

| Famille (variables) | Écart sur la base | 25 au hasard |
|---|---|---|
| R second passage (8) | **+0,0006 [+0,0003 ; +0,0009]** | +0,0018 |
| S succession immédiate (5) | +0,0003 [−0,0000 ; +0,0005] | +0,0025 |
| G écart de position et longueur de playlist (3) | −0,0000 [−0,0003 ; +0,0002] | +0,0002 |
| P poids de position et 3 derniers (5) | −0,0001 [−0,0004 ; +0,0001] | −0,0002 |
| I conditionnelle inverse (2) | −0,0002 [−0,0004 ; +0,0001] | +0,0002 |
| Z popularité et position relatives (4) | −0,0001 [−0,0004 ; +0,0001] | 0,0000 |
| Les 27 ensemble | **+0,0011 [+0,0007 ; +0,0014]** (sur d12 : +0,0004 [+0,0001 ; +0,0007]) | +0,0040 |

- **Barème** : une variable fictive, indépendante de d12, d'AUC 0,55, 0,60 ou 0,70 rapporte +0,0019, +0,0080 ou +0,0327. Une famille ne paie que si elle porte une information neuve. La meilleure des nôtres (R) vaut une variable indépendante d'AUC 0,52 environ.
- **AUC interne** (cachés contre non cachés dans une même playlist, rangs 31 à 100 de d12) :
  - meilleures : `k2_cond_moy` 0,534, `k2_gl_moy` 0,533, `k_gl_moy` 0,531 ;
  - le témoin déjà utilisé (`k_co_moy`) fait 0,529 ;
  - `z_freq` et `pos_rel` font 0,50.

  Une AUC interne de 0,53 ne suffit donc pas à prédire un gain : c'est l'empilement qui tranche.
- **AUC brute** des nouvelles variables, ratés contre faux positifs : 0,30 à 0,57. La plus haute est `pos_ecart` (0,574) : les ratés se placent plus tard dans les playlists. Mais elle tombe à 0,505 en interne.

## Pièges et limites
- **Empilement et réentraînement ne donnent pas le même chiffre.** Réentraîné sur 30 000 playlists de B, avec 88 variables avec lesquelles se combiner, le gain peut monter ou baisser [supposé]. Pour confirmer, ajouter les 27 variables à la table de d12 sur B et comparer sur V.
- **R exige un premier tri identique à l'apprentissage et au test.** Je l'ai mesuré avec le top 10 de d12, appris hors de V. Sur B, il faut un premier passage croisé (deux moitiés de B) ou le top 10 par `rrf` partout ; la version `rrf` n'a pas été mesurée.
- **Mesure limitée aux 200 premiers de d12** : les 158 595 cachés classés après le rang 200 ne peuvent pas remonter dans ce test. V sert déjà aux réglages ; V2 n'a pas été regardé.
- **Mémoire au-dessus de la consigne.** Pics de 1,85 Go (`r2`, sous réservation « lourd » de 1,0 Go) et 1,97 Go (`r1`, sans réservation). Cause : `candidats.entree("V")` prend à lui seul 0,7 Go privés. Les scripts suivants lisent `V_verite.npz` (pic 0,46 à 1,22 Go).
- **Rejouer** : depuis `track2`, lancer `.venv\Scripts\python.exe -X utf8` sur l'un de ces scripts de `data\_scratch\rc1\` :
- `r1_portrait.py` : portrait des ratés et des faux positifs ;
- `r2_variables.py` : calcul des variables, écrit `var_V_top200-*.parquet` (données locales, jamais commitées) ;
- `r3_empile.py <familles>` : empilement, une famille par argument ;
- `r4_auc.py` : AUC brutes et internes ;
- `r5_ecarts.py <référence> <variantes>` : écarts appariés.

Les sorties sont dans les fichiers `*.txt` du même dossier.

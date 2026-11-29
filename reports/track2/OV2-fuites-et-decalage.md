# OV2 · Fuites et décalage entre l'examen blanc et le test

Audit de sur-apprentissage, volet 2, 29 nov. 2026, de 7 h 12 à 7 h 40. Décision débloquée : faut-il retirer des variables ou des modèles du mélange final parce qu'ils voient sur V/V2 quelque chose qu'ils ne verront pas sur le test (fuite), ou parce qu'ils se comportent autrement sur le test (décalage) ?

**Réponse : non.** Aucune variable de notation ne lit les morceaux cachés ni leur nombre. Le seul indice de la playlist entière trouvé ne sert qu'à l'apprentissage du juge (sur B). Le décalage mesurable (validation adverse 0,69 à 0,71) est une **empreinte** : au test, la famille titres, puis les comptes, sont calculés sur une vue 9,5 % plus grosse. Il ne change pas les classements. Rendu « test » sur V2, le juge final garde la même note (simulation, §5). Les sorties des 12 juges sont indiscernables entre V2 et test (AUC 0,499 à 0,513), et le choix du mélange tient sur toutes les parties du fichier (§4). Rien à retirer avant 11 h 30.

Vocabulaire, une fois :
- **Fuite** : un indice sur la réponse présent dans l'examen blanc (V, V2) et absent du vrai test.
- **Décalage** : une variable calculée pareil, mais dont les valeurs n'ont pas la même allure sur le test (par exemple un compte fait sur plus de données).
- **Vue** : ce que les rabatteurs et les variables ont le droit de lire. Validation (B, V, V2) : A entier + parties visibles de B, V, V2, soit 61 142 186 occurrences. Test : tout l'entraînement + graines du test, soit 66 935 312 occurrences (+9,5 %, ou −8,65 % dans l'autre sens) (ticket #20, ÉTAT 35 bis ; `RN1`). Un pli B2 du Mac : tout l'entraînement moins ses propres cachés.
- **Validation adverse** : un petit classifieur (LightGBM, 15 feuilles, 80 arbres, 3 plis par playlist entière) apprend à dire si une ligne vient de V ou du test. AUC 0,5 = indiscernable, 1 = toujours reconnu.
- **AUC seule** : la même chose avec une seule variable, sans modèle ; elle voit un glissement de moyenne, pas une empreinte.
- **Empreinte** : une valeur exacte qui trahit le jeu sans décaler la moyenne. Exemple : un titre courant compté N fois au test et environ 0,91 × N fois dans la vue de validation. La moyenne bouge à peine, mais un arbre reconnaît le chiffre exact.

Scripts et sorties : `data/_scratch/overfit/ov2/` (un `.py` et un `.log` par mesure). Python `track2/.venv`, `POLARS_MAX_THREADS=2`, lecture par groupes de lignes, pic mémoire mesuré à chaque lancement : de 377 à 878 Mo. Deux exceptions : un premier échantillonnage arrêté à 7 h 14 sur l'alerte mémoire, puis réécrit, et `adverse_ov2.py`, monté à 1 278 Mo.

## 1. D'où vient chaque famille de variables

Juge final `arbitre-h12ct-final` : 166 variables (`modeles/arbitre-h12ct-final.json`), appris sur B (`h12_pas1_n10`) + V (pair et impair), 1 610 arbres. Part du gain dans le modèle (`importance_et_residu.log`) : contexte 27,9 %, sources 27,1 %, greffes des Mac et du labo 18,5 %, second passage 9,0 %, pile 5,2 %, paires 3,3 %, titres 2,4 %, signaux 2,2 %, le reste sous 2 %.

| Famille (part du gain) | Apprentissage (B, et V pour le final) | Notation V / V2 | Test | Lit les cachés ? |
|---|---|---|---|---|
| sources `n_ r_ a_ c_`, `rrf` (27,1 %) | rabatteurs sur la vue de validation, filtrés « compte ≥ 1 dans la vue » | idem | vue du test | non (fuite album/artiste de 17 h 12 fermée par ce filtre) |
| playlist : `scenario`, `nb_visibles`, `titre_present`, `rang_relatif` (0,8 %) | `variables.situation` : rang = (i + 0,5) / n sur le jeu trié | idem | idem, sur les 7 000 lignes du fichier | non : `Situation` ne contient pas les cachés (`variables.py`, l. 3 à 6 et 49 à 74) |
| morceau `freq`, `pop`, `freq_ecart` (1,0 %) | log(1 + compte) sur la vue de validation | idem | train complet + graines du test (`_frequences`, l. 107 à 118) | non ; décalage de vue |
| artiste, vecteurs, œuvres (2,5 %) | visibles seulement ; `version_part` sur la vue | idem | `part_test` | non |
| paires `co_*`, second passage `k2_*`, contexte `l_*` (40,2 %) | index inversé de la vue ; liste entière avant tirage des négatifs | idem | vue du test | non |
| signaux `g_*` (2,2 %) | `recence_validation`, `epoque_validation` | idem | `recence_test`, `epoque_test` ; la playlist du test n'est pas dans sa vue (`signaux.py`, l. 535 à 561, `dans_la_vue`) | non (récence double corrigée le 28 nov.) |
| titres `t_*` (2,4 %) | tables d'étiquettes sur la vue, sans les titres cachés | idem | train complet | non ; empreinte de comptes (§2) |
| pile `h_*` (5,2 %) | voir la ligne suivante pour les albums | | | |
| `h_albums_estimes`, `h_budget_albums`, `h_ratio_albums`, `h_album_budget` (2,7 %) | **sur B : le vrai nombre d'albums de la playlist entière** (§3) | estimé par la place dans le fichier | estimé, même recette | **oui sur B seulement** (apprentissage) |
| greffes `x_seq4_*` (au moins 15,8 %) | encodeur appris sur A seul | même modèle, graines de V | même modèle, graines du test | non (`GPU3`, l. 34 et 82) |
| `x_als_*`, `x_ease_score` | iALS et EASE appris une fois sur la vue commune (EASE : « vue commune, test compris »), repliés sur les visibles de chaque jeu | idem | idem | non ; même modèle des deux côtés (ticket #20, ORDRE 23, ÉTAT 30 quater) |
| `x_ctr_c2`, `x_knn_emb_*` | trieur appris sur 259 279 playlists de A ; voisines dans la vue du jeu | idem | vivier du test plus grand | non (`EMB1`, l. 38 et 73) |
| `n_deuxtours_b2` | deux tours appris sur la vue « B2tous » : aucun caché des plis, de B, de V ni de V2 | même modèle | même modèle | non (ticket #21, ÉTAT 28 et dépôt de 19 h 30) |
| `hf_copie`, `hf_cooc` | playlists publiques externes, version choisie dans la vue, compte ≥ 1 | idem | idem | non ; servies à 69,9 % (V), 70,5 % (V2), 70,6 % (test) (`E2`, §2) |

Modèles des Mac `b240pilelent*` (`git show origin/lot/mac-mini:track2/scripts/mac_mini_m2.py`) : les 85 variables de `b240c`, plus 3 de `paires` et les 17 de la pile, soit 105. Apprentissage sur les plis B2a à B2d, chacun avec **sa** vue (`variables.nom_de_vue`) ; tables de V, V2 et test reconstruites sur la vue de validation ou du test ; arrêt anticipé sur V pair seulement. Cette vue de pli contient V et V2 en entier, cachés compris, mais seulement comme fond de statistiques : aucune étiquette de V n'est apprise, et à la notation V lit la vue de validation. Ce n'est pas une fuite.

Le test `test_un_pli_a_sa_propre_vue` (`tests/test_arbitre.py`, l. 443) ne vérifie que le nom de la vue (`nom_de_vue`), pas que chaque module s'en sert. Relu à la main : `pile.py` (l. 90 à 104), `paires`/`table.py` (l. 203), `deux_passes.py` (l. 132), `vote.py` (l. 208) et `signaux_table.py` (l. 103) passent tous par `nom_de_vue`.

Arrêt anticipé sur V pair : il ne gonfle rien de visible. L'écart entre moitiés des Mac (0,2086 / 0,2031) est le même que celui de `h12ct` sur le PC (0,2104 / 0,2049, `moities.log`). Il tient aux playlists, pas au choix du nombre d'arbres.

## 2. Validation adverse

Échantillons de 100 000 lignes par jeu, colonnes du juge final seulement (`echantillon.py`, `adverse_ov2.py`, `adverse_ov2.log`). B est remis aux proportions d'origine (10 % de ses positifs) avant comparaison.

| Comparaison | AUC |
|---|---|
| V contre V2 (témoin, même fabrication) | **0,5006** |
| B contre V | **0,4953** |
| V contre test | 0,7114 |
| V2 contre test | 0,6890 |
| B contre test | 0,7052 |
| 50 premiers du juge final, V2 contre test | 0,7077 (0,6991 sans le rang du juge) |
| 50 premiers de `h12ct` sur V, contre test | 0,7271 |

B, V et V2 sont indiscernables entre eux : pas de fuite interne entre les jeux de validation. Tout l'écart est entre la vue de validation et celle du test.

Par famille (V contre test ; V2 contre test entre parenthèses) : titres **0,7246** (0,7030) ; pile 0,5663 (0,5664) ; morceau 0,5413 (0,5347) ; œuvres 0,5116 (0,5127) ; signaux 0,5109 (0,5103) ; sources 0,5076 (0,4985) ; greffes 0,5074 (0,5058) ; paires 0,5006 (0,4927) ; contexte 0,4993 ; second passage 0,4988 ; vecteurs 0,4975 (0,4950) ; artiste 0,4960 (0,4998) ; playlist 0,4620 (0,4665).

Variables qui portent le décalage (part du gain du classifieur V2 contre test ; AUC seule entre parenthèses) : `t_nb_famille` 27,1 % (0,4997), `t_nb_etiquette` 14,8 % (0,4989), `t_nb_famille_marche` 10,6 % (0,5045), `t_part_top50` 6,9 %, `t_entropie` 6,1 %, `t_part_marche_famille` 4,8 %, `h_nb_artiste` 4,7 % (0,5051). Chacune prise seule est à 0,50 : c'est une empreinte, pas un glissement. Les plus fortes AUC seules sont minuscules : `x_ctr_c2` 0,5133, `c_jumeaux` 0,5114, `freq` 0,5103, `n_deuxtours_b2` 0,4855 (soit 0,05 écart-type).

En retirant les variables (`importance_et_residu.log`) :
- sans les 16 `t_*` : V2 contre test 0,5814, porté par `h_nb_artiste` 16,6 %, `g_audio_homog` 10,6 %, `h_ratio_albums` 10,1 %, `rang_relatif` 7,3 %, `c_jumeaux`, `c_album`, `freq` ;
- sans titres ni comptes sur la vue (`freq`, `freq_ecart`, `h_nb_artiste`, `h_rang_artiste`, `c_*`) : **0,5248**. Les AUC passées de 0,54 à 0,555 se retrouvent ici, avec titres et comptes déjà mis à part.
- Le reste vient de variables de playlist. Une ligne par playlist (`residu_playlists.log`) : 0,5129 pour V2 contre test, contre 0,5014 au témoin V contre V2 (bruit attendu : ± 0,005). `g_type` (type de playlist, tiré des tables de titres) est le seul à s'écarter seul (0,4946).

Les juges eux-mêmes (`sorties_modeles.log`) : profil des notes par playlist (note max, moyenne du top 50, écarts, dispersion), V2 contre test, et recouvrement des 50 premiers avec le juge final du PC.

| Juge | AUC du profil V2 / test | Morceaux communs avec le PC sur 50, V2 | test | écart |
|---|---|---|---|---|
| `h12ct-final` (référence) | 0,5008 | 50 | 50 | 0 |
| `h12ct` | 0,5082 | 44,54 | 44,56 | +0,02 |
| `xgb12t` | 0,5021 | 43,08 | 43,13 | +0,06 |
| `b240c` | 0,5125 | 38,63 | 38,80 | +0,16 |
| `b240cat` | 0,5012 | 37,99 | 38,30 | +0,31 |
| `b240pilelent9` | 0,5023 | 39,34 | 39,49 | +0,16 |
| `b240pilelent_moy789` | 0,5030 | 39,58 | 39,74 | +0,15 |
| `mini_b240pile` | 0,5015 | 39,14 | 39,27 | +0,14 |
| `mini_b240pilelent` | 0,5047 | 39,40 | 39,54 | +0,14 |
| `mini_b240pilelent8` | 0,4990 | 39,45 | 39,59 | +0,13 |
| `mini_b240pilelent_moy78` | 0,5005 | 39,56 | 39,71 | +0,15 |
| `mini_b240s7` | 0,5005 | 38,64 | 38,82 | +0,18 |

Bruit attendu sur l'AUC du profil : environ ± 0,005 (7 000 playlists de chaque côté). Seul `b240c` (0,5125) s'en écarte un peu, et il sort du mélange si l'on passe à final2 (§4).

Aucun juge ne décroche du PC sur le test. L'écart de recouvrement va de +0,02 à +0,31 morceau sur 50, toujours dans le même sens : sur le test, les juges s'accordent un peu plus.

## 3. Ce qui touche à la playlist entière

**`albums_estimes` vaut, sur B, le vrai nombre d'albums de la playlist entière.** `titres/types.py`, l. 241 à 248 : on lit le nombre d'albums dans le quantile de B à la place de la playlist. Pour B lui-même, trié par cette clé, le quantile à sa propre place est sa propre valeur (`rang_et_albums.log`) :

| Jeu | Égalité exacte avec le vrai nombre | Écart absolu moyen | 90e centile de l'écart relatif |
|---|---|---|---|
| B (apprentissage du juge) | **100 %** | 0,00 | 0 % |
| V | 67,1 % | 0,46 album | 1,8 % |
| V2 | 50,1 % | 0,61 album | 2,3 % |
| B2a / B2b (Mac) | 74,5 % / 35,0 % | 0,28 / 0,67 | 1,7 % / 3,1 % |

C'est une fuite d'apprentissage, pas de notation. Le juge apprend sur B une valeur exacte, puis note V2 et le test avec une estimation à environ 2 % près. V2 est noté exactement comme le test (7 000 playlists, même recette) : la note V2 contient déjà ce que la fuite coûte. Rien ne sépare V2 du test sur ce point. Poids dans le juge : 2,7 % du gain pour les quatre variables d'albums. `xgb12t` apprend sur les mêmes tables de B et hérite du même défaut. Les modèles des Mac en sont exempts, car leurs plis sont estimés depuis B.

**La place dans le fichier.** `rang_relatif` = (i + 0,5) / 7 000, calculé sur le fichier entier et non sur la partie publique ou privée (`variables.situation`, l. 73). Une playlist de la partie cachée a donc la même valeur, quelle que soit la façon dont les organisateurs coupent. Reste à savoir si le lien « place → forme de la playlist » est le même au test qu'en validation. On ne le mesure qu'avec ce qui se voit des deux côtés (graines, artistes et albums distincts, époque) :
- validation adverse par playlist, V + V2 (21 000) contre test (`adverse_playlists.log`) : **0,4945** (témoin V/V2 0,4925) ; 0,4923 pour les playlists à 10 graines ; par dixième du fichier, de 0,471 à 0,513 ;
- albums distincts parmi 10 graines, moyenne par dixième : écart moyen |V2 − test| 0,150 album, contre 0,107 entre V et V2. En tête du fichier, le test est à 4,20 contre 3,97 (V) et 3,91 (V2), mais deux tirages de 30 % et 70 % du test donnent 3,98 et 4,30 : c'est dans le bruit.

## 4. Le choix du mélange selon la partie cachée

On ne sait pas quelles playlists comptent au classement final. Les mélanges candidats ont donc été refaits sur V2 (scores centrés-réduits par playlist, comme `scripts/arbitre_moyenne.py`), puis notés sur des parties du fichier (`melanges_par_segment.log`). On retrouve les chiffres connus : `h12ct-final` 0,2076, dépôt 0613 0,2082.

| Partie de V2 | Juge seul | 0613 (final 1, xgb12t 0,5, b240c 0,5) | final2 (final 1, moy789 0,5, xgb12t 0,25) | `moy789` seul |
|---|---|---|---|---|
| tout | 0,2076 | +0,0006 | **+0,0011** (0,2087) | −0,0019 |
| tête 30 % (si le public est le début du fichier) | 0,2608 | +0,0010 [+0,0001 ; +0,0020] | +0,0016 [+0,0007 ; +0,0026] | −0,0017 |
| queue 70 % (alors la partie cachée) | 0,1815 | +0,0004 [−0,0001 ; +0,0008] | +0,0008 [+0,0003 ; +0,0012] | −0,0020 |
| 1er / 2e / 3e tiers | 0,2546 / 0,1940 / 0,1565 | +0,0007 / +0,0004 / +0,0006 | +0,0014 / +0,0010 / +0,0006 | −0,0022 / −0,0014 / −0,0019 |
| deux tirages au hasard, 70 % | 0,2060 / 0,2082 | +0,0006 / +0,0006 | +0,0012 / +0,0009 | −0,0020 / −0,0020 |

Le classement des mélanges est le même dans toutes les parties : le mélange gagne partout et `moy789` seul perd partout. Si la partie cachée est la queue du fichier, le gain du mélange y est environ deux fois plus petit qu'en tête, mais reste positif.

## 5. Ce que coûte le décalage : simulation sur V2

`simulation_decalage.py` : on prend 226 playlists entières de V2 (324 149 candidats, trois groupes de lignes répartis le long du fichier). On fait passer les 42 variables décalées (AUC seule hors de [0,496 ; 0,504], plus les 16 `t_*`) par la transformation de quantiles V2 → test : chaque valeur prend le rang qu'elle aurait dans la distribution du test. Le juge final reclasse, puis on note avec les vrais cachés. Témoin : la même transformation V2 → V, qui ne contient que le bruit d'échantillonnage.

| Version de V2 | Note des 226 playlists | Écart à la base [IC 95 %] |
|---|---|---|
| base (variables de V2 telles quelles) | 0,2061 | |
| variables décalées comme au test | 0,2061 | **+0,00002** [−0,00126 ; +0,00119] |
| témoin : décalées comme V | 0,2065 | +0,00037 [−0,00068 ; +0,00144] |

Le décalage, rejoué variable par variable, ne bouge pas la note : +0,00002, moins que le témoin qui ne contient que du bruit. Avec 226 playlists, l'intervalle ne permet pas d'exclure ± 0,001. Ce qui le resserre vient d'ailleurs : les juges rendent des notes de même allure sur le test (§2), et le public est toujours au-dessus du local, de +0,002 à +0,006 (`EXPLIQUE.md`, §3). Pic mémoire 878 Mo, 285 s, inférence seule.

Colonnes vides (`parts_vides.log`) : sur 166 variables, une seule a une part de vides qui diffère de plus de 1 point d'un jeu à l'autre. C'est `g_rec_ecart`, l'écart de récence du candidat à la médiane des graines : 8,1 % de vides (B), 8,2 % (V), 8,3 % (V2), **9,5 % (test)**. Explication probable : au test, 5,7 % des graines sont absentes de l'entraînement, donc sans récence, alors qu'en validation une graine figure toujours dans sa propre playlist de la vue. La variable pèse 0,20 % du gain du juge.

## 6. Risques, gravité, correctif

| Risque | Gravité | Preuve | Correctif | Coût |
|---|---|---|---|---|
| Titres comptés sur le train complet au test (empreinte, AUC 0,70 à 0,72) | faible | §2 ; recalage déjà mesuré à +0,00002 (`AUD1`) ; simulation §5 | aucun avant 11 h 30 | retirer les 16 `t_*` imposerait de réapprendre le juge (2,4 % de son gain) : perte probable, gain nul attendu |
| Comptes sur une vue 9,5 % plus grosse au test (`freq`, `h_nb_artiste`, `c_*`, `n_*`) | faible | §2 (0,58 → 0,525) ; sorties des juges identiques (§2) ; public toujours au-dessus du local (+0,002 à +0,006, `EXPLIQUE.md` §3) | aucun. Le remède propre (vue du test = vue commune + graines du test, proposé par le Mac de Titouan à 2 h 11) oblige à refaire candidats et tables du test : trop lourd avant le dernier dépôt de 11 h 30, et sans gain démontré | 0 |
| `albums_estimes` exact sur B (fuite d'apprentissage) | faible, déjà payée dans V2 | §3 | après le hack : estimer B par les quantiles d'un autre jeu (A ou V), puis réapprendre | aucun pour le dépôt : V2 note comme le test |
| Place dans le fichier : sens différent dans la partie cachée | nul | §3 (AUC par playlist 0,4945) ; calculée sur tout le fichier | aucun | 0 |
| Modèles des Mac : albums remplis pour B2a/B2b seulement, époque vide | nul pour le test | §1 : V, V2 et test sont tous notés colonnes remplies, donc V2 mesure exactement le régime du test. Une variable vide sur toutes les lignes d'apprentissage (`h_ep_*`) ne peut porter aucune coupure dans les arbres : elle est ignorée. Sorties de `moy789` identiques sur V2 et test (AUC 0,5030) | aucun ; `moy789` peut rester dans le mélange : final2 bat 0613 de +0,0005 sur V2, et ne lui cède dans aucune partie du fichier : égalité sur le 3e tiers, avance partout ailleurs (§4). Les poids de final2 viennent de `arbitre/melange_scenarios.json` : leur optimisme éventuel relève du volet 1 | 0 |
| `g_rec_ecart` plus souvent vide au test (9,5 % contre 8,2 %) | très faible | §5, `parts_vides.log` | aucun (0,20 % du gain) | 0 |
| Arrêt anticipé des Mac sur V pair | nul | même écart de moitiés que le PC (0,0055) | aucun | 0 |

## Non vérifié
- Les fichiers de modèles des Mac ne sont pas sur le PC : le fait que `h_ep_*` n'ait aucune coupure dans `b240pilelent*` est déduit du code (colonnes vides sur tous les plis, faute de `par_vue/` et de `epoque_visibles_B2*`), pas lu dans le modèle.
- La simulation (§5) ne reproduit que les décalages de chaque variable prise seule ; une empreinte de titre jointe à d'autres variables n'y est pas rejouée. Elle porte sur 226 playlists et sur le juge du PC seulement.
- La partie du test qui sert au classement public reste inconnue. Le §4 couvre les deux hypothèses : début du fichier, ou tirage au hasard.

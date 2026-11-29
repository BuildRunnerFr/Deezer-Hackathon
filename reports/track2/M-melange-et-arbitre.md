# M · Mélange par scénario et reclassement appris (track 2)

Session « Arbitre », 28 nov. 2026. Tous les scores sont le score officiel (moyenne harmonique du NDCG@50 et du Recall@50) sur la découpe V (14 000 playlists), calculé par `banc.comparer` ; les intervalles à 95 % viennent d'un rééchantillonnage apparié des playlists. Code : `track2/src/banc/arbitre/`, scripts `track2/scripts/arbitre_*.py`. Journal : `C:\Users\Adem\deezer-cache\journal\experiences.jsonl` (session `arbitre`, résultat attendu écrit avant chaque essai).

## 0. Version simple
Trois « rabatteurs » proposent chacun 300 morceaux par playlist (playlists voisines, playlists jumelles, titre). Le **mélange** additionne leurs avis avec un poids par scénario. Le **reclasseur** est un juge appris (LightGBM, des centaines de petits arbres de décision) qui relit tous les candidats avec plus d'indices (artiste, album, vecteur Deezer, place de la playlist dans le fichier) et garde les 50 meilleurs. Le mélange rapporte +0,004 ; le juge +0,012 à +0,014 avec trois rabatteurs, et, avec huit rabatteurs et un apprentissage sur B, +0,026 une fois corrigée une fuite (0,1702 → 0,1961 sur V, 0,1954 sur V2) ; **avec douze rabatteurs, deux fois plus de playlists d'apprentissage et les réglages du rapport X7 : +0,031 (0,2009 sur V, 0,1998 sur V2)**. Les chiffres plus hauts annoncés avant 17h12 (0,1992 ; 0,2017) étaient gonflés par cette fuite, décrite au §5 bis.

## 1. Tableau des scores sur V
| Méthode | Sources | Score | NDCG | Recall | Écart à `voisins` seul [95 %] | Moitiés |
|---|---|---|---|---|---|---|
| `voisins` seul (repère, déposé à 14h52 : 0,176 public) | voisins | 0,1702 | 0,2062 | 0,1450 | | |
| Mélange par scénario | voisins + titre | 0,1737 | 0,2108 | 0,1477 | +0,0034 [+0,0029 ; +0,0040] | +0,0033 / +0,0036 |
| Mélange par scénario | voisins + jumeaux + titre | 0,1740 | 0,2113 | 0,1479 | +0,0037 [+0,0031 ; +0,0043] | +0,0038 / +0,0036 |
| Reclasseur (29 variables) | voisins + titre | 0,1817 | 0,2218 | 0,1539 | +0,0115 | +0,0111 / +0,0119 |
| **Reclasseur + mélange pour « titre seul »** (fichier `1543-arbitre-vt.csv`) | voisins + titre | **0,1821** | 0,2225 | 0,1542 | **+0,0119 [+0,0109 ; +0,0130]** | +0,0114 / +0,0124 |
| Reclasseur (34 variables) | voisins + jumeaux + titre | 0,1846 (13 983 playlists) | 0,2253 | 0,1564 | +0,0142 [+0,0132 ; +0,0153] | +0,0137 / +0,0147 |
| Reclasseur (63 variables, dont les paires) — GONFLÉ par la fuite du §5 bis | 7 sources | 0,1989 | 0,2428 | 0,1684 | +0,0286 [+0,0272 ; +0,0301] | +0,0296 / +0,0276 |
| **Reclasseur 7 sources + mélange pour « titre seul »** (fichier `1607-arbitre-s7.csv`) | 7 sources | **0,1992** | 0,2432 | 0,1686 | **+0,0289 [+0,0275 ; +0,0304]** | +0,0299 / +0,0280 |
| Reclasseur appris sur B (71 variables) — GONFLÉ par la fuite du §5 bis | 8 sources | 0,2015 | 0,2465 | 0,1704 | +0,0313 [+0,0299 ; +0,0328] | +0,0321 / +0,0305 |
| **Le même + mélange pour « titre seul »** (fichier `1641-arbitre-b8.csv`) | 8 sources | **0,2017** | 0,2468 | 0,1706 | **+0,0315 [+0,0301 ; +0,0330]** | +0,0322 / +0,0308 |
| **Contrôle V2 du même modèle** (7 000 playlists, regardé une fois) | 8 sources | **0,2002** | 0,2457 | 0,1689 | **+0,0300 [+0,0280 ; +0,0319]** (voisins seul sur V2 : 0,1702) | +0,0309 / +0,0291 |

| **Reclasseur PROPRE appris sur B (71 variables, candidats « jamais vus » retirés)** (fichier `1728-arbitre-c8.csv`) | 8 sources | **0,1964** | 0,2403 | 0,1661 | **+0,0262 [+0,0250 ; +0,0273]** | +0,0262 / +0,0261 |
| Contrôle V2 du même modèle | 8 sources | **0,1954** | 0,2391 | 0,1651 | +0,0251 [+0,0235 ; +0,0268] | +0,0265 / +0,0238 |
| **Le même sans les 8 variables `m_<source>`** (63 variables ; fichier `1738-arbitre-c8m.csv`) | 8 sources | **0,1961** | 0,2397 | 0,1659 | +0,0258 [+0,0246 ; +0,0271] | +0,0255 / +0,0262 |
| Le même + 9 variables de signaux (votes d'artistes, récence, année, audio, artiste du titre, type de playlist ; fichier `1758-arbitre-c8s.csv`) | 8 sources | 0,1970 | 0,2409 | 0,1667 | +0,0268 [+0,0256 ; +0,0280] ; +0,0009 [+0,0005 ; +0,0014] contre la ligne précédente, sous le seuil de +0,002 | +0,0266 / +0,0270 |
| **`arbitre-d12` : 12 sources, 30 000 playlists de B (25 % des négatifs), poids IDCG et troncature 300 (X7), `freq` brute, sans `m_`** (88 variables ; fichier `1838-arbitre-d12r.csv`) | 12 sources | **0,2009** | 0,2456 | 0,1699 | **+0,0306 [+0,0294 ; +0,0319]** ; +0,0041 [+0,0036 ; +0,0046] contre la ligne précédente | +0,0308 / +0,0305 |
| Contrôle V2 de `arbitre-d12` (regardé une fois) | 12 sources | **0,1998** | 0,2443 | 0,1690 | +0,0296 [+0,0278 ; +0,0313] ; +0,0044 [+0,0036 ; +0,0053] contre `c8` sur V2 | +0,0307 / +0,0285 |
| `arbitre-f12` : le même, tables refaites avec `album` / `artiste` définitifs et la récence commune, + famille L « contexte de liste »** (100 variables ; fichier `2002-arbitre-f12.csv`) | 12 sources | **0,2012** | 0,2458 | 0,1703 | **+0,0310 [+0,0296 ; +0,0323]** ; +0,0003 [−0,0001 ; +0,0007] contre `d12` | +0,0309 / +0,0310 |
| `arbitre-g12` : `f12` + second passage de RC1 (le candidat face aux 10 premiers de sa liste), `co_part_apres`, `deuxtours_b2` à la place de `deuxtours`, `recence_commune`** (109 variables ; fichier `2044-arbitre-g12.csv`) | 12 sources | **0,2021** | 0,2469 | 0,1711 | **+0,0319 [+0,0306 ; +0,0332]** ; +0,0009 [+0,0005 ; +0,0014] contre `f12` (tout vient du second passage : +0,0009 [+0,0005 ; +0,0012] sur les mêmes tables) | +0,0319 / +0,0318 |
| Moyenne `g12` + `f12` (scores centrés-réduits par playlist ; fichier `2054-moyenne-g12-f12.csv`) | 12 sources | **0,2028** (V2 **0,2023**) | 0,2479 | 0,1716 | +0,0007 [+0,0004 ; +0,0010] sur `g12` ; V2 : +0,0010 [+0,0006 ; +0,0014] | +0,0007 / +0,0008 |
| `g12b` : `g12` appris sur B entier (60 000, 10 % des négatifs) | 12 sources | 0,2025 (V2 0,2013) | 0,2472 | 0,1715 | +0,0004 [+0,0001 ; +0,0007] sur `g12` ; V2 : +0,0000 | +0,0002 / +0,0006 |
| Moyenne `g12b` + `f12` + `g12` | 12 sources | **0,2033** (V2 0,2023) | 0,2484 | 0,1721 | +0,0008 [+0,0005 ; +0,0011] sur `g12b` | +0,0009 / +0,0007 |
| **Modèle final : `g12` appris sur B entier + V, moyenne avec `f12`** (fichier `2128-arbitre-final+f12.csv`) | 12 sources | V : sans objet (appris dessus) ; **V2 0,2026** | V2 : 0,2474 | V2 : 0,1715 | V2 : +0,0013 [+0,0008 ; +0,0018] sur `g12` ; +0,0003 [0,0000 ; +0,0006] sur `g12` + `f12` | |

Mélange : poids réglés sur une moitié de V (lignes paires), notés sur l'autre, et inversement. Les deux dernières lignes : modèle appris sur 15 000 playlists de B (une sur quatre), qui n'a jamais vu ni V ni V2. Les lignes « reclasseur » d'avant : « deux moitiés croisées », chaque moitié de V est classée par un modèle appris sur l'autre moitié seulement, sans aucun réglage fait sur V (paramètres du rapport E pris tels quels).

## 2. Par scénario (score sur V)
| Scénario | Playlists | voisins seul | Mélange 3 sources | Reclasseur voisins + titre | Reclasseur 3 sources | Reclasseur 7 sources | 8 sources, appris sur B | Le même sur V2 |
|---|---|---|---|---|---|---|---|---|
| titre seul | 1 404 | 0,0780 | **0,1004** | 0,0963 | 0,0959 | 0,0973 | 0,0986 | 0,1000 |
| titre + 1 | 1 364 | 0,1481 | 0,1548 | 0,1581 | 0,1600 | **0,1708** | **0,1728** | 0,1620 |
| 5 morceaux | 1 420 | 0,1681 | 0,1678 | 0,1767 | 0,1840 | **0,1976** | **0,2017** | 0,1923 |
| 10 morceaux | 1 444 | 0,1693 | 0,1698 | 0,1770 | 0,1822 | **0,1991** | **0,2010** | 0,2034 |
| titre + 10 | 7 000 | 0,1736 | 0,1752 | 0,1835 | 0,1864 | **0,2024** | **0,2053** | 0,2061 |
| titre + 25 au hasard | 1 368 | 0,2720 | 0,2720 | 0,2931 | 0,2937 | **0,3131** | **0,3162** | 0,3136 |

- Le mélange ne sert qu'aux scénarios à titre : sur « titre seul », la source titre seule (0,1004) bat tout, et le reclasseur ne la rattrape pas (0,096) : le fichier de dépôt garde le mélange pour ce scénario.
- Le reclasseur gagne partout ailleurs, et le plus sur « 25 au hasard » (+0,021 puis +0,041 avec 7 sources), là où le mélange ne donnait rien.
- Sur V2, `voisins` seul fait 0,0844 (titre seul), 0,1338 (titre + 1), 0,1663 (5 morceaux), 0,1721 (10 morceaux), 0,1755 (titre + 10), 0,2688 (25 au hasard) : le reclasseur gagne de +0,016 à +0,045 partout.
- Les 7 sources : voisins, jumeaux, titre, cooc (cooccurrence), suites (ce qui vient après les morceaux visibles), artiste, album. Leur union fait 934 candidats par playlist et porte le plafond du Recall@50 de 0,339 à 0,399 (mesuré sur 2 000 playlists de V). Couper les sources secondaires à 150 candidats ferait perdre 0,02 de plafond.

## 3. Le mélange par scénario
- Chaque source est ramenée à une échelle commune (quatre « formes » essayées : rang réciproque, score / meilleur score, son carré, sa racine), puis on cherche les poids un par un sur une petite grille (0 ; 0,05 ; … ; 5), sur l'objectif 0,341 × NDCG + 0,689 × Recall (ce qui fait monter la moyenne harmonique globale, rapport E §5).
- Poids retenus (réglés sur tout V), `voisins` = 1 : titre seul → titre 1, voisins 0,05 (rangs réciproques) ; titre + 1 → jumeaux 0,3, titre 0,3 (racine) ; titre + 10 → jumeaux 0,1, titre 0,1 (racine) ; 5 et 10 morceaux → jumeaux 0,2 ; 25 au hasard → voisins seul.
- Les poids réglés sur une moitié et sur l'autre diffèrent (0,05 à 0,5 pour jumeaux) sans que le score bouge : le sommet est plat. `jumeaux` n'apporte que +0,0003 au mélange.

## 4. La table d'apprentissage
- Une ligne par couple (playlist, candidat) ; candidats = union des 300 premiers de chaque source : 554 par playlist en moyenne (3 sources), 4,0 % de positifs. V entier : 7,76 M de lignes, écrites en Parquet par lots de 500 playlists (`C:\Users\Adem\deezer-cache\arbitre\table\<découpe>\<nom>\lot-XXXX.parquet`), en `float32`, `int8`, `int32`. 30 à 45 s par moitié de V, pic de mémoire 1,7 à 1,9 Go (dont les pages du fichier d'embeddings, que Windows reprend au besoin).
- Garder moins de candidats coûte cher : à 250 candidats par playlist (les mieux placés aux rangs réciproques), le plafond du Recall@50 tombe de 0,339 à 0,269. On garde l'union entière.
- LightGBM lit la table lot par lot (`lightgbm.Sequence`) : seule sa version mise en classes (un octet par valeur) reste en mémoire.
- Positifs = les morceaux cachés présents parmi les candidats, rien d'autre (rapport E §2).

## 5. Sans fuite : ce qui est vérifié
- Sur les vraies données (`scripts/arbitre_controle_fuite.py`) : pour les 60 000 + 14 000 + 7 000 playlists de B, V, V2, ce que les sources ont le droit de lire est exactement la partie visible : **0 morceau caché**, 0 playlist en écart. Aucun fichier de candidats ne propose un morceau visible ni un doublon.
- Dans le code : `banc.arbitre.variables` ne reçoit jamais les morceaux cachés (objet `Situation` sans vérité). Test `test_variables_sans_fuite` : changer le nombre et l'identité des morceaux cachés ne change aucune variable.
- Aucune variable n'utilise la longueur totale ni le nombre de cachés. La place de la playlist dans le fichier (`rang_relatif`) est permise : elle existe aussi pour le vrai test.
- Pas de comptes bruts : les sources entrent par leur rang et leur score divisé par le meilleur score de la liste, les fréquences par leur part du corpus. Raison : les candidats du test sont calculés sur 8 % de playlists en plus.

## 5 bis. La fuite trouvée à 17h12 : les morceaux « jamais vus »
**Le signal.** Les deux premiers dépôts rendaient 0,006 de plus au classement public qu'en local (0,1702 → 0,176 ; 0,1821 → 0,188). Le troisième, à 8 sources, a rendu 0,003 de moins (0,2017 → 0,199) : il manquait 0,009, soit cinq fois le bruit d'un sous-ensemble public de 30 % du test (écart-type du gain entre deux modèles : 0,0015, simulé sur V).

**La cause.** Les sources `album` et `artiste` complètent par les métadonnées du catalogue ; `deuxtours` et `vecteurs_propages` par les vecteurs. Elles peuvent donc proposer un morceau que la vue autorisée (`charger_generateurs`) ne contient dans aucune playlist. Or, dans notre validation, un morceau du catalogue absent de la vue n'y figure que parce qu'il est **caché dans une playlist masquée** de B, V ou V2. Mesure (`part des candidats jamais vus qui sont des morceaux cachés de la playlist`) :

| Source | Candidats jamais vus sur V | dont cachés | Taux | Taux normal de la source (morceaux vus 2 fois ou plus) |
|---|---|---|---|---|
| album | 7 642 | 3 147 | **41 %** | 3 à 7 % |
| artiste | 1 855 | 830 | **45 %** | 4 à 5 % |
| deuxtours | 9 532 | 1 360 | 14 % | 4 à 6 % |
| vecteurs_propages | 56 | 29 | 52 % | 4 à 6 % |
| voisins, jumeaux, titre, cooc, suites, titre_passe2 | 0 | 0 | | |

Sur B : 44 % (album) et 55 % (artiste). Le reclasseur a une variable `freq` qui vaut exactement 0 pour ces morceaux : il a appris « fréquence nulle = presque sûrement caché », règle vraie en validation et fausse sur le vrai test (un morceau caché du test que l'entraînement n'a jamais vu n'est pas dans le catalogue, donc jamais proposé).

**Ce que ça invalide.** Les scores locaux des modèles à 7 et 8 sources (0,1992 ; 0,2017 ; V2 0,2002) sont gonflés d'environ 0,008. Le contrôle V2 ne pouvait pas le voir : V2 est fabriqué comme V. Les modèles à 2 et 3 sources (voisins, jumeaux, titre) ne sont pas touchés. Les essais de réglage du §6 bis restent comparables entre eux (même fuite des deux côtés), le post-traitement des œuvres aussi.

**La correction.** `banc.arbitre.table.retirer_jamais_vus` écarte ces candidats de toutes les tables (B, V, V2, test) et renumérote les rangs ; test `test_candidats_jamais_vus_retires` ; le script `arbitre_controle_fuite.py` affiche maintenant ce compte pour chaque fichier de candidats. Leçon : « sans fuite » doit se vérifier sur ce que les sources PROPOSENT, pas seulement sur ce qu'elles lisent ; et l'écart local → public d'un dépôt est le seul détecteur d'une fuite commune à V et V2.

## 5 ter. Décalage entre l'apprentissage et le test (validation adverse)
Outil de la session Socle (`python -m banc.depot_final adverse <table A> <table B>`) : un classifieur essaie de distinguer les lignes de la table d'apprentissage (B) de celles du test. Sur les tables propres : AUC 0,708 avec les 71 variables ; 0,666 sans les 8 variables `m_<source>` (meilleur score brut de la liste d'une source : +0,16 écart-type pour `m_voisins`, parce que les candidats du test sont calculés sur 8 % de playlists en plus) ; **0,504 sans les `m_` ni `freq`**. `freq` n'a aucun décalage de moyenne (−0,007 écart-type) : le classifieur ne reconnaît que ses valeurs discrètes (log d'un compte divisé par deux totaux différents), ce qu'un arbre du reclasseur ne peut pas exploiter de façon nuisible. Retirer les `m_` coûte 0,0004 [−0,0008 ; 0,0000] sur V : ils sont retirés du modèle recommandé.

Deuxième passage, sur `arbitre-d12` (table de notation V contre table du test, variables du modèle) : **0,766**, dont 76 % par `g_rec` (récence). Cause : la session Socle livre deux tables, `recence_validation` et `recence_test`, calculées chacune sur sa vue (corrélation 0,996, mais grilles de valeurs différentes). Correction : `recence_validation` pour tous les jeux. C'est sans fuite, puisque cette vue ne contient aucun morceau caché du test, et c'est la même fonction des deux côtés. **Résultat : 0,555.** Le reste est diffus et faible : `g_audio_homog`, `c_album`, `rang_relatif`, `conc_artistes`, tous sous 0,05 écart-type. `freq` est désormais log(1 + compte brut), même grille de valeurs partout (elle ne pèse plus que 5 % du classifieur adverse). La comparaison B contre test ne se lit pas telle quelle : garder 25 % des négatifs dans B décale les rangs de cette table (+0,11 écart-type sur `r_voisins`), sans rapport avec le test. Règle générale tirée de ces deux passages : **toute variable doit être la même fonction sur les deux jeux** (même table, même grille, pas de total propre à un jeu).

## 6. Les variables (34 au premier essai, 63 avec 7 sources et les paires) et leur poids dans le modèle
Familles : sources (pour chaque source : score normalisé `n_`, rang `r_`, absent `a_`, log du meilleur score de la liste `m_`, taille de la liste `c_` ; nombre de sources, somme des rangs réciproques), playlist (scénario, nombre de visibles, titre présent, place dans le fichier), morceau (fréquence, `popularity_rank`, vecteur présent, écart de fréquence aux visibles), artiste (part des visibles du même artiste / album, même artiste / album que le dernier visible, concentration), vecteurs (cosinus du vecteur Deezer du candidat avec les visibles : moyenne, maximum, dernier).

Part du gain des arbres (essai à 3 sources) : rang de `voisins` 31 %, score de `voisins` 15 %, rangs réciproques 4,3 %, **place dans le fichier 3,9 %**, écart de fréquence 3,6 %, part du même album 3,5 %, meilleur score de `voisins` 3,3 %, cosinus moyen 3,2 %, fréquence 3,2 %, cosinus maximum 3,1 %, meilleur score du titre 3,0 %, cosinus avec le dernier 2,1 %.

Famille « paires » (9 variables, `banc.arbitre.paires`, ajoutée à 16h) : le candidat face à CHAQUE morceau visible, dans les playlists que les sources ont le droit de lire : nombre de playlists communes rapporté aux fréquences (maximum, moyenne, avec le dernier visible), part des visibles qui partagent une playlist avec lui, et combien de fois il vient après un visible à 60 rangs au plus. 14 à 73 s pour une moitié de V.

Part du gain des arbres, modèle à 7 sources appris sur tout V : rangs réciproques 26,5 %, rang de `voisins` 16,4 %, rang de `cooc` 5,9 %, fréquence 4,7 %, part du même album 3,9 %, score de `voisins` 3,7 %, même album que le dernier visible 3,2 %, **place dans le fichier 2,3 %**, écart de fréquence 1,6 %, meilleur score de `suites` 1,6 %, cosinus maximum 1,6 %, cosinus moyen 1,4 %, puis les variables de paires (1,0 à 1,2 % chacune).

## 5 quater. Ce que rapporte chaque source (retraits)
Protocole : on retire les candidats que la source est seule à proposer, puis ses variables, et on recalcule `rrf` et `nb_sources` sans elle. On réentraîne sur 15 000 playlists de B et on note sur V entier. Repère, avec les 12 sources sur ces 15 000 playlists : 0,1998 (contre 0,2009 avec 30 000 : doubler B rend +0,0011).

| Source | Apport (avec − sans) [95 %] | Moitiés | Remarque |
|---|---|---|---|
| `deuxtours` | **+0,0018 [+0,0013 ; +0,0022]** | +0,0016 / +0,0020 | titre + 1 +0,0029 ; seule source récente qui compte |
| `artiste_vote` | +0,0003 [−0,0001 ; +0,0006] | +0,0001 / +0,0004 | dans le bruit |
| `titre_passe2` | +0,0003 [0,0000 ; +0,0006] | 0,0000 / +0,0006 | titre seul +0,0025 |
| `voisins_oeuvre` | +0,0001 [−0,0002 ; +0,0004] | −0,0002 / +0,0004 | rien |
| `vecteurs_propages` | +0,0001 [−0,0002 ; +0,0004] | −0,0001 / +0,0003 | rien |

Familles de variables, mêmes tables avec et sans : second passage de RC1 **+0,0009 [+0,0005 ; +0,0012]** ; signaux (votes d'artistes, récence, année, audio, artiste du titre, type de playlist) +0,0009 [+0,0005 ; +0,0014] ; contexte de liste (famille L de Y2) +0,0006 [+0,0002 ; +0,0009]. Le vote dense (famille N de Y2) est codé (`banc.arbitre.vote`) mais pas lancé : AUC 0,763 contre 0,792 pour `co_cond_moy`, corrélés à 0,88, et 1 h 30 de calcul.

**Plateau.** Avec 12 sources, le plafond du Recall@50 passe 0,41 ; nous en tirons 0,170. Les ajouts de la soirée rendent chacun entre +0,0003 et +0,0018. Ni les sources ni les réglages ne donnent de grand saut : il manque de l'information par couple (playlist, morceau), comme le dit le rapport Y2.

## 6 bis. Réglages essayés (7 sources, 63 variables, deux moitiés croisées de V)
Résultat attendu écrit au journal avant chaque essai. Règle d'adoption : +0,002, même sens sur les deux moitiés, sans perte sur « titre + 10 ».

| Essai | Score V | Écart au réglage de base [95 %] | Moitiés | Durée | Verdict |
|---|---|---|---|---|---|
| Base : lambdarank, 300 arbres, pas 0,08, troncature 60, 127 feuilles | 0,1989 | | | 356 s | référence |
| 700 arbres, pas 0,04 | 0,1996 | +0,0008 [+0,0004 ; +0,0011] | +0,0009 / +0,0006 | 776 s | réel mais sous le seuil : non adopté |
| Objectif binaire (classification simple) | 0,1984 | −0,0005 [−0,0011 ; 0,0000] | −0,0002 / −0,0008 | 203 s | lambdarank gardé ; le binaire est 40 % plus rapide |
| Troncature 100 | 0,1994 | +0,0005 [+0,0002 ; +0,0009] | +0,0006 / +0,0005 | 304 s | réel mais sous le seuil : non adopté |

Lecture : le modèle est peu sensible à ses réglages (tout tient dans ±0,001). Les gains sont dans les candidats et les variables, pas dans le réglage des arbres. Détail utile : le modèle binaire donne 10 % de son gain à la place de la playlist dans le fichier (contre 2,5 % pour lambdarank), parce qu'il doit comparer des playlists entre elles.

## 6 ter. Essais sur le modèle appris sur B (8 sources, noté sur V entier, base 0,2015)
| Essai | Score V | Écart à la base [95 %] | Verdict |
|---|---|---|---|
| + 16 variables de titre de la session Titres (famille, marché, forme de l'étiquette) | 0,2017 | +0,0001 [−0,0002 ; +0,0005] | non adopté ; titre + 1 : +0,0016, titre seul : −0,0006 ; 35 % de calcul en plus |
| Post-traitement « une seule version par œuvre » dans les 50 | 0,2003 | −0,0014 [−0,0016 ; −0,0011] | rejeté : 1,75 version en double par playlist en moyenne, et elles sont souvent justes |
| Le même + retirer les versions d'un morceau visible | 0,1998 | −0,0019 [−0,0022 ; −0,0016] | rejeté (−0,0045 de Recall sur « 25 au hasard ») |

La table des œuvres sert donc comme variables (part de la version dans son œuvre, nombre de versions, version d'un morceau visible), pas comme filtre.

## 7. Fichiers de dépôt écrits (rien n'est envoyé par cette session)
| Fichier (`C:\Users\Adem\deezer-cache\soumissions\`) | Contenu | Score V | V2 |
|---|---|---|---|
| `1518-melange-voisins-titre.csv` | mélange par scénario, voisins + titre | 0,1737 (croisé) | non contrôlé |
| `1543-arbitre-vt.csv` (déposé à 15h53 : **0,188 public**) | reclasseur appris sur tout V, voisins + titre ; mélange pour « titre seul » | 0,1821 (croisé) | non contrôlé |
| `1607-arbitre-s7.csv` | reclasseur appris sur tout V, 7 sources, 63 variables ; mélange pour « titre seul » | 0,1992 (croisé, gonflé par la fuite) | non contrôlé |
| `1641-arbitre-b8.csv` (déposé à 16h53 : **0,199 public, 1er**) | reclasseur appris sur 15 000 playlists de B, 8 sources, 71 variables ; mélange pour « titre seul » | 0,2017 (gonflé de 0,0054 par la fuite) | 0,2002 (gonflé) |
| `1728-arbitre-c8.csv` | le même, candidats « jamais vus » retirés | **0,1964** | **0,1954** |
| `1738-arbitre-c8m.csv` | le même, sans les variables `m_<source>` | **0,1961** | non regardé |
| `1758-arbitre-c8s.csv` | + 9 variables de signaux | 0,1970 | non regardé |
| `1831-arbitre-d12.csv` | `arbitre-d12`, signaux du test calculés avec `recence_test` (décalé) | 0,2009 | 0,1998 |
| `1838-arbitre-d12r.csv` | `arbitre-d12`, signaux du test recalculés avec la récence commune ; adverse 0,555 ; contrôle contre `1641` sans alerte | **0,2009** | **0,1998** |
| `2002-arbitre-f12.csv` | `arbitre-f12` ; adverse V contre test 0,543 ; contrôle contre `1641` sans alerte | **0,2012** | non regardé (jumeau `d12` : 0,1998) |
| `2044-arbitre-g12.csv` | `arbitre-g12` ; adverse 0,540 ; contrôle contre `1838` (0,204 au public) sans alerte | **0,2021** | non regardé |
| `2054-moyenne-g12-f12.csv` | moyenne des scores de `g12` et `f12` ; contrôle contre `1838` sans alerte | **0,2028** | **0,2023** |
| `2115-arbitre-g12b.csv` | `g12` appris sur B entier | 0,2025 | 0,2013 |
| **`2128-arbitre-final+f12.csv`** (candidat au dépôt final) | modèle appris sur B + V, moyenne avec `f12` | sans objet | **0,2026** |

Point d'entrée stable pour une chaîne extérieure (cascade du Mac d'Ethan) : `banc.arbitre.appliquer.scorer(decoupe, tables, modele)`. Entrée : des tables de candidats au format commun. Sortie : un classement au format commun. Les variables et le filtre « jamais vus » sont les mêmes qu'à l'apprentissage. Vérifié sur 61 playlists de V contre le classement de la chaîne : les 50 premiers sont identiques pour les 61 ; une seule playlist a des scores différents (jusqu'à 0,165), parce que les fichiers `album` et `artiste` ont été réécrits par la session Candidats après l'écriture de mes tables de V.

Avant chaque dépôt, contrôle de dérive entre la table d'apprentissage et celle du test (moyenne et part de valeurs vides de chaque variable, nombre de candidats, recouvrement avec `voisins`) : pour `1641-arbitre-b8.csv`, aucune part de vides ne diffère, plus gros écart de moyenne 0,11 écart-type (`m_voisins`, attendu : le test est calculé sur 8 % de playlists en plus).

## 8. Local contre public
| Dépôt | Local (V) | Public | Écart |
|---|---|---|---|
| 14h52 `1439-voisins.csv` (session Candidats) | 0,1702 | 0,176 | +0,006 |
| 15h53 `1543-arbitre-vt.csv` | 0,1821 | 0,188 | +0,006 |
| 16h53 `1641-arbitre-b8.csv` | 0,2017 (0,1964 sans la fuite) | 0,199 | −0,003 (+0,003 une fois la fuite retirée du score local) |
| 19h45 `1838-arbitre-d12r.csv` (déposé par la session principale) | 0,2009 | 0,204 | +0,003 |

Le gain entre deux dépôts se lit à ±0,003 près sur le classement public (écart-type simulé d'un gain sur 30 % du test : 0,0015).

## 9. Non fait, non vérifié
- Après 16h53, seul `1838-arbitre-d12r.csv` a été déposé (par la session principale, 19h45 : 0,204). La consigne d'Adem pour les suivants : pas de dépôt avant un grand saut, 0,25 sur V.
- Les tables de `arbitre-d12` ne sont pas toutes faites avec les mêmes fichiers `album` et `artiste`. Ceux de V et B datent d'avant leur réécriture sans fuite (les candidats « jamais vus » sont retirés de mon côté) ; ceux de V2 et du test, d'après (la liste est complétée par des morceaux valides). L'effet est petit (en partie le décalage de `c_album`). La reconstruction complète (`arbitre-e12`) est en file derrière les retraits.
- Les 0,003 qui manquent encore au dépôt de 16h53 après correction de la fuite ne sont pas expliqués (décalage des `m_`, ou bruit du classement public).
- Pas de modèle par groupe de scénarios de mon côté : la session Titres mesure des reclasseurs séparés par catégorie sur mes tables.
- Le modèle final (B + V) ne peut plus être noté sur V ; V2 a été regardé plusieurs fois au fil de la soirée pour choisir entre moyennes : son 0,2026 est un peu optimiste.

## 10. La nuit du 28 au 29 nov. : empilement, capacité, encodeur séquentiel
Toutes les mesures : sur V entier, modèle appris sur B entier (60 000 playlists, 10 % des négatifs), comparé au précédent avec les mêmes tables (mesure attribuable).

| Étape | V | Écart [95 %] | Moitiés | Verdict |
|---|---|---|---|---|
| `g12b` (12 sources, 109 variables) | 0,2025 | | | base |
| `h12` : 14 sources (+ `hf_copie`, `hf_cooc`) et empilement (`pile` : albums, époque, vecteurs top 3 / écart-type / fin, audio, rang dans l'artiste ; paires IDF et dérive ; titres `t_*`) | 0,2032 (V2 0,2028) | +0,0007 [+0,0003 ; +0,0011] | +0,0009 / +0,0005 | gardé |
| + i12 (ratio au 50e par source, profondeur `voisins_1000`, rrf pondéré) | 0,2032 | +0,0000 [−0,0003 ; +0,0003] | +0,0002 / −0,0001 | fermé |
| + `dot_deuxtours_b2` (Mac d'Ethan) | 0,2030 | −0,0002 [−0,0005 ; +0,0001] | | fermé |
| **Capacité `h12c`** : 255 feuilles, min 300, taux 0,05, 800 arbres | **0,2051** | **+0,0019 [+0,0015 ; +0,0022]** | +0,0018 / +0,0019 | gardé |
| 511 feuilles, min 500 (arrêté à 600 arbres) | 0,2048 | ≈ h12c | | fermé |
| **`h12cs` : h12c + `seq4`** (encodeur séquentiel GPU3, 4 colonnes), 1 000 arbres | **0,2065** | **+0,0014 [+0,0009 ; +0,0018]** | +0,0013 / +0,0014 | gardé |
| **`h12ct` : h12cs + als, ease (Mac de Titouan), ctr_c2, knn_emb (agents du PC)**, 1 400 arbres | **0,2076** | **+0,0012 [+0,0008 ; +0,0016]** | +0,0014 / +0,0010 | gardé |
| **`h12ct-final` : h12ct réappris sur B + V**, 1 610 arbres fixés d'avance (fichier `0612-arbitre-h12ct-final.csv`) | V2 **0,2076** | V2 : +0,0006 [+0,0001 ; +0,0011] sur h12ct (B seul) ; +0,0050 [+0,0042 ; +0,0058] sur 2128 | +0,0007 / +0,0005 | modèle final |
| `h12ct-final2` / `final3` : mêmes données, graines LightGBM et tirage de V +1 / +2 | V2 0,2076 / 0,2076 | +0,0000 / −0,0001 sur final ; moyenne avec final : V2 0,20869 contre 0,20867 (mesure de « Nouvelles bases ») | — | sans apport |
| **`h12ct-final-n2` : table B refaite avec un autre tirage des négatifs (`h12_pas1_n10_g7`, 13 min)** | V2 **0,2078** | +0,0002 [−0,0003 ; +0,0007] sur final ; +0,0008 [+0,0003 ; +0,0014] sur h12ct | — | pour la moyenne finale |
| Sélection gloutonne des 50 finaux dans le top 150 de h12ct, pénalité douce par artiste et album, λ par case (scénario × concentration des artistes), réglés sur V pair (`scripts/arbitre_glouton.py`) | V impair 0,2049 → 0,2051 | +0,0002 [−0,0001 ; +0,0004] (pénalités seules : −0,0001) ; toute pénalité uniforme fait perdre (artiste 0,05 : −0,0025) | — | fermé (borne basse ≤ 0) |

Ce que la nuit apprend :
- Les variables par couple venues d'ailleurs ne paient que si elles portent une information que les sources n'ont pas déjà. `dot_deuxtours_b2` (AUC 0,552 dans les rangs 1 à 50) ne rapporte rien ; `seq4` (AUC 0,587, appris sur l'ordre des playlists) rapporte +0,0014.
- La capacité (feuilles × arbres à petit pas) rapporte +0,0019 à 60 000 playlists ; au-delà de 255 feuilles, rien.
- Les variables de playlist calculées par jeu (quantiles, pentes) se trahissent à la validation adverse (0,645) : les grilles de valeurs diffèrent entre V et le test. Règle : une variable doit être la même fonction des deux côtés.
- Greffe des colonnes extérieures : `banc/arbitre/greffe.py` (jointure par couple, contrôle de couverture, adverse colonne par colonne) ; un fichier encore en cours de téléchargement se lit comme corrompu : écrire dans un fichier provisoire puis renommer.

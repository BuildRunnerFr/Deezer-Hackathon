# BLO1 · Pourquoi les playlists ratent : causes racines chiffrées, et deux correctifs essayés

29 nov. 2026, nuit (session « blocages », Opus). Décision débloquée : sur quelle cause d'échec mettre la fin du hack, et laquelle abandonner. Tout est mesuré sur V (14 000 playlists) avec la sortie actuelle `arbitre-h12` (0,2032) ; V2 n'a pas été lu. Lecture seule du dépôt et du cache. Scripts et sorties (`*.txt`) dans `E:\Hack Deezer\data\_scratch\blocages\`, lancés depuis `track2` par `uv run --no-sync python -X utf8 ../data/_scratch/blocages/<script>`.

Mots utilisés :
- **caché** : morceau de la suite à retrouver ; **visible** : morceau donné au départ ;
- **nos 50** : nos propositions ; **les 200** : les 200 premiers candidats de h12 (son classement écrit) ;
- **sources** : les 14 générateurs de candidats que lit h12 (300 morceaux chacun au plus) ; **union** : tout ce qu'elles proposent ensemble ;
- **vue** : les playlists que les sources ont le droit de lire (sans fuite) ;
- **point** : 0,001 de score total (moyenne harmonique du NDCG@50 moyen et du Recall@50 moyen) ;
- **borne haute** : le gain si la cause était corrigée parfaitement, en trichant avec la réponse ; elle donne la taille du gisement, pas un gain atteignable ;
- **AUC** : chance qu'un cas positif ait une valeur plus haute qu'un négatif (0,50 = l'indice n'apprend rien) ; **AUC interne** : la même chose entre cachés et non-cachés d'une même playlist ;
- **lift** : nombre de playlists communes à deux artistes, divisé par ce que le hasard donnerait (1 = aucun lien) ;
- **paires / impaires** : on règle sur les playlists de numéro pair de V et on juge sur les impaires ; l'intervalle à 95 % vient de `banc.comparer.comparer` (tirages appariés des mêmes playlists).

## Réponse courte
Version simple : on croyait avoir huit pannes différentes. Il y en a surtout une : **la suite de la playlist change de scène**. Elle part vers des artistes, une époque ou une langue que les morceaux visibles n'annoncent presque pas. Nos sources cherchent « ce qui va avec le début », donc elles ne proposent pas ces morceaux, et aucun tri ne peut remonter un morceau absent de la liste. La seconde panne, le tri lui-même, est réelle mais déjà étudiée à fond (RC1, Y2) ; un nouveau réordonnancement sans apprentissage ne la desserre pas.

| Cause (définition de la page) | Playlists de V | Score moyen | Points en jeu, borne haute | Cause racine | Correctif mesuré sur les impaires |
|---|---|---|---|---|---|
| Artistes absents | 2 057 | 0,041 | **+84,7** (cachés insérés) ; +15,9 si l'on connaissait seulement les artistes | Lien trop faible avec les visibles : lift 2,9 contre 19,2 pour les trouvés, genre Spotify différent (cosinus médian 0,00 contre 0,47). Aucune donnée interne ni externe ne les relie mieux que le vote d'artistes. | Compléter avec les artistes suivants du vote ou `voisins_1000` : **+0,0000** (réglage à 0 partout ; forcé à 2 places : −0,0033) |
| Mal classé | 1 938 | 0,239 | **+44,0** (tri parfait des 200) | Les cachés des rangs 51-200 sont les jumeaux des faux positifs (RC1, Y2) ; l'empilement d'un même artiste n'est pas en cause (justesse plate selon la place dans l'artiste). | Tri glouton anti-empilement réglé par classe : **−0,0005 [−0,0007 ; −0,0002]** |
| Fourre-tout | 1 482 | 0,186 | +35,0 (tri parfait de l'union) ; +18,5 dans les 200 | Ici l'empilement coûte (justesse du 2e morceau d'un même artiste dans les 10 premiers : 6,8 % contre 22,0 % pour le 1er), mais l'étiquette se lit mal avant de répondre (AUC 0,73 par la variété des visibles). | Même tri glouton : nul sur la classe « éclectique » (0,1945 → 0,1943) |
| Introuvable | 828 | 0,114 | +32,6 | Morceaux qu'aucune playlist de la vue ne contient. Hors d'atteinte par construction. | Non tenté |
| Mauvaise époque | 1 425 | 0,086 | +28,1 (union) ; **−0,4 en connaissant l'époque exacte des cachés** | Variable juste et utilisée ; la suite change d'époque : pour 73 % des étiquetées, les visibles sont déjà à plus de 8 ans des cachés. Les cachés de la bonne époque ne sont pas dans les 200 (12,6 %). | Non tenté (borne négative) |
| Mauvais marché | 1 327 | 0,095 | +24,2 (union) ; **−0,8 en connaissant le marché des cachés** | Même dérive : pour 74 % des étiquetées, le marché des visibles n'est pas celui des cachés (surtout français ↔ anglophone). Se prévoit bien (AUC 0,79 par la faible confiance du marché des visibles), mais les bons morceaux manquent aux candidats. | Non tenté (borne négative) |
| Indice trop maigre | 845 | 0,102 | +14,9 (union) | Titre seul ou titre + 1 morceau, titre passe-partout ou rare : déjà au plafond de 2018 (RC3). | Non tenté |
| Aucune règle | 7 029 | 0,230 | +176,2 (union) ; +97,4 dans les 200 | Le gros du score : playlists « normales » où tri et sources ratent un peu partout. | — |

Les étiquettes se recouvrent (tableau plus bas) : les bornes ne s'additionnent pas.

**À faire de cette nuit [supposé]** : ne plus chercher de règle de complétion ni de réordonnancement à la main sur ces causes. Le seul gisement non épuisé est une information neuve sur la personne ou le moment (voir « artistes absents », point 4), que le jeu ne contient pas. Ce qui reste côté tri passe par le réapprentissage (familles de RC1 et greffes en cours sur les Mac), pas par une règle posée après h12.

## 1. La classification refaite sur h12
Script `b1_classer.py` (sortie `b1_classer.txt` ; données `b1_caches.npz`, `b1_playlists.parquet`). Pic 0,96 Go, sous verrou « lourd » de 1,5 Go.
- **Définitions** : celles de `data\_scratch\page-ratees\preparer.py`, qui a produit la page (d12, 700 playlists à score 0 tirées sur 1 311). Je les applique à h12 et aux 14 000 playlists, avec les 14 sources de h12 (`deuxtours_b2` au lieu de `deuxtours`). Seule adaptation : « mal classé » compte les cachés présents dans l'union mais absents de nos 50 (sur une playlist à 0, c'est la définition de la page).
  - mal classé : au moins la moitié des cachés sont dans l'union mais hors de nos 50 ;
  - artistes absents : plus de la moitié des cachés d'artiste connu ont un artiste ni visible, ni dans nos 50, ni chez aucun candidat des 14 sources ;
  - introuvable : au moins un tiers des cachés n'apparaissent dans aucune playlist de la vue ;
  - indice trop maigre : titre seul ou titre + 1, et titre passe-partout, rare (famille « petite » ou « inconnue ») ou sans signal ;
  - fourre-tout : au moins 5 cachés, et au moins 90 % d'artistes distincts ;
  - mauvaise époque : époque médiane des cachés à plus de 8 ans de celle de nos 50 (colonne `epoque_validation`) ;
  - mauvais marché : marché majoritaire des cachés différent de celui de nos 50, avec au moins 40 % des cachés dans ce marché (`titres\marche_morceaux_V.npy`).
- **Comptes** : 1 272 playlists à 0 avec h12 (1 311 avec d12). Sur ces playlists à 0 : artistes absents 717, mauvais marché 325, mauvaise époque 320, indice maigre 245, introuvable 219, fourre-tout 215, aucune règle 212, mal classé 47. La page en montrait 384, 168, 254, 125, 121, 121, 120 et 36 sur ses 700 : mêmes proportions.
- **Où sont les cachés** (part du Recall moyen, chaque playlist pesant 1) :

  | Place du caché | Cachés | Points de Recall |
  |---|---|---|
  | Trouvé (dans nos 50) | 131 134 | 17,20 |
  | Dans les 200 de h12, rangs 51 à 200 | 133 426 | 14,11 |
  | Dans l'union, hors des 200 | 164 757 | 16,01 |
  | Introuvable (aucune playlist de la vue) | 72 344 | 7,30 |
  | Hors sources, artiste présent (visible ou chez un candidat) | 257 960 | 23,53 |
  | Hors sources, artiste absent partout | 244 888 | 21,85 |

- **Points en jeu** (script `b2_points.py`, sortie `b2_points.txt`). Pour chaque étiquette, on refait les 50 des seules playlists qui la portent, puis on recalcule le score de V entier. Les corrections simulées :
  - « tri 200 » : les cachés des 200 passent devant ;
  - « union » : tout caché présent dans une source passe devant ;
  - « insertion » : les cachés d'artistes absents (atteignables) passent devant ;
  - « artistes connus » : les 25 dernières places reçoivent les morceaux les plus fréquents des artistes absents, à tour de rôle (on connaît les artistes, pas les titres) ;
  - « époque » ou « marché » : les candidats des 200 de la bonne époque (à 8 ans au plus de la médiane des cachés) ou du bon marché passent devant.
  - Appliquées à toutes les playlists : tri 200 +182,5 ; union +336,7 ; insertion des absents +245,0 ; artistes connus +37,1 ; introuvables +89,7 ; époque connue −5,6 ; marché connu −7,9.
- **Recouvrement** (`b7_cascades.py`) : 34 % des « mauvaise époque » et 41 % des « mauvais marché » sont aussi « artistes absents » ; 45 % des « indice maigre » aussi. Dans les playlists « époque », 62 % des cachés sont hors de toute source (36 % d'artiste absent) ; dans « marché », 63 % (40 %).

## 2. Causes racines
### Artistes absents (b4_artistes.py, sortie `b4_artistes.txt`)
1. **L'artiste existe** : 97,3 % des cachés d'artiste absent ont un artiste présent dans la vue ; leur morceau est dans 52 playlists en médiane (trouvés : 409), et 64 % sont dans au moins 20 playlists. Ce ne sont donc pas des inconnus. Ils pèsent 28,2 % des cachés (38 330 introuvables compris).
2. **Il est lié aux visibles, mais faiblement.**
   - Cooccurrence d'artistes (300 playlists étiquetées, 12 902 cachés) : 53 playlists communes en médiane avec les artistes visibles, lift 2,9 ; 12 % n'ont aucune playlist commune. Pour les trouvés : 1 674 playlists communes, lift 19,2.
   - Vote d'artistes (`votes_artistes`, 500 voisines, 300 artistes) : l'artiste n'y figure que pour 13,0 % des cachés absents, jamais dans les 20 premiers, rang médian 182. Pour les trouvés : 99,0 % et rang médian 7.
   - Même album qu'un visible (compilation) : 0,2 %.
   - Genres Spotify (données externes, `banc.externe`) : 76 % de ces artistes ont des genres rattachés, mais le cosinus avec le profil des visibles est de 0,00 en médiane (3,3 % au-dessus de 0,5). Pour les trouvés : 0,47 (48 % au-dessus de 0,5). La suite change bien de genre musical.
3. **Pourquoi aucune source ne les propose** : chaque source donne 300 morceaux, et ces 300 places vont d'abord aux artistes fortement liés (lift 19). Un artiste de lift 3, classé vers le 180e artiste du vote, n'a aucune chance d'y entrer. Les sources que h12 n'utilise pas ne les rattrapent pas : `voisins_1000` (rangs 301 à 1 000) en propose 3,8 %, soit +1,02 point de Recall sur V ; `deuxtours` 0,9 % ; `als` 0,5 % ; `cooc_pleine` 0,4 %.
4. **Quelle donnée externe les relierait** : pas un graphe d'artistes de plus. A4 a déjà branché 5 graphes externes (playlists Zenodo, Deezer HF, genres, classements, featurings) : +0,003 ± 0,006 artiste sur 5. Ici, même les genres disent « autre scène ». Ce qui relie ces artistes au début, c'est la personne qui fait la playlist ou le moment où elle l'allonge. Il faudrait : (a) les autres playlists ou l'historique d'écoute du même utilisateur (identifiant d'auteur), (b) la date de chaque ajout, croisée avec les classements du pays à cette date. Ni l'un ni l'autre n'est dans le jeu (colonnes de `cache\playlists_train.parquet` : identifiant, titre, nombre de morceaux, d'artistes et d'albums, favoris, longueur ; aucun auteur ni date) [vérifié sur les colonnes]. La cohorte « tubes du marché et de l'époque » a déjà été mesurée à +0,72 point de Recall hors union (`etat/candidats.md`).

### Mal classé (b5_mal_classe.py, sortie `b5_mal_classe.txt`)
- Dans les playlists « mal classé », 30,1 % des cachés sont aux rangs 51-200 et 27,3 % dans l'union hors des 200 (`b7_cascades.txt`). La justesse des rangs 51-100 y vaut 18,9 %, presque celle des rangs 26-50 (21,8 %) : il n'y a pas de marche à franchir, seulement des jumeaux à départager, comme le disent RC1 et Y2.
- **Hypothèse testée et écartée : l'empilement d'un même artiste.** h12 note chaque candidat seul : il ne voit pas qu'il a déjà placé 4 morceaux du même artiste. Pourtant, à rang égal, la justesse ne baisse pas avec la place du candidat dans son artiste. Sur V entier, rangs 1 à 10 : 27,8 % pour le 1er morceau d'un artiste, 28,1 % pour le 2e, 34,7 % du 5e au 8e. Rangs 26 à 50 : 13,6 % ; 13,5 % ; 13,7 %. Nos 50 ne sont pas plus concentrés que la suite (part du premier artiste : 0,14 contre 0,12 ; 0,16 et 0,16 pour les « mal classé »).

### Fourre-tout (même script)
- C'est le seul endroit où l'empilement coûte. Rangs 1 à 10 : 22,0 % de justesse pour le 1er morceau d'un artiste, 6,8 % pour le 2e, 2,2 % du 5e au 8e.
- Mais l'étiquette se définit avec la réponse. Avant de répondre, on ne la reconnaît qu'à moitié : AUC 0,73 par la variété des artistes visibles (`b6_previsible.py`). Le correctif ci-dessous l'a vérifié : la classe « visibles éclectiques » ne gagne rien.
- Les fourre-tout ont aussi 28,8 % de cachés d'artiste absent : une suite où chaque morceau a son artiste, que rien ne relie au début.

### Mauvaise époque (b3_epoque_marche.py, sortie `b3_epoque_marche.txt`)
- **La variable n'est pas fausse.** Si l'on recalcule l'étiquette avec l'année de sortie (métadonnée directe, connue pour 49 % des cachés), l'écart de plus de 8 ans tient pour 70 % des playlists datables. L'époque estimée s'écarte de l'année de sortie de 5,6 ans en médiane sur ces cachés (3,1 ans ailleurs) : bruit réel, mais il n'explique pas l'étiquette.
- **Elle n'est pas absente** : h12 a `h_ep_ecart` et `h_ep_z` (écart du candidat à l'époque des visibles), et `g_annee_ecart`.
- **Elle est bien utilisée : c'est la playlist qui change d'époque.** Sur 1 139 étiquetées avec visibles, 833 (73 %) ont des visibles déjà à plus de 8 ans des cachés ; nos 50 y suivent les visibles (1,7 an d'écart médian). Seulement 126 (11 %) ont des visibles à moins de 4 ans des cachés et des 50 qui s'en écartent (8,8 ans) : là, le tri se trompe vraiment. Hors étiquette : visibles à 1,3 an des cachés en médiane.
- Dans ces playlists, coller à l'époque des visibles est même trompeur : AUC interne dans les 200 de 0,466 (0,535 ailleurs). Et connaître l'époque exacte des cachés ne sert pas, car leurs bons morceaux ne sont pas dans les 200 (12,6 % des cachés, contre 28,0 % ailleurs) : réordonner les 200 par la bonne époque fait −0,4 point.
- Titre seul étiqueté (286) : le titre ne donne une année que pour 1 % d'entre eux.
- L'étiquette se reconnaît un peu d'avance : AUC 0,68 par la dispersion d'époque des visibles (`b6_previsible.py`).

### Mauvais marché (même script)
- **La variable n'est pas absente** : 100 % des cachés et des candidats ont une répartition de marché (`marche_morceaux_V`).
- **Mais elle est à moitié branchée dans h12** : la variable de couple `t_accord_marche` n'existe que pour les candidats de la source `titre` (jointure à gauche dans `banc/arbitre/table.py`), soit 34,0 % des 200. Ce n'est pourtant pas la cause : l'accord avec le marché des visibles a une AUC interne de 0,499 dans les playlists non étiquetées (il n'apprend rien que la cooccurrence ne sache déjà) et de 0,462 dans les étiquetées (il trompe).
- **La cause est la dérive** : dans 74 % des 1 015 étiquetées avec visibles, le marché des visibles n'est pas celui des cachés (93 % d'accord ailleurs). Les couples les plus fréquents : cachés français et nos 50 anglophones (475), l'inverse (336), cachés brésiliens et nos 50 anglophones (80). Nos 50 suivent les visibles (même marché dans 67,6 % des cas). Le marché des visibles y est peu tranché (confiance médiane 0,47 contre 0,76) : ce sont des playlists bilingues dont la langue dominante bascule.
- Elle se prévoit bien (AUC 0,79 par la faible confiance du marché des visibles), mais connaître le marché exact des cachés et réordonner les 200 fait −0,8 point : là encore, les bons morceaux ne sont pas dans les 200 (13,4 % des cachés).

### Indice trop maigre (non refait, voir RC3)
845 playlists, score 0,102. Borne +14,9 points par l'union, +7,1 dans les 200. RC3 a montré que le titre seul est au plafond des meilleures équipes de 2018. 40 % de leurs cachés sont d'artiste absent (`b7_cascades.txt`).

## 3. Les deux correctifs prototypés
Les deux causes qui ont le plus de points en jeu sont « artistes absents » (+84,7) et « mal classé » (+44,0). Les deux prototypes n'apprennent rien de lourd : ils partent des 200 de h12.

### Prototype 1 : compléter avec des artistes neufs (p1_artistes_neufs.py, sortie `p1_artistes_neufs.txt`)
- Deux réserves, hors des 200 de h12 et hors des visibles :
  - « vote » : les artistes de `votes_artistes` sans aucun morceau dans les 200, avec pour chacun son morceau le plus fréquent ;
  - « v1000 » : `voisins_1000` aux rangs 301 à 1 000.
- On remplace les r dernières places des 50 (r = 2, 5, 10 ou 20). La réserve et r sont choisis par classe (scénario × variété des visibles, 14 classes) sur les paires.
- **Justesse des réserves : 1,5 % (vote) et 1,9 % (v1000) dans leurs 5 premiers, contre 12,4 % pour les places 41 à 50 de h12.** Un morceau neuf rapporte 6 à 8 fois moins que celui qu'il chasse.
- Résultat : sur les paires, aucune classe ne gagne, donc r = 0 partout ; sur les impaires, **+0,0000 [+0,0000 ; +0,0000]**. Forcé sans réglage : r = 2 coûte −0,0033 (vote et v1000), r = 5 −0,0086 et −0,0083, r = 10 −0,0179 et −0,0172 (différences ponctuelles, sans intervalle).
- Pic 1,30 Go sous verrou de 1,5 Go.

### Prototype 2 : tri glouton anti-empilement (p2_diversite.py, sortie `p2_diversite.txt`)
- Score de h12 centré-réduit par playlist, puis on remplit les 50 places une à une avec : score − λ·log(1 + morceaux du même artiste déjà placés) − μ·log(1 + morceaux du même album déjà placés). λ va de −0,3 à 1,5 et μ de 0 à 1, réglés par classe de variété des visibles (5 classes) sur les paires. Contrôle : λ = μ = 0 redonne 0,2032.
- Gains sur les paires : +0,00000 à +0,00006 par classe, sous le bruit. Ils ne tiennent pas sur les impaires : 0,2005 → 0,2000, soit **−0,0005 [−0,0007 ; −0,0002]** (h12 meilleur). Seul « 10 morceaux » gagne (+0,0001) ; « 25 au hasard » perd le plus (−0,0010).
- Cohérent avec S1 (plafond par artiste : −0,0006) et avec la justesse plate selon la place dans l'artiste (§ 2).

## Pièges et limites
- Les étiquettes et les bornes utilisent la réponse : ce sont des diagnostics, pas des gains atteignables. Le passage à la vraie réponse est le prototype, mesuré sur les impaires.
- Deux corrections simulées font une hypothèse arbitraire : « artistes connus » (25 places, 25 morceaux par artiste) et « époque » (seuil de 8 ans, celui de l'étiquette). Je n'ai pas essayé d'autres seuils [non vérifié].
- La cooccurrence d'artistes (§ 2) repose sur 300 playlists étiquetées tirées au hasard (graine 1), hors titre seul ; les genres sur 3 000.
- V sert déjà aux réglages de h12 ; V2 n'a pas été lu.
- **Mémoire** : `b4_artistes.py` a atteint 2,5 Go pendant la lecture des genres Spotify (`externe.tables_artistes`), au-dessus des 1,5 Go réservés, sans incident. `b1`, `b4` et `p1` ont tourné sous verrou. `b2`, `b3`, `b5`, `b6`, `b7` et `p2` ont tourné sans verrou, et leur pic n'a pas été mesuré [non vérifié] ; ils ne lisent que le classement de h12 (2,8 M lignes) et des colonnes du cache.
- Rien n'a été commité ; aucune donnée n'est entrée dans le dépôt (prédictions des prototypes : `p1_pred_V_impaires.npy` et `p2_pred_V_impaires.npy`, dans `data\_scratch\blocages\`, hors git).

## Rejouer (depuis `track2`, dans l'ordre)
`b1_classer.py` (écrit `b1_caches.npz`, `b1_playlists.parquet`), puis dans n'importe quel ordre : `b2_points.py`, `b3_epoque_marche.py`, `b4_artistes.py`, `b5_mal_classe.py`, `b6_previsible.py`, `b7_cascades.py`, `p1_artistes_neufs.py`, `p2_diversite.py`. Durées : 1 à 3 minutes chacun, sauf `b4` (environ 10 minutes, dont l'attente du verrou).

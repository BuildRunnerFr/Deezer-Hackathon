# AUD1 · Audit de nuit du track 2 (29 nov., 00h15 à 01h00)

Décision que cet audit débloque : faut-il déposer cette nuit, et sur quoi mettre les heures restantes.
Lecture seule du code. Rien n'a été modifié dans `track2/src`, rien n'a été commité. Les scripts et leurs sorties sont dans `data\_scratch\audit\` (`aN_*.py`, `aN_sortie.txt`), à lancer depuis `track2` par `uv run --no-sync python -X utf8 ../data/_scratch/audit/<script>`. Mémoire au plus haut : 1,36 Go (a1).

Quelques mots, expliqués une fois :
- **V, V2, B** : trois jeux de playlists du train, masquées comme le test. B sert à apprendre le reclasseur, V à régler, V2 seulement à confirmer.
- **Reclasseur** : le modèle LightGBM (des arbres de décision ajoutés un à un) qui trie les candidats de chaque playlist.
- **Mélange** : la moyenne des notes de plusieurs reclasseurs, centrées-réduites dans chaque playlist (on retire la moyenne, puis on divise par l'écart-type).
- **Écart apparié [intervalle à 95 %]** : la différence entre deux modèles notés sur les mêmes playlists. Si l'intervalle contient 0, on ne sait pas lequel est le meilleur.
- **Validation adverse** : un classifieur essaie de deviner si une ligne vient de V ou du test. Une AUC (aire sous la courbe) de 0,5 veut dire qu'il n'y arrive pas, donc que les deux jeux se ressemblent.
- **Fuite** : une information sur les morceaux cachés qui existe en validation mais pas au test. Elle gonfle le score local sans rien rapporter au public.

## En une image
Les chiffres de la nuit sont justes, au cinquième chiffre près. Aucune fuite nouvelle ne coûte quelque chose de mesurable. Mais le meilleur candidat de la nuit (h12 + f12) ne passe pas la règle de dépôt : il bat le fichier de 21h53 de +0,00076 sur V2, et la règle demande +0,001. Le greffon i12 n'a rien apporté (+0,0000). Le vrai levier restant est connu depuis ML1 et n'a pas été appliqué à h12 : plus de négatifs, plus d'arbres, et V ajouté à l'apprentissage.

## Erreurs et écarts trouvés (du plus coûteux au moins coûteux)

1. **h12 + f12 ne remplit pas la règle de dépôt de nuit** (« battre 21h53 d'au moins +0,001 sur V et sur V2 », `docs/decisions.md`). Sur V2 : **+0,00076 [+0,00038 ; +0,00113]** contre `2128-arbitre-final+f12` (a3). Sur V, la comparaison n'existe pas, puisque le fichier de 21h53 a appris sur V. Les fichiers `0007-arbitre-h12.csv` et `0027-arbitre-h12i.csv` (h12 seul, V2 0,2028, soit +0,0002) passent encore moins la règle. Coût d'un dépôt fait quand même : un dépôt horaire, pour un gain attendu d'environ +0,0008 au public, plus petit que l'arrondi affiché (0,206).
2. **i12 n'apporte rien : 0,2032 contre 0,2032, +0,0000 [−0,0003 ; +0,0003]** (`arbitre/journal_chaine_h12i.txt`, ligne « contre arbitre-h12 »). L'attendu était de +0,0005 à +0,0015. `i_rrf_pondere` prend 39,6 % du gain du modèle, mais il ne fait que remplacer `l_rang_rrf` (de 49,6 % à 20,3 %) : c'est le même signal sous un autre nom. Coût : une chaîne entière (environ 25 min de machine et le verrou) pour zéro.
3. **V2 a été lu avant V à 00h03.** Le journal (`deezer-cache\journal\experiences.jsonl`) montre les trois mélanges h12 notés sur V2 à 00:03, et sur V à 00:04 et 00:05. L'ordre du protocole est à l'envers : on choisit sur V, puis on confirme une fois sur V2. Coût mesuré ici : presque nul (point 5 plus bas). Le risque est ailleurs : V et V2 ne s'accordent pas sur g12b. Sur V, h12 + f12 + g12b gagne (0,2039 contre 0,2037). Sur V2, il perd **−0,00028 [−0,00057 ; +0,00002]** (a3). Sur V impair, il fait **+0,00021 [−0,00005 ; +0,00046]** (a6). Ajouter g12b ne se décide donc pas sur ces données. Quand le choix se fait sur V2, c'est V2 qui règle.
4. **`melange_scenarios.py` : les poids par scénario apprennent du bruit.** Réglés sur V pair, notés sur V impair (a6) : poids communs **+0,00057 [+0,00029 ; +0,00083]** sur h12 + f12 à égalité ; poids par scénario +0,00041 [+0,00007 ; +0,00072] ; par scénario moins commun **−0,00015 [−0,00042 ; +0,00011]**. Avec 36 poids pour environ 700 playlists par scénario et par moitié, la version par scénario fait moins bien. Il faut garder les poids communs. Le script n'a pas de bogue de calcul : la montée par coordonnées (on essaie chaque poids d'une grille, un modèle à la fois) ne compare chaque scénario qu'à sa propre ligne de poids, ce qui est juste. Deux défauts quand même. (a) La ligne « V » qu'il écrit (0,2042) contient la moitié qui a servi au réglage : seule « impaires » compte. (b) Rien dans le code n'empêche un modèle appris sur V d'entrer ; la règle n'est écrite que dans le commentaire d'en-tête.
5. **Fuite par les ex æquo dans `l_rang_rrf`, la première variable du modèle (réelle, coût nul).** `contexte.calculer` classe par `rrf` avec `rank("ordinal")`. Deux candidats de même `rrf` sont donc départagés par l'ordre des lignes, et `union.py` trie les lignes par `track_idx`, le rang de fréquence dans le train complet, cachés compris (RC2 §1). Mesuré sur 2 500 playlists de V pair (a7) : 57,3 % des lignes sont dans un groupe d'ex æquo, et l'ordre suit `track_idx` dans 100 % des cas. Le premier du groupe est caché dans 0,69 % des cas, les suivants dans 0,55 %. Mais si l'on redistribue ces rangs au hasard, le score ne bouge pas : **+0,00000 [0 ; 0]**. Ces ex æquo sont tous en queue de liste (taux de cachés 0,6 % contre 4,1 % hors groupe), loin des 50 premiers. Même mécanisme, non mesuré, dans `l_art_rang` et dans `h_rang_artiste` (`pile.py:48`, `rank("ordinal")` par artiste).
6. **La validation adverse « 0,501 » ne porte que sur i12.** Ce chiffre n'est écrit dans aucun fichier (recherche sur tout le dépôt) : non vérifié à la source. Rejouée (a2), les 9 variables i12 seules donnent **0,503** : la phrase est juste pour elles. Le modèle entier (162 variables), lui, donne **0,717**. Le décalage vient des variables de titre `t_*`, réintégrées dans h12 sans mesure adverse. Pour un même titre, les comptes du test sont 3,4 % plus hauts que sur V dans 98 % des 1 211 titres communs : le corpus du test est le train complet, plus grand que la vue de validation (a4). Au niveau d'une playlist, les variables de titre séparent V du test à 0,706, mais V de V2 et B de V à 0,503. **Coût au test : nul.** Si l'on applique le décalage (comptes × 1,034) à V et qu'on relit h12, l'écart est de +0,00002 [−0,00001 ; +0,00005] (a5). Les `t_*` ne pèsent que 1,4 % du gain de h12. À retenir : un seuil adverse à 0,52 sur le modèle entier aurait dû bloquer h12. Il faut soit recaler les comptes de titre (rang dans leur propre jeu), soit noter le test adverse par famille.
7. **Petit défaut de cohérence : le classement du test de `d12`** (18h31) n'est pas exactement celui du fichier corrigé `d12r` : 49,5 morceaux sur 50 en commun (a6). Or `d12` reçoit un poids de 0,25 dans les poids communs de `melange_scenarios.json`. Il faut refaire son classement du test, ou retirer `d12` du mélange (coût : moins de 0,0001, non mesuré).

## Les cinq vérifications demandées

**1. Chiffres de 00h05 : tous justes** (a1, mêmes fonctions que `arbitre_moyenne.py`, aucune liste complétée par le repli).

| | V annoncé | V rejoué | V2 annoncé | V2 rejoué |
|---|---|---|---|---|
| h12 | 0,2032 | 0,20322 | 0,2028 | 0,20279 |
| h12 + f12 | 0,2037 | 0,20370 | 0,2034 | 0,20335 |
| h12 + f12 + g12b | 0,2039 | 0,20387 | 0,2031 | 0,20307 |

Contrôle : g12b + f12 + g12 donne 0,20332 sur V et 0,20232 sur V2, comme `etat/arbitre.md` (0,2033 et 0,2023).

**2. Paquet i12.**
- Fuite : je n'en trouve aucune. Toutes ses variables se calculent à partir des fichiers de sources déjà utilisés (score et rang par source, `voisins_1000` sur la même vue que `voisins`) : aucun nouveau canal ne mène aux cachés. Contre-épreuve (a2) : chaque variable i12 sépare cachés et non-cachés pareil sur V et sur B (par exemple `i_ratio50_voisins` 0,683 contre 0,679, `i_rrf_pondere` 0,790 contre 0,791). Une fuite propre à V se verrait comme un écart entre les deux. B contre V tiré comme B (tous les positifs, 10 % des négatifs), 162 variables : **0,503**. Le décalage entre l'apprentissage et la validation est nul.
- `i_ratio50` : `last()` sur `rang <= 50` suppose les fichiers triés par (playlist, rang). Vérifié sur les 6 sources de V (a1/terminal) : triés, aucun score nul ou négatif, donc pas de division par zéro.
- Poids de `i_rrf_pondere` : ce sont bien 14 scores mesurés sur V (`i12.py`, `POIDS`). La contamination est négligeable : 14 nombres agrégés sur 14 000 playlists, aucun renseignement playlist par playlist, et un modèle appris sur B qui peut les recombiner librement. Le vrai problème est l'inutilité (erreur 2), pas la fuite.
- Les `i_q_m_*` et `i_pente_*` sont bien retirés du modèle (`--sans-colonnes` de la commande h12i). C'est sage : un quantile calculé dans son propre jeu efface le décalage adverse sans dire s'il est juste.

**3. `melange_scenarios.py`** : voir l'erreur 4. Le surapprentissage par scénario est réel (−0,00015 contre les poids communs). La version commune tient sur V impair (+0,00057). Elle n'a pas encore été regardée sur V2 : à faire une seule fois, après réglage sur V entier.

**4. Modèle appris sur V dans un mélange noté sur V : aucun cas trouvé.**
- `arbitre-final` (B + V) n'a pas de classement de V (`arbitre/` ne contient que ses classements de V2 et du test).
- `b240`, `b240g` et `b240p` (Mac d'Ethan) sont appris sur les plis B2a à B2d (ticket #21, ÉTATS 39, 52, 70). Les quatre plis et B n'ont aucune playlist en commun avec V ni avec V2 (vérifié par `cache.charger_decoupe(...).lignes`).
- Les trieurs GPU1 appris sur V pair n'entrent dans aucun mélange (absents de `EXTERNES` dans `arbitre_moyenne.py`, ainsi que de la liste des modèles de `melange_scenarios`). `deuxtours` est appris sur A seul pour V, B et V2.
- **Risque qui arrive** : les ordres M2 (#29, ORDRE 1) et ORDRE 41 (#21) choisissent le nombre d'arbres sur V pair. Un tel modèle ne doit être jugé que sur V impair, jamais par `arbitre_moyenne.py` sur V entier.

**5. Regards sur V2 : au moins 19 par l'Arbitre, dont 10 mélanges depuis 20h53.** Le journal compte 15 notes sur V2 (b8, b8 hybride, c8, c8 hybride, d12, trois mélanges à 20:53, trois à 21:16, final + f12, trois à 00:03). S'y ajoutent 3 lignes « seul » que `arbitre_moyenne.py` affiche sans les écrire au journal (g12, g12b, h12), plus 1 regard de la session Titres. Le Mac mini note aussi V2 (`mac_mini_m1.py`, #29) : nombre non vérifié. Biais du gagnant mesuré (a3 : on choisit le meilleur sur une moitié de V2 tirée au hasard, 2 000 fois, et on regarde son gain sur l'autre moitié) : **+0,00003** pour le choix de 00h03 et **+0,00004** sur les 20 candidats. Ce biais est petit parce que h12 + f12 gagne 97 % des tirages. Conséquence pratique : V2 garde sa valeur pour des écarts de plus de 0,0005. En dessous (g12b, poids par scénario), l'écart-type d'un écart apparié sur V2 vaut environ 0,0002 : V2 ne départage plus rien, et le choisir là-dessus revient à régler sur V2.

## Les 5 améliorations les plus rentables

| # | Quoi | Gain attendu | Comment le mesurer |
|---|---|---|---|
| 1 | **h12 à 25 % des négatifs, taux d'apprentissage 0,05, nombre d'arbres lu sur la courbe** (au lieu de 10 % et 300 arbres fixés : « entraîné : 300 arbres, meilleur tour 0 », `journal_chaine_h12.txt`) | +0,0005 à +0,0015 [supposé, d'après ML1 : 10 % contre 25 % −0,0028 sur le mini ; g12b gagnait encore +0,0004 entre 250 et 300 arbres] | Apprendre sur B. Lire le score exact de V pair tous les 50 arbres, garder le meilleur nombre, noter V impair contre h12, intervalle apparié. Mémoire : la table de B passe d'environ 10 à environ 20 M lignes, donc Mac ou repli sur l'amélioration 3. |
| 2 | **h12 réappris sur B + V pour le dépôt** (comme g12 l'a été en `final`) | +0,0005 à +0,001 sur V2 [repère : `final` contre g12 seul +0,0013 ; mélange `final` + f12 contre g12 + f12 +0,0003] | Un seul regard sur V2, contre `2128` : la règle de nuit demande +0,001. Candidat : h12 B + V, avec f12 et les poids communs. |
| 3 | **Moyenne de 3 h12 qui ne voient pas les mêmes négatifs** (graine du tirage et de LightGBM différentes) | +0,0003 à +0,0008 [ML1 : +0,0010 sur le mini] | Même table de B, trois tirages à 10 %, mémoire d'un seul modèle ; noter la moyenne sur V impair contre h12. |
| 4 | **Poids communs de `melange_scenarios`, sans d12** (ou d12 avec son classement du test refait) | +0,0005 [mesuré : +0,00057 sur V impair] | Régler sur V entier une seule fois, puis un seul regard sur V2. Ne plus utiliser les poids par scénario. |
| 5 | **Information neuve plutôt que des variables de plus : `dot_deuxtours_b2` dense** (le produit scalaire du deux tours sur 100 % des couples de l'union ; `tmp-echanges\mac_ethan-B-dot_deuxtours_b2.parquet` est arrivé à 00:11) | +0,0005 à +0,002 [supposé ; ML1 §4 et Y2 : seule une information par couple manque. i12, les titres et les ex æquo valent 0] | Greffer la colonne (et son rang dans la liste) sur les tables de h12, réapprendre sur B, noter V impair contre h12. Commencer par un contrôle adverse B contre V tiré comme B (`a2_adverse.py b`, cible 0,50 à 0,52). |

À ne plus faire : des familles de variables jugées une par une sur V entier (i12 : 0 ; titres : 0), et des regards sur V2 pour départager des écarts de moins de 0,0005.

## Ce que je n'ai pas vérifié
- Que `0007-arbitre-h12.csv` ou `0027-arbitre-h12i.csv` aient été déposés ou non (je ne vois pas le classement public).
- Le chiffre adverse « 0,501 » à sa source (il n'est écrit nulle part) ; je l'ai seulement rejoué.
- Le nombre de regards du Mac mini sur V2.
- Les ex æquo dans `l_art_rang` et `h_rang_artiste` (mécanisme lu dans le code, pas mesuré ; probablement nul, comme pour `l_rang_rrf`).
- Les mesures a5 et a7 portent sur 2 500 playlists de V pair (5 lots sur 14), pas sur V entier.

## Sorties collées (extraits)
```
a1  V   h12          0.20322 | h12+f12 0.20370 | h12+f12+g12b 0.20387 | g12b+f12+g12 0.20332
    V2  h12          0.20279 | h12+f12 0.20335 | h12+f12+g12b 0.20307 | g12b+f12+g12 0.20232
a3  V2 moyenne_h12+f12 − arbitre-final+f12 : +0.00076 [+0.00038 ; +0.00113]
    V2 moyenne_h12+f12+g12b − moyenne_h12+f12 : -0.00028 [-0.00057 ; +0.00002]
    tout ce qui a été noté sur V2 (20 candidats) : optimisme du gagnant +0.00004 ; h12+f12 gagne 97 %
a2  V contre test, 162 variables : AUC 0.7168 | 9 variables i12 : AUC 0.5029 | B contre V tiré comme B : 0.5028
a4  nb_etiquette : test > V pour 97,7 % des titres communs, rapport médian 1.0345 ; playlist : V/test 0.7059, V/V2 0.5031
a5  comptes de titre ×1.034 : écart +0.00002 [-0.00001 ; +0.00005]
a6  V impair : h12+f12 0.20093 | commun 0.20150 (+0.00057 [+0.00029 ; +0.00083]) | par scénario 0.20134 (−0.00015 sur commun)
a7  ex æquo de rrf : 57,3 % des lignes, ordre = track_idx à 100 % ; caché 0,0069 (1er) contre 0,0055 ; effet +0.00000
h12i (journal_chaine_h12i.txt) : contre arbitre-h12 : 0.2032 -> 0.2032, +0.0000 [-0.0003 ; +0.0003]
```

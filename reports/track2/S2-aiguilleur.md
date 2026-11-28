# S2 · L'aiguilleur : choisir par playlist la meilleure stratégie (track 2)

Écrit le 28 nov. 2026, session S2. Mesuré sur V (14 000 playlists), référence `arbitre-d12` = **0,2009** (moitié paire 0,2036, impaire 0,1981). V2 non regardé.

## En bref : ne pas construire l'aiguilleur
- **Plafond de l'oracle** (un tricheur qui connaît les réponses et prend, pour chaque playlist, la meilleure de nos 39 listes) : **0,2461**, soit **+0,0452 [+0,0443 ; +0,0461]**. Avec 2 listes seulement : d12 + `voisins` 0,2089 (+0,0080) ; avec 3 : d12 + `voisins` + `d12_fidele` 0,2145 (+0,0136).
- Ce plafond se gagne surtout à la loterie : choisir entre d12 et `c8`, deux reclasseurs presque identiques, donne déjà +0,0084. L'oracle repère la liste qui a eu de la chance sur une playlist donnée, et cette chance ne se voit pas avant de répondre.
- **Aiguilleur réel, choix dur** (appris sur la moitié paire, noté sur l'impaire) : **+0,0000 [+0,0000 ; +0,0000]**. Le seuil choisi hors échantillon revient à ne jamais quitter d12 ; suivre toujours sa meilleure prédiction coûte −0,0019 sur la moitié paire.
- **Mélange pondéré par playlist** : **+0,0004 [+0,0001 ; +0,0007]**. Ce petit gain vient du mélange avec `f12`, pas de l'aiguillage : le mélange fixe d12 + `f12`, sans aucun aiguilleur, fait +0,0007 [+0,0004 ; +0,0009] sur V entier.
- **Experts par type** : aucun ne bat d12 sur son propre type, et tous perdent nettement (de −0,017 à −0,215). La règle « une liste fixe par type », choisie sur la moitié paire, fait +0,0003 [−0,0001 ; +0,0008] sur l'impaire.
- On reste donc loin du seuil de +0,003, et `aiguilleur.py` n'est pas écrit. Piste à reprendre ailleurs (session Arbitre) : la moyenne de d12 et `f12`, qui donne +0,0007.

Vocabulaire. L'IC à 95 % (intervalle de confiance) est obtenu par rééchantillonnage : on retire 1 000 à 2 000 fois les playlists au hasard avec remise et on recalcule l'écart. Le RRF (mélange par rangs réciproques) donne à chaque morceau la somme de 1/(c + son rang) dans chaque liste. Le score de la compétition est une moyenne harmonique calculée sur les moyennes, et non playlist par playlist. Pour savoir quelle liste « gagne » une playlist, on utilise donc son utilité linéarisée, 0,33 × NDCG + 0,70 × Recall : ce sont les pentes du score autour de d12.

## Les stratégies (39 listes de 50, toutes sans morceaux « jamais vus »)
Colonnes : score seul sur V ; part des playlists où l'oracle la choisit ; part où elle bat strictement d12. Quand toutes les listes sont à égalité, l'oracle garde d12 ; dans 3,6 % des playlists, aucune liste ne trouve rien.

| Liste | Seule | Meilleure | Bat d12 | Liste | Seule | Meilleure | Bat d12 |
|---|---|---|---|---|---|---|---|
| f12 (reclasseur) | 0,2012 | 6,8 % | 44,7 % | d12_explorateur¹ | 0,1531 | 7,0 % | 29,6 % |
| **d12** | 0,2009 | 9,7 % | — | cooc | 0,1515 | 3,0 % | 22,7 % |
| c8s (reclasseur) | 0,1968 | 4,6 % | 38,9 % | artiste_vote | 0,1428 | 3,4 % | 17,6 % |
| vt (reclasseur 2 sources) | 0,1817 | 3,9 % | 30,7 % | deuxtours | 0,1370 | 6,9 % | 21,3 % |
| exp_jumeaux+d12² | 0,1815 | 1,0 % | 9,3 % | exp_epoque+d12³ | 0,1324 | 0,6 % | 5,3 % |
| melange (actuel) | 0,1744 | 1,6 % | 28,2 % | suites | 0,1228 | 3,1 % | 19,0 % |
| rrf (9 sources) | 0,1732 | 2,5 % | 28,1 % | exp_reservoir³ | 0,1112 | 0,7 % | 3,3 % |
| voisins | 0,1702 | 3,4 % | 26,5 % | titre | 0,0754 | 3,1 % | 12,5 % |
| exp_reservoir+d12³ | 0,1682 | 0,5 % | 4,8 % | exp_artiste1⁴ | 0,0699 | 1,5 % | 7,0 % |
| d12_fidele¹ | 0,1673 | 4,7 % | 22,8 % | jumeaux | 0,0623 | 1,4 % | 7,1 % |
| exp_artistes3+d12⁴ | 0,1603 | 1,0 % | 14,8 % | hf_copie | 0,0639 | 0,9 % | 7,7 % |
| exp_albums+d12⁵ | 0,1588 | 1,8 % | 13,4 % | populaires | 0,0114 | 0,1 % | 3,5 % |

Les autres listes : c8 0,1962 · c8m 0,1958 · voisins_oeuvre 0,1541 · album 0,1241 · artiste 0,0872 · vecteurs_propages 0,0814 · hf_cooc 0,0622 · titre_passe2 0,0336 · exp_hfcopie(+d12) 0,1133 (0,1724) · exp_jumeaux 0,1451 · exp_albums 0,0796 · exp_artistes3 0,0779 · exp_artiste1+d12 0,1564 · exp_epoque 0,0136.

Les stratégies inventées. Un expert « +d12 » est son RRF avec d12 (c = 20) ; un expert seul est complété par la suite de d12.
1. `d12_fidele` et `d12_explorateur` reprennent les 200 premiers de d12, mais placent devant les artistes déjà visibles (fidèle) ou les artistes nouveaux (explorateur).
2. `exp_jumeaux` et `exp_hfcopie` : la suite de la jumelle la plus proche (sources `jumeaux`, `hf_copie`).
3. `exp_reservoir` : les morceaux les plus fréquents parmi les playlists de la vue qui ont le même type de titre, le même marché et la même époque (tranches de 5 ans, au moins 30 playlists, sinon un niveau plus large). `exp_epoque` fait la même chose avec le marché et l'époque seulement.
4. `exp_artiste1` : le catalogue du premier artiste visible, ou de l'artiste nommé par le titre, trié par fréquence. `exp_artistes3` : les 3 premiers artistes, au prorata de leur part des visibles.
5. `exp_albums` : la suite des albums visibles, le dernier vu en premier, puis les autres albums du même artiste. L'ordre des pistes dans un album n'existe pas dans les données : on le remplace par la fréquence.

## Experts par type (demande d'Adem) : score sur SON type, contre d12 sur ce type, V entier
| Type (part du test) | d12 | Expert seul | Expert + d12 : écart [IC 95 %] |
|---|---|---|---|
| un_artiste (8,8 %) | 0,2687 | artiste1 0,1626 | 0,2349 : −0,034 [−0,038 ; −0,030] |
| albums_recopies (5,0 %) | 0,3050 | albums 0,2514 | 0,2877 : −0,017 [−0,021 ; −0,013] |
| decennie (3,1 %) | 0,2052 | réservoir 0,0455 | 0,1475 : −0,058 [−0,064 ; −0,051] |
| univers_bo (1,4 %) | 0,2574 | albums 0,1103 ; titre 0,1520 | 0,2025 : −0,055 [−0,070 ; −0,041] |
| calendrier (1,1 %) | 0,2052 | réservoir 0,0670 | 0,1557 : −0,050 [−0,061 ; −0,039] |
| liste_machine (1,0 %) | 0,1831 | jumeaux 0,1183 | 0,1601 : −0,023 [−0,032 ; −0,015] |
| copie_editoriale (0,2 %) | 0,3322 | jumeaux 0,1573 | 0,2766 : −0,056 [−0,090 ; −0,028] |

Lecture : sur son propre terrain, chaque règle simple propose moins bien que d12, qui a déjà les variables d'artiste, d'album, de titre et de suite. Quand une règle perd seule, la fondre à parts égales dans d12 fait perdre aussi.

## Les règles de l'aiguilleur, en mots simples
- Les descripteurs, tous connus avant de répondre (63) : scénario, type, type du titre, marché, forme de la famille de titre, nombre de playlists de même titre, nombre d'artistes et d'albums visibles, part du premier artiste, popularité et époque des visibles, nombre de candidats de chaque source, et recouvrement entre deux listes, c'est-à-dire combien de morceaux leurs 50 ont en commun.
- Le modèle : pour chacune des 12 listes candidates, un petit LightGBM (une forêt d'arbres de décision appris à la suite) prédit son gain sur d12 pour la playlist. Le seuil et la température du mélange sont choisis par validation croisée à 2 plis dans la moitié paire : on apprend sur une moitié des données, on teste sur l'autre, puis on inverse.
- Ce qu'il a appris : surtout la taille de la perte. Il classe bien les playlists où une liste perd beaucoup (corrélation des rangs entre prédiction et réalité de 0,29 à 0,68). En revanche, même parmi les 5 % de playlists qu'il juge les plus favorables, chaque liste perd en moyenne contre d12, sauf `f12` (+0,0027 d'utilité sur ces 5 %, soit +0,0001 au total) et `exp_jumeaux+d12` (+0,0020).
- Le résultat, en mots simples : « garde toujours d12 ». La seule chose utile, mélanger d12 et `f12`, se fait sans aiguilleur.

## Refaire
Depuis `track2` : `OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=2 POLARS_MAX_THREADS=2 .venv/Scripts/python.exe -X utf8 <script>`. Les scripts sont dans `data/_scratch/s2/`, à lancer dans cet ordre : `s1_catalogues.py validation`, `s1_listes.py V`, `s1_pools.py V`, `s2_oracle.py`, `s3_aiguilleur.py`, `s4_controle.py`. Chaque script tourne en moins de 2 min (le plus long, `s3_aiguilleur.py`, en 119 s) et reste sous 810 Mo (le plus gourmand, `s1_listes.py`, monte à 807 Mo). Les sorties complètes sont dans `s2_oracle.txt`, `s3_aiguilleur.txt` et `s4_controle.txt`.

# S1 · Traces de fabrication du test : albums restants, playlists triées, trous entre graines

Mesures du 28 nov. 2026 (soir) sur la découpe V (14 000 playlists, 1 004 509 morceaux cachés), comparées au meilleur modèle du moment, `pred_V_arbitre-c8s_hybride` (score 0,1970, NDCG@50 0,2409, Recall@50 0,1667). Décision débloquée : quelles règles ou variables « de fabrication » coder avant dimanche midi.

## Verdict
1. **Aucune des trois pistes ne rapporte.** En ne proposant que des morceaux vus (comme on peut le faire sur le test), la règle « albums restants » donne +0,0001 sur V, les trous entre graines −0,0007 à −0,0022, les playlists triées concernent 0,28 % des playlists. Plafond honnête de la piste 1 : +0,001 au mieux ; estimation réaliste : 0.
2. **Le seul gros chiffre est un piège de notre banc** : proposer les morceaux « jamais vus » des albums visibles fait +0,0045 à +0,0083 sur V et presque rien sur le test (41 playlists concernées sur 7 000). Notre chaîne actuelle n'en propose aucun : elle est saine, il faut qu'elle le reste.
3. Le reclasseur capte déjà ces régularités. Les deux variables ci-dessous lui apportent au plus quelques dix-millièmes : à coder seulement s'il reste du temps.

## Repères
- **K** : nombre d'albums distincts de la playlist entière (`nb_distinct_albums`), la clé de tri du fichier de test. **Albums restants R** = K − albums distincts parmi les visibles : nombre d'albums que les cachés font découvrir.
- **Vu / jamais vu** : un morceau est « vu » s'il figure au moins une fois dans la vue des générateurs (`charger_generateurs()`), « jamais vu » sinon.
- **Top 200** : les 200 premiers candidats du reclasseur (`classement_V_arbitre-c8s.parquet`). Le reclasseur est le modèle qui trie les candidats pour garder les 50 meilleurs.

## Piste 1 : les albums restants
**Définition de l'album.** Sur 63 314 playlists (50 000 tirées au hasard + les 14 000 de V), `nb_distinct_albums` est égal au nombre d'`album` distincts de nos entiers sur la playlist entière, morceaux sans album (−1) exclus, dans **99,79 %** des cas (±1 : 99,95 %). Sur V seule : 99,74 %. Compter le −1 comme un album fait tomber l'accord à 98,2 %. La définition est donc la bonne, rien à corriger.

**Avec le vrai K** (V, 14 000 playlists) :

| R | Playlists | Cachés | Cachés d'un album visible (dont vus / jamais vus) | Recall@50 « albums visibles, vus, par fréquence » | Recall@50 du modèle |
|---|---|---|---|---|---|
| 0 | 32 (0,2 %) | 1 300 | 97,8 % (77,0 / 20,8) | 0,732 | 0,727 |
| 1 | 62 (0,4 %) | 1 995 | 79,5 % (43,1 / 36,4) | 0,414 | 0,503 |
| 2 | 102 (0,7 %) | 3 980 | 51,6 % (38,8 / 12,8) | 0,334 | 0,410 |
| 3 à 5 | 306 (2,2 %) | 11 677 | 31,1 % (25,0 / 6,2) | 0,266 | 0,386 |
| 6 et plus | 13 498 (96,4 %) | 985 557 | 4,0 % (3,6 / 0,4) | 0,037 | 0,157 |

- La régularité est réelle (R = 0 : 98 % des cachés dans les albums déjà visibles) mais **rare** : K vaut 2 à 244 et il y a 25 visibles au plus, donc R ≤ 2 ne touche que 196 playlists sur 14 000 (1,4 %). Par scénario, R ≤ 2 : 100 des 7 000 « titre + 10 », 46 des 1 368 « 25 au hasard », 5 des 1 404 « titre seul » (K = 2, aucun visible, donc rien à proposer).
- Là où elle joue, le modèle fait déjà aussi bien que la liste des albums visibles (0,727 contre 0,732 à R = 0) ou mieux (R ≥ 1).

**K estimé par la seule place dans le fichier.** Pour la ligne r, K estimé = quantile (r + 0,5)/n des K des 60 000 playlists de B (même règle de tirage que le test), puis borne basse « K ≥ plus grand nombre d'albums visibles des lignes 0 à r ».

| Zone du fichier (V) | Playlists | K vrai | Exact | ±1 | ±2 |
|---|---|---|---|---|---|
| 0 à 2 % | 280 | 2 à 6 | 91,8 % | 100 % | 100 % |
| 2 à 10 % | 1 120 | 6 à 17 | 75,7 à 86,1 % | 100 % | 100 % |
| 10 à 60 % | 7 000 | 17 à 58 | 82,4 à 91,6 % | 100 % | 100 % |
| 60 à 80 % | 2 800 | 58 à 94 | 56,8 % | 100 % | 100 % |
| 80 à 100 % | 2 800 | 94 à 244 | 20,9 % | 47,5 % | 87,0 % |
| Tout V | 14 000 | | 67,1 % | 89,5 % | 97,4 % |

- La borne basse ne resserre presque rien (elle égale K dans 2,8 % des lignes, et ne dépasse jamais le quantile sur le test). En validation croisée sur les deux moitiés de V, l'estimation est exacte à 98,2 % : optimiste, car tirée du même échantillon.
- R estimé ≤ 2 : 202 playlists, qui contiennent les 196 vraies (aucune perdue, 6 en trop). **Le gain survit entièrement à l'estimation.** Sur le test : 17, 50 et 108 playlists à R estimé ≤ 0, 1, 2 (sur 7 000), la même proportion que V.

**Gain sur le score de V** (règle « R estimé ≤ seuil : les morceaux des albums visibles d'abord, puis le modèle »).
- Avec seulement des morceaux vus, ordre du reclasseur conservé : +0,0000 (seuil 0 ou 1), **+0,0001** (seuil 2), −0,0002 (seuil 5). Par ordre de fréquence : −0,0002 à −0,0005.
- Plafond : trier parfaitement le top 200 sur les 197 playlists à R estimé ≤ 2 ferait passer leur Recall@50 de 0,495 à 0,548, soit +0,0008 de Recall@50 sur V entier. Une variable R donnée au reclasseur ne peut pas dépasser cela sur ce groupe ; elle est en outre presque déductible des variables qu'il a déjà (`rang_relatif`, `conc_albums`, `part_album`).

## Le piège : les morceaux « jamais vus » du catalogue
- Ajouter en fin de liste les morceaux jamais vus des albums visibles (par `popularity_rank`) fait **+0,0045** sur V (12 589 playlists). En ne gardant que les morceaux qui n'existent que dans les cachés de V (l'équivalent exact, sur V, d'un morceau « absent du train » sur le test), placés en tête : **+0,0083**. Sur la règle R ≤ 2, 777 des 1 130 cachés gagnés étaient des jamais vus.
- Raison : sur V, un morceau du catalogue jamais vu des générateurs n'existe que dans les parties cachées de B, V ou V2. 68 937 morceaux n'apparaissent que dans les cachés de V (6,9 % des cachés) ; via un album visible, 7 186 candidats, **justes à 78,6 %**.
- Sur le test, l'équivalent serait un morceau du catalogue absent de tout le train. Il n'y en a que 8 831, dont 3 650 graines du test. Restent 5 181, alors que la proportion de V en annoncerait environ 34 000 (rapport V/test mesuré 13,3 au lieu de 2), et pas de même nature (rang de popularité 1 : 5 % contre 50 %). Seules 41 playlists du test ont un album visible qui en contient (55 candidats). **Les morceaux cachés du test absents du train ne sont pas dans le catalogue** : on ne peut pas les proposer.
- Contrôle de notre chaîne : 0 morceau jamais vu dans les 700 000 propositions de `c8s`, `c8s_hybride` et `voisins` sur V, ni dans le top 200, ni dans les sources `vecteurs_propages`, `deuxtours`, `album`, `voisins_oeuvre` ; 8 propositions hors train sur 350 000 dans le dépôt `c8s`.

## Piste 2 : les playlists triées (arrêtée, sous 1 %)
20 000 playlists d'entraînement d'au moins 20 morceaux, rôle A. Une playlist est « triée » si au moins 90 % de ses paires de morceaux consécutifs aux clés différentes sont dans l'ordre (au moins 10 paires) ; textes en minuscules, sans accents.
- Par titre de morceau 0,14 %, par nom d'artiste 0,12 %, par titre d'album 0,01 % ; au moins une des trois : **0,28 %** (56 playlists). Même mesure après mélange de l'ordre : 0,00 %. Ordre décroissant : 0,00 %. À 70 % de paires dans l'ordre : 0,69 % (titre), 0,63 % (artiste).
- Autres clés essayées, toutes à 0,00 % : `popularity_rank`, fréquence dans les playlists, époque estimée (`annee.parquet`), numéro d'album.
- Ordre de l'album (numéro de piste) : non mesurable, la donnée ne contient aucun numéro de piste et les `song_id` sont des identifiants aléatoires.
- Exemples trouvés : « hörbuch » (216 morceaux), « disney bo », « best of 80's ». Le lecteur humain (4 sur 150) était tombé sur un échantillon chanceux.

## Piste 3 : les trous entre graines (« 25 au hasard »)
1 368 playlists de V, 93 435 cachés, 32 832 paires de graines consécutives.
- 3 586 paires ont le même album. La moitié des trous entre elles sont vides (1 800). Les 4 748 morceaux qu'ils contiennent sont **du même album à 85,7 %**, contre 5,4 % entre deux graines d'albums différents (81 455 morceaux). Même artiste : 6 708 paires, 86,8 % contre 9,1 %.
- Poids : ces morceaux ne font que 4,4 % des cachés du scénario (4 067), dont 75,8 % vus ; le modèle en a déjà 59,4 % dans son top 50 et 71,7 % dans son top 200. Même artiste : 9,2 % des cachés, 48,8 % déjà dans le top 50.
- Justesse des autres morceaux vus d'un album (part qui sont cachés) selon le nombre de trous qu'il encadre : 0 trou 3,4 % (252 707 candidats), 1 trou 17,5 % (14 046), 2 ou 3 : 34,6 % (6 333), 4 et plus : 67,6 % (2 760). À nombre de visibles égal, encadrer un trou double à peu près la justesse : 2 visibles, 17,1 % contre 9,4 % ; 3 ou 4 visibles, 30,9 % contre 20,8 %.
- Règle « candidats du top 200 d'un album qui encadre un trou, devant » : −0,0007 (au moins 1 trou), −0,0002 (2), 0,0000 (4). Pour l'artiste : −0,0022 à −0,0014. Cachés récupérables au mieux dans le top 200 : 500 (hors top 50), soit +0,0005 de Recall@50 sur V au plus.

## Variables et règles à coder
1. **Garde-fou, à coder en premier** : en validation, toute source ne propose que des morceaux de compte ≥ 1 dans `charger_generateurs()` ; pour le dépôt, la même règle sur le train entier (compte ≥ 1 dans `s.train_*`). Sans elle, V gonfle jusqu'à +0,008 sans rien rapporter au test.
2. Variable `albums_restants` (reclasseur, priorité basse) : `K_est(r) = max(Q((r + 0,5)/n), max_{r' ≤ r} A_vis(r'))`, où `Q` est le quantile empirique de `nb_distinct_albums` sur B (pour V) ou sur B ∪ V (pour le test, n = 7 000), et `A_vis(r)` le nombre d'`album` ≥ 0 distincts parmi les visibles de la ligne r. Puis `albums_restants = K_est − A_vis` et `candidat_album_visible = album(c) ∈ albums des visibles`.
3. Variable `trous_album` (reclasseur, « 25 au hasard ») : `trous_album(c) = #{j : album(g_j) = album(g_{j+1}) = album(c) ≥ 0}`, où g_1 … g_25 sont les graines dans l'ordre livré ; idem `trous_artiste` avec `artiste`. 0 pour les autres scénarios.
4. Ne pas coder : la règle « albums visibles d'abord », la source « catalogue des albums visibles » (morceaux jamais vus), le filtre des playlists triées.

## Ce qui pourrait me donner tort
- Tout est mesuré contre `c8s_hybride`, un reclasseur qui a déjà `part_album`, `rang_relatif` et `conc_albums`. Un modèle plus faible tirerait profit des règles.
- L'apport des variables 2 et 3 dans un reclasseur réentraîné n'a pas été mesuré ; je n'en donne qu'un plafond (+0,0008 de Recall@50 pour R ≤ 2, +0,0005 pour les trous).
- Sur le test, l'estimation de K a la précision de la référence B (67 % exact, 90 % à ±1), pas les 98 % de la validation croisée sur V. Sans effet ici, car aucune playlist à R vrai ≤ 2 n'a été perdue.
- L'origine des 5 181 morceaux « catalogue seul » qui ne sont pas des graines reste inconnue ; s'ils étaient des cachés du test, l'enjeu resterait de 55 candidats.
- Conséquence non mesurée : les cachés du test absents du train sont hors catalogue, comme les 6,9 % de cachés de V qui ne sont vus nulle part. Le plafond est donc le même des deux côtés.

## Rejouer
Scripts `a1` à `a4`, `b1`, `c1`, `d1`, `d2` (sorties `*.txt`) dans `C:\Users\Adem\AppData\Local\Temp\claude\d030aea2cca265ad\63240507-8ff2-41e0-ae12-b31b223b758e\scratchpad\s1` (dossier temporaire). Lancement depuis `track2` : `.venv\Scripts\python.exe -X utf8 <script>`. Chacun prend moins de 25 s et moins de 1 Go.

# RC3 · Le blocage « titre seul » et « titre + 1 » (track 2)

Écrit le 28 nov. 2026 au soir (session recherche, Opus). Décision débloquée : quelle méthode coder cette nuit pour ces deux scénarios, et ce qu'elle rapporte. Mesures sur V (1 404 playlists « titre seul », 1 364 « titre + 1 »). `[?]` = non lu à la source.

## Réponse courte
- **Aucune variante ne bat nos sources de 0,02 : je n'écris pas `titre_rc3.parquet`.** La cible « titre seul à 0,20 » n'existe nulle part : en 2018, les dix premiers sont tous entre 0,18 et 0,21 de NDCG sur ce cas, et nous avons déjà le même rapport qu'eux entre titre seul et score moyen.
- **Titre seul : on est au plafond.** Notre liste finale fait 0,1032. Le meilleur mélange simple fait pareil (0,1033). La meilleure idée de 2018 (titres voisins trouvés par leurs morceaux) fait +0,0021 sur la source `titre` mélangée, et elle trouve 0,25 point de cachés neufs. **Rien à coder.**
- **Titre + 1 : une seule piste vaut 20 minutes.** On compte les morceaux des playlists qui contiennent la graine, en pondérant chacune par `1/√longueur × (1 + 3·cos²) × (1 + 5·[même titre])`, puis on ajoute 0,1 × la racine du comptage du titre exact. Le cosinus (ressemblance de 0 à 1) se calcule entre son titre et le nôtre.
  - Seule : 0,1544 contre 0,1508 pour `titre_passe2`, notre meilleure source. Mélangée à `titre_passe2` par rangs : 0,1582, soit +0,0061 sur le meilleur mélange actuel (0,1521).
  - Mais elle reste à 0,019 sous la liste finale (0,1727) et ne trouve que 0,48 point de rappel neuf. À donner à l'arbitre comme 13ᵉ source si une place se libère.
- **Gain total attendu : +0,0002 à +0,0005 au global** (titre + 1 de +0,002 à +0,005, titre seul 0). C'est loin des +0,017 espérés : ces 20 % du test ne sont pas le bon chantier ce soir.

## Ce que font les meilleurs
RecSys 2018, piste principale, sur 500 propositions ([Zamani et al., tableau 4](https://arxiv.org/html/1810.01520v2)). Chaque case donne la R-précision (part des cachés retrouvés dans les R premières propositions), puis le NDCG.

| Rang | Équipe | Titre seul | Titre + 1er morceau |
|---|---|---|---|
| 1 | vl6 | 0,0978 / 0,2044 | 0,1510 / 0,3087 |
| 2 | hello world! | 0,0870 / 0,1925 | 0,1408 / 0,2901 |
| 3 | Avito | 0,0845 / 0,1881 | 0,1429 / 0,2927 |
| 4 | Creamy Fireflies | 0,0949 / 0,1959 | 0,1402 / 0,2916 |
| 4 | MIPT_MSU | 0,0948 / 0,1994 | 0,1489 / 0,3029 |
| 6 | HAIR | 0,0829 / 0,1812 | 0,1366 / 0,2870 |
| 7 | KAENEN | 0,0953 / 0,2053 | 0,1402 / 0,2906 |
| 7 | BachPropagate | 0,0751 / 0,1814 | 0,1418 / 0,2944 |
| 9 | Definitive Turtles | 0,0960 / 0,2001 | 0,1377 / 0,2917 |
| 10 | IN3PD | 0,0963 / 0,2031 | 0,1341 / 0,2850 |

Les méthodes ci-dessous ont été lues dans le code des équipes.
- **Definitive Turtles** ([proto-n/recsys-challenge-2018](https://github.com/proto-n/recsys-challenge-2018), `utils/name_normalize.py`, `4_0t.py`, `5_1t.py`). Titre seul : comptage pur des playlists de même titre, à 2 % du premier. Titre + 1 : voisines de la graine pondérées par 1/√longueur, 1 500 au plus, score = 0,933 × voisines + 0,067 × √(comptage du titre).
- **KAENEN** ([rn5l/rsc18](https://github.com/rn5l/rsc18), `string_matching.py`, `implicit_match.py`). Titre racinisé, titre exact, sinon le plus proche à l'orthographe. Ils y ajoutent une factorisation (ALS) titres × morceaux, mêlée à 50/50 : +4 % de NDCG sur le titre seul (0,215 → 0,223, mesuré sur leur validation).
- **vl6** ([layer6ai-labs/RecSys2018](https://github.com/layer6ai-labs/RecSys2018), `SVDModel.factorizeNames`). Titre en minuscules sans ponctuation, puis décomposition (SVD) de rang 200 d'une matrice titres × morceaux. Validation : 0,2083 de NDCG, contre 0,0815 pour la popularité.
- **Creamy Fireflies**, **hello world!**, **Avito**. Titre « strict » et « mots » mêlés à 0,2/0,8, un réseau qui lit les lettres, un sac de mots dans LightFM. Aucun ne dépasse le comptage de plus de 3 %.
- **Melon 2020**, 2ᵉ place ([JunsolKim](https://github.com/JunsolKim/kakao-arena-melon-ysocio13)). Les mots du titre vus 5 fois ou plus deviennent de faux morceaux dans le voisinage. Code des 1ʳᵉ et 3ᵉ places introuvable [?].
- **Text2Tracks** (Spotify, [arXiv 2503.24193](https://arxiv.org/abs/2503.24193)) : Hits@10 de 0,270 contre 0,101 pour BM25, sur des données internes, donc pas comparable. EURECOM 2025 : encodeur de phrases et vote. Leur 0,2825 de NDCG est obtenu après avoir retiré environ 40 % des titres fourre-tout [?].
- **Ce qu'on en tire.** Le titre seul sature, et notre rapport est déjà celui de 2018 : titre seul = 51 % de notre score V (0,103/0,201), contre 52 % chez vl6. En titre + 1, la graine porte le score et le titre ne fait que corriger.

## Mes mesures sur V
Commandes : `track2\.venv\Scripts\python.exe -X utf8 m1_titre_seul.py`, puis `m2.py`, `m3.py seul` et `m3.py un`, lancées depuis `data\_scratch\rc3\`. Sorties complètes : `m1.txt`, `m2.txt`, `m3_seul.txt`, `m3_un.txt`. Pic mémoire : 1,04 Go. Chaque variante fait de 2 à 72 s.
- **Couverture du titre exact** (titre seul) : 3,8 % sans aucune playlist de même titre, 10,1 % avec 1 à 4, 14,2 % avec 5 à 19, 30,0 % avec 20 à 199, 42,0 % avec 200 ou plus.

| Titre seul (1 404) | Score | Rappel@300 |
|---|---|---|
| Liste finale `arbitre-d12` | 0,1032 | 0,174 (à 200) |
| Source `titre` / `titre_passe2` / `voisins` / populaires | 0,1004 / 0,0994 / 0,0780 / 0,0126 | 0,192 / 0,194 / 0,158 / 0,038 |
| Titre exact, comptage brut | 0,0987 | 0,185 |
| Même chose, pondéré par 1/√longueur, 1/longueur, √longueur | 0,0935 / 0,0840 / 0,0940 | de 0,166 à 0,178 |
| Pondéré par les favoris : √(1+fav), 1+log(1+fav) | 0,0887 / 0,0948 | 0,173 / 0,177 |
| Pondéré par la récence des morceaux, par la proximité du nombre d'albums (lu dans le rang) | 0,0958 / 0,0973 | 0,177 / 0,181 |
| Exact + 0,3 × 20 titres voisins trouvés par leurs morceaux | 0,1012 | 0,192 |
| Le même, mélangé par rangs à `titre` | 0,1025 | 0,196 |
| Mélange par rangs `titre` + `titre_passe2` | **0,1033** | 0,200 |

- **Lecture.** Toute pondération perd : favoris, longueur, récence, albums. Fusions, voisines et marché valent +0,0017 sur l'exact brut (0,1004 contre 0,0987) : c'est déjà notre source `titre`. Titres voisins par leurs morceaux : 0,25 point de cachés hors de l'union de nos 14 sources ; pour comparer, les lecteurs IA en apportaient 1,53 et n'ont rien rapporté.
- **Encodeur de phrases multilingue : non mesuré.** `sentence-transformers` n'est pas installé, il restait 1,3 Go de mémoire libre, et torch avec un modèle aurait dépassé la limite de 1,2 Go. Deux mesures déjà faites couvrent cette piste : le pilote « étiquette plus large » (+0,0006, rapport T) et les lecteurs IA (+0,0000).

| Titre + 1 (1 364) | Score | Rappel@300 |
|---|---|---|
| Liste finale `arbitre-d12` | **0,1727** | 0,271 (à 200) |
| `titre_passe2` / `voisins` / `cooc` / `deuxtours` / `suites` / `titre` | 0,1508 / 0,1481 / 0,1332 / 0,1288 / 0,1260 / 0,1026 | de 0,200 à 0,281 |
| Graine seule : comptage, puis 1/√longueur (Turtles) | 0,1355 / 0,1372 | 0,252 / 0,254 |
| Turtles + 0,067 × √titre exact (leur formule) | 0,1466 | 0,273 |
| Graine, voisines de même titre × (1 + 20) (presque l'intersection) | 0,1450 | 0,261 |
| Graine × (1 + 10 cos²) | 0,1477 | 0,268 |
| **Graine × (1 + 3 cos²) × (1 + 5 même titre) + 0,1 × √titre** | **0,1544** | 0,274 |
| Le même, mélangé par rangs à `titre_passe2` / à `voisins` | 0,1582 / 0,1563 | 0,286 / 0,282 |
| Repère : mélange par rangs `titre_passe2` + `voisins` | 0,1521 | 0,280 |

- **Intersection.** 50,1 % des playlists « titre + 1 » ont au moins une playlist de même titre contenant la graine, 34,7 % en ont trois ou plus (médiane 1). La graine est dans 176 playlists en médiane ; 11,7 % sont dans moins de 5 playlists, 18,8 % dans plus de 1 500. Seule, l'intersection perd : elle est trop rare. Comme poids sur les voisines, elle gagne.
- **Apport neuf** : 0,48 point de rappel hors de l'union des 14 sources. Pour comparer, la source `deuxtours` rapporte +0,0029 sur ce scénario.
- **Limites.** Aucun rééchantillonnage apparié (tirage répété des mêmes playlists pour chiffrer l'incertitude) n'a été fait. Sur environ 1 400 playlists, le bruit est d'environ ±0,005 par scénario : les écarts de 0,002 ne sont pas tranchés, celui de +0,0061 l'est probablement. Réglages choisis sur V entier ; rien mesuré sur V2 ni sur le test.

## Ce qu'on fait
1. Titre seul : on n'y touche plus. Le temps va à titre + 10 et à la France (rapport `etat/titres.md`).
2. Titre + 1, si l'arbitre a 20 minutes : écrire la source « graine × titre » pour V, B, V2 et test, avec la formule ci-dessus. Le code est prêt dans `m3.py`, partie « un ». L'écriture passe par `banc.candidats.ecrire`, avec `compte_vue` pour bloquer tout morceau hors de la vue. Gain attendu dans le reclasseur : +0,002 à +0,005 sur le scénario, soit +0,0002 à +0,0005 au global.
3. Le reste est abandonné, mesures à l'appui : pondérations par favoris, récence, longueur ou albums, et titres voisins par morceaux.

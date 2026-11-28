# W3 · « Titre + 10 » : l'ordre des 10 premiers morceaux vaut-il une méthode à part ?

Décision débloquée : quelle méthode propre à ce scénario coder cette nuit. Mesuré le 28 nov. 2026 sur V (7 000 playlists « titre + 10 », dont 3 524 impaires), en lecture seule. Scripts et brouillons : `data/_scratch/w3/`.

## Réponse courte
**Aucune méthode ne passe le seuil.** Sur V impair, le meilleur réordonnancement fait **+0,0002 [−0,0002 ; +0,0005]** (seuil +0,005), la meilleure source **+0,53 point** de cachés hors de l'union des 14 sources (seuil +3). L'ordre porte un vrai signal, mais il est faible et local, et notre classement `arbitre-d12` le suit déjà, et même un peu trop. Les points perdus sont dans les playlists « en dérive », et là c'est le rappel des candidats qui manque, pas le tri. Recommandation : ne pas coder de méthode d'ordre cette nuit pour ce scénario.

## 1. Diagnostic (V entier, 7 000 playlists, score d12 0,2040)
Image : la suite cachée ressemble un peu plus à la fin des 10 visibles qu'à leur début, mais seulement sur ses premiers morceaux, et la suite est longue.
- **Artistes.** Part des cachés qui ont l'artiste du visible n° p : 0,061 pour p = 1, puis une hausse régulière jusqu'à 0,082 pour p = 10. Moyenne des visibles 8 à 10 moins moyenne des visibles 1 à 3 : **+0,0144 [+0,0123 ; +0,0166]**, soit 1,24 fois plus.
- **Vecteurs Deezer** (cosinus : 1 = même direction) : 0,711 au visible 1, 0,716 au visible 10 ; écart 8-10 contre 1-3 **+0,0047 [+0,0021 ; +0,0074]**, soit 1,006 fois plus : presque rien.
- **Époque** : écart d'année au visible p plat (8,9 ans partout) ; 8-10 contre 1-3 : +0,03 an [−0,12 ; +0,21]. Les cachés ne sont pas plus récents que les visibles (+0,30 an en moyenne, nos 50 : +0,29).
- **C'est un effet local.** Cosinus au visible 10 moins cosinus au visible 1, selon le rang du caché : rangs 11 à 15 **+0,032**, rangs 16 à 25 +0,008, rangs 26 à 50 +0,001, au-delà −0,002. Or une playlist cache 53 morceaux en médiane (52 % en cachent plus de 50, 8,8 % seulement 15 ou moins) : la fin des visibles ne renseigne que sur les 10 à 15 cachés les plus proches.
- **Nos 50 suivent la fin PLUS que la vérité.** Part de nos 50 qui ont l'artiste du visible p : 0,117 pour p = 1, 0,166 pour p = 10 (1,42 fois, contre 1,33 fois pour les cachés) ; écart 8-10 contre 1-3 : +0,0315 [+0,0285 ; +0,0344], le double des cachés ; vecteurs +0,0075 contre +0,0047. Dans le quart de playlists le plus « en dérive », nos 50 penchent vers la 2e moitié de +0,0193 (cosinus), les cachés de +0,0109. Le classement exploite déjà l'ordre (sources `suites`, `jumeaux`, variable `album_dernier`).
- **Popularité** (fréquence dans la vue) : elle baisse doucement le long de la playlist, de 1,67 au visible 1 à 1,62 au visible 10, puis de 1,56 (cachés 11-15) à 1,50 (51 et plus) ; nos 50 sont à 1,84.
- **Dérive contre homogène.** Indice de dérive = 1 − cosinus entre le centre des visibles 1-5 et celui des visibles 6-10 ; quartiles 0,019 / 0,053 / 0,122 ; 46 % des playlists n'ont aucun artiste commun entre leurs deux moitiés. Autocorrélation des visibles : cosinus 0,814 entre deux voisins directs, 0,758 à 9 rangs d'écart (l'ordre est lisse, sans plus).

| Quart (par dérive) | Part | Score d12 | Rappel@50 | Rappel des 200 premiers d12 | Part des trouvés placés dans les 50 |
|---|---|---|---|---|---|
| Homogène (< 0,019) | 24 % | 0,265 | 0,227 | 0,407 | 0,56 |
| 2e quart | 24 % | 0,231 | 0,199 | 0,358 | 0,55 |
| 3e quart | 24 % | 0,182 | 0,157 | 0,295 | 0,53 |
| En dérive (≥ 0,122) | 24 % | **0,134** | 0,111 | **0,219** | 0,51 |

Mono-artiste (2 artistes ou moins, 15 %) : 0,263 ; éclectique (10 artistes différents, 21 %) : 0,205. Lecture : en dérive, le tri place à peu près la même part des cachés qu'il a trouvés (0,51 contre 0,56) ; c'est le rappel des candidats qui s'effondre (0,219 contre 0,407).

## 2. Méthodes mesurées
Protocole : chaque méthode réordonne les 200 premiers candidats de `arbitre-d12` (score d12 + λ × variable centrée réduite), réglée sur V pair, notée sur V impair (base 0,1985), intervalle à 95 % par rééchantillonnage apparié de 2 000 tirages (`banc.comparer`). Sources : points de cachés hors de l'union des 14 sources à 300 (union : rappel 0,4897 sur « titre + 10 » impair).

| # | Méthode | Type | Réglage (V pair) | V impair |
|---|---|---|---|---|
| M1 | Proximité au profil pondéré par la position (poids r^(10−p), r de 0,5 à 1,5), vecteurs | évidente | r = 0,85, λ = 0,08 | −0,0002 [−0,0005 ; 0,0000] |
| M1 | Contrôle : même chose, poids égaux | contrôle | λ = 0,08 | −0,0003 [−0,0005 ; 0,0000] |
| M1 | Part pondérée de l'artiste du candidat parmi les visibles | évidente | aucun λ ne gagne | 0 |
| M2a | Trajectoire prolongée : centre 8-10 + α × (centre 8-10 − centre 1-3) | hors évidence | α = 0,5, λ = 0,15 | −0,0003 [−0,0007 ; +0,0001] |
| M2b | Couverture des 10 visibles (xQuAD : chaque visible est un « thème » ; on évite que les 50 s'entassent sur la fin) | hors évidence | μ = 0,15, τ = 15 | 0,0000 [−0,0002 ; +0,0001] |
| M3 | Voisinage orienté : dans les playlists voisines, votes « après le dernier visible commun » contre « avant » | hors évidence | variable « orientation », λ = 0,08 | **+0,0002 [−0,0002 ; +0,0005]** |
| M3 | Même voisinage comme source « après le dernier commun » | source | 120 voisines par visible | +0,30 point hors union (rappel seule 0,293 à 300, score seul 0,145) |
| M3 | Source « 3 derniers » : voisines qui partagent au moins 2 des visibles 8, 9, 10 | source (exemple demandé) | idem | **+0,53 point** hors union (rappel seule 0,189 ; score seul 0,111) |
| M4 | Popularité prolongée : écart à la popularité extrapolée au rang 30 par la pente des 10 visibles | hors évidence | λ = 0,04 | 0,0000 [−0,0001 ; +0,0002] |

Le sens de l'ordre est réel mais déjà compté : parmi les 200 candidats, un caché est placé « après » nos visibles chez les voisines dans 60,8 % des cas, contre 55,4 % pour les autres candidats, et pourtant la variable n'ajoute rien à d12. Le contrôle de M1 donne le même résultat avec ou sans pondération par la position : l'ordre n'apporte rien de plus que la proximité moyenne, qui est déjà dans le reclasseur.

## 3. Ce que ça change
- **Pour cette nuit** : aucune méthode d'ordre pour « titre + 10 ». Plafond honnête : l'effet ne touche que les 10 à 15 premiers cachés d'une suite de 53 en médiane, et le reclasseur suit déjà la fin plus que la vérité.
- **Où sont les points** : le quart « en dérive » (0,134). Il lui manque des candidats (rappel des 200 premiers 0,219) : des morceaux dont ni l'artiste ni l'album ne sont visibles (`etat/candidats.md`, trou c). Une piste pour ce quart doit donc être une source de profondeur ou de voisinage large, notée en points hors union, pas un tri.
- **Limite du test** : un mélange à une variable est plus faible qu'un réentraînement du reclasseur avec cette variable. Mais les familles de variables déjà ajoutées à d12 ont rapporté au plus +0,002, et le plafond de l'ordre est petit : un réentraînement ne vaut pas sa nuit.
- **Mémoire** : tous les scripts sont restés sous 870 Mo, sauf la mesure hors union (`eval_oriente.py`, 1,12 Go, à cause de la lecture des 14 fichiers de l'union). Chaque script a duré moins de 90 s.

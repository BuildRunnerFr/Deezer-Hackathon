# RX1 · Le recommandeur de Deezer par l'API publique : brancher une source « api_radio » ?

Écrit le 28 nov. 2026 vers 20h20. Scripts, journaux et réponses de l'API en cache : `E:\Hack Deezer\data\_scratch\rx1\` (`01_echantillon.py` à `04_cout.py`, `mesure.log`, `api\*.jsonl`). Mesuré sur V impair, jamais sur le test.

## Réponse : non, ne pas brancher
La meilleure combinaison (radio d'artiste + titres phares + artistes proches) retrouve **0,77 point de cachés hors de l'union des 14 sources** dans ses 300 premiers (intervalle de confiance à 95 % : 0,57 à 0,98), quatre fois sous le seuil de +3. En gardant tout ce qu'elle renvoie (600 morceaux par playlist) : 1,69 point. Avec un choix de version parfait : 1,12 point au plus. C'est l'ordre de grandeur des sources « cohorte » (+0,72) et « catalogue des artistes visibles » (+0,58) déjà écartées : le recommandeur de production voit surtout ce que nos voisins voient déjà. Il a pourtant pu apprendre sur les playlists du défi elles-mêmes (ce sont de vraies playlists Deezer) : même avec cet avantage, il apporte moins d'un point.

## Points d'entrée testés (appel réel, sans clé, en-tête « hackathon-research »)
| Point d'entrée | Ce qu'il rend |
|---|---|
| `/artist/{id}/radio` | le « mix d'artiste » de production : 25 morceaux, 100 avec `limit=100` (plafond), tirés au hasard à chaque appel (deux appels : 32 morceaux communs sur 100), environ 70 artistes différents |
| `/artist/{id}/related` | 20 artistes proches |
| `/artist/{id}/top` | jusqu'à 100 titres phares de l'artiste (50 pris ici) |
| `/search/artist`, `/search/track`, `/search` | marchent : servent à retrouver l'identifiant Deezer d'un nom |
| `/radio`, `/radio/genres`, `/radio/{id}/tracks` | radios thématiques (« Années 80 »…), les mêmes pour tous : pas une recommandation par playlist |
| `/track/{id}/radio`, `/track/{id}/related`, `/track/{id}/mix`, `/album/{id}/related` | erreur 600 « Unknown path » : aucune radio de morceau publique |

Jamais `/playlist` ni `/user`. Le « mix de morceau » du lecteur web passe par une API interne qui exige une session : écarté, ce n'est pas un point d'entrée public.

## Méthode
- 300 playlists de V impair ayant au moins un visible, tirage fixe : 60 par scénario (seuls 5 scénarios ont des visibles, d'où 60 et non 50). 3 060 visibles, 1 747 artistes, 23 709 cachés.
- Artiste vers identifiant Deezer : 895 repris de D1, 823 par recherche du nom exact normalisé, 28 introuvables, 1 ignoré (« Various Artists ») ; 1 714 identifiants distincts.
- Rattachement d'un morceau renvoyé : (titre, artiste) normalisés (minuscules, sans accents, sans parenthèses, sans « feat. », sans ce qui suit « - », sans « remaster ») ; parmi nos versions de même clé, celle qui a le plus grand compte dans la vue. Jamais un compte 0, jamais un visible.
- Score d'un candidat : somme, sur les artistes visibles, de leur part parmi les visibles (radio : une voix par apparition ; titres phares : décroît avec le rang ; proches : leurs 10 morceaux les plus présents dans notre vue). `api` = fusion des trois par rangs réciproques.
- « Hors union » : caché placé dans les 300 premiers de la source et absent des 300 premiers de chacune des 14 sources de `candidats\V\`, compté en part des cachés de la playlist puis moyenné. L'union seule retrouve 49,5 % des cachés de l'échantillon.

## Rattachement
Radio : 125 822 morceaux distincts, **90,7 % retrouvés dans notre catalogue**, 90,0 % avec un compte d'au moins 1. Titres phares : 70 015, 85,4 % et 84,7 %. Les manqués relus à la main sont des morceaux absents de notre catalogue (sorties récentes, live, classique), pas des ratés de normalisation.

## Mesures (300 playlists ; « p » = point de cachés)
| Source | Candidats par playlist | Rappel@50 | Rappel@300 | Hors union @300 | Hors union, tout |
|---|---|---|---|---|---|
| radio, 1 appel | 532 | 0,022 | 0,057 | 0,67 p | 1,23 p |
| radio, 2 appels | 790 | 0,018 | 0,065 | 0,80 p | 1,76 p |
| titres phares | 222 | 0,042 | 0,073 | 0,38 p | 0,45 p |
| artistes proches | 964 | 0,036 | 0,101 | 0,78 p | 1,87 p |
| **api (fusion)** | 602 | **0,045** | **0,137** | **0,77 p** | 1,69 p |

Repère : `voisins` seule fait 0,317 de rappel à 300. Par scénario (api, hors union @300) : titre + 1 : 0,63 · 5 morceaux 0,71 · 10 morceaux 0,75 · 25 au hasard 0,86 · titre + 10 : 0,90. Par marché : fr 0,46 (108 playlists) · br 0,49 (43) · inconnu 0,87 (24) · es 0,97 (37) · en 1,06 (74) · de 1,84 (14, trop peu pour conclure). Aucun groupe n'approche 3.
Versions : 2,82 p de cachés hors union ont leur œuvre (une version quelconque) dans les 300 de `api`, mais pour 1,70 p l'union propose déjà une autre version de cette œuvre ; reste 1,12 p de plafond. Un second appel radio n'ajoute que 0,13 p : la radio tire au hasard dans un large vivier.

## Trois exemples réels (trouvés par `api`, absents de l'union)
1. Titre + 1, marché anglophone : visible Beyoncé ; rang 24 : « 4 Minutes (feat. Justin Timberlake and Timbaland) » (Madonna), dans 1 571 playlists de la vue.
2. 5 morceaux, Brésil : Bonde do Maluco, Evoney Fernandes, Juliete Moreno, Zé Cantor ; rang 5 : « Amo Você Quero Te Ter » (Solteirões do Forró), 93 playlists.
3. 5 morceaux, France : Kaaris, Ninho, Zola ; rang 226 : « Ghettoyouth » (Niro), 409 playlists.
Même genre, populaires, battus de peu par d'autres populaires dans nos sources : 142 trouvailles de ce type pour 23 709 cachés.

## Coût du passage à l'échelle
Rythme mesuré : 5 991 appels en 1 107 s, soit 5,4 requêtes par seconde (4 fils, au plus 38 par 5 s, 18 réponses « quota » absorbées). Par artiste : une recherche s'il est inconnu, puis radio, titres phares et proches.
| Ensemble | Artistes visibles distincts | Déjà rattachés | Appels | Durée à 5,4 par seconde |
|---|---|---|---|---|
| test (7 000 playlists) | 17 366 | 3 666 | ≈ 66 000 | ≈ 3 h 25 |
| test + V | 35 084 | 4 385 | ≈ 136 000 | ≈ 7 h |
| test + V + B (pour que le reclasseur apprenne le poids de la source) | 79 897 | 4 390 | ≈ 315 000 | ≈ 16 h (11 h au plafond de 8 par seconde) |

Radio seule sur le test : ≈ 31 000 appels, 1 h 35. Ces durées sont des estimations tirées du rythme mesuré, pas des mesures.

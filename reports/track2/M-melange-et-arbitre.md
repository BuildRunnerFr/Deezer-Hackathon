# M · Mélange par scénario et reclassement appris (track 2)

Session « Arbitre », 28 nov. 2026. Tous les scores sont le score officiel (moyenne harmonique du NDCG@50 et du Recall@50) sur la découpe V (14 000 playlists), calculé par `banc.comparer` ; les intervalles à 95 % viennent d'un rééchantillonnage apparié des playlists. Code : `track2/src/banc/arbitre/`, scripts `track2/scripts/arbitre_*.py`. Journal : `C:\Users\Adem\deezer-cache\journal\experiences.jsonl` (session `arbitre`, résultat attendu écrit avant chaque essai).

## 0. Version simple
Trois « rabatteurs » proposent chacun 300 morceaux par playlist (playlists voisines, playlists jumelles, titre). Le **mélange** additionne leurs avis avec un poids par scénario. Le **reclasseur** est un juge appris (LightGBM, des centaines de petits arbres de décision) qui relit tous les candidats avec plus d'indices (artiste, album, vecteur Deezer, place de la playlist dans le fichier) et garde les 50 meilleurs. Le mélange rapporte +0,004 ; le juge +0,012 à +0,014 avec trois rabatteurs, et **+0,029 avec sept** (0,1702 → 0,1992 sur V).

## 1. Tableau des scores sur V
| Méthode | Sources | Score | NDCG | Recall | Écart à `voisins` seul [95 %] | Moitiés |
|---|---|---|---|---|---|---|
| `voisins` seul (repère, déposé à 14h52 : 0,176 public) | voisins | 0,1702 | 0,2062 | 0,1450 | | |
| Mélange par scénario | voisins + titre | 0,1737 | 0,2108 | 0,1477 | +0,0034 [+0,0029 ; +0,0040] | +0,0033 / +0,0036 |
| Mélange par scénario | voisins + jumeaux + titre | 0,1740 | 0,2113 | 0,1479 | +0,0037 [+0,0031 ; +0,0043] | +0,0038 / +0,0036 |
| Reclasseur (29 variables) | voisins + titre | 0,1817 | 0,2218 | 0,1539 | +0,0115 | +0,0111 / +0,0119 |
| **Reclasseur + mélange pour « titre seul »** (fichier `1543-arbitre-vt.csv`) | voisins + titre | **0,1821** | 0,2225 | 0,1542 | **+0,0119 [+0,0109 ; +0,0130]** | +0,0114 / +0,0124 |
| Reclasseur (34 variables) | voisins + jumeaux + titre | 0,1846 (13 983 playlists) | 0,2253 | 0,1564 | +0,0142 [+0,0132 ; +0,0153] | +0,0137 / +0,0147 |
| Reclasseur (63 variables, dont les paires) | 7 sources | 0,1989 | 0,2428 | 0,1684 | +0,0286 [+0,0272 ; +0,0301] | +0,0296 / +0,0276 |
| **Reclasseur 7 sources + mélange pour « titre seul »** (fichier `1607-arbitre-s7.csv`) | 7 sources | **0,1992** | 0,2432 | 0,1686 | **+0,0289 [+0,0275 ; +0,0304]** | +0,0299 / +0,0280 |

Mélange : poids réglés sur une moitié de V (lignes paires), notés sur l'autre, et inversement. Reclasseur : « deux moitiés croisées », chaque moitié de V est classée par un modèle appris sur l'autre moitié seulement, sans aucun réglage fait sur V (paramètres du rapport E pris tels quels).

## 2. Par scénario (score sur V)
| Scénario | Playlists | voisins seul | Mélange 3 sources | Reclasseur voisins + titre | Reclasseur 3 sources | Reclasseur 7 sources |
|---|---|---|---|---|---|---|
| titre seul | 1 404 | 0,0780 | **0,1004** | 0,0963 | 0,0959 | 0,0973 |
| titre + 1 | 1 364 | 0,1481 | 0,1548 | 0,1581 | 0,1600 | **0,1708** |
| 5 morceaux | 1 420 | 0,1681 | 0,1678 | 0,1767 | 0,1840 | **0,1976** |
| 10 morceaux | 1 444 | 0,1693 | 0,1698 | 0,1770 | 0,1822 | **0,1991** |
| titre + 10 | 7 000 | 0,1736 | 0,1752 | 0,1835 | 0,1864 | **0,2024** |
| titre + 25 au hasard | 1 368 | 0,2720 | 0,2720 | 0,2931 | 0,2937 | **0,3131** |

- Le mélange ne sert qu'aux scénarios à titre : sur « titre seul », la source titre seule (0,1004) bat tout, et le reclasseur ne la rattrape pas (0,096) : le fichier de dépôt garde le mélange pour ce scénario.
- Le reclasseur gagne partout ailleurs, et le plus sur « 25 au hasard » (+0,021 puis +0,041 avec 7 sources), là où le mélange ne donnait rien.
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

## 6. Les variables (34 au premier essai, 63 avec 7 sources et les paires) et leur poids dans le modèle
Familles : sources (pour chaque source : score normalisé `n_`, rang `r_`, absent `a_`, log du meilleur score de la liste `m_`, taille de la liste `c_` ; nombre de sources, somme des rangs réciproques), playlist (scénario, nombre de visibles, titre présent, place dans le fichier), morceau (fréquence, `popularity_rank`, vecteur présent, écart de fréquence aux visibles), artiste (part des visibles du même artiste / album, même artiste / album que le dernier visible, concentration), vecteurs (cosinus du vecteur Deezer du candidat avec les visibles : moyenne, maximum, dernier).

Part du gain des arbres (essai à 3 sources) : rang de `voisins` 31 %, score de `voisins` 15 %, rangs réciproques 4,3 %, **place dans le fichier 3,9 %**, écart de fréquence 3,6 %, part du même album 3,5 %, meilleur score de `voisins` 3,3 %, cosinus moyen 3,2 %, fréquence 3,2 %, cosinus maximum 3,1 %, meilleur score du titre 3,0 %, cosinus avec le dernier 2,1 %.

Famille « paires » (9 variables, `banc.arbitre.paires`, ajoutée à 16h) : le candidat face à CHAQUE morceau visible, dans les playlists que les sources ont le droit de lire : nombre de playlists communes rapporté aux fréquences (maximum, moyenne, avec le dernier visible), part des visibles qui partagent une playlist avec lui, et combien de fois il vient après un visible à 60 rangs au plus. 14 à 73 s pour une moitié de V.

Part du gain des arbres, modèle à 7 sources appris sur tout V : rangs réciproques 26,5 %, rang de `voisins` 16,4 %, rang de `cooc` 5,9 %, fréquence 4,7 %, part du même album 3,9 %, score de `voisins` 3,7 %, même album que le dernier visible 3,2 %, **place dans le fichier 2,3 %**, écart de fréquence 1,6 %, meilleur score de `suites` 1,6 %, cosinus maximum 1,6 %, cosinus moyen 1,4 %, puis les variables de paires (1,0 à 1,2 % chacune).

## 7. Fichiers de dépôt écrits (rien n'est envoyé par cette session)
| Fichier (`C:\Users\Adem\deezer-cache\soumissions\`) | Contenu | Score V | V2 |
|---|---|---|---|
| `1518-melange-voisins-titre.csv` | mélange par scénario, voisins + titre | 0,1737 (croisé) | non contrôlé |
| `1543-arbitre-vt.csv` | reclasseur appris sur tout V, voisins + titre ; mélange pour « titre seul » | 0,1821 (croisé) | non contrôlé |
| `1607-arbitre-s7.csv` | reclasseur appris sur tout V, 7 sources, 63 variables ; mélange pour « titre seul » | **0,1992** (croisé) | non contrôlé |

## 8. Non fait, non vérifié
- **V2 n'a confirmé aucun fichier** : six des sept sources n'existent pas encore pour V2.
- **Aucun entraînement sur B** : seuls les candidats `titre` existent pour B. Le modèle déposé est appris sur V.
- Le classement public n'a pas encore noté ces fichiers.

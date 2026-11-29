# S10 · « Titre + 10 » cette nuit : où h12 se trompe, et ce qui rapporte en le réordonnant

Mesures du 29 nov. 2026 (0 h 10 à 1 h 05), découpe V, scénario « titre + 10 » (7 000 playlists, la moitié du test). Décision débloquée : quelle correction propre à ce scénario brancher avant le dépôt. Scripts et sorties : `data/_scratch/titre10/` (hors dépôt). V2 n'a pas été lu.

## Réponse courte
- **Une seule piste passe le seuil : mélanger h12 avec f12 et g12b.** Poids réglés sur les playlists paires (h12 × 1, f12 × 0,5, g12b × 0,5), jugés sur les impaires : **+0,0012 [+0,0006 ; +0,0018]** (0,1998 → 0,2010). Ce n'est pas une découverte de cette nuit : `scripts/melange_scenarios.py` a trouvé les mêmes poids pour ce scénario. Ce rapport la confirme sur titre + 10 seul.
- **Rien ne s'ajoute par-dessus ce mélange.** Un second étage appris (un petit modèle qui corrige le mélange avec 32 variables de contexte) : **−0,0000 [−0,0002 ; +0,0001]**. Les six règles à la main et les six sources absentes de h12 : entre −0,0003 et +0,0003, aucune n'a un intervalle au-dessus de 0.
- **Pourquoi** : 73 % des cachés ne sont pas dans les 200 premiers de h12, et les cachés manqués entre les places 51 et 200 ressemblent trait pour trait aux faux positifs qui leur prennent la place. Réordonner les 200 premiers ne peut plus rapporter beaucoup ; les points sont dans les candidats qui manquent, au bout de la playlist.

## Repères
- **Caché** : morceau retiré de la playlist, à retrouver ; ici c'est toute la suite après les 10 visibles (69 cachés en moyenne). **Trouvé** : caché placé dans nos 50. **Raté** : caché présent dans les 200 premiers de h12 mais placé après 50. **Faux positif** : non caché placé dans nos 50. **Justesse** : part de vrais cachés dans un groupe de candidats.
- **Score** : moyenne harmonique (une moyenne qui pénalise l'écart entre les deux) du NDCG@50 (récompense les bons morceaux placés haut) et du Recall@50 (part des cachés retrouvés).
- **Pair / impair** : chaque réglage est choisi sur les 3 500 playlists paires de V et jugé sur les 3 500 impaires, qu'il n'a jamais vues. **Intervalle à 95 %** (entre crochets) : `comparer.comparer`, 2 000 tirages des playlists impaires avec remise ; s'il contient 0, l'écart peut venir du hasard.
- **Centré-réduit** : dans chaque playlist, la note d'un modèle moins sa moyenne, divisée par son écart type, pour comparer des modèles qui n'ont pas la même échelle.
- **Notation vérifiée** : notre calcul redonne exactement la note officielle de h12 sur titre + 10, 0,20586 (`t2_controle.py`, contre `reclasseur.propositions` + `comparer.noter`). Base sur les impaires : **0,1998** ; sur les paires : 0,2120.

## 1. Autopsie de h12 sur titre + 10 (`t3_autopsie.py`, `t3b_portrait.py`)
Image : h12 pose 50 morceaux sur la table. Sur 100 cachés, 13 sont sur la table, 14 attendent juste dessous (places 51 à 200), 73 ne sont même pas dans la pile.

| Groupe (7 000 playlists) | Nombre | Artiste déjà visible | Album déjà visible | Popularité (écart au centre des visibles, en log) | Écart d'époque médian | Place médiane dans la suite cachée |
|---|---|---|---|---|---|---|
| Trouvés | 65 198 | 36 % | 18 % | +0,09 | 1,7 an | 20e |
| Ratés 51-100 | 31 299 | 24 % | 7 % | +0,07 | 2,0 ans | 33e |
| Ratés 101-200 | 35 911 | 20 % | 4 % | +0,06 | 2,2 ans | 37e |
| Absents des 200 | 354 494 | 8 % | 2 % | **−0,25** | **4,2 ans** | **49e** |
| Faux positifs | 284 802 | 33 % | 14 % | **+0,20** | 2,1 ans | — |

- **Plus un caché est loin dans la playlist, moins il est retrouvé** : places 1 à 5 de la suite, 51 % sont dans les 200 premiers et 35 % sont trouvés ; places 16 à 30 : 32 % et 17 % ; au-delà de la 100e : 13 % et 4 %. 43 % des cachés sont au-delà de la 50e place de la suite. La fin d'une longue playlist s'éloigne des 10 premiers morceaux (époque à 4,2 ans au lieu de 1,7, morceaux moins connus) et nos sources ne la voient pas.
- **Les ratés ressemblent aux faux positifs.** Même popularité ou presque, même époque, lien d'artiste proche (20 à 24 % contre 33 %). Ce que les faux positifs ont en plus : ils sont un peu plus connus (+0,20 contre +0,07) et plus souvent d'un artiste visible. Y2 l'avait vu sur tous les scénarios ; c'est pareil ici.
- **h12 surestime un peu les artistes vus 1 à 5 fois.** À rang égal, la justesse d'un candidat dont l'artiste figure 1 ou 2 fois parmi les visibles est plus basse que celle d'un artiste jamais vu (rangs 1 à 10 : 24 % contre 27 % ; rangs 26 à 50 : 12 % contre 14 %) ; au-delà de 6 fois, elle est plus haute (44 % et 19 %). L'écart est réel mais petit, et la règle qui le corrige ne rapporte rien (piste D).
- **Pas de surdose d'artiste ni d'album.** La justesse ne baisse pas quand h12 propose le 5e ou le 10e morceau d'un même artiste (rangs 26 à 50 : 14 % pour le 1er, 13 % pour le 10e). Pour les albums, elle monte même : dans les 10 premières places, 27 % pour le 1er morceau d'un album, 53 % pour le 8e. Diversifier les 50 (limiter le nombre de morceaux par artiste) ferait donc perdre.
- **Les doublons d'œuvre** (deux versions du même morceau) sont un peu moins justes que les autres à rang égal (rangs 26 à 50 : 11 % contre 14 %), mais peu nombreux (5 % des candidats de ces rangs).

## 2. Les pistes, mesurées sur les impaires
Chaque piste réordonne les 200 premiers de h12, sans réapprendre h12. Les règles à la main ajoutent un terme à la note centrée-réduite de h12, avec un poids choisi sur les paires.

| # | Piste | Type | Réglage (paires) | Impaires |
|---|---|---|---|---|
| A | **Mélange h12 + 0,5 f12 + 0,5 g12b** (`t6_moyenne.py`) | évidente, déjà trouvée par `melange_scenarios.py` | f12 0,5 ; g12b 0,5 (grille de 25) | **+0,0012 [+0,0006 ; +0,0018]** |
| A | Même mélange à poids égaux | contrôle | aucun | +0,0009 [+0,0003 ; +0,0016] |
| A′ | Second étage qui corrige le mélange (LightGBM, classement par listes, 32 variables de contexte, `t8_residu.py`) | hors évidence | 5 arbres retenus | −0,0000 [−0,0002 ; +0,0001] sur le mélange |
| A″ | Second étage sur h12 seul (`t5_empileur.py`) | hors évidence | 50 arbres | +0,0000 [−0,0003 ; +0,0004] ; en version « oui ou non » −0,0010 |
| B | Rafale d'album : bonus en log du rang d'occurrence dans l'album (`t4_regles.py`) | hors évidence | 0,02 | +0,0001 [−0,0000 ; +0,0003] |
| B′ | Taille de l'album parmi les candidats | hors évidence | 0,05 | +0,0000 [−0,0003 ; +0,0003] |
| B″ | Rafale d'artiste (bonus ou malus) | hors évidence | 0 (aucun poids ne gagne) | 0 |
| C | Malus pour un doublon d'œuvre | évidente | 0,3 | −0,0000 [−0,0003 ; +0,0002] |
| D | Malus pour un artiste vu 1 à 5 fois | issue de l'autopsie | 0,1 | +0,0001 [−0,0001 ; +0,0004] |
| D′ | Bonus pour l'artiste du 10e visible (dérive vers la fin) | évidente | 0 | 0 |
| E | Malus pour la popularité au-dessus des visibles | issue de l'autopsie | 0,05 | +0,0001 [−0,0001 ; +0,0002] |
| F | Sources absentes des 153 variables de h12, en bonus de rang (`t7_sources.py`) : `deuxtours` | hors évidence | 0,1 | +0,0003 [−0,0001 ; +0,0008] |
| F | Idem `melange`, `melange_vt` | | 0,15 | −0,0003 et −0,0002 |
| F | Idem `als` (factorisation de la matrice playlists × morceaux), `cooc_pleine`, `voisins_1000` | hors évidence | 0 (aucun poids ne gagne) | 0 |

- **Le second étage n'apprend rien.** Arrêté sur un quart des paires, il garde 5 à 50 arbres. Sa correction s'appuie à 70 % sur le rang de h12 lui-même : les 32 variables de contexte (rafales, masses d'artiste et d'album, popularité, époque, dérive, concentration de nos 50) n'ajoutent rien à ce que h12, f12 et g12b savent déjà. C'est la même conclusion que Y2, W3 et R1 pour d'autres familles de variables.
- **L'ALS ne sert pas en bonus.** Elle ne propose que 46 % des cachés présents dans les 200 premiers de h12, et un bonus de rang fait perdre dès le poids 0,05 sur les paires.
- **`deuxtours`** est la seule source un peu prometteuse (+0,0003, l'intervalle touche 0). Elle n'est dans h12 que sous sa forme `deuxtours_b2`.

## 3. Ce qu'il faudrait pour l'intégrer
- **À brancher : le mélange par scénario**, qui existe déjà (`scripts/melange_scenarios.py`, poids titre + 10 : h12 1, f12 0,5, g12b 0,5). Gain attendu sur le test : +0,0012 × 0,5 ≈ **+0,0006** de score global, à revérifier sur V2 par l'équipe (je n'y ai pas touché).
- **Rien à ajouter au reclasseur pour ce scénario.** Aucune variable de cette nuit ne passe le seuil. Si le reclasseur est réentraîné de toute façon, les seules qui valent leur coût : `deuxtours` (rang et score de la source complète, pas seulement `deuxtours_b2`) et `nv_art` (nombre de visibles du même artiste, en valeur et non en part, car l'effet n'est pas régulier : négatif de 1 à 5, positif au-delà).
- **Où sont les points** : les cachés de la fin de la playlist (au-delà de la 50e place de la suite, 43 % des cachés, 4 à 7 % trouvés). Ils sont moins connus et d'une autre époque que les visibles. Une piste pour eux doit apporter des candidats nouveaux (une source qui va chercher plus loin), pas un tri.

## Limites
- Toutes les mesures portent sur V, déjà utilisé pour régler d'autres choses. L'écart du mélange est petit ; l'intervalle est apparié, mais le gain sur le test peut être plus faible.
- Le second étage n'a été essayé qu'avec un seul jeu de réglages (feuilles 15 ou 31, apprentissage 0,02 ou 0,05) ; pour les sous-échantillonnages, seuls 30 % des non-cachés ont servi à l'apprentissage.
- **Mémoire.** `t1_base.py` (1,07 Go), `t5a_variables.py` (pic 1,36 Go) et `t7_sources.py` (pic 1,16 Go) ont tourné sans le verrou : je l'ai vu après coup. `t5_empileur.py` est resté sous 0,6 Go. `t8_residu.py` a pris le verrou « lourd » (pic 0,72 Go).

## Rejouer
Depuis `track2` : `uv run --no-sync python -X utf8 "E:\Hack Deezer\data\_scratch\titre10\<script>"`, dans l'ordre `t1_base.py` (base compacte : candidats h12, f12 et g12b, visibles, cachés), `t2_controle.py`, `t3_autopsie.py`, `t3b_portrait.py`, `t4_regles.py`, `t5a_variables.py` (matrice des variables), `t5_empileur.py [rang|binaire] [ens]`, `t6_moyenne.py`, `t7_sources.py`, `t8_residu.py`. Sorties : les fichiers `.txt` de même nom. Outils communs : `commun.py` (notation et comparaison paires/impaires), `variables.py`.

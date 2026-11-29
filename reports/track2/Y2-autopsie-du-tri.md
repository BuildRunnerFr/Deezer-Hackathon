# Y2 · Autopsie du tri : les 25 morceaux « présents mais classés après la 50e place »

Mesures du 28 nov. 2026 (16 h 30 à 17 h 10). Décision débloquée : quelles variables et quels réglages ajouter au reclasseur (le modèle qui trie les quelque 930 candidats d'une playlist et garde les 50 premiers). Rien n'a été écrit dans le dépôt ni dans le cache ; scripts hors dépôt (voir « Rejouer »).

## 0. Version simple
Une bibliothécaire reçoit 930 livres par lecteur et en pose 50 sur la table. On pensait qu'elle se trompait de pile : 25 bons livres sur 100 restent dessous. En regardant ces 25 de près, on voit autre chose. Un quart seulement est juste sous la table (places 51 à 100), et rien ne les distingue des mauvais livres posés à leur place : mêmes sources, même ressemblance aux morceaux fournis. Les trois autres quarts sont loin (après la place 100), avec des indices faibles partout. J'ai donné 45 variables nouvelles à un reclasseur d'essai : le score monte de 0,0016 (0,0020 avec les 21 meilleures). **Le tri est presque au bout de ce que nos indices permettent ; le « 0,40 avec un tri parfait » suppose de connaître la réponse, on ne peut pas le viser.** Ce qui reste à prendre côté tri tient dans la dernière section et pèse moins d'un morceau sur les 25. Aller plus loin demande une information que nous n'avons pas encore.

## Repères
- **Reclasseur rejoué.** Les prédictions par couple (playlist, candidat) n'avaient pas été gardées. J'ai réentraîné le reclasseur de l'Arbitre à l'identique (63 variables, 7 sources, mêmes réglages) sur 4 000 playlists de la moitié paire de V, puis classé les 7 000 playlists de la moitié impaire (6 539 127 lignes). Score 0,1942 (NDCG 0,2371, Recall 0,1644) contre 0,1952 pour l'Arbitre sur ces mêmes playlists ; 41,4 propositions communes sur 50. Le portrait vaut donc pour le vrai reclasseur.
- **Raté** : morceau caché, candidat, classé après le 50e rang. **Faux positif** : morceau non caché classé dans les 50. **Trouvé** : caché et dans les 50. **Justesse** : part de vrais cachés parmi des candidats.
- **AUC interne** : pour une variable, chance qu'un vrai caché ait une valeur plus haute qu'un faux candidat de la même playlist et de la même tranche de rang du reclasseur. 0,50 = la variable n'apprend rien de plus au reclasseur.
- **Écart apparié** : différence de score entre deux modèles notés sur les mêmes playlists, avec son intervalle à 95 % entre crochets.
- Comptes : sur 100 cachés pris un par un, 63 absents, 25 ratés, 12 trouvés ; en moyenne par playlist (comme le score officiel) 58, 25, 17.

## 1. À quel rang sont les ratés (7 000 playlists, 502 681 cachés)
| Scénario (playlists) | Absents | Trouvés | Ratés 51-100 | Ratés 101-300 | Ratés après 300 |
|---|---|---|---|---|---|
| Titre + 10 (3 524) | 60,9 | 12,6 | 6,1 | 11,5 | 9,0 |
| 10 morceaux (705) | 63,1 | 12,4 | 5,9 | 11,4 | 7,1 |
| 5 morceaux (706) | 65,3 | 12,2 | 5,7 | 10,1 | 6,7 |
| Titre + 1 (684) | 64,9 | 10,3 | 5,0 | 10,2 | 9,7 |
| 25 au hasard (678) | 49,0 | 20,5 | 8,8 | 14,5 | 7,1 |
| Titre seul (703) | 80,9 | 6,4 | 3,5 | 7,4 | 1,8 |
| Tous (7 000) | 63,0 | 12,4 | 5,9 | 11,0 | 7,7 |

- **Un quart des ratés est entre 51 et 100, les trois quarts sont au-delà** (45 % entre 101 et 300, 31 % après 300) ; la part proche va de 24 à 29 % selon le scénario. Le problème est d'abord un manque de signal ; la finesse du tri ne concerne qu'un quart des ratés.
- **Il n'y a pas de falaise au rang 50.** Justesse par tranche de rang : 30,9 % (rangs 1 à 5), 19,7 % (11 à 20), 13,5 % (31 à 40), 11,8 % (41 à 50), 10,2 % (51 à 60), 9,0 % (61 à 75), 7,4 % (76 à 100), 5,5 % (101 à 150), 3,4 % (151 à 300), 0,9 % au-delà. Le 50e et le 60e candidat se valent presque : les départager demande un indice neuf.
- Recall@50 moyen si l'on pouvait garder plus de 50 morceaux : 0,164 à 50 ; 0,201 à 75 ; 0,229 à 100 ; 0,342 à 300 ; 0,416 avec tous les candidats.

## 2. Portrait (2 000 playlists tirées au hasard, 1 872 943 candidats)
| Propriété | Trouvés (17 944) | Ratés 51-100 (8 300) | Ratés après 100 (26 607) | Faux positifs (82 009) | Autres non cachés (1,74 M) |
|---|---|---|---|---|---|
| Fréquence médiane (playlists où il figure) | 389 | 392 | 369 | **644** | 198 |
| Nombre de sources qui le proposent ; part à une seule source | 4,6 ; 4 % | 3,9 ; 7 % | **2,3 ; 41 %** | 4,1 ; 7 % | 1,6 ; 68 % |
| Proposé par `voisins` (rang médian) | 94 % (25) | 91 % (85) | **50 % (299)** | 90 % (38) | 28 % |
| Proposé par `cooc` (rang médian) | 85 % (32) | 78 % (105) | 43 % | 76 % (54) | 25 % |
| Même artiste qu'un visible ; même album | 45 % ; 30 % | 33 % ; 16 % | 24 % ; 10 % | 41 % ; 25 % | 18 % ; 7 % |
| A un vecteur Deezer | 89 % | 92 % | 93 % | 92 % | 88 % |
| Cosinus moyen avec les visibles (centre) | 0,91 | 0,89 | 0,85 | 0,89 | 0,76 |
| Cooccurrence moyenne avec les visibles | 0,093 | 0,060 | 0,032 | 0,061 | 0,015 |
| Part de sa version dans son œuvre ; version minoritaire | 0,82 ; 21 % | 0,78 ; 25 % | 0,77 ; 27 % | 0,79 ; 21 % | 0,74 ; 31 % |
| Rang dans un vote de toutes les playlists voisines | 37 | 112 | 320 | 50 | 526 |
| Poids des 50 voisines les plus proches qui le contiennent | 0,13 | 0,05 | 0,02 | 0,07 | 0,00 |

Les deux dernières lignes sont calculées hors titre seul (1 779 512 candidats).

- **Les ratés proches (51 à 100) sont les jumeaux des faux positifs** : 3,9 sources contre 4,1, cosinus 0,89 contre 0,89, cooccurrence 0,060 contre 0,061. Aucune des 63 variables ne les sépare.
- **Les ratés lointains (76 % des ratés) sont faibles sur tous les indices** : la moitié n'est pas dans les 300 premiers de `voisins`, 41 % ne viennent que d'une source. Le reclasseur n'a aucune raison de les remonter.
- **La différence la plus nette entre ratés et faux positifs** : le nombre de sources et la présence dans `voisins` pour les lointains ; ensuite la popularité (un faux positif figure dans 1,7 fois plus de playlists) et le lien d'artiste ou d'album avec un visible (41 % contre 24 à 33 %). Qui prend la place des ratés ? Des morceaux connus, proposés par quatre sources à la fois, souvent d'un artiste déjà visible.
- **Le tri lui-même n'a pas de biais de popularité.** Dans une même playlist et une même tranche de rang (rangs 11 à 150), la fréquence a une AUC interne de 0,485 à 0,494 : rien à corriger. Le biais est en amont : 32 % des cachés figurent dans moins de 20 playlists, mais seulement 16 % des cachés présents parmi les candidats (7 000 playlists) ; une fois candidats, ils sont trouvés aussi souvent que les autres (38 % contre 30 à 36 %).
- **AUC interne des variables existantes et de 45 nouvelles, tranches 51 à 150** : aucune ne dépasse 0,53. Les meilleures : poids des 50 voisines les plus proches 0,52 ; cooccurrence moyenne 0,52 ; tout le reste entre 0,48 et 0,52 (œuvres, titres, compteurs d'artiste, source `vecteurs_propages`).
- Vecteur Deezer et version dans l'œuvre : pas de différence utile entre ratés et faux positifs.

## 3. Les faux positifs sont-ils « presque bons » ? (82 009 faux positifs, 2 000 playlists)
- **Même œuvre qu'un caché sous un autre identifiant : 4,3 %.** Détail : 1,25 % où la bonne version est aussi dans nos 50 ; 1,56 % où elle est candidate mais après 50 ; 1,47 % où elle n'est candidate nulle part. L'erreur de version pure coûte donc 3,0 % des places, soit 1,2 place par playlist et au plus 1,7 caché sur 100.
- **Même album qu'un caché : 10,4 %. Même artiste qu'un caché : 34,5 %. Aucun lien : 64,6 %.** Les non-cachés des rangs 51 à 100 font presque pareil (7,2 %, 30,3 %, 68,9 %) : les faux positifs ne sont pas plus « proches du but » que leurs suivants.
- Par scénario, même artiste qu'un caché : 53 % en « 25 au hasard », 31 à 38 % avec 1 à 10 visibles, 19 % en titre seul.
- **54 % des places vont à des artistes dont aucun morceau n'est caché.** Sur les 46 % restantes la justesse est de 38,8 % ; pour ces artistes bien choisis, 17 944 cachés trouvés, 15 023 ratés et 13 957 absents des candidats. Se tromper d'artiste coûte plus que se tromper de titre, mais les variables d'artiste essayées (§5) n'y changent presque rien.

## 4. Par playlist (7 000 playlists)
- Recall@50 par playlist : moyenne 0,164, médiane 0,104, premier quart sous 0,042, dernier dixième au-dessus de 0,387. Le meilleur quart des playlists porte 62 % du rappel en titre + 10 (54 % en « 25 au hasard », 76 % en titre seul).
- **Zéro trouvé : 9,7 % des playlists** (2,1 % sans aucun bon candidat, 7,6 % avec de bons candidats tous classés après 50). Par scénario : titre seul 29,9 %, titre + 1 : 9,9 %, 10 morceaux 8,5 %, titre + 10 : 7,8 %, 5 morceaux 7,8 %, 25 au hasard 1,2 %.
- **Le tri réussit là où les sources réussissent** : corrélation de rangs de 0,85 entre le Recall@50 d'une playlist et la part de ses cachés présents parmi les candidats.
- Playlists à zéro contre les autres (hors titre seul, 466 contre 5 831), en médianes : 32 cachés contre 56 ; fréquence des visibles 43 contre 142 ; 4 bons candidats contre 22 ; place dans le fichier 0,31 contre 0,52.
- Place dans le fichier (dixièmes, 620 à 640 playlists chacun) : Recall 0,335 au début, 0,076 à la fin, alors que le nombre de cachés trouvés reste entre 6 et 13 par playlist. Variété d'artistes (10 visibles) : un seul artiste 0,234 ; 7 à 9 artistes 0,145.
- **Marché d'après les visibles** (hors titre seul) : Brésil 0,222 (955 playlists), espagnol 0,211 (709), allemand 0,178 (239), anglais 0,173 (1 307), **français 0,155 (2 092)**, inconnu 0,143 (995). Les playlists françaises, les plus nombreuses, sont les moins bien servies, dès les sources (0,40 de cachés présents contre 0,55 pour le Brésil).
- **Une playlist difficile se prévoit.** Un petit modèle croisé prédit le Recall@50 avec une corrélation de rangs de 0,46 avant tout calcul (place, nombre et fréquence des visibles, variété, titre), 0,60 avec la force des listes des sources, 0,65 avec les scores du reclasseur. Le cinquième annoncé le plus dur fait 0,045 (19 % de zéros), le plus facile 0,374 (3 %). Cela ne donne pas de levier de tri (chaque playlist reçoit ses 50 places, X7 §1) : cela dit où manquent des candidats.

## 5. Variables essayées dans un petit reclasseur
Appris sur 4 000 playlists de la moitié paire (tous les cachés + 25 % des autres candidats, 1 015 404 lignes), noté sur 3 000 playlists de la moitié impaire, mêmes réglages que l'Arbitre. Référence à 63 variables : 0,1930.
| Variante | Variables | Écart de score | Écart de Recall@50 |
|---|---|---|---|
| Même référence, deux autres graines (le germe des tirages aléatoires) | 63 | +0,0003 et +0,0006 | +0,0003 et +0,0006 |
| N : vote dense des playlists voisines | +9 | +0,0008 [−0,0000 ; +0,0018] | +0,0008 |
| L : contexte de liste | +12 | +0,0011 [+0,0001 ; +0,0022] | +0,0010 |
| O + T + V : œuvres, titres, `vecteurs_propages` | +23 | +0,0006 [−0,0003 ; +0,0015] | +0,0005 |
| **L + N** | +21 | **+0,0020 [+0,0009 ; +0,0031]** | +0,0019 |
| Les 45 (L, N, O, T, V, centre des 20 premiers candidats) | +45 | +0,0016 [+0,0004 ; +0,0027] | +0,0014 |

- Le bruit de graine vaut 0,0003 à 0,0006 : prise seule, aucune famille n'en sort nettement. Seul L + N s'en détache, et les 24 autres variables n'ajoutent rien par-dessus.
- Le gain de L + N est concentré : « 25 au hasard » +0,0064, 5 morceaux +0,0039, 10 morceaux +0,0037, titre + 10 : +0,0009 (la moitié du test).
- Plus de playlists d'entraînement : 4 000 → 7 000 donne +0,0011 [+0,0004 ; +0,0017] (7 000 playlists notées), autant qu'une famille de variables.

## Les cinq variables ou réglages à ajouter au reclasseur, classés par morceaux récupérables
Unité : cachés retrouvés en plus sur 100 (Recall@50 × 100). À comparer aux 25 visés : tout ce qui suit, cumulé, en reprend moins d'un.
1. **Apprendre sur les 60 000 playlists de B au lieu de 7 000.** Estimé +0,3 à +0,5 (extrapolation : +0,09 mesuré ici de 4 000 à 7 000 ; X7 mesure +0,002 à +0,003 de score par doublement sur son mini-modèle). Coût : table huit fois plus grande ; ne garder que 25 % des non-cachés pour tenir en mémoire (X7 : −0,0002).
2. **Famille L, contexte de liste : +0,10 mesuré seul, +0,19 avec N.** Pour chaque candidat, calculé sur la liste des candidats de sa playlist, sans la vérité : `rang_rrf` = son rang par somme des rangs réciproques ; `q_x` = rang de x dans la playlist ÷ nombre de candidats, pour x = `co_moy`, `co_cond_moy`, `cos_moy`, `freq` ; `art_rrf` = somme des `rrf` des candidats du même artiste ÷ somme des `rrf` de la playlist ; `art_n`, `art_top50` (candidats du même artiste, au total et parmi les 50 premiers par `rrf`), `art_rang` ; `alb_rrf`, `alb_n`, `alb_top50`. Coût : quelques secondes par lot, à partir de la table déjà écrite.
3. **Famille N, vote dense des voisines : +0,08 mesuré seul.** Poids d'une playlist voisine p : s(p) = Σ sur les visibles v contenus dans p de ln(1 + nombre de playlists ÷ fréquence de v), divisé par la racine de la longueur de p. Pour TOUT candidat c de l'union, même absent de `voisins` : `vd_s1` = Σ s(p) des voisines qui contiennent c ÷ Σ s(p) ; `vd_s2` avec s² ; `vd_k50`, `vd_k500` sur les 50 et 500 voisines les plus proches ; `vd_apres` (c placé après le dernier visible commun) ; `vd_art` (même somme pour l'artiste de c) ; `vd_part_art` = `vd_s1` ÷ `vd_art` ; `q_vd_s1` (rang de `vd_s1` dans la playlist) ; `vd_nb` (log du nombre de voisines : son échelle change entre V et le test, à passer en quantile comme le dit X7 §5). Coût mesuré : 39 s pour 4 000 playlists, 4 fils, 0,66 Go, avec l'index inversé déjà sur le disque.
4. **Réglages de X7 (troncature à 300 et poids IDCG(m)) : +0,15 d'après son mini-modèle**, non remesuré ici.
5. **Familles déjà prêtes (œuvres, titres, `vecteurs_propages`) : +0,05, non distinguable du bruit.** À brancher puisque le code existe, sans rien en attendre ; `vecteurs_propages` sert par ses candidats nouveaux ; comme variable, son apport n'est pas mesurable.
- Hors classement, non mesuré : un indice d'une autre nature (factorisation de la matrice playlists × morceaux, ou vecteurs appris sur l'ordre de nos playlists), donné comme variable à tous les candidats. C'est la seule piste qui apporte une information absente des 63 + 45 variables.

## Ce qui ne sert à rien
- Chercher « la » variable manquante parmi les propriétés du morceau : vecteur présent ou non, part de la version, autre version visible ou mieux classée, compteurs d'artiste (AUC interne 0,49 à 0,51).
- Corriger la popularité dans le tri : pas de biais à l'intérieur d'une playlist ; les morceaux rares manquent parmi les candidats et, une fois candidats, sont classés comme les autres.
- Compter sur le vote dense pour sauver les ratés absents de `voisins` : leur rang médian y est 434 sur 930 (626 pour les non-cachés du même cas, 13 226 ratés).
- Une règle de version : 3 % des places en jeu, et les variables d'œuvre ne déclenchent rien (voir aussi Y1 §6, X7 §6).
- Traiter à part les playlists annoncées difficiles : prévisibles, mais sans arbitrage possible entre playlists.
- Viser 0,40 : il suppose de connaître la réponse. Côté tri, la marge réaliste est de +0,004 à +0,008 de score, si les gains s'additionnent.

## Limites
- Reclasseur rejoué sur 4 000 playlists (0,001 sous celui de l'Arbitre) ; essais du §5 sur 3 000 playlists, une graine par variante : un écart sous +0,001 n'est pas un résultat.
- Tout est mesuré sur V, déjà utilisé pour d'autres réglages ; rien n'a été contrôlé sur V2.
- Les œuvres viennent de `cache/oeuvres.parquet` écrit à 16 h 30 ; les variables de titre de 16 h 29.
- Le vote dense lit au plus 2 000 playlists par morceau visible (une sur k au-delà).

## Rejouer
Scripts `a1_pred.py` à `a10_complements.py`, `a6n_noyau.py`, sorties `a*.txt`, dans `C:\Users\Adem\AppData\Local\Temp\claude\d030aea2cca265ad\63240507-8ff2-41e0-ae12-b31b223b758e\scratchpad\y2` (dossier temporaire). Lancement : `track2\.venv\Scripts\python.exe -X utf8 <script>` depuis `track2`. Pic de mémoire : 1,37 à 1,39 Go pour `a1` et l'assemblage de la table d'essai (sans réservation : les deux places « lourd » étaient prises), moins de 1 Go ailleurs ; le premier essai à trois variantes a duré 8 minutes au lieu de 5, machine chargée.

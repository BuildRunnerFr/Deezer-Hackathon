# J1 · Les 250 diagnostics des juges, et ce qu'en dit la validation entière

Mesures du 28 nov. 2026, lecture seule. Décision débloquée : quelles règles des juges coder en premier. Modèle mesuré : `arbitre-d12` (nos 50 actuelles), **0,2009** sur V (14 000 playlists ; moitié paire 0,2036, impaire 0,1981). Les juges ont vu les 50 de `c8s_hybride` (≈ 0,197). Base des juges : 250 playlists ratées (marché fr 149, en 37, br 27, es 21, autres 16 ; 41 ou 42 par scénario), 3 531 morceaux ratés diagnostiqués, dont 3 027 jugés devinables (1 996 « un peu », 1 031 « clairement »).

| Famille de règles | Playlists (sur 250) | Ratés devinables visés | Mesure sur V (14 000 playlists) | Gain mesuré (moitié impaire) |
|---|---|---|---|---|
| 1. Plafonner les places par artiste selon la variété du début | 63 | 173 (nouvel artiste de la scène) | 35 % des playlists ont plus de 10 places sur un artiste ; ces places sont justes à 23,8 %, les autres places des mêmes playlists à 16,2 % | **−0,0002** [−0,0004 ; −0,0001] ; un K unique : K = 50, soit aucun plafond |
| 2. Blocs d'artiste, artiste « terminé », ordre alphabétique | 32 | 161 (rafale, même artiste) | début ≥ 5 visibles : artiste des 2 derniers visibles juste à 23,5 %, artiste visible « clos » 20,6 %, nouvel artiste 18,2 % | remonter l'artiste en cours : **−0,0007 à −0,0039** |
| 3. Vider l'album ou la compilation en cours (pistes de compte ≥ 1) | 73 | 183 | 4,8 % des cachés viennent d'un album visible, nous en avons déjà 56 % ; nos places « album visible » sont justes à 25,8 % (autres 18,1 %) | remonter 2 à 10 pistes d'album : **−0,0006 à −0,0029** |
| 4. Une seule fiche par chanson, choix de la version | 80 | 217 (autre version) | 65 % des playlists ont deux versions d'une œuvre dans nos 50 ; le 2e exemplaire est juste à 12,1 % | dédoublonner : **−0,0016** [−0,0020 ; −0,0012] ; reléguer en fin de liste : 0,0000 |
| 5. Caler la popularité sur celle du début | 46 | — (vise « trop de tubes » : 31 faux positifs) | 21 % de nos places sont 10 fois plus vues que la médiane du début (10 % des cachés), justes à 12,6 % contre 21,3 % | reléguer : **−0,0012** ; retirer : **−0,0125** |
| 6. Lire le titre comme un usage, une humeur, un genre | 117 | 248 (mot du titre) | non mesuré ; les 10 premiers de la source `titre` absents de nos 50 sont justes à 3 à 6 % | non mesuré |
| 7. Consensus des sources | 31 | 1 seul raté devinable était dans le top 10 de ≥ 3 sources | 0,10 % des cachés sont dans le top 10 de ≥ 3 sources et hors de nos 50 ; ces candidats sont justes à 6,5 % (nos rangs 41-50 : 12,4 %) | les faire entrer : **−0,0001 à −0,0012** |
| 8. Caler l'époque (fenêtre, récence, génération) | 97 | 383 (tube d'époque, sortie récente) | non mesuré | non mesuré |
| 9. Marché, pays, langue | 79 | — (11 « mauvais pays ») | non mesuré | non mesuré |
| 10. Répartir entre grappes de genre au prorata | 31 | — (12 « trop concentré ») | non mesuré (le plafond n° 1 en couvre une partie) | non mesuré |
| 11. Invités, featurings, alias | 16 | 18 | non mesuré | non mesuré |

Une règle peut entrer dans plusieurs familles (classement par mots-clés du texte « SI … ALORS »). « Ratés visés » = ratés devinables de la catégorie correspondante, dans les playlists de la famille. Les fourchettes [ ; ] sont des intervalles à 95 %.

## 0. Version simple
Les juges ont regardé 250 échecs, comme un médecin qui ne verrait que les patients que le traitement n'a pas guéris. Sur ces échecs, « trop d'un même artiste », « deux fois la même chanson » et « on a ignoré ce que cinq sources disaient » sautent aux yeux. Sur les 14 000 playlists, ces trois choix du modèle paient en moyenne : les défaire coûte des points à chaque essai. Les points sont ailleurs : 72 % des morceaux cachés ne figurent dans aucune de nos listes de candidats, et 44 % des ratés « devinables » des juges n'ont été proposés par aucune source.

## Repères
- **Justesse** : part des propositions qui sont vraiment cachées. **Compte** : nombre de playlists, visibles par les sources, qui contiennent le morceau. **Œuvre** : une même chanson sous plusieurs fiches (album, compilation, réédition).
- **Score** : moyenne harmonique du NDCG@50 (les bons morceaux sont-ils en haut ?) et du Recall@50 (quelle part des cachés retrouve-t-on ?). **Reclasseur** : le modèle qui range les candidats de toutes les sources. **Source** : un générateur de candidats.
- **Moitié paire / impaire** : on règle sur les playlists paires de V, on note sur les impaires, pour ne pas se juger soi-même.
- **Liste étendue** (pour combler une place retirée) : nos 50, puis les rangs 51-200 du classement d12, puis l'union des 50 premiers de chaque source par rang réciproque (somme de 1/(60 + rang)), sans visible ni morceau de compte 0.

## 1. Synthèse des juges
Catégories des 3 531 ratés (total · devinables · clairement devinables) : nouvel artiste de la même scène 647 · 590 · 86 ; tube de l'époque 542 · 536 · 163 ; même artiste, autre morceau 522 · 515 · 212 ; rafale d'un nouvel artiste 339 · 257 · 46 ; autre version 318 · 303 · 153 ; imprévisible 266 · 1 · 0 ; mot du titre 258 · 255 · 116 ; autre album d'un artiste visible 206 · 203 · 93 ; même album qu'un visible 156 · 156 · 127 ; sortie récente 78 · 55 · 1 ; divers (BO, compilation sœur, alias, ordre alphabétique…) 199 · 156 · 34.

Par scénario (devinables) : « titre seul » est dominé par le mot du titre (112 sur 439) ; « titre + 25 au hasard » par le nouvel artiste (113) et le même album (78) ; « titre + 10 » par le tube d'époque (111) et la rafale (71). Par marché : fr 1 785 devinables (59 % des 3 027), en 446, br 323, es 275 ; le Brésil et l'Espagne ont peu de « tube d'époque » (14 et 18) et beaucoup de « même artiste » (89 et 59).

Faux positifs (une catégorie principale par playlist, sur 250) : trop concentré 57, trop de tubes 52, bon artiste mauvais morceau 20, mauvaise époque 18, mauvaise version 17, trop diversifié 14, mauvais pays 14, intrus suivi 13, divers 45.

Où étaient les ratés devinables (2 779 retrouvés dans les lots d'entrée) : 1 218 (44 %) jamais proposés par aucune source, 170 (6 %) au-delà du rang 200, 710 (26 %) entre 51 et 200 dans une source, 681 (25 %) dans les 50 premiers d'une source mais pas retenus. 131 des jamais proposés ont un compte 0 : inaccessibles au vrai test.

Règles interdites : 18 règles demandent des morceaux « vus dans 0 playlist » (9760, 13467, 4128, 7811, 157, 8145…). Elles sont reformulées ici en « pistes de compte ≥ 1 » (famille 3).

Exemples réels (numéro de playlist dans V) : 1 : 9656 « au plus 3 titres de son artiste », 6420 « 2 titres par artiste si tous les visibles sont d'artistes différents » ; 2 : 7539 « bonus au dernier artiste visible, malus aux blocs précédents », 12409 « artistes triés par ordre alphabétique : prendre ceux d'après » ; 3 : 268 « finir l'album dans l'ordre des pistes », 1495 « volumes voisins de la compilation » ; 4 : 7023 « une fiche, scores cumulés », et à l'inverse 9554 « proposer les deux éditions les plus vues » ; 5 : 7314 « fréquence entre 0,2 et 3 fois la médiane visible » ; 6 : 12197 « love », 8486 « ménage » ; 7 : 4818, 13010 « poids principal à jumeaux » ; 8 : 2148 « année N : sorties de N-5 à N » ; 9 : 6945 « titre en portugais : marché Brésil » ; 10 : 4085 « mêmes proportions de pays et de décennies que le début » ; 11 : 8720 « morceaux où l'artiste visible est invité ».

## 2. Les trois mesures (V entier, 14 000 playlists, nos 50 de d12)
### (a) Doublons de chanson
- 65,0 % des playlists ont au moins deux versions d'une même œuvre dans nos 50 (c8s_hybride, vu par les juges : 62,9 %). Places gaspillées : 1,81 en moyenne, 2,78 quand il y en a, jusqu'à 46.
- Le 2e exemplaire (rang moyen 33) est juste à 12,1 %, contre 15,4 % en moyenne au même rang : moins bon, mais meilleur que la réserve qui le remplacerait (rangs 51-60 : 10,7 %). Il est juste à 14,0 % quand le 1er l'est, 11,6 % sinon.
- Pourquoi : 43 % des vraies suites contiennent elles-mêmes deux versions d'une œuvre (2,1 % des cachés sont une 2e version).
- 4 332 places (dans 16,8 % des playlists) sont une autre version d'un morceau visible, justes à 15,4 % (17,3 % attendus au même rang).
- Simulations : une fiche par œuvre, comblée par la liste étendue, −0,0016 [−0,0020 ; −0,0012] ; plus retrait des versions de visibles −0,0020 [−0,0025 ; −0,0015] ; 2e exemplaire relégué en fin de nos 50 : 0,0000.

### (b) Concentration
| Variété du début (artistes distincts / visibles) | Playlists | Part de notre artiste n° 1 | Part de l'artiste n° 1 des cachés | Playlists à plus de 10 places sur un artiste | K choisi sur la moitié paire |
|---|---|---|---|---|---|
| 0 visible | 1 404 | 18 % | 18 % | 24 % | aucun plafond |
| 1 visible | 1 364 | 24 % | 18 % | 37 % | aucun |
| ≤ 0,3 | 2 137 | 52 % | 39 % | 85 % | aucun |
| 0,3 à 0,5 | 1 386 | 30 % | 25 % | 60 % | aucun |
| 0,5 à 0,7 | 1 902 | 22 % | 18 % | 39 % | aucun |
| 0,7 à 0,9 | 3 102 | 14 % | 13 % | 18 % | aucun |
| > 0,9 | 2 705 | 10 % | 9 % | 5 % | K = 4 (impair : 0,2019 → 0,2007) |
- Nous concentrons un peu plus que la vraie suite (52 % contre 39 % quand le début est peu varié). Dans les 4 887 playlists (35 %) où un artiste reçoit plus de 10 places (23 en moyenne), ces places sont justes à 23,8 %, contre 16,2 % pour les autres places des mêmes playlists et 18,5 % en moyenne.
- La justesse ne baisse pas avec la répétition : 1re place d'un artiste 18,6 %, 2e 17,4 %, 3e 17,3 %, 6e à 10e 19,5 %, 11e à 20e 20,3 %.
- « Au plus K par artiste », K choisi par tranche sur la paire, comblé par la liste étendue : −0,0002 [−0,0004 ; −0,0001] sur l'impaire ; comblé par l'union des sources seule (méthode de la consigne) : −0,0003 [−0,0005 ; −0,0002].

### (c) Consensus écarté
- 37 389 cachés (3,7 % de 1 004 509) sont dans les 10 premiers d'au moins 3 sources ; 1 010 sont absents de nos 50 (2,7 % d'entre eux, 0,10 % de tous les cachés ; 5,6 % des playlists en ont un).
- Justesse selon le nombre de sources qui placent le candidat dans leur top 10 (hors visibles) : 1 → 8,0 %, 2 → 14,9 %, 3 → 19,4 %, 5 → 26,5 %, 8 → 36,6 %, 12 → 62,2 %. Le modèle prend déjà 82 % des « 3 sources » et 94 % des « 5 sources » ; ceux qu'il laisse sont justes à 6,5 % et 10,1 %, sous nos rangs 41-50 (12,4 %).
- Les 14 215 candidats « ≥ 3 sources » écartés : 9 430 classés 51-200 par le modèle (justes à 8,5 %), 2 214 autre version d'un visible (5,5 %), 1 114 autre version d'un des 50 (4,7 %), 1 457 hors des 200 (2,7 %), 0 de compte 0. Ni filtre ni valeur manquante : des décisions du modèle.
- Forcer leur entrée (≥ 3 à ≥ 6 sources, 3 à 10 par playlist, en queue, après le rang 10 ou le rang 25) : de −0,0001 à −0,0012 sur l'impaire, jamais positif.
- **Playlist 4818, « Irmão Lázaro — Eu Sou de Jesus »** : caché, compte 397, top 10 de 6 sources (3e de voisins, cooc, suites, album, artiste_vote ; 4e de voisins_oeuvre). Pas de filtre, pas de doublon (aucune autre version visible ou proposée), pas de valeur manquante : il est dans la table du reclasseur (9 sources, rang réciproque 0,116 contre 0,078 en médiane pour nos 50). c8s, vu par les juges, le classait 64e : décision du modèle. **d12 le classe 20e : il est dans nos 50 actuelles.**
- Les juges écrivent 88 fois « N sources » dans leurs indices ; 84 cas retrouvés : avec d12, 11 sont maintenant dans nos 50, 64 classés 51-200, 9 hors des 200. Un seul (4818) était dans le top 10 de 3 sources ou plus ; les autres sont « proposés par plusieurs sources » à des rangs profonds.

## Les trois corrections à coder d'abord
À ne pas coder : dédoublonnage, plafond par artiste, entrée forcée du consensus, pénalité de popularité, remontée de l'album ou de l'artiste en cours. Tous sont mesurés négatifs ci-dessus, et dans chacun des six scénarios les candidats 51-120 de chaque type (même album, même artiste, nouvel artiste) sont moins justes que nos rangs 41-50. Le reclasseur range déjà bien ce qu'il a ; il manque des candidats. Rappel moyen : 0,170 dans nos 50, 0,237 à 100, 0,310 à 200 ; 72 % des cachés ne sont dans aucune de nos listes (200 du classement + 50 premiers de chaque source).
1. **Source « tubes de l'époque et du marché »** (source, puis reclasseur réentraîné avec ses variables n_ et r_). Formule : fenêtre = [année médiane des visibles − 3 ; année du dernier visible + 2] (sans visible : fenêtre médiane des playlists au même titre) ; score(t) = part des playlists d'entraînement de même marché estimé, dont l'année médiane tombe dans la fenêtre, qui contiennent t ; compte ≥ 1, ni visible ; 200 par playlist. Plafond : 9,6 % des cachés sont vus au moins 1 000 fois et absents de nos listes, 20,2 % vus 100 à 999 fois. Vise « tube d'époque » (536 devinables, dont 202 des 524 retrouvés jamais proposés) et « sortie récente ».
2. **Source « catalogue des artistes visibles »** (source). Formule : part(a) = visibles de l'artiste a / visibles ; d(a) = 1 si a est parmi les 2 derniers visibles, 0 sinon ; score(t) = part(a) × (1 + d(a)) × log(1 + compte(t)) pour tout morceau t de a de compte ≥ 1 non visible ; 100 par playlist. Plafond : 3,95 % des cachés (≈ 39 700) sont d'un artiste visible et absents de nos listes ; nos places actuelles sur ces artistes sont justes à 20 à 24 %. Vise « même artiste » et « autre album d'un artiste visible » (718 devinables ; 248 des retrouvés jamais proposés ou au-delà du rang 200).
3. **Source « autres éditions », et interdiction du dédoublonnage** (source et post-traitement). Formule : pour chaque visible et chacun de nos 50, ses autres versions de la même œuvre de compte ≥ 1, score = score du parent × part de la version (`part_validation` en validation, `part_test` au dépôt), remises au reclasseur avec la variable « rang de la version dans son œuvre » ; en post-traitement, ne jamais retirer un 2e exemplaire. Plafond : 1,4 % des cachés ; vise « autre version » (303 devinables ; 112 des 177 retrouvés jamais proposés ou au-delà de 200).

Gains non mesurés à ce jour : chacune passe `comparer.comparer_fichiers` sur V, notée sur la moitié impaire, avant toute fusion.

## Ce que les juges ont mal vu
- **Biais de sélection** : 250 échecs choisis, pas un échantillon. Les trois défauts qu'ils citent le plus (concentration, doublons, consensus) sont des choix qui paient en moyenne.
- **Concentration** : la 11e à 20e place sur un même artiste (20,3 %) est plus juste que la 1re place d'un artiste (18,6 %). « Trop concentré » (57 faux positifs) est vrai sur leurs exemples, faux sur 14 000 playlists.
- **Doublons** : deux versions ne sont pas une place perdue ; 43 % des vraies suites en contiennent aussi. Trois juges le disent eux-mêmes (9554, 9920, 2177 : « proposer deux éditions »).
- **Consensus** : un seul raté devinable sur 2 779 relevait vraiment du consensus (4818), déjà réglé par d12.
- **« Devinable » surestimé** : 44 % des ratés devinables ne sont proposés par aucune source ; leurs indices viennent souvent de la culture du juge (« ballade culte des années 90 »), que le modèle n'a pas sous la main.
- **Ancienne version** : ils ont vu c8s_hybride, pas d12 ; une partie des reproches (4818, 11 des 84 cas cités) est déjà réglée.
- **Morceaux vus 0 fois** : 18 règles en demandent ; c'est la fuite corrigée ce soir (cachés en validation, inexistants au test).

## Reproduire
Scripts et résultats bruts hors dépôt, dans `C:\Users\Adem\deezer-cache\juges\synthese\` : `p1_comptes.py` (comptes des juges), `p2_prep.py` (liste étendue, consensus), `p2_mesures.py` → `mesures.json` (mesures a, b, c et simulations), `p3_cas.py` → `cas.json` (4818 et cas cités), `p4_essais.py` (relégations, popularité), `p5_reserve.py` (réserve 51-120 par type), `p6_lots.py` (statut des ratés, familles), `p7_complements.py`, `p8_plafonds.py` (plafonds des trois sources). Lancer depuis `E:\Hack Deezer\track2` avec `.venv\Scripts\python.exe -X utf8 <script>`, `p2_prep.py` en premier ; pic mémoire 789 Mo, 150 s pour `p2_mesures.py`.

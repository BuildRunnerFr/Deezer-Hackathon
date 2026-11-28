# R · Le dépôt final du dimanche matin : mode d'emploi

Session « Socle et radiographie », 28 nov. 2026, 16 h 45. Durées et mémoires **mesurées le 28 nov.** sur le PC (0,8 à 4,3 Go de mémoire vive libres, disque `E:` lent) ; « Mac » = les deux Mac de l'équipe (24 Go, socle construit en 84 s d'après la session principale). Le piège du dernier dépôt : les sources sont recalculées sur tout l'entraînement, leurs scores bruts changent d'échelle, et le reclasseur appris sur B + V ne le sait pas. Les deux contrôles de `banc.depot_final` servent à le voir avant de brûler un créneau.

## Les dix lignes
1. **Rien à reconstruire si le socle est là** : `python -c "from banc import cache; s = cache.charger(); print(s.infos['construit_le'], cache.version_decoupe())"`. Sinon, sur un Mac de préférence : `python -m banc.cache --sans-audio` (PC : 810 s, pic 3,4 Go ; Mac : 84 s), `python -m banc.masquage` (découpe v1, règle 20 / 35), `python -m banc.oeuvres` (PC : 86 s, pic 3,8 Go).
2. **Sources du test sur TOUT l'entraînement** (session Candidats) : `python -m banc.modeles.lancer produire test`. Durées relevées sur V au journal : voisins 69 s (2,3 Go), cooccurrence 197 s (3,5 Go), suites 44 s, jumeaux 15 s, artiste 38 s (4,7 Go). Sur le PC une source à la fois ; les six en parallèle demandent un Mac.
3. **Source et variables de titre** (session Titres) : `python -m banc.titres.mesurer test` puis `python -m banc.titres.variables test` (144 s et 2,7 Go sur V ; 296 s et 3,8 Go sur B).
4. **Table de variables du test** (session Arbitre, `banc.arbitre.table`) : 27 s + 33 s pour 6,5 millions de lignes, pic 4,1 Go. Au-dessus de ce que le PC offre souvent : à lancer sur un Mac, ou seule sur le PC.
5. **Validation adverse, avant d'entraîner le reclasseur final** : `python -m banc.depot_final adverse "<table V pair>+<table V impair>" <table test> 100000` (22 s, moins de 1 Go, aucun verrou). AUC ≤ 0,52 : on continue. Au-dessus : les variables listées sont à recaler (rang ou quantile dans leur propre jeu), puis on relance. Pour vérifier qu'il ne reste rien : cinquième argument = variables à écarter, séparées par des virgules.
6. **Reclasseur final** (session Arbitre) : appris sur B + V, nombre d'arbres fixé d'avance sur B → V, contrôle unique sur V2. La chaîne « 8 sources, 15 000 playlists de B » a été annoncée à 20 min par l'Arbitre ; durée du modèle final sur B + V entier : **non mesurée**, à chronométrer samedi soir.
7. **Écriture du fichier** : sur le PC, `banc.arbitre.depot.ecrire(pred, "<nom>")` écrit `C:\Users\Adem\deezer-cache\soumissions\<hhmm>-<nom>.csv` et le valide. Depuis un Mac, on reçoit un parquet d'entiers (`playlist_idx`, `track_idx`, `rang`) : `python -m banc.depot_final convertir <predictions.parquet> <sortie.csv> [reference.csv]` vérifie, répare en le disant, écrit, valide et compare (10 s ; aller-retour identique à l'octet près sur `1641-arbitre-b8.csv`). Un score de V annoncé par un Mac se vérifie par `python -m banc.depot_final convertir <predictions_V.parquet> --decoupe V` (7 s, écrit au journal).
8. **Contrôle du fichier contre le dernier fichier déposé** : `python -m banc.depot_final fichier <candidat.csv> <reference.csv>` (8 s). Repère du 28 nov. : `1607-arbitre-s7.csv` contre `1439-voisins.csv` = 32,7 morceaux communs sur 50 (24,6 pour « titre seul », 35,4 pour « 25 au hasard »), 0,01 % de morceaux jamais vus à l'entraînement, rang de fréquence médian 10 622, aucune alerte. Une alerte ou un recouvrement qui s'effondre dans un scénario = on ne dépose pas, on cherche.
9. **Dépôt** : par la session principale seulement, un créneau par heure. Garder un fichier « sûr » déjà déposé et contrôlé ; le fichier final doit avoir passé les lignes 5 et 8 ; rien après 11 h 05 (plan d'attaque).
10. **Garde-fous de la machine** : deux travaux lourds au plus sur le PC (`banc.ressources`), viser moins de 2,5 Go par travail, ne jamais lancer `uv add` ou `uv sync` le dimanche (31 min de blocage de `uv run` mesurées pour PyTorch) : lancer `track2\.venv\Scripts\python.exe` ou `uv run --no-sync`. Le premier `import torch` lit 4 Go sur `E:` (plus d'une minute).

## État du décalage au 28 nov., 16 h 40 (tables `s7` de l'Arbitre, celles du dépôt de 16 h 52)
| Variables gardées | AUC V contre test | Lecture |
|---|---|---|
| Les 63 | **0,731** | décalage net |
| Sans `freq` | 0,581 | `freq` porte 75 % du gain du classifieur, alors que sa moyenne est la même des deux côtés (5,567 et 5,561) : fréquence ramenée à deux totaux d'occurrences différents, les valeurs possibles ne tombent pas aux mêmes endroits |
| Sans `freq`, `freq_ecart`, `pop` | 0,582 | `pop` et `freq_ecart` sont innocentes |
| Sans `freq` ni les sept `m_<source>` (score brut maximal de chaque source) | **0,497** | plus rien : les 53 autres variables sont indiscernables |

Variable seule la plus parlante : `m_voisins` (AUC seule 0,544, moyenne 2,071 sur V contre 2,220 sur le test, soit +0,16 écart-type), ce que le rapport X7 annonçait (+23 % sur le score brut de `voisins`). **À faire avant le dépôt final** : remplacer `freq` et les `m_<source>` par leur rang ou leur quantile dans leur propre jeu (règle 3 du §5 de X7), puis relancer la ligne 5 jusqu'à une AUC sous 0,52. Ce que ce décalage coûte en score n'est pas mesuré ici ; X7 l'estime à quelques dix-millièmes pour les scores bruts.

Autre relevé utile : 62,1 % des listes de `1607-arbitre-s7.csv` contiennent deux versions d'une même œuvre (59,8 % pour `voisins`), alors que 32,7 % des playlists réelles en contiennent (X6) : des places à regagner avec la table des œuvres.

## Non vérifié
- Les durées des lignes 2 à 4 viennent du journal et des journaux de l'Arbitre sur V et B, pas d'un passage réel de la chaîne « test sur tout l'entraînement » de bout en bout.
- Les durées sur Mac ne sont pas mesurées par moi (84 s pour le socle, d'après la session principale).
- Le coût réel du décalage en score public reste à lire sur l'écart « local − public » des dépôts successifs.

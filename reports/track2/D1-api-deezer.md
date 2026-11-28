# D1 · L'API publique de Deezer : ce qu'elle apporte au track 2

Écrit le 28 nov. 2026 vers 18h. Décision à éclairer : enrichir cette nuit 20 000 artistes et 30 000 albums, et suivre ou non la piste des « playlists copiées ». Scripts : `C:\Users\Adem\deezer-cache\connaissances\api\scripts\`. Tout est mesuré sur l'entraînement et sur la découpe V, jamais sur le test. Aucune playlist d'utilisateur n'a été interrogée.

## En bref
- **Playlists copiées sur l'éditorial** : le phénomène existe (1,6 % des playlists d'entraînement), mais nos « voisins » le captent déjà. Apport neuf mesuré : 1,2 % des morceaux cachés, sur 6 % des playlists. Je ne recommande pas d'en faire un générateur.
- **Dates, genres, artistes proches** : l'enrichissement marche très bien (99,7 % des artistes retrouvés), le signal est faible une fois le rang des voisins connu. À donner au reclasseur comme variables, sans en attendre un saut.
- **Le passage à l'échelle tourne** en tâche de fond, fin estimée vers 22h15.

## 1. Playlists copiées sur les playlists éditoriales de Deezer
**Collecte.** 28 comptes éditoriaux officiels, trouvés dans les classements publics (`/chart/{genre}/playlists`, `/editorial/{genre}/charts`) : les éditeurs « … Deezer … Editor », « Deezer Editors », « Deezer Best Of », « Deezer Setlist », « Deezer Originals », « Deezer Next », et « Deezer Charts » (les tops par pays, dont France, Brésil, Espagne, Mexique, Argentine, Colombie). 1 880 playlists lues, 1 873 avec morceaux, 129 012 lignes, 79 576 chansons distinctes.

**Rattachement à nos morceaux** (artiste + titre normalisés : minuscules, sans accents, sans parenthèses ni mention d'édition) : **89,0 %** des lignes ont une version chez nous, 88,9 % une version présente dans une playlist d'entraînement.

**(a) Combien de nos utilisateurs copient ?** Sur 999 999 playlists d'entraînement :
| Mesure | ≥ 50 % | ≥ 80 % |
|---|---|---|
| Playlist contenue dans une même playlist éditoriale | 1,63 % | 0,30 % |
| Idem, hors listes géantes (« Coups de cœur » de 2 400 titres) | 1,31 % | 0,25 % |
| Playlist qui reproduit une playlist éditoriale de 20 morceaux ou plus | 1,13 % | 0,25 % |
| L'un ou l'autre | 2,12 % | |

Les plus copiées : « Les hits de Noël 2026 » (577 playlists), « Disney Les Classiques » (548), « Rock Essentials » (359), « Best of Hits 2015 » (284).

**(b) Sur V, que retrouve-t-on des cachés ?** Règle de validation appliquée : un morceau ne compte que s'il est présent dans la vue autorisée et que c'est la version qu'on proposerait.
| Playlists de V dont les visibles recoupent une playlist éditoriale | Nombre | Cachés dans cette playlist éditoriale | Dont absents des voisins | Rappel des voisins seuls |
|---|---|---|---|---|
| à 50 % ou plus, 5 visibles ou plus | 842 (6,0 %) | 10,7 % | **1,17 % des cachés** (712) | 40,0 % |
| à 80 % ou plus, 5 visibles ou plus | 179 (1,3 %) | 20,5 % | 1,50 % (166) | 52,6 % |
| à 80 % ou plus, 10 visibles ou plus | 113 (0,8 %) | 25,7 % | 1,73 % (122) | 58,3 % |

Sans la règle de validation, la première ligne afficherait 15,5 % au lieu de 10,7 % : le piège gonfle bien le résultat. Coût : 259 propositions par playlist pour 3 % de bonnes. Neuf fois sur dix, ce que l'éditorial trouve est déjà dans les voisins. Explication probable : une playlist éditoriale copiée par 500 utilisateurs existe 500 fois dans l'entraînement, et ces copies sont voisines les unes des autres.

Comme variable du reclasseur (« le candidat est dans la playlist éditoriale appariée ») : 14,2 % de cachés contre 8,4 % pour les autres candidats ; à rang de voisins égal (51 à 300), 7,6 % contre 6,4 %. Utile, modeste, et limité à 6 % des playlists (20 % si on descend à 30 % de recoupement).

**(c) Titres.** 2,36 % des playlists d'entraînement (23 635) portent le titre d'une playlist éditoriale, mais ce sont surtout des mots courants (« lounge », « good vibes », « nouvel an », « apéro », « sleep »). Leur contenu ne suit pas : 7,5 % de morceaux communs en moyenne, 60 % n'en ont aucun. Sur V, scénario « titre seul » : 37 playlists concernées, 7,1 % des cachés retrouvés, 85 morceaux absents des voisins. Négligeable.

**(4) La date.** Notre jeu de données est très récent : il contient des albums sortis jusqu'en novembre 2026 (227 pour ce seul mois dans l'échantillon enrichi), 96 % du « Top France » d'aujourd'hui, 97 % du « Top Brazil », 100 % de « Les titres du moment ». Seules « Les nouveautés du vendredi » de cette semaine manquent (7 %). L'écart de date ne fausse donc presque rien pour l'état actuel des playlists. Il reste une limite de fond : un utilisateur a copié la playlist telle qu'elle était le jour de sa copie, et l'API ne donne que la version d'aujourd'hui. Les playlists figées (« Best of Hits 2015 », Disney, Noël) sont celles où la copie se voit le mieux.

**Limites de cette collecte.** Depuis une adresse française, les classements ne montrent que les éditeurs français et un éditeur latino ; les éditeurs brésiliens et hispaniques n'apparaissent pas (seuls leurs tops par pays sont pris). Les comptes de labels présents dans les classements (Digster, Filtr, Topsify : quelques centaines de playlists) ont été écartés, car ce ne sont pas des comptes officiels de Deezer.

## 2. Nos identifiants
`song_id`, `album_id` et `artist_id` sont des codes anonymisés (du type `53b3da4e-d491-…`), pas des identifiants Deezer. On passe donc par la recherche par nom, puis on vérifie.

## 3. Sonde, puis tête de liste
Débit réel : 7,0 requêtes par seconde en sonde (1 176 requêtes, aucun refus), 5,5 à 6 en régime de croisière ; quand l'API répond « quota », le script fait une pause et reprend.

| | Trouvés | Détail |
|---|---|---|
| Artistes, rangs 1 à 100 | 100 / 100 | tous confirmés par leurs albums ou leurs titres phares |
| Artistes, vers le rang 10 000 | 99 / 100 | manque « Nature Sounds » |
| Artistes 1 à 2 000 (fait) | 1 994 / 2 000 | manquent « Various Artists », « Musique De Film »… ; fans, genre dominant et artistes proches pour plus de 99 % d'entre eux |
| Albums par la recherche, rangs 1 à 100 | 95 / 100 | date 100 %, genre 99 %, type 100 % |
| Albums par la recherche, vers le rang 15 000 | 90 / 100 | date 100 %, genre 92 % ; manquent surtout des compilations |
| Albums 1 à 5 000 (fait) | 4 507 datés | 91,5 % des présences en playlist ; 4 295 avec genre |

L'astuce qui rend la nuit courte : une seule requête donne tous les albums d'un artiste avec date, genre et type. Les 2 000 premiers artistes ont ainsi daté 152 000 de nos albums, bien au-delà des 30 000 visés. 99,97 % des artistes proches renvoyés existent dans notre catalogue.

## 4. Les quatre mesures (1 000 playlists de V, tête de liste seulement)
L'AUC est la probabilité qu'un morceau caché soit mieux noté qu'un candidat quelconque : 0,5 = hasard, 1 = parfait.

- **(a) L'année des visibles prédit celle des cachés.** Corrélation 0,70 avec l'année de l'album, **0,82** avec la plus ancienne année connue de la chanson ; écart médian de 2 ans.
- **(b) Pour départager les candidats, c'est mince.** Écart d'année : AUC 0,534 ; à rang de voisins égal, 0,513 à 0,525. Même genre que le genre majoritaire des visibles : AUC 0,528 ; à rang égal, 0,516 à 0,523 (8,6 % de cachés contre 6,9 %). Les voisins proposent déjà des morceaux de la bonne époque et du bon genre.
- **Année écrite dans le titre** (« années 80 », « été 2020 » : 3,9 % des playlists de V) : AUC 0,567, et 0,577 en « titre seul » (7,8 % de cachés dans la bonne période contre 4,7 % hors période). C'est le meilleur usage de la date.
- **(c) Artistes proches.** 16,5 % des cachés ont un artiste « proche » (selon Deezer) d'un artiste visible. Mais 97 % d'entre eux sont déjà dans les 300 premiers de notre vote d'artistes. **Apport neuf : 0,53 % des cachés** (352 morceaux), pour 23 artistes nouveaux proposés par playlist dont 1,24 % utiles.
- **(d) Couverture** des couples (playlist, candidat), avec 2 000 artistes : année de l'album 56 %, année de la chanson 63 %, genre 62 %, fans 60 %. Attendu avec 20 000 artistes : autour de 80 % (ils pèsent 83 % des présences).

Piège à connaître : la date Deezer d'un best-of ou d'un remaster est celle de la réédition (« ABBA Gold » : 2005). D'où la colonne `annee_oeuvre`, la plus ancienne année parmi les versions d'une même chanson.

## 5. Ce que je recommande
1. Brancher `morceaux_api.parquet` dans le reclasseur dès maintenant : écart entre `annee_oeuvre` du candidat et médiane des visibles, écart à l'année du titre, part des visibles du même genre, `type_album`, `fans_artiste`. Gain attendu petit, coût nul.
2. Ajouter la variable « candidat présent dans la playlist éditoriale appariée » seulement si le reclasseur a de la place : elle ne touche que 6 % des playlists.
3. Ne pas faire des artistes proches ni des playlists éditoriales des générateurs de candidats : moins de 1,2 % de cachés nouveaux.

## 6. Passage à l'échelle : état et reprise
Fait : artistes 1 à 2 000, albums 1 à 5 000. En cours depuis 17h59 : artistes 2 001 à 20 000, puis albums 5 001 à 30 000. Estimation (pas une mesure) : 3 h 15 pour les artistes, 55 min pour les albums, fin vers 22h15. Les tables sont réécrites tous les 2 000 éléments.

Suivre : `Get-Content C:\Users\Adem\deezer-cache\connaissances\api\journal.log -Tail 5`. Arrêter proprement : créer un fichier vide `STOP` dans le dossier `api`. Reprendre (rien n'est redemandé, tout est en cache) :
```
cd C:\Users\Adem\deezer-cache\connaissances\api\scripts
$env:DZ_DEBIT="6.5"; & "E:\Hack Deezer\track2\.venv\Scripts\python.exe" -X utf8 02_enrichir.py
```
Refaire les tables seules : `consolider.py`. Rejouer les mesures : `07_mesure_signal.py 1000`, `07b_annee_du_titre.py`, `06_editorial_mesures.py`, `06b_editorial_complements.py`.

## 7. Fichiers (dans `C:\Users\Adem\deezer-cache\connaissances\api\`)
- `morceaux_api.parquet` : ligne = entier de morceau ; `annee`, `annee_oeuvre`, `annee_artiste`, `genre`, `genre_source` (1 album, 2 artiste), `type_album` (0 album, 1 single, 2 EP, 3 compilation), `fans_artiste` ; -1 si inconnu. Aujourd'hui : année connue pour 47 % des présences en playlist, 53 % avec `annee_oeuvre`.
- `artistes_api.parquet` (identifiant Deezer, fans, 3 genres dominants, années, confiance de 0 à 3), `albums_api.parquet` (date, genre, type, confiance), `artistes_proches.parquet` (artiste, rang, artiste proche ramené à nos entiers).
- `editorial_playlists.parquet`, `editorial_morceaux.parquet`, `editorial_cle_de_morceau.npy` (pour chaque morceau, sa chanson éditoriale ou -1).
- `cache_*.jsonl` : toutes les réponses de l'API ; `res_artistes.jsonl`, `res_albums.jsonl` : résultats au fil de l'eau.

## Questions pour Adem
1. Élargir la collecte aux comptes de labels (Digster, Filtr, Topsify) ? a) non, on s'arrête là (mon choix par défaut : le mécanisme « les copies sont déjà voisines » jouera pareil) ; b) oui, 20 minutes de collecte pour le vérifier.
2. Chercher les éditeurs brésiliens et hispaniques par une recherche de comptes ? a) non (défaut) ; b) oui, mais c'est hors des points d'accès fixés au départ.

# Format commun des candidats (figé le 28 nov. à 14:00)

Code : `track2/src/banc/candidats.py`. Toute source (voisins, cooccurrence, titre, vecteurs…) écrit et relit par ce module.

1. **Un fichier par source et par découpe** : `RACINE/candidats/<decoupe>/<source>.parquet` (compression zstd), `RACINE` = `candidats.racine()` = `C:\Users\Adem\deezer-cache\` (disque rapide). `<decoupe>` vaut `V`, `V2`, `B`, `test` (et `controles` pour les 128 playlists hors score). Toujours passer par `candidats.chemin(source, decoupe)`. Avant 14:40 le dossier était `data/_cache/candidats/` : un processus lancé avant écrit encore là-bas (déplacer le fichier ou relancer).
2. **Quatre colonnes** : `playlist_idx` (int32), `track_idx` (int32), `score` (float32), `rang` (int16).
3. `playlist_idx` = numéro de ligne de la playlist dans sa découpe : ligne `i` de `cache.charger_decoupe("V")`, ou ligne `i` de `socle.test` pour `test`. Ce n'est pas la ligne d'entraînement.
4. `track_idx` = entier de morceau du cache (`socle.ids_de(...)` rend l'identifiant Deezer).
5. `score` : plus grand = meilleur, fini (ni NaN ni infini), échelle propre à chaque source (ne pas comparer deux sources par leur score brut).
6. `rang` : 1 = meilleur candidat de la playlist ; **300 candidats au plus** par playlist.
7. **Tri** : `playlist_idx` croissant, puis `rang` croissant. À score égal, le plus petit `track_idx` passe devant.
8. **Jamais un morceau visible** de la playlist, jamais deux fois le même morceau dans une playlist. Une playlist sans candidat n'a aucune ligne (c'est permis).
9. **Écrire** : `candidats.ecrire("ma_source", "V", playlist_idx, track_idx, score, parametres={...})`. La fonction retire les visibles et les doublons, trie, numérote, coupe à 300, puis écrit le parquet et un `ma_source.json` (réglages, heure, nombre de lignes).
10. **Relire** : `candidats.lire("ma_source", "V")` rend une table polars et refuse un fichier aux mauvais types.
11. **Les playlists à compléter** : `e = candidats.entree("V")` donne `e.visibles_indptr`, `e.visibles_indices`, `e.titres`, `e.scenario`, `e.lignes` (ligne dans la matrice des sources) et la vérité `e.masques_*`.
12. **Ce qu'une source a le droit de lire** : `candidats.vue("V")` = A entier + parties visibles de B, V, V2 ; `candidats.vue("test")` = tout l'entraînement + parties visibles des 7 000 playlists du test. Rien d'autre, sinon fuite.
13. **Mesurer** : `m = candidats.mesurer([table1, table2], e, repli=candidats.vue("V").populaires())` puis `print(candidats.afficher(m))` : score officiel global, par scénario et par moitié de la découpe, `r@k` (part des morceaux cachés dans les k premiers candidats) et `pl@k` (le Recall@50 qu'un classement parfait de ces k candidats donnerait) pour k = 50, 100, 300. Pour plusieurs tables : union des k premiers de chacune, classement par rangs réciproques (`candidats.fusionner`).
14. **Passer aux 50 propositions** : `candidats.predictions(table, len(e), repli, e.visibles)` rend un tableau `(n, 50)`, complété par les morceaux populaires quand une playlist a moins de 50 candidats.
15. Nom de source : minuscules, sans espace, réglage important dans le nom si deux variantes coexistent (`voisins_k2000`, `titre_exact`).

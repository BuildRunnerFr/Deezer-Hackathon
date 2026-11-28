# Track 2 : ce qui est attendu, exactement

Sources : https://hackdeezer.unaite.fr/info, le salon Discord `#data-challenge`, le site du hackathon. Lu le 28 nov. 2026. `[?]` = non vérifié.

## La tâche
On reçoit le début d'une playlist Deezer. Il faut proposer **50 morceaux distincts, classés de 1 à 50**, sans reprendre les morceaux déjà fournis. C'est noté sur des morceaux cachés.

## Les données (dans `data/`, jamais dans git, jamais hors de la machine)
- `playlists/train/playlists_train-*.parquet` : `playlist_id`, `title`, `nb_tracks`, `nb_distinct_artists`, `nb_distinct_albums`, `nb_favorites` (nombre d'utilisateurs qui ont ajouté la playlist), `tracks` (liste ordonnée de `song_id`). Taille du corpus : inconnue tant qu'on n'a pas téléchargé [?] ; les partitions visent 340 Mo par fichier.
- `playlists/test-input/playlists_test_input-000000000000.parquet` : `playlist_id`, `title` (présent ou non selon le scénario), `tracks` (morceaux fournis). 7 000 playlists évaluées, plus 128 playlists « de contrôle de provenance », facultatives et hors score.
- `tracks/tracks_metadata-*.parquet` : `song_id`, `album_id`, `artist_id`, `lyrics_id` (facultatif), `song_title`, `album_title`, `artist_name`, `lyrics_extract` (500 caractères au plus, facultatif), `popularity_rank` (1 = le moins populaire, 1 000 000 = le plus populaire, 0 = sans classement), `collaborative_embedding` (liste d'entiers de −127 à 127, facultatif) et son `collaborative_embedding_scale`. L'embedding collaboratif est « appris à partir des cooccurrences du morceau avec d'autres morceaux dans les playlists et les sessions d'écoute ».
- `embeddings-audio/tracks_audio_embeddings-*.parquet` (facultatif) : `song_id`, `audio_embedding`, `audio_embedding_scale`.
- Les identifiants sont anonymisés et restent des chaînes de caractères. Pour retrouver un vecteur : entiers × échelle.

## Les six scénarios du test
| Scénario | Playlists | Part |
|---|---|---|
| Titre seul, aucun morceau | 702 | 10 % |
| Titre + premier morceau | 682 | 10 % |
| Cinq premiers morceaux, sans titre | 710 | 10 % |
| Dix premiers morceaux, sans titre | 722 | 10 % |
| Titre + dix premiers morceaux | 3 500 | 50 % |
| Titre + 25 morceaux tirés au hasard | 684 | 10 % |

## Le score
Moyenne harmonique du NDCG@50 et du Recall@50, chacun moyenné sur les playlists évaluées.
- Recall@50 : part des morceaux cachés retrouvés dans les 50 propositions.
- NDCG@50 : pareil, mais une bonne réponse compte plus en haut de liste. L'idéal (IDCG) est borné à min(50, nombre de morceaux cachés).
- Le score vaut 0 si l'une des deux moyennes vaut 0. Arrondi à trois décimales au classement ; égalité = ex æquo.

## La soumission
- Un CSV UTF-8, virgules, en-tête `playlist_id,rank,track_id` ; `track_id` = le `song_id`. 50 lignes par playlist, soit 350 000 lignes.
- **Une soumission valide par heure et par équipe.** Un CSV refusé se corrige et se renvoie tout de suite.
- Le score affiché après chaque dépôt porte sur **une partie restreinte** du test (classement public). **Le classement final est calculé sur le reste**, révélé à la fin.
- Dépôt sur le site (« Mon équipe → Mes soumissions »). Fin du build : dimanche 29 nov. à 12h00.
- Fournis sur la page Info : un exemple de CSV, un script d'évaluation Python, un notebook de départ XGBoost.

## Règles
- Bibliothèques, API et modèles open source autorisés. Le code est écrit pendant le hackathon.
- Dataset réservé au hackathon : ni redistribution ni publication. Usage de données externes (autres jeux de playlists) : le règlement ne l'interdit pas (bibliothèques, API et modèles open source autorisés) ; **décision d'Adem le 28 nov. : autorisé pour le track 2**, voir `docs/decisions.md`. Question posée à la mentor Clémence Vast à 15h35, sans réponse à 18h15. Limite gardée : jamais un jeu qui pourrait contenir des playlists du test (par exemple toute collection de playlists Deezer).
- Équipe de 4 au plus sur la plateforme, à faire valider par un admin pour débloquer le téléchargement. Liens de téléchargement valables 3 heures.

## Classement public le 28 nov. à 13h30
| Équipe | Score | NDCG@50 | Recall@50 |
|---|---|---|---|
| theodoraTEAM | 0,180 | 0,217 | 0,154 |
| Deezcovery | 0,172 | 0,209 | 0,147 |
| Référence (baseline) | 0,036 | 0,048 | 0,029 |

## Notre machine
Portable Windows 11 : processeur 14 cœurs (20 fils), **15,7 Go de mémoire vive**, carte graphique RTX 5060 Laptop avec 8 Go, 806 Go libres sur `E:` (exFAT), 32 Go libres sur `C:`, WSL Ubuntu installé. Environ 22 heures restantes.

## Ce qu'on a déjà
`track2/` : banc de test local (masque des playlists d'entraînement selon les six scénarios, mêmes proportions, calcule le score officiel), deux modèles de départ (titres populaires, cooccurrence item-item), écriture et contrôle du CSV. 35 tests verts, sur données de synthèse seulement.

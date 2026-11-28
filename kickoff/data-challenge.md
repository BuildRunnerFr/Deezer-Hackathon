# Data challenge : le dataset, le test et la soumission

Recopié de la page « Data Challenge » de l'espace équipe du site du hackathon. Il sert au track 2 (lot #16) et aux lots du track 1 qui utilisent les embeddings (lot #14). Les données restent dans `data/`, jamais dans git.

## Les fichiers

Chemins relatifs au dossier `participants` du téléchargement. Lire ensemble toutes les partitions d'un même jeu de données, et garder les identifiants anonymisés en chaînes de caractères.

| Fichier | Contenu |
|---|---|
| `playlists/train/playlists_train-*.parquet` | Playlists complètes, pour entraîner et tester en local |
| `playlists/test-input/playlists_test_input-000000000000.parquet` | Les 7 000 playlists de test et leurs morceaux fournis |
| `tracks/tracks_metadata-*.parquet` | Métadonnées des morceaux, dont la popularité (`popularity_rank`) et l'embedding collaboratif (`collaborative_embedding`) |
| `embeddings-audio/tracks_audio_embeddings-*.parquet` | Embeddings audio (`audio_embedding`), facultatifs, téléchargés à part |

Chaque élément de la colonne `tracks` d'une playlist est un `song_id` des métadonnées et des embeddings audio. Le `song_id` est l'identifiant Deezer du titre : c'est lui qui va dans la colonne `track_id` de la soumission, et c'est le pont avec le lecteur et l'API du track 1.

Les partitions font environ 340 Mo. Le test est un seul petit fichier. Les nouveaux téléchargements contiennent aussi 128 playlists de contrôle de provenance : leurs recommandations sont facultatives et exclues du score. Pour retrouver le jeu de test d'origine, garder les lignes dont `playlist_id` est renseigné.

## Télécharger

Une fois l'équipe validée, la page « Jeux de données » génère des liens et un code, valables trois heures.

```sh
python3 download-datasets.py --output data            # demande le code
python3 download-datasets.py --output data --include-audio   # avec les embeddings audio
python3 download-datasets.py --output data --only test-input  # le test seul
```

Si le code expire, en générer un nouveau et relancer la même commande : le téléchargement reprend. Après une ancienne version, choisir un nouveau dossier pour ne pas lire de lignes en double.

## Lire avec DuckDB

```python
import duckdb
duckdb.sql("""
    SELECT song_id, song_title, artist_name, popularity_rank
    FROM read_parquet('data/tracks/tracks_metadata-*.parquet') LIMIT 20
""").fetchall()

# une playlist et ses morceaux
duckdb.sql("""
    WITH playlist AS (
        SELECT playlist_id, tracks
        FROM read_parquet('data/playlists/train/playlists_train-*.parquet') LIMIT 1
    )
    SELECT p.playlist_id, t.song_id, m.song_title, m.artist_name
    FROM playlist AS p
    CROSS JOIN UNNEST(p.tracks) AS t(song_id)
    LEFT JOIN read_parquet('data/tracks/tracks_metadata-*.parquet') AS m ON m.song_id = t.song_id
""").fetchall()
```

## Les embeddings sont quantifiés

Chaque vecteur a sa propre échelle : la plus grande valeur absolue du vecteur divisée par 127. Chaque coordonnée est divisée par l'échelle puis arrondie. Le fichier stocke des entiers de −127 à 127 (`<champ>`) et l'échelle en float32 (`<champ>_scale`). Un vecteur nul a une échelle nulle.

Vecteur approché = codes × échelle (le code 64 avec une échelle de 0,02 donne 1,28). L'échelle peut servir de variable supplémentaire, pour garder l'amplitude du morceau si l'on normalise ensuite le vecteur.

```python
from pathlib import Path
import numpy as np, pyarrow.parquet as pq

pattern, field = "data/embeddings-audio/tracks_audio_embeddings-*.parquet", "audio_embedding"
# pattern, field = "data/tracks/tracks_metadata-*.parquet", "collaborative_embedding"
f = pq.ParquetFile(next(Path(".").glob(pattern)))
batch = next(f.iter_batches(batch_size=128, columns=["song_id", field, field + "_scale"]))
for row in batch.to_pylist():
    if row[field] is None or row[field + "_scale"] is None:
        continue
    vector = np.asarray(row[field], dtype=np.float32) * np.float32(row[field + "_scale"])
```

## Les six scénarios du test (7 000 playlists)

| Playlists | Ce qu'on a |
|---|---|
| 702 | Le titre seul, aucun morceau |
| 682 | Le titre et le premier morceau |
| 710 | Les cinq premiers morceaux, sans titre |
| 722 | Les dix premiers morceaux, sans titre |
| 3 500 | Le titre et les dix premiers morceaux |
| 684 | Le titre et 25 morceaux tirés au hasard |

## Le score

Score = moyenne harmonique du NDCG@50 et du Recall@50, chacun moyenné sur les playlists évaluées : `2 × NDCG × Recall / (NDCG + Recall)`. Il vaut zéro si l'une des deux vaut zéro. Le classement arrondit à trois décimales, et les égalités sont ex æquo.

Pour une playlist p, Tp est l'ensemble des titres masqués, et r(p,i) vaut 1 si le titre prédit au rang i en fait partie.

- DCG@50 = Σ (i = 1 à 50) r(p,i) / log2(i + 1)
- IDCG@50 = Σ (i = 1 à min(50, |Tp|)) 1 / log2(i + 1)
- NDCG@50 = DCG@50 / IDCG@50 : les bonnes réponses en haut de liste comptent plus.
- Recall@50 = Σ (i = 1 à 50) r(p,i) / |Tp| : la part des titres masqués retrouvés.

## La soumission

- Un CSV toutes les heures. Le score affiché porte sur une partie du test, avec un classement en direct sur cette même partie. Le classement final, révélé à la fin, porte sur le reste du test.
- 50 morceaux distincts par playlist, classés de 1 à 50, sans les morceaux déjà fournis : 350 000 lignes pour les 7 000 playlists.
- CSV UTF-8 séparé par des virgules, une ligne par prédiction, `playlist_id` du fichier de test, `song_id` dans `track_id` :

```csv
playlist_id,rank,track_id
playlist-exemple,1,track-exemple-a
playlist-exemple,2,track-exemple-b
```

La page fournit aussi un exemple de CSV, un script d'évaluation Python et un notebook de départ XGBoost (baseline naïve).

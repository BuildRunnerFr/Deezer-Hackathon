"""Contrôle brut des données du défi (étape 1). Lancer depuis track2/ :

    uv run python -X utf8 scripts/controle.py > ../data/_radio/controle.txt

Chaque bloc affiche sa requête puis son résultat. Rien n'est écrit ailleurs.
"""

import glob
import os
import sys
import time

import duckdb

D = "../data"
TRAIN = f"read_parquet('{D}/playlists/train/playlists_train-part-*.parquet', filename=true, file_row_number=true, union_by_name=true)"
TEST = f"read_parquet('{D}/playlists/test-input/playlists_test_input-0*.parquet')"
META = (
    f"read_parquet('{D}/tracks/tracks_metadata-part-*.parquet', filename=true, union_by_name=true)"
)
AUDIO = f"read_parquet('{D}/embeddings-audio/*.parquet', filename=true, union_by_name=true)"

FILTRE = sys.argv[1:]  # ex. `controle.py AUDIO` : seulement les blocs dont le titre commence ainsi
os.makedirs(f"{D}/_cache/_tmp", exist_ok=True)
con = duckdb.connect()
con.execute("SET memory_limit='1500MB'").fetchall()
con.execute(f"SET temp_directory='{D}/_cache/_tmp'").fetchall()
con.execute("SET threads=4").fetchall()
con.execute("SET preserve_insertion_order=false").fetchall()


def q(titre, sql):
    if FILTRE and not any(titre.startswith(f) for f in FILTRE):
        return
    debut = time.perf_counter()
    print(f"\n-- {titre}\n{sql.strip()}")
    try:
        con.sql(sql).show(max_rows=60, max_width=220)
    except Exception as erreur:  # noqa: BLE001 : on veut tout le rapport même si un bloc casse
        print(f"ERREUR : {erreur}")
    print(f"({time.perf_counter() - debut:.1f} s)")


print("== FICHIERS ==")
for motif in ("playlists/train", "playlists/test-input", "tracks", "embeddings-audio"):
    fichiers = sorted(glob.glob(f"{D}/{motif}/*"))
    total = sum(os.path.getsize(f) for f in fichiers)
    print(f"{motif}: {len(fichiers)} fichiers, {total / 2**30:.2f} Go")
    for f in fichiers:
        print(f"   {os.path.getsize(f) / 2**20:9.1f} Mo  {os.path.basename(f)}")

for nom, motif in (("TRAIN", "playlists/train"), ("META", "tracks"), ("AUDIO", "embeddings-audio")):
    q(
        f"{nom} : schéma physique (colonnes de la première partition) et types par partition",
        f"""SELECT name, type, converted_type, logical_type, count(DISTINCT file_name) AS partitions
            FROM parquet_schema('{D}/{motif}/*-part-*.parquet') WHERE name NOT IN ('schema', 'list')
            GROUP BY ALL ORDER BY min(column_id) NULLS FIRST, name""",
    )
    q(
        f"{nom} : lignes et groupes de lignes par partition",
        f"""SELECT file_name.regexp_extract('[^/\\\\]+$') AS fichier, count(*) AS groupes,
                   sum(num_rows) AS lignes FROM parquet_file_metadata('{D}/{motif}/*-part-*.parquet')
            GROUP BY ALL ORDER BY 1""",
    )

q(
    "TRAIN : lignes, identifiants vides, doublons d'identifiant (l'ancien export en avait)",
    f"""SELECT count(*) AS lignes, count(playlist_id) AS id_renseigne,
               count(*) FILTER (WHERE playlist_id = '') AS id_vide,
               count(DISTINCT playlist_id) AS ids_distincts,
               min(len(playlist_id)) AS long_id_min, max(len(playlist_id)) AS long_id_max
        FROM {TRAIN}""",
)
q(
    "TRAIN : identifiants en double, détail (mêmes listes ou non ?)",
    f"""WITH d AS (SELECT playlist_id, count(*) AS n, count(DISTINCT hash(tracks)) AS listes,
                          count(DISTINCT filename) AS fichiers
                   FROM {TRAIN} WHERE playlist_id IS NOT NULL GROUP BY 1 HAVING count(*) > 1)
        SELECT count(*) AS ids_en_double, sum(n) AS lignes_concernees, max(n) AS copies_max,
               count(*) FILTER (WHERE listes = 1) AS copies_identiques,
               count(*) FILTER (WHERE fichiers > 1) AS a_cheval_sur_deux_fichiers FROM d""",
)
q(
    "TRAIN : listes vides ou nulles, morceau nul, nb_tracks contre longueur réelle, répétitions",
    f"""SELECT count(*) FILTER (WHERE tracks IS NULL) AS liste_nulle,
               count(*) FILTER (WHERE len(tracks) = 0) AS liste_vide,
               count(*) FILTER (WHERE list_contains(tracks, NULL)) AS morceau_nul,
               count(*) FILTER (WHERE nb_tracks <> len(tracks)) AS nb_tracks_differe,
               count(*) FILTER (WHERE nb_tracks > len(tracks)) AS nb_tracks_plus_grand,
               count(*) FILTER (WHERE len(tracks) <> len(list_distinct(tracks))) AS avec_repetition,
               min(len(tracks)) AS mini, max(len(tracks)) AS maxi, sum(len(tracks)) AS occurrences
        FROM {TRAIN}""",
)
q(
    "TRAIN : titres (nuls, vides, majuscules, espaces, non ASCII, encodage cassé, forme Unicode)",
    f"""SELECT count(*) AS lignes, count(*) FILTER (WHERE title IS NULL) AS titre_nul,
               count(*) FILTER (WHERE trim(title) = '') AS titre_vide,
               count(*) FILTER (WHERE title <> lower(title)) AS avec_majuscule,
               count(*) FILTER (WHERE title <> trim(title)) AS espaces_au_bord,
               count(*) FILTER (WHERE regexp_matches(title, '[^\\x00-\\x7F]')) AS non_ascii,
               count(*) FILTER (WHERE regexp_matches(title, 'Ã.|â€|\\x{{FFFD}}')) AS encodage_casse,
               count(*) FILTER (WHERE title <> nfc_normalize(title)) AS non_nfc,
               count(DISTINCT title) AS titres_distincts, max(len(title)) AS long_max
        FROM {TRAIN}""",
)
q(
    "TRAIN : colonnes numériques (bornes)",
    f"""SELECT min(nb_tracks), max(nb_tracks), min(nb_distinct_artists), max(nb_distinct_artists),
               min(nb_distinct_albums), max(nb_distinct_albums), min(nb_favorites),
               max(nb_favorites), count(*) FILTER (WHERE nb_favorites = 0) AS zero_favori
        FROM {TRAIN}""",
)
q("TRAIN : trois lignes", f"SELECT * EXCLUDE (tracks), tracks[1:2] AS debut FROM {TRAIN} LIMIT 3")
q(
    "TEST : identifiants du test présents dans le train (0 attendu)",
    f"""SELECT count(*) AS ids_du_test_dans_le_train
        FROM {TEST} t SEMI JOIN {TRAIN} a USING (playlist_id)""",
)
q(
    "META : lignes, identifiants distincts, manquants, dimension et échelle de l'embedding",
    f"""SELECT count(*) AS lignes, count(DISTINCT song_id) AS ids,
               count(*) FILTER (WHERE song_id IS NULL) AS id_nul,
               count(*) FILTER (WHERE artist_id IS NULL) AS sans_artiste,
               count(*) FILTER (WHERE album_id IS NULL) AS sans_album,
               count(*) FILTER (WHERE song_title IS NULL) AS sans_titre,
               count(*) FILTER (WHERE lyrics_extract IS NULL) AS sans_paroles,
               count(*) FILTER (WHERE collaborative_embedding IS NULL) AS sans_collab,
               count(*) FILTER (WHERE coalesce(popularity_rank, 0) = 0) AS rang_nul,
               min(popularity_rank) AS rang_min, max(popularity_rank) AS rang_max,
               count(DISTINCT popularity_rank) AS rangs_distincts,
               min(len(collaborative_embedding)) AS dim_min,
               max(len(collaborative_embedding)) AS dim_max,
               min(collaborative_embedding_scale) AS echelle_min,
               max(collaborative_embedding_scale) AS echelle_max,
               count(DISTINCT artist_id) AS artistes, count(DISTINCT album_id) AS albums
        FROM {META}""",
)
q("META : trois lignes", f"SELECT * EXCLUDE (filename) FROM {META} LIMIT 3")
q(
    "META : valeurs extrêmes des embeddings collaboratifs (échantillon de 200 000 lignes)",
    f"""SELECT min(list_min(collaborative_embedding)) AS mini,
               max(list_max(collaborative_embedding)) AS maxi,
               avg(list_avg(collaborative_embedding)) AS moyenne
        FROM (SELECT * FROM {META} WHERE collaborative_embedding IS NOT NULL LIMIT 200000)""",
)
q(
    "AUDIO : lignes, identifiants, dimension, échelle, valeurs extrêmes (échantillon)",
    f"""SELECT (SELECT count(*) FROM {AUDIO}) AS lignes,
               (SELECT count(DISTINCT song_id) FROM {AUDIO}) AS ids,
               min(len(audio_embedding)) AS dim_min, max(len(audio_embedding)) AS dim_max,
               min(audio_embedding_scale) AS echelle_min, max(audio_embedding_scale) AS echelle_max,
               min(list_min(audio_embedding)) AS mini, max(list_max(audio_embedding)) AS maxi
        FROM (SELECT * FROM {AUDIO} LIMIT 100000)""",
)
q(
    "AUDIO : deux lignes",
    f"SELECT song_id, audio_embedding[1:6], audio_embedding_scale FROM {AUDIO} LIMIT 2",
)

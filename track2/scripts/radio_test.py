"""Radiographie du fichier de test seul (aucune donnée d'entraînement requise)."""

import duckdb

T = "'../data/playlists/test-input/playlists_test_input-000000000000.parquet'"
C = "'../data/playlists/test-input/playlists_test_input-controls-v1.parquet'"
con = duckdb.connect()


def q(titre, sql):
    print(f"\n-- {titre}\n{sql.strip()}")
    print(con.sql(sql))


q(
    "lignes, ids distincts, ids vides, titres nuls/vides",
    f"""
SELECT count(*) n, count(DISTINCT playlist_id) ids, sum((playlist_id IS NULL OR playlist_id='')::INT) ids_vides,
       sum((title IS NULL)::INT) titre_nul, sum((title='')::INT) titre_vide FROM {T}""",
)
q(
    "scénarios reconstitués (titre présent x nb de morceaux fournis)",
    f"""
SELECT (title IS NOT NULL) titre, len(tracks) nb, count(*) n FROM {T} GROUP BY ALL ORDER BY 1,2""",
)
q(
    "doublons de morceaux à l'intérieur d'une playlist de test",
    f"""
SELECT sum((len(tracks) <> len(list_distinct(tracks)))::INT) playlists_avec_doublon FROM {T}""",
)
q(
    "morceaux fournis : occurrences et distincts",
    f"""
SELECT count(*) occ, count(DISTINCT t) distincts FROM (SELECT unnest(tracks) t FROM {T})""",
)
q(
    "titres : minuscules ? longueur, distincts",
    f"""
SELECT count(*) n, sum((title = lower(title))::INT) minuscules, count(DISTINCT title) distincts,
       min(length(title)) lmin, median(length(title)) lmed, max(length(title)) lmax,
       sum((title <> trim(title))::INT) espaces_bords,
       sum(regexp_matches(title, '[^\x00-\x7f]')::INT) non_ascii
FROM {T} WHERE title IS NOT NULL""",
)
q(
    "top 30 des titres du test",
    f"""
SELECT title, count(*) n FROM {T} WHERE title IS NOT NULL GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 30""",
)
q(
    "format des playlist_id (longueur, tirets)",
    f"""
SELECT length(playlist_id) l, (playlist_id LIKE '%-%') tirets, count(*) n FROM {T} GROUP BY ALL""",
)
q(
    "CONTRÔLES : lignes, titres, nb morceaux, format id",
    f"""
SELECT count(*) n, count(DISTINCT playlist_id) ids, sum((title IS NOT NULL)::INT) avec_titre,
       min(len(tracks)) nb_min, max(len(tracks)) nb_max, min(length(playlist_id)) lid_min,
       max(length(playlist_id)) lid_max, sum((playlist_id LIKE '%-%')::INT) avec_tirets,
       count(DISTINCT tracks[1]) morceaux_distincts FROM {C}""",
)
q(
    "CONTRÔLES : ids ou morceaux présents dans le test principal",
    f"""
SELECT (SELECT count(*) FROM {C} c JOIN {T} t USING (playlist_id)) ids_communs,
       (SELECT count(DISTINCT c.tracks[1]) FROM {C} c
          JOIN (SELECT DISTINCT unnest(tracks) s FROM {T}) x ON x.s = c.tracks[1]) morceaux_dans_test""",
)
q("colonnes", f"DESCRIBE SELECT * FROM {T}")

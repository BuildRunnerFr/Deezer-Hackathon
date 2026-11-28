"""Union des candidats de plusieurs sources : une ligne par couple (playlist, morceau).

Pour chaque source `x`, trois colonnes : `s_x` (score brut), `r_x` (rang, 1 = meilleur) et
`n_x` (score divisé par le meilleur score de la source pour cette playlist, donc entre 0 et 1).
Un morceau que la source ne propose pas a ces trois colonnes vides (null).

    from banc.arbitre import union
    tables = union.lire_sources(["voisins", "titre"], "V")
    u = union.unir(tables, playlists=np.arange(1000))      # table polars triée
    u = union.etiqueter(u, e)                              # colonne `etiquette` (1 = caché)
"""

import numpy as np
import polars as pl

from banc import candidats


def lire_sources(
    sources, decoupe: str, absentes_permises: bool = False, plafonds: dict | None = None
) -> dict:
    """`{source: table}` au format commun. Une source sans fichier lève une erreur, sauf si
    `absentes_permises` (elle est alors omise). `plafonds` : `{source: n}` ne garde que les
    `n` premiers candidats de cette source."""
    tables = {}
    for nom in sources:
        if not candidats.chemin(nom, decoupe).exists():
            if absentes_permises:
                continue
            raise FileNotFoundError(f"Candidats absents : {candidats.chemin(nom, decoupe)}")
        tables[nom] = candidats.lire(nom, decoupe)
        if plafonds and nom in plafonds:
            tables[nom] = tables[nom].filter(pl.col("rang") <= plafonds[nom])
    return tables


def unir(tables: dict, playlists=None, n_max: int = candidats.N_MAX) -> pl.DataFrame:
    """Union des `n_max` premiers candidats de chaque source, triée par playlist puis morceau.

    `playlists` : numéros de playlists à garder (toutes par défaut).
    """
    choix = None
    if playlists is not None:
        choix = pl.DataFrame({"playlist_idx": np.asarray(playlists, dtype=np.int32)})
    parts = []
    for nom, t in tables.items():
        if choix is not None:
            t = t.join(choix, on="playlist_idx", how="semi")
        t = t.filter(pl.col("rang") <= n_max)
        maxi = pl.col("score").max().over("playlist_idx")
        parts.append(
            t.select(
                "playlist_idx",
                "track_idx",
                pl.col("score").alias(f"s_{nom}"),
                pl.col("rang").alias(f"r_{nom}"),
                pl.when(maxi > 0)
                .then(pl.col("score") / maxi)
                .otherwise(0.0)
                .cast(pl.Float32)
                .alias(f"n_{nom}"),
            )
        )
    if not parts:
        raise ValueError("Aucune source à unir.")
    u = pl.concat(parts, how="diagonal")
    return (
        u.group_by(["playlist_idx", "track_idx"])
        .agg(pl.all().max())
        .sort(["playlist_idx", "track_idx"])
    )


def etiqueter(u: pl.DataFrame, e) -> pl.DataFrame:
    """Ajoute `etiquette` (int8) : 1 si le morceau fait partie des morceaux cachés."""
    nb = np.diff(e.masques_indptr)
    masques = pl.DataFrame(
        {
            "playlist_idx": np.repeat(np.arange(len(nb), dtype=np.int32), nb),
            "track_idx": np.asarray(e.masques_indices, dtype=np.int32),
            "etiquette": np.ones(int(nb.sum()), dtype=np.int8),
        }
    )
    u = u.join(masques, on=["playlist_idx", "track_idx"], how="left")
    return u.with_columns(pl.col("etiquette").fill_null(0))


def sources_de(u: pl.DataFrame) -> list[str]:
    """Noms des sources présentes dans une union (d'après ses colonnes `r_*`)."""
    return [c[2:] for c in u.columns if c.startswith("r_")]

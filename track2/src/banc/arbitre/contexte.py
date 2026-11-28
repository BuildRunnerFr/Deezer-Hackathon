"""Famille `contexte` (variables `l_*`) : chaque candidat face aux AUTRES candidats de sa liste.

Rapport Y2 §2 (famille L, +0,0011 mesurée seule, +0,0019 avec le vote dense). Tout se calcule
à partir de la table déjà écrite, sans la vérité :
- `l_rang_rrf` : rang du candidat dans sa playlist par la somme des rangs réciproques
  (1 = premier) ;
- `l_q_<x>` pour x = `co_moy`, `co_cond_moy`, `cos_moy`, `freq` : rang décroissant de x dans la
  playlist ÷ nombre de candidats (0 = le plus haut ; vide si x est vide) ;
- `l_art_rrf` : somme des `rrf` des candidats du même artiste ÷ somme des `rrf` de la playlist ;
  `l_art_n` : nombre de candidats du même artiste ; `l_art_top50` : parmi les 50 premiers par
  `rrf` ; `l_art_rang` : rang du candidat parmi ceux de son artiste ;
- `l_alb_rrf`, `l_alb_n`, `l_alb_top50` : les mêmes par album.
Un artiste ou un album inconnu (-1) ne se regroupe avec personne.

    from banc.arbitre import contexte
    contexte.ajouter("V", "e12_pair")
"""

import numpy as np
import polars as pl

from banc.arbitre import table

RANGS = ("co_moy", "co_cond_moy", "cos_moy", "freq")


def calculer(lot: pl.DataFrame, artiste: np.ndarray, album: np.ndarray) -> dict:
    """Variables `l_*` pour un lot (une ou plusieurs playlists entières)."""
    t = lot["track_idx"].to_numpy()
    n = len(lot)
    art = artiste[t].astype(np.int64)
    alb = album[t].astype(np.int64)
    # Inconnu : un groupe à lui seul (clé négative unique par ligne).
    seul = -(np.arange(n, dtype=np.int64) + 2)
    d = lot.select("playlist_idx", "rrf", *[c for c in RANGS if c in lot.columns]).with_columns(
        pl.Series("_art", np.where(art >= 0, art, seul)),
        pl.Series("_alb", np.where(alb >= 0, alb, seul)),
        pl.col("rrf").cast(pl.Float64),
    )
    cle = pl.col("playlist_idx")
    rang_rrf = pl.col("rrf").rank("ordinal", descending=True).over(cle)
    d = d.with_columns(rang_rrf.alias("_rang"), pl.len().over(cle).alias("_n"))
    exprs = [pl.col("_rang").cast(pl.Float32).alias("l_rang_rrf")]
    for x in RANGS:
        if x in d.columns:
            r = pl.col(x).cast(pl.Float64).fill_nan(None).rank("average", descending=True).over(cle)
            exprs.append(((r - 1) / pl.col("_n")).cast(pl.Float32).alias(f"l_q_{x}"))
    total = pl.col("rrf").sum().over(cle)
    top50 = (pl.col("_rang") <= 50).cast(pl.Int32)
    for nom, g in (("art", "_art"), ("alb", "_alb")):
        groupe = [cle, pl.col(g)]
        exprs += [
            (pl.col("rrf").sum().over(groupe) / total).cast(pl.Float32).alias(f"l_{nom}_rrf"),
            pl.len().over(groupe).cast(pl.Float32).alias(f"l_{nom}_n"),
            top50.sum().over(groupe).cast(pl.Float32).alias(f"l_{nom}_top50"),
        ]
    exprs.append(
        pl.col("rrf")
        .rank("ordinal", descending=True)
        .over([cle, pl.col("_art")])
        .cast(pl.Float32)
        .alias("l_art_rang")
    )
    sortie = d.select(exprs)
    return {c: sortie[c].fill_null(np.nan).to_numpy() for c in sortie.columns}


def ajouter(decoupe: str, nom: str, dire=print) -> list[str]:
    """Ajoute la famille `contexte` à une table déjà écrite (lots de playlists entières)."""
    from banc import cache

    m = pl.read_parquet(cache.charger().dossier / "morceaux.parquet", columns=["artiste", "album"])
    artiste, album = m["artiste"].to_numpy(), m["album"].to_numpy()
    colonnes = ["playlist_idx", "track_idx", "rrf", *RANGS]
    return table.completer_lot(
        decoupe, nom, lambda lot: calculer(lot.select(colonnes), artiste, album), dire
    )

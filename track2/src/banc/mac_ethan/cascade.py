"""Cascade à deux étages (ORDRE 11 du ticket 21).

Candidats : `voisins` et `cooc` à 3 000 par playlist, `deuxtours` à 1 000, les autres sources à
300. Étage 1 : LightGBM léger (rangs et scores relatifs de chaque source, accord des sources,
fréquence en quantile dans la playlist, `deuxtours_cos`) qui garde `K1` candidats par playlist.
Étage 2 : le reclasseur de la session arbitre (`banc.arbitre`, importé sans modification) sur les
survivants, avec en plus le score de l'étage 1 et `deuxtours_cos`.

Garde-fous du décalage V / test (ORDRE 11, point 4) : aucune variable de score brut maximal
(`m_*`, `s_*`) ; `freq` et `pop` remplacées par leur quantile dans la playlist.
"""

from __future__ import annotations

import numpy as np
import polars as pl

from banc import cache, candidats

PROFONDES = {"voisins": 3000, "cooc": 3000, "deuxtours": 1000}
COURTES = ("jumeaux", "titre", "suites", "artiste", "album", "vecteurs_propages")
K1 = 2000


def dossier():
    d = cache.dossier_derive("mac_ethan") / "cascade"
    d.mkdir(parents=True, exist_ok=True)
    return d


def chemin_profond(decoupe: str, source: str):
    return cache.dossier_derive("mac_ethan") / "profond" / f"{decoupe}_{source}.parquet"


def lire_tables(decoupe: str) -> dict:
    """Toutes les sources de la cascade pour une découpe (profondes depuis `profond/`)."""
    tables = {}
    for s in PROFONDES:
        tables[s] = pl.read_parquet(chemin_profond(decoupe, s))
    for s in COURTES:
        tables[s] = candidats.lire(s, decoupe)
    return tables


def unir(tables: dict, playlists, frequence=None) -> pl.DataFrame:
    """Comme `banc.arbitre.union.unir`, sans plafond de rang (listes profondes gardées).
    `frequence` (compte ou log du compte dans la vue) : retire les morceaux absents de la vue
    (règle anti-fuite)."""
    choix = pl.DataFrame({"playlist_idx": np.asarray(playlists, dtype=np.int32)})
    parts = []
    for nom, t in tables.items():
        t = t.join(choix, on="playlist_idx", how="semi")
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
    u = pl.concat(parts, how="diagonal")
    u = u.group_by(["playlist_idx", "track_idx"]).agg(pl.all().max())
    if frequence is not None:
        u = u.filter(pl.Series(np.asarray(frequence)[u["track_idx"].to_numpy()] > 0))
    return u.sort(["playlist_idx", "track_idx"])


def quantile_par_playlist(u: pl.DataFrame, valeurs: np.ndarray, nom: str) -> pl.DataFrame:
    """Ajoute `nom` = rang de `valeurs` dans la playlist ramené dans [0, 1]."""
    return (
        u.with_columns(pl.Series("_v", valeurs))
        .with_columns(
            (
                (pl.col("_v").rank("average").over("playlist_idx") - 0.5)
                / pl.len().over("playlist_idx")
            )
            .cast(pl.Float32)
            .alias(nom)
        )
        .drop("_v")
    )


def variables_etage1(u: pl.DataFrame, freq: np.ndarray, sit, cos: np.ndarray) -> pl.DataFrame:
    """Variables bon marché de l'étage 1 (ajoutées à `u`)."""
    noms = [c[2:] for c in u.columns if c.startswith("r_")]
    rrf = np.zeros(len(u), dtype=np.float32)
    nb = np.zeros(len(u), dtype=np.int8)
    for x in noms:
        r = u[f"r_{x}"].cast(pl.Float32).to_numpy()
        present = ~np.isnan(r)
        nb += present
        rrf += np.where(present, 1.0 / (60.0 + np.nan_to_num(r, nan=0.0)), 0.0).astype(np.float32)
    t = u["track_idx"].to_numpy()
    p = u["playlist_idx"].to_numpy()
    u = u.with_columns(
        pl.Series("nb_sources", nb),
        pl.Series("rrf", rrf),
        pl.Series("deuxtours_cos", cos.astype(np.float32)),
        pl.Series("nb_visibles", np.diff(sit.visibles_indptr)[p].astype(np.int8)),
        pl.Series(
            "scenario_code",
            np.array([SCEN[s] for s in sit.scenario], dtype=np.int8)[p],
        ),
    )
    u = quantile_par_playlist(u, freq[t], "freq_q")
    u = quantile_par_playlist(u, rrf, "rrf_q")
    return u


SCEN = {
    s: i
    for i, s in enumerate(
        ("titre_seul", "titre_1", "5_morceaux", "10_morceaux", "titre_10", "titre_25_hasard")
    )
}


def parts_visibles(u: pl.DataFrame, sit, ctx) -> pl.DataFrame:
    """`part_artiste_v`, `part_album_v` : part des morceaux visibles du même artiste / album."""
    p = u["playlist_idx"].to_numpy().astype(np.int64)
    t = u["track_idx"].to_numpy().astype(np.int64)
    playlists, p_local = np.unique(p, return_inverse=True)
    debut = sit.visibles_indptr[playlists].astype(np.int64)
    nb = (sit.visibles_indptr[playlists + 1] - debut).astype(np.int64)
    largeur = max(int(nb.max()) if len(nb) else 0, 1)
    col = np.arange(largeur)[None, :]
    plein = col < nb[:, None]
    vis = np.full((len(playlists), largeur), -1, dtype=np.int64)
    vis[plein] = sit.visibles_indices[(debut[:, None] + col)[plein]]
    sortie = []
    for nom, colonne in (("artiste", ctx.artiste), ("album", ctx.album)):
        des_vis = np.where(plein, colonne[np.where(plein, vis, 0)], -2)
        du_cand = colonne[t].astype(np.int64)
        du_cand = np.where(du_cand < 0, -3, du_cand)
        egal = (des_vis[p_local] == du_cand[:, None]).sum(axis=1)
        nbl = nb[p_local]
        part = np.where(nbl > 0, egal / np.maximum(nbl, 1), np.nan).astype(np.float32)
        sortie.append(pl.Series(f"part_{nom}_v", part))
    return u.with_columns(sortie)


def colonnes_etage1(u: pl.DataFrame) -> list[str]:
    return [
        c
        for c in u.columns
        if (c.startswith("r_") or c.startswith("n_"))
        or c
        in ("nb_sources", "rrf", "deuxtours_cos", "nb_visibles", "scenario_code", "freq_q", "rrf_q")
    ]


def garder(u: pl.DataFrame, score: np.ndarray, k: int = K1) -> pl.DataFrame:
    """Les `k` meilleurs candidats de chaque playlist selon l'étage 1 (colonne `etage1`)."""
    u = u.with_columns(pl.Series("etage1", score.astype(np.float32)))
    return (
        u.with_columns(
            pl.col("etage1").rank("ordinal", descending=True).over("playlist_idx").alias("_r")
        )
        .filter(pl.col("_r") <= k)
        .drop("_r")
    )

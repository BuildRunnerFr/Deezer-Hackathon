"""AUC de `genre_cos` et `snep_meme_annee` sur le blocage, protocole RC1 (`data/_scratch/rc1/r4_auc.py`).

    python -X utf8 scripts/auc_externe.py

Lignes : les 200 premiers de d12 pour les 14 000 playlists de V (`var_V_top200-*.parquet`).
(1) AUC brute : cachés ratés (rangs 51 à 200) contre faux positifs (non cachés des 50 premiers).
(2) AUC interne : dans une même playlist, tranche de rangs 31 à 100, cachés contre non cachés
    (moyenne pondérée par npos × nneg) ; 0,50 = rien de plus que d12.
Les deux variables sont lues dans `cache/externe_couples_V.parquet`.
"""

import glob

import numpy as np
import polars as pl

from banc import cache, candidats

RC1 = r"E:\Hack Deezer\data\_scratch\rc1"
e = candidats.entree("V")
caches = pl.DataFrame(
    {
        "playlist_idx": np.repeat(np.arange(len(e.scenario)), np.diff(e.masques_indptr)).astype(
            np.int32
        ),
        "track_idx": np.asarray(e.masques_indices).astype(np.int32),
        "y": np.int8(1),
    }
)
lignes = pl.concat(
    [
        pl.read_parquet(f, columns=["playlist_idx", "track_idx", "rang"])
        for f in sorted(glob.glob(rf"{RC1}\var_V_top200-*.parquet"))
    ]
).with_columns(pl.col("playlist_idx").cast(pl.Int32), pl.col("track_idx").cast(pl.Int32))
externe = pl.read_parquet(cache.dossier_cache() / "externe_couples_V.parquet")
d = (
    lignes.join(caches, on=["playlist_idx", "track_idx"], how="left")
    .with_columns(pl.col("y").fill_null(0))
    .join(externe, on=["playlist_idx", "track_idx"], how="left")
)
scen = pl.DataFrame(
    {"playlist_idx": np.arange(len(e.scenario), dtype=np.int32), "scenario": e.scenario}
)
d = d.join(scen, on="playlist_idx")
print(
    f"lignes RC1 : {d.height} ; présentes dans le fichier externe : "
    f"{100 * d['genre_cos'].is_not_null().mean():.1f} % (non nulles)"
)


def auc_brute(x, a, b):
    xa, xb = x[a], x[b]
    xa, xb = xa[~np.isnan(xa)], xb[~np.isnan(xb)]
    r = pl.Series(np.concatenate([xa, xb])).rank("average").to_numpy()
    return (r[: len(xa)].sum() - len(xa) * (len(xa) + 1) / 2) / (len(xa) * len(xb))


def auc_interne(t, c):
    b = (
        t.filter(pl.col("rang").is_between(31, 100))
        .select("playlist_idx", "y", pl.col(c).fill_nan(None))
        .drop_nulls()
    )
    g = (
        b.with_columns(pl.col(c).rank("average").over("playlist_idx").alias("r"))
        .group_by("playlist_idx")
        .agg(
            (pl.col("y") == 1).sum().alias("np"),
            (pl.col("y") == 0).sum().alias("nn"),
            pl.col("r").filter(pl.col("y") == 1).sum().alias("sr"),
        )
        .filter((pl.col("np") > 0) & (pl.col("nn") > 0))
    )
    u = (g["sr"] - g["np"] * (g["np"] + 1) / 2).to_numpy()
    w = (g["np"] * g["nn"]).to_numpy().astype(np.float64)
    return float(u.sum() / w.sum()) if w.sum() else float("nan")


for c in ("genre_cos", "snep_meme_annee"):
    print(f"\n{c}")
    for sc in ["TOUS", *sorted(set(e.scenario.tolist()))]:
        t = d if sc == "TOUS" else d.filter(pl.col("scenario") == sc)
        y, rang = t["y"].to_numpy(), t["rang"].to_numpy()
        x = t[c].cast(pl.Float64).fill_null(np.nan).to_numpy()
        a1 = auc_brute(x, (y == 1) & (rang > 50), (y == 0) & (rang <= 50))
        print(
            f"  {sc:16s} brute {a1:.3f}  interne {auc_interne(t, c):.3f}  "
            f"renseignée {np.mean(np.isfinite(x)):.2f}  moyenne cachés {np.nanmean(x[y == 1]):.3f} "
            f"/ autres {np.nanmean(x[y == 0]):.3f}"
        )

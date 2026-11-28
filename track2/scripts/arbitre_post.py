"""Post-traitements mesurés sur un classement déjà écrit (léger : pas de verrou).

    uv run python -X utf8 scripts/arbitre_post.py arbitre-b8t [V]

Lit `RACINE/arbitre/classement_<découpe>_<nom>.parquet` (200 premiers candidats par playlist)
et compare aux 50 premiers bruts :
- `une_version` : dans la liste, ne garder que la mieux classée des versions d'une même œuvre ;
- `pas_de_visible` : retirer en plus les versions d'une œuvre déjà visible dans la playlist.
Chaque variante est notée avec l'intervalle à 95 % de son écart au classement brut.
"""

import sys

import numpy as np
import polars as pl

from banc import cache, candidats, comparer
from banc.arbitre import suivi


def oeuvres() -> np.ndarray:
    chemin = cache.dossier_cache() / "oeuvres.parquet"
    return pl.read_parquet(chemin, columns=["oeuvre"])["oeuvre"].to_numpy()


def une_version(classement: pl.DataFrame, oeuvre: np.ndarray, e=None) -> pl.DataFrame:
    """Garde le premier candidat de chaque œuvre ; avec `e`, retire aussi les œuvres visibles."""
    t = classement.with_columns(
        pl.Series("oeuvre", oeuvre[classement["track_idx"].to_numpy()])
    ).sort(["playlist_idx", "rang"])
    if e is not None:
        nb = np.diff(e.visibles_indptr)
        visibles = pl.DataFrame(
            {
                "playlist_idx": np.repeat(np.arange(len(nb), dtype=np.int32), nb),
                "oeuvre": oeuvre[np.asarray(e.visibles_indices)],
            }
        ).unique()
        t = t.join(visibles, on=["playlist_idx", "oeuvre"], how="anti")
    t = t.unique(subset=["playlist_idx", "oeuvre"], keep="first", maintain_order=True)
    return t.with_columns(
        pl.int_range(1, pl.len() + 1).over("playlist_idx").cast(pl.Int16).alias("rang")
    ).drop("oeuvre")


def main(nom: str, decoupe: str = "V") -> None:
    e = candidats.entree(decoupe)
    classement = pl.read_parquet(suivi.dossier() / f"classement_{decoupe}_{nom}.parquet")
    oeuvre = oeuvres()
    brut = comparer.noter(
        candidats.predictions(classement, len(e)), e.masques_indptr, e.masques_indices
    )
    doubles = classement.filter(pl.col("rang") <= 50).with_columns(
        pl.Series("o", oeuvre[classement.filter(pl.col("rang") <= 50)["track_idx"].to_numpy()])
    )
    par_playlist = doubles.group_by("playlist_idx").agg(
        (pl.len() - pl.col("o").n_unique()).alias("d")
    )
    print(
        f"{nom} sur {decoupe} : score brut {brut.score()['score']:.4f} ; versions en double dans "
        f"les 50 premiers : {par_playlist['d'].mean():.2f} par playlist en moyenne"
    )
    pair = np.arange(len(e)) % 2 == 0
    for libelle, table in (
        ("une_version", une_version(classement, oeuvre)),
        ("pas_de_visible", une_version(classement, oeuvre, e)),
    ):
        pred = candidats.predictions(table, len(e))
        notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
        c = comparer.comparer(brut, notes, scenarios=e.scenario)
        v, bas, haut = c["ecart"]["score"]
        m = [
            comparer.Notes(notes.ndcg[x], notes.recall[x]).score()["score"]
            - comparer.Notes(brut.ndcg[x], brut.recall[x]).score()["score"]
            for x in (pair, ~pair)
        ]
        print(
            f"  {libelle:<15} {c['b']['score']:.4f} ({v:+.4f} [{bas:+.4f} ; {haut:+.4f}]), "
            f"moitiés {m[0]:+.4f} et {m[1]:+.4f} ; par scénario (NDCG, Recall) : "
            + ", ".join(
                f"{s} {x['ndcg']:+.4f}/{x['recall']:+.4f}" for s, x in c["par_scenario"].items()
            )
        )
        np.save(suivi.dossier() / f"pred_{decoupe}_{nom}_{libelle}.npy", pred)


if __name__ == "__main__":
    main(*sys.argv[1:3])

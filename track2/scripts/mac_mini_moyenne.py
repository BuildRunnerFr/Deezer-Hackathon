"""Moyenne de plusieurs reclasseurs à partir de leurs fichiers livrés (200 premiers par playlist).

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_mini_moyenne.py NOM_SORTIE modele1 modele2 [...]

Chaque modèle : scores centrés-réduits dans chaque playlist ; un candidat absent des 200 premiers
d'un modèle y reçoit le plus bas score de la playlist moins 1 ; moyenne ; 200 premiers gardés.
Note V et V2 (score officiel, moitiés) et écrit `mac_mini-<jeu>-reclasseur_<NOM_SORTIE>.parquet`.
"""

import sys
import time

import numpy as np
import polars as pl

from banc import candidats, comparer, mac_mini
from banc.arbitre import reclasseur, suivi

sortie_nom, *modeles = sys.argv[1:]
export = suivi.dossier() / "export"


def lire(d: str, nom: str) -> pl.DataFrame:
    t = pl.read_parquet(export / f"mac_mini-{d}-reclasseur_{nom}.parquet")
    z = (pl.col("score") - pl.col("score").mean().over("playlist_idx")) / pl.col(
        "score"
    ).std().over("playlist_idx")
    return t.with_columns(z.fill_nan(0.0).fill_null(0.0).alias(f"z_{nom}")).drop("score")


for d in ("V", "V2", "test"):
    tables = [lire(d, n) for n in modeles]
    u = tables[0]
    for t in tables[1:]:
        u = u.join(t, on=["playlist_idx", "track_idx"], how="full", coalesce=True)
    cols = [f"z_{n}" for n in modeles]
    u = u.with_columns(
        [pl.col(c).fill_null(pl.col(c).min().over("playlist_idx") - 1.0) for c in cols]
    )
    u = u.with_columns(pl.mean_horizontal(cols).cast(pl.Float32).alias("score"))
    c = candidats.normaliser(u["playlist_idx"], u["track_idx"], u["score"], n_max=None)
    c.filter(pl.col("rang") <= 200).select("playlist_idx", "track_idx", "score").write_parquet(
        export / f"mac_mini-{d}-reclasseur_{sortie_nom}.parquet", compression="zstd"
    )
    if d == "test":
        print(
            f"[{time.strftime('%H:%M:%S')}] test : fichier écrit, {c['playlist_idx'].n_unique()} playlists",
            flush=True,
        )
        continue
    e = candidats.entree(d)
    pred = reclasseur.propositions(
        c, e, secours=[candidats.lire("voisins", d)], repli=candidats.vue(d).populaires()
    )
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    m = mac_mini.moities(notes, np.ones(len(e), dtype=bool))
    print(
        f"[{time.strftime('%H:%M:%S')}] {d} moyenne {'+'.join(modeles)} : {m['entier']['score']:.4f} "
        f"(NDCG {m['entier']['ndcg']:.4f}, Recall {m['entier']['recall']:.4f}) ; pairs {m['pair']['score']:.4f}, "
        f"impairs {m['impair']['score']:.4f}",
        flush=True,
    )
    for n in modeles:
        if not (suivi.dossier() / f"pred_{d}_mac_mini_{n}.npy").exists():
            continue
        seul = comparer.noter(
            np.load(suivi.dossier() / f"pred_{d}_mac_mini_{n}.npy"),
            e.masques_indptr,
            e.masques_indices,
        )
        r = comparer.afficher(comparer.comparer(seul, notes, scenarios=e.scenario)).splitlines()
        print(f"  contre {n} seul : {r[1].strip()} ; {r[4].strip()}", flush=True)

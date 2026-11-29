"""Mesure de la source `als` sur V : apprend, écrit `candidats/V/als.parquet`, puis mesure.

Porte (revue RC4, R2) : +2 points de cachés hors de l'union des 14 sources à 300, ou
+0,003 au score sur V une fois branchée au reclasseur.

    uv run --no-sync python -X utf8 scripts/als_mesure.py [--facteurs 64] [--iterations 12]
    uv run --no-sync python -X utf8 scripts/als_mesure.py --mesure-seule
"""

import argparse
import gc
import time

import numpy as np
import polars as pl

from banc import candidats
from banc.modeles import als

UNION = (
    "album", "artiste", "artiste_vote", "cooc", "deuxtours", "hf_cooc", "hf_copie", "jumeaux",
    "suites", "titre", "titre_passe2", "vecteurs_propages", "voisins", "voisins_oeuvre",
)


def produire(reglages: dict) -> None:
    e = candidats.entree("V")
    vue = candidats.vue("V")
    comptes = vue.comptes()
    modele, X, morceaux = als.entrainer(vue, reglages)
    del vue
    gc.collect()
    t = time.time()
    pos, trk, sco = als.recommander(modele, X, morceaux, e.lignes, n=300)
    print(f"als : 300 candidats pour {len(np.unique(pos))} / {len(e)} playlists, {time.time() - t:.0f} s")
    sortie = candidats.ecrire(
        "als", "V", pos, trk, sco, visibles=e.visibles,
        parametres=als.REGLAGES | reglages, compte_vue=comptes,
    )
    print(f"écrit : {sortie}")


def cles(table: pl.DataFrame, k: int, base: int) -> np.ndarray:
    t = table.filter(pl.col("rang") <= k)
    return t["playlist_idx"].to_numpy().astype(np.int64) * base + t["track_idx"].to_numpy()


def mesurer() -> None:
    e = candidats.entree("V")
    a = candidats.lire("als", "V")
    m = candidats.mesurer([a], e)
    print(f"als seule : score {m['score']['score']:.4f}, moitiés {m['moities'][0]:.4f} / {m['moities'][1]:.4f}")
    for scen, p in m["plafonds"].items():
        print(f"  {scen:16s} rappel@50 {p[50]['rappel']:.4f}  @300 {p[300]['rappel']:.4f}")

    n = len(e)
    nb = np.diff(e.masques_indptr).astype(np.int64)
    base = np.int64(10_000_000)
    lignes_m = np.repeat(np.arange(n, dtype=np.int64), nb)
    cles_m = lignes_m * base + e.masques_indices
    impair = np.arange(n) % 2 == 1

    union = np.unique(np.concatenate([cles(candidats.lire(s, "V"), 300, base) for s in UNION]))
    c_als = cles(a, 300, base)
    for nom, extra in (("14 sources", None), ("14 sources + voisins_1000", "voisins_1000")):
        u = union if extra is None else np.union1d(union, cles(candidats.lire(extra, "V"), 1000, base))
        dans_u = np.isin(cles_m, u)
        neuf = np.isin(cles_m, c_als) & ~dans_u
        par_pl = np.bincount(lignes_m[neuf], minlength=n) / nb
        base_u = np.bincount(lignes_m[dans_u], minlength=n) / nb
        print(f"hors union ({nom}) : union {100 * base_u.mean():.2f} %, als ajoute "
              f"{100 * par_pl.mean():.2f} points (impair {100 * par_pl[impair].mean():.2f}, pair {100 * par_pl[~impair].mean():.2f})")
        for s in dict.fromkeys(e.scenario.tolist()):
            choix = e.scenario == s
            print(f"  {s:16s} +{100 * par_pl[choix].mean():.2f}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--facteurs", type=int, default=als.REGLAGES["facteurs"])
    p.add_argument("--iterations", type=int, default=als.REGLAGES["iterations"])
    p.add_argument("--compte-min", type=int, default=als.REGLAGES["compte_min"])
    p.add_argument("--regularisation", type=float, default=als.REGLAGES["regularisation"])
    p.add_argument("--mesure-seule", action="store_true")
    a = p.parse_args()
    if not a.mesure_seule:
        from banc import ressources

        with ressources.reserver(
            "lourd", memoire_go=1.8, travail="ALS V (R2)", session="principale", attendre_s=3600
        ):
            produire({"facteurs": a.facteurs, "iterations": a.iterations, "compte_min": a.compte_min, "regularisation": a.regularisation})
    mesurer()

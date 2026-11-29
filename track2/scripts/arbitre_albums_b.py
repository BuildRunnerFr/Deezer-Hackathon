"""Corrige la fuite `albums_estimes` sur B (rapport OV2 §3) dans une table déjà écrite.

    uv run python -X utf8 scripts/arbitre_albums_b.py h12_pas1_n10

Sur V, V2 et test, le nombre d'albums de la playlist entière est lu dans le quantile de B à
la place de la playlist (le fichier est trié par ce nombre). Sur B, ce quantile est la vraie
valeur. Ici, chaque moitié de B (numéros pairs, impairs) est estimée depuis l'AUTRE moitié,
à sa place relative dans sa moitié : même recette que V, sans la vérité de la playlist.
Réécrit `h_albums_estimes`, `h_budget_albums`, `h_ratio_albums`, `h_album_budget`.
"""

import sys

import numpy as np
import polars as pl

from banc import cache
from banc.arbitre import table


def estimes_b() -> np.ndarray:
    socle = cache.charger()
    b = cache.charger_decoupe("B")
    vrai = socle.playlists["nb_distinct_albums"].to_numpy()[b.lignes].astype(np.float32)
    n = len(vrai)
    est = np.empty(n, dtype=np.float32)
    for moitie in (0, 1):
        dedans = np.arange(moitie, n, 2)
        autre = np.sort(vrai[np.arange(1 - moitie, n, 2)])
        place = (np.arange(len(dedans)) + 0.5) / len(dedans)
        est[dedans] = autre[np.minimum((place * len(autre)).astype(int), len(autre) - 1)]
    print(
        f"B : égalité exacte {np.mean(est == vrai):.1%}, écart moyen "
        f"{np.mean(np.abs(est - vrai)):.2f} album (V : 67,1 %, 0,46)",
        flush=True,
    )
    return est


def main(nom: str) -> None:
    est = estimes_b()

    def calcul(lot: pl.DataFrame) -> dict:
        p = lot["playlist_idx"].to_numpy().astype(np.int64)
        vis = lot["h_nb_albums_vis"].cast(pl.Float32).to_numpy()
        part = lot["part_album"].cast(pl.Float32).to_numpy()
        e = est[p]
        budget = np.maximum(0.0, e - vis).astype(np.float32)
        with np.errstate(all="ignore"):
            return {
                "h_albums_estimes": e,
                "h_budget_albums": budget,
                "h_ratio_albums": (vis / e).astype(np.float32),
                "h_album_budget": (part / (1.0 + budget)).astype(np.float32),
            }

    table.completer_lot("B", nom, calcul)
    print(f"albums corrigés dans B/{nom}", flush=True)


if __name__ == "__main__":
    main(sys.argv[1])

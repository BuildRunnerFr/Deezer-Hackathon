"""Règle anti-fuite (alerte du 28 nov., 17 h 17) : copies filtrées `f_<source>` des fichiers de
candidats, sans les morceaux absents de la vue (compte 0), pour mesurer proprement.

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_filtrer.py V voisins jumeaux ...
"""

import sys

import numpy as np
import polars as pl

from banc import candidats


def main(decoupe: str, sources: list[str]) -> None:
    v = candidats.vue("test" if decoupe == "test" else "V")
    compte = np.bincount(v.indices, minlength=v.n_morceaux)
    e = candidats.entree(decoupe)
    for s in sources:
        t = candidats.lire(s, decoupe)
        f = t.filter(pl.Series(compte[t["track_idx"].to_numpy()] > 0))
        candidats.ecrire(f"f_{s}", decoupe, f["playlist_idx"], f["track_idx"], f["score"],
                         e.visibles, {"filtre": "compte >= 1 dans la vue", "source": s})  # fmt: skip
        print(
            f"{decoupe}/{s} : {len(t)} -> {len(f)} lignes ({len(t) - len(f)} retirées)", flush=True
        )


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])

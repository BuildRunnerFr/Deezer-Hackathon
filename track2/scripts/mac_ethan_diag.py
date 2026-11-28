"""Diagnostic par popularité (ORDRES 27 et 29 du ticket 21), sur V impair (7 000 playlists).

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_diag.py deuxtours_b2 deuxtours_fin

Pour chaque source : part des cachés présents dans ses 300 premiers candidats, et part trouvée
HORS de l'union des autres sources (copies filtrées `f_*`, 300 chacune), par tranche de
fréquence du caché dans la vue V (< 20, 20 à 199, 200 et plus). Rien n'est écrit.
"""

import sys

import numpy as np
import polars as pl

from banc import candidats, journal

AUTRES = ["voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album", "vecteurs_propages"]
B = 10**8


def cles(t: pl.DataFrame) -> np.ndarray:
    t = t.filter(pl.col("rang") <= 300)
    return t["playlist_idx"].to_numpy().astype(np.int64) * B + t["track_idx"].to_numpy()


def main(sources: list[str]) -> None:
    e = candidats.entree("V")
    compte = candidats.vue("V").comptes()
    n = len(e)
    nb = np.diff(e.masques_indptr)
    pk = np.repeat(np.arange(n, dtype=np.int64), nb)
    caches = pk * B + e.masques_indices
    autres = np.unique(np.concatenate([cles(candidats.lire("f_" + s, "V")) for s in AUTRES]))
    fc = compte[e.masques_indices]
    impair = (pk % 2) == 1
    tranches = {
        "<20": fc < 20,
        "20-199": (fc >= 20) & (fc < 200),
        ">=200": fc >= 200,
        "tous": fc >= 0,
    }
    for s in sources:
        k = cles(candidats.lire(s, "V"))
        trouve = np.isin(caches, k)
        hors = trouve & ~np.isin(caches, autres)
        morceaux = []
        for nom, m in tranches.items():
            mm = m & impair
            morceaux.append(
                f"{nom} ({int(mm.sum())}) r@300 {trouve[mm].mean():.4f} hors union {hors[mm].mean():.4f}"
            )
        ligne = f"{s} : " + " | ".join(morceaux)
        print(ligne, flush=True)
        journal.journaliser(session="mac_ethan", modele=f"diag_popularite:{s}", parametres={},
                            decoupe="V", score=None, note=ligne)  # fmt: skip


if __name__ == "__main__":
    main(sys.argv[1:])

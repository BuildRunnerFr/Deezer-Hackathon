"""Écrit la table d'apprentissage du reclasseur pour une découpe.

    uv run python -X utf8 scripts/arbitre_table.py V pair --sources voisins jumeaux titre --moitie 0
    uv run python -X utf8 scripts/arbitre_table.py B b15k --sources voisins jumeaux titre --pas 4
    uv run python -X utf8 scripts/arbitre_table.py test tout --sources voisins jumeaux titre

`--moitie 0|1` : playlists paires ou impaires ; `--pas N` : une playlist sur N (la découpe est
triée, donc on échantillonne à pas régulier) ; `--garde N` : N meilleurs candidats par playlist.
"""

import argparse

import numpy as np

from banc import candidats
from banc.arbitre import suivi, table


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("decoupe")
    p.add_argument("nom")
    p.add_argument("--sources", nargs="+", required=True)
    p.add_argument("--moitie", type=int, choices=(0, 1))
    p.add_argument("--pas", type=int, default=1)
    p.add_argument("--decalage", type=int, default=0)
    p.add_argument("--garde", type=int)
    p.add_argument("--lot", type=int, default=500)
    p.add_argument("--memoire", type=float, default=1.5)
    a = p.parse_args()
    n = len(candidats.entree(a.decoupe))
    playlists = np.arange(n)
    if a.moitie is not None:
        playlists = playlists[playlists % 2 == a.moitie]
    playlists = playlists[a.decalage :: a.pas]
    with suivi.reserver(f"table {a.decoupe}/{a.nom} ({len(playlists)} playlists)", a.memoire):
        resume = table.ecrire(a.decoupe, a.sources, playlists, a.nom, a.lot, a.garde)
    print({k: v for k, v in resume.items() if k != "colonnes"})
    print("colonnes :", resume["colonnes"])


if __name__ == "__main__":
    main()

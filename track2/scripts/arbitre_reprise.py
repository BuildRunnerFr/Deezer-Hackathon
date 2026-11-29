"""Reprend l'écriture d'une table de B interrompue (les lots déjà écrits sont gardés).

    uv run python -X utf8 scripts/arbitre_reprise.py --nom h12_pas1_n10 --sources … \
        --part-negatifs 0.1 --contexte --deux-passes

Lit le nombre de lots déjà écrits, écrit les playlists suivantes (même découpage en lots de
500, mêmes calculs avant le tirage des négatifs) dans un dossier à part, puis les range à la
suite. Ensuite, relancer `arbitre_chaine.py` avec les mêmes options : il garde les tables
existantes et ajoute seulement les familles manquantes (signaux, pile, titres).
"""

import argparse
import shutil
import sys
from pathlib import Path

import numpy as np

from banc import candidats
from banc.arbitre import suivi, table

sys.path.insert(0, str(Path(__file__).resolve().parent))
from arbitre_chaine import avant_tirage  # noqa: E402


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--nom", required=True)
    p.add_argument("--sources", nargs="+", required=True)
    p.add_argument("--part-negatifs", type=float, default=0.1)
    p.add_argument("--pas", type=int, default=1)
    p.add_argument("--contexte", action="store_true")
    p.add_argument("--deux-passes", action="store_true")
    p.add_argument("--vote", action="store_true")
    p.add_argument("--memoire", type=float, default=3.0)
    a = p.parse_args()
    deja = table.lots("B", a.nom)
    playlists = np.arange(len(candidats.entree("B")))[:: a.pas]
    reste = playlists[len(deja) * 500 :]
    print(f"{len(deja)} lots déjà écrits ; {len(reste)} playlists à écrire", flush=True)
    if not len(reste):
        return
    nom_tmp = f"{a.nom}_reste"
    with suivi.reserver(f"reprise de la table B/{a.nom}", a.memoire):
        r = table.ecrire(
            "B", a.sources, reste, nom_tmp, part_negatifs=a.part_negatifs,
            avant_tirage=avant_tirage("B", a), dire=lambda m: print(m, flush=True),
        )  # fmt: skip
    print({k: v for k, v in r.items() if k != "colonnes"}, flush=True)
    dossier = table.dossier_table("B", a.nom)
    for i, chemin in enumerate(table.lots("B", nom_tmp)):
        shutil.move(chemin, dossier / f"lot-{len(deja) + i:04d}.parquet")
    shutil.rmtree(table.dossier_table("B", nom_tmp), ignore_errors=True)
    print(f"table B/{a.nom} : {len(table.lots('B', a.nom))} lots", flush=True)


if __name__ == "__main__":
    main()

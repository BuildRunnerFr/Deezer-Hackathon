"""Ajoute la famille `signaux` (variables `g_*`) à des tables déjà écrites.

    uv run python -X utf8 scripts/arbitre_signaux.py V:c8_pair V:c8_impair B:c8_pas4 V2:c8 test:c8

Travail moyen (moins de 1 Go) : verrou « lourd » demandé pour 1 Go seulement.
"""

import sys
import time

from banc.arbitre import signaux_table, suivi, table


def main(cibles: list[str]) -> None:
    for cible in cibles:
        decoupe, nom = cible.split(":")
        if not table.lots(decoupe, nom):
            print(f"{cible} : table absente, sautée")
            continue
        if "g_rec" in table.noms_variables(decoupe, nom):
            print(f"{cible} : signaux déjà présents")
            continue
        debut = time.perf_counter()
        with suivi.reserver(f"signaux sur {cible}", memoire_go=1.0, marge_go=0.3):
            noms = signaux_table.ajouter(decoupe, nom, dire=lambda _: None)
        print(f"{cible} : {len(noms)} variables ajoutées en {time.perf_counter() - debut:.0f} s")


if __name__ == "__main__":
    main(sys.argv[1:])

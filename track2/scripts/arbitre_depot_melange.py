"""Fichier de dépôt du mélange par scénario, avec les poids de `melange_poids.json`.

    uv run python -X utf8 scripts/arbitre_depot_melange.py [nom du fichier] [nom des poids]

Les sources sans fichier pour le test sont ignorées (signalé à l'écran).
"""

import json
import sys

import numpy as np

from banc import candidats
from banc.arbitre import depot, melange, reclasseur, suivi, union


def main(nom: str, poids: str = "melange") -> None:
    reglages = json.loads((suivi.dossier() / f"{poids}_poids.json").read_text(encoding="utf-8"))
    e = candidats.entree("test")
    tables = union.lire_sources(reglages["sources"], "test", absentes_permises=True)
    manquantes = [s for s in reglages["sources"] if s not in tables]
    print("sources du test :", list(tables), "| manquantes :", manquantes)
    classement = melange.appliquer(tables, e, reglages["poids"])
    repli = candidats.vue("test").populaires()
    pred = reclasseur.propositions(classement, e, secours=list(tables.values()), repli=repli)
    courtes = int((candidats.predictions(classement, len(e)) < 0).any(axis=1).sum())
    print(f"{courtes} playlists complétées par le secours ou les morceaux fréquents")
    chemin = depot.ecrire(pred, nom)
    np.save(suivi.dossier() / f"pred_test_{nom}.npy", pred)
    print("FICHIER DE DÉPÔT VALIDÉ :", chemin)


if __name__ == "__main__":
    with suivi.reserver("dépôt du mélange", memoire_go=1.2):
        main(*(sys.argv[1:3] or ["melange"]))

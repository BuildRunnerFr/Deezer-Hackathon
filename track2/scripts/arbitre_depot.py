"""Fichier de dépôt du reclasseur : applique un modèle enregistré aux candidats du vrai test.

    uv run python -X utf8 scripts/arbitre_depot.py <modele> [--table tout] [--nom arbitre]

`<modele>` : nom d'un modèle de `RACINE/arbitre/modeles/` (écrit par `arbitre_reclasser.py
entrainer`). La table du test doit exister (`arbitre_table.py test tout --sources …`) avec les
mêmes sources que la table d'entraînement. Une playlist à court de candidats est complétée par
la meilleure source seule, puis par les morceaux fréquents. Rien n'est envoyé.
"""

import argparse
import json

import lightgbm as lgb
import numpy as np

from banc import candidats
from banc.arbitre import depot, reclasseur, suivi, table

SECOURS = ("voisins", "titre")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("modele")
    p.add_argument("--table", default="tout")
    p.add_argument("--nom", default="arbitre")
    a = p.parse_args()
    dossier = suivi.dossier() / "modeles"
    infos = json.loads((dossier / f"{a.modele}.json").read_text(encoding="utf-8"))
    colonnes = infos["colonnes"]
    presentes = table.noms_variables("test", a.table)
    manquantes = [c for c in colonnes if c not in presentes]
    if manquantes:
        raise SystemExit(f"La table du test n'a pas les variables : {manquantes}")
    booster = lgb.Booster(model_file=str(dossier / f"{a.modele}.txt"))
    e = candidats.entree("test")
    with suivi.reserver(f"dépôt du reclasseur {a.modele}", memoire_go=1.5):
        classement = reclasseur.predire(booster, table.lots("test", a.table), colonnes)
        secours = [
            candidats.lire(s, "test") for s in SECOURS if candidats.chemin(s, "test").exists()
        ]
        repli = candidats.vue("test").populaires()
        courtes = int((candidats.predictions(classement, len(e)) < 0).any(axis=1).sum())
        pred = reclasseur.propositions(classement, e, secours=secours, repli=repli)
        chemin = depot.ecrire(pred, a.nom)
    np.save(suivi.dossier() / f"pred_test_{a.nom}_{a.modele}.npy", pred)
    print(f"{courtes} playlists complétées par le secours ou les morceaux fréquents")
    print("FICHIER DE DÉPÔT VALIDÉ :", chemin)


if __name__ == "__main__":
    main()

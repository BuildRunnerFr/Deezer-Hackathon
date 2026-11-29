"""Fichier de dépôt d'une moyenne pondérée de reclasseurs (même calcul que `arbitre_moyenne`).

    uv run --no-sync python -X utf8 scripts/depot_moyenne.py <nom> arbitre-h12=1.5 arbitre-f12=0.5 b240h=1

Lit les classements du TEST de chaque modèle (`classement_test_<modèle>.parquet`, ou le fichier
du Mac pour un modèle externe), centre-réduit les scores dans chaque playlist, fait la moyenne
pondérée, complète les listes courtes (secours `voisins`, puis morceaux fréquents), écrit
`<hhmm>-<nom>.csv` et le valide (`depot.ecrire`). Puis le compare au dernier fichier déposé
(`banc.depot_final.controler_fichier`) : recouvrement par scénario et alertes. Rien n'est envoyé.
"""

import sys
from pathlib import Path

import numpy as np

from banc import candidats, depot_final
from banc.arbitre import depot, reclasseur, suivi

sys.path.insert(0, str(Path(__file__).parent))
from arbitre_moyenne import lire_classement, moyenne  # noqa: E402

REFERENCE = Path(r"C:\Users\Adem\deezer-cache\soumissions\2128-arbitre-final+f12.csv")


def main(nom: str, specs: list[str]) -> None:
    poids = {}
    for s in specs:
        modele, _, w = s.partition("=")
        poids[modele] = float(w or 1.0)
    d = suivi.dossier()
    e = candidats.entree("test")
    cl = {m: lire_classement(d, "test", m) for m in poids}
    for m, t in cl.items():
        print(f"{m} : {t['playlist_idx'].n_unique()} playlists, poids {poids[m]}")
    classement = moyenne(cl, poids)
    ref = candidats.lire("voisins", "test")
    repli = candidats.vue("test").populaires()
    pred = reclasseur.propositions(classement, e, secours=[ref], repli=repli)
    chemin = depot.ecrire(pred, nom)
    np.save(d / f"pred_test_{nom}.npy", pred)
    print("FICHIER VALIDÉ :", chemin)
    print(depot_final.controler_fichier(chemin, REFERENCE))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])

"""Test à sens unique de la règle de longueur (complément de regle.py). Depuis track2/ :

    uv run python -X utf8 scripts/regle_bornes.py

Le test est trié par nombre d'albums distincts (clé). À la ligne r, la clé vaut AU MOINS le plus
grand nombre d'albums distincts vu parmi les graines des lignes 0 à r : c'est une borne basse.
Une règle est contredite si, dans le train trié sous cette règle, la clé au même rang relatif
est PLUS PETITE que cette borne basse (il y aurait trop de playlists à peu d'albums).
"""

import numpy as np

from banc import cache
from banc.masquage import SCENARIOS

s = cache.charger()
lg = np.diff(s.train_indptr)
nb_albums = s.playlists["nb_distinct_albums"].to_numpy()
album = s.morceaux["album"].to_numpy()
ti, tp = np.asarray(s.test_indices), np.asarray(s.test_indptr)
n_test = len(tp) - 1
graines_albums = np.array([len(np.unique(album[ti[tp[i] : tp[i + 1]]])) for i in range(n_test)])
borne = np.maximum.accumulate(graines_albums)
centiles = (0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20)
rangs = [int(n_test * c / 100) - 1 for c in centiles]
print("rang relatif (%)          :", "  ".join(f"{c:>4}" for c in centiles))
print("TEST, borne basse de la clé:", "  ".join(f"{borne[r]:>4}" for r in rangs))


def cle_sous(bornes: dict) -> np.ndarray:
    """Clés triées du mélange de scénarios (aux proportions du test) sous une règle."""
    cles, poids = [], []
    for sc in SCENARIOS:
        bas, haut = bornes[sc.nom]
        ok = (lg > sc.nb_visibles) & (lg >= bas) & (lg <= haut)
        cles.append(nb_albums[ok])
        poids.append(np.full(ok.sum(), sc.poids / ok.sum()))
    cles, poids = np.concatenate(cles), np.concatenate(poids)
    ordre = np.argsort(cles, kind="stable")
    return cles[ordre], np.cumsum(poids[ordre]) / poids.sum()


def regle(commun: int, hasard: int) -> dict:
    return {sc.nom: ((hasard if sc.hasard else commun), 10**9) for sc in SCENARIOS}


REGLES = {
    "notebook officiel (graines + 1)": {sc.nom: (sc.nb_visibles + 1, 10**9) for sc in SCENARIOS},
    "au moins 10 pour tous, 26 hasard": regle(10, 26),
    "commun 15, hasard 30": regle(15, 30),
    "commun 18, hasard 31": regle(18, 31),
    "retenue : commun 20, hasard 35": regle(20, 35),
    "commun 25, hasard 40": regle(25, 40),
    "commun 30, hasard 50": regle(30, 50),
    "35 pour tous": regle(35, 35),
}
for nom, bornes in REGLES.items():
    cles, cumul = cle_sous(bornes)
    valeurs = [int(cles[np.searchsorted(cumul, c / 100)]) for c in centiles]
    contredit = sum(v < borne[r] for v, r in zip(valeurs, rangs, strict=True))
    print(
        f"{nom:<34}:",
        "  ".join(f"{v:>4}" for v in valeurs),
        f"  | sous la borne à {contredit} rangs sur {len(centiles)}",
    )

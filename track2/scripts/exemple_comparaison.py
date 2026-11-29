"""Exemple réel de `banc.comparer` : deux listes sans entraînement, notées sur V.

    uv run python -X utf8 scripts/exemple_comparaison.py

A = les 50 morceaux les plus fréquents dans les playlists (point zéro).
B = les 50 morceaux au plus haut `popularity_rank` Deezer.
Écrit deux fichiers de prédictions `.npy` puis les compare avec un intervalle à 95 %.
"""

import numpy as np

from banc import cache, comparer, journal

s = cache.charger()
v = cache.charger_decoupe("V")
g = cache.charger_generateurs()
dossier = journal.chemin_journal().parent / "predictions"
dossier.mkdir(parents=True, exist_ok=True)


def predire(classement: np.ndarray) -> np.ndarray:
    predictions = np.empty((len(v), 50), dtype=np.int32)
    for i in range(len(v)):
        predictions[i] = classement[~np.isin(classement, v.visibles(i))][:50]
    return predictions


frequents = np.argsort(-g.nb_playlists_par_morceau(), kind="stable")[:100]
populaires = np.argsort(-s.morceaux["popularity_rank"].to_numpy(), kind="stable")[:100]
np.save(dossier / "V_plus_frequents.npy", predire(frequents))
np.save(dossier / "V_popularity_rank.npy", predire(populaires))
resultat = comparer.comparer_fichiers(
    dossier / "V_plus_frequents.npy", dossier / "V_popularity_rank.npy", "V"
)
print("A = plus fréquents dans les playlists, B = plus haut popularity_rank")
print(comparer.afficher(resultat))
journal.journaliser(
    session="socle",
    modele="popularity_rank",
    parametres={"k": 50},
    decoupe="V",
    score=resultat["b"],
    note="50 morceaux au plus haut popularity_rank, sans entraînement",
)

"""Fichier de dépôt « 50 morceaux les plus fréquents » pour le vrai test (point de calage).

    uv run python -X utf8 scripts/depot_plus_frequents.py

Simple comptage sur tout le train. Écrit `RACINE/soumissions/<hhmm>-plus-frequents.csv`
(7 000 playlists × 50 lignes), validé par `banc.soumission.valider`. Rien n'est envoyé.
"""

import time

import numpy as np

from banc import cache, soumission
from banc.donnees import Playlist

s = cache.charger()
bornes, graines = np.asarray(s.test_indptr), np.asarray(s.test_indices)
ids_test = s.test["playlist_id"].to_list()
titres = s.test["title"].to_list()
frequents = np.arange(100)  # entier i = i-ième morceau le plus fréquent du train
ids_frequents = np.array(s.ids_de(frequents), dtype=object)
ids_graines = s.ids_de(graines)
test, predictions = [], {}
for i, pid in enumerate(ids_test):
    fournis = graines[bornes[i] : bornes[i + 1]]
    test.append(Playlist(pid, titres[i], ids_graines[bornes[i] : bornes[i + 1]]))
    predictions[pid] = ids_frequents[~np.isin(frequents, fournis)][:50].tolist()
dossier = cache.RACINE / "soumissions"
dossier.mkdir(parents=True, exist_ok=True)
chemin = dossier / f"{time.strftime('%H%M')}-plus-frequents.csv"
soumission.ecrire(predictions, test, chemin)  # écrit puis relit et valide
soumission.valider(chemin, test)
lignes = sum(1 for _ in open(chemin, encoding="utf-8")) - 1
print(
    f"{chemin} : {len(test)} playlists, {lignes} lignes, {chemin.stat().st_size / 2**20:.1f} Mo, validé"
)

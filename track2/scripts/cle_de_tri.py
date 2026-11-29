"""Ce que le numéro de ligne dit d'une playlist (clé de tri du test = nombre d'albums distincts).

    uv run python -X utf8 scripts/cle_de_tri.py

Mesuré sur V (découpe figée, triée comme le test). Aucun modèle.
"""

import numpy as np
from scipy.stats import spearmanr

from banc import cache
from banc.masquage import SCENARIOS

s = cache.charger()
v = cache.charger_decoupe("V")
albums = s.playlists["nb_distinct_albums"].to_numpy()[v.lignes]
artistes = s.playlists["nb_distinct_artists"].to_numpy()[v.lignes]
longueur = np.diff(s.train_indptr)[v.lignes]
caches = np.diff(v.masques_indptr)
rang = v.rang_relatif
print("V : nombre d'albums distincts de la playlist selon la place dans le fichier (rang relatif)")
for a, b in (
    (0, 0.01),
    (0.01, 0.02),
    (0.02, 0.05),
    (0.05, 0.1),
    (0.1, 0.2),
    (0.2, 0.4),
    (0.4, 0.6),
    (0.6, 0.8),
    (0.8, 1),
):
    c = (rang >= a) & (rang < b)
    print(
        f"  rang {a:4.2f}-{b:4.2f} : albums {albums[c].min():>3} à {albums[c].max():>3} | longueur médiane "
        f"{int(np.median(longueur[c])):>3} | cachés médians {int(np.median(caches[c])):>3} | "
        f"morceaux par album {np.median(longueur[c] / albums[c]):.1f} | plus de 50 cachés {100 * (caches[c] > 50).mean():.0f} %"
    )
print(
    "corrélation de rangs (Spearman) entre la place dans le fichier et : la longueur",
    round(spearmanr(rang, longueur).statistic, 3),
    "| le nombre de cachés",
    round(spearmanr(rang, caches).statistic, 3),
    "| le nombre d'artistes",
    round(spearmanr(rang, artistes).statistic, 3),
)
print(
    "part des morceaux cachés qui sont dans un album déjà présent parmi les graines (10 graines), par rang :"
)
album = s.morceaux["album"].to_numpy()
dix = np.flatnonzero(np.isin(v.scenario, ["titre_10", "10_morceaux"]))
for a, b in ((0, 0.02), (0.02, 0.05), (0.05, 0.1), (0.1, 0.2), (0.2, 0.5), (0.5, 1)):
    lot = dix[(rang[dix] >= a) & (rang[dix] < b)]
    dedans = np.mean([np.isin(album[v.masques(i)], album[v.visibles(i)]).mean() for i in lot])
    print(f"  rang {a:4.2f}-{b:4.2f} : {100 * dedans:5.1f} %  ({len(lot)} playlists)")
print("plafond du Recall@50 (moyenne de min(50, cachés) / cachés) et cachés par scénario sur V :")
for sc in SCENARIOS:
    c = v.scenario == sc.nom
    h = caches[c]
    print(
        f"  {sc.nom:<16} cachés : médiane {int(np.median(h)):>3}, moyenne {h.mean():5.1f}, déciles 10/90 "
        f"{int(np.percentile(h, 10))}/{int(np.percentile(h, 90))} | plus de 50 : {100 * (h > 50).mean():.0f} % | "
        f"plafond du Recall@50 {(np.minimum(50, h) / h).mean():.3f}"
    )
h = caches
print(f"  ensemble         plafond du Recall@50 {(np.minimum(50, h) / h).mean():.3f}")

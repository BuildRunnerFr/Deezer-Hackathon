"""Contrôle de l'époque étendue (`cache.charger().annee["epoque_*"]`). Depuis track2/ :

    python -X utf8 scripts/verifier_epoque.py [nombre de playlists de V, 1000 par défaut]

1. Couverture en morceaux et en occurrences.
2. Accord avec l'indice E de l'agent H3 (`RACINE/connaissances/h3/E.npy`), s'il est là.
3. Sur le même échantillon de V que `epoque.py` (graine 17, union des 7 sources) : couverture des
   couples, AUC de « −|époque du candidat − médiane des visibles| », corrélation visibles / cachés.
   Repères avec l'année simple : 57,5 % des couples notables, AUC 0,598 / 0,579, corrélation 0,792.
"""

import sys

import numpy as np
import polars as pl
from scipy.stats import spearmanr

from banc import cache
from banc.depot_final import auc

N = int(sys.argv[1]) if len(sys.argv) > 1 else 1000
SOURCES = ["voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album"]
s = cache.charger()
v = cache.charger_decoupe("V")
g = cache.charger_generateurs()
table = s.annee
e_val, e_test = table["epoque_validation"].to_numpy(), table["epoque_test"].to_numpy()
vue = g.nb_playlists_par_morceau().astype(np.int64)
complet = s.morceaux["nb_playlists"].to_numpy().astype(np.int64)
print("=== 1. Couverture")
for nom, e, occ in (("validation", e_val, vue), ("test", e_test, complet)):
    ok = np.isfinite(e)
    print(
        f"{nom:<11} morceaux datés {100 * ok.mean():.2f} % ; occurrences datées "
        f"{100 * occ[ok].sum() / occ.sum():.2f} % ; déciles 10/50/90 de l'époque "
        f"{np.nanpercentile(e, [10, 50, 90]).round(1).tolist()}"
    )
print(
    f"accord validation / test : corrélation "
    f"{np.corrcoef(e_val[np.isfinite(e_val) & np.isfinite(e_test)], e_test[np.isfinite(e_val) & np.isfinite(e_test)])[0, 1]:.4f}"
)

print("\n=== 2. Accord avec l'indice E de l'agent H3")
chemin = cache.RACINE / "connaissances" / "h3" / "E.npy"
if chemin.exists():
    e_h3 = np.load(chemin)
    if len(e_h3) == len(e_val):
        ok = np.isfinite(e_h3) & np.isfinite(e_val) & (vue > 0)
        ecart = np.abs(e_h3[ok] - e_val[ok])
        print(
            f"{int(ok.sum())} morceaux comparés : corrélation {np.corrcoef(e_h3[ok], e_val[ok])[0, 1]:.4f}, "
            f"écart médian {np.median(ecart):.2f} an, 9ᵉ décile {np.percentile(ecart, 90):.2f} an"
        )
        frequents = ok & (vue >= 50)
        print(
            f"morceaux vus dans 50 playlists ou plus ({int(frequents.sum())}) : écart médian "
            f"{np.median(np.abs(e_h3[frequents] - e_val[frequents])):.2f} an"
        )
    else:
        print(f"E.npy a {len(e_h3)} lignes pour {len(e_val)} morceaux : pas comparable")
else:
    print("E.npy absent")

print(f"\n=== 3. Sur {N} playlists de V (union des 7 sources)")
rng = np.random.default_rng(17)
lot = np.sort(rng.choice(np.flatnonzero(np.diff(v.visibles_indptr) > 0), N, replace=False))
tables = [
    pl.read_parquet(
        cache.RACINE / "candidats" / "V" / f"{src}.parquet", columns=["playlist_idx", "track_idx"]
    ).filter(pl.col("playlist_idx").is_in(lot.tolist()))
    for src in SOURCES
]
union = pl.concat(tables).unique().sort(["playlist_idx", "track_idx"])
p = union["playlist_idx"].to_numpy().astype(np.int64)
t = union["track_idx"].to_numpy().astype(np.int64)
bornes = np.searchsorted(p, np.r_[lot, lot[-1] + 1])
cache_ = np.zeros(len(t), dtype=bool)
med_vis, med_cache = np.full(N, np.nan), np.full(N, np.nan)
for k, i in enumerate(lot):
    cache_[bornes[k] : bornes[k + 1]] = np.isin(t[bornes[k] : bornes[k + 1]], v.masques(i))
    if np.isfinite(e_val[v.visibles(i)]).any():
        med_vis[k] = np.nanmedian(e_val[v.visibles(i)])
    if np.isfinite(e_val[v.masques(i)]).any():
        med_cache[k] = np.nanmedian(e_val[v.masques(i)])
k_ligne = np.repeat(np.arange(N), np.diff(bornes))
ecart = -np.abs(e_val[t] - med_vis[k_ligne])
ok = np.isfinite(ecart)
locales = []
for k in range(N):
    x, y = ecart[bornes[k] : bornes[k + 1]], cache_[bornes[k] : bornes[k + 1]]
    d = np.isfinite(x)
    if y[d].any() and (~y[d]).any():
        locales.append(auc(x[d], y[d]))
print(
    f"couples notables : {100 * ok.mean():.1f} % (cachés {100 * ok[cache_].mean():.1f} %, autres "
    f"{100 * ok[~cache_].mean():.1f} %) ; playlists avec une époque des visibles : "
    f"{100 * np.isfinite(med_vis).mean():.1f} %"
)
print(
    f"AUC de −|époque du candidat − médiane des visibles| : globale {auc(ecart[ok], cache_[ok]):.3f}, "
    f"par playlist {np.mean(locales):.3f}"
)
deux = np.isfinite(med_vis) & np.isfinite(med_cache)
print(
    f"corrélation époque médiane des visibles / des cachés : Pearson "
    f"{np.corrcoef(med_vis[deux], med_cache[deux])[0, 1]:.3f}, de rangs "
    f"{spearmanr(med_vis[deux], med_cache[deux]).statistic:.3f} ({int(deux.sum())} playlists)"
)
scenarios = v.scenario[lot]
for nom in dict.fromkeys(scenarios.tolist()):
    choix = (scenarios == nom)[k_ligne] & ok
    print(f"  {nom:<16} AUC globale {auc(ecart[choix], cache_[choix]):.3f}")

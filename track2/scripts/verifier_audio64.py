"""L'audio réduit à 64 dimensions garde-t-il le signal de l'audio complet ? Depuis track2/ :

    python -X utf8 scripts/verifier_audio64.py [nombre de playlists, 1000 par défaut]

Même échantillon et même union de candidats que `signaux_audio_recence.py` (graine 17) : on
recalcule l'AUC du cosinus au centre audio, cette fois par `signaux.cos_audio` (64 dimensions).
Repère avec l'audio complet (1 024 dimensions) : 0,611 globale, 0,606 par playlist.
"""

import sys
import time

import numpy as np
import polars as pl

from banc import cache, signaux
from banc.depot_final import auc

N = int(sys.argv[1]) if len(sys.argv) > 1 else 1000
SOURCES = ["voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album"]
debut = time.perf_counter()
v = cache.charger_decoupe("V")
rng = np.random.default_rng(17)
lot = np.sort(rng.choice(np.flatnonzero(np.diff(v.visibles_indptr) > 0), N, replace=False))
tables = [
    pl.read_parquet(
        cache.RACINE / "candidats" / "V" / f"{source}.parquet",
        columns=["playlist_idx", "track_idx"],
    ).filter(pl.col("playlist_idx").is_in(lot.tolist()))
    for source in SOURCES
]
union = pl.concat(tables).unique().sort(["playlist_idx", "track_idx"])
p, t = (
    union["playlist_idx"].to_numpy().astype(np.int64),
    union["track_idx"].to_numpy().astype(np.int64),
)
bornes = np.searchsorted(p, np.r_[lot, lot[-1] + 1])
cache_ = np.zeros(len(t), dtype=bool)
for k, i in enumerate(lot):
    cache_[bornes[k] : bornes[k + 1]] = np.isin(t[bornes[k] : bornes[k + 1]], v.masques(i))
cosinus = signaux.cos_audio("V", p, t)
ok = np.isfinite(cosinus)
par_playlist = []
for k in range(N):
    x, y = cosinus[bornes[k] : bornes[k + 1]], cache_[bornes[k] : bornes[k + 1]]
    d = np.isfinite(x)
    if y[d].any() and (~y[d]).any():
        par_playlist.append(auc(x[d], y[d]))
print(f"{N} playlists, {len(t)} couples, cosinus défini pour {100 * ok.mean():.1f} % des couples")
print(
    f"audio réduit à {signaux.DIMENSIONS} dimensions : AUC globale {auc(cosinus[ok], cache_[ok]):.3f}, "
    f"par playlist {np.mean(par_playlist):.3f} ({len(par_playlist)} playlists)"
)
print(
    f"durée {time.perf_counter() - debut:.0f} s pour {len(t)} couples "
    f"({len(t) / (time.perf_counter() - debut):.0f} couples par seconde, centres compris)"
)

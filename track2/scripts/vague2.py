"""Complétion par vagues : les k premiers de notre classement, ajoutés aux visibles, font-ils
trouver d'autres cachés ? Mesure seule, rien n'est écrit dans `candidats/`.

    python -X utf8 scripts/vague2.py [k ...]      (5 10 par défaut)

Sur V impair (playlist_idx impair, 7 000 playlists) :
1. les cachés déjà couverts par l'union des 16 sources de `candidats/V` + `voisins_1000` ;
2. pour chaque k : les k premiers de `arbitre/pred_V_arbitre-g12.npy` rejoignent la requête
   avec un poids décroissant (rang 1 → 1, rang k → 1/k, pente linéaire), puis la source
   `voisins` est relancée à l'identique (mêmes réglages, même vue, mots du titre compris) pour
   300 candidats, sans aucun visible (les morceaux de compte 0 ne peuvent pas recevoir de vote) ;
3. par scénario : rappel à 300 de `voisins` et de la deuxième vague, points de cachés trouvés
   par la deuxième vague HORS de l'union. Seuil d'adoption : +2 points hors union.
"""

import os
import sys
import time

os.environ.setdefault("OPENBLAS_NUM_THREADS", "2")
os.environ.setdefault("OMP_NUM_THREADS", "2")

import numpy as np  # noqa: E402
import polars as pl  # noqa: E402

from banc import cache, candidats  # noqa: E402
from banc.modeles import creux, lancer  # noqa: E402
from banc.modeles.etapes import REGLAGES_VOISINS  # noqa: E402
from banc.modeles.voisins_playlists import Voisinage  # noqa: E402

KS = [int(x) for x in sys.argv[1:]] or [5, 10]
SOURCES = [
    "album", "artiste", "artiste_vote", "cooc", "cooc_pleine", "deuxtours", "deuxtours_b2",
    "hf_cooc", "hf_copie", "jumeaux", "suites", "titre", "titre_passe2", "vecteurs_propages",
    "voisins", "voisins_oeuvre", "voisins_1000",
]  # fmt: skip
PRED = cache.RACINE / "arbitre" / "pred_V_arbitre-g12.npy"
debut = time.perf_counter()


def dire(texte):
    print(f"[{time.perf_counter() - debut:5.0f} s] {texte}", flush=True)


e_tout = candidats.entree("V")
choix = np.flatnonzero(np.arange(len(e_tout.scenario)) % 2 == 1)
e = lancer.sous_entree(e_tout, choix)
N = cache.charger().n_morceaux
m_ptr, m_ind = np.asarray(e.masques_indptr), np.asarray(e.masques_indices)
ligne_cache = np.repeat(np.arange(len(m_ptr) - 1), np.diff(m_ptr))
cles_caches = ligne_cache.astype(np.int64) * N + m_ind
ordre = np.argsort(cles_caches)
cles_triees = cles_caches[ordre]
scen_cache = np.asarray(e.scenario)[ligne_cache]
local = {int(p): i for i, p in enumerate(choix)}  # playlist_idx de V → ligne de la sous-entrée


def couverts(playlists, morceaux):
    """Masque des cachés présents parmi les couples (ligne locale, morceau) donnés."""
    cles = np.asarray(playlists, dtype=np.int64) * N + np.asarray(morceaux, dtype=np.int64)
    pos = np.searchsorted(cles_triees, cles)
    ok = pos < len(cles_triees)
    ok[ok] = cles_triees[pos[ok]] == cles[ok]
    masque = np.zeros(len(cles_caches), dtype=bool)
    masque[ordre[pos[ok]]] = True
    return masque


def lire_source(source):
    t = pl.read_parquet(
        cache.RACINE / "candidats" / "V" / f"{source}.parquet", columns=["playlist_idx", "track_idx"]
    ).filter((pl.col("playlist_idx") % 2) == 1)
    lignes = np.searchsorted(choix, t["playlist_idx"].to_numpy())
    return lignes, t["track_idx"].to_numpy()


union = np.zeros(len(cles_caches), dtype=bool)
for source in SOURCES:
    union |= couverts(*lire_source(source))
dire(f"union des {len(SOURCES)} sources : {100 * union.mean():.2f} % des {len(union)} cachés")
dans_voisins = couverts(*lire_source("voisins"))

pred = np.load(PRED, mmap_mode="r")[choix]
vue = candidats.vue("V")
r = REGLAGES_VOISINS["defaut"]
resultats = {}
with lancer.reserver("deuxième vague de voisins (mesure)", 1.5):
    modele = Voisinage(vue.indptr, vue.indices, vue.n_morceaux, vue.titres)
    dire("modèle prêt")
    requete, inverse, cible = modele._poids(r)
    v_ptr, v_ind = np.asarray(e.visibles_indptr), np.asarray(e.visibles_indices)
    q0 = modele._requetes(v_ptr, v_ind, r, requete, e.titres, None)
    soi = np.asarray(e.lignes)
    for k in KS:
        vague = np.asarray(pred[:, :k], dtype=np.int64)
        poids = (1.0 - np.arange(k) / k).astype(np.float32)  # 1, …, 1/k
        valide = vague >= 0
        w_ptr = np.concatenate([[0], np.cumsum(valide.sum(axis=1))])
        w_ind = vague[valide]
        w_val = requete[w_ind] * np.broadcast_to(poids, vague.shape)[valide]
        q = (q0 + creux.matrice(w_ptr, w_ind, modele.n_colonnes, w_val)).tocsr()
        sorties = []
        lot = max(50, min(300, 400_000 // max(r.k, 1)))
        marge = int(np.diff(v_ptr).max())
        for d in range(0, len(choix), lot):
            f = min(len(choix), d + lot)
            sim = modele._voisines(q[d:f], soi[d:f], r, inverse)
            votes = (sim @ modele.x).tocsr()
            votes.data[votes.indices >= modele.n_morceaux] = 0
            votes = creux.garder_top(votes, 300 + marge)
            votes = creux.retirer_cases(votes, v_ptr, v_ind, d)
            votes = creux.garder_top(votes, 300)
            p, t, _ = creux.triplets_tries(votes)
            sorties.append((p + d, t))
        p = np.concatenate([s[0] for s in sorties])
        t = np.concatenate([s[1] for s in sorties])
        resultats[k] = couverts(p, t)
        dire(f"k = {k} : {len(p)} candidats, rappel à 300 {100 * resultats[k].mean():.2f} %")

print("\nscénario            cachés | rappel@300 voisins | " + " | ".join(
    f"vague k={k} : rappel@300, hors union" for k in KS))
for sc in [*sorted(set(scen_cache.tolist())), "TOUS"]:
    m = np.ones(len(scen_cache), bool) if sc == "TOUS" else scen_cache == sc
    cellules = [
        f"{100 * resultats[k][m].mean():6.2f} %, {100 * (resultats[k] & ~union)[m].mean():+5.2f} pt"
        for k in KS
    ]
    print(f"{sc:18s} {m.sum():7d} | {100 * dans_voisins[m].mean():6.2f} % | " + " | ".join(cellules))
print(f"union seule : {100 * union.mean():.2f} % ; seuil d'adoption : +2 points hors union")

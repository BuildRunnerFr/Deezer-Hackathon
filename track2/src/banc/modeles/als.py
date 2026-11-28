"""Source `als` : factorisation de matrice (ALS implicite) apprise sur toute la vue.

Image : chaque playlist et chaque morceau reçoivent un petit vecteur de goût (64 nombres),
appris pour que « playlist · morceau » soit grand quand le morceau est dans la playlist.
Un morceau peut alors être proposé sans partager ni artiste ni album avec les graines :
il suffit qu'il plaise aux mêmes playlists. C'est ce que les comptages ne savent pas faire.

ALS (moindres carrés alternés) : on fixe les vecteurs des morceaux et on résout ceux des
playlists, puis l'inverse, quelques fois. Bibliothèque `implicit` (CPU, open source).

Sans fuite : on n'apprend que sur la `Vue` de la découpe (pour V, B, V2 : la vue commune,
qui ne contient aucun caché ; pour le test : l'entraînement entier plus les graines du test).
"""

import time

import numpy as np
import scipy.sparse as sp

REGLAGES = {
    "compte_min": 5,  # morceaux vus dans au moins 5 playlists de la vue
    "facteurs": 64,
    "regularisation": 0.05,
    "iterations": 12,
    "k1": 100.0,  # pondération BM25 des occurrences (longueur de playlist, rareté du morceau)
    "b": 0.8,
    "fils": 8,
    "graine": 20261128,
}


def matrice(vue, compte_min: int, k1: float, b: float):
    """Matrice playlists × morceaux retenus, pondérée BM25, en float32.

    Renvoie `(X, morceaux)` : `morceaux[j]` = `track_idx` de la colonne `j`.
    """
    indptr = np.asarray(vue.indptr, dtype=np.int64)
    indices = np.asarray(vue.indices)
    compte = np.bincount(indices, minlength=vue.n_morceaux)
    garde = compte >= compte_min
    morceaux = np.flatnonzero(garde).astype(np.int32)
    colonne = np.full(vue.n_morceaux, -1, dtype=np.int32)
    colonne[morceaux] = np.arange(len(morceaux), dtype=np.int32)

    lignes = np.repeat(np.arange(len(indptr) - 1, dtype=np.int32), np.diff(indptr))
    cols = colonne[indices]
    ok = cols >= 0
    lignes, cols = lignes[ok], cols[ok]
    del ok

    n_lignes = len(indptr) - 1
    longueur = np.bincount(lignes, minlength=n_lignes).astype(np.float32)
    moyenne = float(longueur[longueur > 0].mean())
    idf = np.log(n_lignes / compte[morceaux].astype(np.float32)).astype(np.float32)
    norme = (k1 * (1.0 - b + b * longueur / moyenne)).astype(np.float32)
    poids = idf[cols] * np.float32(k1 + 1.0) / (norme[lignes] + np.float32(1.0))
    X = sp.csr_matrix(
        (poids.astype(np.float32), (lignes, cols)), shape=(n_lignes, len(morceaux))
    )
    X.sum_duplicates()
    return X, morceaux


def entrainer(vue, reglages: dict | None = None, journal=print):
    """Apprend l'ALS sur la vue. Renvoie `(modele, X, morceaux)`."""
    from implicit.cpu.als import AlternatingLeastSquares

    r = REGLAGES | (reglages or {})
    t = time.time()
    X, morceaux = matrice(vue, r["compte_min"], r["k1"], r["b"])
    journal(f"als : matrice {X.shape[0]} × {X.shape[1]}, {X.nnz} cases, {time.time() - t:.0f} s")
    modele = AlternatingLeastSquares(
        factors=r["facteurs"],
        regularization=r["regularisation"],
        iterations=r["iterations"],
        num_threads=r["fils"],
        random_state=r["graine"],
        calculate_training_loss=False,
        dtype=np.float32,
    )
    t = time.time()
    modele.fit(X, show_progress=False)
    journal(f"als : appris en {time.time() - t:.0f} s")
    return modele, X, morceaux


def recommander(modele, X, morceaux, lignes, n: int = 300, lot: int = 2000):
    """Triplets (position dans `lignes`, track_idx, score) : les `n` meilleurs morceaux non
    déjà présents pour chaque ligne de la vue. Les lignes sans aucun morceau retenu ne
    reçoivent rien (titre seul)."""
    lignes = np.asarray(lignes, dtype=np.int64)
    pos, trk, sco = [], [], []
    for debut in range(0, len(lignes), lot):
        bloc = lignes[debut : debut + lot]
        sous = X[bloc]
        ids, scores = modele.recommend(
            bloc, sous, N=n, filter_already_liked_items=True, recalculate_user=False
        )
        servies = np.diff(sous.indptr) > 0
        ids, scores = ids[servies], scores[servies]
        p = np.repeat(np.flatnonzero(servies) + debut, ids.shape[1])
        valides = ids.ravel() >= 0
        pos.append(p[valides])
        trk.append(morceaux[ids.ravel()[valides]])
        sco.append(scores.ravel()[valides].astype(np.float32))
    return np.concatenate(pos), np.concatenate(trk), np.concatenate(sco)

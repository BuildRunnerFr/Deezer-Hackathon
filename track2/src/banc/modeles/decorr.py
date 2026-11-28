"""Poids « décorrélés » des graines : chaque morceau visible vote d'autant moins qu'il ressemble
aux autres visibles de sa playlist.

Image : six titres de David Guetta et un titre de rap votent aujourd'hui sept fois à poids égal ;
le rap est noyé. On forme la petite matrice G des ressemblances entre graines (cosinus des
vecteurs collaboratifs de Deezer ; une graine sans vecteur ne ressemble qu'à elle-même), et

    w = (G + lam · I)^-1 · 1,   puis w ramené à des poids positifs de moyenne 1.

Six graines identiques se partagent alors à peu près le poids d'une seule (lam petit) ; avec un
grand lam, w redevient uniforme (la source `voisins` d'origine).
"""

import numpy as np


def unitaires(socle, morceaux) -> np.ndarray:
    """Vecteurs collaboratifs normalisés des morceaux (ligne nulle si absent)."""
    v = socle.vecteurs(np.asarray(morceaux))
    norme = np.linalg.norm(v, axis=1, keepdims=True)
    return np.divide(v, norme, out=np.zeros_like(v), where=norme > 0)


def poids(visibles_indptr, visibles_indices, vecteurs, lam: float, plancher: float = 0.05):
    """Un poids par graine (aligné sur `visibles_indices`). `vecteurs` : vecteurs unitaires
    alignés sur `visibles_indices` (ligne nulle = graine sans vecteur)."""
    indptr = np.asarray(visibles_indptr, dtype=np.int64)
    sortie = np.ones(indptr[-1] - indptr[0], dtype=np.float32)
    for i in range(len(indptr) - 1):
        a, b = indptr[i] - indptr[0], indptr[i + 1] - indptr[0]
        if b - a < 2:
            continue
        v = vecteurs[a:b]
        g = v @ v.T
        connus = np.linalg.norm(v, axis=1) > 0
        g[~connus, :] = 0
        g[:, ~connus] = 0
        np.fill_diagonal(g, 1.0)
        w = np.linalg.solve(g + lam * np.eye(b - a), np.ones(b - a))
        w = np.maximum(w, plancher * w.max())
        sortie[a:b] = w / w.mean()
    return sortie

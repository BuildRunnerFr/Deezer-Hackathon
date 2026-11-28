"""Propagation des vecteurs Deezer le long du graphe playlists × morceaux (recette 2 de X2).

Un morceau sans vecteur reçoit la moyenne des centres des playlists où il apparaît ; le centre
d'une playlist est la moyenne des vecteurs connus de ses morceaux. Les vecteurs connus ne
bougent pas. Tout passe par des produits creux × dense, par blocs de dimensions pour tenir en
mémoire (8,3 M de morceaux × 32 dimensions × 4 octets = 1 Go par bloc).

En validation, la matrice est `candidats.vue("V")` (A entier + parties visibles de B, V, V2) ;
pour le test, `candidats.vue("test")`.
"""

from __future__ import annotations

import numpy as np
from scipy import sparse

DIMENSION = 128


def matrice(indptr, indices, n_morceaux: int) -> sparse.csr_matrix:
    valeurs = np.ones(len(indices), dtype=np.float32)
    forme = (len(indptr) - 1, n_morceaux)
    return sparse.csr_matrix((valeurs, indices, indptr), shape=forme, copy=False)


def _bloc(embeddings, echelles, connu, debut: int, fin: int) -> np.ndarray:
    """Colonnes `debut:fin` des vrais vecteurs, nulles pour les morceaux non connus."""
    b = np.asarray(embeddings[:, debut:fin], dtype=np.float32)
    b *= np.where(connu, echelles, 0.0).astype(np.float32)[:, None]
    return b


def centres(x: sparse.csr_matrix, embeddings, echelles, connu, bloc: int = 32, normer=True):
    """Centre de chaque playlist (moyenne des vecteurs connus), `(n_playlists, 128)` float32.

    `normer` : centre ramené à la norme 1 (chaque playlist pèse autant dans la moyenne qui
    suit). Une playlist sans morceau connu a un centre nul.
    """
    p = np.zeros((x.shape[0], DIMENSION), dtype=np.float32)
    for debut in range(0, DIMENSION, bloc):
        p[:, debut : debut + bloc] = x @ _bloc(embeddings, echelles, connu, debut, debut + bloc)
    if normer:
        norme = np.linalg.norm(p, axis=1)
    else:
        norme = x @ connu.astype(np.float32)
    p /= np.maximum(norme, 1e-12)[:, None]
    return p


def propager(x: sparse.csr_matrix, embeddings, echelles, connu, cibles, normer=True):
    """Vecteurs propagés (norme 1, float32) des morceaux `cibles` (entiers) : moyenne des
    centres des playlists qui les contiennent. Ligne nulle si aucune playlist n'a de centre."""
    p = centres(x, embeddings, echelles, connu, normer=normer)
    xt = x.T.tocsr()[np.asarray(cibles)]
    em = np.asarray(xt @ p, dtype=np.float32)
    norme = np.linalg.norm(em, axis=1)
    em /= np.maximum(norme, 1e-12)[:, None]
    return em


def controle(x, embeddings, echelles, connu, n: int = 20_000, graine: int = 20261128, normer=True):
    """Masque le vecteur de `n` morceaux connus présents dans `x`, les reconstruit, et rend
    `(morceaux, cosinus, nb_playlists)`."""
    frequence = np.bincount(x.indices, minlength=x.shape[1])
    eligibles = np.flatnonzero(connu & (frequence > 0))
    rng = np.random.default_rng(graine)
    choisis = np.sort(rng.choice(eligibles, size=n, replace=False))
    connu_masque = connu.copy()
    connu_masque[choisis] = False
    reconstruit = propager(x, embeddings, echelles, connu_masque, choisis, normer=normer)
    vrai = np.asarray(embeddings[choisis], dtype=np.float32) * echelles[choisis][:, None]
    vrai /= np.maximum(np.linalg.norm(vrai, axis=1), 1e-12)[:, None]
    cosinus = (reconstruit * vrai).sum(axis=1)
    return choisis, cosinus, frequence[choisis]

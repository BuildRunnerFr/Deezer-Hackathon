"""Outils de matrices creuses communs aux sources de candidats (numpy et scipy seulement).

Une matrice creuse ne stocke que ses cases non nulles. Format CSR : les colonnes de la ligne `i`
sont `indices[indptr[i]:indptr[i + 1]]`, leurs valeurs sont dans `data` aux mêmes positions.
"""

import numpy as np
from scipy import sparse

from banc.donnees import Playlist


def matrice(indptr, indices, n_colonnes: int, valeurs=None) -> sparse.csr_matrix:
    """Matrice lignes × colonnes à partir d'un CSR d'entiers (valeurs à 1 par défaut)."""
    indices = np.asarray(indices)
    if valeurs is None:
        valeurs = np.ones(len(indices), dtype=np.float32)
    forme = (len(indptr) - 1, n_colonnes)
    return sparse.csr_matrix((valeurs, indices, np.asarray(indptr)), shape=forme, copy=False)


def transposee(x: sparse.csr_matrix) -> sparse.csr_matrix:
    """Transposée en CSR d'une matrice dont toutes les valeurs valent 1 : les deux matrices
    partagent le même tableau de valeurs (économie de 4 octets par case). Ne pas le modifier."""
    xt = x.T.tocsr()
    return sparse.csr_matrix((x.data, xt.indices, xt.indptr), shape=xt.shape, copy=False)


def lignes_de(m: sparse.csr_matrix) -> np.ndarray:
    """Numéro de ligne de chaque case stockée."""
    return np.repeat(np.arange(m.shape[0], dtype=np.int64), np.diff(m.indptr))


def garder_top(m: sparse.csr_matrix, k: int) -> sparse.csr_matrix:
    """Garde les `k` plus grandes valeurs de chaque ligne (les autres cases disparaissent)."""
    tailles = np.diff(m.indptr)
    trop = np.flatnonzero(tailles > k)
    if len(trop) == 0:
        return m
    garde = np.ones(len(m.data), dtype=bool)
    for i in trop:
        a, b = m.indptr[i], m.indptr[i + 1]
        garde[a + np.argpartition(m.data[a:b], b - a - k)[: b - a - k]] = False
    nouvelles = tailles.copy()
    nouvelles[trop] = k
    indptr = np.concatenate([[0], np.cumsum(nouvelles)])
    return sparse.csr_matrix((m.data[garde], m.indices[garde], indptr), shape=m.shape)


def sans_zeros(m: sparse.csr_matrix) -> sparse.csr_matrix:
    m.eliminate_zeros()
    return m


def max_par_ligne(m: sparse.csr_matrix) -> np.ndarray:
    """Plus grande valeur stockée de chaque ligne (0 pour une ligne vide)."""
    resultat = np.zeros(m.shape[0], dtype=m.data.dtype)
    pleines = np.flatnonzero(np.diff(m.indptr) > 0)
    if len(pleines):
        resultat[pleines] = np.maximum.reduceat(m.data, m.indptr[pleines])
    return resultat


def triplets_tries(m: sparse.csr_matrix):
    """(lignes, colonnes, valeurs) triés par ligne, puis valeur décroissante, puis colonne."""
    lignes = lignes_de(m)
    ordre = np.lexsort((m.indices, -m.data, lignes))
    return lignes[ordre], m.indices[ordre], m.data[ordre]


def retirer_cases(m: sparse.csr_matrix, indptr, indices, decalage: int = 0) -> sparse.csr_matrix:
    """Met à zéro puis retire les cases (ligne i, colonne c) pour c dans la ligne i du CSR donné.

    `decalage` : la ligne `i` de `m` correspond à la ligne `decalage + i` du CSR donné.
    À appeler sur de petites matrices (après `garder_top`) : coût d'un tri.
    """
    n = m.shape[0]
    debut, fin = indptr[decalage], indptr[decalage + n]
    tailles = np.diff(np.asarray(indptr[decalage : decalage + n + 1]))
    base = np.int64(m.shape[1])
    interdites = np.repeat(np.arange(n, dtype=np.int64), tailles) * base + np.asarray(
        indices[debut:fin], dtype=np.int64
    )
    cles = lignes_de(m) * base + m.indices
    m.data[np.isin(cles, interdites)] = 0
    return sans_zeros(m)


def indexer(playlists: list[Playlist], min_playlists: int = 1):
    """Convertit des playlists en entiers : 0 = le morceau présent dans le plus de playlists.

    Renvoie (identifiants classés, index identifiant -> entier, indptr, indices). Les morceaux
    vus dans moins de `min_playlists` playlists sont ignorés ; ordre des playlists conservé.
    """
    from banc.modeles.populaires import classer, compter

    compte = compter(playlists)
    ids = [t for t in classer(compte) if compte[t] >= min_playlists]
    index = {t: i for i, t in enumerate(ids)}
    indptr, indices = encoder(playlists, index)
    return ids, index, indptr, indices


def encoder(playlists: list[Playlist], index: dict[str, int]):
    """CSR (indptr, indices) des playlists ; morceaux inconnus ignorés, répétitions retirées."""
    tailles, indices = [], []
    for playlist in playlists:
        vus = [index[t] for t in dict.fromkeys(playlist.morceaux) if t in index]
        tailles.append(len(vus))
        indices.extend(vus)
    indptr = np.concatenate([[0], np.cumsum(tailles)]).astype(np.int64)
    return indptr, np.array(indices, dtype=np.int32)

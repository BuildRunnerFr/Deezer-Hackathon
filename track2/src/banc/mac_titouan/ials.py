"""Factorisation iALS (ORDRE 23) : playlists × (morceaux + mots du titre), bibliothèque `implicit`.

iALS = « implicit alternating least squares » : on cherche un vecteur de 128 nombres par
playlist (u) et par colonne (y, morceau ou mot du titre) tels que u · y ≈ 1 quand la playlist
contient la colonne, ≈ 0 sinon, en donnant plus de poids (la « confiance » c) aux cases pleines.
Comme le vainqueur de RecSys 2018, les mots du titre sont des colonnes de plus : une playlist
dont on ne voit que le titre reçoit quand même un vecteur.

Sens d'`alpha` dans `implicit` 0.7 (vérifié dans le code source) : `fit` et `recalculate_user`
multiplient la matrice passée par alpha ; la valeur obtenue EST la confiance c (préférence 1).
On passe donc une matrice binaire : c = alpha = 40 sur les cases pleines, 1 ailleurs.

Repli (« fold-in ») d'une playlist à compléter, avec les facteurs de colonnes Y figés :
    u = (YᵀY + Σ_i (c − 1) y_i y_iᵀ + λ I)⁻¹ Σ_i c y_i     (i = ses colonnes pleines)
`replier_dense` l'écrit en numpy (référence des tests) ; le script appelle
`recalculate_user`, qui résout la même équation en code natif.
"""

import numpy as np
import scipy.sparse as sp

from banc.modeles import mots_titre


def morceaux_gardes(comptes: np.ndarray, seuil: int = 3) -> tuple[np.ndarray, np.ndarray]:
    """`(morceaux, position)` : les morceaux de compte >= seuil (triés) et `position[morceau]`
    = leur ligne dans les facteurs, -1 pour un morceau non factorisé."""
    morceaux = np.flatnonzero(np.asarray(comptes) >= seuil).astype(np.int64)
    position = np.full(len(comptes), -1, dtype=np.int64)
    position[morceaux] = np.arange(len(morceaux))
    return morceaux, position


def matrice(indptr, indices, titres, position: np.ndarray, vocab: dict[str, int]) -> sp.csr_matrix:
    """CSR binaire float32 lignes × (morceaux gardés + jetons du titre).

    Colonne `position[t]` pour le morceau t (ignoré si -1 ou hors de `position`), colonne
    `n_morceaux_gardes + j` pour le jeton j de `vocab` (`mots_titre.jetons`). `titres[i]`
    None = pas de mot. Les doublons sont ramenés à 1.
    """
    indptr = np.asarray(indptr, dtype=np.int64)
    indices = np.asarray(indices, dtype=np.int64)
    n = len(indptr) - 1
    n_m = int((position >= 0).sum())
    lignes = np.repeat(np.arange(n, dtype=np.int64), np.diff(indptr))
    dedans = indices < len(position)
    col = np.full(len(indices), -1, dtype=np.int64)
    col[dedans] = position[indices[dedans]]
    garde = col >= 0
    w_indptr, w_indices = mots_titre.encoder(titres, vocab)
    w_lignes = np.repeat(np.arange(n, dtype=np.int64), np.diff(w_indptr))
    r = np.concatenate([lignes[garde], w_lignes]).astype(np.int32)
    c = np.concatenate([col[garde], n_m + w_indices.astype(np.int64)]).astype(np.int32)
    m = sp.csr_matrix((np.ones(len(r), dtype=np.float32), (r, c)), shape=(n, n_m + len(vocab)))
    m.sum_duplicates()
    m.data[:] = 1.0
    return m


def replier_dense(Y: np.ndarray, regularisation: float, alpha: float, m: sp.csr_matrix):
    """Équation normale de l'iALS, ligne par ligne (référence, lent) ; ligne vide -> 0."""
    Y = np.asarray(Y, dtype=np.float64)
    d = Y.shape[1]
    base = Y.T @ Y + regularisation * np.eye(d)
    sortie = np.zeros((m.shape[0], d), dtype=np.float32)
    for p in range(m.shape[0]):
        cols = m.indices[m.indptr[p] : m.indptr[p + 1]]
        if len(cols) == 0:
            continue
        c = alpha * np.asarray(m.data[m.indptr[p] : m.indptr[p + 1]], dtype=np.float64)
        y = Y[cols]
        A = base + (y * (c - 1)[:, None]).T @ y
        sortie[p] = np.linalg.solve(A, (y * c[:, None]).sum(axis=0))
    return sortie


def replier(modele, m: sp.csr_matrix) -> np.ndarray:
    """Repli par `implicit` (`recalculate_user`, même alpha et régularisation que le modèle)."""
    return np.asarray(modele.recalculate_user(np.arange(m.shape[0]), m), dtype=np.float32)


def meilleurs(P, Y_morceaux, morceaux, k: int, exclus_indptr, exclus_indices, lot: int = 64):
    """Les `k` meilleurs morceaux par produit scalaire P · Y, visibles exclus, lignes nulles
    de P ignorées. Renvoie `(lignes, morceaux, scores)` triés par ligne puis score décroissant."""
    P = np.asarray(P, dtype=np.float32)
    Y = np.asarray(Y_morceaux, dtype=np.float32)
    morceaux = np.asarray(morceaux, dtype=np.int64)
    position = np.full(int(morceaux.max()) + 1, -1, dtype=np.int64)
    position[morceaux] = np.arange(len(morceaux))
    k = min(k, len(morceaux))
    actives = np.flatnonzero(np.abs(P).sum(axis=1) > 0)
    sl, sm, ss = [], [], []
    for debut in range(0, len(actives), lot):
        q = actives[debut : debut + lot]
        s = P[q] @ Y.T
        for j, p in enumerate(q):
            vis = np.asarray(exclus_indices[exclus_indptr[p] : exclus_indptr[p + 1]], np.int64)
            vis = vis[vis < len(position)]
            pos = position[vis]
            s[j, pos[pos >= 0]] = -np.inf
        top = np.argpartition(-s, k - 1, axis=1)[:, :k]
        val = np.take_along_axis(s, top, axis=1)
        ordre = np.argsort(-val, axis=1, kind="stable")
        top, val = np.take_along_axis(top, ordre, 1), np.take_along_axis(val, ordre, 1)
        ok = np.isfinite(val)
        sl.append(np.repeat(q, k).reshape(len(q), k)[ok])
        sm.append(morceaux[top][ok])
        ss.append(val[ok])
    if not sl:
        vide = np.zeros(0, np.int64)
        return vide, vide, np.zeros(0, np.float32)
    return (
        np.concatenate(sl).astype(np.int64),
        np.concatenate(sm).astype(np.int64),
        np.concatenate(ss).astype(np.float32),
    )

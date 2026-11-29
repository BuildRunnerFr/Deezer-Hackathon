"""EASE (ORDRE 15) : autoencodeur linéaire à poids fermés (Steck, 2019) sur les morceaux de tête.

Rappel de la formule. X = matrice binaire playlists × morceaux (restreinte aux n morceaux les
plus fréquents de la vue), G = Xᵀ X (« matrice de Gram » : G[i, j] = nombre de playlists qui
contiennent i et j), P = (G + λ I)⁻¹. Les poids sont B[i, j] = -P[i, j] / P[j, j] (diagonale
nulle), et le score d'un morceau j pour une playlist = Σ_{i visibles} B[i, j]
= -(Σ_{i visibles} P[i, j]) / P[j, j]. On ne matérialise jamais B.

Mémoire : G est dense en float32 (n = 40 000 : 6,4 Go). L'inversion se fait EN PLACE par
Cholesky (LAPACK `spotrf` puis `spotri`) : aucune seconde copie de n². LAPACK 32 bits (LP64) :
n² doit rester sous 2³¹, d'où `N_MAX_LP64`.

Anti-fuite : l'appelant passe la vue de SA découpe (pour un pli B2x : `cache.charger_generateurs(
decoupe=pli)`, jamais `candidats.vue(pli)` qui rend la vue commune) ; les morceaux de tête ont
tous un compte >= 1 dans cette vue, donc aucun candidat hors vue.
"""

import numpy as np
import scipy.sparse as sp
from scipy.linalg import lapack

N_MAX_LP64 = 46_000  # 46 000² = 2,1e9 < 2³¹ - 1 ; au-delà, débordement des indices LAPACK


def tete(comptes: np.ndarray, n: int) -> np.ndarray:
    """Les `n` morceaux de plus grand compte (à égalité, le plus petit entier), compte >= 1."""
    comptes = np.asarray(comptes)
    n = min(n, int((comptes > 0).sum()))
    if n == 0:
        return np.zeros(0, dtype=np.int64)
    choix = np.argpartition(-comptes, n - 1)[:n] if n < len(comptes) else np.arange(len(comptes))
    return choix[np.lexsort((choix, -comptes[choix]))].astype(np.int64)


def position(morceaux_tete: np.ndarray, n_morceaux: int) -> np.ndarray:
    """`pos[morceau]` = sa colonne dans la tête, -1 hors tête."""
    pos = np.full(n_morceaux, -1, dtype=np.int64)
    pos[morceaux_tete] = np.arange(len(morceaux_tete))
    return pos


def restreindre(indptr, indices, pos: np.ndarray, n: int) -> sp.csr_matrix:
    """CSR binaire lignes × tête (doublons fusionnés, morceaux hors tête retirés)."""
    indptr = np.asarray(indptr, dtype=np.int64)
    p = pos[np.asarray(indices, dtype=np.int64)]
    lignes = np.repeat(np.arange(len(indptr) - 1, dtype=np.int64), np.diff(indptr))
    garde = p >= 0
    m = sp.csr_matrix(
        (np.ones(int(garde.sum()), dtype=np.float32), (lignes[garde], p[garde])),
        shape=(len(indptr) - 1, n),
    )
    m.sum_duplicates()
    m.data[:] = 1.0
    return m


def gram(x: sp.csr_matrix, bloc: int = 2000, journal=None) -> np.ndarray:
    """G = Xᵀ X en float32 dense (ordre C), calculé par blocs de colonnes (pas de Gram creux
    géant en mémoire)."""
    n = x.shape[1]
    xt = x.T.tocsr()
    xc = x.tocsc()
    g = np.zeros((n, n), dtype=np.float32)
    for debut in range(0, n, bloc):
        fin = min(n, debut + bloc)
        g[:, debut:fin] = (xt @ xc[:, debut:fin]).toarray()
        if journal:
            journal(f"gram colonnes {fin}/{n}")
    return g


def inverser_en_place(g: np.ndarray, lam: float, bloc: int = 4096) -> np.ndarray:
    """Remplace `g` (symétrique, float32, ordre C) par P = (g + lam I)⁻¹, sans copie de n².

    `g.T` est ordre Fortran et partage la mémoire : LAPACK y écrit directement. Après `spotri`,
    seul le triangle supérieur (au sens Fortran) est juste, c'est-à-dire le triangle inférieur
    de `g` en ordre C ; on le recopie dans l'autre moitié, bloc par bloc.
    """
    n = g.shape[0]
    if n > N_MAX_LP64:
        raise ValueError(f"n = {n} > {N_MAX_LP64} : débordement possible de LAPACK 32 bits.")
    if g.dtype != np.float32 or not g.flags.c_contiguous:
        raise ValueError("g doit être float32 en ordre C.")
    g[np.diag_indices(n)] += np.float32(lam)
    a = g.T
    c, info = lapack.spotrf(a, lower=0, clean=0, overwrite_a=1)
    if info != 0 or not np.shares_memory(c, g):
        raise RuntimeError(f"spotrf : info = {info}, en place = {np.shares_memory(c, g)}")
    d, info = lapack.spotri(c, lower=0, overwrite_c=1)
    if info != 0 or not np.shares_memory(d, g):
        raise RuntimeError(f"spotri : info = {info}, en place = {np.shares_memory(d, g)}")
    del a, c, d
    for i in range(0, n, bloc):
        fi = min(n, i + bloc)
        g[i:fi, i:fi] = np.tril(g[i:fi, i:fi]) + np.tril(g[i:fi, i:fi], -1).T
        for j in range(fi, n, bloc):
            fj = min(n, j + bloc)
            g[i:fi, j:fj] = g[j:fj, i:fi].T
    return g


def scorer(
    p: np.ndarray,
    vis_indptr,
    vis_indices,
    pos: np.ndarray,
    morceaux_tete: np.ndarray,
    n_cand: int = 300,
    paquet: int = 1000,
):
    """Candidats EASE : renvoie `(playlist_idx, track_idx, score)` (300 au plus par playlist).

    score(j) = -(Σ_{i visibles dans la tête} P[i, j]) / P[j, j], pour j de tête non visible.
    Une playlist sans visible dans la tête (titre seul, morceaux rares) n'a aucun candidat.
    """
    n = p.shape[0]
    moins_inv_diag = (-1.0 / np.diag(p)).astype(np.float32)
    x = restreindre(vis_indptr, vis_indices, pos, n)
    k = min(n_cand, n)
    sorties_p, sorties_t, sorties_s = [], [], []
    for debut in range(0, x.shape[0], paquet):
        fin = min(x.shape[0], debut + paquet)
        xb = x[debut:fin]
        actives = np.flatnonzero(np.diff(xb.indptr) > 0)
        if len(actives) == 0:
            continue
        xb = xb[actives]
        s = np.asarray(xb @ p, dtype=np.float32)
        s *= moins_inv_diag
        lignes_vis = np.repeat(np.arange(xb.shape[0]), np.diff(xb.indptr))
        s[lignes_vis, xb.indices] = -np.inf
        haut = (
            np.argpartition(-s, k - 1, axis=1)[:, :k]
            if k < n
            else np.tile(np.arange(n), (len(actives), 1))
        )
        sc = np.take_along_axis(s, haut, axis=1)
        garde = np.isfinite(sc)
        sorties_p.append(np.repeat(debut + actives, k).reshape(-1, k)[garde])
        sorties_t.append(morceaux_tete[haut[garde]])
        sorties_s.append(sc[garde])
    if not sorties_p:
        vide = np.zeros(0, dtype=np.int64)
        return vide, vide, np.zeros(0, dtype=np.float32)
    return (
        np.concatenate(sorties_p).astype(np.int64),
        np.concatenate(sorties_t).astype(np.int64),
        np.concatenate(sorties_s).astype(np.float32),
    )


def rappel(playlist_idx, track_idx, masques_indptr, masques_indices, lignes=None) -> float:
    """Moyenne par playlist de la part des cachés retrouvés parmi les candidats donnés.

    `lignes` : sous-ensemble de playlists à moyenner (toutes par défaut) ; une playlist sans
    candidat compte 0.
    """
    m_indptr = np.asarray(masques_indptr, dtype=np.int64)
    n = len(m_indptr) - 1
    lig = np.repeat(np.arange(n, dtype=np.int64), np.diff(m_indptr))
    caches = lig * 20_000_000 + np.asarray(masques_indices, dtype=np.int64)
    cand = np.asarray(playlist_idx, dtype=np.int64) * 20_000_000 + np.asarray(
        track_idx, dtype=np.int64
    )
    trouve = np.isin(caches, cand)
    part = np.bincount(lig[trouve], minlength=n) / np.maximum(np.diff(m_indptr), 1)
    if lignes is None:
        lignes = np.arange(n)
    return float(part[lignes].mean())


def residu(g_ligne_lambda: np.ndarray, p: np.ndarray, lignes, colonnes) -> float:
    """max |(G + λI)[lignes, :] @ P[:, colonnes] - I[lignes, colonnes]| (précision numérique).

    `g_ligne_lambda` : les lignes `lignes` de G + λI (relues depuis le disque)."""
    produit = g_ligne_lambda.astype(np.float64) @ p[:, colonnes].astype(np.float64)
    attendu = (np.asarray(lignes)[:, None] == np.asarray(colonnes)[None, :]).astype(np.float64)
    return float(np.abs(produit - attendu).max())

"""Famille `deux_passes` (variables `k2_*`, `cos2_*`) : second passage du rapport RC1.

Le « 2 sauts » du 1er d'OTTO : chaque candidat est comparé, non plus aux morceaux visibles,
mais aux `K_TOP` premiers candidats de SA liste selon la somme des rangs réciproques (`rrf`),
lui-même exclu. Ce premier tri est le même à l'apprentissage, en validation et au test (il ne
dépend que des sources), ce qu'exige RC1.

Variables, calculées pour les `K_LIGNES` meilleurs candidats par `rrf` de chaque playlist
(vides au-delà : ces candidats n'entrent presque jamais dans les 50) :
- `k2_co_moy`, `k2_co_max` : n(c, t) / racine(f_c × f_t), moyenne et maximum sur les t du top ;
- `k2_cond_moy`, `k2_cond_max` : n(c, t) / f_t ;
- `k2_part` : part des t du top qui partagent au moins une playlist avec c ;
- `k2_suite_moy` : playlists où c vient après t (60 rangs au plus) / f_t ;
- `cos2_moy`, `cos2_max` : cosinus des vecteurs Deezer de c contre ceux du top.
Mêmes noyaux que la famille `paires` (`banc.arbitre.paires`) ; la vue lue est celle des sources.
"""

import warnings

import numpy as np
import polars as pl

from banc.arbitre import paires

K_TOP = 10
K_LIGNES = 300
RENOMMER = {
    "co_moy": "k2_co_moy",
    "co_max": "k2_co_max",
    "co_cond_moy": "k2_cond_moy",
    "co_cond_max": "k2_cond_max",
    "co_part": "k2_part",
    "suite_moy": "k2_suite_moy",
}
MOYENNES = ("k2_co_moy", "k2_cond_moy", "k2_part", "k2_suite_moy")
NOMS = (*RENOMMER.values(), "cos2_moy", "cos2_max")


def premier_tri(p: np.ndarray, rrf: np.ndarray, t: np.ndarray, n_playlists: int, k: int):
    """CSR `(indptr, indices)` des `k` meilleurs candidats par `rrf` de chaque playlist (indexé
    par le numéro de playlist de la découpe), et le rang par `rrf` de chaque ligne."""
    rang = (
        pl.DataFrame({"p": p, "x": rrf})
        .select(pl.col("x").rank("ordinal", descending=True).over("p"))
        .to_series()
        .to_numpy()
    )
    tete = rang <= k
    ordre = np.lexsort((rang[tete], p[tete]))
    tp, tt = p[tete][ordre], t[tete][ordre]
    indptr = np.zeros(n_playlists + 1, dtype=np.int64)
    np.add.at(indptr, tp + 1, 1)
    return np.cumsum(indptr), tt.astype(np.int64), rang


def cosinus_au_top(p, t, top_indptr, top_indices, vecteurs, echelles):
    """Cosinus moyen et maximum du candidat contre le top de sa playlist, lui-même exclu."""
    moy = np.full(len(t), np.nan, dtype=np.float32)
    maxi = np.full(len(t), np.nan, dtype=np.float32)
    coupes = np.flatnonzero(np.diff(p)) + 1
    bornes = np.concatenate([[0], coupes, [len(p)]])
    for d, f in zip(bornes[:-1], bornes[1:], strict=True):
        top = top_indices[top_indptr[p[d]] : top_indptr[p[d] + 1]]
        if not len(top) or d == f:
            continue
        et = np.asarray(echelles[top], dtype=np.float32)
        garde = et > 0
        if not garde.any():
            continue
        top = top[garde]
        T = np.asarray(vecteurs[top], dtype=np.float32) * et[garde][:, None]
        cand = t[d:f]
        ec = np.asarray(echelles[cand], dtype=np.float32)
        X = np.asarray(vecteurs[cand], dtype=np.float32) * ec[:, None]
        S = X @ T.T
        S[cand[:, None] == top[None, :]] = np.nan  # lui-même exclu
        with np.errstate(all="ignore"), warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            m, x = np.nanmean(S, axis=1), np.nanmax(S, axis=1)
        sans = ec <= 0
        m[sans], x[sans] = np.nan, np.nan
        moy[d:f], maxi[d:f] = m, x
    return moy, maxi


def calculer(  # fmt: skip
    lot: pl.DataFrame, n_playlists: int, vue_indptr, vue_indices, inverse, vecteurs, echelles,
    k_top: int = K_TOP, k_lignes: int = K_LIGNES, n_fils: int = 8,
) -> dict:
    """Variables de la famille pour un lot (playlists entières, trié par playlist)."""
    p = lot["playlist_idx"].to_numpy().astype(np.int64)
    t = lot["track_idx"].to_numpy().astype(np.int64)
    rrf = lot["rrf"].to_numpy().astype(np.float64)
    top_indptr, top_indices, rang = premier_tri(p, rrf, t, n_playlists, k_top)
    sortie = {nom: np.full(len(t), np.nan, dtype=np.float32) for nom in NOMS}
    garde = rang <= k_lignes
    if not garde.any():
        return sortie
    ps, ts = p[garde], t[garde]
    brut = paires.calculer(
        ps, ts, top_indptr, top_indices, vue_indptr, vue_indices, inverse, n_fils
    )
    # Le candidat qui est lui-même dans le top a compté un terme nul (lui contre lui) : on
    # rapporte ses moyennes aux (n - 1) autres.
    taille = np.diff(top_indptr)[ps].astype(np.float32)
    dans_top = rang[garde] <= k_top
    correction = np.where(dans_top & (taille > 1), taille / np.maximum(taille - 1, 1), 1.0)
    for ancien, nouveau in RENOMMER.items():
        valeur = brut[ancien].astype(np.float32)
        if nouveau in MOYENNES:
            valeur = valeur * correction.astype(np.float32)
        sortie[nouveau][garde] = valeur
    moy, maxi = cosinus_au_top(ps, ts, top_indptr, top_indices, vecteurs, echelles)
    sortie["cos2_moy"][garde], sortie["cos2_max"][garde] = moy, maxi
    return sortie


def calculateur(decoupe: str, n_fils: int = 8):
    """Fonction `lot -> {nom: tableau}` pour une découpe (à passer en `avant_tirage`)."""
    from banc import cache, candidats
    from banc.arbitre import suivi

    n_playlists = len(candidats.entree(decoupe))
    vue = candidats.vue(decoupe)
    genre = "test" if decoupe in ("test", "controles") else "validation"
    if decoupe.startswith("B2"):  # un pli B2 : index inverse de SA vue (sinon fuite)
        genre = decoupe
    inverse = paires.index_inverse(
        vue.indptr, vue.indices, vue.n_morceaux, suivi.dossier() / f"inverse_{genre}"
    )
    socle = cache.charger()

    def calcul(lot):
        return calculer(
            lot, n_playlists, vue.indptr, vue.indices, inverse, socle.embeddings,
            socle.echelles, n_fils=n_fils,
        )  # fmt: skip

    return calcul

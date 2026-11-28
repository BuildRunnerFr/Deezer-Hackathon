"""Famille `vote` (variables `vd_*`) : vote dense des playlists voisines (rapport Y2 §3).

Une playlist voisine p est une playlist de la vue qui contient au moins un morceau visible.
Son poids : s(p) = Σ sur les visibles v contenus dans p de ln(1 + N / fréquence de v), divisé par
la racine de la longueur de p (N = nombre de playlists de la vue). Pour CHAQUE candidat c de
l'union, même s'il est absent de `voisins` :
- `vd_s1` = Σ s(p) des voisines qui contiennent c ÷ Σ s(p) ; `vd_s2` : la même avec s² ;
- `vd_k50`, `vd_k500` : `vd_s1` limité aux 50 et 500 voisines les plus lourdes ;
- `vd_apres` : la part de `vd_s1` où c vient après le dernier visible de p ;
- `vd_art` : la même somme que `vd_s1` pour l'artiste de c (voisines qui contiennent au moins
  un morceau de cet artiste) ; `vd_part_art` = `vd_s1` ÷ `vd_art` ;
- `vd_q_s1` : rang de `vd_s1` dans la liste de la playlist ÷ nombre de candidats.
Le nombre de voisines n'est pas donné tel quel : son échelle change entre la validation et le
test. Une liste de plus de `MAX_LISTE` playlists par visible est lue une sur k (compte rétabli).
Sans fuite : on ne lit que la vue des sources (`candidats.vue`).
"""

import numpy as np
import polars as pl
from numba import njit, prange

MAX_LISTE = 2000
NOMS = ("vd_s1", "vd_s2", "vd_k50", "vd_k500", "vd_apres", "vd_art", "vd_part_art")


@njit(parallel=True, cache=True)
def _noyau(  # fmt: skip
    bornes,
    cands,
    playlists,
    vis_indptr,
    vis_indices,
    indptr,
    indices,
    inv_indptr,
    inv_indices,
    artiste,
    n_morceaux,
    n_artistes,
    n_playlists_vue,
    n_fils,
    max_liste,
):
    n = len(cands)
    sortie = np.full((n, 7), np.nan, dtype=np.float32)
    n_lot = len(bornes) - 1
    for fil in prange(n_fils):
        local = np.full(n_morceaux, -1, dtype=np.int32)
        est_visible = np.zeros(n_morceaux, dtype=np.bool_)
        art_somme = np.zeros(n_artistes, dtype=np.float64)
        art_vu = np.full(n_artistes, -1, dtype=np.int64)
        for i in range(fil, n_lot, n_fils):
            d, f = bornes[i], bornes[i + 1]
            pl_i = playlists[i]
            vd, vf = vis_indptr[pl_i], vis_indptr[pl_i + 1]
            if d == f or vf == vd:
                continue
            # 1. Voisines et leur poids brut (somme sur les visibles contenus).
            total = 0
            for a in range(vd, vf):
                v = vis_indices[a]
                est_visible[v] = True
                longueur = inv_indptr[v + 1] - inv_indptr[v]
                total += min(longueur, max_liste)
            ids = np.empty(total, dtype=np.int64)
            poids = np.empty(total, dtype=np.float64)
            k = 0
            for a in range(vd, vf):
                v = vis_indices[a]
                debut, fin = inv_indptr[v], inv_indptr[v + 1]
                longueur = fin - debut
                if longueur == 0:
                    continue
                saut = 1 if longueur <= max_liste else longueur // max_liste + 1
                w = np.log(1.0 + n_playlists_vue / longueur) * saut
                for q in range(debut, fin, saut):
                    if k < total:
                        ids[k] = inv_indices[q]
                        poids[k] = w
                        k += 1
            ids, poids = ids[:k], poids[:k]
            ordre = np.argsort(ids)
            ids, poids = ids[ordre], poids[ordre]
            # regroupe par voisine
            m = 0
            for q in range(len(ids)):
                if q > 0 and ids[q] == ids[m - 1]:
                    poids[m - 1] += poids[q]
                else:
                    ids[m] = ids[q]
                    poids[m] = poids[q]
                    m += 1
            ids, poids = ids[:m], poids[:m]
            for q in range(m):
                poids[q] /= np.sqrt(max(indptr[ids[q] + 1] - indptr[ids[q]], 1))
            somme = poids.sum()
            somme2 = (poids * poids).sum()
            rang_voisine = np.empty(m, dtype=np.int64)
            rang_voisine[np.argsort(-poids)] = np.arange(m)
            # 2. Votes des candidats.
            nc = f - d
            for j in range(nc):
                local[cands[d + j]] = j
            s1 = np.zeros(nc)
            s2 = np.zeros(nc)
            k50 = np.zeros(nc)
            k500 = np.zeros(nc)
            apres = np.zeros(nc)
            for q in range(m):
                p, s = ids[q], poids[q]
                dernier = -1
                for r in range(indptr[p], indptr[p + 1]):
                    if est_visible[indices[r]]:
                        dernier = r
                for r in range(indptr[p], indptr[p + 1]):
                    x = indices[r]
                    ax = artiste[x]
                    if ax >= 0 and art_vu[ax] != p:
                        art_vu[ax] = p
                        art_somme[ax] += s
                    j = local[x]
                    if j >= 0:
                        s1[j] += s
                        s2[j] += s * s
                        if rang_voisine[q] < 50:
                            k50[j] += s
                        if rang_voisine[q] < 500:
                            k500[j] += s
                        if r > dernier:
                            apres[j] += s
            for j in range(nc):
                c = cands[d + j]
                ligne = d + j
                if somme > 0:
                    sortie[ligne, 0] = s1[j] / somme
                    sortie[ligne, 1] = s2[j] / somme2
                    sortie[ligne, 2] = k50[j] / somme
                    sortie[ligne, 3] = k500[j] / somme
                    sortie[ligne, 4] = apres[j] / s1[j] if s1[j] > 0 else 0.0
                    ac = artiste[c]
                    if ac >= 0:
                        sortie[ligne, 5] = art_somme[ac] / somme
                        if art_somme[ac] > 0:
                            sortie[ligne, 6] = s1[j] / art_somme[ac]
                local[c] = -1
            # remise à zéro de ce que la playlist a touché
            for a in range(vd, vf):
                est_visible[vis_indices[a]] = False
            for q in range(m):
                p = ids[q]
                for r in range(indptr[p], indptr[p + 1]):
                    ax = artiste[indices[r]]
                    if ax >= 0:
                        art_somme[ax] = 0.0
                        art_vu[ax] = -1
    return sortie


def calculer(p, t, vis_indptr, vis_indices, vue_indptr, vue_indices, inverse, artiste,
             n_fils: int = 8) -> dict:  # fmt: skip
    """Variables `vd_*` pour des lignes triées par playlist (`p` : numéro dans la découpe)."""
    p = np.asarray(p, dtype=np.int64)
    if len(p) == 0:
        return {nom: np.zeros(0, dtype=np.float32) for nom in (*NOMS, "vd_q_s1")}
    coupes = np.flatnonzero(np.diff(p)) + 1
    bornes = np.concatenate([[0], coupes, [len(p)]]).astype(np.int64)
    inv_indptr, inv_indices = inverse
    artiste = np.asarray(artiste, dtype=np.int64)
    sortie = _noyau(
        bornes,
        np.asarray(t, dtype=np.int64),
        p[bornes[:-1]],
        np.asarray(vis_indptr, dtype=np.int64),
        np.asarray(vis_indices, dtype=np.int64),
        np.asarray(vue_indptr),
        np.asarray(vue_indices),
        np.asarray(inv_indptr),
        np.asarray(inv_indices),
        artiste,
        len(inv_indptr) - 1,
        int(artiste.max()) + 1,
        float(len(vue_indptr) - 1),
        n_fils,
        MAX_LISTE,
    )
    resultat = {nom: sortie[:, k] for k, nom in enumerate(NOMS)}
    q = (
        pl.DataFrame({"p": p, "x": resultat["vd_s1"]})
        .with_columns(pl.col("x").fill_nan(None))
        .select(
            ((pl.col("x").rank("average", descending=True).over("p") - 1) / pl.len().over("p"))
            .cast(pl.Float32)
            .fill_null(np.nan)
        )
        .to_series()
        .to_numpy()
    )
    resultat["vd_q_s1"] = q
    return resultat


def calculateur(decoupe: str, n_fils: int = 8):
    """Fonction `lot -> {nom: tableau}` pour une découpe (à passer en `avant_tirage`)."""
    from banc import cache, candidats
    from banc.arbitre import paires, suivi, variables

    e = candidats.entree(decoupe)
    vue = candidats.vue(decoupe)
    genre = variables.nom_de_vue(decoupe)  # un pli : son propre index
    inverse = paires.index_inverse(
        vue.indptr, vue.indices, vue.n_morceaux, suivi.dossier() / f"inverse_{genre}"
    )
    artiste = (
        pl.read_parquet(cache.charger().dossier / "morceaux.parquet", columns=["artiste"])
        .to_series()
        .to_numpy()
    )

    def calcul(lot):
        return calculer(
            lot["playlist_idx"].to_numpy(), lot["track_idx"].to_numpy(), e.visibles_indptr,
            e.visibles_indices, vue.indptr, vue.indices, inverse, artiste, n_fils,
        )  # fmt: skip

    return calcul

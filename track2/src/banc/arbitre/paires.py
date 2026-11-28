"""Variables de paires : le candidat face à CHAQUE morceau visible, dans les playlists que les
sources ont le droit de lire (famille `paires`).

Pour un candidat `c` et un morceau visible `v` : `n(c, v)` = nombre de playlists qui les
contiennent tous les deux ; `apres(c, v)` = nombre de playlists où `c` vient après `v`, à 60
rangs au plus. On en tire, sans jamais donner de compte brut (l'échelle changerait entre la
validation et le vrai test) :

- `co_max`, `co_moy`, `co_dernier` : n / racine(fréquence de c × fréquence de v), au maximum,
  en moyenne sur les visibles, et avec le dernier visible ;
- `co_cond_moy`, `co_cond_max` : n / fréquence de v (« parmi les playlists qui ont v, combien
  ont c ») ;
- `co_part` : part des visibles qui partagent au moins une playlist avec le candidat ;
- `suite_moy`, `suite_max`, `suite_dernier` : apres / fréquence de v ;
- `co_part_apres` : Σ_v (playlists où c vient après v, à n'importe quelle distance) ÷ Σ_v n(c, v)
  (paquet « ordre » du rapport RC1, `k_part_apres`) ;
- `co_idf_moy` : moyenne de n / racine(f_c × f_v) pondérée par l'IDF de chaque visible,
  log(N / f_v) (N = playlists de la vue) : un visible rare compte plus qu'un tube ;
- `co_3_premiers`, `co_3_derniers` : la même valeur moyenne sur les 3 premiers et les 3
  derniers visibles (dérive de la playlist ; la chaîne en tire leur rapport).

Aucun morceau caché n'entre ici : on ne lit que la vue des sources (`candidats.vue`), où les
playlists de B, V et V2 sont réduites à leur partie visible.
"""

from pathlib import Path

import numpy as np
from numba import njit, prange

FENETRE = 60  # « vient après » : à 60 rangs au plus
MAX_LISTE = 4000  # playlists lues au plus par morceau visible (au-delà : une sur k, compte rétabli)
NOMS = (
    "co_max",
    "co_moy",
    "co_dernier",
    "co_cond_moy",
    "co_cond_max",
    "co_part",
    "suite_moy",
    "suite_max",
    "suite_dernier",
    "co_part_apres",
    "co_idf_moy",
    "co_3_premiers",
    "co_3_derniers",
)


@njit(cache=True)
def _inverser(indptr, indices, n_morceaux):
    """Index inversé : pour chaque morceau, les playlists qui le contiennent (croissantes)."""
    compte = np.zeros(n_morceaux + 1, dtype=np.int64)
    for x in indices:
        compte[x + 1] += 1
    inv_indptr = np.cumsum(compte)
    place = inv_indptr[:-1].copy()
    inv_indices = np.empty(len(indices), dtype=np.int32)
    for p in range(len(indptr) - 1):
        for r in range(indptr[p], indptr[p + 1]):
            x = indices[r]
            inv_indices[place[x]] = p
            place[x] += 1
    return inv_indptr, inv_indices


def index_inverse(indptr, indices, n_morceaux: int, memo: Path | None = None):
    """`(inv_indptr, inv_indices)`, gardés sur le disque dans `memo` (préfixe de fichier) et
    relus mappés : rien ne reste en mémoire."""
    if memo is not None:
        a, b = Path(f"{memo}_indptr.npy"), Path(f"{memo}_indices.npy")
        if not (a.exists() and b.exists()):
            inv_indptr, inv_indices = _inverser(
                np.asarray(indptr, dtype=np.int64), np.asarray(indices), n_morceaux
            )
            np.save(a, inv_indptr)
            np.save(b, inv_indices)
            del inv_indptr, inv_indices
        return np.load(a, mmap_mode="r"), np.load(b, mmap_mode="r")
    return _inverser(np.asarray(indptr, dtype=np.int64), np.asarray(indices), n_morceaux)


@njit(parallel=True, cache=True)
def _noyau(
    bornes,
    cands,
    vis_indptr,
    vis_indices,
    playlists,
    indptr,
    indices,
    inv_indptr,
    inv_indices,
    n_morceaux,
    n_fils,
    fenetre,
    max_liste,
):
    """Neuf variables par ligne (voir `NOMS`). `bornes[i] : bornes[i + 1]` = lignes de la
    i-ième playlist du lot ; `playlists[i]` = son numéro dans la découpe."""
    n = len(cands)
    sortie = np.full((n, 13), np.nan, dtype=np.float32)
    n_vue = np.float32(len(indptr) - 1)
    n_lot = len(bornes) - 1
    for fil in prange(n_fils):
        local = np.full(n_morceaux, -1, dtype=np.int32)
        for i in range(fil, n_lot, n_fils):
            d, f = bornes[i], bornes[i + 1]
            pl = playlists[i]
            vd, vf = vis_indptr[pl], vis_indptr[pl + 1]
            nv = vf - vd
            if d == f or nv == 0:
                continue
            nc = f - d
            for j in range(nc):
                local[cands[d + j]] = j
            co = np.zeros((nc, nv), dtype=np.float32)
            ap = np.zeros((nc, nv), dtype=np.float32)
            apres_tout = np.zeros(nc, dtype=np.float32)  # c après v, à n'importe quelle distance
            fv = np.zeros(nv, dtype=np.float32)
            for a in range(nv):
                v = vis_indices[vd + a]
                debut, fin = inv_indptr[v], inv_indptr[v + 1]
                longueur = fin - debut
                fv[a] = longueur
                saut = 1
                if longueur > max_liste:
                    saut = longueur // max_liste + 1
                poids = np.float32(saut)
                for q in range(debut, fin, saut):
                    p = inv_indices[q]
                    place_v = -1
                    for r in range(indptr[p], indptr[p + 1]):
                        x = indices[r]
                        if x == v:
                            place_v = r
                            continue
                        j = local[x]
                        if j >= 0:
                            co[j, a] += poids
                            if place_v >= 0:
                                apres_tout[j] += poids
                                if r - place_v <= fenetre:
                                    ap[j, a] += poids
            for j in range(nc):
                c = cands[d + j]
                fc = np.float32(inv_indptr[c + 1] - inv_indptr[c])
                s_max = np.float32(0.0)
                s_moy = np.float32(0.0)
                c_moy = np.float32(0.0)
                c_max = np.float32(0.0)
                a_moy = np.float32(0.0)
                a_max = np.float32(0.0)
                part = np.float32(0.0)
                s = np.float32(0.0)
                cond = np.float32(0.0)
                suite = np.float32(0.0)
                s_idf = np.float32(0.0)
                w_idf = np.float32(0.0)
                s_deb = np.float32(0.0)
                s_fin = np.float32(0.0)
                for a in range(nv):
                    s = np.float32(0.0)
                    cond = np.float32(0.0)
                    suite = np.float32(0.0)
                    if fv[a] > 0:
                        cond = co[j, a] / fv[a]
                        suite = ap[j, a] / fv[a]
                        if fc > 0:
                            s = co[j, a] / np.sqrt(fc * fv[a])
                    s_moy += s
                    c_moy += cond
                    a_moy += suite
                    s_max = max(s_max, s)
                    c_max = max(c_max, cond)
                    a_max = max(a_max, suite)
                    if co[j, a] > 0:
                        part += 1
                    if fv[a] > 0:
                        idf = np.float32(np.log(n_vue / fv[a]))
                        s_idf += idf * s
                        w_idf += idf
                    if a < 3:
                        s_deb += s
                    if a >= nv - 3:
                        s_fin += s
                ligne = d + j
                sortie[ligne, 0] = s_max
                sortie[ligne, 1] = s_moy / nv
                sortie[ligne, 2] = s  # dernier visible
                sortie[ligne, 3] = c_moy / nv
                sortie[ligne, 4] = c_max
                sortie[ligne, 5] = part / nv
                sortie[ligne, 6] = a_moy / nv
                sortie[ligne, 7] = a_max
                sortie[ligne, 8] = suite
                total_co = co[j, :].sum()
                if total_co > 0:
                    sortie[ligne, 9] = apres_tout[j] / total_co
                if w_idf > 0:
                    sortie[ligne, 10] = s_idf / w_idf
                k3 = min(3, nv)
                sortie[ligne, 11] = s_deb / k3
                sortie[ligne, 12] = s_fin / k3
            for j in range(nc):
                local[cands[d + j]] = -1
    return sortie


def calculer(p, t, vis_indptr, vis_indices, vue_indptr, vue_indices, inverse, n_fils: int = 8):
    """Variables de paires pour des lignes triées par playlist : `p` (numéro de playlist dans
    la découpe) et `t` (morceau candidat). `vue_*` : la matrice que les sources peuvent lire ;
    `inverse` : son index inversé. Renvoie `{nom: tableau float32}`."""
    p = np.asarray(p, dtype=np.int64)
    if len(p) == 0:
        return {nom: np.zeros(0, dtype=np.float32) for nom in NOMS}
    coupes = np.flatnonzero(np.diff(p)) + 1
    bornes = np.concatenate([[0], coupes, [len(p)]]).astype(np.int64)
    inv_indptr, inv_indices = inverse
    n_morceaux = len(inv_indptr) - 1
    sortie = _noyau(
        bornes,
        np.asarray(t, dtype=np.int64),
        np.asarray(vis_indptr, dtype=np.int64),
        np.asarray(vis_indices, dtype=np.int64),
        p[bornes[:-1]],
        np.asarray(vue_indptr),
        np.asarray(vue_indices),
        np.asarray(inv_indptr),
        np.asarray(inv_indices),
        n_morceaux,
        n_fils,
        FENETRE,
        MAX_LISTE,
    )
    return {nom: sortie[:, k] for k, nom in enumerate(NOMS)}

"""Item2vec ordonné (ORDRE 30) : colonnes de cosinus sur les couples de l'union.

Item2vec = word2vec (skip-gram) sur les playlists lues comme des phrases, les morceaux étant les
mots, DANS L'ORDRE de la playlist : deux morceaux proches dans une playlist (fenêtre de 5) se
rapprochent dans l'espace des vecteurs. L'entraînement (gensim) se fait hors de ce module
(`scripts/mac_titouan_i2v.py`) ; ici, seulement le corpus et de l'algèbre numpy, testables sur des
données fictives.

Colonnes, pour un couple (playlist p, candidat c), avec des vecteurs normés (cosinus) :
- `i2v_cos_dernier`   = cos(c, dernier visible de p qui a un vecteur) ;
- `i2v_cos_3derniers` = moyenne des cos(c, k) sur les 3 derniers visibles qui ont un vecteur
                        (sur ceux qui existent s'il y en a moins de 3) ;
- `i2v_cos_max`       = max des cos(c, k) sur les visibles qui ont un vecteur ;
- `i2v_cos_moy`       = cos(c, moyenne des vecteurs normés des visibles qui ont un vecteur).
Conventions : un visible sans vecteur (morceau trop rare, min_count) est sauté, l'ordre des
autres est gardé ; NaN partout si le candidat n'a pas de vecteur ou si aucun visible n'en a
(titre seul, visibles tous rares) ; NaN aussi pour `i2v_cos_moy` si la moyenne est nulle.
"""

import numpy as np

COLONNES = ("i2v_cos_dernier", "i2v_cos_3derniers", "i2v_cos_max", "i2v_cos_moy")


def ecrire_corpus(indptr, indices, chemin, lot: int = 50_000) -> int:
    """Une ligne par playlist (morceaux séparés par des espaces, dans l'ordre du CSR) ; une
    playlist vide donne une ligne vide (gensim l'ignore). Renvoie le nombre de lignes."""
    indptr = np.asarray(indptr, dtype=np.int64)
    n = len(indptr) - 1
    with open(chemin, "w", encoding="ascii") as f:
        for a in range(0, n, lot):
            b = min(a + lot, n)
            bloc = np.asarray(indices[indptr[a] : indptr[b]])
            coupes = indptr[a + 1 : b] - indptr[a]
            f.write("\n".join(" ".join(map(str, x)) for x in np.split(bloc, coupes)) + "\n")
    return n


def table_inverse(mots, n_morceaux: int) -> np.ndarray:
    """`ligne[morceau]` = sa ligne dans la matrice des vecteurs, -1 sans vecteur."""
    mots = np.asarray(mots, dtype=np.int64)
    ligne = np.full(max(int(n_morceaux), int(mots.max(initial=-1)) + 1), -1, dtype=np.int64)
    ligne[mots] = np.arange(len(mots))
    return ligne


def normer(x) -> np.ndarray:
    """Lignes de norme 1, en float32 (une ligne nulle reste nulle)."""
    x = np.asarray(x, dtype=np.float32)
    n = np.linalg.norm(x, axis=1, keepdims=True)
    return x / np.where(n > 0, n, 1).astype(np.float32)


def bornes(playlist_idx) -> np.ndarray:
    """Débuts des groupes d'une colonne triée par playlist (dernier élément = longueur)."""
    p = np.asarray(playlist_idx)
    if len(p) and np.any(np.diff(p) < 0):
        raise ValueError("couples non triés par playlist")
    return np.concatenate([[0], np.flatnonzero(np.diff(p)) + 1, [len(p)]]).astype(np.int64)


def colonnes(playlist_idx, track_idx, unitaires, ligne, vis_indptr, vis_indices) -> dict:
    """Les 4 colonnes pour des couples triés par playlist (voir l'en-tête du module).

    `unitaires` : vecteurs normés (une ligne par mot) ; `ligne` : `table_inverse`.
    `vis_indptr/vis_indices` : visibles de chaque playlist, DANS L'ORDRE de la playlist."""
    p = np.asarray(playlist_idx, dtype=np.int64)
    t = np.asarray(track_idx, dtype=np.int64)
    vis_indptr = np.asarray(vis_indptr, dtype=np.int64)
    n = len(p)
    sortie = {c: np.full(n, np.nan, dtype=np.float32) for c in COLONNES}
    lg_c = np.full(n, -1, dtype=np.int64)
    dedans = t < len(ligne)
    lg_c[dedans] = ligne[t[dedans]]
    b = bornes(p)
    for g in range(len(b) - 1):
        a, z = int(b[g]), int(b[g + 1])
        pl_ = int(p[a])
        vis = np.asarray(vis_indices[vis_indptr[pl_] : vis_indptr[pl_ + 1]], dtype=np.int64)
        vis = vis[vis < len(ligne)]
        lv = ligne[vis]
        lv = lv[lv >= 0]  # visibles dotés d'un vecteur, ordre gardé
        if not len(lv):
            continue
        ok = lg_c[a:z] >= 0
        if not ok.any():
            continue
        idx = np.flatnonzero(ok) + a
        vc = unitaires[lg_c[idx]]
        vv = unitaires[lv]
        s = vc @ vv.T  # candidats × visibles (cosinus)
        sortie["i2v_cos_dernier"][idx] = s[:, -1]
        sortie["i2v_cos_3derniers"][idx] = s[:, -3:].mean(axis=1)
        sortie["i2v_cos_max"][idx] = s.max(axis=1)
        m = vv.astype(np.float64).mean(axis=0)
        nm = np.linalg.norm(m)
        if nm > 0:
            sortie["i2v_cos_moy"][idx] = (vc @ (m / nm).astype(np.float32)).astype(np.float32)
    return sortie


def auc_par_playlist(playlist_idx, valeur, etiquette) -> dict:
    """AUC interne (caché contre non caché DANS la même playlist), moyenne sur les playlists.

    Deux lectures des NaN : `definis` = AUC sur les seuls couples définis de la playlist
    (playlists avec au moins un caché et un non caché définis) ; `nan_bas` = NaN rangés sous
    toutes les valeurs (ex aequo entre eux). Ex aequo comptés à moitié (rangs moyens)."""
    import polars as pl

    v = np.asarray(valeur, dtype=np.float64)
    y = np.asarray(etiquette, dtype=bool)
    sortie = {}
    for nom, garde, vv in (
        ("definis", np.isfinite(v), v),
        ("nan_bas", np.ones(len(v), bool), np.where(np.isfinite(v), v, -np.inf)),
    ):
        t = pl.DataFrame(
            {"p": np.asarray(playlist_idx)[garde], "v": vv[garde], "y": y[garde]}
        ).with_columns(pl.col("v").rank("average").over("p").alias("r"))
        g = (
            t.group_by("p")
            .agg(
                pl.col("y").sum().alias("n1"),
                (~pl.col("y")).sum().alias("n0"),
                pl.col("r").filter(pl.col("y")).sum().alias("s1"),
            )
            .filter((pl.col("n1") > 0) & (pl.col("n0") > 0))
        )
        n1 = g["n1"].to_numpy().astype(np.float64)
        n0 = g["n0"].to_numpy().astype(np.float64)
        a = (g["s1"].to_numpy() - n1 * (n1 + 1) / 2) / (n1 * n0)
        sortie[nom] = float(a.mean()) if len(a) else float("nan")
        sortie[nom + "_playlists"] = len(a)
    return sortie


def auc(valeurs, etiquettes) -> float:
    """AUC globale (Mann-Whitney, rangs moyens) ; NaN rangés sous toutes les valeurs."""
    from scipy.stats import rankdata

    v = np.asarray(valeurs, dtype=np.float64)
    v = np.where(np.isfinite(v), v, -np.inf)
    y = np.asarray(etiquettes, dtype=bool)
    n1, n0 = int(y.sum()), int((~y).sum())
    if not n1 or not n0:
        return float("nan")
    r = rankdata(v)
    return float((r[y].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))

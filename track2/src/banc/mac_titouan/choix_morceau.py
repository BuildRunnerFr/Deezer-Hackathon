"""Le choix du morceau dans un artiste voté (ORDRE 5, Mac de Titouan).

Image : les voisines désignent des artistes (`artistes.top_artistes`) ; il reste à choisir
quels morceaux de chaque artiste proposer. Chaque ligne candidate est un triplet
(playlist, artiste voté, morceau de li'artiste) : les morceaux votés par les voisines plus les
`n_repli` morceaux les plus fréquents de la vue (le « marché »). Quatre classements simples
des morceaux d'un artiste sont comparés :

    (a) part chez les voisines : vote(t) / vote(a), repli part de t dans li'artiste (réglage actuel)
    (b) marché : nombre de playlists de la vue qui contiennent t
    (c) album : t est sur un album dont un morceau est visible, ou que les voisines ont voté
        (part du vote de li'artiste qui va aux AUTRES morceaux de li'album)
    (d) vecteur : cosinus entre le vecteur Deezer de t et le centre des vecteurs des visibles

puis un petit modèle (LightGBM) qui les combine. Rien de caché n'entre dans les
caractéristiques : votes (vue), comptes (vue), métadonnées et vecteurs du socle.
"""

import numpy as np

# colonnes de la matrice de caractéristiques, dans li'ordre
NOMS = (
    "vote_artiste_rel", "log_vote_artiste", "rang_artiste", "artiste_visibles",
    "vote", "part_vote", "vote_rel", "part_marche", "log_comptes", "rang_marche",
    "album_autres", "album_visibles", "cosinus", "a_vecteur", "n_visibles", "titre_visible",
    "popularite", "rang_a", "rang_c", "rang_d",
)  # fmt: skip
CLASSEMENTS = ("a_part_voisines", "b_marche", "c_album", "d_vecteur")


# --------------------------------------------------------------------------------------
# Briques pures (testées sur données fictives)
# --------------------------------------------------------------------------------------


def rang_dans_artiste(artiste: np.ndarray, comptes: np.ndarray) -> np.ndarray:
    """Rang (1 = le plus fréquent) de chaque morceau parmi ceux de son artiste, par comptes
    décroissants puis entier croissant ; 0 pour un morceau sans artiste."""
    artiste = np.asarray(artiste, dtype=np.int64)
    comptes = np.asarray(comptes)
    t = np.flatnonzero(artiste >= 0)
    a = artiste[t]
    ordre = np.lexsort((t, -comptes[t], a))
    t, a = t[ordre], a[ordre]
    nouveau = np.concatenate([[True], a[1:] != a[:-1]]) if len(a) else np.zeros(0, bool)
    debut = np.flatnonzero(nouveau)
    pos = np.arange(len(t)) - np.repeat(debut, np.diff(np.append(debut, len(t))))
    rang = np.zeros(len(artiste), dtype=np.int32)
    rang[t] = pos + 1
    return rang


def lignes_artistes(lignes_v, morceaux_v, votes_v, art_l, art_a, artiste, catalogue, n_repli):
    """Lignes candidates (ligne, morceau, position dans `art_*`, vote direct) : morceaux votés
    dont li'artiste est retenu, puis les `n_repli` morceaux les plus fréquents de chaque artiste
    retenu qui n'ont pas de vote (vote direct 0). Même logique que
    `artistes.scores_artiste_vote`."""
    lignes_v = np.asarray(lignes_v, dtype=np.int64)
    morceaux_v = np.asarray(morceaux_v, dtype=np.int64)
    votes_v = np.asarray(votes_v, dtype=np.float64)
    art_l = np.asarray(art_l, dtype=np.int64)
    art_a = np.asarray(art_a, dtype=np.int64)
    n_art = np.int64(max(int(art_a.max(initial=0)), int(np.max(artiste, initial=0))) + 2)
    cle_art = art_l * n_art + art_a
    ordre = np.argsort(cle_art, kind="stable")
    cle_triee = cle_art[ordre]
    a_v = np.asarray(artiste)[morceaux_v]
    cle = lignes_v * n_art + np.maximum(a_v, 0)
    p = np.minimum(np.searchsorted(cle_triee, cle), max(len(cle_triee) - 1, 0))
    retenu = (a_v >= 0) & (len(cle_triee) > 0)
    if len(cle_triee):
        retenu &= cle_triee[p] == cle
    pos_v = ordre[p[retenu]] if len(cle_triee) else np.zeros(0, np.int64)

    pos_r, t_r = catalogue.morceaux(art_a, n_repli)
    l_r = art_l[pos_r]
    n_m = np.int64(max(int(morceaux_v.max(initial=0)), int(t_r.max(initial=0))) + 2)
    deja = np.isin(l_r * n_m + t_r, lignes_v * n_m + morceaux_v)
    return (
        np.concatenate([lignes_v[retenu], l_r[~deja]]),
        np.concatenate([morceaux_v[retenu], t_r[~deja]]),
        np.concatenate([pos_v, pos_r[~deja]]).astype(np.int64),
        np.concatenate([votes_v[retenu], np.zeros(int((~deja).sum()))]),
    )


def compter_par_cle(cles_ref: np.ndarray, cles: np.ndarray, poids=None) -> np.ndarray:
    """Pour chaque élément de `cles`, la somme des `poids` (1 par défaut) des `cles_ref` égales."""
    u, inv = np.unique(np.asarray(cles_ref, dtype=np.int64), return_inverse=True)
    somme = np.bincount(inv, weights=poids, minlength=len(u)) if len(u) else np.zeros(0)
    cles = np.asarray(cles, dtype=np.int64)
    if len(u) == 0:
        return np.zeros(len(cles))
    p = np.minimum(np.searchsorted(u, cles), len(u) - 1)
    return np.where(u[p] == cles, somme[p], 0.0)


def rangs_groupes(groupe, critere, departage, morceau) -> np.ndarray:
    """Rang (1, 2, ...) de chaque ligne dans son groupe, par `critere` décroissant, puis
    `departage` décroissant, puis `morceau` croissant."""
    groupe = np.asarray(groupe, dtype=np.int64)
    ordre = np.lexsort((morceau, -np.asarray(departage), -np.asarray(critere), groupe))
    g = groupe[ordre]
    if len(g) == 0:
        return np.zeros(0, dtype=np.int32)
    nouveau = np.concatenate([[True], g[1:] != g[:-1]])
    debut = np.flatnonzero(nouveau)
    pos = np.arange(len(g)) - np.repeat(debut, np.diff(np.append(debut, len(g))))
    rang = np.empty(len(g), dtype=np.int32)
    rang[ordre] = pos + 1
    return rang


def normes_vecteurs(embeddings, morceau_par_bloc: int = 1_000_000) -> np.ndarray:
    """Norme de chaque ligne d'entiers (le cosinus ne dépend pas de li'échelle)."""
    n = embeddings.shape[0]
    sortie = np.zeros(n, dtype=np.float32)
    for i in range(0, n, morceau_par_bloc):
        e = np.asarray(embeddings[i : i + morceau_par_bloc], dtype=np.float32)
        sortie[i : i + morceau_par_bloc] = np.sqrt(np.einsum("ij,ij->i", e, e))
    return sortie


def centres(indptr, indices, embeddings, normes, repli_indptr=None, repli_indices=None):
    """Centre (normé) des vecteurs normés des morceaux de chaque ligne du CSR ; à défaut de
    morceau avec vecteur, celui du CSR de repli ; ligne nulle si rien."""
    indptr = np.asarray(indptr, dtype=np.int64)
    n = len(indptr) - 1

    def moyenne(ip, ix):
        ix = np.asarray(ix, dtype=np.int64)
        li = np.repeat(np.arange(n), np.diff(ip))
        nm = normes[ix]
        ok = nm > 0
        e = np.asarray(embeddings[ix[ok]], dtype=np.float32) / nm[ok][:, None]
        c = np.zeros((n, embeddings.shape[1]), dtype=np.float32)
        np.add.at(c, li[ok], e)
        return c

    c = moyenne(indptr, indices)
    vide = ~np.any(c != 0, axis=1)
    if repli_indptr is not None and vide.any():
        c2 = moyenne(np.asarray(repli_indptr, dtype=np.int64), repli_indices)
        c[vide] = c2[vide]
    nc = np.linalg.norm(c, axis=1)
    c[nc > 0] /= nc[nc > 0][:, None]
    return c


def cosinus(lignes, morceaux, embeddings, normes, centres_, bloc: int = 400_000):
    """Cosinus entre le vecteur du morceau et le centre de sa ligne (0 sans vecteur)."""
    lignes = np.asarray(lignes, dtype=np.int64)
    morceaux = np.asarray(morceaux, dtype=np.int64)
    sortie = np.zeros(len(lignes), dtype=np.float32)
    for i in range(0, len(lignes), bloc):
        t = morceaux[i : i + bloc]
        e = np.asarray(embeddings[t], dtype=np.float32)
        d = np.einsum("ij,ij->i", e, centres_[lignes[i : i + bloc]])
        nm = normes[t]
        sortie[i : i + bloc] = np.where(nm > 0, d / np.maximum(nm, 1e-12), 0.0)
    return sortie


def parts_retrouvees(rang, caches, k) -> float:
    """Part des cachés (lignes `caches` vraies) dont le rang dans li'artiste est ≤ k."""
    caches = np.asarray(caches, dtype=bool)
    return float((np.asarray(rang)[caches] <= k).mean()) if caches.any() else 0.0


# --------------------------------------------------------------------------------------
# Caractéristiques d'un lot
# --------------------------------------------------------------------------------------


class Contexte:
    """Tableaux globaux (un élément par morceau) et par playlist utiles aux caractéristiques."""

    def __init__(self, artiste, album, comptes, part_marche, popularite, embeddings, normes,
                 centres_, visibles_indptr, visibles_indices, titre_visible):  # fmt: skip
        self.artiste = np.asarray(artiste, dtype=np.int64)
        self.album = np.asarray(album, dtype=np.int64)
        self.comptes = np.asarray(comptes)
        self.part_marche = np.asarray(part_marche, dtype=np.float32)
        self.rang_marche = rang_dans_artiste(self.artiste, self.comptes)
        self.popularite = np.asarray(popularite, dtype=np.float32)
        self.embeddings = embeddings
        self.normes = normes
        self.centres = centres_
        self.vi_indptr = np.asarray(visibles_indptr, dtype=np.int64)
        self.vi_indices = np.asarray(visibles_indices, dtype=np.int64)
        self.titre_visible = np.asarray(titre_visible, dtype=bool)


def caracteristiques(li, t, pos, direct, art_l, art_a, art_v, art_rang, max_vote, debut, ctx):
    """Retire les visibles et calcule les caractéristiques des lignes candidates d'un lot.

    `li` : ligne dans le lot (0..n-1) ; `debut` : première playlist du lot dans li'entrée.
    Renvoie (masque des lignes gardées, dict des colonnes `NOMS`, clé de groupe artiste)."""
    li = np.asarray(li, dtype=np.int64)
    t = np.asarray(t, dtype=np.int64)
    a = art_a[pos]
    va = art_v[pos].astype(np.float64)
    n = int(art_l.max()) + 1 if len(art_l) else 0
    n = max(n, int(li.max(initial=-1)) + 1)
    vi_a, vi_b = ctx.vi_indptr[debut], ctx.vi_indptr[debut + n]
    vis_l = np.repeat(np.arange(n, dtype=np.int64), np.diff(ctx.vi_indptr[debut : debut + n + 1]))
    vis_t = ctx.vi_indices[vi_a:vi_b]

    # album : somme des votes par (ligne, album), avant de retirer les visibles
    alb = ctx.album[t]
    NA = np.int64(ctx.album.max() + 2)
    cle_alb = li * NA + np.maximum(alb, 0)
    somme_alb = compter_par_cle(cle_alb[alb >= 0], cle_alb, direct[alb >= 0])
    album_autres = np.where(alb >= 0, (somme_alb - direct) / va, 0.0)
    v_alb = ctx.album[vis_t]
    album_vis = np.where(alb >= 0, compter_par_cle(vis_l[v_alb >= 0] * NA + v_alb[v_alb >= 0],
                                                    cle_alb), 0.0)  # fmt: skip
    NART = np.int64(ctx.artiste.max() + 2)
    v_art = ctx.artiste[vis_t]
    art_vis = compter_par_cle(vis_l[v_art >= 0] * NART + v_art[v_art >= 0], li * NART + a)

    NM = np.int64(len(ctx.artiste) + 1)
    # jamais un visible, jamais un morceau de compte nul dans la vue (il n'existerait que
    # parce qu'il est caché ailleurs : fuite)
    garde = ~np.isin(li * NM + t, vis_l * NM + vis_t) & (ctx.comptes[t] > 0)
    li, t, a, va, direct = li[garde], t[garde], a[garde], va[garde], direct[garde]
    album_autres, album_vis, art_vis = album_autres[garde], album_vis[garde], art_vis[garde]
    rang_art = art_rang[pos[garde]]

    lg = debut + li
    cos = cosinus(lg, t, ctx.embeddings, ctx.normes, ctx.centres)
    a_vec = (ctx.normes[t] > 0).astype(np.float32)
    part_vote = np.minimum(direct / va, 1.0)
    part_marche = ctx.part_marche[t]
    part_a = np.where(direct > 0, part_vote, part_marche)
    comptes = ctx.comptes[t].astype(np.float64)
    groupe = li * NART + a
    max_va = np.zeros(n)
    np.maximum.at(max_va, art_l, art_v.astype(np.float64))
    n_vis = np.diff(ctx.vi_indptr[debut : debut + n + 1])

    rang_a = rangs_groupes(groupe, part_a, comptes, t)
    rang_c = rangs_groupes(groupe, (album_vis > 0) + album_autres, comptes, t)
    rang_d = rangs_groupes(groupe, np.where(a_vec > 0, cos, -2.0), comptes, t)
    rang_b = rangs_groupes(groupe, comptes, np.zeros(len(t)), t)
    f = {
        "vote_artiste_rel": va / np.maximum(max_va[li], 1e-12),
        "log_vote_artiste": np.log(np.maximum(va, 1e-12)),
        "rang_artiste": rang_art,
        "artiste_visibles": art_vis,
        "vote": (direct > 0).astype(np.float32),
        "part_vote": part_vote,
        "vote_rel": direct / np.maximum(max_vote[li], 1e-12),
        "part_marche": part_marche,
        "log_comptes": np.log1p(comptes),
        "rang_marche": ctx.rang_marche[t],
        "album_autres": album_autres,
        "album_visibles": album_vis,
        "cosinus": cos,
        "a_vecteur": a_vec,
        "n_visibles": n_vis[li],
        "titre_visible": ctx.titre_visible[lg].astype(np.float32),
        "popularite": ctx.popularite[t],
        "rang_a": rang_a,
        "rang_c": rang_c,
        "rang_d": rang_d,
    }
    rangs = {"a_part_voisines": rang_a, "b_marche": rang_b, "c_album": rang_c, "d_vecteur": rang_d}
    return garde, li, t, a, va, part_a, f, rangs, groupe


def matrice(f: dict) -> np.ndarray:
    return np.column_stack([np.asarray(f[k], dtype=np.float32) for k in NOMS])

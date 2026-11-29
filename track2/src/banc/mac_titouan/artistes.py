"""Votes d'artistes par les playlists voisines, et source `artiste_vote`.

Image : les playlists qui ressemblent à la nôtre (les « voisines » de `voisins_playlists`)
votent pour des morceaux ; en additionnant les votes des morceaux d'un même artiste, on sait
quels artistes la playlist appelle, même quand le morceau caché lui-même n'a reçu aucun vote.

    vote(artiste a) = Σ_{morceau t de a} vote(t)          (votes complets, visibles compris)
    part(t)         = vote(t) / vote(a)                    si t a reçu un vote,
                    = comptes(t) / Σ_{t' de a} comptes(t') sinon (« repli »),
    score(t)        = (1 − melange) · vote(a) · part(t)^exposant + melange · vote(t)

`comptes(t)` = nombre de playlists de la vue (`candidats.vue`) qui contiennent t : rien de
caché n'y entre. Avec `exposant` = 1 et `melange` = 0, un morceau voté garde son vote ; seuls
les morceaux sans vote des artistes forts sont nouveaux. Un exposant < 1 remonte les morceaux
des artistes très votés.

Le calcul des voisines reprend `Voisinage.candidats` à l'identique (k voisines, similarités
normalisées par la meilleure puis mises à la puissance `puissance`), mais garde les votes
complets au lieu de les couper.
"""

from dataclasses import asdict, dataclass

import numpy as np
import polars as pl
from scipy import sparse

from banc.modeles import creux
from banc.modeles.voisins_playlists import Reglages, Voisinage

N_ARTISTES_TABLE = 300  # artistes au plus par playlist dans `votes_artistes`
SCHEMA_VOTES = {
    "playlist_idx": pl.Int32,
    "artiste": pl.Int32,
    "vote": pl.Float32,
    "rang": pl.Int16,
    "visible": pl.Boolean,
}

# Réglage de voisins de référence (session principale, 28 nov.)
REGLAGES_REFERENCE = Reglages(
    k=500,
    ponderation="rarete",
    rho=0.38,
    exp_longueur=0.5,
    lissage=50.0,
    puissance=2.0,
    exp_cible=0.0,
    lambda_position=0.0,
    poids_titre=0.3,
)


@dataclass(frozen=True)
class Variante:
    """Réglages de la source `artiste_vote`."""

    n_artistes: int = 100  # artistes les mieux votés dont on prend les morceaux
    exposant: float = 1.0  # exposant sur la part du morceau dans son artiste
    melange: float = 0.0  # poids du vote direct du morceau (0 = score par artiste seul)
    n_repli: int = 50  # morceaux sans vote proposés par artiste (les plus fréquents de la vue)

    def nom(self) -> str:
        return f"a{self.n_artistes}_e{self.exposant:g}_m{self.melange:g}_r{self.n_repli}"

    def en_dict(self) -> dict:
        return asdict(self)


# --------------------------------------------------------------------------------------
# Briques pures (testées sur données fictives)
# --------------------------------------------------------------------------------------


def matrice_artistes(artiste: np.ndarray, n_colonnes: int, n_art: int) -> sparse.csr_matrix:
    """Matrice colonnes × artistes (1 si la colonne est un morceau de l'artiste). Les colonnes
    au-delà de `len(artiste)` (mots du titre) et les artistes -1 donnent des lignes vides."""
    art_col = np.full(n_colonnes, -1, dtype=np.int64)
    art_col[: len(artiste)] = artiste
    garde = art_col >= 0
    return sparse.csr_matrix(
        (np.ones(int(garde.sum()), dtype=np.float32), (np.flatnonzero(garde), art_col[garde])),
        shape=(n_colonnes, n_art),
    )


class Catalogue:
    """Pour chaque artiste, ses morceaux présents dans la vue, du plus au moins fréquent, et la
    part de chaque morceau dans son artiste (comptes de playlists de la vue)."""

    def __init__(self, artiste: np.ndarray, comptes: np.ndarray, n_art: int, n_max: int = 300):
        artiste = np.asarray(artiste, dtype=np.int64)
        comptes = np.asarray(comptes, dtype=np.float64)
        comptes = np.concatenate([comptes, np.zeros(max(0, len(artiste) - len(comptes)))])
        comptes = comptes[: len(artiste)]
        vus = (comptes > 0) & (artiste >= 0)
        t = np.flatnonzero(vus)
        a = artiste[t]
        total = np.bincount(a, weights=comptes[t], minlength=n_art)
        self.part = np.zeros(len(artiste), dtype=np.float32)
        self.part[t] = (comptes[t] / total[a]).astype(np.float32)
        ordre = np.lexsort((t, -comptes[t], a))
        t, a = t[ordre], a[ordre]
        debut = np.searchsorted(a, np.arange(n_art + 1))
        rang = np.arange(len(t)) - debut[a]
        garde = rang < n_max
        self.indices = t[garde].astype(np.int64)
        self.indptr = np.searchsorted(a[garde], np.arange(n_art + 1)).astype(np.int64)

    def morceaux(self, artistes: np.ndarray, n: int):
        """(position dans `artistes`, morceau) pour les `n` morceaux les plus fréquents de
        chaque artiste demandé."""
        artistes = np.asarray(artistes, dtype=np.int64)
        debut = self.indptr[artistes]
        tailles = np.minimum(self.indptr[artistes + 1] - debut, n)
        pos = np.repeat(np.arange(len(artistes), dtype=np.int64), tailles)
        decal = np.arange(int(tailles.sum()), dtype=np.int64) - np.repeat(
            np.cumsum(tailles) - tailles, tailles
        )
        return pos, self.indices[debut[pos] + decal]


def top_artistes(votes_art: sparse.csr_matrix, n: int):
    """(lignes, artistes, votes) des `n` artistes les plus votés de chaque ligne, triés par
    ligne puis vote décroissant puis artiste croissant."""
    m = creux.garder_top(creux.sans_zeros(votes_art.tocsr()), n)
    return creux.triplets_tries(m)


def rangs(lignes: np.ndarray) -> np.ndarray:
    """Rang (1, 2, ...) dans chaque ligne, pour des triplets déjà triés par ligne."""
    lignes = np.asarray(lignes)
    if len(lignes) == 0:
        return np.zeros(0, dtype=np.int64)
    nouveau = np.concatenate([[True], lignes[1:] != lignes[:-1]])
    debut = np.flatnonzero(nouveau)
    return np.arange(len(lignes)) - np.repeat(debut, np.diff(np.append(debut, len(lignes)))) + 1


def drapeau_visible(lignes, artistes, visibles_indptr, visibles_indices, artiste, debut=0):
    """Vrai quand `artistes[j]` a un morceau parmi les visibles de la playlist
    `debut + lignes[j]`."""
    lignes = np.asarray(lignes, dtype=np.int64)
    n = int(lignes.max()) + 1 if len(lignes) else 0
    a, b = visibles_indptr[debut], visibles_indptr[debut + n]
    tailles = np.diff(np.asarray(visibles_indptr[debut : debut + n + 1]))
    vis_l = np.repeat(np.arange(n, dtype=np.int64), tailles)
    vis_a = np.asarray(artiste)[np.asarray(visibles_indices[a:b], dtype=np.int64)]
    ok = vis_a >= 0
    base = np.int64(max(int(np.max(artistes, initial=0)), int(vis_a.max(initial=0))) + 2)
    return np.isin(
        lignes * base + np.asarray(artistes, dtype=np.int64), vis_l[ok] * base + vis_a[ok]
    )


def scores_artiste_vote(
    lignes_v: np.ndarray,
    morceaux_v: np.ndarray,
    votes_v: np.ndarray,
    art_l: np.ndarray,
    art_a: np.ndarray,
    art_vote: np.ndarray,
    artiste: np.ndarray,
    catalogue: Catalogue,
    variante: Variante,
):
    """Candidats `artiste_vote` à partir des votes de morceaux (triplets sans doublon) et des
    artistes retenus (`art_l`, `art_a`, `art_vote`, déjà coupés à `n_artistes` par ligne).

    Renvoie (lignes, morceaux, scores), non triés, sans doublon ; les visibles ne sont pas
    retirés ici.
    """
    lignes_v = np.asarray(lignes_v, dtype=np.int64)
    morceaux_v = np.asarray(morceaux_v, dtype=np.int64)
    votes_v = np.asarray(votes_v, dtype=np.float64)
    art_l = np.asarray(art_l, dtype=np.int64)
    art_a = np.asarray(art_a, dtype=np.int64)
    art_vote = np.asarray(art_vote, dtype=np.float64)
    g, m = variante.exposant, variante.melange
    n_art = np.int64(max(int(art_a.max(initial=0)), int(np.max(artiste, initial=0))) + 2)

    # morceaux votés dont l'artiste est retenu
    cle_art = art_l * n_art + art_a
    ordre = np.argsort(cle_art, kind="stable")
    cle_triee, vote_trie = cle_art[ordre], art_vote[ordre]
    a_v = np.asarray(artiste)[morceaux_v]
    cle = lignes_v * n_art + np.maximum(a_v, 0)
    pos = np.minimum(np.searchsorted(cle_triee, cle), max(len(cle_triee) - 1, 0))
    retenu = (a_v >= 0) & (len(cle_triee) > 0)
    if len(cle_triee):
        retenu &= cle_triee[pos] == cle
    va = vote_trie[pos[retenu]]
    direct = votes_v[retenu]
    part = np.minimum(direct / va, 1.0)
    s_vote = (1 - m) * va * part**g + m * direct

    # repli : morceaux sans vote des artistes retenus, part calculée sur les comptes de la vue
    pos_r, t_r = catalogue.morceaux(art_a, variante.n_repli)
    l_r = art_l[pos_r]
    n_m = np.int64(max(int(morceaux_v.max(initial=0)), int(t_r.max(initial=0))) + 2)
    deja = np.isin(l_r * n_m + t_r, lignes_v * n_m + morceaux_v)
    l_r, t_r, pos_r = l_r[~deja], t_r[~deja], pos_r[~deja]
    s_repli = (1 - m) * art_vote[pos_r] * catalogue.part[t_r].astype(np.float64) ** g

    return (
        np.concatenate([lignes_v[retenu], l_r]),
        np.concatenate([morceaux_v[retenu], t_r]),
        np.concatenate([s_vote, s_repli]).astype(np.float32),
    )


def garder_meilleurs(lignes, morceaux, scores, n_lignes, n_colonnes, visibles, debut, n):
    """Les `n` meilleurs candidats de chaque ligne, visibles retirés, en triplets triés."""
    m = sparse.csr_matrix(
        (np.asarray(scores, dtype=np.float32), (np.asarray(lignes), np.asarray(morceaux))),
        shape=(n_lignes, n_colonnes),
    )
    m = creux.garder_top(creux.sans_zeros(m), n + 1000)
    m = creux.retirer_cases(m, visibles[0], visibles[1], debut)
    return creux.triplets_tries(creux.garder_top(m, n))


# --------------------------------------------------------------------------------------
# Parcours des playlists : votes complets par lot
# --------------------------------------------------------------------------------------


def votes_par_lot(modele: Voisinage, e, r: Reglages, lot: int | None = None):
    """Pour chaque lot de playlists de l'entrée `e` : (debut, votes complets des morceaux en
    CSR lot × colonnes, mots du titre mis à zéro). Mêmes voisines que `Voisinage.candidats`."""
    n = len(e)
    vi_indptr, vi_indices = e.visibles
    soi = np.asarray(e.lignes)
    requete, inverse, cible = modele._poids(r)
    q = modele._requetes(vi_indptr, vi_indices, r, requete, e.titres, e.ordonnee)
    lot = lot or max(50, min(300, 400_000 // max(r.k, 1)))
    for debut in range(0, n, lot):
        fin = min(n, debut + lot)
        sim = (q[debut:fin] @ modele.xt).tocsr()
        sim.data *= inverse[sim.indices]
        sim = creux.garder_top(sim, r.k + 1)
        sim.data[sim.indices == soi[debut:fin][creux.lignes_de(sim)]] = 0
        sim = creux.garder_top(creux.sans_zeros(sim), r.k)
        maxi = creux.max_par_ligne(sim)
        sim.data = (sim.data / maxi[creux.lignes_de(sim)]) ** np.float32(r.puissance)
        votes = (sim @ modele.x).tocsr()
        if modele.n_colonnes > modele.n_morceaux:
            votes.data[votes.indices >= modele.n_morceaux] = 0
        if cible is not None:
            votes.data *= cible[votes.indices]
        yield debut, creux.sans_zeros(votes)


def table_votes(lignes, artistes, votes, rang, visible) -> pl.DataFrame:
    return pl.DataFrame(
        {
            "playlist_idx": np.asarray(lignes),
            "artiste": np.asarray(artistes),
            "vote": np.asarray(votes),
            "rang": np.asarray(rang),
            "visible": np.asarray(visible, dtype=bool),
        }
    ).cast(SCHEMA_VOTES)


def calculer(
    modele: Voisinage,
    e,
    artiste: np.ndarray,
    catalogue: Catalogue | None = None,
    variantes: list[Variante] = (),
    r: Reglages = REGLAGES_REFERENCE,
    n_long: int = 1000,
    dire=None,
):
    """Table `votes_artistes` de l'entrée `e` et, pour chaque variante, ses `n_long` meilleurs
    candidats `artiste_vote` (triplets triés, visibles retirés).

    Renvoie (table polars, {nom de variante: (lignes, morceaux, scores)})."""
    n_art = int(np.max(artiste)) + 1
    pa = matrice_artistes(artiste, modele.n_colonnes, n_art)
    n_max_art = max([N_ARTISTES_TABLE] + [v.n_artistes for v in variantes])
    tables, sorties = [], {v.nom(): [] for v in variantes}
    n_fait = 0
    for debut, votes in votes_par_lot(modele, e, r):
        n_l = votes.shape[0]
        art_l, art_a, art_v = top_artistes(votes @ pa, n_max_art)
        rg = rangs(art_l)
        dans_table = rg <= N_ARTISTES_TABLE
        vis = drapeau_visible(
            art_l[dans_table], art_a[dans_table], e.visibles_indptr, e.visibles_indices,
            artiste, debut,
        )  # fmt: skip
        tables.append(
            table_votes(
                art_l[dans_table] + debut,
                art_a[dans_table],
                art_v[dans_table],
                rg[dans_table],
                vis,
            )  # fmt: skip
        )
        if variantes:
            lv = creux.lignes_de(votes)
            tv, vv = votes.indices.astype(np.int64), votes.data
            for v in variantes:
                garde = rg <= v.n_artistes
                ls, ts, ss = scores_artiste_vote(
                    lv, tv, vv, art_l[garde], art_a[garde], art_v[garde], artiste, catalogue, v
                )
                pl_, tl, sl = garder_meilleurs(
                    ls, ts, ss, n_l, modele.n_colonnes, e.visibles, debut, n_long
                )
                sorties[v.nom()].append((pl_ + debut, tl, sl))
        n_fait += n_l
        if dire and (debut // max(n_l, 1)) % 10 == 0:
            dire(f"votes d'artistes : {n_fait}/{len(e)} playlists")
    table = pl.concat(tables) if tables else table_votes([], [], [], [], [])
    resultat = {}
    for nom, morceaux in sorties.items():
        resultat[nom] = tuple(
            np.concatenate([x[i] for x in morceaux]) if morceaux else np.zeros(0) for i in range(3)
        )
    return table, resultat

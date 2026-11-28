"""Source « playlists jumelles, vote par passage » (recette 3 du rapport X1).

Dans la source `voisins`, une playlist voisine vote en bloc pour tous ses morceaux. Ici, elle
vote plus fort pour les morceaux rangés PRÈS de ceux qu'elle partage avec nous : une longue
playlist parle de plusieurs choses, et c'est le passage autour des morceaux communs qui nous
ressemble.

    vote(t) = Σ_{voisines n} poids(n) · [ epsilon + (1 − epsilon) · g(t, n) ]
    g(t, n) = max( exp(−d_apres² / 2 sigma²),  arriere · exp(−d_avant² / 2 sigma²) )

`d_apres` = nombre de rangs entre t et le dernier morceau commun placé AVANT lui dans n ;
`d_avant` = rangs jusqu'au premier morceau commun placé APRÈS lui. `arriere` < 1 fait moins
compter ce qui précède les morceaux communs. epsilon = 1 redonne exactement la source `voisins`.
Le choix des voisines et leur poids viennent de `voisins_playlists.Voisinage`.
"""

from dataclasses import asdict, dataclass, field

import numpy as np
from scipy import sparse

from banc.modeles import creux
from banc.modeles.voisins_playlists import Reglages as ReglagesVoisins
from banc.modeles.voisins_playlists import Voisinage


@dataclass(frozen=True)
class Reglages:
    sigma: float = 15.0
    epsilon: float = 0.3
    arriere: float = 1.0
    voisins: ReglagesVoisins = field(
        default_factory=lambda: ReglagesVoisins(k=500, poids_titre=0.3)
    )

    def en_dict(self) -> dict:
        return asdict(self)


def par_lots(
    modele: Voisinage,
    vue_indptr,
    vue_indices,
    visibles_indptr,
    visibles_indices,
    reglages: Reglages | None = None,
    lignes=None,
    titres=None,
    ordonnee=None,
    n_candidats: int = 300,
    lot: int = 100,
):
    """Triplets (playlist_idx, track_idx, score) lot par lot, triés, sans morceau visible.

    `vue_indptr`, `vue_indices` : les playlists de la vue DANS L'ORDRE de leurs morceaux (les
    mêmes que celles données à `Voisinage`).
    """
    r = reglages or Reglages()
    rv = r.voisins
    vue_indptr = np.asarray(vue_indptr, dtype=np.int64)
    q_indptr = np.asarray(visibles_indptr, dtype=np.int64)
    n = len(q_indptr) - 1
    soi = np.full(n, -1, dtype=np.int64) if lignes is None else np.asarray(lignes)
    requete, inverse, _ = modele._poids(rv)
    q = modele._requetes(visibles_indptr, visibles_indices, rv, requete, titres, ordonnee)
    base = np.int64(modele.n_morceaux + 1)
    marge = int(np.diff(q_indptr).max()) if n else 0
    deux_sigma2 = 2.0 * r.sigma * r.sigma
    for debut in range(0, n, lot):
        fin = min(n, debut + lot)
        sim = modele._voisines(q[debut:fin], soi[debut:fin], rv, inverse)
        # Une ligne par couple (requête, voisine), puis une par morceau de la voisine.
        requete_du_couple = creux.lignes_de(sim)
        voisine = sim.indices.astype(np.int64)
        longueur = vue_indptr[voisine + 1] - vue_indptr[voisine]
        total = int(longueur.sum())
        if total == 0:
            continue
        debut_couple = np.cumsum(longueur) - longueur
        rang = np.arange(total) - np.repeat(debut_couple, longueur)
        morceau = np.asarray(vue_indices)[np.repeat(vue_indptr[voisine], longueur) + rang]
        a = np.repeat(requete_du_couple, longueur)
        poids = np.repeat(sim.data, longueur)
        # Morceaux communs : ceux de la voisine qui sont visibles dans la requête.
        tailles = np.diff(q_indptr[debut : fin + 1])
        visibles = np.repeat(np.arange(fin - debut, dtype=np.int64), tailles) * base + np.asarray(
            visibles_indices[q_indptr[debut] : q_indptr[fin]], dtype=np.int64
        )
        commun = np.isin(a * base + morceau, visibles)
        # Distance au dernier morceau commun avant, et au premier après, dans le même couple.
        position = np.arange(total)
        depart = np.repeat(debut_couple, longueur)
        dernier = np.maximum.accumulate(np.where(commun, position, -1))
        d_apres = np.where(dernier >= depart, position - dernier, np.inf)
        arrivee = np.repeat(debut_couple + longueur, longueur)
        suivant = np.minimum.accumulate(np.where(commun, position, total + 1)[::-1])[::-1]
        d_avant = np.where(suivant < arrivee, suivant - position, np.inf)
        g = np.maximum(
            np.exp(-(d_apres**2) / deux_sigma2), r.arriere * np.exp(-(d_avant**2) / deux_sigma2)
        )
        valeurs = poids * (r.epsilon + (1.0 - r.epsilon) * g)
        votes = sparse.csr_matrix(
            (valeurs.astype(np.float32), (a, morceau)), shape=(fin - debut, modele.n_morceaux)
        )
        votes.sum_duplicates()
        votes = creux.garder_top(votes, n_candidats + marge)
        votes = creux.retirer_cases(votes, visibles_indptr, visibles_indices, debut)
        votes = creux.garder_top(votes, n_candidats)
        p, t, s = creux.triplets_tries(votes)
        yield (p + debut).astype(np.int32), t.astype(np.int32), s.astype(np.float32)


def candidats(
    modele: Voisinage, vue_indptr, vue_indices, visibles_indptr, visibles_indices, *args, **kw
):
    """Comme `par_lots`, d'un seul bloc."""
    sorties = list(
        par_lots(modele, vue_indptr, vue_indices, visibles_indptr, visibles_indices, *args, **kw)
    )
    if not sorties:
        vide = np.zeros(0, dtype=np.int32)
        return vide, vide, np.zeros(0, dtype=np.float32)
    return tuple(np.concatenate([x[i] for x in sorties]) for i in range(3))

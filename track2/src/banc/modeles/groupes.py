"""Sources « artiste » et « album » : les autres morceaux des groupes déjà présents.

Un groupe = un artiste (ou un album). Image : la playlist contient trois morceaux d'un artiste,
on propose ses autres morceaux, les plus écoutés d'abord ; puis, avec `beta` > 0, ceux des
artistes « qui vont avec » (souvent dans les mêmes playlists).

    poids(g) = Σ_{morceau visible i du groupe g} position_i
               + beta · Σ_{groupe visible h} poids(h) · S[h, g] / max S[h, ·]
    score(t) = poids(groupe de t) · (popularité_t / popularité max du groupe)^eta

S = le noyau de `banc.modeles.cooccurrence` calculé sur la matrice playlists × groupes.
`popularité_t` = nombre de playlists du morceau + `poids_externe` × popularité fournie
(par exemple le `popularity_rank` de Deezer ramené entre 0 et 1), ce qui laisse sortir des
morceaux jamais vus dans une playlist d'entraînement.
"""

from dataclasses import asdict, dataclass

import numpy as np
from scipy import sparse

from banc.modeles import creux
from banc.modeles.cooccurrence import Cooccurrence
from banc.modeles.cooccurrence import Reglages as ReglagesNoyau
from banc.modeles.voisins_playlists import poids_position


@dataclass(frozen=True)
class Reglages:
    eta: float = 1.0
    top: int = 100  # morceaux gardés par groupe (les plus populaires)
    beta: float = 0.0  # 0 = seulement les groupes des morceaux visibles
    k_voisins: int = 30  # groupes voisins gardés par groupe
    gamma: float = 0.5
    b: float = 0.4
    lambda_position: float = 0.0
    poids_externe: float = 0.0

    def en_dict(self) -> dict:
        return asdict(self)


class Groupes:
    """`groupe[t]` : entier du groupe du morceau t (-1 = inconnu). `externe[t]` : popularité
    venue d'ailleurs, entre 0 et 1 (facultative)."""

    def __init__(self, indptr, indices, n_morceaux: int, groupe, externe=None):
        self.n_morceaux = n_morceaux
        self.groupe = np.asarray(groupe, dtype=np.int64)
        self.n_groupes = int(self.groupe.max()) + 1 if len(self.groupe) else 0
        self.indptr, self.indices = np.asarray(indptr), np.asarray(indices)
        self.pop = np.bincount(self.indices, minlength=n_morceaux).astype(np.float64)
        self.externe = None if externe is None else np.asarray(externe, dtype=np.float64)
        connus = np.flatnonzero(self.groupe >= 0)
        self.appartenance = sparse.csr_matrix(
            (np.ones(len(connus), dtype=np.float32), (connus, self.groupe[connus])),
            shape=(n_morceaux, self.n_groupes),
        )
        self._noyau: Cooccurrence | None = None
        self._tetes: dict = {}

    def _tete(self, r: Reglages) -> sparse.csr_matrix:
        """Matrice groupes × morceaux : les `top` morceaux de chaque groupe et leur score."""
        cle = (r.eta, r.top, r.poids_externe)
        if cle not in self._tetes:
            pop = self.pop.copy()
            if r.poids_externe and self.externe is not None:
                pop = pop + r.poids_externe * self.externe
            # Seulement des morceaux VUS dans la vue (compte ≥ 1). En validation, un morceau de
            # compte 0 n'existe que parce qu'il est caché dans une playlist masquée : le
            # proposer serait une fuite (41 % de cachés parmi eux sur V). La popularité externe
            # ne sert qu'à départager des morceaux déjà vus.
            morceaux = np.flatnonzero((self.groupe >= 0) & (self.pop > 0))
            groupes = self.groupe[morceaux]
            ordre = np.lexsort((morceaux, -pop[morceaux], groupes))
            morceaux, groupes = morceaux[ordre], groupes[ordre]
            debuts = np.searchsorted(groupes, np.arange(self.n_groupes + 1))
            tailles = np.diff(debuts)
            rang = np.arange(len(morceaux)) - np.repeat(debuts[:-1], tailles)
            maxi = np.repeat(pop[morceaux[np.minimum(debuts[:-1], len(morceaux) - 1)]], tailles)
            garde = rang < r.top
            valeurs = (pop[morceaux] / maxi) ** r.eta
            self._tetes = {
                cle: sparse.csr_matrix(
                    (valeurs[garde].astype(np.float32), (groupes[garde], morceaux[garde])),
                    shape=(self.n_groupes, self.n_morceaux),
                )
            }
        return self._tetes[cle]

    def _voisins(self, utiles: np.ndarray, r: Reglages) -> sparse.csr_matrix:
        """Noyau groupe-groupe pour les groupes `utiles`, chaque ligne ramenée à un maximum de 1."""
        if self._noyau is None:
            g = self.groupe.astype(np.int32)[self.indices]
            connu = g >= 0
            compte = np.add.reduceat(connu, self.indptr[:-1].astype(np.int64)) * (
                np.diff(self.indptr) > 0
            )
            xg = sparse.csr_matrix(
                (
                    np.ones(int(connu.sum()), dtype=np.float32),
                    g[connu],
                    np.concatenate([[0], np.cumsum(compte)]),
                ),
                shape=(len(self.indptr) - 1, self.n_groupes),
            )
            xg.sum_duplicates()
            xg.data[:] = 1
            self._noyau = Cooccurrence(xg.indptr, xg.indices, self.n_groupes)
        reglage = ReglagesNoyau(gamma=r.gamma, b=r.b, k_voisins=r.k_voisins)
        s = self._noyau.noyau(utiles, reglage)
        maxi = creux.max_par_ligne(s)
        s.data /= maxi[creux.lignes_de(s)]
        return s

    def candidats(
        self,
        visibles_indptr,
        visibles_indices,
        reglages: Reglages | None = None,
        ordonnee=None,
        n_candidats: int = 300,
        lot: int = 2000,
    ):
        """Candidats de chaque playlist : (playlist_idx, track_idx, score), triés."""
        r = reglages or Reglages()
        indptr = np.asarray(visibles_indptr, dtype=np.int64)
        n = len(indptr) - 1
        indices = np.asarray(visibles_indices[indptr[0] : indptr[-1]])
        position = poids_position(indptr, r.lambda_position, ordonnee)
        q = creux.matrice(indptr - indptr[0], indices, self.n_morceaux, position)
        poids = (q @ self.appartenance).tocsr()  # playlists × groupes
        if r.beta:
            utiles = np.unique(poids.indices)
            s = self._voisins(utiles, r)
            reduit = sparse.csr_matrix(
                (poids.data, np.searchsorted(utiles, poids.indices), poids.indptr),
                shape=(n, len(utiles)),
            )
            poids = (poids + r.beta * (reduit @ s)).tocsr()
        return self.depuis_poids(poids, visibles_indptr, visibles_indices, r, n_candidats, lot)

    def depuis_poids(
        self,
        poids: sparse.csr_matrix,
        visibles_indptr,
        visibles_indices,
        reglages: Reglages | None = None,
        n_candidats: int = 300,
        lot: int = 2000,
    ):
        """Candidats à partir d'un poids par (playlist, groupe) donné d'avance, par exemple le
        vote des playlists voisines : score(m) = poids(groupe de m) · (pop_m / pop max)^eta,
        `top` morceaux par groupe, morceaux vus dans la vue seulement, visibles retirés."""
        r = reglages or Reglages()
        indptr = np.asarray(visibles_indptr, dtype=np.int64)
        n = len(indptr) - 1
        tete = self._tete(r)
        marge = int(np.diff(indptr).max()) if n else 0
        sorties = []
        for debut in range(0, n, lot):
            votes = (poids[debut : debut + lot] @ tete).tocsr()
            votes = creux.garder_top(votes, n_candidats + marge)
            votes = creux.retirer_cases(votes, visibles_indptr, visibles_indices, debut)
            votes = creux.garder_top(votes, n_candidats)
            p, t, v = creux.triplets_tries(votes)
            sorties.append((p + debut, t, v))
        if not sorties:
            vide = np.zeros(0, dtype=np.int32)
            return vide, vide, np.zeros(0, dtype=np.float32)
        return (
            np.concatenate([x[0] for x in sorties]).astype(np.int32),
            np.concatenate([x[1] for x in sorties]).astype(np.int32),
            np.concatenate([x[2] for x in sorties]).astype(np.float32),
        )

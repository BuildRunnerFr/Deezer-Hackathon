"""Source « paires ordonnées » : ce qui vient APRÈS un morceau dans les playlists d'entraînement.

Image : après ce morceau-ci, les gens mettent le plus souvent celui-là (la piste suivante de
l'album, le tube suivant de l'artiste). On regarde les derniers morceaux visibles et on propose
leurs successeurs habituels.

    S[i, j] = Σ_{occurrences de i} Σ_{d = 1..fenetre, j à d rangs après i} d^-delta  /  n_j^b
    score(j) = Σ_{k-ième dernier morceau visible i} decroissance^k · n_i^-a · S[i, j]

Seulement pour les scénarios où les morceaux visibles sont le début de la playlist. Calcul par
lots de morceaux, sans jamais former toutes les paires du corpus.
"""

from dataclasses import asdict, dataclass

import numpy as np
from scipy import sparse

from banc.modeles import creux


@dataclass(frozen=True)
class Reglages:
    fenetre: int = 10
    delta: float = 1.0
    a: float = 0.5
    b: float = 0.3
    k_voisins: int = 300
    derniers: int = 3
    decroissance: float = 0.5

    def en_dict(self) -> dict:
        return asdict(self)


class Suites:
    """Index des positions de chaque morceau dans les playlists de la vue."""

    def __init__(self, indptr, indices, n_morceaux: int):
        self.n_morceaux = n_morceaux
        self.indptr = np.asarray(indptr, dtype=np.int64)
        self.indices = np.asarray(indices)
        self.ordre = np.argsort(self.indices, kind="stable").astype(np.int32)
        compte = np.bincount(self.indices, minlength=n_morceaux)
        self.debuts = np.concatenate([[0], np.cumsum(compte)])
        self.pop = np.maximum(compte, 1).astype(np.float64)

    def noyau(self, morceaux, r: Reglages, budget: float = 2e7) -> sparse.csr_matrix:
        """Lignes de S (sans n_i^-a) pour les morceaux demandés, `k_voisins` au plus par ligne.

        `budget` : paires formées par lot (occurrences × fenêtre), environ 30 octets chacune
        au plus fort du calcul : 2e7 paires tiennent sous 1 Go.
        """
        morceaux = np.asarray(morceaux, dtype=np.int64)
        compte = self.debuts[morceaux + 1] - self.debuts[morceaux]
        cumul = np.cumsum(compte)
        cible = (self.pop**-r.b).astype(np.float32) if r.b else None
        blocs, debut = [], 0
        while debut < len(morceaux):
            deja = cumul[debut - 1] if debut else 0
            limite = deja + budget / max(r.fenetre, 1)
            fin = max(debut + 1, int(np.searchsorted(cumul, limite, side="right")))
            fin = min(fin, len(morceaux))
            nombres = compte[debut:fin]
            total = int(nombres.sum())
            ligne = np.repeat(np.arange(fin - debut, dtype=np.int32), nombres)
            avant = np.cumsum(nombres) - nombres
            rang = np.arange(total) - np.repeat(avant, nombres)
            position = self.ordre[np.repeat(self.debuts[morceaux[debut:fin]], nombres) + rang]
            position = position.astype(np.int64)
            fin_playlist = self.indptr[np.searchsorted(self.indptr, position, side="right")]
            lignes, colonnes, valeurs = [], [], []
            for d in range(1, r.fenetre + 1):
                valide = position + d < fin_playlist
                lignes.append(ligne[valide])
                colonnes.append(self.indices[position[valide] + d])
                valeurs.append(np.full(int(valide.sum()), d**-r.delta, dtype=np.float32))
            s = sparse.csr_matrix(
                (np.concatenate(valeurs), (np.concatenate(lignes), np.concatenate(colonnes))),
                shape=(fin - debut, self.n_morceaux),
            )
            s.sum_duplicates()
            if cible is not None:
                s.data *= cible[s.indices]
            blocs.append(creux.garder_top(s, r.k_voisins))
            debut = fin
        if not blocs:
            return sparse.csr_matrix((0, self.n_morceaux), dtype=np.float32)
        return sparse.vstack(blocs, format="csr")

    def candidats(
        self,
        visibles_indptr,
        visibles_indices,
        reglages: Reglages | None = None,
        ordonnee=None,
        n_candidats: int = 300,
        noyau=None,
        lot: int = 2000,
    ):
        """Candidats de chaque playlist : (playlist_idx, track_idx, score), triés."""
        r = reglages or Reglages()
        indptr = np.asarray(visibles_indptr, dtype=np.int64)
        n = len(indptr) - 1
        tailles = np.diff(indptr)
        permis = np.ones(n, dtype=bool) if ordonnee is None else np.asarray(ordonnee, dtype=bool)
        # Les `derniers` derniers morceaux visibles de chaque playlist ordonnée.
        pris = np.where(permis, np.minimum(tailles, r.derniers), 0)
        playlist = np.repeat(np.arange(n), pris)
        recul = np.arange(pris.sum()) - np.repeat(np.cumsum(pris) - pris, pris)  # 0 = le dernier
        morceaux = np.asarray(visibles_indices)[indptr[playlist + 1] - 1 - recul]
        if noyau is None:
            utiles = np.unique(morceaux)
            s = self.noyau(utiles, r)
        else:
            utiles, s = noyau
        poids = r.decroissance**recul * self.pop[morceaux] ** -r.a
        q = sparse.csr_matrix(
            (poids.astype(np.float32), (playlist, np.searchsorted(utiles, morceaux))),
            shape=(n, len(utiles)),
        )
        marge = int(tailles.max()) if n else 0
        sorties = []
        for debut in range(0, n, lot):
            votes = (q[debut : debut + lot] @ s).tocsr()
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

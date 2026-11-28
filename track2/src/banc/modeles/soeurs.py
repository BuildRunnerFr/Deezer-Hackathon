"""Source « playlists sœurs » : l'empreinte d'auteur.

Image : une personne qui a plusieurs playlists y remet ses morceaux, y compris des morceaux que
presque personne d'autre n'écoute. Quand un de nos morceaux visibles n'est que dans 2 à 5
playlists, celles qui le partagent sont probablement du même auteur ou d'un proche : leurs
autres morceaux sont de bons candidats, beaucoup plus que ne le dit un simple cosinus.

    poids(sœur) = Σ_{morceaux visibles rares partagés t} 1 / (pop_t − 1)^exposant
    score(m)    = Σ_{sœurs contenant m} poids(sœur) / longueur(sœur)^exp_longueur

`pop_t` = nombre de playlists de la vue qui contiennent t (la playlist elle-même comprise
quand elle est dans la vue). Seuls les morceaux visibles avec `pop_min` ≤ pop ≤ `pop_max`
désignent des sœurs ; `min_partages` = nombre de morceaux rares à partager au moins.
L'index inverse (morceau -> playlists) n'est construit que pour les morceaux rares : il est
petit (les occurrences de morceaux rares sont une faible part du total).
"""

from dataclasses import asdict, dataclass

import numpy as np
from scipy import sparse

from banc.modeles import creux


@dataclass(frozen=True)
class Reglages:
    pop_min: int = 2
    pop_max: int = 5
    min_partages: int = 1
    exposant: float = 1.0
    exp_longueur: float = 0.0

    def en_dict(self) -> dict:
        return asdict(self)


class Soeurs:
    """`indptr`, `indices` : ce que la source a le droit de voir (`banc.candidats.vue`)."""

    def __init__(self, indptr, indices, n_morceaux: int, pop_max_index: int = 20):
        self.n_morceaux = n_morceaux
        self.indptr = np.asarray(indptr, dtype=np.int64)
        self.indices = np.asarray(indices)
        self.pop = np.bincount(self.indices, minlength=n_morceaux)
        self.pop_max_index = pop_max_index
        rares = np.flatnonzero((self.pop >= 2) & (self.pop <= pop_max_index))
        est_rare = np.zeros(n_morceaux, dtype=bool)
        est_rare[rares] = True
        positions = np.flatnonzero(est_rare[self.indices])
        lignes = np.searchsorted(self.indptr, positions, side="right") - 1
        pistes = self.indices[positions]
        ordre = np.argsort(pistes, kind="stable")
        self.pistes_index = pistes[ordre].astype(np.int32)
        self.lignes_index = lignes[ordre].astype(np.int32)

    def soeurs(
        self, visibles_indptr, visibles_indices, r: Reglages, lignes=None, debut=0, fin=None
    ):
        """Couples (requête, sœur) des requêtes `debut` à `fin` : (requêtes, sœurs, poids,
        nombre de morceaux rares partagés)."""
        if r.pop_max > self.pop_max_index:
            raise ValueError(f"pop_max {r.pop_max} > index construit jusqu'à {self.pop_max_index}")
        q_indptr = np.asarray(visibles_indptr, dtype=np.int64)
        fin = len(q_indptr) - 1 if fin is None else fin
        a, b = q_indptr[debut], q_indptr[fin]
        pistes = np.asarray(visibles_indices[a:b])
        requetes = np.repeat(np.arange(debut, fin), np.diff(q_indptr[debut : fin + 1]))
        pop = self.pop[pistes]
        garde = (pop >= r.pop_min) & (pop <= r.pop_max)
        pistes, requetes, pop = pistes[garde], requetes[garde], pop[garde]
        gauche = np.searchsorted(self.pistes_index, pistes, side="left")
        droite = np.searchsorted(self.pistes_index, pistes, side="right")
        nombre = droite - gauche
        rang = np.arange(nombre.sum()) - np.repeat(np.cumsum(nombre) - nombre, nombre)
        soeur = self.lignes_index[np.repeat(gauche, nombre) + rang].astype(np.int64)
        q = np.repeat(requetes, nombre)
        poids = np.repeat((pop - 1.0) ** -r.exposant, nombre)
        if lignes is not None:
            soi = np.asarray(lignes)[q]
            garde = soeur != soi
            q, soeur, poids = q[garde], soeur[garde], poids[garde]
        # Agrégation par couple (requête, sœur).
        cles = q * np.int64(len(self.indptr)) + soeur
        uniques, inverse, partages = np.unique(cles, return_inverse=True, return_counts=True)
        poids = np.bincount(inverse, weights=poids)
        q, soeur = uniques // len(self.indptr), uniques % len(self.indptr)
        garde = partages >= r.min_partages
        return q[garde], soeur[garde], poids[garde], partages[garde]

    def par_lots(
        self,
        visibles_indptr,
        visibles_indices,
        reglages: Reglages | None = None,
        lignes=None,
        n_candidats: int = 300,
        lot: int = 2000,
    ):
        """Triplets (playlist_idx, track_idx, score) lot par lot, triés, sans morceau visible."""
        r = reglages or Reglages()
        n = len(visibles_indptr) - 1
        marge = int(np.diff(np.asarray(visibles_indptr)).max()) if n else 0
        for debut in range(0, n, lot):
            fin = min(n, debut + lot)
            q, soeur, poids, _ = self.soeurs(
                visibles_indptr, visibles_indices, r, lignes, debut, fin
            )
            if len(q) == 0:
                continue
            longueur = self.indptr[soeur + 1] - self.indptr[soeur]
            if r.exp_longueur:
                poids = poids / np.maximum(longueur, 1) ** r.exp_longueur
            rang = np.arange(longueur.sum()) - np.repeat(np.cumsum(longueur) - longueur, longueur)
            pistes = self.indices[np.repeat(self.indptr[soeur], longueur) + rang]
            votes = sparse.csr_matrix(
                (
                    np.repeat(poids, longueur).astype(np.float32),
                    (np.repeat(q - debut, longueur), pistes),
                ),
                shape=(fin - debut, self.n_morceaux),
            )
            votes.sum_duplicates()
            votes = creux.garder_top(votes, n_candidats + marge)
            votes = creux.retirer_cases(votes, visibles_indptr, visibles_indices, debut)
            votes = creux.garder_top(votes, n_candidats)
            p, t, s = creux.triplets_tries(votes)
            yield (p + debut).astype(np.int32), t.astype(np.int32), s.astype(np.float32)

    def candidats(
        self, visibles_indptr, visibles_indices, reglages=None, lignes=None, n_candidats=300
    ):
        sorties = list(
            self.par_lots(visibles_indptr, visibles_indices, reglages, lignes, n_candidats)
        )
        if not sorties:
            vide = np.zeros(0, dtype=np.int32)
            return vide, vide, np.zeros(0, dtype=np.float32)
        return tuple(np.concatenate([x[i] for x in sorties]) for i in range(3))

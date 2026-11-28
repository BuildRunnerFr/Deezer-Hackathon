"""Source « cooccurrence pleine » (rapport W2) : `cooc` sans élagage des voisins.

Image : `cooc` ne garde que les 500 meilleurs voisins de chaque morceau visible ; cela écarte
76 % des tubes cachés, qui ne sont souvent que le 2 000e voisin de chaque visible mais
reviennent auprès de plusieurs. Ici, chaque visible vote pour TOUS les morceaux courants
(présents dans `seuil` playlists ou plus) qu'il côtoie, et on additionne :

    score(j) = Σ_{i visible} poids_i · n_i^-a · Σ_{p ∋ i, j} len_p^-gamma   ×   n_j^-b

`poids_i` = 1 pour un vrai visible ; pour « titre seul » (aucun visible), les 10 premiers
morceaux de la source `titre` jouent les visibles (poids 1) ; pour « titre + 1 », ils
s'ajoutent au visible avec le poids 0,5. Réglages de W2 : seuil 50, gamma 0,5, a 0,5, b 0,4.

Mémoire : la matrice playlists × morceaux courants, la transposée de la vue, et un tableau
dense lot × morceaux courants (200 × ~2e5 flottants = 0,2 Go).
"""

from dataclasses import asdict, dataclass

import numpy as np
from scipy import sparse

from banc.modeles import creux


@dataclass(frozen=True)
class Reglages:
    seuil: int = 50
    gamma: float = 0.5
    a: float = 0.5
    b: float = 0.4
    poids_pseudo: float = 0.5  # pseudo-visibles ajoutés à de vrais visibles
    n_pseudo: int = 10

    def en_dict(self) -> dict:
        return asdict(self)


class CoocPleine:
    def __init__(self, indptr, indices, n_morceaux: int, reglages: Reglages | None = None):
        self.r = r = reglages or Reglages()
        self.n_morceaux = n_morceaux
        x = creux.matrice(indptr, indices, n_morceaux)
        self.comptes = np.bincount(x.indices, minlength=n_morceaux)
        self.pool = np.flatnonzero(self.comptes >= r.seuil)
        self.pos_pool = np.full(n_morceaux, -1, dtype=np.int64)
        self.pos_pool[self.pool] = np.arange(len(self.pool))
        self.xt = creux.transposee(x)  # morceau -> playlists
        longueur = np.maximum(np.diff(x.indptr), 1).astype(np.float32)
        self.poids_playlist = longueur ** np.float32(-r.gamma)
        x_pool = x[:, self.pool]  # playlists × morceaux courants
        self.x_pool = x_pool.tocsr()
        del x
        self.penalite = self.comptes[self.pool].astype(np.float32) ** np.float32(-r.b)

    def _visibles(self, indptr, indices, i, pseudo):
        """(morceaux, poids) qui votent pour la playlist i."""
        vrais = np.asarray(indices[indptr[i] : indptr[i + 1]], dtype=np.int64)
        extra = pseudo.get(int(i)) if pseudo else None
        if extra is None or len(extra) == 0:
            return vrais, np.ones(len(vrais), dtype=np.float32)
        extra = np.setdiff1d(np.asarray(extra, dtype=np.int64), vrais)[: self.r.n_pseudo]
        poids_extra = 1.0 if len(vrais) == 0 else self.r.poids_pseudo
        return (
            np.concatenate([vrais, extra]),
            np.concatenate([np.ones(len(vrais)), np.full(len(extra), poids_extra)]).astype(
                np.float32
            ),
        )

    def par_lots(
        self,
        visibles_indptr,
        visibles_indices,
        pseudo: dict | None = None,
        n_candidats: int = 300,
        exclure=None,
        lot: int = 200,
        sous_lot: int = 250,
    ):
        """Triplets (playlist_idx, track_idx, score) lot par lot, triés, sans visible.

        `pseudo` : {playlist: morceaux de la source titre, dans l'ordre}. `exclure` : clés
        triées `playlist × (n_morceaux + 1) + morceau` à ne pas proposer (par exemple l'union
        des autres sources) ; None = rien d'exclu.
        """
        indptr = np.asarray(visibles_indptr, dtype=np.int64)
        n = len(indptr) - 1
        base = np.int64(self.n_morceaux + 1)
        n_pool = len(self.pool)
        for debut in range(0, n, lot):
            fin = min(n, debut + lot)
            votants = [
                self._visibles(indptr, visibles_indices, i, pseudo) for i in range(debut, fin)
            ]
            tous = np.concatenate([v for v, _ in votants] + [np.zeros(0, np.int64)])
            uniques = np.unique(tous[self.comptes[tous] > 0])
            D = np.zeros((fin - debut, n_pool), dtype=np.float32)
            lignes = np.concatenate(
                [np.full(len(v), k) for k, (v, _) in enumerate(votants)] + [np.zeros(0, int)]
            )
            poids = np.concatenate([w for _, w in votants] + [np.zeros(0, np.float32)])
            poids = poids * np.maximum(self.comptes[tous], 1).astype(np.float32) ** np.float32(
                -self.r.a
            )
            for s0 in range(0, len(uniques), sous_lot):
                us = uniques[s0 : s0 + sous_lot]
                a = self.xt[us]
                a.data = self.poids_playlist[a.indices]
                rw = (a @ self.x_pool).tocsr()  # visibles × morceaux courants
                soi = self.pos_pool[us]
                ok = soi >= 0
                if ok.any():
                    rw = rw.tocoo()
                    garde = ~(ok[rw.row] & (rw.col == soi[rw.row]))
                    rw = sparse.csr_matrix(
                        (rw.data[garde], (rw.row[garde], rw.col[garde])), shape=rw.shape
                    )
                dans = np.isin(tous, us)
                m = sparse.csr_matrix(
                    (poids[dans], (lignes[dans], np.searchsorted(us, tous[dans]))),
                    shape=(fin - debut, len(us)),
                )
                D += (m @ rw).toarray()
                del rw, a, m
            D *= self.penalite
            p_, t_, s_ = [], [], []
            for k in range(fin - debut):
                i = debut + k
                ligne = D[k]
                vis = self.pos_pool[np.asarray(visibles_indices[indptr[i] : indptr[i + 1]])]
                ligne[vis[vis >= 0]] = 0
                if exclure is not None:
                    a_, z_ = np.searchsorted(exclure, [i * base, (i + 1) * base])
                    ex = self.pos_pool[np.asarray(exclure[a_:z_]) - i * base]
                    ligne[ex[ex >= 0]] = 0
                nz = np.flatnonzero(ligne > 0)
                if len(nz) > n_candidats:
                    nz = nz[np.argpartition(-ligne[nz], n_candidats)[:n_candidats]]
                ordre = np.lexsort((self.pool[nz], -ligne[nz]))
                nz = nz[ordre]
                p_.append(np.full(len(nz), i, dtype=np.int32))
                t_.append(self.pool[nz].astype(np.int32))
                s_.append(ligne[nz].astype(np.float32))
            del D
            yield np.concatenate(p_), np.concatenate(t_), np.concatenate(s_)

    def candidats(
        self, visibles_indptr, visibles_indices, pseudo=None, n_candidats=300, exclure=None
    ):
        sorties = list(
            self.par_lots(visibles_indptr, visibles_indices, pseudo, n_candidats, exclure)
        )
        if not sorties:
            vide = np.zeros(0, dtype=np.int32)
            return vide, vide, np.zeros(0, dtype=np.float32)
        return tuple(np.concatenate([x[i] for x in sorties]) for i in range(3))


def pseudo_titre(decoupe_candidats, scenario, n: int = 10, scenarios=("titre_seul", "titre_1")):
    """{playlist: 10 premiers morceaux de la source `titre`} pour les scénarios donnés."""
    import polars as pl

    choix = np.flatnonzero(np.isin(scenario, scenarios))
    t = (
        pl.scan_parquet(decoupe_candidats)
        .filter(pl.col("playlist_idx").is_in(choix.tolist()) & (pl.col("rang") <= n))
        .collect()
        .sort(["playlist_idx", "rang"])
    )
    p = t["playlist_idx"].to_numpy()
    k = t["track_idx"].to_numpy().astype(np.int64)
    bornes = np.searchsorted(p, np.unique(p), side="left")
    fins = np.append(bornes[1:], len(p))
    return {int(p[a]): k[a:z] for a, z in zip(bornes, fins, strict=True)}

"""Source « morceaux souvent réunis » : noyau item-item à trois exposants (rapport D, §1.2).

Image : deux morceaux se ressemblent quand beaucoup de playlists les contiennent tous les deux.

    S[i, j] = (Σ_{playlists p contenant i et j} longueur_p^-gamma) / (n_i^a · n_j^b)
    score(j) = Σ_{i visible} poids_i · S[i, j]^puissance

`n_i` = nombre de playlists du morceau i. gamma = 0 et a = b = 0,5 : cosinus ; a = alpha et
b = 1 − alpha : cosinus asymétrique ; gamma = a et b libre : marche aléatoire RP3beta. gamma > 0
fait qu'une longue playlist prouve moins qu'une courte ; b règle la pénalité des tubes.
`poids_i` = poids de position (le dernier visible pèse 1 + lambda fois le premier), multiplié
par log(N / n_i) si `idf`.

On ne calcule JAMAIS toute la matrice morceaux × morceaux : seulement les lignes des morceaux
visibles, par lots, en ne gardant que les `k_voisins` meilleurs voisins de chaque ligne.
"""

from dataclasses import asdict, dataclass

import numpy as np
from scipy import sparse

from banc.donnees import Playlist
from banc.modeles import creux
from banc.modeles.voisins_playlists import poids_position


@dataclass(frozen=True)
class Reglages:
    gamma: float = 0.0
    a: float = 0.5
    b: float = 0.5
    k_voisins: int | None = 500  # None = tous les voisins (petites données seulement)
    puissance: float = 1.0
    lambda_position: float = 0.0
    idf: bool = False

    def en_dict(self) -> dict:
        return asdict(self)


class Cooccurrence:
    """Prépare la matrice playlists × morceaux et sa transposée, une fois."""

    def __init__(self, indptr, indices, n_morceaux: int, xt=None):
        self.n_morceaux = n_morceaux
        self.x = creux.matrice(indptr, indices, n_morceaux)
        self.xt = creux.transposee(self.x) if xt is None else xt
        self.pop = np.maximum(np.bincount(self.x.indices, minlength=n_morceaux), 1).astype(
            np.float64
        )
        self.longueur = np.maximum(np.diff(self.x.indptr), 1).astype(np.float64)

    def noyau(self, morceaux, r: Reglages, budget: float = 3e7, dire=None) -> sparse.csr_matrix:
        """Lignes de S pour les morceaux demandés, sans le facteur n_i^-a (appliqué à la
        requête) : `(len(morceaux), n_morceaux)`, `k_voisins` voisins au plus par ligne.

        `budget` : nombre de produits élémentaires par lot (borne la mémoire, ~12 octets chacun).
        """
        morceaux = np.asarray(morceaux)
        poids_playlist = (self.longueur**-r.gamma).astype(np.float32) if r.gamma else None
        cible = (self.pop**-r.b).astype(np.float32) if r.b else None
        # Coût de la ligne i : somme des longueurs des playlists qui contiennent i.
        cout = np.asarray(self.xt[morceaux] @ self.longueur.astype(np.float32), dtype=np.float64)
        cumul = np.cumsum(cout)
        blocs = []
        debut = 0
        while debut < len(morceaux):
            deja = cumul[debut - 1] if debut else 0.0
            fin = max(debut + 1, int(np.searchsorted(cumul, deja + budget, side="right")))
            fin = min(fin, len(morceaux))
            a = self.xt[morceaux[debut:fin]]
            if poids_playlist is not None:
                a.data *= poids_playlist[a.indices]
            s = (a @ self.x).tocsr()
            if cible is not None:
                s.data *= cible[s.indices]
            s.data[s.indices == morceaux[debut:fin][creux.lignes_de(s)]] = 0  # pas soi-même
            if r.k_voisins is not None:
                s = creux.garder_top(s, r.k_voisins)
            blocs.append(creux.sans_zeros(s))
            debut = fin
            if dire:
                dire(f"noyau : {fin}/{len(morceaux)} lignes")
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
        lot: int = 1000,
        dire=None,
    ):
        """Candidats de chaque playlist : (playlist_idx, track_idx, score), triés.

        `noyau` : `(morceaux triés, matrice)` déjà calculés par `self.noyau` avec les mêmes
        gamma, b et k_voisins (pour essayer plusieurs a, puissance, lambda sans recalcul).
        """
        r = reglages or Reglages()
        indptr = np.asarray(visibles_indptr, dtype=np.int64)
        n = len(indptr) - 1
        indices = np.asarray(visibles_indices[indptr[0] : indptr[-1]])
        if noyau is None:
            utiles = np.unique(indices)
            s = self.noyau(utiles, r, dire=dire)
        else:
            utiles, s = noyau
        if r.puissance != 1.0:
            s = s.copy()
            s.data **= np.float32(r.puissance)
        poids = self.pop[indices] ** -r.a * poids_position(indptr, r.lambda_position, ordonnee)
        if r.idf:
            poids = poids * np.log(self.x.shape[0] / self.pop[indices])
        rangs = np.searchsorted(utiles, indices)
        if len(indices):
            bornes = np.minimum(rangs, max(len(utiles) - 1, 0))
            if len(utiles) == 0 or (utiles[bornes] != indices).any():
                raise ValueError("Le noyau fourni ne couvre pas tous les morceaux visibles.")
        q = sparse.csr_matrix(
            (poids.astype(np.float32), rangs, indptr - indptr[0]), shape=(n, len(utiles))
        )
        marge = int(np.diff(indptr).max()) if n else 0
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


def entrainer(entrainement: list[Playlist], alpha: float = 0.5, min_playlists: int = 2, **autres):
    """Même interface que les autres modèles du banc (identifiants en chaînes, 50 propositions).

    Cosinus asymétrique : S[i, j] = C[i, j] / (n_i^alpha · n_j^(1 − alpha)). `min_playlists` :
    un titre vu dans moins de playlists est ignoré.
    """
    from banc.modeles.populaires import classer, completer, compter
    from banc.score import K

    classement = classer(compter(entrainement))
    ids, index, indptr, indices = creux.indexer(entrainement, min_playlists)
    modele = Cooccurrence(indptr, indices, len(ids))
    r = Reglages(**({"a": alpha, "b": 1 - alpha, "k_voisins": None} | autres))

    def recommander(visibles: list[Playlist]) -> dict[str, list[str]]:
        q_indptr, q_indices = creux.encoder(visibles, index)
        p, t, _ = modele.candidats(q_indptr, q_indices, r, n_candidats=K)
        bornes = np.searchsorted(p, np.arange(len(visibles) + 1))
        resultat = {}
        for i, playlist in enumerate(visibles):
            choisis = [ids[j] for j in t[bornes[i] : bornes[i + 1]]]
            resultat[playlist.playlist_id] = completer(choisis, classement, set(playlist.morceaux))
        return resultat

    return recommander

"""Source « playlists jumelles » : les playlists d'entraînement les plus proches votent.

Image : pour compléter une compilation, on cherche les compilations qui partagent ses morceaux
(un morceau rare en commun compte plus qu'un tube), puis on prend ce qu'elles contiennent
d'autre. Formules (rapports A et D) :

    ressemblance(q, n) = Σ_{i commun} w_i · c_i / (Σ_{i ∈ n} c_i² + lissage)^exp_longueur
    vote(t) = Σ_{n parmi les k plus proches} (ressemblance / ressemblance max)^puissance · 1[t ∈ n]
              puis division par pop_t^exp_cible

- pondération « rarete » (Definitive Turtles, 2018) : w_i = 1 / ((pop_i − 1)^rho + 1), c_i = 1 ;
- pondération « idf » (KAENEN, 2018) : w_i = c_i = log(N / pop_i).
`pop_i` = nombre de playlists qui contiennent le morceau i. Avec `poids_titre` > 0, les mots
du titre sont des colonnes de plus (`banc.modeles.mots_titre`) : un seul modèle sert alors les
playlists sans morceau visible. `lambda_position` : le dernier morceau visible pèse
(1 + lambda) fois le premier.

Rien n'est dense : deux produits creux par lot de playlists, puis on ne garde que les meilleurs.
"""

from dataclasses import asdict, dataclass

import numpy as np

from banc.donnees import Playlist
from banc.modeles import creux, mots_titre

PONDERATIONS = ("rarete", "idf")


@dataclass(frozen=True)
class Reglages:
    k: int = 2000  # nombre de playlists voisines qui votent
    ponderation: str = "rarete"
    rho: float = 0.38
    exp_longueur: float = 0.5  # 0,5 = cosinus
    lissage: float = 0.0
    puissance: float = 2.0
    exp_cible: float = 0.0
    lambda_position: float = 0.0
    poids_titre: float = 0.0  # 0 = mots du titre ignorés

    def en_dict(self) -> dict:
        return asdict(self)


def poids_position(indptr, lam: float, ordonnee=None) -> np.ndarray:
    """Poids de chaque morceau visible selon son rang : 1 pour le premier, 1 + lam pour le
    dernier. `ordonnee[i]` faux (morceaux tirés au hasard) : poids 1 partout."""
    indptr = np.asarray(indptr, dtype=np.int64)
    tailles = np.diff(indptr)
    if lam == 0 or len(tailles) == 0:
        return np.ones(indptr[-1] - indptr[0], dtype=np.float32)
    rang = np.arange(indptr[0], indptr[-1]) - np.repeat(indptr[:-1], tailles)
    relatif = rang / np.repeat(np.maximum(tailles - 1, 1), tailles)
    if ordonnee is not None:
        relatif = relatif * np.repeat(np.asarray(ordonnee, dtype=bool), tailles)
    return (1.0 + lam * relatif).astype(np.float32)


class Voisinage:
    """Prépare la matrice playlists × (morceaux + mots du titre) et sa transposée, une fois.

    `indptr`, `indices` : ce que la source a le droit de voir (`banc.candidats.vue`) ;
    `titres` : un titre par playlist (None = caché), ou None pour ne pas utiliser les titres.
    """

    def __init__(self, indptr, indices, n_morceaux: int, titres=None, min_mots: int = 5):
        self.n_morceaux = n_morceaux
        self.vocab: dict[str, int] = {}
        if titres is not None:
            self.vocab = mots_titre.vocabulaire(titres, min_mots)
        if self.vocab:
            mots_indptr, mots_indices = mots_titre.encoder(titres, self.vocab)
            indptr, indices = mots_titre.coller(
                indptr, indices, mots_indptr, mots_indices, n_morceaux
            )
        self.n_colonnes = n_morceaux + len(self.vocab)
        self.x = creux.matrice(indptr, indices, self.n_colonnes)
        self.xt = creux.transposee(self.x)
        self.pop = np.bincount(self.x.indices, minlength=self.n_colonnes).astype(np.float64)

    def _poids(self, r: Reglages):
        """(poids côté requête par colonne, 1 / norme par playlist, facteur par candidat)."""
        if r.ponderation not in PONDERATIONS:
            raise ValueError(f"Pondération inconnue : {r.ponderation!r} ({PONDERATIONS})")
        pop = np.maximum(self.pop, 1.0)
        if r.ponderation == "rarete":
            requete = 1.0 / ((pop - 1.0) ** r.rho + 1.0)
            carre = np.diff(self.x.indptr).astype(np.float64)
        else:
            idf = np.log(self.x.shape[0] / pop)
            requete = idf * idf
            carre = np.asarray(self.x @ (idf * idf).astype(np.float32), dtype=np.float64)
        norme = (carre + r.lissage) ** r.exp_longueur
        inverse = np.divide(1.0, norme, out=np.zeros_like(norme), where=norme > 0)
        cible = pop**-r.exp_cible if r.exp_cible else None
        return (
            requete.astype(np.float32),
            inverse.astype(np.float32),
            None if cible is None else cible.astype(np.float32),
        )

    def _requetes(self, indptr, indices, r: Reglages, requete, titres, ordonnee):
        """Matrice requêtes × colonnes, pondérée (rareté, position, titre)."""
        indptr = np.asarray(indptr, dtype=np.int64)
        indices = np.asarray(indices[indptr[0] : indptr[-1]])
        indptr = indptr - indptr[0]
        position = poids_position(indptr, r.lambda_position, ordonnee)
        if r.poids_titre > 0 and self.vocab and titres is not None:
            mots_indptr, mots_indices = mots_titre.encoder(titres, self.vocab)
            large_indptr, large = mots_titre.coller(
                indptr, indices, mots_indptr, mots_indices, self.n_morceaux
            )
            valeurs = requete[large]
            est_mot = large >= self.n_morceaux
            valeurs[~est_mot] *= position
            valeurs[est_mot] *= r.poids_titre
            return creux.matrice(large_indptr, large, self.n_colonnes, valeurs)
        return creux.matrice(indptr, indices, self.n_colonnes, requete[indices] * position)

    def candidats(
        self,
        visibles_indptr,
        visibles_indices,
        reglages: Reglages | None = None,
        lignes=None,
        titres=None,
        ordonnee=None,
        n_candidats: int = 300,
        lot: int | None = None,
        dire=None,
    ):
        """Candidats de chaque playlist : (playlist_idx, track_idx, score), triés.

        `lignes[i]` : ligne de la playlist `i` dans la matrice (elle ne vote pas pour
        elle-même), -1 si elle n'y est pas. `titres[i]` : son titre visible ou None.
        """
        r = reglages or Reglages()
        n = len(visibles_indptr) - 1
        soi = np.full(n, -1, dtype=np.int64) if lignes is None else np.asarray(lignes)
        requete, inverse, cible = self._poids(r)
        q = self._requetes(visibles_indptr, visibles_indices, r, requete, titres, ordonnee)
        lot = lot or max(50, min(300, 400_000 // max(r.k, 1)))
        marge = int(np.diff(visibles_indptr).max()) if n else 0
        sorties = []
        for debut in range(0, n, lot):
            fin = min(n, debut + lot)
            sim = (q[debut:fin] @ self.xt).tocsr()
            sim.data *= inverse[sim.indices]
            sim = creux.garder_top(sim, r.k + 1)
            sim.data[sim.indices == soi[debut:fin][creux.lignes_de(sim)]] = 0
            sim = creux.garder_top(creux.sans_zeros(sim), r.k)
            maxi = creux.max_par_ligne(sim)
            sim.data = (sim.data / maxi[creux.lignes_de(sim)]) ** np.float32(r.puissance)
            votes = (sim @ self.x).tocsr()
            if self.n_colonnes > self.n_morceaux:
                votes.data[votes.indices >= self.n_morceaux] = 0
            if cible is not None:
                votes.data *= cible[votes.indices]
            votes = creux.garder_top(votes, n_candidats + marge)
            votes = creux.retirer_cases(votes, visibles_indptr, visibles_indices, debut)
            votes = creux.garder_top(votes, n_candidats)
            p, t, s = creux.triplets_tries(votes)
            sorties.append((p + debut, t, s))
            if dire:
                dire(f"voisins : {fin}/{n} playlists")
        if not sorties:
            vide = np.zeros(0, dtype=np.int32)
            return vide, vide, np.zeros(0, dtype=np.float32)
        return (
            np.concatenate([x[0] for x in sorties]).astype(np.int32),
            np.concatenate([x[1] for x in sorties]).astype(np.int32),
            np.concatenate([x[2] for x in sorties]).astype(np.float32),
        )


def entrainer(entrainement: list[Playlist], **reglages):
    """Même interface que les autres modèles du banc (identifiants en chaînes, 50 propositions)."""
    from banc.modeles.populaires import completer
    from banc.score import K

    ids, index, indptr, indices = creux.indexer(entrainement)
    titres = [p.titre for p in entrainement]
    modele = Voisinage(indptr, indices, len(ids), titres, min_mots=2)
    r = Reglages(**({"k": 200, "poids_titre": 1.0} | reglages))

    def recommander(visibles: list[Playlist]) -> dict[str, list[str]]:
        q_indptr, q_indices = creux.encoder(visibles, index)
        p, t, _ = modele.candidats(
            q_indptr, q_indices, r, titres=[v.titre for v in visibles], n_candidats=K
        )
        bornes = np.searchsorted(p, np.arange(len(visibles) + 1))
        resultat = {}
        for i, playlist in enumerate(visibles):
            choisis = [ids[j] for j in t[bornes[i] : bornes[i + 1]]]
            resultat[playlist.playlist_id] = completer(choisis, ids, set(playlist.morceaux))
        return resultat

    return recommander

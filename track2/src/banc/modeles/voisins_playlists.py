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

    def _requetes(self, indptr, indices, r: Reglages, requete, titres, ordonnee, graines=None):
        """Matrice requêtes × colonnes, pondérée (rareté, position, titre, et `graines` : un
        poids par morceau visible, aligné sur `indices`, par exemple `decorr.poids`)."""
        indptr = np.asarray(indptr, dtype=np.int64)
        indices = np.asarray(indices[indptr[0] : indptr[-1]])
        if graines is not None:
            graines = np.asarray(graines, dtype=np.float32)[indptr[0] : indptr[-1]]
        indptr = indptr - indptr[0]
        position = poids_position(indptr, r.lambda_position, ordonnee)
        if graines is not None:
            position = position * graines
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

    def _voisines(self, q_lot, soi_lot, r: Reglages, inverse):
        """Les `k` playlists les plus proches de chaque requête du lot, leur poids de vote
        (ressemblance / maximum)^puissance en valeur : matrice requêtes × playlists."""
        sim = (q_lot @ self.xt).tocsr()
        sim.data *= inverse[sim.indices]
        sim = creux.garder_top(sim, r.k + 1)
        sim.data[sim.indices == soi_lot[creux.lignes_de(sim)]] = 0
        sim = creux.garder_top(creux.sans_zeros(sim), r.k)
        maxi = creux.max_par_ligne(sim)
        sim.data = (sim.data / maxi[creux.lignes_de(sim)]) ** np.float32(r.puissance)
        return sim

    def par_lots(
        self,
        visibles_indptr,
        visibles_indices,
        reglages: Reglages | None = None,
        lignes=None,
        titres=None,
        ordonnee=None,
        n_candidats: int = 300,
        lot: int | None = None,
        graines=None,
    ):
        """Comme `candidats`, mais rend les triplets lot par lot (générateur) : pour les listes
        longues (1 000 ou 3 000 candidats par playlist) qu'on ne veut pas toutes en mémoire.

        Chaque lot : (playlist_idx, track_idx, score) en int32 / int32 / float32, triés par
        playlist puis score décroissant, sans morceau visible ni doublon.
        """
        r = reglages or Reglages()
        n = len(visibles_indptr) - 1
        soi = np.full(n, -1, dtype=np.int64) if lignes is None else np.asarray(lignes)
        requete, inverse, cible = self._poids(r)
        q = self._requetes(visibles_indptr, visibles_indices, r, requete, titres, ordonnee, graines)
        lot = lot or max(50, min(300, 400_000 // max(r.k, 1)))
        marge = int(np.diff(visibles_indptr).max()) if n else 0
        for debut in range(0, n, lot):
            fin = min(n, debut + lot)
            sim = self._voisines(q[debut:fin], soi[debut:fin], r, inverse)
            votes = (sim @ self.x).tocsr()
            if self.n_colonnes > self.n_morceaux:
                votes.data[votes.indices >= self.n_morceaux] = 0
            if cible is not None:
                votes.data *= cible[votes.indices]
            votes = creux.garder_top(votes, n_candidats + marge)
            votes = creux.retirer_cases(votes, visibles_indptr, visibles_indices, debut)
            votes = creux.garder_top(votes, n_candidats)
            p, t, s = creux.triplets_tries(votes)
            yield (p + debut).astype(np.int32), t.astype(np.int32), s.astype(np.float32)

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
        graines=None,
    ):
        """Candidats de chaque playlist : (playlist_idx, track_idx, score), triés.

        `lignes[i]` : ligne de la playlist `i` dans la matrice (elle ne vote pas pour
        elle-même), -1 si elle n'y est pas. `titres[i]` : son titre visible ou None.
        `n_candidats` peut dépasser 300 (liste longue) ; au-delà de quelques millions de
        lignes, préférer `par_lots`.
        """
        n = len(visibles_indptr) - 1
        sorties = []
        for morceau in self.par_lots(
            visibles_indptr, visibles_indices, reglages, lignes, titres, ordonnee, n_candidats,
            lot, graines,
        ):  # fmt: skip
            sorties.append(morceau)
            if dire and len(morceau[0]):
                dire(f"voisins : {int(morceau[0][-1]) + 1}/{n} playlists")
        if not sorties:
            vide = np.zeros(0, dtype=np.int32)
            return vide, vide, np.zeros(0, dtype=np.float32)
        return tuple(np.concatenate([x[i] for x in sorties]) for i in range(3))

    def votes_groupes(
        self,
        visibles_indptr,
        visibles_indices,
        groupe,
        reglages: Reglages | None = None,
        lignes=None,
        titres=None,
        ordonnee=None,
        n_groupes: int = 300,
        lot: int | None = None,
    ):
        """Vote des playlists voisines pour des GROUPES de morceaux (artistes, albums) :

            vote(g) = Σ_{voisines n} poids(n) · nombre de morceaux du groupe g dans n

        `groupe[t]` : entier du groupe du morceau t (-1 = inconnu). Rend (playlist_idx, groupe,
        vote), triés par playlist puis vote décroissant, `n_groupes` au plus par playlist. Les
        groupes des morceaux visibles ne sont PAS retirés (on veut le rang de tout groupe).
        """
        from scipy import sparse

        r = reglages or Reglages()
        groupe = np.asarray(groupe)[: self.n_morceaux]
        connus = np.flatnonzero(groupe >= 0)
        n_g = int(groupe.max()) + 1
        appartenance = sparse.csr_matrix(
            (np.ones(len(connus), dtype=np.float32), (connus, groupe[connus])),
            shape=(self.n_colonnes, n_g),
        )
        par_playlist = (self.x @ appartenance).tocsr()  # playlists × groupes, en morceaux
        n = len(visibles_indptr) - 1
        soi = np.full(n, -1, dtype=np.int64) if lignes is None else np.asarray(lignes)
        requete, inverse, _ = self._poids(r)
        q = self._requetes(visibles_indptr, visibles_indices, r, requete, titres, ordonnee)
        lot = lot or max(50, min(300, 400_000 // max(r.k, 1)))
        sorties = []
        for debut in range(0, n, lot):
            fin = min(n, debut + lot)
            sim = self._voisines(q[debut:fin], soi[debut:fin], r, inverse)
            votes = creux.garder_top((sim @ par_playlist).tocsr(), n_groupes)
            p, g, v = creux.triplets_tries(votes)
            sorties.append(((p + debut).astype(np.int32), g.astype(np.int32), v.astype(np.float32)))
        if not sorties:
            vide = np.zeros(0, dtype=np.int32)
            return vide, vide, np.zeros(0, dtype=np.float32)
        return tuple(np.concatenate([x[i] for x in sorties]) for i in range(3))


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

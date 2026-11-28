"""Source de candidats « titre » : les morceaux typiques de la famille du titre.

Une seule formule fait la cascade. Pour un titre de famille f (n playlists) :

    score(m) = [ compte(m, f) + kappa × attendu(m) ] / (n + kappa) × rareté(m)^alpha

- `compte(m, f)` : nombre de playlists de la famille qui contiennent le morceau ;
- `attendu(m)` : ce qu'on proposerait sans la famille, un mélange des étiquettes VOISINES par
  l'écriture (bouts de mots et mots en commun, pondérés par leur rareté) et de la popularité
  générale (part `part_voisines` pour les voisines) ;
- grande famille : le comptage décide. Petite famille : les voisines complètent. Titre inconnu
  (n = 0) : voisines seules. Ni famille ni voisine : popularité.

    modele = construire(vue)                       # vue complète, ou vue de validation
    morceaux, scores, etage = modele.candidats(titres, visibles_indptr, visibles_indices)

`etage[i]` dit d'où viennent les candidats de la playlist i : 3 = famille (au moins
`SEUIL_FAMILLE` playlists), 2 = petite famille + voisines, 1 = voisines seules, 0 = popularité.
"""

from collections import Counter
from dataclasses import dataclass, field

import numpy as np
from scipy import sparse

from banc.titres import familles, normaliser

K_CANDIDATS = 300
SEUIL_FAMILLE = 20


def traits(canon: str) -> Counter:
    """Bouts de 3 et 4 lettres (bords de mots marqués) et mots entiers d'une étiquette."""
    sortie: Counter = Counter()
    for mot in canon.split(" "):
        if not mot:
            continue
        sortie["m:" + mot] += 1
        borne = f"^{mot}$"
        for taille in (3, 4):
            for i in range(len(borne) - taille + 1):
                sortie[borne[i : i + taille]] += 1
    return sortie


@dataclass
class IndexVoisines:
    """Recherche des étiquettes à l'écriture voisine (cosinus TF-IDF sur les traits)."""

    matrice: sparse.csr_matrix  # étiquettes × traits, lignes de norme 1
    colonnes: dict[str, int]
    idf: np.ndarray

    @classmethod
    def construire(cls, noms: list[str], poids_mots: float = 2.0) -> "IndexVoisines":
        colonnes: dict[str, int] = {}
        lignes, cols, valeurs = [], [], []
        for e, nom in enumerate(noms):
            for trait, nombre in traits(nom).items():
                lignes.append(e)
                cols.append(colonnes.setdefault(trait, len(colonnes)))
                valeurs.append(nombre * (poids_mots if trait.startswith("m:") else 1.0))
        forme = (len(noms), max(1, len(colonnes)))
        brute = sparse.csr_matrix(
            (np.array(valeurs, dtype=np.float32), (lignes, cols)), shape=forme
        )
        presence = np.asarray((brute > 0).sum(axis=0)).ravel()
        idf = (np.log((1 + len(noms)) / (1 + presence)) + 1).astype(np.float32)
        return cls(_normer(brute @ sparse.diags(idf)), colonnes, idf)

    def vecteurs(self, noms: list[str], poids_mots: float = 2.0) -> sparse.csr_matrix:
        lignes, cols, valeurs = [], [], []
        for i, nom in enumerate(noms):
            for trait, nombre in traits(nom).items():
                colonne = self.colonnes.get(trait)
                if colonne is not None:
                    lignes.append(i)
                    cols.append(colonne)
                    poids = poids_mots if trait.startswith("m:") else 1.0
                    valeurs.append(nombre * poids * self.idf[colonne])
        forme = (len(noms), self.matrice.shape[1])
        return _normer(sparse.csr_matrix((np.array(valeurs, dtype=np.float32), (lignes, cols)),
                                         shape=forme))  # fmt: skip

    def chercher(self, noms: list[str], k: int = 30, seuil: float = 0.35, lot: int = 400):
        """Pour chaque nom : (étiquettes voisines, ressemblances), les k meilleures au-dessus
        du seuil, l'étiquette identique exclue par l'appelant."""
        resultats = []
        requetes = self.vecteurs(noms)
        transposee = self.matrice.T.tocsr()
        for debut in range(0, len(noms), lot):
            produit = (requetes[debut : debut + lot] @ transposee).tocsr()
            for i in range(produit.shape[0]):
                d, f = produit.indptr[i], produit.indptr[i + 1]
                etiquettes, valeurs = produit.indices[d:f], produit.data[d:f]
                garde = valeurs >= seuil
                etiquettes, valeurs = etiquettes[garde], valeurs[garde]
                if len(valeurs) > k:
                    choix = np.argpartition(valeurs, len(valeurs) - k)[len(valeurs) - k :]
                    etiquettes, valeurs = etiquettes[choix], valeurs[choix]
                resultats.append((etiquettes, valeurs))
        return resultats


def _normer(matrice: sparse.csr_matrix) -> sparse.csr_matrix:
    normes = np.sqrt(np.asarray(matrice.multiply(matrice).sum(axis=1)).ravel())
    normes[normes == 0] = 1
    return (sparse.diags(1 / normes) @ matrice).tocsr()


@dataclass
class ModeleTitre:
    """Tout ce qu'il faut pour proposer des morceaux à partir d'un titre (voir le module)."""

    grille: familles.Grille
    frequence: np.ndarray  # nombre de playlists (de la vue) par morceau
    n_playlists: int
    index_voisines: IndexVoisines
    kappa: float = 8.0
    alpha: float = 0.0
    part_voisines: float = 0.7
    exposant_voisines: float = 2.0
    k_voisines: int = 30
    seuil_voisines: float = 0.35
    sans_signal: frozenset = frozenset()  # familles (entiers) à envoyer droit à la popularité
    # Marché (facultatif, voir `ajouter_marche`) : quand la playlist a des morceaux visibles,
    # on compte dans les seules playlists de la famille qui sont du même marché.
    parts_morceaux: np.ndarray = field(default=None, repr=False)
    comptes_marche: sparse.csr_matrix = field(default=None, repr=False)
    nb_marche: np.ndarray = field(default=None, repr=False)
    kappa_marche: float = 5.0
    seuil_marche: int = 5
    confiance_marche: float = 0.5
    # Étiquettes plus larges données de l'extérieur (pilote d'agents) :
    # {étiquette: [(étiquette plus large, poids en « playlists fictives »)]}. La famille large
    # complète la petite comme si elle lui prêtait ce nombre de playlists moyennes.
    parents: dict = field(default_factory=dict, repr=False)
    _populaires: np.ndarray = field(default=None, repr=False)

    def __post_init__(self):
        if self._populaires is None:
            self._populaires = np.argsort(-self.frequence, kind="stable")[:2000].astype(np.int32)

    # ------------------------------------------------------------------ une requête
    def _attendu_voisines(self, voisines, exclue: int):
        """Mélange des fréquences des étiquettes voisines (colonnes, valeurs), somme des poids."""
        etiquettes, ressemblances = voisines
        garde = (etiquettes != exclue) & (self.grille.nb[etiquettes] > 0)
        etiquettes, ressemblances = etiquettes[garde], ressemblances[garde]
        if len(etiquettes) == 0:
            return None
        poids = ressemblances**self.exposant_voisines
        poids = poids / poids.sum()
        coefficients = (poids / self.grille.nb[etiquettes]).astype(np.float32)
        comptes = self.grille.comptes
        debuts, fins = comptes.indptr[etiquettes], comptes.indptr[etiquettes + 1]
        colonnes = np.concatenate([comptes.indices[d:f] for d, f in zip(debuts, fins, strict=True)])
        valeurs = np.concatenate(
            [comptes.data[d:f] * c for d, f, c in zip(debuts, fins, coefficients, strict=True)]
        )
        morceaux, inverse = np.unique(colonnes, return_inverse=True)
        return morceaux, np.bincount(inverse, weights=valeurs, minlength=len(morceaux))

    def _comptes_famille(self, f: int, n: int, marche: int, contexte=None):
        """(morceaux triés, comptes, nombre de playlists) de la famille f, marché compris.

        `contexte` : ignoré ici ; une sous-classe s'en sert pour pondérer les playlists
        (`banc.titres.fautes_albums`).
        """
        g = self.grille
        d, fin = g.comptes_familles.indptr[f], g.comptes_familles.indptr[f + 1]
        morceaux, comptes = g.comptes_familles.indices[d:fin], g.comptes_familles.data[d:fin]
        if marche >= 0 and self.comptes_marche is not None:
            ligne = f * self.nb_marche.shape[1] + marche
            n_marche = int(self.nb_marche[f, marche])
            if self.seuil_marche <= n_marche < n:
                d, fin = self.comptes_marche.indptr[ligne], self.comptes_marche.indptr[ligne + 1]
                comptes = comptes * (self.kappa_marche / n)
                comptes[np.searchsorted(morceaux, self.comptes_marche.indices[d:fin])] += (
                    self.comptes_marche.data[d:fin]
                )
                n = n_marche + self.kappa_marche
        return morceaux, comptes, n

    def scores_titre(self, canon: str, voisines=None, marche: int = -1, contexte=None):
        """(morceaux, scores, étage) pour une étiquette canonique, sans limite de nombre.

        `marche` (indice dans `marche.MARCHES`, -1 = inconnu) : si la famille a assez de
        playlists de ce marché, leurs comptages passent devant, la famille entière servant
        de complément (poids `kappa_marche`). `contexte` : voir `_comptes_famille`.
        """
        g = self.grille
        e = g.index.get(canon, -1)
        f = -1 if e < 0 else int(g.famille[e])
        n = 0 if f < 0 else int(g.nb_familles[f])
        if f in self.sans_signal:
            f, n, voisines = -1, 0, None
        morceaux = np.empty(0, dtype=np.int32)
        comptes = np.empty(0, dtype=np.float32)
        if n > 0:
            morceaux, comptes, n = self._comptes_famille(f, n, marche, contexte)
        for nom_parent, pret in self.parents.get(canon, ()):
            parent = g.index.get(nom_parent, -1)
            parent = -1 if parent < 0 else int(g.famille[parent])
            if parent < 0 or parent == f or g.nb_familles[parent] <= 0:
                continue
            d, fin = g.comptes_familles.indptr[parent], g.comptes_familles.indptr[parent + 1]
            morceaux_p = g.comptes_familles.indices[d:fin]
            reunion = np.union1d(morceaux, morceaux_p)
            somme = np.zeros(len(reunion), dtype=np.float32)
            somme[np.searchsorted(reunion, morceaux)] = comptes
            somme[np.searchsorted(reunion, morceaux_p)] += g.comptes_familles.data[d:fin] * (
                pret / g.nb_familles[parent]
            )
            morceaux, comptes, n = reunion, somme, n + pret
        attendu_v = None
        if voisines is not None and n < 10 * SEUIL_FAMILLE:
            attendu_v = self._attendu_voisines(voisines, e)
        etage = 3 if n >= SEUIL_FAMILLE else 2 if n > 0 else 1 if attendu_v is not None else 0
        part_v = self.part_voisines if attendu_v is not None else 0.0
        # Réunion des morceaux : famille, voisines, populaires.
        listes = [morceaux, self._populaires]
        if attendu_v is not None:
            listes.append(attendu_v[0])
        tous = np.unique(np.concatenate(listes))
        score = np.zeros(len(tous), dtype=np.float64)
        if n > 0:
            score[np.searchsorted(tous, morceaux)] += comptes
        attendu = (1 - part_v) * self.frequence[tous] / self.n_playlists
        if attendu_v is not None:
            attendu[np.searchsorted(tous, attendu_v[0])] += part_v * attendu_v[1]
        score = (score + self.kappa * attendu) / (n + self.kappa)
        if self.alpha:
            score = score * (self.n_playlists / (self.frequence[tous] + 10.0)) ** self.alpha
        return tous, score, etage

    # ------------------------------------------------------------------ un lot
    def candidats(
        self, titres, visibles_indptr=None, visibles_indices=None, k: int = K_CANDIDATS,
        groupes=None, contextes=None,
    ):  # fmt: skip
        """Candidats de chaque playlist : `(morceaux, scores, etage)`.

        `morceaux` et `scores` : tableaux `(n, k)`, du meilleur au moins bon ; -1 et 0 quand le
        titre est absent. Les morceaux visibles de la playlist ne sont jamais proposés.
        `groupes` (facultatif) : sous-groupe imposé à chaque playlist (-1 = aucun), à la place
        du marché déduit des morceaux visibles ; sert aux essais d'autres découpages.
        `contextes` (facultatif) : une valeur par playlist passée à `scores_titre` (par exemple
        le nombre d'albums estimé) ; None pour toutes par défaut.
        """
        n = len(titres)
        morceaux = np.full((n, k), -1, dtype=np.int32)
        scores = np.zeros((n, k), dtype=np.float32)
        etages = np.full(n, -1, dtype=np.int8)
        canons = [normaliser.canonique(t) if t else "" for t in titres]
        distincts = sorted({c for c in canons if c})
        g = self.grille
        a_chercher = [
            c for c in distincts
            if c not in g.index or g.nb_familles[g.famille[g.index[c]]] < 10 * SEUIL_FAMILLE
        ]  # fmt: skip
        trouvees = dict(zip(a_chercher, self.index_voisines.chercher(
            a_chercher, self.k_voisines, self.seuil_voisines), strict=True))  # fmt: skip
        memoire: dict[tuple, tuple] = {}
        for i, canon in enumerate(canons):
            if not canon:
                continue
            vus = np.empty(0, dtype=np.int32)
            if visibles_indptr is not None:
                vus = visibles_indices[visibles_indptr[i] : visibles_indptr[i + 1]]
            marche = -1
            if groupes is not None:
                marche = int(groupes[i])
            elif self.parts_morceaux is not None and len(vus):
                parts = self.parts_morceaux[vus].astype(np.float32).mean(axis=0)
                if parts.max() >= self.confiance_marche * parts.sum():
                    marche = int(parts.argmax())
            contexte = None if contextes is None else contextes[i]
            cle = (canon, marche, contexte)
            if cle not in memoire:
                tous, score, etage = self.scores_titre(canon, trouvees.get(canon), marche, contexte)
                garde = min(len(tous), k + 300)
                tete = np.argpartition(-score, garde - 1)[:garde] if garde < len(tous) else None
                if tete is not None:
                    tous, score = tous[tete], score[tete]
                ordre = np.argsort(-score, kind="stable")
                memoire[cle] = (tous[ordre], score[ordre], etage)
            tous, score, etage = memoire[cle]
            if visibles_indptr is not None:
                if len(vus):
                    libre = ~np.isin(tous, vus)
                    tous, score = tous[libre], score[libre]
            m = min(k, len(tous))
            morceaux[i, :m], scores[i, :m], etages[i] = tous[:m], score[:m], etage
        return morceaux, scores, etages


def construire(vue: familles.Vue, fusions: list[dict] | None = None, **parametres) -> ModeleTitre:
    """Construit le modèle sur une vue. `fusions` : paires déjà vérifiées (sinon aucune fusion)."""
    grille = familles.construire_grille(vue)
    if fusions:
        grille = familles.appliquer_fusions(grille, traduire_fusions(grille, fusions))
    frequence = np.bincount(vue.indices, minlength=vue.n_morceaux).astype(np.float32)
    n_playlists = int((np.diff(vue.indptr) > 0).sum())
    index_voisines = IndexVoisines.construire(grille.noms)
    return ModeleTitre(grille, frequence, n_playlists, index_voisines, **parametres)


def traduire_fusions(grille: familles.Grille, fusions: list[dict]) -> list[dict]:
    """Ré-exprime des fusions (connues par leurs noms) dans les entiers de cette grille."""
    sortie = []
    for f in fusions:
        a, b = grille.index.get(f["nom_petite"], -1), grille.index.get(f["nom_grande"], -1)
        if a >= 0 and b >= 0 and a != b:
            sortie.append(dict(f, petite=a, grande=b))
    return sortie


def ajouter_marche(modele: ModeleTitre, vue: familles.Vue, tours: int = 2) -> ModeleTitre:
    """Ajoute au modèle le marché de chaque morceau et les comptages par (famille, marché).

    À refaire si `modele.grille` change (fusions). Voir `banc.titres.marche`.
    """
    from banc.titres import marche as ma

    g = modele.grille
    k = len(ma.MARCHES)
    parts_morceaux, parts_playlists = ma.propager(vue, ma.marche_des_graines(g), tours)
    sur = (
        (parts_playlists.max(axis=1) >= modele.confiance_marche)
        & (g.codes >= 0)
        & (np.diff(vue.indptr) > 0)
    )
    famille_playlist = g.famille[np.maximum(g.codes, 0)].astype(np.int64)
    codes = np.where(sur, famille_playlist * k + parts_playlists.argmax(axis=1), -1)
    modele.comptes_marche = familles.compter(vue, codes.astype(np.int32), len(g.noms) * k)
    nb = np.bincount(codes[sur], minlength=len(g.noms) * k)
    modele.nb_marche = nb.reshape(len(g.noms), k).astype(np.int32)
    modele.parts_morceaux = parts_morceaux.astype(np.float16)
    return modele

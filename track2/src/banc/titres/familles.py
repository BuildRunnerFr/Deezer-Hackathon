"""La grille des familles : une étiquette = un titre canonique, une famille = des étiquettes
que les données autorisent à fusionner.

Tout part d'une `Vue` : ce qu'on a le droit de regarder (playlists en CSR + leurs titres).
- `vue_complete(socle)` : tout l'entraînement (pour le test réel).
- `vue_validation(socle, generateurs)` : la partie A entière et la seule partie visible des
  playlists masquées, titres cachés retirés (pour mesurer sur V, V2 ou B sans fuite).

    vue = vue_validation(socle, cache.charger_generateurs())
    grille = construire_grille(vue)                 # étiquettes canoniques + comptages
    fusions = proposer_fusions(grille)              # paires candidates, par règle
    fusions = verifier_fusions(grille, vue, fusions)  # ressemblance mesurée sur les morceaux
    grille = appliquer_fusions(grille, fusions)     # familles = étiquettes fusionnées

Mots : « CSR » = pour chaque ligne, la liste de ses colonnes non nulles, rangées bout à bout.
« Cosinus » = ressemblance de deux listes de comptages, de 0 (rien en commun) à 1 (identiques).
"""

from collections import defaultdict
from dataclasses import dataclass, field

import numpy as np
from scipy import sparse

from banc.titres import normaliser

SEUIL_FUSION = 0.6  # rapport de ressemblance minimal pour fusionner (voir `verifier_fusions`)
LOT_PLAYLISTS = 100_000  # playlists comptées à la fois (borne la mémoire)


@dataclass
class Vue:
    """Playlists visibles (CSR) et leur titre (None = pas de titre ou titre caché)."""

    indptr: np.ndarray
    indices: np.ndarray
    titres: np.ndarray
    n_morceaux: int

    @property
    def n_playlists(self) -> int:
        return len(self.indptr) - 1


def vue_complete(socle) -> Vue:
    titres = socle.playlists["title"].to_numpy()
    return Vue(socle.train_indptr, socle.train_indices, titres, socle.n_morceaux)


def vue_validation(socle, generateurs) -> Vue:
    titres = socle.playlists["title"].to_numpy().copy()
    cache = ~np.asarray(generateurs.titre_visible, dtype=bool) | (np.asarray(generateurs.role) < 0)
    titres[cache] = None
    return Vue(generateurs.indptr, generateurs.indices, titres, generateurs.n_morceaux)


@dataclass
class Grille:
    """Étiquettes canoniques d'une vue et leurs comptages de morceaux.

    `noms[e]` : forme canonique ; `index[nom]` : son entier ; `codes[p]` : étiquette de la
    playlist p (-1 sans titre) ; `nb[e]` : playlists non vides de l'étiquette ;
    `comptes` : matrice creuse étiquettes × morceaux (nombre de playlists de l'étiquette qui
    contiennent le morceau) ; `famille[e]` : entier de la famille de l'étiquette (par défaut
    elle-même) ; `comptes_familles` : la même matrice, lignes fusionnées par famille.
    """

    noms: list[str]
    index: dict[str, int]
    codes: np.ndarray
    nb: np.ndarray
    comptes: sparse.csr_matrix
    famille: np.ndarray
    comptes_familles: sparse.csr_matrix = field(default=None)
    nb_familles: np.ndarray = field(default=None)

    def __post_init__(self):
        if self.comptes_familles is None:
            self.comptes_familles, self.nb_familles = self.comptes, self.nb

    def etiquette(self, titre: str | None) -> int:
        """Entier de l'étiquette canonique d'un titre brut (-1 si inconnue ou vide)."""
        return self.index.get(normaliser.canonique(titre), -1)

    def famille_de(self, titre: str | None) -> int:
        e = self.etiquette(titre)
        return -1 if e < 0 else int(self.famille[e])


def coder_titres(titres, forme=normaliser.canonique) -> tuple[np.ndarray, list[str]]:
    """Un entier par titre (-1 = absent ou vide après nettoyage) et la liste des formes."""
    formes: dict[str, int] = {}
    vus: dict[str | None, int] = {}
    codes = np.empty(len(titres), dtype=np.int32)
    for i, titre in enumerate(titres):
        code = vus.get(titre)
        if code is None:
            canon = forme(titre) if titre else ""
            code = -1 if not canon else formes.setdefault(canon, len(formes))
            vus[titre] = code
        codes[i] = code
    return codes, list(formes)


def compter(vue: Vue, codes: np.ndarray, n_lignes: int) -> sparse.csr_matrix:
    """Matrice `n_lignes` × morceaux : nombre de playlists de chaque code contenant le morceau."""
    # Par tranches de playlists : la mémoire reste bornée (machine partagée, peu de mémoire libre).
    forme = (n_lignes, vue.n_morceaux)
    total = sparse.csr_matrix(forme, dtype=np.float32)
    codes = np.asarray(codes, dtype=np.int32)
    for debut in range(0, (len(vue.indptr) - 1), LOT_PLAYLISTS):
        fin = min(debut + LOT_PLAYLISTS, (len(vue.indptr) - 1))
        bornes = np.asarray(vue.indptr[debut : fin + 1])
        lignes = np.repeat(codes[debut:fin], np.diff(bornes))
        colonnes = np.asarray(vue.indices[bornes[0] : bornes[-1]])
        garde = lignes >= 0
        if not garde.any():
            continue
        lignes, colonnes = lignes[garde], colonnes[garde]
        uns = np.ones(len(lignes), dtype=np.float32)
        tranche = sparse.coo_matrix((uns, (lignes, colonnes)), shape=forme).tocsr()
        tranche.sum_duplicates()
        total = total + tranche
    total.sort_indices()
    return total


def construire_grille(vue: Vue, forme=normaliser.canonique) -> Grille:
    """Grille des étiquettes d'une vue. `forme` : la fonction titre -> étiquette (par défaut la
    forme canonique ; `str.strip` pour compter les titres bruts)."""
    codes, noms = coder_titres(vue.titres, forme)
    non_vides = (np.diff(vue.indptr) > 0) & (codes >= 0)
    nb = np.bincount(codes[non_vides], minlength=len(noms)).astype(np.int32)
    comptes = compter(vue, codes, len(noms))
    index = {nom: i for i, nom in enumerate(noms)}
    return Grille(noms, index, codes, nb, comptes, np.arange(len(noms), dtype=np.int32))


# --------------------------------------------------------------------------------------
# Fusions : proposer par règle, vérifier sur les morceaux, appliquer
# --------------------------------------------------------------------------------------


def proposer_fusions(grille: Grille, cles: dict | None = None, fautes: bool = True) -> list[dict]:
    """Paires candidates (petite étiquette -> grande étiquette de même clé), une règle par clé.

    La règle `faute` rapproche deux étiquettes d'au moins 6 lettres à une faute de frappe
    près, quand la grande est au moins 10 fois plus fréquente.
    """
    cles = normaliser.CLES if cles is None else cles
    paires: dict[tuple[int, int], str] = {}
    for regle, fonction in cles.items():
        groupes: dict[str, list[int]] = defaultdict(list)
        for e, nom in enumerate(grille.noms):
            groupes[fonction(nom)].append(e)
        for membres in groupes.values():
            if len(membres) < 2:
                continue
            chef = max(membres, key=lambda e: grille.nb[e])
            for e in membres:
                if e != chef:
                    paires.setdefault((e, chef), regle)
    if fautes:
        formes: dict[str, list[int]] = defaultdict(list)
        for e, nom in enumerate(grille.noms):
            if len(nom) >= 6 and normaliser.ecriture(nom) != "chiffres":
                for forme in normaliser.suppressions(nom):
                    formes[forme].append(e)
        for membres in formes.values():
            if len(membres) < 2 or len(membres) > 50:
                continue
            chef = max(membres, key=lambda e: grille.nb[e])
            for e in membres:
                if e != chef and grille.nb[chef] >= 10 * max(1, grille.nb[e]):
                    paires.setdefault((e, chef), "faute")
    return [
        {"regle": regle, "petite": a, "grande": b, "nom_petite": grille.noms[a],
         "nom_grande": grille.noms[b], "nb_petite": int(grille.nb[a]),
         "nb_grande": int(grille.nb[b])}
        for (a, b), regle in paires.items()
    ]  # fmt: skip


def poids_rarete(comptes: sparse.csr_matrix) -> np.ndarray:
    """Poids d'un morceau : fort s'il est rare, faible s'il est partout (log(total / fréquence))."""
    frequence = np.asarray(comptes.sum(axis=0)).ravel()
    return np.log((frequence.max() + 1.0) / (frequence + 1.0)).astype(np.float32) + 0.1


def _ligne(matrice: sparse.csr_matrix, i: int, poids: np.ndarray):
    """Colonnes (triées) et valeurs pondérées de la ligne i."""
    d, f = matrice.indptr[i], matrice.indptr[i + 1]
    colonnes = matrice.indices[d:f]
    return colonnes, matrice.data[d:f] * poids[colonnes]


def _produit(colonnes_a, valeurs_a, colonnes_b, valeurs_b) -> float:
    """Produit scalaire de deux lignes creuses aux colonnes triées."""
    if len(colonnes_a) == 0 or len(colonnes_b) == 0:
        return 0.0
    place = np.searchsorted(colonnes_b, colonnes_a)
    place[place == len(colonnes_b)] = 0
    commun = colonnes_b[place] == colonnes_a
    return float(valeurs_a[commun] @ valeurs_b[place[commun]])


def verifier_fusions(
    grille: Grille,
    vue: Vue,
    fusions: list[dict],
    seuil: float = SEUIL_FUSION,
    tirages: int = 3,
    graine: int = 0,
) -> list[dict]:
    """Mesure, pour chaque paire, si les playlists de la petite étiquette ressemblent à celles
    de la grande AUTANT qu'un échantillon de la grande ressemble au reste de la grande.

    `ressemblance` : cosinus des comptages de morceaux (pondérés par la rareté) entre la petite
    et la grande. `reference` : le même cosinus entre un tirage de `nb_petite` playlists de la
    grande et le reste de la grande (moyenne de `tirages`). `rapport` = ressemblance / reference :
    1 = la petite se comporte comme un morceau de la grande ; 0 = rien à voir.
    `fusion` = rapport >= `seuil`. Une petite étiquette sans playlist visible n'est pas jugeable
    (`rapport` = nan) : elle suit la décision de sa règle (voir `appliquer_fusions`).
    """
    rng = np.random.default_rng(graine)
    poids = poids_rarete(grille.comptes)
    ordre = np.argsort(grille.codes, kind="stable")
    debut = np.searchsorted(grille.codes[ordre], np.arange(len(grille.noms) + 1))
    longueurs = np.diff(vue.indptr)
    comptes = grille.comptes
    resultats = []
    for fusion in sorted(fusions, key=lambda f: f["grande"]):
        a, b = fusion["petite"], fusion["grande"]
        na, nb = int(grille.nb[a]), int(grille.nb[b])
        ligne = dict(fusion, ressemblance=np.nan, reference=np.nan, rapport=np.nan, fusion=False)
        resultats.append(ligne)
        if na < 1 or nb < 2:
            continue
        ca, va = _ligne(comptes, a, poids)
        cb, vb = _ligne(comptes, b, poids)
        norme_a, norme_b2 = float(np.sqrt(va @ va)), float(vb @ vb)
        if norme_a == 0 or norme_b2 == 0:
            continue
        ligne["ressemblance"] = _produit(ca, va, cb, vb) / (norme_a * np.sqrt(norme_b2))
        playlists_b = ordre[debut[b] : debut[b + 1]]
        playlists_b = playlists_b[longueurs[playlists_b] > 0]
        taille = min(na, len(playlists_b) // 2)
        references = []
        for _ in range(tirages if taille else 0):
            tirage = rng.choice(playlists_b, size=taille, replace=False)
            morceaux = np.concatenate(
                [vue.indices[vue.indptr[p] : vue.indptr[p + 1]] for p in tirage]
            )
            ce, nombre = np.unique(morceaux, return_counts=True)
            ve = nombre * poids[ce]
            e_b, e_e = _produit(ce, ve, cb, vb), float(ve @ ve)
            reste = norme_b2 - 2 * e_b + e_e  # norme au carré de (grande − échantillon)
            if e_e > 0 and reste > 0:
                references.append((e_b - e_e) / np.sqrt(e_e * reste))
        if references and np.mean(references) > 0:
            ligne["reference"] = float(np.mean(references))
            ligne["rapport"] = ligne["ressemblance"] / ligne["reference"]
            ligne["fusion"] = bool(ligne["rapport"] >= seuil)
    return resultats


def bilan_par_regle(fusions: list[dict]) -> dict[str, dict]:
    """Par règle : paires proposées, jugeables, acceptées, playlists déplacées, rapport médian."""
    bilan: dict[str, dict] = {}
    for regle in dict.fromkeys(f["regle"] for f in fusions):
        lot = [f for f in fusions if f["regle"] == regle]
        jugeables = [f for f in lot if not np.isnan(f["rapport"])]
        acceptees = [f for f in jugeables if f["fusion"]]
        bilan[regle] = {
            "proposees": len(lot),
            "jugeables": len(jugeables),
            "acceptees": len(acceptees),
            "part_acceptee": round(len(acceptees) / len(jugeables), 3) if jugeables else None,
            "playlists_deplacees": sum(f["nb_petite"] for f in acceptees),
            "rapport_median": round(float(np.median([f["rapport"] for f in jugeables])), 3)
            if jugeables
            else None,
        }
    return bilan


def appliquer_fusions(
    grille: Grille, fusions: list[dict], regles_de_confiance: frozenset[str] = frozenset()
) -> Grille:
    """Fusionne les paires acceptées (et les paires non jugeables des règles de confiance).

    Rend une nouvelle grille : `famille[e]` pointe vers l'étiquette la plus fréquente du groupe,
    `comptes_familles` additionne les lignes de chaque famille.
    """
    parent = np.arange(len(grille.noms))

    def racine(e: int) -> int:
        while parent[e] != e:
            parent[e] = parent[parent[e]]
            e = parent[e]
        return e

    for f in fusions:
        accepte = f["fusion"] or (np.isnan(f["rapport"]) and f["regle"] in regles_de_confiance)
        if accepte:
            ra, rb = racine(f["petite"]), racine(f["grande"])
            if ra != rb:
                petit, grand = (ra, rb) if grille.nb[ra] <= grille.nb[rb] else (rb, ra)
                parent[petit] = grand
    famille = np.array([racine(e) for e in range(len(parent))], dtype=np.int32)
    n = len(parent)
    regroupe = sparse.csr_matrix(
        (np.ones(n, dtype=np.float32), (famille, np.arange(n))), shape=(n, n)
    )
    comptes_familles = (regroupe @ grille.comptes).tocsr()
    comptes_familles.sort_indices()  # la source cherche dans ces lignes par dichotomie
    nb_familles = np.bincount(famille, weights=grille.nb, minlength=n).astype(np.int32)
    return Grille(
        grille.noms, grille.index, grille.codes, grille.nb, grille.comptes, famille,
        comptes_familles, nb_familles,
    )  # fmt: skip


# --------------------------------------------------------------------------------------
# Forme des familles
# --------------------------------------------------------------------------------------


def meilleurs_par_ligne(matrice: sparse.csr_matrix, k: int) -> sparse.csr_matrix:
    """Garde, sur chaque ligne, les k plus grandes valeurs (matrice creuse de 1)."""
    indptr, indices, data = matrice.indptr, matrice.indices, matrice.data
    lignes, colonnes = [], []
    for i in range(matrice.shape[0]):
        d, f = indptr[i], indptr[i + 1]
        if f == d:
            continue
        if f - d > k:
            choix = np.argpartition(data[d:f], f - d - k)[f - d - k :]
        else:
            choix = np.arange(f - d)
        lignes.append(np.full(len(choix), i, dtype=np.int32))
        colonnes.append(indices[d:f][choix])
    if not lignes:
        return sparse.csr_matrix(matrice.shape, dtype=np.float32)
    lignes, colonnes = np.concatenate(lignes), np.concatenate(colonnes)
    uns = np.ones(len(lignes), dtype=np.float32)
    return sparse.csr_matrix((uns, (lignes, colonnes)), shape=matrice.shape)


def coherence(vue: Vue, codes: np.ndarray, n_lignes: int, k: int = 50, graine: int = 0):
    """Ce qu'on retrouverait d'une playlist en proposant les k morceaux les plus fréquents de
    l'AUTRE moitié de sa famille (les playlists sont coupées en deux moitiés au hasard).

    Rend deux tableaux par code : la part moyenne retrouvée (nan si moins de 2 playlists) et
    la part moyenne retrouvée avec les k morceaux les plus fréquents de toute la vue.
    """
    rng = np.random.default_rng(graine)
    moitie = rng.integers(0, 2, size=len(codes))
    longueurs = np.diff(vue.indptr)
    n = len(vue.indptr) - 1
    matrice = sparse.csr_matrix(
        (np.ones(len(vue.indices), dtype=np.float32), vue.indices, vue.indptr),
        shape=(n, vue.n_morceaux),
        copy=False,
    )
    retrouves = np.zeros(n, dtype=np.float32)
    for cote in (0, 1):
        autres = np.where(moitie != cote, codes, -1)
        tetes = meilleurs_par_ligne(compter(vue, autres, n_lignes), k)
        ici = np.flatnonzero((moitie == cote) & (codes >= 0) & (longueurs > 0))
        choix = sparse.csr_matrix(
            (np.ones(len(ici), dtype=np.float32), (ici, codes[ici])), shape=(n, n_lignes)
        )
        retrouves += np.asarray(matrice.multiply(choix @ tetes).sum(axis=1)).ravel()
    frequence = np.bincount(vue.indices, minlength=vue.n_morceaux)
    populaires = np.zeros(vue.n_morceaux, dtype=np.float32)
    populaires[np.argsort(-frequence, kind="stable")[:k]] = 1
    par_pop = matrice @ populaires
    valides = (codes >= 0) & (longueurs > 0)
    diviseur = np.maximum(longueurs, 1)
    somme = np.bincount(codes[valides], weights=(retrouves / diviseur)[valides], minlength=n_lignes)
    somme_pop = np.bincount(
        codes[valides], weights=(par_pop / diviseur)[valides], minlength=n_lignes
    )
    nb = np.bincount(codes[valides], minlength=n_lignes)
    part = np.where(nb >= 2, somme / np.maximum(nb, 1), np.nan)
    return part, np.where(nb >= 1, somme_pop / np.maximum(nb, 1), np.nan)


def forme_des_etiquettes(vue: Vue, grille: Grille, artiste_de: np.ndarray | None = None):
    """Table polars, une ligne par étiquette canonique : taille, longueur, concentration,
    cohérence, forme. `artiste_de[m]` : entier d'artiste du morceau m (-1 inconnu), facultatif.

    Forme : `sans_signal` si proposer les morceaux de la famille ne retrouve pas plus que
    proposer les morceaux populaires partout ; `serree` si peu de morceaux font l'essentiel ;
    `eparpillee` sinon ; `petite` si moins de 5 playlists (pas jugeable).
    """
    import polars as pl

    n = len(grille.noms)
    longueurs = np.diff(vue.indptr)
    valides = (grille.codes >= 0) & (longueurs > 0)
    mediane = (
        pl.DataFrame({"e": grille.codes[valides], "longueur": longueurs[valides]})
        .group_by("e")
        .agg(pl.col("longueur").median())
    )
    longueur_mediane = np.full(n, np.nan)
    longueur_mediane[mediane["e"].to_numpy()] = mediane["longueur"].to_numpy()

    comptes = grille.comptes
    occurrences = np.asarray(comptes.sum(axis=1)).ravel()
    distincts = np.diff(comptes.indptr)
    entropie = np.zeros(n)
    part_top50 = np.zeros(n)
    for e in range(n):
        d = comptes.data[comptes.indptr[e] : comptes.indptr[e + 1]]
        if len(d) == 0:
            continue
        p = d / d.sum()
        entropie[e] = float(-(p * np.log(p)).sum())
        tete = np.partition(d, len(d) - 50)[len(d) - 50 :] if len(d) > 50 else d
        part_top50[e] = float(tete.sum() / d.sum())
    retrouve, retrouve_pop = coherence(vue, grille.codes, n)

    colonnes = {
        "etiquette": grille.noms,
        "famille": [grille.noms[f] for f in grille.famille],
        "nb_playlists": grille.nb,
        "nb_playlists_famille": grille.nb_familles[grille.famille],
        "longueur_mediane": longueur_mediane,
        "morceaux_distincts": distincts,
        "entropie_morceaux": np.round(entropie, 3),
        # 1 = aussi éparpillée que possible (chaque occurrence est un morceau différent)
        "entropie_relative": np.round(entropie / np.log(np.maximum(occurrences, 2)), 3),
        "part_top50": np.round(part_top50, 4),
        "retrouve_famille": np.round(retrouve, 4),
        "retrouve_populaires": np.round(retrouve_pop, 4),
    }
    if artiste_de is not None:
        concentration, artistes_effectifs = _concentration_artistes(comptes, artiste_de)
        colonnes["part_top5_artistes"] = np.round(concentration, 4)
        colonnes["artistes_effectifs"] = np.round(artistes_effectifs, 1)
    table = pl.DataFrame(colonnes)
    gain = pl.col("retrouve_famille") - pl.col("retrouve_populaires")
    forme = (
        pl.when(pl.col("nb_playlists") < 5)
        .then(pl.lit("petite"))
        .when((gain < 0.01) | (pl.col("retrouve_famille") < 1.25 * pl.col("retrouve_populaires")))
        .then(pl.lit("sans_signal"))
        .when(pl.col("retrouve_famille") >= 0.10)
        .then(pl.lit("serree"))
        .otherwise(pl.lit("eparpillee"))
    )
    return table.with_columns(forme.alias("forme"), ecriture=pl.col("etiquette").map_elements(
        normaliser.ecriture, return_dtype=pl.String))  # fmt: skip


def _concentration_artistes(comptes: sparse.csr_matrix, artiste_de: np.ndarray):
    """Par étiquette : part des occurrences portée par ses 5 premiers artistes, et nombre
    d'artistes « effectifs » (exp de l'entropie : 1 = un seul artiste)."""
    n = comptes.shape[0]
    part, effectifs = np.zeros(n), np.zeros(n)
    for e in range(n):
        d, f = comptes.indptr[e], comptes.indptr[e + 1]
        artistes = artiste_de[comptes.indices[d:f]]
        connus = artistes >= 0
        if not connus.any():
            continue
        _, inverse = np.unique(artistes[connus], return_inverse=True)
        poids = np.bincount(inverse, weights=comptes.data[d:f][connus])
        p = poids / poids.sum()
        part[e] = float(np.sort(p)[-5:].sum())
        effectifs[e] = float(np.exp(-(p * np.log(p)).sum()))
    return part, effectifs


# --------------------------------------------------------------------------------------
# Fichiers : fusions vérifiées et table des étiquettes
# --------------------------------------------------------------------------------------


def dossier_titres():
    """Dossier des fichiers dérivés de cette session : `<racine du cache>/titres/`."""
    from banc import candidats

    dossier = candidats.racine() / "titres"
    dossier.mkdir(parents=True, exist_ok=True)
    return dossier


def ecrire_fusions(fusions: list[dict], nom: str = "fusions") -> None:
    """Garde TOUTES les paires jugées (acceptées ou non) : c'est le journal de la grille."""
    import polars as pl

    pl.DataFrame(fusions).write_parquet(dossier_titres() / f"{nom}.parquet")


def lire_fusions(nom: str = "fusions", acceptees: bool = True) -> list[dict]:
    """Paires de fusion déjà vérifiées (liste vide si le fichier n'existe pas)."""
    import polars as pl

    chemin = dossier_titres() / f"{nom}.parquet"
    if not chemin.exists():
        return []
    table = pl.read_parquet(chemin)
    if acceptees:
        table = table.filter(pl.col("fusion"))
    return table.to_dicts()

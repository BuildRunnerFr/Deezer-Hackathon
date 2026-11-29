"""Source « voisins_oeuvre » : les playlists jumelles, mais comparées œuvre par œuvre.

Image : deux playlists qui contiennent « Wonderwall » sous deux identifiants Deezer différents
(studio et remasterisé) ne se voient pas dans `voisins` ; ici elles partagent l'œuvre, donc se
ressemblent. Recette 1 de `reports/track2/X1-recherche-d-information.md` (vote groupé par
œuvre) et de `X2-graphes.md` (graphe contracté), sous sa forme la plus simple.

Étapes, par lot de playlists à compléter :
1. Matrice playlists × œuvres = matrice playlists × morceaux de la vue (`candidats.vue`),
   projetée par la matrice creuse morceaux -> œuvres (`projection`) et ramenée à des 1
   (`vers_oeuvres` fait le même calcul sans fabriquer le produit, en gardant l'ordre).
2. Voisinage de playlists de `banc.modeles.voisins_playlists` (RÉUTILISÉ tel quel, mêmes
   réglages) appliqué à cette matrice : les k voisines votent pour des œuvres.
3. Mode « produit » (par défaut) : TOUS les couples (œuvre, version) sont classés par
   score(œuvre) × part(version) (la part, mesurée sur les comptes de playlists, est une
   probabilité fiable : la version la plus fréquente est la bonne dans 68 % des cas), sans
   limite d'une version par œuvre : une 2e version entre d'elle-même si son produit dépasse
   les autres candidats. `max_versions` borne les versions examinées par œuvre.
4. Mode « vote » (variante) : la version la plus votée par les mêmes voisines (sinon la plus
   fréquente) ; option « deux versions » : la 2e version votée entre aussi, au score
   score(œuvre) × P(version 2), quand ce score dépasse celui du 50e candidat.
Une graine absente du train mais dont l'œuvre a une autre version dans la vue cherche ses
voisines par son œuvre : les visibles sont projetés comme la vue.

    from banc.mac_titouan import voisins_oeuvre
    voisins_oeuvre.lancer("V")      # écrit RACINE/candidats/V/voisins_oeuvre.parquet
"""

from dataclasses import asdict

import numpy as np
import polars as pl
from scipy import sparse

from banc import candidats
from banc.mac_titouan import oeuvres
from banc.modeles import creux
from banc.modeles.voisins_playlists import Reglages, Voisinage

SOURCE = "voisins_oeuvre"
MODES = ("produit", "vote")


# --------------------------------------------------------------------------------------
# Projection morceaux -> œuvres
# --------------------------------------------------------------------------------------


def projection(oeuvre_idx, n_oeuvres: int | None = None) -> sparse.csr_matrix:
    """Matrice creuse morceaux × œuvres : un 1 par ligne, dans la colonne de l'œuvre."""
    o = np.asarray(oeuvre_idx, dtype=np.int32)
    n_oeuvres = n_oeuvres if n_oeuvres is not None else (int(o.max()) + 1 if len(o) else 0)
    indptr = np.arange(len(o) + 1, dtype=np.int64)
    return sparse.csr_matrix(
        (np.ones(len(o), dtype=np.float32), o, indptr), shape=(len(o), n_oeuvres)
    )


def vers_oeuvres(indptr, indices, oeuvre_idx):
    """CSR playlists × morceaux -> CSR playlists × œuvres, une œuvre au plus une fois par
    playlist, à la place de sa première version (l'ordre des morceaux est gardé : le poids de
    position de `voisins_playlists` garde son sens). Égal à binarise(X @ projection)."""
    indptr = np.asarray(indptr, dtype=np.int64)
    base = indptr[0]
    morceaux = np.asarray(indices[base : indptr[-1]], dtype=np.int64)
    indptr = indptr - base
    tailles = np.diff(indptr)
    o = np.asarray(oeuvre_idx, dtype=np.int64)[morceaux]
    if len(o) == 0:
        return indptr, np.zeros(0, dtype=np.int32)
    lignes = np.repeat(np.arange(len(tailles), dtype=np.int64), tailles)
    cle = lignes * (int(o.max()) + 1) + o
    _, premiers = np.unique(cle, return_index=True)
    garde = np.zeros(len(o), dtype=bool)
    garde[premiers] = True
    nouvelles = np.bincount(lignes[garde], minlength=len(tailles))
    nouvel_indptr = np.concatenate([[0], np.cumsum(nouvelles)]).astype(np.int64)
    return nouvel_indptr, o[garde].astype(np.int32)


# --------------------------------------------------------------------------------------
# Choix de la version
# --------------------------------------------------------------------------------------


def versions_par_oeuvre(oeuvre_idx, part):
    """CSR œuvres -> morceaux, versions classées par part décroissante (puis entier)."""
    o = np.asarray(oeuvre_idx, dtype=np.int64)
    ordre = np.lexsort((np.arange(len(o)), -np.asarray(part, dtype=np.float64), o))
    n_oeuvres = int(o.max()) + 1 if len(o) else 0
    indptr = np.concatenate([[0], np.cumsum(np.bincount(o, minlength=n_oeuvres))])
    return indptr.astype(np.int64), ordre.astype(np.int32)


def classer_par_produit(p, o, s, versions, part, max_versions: int = 5):
    """(playlist, œuvre, score) -> (playlist, morceau, score × part) pour les `max_versions`
    versions les plus fréquentes de chaque œuvre ; le classement final (et la coupe à 300) se
    fait sur ce produit, sans limite d'une version par œuvre."""
    indptr, ordre = versions
    o = np.asarray(o, dtype=np.int64)
    debut = indptr[o]
    nombre = np.minimum(indptr[o + 1] - debut, max_versions)
    total = int(nombre.sum())
    rang = np.arange(total) - np.repeat(np.cumsum(nombre) - nombre, nombre)
    t = ordre[np.repeat(debut, nombre) + rang]
    score = np.repeat(np.asarray(s, dtype=np.float32), nombre) * np.asarray(part)[t]
    return (
        np.repeat(np.asarray(p, dtype=np.int64), nombre).astype(np.int32),
        t.astype(np.int32),
        score.astype(np.float32),
    )


def choisir_versions(
    p,
    o,
    s,
    votes_morceaux: sparse.csr_matrix,
    oeuvre_idx,
    part,
    principale,
    deux_versions: bool = False,
    rang_seuil: int = 50,
):
    """Passe de (playlist, œuvre, score) à (playlist, morceau, score).

    `votes_morceaux[i, t]` : vote des voisines de la playlist `i` pour la version `t`.
    Version retenue : la plus votée (à égalité, la plus grande part, puis le plus petit
    entier) ; sans vote, `principale[o]`. Avec `deux_versions`, la 2e version votée entre
    aussi, au score s × vote(v2) / Σ votes des versions, si ce score dépasse le score du
    `rang_seuil`-ième candidat de la playlist (0 si elle en a moins).
    """
    oeuvre_idx = np.asarray(oeuvre_idx)
    part = np.asarray(part, dtype=np.float32)
    cand = pl.DataFrame(
        {
            "p": np.asarray(p, dtype=np.int64),
            "o": np.asarray(o, dtype=np.int64),
            "s": np.asarray(s, dtype=np.float32),
            "defaut": np.asarray(principale)[np.asarray(o, dtype=np.int64)].astype(np.int64),
        }
    )
    t = votes_morceaux.indices.astype(np.int64)
    cases = pl.DataFrame(
        {
            "p": creux.lignes_de(votes_morceaux),
            "o": oeuvre_idx[t].astype(np.int64),
            "t": t,
            "v": votes_morceaux.data.astype(np.float32),
            "part": part[t],
        }
    ).filter(pl.col("v") > 0)
    cases = (
        cases.join(cand.select("p", "o"), on=["p", "o"], how="semi")
        .sort(["p", "o", "v", "part", "t"], descending=[False, False, True, True, False])
        .with_columns(
            pl.int_range(1, pl.len() + 1).over(["p", "o"]).alias("rang_v"),
            pl.col("v").sum().over(["p", "o"]).alias("total"),
        )
    )
    premiere = cases.filter(pl.col("rang_v") == 1).select("p", "o", pl.col("t").alias("t1"))
    choix = cand.join(premiere, on=["p", "o"], how="left").select(
        "p", pl.coalesce("t1", "defaut").alias("t"), "s"
    )
    if deux_versions:
        seuils = (
            cand.sort(["p", "s"], descending=[False, True])
            .with_columns(pl.int_range(1, pl.len() + 1).over("p").alias("rang"))
            .group_by("p")
            .agg(pl.col("s").filter(pl.col("rang") == rang_seuil).first().alias("seuil"))
        )
        secondes = (
            cases.filter(pl.col("rang_v") == 2)
            .join(cand.select("p", "o", "s"), on=["p", "o"])
            .join(seuils, on="p", how="left")
            .with_columns((pl.col("s") * pl.col("v") / pl.col("total")).alias("s2"))
            .filter(pl.col("s2") > pl.col("seuil").fill_null(0.0))
            .select("p", "t", pl.col("s2").cast(pl.Float32).alias("s"))
        )
        choix = pl.concat([choix, secondes])
    return (
        choix["p"].to_numpy().astype(np.int32),
        choix["t"].to_numpy().astype(np.int32),
        choix["s"].to_numpy().astype(np.float32),
    )


# --------------------------------------------------------------------------------------
# La source
# --------------------------------------------------------------------------------------


class VoisinageOeuvres:
    """Voisinage de playlists sur la matrice playlists × œuvres, puis choix des versions.

    `indptr`, `indices` : la vue (playlists × morceaux, `candidats.vue`) ; `oeuvre_idx`,
    `part` : table des œuvres (`banc.mac_titouan.oeuvres`), `part` mesurée sur cette vue.
    Le calcul du voisinage est celui de `Voisinage.candidats` (mêmes étapes, mêmes réglages),
    recopié ici pour garder la matrice des ressemblances, qui sert aussi au vote par version.
    """

    def __init__(self, indptr, indices, n_morceaux: int, oeuvre_idx, part, titres=None):
        self.oeuvre_idx = np.asarray(oeuvre_idx, dtype=np.int32)
        self.part = np.asarray(part, dtype=np.float32)
        self.n_oeuvres = int(self.oeuvre_idx.max()) + 1 if len(self.oeuvre_idx) else 0
        self.principale = oeuvres.version_principale(self.oeuvre_idx, self.part)
        self.versions = versions_par_oeuvre(self.oeuvre_idx, self.part)
        o_indptr, o_indices = vers_oeuvres(indptr, indices, self.oeuvre_idx)
        self.voisinage = Voisinage(o_indptr, o_indices, self.n_oeuvres, titres)
        self.x_morceaux = creux.matrice(indptr, indices, n_morceaux)

    def candidats(
        self,
        visibles_indptr,
        visibles_indices,
        reglages: Reglages | None = None,
        lignes=None,
        titres=None,
        ordonnee=None,
        n_candidats: int = 300,
        mode: str = "produit",
        max_versions: int = 5,
        deux_versions: bool = False,
        rang_seuil: int = 50,
        lot: int | None = None,
        dire=None,
    ):
        """(playlist_idx, track_idx, score) ; mêmes arguments que `Voisinage.candidats`, plus
        `mode` (« produit » ou « vote », voir le module). Les couples ne sont pas coupés à
        `n_candidats` : `candidats.ecrire` trie et coupe à 300."""
        if mode not in MODES:
            raise ValueError(f"Mode inconnu : {mode!r} ({MODES})")
        r = reglages or Reglages()
        v = self.voisinage
        vi, vx = vers_oeuvres(visibles_indptr, visibles_indices, self.oeuvre_idx)
        n = len(vi) - 1
        soi = np.full(n, -1, dtype=np.int64) if lignes is None else np.asarray(lignes)
        requete, inverse, cible = v._poids(r)
        q = v._requetes(vi, vx, r, requete, titres, ordonnee)
        lot = lot or max(50, min(300, 400_000 // max(r.k, 1)))
        marge = int(np.diff(vi).max()) if n else 0
        sorties = []
        for debut in range(0, n, lot):
            fin = min(n, debut + lot)
            sim = (q[debut:fin] @ v.xt).tocsr()
            sim.data *= inverse[sim.indices]
            sim = creux.garder_top(sim, r.k + 1)
            sim.data[sim.indices == soi[debut:fin][creux.lignes_de(sim)]] = 0
            sim = creux.garder_top(creux.sans_zeros(sim), r.k)
            maxi = creux.max_par_ligne(sim)
            sim.data = (sim.data / maxi[creux.lignes_de(sim)]) ** np.float32(r.puissance)
            votes = (sim @ v.x).tocsr()
            if v.n_colonnes > self.n_oeuvres:
                votes.data[votes.indices >= self.n_oeuvres] = 0
            if cible is not None:
                votes.data *= cible[votes.indices]
            votes = creux.garder_top(creux.sans_zeros(votes), n_candidats + marge)
            votes = creux.retirer_cases(votes, vi, vx, debut)
            votes = creux.garder_top(votes, n_candidats)
            p, o, s = creux.triplets_tries(votes)
            if mode == "produit":
                p, t, s = classer_par_produit(p, o, s, self.versions, self.part, max_versions)
                sorties.append((p + debut, t, s))
                if dire:
                    dire(f"voisins_oeuvre : {fin}/{n} playlists")
                continue
            votes_morceaux = (sim @ self.x_morceaux).tocsr()
            p, t, s = choisir_versions(
                p,
                o,
                s,
                votes_morceaux,
                self.oeuvre_idx,
                self.part,
                self.principale,
                deux_versions,
                rang_seuil,
            )
            sorties.append((p + debut, t, s))
            if dire:
                dire(f"voisins_oeuvre : {fin}/{n} playlists")
        if not sorties:
            vide = np.zeros(0, dtype=np.int32)
            return vide, vide, np.zeros(0, dtype=np.float32)
        return tuple(np.concatenate([x[i] for x in sorties]) for i in range(3))


def lancer(
    decoupe: str = "V",
    reglages: Reglages | None = None,
    mode: str = "produit",
    max_versions: int = 5,
    deux_versions: bool = False,
    rang_seuil: int = 50,
    n_candidats: int = 300,
    source: str = SOURCE,
    dire=print,
):
    """Calcule et écrit la source sur une découpe (« V », « V2 », « B », « test »...).

    Ne lit que `candidats.entree` et `candidats.vue` (aucune fuite) ; la part des versions est
    comptée sur la vue de la découpe. Renvoie le chemin du parquet écrit.
    """
    r = reglages or Reglages()
    e = candidats.entree(decoupe)
    vue = candidats.vue(decoupe)
    comptes = np.bincount(vue.indices, minlength=vue.n_morceaux)
    table = oeuvres.table(decoupe, comptes)
    avec_titres = r.poids_titre > 0
    modele = VoisinageOeuvres(
        vue.indptr,
        vue.indices,
        vue.n_morceaux,
        table.oeuvre_idx,
        table.part,
        titres=vue.titres if avec_titres else None,
    )
    if dire:
        dire(f"voisins_oeuvre : {vue.n_morceaux} morceaux -> {modele.n_oeuvres} œuvres")
    p, t, s = modele.candidats(
        *e.visibles,
        r,
        lignes=e.lignes,
        titres=e.titres if avec_titres else None,
        ordonnee=e.ordonnee,
        n_candidats=n_candidats,
        mode=mode,
        max_versions=max_versions,
        deux_versions=deux_versions,
        rang_seuil=rang_seuil,
        dire=dire,
    )
    parametres = asdict(r) | {
        "mode": mode,
        "max_versions": max_versions,
        "deux_versions": deux_versions,
        "rang_seuil": rang_seuil,
        "n_oeuvres": modele.n_oeuvres,
    }
    return candidats.ecrire(source, decoupe, p, t, s, visibles=e.visibles, parametres=parametres)

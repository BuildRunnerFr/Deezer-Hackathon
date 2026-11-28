"""Mélange des sources par somme pondérée, avec un jeu de poids par scénario.

Chaque source est d'abord ramenée à une échelle commune (une « forme ») :
- `rr` : rang réciproque, 61 / (60 + rang) ;
- `max` : score divisé par le meilleur score de la source dans la playlist ;
- `carre`, `racine` : la même chose au carré ou sous la racine.
Un morceau qu'une source ne propose pas reçoit 0 pour cette source.

Les poids se règlent par descente par coordonnées (on bouge un poids à la fois sur une petite
grille, on garde s'il améliore), sur l'objectif `a × NDCG + b × Recall` où `a` et `b` viennent
du score global (rapport E §5) : c'est ce qui fait monter la moyenne harmonique globale.

    u = union.etiqueter(union.unir(tables, playlists), e)
    b = melange.Bloc.depuis(u, playlists, e)
    poids, forme, valeur = melange.regler(b, u, choix=moitie)
    score = melange.melanger(u, poids, forme)          # un score par ligne de l'union
"""

from dataclasses import dataclass

import numpy as np
import polars as pl

from banc import comparer
from banc.arbitre import union

FORMES = ("rr", "max", "carre", "racine")
GRILLE = (0.0, 0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 5.0)
K = comparer.K
_GAINS = 1.0 / np.log2(np.arange(2, K + 2))
_IDCG = np.cumsum(_GAINS)


def coefficients(ndcg: float, recall: float) -> tuple[float, float]:
    """Poids du NDCG et du Recall dans une petite variation de la moyenne harmonique."""
    somme = (ndcg + recall) ** 2
    return 2 * recall**2 / somme, 2 * ndcg**2 / somme


def trait(u: pl.DataFrame, source: str, forme: str) -> np.ndarray:
    """La colonne d'une source mise à la forme demandée (float32, 0 = absent)."""
    if forme == "rr":
        rang = u[f"r_{source}"].cast(pl.Float32).fill_null(np.inf).to_numpy()
        return (61.0 / (60.0 + rang)).astype(np.float32)
    n = u[f"n_{source}"].fill_null(0.0).to_numpy()
    if forme == "max":
        return n.astype(np.float32)
    if forme == "carre":
        return (n * n).astype(np.float32)
    if forme == "racine":
        return np.sqrt(n).astype(np.float32)
    raise ValueError(f"Forme inconnue : {forme!r} (attendu : {FORMES})")


def melanger(u: pl.DataFrame, poids: dict, forme: str) -> np.ndarray:
    """Score du mélange pour chaque ligne de l'union : somme des traits pondérés."""
    total = np.zeros(len(u), dtype=np.float32)
    for source, p in poids.items():
        if p and f"r_{source}" in u.columns:
            total += np.float32(p) * trait(u, source, forme)
    return total


@dataclass
class Bloc:
    """Un groupe de playlists rangé en tableau dense `(playlists, candidats)` pour noter vite.

    `rangee`, `colonne` : place de chaque ligne de l'union dans le tableau ; `etiquette` : le
    candidat est-il caché ; `nb_masques` : nombre de morceaux cachés de chaque playlist.
    """

    playlists: np.ndarray
    rangee: np.ndarray
    colonne: np.ndarray
    etiquette: np.ndarray
    nb_masques: np.ndarray

    @classmethod
    def depuis(cls, u: pl.DataFrame, playlists, masques_indptr) -> "Bloc":
        """`u` : union étiquetée, triée par playlist ; `playlists` : toutes celles du groupe
        (une playlist sans candidat compte pour 0)."""
        playlists = np.sort(np.asarray(playlists))
        p = u["playlist_idx"].to_numpy()
        rangee = np.searchsorted(playlists, p)
        if len(p) and (rangee.max() >= len(playlists) or (playlists[rangee] != p).any()):
            raise ValueError("L'union contient des playlists hors du groupe.")
        comptes = np.bincount(rangee, minlength=len(playlists))
        debut = np.concatenate([[0], np.cumsum(comptes)[:-1]])
        colonne = np.arange(len(p)) - debut[rangee]
        largeur = max(int(comptes.max()) if len(p) else 0, 1)
        etiquette = np.zeros((len(playlists), largeur), dtype=bool)
        etiquette[rangee, colonne] = u["etiquette"].to_numpy() == 1
        nb_masques = np.diff(masques_indptr)[playlists].astype(np.int64)
        return cls(playlists, rangee, colonne, etiquette, nb_masques)

    def noter(self, score: np.ndarray) -> comparer.Notes:
        """NDCG@50 et Recall@50 de chaque playlist pour un score par ligne de l'union.

        Pas de repli : une playlist à moins de 50 candidats garde des cases vides.
        """
        dense = np.full(self.etiquette.shape, -np.inf, dtype=np.float32)
        dense[self.rangee, self.colonne] = score
        k = min(K, dense.shape[1])
        tete = np.argpartition(-dense, k - 1, axis=1)[:, :k]
        valeurs = np.take_along_axis(dense, tete, axis=1)
        ordre = np.argsort(-valeurs, axis=1, kind="stable")
        tete = np.take_along_axis(tete, ordre, axis=1)
        valeurs = np.take_along_axis(valeurs, ordre, axis=1)
        trouve = np.take_along_axis(self.etiquette, tete, axis=1) & np.isfinite(valeurs)
        dcg = (trouve * _GAINS[:k]).sum(axis=1)
        ndcg = dcg / _IDCG[np.minimum(K, self.nb_masques) - 1]
        return comparer.Notes(ndcg, trouve.sum(axis=1) / self.nb_masques)


def objectif(notes: comparer.Notes, a: float, b: float, choix=None) -> float:
    """`a × NDCG moyen + b × Recall moyen` sur les playlists choisies."""
    if choix is None:
        return float(a * notes.ndcg.mean() + b * notes.recall.mean())
    return float(a * notes.ndcg[choix].mean() + b * notes.recall[choix].mean())


def regler(
    bloc: Bloc,
    u: pl.DataFrame,
    a: float,
    b: float,
    choix=None,
    formes=FORMES,
    grille=GRILLE,
    passes: int = 3,
) -> tuple[dict, str, float]:
    """Cherche la forme et les poids qui maximisent l'objectif sur les playlists `choix`
    (masque sur les rangées du bloc). Renvoie `(poids, forme, valeur)`."""
    sources = union.sources_de(u)
    meilleur = ({}, formes[0], -1.0)
    for forme in formes:
        traits = {s: trait(u, s, forme) for s in sources}

        def valeur(poids, traits=traits):
            total = np.zeros(len(u), dtype=np.float32)
            for s, p in poids.items():
                if p:
                    total += np.float32(p) * traits[s]
            return objectif(bloc.noter(total), a, b, choix)

        # Départ : la meilleure source seule.
        seules = {s: valeur({s: 1.0}) for s in sources}
        depart = max(seules, key=seules.get)
        poids = {s: (1.0 if s == depart else 0.0) for s in sources}
        courant = seules[depart]
        for _ in range(passes):
            bouge = False
            for s in sources:
                if s == depart:
                    continue  # échelle fixée par la source de départ
                for p in grille:
                    if p == poids[s]:
                        continue
                    essai = valeur(poids | {s: p})
                    if essai > courant + 1e-7:
                        courant, poids, bouge = essai, poids | {s: p}, True
            if not bouge:
                break
        if courant > meilleur[2]:
            meilleur = (poids, forme, courant)
    return meilleur


def appliquer(tables: dict, e, poids_par_scenario: dict) -> pl.DataFrame:
    """Classement du mélange pour toutes les playlists de `e`, au format commun.

    `poids_par_scenario` : `{scénario: {"forme": ..., "poids": {source: poids}}}` (le contenu
    de `melange_poids.json`). Les sources sans fichier pèsent 0.
    """
    from banc import candidats

    parts = []
    for scenario in dict.fromkeys(e.scenario.tolist()):
        reglage = poids_par_scenario[scenario]
        u = union.unir(tables, np.flatnonzero(e.scenario == scenario))
        score = melanger(u, reglage["poids"], reglage["forme"])
        parts.append(u.select("playlist_idx", "track_idx").with_columns(pl.Series("score", score)))
    t = pl.concat(parts)
    return candidats.normaliser(t["playlist_idx"], t["track_idx"], t["score"], n_max=None)

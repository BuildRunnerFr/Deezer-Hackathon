"""Source « même début » : les playlists d'entraînement qui commencent par les mêmes morceaux,
dans le même ordre, et ce qu'elles mettent ensuite.

Image : quelqu'un a déjà rangé les mêmes dix premiers morceaux dans le même ordre (un album, une
compilation recopiée) ; la suite de sa playlist est la meilleure prédiction de la nôtre, dans
l'ordre. C'est la seule source qui lit l'ORDRE des morceaux.

    score(t) = Σ_{niveau L} poids_L · Σ_{jumelles au niveau L} 1 / log2(2 + rang de t dans la suite)

Un niveau L = « les L premiers morceaux sont identiques ». Ne sert que les scénarios où les
morceaux visibles sont le début de la playlist (pas « 25 au hasard »).
"""

from dataclasses import asdict, dataclass, field

import numpy as np

_PREMIER = np.uint64(1_000_003)


@dataclass(frozen=True)
class Reglages:
    # {longueur du début commun: poids}. La clé 0 désigne « tous les morceaux visibles ».
    niveaux: dict = field(default_factory=lambda: {0: 100.0, 5: 10.0, 2: 1.0, 1: 0.3})
    max_jumelles: int = 300  # jumelles lues par playlist et par niveau
    max_suite: int = 150  # morceaux lus après le début commun

    def en_dict(self) -> dict:
        return asdict(self)


def _cles(indptr: np.ndarray, indices: np.ndarray, lignes: np.ndarray, longueur: int) -> np.ndarray:
    """Empreinte 64 bits des `longueur` premiers morceaux des lignes données (ordre compris)."""
    cles = np.zeros(len(lignes), dtype=np.uint64)
    debuts = indptr[lignes].astype(np.int64)
    with np.errstate(over="ignore"):
        for j in range(longueur):
            cles = cles * _PREMIER + (
                np.asarray(indices[debuts + j]).astype(np.uint64) + np.uint64(1)
            )
    return cles


def candidats(
    vue_indptr,
    vue_indices,
    visibles_indptr,
    visibles_indices,
    reglages: Reglages | None = None,
    lignes=None,
    ordonnee=None,
    n_candidats: int = 300,
):
    """Candidats de chaque playlist : (playlist_idx, track_idx, score), non triés (passer par
    `banc.candidats.normaliser`). `lignes[i]` : ligne de la playlist dans la vue (-1 = absente)."""
    r = reglages or Reglages()
    vue_indptr = np.asarray(vue_indptr, dtype=np.int64)
    q_indptr = np.asarray(visibles_indptr, dtype=np.int64)
    n = len(q_indptr) - 1
    nb_visibles = np.diff(q_indptr)
    longueurs_vue = np.diff(vue_indptr)
    soi = np.full(n, -1, dtype=np.int64) if lignes is None else np.asarray(lignes, dtype=np.int64)
    permis = np.ones(n, dtype=bool) if ordonnee is None else np.asarray(ordonnee, dtype=bool)
    sorties = []
    for niveau, poids in r.niveaux.items():
        # Niveau 0 : tout le début visible ; on le traite longueur par longueur.
        if niveau == 0:
            longueurs = [int(x) for x in np.unique(nb_visibles[permis]) if x >= 1]
        else:
            longueurs = [niveau]
        for longueur in longueurs:
            if niveau == 0:
                requetes = np.flatnonzero(permis & (nb_visibles == longueur))
            else:  # un niveau plus court ne répète pas le niveau « tout le début »
                requetes = np.flatnonzero(permis & (nb_visibles > longueur))
                if 0 not in r.niveaux:
                    requetes = np.flatnonzero(permis & (nb_visibles >= longueur))
            sources = np.flatnonzero(longueurs_vue > longueur)
            if len(requetes) == 0 or len(sources) == 0:
                continue
            cles_sources = _cles(vue_indptr, vue_indices, sources, longueur)
            ordre = np.argsort(cles_sources, kind="stable")
            cles_sources, sources = cles_sources[ordre], sources[ordre]
            cles_requetes = _cles(q_indptr, visibles_indices, requetes, longueur)
            gauche = np.searchsorted(cles_sources, cles_requetes, side="left")
            droite = np.searchsorted(cles_sources, cles_requetes, side="right")
            droite = np.minimum(droite, gauche + r.max_jumelles)
            nombre = droite - gauche
            if nombre.sum() == 0:
                continue
            # Une ligne par couple (requête, jumelle).
            q = np.repeat(requetes, nombre)
            position = np.arange(nombre.sum()) - np.repeat(np.cumsum(nombre) - nombre, nombre)
            jumelle = sources[np.repeat(gauche, nombre) + position]
            garde = jumelle != soi[q]
            q, jumelle = q[garde], jumelle[garde]
            suite = np.minimum(longueurs_vue[jumelle] - longueur, r.max_suite)
            # Une ligne par (requête, jumelle, morceau de la suite).
            rang = np.arange(suite.sum()) - np.repeat(np.cumsum(suite) - suite, suite)
            morceaux = np.asarray(vue_indices)[
                np.repeat(vue_indptr[jumelle] + longueur, suite) + rang
            ]
            sorties.append(
                (np.repeat(q, suite), morceaux, (poids / np.log2(2.0 + rang)).astype(np.float64))
            )
    if not sorties:
        vide = np.zeros(0, dtype=np.int32)
        return vide, vide, np.zeros(0, dtype=np.float32)
    p = np.concatenate([s[0] for s in sorties])
    t = np.concatenate([s[1] for s in sorties]).astype(np.int64)
    v = np.concatenate([s[2] for s in sorties])
    # Somme des votes par (playlist, morceau), puis les `n_candidats` meilleurs (+ visibles).
    base = np.int64(int(t.max()) + 1)
    cles, inverse = np.unique(p * base + t, return_inverse=True)
    scores = np.bincount(inverse, weights=v)
    p, t = cles // base, cles % base
    ordre = np.lexsort((t, -scores, p))
    p, t, scores = p[ordre], t[ordre], scores[ordre]
    debuts = np.searchsorted(p, np.arange(n))
    rang = np.arange(len(p)) - debuts[p]
    garde = rang < n_candidats + nb_visibles[p]
    return p[garde].astype(np.int32), t[garde].astype(np.int32), scores[garde].astype(np.float32)

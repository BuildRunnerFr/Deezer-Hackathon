"""Vue « B2tous » (ORDRE 23 du ticket 21) : la vue commune de validation (A entier + parties
visibles de B, V, V2) dont les playlists des QUATRE plis B2 sont réduites à leur partie visible.
Un modèle appris sur cette vue ne voit aucun morceau caché de B2a…B2d, ni de B, V, V2."""

from __future__ import annotations

import numpy as np

from banc import cache

NOM = "B2tous"


def construire():
    """(indptr int64, indices int32, lignes d'entraînement, titres) de la vue."""
    s = cache.charger()
    g = cache.charger_generateurs()
    indptr = np.asarray(g.indptr, dtype=np.int64)
    indices = np.asarray(g.indices)
    longueurs = np.diff(indptr).copy()
    remplace = {}
    titre_visible = np.asarray(g.titre_visible).copy()
    dans_un_pli = np.zeros(len(longueurs), dtype=bool)
    for nom in cache.plis("B2"):
        d = cache.charger_decoupe(nom)
        vi, vx = np.asarray(d.visibles_indptr), np.asarray(d.visibles_indices)
        for k, ligne in enumerate(np.asarray(d.lignes)):
            remplace[int(ligne)] = vx[vi[k] : vi[k + 1]]
        longueurs[d.lignes] = np.diff(vi)
        titre_visible[d.lignes] = np.array([t is not None for t in d.titre])
        dans_un_pli[d.lignes] = True
    nouvel = np.concatenate([[0], np.cumsum(longueurs)]).astype(np.int64)
    sortie = np.empty(int(nouvel[-1]), dtype=np.int32)
    garde = np.ones(len(indices), dtype=bool)
    for ligne in remplace:
        garde[indptr[ligne] : indptr[ligne + 1]] = False
    # copie en bloc des lignes intactes, puis les lignes réduites une à une
    intactes = np.flatnonzero(~dans_un_pli)
    for a in range(0, len(intactes), 50_000):
        bloc = intactes[a : a + 50_000]
        for ligne in bloc:
            sortie[nouvel[ligne] : nouvel[ligne + 1]] = indices[indptr[ligne] : indptr[ligne + 1]]
    for ligne, vis in remplace.items():
        sortie[nouvel[ligne] : nouvel[ligne + 1]] = vis
    role = np.asarray(g.role)
    lignes = np.flatnonzero((role == 0) & ~dans_un_pli)
    titres = np.where(titre_visible, s.playlists["title"].to_numpy(), None)
    return nouvel, sortie, lignes, titres

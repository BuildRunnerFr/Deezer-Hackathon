"""Modèle item-item : les titres souvent réunis dans une même playlist que les titres fournis.

Cooccurrence C[i, j] = nombre de playlists contenant i et j. Normalisation cosinus asymétrique :
S[i, j] = C[i, j] / (n_i^alpha * n_j^(1 - alpha)), n = nombre de playlists du titre.
alpha = 0,5 donne le cosinus ; en dessous, les titres très populaires (n_j grand) sont davantage
pénalisés ; au-dessus, ils le sont moins.
"""

import numpy as np
from scipy.sparse import csr_matrix, diags

from banc.donnees import Playlist
from banc.modeles.populaires import classer, completer, compter
from banc.score import K

TAILLE_LOT = 500


def _matrice(playlists: list[Playlist], index: dict[str, int]) -> csr_matrix:
    """Matrice playlists x titres (1 si le titre est dans la playlist), titres inconnus ignorés."""
    lignes, colonnes = [], []
    for ligne, playlist in enumerate(playlists):
        for titre in set(playlist.morceaux):
            if titre in index:
                lignes.append(ligne)
                colonnes.append(index[titre])
    return csr_matrix(
        (np.ones(len(lignes), dtype=np.float32), (lignes, colonnes)),
        shape=(len(playlists), len(index)),
    )


def entrainer(entrainement: list[Playlist], alpha: float = 0.5, min_playlists: int = 2):
    """`min_playlists` : un titre vu dans moins de playlists est ignoré (matrice plus petite)."""
    compte = compter(entrainement)
    classement = classer(compte)
    titres = [t for t in classement if compte[t] >= min_playlists]
    index = {t: i for i, t in enumerate(titres)}

    x = _matrice(entrainement, index)
    cooc = (x.T @ x).tocsr()
    cooc.setdiag(0)
    cooc.eliminate_zeros()
    n = np.array([compte[t] for t in titres], dtype=np.float32)
    similarite = diags(n**-alpha) @ cooc @ diags(n ** -(1 - alpha))

    def recommander(visibles: list[Playlist]) -> dict[str, list[str]]:
        resultat = {}
        for debut in range(0, len(visibles), TAILLE_LOT):
            lot = visibles[debut : debut + TAILLE_LOT]
            scores = (_matrice(lot, index) @ similarite).tocsr()
            for k, playlist in enumerate(lot):
                a, b = scores.indptr[k], scores.indptr[k + 1]
                colonnes, valeurs = scores.indices[a:b], scores.data[a:b]
                fournis = set(playlist.morceaux)
                choisis = []
                for j in np.lexsort((colonnes, -valeurs)):  # score décroissant, égalité : index
                    titre = titres[colonnes[j]]
                    if titre not in fournis:
                        choisis.append(titre)
                        if len(choisis) == K:
                            break
                resultat[playlist.playlist_id] = completer(choisis, classement, fournis)
        return resultat

    return recommander

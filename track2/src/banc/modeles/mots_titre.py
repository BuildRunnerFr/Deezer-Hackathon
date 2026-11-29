"""Mots du titre transformés en « faux morceaux » pour le voisinage de playlists.

Chaque mot du titre (et le titre entier) devient une colonne de plus de la matrice playlists ×
morceaux. Deux playlists qui partagent un mot rare se ressemblent alors, même sans morceau en
commun : utile quand on ne voit que le titre, ou le titre et un morceau.
"""

import re
import unicodedata
from collections import Counter

import numpy as np

_MOT = re.compile(r"[^\W_]+")


def normaliser(titre: str) -> str:
    """Minuscules, accents retirés, espaces réduits : « Noël  2024 » -> « noel 2024 »."""
    decompose = unicodedata.normalize("NFKD", titre.casefold())
    sans_accents = "".join(c for c in decompose if not unicodedata.combining(c))
    return " ".join(sans_accents.split())


def jetons(titre: str | None) -> list[str]:
    """Jetons distincts d'un titre : ses mots, plus le titre entier précédé de « = »."""
    if titre is None:
        return []
    propre = normaliser(titre)
    if not propre:
        return []
    return list(dict.fromkeys([*_MOT.findall(propre), "=" + propre]))


def vocabulaire(titres, min_playlists: int = 5) -> dict[str, int]:
    """Jetons vus dans au moins `min_playlists` titres -> numéro (0 = le plus fréquent)."""
    compte: Counter[str] = Counter()
    for titre in titres:
        compte.update(jetons(titre))
    gardes = sorted(
        (j for j, n in compte.items() if n >= min_playlists), key=lambda j: (-compte[j], j)
    )
    return {jeton: i for i, jeton in enumerate(gardes)}


def encoder(titres, vocab: dict[str, int]):
    """CSR (indptr, indices) playlists × jetons ; un titre absent donne une ligne vide."""
    tailles, indices = [], []
    for titre in titres:
        connus = [vocab[j] for j in jetons(titre) if j in vocab]
        tailles.append(len(connus))
        indices.extend(connus)
    indptr = np.concatenate([[0], np.cumsum(tailles)]).astype(np.int64)
    return indptr, np.array(indices, dtype=np.int32)


def coller(indptr, indices, mots_indptr, mots_indices, n_morceaux: int):
    """Colle les jetons après les morceaux : le jeton `j` devient la colonne `n_morceaux + j`.

    Renvoie le CSR (indptr, indices) de la matrice élargie, morceaux d'abord dans chaque ligne.
    """
    indptr, mots_indptr = np.asarray(indptr, dtype=np.int64), np.asarray(mots_indptr)
    n = len(indptr) - 1
    tailles = np.diff(indptr) + np.diff(mots_indptr)
    nouveau = np.concatenate([[0], np.cumsum(tailles)])
    sortie = np.empty(nouveau[-1], dtype=np.int32)
    position = np.arange(nouveau[-1]) - np.repeat(nouveau[:-1], tailles)
    est_morceau = position < np.repeat(np.diff(indptr), tailles)
    sortie[est_morceau] = np.asarray(indices)
    sortie[~est_morceau] = np.asarray(mots_indices) + n_morceaux
    assert len(sortie) == nouveau[n]
    return nouveau, sortie
